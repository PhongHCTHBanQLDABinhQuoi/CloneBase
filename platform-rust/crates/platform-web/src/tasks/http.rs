//! HTTP `/api/tasks/*` — lõi (danh sách, tạo/xem/sửa/xóa, trạng thái, gia hạn, checklist).
//! NỢ (proxy về Node): nhãn, trường tùy chỉnh, phụ thuộc/enforceOrder/autoShift, nhân bản, báo cáo, lặp lại, Gantt, nhập/xuất, thông báo.
use super::*;
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, forbidden, guard_csrf, into_resp, not_found, now_str, ok, Out};
use axum::extract::{Path, Query, Request, State};
use axum::http::HeaderMap;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;

type Svc = Extension<TaskService>;
type Resp = axum::response::Response;

fn q<T>(r: Result<T, sqlx::Error>) -> Result<T, Resp> {
    r.map_err(|e| into_resp(crate::meetings::db_err(e)))
}
fn te(e: TErr) -> Resp {
    match e.0 {
        400 => into_resp(bad(e.1)),
        403 => into_resp(forbidden(&e.1)),
        404 => into_resp(not_found(&e.1)),
        _ => into_resp(crate::meetings::db_err(sqlx::Error::Protocol(e.1))),
    }
}
pub fn code_of(id: i64) -> String {
    format!("CV-{id:06}")
}
fn s_of(b: &Value, k: &str) -> Option<String> {
    b.get(k).and_then(|v| v.as_str()).map(|s| s.trim().to_string())
}
fn i_of(b: &Value, k: &str) -> Option<i64> {
    b.get(k).and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
}
fn ids_of(b: &Value, k: &str) -> Option<Vec<i64>> {
    b.get(k).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64()).collect())
}
fn flag(v: Option<&Value>) -> bool {
    v.map_or(false, |v| v.as_bool().unwrap_or_else(|| v.as_i64().unwrap_or(0) != 0))
}
fn must(b: &Value, k: &str, label: &str, max: usize) -> Result<String, Resp> {
    let v = s_of(b, k).filter(|x| !x.is_empty()).ok_or_else(|| into_resp(bad(format!("{label} là bắt buộc"))))?;
    if v.chars().count() > max {
        return Err(into_resp(bad(format!("{label} tối đa {max} ký tự"))));
    }
    Ok(v)
}
fn push_ids(qb: &mut QueryBuilder<Sqlite>, ids: &[i64]) {
    let mut s = qb.separated(",");
    for d in ids {
        s.push_bind(*d);
    }
}

impl TaskService {
    /// Điều kiện hiển thị (tầng 1 của danh sách); alias bảng là `t`.
    fn push_visible(&self, qb: &mut QueryBuilder<Sqlite>, u: &User) {
        if u.can(PERM_VIEW_ALL) {
            qb.push("1=1");
            return;
        }
        let id = u.id;
        qb.push("(t.assigner_id = ").push_bind(id).push(" OR t.assignee_id = ").push_bind(id).push(" OR t.created_by = ").push_bind(id);
        qb.push(" OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ").push_bind(id).push(")");
        qb.push(" OR (t.project_id IS NOT NULL AND (EXISTS (SELECT 1 FROM task_project_members m WHERE m.project_id = t.project_id AND m.user_id = ").push_bind(id);
        qb.push(") OR EXISTS (SELECT 1 FROM task_projects pp WHERE pp.id = t.project_id AND (pp.visibility = 'public' OR pp.owner_id = ").push_bind(id);
        qb.push(" OR pp.created_by = ").push_bind(id).push(" OR (pp.visibility = 'department' AND pp.department_id = ").push_bind(u.department_id.unwrap_or(-1)).push(")))))");
        qb.push(" OR t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = ").push_bind(id).push(")");
        if !u.managed_dept_ids.is_empty() {
            qb.push(" OR t.department_id IN (");
            push_ids(qb, &u.managed_dept_ids);
            qb.push(") OR t.project_id IN (SELECT px.id FROM task_projects px WHERE px.department_id IN (");
            push_ids(qb, &u.managed_dept_ids);
            qb.push("))");
        }
        qb.push(")");
    }

