//! Tra cứu tình trạng giải quyết đơn cho công dân (KHÔNG cần đăng nhập) — khớp `server/modules/citizen/public.js`.
//! Mount tại `/api/public/citizen` (NGOÀI lớp `gate` — route công khai đi thẳng như Node):
//!   GET  /            trang tra cứu (HTML, không mã nội tuyến; CSP script-src 'self' do security_headers chung)
//!   GET  /tra-cuu.js  mã trang tra cứu (text/javascript)
//!   POST /lookup      { code } → CHỈ trạng thái + các mốc ngày; KHÔNG trả nội dung đơn, họ tên, địa chỉ, CCCD.
//! Bật/tắt tại cấu hình (mặc định TẮT). Giới hạn tần suất theo IP + toàn hệ thống (trong bộ nhớ, đủ cho một tiến trình).

use super::*;
use axum::http::header::CONTENT_TYPE;
use axum::http::HeaderMap;
use std::collections::HashMap as Map2;
use std::sync::{Mutex, OnceLock};

/// Nhãn tình trạng CÔNG KHAI (chỉ trạng thái, không lộ nội dung) — khớp `PUBLIC_STATUS` của Node.
fn public_status(st: &str) -> &'static str {
    match st {
        "new" => "Đã tiếp nhận, đang xem xét, phân loại",
        "processing" => "Đã thụ lý, đang giải quyết",
        "suspended" => "Tạm đình chỉ giải quyết",
        "resolved" => "Đã giải quyết",
        "not_accepted" => "Không thụ lý giải quyết (đã thông báo bằng văn bản)",
        "guided" => "Đã hướng dẫn người gửi đơn đến cơ quan có thẩm quyền",
        "forwarded" => "Đã chuyển đơn đến cơ quan có thẩm quyền",
        "returned" => "Đã trả lại đơn",
        "filed" => "Đã kết thúc xử lý (lưu đơn)",
        "withdrawn" => "Người gửi đơn đã rút đơn",
        "terminated" => "Đình chỉ giải quyết",
        _ => "",
    }
}

/// `esc()` của Node: thoát `& < > " '` theo đúng thứ tự.
fn esc(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    for c in t.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

/// `ctx.settings.get(key, def)` của Node: giá trị trong `settings` (JSON) hoặc `def` nếu KHÔNG có khóa.
/// Khóa có nhưng là chuỗi JSON → lấy chuỗi; null → rỗng; không phân giải được → chuỗi thô.
async fn setting(db: &SqlitePool, key: &str, def: &str) -> String {
    match one(db, "SELECT value FROM settings WHERE key = ?", &[p_s(key)]).await {
        Some(r) => {
            let raw = s(&r, "value");
            match serde_json::from_str::<Value>(&raw) {
                Ok(Value::String(x)) => x,
                Ok(Value::Null) => String::new(),
                Ok(o) => o.to_string(),
                Err(_) => raw,
            }
        }
        None => def.to_string(),
    }
}

/// HTML trang tra cứu — tái tạo NGUYÊN VĂN `pageHtml()` của Node (byte-parity).
async fn page_html(db: &SqlitePool, enabled: bool) -> String {
    let org = setting(db, "org.name", platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH).await;
    let phone = setting(db, "org.phone", "").await;
    let parent = setting(db, "org.parent", platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await;
    let address = setting(db, "org.address", "").await;
    let body = if enabled {
        format!(
            "<p class=\"muted\">Nhập mã tra cứu được ghi trên giấy biên nhận hoặc thông báo thụ lý (dạng XXXXX-XXXXX). Kết quả chỉ gồm tình trạng và các mốc thời gian, không hiển thị nội dung đơn.</p>\n\
<form id=\"ct-lookup\" autocomplete=\"off\" novalidate><label class=\"lbl\" for=\"ct-code\">Mã tra cứu</label>\n\
<div class=\"row\"><input id=\"ct-code\" name=\"code\" maxlength=\"16\" placeholder=\"VD: ABCDE-23456\" required><button class=\"btn primary\" type=\"submit\">Tra cứu</button></div></form>\n\
<div id=\"ct-result\" class=\"mt\" aria-live=\"polite\"></div>"
        )
    } else {
        "<p>Chức năng tra cứu tình trạng giải quyết đơn trực tuyến hiện chưa được mở. Đề nghị liên hệ trực tiếp Ban để được hướng dẫn.</p>".to_string()
    };
    let contact_phone = if phone.is_empty() { String::new() } else { format!(", điện thoại {}", esc(&phone)) };
    format!(
        "<!DOCTYPE html>\n\
<html lang=\"vi\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
<title>Tra cứu tình trạng giải quyết đơn – {org_e}</title>\n\
<link rel=\"stylesheet\" href=\"/css/app.css\"><link rel=\"stylesheet\" href=\"/css/m-citizen.css\">\n\
<script type=\"module\" src=\"/api/public/citizen/tra-cuu.js\"></script></head>\n\
<body class=\"ct-public\"><main class=\"ct-public-box card\">\n\
<div class=\"ct-public-head\"><img src=\"/img/logo-ban-80.webp\" alt=\"\" width=\"48\" height=\"48\"><div><div class=\"small muted\">{parent_e}</div><h1>{org_e}</h1></div></div>\n\
<h2>Tra cứu tình trạng giải quyết đơn</h2>\n\
{body}\n\
<p class=\"small muted mt\">Liên hệ: {address_e}{contact_phone}.</p>\n\
</main></body></html>",
        org_e = esc(&org),
        parent_e = esc(&parent),
        address_e = esc(&address),
    )
}

/// Mã trang tra cứu — NGUYÊN VĂN `PAGE_JS` của Node.
const PAGE_JS: &str = r#"// Trang tra cứu tình trạng giải quyết đơn (công khai)
const f = document.getElementById('ct-lookup');
const out = document.getElementById('ct-result');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vn = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '');
if (f) f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = f.code.value.trim();
  if (!code) { out.innerHTML = '<div class="ct-msg warn">Vui lòng nhập mã tra cứu.</div>'; return; }
  out.innerHTML = '<div class="muted">Đang tra cứu…</div>';
  try {
    const res = await fetch('/api/public/citizen/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'qtdh' }, body: JSON.stringify({ code }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { out.innerHTML = '<div class="ct-msg warn">' + esc(d.error || 'Không tra cứu được') + '</div>'; return; }
    out.innerHTML = '<div class="ct-msg"><div class="small muted">Tình trạng</div><div class="ct-status">' + esc(d.status) + '</div>'
      + (d.due_date ? '<div class="small">Hạn giải quyết dự kiến: <b>' + vn(d.due_date) + '</b></div>' : '') + '</div>'
      + '<ol class="ct-steps">' + d.steps.map((s) => '<li><span class="d">' + vn(s.date) + '</span> ' + esc(s.label) + '</li>').join('') + '</ol>';
  } catch (err) { out.innerHTML = '<div class="ct-msg warn">Không kết nối được máy chủ. Vui lòng thử lại.</div>'; }
});
"#;

