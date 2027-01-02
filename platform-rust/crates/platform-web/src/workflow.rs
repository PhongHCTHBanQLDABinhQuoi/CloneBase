//! workflow — Module QUY TRÌNH (tương đương Base Workflow). Port từ `server/modules/workflow/`.
//!
//! Tệp này: hạ tầng chung (giao dịch, extractor, định tuyến, quyền per-request, thực thể per-object).
//! `workflow/engine.rs` nghiệp vụ · `tpl.rs` mẫu quy trình · `jobs.rs` phiếu · `extras.rs` mở rộng ·
//! `fields.rs` biểu mẫu · `kit.rs` công thức/HTML/bảng/điều kiện · `cron.rs` tác vụ nền.
//!
//! Kiểm quyền 2 lớp: (1) per-request `workflow.templates.manage` / `workflow.view_all`;
//! (2) per-object `can_manage`/`can_view`/`can_handle` (engine) — kiểm trên TỪNG phiếu.
//!
//! Mẫu in .docx đã port native (engine `crate::requests::docx`): in phiếu, tải mẫu gợi ý.
//! VẪN PROXY SANG NODE: thêm mẫu in (`POST .../print-templates` — cần kiểm/đọc tệp .docx tải lên ở Node).
//! KHÔNG port: email theo mẫu quy trình (gửi ra ngoài).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
#[macro_use]
mod db_macros {
    /// Danh sách tham số SQL.
    macro_rules! p {
        ($($x:expr),* $(,)?) => { [$(::serde_json::json!($x)),*] };
    }
}

mod bien; // dòng 482: biến đầu ra bước trước dùng trong văn bản của bước sau
mod cron;
pub(crate) mod engine;
mod extras;
mod fields;
mod jobs;
mod kit;
mod mail;
mod tpl;

use crate::timeoff::util::Cal;
use crate::AppState;
pub(crate) use crate::meetings::{add_days, today_str, Out};
use crate::meetings::now_str;
use axum::extract::{DefaultBodyLimit, FromRequestParts};
use axum::http::request::Parts;
pub(crate) use axum::http::StatusCode;
pub(crate) use axum::response::{IntoResponse, Response};
pub(crate) use axum::Json;
use axum::routing::{delete, get, post, put};
use axum::Router;
use platform_core::entity::EntityAccess;
pub(crate) use platform_core::User;
pub(crate) use serde_json::{json, Map, Value};
use sqlx::sqlite::SqliteArguments;
use sqlx::{Row, Sqlite, SqlitePool, Transaction};
pub(crate) use std::collections::{HashMap, HashSet};

pub const PERM_TEMPLATES: &str = "workflow.templates.manage";
pub const PERM_VIEW_ALL: &str = "workflow.view_all";
pub(crate) const DEFAULT_COUNTER_PATTERN: &str = "{counter}/{day}-{month}-{year}";
pub(crate) const OTHER_REASON: &str = "Khác";

pub(crate) fn job_statuses() -> Value {
    json!({ "active": "Đang xử lý", "done": "Hoàn thành", "failed": "Thất bại", "cancelled": "Đã hủy" })
}
pub(crate) fn assignee_types() -> Value {
    json!({ "creator": "Người tạo phiếu", "direct_manager": "Quản lý trực tiếp của người tạo phiếu", "dept_head": "Trưởng phòng của người tạo phiếu",
        "dept_leader": "Lãnh đạo Ban phụ trách phòng người tạo", "director": "Giám đốc", "user": "Người cụ thể", "role": "Người có vai trò", "department": "Trưởng phòng của phòng chỉ định" })
}
pub(crate) fn visit_results() -> Value {
    json!({ "forward": "Chuyển bước", "back": "Trả về", "complete": "Hoàn thành", "cancel": "Hủy phiếu", "reassign": "Giao lại", "fail": "Thất bại", "auto": "Tự chuyển bước" })
}
pub(crate) fn assign_kinds() -> Value {
    json!({ "default": "Theo người phụ trách mặc định của bước", "owner_decides": "Người phụ trách bước nhận phiếu rồi phân công",
        "random": "Ngẫu nhiên trong nhóm người được chọn", "least_busy": "Người đang có ít phiếu nhất trong nhóm" })
}
pub(crate) fn prev_edit() -> Value {
    json!({ "locked": "Khóa hoàn toàn (không ai sửa)", "manager": "Chỉ quản lý quy trình được sửa", "open": "Người đang xử lý và quản lý quy trình được sửa" })
}
pub(crate) fn back_modes() -> Value {
    json!({ "any": "Về bất kỳ bước trước", "previous": "Chỉ về bước liền trước (quản lý được về bất kỳ bước)", "manager": "Chỉ quản lý quy trình được kéo ngược", "disabled": "Không cho kéo ngược" })
}
pub(crate) fn counter_resets() -> Value {
    json!({ "none": "Đánh số liên tục", "year": "Đặt lại mỗi năm", "month": "Đặt lại mỗi tháng", "day": "Đặt lại mỗi ngày" })
}

