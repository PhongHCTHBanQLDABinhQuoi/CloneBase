//! Phiếu quy trình: danh sách, đếm, tạo, chi tiết, sửa, thao tác, người theo dõi, nhãn, thống kê
//! người xử lý. Port phần phiếu của `server/modules/workflow/index.js`.

use super::engine::{self, NewJob, Step};
use super::fields::{self, Scope};
use super::kit::{self, list, st, text_of, truthy};
use super::tpl::{step_title, Q};
use super::*;
use crate::auth::AuthUser;
use crate::meetings::now_str;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use std::collections::HashSet;

/// Phiếu theo id, kiểm quyền xem per-object.
pub(crate) async fn load_job(db: &mut Db, u: &User, id: &str) -> R<Value> {
    let j = db.job_req(id_param(id)?).await?;
    if !engine::can_view(db, u, &j).await? {
        return Err(deny("Bạn không có quyền xem phiếu này"));
    }
    Ok(j)
}
/// Người tạo, người đang xử lý (hoặc được ủy quyền) hoặc quản lý quy trình.
pub(crate) async fn is_involved(db: &mut Db, u: &User, j: &Value) -> R<bool> {
    Ok(n(j, "created_by") == Some(u.id) || engine::is_handler(db, u, j) || engine::can_manage_job(db, u, j).await?)
}

// ── Danh sách ────────────────────────────────────────────────────────────────
pub(crate) async fn list_where(db: &mut Db, u: &User, q: &HashMap<String, String>) -> R<(String, Vec<Value>)> {
    let get = |k: &str| q.get(k).map(String::as_str).filter(|v| !v.is_empty());
    let (vis, mut binds) = engine::visible_where(db, u).await?;
    let mut wh = vec!["j.deleted_at IS NULL".to_string(), vis];
    let uid = u.id;
    match get("scope").unwrap_or("") {
        "mine" => {
            match engine::behalf_sql(db) {
                None => {
                    wh.push("j.assignee_id = ?".into());
                    binds.push(json!(uid));
                }
                Some((cond, more)) => {
                    wh.push(format!("(j.assignee_id = ? OR ({cond} AND IFNULL(j.created_by, 0) <> ?))"));
                    binds.push(json!(uid));
                    binds.extend(more);
                    binds.push(json!(uid));
                }
            }
        }
        "created" => {
            wh.push("j.created_by = ?".into());
            binds.push(json!(uid));
        }
        "follow" => {
            wh.push("EXISTS (SELECT 1 FROM wf_job_followers f WHERE f.job_id = j.id AND f.user_id = ?)".into());
            binds.push(json!(uid));
        }
        "handled" => {
            wh.push("EXISTS (SELECT 1 FROM wf_visits v WHERE v.job_id = j.id AND v.assignee_id = ? AND v.ended_at IS NOT NULL)".into());
            binds.push(json!(uid));
        }
        "team" => {
            let mut ids: HashSet<i64> = u.direct_report_ids.iter().copied().collect();
            if !u.managed_dept_ids.is_empty() {
                let sql = format!("SELECT id FROM users WHERE deleted_at IS NULL AND department_id IN ({})", marks(u.managed_dept_ids.len()));
                ids.extend(db.ids(&sql, &vals(&u.managed_dept_ids)).await?);
            }
            ids.remove(&uid);
            let ids: Vec<i64> = ids.into_iter().collect();
            if ids.is_empty() {
                wh.push("0".into());
            } else {
                wh.push(format!("j.assignee_id IN ({})", marks(ids.len())));
                binds.extend(vals(&ids));
            }
        }
        "all" if !u.can(PERM_VIEW_ALL) => return Err(deny("Bạn không có quyền xem toàn bộ phiếu")),
        _ => {}
    }
    let mut add = |cond: &str, v: Vec<Value>| {
        wh.push(cond.to_string());
        binds.extend(v);
    };
    let num = |v: &str| json!(v.parse::<i64>().unwrap_or(0));
    if let Some(v) = get("template_id") {
        add("j.template_id = ?", vec![num(v)]);
    }
    if let Some(v) = get("step_id") {
        add("j.current_step_id = ? AND j.status = 'active'", vec![num(v)]);
    }
    let tab = get("tab").unwrap_or(if get("overdue") == Some("1") { "overdue" } else { "" });
    let statuses = job_statuses();
    if tab == "overdue" {
        add("j.status = 'active' AND j.step_due_at < ?", vec![json!(now_str())]);
    } else if statuses.get(tab).is_some() {
        add("j.status = ?", vec![json!(tab)]);
    }
    if let Some(v) = get("status").filter(|v| statuses.get(*v).is_some()) {
        add("j.status = ?", vec![json!(v)]);
    }
    if let Some(v) = get("assignee_id") {
        add("j.assignee_id = ?", vec![num(v)]);
    }
    if let Some(d) = get("from").and_then(kit::date_of) {
        add("j.created_at >= ?", vec![json!(format!("{d} 00:00:00"))]);
    }
    if let Some(d) = get("to").and_then(kit::date_of) {
        add("j.created_at <= ?", vec![json!(format!("{d} 23:59:59"))]);
    }
    if let Some(v) = get("q") {
        let like = json!(format!("%{v}%"));
        // Không tìm trong `secure_data`: trường bảo mật không được lộ qua tìm kiếm.
        add("(j.title LIKE ? OR j.code LIKE ? OR j.counter_no LIKE ? OR j.data LIKE ? OR j.description LIKE ?)", vec![like; 5]);
    }
    if let Some(v) = get("tag") {
        add("EXISTS (SELECT 1 FROM wf_job_tags g WHERE g.job_id = j.id AND g.tag = ?)", vec![json!(v.chars().take(40).collect::<String>())]);
    }
    if get("archived") == Some("1") || tab == "archived" {
        add("j.archived_at IS NOT NULL", vec![]);
    } else if get("archived") != Some("all") {
        add("j.archived_at IS NULL", vec![]);
    }
    Ok((wh.join(" AND "), binds))
}

const LIST_SELECT: &str = "SELECT j.id, j.template_id, j.code, j.counter_no, j.title, j.status, j.urgent, j.current_step_id, j.assignee_id, j.step_started_at, j.step_due_at, \
    j.completed_at, j.cancelled_at, j.failed_at, j.fail_reason, j.created_by, j.created_at, j.updated_at, j.archived_at, j.archive_reason, j.assign_due_at, \
    (SELECT group_concat(v.assignee_id, '|') FROM wf_visits v WHERE v.job_id = j.id AND v.ended_at IS NULL AND v.assignee_id IS NOT NULL) AS holders, \
    (SELECT group_concat(g.tag, '|') FROM wf_job_tags g WHERE g.job_id = j.id) AS tags_str, \
    t.name AS template_name, t.color AS template_color, s.name AS step_name, s.step_no AS step_no, u.full_name AS assignee_name, c.full_name AS creator_name, \
    (SELECT COUNT(*) FROM wf_steps x WHERE x.template_id = j.template_id AND x.deleted_at IS NULL) AS step_total, \
    (SELECT COUNT(*) FROM comments m WHERE m.entity = 'workflow_job' AND m.entity_id = j.id AND m.deleted_at IS NULL) AS comment_count \
    FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id \
    LEFT JOIN users u ON u.id = j.assignee_id LEFT JOIN users c ON c.id = j.created_by";

