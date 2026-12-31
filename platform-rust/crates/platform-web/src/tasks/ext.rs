//! Cấu hình, nhãn, cờ, trường tùy chỉnh của việc, sửa ngày hoàn thành, phụ thuộc, chế độ xem, thao tác
//! hàng loạt, nhập Excel, nhân viên của tôi, ma trận, thời lượng, xuất Gantt (port `ext-routes.js`).

use super::core::{body, qi, qs, Body, Q};
use super::cx::{bad, flag, forbidden, ids_of, int, marks, not_found, oi, os, st, truthy, Cx, R};
use super::input::{f, validate, F, K};
use super::service::{field_type_text, is_active_work, is_open, status_text, DEP_TYPES, FIELD_TYPES, LABEL_TONES, PRIORITIES};
use super::{dates, xlsx, PERM_CONFIG, PERM_CREATE, PERM_REPORT, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use crate::docs::unaccent;
use crate::AppState;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, HashMap, HashSet};

fn dep_text(t: &str) -> &'static str {
    match t {
        "SS" => "Cùng bắt đầu",
        "FF" => "Cùng kết thúc",
        "SF" => "Bắt đầu, rồi kết thúc",
        _ => "Kết thúc, rồi bắt đầu",
    }
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/tasks/config", get(get_config).put(put_config))
        .route("/api/tasks/labels", get(list_labels).post(create_label))
        .route("/api/tasks/deps", get(list_deps))
        .route("/api/tasks/views", get(list_views).post(create_view))
        .route("/api/tasks/views/{vid}", put(update_view).delete(delete_view))
        .route("/api/tasks/views/{vid}/duplicate", post(duplicate_view))
        .route("/api/tasks/bulk", post(bulk))
        .route("/api/tasks/import", post(import).layer(DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/tasks/import/preview", post(import_preview).layer(DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/tasks/import/template", get(import_template))
        .route("/api/tasks/team", get(team))
        .route("/api/tasks/matrix", get(matrix))
        .route("/api/tasks/hours-report", get(hours_report))
        .route("/api/tasks/export/gantt", get(export_gantt))
        .route("/api/tasks/{id}/labels", put(set_task_labels))
        .route("/api/tasks/{id}/flags", put(set_flags))
        .route("/api/tasks/{id}/fields", put(set_fields))
        .route("/api/tasks/{id}/completed-at", post(completed_at))
        .route("/api/tasks/{id}/deps", post(add_dep))
}

// ── CẤU HÌNH ────────────────────────────────────────────────────────────────
async fn get_config(State(s): State<AppState>, AuthUser(u): AuthUser) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let mut c = cx.config().await?;
    c["can_edit"] = json!(cx.user.can(PERM_CONFIG));
    c["field_types"] = Value::Object(FIELD_TYPES.iter().map(|t| (t.to_string(), json!(field_type_text(t)))).collect());
    c["dep_types"] = Value::Object(DEP_TYPES.iter().map(|t| (t.to_string(), json!(dep_text(t)))).collect());
    c["label_tones"] = json!(LABEL_TONES);
    Ok(Json(c).into_response())
}
async fn put_config(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[
        f("code_prefix", K::Str, "Tiền tố mã công việc").max(6),
        f("require_due", K::Bool, "Bắt buộc hạn"),
        f("require_description", K::Bool, "Bắt buộc mô tả"),
        f("hours_per_day", K::Num, "Số giờ làm việc một ngày").range(1, 24),
        f("spi_warn", K::Num, "Ngưỡng chỉ số tiến độ SPI").range(0, 1),
        f("quality_scale", K::Num, "Thang điểm chấm chất lượng (0 = tắt)").range(0, 100),
        f("quality_pass", K::Num, "Điểm tối thiểu để tính là Đạt").range(0, 100),
    ];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_CONFIG)?;
    let data = validate(&raw, SCHEMA, true)?;
    if let Some(p) = data.get("code_prefix").and_then(Value::as_str).filter(|p| !p.is_empty()) {
        if !p.bytes().all(|b| b.is_ascii_alphabetic()) {
            return Err(bad("Tiền tố mã công việc không đúng định dạng"));
        }
    }
    if data.get("spi_warn").and_then(Value::as_f64).is_some_and(|x| x < 0.5) {
        return Err(bad("Ngưỡng chỉ số tiến độ SPI tối thiểu 0.5"));
    }
    // Thang điểm: 0 = tắt; từ 2 trở lên mới là một thang dùng được.
    let cu = cx.config().await?;
    let scale = match data.get("quality_scale").and_then(Value::as_f64) {
        Some(x) if x != 0.0 && x < 2.0 => return Err(bad("Thang điểm chấm chất lượng tối thiểu 2 (hoặc 0 để tắt)")),
        Some(x) => x as i64,
        None => cu["quality_scale"].as_i64().unwrap_or(0),
    };
    if let Some(p) = data.get("quality_pass").and_then(Value::as_f64) {
        if scale == 0 && p > 0.0 {
            return Err(bad("Chưa bật thang điểm thì không đặt điểm tối thiểu để Đạt"));
        }
        if p as i64 > scale {
            return Err(bad(format!("Điểm tối thiểu để Đạt không vượt quá thang điểm ({scale})")));
        }
    }
    for (k, v) in &data {
        if v.is_null() || v.as_str() == Some("") {
            continue;
        }
        let val = match k.as_str() {
            "quality_scale" | "quality_pass" => json!(v.as_f64().unwrap_or(0.0) as i64),
            "code_prefix" => json!(v.as_str().unwrap_or("").to_uppercase()),
            "require_due" | "require_description" => json!(truthy(v)),
            _ => v.clone(),
        };
        if k == "code_prefix" {
            cx.prefix = val.as_str().unwrap_or("CV").to_string();
        }
        cx.set_setting(&format!("tasks.{k}"), &val).await?;
    }
    // Tắt thang điểm thì xóa luôn điểm tối thiểu, đừng để một con số mồ côi nằm lại.
    if data.get("quality_scale").and_then(Value::as_f64) == Some(0.0) {
        cx.set_setting("tasks.quality_pass", &json!(0)).await?;
    }
    cx.audit("tasks.config", "settings", None, "Cập nhật cấu hình phân hệ công việc", Some(Value::Object(data))).await?;
    let config = cx.config().await?;
    cx.done(json!({ "ok": true, "config": config })).await
}

// ── NHÃN ────────────────────────────────────────────────────────────────────
const LABEL_SCHEMA: &[F] = &[f("name", K::Str, "Tên nhãn").req().max(60), f("tone", K::Enum(LABEL_TONES), "Màu nhãn"), f("description", K::Str, "Mô tả").max(300)];

async fn list_labels(State(s): State<AppState>, AuthUser(u): AuthUser) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let counts = cx.all("SELECT ll.label_id, COUNT(*) AS n FROM task_label_links ll JOIN tasks t ON t.id = ll.task_id AND t.deleted_at IS NULL GROUP BY ll.label_id", json!([])).await?;
    let mut labels = cx.labels().await?;
    let manage_all = cx.user.can(PERM_CONFIG);
    for l in &mut labels {
        let n = counts.iter().find(|c| int(c, "label_id") == int(l, "id")).map_or(0, |c| int(c, "n"));
        let mine = oi(l, "created_by") == Some(cx.user.id);
        l["task_count"] = json!(n);
        l["can_manage"] = json!(mine || manage_all);
    }
    Ok(Json(labels).into_response())
}
async fn same_label(cx: &mut Cx, name: &str, except: i64) -> R<bool> {
    // So khớp không phân biệt hoa thường cả chữ có dấu (SQLite lower() chỉ xử lý ASCII).
    Ok(cx.labels().await?.iter().any(|l| int(l, "id") != except && st(l, "name").to_lowercase() == name.to_lowercase()))
}
async fn create_label(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_CREATE)?;
    let data = Value::Object(validate(&raw, LABEL_SCHEMA, false)?);
    let name = st(&data, "name").to_string();
    if same_label(&mut cx, &name, 0).await? {
        return Err(bad("Đã có nhãn cùng tên"));
    }
    let now = cx.now.clone();
    let me = cx.user.id;
    let id = cx.insert("task_labels", json!({ "name": name, "tone": os(&data, "tone").unwrap_or("blue"), "description": data["description"], "created_by": me, "created_at": now, "updated_at": now })).await?;
    cx.audit("task_label.create", "task_label", Some(id), &format!("Tạo nhãn {name}"), None).await?;
    cx.done(json!({ "id": id })).await
}
async fn load_label(cx: &mut Cx, id: i64) -> R<Value> {
    let l = cx.one("SELECT * FROM task_labels WHERE id = ? AND deleted_at IS NULL", json!([id])).await?;
    if l.is_null() {
        return Err(not_found("Không tìm thấy nhãn"));
    }
    if oi(&l, "created_by") != Some(cx.user.id) && !cx.user.can(PERM_CONFIG) {
        return Err(forbidden("Chỉ người tạo nhãn hoặc người cấu hình phân hệ được sửa nhãn"));
    }
    Ok(l)
}
pub async fn update_label(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let l = load_label(&mut cx, id).await?;
    let mut data = validate(&raw, LABEL_SCHEMA, true)?;
    if let Some(n) = data.get("name") {
        let name = n.as_str().unwrap_or("").to_string();
        if name.is_empty() {
            return Err(bad("Tên nhãn là bắt buộc"));
        }
        if same_label(&mut cx, &name, id).await? {
            return Err(bad("Đã có nhãn cùng tên"));
        }
    }
    if data.get("tone").is_some_and(Value::is_null) {
        data.remove("tone");
    }
    let audit = Value::Object(data.clone());
    data.insert("updated_at".into(), json!(cx.now));
    cx.update("task_labels", id, Value::Object(data)).await?;
    cx.audit("task_label.update", "task_label", Some(id), &format!("Sửa nhãn {}", st(&l, "name")), Some(audit)).await?;
    cx.done(json!({ "ok": true })).await
}
pub async fn delete_label(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let l = load_label(&mut cx, id).await?;
    let now = cx.now.clone();
    cx.update("task_labels", id, json!({ "deleted_at": now })).await?;
    cx.run("DELETE FROM task_label_links WHERE label_id = ?", json!([id])).await?;
    cx.audit("task_label.delete", "task_label", Some(id), &format!("Xóa nhãn {}", st(&l, "name")), None).await?;
    cx.done(json!({ "ok": true })).await
}

