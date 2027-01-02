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
pub(crate) fn session_cookie(token: &str, secure: bool, remember: bool) -> Cookie<'static> {
    let c = Cookie::build((auth::SESSION_COOKIE, token.to_owned()))
        .http_only(true)
        .same_site(SameSite::Lax)
        .path("/")
        .secure(secure);
    // Không ghi nhớ: không đặt Max-Age, trình duyệt bỏ cookie khi đóng. Hạn phiên ở máy chủ không đổi.
    if remember { c.max_age(Duration::days(auth::SESSION_TTL_DAYS as i64)).build() } else { c.build() }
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
            let acc = account_state(&st.pg, uid).await;
            if acc.service || acc.expired {
                // Khớp `sessionMiddleware` của Node: tài khoản dịch vụ không có phiên giao diện; tài khoản quá hạn
                // bị vô hiệu hoá và huỷ mọi phiên ngay ở yêu cầu đầu tiên (không chờ tác vụ 00:05).
                if acc.expired {
                    let _ = sqlx::query("UPDATE users SET status = 'disabled', updated_at = datetime('now','localtime') WHERE id = ? AND status = 'active'")
                        .bind(uid)
                        .execute(&st.pg)
                        .await;
                }
                let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ?").bind(uid).execute(&st.pg).await;
            } else if let Ok(Some(user)) = rbac::load_user(&st.pg, uid).await {
                // Cổng chung (`requireAuth` của Node) cho các tuyến DO RUST PHỤC VỤ: `MatchedPath` chỉ có ở tuyến
                // đã khai, tuyến rơi xuống `fallback` thì Node tự áp đúng luật này.
                let owned = req.extensions().get::<axum::extract::MatchedPath>().is_some();
                if owned {
                    if let Some((msg, code)) = gate_decision(req.uri().path(), &acc) {
                        crate::security_log::write(&st.pg, uid, req.method().as_str(), req.uri().path(), 403, "").await;
                        return (StatusCode::FORBIDDEN, Json(json!({ "error": msg, "details": { "code": code } }))).into_response();
                    }
                }
                req.extensions_mut().insert(user);
            }
        }
    }
    next.run(req).await
}

/// Trạng thái tài khoản cần cho cổng chung — đọc riêng để KHÔNG đổi cấu trúc `User` dùng khắp các phân hệ.
#[derive(Debug, Default, Clone)]
pub(crate) struct Account {
    pub guest: bool,
    pub service: bool,
    pub expired: bool,
    pub must_change: bool,
    pub must_setup_2fa: bool,
    /// Phân hệ khách được dùng (đã bỏ các phân hệ cấm).
    pub allowed: Vec<String>,
}

/// Đường dẫn lõi tài khoản khách luôn dùng được (khớp `GUEST_CORE` của Node).
const GUEST_CORE: &[&str] = &["auth", "me", "events", "directory", "notifications", "files", "comments", "search", "home", "avatars", "groups", "meta"];

pub(crate) async fn account_state(pg: &sqlx::SqlitePool, uid: i64) -> Account {
    // Cột của Node (account_type, allowed_modules, expires_at, totp_secret) có thể chưa tồn tại trên CSDL chưa từng
    // chạy Node ⇒ truy vấn lỗi thì coi là tài khoản thường (các cột đó khi ấy cũng chưa có dữ liệu để vi phạm).
    type Row = (Option<String>, Option<String>, Option<i64>, i64, i64, Option<String>);
    let row: Option<Row> = sqlx::query_as(
        "SELECT account_type, allowed_modules, must_change_password, \
                CASE WHEN expires_at IS NOT NULL AND substr(expires_at, 1, 10) < date('now','localtime') THEN 1 ELSE 0 END, \
                CASE WHEN totp_secret IS NULL OR totp_secret = '' THEN 0 ELSE 1 END, \
                (SELECT value FROM settings WHERE key = 'security.require_2fa_roles') \
         FROM users WHERE id = ?",
    )
    .bind(uid)
    .fetch_optional(pg)
    .await
    .ok()
    .flatten();
    let Some((kind, allowed_raw, must_change, expired, totp_on, req2fa)) = row else { return Account::default() };
    let service = kind.as_deref() == Some("service");
    let guest = kind.as_deref() == Some("guest");
    // Vai trò bắt buộc 2FA (settings `security.require_2fa_roles`): chưa bật thì chỉ được vào phần thiết lập.
    let must_setup_2fa = totp_on == 0 && !service && role_requires_2fa(pg, uid, req2fa).await;
    Account {
        guest,
        service,
        expired: expired != 0,
        must_change: must_change.unwrap_or(0) != 0 || crate::policy::expired(pg, uid).await,
        must_setup_2fa,
        allowed: if guest { rbac::guest_allowed_modules(allowed_raw.as_deref()) } else { vec![] },
    }
}