    fn push_filters(&self, qb: &mut QueryBuilder<Sqlite>, u: &User, f: &HashMap<String, String>) {
        qb.push("t.deleted_at IS NULL AND ");
        self.push_visible(qb, u);
        let id = u.id;
        match f.get("scope").map(String::as_str) {
            Some("mine") => {
                qb.push(" AND t.assignee_id = ").push_bind(id);
            }
            Some("assigned") => {
                qb.push(" AND t.assigner_id = ").push_bind(id);
            }
            Some(s @ ("collab" | "follow")) => {
                let role = if s == "collab" { "collaborator" } else { "follower" };
                qb.push(" AND EXISTS (SELECT 1 FROM task_participants p2 WHERE p2.task_id = t.id AND p2.user_id = ").push_bind(id).push(" AND p2.role = ").push_bind(role).push(")");
            }
            Some("dept") => {
                if u.managed_dept_ids.is_empty() {
                    qb.push(" AND 0");
                } else {
                    qb.push(" AND t.department_id IN (");
                    push_ids(qb, &u.managed_dept_ids);
                    qb.push(")");
                }
            }
            Some("involved") => {
                qb.push(" AND (t.assignee_id = ").push_bind(id).push(" OR t.assigner_id = ").push_bind(id)
                    .push(" OR EXISTS (SELECT 1 FROM task_participants p2 WHERE p2.task_id = t.id AND p2.user_id = ").push_bind(id).push("))");
            }
            Some("team") => {
                qb.push(" AND t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = ").push_bind(id).push(" AND ux.id <> ").push_bind(id).push(")");
            }
            _ => {}
        }
        let num = |k: &str| f.get(k).and_then(|v| v.parse::<i64>().ok()).filter(|x| *x != 0);
        if let Some(p) = num("project_id") {
            qb.push(" AND t.project_id = ").push_bind(p);
        }
        if let Some(p) = num("parent_id") {
            qb.push(" AND t.parent_id = ").push_bind(p);
        } else if f.get("include_sub").map(String::as_str) != Some("1") && num("project_id").is_none() {
            qb.push(" AND t.parent_id IS NULL");
        }
        match f.get("status").map(String::as_str) {
            Some("open") => {
                qb.push(" AND t.status IN ('todo','doing','review')");
            }
            Some(s) if !s.is_empty() => {
                qb.push(" AND t.status = ").push_bind(s.to_string());
            }
            _ => {}
        }
        if f.get("overdue").map(String::as_str) == Some("1") {
            qb.push(" AND t.status IN ('todo','doing') AND t.due_date < ").push_bind(now_str());
        }
        if let Some(a) = num("assignee_id") {
            qb.push(" AND t.assignee_id = ").push_bind(a);
        }
        if let Some(a) = num("department_id") {
            qb.push(" AND t.department_id = ").push_bind(a);
        }
        if let Some(p) = f.get("priority").filter(|s| !s.is_empty()) {
            qb.push(" AND t.priority = ").push_bind(p.clone());
        }
        if let Some(d) = f.get("due_from").filter(|s| !s.is_empty()) {
            qb.push(" AND t.due_date >= ").push_bind(format!("{d} 00:00:00"));
        }
        if let Some(d) = f.get("due_to").filter(|s| !s.is_empty()) {
            qb.push(" AND t.due_date <= ").push_bind(format!("{d} 23:59:59"));
        }
        if let Some(d) = f.get("done_from").filter(|s| !s.is_empty()) {
            qb.push(" AND t.status = 'done' AND substr(t.completed_at, 1, 10) >= ").push_bind(d.chars().take(10).collect::<String>());
        }
        if let Some(d) = f.get("done_to").filter(|s| !s.is_empty()) {
            qb.push(" AND t.status = 'done' AND substr(t.completed_at, 1, 10) <= ").push_bind(d.chars().take(10).collect::<String>());
        }
        if let Some(st) = f.get("source_type").filter(|s| !s.is_empty()) {
            qb.push(" AND t.source_type = ").push_bind(st.clone()).push(" AND t.source_id = ").push_bind(num("source_id").unwrap_or(0));
        }
        if let Some(s) = num("section_id") {
            qb.push(" AND t.section_id = ").push_bind(s);
        }
        if let Some(text) = f.get("q").map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let code = parse_code(text).unwrap_or(-1);
            let like = format!("%{text}%");
            qb.push(" AND (t.id = ").push_bind(code).push(" OR t.title LIKE ").push_bind(like.clone()).push(" OR t.description LIKE ").push_bind(like.clone())
                .push(" OR EXISTS (SELECT 1 FROM task_label_links ll JOIN task_labels lb ON lb.id = ll.label_id WHERE ll.task_id = t.id AND lb.deleted_at IS NULL AND lb.name LIKE ")
                .push_bind(like)
                .push("))");
        }
        match f.get("flag").map(String::as_str) {
            Some("urgent") => {
                qb.push(" AND t.is_urgent = 1");
            }
            Some("important") => {
                qb.push(" AND t.is_important = 1");
            }
            Some("both") => {
                qb.push(" AND t.is_urgent = 1 AND t.is_important = 1");
            }
            Some("any") => {
                qb.push(" AND (t.is_urgent = 1 OR t.is_important = 1)");
            }
            _ => {}
        }
        if let Some(ids) = f.get("ids") {
            let v: Vec<i64> = ids.split(',').filter_map(|x| x.trim().parse().ok()).take(1000).collect();
            if v.is_empty() {
                qb.push(" AND 0");
            } else {
                qb.push(" AND t.id IN (");
                push_ids(qb, &v);
                qb.push(")");
            }
        }
        if let Some(ids) = f.get("label_id") {
            let v: Vec<i64> = ids.split(',').filter_map(|x| x.trim().parse().ok()).take(20).collect();
            if !v.is_empty() {
                qb.push(" AND EXISTS (SELECT 1 FROM task_label_links ll WHERE ll.task_id = t.id AND ll.label_id IN (");
                push_ids(qb, &v);
                qb.push("))");
            }
        }
    }
}

/// "CV-000123", "cv123", "#123" → id.
pub fn parse_code(s: &str) -> Option<i64> {
    let s = s.trim();
    let digits = |r: &str| -> Option<i64> {
        let r = r.trim();
        (!r.is_empty() && r.len() <= 9 && r.bytes().all(|c| c.is_ascii_digit())).then(|| r.parse().ok()).flatten()
    };
    if let Some(r) = s.strip_prefix('#') {
        return digits(r);
    }
    let letters: String = s.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
    if !letters.eq_ignore_ascii_case("CV") {
        return None;
    }
    digits(s[letters.len()..].trim_start().trim_start_matches('-'))
}

const LIST_SELECT: &str = "SELECT t.*, a.full_name AS assignee_name, a.avatar_color AS assignee_color, g.full_name AS assigner_name, p.name AS project_name, d.name AS department_name, \
 (SELECT COUNT(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL) AS sub_count, \
 (SELECT COUNT(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL AND s.status = 'done') AS sub_done, \
 (SELECT COUNT(*) FROM task_checklist c WHERE c.task_id = t.id) AS check_count, \
 (SELECT COUNT(*) FROM task_checklist c WHERE c.task_id = t.id AND c.done = 1) AS check_done, \
 (SELECT COUNT(*) FROM comments c WHERE c.entity = 'task' AND c.entity_id = t.id AND c.deleted_at IS NULL) AS comment_count, \
 (SELECT group_concat(user_id) FROM task_participants x WHERE x.task_id = t.id AND x.role = 'collaborator') AS collaborator_ids, \
 (SELECT group_concat(label_id) FROM task_label_links ll WHERE ll.task_id = t.id) AS label_ids, \
 (SELECT name FROM task_sections sc WHERE sc.id = t.section_id) AS section_name \
 FROM tasks t LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users g ON g.id = t.assigner_id \
 LEFT JOIN task_projects p ON p.id = t.project_id LEFT JOIN departments d ON d.id = t.department_id WHERE ";

