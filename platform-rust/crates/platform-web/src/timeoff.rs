//! timeoff — module NGHỈ PHÉP – CÔNG TÁC (thay Base Timeoff). Port backend từ `server/modules/timeoff/`
//! (`service.js` + `routes.js` + `ext-routes.js`), migration `0017_timeoff.sql` (9 bảng `to_*`).
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node. Kiểm quyền 2 lớp: (1) per-request — `timeoff.manage` /
//! `timeoff.view_all` / `timeoff.period_override`; (2) per-object — chỉ người nộp, người tạo hộ, người duyệt,
//! người nhận bàn giao, trưởng phòng quản lý, người được ủy quyền (dl_delegations) mới xem/duyệt một đơn;
//! admin KHÔNG mặc nhiên vượt thực thể `timeoff_request` (xem [`TimeoffEntity`]).
//!
//! Đã port: loại nghỉ (CRUD), cấu hình, xem trước/tạo/tạo hộ/hàng loạt/sửa/duyệt/từ chối/hủy đơn, danh sách (+CSV),
//! đếm, chi tiết, lịch vắng mặt, hôm nay, quỹ phép năm (xem, tất cả, ấn định, nhập từ Excel, kết chuyển, cộng dồn),
//! nghỉ bù (quỹ, cộng tay, thu hồi; `Env::upsert_comp_grant`/`revoke_comp_grant` cho module Chấm công), nhật ký biến
//! động (+báo cáo CSV), báo cáo tháng/năm (+CSV), tổng hợp (`leave_summary` cho KPI), lịch tổng quan nhân sự.
//! CHƯA port (nợ): mẫu in đơn .docx (POST/PUT/DELETE /templates, /templates/sample, /requests/{id}/docx → 501),
//! xlsx thật (`format=xlsx` trả CSV), đính kèm tệp (`files.attach`, cần hạ tầng tệp lane Nền), tác vụ nền
//! (cộng dồn 00:15, nhắc duyệt 08:05 — cần scheduler lane Nền; có thể gọi tay `POST /balances/accrue`),
//! sự kiện `timeoff.approved`, hook bàn giao (`handover`), thẻ tổng quan/summary/search của Node.
//! Chưa thêm vào PORTED_MODULES khi còn thiếu (lỗi 405/nuốt tuyến).

pub mod bal;
pub mod fund;
pub mod plan;
pub mod req;
pub mod util;
#[cfg(test)]
mod tests;

use async_trait::async_trait;
use axum::routing::{get, post, put};
use axum::{Extension, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::Value;
use sqlx::SqlitePool;

#[derive(Clone)]
pub struct TimeoffSvc(pub SqlitePool);
pub type Svc = Extension<TimeoffSvc>;

pub use fund::{DayPlan, Env, PERM_MANAGE, PERM_PERIOD, PERM_VIEW_ALL};

// ── Entity per-object ─────────────────────────────────────────────────────────────────────────
pub struct TimeoffEntity {
    db: SqlitePool,
}
impl TimeoffEntity {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }
}
#[async_trait]
impl EntityAccess for TimeoffEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        let env = Env::load(&self.db).await;
        match env.get_req(id).await {
            Ok(Some(r)) => env.can_view(user, &r).await,
            _ => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        use util::i_of;
        let env = Env::load(&self.db).await;
        match env.get_req(id).await {
            Ok(Some(r)) => {
                i_of(&r, "user_id") == Some(user.id) || i_of(&r, "created_by") == Some(user.id) || i_of(&r, "approver_id") == Some(user.id) || env.can_manage(user) || env.is_delegate_for(user, &r).await
            }
            _ => false,
        }
    }
}

// ── Gieo dữ liệu ──────────────────────────────────────────────────────────────────────────────
const NOTE_PN: &str = "Mâu thuẫn quy định: Nội quy cơ quan (QĐ 14/QĐ-BQLDA-HCTH, Điều 5 khoản 1) yêu cầu nộp đơn trước ít nhất 03 ngày làm việc; Hướng dẫn chấm điểm (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 khoản 1.a(ii)) ghi phê duyệt trước ít nhất 01 ngày làm việc. Hệ thống đang áp dụng 03 ngày (mức chặt hơn). Phòng HCTH điều chỉnh “Số ngày làm việc phải nộp trước” khi Ban Giám đốc thống nhất.";

