//! security — TOTP (RFC 6238), mã dự phòng và mã ngẫu nhiên; khớp `server/core/security.js` để hai bên
//! dùng chung cột `users.totp_*` và bảng `user_backup_codes`.
//!
//! SHA-1/HMAC-SHA1 viết tại chỗ (chỉ phục vụ TOTP theo chuẩn) để không thêm phụ thuộc mới.

use base64::engine::general_purpose::{STANDARD as B64, URL_SAFE_NO_PAD};
use base64::Engine as _;

const B32: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP: i64 = 30;
const CODE_ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";

fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut msg = data.to_vec();
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&((data.len() as u64) * 8).to_be_bytes());
    for block in msg.chunks(64) {
        let mut w = [0u32; 80];
        for (i, c) in block.chunks(4).enumerate() {
            w[i] = u32::from_be_bytes([c[0], c[1], c[2], c[3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = t;
        }
        for (x, y) in h.iter_mut().zip([a, b, c, d, e]) {
            *x = x.wrapping_add(y);
        }
    }
    let mut out = [0u8; 20];
    for (i, v) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&v.to_be_bytes());
    }
    out
}

fn hmac_sha1(key: &[u8], msg: &[u8]) -> [u8; 20] {
    let mut k = [0u8; 64];
    if key.len() > 64 {
        k[..20].copy_from_slice(&sha1(key));
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut inner: Vec<u8> = k.iter().map(|b| b ^ 0x36).collect();
    inner.extend_from_slice(msg);
    let mut outer: Vec<u8> = k.iter().map(|b| b ^ 0x5c).collect();
    outer.extend_from_slice(&sha1(&inner));
    sha1(&outer)
}

pub fn base32_encode(buf: &[u8]) -> String {
    let (mut bits, mut value, mut out) = (0u32, 0u32, String::new());
    for b in buf {
        value = ((value << 8) | u32::from(*b)) & 0xffff;
        bits += 8;
        while bits >= 5 {
            out.push(B32[((value >> (bits - 5)) & 31) as usize] as char);
            bits -= 5;
        }
    }
    if bits > 0 {
        out.push(B32[((value << (5 - bits)) & 31) as usize] as char);
    }
    out
}

fn base32_decode(s: &str) -> Option<Vec<u8>> {
    let (mut bits, mut value, mut out) = (0u32, 0u32, Vec::new());
    for c in s.chars().filter(|c| !c.is_whitespace() && *c != '=' && *c != '-') {
        let i = B32.iter().position(|x| *x as char == c.to_ascii_uppercase())? as u32;
        value = ((value << 5) | i) & 0xffff;
        bits += 5;
        if bits >= 8 {
            out.push((value >> (bits - 8)) as u8);
            bits -= 8;
        }
    }
    Some(out)
}

fn hotp(key: &[u8], counter: u64) -> String {
    let h = hmac_sha1(key, &counter.to_be_bytes());
    let off = (h[19] & 0x0f) as usize;
    let bin = u32::from_be_bytes([h[off] & 0x7f, h[off + 1], h[off + 2], h[off + 3]]);
    format!("{:06}", bin % 1_000_000)
}

/// Bước thời gian hiện tại của TOTP.
pub fn current_step(unix_secs: i64) -> i64 {
    unix_secs / TOTP_STEP
}

/// Kiểm mã TOTP lệch tối đa ±1 bước; mã ở bước ≤ `after_step` bị từ chối (chống dùng lại).
/// Trả số bước khớp.
pub fn verify_totp(secret_b32: &str, code: &str, unix_secs: i64, after_step: Option<i64>) -> Option<i64> {
    let c: String = code.chars().filter(|c| !c.is_whitespace()).collect();
    if c.len() != 6 || !c.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let key = base32_decode(secret_b32).filter(|k| !k.is_empty())?;
    let now = current_step(unix_secs);
    let matched = (-1..=1).map(|w| now + w).find(|s| ct_eq(hotp(&key, *s as u64).as_bytes(), c.as_bytes()))?;
    match after_step {
        Some(a) if matched <= a => None,
        _ => Some(matched),
    }
}

/// Mã TOTP tại một thời điểm (dùng cho kiểm thử).
pub fn totp_at(secret_b32: &str, unix_secs: i64) -> Option<String> {
    Some(hotp(&base32_decode(secret_b32)?, current_step(unix_secs) as u64))
}

fn random_bytes<const N: usize>() -> Option<[u8; N]> {
    let mut b = [0u8; N];
    getrandom::fill(&mut b).ok()?;
    Some(b)
}

/// Khóa TOTP mới: 160 bit dạng base32.
pub fn generate_totp_secret() -> Option<String> {
    Some(base32_encode(&random_bytes::<20>()?))
}

/// Mã ngẫu nhiên 256 bit dạng base64url (liên kết đặt lại mật khẩu, lời mời, webhook).
pub fn random_token() -> Option<String> {
    Some(URL_SAFE_NO_PAD.encode(random_bytes::<32>()?))
}

/// 10 mã dự phòng dạng `abcde-fghjk`.
pub fn generate_backup_codes() -> Option<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    while out.len() < 10 {
        let mut s = String::new();
        while s.len() < 11 {
            if s.len() == 5 {
                s.push('-');
            }
            let [b] = random_bytes::<1>()?;
            // Bỏ phần dư để mọi ký tự có xác suất như nhau.
            let lim = 256 - 256 % CODE_ALPHABET.len();
            if (b as usize) < lim {
                s.push(CODE_ALPHABET[b as usize % CODE_ALPHABET.len()] as char);
            }
        }
        if !out.contains(&s) {
            out.push(s);
        }
    }
    Some(out)
}