// ── Lỗi HTTP + tiện ích giá trị ──────────────────────────────────────────────
pub(crate) type R<T> = Result<T, Response>;
pub(crate) fn err(code: StatusCode, msg: impl Into<String>) -> Response {
    (code, Json(json!({ "error": msg.into() }))).into_response()
}
pub(crate) fn bad(m: impl Into<String>) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
pub(crate) fn deny(m: impl Into<String>) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
pub(crate) fn nf(m: impl Into<String>) -> Response {
    err(StatusCode::NOT_FOUND, m)
}
fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("workflow: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
/// Số nguyên từ JSON (chấp nhận chuỗi số như `validate` của Node).
pub(crate) fn int(v: &Value) -> Option<i64> {
    match v {
        Value::Number(x) => x.as_i64().or_else(|| x.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}
pub(crate) fn n(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(int)
}
pub(crate) fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
/// Chuỗi đã cắt khoảng trắng + giới hạn độ dài; rỗng → None.
pub(crate) fn text(v: &Value, k: &str, max: usize) -> Option<String> {
    let t: String = v.get(k).and_then(Value::as_str)?.trim().chars().take(max).collect();
    (!t.is_empty()).then_some(t)
}
pub(crate) fn ids_of(v: &Value) -> Vec<i64> {
    let mut out = vec![];
    for id in v.as_array().into_iter().flatten().filter_map(int) {
        if id > 0 && !out.contains(&id) {
            out.push(id);
        }
    }
    out
}
pub(crate) fn marks(len: usize) -> String {
    if len == 0 {
        "NULL".into()
    } else {
        vec!["?"; len].join(",")
    }
}
pub(crate) fn vals(ids: &[i64]) -> Vec<Value> {
    ids.iter().map(|i| json!(i)).collect()
}

// ── Giao dịch CSDL ───────────────────────────────────────────────────────────
type Q<'q> = sqlx::query::Query<'q, Sqlite, SqliteArguments>;
fn bind_one<'q>(q: Q<'q>, v: &Value) -> Q<'q> {
    match v {
        Value::Null => q.bind(None::<String>),
        Value::Bool(b) => q.bind(*b as i64),
        Value::Number(x) if x.is_i64() => q.bind(x.as_i64()),
        Value::Number(x) => q.bind(x.as_f64()),
        Value::String(s) => q.bind(s.clone()),
        other => q.bind(other.to_string()),
    }
}
fn query<'q>(sql: &str, binds: &[Value]) -> Q<'q> {
    let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
    for v in binds {
        q = bind_one(q, v);
    }
    q
}

/// Một giao dịch của một yêu cầu: truy vấn, người ủy quyền cho người đang thao tác, lịch làm việc,
/// sự kiện chờ phát. Không `commit` ⇒ tự hoàn tác.
pub(crate) struct Db {
    tx: Transaction<'static, Sqlite>,
    pub principals: Vec<i64>,
    /// Người ủy quyền chỉ giao một số quy trình → danh sách mẫu được xử lý thay (vắng mặt = mọi quy trình).
    pub tpl_limits: HashMap<i64, Vec<i64>>,
    pub cal: Cal,
    pub events: Vec<(String, Value)>,
}
impl Db {
    pub async fn rows(&mut self, sql: &str, binds: &[Value]) -> R<Vec<Value>> {
        let rows = query(sql, binds).fetch_all(&mut *self.tx).await.map_err(db_err)?;
        Ok(rows.iter().map(crate::goals::row_json).collect())
    }
    pub async fn row(&mut self, sql: &str, binds: &[Value]) -> R<Option<Value>> {
        Ok(self.rows(sql, binds).await?.into_iter().next())
    }
    /// Cột đầu tiên của mọi dòng.
    pub async fn ids(&mut self, sql: &str, binds: &[Value]) -> R<Vec<i64>> {
        let rows = query(sql, binds).fetch_all(&mut *self.tx).await.map_err(db_err)?;
        Ok(rows.iter().filter_map(|r| r.try_get::<i64, _>(0).ok()).collect())
    }
    pub async fn int(&mut self, sql: &str, binds: &[Value]) -> R<i64> {
        Ok(self.ids(sql, binds).await?.first().copied().unwrap_or(0))
    }
    /// Trả `last_insert_rowid`.
    pub async fn exec(&mut self, sql: &str, binds: &[Value]) -> R<i64> {
        Ok(query(sql, binds).execute(&mut *self.tx).await.map_err(db_err)?.last_insert_rowid())
    }
    /// Trả số dòng bị tác động.
    pub async fn run(&mut self, sql: &str, binds: &[Value]) -> R<u64> {
        Ok(query(sql, binds).execute(&mut *self.tx).await.map_err(db_err)?.rows_affected())
    }
    pub async fn audit(&mut self, u: &User, action: &str, entity: &str, id: i64, summary: &str) -> R<()> {
        self.exec("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)", &p![u.id, action, entity, id, summary, now_str()]).await?;
        Ok(())
    }
}

/// Tiêu đề phiếu nếu người dùng được xem chính phiếu đó — cho nhật ký ủy quyền.
pub(crate) async fn title_if_visible(pool: &SqlitePool, u: &User, id: i64) -> Option<String> {
    let mut db = open(pool, u.id, false).await.ok()?;
    let j = db.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &p![id]).await.ok()??;
    if !engine::can_view(&mut db, u, &j).await.ok()? {
        return None;
    }
    Some(format!("{} {}", s(&j, "code"), s(&j, "title")).trim().to_string())
}

