//! Module **ĐỀ XUẤT – PHÊ DUYỆT** (Base Request) — bản port lõi sang Rust.
//!
//! Luồng: lập nháp → gửi (vật chất hóa luồng duyệt) → duyệt / từ chối / trả lại bổ sung →
//! gửi lại. Mỗi loại đề xuất có biểu mẫu trường động + danh sách bước duyệt (tuần tự /
//! song song / một-người-bất-kỳ), người duyệt resolve lúc gửi (quản lý trực tiếp, trưởng
//! phòng, lãnh đạo Ban, giám đốc, người/vai trò cụ thể, hoặc người đề xuất tự chọn).
//!
//! 4 tầng phân quyền như các module khác:
//!   1) per-request: requests.types.manage / requests.view_all (forbid_unless).
//!   2) data-scope phòng ban: managed_dept_ids trong visible_where/can_view.
//!   3) vai trò luồng: requester / approver / follower.
//!   4) per-object: entity "request" (file/comment) — admin KHÔNG vượt qua.
//!
//! Hoãn sang đợt sau (giữ đúng phạm vi lõi): SLA giờ, ủy quyền, điều kiện bước động,
//! bộ đếm số phiếu, nhãn, mẫu in Word, liên kết liên module, CSV/thống kê.

use crate::auth::{csrf_ok, err, forbid_unless, AuthUser};
use crate::AppState;
use async_trait::async_trait;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashSet;

pub const PERM_TYPES: &str = "requests.types.manage";
pub const PERM_VIEW_ALL: &str = "requests.view_all";
pub const PERM_INVALIDATE: &str = "requests.invalidate";

const FIELD_TYPES: &[&str] = &["text", "textarea", "number", "date", "select"];
const APPROVER_TYPES: &[&str] = &[
    "direct_manager",
    "dept_head",
    "dept_leader",
    "director",
    "user",
    "users",
    "role",
    "flexible",
];
const MODES: &[&str] = &["sequential", "parallel", "any"];

fn ise() -> Response {
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}

fn parse_json(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(Value::Null)
}

/// Chế độ mặc định của bước: role → một người bất kỳ; còn lại → tuần tự.
fn step_mode(s: &Value) -> String {
    let m = s.get("mode").and_then(Value::as_str).unwrap_or("");
    if MODES.contains(&m) {
        return m.to_string();
    }
    if s.get("approver_type").and_then(Value::as_str) == Some("role") {
        "any".into()
    } else {
        "sequential".into()
    }
}

fn step_key(s: &Value, i: usize) -> String {
    s.get("key")
        .and_then(Value::as_str)
        .filter(|k| !k.is_empty())
        .map(String::from)
        .unwrap_or_else(|| format!("idx{}", i + 1))
}

// ── Bản ghi ──────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow, Clone)]
pub struct ReqRow {
    pub id: i64,
    pub code: Option<String>,
    pub type_id: i64,
    pub type_name: Option<String>,
    pub fields: String,
    pub title: String,
    pub data: String,
    pub approver_choices: String,
    pub urgent: bool,
    pub requester_id: i64,
    pub department_id: Option<i64>,
    pub status: String,
    pub round: i32,
    pub current_step_id: Option<i64>,
    pub decided_note: Option<String>,
    pub created_by: Option<i64>,
}

fn req_cols() -> &'static str {
    "id, code, type_id, type_name, fields, title, data, approver_choices, urgent, \
     requester_id, department_id, status, round, current_step_id, decided_note, created_by"
}

#[derive(sqlx::FromRow, Clone)]
pub struct TypeRow {
    pub id: i64,
    pub name: String,
    pub group_name: Option<String>,
    pub description: Option<String>,
    pub fields: String,
    pub steps: String,
    pub is_active: bool,
    pub sort_order: i32,
}

#[derive(Clone)]
pub struct RequestService {
    pub pg: PgPool,
}

/// Một bước trong kế hoạch duyệt đã resolve người duyệt.
struct PlanItem {
    key: String,
    name: String,
    approver_type: String,
    mode: String,
    approvers: Vec<i64>,
}