pub async fn list_jobs(w: Wf, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let mut db = w.read(&u).await?;
    let (wh, binds) = list_where(&mut db, &u, &q).await?;
    let format = q.get("format").map(String::as_str).filter(|f| *f == "csv" || *f == "xlsx");
    let limit = q.get("limit").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v > 0).unwrap_or(if format.is_some() { 5000 } else { 1000 }).min(5000);
    let order = if q.get("sort").is_some_and(|v| v == "recent") {
        "COALESCE(j.completed_at, j.failed_at, j.cancelled_at, j.updated_at) DESC, j.id DESC"
    } else {
        "CASE j.status WHEN 'active' THEN 0 ELSE 1 END, j.urgent DESC, COALESCE(j.step_due_at, '9999'), j.id DESC"
    };
    let mut rows = db.rows(&format!("{LIST_SELECT} WHERE {wh} ORDER BY {order} LIMIT {limit}"), &binds).await?;
    let now = now_str();
    for j in rows.iter_mut() {
        let active = st(j, "status") == "active";
        let overdue = active && !st(j, "step_due_at").is_empty() && st(j, "step_due_at") < now.as_str();
        let mut tags: Vec<String> = st(j, "tags_str").split('|').filter(|x| !x.is_empty()).map(String::from).collect();
        tags.sort();
        let behalf = engine::on_behalf_of(&db, &u, j);
        if let Some(m) = j.as_object_mut() {
            m.remove("tags_str");
            m.insert("overdue".into(), json!(overdue));
            m.insert("tags".into(), json!(tags));
            m.insert("on_behalf_of".into(), json!(behalf));
        }
    }
    match format {
        None => ok(json!(rows)),
        Some(f) => export(&mut db, &u, &q, rows, f).await,
    }
}

async fn export(db: &mut Db, u: &User, q: &HashMap<String, String>, rows: Vec<Value>, format: &str) -> Out {
    let mut head: Vec<String> = ["Mã phiếu", "Số phiếu", "Quy trình", "Tiêu đề phiếu", "Nhãn", "Trạng thái", "Lý do thất bại", "Bước hiện tại", "Người đang xử lý", "Hạn bước", "Người tạo", "Ngày tạo", "Ngày hoàn thành"]
        .map(String::from)
        .to_vec();
    let tpl = match q.get("template_id").and_then(|v| v.parse::<i64>().ok()) {
        Some(t) => db.tpl(t).await?,
        None => None,
    };
    // Cột theo trường của quy trình (nếu lọc một quy trình).
    let mut cols: Vec<Value> = vec![];
    if let Some(t) = &tpl {
        head.push("Mô tả, ghi chú".into());
        let steps = db.steps_of(n(t, "id").unwrap_or(0)).await?;
        let mut seen = HashSet::new();
        for f in list(t, "fields").iter().filter(|f| st(f, "type") != "title") {
            let mut label = s(f, "label");
            if !seen.insert(fields::norm_label(&label)) {
                let no = steps.iter().find(|x| st(x, "step_key") == st(f, "stage_key")).and_then(|x| n(x, "step_no"));
                label = format!("{label} (B{})", no.map_or("?".into(), |v| v.to_string()));
            }
            head.push(label);
            cols.push(f.clone());
        }
    }
    let names = user_names(db).await?;
    let mut data = vec![];
    for j in &rows {
        let t = |k: &str| text_of(&j[k]);
        let active = st(j, "status") == "active";
        let mut r = vec![
            t("code"), t("counter_no"), t("template_name"), t("title"),
            list(j, "tags").iter().map(text_of).collect::<Vec<_>>().join("; "),
            if truthy(j.get("overdue")) { "Quá hạn bước".into() } else { text_of(&job_statuses()[st(j, "status")]) },
            t("fail_reason"),
            if st(j, "step_name").is_empty() { String::new() } else { step_title(&j["step_no"], st(j, "step_name")) },
            if active { t("assignee_name") } else { String::new() },
            t("step_due_at"), t("creator_name"), t("created_at"), t("completed_at"),
        ];
        if tpl.is_some() {
            let id = n(j, "id").unwrap_or(0);
            let full = db.job_req(id).await?;
            // Trường bảo mật chỉ xuất khi người xuất được xem trên từng phiếu.
            let sc = engine::secure_ctx(db, u, &full).await?;
            let d = engine::full_data(&full);
            r.push(s(&full, "description"));
            for f in &cols {
                r.push(if engine::can_see_field(f, &sc) { show(f, d.get(st(f, "key")).unwrap_or(&Value::Null), &names) } else { "(bảo mật)".into() });
            }
        }
        data.push(r);
    }
    let head: Vec<&str> = head.iter().map(String::as_str).collect();
    super::extras::table_response(&format!("danh-sach-phieu-quy-trinh-{}", today_str()), &head, data, format)
}

pub(crate) async fn user_names(db: &mut Db) -> R<HashMap<i64, String>> {
    Ok(db.rows("SELECT id, full_name FROM users", &[]).await?.iter().map(|r| (n(r, "id").unwrap_or(0), s(r, "full_name"))).collect())
}
fn vn_date(v: &str) -> String {
    match (v.get(8..10), v.get(5..7), v.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}{}", v.get(10..16).unwrap_or("")),
        _ => v.to_string(),
    }
}
/// Giá trị trường dạng chữ (xuất bảng).
fn show(f: &Value, v: &Value, names: &HashMap<i64, String>) -> String {
    if v.is_null() || v.as_str() == Some("") || v.as_array().is_some_and(Vec::is_empty) {
        return String::new();
    }
    let many = || v.as_array().cloned().unwrap_or_else(|| vec![v.clone()]);
    let user = |x: &Value| int(x).map(|id| names.get(&id).cloned().unwrap_or_else(|| format!("#{id}"))).unwrap_or_default();
    match st(f, "type") {
        "money" | "currency" | "number" | "float" | "int" | "formula" => match kit::money(v) {
            Some(x) => kit::fmt_num(x, f.get("decimals").and_then(int).unwrap_or(4).clamp(0, 6) as usize),
            None => text_of(v),
        },
        "richtext" => kit::html_to_text(&text_of(v)),
        "table" => format!("{} dòng", many().len()),
        "table_ref" => v.get("label").map(text_of).unwrap_or_else(|| text_of(v)),
        "date" | "datetime" => vn_date(&text_of(v)),
        "checkbox" => if truthy(Some(v)) { "Có".into() } else { "Không".into() },
        "user" => user(v),
        "users" => many().iter().map(user).collect::<Vec<_>>().join(", "),
        "select_multi" => many().iter().map(text_of).collect::<Vec<_>>().join("; "),
        "file" => many().iter().map(|x| format!("#{}", text_of(x))).collect::<Vec<_>>().join("; "),
        _ => text_of(v),
    }
}

