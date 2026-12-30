//! bootstrap — tài khoản admin đầu tiên (idempotent) và liên kết đặt mật khẩu cho nó.
//!
//! Admin đầu tiên KHÔNG có mật khẩu nào dùng được: cột băm nhận một chuỗi ngẫu nhiên bị bỏ ngay,
//! không ghi ra tệp, không in, không log. Người vận hành lấy [`cap_lien_ket_admin`] (dùng một lần,
//! có hạn, CSDL chỉ giữ bản băm) và chuyển tận tay quản trị cơ quan. Cơ quan vừa tạo chưa có SMTP
//! nên không gửi thư được.

use crate::auth::{hash_password, hash_token, validate_password_policy, verify_password, AuthError};
use crate::PgPool;
use std::path::{Path, PathBuf};

/// Giá trị cột băm của tài khoản CHƯA đặt mật khẩu (khớp `CHUA_DAT` bên Node): không mật khẩu nào khớp.
pub const CHUA_DAT: &str = "!chua-dat";
/// Hạn của liên kết đặt mật khẩu lần đầu, tính bằng giờ.
pub const GIO_LIEN_KET: i64 = 24;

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
    let mut conn = pool.acquire().await?;
    Ok(Some(cap_lien_ket(&mut conn, uid, gio).await?))
}

/// Vô hiệu mọi mã đặt mật khẩu chưa dùng của một tài khoản.
pub async fn huy_lien_ket(conn: &mut sqlx::SqliteConnection, uid: i64) -> Result<(), AuthError> {
    sqlx::query("UPDATE password_resets SET used_at = datetime('now','localtime') WHERE user_id = ? AND used_at IS NULL")
        .bind(uid)
        .execute(conn)
        .await?;
    Ok(())
}

/// Mã đặt mật khẩu dùng một lần cho ĐÚNG một tài khoản (CSDL chỉ giữ bản băm); mã cũ bị huỷ.
pub async fn cap_lien_ket(conn: &mut sqlx::SqliteConnection, uid: i64, gio: i64) -> Result<String, AuthError> {
    let token = crate::security::random_token().ok_or_else(|| AuthError::Hash("không sinh được mã".into()))?;
    huy_lien_ket(&mut *conn, uid).await?;
    sqlx::query(
        "INSERT INTO password_resets (user_id, token_hash, created_at, expires_at) \
         VALUES (?, ?, datetime('now','localtime'), datetime('now','localtime', '+' || ? || ' hours'))",
    )
    .bind(uid)
    .bind(hash_token(&token))
    .bind(gio)
    .execute(conn)
    .await?;
    Ok(token)
}

const TEN_TEP_MAT_KHAU: &str = "MAT-KHAU-ADMIN-LAN-DAU.txt";

/// Toàn bộ nội dung tệp mà các bản cũ sinh ra (bản Node, bản Rust) — phần đầu và phần đuôi quanh mật khẩu.
const MAU_TEP: [(&str, &str); 2] = [
    ("Tài khoản: admin\r\nMật khẩu lần đầu: ", "\r\n\r\nĐăng nhập xong hệ thống sẽ yêu cầu đổi mật khẩu. Hãy XÓA tệp này sau khi đổi.\r\n"),
    ("username: admin\npassword: ", "\n\nĐổi mật khẩu NGAY sau khi đăng nhập lần đầu, rồi xoá file này.\n"),
];