impl RequestService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    pub async fn get(&self, id: i64) -> Result<Option<ReqRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM req_requests WHERE id = ?1 AND deleted_at IS NULL",
            req_cols()
        )))
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }

    pub async fn get_type(&self, id: i64) -> Result<Option<TypeRow>, sqlx::Error> {
        sqlx::query_as(
            "SELECT id, name, group_name, description, fields, steps, is_active, sort_order \
             FROM req_types WHERE id = ?1 AND deleted_at IS NULL",
        )
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }

    async fn is_active_user(&self, uid: i64) -> bool {
        sqlx::query_scalar::<_, bool>("SELECT is_active FROM users WHERE id = ?1")
            .bind(uid)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .unwrap_or(false)
    }

    async fn requester_dept(&self, uid: i64) -> Option<i64> {
        sqlx::query_scalar::<_, Option<i64>>("SELECT department_id FROM users WHERE id = ?1")
            .bind(uid)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .flatten()
    }

    async fn director_id(&self) -> Option<i64> {
        sqlx::query_scalar::<_, i64>(
            "SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id \
             JOIN roles r ON r.id = ur.role_id \
             WHERE r.code = 'director' AND u.is_active ORDER BY u.id LIMIT 1",
        )
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
    }

    async fn users_with_role(&self, code: &str) -> Vec<i64> {
        sqlx::query_scalar::<_, i64>(
            "SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id \
             JOIN roles r ON r.id = ur.role_id WHERE r.code = ?1 AND u.is_active ORDER BY u.id",
        )
        .bind(code)
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default()
    }

    async fn dept_person(&self, requester: i64, col: &str) -> Option<i64> {
        // col ∈ head_user_id | leader_user_id (an toàn: không nhận giá trị ngoài danh sách)
        let sql = format!(
            "SELECT d.{col} FROM users u JOIN departments d ON d.id = u.department_id WHERE u.id = ?1"
        );
        sqlx::query_scalar::<_, Option<i64>>(sqlx::AssertSqlSafe(sql))
            .bind(requester)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .flatten()
    }

    async fn direct_manager(&self, requester: i64) -> Option<i64> {
        sqlx::query_scalar::<_, Option<i64>>("SELECT manager_id FROM users WHERE id = ?1")
            .bind(requester)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .flatten()
    }

    pub async fn name_of(&self, uid: i64) -> String {
        sqlx::query_scalar::<_, String>("SELECT full_name FROM users WHERE id = ?1")
            .bind(uid)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .unwrap_or_else(|| format!("#{uid}"))
    }

    /// Resolve người duyệt của một bước cấu hình (chưa lọc trùng người đề xuất).
    async fn resolve_step(&self, s: &Value, key: &str, requester: i64, choices: &Value) -> Vec<i64> {
        let atype = s.get("approver_type").and_then(Value::as_str).unwrap_or("");
        let ids: Vec<i64> = match atype {
            "direct_manager" => self.direct_manager(requester).await.into_iter().collect(),
            "dept_head" => self
                .dept_person(requester, "head_user_id")
                .await
                .into_iter()
                .collect(),
            "dept_leader" => self
                .dept_person(requester, "leader_user_id")
                .await
                .into_iter()
                .collect(),
            "director" => self.director_id().await.into_iter().collect(),
            "user" => s
                .get("user_id")
                .and_then(Value::as_i64)
                .into_iter()
                .collect(),
            "users" => val_ids(s.get("user_ids")),
            "role" => {
                let code = s.get("role").and_then(Value::as_str).unwrap_or("");
                self.users_with_role(code).await
            }
            "flexible" => val_ids(choices.get(key)),
            _ => vec![],
        };
        // Lọc trùng + chỉ người còn hoạt động.
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for id in ids {
            if id > 0 && seen.insert(id) && self.is_active_user(id).await {
                out.push(id);
            }
        }
        out
    }

    /// Dựng kế hoạch duyệt: bỏ bước không có người duyệt, chuyển Giám đốc khi bước tự động
    /// không xác định được ai, bỏ người trùng người đề xuất, gộp bước liên tiếp trùng người duyệt.
    async fn build_plan(&self, steps: &Value, requester: i64, choices: &Value) -> Vec<PlanItem> {
        let empty = vec![];
        let arr = steps.as_array().unwrap_or(&empty);
        let mut plan: Vec<PlanItem> = Vec::new();
        let mut prev_key: Option<String> = None;
        for (i, s) in arr.iter().enumerate() {
            let key = step_key(s, i);
            let name = s
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("Bước duyệt")
                .to_string();
            let atype = s
                .get("approver_type")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let mode = step_mode(s);
            let mut ids = self.resolve_step(s, &key, requester, choices).await;
            if atype != "flexible" && ids.is_empty() {
                // Bước tự động không xác định được người duyệt → chuyển Giám đốc.
                if let Some(d) = self.director_id().await {
                    if self.is_active_user(d).await {
                        ids = vec![d];
                    }
                }
            }
            ids.retain(|x| *x != requester);
            if ids.is_empty() {
                continue; // bỏ bước không có người duyệt hợp lệ
            }
            let mut sorted = ids.clone();
            sorted.sort_unstable();
            let appr_key = sorted
                .iter()
                .map(|x| x.to_string())
                .collect::<Vec<_>>()
                .join(",");
            if prev_key.as_deref() == Some(appr_key.as_str()) {
                continue; // trùng người duyệt bước trước
            }
            prev_key = Some(appr_key);
            plan.push(PlanItem {
                key,
                name,
                approver_type: atype,
                mode,
                approvers: ids,
            });
        }
        plan
    }

    // ── Phân quyền xem ────────────────────────────────────────────────────────
    async fn is_follower(&self, rid: i64, uid: i64) -> bool {
        sqlx::query_scalar::<_, i64>(
            "SELECT 1 FROM req_followers WHERE request_id = ?1 AND user_id = ?2",
        )
        .bind(rid)
        .bind(uid)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
        .is_some()
    }

    async fn is_approver_any(&self, rid: i64, uid: i64) -> bool {
        sqlx::query_scalar::<_, i64>(
            "SELECT 1 FROM req_approvers WHERE request_id = ?1 AND (user_id = ?2 OR acted_by = ?2) LIMIT 1",
        )
        .bind(rid)
        .bind(uid)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
        .is_some()
    }

    pub async fn can_view(&self, user: &User, r: &ReqRow) -> bool {
        if r.requester_id == user.id || r.created_by == Some(user.id) {
            return true;
        }
        if r.status == "draft" {
            return user.is_admin;
        }
        if user.can(PERM_VIEW_ALL) {
            return true;
        }
        if self.is_follower(r.id, user.id).await || self.is_approver_any(r.id, user.id).await {
            return true;
        }
        if let Some(d) = r.department_id {
            if user.managed_dept_ids.contains(&d) {
                return true;
            }
        }
        false
    }

    /// Người duyệt đang chờ ở bước hiện tại (của chính user).
    async fn my_pending_approver(&self, r: &ReqRow, uid: i64) -> Option<i64> {
        let Some(sid) = r.current_step_id else {
            return None;
        };
        sqlx::query_scalar::<_, i64>(
            "SELECT a.id FROM req_approvers a JOIN req_steps s ON s.id = a.step_id \
             WHERE a.step_id = ?1 AND a.user_id = ?2 AND a.status = 'pending' AND s.status = 'pending' \
             LIMIT 1",
        )
        .bind(sid)
        .bind(uid)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
    }

    pub async fn watchers(&self, rid: i64) -> Vec<i64> {
        let mut out: Vec<i64> = sqlx::query_scalar(
            "SELECT requester_id FROM req_requests WHERE id = ?1",
        )
        .bind(rid)
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default();
        let fol: Vec<i64> =
            sqlx::query_scalar("SELECT user_id FROM req_followers WHERE request_id = ?1")
                .bind(rid)
                .fetch_all(&self.pg)
                .await
                .unwrap_or_default();
        let appr: Vec<i64> = sqlx::query_scalar(
            "SELECT DISTINCT user_id FROM req_approvers WHERE request_id = ?1 AND status <> 'queued'",
        )
        .bind(rid)
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default();
        out.extend(fol);
        out.extend(appr);
        out.sort_unstable();
        out.dedup();
        out
    }

    async fn hist(&self, rid: i64, uid: Option<i64>, action: &str, text: &str) {
        let t: String = text.chars().take(4000).collect();
        let _ = sqlx::query(
            "INSERT INTO req_history (request_id, user_id, action, text) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(rid)
        .bind(uid)
        .bind(action)
        .bind(&t)
        .execute(&self.pg)
        .await;
    }
}

fn val_ids(v: Option<&Value>) -> Vec<i64> {
    match v {
        Some(Value::Array(a)) => a.iter().filter_map(Value::as_i64).filter(|x| *x > 0).collect(),
        Some(Value::Number(n)) => n.as_i64().filter(|x| *x > 0).into_iter().collect(),
        _ => vec![],
    }
}

