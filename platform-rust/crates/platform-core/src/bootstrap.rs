//! bootstrap — tài khoản admin đầu tiên (idempotent) và liên kết đặt mật khẩu cho nó.
//!
//! Admin đầu tiên KHÔNG có mật khẩu nào dùng được: cột băm nhận một chuỗi ngẫu nhiên bị bỏ ngay,
//! không ghi ra tệp, không in, không log. Người vận hành lấy [`cap_lien_ket_admin`] (dùng một lần,
//! có hạn, CSDL chỉ giữ bản băm) và chuyển tận tay quản trị cơ quan. Cơ quan vừa tạo chưa có SMTP
//! nên không gửi thư được.

use crate::auth::{hash_password, hash_token, validate_password_policy, AuthError};
use crate::PgPool;

/// Bảng chữ sinh mật khẩu — bỏ ký tự dễ nhầm (0/O/1/I/l) để đọc/gõ lại dễ.
const PW_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
const PW_LEN: usize = 20;

/// Sinh mật khẩu ngẫu nhiên đạt chính sách (≥8, có chữ + số). 20 ký tự ⇒ thừa entropy.
fn gen_password() -> Result<String, AuthError> {
    loop {
        let mut raw = [0u8; PW_LEN];
        getrandom::fill(&mut raw).map_err(|e| AuthError::Hash(e.to_string()))?;
        let s: String = raw
            .iter()
            .map(|b| PW_ALPHABET[(*b as usize) % PW_ALPHABET.len()] as char)
            .collect();
        // Xác suất trượt chính sách là cực nhỏ; nếu trượt thì sinh lại.
        if validate_password_policy(&s).is_ok() {
            return Ok(s);
        }
    }
}

/// Đảm bảo có admin. Trả `true` nếu VỪA tạo admin mới (chưa đăng nhập được).
pub async fn ensure_admin(pool: &PgPool) -> Result<bool, AuthError> {
    // Đã có user nào mang vai trò admin chưa?
    let admin_exists: Option<(i64,)> = sqlx::query_as(
        "SELECT u.id FROM users u \
         JOIN user_roles ur ON ur.user_id = u.id \
         JOIN roles r       ON r.id = ur.role_id \
         WHERE r.code = 'admin' LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;
    if admin_exists.is_some() {
        return Ok(false);
    }

    let hash = hash_password(&gen_password()?)?;

    // Tạo user 'admin'. Nếu username đã tồn tại (nhưng chưa có vai trò admin) thì tái dùng id
    // và không đổi mật khẩu của user sẵn có.
    let inserted: Option<i64> = sqlx::query_scalar(
        "INSERT INTO users \
           (username, full_name, password_hash, status, must_change_password, created_at, updated_at) \
         VALUES ('admin', 'Quản trị hệ thống', ?, 'active', 1, \
                 datetime('now','localtime'), datetime('now','localtime')) \
         ON CONFLICT(username) DO NOTHING \
         RETURNING id",
    )
    .bind(&hash)
    .fetch_optional(pool)
    .await?;

    let uid: i64 = match inserted {
        Some(id) => id,
        None => sqlx::query_scalar("SELECT id FROM users WHERE username = 'admin'").fetch_one(pool).await?,
    };

    // Gán vai trò admin (idempotent).
    sqlx::query(
        "INSERT INTO user_roles (user_id, role_id) \
         SELECT ?, id FROM roles WHERE code = 'admin' \
         ON CONFLICT DO NOTHING",
    )
    .bind(uid)
    .execute(pool)
    .await?;

    Ok(inserted.is_some())
}

/// Cấp mã đặt mật khẩu cho admin CHƯA TỪNG đặt mật khẩu và chưa từng đăng nhập; mã cũ bị huỷ.
/// `None` khi admin đã dùng tài khoản: người vận hành không được tự mở lại tài khoản của cơ quan.
pub async fn cap_lien_ket_admin(pool: &PgPool, gio: i64) -> Result<Option<String>, AuthError> {
    let uid: Option<i64> = sqlx::query_scalar(
        "SELECT u.id FROM users u \
         JOIN user_roles ur ON ur.user_id = u.id \
         JOIN roles r       ON r.id = ur.role_id \
         WHERE r.code = 'admin' AND u.username = 'admin' AND u.status = 'active' AND u.deleted_at IS NULL \
           AND u.password_changed_at IS NULL AND u.last_login_at IS NULL LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;
    let Some(uid) = uid else { return Ok(None) };
    let token = crate::security::random_token().ok_or_else(|| AuthError::Hash("không sinh được mã".into()))?;
    sqlx::query("UPDATE password_resets SET used_at = datetime('now','localtime') WHERE user_id = ? AND used_at IS NULL")
        .bind(uid)
        .execute(pool)
        .await?;
    sqlx::query(
        "INSERT INTO password_resets (user_id, token_hash, created_at, expires_at) \
         VALUES (?, ?, datetime('now','localtime'), datetime('now','localtime', '+' || ? || ' hours'))",
    )
    .bind(uid)
    .bind(hash_token(&token))
    .bind(gio)
    .execute(pool)
    .await?;
    Ok(Some(token))
}
