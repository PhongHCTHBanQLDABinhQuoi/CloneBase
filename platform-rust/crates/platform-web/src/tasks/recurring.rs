//! Công việc lặp lại (port `recurring.js`). Lịch chạy định kỳ vẫn do tiến trình Node đảm nhiệm
//! (dùng chung CSDL); tại đây chỉ sinh việc khi người dùng tạo/sửa/chạy ngay. Mỗi kỳ đúng một việc.

use super::core::{body, Body};
use super::cx::{bad, flag, forbidden, ids_of, int, not_found, oi, os, st, Cx, R};
use super::input::{f, validate, F, K};
use super::service::PRIORITIES;
use super::{dates, PERM_CREATE, PERM_VIEW_ALL};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use serde_json::{json, Value};
use time::Duration;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/tasks/recurring", get(list).post(create))
        .route("/api/tasks/recurring/{rid}", put(update).delete(remove))
        .route("/api/tasks/recurring/{rid}/toggle", post(toggle))
        .route("/api/tasks/recurring/{rid}/run", post(run_now))
}

struct Period {
    key: String,
    start: String,
    end: String,
    label: String,
}

/// Kỳ chứa ngày `base`.
fn period_of(rec: &Value, base: &str) -> Period {
    let d = dates::parse(base).unwrap_or(time::Date::MIN);
    let (y, m) = (d.year(), u8::from(d.month()));
    let dom = oi(rec, "day_of_month").filter(|x| *x > 0).unwrap_or(1).min(31) as u8;
    let ymd = dates::ymd;
    let add = |d: time::Date, n: i64| d.checked_add(Duration::days(n)).unwrap_or(d);
    match st(rec, "frequency") {
        "weekly" => {
            let monday = add(d, -i64::from(d.weekday().number_days_from_monday()));
            let start = add(monday, (oi(rec, "weekday").unwrap_or(1) + 6).rem_euclid(7));
            let end = add(monday, 6);
            let jan1 = dates::date(monday.year(), 1, 1);
            let week = ((monday - jan1).whole_days() as f64 + f64::from(jan1.weekday().number_days_from_monday()) + 1.0) / 7.0;
            Period {
                key: format!("W{}-{:02}", monday.year(), week.ceil() as i64),
                start: ymd(start),
                end: ymd(end),
                label: format!("Tuần {:02}/{:02}–{:02}/{:02}/{}", monday.day(), u8::from(monday.month()), end.day(), u8::from(end.month()), end.year()),
            }
        }
        "monthly" => Period {
            key: format!("M{y}-{m:02}"),
            start: ymd(dates::date(y, m, dom)),
            end: ymd(dates::date(y, m, 31)),
            label: format!("Tháng {m:02}/{y}"),
        },
        "quarterly" => {
            let q = (m - 1) / 3;
            Period {
                key: format!("Q{y}-{}", q + 1),
                start: ymd(dates::date(y, q * 3 + 1, dom)),
                end: ymd(dates::date(y, q * 3 + 3, 31)),
                label: format!("Quý {}/{y}", ["I", "II", "III", "IV"][usize::from(q.min(3))]),
            }
        }
        _ => {
            let month = oi(rec, "month_of_year").filter(|x| (1..=12).contains(x)).unwrap_or(1) as u8;
            Period { key: format!("Y{y}"), start: ymd(dates::date(y, month, dom)), end: format!("{y}-12-31"), label: format!("Năm {y}") }
        }
    }
}
fn next_period(rec: &Value, p: &Period) -> Period {
    period_of(rec, &dates::shift(&p.end, 1))
}
fn describe(rec: &Value) -> String {
    let day = oi(rec, "day_of_month").filter(|x| *x > 0).unwrap_or(1);
    match st(rec, "frequency") {
        "weekly" => {
            let names = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
            format!("Hằng tuần, {}", names[oi(rec, "weekday").unwrap_or(1).clamp(0, 6) as usize])
        }
        "monthly" => format!("Hằng tháng, ngày {day}"),
        "quarterly" => format!("Hằng quý, ngày {day} tháng đầu quý"),
        _ => format!("Hằng năm, ngày {day}/{}", oi(rec, "month_of_year").filter(|x| *x > 0).unwrap_or(1)),
    }
}
/// Kỳ đầu tiên chưa kết thúc tính từ ngày bắt đầu hiệu lực.
fn first_period(rec: &Value, today: &str) -> Period {
    let start = st(rec, "start_date");
    let start = if dates::parse(start).is_some() { start } else { today };
    let mut p = period_of(rec, start);
    if p.start.as_str() < start {
        p = next_period(rec, &p);
    }
    for _ in 0..6000 {
        if p.end.as_str() >= today {
            break;
        }
        p = next_period(rec, &p);
    }
    p
}
/// Ngày tạo của kỳ = ngày bắt đầu kỳ − số ngày tạo trước.
fn run_date(rec: &Value, p: &Period) -> String {
    dates::shift(&p.start, -int(rec, "create_days_before"))
}
async fn done_period(cx: &mut Cx, rec: i64, key: &str) -> R<bool> {
    cx.exists("SELECT 1 FROM task_recurrence_runs WHERE recurrence_id = ? AND period_key = ?", json!([rec, key])).await
}
async fn next_run(cx: &mut Cx, rec: &Value, from: Option<Period>) -> R<Option<String>> {
    let today = cx.today();
    let mut p = from.unwrap_or_else(|| first_period(rec, &today));
    for _ in 0..60 {
        if !done_period(cx, int(rec, "id"), &p.key).await? {
            break;
        }
        p = next_period(rec, &p);
    }
    Ok(if os(rec, "end_date").is_some_and(|e| p.start.as_str() > e) { None } else { Some(run_date(rec, &p)) })
}
async fn due_of(cx: &mut Cx, rec: &Value, p: &Period) -> R<String> {
    let cal = dates::Calendar::load(cx).await?;
    let days = int(rec, "due_days").clamp(0, 365);
    let mut due = if st(rec, "due_rule") == "days_after" && days > 0 { cal.add_working_days(&p.start, days) } else { p.end.clone() };
    // Hạn rơi vào ngày nghỉ → lùi về ngày làm việc gần nhất (không trước ngày bắt đầu).
    for _ in 0..60 {
        if due <= p.start || dates::parse(&due).is_none_or(|d| cal.is_working(d)) {
            break;
        }
        due = dates::shift(&due, -1);
    }
    Ok(format!("{due} 17:00:00"))
}
/// Sinh công việc cho kỳ `p` (nếu chưa có). Việc được tạo dưới danh nghĩa và quyền của chủ mẫu.
async fn generate(cx: &mut Cx, rec: &Value, p: &Period) -> R<Option<i64>> {
    let rid = int(rec, "id");
    if done_period(cx, rid, &p.key).await? {
        return Ok(None);
    }
    let owner = int(rec, "created_by");
    let Some(assigner) = platform_core::rbac::load_user(cx.pool(), owner).await? else { return Ok(None) };
    let name = cx.name_of(owner).await?;
    if !cx.exists("SELECT 1 FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", json!([int(rec, "assignee_id")])).await? {
        return Ok(None);
    }
    let list = |k: &str| serde_json::from_str::<Value>(st(rec, k)).unwrap_or_else(|_| json!([]));
    // Nhóm việc của mẫu chỉ dùng khi còn thuộc đúng dự án của mẫu (mẫu cũ có thể ghi nhóm việc lệch dự án).
    let (rec_project, rec_section) = (id_of(&rec["project_id"]), id_of(&rec["section_id"]));
    let section = match (rec_project, rec_section) {
        (Some(pid), Some(sec)) if cx.exists("SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?", json!([sec, pid])).await? => Some(sec),
        _ => None,
    };
    let title = if flag(rec, "title_suffix") { format!("{} ({})", st(rec, "title"), p.label) } else { st(rec, "title").to_string() };
    let data = json!({
        "title": title, "description": rec["description"], "expected_output": rec["expected_output"], "assignee_id": rec["assignee_id"],
        "collaborators": list("collaborators"), "followers": list("followers"), "priority": rec["priority"], "start_date": p.start,
        "due_date": due_of(cx, rec, p).await?, "project_id": rec["project_id"], "section_id": section,
        "require_approval": i64::from(flag(rec, "require_approval")), "source_type": "recurring", "source_id": rid,
    });
    let checklist = super::service::str_list(&list("checklist"));
    let me = std::mem::replace(&mut cx.user, assigner);
    let my_name = std::mem::replace(&mut cx.name, name);
    cx.run("SAVEPOINT recur", json!([])).await?;
    let mark = cx.pending_len();
    let res = cx.create_task(&data, &checklist, &[], false, false).await;
    let out = match res {
        Ok(id) => {
            cx.run("INSERT INTO task_recurrence_runs (recurrence_id, period_key, task_id, created_at) VALUES (?, ?, ?, ?)", json!([rid, p.key, id, cx.now])).await?;
            cx.hist(id, "recurring", &format!("tạo tự động từ công việc lặp lại ({})", describe(rec))).await?;
            cx.run("RELEASE recur", json!([])).await?;
            cx.run("UPDATE task_recurrences SET last_run_at = ?, run_count = run_count + 1 WHERE id = ?", json!([cx.now, rid])).await?;
            Some(id)
        }
        Err(e) => {
            // Chủ mẫu mất quyền, dự án đóng…: bỏ qua kỳ này, không chặn thao tác.
            tracing::warn!("tasks: việc lặp #{rid}: {}", e.1);
            cx.run("ROLLBACK TO recur", json!([])).await?;
            cx.run("RELEASE recur", json!([])).await?;
            cx.truncate_pending(mark);
            None
        }
    };
    cx.user = me;
    cx.name = my_name;
    Ok(out)
}
/// Sinh các kỳ đến hạn của một mẫu; trả số việc đã tạo.
async fn run_due(cx: &mut Cx, rid: i64) -> R<i64> {
    let today = cx.today();
    let rec = cx
        .one("SELECT * FROM task_recurrences WHERE id = ? AND deleted_at IS NULL AND active = 1 AND next_run IS NOT NULL AND next_run <= ?", json!([rid, today]))
        .await?;
    if rec.is_null() {
        return Ok(0);
    }
    let mut p = first_period(&rec, &today);
    let mut created = 0;
    for _ in 0..12 {
        if run_date(&rec, &p) > today || os(&rec, "end_date").is_some_and(|e| p.start.as_str() > e) {
            break;
        }
        created += i64::from(generate(cx, &rec, &p).await?.is_some());
        p = next_period(&rec, &p);
    }
    let next = next_run(cx, &rec, Some(p)).await?;
    cx.run("UPDATE task_recurrences SET next_run = ? WHERE id = ?", json!([next, rid])).await?;
    Ok(created)
}

