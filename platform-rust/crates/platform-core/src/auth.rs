//! auth — băm mật khẩu (Argon2id) + phiên đăng nhập.
//!
//! Port từ `server/core/auth.js` của bản Node, nâng cấp:
//!   * Node dùng scrypt (`scrypt$N$r$p$salt$hash`); bản này dùng **Argon2id** (PHC string).
//!   * Phiên: token ngẫu nhiên 32 byte (→ hex) đặt trong cookie `qtdh_sid`
//!     (httpOnly, SameSite=Lax); CSDL lưu SHA-256(token) ở `sessions.id` — KHỚP Node (base64url
//!     token, id = sha256(token)) nên cùng cookie hai bên đọc được một phiên.
//!
//! Hash scrypt cũ của bản Node **đã đọc được**: xem `verify_scrypt` dưới đây (so khớp hằng-thời-gian)
//! và `needs_rehash`. Cổng Rust gọi cả hai khi đăng nhập (`platform-web/src/auth.rs:415`), nên tài
//! khoản tạo từ thời Node vẫn vào được và hash **tự nâng lên Argon2id ngay lần đăng nhập đầu**, trong
//! suốt với người dùng. (Ghi chú cũ ghi là việc TODO của `platform-migrate` — đã lỗi thời, đối chiếu
//! lại 03/01/2027.)

// argon2 0.6 re-export các trait + kiểu PasswordHash (= phc::PasswordHash) ở crate-root.
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use sha2::{Digest, Sha256};
use crate::PgPool;

/// Thời hạn phiên (ngày). Node dùng 7 ngày trượt (sliding); giữ nguyên.
pub const SESSION_TTL_DAYS: i32 = 7;

/// Tên cookie phiên — GIỮ NGUYÊN như bản Node để tương thích khi chạy song song
/// (strangler-fig: gateway Rust và app Node chia sẻ cùng khái niệm phiên sau này).
pub const SESSION_COOKIE: &str = "qtdh_sid";

#[derive(Debug, thiserror::Error)]
pub enum AuthError {
    #[error("băm mật khẩu thất bại: {0}")]
    Hash(String),
    #[error("mật khẩu không đạt: tối thiểu 8 ký tự, có cả chữ và số")]
    WeakPassword,
    #[error(transparent)]
    Db(#[from] sqlx::Error),
}

/// Băm mật khẩu bằng Argon2id (tham số mặc định của crate `argon2`, đã là Argon2id).
///
/// `hash_password` tự sinh salt 16 byte từ OS RNG (feature `getrandom` của argon2, bật mặc định).
/// Trả về PHC string `$argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>` để lưu `users.password_hash`.
pub fn hash_password(plain: &str) -> Result<String, AuthError> {
    let phc = Argon2::default()
        .hash_password(plain.as_bytes())
        .map_err(|e| AuthError::Hash(e.to_string()))?;
    Ok(phc.to_string())
}

/// Xác minh mật khẩu với giá trị đã lưu. Hiểu CẢ hai định dạng:
///   * `scrypt$N$r$p$salt(b64)$hash(b64)` — hash cũ do bản Node tạo (verify tương thích);
///   * PHC Argon2id — hash mới.
/// Trả `false` nếu không khớp hoặc chuỗi hỏng. Sau khi login đúng bằng hash scrypt, nên gọi
/// [`needs_rehash`] để nâng cấp sang Argon2id (xem login handler ở platform-web).
pub fn verify_password(plain: &str, stored: &str) -> bool {
    if let Some(result) = verify_scrypt_legacy(plain, stored) {
        return result;
    }
    match PasswordHash::new(stored) {
        Ok(parsed) => Argon2::default()
            .verify_password(plain.as_bytes(), &parsed)
            .is_ok(),
        Err(_) => false,
    }
}

/// `true` nếu hash đã lưu KHÔNG phải Argon2id (ví dụ scrypt cũ của Node) ⇒ nên rehash sang
/// Argon2id sau khi xác thực đúng, để dần loại bỏ scrypt.
pub fn needs_rehash(stored: &str) -> bool {
    !stored.starts_with("$argon2")
}

/// Verify hash scrypt định dạng Node. Trả `Some(bool)` nếu `stored` đúng định dạng `scrypt$...`,
/// `None` nếu không phải (để caller thử Argon2). So khớp hằng-thời-gian.
fn verify_scrypt_legacy(plain: &str, stored: &str) -> Option<bool> {
    let rest = stored.strip_prefix("scrypt$")?;
    let mut it = rest.split('$');
    let n: u64 = it.next()?.parse().ok()?;
    let r: u32 = it.next()?.parse().ok()?;
    let p: u32 = it.next()?.parse().ok()?;
    let salt = B64.decode(it.next()?).ok()?;
    let expected = B64.decode(it.next()?).ok()?;
    if it.next().is_some() {
        return Some(false); // thừa trường ⇒ chuỗi hỏng
    }
    if n < 2 || !n.is_power_of_two() {
        return Some(false);
    }
    let log_n = n.trailing_zeros() as u8; // 16384 → 14
    // scrypt 0.12: Params::new(log_n, r, p); độ dài khoá = độ dài buffer output bên dưới.
    let params = scrypt::Params::new(log_n, r, p).ok()?;
    let mut out = vec![0u8; expected.len()];
    if scrypt::scrypt(plain.as_bytes(), &salt, &params, &mut out).is_err() {
        return Some(false);
    }
    Some(ct_eq(&out, &expected))
}

/// So sánh hằng-thời-gian (chống timing attack).
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Chính sách mật khẩu tối thiểu (khớp bản Node): ≥ 8 ký tự, có ít nhất 1 chữ và 1 số.
pub fn validate_password_policy(pw: &str) -> Result<(), AuthError> {
    let has_letter = pw.chars().any(|c| c.is_alphabetic());
    let has_digit = pw.chars().any(|c| c.is_ascii_digit());
    if pw.chars().count() >= 8 && has_letter && has_digit {
        Ok(())
    } else {
        Err(AuthError::WeakPassword)
    }
}

/// Sinh token phiên: 32 byte ngẫu nhiên → hex (64 ký tự). Đây là giá trị đặt vào cookie.
pub fn new_session_token() -> Result<String, AuthError> {
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|e| AuthError::Hash(e.to_string()))?;
    Ok(hex::encode(b))
}

