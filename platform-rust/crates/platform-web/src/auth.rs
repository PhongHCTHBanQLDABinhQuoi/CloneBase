//! auth — tầng HTTP xác thực của gateway (Axum).
//!
//! Cung cấp:
//!   * `auth_middleware` — đọc cookie `qtdh_sid`, tra phiên + nạp User vào request extensions.
//!   * `AuthUser` — extractor lấy User đã xác thực (401 nếu chưa đăng nhập).
//!   * handler `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`,
//!     `POST /api/auth/change-password`.
//!
//! CSRF: mọi request đổi trạng thái phải mang header `X-Requested-With: qtdh` (giống Node).
//! Khoá mềm: sai mật khẩu đủ `MAX_FAILED` lần ⇒ khoá `LOCK_MINUTES` phút.

use axum::extract::{FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use platform_core::{auth, rbac, User};
use serde::Deserialize;
use serde_json::{json, Value};
use time::Duration;

use crate::AppState;

const CSRF_HEADER: &str = "x-requested-with";
const CSRF_VALUE: &str = "qtdh";
const MAX_FAILED: i32 = 5;
const LOCK_MINUTES: i32 = 15;

pub fn csrf_ok(headers: &HeaderMap) -> bool {
    headers
        .get(CSRF_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| v == CSRF_VALUE)
        .unwrap_or(false)
}

pub fn err(status: StatusCode, msg: &str) -> Response {
    (status, Json(json!({ "error": msg }))).into_response()
}

/// Dựng cookie phiên `qtdh_sid` (httpOnly, SameSite=Lax, path=/, hạn 7 ngày).
fn session_cookie(token: &str, secure: bool) -> Cookie<'static> {
    Cookie::build((auth::SESSION_COOKIE, token.to_owned()))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/")
        .secure(secure)
        .max_age(Duration::days(auth::SESSION_TTL_DAYS as i64))
        .build()
}

// ── Middleware + extractor ──────────────────────────────────────────────────

/// Đọc cookie phiên → tra `sessions` → nạp `User` vào `req.extensions`. Luôn gọi `next`
/// (route công khai vẫn chạy; route cần quyền dùng extractor `AuthUser` để chặn).
pub async fn auth_middleware(
    State(st): State<AppState>,
    jar: CookieJar,
    mut req: Request,
    next: Next,
) -> Response {
    if let Some(cookie) = jar.get(auth::SESSION_COOKIE) {
        let token = cookie.value().to_string();
        if let Ok(Some(uid)) = auth::lookup_session(&st.pg, &token).await {
            if let Ok(Some(user)) = rbac::load_user(&st.pg, uid).await {
                req.extensions_mut().insert(user);
            }
        }
    }
    next.run(req).await
}

/// Extractor: User đã xác thực (do `auth_middleware` đặt vào extensions). 401 nếu không có.
pub struct AuthUser(pub User);

