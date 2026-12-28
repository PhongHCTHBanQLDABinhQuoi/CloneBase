//! proxy — reverse-proxy strangler-fig sang app Node.
//!
//! Là `fallback` của router: MỌI route chưa được gateway Rust phục vụ (chưa port) sẽ được
//! chuyển nguyên vẹn (method, path, query, header, body) sang upstream Node
//! (`Config::node_upstream`), rồi trả nguyên status/header/body về client.
//!
//! An toàn:
//!   * Lọc header hop-by-hop (RFC 7230) + `content-length` (buffer lại nên để framework tự tính).
//!   * **Xoá mọi header `x-gateway-*` do client gửi** (chống giả mạo danh tính), rồi gateway TỰ
//!     tiêm `x-gateway-user-id|username|is-admin` từ phiên đã xác thực. Đây là nền để Node dần
//!     tin danh tính do gateway khẳng định thay vì tự xác thực lại (giai đoạn sau).

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use platform_core::User;

use crate::AppState;

/// Header hop-by-hop + content-length (ta buffer toàn bộ body nên để framework tự đặt lại).
const SKIP_HEADERS: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
    "content-length",
];

const GATEWAY_PREFIX: &str = "x-gateway-";

/// Giới hạn thân yêu cầu khi chuyển tiếp sang Node — khớp `UPLOAD_MAX_MB` (mặc định 50 MB)
/// **cộng overhead multipart**, giống [`crate::citizen::files::body_limit`].
///
/// Trước đây để cứng 50 MB cho CẢ thân yêu cầu, nên tệp sát 50 MB gửi qua cổng Rust bị 413
/// trong khi gọi thẳng Node thì được: phần bao multipart (boundary + header từng phần) ăn lẹm
/// vào hạn mức. Node giới hạn 50 MB cho **từng tệp** (`server/config.js`, `uploadMaxMb`).
fn max_body() -> usize {
    let mb: usize = std::env::var("UPLOAD_MAX_MB").ok().and_then(|x| x.parse().ok()).unwrap_or(50);
    (mb + 8) * 1024 * 1024
}

fn skip(name: &HeaderName) -> bool {
    let n = name.as_str();
    SKIP_HEADERS.iter().any(|h| h.eq_ignore_ascii_case(n))
}

/// Đường dẫn `/api/…` KHÔNG ở dạng chuẩn (sai hoa/thường ở tiền tố hoặc tên phân hệ, `/` cuối, `//`, đoạn `.`/`..`
/// kể cả dạng mã hoá phần trăm). axum so khớp chính xác từng ký tự nên biến thể như `/api/gpmb/cases/` không
/// khớp tuyến Rust và rơi xuống fallback; bản Node (Express) từng so khớp lỏng ⇒ biến thể ấy được Node phục vụ
/// bằng luật che dữ liệu của Node, ĐI VÒNG qua luật của cổng. Biến thể không bao giờ được chuyển tiếp.
pub(crate) fn is_api_path_variant(path: &str) -> bool {
    let Some(head) = path.get(..4) else { return false };
    if !head.eq_ignore_ascii_case("/api") || !(path.len() == 4 || path.as_bytes()[4] == b'/') {
        return false;
    }
    if head != "/api" {
        return true;
    }
    // Trang công khai (`/api/public/<phân hệ>/`) có địa chỉ chuẩn kết thúc bằng "/" và không nằm sau lớp kiểm quyền
    // nào ⇒ giữ MỘT dấu "/" cuối cho nhánh này; mọi nơi khác dấu "/" cuối là biến thể.
    let path = match path.strip_suffix('/') {
        Some(rest) if path.starts_with("/api/public/") && rest.len() > "/api/public".len() => rest,
        Some(_) if path.len() > 4 => return true,
        _ => path,
    };
    for (i, seg) in path.split('/').skip(1).enumerate() {
        let low = seg.to_ascii_lowercase();
        if seg.is_empty() || seg == "." || seg == ".." || seg.contains('\\') || low == "%2e" || low == "%2e%2e" || low.contains("%2f") || low.contains("%5c") {
            return true;
        }
        // Đoạn thứ hai là tên phân hệ — luôn viết thường.
        if i == 1 && seg.bytes().any(|c| c.is_ascii_uppercase()) {
            return true;
        }
    }
    false
}