const SCHEMA: &[F] = &[
    f("title", K::Str, "Tên công việc").req().max(500),
    f("description", K::Str, "Mô tả").max(20000),
    f("expected_output", K::Str, "Sản phẩm đầu ra").max(2000),
    f("collaborators", K::Ints, "Người phối hợp"),
    f("followers", K::Ints, "Người theo dõi"),
    f("checklist", K::Arr, "Các bước"),
    f("project_id", K::Int, "Dự án"),
    f("section_id", K::Int, "Nhóm việc"),
    f("priority", K::Enum(PRIORITIES), "Mức ưu tiên"),
    f("require_approval", K::Bool, "Cần duyệt"),
    f("frequency", K::Enum(&["weekly", "monthly", "quarterly", "yearly"]), "Chu kỳ").req(),
    f("weekday", K::Int, "Thứ").range(0, 6),
    f("day_of_month", K::Int, "Ngày trong tháng").range(1, 31),
    f("month_of_year", K::Int, "Tháng").range(1, 12),
    f("due_rule", K::Enum(&["period_end", "days_after"]), "Cách tính hạn"),
    f("due_days", K::Int, "Số ngày").range(1, 365),
    f("create_days_before", K::Int, "Tạo trước").range(0, 30),
    f("title_suffix", K::Bool, "Gắn kỳ vào tên"),
    f("start_date", K::Date, "Ngày bắt đầu"),
    f("end_date", K::Date, "Ngày kết thúc"),
    f("assignee_id", K::Int, "Người chủ trì"),
];
const NOT_NULL: &[&str] = &["priority", "require_approval", "frequency", "due_rule", "create_days_before", "title_suffix", "start_date", "assignee_id", "title"];