/// Người này có tự tạo được phiếu theo quy trình `tpl_id` không (per-object `engine::can_create`).
/// Dùng khi LƯU luật tự động: không cho lưu luật tạo phiếu ở quy trình mình không được tạo.
pub(crate) async fn can_create_job_for_automation(pool: &SqlitePool, u: &User, tpl_id: i64) -> bool {
    let Ok(mut db) = open(pool, u.id, false).await else { return false };
    let Ok(Some(t)) = db.tpl(tpl_id).await else { return false };
    engine::can_create(&mut db, u, &t).await.unwrap_or(false)
}

/// Tham số tạo phiếu cho động cơ luật tự động.
pub(crate) struct AutoJob<'a> {
    pub template_id: i64,
    pub title: &'a str,
    pub description: Option<&'a str>,
    pub urgent: bool,
    pub assignee_id: Option<i64>,
    pub followers: Vec<i64>,
    /// Dữ liệu biểu mẫu đã thay biến (khóa = mã trường của quy trình).
    pub data: &'a Value,
    /// Tên luật, để ghi nhật ký.
    pub rule: &'a str,
}
/// Tạo phiếu quy trình theo yêu cầu của động cơ luật tự động (`automation`), dưới danh nghĩa
/// NGƯỜI LƯU LUẬT. Đi ĐÚNG đường của tuyến người dùng (`jobs::create`): kiểm per-object
/// `engine::can_create` → kiểm trường bảo mật → `engine::prepare_data` → `engine::create`.
/// Trả (id, mã phiếu).
///
/// Giao dịch riêng (automation không chạy trong giao dịch của `Wf`), nên KHÔNG kiểm CSRF ở đây:
/// tuyến `/api/automation/*` đã kiểm trước khi gọi. Sự kiện `workflow.created` KHÔNG phát ra ngoài —
/// động cơ luật tự giữ chuỗi chạy để chống vòng lặp (xem `automation::do_action`).
pub(crate) async fn create_job_for_automation(pool: &SqlitePool, u: &User, o: AutoJob<'_>) -> R<(i64, String)> {
    let mut db = open(pool, u.id, true).await?;
    let t = db
        .tpl(o.template_id)
        .await?
        .filter(|t| kit::truthy(t.get("is_active")))
        .ok_or_else(|| bad("Quy trình không tồn tại hoặc đã ngừng sử dụng"))?;
    if !engine::can_create(&mut db, u, &t).await? {
        return Err(deny("Người lưu luật không thuộc phòng được tạo phiếu theo quy trình này"));
    }
    let steps = db.steps_of(n(&t, "id").unwrap_or(0)).await?;
    let start = s(engine::start_step(&t, &steps).ok_or_else(|| bad("Quy trình chưa có bước nào"))?, "step_key");
    engine::check_secure_input(&mut db, u, &t, None, o.data).await?;
    let only = |f: &Value| {
        let k = kit::st(f, "stage_key");
        k.is_empty() || (k == start && kit::st(f, "io") == "input")
    };
    let data = engine::prepare_data(&mut db, u, &t, None, o.data, fields::Scope { only: &only, draft: &|_| false, partial: false }).await?;
    let id = engine::create(
        &mut db,
        u,
        &t,
        engine::NewJob {
            title: o.title,
            description: o.description,
            data,
            urgent: o.urgent,
            followers: o.followers,
            assignee_id: o.assignee_id,
            start_step_id: None,
            owner_id: None,
            silent: false,
        },
    )
    .await?;
    let j = db.job_req(id).await?;
    let no = s(&j, "counter_no");
    let summary = format!(
        "Luật tự động “{}” tạo phiếu {}{}: {}",
        o.rule,
        s(&j, "code"),
        if no.is_empty() { String::new() } else { format!(" (số {no})") },
        s(&j, "title")
    );
    db.audit(u, "workflow_job.create", "workflow_job", id, &summary).await?;
    // Thư theo mẫu quy trình nằm CÙNG giao dịch, y như `Wf::commit`: hoàn tác thì không có thư.
    for (name, p) in db.events.clone() {
        let event = match name.as_str() {
            "workflow.created" | "workflow.stage" => "enter",
            "workflow.done" => "done",
            "workflow.failed" => "failed",
            _ => continue,
        };
        if let Some(jid) = n(&p, "id") {
            mail::send(&mut db, jid, event, n(&p, "step_id"), n(&p, "assignee_id")).await?;
        }
    }
    db.tx.commit().await.map_err(db_err)?;
    Ok((id, s(&j, "code")))
}

