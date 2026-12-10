//! migrate — chạy migration SQL đã nhúng sẵn vào binary.
//!
//! `sqlx::migrate!()` nhúng mọi file trong `crates/platform-core/migrations/` lúc biên dịch
//! (đường mặc định = `$CARGO_MANIFEST_DIR/migrations`). Không cần tệp SQL lúc chạy, không
//! cần sqlx-cli. Chạy lúc khởi động server; sqlx tự tạo bảng `_sqlx_migrations` để theo dõi.

use crate::PgPool;

/// Áp mọi migration chưa chạy. An toàn khi gọi lại (sqlx bỏ qua migration đã áp).
///
/// Lưu ý: thêm file .sql mới vào `migrations/` đôi khi KHÔNG làm cargo biên dịch lại crate này
/// (macro nhúng lúc build) → chạm file này để buộc tái biên dịch, nhúng lại trọn thư mục.
/// Lần nhúng gần nhất: 0006_tasks_full.sql (Công việc đầy đủ: Node 002/003/004 — recurring,
/// milestones, fields, deps, labels, views, docs, templates; gộp vào bản Rust native).
pub async fn run(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!().run(pool).await
}