// ── Thực thể per-object ("request") ──────────────────────────────────────────
pub struct RequestEntity {
    svc: RequestService,
}
impl RequestEntity {
    pub fn new(svc: RequestService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for RequestEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await.ok().flatten() {
            Some(r) => self.svc.can_view(user, &r).await,
            None => false,
        }
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    // Đính kèm: người đề xuất khi nháp/trả lại/đang chờ, hoặc người duyệt của đề xuất.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let Some(r) = self.svc.get(id).await.ok().flatten() else {
            return false;
        };
        if !self.svc.can_view(user, &r).await {
            return false;
        }
        if user.is_admin {
            return true;
        }
        if r.requester_id == user.id {
            return matches!(r.status.as_str(), "draft" | "returned" | "pending");
        }
        self.svc.is_approver_any(r.id, user.id).await
    }
}

// ── Seed quyền + roleDefaults ────────────────────────────────────────────────
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let perms = [
        (PERM_TYPES, "Quản lý loại đề xuất (biểu mẫu, luồng duyệt)"),
        (PERM_VIEW_ALL, "Xem toàn bộ đề xuất của cơ quan"),
        (PERM_INVALIDATE, "Vô hiệu hóa đề xuất đã duyệt"),
    ];
    for (code, desc) in perms {
        sqlx::query(
            "INSERT INTO permissions (code, module, name, description) VALUES (?1, 'requests', ?2, ?3) \
             ON CONFLICT (code) DO NOTHING",
        )
        .bind(code)
        .bind(desc)
        .bind(desc)
        .execute(pg)
        .await?;
    }
    // roleDefaults (Node): director = tất cả; hr = quản lý loại.
    let grants: [(&str, &[&str]); 2] = [
        ("director", &[PERM_TYPES, PERM_VIEW_ALL, PERM_INVALIDATE]),
        ("hr", &[PERM_TYPES]),
    ];
    for (role_code, codes) in grants {
        for code in codes {
            sqlx::query(
                "INSERT INTO role_permissions (role_id, perm_code) \
                 SELECT r.id, ?1 FROM roles r WHERE r.code = ?2 ON CONFLICT DO NOTHING",
            )
            .bind(code)
            .bind(role_code)
            .execute(pg)
            .await?;
        }
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/requests", get(list).post(create))
        .route("/api/requests/counts", get(counts))
        .route("/api/requests/types", get(list_types).post(create_type))
        .route("/api/requests/types/seed-sample", post(seed_sample_type))
        .route("/api/requests/types/{tid}", get(type_detail))
        .route("/api/requests/{id}", get(detail).put(update).delete(delete_req))
        .route("/api/requests/{id}/submit", post(submit))
        .route("/api/requests/{id}/approve", post(approve))
        .route("/api/requests/{id}/reject", post(reject))
        .route("/api/requests/{id}/return", post(give_back))
        .route("/api/requests/{id}/cancel", post(cancel))
        .route("/api/requests/{id}/follow", post(follow).delete(unfollow))
}

fn require_csrf(headers: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(headers) {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"))
    }
}

async fn load_req(st: &AppState, user: &User, id: i64) -> Result<ReqRow, Response> {
    let Some(r) = st.requests.get(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy đề xuất"));
    };
    if !st.requests.can_view(user, &r).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem đề xuất này"));
    }
    Ok(r)
}

// ── LOẠI ĐỀ XUẤT ─────────────────────────────────────────────────────────────
fn type_json(t: &TypeRow) -> Value {
    json!({
        "id": t.id, "name": t.name, "group_name": t.group_name, "description": t.description,
        "fields": parse_json(&t.fields), "steps": parse_json(&t.steps),
        "is_active": t.is_active, "sort_order": t.sort_order,
    })
}

/// GET /api/requests/types — loại đang dùng (mọi người lập được); `?all=1` + quyền ⇒ cả loại ẩn.
async fn list_types(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<Response, Response> {
    let all = q.get("all").map(|v| v == "1").unwrap_or(false) && user.can(PERM_TYPES);
    let sql = if all {
        "SELECT id, name, group_name, description, fields, steps, is_active, sort_order \
         FROM req_types WHERE deleted_at IS NULL ORDER BY sort_order, id"
    } else {
        "SELECT id, name, group_name, description, fields, steps, is_active, sort_order \
         FROM req_types WHERE deleted_at IS NULL AND is_active ORDER BY sort_order, id"
    };
    let rows: Vec<TypeRow> = sqlx::query_as(sql).fetch_all(&st.pg).await.map_err(|_| ise())?;
    Ok(Json(json!({ "types": rows.iter().map(type_json).collect::<Vec<_>>() })).into_response())
}

async fn type_detail(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(tid): Path<i64>,
) -> Result<Response, Response> {
    let Some(t) = st.requests.get_type(tid).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy loại đề xuất"));
    };
    if !t.is_active && !user.can(PERM_TYPES) {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy loại đề xuất"));
    }
    Ok(Json(type_json(&t)).into_response())
}

#[derive(Deserialize)]
struct TypeReq {
    name: String,
    #[serde(default)]
    group_name: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    fields: Value,
    #[serde(default)]
    steps: Value,
    #[serde(default = "yes")]
    is_active: bool,
}
fn yes() -> bool {
    true
}

/// Chuẩn hóa + kiểm tra biểu mẫu/luồng duyệt của loại đề xuất.
fn norm_fields(v: &Value) -> Result<Value, Response> {
    let mut out = Vec::new();
    let mut keys = HashSet::new();
    if let Some(arr) = v.as_array() {
        for (i, f) in arr.iter().enumerate() {
            let key = f
                .get("key")
                .and_then(Value::as_str)
                .filter(|k| !k.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("f{}", i + 1));
            if !keys.insert(key.clone()) {
                return Err(err(StatusCode::BAD_REQUEST, "mã trường bị trùng"));
            }
            let ftype = f.get("type").and_then(Value::as_str).unwrap_or("text");
            if !FIELD_TYPES.contains(&ftype) {
                return Err(err(StatusCode::BAD_REQUEST, "loại trường không hợp lệ"));
            }
            let label = f.get("label").and_then(Value::as_str).unwrap_or(&key).to_string();
            let mut o = json!({
                "key": key, "label": label, "type": ftype,
                "required": f.get("required").and_then(Value::as_bool).unwrap_or(false),
            });
            if ftype == "select" {
                let opts: Vec<String> = f
                    .get("options")
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
                    .unwrap_or_default();
                o["options"] = json!(opts);
            }
            out.push(o);
        }
    }
    Ok(Value::Array(out))
}

