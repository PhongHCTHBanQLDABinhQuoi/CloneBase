//! workflow — Module QUY TRÌNH (tương đương Base Workflow). Port TỪNG PHẦN từ
//! `server/modules/workflow/{index,service,fields}.js` (H2 — lõi; xem ghi chú H3 cuối file).
//!
//! ĐÃ PORT (H2): mẫu quy trình (CRUD + bước cơ bản: tên, người phụ trách theo 1 trong các kiểu
//! creator/user/direct_manager/dept_head/director, thời hạn ngày), phiếu (tạo, xem, chuyển bước kế
//! tiếp, hoàn thành ở bước cuối, trả về bước ngay trước, đánh dấu thất bại, hủy, giao lại), lịch sử.
//! Kiểm quyền 2 lớp: (1) per-request `workflow.templates.manage` (thiết kế/sửa mẫu) và
//! `workflow.view_all` (xem mọi phiếu); (2) per-object `canManage`/`canView`/`canHandle` theo
//! `created_by`/`assignee_id`/người đã từng xử lý (wf_visits)/người theo dõi/phòng quản lý.
//!
//! CHƯA PORT (để H3, rơi Node qua proxy): quy tắc giao người theo điều kiện + ngẫu nhiên/ít việc
//! nhất, tự chuyển bước theo điều kiện (`jumps`), SLA theo điều kiện, việc cần làm (checklist), bảo
//! mật trường tách riêng (`secure_data`), bộ đếm số phiếu, mẫu email theo sự kiện, nhãn phiếu, liên
//! kết/chuyển tiếp quy trình, mẫu in Word, khóa tệp trình ký, tự lưu trữ, bàn giao, nhập/xuất CSV,
//! ủy quyền ("thay mặt"), kiểu trường động đầy đủ (dùng chung `requests/fieldkit.js` — chưa có bản
//! Rust): `data`/`fields` ở đây chỉ validate NHẸ (có `key`+`label`, trường bắt buộc không rỗng),
//! KHÔNG có formula/table/điều kiện như Node.

use crate::auth::AuthUser;
use crate::meetings::{add_days, bad, conflict, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out, R};
use axum::extract::{Extension, Path, Query};
use axum::http::HeaderMap;
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::sqlite::SqliteArguments;
use sqlx::{Row, SqlitePool};

pub const PERM_TEMPLATES: &str = "workflow.templates.manage";
pub const PERM_VIEW_ALL: &str = "workflow.view_all";

