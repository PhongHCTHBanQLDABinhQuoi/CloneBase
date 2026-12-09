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
const MAX_BODY: usize = 50 * 1024 * 1024; // 50 MB — đủ cho upload tài liệu.

fn skip(name: &HeaderName) -> bool {
    let n = name.as_str();
    SKIP_HEADERS.iter().any(|h| h.eq_ignore_ascii_case(n))
}

/// Fallback: proxy request sang Node.
pub async fn proxy_handler(State(st): State<AppState>, req: Request) -> Response {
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
    if req.uri().path().starts_with("/_internal/") {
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

    let body_bytes = match axum::body::to_bytes(body, MAX_BODY).await {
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
    let resp_body = match resp.bytes().await {
        Ok(b) => b,
        Err(_) => return (StatusCode::BAD_GATEWAY, "lỗi đọc phản hồi upstream").into_response(),
    };

    let mut builder = Response::builder().status(status);
    for (name, value) in resp_headers.iter() {
        if skip(name) {
            continue;
        }
        builder = builder.header(name, value);
    }
    builder
        .body(Body::from(resp_body))
        .unwrap_or_else(|_| (StatusCode::BAD_GATEWAY, "lỗi dựng phản hồi").into_response())
}