fn norm_steps(v: &Value) -> Result<Value, Response> {
    let mut out = Vec::new();
    if let Some(arr) = v.as_array() {
        for (i, s) in arr.iter().enumerate() {
            let atype = s.get("approver_type").and_then(Value::as_str).unwrap_or("");
            if !APPROVER_TYPES.contains(&atype) {
                return Err(err(StatusCode::BAD_REQUEST, "loại người duyệt không hợp lệ"));
            }
            let key = step_key(s, i);
            let name = s.get("name").and_then(Value::as_str).unwrap_or("Bước duyệt").to_string();
            let mut o = json!({ "key": key, "name": name, "approver_type": atype, "mode": step_mode(s) });
            match atype {
                "user" => o["user_id"] = json!(s.get("user_id").and_then(Value::as_i64)),
                "users" | "flexible" => {
                    let field = if atype == "users" { "user_ids" } else { "candidates" };
                    o[field] = json!(val_ids(s.get(field)));
                }
                "role" => o["role"] = json!(s.get("role").and_then(Value::as_str).unwrap_or("")),
                _ => {}
            }
            out.push(o);
        }
    }
    if out.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "cần ít nhất một bước duyệt"));
    }
    Ok(Value::Array(out))
}

async fn create_type(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(b): Json<TypeReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    forbid_unless(&user, PERM_TYPES)?;
    let name = b.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 200 {
        return Err(err(StatusCode::BAD_REQUEST, "tên loại đề xuất bắt buộc, tối đa 200 ký tự"));
    }
    let fields = norm_fields(&b.fields)?;
    let steps = norm_steps(&b.steps)?;
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO req_types (name, group_name, description, fields, steps, is_active, \
            sort_order, created_by) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, \
            (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM req_types), ?7) RETURNING id",
    )
    .bind(&name)
    .bind(b.group_name.as_deref())
    .bind(b.description.as_deref())
    .bind(fields.to_string())
    .bind(steps.to_string())
    .bind(b.is_active)
    .bind(user.id)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "id": id })).into_response())
}

/// POST /api/requests/types/seed-sample — tạo nhanh 1 loại mẫu để demo (cần quyền quản lý loại).
async fn seed_sample_type(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    forbid_unless(&user, PERM_TYPES)?;
    let exists: Option<i64> =
        sqlx::query_scalar("SELECT id FROM req_types WHERE name = ?1 AND deleted_at IS NULL")
            .bind("Đề xuất mua sắm văn phòng phẩm")
            .fetch_optional(&st.pg)
            .await
            .map_err(|_| ise())?;
    if let Some(id) = exists {
        return Ok(Json(json!({ "id": id, "created": false })).into_response());
    }
    let fields = json!([
        { "key": "amount", "label": "Số tiền dự kiến (đồng)", "type": "number", "required": true },
        { "key": "items", "label": "Danh mục cần mua", "type": "textarea", "required": true },
        { "key": "reason", "label": "Lý do / mục đích", "type": "textarea", "required": false },
    ]);
    // Bước 1: Trưởng phòng người đề xuất (không có → chuyển Giám đốc). Bước 2: Giám đốc duyệt.
    let steps = json!([
        { "key": "s1", "name": "Trưởng phòng duyệt", "approver_type": "dept_head", "mode": "sequential" },
        { "key": "s2", "name": "Giám đốc phê duyệt", "approver_type": "director", "mode": "sequential" },
    ]);
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO req_types (name, group_name, description, fields, steps, is_active, \
            sort_order, created_by) \
         VALUES (?1, 'Hành chính', ?2, ?3, ?4, TRUE, \
            (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM req_types), ?5) RETURNING id",
    )
    .bind("Đề xuất mua sắm văn phòng phẩm")
    .bind("Mẫu demo: mua sắm VPP, duyệt 2 bước (Trưởng phòng → Giám đốc).")
    .bind(fields.to_string())
    .bind(steps.to_string())
    .bind(user.id)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "id": id, "created": true })).into_response())
}

// ── DANH SÁCH ────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow)]
struct ListRow {
    id: i64,
    code: Option<String>,
    title: String,
    type_name: Option<String>,
    status: String,
    urgent: bool,
    requester_id: i64,
    requester_name: Option<String>,
    department_name: Option<String>,
    step_name: Option<String>,
    current_approvers: Option<String>,
    submitted_at: Option<String>,
    comment_count: i64,
}

fn list_select() -> String {
    format!(
        "SELECT r.id, r.code, r.title, r.type_name, r.status, r.urgent, r.requester_id, \
            u.full_name AS requester_name, d.name AS department_name, \
            s.name AS step_name, \
            (SELECT group_concat(ua.full_name, ', ') FROM req_approvers a \
                JOIN users ua ON ua.id = a.user_id \
                WHERE a.step_id = r.current_step_id AND a.status = 'pending') AS current_approvers, \
            r.submitted_at AS submitted_at, \
            (SELECT count(*) FROM comments c WHERE c.entity = 'request' AND c.entity_id = r.id \
                AND c.deleted_at IS NULL) AS comment_count \
         FROM req_requests r \
         LEFT JOIN users u ON u.id = r.requester_id \
         LEFT JOIN departments d ON d.id = r.department_id \
         LEFT JOIN req_steps s ON s.id = r.current_step_id"
    )
}

/// Điều kiện WHERE phạm vi xem (?1 = uid, ?2 = managed_dept_ids[]). viewAll ⇒ thấy mọi đề xuất
/// đã gửi + nháp của mình.
/// "(1,2,3)" từ danh sách id; rỗng → "(-1)" (không khớp gì) để SQL vẫn hợp lệ.
/// Inline số nguyên an toàn (không phải chuỗi người dùng) vì sqlx-sqlite không bind mảng.
fn in_list(ids: &[i64]) -> String {
    if ids.is_empty() {
        return "(-1)".into();
    }
    let parts: Vec<String> = ids.iter().map(|x| x.to_string()).collect();
    format!("({})", parts.join(","))
}

fn visible_where(user: &User) -> String {
    let uid = user.id;
    let depts = in_list(&user.managed_dept_ids);
    let va = if user.is_admin || user.can(PERM_VIEW_ALL) {
        "r.status <> 'draft'"
    } else {
        "FALSE"
    };
    format!(
        "r.deleted_at IS NULL AND (r.requester_id = {uid} OR {va} OR (r.status <> 'draft' AND ( \
            EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = {uid}) \
            OR EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = r.id \
                AND (a.user_id = {uid} OR a.acted_by = {uid})) \
            OR r.department_id IN {depts})))"
    )
}