fn csv_ids(v: &Value) -> Value {
    json!(v.as_str().map(|s| s.split(',').filter_map(|x| x.parse::<i64>().ok()).collect::<Vec<_>>()).unwrap_or_default())
}
fn decorate(mut t: Value, now: &str) -> Value {
    let id = t["id"].as_i64().unwrap_or(0);
    let status = t["status"].as_str().unwrap_or("").to_string();
    let due = t["due_date"].as_str().map(str::to_string);
    t["code"] = json!(code_of(id));
    t["overdue"] = json!(due.as_deref().map_or(false, |d| (status == "todo" || status == "doing") && d < now));
    t["collaborator_ids"] = csv_ids(&t["collaborator_ids"]);
    t["label_ids"] = csv_ids(&t["label_ids"]);
    let done_at = t["submitted_at"].as_str().or(t["completed_at"].as_str()).unwrap_or("").to_string();
    t["on_time"] = match (&due, status == "done") {
        (Some(d), true) => json!(done_at.as_str() <= d.as_str()),
        _ => Value::Null,
    };
    t
}

async fn list(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(f): Query<HashMap<String, String>>, req: Request) -> Resp {
    // Xuất tệp / cột trường tùy chỉnh / lọc theo trường tùy chỉnh: chưa port ⇒ chuyển Node.
    if f.contains_key("format") || f.contains_key("with_fields") || f.keys().any(|k| k.starts_with("cf_")) {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match list_local(&svc, &u, &f).await {
        Ok(r) | Err(r) => r,
    }
}

async fn list_local(svc: &TaskService, u: &User, f: &HashMap<String, String>) -> Out {
    let order = if f.get("sort").map(String::as_str) == Some("created") {
        "t.id DESC"
    } else {
        "CASE t.status WHEN 'review' THEN 0 WHEN 'doing' THEN 1 WHEN 'todo' THEN 2 WHEN 'done' THEN 3 ELSE 4 END, COALESCE(t.due_date, '9999'), t.id DESC"
    };
    let limit = f.get("limit").and_then(|v| v.parse::<i64>().ok()).filter(|x| *x > 0).unwrap_or(500).min(2000);
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(LIST_SELECT);
    svc.push_filters(&mut qb, u, f);
    qb.push(format!(" ORDER BY {order} LIMIT ")).push_bind(limit);
    let rows = q(qb.build().fetch_all(&svc.db).await)?;
    let now = now_str();
    ok(json!(rows.iter().map(|r| decorate(row_json(r), &now)).collect::<Vec<_>>()))
}

async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let mut out = serde_json::Map::new();
    for scope in ["mine", "assigned", "collab", "follow", "dept"] {
        let f: HashMap<String, String> = [("scope".to_string(), scope.to_string()), ("status".to_string(), "open".to_string())].into();
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM tasks t WHERE ");
        svc.push_filters(&mut qb, &u, &f);
        let n: i64 = q(qb.build_query_scalar().fetch_one(&svc.db).await)?;
        out.insert(scope.into(), json!(n));
    }
    ok(Value::Object(out))
}

async fn load(svc: &TaskService, u: &User, id: i64) -> Result<Task, Resp> {
    let t = q(svc.get(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy công việc")))?;
    if !svc.can_view(u, &t).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem công việc này")));
    }
    Ok(t)
}
/// Dự án khóa sửa kết quả sau hoàn thành (`task_projects.lock_result`; cột chưa có ⇒ không khóa).
async fn locked_for(svc: &TaskService, u: &User, t: &Task) -> bool {
    if t.status != "done" {
        return false;
    }
    let Some(pid) = t.project_id else { return false };
    let lock: Option<i64> = sqlx::query_scalar("SELECT lock_result FROM task_projects WHERE id = ?").bind(pid).fetch_optional(&svc.db).await.ok().flatten();
    if lock.unwrap_or(0) == 0 {
        return false;
    }
    match svc.get_project(pid).await {
        Ok(Some(p)) => !svc.can_manage_project(u, &p).await,
        _ => false,
    }
}
const LOCK_MSG: &str = "Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được thao tác";
const NO_PERM: &str = "bạn không có quyền dùng chức năng này";

fn new_task_from(b: &Value) -> Result<NewTask, Resp> {
    let title = must(b, "title", "Tên công việc", 500)?;
    let assignee = i_of(b, "assignee_id").filter(|x| *x > 0).ok_or_else(|| into_resp(bad("Người chủ trì là bắt buộc")))?;
    if let Some(p) = s_of(b, "priority") {
        if !["low", "normal", "high", "urgent"].contains(&p.as_str()) {
            return Err(into_resp(bad("Mức ưu tiên không hợp lệ")));
        }
    }
    Ok(NewTask {
        title,
        assignee_id: assignee,
        description: s_of(b, "description").filter(|x| !x.is_empty()),
        expected_output: s_of(b, "expected_output").filter(|x| !x.is_empty()),
        project_id: i_of(b, "project_id").filter(|x| *x > 0),
        section_id: i_of(b, "section_id").filter(|x| *x > 0),
        parent_id: i_of(b, "parent_id").filter(|x| *x > 0),
        priority: s_of(b, "priority"),
        start_date: s_of(b, "start_date").filter(|x| !x.is_empty()),
        due_date: s_of(b, "due_date"),
        require_approval: b.get("require_approval").map(|v| flag(Some(v))),
        source_type: s_of(b, "source_type").filter(|x| !x.is_empty()),
        source_id: i_of(b, "source_id"),
        collaborators: ids_of(b, "collaborators").unwrap_or_default(),
        followers: ids_of(b, "followers").unwrap_or_default(),
        checklist: b.get("checklist").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default(),
    })
}

async fn create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !u.can(PERM_CREATE) {
        return Err(into_resp(forbidden(NO_PERM)));
    }
    let d = new_task_from(&b)?;
    let due = norm_due(d.due_date.as_deref(), "17:00:00").map_err(|m| into_resp(bad(m)))?;
    if let (Some(due), Some(start)) = (due, d.start_date.as_deref()) {
        if due.as_str() < start {
            return Err(into_resp(bad("Hạn hoàn thành phải sau ngày bắt đầu")));
        }
    }
    let id = svc.create(&u, d).await.map_err(te)?;
    ok(json!({ "id": id, "code": code_of(id) }))
}

async fn rows_json(svc: &TaskService, sql: &'static str, id: i64) -> Result<Vec<Value>, Resp> {
    Ok(q(sqlx::query(sql).bind(id).fetch_all(&svc.db).await)?.iter().map(row_json).collect())
}