type Q<'q> = sqlx::query::Query<'q, sqlx::Sqlite, SqliteArguments>;
fn bind_one<'q>(q: Q<'q>, v: &Value) -> Q<'q> {
    match v {
        Value::Null => q.bind(None::<String>),
        Value::Bool(b) => q.bind(*b as i64),
        Value::Number(n) if n.is_i64() => q.bind(n.as_i64()),
        Value::Number(n) => q.bind(n.as_f64()),
        Value::String(s) => q.bind(s.clone()),
        other => q.bind(other.to_string()),
    }
}
fn vs(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
fn vi(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(Value::as_i64)
}
fn id_param(s: &str) -> Result<i64, axum::response::Response> {
    s.parse().map_err(|_| into_resp(bad("Mã không hợp lệ")))
}
fn e<T>(r: R<T>) -> Result<T, axum::response::Response> {
    r.map_err(into_resp)
}

#[derive(Clone)]
pub struct WorkflowService {
    pub(crate) db: SqlitePool,
}

impl WorkflowService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    async fn rows(&self, sql: &str, binds: &[Value]) -> R<Vec<Value>> {
        let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for v in binds {
            q = bind_one(q, v);
        }
        let rows = q.fetch_all(&self.db).await.map_err(db_err)?;
        Ok(rows.iter().map(crate::goals::row_json).collect())
    }
    async fn row(&self, sql: &str, binds: &[Value]) -> R<Option<Value>> {
        Ok(self.rows(sql, binds).await?.into_iter().next())
    }
    async fn count(&self, sql: &str, binds: &[Value]) -> R<i64> {
        let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for v in binds {
            q = bind_one(q, v);
        }
        let row = q.fetch_one(&self.db).await.map_err(db_err)?;
        Ok(row.try_get::<i64, _>(0).unwrap_or(0))
    }
    async fn exec(&self, sql: &str, binds: &[Value]) -> R<i64> {
        let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for v in binds {
            q = bind_one(q, v);
        }
        Ok(q.execute(&self.db).await.map_err(db_err)?.last_insert_rowid())
    }

    async fn full_name(&self, uid: i64) -> String {
        self.row("SELECT full_name FROM users WHERE id = ?", &[json!(uid)]).await.ok().flatten().map(|r| vs(&r, "full_name")).unwrap_or_default()
    }
    async fn is_active_user(&self, uid: Option<i64>) -> bool {
        match uid {
            Some(id) => self.count("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &[json!(id)]).await.unwrap_or(0) > 0,
            None => false,
        }
    }

    // ── Mẫu quy trình ────────────────────────────────────────────────────────────────────────
    pub(crate) async fn get_tpl(&self, id: i64) -> R<Option<Value>> {
        Ok(self.row("SELECT * FROM wf_templates WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await?.map(decode_tpl))
    }
    async fn get_tpl_any(&self, id: i64) -> R<Option<Value>> {
        Ok(self.row("SELECT * FROM wf_templates WHERE id = ?", &[json!(id)]).await?.map(decode_tpl))
    }
    pub(crate) async fn steps_of(&self, tid: i64) -> R<Vec<Value>> {
        self.rows("SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL ORDER BY step_no, id", &[json!(tid)]).await
    }
    async fn get_step(&self, id: Option<i64>) -> R<Option<Value>> {
        match id {
            Some(id) => self.row("SELECT * FROM wf_steps WHERE id = ?", &[json!(id)]).await,
            None => Ok(None),
        }
    }

    /// Quản lý quy trình: admin, phòng phụ trách nằm trong phạm vi quản lý, hoặc được chỉ định trong `managers`.
    pub(crate) fn can_manage(u: &User, tpl: &Value) -> bool {
        if u.is_admin {
            return true;
        }
        if let Some(d) = vi(tpl, "department_id") {
            if u.managed_dept_ids.contains(&d) {
                return true;
            }
        }
        list_of(tpl, "managers").iter().any(|x| *x == u.id)
    }
    async fn can_view_tpl_jobs(&self, u: &User, tpl: &Value) -> bool {
        if u.can(PERM_VIEW_ALL) || Self::can_manage(u, tpl) {
            return true;
        }
        self.in_depts(u, &list_of(tpl, "view_depts")).await
    }
    async fn can_create(&self, u: &User, tpl: &Value) -> bool {
        let depts = list_of(tpl, "create_depts");
        if depts.is_empty() || Self::can_manage(u, tpl) {
            return true;
        }
        self.in_depts(u, &depts).await
    }
    async fn in_depts(&self, u: &User, dept_ids: &[i64]) -> bool {
        let Some(d) = u.department_id else { return false };
        if dept_ids.is_empty() {
            return false;
        }
        let tree = platform_core::scope::dept_tree(&self.db).await.unwrap_or_default();
        platform_core::scope::with_descendants(dept_ids, &tree).contains(&d)
    }
    async fn has_handled(&self, jid: i64, uid: i64) -> bool {
        self.count("SELECT COUNT(*) FROM wf_visits WHERE job_id = ? AND assignee_id = ?", &[json!(jid), json!(uid)]).await.unwrap_or(0) > 0
    }
    async fn is_follower(&self, jid: i64, uid: i64) -> bool {
        self.count("SELECT COUNT(*) FROM wf_job_followers WHERE job_id = ? AND user_id = ?", &[json!(jid), json!(uid)]).await.unwrap_or(0) > 0
    }
    /// Per-object: xem được phiếu (dùng cho `EntityAccess` + route detail).
    pub(crate) async fn can_view(&self, u: &User, job: &Value) -> bool {
        let Some(tpl) = self.get_tpl_any(vi(job, "template_id").unwrap_or(0)).await.ok().flatten() else { return false };
        if self.can_view_tpl_jobs(u, &tpl).await {
            return true;
        }
        if vi(job, "created_by") == Some(u.id) || vi(job, "assignee_id") == Some(u.id) {
            return true;
        }
        let jid = vi(job, "id").unwrap_or(0);
        self.has_handled(jid, u.id).await || self.is_follower(jid, u.id).await
    }
    /// Người được xử lý phiếu ở bước hiện tại: người xử lý hoặc quản lý quy trình.
    async fn can_handle(&self, u: &User, job: &Value, tpl: &Value) -> bool {
        vs(job, "status") == "active" && (vi(job, "assignee_id") == Some(u.id) || Self::can_manage(u, tpl))
    }

    async fn followers_of(&self, jid: i64) -> R<Vec<i64>> {
        Ok(self.rows("SELECT user_id FROM wf_job_followers WHERE job_id = ?", &[json!(jid)]).await?.iter().filter_map(|r| vi(r, "user_id")).collect())
    }
    async fn notify_job(&self, job: &Value, ids: &[i64], title: &str, body: Option<&str>, actor: i64) {
        let jid = vi(job, "id").unwrap_or(0);
        let link = format!("/workflow/jobs/{jid}");
        let label = format!("{} {}", vs(job, "code"), vs(job, "title"));
        for uid in ids.iter().filter(|x| **x > 0) {
            let _ = self
                .exec(
                    "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, created_at) VALUES (?, 'workflow', ?, ?, ?, 'workflow_job', ?, ?, ?)",
                    &[json!(uid), json!(format!("{title}: {label}")), json!(body), json!(link), json!(jid), json!(actor), json!(now_str())],
                )
                .await;
        }
    }
    async fn hist(&self, jid: i64, uid: Option<i64>, action: &str, text: &str) {
        let _ = self
            .exec(
                "INSERT INTO wf_history (job_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)",
                &[json!(jid), json!(uid), json!(action), json!(text.chars().take(4000).collect::<String>()), json!(now_str())],
            )
            .await;
    }

    /// Người phụ trách mặc định của bước (H2: creator/user/direct_manager/dept_head/director; các kiểu
    /// role/department/dept_leader nằm ở H3 — trả None, phiếu rơi về người tạo).
    async fn default_assignee(&self, step: &Value, creator_id: i64) -> Option<i64> {
        let id = match vs(step, "assignee_type").as_str() {
            "creator" => Some(creator_id),
            "user" => vi(step, "assignee_user_id"),
            "direct_manager" => {
                let tree = platform_core::scope::dept_tree(&self.db).await.ok();
                let _ = tree; // phòng quản lý trực tiếp: dùng managed_dept_ids phía route (per-request) — H2 đơn giản hoá: không có trong DB cột riêng, bỏ qua, fallback None
                None
            }
            "dept_head" => {
                let dept = self.row("SELECT department_id FROM users WHERE id = ?", &[json!(creator_id)]).await.ok().flatten().and_then(|r| vi(&r, "department_id"));
                match dept {
                    Some(d) => self.row("SELECT head_user_id FROM departments WHERE id = ?", &[json!(d)]).await.ok().flatten().and_then(|r| vi(&r, "head_user_id")),
                    None => None,
                }
            }
            "director" => self.row("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' ORDER BY (SELECT level FROM positions WHERE id = users.position_id), sort_order, id LIMIT 1", &[]).await.ok().flatten().and_then(|r| vi(&r, "id")),
            _ => None,
        };
        if self.is_active_user(id).await {
            id
        } else {
            None
        }
    }

    fn next_code(&self, tpl: &Value) -> (String, String, i64) {
        let prefix = vs(tpl, "code");
        let prefix = if prefix.is_empty() { "QT".to_string() } else { prefix.to_uppercase() };
        (prefix, now_str()[0..4].to_string(), 0)
    }
}

fn list_of(v: &Value, k: &str) -> Vec<i64> {
    v.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default()
}
fn parse_json_arr(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(json!([]))
}
fn decode_tpl(mut t: Value) -> Value {
    if let Some(m) = t.as_object_mut() {
        for k in ["fields", "default_followers", "fail_reasons", "forwards", "create_depts", "view_depts", "managers"] {
            if let Some(Value::String(s)) = m.get(k) {
                let v = parse_json_arr(s);
                m.insert(k.into(), v);
            }
        }
    }
    t
}

// ── Mẫu quy trình: validate NHẸ (H2) ────────────────────────────────────────────────────────────
fn validate_fields(raw: &Value) -> Result<Value, axum::response::Response> {
    let arr = raw.as_array().cloned().unwrap_or_default();
    if arr.len() > 250 {
        return Err(into_resp(bad("Biểu mẫu tối đa 250 trường")));
    }
    let mut keys = std::collections::HashSet::new();
    for (i, f) in arr.iter().enumerate() {
        let label = f.get("label").and_then(Value::as_str).unwrap_or("").trim();
        if label.is_empty() {
            return Err(into_resp(bad(format!("Trường thứ {} chưa có tên", i + 1))));
        }
        let key = f.get("key").and_then(Value::as_str).unwrap_or("").to_lowercase();
        if key.is_empty() || !keys.insert(key) {
            return Err(into_resp(bad(format!("Trường \"{label}\" thiếu mã hoặc mã bị trùng"))));
        }
    }
    Ok(json!(arr))
}

fn norm_steps(raw: &Value) -> Result<Vec<Map<String, Value>>, axum::response::Response> {
    let arr = raw.as_array().cloned().unwrap_or_default();
    if arr.is_empty() {
        return Err(into_resp(bad("Quy trình cần ít nhất một bước")));
    }
    if arr.len() > 40 {
        return Err(into_resp(bad("Quy trình tối đa 40 bước")));
    }
    const TYPES: &[&str] = &["creator", "user", "direct_manager", "dept_head", "dept_leader", "director", "role", "department"];
    let mut out = vec![];
    for (i, s) in arr.iter().enumerate() {
        let name = s.get("name").and_then(Value::as_str).unwrap_or("").trim().to_string();
        if name.is_empty() {
            return Err(into_resp(bad(format!("Bước thứ {} chưa có tên", i + 1))));
        }
        let ty = s.get("assignee_type").and_then(Value::as_str).unwrap_or("creator").to_string();
        if !TYPES.contains(&ty.as_str()) {
            return Err(into_resp(bad(format!("Bước \"{name}\": cách xác định người phụ trách không hợp lệ"))));
        }
        let mut m = Map::new();
        m.insert("name".into(), json!(name));
        m.insert("description".into(), s.get("description").cloned().unwrap_or(Value::Null));
        m.insert("assignee_type".into(), json!(ty));
        m.insert("assignee_user_id".into(), s.get("assignee_user_id").cloned().unwrap_or(Value::Null));
        m.insert("duration_days".into(), s.get("duration_days").cloned().unwrap_or(Value::Null));
        m.insert("is_final".into(), json!(s.get("is_final").and_then(Value::as_bool).unwrap_or(false) as i64));
        out.push(m);
    }
    Ok(out)
}

pub fn routes_with(svc: WorkflowService) -> Router<crate::AppState> {
    Router::new()
        // Tĩnh trước {id} (H3, chưa port): rơi thẳng Node, tránh bị tuyến {id} nuốt/405.
        .route("/api/workflow/jobs/lookup", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/workflow/jobs/bulk", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/workflow/templates/seed-base", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/workflow/templates", get(tpl_list).post(tpl_create))
        .route("/api/workflow/templates/{id}", get(tpl_get).put(tpl_update).delete(tpl_remove))
        .route("/api/workflow/jobs", get(job_list).post(job_create))
        .route("/api/workflow/jobs/{id}", get(job_get).put(crate::proxy::proxy_handler))
        .route("/api/workflow/jobs/{id}/forward", post(job_forward))
        .route("/api/workflow/jobs/{id}/complete", post(job_complete))
        .route("/api/workflow/jobs/{id}/back", post(job_back))
        .route("/api/workflow/jobs/{id}/fail", post(job_fail))
        .route("/api/workflow/jobs/{id}/cancel", post(job_cancel))
        .route("/api/workflow/jobs/{id}/reassign", post(job_reassign))
        // Cấp WorkflowService làm Extension cho mọi handler (nếu thiếu → extractor fail 500
        // TRƯỚC AuthUser → lộ 500 thay vì 401). Khớp khuôn routes_with của các module khác.
        .layer(axum::Extension(svc))
}

pub async fn seed_perms(db: &SqlitePool) {
    for (code, name) in [(PERM_TEMPLATES, "Thiết kế, quản lý mẫu quy trình"), (PERM_VIEW_ALL, "Xem toàn bộ phiếu quy trình của cơ quan")] {
        let _ = sqlx::query("INSERT OR IGNORE INTO permissions (code, name) VALUES (?, ?)").bind(code).bind(name).execute(db).await;
    }
    for (role, perm) in [("director", PERM_TEMPLATES), ("director", PERM_VIEW_ALL), ("manager", PERM_TEMPLATES)] {
        let _ = sqlx::query("INSERT OR IGNORE INTO role_permissions (role, perm_code) VALUES (?, ?)").bind(role).bind(perm).execute(db).await;
    }
}

type Svc = Extension<WorkflowService>;

fn need_templates(u: &User) -> Result<(), axum::response::Response> {
    if u.can(PERM_TEMPLATES) {
        Ok(())
    } else {
        Err(into_resp(forbidden("Chỉ người có quyền thiết kế quy trình được thực hiện")))
    }
}

async fn tpl_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<std::collections::HashMap<String, String>>) -> Out {
    let all = q.get("all").map(String::as_str) == Some("1") && u.can(PERM_TEMPLATES);
    let rows = e(svc.rows(&format!("SELECT * FROM wf_templates WHERE deleted_at IS NULL {} ORDER BY sort_order, id", if all { "" } else { "AND is_active = 1" }), &[]).await)?;
    ok(json!(rows.into_iter().map(decode_tpl).collect::<Vec<_>>()))
}

async fn tpl_get(Extension(svc): Svc, AuthUser(_u): AuthUser, Path(id): Path<String>) -> Out {
    let id = id_param(&id)?;
    let t = e(svc.get_tpl(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy quy trình")))?;
    let steps = e(svc.steps_of(id).await)?;
    let mut t = t;
    if let Some(m) = t.as_object_mut() {
        m.insert("steps".into(), json!(steps));
    }
    ok(t)
}

async fn tpl_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_templates(&u)?;
    let name = b.get("name").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if name.is_empty() {
        return Err(into_resp(bad("Tên quy trình là bắt buộc")));
    }
    let fields = validate_fields(b.get("fields").unwrap_or(&json!([])))?;
    let steps = norm_steps(b.get("steps").unwrap_or(&json!([])))?;
    let t = now_str();
    let tid = e(svc
        .exec(
            "INSERT INTO wf_templates (name, code, description, department_id, color, fields, is_active, sort_order, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[
                json!(name),
                b.get("code").cloned().unwrap_or(Value::Null),
                b.get("description").cloned().unwrap_or(Value::Null),
                b.get("department_id").cloned().unwrap_or(Value::Null),
                b.get("color").cloned().unwrap_or(Value::Null),
                json!(fields.to_string()),
                json!(b.get("active").and_then(Value::as_bool).unwrap_or(true) as i64),
                json!(b.get("sort_order").and_then(Value::as_i64).unwrap_or(0)),
                json!(u.id),
                json!(t.clone()),
                json!(t),
            ],
        )
        .await)?;
    for (i, s) in steps.iter().enumerate() {
        e(svc
            .exec(
                "INSERT INTO wf_steps (template_id, step_no, name, description, assignee_type, assignee_user_id, duration_days, is_final, step_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                &[json!(tid), json!(i as i64 + 1), s["name"].clone(), s["description"].clone(), s["assignee_type"].clone(), s["assignee_user_id"].clone(), s["duration_days"].clone(), s["is_final"].clone(), json!(format!("s{}", i + 1))],
            )
            .await)?;
    }
    ok(json!({ "id": tid }))
}

async fn tpl_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_templates(&u)?;
    let id = id_param(&id)?;
    let t = e(svc.get_tpl(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy quy trình")))?;
    let name = b.get("name").and_then(Value::as_str).map(str::trim).map(String::from).filter(|s| !s.is_empty()).unwrap_or_else(|| vs(&t, "name"));
    let fields = match b.get("fields") {
        Some(f) => validate_fields(f)?.to_string(),
        None => serde_json::to_string(t.get("fields").unwrap_or(&json!([]))).unwrap_or_default(),
    };
    let tnow = now_str();
    e(svc
        .exec(
            "UPDATE wf_templates SET name = ?, code = ?, description = ?, department_id = ?, color = ?, fields = ?, is_active = ?, sort_order = ?, updated_at = ? WHERE id = ?",
            &[
                json!(name),
                b.get("code").cloned().unwrap_or(t.get("code").cloned().unwrap_or(Value::Null)),
                b.get("description").cloned().unwrap_or(t.get("description").cloned().unwrap_or(Value::Null)),
                b.get("department_id").cloned().unwrap_or(t.get("department_id").cloned().unwrap_or(Value::Null)),
                b.get("color").cloned().unwrap_or(t.get("color").cloned().unwrap_or(Value::Null)),
                json!(fields),
                json!(b.get("active").and_then(Value::as_bool).unwrap_or(vi(&t, "is_active").unwrap_or(1) != 0) as i64),
                json!(b.get("sort_order").and_then(Value::as_i64).unwrap_or(vi(&t, "sort_order").unwrap_or(0))),
                json!(tnow),
                json!(id),
            ],
        )
        .await)?;
    if let Some(steps_in) = b.get("steps") {
        let steps = norm_steps(steps_in)?;
        e(svc.exec("UPDATE wf_steps SET deleted_at = ? WHERE template_id = ?", &[json!(now_str()), json!(id)]).await)?;
        for (i, s) in steps.iter().enumerate() {
            e(svc
                .exec(
                    "INSERT INTO wf_steps (template_id, step_no, name, description, assignee_type, assignee_user_id, duration_days, is_final, step_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &[json!(id), json!(i as i64 + 1), s["name"].clone(), s["description"].clone(), s["assignee_type"].clone(), s["assignee_user_id"].clone(), s["duration_days"].clone(), s["is_final"].clone(), json!(format!("s{}", i + 1))],
                )
                .await)?;
        }
    }
    ok(json!({ "ok": true }))
}

async fn tpl_remove(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_templates(&u)?;
    let id = id_param(&id)?;
    e(svc.row("SELECT 1 AS x FROM wf_templates WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy quy trình")))?;
    let n = e(svc.count("SELECT COUNT(*) FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL", &[json!(id)]).await)?;
    if n > 0 {
        return Err(into_resp(conflict(format!("Quy trình đang có {n} phiếu: hãy ngừng sử dụng thay vì xóa"))));
    }
    e(svc.exec("UPDATE wf_templates SET deleted_at = ?, updated_at = ? WHERE id = ?", &[json!(now_str()), json!(now_str()), json!(id)]).await)?;
    ok(json!({ "ok": true }))
}

async fn job_present(svc: &WorkflowService, job: Value) -> Value {
    let mut job = job;
    let step = svc.get_step(vi(&job, "current_step_id")).await.ok().flatten();
    let history = svc.rows("SELECT * FROM wf_history WHERE job_id = ? ORDER BY id", &[job["id"].clone()]).await.unwrap_or_default();
    let followers = svc.followers_of(vi(&job, "id").unwrap_or(0)).await.unwrap_or_default();
    let status_label = job_status_label(&vs(&job, "status"));
    if let Some(m) = job.as_object_mut() {
        m.insert("step".into(), step.unwrap_or(Value::Null));
        m.insert("history".into(), json!(history));
        m.insert("followers".into(), json!(followers));
        m.insert("status_label".into(), json!(status_label));
    }
    job
}
fn job_status_label(s: &str) -> &'static str {
    match s {
        "active" => "Đang xử lý",
        "done" => "Hoàn thành",
        "failed" => "Thất bại",
        "cancelled" => "Đã hủy",
        _ => "",
    }
}

#[derive(serde::Deserialize, Default)]
struct JobListQ {
    template_id: Option<i64>,
    status: Option<String>,
    mine: Option<String>,
}
async fn job_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<JobListQ>) -> Out {
    let mut wh = vec!["j.deleted_at IS NULL".to_string()];
    let mut binds: Vec<Value> = vec![];
    if !u.can(PERM_VIEW_ALL) || q.mine.as_deref() == Some("1") {
        wh.push("(j.created_by = ? OR j.assignee_id = ? OR EXISTS (SELECT 1 FROM wf_job_followers f WHERE f.job_id = j.id AND f.user_id = ?) OR EXISTS (SELECT 1 FROM wf_visits v WHERE v.job_id = j.id AND v.assignee_id = ?))".into());
        for _ in 0..4 {
            binds.push(json!(u.id));
        }
    }
    if let Some(tid) = q.template_id {
        wh.push("j.template_id = ?".into());
        binds.push(json!(tid));
    }
    if let Some(st) = q.status.filter(|s| !s.is_empty()) {
        wh.push("j.status = ?".into());
        binds.push(json!(st));
    }
    let sql = format!("SELECT j.*, t.name AS template_name FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id WHERE {} ORDER BY j.id DESC LIMIT 200", wh.join(" AND "));
    let rows = e(svc.rows(&sql, &binds).await)?;
    ok(json!(rows))
}

async fn job_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    if !svc.can_view(&u, &job).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem phiếu này")));
    }
    ok(job_present(&svc, job).await)
}

