//! policy — chính sách mật khẩu cấu hình được (độ dài, ký tự, cấm dùng lại, hạn đổi định kỳ).
//! Mức sàn "8 ký tự, có chữ và số" luôn áp dụng: cấu hình chỉ làm CHẶT thêm, không nới được.

use platform_core::{auth, PgPool};
use serde_json::{json, Value};

use crate::account::setting;
use crate::tables_svc::{count, now_ts, P};

pub const KEY_MIN: &str = "security.password_min_length";
pub const KEY_UPPER: &str = "security.password_require_upper";
pub const KEY_SYMBOL: &str = "security.password_require_symbol";
pub const KEY_HISTORY: &str = "security.password_history";
pub const KEY_MAX_AGE: &str = "security.password_max_age_days";

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Policy {
    pub min_length: i64,
    pub require_upper: bool,
    pub require_symbol: bool,
    /// Số mật khẩu gần nhất (kể cả đang dùng) không được đặt lại; 0 = chỉ cấm trùng mật khẩu đang dùng khi tự đổi.
    pub history: i64,
    /// Số ngày phải đổi mật khẩu; 0 = không bắt buộc.
    pub max_age_days: i64,
}

impl Policy {
    pub fn normalize(v: &Value) -> Policy {
        let int = |k: &str| v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0);
        let flag = |k: &str| v.get(k).is_some_and(|x| x.as_bool() == Some(true) || x.as_i64() == Some(1));
        Policy {
            min_length: int("min_length").clamp(8, 64),
            require_upper: flag("require_upper"),
            require_symbol: flag("require_symbol"),
            history: int("history").clamp(0, 12),
            max_age_days: int("max_age_days").clamp(0, 730),
        }
    }
    pub fn to_json(self) -> Value {
        json!({ "min_length": self.min_length, "require_upper": self.require_upper, "require_symbol": self.require_symbol, "history": self.history, "max_age_days": self.max_age_days })
    }
    /// Phần thuần: độ dài + loại ký tự.
    pub fn text_error(&self, pw: &str) -> Option<String> {
        if (pw.chars().count() as i64) < self.min_length {
            return Some(format!("Mật khẩu phải có ít nhất {} ký tự", self.min_length));
        }
        if !pw.chars().any(char::is_alphabetic) || !pw.chars().any(|c| c.is_ascii_digit()) {
            return Some("Mật khẩu phải gồm cả chữ và số".into());
        }
        if self.require_upper && !pw.chars().any(char::is_uppercase) {
            return Some("Mật khẩu phải có ít nhất một chữ hoa".into());
        }
        if self.require_symbol && !pw.chars().any(|c| !c.is_alphanumeric() && !c.is_whitespace()) {
            return Some("Mật khẩu phải có ít nhất một ký tự đặc biệt".into());
        }
        None
    }
}

pub async fn load(db: &PgPool) -> Policy {
    let v = json!({
        "min_length": setting(db, KEY_MIN).await,
        "require_upper": setting(db, KEY_UPPER).await,
        "require_symbol": setting(db, KEY_SYMBOL).await,
        "history": setting(db, KEY_HISTORY).await,
        "max_age_days": setting(db, KEY_MAX_AGE).await,
    });
    Policy::normalize(&v)
}

/// Kiểm mật khẩu mới theo chính sách; `uid` có giá trị thì kiểm cả lịch sử dùng lại.
pub async fn check(db: &PgPool, uid: Option<i64>, pw: &str) -> Result<(), String> {
    let p = load(db).await;
    if let Some(m) = p.text_error(pw) {
        return Err(m);
    }
    let Some(uid) = uid.filter(|_| p.history > 0) else { return Ok(()) };
    let current: Option<String> = sqlx::query_scalar::<_, Option<String>>("SELECT password_hash FROM users WHERE id = ?").bind(uid).fetch_optional(db).await.ok().flatten().flatten();
    let old: Vec<(String,)> = sqlx::query_as("SELECT password_hash FROM password_history WHERE user_id = ? ORDER BY id DESC LIMIT ?")
        .bind(uid)
        .bind(p.history - 1)
        .fetch_all(db)
        .await
        .map_err(|_| "Không kiểm được lịch sử mật khẩu, vui lòng thử lại".to_string())?;
    if current.into_iter().chain(old.into_iter().map(|r| r.0)).any(|h| auth::verify_password(pw, &h)) {
        return Err(format!("Không được dùng lại {} mật khẩu gần nhất", p.history));
    }
    Ok(())
}

/// Cất bản băm đang dùng vào lịch sử — gọi TRƯỚC khi ghi mật khẩu mới. Giữ tối đa 12 dòng.
pub async fn remember(db: &PgPool, uid: i64) {
    let _ = sqlx::query("INSERT INTO password_history (user_id, password_hash, created_at) SELECT id, password_hash, ? FROM users WHERE id = ? AND password_hash IS NOT NULL")
        .bind(now_ts())
        .bind(uid)
        .execute(db)
        .await;
    let _ = sqlx::query("DELETE FROM password_history WHERE user_id = ? AND id NOT IN (SELECT id FROM password_history WHERE user_id = ? ORDER BY id DESC LIMIT 12)")
        .bind(uid)
        .bind(uid)
        .execute(db)
        .await;
}

/// Mật khẩu đã quá hạn đổi định kỳ (tài khoản dịch vụ không đăng nhập bằng mật khẩu nên không tính).
pub async fn expired(db: &PgPool, uid: i64) -> bool {
    let days = load(db).await.max_age_days;
    days > 0
        && count(
            db,
            "SELECT COUNT(*) FROM users WHERE id = ? AND COALESCE(account_type,'staff') <> 'service' \
             AND COALESCE(password_changed_at, created_at) < datetime('now','localtime', '-' || ? || ' days')",
            &[P::I(uid), P::I(days)],
        )
        .await
            > 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cau_hinh_khong_noi_duoc_muc_san() {
        let p = Policy::normalize(&json!({ "min_length": 1, "history": 99, "max_age_days": -5 }));
        assert_eq!((p.min_length, p.history, p.max_age_days), (8, 12, 0));
        assert!(p.text_error("abc12").is_some());
        assert!(p.text_error("abcdefgh").is_some());
        assert!(p.text_error("abcdefg1").is_none());
    }

    #[test]
    fn yeu_cau_them() {
        let p = Policy::normalize(&json!({ "min_length": 12, "require_upper": true, "require_symbol": true }));
        assert!(p.text_error("abcdefgh123!").is_some());
        assert!(p.text_error("Abcdefgh1234").is_some());
        assert!(p.text_error("Abcdefgh123!").is_none());
    }
}
