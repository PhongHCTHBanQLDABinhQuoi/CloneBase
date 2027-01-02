//! migrate — chạy migration SQL đã nhúng sẵn vào binary, CHỊU LỖI cột/bảng trùng.
//! (0705_wf_archive_reason.sql — lý do lưu trữ nhiệm vụ)
//! (0706_wf_assign_sla.sql — hạn phân công, tách khỏi hạn làm xong)
//!
//! `sqlx::migrate!()` nhúng mọi file trong `crates/platform-core/migrations/` lúc biên dịch
//! (đường mặc định = `$CARGO_MANIFEST_DIR/migrations`). Không cần tệp SQL lúc chạy, không
//! cần sqlx-cli.
//!
//! ⚠️ KHÁC bản gốc (`sqlx::migrate!().run()`): CloneBase dùng chung `data/app.db` với Node theo
//! kiểu strangler-fig. Node cũng `ALTER TABLE … ADD COLUMN` (có try/catch) trên các bảng dùng
//! chung — ví dụ `bk_bookings.fuel_start_pct`, `gl_periods.tree_locked`. Nếu Node khởi tạo cột
//! TRƯỚC khi migration tương ứng của Rust được ghi nhận, `sqlx::migrate!().run()` sẽ gặp
//! "duplicate column name" và SẬP lúc khởi động. Runner dưới đây tự quản bảng `_sqlx_migrations`
//! GIỐNG HỆT sqlx (cùng lược đồ + cùng thuật toán checksum lấy từ macro), nhưng khi áp một
//! migration CHƯA ghi nhận mà gặp lỗi lành tính ("duplicate column name" / "already exists") thì
//! áp lại theo từng câu lệnh và bỏ qua đúng các lỗi đó. Mọi lỗi khác vẫn nổi lên; checksum lệch
//! vẫn bị từ chối (`VersionMismatch`) — an toàn y như sqlx.
//!
//! Lưu ý: thêm file .sql mới vào `migrations/` đôi khi KHÔNG làm cargo biên dịch lại crate này
//! (macro nhúng lúc build) → chạm file này để buộc tái biên dịch, nhúng lại trọn thư mục.
//! Lần nhúng gần nhất: 0033_holidays.sql (WAVE 8.1 — vá cột holidays.part/kind).
//! Sau đó: 0034_news_full.sql (WAVE 8.2 — Bảng tin đủ tính năng).
//! Sau đó: 0035_node_core_parity.sql (WAVE 8.6 — bù 15 bảng lõi + 9 cột + 28 chỉ mục mà CSDL do Rust
//! dựng trước còn thiếu so với lược đồ Node: settings/audit_logs/notifications/files, login_history,
//! email_queue, rate_events, api_tokens, webhooks, handover_logs…).
//! Sau đó: 0036_assets_custom.sql (trường tùy biến của tài sản).
//! Gói quản trị – tự động hóa: 0081_password_history, 0082_automation_schedule, 0083_security_log, 0084_automation_hooks, 0085_guest_invites.
//! Sau đó: 0101_goi1_portal.sql (gói 1: tùy chọn cá nhân của Cổng, lối tắt cơ quan).
//! Sau đó: 0102_goi1_dashboard.sql (gói 1: lịch nhận tóm tắt bảng điều hành).
//! Sau đó: 0103_goi1_chat.sql (gói 1: tiện ích tin nhắn).
//! Sau đó: 0121_goi02_delegation.sql (gói 02: ủy quyền).
//! Sau đó: 0122_goi02_requests.sql (gói 02: đề xuất).
//! Sau đó: 0123_goi02_workflow.sql (gói 02: quy trình).
//! Sau đó: 0124_goi02_esign.sql (gói 02: ký số).
//! Sau đó: 0150_goi5_drive_sign.sql (gói 5: khóa trình ký cho tệp Tài liệu).
//! Sau đó: 0151_goi5_news_social.sql (gói 5: cảm xúc, trả lời, cây tri thức).
//! Sau đó: 0301_goi3_nhan_su.sql (gói 3: lộ trình học, khóa vòng tuyển dụng, duyệt quyết định, vi phạm, đổi email).
//! Sau đó: 0601_goi6_hop_dat_cho_viec.sql (gói 6: bảng riêng cho họp, đặt chỗ, công việc).
//! Sau đó: 0701_goi7_du_an_dat_dai.sql (gói 7: nhắc hạn giải phóng mặt bằng).
//! Sau đó: 0702_goi3_mail_files.sql (gói 3: tệp đính kèm cho hàng đợi thư).
//! Sau đó: 0703_goi3_recruit_approval.sql (gói 3: phê duyệt kết quả tuyển dụng).
//! Sau đó: 0704_goi9_payroll_sla.sql (gói 9: hạn xử lý cho người duyệt bảng lương).
//! Gói 2 (phê duyệt – quy trình): 0121, 0122, 0123, 0124.
//! Sau đó: 0801_tables_row_rules.sql (bảng dữ liệu: luật xem dòng theo giá trị trường).
//! Sau đó: 0802_news_kb_review.sql (kho tri thức: duyệt bài trước khi đăng).
//! Sau đó: 0901_role_hierarchy.sql (vai trò cha, phạm vi quản lý theo vai trò).
//! Sau đó: 0902_goal_kr_confidence.sql (mức tự tin riêng từng kết quả then chốt).
//! Sau đó: 0903_task_quality_score.sql (chấm điểm công việc theo thang điểm).
//! Sau đó: 0904_goal_kr_table_source.sql (KR lấy số từ Bảng dữ liệu)
//! Sau đó: 0905_news_rewards.sql (hai loại điểm + đổi điểm lấy quà)
//! Sau đó: 0906_timeoff_type_fields.sql (trường khai báo riêng từng loại nghỉ)
//! Sau đó: 0907_recruit_pool.sql (kho ứng viên tiềm năng)
//! Sau đó: 0908_timeoff_steps.sql (luồng duyệt nhiều bước theo loại nghỉ)
//! Sau đó: 0909_hrm_tax_policy.sql (chính sách thuế TNCN riêng từng nhân sự)
//! Sau đó: 0910_comment_anchor.sql (bình luận gắn từng đoạn, mạch trả lời, đã giải quyết)
//! Sau đó: 0911_req_branch.sql (luồng duyệt rẽ nhánh dạng cây cho Đề xuất / Quy trình)
//! Sau đó: 0912_goal_metrics.sql (bộ chỉ số, nhóm chỉ số và KR theo công thức cho Mục tiêu)
//! Sau đó: 0913_doc_blocks.sql (soạn thảo theo khối, nhắc @ và nhúng thẻ cho tài liệu)
//! Sau đó: 0914_sso.sql (đăng nhập một lần qua OpenID Connect: nhà cung cấp, liên kết định danh, bước chờ)
//! Sau đó: 0915_goal_links.sql (liên kết chéo nhiều–nhiều giữa các mục tiêu; tiến độ KHÔNG lan theo liên kết này)
//! Sau đó: 0916_tbl_view_shares.sql (chia sẻ chế độ xem chỉ đọc, thu hẹp quyền dữ liệu; không có liên kết ẩn danh)
//! Sau đó: 0917_noi_quy.sql (danh mục nội quy lao động riêng của cơ quan + sổ vi phạm nội quy)
//! Sau đó: 0918_att_devices.sql (may cham cong tu day len: khoa thiet bi bam SHA-256 + dai IP)
//! Sau đó: 0919_portal_notes.sql (Cong nhan vien: ghi chu ca nhan + tai lieu ghim)
//! Sau đó: 0920_payroll_print.sql (mau in phieu luong bang tep Word tu thiet ke)
//! Sau đó: 0921_news_welcome.sql (trang chao don thanh vien moi: loi chao cua dong nghiep)
//! Sau đó: 0922_news_channel_closed.sql (kenh tin tuc dong/luu tru: doc tiep duoc, khong dang bai moi)
//! Sau đó: 0923_chi_muc_do_tai.sql (chi muc cho truy van con o /api/tasks: 21.126 ms -> 19 ms)
//! Dải đã nhúng: 0001_node_core … 0033_holidays (0019 CHỪA TRỐNG VĨNH VIỄN — sqlx từ chối
//! migration có số thấp hơn mức đã áp). Chi tiết từng đợt gộp: xem lịch sử git của file này.