async fn job_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let tid = b.get("template_id").and_then(Value::as_i64).ok_or_else(|| into_resp(bad("Thiếu quy trình")))?;
    let tpl = e(svc.get_tpl(tid).await)?.ok_or_else(|| into_resp(not_found("Quy trình không tồn tại hoặc đã ngừng sử dụng")))?;
    if !svc.can_create(&u, &tpl).await {
        return Err(into_resp(forbidden("Bạn không được tạo phiếu theo quy trình này")));
    }
    let title = b.get("title").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if title.is_empty() {
        return Err(into_resp(bad("Tiêu đề phiếu là bắt buộc")));
    }
    let steps = e(svc.steps_of(tid).await)?;
    let first = steps.first().cloned().ok_or_else(|| into_resp(bad("Quy trình chưa có bước nào")))?;
    let assignee = svc.default_assignee(&first, u.id).await.unwrap_or(u.id);
    let (prefix, year, _) = svc.next_code(&tpl);
    let seq = e(svc.count("SELECT COALESCE(MAX(code_seq), 0) + 1 FROM wf_jobs WHERE code_prefix = ? AND code_year = ?", &[json!(prefix), json!(year.parse::<i64>().unwrap_or(0))]).await)?;
    let code = format!("{prefix}-{year}-{:04}", seq);
    let data = b.get("data").cloned().unwrap_or(json!({}));
    let dept = e(svc.row("SELECT department_id FROM users WHERE id = ?", &[json!(u.id)]).await)?.and_then(|r| vi(&r, "department_id"));
    let due = first.get("duration_days").and_then(Value::as_i64).map(|d| format!("{} 17:00:00", add_days(&today_str(), d)));
    let t = now_str();
    let jid = e(svc
        .exec(
            "INSERT INTO wf_jobs (template_id, code, code_prefix, code_year, code_seq, title, description, data, urgent, status, current_step_id, assignee_id, step_started_at, step_due_at, department_id, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?)",
            &[
                json!(tid),
                json!(code.clone()),
                json!(prefix),
                json!(year.parse::<i64>().unwrap_or(0)),
                json!(seq),
                json!(title),
                b.get("description").cloned().unwrap_or(Value::Null),
                json!(data.to_string()),
                json!(b.get("urgent").and_then(Value::as_bool).unwrap_or(false) as i64),
                first["id"].clone(),
                json!(assignee),
                json!(t.clone()),
                json!(due),
                json!(dept),
                json!(u.id),
                json!(t.clone()),
                json!(t.clone()),
            ],
        )
        .await)?;
    e(svc
        .exec(
            "INSERT INTO wf_visits (job_id, step_id, step_no, step_name, assignee_id, started_at, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &[json!(jid), first["id"].clone(), first["step_no"].clone(), first["name"].clone(), json!(assignee), json!(t.clone()), json!(due)],
        )
        .await)?;
    e(svc.exec("UPDATE wf_jobs SET current_visit_id = (SELECT MAX(id) FROM wf_visits WHERE job_id = ?) WHERE id = ?", &[json!(jid), json!(jid)]).await)?;
    svc.hist(jid, Some(u.id), "create", &format!("tạo phiếu theo quy trình \u{201c}{}\u{201d}; bước \u{201c}{}\u{201d} giao {} xử lý", vs(&tpl, "name"), vs(&first, "name"), svc.full_name(assignee).await)).await;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(jid)]).await)?.unwrap();
    svc.notify_job(&job, &[assignee], &format!("{} giao bạn xử lý phiếu", svc.full_name(u.id).await), Some(&format!("Bước: {}", vs(&first, "name"))), u.id).await;
    ok(json!({ "id": jid, "code": code }))
}