/// Giới hạn tần suất trong bộ nhớ (khớp hành vi `limiter.hit`: cho phép khi số lượt < limit trong cửa sổ).
fn limiter_hit(key: &str, limit: i64, window_ms: i64) -> bool {
    static L: OnceLock<Mutex<Map2<String, Vec<i64>>>> = OnceLock::new();
    let now_ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    let mut m = L.get_or_init(|| Mutex::new(Map2::new())).lock().unwrap_or_else(|e| e.into_inner());
    if m.len() > 5000 {
        m.retain(|_, v| v.iter().any(|t| *t > now_ms - 3_600_000));
    }
    let v = m.entry(key.to_string()).or_default();
    v.retain(|t| *t > now_ms - window_ms);
    if (v.len() as i64) >= limit {
        return false;
    }
    v.push(now_ms);
    true
}

fn html_resp(body: String) -> Response {
    ([(CONTENT_TYPE, "text/html; charset=utf-8")], body).into_response()
}

async fn page(Extension(CitizenService { db }): Svc) -> Response {
    let enabled = truthy(&cfg(&db).await, "public_lookup");
    html_resp(page_html(&db, enabled).await)
}

async fn page_js() -> Response {
    ([(CONTENT_TYPE, "text/javascript; charset=utf-8")], PAGE_JS).into_response()
}

