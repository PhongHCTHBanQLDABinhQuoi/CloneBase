//! Khuôn cấu hình dùng chung: **mặc định trong mã + ghi đè qua bảng `settings`**.
//!
//! Để trống khoá = dùng mặc định, nên phân hệ nhận khuôn này không đổi hành vi.

use crate::PgPool;
use serde_json::Value;

/// Địa danh ghi trên văn bản khi cơ quan chưa đặt `settings['org.place']`.
pub const DIA_DANH_MAC_DINH: &str = "Bình Quới";

/// Gộp sâu `over` lên `base` — khớp `deepMerge` của `server/modules/kpi/ext.js`.
///
/// - Đối tượng: gộp từng khoá, **chỉ giữ khoá có trong mặc định** (khoá lạ bị bỏ).
/// - Mảng: **thay nguyên**, không nối; ghi đè không phải mảng thì giữ mặc định.
/// - Giá trị đơn: `null` hoặc thiếu = giữ mặc định. Node khác đúng ở đây (`null` đè được lên giá
///   trị đơn); Rust giữ mặc định để một ô bỏ trống không làm mất ngưỡng.
///
/// Phân hệ cần giữ khoá lạ (như `citizen.config`) thì **không** dùng hàm này.
pub fn gop(base: &Value, over: &Value) -> Value {
    match base {
        Value::Object(b) => Value::Object(b.iter().map(|(k, v)| (k.clone(), gop(v, over.get(k).unwrap_or(&Value::Null)))).collect()),
        Value::Array(_) => if over.is_array() { over.clone() } else { base.clone() },
        _ => if over.is_null() { base.clone() } else { over.clone() },
    }
}

async fn tho(db: &PgPool, khoa: &str) -> Option<String> {
    sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(khoa).fetch_optional(db).await.ok().flatten()
}

/// Giá trị JSON của `settings[khoa]`; `Null` khi thiếu hoặc không phải JSON.
pub async fn doc_khoa(db: &PgPool, khoa: &str) -> Value {
    tho(db, khoa).await.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

/// Địa danh theo thứ tự: giá trị riêng của phân hệ → `org.place` → [`DIA_DANH_MAC_DINH`].
pub async fn dia_danh(db: &PgPool, rieng: Option<&str>) -> String {
    if let Some(r) = rieng.map(str::trim).filter(|r| !r.is_empty()) {
        return r.to_string();
    }
    // Chuỗi trần (không bọc JSON) vẫn nhận, như `settings.get` của Node.
    let chung = tho(db, "org.place").await.map(|t| match serde_json::from_str::<Value>(&t) {
        Ok(v) => v.as_str().unwrap_or("").to_string(),
        Err(_) => t,
    });
    chung.map(|c| c.trim().to_string()).filter(|c| !c.is_empty()).unwrap_or_else(|| DIA_DANH_MAC_DINH.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn gop_theo_tung_ca_bien() {
        let base = json!({"a": {"x": 1, "y": 2}, "m": [1, 2], "s": "cu"});
        assert_eq!(gop(&base, &Value::Null), base);
        assert_eq!(
            gop(&base, &json!({"a": {"y": 9}, "m": [3], "s": null, "la": 1})),
            json!({"a": {"x": 1, "y": 9}, "m": [3], "s": "cu"})
        );
        // Sai kiểu ở đối tượng hoặc mảng thì giữ mặc định.
        assert_eq!(gop(&base, &json!({"a": 5, "m": "x"})), base);
    }

    #[tokio::test]
    async fn dia_danh_theo_thu_tu_uu_tien() {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        assert_eq!(dia_danh(&db, None).await, DIA_DANH_MAC_DINH);
        for (luu, mong) in [("\"Địa Danh Thử\"", "Địa Danh Thử"), ("Chuỗi trần", "Chuỗi trần"), ("\"  \"", DIA_DANH_MAC_DINH), ("null", DIA_DANH_MAC_DINH)] {
            sqlx::query("INSERT OR REPLACE INTO settings VALUES ('org.place', ?)").bind(luu).execute(&db).await.unwrap();
            assert_eq!(dia_danh(&db, None).await, mong, "{luu}");
            assert_eq!(dia_danh(&db, Some("  ")).await, mong, "{luu}");
            assert_eq!(dia_danh(&db, Some("Riêng")).await, "Riêng");
        }
    }
}