async fn list(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<Response, Response> {
    let uid = user.id;
    let mut where_sql = visible_where(&user);
    match q.get("scope").map(String::as_str) {
        Some("mine") => where_sql.push_str(&format!(" AND r.requester_id = {uid}")),
        Some("draft") => {
            where_sql.push_str(&format!(" AND r.requester_id = {uid} AND r.status = 'draft'"))
        }
        Some("todo") => where_sql.push_str(&format!(
            " AND r.status = 'pending' AND EXISTS (SELECT 1 FROM req_approvers a \
              WHERE a.step_id = r.current_step_id AND a.user_id = {uid} AND a.status = 'pending')"
        )),
        Some("follow") => where_sql.push_str(&format!(
            " AND EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = {uid})"
        )),
        _ => {}
    }
    let sql = format!(
        "{} WHERE {} ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'returned' THEN 1 \
         WHEN 'draft' THEN 2 ELSE 3 END, r.urgent DESC, \
         COALESCE(r.submitted_at, r.created_at) DESC, r.id DESC LIMIT 500",
        list_select(),
        where_sql
    );
    let rows: Vec<ListRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .fetch_all(&st.pg)
        .await
        .map_err(|_| ise())?;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.id, "code": r.code, "title": r.title, "type_name": r.type_name,
                "status": r.status, "urgent": r.urgent, "requester_id": r.requester_id,
                "requester_name": r.requester_name, "department_name": r.department_name,
                "step_name": r.step_name, "current_approvers": r.current_approvers,
                "submitted_at": r.submitted_at, "comment_count": r.comment_count,
            })
        })
        .collect();
    Ok(Json(json!({ "requests": out })).into_response())
}

async fn counts(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Response, Response> {
    let uid = user.id;
    let base = visible_where(&user);
    let scopes = [
        ("todo", format!("{base} AND r.status = 'pending' AND EXISTS (SELECT 1 FROM req_approvers a WHERE a.step_id = r.current_step_id AND a.user_id = {uid} AND a.status = 'pending')")),
        ("mine", format!("{base} AND r.requester_id = {uid} AND r.status IN ('pending','returned')")),
        ("draft", format!("{base} AND r.requester_id = {uid} AND r.status = 'draft'")),
        ("follow", format!("{base} AND EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = {uid})")),
    ];
    let mut out = Map::new();
    for (name, w) in scopes {
        let sql = format!("SELECT count(*) FROM req_requests r WHERE {w}");
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .fetch_one(&st.pg)
            .await
            .map_err(|_| ise())?;
        out.insert(name.to_string(), json!(n));
    }
    Ok(Json(Value::Object(out)).into_response())
}

// ── TẠO / SỬA NHÁP ───────────────────────────────────────────────────────────
#[derive(Deserialize)]
struct CreateReq {
    type_id: i64,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    data: Value,
    #[serde(default)]
    urgent: bool,
    #[serde(default)]
    followers: Vec<i64>,
}

async fn create(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(b): Json<CreateReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let Some(t) = st.requests.get_type(b.type_id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::BAD_REQUEST, "loại đề xuất không tồn tại"));
    };
    if !t.is_active {
        return Err(err(StatusCode::BAD_REQUEST, "loại đề xuất đã ngừng sử dụng"));
    }
    let title = b
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .unwrap_or_else(|| t.name.clone());
    let data = if b.data.is_object() { b.data.clone() } else { json!({}) };
    let dept = st.requests.requester_dept(user.id).await;
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO req_requests (type_id, type_name, fields, title, data, urgent, \
            requester_id, department_id, status, created_by) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'draft', ?7) RETURNING id",
    )
    .bind(t.id)
    .bind(&t.name)
    .bind(&t.fields)
    .bind(&title)
    .bind(data.to_string())
    .bind(b.urgent)
    .bind(user.id)
    .bind(dept)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    for uid in b.followers.iter().copied().filter(|x| *x > 0 && *x != user.id).collect::<HashSet<_>>() {
        let _ = sqlx::query("INSERT INTO req_followers (request_id, user_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING")
            .bind(id)
            .bind(uid)
            .execute(&st.pg)
            .await;
    }
    st.requests.hist(id, Some(user.id), "create", "lập đề xuất (nháp)").await;
    Ok(Json(json!({ "id": id })).into_response())
}

#[derive(Deserialize)]
struct UpdateReq {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    data: Option<Value>,
    #[serde(default)]
    urgent: Option<bool>,
}