// ── NHÃN, CỜ, TRƯỜNG CỦA MỘT VIỆC ───────────────────────────────────────────
async fn load_workable(cx: &mut Cx, id: i64) -> R<Value> {
    let t = cx.load_task(id).await?;
    if !cx.can_work(&t).await? {
        return Err(forbidden("Chỉ người chủ trì, người giao việc hoặc quản lý dự án được cập nhật"));
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Công việc đã hoàn thành, dự án khóa sửa kết quả"));
    }
    Ok(t)
}
async fn set_task_labels(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = load_workable(&mut cx, id).await?;
    let data = validate(&raw, &[f("labels", K::Ints, "Nhãn").req()], false)?;
    let ids = cx.set_labels(id, &ids_of(&data["labels"])).await?;
    let names: Vec<String> = cx.labels().await?.iter().filter(|l| ids.contains(&int(l, "id"))).map(|l| st(l, "name").to_string()).collect();
    let text = if names.is_empty() { "bỏ mọi nhãn".to_string() } else { format!("gắn nhãn: {}", names.join(", ")) };
    cx.hist(id, "labels", &text).await?;
    cx.audit("task.labels", "task", Some(id), &format!("Gắn nhãn: {}", st(&t, "title")), Some(json!({ "labels": ids }))).await?;
    cx.emit_task("task.updated", id).await?;
    cx.done(json!({ "ok": true, "labels": ids })).await
}
async fn set_flags(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("is_urgent", K::Bool, "Khẩn cấp"), f("is_important", K::Bool, "Quan trọng")];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = load_workable(&mut cx, id).await?;
    let data = Value::Object(validate(&raw, SCHEMA, true)?);
    let mut upd = json!({ "updated_at": cx.now });
    let mut text = vec![];
    for (k, on, off) in [("is_urgent", "đánh dấu khẩn cấp", "bỏ cờ khẩn cấp"), ("is_important", "đánh dấu quan trọng", "bỏ cờ quan trọng")] {
        if let Some(v) = oi(&data, k).filter(|v| *v != int(&t, k)) {
            upd[k] = json!(v);
            text.push(if v != 0 { on } else { off });
        }
    }
    cx.update("tasks", id, upd).await?;
    if !text.is_empty() {
        cx.hist(id, "flags", &text.join(", ")).await?;
    }
    cx.audit("task.flags", "task", Some(id), &format!("Cờ ưu tiên: {}", st(&t, "title")), Some(data)).await?;
    cx.emit_task("task.updated", id).await?;
    cx.done(json!({ "ok": true })).await
}
async fn set_fields(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = load_workable(&mut cx, id).await?;
    if oi(&t, "project_id").is_none() {
        return Err(bad("Công việc không thuộc dự án nên không có trường tùy chỉnh"));
    }
    let data = validate(&raw, &[f("fields", K::Json, "Trường tùy chỉnh").req()], false)?;
    if !data["fields"].is_object() {
        return Err(bad("Trường tùy chỉnh không hợp lệ"));
    }
    let changed = cx.save_field_values(&t, &data["fields"], true).await?;
    if !changed.is_empty() {
        cx.hist(id, "fields", &format!("cập nhật {}", changed.join(", "))).await?;
        let now = cx.now.clone();
        cx.update("tasks", id, json!({ "updated_at": now })).await?;
        cx.emit_task("task.updated", id).await?;
    }
    cx.audit("task.fields", "task", Some(id), &format!("Cập nhật trường tùy chỉnh: {}", st(&t, "title")), Some(json!({ "fields": changed }))).await?;
    cx.done(json!({ "ok": true, "changed": changed })).await
}

async fn completed_at(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[f("completed_at", K::DateTime, "Ngày hoàn thành thực tế").req(), f("reason", K::Str, "Lý do điều chỉnh").req().max(2000)];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let t = cx.load_task(id).await?;
    if !cx.can_manage(&t).await? {
        return Err(forbidden("Chỉ người giao việc hoặc quản lý dự án được sửa ngày hoàn thành"));
    }
    if cx.locked_for(&t).await? {
        return Err(forbidden("Dự án khóa sửa kết quả sau khi hoàn thành: chỉ quản lý dự án được sửa"));
    }
    if st(&t, "status") != "done" {
        return Err(bad("Chỉ sửa ngày hoàn thành của công việc đã hoàn thành"));
    }
    let data = Value::Object(validate(&raw, SCHEMA, false)?);
    let mut v = st(&data, "completed_at").to_string();
    if v.len() == 10 {
        v.push_str(" 17:00:00");
    }
    if v > cx.now {
        return Err(bad("Ngày hoàn thành thực tế không được sau thời điểm hiện tại"));
    }
    if os(&t, "start_date").is_some_and(|d| v.get(..10).unwrap_or("") < d) {
        return Err(bad("Ngày hoàn thành thực tế không được trước ngày bắt đầu"));
    }
    let submitted = os(&t, "submitted_at").map(str::to_string);
    let completed = os(&t, "completed_at").map(str::to_string);
    let old = submitted.clone().or_else(|| completed.clone());
    let reason = st(&data, "reason").to_string();
    let now = cx.now.clone();
    let mut upd = json!({ "updated_at": now });
    if submitted.is_some() {
        upd["submitted_at"] = json!(v);
    }
    if completed.as_deref().is_none_or(|c| c < v.as_str()) || submitted.is_none() {
        upd["completed_at"] = json!(v);
    }
    cx.update("tasks", id, upd).await?;
    let me = cx.user.id;
    cx.insert("task_completion_edits", json!({ "task_id": id, "old_value": old, "new_value": v, "reason": reason, "user_id": me, "created_at": now })).await?;
    let from = old.as_deref().map(dates::vn_time).unwrap_or_else(|| "trống".into());
    cx.hist(id, "completed_at", &format!("điều chỉnh ngày hoàn thành thực tế từ {from} thành {}. Lý do: {reason}", dates::vn_time(&v))).await?;
    let head = format!("{} điều chỉnh ngày hoàn thành thực tế", cx.name);
    cx.notify_task(&t, &[int(&t, "assignee_id"), int(&t, "assigner_id")], &head, Some(&reason)).await?;
    cx.audit("task.completed_at", "task", Some(id), &format!("Điều chỉnh ngày hoàn thành: {}", st(&t, "title")), Some(json!({ "old": old, "new": v, "reason": reason }))).await?;
    cx.emit_task("task.updated", id).await?;
    cx.done(json!({ "ok": true })).await
}

// ── PHỤ THUỘC ───────────────────────────────────────────────────────────────
async fn list_deps(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    if let Some(pid) = qs(&q, "project_id") {
        let p = cx.project(pid.parse().unwrap_or(0)).await?;
        if p.is_null() || !cx.can_view_project(&p).await? {
            return Err(not_found("Không tìm thấy dự án hoặc bạn không có quyền"));
        }
        let ids = cx.int_col("SELECT id FROM tasks WHERE project_id = ? AND deleted_at IS NULL", json!([p["id"]])).await?;
        return Ok(Json(cx.deps_for_ids(&ids).await?).into_response());
    }
    let ids: Vec<i64> = qs(&q, "ids").unwrap_or("").split(',').filter_map(|x| x.trim().parse().ok()).take(2000).collect();
    let mut visible = vec![];
    for id in ids {
        let t = cx.task(id).await?;
        if cx.can_view(&t).await? {
            visible.push(id);
        }
    }
    Ok(Json(cx.deps_for_ids(&visible).await?).into_response())
}
const DEP_SCHEMA: &[F] = &[
    f("predecessor_id", K::Int, "Công việc trước").req(),
    f("type", K::Enum(DEP_TYPES), "Kiểu phụ thuộc"),
    f("lag_days", K::Int, "Số ngày trễ").range(-365, 365),
];
async fn add_dep(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let succ = cx.load_task(id).await?;
    let Some(pid) = oi(&succ, "project_id") else { return Err(bad("Chỉ thiết lập phụ thuộc cho công việc thuộc dự án")) };
    if !cx.can_manage(&succ).await? {
        return Err(forbidden("Chỉ người giao việc hoặc quản lý dự án được thiết lập phụ thuộc"));
    }
    if cx.locked_for(&succ).await? {
        return Err(forbidden("Công việc đã khóa kết quả"));
    }
    let data = Value::Object(validate(&raw, DEP_SCHEMA, false)?);
    let pred_id = int(&data, "predecessor_id");
    let pred = cx.task(pred_id).await?;
    if pred.is_null() || !cx.can_view(&pred).await? {
        return Err(not_found("Không tìm thấy công việc trước"));
    }
    if oi(&pred, "project_id") != Some(pid) {
        return Err(bad("Hai công việc phải thuộc cùng một dự án"));
    }
    if cx.exists("SELECT 1 FROM task_dependencies WHERE predecessor_id = ? AND successor_id = ?", json!([pred_id, id])).await? {
        return Err(bad("Phụ thuộc này đã có"));
    }
    if cx.exists("SELECT 1 FROM task_dependencies WHERE predecessor_id = ? AND successor_id = ?", json!([id, pred_id])).await? || cx.would_cycle(pred_id, id).await? {
        return Err(bad("Không thể thêm: phụ thuộc này tạo thành vòng lặp (công việc gián tiếp phụ thuộc vào chính nó)"));
    }
    let kind = os(&data, "type").unwrap_or("FS");
    let lag = int(&data, "lag_days");
    let (me, now) = (cx.user.id, cx.now.clone());
    let did = cx.insert("task_dependencies", json!({ "project_id": pid, "predecessor_id": pred_id, "successor_id": id, "type": kind, "lag_days": lag, "created_by": me, "created_at": now })).await?;
    let txt = if lag != 0 { format!("{}, trễ {lag} ngày", dep_text(kind)) } else { dep_text(kind).to_string() };
    let (pc, sc) = (cx.code_of(pred_id), cx.code_of(id));
    cx.hist(id, "dep.add", &format!("thêm công việc trước {pc} ({txt})")).await?;
    cx.hist(pred_id, "dep.add", &format!("thêm công việc sau {sc} ({txt})")).await?;
    cx.proj_hist(pid, "dep", &format!("thiết lập {pc} trước {sc} ({txt})")).await?;
    let shifted = cx.auto_shift(pred_id).await?;
    cx.audit("task.dep.add", "task", Some(id), &format!("Thêm phụ thuộc {pc} trước {sc}"), Some(json!({ "type": kind, "lag_days": lag }))).await?;
    let fresh = cx.task(id).await?;
    let warnings = cx.date_violations(&fresh).await?;
    cx.done(json!({ "id": did, "shifted": shifted, "warnings": warnings })).await
}
async fn load_dep(cx: &mut Cx, did: i64) -> R<(Value, Value)> {
    let d = cx.one("SELECT * FROM task_dependencies WHERE id = ?", json!([did])).await?;
    if d.is_null() {
        return Err(not_found("Không tìm thấy phụ thuộc"));
    }
    let succ = cx.task(int(&d, "successor_id")).await?;
    if succ.is_null() || !cx.can_manage(&succ).await? {
        return Err(forbidden("Chỉ người giao việc hoặc quản lý dự án được sửa phụ thuộc"));
    }
    if cx.locked_for(&succ).await? {
        return Err(forbidden("Công việc đã khóa kết quả"));
    }
    Ok((d, succ))
}
pub async fn update_dep(State(s): State<AppState>, AuthUser(u): AuthUser, Path(did): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let (d, succ) = load_dep(&mut cx, did).await?;
    let mut data = validate(&raw, &DEP_SCHEMA[1..], true)?;
    data.retain(|_, v| !v.is_null());
    let data = Value::Object(data);
    cx.update("task_dependencies", did, data.clone()).await?;
    let (sid, pid) = (int(&succ, "id"), int(&d, "predecessor_id"));
    let kind = os(&data, "type").unwrap_or(st(&d, "type"));
    let lag = oi(&data, "lag_days").unwrap_or(int(&d, "lag_days"));
    let code = cx.code_of(pid);
    cx.hist(sid, "dep.update", &format!("sửa phụ thuộc với {code} ({}, trễ {lag} ngày)", dep_text(kind))).await?;
    let shifted = cx.auto_shift(pid).await?;
    cx.audit("task.dep.update", "task", Some(sid), &format!("Sửa phụ thuộc #{did}"), Some(data)).await?;
    let fresh = cx.task(sid).await?;
    let warnings = cx.date_violations(&fresh).await?;
    cx.done(json!({ "ok": true, "shifted": shifted, "warnings": warnings })).await
}
pub async fn delete_dep(State(s): State<AppState>, AuthUser(u): AuthUser, Path(did): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let (d, succ) = load_dep(&mut cx, did).await?;
    let (sid, pid) = (int(&succ, "id"), int(&d, "predecessor_id"));
    cx.run("DELETE FROM task_dependencies WHERE id = ?", json!([did])).await?;
    let (pc, sc) = (cx.code_of(pid), cx.code_of(sid));
    cx.hist(sid, "dep.remove", &format!("bỏ phụ thuộc với công việc trước {pc}")).await?;
    cx.hist(pid, "dep.remove", &format!("bỏ phụ thuộc với công việc sau {sc}")).await?;
    cx.audit("task.dep.remove", "task", Some(sid), &format!("Bỏ phụ thuộc #{did}"), None).await?;
    cx.done(json!({ "ok": true })).await
}