/// Tham so thao tac tren phieu quy trinh cho dong co luat tu dong.
pub(crate) struct AutoAct<'a> {
    pub job_id: i64,
    /// `advance` | `rollback` | `complete` | `fail`.
    pub op: &'a str,
    pub note: &'a str,
    /// Chi dung khi `op = "advance"`.
    pub assignee_id: Option<i64>,
    /// Chi dung khi `op = "fail"`.
    pub reason: &'a str,
    /// Ten luat, de ghi nhat ky.
    pub rule: &'a str,
}

/// Thao tac tren mot phieu quy trinh theo yeu cau cua dong co luat tu dong (`automation`),
/// duoi danh nghia NGUOI LUU LUAT. Di DUNG duong cua tuyen nguoi dung: kiem per-object
/// `engine::can_view` roi goi thang `engine::forward` / `back` / `complete` / `fail` —
/// moi ham do TU kiem `can_handle` cua no, nen khong noi long quyen o day.
/// Tra lai mot cau tom tat de ghi nhat ky luat.
///
/// Giao dich rieng, y nhu `create_job_for_automation`.
pub(crate) async fn act_on_job_for_automation(pool: &SqlitePool, u: &User, o: AutoAct<'_>) -> R<String> {
    let mut db = open(pool, u.id, true).await?;
    let j = db
        .job(o.job_id)
        .await?
        .ok_or_else(|| bad(format!("Không tìm thấy phiếu quy trình #{}", o.job_id)))?;
    if !engine::can_view(&mut db, u, &j).await? {
        return Err(deny("Người lưu luật không có quyền xem phiếu quy trình này"));
    }
    let note = o.note.trim();
    let viec = match o.op {
        "advance" => {
            engine::forward(
                &mut db,
                u,
                &j,
                engine::Step { assignee_id: o.assignee_id, note: Some(note.to_string()), data: None, to_step_id: None },
            )
            .await?;
            "chuyển bước"
        }
        "rollback" => {
            engine::back(&mut db, u, &j, None, note).await?;
            "trả về bước trước"
        }
        "complete" => {
            // Không kiểm "đã ở bước cuối chưa" ở đây: `engine::complete` đã chặn sẵn, và bằng đúng
            // câu chữ của Node. Thêm một lớp nữa chỉ làm **lệch thông điệp** so với Node.
            engine::complete(
                &mut db,
                u,
                &j,
                engine::Step { assignee_id: None, note: Some(note.to_string()), data: None, to_step_id: None },
            )
            .await?;
            "hoàn thành"
        }
        "fail" => {
            // Node dồn lý do lạ vào ghi chú rồi đặt "Khác" (`automation/engine.js:309`), còn
            // `engine::fail` của Rust TỪ CHỐI lý do lạ. Không chuẩn hoá ở đây thì cùng một luật
            // chạy được ở Node mà hỏng ở Rust — đúng loại lệch mà cổng đối chiếu phải bắt.
            let t = db.tpl_any(n(&j, "template_id").unwrap_or(0)).await?;
            let reasons = kit::list(&t, "fail_reasons");
            let mut reason = note_or(o.reason.trim(), OTHER_REASON);
            let mut fail_note = note.to_string();
            if !reasons.is_empty() && !reasons.iter().any(|r| r.as_str() == Some(reason.as_str())) && reason != OTHER_REASON {
                // Node ghép thẳng `${reason}. ${note}` kể cả khi ghi chú rỗng (`engine.js:309`);
                // giữ y hệt để chuỗi hai bản không lệch nhau một khoảng trắng.
                fail_note = format!("{reason}. {fail_note}");
                reason = OTHER_REASON.to_string();
            }
            engine::fail(&mut db, u, &j, &reason, &fail_note).await?;
            "đánh dấu thất bại"
        }
        _ => return Err(bad("Thao tác quy trình không hợp lệ")),
    };
    let summary = format!("Luật tự động “{}” {} phiếu {}", o.rule, viec, s(&j, "code"));
    db.audit(u, "workflow_job.automation", "workflow_job", o.job_id, &summary).await?;
    // Thư theo mẫu quy trình nằm CÙNG giao dịch, y như `create_job_for_automation`.
    for (name, p) in db.events.clone() {
        let event = match name.as_str() {
            "workflow.created" | "workflow.stage" => "enter",
            "workflow.done" => "done",
            "workflow.failed" => "failed",
            _ => continue,
        };
        if let Some(jid) = n(&p, "id") {
            mail::send(&mut db, jid, event, n(&p, "step_id"), n(&p, "assignee_id")).await?;
        }
    }
    db.tx.commit().await.map_err(db_err)?;
    Ok(summary)
}