use crate::PgPool;
use sqlx::migrate::MigrateError;
use std::collections::HashMap;

/// Lỗi SQLite "lành tính" khi dùng chung DB với Node: cột/bảng/chỉ mục đã tồn tại.
/// Chỉ bỏ qua đúng các lỗi này khi áp một migration CHƯA được ghi nhận.
fn is_benign(e: &sqlx::Error) -> bool {
    let m = e.to_string().to_lowercase();
    m.contains("duplicate column name") || m.contains("already exists")
}

/// Bỏ chú thích `--` (ngoài chuỗi `'…'`) để dấu `;` trong chú thích không cắt đôi câu lệnh.
fn strip_comments(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len());
    for line in sql.lines() {
        let mut quoted = false;
        let mut end = line.len();
        let b = line.as_bytes();
        for i in 0..b.len() {
            if b[i] == b'\'' {
                quoted = !quoted;
            } else if !quoted && b[i..].starts_with(b"--") {
                end = i;
                break;
            }
        }
        out.push_str(&line[..end]);
        out.push('\n');
    }
    out
}

/// Áp một migration theo TỪNG câu lệnh (tách theo `;`), bỏ qua lỗi lành tính.
/// Chỉ gọi trên các migration thuần DDL (CREATE … IF NOT EXISTS / ALTER ADD COLUMN) — là đúng
/// nhóm file duy nhất có thể gây "duplicate column". Migrations có nhúng dữ liệu (INSERT) không
/// bao giờ rơi vào nhánh này vì chúng không chứa ALTER ADD COLUMN.
async fn apply_tolerant(pool: &PgPool, sql: &str) -> Result<(), MigrateError> {
    let sql = strip_comments(sql);
    for stmt in sql.split(';') {
        let s = stmt.trim();
        if s.is_empty() {
            continue;
        }
        // SQL động ⇒ phải bọc AssertSqlSafe (raw_sql chỉ nhận &'static str). An toàn: nguồn là
        // migration đã nhúng sẵn vào binary, không phải dữ liệu người dùng.
        match sqlx::raw_sql(sqlx::AssertSqlSafe(s.to_owned())).execute(pool).await {
            Ok(_) => {}
            Err(e) if is_benign(&e) => {
                tracing::debug!("migrate: bỏ qua lỗi lành tính khi dùng chung DB Node: {e}");
            }
            Err(e) => return Err(MigrateError::Execute(e)),
        }
    }
    Ok(())
}