/// Id khác 0 (0/null = không chọn, như phép thử truthy bên Node).
fn id_of(v: &Value) -> Option<i64> {
    v.as_i64().filter(|x| *x != 0)
}
/// Dự án sau khi sửa và việc dự án có đổi không. `sent` = giá trị `project_id` trong yêu cầu (None = không gửi).
fn project_change(sent: Option<&Value>, old: Option<i64>) -> (Option<i64>, bool) {
    match sent {
        Some(v) => (id_of(v), id_of(v) != old),
        None => (old, false),
    }
}
/// Dự án gắn vào việc lặp lại phải là dự án người thao tác xem được; nhóm việc phải thuộc đúng dự án đó.
async fn check_place(cx: &mut Cx, project: Option<i64>, section: Option<i64>, check_project: bool) -> R<()> {
    if let (true, Some(pid)) = (check_project, project) {
        let p = cx.project(pid).await?;
        if !cx.can_view_project(&p).await? {
            return Err(forbidden("Bạn không thuộc dự án này"));
        }
    }
    if section.is_some() && !cx.exists("SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?", json!([section, project.unwrap_or(-1)])).await? {
        return Err(bad("Nhóm việc không thuộc dự án của công việc"));
    }
    Ok(())
}
fn can_manage(cx: &Cx, row: &Value) -> bool {
    oi(row, "created_by") == Some(cx.user.id) || cx.user.is_admin
}
fn json_text(v: &Value) -> Value {
    json!(if v.is_null() { "[]".to_string() } else { v.to_string() })
}

