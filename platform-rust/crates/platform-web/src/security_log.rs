//! Nhật ký thao tác nhạy cảm kèm kết quả HTTP: ai làm gì, được (2xx) hay bị từ chối (403).
//! Ghi ở lớp trung gian nên gồm cả tuyến chuyển tiếp sang Node.

use std::collections::HashMap;

use axum::extract::{Query, Request, State};
use axum::http::{Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use sqlx::Row;

use crate::auth::{err, AuthUser};
use crate::AppState;

/// Thao tác ghi ở các khu vực này luôn được ghi lại, kể cả khi thành công.
const SENSITIVE: &[&str] = &["/api/admin/", "/api/groups", "/api/me/2fa/", "/api/me/sessions", "/api/me/privacy", "/api/auth/change-password"];

pub(crate) fn should_log(method: &Method, path: &str, query: &str, status: u16) -> bool {
    if !path.starts_with("/api/") || path.starts_with("/api/public/") {
        return false;
    }
    if status == 403 {
        return true;
    }
    let sensitive = SENSITIVE.iter().any(|p| path.starts_with(p));
    let write = !matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS);
    // Xuất dữ liệu quản trị là thao tác đọc nhưng đáng ghi.
    let export = path.starts_with("/api/admin/") && query.split('&').any(|kv| kv.starts_with("format="));
    *method == Method::DELETE || (sensitive && write) || export
}

pub(crate) async fn write(db: &PgPool, user_id: i64, method: &str, path: &str, status: u16, ip: &str) {
    let path: String = path.chars().take(200).collect();
    let r = sqlx::query("INSERT INTO security_log (user_id, method, path, status, ip, created_at) VALUES (?, ?, ?, ?, ?, datetime('now','localtime'))")
        .bind(user_id)
        .bind(method)
        .bind(path)
        .bind(i64::from(status))
        .bind(ip)
        .execute(db)
        .await;
    if let Err(e) = r {
        tracing::error!("security_log: {e}");
    }
}

/// Đặt BÊN TRONG `auth_middleware` để đã có `User`.
pub async fn record(State(st): State<AppState>, req: Request, next: Next) -> Response {
    let Some(uid) = req.extensions().get::<User>().map(|u| u.id) else {
        return next.run(req).await;
    };
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let query = req.uri().query().unwrap_or("").to_string();
    let ip = req.headers().get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let res = next.run(req).await;
    let status = res.status().as_u16();
    if should_log(&method, &path, &query, status) {
        write(&st.pg, uid, method.as_str(), &path, status, &ip).await;
    }
    res
}

// ── Xem nhật ký ────────────────────────────────────────────────────────────────────────────
const FILTER: &str = "WHERE (?1 = '' OR (?1 = 'ok' AND s.status < 400) OR (?1 = 'denied' AND s.status = 403) OR (?1 = 'error' AND s.status >= 400 AND s.status <> 403)) \
  AND (?2 = 0 OR s.user_id = ?2) AND (?3 = '' OR s.created_at >= ?3) AND (?4 = '' OR s.created_at <= ?4) AND (?5 = '' OR instr(s.path, ?5) > 0)";

async fn page(db: &PgPool, q: &HashMap<String, String>) -> Result<Value, sqlx::Error> {
    let g = |k: &str| q.get(k).map(|v| v.trim().to_string()).unwrap_or_default();
    let result = g("result");
    let user_id: i64 = g("user_id").parse().unwrap_or(0);
    let day = |v: String, t: &str| if v.is_empty() { v } else { format!("{v} {t}") };
    let (from, to, needle) = (day(g("from"), "00:00:00"), day(g("to"), "23:59:59"), g("q"));
    let page: i64 = g("page").parse().unwrap_or(1).clamp(1, 100_000);
    let count_sql = format!("SELECT COUNT(*) FROM security_log s {FILTER}");
    let list_sql = format!(
        "SELECT s.id, s.user_id, s.method, s.path, s.status, s.ip, s.created_at, u.full_name FROM security_log s LEFT JOIN users u ON u.id = s.user_id {FILTER} ORDER BY s.id DESC LIMIT 50 OFFSET ?6"
    );
    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(count_sql))
        .bind(&result).bind(user_id).bind(&from).bind(&to).bind(&needle)
        .fetch_one(db)
        .await?;
    let rows = sqlx::query(sqlx::AssertSqlSafe(list_sql))
        .bind(&result).bind(user_id).bind(&from).bind(&to).bind(&needle).bind((page - 1) * 50)
        .fetch_all(db)
        .await?;
    let items: Vec<Value> = rows
        .iter()
        .map(|r| {
            json!({
                // Giữ cả `user_id`: tên có thể trống khi tài khoản đã bị xóa, mà nhật ký bảo mật thì
                // phải trả lời được "AI" trong mọi trường hợp.
                "id": r.get::<i64, _>("id"), "user_id": r.get::<i64, _>("user_id"),
                "method": r.get::<String, _>("method"), "path": r.get::<String, _>("path"),
                "status": r.get::<i64, _>("status"), "ip": r.get::<Option<String>, _>("ip"),
                "created_at": r.get::<String, _>("created_at"), "user_name": r.get::<Option<String>, _>("full_name"),
            })
        })
        .collect();
    Ok(json!({ "total": total, "items": items }))
}

async fn list(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Response {
    if !u.can("admin.audit.view") {
        return err(StatusCode::FORBIDDEN, "Bạn không có quyền xem nhật ký");
    }
    match page(&st.pg, &q).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => {
            tracing::error!("security_log list: {e}");
            err(StatusCode::INTERNAL_SERVER_ERROR, "Không tải được nhật ký")
        }
    }
}

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/admin/security-log", get(list))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chon_dung_yeu_cau_can_ghi() {
        assert!(should_log(&Method::GET, "/api/tasks/1", "", 403), "mọi lần bị từ chối");
        assert!(should_log(&Method::PUT, "/api/admin/users/2", "", 200));
        assert!(should_log(&Method::DELETE, "/api/docs/3", "", 200), "mọi lần xóa");
        assert!(should_log(&Method::GET, "/api/admin/users", "format=csv", 200), "xuất dữ liệu");
        assert!(!should_log(&Method::GET, "/api/admin/users", "q=a", 200));
        assert!(!should_log(&Method::POST, "/api/tasks", "", 200));
        assert!(!should_log(&Method::GET, "/api/public/forms/abc", "", 403), "đường dẫn công khai có thể chứa mã");
    }

    #[tokio::test]
    async fn loc_theo_ket_qua_va_nguoi() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for (uid, status) in [(1, 200), (1, 403), (2, 403), (2, 500)] {
            write(&db, uid, "PUT", "/api/admin/x", status, "").await;
        }
        let total = |pairs: &[(&str, &str)]| {
            let q: HashMap<String, String> = pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
            let db = db.clone();
            async move { page(&db, &q).await.unwrap()["total"].as_i64().unwrap() }
        };
        assert_eq!(total(&[]).await, 4);
        assert_eq!(total(&[("result", "denied")]).await, 2);
        assert_eq!(total(&[("result", "ok")]).await, 1);
        assert_eq!(total(&[("result", "error")]).await, 1);
        assert_eq!(total(&[("user_id", "2"), ("result", "denied")]).await, 1);
    }
}
