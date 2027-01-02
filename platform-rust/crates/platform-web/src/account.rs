//! account — tài khoản của chính người dùng và các bước đăng nhập phụ; khớp `server/core/routes.js`:
//! xác thực hai lớp (bật/tắt/bước 2), quên mật khẩu, hồ sơ cá nhân + quyền công khai, ảnh đại diện,
//! phiên đăng nhập, lịch sử đăng nhập, nhận thông báo qua thư.
//!
//! Mọi tuyến `/api/me/*` chỉ đụng bản ghi của chính người gọi (id lấy từ phiên, không nhận id từ ngoài).
//! Thư chỉ được XẾP HÀNG vào `email_queue`; tác vụ gửi thư (SMTP) vẫn do tiến trình Node chạy.

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use axum_extra::extract::cookie::CookieJar;
use platform_core::{auth, cau_hinh, rbac, security, PgPool, User};
use serde_json::{json, Value};
use std::collections::HashMap;

use crate::auth::{csrf_ok, err, short_ua, twofa_required, AuthUser};
use crate::policy;
use crate::tables_svc::{all, count, now_ts, one, P};
use crate::AppState;

const MAX_FAILED: i64 = 5;
const LOCK_MINUTES: i64 = 15;
const CHALLENGE_MAX_TRIES: i64 = 5;
const PENDING_TOTP_MINUTES: i64 = 15;
const RESET_MINUTES: i64 = 30;
const AVATAR_MAX: usize = 2 * 1024 * 1024;
const FORGOT_MSG: &str = "Nếu tài khoản tồn tại và có email, hướng dẫn đặt lại mật khẩu đã được gửi. Vui lòng kiểm tra hộp thư (kể cả thư rác).";

type Out = Result<Response, Response>;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/meta", get(meta))
        // Biểu trưng: KHÔNG cần đăng nhập (trang đăng nhập cũng hiện). Xử lý ở admin::platform.
        .route("/api/meta/logo", get(crate::admin::platform_logo))
        .route("/api/auth/login/2fa", post(login_2fa))
        .route("/api/auth/forgot", post(forgot))
        .route("/api/auth/reset", post(reset))
        .route("/api/me/security", get(my_security))
        .route("/api/me/2fa/setup", post(twofa_setup))
        .route("/api/me/2fa/enable", post(twofa_enable))
        .route("/api/me/2fa/disable", post(twofa_disable))
        .route("/api/me/2fa/backup-codes", post(twofa_codes))
        .route("/api/me/sessions", get(my_sessions))
        .route("/api/me/sessions/revoke-others", post(revoke_others))
        .route("/api/me/sessions/{prefix}", delete(revoke_one))
        .route("/api/me/login-history", get(my_history))
        .route("/api/me/privacy", get(privacy))
        .route("/api/me/profile", put(profile))
        .route("/api/me/notify-prefs", get(prefs_get).put(prefs_put))
        .route("/api/me/avatar", post(avatar_set).delete(avatar_remove))
        .route("/api/avatars/{id}", get(avatar_get))
}

// ── Tiện ích ───────────────────────────────────────────────────────────────────────────────
fn bad(m: &str) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("account: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn csrf(h: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(h) {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"))
    }
}
fn text(b: &Value, k: &str) -> String {
    b.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
fn ip_of(h: &HeaderMap) -> String {
    h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(|s| s.trim().to_string()).unwrap_or_default()
}
fn ua_of(h: &HeaderMap) -> String {
    h.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").chars().take(300).collect()
}
pub(crate) fn unix_now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

pub(crate) async fn run(db: &PgPool, sql: &str, ps: &[P]) -> Result<u64, Response> {
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::R(r) => q.bind(*r),
            P::S(s) => q.bind(s.clone()),
            P::N => q.bind(Option::<String>::None),
        };
    }
    q.execute(db).await.map(|r| r.rows_affected()).map_err(db_err)
}

pub(crate) async fn audit(db: &PgPool, uid: Option<i64>, action: &str, entity: &str, id: Option<i64>, summary: &str, ip: &str) {
    let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(uid)
        .bind(action)
        .bind(entity)
        .bind(id)
        .bind(summary.chars().take(500).collect::<String>())
        .bind(ip)
        .bind(now_ts())
        .execute(db)
        .await;
    if let Err(e) = r {
        tracing::error!("account audit: {e}");
    }
}

/// Như [`audit`] cho việc của chính mình, kèm cột `data` mà `audit.log` của Node ghi.
async fn audit_self(db: &PgPool, uid: i64, action: &str, summary: &str, data: Value, ip: &str) {
    let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, ip, created_at) VALUES (?, ?, 'user', ?, ?, ?, ?, ?)")
        .bind(uid)
        .bind(action)
        .bind(uid)
        .bind(summary)
        .bind(data.to_string())
        .bind(ip)
        .bind(now_ts())
        .execute(db)
        .await;
    if let Err(e) = r {
        tracing::error!("account audit: {e}");
    }
}

/// Giới hạn tần suất theo khóa (bảng `rate_events` dùng chung với Node). `false` = đã vượt.
pub(crate) async fn rate_hit(db: &PgPool, key: &str, limit: i64, window_ms: i64) -> bool {
    let now = unix_now() * 1000;
    if count(db, "SELECT COUNT(*) FROM rate_events WHERE key = ? AND at > ?", &[P::S(key.into()), P::I(now - window_ms)]).await >= limit {
        return false;
    }
    // Không ghi được thì coi như vượt (đóng khi hỏng): đây là lớp chống đoán mã.
    run(db, "INSERT INTO rate_events (key, at) VALUES (?, ?)", &[P::S(key.into()), P::I(now)]).await.is_ok()
}

/// Trả lại một lượt vừa tính — chỉ các lần trượt mới tiêu hạn mức.
async fn rate_refund(db: &PgPool, key: &str) {
    let _ = run(db, "DELETE FROM rate_events WHERE rowid = (SELECT rowid FROM rate_events WHERE key = ? ORDER BY at DESC LIMIT 1)", &[P::S(key.into())]).await;
}

fn too_many(msg: &str) -> Response {
    err(StatusCode::TOO_MANY_REQUESTS, msg)
}
const TRY_LATER: &str = "Bạn đã thử quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.";

/// Giá trị cấu hình (cột `settings.value` lưu JSON; bản cũ có thể lưu chuỗi trần).
pub(crate) async fn setting(db: &PgPool, key: &str) -> Value {
    let raw: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(db).await.ok().flatten().flatten();
    raw.map(|s| serde_json::from_str(&s).unwrap_or(Value::String(s))).unwrap_or(Value::Null)
}
async fn setting_str(db: &PgPool, key: &str, default: &str) -> String {
    match setting(db, key).await {
        Value::String(s) if !s.is_empty() => s,
        _ => default.to_string(),
    }
}

/// Tên ngắn cho tiêu đề thư và tên ứng dụng xác thực.
async fn ten_ngan(db: &PgPool) -> String {
    cau_hinh::ten_ngan_rieng(db).await.unwrap_or_else(|| cau_hinh::TEN_NGAN_MAC_DINH.into())
}

pub(crate) async fn mail_configured(db: &PgPool) -> bool {
    let host = setting_str(db, "mail.host", "").await;
    let from = setting_str(db, "mail.from_addr", "").await;
    let user = setting_str(db, "mail.user", "").await;
    !host.is_empty() && (!from.is_empty() || valid_email(&user))
}
pub(crate) fn valid_email(s: &str) -> bool {
    let bad = |c: char| c.is_whitespace() || "<>(),;:\"".contains(c);
    let Some((a, b)) = s.split_once('@') else { return false };
    !a.is_empty() && !b.contains('@') && !s.chars().any(bad) && b.match_indices('.').any(|(i, _)| i > 0 && i + 1 < b.len())
}
fn html_esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Xếp một thư vào hàng đợi (địa chỉ không hợp lệ thì bỏ qua).
pub(crate) async fn enqueue_mail(db: &PgPool, to: &str, uid: Option<i64>, kind: &str, priority: i64, title: &str, lines: &[String], link: Option<(&str, &str)>) {
    if !valid_email(to) || to.len() > 200 {
        return;
    }
    let org = ten_ngan(db).await;
    let subject: String = format!("[{org}] {title}").replace(['\r', '\n'], " ").chars().take(300).collect();
    let mut body = format!("{title}\n\n{}", lines.join("\n"));
    let mut html = format!("<h1 style=\"font-size:18px\">{}</h1>", html_esc(title));
    for l in lines {
        html.push_str(&format!("<p>{}</p>", html_esc(l)));
    }
    if let Some((label, url)) = link {
        body.push_str(&format!("\n\n{label}: {url}"));
        html.push_str(&format!("<p><a href=\"{}\">{}</a></p>", html_esc(url), html_esc(label)));
    }
    let _ = run(
        db,
        "INSERT INTO email_queue (to_addr, user_id, kind, priority, subject, body_text, body_html, status, attempts, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)",
        &[P::S(to.into()), uid.map(P::I).unwrap_or(P::N), P::S(kind.into()), P::I(priority), P::S(subject), P::S(body), P::S(html), P::S(now_ts())],
    )
    .await;
}