async fn list(State(s): State<AppState>, AuthUser(u): AuthUser) -> R {
    let mut cx = Cx::read(&s, u).await?;
    let rows = cx
        .all(
            "SELECT tr.*, a.full_name AS assignee_name, c.full_name AS creator_name, p.name AS project_name \
             FROM task_recurrences tr LEFT JOIN users a ON a.id = tr.assignee_id LEFT JOIN users c ON c.id = tr.created_by \
             LEFT JOIN task_projects p ON p.id = tr.project_id WHERE tr.deleted_at IS NULL ORDER BY tr.active DESC, c.full_name, tr.title",
            json!([]),
        )
        .await?;
    let today = cx.today();
    let mut out = vec![];
    // Tên dự án chỉ trả cho người xem được dự án đó (dự án đã xóa mềm vẫn xét theo quyền cũ).
    let mut seen: std::collections::HashMap<i64, bool> = std::collections::HashMap::new();
    for mut row in rows {
        let manage = can_manage(&cx, &row);
        let assignee = int(&row, "assignee_id");
        let view = manage || assignee == cx.user.id || cx.user.direct_report_ids.contains(&assignee) || cx.user.can(PERM_VIEW_ALL);
        if !view {
            continue;
        }
        let shown = match id_of(&row["project_id"]) {
            Some(pid) => match seen.get(&pid) {
                Some(v) => *v,
                None => {
                    let p = cx.one("SELECT * FROM task_projects WHERE id = ?", json!([pid])).await?;
                    let v = cx.can_view_project(&p).await?;
                    seen.insert(pid, v);
                    v
                }
            },
            None => false,
        };
        if !shown {
            row["project_name"] = Value::Null;
        }
        row["rule_text"] = json!(describe(&row));
        row["current_period"] = json!(first_period(&row, &today).label);
        for k in ["collaborators", "followers", "checklist"] {
            let v: Value = serde_json::from_str(st(&row, k)).unwrap_or_else(|_| json!([]));
            row[k] = v;
        }
        row["last_task_id"] = cx.value("SELECT task_id FROM task_recurrence_runs WHERE recurrence_id = ? ORDER BY created_at DESC LIMIT 1", json!([row["id"]])).await?;
        row["can_manage"] = json!(manage);
        out.push(row);
    }
    Ok(Json(out).into_response())
}