/// SHA-256(token) → hex. CSDL chỉ lưu giá trị này, không bao giờ lưu token thật.
pub fn hash_token(token: &str) -> String {
    let mut h = Sha256::new();
    h.update(token.as_bytes());
    hex::encode(h.finalize())
}

/// Tạo phiên cho `user_id`, trả về **token thật** để caller đặt vào cookie `qtdh_sid`.
///
/// KHỚP cơ chế phiên của Node (`server/core/auth.js`) để chạy strangler-fig chung app.db:
/// cột `sessions.id` = `SHA-256(token)` (hex), các mốc thời gian là chuỗi GIỜ ĐỊA PHƯƠNG
/// `YYYY-MM-DD HH:MM:SS` (`datetime('now','localtime')`) — để Node đọc/so sánh được cùng phiên.
pub async fn create_session(pool: &PgPool, user_id: i64) -> Result<String, AuthError> {
    let token = new_session_token()?;
    let sid = hash_token(&token); // = SHA-256(token) hex = id phiên Node dùng
    sqlx::query(
        "INSERT INTO sessions \
           (id, user_id, created_at, expires_at, last_seen_at, ip, user_agent, remember) \
         VALUES (?, ?, datetime('now','localtime'), \
                 datetime('now','localtime', '+' || ? || ' days'), \
                 datetime('now','localtime'), '', '', 0)",
    )
    .bind(&sid)
    .bind(user_id)
    .bind(SESSION_TTL_DAYS)
    .execute(pool)
    .await?;
    Ok(token)
}

/// Tra phiên từ token (giá trị cookie). Trả `Some(user_id)` nếu phiên còn hạn.
/// Đồng thời gia hạn trượt + cập nhật `last_seen_at` (giống Node). So hạn bằng chuỗi giờ địa phương.
pub async fn lookup_session(pool: &PgPool, token: &str) -> Result<Option<i64>, AuthError> {
    let sid = hash_token(token);
    let row: Option<(i64,)> = sqlx::query_as(
        "UPDATE sessions \
         SET last_seen_at = datetime('now','localtime'), \
             expires_at   = datetime('now','localtime', '+' || ? || ' days') \
         WHERE id = ? AND expires_at > datetime('now','localtime') \
         RETURNING user_id",
    )
    .bind(SESSION_TTL_DAYS)
    .bind(&sid)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|r| r.0))
}

