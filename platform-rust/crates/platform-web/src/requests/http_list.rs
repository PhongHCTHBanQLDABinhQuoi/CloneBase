//! Danh sách, bộ đếm, thống kê, xuất CSV. `format=xlsx` chuyển Node (bộ dựng Excel).

use super::fields;
use super::flow::{self, STATUS};
use super::util::*;
use super::PERM_VIEW_ALL;
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Query, Request, State};
use axum::http::header;
use axum::response::IntoResponse;
use axum::Json;
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

type Qm = HashMap<String, String>;
type Out = R<axum::response::Response>;

const OVERDUE: &str = "r.status = 'pending' AND EXISTS (SELECT 1 FROM req_steps so WHERE so.id = r.current_step_id \
    AND so.status = 'pending' AND so.due_at IS NOT NULL AND so.due_at < ?)";

fn wants_xlsx(q: &Qm) -> bool {
    q.get("format").is_some_and(|v| v == "xlsx") || q.get("as").is_some_and(|v| v == "xlsx")
}

/// Điều kiện WHERE (bí danh `r`) + tham số, theo `listQuery` của Node.
async fn list_query(st: &AppState, user: &User, q: &Qm) -> R<(String, Vec<P>)> {
    let db = &st.pg;
    let uid = user.id;
    let get = |k: &str| q.get(k).map(String::as_str).filter(|s| !s.is_empty());
    let int = |k: &str| get(k).map(|s| s.parse::<i64>().unwrap_or(-1));
    let mut w = vec!["r.deleted_at IS NULL".to_string(), flow::visible_where(db, user).await];
    let mut p: Vec<P> = Vec::new();
    match get("scope").unwrap_or("") {
        "todo" => {
            let pr = principals_of(db, uid).await;
            let extra = if pr.is_empty() {
                String::new()
            } else {
                format!(" OR (r.requester_id <> {uid} AND a.user_id IN ({}))", flow::csv_ids(&pr))
            };
            w.push(format!(
                "r.status = 'pending' AND EXISTS (SELECT 1 FROM req_approvers a JOIN req_steps s ON s.id = a.step_id \
                 WHERE a.step_id = r.current_step_id AND a.status = 'pending' AND s.status = 'pending' AND (a.user_id = {uid}{extra}))"
            ));
        }
        "mine" => w.push(format!("r.requester_id = {uid}")),
        "follow" => w.push(format!("EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = {uid})")),
        "done" => w.push(format!(
            "EXISTS (SELECT 1 FROM req_approvers a WHERE a.request_id = r.id AND (a.user_id = {uid} OR a.acted_by = {uid}) \
             AND a.status IN ('approved','rejected','returned','forwarded','transferred'))"
        )),
        "dept" => w.push(if user.managed_dept_ids.is_empty() {
            "0".into()
        } else {
            format!("r.status <> 'draft' AND r.department_id IN ({})", flow::csv_ids(&user.managed_dept_ids))
        }),
        "all" => {
            if !user.can(PERM_VIEW_ALL) {
                return Err(forbid("Bạn không có quyền xem toàn bộ đề xuất"));
            }
            w.push("r.status <> 'draft'".into());
        }
        "overdue" => {
            w.push(OVERDUE.into());
            p.push(ps(now_ts()));
        }
        "starred" => w.push(format!("EXISTS (SELECT 1 FROM req_stars st WHERE st.request_id = r.id AND st.user_id = {uid})")),
        "draft" => w.push(format!("r.requester_id = {uid} AND r.status = 'draft'")),
        _ => {}
    }
    if get("overdue") == Some("1") && get("scope") != Some("overdue") {
        w.push(OVERDUE.into());
        p.push(ps(now_ts()));
    }
    for (k, cond) in [("type_id", "r.type_id = ?"), ("department_id", "r.department_id = ?"), ("requester_id", "r.requester_id = ?"),
        ("label_id", "EXISTS (SELECT 1 FROM req_request_labels rl WHERE rl.request_id = r.id AND rl.label_id = ?)")]
    {
        if let Some(n) = int(k) {
            w.push(cond.into());
            p.push(P::I(n));
        }
    }
    if let Some(c) = get("category") {
        w.push("r.type_id IN (SELECT id FROM req_types WHERE group_name = ?)".into());
        p.push(ps(c));
    }
    match get("status") {
        Some("open") => w.push("r.status IN ('draft','pending','returned')".into()),
        Some(s) if STATUS.iter().any(|(k, _)| *k == s) => {
            w.push("r.status = ?".into());
            p.push(ps(s));
        }
        _ => {}
    }
    for (k, op, t) in [("from", ">=", "00:00:00"), ("to", "<=", "23:59:59")] {
        if let Some(v) = get(k) {
            w.push(format!("COALESCE(r.submitted_at, r.created_at) {op} ?"));
            p.push(ps(format!("{} {t}", cut(v, 10))));
        }
    }
    if get("urgent") == Some("1") {
        w.push("r.urgent = 1".into());
    }
    if let Some(s) = get("q") {
        w.push("(r.title LIKE ? OR r.code LIKE ? OR r.counter_label LIKE ? OR r.data LIKE ?)".into());
        for _ in 0..4 {
            p.push(ps(format!("%{s}%")));
        }
    }
    let joined = w.iter().map(|x| format!("({x})")).collect::<Vec<_>>().join(" AND ");
    Ok((joined, p))
}