impl<S: Send + Sync> FromRequestParts<S> for AuthUser {
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        parts
            .extensions
            .get::<User>()
            .cloned()
            .map(AuthUser)
            // Cùng lời với `requireAuth` của Node (server/core/auth.js) — giao diện hiển thị nguyên văn.
            .ok_or_else(|| err(StatusCode::UNAUTHORIZED, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"))
    }
}

// ── Handlers ────────────────────────────────────────────────────────────────

/// Nạp `full_name` + `title` (hiển thị trên AppShell) cho response auth.
/// Giao diện Vue đọc response **phẳng** (`user.value = me`), nên KHÔNG bọc `{user:{…}}`.
async fn load_profile(pg: &sqlx::SqlitePool, id: i64) -> (String, Option<String>) {
    sqlx::query_as::<_, (String, Option<String>)>(
        "SELECT full_name, title FROM users WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pg)
    .await
    .ok()
    .flatten()
    .unwrap_or_else(|| (String::new(), None))
}

#[derive(Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
}

/// POST /api/auth/login — xác thực username/password, mở phiên, đặt cookie.
pub async fn login(
    State(st): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<LoginReq>,
) -> Response {
    if !csrf_ok(&headers) {
        return err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh");
    }

    // Node: username UNIQUE COLLATE NOCASE + login dùng lower(username). Chuẩn hoá về chữ thường.
    let username = body.username.trim().to_lowercase();
    let row: Option<(i64, Option<String>, i64, i64, i64, i64)> = match sqlx::query_as(
        "SELECT id, password_hash, \
                CASE WHEN status = 'active' THEN 1 ELSE 0 END AS active, \
                CASE WHEN locked_until IS NOT NULL AND locked_until > datetime('now','localtime') \
                     THEN 1 ELSE 0 END AS locked, \
                must_change_password, failed_logins \
         FROM users WHERE lower(username) = ? AND deleted_at IS NULL",
    )
    .bind(&username)
    .fetch_optional(&st.pg)
    .await
    {
        Ok(r) => r,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn"),
    };

    // Thông báo chung để không lộ tài khoản nào tồn tại.
    let Some((uid, phc_opt, active_i, locked_i, must_change_i, _failed)) = row else {
        return err(StatusCode::UNAUTHORIZED, "sai tài khoản hoặc mật khẩu");
    };
    let is_active = active_i != 0;
    let locked = locked_i != 0;
    let must_change = must_change_i != 0;
    // Tài khoản dịch vụ (password_hash NULL) không đăng nhập bằng mật khẩu.
    let Some(phc) = phc_opt else {
        return err(StatusCode::UNAUTHORIZED, "sai tài khoản hoặc mật khẩu");
    };
    if !is_active {
        return err(StatusCode::FORBIDDEN, "tài khoản đã bị vô hiệu hoá");
    }
    if locked {
        return err(
            StatusCode::TOO_MANY_REQUESTS,
            "tài khoản tạm khoá do đăng nhập sai nhiều lần, thử lại sau",
        );
    }

    if !auth::verify_password(&body.password, &phc) {
        // tăng đếm sai; đạt ngưỡng ⇒ khoá mềm.
        let _ = sqlx::query(
            "UPDATE users SET failed_logins = failed_logins + 1, \
             locked_until = CASE WHEN failed_logins + 1 >= ? \
                                 THEN datetime('now','localtime', '+' || ? || ' minutes') \
                                 ELSE locked_until END \
             WHERE id = ?",
        )
        .bind(MAX_FAILED)
        .bind(LOCK_MINUTES)
        .bind(uid)
        .execute(&st.pg)
        .await;
        return err(StatusCode::UNAUTHORIZED, "sai tài khoản hoặc mật khẩu");
    }

    // Thành công: reset đếm sai + mở phiên.
    let _ = sqlx::query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?")
        .bind(uid)
        .execute(&st.pg)
        .await;

    // Nâng cấp hash scrypt cũ (Node) sang Argon2id — trong suốt với người dùng.
    if auth::needs_rehash(&phc) {
        if let Ok(new_hash) = auth::hash_password(&body.password) {
            let _ = sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?")
                .bind(&new_hash)
                .bind(uid)
                .execute(&st.pg)
                .await;
        }
    }

    let token = match auth::create_session(&st.pg, uid).await {
        Ok(t) => t,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "không tạo được phiên"),
    };
    let user = match rbac::load_user(&st.pg, uid).await {
        Ok(Some(u)) => u,
        _ => return err(StatusCode::INTERNAL_SERVER_ERROR, "không nạp được người dùng"),
    };

    let (full_name, title) = load_profile(&st.pg, uid).await;
    let jar = jar.add(session_cookie(&token, st.cookie_secure));
    (
        jar,
        Json(json!({
            "id": user.id,
            "username": user.username,
            "full_name": full_name,
            "title": title,
            "is_admin": user.is_admin,
            "perms": user.perms,
            "must_change_password": must_change,
        })),
    )
        .into_response()
}

/// POST /api/auth/logout — huỷ phiên + xoá cookie.
pub async fn logout(State(st): State<AppState>, jar: CookieJar, headers: HeaderMap) -> Response {
    if !csrf_ok(&headers) {
        return err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh");
    }
    if let Some(c) = jar.get(auth::SESSION_COOKIE) {
        let _ = auth::destroy_session(&st.pg, c.value()).await;
    }
    let removal = Cookie::build((auth::SESSION_COOKIE, "")).path("/").build();
    let jar = jar.remove(removal);
    (jar, Json(json!({ "ok": true }))).into_response()
}