/// (code, name, kind, paid, fund_mode, allow_hourly, counts_as_working, require_attachment, advance_days, approver_rule, allow_urgent, max_days, color, description, note)
type SeedType = (&'static str, &'static str, &'static str, i64, &'static str, i64, i64, i64, i64, &'static str, i64, Option<f64>, &'static str, &'static str, Option<&'static str>);
const SEED_TYPES: [SeedType; 8] = [
    ("PN", "Nghỉ phép năm", "leave", 1, "pool", 1, 0, 0, 3, "duration", 1, None, "green", "Trừ vào quỹ phép năm (BLLĐ 2019 Điều 113–114). Không tính là ngày làm việc thực tế (QĐ 09, Quy chế Điều 9 khoản 2.a).", Some(NOTE_PN)),
    ("VR", "Nghỉ việc riêng hưởng lương", "leave", 1, "none", 0, 0, 1, 1, "duration", 1, Some(3.0), "cyan", "BLLĐ 2019 Điều 115 khoản 1: kết hôn 03 ngày; con đẻ, con nuôi kết hôn 01 ngày; cha, mẹ (đẻ, nuôi) của mình hoặc của vợ/chồng chết, vợ/chồng chết, con chết 03 ngày. Nộp đơn kèm giấy tờ liên quan (Nội quy Điều 5 khoản 3).", Some("Không tính là ngày làm việc thực tế (Quy chế QĐ 09, Điều 9 khoản 2.a).")),
    ("KL", "Nghỉ không hưởng lương", "leave", 0, "none", 0, 0, 0, 1, "director", 0, None, "gray", "Chỉ xem xét trong trường hợp đặc biệt; đơn nêu rõ lý do và được Giám đốc phê duyệt bằng văn bản (Nội quy cơ quan, Điều 5 khoản 4).", None),
    ("OM", "Nghỉ ốm đau (hưởng chế độ BHXH)", "leave", 0, "none", 0, 0, 1, 0, "duration", 1, None, "orange", "Thông báo lãnh đạo trực tiếp và Phòng HCTH ngay trong ngày đầu nghỉ; nộp giấy tờ của cơ sở y tế khi trở lại làm việc (Nội quy Điều 5 khoản 2). Không tính là ngày làm việc thực tế (Điều 9 khoản 2.d).", None),
    ("TS", "Nghỉ thai sản", "leave", 0, "none", 0, 0, 1, 0, "duration", 1, None, "violet", "Hưởng chế độ thai sản theo Luật BHXH. Không tính là ngày làm việc thực tế (Quy chế QĐ 09, Điều 9 khoản 2.c).", None),
    ("HT", "Đi học tập trung (không được phân công)", "leave", 1, "none", 0, 0, 1, 3, "director", 0, None, "gray", "Tham gia chương trình học hệ tập trung, không được cấp có thẩm quyền phân công, đã bàn giao nhiệm vụ: KHÔNG tính ngày làm việc thực tế (Điều 9 khoản 2.b). Được cử đi học theo phân công → dùng loại “Đi họp, công tác”.", None),
    ("CT", "Đi họp, công tác bên ngoài cơ quan", "business", 1, "none", 0, 1, 0, 0, "dept_head", 1, None, "blue", "Thực hiện nhiệm vụ ngoài trụ sở theo Lịch công tác tuần, văn bản phân công hoặc chỉ đạo; đăng ký và được Phụ trách phòng phê duyệt thì không bị trừ điểm (QĐ 09, Điều 4 khoản 1.a(iv)); thông báo Phòng HCTH theo dõi (Nội quy Điều 4 khoản 3). TÍNH là ngày làm việc thực tế.", None),
    ("NB", "Nghỉ bù", "leave", 1, "comp", 1, 0, 0, 1, "duration", 1, None, "orange", "Nghỉ bù thời gian làm thêm giờ / làm việc ngày nghỉ theo chỉ đạo; trừ quỹ nghỉ bù (cộng từ giờ làm thêm đã duyệt chọn hình thức nghỉ bù, module Chấm công).", Some("Quy chế QĐ 09 Điều 9 chưa nêu rõ nghỉ bù; mặc định KHÔNG tính ngày làm việc thực tế — Phòng HCTH xác nhận và điều chỉnh nếu cần.")),
];