async fn detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let t = load(&svc, &u, id).await?;
    let now = now_str();
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(LIST_SELECT);
    qb.push("t.id = ").push_bind(t.id);
    let row = q(qb.build().fetch_one(&svc.db).await)?;
    let mut full = decorate(row_json(&row), &now);
    full["collaborators"] = json!(svc.participant_ids(t.id, "collaborator").await);
    full["followers"] = json!(svc.participant_ids(t.id, "follower").await);
    full["checklist"] = json!(rows_json(&svc, "SELECT * FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id", t.id).await?);
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(LIST_SELECT);
    qb.push("t.parent_id = ").push_bind(t.id).push(" AND t.deleted_at IS NULL ORDER BY t.id");
    full["subtasks"] = json!(q(qb.build().fetch_all(&svc.db).await)?.iter().map(|r| decorate(row_json(r), &now)).collect::<Vec<_>>());
    full["extensions"] = json!(rows_json(&svc, "SELECT e.*, u.full_name AS requested_by_name, d.full_name AS decided_by_name FROM task_extensions e LEFT JOIN users u ON u.id = e.requested_by LEFT JOIN users d ON d.id = e.decided_by WHERE e.task_id = ? ORDER BY e.id DESC", t.id).await?);
    full["history"] = json!(rows_json(&svc, "SELECT h.*, u.full_name AS user_name FROM task_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.task_id = ? ORDER BY h.id DESC", t.id).await?);
    full["parent"] = match t.parent_id {
        Some(pid) => match rows_json(&svc, "SELECT id, title FROM tasks WHERE id = ?", pid).await?.into_iter().next() {
            Some(mut p) => {
                p["code"] = json!(code_of(pid));
                p
            }
            None => Value::Null,
        },
        None => Value::Null,
    };
    full["sections"] = match t.project_id {
        Some(pid) => json!(rows_json(&svc, "SELECT id, name FROM task_sections WHERE project_id = ? ORDER BY sort_order, id", pid).await?),
        None => json!([]),
    };
    // Mở rộng chưa port: trả rỗng để giao diện không vỡ.
    for k in ["fields", "field_files", "predecessors", "successors", "date_warnings", "completion_edits"] {
        full[k] = json!([]);
    }
    full["field_values"] = json!({});
    full["project_settings"] = Value::Null;
    full["actual_done_at"] = full["submitted_at"].as_str().or(full["completed_at"].as_str()).map_or(Value::Null, |s| json!(s));
    let locked = locked_for(&svc, &u, &t).await;
    let manage = svc.can_manage(&u, &t).await;
    let work = svc.can_work(&u, &t).await;
    let collab = work || svc.is_collaborator(&u, &t).await;
    full["locked"] = json!(locked);
    full["perm"] = json!({
        "manage": manage && !locked, "work": work && !locked, "collaborate": collab && !locked,
        "approve": manage && (t.assigner_id != t.assignee_id || u.is_admin),
        "deps": t.project_id.is_some() && manage && !locked, "edit_done_at": t.status == "done" && manage && !locked, "fields": work && !locked,
    });
    ok(full)
}

async fn update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người giao việc / quản lý dự án được sửa công việc")));
    }
    if locked_for(&svc, &u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    let cur: (Option<String>, Option<String>, Option<String>, Option<String>, Option<String>) =
        q(sqlx::query_as("SELECT description, expected_output, priority, start_date, due_date FROM tasks WHERE id = ?").bind(t.id).fetch_one(&svc.db).await)?;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE tasks SET updated_at = ");
    qb.push_bind(now_str());
    let mut changes: Vec<String> = vec![];
    if b.get("title").is_some() {
        let v = must(&b, "title", "Tên công việc", 500)?;
        if v != t.title {
            qb.push(", title = ").push_bind(v);
            changes.push("tên".into());
        }
    }
    for (k, lbl, old) in [("description", "mô tả", &cur.0), ("expected_output", "sản phẩm đầu ra", &cur.1)] {
        if b.get(k).is_some() {
            let v = s_of(&b, k).filter(|x| !x.is_empty());
            if &v != old {
                qb.push(format!(", {k} = ")).push_bind(v);
                changes.push(lbl.into());
            }
        }
    }
    if let Some(p) = s_of(&b, "priority") {
        if !["low", "normal", "high", "urgent"].contains(&p.as_str()) {
            return Err(into_resp(bad("Mức ưu tiên không hợp lệ")));
        }
        if cur.2.as_deref() != Some(p.as_str()) {
            qb.push(", priority = ").push_bind(p);
            changes.push("mức ưu tiên".into());
        }
    }
    let mut new_start = cur.3.clone();
    if b.get("start_date").is_some() {
        let v = s_of(&b, "start_date").filter(|x| !x.is_empty());
        if v != cur.3 {
            qb.push(", start_date = ").push_bind(v.clone());
            changes.push("ngày bắt đầu".into());
            new_start = v;
        }
    }
    let mut new_due = cur.4.clone();
    if b.get("due_date").is_some() {
        let v = norm_due(s_of(&b, "due_date").as_deref(), "17:00:00").map_err(|m| into_resp(bad(m)))?;
        if v != cur.4 {
            qb.push(", due_date = ").push_bind(v.clone()).push(", reminded_at = NULL");
            let txt = v.as_deref().map_or("không có hạn".to_string(), |d| format!("{} {}/{}/{}", &d[11..16], &d[8..10], &d[5..7], &d[0..4]));
            changes.push(format!("hạn hoàn thành đổi thành {txt}"));
            new_due = v;
        }
    }
    if let (Some(s), Some(d)) = (&new_start, &new_due) {
        if d[..10] < s[..s.len().min(10)] {
            return Err(into_resp(bad("Hạn hoàn thành phải sau ngày bắt đầu")));
        }
    }
    if b.get("section_id").is_some() {
        let sid = i_of(&b, "section_id").filter(|x| *x > 0);
        if let Some(s) = sid {
            let pid: Option<i64> = q(sqlx::query_scalar("SELECT project_id FROM task_sections WHERE id = ?").bind(s).fetch_optional(&svc.db).await)?;
            if pid.is_none() || pid != t.project_id {
                return Err(into_resp(bad("Nhóm việc không thuộc dự án của công việc")));
            }
        }
        qb.push(", section_id = ").push_bind(sid);
        changes.push("nhóm việc".into());
    }
    for k in ["is_urgent", "is_important"] {
        if let Some(v) = b.get(k) {
            qb.push(format!(", {k} = ")).push_bind(flag(Some(v)) as i64);
            changes.push(if k == "is_urgent" { "khẩn cấp" } else { "quan trọng" }.into());
        }
    }
    if let Some(a) = i_of(&b, "assignee_id").filter(|x| *x > 0 && Some(*x) != t.assignee_id) {
        let dept: Option<i64> = q(sqlx::query_scalar("SELECT department_id FROM users WHERE id = ?").bind(a).fetch_optional(&svc.db).await)?.flatten();
        qb.push(", assignee_id = ").push_bind(a).push(", department_id = ").push_bind(dept);
        changes.push(format!("chuyển người chủ trì cho {}", svc.name_of(a).await));
    }
    qb.push(" WHERE id = ").push_bind(t.id);
    q(qb.build().execute(&svc.db).await)?;
    if let Some(c) = ids_of(&b, "collaborators") {
        q(svc.set_participants(t.id, "collaborator", &c).await)?;
        changes.push("cập nhật người phối hợp".into());
    }
    if let Some(f) = ids_of(&b, "followers") {
        q(svc.set_participants(t.id, "follower", &f).await)?;
        changes.push("cập nhật người theo dõi".into());
    }
    if !changes.is_empty() {
        svc.hist(t.id, u.id, "update", &format!("cập nhật: {}", changes.join(", "))).await;
    }
    ok(json!({ "ok": true, "shifted": [], "warnings": [] }))
}

