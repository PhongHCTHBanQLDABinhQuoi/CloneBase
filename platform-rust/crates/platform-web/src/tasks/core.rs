//! Công việc: danh sách, xem/sửa/xóa, nhân bản, chuyển trạng thái, gia hạn, checklist, thống kê
//! (port `server/modules/tasks/index.js`).

use super::cx::{bad, flag, forbidden, ids_of, int, marks, no_perm, not_found, oi, os, st, truthy, Cx, R};
use super::input::{f, validate, F, K};
use super::service::{is_active_work, norm_due, priority_text, status_text, PRIORITIES};
use super::{dates, xlsx, PERM_REPORT, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

pub type Q = Query<HashMap<String, String>>;
pub type Body = Option<Json<Value>>;
pub fn body(b: Body) -> Value {
    b.map(|x| x.0).unwrap_or_else(|| json!({}))
}
pub fn qs<'a>(q: &'a HashMap<String, String>, k: &str) -> Option<&'a str> {
    q.get(k).map(String::as_str).filter(|s| !s.is_empty())
}
pub fn qi(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    qs(q, k).and_then(|s| s.trim().parse().ok())
}
fn like(s: &str) -> String {
    format!("%{s}%")
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/tasks", get(list).post(create))
        .route("/api/tasks/counts", get(counts))
        .route("/api/tasks/report", get(report))
        .route("/api/tasks/extensions/{eid}/decide", post(decide_extension))
        .route("/api/tasks/checklist/{cid}", put(update_checklist).delete(delete_checklist))
        .route("/api/tasks/{id}", get(detail).put(update).delete(delete_task))
        .route("/api/tasks/{id}/clone", post(clone_task))
        .route("/api/tasks/{id}/start", post(start))
        .route("/api/tasks/{id}/progress", post(progress))
        .route("/api/tasks/{id}/submit", post(submit))
        .route("/api/tasks/{id}/approve", post(approve))
        .route("/api/tasks/{id}/return", post(return_task))
        .route("/api/tasks/{id}/cancel", post(cancel))
        .route("/api/tasks/{id}/reopen", post(reopen))
        .route("/api/tasks/{id}/move", post(move_task))
        .route("/api/tasks/{id}/extensions", post(request_extension))
        .route("/api/tasks/{id}/checklist", post(add_checklist))
        .route("/api/tasks/deps/{did}", put(super::ext::update_dep).delete(super::ext::delete_dep))
        .route("/api/tasks/labels/{lid}", put(super::ext::update_label).delete(super::ext::delete_label))
        .route("/api/tasks/sections/{sid}", put(super::project::update_section).delete(super::project::delete_section))
        .route("/api/tasks/milestones/{mid}", delete(super::project::delete_milestone).put(super::project::update_milestone))
}

// ── DANH SÁCH ───────────────────────────────────────────────────────────────
impl Cx {
    /// Điều kiện lọc (bí danh `t`) + tham số.
    pub async fn list_where(&mut self, q: &HashMap<String, String>) -> R<(String, Vec<Value>)> {
        let uid = self.user.id;
        let mut w = vec!["t.deleted_at IS NULL".to_string(), self.visible_where()];
        let mut p: Vec<Value> = vec![];
        let part = |extra: &str| format!("EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = {uid}{extra})");
        match qs(q, "scope") {
            Some("mine") => w.push(format!("t.assignee_id = {uid}")),
            Some("assigned") => w.push(format!("t.assigner_id = {uid}")),
            Some("collab") => w.push(part(" AND p.role = 'collaborator'")),
            Some("follow") => w.push(part(" AND p.role = 'follower'")),
            Some("dept") => {
                if self.user.managed_dept_ids.is_empty() {
                    w.push("0".into());
                } else {
                    let d = self.user.managed_dept_ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
                    w.push(format!("t.department_id IN ({d})"));
                }
            }
            Some("involved") => w.push(format!("(t.assignee_id = {uid} OR t.assigner_id = {uid} OR {})", part(""))),
            Some("team") => w.push(format!("t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = {uid} AND ux.id <> {uid})")),
            _ => {}
        }
        let mut add = |cond: &str, v: Value, w: &mut Vec<String>, p: &mut Vec<Value>| {
            w.push(cond.to_string());
            p.push(v);
        };
        if let Some(v) = qi(q, "project_id") {
            add("t.project_id = ?", json!(v), &mut w, &mut p);
        }
        if let Some(v) = qi(q, "parent_id") {
            add("t.parent_id = ?", json!(v), &mut w, &mut p);
        } else if qs(q, "include_sub") != Some("1") && qs(q, "project_id").is_none() {
            w.push("t.parent_id IS NULL".into());
        }
        match qs(q, "status") {
            Some("open") => w.push("t.status IN ('todo','doing','review')".into()),
            Some(s) => add("t.status = ?", json!(s), &mut w, &mut p),
            None => {}
        }
        if qs(q, "overdue") == Some("1") {
            add("t.status IN ('todo','doing') AND t.due_date < ?", json!(self.now), &mut w, &mut p);
        }
        for (k, cond) in [("assignee_id", "t.assignee_id = ?"), ("department_id", "t.department_id = ?"), ("section_id", "t.section_id = ?")] {
            if let Some(v) = qi(q, k) {
                add(cond, json!(v), &mut w, &mut p);
            }
        }
        if let Some(v) = qs(q, "priority") {
            add("t.priority = ?", json!(v), &mut w, &mut p);
        }
        if let Some(v) = qs(q, "due_from") {
            add("t.due_date >= ?", json!(format!("{v} 00:00:00")), &mut w, &mut p);
        }
        if let Some(v) = qs(q, "due_to") {
            add("t.due_date <= ?", json!(format!("{v} 23:59:59")), &mut w, &mut p);
        }
        for (k, cond) in [("done_from", "t.status = 'done' AND substr(t.completed_at, 1, 10) >= ?"), ("done_to", "t.status = 'done' AND substr(t.completed_at, 1, 10) <= ?")] {
            if let Some(v) = qs(q, k) {
                add(cond, json!(v.chars().take(10).collect::<String>()), &mut w, &mut p);
            }
        }
        if let Some(v) = qs(q, "source_type") {
            w.push("t.source_type = ? AND t.source_id = ?".into());
            p.push(json!(v));
            p.push(json!(qi(q, "source_id")));
        }
        if let Some(text) = qs(q, "q") {
            w.push(
                "(t.id = ? OR t.title LIKE ? OR t.description LIKE ? OR EXISTS (SELECT 1 FROM task_label_links ll JOIN task_labels lb ON lb.id = ll.label_id \
                 WHERE ll.task_id = t.id AND lb.deleted_at IS NULL AND lb.name LIKE ?))"
                    .into(),
            );
            p.push(json!(self.parse_code(text).unwrap_or(-1)));
            p.extend([json!(like(text)), json!(like(text)), json!(like(text))]);
        }
        let int_list = |s: &str, max: usize| s.split(',').filter_map(|x| x.trim().parse::<i64>().ok()).take(max).collect::<Vec<_>>();
        if let Some(v) = qs(q, "label_id") {
            let ids = int_list(v, 20);
            if !ids.is_empty() {
                w.push(format!("EXISTS (SELECT 1 FROM task_label_links ll WHERE ll.task_id = t.id AND ll.label_id IN ({}))", marks(ids.len())));
                p.extend(ids.into_iter().map(|x| json!(x)));
            }
        }
        match qs(q, "flag") {
            Some("urgent") => w.push("t.is_urgent = 1".into()),
            Some("important") => w.push("t.is_important = 1".into()),
            Some("both") => w.push("t.is_urgent = 1 AND t.is_important = 1".into()),
            Some("any") => w.push("(t.is_urgent = 1 OR t.is_important = 1)".into()),
            _ => {}
        }
        if let Some(v) = qs(q, "ids") {
            let ids = int_list(v, 1000);
            if ids.is_empty() {
                w.push("0".into());
            } else {
                w.push(format!("t.id IN ({})", marks(ids.len())));
                p.extend(ids.into_iter().map(|x| json!(x)));
            }
        }
        if let Some(pid) = qi(q, "project_id") {
            let fields = self.fields_of(pid).await?;
            for (k, v) in q {
                let Some(fid) = k.strip_prefix("cf_").and_then(|x| x.parse::<i64>().ok()) else { continue };
                if v.is_empty() {
                    continue;
                }
                let Some(field) = fields.iter().find(|x| int(x, "id") == fid) else { continue };
                let kind = st(field, "type");
                if kind == "multiselect" {
                    w.push("EXISTS (SELECT 1 FROM task_field_values v, json_each(v.value) j WHERE v.task_id = t.id AND v.field_id = ? AND j.value = ?)".into());
                    p.extend([json!(fid), json!(v)]);
                } else if kind == "checkbox" && v == "0" {
                    w.push("NOT EXISTS (SELECT 1 FROM task_field_values v WHERE v.task_id = t.id AND v.field_id = ? AND v.value = '1')".into());
                    p.push(json!(fid));
                } else if matches!(kind, "select" | "checkbox" | "user") {
                    w.push("EXISTS (SELECT 1 FROM task_field_values v WHERE v.task_id = t.id AND v.field_id = ? AND v.value = ?)".into());
                    p.extend([json!(fid), json!(v)]);
                }
            }
        }
        Ok((w.join(" AND "), p))
    }