/// Giá trị đã cắt khoảng trắng, hoặc `mac_dinh` nếu rỗng.
fn note_or(v: &str, mac_dinh: &str) -> String {
    if v.is_empty() { mac_dinh.to_string() } else { v.to_string() }
}

/// Ngữ cảnh module lấy thẳng từ `AppState` (gateway không cần gắn thêm lớp `Extension`).
pub(crate) struct Wf {
    st: AppState,
}
impl FromRequestParts<AppState> for Wf {
    type Rejection = Response;
    async fn from_request_parts(_: &mut Parts, st: &AppState) -> Result<Self, Response> {
        Ok(Wf { st: st.clone() })
    }
}
async fn open(pool: &SqlitePool, uid: i64, write: bool) -> R<Db> {
    let cal = Cal::load(pool).await;
    let t = now_str();
    let grants: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT principal_id, json_extract(limits, '$.workflow_templates') FROM dl_delegations WHERE delegate_id = ? AND principal_id <> ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ? AND scopes LIKE '%workflow%'",
    )
    .bind(uid)
    .bind(uid)
    .bind(&t)
    .bind(&t)
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    // Nhiều ủy quyền của cùng một người thì cộng dồn; một bản không giới hạn là đủ cho mọi quy trình.
    let unlimited: HashSet<i64> = grants.iter().filter(|g| g.1.is_none()).map(|g| g.0).collect();
    let mut principals = vec![];
    let mut tpl_limits: HashMap<i64, Vec<i64>> = HashMap::new();
    for (p, list) in grants {
        if !principals.contains(&p) {
            principals.push(p);
        }
        if !unlimited.contains(&p) {
            tpl_limits.entry(p).or_default().extend(list.and_then(|l| serde_json::from_str::<Vec<i64>>(&l).ok()).unwrap_or_default());
        }
    }
    let tx = pool.begin_with(if write { "BEGIN IMMEDIATE" } else { "BEGIN" }).await.map_err(db_err)?;
    Ok(Db { tx, principals, tpl_limits, cal, events: vec![] })
}
impl Wf {
    pub async fn read(&self, u: &User) -> R<Db> {
        open(&self.st.pg, u.id, false).await
    }
    /// Kiểm CSRF rồi mở giao dịch ghi.
    pub async fn write(&self, u: &User, h: &axum::http::HeaderMap) -> R<Db> {
        crate::meetings::guard_csrf(h)?;
        open(&self.st.pg, u.id, true).await
    }
    /// Giao dịch ghi cho yêu cầu GET chỉ cần ghi nhật ký (không kiểm CSRF).
    pub async fn log(&self, u: &User) -> R<Db> {
        open(&self.st.pg, u.id, true).await
    }
    /// Commit rồi mới phát sự kiện.
    pub async fn commit(&self, mut db: Db) -> R<()> {
        // Thư theo sự kiện bước nằm cùng giao dịch: thao tác hoàn tác thì không có thư.
        for (name, p) in db.events.clone() {
            let event = match name.as_str() {
                "workflow.created" | "workflow.stage" => "enter",
                "workflow.done" => "done",
                "workflow.failed" => "failed",
                _ => continue,
            };
            if let Some(jid) = n(&p, "id") {
                mail::send(&mut db, jid, event, n(&p, "step_id"), n(&p, "assignee_id")).await?;
            }
        }
        db.tx.commit().await.map_err(db_err)?;
        for (name, payload) in db.events {
            self.st.events.emit(&name, payload);
        }
        Ok(())
    }
}