async fn remove(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người giao việc được xóa")));
    }
    if locked_for(&svc, &u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    q(sqlx::query("UPDATE tasks SET deleted_at = ? WHERE id = ? OR parent_id = ?").bind(now_str()).bind(t.id).bind(t.id).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}

async fn set_status(svc: &TaskService, id: i64, sql: &'static str) -> Result<(), Resp> {
    q(sqlx::query(sql).bind(now_str()).bind(id).execute(&svc.db).await).map(|_| ())
}

async fn start(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_work(&u, &t).await && !svc.is_collaborator(&u, &t).await {
        return Err(into_resp(forbidden(NO_PERM)));
    }
    if t.status != "todo" {
        return Err(into_resp(bad("Công việc không ở trạng thái chưa thực hiện")));
    }
    set_status(&svc, t.id, "UPDATE tasks SET status = 'doing', updated_at = ? WHERE id = ?").await?;
    svc.hist(t.id, u.id, "start", "bắt đầu thực hiện").await;
    ok(json!({ "ok": true, "warnings": [] }))
}

async fn progress(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_work(&u, &t).await && !svc.is_collaborator(&u, &t).await {
        return Err(into_resp(forbidden("Bạn không tham gia công việc này")));
    }
    if t.status == "done" || t.status == "cancelled" {
        return Err(into_resp(bad("Công việc đã kết thúc")));
    }
    let p = i_of(&b, "progress").filter(|x| (0..=100).contains(x)).ok_or_else(|| into_resp(bad("Tiến độ phải từ 0 đến 100")))?;
    let note = s_of(&b, "note").filter(|x| !x.is_empty());
    if note.as_ref().map_or(false, |n| n.chars().count() > 2000) {
        return Err(into_resp(bad("Ghi chú tối đa 2000 ký tự")));
    }
    let old: i64 = q(sqlx::query_scalar("SELECT progress FROM tasks WHERE id = ?").bind(t.id).fetch_one(&svc.db).await)?;
    let st = if t.status == "todo" { "doing" } else { t.status.as_str() };
    q(sqlx::query("UPDATE tasks SET progress = ?, status = ?, updated_at = ? WHERE id = ?").bind(p).bind(st).bind(now_str()).bind(t.id).execute(&svc.db).await)?;
    svc.hist(t.id, u.id, "progress", &format!("cập nhật tiến độ từ {old}% lên {p}%{}", note.map(|n| format!(": {n}")).unwrap_or_default())).await;
    ok(json!({ "ok": true, "warnings": [] }))
}

async fn submit(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_work(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người chủ trì được báo cáo kết quả")));
    }
    if t.status != "todo" && t.status != "doing" {
        return Err(into_resp(bad("Công việc không ở trạng thái đang thực hiện")));
    }
    let open: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')").bind(t.id).fetch_one(&svc.db).await)?;
    if open > 0 && !flag(b.get("force")) {
        return Err(into_resp(bad(format!("Còn {open} công việc con chưa hoàn thành"))));
    }
    let result = must(&b, "result", "Báo cáo kết quả", 20000)?;
    let req: i64 = q(sqlx::query_scalar("SELECT require_approval FROM tasks WHERE id = ?").bind(t.id).fetch_one(&svc.db).await)?;
    let self_ok = req == 0 || t.assigner_id == t.assignee_id;
    let now = now_str();
    let st = if self_ok { "done" } else { "review" };
    q(sqlx::query("UPDATE tasks SET result = ?, submitted_at = ?, progress = 100, updated_at = ?, status = ?, completed_at = ? WHERE id = ?")
        .bind(&result).bind(&now).bind(&now).bind(st).bind(if self_ok { Some(now.clone()) } else { None }).bind(t.id).execute(&svc.db).await)?;
    svc.hist(t.id, u.id, "submit", if self_ok { "báo cáo kết quả và hoàn thành" } else { "báo cáo kết quả, trình người giao duyệt" }).await;
    ok(json!({ "ok": true, "status": st, "warnings": [] }))
}

async fn approve(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người giao việc được duyệt kết quả")));
    }
    if t.status != "review" {
        return Err(into_resp(bad("Công việc không ở trạng thái chờ duyệt")));
    }
    let quality = s_of(&b, "quality").filter(|x| x == "dat" || x == "khong_dat").ok_or_else(|| into_resp(bad("Đánh giá chất lượng là bắt buộc")))?;
    let note = s_of(&b, "note").filter(|x| !x.is_empty());
    if note.as_ref().map_or(false, |n| n.chars().count() > 2000) {
        return Err(into_resp(bad("Ghi chú tối đa 2000 ký tự")));
    }
    let now = now_str();
    q(sqlx::query("UPDATE tasks SET status = 'done', completed_at = ?, quality = ?, quality_note = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?")
        .bind(&now).bind(&quality).bind(&note).bind(u.id).bind(&now).bind(&now).bind(t.id).execute(&svc.db).await)?;
    let qn = if quality == "dat" { "Đạt" } else { "Không đạt" };
    svc.hist(t.id, u.id, "approve", &format!("duyệt hoàn thành, chất lượng: {qn}{}", note.map(|n| format!(" ({n})")).unwrap_or_default())).await;
    ok(json!({ "ok": true, "warnings": [] }))
}