async fn update(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(b): Json<UpdateReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    if r.requester_id != user.id && !user.is_admin {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người đề xuất được sửa"));
    }
    if !matches!(r.status.as_str(), "draft" | "returned") {
        return Err(err(StatusCode::BAD_REQUEST, "chỉ sửa được khi ở trạng thái nháp / trả lại"));
    }
    if let Some(tt) = b.title.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let _ = sqlx::query("UPDATE req_requests SET title = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
            .bind(id)
            .bind(tt)
            .execute(&st.pg)
            .await;
    }
    if let Some(d) = &b.data {
        if d.is_object() {
            let _ = sqlx::query("UPDATE req_requests SET data = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
                .bind(id)
                .bind(d.to_string())
                .execute(&st.pg)
                .await;
        }
    }
    if let Some(u) = b.urgent {
        let _ = sqlx::query("UPDATE req_requests SET urgent = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
            .bind(id)
            .bind(u)
            .execute(&st.pg)
            .await;
    }
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn delete_req(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    if r.requester_id != user.id && !user.is_admin {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người đề xuất được xóa"));
    }
    if r.status != "draft" {
        return Err(err(StatusCode::BAD_REQUEST, "chỉ xóa được đề xuất nháp (đã gửi thì hủy)"));
    }
    let _ = sqlx::query("UPDATE req_requests SET deleted_at = datetime('now','localtime') WHERE id = ?1")
        .bind(id)
        .execute(&st.pg)
        .await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── Validate dữ liệu biểu mẫu khi gửi ────────────────────────────────────────
fn validate_data(fields: &Value, data: &Value) -> Result<Value, String> {
    let empty = vec![];
    let farr = fields.as_array().unwrap_or(&empty);
    let din = data.as_object().cloned().unwrap_or_default();
    let mut out = Map::new();
    for f in farr {
        let key = f.get("key").and_then(Value::as_str).unwrap_or("");
        let label = f.get("label").and_then(Value::as_str).unwrap_or(key);
        let ftype = f.get("type").and_then(Value::as_str).unwrap_or("text");
        let required = f.get("required").and_then(Value::as_bool).unwrap_or(false);
        let v = din.get(key);
        let is_empty = match v {
            None | Some(Value::Null) => true,
            Some(Value::String(s)) => s.trim().is_empty(),
            _ => false,
        };
        if required && is_empty {
            return Err(format!("“{label}” bắt buộc nhập"));
        }
        if is_empty {
            continue;
        }
        let v = v.unwrap();
        if ftype == "select" {
            let sv = v.as_str().unwrap_or("");
            let ok = f
                .get("options")
                .and_then(Value::as_array)
                .map(|a| a.iter().any(|o| o.as_str() == Some(sv)))
                .unwrap_or(false);
            if !ok {
                return Err(format!("“{label}”: giá trị không hợp lệ"));
            }
        }
        out.insert(key.to_string(), v.clone());
    }
    Ok(Value::Object(out))
}

// ── GỬI ĐỀ XUẤT ──────────────────────────────────────────────────────────────
async fn submit(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    if r.requester_id != user.id && !user.is_admin {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người đề xuất được gửi"));
    }
    if !matches!(r.status.as_str(), "draft" | "returned") {
        return Err(err(StatusCode::BAD_REQUEST, "đề xuất không ở trạng thái nháp / trả lại"));
    }
    let Some(t) = st.requests.get_type(r.type_id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::BAD_REQUEST, "loại đề xuất đã bị xóa"));
    };
    if !t.is_active {
        return Err(err(StatusCode::BAD_REQUEST, "loại đề xuất đã ngừng sử dụng"));
    }
    let tfields = parse_json(&t.fields);
    let data = validate_data(&tfields, &parse_json(&r.data))
        .map_err(|e| err(StatusCode::BAD_REQUEST, &e))?;
    let choices = parse_json(&r.approver_choices);
    let tsteps = parse_json(&t.steps);
    let plan = st.requests.build_plan(&tsteps, r.requester_id, &choices).await;

    let round = r.round + 1;
    // Cấp mã lần gửi đầu.
    let mut code = r.code.clone();
    if code.is_none() {
        let yr: i32 = sqlx::query_scalar("SELECT CAST(strftime('%Y','now','localtime') AS INTEGER)")
            .fetch_one(&st.pg)
            .await
            .map_err(|_| ise())?;
        let seq: i32 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(code_seq), 0) + 1 FROM req_requests WHERE code_year = ?1",
        )
        .bind(yr)
        .fetch_one(&st.pg)
        .await
        .map_err(|_| ise())?;
        code = Some(format!("ĐX-{yr}-{seq:04}"));
        let _ = sqlx::query(
            "UPDATE req_requests SET code = ?2, code_year = ?3, code_seq = ?4 WHERE id = ?1",
        )
        .bind(id)
        .bind(code.as_deref())
        .bind(yr)
        .bind(seq)
        .execute(&st.pg)
        .await;
    }
    // Chụp lại biểu mẫu + dữ liệu đã validate, nâng vòng duyệt.
    let _ = sqlx::query(
        "UPDATE req_requests SET fields = ?2, type_name = ?3, data = ?4, round = ?5, \
            submitted_at = datetime('now','localtime'), updated_at = datetime('now','localtime'), decided_at = NULL, decided_note = NULL \
         WHERE id = ?1",
    )
    .bind(id)
    .bind(t.fields.clone())
    .bind(&t.name)
    .bind(data.to_string())
    .bind(round)
    .execute(&st.pg)
    .await;

    // Vật chất hóa các bước + người duyệt.
    for (i, p) in plan.iter().enumerate() {
        let step_no = (i + 1) as i32;
        let (sid,): (i64,) = sqlx::query_as(
            "INSERT INTO req_steps (request_id, round, step_no, name, approver_type, step_key, \
                mode, status) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'waiting') RETURNING id",
        )
        .bind(id)
        .bind(round)
        .bind(step_no)
        .bind(&p.name)
        .bind(&p.approver_type)
        .bind(&p.key)
        .bind(&p.mode)
        .fetch_one(&st.pg)
        .await
        .map_err(|_| ise())?;
        insert_approvers(&st.pg, sid, id, &p.approvers, &p.mode).await;
    }

    let action = if r.status == "returned" { "resubmit" } else { "submit" };
    let note = if r.status == "returned" {
        format!("gửi lại đề xuất (vòng duyệt {round})")
    } else {
        "gửi đề xuất".to_string()
    };
    st.requests.hist(id, Some(user.id), action, &note).await;

    // Kích hoạt bước đầu; không có bước nào → duyệt tự động.
    let activated = activate_next(&st.pg, id, round, 0).await.map_err(|_| ise())?;
    if !activated {
        st.requests
            .hist(id, None, "auto_approve", "đề xuất được duyệt tự động (không có bước duyệt áp dụng)")
            .await;
    }
    let after = st.requests.get(id).await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "code": code, "status": after.map(|x| x.status) })).into_response())
}

/// Thêm người duyệt vào bước theo chế độ (tuần tự: người đầu pending, còn lại queued).
async fn insert_approvers(pg: &PgPool, step_id: i64, rid: i64, ids: &[i64], mode: &str) {
    for (i, uid) in ids.iter().enumerate() {
        let grp = if mode == "any" { 1 } else { (i + 1) as i32 };
        let status = if mode == "sequential" && i > 0 { "queued" } else { "pending" };
        let _ = sqlx::query(
            "INSERT INTO req_approvers (step_id, request_id, user_id, grp, kind, status) \
             VALUES (?1, ?2, ?3, ?4, 'auto', ?5)",
        )
        .bind(step_id)
        .bind(rid)
        .bind(uid)
        .bind(grp)
        .bind(status)
        .execute(pg)
        .await;
    }
}

/// Kích hoạt bước chờ kế tiếp; hết bước → duyệt. Trả về true nếu đã kích hoạt một bước.
async fn activate_next(pg: &PgPool, rid: i64, round: i32, after_step_no: i32) -> Result<bool, sqlx::Error> {
    let next: Option<(i64, i32)> = sqlx::query_as(
        "SELECT id, step_no FROM req_steps WHERE request_id = ?1 AND round = ?2 \
         AND status = 'waiting' AND step_no > ?3 ORDER BY step_no LIMIT 1",
    )
    .bind(rid)
    .bind(round)
    .bind(after_step_no)
    .fetch_optional(pg)
    .await?;
    match next {
        None => {
            sqlx::query(
                "UPDATE req_requests SET status = 'approved', current_step_id = NULL, \
                 decided_at = datetime('now','localtime'), updated_at = datetime('now','localtime') WHERE id = ?1",
            )
            .bind(rid)
            .execute(pg)
            .await?;
            Ok(false)
        }
        Some((sid, _)) => {
            sqlx::query("UPDATE req_steps SET status = 'pending', activated_at = datetime('now','localtime') WHERE id = ?1")
                .bind(sid)
                .execute(pg)
                .await?;
            sqlx::query(
                "UPDATE req_requests SET status = 'pending', current_step_id = ?2, updated_at = datetime('now','localtime') WHERE id = ?1",
            )
            .bind(rid)
            .bind(sid)
            .execute(pg)
            .await?;
            Ok(true)
        }
    }
}