fn csv_cell(s: &str) -> String {
    let mut s = s.to_string();
    let plain_number = {
        let t = s.strip_prefix('-').unwrap_or(&s);
        !t.is_empty() && t.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',')
    };
    // Chống chèn công thức khi mở bằng Excel.
    if s.starts_with(['=', '+', '-', '@', '\t', '\r']) && !plain_number {
        s.insert(0, '\'');
    }
    if s.contains(['"', ',', '\n', '\r', ';']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}
fn send_csv(name: &str, head: &[String], rows: &[Vec<String>]) -> axum::response::Response {
    let line = |r: &[String]| r.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(",");
    let mut out = vec![line(head)];
    out.extend(rows.iter().map(|r| line(r)));
    (
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{name}")),
        ],
        format!("\u{feff}{}", out.join("\r\n")),
    )
        .into_response()
}
/// Xuất bảng từ các đối tượng JSON theo danh sách (tiêu đề, khóa).
fn csv_of(name: &str, cols: &[(&str, &str)], rows: &[Value]) -> axum::response::Response {
    let head: Vec<String> = cols.iter().map(|(l, _)| l.to_string()).collect();
    let body: Vec<Vec<String>> = rows.iter().map(|r| cols.iter().map(|(_, k)| as_str(&r[*k])).collect()).collect();
    send_csv(name, &head, &body)
}