/// Đường dẫn có id là số; không phải số ⇒ 404.
pub(crate) fn id_param(s: &str) -> R<i64> {
    s.parse().map_err(|_| nf("API không tồn tại"))
}
pub(crate) fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
pub(crate) fn need_templates(u: &User) -> R<()> {
    if u.can(PERM_TEMPLATES) {
        Ok(())
    } else {
        Err(deny("Chỉ người có quyền thiết kế quy trình được thực hiện"))
    }
}

/// `svc` cấp CSDL cho tác vụ nền; handler lấy `AppState` qua extractor `Wf`.
pub fn routes_with(svc: WorkflowService) -> Router<AppState> {
    cron::spawn(svc.db);
    Router::new()
        // Mẫu in .docx đã port native — tuyến tĩnh khai TRƯỚC `{id}` để không bị nuốt.
        .route("/api/workflow/templates/{id}/print-templates", get(extras::print_list).post(crate::proxy::proxy_handler))
        .route("/api/workflow/templates/{id}/print-templates/sample", get(extras::print_sample))
        .route("/api/workflow/jobs/{id}/print/{pid}", get(extras::print_docx))
        .route("/api/workflow/print-templates/{pid}", put(extras::print_update).delete(extras::print_remove))
        // Mẫu quy trình
        .route("/api/workflow/meta", get(tpl::meta))
        .route("/api/workflow/templates", get(tpl::list_all).post(tpl::create))
        .route("/api/workflow/templates/seed-base", post(tpl::seed_base))
        .route("/api/workflow/templates/{id}", get(tpl::detail).put(tpl::update).delete(tpl::remove))
        .route("/api/workflow/templates/{id}/status", post(tpl::status))
        .route("/api/workflow/templates/{id}/stats", get(tpl::stats))
        .route("/api/workflow/templates/{id}/variables", get(tpl::variables))
        .route("/api/workflow/templates/{id}/report", get(tpl::report))
        .route("/api/workflow/templates/{id}/visits-export", get(tpl::visits_export))
        .route("/api/workflow/templates/{id}/archive", post(tpl::archive))
        .route("/api/workflow/templates/{id}/auto-archive", post(tpl::auto_archive))
        // Phiếu
        .route("/api/workflow/jobs", get(jobs::list_jobs).post(jobs::create))
        .route("/api/workflow/jobs/lookup", get(extras::lookup))
        .route("/api/workflow/jobs/bulk", post(extras::bulk))
        .route("/api/workflow/counts", get(jobs::counts))
        .route("/api/workflow/tags", get(jobs::tags))
        .route("/api/workflow/stats/handlers", get(jobs::handler_stats))
        .route("/api/workflow/import/preview", post(extras::import_preview).layer(DefaultBodyLimit::max(8 * 1024 * 1024)))
        .route("/api/workflow/import", post(extras::import).layer(DefaultBodyLimit::max(8 * 1024 * 1024)))
        .route("/api/workflow/table-parse", post(extras::table_parse).layer(DefaultBodyLimit::max(8 * 1024 * 1024)))
        .route("/api/workflow/table-options", get(extras::table_options))
        .route("/api/workflow/jobs/{id}", get(jobs::detail).put(jobs::update))
        .route("/api/workflow/jobs/{id}/qr", get(jobs::qr))
        // "tĩnh thắng tham số": thay tuyến `{action}` bằng các tuyến tĩnh cho từng thao tác (tránh nuốt nhầm với tuyến Node khác).
        .route("/api/workflow/jobs/{id}/forward", post(jobs::act_forward))
        .route("/api/workflow/jobs/{id}/back", post(jobs::act_back))
        .route("/api/workflow/jobs/{id}/reassign", post(jobs::act_reassign))
        .route("/api/workflow/jobs/{id}/complete", post(jobs::act_complete))
        .route("/api/workflow/jobs/{id}/cancel", post(jobs::act_cancel))
        .route("/api/workflow/jobs/{id}/fail", post(jobs::act_fail))
        .route("/api/workflow/jobs/{id}/reopen", post(jobs::act_reopen))
        .route("/api/workflow/jobs/{id}/transfer", post(jobs::act_transfer))
        .route("/api/workflow/jobs/{id}/archive", post(jobs::archive))
        .route("/api/workflow/jobs/{id}/followers", put(jobs::followers))
        .route("/api/workflow/jobs/{id}/tags", put(jobs::set_tags))
        .route("/api/workflow/jobs/{id}/checklist", post(extras::checklist_add))
        .route("/api/workflow/jobs/{id}/checklist/{cid}", put(extras::checklist_set))
        .route("/api/workflow/jobs/{id}/link-request", post(extras::link_request))
        .route("/api/workflow/jobs/{id}/link-request/{lid}", delete(extras::unlink_request))
        .route("/api/workflow/jobs/{id}/tasks", post(extras::create_task))
        .route("/api/workflow/jobs/{id}/esign", post(extras::esign))
        .route("/api/workflow/jobs/{id}/sign-forward", post(extras::sign_forward))
        .route("/api/workflow/jobs/{id}/files/{fid}/lock", post(extras::lock_file))
}

pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    for (code, name) in [(PERM_TEMPLATES, "Thiết kế, quản lý mẫu quy trình"), (PERM_VIEW_ALL, "Xem toàn bộ phiếu quy trình của cơ quan")] {
        // Cột `module` BẮT BUỘC: lớp "cơ quan này được dùng ứng dụng nào" khoá theo nó
        // (xem `docs/giao-dien/QUYET-DINH-DA-DON-VI.md`). Trước đây chỗ này bỏ trống cột
        // đó nên quyền của Quy trình mang `module = NULL` — phân hệ sẽ bị bỏ sót hẳn.
        let _ = sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'workflow', ?)")
            .bind(code)
            .bind(name)
            .execute(db)
            .await;
        // Bù cho hàng đã gieo từ trước: `INSERT OR IGNORE` không sửa dòng sẵn có.
        let _ = sqlx::query("UPDATE permissions SET module = 'workflow' WHERE code = ? AND module IS NULL")
            .bind(code)
            .execute(db)
            .await;
    }
    for (role, perm) in [("director", PERM_TEMPLATES), ("director", PERM_VIEW_ALL), ("manager", PERM_TEMPLATES)] {
        // Bang that co cot `role_id`, khong co `role`: cau cu loi moi lan va `let _ =` nuot im,
        // nen `director`/`manager` KHONG BAO GIO nhan duoc quyen nay. Theo khuon 22 phan he khac.
        sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?")
            .bind(perm).bind(role).execute(db).await?;
    }
    Ok(())
}

