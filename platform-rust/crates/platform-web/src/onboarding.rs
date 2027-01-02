//! onboarding — Hội nhập – nghỉ việc (`/api/onboarding/*`), khớp `server/modules/onboarding`.
//! Bảng `ob_*` (migration 0025). Nền ("Clone Base") sở hữu `main.rs`: thêm `mod onboarding;`, gọi
//! `onboarding::seed_perms(&db)` + `onboarding::seed_templates(&db)` lúc khởi động, `.merge(onboarding::routes())`.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `User::can(onboarding.manage)`; (2) per-object — `can_view`
//! (nhân sự của quy trình / người khởi tạo / quản lý trực tiếp / người phụ trách đầu mục / người quản lý phòng),
//! `can_manage_process` (người có quyền quản lý hoặc người khởi tạo). Admin KHÔNG vượt quyền này — admin chỉ có
//! quyền qua `User::can` (perms chứa "*").
//!
//! Đồng bộ đầu mục theo công việc liên kết làm bằng `reconcile()` — đối soát trực tiếp khi mở quy
//! trình — chứ KHÔNG nghe sự kiện `task.status` như bản Node. Cố ý: người dùng chỉ thấy đầu mục khi
//! mở quy trình, nên đối soát tại chỗ đó cho kết quả giống hệt mà không phải nuôi thêm một đường
//! đồng bộ nền có thể lệch. Đánh đổi: bảng đếm ở nơi khác có thể chậm một nhịp.
//! Đầu mục `form` (khai báo thông tin cá nhân) đi qua `HrmService` để tạo đề xuất cập nhật hồ sơ chờ duyệt.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::hrm::HrmService;
use crate::auth::{csrf_ok, err, AuthUser};
use crate::node_compat::csv_response;
use crate::tables_svc::{all, count, insert_id, now_ts, one, run, vi, vs, P};
use crate::tasks::{NewTask, TaskService};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use std::collections::HashMap;

const MANAGE: &str = "onboarding.manage";
const KINDS: &[(&str, &str)] = &[("onboard", "Hội nhập"), ("offboard", "Nghỉ việc, chuyển công tác")];
const KIND_PREFIX: &[(&str, &str)] = &[("onboard", "Hội nhập"), ("offboard", "Nghỉ việc")];
const OWNER_TYPES: &[(&str, &str)] = &[("role", "Theo vai trò"), ("user", "Người cụ thể"), ("manager", "Quản lý trực tiếp của nhân sự"), ("employee", "Chính nhân sự")];
const ITEM_STATUS: &[(&str, &str)] = &[("pending", "Đang chờ"), ("open", "Đang thực hiện"), ("done", "Hoàn thành"), ("skipped", "Bỏ qua")];
const ITEM_KINDS: &[(&str, &str)] = &[("task", "Công việc giao người phụ trách"), ("read_ack", "Người mới đọc tài liệu và xác nhận"), ("form", "Người mới điền biểu mẫu thông tin cá nhân")];
const PROC_STATUS: &[(&str, &str)] = &[("active", "Đang thực hiện"), ("done", "Hoàn thành"), ("cancelled", "Đã hủy")];
const SELF_KINDS: [&str; 2] = ["read_ack", "form"];
const OPEN_ITEM: [&str; 2] = ["open", "pending"];
const OPEN_TASK: [&str; 3] = ["todo", "doing", "review"];
const DEFAULT_FORM_FIELDS: &[&str] = &[
    "birth_place", "hometown", "ethnicity", "religion", "permanent_address", "current_address", "emergency_name", "emergency_relation", "emergency_phone",
    "id_number", "id_issue_date", "id_issue_place", "social_insurance_no", "tax_code", "bank_account", "bank_name", "education_level", "major", "political_theory", "it_level", "foreign_language",
];