/// Gieo 8 loại nghỉ mặc định + cấu hình gốc (idempotent — không ghi đè loại/cấu hình đã có).
pub async fn seed_types(db: &SqlitePool) -> Result<(), sqlx::Error> {
    let t = crate::meetings::now_str();
    for (i, s) in SEED_TYPES.iter().enumerate() {
        sqlx::query("INSERT OR IGNORE INTO to_types (code, name, description, note, kind, paid, deduct_annual, counts_as_working, require_attachment, advance_days, approver_rule, allow_urgent, max_days, color, active, sort_order, allow_hourly, fund_mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)")
            .bind(s.0).bind(s.1).bind(s.13).bind(s.14).bind(s.2).bind(s.3).bind(if s.4 == "pool" { 1i64 } else { 0 }).bind(s.6).bind(s.7).bind(s.8).bind(s.9).bind(s.10).bind(s.11).bind(s.12)
            .bind(i as i64).bind(s.5).bind(s.4).bind(&t).bind(&t)
            .execute(db).await?;
    }
    for (k, v) in [("annual_base", "12"), ("seniority_step_years", "5"), ("urgent_late_days", "3")] {
        sqlx::query("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)").bind(format!("timeoff.{k}")).bind(v).bind(&t).execute(db).await?;
    }
    Ok(())
}

/// Gieo quyền + vai trò mặc định (director: view_all; hr: manage/view_all/period). Idempotent.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    for (code, name) in [
        (PERM_MANAGE, "Quản lý nghỉ phép: loại nghỉ, quỹ phép toàn cơ quan, hủy đơn sai sót (Phòng HCTH)"),
        (PERM_VIEW_ALL, "Xem toàn bộ đơn nghỉ phép – công tác và báo cáo toàn cơ quan"),
        (PERM_PERIOD, "Tạo, sửa, duyệt, hủy đơn thuộc tháng đã chốt bảng công (mở khóa kỳ chốt công)"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'timeoff', ?)").bind(code).bind(name).execute(db).await?;
    }
    for (role, perms) in [("director", vec![PERM_VIEW_ALL]), ("hr", vec![PERM_MANAGE, PERM_VIEW_ALL, PERM_PERIOD])] {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

/// Hàm liên module cho KPI: tổng hợp nghỉ/vắng đã duyệt trong [from, to].
pub async fn leave_summary(db: &SqlitePool, user_id: i64, from: &str, to: &str) -> Result<Value, (axum::http::StatusCode, String)> {
    bal::leave_summary(&Env::load(db).await, user_id, from, to).await
}
/// Quỹ phép năm của một người (cho module Hồ sơ nhân sự).
pub async fn balance_of(db: &SqlitePool, user_id: i64, year: i64) -> Value {
    Env::load(db).await.balance(user_id, year, 0, false).await
}

// ── Routes ────────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/timeoff/types", get(bal::types_list).post(bal::type_create))
        .route("/api/timeoff/types/{tid}", put(bal::type_update).delete(bal::type_delete))
        .route("/api/timeoff/settings", get(bal::settings_get).put(bal::settings_put))
        .route("/api/timeoff/preview", get(req::preview))
        .route("/api/timeoff/requests", get(req::list).post(req::create))
        .route("/api/timeoff/requests/bulk", post(req::bulk))
        .route("/api/timeoff/requests/counts", get(req::counts))
        .route("/api/timeoff/requests/{id}", get(req::detail).put(req::update))
        .route("/api/timeoff/requests/{id}/approve", post(req::approve))
        .route("/api/timeoff/requests/{id}/reject", post(req::reject))
        .route("/api/timeoff/requests/{id}/cancel", post(req::cancel))
        .route("/api/timeoff/requests/{id}/docx", get(bal::not_ported))
        .route("/api/timeoff/calendar", get(bal::calendar))
        .route("/api/timeoff/today", get(bal::today))
        .route("/api/timeoff/balances", get(bal::balance_get))
        .route("/api/timeoff/balances/all", get(bal::balance_all))
        .route("/api/timeoff/balances/import", post(bal::balance_import))
        .route("/api/timeoff/balances/carry-over", post(bal::carry_over))
        .route("/api/timeoff/balances/accrue", post(bal::accrue))
        .route("/api/timeoff/balances/{uid}", put(bal::balance_put))
        .route("/api/timeoff/report", get(bal::report))
        .route("/api/timeoff/summary", get(bal::summary))
        .route("/api/timeoff/ledger", get(bal::ledger))
        .route("/api/timeoff/ledger/report", get(bal::ledger_report))
        .route("/api/timeoff/comp", get(bal::comp_get).post(bal::comp_add))
        .route("/api/timeoff/comp/{gid}/revoke", post(bal::comp_revoke))
        .route("/api/timeoff/overview", get(bal::overview))
        .route("/api/timeoff/templates", get(bal::templates_list).post(bal::not_ported))
        .route("/api/timeoff/templates/variables", get(bal::not_ported))
        .route("/api/timeoff/templates/sample", get(bal::not_ported))
        .route("/api/timeoff/templates/{tid}", put(bal::not_ported).delete(bal::not_ported))
}
pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    routes().layer(Extension(TimeoffSvc(db)))
}
