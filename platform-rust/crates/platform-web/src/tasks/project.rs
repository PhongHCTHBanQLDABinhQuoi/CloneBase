//! Dự án: danh sách/tạo/sửa, nhóm việc, mốc, tùy chọn, trường tùy chỉnh, tổng quan, hoạt động, tài liệu,
//! báo cáo tiến độ, mẫu và nhân bản (port phần dự án của `index.js` + `ext-project.js`).

use super::core::{body, qi, qs, Body, Q};
use super::cx::{bad, flag, forbidden, ids_of, int, not_found, oi, os, st, truthy, Cx, R};
use super::input::{f, validate, F, K};
use super::service::{field_type_text, is_active_work, status_text, str_list, CHOICE_TYPES, FIELD_TYPES};
use super::{dates, xlsx, PERM_PROJECT_CREATE};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/tasks/projects", get(list).post(create))
        .route("/api/tasks/projects/{id}", get(detail).put(update).delete(delete_project))
        .route("/api/tasks/projects/{id}/status", post(set_status))
        .route("/api/tasks/projects/{id}/sections", post(add_section))
        .route("/api/tasks/projects/{id}/milestones", post(add_milestone))
        .route("/api/tasks/milestones", get(list_milestones))
        .route("/api/tasks/projects/{id}/settings", put(set_settings))
        .route("/api/tasks/projects/{id}/fields", get(list_fields).post(add_field))
        .route("/api/tasks/projects/{id}/fields/order", post(order_fields))
        .route("/api/tasks/fields/{fid}", put(update_field).delete(delete_field))
        .route("/api/tasks/projects/{id}/overview", get(overview))
        .route("/api/tasks/projects/{id}/activity", get(activity))
        .route("/api/tasks/projects/{id}/docs", get(docs).post(add_docs))
        .route("/api/tasks/projects/{id}/docs/{file}", put(move_doc))
        .route("/api/tasks/projects/{id}/folders", post(add_folder))
        .route("/api/tasks/folders/{fid}", put(update_folder).delete(delete_folder))
        .route("/api/tasks/projects/{id}/progress", get(progress))
        .route("/api/tasks/projects/{id}/clone", post(clone_project))
        .route("/api/tasks/projects/{id}/save-template", post(save_template))
        .route("/api/tasks/templates", get(list_templates))
        .route("/api/tasks/templates/{tid}", get(template_detail).put(update_template).delete(delete_template))
        .route("/api/tasks/templates/{tid}/instantiate", post(instantiate_template))
}

fn ok() -> Value {
    json!({ "ok": true })
}

/// Dự án xem được (không thì 404), tùy chọn đòi quyền quản lý.
async fn load(cx: &mut Cx, id: i64, manage: bool) -> R<Value> {
    let p = cx.project(id).await?;
    if p.is_null() || !cx.can_view_project(&p).await? {
        return Err(not_found("Không tìm thấy dự án hoặc bạn không có quyền"));
    }
    if manage && !cx.can_manage_project(&p).await? {
        return Err(forbidden("Chỉ quản lý dự án được thực hiện thao tác này"));
    }
    Ok(p)
}
/// Dự án mà người thao tác quản lý (mọi trường hợp khác 403).
async fn managed(cx: &mut Cx, id: i64, msg: &str) -> R<Value> {
    let p = cx.project(id).await?;
    if !cx.can_manage_project(&p).await? {
        return Err(forbidden(msg));
    }
    Ok(p)
}

// ── DỰ ÁN ───────────────────────────────────────────────────────────────────
const PROJECT_SCHEMA: &[F] = &[
    f("name", K::Str, "Tên dự án").req().max(200),
    f("code", K::Str, "Mã dự án").max(40),
    f("description", K::Str, "Mô tả").max(5000),
    f("department_id", K::Int, "Phòng"),
    f("owner_id", K::Int, "Chủ trì"),
    f("visibility", K::Enum(&["members", "department", "public"]), "Phạm vi"),
    f("color", K::Str, "Màu").max(20),
    f("start_date", K::Date, "Ngày bắt đầu"),
    f("end_date", K::Date, "Ngày kết thúc"),
];

async fn list(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let mut args = vec![json!(cx.now)];
    let filter = match qs(&q, "status") {
        Some(v) => {
            args.push(json!(v));
            "AND p.status = ?"
        }
        None => "",
    };
    let sql = format!(
        "SELECT p.*, d.name AS department_name, u.full_name AS owner_name, \
          (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.parent_id IS NULL) AS task_count, \
          (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status = 'done') AS done_count, \
          (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.status IN ('todo','doing') AND t.due_date < ?) AS overdue_count, \
          (SELECT COUNT(*) FROM task_project_members m WHERE m.project_id = p.id) AS member_count \
         FROM task_projects p LEFT JOIN departments d ON d.id = p.department_id LEFT JOIN users u ON u.id = p.owner_id \
         WHERE p.deleted_at IS NULL {filter} ORDER BY p.status, p.id DESC"
    );
    let mut out = vec![];
    for mut p in cx.all(&sql, Value::Array(args)).await? {
        if !cx.can_view_project(&p).await? {
            continue;
        }
        p["my_role"] = json!(cx.project_role(int(&p, "id"), cx.user.id).await?);
        p["can_manage"] = json!(cx.can_manage_project(&p).await?);
        out.push(p);
    }
    Ok(Json(out).into_response())
}

async fn set_members(cx: &mut Cx, pid: i64, members: &[i64], managers: &[i64]) -> R<()> {
    cx.run("DELETE FROM task_project_members WHERE project_id = ?", json!([pid])).await?;
    let all: std::collections::BTreeSet<i64> = members.iter().chain(managers).copied().filter(|x| *x > 0).collect();
    for uid in all {
        let role = if managers.contains(&uid) { "manager" } else { "member" };
        cx.run("INSERT INTO task_project_members (project_id, user_id, role) VALUES (?, ?, ?)", json!([pid, uid, role])).await?;
    }
    Ok(())
}

async fn create(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_PROJECT_CREATE)?;
    let mut data = validate(&raw, PROJECT_SCHEMA, false)?;
    let (me, now) = (cx.user.id, cx.now.clone());
    let owner = data.get("owner_id").and_then(Value::as_i64).filter(|x| *x > 0).unwrap_or(me);
    let visibility = data.get("visibility").and_then(Value::as_str).unwrap_or("members").to_string();
    let name = data.get("name").and_then(Value::as_str).unwrap_or("").to_string();
    for (k, v) in [("owner_id", json!(owner)), ("visibility", json!(visibility)), ("status", json!("active")), ("created_by", json!(me)), ("created_at", json!(now)), ("updated_at", json!(now))] {
        data.insert(k.into(), v);
    }
    let pid = cx.insert("task_projects", Value::Object(data)).await?;
    let members = ids_of(&raw["members"]);
    let mut managers = ids_of(&raw["managers"]);
    managers.push(owner);
    set_members(&mut cx, pid, &members, &managers).await?;
    let sections = if raw["sections"].is_array() {
        str_list(&raw["sections"])
    } else {
        vec!["Cần làm".into(), "Đang làm".into(), "Hoàn thành".into()]
    };
    for (i, name) in sections.iter().take(50).enumerate() {
        cx.run("INSERT INTO task_sections (project_id, name, sort_order) VALUES (?, ?, ?)", json!([pid, name, i])).await?;
    }
    cx.proj_hist(pid, "create", &format!("tạo dự án {name}")).await?;
    cx.audit("task_project.create", "task_project", Some(pid), &format!("Tạo dự án {name}"), None).await?;
    cx.notify(&members, "project", &format!("Bạn được thêm vào dự án: {name}"), None, &format!("/tasks/projects/{pid}"), None).await?;
    cx.emit("task.project.created", json!({ "id": pid, "actor_id": me }));
    cx.done(json!({ "id": pid })).await
}

async fn detail(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let mut p = load(&mut cx, id, false).await?;
    p["members"] = json!(cx.all(
        "SELECT m.user_id, m.role, u.full_name FROM task_project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ? ORDER BY m.role, u.full_name",
        json!([id])).await?);
    p["sections"] = json!(cx.all("SELECT * FROM task_sections WHERE project_id = ? ORDER BY sort_order, id", json!([id])).await?);
    let manage = cx.can_manage_project(&p).await?;
    p["can_manage"] = json!(manage);
    p["department_name"] = cx.value("SELECT name FROM departments WHERE id = ?", json!([p["department_id"]])).await?;
    p["milestones"] = json!(cx.all("SELECT * FROM task_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY date, id", json!([id])).await?);
    p["fields"] = json!(cx.fields_of(id).await?);
    let member = manage || cx.project_role(id, cx.user.id).await?.is_some();
    p["is_member"] = json!(member);
    p["can_upload"] = json!(st(&p, "status") == "active" && member);
    Ok(Json(p).into_response())
}

async fn update(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = managed(&mut cx, id, "Chỉ quản lý dự án mới được sửa").await?;
    let mut data = validate(&raw, PROJECT_SCHEMA, true)?;
    if data.get("name").is_some_and(|n| n.as_str().is_none_or(str::is_empty)) {
        return Err(bad("Tên dự án là bắt buộc"));
    }
    if data.get("visibility").is_some_and(Value::is_null) {
        data.remove("visibility");
    }
    let owner = data.get("owner_id").and_then(Value::as_i64).filter(|x| *x > 0).or_else(|| oi(&p, "owner_id"));
    data.insert("updated_at".into(), json!(cx.now));
    cx.update("task_projects", id, Value::Object(data)).await?;
    let change_members = !raw["members"].is_null() || !raw["managers"].is_null();
    if change_members {
        let mut managers = ids_of(&raw["managers"]);
        managers.extend(owner);
        set_members(&mut cx, id, &ids_of(&raw["members"]), &managers).await?;
    }
    let extra = if change_members { ", thành viên" } else { "" };
    cx.proj_hist(id, "update", &format!("cập nhật thông tin dự án{extra}")).await?;
    cx.audit("task_project.update", "task_project", Some(id), &format!("Cập nhật dự án {}", st(&p, "name")), None).await?;
    cx.emit("task.project.updated", json!({ "id": id, "actor_id": cx.user.id }));
    cx.done(ok()).await
}