pub(super) async fn list(State(st): State<AppState>, AuthUser(user): AuthUser, Query(q): Query<Qm>, req: Request) -> Out {
    if wants_xlsx(&q) {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let (w, p) = list_query(&st, &user, &q).await?;
    let limit = q.get("limit").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(1000).min(5000);
    let sql = format!(
        "SELECT r.id, r.code, r.counter_no, r.counter_label, r.title, r.type_id, r.type_name, r.requester_id, r.department_id, r.status, r.urgent, r.round, \
         r.submitted_at, r.decided_at, r.created_at, r.updated_at, r.current_step_id, r.decided_note, u.full_name AS requester_name, d.name AS department_name, \
         s.name AS step_name, s.step_no AS step_no, s.activated_at AS step_activated_at, s.due_at AS step_due_at, s.overdue_at AS step_overdue_at, \
         s.sla_hours AS step_sla_hours, s.mode AS step_mode, \
         (SELECT COUNT(*) FROM req_steps x WHERE x.request_id = r.id AND x.round = r.round AND x.status <> 'skipped') AS step_total, \
         (SELECT group_concat(a.user_id) FROM req_approvers a WHERE a.step_id = r.current_step_id AND a.status = 'pending') AS current_approver_ids, \
         (SELECT COUNT(*) FROM comments c WHERE c.entity = 'request' AND c.entity_id = r.id AND c.deleted_at IS NULL) AS comment_count, \
         (SELECT group_concat(rl.label_id) FROM req_request_labels rl WHERE rl.request_id = r.id) AS label_ids \
         FROM req_requests r LEFT JOIN users u ON u.id = r.requester_id LEFT JOIN departments d ON d.id = r.department_id \
         LEFT JOIN req_steps s ON s.id = r.current_step_id WHERE {w} \
         ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'returned' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, \
         r.urgent DESC, COALESCE(r.submitted_at, r.created_at) DESC, r.id DESC LIMIT {limit}"
    );
    let mut rows = all(&st.pg, &sql, &p).await;
    let now = now_ts();
    let stars: HashSet<i64> = ids(&st.pg, "SELECT request_id FROM req_stars WHERE user_id = ?", &[P::I(user.id)]).await.into_iter().collect();
    let pr = principals_of(&st.pg, user.id).await;
    let split = |v: &Value| -> Vec<i64> {
        match v {
            Value::String(s) => s.split(',').filter_map(|x| x.parse().ok()).collect(),
            x => x.as_i64().into_iter().collect(),
        }
    };
    for x in rows.iter_mut() {
        let cur = split(&x["current_approver_ids"]);
        let pending = vs(x, "status") == "pending";
        let due = vs(x, "step_due_at");
        let behalf: Vec<i64> = if pending && vi(x, "requester_id") != user.id && !cur.contains(&user.id) {
            cur.iter().copied().filter(|i| pr.contains(i)).collect()
        } else {
            vec![]
        };
        x["overdue"] = json!(pending && !due.is_empty() && due < now);
        x["starred"] = json!(stars.contains(&vi(x, "id")));
        x["can_act"] = json!(pending && (cur.contains(&user.id) || !behalf.is_empty()));
        x["on_behalf_ids"] = json!(behalf);
        x["label_ids"] = json!(split(&x["label_ids"]));
        x["current_approver_ids"] = json!(cur);
    }
    if q.get("format").is_some_and(|v| v == "csv") {
        return Ok(export_list(&st, &q, rows).await);
    }
    Ok(Json(Value::Array(rows)).into_response())
}

async fn export_list(st: &AppState, q: &Qm, rows: Vec<Value>) -> axum::response::Response {
    let db = &st.pg;
    let mut head: Vec<String> = ["Mã đề xuất", "Bộ đếm", "Loại đề xuất", "Tiêu đề", "Người đề xuất", "Phòng", "Trạng thái", "Khẩn", "Ngày gửi",
        "Bước hiện tại", "Người đang duyệt", "Hạn xử lý bước", "Quá hạn", "Ngày kết thúc", "Ý kiến / lý do"]
    .iter()
    .map(|s| s.to_string())
    .collect();
    // Lọc theo một loại → kèm các trường của biểu mẫu.
    let mut extra = Vec::new();
    if let Some(t) = match q.get("type_id").and_then(|s| s.parse().ok()) {
        Some(id) => flow::get_type(db, id).await,
        None => None,
    } {
        extra = jarr(&t, "fields").into_iter().filter(|f| vs(f, "type") != "title").collect();
    }
    head.extend(extra.iter().map(|f| vs(f, "label")));
    let mut body = Vec::new();
    for x in rows {
        let cur: Vec<i64> = uniq_ints(&x["current_approver_ids"]);
        let yes = |b: bool| if b { "Có".to_string() } else { String::new() };
        let mut line = vec![
            if vs(&x, "code").is_empty() { "Nháp".into() } else { vs(&x, "code") },
            vs(&x, "counter_label"),
            vs(&x, "type_name"),
            vs(&x, "title"),
            vs(&x, "requester_name"),
            vs(&x, "department_name"),
            flow::status_label(&vs(&x, "status")).to_string(),
            yes(truthy(&x["urgent"])),
            vs(&x, "submitted_at"),
            if vs(&x, "step_name").is_empty() { String::new() } else { format!("{}. {}", vi(&x, "step_no"), vs(&x, "step_name")) },
            names(db, &cur).await,
            if vs(&x, "status") == "pending" { vs(&x, "step_due_at") } else { String::new() },
            yes(truthy(&x["overdue"])),
            vs(&x, "decided_at"),
            vs(&x, "decided_note"),
        ];
        if !extra.is_empty() {
            let data = one(db, "SELECT data FROM req_requests WHERE id = ?", &[P::I(vi(&x, "id"))]).await.map(|r| jobj(&r, "data")).unwrap_or_default();
            for f in &extra {
                line.push(fields::format_value(db, f, data.get(&vs(f, "key")).unwrap_or(&Value::Null)).await);
            }
        }
        body.push(line);
    }
    send_csv(&format!("danh-sach-de-xuat-{}.csv", cut(&now_ts(), 10)), &head, &body)
}

pub(super) async fn counts(State(st): State<AppState>, AuthUser(user): AuthUser) -> Out {
    let mut out = Map::new();
    for (name, scope, status) in [("todo", "todo", ""), ("mine", "mine", "open"), ("follow", "follow", "pending"), ("dept", "dept", "pending"),
        ("overdue", "overdue", ""), ("starred", "starred", ""), ("draft", "draft", "")]
    {
        let q: Qm = [("scope".to_string(), scope.to_string()), ("status".to_string(), status.to_string())].into();
        let (w, p) = list_query(&st, &user, &q).await?;
        let n = value_i(&st.pg, &format!("SELECT COUNT(*) FROM req_requests r WHERE {w}"), &p).await;
        out.insert(name.into(), json!(n));
    }
    Ok(Json(Value::Object(out)).into_response())
}

fn range(q: &Qm) -> (String, String) {
    let today = cut(&now_ts(), 10);
    let get = |k: &str| q.get(k).filter(|s| !s.is_empty()).map(|s| cut(s, 10));
    (get("from").unwrap_or_else(|| format!("{}-01-01", cut(&today, 4))), get("to").unwrap_or(today))
}
async fn report_where(st: &AppState, user: &User, q: &Qm) -> R<(String, Vec<P>, String, String)> {
    let (from, to) = range(q);
    let mut m: Qm = [("from".into(), from.clone()), ("to".into(), to.clone())].into();
    for k in ["scope", "department_id"] {
        if let Some(v) = q.get(k) {
            m.insert(k.into(), v.clone());
        }
    }
    let (w, p) = list_query(st, user, &m).await?;
    Ok((w, p, from, to))
}
fn r1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}
fn rate(a: i64, b: i64) -> Value {
    if b > 0 {
        json!((a as f64 / b as f64 * 1000.0).round() / 10.0)
    } else {
        Value::Null
    }
}
/// Gom theo khóa, giữ thứ tự xuất hiện.
fn slot<'a>(list: &'a mut Vec<Value>, key: &str, id: &Value, init: impl FnOnce() -> Value) -> &'a mut Value {
    let i = match list.iter().position(|x| &x[key] == id) {
        Some(i) => i,
        None => {
            list.push(init());
            list.len() - 1
        }
    };
    &mut list[i]
}
fn add(o: &mut Value, k: &str, n: i64) {
    o[k] = json!(vi(o, k) + n);
}