pub async fn counts(w: Wf, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let mut db = w.read(&u).await?;
    let mut base: HashMap<String, String> = HashMap::new();
    base.insert("scope".into(), q.get("scope").cloned().filter(|v| !v.is_empty()).unwrap_or_else(|| "mine".into()));
    for k in ["template_id", "q", "tag"] {
        if let Some(v) = q.get(k) {
            base.insert(k.into(), v.clone());
        }
    }
    let mut out = Map::new();
    let mut tabs = Map::new();
    let mut asks: Vec<(&str, bool, HashMap<String, String>)> = vec![];
    let with = |scope: &str, tab: &str| HashMap::from([("scope".to_string(), scope.to_string()), ("tab".to_string(), tab.to_string())]);
    for (key, scope, tab) in [("mine", "mine", "active"), ("overdue", "mine", "overdue"), ("created", "created", "active"), ("follow", "follow", "active"), ("team", "team", "active")] {
        asks.push((key, false, with(scope, tab)));
    }
    for (key, tab) in [("all", ""), ("active", "active"), ("done", "done"), ("failed", "failed"), ("overdue", "overdue"), ("cancelled", "cancelled"), ("archived", "archived")] {
        let mut m = base.clone();
        m.insert("tab".into(), tab.into());
        asks.push((key, true, m));
    }
    for (key, is_tab, filter) in asks {
        let (wh, binds) = list_where(&mut db, &u, &filter).await?;
        let count = db.int(&format!("SELECT COUNT(*) FROM wf_jobs j WHERE {wh}"), &binds).await?;
        if is_tab { &mut tabs } else { &mut out }.insert(key.into(), json!(count));
    }
    out.insert("tabs".into(), Value::Object(tabs));
    ok(Value::Object(out))
}

pub async fn tags(w: Wf, AuthUser(u): AuthUser) -> Out {
    let mut db = w.read(&u).await?;
    let (vis, binds) = engine::visible_where(&mut db, &u).await?;
    let rows = db.rows(&format!("SELECT g.tag, COUNT(*) AS count FROM wf_job_tags g JOIN wf_jobs j ON j.id = g.job_id WHERE j.deleted_at IS NULL AND {vis} GROUP BY g.tag ORDER BY g.tag"), &binds).await?;
    ok(json!(rows))
}

// ── Thống kê theo người xử lý ────────────────────────────────────────────────
#[derive(Default)]
struct Tally {
    active: i64,
    active_overdue: i64,
    processed: i64,
    with_due: i64,
    on_time: i64,
    late: i64,
    no_due: i64,
    delegated: i64,
    hours: f64,
}
const KEYS: [&str; 8] = ["active", "active_overdue", "processed", "with_due", "on_time", "late", "no_due", "delegated"];
impl Tally {
    fn nums(&self) -> [i64; 8] {
        [self.active, self.active_overdue, self.processed, self.with_due, self.on_time, self.late, self.no_due, self.delegated]
    }
}
fn rate(a: i64, b: i64) -> Value {
    if b == 0 { Value::Null } else { kit::num((a as f64 * 1000.0 / b as f64).round() / 10.0) }
}

pub async fn handler_stats(w: Wf, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let mut db = w.read(&u).await?;
    let now = now_str();
    let from = q.get("from").and_then(|d| kit::date_of(d)).unwrap_or_else(|| format!("{}-01-01", &today_str()[0..4]));
    let to = q.get("to").and_then(|d| kit::date_of(d)).unwrap_or_else(today_str);
    let (vis, mut binds) = engine::visible_where(&mut db, &u).await?;
    let mut wh = format!("j.deleted_at IS NULL AND {vis}");
    if let Some(t) = q.get("template_id").and_then(|v| v.parse::<i64>().ok()) {
        wh.push_str(" AND j.template_id = ?");
        binds.push(json!(t));
    }
    let mut map: HashMap<i64, Tally> = HashMap::new();
    let mut b1 = vec![json!(now)];
    b1.extend(binds.clone());
    for c in db.rows(&format!("SELECT j.assignee_id AS user_id, COUNT(*) AS active, SUM(CASE WHEN j.step_due_at IS NOT NULL AND j.step_due_at < ? THEN 1 ELSE 0 END) AS overdue FROM wf_jobs j WHERE {wh} AND j.status = 'active' GROUP BY j.assignee_id"), &b1).await? {
        let o = map.entry(n(&c, "user_id").unwrap_or(0)).or_default();
        o.active = n(&c, "active").unwrap_or(0);
        o.active_overdue = n(&c, "overdue").unwrap_or(0);
    }
    let mut b2 = binds.clone();
    b2.push(json!(format!("{from} 00:00:00")));
    b2.push(json!(format!("{to} 23:59:59")));
    for v in db.rows(&format!("SELECT v.assignee_id AS user_id, v.started_at, v.ended_at, v.due_at, v.ended_on_behalf_of, (julianday(v.ended_at) - julianday(v.started_at)) * 24 AS hours FROM wf_visits v JOIN wf_jobs j ON j.id = v.job_id WHERE {wh} AND v.ended_at IS NOT NULL AND v.result <> 'reassign' AND v.ended_at BETWEEN ? AND ?"), &b2).await? {
        let o = map.entry(n(&v, "user_id").unwrap_or(0)).or_default();
        o.processed += 1;
        o.hours += v["hours"].as_f64().filter(|h| *h >= 0.0).unwrap_or(0.0);
        if st(&v, "due_at").is_empty() {
            o.no_due += 1;
        } else {
            o.with_due += 1;
            if st(&v, "ended_at") <= st(&v, "due_at") { o.on_time += 1 } else { o.late += 1 }
        }
        if n(&v, "ended_on_behalf_of").is_some() {
            o.delegated += 1;
        }
    }
    let users: HashMap<i64, Value> = db
        .rows("SELECT u.id, u.full_name, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id", &[])
        .await?
        .into_iter()
        .map(|r| (n(&r, "id").unwrap_or(0), r))
        .collect();
    let dept_set = match q.get("department_id").and_then(|v| v.parse::<i64>().ok()).filter(|d| *d > 0) {
        Some(d) => Some(engine::with_descendants(&mut db, &[d]).await?),
        None => None,
    };
    let mut rows: Vec<(i64, String, i64, Value)> = vec![];
    let mut total = [0i64; 8];
    for (uid, o) in map.iter().filter(|(uid, _)| **uid > 0) {
        let info = users.get(uid).cloned().unwrap_or(json!({}));
        let dept = n(&info, "department_id");
        if dept_set.as_ref().is_some_and(|s| !dept.is_some_and(|d| s.contains(&d))) {
            continue;
        }
        let name = match st(&info, "full_name") {
            "" => format!("#{uid}"),
            x => x.to_string(),
        };
        let mut row = json!({ "user_id": uid, "name": name, "department_id": dept, "department_name": st(&info, "department_name"),
            "rate": rate(o.on_time, o.with_due), "avg_hours": if o.processed == 0 { Value::Null } else { kit::num((o.hours / o.processed as f64 * 10.0).round() / 10.0) } });
        for (i, k) in KEYS.iter().enumerate() {
            row[*k] = json!(o.nums()[i]);
            total[i] += o.nums()[i];
        }
        rows.push((o.active + o.processed, name, *uid, row));
    }
    rows.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    let rows: Vec<Value> = rows.into_iter().map(|r| r.3).collect();
    if let Some(f) = q.get("format").filter(|f| *f == "csv" || *f == "xlsx") {
        let head = ["Người xử lý", "Phòng", "Đang xử lý", "Đang quá hạn", "Lượt đã xử lý trong kỳ", "Có hạn bước", "Đúng hạn", "Quá hạn", "Tỷ lệ đúng hạn (%)", "Không có hạn", "Thời gian xử lý trung bình (giờ)", "Do người được ủy quyền xử lý thay"];
        let cols = ["name", "department_name", "active", "active_overdue", "processed", "with_due", "on_time", "late", "rate", "no_due", "avg_hours", "delegated"];
        let data = rows.iter().map(|r| cols.iter().map(|k| text_of(&r[*k])).collect()).collect();
        return super::extras::table_response(&format!("thong-ke-nguoi-xu-ly-quy-trinh-{from}-{to}"), &head, data, f);
    }
    let mut totals = json!({ "rate": rate(total[4], total[3]) });
    for (i, k) in KEYS.iter().enumerate() {
        totals[*k] = json!(total[i]);
    }
    ok(json!({ "from": from, "to": to, "rows": rows, "totals": totals }))
}

