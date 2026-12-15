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
/// Lần nhúng gần nhất: 0020_automation.sql (module/automation)
/// 0008_tables, 0009_delegation, 0010_meetings, 0011_booking, 0012_goals; 49 bảng ast_/tbl_/dl_/mt_/bk_/gl_).
/// + 0014_docs.sql (Lane port-docs, chạy song song: Văn bản – Văn thư NĐ30, 26 bảng doc_*,
/// giai đoạn chuyển tiếp đọc/ghi đúng bảng Node hiện có).
/// + GỘP ĐỢT 2 (Nền 11/12): 0015_drive, 0016_chat, 0017_timeoff, 0018_attendance, 0020_automation,
/// 0021_workflow, 0022_kpi, 0023_dashboard, 0024_portal, 0025_onboarding, 0026_training.
/// + 0027_esign.sql (Lane B esign: Ký điện tử nội bộ, 7 bảng esign_*; 0019 CHỪA TRỐNG VĨNH VIỄN,
/// không dùng lại — sqlx từ chối migration có số thấp hơn mức đã áp).
/// + 0028_recruit.sql (Lane B recruit: Tuyển dụng, 16 bảng rc_*).
/// + 0029_citizen.sql (Lane B citizen WAVE 7: Tiếp công dân – Đơn thư, 8 bảng ct_*, PII).
/// + 0030_gpmb.sql (WAVE 7 gpmb: Bồi thường – GPMB, 4 bảng gpmb_*; PII — chỉ lược đồ, không dữ liệu).
/// + 0031_ipm.sql (Lane B ipm: Dự án đầu tư, 14 bảng ipm_*; 0029/0030 dành cho citizen/gpmb).
/// + 0032_payroll.sql (Lane B payroll WAVE 7: Lương, 11 bảng pr_*; PII nặng; 0029-0031 do citizen/gpmb/ipm giữ chỗ).
pub async fn run(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!().run(pool).await
}
