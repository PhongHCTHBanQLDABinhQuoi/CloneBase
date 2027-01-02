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
//! Mẫu in .docx (`/templates*`, `/requests/{id}/docx`) **đã port native** sang Rust — xem `tpl.rs`,
//! dùng bộ dựng docx chung và kho tệp `UPLOAD_DIR`. Chỉ `?format=xlsx` còn chuyển tiếp Node.
//! Tác vụ nền (cộng dồn, nhắc duyệt), hook bàn giao, thẻ tổng quan/tìm kiếm vẫn do Node chạy trên cùng app.db.
//! Sự kiện `timeoff.approved` phát qua cầu `events` (cần INTERNAL_EVENT_SECRET).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
pub mod bal;
pub mod fund;
pub mod plan;
pub mod req;
pub mod tpl;
pub mod util;
#[cfg(test)]
mod tests;

use async_trait::async_trait;
use crate::auth::AuthUser;
use crate::proxy::proxy_handler;
use crate::AppState;
use axum::extract::{Path, Query, Request, State};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use std::collections::HashMap;
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::Value;
use sqlx::SqlitePool;

#[derive(Clone)]
pub struct TimeoffSvc(pub SqlitePool);
pub type Svc = Extension<TimeoffSvc>;

pub use fund::{Env, PERM_MANAGE, PERM_PERIOD, PERM_VIEW_ALL};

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

// ── Xuất Excel: ?format=xlsx chuyển Node (bộ ghi .xlsx), còn lại xử lý tại Rust ────────────────
type Q = Query<HashMap<String, String>>;
macro_rules! xlsx_via_node {
    ($name:ident, $local:path) => {
        async fn $name(State(st): State<AppState>, svc: Svc, u: AuthUser, q: Q, req: Request) -> Response {
            if q.get("format").map(String::as_str) == Some("xlsx") {
                return proxy_handler(State(st), req).await;
            }
            $local(svc, u, q).await.into_response()
        }
    };
}
xlsx_via_node!(list, req::list);
xlsx_via_node!(balance_all, bal::balance_all);
xlsx_via_node!(report, bal::report);
xlsx_via_node!(ledger_report, bal::ledger_report);

// ── Sự kiện liên module (phát SAU COMMIT, không chứa lý do nghỉ) ──────────────────────────────
async fn emit_approved(st: &AppState, db: &SqlitePool, id: i64, actor: i64) {
    let env = Env::load(db).await;
    let Ok(Some(x)) = env.get_req(id).await else { return };
    if x["status"] != "approved" {
        return;
    }
    st.events.emit("timeoff.approved", approved_payload(&x, &env.name_of(x["user_id"].as_i64()).await, actor));
}
fn approved_payload(x: &Value, user_name: &str, actor: i64) -> Value {
    let mut p = serde_json::json!({
        "type": "timeoff_request", "actor_id": actor,
        "title": format!("{user_name} – {}", x["type_name"].as_str().unwrap_or("")),
    });
    for k in ["id", "user_id", "department_id", "type_code", "kind", "unit", "from_date", "to_date", "from_part", "to_part", "from_time", "to_time", "days", "hours", "counts_as_working", "paid", "self_registered"] {
        p[k] = x[k].clone();
    }
    p
}
async fn create(State(st): State<AppState>, svc: Svc, u: AuthUser, h: HeaderMap, b: Json<Value>) -> Result<Json<Value>, Response> {
    let (db, actor) = (svc.0 .0.clone(), u.0.id);
    let v = req::create_value(svc, u, h, b).await?;
    if let Some(id) = v["id"].as_i64() {
        emit_approved(&st, &db, id, actor).await;
    }
    Ok(Json(v))
}
async fn bulk(State(st): State<AppState>, svc: Svc, u: AuthUser, h: HeaderMap, b: Json<Value>) -> Result<Json<Value>, Response> {
    let (db, actor) = (svc.0 .0.clone(), u.0.id);
    let v = req::bulk_value(svc, u, h, b).await?;
    for id in v["results"].as_array().into_iter().flatten().filter_map(|r| r["id"].as_i64()) {
        emit_approved(&st, &db, id, actor).await;
    }
    Ok(Json(v))
}
async fn approve(State(st): State<AppState>, svc: Svc, u: AuthUser, h: HeaderMap, Path(id): Path<i64>, b: Option<Json<Value>>) -> Response {
    let (db, actor) = (svc.0 .0.clone(), u.0.id);
    let r = req::approve(svc, u, h, Path(id), b).await;
    if r.is_ok() {
        emit_approved(&st, &db, id, actor).await;
    }
    r.into_response()
}