    /// Dòng danh sách (đã trang trí như Node).
    pub async fn list_rows(&mut self, tail: &str, args: Vec<Value>) -> R<Vec<Value>> {
        let sql = format!(
            "SELECT t.*, a.full_name AS assignee_name, a.avatar_color AS assignee_color, g.full_name AS assigner_name, \
              p.name AS project_name, d.name AS department_name, \
              (SELECT COUNT(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL) AS sub_count, \
              (SELECT COUNT(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL AND s.status = 'done') AS sub_done, \
              (SELECT COUNT(*) FROM task_checklist c WHERE c.task_id = t.id) AS check_count, \
              (SELECT COUNT(*) FROM task_checklist c WHERE c.task_id = t.id AND c.done = 1) AS check_done, \
              (SELECT COUNT(*) FROM comments c WHERE c.entity = 'task' AND c.entity_id = t.id AND c.deleted_at IS NULL) AS comment_count, \
              (SELECT group_concat(user_id) FROM task_participants x WHERE x.task_id = t.id AND x.role = 'collaborator') AS collaborator_ids, \
              (SELECT group_concat(label_id) FROM task_label_links ll WHERE ll.task_id = t.id) AS label_ids, \
              (SELECT name FROM task_sections sc WHERE sc.id = t.section_id) AS section_name \
             FROM tasks t LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users g ON g.id = t.assigner_id \
             LEFT JOIN task_projects p ON p.id = t.project_id LEFT JOIN departments d ON d.id = t.department_id WHERE {tail}"
        );
        let mut rows = self.all(&sql, Value::Array(args)).await?;
        for t in &mut rows {
            let code = self.code_of(int(t, "id"));
            let status = st(t, "status").to_string();
            let due = os(t, "due_date").map(str::to_string);
            t["overdue"] = json!(due.as_deref().is_some_and(|d| is_active_work(&status) && d < self.now.as_str()));
            for k in ["collaborator_ids", "label_ids"] {
                let ids: Vec<i64> = t[k].as_str().map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect()).unwrap_or_else(|| t[k].as_i64().into_iter().collect());
                t[k] = json!(ids);
            }
            let done_at = os(t, "submitted_at").or_else(|| os(t, "completed_at")).unwrap_or("").to_string();
            t["on_time"] = match &due {
                Some(d) if status == "done" => json!(done_at.as_str() <= d.as_str()),
                _ => Value::Null,
            };
            t["code"] = json!(code);
        }
        Ok(rows)
    }

    /// Bảng xuất Excel danh sách (kèm cột trường tùy chỉnh khi xuất trong một dự án).
    async fn export_rows(&mut self, project: Option<i64>, rows: &[Value]) -> R<Vec<Vec<Value>>> {
        let labels = self.labels().await?;
        let fields = match project {
            Some(p) => self.fields_of(p).await?.into_iter().filter(|x| st(x, "type") != "heading").collect(),
            None => vec![],
        };
        let mut head: Vec<Value> = [
            "Mã", "Tên công việc", "Dự án", "Nhóm việc", "Người giao", "Người chủ trì", "Phòng", "Ưu tiên", "Trạng thái", "Khẩn cấp", "Quan trọng",
            "Nhãn", "Tiến độ (%)", "Thời lượng định mức (giờ)", "Ngày bắt đầu", "Hạn hoàn thành", "Ngày báo cáo kết quả", "Ngày hoàn thành",
            "Đúng hạn", "Chất lượng", "Sản phẩm đầu ra",
        ]
        .iter()
        .map(|s| json!(s))
        .collect();
        head.extend(fields.iter().map(|x| x["name"].clone()));
        let mut out = vec![head];
        let yes = |b: bool| json!(if b { "Có" } else { "" });
        let day = |t: &Value, k: &str| json!(os(t, k).map(dates::vn).unwrap_or_default());
        for t in rows {
            let names: Vec<&str> = ids_of(&t["label_ids"]).iter().filter_map(|id| labels.iter().find(|l| int(l, "id") == *id)).map(|l| st(l, "name")).collect();
            let mut r = vec![
                t["code"].clone(), t["title"].clone(), t["project_name"].clone(), t["section_name"].clone(), t["assigner_name"].clone(),
                t["assignee_name"].clone(), t["department_name"].clone(), json!(priority_text(st(t, "priority"))),
                json!(if flag(t, "overdue") { "Quá hạn" } else { status_text(st(t, "status")) }), yes(flag(t, "is_urgent")), yes(flag(t, "is_important")),
                json!(names.join(", ")), t["progress"].clone(), t["estimated_hours"].clone(), day(t, "start_date"), day(t, "due_date"),
                day(t, "submitted_at"), day(t, "completed_at"),
                json!(match t["on_time"].as_bool() { Some(true) => "Có", Some(false) => "Không", None => "" }),
                json!(match st(t, "quality") { "dat" => "Đạt", "khong_dat" => "Không đạt", _ => "" }),
                t["expected_output"].clone(),
            ];
            for field in &fields {
                let v = self.value("SELECT value FROM task_field_values WHERE task_id = ? AND field_id = ?", json!([int(t, "id"), int(field, "id")])).await?;
                r.push(self.field_text(field, v.as_str()).await?);
            }
            out.push(r);
        }
        Ok(out)
    }
    async fn field_text(&mut self, field: &Value, s: Option<&str>) -> R<Value> {
        let Some(s) = s else { return Ok(json!("")) };
        Ok(match st(field, "type") {
            "checkbox" => json!(if s == "1" { "Có" } else { "Không" }),
            "user" => json!(self.name_of(s.parse().unwrap_or(0)).await?),
            "multiselect" => json!(serde_json::from_str::<Vec<String>>(s).unwrap_or_default().join(", ")),
            "file" => {
                let ids: Vec<i64> = serde_json::from_str(s).unwrap_or_default();
                if ids.is_empty() {
                    json!("")
                } else {
                    let sql = format!("SELECT original_name FROM files WHERE id IN ({}) AND deleted_at IS NULL", marks(ids.len()));
                    let names: Vec<String> = self.all(&sql, json!(ids)).await?.iter().map(|r| st(r, "original_name").to_string()).collect();
                    json!(names.join(", "))
                }
            }
            _ => super::service::parse_field_value(field, s),
        })
    }
}

pub const ORDER: &str = "CASE t.status WHEN 'review' THEN 0 WHEN 'doing' THEN 1 WHEN 'todo' THEN 2 WHEN 'done' THEN 3 ELSE 4 END, COALESCE(t.due_date, '9999'), t.id DESC";

async fn list(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let (w, p) = cx.list_where(&q).await?;
    let order = if qs(&q, "sort") == Some("created") { "t.id DESC" } else { ORDER };
    let limit = qi(&q, "limit").filter(|x| *x > 0).unwrap_or(500).min(2000);
    let mut rows = cx.list_rows(&format!("{w} ORDER BY {order} LIMIT {limit}"), p).await?;
    if let Some(fmt @ ("csv" | "xlsx")) = qs(&q, "format") {
        // Cột trường tùy chỉnh chỉ thêm khi người gọi xem được dự án (tên trường của dự án riêng không lộ qua tiêu đề cột).
        let mut xp = qi(&q, "project_id").filter(|x| *x != 0);
        if let Some(pid) = xp {
            let p = cx.project(pid).await?;
            if !cx.can_view_project(&p).await? {
                xp = None;
            }
        }
        let table = cx.export_rows(xp, &rows).await?;
        return Ok(xlsx::table("danh-sach-cong-viec", table, fmt == "xlsx"));
    }
    if let (Some(pid), Some("1")) = (qi(&q, "project_id"), qs(&q, "with_fields")) {
        let fields = cx.fields_of(pid).await?;
        let ids: Vec<i64> = rows.iter().map(|t| int(t, "id")).collect();
        let mut vals = cx.values_for(&ids, &fields).await?;
        for t in &mut rows {
            t["cf"] = Value::Object(vals.remove(&int(t, "id")).unwrap_or_default());
        }
    }
    Ok(Json(rows).into_response())
}