async fn set_status(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = managed(&mut cx, id, "Chỉ quản lý dự án được đổi trạng thái").await?;
    let status = if st(&raw, "status") == "closed" { "closed" } else { "active" };
    let now = cx.now.clone();
    cx.update("task_projects", id, json!({ "status": status, "updated_at": now })).await?;
    let closed = status == "closed";
    cx.proj_hist(id, status, if closed { "đóng dự án" } else { "mở lại dự án" }).await?;
    let summary = format!("{} dự án {}", if closed { "Đóng" } else { "Mở lại" }, st(&p, "name"));
    cx.audit(&format!("task_project.{status}"), "task_project", Some(id), &summary, None).await?;
    cx.emit("task.project.updated", json!({ "id": id, "status": status, "actor_id": cx.user.id }));
    cx.done(json!({ "ok": true, "status": status })).await
}

async fn delete_project(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = managed(&mut cx, id, "Chỉ quản lý dự án được xóa").await?;
    if cx.count("SELECT COUNT(*) FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')", json!([id])).await? > 0 {
        return Err(bad("Dự án còn công việc đang thực hiện. Hãy đóng dự án thay vì xóa."));
    }
    let now = cx.now.clone();
    cx.update("task_projects", id, json!({ "deleted_at": now })).await?;
    cx.audit("task_project.delete", "task_project", Some(id), &format!("Xóa dự án {}", st(&p, "name")), None).await?;
    cx.emit("task.project.deleted", json!({ "id": id, "actor_id": cx.user.id }));
    cx.done(ok()).await
}

// ── NHÓM VIỆC ───────────────────────────────────────────────────────────────
async fn add_section(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = managed(&mut cx, id, "Chỉ quản lý dự án được thêm nhóm việc").await?;
    let data = validate(&raw, &[f("name", K::Str, "Tên nhóm việc").req().max(120)], false)?;
    let name = data["name"].as_str().unwrap_or("").to_string();
    let max = cx.count("SELECT COALESCE(MAX(sort_order), 0) FROM task_sections WHERE project_id = ?", json!([id])).await?;
    let (sid, _) = cx.run("INSERT INTO task_sections (project_id, name, sort_order) VALUES (?, ?, ?)", json!([id, name, max + 1])).await?;
    cx.proj_hist(id, "section", &format!("thêm nhóm việc \"{name}\"")).await?;
    cx.audit("task_section.create", "task_project", Some(id), &format!("Thêm nhóm việc \"{name}\" cho dự án {}", st(&p, "name")), None).await?;
    cx.done(json!({ "id": sid })).await
}
async fn load_section(cx: &mut Cx, sid: i64) -> R<Value> {
    let x = cx.one("SELECT * FROM task_sections WHERE id = ?", json!([sid])).await?;
    if x.is_null() {
        return Err(forbidden("Bạn không có quyền thực hiện thao tác này"));
    }
    managed(cx, int(&x, "project_id"), "Bạn không có quyền thực hiện thao tác này").await?;
    Ok(x)
}
pub async fn update_section(State(s): State<AppState>, AuthUser(u): AuthUser, Path(sid): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("name", K::Str, "Tên nhóm việc").max(120), f("sort_order", K::Int, "Thứ tự")];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let x = load_section(&mut cx, sid).await?;
    let mut data = validate(&raw, SCHEMA, true)?;
    if data.get("name").is_some_and(|n| n.as_str().is_none_or(str::is_empty)) {
        return Err(bad("Tên nhóm việc là bắt buộc"));
    }
    data.retain(|_, v| !v.is_null());
    let pid = int(&x, "project_id");
    let audit = Value::Object(data.clone());
    cx.update("task_sections", sid, Value::Object(data)).await?;
    if let Some(n) = os(&audit, "name").filter(|n| *n != st(&x, "name")) {
        cx.proj_hist(pid, "section", &format!("đổi tên nhóm việc \"{}\" thành \"{n}\"", st(&x, "name"))).await?;
    }
    cx.audit("task_section.update", "task_project", Some(pid), &format!("Sửa nhóm việc \"{}\"", st(&x, "name")), Some(audit)).await?;
    cx.done(ok()).await
}
pub async fn delete_section(State(s): State<AppState>, AuthUser(u): AuthUser, Path(sid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let x = load_section(&mut cx, sid).await?;
    let pid = int(&x, "project_id");
    cx.run("UPDATE tasks SET section_id = NULL WHERE section_id = ?", json!([sid])).await?;
    cx.run("DELETE FROM task_sections WHERE id = ?", json!([sid])).await?;
    cx.proj_hist(pid, "section", &format!("xóa nhóm việc \"{}\"", st(&x, "name"))).await?;
    cx.audit("task_section.delete", "task_project", Some(pid), &format!("Xóa nhóm việc \"{}\"", st(&x, "name")), None).await?;
    cx.done(ok()).await
}

// ── MỐC DỰ ÁN ───────────────────────────────────────────────────────────────
const MS_SCHEMA: &[F] = &[
    f("name", K::Str, "Tên mốc").req().max(200),
    f("date", K::Date, "Ngày").req(),
    f("status", K::Enum(&["pending", "done", "cancelled"]), "Trạng thái"),
    f("description", K::Str, "Mô tả").max(2000),
];
pub fn milestone_text(s: &str) -> &'static str {
    match s {
        "done" => "Đã đạt",
        "cancelled" => "Đã hủy",
        _ => "Chưa đạt",
    }
}
async fn list_milestones(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let mut w = vec!["m.deleted_at IS NULL", "p.deleted_at IS NULL"];
    let mut args = vec![];
    if let Some(p) = qi(&q, "project_id") {
        w.push("m.project_id = ?");
        args.push(json!(p));
    }
    for (k, cond) in [("from", "m.date >= ?"), ("to", "m.date <= ?")] {
        if let Some(v) = qs(&q, k) {
            w.push(cond);
            args.push(json!(v.chars().take(10).collect::<String>()));
        }
    }
    let sql = format!("SELECT m.*, p.name AS project_name FROM task_milestones m JOIN task_projects p ON p.id = m.project_id WHERE {} ORDER BY m.date, m.id", w.join(" AND "));
    let rows = cx.all(&sql, Value::Array(args)).await?;
    let mut access: HashMap<i64, (bool, bool)> = HashMap::new();
    let today = cx.today();
    let mut out = vec![];
    for mut m in rows {
        let pid = int(&m, "project_id");
        let (view, manage) = match access.get(&pid) {
            Some(a) => *a,
            None => {
                let p = cx.project(pid).await?;
                let a = (cx.can_view_project(&p).await?, cx.can_manage_project(&p).await?);
                access.insert(pid, a);
                a
            }
        };
        if view {
            m["can_manage"] = json!(manage);
            m["overdue"] = json!(st(&m, "status") == "pending" && st(&m, "date") < today.as_str());
            out.push(m);
        }
    }
    Ok(Json(out).into_response())
}
async fn add_milestone(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = cx.project(id).await?;
    if p.is_null() {
        return Err(not_found("Không tìm thấy dự án"));
    }
    if !cx.can_manage_project(&p).await? {
        return Err(forbidden("Chỉ quản lý dự án được thêm mốc"));
    }
    let mut data = validate(&raw, MS_SCHEMA, false)?;
    let (me, now) = (cx.user.id, cx.now.clone());
    let name = data["name"].as_str().unwrap_or("").to_string();
    let date = data["date"].as_str().unwrap_or("").to_string();
    if data.get("status").is_none_or(Value::is_null) {
        data.insert("status".into(), json!("pending"));
    }
    for (k, v) in [("project_id", json!(id)), ("created_by", json!(me)), ("created_at", json!(now)), ("updated_at", json!(now))] {
        data.insert(k.into(), v);
    }
    let mid = cx.insert("task_milestones", Value::Object(data)).await?;
    cx.proj_hist(id, "milestone", &format!("thêm mốc \"{name}\" ({})", dates::vn(&date))).await?;
    cx.audit("task_milestone.create", "task_project", Some(id), &format!("Thêm mốc \"{name}\" ({date}) cho dự án {}", st(&p, "name")), None).await?;
    cx.done(json!({ "id": mid })).await
}
async fn load_milestone(cx: &mut Cx, mid: i64) -> R<(Value, Value)> {
    let m = cx.one("SELECT * FROM task_milestones WHERE id = ? AND deleted_at IS NULL", json!([mid])).await?;
    if m.is_null() {
        return Err(not_found("Không tìm thấy mốc dự án"));
    }
    let p = managed(cx, int(&m, "project_id"), "Chỉ quản lý dự án được sửa mốc").await?;
    Ok((m, p))
}
pub async fn update_milestone(State(s): State<AppState>, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let (m, p) = load_milestone(&mut cx, mid).await?;
    let mut data = validate(&raw, MS_SCHEMA, true)?;
    if data.get("name").is_some_and(|n| n.as_str().is_none_or(str::is_empty)) || data.get("date").is_some_and(Value::is_null) {
        return Err(bad("Tên và ngày của mốc là bắt buộc"));
    }
    if data.get("status").is_some_and(Value::is_null) {
        data.remove("status");
    }
    let audit = Value::Object(data.clone());
    data.insert("updated_at".into(), json!(cx.now));
    cx.update("task_milestones", mid, Value::Object(data)).await?;
    let pid = int(&p, "id");
    let changed = os(&audit, "status").filter(|s| *s != st(&m, "status")).map(|s| format!(" ({})", milestone_text(s))).unwrap_or_default();
    cx.proj_hist(pid, "milestone", &format!("cập nhật mốc \"{}\"{changed}", st(&m, "name"))).await?;
    cx.audit("task_milestone.update", "task_project", Some(pid), &format!("Sửa mốc \"{}\" của dự án {}", st(&m, "name"), st(&p, "name")), Some(audit)).await?;
    cx.done(ok()).await
}
pub async fn delete_milestone(State(s): State<AppState>, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let (m, p) = load_milestone(&mut cx, mid).await?;
    let pid = int(&p, "id");
    let now = cx.now.clone();
    cx.update("task_milestones", mid, json!({ "deleted_at": now })).await?;
    cx.proj_hist(pid, "milestone", &format!("xóa mốc \"{}\"", st(&m, "name"))).await?;
    cx.audit("task_milestone.delete", "task_project", Some(pid), &format!("Xóa mốc \"{}\" của dự án {}", st(&m, "name"), st(&p, "name")), None).await?;
    cx.done(ok()).await
}