// ── Thông tin công khai cho trang đăng nhập ────────────────────────────────────────────────
async fn meta(State(st): State<AppState>) -> Out {
    let db = &st.pg;
    let logo = setting_str(db, "org.logo_path", "").await;
    let ver = setting_str(db, "org.logo_updated_at", "1").await;
    ok(json!({
        "appName": setting_str(db, "org.app_name", "Hệ thống Quản trị – Điều hành").await,
        "orgName": setting_str(db, "org.name", cau_hinh::TEN_CO_QUAN_MAC_DINH).await,
        "orgShort": ten_ngan(db).await,
        "parentOrg": setting_str(db, "org.parent", cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await,
        "mailEnabled": mail_configured(db).await,
        "logoUrl": if logo.is_empty() { Value::Null } else { json!(format!("/api/meta/logo?v={}", ver.replace([' ', ':'], "-"))) },
    }))
}

// ── Đăng nhập bước 2 ───────────────────────────────────────────────────────────────────────
/// Kiểm mã TOTP hoặc mã dự phòng của một người; mã đúng bị "đốt" ngay (không dùng lại được).
async fn second_factor(db: &PgPool, uid: i64, code: &str) -> Result<Option<&'static str>, Response> {
    let row: Option<(Option<String>, Option<i64>)> = sqlx::query_as("SELECT totp_secret, totp_last_step FROM users WHERE id = ?")
        .bind(uid)
        .fetch_optional(db)
        .await
        .map_err(db_err)?;
    let Some((Some(secret), last)) = row else { return Ok(None) };
    let raw = code.trim();
    let digits: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
    if digits.len() == 6 && digits.bytes().all(|b| b.is_ascii_digit()) {
        let Some(step) = security::verify_totp(&secret, &digits, unix_now(), last) else { return Ok(None) };
        // Điều kiện trong câu UPDATE chặn hai yêu cầu đồng thời dùng chung một mã.
        let n = run(db, "UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)", &[P::I(step), P::I(uid), P::I(step)]).await?;
        return Ok((n == 1).then_some("totp"));
    }
    if security::looks_like_backup_code(raw) {
        let codes: Vec<(i64, String)> = sqlx::query_as("SELECT id, code_hash FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL")
            .bind(uid)
            .fetch_all(db)
            .await
            .map_err(db_err)?;
        if let Some((id, _)) = codes.iter().find(|(_, h)| security::verify_backup_code(raw, h)) {
            let n = run(db, "UPDATE user_backup_codes SET used_at = ? WHERE id = ? AND used_at IS NULL", &[P::S(now_ts()), P::I(*id)]).await?;
            return Ok((n == 1).then_some("backup_code"));
        }
    }
    Ok(None)
}

