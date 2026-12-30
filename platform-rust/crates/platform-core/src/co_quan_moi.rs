//! Phần gieo riêng của một cơ quan VỪA TẠO (`dinh-tuyen tao`): tên cơ quan, địa danh, phòng ban,
//! chức danh. Vai trò, quyền và danh mục chung đã do migration và `seed_perms` gieo.
//!
//! Migration và `seed_perms` còn mang vài nội dung riêng của Ban QLDA Bình Quới; [`go_noi_dung_rieng`]
//! gỡ chúng khỏi cơ quan mới. Thêm migration có nội dung như vậy thì bộ `tao-co-quan` sẽ báo.
//!
//! Cơ quan mới dựng từ migration trên tệp trống, KHÔNG nhân bản CSDL của cơ quan khác.
//! Không có giá trị ngầm định: ba trường tên bắt buộc, vì thiếu thì mã lấy tên mặc định của một cơ
//! quan khác in lên văn bản. Phòng ban, chức danh chỉ ghi đúng những gì người vận hành khai.

use crate::PgPool;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CauHinh {
    pub co_quan_chu_quan: String,
    pub ten_ngan: String,
    pub dia_danh: String,
    #[serde(default)]
    pub phong_ban: Vec<Muc>,
    #[serde(default)]
    pub chuc_danh: Vec<Muc>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Muc {
    pub ten: String,
    #[serde(default)]
    pub ma: Option<String>,
    /// Cấp của chức danh (nhỏ = cao); phòng ban không dùng.
    #[serde(default)]
    pub cap: Option<i64>,
}

impl CauHinh {
    /// Đọc và kiểm tra tệp khai báo (JSON). Lỗi trả về là câu tiếng Việt cho người vận hành.
    pub fn doc(json: &str) -> Result<Self, String> {
        // Trình soạn thảo trên Windows hay chèn BOM.
        let c: Self = serde_json::from_str(json.trim_start_matches('\u{feff}')).map_err(|e| format!("tệp cấu hình sai: {e}"))?;
        for (khoa, v) in [("co_quan_chu_quan", &c.co_quan_chu_quan), ("ten_ngan", &c.ten_ngan), ("dia_danh", &c.dia_danh)] {
            if v.trim().is_empty() {
                return Err(format!("tệp cấu hình: '{khoa}' không được trống"));
            }
        }
        if c.phong_ban.iter().chain(&c.chuc_danh).any(|m| m.ten.trim().is_empty()) {
            return Err("tệp cấu hình: phòng ban và chức danh phải có 'ten'".into());
        }
        Ok(c)
    }
}

/// Ghi phần riêng của cơ quan trong MỘT giao dịch. `goc` = địa chỉ người dùng gõ để vào cơ quan.
pub async fn gieo(pool: &PgPool, ten: &str, goc: &str, c: &CauHinh) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    for (khoa, v) in [
        ("org.name", ten),
        ("org.short_name", c.ten_ngan.trim()),
        ("org.parent", c.co_quan_chu_quan.trim()),
        ("org.place", c.dia_danh.trim()),
        ("mail.app_url", goc),
    ] {
        sqlx::query(
            "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now','localtime')) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(khoa)
        .bind(serde_json::Value::from(v).to_string())
        .execute(&mut *tx)
        .await?;
    }
    for (i, m) in (1i64..).zip(&c.phong_ban) {
        sqlx::query(
            "INSERT INTO departments (name, code, sort_order, created_at, updated_at) \
             VALUES (?, ?, ?, datetime('now','localtime'), datetime('now','localtime'))",
        )
        .bind(m.ten.trim())
        .bind(m.ma.as_deref())
        .bind(i)
        .execute(&mut *tx)
        .await?;
    }
    for (i, m) in (1i64..).zip(&c.chuc_danh) {
        sqlx::query(
            "INSERT INTO positions (name, code, level, sort_order, created_at) \
             VALUES (?, ?, COALESCE(?, 5), ?, datetime('now','localtime'))",
        )
        .bind(m.ten.trim())
        .bind(m.ma.as_deref())
        .bind(m.cap)
        .bind(i)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await
}

/// `(bảng, cột, chữ cũ, chữ thay)` — chữ nhắc phòng ban, cách tổ chức của riêng Ban.
const CHU_RIENG: &[(&str, &str, &str, &str)] = &[
    ("roles", "description", "Phòng HCTH", "Bộ phận hành chính"),
    ("permissions", "name", " (Phòng HCTH)", ""),
    ("permissions", "name", "HCTH: toàn cơ quan", "bộ phận nhân sự: toàn cơ quan"),
    ("permissions", "name", "của Ban", "của cơ quan"),
    ("hrm_doc_types", "note", "; HCTH xác nhận số ngày nhắc trước", ""),
    ("drive_folders", "description", "của Ban", "của cơ quan"),
];

/// Chạy SAU mọi phần gieo, chỉ trên CSDL vừa dựng (chưa ai nhập gì).
pub async fn go_noi_dung_rieng(pool: &PgPool) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    // Danh mục vị trí việc làm theo đề án riêng của Ban; cơ quan mới tự khai.
    sqlx::query("DELETE FROM hrm_job_positions").execute(&mut *tx).await?;
    for (bang, cot, cu, moi) in CHU_RIENG {
        let q = format!("UPDATE {bang} SET {cot} = REPLACE({cot}, ?, ?) WHERE instr({cot}, ?) > 0");
        sqlx::query(sqlx::AssertSqlSafe(q)).bind(cu).bind(moi).bind(cu).execute(&mut *tx).await?;
    }
    tx.commit().await
}