async fn lookup(Extension(CitizenService { db }): Svc, headers: HeaderMap, body: Option<Json<Value>>) -> Response {
    // Chống CSRF: Node đặt `csrfGuard` ở lớp chung (server/core/auth.js:217) nên MỌI yêu cầu đổi
    // trạng thái ngoài GET/HEAD/OPTIONS — kể cả tuyến công khai này — phải mang
    // `X-Requested-With: qtdh`. Bản Rust kiểm CSRF theo từng handler, nên tuyến này phải tự kiểm.
    // Kiểm TRƯỚC bộ đếm tần suất, để yêu cầu bị chặn không ăn mất lượt tra cứu (khớp thứ tự của Node).
    if let Err(r) = guard_csrf(&headers) {
        return r;
    }
    let c = cfg(&db).await;
    if !truthy(&c, "public_lookup") {
        return fail(StatusCode::NOT_FOUND, "Chức năng tra cứu chưa được mở");
    }
    let limit = num_i(&c, "lookup_limit", 10).max(1);
    let window_ms = num_i(&c, "lookup_window_min", 15).max(1) * 60000;
    let ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|x| x.trim().to_string())
        .unwrap_or_else(|| "unknown".into());
    if !limiter_hit(&format!("citizen.lookup:ip:{ip}"), limit, window_ms) || !limiter_hit("citizen.lookup:all", limit * 50, window_ms) {
        return fail(StatusCode::TOO_MANY_REQUESTS, format!("Bạn tra cứu quá nhiều lần. Vui lòng thử lại sau {} phút.", (window_ms as f64 / 60000.0).round() as i64));
    }
    let raw = body.map(|j| j.0).unwrap_or(Value::Null);
    let code = raw.get("code").and_then(|x| x.as_str()).and_then(norm_lookup);
    let p = match code {
        Some(cd) => one(&db, "SELECT * FROM ct_petitions WHERE lookup_code = ? AND deleted_at IS NULL", &[p_s(&cd)]).await,
        None => None,
    };
    let Some(p) = p else {
        return fail(StatusCode::NOT_FOUND, "Không tìm thấy hồ sơ với mã tra cứu này. Đề nghị kiểm tra lại mã.");
    };
    // Các mốc thời gian: tiếp nhận → thụ lý → (gia hạn/tạm đình chỉ/tiếp tục) → kết thúc → đã gửi văn bản.
    let mut steps: Vec<(String, String)> = vec![(s(&p, "received_date"), "Ban tiếp nhận đơn".into())];
    if let Some(acc) = so(&p, "accepted_date") {
        steps.push((acc, "Thụ lý giải quyết".into()));
    }
    for x in all(
        &db,
        "SELECT action, created_at FROM ct_history WHERE entity = 'petition' AND entity_id = ? AND action IN ('extend','suspend','resume') ORDER BY id",
        &[P::I(vi(&p, "id"))],
    )
    .await
    {
        let label = match s(&x, "action").as_str() {
            "extend" => "Gia hạn thời hạn giải quyết",
            "suspend" => "Tạm đình chỉ giải quyết",
            "resume" => "Tiếp tục giải quyết",
            _ => "",
        };
        steps.push((cut(&s(&x, "created_at"), 10), label.to_string()));
    }
    if let Some(cl) = so(&p, "closed_at") {
        let st = s(&p, "status");
        let lbl = {
            let ps = public_status(&st);
            if ps.is_empty() { "Kết thúc xử lý".to_string() } else { ps.to_string() }
        };
        steps.push((cut(&cl, 10), lbl));
    }
    if let Some(sent) = one(
        &db,
        "SELECT MAX(delivered_date) AS d FROM ct_deliveries WHERE petition_id = ? AND deleted_at IS NULL AND status = 'done'",
        &[P::I(vi(&p, "id"))],
    )
    .await
    {
        if let Some(d) = so(&sent, "d") {
            steps.push((d, "Đã gửi văn bản đến người gửi đơn".into()));
        }
    }
    steps.sort_by(|a, b| a.0.cmp(&b.0));
    let steps_json: Vec<Value> = steps.into_iter().map(|(date, label)| json!({ "date": date, "label": label })).collect();
    let st = s(&p, "status");
    let status_label = {
        let ps = public_status(&st);
        if ps.is_empty() { lab(&STATUS, &st) } else { ps.to_string() }
    };
    let due_date = if OPEN_STATUS.contains(&st.as_str()) && st != "suspended" { current_due(&p).map_or(Value::Null, Value::String) } else { Value::Null };
    Json(json!({ "status": status_label, "received_date": s(&p, "received_date"), "due_date": due_date, "steps": steps_json })).into_response()
}

fn num_i(v: &Value, k: &str, def: i64) -> i64 {
    match v.get(k) {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|x| x as i64)).unwrap_or(def),
        Some(Value::String(t)) => t.trim().parse().unwrap_or(def),
        _ => def,
    }
}

/// Router công khai (KHÔNG có lớp `gate` — khớp Node: `/api/public/...` không qua cổng đăng nhập).
pub(super) fn public_routes(svc: CitizenService) -> Router<crate::AppState> {
    Router::new()
        .route("/api/public/citizen/", get(page))
        .route("/api/public/citizen", get(page))
        .route("/api/public/citizen/tra-cuu.js", get(page_js))
        .route("/api/public/citizen/lookup", post(lookup))
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn esc_matches_node() {
        assert_eq!(esc("a&b<c>d\"e'f"), "a&amp;b&lt;c&gt;d&quot;e&#39;f");
        assert_eq!(esc("Bình Quới"), "Bình Quới");
    }

    #[test]
    fn page_js_shape() {
        assert!(PAGE_JS.starts_with("// Trang tra cứu"));
        assert!(PAGE_JS.ends_with("});\n"));
        assert!(PAGE_JS.contains("/api/public/citizen/lookup"));
    }

    #[test]
    fn public_status_known() {
        assert_eq!(public_status("resolved"), "Đã giải quyết");
        assert_eq!(public_status("xxx"), "");
    }
}
