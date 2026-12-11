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
/// Lần nhúng gần nhất: 0013_hrm.sql (Lane B hrm: 20 bảng hrm_*); trước đó 0012_goals.sql (Lane B: schema native 6 module porter — 0007_assets,
/// 0008_tables, 0009_delegation, 0010_meetings, 0011_booking, 0012_goals; 49 bảng ast_/tbl_/dl_/mt_/bk_/gl_).
/// + 0014_docs.sql (Lane port-docs, chạy song song: Văn bản – Văn thư NĐ30, 26 bảng doc_*,
/// giai đoạn chuyển tiếp đọc/ghi đúng bảng Node hiện có).
/// + 0023_dashboard.sql (WAVE 2, lane port-dashboard: Bảng điều hành, 2 bảng dash_* — module
/// còn lại chỉ ĐỌC bảng của module khác, kiểm sqlite_master trước khi truy vấn).
pub async fn run(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!().run(pool).await
}