/// Kết quả [`don_tep_mat_khau_cu`].
#[derive(Debug, PartialEq, Eq)]
pub enum TepMatKhau {
    KhongCo,
    DaXoa(PathBuf),
    /// Tệp còn đó; kèm lý do không tự xoá.
    GiuLai(PathBuf, &'static str),
}

/// Mật khẩu trong tệp, chỉ khi TOÀN BỘ nội dung đúng mẫu máy sinh (người vận hành sửa thêm gì ⇒ `None`).
fn mat_khau_trong_tep(noi_dung: &str) -> Option<&str> {
    MAU_TEP
        .iter()
        .find_map(|(dau, duoi)| noi_dung.strip_prefix(dau)?.strip_suffix(duoi))
        .filter(|pw| !pw.is_empty() && !pw.contains(char::is_whitespace))
}

/// Xoá tệp mật khẩu do bản cũ để lại — CHỈ đúng một tên tệp, nằm cạnh tệp CSDL đang mở (thư mục của chính
/// cơ quan này), và chỉ khi chắc mật khẩu trong tệp đã hết hiệu lực: admin đã tự đặt mật khẩu và mật khẩu
/// trong tệp không còn khớp. Mọi trường hợp còn lại giữ nguyên tệp.
pub async fn don_tep_mat_khau_cu(pool: &PgPool) -> Result<TepMatKhau, AuthError> {
    let db: Option<String> = sqlx::query_scalar("SELECT file FROM pragma_database_list WHERE name = 'main'")
        .fetch_optional(pool)
        .await?;
    let Some(thu_muc) = db.as_deref().filter(|f| !f.is_empty()).and_then(|f| Path::new(f).parent()) else {
        return Ok(TepMatKhau::KhongCo);
    };
    let tep = thu_muc.join(TEN_TEP_MAT_KHAU);
    let Ok(meta) = std::fs::symlink_metadata(&tep) else { return Ok(TepMatKhau::KhongCo) };
    if !meta.is_file() || meta.len() > 1024 {
        return Ok(TepMatKhau::GiuLai(tep, "không phải tệp thường của hệ thống; hãy tự kiểm tra"));
    }
    let noi_dung = std::fs::read_to_string(&tep).unwrap_or_default();
    let Some(pw) = mat_khau_trong_tep(&noi_dung) else {
        return Ok(TepMatKhau::GiuLai(tep, "nội dung khác mẫu máy sinh; hãy tự xoá sau khi kiểm tra"));
    };
    let bam: Option<String> = sqlx::query_scalar(
        "SELECT password_hash FROM users WHERE username = 'admin' AND status = 'active' AND deleted_at IS NULL \
         AND password_changed_at IS NOT NULL AND must_change_password = 0",
    )
    .fetch_optional(pool)
    .await?;
    let Some(bam) = bam else {
        return Ok(TepMatKhau::GiuLai(tep, "admin chưa đặt mật khẩu mới; tệp sẽ được xoá sau khi đặt"));
    };
    // `verify_password` trả `false` cả khi chuỗi băm lạ — khi đó không được coi là "đã đổi".
    if !(bam.starts_with("scrypt$") || bam.starts_with("$argon2")) {
        return Ok(TepMatKhau::GiuLai(tep, "không kiểm được mật khẩu đang lưu; hãy tự xoá"));
    }
    if verify_password(pw, &bam) {
        return Ok(TepMatKhau::GiuLai(tep, "mật khẩu trong tệp VẪN đăng nhập được; hãy đổi mật khẩu admin"));
    }
    match std::fs::remove_file(&tep) {
        Ok(()) => Ok(TepMatKhau::DaXoa(tep)),
        Err(_) => Ok(TepMatKhau::GiuLai(tep, "không xoá được; hãy tự xoá")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chi_nhan_dung_toan_bo_mau() {
        let (dau, duoi) = MAU_TEP[0];
        let dung = format!("{dau}Qt@0a1b2c3d9{duoi}");
        assert_eq!(mat_khau_trong_tep(&dung), Some("Qt@0a1b2c3d9"));
        assert_eq!(mat_khau_trong_tep(&format!("{dung}ghi chú thêm")), None);
        assert_eq!(mat_khau_trong_tep(&format!("{dau}{duoi}")), None);
        assert_eq!(mat_khau_trong_tep(&format!("{dau}a b{duoi}")), None);
        assert_eq!(mat_khau_trong_tep("password: abc"), None);
    }
}