fn challenge_expired() -> Response {
    (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Bước xác thực đã hết hạn, vui lòng đăng nhập lại", "details": { "code": "CHALLENGE_EXPIRED" } }))).into_response()
}

async fn login_history_row(db: &PgPool, h: &HeaderMap, uid: i64, username: &str, success: bool, method: &str, reason: Option<&str>) {
    let ua = ua_of(h);
    let _ = run(
        db,
        "INSERT INTO login_history (user_id, username, success, method, reason, ip, browser, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(uid), P::S(username.into()), P::I(success as i64), P::S(method.into()), reason.map(|r| P::S(r.into())).unwrap_or(P::N), P::S(ip_of(h)), P::S(short_ua(&ua)), P::S(ua), P::S(now_ts())],
    )
    .await;
}

async fn drop_challenge(db: &PgPool, cid: &str) -> Result<u64, Response> {
    run(db, "DELETE FROM login_challenges WHERE id = ?", &[P::S(cid.to_string())]).await
}

async fn login_2fa(State(st): State<AppState>, jar: CookieJar, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    if !rate_hit(db, &format!("2fa:ip:{}", ip_of(&h)), 30, 15 * 60_000).await {
        return Err(too_many(TRY_LATER));
    }
    let code = text(&b, "code");
    if code.trim().is_empty() {
        return Err(bad("Vui lòng nhập mã xác thực"));
    }
    // Dòng 473 — lối vào SSO đặt mã chờ vào cookie chỉ máy chủ đọc, không để nó nằm trên thanh địa
    // chỉ. Thân yêu cầu vẫn được ưu tiên, nên đường đăng nhập bằng mật khẩu không đổi một li nào.
    let raw_ch = {
        let t = text(&b, "challenge");
        if t.trim().is_empty() { jar.get("qtdh_sso_2fa").map(|c| c.value().to_string()).unwrap_or_default() } else { t }
    };
    if raw_ch.trim().is_empty() {
        return Err(challenge_expired());
    }
    let cid = auth::hash_token(&raw_ch);
    let ch: Option<(i64, i64, Option<String>, Option<i64>)> = sqlx::query_as("SELECT user_id, attempts, expires_at, remember FROM login_challenges WHERE id = ?")
        .bind(&cid)
        .fetch_optional(db)
        .await
        .map_err(db_err)?;
    let Some((uid, attempts, expires, remember)) = ch else { return Err(challenge_expired()) };
    let remember = remember != Some(0);
    if expires.is_none_or(|e| e < now_ts()) {
        drop_challenge(db, &cid).await?;
        return Err(challenge_expired());
    }
    let u = one(
        db,
        "SELECT username, status, COALESCE(account_type,'staff') AS account_type, \
                CASE WHEN locked_until IS NOT NULL AND locked_until > datetime('now','localtime') THEN 1 ELSE 0 END AS locked, \
                CASE WHEN expires_at IS NOT NULL AND substr(expires_at,1,10) < date('now','localtime') THEN 1 ELSE 0 END AS expired \
         FROM users WHERE id = ? AND deleted_at IS NULL AND totp_secret IS NOT NULL",
        &[P::I(uid)],
    )
    .await;
    let Some(u) = u else {
        drop_challenge(db, &cid).await?;
        return Err(challenge_expired());
    };
    let username = u["username"].as_str().unwrap_or("").to_string();
    // Trạng thái có thể đã đổi giữa hai bước (bị khóa, vô hiệu, hết hạn).
    if u["status"].as_str() != Some("active") || u["account_type"].as_str() == Some("service") || u["expired"].as_i64() == Some(1) {
        drop_challenge(db, &cid).await?;
        return Err(err(StatusCode::FORBIDDEN, "Tài khoản đã bị vô hiệu hóa. Liên hệ quản trị hệ thống."));
    }
    if u["locked"].as_i64() == Some(1) {
        drop_challenge(db, &cid).await?;
        return Err(too_many("tài khoản tạm khoá do đăng nhập sai nhiều lần, thử lại sau"));
    }
    let Some(method) = second_factor(db, uid, &code).await? else {
        run(
            db,
            "UPDATE users SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= ? THEN datetime('now','localtime', '+' || ? || ' minutes') ELSE locked_until END WHERE id = ?",
            &[P::I(MAX_FAILED), P::I(LOCK_MINUTES), P::I(uid)],
        )
        .await?;
        login_history_row(db, &h, uid, &username, false, "totp", Some("Sai mã xác thực hai lớp")).await;
        audit(db, None, "auth.login_failed", "user", None, "Bước xác thực hai lớp thất bại", &ip_of(&h)).await;
        if attempts + 1 >= CHALLENGE_MAX_TRIES {
            drop_challenge(db, &cid).await?;
            return Err((StatusCode::UNAUTHORIZED, Json(json!({ "error": "Nhập sai mã quá số lần cho phép, vui lòng đăng nhập lại", "details": { "code": "CHALLENGE_EXPIRED" } }))).into_response());
        }
        run(db, "UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?", &[P::S(cid.clone())]).await?;
        return Err(err(StatusCode::UNAUTHORIZED, "Mã xác thực không đúng hoặc đã hết hạn"));
    };
    // Mỗi bước 2 chỉ mở đúng một phiên.
    if drop_challenge(db, &cid).await? != 1 {
        return Err(challenge_expired());
    }
    run(db, "UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now','localtime') WHERE id = ?", &[P::I(uid)]).await?;
    let token = auth::create_session(db, uid).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "không tạo được phiên"))?;
    run(db, "UPDATE sessions SET ip = ?, user_agent = ?, remember = ? WHERE id = ?", &[P::S(ip_of(&h)), P::S(ua_of(&h)), P::I(i64::from(remember)), P::S(auth::hash_token(&token))]).await?;
    login_history_row(db, &h, uid, &username, true, method, None).await;
    let label = if method == "backup_code" { "Đăng nhập (dùng mã dự phòng)" } else { "Đăng nhập (xác thực hai lớp)" };
    audit(db, Some(uid), "auth.login", "user", Some(uid), label, &ip_of(&h)).await;
    let user = rbac::load_user(db, uid).await.map_err(db_err)?.ok_or_else(challenge_expired)?;
    let left = count(db, "SELECT COUNT(*) FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL", &[P::I(uid)]).await;
    let cookie = crate::auth::session_cookie(&token, st.cookie_secure, remember);
    // Node (`server/core/routes.js:109`) tra `{ user: publicUser(out.user), nav, backup_remaining }` cho BUOC 2,
    // y het buoc 1. Ban Rust truoc day chi tra PHANG dung ba truong {id, username, perms}: thieu ca khoa `user`
    // long, `full_name`, `title`, `is_admin` va `must_change_password`. Hau qua: ai BAT xac thuc hai lop thi dang
    // nhap xong khong doc duoc `must_change_password` => bo qua buoc doi mat khau => `gate_decision` chan 403
    // `MUST_CHANGE_PASSWORD` o moi tuyen `/api/*`. Cung mot lop lech voi buoc 1, nhung chi lo ra voi tai khoan
    // 2FA nen khong bo kiem hop dong nao cham toi - lane 3 dot 4 neu ro la CHUA AI KIEM thay vi ghi bua la dat.
    //
    // `must_change_password` tinh theo cach cua `/api/auth/me` (`auth.rs:584`): cot CSDL HOAC `policy::expired`,
    // tuc khop dung dieu kien ma `gate_decision` dung de chan. Buoc 1 hien chi doc cot CSDL (`auth.rs:273`) nen
    // tai khoan het han mat khau theo chinh sach van bao `false` roi dinh 403 - do la muc con treo cua lane 1,
    // khong sua o day de khoi dung vao khoi ma ho dang giu.
    //
    // CHUA KHOP DU, do duoc chu khong doan: lane 1 dot 4 do bang buoc2-do.mjs (Node va Rust tren CUNG mot
    // CSDL tam, cung nguoi thu, cung bi mat 2 lop sinh bang chinh server/core/security.js) ra phan hoi buoc 2
    // cua Node co 43 duong khoa, cua Rust co 15 => Rust con THIEU 36 duong: ca khoi `nav` (7) va 29 truong
    // cua `publicUser` (account_type, allowed_modules, avatar_*, birth_date, department_id, department_name,
    // directReportIds, email, expires_at, guest_org, hide_*, inherited_roles, is_guest, is_manager, job_group,
    // last_login_at, managedDeptIds, manager_id, must_setup_2fa, phone, position_*, roleNames, roles,
    // twofa_enabled, twofa_required). So truong Rust co ma Node khong: 8. So truong Node CHE ma Rust lo: 0.
    //
    // Nen dung doc ban va nay la "da khop hinh dang Node". No dong dung mot lop: khoa `user` long va
    // `must_change_password`. Khoang cach `publicUser` con lai la LECH CHUNG cua ca ba tuyen xac thuc
    // (`login`, `me`, `login/2fa`). Dem tu ma nguon (lane 3 dem, phien dieu phoi dem lai): `publicUser`
    // (`server/core/routes.js:41-54`) co 35 truong; khoi `profile` cua `me` co 15; buoc 2 sau `0eaffa2` co 7.
    // `is_admin` la truong DUY NHAT ban Rust co ma `publicUser` khong co, nen `me` giao 14 va thieu 21, buoc 2
    // giao 6 va thieu 29; 29 + `nav` (1 khoa + 6 khoa con) = 36 duong khoa, khop dung phep do cua lane 1.
    //
    // BAY khi dem lai: `publicUser` dem bang regex LONG (`[a-zA-Z_][a-zA-Z_0-9]*\s*:`) ra 36 chu khong phai
    // 35, vi no bat nham chu `true` trong toan tu ba ngoi, vi du
    // `hide_birth_date: u.hide_birth_date === undefined ? true : !!u.hide_birth_date`. Ai doc chu thich nay roi
    // tu grep lai ngay tai cho se ra 36 va tuong chu thich sai. Dem tay hoac chay that `Object.keys(publicUser(u))`.
    // Phai vá mot the
    // cho ca ba, khong phai vá le tung tuyen.
    // VA 29/12: buoc 2 nay tung la be mat xac thuc DUY NHAT con lech sau khi `login` va `me` chuyen
    // sang `publicUser` that. Lane 1 do tren `main` da dung: Node 43 duong khoa, Rust 15, thieu 36,
    // lo 0 — dung nhu con so ghi o tren. Nay dung CHUNG mot quy tac voi hai tuyen kia
    // (`auth::pub_user_for_ui` = `publicUser` + dung mot truong thua `is_admin`) va them `nav`, nen
    // ca ba tuyen xac thuc cung mot hinh dang. Doc `publicUser` hong thi lui ve khoi phang, de khoa
    // `user` khong bao gio la `null`.
    //
    // Giu NGUYEN cac truong phang o goc: giao dien Vue (`web/src/stores/auth.js:116`) bo qua than
    // phan hoi buoc 2 tru `backup_remaining` roi goi `/api/auth/me`, nen phang la thua voi no — nhung
    // la tap cha, va khong bo kiem nao doi phan hoi KHONG co truong la.
    let (full_name, title) = crate::auth::load_profile(db, uid).await;
    let acc = crate::auth::account_state(db, uid).await;
    let flat = json!({
        "id": user.id,
        "username": user.username,
        "full_name": full_name,
        "title": title,
        "is_admin": user.is_admin,
        "perms": user.perms,
        "must_change_password": acc.must_change,
    });
    let pu = crate::auth::pub_user_for_ui(db, uid, user.is_admin).await;
    let nav = crate::nav::nav_for(|p| user.can(p), acc.guest.then_some(acc.allowed.as_slice()));
    let nav = crate::apps::an_menu(&st.pg, nav).await;
    let mut out = flat.as_object().cloned().unwrap_or_default();
    out.insert("user".into(), pu.unwrap_or_else(|| flat.clone()));
    out.insert("nav".into(), json!(nav));
    let mut out = serde_json::Value::Object(out);
    if method == "backup_code" {
        // Node de `backup_remaining` o CAP GOC, khong nam trong khoi `user`.
        out["backup_remaining"] = json!(left);
    }
    Ok((jar.add(cookie), Json(out)).into_response())
}

// ── Quên mật khẩu ──────────────────────────────────────────────────────────────────────────
async fn forgot(State(st): State<AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    if !mail_configured(db).await {
        return Err(bad("Chức năng quên mật khẩu qua email chưa được bật. Liên hệ quản trị hệ thống để được cấp lại."));
    }
    let login: String = text(&b, "login").trim().to_lowercase().chars().take(120).collect();
    if login.is_empty() {
        return Err(bad("Vui lòng nhập tên đăng nhập hoặc email"));
    }
    let ip = ip_of(&h);
    if !rate_hit(db, &format!("forgot:ip:{ip}"), 5, 15 * 60_000).await {
        return Err(too_many("Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau 15 phút."));
    }
    let users = all(
        db,
        "SELECT id, username, full_name, email FROM users WHERE deleted_at IS NULL AND status = 'active' \
         AND COALESCE(account_type,'staff') <> 'service' AND email IS NOT NULL AND email <> '' \
         AND (lower(username) = ? OR lower(email) = ?) ORDER BY id LIMIT 3",
        &[P::S(login.clone()), P::S(login)],
    )
    .await;
    let base = setting_str(db, "mail.app_url", "").await.trim_end_matches('/').to_string();
    for u in users {
        let uid = u["id"].as_i64().unwrap_or(0);
        if !rate_hit(db, &format!("forgot:user:{uid}"), 3, 60 * 60_000).await {
            continue; // vượt giới hạn: lặng lẽ bỏ qua
        }
        let Some(token) = security::random_token() else { continue };
        run(db, "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL", &[P::S(now_ts()), P::I(uid)]).await?;
        run(
            db,
            "INSERT INTO password_resets (user_id, token_hash, ip, created_at, expires_at) VALUES (?, ?, ?, ?, datetime('now','localtime', '+' || ? || ' minutes'))",
            &[P::I(uid), P::S(auth::hash_token(&token)), P::S(ip.clone()), P::S(now_ts()), P::I(RESET_MINUTES)],
        )
        .await?;
        let name = u["full_name"].as_str().unwrap_or("");
        let un = u["username"].as_str().unwrap_or("");
        let link = (!base.is_empty()).then(|| format!("{base}/ui/reset-password?token={token}"));
        let how = match &link {
            Some(_) => format!("Bấm liên kết bên dưới để đặt mật khẩu mới. Liên kết có hiệu lực trong {RESET_MINUTES} phút và chỉ dùng được một lần."),
            None => format!("Mở hệ thống, chọn \"Quên mật khẩu\", rồi \"Đã có mã đặt lại\" và dán mã sau (hiệu lực {RESET_MINUTES} phút, dùng một lần): {token}"),
        };
        let lines = [
            format!("Chào {name}, hệ thống vừa nhận yêu cầu đặt lại mật khẩu cho tài khoản {un}."),
            how,
            "Nếu bạn không yêu cầu, hãy bỏ qua thư này; mật khẩu hiện tại vẫn giữ nguyên.".to_string(),
        ];
        enqueue_mail(db, u["email"].as_str().unwrap_or(""), Some(uid), "password_reset", 10, "Đặt lại mật khẩu", &lines, link.as_deref().map(|l| ("Đặt lại mật khẩu", l))).await;
        audit(db, None, "auth.password_reset_request", "user", Some(uid), &format!("Gửi email đặt lại mật khẩu cho {un}"), &ip).await;
    }
    ok(json!({ "ok": true, "message": FORGOT_MSG }))
}