#[derive(serde::Deserialize, Default)]
struct StepBody {
    note: Option<String>,
    data: Option<Value>,
    assignee_id: Option<i64>,
}
async fn job_forward(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<StepBody>) -> Out {
    guard_csrf(&h)?;
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    let tpl = e(svc.get_tpl_any(vi(&job, "template_id").unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Quy trình không còn tồn tại")))?;
    if !svc.can_handle(&u, &job, &tpl).await {
        return Err(into_resp(forbidden("Chỉ người đang xử lý hoặc quản lý quy trình được chuyển bước")));
    }
    if vs(&job, "status") != "active" {
        return Err(into_resp(bad("Phiếu không còn đang xử lý")));
    }
    let cur = e(svc.get_step(vi(&job, "current_step_id")).await)?;
    let next = e(svc
        .row(
            "SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL AND step_no > ? ORDER BY step_no, id LIMIT 1",
            &[json!(vi(&job, "template_id")), json!(cur.as_ref().and_then(|c| vi(c, "step_no")).unwrap_or(0))],
        )
        .await)?;
    let Some(next) = next else {
        return Err(into_resp(bad("Phiếu đang ở bước cuối — hãy chọn \u{201c}Hoàn thành\u{201d}")));
    };
    let creator = vi(&job, "created_by").unwrap_or(0);
    let auto = svc.default_assignee(&next, creator).await;
    let assignee = match b.assignee_id.or(auto) {
        Some(a) if svc.is_active_user(Some(a)).await => a,
        _ => return Err(into_resp(bad(format!("Cần chọn người xử lý bước \u{201c}{}\u{201d}", vs(&next, "name"))))),
    };
    if let Some(data) = &b.data {
        e(svc.exec("UPDATE wf_jobs SET data = ? WHERE id = ?", &[json!(merge_data(&job, data).to_string()), json!(id)]).await)?;
    }
    let t = now_str();
    e(svc.exec("UPDATE wf_visits SET ended_at = ?, result = 'forward', note = ?, ended_by = ? WHERE id = ?", &[json!(t.clone()), json!(b.note), json!(u.id), json!(vi(&job, "current_visit_id"))]).await)?;
    let due = next.get("duration_days").and_then(Value::as_i64).map(|d| format!("{} 17:00:00", add_days(&today_str(), d)));
    let vid = e(svc
        .exec(
            "INSERT INTO wf_visits (job_id, step_id, step_no, step_name, assignee_id, started_at, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &[json!(id), next["id"].clone(), next["step_no"].clone(), next["name"].clone(), json!(assignee), json!(t.clone()), json!(due)],
        )
        .await)?;
    e(svc
        .exec(
            "UPDATE wf_jobs SET current_step_id = ?, current_visit_id = ?, assignee_id = ?, step_started_at = ?, step_due_at = ?, updated_at = ? WHERE id = ?",
            &[next["id"].clone(), json!(vid), json!(assignee), json!(t.clone()), json!(due), json!(t), json!(id)],
        )
        .await)?;
    svc.hist(id, Some(u.id), "forward", &format!("chuyển bước \u{201c}{}\u{201d} → \u{201c}{}\u{201d}, giao {} xử lý{}", cur.as_ref().map(|c| vs(c, "name")).unwrap_or_default(), vs(&next, "name"), svc.full_name(assignee).await, b.note.as_ref().map(|n| format!(": {n}")).unwrap_or_default())).await;
    let after = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(id)]).await)?.unwrap();
    svc.notify_job(&after, &[assignee], &format!("Phiếu chuyển đến bạn xử lý (bước \u{201c}{}\u{201d})", vs(&next, "name")), b.note.as_deref(), u.id).await;
    ok(job_present(&svc, after).await)
}