// ── Tạo / chi tiết / sửa ─────────────────────────────────────────────────────
pub async fn create(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    // Liên kết đề xuất: kiểm quyền xem đề xuất trước khi mở giao dịch ghi.
    let link = match n(&body, "link_request_id") {
        Some(id) => super::extras::visible_request(&w, &u, id).await,
        None => None,
    };
    let mut db = w.write(&u, &h).await?;
    let t = match n(&body, "template_id") {
        Some(id) => db.tpl(id).await?,
        None => None,
    }
    .filter(|t| truthy(t.get("is_active")))
    .ok_or_else(|| bad("Quy trình không tồn tại hoặc đã ngừng sử dụng"))?;
    if !engine::can_create(&mut db, &u, &t).await? {
        return Err(deny("Bạn không thuộc phòng được tạo phiếu theo quy trình này"));
    }
    let title = text(&body, "title", 500).ok_or_else(|| bad("Tiêu đề phiếu là bắt buộc"))?;
    let desc = text(&body, "description", 20000);
    let steps = db.steps_of(n(&t, "id").unwrap_or(0)).await?;
    let start = s(engine::start_step(&t, &steps).ok_or_else(|| bad("Quy trình chưa có bước nào"))?, "step_key");
    engine::check_secure_input(&mut db, &u, &t, None, &body["data"]).await?;
    let only = |f: &Value| {
        let k = st(f, "stage_key");
        k.is_empty() || (k == start && st(f, "io") == "input")
    };
    let data = engine::prepare_data(&mut db, &u, &t, None, &body["data"], Scope { only: &only, draft: &|_| false, partial: false }).await?;
    let id = engine::create(&mut db, &u, &t, NewJob {
        title: &title, description: desc.as_deref(), data, urgent: truthy(body.get("urgent")), followers: ids_of(&body["followers"]),
        assignee_id: n(&body, "assignee_id"), start_step_id: None, owner_id: None, silent: false,
    })
    .await?;
    let files = ids_of(&body["file_ids"]);
    engine::check_file_ids(&mut db, &u, &files, Some(id)).await?;
    engine::attach_files(&mut db, &u, &files, id).await?;
    if let Some(r) = &link {
        super::extras::add_request_link(&mut db, &u, r, id, Some("Tạo phiếu từ đề xuất")).await?;
    }
    let j = db.job_req(id).await?;
    let no = st(&j, "counter_no");
    let summary = format!("Tạo phiếu {}{}: {}", st(&j, "code"), if no.is_empty() { String::new() } else { format!(" (số {no})") }, st(&j, "title"));
    db.audit(&u, "workflow_job.create", "workflow_job", id, &summary).await?;
    w.commit(db).await?;
    ok(json!({ "id": id, "code": j["code"], "counter_no": j["counter_no"] }))
}

/// Thông tin chung đã khóa: quy trình bật "khóa sau bước 1" và phiếu đã chuyển bước ít nhất một lần.
async fn general_locked(db: &mut Db, t: &Value, jid: i64) -> R<bool> {
    Ok(truthy(t["options"].get("lock_general")) && db.int("SELECT COUNT(*) FROM wf_visits WHERE job_id = ? AND result IN ('forward','auto')", &p![jid]).await? > 0)
}

async fn step_with_assignee(db: &mut Db, step: &Value, t: &Value, creator: i64, data: &Map<String, Value>, jid: i64) -> R<(Option<i64>, &'static str)> {
    engine::resolve_assignee(db, step, t, creator, data, Some(jid)).await
}