fn normalize_backup(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).collect()
}

pub fn looks_like_backup_code(s: &str) -> bool {
    normalize_backup(s).len() == 10
}

fn scrypt_bc(code: &str, salt: &[u8]) -> Option<[u8; 32]> {
    let params = scrypt::Params::new(12, 8, 1).ok()?;
    let mut out = [0u8; 32];
    scrypt::scrypt(normalize_backup(code).as_bytes(), salt, &params, &mut out).ok()?;
    Some(out)
}

/// Băm mã dự phòng theo định dạng `s1$salt$hash` của Node.
pub fn hash_backup_code(code: &str) -> Option<String> {
    let salt = random_bytes::<12>()?;
    Some(format!("s1${}${}", B64.encode(salt), B64.encode(scrypt_bc(code, &salt)?)))
}

pub fn verify_backup_code(code: &str, stored: &str) -> bool {
    let mut it = stored.split('$');
    let (Some("s1"), Some(salt), Some(hash)) = (it.next(), it.next(), it.next()) else { return false };
    let (Ok(salt), Ok(hash)) = (B64.decode(salt), B64.decode(hash)) else { return false };
    scrypt_bc(code, &salt).is_some_and(|a| ct_eq(&a, &hash))
}

/// So sánh không phụ thuộc nội dung (chống đo thời gian).
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn totp_khop_vecto_rfc_6238() {
        // RFC 6238 phụ lục B (SHA1), 6 chữ số cuối.
        let secret = base32_encode(b"12345678901234567890");
        for (t, code) in [(59, "287082"), (1111111109, "081804"), (1234567890, "005924"), (2000000000, "279037")] {
            assert_eq!(totp_at(&secret, t).as_deref(), Some(code), "t={t}");
            assert_eq!(verify_totp(&secret, code, t, None), Some(t / 30));
        }
    }

    #[test]
    fn totp_khong_dung_lai_va_lech_qua_mot_buoc_bi_tu_choi() {
        let secret = generate_totp_secret().unwrap();
        let t = 1_800_000_000;
        let code = totp_at(&secret, t).unwrap();
        let step = verify_totp(&secret, &code, t, None).unwrap();
        assert_eq!(verify_totp(&secret, &code, t, Some(step)), None);
        assert_eq!(verify_totp(&secret, &code, t + 90, None), None);
        assert_eq!(verify_totp(&secret, "abc", t, None), None);
    }

    #[test]
    fn ma_du_phong() {
        let codes = generate_backup_codes().unwrap();
        assert_eq!(codes.len(), 10);
        assert!(codes.iter().all(|c| c.len() == 11 && looks_like_backup_code(c)));
        let h = hash_backup_code(&codes[0]).unwrap();
        assert!(verify_backup_code(&codes[0].to_uppercase(), &h));
        assert!(!verify_backup_code(&codes[1], &h));
    }
}