/// Người này có mang vai trò (trực tiếp hoặc qua nhóm còn hiệu lực) bị bắt buộc bật 2FA không.
async fn role_requires_2fa(pg: &sqlx::SqlitePool, uid: i64, req2fa: Option<String>) -> bool {
    let required: Vec<String> = req2fa.and_then(|v| serde_json::from_str::<Vec<String>>(&v).ok()).unwrap_or_default();
    if required.is_empty() {
        return false;
    }
    let roles: Vec<(String,)> = sqlx::query_as(
        "SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? \
         UNION \
         SELECT r.code FROM user_group_members m \
           JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
           JOIN user_group_roles gr ON gr.group_id = m.group_id \
           JOIN roles r ON r.id = gr.role_id \
          WHERE m.user_id = ? AND r.code <> 'admin'",
    )
    .bind(uid)
    .bind(uid)
    .fetch_all(pg)
    .await
    .unwrap_or_default();
    roles.iter().any(|(c,)| required.contains(c))
}

/// Như trên, tự đọc cấu hình — dùng cho trang bảo mật cá nhân.
pub(crate) async fn twofa_required(pg: &sqlx::SqlitePool, uid: i64) -> bool {
    let req: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT value FROM settings WHERE key = 'security.require_2fa_roles'")
        .fetch_optional(pg)
        .await
        .ok()
        .flatten()
        .flatten();
    role_requires_2fa(pg, uid, req).await
}