async fn counts(State(s): State<AppState>, AuthUser(u): AuthUser) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let mut out = Map::new();
    for scope in ["mine", "assigned", "collab", "follow", "dept"] {
        let q = HashMap::from([("scope".to_string(), scope.to_string()), ("status".to_string(), "open".to_string())]);
        let (w, p) = cx.list_where(&q).await?;
        let n = cx.count(&format!("SELECT COUNT(*) FROM tasks t WHERE {w}"), Value::Array(p)).await?;
        out.insert(scope.into(), json!(n));
    }
    Ok(Json(Value::Object(out)).into_response())
}

// ── TẠO / XEM / SỬA / XÓA ───────────────────────────────────────────────────
pub const TASK_SCHEMA: &[F] = &[
    f("title", K::Str, "Tên công việc").req().max(500),
    f("description", K::Str, "Mô tả").max(20000),
    f("expected_output", K::Str, "Sản phẩm đầu ra").max(2000),
    f("assignee_id", K::Int, "Người chủ trì").req(),
    f("priority", K::Enum(PRIORITIES), "Mức ưu tiên"),
    f("start_date", K::Date, "Ngày bắt đầu"),
    f("due_date", K::Str, "Hạn hoàn thành").max(25),
    f("project_id", K::Int, "Dự án"),
    f("section_id", K::Int, "Nhóm việc"),
    f("parent_id", K::Int, "Công việc cha"),
    f("collaborators", K::Ints, "Người phối hợp"),
    f("followers", K::Ints, "Người theo dõi"),
    f("require_approval", K::Bool, "Cần duyệt"),
    f("source_type", K::Str, "Nguồn").max(30),
    f("source_id", K::Int, "Mã nguồn"),
    f("estimated_hours", K::Num, "Thời lượng định mức (giờ)").range(0, 10000),
    f("is_urgent", K::Bool, "Khẩn cấp"),
    f("is_important", K::Bool, "Quan trọng"),
    f("labels", K::Ints, "Nhãn"),
    f("fields", K::Json, "Trường tùy chỉnh"),
];

fn text_list(v: &Value) -> Vec<String> {
    super::service::str_list(v)
}

async fn create(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require_create()?;
    let data = Value::Object(validate(&raw, TASK_SCHEMA, false)?);
    let due = norm_due(&data["due_date"])?;
    if let (Some(d), Some(start)) = (&due, os(&data, "start_date")) {
        if d.as_str() < start {
            return Err(bad("Hạn hoàn thành phải sau ngày bắt đầu"));
        }
    }
    let mut project = oi(&data, "project_id");
    if project.is_none() {
        if let Some(pp) = oi(&data, "parent_id") {
            project = oi(&cx.task(pp).await?, "project_id");
        }
    }
    cx.check_required(due.is_some(), st(&data, "description"), project).await?;
    if !data["fields"].is_null() && !data["fields"].is_object() && !data["fields"].is_array() {
        return Err(bad("Trường tùy chỉnh không hợp lệ"));
    }
    let id = cx.create_task(&data, &text_list(&raw["checklist"]), &ids_of(&raw["file_ids"]), false, true).await?;
    cx.audit("task.create", "task", Some(id), &format!("Giao việc: {}", st(&data, "title")), None).await?;
    let code = cx.code_of(id);
    cx.done(json!({ "id": id, "code": code })).await
}

async fn detail(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let t = cx.load_task(id).await?;
    let mut full = cx.list_rows("t.id = ?", vec![json!(id)]).await?.pop().ok_or_else(|| not_found("Không tìm thấy công việc"))?;
    full["collaborators"] = json!(cx.participants(id, "collaborator").await?);
    full["followers"] = json!(cx.participants(id, "follower").await?);
    full["checklist"] = json!(cx.all("SELECT * FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id", json!([id])).await?);
    full["subtasks"] = json!(cx.list_rows("t.parent_id = ? AND t.deleted_at IS NULL ORDER BY t.id", vec![json!(id)]).await?);
    full["extensions"] = json!(cx.all(
        "SELECT e.*, u.full_name AS requested_by_name, d.full_name AS decided_by_name FROM task_extensions e \
         LEFT JOIN users u ON u.id = e.requested_by LEFT JOIN users d ON d.id = e.decided_by WHERE e.task_id = ? ORDER BY e.id DESC",
        json!([id])).await?);
    full["history"] = json!(cx.all("SELECT h.*, u.full_name AS user_name FROM task_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.task_id = ? ORDER BY h.id DESC", json!([id])).await?);
    let mut parent = match oi(&t, "parent_id") {
        Some(p) => cx.one("SELECT id, title FROM tasks WHERE id = ?", json!([p])).await?,
        None => Value::Null,
    };
    if !parent.is_null() {
        parent["code"] = json!(cx.code_of(int(&parent, "id")));
    }
    full["parent"] = parent;
    let project = oi(&t, "project_id");
    let (proj, sections, fields) = match project {
        Some(p) => (
            cx.project(p).await?,
            cx.all("SELECT id, name FROM task_sections WHERE project_id = ? ORDER BY sort_order, id", json!([p])).await?,
            cx.fields_of(p).await?,
        ),
        None => (Value::Null, vec![], vec![]),
    };
    full["sections"] = json!(sections);
    let vals = cx.values_for(&[id], &fields).await?.remove(&id).unwrap_or_default();
    full["fields"] = json!(fields);
    full["field_values"] = Value::Object(vals);
    full["field_files"] = json!(cx.all(
        "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name \
         FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.entity = 'task_cf' AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id",
        json!([id])).await?);
    full["predecessors"] = json!(cx.predecessors(id).await?);
    full["successors"] = json!(cx.successors(id).await?);
    let closed = matches!(st(&t, "status"), "done" | "cancelled");
    full["date_warnings"] = json!(if closed { vec![] } else { cx.date_violations(&t).await? });
    full["completion_edits"] = json!(cx.all("SELECT c.*, u.full_name AS user_name FROM task_completion_edits c LEFT JOIN users u ON u.id = c.user_id WHERE c.task_id = ? ORDER BY c.id DESC", json!([id])).await?);
    full["project_settings"] = if proj.is_null() {
        Value::Null
    } else {
        json!({ "dep_mode": proj["dep_mode"], "dep_auto_shift": flag(&proj, "dep_auto_shift"), "lock_result": flag(&proj, "lock_result"),
                "require_due": flag(&proj, "require_due"), "require_description": flag(&proj, "require_description") })
    };
    full["actual_done_at"] = json!(os(&t, "submitted_at").or_else(|| os(&t, "completed_at")));
    let locked = cx.locked_for(&t).await?;
    let manage = cx.can_manage(&t).await?;
    let work = cx.can_work(&t).await?;
    let collab = cx.is_collaborator(&t).await?;
    full["locked"] = json!(locked);
    full["perm"] = json!({
        "manage": manage && !locked, "work": work && !locked, "collaborate": (work || collab) && !locked,
        "approve": manage && (oi(&t, "assigner_id") != oi(&t, "assignee_id") || cx.user.is_admin),
        "deps": project.is_some() && manage && !locked,
        "edit_done_at": st(&t, "status") == "done" && manage && !locked,
        "fields": work && !locked,
    });
    Ok(Json(full).into_response())
}