async fn reset(State(st): State<AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let ip = ip_of(&h);
    if !rate_hit(db, &format!("reset:ip:{ip}"), 10, 15 * 60_000).await {
        return Err(too_many(TRY_LATER));
    }
    let invalid = || bad("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn");
    let token = text(&b, "token");
    if token.is_empty() || token.len() > 200 {
        return Err(invalid());
    }
    let row = one(
        db,
        "SELECT r.id AS rid, u.id AS uid, u.username, u.email FROM password_resets r JOIN users u ON u.id = r.user_id \
         WHERE r.token_hash = ? AND r.used_at IS NULL AND r.expires_at >= datetime('now','localtime') AND u.deleted_at IS NULL AND u.status = 'active'",
        &[P::S(auth::hash_token(&token))],
    )
    .await
    .ok_or_else(invalid)?;
    let uid = row["uid"].as_i64().unwrap_or(0);
    let new_password = text(&b, "new_password");
    policy::check(db, Some(uid), &new_password).await.map_err(|m| bad(&m))?;
    // Đánh dấu đã dùng TRƯỚC khi đổi (chống dùng hai lần đồng thời).
    if run(db, "UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL", &[P::S(now_ts()), P::I(row["rid"].as_i64().unwrap_or(0))]).await? != 1 {
        return Err(invalid());
    }
    let hash = auth::hash_password(&new_password).map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "không băm được mật khẩu"))?;
    policy::remember(db, uid).await;
    run(
        db,
        "UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
        &[P::S(hash), P::S(now_ts()), P::S(now_ts()), P::I(uid)],
    )
    .await?;
    run(db, "DELETE FROM sessions WHERE user_id = ?", &[P::I(uid)]).await?;
    run(db, "DELETE FROM login_challenges WHERE user_id = ?", &[P::I(uid)]).await?;
    // Cả cơ quan thường chung một địa chỉ mạng: người đặt thành công không được ăn hạn mức của người sau.
    rate_refund(db, &format!("reset:ip:{ip}")).await;
    crate::don_tep_mat_khau(db).await;
    let un = row["username"].as_str().unwrap_or("");
    audit(db, Some(uid), "auth.password_reset", "user", Some(uid), &format!("Đặt lại mật khẩu qua email: {un}"), &ip).await;
    if mail_configured(db).await {
        let lines = [
            format!("Mật khẩu tài khoản {un} đã được đặt lại lúc {}. Mọi phiên đăng nhập cũ đã bị đăng xuất.", now_ts()),
            "Nếu không phải bạn thực hiện, hãy liên hệ ngay quản trị hệ thống.".to_string(),
        ];
        enqueue_mail(db, row["email"].as_str().unwrap_or(""), Some(uid), "security", 5, "Mật khẩu đã được đặt lại", &lines, None).await;
    }
    ok(json!({ "ok": true }))
}

// ── Xác thực hai lớp: quản lý ──────────────────────────────────────────────────────────────
async fn my_security(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    let db = &st.pg;
    let row = one(db, "SELECT totp_secret IS NOT NULL AND totp_secret <> '' AS enabled, totp_enabled_at, email FROM users WHERE id = ?", &[P::I(u.id)]).await.unwrap_or(json!({}));
    let enabled = row["enabled"].as_i64() == Some(1);
    let left = if enabled { count(db, "SELECT COUNT(*) FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL", &[P::I(u.id)]).await } else { 0 };
    ok(json!({
        "twofa": { "enabled": enabled, "enabled_at": row["totp_enabled_at"], "backup_remaining": left, "required": twofa_required(db, u.id).await },
        "mailEnabled": mail_configured(db).await,
        "email": row["email"].as_str().filter(|s| !s.is_empty()),
    }))
}

async fn twofa_setup(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    if !rate_hit(db, &format!("2fa-setup:user:{}", u.id), 10, 15 * 60_000).await {
        return Err(too_many(TRY_LATER));
    }
    if count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND totp_secret IS NOT NULL AND totp_secret <> ''", &[P::I(u.id)]).await > 0 {
        return Err(bad("Xác thực hai lớp đang bật. Tắt trước khi thiết lập lại."));
    }
    let secret = security::generate_totp_secret().ok_or_else(|| err(StatusCode::INTERNAL_SERVER_ERROR, "không sinh được khóa"))?;
    run(db, "UPDATE users SET totp_pending_secret = ?, totp_pending_at = ? WHERE id = ?", &[P::S(secret.clone()), P::S(now_ts()), P::I(u.id)]).await?;
    let issuer = ten_ngan(db).await;
    let enc = |s: &str| s.bytes().map(|b| if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
    let otpauth = format!("otpauth://totp/{}:{}?secret={secret}&issuer={}&algorithm=SHA1&digits=6&period=30", enc(&issuer), enc(&u.username), enc(&issuer));
    let display = secret.as_bytes().chunks(4).map(|c| String::from_utf8_lossy(c).into_owned()).collect::<Vec<_>>().join(" ");
    audit(db, Some(u.id), "auth.2fa_setup", "user", Some(u.id), "Bắt đầu thiết lập xác thực hai lớp", &ip_of(&h)).await;
    ok(json!({ "secret": secret, "secret_display": display, "otpauth": otpauth, "qr": qr_data_url(&otpauth), "issuer": issuer, "account": u.username }))
}

/// Ảnh QR dạng `data:image/svg+xml` (CSP `img-src 'self' data:` cho phép; không chạy mã).
pub(crate) fn qr_data_url(payload: &str) -> Value {
    use base64::Engine as _;
    let Ok(code) = qrcode::QrCode::with_error_correction_level(payload.as_bytes(), qrcode::EcLevel::M) else { return Value::Null };
    let w = code.width();
    let cells = code.to_colors();
    let mut path = String::new();
    for (i, c) in cells.iter().enumerate() {
        if *c == qrcode::Color::Dark {
            path.push_str(&format!("M{} {}h1v1h-1z", i % w + 1, i / w + 1));
        }
    }
    let n = w + 2;
    let svg = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {n} {n}\" width=\"232\" height=\"232\" shape-rendering=\"crispEdges\"><rect width=\"{n}\" height=\"{n}\" fill=\"#fff\"/><path d=\"{path}\" fill=\"#000\"/></svg>");
    json!(format!("data:image/svg+xml;base64,{}", base64::engine::general_purpose::STANDARD.encode(svg)))
}

async fn new_backup_codes(db: &PgPool, uid: i64) -> Result<Vec<String>, Response> {
    let fail = || err(StatusCode::INTERNAL_SERVER_ERROR, "không sinh được mã dự phòng");
    let codes = security::generate_backup_codes().ok_or_else(fail)?;
    let hashes: Vec<String> = codes.iter().map(|c| security::hash_backup_code(c).ok_or_else(fail)).collect::<Result<_, _>>()?;
    let mut tx = db.begin().await.map_err(db_err)?;
    sqlx::query("DELETE FROM user_backup_codes WHERE user_id = ?").bind(uid).execute(&mut *tx).await.map_err(db_err)?;
    for h in hashes {
        sqlx::query("INSERT INTO user_backup_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)").bind(uid).bind(h).bind(now_ts()).execute(&mut *tx).await.map_err(db_err)?;
    }
    tx.commit().await.map_err(db_err)?;
    Ok(codes)
}