async fn return_back(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người giao việc được trả lại")));
    }
    if locked_for(&svc, &u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    if t.status != "review" && t.status != "done" {
        return Err(into_resp(bad("Chỉ trả lại công việc đã báo cáo kết quả")));
    }
    let note = must(&b, "note", "Lý do trả lại", 2000)?;
    q(sqlx::query("UPDATE tasks SET status = 'doing', completed_at = NULL, submitted_at = NULL, quality = NULL, progress = MIN(progress, 90), updated_at = ? WHERE id = ?").bind(now_str()).bind(t.id).execute(&svc.db).await)?;
    svc.hist(t.id, u.id, "return", &format!("trả lại yêu cầu làm lại/bổ sung: {note}")).await;
    ok(json!({ "ok": true }))
}

async fn cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người giao việc được hủy")));
    }
    if locked_for(&svc, &u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    if t.status == "cancelled" {
        return Err(into_resp(bad("Công việc đã hủy")));
    }
    let reason = must(&b, "reason", "Lý do hủy", 2000)?;
    set_status(&svc, t.id, "UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE id = ?").await?;
    svc.hist(t.id, u.id, "cancel", &format!("hủy công việc: {reason}")).await;
    ok(json!({ "ok": true }))
}

async fn reopen(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden(NO_PERM)));
    }
    if locked_for(&svc, &u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    if t.status != "done" && t.status != "cancelled" {
        return Err(into_resp(bad("Công việc đang mở")));
    }
    set_status(&svc, t.id, "UPDATE tasks SET status = 'doing', completed_at = NULL, updated_at = ? WHERE id = ?").await?;
    svc.hist(t.id, u.id, "reopen", "mở lại công việc").await;
    ok(json!({ "ok": true }))
}

async fn move_task(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE tasks SET updated_at = ");
    qb.push_bind(now_str());
    if b.get("section_id").is_some() {
        if !svc.can_work(&u, &t).await {
            return Err(into_resp(forbidden(NO_PERM)));
        }
        let sid = i_of(&b, "section_id").filter(|x| *x > 0);
        if let Some(s) = sid {
            let n: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM task_sections WHERE id = ? AND project_id = ?").bind(s).bind(t.project_id.unwrap_or(-1)).fetch_one(&svc.db).await)?;
            if n == 0 {
                return Err(into_resp(bad("Nhóm việc không thuộc dự án của công việc")));
            }
        }
        qb.push(", section_id = ").push_bind(sid);
    }
    let mut hist = None;
    if let Some(to) = s_of(&b, "status").filter(|s| *s != t.status) {
        let allowed = (to == "doing" && t.status == "todo" && (svc.can_work(&u, &t).await || svc.is_collaborator(&u, &t).await))
            || (to == "todo" && t.status == "doing" && svc.can_work(&u, &t).await);
        if !allowed {
            return Err(into_resp(bad("Không thể chuyển trực tiếp sang trạng thái này. Hãy dùng chức năng Báo cáo kết quả / Duyệt.")));
        }
        hist = Some(format!("chuyển trạng thái thành {}", if to == "doing" { "Đang thực hiện" } else { "Chưa thực hiện" }));
        qb.push(", status = ").push_bind(to);
    }
    qb.push(" WHERE id = ").push_bind(t.id);
    q(qb.build().execute(&svc.db).await)?;
    if let Some(h) = hist {
        svc.hist(t.id, u.id, "status", &h).await;
    }
    ok(json!({ "ok": true, "warnings": [] }))
}

async fn ext_request(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if t.assignee_id != Some(u.id) {
        return Err(into_resp(forbidden("Chỉ người chủ trì được đề nghị gia hạn")));
    }
    if t.status != "todo" && t.status != "doing" {
        return Err(into_resp(bad("Công việc không còn đang thực hiện")));
    }
    let pend: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM task_extensions WHERE task_id = ? AND status = 'pending'").bind(t.id).fetch_one(&svc.db).await)?;
    if pend > 0 {
        return Err(into_resp(bad("Đã có đề nghị gia hạn đang chờ duyệt")));
    }
    let nd_raw = must(&b, "new_due", "Hạn mới", 40)?;
    let reason = must(&b, "reason", "Lý do", 2000)?;
    let nd = norm_due(Some(&nd_raw), "17:00:00").map_err(|m| into_resp(bad(m)))?.unwrap_or_default();
    if t.due_date.as_deref().map_or(false, |d| nd.as_str() <= d) {
        return Err(into_resp(bad("Hạn mới phải sau hạn hiện tại")));
    }
    let eid: i64 = q(sqlx::query_scalar("INSERT INTO task_extensions (task_id, requested_by, old_due, new_due, reason, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?) RETURNING id")
        .bind(t.id).bind(u.id).bind(&t.due_date).bind(&nd).bind(&reason).bind(now_str()).fetch_one(&svc.db).await)?;
    svc.hist(t.id, u.id, "extension", &format!("đề nghị gia hạn đến {}: {reason}", &nd[..16])).await;
    if t.assigner_id == Some(u.id) {
        let now = now_str();
        q(sqlx::query("UPDATE task_extensions SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?").bind(u.id).bind(&now).bind(eid).execute(&svc.db).await)?;
        q(sqlx::query("UPDATE tasks SET due_date = ?, reminded_at = NULL, updated_at = ? WHERE id = ?").bind(&nd).bind(&now).bind(t.id).execute(&svc.db).await)?;
    }
    ok(json!({ "id": eid, "shifted": [] }))
}