/// Phần thuần của cổng chung: trả `(lời lỗi, mã)` nếu phải chặn 403. Cùng thứ tự + cùng lời với `requireAuth` của Node.
pub(crate) fn gate_decision(path: &str, acc: &Account) -> Option<(&'static str, &'static str)> {
    if !path.starts_with("/api/") {
        return None;
    }
    let seg = path.split('/').nth(2).unwrap_or("");
    // Tuyến công khai (biểu mẫu, tra cứu) và thông tin trang đăng nhập: Node cũng không đặt sau `requireAuth`.
    if seg == "public" || seg == "meta" {
        return None;
    }
    if acc.guest && !(acc.allowed.iter().any(|m| m == seg) || GUEST_CORE.contains(&seg)) {
        return Some(("Tài khoản khách không được dùng chức năng này", "GUEST_FORBIDDEN"));
    }
    if acc.must_change && !path.starts_with("/api/auth/") {
        return Some(("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống", "MUST_CHANGE_PASSWORD"));
    }
    if acc.must_setup_2fa && !path.starts_with("/api/auth/") && !path.starts_with("/api/me/2fa/") && path != "/api/me/security" {
        return Some(("Vai trò của bạn bắt buộc bật xác thực hai lớp trước khi sử dụng hệ thống", "MUST_SETUP_2FA"));
    }
    None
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
pub(crate) async fn load_profile(pg: &sqlx::SqlitePool, id: i64) -> (String, Option<String>) {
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
    /// `false` = cookie chỉ sống tới khi đóng trình duyệt. Không gửi thì giữ cách cũ (cookie có hạn).
    pub remember: Option<bool>,
}

/// POST /api/auth/login — xác thực username/password, mở phiên, đặt cookie.
/// Dòng 569 — địa chỉ gọi tới có nằm trong dải được phép đăng nhập không.
///
/// Cấu hình rỗng / chưa đặt ⇒ **không giới hạn** (đúng như trước khi có tính năng này). Lỗi đọc cấu
/// hình cũng ⇒ không giới hạn: một sự cố cơ sở dữ liệu không được biến thành khoá cửa cả cơ quan.
pub async fn ip_dang_nhap_duoc(db: &sqlx::SqlitePool, h: &HeaderMap) -> bool {
    let v: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT value FROM settings WHERE key = 'security.login_ip_allow'")
        .fetch_optional(db)
        .await
        .ok()
        .flatten()
        .flatten();
    // `settings.value` giữ JSON, nên chuỗi về kèm dấu nháy — phải bóc trước khi đem so.
    let t = match v.as_deref() {
        None => return true,
        Some(raw) => serde_json::from_str::<serde_json::Value>(raw).ok().and_then(|x| x.as_str().map(str::to_string)).unwrap_or_else(|| raw.to_string()),
    };
    if t.trim().is_empty() {
        return true;
    }
    crate::attendance::engine::ip_allowed(&client_ip(h), &t)
}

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

    // Dòng 569 — dải IP được phép đăng nhập hệ thống.
    //
    // Chặn TRƯỚC khi tra mật khẩu: ngoài dải thì không cần biết tài khoản có thật hay không, và cũng
    // không cho người ngoài dải dò mật khẩu. Vẫn ghi vào lịch sử đăng nhập để người quản trị thấy có
    // ai đó đang gõ từ ngoài dải.
    //
    // Áp cho **mọi tài khoản**, kể cả quản trị: quy chế không có ai đứng ngoài. Chống tự khoá mình
    // nằm ở chỗ LƯU cấu hình (`admin::settings_put`), không phải ở chỗ này.
    if !ip_dang_nhap_duoc(&st.pg, &headers).await {
        record_login(&st.pg, &headers, None, &username, false, Some("Địa chỉ mạng không nằm trong dải được phép đăng nhập")).await;
        return err(StatusCode::FORBIDDEN, "Địa chỉ mạng của bạn không được phép đăng nhập vào hệ thống. Liên hệ quản trị hệ thống.");
    }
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
    let acc = account_state(&st.pg, uid).await;
    if acc.service {
        record_login(&st.pg, &headers, Some(uid), &username, false, Some("Tài khoản dịch vụ không đăng nhập bằng mật khẩu")).await;
        return err(StatusCode::FORBIDDEN, "Tài khoản dịch vụ chỉ dùng mã truy cập API, không đăng nhập vào giao diện.");
    }
    if is_active && acc.expired {
        let _ = sqlx::query("UPDATE users SET status = 'disabled', updated_at = datetime('now','localtime') WHERE id = ? AND status = 'active'")
            .bind(uid)
            .execute(&st.pg)
            .await;
        let _ = sqlx::query("DELETE FROM sessions WHERE user_id = ?").bind(uid).execute(&st.pg).await;
        record_login(&st.pg, &headers, Some(uid), &username, false, Some("Tài khoản đã hết hạn sử dụng")).await;
        return err(StatusCode::FORBIDDEN, "Tài khoản đã hết hạn sử dụng. Liên hệ quản trị hệ thống nếu cần gia hạn.");
    }
    if !is_active {
        record_login(&st.pg, &headers, Some(uid), &username, false, Some("Tài khoản bị vô hiệu hóa")).await;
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
        record_login(&st.pg, &headers, Some(uid), &username, false, Some("Sai mật khẩu")).await;
        audit_login(&st.pg, &headers, None, "auth.login_failed", &format!("Đăng nhập thất bại: {}", username.chars().take(50).collect::<String>())).await;
        return err(StatusCode::UNAUTHORIZED, "sai tài khoản hoặc mật khẩu");
    }

    // Tài khoản đã bật xác thực hai lớp: đúng mật khẩu CHƯA đủ để có phiên (trước WAVE 8.7 cổng Rust tạo phiên
    // ngay ở đây ⇒ bỏ qua bước 2). Khớp `auth.login` của Node: ghi một dòng `login_challenges` (id = SHA-256 của
    // mã, hạn 5 phút) và trả `{twofa_required, challenge}`. Bước 2 `/api/auth/login/2fa` do **chính bản Rust**
    // phục vụ, KHÔNG phải Node: `account.rs:37` đăng ký tuyến, `account.rs:263` làm trọn (đếm tần suất, kiểm mã,
    // `create_session`, ghi `login_history`, ghi kiểm toán), và `main.rs:410` gộp `account::routes()` KHÔNG kèm cờ
    // nào — không nằm sau `PORTED_CORE`. Nên hễ cổng Rust đứng trước thì bước 2 là của Rust, bất kể
    // `PORTED_MODULES`. Chú thích cũ ghi "do Node" là SAI; ai rà bảo mật mà tin nó sẽ bỏ qua đúng tuyến cần soi.
    // Lỗi khi đọc cờ ⇒ coi như ĐANG bật (đóng khi hỏng); chỉ CSDL chưa có cột (chưa từng chạy Node) mới bỏ qua.
    let has_totp_col: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pragma_table_info('users') WHERE name = 'totp_secret'")
        .fetch_one(&st.pg)
        .await
        .unwrap_or(1);
    let totp_on = has_totp_col != 0
        && sqlx::query_scalar::<_, i64>("SELECT CASE WHEN totp_secret IS NULL OR totp_secret = '' THEN 0 ELSE 1 END FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(&st.pg)
            .await
            .ok()
            .flatten()
            .unwrap_or(1)
            != 0;
    if totp_on {
        let Ok(challenge) = auth::new_session_token() else {
            return err(StatusCode::INTERNAL_SERVER_ERROR, "không tạo được bước xác thực");
        };
        let ip = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        let _ = sqlx::query("DELETE FROM login_challenges WHERE expires_at < datetime('now','localtime')").execute(&st.pg).await;
        let saved = sqlx::query(
            "INSERT INTO login_challenges (id, user_id, remember, attempts, ip, created_at, expires_at) \
             VALUES (?, ?, ?, 0, ?, datetime('now','localtime'), datetime('now','localtime', '+5 minutes'))",
        )
        .bind(auth::hash_token(&challenge))
        .bind(uid)
        .bind(i64::from(body.remember != Some(false)))
        .bind(ip)
        .execute(&st.pg)
        .await;
        if saved.is_err() {
            return err(StatusCode::SERVICE_UNAVAILABLE, "Chưa thực hiện được bước xác thực hai lớp, vui lòng thử lại sau");
        }
        return Json(json!({ "twofa_required": true, "challenge": challenge })).into_response();
    }

    // Thành công: reset đếm sai + mở phiên. `last_login_at` là cột của Node — CSDL chưa có thì chạy câu rút gọn.
    if sqlx::query("UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now','localtime') WHERE id = ?")
        .bind(uid)
        .execute(&st.pg)
        .await
        .is_err()
    {
        let _ = sqlx::query("UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?").bind(uid).execute(&st.pg).await;
    }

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

    // Dấu vết phiên + lịch sử đăng nhập + nhật ký (trước WAVE 8.7 đăng nhập qua cổng Rust không để lại dòng nào).
    let _ = sqlx::query("UPDATE sessions SET ip = ?, user_agent = ?, remember = ? WHERE id = ?")
        .bind(client_ip(&headers))
        .bind(user_agent(&headers))
        .bind(i64::from(body.remember == Some(true)))
        .bind(auth::hash_token(&token))
        .execute(&st.pg)
        .await;
    record_login(&st.pg, &headers, Some(uid), &username, true, None).await;
    audit_login(&st.pg, &headers, Some(uid), "auth.login", "Đăng nhập").await;

    let (full_name, title) = load_profile(&st.pg, uid).await;
    let jar = jar.add(session_cookie(&token, st.cookie_secure, body.remember != Some(false)));
    // ĐỢT 4 — lane xlsx/docx: Node trả `{ user: publicUser(user), nav }` (`server/core/routes.js:94`).
    // Thiếu `user` thì giao diện cũ và các bộ kiểm đọc `r.data.user.…` vỡ ngay ở bước đăng nhập
    // (vd `tests/contract/timeoff-attendance/tlib.mjs:38`). Giữ nguyên các trường phẳng cho giao
    // diện Vue mới; chỉ THÊM `user` + `nav`.
    //
    // GỘP ĐỢT 4: khoá `user` là `publicUser` THẬT (35 trường), không phải bản sao khối phẳng qua
    // [`with_user_key`]; đọc hỏng thì lùi về khối phẳng để khoá `user` không bao giờ là `null`.
    let flat = json!({
        "id": user.id,
        "username": user.username,
        "full_name": full_name,
        "title": title,
        "is_admin": user.is_admin,
        "perms": user.perms,
        "must_change_password": must_change,
    });
    let public_user = pub_user_for_ui(&st.pg, uid, user.is_admin).await;
    let nav = crate::nav::nav_for(|p| user.can(p), acc.guest.then_some(acc.allowed.as_slice()));
    let nav = crate::apps::an_menu(&st.pg, nav).await;
    let mut out = flat.as_object().cloned().unwrap_or_default();
    out.insert("user".into(), public_user.unwrap_or_else(|| flat.clone()));
    out.insert("nav".into(), json!(nav));
    (jar, Json(serde_json::Value::Object(out))).into_response()
}

/// `publicUser` của Node + `is_admin`, dành cho khoá `user` của `login` và `me`.
///
/// Node (`server/core/routes.js:41`) KHÔNG trả `is_admin` trong `publicUser` — giao diện cũ của Node
/// suy quyền quản trị từ `perms` chứa `*`. Nhưng giao diện Vue của kho này đọc thẳng
/// `auth.user?.is_admin` ở hơn mười chỗ, trong đó `web/src/components/layout/nav.js:32` quyết định
/// CÓ HIỆN nhóm menu quản trị hay không, và `AppShell.vue:187` in nhãn "Quản trị hệ thống".
///
/// Trước đợt 4, khoá `user` là bản sao khối phẳng (có `is_admin`) nên giao diện chạy đúng. Khi lane
/// xlsx/docx đổi khoá đó sang `publicUser` thật, và lane training thêm `flatUser()`
/// (`web/src/stores/auth.js:11`) MỞ khoá đó ra làm người dùng hiện tại, thì `is_admin` biến mất ⇒
/// menu quản trị, thẻ Sao lưu và thẻ Người dùng tắt hết với chính tài khoản quản trị. Không bộ kiểm
/// hợp đồng nào bắt được vì không bộ nào đọc `is_admin` từ `me.user`; hai lane cũng không thấy nhau
/// vì mỗi bên chỉ sửa một nửa.
///
/// Nên khoá `user` = `publicUser` + đúng một trường thừa `is_admin`. Trường thừa là an toàn: không bộ
/// kiểm nào đòi phản hồi KHÔNG có trường lạ, và `is_admin` vốn đã nằm sẵn ở gốc phản hồi Rust nên
/// không lộ thêm gì. Đọc `publicUser` hỏng thì trả `None` để bên gọi lùi về khối phẳng.
pub(crate) async fn pub_user_for_ui(db: &sqlx::SqlitePool, uid: i64, is_admin: bool) -> Option<Value> {
    let mut v = crate::account::public_user(db, uid).await.ok()?;
    if let Some(m) = v.as_object_mut() {
        m.insert("is_admin".into(), json!(is_admin));
    }
    Some(v)
}

/// Lồng khối phẳng vào khoá `user`. Node (`server/core/routes.js`) trả `{ user: publicUser(...), nav }`;
/// giao diện Vue của bản Rust lại đọc PHẲNG (`web/src/stores/auth.js` đặt `user.value = me`), và bản đã
/// dựng sẵn trong `web/dist` cũng vậy. Giữ cả hai: các trường phẳng cho giao diện, THÊM khoá `user`.
///
/// Thiếu khoá `user`, bên gọi đọc `r.data.user.must_change_password` luôn thấy `undefined` ⇒ bỏ qua bước
/// đổi mật khẩu ⇒ tài khoản còn `must_change_password = 1` ⇒ cổng chung ([`gate_decision`]) chặn
/// 403 `MUST_CHANGE_PASSWORD` ở MỌI tuyến `/api/*` ngoài `/api/auth/*`. Đó là nguyên nhân thật của
/// "A1 HR xem danh sách :: 403" (`hrm`) và "phản hồi quyền thiếu khối finance" (`ipm-gpmb`) ở đợt 4.
///
/// CÒN DÙNG Ở: `account::login_2fa` (bước 2 của 2FA). `login` và `me` đã chuyển sang `publicUser` thật
/// nên không còn gọi hàm này; bước 2 giữ bản lồng vì chưa đo lại.
pub(crate) fn with_user_key(flat: Value) -> Value {
    let mut out = flat.clone();
    if let Some(m) = out.as_object_mut() {
        m.insert("user".into(), flat);
    }
    out
}

/// IP máy khách đã được middleware `peer_ip` chuẩn hoá vào `x-forwarded-for`.
pub(crate) fn client_ip(headers: &HeaderMap) -> String {
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|s| s.trim().to_string())
        .unwrap_or_default()
}