impl Cx {
    /// Chuyển công việc (kèm việc con) sang dự án khác: bỏ giá trị trường và phụ thuộc cũ.
    pub async fn move_children(&mut self, task: i64, project: Option<i64>) -> R<()> {
        self.clear_field_values(task).await?;
        self.run("DELETE FROM task_dependencies WHERE predecessor_id = ? OR successor_id = ?", json!([task, task])).await?;
        for sid in self.int_col("SELECT id FROM tasks WHERE parent_id = ? AND deleted_at IS NULL", json!([task])).await? {
            let now = self.now.clone();
            self.update("tasks", sid, json!({ "project_id": project, "section_id": null, "updated_at": now })).await?;
            self.clear_field_values(sid).await?;
            self.run("DELETE FROM task_dependencies WHERE predecessor_id = ? OR successor_id = ?", json!([sid, sid])).await?;
        }
        Ok(())
    }
    pub async fn notify_task(&mut self, t: &Value, to: &[i64], title: &str, body: Option<&str>) -> R<()> {
        let id = int(t, "id");
        let head = format!("{title}: {}", st(t, "title"));
        self.notify(to, "task", &head, body, &format!("/tasks/{id}"), Some(("task", id))).await
    }
}

async fn update(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_manage(&t).await? {
        return Err(forbidden("Chỉ người giao việc / quản lý dự án được sửa công việc"));
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Công việc đã hoàn thành, dự án khóa sửa kết quả: chỉ quản lý dự án được sửa"));
    }
    let data = Value::Object(validate(&raw, TASK_SCHEMA, true)?);
    let has = |k: &str| data.get(k).is_some();
    if has("title") && os(&data, "title").is_none() {
        return Err(bad("Tên công việc là bắt buộc"));
    }
    let mut upd = Map::new();
    let mut changes: Vec<String> = vec![];
    for (k, label) in [
        ("title", "tên"), ("description", "mô tả"), ("expected_output", "sản phẩm đầu ra"), ("priority", "mức ưu tiên"), ("start_date", "ngày bắt đầu"),
        ("section_id", "nhóm việc"), ("estimated_hours", "thời lượng định mức"), ("is_urgent", "cờ khẩn cấp"), ("is_important", "cờ quan trọng"),
    ] {
        if !has(k) || data[k] == t[k] || (data[k].as_f64().is_some() && data[k].as_f64() == t[k].as_f64()) {
            continue;
        }
        if data[k].is_null() && matches!(k, "priority" | "is_urgent" | "is_important") {
            continue;
        }
        upd.insert(k.into(), data[k].clone());
        changes.push(label.into());
    }
    let mut due = os(&t, "due_date").map(str::to_string);
    let mut date_changed = upd.contains_key("start_date");
    if has("due_date") {
        let d = norm_due(&data["due_date"])?;
        if d != due {
            upd.insert("due_date".into(), json!(d));
            upd.insert("reminded_at".into(), Value::Null);
            changes.push(format!("hạn hoàn thành đổi thành {}", d.as_deref().map(dates::vn_time).unwrap_or_else(|| "không có hạn".into())));
            due = d;
            date_changed = true;
        }
    }
    let start = upd.get("start_date").unwrap_or(&t["start_date"]).as_str().unwrap_or("").to_string();
    if let Some(d) = &due {
        if !start.is_empty() && d.get(..10).unwrap_or("") < start.as_str() {
            return Err(bad("Hạn hoàn thành phải sau ngày bắt đầu"));
        }
    }
    let old_project = oi(&t, "project_id");
    let mut project = old_project;
    let mut moved = false;
    if has("project_id") {
        let np_id = oi(&data, "project_id").filter(|x| *x > 0);
        if np_id != old_project {
            let mut np = Value::Null;
            if let Some(p) = np_id {
                np = cx.project(p).await?;
                if np.is_null() {
                    return Err(not_found("Không tìm thấy dự án"));
                }
                if !cx.can_view_project(&np).await? {
                    return Err(forbidden("Bạn không thuộc dự án đích"));
                }
                if st(&np, "status") != "active" {
                    return Err(bad("Dự án đích đã đóng"));
                }
            }
            if oi(&t, "parent_id").is_some() {
                return Err(bad("Công việc con thuộc dự án của công việc cha; hãy chuyển công việc cha"));
            }
            upd.insert("project_id".into(), json!(np_id));
            if !has("section_id") {
                upd.insert("section_id".into(), Value::Null);
            }
            project = np_id;
            moved = true;
            changes.push(if np_id.is_some() { format!("chuyển sang dự án {}", st(&np, "name")) } else { "bỏ khỏi dự án".into() });
        }
    }
    if let Some(sec) = upd.get("section_id").and_then(Value::as_i64).filter(|x| *x > 0) {
        let owner = cx.value("SELECT project_id FROM task_sections WHERE id = ?", json!([sec])).await?.as_i64();
        if owner.is_none() || owner != project {
            return Err(bad("Nhóm việc không thuộc dự án của công việc"));
        }
    }
    let desc = upd.get("description").unwrap_or(&t["description"]).as_str().unwrap_or("").to_string();
    cx.check_required(due.is_some(), &desc, project).await?;

    if let Some(a) = oi(&data, "assignee_id").filter(|a| *a > 0 && Some(*a) != oi(&t, "assignee_id")) {
        upd.insert("assignee_id".into(), json!(a));
        upd.insert("department_id".into(), cx.dept_of(a).await?);
        changes.push(format!("chuyển người chủ trì cho {}", cx.name_of(a).await?));
        let head = format!("{} giao việc cho bạn", cx.name);
        cx.notify_task(&t, &[a], &head, None).await?;
        cx.notify_task(&t, &[int(&t, "assignee_id")], "Bạn không còn là người chủ trì", None).await?;
    }
    upd.insert("updated_at".into(), json!(cx.now));
    let audit_data = Value::Object(upd.clone());
    cx.update("tasks", id, Value::Object(upd)).await?;
    if moved {
        cx.move_children(id, project).await?;
    }
    if has("collaborators") && !data["collaborators"].is_null() {
        let ids = ids_of(&data["collaborators"]);
        let before = cx.participants(id, "collaborator").await?;
        cx.set_participants(id, "collaborator", &ids).await?;
        let added: Vec<i64> = ids.iter().copied().filter(|x| !before.contains(x)).collect();
        if !added.is_empty() {
            cx.notify_task(&t, &added, "Bạn được thêm phối hợp", None).await?;
        }
        changes.push("cập nhật người phối hợp".into());
    }
    if has("followers") && !data["followers"].is_null() {
        cx.set_participants(id, "follower", &ids_of(&data["followers"])).await?;
        changes.push("cập nhật người theo dõi".into());
    }
    if has("labels") && !data["labels"].is_null() {
        let before = cx.label_ids_of(id).await?;
        let mut after = cx.set_labels(id, &ids_of(&data["labels"])).await?;
        after.sort_unstable();
        if before != after {
            changes.push("cập nhật nhãn".into());
        }
    }
    if data["fields"].is_object() {
        let fresh = cx.task(id).await?;
        let ch = cx.save_field_values(&fresh, &data["fields"], true).await?;
        if !ch.is_empty() {
            changes.push(format!("cập nhật {}", ch.join(", ")));
        }
    }
    let summary = changes.join(", ");
    if !changes.is_empty() {
        cx.hist(id, "update", &format!("cập nhật: {summary}")).await?;
    }
    let shifted = if date_changed { cx.auto_shift(id).await? } else { vec![] };
    if !changes.is_empty() {
        let to = cx.watchers(id).await?;
        let head = format!("{} cập nhật công việc", cx.name);
        cx.notify_task(&t, &to, &head, Some(&summary)).await?;
    }
    cx.audit("task.update", "task", Some(id), &format!("Cập nhật: {}", st(&t, "title")), Some(audit_data)).await?;
    cx.emit_task("task.updated", id).await?;
    let fresh = cx.task(id).await?;
    let warnings = if matches!(st(&fresh, "status"), "done" | "cancelled") { vec![] } else { cx.date_violations(&fresh).await? };
    cx.done(json!({ "ok": true, "shifted": shifted, "warnings": warnings })).await
}

async fn delete_task(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_manage(&t).await? {
        return Err(forbidden("Chỉ người giao việc được xóa"));
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Công việc đã hoàn thành, dự án khóa sửa kết quả: chỉ quản lý dự án được xóa"));
    }
    let to = cx.watchers(id).await?;
    cx.emit_task("task.deleted", id).await?;
    let now = cx.now.clone();
    cx.run("UPDATE tasks SET deleted_at = ? WHERE id = ? OR parent_id = ?", json!([now, id, id])).await?;
    let head = format!("{} đã xóa công việc", cx.name);
    cx.notify_task(&t, &to, &head, None).await?;
    cx.audit("task.delete", "task", Some(id), &format!("Xóa: {}", st(&t, "title")), None).await?;
    cx.done(json!({ "ok": true })).await
}

