//! Liên kết mời tài khoản khách: quản trị tạo liên kết có hạn, người được mời tự đặt tên đăng nhập và mật khẩu.
//! Mỗi liên kết dùng một lần; phân hệ được dùng và hạn tài khoản do người mời định sẵn.

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use platform_core::{auth, PgPool, User};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::Row;

use crate::account::{audit, rate_hit};
use crate::auth::{csrf_ok, err, AuthUser};
use crate::AppState;

type Out = Result<Response, Response>;

fn digest(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}
fn bad(m: &str) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
fn fail(e: sqlx::Error) -> Response {
    tracing::error!("invites: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Không thực hiện được")
}
/// Tạo tài khoản kèm vai trò nên cần cả hai quyền, như khi tạo tay.
fn may(u: &User) -> Result<(), Response> {
    if u.can("admin.users.manage") && u.can("admin.roles.manage") {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "Bạn không có quyền mời tài khoản khách"))
    }
}

async fn list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    may(&u)?;
    let rows = sqlx::query(
        "SELECT i.id, i.note, i.modules, i.account_days, i.expires_at, i.created_at, i.used_at, i.revoked_at, c.full_name AS by_name, n.username AS used_username, \
         i.expires_at < datetime('now','localtime') AS expired FROM guest_invites i LEFT JOIN users c ON c.id = i.created_by LEFT JOIN users n ON n.id = i.used_by ORDER BY i.id DESC LIMIT 200",
    )
    .fetch_all(&st.pg)
    .await
    .map_err(fail)?;
    let items: Vec<Value> = rows
        .iter()
        .map(|r| {
            let text = |k: &str| r.get::<Option<String>, _>(k);
            let status = if text("used_at").is_some() { "used" } else if text("revoked_at").is_some() { "revoked" } else if r.get::<i64, _>("expired") != 0 { "expired" } else { "open" };
            json!({ "id": r.get::<i64, _>("id"), "note": text("note"), "modules": serde_json::from_str::<Value>(&text("modules").unwrap_or_default()).unwrap_or(json!([])),
                "account_days": r.get::<i64, _>("account_days"), "expires_at": text("expires_at"), "created_at": text("created_at"),
                "created_by_name": text("by_name"), "used_username": text("used_username"), "status": status })
        })
        .collect();
    Ok(Json(json!({ "items": items })).into_response())
}

async fn issue(db: &PgPool, by: i64, b: &Value) -> Result<(String, String), Response> {
    let modules = platform_core::rbac::guest_allowed_modules(Some(&b.get("modules").cloned().unwrap_or(json!([])).to_string()));
    if modules.is_empty() {
        return Err(bad("Chọn ít nhất một phân hệ cho khách"));
    }
    let hours = b.get("valid_hours").and_then(Value::as_i64).unwrap_or(72);
    let days = b.get("account_days").and_then(Value::as_i64).unwrap_or(30);
    if !(1..=720).contains(&hours) || !(1..=365).contains(&days) {
        return Err(bad("Hạn liên kết 1–720 giờ, hạn tài khoản 1–365 ngày"));
    }
    let note: String = b.get("note").and_then(Value::as_str).unwrap_or("").trim().chars().take(200).collect();
    let Some(token) = platform_core::security::random_token() else { return Err(bad("Không sinh được mã, hãy thử lại")) };
    let expires: String = sqlx::query_scalar("SELECT datetime('now','localtime', ?)").bind(format!("+{hours} hours")).fetch_one(db).await.map_err(fail)?;
    sqlx::query("INSERT INTO guest_invites (token_hash, note, modules, account_days, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))")
        .bind(digest(&token))
        .bind(note)
        .bind(json!(modules).to_string())
        .bind(days)
        .bind(&expires)
        .bind(by)
        .execute(db)
        .await
        .map_err(fail)?;
    Ok((token, expires))
}

async fn create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    if !csrf_ok(&h) {
        return Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"));
    }
    may(&u)?;
    let (token, expires) = issue(&st.pg, u.id, &b).await?;
    audit(&st.pg, Some(u.id), "invite.create", "guest_invite", None, &format!("Tạo liên kết mời khách, hạn {expires}"), "").await;
    Ok(Json(json!({ "token": token, "expires_at": expires })).into_response())
}