/// Duyệt nhiều đơn một lần. Từng đơn đi đúng đường duyệt lẻ (kiểm quyền, quỹ, nhật ký, thông báo);
/// đơn nào không duyệt được thì báo lý do, không chặn đơn khác.
async fn bulk_approve(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Response {
    if let Err(e) = crate::meetings::guard_csrf(&h) {
        return e.into_response();
    }
    let ids = bulk_ids(&b);
    if ids.is_empty() || ids.len() > BULK_APPROVE_MAX {
        return crate::meetings::into_resp(crate::meetings::bad(format!("Chọn từ 1 đến {BULK_APPROVE_MAX} đơn"))).into_response();
    }
    let note = b.get("note").cloned().unwrap_or(Value::Null);
    let r = bulk_run(&svc, &u, &h, ids, note).await;
    for id in &r.approved {
        emit_approved(&st, &svc.0, *id, u.id).await;
    }
    Json(serde_json::json!({"approved": r.approved, "failed": r.failed, "warnings": r.warnings})).into_response()
}
#[derive(Default)]
struct BulkResult {
    approved: Vec<i64>,
    failed: Vec<Value>,
    warnings: Vec<Value>,
}
/// Duyệt lần lượt qua đúng đường duyệt từng đơn, nên mọi kiểm quyền và trừ quỹ giữ nguyên;
/// đơn lỗi không kéo theo đơn khác.
async fn bulk_run(svc: &TimeoffSvc, u: &platform_core::User, h: &HeaderMap, ids: Vec<i64>, note: Value) -> BulkResult {
    let mut out = BulkResult::default();
    for id in ids {
        let body = Some(Json(serde_json::json!({ "note": note })));
        match req::approve(Extension(svc.clone()), AuthUser(u.clone()), h.clone(), Path(id), body).await {
            Ok(res) => {
                if let Some(w) = response_json(res.into_response()).await["warning"].as_str() {
                    out.warnings.push(serde_json::json!({"id": id, "warning": w}));
                }
                out.approved.push(id);
            }
            Err(e) => {
                let reason = response_json(e.into_response()).await["error"].as_str().unwrap_or("Không duyệt được").to_string();
                out.failed.push(serde_json::json!({"id": id, "error": reason}));
            }
        }
    }
    out
}
const BULK_APPROVE_MAX: usize = 50;
/// Mã đơn hợp lệ, bỏ trùng, giữ thứ tự người dùng chọn.
fn bulk_ids(b: &Value) -> Vec<i64> {
    let mut seen = std::collections::HashSet::new();
    b.get("ids").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).filter(|x| *x > 0 && seen.insert(*x)).collect()).unwrap_or_default()
}
async fn response_json(r: Response) -> Value {
    let bytes = axum::body::to_bytes(r.into_body(), 64 * 1024).await.unwrap_or_default();
    serde_json::from_slice(&bytes).unwrap_or(Value::Null)
}

// ── Routes ────────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/timeoff/types", get(bal::types_list).post(bal::type_create))
        .route("/api/timeoff/types/{tid}", put(bal::type_update).delete(bal::type_delete))
        .route("/api/timeoff/types/{tid}/fields", get(bal::fields_get).post(bal::field_create))
        .route("/api/timeoff/fields/{fid}", put(bal::field_update).delete(bal::field_delete))
        .route("/api/timeoff/types/{tid}/steps", get(bal::steps_get).post(bal::step_create))
        .route("/api/timeoff/steps/{sid}", put(bal::step_update).delete(bal::step_delete))
        .route("/api/timeoff/settings", get(bal::settings_get).put(bal::settings_put))
        .route("/api/timeoff/preview", get(req::preview))
        .route("/api/timeoff/requests", get(list).post(create))
        .route("/api/timeoff/requests/bulk", post(bulk))
        .route("/api/timeoff/requests/bulk-approve", post(bulk_approve))
        .route("/api/timeoff/requests/counts", get(req::counts))
        .route("/api/timeoff/requests/{id}", get(req::detail).put(req::update))
        .route("/api/timeoff/requests/{id}/approve", post(approve))
        .route("/api/timeoff/requests/{id}/reject", post(req::reject))
        .route("/api/timeoff/requests/{id}/cancel", post(req::cancel))
        .route("/api/timeoff/requests/{id}/docx", get(tpl::request_docx))
        .route("/api/timeoff/calendar", get(bal::calendar))
        .route("/api/timeoff/today", get(bal::today))
        .route("/api/timeoff/balances", get(bal::balance_get))
        .route("/api/timeoff/balances/all", get(balance_all))
        .route("/api/timeoff/balances/import", post(bal::balance_import))
        .route("/api/timeoff/balances/carry-over", post(bal::carry_over))
        .route("/api/timeoff/balances/accrue", post(bal::accrue))
        .route("/api/timeoff/balances/{uid}", put(bal::balance_put))
        .route("/api/timeoff/report", get(report))
        .route("/api/timeoff/summary", get(bal::summary))
        .route("/api/timeoff/ledger", get(bal::ledger))
        .route("/api/timeoff/ledger/report", get(ledger_report))
        .route("/api/timeoff/comp", get(bal::comp_get).post(bal::comp_add))
        .route("/api/timeoff/comp/{gid}/revoke", post(bal::comp_revoke))
        .route("/api/timeoff/overview", get(bal::overview))
        // Mẫu in .docx — port native (engine docx dùng chung + kho tệp UPLOAD_DIR). Route tĩnh TRƯỚC {tid}.
        .route("/api/timeoff/templates", get(tpl::templates_list).post(tpl::template_create))
        .route("/api/timeoff/templates/sample", get(tpl::template_sample))
        .route("/api/timeoff/templates/variables", get(tpl::template_variables))
        .route("/api/timeoff/templates/{tid}", put(tpl::template_update).delete(tpl::template_delete))
}
pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    routes().layer(Extension(TimeoffSvc(db)))
}

/// Tên đơn nếu người dùng được xem chính đơn đó — cho nhật ký ủy quyền.
pub(crate) async fn title_if_visible(db: &SqlitePool, user: &User, id: i64) -> Option<String> {
    let env = fund::Env::load(db).await;
    let r = util::one(db, "SELECT * FROM to_requests WHERE id = ? AND deleted_at IS NULL", &[util::B::I(id)]).await.ok()??;
    if !env.can_view(user, &r).await {
        return None;
    }
    Some(format!("{} {} – {}", util::s_of(&r, "type_name"), util::s_of(&r, "from_date"), util::s_of(&r, "to_date")))
}