// ── NHÂN BẢN ────────────────────────────────────────────────────────────────
/// Dự án còn mở và người thao tác còn xem được.
async fn project_ok(cx: &mut Cx, pid: Option<i64>) -> R<bool> {
    let Some(pid) = pid else { return Ok(false) };
    let p = cx.project(pid).await?;
    Ok(st(&p, "status") == "active" && cx.can_view_project(&p).await?)
}

async fn clone_task(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[
        f("title", K::Str, "Tên công việc").max(500),
        f("assignee_id", K::Int, "Người chủ trì"),
        f("start_date", K::Date, "Ngày bắt đầu"),
        f("include_checklist", K::Bool, "Kèm các bước"),
        f("include_subtasks", K::Bool, "Kèm việc con"),
        f("include_participants", K::Bool, "Kèm người tham gia"),
    ];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require_create()?;
    let t = cx.load_task(id).await?;
    let data = Value::Object(validate(&raw, SCHEMA, true)?);
    let today = cx.today();
    let start0 = os(&t, "start_date").map(str::to_string).or_else(|| st(&t, "created_at").get(..10).map(str::to_string)).unwrap_or(today);
    let delta = os(&data, "start_date").map_or(0, |d| dates::diff(&start0, d));
    let with_check = data["include_checklist"] != json!(0);
    let with_people = data["include_participants"] != json!(0);
    let mut parent_ok = false;
    if let Some(pp) = oi(&t, "parent_id") {
        let p = cx.task(pp).await?;
        parent_ok = !p.is_null() && cx.can_work(&p).await? && !matches!(st(&p, "status"), "done" | "cancelled");
    }
    let top_project_ok = project_ok(&mut cx, oi(&t, "project_id")).await?;

    let mut queue = vec![t.clone()];
    if flag(&data, "include_subtasks") {
        queue.extend(cx.all("SELECT * FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status <> 'cancelled' ORDER BY id", json!([id])).await?);
    }
    let mut new_id = 0;
    let mut subs = 0;
    for (i, src) in queue.iter().enumerate() {
        let sid = int(src, "id");
        let checklist: Vec<String> = if with_check {
            cx.all("SELECT content FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id", json!([sid])).await?.iter().map(|c| st(c, "content").to_string()).collect()
        } else {
            vec![]
        };
        let own_ok = project_ok(&mut cx, oi(src, "project_id")).await?;
        let (collabs, followers) = if with_people {
            (cx.participants(sid, "collaborator").await?, cx.participants(sid, "follower").await?)
        } else {
            (vec![], vec![])
        };
        let shift = |v: Option<&str>| v.map(|d| dates::shift(d, delta));
        let mut d = json!({
            "title": src["title"], "description": src["description"], "expected_output": src["expected_output"], "assignee_id": src["assignee_id"],
            "priority": src["priority"], "start_date": shift(Some(os(src, "start_date").unwrap_or(&start0))), "due_date": shift(os(src, "due_date")),
            "project_id": if own_ok { src["project_id"].clone() } else { Value::Null },
            "section_id": if own_ok { src["section_id"].clone() } else { Value::Null },
            "collaborators": collabs, "followers": followers, "require_approval": i64::from(flag(src, "require_approval")),
            "estimated_hours": src["estimated_hours"], "is_urgent": src["is_urgent"], "is_important": src["is_important"],
            "labels": cx.label_ids_of(sid).await?,
        });
        if i == 0 {
            d["title"] = json!(os(&data, "title").map(str::to_string).unwrap_or_else(|| format!("{} (bản sao)", st(&t, "title"))));
            if let Some(a) = oi(&data, "assignee_id") {
                d["assignee_id"] = json!(a);
            }
            d["parent_id"] = if parent_ok { t["parent_id"].clone() } else { Value::Null };
            if !parent_ok {
                d["project_id"] = if top_project_ok { t["project_id"].clone() } else { Value::Null };
            }
        } else {
            d["parent_id"] = json!(new_id);
            d["project_id"] = if top_project_ok { t["project_id"].clone() } else { Value::Null };
            d["section_id"] = if own_ok { src["section_id"].clone() } else { Value::Null };
        }
        let nid = cx.create_task(&d, &checklist, &[], false, false).await?;
        // Giá trị trường tùy chỉnh (trừ tệp) khi bản sao vẫn cùng dự án.
        let nt = cx.task(nid).await?;
        if let Some(pid) = oi(&nt, "project_id").filter(|p| Some(*p) == oi(src, "project_id")) {
            for field in cx.fields_of(pid).await? {
                if matches!(st(&field, "type"), "file" | "heading") {
                    continue;
                }
                let v = cx.value("SELECT value FROM task_field_values WHERE task_id = ? AND field_id = ?", json!([sid, int(&field, "id")])).await?;
                if let Some(v) = v.as_str() {
                    cx.put_field_value(nid, int(&field, "id"), v).await?;
                }
            }
        }
        let text = format!("nhân bản từ công việc {}", cx.code_of(sid));
        cx.hist(nid, "clone", &text).await?;
        if i == 0 {
            new_id = nid;
        } else {
            subs += 1;
        }
    }
    let extra = if subs > 0 { format!(" kèm {subs} việc con") } else { String::new() };
    let summary = format!("Nhân bản công việc #{id} \"{}\"{extra}", st(&t, "title"));
    cx.audit("task.clone", "task", Some(new_id), &summary, Some(json!({ "from": id, "delta_days": delta }))).await?;
    cx.done(json!({ "id": new_id, "subtasks": subs })).await
}

// ── CHUYỂN TRẠNG THÁI ───────────────────────────────────────────────────────
async fn start(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_take_part(&t).await? {
        return Err(no_perm());
    }
    if st(&t, "status") != "todo" {
        return Err(bad("Công việc không ở trạng thái chưa thực hiện"));
    }
    let warnings = cx.enforce_order(&t, false).await?;
    let now = cx.now.clone();
    cx.update("tasks", id, json!({ "status": "doing", "updated_at": now })).await?;
    cx.hist(id, "start", "bắt đầu thực hiện").await?;
    cx.emit_status(id, "todo").await?;
    let head = format!("{} bắt đầu thực hiện", cx.name);
    cx.notify_task(&t, &[int(&t, "assigner_id")], &head, None).await?;
    cx.done(json!({ "ok": true, "status": "doing", "warnings": warnings })).await
}