/// Áp mọi migration chưa chạy. An toàn khi gọi lại (migration đã áp thì bỏ qua).
pub async fn run(pool: &PgPool) -> Result<(), MigrateError> {
    let migrator = sqlx::migrate!();

    // Bảng theo dõi — LƯỢC ĐỒ GIỐNG HỆT sqlx-sqlite để tương thích hai chiều.
    sqlx::raw_sql(
        "CREATE TABLE IF NOT EXISTS _sqlx_migrations (\
         version BIGINT PRIMARY KEY, \
         description TEXT NOT NULL, \
         installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, \
         success BOOLEAN NOT NULL, \
         checksum BLOB NOT NULL, \
         execution_time BIGINT NOT NULL)",
    )
    .execute(pool)
    .await
    .map_err(MigrateError::Execute)?;

    let applied: HashMap<i64, Vec<u8>> =
        sqlx::query_as::<_, (i64, Vec<u8>)>("SELECT version, checksum FROM _sqlx_migrations")
            .fetch_all(pool)
            .await
            .map_err(MigrateError::Execute)?
            .into_iter()
            .collect();

    for mig in migrator.iter() {
        if mig.migration_type.is_down_migration() {
            continue;
        }
        let version = mig.version;
        let checksum = mig.checksum.as_ref();

        if let Some(existing) = applied.get(&version) {
            // Đã áp: checksum phải khớp — bằng đúng cơ chế an toàn của sqlx.
            if existing.as_slice() != checksum {
                return Err(MigrateError::VersionMismatch(version));
            }
            continue;
        }

        // Chưa áp → chạy cả tệp như một lô; chỉ khi gặp lỗi lành tính mới áp lại từng câu lệnh.
        let sql = mig.sql.as_str();
        let started = std::time::Instant::now();
        match sqlx::raw_sql(sqlx::AssertSqlSafe(sql.to_owned())).execute(pool).await {
            Ok(_) => {}
            Err(e) if is_benign(&e) => apply_tolerant(pool, sql).await?,
            Err(e) => return Err(MigrateError::Execute(e)),
        }
        let elapsed = started.elapsed().as_nanos() as i64;

        sqlx::query(
            "INSERT INTO _sqlx_migrations \
             (version, description, success, checksum, execution_time) \
             VALUES (?, ?, 1, ?, ?)",
        )
        .bind(version)
        .bind(mig.description.as_ref())
        .bind(checksum)
        .bind(elapsed)
        .execute(pool)
        .await
        .map_err(MigrateError::Execute)?;

        tracing::info!("migrate: đã áp migration {version} ({})", mig.description);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn comments_with_semicolons_do_not_split_statements() {
        let s = super::strip_comments("-- a; b\nCREATE TABLE t(x TEXT DEFAULT '--;'); -- c; d\n");
        assert_eq!(s.trim(), "CREATE TABLE t(x TEXT DEFAULT '--;');");
    }
}