// ── CHẾ ĐỘ XEM ĐÃ LƯU ───────────────────────────────────────────────────────
const VIEW_SCHEMA: &[F] = &[
    f("name", K::Str, "Tên chế độ xem").req().max(120),
    f("scope", K::Enum(&["list", "project"]), "Phạm vi"),
    f("project_id", K::Int, "Dự án"),
    f("config", K::Json, "Cấu hình"),
    f("sort_order", K::Int, "Thứ tự"),
];
fn clean_config(c: &Value) -> R<String> {
    if !c.is_object() {
        return Err(bad("Cấu hình chế độ xem không hợp lệ"));
    }
    let s = c.to_string();
    if s.len() > 10000 {
        return Err(bad("Cấu hình chế độ xem quá lớn"));
    }
    Ok(s)
}
async fn list_views(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let me = cx.user.id;
    let mut rows = if qs(&q, "scope") == Some("project") {
        cx.all("SELECT * FROM task_views WHERE user_id = ? AND scope = 'project' AND project_id = ? ORDER BY sort_order, id", json!([me, qi(&q, "project_id").unwrap_or(-1)])).await?
    } else {
        cx.all("SELECT * FROM task_views WHERE user_id = ? AND scope = 'list' ORDER BY sort_order, id", json!([me])).await?
    };
    for v in &mut rows {
        let c: Value = v["config"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_else(|| json!({}));
        v["config"] = c;
    }
    Ok(Json(rows).into_response())
}
async fn insert_view(cx: &mut Cx, name: &str, scope: &str, project: Value, config: &str) -> R<i64> {
    let (me, now) = (cx.user.id, cx.now.clone());
    if cx.count("SELECT COUNT(*) FROM task_views WHERE user_id = ?", json!([me])).await? >= 100 {
        return Err(bad("Mỗi người lưu tối đa 100 chế độ xem"));
    }
    let max = cx.count("SELECT COALESCE(MAX(sort_order), 0) FROM task_views WHERE user_id = ?", json!([me])).await?;
    cx.insert("task_views", json!({ "user_id": me, "name": name, "scope": scope, "project_id": project, "config": config, "sort_order": max + 1, "created_at": now, "updated_at": now })).await
}
async fn create_view(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let data = Value::Object(validate(&raw, VIEW_SCHEMA, false)?);
    let scope = os(&data, "scope").unwrap_or("list");
    let mut project = Value::Null;
    if scope == "project" {
        let p = cx.project(int(&data, "project_id")).await?;
        if p.is_null() || !cx.can_view_project(&p).await? {
            return Err(not_found("Không tìm thấy dự án"));
        }
        project = p["id"].clone();
    }
    let config = if data["config"].is_null() { "{}".to_string() } else { clean_config(&data["config"])? };
    let name = st(&data, "name");
    let id = insert_view(&mut cx, name, scope, project, &config).await?;
    cx.audit("task_view.create", "task_view", Some(id), &format!("Lưu chế độ xem {name}"), None).await?;
    cx.done(json!({ "id": id })).await
}
/// Chế độ xem của CHÍNH người thao tác (kể cả quản trị cũng không xem của người khác).
async fn load_view(cx: &mut Cx, id: i64) -> R<Value> {
    let v = cx.one("SELECT * FROM task_views WHERE id = ?", json!([id])).await?;
    if v.is_null() || oi(&v, "user_id") != Some(cx.user.id) {
        return Err(not_found("Không tìm thấy chế độ xem"));
    }
    Ok(v)
}
async fn update_view(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let v = load_view(&mut cx, id).await?;
    let data = validate(&raw, VIEW_SCHEMA, true)?;
    let mut upd = json!({ "updated_at": cx.now });
    if let Some(n) = data.get("name") {
        if n.as_str().is_none_or(str::is_empty) {
            return Err(bad("Tên chế độ xem là bắt buộc"));
        }
        upd["name"] = n.clone();
    }
    if let Some(c) = data.get("config") {
        upd["config"] = json!(clean_config(c)?);
    }
    if let Some(o) = data.get("sort_order").filter(|o| !o.is_null()) {
        upd["sort_order"] = o.clone();
    }
    cx.update("task_views", id, upd).await?;
    cx.audit("task_view.update", "task_view", Some(id), &format!("Sửa chế độ xem {}", st(&v, "name")), None).await?;
    cx.done(json!({ "ok": true })).await
}
async fn duplicate_view(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let v = load_view(&mut cx, id).await?;
    let fallback = format!("{} (bản sao)", st(&v, "name"));
    let name: String = os(&raw, "name").unwrap_or(&fallback).trim().chars().take(120).collect();
    let name = if name.is_empty() { fallback.clone() } else { name };
    let nid = insert_view(&mut cx, &name, st(&v, "scope"), v["project_id"].clone(), st(&v, "config")).await?;
    cx.audit("task_view.duplicate", "task_view", Some(nid), &format!("Nhân bản chế độ xem {}", st(&v, "name")), None).await?;
    cx.done(json!({ "id": nid })).await
}
async fn delete_view(State(s): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let v = load_view(&mut cx, id).await?;
    cx.run("DELETE FROM task_views WHERE id = ?", json!([id])).await?;
    cx.audit("task_view.delete", "task_view", Some(id), &format!("Xóa chế độ xem {}", st(&v, "name")), None).await?;
    cx.done(json!({ "ok": true })).await
}

// ── THAO TÁC HÀNG LOẠT (kiểm quyền từng việc) ───────────────────────────────
struct Bulk {
    data: Value,
    due: Option<String>,
    assignee: Value,
    target: Value,
    /// `(điểm đã chấm, điểm tối thiểu để Đạt)` — chỉ có khi thang điểm đang bật và người dùng có chấm.
    diem: Option<(f64, i64)>,
}

/// Một công việc trong thao tác hàng loạt. Trả cảnh báo; lỗi → người gọi hoàn tác savepoint.
async fn bulk_one(cx: &mut Cx, b: &Bulk, t: &Value, notify: &mut BTreeMap<i64, Vec<String>>) -> R<Vec<String>> {
    let id = int(t, "id");
    let manage = cx.can_manage(t).await?;
    let locked = cx.locked_for(t).await?;
    let me = cx.user.id;
    let now = cx.now.clone();
    let title = st(t, "title").to_string();
    let status = st(t, "status").to_string();
    let action = st(&b.data, "action").to_string();
    let note = os(&b.data, "note").map(str::to_string);
    let need_manage = || {
        if !manage {
            Err(forbidden("Bạn không phải người giao việc hoặc quản lý dự án"))
        } else if locked {
            Err(forbidden("Đã hoàn thành, dự án khóa kết quả"))
        } else {
            Ok(())
        }
    };
    let mut add = |uid: i64| {
        if uid > 0 && uid != me {
            notify.entry(uid).or_default().push(title.clone());
        }
    };
    let mut warnings = vec![];
    match action.as_str() {
        "status" => match st(&b.data, "status") {
            "doing" => {
                if status != "todo" {
                    return Err(bad("Chỉ bắt đầu việc chưa thực hiện"));
                }
                if !cx.can_take_part(t).await? {
                    return Err(forbidden("Bạn không tham gia công việc này"));
                }
                warnings = cx.enforce_order(t, false).await?;
                cx.update("tasks", id, json!({ "status": "doing", "updated_at": now })).await?;
                cx.hist(id, "start", "bắt đầu thực hiện (thao tác hàng loạt)").await?;
            }
            "todo" => {
                if status != "doing" {
                    return Err(bad("Chỉ chuyển về chưa thực hiện từ trạng thái đang thực hiện"));
                }
                if !cx.can_work(t).await? {
                    return Err(forbidden("Bạn không phải người chủ trì"));
                }
                cx.update("tasks", id, json!({ "status": "todo", "updated_at": now })).await?;
                cx.hist(id, "status", "chuyển trạng thái thành Chưa thực hiện (thao tác hàng loạt)").await?;
            }
            "done" => {
                if !is_open(&status) {
                    return Err(bad("Công việc không còn mở"));
                }
                let self_approve = !flag(t, "require_approval") || oi(t, "assigner_id") == oi(t, "assignee_id");
                if !manage && !(cx.can_work(t).await? && self_approve) {
                    return Err(forbidden("Việc cần người giao duyệt kết quả; hãy báo cáo kết quả từng việc"));
                }
                let open = cx.count("SELECT COUNT(*) FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND status IN ('todo','doing','review')", json!([id])).await?;
                if open > 0 {
                    return Err(bad(format!("Còn {open} công việc con chưa hoàn thành")));
                }
                if locked {
                    return Err(forbidden("Đã hoàn thành, dự án khóa kết quả"));
                }
                warnings = cx.enforce_order(t, true).await?;
                let approved = manage && flag(t, "require_approval") && oi(t, "assigner_id") != oi(t, "assignee_id");
                let mut upd = json!({
                    "status": "done", "progress": 100, "completed_at": now, "submitted_at": os(t, "submitted_at").unwrap_or(&now), "updated_at": now,
                    "result": os(t, "result").map(str::to_string).or_else(|| note.clone()).unwrap_or_else(|| "Hoàn thành (cập nhật hàng loạt)".into()),
                });
                // Thang điểm: chấm hàng loạt thì Đạt/Không đạt SUY RA từ điểm, không nhận hai thứ trái nhau.
                // Không chấm điểm thì vẫn hoàn thành được như trước, chỉ là việc đó không vào điểm trung bình.
                let quality = match b.diem {
                    Some((sc, pass)) => if sc >= pass as f64 { "dat" } else { "khong_dat" },
                    None => os(&b.data, "quality").unwrap_or("dat"),
                };
                if approved {
                    upd["quality"] = json!(quality);
                    if let Some((sc, _)) = b.diem {
                        upd["quality_score"] = json!(sc);
                    }
                    upd["approved_by"] = json!(me);
                    upd["approved_at"] = json!(now);
                    upd["quality_note"] = json!(note);
                }
                cx.update("tasks", id, upd).await?;
                let mut text = "hoàn thành (thao tác hàng loạt)".to_string();
                if approved {
                    text.push_str(if quality == "dat" { ", chất lượng: Đạt" } else { ", chất lượng: Không đạt" });
                }
                if let Some(n) = &note {
                    text.push_str(&format!(": {n}"));
                }
                cx.hist(id, if approved { "approve" } else { "submit" }, &text).await?;
                cx.emit_task("task.done", id).await?;
            }
            "cancelled" => {
                need_manage()?;
                if status == "cancelled" {
                    return Err(bad("Công việc đã hủy"));
                }
                cx.update("tasks", id, json!({ "status": "cancelled", "updated_at": now })).await?;
                cx.hist(id, "cancel", &format!("hủy công việc (thao tác hàng loạt): {}", note.as_deref().unwrap_or(""))).await?;
            }
            _ => {
                need_manage()?;
                if !matches!(status.as_str(), "done" | "cancelled") {
                    return Err(bad("Công việc đang mở"));
                }
                cx.update("tasks", id, json!({ "status": "doing", "completed_at": null, "updated_at": now })).await?;
                cx.hist(id, "reopen", "mở lại công việc (thao tác hàng loạt)").await?;
            }
        },
        "due" => {
            need_manage()?;
            if !is_open(&status) {
                return Err(bad("Chỉ đổi hạn công việc đang mở"));
            }
            let nd = match &b.due {
                Some(d) => d.clone(),
                None => dates::shift(os(t, "due_date").ok_or_else(|| bad("Công việc chưa có hạn để dời"))?, int(&b.data, "shift_days")),
            };
            if os(t, "start_date").is_some_and(|s| nd.get(..10).unwrap_or("") < s) {
                return Err(bad("Hạn mới trước ngày bắt đầu"));
            }
            cx.update("tasks", id, json!({ "due_date": nd, "reminded_at": null, "overdue_notified_at": null, "updated_at": now })).await?;
            cx.hist(id, "update", &format!("đổi hạn hoàn thành thành {} (thao tác hàng loạt)", dates::vn_time(&nd))).await?;
            cx.auto_shift(id).await?;
            add(int(t, "assignee_id"));
        }
        "assignee" => {
            need_manage()?;
            if !is_open(&status) {
                return Err(bad("Chỉ đổi người chủ trì của công việc đang mở"));
            }
            let a = int(&b.assignee, "id");
            if oi(t, "assignee_id") == Some(a) {
                return Err(bad("Người chủ trì không đổi"));
            }
            let dept = cx.dept_of(a).await?;
            cx.update("tasks", id, json!({ "assignee_id": a, "department_id": dept, "updated_at": now })).await?;
            cx.run("DELETE FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'", json!([id, a])).await?;
            cx.hist(id, "update", &format!("chuyển người chủ trì cho {} (thao tác hàng loạt)", st(&b.assignee, "full_name"))).await?;
            add(a);
        }
        "followers" => {
            if !manage && !cx.can_work(t).await? {
                return Err(forbidden("Bạn không phải người giao việc, người chủ trì hoặc quản lý dự án"));
            }
            let want = ids_of(&b.data["user_ids"]);
            let sql = format!("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN ({})", marks(want.len()));
            let mut added = 0;
            for uid in cx.int_col(&sql, json!(want)).await? {
                added += cx.run("INSERT OR IGNORE INTO task_participants (task_id, user_id, role) VALUES (?, ?, 'follower')", json!([id, uid])).await?.1;
            }
            if added > 0 {
                cx.hist(id, "update", &format!("thêm {added} người theo dõi (thao tác hàng loạt)")).await?;
            }
        }
        "move" => {
            need_manage()?;
            if oi(t, "parent_id").is_some() {
                return Err(bad("Công việc con đi theo công việc cha"));
            }
            let pid = oi(&b.target, "id");
            let section = oi(&b.data, "section_id").filter(|x| *x > 0);
            if pid == oi(t, "project_id") && section == oi(t, "section_id") {
                return Err(bad("Không có thay đổi"));
            }
            if pid != oi(t, "project_id") {
                cx.check_required(os(t, "due_date").is_some(), st(t, "description"), pid).await?;
                cx.update("tasks", id, json!({ "project_id": pid, "section_id": section, "updated_at": now })).await?;
                cx.move_children(id, pid).await?;
                let text = match pid {
                    Some(_) => format!("chuyển sang dự án {} (thao tác hàng loạt)", st(&b.target, "name")),
                    None => "bỏ khỏi dự án (thao tác hàng loạt)".to_string(),
                };
                cx.hist(id, "update", &text).await?;
            } else {
                cx.update("tasks", id, json!({ "section_id": section, "updated_at": now })).await?;
                cx.hist(id, "update", "chuyển nhóm việc (thao tác hàng loạt)").await?;
            }
        }
        "delete" => {
            need_manage()?;
            cx.emit_task("task.deleted", id).await?;
            cx.run("UPDATE tasks SET deleted_at = ? WHERE id = ? OR parent_id = ?", json!([now, id, id])).await?;
        }
        "labels" | "flags" => {
            if !manage && !cx.can_work(t).await? {
                return Err(forbidden("Bạn không phải người giao việc, người chủ trì hoặc quản lý dự án"));
            }
            if locked {
                return Err(forbidden("Đã hoàn thành, dự án khóa kết quả"));
            }
            if action == "labels" {
                let cur = cx.label_ids_of(id).await?;
                let want = ids_of(&b.data["labels"]);
                let next: Vec<i64> = match st(&b.data, "label_mode") {
                    "set" => want,
                    "remove" => cur.into_iter().filter(|x| !want.contains(x)).collect(),
                    _ => cur.into_iter().chain(want).collect(),
                };
                cx.set_labels(id, &next).await?;
                cx.hist(id, "labels", "cập nhật nhãn (thao tác hàng loạt)").await?;
            } else {
                let mut upd = json!({ "updated_at": now });
                for k in ["is_urgent", "is_important"] {
                    if let Some(v) = oi(&b.data, k) {
                        upd[k] = json!(v);
                    }
                }
                cx.update("tasks", id, upd).await?;
                cx.hist(id, "flags", "cập nhật cờ khẩn cấp, quan trọng (thao tác hàng loạt)").await?;
            }
        }
        _ => {}
    }
    Ok(warnings)
}

async fn bulk(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    const SCHEMA: &[F] = &[
        f("ids", K::Ints, "Danh sách công việc").req(),
        f("action", K::Enum(&["status", "due", "assignee", "followers", "move", "delete", "labels", "flags"]), "Thao tác").req(),
        f("status", K::Enum(&["todo", "doing", "done", "cancelled", "reopen"]), "Trạng thái"),
        f("note", K::Str, "Ghi chú").max(2000),
        f("quality", K::Enum(&["dat", "khong_dat"]), "Chất lượng"),
        f("score", K::Num, "Điểm chất lượng").range(0, 100),
        f("due_mode", K::Enum(&["set", "shift"]), "Cách đổi hạn"),
        f("due_date", K::Str, "Hạn mới").max(25),
        f("shift_days", K::Int, "Số ngày dời").range(-365, 365),
        f("assignee_id", K::Int, "Người chủ trì"),
        f("user_ids", K::Ints, "Người theo dõi"),
        f("project_id", K::Int, "Dự án"),
        f("section_id", K::Int, "Nhóm việc"),
        f("labels", K::Ints, "Nhãn"),
        f("label_mode", K::Enum(&["add", "remove", "set"]), "Cách gắn nhãn"),
        f("is_urgent", K::Bool, "Khẩn cấp"),
        f("is_important", K::Bool, "Quan trọng"),
    ];
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let data = Value::Object(validate(&raw, SCHEMA, true)?);
    let mut seen = HashSet::new();
    let ids: Vec<i64> = ids_of(&data["ids"]).into_iter().filter(|x| seen.insert(*x)).collect();
    if ids.is_empty() {
        return Err(bad("Chưa chọn công việc nào"));
    }
    if ids.len() > 500 {
        return Err(bad("Mỗi lần thao tác tối đa 500 công việc"));
    }
    let action = os(&data, "action").ok_or_else(|| bad("Thao tác là bắt buộc"))?.to_string();
    let mut bulk = Bulk { data: data.clone(), due: None, assignee: Value::Null, target: Value::Null, diem: None };
    if let Some(sc) = data.get("score").and_then(Value::as_f64) {
        let cfg = cx.config().await?;
        let scale = cfg["quality_scale"].as_i64().unwrap_or(0);
        if scale == 0 {
            return Err(bad("Chưa bật thang điểm chấm chất lượng trong cấu hình phân hệ"));
        }
        if !sc.is_finite() || sc < 0.0 || sc > scale as f64 {
            return Err(bad(format!("Điểm chất lượng phải từ 0 đến {scale}")));
        }
        bulk.diem = Some((sc, cfg["quality_pass"].as_i64().unwrap_or(0)));
    }
    match action.as_str() {
        "status" => {
            if os(&data, "status").is_none() {
                return Err(bad("Chưa chọn trạng thái"));
            }
            if st(&data, "status") == "cancelled" && os(&data, "note").is_none() {
                return Err(bad("Cần nhập lý do hủy"));
            }
        }
        "due" => {
            if os(&data, "due_mode").unwrap_or("set") == "set" {
                bulk.due = super::service::norm_due(&data["due_date"])?;
                if bulk.due.is_none() {
                    return Err(bad("Chưa nhập hạn mới"));
                }
            } else if int(&data, "shift_days") == 0 {
                return Err(bad("Chưa nhập số ngày dời"));
            }
        }
        "assignee" => {
            bulk.assignee = cx.one("SELECT id, full_name FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", json!([int(&data, "assignee_id")])).await?;
            if bulk.assignee.is_null() {
                return Err(bad("Người chủ trì mới không hợp lệ"));
            }
        }
        "followers" if ids_of(&data["user_ids"]).is_empty() => return Err(bad("Chưa chọn người theo dõi")),
        "move" => {
            if let Some(pid) = oi(&data, "project_id").filter(|x| *x > 0) {
                let p = cx.project(pid).await?;
                if p.is_null() || !cx.can_view_project(&p).await? {
                    return Err(not_found("Không tìm thấy dự án đích"));
                }
                if st(&p, "status") != "active" {
                    return Err(bad("Dự án đích đã đóng"));
                }
                bulk.target = p;
            }
            if let Some(sec) = oi(&data, "section_id").filter(|x| *x > 0) {
                let pid = oi(&bulk.target, "id").unwrap_or(-1);
                if !cx.exists("SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?", json!([sec, pid])).await? {
                    return Err(bad("Nhóm việc không thuộc dự án đích"));
                }
            }
        }
        "labels" if ids_of(&data["labels"]).is_empty() && st(&data, "label_mode") != "set" => return Err(bad("Chưa chọn nhãn")),
        _ => {}
    }

    let mut ok = vec![];
    let mut failed = vec![];
    let mut notify: BTreeMap<i64, Vec<String>> = BTreeMap::new();
    let me = cx.user.id;
    for id in ids {
        let t = cx.task(id).await?;
        cx.run("SAVEPOINT bulk_item", json!([])).await?;
        let mark = cx.pending_len();
        let res = if t.is_null() || !cx.can_view(&t).await? {
            Err(not_found("Không tìm thấy hoặc không có quyền xem"))
        } else {
            bulk_one(&mut cx, &bulk, &t, &mut notify).await
        };
        match res {
            Ok(warnings) => {
                if action == "status" {
                    let fresh = cx.task(id).await?;
                    if !fresh.is_null() && st(&fresh, "status") != st(&t, "status") {
                        cx.emit_status(id, st(&t, "status")).await?;
                    }
                    if !fresh.is_null() && st(&data, "status") != "doing" {
                        let to = if oi(&t, "assignee_id") == Some(me) { int(&t, "assigner_id") } else { int(&t, "assignee_id") };
                        if to > 0 && to != me {
                            notify.entry(to).or_default().push(st(&t, "title").to_string());
                        }
                    }
                } else if !matches!(action.as_str(), "delete") {
                    cx.emit_task("task.updated", id).await?;
                }
                cx.run("RELEASE bulk_item", json!([])).await?;
                ok.push(json!({ "id": id, "code": cx.code_of(id), "warnings": warnings }));
            }
            Err(e) => {
                cx.run("ROLLBACK TO bulk_item", json!([])).await?;
                cx.run("RELEASE bulk_item", json!([])).await?;
                cx.truncate_pending(mark);
                // Không lộ tên việc mà người thao tác không được xem.
                let title = if !t.is_null() && cx.can_view(&t).await? { st(&t, "title").to_string() } else { String::new() };
                failed.push(json!({ "id": id, "code": cx.code_of(id), "title": title, "error": e.1 }));
            }
        }
    }
    let act = match action.as_str() {
        "status" => "đổi trạng thái",
        "due" => "đổi hạn hoàn thành",
        "assignee" => "giao người chủ trì mới",
        "followers" => "thêm người theo dõi",
        "move" => "chuyển dự án, nhóm việc",
        "delete" => "xóa",
        "labels" => "cập nhật nhãn",
        _ => "cập nhật cờ ưu tiên",
    };
    for (uid, titles) in notify {
        let mut body = titles.iter().take(5).cloned().collect::<Vec<_>>().join("; ");
        if titles.len() > 5 {
            body.push('…');
        }
        let head = format!("{} {act} {} công việc liên quan đến bạn", cx.name, titles.len());
        cx.notify(&[uid], "task.bulk", &head, Some(&body), "/tasks?scope=involved", None).await?;
    }
    let ids_ok: Vec<Value> = ok.iter().map(|x| x["id"].clone()).collect();
    let ids_bad: Vec<Value> = failed.iter().map(|x| x["id"].clone()).collect();
    let summary = format!("Thao tác hàng loạt ({act}): {} thành công, {} không thực hiện được", ok.len(), failed.len());
    cx.audit(&format!("task.bulk.{action}"), "task", None, &summary, Some(json!({ "ids": ids_ok, "failed": ids_bad, "status": data["status"] }))).await?;
    cx.done(json!({ "ok": ok.len(), "done": ok, "failed": failed })).await
}

// ── NHẬP TỪ EXCEL ───────────────────────────────────────────────────────────
const HEADERS: &[(&str, &str, &[&str])] = &[
    ("title", "Tên công việc (*)", &["ten cong viec", "cong viec", "ten", "noi dung cong viec"]),
    ("parent", "Việc cha", &["viec cha", "cong viec cha", "ma viec cha", "thuoc viec"]),
    ("assignee", "Người chủ trì (tên đăng nhập) (*)", &["nguoi chu tri", "chu tri", "ten dang nhap nguoi chu tri", "nguoi thuc hien"]),
    ("collaborators", "Người phối hợp (tên đăng nhập)", &["nguoi phoi hop", "phoi hop"]),
    ("followers", "Người theo dõi (tên đăng nhập)", &["nguoi theo doi", "theo doi"]),
    ("start_date", "Ngày bắt đầu", &["ngay bat dau", "bat dau", "tu ngay"]),
    ("due_date", "Hạn hoàn thành", &["han hoan thanh", "han", "han chot", "ngay ket thuc", "den ngay"]),
    ("priority", "Ưu tiên", &["uu tien", "muc do uu tien", "muc uu tien"]),
    ("description", "Mô tả", &["mo ta", "mo ta yeu cau", "yeu cau"]),
    ("expected_output", "Sản phẩm đầu ra", &["san pham dau ra", "san pham"]),
    ("section", "Nhóm việc", &["nhom viec", "giai doan"]),
    ("estimated_hours", "Thời lượng định mức (giờ)", &["thoi luong dinh muc", "so gio", "gio dinh muc", "thoi luong"]),
    ("labels", "Nhãn", &["nhan"]),
    ("is_urgent", "Khẩn cấp", &["khan cap"]),
    ("is_important", "Quan trọng", &["quan trong"]),
    ("checklist", "Các bước thực hiện", &["cac buoc thuc hien", "buoc thuc hien", "checklist"]),
    ("require_approval", "Duyệt kết quả", &["duyet ket qua", "can duyet"]),
];

fn norm_head(s: &str) -> String {
    let s = unaccent(s);
    let mut out = String::new();
    let mut depth = 0;
    for c in s.chars() {
        match c {
            '(' => depth += 1,
            ')' if depth > 0 => depth -= 1,
            _ if depth > 0 => {}
            c if c.is_ascii_alphanumeric() => out.push(c),
            _ => out.push(' '),
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn yes(v: &str) -> bool {
    matches!(unaccent(v.trim()).as_str(), "x" | "co" | "1" | "true" | "yes" | "dung")
}
/// Số ngày Excel, dd/mm/yyyy [hh:mm], yyyy-mm-dd [hh:mm] → (ngày, giờ).
fn parse_date_cell(v: &str) -> Result<Option<(String, Option<String>)>, String> {
    let s = v.trim();
    if s.is_empty() {
        return Ok(None);
    }
    let bad_format = || format!("ngày \"{s}\" không đúng định dạng dd/mm/yyyy");
    let (y, m, d, time);
    if let Some(serial) = s.parse::<f64>().ok().filter(|n| *n > 20000.0 && *n < 80000.0) {
        let day = time::Date::from_calendar_date(1899, time::Month::December, 30)
            .ok()
            .and_then(|b| b.checked_add(time::Duration::days(serial.floor() as i64)))
            .ok_or_else(bad_format)?;
        (y, m, d) = (day.year(), u8::from(day.month()), day.day());
        let frac = serial.fract();
        time = (frac > 0.0001).then(|| {
            let mins = (frac * 1440.0).round() as u32;
            (mins / 60, mins % 60)
        });
    } else {
        let (date, t) = match s.split_once([' ', 'T']) {
            Some((a, b)) => (a, Some(b.trim())),
            None => (s, None),
        };
        let parts: Vec<&str> = date.split(['/', '.', '-']).collect();
        if parts.len() != 3 {
            return Err(bad_format());
        }
        let n = |x: &str| x.parse::<u32>().map_err(|_| bad_format());
        let (yy, mm, dd) = if parts[0].len() == 4 {
            (n(parts[0])?, n(parts[1])?, n(parts[2])?)
        } else if parts[2].len() == 4 {
            (n(parts[2])?, n(parts[1])?, n(parts[0])?)
        } else {
            return Err(bad_format());
        };
        y = yy as i32;
        m = u8::try_from(mm).map_err(|_| bad_format())?;
        d = u8::try_from(dd).map_err(|_| bad_format())?;
        time = match t {
            None => None,
            Some(t) => {
                let mut it = t.split([':', 'h']);
                Some((n(it.next().unwrap_or(""))?, n(it.next().unwrap_or(""))?))
            }
        };
    }
    let date = format!("{y:04}-{m:02}-{d:02}");
    if dates::parse(&date).is_none() || !(2000..=2100).contains(&y) {
        return Err(format!("ngày \"{s}\" không hợp lệ"));
    }
    if time.is_some_and(|(h, mm)| h > 23 || mm > 59) {
        return Err(format!("giờ \"{s}\" không hợp lệ"));
    }
    Ok(Some((date, time.map(|(h, mm)| format!("{h:02}:{mm:02}")))))
}
/// Văn bản dán từ Excel (TSV, ô trong ngoặc kép có thể xuống dòng).
fn parse_tsv(text: &str) -> Vec<Vec<String>> {
    let s: Vec<char> = text.replace("\r\n", "\n").replace('\r', "\n").chars().collect();
    let (mut rows, mut row, mut cell) = (vec![], vec![], String::new());
    let mut quoted = false;
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        if quoted {
            if c == '"' && s.get(i + 1) == Some(&'"') {
                cell.push('"');
                i += 1;
            } else if c == '"' {
                quoted = false;
            } else {
                cell.push(c);
            }
        } else if c == '"' && cell.is_empty() {
            quoted = true;
        } else if c == '\t' {
            row.push(std::mem::take(&mut cell));
        } else if c == '\n' {
            row.push(std::mem::take(&mut cell));
            rows.push(std::mem::take(&mut row));
        } else {
            cell.push(c);
        }
        i += 1;
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows
}
fn split_list(v: &str) -> Vec<String> {
    v.split([',', ';', '\n']).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()
}

struct Line {
    line: usize,
    data: Value,
    checklist: Vec<String>,
    parent_raw: String,
    parent_line: Option<usize>,
    parent_id: Option<i64>,
    errors: Vec<String>,
    warnings: Vec<String>,
}
struct Analysis {
    project: Value,
    columns: Vec<Value>,
    rows: Vec<Line>,
}

/// Phân tích tệp/đoạn dán → các dòng đã kiểm tra (chưa ghi).
async fn analyze(cx: &mut Cx, raw: &Value) -> R<Analysis> {
    if !cx.user.can(PERM_CREATE) {
        return Err(forbidden("Bạn không có quyền giao việc"));
    }
    let pid = oi(raw, "project_id").or_else(|| raw["project_id"].as_str().and_then(|x| x.parse().ok())).filter(|x| *x > 0);
    let mut project = Value::Null;
    if let Some(pid) = pid {
        project = cx.project(pid).await?;
        if project.is_null() || !cx.can_view_project(&project).await? {
            return Err(not_found("Không tìm thấy dự án"));
        }
        if st(&project, "status") != "active" {
            return Err(bad("Dự án đã đóng"));
        }
    }
    let rows: Vec<Vec<String>> = if let Some(b64) = os(raw, "xlsx_base64") {
        use base64::Engine;
        let b64 = match b64.split_once(',') {
            Some((head, rest)) if head.starts_with("data:") => rest,
            _ => b64,
        };
        let buf = base64::engine::general_purpose::STANDARD.decode(b64.trim()).unwrap_or_default();
        if buf.is_empty() {
            return Err(bad("Tệp trống"));
        }
        if buf.len() > 3 * 1024 * 1024 {
            return Err(bad("Tệp quá lớn (tối đa 3 MB)"));
        }
        let sheets = super::xlsx::read(&buf).ok_or_else(|| bad("Không đọc được tệp Excel (.xlsx). Hãy lưu lại tệp dạng Excel Workbook (.xlsx)."))?;
        let pick = sheets.iter().position(|s| s.iter().any(|r| r.iter().any(|c| norm_head(c) == "ten cong viec"))).unwrap_or(0);
        sheets.into_iter().nth(pick).unwrap_or_default()
    } else if let Some(text) = os(raw, "text") {
        parse_tsv(text)
    } else {
        return Err(bad("Chưa chọn tệp hoặc dán dữ liệu"));
    };
    let head_idx = rows
        .iter()
        .position(|r| r.iter().any(|c| HEADERS[0].2.contains(&norm_head(c).as_str())))
        .ok_or_else(|| bad("Không tìm thấy dòng tiêu đề có cột \"Tên công việc\". Hãy dùng tệp mẫu."))?;
    let fields: Vec<Value> = match pid {
        Some(p) => cx.fields_of(p).await?.into_iter().filter(|x| st(x, "type") != "heading").collect(),
        None => vec![],
    };
    let mut cols: HashMap<String, usize> = HashMap::new();
    let mut columns = vec![];
    for (i, h) in rows[head_idx].iter().enumerate() {
        let n = norm_head(h);
        let mut key = None;
        let mut label = None;
        if !n.is_empty() {
            if let Some((k, l, _)) = HEADERS.iter().find(|x| x.2.contains(&n.as_str())) {
                key = Some(k.to_string());
                label = Some(l.replace(" (*)", ""));
            } else if let Some(field) = fields.iter().find(|x| norm_head(st(x, "name")) == n) {
                key = Some(format!("cf:{}", int(field, "id")));
                label = Some(st(field, "name").to_string());
            }
        }
        if let Some(k) = &key {
            cols.entry(k.clone()).or_insert(i);
        }
        columns.push(json!({ "header": h, "key": key, "label": label }));
    }
    if !cols.contains_key("assignee") {
        return Err(bad("Thiếu cột \"Người chủ trì (tên đăng nhập)\""));
    }
    let data_rows: Vec<(usize, &Vec<String>)> =
        rows.iter().enumerate().skip(head_idx + 1).filter(|(_, r)| r.iter().any(|c| !c.trim().is_empty())).map(|(i, r)| (i + 1, r)).collect();
    if data_rows.is_empty() {
        return Err(bad("Không có dòng dữ liệu nào"));
    }
    if data_rows.len() > 1000 {
        return Err(bad("Mỗi lần nhập tối đa 1.000 dòng"));
    }
    let users = cx.all("SELECT id, username FROM users WHERE status = 'active' AND deleted_at IS NULL", json!([])).await?;
    let by_name: HashMap<String, i64> = users.iter().map(|u| (st(u, "username").to_lowercase(), int(u, "id"))).collect();
    let sections = match pid {
        Some(p) => cx.all("SELECT id, name FROM task_sections WHERE project_id = ?", json!([p])).await?,
        None => vec![],
    };
    let labels = cx.labels().await?;
    let mut title_lines: HashMap<String, Vec<usize>> = HashMap::new();
    let mut out: Vec<Line> = vec![];
    for (line, cells) in data_rows {
        let get = |key: &str| cols.get(key).and_then(|i| cells.get(*i)).map(|c| c.trim().to_string()).unwrap_or_default();
        let mut errors = vec![];
        let mut warnings = vec![];
        let mut d = json!({ "project_id": pid });
        let title = get("title");
        d["title"] = json!(title);
        if title.is_empty() {
            errors.push("Thiếu tên công việc".to_string());
        } else if title.chars().count() > 500 {
            errors.push("Tên công việc quá 500 ký tự".to_string());
        }
        let un = get("assignee").to_lowercase();
        match by_name.get(&un) {
            _ if un.is_empty() => errors.push("Thiếu người chủ trì".into()),
            Some(id) => d["assignee_id"] = json!(id),
            None => errors.push(format!("Không có tài khoản đang hoạt động \"{}\"", get("assignee"))),
        }
        for (k, what) in [("collaborators", "phối hợp"), ("followers", "theo dõi")] {
            let mut list = vec![];
            for n in split_list(&get(k)) {
                match by_name.get(&n.to_lowercase()) {
                    Some(id) => list.push(*id),
                    None => errors.push(format!("Không có tài khoản \"{n}\" ({what})")),
                }
            }
            d[k] = json!(list);
        }
        for k in ["start_date", "due_date"] {
            match parse_date_cell(&get(k)) {
                Ok(Some((date, time))) => {
                    d[k] = json!(if k == "due_date" { format!("{date} {}:00", time.unwrap_or_else(|| "17:00".into())) } else { date });
                }
                Ok(None) => {}
                Err(e) => errors.push(format!("Ngày: {e}")),
            }
        }
        if let (Some(a), Some(b)) = (os(&d, "start_date"), os(&d, "due_date")) {
            if b.get(..10).unwrap_or("") < a {
                errors.push("Hạn hoàn thành trước ngày bắt đầu".into());
            }
        }
        let pr = get("priority");
        if !pr.is_empty() {
            let k = match unaccent(&pr).as_str() {
                "thap" => "low",
                "binh thuong" => "normal",
                "cao" => "high",
                "khan" | "khan cap" => "urgent",
                x => PRIORITIES.iter().find(|p| **p == x).copied().unwrap_or(""),
            };
            if k.is_empty() {
                errors.push(format!("Mức ưu tiên \"{pr}\" không hợp lệ (Thấp, Bình thường, Cao, Khẩn)"));
            } else {
                d["priority"] = json!(k);
            }
        }
        for k in ["description", "expected_output"] {
            d[k] = json!(Some(get(k)).filter(|x| !x.is_empty()));
        }
        if st(&d, "expected_output").chars().count() > 2000 {
            errors.push("Sản phẩm đầu ra quá dài".into());
        }
        let sec = get("section");
        if !sec.is_empty() {
            if pid.is_none() {
                warnings.push("Bỏ qua nhóm việc vì không chọn dự án".to_string());
            } else {
                match sections.iter().find(|x| unaccent(st(x, "name")) == unaccent(&sec)) {
                    Some(x) => d["section_id"] = x["id"].clone(),
                    None => errors.push(format!("Dự án không có nhóm việc \"{sec}\"")),
                }
            }
        }
        let hours = get("estimated_hours");
        if !hours.is_empty() {
            match hours.replace(',', ".").parse::<f64>().ok().filter(|n| (0.0..=10000.0).contains(n)) {
                Some(n) => d["estimated_hours"] = json!(n),
                None => errors.push(format!("Thời lượng định mức \"{hours}\" không hợp lệ")),
            }
        }
        let mut lb = vec![];
        for n in split_list(&get("labels")) {
            match labels.iter().find(|l| unaccent(st(l, "name")) == unaccent(&n)) {
                Some(l) => lb.push(int(l, "id")),
                None => errors.push(format!("Chưa có nhãn \"{n}\"")),
            }
        }
        d["labels"] = json!(lb);
        d["is_urgent"] = json!(i64::from(yes(&get("is_urgent"))));
        d["is_important"] = json!(i64::from(yes(&get("is_important"))));
        let ra = unaccent(&get("require_approval"));
        d["require_approval"] = json!(i64::from(!matches!(ra.as_str(), "khong" | "no" | "0")));
        let checklist: Vec<String> = get("checklist").split(['\n', ';']).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).take(100).collect();
        let mut cf = Map::new();
        for field in &fields {
            let key = format!("cf:{}", int(field, "id"));
            let mut v = get(&key);
            if v.is_empty() {
                continue;
            }
            let name = st(field, "name");
            match st(field, "type") {
                "user" => match by_name.get(&v.to_lowercase()) {
                    Some(id) => v = id.to_string(),
                    None => {
                        errors.push(format!("Trường \"{name}\": không có tài khoản \"{v}\""));
                        continue;
                    }
                },
                kind @ ("date" | "datetime") => match parse_date_cell(&v) {
                    Ok(Some((date, time))) => v = if kind == "date" { date } else { format!("{date} {}:00", time.unwrap_or_else(|| "00:00".into())) },
                    Ok(None) => continue,
                    Err(e) => {
                        errors.push(format!("Trường \"{name}\": {e}"));
                        continue;
                    }
                },
                "checkbox" => v = if yes(&v) { "1" } else { "0" }.to_string(),
                "file" => {
                    warnings.push(format!("Trường tệp \"{name}\" không nhập được từ Excel"));
                    continue;
                }
                _ => {}
            }
            match cx.norm_field_value(field, &json!(v)).await {
                Ok(_) => {
                    cf.insert(int(field, "id").to_string(), json!(v));
                }
                Err(e) => errors.push(e.1),
            }
        }
        if let Some(p) = pid.filter(|_| !fields.is_empty()) {
            match cx.prepare_field_values(p, &Value::Object(cf.clone()), HashMap::new()).await {
                Ok((_, _, missing)) if !missing.is_empty() => errors.push(format!("Thiếu trường bắt buộc: {}", missing.join(", "))),
                Ok(_) => {}
                Err(e) => errors.push(e.1),
            }
        }
        d["fields"] = Value::Object(cf);
        if let Err(e) = cx.check_required(os(&d, "due_date").is_some(), st(&d, "description"), pid).await {
            errors.push(e.1);
        }
        if !title.is_empty() {
            title_lines.entry(unaccent(&title)).or_default().push(line);
        }
        out.push(Line { line, data: d, checklist, parent_raw: get("parent"), parent_line: None, parent_id: None, errors, warnings });
    }
    // Việc cha: mã công việc có sẵn hoặc tên một dòng trong cùng tệp.
    for x in &mut out {
        if x.parent_raw.is_empty() {
            continue;
        }
        let raw = x.parent_raw.clone();
        if let Some(code) = cx.parse_code(&raw) {
            let p = cx.task(code).await?;
            if p.is_null() || !cx.can_view(&p).await? {
                x.errors.push(format!("Không tìm thấy việc cha {raw}"));
            } else if !cx.can_work(&p).await? {
                x.errors.push(format!("Bạn không có quyền thêm việc con cho {raw}"));
            } else if matches!(st(&p, "status"), "done" | "cancelled") {
                x.errors.push(format!("Việc cha {raw} đã kết thúc"));
            } else if pid.is_some() && oi(&p, "project_id") != pid {
                x.errors.push(format!("Việc cha {raw} không thuộc dự án đang nhập"));
            } else {
                x.parent_id = Some(code);
            }
            continue;
        }
        let lines: Vec<usize> = title_lines.get(&unaccent(&raw)).map(|v| v.iter().copied().filter(|l| *l != x.line).collect()).unwrap_or_default();
        match lines.as_slice() {
            [] => x.errors.push(format!("Không tìm thấy việc cha \"{raw}\" trong tệp (hoặc ghi mã {}-000123)", cx.prefix)),
            [one] => x.parent_line = Some(*one),
            many => x.errors.push(format!("Có {} dòng cùng tên \"{raw}\", không xác định được việc cha", many.len())),
        }
    }
    // Vòng lặp việc cha + lan lỗi xuống việc con.
    let parent_of: HashMap<usize, usize> = out.iter().filter_map(|x| x.parent_line.map(|p| (x.line, p))).collect();
    for x in &mut out {
        let mut seen = HashSet::from([x.line]);
        let mut cur = x.line;
        while let Some(p) = parent_of.get(&cur) {
            if !seen.insert(*p) {
                x.errors.push("Việc cha tạo vòng lặp".into());
                break;
            }
            cur = *p;
        }
    }
    loop {
        let bad_lines: HashSet<usize> = out.iter().filter(|x| !x.errors.is_empty()).map(|x| x.line).collect();
        let mut changed = false;
        for x in &mut out {
            if let Some(p) = x.parent_line.filter(|p| bad_lines.contains(p)) {
                if !x.errors.iter().any(|e| e.starts_with("Việc cha (dòng")) {
                    x.errors.push(format!("Việc cha (dòng {p}) có lỗi"));
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }
    Ok(Analysis { project, columns, rows: out })
}

async fn import_preview(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let a = analyze(&mut cx, &raw).await?;
    let invalid = a.rows.iter().filter(|x| !x.errors.is_empty()).count();
    let rows: Vec<Value> = a
        .rows
        .iter()
        .map(|x| {
            json!({ "line": x.line, "title": x.data["title"], "assignee_id": x.data["assignee_id"], "start_date": x.data["start_date"], "due_date": x.data["due_date"],
                    "priority": os(&x.data, "priority").unwrap_or("normal"), "parent": x.parent_raw, "parent_line": x.parent_line,
                    "checklist": x.checklist.len(), "errors": x.errors, "warnings": x.warnings })
        })
        .collect();
    // Chỉ xem trước: không commit.
    Ok(Json(json!({ "total": rows.len(), "valid": rows.len() - invalid, "invalid": invalid, "columns": a.columns, "rows": rows })).into_response())
}

async fn import(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let a = analyze(&mut cx, &raw).await?;
    let total = a.rows.len();
    let valid: Vec<Line> = a.rows.into_iter().filter(|x| x.errors.is_empty()).collect();
    if valid.is_empty() {
        return Err(bad("Không có dòng hợp lệ để nhập"));
    }
    if total != valid.len() && !truthy(&raw["skip_errors"]) {
        return Err(bad(format!("Còn {} dòng lỗi. Hãy sửa tệp hoặc chọn chỉ nhập các dòng hợp lệ.", total - valid.len())));
    }
    // Việc cha tạo trước việc con (không có vòng vì dòng vòng lặp đã bị loại).
    let by_line: HashMap<usize, &Line> = valid.iter().map(|x| (x.line, x)).collect();
    let mut order: Vec<&Line> = vec![];
    let mut placed = HashSet::new();
    for x in &valid {
        let mut chain = vec![x];
        let mut cur = x;
        while let Some(p) = cur.parent_line.and_then(|p| by_line.get(&p)) {
            if chain.len() > 50 {
                break;
            }
            chain.push(p);
            cur = p;
        }
        for c in chain.into_iter().rev() {
            if placed.insert(c.line) {
                order.push(c);
            }
        }
    }
    let mut created: HashMap<usize, i64> = HashMap::new();
    let mut ids = vec![];
    let mut per: BTreeMap<i64, i64> = BTreeMap::new();
    for x in order {
        let mut d = x.data.clone();
        if let Some(p) = x.parent_id {
            d["parent_id"] = json!(p);
        }
        if let Some(p) = x.parent_line {
            d["parent_id"] = json!(created.get(&p));
        }
        if oi(&d, "parent_id").is_some() {
            d["section_id"] = Value::Null;
        }
        let enforce = oi(&d, "project_id").is_some();
        let id = cx.create_task(&d, &x.checklist, &[], true, enforce).await?;
        cx.hist(id, "import", &format!("nhập từ Excel (dòng {})", x.line)).await?;
        created.insert(x.line, id);
        ids.push(id);
        *per.entry(int(&d, "assignee_id")).or_default() += 1;
    }
    let pid = oi(&a.project, "id");
    let in_project = if pid.is_some() { format!(" trong dự án {}", st(&a.project, "name")) } else { String::new() };
    for (uid, n) in per {
        let link = match pid {
            Some(p) => format!("/tasks/projects/{p}?view=list"),
            None => "/tasks?scope=mine".to_string(),
        };
        let head = format!("{} giao cho bạn {n} công việc{in_project}", cx.name);
        cx.notify(&[uid], "task.assigned", &head, None, &link, None).await?;
    }
    if let Some(p) = pid {
        cx.proj_hist(p, "import", &format!("nhập {} công việc từ Excel", ids.len())).await?;
    }
    let summary = format!("Nhập {} công việc từ Excel{}", ids.len(), if pid.is_some() { format!(" vào dự án {}", st(&a.project, "name")) } else { String::new() });
    cx.audit("task.import", "task", None, &summary, Some(json!({ "project_id": pid, "count": ids.len(), "skipped": total - ids.len() }))).await?;
    let out = json!({ "created": ids.len(), "skipped": total - ids.len(), "ids": ids });
    cx.done(out).await
}

async fn import_template(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let pid = qi(&q, "project_id").filter(|x| *x > 0);
    if let Some(p) = pid {
        let project = cx.project(p).await?;
        if project.is_null() || !cx.can_view_project(&project).await? {
            return Err(not_found("Không tìm thấy dự án"));
        }
    }
    let fields: Vec<Value> = match pid {
        Some(p) => cx.fields_of(p).await?.into_iter().filter(|x| !matches!(st(x, "type"), "heading" | "file")).collect(),
        None => vec![],
    };
    let mut heads: Vec<String> = HEADERS.iter().filter(|x| x.0 != "section" || pid.is_some()).map(|x| x.1.to_string()).collect();
    heads.extend(fields.iter().map(|x| format!("{}{}", st(x, "name"), if flag(x, "required") { " (*)" } else { "" })));
    let me = cx.user.username.clone();
    let day = dates::vn(&cx.today());
    let ex1: &[(&str, &str)] = &[
        ("Tên công việc (*)", "Lập hồ sơ mời thầu gói thầu tư vấn"), ("Người chủ trì (tên đăng nhập) (*)", &me), ("Ngày bắt đầu", &day),
        ("Hạn hoàn thành", &day), ("Ưu tiên", "Cao"), ("Mô tả", "Theo kế hoạch lựa chọn nhà thầu được duyệt"),
        ("Thời lượng định mức (giờ)", "16"), ("Quan trọng", "x"), ("Các bước thực hiện", "Dự thảo; Trình duyệt"),
    ];
    let ex2: &[(&str, &str)] = &[
        ("Tên công việc (*)", "Dự thảo tờ trình phê duyệt hồ sơ mời thầu"), ("Việc cha", "Lập hồ sơ mời thầu gói thầu tư vấn"),
        ("Người chủ trì (tên đăng nhập) (*)", &me), ("Hạn hoàn thành", &day), ("Ưu tiên", "Bình thường"),
    ];
    let row = |ex: &[(&str, &str)]| heads.iter().map(|h| json!(ex.iter().find(|x| x.0 == h).map_or("", |x| x.1))).collect::<Vec<_>>();
    let main = vec![heads.iter().map(|h| json!(h)).collect::<Vec<_>>(), row(ex1), row(ex2)];
    let code = cx.code_of(123);
    let mut guide: Vec<Vec<Value>> = [
        ("Cột", "Hướng dẫn".to_string()),
        ("Tên công việc (*)", "Bắt buộc, tối đa 500 ký tự.".into()),
        ("Việc cha", format!("Để trống nếu là công việc chính. Việc con: ghi đúng tên một dòng khác trong tệp, hoặc mã công việc đã có (VD {code}).")),
        ("Người chủ trì (tên đăng nhập) (*)", "Tên đăng nhập của người chủ trì (xem trang Người dùng).".into()),
        ("Người phối hợp, Người theo dõi", "Nhiều tên đăng nhập cách nhau bằng dấu phẩy.".into()),
        ("Ngày bắt đầu, Hạn hoàn thành", "Định dạng dd/mm/yyyy, có thể kèm giờ hh:mm. Hạn không ghi giờ được hiểu là 17:00.".into()),
        ("Ưu tiên", "Thấp, Bình thường, Cao, Khẩn (để trống: Bình thường).".into()),
        ("Nhóm việc", "Tên nhóm việc đã có trong dự án (chỉ khi nhập vào dự án).".into()),
        ("Thời lượng định mức (giờ)", "Số giờ dự kiến để hoàn thành.".into()),
        ("Nhãn", "Tên các nhãn đã có, cách nhau bằng dấu phẩy.".into()),
        ("Khẩn cấp, Quan trọng", "Ghi x hoặc Có để đánh dấu.".into()),
        ("Các bước thực hiện", "Các bước cách nhau bằng dấu chấm phẩy hoặc xuống dòng trong ô.".into()),
        ("Duyệt kết quả", "Ghi Không nếu không cần người giao duyệt kết quả (mặc định: cần duyệt).".into()),
    ]
    .into_iter()
    .map(|(a, b)| vec![json!(a), json!(b)])
    .collect();
    for x in &fields {
        let options = super::service::str_list(&x["options"]);
        let mut text = format!("Trường tùy chỉnh của dự án ({})", field_type_text(st(x, "type")));
        if !options.is_empty() {
            text.push_str(&format!(": {}", options.join(", ")));
        }
        if st(x, "type") == "user" {
            text.push_str(": ghi tên đăng nhập");
        }
        if flag(x, "required") {
            text.push_str(". Bắt buộc khi trường được hiển thị.");
        }
        guide.push(vec![x["name"].clone(), json!(text)]);
    }
    let mut people = vec![vec![json!("Tên đăng nhập"), json!("Họ và tên"), json!("Phòng")]];
    for r in cx.all("SELECT u.username, u.full_name, d.name AS dept FROM users u LEFT JOIN departments d ON d.id = u.department_id \
                     WHERE u.status = 'active' AND u.deleted_at IS NULL AND u.username <> 'admin' ORDER BY d.sort_order, u.sort_order, u.full_name", json!([])).await?
    {
        people.push(vec![r["username"].clone(), r["full_name"].clone(), r["dept"].clone()]);
    }
    let name = match pid {
        Some(p) => format!("mau-nhap-cong-viec-du-an-{p}.xlsx"),
        None => "mau-nhap-cong-viec.xlsx".into(),
    };
    Ok(xlsx::download(&name, &[
        xlsx::Sheet { name: "Công việc".into(), rows: main },
        xlsx::Sheet { name: "Hướng dẫn".into(), rows: guide },
        xlsx::Sheet { name: "Người dùng".into(), rows: people },
    ]))
}

// ── NHÂN VIÊN CỦA TÔI · MA TRẬN · THỜI LƯỢNG · GANTT ────────────────────────
async fn team(State(s): State<AppState>, AuthUser(u): AuthUser) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let week = cx.value("SELECT datetime('now','localtime','+7 days')", json!([])).await?;
    let now = cx.now.clone();
    let month = now.get(..7).unwrap_or("").to_string();
    let me = cx.user.id;
    let mut members = cx.all(
        "SELECT u.id, u.full_name, u.title, u.department_id, d.name AS department_name, \
          SUM(CASE WHEN t.status = 'todo' THEN 1 ELSE 0 END) AS todo, SUM(CASE WHEN t.status = 'doing' THEN 1 ELSE 0 END) AS doing, \
          SUM(CASE WHEN t.status = 'review' THEN 1 ELSE 0 END) AS review, \
          SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date < ? THEN 1 ELSE 0 END) AS overdue, \
          SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date >= ? AND t.due_date <= ? THEN 1 ELSE 0 END) AS due_week, \
          SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 7) = ? THEN 1 ELSE 0 END) AS done_month, \
          SUM(CASE WHEN t.status IN ('todo','doing','review') THEN COALESCE(t.estimated_hours, 0) ELSE 0 END) AS open_hours \
         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN tasks t ON t.assignee_id = u.id AND t.deleted_at IS NULL \
         WHERE u.manager_id = ? AND u.id <> ? AND u.deleted_at IS NULL AND u.status = 'active' \
         GROUP BY u.id ORDER BY d.sort_order, u.sort_order, u.full_name",
        json!([now, now, week, month, me, me])).await?;
    for m in &mut members {
        m["open"] = json!(int(m, "todo") + int(m, "doing") + int(m, "review"));
    }
    Ok(Json(json!({ "members": members })).into_response())
}

async fn matrix(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let scope = qs(&q, "scope").filter(|x| ["mine", "assigned", "team", "dept", "involved", "all"].contains(x)).unwrap_or("mine");
    if scope == "all" && !cx.user.can(PERM_VIEW_ALL) {
        return Err(forbidden("Bạn không có quyền xem toàn cơ quan"));
    }
    let mut lq = HashMap::from([("status".to_string(), "open".to_string()), ("include_sub".to_string(), "1".to_string())]);
    if scope != "all" {
        lq.insert("scope".into(), scope.into());
    }
    for k in ["project_id", "label_id"] {
        if let Some(v) = qs(&q, k) {
            lq.insert(k.into(), v.into());
        }
    }
    let (w, p) = cx.list_where(&lq).await?;
    let rows = cx.list_rows(&format!("{w} ORDER BY COALESCE(t.due_date, '9999'), t.id DESC LIMIT 2000"), p).await?;
    let total = rows.len();
    let mut quad: [Vec<Value>; 4] = Default::default();
    for t in rows {
        let k = match (flag(&t, "is_urgent"), flag(&t, "is_important")) {
            (true, true) => 0,
            (false, true) => 1,
            (true, false) => 2,
            _ => 3,
        };
        quad[k].push(t);
    }
    let names = ["do", "plan", "delegate", "later"];
    let counts: Map<String, Value> = names.iter().zip(&quad).map(|(n, v)| (n.to_string(), json!(v.len()))).collect();
    let quadrants: Map<String, Value> = names.iter().zip(quad).map(|(n, mut v)| {
        v.truncate(100);
        (n.to_string(), json!(v))
    }).collect();
    Ok(Json(json!({ "scope": scope, "counts": counts, "quadrants": quadrants, "total": total })).into_response())
}

async fn hours_report(State(s): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let today = cx.today();
    let from = qs(&q, "from").filter(|d| dates::parse(d).is_some() && d.len() == 10).map(str::to_string).unwrap_or_else(|| format!("{}-01", &today[..7]));
    let to = qs(&q, "to").filter(|d| dates::parse(d).is_some() && d.len() == 10).map(str::to_string).unwrap_or_else(|| dates::month_end(&today));
    if to < from {
        return Err(bad("Khoảng ngày không hợp lệ"));
    }
    let can_all = cx.user.can(PERM_REPORT) || cx.user.can(PERM_VIEW_ALL);
    let mut depts = (!can_all).then(|| cx.user.managed_dept_ids.clone());
    let chosen = qi(&q, "department_id");
    if let Some(d) = chosen {
        if !can_all && !cx.user.managed_dept_ids.contains(&d) {
            return Err(forbidden("Bạn không có quyền xem báo cáo phòng này"));
        }
        depts = Some(vec![d]);
    }
    let me = cx.user.id;
    let mut cond = String::new();
    let mut args: Vec<Value> = vec![];
    if let Some(d) = &depts {
        let mut parts = vec![];
        if !d.is_empty() {
            parts.push(format!("u.department_id IN ({})", marks(d.len())));
            args.extend(d.iter().map(|x| json!(x)));
        }
        if chosen.is_none() {
            parts.push(format!("u.id = {me} OR u.id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = {me})"));
        }
        cond = format!("AND ({})", if parts.is_empty() { "0".to_string() } else { parts.join(" OR ") });
    }
    let sql = format!(
        "SELECT u.id, u.full_name, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id \
         WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' {cond} ORDER BY d.sort_order, u.sort_order, u.full_name"
    );
    let users = cx.all(&sql, Value::Array(args)).await?;
    let cfg = cx.config().await?;
    let days = dates::Calendar::load(&mut cx).await?.count(&from, &to);
    let per_day = cfg["hours_per_day"].as_f64().unwrap_or(8.0);
    let capacity = days as f64 * per_day;
    let round1 = |x: f64| (x * 10.0).round() / 10.0;
    let mut rows = vec![];
    for mut user in users {
        let ts = cx.all(
            "SELECT status, estimated_hours, due_date FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' \
             AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?",
            json!([user["id"], from, to])).await?;
        let sum = |p: &dyn Fn(&Value) -> bool| round1(ts.iter().filter(|t| p(t)).map(|t| t["estimated_hours"].as_f64().unwrap_or(0.0)).sum());
        let total = sum(&|_| true);
        user["tasks"] = json!(ts.len());
        user["with_estimate"] = json!(ts.iter().filter(|t| !t["estimated_hours"].is_null()).count());
        user["hours_total"] = json!(total);
        user["hours_done"] = json!(sum(&|t| st(t, "status") == "done"));
        user["hours_open"] = json!(sum(&|t| st(t, "status") != "done"));
        user["hours_overdue"] = json!(sum(&|t| is_active_work(st(t, "status")) && st(t, "due_date") < cx.now.as_str()));
        user["load_pct"] = json!((capacity > 0.0).then(|| round1(total / capacity * 100.0)));
        rows.push(user);
    }
    if let Some(fmt @ ("csv" | "xlsx")) = qs(&q, "format") {
        let cols = [
            ("Họ và tên", "full_name"), ("Phòng", "department_name"), ("Số việc (hạn trong kỳ)", "tasks"), ("Số việc có định mức", "with_estimate"),
            ("Tổng giờ định mức", "hours_total"), ("Giờ đã hoàn thành", "hours_done"), ("Giờ chưa hoàn thành", "hours_open"),
            ("Giờ quá hạn", "hours_overdue"), ("Mức tải so với giờ làm việc (%)", "load_pct"),
        ];
        let mut table = vec![cols.iter().map(|c| json!(c.0)).collect::<Vec<_>>()];
        table.extend(rows.iter().map(|r| cols.iter().map(|c| r[c.1].clone()).collect()));
        return Ok(xlsx::table(&format!("thoi-luong-dinh-muc-{from}-{to}"), table, fmt == "xlsx"));
    }
    Ok(Json(json!({ "from": from, "to": to, "working_days": days, "hours_per_day": cfg["hours_per_day"], "capacity": capacity, "rows": rows })).into_response())
}

async fn export_gantt(State(s): State<AppState>, AuthUser(u): AuthUser, Query(mut q): Q) -> R {
    let mut cx = Cx::read(&s, u).await?;
    q.insert("include_sub".into(), "1".into());
    if qs(&q, "project_id").is_some() {
        let p = cx.project(qi(&q, "project_id").unwrap_or(0)).await?;
        if p.is_null() || !cx.can_view_project(&p).await? {
            return Err(not_found("Không tìm thấy dự án"));
        }
    }
    let (w, p) = cx.list_where(&q).await?;
    let rows = cx.list_rows(&format!(
        "{w} ORDER BY COALESCE(t.project_id, 0), COALESCE(t.parent_id, t.id), t.parent_id IS NOT NULL, COALESCE(t.start_date, substr(t.created_at, 1, 10)), t.id LIMIT 3000"
    ), p).await?;
    let ids: Vec<i64> = rows.iter().map(|t| int(t, "id")).collect();
    let deps = cx.deps_for_ids(&ids).await?;
    let mut table: Vec<Vec<Value>> = vec![[
        "Mã", "Công việc", "Việc cha", "Dự án", "Nhóm việc", "Người chủ trì", "Ngày bắt đầu", "Ngày kết thúc (hạn)", "Số ngày", "Tiến độ (%)",
        "Trạng thái", "Phụ thuộc (công việc trước)", "Thời lượng định mức (giờ)",
    ]
    .iter()
    .map(|s| json!(s))
    .collect()];
    for t in &rows {
        let start = os(t, "start_date").or_else(|| st(t, "created_at").get(..10)).unwrap_or("").to_string();
        let due = os(t, "due_date");
        let preds: Vec<String> = deps
            .iter()
            .filter(|d| int(d, "successor_id") == int(t, "id"))
            .map(|d| {
                let lag = int(d, "lag_days");
                let lag = if lag != 0 { format!("{}{lag} ngày", if lag > 0 { "+" } else { "" }) } else { String::new() };
                format!("{} ({}{lag})", st(d, "predecessor_code"), st(d, "type"))
            })
            .collect();
        table.push(vec![
            t["code"].clone(),
            json!(if oi(t, "parent_id").is_some() { format!("    {}", st(t, "title")) } else { st(t, "title").to_string() }),
            json!(oi(t, "parent_id").map(|p| cx.code_of(p)).unwrap_or_default()),
            t["project_name"].clone(), t["section_name"].clone(), t["assignee_name"].clone(), json!(dates::vn(&start)),
            json!(due.map(dates::vn).unwrap_or_default()),
            json!(due.map(|d| dates::diff(&start, d) + 1)),
            if st(t, "status") == "done" { json!(100) } else { t["progress"].clone() },
            json!(if flag(t, "overdue") { "Quá hạn" } else { status_text(st(t, "status")) }),
            json!(preds.join(", ")), t["estimated_hours"].clone(),
        ]);
    }
    let mut sheets = vec![xlsx::Sheet { name: "Gantt".into(), rows: table }];
    let mut projects: Vec<i64> = rows.iter().filter_map(|t| oi(t, "project_id")).collect();
    projects.sort_unstable();
    projects.dedup();
    if !projects.is_empty() {
        let sql = format!(
            "SELECT m.*, p.name AS project_name FROM task_milestones m JOIN task_projects p ON p.id = m.project_id \
             WHERE m.deleted_at IS NULL AND m.project_id IN ({}) ORDER BY m.date",
            marks(projects.len())
        );
        let mut ms = vec![["Dự án", "Mốc", "Ngày", "Trạng thái", "Ghi chú"].iter().map(|s| json!(s)).collect::<Vec<_>>()];
        for m in cx.all(&sql, json!(projects)).await? {
            ms.push(vec![m["project_name"].clone(), m["name"].clone(), json!(dates::vn(st(&m, "date"))), json!(super::project::milestone_text(st(&m, "status"))), m["description"].clone()]);
        }
        sheets.push(xlsx::Sheet { name: "Mốc dự án".into(), rows: ms });
    }
    Ok(xlsx::download(&format!("gantt-cong-viec-{}.xlsx", cx.today()), &sheets))
}