// ── DUYỆT / TỪ CHỐI / TRẢ LẠI ────────────────────────────────────────────────
#[derive(Deserialize)]
struct ActReq {
    #[serde(default)]
    note: Option<String>,
}

/// Kiểm tra & lấy dòng người duyệt đang chờ của user ở bước hiện tại.
async fn require_actor(st: &AppState, r: &ReqRow, uid: i64) -> Result<(i64, i64, i32, String), Response> {
    if r.status != "pending" {
        return Err(err(StatusCode::BAD_REQUEST, "đề xuất không ở trạng thái chờ duyệt"));
    }
    let Some(row_id) = st.requests.my_pending_approver(r, uid).await else {
        return Err(err(StatusCode::FORBIDDEN, "bạn không phải người duyệt ở bước hiện tại (hoặc chưa đến lượt)"));
    };
    let sid = r.current_step_id.unwrap();
    let (grp, step_no, step_name): (i32, i32, String) = sqlx::query_as(
        "SELECT a.grp, s.step_no, s.name FROM req_approvers a JOIN req_steps s ON s.id = a.step_id WHERE a.id = ?1",
    )
    .bind(row_id)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    let _ = sid;
    Ok((row_id, grp as i64, step_no, step_name))
}

async fn approve(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(b): Json<ActReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    let (row_id, grp, step_no, step_name) = require_actor(&st, &r, user.id).await?;
    let sid = r.current_step_id.unwrap();
    let note = b.note.as_deref().unwrap_or("");

    sqlx::query("UPDATE req_approvers SET status = 'approved', note = ?2, acted_at = datetime('now','localtime'), acted_by = ?3 WHERE id = ?1")
        .bind(row_id)
        .bind(if note.is_empty() { None } else { Some(note) })
        .bind(user.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    // Chế độ "một người bất kỳ": người cùng nhóm không cần duyệt nữa.
    sqlx::query("UPDATE req_approvers SET status = 'skipped', acted_at = datetime('now','localtime') WHERE step_id = ?1 AND grp = ?2 AND status = 'pending'")
        .bind(sid)
        .bind(grp as i32)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.requests
        .hist(id, Some(user.id), "approve", &format!("duyệt bước {step_no} “{step_name}”{}", if note.is_empty() { String::new() } else { format!(": {note}") }))
        .await;

    // Còn người phải duyệt ở bước này?
    let remaining: i64 = sqlx::query_scalar("SELECT count(*) FROM req_approvers WHERE step_id = ?1 AND status = 'pending'")
        .bind(sid)
        .fetch_one(&st.pg)
        .await
        .map_err(|_| ise())?;
    if remaining > 0 {
        return Ok(Json(json!({ "ok": true, "step_done": false })).into_response());
    }
    // Tuần tự: chuyển lượt cho người kế tiếp (bỏ qua người đã khóa).
    if promote_queued(&st.pg, sid).await.map_err(|_| ise())? {
        return Ok(Json(json!({ "ok": true, "step_done": false, "next_turn": true })).into_response());
    }
    // Bước xong → kích hoạt bước sau hoặc kết thúc.
    sqlx::query("UPDATE req_steps SET status = 'approved', decided_at = datetime('now','localtime') WHERE id = ?1")
        .bind(sid)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    let more = activate_next(&st.pg, id, r.round, step_no).await.map_err(|_| ise())?;
    if !more {
        st.requests.hist(id, None, "approved", "đề xuất đã được phê duyệt").await;
    }
    Ok(Json(json!({ "ok": true, "step_done": true, "final": !more })).into_response())
}

/// Chuyển lượt cho người kế tiếp đang chờ (queued) trong bước tuần tự. Trả về true nếu có.
async fn promote_queued(pg: &PgPool, step_id: i64) -> Result<bool, sqlx::Error> {
    loop {
        let q: Option<(i64, i64)> = sqlx::query_as(
            "SELECT id, user_id FROM req_approvers WHERE step_id = ?1 AND status = 'queued' ORDER BY grp, id LIMIT 1",
        )
        .bind(step_id)
        .fetch_optional(pg)
        .await?;
        let Some((aid, uid)) = q else {
            return Ok(false);
        };
        let active: bool = sqlx::query_scalar("SELECT is_active FROM users WHERE id = ?1")
            .bind(uid)
            .fetch_optional(pg)
            .await?
            .unwrap_or(false);
        if !active {
            sqlx::query("UPDATE req_approvers SET status = 'skipped', acted_at = datetime('now','localtime') WHERE id = ?1")
                .bind(aid)
                .execute(pg)
                .await?;
            continue;
        }
        sqlx::query("UPDATE req_approvers SET status = 'pending' WHERE id = ?1")
            .bind(aid)
            .execute(pg)
            .await?;
        return Ok(true);
    }
}

/// Đóng vòng duyệt hiện tại (từ chối / trả lại): chốt bước, bỏ các lượt còn chờ, hủy bước sau.
async fn close_round(pg: &PgPool, rid: i64, round: i32, step_id: i64, step_status: &str) {
    let _ = sqlx::query("UPDATE req_steps SET status = ?2, decided_at = datetime('now','localtime') WHERE id = ?1")
        .bind(step_id)
        .bind(step_status)
        .execute(pg)
        .await;
    let _ = sqlx::query("UPDATE req_approvers SET status = 'skipped', acted_at = datetime('now','localtime') WHERE step_id = ?1 AND status IN ('pending','queued')")
        .bind(step_id)
        .execute(pg)
        .await;
    let _ = sqlx::query("UPDATE req_steps SET status = 'cancelled' WHERE request_id = ?1 AND round = ?2 AND status = 'waiting'")
        .bind(rid)
        .bind(round)
        .execute(pg)
        .await;
}

async fn reject(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(b): Json<ActReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    let (row_id, _grp, step_no, step_name) = require_actor(&st, &r, user.id).await?;
    let note = b.note.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let Some(note) = note else {
        return Err(err(StatusCode::BAD_REQUEST, "cần nêu lý do từ chối"));
    };
    let sid = r.current_step_id.unwrap();
    sqlx::query("UPDATE req_approvers SET status = 'rejected', note = ?2, acted_at = datetime('now','localtime'), acted_by = ?3 WHERE id = ?1")
        .bind(row_id)
        .bind(note)
        .bind(user.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    close_round(&st.pg, id, r.round, sid, "rejected").await;
    sqlx::query("UPDATE req_requests SET status = 'rejected', current_step_id = NULL, decided_at = datetime('now','localtime'), decided_note = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(id)
        .bind(note)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.requests
        .hist(id, Some(user.id), "reject", &format!("từ chối tại bước {step_no} “{step_name}”: {note}"))
        .await;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn give_back(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(b): Json<ActReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    let (row_id, _grp, step_no, step_name) = require_actor(&st, &r, user.id).await?;
    let note = b.note.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let Some(note) = note else {
        return Err(err(StatusCode::BAD_REQUEST, "cần nêu nội dung cần bổ sung"));
    };
    let sid = r.current_step_id.unwrap();
    sqlx::query("UPDATE req_approvers SET status = 'returned', note = ?2, acted_at = datetime('now','localtime'), acted_by = ?3 WHERE id = ?1")
        .bind(row_id)
        .bind(note)
        .bind(user.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    close_round(&st.pg, id, r.round, sid, "returned").await;
    sqlx::query("UPDATE req_requests SET status = 'returned', current_step_id = NULL, decided_note = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(id)
        .bind(note)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.requests
        .hist(id, Some(user.id), "return", &format!("trả lại bổ sung tại bước {step_no} “{step_name}”: {note}"))
        .await;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn cancel(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(b): Json<ActReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let r = load_req(&st, &user, id).await?;
    if r.requester_id != user.id && !user.is_admin {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người đề xuất được hủy"));
    }
    if !matches!(r.status.as_str(), "draft" | "pending" | "returned") {
        return Err(err(StatusCode::BAD_REQUEST, "đề xuất đã kết thúc, không thể hủy"));
    }
    if let Some(sid) = r.current_step_id {
        close_round(&st.pg, id, r.round, sid, "cancelled").await;
    }
    let note = b.note.as_deref().unwrap_or("");
    sqlx::query("UPDATE req_requests SET status = 'cancelled', current_step_id = NULL, decided_at = datetime('now','localtime'), decided_note = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(id)
        .bind(if note.is_empty() { None } else { Some(note) })
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.requests.hist(id, Some(user.id), "cancel", &format!("hủy đề xuất{}", if note.is_empty() { String::new() } else { format!(": {note}") })).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── THEO DÕI ─────────────────────────────────────────────────────────────────
async fn follow(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let _ = load_req(&st, &user, id).await?;
    let _ = sqlx::query("INSERT INTO req_followers (request_id, user_id) VALUES (?1, ?2) ON CONFLICT DO NOTHING")
        .bind(id)
        .bind(user.id)
        .execute(&st.pg)
        .await;
    Ok(Json(json!({ "ok": true, "following": true })).into_response())
}

async fn unfollow(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let _ = sqlx::query("DELETE FROM req_followers WHERE request_id = ?1 AND user_id = ?2")
        .bind(id)
        .bind(user.id)
        .execute(&st.pg)
        .await;
    Ok(Json(json!({ "ok": true, "following": false })).into_response())
}

// ── CHI TIẾT ─────────────────────────────────────────────────────────────────
async fn detail(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    let r = load_req(&st, &user, id).await?;
    // Các bước của vòng duyệt hiện tại + người duyệt.
    let steps: Vec<(i64, i32, String, String, String, Option<String>, Option<String>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT s.id, s.step_no, s.name, s.status, s.mode, \
                (SELECT group_concat(u.full_name, ', ') FROM req_approvers a \
                    JOIN users u ON u.id = a.user_id WHERE a.step_id = s.id) AS approver_names, \
                (SELECT group_concat(u.full_name, ', ') FROM req_approvers a \
                    JOIN users u ON u.id = a.user_id WHERE a.step_id = s.id AND a.status = 'pending') AS pending_names, \
                s.decided_at AS decided_at \
             FROM req_steps s WHERE s.request_id = ?1 AND s.round = ?2 ORDER BY s.step_no"
        )))
        .bind(id)
        .bind(r.round)
        .fetch_all(&st.pg)
        .await
        .map_err(|_| ise())?;
    let steps_json: Vec<Value> = steps
        .into_iter()
        .map(|(sid, no, name, status, mode, appr, pend, decided)| {
            json!({ "id": sid, "step_no": no, "name": name, "status": status, "mode": mode,
                "approver_names": appr, "pending_names": pend, "decided_at": decided })
        })
        .collect();

    let hist: Vec<(Option<String>, Option<String>, Option<String>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT h.created_at AS created_at, \
                (SELECT full_name FROM users WHERE id = h.user_id) AS user_name, \
                h.action, h.text FROM req_history h WHERE h.request_id = ?1 ORDER BY h.id"
        )))
        .bind(id)
        .fetch_all(&st.pg)
        .await
        .map_err(|_| ise())?;
    let hist_json: Vec<Value> = hist
        .into_iter()
        .map(|(at, who, action, text)| json!({ "created_at": at, "user_name": who, "action": action, "text": text }))
        .collect();

    let requester_name = st.requests.name_of(r.requester_id).await;
    let can_act = st.requests.my_pending_approver(&r, user.id).await.is_some();
    let can_edit = (r.requester_id == user.id || user.is_admin) && matches!(r.status.as_str(), "draft" | "returned");
    let can_cancel = (r.requester_id == user.id || user.is_admin) && matches!(r.status.as_str(), "draft" | "pending" | "returned");
    let following = st.requests.is_follower(id, user.id).await;

    Ok(Json(json!({
        "id": r.id, "code": r.code, "type_id": r.type_id, "type_name": r.type_name,
        "title": r.title, "status": r.status, "urgent": r.urgent, "round": r.round,
        "requester_id": r.requester_id, "requester_name": requester_name,
        "decided_note": r.decided_note,
        "fields": parse_json(&r.fields), "data": parse_json(&r.data),
        "steps": steps_json, "history": hist_json,
        "perm": { "act": can_act, "edit": can_edit, "cancel": can_cancel, "following": following },
    }))
    .into_response())
}