async fn progress(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("progress", K::Int, "Tiến độ").req().range(0, 100), f("note", K::Str, "Ghi chú").max(2000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_take_part(&t).await? {
        return Err(forbidden("Bạn không tham gia công việc này"));
    }
    let status = st(&t, "status").to_string();
    if matches!(status.as_str(), "done" | "cancelled") {
        return Err(bad("Công việc đã kết thúc"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let pct = int(&data, "progress");
    let note = os(&data, "note");
    let warnings = if status == "todo" { cx.enforce_order(&t, false).await? } else { vec![] };
    let next = if status == "todo" { "doing" } else { status.as_str() };
    let now = cx.now.clone();
    cx.update("tasks", id, json!({ "progress": pct, "status": next, "updated_at": now })).await?;
    let suffix = note.map(|n| format!(": {n}")).unwrap_or_default();
    cx.hist(id, "progress", &format!("cập nhật tiến độ từ {}% lên {pct}%{suffix}", int(&t, "progress"))).await?;
    if status == "todo" {
        cx.emit_status(id, "todo").await?;
    } else {
        cx.emit_task("task.updated", id).await?;
    }
    match note {
        Some(n) => {
            let text = format!("[Cập nhật tiến độ {pct}%] {n}");
            let a = json!([id, cx.user.id, text, cx.now, cx.now]);
            cx.run("INSERT INTO comments (entity, entity_id, user_id, body, created_at, updated_at) VALUES ('task', ?, ?, ?, ?, ?)", a).await?;
            let to = cx.watchers(id).await?;
            let head = format!("{} bình luận", cx.name);
            cx.notify_task(&t, &to, &head, Some(&text)).await?;
        }
        None => cx.notify_task(&t, &[int(&t, "assigner_id")], &format!("Tiến độ {pct}%"), None).await?,
    }
    cx.done(json!({ "ok": true, "progress": pct, "warnings": warnings })).await
}

async fn open_subtasks(cx: &mut Cx, id: i64) -> R<i64> {
    cx.count("SELECT COUNT(*) FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')", json!([id])).await
}

async fn submit(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("result", K::Str, "Báo cáo kết quả").req().max(20000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_work(&t).await? {
        return Err(forbidden("Chỉ người chủ trì được báo cáo kết quả"));
    }
    let status = st(&t, "status").to_string();
    if !is_active_work(&status) {
        return Err(bad("Công việc không ở trạng thái đang thực hiện"));
    }
    let open = open_subtasks(&mut cx, id).await?;
    if open > 0 && !truthy(&raw["force"]) {
        return Err(bad(format!("Còn {open} công việc con chưa hoàn thành")));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let result = st(&data, "result").to_string();
    let warnings = cx.enforce_order(&t, true).await?;
    let self_approve = !flag(&t, "require_approval") || oi(&t, "assigner_id") == oi(&t, "assignee_id");
    let next = if self_approve { "done" } else { "review" };
    let now = cx.now.clone();
    let completed = self_approve.then(|| now.clone());
    cx.update("tasks", id, json!({ "result": result, "submitted_at": now, "progress": 100, "updated_at": now, "status": next, "completed_at": completed })).await?;
    cx.attach_files(&ids_of(&raw["file_ids"]), "task", id).await?;
    cx.hist(id, "submit", if self_approve { "báo cáo kết quả và hoàn thành" } else { "báo cáo kết quả, trình người giao duyệt" }).await?;
    cx.emit_status(id, &status).await?;
    if self_approve {
        cx.emit_task("task.done", id).await?;
    }
    let to = if self_approve { cx.watchers(id).await? } else { vec![int(&t, "assigner_id")] };
    let head = if self_approve { "Đã hoàn thành".to_string() } else { format!("{} trình duyệt kết quả", cx.name) };
    let short: String = result.chars().take(200).collect();
    cx.notify_task(&t, &to, &head, Some(&short)).await?;
    cx.audit("task.submit", "task", Some(id), &format!("Báo cáo kết quả: {}", st(&t, "title")), None).await?;
    cx.done(json!({ "ok": true, "status": next, "warnings": warnings })).await
}

async fn approve(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    // `quality` chỉ bắt buộc khi CHƯA bật thang điểm — bật rồi thì chấm `score`, còn Đạt/Không đạt
    // suy ra từ điểm tối thiểu, để mọi báo cáo và thống kê cũ vẫn đọc được như trước.
    const SCHEMA: &[F] = &[
        f("quality", K::Enum(&["dat", "khong_dat"]), "Đánh giá chất lượng"),
        f("score", K::Num, "Điểm chất lượng").range(0, 100),
        f("note", K::Str, "Ghi chú").max(2000),
    ];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_manage(&t).await? {
        return Err(forbidden("Chỉ người giao việc được duyệt kết quả"));
    }
    if st(&t, "status") != "review" {
        return Err(bad("Công việc không ở trạng thái chờ duyệt"));
    }
    // Người chủ trì không tự duyệt việc người khác giao (trừ quản trị).
    if oi(&t, "assignee_id") == Some(cx.user.id) && oi(&t, "assigner_id") != oi(&t, "assignee_id") && !cx.user.is_admin {
        return Err(forbidden("Người chủ trì không tự duyệt kết quả của mình"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let cfg = cx.config().await?;
    let scale = cfg["quality_scale"].as_i64().unwrap_or(0);
    let pass = cfg["quality_pass"].as_i64().unwrap_or(0);
    let score = data.get("score").and_then(Value::as_f64);
    let (quality, score) = if scale > 0 {
        let Some(sc) = score else { return Err(bad(format!("Cần chấm điểm chất lượng (thang {scale})"))) };
        if !sc.is_finite() || sc < 0.0 || sc > scale as f64 {
            return Err(bad(format!("Điểm chất lượng phải từ 0 đến {scale}")));
        }
        let q = st(&data, "quality");
        // Chấm điểm rồi mà còn gửi kèm Đạt/Không đạt trái với điểm thì từ chối, đừng tự sửa của người ta.
        let suy = if sc >= pass as f64 { "dat" } else { "khong_dat" };
        if !q.is_empty() && q != suy {
            return Err(bad(format!("Điểm {sc} ứng với \"{}\" theo mức tối thiểu {pass}, không khớp đánh giá đã gửi", if suy == "dat" { "Đạt" } else { "Không đạt" })));
        }
        (suy.to_string(), Some(sc))
    } else {
        if score.is_some() {
            return Err(bad("Chưa bật thang điểm chấm chất lượng trong cấu hình phân hệ"));
        }
        let q = st(&data, "quality");
        if q.is_empty() {
            return Err(bad("Thiếu đánh giá chất lượng"));
        }
        (q.to_string(), None)
    };
    let quality = quality.as_str();
    let note = os(&data, "note");
    let warnings = cx.enforce_order(&t, true).await?;
    let now = cx.now.clone();
    let me = cx.user.id;
    cx.update("tasks", id, json!({ "status": "done", "completed_at": now, "quality": quality, "quality_score": score, "quality_note": note, "approved_by": me, "approved_at": now, "updated_at": now })).await?;
    cx.emit_status(id, "review").await?;
    cx.emit_task("task.done", id).await?;
    let qt = match (score, quality == "dat") {
        (Some(sc), ok) => {
            let diem = if sc.fract() == 0.0 { format!("{}", sc as i64) } else { format!("{sc}") };
            format!("{diem}/{scale} ({})", if ok { "Đạt" } else { "Không đạt" })
        }
        (None, true) => "Đạt".to_string(),
        (None, false) => "Không đạt".to_string(),
    };
    let qt = qt.as_str();
    let suffix = note.map(|n| format!(" ({n})")).unwrap_or_default();
    cx.hist(id, "approve", &format!("duyệt hoàn thành, chất lượng: {qt}{suffix}")).await?;
    let to = cx.watchers(id).await?;
    let head = format!("{} đã duyệt hoàn thành", cx.name);
    cx.notify_task(&t, &to, &head, Some(&format!("Chất lượng: {qt}"))).await?;
    cx.audit("task.approve", "task", Some(id), &format!("Duyệt hoàn thành: {}", st(&t, "title")), Some(json!({ "quality": quality, "score": score }))).await?;
    cx.done(json!({ "ok": true, "warnings": warnings })).await
}

/// Công việc + quyền quản lý + không bị khóa (trả lại, hủy, mở lại).
async fn managed(cx: &mut Cx, id: i64, deny: &str, locked: &str) -> R<Value> {
    let t = cx.load_task(id).await?;
    if !cx.can_manage(&t).await? {
        return Err(forbidden(deny));
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden(locked));
    }
    Ok(t)
}

async fn return_task(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("note", K::Str, "Lý do trả lại").req().max(2000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = managed(&mut cx, id, "Chỉ người giao việc được trả lại", "Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được trả lại").await?;
    let status = st(&t, "status").to_string();
    if !matches!(status.as_str(), "review" | "done") {
        return Err(bad("Chỉ trả lại công việc đã báo cáo kết quả"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let note = st(&data, "note").to_string();
    let now = cx.now.clone();
    cx.update("tasks", id, json!({ "status": "doing", "completed_at": null, "submitted_at": null, "quality": null, "quality_score": null, "progress": int(&t, "progress").min(90), "updated_at": now })).await?;
    cx.emit_status(id, &status).await?;
    cx.hist(id, "return", &format!("trả lại yêu cầu làm lại/bổ sung: {note}")).await?;
    let head = format!("{} trả lại kết quả", cx.name);
    cx.notify_task(&t, &[int(&t, "assignee_id")], &head, Some(&note)).await?;
    cx.audit("task.return", "task", Some(id), &format!("Trả lại: {}", st(&t, "title")), Some(json!({ "note": note }))).await?;
    cx.done(json!({ "ok": true })).await
}

async fn cancel(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("reason", K::Str, "Lý do hủy").req().max(2000)];
    let mut raw = body(b);
    // Giao diện cũ gửi `note`.
    if raw.get("reason").is_none() && raw.get("note").is_some() {
        raw["reason"] = raw["note"].clone();
    }
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = managed(&mut cx, id, "Chỉ người giao việc được hủy", "Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được hủy").await?;
    let status = st(&t, "status").to_string();
    if status == "cancelled" {
        return Err(bad("Công việc đã hủy"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let reason = st(&data, "reason").to_string();
    let now = cx.now.clone();
    cx.update("tasks", id, json!({ "status": "cancelled", "updated_at": now })).await?;
    cx.emit_status(id, &status).await?;
    cx.hist(id, "cancel", &format!("hủy công việc: {reason}")).await?;
    let to = cx.watchers(id).await?;
    let head = format!("{} đã hủy công việc", cx.name);
    cx.notify_task(&t, &to, &head, Some(&reason)).await?;
    cx.audit("task.cancel", "task", Some(id), &format!("Hủy: {}", st(&t, "title")), Some(json!({ "reason": reason }))).await?;
    cx.done(json!({ "ok": true })).await
}

async fn reopen(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = managed(&mut cx, id, "Bạn không có quyền mở lại công việc", "Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được mở lại").await?;
    let status = st(&t, "status").to_string();
    if !matches!(status.as_str(), "done" | "cancelled") {
        return Err(bad("Công việc đang mở"));
    }
    let now = cx.now.clone();
    // Mở lại thì lần duyệt trước không còn hiệu lực: xóa cả đánh giá lẫn điểm, đừng để điểm cũ
    // bám lại vào lần hoàn thành sau (nhất là khi việc đó lần sau không cần duyệt).
    cx.update("tasks", id, json!({ "status": "doing", "completed_at": null, "quality": null, "quality_score": null, "approved_by": null, "approved_at": null, "updated_at": now })).await?;
    cx.hist(id, "reopen", "mở lại công việc").await?;
    cx.emit_status(id, &status).await?;
    let to = cx.watchers(id).await?;
    let head = format!("{} mở lại công việc", cx.name);
    cx.notify_task(&t, &to, &head, None).await?;
    cx.audit("task.reopen", "task", Some(id), &format!("Mở lại: {}", st(&t, "title")), None).await?;
    cx.done(json!({ "ok": true })).await
}

/// Kéo thả Kanban: đổi nhóm việc hoặc trạng thái đơn giản.
async fn move_task(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    let mut upd = json!({ "updated_at": cx.now });
    let mut warnings = vec![];
    let status = st(&t, "status").to_string();
    if raw.get("section_id").is_some() {
        if !cx.can_work(&t).await? {
            return Err(no_perm());
        }
        let sec = oi(&raw, "section_id").or_else(|| raw["section_id"].as_str().and_then(|x| x.parse().ok())).filter(|x| *x > 0);
        if let Some(sec) = sec {
            let a = json!([sec, oi(&t, "project_id").unwrap_or(-1)]);
            if !cx.exists("SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?", a).await? {
                return Err(bad("Nhóm việc không thuộc dự án của công việc"));
            }
        }
        upd["section_id"] = json!(sec);
    }
    let mut changed = None;
    if let Some(to) = os(&raw, "status").filter(|to| *to != status) {
        if to == "doing" && status == "todo" && cx.can_take_part(&t).await? {
            warnings = cx.enforce_order(&t, false).await?;
        } else if !(to == "todo" && status == "doing" && cx.can_work(&t).await?) {
            return Err(bad("Không thể chuyển trực tiếp sang trạng thái này. Hãy dùng chức năng Báo cáo kết quả / Duyệt."));
        }
        upd["status"] = json!(to);
        cx.hist(id, "status", &format!("chuyển trạng thái thành {}", status_text(to))).await?;
        changed = Some(to.to_string());
    }
    cx.update("tasks", id, upd).await?;
    if changed.is_some() {
        cx.emit_status(id, &status).await?;
    } else {
        cx.emit_task("task.updated", id).await?;
    }
    cx.done(json!({ "ok": true, "warnings": warnings })).await
}

// ── GIA HẠN ─────────────────────────────────────────────────────────────────
async fn request_extension(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("new_due", K::Str, "Hạn mới").req(), f("reason", K::Str, "Lý do").req().max(2000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if oi(&t, "assignee_id") != Some(cx.user.id) {
        return Err(forbidden("Chỉ người chủ trì được đề nghị gia hạn"));
    }
    if !is_active_work(st(&t, "status")) {
        return Err(bad("Công việc không còn đang thực hiện"));
    }
    if cx.exists("SELECT 1 FROM task_extensions WHERE task_id = ? AND status = 'pending'", json!([id])).await? {
        return Err(bad("Đã có đề nghị gia hạn đang chờ duyệt"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let nd = norm_due(&data["new_due"])?.ok_or_else(|| bad("Hạn mới không hợp lệ"))?;
    if os(&t, "due_date").is_some_and(|d| nd.as_str() <= d) {
        return Err(bad("Hạn mới phải sau hạn hiện tại"));
    }
    let reason = st(&data, "reason").to_string();
    let now = cx.now.clone();
    let me = cx.user.id;
    let eid = cx.insert("task_extensions", json!({ "task_id": id, "requested_by": me, "old_due": t["due_date"], "new_due": nd, "reason": reason, "status": "pending", "created_at": now })).await?;
    let short = nd.get(..16).unwrap_or(&nd).to_string();
    cx.hist(id, "extension", &format!("đề nghị gia hạn đến {short}: {reason}")).await?;
    let mut shifted = vec![];
    if oi(&t, "assigner_id") == Some(me) {
        cx.update("task_extensions", eid, json!({ "status": "approved", "decided_by": me, "decided_at": now })).await?;
        cx.update("tasks", id, json!({ "due_date": nd, "reminded_at": null, "updated_at": now })).await?;
        shifted = cx.auto_shift(id).await?;
        cx.emit_task("task.updated", id).await?;
    } else {
        let head = format!("{} đề nghị gia hạn", cx.name);
        cx.notify_task(&t, &[int(&t, "assigner_id")], &head, Some(&format!("Đến {short}, lý do: {reason}"))).await?;
    }
    cx.audit("task.extension.request", "task", Some(id), &format!("Đề nghị gia hạn: {}", st(&t, "title")), Some(json!({ "new_due": nd }))).await?;
    let status = if oi(&t, "assigner_id") == Some(me) { "approved" } else { "pending" };
    cx.done(json!({ "id": eid, "status": status, "shifted": shifted })).await
}

async fn decide_extension(State(s): State<AppState>, AuthUser(u): AuthUser, Path(eid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let e = cx.one("SELECT * FROM task_extensions WHERE id = ?", json!([eid])).await?;
    if e.is_null() {
        return Err(not_found("Không tìm thấy đề nghị gia hạn"));
    }
    let id = int(&e, "task_id");
    let t = cx.load_task(id).await?;
    if !cx.can_manage(&t).await? {
        return Err(forbidden("Chỉ người giao việc được duyệt gia hạn"));
    }
    if st(&e, "status") != "pending" {
        return Err(bad("Đề nghị đã được xử lý"));
    }
    let approve = truthy(&raw["approve"]);
    let note: Option<String> = os(&raw, "note").map(|n| n.chars().take(2000).collect());
    let now = cx.now.clone();
    let me = cx.user.id;
    cx.update("task_extensions", eid, json!({ "status": if approve { "approved" } else { "rejected" }, "decided_by": me, "decided_at": now, "note": note })).await?;
    if approve {
        cx.update("tasks", id, json!({ "due_date": e["new_due"], "reminded_at": null, "overdue_notified_at": null, "updated_at": now })).await?;
    }
    let until = if approve { format!(" đến {}", st(&e, "new_due").get(..16).unwrap_or("")) } else { String::new() };
    let suffix = note.as_deref().map(|n| format!(": {n}")).unwrap_or_default();
    let verb = if approve { "đồng ý" } else { "không đồng ý" };
    cx.hist(id, "extension.decide", &format!("{verb} gia hạn{until}{suffix}")).await?;
    let shifted = if approve { cx.auto_shift(id).await? } else { vec![] };
    if approve {
        cx.emit_task("task.updated", id).await?;
    }
    let head = format!("{} gia hạn", if approve { "Đồng ý" } else { "Không đồng ý" });
    cx.notify_task(&t, &[int(&e, "requested_by")], &head, note.as_deref()).await?;
    cx.audit("task.extension", "task", Some(id), if approve { "Duyệt gia hạn" } else { "Từ chối gia hạn" }, None).await?;
    cx.done(json!({ "ok": true, "shifted": shifted })).await
}

// ── CHECKLIST ───────────────────────────────────────────────────────────────
async fn add_checklist(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("content", K::Str, "Nội dung").req().max(500)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_take_part(&t).await? {
        return Err(no_perm());
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Dự án khóa sửa kết quả sau khi hoàn thành"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let max = cx.count("SELECT COALESCE(MAX(sort_order), 0) FROM task_checklist WHERE task_id = ?", json!([id])).await?;
    let (cid, _) = cx.run("INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?, ?, ?)", json!([id, data["content"], max + 1])).await?;
    cx.done(json!({ "id": cid })).await
}

/// Mục checklist + công việc của nó.
async fn checklist_item(cx: &mut Cx, cid: i64) -> R<(Value, Value)> {
    let c = cx.one("SELECT * FROM task_checklist WHERE id = ?", json!([cid])).await?;
    if c.is_null() {
        return Err(not_found("Không tìm thấy mục checklist"));
    }
    let t = cx.task(int(&c, "task_id")).await?;
    if t.is_null() {
        return Err(no_perm());
    }
    Ok((c, t))
}

async fn update_checklist(State(s): State<AppState>, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let (c, t) = checklist_item(&mut cx, cid).await?;
    if !cx.can_take_part(&t).await? {
        return Err(no_perm());
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Dự án khóa sửa kết quả sau khi hoàn thành"));
    }
    let id = int(&t, "id");
    let mut upd = json!({});
    let done = raw.get("done").map(truthy);
    if let Some(done) = done {
        upd = json!({ "done": i64::from(done), "done_by": done.then_some(cx.user.id), "done_at": done.then(|| cx.now.clone()) });
    }
    if let Some(content) = os(&raw, "content") {
        upd["content"] = json!(content.chars().take(500).collect::<String>());
    }
    cx.update("task_checklist", cid, upd).await?;
    if let Some(done) = done {
        let verb = if done { "hoàn thành" } else { "bỏ hoàn thành" };
        cx.hist(id, "checklist", &format!("{verb} mục: {}", st(&c, "content"))).await?;
    }
    let total = cx.count("SELECT COUNT(*) FROM task_checklist WHERE task_id = ?", json!([id])).await?;
    let finished = cx.count("SELECT COUNT(*) FROM task_checklist WHERE task_id = ? AND done = 1", json!([id])).await?;
    let status = st(&t, "status").to_string();
    let mut warnings = vec![];
    if total > 0 && is_active_work(&status) {
        let mut next = if finished > 0 { "doing".to_string() } else { status.clone() };
        // Chưa đủ điều kiện bắt đầu theo phụ thuộc (dự án chặn) → giữ chưa thực hiện.
        if next == "doing" && status == "todo" {
            match cx.enforce_order(&t, false).await {
                Ok(w) => warnings = w,
                Err(_) => next = "todo".into(),
            }
        }
        let pct = ((finished as f64 / total as f64) * 100.0).round() as i64;
        cx.update("tasks", id, json!({ "progress": pct, "status": next })).await?;
        if next != status {
            cx.emit_status(id, &status).await?;
        }
    }
    cx.done(json!({ "ok": true, "warnings": warnings })).await
}

async fn delete_checklist(State(s): State<AppState>, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let (_, t) = checklist_item(&mut cx, cid).await?;
    if !cx.can_work(&t).await? {
        return Err(no_perm());
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Dự án khóa sửa kết quả sau khi hoàn thành"));
    }
    cx.run("DELETE FROM task_checklist WHERE id = ?", json!([cid])).await?;
    cx.done(json!({ "ok": true })).await
}

// ── BÁO CÁO THỐNG KÊ ────────────────────────────────────────────────────────
/// Thống kê việc (cấp cao nhất) có hạn trong kỳ của một người — khớp `statsForUser`.
async fn stats_for(cx: &mut Cx, user: i64, from: &str, to: &str) -> R<Value> {
    let rows = cx.all(
        "SELECT status, due_date, submitted_at, completed_at, quality, quality_score FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? \
         AND status <> 'cancelled' AND parent_id IS NULL AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?",
        json!([user, from, to])).await?;
    let (mut done, mut on_time, mut ok, mut rated, mut early, mut overdue) = (0i64, 0i64, 0i64, 0i64, 0i64, 0i64);
    let (mut diem_tong, mut diem_dem) = (0.0f64, 0i64);
    for t in &rows {
        let done_at = os(t, "submitted_at").or_else(|| os(t, "completed_at"));
        let due = st(t, "due_date");
        if st(t, "status") == "done" {
            done += 1;
            if let Some(d) = done_at {
                on_time += i64::from(d <= due);
                early += i64::from(d.get(..10) < due.get(..10));
            }
            if let Some(q) = os(t, "quality") {
                rated += 1;
                ok += i64::from(q == "dat");
                if let Some(sc) = t.get("quality_score").and_then(Value::as_f64) {
                    diem_tong += sc;
                    diem_dem += 1;
                }
            }
        } else if due < cx.now.as_str() {
            overdue += 1;
        }
    }
    let total = rows.len() as i64;
    let pct = |a: i64, b: i64| (b > 0).then(|| (a as f64 / b as f64 * 10000.0).round() / 100.0);
    // Điểm trung bình chỉ tính trên những việc THỰC SỰ có điểm — tránh kéo tụt vì việc chấm kiểu cũ.
    let diem_tb = (diem_dem > 0).then(|| (diem_tong / diem_dem as f64 * 100.0).round() / 100.0);
    Ok(json!({ "total": total, "completed": done, "onTime": on_time, "early": early, "overdueOpen": overdue, "qualityOk": ok, "qualityRated": rated,
        "qualityScored": diem_dem, "qualityAvg": diem_tb,
        "completionRate": pct(done, total), "onTimeRate": pct(on_time, total), "qualityRate": pct(ok, if rated > 0 { rated } else { done }), "earlyRate": pct(early, total) }))
}

async fn report(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let today = cx.today();
    let from = qs(&q, "from").map(str::to_string).unwrap_or_else(|| format!("{}-01", &today[..7]));
    let to = qs(&q, "to").map(str::to_string).unwrap_or_else(|| dates::month_end(&today));
    let can_all = cx.user.can(PERM_REPORT) || cx.user.can(PERM_VIEW_ALL);
    let mut depts = (!can_all).then(|| cx.user.managed_dept_ids.clone());
    if let Some(d) = qi(&q, "department_id") {
        if !can_all && !cx.user.managed_dept_ids.contains(&d) {
            return Err(forbidden("Bạn không có quyền xem báo cáo phòng này"));
        }
        depts = Some(vec![d]);
    }
    let (cond, args) = match &depts {
        None => (String::new(), vec![]),
        Some(d) if d.is_empty() => ("AND u.id = ?".to_string(), vec![json!(cx.user.id)]),
        Some(d) => (format!("AND u.department_id IN ({})", marks(d.len())), d.iter().map(|x| json!(x)).collect()),
    };
    let sql = format!(
        "SELECT u.id, u.full_name, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id \
         WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' {cond} ORDER BY d.sort_order, u.sort_order, u.full_name"
    );
    let mut rows = cx.all(&sql, Value::Array(args)).await?;
    for r in &mut rows {
        let stats = stats_for(&mut cx, int(r, "id"), &from, &to).await?;
        if let (Some(a), Some(b)) = (r.as_object_mut(), stats.as_object()) {
            a.extend(b.clone());
        }
    }
    if let Some(fmt @ ("csv" | "xlsx")) = qs(&q, "format") {
        let cols = [
            ("Họ và tên", "full_name"), ("Phòng", "department_name"), ("Tổng số việc (hạn trong kỳ)", "total"), ("Hoàn thành", "completed"),
            ("Đúng hạn", "onTime"), ("Vượt tiến độ", "early"), ("Quá hạn chưa xong", "overdueOpen"), ("Chất lượng đạt", "qualityOk"),
            ("Tỷ lệ hoàn thành (%)", "completionRate"), ("Tỷ lệ đúng hạn (%)", "onTimeRate"), ("Tỷ lệ chất lượng (%)", "qualityRate"),
        ];
        let mut table = vec![cols.iter().map(|c| json!(c.0)).collect::<Vec<_>>()];
        table.extend(rows.iter().map(|r| cols.iter().map(|c| r[c.1].clone()).collect()));
        return Ok(xlsx::table(&format!("thong-ke-cong-viec-{from}-{to}"), table, fmt == "xlsx"));
    }
    Ok(Json(json!({ "from": from, "to": to, "rows": rows })).into_response())
}
