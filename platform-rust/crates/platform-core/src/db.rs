//! Kết nối SQLite — giai đoạn chuyển tiếp dùng CHUNG tệp `app.db` với bản Node
//! (xem docs/01-BAN-GIAO-TU-NODE-DOT3.md §3.3 + docs/02-CHUYEN-SQLITE.md).
//!
//! Tên hàm giữ `*_pg`/alias `PgPool` tạm thời để ít phải sửa lan man; sẽ đổi tên ở bước dọn dẹp.

use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions};
use std::path::Path;
use std::time::Duration;

/// Mở pool kết nối tới SQLite. `url` chấp nhận `sqlite://<path>`, `sqlite:<path>` hoặc đường dẫn trần;
/// ta tách lấy **filename** (tránh rắc rối phân tích URL với đường dẫn Windows có dấu cách) và tự tạo
/// thư mục cha nếu thiếu. Bật **WAL** + `busy_timeout` + `foreign_keys` để Rust và Node cùng dùng một
/// tệp an toàn (SQLite chỉ cho một bên ghi mỗi lúc — giao dịch phải ngắn). Tự tạo tệp nếu chưa có.
pub async fn connect_pg(url: &str) -> Result<SqlitePool, sqlx::Error> {
    let path = url
        .strip_prefix("sqlite://")
        .or_else(|| url.strip_prefix("sqlite:"))
        .unwrap_or(url);
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            let _ = std::fs::create_dir_all(parent);
        }
    }
    let opts = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
        .busy_timeout(Duration::from_secs(5))
        .foreign_keys(true);
    SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(opts)
        .await
}

/// Kiểm tra DB còn sống (dùng cho /health).
pub async fn pg_ping(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT 1").execute(pool).await?;
    Ok(())
}