async fn ext_decide(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(eid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let e: (i64, i64, Option<String>, String) = q(sqlx::query_as("SELECT id, task_id, new_due, status FROM task_extensions WHERE id = ?").bind(eid).fetch_optional(&svc.db).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    let t = q(svc.get(e.1).await)?.ok_or_else(|| into_resp(forbidden(NO_PERM)))?;
    if !svc.can_manage(&u, &t).await {
        return Err(into_resp(forbidden("Chỉ người giao việc được duyệt gia hạn")));
    }
    if e.3 != "pending" {
        return Err(into_resp(bad("Đề nghị đã được xử lý")));
    }
    let approve = flag(b.get("approve"));
    let note: Option<String> = s_of(&b, "note").filter(|x| !x.is_empty()).map(|n| n.chars().take(2000).collect());
    let now = now_str();
    q(sqlx::query("UPDATE task_extensions SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?").bind(if approve { "approved" } else { "rejected" }).bind(u.id).bind(&now).bind(&note).bind(eid).execute(&svc.db).await)?;
    if approve {
        q(sqlx::query("UPDATE tasks SET due_date = ?, reminded_at = NULL, overdue_notified_at = NULL, updated_at = ? WHERE id = ?").bind(&e.2).bind(&now).bind(t.id).execute(&svc.db).await)?;
    }
    let until = if approve { format!(" đến {}", e.2.as_deref().unwrap_or("").chars().take(16).collect::<String>()) } else { String::new() };
    svc.hist(t.id, u.id, "extension.decide", &format!("{} gia hạn{until}{}", if approve { "đồng ý" } else { "không đồng ý" }, note.map(|n| format!(": {n}")).unwrap_or_default())).await;
    ok(json!({ "ok": true, "shifted": [] }))
}

async fn checklist_add(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load(&svc, &u, id).await?;
    if !svc.can_work(&u, &t).await && !svc.is_collaborator(&u, &t).await {
        return Err(into_resp(forbidden(NO_PERM)));
    }
    if locked_for(&svc, &u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    let content = must(&b, "content", "Nội dung", 500)?;
    let max: i64 = q(sqlx::query_scalar("SELECT COALESCE(MAX(sort_order), 0) FROM task_checklist WHERE task_id = ?").bind(t.id).fetch_one(&svc.db).await)?;
    let cid: i64 = q(sqlx::query_scalar("INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?, ?, ?) RETURNING id").bind(t.id).bind(content).bind(max + 1).fetch_one(&svc.db).await)?;
    ok(json!({ "id": cid }))
}

async fn checklist_item(svc: &TaskService, u: &User, cid: i64, work_only: bool) -> Result<(i64, String, Task), Resp> {
    let c: (i64, i64, String) = q(sqlx::query_as("SELECT id, task_id, content FROM task_checklist WHERE id = ?").bind(cid).fetch_optional(&svc.db).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    let t = q(svc.get(c.1).await)?.ok_or_else(|| into_resp(forbidden(NO_PERM)))?;
    let allowed = svc.can_work(u, &t).await || (!work_only && svc.is_collaborator(u, &t).await);
    if !allowed {
        return Err(into_resp(forbidden(NO_PERM)));
    }
    if locked_for(svc, u, &t).await {
        return Err(into_resp(forbidden(LOCK_MSG)));
    }
    Ok((c.0, c.2, t))
}

async fn checklist_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (cid, content, t) = checklist_item(&svc, &u, cid, false).await?;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE task_checklist SET id = id");
    let mut done: Option<bool> = None;
    if let Some(v) = b.get("done") {
        let d = flag(Some(v));
        done = Some(d);
        qb.push(", done = ").push_bind(d as i64).push(", done_by = ").push_bind(if d { Some(u.id) } else { None }).push(", done_at = ").push_bind(if d { Some(now_str()) } else { None });
    }
    if let Some(c) = s_of(&b, "content").filter(|x| !x.is_empty()) {
        qb.push(", content = ").push_bind(c.chars().take(500).collect::<String>());
    }
    qb.push(" WHERE id = ").push_bind(cid);
    q(qb.build().execute(&svc.db).await)?;
    if let Some(d) = done {
        svc.hist(t.id, u.id, "checklist", &format!("{} mục: {content}", if d { "hoàn thành" } else { "bỏ hoàn thành" })).await;
    }
    let tot: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM task_checklist WHERE task_id = ?").bind(t.id).fetch_one(&svc.db).await)?;
    let dn: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM task_checklist WHERE task_id = ? AND done = 1").bind(t.id).fetch_one(&svc.db).await)?;
    if tot > 0 && (t.status == "todo" || t.status == "doing") {
        let st = if dn > 0 { "doing" } else { t.status.as_str() };
        q(sqlx::query("UPDATE tasks SET progress = ?, status = ? WHERE id = ?").bind((dn as f64 / tot as f64 * 100.0).round() as i64).bind(st).bind(t.id).execute(&svc.db).await)?;
    }
    ok(json!({ "ok": true, "warnings": [] }))
}

async fn checklist_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (cid, _, _) = checklist_item(&svc, &u, cid, true).await?;
    q(sqlx::query("DELETE FROM task_checklist WHERE id = ?").bind(cid).execute(&svc.db).await)?;
    ok(json!({ "ok": true }))
}


// ── Cổng chuyển Node cho tính năng ext chưa port ──────────────────────────────────────────────
/// Dự án có tính năng ext (trường tùy chỉnh, phụ thuộc, bắt buộc hạn/mô tả) ⇒ mọi thao tác chuyển Node để giữ đúng nghiệp vụ.
async fn project_has_ext(svc: &TaskService, pid: i64) -> bool {
    let r: Result<i64, sqlx::Error> = sqlx::query_scalar(
        "SELECT (SELECT COUNT(*) FROM task_fields WHERE project_id = ?1 AND deleted_at IS NULL) \
         + (SELECT COUNT(*) FROM task_dependencies WHERE project_id = ?1) \
         + (SELECT COUNT(*) FROM task_projects WHERE id = ?1 AND (require_due = 1 OR require_description = 1))",
    )
    .bind(pid)
    .fetch_one(&svc.db)
    .await;
    r.map_or(true, |n| n > 0)
}
async fn task_has_deps(svc: &TaskService, tid: i64) -> bool {
    let r: Result<i64, sqlx::Error> = sqlx::query_scalar("SELECT COUNT(*) FROM task_dependencies WHERE predecessor_id = ?1 OR successor_id = ?1").bind(tid).fetch_one(&svc.db).await;
    r.map_or(true, |n| n > 0)
}
async fn task_ext_by_id(svc: &TaskService, tid: i64) -> bool {
    if task_has_deps(svc, tid).await {
        return true;
    }
    let pid: Result<Option<i64>, sqlx::Error> = sqlx::query_scalar("SELECT project_id FROM tasks WHERE id = ?").bind(tid).fetch_optional(&svc.db).await.map(|o| o.flatten());
    match pid {
        Ok(Some(p)) => project_has_ext(svc, p).await,
        Ok(None) => false,
        Err(_) => true,
    }
}

/// Quyết định có chuyển yêu cầu sang Node không (true ⇒ chuyển).
async fn needs_node(svc: &TaskService, method: &axum::http::Method, path: &str, query: &str, body: &[u8]) -> bool {
    let seg: Vec<&str> = path.trim_start_matches("/api/tasks").trim_matches('/').split('/').filter(|x| !x.is_empty()).collect();
    let mutating = method != axum::http::Method::GET;
    let body_json: Value = if body.is_empty() { Value::Null } else { serde_json::from_slice(body).unwrap_or(Value::Null) };
    let ext_keys = ["labels", "fields", "estimated_hours"];
    let body_ext = body_json.as_object().map_or(false, |o| ext_keys.iter().any(|k| o.contains_key(*k)));
    match seg.as_slice() {
        [] if mutating => {
            // POST /api/tasks
            if body_ext {
                return true;
            }
            let pid = i_of(&body_json, "project_id").filter(|x| *x > 0);
            let par = i_of(&body_json, "parent_id").filter(|x| *x > 0);
            if let Some(p) = pid {
                return project_has_ext(svc, p).await;
            }
            if let Some(par) = par {
                return task_ext_by_id(svc, par).await;
            }
            false
        }
        [] => {
            let pid = query.split('&').find_map(|kv| kv.strip_prefix("project_id=")).and_then(|v| v.parse::<i64>().ok());
            match pid {
                Some(p) => project_has_ext(svc, p).await,
                None => false,
            }
        }
        ["checklist", cid] => {
            let tid: Option<i64> = sqlx::query_scalar("SELECT task_id FROM task_checklist WHERE id = ?").bind(cid.parse::<i64>().unwrap_or(0)).fetch_optional(&svc.db).await.ok().flatten();
            match tid { Some(t) => task_ext_by_id(svc, t).await, None => false }
        }
        ["extensions", eid, "decide"] => {
            let tid: Option<i64> = sqlx::query_scalar("SELECT task_id FROM task_extensions WHERE id = ?").bind(eid.parse::<i64>().unwrap_or(0)).fetch_optional(&svc.db).await.ok().flatten();
            match tid { Some(t) => task_ext_by_id(svc, t).await, None => false }
        }
        [id, rest @ ..] => {
            let Ok(tid) = id.parse::<i64>() else { return false };
            if mutating && rest.is_empty() && body_ext {
                return true;
            }
            // Đổi dự án / chuyển nhóm sang dự án có ext
            if mutating && rest.is_empty() {
                if let Some(np) = i_of(&body_json, "project_id").filter(|x| *x > 0) {
                    if project_has_ext(svc, np).await {
                        return true;
                    }
                }
            }
            task_ext_by_id(svc, tid).await
        }
    }
}

async fn ext_gate(State((svc, st)): State<(TaskService, crate::AppState)>, req: Request, next: axum::middleware::Next) -> Resp {
    use axum::response::IntoResponse;
    let (parts, body) = req.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 4 * 1024 * 1024).await else {
        return (axum::http::StatusCode::PAYLOAD_TOO_LARGE, "nội dung quá lớn").into_response();
    };
    let go_node = needs_node(&svc, &parts.method, parts.uri.path(), parts.uri.query().unwrap_or(""), &bytes).await;
    let req = Request::from_parts(parts, axum::body::Body::from(bytes));
    if go_node {
        crate::proxy::proxy_handler(State(st), req).await
    } else {
        next.run(req).await
    }
}

/// Route tĩnh khai TRƯỚC `{id}`; route Node chưa port (projects, milestones, report, labels…) do `main.rs` đưa về proxy.
pub fn routes_with(svc: TaskService, st: crate::AppState) -> Router<crate::AppState> {
    let gate = axum::middleware::from_fn_with_state((svc.clone(), st), ext_gate);
    Router::new()
        .route("/api/tasks", get(list).post(create))
        .route("/api/tasks/counts", get(counts))
        .route("/api/tasks/extensions/{eid}/decide", post(ext_decide))
        .route("/api/tasks/checklist/{cid}", put(checklist_update).delete(checklist_delete))
        .route("/api/tasks/{id}", get(detail).put(update).delete(remove))
        .route("/api/tasks/{id}/start", post(start))
        .route("/api/tasks/{id}/progress", post(progress))
        .route("/api/tasks/{id}/submit", post(submit))
        .route("/api/tasks/{id}/approve", post(approve))
        .route("/api/tasks/{id}/return", post(return_back))
        .route("/api/tasks/{id}/cancel", post(cancel))
        .route("/api/tasks/{id}/reopen", post(reopen))
        .route("/api/tasks/{id}/move", post(move_task))
        .route("/api/tasks/{id}/extensions", post(ext_request))
        .route("/api/tasks/{id}/checklist", post(checklist_add))
        .layer(Extension(svc))
        .layer(gate)
}

#[cfg(test)]
mod http_tests {
    use super::*;
    #[test]
    fn codes() {
        assert_eq!(parse_code("CV-000123"), Some(123));
        assert_eq!(parse_code("cv123"), Some(123));
        assert_eq!(parse_code("#45"), Some(45));
        assert_eq!(parse_code("abc"), None);
        assert_eq!(parse_code("XX-1"), None);
        assert_eq!(code_of(7), "CV-000007");
    }
}
