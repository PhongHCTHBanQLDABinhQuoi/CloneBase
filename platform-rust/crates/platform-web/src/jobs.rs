//! Tác vụ chạy MỘT LẦN MỖI NGÀY ở cổng Rust: nhắc hạn dự án đầu tư, bảo dưỡng tài sản, hạn hồ sơ bồi thường.
//!
//! Đánh dấu ngày đã chạy bằng đúng khóa `settings` mà bộ lập lịch của Node dùng (`job.last.<tên>`), nên khi cả hai cùng
//! chạy trên một CSDL thì bên tới trước giành ngày đó. Bản thân mỗi tác vụ cũng tự chống nhắc trùng ở mức bản ghi.

use platform_core::PgPool;

use crate::recruit::exec;
use crate::tables_svc::P;

/// Giành lượt chạy của `name` trong ngày `today`: chỉ lần đầu trả `true`.
pub(crate) async fn claim(db: &PgPool, name: &str, today: &str, now: &str) -> bool {
    let value = serde_json::Value::String(today.to_string()).to_string();
    exec(
        db,
        "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE settings.value IS NOT excluded.value",
        &[P::S(format!("job.last.{name}")), P::S(value), P::S(now.to_string())],
    )
    .await
    .is_ok_and(|n| n == 1)
}

/// Chạy `job` mỗi ngày một lần kể từ giờ `at` ("HH:MM"); quét mỗi phút.
pub(crate) fn daily<F, Fut>(db: PgPool, name: &'static str, at: &'static str, job: F)
where
    F: Fn() -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = ()> + Send + 'static,
{
    tokio::spawn(async move {
        let mut every = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            every.tick().await;
            let now = crate::meetings::now_str();
            let (Some(today), Some(hhmm)) = (now.get(..10), now.get(11..16)) else { continue };
            if hhmm >= at && claim(&db, name, today, &now).await {
                tracing::info!("tác vụ hằng ngày '{name}' chạy");
                job().await;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn moi_ngay_chi_gianh_duoc_mot_lan() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        assert!(claim(&db, "x", "2026-12-28", "t").await);
        assert!(!claim(&db, "x", "2026-12-28", "t").await);
        assert!(claim(&db, "x", "2026-12-29", "t").await);
    }
}