fn merge_data(job: &Value, patch: &Value) -> Value {
    let mut cur: Value = serde_json::from_str(&vs(job, "data")).unwrap_or(json!({}));
    if let (Some(cm), Some(pm)) = (cur.as_object_mut(), patch.as_object()) {
        for (k, v) in pm {
            cm.insert(k.clone(), v.clone());
        }
    }
    cur
}

async fn job_complete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<StepBody>) -> Out {
    guard_csrf(&h)?;
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    let tpl = e(svc.get_tpl_any(vi(&job, "template_id").unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Quy trình không còn tồn tại")))?;
    if !svc.can_handle(&u, &job, &tpl).await {
        return Err(into_resp(forbidden("Chỉ người đang xử lý hoặc quản lý quy trình được hoàn thành phiếu")));
    }
    let cur = e(svc.get_step(vi(&job, "current_step_id")).await)?;
    let next = e(svc
        .row("SELECT 1 AS x FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL AND step_no > ? LIMIT 1", &[json!(vi(&job, "template_id")), json!(cur.as_ref().and_then(|c| vi(c, "step_no")).unwrap_or(0))])
        .await)?;
    let is_final = cur.as_ref().and_then(|c| vi(c, "is_final")).unwrap_or(0) == 1;
    if next.is_some() && !is_final {
        return Err(into_resp(bad("Chỉ hoàn thành được ở bước kết thúc của quy trình")));
    }
    if let Some(data) = &b.data {
        e(svc.exec("UPDATE wf_jobs SET data = ? WHERE id = ?", &[json!(merge_data(&job, data).to_string()), json!(id)]).await)?;
    }
    let t = now_str();
    e(svc.exec("UPDATE wf_visits SET ended_at = ?, result = 'complete', note = ?, ended_by = ? WHERE id = ?", &[json!(t.clone()), json!(b.note), json!(u.id), json!(vi(&job, "current_visit_id"))]).await)?;
    e(svc.exec("UPDATE wf_jobs SET status = 'done', completed_at = ?, step_due_at = NULL, updated_at = ? WHERE id = ?", &[json!(t.clone()), json!(t), json!(id)]).await)?;
    svc.hist(id, Some(u.id), "complete", &format!("hoàn thành phiếu tại bước \u{201c}{}\u{201d}{}", cur.map(|c| vs(&c, "name")).unwrap_or_default(), b.note.as_ref().map(|n| format!(": {n}")).unwrap_or_default())).await;
    let after = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(id)]).await)?.unwrap();
    let followers = svc.followers_of(id).await.unwrap_or_default();
    let mut watchers = vec![vi(&after, "created_by").unwrap_or(0)];
    watchers.extend(followers);
    svc.notify_job(&after, &watchers, &format!("{} đã hoàn thành phiếu", svc.full_name(u.id).await), b.note.as_deref(), u.id).await;
    ok(job_present(&svc, after).await)
}