pub async fn detail(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let mut db = w.read(&u).await?;
    let j = load_job(&mut db, &u, &id).await?;
    let jid = n(&j, "id").unwrap_or(0);
    let creator = n(&j, "created_by").unwrap_or(0);
    let active = st(&j, "status") == "active";
    let t = db.tpl_any(n(&j, "template_id").unwrap_or(0)).await?;
    let (data, hidden) = engine::visible_data(&mut db, &u, &j, &t).await?;
    let full = engine::full_data(&j);
    let tid = n(&t, "id").unwrap_or(0);
    let steps = db.steps_of(tid).await?;
    let cur = db.step(n(&j, "current_step_id")).await?;
    let manage = engine::can_manage_job(&mut db, &u, &j).await?;
    let handler = engine::is_handler(&db, &u, &j);
    let handle = engine::can_handle(&mut db, &u, &j).await?;
    let behalf = engine::on_behalf_of(&db, &u, &j);
    let mine = creator == u.id;
    let involved = mine || handler || manage;

    let mut forwards = vec![];
    for f in ids_of(&t["forwards"]) {
        if let Some(r) = db.row("SELECT id, name, is_active FROM wf_templates WHERE id = ? AND deleted_at IS NULL AND is_active = 1", &p![f]).await? {
            forwards.push(r);
        }
    }
    let dept_name = match n(&t, "department_id") {
        Some(d) => db.row("SELECT name FROM departments WHERE id = ?", &p![d]).await?.map(|r| r["name"].clone()),
        None => None,
    };
    let mut out = j.clone();
    let mut perm = Map::new();
    if let Some(m) = out.as_object_mut() {
        m.remove("secure_data");
    }
    out["data"] = Value::Object(data.clone());
    out["hidden_fields"] = json!(hidden);
    out["template"] = json!({
        "id": t["id"], "name": t["name"], "code": t["code"], "color": t["color"], "department_id": t["department_id"], "is_active": t["is_active"],
        "description": t["description"], "fail_reasons": list(&t, "fail_reasons"), "counter_enabled": truthy(t.get("counter_enabled")),
        "forwards": forwards, "department_name": dept_name, "options": t["options"],
    });
    // Trường bảo mật: chỉ cho biết đang bị hạn chế.
    out["fields"] = json!(list(&t, "fields")
        .iter()
        .map(|f| {
            let mut f = f.clone();
            if f.get("secure").is_some_and(Value::is_object) {
                f["secure"] = json!({ "restricted": true, "users": f["secure"]["users"], "steps": f["secure"]["steps"] });
            }
            f
        })
        .collect::<Vec<_>>());
    out["steps"] = json!(steps
        .iter()
        .map(|x| json!({ "id": x["id"], "step_no": x["step_no"], "name": x["name"], "step_key": x["step_key"], "description": x["description"], "duration_days": x["duration_days"], "is_final": x["is_final"] }))
        .collect::<Vec<_>>());
    out["current_step"] = cur.clone().unwrap_or(Value::Null);
    out["creator_name"] = json!(db.name_of(Some(creator)).await?);
    out["assignee_name"] = json!(db.name_of(n(&j, "assignee_id")).await?);
    out["failed_by_name"] = match n(&j, "failed_by") {
        Some(x) => json!(db.name_of(Some(x)).await?),
        None => Value::Null,
    };
    out["archived_by_name"] = match n(&j, "archived_by") {
        Some(x) => json!(db.name_of(Some(x)).await?),
        None => Value::Null,
    };
    out["followers"] = json!(db.followers(jid).await?);
    out["overdue"] = json!(active && !st(&j, "step_due_at").is_empty() && st(&j, "step_due_at") < now_str().as_str());

    let fids: Vec<i64> = list(&t, "fields").iter().filter(|f| st(f, "type") == "file").flat_map(|f| data.get(st(f, "key")).map(ids_of).unwrap_or_default()).collect();
    let mut meta = Map::new();
    if !fids.is_empty() {
        for x in db.rows(&format!("SELECT id, original_name, size, mime FROM files WHERE deleted_at IS NULL AND id IN ({})", marks(fids.len())), &vals(&fids)).await? {
            meta.insert(text_of(&x["id"]), x);
        }
    }
    out["files_meta"] = Value::Object(meta);
    out["links"] = json!(engine::links_of(&mut db, &u, jid).await?);
    out["visits"] = json!(db
        .rows(
            "SELECT v.*, u.full_name AS assignee_name, CASE WHEN v.ended_on_behalf_of IS NOT NULL AND e.full_name IS NOT NULL THEN e.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE e.full_name END AS ended_by_name, \
             ROUND((julianday(COALESCE(v.ended_at, ?)) - julianday(v.started_at)) * 24, 1) AS hours \
             FROM wf_visits v LEFT JOIN users u ON u.id = v.assignee_id LEFT JOIN users e ON e.id = v.ended_by LEFT JOIN users ob ON ob.id = v.ended_on_behalf_of WHERE v.job_id = ? ORDER BY v.id",
            &p![now_str(), jid],
        )
        .await?);
    out["history"] = json!(db
        .rows(
            "SELECT h.*, CASE WHEN h.on_behalf_of IS NOT NULL AND u.full_name IS NOT NULL THEN u.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE u.full_name END AS user_name \
             FROM wf_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN users ob ON ob.id = h.on_behalf_of WHERE h.job_id = ? ORDER BY h.id DESC",
            &p![jid],
        )
        .await?);
    out["tags"] = json!(db.rows("SELECT tag FROM wf_job_tags WHERE job_id = ? ORDER BY tag", &p![jid]).await?.iter().map(|r| r["tag"].clone()).collect::<Vec<_>>());

    out["next_step"] = Value::Null;
    out["later_steps"] = json!([]);
    out["prev_steps"] = json!([]);
    out["can_complete"] = json!(false);
    out["missing_next"] = json!([]);
    out["missing_complete"] = json!([]);
    let mut has_prev = false;
    if active {
        let later = engine::steps_after(&mut db, &j).await?;
        if let Some(next) = later.first() {
            let (id_, how) = step_with_assignee(&mut db, next, &t, creator, &full, jid).await?;
            let mut x = next.clone();
            x["default_assignee_id"] = json!(id_);
            x["assign_how"] = json!(how);
            out["next_step"] = x;
            out["missing_next"] = json!(engine::missing_for_leave(&mut db, &t, &full, cur.as_ref(), Some(next)).await?);
        }
        if manage {
            let mut rows = vec![];
            for x in &later {
                let (id_, how) = step_with_assignee(&mut db, x, &t, creator, &full, jid).await?;
                rows.push(json!({ "id": x["id"], "step_no": x["step_no"], "name": x["name"], "step_key": x["step_key"], "default_assignee_id": id_, "duration_days": x["duration_days"], "assign_how": how }));
            }
            out["later_steps"] = json!(rows);
        }
        let mut prevs = vec![];
        for x in engine::back_targets(&mut db, &u, &j, &t).await? {
            let mut who = engine::last_handler(&mut db, jid, n(&x, "id").unwrap_or(0)).await?;
            if who.is_none() {
                who = engine::default_assignee(&mut db, &x, creator).await?;
            }
            prevs.push(json!({ "id": x["id"], "name": x["name"], "step_no": x["step_no"], "default_assignee_id": who.unwrap_or(creator) }));
        }
        out["prev_steps"] = json!(prevs);
        has_prev = !engine::steps_before(&mut db, &j).await?.is_empty();
        let done = engine::can_complete_at(&mut db, &j).await?;
        out["can_complete"] = json!(done);
        if done {
            out["missing_complete"] = json!(engine::missing_for_leave(&mut db, &t, &full, cur.as_ref(), None).await?);
        }
    }
    out["checklist"] = json!(engine::checklist_of(&mut db, n(&j, "current_visit_id")).await?);

    let locked = general_locked(&mut db, &t, jid).await? && !manage;
    let prev_mode = st(&t["options"], "prev_edit");
    let can_transfer = engine::can_transfer(&mut db, &u, &j, &t).await?;
    let has_visit = db.int("SELECT COUNT(*) FROM wf_visits WHERE job_id = ? AND assignee_id = ?", &p![jid, u.id]).await? > 0;
    let archived = !st(&j, "archived_at").is_empty();
    let step_esign = cur.as_ref().is_some_and(|c| truthy(c["config"].get("esign")));
    out["general_locked"] = json!(locked);
    out["step_esign"] = json!(step_esign);
    for (k, v) in [
        ("handle", handle),
        ("manage", manage),
        ("edit", active && involved && !locked),
        ("edit_step", active && (handler || manage)),
        ("edit_prev", active && ((prev_mode == "open" && (handler || manage)) || (prev_mode == "manager" && manage))),
        ("checklist", active && (handler || manage)),
        ("back_all", active && has_prev),
        ("cancel", active && (mine || manage)),
        ("fail", active && handle),
        ("reopen", engine::can_reopen(&mut db, &u, &j).await?),
        ("transfer", can_transfer && !forwards_empty(&out["template"])),
        ("followers", involved),
        ("task", active && u.can("tasks.create") && involved),
        ("attach", involved || has_visit),
        ("tags", involved),
        ("archive", !active && !archived && (mine || manage)),
        ("unarchive", archived && (mine || manage)),
        ("link_request", involved),
        ("esign", u.can("esign.use") && active && step_esign && involved),
        ("lock_files", active && involved),
    ] {
        perm.insert(k.into(), json!(v));
    }
    perm.insert("on_behalf_of".into(), json!(behalf));
    perm.insert("on_behalf_name".into(), match behalf {
        Some(x) => json!(db.name_of(Some(x)).await?),
        None => Value::Null,
    });
    out["perm"] = Value::Object(perm);

    out["request_links"] = json!(super::extras::request_links(&mut db, &w, &u, jid).await?);
    out["locked_files"] = json!(db.rows("SELECT file_id, locked_by, locked_at FROM wf_locked_files WHERE job_id = ?", &p![jid]).await?);
    out["esign_docs"] = json!(super::extras::esign_docs(&mut db, &u, jid).await?);
    out["print_templates"] = json!(db.rows("SELECT id, name, description, include_comments FROM wf_print_templates WHERE template_id = ? AND deleted_at IS NULL AND is_active = 1 ORDER BY sort_order, id", &p![tid]).await?);
    ok(out)
}
fn forwards_empty(tpl: &Value) -> bool {
    list(tpl, "forwards").is_empty()
}