async fn twofa_enable(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    if !rate_hit(db, &format!("2fa-enable:user:{}", u.id), 10, 15 * 60_000).await {
        return Err(too_many(TRY_LATER));
    }
    let row: Option<(Option<String>, Option<String>, Option<String>)> = sqlx::query_as("SELECT totp_secret, totp_pending_secret, totp_pending_at FROM users WHERE id = ?")
        .bind(u.id)
        .fetch_optional(db)
        .await
        .map_err(db_err)?;
    let Some((current, pending, at)) = row else { return Err(err(StatusCode::NOT_FOUND, "Không tìm thấy tài khoản")) };
    if current.is_some_and(|s| !s.is_empty()) {
        return Err(bad("Xác thực hai lớp đã được bật"));
    }
    let fresh: bool = count(db, "SELECT CASE WHEN ? >= datetime('now','localtime', '-' || ? || ' minutes') THEN 1 ELSE 0 END", &[at.map(P::S).unwrap_or(P::N), P::I(PENDING_TOTP_MINUTES)]).await == 1;
    let Some(secret) = pending.filter(|_| fresh) else { return Err(bad("Phiên thiết lập đã hết hạn, vui lòng bắt đầu lại")) };
    let Some(step) = security::verify_totp(&secret, &text(&b, "code"), unix_now(), None) else {
        return Err(bad("Mã xác nhận không đúng. Kiểm tra giờ trên điện thoại và thử lại."));
    };
    let codes = new_backup_codes(db, u.id).await?;
    run(
        db,
        "UPDATE users SET totp_secret = totp_pending_secret, totp_pending_secret = NULL, totp_pending_at = NULL, totp_enabled_at = ?, totp_last_step = ? WHERE id = ?",
        &[P::S(now_ts()), P::I(step), P::I(u.id)],
    )
    .await?;
    audit(db, Some(u.id), "auth.2fa_enable", "user", Some(u.id), "Bật xác thực hai lớp", &ip_of(&h)).await;
    ok(json!({ "ok": true, "backup_codes": codes }))
}

/// Mật khẩu + mã hai lớp hiện tại, bắt buộc trước khi tắt 2FA / tạo lại mã.
async fn confirm_sensitive(db: &PgPool, u: &User, b: &Value) -> Result<(), Response> {
    if !rate_hit(db, &format!("2fa-confirm:user:{}", u.id), 10, 15 * 60_000).await {
        return Err(too_many(TRY_LATER));
    }
    let hash: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT password_hash FROM users WHERE id = ?").bind(u.id).fetch_optional(db).await.map_err(db_err)?.flatten();
    if !hash.is_some_and(|h| auth::verify_password(&text(b, "password"), &h)) {
        return Err(bad("Mật khẩu không đúng"));
    }
    if second_factor(db, u.id, &text(b, "code")).await?.is_none() {
        return Err(bad("Mã xác thực không đúng"));
    }
    Ok(())
}

async fn twofa_disable(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    if twofa_required(db, u.id).await {
        return Err(err(StatusCode::FORBIDDEN, "Vai trò của bạn bắt buộc dùng xác thực hai lớp nên không thể tắt. Liên hệ quản trị nếu mất thiết bị."));
    }
    confirm_sensitive(db, &u, &b).await?;
    run(db, "UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_pending_at = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?", &[P::I(u.id)]).await?;
    run(db, "DELETE FROM user_backup_codes WHERE user_id = ?", &[P::I(u.id)]).await?;
    run(db, "DELETE FROM login_challenges WHERE user_id = ?", &[P::I(u.id)]).await?;
    audit(db, Some(u.id), "auth.2fa_disable", "user", Some(u.id), "Tắt xác thực hai lớp", &ip_of(&h)).await;
    ok(json!({ "ok": true }))
}

async fn twofa_codes(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    if count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND totp_secret IS NOT NULL AND totp_secret <> ''", &[P::I(u.id)]).await == 0 {
        return Err(bad("Chưa bật xác thực hai lớp"));
    }
    confirm_sensitive(db, &u, &b).await?;
    let codes = new_backup_codes(db, u.id).await?;
    audit(db, Some(u.id), "auth.2fa_backup_codes", "user", Some(u.id), "Tạo lại mã dự phòng xác thực hai lớp", &ip_of(&h)).await;
    ok(json!({ "ok": true, "backup_codes": codes }))
}

// ── Phiên + lịch sử đăng nhập của chính mình ───────────────────────────────────────────────
fn current_sid(jar: &CookieJar) -> String {
    jar.get(auth::SESSION_COOKIE).map(|c| auth::hash_token(c.value())).unwrap_or_default()
}

async fn my_sessions(State(st): State<AppState>, AuthUser(u): AuthUser, jar: CookieJar) -> Out {
    let sid = current_sid(&jar);
    let rows = all(
        &st.pg,
        "SELECT id, created_at, last_seen_at, expires_at, ip, user_agent, remember FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC",
        &[P::I(u.id), P::S(now_ts())],
    )
    .await;
    let out: Vec<Value> = rows
        .iter()
        .map(|s| {
            let id = s["id"].as_str().unwrap_or("");
            json!({
                "id": id.chars().take(16).collect::<String>(), "created_at": s["created_at"], "last_seen_at": s["last_seen_at"],
                "expires_at": s["expires_at"], "ip": s["ip"], "browser": short_ua(s["user_agent"].as_str().unwrap_or("")),
                "remember": s["remember"].as_i64() == Some(1), "current": id == sid,
            })
        })
        .collect();
    ok(Value::Array(out))
}

async fn revoke_others(State(st): State<AppState>, AuthUser(u): AuthUser, jar: CookieJar, h: HeaderMap) -> Out {
    csrf(&h)?;
    let n = run(&st.pg, "DELETE FROM sessions WHERE user_id = ? AND id <> ?", &[P::I(u.id), P::S(current_sid(&jar))]).await?;
    audit(&st.pg, Some(u.id), "session.revoke_others", "user", Some(u.id), &format!("Đăng xuất khỏi {n} thiết bị khác"), &ip_of(&h)).await;
    ok(json!({ "ok": true, "revoked": n }))
}

async fn revoke_one(State(st): State<AppState>, AuthUser(u): AuthUser, Path(prefix): Path<String>, h: HeaderMap) -> Out {
    csrf(&h)?;
    if prefix.len() != 16 || !prefix.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err(bad("Dữ liệu không hợp lệ"));
    }
    // Điều kiện user_id: không bao giờ đụng phiên của người khác.
    if run(&st.pg, "DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 16) = ?", &[P::I(u.id), P::S(prefix)]).await? == 0 {
        return Err(err(StatusCode::NOT_FOUND, "Không tìm thấy phiên đăng nhập"));
    }
    audit(&st.pg, Some(u.id), "session.revoke", "user", Some(u.id), "Đăng xuất một thiết bị", &ip_of(&h)).await;
    ok(json!({ "ok": true }))
}

async fn my_history(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let num = |k: &str, d: i64| q.get(k).and_then(|v| js_parse_int(v)).filter(|n| *n != 0).unwrap_or(d);
    let size = num("size", 20).clamp(1, 100);
    let page = num("page", 1).max(1);
    let total = count(&st.pg, "SELECT COUNT(*) FROM login_history WHERE user_id = ?", &[P::I(u.id)]).await;
    let items = all(
        &st.pg,
        "SELECT id, created_at, success, method, reason, ip, browser FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?",
        &[P::I(u.id), P::I(size), P::I((page - 1).saturating_mul(size))],
    )
    .await;
    ok(json!({ "total": total, "page": page, "size": size, "items": items }))
}

/// `parseInt(v, 10)` của JavaScript: lấy phần số ở đầu ("5abc" → 5); không có chữ số → `None`.
fn js_parse_int(v: &str) -> Option<i64> {
    let t = v.trim_start();
    let (neg, t) = match t.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, t.strip_prefix('+').unwrap_or(t)),
    };
    let digits: String = t.chars().take_while(char::is_ascii_digit).collect();
    if digits.is_empty() {
        return None;
    }
    let n = digits.parse::<i64>().unwrap_or(i64::MAX);
    Some(if neg { -n } else { n })
}

/// `String(v)` của JavaScript cho một giá trị JSON khác null.
fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => match n.as_f64() {
            Some(f) if f.fract() == 0.0 && f.abs() < 1e15 => format!("{}", f as i64),
            _ => n.to_string(),
        },
        Value::Array(a) => a.iter().map(|x| if x.is_null() { String::new() } else { js_string(x) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
        other => other.to_string(),
    }
}