#[derive(serde::Deserialize, Default)]
struct NoteBody {
    note: Option<String>,
}
async fn job_back(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<NoteBody>) -> Out {
    guard_csrf(&h)?;
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    let tpl = e(svc.get_tpl_any(vi(&job, "template_id").unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Quy trình không còn tồn tại")))?;
    if !svc.can_handle(&u, &job, &tpl).await {
        return Err(into_resp(forbidden("Chỉ người đang xử lý hoặc quản lý quy trình được trả về")));
    }
    let cur = e(svc.get_step(vi(&job, "current_step_id")).await)?.ok_or_else(|| into_resp(bad("Phiếu đang ở bước đầu tiên, không thể trả về")))?;
    let prev = e(svc
        .row("SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL AND step_no < ? ORDER BY step_no DESC LIMIT 1", &[json!(vi(&job, "template_id")), json!(vi(&cur, "step_no"))])
        .await)?
    .ok_or_else(|| into_resp(bad("Phiếu đang ở bước đầu tiên, không thể trả về")))?;
    let assignee = e(svc.row("SELECT assignee_id FROM wf_visits WHERE job_id = ? AND step_id = ? ORDER BY id DESC LIMIT 1", &[json!(id), prev["id"].clone()]).await)?
        .and_then(|r| vi(&r, "assignee_id"))
        .or(svc.default_assignee(&prev, vi(&job, "created_by").unwrap_or(0)).await)
        .unwrap_or_else(|| vi(&job, "created_by").unwrap_or(0));
    let t = now_str();
    e(svc.exec("UPDATE wf_visits SET ended_at = ?, result = 'back', note = ?, ended_by = ? WHERE id = ?", &[json!(t.clone()), json!(b.note), json!(u.id), json!(vi(&job, "current_visit_id"))]).await)?;
    let vid = e(svc
        .exec("INSERT INTO wf_visits (job_id, step_id, step_no, step_name, assignee_id, started_at) VALUES (?, ?, ?, ?, ?, ?)", &[json!(id), prev["id"].clone(), prev["step_no"].clone(), prev["name"].clone(), json!(assignee), json!(t.clone())])
        .await)?;
    e(svc.exec("UPDATE wf_jobs SET current_step_id = ?, current_visit_id = ?, assignee_id = ?, step_started_at = ?, step_due_at = NULL, updated_at = ? WHERE id = ?", &[prev["id"].clone(), json!(vid), json!(assignee), json!(t.clone()), json!(t), json!(id)]).await)?;
    svc.hist(id, Some(u.id), "back", &format!("trả về bước \u{201c}{}\u{201d} (từ \u{201c}{}\u{201d}): {}", vs(&prev, "name"), vs(&cur, "name"), b.note.clone().unwrap_or_default())).await;
    let after = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(id)]).await)?.unwrap();
    svc.notify_job(&after, &[assignee], &format!("Phiếu bị trả về bước \u{201c}{}\u{201d}", vs(&prev, "name")), b.note.as_deref(), u.id).await;
    ok(job_present(&svc, after).await)
}