async fn revoke(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    if !csrf_ok(&h) {
        return Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"));
    }
    may(&u)?;
    let n = sqlx::query("UPDATE guest_invites SET revoked_at = datetime('now','localtime') WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL")
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(fail)?
        .rows_affected();
    if n == 0 {
        return Err(bad("Liên kết không còn hiệu lực để thu hồi"));
    }
    audit(&st.pg, Some(u.id), "invite.revoke", "guest_invite", Some(id), "Thu hồi liên kết mời khách", "").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Nhận lời mời: tạo tài khoản khách. Mã chỉ dùng được một lần (giành trong cùng giao dịch).
async fn redeem(db: &PgPool, b: &Value) -> Result<i64, Response> {
    let gs = |k: &str| b.get(k).and_then(Value::as_str).unwrap_or("").trim().to_string();
    let (token, username, full_name) = (gs("token"), gs("username").to_lowercase(), gs("full_name"));
    let password = b.get("password").and_then(Value::as_str).unwrap_or("");
    if !(3..=50).contains(&username.len()) || !username.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return Err(bad("Tên đăng nhập 3–50 ký tự: chữ không dấu, số, dấu chấm, gạch"));
    }
    if full_name.is_empty() || full_name.chars().count() > 120 {
        return Err(bad("Nhập họ và tên"));
    }
    let hashed = digest(&token);
    let open = "token_hash = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at >= datetime('now','localtime')";
    let invite = sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id, modules, account_days, created_by FROM guest_invites WHERE {open}")))
        .bind(&hashed)
        .fetch_optional(db)
        .await
        .map_err(fail)?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "Liên kết mời không còn hiệu lực"))?;
    crate::policy::check(db, None, password).await.map_err(|m| bad(&m))?;
    let phc = auth::hash_password(password).map_err(|_| bad("Không đặt được mật khẩu"))?;
    let mut tx = db.begin().await.map_err(fail)?;
    let id: i64 = invite.get("id");
    let claimed = sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE guest_invites SET used_at = datetime('now','localtime') WHERE {open}")))
        .bind(&hashed)
        .execute(&mut *tx)
        .await
        .map_err(fail)?
        .rows_affected();
    if claimed != 1 {
        return Err(err(StatusCode::NOT_FOUND, "Liên kết mời không còn hiệu lực"));
    }
    let taken: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE lower(username) = ?").bind(&username).fetch_one(&mut *tx).await.map_err(fail)?;
    if taken > 0 {
        return Err(bad("Tên đăng nhập đã có người dùng"));
    }
    let uid = sqlx::query(
        "INSERT INTO users (username, full_name, password_hash, status, must_change_password, account_type, allowed_modules, expires_at, created_at, updated_at, password_changed_at) \
         VALUES (?, ?, ?, 'active', 0, 'guest', ?, date('now','localtime', ?), datetime('now','localtime'), datetime('now','localtime'), datetime('now','localtime'))",
    )
    .bind(&username)
    .bind(&full_name)
    .bind(phc)
    .bind(invite.get::<String, _>("modules"))
    .bind(format!("+{} days", invite.get::<i64, _>("account_days")))
    .execute(&mut *tx)
    .await
    .map_err(fail)?
    .last_insert_rowid();
    sqlx::query("INSERT INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'staff'").bind(uid).execute(&mut *tx).await.map_err(fail)?;
    sqlx::query("UPDATE guest_invites SET used_by = ? WHERE id = ?").bind(uid).bind(id).execute(&mut *tx).await.map_err(fail)?;
    tx.commit().await.map_err(fail)?;
    Ok(uid)
}

async fn accept(State(st): State<AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    if !csrf_ok(&h) {
        return Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"));
    }
    let ip = h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if !rate_hit(&st.pg, &format!("invite:{ip}"), 10, 600_000).await {
        return Err(err(StatusCode::TOO_MANY_REQUESTS, "Thử quá nhiều lần, hãy đợi ít phút"));
    }
    let uid = redeem(&st.pg, &b).await?;
    audit(&st.pg, Some(uid), "invite.accept", "user", Some(uid), "Nhận liên kết mời, tạo tài khoản khách", &ip).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/admin/invites", get(list).post(create))
        .route("/api/admin/invites/{id}", delete(revoke))
        .route("/api/public/invite/accept", post(accept))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn moi_dung_mot_lan_va_khong_cap_phan_he_cam() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        sqlx::query("INSERT OR IGNORE INTO roles (id, code, name) VALUES (70,'staff','Nhân viên')").execute(&db).await.unwrap();
        assert!(issue(&db, 1, &json!({"modules": ["hrm", "admin"]})).await.is_err(), "chỉ toàn phân hệ cấm");
        let (token, _) = issue(&db, 1, &json!({"modules": ["tasks", "payroll"]})).await.unwrap();
        let body = |u: &str| json!({"token": token, "username": u, "full_name": "Khách", "password": "Matkhau123"});
        assert!(redeem(&db, &json!({"token": "sai", "username": "kh1", "full_name": "K", "password": "Matkhau123"})).await.is_err());
        let uid = redeem(&db, &body("kh1")).await.unwrap();
        assert!(redeem(&db, &body("kh2")).await.is_err(), "dùng một lần");
        let row = sqlx::query("SELECT account_type, allowed_modules, expires_at FROM users WHERE id = ?").bind(uid).fetch_one(&db).await.unwrap();
        assert_eq!(row.get::<String, _>("account_type"), "guest");
        assert_eq!(row.get::<String, _>("allowed_modules"), r#"["tasks"]"#);
        assert!(row.get::<Option<String>, _>("expires_at").is_some());
    }
}