/// Tạo: nhiều người chủ trì → mỗi người một mẫu lặp lại.
async fn create(State(s): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    cx.require(PERM_CREATE)?;
    let mut data = validate(&raw, SCHEMA, false)?;
    let mut assignees = if raw["assignees"].is_array() { ids_of(&raw["assignees"]) } else { ids_of(&json!([raw["assignee_id"]])) };
    let mut seen = std::collections::HashSet::new();
    assignees.retain(|x| *x > 0 && seen.insert(*x));
    if assignees.is_empty() {
        return Err(bad("Cần chọn người chủ trì"));
    }
    if assignees.len() > 100 {
        return Err(bad("Tối đa 100 người chủ trì"));
    }
    let (project, section) = (data.get("project_id").and_then(id_of), data.get("section_id").and_then(id_of));
    check_place(&mut cx, project, section, true).await?;
    data.retain(|k, v| !(v.is_null() && NOT_NULL.contains(&k.as_str())));
    let data = Value::Object(data);
    let (me, now, today) = (cx.user.id, cx.now.clone(), cx.today());
    let mut ids = vec![];
    for aid in &assignees {
        let mut row = data.as_object().cloned().unwrap_or_default();
        let collabs: Vec<i64> = ids_of(&data["collaborators"]).into_iter().filter(|x| x != aid).collect();
        let checklist: Vec<String> = super::service::str_list(&data["checklist"]).into_iter().filter(|x| !x.is_empty()).collect();
        for (k, v) in [
            ("assignee_id", json!(aid)),
            ("collaborators", json_text(&json!(collabs))),
            ("followers", json_text(&data["followers"])),
            ("checklist", json_text(&json!(checklist))),
            ("priority", json!(os(&data, "priority").unwrap_or("normal"))),
            ("require_approval", json!(i64::from(data["require_approval"] != json!(0)))),
            ("due_rule", json!(os(&data, "due_rule").unwrap_or("period_end"))),
            ("create_days_before", json!(int(&data, "create_days_before"))),
            ("title_suffix", json!(i64::from(data["title_suffix"] != json!(0)))),
            ("start_date", json!(os(&data, "start_date").unwrap_or(&today))),
            ("active", json!(1)),
            ("created_by", json!(me)),
            ("created_at", json!(now)),
            ("updated_at", json!(now)),
        ] {
            row.insert(k.into(), v);
        }
        if st(&data, "frequency") == "weekly" && data["weekday"].is_null() {
            row.insert("weekday".into(), json!(1));
        }
        let id = cx.insert("task_recurrences", Value::Object(row)).await?;
        let rec = cx.one("SELECT * FROM task_recurrences WHERE id = ?", json!([id])).await?;
        let next = next_run(&mut cx, &rec, None).await?;
        cx.run("UPDATE task_recurrences SET next_run = ? WHERE id = ?", json!([next, id])).await?;
        ids.push(id);
    }
    let mut created = 0;
    for id in &ids {
        created += run_due(&mut cx, *id).await?;
    }
    let summary = format!("Tạo việc lặp lại \"{}\" cho {} người", st(&data, "title"), ids.len());
    cx.audit("task_recurring.create", "task_recurrence", ids.first().copied(), &summary, None).await?;
    cx.done(json!({ "ids": ids, "created": created })).await
}