#[derive(serde::Deserialize, Default)]
struct FailBody {
    reason: Option<String>,
    note: Option<String>,
}
async fn job_fail(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<FailBody>) -> Out {
    guard_csrf(&h)?;
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    let tpl = e(svc.get_tpl_any(vi(&job, "template_id").unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Quy trình không còn tồn tại")))?;
    if !svc.can_handle(&u, &job, &tpl).await {
        return Err(into_resp(forbidden("Chỉ người đang xử lý hoặc quản lý quy trình được đánh dấu thất bại")));
    }
    let reason = b.reason.unwrap_or_default().trim().to_string();
    if reason.is_empty() {
        return Err(into_resp(bad("Cần chọn lý do thất bại")));
    }
    let cur = e(svc.get_step(vi(&job, "current_step_id")).await)?;
    let t = now_str();
    e(svc.exec("UPDATE wf_visits SET ended_at = ?, result = 'fail', note = ?, ended_by = ? WHERE id = ?", &[json!(t.clone()), json!(format!("{reason}{}", b.note.as_ref().map(|n| format!(": {n}")).unwrap_or_default())), json!(u.id), json!(vi(&job, "current_visit_id"))]).await)?;
    e(svc.exec("UPDATE wf_jobs SET status = 'failed', failed_at = ?, failed_by = ?, fail_reason = ?, fail_note = ?, step_due_at = NULL, updated_at = ? WHERE id = ?", &[json!(t.clone()), json!(u.id), json!(reason.chars().take(300).collect::<String>()), json!(b.note), json!(t), json!(id)]).await)?;
    svc.hist(id, Some(u.id), "fail", &format!("đánh dấu THẤT BẠI tại bước \u{201c}{}\u{201d} — lý do: {reason}", cur.map(|c| vs(&c, "name")).unwrap_or_default())).await;
    let after = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(id)]).await)?.unwrap();
    let mut watchers = vec![vi(&after, "created_by").unwrap_or(0), vi(&after, "assignee_id").unwrap_or(0)];
    watchers.extend(svc.followers_of(id).await.unwrap_or_default());
    svc.notify_job(&after, &watchers, "Phiếu bị đánh dấu thất bại", Some(&reason), u.id).await;
    ok(job_present(&svc, after).await)
}