/// Xoá phiên (đăng xuất). Idempotent.
pub async fn destroy_session(pool: &PgPool, token: &str) -> Result<(), AuthError> {
    let sid = hash_token(token);
    sqlx::query("DELETE FROM sessions WHERE id = ?")
        .bind(&sid)
        .execute(pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_then_verify_roundtrip() {
        let phc = hash_password("matkhau123").expect("hash ok");
        assert!(phc.starts_with("$argon2id$"), "phải là PHC Argon2id: {phc}");
        assert!(verify_password("matkhau123", &phc));
        assert!(!verify_password("saibet", &phc));
    }

    #[test]
    fn two_hashes_of_same_password_differ() {
        // salt ngẫu nhiên ⇒ hai PHC khác nhau nhưng cùng verify đúng.
        let a = hash_password("matkhau123").unwrap();
        let b = hash_password("matkhau123").unwrap();
        assert_ne!(a, b);
        assert!(verify_password("matkhau123", &a));
        assert!(verify_password("matkhau123", &b));
    }

    #[test]
    fn verify_rejects_garbage_hash() {
        // chuỗi hỏng ⇒ false, không panic.
        assert!(!verify_password("x", "không-phải-phc"));
        assert!(!verify_password("x", "scrypt$16384$8$1$@@@$@@@")); // base64 hỏng
    }

    #[test]
    fn verify_node_scrypt_vector() {
        // Hash THẬT do Node sinh (crypto.scryptSync, N=16384 r=8 p=1 keylen=64) cho "Test@12345".
        const NODE_HASH: &str = "scrypt$16384$8$1$CluqoKGddTztUY7IHsawlA==$NxB2kDYbPZakA9URFFoaUjH1fWp6GfTddZyJ1HSIiEgmLNqfooTF/aO9CUKd9D965u0IzK/QkDCm0oMwqCvJqA==";
        assert!(verify_password("Test@12345", NODE_HASH), "phải verify được hash scrypt của Node");
        assert!(!verify_password("Test@12346", NODE_HASH), "mật khẩu sai phải trượt");
        assert!(needs_rehash(NODE_HASH), "scrypt cần rehash sang Argon2id");
    }

    #[test]
    fn verify_node_argon2id_vector() {
        // Băm do Node sinh bằng `crypto.argon2Sync('argon2id', m=19456, t=2, p=1, tag 32 byte)` cho "Test@12345".
        // Hai chiều cùng thuật toán + cùng cách đọc chuỗi PHC ⇒ Node (`verifyArgon2`, server/core/auth.js) kiểm được
        // băm do cổng Rust tạo, và ngược lại.
        const NODE_PHC: &str = "$argon2id$v=19$m=19456,t=2,p=1$MDEyMzQ1Njc4OWFiY2RlZg$ffhZaAcp76dftyg33eOEpne/EUleNgIM5kuCtm1eAHE";
        assert!(verify_password("Test@12345", NODE_PHC), "phải kiểm được băm Argon2id của Node");
        assert!(!verify_password("Test@12346", NODE_PHC));
        assert!(!needs_rehash(NODE_PHC));
    }

    #[test]
    fn argon2_does_not_need_rehash() {
        let phc = hash_password("matkhau123").unwrap();
        assert!(!needs_rehash(&phc));
    }

    #[test]
    fn password_policy() {
        assert!(validate_password_policy("abc12345").is_ok());
        assert!(validate_password_policy("short1").is_err()); // < 8
        assert!(validate_password_policy("khongchuso").is_err()); // thiếu số
        assert!(validate_password_policy("12345678").is_err()); // thiếu chữ
    }

    #[test]
    fn token_is_64_hex_chars_and_hash_is_deterministic() {
        let t = new_session_token().unwrap();
        assert_eq!(t.len(), 64);
        assert!(t.chars().all(|c| c.is_ascii_hexdigit()));
        // SHA-256 → 32 byte → 64 hex; cùng input ⇒ cùng hash.
        let h1 = hash_token(&t);
        let h2 = hash_token(&t);
        assert_eq!(h1, h2);
        assert_eq!(h1.len(), 64);
        assert_ne!(h1, t); // hash khác token thật
    }
}
