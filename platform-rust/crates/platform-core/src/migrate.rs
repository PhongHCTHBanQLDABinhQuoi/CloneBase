//! migrate — chạy migration SQL đã nhúng sẵn vào binary.
//!
//! `sqlx::migrate!()` nhúng mọi file trong `crates/platform-core/migrations/` lúc biên dịch
//! (đường mặc định = `$CARGO_MANIFEST_DIR/migrations`). Không cần tệp SQL lúc chạy, không
//! cần sqlx-cli. Chạy lúc khởi động server; sqlx tự tạo bảng `_sqlx_migrations` để theo dõi.

use sqlx::PgPool;

/// Áp mọi migration chưa chạy. An toàn khi gọi lại (sqlx bỏ qua migration đã áp).
pub async fn run(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!().run(pool).await
}