// ── TÙY CHỌN, TRƯỜNG TÙY CHỈNH ──────────────────────────────────────────────
async fn set_settings(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[
        f("dep_mode", K::Enum(&["warn", "block"]), "Xử lý phụ thuộc"),
        f("dep_auto_shift", K::Bool, "Tự dời ngày"),
        f("lock_result", K::Bool, "Khóa kết quả"),
        f("require_due", K::Bool, "Bắt buộc hạn"),
        f("require_description", K::Bool, "Bắt buộc mô tả"),
        f("weight_mode", K::Enum(&["equal", "hours"]), "Tỷ trọng"),
    ];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = load(&mut cx, id, true).await?;
    let data = validate(&raw, SCHEMA, true)?;
    let mut upd = json!({ "updated_at": cx.now });
    let mut changed = vec![];
    for (k, v) in &data {
        if v.is_null() || *v == p[k.as_str()] {
            continue;
        }
        upd[k.as_str()] = v.clone();
        changed.push(match k.as_str() {
            "dep_mode" => "xử lý khi sai thứ tự phụ thuộc",
            "dep_auto_shift" => "tự dời ngày việc sau",
            "lock_result" => "khóa sửa kết quả sau khi hoàn thành",
            "require_due" => "bắt buộc nhập hạn",
            "require_description" => "bắt buộc nhập mô tả",
            _ => "cách tính tỷ trọng tiến độ",
        });
    }
    cx.update("task_projects", id, upd).await?;
    if !changed.is_empty() {
        cx.proj_hist(id, "settings", &format!("cập nhật tùy chọn: {}", changed.join(", "))).await?;
    }
    cx.audit("task_project.settings", "task_project", Some(id), &format!("Cập nhật tùy chọn dự án {}", st(&p, "name")), Some(Value::Object(data))).await?;
    cx.done(ok()).await
}
async fn list_fields(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    load(&mut cx, id, false).await?;
    Ok(Json(cx.fields_of(id).await?).into_response())
}
const FIELD_SCHEMA: &[F] = &[
    f("name", K::Str, "Tên trường").req().max(120),
    f("type", K::Enum(FIELD_TYPES), "Kiểu trường").req(),
    f("options", K::Arr, "Các lựa chọn"),
    f("required", K::Bool, "Bắt buộc"),
    f("show_in_list", K::Bool, "Hiện ở danh sách"),
    f("cond_field_id", K::Int, "Trường điều kiện"),
    f("cond_values", K::Arr, "Giá trị điều kiện"),
    f("help", K::Str, "Gợi ý").max(300),
];
/// Kiểm cấu hình trường; trả cột cần ghi. `existing` = trường đang sửa.
async fn check_field(cx: &mut Cx, pid: i64, data: &Value, existing: Option<&Value>) -> R<Map<String, Value>> {
    let kind = os(data, "type").or_else(|| existing.and_then(|e| os(e, "type"))).unwrap_or("").to_string();
    let heading = kind == "heading";
    let mut out = Map::new();
    for k in ["name", "type"] {
        if let Some(v) = data.get(k).filter(|v| !v.is_null()) {
            out.insert(k.into(), v.clone());
        }
    }
    if matches!(kind.as_str(), "select" | "multiselect") {
        let source = data.get("options").or_else(|| existing.map(|e| &e["options"])).cloned().unwrap_or(Value::Null);
        let mut options: Vec<String> = vec![];
        for o in str_list(&source) {
            let o = o.trim().to_string();
            if !o.is_empty() && !options.contains(&o) {
                options.push(o);
            }
        }
        if options.is_empty() {
            return Err(bad("Trường kiểu chọn cần ít nhất một lựa chọn"));
        }
        if options.len() > 100 {
            return Err(bad("Tối đa 100 lựa chọn"));
        }
        if options.iter().any(|o| o.chars().count() > 100) {
            return Err(bad("Mỗi lựa chọn tối đa 100 ký tự"));
        }
        out.insert("options".into(), json!(json!(options).to_string()));
    } else if data.get("options").is_some() || data.get("type").is_some() {
        out.insert("options".into(), Value::Null);
    }
    for k in ["required", "show_in_list"] {
        if let Some(v) = data.get(k).filter(|v| !v.is_null()) {
            out.insert(k.into(), if heading { json!(0) } else { v.clone() });
        }
    }
    if let Some(v) = data.get("help") {
        out.insert("help".into(), json!(v.as_str().filter(|x| !x.is_empty())));
    }
    if data.get("cond_field_id").is_some() {
        let Some(cond) = oi(data, "cond_field_id").filter(|x| *x > 0) else {
            out.insert("cond_field_id".into(), Value::Null);
            out.insert("cond_values".into(), Value::Null);
            return Ok(out);
        };
        let parent = cx.field(cond).await?;
        if parent.is_null() || int(&parent, "project_id") != pid {
            return Err(bad("Trường điều kiện không thuộc dự án"));
        }
        if !CHOICE_TYPES.contains(&st(&parent, "type")) {
            return Err(bad("Trường điều kiện phải là kiểu Chọn một, Chọn nhiều hoặc Ô đánh dấu"));
        }
        if let Some(e) = existing {
            let me = int(e, "id");
            if cond == me {
                return Err(bad("Trường không thể phụ thuộc vào chính nó"));
            }
            let mut cur = oi(&parent, "cond_field_id");
            for _ in 0..50 {
                let Some(c) = cur.filter(|x| *x > 0) else { break };
                if c == me {
                    return Err(bad("Điều kiện hiển thị tạo thành vòng lặp"));
                }
                cur = cx.value("SELECT cond_field_id FROM task_fields WHERE id = ?", json!([c])).await?.as_i64();
            }
        }
        let allowed = if st(&parent, "type") == "checkbox" { vec!["1".to_string(), "0".to_string()] } else { str_list(&parent["options"]) };
        let mut vals: Vec<String> = vec![];
        for v in str_list(&data["cond_values"]) {
            if !vals.contains(&v) {
                vals.push(v);
            }
        }
        if vals.is_empty() {
            return Err(bad("Chọn ít nhất một giá trị điều kiện"));
        }
        if vals.iter().any(|v| !allowed.contains(v)) {
            return Err(bad("Giá trị điều kiện không có trong danh sách lựa chọn của trường điều kiện"));
        }
        out.insert("cond_field_id".into(), json!(cond));
        out.insert("cond_values".into(), json!(json!(vals).to_string()));
    }
    Ok(out)
}
async fn add_field(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = load(&mut cx, id, true).await?;
    let data = Value::Object(validate(&raw, FIELD_SCHEMA, false)?);
    if cx.count("SELECT COUNT(*) FROM task_fields WHERE project_id = ? AND deleted_at IS NULL", json!([id])).await? >= 60 {
        return Err(bad("Mỗi dự án tối đa 60 trường tùy chỉnh"));
    }
    let mut row = check_field(&mut cx, id, &data, None).await?;
    let max = cx.count("SELECT COALESCE(MAX(sort_order), 0) FROM task_fields WHERE project_id = ?", json!([id])).await?;
    let (me, now) = (cx.user.id, cx.now.clone());
    for k in ["required", "show_in_list"] {
        row.entry(k).or_insert(json!(0));
    }
    for (k, v) in [("project_id", json!(id)), ("sort_order", json!(max + 1)), ("created_by", json!(me)), ("created_at", json!(now)), ("updated_at", json!(now))] {
        row.insert(k.into(), v);
    }
    let fid = cx.insert("task_fields", Value::Object(row)).await?;
    let name = st(&data, "name");
    cx.proj_hist(id, "field", &format!("thêm trường \"{name}\" ({})", field_type_text(st(&data, "type")))).await?;
    cx.audit("task_field.create", "task_project", Some(id), &format!("Thêm trường tùy chỉnh \"{name}\" cho dự án {}", st(&p, "name")), None).await?;
    cx.done(json!({ "id": fid })).await
}
async fn load_field(cx: &mut Cx, fid: i64) -> R<Value> {
    let x = cx.field(fid).await?;
    if x.is_null() {
        return Err(not_found("Không tìm thấy trường"));
    }
    managed(cx, int(&x, "project_id"), "Chỉ quản lý dự án được cấu hình trường").await?;
    Ok(x)
}
async fn update_field(State(s): State<AppState>, AuthUser(u): AuthUser, Path(fid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let x = load_field(&mut cx, fid).await?;
    let data = Value::Object(validate(&raw, FIELD_SCHEMA, true)?);
    if data.get("name").is_some() && os(&data, "name").is_none() {
        return Err(bad("Tên trường là bắt buộc"));
    }
    if os(&data, "type").is_some_and(|t| t != st(&x, "type")) && cx.count("SELECT COUNT(*) FROM task_field_values WHERE field_id = ?", json!([fid])).await? > 0 {
        return Err(bad("Trường đã có dữ liệu, không đổi được kiểu. Hãy tạo trường mới."));
    }
    let pid = int(&x, "project_id");
    let mut row = check_field(&mut cx, pid, &data, Some(&x)).await?;
    row.insert("updated_at".into(), json!(cx.now));
    cx.update("task_fields", fid, Value::Object(row)).await?;
    cx.proj_hist(pid, "field", &format!("sửa trường \"{}\"", st(&x, "name"))).await?;
    cx.audit("task_field.update", "task_project", Some(pid), &format!("Sửa trường tùy chỉnh \"{}\"", st(&x, "name")), Some(data)).await?;
    cx.done(ok()).await
}
async fn delete_field(State(s): State<AppState>, AuthUser(u): AuthUser, Path(fid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let x = load_field(&mut cx, fid).await?;
    let pid = int(&x, "project_id");
    let now = cx.now.clone();
    cx.update("task_fields", fid, json!({ "deleted_at": now })).await?;
    cx.run("UPDATE task_fields SET cond_field_id = NULL, cond_values = NULL WHERE cond_field_id = ?", json!([fid])).await?;
    cx.proj_hist(pid, "field", &format!("xóa trường \"{}\"", st(&x, "name"))).await?;
    cx.audit("task_field.delete", "task_project", Some(pid), &format!("Xóa trường tùy chỉnh \"{}\"", st(&x, "name")), None).await?;
    cx.done(ok()).await
}
async fn order_fields(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    load(&mut cx, id, true).await?;
    let data = validate(&raw, &[f("ids", K::Ints, "Thứ tự").req()], false)?;
    for (i, fid) in ids_of(&data["ids"]).into_iter().take(200).enumerate() {
        cx.run("UPDATE task_fields SET sort_order = ? WHERE id = ? AND project_id = ?", json!([i + 1, fid, id])).await?;
    }
    cx.audit("task_field.order", "task_project", Some(id), "Sắp xếp trường tùy chỉnh", None).await?;
    cx.done(ok()).await
}

// ── TỔNG QUAN, HOẠT ĐỘNG ────────────────────────────────────────────────────
async fn overview(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    load(&mut cx, id, false).await?;
    let now = cx.now.clone();
    let today = cx.today();
    let week = cx.value("SELECT datetime('now','localtime','+7 days')", json!([])).await?.as_str().unwrap_or("").to_string();
    let all = cx.all(
        "SELECT t.id, t.title, t.status, t.progress, t.due_date, t.start_date, t.assignee_id, t.parent_id, t.estimated_hours, t.completed_at, t.submitted_at \
         FROM tasks t WHERE t.project_id = ? AND t.deleted_at IS NULL",
        json!([id])).await?;
    let is_over = |t: &Value| is_active_work(st(t, "status")) && os(t, "due_date").is_some_and(|d| d < now.as_str());
    let soon = |t: &Value| is_active_work(st(t, "status")) && os(t, "due_date").is_some_and(|d| d >= now.as_str() && d <= week.as_str());
    let pct_of = |t: &Value| if st(t, "status") == "done" { 100 } else { int(t, "progress") };
    let avg = |sum: i64, n: usize| if n > 0 { (sum as f64 / n as f64).round() as i64 } else { 0 };
    let tops: Vec<&Value> = all.iter().filter(|t| oi(t, "parent_id").is_none()).collect();
    let mut by_status = Map::new();
    for t in &tops {
        let k = st(t, "status").to_string();
        let n = by_status.get(&k).and_then(Value::as_i64).unwrap_or(0);
        by_status.insert(k, json!(n + 1));
    }
    let active: Vec<&&Value> = tops.iter().filter(|t| st(t, "status") != "cancelled").collect();
    let progress = avg(active.iter().map(|t| pct_of(t)).sum(), active.len());
    #[derive(Default)]
    struct M {
        total: usize,
        done: i64,
        open: i64,
        overdue: i64,
        review: i64,
        sum: i64,
    }
    let mut members: BTreeMap<i64, M> = BTreeMap::new();
    for t in all.iter().filter(|t| st(t, "status") != "cancelled") {
        let m = members.entry(int(t, "assignee_id")).or_default();
        m.total += 1;
        m.sum += pct_of(t);
        if st(t, "status") == "done" {
            m.done += 1;
        } else {
            m.open += 1;
        }
        m.review += i64::from(st(t, "status") == "review");
        m.overdue += i64::from(is_over(t));
    }
    let mut rows = vec![];
    for (uid, m) in members {
        rows.push(json!({ "user_id": uid, "full_name": cx.name_of(uid).await?, "total": m.total, "done": m.done, "open": m.open,
            "overdue": m.overdue, "review": m.review, "progress_sum": m.sum, "progress": avg(m.sum, m.total) }));
    }
    rows.sort_by(|a, b| int(b, "open").cmp(&int(a, "open")).then_with(|| crate::docs::unaccent(st(a, "full_name")).cmp(&crate::docs::unaccent(st(b, "full_name")))));
    let ms = cx.all("SELECT * FROM task_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY date, id", json!([id])).await?;
    let late = |m: &Value| st(m, "status") == "pending" && st(m, "date") < today.as_str();
    let upcoming: Vec<Value> = ms.iter().filter(|m| st(m, "status") == "pending").take(6).map(|m| {
        let mut x = m.clone();
        x["overdue"] = json!(late(m));
        x
    }).collect();
    let prefix = cx.prefix.clone();
    let pick = |filter: &dyn Fn(&Value) -> bool| {
        let mut v: Vec<Value> = all.iter().filter(|t| filter(t)).cloned().collect();
        v.sort_by(|a, b| st(a, "due_date").cmp(st(b, "due_date")));
        v.truncate(10);
        for t in &mut v {
            let code = format!("{prefix}-{:06}", int(t, "id"));
            let over = is_over(t);
            t["code"] = json!(code);
            t["overdue"] = json!(over);
        }
        v
    };
    let out = json!({
        "total": tops.len(), "subtasks": all.len() - tops.len(), "by_status": by_status, "progress": progress,
        "overdue": all.iter().filter(|t| is_over(t)).count(), "review": all.iter().filter(|t| st(t, "status") == "review").count(),
        "due_week": all.iter().filter(|t| soon(t)).count(),
        "done_late": all.iter().filter(|t| st(t, "status") == "done" && os(t, "due_date").is_some_and(|d| os(t, "submitted_at").or_else(|| os(t, "completed_at")).unwrap_or("") > d)).count(),
        "members": rows, "milestones_upcoming": upcoming,
        "milestones": { "total": ms.len(), "done": ms.iter().filter(|m| st(m, "status") == "done").count(), "late": ms.iter().filter(|m| late(m)).count() },
        "overdue_tasks": pick(&is_over), "due_soon": pick(&soon),
        "deps": cx.count("SELECT COUNT(*) FROM task_dependencies WHERE project_id = ?", json!([id])).await?,
        "docs": cx.count("SELECT COUNT(*) FROM files WHERE entity = 'task_project' AND entity_id = ? AND deleted_at IS NULL", json!([id])).await?,
        "comments": cx.count("SELECT COUNT(*) FROM comments WHERE entity = 'task_project' AND entity_id = ? AND deleted_at IS NULL", json!([id])).await?,
    });
    Ok(Json(out).into_response())
}

async fn activity(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    load(&mut cx, id, false).await?;
    let limit = qi(&q, "limit").filter(|x| *x > 0).unwrap_or(50).min(200) as usize;
    let before = qs(&q, "before").filter(|b| b.len() == 19 && super::input::norm_date_time(b).is_some()).unwrap_or("9999").to_string();
    let uid = qi(&q, "user_id").filter(|x| *x > 0);
    let kind = qs(&q, "kind").filter(|k| ["task", "project", "comment"].contains(k));
    let mut parts = vec![];
    let mut args = vec![];
    let sources = [
        ("task", "SELECT 'task' AS kind, h.id, h.task_id, t.title AS task_title, h.user_id, h.action, h.text, h.created_at FROM task_history h \
                  JOIN tasks t ON t.id = h.task_id WHERE t.project_id = ? AND t.deleted_at IS NULL AND h.created_at < ?", "h.user_id"),
        ("project", "SELECT 'project' AS kind, ph.id, NULL AS task_id, NULL AS task_title, ph.user_id, ph.action, ph.text, ph.created_at FROM task_project_history ph \
                     WHERE ph.project_id = ? AND ph.created_at < ?", "ph.user_id"),
        ("comment", "SELECT 'comment' AS kind, c.id, NULL AS task_id, NULL AS task_title, c.user_id, 'comment' AS action, substr(c.body, 1, 300) AS text, c.created_at FROM comments c \
                     WHERE c.entity = 'task_project' AND c.entity_id = ? AND c.deleted_at IS NULL AND c.created_at < ?", "c.user_id"),
    ];
    for (name, sql, user_col) in sources {
        if kind.is_some_and(|k| k != name) {
            continue;
        }
        args.push(json!(id));
        args.push(json!(before));
        match uid {
            Some(x) => {
                parts.push(format!("{sql} AND {user_col} = ?"));
                args.push(json!(x));
            }
            None => parts.push(sql.to_string()),
        }
    }
    let sql = format!(
        "SELECT x.*, u.full_name AS user_name FROM ({}) x LEFT JOIN users u ON u.id = x.user_id ORDER BY x.created_at DESC, x.id DESC LIMIT {}",
        parts.join(" UNION ALL "),
        limit + 1
    );
    let mut rows = cx.all(&sql, Value::Array(args)).await?;
    let more = rows.len() > limit;
    rows.truncate(limit);
    for r in &mut rows {
        let code = oi(r, "task_id").map(|t| cx.code_of(t));
        r["task_code"] = json!(code);
    }
    let next = if more { rows.last().map(|r| r["created_at"].clone()) } else { None };
    Ok(Json(json!({ "items": rows, "more": more, "next_before": next })).into_response())
}

// ── TÀI LIỆU DỰ ÁN ──────────────────────────────────────────────────────────
async fn docs(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let p = load(&mut cx, id, false).await?;
    let folders = cx.all(
        "SELECT f.*, u.full_name AS created_by_name, \
          (SELECT COUNT(*) FROM task_project_docs d JOIN files fl ON fl.id = d.file_id AND fl.deleted_at IS NULL WHERE d.folder_id = f.id) AS file_count \
         FROM task_project_folders f LEFT JOIN users u ON u.id = f.created_by WHERE f.project_id = ? AND f.deleted_at IS NULL ORDER BY f.name COLLATE NOCASE",
        json!([id])).await?;
    let mut files = cx.all(
        "SELECT fl.id, fl.original_name, fl.mime, fl.size, fl.created_at, fl.uploaded_by, u.full_name AS uploaded_by_name, d.folder_id \
         FROM files fl LEFT JOIN task_project_docs d ON d.file_id = fl.id LEFT JOIN users u ON u.id = fl.uploaded_by \
         WHERE fl.entity = 'task_project' AND fl.entity_id = ? AND fl.deleted_at IS NULL ORDER BY fl.id DESC",
        json!([id])).await?;
    // Tệp của công việc: chỉ liệt kê việc người thao tác được xem (dự án đã xem được ⇒ đạt).
    let mut task_files = cx.all(
        "SELECT fl.id, fl.original_name, fl.mime, fl.size, fl.created_at, fl.uploaded_by, u.full_name AS uploaded_by_name, t.id AS task_id, t.title AS task_title \
         FROM files fl JOIN tasks t ON t.id = fl.entity_id AND t.deleted_at IS NULL LEFT JOIN users u ON u.id = fl.uploaded_by \
         WHERE fl.entity IN ('task', 'task_cf') AND t.project_id = ? AND fl.deleted_at IS NULL ORDER BY fl.id DESC LIMIT 500",
        json!([id])).await?;
    for x in &mut task_files {
        let code = cx.code_of(int(x, "task_id"));
        x["task_code"] = json!(code);
    }
    let manage = cx.can_manage_project(&p).await?;
    let me = cx.user.id;
    for x in &mut files {
        let can = manage || oi(x, "uploaded_by") == Some(me);
        x["can_delete"] = json!(can);
    }
    let upload = st(&p, "status") == "active" && cx.is_project_member(&p).await?;
    Ok(Json(json!({ "folders": folders, "files": files, "task_files": task_files, "can_upload": upload, "can_manage": manage })).into_response())
}
async fn folder_in(cx: &mut Cx, folder: i64, project: i64) -> R<bool> {
    cx.exists("SELECT 1 FROM task_project_folders WHERE id = ? AND project_id = ? AND deleted_at IS NULL", json!([folder, project])).await
}
async fn add_folder(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("name", K::Str, "Tên thư mục").req().max(120), f("parent_id", K::Int, "Thư mục cha")];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = load(&mut cx, id, false).await?;
    if !cx.is_project_member(&p).await? || st(&p, "status") != "active" {
        return Err(forbidden("Chỉ thành viên dự án đang thực hiện được tạo thư mục"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let name = st(&data, "name").to_string();
    let parent = oi(&data, "parent_id").filter(|x| *x > 0);
    if let Some(x) = parent {
        if !folder_in(&mut cx, x, id).await? {
            return Err(bad("Thư mục cha không hợp lệ"));
        }
    }
    let same = cx.all("SELECT name FROM task_project_folders WHERE project_id = ? AND deleted_at IS NULL AND COALESCE(parent_id, 0) = ?", json!([id, parent.unwrap_or(0)])).await?;
    if same.iter().any(|x| st(x, "name").to_lowercase() == name.to_lowercase()) {
        return Err(bad("Đã có thư mục cùng tên"));
    }
    let (me, now) = (cx.user.id, cx.now.clone());
    let fid = cx.insert("task_project_folders", json!({ "project_id": id, "name": name, "parent_id": parent, "created_by": me, "created_at": now, "updated_at": now })).await?;
    cx.proj_hist(id, "folder", &format!("tạo thư mục tài liệu \"{name}\"")).await?;
    cx.audit("task_project.folder.create", "task_project", Some(id), &format!("Tạo thư mục \"{name}\""), None).await?;
    cx.done(json!({ "id": fid })).await
}
async fn load_folder(cx: &mut Cx, fid: i64) -> R<Value> {
    let x = cx.one("SELECT * FROM task_project_folders WHERE id = ? AND deleted_at IS NULL", json!([fid])).await?;
    if x.is_null() {
        return Err(not_found("Không tìm thấy thư mục"));
    }
    let p = cx.project(int(&x, "project_id")).await?;
    let mine = oi(&x, "created_by") == Some(cx.user.id);
    if p.is_null() || !(cx.can_manage_project(&p).await? || (mine && cx.can_view_project(&p).await?)) {
        return Err(forbidden("Chỉ quản lý dự án hoặc người tạo được sửa thư mục"));
    }
    Ok(x)
}
async fn update_folder(State(s): State<AppState>, AuthUser(u): AuthUser, Path(fid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let x = load_folder(&mut cx, fid).await?;
    let data = validate(&raw, &[f("name", K::Str, "Tên thư mục").req().max(120)], false)?;
    let name = data["name"].as_str().unwrap_or("").to_string();
    let now = cx.now.clone();
    let pid = int(&x, "project_id");
    cx.update("task_project_folders", fid, json!({ "name": name, "updated_at": now })).await?;
    cx.proj_hist(pid, "folder", &format!("đổi tên thư mục \"{}\" thành \"{name}\"", st(&x, "name"))).await?;
    cx.audit("task_project.folder.update", "task_project", Some(pid), &format!("Đổi tên thư mục \"{}\"", st(&x, "name")), None).await?;
    cx.done(ok()).await
}
async fn delete_folder(State(s): State<AppState>, AuthUser(u): AuthUser, Path(fid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let x = load_folder(&mut cx, fid).await?;
    let n = cx.count("SELECT COUNT(*) FROM task_project_docs d JOIN files fl ON fl.id = d.file_id AND fl.deleted_at IS NULL WHERE d.folder_id = ?", json!([fid])).await?
        + cx.count("SELECT COUNT(*) FROM task_project_folders WHERE parent_id = ? AND deleted_at IS NULL", json!([fid])).await?;
    if n > 0 {
        return Err(bad("Thư mục còn tệp hoặc thư mục con. Hãy chuyển hoặc xóa trước."));
    }
    let now = cx.now.clone();
    let pid = int(&x, "project_id");
    cx.update("task_project_folders", fid, json!({ "deleted_at": now })).await?;
    cx.proj_hist(pid, "folder", &format!("xóa thư mục \"{}\"", st(&x, "name"))).await?;
    cx.audit("task_project.folder.delete", "task_project", Some(pid), &format!("Xóa thư mục \"{}\"", st(&x, "name")), None).await?;
    cx.done(ok()).await
}
async fn place_doc(cx: &mut Cx, file: i64, project: i64, folder: Option<i64>) -> R<()> {
    let a = json!([file, project, folder, cx.user.id, cx.now]);
    cx.run("INSERT OR REPLACE INTO task_project_docs (file_id, project_id, folder_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)", a).await?;
    Ok(())
}
async fn add_docs(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("file_ids", K::Ints, "Tệp").req(), f("folder_id", K::Int, "Thư mục")];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = load(&mut cx, id, false).await?;
    if !cx.is_project_member(&p).await? || st(&p, "status") != "active" {
        return Err(forbidden("Chỉ thành viên dự án đang thực hiện được tải tài liệu"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let folder = oi(&data, "folder_id").filter(|x| *x > 0);
    if let Some(x) = folder {
        if !folder_in(&mut cx, x, id).await? {
            return Err(bad("Thư mục không hợp lệ"));
        }
    }
    let files = ids_of(&data["file_ids"]);
    let n = cx.attach_files(&files, "task_project", id).await?;
    if n == 0 {
        return Err(bad("Không có tệp hợp lệ (tệp phải do bạn vừa tải lên)"));
    }
    for file in files {
        if cx.exists("SELECT 1 FROM files WHERE id = ? AND entity = 'task_project' AND entity_id = ? AND uploaded_by = ?", json!([file, id, cx.user.id])).await? {
            place_doc(&mut cx, file, id, folder).await?;
        }
    }
    cx.proj_hist(id, "doc", &format!("tải lên {n} tài liệu")).await?;
    cx.audit("task_project.doc.upload", "task_project", Some(id), &format!("Tải lên {n} tài liệu dự án"), None).await?;
    cx.done(json!({ "ok": true, "count": n })).await
}
async fn move_doc(State(s): State<AppState>, AuthUser(u): AuthUser, Path((id, file)): Path<(i64, i64)>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let p = load(&mut cx, id, false).await?;
    let x = cx.one("SELECT * FROM files WHERE id = ? AND entity = 'task_project' AND entity_id = ? AND deleted_at IS NULL", json!([file, id])).await?;
    if x.is_null() {
        return Err(not_found("Không tìm thấy tệp"));
    }
    if !(cx.can_manage_project(&p).await? || oi(&x, "uploaded_by") == Some(cx.user.id)) {
        return Err(forbidden("Chỉ quản lý dự án hoặc người tải lên được chuyển thư mục"));
    }
    let data = Value::Object(validate(&raw, &[f("folder_id", K::Int, "Thư mục")], false)?);
    let folder = oi(&data, "folder_id").filter(|x| *x > 0);
    if let Some(fd) = folder {
        if !folder_in(&mut cx, fd, id).await? {
            return Err(bad("Thư mục không hợp lệ"));
        }
    }
    place_doc(&mut cx, file, id, folder).await?;
    cx.audit("task_project.doc.move", "task_project", Some(id), &format!("Chuyển thư mục tài liệu {}", st(&x, "original_name")), None).await?;
    cx.done(ok()).await
}

// ── BÁO CÁO TIẾN ĐỘ ─────────────────────────────────────────────────────────
struct Item {
    json: Value,
    weight: f64,
    actual: f64,
    planned: Option<f64>,
    late: Option<i64>,
    status: String,
    start: String,
    due: Option<String>,
}
fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}
/// SPI = Σ(tỷ trọng × % thực tế) / Σ(tỷ trọng × % kế hoạch), chỉ việc có hạn.
fn summarize(list: &[&Item]) -> Value {
    let w: f64 = list.iter().map(|x| x.weight).sum();
    let dated: Vec<&&Item> = list.iter().filter(|x| x.planned.is_some()).collect();
    let wd: f64 = dated.iter().map(|x| x.weight).sum();
    let ev: f64 = dated.iter().map(|x| x.weight * x.actual).sum();
    let pv: f64 = dated.iter().map(|x| x.weight * x.planned.unwrap_or(0.0)).sum();
    let actual = if w > 0.0 { list.iter().map(|x| x.weight * x.actual).sum::<f64>() / w } else { 0.0 };
    json!({
        "count": list.len(), "weight": round1(w), "actual_pct": round1(actual),
        "actual_pct_dated": (wd > 0.0).then(|| round1(ev / wd)), "planned_pct": (wd > 0.0).then(|| round1(pv / wd)),
        "spi": (pv > 0.0).then(|| (ev / pv * 100.0).round() / 100.0),
        "done": list.iter().filter(|x| x.status == "done").count(),
        "overdue": list.iter().filter(|x| x.status != "done" && x.late.unwrap_or(0) > 0).count(),
        "late_days_total": list.iter().map(|x| x.late.unwrap_or(0)).sum::<i64>(),
        "planned_start": list.iter().map(|x| x.start.as_str()).filter(|x| !x.is_empty()).min(),
        "planned_end": dated.iter().filter_map(|x| x.due.as_deref()).max(),
        "undated": list.len() - dated.len(),
    })
}
async fn progress_report(cx: &mut Cx, p: &Value, as_of: &str) -> R<Value> {
    let pid = int(p, "id");
    let tasks = cx.all(
        "SELECT t.*, u.full_name AS assignee_name, s.name AS section_name FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id \
         LEFT JOIN task_sections s ON s.id = t.section_id \
         WHERE t.project_id = ? AND t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status <> 'cancelled' \
         ORDER BY COALESCE(t.start_date, substr(t.created_at, 1, 10)), t.id",
        json!([pid])).await?;
    let cal = dates::Calendar::load(cx).await?;
    let planned_pct = |start: &str, due: &str| -> f64 {
        if as_of < start {
            return 0.0;
        }
        if as_of >= due {
            return 100.0;
        }
        let total = cal.count(start, due);
        if total <= 0 {
            let days = dates::diff(start, due) + 1;
            return if days > 0 { ((dates::diff(start, as_of) + 1) as f64 / days as f64 * 100.0).min(100.0) } else { 100.0 };
        }
        (cal.count(start, as_of) as f64 / total as f64 * 100.0).min(100.0)
    };
    let mode = if st(p, "weight_mode") == "hours" { "hours" } else { "equal" };
    let hours = |t: &Value| t["estimated_hours"].as_f64().filter(|x| *x > 0.0);
    let est: Vec<f64> = tasks.iter().filter_map(hours).collect();
    let avg = if est.is_empty() { 1.0 } else { est.iter().sum::<f64>() / est.len() as f64 };
    let use_hours = mode == "hours" && !est.is_empty();
    let mut items = vec![];
    for t in &tasks {
        let start = os(t, "start_date").or_else(|| st(t, "created_at").get(..10)).unwrap_or("").to_string();
        let due = os(t, "due_date").and_then(|d| d.get(..10)).map(str::to_string);
        let status = st(t, "status").to_string();
        let actual = if status == "done" { 100.0 } else { int(t, "progress") as f64 };
        let planned = due.as_ref().map(|d| planned_pct(&start, if d < &start { &start } else { d }));
        let done_at = (status == "done").then(|| os(t, "submitted_at").or_else(|| os(t, "completed_at")).and_then(|d| d.get(..10)).map(str::to_string)).flatten();
        let late = due.as_ref().map(|d| match &done_at {
            Some(x) => dates::diff(d, x).max(0),
            None if as_of > d.as_str() => dates::diff(d, as_of),
            None => 0,
        });
        let weight = if use_hours { hours(t).unwrap_or(avg) } else { 1.0 };
        let json = json!({
            "id": t["id"], "code": cx.code_of(int(t, "id")), "title": t["title"], "assignee_id": t["assignee_id"], "assignee_name": t["assignee_name"],
            "section_name": t["section_name"], "status": status, "start_date": start, "due_date": due, "done_at": done_at,
            "estimated_hours": t["estimated_hours"], "weight": weight, "weight_estimated": use_hours && hours(t).is_none(), "actual": actual,
            "planned": planned.map(round1), "late_days": late,
        });
        items.push(Item { json, weight, actual, planned: planned.map(round1), late, status, start, due });
    }
    let mut sum = summarize(&items.iter().collect::<Vec<_>>());
    let planned_start = os(p, "start_date").or_else(|| os(&sum, "planned_start")).map(str::to_string);
    let planned_end = match (os(p, "end_date"), os(&sum, "planned_end")) {
        (Some(e), Some(s)) if e >= s => Some(e.to_string()),
        (Some(e), None) => Some(e.to_string()),
        (_, s) => s.map(str::to_string),
    };
    let mut forecast: Option<String> = None;
    if !items.is_empty() && items.iter().all(|x| x.status == "done") {
        forecast = items.iter().filter_map(|x| x.json["done_at"].as_str()).max().map(str::to_string);
    } else if let (Some(spi), Some(a), Some(b)) = (sum["spi"].as_f64().filter(|x| *x > 0.0), &planned_start, &planned_end) {
        let duration = ((dates::diff(a, b) + 1) as f64 / spi).ceil().min(36500.0) as i64;
        let f = dates::shift(a, (duration - 1).max(0));
        forecast = Some(if f.as_str() < as_of { as_of.to_string() } else { f });
    }
    sum["planned_start"] = json!(planned_start);
    sum["planned_end"] = json!(planned_end);
    sum["deviation_days"] = json!(forecast.as_ref().zip(planned_end.as_ref()).map(|(f, e)| dates::diff(e, f)));
    sum["forecast_end"] = json!(forecast);
    let mut by_member: BTreeMap<i64, Vec<&Item>> = BTreeMap::new();
    for x in &items {
        by_member.entry(int(&x.json, "assignee_id")).or_default().push(x);
    }
    let mut members = vec![];
    for (uid, list) in by_member {
        let mut m = summarize(&list);
        m["user_id"] = json!(uid);
        m["full_name"] = match os(&list[0].json, "assignee_name") {
            Some(n) => json!(n),
            None => json!(cx.name_of(uid).await?),
        };
        members.push(m);
    }
    members.sort_by(|a, b| {
        let k = |x: &Value| x["spi"].as_f64().unwrap_or(9.0);
        k(a).total_cmp(&k(b)).then_with(|| crate::docs::unaccent(st(a, "full_name")).cmp(&crate::docs::unaccent(st(b, "full_name"))))
    });
    let spi_warn = cx.config().await?["spi_warn"].clone();
    let note = (mode == "hours" && !use_hours).then_some("Chưa có việc nào nhập thời lượng định mức nên tính tỷ trọng bằng nhau");
    Ok(json!({
        "project": { "id": pid, "name": p["name"], "start_date": p["start_date"], "end_date": p["end_date"], "weight_mode": mode },
        "as_of": as_of, "weight_mode": if use_hours { "hours" } else { "equal" }, "weight_note": note, "spi_warn": spi_warn,
        "summary": sum, "members": members, "tasks": items.into_iter().map(|x| x.json).collect::<Vec<_>>(),
    }))
}
async fn progress(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let p = load(&mut cx, id, false).await?;
    let today = cx.today();
    let as_of = qs(&q, "as_of").filter(|d| d.len() == 10 && dates::parse(d).is_some()).unwrap_or(&today).to_string();
    let rep = progress_report(&mut cx, &p, &as_of).await?;
    if qs(&q, "format") != Some("xlsx") {
        return Ok(Json(rep).into_response());
    }
    let sm = &rep["summary"];
    let warn = rep["spi_warn"].as_f64().unwrap_or(0.9);
    let spi_text = |v: &Value| match v.as_f64() {
        None => "",
        Some(x) if x >= 1.0 => "Đạt hoặc vượt kế hoạch",
        Some(x) if x >= warn => "Chậm nhẹ",
        Some(_) => "Chậm tiến độ",
    };
    let day = |v: &Value| json!(v.as_str().map(dates::vn).unwrap_or_default());
    let head = |h: &[&str]| h.iter().map(|x| json!(x)).collect::<Vec<Value>>();
    let pair = |a: &str, b: Value| vec![json!(a), b];
    let summary = vec![
        head(&["Chỉ tiêu", "Giá trị"]), pair("Dự án", p["name"].clone()), pair("Ngày xét", json!(dates::vn(&as_of))),
        pair("Cách tính tỷ trọng", json!(if rep["weight_mode"] == "hours" { "Theo thời lượng định mức (giờ)" } else { "Bằng nhau" })),
        pair("Số công việc", sm["count"].clone()), pair("Đã hoàn thành", sm["done"].clone()), pair("Quá hạn chưa xong", sm["overdue"].clone()),
        pair("% thực tế", sm["actual_pct"].clone()), pair("% kế hoạch đến ngày xét", sm["planned_pct"].clone()), pair("Chỉ số tiến độ SPI", sm["spi"].clone()),
        pair("Đánh giá", json!(spi_text(&sm["spi"]))), pair("Bắt đầu kế hoạch", day(&sm["planned_start"])), pair("Kết thúc kế hoạch", day(&sm["planned_end"])),
        pair("Ngày dự kiến hoàn thành", day(&sm["forecast_end"])), pair("Độ lệch (ngày, dương là chậm)", sm["deviation_days"].clone()),
        pair("Việc không có hạn (không tính SPI)", sm["undated"].clone()),
    ];
    let mut members = vec![head(&["Thành viên", "Số việc", "Tỷ trọng", "Hoàn thành", "Quá hạn", "% thực tế", "% kế hoạch", "SPI", "Đánh giá", "Tổng số ngày trễ"])];
    for m in rep["members"].as_array().into_iter().flatten() {
        members.push(vec![m["full_name"].clone(), m["count"].clone(), m["weight"].clone(), m["done"].clone(), m["overdue"].clone(),
            m["actual_pct"].clone(), m["planned_pct"].clone(), m["spi"].clone(), json!(spi_text(&m["spi"])), m["late_days_total"].clone()]);
    }
    let mut detail = vec![head(&["Mã", "Công việc", "Nhóm việc", "Người chủ trì", "Trạng thái", "Bắt đầu", "Hạn", "Hoàn thành", "Định mức (giờ)", "Tỷ trọng", "% thực tế", "% kế hoạch", "Số ngày trễ"])];
    for t in rep["tasks"].as_array().into_iter().flatten() {
        detail.push(vec![t["code"].clone(), t["title"].clone(), t["section_name"].clone(), t["assignee_name"].clone(), json!(status_text(st(t, "status"))),
            day(&t["start_date"]), day(&t["due_date"]), day(&t["done_at"]), t["estimated_hours"].clone(),
            json!((t["weight"].as_f64().unwrap_or(0.0) * 100.0).round() / 100.0), t["actual"].clone(), t["planned"].clone(), t["late_days"].clone()]);
    }
    Ok(xlsx::download(&format!("bao-cao-tien-do-du-an-{id}-{as_of}.xlsx"), &[
        xlsx::Sheet { name: "Tổng hợp".into(), rows: summary },
        xlsx::Sheet { name: "Theo thành viên".into(), rows: members },
        xlsx::Sheet { name: "Chi tiết công việc".into(), rows: detail },
    ]))
}

// ── MẪU VÀ NHÂN BẢN DỰ ÁN ───────────────────────────────────────────────────
/// Chụp cấu trúc dự án (ngày = số ngày lệch so với ngày gốc). Cùng định dạng JSON với bản Node.
async fn snapshot(cx: &mut Cx, p: &Value, people: bool) -> R<Value> {
    let pid = int(p, "id");
    let tasks = cx.all("SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND status <> 'cancelled' ORDER BY parent_id IS NOT NULL, id", json!([pid])).await?;
    let ms = cx.all("SELECT * FROM task_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY date", json!([pid])).await?;
    let start_of = |t: &Value| os(t, "start_date").or_else(|| st(t, "created_at").get(..10)).map(str::to_string);
    let base = os(p, "start_date")
        .map(str::to_string)
        .or_else(|| tasks.iter().filter_map(start_of).min())
        .or_else(|| ms.first().and_then(|m| os(m, "date")).map(str::to_string))
        .unwrap_or_else(|| cx.today());
    let off = |d: Option<&str>| d.map(|d| dates::diff(&base, d));
    let fields = cx.fields_of(pid).await?;
    let ids: HashSet<i64> = tasks.iter().map(|t| int(t, "id")).collect();
    let mut task_data = vec![];
    for t in tasks.iter().filter(|t| oi(t, "parent_id").is_none_or(|p| ids.contains(&p))) {
        let tid = int(t, "id");
        let mut vals = Map::new();
        for field in &fields {
            if matches!(st(field, "type"), "file" | "heading") || (!people && st(field, "type") == "user") {
                continue;
            }
            let raw = cx.value("SELECT value FROM task_field_values WHERE task_id = ? AND field_id = ?", json!([tid, int(field, "id")])).await?;
            if !raw.is_null() {
                vals.insert(int(field, "id").to_string(), raw);
            }
        }
        let (assignee, collabs, followers) = if people {
            (t["assignee_id"].clone(), cx.participants(tid, "collaborator").await?, cx.participants(tid, "follower").await?)
        } else {
            (Value::Null, vec![], vec![])
        };
        let checklist: Vec<Value> = cx.all("SELECT content FROM task_checklist WHERE task_id = ? ORDER BY sort_order, id", json!([tid])).await?.iter().map(|c| c["content"].clone()).collect();
        task_data.push(json!({
            "key": tid, "parent_key": t["parent_id"], "section_key": t["section_id"], "title": t["title"], "description": t["description"],
            "expected_output": t["expected_output"], "priority": t["priority"], "start_offset": off(start_of(t).as_deref()),
            "due_offset": off(os(t, "due_date")), "due_time": os(t, "due_date").and_then(|d| d.get(11..)),
            "assignee_id": assignee, "collaborators": collabs, "followers": followers, "require_approval": t["require_approval"],
            "estimated_hours": t["estimated_hours"], "is_urgent": t["is_urgent"], "is_important": t["is_important"],
            "labels": cx.label_ids_of(tid).await?, "checklist": checklist, "fields": vals,
        }));
    }
    let end = tasks.iter().filter_map(|t| os(t, "due_date").and_then(|d| d.get(..10))).chain(ms.iter().filter_map(|m| os(m, "date"))).chain(os(p, "end_date")).max();
    let sections: Vec<Value> = cx.all("SELECT id, name FROM task_sections WHERE project_id = ? ORDER BY sort_order, id", json!([pid])).await?
        .iter().map(|x| json!({ "key": x["id"], "name": x["name"] })).collect();
    let deps: Vec<Value> = cx.all("SELECT * FROM task_dependencies WHERE project_id = ?", json!([pid])).await?
        .iter().filter(|d| ids.contains(&int(d, "predecessor_id")) && ids.contains(&int(d, "successor_id")))
        .map(|d| json!({ "pred_key": d["predecessor_id"], "succ_key": d["successor_id"], "type": d["type"], "lag_days": d["lag_days"] })).collect();
    let members = if people { cx.all("SELECT user_id, role FROM task_project_members WHERE project_id = ?", json!([pid])).await? } else { vec![] };
    let mut project = json!({ "end_offset": off(os(p, "end_date")) });
    for k in ["description", "visibility", "color", "department_id", "dep_mode", "dep_auto_shift", "lock_result", "require_due", "require_description", "weight_mode"] {
        project[k] = p[k].clone();
    }
    Ok(json!({
        "version": 1, "project": project, "duration_days": end.map(|e| dates::diff(&base, e) + 1), "sections": sections,
        "milestones": ms.iter().map(|m| json!({ "name": m["name"], "offset": off(os(m, "date")), "description": m["description"] })).collect::<Vec<_>>(),
        "fields": fields.iter().map(|x| json!({ "key": x["id"], "name": x["name"], "type": x["type"], "options": x["options"], "required": x["required"],
            "show_in_list": x["show_in_list"], "cond_key": x["cond_field_id"], "cond_values": x["cond_values"], "help": x["help"] })).collect::<Vec<_>>(),
        "tasks": task_data, "deps": deps, "members": members,
    }))
}

const CLONE_SCHEMA: &[F] = &[
    f("name", K::Str, "Tên dự án mới").req().max(200),
    f("code", K::Str, "Mã dự án").max(40),
    f("start_date", K::Date, "Ngày bắt đầu").req(),
    f("copy_members", K::Bool, "Chép thành viên"),
    f("owner_id", K::Int, "Chủ trì"),
    f("department_id", K::Int, "Phòng"),
];

async fn active_user(cx: &mut Cx, uid: i64) -> R<bool> {
    cx.exists("SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", json!([uid])).await
}

/// Tạo dự án mới từ bản chụp. Không chép thành viên → mọi việc giao cho người tạo. Trả (id, số việc, thành viên).
async fn instantiate(cx: &mut Cx, snap: &Value, d: &Value) -> R<(i64, usize, Vec<i64>)> {
    let start = os(d, "start_date").map(str::to_string).unwrap_or_else(|| cx.today());
    let at = |o: &Value| o.as_i64().map(|n| dates::shift(&start, n.clamp(-36500, 36500)));
    let people = truthy(&d["copy_members"]);
    let meta = &snap["project"];
    let (me, now) = (cx.user.id, cx.now.clone());
    let end = at(&meta["end_offset"]).or_else(|| snap["duration_days"].as_i64().filter(|n| *n > 0).and_then(|n| at(&json!(n - 1))));
    let one_of = |v: &Value, allowed: &[&str]| v.as_str().filter(|x| allowed.contains(x)).unwrap_or(allowed[0]).to_string();
    let owner = oi(d, "owner_id").filter(|x| *x > 0);
    let pid = cx.insert("task_projects", json!({
        "name": d["name"], "code": os(d, "code"), "description": meta["description"],
        "department_id": oi(d, "department_id").filter(|x| *x > 0).or_else(|| oi(meta, "department_id")).or(cx.user.department_id),
        "owner_id": owner.unwrap_or(me), "visibility": one_of(&meta["visibility"], &["members", "department", "public"]), "status": "active",
        "color": meta["color"], "start_date": start, "end_date": end, "dep_mode": one_of(&meta["dep_mode"], &["warn", "block"]),
        "dep_auto_shift": i64::from(flag(meta, "dep_auto_shift")), "lock_result": i64::from(flag(meta, "lock_result")),
        "require_due": i64::from(flag(meta, "require_due")), "require_description": i64::from(flag(meta, "require_description")),
        "weight_mode": one_of(&meta["weight_mode"], &["equal", "hours"]), "created_by": me, "created_at": now, "updated_at": now,
    })).await?;
    let empty = vec![];
    let list = |k: &str| snap[k].as_array().unwrap_or(&empty);
    let mut members: BTreeMap<i64, &str> = BTreeMap::new();
    if people {
        for m in list("members") {
            if active_user(cx, int(m, "user_id")).await? {
                members.insert(int(m, "user_id"), if st(m, "role") == "manager" { "manager" } else { "member" });
            }
        }
    }
    members.insert(me, "manager");
    if let Some(o) = owner {
        if active_user(cx, o).await? {
            members.insert(o, "manager");
        }
    }
    for (uid, role) in &members {
        cx.run("INSERT OR REPLACE INTO task_project_members (project_id, user_id, role) VALUES (?, ?, ?)", json!([pid, uid, role])).await?;
    }
    let mut sections: HashMap<i64, i64> = HashMap::new();
    for (i, x) in list("sections").iter().enumerate() {
        let (sid, _) = cx.run("INSERT INTO task_sections (project_id, name, sort_order) VALUES (?, ?, ?)", json!([pid, x["name"], i])).await?;
        sections.insert(int(x, "key"), sid);
    }
    for m in list("milestones") {
        cx.insert("task_milestones", json!({ "project_id": pid, "name": m["name"], "date": at(&m["offset"]).unwrap_or_else(|| start.clone()),
            "status": "pending", "description": m["description"], "created_by": me, "created_at": now, "updated_at": now })).await?;
    }
    let mut fields: HashMap<i64, (i64, String)> = HashMap::new();
    for (i, x) in list("fields").iter().enumerate() {
        let kind = st(x, "type").to_string();
        let options = matches!(kind.as_str(), "select" | "multiselect").then(|| if x["options"].is_array() { x["options"].to_string() } else { "[]".into() });
        let fid = cx.insert("task_fields", json!({ "project_id": pid, "name": x["name"], "type": kind, "options": options,
            "required": i64::from(flag(x, "required")), "show_in_list": i64::from(flag(x, "show_in_list")), "help": x["help"],
            "sort_order": i + 1, "created_by": me, "created_at": now, "updated_at": now })).await?;
        fields.insert(int(x, "key"), (fid, kind));
    }
    for x in list("fields") {
        if let (Some((parent, _)), Some((own, _))) = (fields.get(&int(x, "cond_key")), fields.get(&int(x, "key"))) {
            let vals = if x["cond_values"].is_array() { x["cond_values"].to_string() } else { "[]".into() };
            cx.run("UPDATE task_fields SET cond_field_id = ?, cond_values = ? WHERE id = ?", json!([parent, vals, own])).await?;
        }
    }
    // Công việc: việc cha trước việc con.
    let keys: HashSet<i64> = list("tasks").iter().map(|t| int(t, "key")).collect();
    let mut pending: VecDeque<&Value> = list("tasks").iter().collect();
    let mut made: HashMap<i64, i64> = HashMap::new();
    let mut stalled = 0;
    while let Some(t) = pending.pop_front() {
        let parent = oi(t, "parent_key").filter(|k| keys.contains(k));
        if parent.is_some_and(|k| !made.contains_key(&k)) {
            pending.push_back(t);
            stalled += 1;
            if stalled > pending.len() {
                break;
            }
            continue;
        }
        stalled = 0;
        let mut assignee = me;
        if people && active_user(cx, int(t, "assignee_id")).await? {
            assignee = int(t, "assignee_id");
        }
        let due = at(&t["due_offset"]).map(|d| format!("{d} {}", os(t, "due_time").unwrap_or("17:00:00")));
        let mut begin = at(&t["start_offset"]).unwrap_or_else(|| start.clone());
        if let Some(d) = due.as_deref().and_then(|d| d.get(..10)) {
            if begin.as_str() > d {
                begin = d.to_string();
            }
        }
        let mut team = [vec![], vec![]];
        if people {
            for (i, k) in ["collaborators", "followers"].iter().enumerate() {
                for uid in ids_of(&t[*k]) {
                    if active_user(cx, uid).await? {
                        team[i].push(uid);
                    }
                }
            }
        }
        let checklist = str_list(&t["checklist"]);
        let data = json!({
            "project_id": pid, "parent_id": parent.and_then(|k| made.get(&k)),
            "section_id": if parent.is_some() { None } else { sections.get(&int(t, "section_key")) },
            "title": t["title"], "description": t["description"], "expected_output": t["expected_output"], "assignee_id": assignee,
            "priority": os(t, "priority").unwrap_or("normal"), "start_date": begin, "due_date": due, "collaborators": team[0], "followers": team[1],
            "require_approval": i64::from(flag(t, "require_approval")), "estimated_hours": t["estimated_hours"],
            "is_urgent": t["is_urgent"], "is_important": t["is_important"], "labels": t["labels"],
        });
        let id = cx.create_task(&data, &checklist, &[], true, false).await?;
        made.insert(int(t, "key"), id);
        for (k, raw) in t["fields"].as_object().into_iter().flatten() {
            let Some((fid, kind)) = k.parse::<i64>().ok().and_then(|k| fields.get(&k)) else { continue };
            let Some(raw) = raw.as_str() else { continue };
            if kind == "user" && !(people && active_user(cx, raw.parse().unwrap_or(0)).await?) {
                continue;
            }
            cx.put_field_value(id, *fid, raw).await?;
        }
    }
    for x in list("deps") {
        let (a, b) = (made.get(&int(x, "pred_key")), made.get(&int(x, "succ_key")));
        if let (Some(a), Some(b)) = (a, b) {
            if a != b {
                cx.run("INSERT OR IGNORE INTO task_dependencies (project_id, predecessor_id, successor_id, type, lag_days, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    json!([pid, a, b, os(x, "type").unwrap_or("FS"), int(x, "lag_days"), me, now])).await?;
            }
        }
    }
    Ok((pid, made.len(), members.into_keys().collect()))
}
async fn notify_new_project(cx: &mut Cx, pid: i64, name: &str, members: &[i64]) -> R<()> {
    cx.notify(members, "project", &format!("Bạn được thêm vào dự án: {name}"), None, &format!("/tasks/projects/{pid}"), None).await?;
    let me = cx.user.id;
    for x in cx.all("SELECT assignee_id, COUNT(*) AS n FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND assignee_id <> ? GROUP BY assignee_id", json!([pid, me])).await? {
        let head = format!("{} giao cho bạn {} công việc trong dự án {name}", cx.name, int(&x, "n"));
        cx.notify(&[int(&x, "assignee_id")], "task.assigned", &head, None, &format!("/tasks/projects/{pid}?view=list"), None).await?;
    }
    Ok(())
}
async fn finish_new_project(mut cx: Cx, snap: &Value, data: &Value, history: &str, action: &str, extra: Value) -> R {
    let (pid, tasks, members) = instantiate(&mut cx, snap, data).await?;
    let name = st(data, "name").to_string();
    cx.proj_hist(pid, "create", &format!("{history} ({tasks} công việc)")).await?;
    notify_new_project(&mut cx, pid, &name, &members).await?;
    cx.audit(action, "task_project", Some(pid), &format!("Tạo dự án {name}: {history}"), Some(extra)).await?;
    cx.emit("task.project.created", json!({ "id": pid, "actor_id": cx.user.id }));
    cx.done(json!({ "id": pid, "tasks": tasks })).await
}

async fn clone_project(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_PROJECT_CREATE)?;
    let p = load(&mut cx, id, false).await?;
    let data = Value::Object(validate(&raw, CLONE_SCHEMA, false)?);
    let snap = snapshot(&mut cx, &p, truthy(&data["copy_members"])).await?;
    let history = format!("tạo dự án bằng cách nhân bản dự án \"{}\"", st(&p, "name"));
    finish_new_project(cx, &snap, &data, &history, "task_project.clone", json!({ "from": id })).await
}

async fn list_templates(State(s): State<AppState>, AuthUser(u): AuthUser) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let mut rows = cx.all(
        "SELECT t.id, t.name, t.description, t.task_count, t.duration_days, t.source_project_id, t.created_by, t.created_at, t.updated_at, u.full_name AS created_by_name \
         FROM task_templates t LEFT JOIN users u ON u.id = t.created_by WHERE t.deleted_at IS NULL ORDER BY t.name COLLATE NOCASE",
        json!([])).await?;
    let mut out = Vec::with_capacity(rows.len());
    for mut t in rows.drain(..) {
        if !can_see_template(&mut cx, &t).await? {
            continue;
        }
        let can = oi(&t, "created_by") == Some(cx.user.id) || cx.user.is_admin;
        t["can_manage"] = json!(can);
        out.push(t);
    }
    Ok(Json(out).into_response())
}
/// Mẫu chỉ cần xét dự án nguồn khi người xem không phải người tạo và mẫu có ghi dự án nguồn.
/// `None` = quyết được ngay (true: người tạo; false: không có dự án nguồn); `Some(pid)` = phải xét quyền xem dự án `pid`.
fn template_source_to_check(created_by: Option<i64>, source_project: Option<i64>, me: i64) -> Result<bool, i64> {
    if created_by == Some(me) {
        return Ok(true);
    }
    match source_project.filter(|p| *p > 0) {
        Some(pid) => Err(pid),
        None => Ok(false),
    }
}
/// Mẫu dự án chỉ hiện với người tạo mẫu hoặc người xem được dự án nguồn (mẫu mang tên công việc, nhóm việc,
/// trường tùy chỉnh của dự án nguồn). Dự án nguồn đã xóa mềm vẫn được dùng để xét quyền.
async fn can_see_template(cx: &mut Cx, t: &Value) -> R<bool> {
    match template_source_to_check(oi(t, "created_by"), oi(t, "source_project_id"), cx.user.id) {
        Ok(v) => Ok(v),
        Err(pid) => {
            let p = cx.one("SELECT * FROM task_projects WHERE id = ?", json!([pid])).await?;
            cx.can_view_project(&p).await
        }
    }
}
async fn load_template(cx: &mut Cx, tid: i64, manage: bool) -> R<Value> {
    let t = cx.one("SELECT * FROM task_templates WHERE id = ? AND deleted_at IS NULL", json!([tid])).await?;
    // "Không tồn tại" và "không được xem" dùng chung một lời.
    if t.is_null() || !can_see_template(cx, &t).await? {
        return Err(not_found("Không tìm thấy mẫu dự án"));
    }
    if manage && oi(&t, "created_by") != Some(cx.user.id) && !cx.user.is_admin {
        return Err(forbidden("Chỉ người tạo mẫu được sửa, xóa"));
    }
    Ok(t)
}
fn template_data(t: &Value) -> Value {
    serde_json::from_str(st(t, "data")).unwrap_or(Value::Null)
}
async fn template_detail(State(s): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let t = load_template(&mut cx, tid, false).await?;
    let d = template_data(&t);
    let list = |k: &str| d[k].as_array().cloned().unwrap_or_default();
    Ok(Json(json!({
        "id": t["id"], "name": t["name"], "description": t["description"], "task_count": t["task_count"], "duration_days": t["duration_days"],
        "sections": list("sections").iter().map(|x| x["name"].clone()).collect::<Vec<_>>(), "milestones": list("milestones"),
        "fields": list("fields").iter().map(|x| json!({ "name": x["name"], "type": x["type"] })).collect::<Vec<_>>(),
        "tasks": list("tasks").iter().take(300).map(|x| json!({ "title": x["title"], "sub": oi(x, "parent_key").is_some(), "start_offset": x["start_offset"], "due_offset": x["due_offset"] })).collect::<Vec<_>>(),
        "deps": list("deps").len(),
    }))
    .into_response())
}
async fn save_template(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("name", K::Str, "Tên mẫu").req().max(200), f("description", K::Str, "Mô tả").max(2000), f("include_people", K::Bool, "Kèm người")];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_PROJECT_CREATE)?;
    let p = load(&mut cx, id, true).await?;
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let snap = snapshot(&mut cx, &p, truthy(&data["include_people"])).await?;
    let name = st(&data, "name").to_string();
    let (me, now) = (cx.user.id, cx.now.clone());
    let tid = cx.insert("task_templates", json!({ "name": name, "description": os(&data, "description"), "data": snap.to_string(), "source_project_id": id,
        "task_count": snap["tasks"].as_array().map_or(0, Vec::len), "duration_days": snap["duration_days"], "created_by": me, "created_at": now, "updated_at": now })).await?;
    cx.proj_hist(id, "template", &format!("lưu thành mẫu dự án \"{name}\"")).await?;
    cx.audit("task_template.create", "task_template", Some(tid), &format!("Lưu mẫu dự án {name} từ dự án {}", st(&p, "name")), None).await?;
    cx.done(json!({ "id": tid })).await
}
async fn update_template(State(s): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("name", K::Str, "Tên mẫu").max(200), f("description", K::Str, "Mô tả").max(2000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = load_template(&mut cx, tid, true).await?;
    let mut data = validate(&raw, SCHEMA, true)?;
    if data.get("name").is_some_and(|n| n.as_str().is_none_or(str::is_empty)) {
        return Err(bad("Tên mẫu là bắt buộc"));
    }
    data.insert("updated_at".into(), json!(cx.now));
    cx.update("task_templates", tid, Value::Object(data)).await?;
    cx.audit("task_template.update", "task_template", Some(tid), &format!("Sửa mẫu dự án {}", st(&t, "name")), None).await?;
    cx.done(ok()).await
}
async fn delete_template(State(s): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = load_template(&mut cx, tid, true).await?;
    let now = cx.now.clone();
    cx.update("task_templates", tid, json!({ "deleted_at": now })).await?;
    cx.audit("task_template.delete", "task_template", Some(tid), &format!("Xóa mẫu dự án {}", st(&t, "name")), None).await?;
    cx.done(ok()).await
}
async fn instantiate_template(State(s): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_PROJECT_CREATE)?;
    let t = load_template(&mut cx, tid, false).await?;
    let data = Value::Object(validate(&raw, CLONE_SCHEMA, false)?);
    let snap = template_data(&t);
    if !snap["tasks"].is_array() {
        return Err(bad("Mẫu dự án bị lỗi dữ liệu"));
    }
    let history = format!("tạo dự án từ mẫu \"{}\"", st(&t, "name"));
    finish_new_project(cx, &snap, &data, &history, "task_project.from_template", json!({ "template": tid })).await
}

#[cfg(test)]
mod tests {
    use super::template_source_to_check;

    #[test]
    fn mau_du_an_chi_nguoi_tao_hoac_nguoi_xem_duoc_du_an_nguon() {
        // Người tạo luôn thấy, kể cả khi mẫu không còn ghi dự án nguồn.
        assert_eq!(template_source_to_check(Some(7), Some(3), 7), Ok(true));
        assert_eq!(template_source_to_check(Some(7), None, 7), Ok(true));
        // Người khác: phải xét quyền xem dự án nguồn.
        assert_eq!(template_source_to_check(Some(7), Some(3), 8), Err(3));
        // Người khác, mẫu không có dự án nguồn → không thấy.
        assert_eq!(template_source_to_check(Some(7), None, 8), Ok(false));
        assert_eq!(template_source_to_check(Some(7), Some(0), 8), Ok(false));
        assert_eq!(template_source_to_check(None, None, 8), Ok(false));
    }
}