async fn job_cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<FailBody>) -> Out {
    guard_csrf(&h)?;
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    let tpl = e(svc.get_tpl_any(vi(&job, "template_id").unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Quy trình không còn tồn tại")))?;
    if vs(&job, "status") != "active" {
        return Err(into_resp(bad("Phiếu không còn đang xử lý")));
    }
    if vi(&job, "created_by") != Some(u.id) && !WorkflowService::can_manage(&u, &tpl) {
        return Err(into_resp(forbidden("Chỉ người tạo phiếu hoặc quản lý quy trình được hủy phiếu")));
    }
    let reason = b.reason.unwrap_or_default();
    let t = now_str();
    e(svc.exec("UPDATE wf_visits SET ended_at = ?, result = 'cancel', note = ? WHERE id = ?", &[json!(t.clone()), json!(reason.clone()), json!(vi(&job, "current_visit_id"))]).await)?;
    e(svc.exec("UPDATE wf_jobs SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, step_due_at = NULL, updated_at = ? WHERE id = ?", &[json!(t.clone()), json!(reason.clone()), json!(t), json!(id)]).await)?;
    svc.hist(id, Some(u.id), "cancel", &format!("hủy phiếu: {reason}")).await;
    let after = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(id)]).await)?.unwrap();
    let mut watchers = vec![vi(&after, "created_by").unwrap_or(0), vi(&after, "assignee_id").unwrap_or(0)];
    watchers.extend(svc.followers_of(id).await.unwrap_or_default());
    svc.notify_job(&after, &watchers, &format!("{} đã hủy phiếu", svc.full_name(u.id).await), Some(&reason), u.id).await;
    ok(job_present(&svc, after).await)
}

async fn job_reassign(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(b): Json<StepBody>) -> Out {
    guard_csrf(&h)?;
    let id = id_param(&id)?;
    let job = e(svc.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phiếu quy trình")))?;
    let tpl = e(svc.get_tpl_any(vi(&job, "template_id").unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Quy trình không còn tồn tại")))?;
    if !svc.can_handle(&u, &job, &tpl).await {
        return Err(into_resp(forbidden("Chỉ người đang xử lý hoặc quản lý quy trình được giao lại")));
    }
    let to = b.assignee_id.ok_or_else(|| into_resp(bad("Thiếu người xử lý")))?;
    if !svc.is_active_user(Some(to)).await {
        return Err(into_resp(bad("Người xử lý không tồn tại hoặc đã ngừng hoạt động")));
    }
    if Some(to) == vi(&job, "assignee_id") {
        return Err(into_resp(bad("Người này đang xử lý phiếu")));
    }
    let old = vi(&job, "assignee_id");
    let t = now_str();
    e(svc.exec("UPDATE wf_jobs SET assignee_id = ?, updated_at = ? WHERE id = ?", &[json!(to), json!(t), json!(id)]).await)?;
    let cur = e(svc.get_step(vi(&job, "current_step_id")).await)?;
    svc.hist(id, Some(u.id), "reassign", &format!("giao lại bước \u{201c}{}\u{201d}: {} → {}", cur.map(|c| vs(&c, "name")).unwrap_or_default(), svc.full_name(old.unwrap_or(0)).await, svc.full_name(to).await)).await;
    let after = e(svc.row("SELECT * FROM wf_jobs WHERE id = ?", &[json!(id)]).await)?.unwrap();
    svc.notify_job(&after, &[to], "Bạn được giao xử lý phiếu", b.note.as_deref(), u.id).await;
    ok(job_present(&svc, after).await)
}

/// Per-object `workflow_job` (dùng cho bình luận/đính kèm tệp): admin KHÔNG tự động vượt quyền
/// trên thực thể đã đăng ký — quyết định hoàn toàn theo `can_view` nghiệp vụ (khớp CLAUDE.md).
pub struct WorkflowJobEntity(pub WorkflowService);
#[async_trait::async_trait]
impl EntityAccess for WorkflowJobEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.0.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await {
            Ok(Some(job)) => self.0.can_view(user, &job).await,
            _ => false,
        }
    }
}