/// Sửa phiếu: tiêu đề/mô tả/khẩn + trường chung; trường bước hiện tại; trường bước trước theo cấu hình.
pub async fn update(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    if st(&j, "status") != "active" {
        return Err(bad("Phiếu đã kết thúc, không sửa được"));
    }
    let jid = n(&j, "id").unwrap_or(0);
    let t = db.tpl_any(n(&j, "template_id").unwrap_or(0)).await?;
    let manage = engine::can_manage_job(&mut db, &u, &j).await?;
    let handler = engine::is_handler(&db, &u, &j);
    let mine = n(&j, "created_by") == Some(u.id);
    let locked = general_locked(&mut db, &t, jid).await? && !manage;
    let can_general = (mine || handler || manage) && !locked;
    let can_step = handler || manage;
    if !(mine || handler || manage) {
        return Err(deny("Chỉ người tạo, người đang xử lý hoặc quản lý quy trình được sửa phiếu"));
    }
    let empty = Map::new();
    let b = body.as_object().unwrap_or(&empty);
    let mut sets: Vec<(&str, Value)> = vec![];
    if b.contains_key("title") {
        sets.push(("title", json!(text(&body, "title", 500).ok_or_else(|| bad("Tiêu đề phiếu là bắt buộc"))?)));
    }
    if b.contains_key("description") {
        sets.push(("description", json!(text(&body, "description", 20000))));
    }
    if let Some(v) = b.get("urgent").filter(|v| !v.is_null()) {
        sets.push(("urgent", json!(truthy(Some(v)) as i64)));
    }
    if !sets.is_empty() && !can_general {
        return Err(deny(if locked { "Thông tin chung của phiếu đã khóa sau bước đầu tiên — chỉ quản lý quy trình được sửa" } else { "Bạn không được sửa thông tin chung của phiếu" }));
    }
    sets.push(("updated_at", json!(now_str())));

    let cur = db.step(n(&j, "current_step_id")).await?;
    let no_of: HashMap<String, i64> = db.steps_of(n(&t, "id").unwrap_or(0)).await?.iter().map(|x| (s(x, "step_key"), n(x, "step_no").unwrap_or(0))).collect();
    let cur_key = cur.as_ref().map(|c| s(c, "step_key"));
    let cur_no = cur.as_ref().and_then(|c| n(c, "step_no")).unwrap_or(0);
    let prev_mode = s(&t["options"], "prev_edit");
    let allowed = |f: &Value| {
        let k = st(f, "stage_key");
        if k.is_empty() {
            return can_general;
        }
        if cur_key.as_deref() == Some(k) {
            return can_step;
        }
        if cur.is_some() && no_of.get(k).copied().unwrap_or(999) < cur_no {
            return (prev_mode == "open" && can_step) || (prev_mode == "manager" && manage);
        }
        false
    };
    let mut changed: Vec<String> = vec![];
    let mut labels: Vec<String> = vec![];
    let mut merged: Option<Map<String, Value>> = None;
    if let Some(input) = body.get("data").filter(|x| x.is_object()) {
        engine::check_secure_input(&mut db, &u, &t, Some(&j), input).await?;
        let old = engine::full_data(&j);
        let old_of = |f: &Value| old.get(st(f, "key")).cloned().unwrap_or_else(|| fields::empty_of(f));
        for (k, v) in input.as_object().into_iter().flatten() {
            let Some(f) = list(&t, "fields").iter().find(|f| st(f, "key") == k) else { continue };
            if fields::NO_INPUT.contains(&st(f, "type")) || allowed(f) {
                continue;
            }
            if !fields::clean_value(&mut db, f, v, true).await.is_ok_and(|x| x == old_of(f)) {
                let why = if st(f, "stage_key").is_empty() && locked { "thông tin chung đã khóa sau bước đầu tiên" } else { "thuộc bước đã qua hoặc chưa đến, hoặc bạn không phải người xử lý bước" };
                return Err(deny(format!("Trường “{}” chỉ đọc ({why})", st(f, "label"))));
            }
        }
        let draft = |f: &Value| !st(f, "stage_key").is_empty();
        let clean = engine::prepare_data(&mut db, &u, &t, Some(jid), input, Scope { only: &allowed, draft: &draft, partial: true }).await?;
        for f in list(&t, "fields") {
            if let Some(v) = clean.get(st(f, "key")) {
                if *v != old_of(f) {
                    changed.push(s(f, "key"));
                    labels.push(s(f, "label"));
                }
            }
        }
        let mut all = old.clone();
        all.extend(clean);
        merged = Some(all);
    }
    let set_sql: Vec<String> = sets.iter().map(|c| format!("{} = ?", c.0)).collect();
    let mut binds: Vec<Value> = sets.iter().map(|c| c.1.clone()).collect();
    binds.push(json!(jid));
    db.exec(&format!("UPDATE wf_jobs SET {} WHERE id = ?", set_sql.join(", ")), &binds).await?;
    if let Some(mut m) = merged {
        engine::save_data(&mut db, &u, &t, jid, &mut m).await?;
    }
    let what = if labels.is_empty() {
        String::new()
    } else {
        format!(": {}{}", labels.iter().take(15).cloned().collect::<Vec<_>>().join(", "), if labels.len() > 15 { "…" } else { "" })
    };
    let behalf = if !mine && !manage { engine::on_behalf_of(&db, &u, &j) } else { None };
    engine::hist(&mut db, jid, Some(u.id), "update", &format!("cập nhật thông tin phiếu{what}"), behalf).await?;
    db.audit(&u, "workflow_job.update", "workflow_job", jid, &format!("Cập nhật phiếu {}", st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "changed": changed }))
}