#[derive(Clone)]
pub struct WorkflowService {
    db: SqlitePool,
}
impl WorkflowService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }
    /// Per-object cho phân hệ khác (vd. gpmb): được xem phiếu `job` (dòng `wf_jobs`) không.
    pub async fn can_view(&self, user: &User, job: &Value) -> bool {
        let Ok(mut db) = open(&self.db, user.id, false).await else { return false };
        engine::can_view(&mut db, user, job).await.unwrap_or(false)
    }
}

/// Per-object `workflow_job` (bình luận / tệp đính kèm): quyết theo `can_view` nghiệp vụ.
pub struct WorkflowJobEntity(pub WorkflowService);
#[async_trait::async_trait]
impl EntityAccess for WorkflowJobEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        let Ok(mut db) = open(&self.0.db, user.id, false).await else { return false };
        match db.job(id).await {
            Ok(Some(job)) => engine::can_view(&mut db, user, &job).await.unwrap_or(false),
            _ => false,
        }
    }
    /// Đính tệp: người tạo, người đang xử lý, quản lý quy trình hoặc người đã từng xử lý phiếu.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Ok(mut db) = open(&self.0.db, user.id, false).await else { return false };
        let Ok(Some(job)) = db.job(id).await else { return false };
        if !engine::can_view(&mut db, user, &job).await.unwrap_or(false) {
            return false;
        }
        jobs::is_involved(&mut db, user, &job).await.unwrap_or(false)
            || db.int("SELECT COUNT(*) FROM wf_visits WHERE job_id = ? AND assignee_id = ?", &p![id, user.id]).await.is_ok_and(|n| n > 0)
    }
    /// Bình luận: ai xem được phiếu đều bình luận được.
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gieo quyền phải CHẠM tới `role_permissions`. Câu cũ ghi vào cột `role` (bảng thật chỉ có
    /// `role_id`) nên lỗi mọi lần, và `let _ =` nuốt im: `director`/`manager` không bao giờ nhận
    /// được quyền. Phép thử này đếm hàng thật, nên nó đỏ nếu lỗi đó quay lại.
    #[tokio::test]
    async fn gieo_quyen_quy_trinh_cham_toi_role_permissions() {
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        platform_core::seed::seed_system_roles(&db).await.unwrap();

        seed_perms(&db).await.unwrap();

        for (vai, quyen) in [
            ("director", PERM_TEMPLATES),
            ("director", PERM_VIEW_ALL),
            ("manager", PERM_TEMPLATES),
        ] {
            let co: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id \
                 WHERE r.code = ? AND rp.perm_code = ?",
            )
            .bind(vai)
            .bind(quyen)
            .fetch_one(&db)
            .await
            .unwrap();
            assert_eq!(co, 1, "vai {vai} thiếu quyền {quyen}");
        }

        // Gọi lại không được nhân đôi.
        seed_perms(&db).await.unwrap();
        let tong: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM role_permissions WHERE perm_code IN (?, ?)",
        )
        .bind(PERM_TEMPLATES)
        .bind(PERM_VIEW_ALL)
        .fetch_one(&db)
        .await
        .unwrap();
        assert_eq!(tong, 3, "gọi lại seed_perms không được nhân đôi hàng");
    }
}
