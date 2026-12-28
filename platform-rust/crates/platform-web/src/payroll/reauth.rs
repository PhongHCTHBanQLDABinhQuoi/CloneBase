//! Xác thực lại mật khẩu trước khi mở số tiền lương của chính mình (tùy chọn do người quản lý lương bật).
//!
//! Giấy phép gắn với ĐÚNG phiên đăng nhập (băm của cookie phiên), sống 10 phút, chỉ giữ trong bộ nhớ:
//! khởi động lại máy chủ thì nhập lại. Sai 5 lần trong 15 phút thì tạm khóa, tính theo người dùng.

use super::svc::can_manage;
use super::{audit, fail, forb, ok, write_guard, Db, Out, R};
use crate::auth::AuthUser;
use crate::tables_svc::{one, run, vs, P};
use axum::body::Bytes;
use axum::extract::Extension;
use axum::http::{HeaderMap, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use axum_extra::extract::CookieJar;
use platform_core::auth::{hash_token, verify_password, SESSION_COOKIE};
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const KEY: &str = "payroll.slip_reauth";
const TTL: Duration = Duration::from_secs(10 * 60);
const WINDOW: Duration = Duration::from_secs(15 * 60);
const MAX_FAILS: usize = 5;

#[derive(Default)]
struct State {
    grants: HashMap<String, (i64, Instant)>,
    fails: HashMap<i64, Vec<Instant>>,
}
impl State {
    fn granted(&self, session: &str, uid: i64, now: Instant) -> bool {
        self.grants.get(session).is_some_and(|(u, t)| *u == uid && now.duration_since(*t) < TTL)
    }
    fn fails_left(&mut self, uid: i64, now: Instant) -> usize {
        let v = self.fails.entry(uid).or_default();
        v.retain(|t| now.duration_since(*t) < WINDOW);
        MAX_FAILS.saturating_sub(v.len())
    }
}
static STATE: LazyLock<Mutex<State>> = LazyLock::new(Default::default);
fn state() -> std::sync::MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

fn session_of(jar: &CookieJar) -> String {
    jar.get(SESSION_COOKIE).map(|c| hash_token(c.value())).unwrap_or_default()
}
async fn enabled(db: &SqlitePool) -> bool {
    one(db, "SELECT value FROM settings WHERE key = ?", &[P::S(KEY.into())]).await.is_some_and(|r| vs(&r, "value") == "true")
}

/// Cổng cho mọi tuyến trả số tiền lương của chính người gọi.
pub(super) async fn require(db: &SqlitePool, uid: i64, jar: &CookieJar) -> R<()> {
    if !enabled(db).await {
        return Ok(());
    }
    let s = session_of(jar);
    if !s.is_empty() && state().granted(&s, uid, Instant::now()) {
        return Ok(());
    }
    Err((StatusCode::FORBIDDEN, Json(json!({"error": "Nhập lại mật khẩu để xem số liệu lương của bạn", "code": "PAYROLL_REAUTH"}))).into_response())
}

pub async fn status(Extension(db): Db, AuthUser(u): AuthUser, jar: CookieJar) -> Out {
    let required = enabled(&db.0).await;
    let granted = !required || state().granted(&session_of(&jar), u.id, Instant::now());
    ok(json!({"required": required, "granted": granted, "minutes": TTL.as_secs() / 60, "can_edit": can_manage(&u)}))
}

pub async fn confirm(Extension(db): Db, AuthUser(u): AuthUser, jar: CookieJar, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    let session = session_of(&jar);
    if session.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Cần đăng nhập bằng phiên trình duyệt"));
    }
    let left = state().fails_left(u.id, Instant::now());
    if left == 0 {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Bạn đã nhập sai mật khẩu nhiều lần. Thử lại sau 15 phút."));
    }
    let password = super::body_of(&body)["password"].as_str().unwrap_or("").to_string();
    let hash = one(&db.0, "SELECT password_hash FROM users WHERE id = ?", &[P::I(u.id)]).await.map(|r| vs(&r, "password_hash")).unwrap_or_default();
    if password.is_empty() || hash.is_empty() || !verify_password(&password, &hash) {
        state().fails.entry(u.id).or_default().push(Instant::now());
        audit(&db.0, u.id, "payroll.reauth_failed", "pr_slip", None, "Xác thực lại để xem phiếu lương thất bại", None).await;
        // Không dùng 401: giao diện sẽ hiểu nhầm là hết phiên đăng nhập.
        return Err(fail(StatusCode::BAD_REQUEST, "Mật khẩu không đúng"));
    }
    let mut s = state();
    s.fails.remove(&u.id);
    let now = Instant::now();
    s.grants.retain(|_, (_, t)| now.duration_since(*t) < TTL);
    s.grants.insert(session, (u.id, now));
    ok(json!({"ok": true, "minutes": TTL.as_secs() / 60}))
}

pub async fn setting_put(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    if !can_manage(&u) {
        return Err(forb("Bạn không có quyền thay đổi thiết lập lương"));
    }
    let Some(on) = super::body_of(&body).get("required").and_then(Value::as_bool) else {
        return Err(fail(StatusCode::BAD_REQUEST, "Thiếu giá trị bật/tắt"));
    };
    run(&db.0, "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
        &[P::S(KEY.into()), P::S(on.to_string()), P::S(crate::meetings::now_str()), P::I(u.id)]).await?;
    audit(&db.0, u.id, "payroll.config.reauth", "payroll_config", None, if on { "Bật xác thực lại trước khi xem phiếu lương" } else { "Tắt xác thực lại trước khi xem phiếu lương" }, None).await;
    ok(json!({"ok": true, "required": on}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn giay_phep_gan_voi_phien_va_het_han() {
        let mut s = State::default();
        let t0 = Instant::now();
        s.grants.insert("phien-a".into(), (7, t0));
        assert!(s.granted("phien-a", 7, t0 + Duration::from_secs(60)));
        assert!(!s.granted("phien-b", 7, t0), "phiên khác không dùng chung");
        assert!(!s.granted("phien-a", 8, t0), "người khác không dùng chung");
        assert!(!s.granted("phien-a", 7, t0 + TTL), "hết hạn");
    }

    #[test]
    fn sai_nam_lan_thi_khoa_roi_tu_mo() {
        let mut s = State::default();
        let t0 = Instant::now();
        s.fails.insert(7, vec![t0; MAX_FAILS]);
        assert_eq!(s.fails_left(7, t0), 0);
        assert_eq!(s.fails_left(7, t0 + WINDOW), MAX_FAILS);
    }
}