async fn load(cx: &mut Cx, rid: i64) -> R<Value> {
    let row = cx.one("SELECT * FROM task_recurrences WHERE id = ? AND deleted_at IS NULL", json!([rid])).await?;
    if row.is_null() {
        return Err(not_found("Không tìm thấy công việc lặp lại"));
    }
    if !can_manage(cx, &row) {
        return Err(forbidden("Chỉ người tạo được thay đổi công việc lặp lại"));
    }
    Ok(row)
}
async fn refresh_next(cx: &mut Cx, rid: i64) -> R<()> {
    let rec = cx.one("SELECT * FROM task_recurrences WHERE id = ?", json!([rid])).await?;
    let next = next_run(cx, &rec, None).await?;
    cx.run("UPDATE task_recurrences SET next_run = ? WHERE id = ?", json!([next, rid])).await?;
    Ok(())
}
async fn update(State(s): State<AppState>, AuthUser(u): AuthUser, Path(rid): Path<i64>, h: HeaderMap, b: Body) -> R {
    let raw = body(b);
    let mut cx = Cx::write(&s, u, &h).await?;
    let row = load(&mut cx, rid).await?;
    let mut data = validate(&raw, SCHEMA, true)?;
    data.retain(|k, v| !(v.is_null() && NOT_NULL.contains(&k.as_str())));
    // Đổi dự án: phải xem được dự án mới; nhóm việc phải thuộc dự án sau khi sửa (đổi dự án mà không gửi nhóm việc → bỏ nhóm việc cũ).
    let (project, project_changed) = project_change(data.get("project_id"), id_of(&row["project_id"]));
    check_place(&mut cx, project, data.get("section_id").and_then(id_of), project_changed).await?;
    let audit = Value::Object(data.clone());
    if project_changed && !data.contains_key("section_id") {
        data.insert("section_id".into(), Value::Null);
    }
    for k in ["collaborators", "followers", "checklist"] {
        if let Some(v) = data.get_mut(k) {
            *v = json_text(v);
        }
    }
    data.insert("updated_at".into(), json!(cx.now));
    cx.update("task_recurrences", rid, Value::Object(data)).await?;
    refresh_next(&mut cx, rid).await?;
    cx.audit("task_recurring.update", "task_recurrence", Some(rid), &format!("Sửa việc lặp lại \"{}\"", st(&row, "title")), Some(audit)).await?;
    let created = run_due(&mut cx, rid).await?;
    cx.done(json!({ "ok": true, "created": created })).await
}
async fn toggle(State(s): State<AppState>, AuthUser(u): AuthUser, Path(rid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let row = load(&mut cx, rid).await?;
    let active = i64::from(!flag(&row, "active"));
    let now = cx.now.clone();
    cx.update("task_recurrences", rid, json!({ "active": active, "updated_at": now })).await?;
    let mut created = 0;
    if active == 1 {
        refresh_next(&mut cx, rid).await?;
        created = run_due(&mut cx, rid).await?;
    }
    let (action, verb) = if active == 1 { ("task_recurring.resume", "Tiếp tục") } else { ("task_recurring.pause", "Tạm dừng") };
    cx.audit(action, "task_recurrence", Some(rid), &format!("{verb} việc lặp lại \"{}\"", st(&row, "title")), None).await?;
    cx.done(json!({ "ok": true, "active": active, "created": created })).await
}
/// Tạo ngay công việc của kỳ hiện tại (nếu chưa có).
async fn run_now(State(s): State<AppState>, AuthUser(u): AuthUser, Path(rid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let row = load(&mut cx, rid).await?;
    let p = first_period(&row, &cx.today());
    let id = generate(&mut cx, &row, &p).await?;
    refresh_next(&mut cx, rid).await?;
    cx.audit("task_recurring.run", "task_recurrence", Some(rid), &format!("Tạo ngay kỳ hiện tại của \"{}\"", st(&row, "title")), None).await?;
    let message = if id.is_some() { "Đã tạo công việc kỳ hiện tại" } else { "Kỳ hiện tại đã có công việc" };
    cx.done(json!({ "task_id": id, "message": message })).await
}
async fn remove(State(s): State<AppState>, AuthUser(u): AuthUser, Path(rid): Path<i64>, h: HeaderMap) -> R {
    let mut cx = Cx::write(&s, u, &h).await?;
    let row = load(&mut cx, rid).await?;
    let now = cx.now.clone();
    cx.update("task_recurrences", rid, json!({ "deleted_at": now, "active": 0 })).await?;
    cx.audit("task_recurring.delete", "task_recurrence", Some(rid), &format!("Xóa việc lặp lại \"{}\" (giữ các công việc đã tạo)", st(&row, "title")), None).await?;
    cx.done(json!({ "ok": true })).await
}

#[cfg(test)]
mod tests {
    use super::{id_of, project_change};
    use serde_json::json;

    #[test]
    fn id_khac_0_moi_tinh_la_co_chon() {
        assert_eq!(id_of(&json!(5)), Some(5));
        assert_eq!(id_of(&json!(0)), None);
        assert_eq!(id_of(&json!(null)), None);
        assert_eq!(id_of(&json!("5")), None);
    }

    #[test]
    fn doi_du_an_cua_viec_lap_lai() {
        // Không gửi project_id → giữ dự án cũ, không phải kiểm lại quyền.
        assert_eq!(project_change(None, Some(3)), (Some(3), false));
        assert_eq!(project_change(None, None), (None, false));
        // Gửi lại đúng dự án cũ → không đổi.
        assert_eq!(project_change(Some(&json!(3)), Some(3)), (Some(3), false));
        // Gửi dự án khác → đổi, phải kiểm quyền xem dự án mới.
        assert_eq!(project_change(Some(&json!(9)), Some(3)), (Some(9), true));
        assert_eq!(project_change(Some(&json!(9)), None), (Some(9), true));
        // Gửi null/0 → bỏ khỏi dự án.
        assert_eq!(project_change(Some(&json!(null)), Some(3)), (None, true));
        assert_eq!(project_change(Some(&json!(0)), None), (None, false));
    }
}
