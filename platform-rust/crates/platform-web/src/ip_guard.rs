//! Giới hạn truy cập theo dải IP. Danh sách rỗng = không giới hạn. Địa chỉ nội bộ máy chủ (loopback) luôn được
//! vào để còn đường sửa khi cấu hình sai. Địa chỉ khách do `peer_ip` đặt vào `x-forwarded-for`.

use std::net::IpAddr;

use axum::extract::{Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use platform_core::PgPool;
use serde_json::{json, Value};

use crate::account::{audit, run, setting};
use crate::auth::{csrf_ok, err, AuthUser};
use crate::AppState;

const KEY: &str = "security.allowed_ips";

/// "a.b.c.d" hoặc "a.b.c.d/n" (IPv6 tương tự) → (địa chỉ, số bit).
fn parse(entry: &str) -> Option<(IpAddr, u8)> {
    let (ip, bits) = match entry.trim().split_once('/') {
        Some((a, b)) => (a, Some(b)),
        None => (entry.trim(), None),
    };
    let ip: IpAddr = ip.parse().ok()?;
    let max = if ip.is_ipv4() { 32 } else { 128 };
    let bits = match bits {
        Some(b) => b.parse::<u8>().ok().filter(|n| (1..=max).contains(n))?,
        None => max,
    };
    Some((ip, bits))
}

fn contains(net: IpAddr, bits: u8, ip: IpAddr) -> bool {
    match (net, ip) {
        (IpAddr::V4(n), IpAddr::V4(i)) => u32::from(n) >> (32 - bits) == u32::from(i) >> (32 - bits),
        (IpAddr::V6(n), IpAddr::V6(i)) => u128::from(n) >> (128 - bits) == u128::from(i) >> (128 - bits),
        _ => false,
    }
}

pub(crate) fn allowed(list: &[String], ip: Option<IpAddr>) -> bool {
    if list.is_empty() {
        return true;
    }
    let Some(ip) = ip else { return false };
    ip.is_loopback() || list.iter().filter_map(|e| parse(e)).any(|(n, b)| contains(n, b, ip))
}

/// Lấy phần tử CUỐI: khi có proxy tin cậy, đó là địa chỉ do chính proxy ghi (phần trước do khách tự gửi được).
fn client_ip(h: &HeaderMap) -> Option<IpAddr> {
    h.get_all("x-forwarded-for").iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(',')).next_back().and_then(|s| s.trim().parse().ok())
}

async fn load(db: &PgPool) -> Vec<String> {
    setting(db, KEY).await.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default()
}

pub async fn enforce(State(st): State<AppState>, req: Request, next: Next) -> Response {
    let path = req.uri().path();
    if path.starts_with("/api/") && !path.starts_with("/api/public/") && !allowed(&load(&st.pg).await, client_ip(req.headers())) {
        return err(StatusCode::FORBIDDEN, "Địa chỉ mạng của bạn không được phép truy cập hệ thống");
    }
    next.run(req).await
}

async fn show(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap) -> Response {
    if !u.can("admin.settings.manage") {
        return err(StatusCode::FORBIDDEN, "Bạn không có quyền xem cấu hình này");
    }
    Json(json!({ "entries": load(&st.pg).await, "your_ip": client_ip(&h).map(|i| i.to_string()) })).into_response()
}

async fn save(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Result<Response, Response> {
    if !csrf_ok(&h) {
        return Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"));
    }
    if !u.can("admin.settings.manage") {
        return Err(err(StatusCode::FORBIDDEN, "Bạn không có quyền sửa cấu hình"));
    }
    let entries: Vec<String> = b.get("entries").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()).unwrap_or_default();
    if entries.len() > 50 {
        return Err(err(StatusCode::BAD_REQUEST, "Tối đa 50 dòng"));
    }
    if let Some(wrong) = entries.iter().find(|e| parse(e).is_none()) {
        return Err(err(StatusCode::BAD_REQUEST, &format!("Địa chỉ không hợp lệ: {wrong}")));
    }
    // Không cho tự khóa mình ra ngoài.
    if !allowed(&entries, client_ip(&h)) {
        return Err(err(StatusCode::BAD_REQUEST, "Danh sách này không chứa địa chỉ hiện tại của bạn nên sẽ khóa chính bạn"));
    }
    run(&st.pg, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[crate::tables_svc::P::S(KEY.into()), crate::tables_svc::P::S(json!(entries).to_string())]).await?;
    audit(&st.pg, Some(u.id), "settings.allowed_ips", "settings", None, &format!("Đổi giới hạn truy cập theo IP: {} dòng", entries.len()), "").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/admin/ip-allowlist", get(show).put(save))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn khop_dai_dia_chi() {
        let ip = |s: &str| Some(s.parse::<IpAddr>().unwrap());
        let list = vec!["10.1.0.0/16".to_string(), "203.0.113.7".into(), "2001:db8::/32".into()];
        assert!(allowed(&[], ip("8.8.8.8")));
        for ok in ["10.1.200.3", "203.0.113.7", "2001:db8::1", "127.0.0.1", "::1"] {
            assert!(allowed(&list, ip(ok)), "{ok}");
        }
        for no in ["10.2.0.1", "203.0.113.8", "2001:db9::1"] {
            assert!(!allowed(&list, ip(no)), "{no}");
        }
        assert!(!allowed(&list, None));
        assert!(parse("10.0.0.0/33").is_none() && parse("10.0.0.0/0").is_none() && parse("abc").is_none());
    }

    #[test]
    fn lay_dia_chi_do_proxy_ghi_sau_cung() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "10.1.0.1, 8.8.8.8".parse().unwrap());
        assert_eq!(client_ip(&h).unwrap().to_string(), "8.8.8.8");
    }
}