/// Fallback: proxy request sang Node.
pub async fn proxy_handler(State(st): State<AppState>, req: Request) -> Response {
    if is_api_path_variant(req.uri().path()) {
        return (StatusCode::NOT_FOUND, axum::Json(serde_json::json!({ "error": "API không tồn tại" }))).into_response();
    }
    if st.node_upstream.is_empty() {
        return (
            StatusCode::BAD_GATEWAY,
            "proxy upstream chưa cấu hình (đặt NODE_UPSTREAM)",
        )
            .into_response();
    }

    // CHẶN tuyến nội bộ: `/_internal/*` (ví dụ cầu nối sự kiện) KHÔNG BAO GIỜ được proxy từ client
    // công khai sang Node — nếu không, client ngoài có thể đi vòng qua gateway để chạm tuyến mà Node
    // tưởng là loopback. Chỉ chính gateway (events.rs) mới gọi thẳng Node, không qua đây.
    // So khớp KHÔNG phân biệt hoa thường: `/_INTERNAL/events` từng lọt xuống Node dưới địa chỉ loopback của cổng.
    if req.uri().path().to_ascii_lowercase().starts_with("/_internal") {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    }

    // User đã xác thực (nếu có) do auth_middleware đặt — lấy TRƯỚC khi phân rã req.
    let user = req.extensions().get::<User>().cloned();

    let (parts, body) = req.into_parts();
    let method = parts.method;
    let path_q = parts
        .uri
        .path_and_query()
        .map(|pq| pq.as_str())
        .unwrap_or("/");
    let url = format!("{}{}", st.node_upstream.trim_end_matches('/'), path_q);

    let body_bytes = match axum::body::to_bytes(body, max_body()).await {
        Ok(b) => b,
        Err(_) => return (StatusCode::PAYLOAD_TOO_LARGE, "body quá lớn").into_response(),
    };

    // Header gửi đi: bỏ hop-by-hop + bỏ MỌI x-gateway-* client gửi (chống giả mạo).
    let mut out = HeaderMap::new();
    for (name, value) in parts.headers.iter() {
        if skip(name) {
            continue;
        }
        if name.as_str().starts_with(GATEWAY_PREFIX) {
            continue;
        }
        out.insert(name.clone(), value.clone());
    }
    // Gateway tự khẳng định danh tính (chỉ khi có phiên hợp lệ).
    if let Some(u) = &user {
        if let Ok(v) = HeaderValue::from_str(&u.id.to_string()) {
            out.insert(HeaderName::from_static("x-gateway-user-id"), v);
        }
        if let Ok(v) = HeaderValue::from_str(&u.username) {
            out.insert(HeaderName::from_static("x-gateway-username"), v);
        }
        out.insert(
            HeaderName::from_static("x-gateway-is-admin"),
            HeaderValue::from_static(if u.is_admin { "1" } else { "0" }),
        );
    }

    let upstream = st
        .http
        .request(method, &url)
        .headers(out)
        .body(body_bytes)
        .send()
        .await;

    let resp = match upstream {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!("proxy tới {url} lỗi: {e}");
            return (
                StatusCode::BAD_GATEWAY,
                format!("không kết nối được upstream Node: {e}"),
            )
                .into_response();
        }
    };

    let status = resp.status();
    let resp_headers = resp.headers().clone();
    // Luồng sự kiện (SSE) không bao giờ kết thúc: phải chuyển từng đoạn, gom hết thì trình duyệt không nhận được gì.
    let resp_body = if is_event_stream(&resp_headers) {
        Body::new(axum::http::Response::from(resp).into_body())
    } else {
        match resp.bytes().await {
            Ok(b) => Body::from(b),
            Err(_) => return (StatusCode::BAD_GATEWAY, "lỗi đọc phản hồi upstream").into_response(),
        }
    };

    let mut builder = Response::builder().status(status);
    for (name, value) in resp_headers.iter() {
        if skip(name) {
            continue;
        }
        builder = builder.header(name, value);
    }
    builder
        .body(resp_body)
        .unwrap_or_else(|_| (StatusCode::BAD_GATEWAY, "lỗi dựng phản hồi").into_response())
}

fn is_event_stream(h: &HeaderMap) -> bool {
    h.get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("text/event-stream"))
}

#[cfg(test)]
mod tests {
    use super::{is_api_path_variant, max_body};

    /// Giới hạn thân phải CHỪA chỗ cho phần bao multipart, nếu không tệp đúng hạn mức
    /// (`UPLOAD_MAX_MB`) gửi qua cổng Rust sẽ bị 413 trong khi gọi thẳng Node thì được.
    /// Không đặt biến môi trường ở đây (test chạy song song, `set_var` không an toàn): chỉ kiểm mặc định.
    #[test]
    fn han_muc_than_chua_cho_phan_bao_multipart() {
        let mb = std::env::var("UPLOAD_MAX_MB").ok().and_then(|x| x.parse::<usize>().ok()).unwrap_or(50);
        assert_eq!(max_body(), (mb + 8) * 1024 * 1024);
        assert!(max_body() > mb * 1024 * 1024, "phai lon hon dung luong moi tep");
    }

    #[test]
    fn canonical_api_paths_are_forwarded() {
        for p in ["/api", "/api/gpmb/cases", "/api/gpmb/cases/15", "/api/files/12/download", "/api/public/tables/AbC-123_x", "/api/public/citizen/", "/api/drive/T%C3%A0i-li%E1%BB%87u", "/", "/app", "/apix/Y/", "/vendor/pdfjs/"] {
            assert!(!is_api_path_variant(p), "{p} phai duoc chuyen tiep");
        }
    }

    #[test]
    fn path_variants_never_reach_node() {
        for p in ["/api/", "/api/gpmb/cases/", "/api/public/", "/api/public/citizen//", "/api/Public/citizen/", "/api/public/citizen/../x/", "/API/gpmb/cases", "/Api/gpmb", "/api/GPMB/cases", "/api/Gpmb/cases/15", "/api/gpmb//cases", "/api//gpmb/cases", "/api/gpmb/./cases", "/api/gpmb/../citizen/petitions", "/api/gpmb/%2e/cases", "/api/gpmb/%2E%2E/x", "/api/gpmb/a%2Fb", "/api/gpmb/a%5cb"] {
            assert!(is_api_path_variant(p), "{p} phai bi chan");
        }
    }
}