// ── Thao tác trên phiếu ──────────────────────────────────────────────────────
fn step_of(body: &Value) -> Step {
    Step { assignee_id: n(body, "assignee_id"), note: text(body, "note", 4000), data: body.get("data").filter(|x| x.is_object()).cloned(), to_step_id: n(body, "to_step_id") }
}

pub async fn action(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path((id, action)): Path<(String, String)>, body: Option<Json<Value>>) -> Out {
    const ACTIONS: [&str; 9] = ["forward", "back", "reassign", "complete", "cancel", "fail", "reopen", "transfer", "archive"];
    if !ACTIONS.contains(&action.as_str()) {
        return Err(nf("API không tồn tại"));
    }
    let body = body.map_or(json!({}), |b| b.0);
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    let jid = n(&j, "id").unwrap_or(0);
    let status = s(&j, "status");
    if status != "active" && !["reopen", "transfer", "archive"].contains(&action.as_str()) {
        return Err(bad("Phiếu đã kết thúc"));
    }
    let code = s(&j, "code");
    if action == "archive" {
        let want = body.get("archived").filter(|v| !v.is_null()).is_none_or(|v| truthy(Some(v)));
        if !(n(&j, "created_by") == Some(u.id) || engine::can_manage_job(&mut db, &u, &j).await?) {
            return Err(deny("Chỉ người tạo phiếu hoặc quản lý quy trình được lưu trữ phiếu"));
        }
        let archived = !st(&j, "archived_at").is_empty();
        if want && status == "active" {
            return Err(bad("Chỉ lưu trữ được phiếu đã kết thúc (hoàn thành, thất bại, đã hủy)"));
        }
        if want == archived {
            return Err(bad(if want { "Phiếu đã được lưu trữ" } else { "Phiếu chưa được lưu trữ" }));
        }
        // Lý do lưu trữ. Mẫu bật `archive_reason_required` thì bắt buộc nhập; không thì
        // rơi về lý do mặc định của mẫu (`auto_archive_reason`), có cũng được, không cũng được.
        let mut ly_do = String::new();
        if want {
            let nhap = st(&body, "reason").trim().to_string();
            if nhap.chars().count() > 200 {
                return Err(bad("Lý do lưu trữ không quá 200 ký tự"));
            }
            let tpl = db.tpl_any(n(&j, "template_id").unwrap_or(0)).await?;
            ly_do = if nhap.is_empty() { st(&tpl["options"], "auto_archive_reason").to_string() } else { nhap };
            if truthy(tpl["options"].get("archive_reason_required")) && ly_do.trim().is_empty() {
                return Err(bad("Quy trình yêu cầu nhập lý do khi lưu trữ phiếu"));
            }
        }
        if want {
            let r = if ly_do.trim().is_empty() { None } else { Some(ly_do.trim()) };
            db.exec("UPDATE wf_jobs SET archived_at = ?, archived_by = ?, archive_reason = ? WHERE id = ?", &p![now_str(), u.id, r, jid]).await?;
        } else {
            db.exec("UPDATE wf_jobs SET archived_at = NULL, archived_by = NULL, archive_reason = NULL WHERE id = ?", &p![jid]).await?;
        }
        let (act, goc) = if want { ("archive", "lưu trữ phiếu") } else { ("unarchive", "bỏ lưu trữ phiếu") };
        let viet = if want && !ly_do.trim().is_empty() { format!("{goc} — {}", ly_do.trim()) } else { goc.to_string() };
        let what = viet.as_str();
        engine::hist(&mut db, jid, Some(u.id), act, what, None).await?;
        db.audit(&u, &format!("workflow_job.{act}"), "workflow_job", jid, &format!("{} phiếu {code}", if want { "Lưu trữ" } else { "Bỏ lưu trữ" })).await?;
        w.commit(db).await?;
        return ok(json!({ "ok": true, "archived": want }));
    }

    let note = text(&body, "note", 4000);
    let need = |k: &str, max: usize, label: &str| text(&body, k, max).ok_or_else(|| bad(format!("{label} là bắt buộc")));
    let mut target = jid;
    let mut copied = Value::Null;
    match action.as_str() {
        "forward" => engine::forward(&mut db, &u, &j, step_of(&body)).await?,
        "complete" => engine::complete(&mut db, &u, &j, step_of(&body)).await?,
        "back" => engine::back(&mut db, &u, &j, n(&body, "to_step_id"), &need("note", 4000, "Lý do trả về")?).await?,
        "reassign" => {
            let to = n(&body, "assignee_id").ok_or_else(|| bad("Người xử lý mới là bắt buộc"))?;
            engine::reassign(&mut db, &u, &j, to, note.as_deref()).await?
        }
        "cancel" => engine::cancel(&mut db, &u, &j, &need("reason", 2000, "Lý do hủy")?).await?,
        "fail" => engine::fail(&mut db, &u, &j, &need("reason", 300, "Lý do thất bại")?, note.as_deref().unwrap_or("")).await?,
        "reopen" => engine::reopen(&mut db, &u, &j, n(&body, "assignee_id"), note.as_deref()).await?,
        _ => {
            let tid = n(&body, "template_id").ok_or_else(|| bad("Quy trình đích là bắt buộc"))?;
            let title = text(&body, "title", 500);
            let (new_id, c) = engine::transfer(&mut db, &u, &j, tid, title.as_deref(), note.as_deref(), n(&body, "assignee_id")).await?;
            target = new_id;
            copied = json!(c);
        }
    }
    let a = db.job_req(target).await?;
    db.audit(&u, &format!("workflow_job.{action}"), "workflow_job", jid, &format!("Thao tác “{}” trên phiếu {code}", visit_results().get(&action).map(text_of).unwrap_or_else(|| action.clone()))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "status": a["status"], "current_step_id": a["current_step_id"], "assignee_id": a["assignee_id"], "id": a["id"], "code": a["code"], "copied": copied }))
}