/// `!!v` của JavaScript (cấu hình khóa: `!!settings.get(…)`).
pub(crate) fn js_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// Người gọi của tuyến ghi: kiểm CSRF TRƯỚC đăng nhập, đúng thứ tự `csrfGuard` → `requireAuth` của Node.
fn writer(h: &HeaderMap, user: Option<axum::Extension<User>>) -> Result<User, Response> {
    csrf(h)?;
    user.map(|u| u.0).ok_or_else(|| err(StatusCode::UNAUTHORIZED, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"))
}

/// Thân yêu cầu như `express.json()`: không phải JSON → coi như rỗng; JSON hỏng → 400.
fn json_body(h: &HeaderMap, body: &[u8]) -> Result<Value, Response> {
    let is_json = h.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.to_ascii_lowercase().starts_with("application/json"));
    if !is_json || body.is_empty() {
        return Ok(json!({}));
    }
    serde_json::from_slice::<Value>(body)
        .ok()
        .filter(|v| v.is_object() || v.is_array())
        .ok_or_else(|| bad("Dữ liệu gửi lên không đúng định dạng JSON"))
}

/// Danh sách trắng của `PUT /api/me/profile`, đúng thứ tự lược đồ `validate` của Node. Trường ngoài danh
/// sách (họ tên, phòng ban, chức vụ, vai trò, tên đăng nhập, trạng thái…) bị BỎ QUA.
#[derive(Clone, Copy)]
enum Kind {
    Text(usize),
    Flag,
    Date,
}
const PROFILE_FIELDS: [(&str, Kind); 7] = [
    ("email", Kind::Text(120)),
    ("phone", Kind::Text(30)),
    ("avatar_color", Kind::Text(20)),
    ("hide_phone", Kind::Flag),
    ("hide_email", Kind::Flag),
    ("hide_birth_date", Kind::Flag),
    ("birth_date", Kind::Date),
];

/// Làm sạch thân yêu cầu như `validate(…, { partial: true })`: chỉ giữ trường trong danh sách trắng.
/// Lỗi kiểu dữ liệu: `error` là lỗi đầu tiên, `details` là mọi lỗi.
fn profile_data(b: &Value) -> Result<Vec<(&'static str, P)>, Response> {
    let mut set: Vec<(&'static str, P)> = vec![];
    let mut errors: Vec<(&str, String)> = vec![];
    for (key, kind) in PROFILE_FIELDS {
        let Some(v) = b.get(key) else { continue };
        let empty = v.is_null() || v.as_str() == Some("");
        match kind {
            Kind::Text(_) if v.is_null() => set.push((key, P::N)),
            Kind::Text(max) => {
                let s = js_string(v).trim().to_string();
                if s.encode_utf16().count() > max {
                    errors.push((key, format!("{key} tối đa {max} ký tự")));
                } else {
                    set.push((key, P::S(s)));
                }
            }
            // Cột hide_* là NOT NULL: Node báo lỗi và không đổi gì; không được hiểu null thành "công khai".
            Kind::Flag if empty => errors.push((key, format!("{key} không hợp lệ"))),
            Kind::Flag => {
                let on = matches!(v, Value::Bool(true)) || v.as_f64() == Some(1.0) || matches!(v.as_str(), Some("1" | "true" | "on"));
                set.push((key, P::I(on as i64)));
            }
            Kind::Date if empty => set.push((key, P::N)),
            Kind::Date => {
                let s: String = js_string(v).chars().take(10).collect();
                let shape = s.len() == 10 && s.bytes().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == b'-' } else { c.is_ascii_digit() });
                if shape {
                    set.push((key, P::S(s)));
                } else {
                    errors.push((key, format!("{key} không phải ngày hợp lệ")));
                }
            }
        }
    }
    let Some((_, first)) = errors.first() else { return Ok(set) };
    let first = first.clone();
    let details: serde_json::Map<String, Value> = errors.into_iter().map(|(k, m)| (k.to_string(), Value::String(m))).collect();
    Err((StatusCode::BAD_REQUEST, Json(json!({ "error": first, "details": details }))).into_response())
}

// ── Hồ sơ cá nhân ──────────────────────────────────────────────────────────────────────────
async fn locks(db: &PgPool) -> (bool, bool) {
    (js_truthy(&setting(db, "profile.lock_phone").await), js_truthy(&setting(db, "profile.lock_birth_date").await))
}

async fn privacy(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    let r = one(&st.pg, "SELECT phone, email, birth_date, hide_phone, hide_email, hide_birth_date FROM users WHERE id = ?", &[P::I(u.id)]).await.unwrap_or(json!({}));
    let val = |k: &str| r.get(k).filter(|v| v.as_str().is_some_and(|s| !s.is_empty())).cloned().unwrap_or(Value::Null);
    let public = |k: &str| r[k].as_i64().unwrap_or(0) == 0;
    let (lp, lb) = locks(&st.pg).await;
    ok(json!({
        "fields": {
            "phone": { "value": val("phone"), "public": public("hide_phone") },
            "email": { "value": val("email"), "public": public("hide_email") },
            "birth_date": { "value": val("birth_date"), "public": public("hide_birth_date") },
        },
        "locks": { "phone": lp, "birth_date": lb },
    }))
}

fn valid_date(s: &str) -> bool {
    let p: Vec<&str> = s.split('-').collect();
    if s.len() != 10 || p.len() != 3 {
        return false;
    }
    let (Ok(y), Ok(m), Ok(d)) = (p[0].parse::<i32>(), p[1].parse::<u8>(), p[2].parse::<u8>()) else { return false };
    time::Month::try_from(m).is_ok_and(|m| time::Date::from_calendar_date(y, m, d).is_ok())
}

async fn profile(State(st): State<AppState>, user: Option<axum::Extension<User>>, h: HeaderMap, body: Bytes) -> Out {
    let u = writer(&h, user)?;
    let db = &st.pg;
    let set = profile_data(&json_body(&h, &body)?)?;
    // Chuỗi của một trường đã gửi ("" khi gửi null/rỗng).
    let val = |k: &str| set.iter().find(|(n, _)| *n == k).map(|(_, p)| match p { P::S(s) => s.clone(), _ => String::new() });
    if let Some(e) = val("email").filter(|e| !e.is_empty()) {
        if !valid_email(&e) {
            return Err(bad("Email không đúng định dạng"));
        }
    }
    if let Some(p) = val("phone").filter(|p| !p.is_empty()) {
        if !(6..=30).contains(&p.chars().count()) || !p.chars().all(|c| c.is_ascii_digit() || c.is_whitespace() || "+().-".contains(c)) {
            return Err(bad("Số điện thoại không đúng định dạng"));
        }
    }
    // Chặt hơn Node (Node nhận mọi chuỗi ≤ 20 ký tự): màu được giao diện chèn vào CSS.
    if let Some(c) = val("avatar_color").filter(|c| !c.is_empty()) {
        if !(c.len() == 7 && c.starts_with('#') && c[1..].bytes().all(|b| b.is_ascii_hexdigit())) {
            return Err(bad("Màu không đúng định dạng"));
        }
    }
    let cur = one(db, "SELECT phone, birth_date FROM users WHERE id = ?", &[P::I(u.id)]).await.unwrap_or(json!({}));
    let (lp, lb) = locks(db).await;
    let changed = |k: &str| val(k).is_some_and(|v| v != cur[k].as_str().unwrap_or(""));
    if lp && changed("phone") {
        return Err(err(StatusCode::FORBIDDEN, "Quản trị đã khóa việc tự sửa số điện thoại. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật."));
    }
    if lb && changed("birth_date") {
        return Err(err(StatusCode::FORBIDDEN, "Quản trị đã khóa việc tự sửa ngày sinh. Liên hệ Phòng Hành chính – Tổng hợp để cập nhật."));
    }
    // Chặt hơn Node ở một điểm: ngày không có thật (30/02) bị từ chối.
    if let Some(d) = val("birth_date").filter(|d| !d.is_empty()) {
        if !valid_date(&d) || d > now_ts()[..10].to_string() || d.as_str() < "1930-01-01" {
            return Err(bad("Ngày sinh không hợp lệ"));
        }
    }
    // Node luôn ghi `updated_at` + nhật ký, kể cả khi không có trường nào hợp lệ.
    let cols: String = set.iter().map(|(k, _)| format!("{k} = ?, ")).collect();
    let mut ps: Vec<P> = set.iter().map(|(_, p)| p.clone()).collect();
    ps.push(P::S(now_ts()));
    ps.push(P::I(u.id));
    run(db, &format!("UPDATE users SET {cols}updated_at = ? WHERE id = ?"), &ps).await?;
    let fields: Vec<&str> = set.iter().map(|(k, _)| *k).collect();
    audit_self(db, u.id, "user.profile", "Cập nhật thông tin cá nhân", json!({ "fields": fields }), &ip_of(&h)).await;
    ok(json!({ "user": public_user(db, u.id).await? }))
}

