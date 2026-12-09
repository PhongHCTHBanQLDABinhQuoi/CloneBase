//! bootstrap — tạo tài khoản admin đầu tiên (idempotent).
//!
//! Giống bản Node: nếu CHƯA có user nào mang vai trò `admin`, tạo user `admin` với mật khẩu
//! NGẪU NHIÊN và cờ `must_change_password = TRUE`. Trả về mật khẩu thô MỘT LẦN cho caller
//! (platform-web) ghi ra file `data/MAT-KHAU-ADMIN-LAN-DAU.txt` rồi buộc đổi khi đăng nhập.
//! Mật khẩu KHÔNG bao giờ được log. Chạy lại khi đã có admin ⇒ trả `None`, không đổi gì.

use crate::auth::{hash_password, validate_password_policy, AuthError};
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

/// Đảm bảo có admin. Trả `Some(mật_khẩu_thô)` nếu VỪA tạo admin mới; `None` nếu đã có.
pub async fn ensure_admin(pool: &PgPool) -> Result<Option<String>, AuthError> {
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
        return Ok(None);
    }

    let password = gen_password()?;
    let hash = hash_password(&password)?;

    // Tạo user 'admin'. Nếu username đã tồn tại (nhưng chưa có vai trò admin) thì tái dùng id
    // và KHÔNG trả mật khẩu (vì ta không đổi mật khẩu của user sẵn có).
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

    let (uid, new_password) = match inserted {
        Some(id) => (id, Some(password)),
        None => {
            let id: i64 = sqlx::query_scalar("SELECT id FROM users WHERE username = 'admin'")
                .fetch_one(pool)
                .await?;
            (id, None)
        }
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

    Ok(new_password)
}