pub(crate) fn user_agent(headers: &HeaderMap) -> String {
    headers.get(axum::http::header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").chars().take(300).collect()
}

/// Tên trình duyệt rút gọn cho cột `login_history.browser` (bản gọn của `shortUA` bên Node).
pub(crate) fn short_ua(ua: &str) -> String {
    if ua.is_empty() {
        return "Không rõ".into();
    }
    let low = ua.to_ascii_lowercase();
    if ["curl", "wget", "python", "node", "undici", "powershell", "go-http", "okhttp", "java"].iter().any(|p| low.starts_with(p)) {
        return format!("Công cụ {}", ua.split(['/', ' ']).next().unwrap_or("").chars().take(30).collect::<String>());
    }
    let name = if low.contains("zalo") {
        "Zalo"
    } else if low.contains("edg/") {
        "Edge"
    } else if low.contains("opr/") {
        "Opera"
    } else if low.contains("firefox/") {
        "Firefox"
    } else if low.contains("chrome/") {
        "Chrome"
    } else if low.contains("safari/") {
        "Safari"
    } else {
        "Trình duyệt"
    };
    let os = if low.contains("android") {
        "Android"
    } else if low.contains("iphone") || low.contains("ipad") {
        "iOS"
    } else if low.contains("windows") {
        "Windows"
    } else if low.contains("mac os") {
        "macOS"
    } else if low.contains("linux") {
        "Linux"
    } else {
        ""
    };
    if os.is_empty() { name.to_string() } else { format!("{name} trên {os}") }
}

/// Một dòng `login_history` (bảng của Node; thiếu bảng thì bỏ qua — không chặn đăng nhập vì nhật ký).
pub(crate) async fn record_login(pg: &sqlx::SqlitePool, headers: &HeaderMap, uid: Option<i64>, username: &str, success: bool, reason: Option<&str>) {
    let ua = user_agent(headers);
    let _ = sqlx::query(
        "INSERT INTO login_history (user_id, username, success, method, reason, ip, browser, user_agent, created_at) \
         VALUES (?, ?, ?, 'password', ?, ?, ?, ?, datetime('now','localtime'))",
    )
    .bind(uid)
    .bind(username.chars().take(60).collect::<String>())
    .bind(success as i64)
    .bind(reason)
    .bind(client_ip(headers))
    .bind(short_ua(&ua))
    .bind(ua)
    .execute(pg)
    .await;
}

async fn audit_login(pg: &sqlx::SqlitePool, headers: &HeaderMap, uid: Option<i64>, action: &str, summary: &str) {
    let _ = sqlx::query(
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, ip, created_at) VALUES (?, ?, 'user', ?, ?, ?, datetime('now','localtime'))",
    )
    .bind(uid)
    .bind(action)
    .bind(uid)
    .bind(summary)
    .bind(client_ip(headers))
    .execute(pg)
    .await;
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
    // Cùng tên trường với bản Node (`user.is_guest`, `user.allowed_modules`, `nav`) nhưng đặt phẳng.
    let acc = account_state(&st.pg, user.id).await;
    let guest = acc.guest.then_some(acc.allowed.as_slice());
    let nav = crate::nav::nav_for(|p| user.can(p), guest);
    let nav = crate::apps::an_menu(&st.pg, nav).await;
    // Hạn dùng chỉ có nghĩa với tài khoản khách (hiện cạnh huy hiệu Khách).
    let expires_at: Option<String> = if acc.guest {
        sqlx::query_scalar::<_, Option<String>>("SELECT expires_at FROM users WHERE id = ?").bind(user.id).fetch_optional(&st.pg).await.ok().flatten().flatten()
    } else {
        None
    };
    // HÌNH DẠNG: trả CẢ HAI, và đây là cố ý.
    //  * Node (`server/core/routes.js:164`) trả `{ user: publicUser(u), nav }` — thông tin người dùng
    //    nằm trong khoá `user`. Bộ kiểm hợp đồng `recruit-training`/`training` đọc thẳng
    //    `data.user.id` ở dòng chuẩn bị, nên thiếu khoá đó là kịch bản chết ngay, chưa chạy ca nào.
    //  * Nhưng giao diện của chính kho này đọc PHẲNG: `web/src/stores/auth.js` đặt `user.value = me`
    //    và `web/src/components/layout/nav.js` đọc `auth.user?.nav`. Bản đã dựng sẵn trong
    //    `web/dist` cũng vậy, mà dựng lại gói đó là việc ngoài phạm vi một lane.
    // Nên: các trường phẳng giữ nguyên cho giao diện, thêm khoá `user` lồng cho đúng hợp đồng Node.
    // Đây là tập cha của cả hai, không bộ kiểm nào đòi phản hồi KHÔNG có trường thừa.
    //
    // ĐỢT 4 — lane xlsx/docx: khối phẳng thiếu hẳn `department_id`, `is_manager`, `managedDeptIds`,
    // `roles`… nên giao diện cũ (`public/js/app.js:452` đọc `me.user`) hỏng, và mọi chỗ cần phòng ban
    // của chính mình đều nhận `undefined` (bộ kiểm `requests-workflow` tạo quy trình với
    // `department_id` rỗng ⇒ trưởng phòng không còn là quản lý quy trình). Vì vậy khoá `user` dùng
    // `publicUser` THẬT, không phải bản sao khối phẳng.
    let public_user = pub_user_for_ui(&st.pg, user.id, user.is_admin).await;
    let profile = json!({
        "id": user.id,
        "username": user.username,
        "full_name": full_name,
        "title": title,
        "is_admin": user.is_admin,
        "perms": user.perms,
        "department_id": user.department_id,
        "is_manager": user.is_manager,
        "managedDeptIds": user.managed_dept_ids,
        "directReportIds": user.direct_report_ids,
        "expires_at": expires_at,
        "must_change_password": acc.must_change || must_change.map(|v| v != 0).unwrap_or(false),
        "is_guest": acc.guest,
        "allowed_modules": guest,
        "inherited_roles": crate::account::inherited_roles(&st.pg, user.id).await,
    });
    // GỘP ĐỢT 4: khoá `user` lấy thẳng `publicUser` của Node (35 trường) thay vì lồng lại khối phẳng
    // 15 trường. Khi đọc `publicUser` hỏng thì lùi về khối phẳng — vẫn còn khoá `user`, hơn là `null`.
    let mut body = profile.as_object().cloned().unwrap_or_default();
    body.insert("nav".into(), json!(nav));
    body.insert("user".into(), public_user.unwrap_or_else(|| profile.clone()));
    Json(serde_json::Value::Object(body)).into_response()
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
        // 400 như Node (`changePassword`): 401 làm giao diện tưởng hết phiên và tự đăng xuất người đang gõ nhầm.
        return err(StatusCode::BAD_REQUEST, "Mật khẩu hiện tại không đúng");
    }

    if body.new_password == body.old_password {
        return err(StatusCode::BAD_REQUEST, "Mật khẩu mới phải khác mật khẩu cũ");
    }
    if let Err(m) = crate::policy::check(&st.pg, Some(user.id), &body.new_password).await {
        return err(StatusCode::BAD_REQUEST, &m);
    }
    let new_hash = match auth::hash_password(&body.new_password) {
        Ok(h) => h,
        Err(_) => return err(StatusCode::INTERNAL_SERVER_ERROR, "không băm được mật khẩu"),
    };
    crate::policy::remember(&st.pg, user.id).await;
    if sqlx::query(
        "UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = datetime('now','localtime'), \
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
    // Đã tự đặt mật khẩu thì liên kết đặt mật khẩu còn treo không được dùng để đặt đè.
    if let Ok(mut conn) = st.pg.acquire().await {
        let _ = platform_core::bootstrap::huy_lien_ket(&mut conn, user.id).await;
    }
    crate::don_tep_mat_khau(&st.pg).await;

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

#[cfg(test)]
mod tests {
    use super::*;

    fn acc() -> Account {
        Account::default()
    }

    #[test]
    fn ordinary_account_passes_everywhere() {
        for p in ["/api/hrm/people", "/api/auth/me", "/ui/login", "/health"] {
            assert_eq!(gate_decision(p, &acc()), None, "{p}");
        }
    }

    #[test]
    fn guest_only_reaches_allowed_modules_and_core() {
        let g = Account { guest: true, allowed: vec!["news".into()], ..acc() };
        assert_eq!(gate_decision("/api/news", &g), None);
        assert_eq!(gate_decision("/api/news/12/comments", &g), None);
        assert_eq!(gate_decision("/api/auth/me", &g), None);
        assert_eq!(gate_decision("/api/notifications/count", &g), None);
        assert_eq!(gate_decision("/api/public/citizen/lookup", &g), None);
        for p in ["/api/hrm/people", "/api/meetings", "/api/goals/2", "/api/tasks", "/api/_platform/can-view/user/2", "/api/recruit/meta"] {
            assert_eq!(gate_decision(p, &g).map(|x| x.1), Some("GUEST_FORBIDDEN"), "{p}");
        }
    }

    #[test]
    fn must_change_password_only_reaches_auth() {
        let a = Account { must_change: true, ..acc() };
        assert_eq!(gate_decision("/api/auth/change-password", &a), None);
        assert_eq!(gate_decision("/api/auth/me", &a), None);
        assert_eq!(gate_decision("/api/meta", &a), None);
        assert_eq!(gate_decision("/api/tasks", &a).map(|x| x.1), Some("MUST_CHANGE_PASSWORD"));
        assert_eq!(gate_decision("/api/me/security", &a).map(|x| x.1), Some("MUST_CHANGE_PASSWORD"));
    }

    #[test]
    fn must_setup_2fa_reaches_setup_screens_only() {
        let a = Account { must_setup_2fa: true, ..acc() };
        assert_eq!(gate_decision("/api/me/2fa/setup", &a), None);
        assert_eq!(gate_decision("/api/me/security", &a), None);
        assert_eq!(gate_decision("/api/auth/logout", &a), None);
        assert_eq!(gate_decision("/api/me/profile", &a).map(|x| x.1), Some("MUST_SETUP_2FA"));
        assert_eq!(gate_decision("/api/docs/incoming", &a).map(|x| x.1), Some("MUST_SETUP_2FA"));
    }

    #[test]
    fn short_ua_names_browser_and_os() {
        assert_eq!(short_ua(""), "Không rõ");
        assert_eq!(short_ua("curl/8.4.0"), "Công cụ curl");
        assert_eq!(short_ua("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0"), "Edge trên Windows");
        assert_eq!(short_ua("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"), "Chrome trên Windows");
    }
}
#[cfg(test)]
mod session_cookie_tests {
    use super::session_cookie;

    #[test]
    fn khong_ghi_nho_thi_cookie_het_theo_trinh_duyet() {
        let c = session_cookie("t", true, false);
        assert!(c.max_age().is_none());
        assert_eq!((c.http_only(), c.secure()), (Some(true), Some(true)));
        assert!(session_cookie("t", true, true).max_age().is_some());
    }
}