/// GET /api/auth/me — thông tin người dùng hiện tại.
pub async fn me(State(st): State<AppState>, user: Option<axum::Extension<User>>) -> Response {
    // Node trả lời riêng cho tuyến này (server/core/routes.js): "Chưa đăng nhập".
    let Some(axum::Extension(user)) = user else {
        return err(StatusCode::UNAUTHORIZED, "Chưa đăng nhập");
    };
    let must_change: Option<i64> =
        sqlx::query_scalar("SELECT must_change_password FROM users WHERE id = ?")
            .bind(user.id)
            .fetch_optional(&st.pg)
            .await
            .ok()
            .flatten();
    let (full_name, title) = load_profile(&st.pg, user.id).await;
    Json(json!({
        "id": user.id,
        "username": user.username,
        "full_name": full_name,
        "title": title,
        "is_admin": user.is_admin,
        "perms": user.perms,
        "must_change_password": must_change.map(|v| v != 0).unwrap_or(false),
    }))
    .into_response()
}

#[derive(Deserialize)]
pub struct ChangePwReq {
    pub old_password: String,
    pub new_password: String,
}

/// POST /api/auth/change-password — đổi mật khẩu; vô hiệu hoá các phiên KHÁC.
pub async fn change_password(
    State(st): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    AuthUser(user): AuthUser,
    Json(body): Json<ChangePwReq>,
) -> Response {
    if !csrf_ok(&headers) {
        return err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh");
    }
    if auth::validate_password_policy(&body.new_password).is_err() {
        return err(
            StatusCode::BAD_REQUEST,
            "mật khẩu mới không đạt: tối thiểu 8 ký tự, có cả chữ và số",
        );
    }

    let phc: Option<String> = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = ?")
        .bind(user.id)
        .fetch_optional(&st.pg)
        .await
        .ok()
        .flatten();
    let Some(phc) = phc else {
        return err(StatusCode::UNAUTHORIZED, "chưa đăng nhập");
    };
    if !auth::verify_password(&body.old_password, &phc) {
        return err(StatusCode::UNAUTHORIZED, "mật khẩu hiện tại không đúng");
    }

    let new_hash = match auth::hash_password(&body.new_password) {
        Ok(h) => h,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "không băm được mật khẩu"),
    };
    if sqlx::query(
        "UPDATE users SET password_hash = ?, must_change_password = 0, \
         updated_at = datetime('now','localtime') WHERE id = ?",
    )
    .bind(&new_hash)
    .bind(user.id)
    .execute(&st.pg)
    .await
    .is_err()
    {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "không cập nhật được mật khẩu");
    }

    // Vô hiệu hoá các phiên khác (giữ phiên hiện tại).
    match jar.get(auth::SESSION_COOKIE).map(|c| auth::hash_token(c.value())) {
        Some(current) => {
            let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
                .bind(user.id)
                .bind(current)
                .execute(&st.pg)
                .await;
        }
        None => {
            let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ?")
                .bind(user.id)
                .execute(&st.pg)
                .await;
        }
    }

    Json(json!({ "ok": true })).into_response()
}

// ── Phân quyền per-request (requirePerm) ─────────────────────────────────────

/// Chặn nếu `user` KHÔNG có `perm` (admin giữ `*` nên luôn qua). Trả `Err(403)` để handler
/// dùng toán tử `?`. Handler được bảo vệ nên khai báo trả `Result<Response, Response>`
/// (cả Ok lẫn Err đều `IntoResponse`). Đây là bản Rust của `requirePerm` bên Node.
pub fn forbid_unless(user: &User, perm: &str) -> Result<(), Response> {
    if user.can(perm) {
        Ok(())
    } else {
        Err(err(
            StatusCode::FORBIDDEN,
            "bạn không có quyền dùng chức năng này",
        ))
    }
}

/// GET /api/_platform/users — liệt kê người dùng (cần quyền `admin.users.view`; admin `*` qua).
/// Namespace `_platform` do gateway Rust sở hữu — KHÔNG đụng/đè module nào của Node.
/// Đây cũng là route đầu tiên minh hoạ enforcement phân quyền trên dữ liệu thật trong PG.
pub async fn list_users(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Response, Response> {
    forbid_unless(&user, "admin.users.view")?;
    let rows: Vec<(i64, String, String, i64)> = sqlx::query_as(
        "SELECT id, username, full_name, \
                CASE WHEN status = 'active' THEN 1 ELSE 0 END AS is_active \
         FROM users WHERE deleted_at IS NULL ORDER BY username",
    )
    .fetch_all(&st.pg)
    .await
    .map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn"))?;
    let users: Vec<Value> = rows
        .into_iter()
        .map(|(id, username, full_name, is_active)| {
            json!({ "id": id, "username": username, "full_name": full_name, "is_active": is_active != 0 })
        })
        .collect();
    Ok(Json(json!({ "users": users })).into_response())
}