fn label_of(t: &[(&'static str, &'static str)], k: &str) -> &'static str {
    t.iter().find(|(a, _)| *a == k).map_or("", |(_, v)| *v)
}
fn map_of(t: &[(&'static str, &'static str)]) -> Value {
    Value::Object(t.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
fn fmt_d(s: &str) -> String {
    if s.len() >= 10 {
        format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4])
    } else {
        String::new()
    }
}
fn today() -> String {
    now_ts()[..10].to_string()
}
fn bad(m: impl Into<String>) -> Response {
    err(StatusCode::BAD_REQUEST, &m.into())
}
/// Lỗi 400 nhiều trường: `error` là lỗi đầu tiên, `details` theo từng trường (như `validate` của Node).
fn bad_fields(errs: &[(&str, &str)]) -> Response {
    let details: serde_json::Map<String, Value> = errs.iter().map(|(k, m)| (k.to_string(), json!(m))).collect();
    (StatusCode::BAD_REQUEST, Json(json!({ "error": errs[0].1, "details": details }))).into_response()
}
fn fb(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
fn nf(m: &str) -> Response {
    err(StatusCode::NOT_FOUND, m)
}
fn cf(m: impl Into<String>) -> Response {
    err(StatusCode::CONFLICT, &m.into())
}
fn ok(v: Value) -> Response {
    Json(v).into_response()
}
type Out = Result<Response, Response>;
/// Người dùng nội bộ: tài khoản khách KHÔNG bao giờ được dùng phân hệ này (`GUEST_BLOCKED_MODULES` của Node).
struct Staff(User);
impl axum::extract::FromRequestParts<AppState> for Staff {
    type Rejection = Response;
    async fn from_request_parts(parts: &mut axum::http::request::Parts, st: &AppState) -> Result<Self, Response> {
        let AuthUser(u) = AuthUser::from_request_parts(parts, st).await?;
        if count(&st.pg, "SELECT 1 FROM users WHERE id = ? AND account_type = 'guest'", &[P::I(u.id)]).await > 0 {
            return Err(fb("Tài khoản khách không được dùng phân hệ Hội nhập – nghỉ việc"));
        }
        Ok(Staff(u))
    }
}
/// Phát sự kiện A3 sang Node SAU khi ghi CSDL; payload tối thiểu (id + loại + người thao tác), không kèm dữ liệu cá nhân.
fn emit(st: &AppState, name: &str, typ: &str, id: i64, actor: i64) {
    st.events.emit(name, json!({ "id": id, "type": typ, "actor_id": actor }));
}
fn guard_csrf(h: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(h) {
        Ok(())
    } else {
        Err(fb("thiếu header X-Requested-With"))
    }
}
fn need_manage(u: &User) -> Result<(), Response> {
    if u.can(MANAGE) {
        Ok(())
    } else {
        Err(fb("Chỉ Tổ chức – Nhân sự (quyền quản lý hội nhập) được thực hiện"))
    }
}
fn body_str(b: &Value, k: &str) -> Option<String> {
    b.get(k).and_then(|x| x.as_str()).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}
fn body_int(b: &Value, k: &str) -> Option<i64> {
    b.get(k).and_then(|x| x.as_i64()).filter(|v| *v != 0)
}
fn body_bool(b: &Value, k: &str) -> Option<bool> {
    b.get(k).and_then(|x| x.as_bool())
}
fn val_p(v: Value) -> P {
    match v {
        Value::String(s) => P::S(s),
        _ => P::N,
    }
}

// ── quyền & tra cứu per-object ──────────────────────────────────────────────────────────────
async fn name_of(db: &PgPool, id: Option<i64>) -> String {
    match id.filter(|i| *i != 0) {
        Some(id) => one(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default(),
        None => String::new(),
    }
}
async fn is_active_user(db: &PgPool, id: Option<i64>) -> bool {
    match id.filter(|i| *i != 0) {
        Some(id) => count(db, "SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(id)]).await > 0,
        None => false,
    }
}
async fn direct_manager_of(db: &PgPool, uid: i64) -> Option<i64> {
    let u = one(db, "SELECT manager_id, department_id FROM users WHERE id = ?", &[P::I(uid)]).await?;
    if let Some(m) = u.get("manager_id").and_then(|x| x.as_i64()).filter(|m| *m != 0 && *m != uid) {
        if is_active_user(db, Some(m)).await {
            return Some(m);
        }
    }
    let mut dept = vi(&u, "department_id");
    for _ in 0..16 {
        if dept == 0 {
            break;
        }
        let d = one(db, "SELECT head_user_id, deputy_user_id, parent_id FROM departments WHERE id = ?", &[P::I(dept)]).await?;
        if let Some(h) = [vi(&d, "head_user_id"), vi(&d, "deputy_user_id")].into_iter().find(|h| *h != 0 && *h != uid) {
            return Some(h);
        }
        dept = vi(&d, "parent_id");
    }
    None
}
async fn manages(db: &PgPool, u: &User, other_id: i64) -> bool {
    if u.is_admin {
        return true;
    }
    match one(db, "SELECT department_id, manager_id FROM users WHERE id = ?", &[P::I(other_id)]).await {
        Some(o) => u.manages(o.get("department_id").and_then(|x| x.as_i64()), o.get("manager_id").and_then(|x| x.as_i64())),
        None => false,
    }
}
pub(crate) async fn get_process(db: &PgPool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM ob_processes WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
async fn get_item(db: &PgPool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM ob_items WHERE id = ?", &[P::I(id)]).await
}
async fn get_template(db: &PgPool, id: i64) -> Option<Value> {
    if id == 0 {
        return None;
    }
    one(db, "SELECT * FROM ob_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
async fn owns_item(db: &PgPool, pid: i64, uid: i64) -> bool {
    count(db, "SELECT 1 FROM ob_items WHERE process_id = ? AND owner_id = ?", &[P::I(pid), P::I(uid)]).await > 0
}
/// per-object: nhân sự của quy trình / người khởi tạo / quản lý trực tiếp / người phụ trách một đầu mục / người quản lý phòng.
async fn can_view(db: &PgPool, u: &User, p: &Value) -> bool {
    if u.can(MANAGE) || vi(p, "employee_id") == u.id || vi(p, "created_by") == u.id || vi(p, "manager_id") == u.id {
        return true;
    }
    if owns_item(db, vi(p, "id"), u.id).await {
        return true;
    }
    manages(db, u, vi(p, "employee_id")).await
}
/// per-object: quản lý MỘT quy trình cụ thể (thêm/sửa/hủy đầu mục) — người có quyền chung hoặc chính người khởi tạo.
pub(crate) fn can_manage_process(u: &User, p: &Value) -> bool {
    u.can(MANAGE) || vi(p, "created_by") == u.id
}
fn visible_where(u: &User, alias: &str) -> (String, Vec<P>) {
    if u.can(MANAGE) {
        return ("1=1".into(), vec![]);
    }
    let a = alias;
    let w = format!(
        "({a}.employee_id = ? OR {a}.created_by = ? OR {a}.manager_id = ? OR EXISTS (SELECT 1 FROM ob_items x WHERE x.process_id = {a}.id AND x.owner_id = ?) \
         OR EXISTS (SELECT 1 FROM users eu WHERE eu.id = {a}.employee_id AND eu.manager_id = ?)"
    );
    let mut ps = vec![P::I(u.id); 5];
    let mut wsql = w;
    if !u.managed_dept_ids.is_empty() {
        wsql += &format!(" OR {a}.department_id IN ({})", vec!["?"; u.managed_dept_ids.len()].join(","));
        ps.extend(u.managed_dept_ids.iter().map(|d| P::I(*d)));
    }
    wsql += ")";
    (wsql, ps)
}
fn progress_of(rows: &[Value]) -> Value {
    let td = today();
    let total = rows.len() as i64;
    let done = rows.iter().filter(|r| vs(r, "status") == "done").count() as i64;
    let skipped = rows.iter().filter(|r| vs(r, "status") == "skipped").count() as i64;
    let open = rows.iter().filter(|r| OPEN_ITEM.contains(&vs(r, "status").as_str())).count() as i64;
    let pending = rows.iter().filter(|r| vs(r, "status") == "pending").count() as i64;
    let overdue = rows.iter().filter(|r| OPEN_ITEM.contains(&vs(r, "status").as_str()) && !vs(r, "due_date").is_empty() && vs(r, "due_date") < td).count() as i64;
    let base = total - skipped;
    let pct = if base > 0 { (done * 200 + base) / (base * 2) } else if total > 0 { 100 } else { 0 };
    json!({ "total": total, "done": done, "skipped": skipped, "open": open, "pending": pending, "overdue": overdue, "pct": pct })
}
async fn progress(db: &PgPool, pid: i64) -> Value {
    let rows = all(db, "SELECT status, due_date FROM ob_items WHERE process_id = ?", &[P::I(pid)]).await;
    progress_of(&rows)
}
async fn hist(db: &PgPool, pid: i64, uid: Option<i64>, action: &str, text: &str) {
    let _ = run(db, "INSERT INTO ob_history (process_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)",
        &[P::I(pid), uid.map_or(P::N, P::I), P::S(action.into()), P::S(text.chars().take(2000).collect()), P::S(now_ts())]).await;
}
async fn watchers(db: &PgPool, pid: i64) -> Vec<i64> {
    let Some(p) = get_process(db, pid).await else { return vec![] };
    let mut w: Vec<i64> = [vi(&p, "created_by"), vi(&p, "employee_id"), vi(&p, "manager_id")].into_iter().filter(|x| *x != 0).collect();
    w.extend(all(db, "SELECT DISTINCT owner_id FROM ob_items WHERE process_id = ? AND owner_id IS NOT NULL", &[P::I(pid)]).await.iter().map(|r| vi(r, "owner_id")));
    w.sort();
    w.dedup();
    w
}
async fn hr_ids(db: &PgPool) -> Vec<i64> {
    all(db, "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'", &[P::S(MANAGE.into())]).await
        .iter().map(|r| vi(r, "user_id")).collect()
}
async fn notify(db: &PgPool, to: &[i64], kind: &str, title: &str, body: &str, link: &str, actor: Option<i64>) {
    let mut seen = std::collections::HashSet::new();
    for t in to {
        if Some(*t) == actor || *t == 0 || !seen.insert(*t) {
            continue;
        }
        let _ = run(db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, 'ob_process', NULL, ?, 0, ?, 0)",
            &[P::I(*t), P::S(kind.into()), P::S(title.chars().take(300).collect()), P::S(body.chars().take(1000).collect()), P::S(link.into()), actor.map_or(P::N, P::I), P::S(now_ts())]).await;
    }
}
async fn audit(db: &PgPool, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str) {
    let _ = run(db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        &[P::I(uid), P::S(action.into()), P::S(entity.into()), id.map_or(P::N, P::I), P::S(summary.chars().take(500).collect()), P::S(now_ts())]).await;
}

/// Howard Hinnant civil-days: ngày "YYYY-MM-DD" ↔ số ngày kể từ 1970-01-01.
fn day_index(s: &str) -> i64 {
    let (y, m, d) = (s[0..4].parse::<i64>().unwrap_or(1970), s[5..7].parse::<i64>().unwrap_or(1), s[8..10].parse::<i64>().unwrap_or(1));
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
fn date_of_index(z: i64) -> String {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}
fn is_date(s: &str) -> bool {
    s.len() == 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-' && s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}
fn add_days(s: &str, n: i64) -> String {
    date_of_index(day_index(s) + n)
}
/// Lịch nghỉ lễ: ngày → có đi làm không (`makeup` = làm bù, kể cả rơi vào cuối tuần; `holiday` cả ngày = nghỉ;
/// nghỉ nửa ngày vẫn tính là ngày làm việc).
type Calendar = HashMap<String, bool>;
async fn calendar(db: &PgPool) -> Calendar {
    all(db, "SELECT date, part, kind FROM holidays", &[]).await.iter()
        .filter_map(|r| match vs(r, "kind").as_str() {
            "makeup" => Some((vs(r, "date"), true)),
            _ if vs(r, "part") != "morning" && vs(r, "part") != "afternoon" => Some((vs(r, "date"), false)),
            _ => None,
        })
        .collect()
}
/// Hạn đầu mục: n ngày làm việc sau ngày bắt đầu (0 → chính ngày bắt đầu), trừ thứ Bảy, Chủ nhật và ngày lễ.
fn due_date(cal: &Calendar, start: &str, n: i64) -> String {
    if n <= 0 {
        return start.to_string();
    }
    let mut d = day_index(start);
    let mut left = n;
    // Chặn trên để lịch khai sai không làm vòng lặp chạy vô hạn.
    for _ in 0..(n.min(10_000) * 3 + 400) {
        d += 1;
        let dow = (d + 4).rem_euclid(7); // 0=CN
        if cal.get(&date_of_index(d)).copied().unwrap_or(dow != 0 && dow != 6) {
            left -= 1;
            if left == 0 {
                break;
            }
        }
    }
    date_of_index(d)
}

async fn role_name(db: &PgPool, code: &str) -> String {
    one(db, "SELECT name FROM roles WHERE code = ?", &[P::S(code.into())]).await.map(|r| vs(&r, "name")).filter(|s| !s.is_empty()).unwrap_or_else(|| code.to_string())
}
/// Người đầu tiên đang hoạt động có vai trò `role` (ưu tiên không phải admin, theo sort_order/id), bỏ qua `exclude`.
async fn first_with_role(db: &PgPool, role: &str, exclude: i64) -> Option<i64> {
    one(db, "SELECT u.id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND u.id <> ? \
             ORDER BY CASE WHEN lower(u.username) = 'admin' THEN 1 ELSE 0 END, COALESCE(u.sort_order, 100), u.id LIMIT 1",
        &[P::S(role.into()), P::I(exclude)]).await.map(|r| vi(&r, "id"))
}
/// Xác định người phụ trách một đầu mục mẫu cho một nhân sự. Trả (owner_id, basis).
async fn resolve_owner(db: &PgPool, item: &Value, employee_id: i64) -> (Option<i64>, String) {
    let kind = vs(item, "item_kind");
    if SELF_KINDS.contains(&kind.as_str()) {
        return (Some(employee_id), "Chính người mới thực hiện".into());
    }
    match vs(item, "owner_type").as_str() {
        "user" => {
            let uid = item.get("owner_user_id").and_then(|x| x.as_i64());
            if is_active_user(db, uid).await {
                (uid, "Người được chỉ định".into())
            } else {
                (None, "Người được chỉ định không còn hoạt động".into())
            }
        }
        "manager" => match direct_manager_of(db, employee_id).await {
            Some(m) if m != employee_id => (Some(m), "Quản lý trực tiếp của nhân sự".into()),
            _ => (None, "Nhân sự chưa có quản lý trực tiếp, trưởng phòng".into()),
        },
        "employee" => (Some(employee_id), "Chính nhân sự".into()),
        "role" => {
            let role = vs(item, "owner_role");
            match first_with_role(db, &role, employee_id).await {
                Some(id) => (Some(id), format!("Vai trò {}", role_name(db, &role).await)),
                None => (None, format!("Chưa có người giữ vai trò {}", role_name(db, &role).await)),
            }
        }
        _ => (None, "Chưa xác định".into()),
    }
}
async fn template_items(db: &PgPool, tid: i64) -> Vec<Value> {
    all(db, "SELECT i.*, u.full_name AS owner_user_name FROM ob_template_items i LEFT JOIN users u ON u.id = i.owner_user_id \
             WHERE i.template_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.id", &[P::I(tid)]).await
        .into_iter().map(without_empty_course).collect()
}
/// Đầu mục không gắn khóa thì không trả khóa `course_id` (giữ nguyên hình dạng phản hồi cũ).
fn without_empty_course(mut v: Value) -> Value {
    if let Some(o) = v.as_object_mut() {
        if o.get("course_id").is_some_and(Value::is_null) {
            o.remove("course_id");
        }
    }
    v
}
/// Xem trước các đầu mục sẽ tạo khi khởi tạo quy trình.
async fn preview(db: &PgPool, tpl: &Value, employee_id: i64, start_date: &str) -> Vec<Value> {
    let mut out = vec![];
    let cal = calendar(db).await;
    for it in template_items(db, vi(tpl, "id")).await {
        let (owner_id, basis) = resolve_owner(db, &it, employee_id).await;
        out.push(json!({
            "template_item_id": it["id"], "title": it["title"], "description": it["description"], "owner_type": it["owner_type"], "owner_role": it["owner_role"],
            "owner_user_id": it["owner_user_id"], "due_days": it["due_days"], "due_date": due_date(&cal, start_date, vi(&it, "due_days")), "require_approval": it["require_approval"],
            "item_kind": if vs(&it, "item_kind").is_empty() { json!("task") } else { it["item_kind"].clone() }, "doc_url": it["doc_url"], "form_fields": it["form_fields"], "course_id": it["course_id"],
            "owner_id": owner_id, "owner_name": name_of(db, owner_id).await, "basis": basis,
        }));
    }
    out
}
fn has_tasks_table_sync() -> bool {
    true // tasks.rs luôn có mặt trong binary này (module Công việc port sẵn)
}
async fn process_items(db: &PgPool, pid: i64) -> Vec<Value> {
    let _ = has_tasks_table_sync();
    all(db, "SELECT i.*, u.full_name AS owner_name, ud.full_name AS done_by_name, \
             t.status AS task_status, t.deleted_at AS task_deleted_at, t.due_date AS task_due, t.progress AS task_progress \
             FROM ob_items i LEFT JOIN users u ON u.id = i.owner_id LEFT JOIN users ud ON ud.id = i.done_by LEFT JOIN tasks t ON t.id = i.task_id \
             WHERE i.process_id = ? ORDER BY i.sort_order, i.id", &[P::I(pid)]).await
        .into_iter().map(without_empty_course).collect()
}
async fn has_active_task(db: &PgPool, item: &Value) -> bool {
    let tid = item.get("task_id").and_then(|x| x.as_i64()).filter(|t| *t != 0);
    let Some(tid) = tid else { return false };
    match one(db, "SELECT status, deleted_at FROM tasks WHERE id = ?", &[P::I(tid)]).await {
        Some(t) => t.get("deleted_at").is_none_or(|v| v.is_null()) && OPEN_TASK.contains(&vs(&t, "status").as_str()),
        None => false,
    }
}
/// Giao công việc cho người phụ trách đầu mục qua `TaskService::create` (nguồn `onboarding`).
async fn create_task(tasks: &TaskService, db: &PgPool, user: &User, p: &Value, item: &Value) -> Option<i64> {
    let owner = item.get("owner_id").and_then(|x| x.as_i64()).filter(|o| *o != 0)?;
    let kind = vs(item, "item_kind");
    if SELF_KINDS.contains(&kind.as_str()) {
        return None;
    }
    let emp = one(db, "SELECT u.full_name, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?", &[P::I(vi(p, "employee_id"))]).await.unwrap_or_default();
    let emp_name = vs(&emp, "full_name");
    let kind_p = vs(p, "kind");
    let desc = format!(
        "{}\n\nĐầu mục thuộc quy trình {} “{}” của {}{}, ngày bắt đầu {}.\nBáo cáo kết quả công việc này để đầu mục tự chuyển sang “Hoàn thành” trong mục Hội nhập – nghỉ việc.",
        vs(item, "description"),
        label_of(KINDS, &kind_p).to_lowercase(),
        vs(p, "template_name"),
        emp_name,
        if vs(&emp, "department_name").is_empty() { String::new() } else { format!(" ({})", vs(&emp, "department_name")) },
        fmt_d(&vs(p, "start_date")),
    );
    let td = today();
    let due = vs(item, "due_date");
    let title = format!("{}: {} – {}", label_of(KIND_PREFIX, &kind_p), vs(item, "title"), emp_name);
    let nt = NewTask {
        title: title.chars().take(500).collect(),
        assignee_id: owner,
        description: Some(desc),
        start_date: Some(if td < due { td } else { due.clone() }),
        due_date: Some(due),
        require_approval: Some(vi(item, "require_approval") != 0),
        source_type: Some("onboarding".into()),
        source_id: Some(vi(p, "id")),
        priority: Some("normal".into()),
        ..Default::default()
    };
    tasks.create(user, nt).await.ok()
}
/// Cập nhật trạng thái quy trình theo đầu mục: hết đầu mục mở → hoàn thành; có đầu mục mở lại → đang thực hiện.
async fn refresh_process(db: &PgPool, pid: i64, actor: Option<i64>) {
    let Some(p) = get_process(db, pid).await else { return };
    if vs(&p, "status") == "cancelled" {
        return;
    }
    let pr = progress(db, pid).await;
    let total = pr["total"].as_i64().unwrap_or(0);
    let open = pr["open"].as_i64().unwrap_or(0);
    if vs(&p, "status") == "active" && total > 0 && open == 0 {
        let _ = run(db, "UPDATE ob_processes SET status = 'done', completed_at = ?, updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::S(now_ts()), P::I(pid)]).await;
        hist(db, pid, actor, "complete", "hoàn thành toàn bộ đầu mục, quy trình kết thúc").await;
        let mut to = vec![vi(&p, "created_by"), vi(&p, "manager_id")];
        if vs(&p, "kind") == "onboard" {
            to.push(vi(&p, "employee_id"));
            crate::training::TrainingService::new(db.clone()).apply_paths(vi(&p, "employee_id"), actor.unwrap_or_else(|| vi(&p, "created_by"))).await;
        }
        notify(db, &to, "onboarding.done", &format!("Hoàn thành quy trình {}: {}", label_of(KINDS, &vs(&p, "kind")).to_lowercase(), name_of(db, Some(vi(&p, "employee_id"))).await), "", &format!("/onboarding/{pid}"), actor).await;
    } else if vs(&p, "status") == "done" && open > 0 {
        let _ = run(db, "UPDATE ob_processes SET status = 'active', completed_at = NULL, updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(pid)]).await;
        hist(db, pid, actor, "reopen", "có đầu mục mở lại, quy trình tiếp tục").await;
    }
}
/// Áp trạng thái công việc liên kết vào đầu mục (dùng khi đối soát).
fn item_status_for_task(task_status: &str) -> &'static str {
    match task_status {
        "done" => "done",
        "cancelled" => "skipped",
        _ => "open",
    }
}
fn apply_task_status<'a>(db: &'a PgPool, item: &'a Value, task: Option<&'a Value>, actor: Option<i64>) -> std::pin::Pin<Box<dyn std::future::Future<Output = bool> + Send + 'a>> {
    Box::pin(apply_task_status_inner(db, item, task, actor))
}
async fn apply_task_status_inner(db: &PgPool, item: &Value, task: Option<&Value>, actor: Option<i64>) -> bool {
    match task {
        None => {
            if item.get("task_id").and_then(|x| x.as_i64()).filter(|t| *t != 0).is_none() {
                return false;
            }
            let _ = run(db, "UPDATE ob_items SET task_id = NULL, note = ?, updated_at = ? WHERE id = ?", &[P::S("Công việc liên kết đã bị xóa, cần giao lại".into()), P::S(now_ts()), P::I(vi(item, "id"))]).await;
            hist(db, vi(item, "process_id"), actor, "task.deleted", &format!("công việc của đầu mục “{}” đã bị xóa", vs(item, "title"))).await;
            true
        }
        Some(t) if t.get("deleted_at").is_some_and(|v| !v.is_null()) => apply_task_status(db, item, None, actor).await,
        Some(t) => {
            let to = item_status_for_task(&vs(t, "status"));
            if to == vs(item, "status") {
                return false;
            }
            let iid = vi(item, "id");
            match to {
                "done" => {
                    let done_at = t.get("completed_at").and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(now_ts);
                    let by = actor.or(t.get("assignee_id").and_then(|x| x.as_i64()));
                    let _ = run(db, "UPDATE ob_items SET status = 'done', done_at = ?, done_by = ?, updated_at = ? WHERE id = ?", &[P::S(done_at), by.map_or(P::N, P::I), P::S(now_ts()), P::I(iid)]).await;
                }
                "skipped" => {
                    let _ = run(db, "UPDATE ob_items SET status = 'skipped', done_at = NULL, done_by = ?, note = 'Công việc liên kết đã bị hủy', updated_at = ? WHERE id = ?", &[actor.map_or(P::N, P::I), P::S(now_ts()), P::I(iid)]).await;
                }
                _ => {
                    let _ = run(db, "UPDATE ob_items SET status = 'open', done_at = NULL, done_by = NULL, updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(iid)]).await;
                }
            }
            hist(db, vi(item, "process_id"), actor, &format!("item.{to}"), &format!("{} đầu mục “{}” theo công việc #{}",
                if to == "done" { "hoàn thành" } else if to == "skipped" { "bỏ qua (công việc bị hủy)" } else { "mở lại" }, vs(item, "title"), vi(t, "id"))).await;
            true
        }
    }
}
/// Đối soát toàn bộ đầu mục của quy trình với công việc liên kết (phòng khi sự kiện bị lỡ — thay `events.on('task.status')`).
async fn reconcile(db: &PgPool, pid: i64) {
    let items = all(db, "SELECT * FROM ob_items WHERE process_id = ? AND task_id IS NOT NULL", &[P::I(pid)]).await;
    // Đầu mục gắn khóa học: hoàn thành khóa thì đầu mục tự xong.
    let learned = run(db, "UPDATE ob_items SET status = 'done', done_at = ?, updated_at = ?, note = 'Đã hoàn thành khóa học gắn kèm' \
        WHERE process_id = ? AND course_id IS NOT NULL AND status IN ('open','pending') AND EXISTS (SELECT 1 FROM tr_enrollments e JOIN ob_processes p ON p.id = ob_items.process_id \
          WHERE e.course_id = ob_items.course_id AND e.user_id = p.employee_id AND e.status = 'completed' AND p.status = 'active')",
        &[P::S(now_ts()), P::S(now_ts()), P::I(pid)]).await.unwrap_or(0);
    let mut changed = learned > 0;
    for it in &items {
        let t = one(db, "SELECT id, status, deleted_at, completed_at, assignee_id FROM tasks WHERE id = ?", &[P::I(vi(it, "task_id"))]).await;
        if apply_task_status(db, it, t.as_ref(), None).await {
            changed = true;
        }
    }
    if changed {
        refresh_process(db, pid, None).await;
    }
}

const PROC_LIST_SQL: &str = "SELECT p.*, e.full_name AS employee_name, e.avatar_color AS employee_color, d.name AS department_name, m.full_name AS manager_name, c.full_name AS created_by_name, \
    (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id) AS item_total, \
    (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id AND i.status = 'done') AS item_done, \
    (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id AND i.status = 'skipped') AS item_skipped, \
    (SELECT COUNT(*) FROM ob_items i WHERE i.process_id = p.id AND i.status IN ('open','pending') AND i.due_date < ?) AS item_overdue \
    FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id LEFT JOIN departments d ON d.id = p.department_id \
    LEFT JOIN users m ON m.id = p.manager_id LEFT JOIN users c ON c.id = p.created_by WHERE ";
fn pct_of(p: &Value) -> i64 {
    let (total, done, skipped) = (vi(p, "item_total"), vi(p, "item_done"), vi(p, "item_skipped"));
    let base = total - skipped;
    if base > 0 {
        (done * 200 + base) / (base * 2)
    } else if total > 0 {
        100
    } else {
        0
    }
}

// ── NHẬP HÀNG LOẠT ───────────────────────────────────────────────────────────────────────────
const IMPORT_HEADERS: [&str; 5] = ["Tên đăng nhập hoặc mã nhân viên", "Mẫu quy trình", "Ngày bắt đầu", "Ngày hết thử việc", "Ghi chú"];
/// Ô ngày: `YYYY-MM-DD`, `DD/MM/YYYY` hoặc số ngày kiểu Excel. Rỗng → `None`.
fn cell_date(s: &str) -> Result<Option<String>, ()> {
    let s = s.trim();
    if s.is_empty() {
        return Ok(None);
    }
    if let Ok(n) = s.parse::<f64>() {
        return if (20_000.0..80_000.0).contains(&n) { Ok(Some(date_of_index(n as i64 - 25_569))) } else { Err(()) };
    }
    let part: Vec<&str> = s.split(['/', '-']).collect();
    let (y, m, d) = match part.as_slice() {
        [a, b, c] if a.len() == 4 => (a.parse::<i64>(), b.parse::<i64>(), c.get(..2).unwrap_or(c).trim().parse::<i64>()),
        [a, b, c] if c.len() == 4 => (c.parse::<i64>(), b.parse::<i64>(), a.parse::<i64>()),
        _ => return Err(()),
    };
    let (Ok(y), Ok(m), Ok(d)) = (y, m, d) else { return Err(()) };
    let iso = format!("{y:04}-{m:02}-{d:02}");
    // Quy đổi hai chiều để loại ngày không có thật (31/02).
    if (1..=12).contains(&m) && (1..=31).contains(&d) && date_of_index(day_index(&iso)) == iso { Ok(Some(iso)) } else { Err(()) }
}
async fn import_template(Staff(u): Staff) -> Out {
    need_manage(&u)?;
    let bytes = crate::docgen::xlsx_bytes("Hội nhập", &IMPORT_HEADERS, &[]).map_err(|_| bad("Không tạo được tệp mẫu"))?;
    Ok((
        [(axum::http::header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"), (axum::http::header::CONTENT_DISPOSITION, "attachment; filename=\"mau-nhap-hoi-nhap.xlsx\"")],
        bytes,
    )
        .into_response())
}
/// `{ data_base64, commit }` — xem trước từng dòng; `commit` khởi tạo các dòng hợp lệ.
async fn import_run(State(st): State<AppState>, Staff(u): Staff, h: HeaderMap, Json(b): Json<Value>) -> Out {
    use base64::Engine;
    guard_csrf(&h)?;
    need_manage(&u)?;
    let bytes = b.get("data_base64").and_then(Value::as_str).and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok()).ok_or_else(|| bad("Chọn tệp Excel"))?;
    let rows = crate::docgen::read_xlsx(&bytes).map_err(|_| bad("Tệp không phải Excel .xlsx hợp lệ"))?;
    if rows.len() < 2 || rows.len() > 201 {
        return Err(bad("Tệp cần dòng tiêu đề và từ 1 đến 200 dòng dữ liệu"));
    }
    let commit = b.get("commit") == Some(&json!(true));
    let (mut out, mut ready) = (vec![], 0i64);
    let mut created = 0i64;
    let mut seen = std::collections::HashSet::new();
    for (i, r) in rows.iter().enumerate().skip(1) {
        let cell = |k: usize| r.get(k).map(|s| s.trim()).unwrap_or("");
        if r.iter().all(|c| c.trim().is_empty()) {
            continue;
        }
        let emp = one(&st.pg, "SELECT id, full_name FROM users WHERE deleted_at IS NULL AND (lower(username) = lower(?) OR lower(employee_code) = lower(?)) LIMIT 1", &[P::S(cell(0).into()), P::S(cell(0).into())]).await;
        let tpl = one(&st.pg, "SELECT id, kind, name FROM ob_templates WHERE deleted_at IS NULL AND active = 1 AND name = ? LIMIT 1", &[P::S(cell(1).into())]).await;
        let (start, probation) = (cell_date(cell(2)), cell_date(cell(3)));
        let error = match (&emp, &tpl, &start, &probation) {
            (None, ..) => Some("Không tìm thấy nhân sự".to_string()),
            (_, None, ..) => Some("Không tìm thấy mẫu quy trình đang áp dụng".to_string()),
            (_, _, Err(()), _) | (_, _, _, Err(())) => Some("Ngày không hợp lệ".to_string()),
            (Some(e), Some(t), ..) => {
                if !seen.insert((vi(e, "id"), vs(t, "kind"))) {
                    Some("Trùng với một dòng phía trên".to_string())
                } else if count(&st.pg, "SELECT 1 FROM ob_processes WHERE employee_id = ? AND kind = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(vi(e, "id")), P::S(vs(t, "kind"))]).await > 0 {
                    Some("Đang có quy trình cùng loại chưa hoàn thành".to_string())
                } else {
                    None
                }
            }
        };
        let mut row = json!({ "row": i + 1, "employee": emp.as_ref().map_or_else(|| cell(0).to_string(), |e| vs(e, "full_name")), "template": cell(1), "error": error });
        if row["error"].is_null() {
            ready += 1;
            if commit {
                let body = json!({
                    "employee_id": emp.as_ref().map(|e| vi(e, "id")), "template_id": tpl.as_ref().map(|t| vi(t, "id")),
                    "start_date": start.clone().ok().flatten(), "probation_end": probation.clone().ok().flatten(),
                    "note": Some(cell(4)).filter(|s| !s.is_empty()),
                });
                match start_process(&st, &u, &body).await {
                    Ok(v) => {
                        created += 1;
                        row["process_id"] = v["id"].clone();
                    }
                    Err(resp) => {
                        let b = axum::body::to_bytes(resp.into_body(), 16 * 1024).await.unwrap_or_default();
                        row["error"] = serde_json::from_slice::<Value>(&b).ok().map(|v| v["error"].clone()).unwrap_or_else(|| json!("Không khởi tạo được"));
                    }
                }
            }
        }
        out.push(row);
    }
    Ok(ok(json!({ "rows": out, "ready": ready, "created": created })))
}

// ── routes ───────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/onboarding/meta", get(meta))
        .route("/api/onboarding/settings", get(settings_get).put(settings_put))
        .route("/api/onboarding/probation/run", post(probation_run))
        .route("/api/onboarding/templates", get(templates_list).post(templates_create))
        .route("/api/onboarding/templates/{tid}", get(template_get).put(template_put).delete(template_delete))
        .route("/api/onboarding/templates/{tid}/copy", post(template_copy))
        .route("/api/onboarding/templates/{tid}/items", post(template_item_add))
        .route("/api/onboarding/templates/{tid}/reorder", post(template_reorder))
        .route("/api/onboarding/templates/{tid}/preview", get(template_preview))
        .route("/api/onboarding/template-items/{iid}", put(template_item_put).delete(template_item_delete))
        .route("/api/onboarding/processes", get(processes_list).post(processes_create))
        .route("/api/onboarding/counts", get(counts))
        .route("/api/onboarding/import", get(import_template).post(import_run))
        .route("/api/onboarding/processes/{id}", get(process_get).put(process_put))
        .route("/api/onboarding/processes/{id}/cancel", post(process_cancel))
        .route("/api/onboarding/processes/{id}/items", post(process_item_add))
        .route("/api/onboarding/items/{iid}", put(item_put))
        .route("/api/onboarding/items/{iid}/done", post(item_done))
        .route("/api/onboarding/items/{iid}/skip", post(item_skip))
        .route("/api/onboarding/items/{iid}/reopen", post(item_reopen))
        .route("/api/onboarding/items/{iid}/start", post(item_start))
        .route("/api/onboarding/items/{iid}/ack", post(item_ack))
        .route("/api/onboarding/items/{iid}/form", get(item_form_get).post(item_form_post))
}

async fn id_param(p: &str, label: &str) -> Result<i64, Response> {
    p.parse::<i64>().ok().filter(|v| *v > 0).ok_or_else(|| nf(&format!("Không tìm thấy {label}")))
}

// ── META, CẤU HÌNH ───────────────────────────────────────────────────────────────────────────
async fn meta(State(st): State<AppState>, Staff(u): Staff) -> Out {
    let roles = all(&st.pg, "SELECT code, name FROM roles ORDER BY id", &[]).await;
    Ok(ok(json!({
        "kinds": map_of(KINDS), "owner_types": map_of(OWNER_TYPES), "item_status": map_of(ITEM_STATUS), "proc_status": map_of(PROC_STATUS), "item_kinds": map_of(ITEM_KINDS),
        "roles": roles, "perms": { "manage": u.can(MANAGE) }, "has_tasks": true, "has_hrm": true,
        "profile_fields": crate::hrm::onboarding_profile_fields(), "default_form_fields": DEFAULT_FORM_FIELDS,
    })))
}
async fn setting_get(db: &PgPool, key: &str) -> Option<String> {
    one(db, "SELECT value FROM settings WHERE key = ?", &[P::S(key.into())]).await.map(|r| vs(&r, "value"))
}
pub(crate) async fn default_template_id(db: &PgPool, kind: &str) -> Option<i64> {
    if let Some(raw) = setting_get(db, &format!("onboarding.default_{kind}_template_id")).await {
        if let Ok(id) = raw.trim_matches('"').parse::<i64>() {
            if id > 0 && count(db, "SELECT 1 FROM ob_templates WHERE id = ? AND active = 1 AND deleted_at IS NULL AND kind = ?", &[P::I(id), P::S(kind.into())]).await > 0 {
                return Some(id);
            }
        }
    }
    one(db, "SELECT id FROM ob_templates WHERE kind = ? AND active = 1 AND deleted_at IS NULL ORDER BY id LIMIT 1", &[P::S(kind.into())]).await.map(|r| vi(&r, "id"))
}
async fn settings_get(State(st): State<AppState>, Staff(_u): Staff) -> Out {
    let days: i64 = setting_get(&st.pg, "onboarding.probation_remind_days").await.and_then(|s| s.trim_matches('"').parse().ok()).filter(|d| *d > 0).unwrap_or(7);
    Ok(ok(json!({ "probation_remind_days": days, "default_onboard_template_id": default_template_id(&st.pg, "onboard").await })))
}
async fn settings_put(State(st): State<AppState>, Staff(u): Staff, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    if let Some(tid) = body_int(&b, "default_onboard_template_id") {
        let t = get_template(&st.pg, tid).await;
        if t.as_ref().is_none_or(|t| vs(t, "kind") != "onboard") {
            return Err(bad("Mẫu hội nhập mặc định không hợp lệ"));
        }
        let _ = run(&st.pg, "INSERT INTO settings (key, value) VALUES ('onboarding.default_onboard_template_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[P::S(tid.to_string())]).await;
    }
    if let Some(days) = b.get("probation_remind_days").and_then(|x| x.as_i64()) {
        if !(1..=90).contains(&days) {
            return Err(bad("Số ngày nhắc trước khi hết thử việc phải từ 1 đến 90"));
        }
        let _ = run(&st.pg, "INSERT INTO settings (key, value) VALUES ('onboarding.probation_remind_days', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[P::S(days.to_string())]).await;
    }
    audit(&st.pg, u.id, "onboarding.settings", "settings", None, "Cập nhật cấu hình hội nhập (nhắc hết thử việc, mẫu mặc định)").await;
    Ok(ok(json!({ "ok": true })))
}
/// Nhắc trước ngày hết thử việc: quản lý trực tiếp, người khởi tạo, Tổ chức – Nhân sự.
async fn run_probation_reminders(db: &PgPool) -> i64 {
    let days: i64 = setting_get(db, "onboarding.probation_remind_days").await.and_then(|s| s.trim_matches('"').parse().ok()).filter(|d| *d > 0).unwrap_or(7);
    let td = today();
    let hi = add_days(&td, days);
    let rows = all(db, "SELECT p.*, e.full_name AS employee_name FROM ob_processes p JOIN users e ON e.id = p.employee_id \
        WHERE p.deleted_at IS NULL AND p.kind = 'onboard' AND p.status <> 'cancelled' AND p.probation_end IS NOT NULL \
          AND p.probation_end >= ? AND p.probation_end <= ? AND e.status = 'active' AND e.deleted_at IS NULL", &[P::S(td.clone()), P::S(hi)]).await;
    let hrs = hr_ids(db).await;
    let mut sent = 0i64;
    for p in rows {
        let inserted = run(db, "INSERT OR IGNORE INTO ob_reminders (process_id, kind, due_date, sent_at) VALUES (?, 'probation', ?, ?)",
            &[P::I(vi(&p, "id")), P::S(vs(&p, "probation_end")), P::S(now_ts())]).await.unwrap_or(0);
        if inserted == 0 {
            continue;
        }
        let left = day_index(&vs(&p, "probation_end")) - day_index(&td);
        let mut to: Vec<i64> = [vi(&p, "manager_id"), vi(&p, "created_by")].into_iter().chain(hrs.iter().copied()).filter(|x| *x != 0 && *x != vi(&p, "employee_id")).collect();
        to.sort();
        to.dedup();
        notify(db, &to, "onboarding.probation", &format!("Sắp hết thời gian thử việc: {}", vs(&p, "employee_name")),
            &format!("Hết thử việc ngày {} (còn {left} ngày). Đề nghị nhận xét, đánh giá kết quả thử việc và tham mưu ký hợp đồng.", fmt_d(&vs(&p, "probation_end"))),
            &format!("/onboarding/{}", vi(&p, "id")), None).await;
        sent += 1;
    }
    sent
}
const LAST_RUN: &str = "onboarding.probation_last_run";
/// Đến giờ chạy chưa: từ 07:30 và hôm nay chưa chạy. `now` dạng "YYYY-MM-DD HH:MM:SS".
fn probation_due(now: &str, last: &str) -> bool {
    now.len() >= 16 && &now[11..16] >= "07:30" && last != &now[..10]
}
async fn scheduler_tick(db: &PgPool, now: &str) -> Option<i64> {
    reconcile_stale(db).await;
    let last = setting_get(db, LAST_RUN).await.unwrap_or_default();
    if !probation_due(now, last.trim_matches('"')) {
        return None;
    }
    let sent = run_probation_reminders(db).await;
    let _ = run(db, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[P::S(LAST_RUN.into()), P::S(format!("\"{}\"", &now[..10]))]).await;
    Some(sent)
}
/// Vòng quét mỗi phút, gọi một lần khi khởi động: nhắc hết thử việc lúc 07:30 (khởi động muộn thì chạy bù trong
/// ngày) và đối soát tiến độ. `ob_reminders` khử trùng nên không nhắc hai lần dù Node cũng chạy.
pub fn start_scheduler(db: PgPool) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") {
        return;
    }
    tokio::spawn(async move {
        let mut every = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            every.tick().await;
            // Đối soát đầu mục với công việc, khóa học mỗi phút, không chờ ai mở trang.
            reconcile_stale(&db).await;
            if let Some(n) = scheduler_tick(&db, &now_ts()).await {
                tracing::info!("onboarding: đã nhắc hết thử việc cho {n} quy trình");
            }
        }
    });
}
async fn probation_run(State(st): State<AppState>, Staff(u): Staff, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let sent = run_probation_reminders(&st.pg).await;
    audit(&st.pg, u.id, "onboarding.probation.run", "settings", None, &format!("Chạy nhắc hết thử việc: {sent} quy trình")).await;
    Ok(ok(json!({ "sent": sent })))
}

// ── MẪU QUY TRÌNH ────────────────────────────────────────────────────────────────────────────
async fn templates_list(State(st): State<AppState>, Staff(u): Staff, Query(q): Query<HashMap<String, String>>) -> Out {
    let all_flag = q.get("all").map(String::as_str) == Some("1") && u.can(MANAGE);
    let mut w = vec!["t.deleted_at IS NULL".to_string()];
    let mut ps = vec![];
    if !all_flag {
        w.push("t.active = 1".into());
    }
    if let Some(k) = q.get("kind").filter(|k| !label_of(KINDS, k).is_empty()) {
        w.push("t.kind = ?".into());
        ps.push(P::S(k.clone()));
    }
    let rows = all(&st.pg, &format!(
        "SELECT t.*, (SELECT COUNT(*) FROM ob_template_items i WHERE i.template_id = t.id AND i.deleted_at IS NULL) AS item_count, \
         (SELECT COUNT(*) FROM ob_processes p WHERE p.template_id = t.id AND p.deleted_at IS NULL) AS used_count \
         FROM ob_templates t WHERE {} ORDER BY t.kind DESC, t.active DESC, t.id", w.join(" AND ")), &ps).await;
    Ok(ok(json!(rows)))
}
async fn templates_create(State(st): State<AppState>, Staff(u): Staff, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let kind = body_str(&b, "kind").filter(|k| !label_of(KINDS, k).is_empty());
    let name = body_str(&b, "name").map(|s| s.chars().take(200).collect::<String>());
    let (Some(kind), Some(name)) = (kind.clone(), name.clone()) else {
        let errs: Vec<_> = [(kind.is_none(), ("kind", "Loại quy trình là bắt buộc")), (name.is_none(), ("name", "Tên mẫu là bắt buộc"))].into_iter().filter_map(|(miss, e)| miss.then_some(e)).collect();
        return Err(bad_fields(&errs));
    };
    let desc = body_str(&b, "description").map(|s| s.chars().take(3000).collect::<String>());
    let active = body_bool(&b, "active").unwrap_or(true);
    let id = insert_id(&st.pg, "INSERT INTO ob_templates (kind, name, description, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        &[P::S(kind), P::S(name.clone()), desc.map_or(P::N, P::S), P::I(active as i64), P::I(u.id), P::S(now_ts()), P::S(now_ts())]).await.map_err(|e| e)?;
    audit(&st.pg, u.id, "onboarding.template.create", "ob_template", Some(id), &format!("Tạo mẫu quy trình: {name}")).await;
    emit(&st, "onboarding.template.created", "ob_template", id, u.id);
    Ok(ok(json!({ "id": id })))
}
async fn load_tpl(db: &PgPool, tid: &str) -> Result<Value, Response> {
    let id = id_param(tid, "mẫu quy trình").await?;
    get_template(db, id).await.ok_or_else(|| nf("Không tìm thấy mẫu quy trình"))
}
fn parse_arr(s: &str) -> Vec<Value> {
    if s.is_empty() {
        return vec![];
    }
    serde_json::from_str::<Value>(s).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default()
}
async fn template_get(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>) -> Out {
    let t = load_tpl(&st.pg, &tid).await?;
    if vi(&t, "active") == 0 && !u.can(MANAGE) {
        return Err(nf("Không tìm thấy mẫu quy trình"));
    }
    let mut items = vec![];
    for i in template_items(&st.pg, vi(&t, "id")).await {
        let role = vs(&i, "owner_role");
        let doc_count = count(&st.pg, "SELECT 1 FROM files WHERE entity = 'ob_template_item' AND entity_id = ? AND deleted_at IS NULL", &[P::I(vi(&i, "id"))]).await;
        let mut o = i.as_object().cloned().unwrap_or_default();
        o.insert("form_fields".into(), json!(parse_arr(&vs(&i, "form_fields"))));
        o.insert("owner_role_name".into(), if role.is_empty() { Value::Null } else { json!(role_name(&st.pg, &role).await) });
        o.insert("doc_count".into(), json!(doc_count));
        items.push(Value::Object(o));
    }
    let mut out = t.as_object().cloned().unwrap_or_default();
    out.insert("items".into(), json!(items));
    Ok(ok(Value::Object(out)))
}
fn clean_form_fields(d: &Value) -> Option<Value> {
    let raw = d.get("form_fields")?.as_array()?;
    let allowed: std::collections::HashSet<&str> = crate::hrm::profile_field_keys().collect();
    let mut seen = std::collections::HashSet::new();
    let list: Vec<Value> = raw.iter().filter_map(|v| v.as_str()).filter(|k| allowed.contains(k) && seen.insert(k.to_string())).map(|k| json!(k)).collect();
    Some(if list.is_empty() { Value::Null } else { json!(serde_json::to_string(&list).unwrap_or_default()) })
}
/// `course_id` của đầu mục "đọc tài liệu": `None` = không đổi, `Some(None)` = bỏ gắn.
async fn course_of(db: &PgPool, b: &Value, item_kind: &str) -> Result<Option<Option<i64>>, Response> {
    if item_kind != "read_ack" {
        return Ok(Some(None));
    }
    let Some(raw) = b.get("course_id") else { return Ok(None) };
    let Some(id) = raw.as_i64().filter(|c| *c > 0) else { return Ok(Some(None)) };
    if count(db, "SELECT 1 FROM tr_courses WHERE id = ? AND status = 'published' AND deleted_at IS NULL", &[P::I(id)]).await == 0 {
        return Err(bad("Chỉ gắn được khóa học, quy chế đang mở"));
    }
    Ok(Some(Some(id)))
}
async fn course_completed(db: &PgPool, course: i64, uid: i64) -> bool {
    count(db, "SELECT 1 FROM tr_enrollments WHERE course_id = ? AND user_id = ? AND status = 'completed'", &[P::I(course), P::I(uid)]).await > 0
}
async fn template_item_add(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let t = load_tpl(&st.pg, &tid).await?;
    let title = body_str(&b, "title").map(|s| s.chars().take(400).collect::<String>());
    let owner_type = body_str(&b, "owner_type").filter(|k| !label_of(OWNER_TYPES, k).is_empty());
    let (Some(title), Some(owner_type)) = (title.clone(), owner_type.clone()) else {
        let errs: Vec<_> = [(title.is_none(), ("title", "Nội dung đầu mục là bắt buộc")), (owner_type.is_none(), ("owner_type", "Người phụ trách là bắt buộc"))].into_iter().filter_map(|(miss, e)| miss.then_some(e)).collect();
        return Err(bad_fields(&errs));
    };
    let mut owner_role = body_str(&b, "owner_role");
    let mut owner_user_id = body_int(&b, "owner_user_id");
    let item_kind = body_str(&b, "item_kind").filter(|k| !label_of(ITEM_KINDS, k).is_empty()).unwrap_or_else(|| "task".into());
    let mut owner_type = owner_type;
    if SELF_KINDS.contains(&item_kind.as_str()) {
        owner_type = "employee".into();
        owner_role = None;
        owner_user_id = None;
    } else if owner_type == "role" {
        let Some(r) = &owner_role else { return Err(bad("Cần chọn vai trò phụ trách")) };
        if count(&st.pg, "SELECT 1 FROM roles WHERE code = ?", &[P::S(r.clone())]).await == 0 {
            return Err(bad("Cần chọn vai trò phụ trách"));
        }
        owner_user_id = None;
    } else if owner_type == "user" {
        if !is_active_user(&st.pg, owner_user_id).await {
            return Err(bad("Cần chọn người phụ trách đang làm việc"));
        }
        owner_role = None;
    } else {
        owner_role = None;
        owner_user_id = None;
    }
    let doc_url = body_str(&b, "doc_url");
    if let Some(d) = &doc_url {
        if !(d.starts_with("http://") || d.starts_with("https://") || d.starts_with('/')) {
            return Err(bad("Đường dẫn tài liệu phải bắt đầu bằng http(s):// hoặc / (trang trong hệ thống)"));
        }
    }
    let form_fields = clean_form_fields(&b).unwrap_or(if item_kind == "form" { json!(serde_json::to_string(DEFAULT_FORM_FIELDS).unwrap()) } else { Value::Null });
    let due_days = b.get("due_days").and_then(|x| x.as_i64()).unwrap_or(0).clamp(0, 365);
    let require_approval = body_bool(&b, "require_approval").unwrap_or(false);
    let max = one(&st.pg, "SELECT COALESCE(MAX(sort_order), 0) AS m FROM ob_template_items WHERE template_id = ? AND deleted_at IS NULL", &[P::I(vi(&t, "id"))]).await.map(|r| vi(&r, "m")).unwrap_or(0);
    let course_id = course_of(&st.pg, &b, &item_kind).await?;
    let id = insert_id(&st.pg, "INSERT INTO ob_template_items (template_id, sort_order, title, description, owner_type, owner_role, owner_user_id, due_days, require_approval, item_kind, doc_url, form_fields, created_at, updated_at) \
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(vi(&t, "id")), P::I(max + 1), P::S(title.clone()), body_str(&b, "description").map_or(P::N, P::S), P::S(owner_type), owner_role.map_or(P::N, P::S), owner_user_id.map_or(P::N, P::I),
          P::I(due_days), P::I(require_approval as i64), P::S(item_kind), doc_url.map_or(P::N, P::S), val_p(form_fields), P::S(now_ts()), P::S(now_ts())]).await?;
    if let Some(c) = course_id.flatten() {
        run(&st.pg, "UPDATE ob_template_items SET course_id = ? WHERE id = ?", &[P::I(c), P::I(id)]).await?;
    }
    audit(&st.pg, u.id, "onboarding.template.item", "ob_template", Some(vi(&t, "id")), &format!("Thêm đầu mục mẫu: {title}")).await;
    emit(&st, "onboarding.template.updated", "ob_template", vi(&t, "id"), u.id);
    Ok(ok(json!({ "id": id })))
}
async fn load_tpl_item(db: &PgPool, iid: &str) -> Result<Value, Response> {
    let id = id_param(iid, "đầu mục").await?;
    let i = one(db, "SELECT * FROM ob_template_items WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| nf("Không tìm thấy đầu mục"))?;
    get_template(db, vi(&i, "template_id")).await.ok_or_else(|| nf("Không tìm thấy đầu mục"))?;
    Ok(i)
}
async fn template_item_put(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let i = load_tpl_item(&st.pg, &iid).await?;
    let mut owner_type = body_str(&b, "owner_type").unwrap_or_else(|| vs(&i, "owner_type"));
    let mut owner_role = body_str(&b, "owner_role").or_else(|| Some(vs(&i, "owner_role")).filter(|s| !s.is_empty()));
    let mut owner_user_id = body_int(&b, "owner_user_id").or(i.get("owner_user_id").and_then(|x| x.as_i64()));
    let item_kind = body_str(&b, "item_kind").unwrap_or_else(|| vs(&i, "item_kind"));
    if SELF_KINDS.contains(&item_kind.as_str()) {
        owner_type = "employee".into();
        owner_role = None;
        owner_user_id = None;
    } else if owner_type == "role" {
        let Some(r) = &owner_role else { return Err(bad("Cần chọn vai trò phụ trách")) };
        if count(&st.pg, "SELECT 1 FROM roles WHERE code = ?", &[P::S(r.clone())]).await == 0 {
            return Err(bad("Cần chọn vai trò phụ trách"));
        }
        owner_user_id = None;
    } else if owner_type == "user" {
        if !is_active_user(&st.pg, owner_user_id).await {
            return Err(bad("Cần chọn người phụ trách đang làm việc"));
        }
        owner_role = None;
    } else {
        owner_role = None;
        owner_user_id = None;
    }
    let title = body_str(&b, "title").unwrap_or_else(|| vs(&i, "title"));
    let course_id = course_of(&st.pg, &b, &item_kind).await?;
    if let Some(c) = course_id {
        run(&st.pg, "UPDATE ob_template_items SET course_id = ? WHERE id = ?", &[c.map_or(P::N, P::I), P::I(vi(&i, "id"))]).await?;
    }
    let _ = run(&st.pg, "UPDATE ob_template_items SET title = ?, description = COALESCE(?, description), owner_type = ?, owner_role = ?, owner_user_id = ?, \
        due_days = COALESCE(?, due_days), require_approval = COALESCE(?, require_approval), item_kind = ?, doc_url = COALESCE(?, doc_url), \
        form_fields = ?, updated_at = ? WHERE id = ?",
        &[P::S(title.clone()), body_str(&b, "description").map_or(P::N, P::S), P::S(owner_type), owner_role.map_or(P::N, P::S), owner_user_id.map_or(P::N, P::I),
          b.get("due_days").and_then(|x| x.as_i64()).map_or(P::N, P::I), body_bool(&b, "require_approval").map_or(P::N, |v| P::I(v as i64)), P::S(item_kind.clone()),
          body_str(&b, "doc_url").map_or(P::N, P::S), val_p(clean_form_fields(&b).unwrap_or(if item_kind == "form" && vs(&i, "form_fields").is_empty() { json!(serde_json::to_string(DEFAULT_FORM_FIELDS).unwrap()) } else { i["form_fields"].clone() })),
          P::S(now_ts()), P::I(vi(&i, "id"))]).await?;
    audit(&st.pg, u.id, "onboarding.template.item", "ob_template", Some(vi(&i, "template_id")), &format!("Sửa đầu mục mẫu: {title}")).await;
    emit(&st, "onboarding.template.updated", "ob_template", vi(&i, "template_id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn template_item_delete(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let i = load_tpl_item(&st.pg, &iid).await?;
    let _ = run(&st.pg, "UPDATE ob_template_items SET deleted_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(vi(&i, "id"))]).await;
    audit(&st.pg, u.id, "onboarding.template.item", "ob_template", Some(vi(&i, "template_id")), &format!("Xóa đầu mục mẫu: {}", vs(&i, "title"))).await;
    emit(&st, "onboarding.template.updated", "ob_template", vi(&i, "template_id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn template_put(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let t = load_tpl(&st.pg, &tid).await?;
    if b.get("name").is_some() && body_str(&b, "name").is_none() {
        return Err(bad("Tên mẫu là bắt buộc"));
    }
    let cut = |k: &str, n: usize| body_str(&b, k).map_or(P::N, |v| P::S(v.chars().take(n).collect()));
    // description gửi chuỗi rỗng ⇒ xóa; không gửi ⇒ giữ nguyên
    run(&st.pg, "UPDATE ob_templates SET name = COALESCE(?, name), description = CASE WHEN ? THEN ? ELSE description END, active = COALESCE(?, active), updated_at = ? WHERE id = ?",
        &[cut("name", 200), P::I(b.get("description").is_some() as i64), cut("description", 3000), body_bool(&b, "active").map_or(P::N, |v| P::I(v as i64)), P::S(now_ts()), P::I(vi(&t, "id"))]).await?;
    audit(&st.pg, u.id, "onboarding.template.update", "ob_template", Some(vi(&t, "id")), &format!("Cập nhật mẫu quy trình: {}", vs(&t, "name"))).await;
    emit(&st, "onboarding.template.updated", "ob_template", vi(&t, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn template_delete(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let t = load_tpl(&st.pg, &tid).await?;
    let _ = run(&st.pg, "UPDATE ob_templates SET deleted_at = ?, updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::S(now_ts()), P::I(vi(&t, "id"))]).await;
    audit(&st.pg, u.id, "onboarding.template.delete", "ob_template", Some(vi(&t, "id")), &format!("Xóa mẫu quy trình: {}", vs(&t, "name"))).await;
    emit(&st, "onboarding.template.deleted", "ob_template", vi(&t, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn template_copy(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let t = load_tpl(&st.pg, &tid).await?;
    let name = format!("{} (bản sao)", vs(&t, "name")).chars().take(200).collect::<String>();
    let nid = insert_id(&st.pg, "INSERT INTO ob_templates (kind, name, description, active, created_by, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)",
        &[P::S(vs(&t, "kind")), P::S(name.clone()), t.get("description").cloned().map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))), P::I(u.id), P::S(now_ts()), P::S(now_ts())]).await?;
    let mut copied: Vec<(i64, Option<i64>)> = vec![];
    for i in template_items(&st.pg, vi(&t, "id")).await {
        let _ = insert_id(&st.pg, "INSERT INTO ob_template_items (template_id, sort_order, title, description, owner_type, owner_role, owner_user_id, due_days, require_approval, item_kind, doc_url, form_fields, created_at, updated_at) \
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[P::I(nid), P::I(vi(&i, "sort_order")), P::S(vs(&i, "title")), i.get("description").cloned().map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))), P::S(vs(&i, "owner_type")),
              i.get("owner_role").cloned().map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))), i.get("owner_user_id").and_then(|x| x.as_i64()).map_or(P::N, P::I), P::I(vi(&i, "due_days")),
              P::I(vi(&i, "require_approval")), P::S(if vs(&i, "item_kind").is_empty() { "task".into() } else { vs(&i, "item_kind") }),
              i.get("doc_url").cloned().map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))), i.get("form_fields").cloned().map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))),
              P::S(now_ts()), P::S(now_ts())]).await
            .inspect(|new_id| {
                copied.push((*new_id, i.get("course_id").and_then(|c| c.as_i64())));
            });
    }
    for (item_id, course) in copied {
        if let Some(c) = course {
            run(&st.pg, "UPDATE ob_template_items SET course_id = ? WHERE id = ?", &[P::I(c), P::I(item_id)]).await?;
        }
    }
    audit(&st.pg, u.id, "onboarding.template.copy", "ob_template", Some(nid), &format!("Sao chép mẫu quy trình: {}", vs(&t, "name"))).await;
    emit(&st, "onboarding.template.created", "ob_template", nid, u.id);
    Ok(ok(json!({ "id": nid })))
}
async fn template_reorder(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let t = load_tpl(&st.pg, &tid).await?;
    let Some(ids) = b.get("ids").and_then(|x| x.as_array()) else { return Err(bad("Thứ tự là bắt buộc")) };
    for (idx, id) in ids.iter().enumerate() {
        if let Some(id) = id.as_i64() {
            let _ = run(&st.pg, "UPDATE ob_template_items SET sort_order = ? WHERE id = ? AND template_id = ?", &[P::I(idx as i64 + 1), P::I(id), P::I(vi(&t, "id"))]).await;
        }
    }
    Ok(ok(json!({ "ok": true })))
}
async fn template_preview(State(st): State<AppState>, Staff(u): Staff, Path(tid): Path<String>, Query(q): Query<HashMap<String, String>>, h: HeaderMap) -> Out {
    let _ = &h;
    need_manage(&u)?;
    let t = load_tpl(&st.pg, &tid).await?;
    let Some(emp_id) = q.get("employee_id").and_then(|s| s.parse::<i64>().ok()) else { return Err(bad("Cần chọn nhân sự")) };
    let emp = one(&st.pg, "SELECT u.id, u.full_name, u.username, u.department_id, u.status, u.manager_id, u.title, d.name AS department_name \
        FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ? AND u.deleted_at IS NULL", &[P::I(emp_id)]).await;
    let Some(emp) = emp else { return Err(bad("Cần chọn nhân sự")) };
    let start = q.get("start_date").cloned().unwrap_or_else(today);
    if !is_date(&start) {
        return Err(bad("Ngày bắt đầu không hợp lệ"));
    }
    Ok(ok(json!({ "employee": emp, "start_date": start, "manager_id": direct_manager_of(&st.pg, emp_id).await, "items": preview(&st.pg, &t, emp_id, &start).await })))
}

// ── QUY TRÌNH ────────────────────────────────────────────────────────────────────────────────
fn list_query(u: &User, q: &HashMap<String, String>) -> (String, Vec<P>) {
    let mut w = vec!["p.deleted_at IS NULL".to_string()];
    let (vw, vps) = visible_where(u, "p");
    w.push(vw);
    let mut ps = vps;
    match q.get("scope").map(String::as_str) {
        Some("mine") => {
            w.push("EXISTS (SELECT 1 FROM ob_items x WHERE x.process_id = p.id AND x.owner_id = ? AND x.status IN ('open','pending'))".into());
            ps.push(P::I(u.id));
        }
        Some("me") => {
            w.push("p.employee_id = ?".into());
            ps.push(P::I(u.id));
        }
        Some("team") => {
            w.push("(p.manager_id = ? OR EXISTS (SELECT 1 FROM users eu WHERE eu.id = p.employee_id AND eu.manager_id = ?))".into());
            ps.push(P::I(u.id));
            ps.push(P::I(u.id));
        }
        _ => {}
    }
    if let Some(k) = q.get("kind").filter(|k| !label_of(KINDS, k).is_empty()) {
        w.push("p.kind = ?".into());
        ps.push(P::S(k.clone()));
    }
    if let Some(s) = q.get("status").filter(|s| !label_of(PROC_STATUS, s).is_empty()) {
        w.push("p.status = ?".into());
        ps.push(P::S(s.clone()));
    }
    if let Some(qq) = q.get("q").filter(|s| !s.is_empty()) {
        w.push("(e.full_name LIKE ? OR p.template_name LIKE ?)".into());
        ps.push(P::S(format!("%{qq}%")));
        ps.push(P::S(format!("%{qq}%")));
    }
    (w.join(" AND "), ps)
}
/// Đối soát các quy trình đang chạy có đầu mục lệch trạng thái công việc liên kết (kể cả việc đã bị xóa).
/// Dòng 522 — ĐỒNG BỘ THEO SỰ KIỆN: gọi ngay khi một công việc đổi trạng thái, thay vì chờ vòng quét
/// mỗi phút hoặc chờ ai đó mở trang. Chỉ đối soát ĐÚNG những quy trình có đầu mục gắn công việc này,
/// nên rẻ hơn hẳn `reconcile_stale` (quét toàn bộ).
///
/// Tại sao không phải event bus: bản Rust không có bus nội bộ; cầu sự kiện sang Node chỉ chạy khi bật.
/// Gọi thẳng như thế này là đường ngắn nhất mà vẫn đúng — và `reconcile_stale` vẫn giữ làm lưới đỡ cho
/// những thay đổi đến từ nơi khác (Node, nhập liệu trực tiếp).
pub(crate) async fn on_task_changed(db: &PgPool, task_id: i64) {
    if task_id <= 0 {
        return;
    }
    let rows = all(
        db,
        "SELECT DISTINCT i.process_id AS id FROM ob_items i JOIN ob_processes p ON p.id = i.process_id          WHERE i.task_id = ? AND p.deleted_at IS NULL AND p.status <> 'cancelled'",
        &[P::I(task_id)],
    )
    .await;
    for r in rows {
        reconcile(db, vi(&r, "id")).await;
    }
}

async fn reconcile_stale(db: &PgPool) {
    let rows = all(db, "SELECT DISTINCT i.process_id AS id FROM ob_items i JOIN ob_processes p ON p.id = i.process_id LEFT JOIN tasks t ON t.id = i.task_id \
        WHERE p.deleted_at IS NULL AND p.status <> 'cancelled' AND ((i.task_id IS NOT NULL AND (t.id IS NULL OR t.deleted_at IS NOT NULL \
          OR (t.status = 'done') <> (i.status = 'done') OR (t.status = 'cancelled') <> (i.status = 'skipped' AND i.note = 'Công việc liên kết đã bị hủy'))) \
          OR (p.status = 'active' AND i.status IN ('open','pending') AND EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = i.course_id AND e.user_id = p.employee_id AND e.status = 'completed')))", &[]).await;
    for r in rows {
        reconcile(db, vi(&r, "id")).await;
    }
}
async fn processes_list(State(st): State<AppState>, Staff(u): Staff, Query(q): Query<HashMap<String, String>>) -> Out {
    reconcile_stale(&st.pg).await;
    let (w, ps) = list_query(&u, &q);
    let mut all_ps = vec![P::S(today())];
    all_ps.extend(ps);
    let rows = all(&st.pg, &format!("{PROC_LIST_SQL}{w} ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'done' THEN 1 ELSE 2 END, p.start_date DESC, p.id DESC LIMIT 500"), &all_ps).await;
    let rows: Vec<Value> = rows.into_iter().map(|p| { let mut o = p.as_object().cloned().unwrap_or_default(); o.insert("pct".into(), json!(pct_of(&p))); Value::Object(o) }).collect();
    if q.get("format").map(String::as_str) == Some("csv") {
        return Ok(processes_csv(&rows));
    }
    Ok(ok(json!(rows)))
}
fn processes_csv(rows: &[Value]) -> Response {
    let header = ["Mã", "Loại", "Nhân sự", "Phòng", "Mẫu quy trình", "Ngày bắt đầu", "Hạn dự kiến", "Số đầu mục", "Hoàn thành", "Bỏ qua", "Quá hạn", "Tiến độ (%)", "Trạng thái", "Ngày hoàn thành", "Hết thử việc"];
    let n = |p: &Value, k: &str| vi(p, k).to_string();
    let data = rows.iter().map(|p| vec![
        n(p, "id"), label_of(KINDS, &vs(p, "kind")).to_string(), vs(p, "employee_name"), vs(p, "department_name"), vs(p, "template_name"), vs(p, "start_date"), vs(p, "end_date"),
        n(p, "item_total"), n(p, "item_done"), n(p, "item_skipped"), n(p, "item_overdue"), n(p, "pct"), label_of(PROC_STATUS, &vs(p, "status")).to_string(), vs(p, "completed_at"), vs(p, "probation_end"),
    ]).collect();
    csv_response("hoi-nhap-nghi-viec.csv", &header, data)
}
async fn counts(State(st): State<AppState>, Staff(u): Staff) -> Out {
    let mut out = serde_json::Map::new();
    for (key, scope) in [("all", ""), ("mine", "mine"), ("me", "me"), ("team", "team")] {
        let mut q = HashMap::new();
        if !scope.is_empty() {
            q.insert("scope".to_string(), scope.to_string());
        }
        q.insert("status".to_string(), "active".to_string());
        let (w, ps) = list_query(&u, &q);
        let n = count(&st.pg, &format!("SELECT 1 FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id WHERE {w}"), &ps).await;
        out.insert(key.into(), json!(n));
    }
    Ok(ok(Value::Object(out)))
}
/// Khởi tạo quy trình (API `POST /processes`, tương đương `onboardingService.start`).
async fn start_process(st: &AppState, u: &User, b: &Value) -> Result<Value, Response> {
    let Some(employee_id) = body_int(b, "employee_id") else { return Err(bad("Nhân sự là bắt buộc")) };
    let Some(tpl_id) = body_int(b, "template_id") else { return Err(bad("Mẫu quy trình là bắt buộc")) };
    let start_date = body_str(b, "start_date").unwrap_or_else(today);
    if !is_date(&start_date) {
        return Err(bad("Ngày bắt đầu không hợp lệ"));
    }
    let tpl = get_template(&st.pg, tpl_id).await.ok_or_else(|| nf("Không tìm thấy mẫu quy trình đang áp dụng"))?;
    if vi(&tpl, "active") == 0 {
        return Err(nf("Không tìm thấy mẫu quy trình đang áp dụng"));
    }
    let emp = one(&st.pg, "SELECT u.*, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ? AND u.deleted_at IS NULL", &[P::I(employee_id)]).await
        .ok_or_else(|| nf("Không tìm thấy nhân sự"))?;
    let kind = vs(&tpl, "kind");
    if kind == "onboard" && vs(&emp, "status") != "active" {
        return Err(bad("Tài khoản nhân sự đang bị khóa. Mở khóa tài khoản trước khi khởi tạo quy trình hội nhập."));
    }
    if count(&st.pg, "SELECT 1 FROM ob_processes WHERE employee_id = ? AND kind = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(employee_id), P::S(kind.clone())]).await > 0 {
        return Err(cf(format!("{} đang có quy trình {} chưa hoàn thành", vs(&emp, "full_name"), label_of(KINDS, &kind).to_lowercase())));
    }
    let probation = body_str(b, "probation_end");
    if let Some(p) = &probation {
        if !is_date(p) || *p < start_date {
            return Err(bad("Ngày hết thử việc phải sau ngày bắt đầu"));
        }
    }
    let mut items = preview(&st.pg, &tpl, employee_id, &start_date).await;
    if items.is_empty() {
        return Err(bad("Mẫu quy trình chưa có đầu mục nào"));
    }
    if let Some(overrides) = b.get("owners").and_then(|x| x.as_object()) {
        for it in items.iter_mut() {
            let tiid = vi(it, "template_item_id").to_string();
            // Có khóa với giá trị `0`/`null` = bỏ người mặc định (để "Chưa xác định"); không có khóa = giữ mặc định.
            if let Some(raw) = overrides.get(&tiid) {
                if SELF_KINDS.contains(&vs(it, "item_kind").as_str()) {
                    continue;
                }
                let Some(o) = raw.as_i64().filter(|o| *o != 0) else {
                    if raw.is_null() || raw.as_i64() == Some(0) {
                        it["owner_id"] = Value::Null;
                    }
                    continue;
                };
                if !is_active_user(&st.pg, Some(o)).await {
                    return Err(bad(format!("Người phụ trách đầu mục “{}” không hợp lệ", vs(it, "title"))));
                }
                it["owner_id"] = json!(o);
            }
        }
    }
    let manager_id = direct_manager_of(&st.pg, employee_id).await;
    let end_date = items.iter().map(|i| vs(i, "due_date")).fold(start_date.clone(), |m, d| if d > m { d } else { m });
    let note = body_str(b, "note");
    let t = now_ts();
    let pid = insert_id(&st.pg, "INSERT INTO ob_processes (kind, template_id, template_name, employee_id, department_id, manager_id, start_date, end_date, status, note, probation_end, created_by, created_at, updated_at) \
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)",
        &[P::S(kind.clone()), P::I(vi(&tpl, "id")), P::S(vs(&tpl, "name")), P::I(employee_id), emp.get("department_id").and_then(|x| x.as_i64()).map_or(P::N, P::I), manager_id.map_or(P::N, P::I),
          P::S(start_date.clone()), P::S(end_date), note.map_or(P::N, P::S), probation.map_or(P::N, P::S), P::I(u.id), P::S(t.clone()), P::S(t.clone())]).await?;
    let p = get_process(&st.pg, pid).await.unwrap();
    let mut task_count = 0i64;
    for (idx, it) in items.iter().enumerate() {
        let self_kind = SELF_KINDS.contains(&vs(it, "item_kind").as_str());
        let owner_id = it.get("owner_id").and_then(|x| x.as_i64()).filter(|o| *o != 0);
        let iid = insert_id(&st.pg, "INSERT INTO ob_items (process_id, template_item_id, sort_order, title, description, owner_type, owner_role, owner_id, due_date, require_approval, status, note, item_kind, doc_url, form_fields, created_at, updated_at) \
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[P::I(pid), P::I(vi(it, "template_item_id")), P::I(idx as i64 + 1), P::S(vs(it, "title")), it.get("description").cloned().map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))),
              P::S(if self_kind { "employee".into() } else { vs(it, "owner_type") }), it.get("owner_role").cloned().filter(|v| !v.is_null()).map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))),
              owner_id.map_or(P::N, P::I), P::S(vs(it, "due_date")), P::I(vi(it, "require_approval")), P::S(if self_kind { "pending".into() } else { "open".into() }),
              if owner_id.is_none() { P::S("Chưa xác định người phụ trách".into()) } else { P::N },
              P::S(vs(it, "item_kind")), it.get("doc_url").cloned().filter(|v| !v.is_null()).map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))),
              it.get("form_fields").cloned().filter(|v| !v.is_null()).map_or(P::N, |v| v.as_str().map_or(P::N, |s| P::S(s.into()))), P::S(t.clone()), P::S(t.clone())]).await?;
        if let Some(course) = it.get("course_id").and_then(|c| c.as_i64()) {
            run(&st.pg, "UPDATE ob_items SET course_id = ? WHERE id = ?", &[P::I(course), P::I(iid)]).await?;
            // Ghi danh luôn để người mới thấy khóa trong "Khóa của tôi".
            let training = crate::training::TrainingService::new(st.pg.clone());
            if let Some(c) = training.get_course(course).await {
                training.enroll(&c, &[employee_id], u.id, "onboarding", None).await;
            }
        }
        let item = get_item(&st.pg, iid).await.unwrap();
        if let Some(tid) = create_task(&st.tasks, &st.pg, u, &p, &item).await {
            let _ = run(&st.pg, "UPDATE ob_items SET task_id = ? WHERE id = ?", &[P::I(tid), P::I(iid)]).await;
            task_count += 1;
        }
    }
    hist(&st.pg, pid, Some(u.id), "create", &format!("khởi tạo quy trình {} theo mẫu “{}”, {} đầu mục, giao {task_count} công việc", label_of(KINDS, &kind).to_lowercase(), vs(&tpl, "name"), items.len())).await;
    notify(&st.pg, &[employee_id, manager_id.unwrap_or(0)], "onboarding.start",
        &if kind == "onboard" { format!("Bắt đầu quy trình hội nhập: {}", vs(&emp, "full_name")) } else { format!("Bắt đầu quy trình nghỉ việc, chuyển công tác: {}", vs(&emp, "full_name")) },
        &format!("Ngày bắt đầu {}, {} đầu mục", fmt_d(&start_date), items.len()), &format!("/onboarding/{pid}"), Some(u.id)).await;
    audit(&st.pg, u.id, "onboarding.process.create", "ob_process", Some(pid), &format!("Khởi tạo {}: {}", label_of(KINDS, &kind).to_lowercase(), vs(&emp, "full_name"))).await;
    emit(st, "onboarding.process.created", "ob_process", pid, u.id);
    Ok(json!({ "id": pid, "items": items.len(), "tasks": task_count }))
}
/// Khởi tạo hội nhập cho người vừa trúng tuyển (gọi từ Tuyển dụng). Trả `(id quy trình, lý do không tạo)`;
/// lỗi ở đây không hủy việc chuyển thành nhân sự.
pub(crate) async fn start_for_hire(st: &AppState, u: &User, employee_id: i64, template_id: Option<i64>, start_date: &str) -> (Option<i64>, Option<String>) {
    let explicit = template_id.is_some_and(|t| t != 0);
    let tpl = match template_id {
        Some(0) => return (None, None),
        Some(t) => Some(t),
        None => default_template_id(&st.pg, "onboard").await,
    };
    let Some(tpl) = tpl else { return (None, None) };
    if need_manage(u).is_err() {
        return (None, explicit.then(|| "Chưa khởi tạo hội nhập: bạn không có quyền quản lý quy trình hội nhập".into()));
    }
    let body = json!({ "employee_id": employee_id, "template_id": tpl, "start_date": start_date });
    match start_process(st, u, &body).await {
        Ok(v) => (v["id"].as_i64(), None),
        Err(resp) => {
            let bytes = axum::body::to_bytes(resp.into_body(), 16 * 1024).await.unwrap_or_default();
            let why = serde_json::from_slice::<Value>(&bytes).ok().and_then(|v| v["error"].as_str().map(String::from)).unwrap_or_else(|| "lỗi máy chủ".into());
            (None, Some(format!("Chưa khởi tạo được hội nhập: {why}")))
        }
    }
}
async fn processes_create(State(st): State<AppState>, Staff(u): Staff, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    Ok(ok(start_process(&st, &u, &b).await?))
}
async fn load_process(db: &PgPool, u: &User, id: &str) -> Result<Value, Response> {
    let id = id_param(id, "quy trình").await?;
    let p = get_process(db, id).await.ok_or_else(|| nf("Không tìm thấy quy trình"))?;
    if !can_view(db, u, &p).await {
        return Err(fb("Bạn không có quyền xem quy trình này"));
    }
    Ok(p)
}
async fn process_get(State(st): State<AppState>, Staff(u): Staff, Path(id): Path<String>) -> Out {
    let p = load_process(&st.pg, &u, &id).await?;
    reconcile(&st.pg, vi(&p, "id")).await;
    let p = get_process(&st.pg, vi(&p, "id")).await.unwrap();
    let mut out = one(&st.pg, &format!("{PROC_LIST_SQL}p.id = ?"), &[P::S(today()), P::I(vi(&p, "id"))]).await.unwrap().as_object().cloned().unwrap();
    out.insert("pct".into(), json!(pct_of(&Value::Object(out.clone()))));
    out.insert("progress".into(), progress(&st.pg, vi(&p, "id")).await);
    let manage = can_manage_process(&u, &p);
    let td = today();
    let mut items = vec![];
    for i in process_items(&st.pg, vi(&p, "id")).await {
        let active_task = i.get("task_id").and_then(|x| x.as_i64()).filter(|t| *t != 0).is_some()
            && i.get("task_deleted_at").is_none_or(|v| v.is_null())
            && OPEN_TASK.contains(&vs(&i, "task_status").as_str());
        let is_owner = vi(&i, "owner_id") == u.id;
        let is_open = OPEN_ITEM.contains(&vs(&i, "status").as_str());
        let self_kind = SELF_KINDS.contains(&vs(&i, "item_kind").as_str());
        let is_emp = vi(&p, "employee_id") == u.id;
        let task_done_locked = i.get("task_id").and_then(|x| x.as_i64()).filter(|t| *t != 0).is_some() && vs(&i, "task_status") == "done" && i.get("task_deleted_at").is_none_or(|v| v.is_null());
        let mut o = i.as_object().cloned().unwrap();
        o.insert("form_fields".into(), json!(parse_arr(&vs(&i, "form_fields"))));
        o.insert("active_task".into(), json!(active_task));
        o.insert("overdue".into(), json!(is_open && vs(&i, "due_date") < td));
        let docs = if vs(&i, "item_kind") == "read_ack" && vi(&i, "template_item_id") != 0 {
            all(&st.pg, "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, up.full_name AS uploaded_by_name FROM files f LEFT JOIN users up ON up.id = f.uploaded_by \
                WHERE f.entity = 'ob_template_item' AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id", &[P::I(vi(&i, "template_item_id"))]).await
        } else {
            vec![]
        };
        o.insert("docs".into(), json!(docs));
        o.insert("change_request".into(), linked_change(&st.pg, &i, "id, status, review_note, created_at").await);
        o.insert("can".into(), json!({
            "done": is_open && !active_task && vs(&p, "status") == "active" && (manage || (is_owner && !self_kind)),
            "skip": is_open && !active_task && vs(&p, "status") == "active" && manage,
            "reopen": !is_open && !active_task && vs(&p, "status") != "cancelled" && manage && !task_done_locked,
            "assign": is_open && !active_task && vs(&p, "status") == "active" && manage && !self_kind,
            "note": is_owner || manage,
            "start": self_kind && is_emp && vs(&i, "status") == "pending" && vs(&p, "status") == "active",
            "ack": vs(&i, "item_kind") == "read_ack" && is_emp && is_open && vs(&p, "status") == "active",
            "form": vs(&i, "item_kind") == "form" && is_emp && is_open && vs(&p, "status") == "active",
        }));
        items.push(Value::Object(o));
    }
    out.insert("items".into(), json!(items));
    out.insert("employee".into(), one(&st.pg, "SELECT u.id, u.full_name, u.username, u.department_id, u.status, u.joined_at, u.manager_id, u.title, d.name AS department_name, pos.name AS position_name \
        FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions pos ON pos.id = u.position_id WHERE u.id = ? AND u.deleted_at IS NULL", &[P::I(vi(&p, "employee_id"))]).await.unwrap_or_default());
    out.insert("history".into(), json!(all(&st.pg, "SELECT h.*, u.full_name AS user_name FROM ob_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.process_id = ? ORDER BY h.id DESC LIMIT 200", &[P::I(vi(&p, "id"))]).await));
    out.insert("can".into(), json!({ "manage": manage && vs(&p, "status") != "cancelled", "cancel": manage && vs(&p, "status") == "active", "attach": manage || vi(&p, "employee_id") == u.id }));
    out.insert("waiting".into(), json!(vs(&p, "status") == "active" && vs(&p, "start_date") > td));
    out.insert("has_tasks".into(), json!(true));
    Ok(ok(Value::Object(out)))
}
async fn process_put(State(st): State<AppState>, Staff(u): Staff, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = load_process(&st.pg, &u, &id).await?;
    if !can_manage_process(&u, &p) {
        return Err(fb("Chỉ người quản lý quy trình được sửa"));
    }
    let note_set = b.get("note").is_some();
    let probation_set = b.get("probation_end").is_some();
    let note = body_str(&b, "note").map(|s| s.chars().take(3000).collect::<String>());
    let probation = body_str(&b, "probation_end");
    if let Some(pr) = &probation {
        if !is_date(pr) || *pr < vs(&p, "start_date") {
            return Err(bad("Ngày hết thử việc phải sau ngày bắt đầu"));
        }
    }
    run(&st.pg, "UPDATE ob_processes SET note = CASE WHEN ? THEN ? ELSE note END, probation_end = CASE WHEN ? THEN ? ELSE probation_end END, updated_at = ? WHERE id = ?",
        &[P::I(note_set as i64), note.map_or(P::N, P::S), P::I(probation_set as i64), probation.clone().map_or(P::N, P::S), P::S(now_ts()), P::I(vi(&p, "id"))]).await?;
    let mut parts = vec![];
    if note_set {
        parts.push("cập nhật ghi chú quy trình".to_string());
    }
    if probation_set {
        parts.push(format!("đặt ngày hết thử việc {}", probation.as_deref().map_or_else(|| "(bỏ trống)".to_string(), fmt_d)));
    }
    hist(&st.pg, vi(&p, "id"), Some(u.id), "update", &if parts.is_empty() { "cập nhật quy trình".into() } else { parts.join(", ") }).await;
    audit(&st.pg, u.id, "onboarding.process.update", "ob_process", Some(vi(&p, "id")), &format!("Cập nhật quy trình #{}", vi(&p, "id"))).await;
    emit(&st, "onboarding.process.updated", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn process_cancel(State(st): State<AppState>, Staff(u): Staff, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = load_process(&st.pg, &u, &id).await?;
    if !can_manage_process(&u, &p) {
        return Err(fb("Chỉ người quản lý quy trình được hủy"));
    }
    if vs(&p, "status") != "active" {
        return Err(bad("Quy trình không còn đang thực hiện"));
    }
    let Some(reason) = body_str(&b, "reason") else { return Err(bad("Lý do hủy là bắt buộc")) };
    let _ = run(&st.pg, "UPDATE ob_processes SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ?",
        &[P::S(now_ts()), P::I(u.id), P::S(reason.clone()), P::S(now_ts()), P::I(vi(&p, "id"))]).await?;
    hist(&st.pg, vi(&p, "id"), Some(u.id), "cancel", &format!("hủy quy trình: {reason}")).await;
    let open_task_ids: Vec<i64> = all(&st.pg, "SELECT task_id FROM ob_items WHERE process_id = ? AND status IN ('open','pending') AND task_id IS NOT NULL", &[P::I(vi(&p, "id"))]).await
        .iter().map(|x| vi(x, "task_id")).collect();
    let mut cancelled = 0i64;
    for tid in &open_task_ids {
        if let Some(t) = one(&st.pg, "SELECT status FROM tasks WHERE id = ?", &[P::I(*tid)]).await {
            if !matches!(vs(&t, "status").as_str(), "done" | "cancelled") {
                let r = run(&st.pg, "UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(*tid)]).await.unwrap_or(0);
                if r > 0 {
                    cancelled += 1;
                    let _ = run(&st.pg, "INSERT INTO task_history (task_id, user_id, action, text, created_at) VALUES (?, ?, 'cancel', ?, ?)",
                        &[P::I(*tid), P::I(u.id), P::S(format!("hủy quy trình hội nhập – nghỉ việc #{}: {reason}", vi(&p, "id"))), P::S(now_ts())]).await;
                }
            }
        }
    }
    let open_tasks = open_task_ids.len() as i64 - cancelled;
    notify(&st.pg, &watchers(&st.pg, vi(&p, "id")).await, "onboarding.cancel",
        &format!("Đã hủy quy trình {}: {}", label_of(KINDS, &vs(&p, "kind")).to_lowercase(), name_of(&st.pg, Some(vi(&p, "employee_id"))).await), &reason, &format!("/onboarding/{}", vi(&p, "id")), Some(u.id)).await;
    audit(&st.pg, u.id, "onboarding.process.cancel", "ob_process", Some(vi(&p, "id")), &format!("Hủy quy trình #{}", vi(&p, "id"))).await;
    emit(&st, "onboarding.process.cancelled", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true, "open_tasks": open_tasks, "cancelled_tasks": cancelled })))
}
async fn process_item_add(State(st): State<AppState>, Staff(u): Staff, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = load_process(&st.pg, &u, &id).await?;
    if !can_manage_process(&u, &p) || vs(&p, "status") != "active" {
        return Err(fb("Chỉ người quản lý quy trình đang thực hiện được thêm đầu mục"));
    }
    let Some(title) = body_str(&b, "title").map(|s| s.chars().take(400).collect::<String>()) else { return Err(bad("Nội dung đầu mục là bắt buộc")) };
    let Some(due) = body_str(&b, "due_date") else { return Err(bad("Hạn là bắt buộc")) };
    if !is_date(&due) {
        return Err(bad("Hạn không hợp lệ"));
    }
    let owner_id = body_int(&b, "owner_id");
    if let Some(o) = owner_id {
        if !is_active_user(&st.pg, Some(o)).await {
            return Err(bad("Người phụ trách không hợp lệ"));
        }
    }
    let require_approval = body_bool(&b, "require_approval").unwrap_or(false);
    let max = one(&st.pg, "SELECT COALESCE(MAX(sort_order), 0) AS m FROM ob_items WHERE process_id = ?", &[P::I(vi(&p, "id"))]).await.map(|r| vi(&r, "m")).unwrap_or(0);
    let t = now_ts();
    let iid = insert_id(&st.pg, "INSERT INTO ob_items (process_id, sort_order, title, description, owner_type, owner_id, due_date, require_approval, status, note, item_kind, created_at, updated_at) \
        VALUES (?, ?, ?, ?, 'user', ?, ?, ?, 'open', ?, 'task', ?, ?)",
        &[P::I(vi(&p, "id")), P::I(max + 1), P::S(title.clone()), body_str(&b, "description").map_or(P::N, P::S), owner_id.map_or(P::N, P::I), P::S(due.clone()), P::I(require_approval as i64),
          if owner_id.is_none() { P::S("Chưa xác định người phụ trách".into()) } else { P::N }, P::S(t.clone()), P::S(t.clone())]).await?;
    let item = get_item(&st.pg, iid).await.unwrap();
    if let Some(tid) = create_task(&st.tasks, &st.pg, &u, &p, &item).await {
        let _ = run(&st.pg, "UPDATE ob_items SET task_id = ? WHERE id = ?", &[P::I(tid), P::I(iid)]).await;
    }
    if due > vs(&p, "end_date") {
        let _ = run(&st.pg, "UPDATE ob_processes SET end_date = ?, updated_at = ? WHERE id = ?", &[P::S(due.clone()), P::S(now_ts()), P::I(vi(&p, "id"))]).await;
    }
    let assigned = match owner_id {
        Some(o) => format!(", giao {}", name_of(&st.pg, Some(o)).await),
        None => String::new(),
    };
    hist(&st.pg, vi(&p, "id"), Some(u.id), "item.add", &format!("thêm đầu mục “{title}”{assigned}")).await;
    audit(&st.pg, u.id, "onboarding.item.add", "ob_process", Some(vi(&p, "id")), &format!("Thêm đầu mục: {title}")).await;
    emit(&st, "onboarding.item.created", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "id": iid })))
}
// ── ĐẦU MỤC ──────────────────────────────────────────────────────────────────────────────────
async fn load_item(db: &PgPool, u: &User, iid: &str) -> Result<(Value, Value), Response> {
    let id = id_param(iid, "đầu mục").await?;
    let i = get_item(db, id).await.ok_or_else(|| nf("Không tìm thấy đầu mục"))?;
    let p = get_process(db, vi(&i, "process_id")).await.filter(|_| true);
    let Some(p) = p else { return Err(nf("Không tìm thấy đầu mục")) };
    if !can_view(db, u, &p).await {
        return Err(nf("Không tìm thấy đầu mục"));
    }
    Ok((i, p))
}
async fn item_put(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (i, p) = load_item(&st.pg, &u, &iid).await?;
    let manage = can_manage_process(&u, &p);
    let owner_set = b.get("owner_id").is_some();
    let due_set = body_str(&b, "due_date");
    if due_set.as_ref().is_some_and(|d| !is_date(d)) {
        return Err(bad("Hạn không hợp lệ"));
    }
    if !manage && (owner_set || due_set.is_some()) {
        return Err(fb("Chỉ người quản lý quy trình được giao lại hoặc đổi hạn"));
    }
    if !manage && vi(&i, "owner_id") != u.id {
        return Err(fb("Chỉ người phụ trách đầu mục được ghi chú"));
    }
    let active_task = has_active_task(&st.pg, &i).await;
    let new_owner = body_int(&b, "owner_id");
    let reassign = owner_set && (new_owner != i.get("owner_id").and_then(|x| x.as_i64()) || (!active_task && new_owner.is_some()));
    if (reassign || due_set.as_ref().is_some_and(|d| *d != vs(&i, "due_date"))) && active_task {
        return Err(bad("Đầu mục đang có công việc mở. Đổi người chủ trì hoặc hạn ngay trong công việc liên kết (module Công việc)."));
    }
    if reassign && (vs(&p, "status") != "active" || !OPEN_ITEM.contains(&vs(&i, "status").as_str())) {
        return Err(bad("Chỉ giao lại đầu mục đang thực hiện của quy trình đang chạy"));
    }
    if reassign && SELF_KINDS.contains(&vs(&i, "item_kind").as_str()) {
        return Err(bad("Đầu mục dành cho chính người mới: không giao cho người khác"));
    }
    if reassign {
        if let Some(o) = new_owner {
            if !is_active_user(&st.pg, Some(o)).await {
                return Err(bad("Người phụ trách không hợp lệ"));
            }
        }
    }
    let note = body_str(&b, "note");
    let mut task_id: Option<i64> = None;
    let mut parts = vec![];
    if reassign {
        let _ = run(&st.pg, "UPDATE ob_items SET owner_id = ?, task_id = NULL, note = CASE WHEN ? THEN note ELSE NULL END, updated_at = ? WHERE id = ?",
            &[new_owner.map_or(P::N, P::I), P::I(note.is_some() as i64), P::S(now_ts()), P::I(vi(&i, "id"))]).await?;
        parts.push(match new_owner {
            Some(o) => format!("giao {}", name_of(&st.pg, Some(o)).await),
            None => "giao chưa xác định".to_string(),
        });
    }
    if let Some(d) = &due_set {
        let _ = run(&st.pg, "UPDATE ob_items SET due_date = ?, updated_at = ? WHERE id = ?", &[P::S(d.clone()), P::S(now_ts()), P::I(vi(&i, "id"))]).await;
        if *d != vs(&i, "due_date") {
            parts.push(format!("hạn {}", fmt_d(d)));
        }
    }
    if let Some(n) = &note {
        let _ = run(&st.pg, "UPDATE ob_items SET note = ?, updated_at = ? WHERE id = ?", &[P::S(n.clone()), P::S(now_ts()), P::I(vi(&i, "id"))]).await;
        parts.push("ghi chú".to_string());
    }
    if reassign {
        if let Some(o) = new_owner {
            let item = get_item(&st.pg, vi(&i, "id")).await.unwrap();
            if let Some(tid) = create_task(&st.tasks, &st.pg, &u, &p, &item).await {
                let _ = run(&st.pg, "UPDATE ob_items SET task_id = ? WHERE id = ?", &[P::I(tid), P::I(vi(&i, "id"))]).await;
                task_id = Some(tid);
            }
            let _ = o;
        }
    }
    if !parts.is_empty() {
        hist(&st.pg, vi(&p, "id"), Some(u.id), "item.update", &format!("cập nhật đầu mục “{}”: {}", vs(&i, "title"), parts.join(", "))).await;
    }
    audit(&st.pg, u.id, "onboarding.item.update", "ob_process", Some(vi(&p, "id")), &format!("Cập nhật đầu mục: {}", vs(&i, "title"))).await;
    emit(&st, "onboarding.item.updated", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true, "task_id": task_id })))
}
async fn item_done(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (i, p) = load_item(&st.pg, &u, &iid).await?;
    if vs(&p, "status") != "active" {
        return Err(bad("Quy trình không còn đang thực hiện"));
    }
    if !OPEN_ITEM.contains(&vs(&i, "status").as_str()) {
        return Err(bad("Đầu mục không ở trạng thái đang thực hiện"));
    }
    let self_kind = SELF_KINDS.contains(&vs(&i, "item_kind").as_str());
    if !can_manage_process(&u, &p) && (vi(&i, "owner_id") != u.id || self_kind) {
        return Err(fb(if self_kind { "Đầu mục này hoàn thành khi người mới xác nhận đã đọc hoặc khi Tổ chức – Nhân sự duyệt thông tin khai báo" } else { "Chỉ người phụ trách hoặc người quản lý quy trình được xác nhận hoàn thành" }));
    }
    if has_active_task(&st.pg, &i).await {
        return Err(bad("Đầu mục có công việc liên kết đang mở: báo cáo kết quả công việc để đầu mục tự hoàn thành."));
    }
    let note = body_str(&b, "note");
    let _ = run(&st.pg, "UPDATE ob_items SET status = 'done', done_at = ?, done_by = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?",
        &[P::S(now_ts()), P::I(u.id), note.clone().map_or(P::N, P::S), P::S(now_ts()), P::I(vi(&i, "id"))]).await?;
    hist(&st.pg, vi(&p, "id"), Some(u.id), "item.done", &format!("xác nhận hoàn thành đầu mục “{}”{}", vs(&i, "title"), note.map_or(String::new(), |n| format!(": {n}")))).await;
    refresh_process(&st.pg, vi(&p, "id"), Some(u.id)).await;
    audit(&st.pg, u.id, "onboarding.item.done", "ob_process", Some(vi(&p, "id")), &format!("Hoàn thành đầu mục: {}", vs(&i, "title"))).await;
    emit(&st, "onboarding.item.done", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn item_skip(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (i, p) = load_item(&st.pg, &u, &iid).await?;
    if !can_manage_process(&u, &p) {
        return Err(fb("Chỉ người quản lý quy trình được bỏ qua đầu mục"));
    }
    if vs(&p, "status") != "active" || !OPEN_ITEM.contains(&vs(&i, "status").as_str()) {
        return Err(bad("Chỉ bỏ qua đầu mục đang thực hiện"));
    }
    if has_active_task(&st.pg, &i).await {
        return Err(bad("Đầu mục có công việc liên kết đang mở: hủy công việc đó trong module Công việc, đầu mục sẽ tự chuyển sang “Bỏ qua”."));
    }
    let Some(reason) = body_str(&b, "reason") else { return Err(bad("Lý do là bắt buộc")) };
    let _ = run(&st.pg, "UPDATE ob_items SET status = 'skipped', done_by = ?, done_at = NULL, note = ?, updated_at = ? WHERE id = ?",
        &[P::I(u.id), P::S(reason.clone()), P::S(now_ts()), P::I(vi(&i, "id"))]).await?;
    hist(&st.pg, vi(&p, "id"), Some(u.id), "item.skip", &format!("bỏ qua đầu mục “{}”: {reason}", vs(&i, "title"))).await;
    refresh_process(&st.pg, vi(&p, "id"), Some(u.id)).await;
    audit(&st.pg, u.id, "onboarding.item.skip", "ob_process", Some(vi(&p, "id")), &format!("Bỏ qua đầu mục: {}", vs(&i, "title"))).await;
    emit(&st, "onboarding.item.skipped", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
async fn item_reopen(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (i, p) = load_item(&st.pg, &u, &iid).await?;
    if !can_manage_process(&u, &p) {
        return Err(fb("Chỉ người quản lý quy trình được mở lại đầu mục"));
    }
    if vs(&p, "status") == "cancelled" {
        return Err(bad("Quy trình đã hủy"));
    }
    if OPEN_ITEM.contains(&vs(&i, "status").as_str()) {
        return Err(bad("Đầu mục đang thực hiện"));
    }
    let tid = i.get("task_id").and_then(|x| x.as_i64()).filter(|t| *t != 0);
    if let Some(tid) = tid {
        if let Some(t) = one(&st.pg, "SELECT status, deleted_at FROM tasks WHERE id = ?", &[P::I(tid)]).await {
            if t.get("deleted_at").is_none_or(|v| v.is_null()) && vs(&t, "status") == "done" {
                return Err(bad("Đầu mục hoàn thành theo công việc liên kết: mở lại công việc trong module Công việc."));
            }
        }
    }
    let new_status = if SELF_KINDS.contains(&vs(&i, "item_kind").as_str()) { "pending" } else { "open" };
    let _ = run(&st.pg, "UPDATE ob_items SET status = ?, done_at = NULL, done_by = NULL, task_id = NULL, change_request_id = NULL, updated_at = ? WHERE id = ?",
        &[P::S(new_status.into()), P::S(now_ts()), P::I(vi(&i, "id"))]).await?;
    hist(&st.pg, vi(&p, "id"), Some(u.id), "item.reopen", &format!("mở lại đầu mục “{}”", vs(&i, "title"))).await;
    refresh_process(&st.pg, vi(&p, "id"), Some(u.id)).await;
    audit(&st.pg, u.id, "onboarding.item.reopen", "ob_process", Some(vi(&p, "id")), &format!("Mở lại đầu mục: {}", vs(&i, "title"))).await;
    emit(&st, "onboarding.item.reopened", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}

// ── ĐẦU MỤC DÀNH CHO CHÍNH NGƯỜI MỚI ─────────────────────────────────────────────────────────
async fn load_self_item(db: &PgPool, u: &User, iid: &str) -> Result<(Value, Value), Response> {
    let (i, p) = load_item(db, u, iid).await?;
    if vi(&p, "employee_id") != u.id {
        return Err(fb("Đầu mục này dành cho chính nhân sự của quy trình"));
    }
    if !SELF_KINDS.contains(&vs(&i, "item_kind").as_str()) {
        return Err(bad("Đầu mục không phải bước tự thực hiện"));
    }
    if vs(&p, "status") != "active" {
        return Err(bad("Quy trình không còn đang thực hiện"));
    }
    Ok((i, p))
}
async fn item_start(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (i, p) = load_self_item(&st.pg, &u, &iid).await?;
    if vs(&i, "status") == "pending" {
        let _ = run(&st.pg, "UPDATE ob_items SET status = 'open', started_at = ?, updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::S(now_ts()), P::I(vi(&i, "id"))]).await;
        hist(&st.pg, vi(&p, "id"), Some(u.id), "item.start", &format!("bắt đầu thực hiện đầu mục “{}”", vs(&i, "title"))).await;
    }
    Ok(ok(json!({ "ok": true })))
}
async fn item_ack(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (i, p) = load_self_item(&st.pg, &u, &iid).await?;
    if vs(&i, "item_kind") != "read_ack" {
        return Err(bad("Đầu mục không phải bước đọc tài liệu"));
    }
    if !OPEN_ITEM.contains(&vs(&i, "status").as_str()) {
        return Err(bad("Đầu mục đã hoàn thành hoặc bỏ qua"));
    }
    if let Some(course) = i.get("course_id").and_then(|c| c.as_i64()) {
        if !course_completed(&st.pg, course, u.id).await {
            return Err(bad("Cần hoàn thành khóa học gắn với đầu mục này (đọc tài liệu, làm bài kiểm tra) trước"));
        }
    }
    let note = body_str(&b, "note").unwrap_or_else(|| "Đã đọc và xác nhận".into());
    let started = if vs(&i, "started_at").is_empty() { now_ts() } else { vs(&i, "started_at") };
    let _ = run(&st.pg, "UPDATE ob_items SET status = 'done', started_at = ?, done_at = ?, done_by = ?, note = ?, updated_at = ? WHERE id = ?",
        &[P::S(started), P::S(now_ts()), P::I(u.id), P::S(note), P::S(now_ts()), P::I(vi(&i, "id"))]).await?;
    hist(&st.pg, vi(&p, "id"), Some(u.id), "item.ack", &format!("xác nhận đã đọc, nắm nội dung: “{}”", vs(&i, "title"))).await;
    refresh_process(&st.pg, vi(&p, "id"), Some(u.id)).await;
    audit(&st.pg, u.id, "onboarding.item.ack", "ob_process", Some(vi(&p, "id")), &format!("Xác nhận đã đọc: {}", vs(&i, "title"))).await;
    emit(&st, "onboarding.item.done", "ob_process", vi(&p, "id"), u.id);
    Ok(ok(json!({ "ok": true })))
}
/// Khóa của biểu mẫu trên đầu mục; đầu mục không khai thì dùng bộ mặc định.
fn form_keys(i: &Value) -> Vec<String> {
    let keys: Vec<String> = serde_json::from_str(&vs(i, "form_fields")).unwrap_or_default();
    if keys.is_empty() { DEFAULT_FORM_FIELDS.iter().map(|s| s.to_string()).collect() } else { keys }
}
/// Đề xuất hồ sơ đang gắn với đầu mục (không kèm giá trị trường).
async fn linked_change(db: &PgPool, i: &Value, cols: &'static str) -> Value {
    let id = vi(i, "change_request_id");
    if id == 0 {
        return Value::Null;
    }
    one(db, &format!("SELECT {cols} FROM hrm_change_requests WHERE id = ?"), &[P::I(id)]).await.unwrap_or(Value::Null)
}
/// Biểu mẫu thông tin cá nhân: chỉ chính chủ (`load_self_item`), giá trị lấy từ hồ sơ của chính họ.
async fn item_form_get(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>) -> Out {
    let (i, _p) = load_self_item(&st.pg, &u, &iid).await?;
    if vs(&i, "item_kind") != "form" {
        return Err(bad("Đầu mục không phải biểu mẫu"));
    }
    let fields = HrmService::new(st.pg.clone()).own_form_fields(u.id, &form_keys(&i)).await?;
    Ok(ok(json!({
        "item": { "id": i["id"], "title": i["title"], "description": i["description"], "status": i["status"], "note": i["note"] },
        "fields": fields,
        "change_request": linked_change(&st.pg, &i, "id, status, review_note").await,
    })))
}
/// Gửi biểu mẫu → đề xuất cập nhật hồ sơ chờ duyệt; không có thay đổi thì hoàn thành đầu mục ngay.
async fn item_form_post(State(st): State<AppState>, Staff(u): Staff, Path(iid): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    // Hai lượt gửi song song không được tạo hai đề xuất cho cùng một đầu mục.
    static SUBMIT: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _lock = SUBMIT.lock().await;
    let (i, p) = load_self_item(&st.pg, &u, &iid).await?;
    if vs(&i, "item_kind") != "form" {
        return Err(bad("Đầu mục không phải biểu mẫu"));
    }
    if !OPEN_ITEM.contains(&vs(&i, "status").as_str()) {
        return Err(bad("Đầu mục đã hoàn thành hoặc bỏ qua"));
    }
    let svc = HrmService::new(st.pg.clone());
    let values = body.map(|Json(b)| b["values"].clone()).unwrap_or(Value::Null);
    let changed = svc.own_form_changes(u.id, &form_keys(&i), &values).await?;
    if vs(&linked_change(&st.pg, &i, "status").await, "status") == "pending" {
        let phong = platform_core::cau_hinh::phong_hc(&st.pg).await;
        return Err(bad(&format!("Thông tin đã gửi đang chờ {phong} duyệt")));
    }
    let (iid, pid, title) = (vi(&i, "id"), vi(&p, "id"), vs(&i, "title"));
    let started = if vs(&i, "started_at").is_empty() { now_ts() } else { vs(&i, "started_at") };
    if changed.is_empty() {
        let _ = run(&st.pg, "UPDATE ob_items SET status = 'done', started_at = ?, done_at = ?, done_by = ?, note = ?, updated_at = ? WHERE id = ?",
            &[P::S(started), P::S(now_ts()), P::I(u.id), P::S("Xác nhận thông tin trong hồ sơ đã đúng".into()), P::S(now_ts()), P::I(iid)]).await?;
        hist(&st.pg, pid, Some(u.id), "item.done", &format!("xác nhận thông tin cá nhân trong hồ sơ đã đúng (“{title}”)")).await;
        refresh_process(&st.pg, pid, Some(u.id)).await;
        return Ok(ok(json!({ "ok": true, "request_id": null, "done": true })));
    }
    let (cr_id, n) = svc.submit_own_form(&u, changed, iid, &title).await?;
    let _ = run(&st.pg, "UPDATE ob_items SET status = 'open', started_at = ?, change_request_id = ?, note = ?, updated_at = ? WHERE id = ?",
        &[P::S(started), P::I(cr_id), P::S(format!("Đã gửi thông tin, chờ {} duyệt", platform_core::cau_hinh::phong_hc(&st.pg).await)), P::S(now_ts()), P::I(iid)]).await?;
    hist(&st.pg, pid, Some(u.id), "item.form", &format!("gửi thông tin cá nhân ({n} trường) cho đầu mục “{title}”, chờ duyệt")).await;
    Ok(ok(json!({ "ok": true, "request_id": cr_id, "done": false })))
}

/// Kết quả duyệt/từ chối/hủy đề xuất hồ sơ → cập nhật đầu mục biểu mẫu (`onChangeDecided` của Node).
/// Chạy lại (Node nhận cùng sự kiện qua cầu nối) không đổi gì thêm: đầu mục đã đóng hoặc đã gỡ đề xuất.
pub(crate) async fn on_change_decided(db: &PgPool, cr: &Value, status: &str, actor: i64, note: Option<&str>) {
    if vs(cr, "source") != "onboarding" {
        return;
    }
    let Some(item) = one(db, "SELECT * FROM ob_items WHERE id = ? AND change_request_id = ?", &[P::I(vi(cr, "source_id")), P::I(vi(cr, "id"))]).await else { return };
    if !OPEN_ITEM.contains(&vs(&item, "status").as_str()) {
        return;
    }
    let Some(p) = get_process(db, vi(&item, "process_id")).await else { return };
    if vs(&p, "status") == "cancelled" {
        return;
    }
    let (iid, pid, title) = (vi(&item, "id"), vi(&p, "id"), vs(&item, "title"));
    let phong = platform_core::cau_hinh::phong_hc(db).await;
    if status == "approved" {
        let _ = run(db, "UPDATE ob_items SET status = 'done', done_at = ?, done_by = ?, note = ?, updated_at = ? WHERE id = ?",
            &[P::S(now_ts()), P::I(actor), P::S(format!("{phong} đã duyệt thông tin khai báo")), P::S(now_ts()), P::I(iid)]).await;
        hist(db, pid, Some(actor), "item.done", &format!("{phong} duyệt thông tin cá nhân, hoàn thành đầu mục “{title}”")).await;
    } else {
        let rejected = status == "rejected";
        let reason = note.filter(|s| !s.is_empty()).unwrap_or("đề nghị khai báo lại");
        let text = if rejected { format!("{phong} trả lại: {reason}") } else { "Đề xuất đã hủy, cần khai báo lại".into() };
        let _ = run(db, "UPDATE ob_items SET status = 'open', change_request_id = NULL, note = ?, updated_at = ? WHERE id = ?", &[P::S(text), P::S(now_ts()), P::I(iid)]).await;
        hist(db, pid, Some(actor), "item.returned", &format!("đề xuất thông tin cá nhân của đầu mục “{title}” {}", if rejected { "bị trả lại" } else { "đã hủy" })).await;
        if rejected {
            notify(db, &[vi(&p, "employee_id")], "onboarding.item", &format!("Cần khai báo lại: {title}"), note.unwrap_or(""), &format!("/onboarding/{pid}"), Some(actor)).await;
        }
    }
    refresh_process(db, pid, Some(actor)).await;
}

/// Bộ luật per-object cho tệp/bình luận. Nền đăng ký trong `main.rs`: `for (n, e) in onboarding::entities(pg.clone()) { registry.register(n, e); }`.
pub fn entities(db: PgPool) -> Vec<(&'static str, std::sync::Arc<dyn EntityAccess>)> {
    vec![
        ("ob_process", std::sync::Arc::new(ProcessEntity(db.clone()))),
        ("ob_template_item", std::sync::Arc::new(TemplateItemEntity(db))),
    ]
}
pub struct ProcessEntity(PgPool);
#[async_trait::async_trait]
impl EntityAccess for ProcessEntity {
    async fn can_view(&self, u: &User, id: i64) -> bool {
        match get_process(&self.0, id).await {
            Some(p) => can_view(&self.0, u, &p).await,
            None => false,
        }
    }
    async fn can_attach(&self, u: &User, id: i64) -> bool {
        get_process(&self.0, id).await.is_some_and(|p| can_manage_process(u, &p) || vi(&p, "employee_id") == u.id)
    }
}
pub struct TemplateItemEntity(PgPool);
#[async_trait::async_trait]
impl EntityAccess for TemplateItemEntity {
    /// Người quản lý mẫu, hoặc người liên quan đến một quy trình tạo từ đầu mục mẫu này.
    async fn can_view(&self, u: &User, id: i64) -> bool {
        u.can(MANAGE) || count(&self.0, "SELECT 1 FROM ob_items i JOIN ob_processes p ON p.id = i.process_id WHERE i.template_item_id = ? AND p.deleted_at IS NULL \
            AND (p.employee_id = ? OR i.owner_id = ? OR p.manager_id = ? OR p.created_by = ?)", &[P::I(id), P::I(u.id), P::I(u.id), P::I(u.id), P::I(u.id)]).await > 0
    }
    async fn can_comment(&self, _u: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, u: &User, id: i64) -> bool {
        u.can(MANAGE) && count(&self.0, "SELECT 1 FROM ob_template_items WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0
    }
}

/// Quyền + gán mặc định theo vai trò (`roleDefaults` của Node: hr → manage).
pub async fn seed_perms(db: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'onboarding', ?)")
        .bind(MANAGE)
        .bind("Quản lý mẫu quy trình hội nhập, nghỉ việc; khởi tạo và theo dõi quy trình cho nhân sự")
        .execute(db).await?;
    sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = 'hr'").bind(MANAGE).execute(db).await?;
    Ok(())
}

/// Hai mẫu quy trình mặc định (hội nhập viên chức mới; nghỉ việc, chuyển công tác) — khớp `server/modules/onboarding/seed.js`.
/// Idempotent — bỏ qua nếu đã có mẫu nào.
pub async fn seed_templates(db: &PgPool) -> Result<(), sqlx::Error> {
    if count(db, "SELECT 1 FROM ob_templates", &[]).await > 0 {
        return Ok(());
    }
    let t = now_ts();
    type Item = (&'static str, &'static str, Option<&'static str>, i64, Option<&'static str>, Option<&'static str>);
    let onboard: (&str, &str, &[Item]) = (
        "Hội nhập viên chức, người lao động mới",
        "Áp dụng khi tiếp nhận viên chức, người lao động mới (tuyển dụng, tiếp nhận, điều động về Ban). Ngày bắt đầu là ngày nhân sự đến nhận việc.",
        &[
            ("Trao quyết định tuyển dụng, tiếp nhận hoặc ký hợp đồng làm việc, hợp đồng lao động", "role", Some("hr"), 0, Some("Chuẩn bị quyết định/hợp đồng trình Giám đốc ký; trao cho nhân sự; nhập hợp đồng vào Hồ sơ nhân sự."), None),
            ("Cấp tài khoản hệ thống quản trị nội bộ, hộp thư công vụ; phân quyền theo vị trí việc làm", "role", Some("admin"), 0, Some("Kích hoạt tài khoản, gán vai trò, hướng dẫn đổi mật khẩu lần đầu; cấp hộp thư công vụ (nếu có)."), None),
            ("Khai báo quản lý trực tiếp, phòng/tổ công tác trên hệ thống", "role", Some("hr"), 0, Some("Cập nhật phòng, chức danh và quản lý trực tiếp của nhân sự tại Quản trị hệ thống, Tài khoản."), None),
            ("Bố trí chỗ ngồi, bàn làm việc, tủ hồ sơ", "manager", None, 0, Some("Phối hợp Phòng Hành chính – Tổng hợp bố trí chỗ làm việc."), None),
            ("Cấp phát máy tính, công cụ dụng cụ, văn phòng phẩm; lập biên bản bàn giao tài sản", "role", Some("admin"), 1, Some("Lập biên bản bàn giao trong module Tài sản để theo dõi tài sản nhân sự đang giữ."), None),
            ("Phân công nhiệm vụ, vị trí việc làm; hướng dẫn công việc, giới thiệu đồng nghiệp", "manager", None, 2, Some("Giao nhiệm vụ cụ thể bằng module Công việc; giới thiệu với phòng và các đầu mối phối hợp."), None),
            ("Phổ biến Nội quy cơ quan, Quy chế làm việc, Quy chế chi tiêu nội bộ, quy định văn thư – lưu trữ, an toàn thông tin", "role", Some("hr"), 3, Some("Gửi văn bản (Bảng tin, Tài liệu) và hướng dẫn trực tiếp các quy định nội bộ."), None),
            ("Hướng dẫn sử dụng hệ thống: giao việc, đề xuất, nghỉ phép, chấm công, lịch họp", "role", Some("admin"), 3, None, None),
            ("Khai báo thông tin cá nhân cho hồ sơ nhân sự (lý lịch, CCCD, BHXH, mã số thuế, tài khoản ngân hàng)", "employee", None, 3, Some("Người mới tự điền biểu mẫu; thông tin gửi Phòng HCTH duyệt trước khi cập nhật vào Hồ sơ nhân sự."), Some("form")),
            ("Đọc và xác nhận đã nắm Nội quy, Quy chế của cơ quan", "employee", None, 5, Some("Đọc Nội quy cơ quan, Quy chế làm việc, Quy chế chi tiêu nội bộ (tài liệu đính kèm hoặc đường dẫn) và bấm “Tôi đã đọc và xác nhận”."), Some("read_ack")),
            ("Tiếp nhận hồ sơ cá nhân; cập nhật Hồ sơ nhân sự (lý lịch, văn bằng, CCCD, BHXH, mã số thuế, tài khoản ngân hàng)", "role", Some("hr"), 5, None, None),
            ("Đăng ký tham gia BHXH, BHYT; khai báo người phụ thuộc giảm trừ gia cảnh (nếu có)", "role", Some("hr"), 10, None, None),
            ("Nhận xét sau 01 tháng làm việc, đề xuất hỗ trợ (nếu cần)", "manager", None, 22, None, None),
        ],
    );
    let offboard: (&str, &str, &[Item]) = (
        "Nghỉ việc, chuyển công tác",
        "Áp dụng khi viên chức, người lao động thôi việc, nghỉ hưu, chuyển công tác hoặc chấm dứt hợp đồng. Ngày bắt đầu là ngày tiếp nhận đơn hoặc ngày có quyết định.",
        &[
            ("Tiếp nhận đơn; tham mưu quyết định thôi việc, nghỉ hưu, chuyển công tác hoặc chấm dứt hợp đồng trình Giám đốc", "role", Some("hr"), 0, None, None),
            ("Lập danh mục và bàn giao công việc, hồ sơ, tài liệu đang xử lý (biên bản bàn giao)", "employee", None, 3, Some("Liệt kê công việc đang thực hiện, hồ sơ, tài liệu, tài khoản phần mềm chuyên ngành; ký biên bản bàn giao với người tiếp nhận."), None),
            ("Tiếp nhận công việc bàn giao, phân công người thay thế", "manager", None, 3, Some("Chuyển người chủ trì các công việc đang mở sang người thay thế."), None),
            ("Bàn giao hồ sơ, tài liệu phải nộp lưu cho bộ phận văn thư – lưu trữ", "role", Some("clerk"), 5, None, None),
            ("Thu hồi tài sản, máy tính, công cụ dụng cụ đã cấp phát", "role", Some("admin"), 5, Some("Lập biên bản thu hồi trong module Tài sản."), None),
            ("Thanh toán lương, phụ cấp, chế độ còn lại; quyết toán tạm ứng (nếu có)", "role", Some("hr"), 7, Some("Phối hợp Phụ trách kế toán."), None),
            ("Chốt sổ BHXH, cấp giấy xác nhận thời gian công tác; trả hồ sơ cá nhân", "role", Some("hr"), 10, None, None),
            ("Khóa tài khoản hệ thống, thu hồi hộp thư công vụ và quyền truy cập", "role", Some("admin"), 10, Some("Khóa sau ngày làm việc cuối cùng; chuyển quyền sở hữu tài liệu trên Tài liệu (nếu có)."), None),
        ],
    );
    for (kind, (name, desc, items)) in [("onboard", onboard), ("offboard", offboard)] {
        let tid: i64 = sqlx::query_scalar("INSERT INTO ob_templates (kind, name, description, active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?) RETURNING id")
            .bind(kind).bind(name).bind(desc).bind(&t).bind(&t).fetch_one(db).await?;
        for (i, (title, owner_type, role, due_days, description, item_kind)) in items.iter().enumerate() {
            let kindv = item_kind.unwrap_or("task");
            let form_fields = if kindv == "form" { Some(serde_json::to_string(DEFAULT_FORM_FIELDS).unwrap()) } else { None };
            sqlx::query("INSERT INTO ob_template_items (template_id, sort_order, title, description, owner_type, owner_role, owner_user_id, due_days, require_approval, item_kind, form_fields, created_at, updated_at) \
                VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?, ?)")
                .bind(tid).bind(i as i64 + 1).bind(*title).bind(description).bind(*owner_type).bind(role)
                .bind(*due_days).bind(kindv).bind(form_fields).bind(&t).bind(&t).execute(db).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn han_tru_cuoi_tuan_va_ngay_le() {
        // 2026-12-28 là thứ Hai.
        let mut cal = Calendar::new();
        assert_eq!(due_date(&cal, "2026-12-25", 1), "2026-12-28");
        cal.insert("2026-12-28".into(), false);
        assert_eq!(due_date(&cal, "2026-12-25", 1), "2026-12-29");
        cal.insert("2026-12-26".into(), true); // thứ Bảy làm bù
        assert_eq!(due_date(&cal, "2026-12-25", 1), "2026-12-26");
        assert_eq!(due_date(&cal, "2026-12-25", 0), "2026-12-25");
    }

    #[test]
    fn o_ngay_trong_tep_nhap() {
        assert_eq!(cell_date("2026-12-28"), Ok(Some("2026-12-28".into())));
        assert_eq!(cell_date("5/1/2027"), Ok(Some("2027-01-05".into())));
        assert_eq!(cell_date("46384"), Ok(Some("2026-12-28".into())));
        assert_eq!(cell_date(""), Ok(None));
        assert!(cell_date("31/02/2027").is_err());
        assert!(cell_date("mai").is_err());
    }

    #[test]
    fn gio_chay_nhac_thu_viec() {
        assert!(!probation_due("2026-12-28 07:29:59", "2026-12-27"));
        assert!(probation_due("2026-12-28 07:30:00", "2026-12-27"));
        assert!(probation_due("2026-12-28 15:00:00", ""));
        assert!(!probation_due("2026-12-28 15:00:00", "2026-12-28"));
    }
}