/// Tuyến tĩnh cho lưu trữ / bỏ lưu trữ (dùng chung lõi `action`).
pub async fn archive(w: Wf, u: AuthUser, h: HeaderMap, Path(id): Path<String>, body: Option<Json<Value>>) -> Out {
    action(w, u, h, Path((id, "archive".into())), body).await
}

// Tuyến tĩnh cho từng thao tác phiếu (dùng chung lõi `action`) — thay cho tuyến `{action}` để "tĩnh thắng tham số".
macro_rules! act_route {
    ($name:ident, $act:literal) => {
        pub async fn $name(w: Wf, u: AuthUser, h: HeaderMap, Path(id): Path<String>, body: Option<Json<Value>>) -> Out {
            action(w, u, h, Path((id, $act.into())), body).await
        }
    };
}
act_route!(act_forward, "forward");
act_route!(act_back, "back");
act_route!(act_reassign, "reassign");
act_route!(act_complete, "complete");
act_route!(act_cancel, "cancel");
act_route!(act_fail, "fail");
act_route!(act_reopen, "reopen");
act_route!(act_transfer, "transfer");

pub async fn followers(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    if !is_involved(&mut db, &u, &j).await? {
        return Err(deny("Bạn không có quyền thay đổi người theo dõi"));
    }
    if !body["user_ids"].is_array() {
        return Err(bad("Người theo dõi là bắt buộc"));
    }
    let jid = n(&j, "id").unwrap_or(0);
    let before: HashSet<i64> = db.followers(jid).await?.into_iter().collect();
    engine::set_followers(&mut db, jid, &ids_of(&body["user_ids"])).await?;
    engine::hist(&mut db, jid, Some(u.id), "followers", "cập nhật người theo dõi", None).await?;
    let added: Vec<i64> = db.followers(jid).await?.into_iter().filter(|x| !before.contains(x)).collect();
    if !added.is_empty() {
        let me = db.name_of(Some(u.id)).await?;
        engine::notify_job(&mut db, &j, &added, &format!("{me} thêm bạn theo dõi phiếu"), None, Some(u.id), "workflow").await?;
    }
    db.audit(&u, "workflow_job.followers", "workflow_job", jid, &format!("Cập nhật người theo dõi phiếu {}", st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true }))
}

pub async fn set_tags(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let j = load_job(&mut db, &u, &id).await?;
    if !is_involved(&mut db, &u, &j).await? {
        return Err(deny("Chỉ người tạo, người xử lý hoặc quản lý quy trình được gắn nhãn phiếu"));
    }
    let raw = body["tags"].as_array().ok_or_else(|| bad("Nhãn là bắt buộc"))?;
    let mut seen = HashSet::new();
    let mut tags = vec![];
    for x in raw {
        let tag: String = text_of(x).split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect();
        if !tag.is_empty() && seen.insert(fields::norm_label(&tag)) {
            tags.push(tag);
        }
    }
    if tags.len() > 10 {
        return Err(bad("Mỗi phiếu tối đa 10 nhãn"));
    }
    let jid = n(&j, "id").unwrap_or(0);
    db.exec("DELETE FROM wf_job_tags WHERE job_id = ?", &p![jid]).await?;
    for tag in &tags {
        db.exec("INSERT OR IGNORE INTO wf_job_tags (job_id, tag, created_by, created_at) VALUES (?, ?, ?, ?)", &p![jid, tag, u.id, now_str()]).await?;
    }
    let what = if tags.is_empty() { "bỏ toàn bộ nhãn".to_string() } else { format!("gắn nhãn: {}", tags.join(", ")) };
    let behalf = engine::on_behalf_of(&db, &u, &j);
    engine::hist(&mut db, jid, Some(u.id), "tags", &what, behalf).await?;
    db.audit(&u, "workflow_job.tags", "workflow_job", jid, &format!("Gắn nhãn phiếu {}", st(&j, "code"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "tags": tags }))
}

/// Mã QR mở đúng phiếu này (cho bản in). Cần đăng nhập và được xem phiếu mới mở được nội dung.
pub async fn qr(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    let mut db = w.read(&u).await?;
    let j = load_job(&mut db, &u, &id).await?;
    let jid = n(&j, "id").unwrap_or(0);
    let mut base = super::extras::setting_str(&mut db, "mail.app_url", "").await?;
    if base.is_empty() {
        let host = h.get("host").and_then(|v| v.to_str().ok()).unwrap_or_default();
        let proto = h.get("x-forwarded-proto").and_then(|v| v.to_str().ok()).filter(|v| *v == "https").unwrap_or("http");
        base = format!("{proto}://{host}");
    }
    let url = format!("{}/ui/workflow?job={jid}", base.trim_end_matches('/'));
    let code = qrcodegen::QrCode::encode_text(&url, qrcodegen::QrCodeEcc::Medium).map_err(|_| bad("Không tạo được mã QR"))?;
    let size = code.size();
    let mut path = String::new();
    for y in 0..size {
        for x in 0..size {
            if code.get_module(x, y) {
                path.push_str(&format!("M{},{}h1v1h-1z", x + 2, y + 2));
            }
        }
    }
    let svg = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {0} {0}\" shape-rendering=\"crispEdges\"><rect width=\"100%\" height=\"100%\" fill=\"#fff\"/><path d=\"{path}\"/></svg>", size + 4);
    ok(json!({ "url": url, "svg": svg }))
}