/// Vai trò thừa hưởng qua nhóm đang hiệu lực (cùng điều kiện với `rbac::load_user`).
async fn group_roles(db: &PgPool, uid: i64) -> Vec<Value> {
    all(
        db,
        "SELECT DISTINCT r.id, r.code, r.name, g.name AS group_name FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
         JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id WHERE m.user_id = ? AND r.code <> 'admin' \
         AND (g.start_date IS NULL OR g.start_date = '' OR substr(g.start_date,1,10) <= date('now','localtime')) \
         AND (g.end_date IS NULL OR g.end_date = '' OR substr(g.end_date,1,10) >= date('now','localtime'))",
        &[P::I(uid)],
    )
    .await
}

/// Trường `inherited_roles` của `/api/auth/me`: chỉ vai trò chưa được gán trực tiếp.
pub(crate) async fn inherited_roles(db: &PgPool, uid: i64) -> Vec<Value> {
    let direct = all(db, "SELECT role_id FROM user_roles WHERE user_id = ?", &[P::I(uid)]).await;
    group_roles(db, uid)
        .await
        .into_iter()
        .filter(|g| !direct.iter().any(|d| d["role_id"] == g["id"]))
        .map(|g| json!({ "code": g["code"], "name": g["name"], "group": g["group_name"] }))
        .collect()
}

/// Hồ sơ công khai của chính người dùng, cùng các trường với `publicUser` của Node.
pub(crate) async fn public_user(db: &PgPool, uid: i64) -> Result<Value, Response> {
    let r = one(
        db,
        "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.department_id, d.name AS department_name, u.position_id, p.name AS position_name, \
                u.title, u.is_manager, u.job_group, u.avatar_color, u.avatar_path, u.avatar_updated_at, u.manager_id, u.must_change_password, u.last_login_at, \
                u.hide_phone, u.hide_email, u.hide_birth_date, u.birth_date, u.account_type, u.guest_org, u.expires_at, u.allowed_modules, \
                u.totp_secret IS NOT NULL AND u.totp_secret <> '' AS totp_on \
         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ? AND u.deleted_at IS NULL",
        &[P::I(uid)],
    )
    .await
    .ok_or_else(|| err(StatusCode::NOT_FOUND, "Không tìm thấy tài khoản"))?;
    let loaded = rbac::load_user(db, uid).await.map_err(db_err)?.ok_or_else(|| err(StatusCode::NOT_FOUND, "Không tìm thấy tài khoản"))?;
    let mut roles = all(db, "SELECT r.id, r.code, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?", &[P::I(uid)]).await;
    let mut inherited = vec![];
    for g in group_roles(db, uid).await {
        if !roles.iter().any(|x| x["id"] == g["id"]) {
            inherited.push(json!({ "code": g["code"], "name": g["name"], "group": g["group_name"] }));
            roles.push(g);
        }
    }
    let ids: Vec<i64> = roles.iter().filter_map(|x| x["id"].as_i64()).collect();
    let mut perms: Vec<Value> = vec![];
    if !ids.is_empty() {
        let marks = vec!["?"; ids.len()].join(",");
        let ps: Vec<P> = ids.iter().map(|i| P::I(*i)).collect();
        for x in all(db, &format!("SELECT DISTINCT perm_code FROM role_permissions WHERE role_id IN ({marks})"), &ps).await {
            // Chỉ giữ quyền mà máy chủ thật sự công nhận (đã lọc theo khách / thừa hưởng nhóm).
            if x["perm_code"].as_str().is_some_and(|p| loaded.perms.iter().any(|q| q == p)) {
                perms.push(x["perm_code"].clone());
            }
        }
    }
    let flag = |k: &str| r[k].as_i64().unwrap_or(0) != 0;
    let guest = r["account_type"].as_str() == Some("guest");
    let avatar = r["avatar_path"].as_str().filter(|s| !s.is_empty()).map(|_| {
        format!("/api/avatars/{uid}?v={}", r["avatar_updated_at"].as_str().unwrap_or("1").replace(' ', "%20").replace(':', "%3A"))
    });
    let required = twofa_required(db, uid).await;
    Ok(json!({
        "id": r["id"], "username": r["username"], "full_name": r["full_name"], "email": r["email"], "phone": r["phone"],
        "department_id": r["department_id"], "department_name": r["department_name"], "position_id": r["position_id"],
        "position_name": r["position_name"], "title": r["title"], "is_manager": flag("is_manager"), "job_group": r["job_group"],
        "avatar_color": r["avatar_color"], "roles": roles.iter().map(|x| x["code"].clone()).collect::<Vec<_>>(),
        "roleNames": roles.iter().map(|x| x["name"].clone()).collect::<Vec<_>>(), "perms": perms,
        "managedDeptIds": loaded.managed_dept_ids, "manager_id": r["manager_id"], "directReportIds": loaded.direct_report_ids,
        "must_change_password": flag("must_change_password"), "last_login_at": r["last_login_at"], "avatar_url": avatar,
        "hide_phone": flag("hide_phone"), "hide_email": flag("hide_email"), "twofa_enabled": flag("totp_on"), "twofa_required": required,
        "must_setup_2fa": required && !flag("totp_on"), "birth_date": r["birth_date"],
        "hide_birth_date": r["hide_birth_date"].as_i64() != Some(0), "account_type": r["account_type"].as_str().unwrap_or("staff"),
        "is_guest": guest, "guest_org": r["guest_org"], "expires_at": r["expires_at"],
        "allowed_modules": if guest { json!(rbac::guest_allowed_modules(r["allowed_modules"].as_str())) } else { Value::Null },
        "inherited_roles": inherited,
    }))
}

// ── Nhận thông báo qua thư ─────────────────────────────────────────────────────────────────
/// Nhóm thông báo người này chọn được: các phân hệ trong menu của họ + bình luận + khác.
async fn categories(db: &PgPool, u: &User) -> Vec<(String, String)> {
    let acc = one(db, "SELECT account_type, allowed_modules FROM users WHERE id = ?", &[P::I(u.id)]).await.unwrap_or(json!({}));
    let guest = (acc["account_type"].as_str() == Some("guest")).then(|| rbac::guest_allowed_modules(acc["allowed_modules"].as_str()));
    let nav = crate::apps::an_menu(db, crate::nav::nav_for(|p| u.can(p), guest.as_deref())).await;
    let shown: Vec<String> = nav.iter().filter_map(|n| n["module"].as_str().map(str::to_string)).collect();
    // `mail.categories` của Node đi theo thứ tự nạp phân hệ (không theo thứ tự menu), bỏ 'admin'.
    let mut out: Vec<(String, String)> = crate::admin::MODULES
        .iter()
        .filter(|(id, _)| *id != "admin" && shown.iter().any(|s| s == id))
        .map(|(id, name)| (id.to_string(), name.to_string()))
        .collect();
    out.push(("comment".into(), "Bình luận và nhắc tên".into()));
    out.push(("other".into(), "Thông báo khác của hệ thống".into()));
    out
}

async fn prefs_get(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    let r = one(&st.pg, "SELECT email, email_notify FROM users WHERE id = ?", &[P::I(u.id)]).await.unwrap_or(json!({}));
    let selected: Vec<String> = r["email_notify"].as_str().and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok()).unwrap_or_default().iter().map(js_string).collect();
    let cats: Vec<Value> = categories(&st.pg, &u).await.into_iter().map(|(key, label)| json!({ "key": key, "label": label })).collect();
    let email = r["email"].as_str().filter(|s| !s.is_empty());
    ok(json!({ "enabled": mail_configured(&st.pg).await, "email": email, "categories": cats, "selected": selected }))
}

async fn prefs_put(State(st): State<AppState>, user: Option<axum::Extension<User>>, h: HeaderMap, body: Bytes) -> Out {
    let u = writer(&h, user)?;
    let b = json_body(&h, &body)?;
    if !mail_configured(&st.pg).await {
        return Err(bad("Hệ thống chưa cấu hình máy chủ thư"));
    }
    let Some(list) = b.get("categories").and_then(Value::as_array) else { return Err(bad("Danh sách nhóm thông báo không hợp lệ")) };
    let allowed = categories(&st.pg, &u).await;
    let mut picked: Vec<String> = vec![];
    for k in list.iter().filter_map(Value::as_str) {
        if allowed.iter().any(|(a, _)| a == k) && !picked.iter().any(|p| p == k) {
            picked.push(k.to_string());
        }
    }
    run(&st.pg, "UPDATE users SET email_notify = ?, updated_at = ? WHERE id = ?", &[P::S(json!(picked).to_string()), P::S(now_ts()), P::I(u.id)]).await?;
    audit_self(&st.pg, u.id, "user.notify_prefs", &format!("Chọn nhận {} nhóm thông báo qua email", picked.len()), json!({ "categories": picked }), &ip_of(&h)).await;
    ok(json!({ "ok": true, "selected": picked }))
}