pub(super) async fn report(State(st): State<AppState>, AuthUser(user): AuthUser, Query(q): Query<Qm>, req: Request) -> Out {
    if wants_xlsx(&q) {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let (w, p, from, to) = report_where(&st, &user, &q).await?;
    let rows = all(
        &st.pg,
        &format!(
            "SELECT r.type_id, COALESCE(t.name, r.type_name) AS type_name, r.status, COUNT(*) AS n, \
             AVG(CASE WHEN r.status IN ('approved','rejected') AND r.decided_at IS NOT NULL AND r.submitted_at IS NOT NULL \
                 THEN (julianday(r.decided_at) - julianday(r.submitted_at)) * 24 END) AS avg_hours \
             FROM req_requests r LEFT JOIN req_types t ON t.id = r.type_id WHERE {w} AND r.status <> 'draft' GROUP BY r.type_id, r.status"
        ),
        &p,
    )
    .await;
    let mut totals = Map::new();
    totals.insert("total".into(), json!(0));
    for (s, _) in STATUS {
        totals.insert(s.into(), json!(0));
    }
    let mut totals = Value::Object(totals);
    let mut list: Vec<Value> = Vec::new();
    for x in &rows {
        let o = slot(&mut list, "type_id", &x["type_id"], || {
            let mut o = json!({ "type_id": x["type_id"], "type_name": x["type_name"], "total": 0, "hours": 0.0, "decided": 0 });
            for (s, _) in STATUS {
                o[s] = json!(0);
            }
            o
        });
        let (s, n) = (vs(x, "status"), vi(x, "n"));
        o[s.as_str()] = json!(n);
        add(o, "total", n);
        add(&mut totals, &s, n);
        add(&mut totals, "total", n);
        if let Some(h) = x["avg_hours"].as_f64().filter(|_| s == "approved" || s == "rejected") {
            o["hours"] = json!(o["hours"].as_f64().unwrap_or(0.0) + h * n as f64);
            add(o, "decided", n);
        }
    }
    for o in list.iter_mut() {
        let d = vi(o, "decided");
        o["avg_hours"] = if d > 0 { json!(r1(o["hours"].as_f64().unwrap_or(0.0) / d as f64)) } else { Value::Null };
    }
    list.sort_by_key(|o| -vi(o, "total"));
    if q.get("format").is_some_and(|v| v == "csv") {
        return Ok(csv_of(
            &format!("thong-ke-de-xuat-{from}-{to}.csv"),
            &[("Loại đề xuất", "type_name"), ("Tổng số", "total"), ("Chờ duyệt", "pending"), ("Đã duyệt", "approved"), ("Từ chối", "rejected"),
                ("Trả lại bổ sung", "returned"), ("Đã hủy", "cancelled"), ("Thời gian xử lý trung bình (giờ)", "avg_hours"), ("Đã vô hiệu", "invalidated")],
            &list,
        ));
    }
    Ok(Json(json!({ "from": from, "to": to, "by_type": list, "totals": totals })).into_response())
}

/// Tỷ lệ duyệt đúng hạn theo SLA từng bước: theo loại, người duyệt, nhóm đề xuất.
pub(super) async fn report_sla(State(st): State<AppState>, AuthUser(user): AuthUser, Query(q): Query<Qm>, req: Request) -> Out {
    if wants_xlsx(&q) {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let (w, p, from, to) = report_where(&st, &user, &q).await?;
    let db = &st.pg;
    let now = now_ts();
    let steps = all(
        db,
        &format!(
            "SELECT s.status, s.due_at, s.decided_at, s.request_id, r.type_id, COALESCE(t.name, r.type_name) AS type_name, COALESCE(t.group_name, 'Khác') AS group_name \
             FROM req_steps s JOIN req_requests r ON r.id = s.request_id LEFT JOIN req_types t ON t.id = r.type_id \
             WHERE {w} AND r.status <> 'draft' AND s.due_at IS NOT NULL AND s.activated_at IS NOT NULL"
        ),
        &p,
    )
    .await;
    let mut groups: Vec<Value> = all(
        db,
        &format!("SELECT COALESCE(t.group_name, 'Khác') AS group_name, COUNT(*) AS n FROM req_requests r LEFT JOIN req_types t ON t.id = r.type_id WHERE {w} AND r.status <> 'draft' GROUP BY COALESCE(t.group_name, 'Khác')"),
        &p,
    )
    .await
    .iter()
    .map(|g| json!({ "group_name": g["group_name"], "requests": g["n"], "sla_steps": 0, "on_time": 0, "late": 0, "pending_overdue": 0 }))
    .collect();
    let mut overdue_ids: HashMap<String, HashSet<i64>> = HashMap::new();
    let mut types: Vec<Value> = Vec::new();
    for s in &steps {
        let status = vs(s, "status");
        let decided = ["approved", "rejected", "returned"].contains(&status.as_str()) && !vs(s, "decided_at").is_empty();
        let late = decided && vs(s, "decided_at") > vs(s, "due_at");
        let pend_over = !decided && status == "pending" && vs(s, "due_at") < now;
        if let Some(g) = groups.iter_mut().find(|g| g["group_name"] == s["group_name"]) {
            add(g, "sla_steps", 1);
            if decided {
                add(g, if late { "late" } else { "on_time" }, 1);
            } else if pend_over {
                add(g, "pending_overdue", 1);
            }
            if late || pend_over {
                overdue_ids.entry(vs(s, "group_name")).or_default().insert(vi(s, "request_id"));
            }
        }
        let o = slot(&mut types, "type_id", &s["type_id"], || {
            json!({ "type_id": s["type_id"], "type_name": s["type_name"], "sla_steps": 0, "decided": 0, "on_time": 0, "late": 0, "pending": 0, "pending_overdue": 0 })
        });
        add(o, "sla_steps", 1);
        if decided {
            add(o, "decided", 1);
            add(o, if late { "late" } else { "on_time" }, 1);
        } else if status == "pending" {
            add(o, "pending", 1);
            if pend_over {
                add(o, "pending_overdue", 1);
            }
        }
    }
    for g in groups.iter_mut() {
        let n = overdue_ids.get(&vs(g, "group_name")).map_or(0, HashSet::len) as i64;
        g["overdue_requests"] = json!(n);
        g["overdue_pct"] = rate(n, vi(g, "requests"));
        g["rate"] = rate(vi(g, "on_time"), vi(g, "on_time") + vi(g, "late"));
    }
    groups.sort_by_key(|g| -vi(g, "requests"));
    for o in types.iter_mut() {
        o["rate"] = rate(vi(o, "on_time"), vi(o, "on_time") + vi(o, "late"));
    }
    types.sort_by_key(|o| -vi(o, "sla_steps"));

    let appr = all(
        db,
        &format!(
            "SELECT a.user_id, a.acted_by, a.status, a.acted_at, s.activated_at, s.due_at, s.sla_hours, s.status AS step_status \
             FROM req_approvers a JOIN req_steps s ON s.id = a.step_id JOIN req_requests r ON r.id = a.request_id \
             WHERE {w} AND r.status <> 'draft' AND s.activated_at IS NOT NULL AND a.status NOT IN ('skipped','queued')"
        ),
        &p,
    )
    .await;
    let mut users: Vec<Value> = Vec::new();
    for a in &appr {
        let uid = a["user_id"].clone();
        let o = slot(&mut users, "user_id", &uid, || {
            json!({ "user_id": uid, "actions": 0, "sla_actions": 0, "on_time": 0, "late": 0, "delegated": 0, "hours": 0.0, "timed": 0, "pending": 0, "pending_overdue": 0, "sla_sum": 0.0, "late_hours": 0.0 })
        });
        let status = vs(a, "status");
        let acted = vs(a, "acted_at");
        let due = vs(a, "due_at");
        let fadd = |o: &mut Value, k: &str, n: f64| o[k] = json!(o[k].as_f64().unwrap_or(0.0) + n);
        if ["approved", "rejected", "returned", "forwarded", "transferred"].contains(&status.as_str()) && !acted.is_empty() {
            add(o, "actions", 1);
            if a["acted_by"].as_i64().is_some_and(|b| b != 0 && b != vi(a, "user_id")) {
                add(o, "delegated", 1);
            }
            if let (Some(x), Some(y)) = (minutes_of(&acted), minutes_of(&vs(a, "activated_at"))) {
                if x >= y {
                    fadd(o, "hours", (x - y) as f64 / 60.0);
                    add(o, "timed", 1);
                }
            }
            if !due.is_empty() {
                add(o, "sla_actions", 1);
                fadd(o, "sla_sum", a["sla_hours"].as_f64().unwrap_or(0.0));
                if acted <= due {
                    add(o, "on_time", 1);
                } else {
                    add(o, "late", 1);
                    let d = minutes_of(&acted).zip(minutes_of(&due)).map_or(0.0, |(x, y)| ((x - y).max(0)) as f64 / 60.0);
                    fadd(o, "late_hours", d);
                }
            }
        } else if status == "pending" && vs(a, "step_status") == "pending" {
            add(o, "pending", 1);
            if !due.is_empty() && due < now {
                add(o, "pending_overdue", 1);
            }
        }
    }
    let mut by_user = Vec::new();
    for o in users {
        let avg = |sum: &str, n: &str| {
            let n = vi(&o, n);
            if n > 0 { json!(r1(o[sum].as_f64().unwrap_or(0.0) / n as f64)) } else { Value::Null }
        };
        by_user.push(json!({
            "user_id": o["user_id"], "name": name_of(db, vi(&o, "user_id")).await, "actions": o["actions"], "sla_actions": o["sla_actions"],
            "on_time": o["on_time"], "late": o["late"], "delegated": o["delegated"], "rate": rate(vi(&o, "on_time"), vi(&o, "on_time") + vi(&o, "late")),
            "avg_hours": avg("hours", "timed"), "pending": o["pending"], "pending_overdue": o["pending_overdue"],
            "avg_sla_hours": avg("sla_sum", "sla_actions"), "avg_late_hours": avg("late_hours", "late"), "late_pct": rate(vi(&o, "late"), vi(&o, "sla_actions")),
        }));
    }
    by_user.sort_by_key(|o| -(vi(o, "actions") + vi(o, "pending")));
    let mut tot = json!({ "on_time": 0, "late": 0, "pending_overdue": 0, "sla_steps": 0 });
    for o in &types {
        for k in ["on_time", "late", "pending_overdue", "sla_steps"] {
            add(&mut tot, k, vi(o, k));
        }
    }
    tot["rate"] = rate(vi(&tot, "on_time"), vi(&tot, "on_time") + vi(&tot, "late"));
    if q.get("format").is_some_and(|v| v == "csv") {
        let resp = match q.get("by").map(String::as_str) {
            Some("approver") => csv_of(
                &format!("ty-le-duyet-dung-han-theo-nguoi-duyet-{from}-{to}.csv"),
                &[("Người duyệt", "name"), ("Số lượt đã xử lý", "actions"), ("Lượt trên bước có SLA", "sla_actions"), ("Đúng hạn", "on_time"), ("Trễ hạn", "late"),
                    ("Tỷ lệ đúng hạn (%)", "rate"), ("Tỷ lệ trễ hạn (%)", "late_pct"), ("SLA trung bình (giờ)", "avg_sla_hours"), ("Thời gian phản hồi trung bình (giờ)", "avg_hours"),
                    ("Trễ trung bình so với SLA (giờ)", "avg_late_hours"), ("Do người được ủy quyền xử lý thay", "delegated"), ("Đang chờ", "pending"), ("Đang quá hạn", "pending_overdue")],
                &by_user,
            ),
            Some("group") => csv_of(
                &format!("ty-le-qua-han-theo-nhom-de-xuat-{from}-{to}.csv"),
                &[("Nhóm đề xuất", "group_name"), ("Số đề xuất đã gửi", "requests"), ("Đề xuất có bước quá hạn", "overdue_requests"), ("Tỷ lệ đề xuất quá hạn (%)", "overdue_pct"),
                    ("Số bước có SLA", "sla_steps"), ("Bước đúng hạn", "on_time"), ("Bước trễ hạn", "late"), ("Bước đang quá hạn", "pending_overdue"), ("Tỷ lệ bước đúng hạn (%)", "rate")],
                &groups,
            ),
            _ => csv_of(
                &format!("ty-le-duyet-dung-han-theo-loai-{from}-{to}.csv"),
                &[("Loại đề xuất", "type_name"), ("Số bước có SLA", "sla_steps"), ("Đã có kết quả", "decided"), ("Đúng hạn", "on_time"), ("Trễ hạn", "late"),
                    ("Tỷ lệ đúng hạn (%)", "rate"), ("Đang chờ", "pending"), ("Đang quá hạn", "pending_overdue")],
                &types,
            ),
        };
        return Ok(resp);
    }
    Ok(Json(json!({ "from": from, "to": to, "totals": tot, "by_type": types, "by_approver": by_user, "by_group": groups })).into_response())
}