// ── Ảnh đại diện ───────────────────────────────────────────────────────────────────────────
pub(crate) fn upload_dir() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()))
}
/// Loại ảnh theo nội dung thật (không tin đuôi tệp hay Content-Type).
pub(crate) fn sniff_image(b: &[u8]) -> Option<(&'static str, &'static str)> {
    if b.len() < 12 {
        None
    } else if b.starts_with(&[0xff, 0xd8, 0xff]) {
        Some(("jpg", "image/jpeg"))
    } else if b.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some(("png", "image/png"))
    } else if &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some(("webp", "image/webp"))
    } else {
        None
    }
}
/// Nội dung phần `name="file"` của thân multipart/form-data.
pub(crate) fn file_part<'a>(content_type: &str, body: &'a [u8]) -> Option<&'a [u8]> {
    let find = |hay: &[u8], needle: &[u8]| hay.windows(needle.len()).position(|w| w == needle);
    let boundary = content_type.split("boundary=").nth(1)?.split(';').next()?.trim().trim_matches('"');
    if boundary.is_empty() {
        return None;
    }
    let delim = format!("\r\n--{boundary}");
    let head = find(body, b"name=\"file\"")?;
    let start = head + find(&body[head..], b"\r\n\r\n")? + 4;
    let end = start + find(&body[start..], delim.as_bytes())?;
    Some(&body[start..end])
}

async fn avatar_set(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    csrf(&h)?;
    let ct = h.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let data = file_part(ct, &body).filter(|d| !d.is_empty()).ok_or_else(|| bad("Chưa chọn tệp ảnh"))?;
    if data.len() > AVATAR_MAX {
        return Err(err(StatusCode::PAYLOAD_TOO_LARGE, "Ảnh đại diện vượt quá dung lượng cho phép (2048 KB)"));
    }
    let (ext, _) = sniff_image(data).ok_or_else(|| bad("Tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ"))?;
    let dir = upload_dir().join("avatars");
    let io = |e: std::io::Error| {
        tracing::error!("account: lưu ảnh: {e}");
        err(StatusCode::INTERNAL_SERVER_ERROR, "không lưu được ảnh")
    };
    std::fs::create_dir_all(&dir).map_err(io)?;
    let rand = security::random_token().ok_or_else(|| err(StatusCode::INTERNAL_SERVER_ERROR, "không lưu được ảnh"))?;
    let name = format!("u{}-{}-{}.{ext}", u.id, unix_now(), &rand[..10]);
    std::fs::write(dir.join(&name), data).map_err(io)?;
    set_avatar(&st.pg, u.id, Some(format!("avatars/{name}"))).await?;
    audit(&st.pg, Some(u.id), "user.avatar", "user", Some(u.id), "Cập nhật ảnh đại diện", &ip_of(&h)).await;
    ok(json!({ "user": public_user(&st.pg, u.id).await? }))
}

async fn set_avatar(db: &PgPool, uid: i64, rel: Option<String>) -> Result<(), Response> {
    let old: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT avatar_path FROM users WHERE id = ?").bind(uid).fetch_optional(db).await.map_err(db_err)?.flatten();
    run(db, "UPDATE users SET avatar_path = ?, avatar_updated_at = ?, updated_at = ? WHERE id = ?", &[rel.clone().map(P::S).unwrap_or(P::N), P::S(now_ts()), P::S(now_ts()), P::I(uid)]).await?;
    if let Some(old) = old.filter(|o| Some(o) != rel.as_ref()) {
        if let Some(p) = stored_path(&old) {
            let _ = std::fs::remove_file(p);
        }
    }
    Ok(())
}

/// Chỉ chấp nhận đường dẫn trong thư mục `avatars/` (không đi ra ngoài kho tải lên).
fn stored_path(rel: &str) -> Option<std::path::PathBuf> {
    let name = rel.strip_prefix("avatars/")?;
    (!name.is_empty() && !name.contains(['/', '\\']) && !name.contains("..")).then(|| upload_dir().join("avatars").join(name))
}

async fn avatar_remove(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    csrf(&h)?;
    set_avatar(&st.pg, u.id, None).await?;
    audit(&st.pg, Some(u.id), "user.avatar_remove", "user", Some(u.id), "Xóa ảnh đại diện", &ip_of(&h)).await;
    ok(json!({ "user": public_user(&st.pg, u.id).await? }))
}

async fn avatar_get(State(st): State<AppState>, AuthUser(_u): AuthUser, Path(id): Path<String>) -> Out {
    let none = || err(StatusCode::NOT_FOUND, "Chưa có ảnh đại diện");
    let id: i64 = id.parse().map_err(|_| none())?;
    let rel: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT avatar_path FROM users WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&st.pg).await.map_err(db_err)?.flatten();
    let path = rel.as_deref().and_then(stored_path).ok_or_else(none)?;
    let data = std::fs::read(&path).map_err(|_| err(StatusCode::NOT_FOUND, "Ảnh không còn trên máy chủ"))?;
    let (_, mime) = sniff_image(&data).ok_or_else(none)?;
    Ok((
        [(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "private, max-age=86400"), (header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")],
        data,
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn ten_co_quan_theo_cau_hinh() {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        for s in [
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)",
            "CREATE TABLE email_queue (to_addr TEXT, user_id INTEGER, kind TEXT, priority INTEGER, subject TEXT, body_text TEXT, body_html TEXT, status TEXT, attempts INTEGER, created_at TEXT)",
        ] {
            sqlx::query(s).execute(&db).await.unwrap();
        }
        let gui = |t: &'static str| enqueue_mail(&db, "a@vidu.test", None, "x", 0, t, &[], None);
        gui("Một").await;
        sqlx::query("INSERT INTO settings VALUES ('org.name', '\"Cơ quan Thử\"')").execute(&db).await.unwrap();
        gui("Hai").await;
        let ds: Vec<String> = sqlx::query_scalar("SELECT subject FROM email_queue ORDER BY rowid").fetch_all(&db).await.unwrap();
        assert_eq!(ds, ["[Ban QLDA Bình Quới] Một", "[Cơ quan Thử] Hai"]);
    }

    #[test]
    fn nhan_anh_theo_noi_dung_va_chan_duong_dan_ra_ngoai() {
        assert_eq!(sniff_image(b"\x89PNG\r\n\x1a\n0000").map(|x| x.0), Some("png"));
        assert_eq!(sniff_image(b"<svg onload=1>...."), None);
        assert!(stored_path("avatars/u1.png").is_some());
        assert!(stored_path("avatars/../app.db").is_none());
        assert!(stored_path("files/u1.png").is_none());
    }

    #[test]
    fn tach_phan_tep_multipart() {
        let body = b"--XY\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.png\"\r\nContent-Type: image/png\r\n\r\nDATA\r\n--XY--\r\n";
        assert_eq!(file_part("multipart/form-data; boundary=XY", body), Some(&b"DATA"[..]));
        assert_eq!(file_part("application/json", body), None);
    }

    #[test]
    fn ho_so_chi_nhan_truong_trong_danh_sach_trang() {
        let b = json!({ "full_name": "X", "department_id": 1, "position_id": 1, "title": "X", "roles": ["admin"], "is_manager": 1, "status": "active", "username": "x", "phone": " 0900000000 " });
        let set = profile_data(&b).expect("hợp lệ");
        assert_eq!(set.iter().map(|(k, _)| *k).collect::<Vec<_>>(), ["phone"]);
        assert!(matches!(&set[0].1, P::S(s) if s == "0900000000"));
        assert!(profile_data(&json!({ "hide_phone": null })).is_err());
        assert!(matches!(profile_data(&json!({ "email": "", "birth_date": "" })).expect("rỗng").as_slice(), [(_, P::S(_)), (_, P::N)]));
    }

    #[test]
    fn so_va_chuoi_kieu_javascript() {
        assert_eq!(js_parse_int(" 5abc"), Some(5));
        assert_eq!(js_parse_int("abc"), None);
        assert_eq!(js_parse_int("-3"), Some(-3));
        assert_eq!(js_string(&json!(12.0)), "12");
        assert_eq!(js_string(&json!([1, null, "a"])), "1,,a");
    }

    #[test]
    fn email_va_ngay() {
        assert!(valid_email("a@b.vn"));
        for s in ["a@b", "a b@c.vn", "@c.vn", "a@@c.vn"] {
            assert!(!valid_email(s), "{s}");
        }
        assert!(valid_date("2024-02-29"));
        assert!(!valid_date("2025-02-29") && !valid_date("2025-13-01"));
    }
}
