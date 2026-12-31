//! Sổ đơn thư: người đứng đơn (PII), phát hiện đơn trùng, điều kiện xử lý, thẩm quyền, thao tác xử lý, giao việc, tống đạt, theo dõi.
//! Nhật ký hệ thống/thông báo chỉ ghi SỐ VÀO SỔ — KHÔNG ghi họ tên, địa chỉ, CCCD, nội dung đơn.

use super::receptions::{files_for, paging};
use super::schedules::{body_of, id_of};
use super::*;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;

pub(super) const DUE_SQL: &str = "(CASE p.status WHEN 'new' THEN p.initial_due WHEN 'processing' THEN p.resolve_due END)";

pub(super) fn petition_rules() -> Vec<Rule> {
    vec![
        rule("received_date", T::Date, "Ngày nhận đơn").req(),
        rule("source", T::Enum, "Nguồn tiếp nhận").req().vals(&SOURCE),
        rule("source_org", T::Str, "Cơ quan chuyển đến").max(300),
        rule("source_doc_no", T::Str, "Số văn bản chuyển").max(100),
        rule("source_doc_date", T::Date, "Ngày văn bản chuyển"),
        rule("reception_id", T::Int, ""),
        rule("petitioner_kind", T::Enum, "Người đứng đơn").vals(&PETITIONER_KIND),
        rule("group_size", T::Int, "Số người đứng đơn").min(1).max(100000),
        rule("petitioners", T::Json, "Người đứng đơn"),
        rule("category", T::Enum, "Phân loại đơn").req().vals(&CATEGORY),
        rule("complaint_round", T::Int, "Lần khiếu nại").min(1).max(2),
        rule("is_multi", T::Bool, ""),
        rule("categories", T::Arr, "Các nội dung của đơn"),
        rule("field", T::Str, "Lĩnh vực").max(200),
        rule("project_ref", T::Str, "").max(40),
        rule("project_name", T::Str, "Dự án liên quan").max(300),
        rule("summary", T::Str, "Tóm tắt nội dung đơn").req().max(20000),
        rule("confidential", T::Bool, ""),
        rule("anonymous", T::Bool, ""),
        rule("conditions", T::Json, "Điều kiện xử lý"),
        rule("decision_known_date", T::Date, "Ngày nhận hoặc biết quyết định, hành vi bị khiếu nại"),
        rule("authority", T::Str, "Thẩm quyền").max(40),
        rule("authority_org", T::Str, "Cơ quan có thẩm quyền").max(300),
        rule("duplicate_of", T::Int, "Đơn trùng với"),
        rule("times_sent", T::Int, "Lần gửi").min(1).max(999),
        rule("note", T::Str, "Ghi chú").max(5000),
        rule("handler_id", T::Int, "Người xử lý"),
        rule("handler_dept_id", T::Int, "Phòng xử lý"),
        rule("create_task", T::Bool, ""),
    ]
}

fn conditions_of(category: &str, input: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    for c in CONDITIONS.as_array().cloned().unwrap_or_default() {
        if let Some(only) = so(&c, "only") {
            if only != category {
                continue;
            }
        }
        out.insert(s(&c, "key"), json!(truthy(input, &s(&c, "key"))));
    }
    out
}

fn person_clean(x: &Value, anonymous: bool) -> R<Value> {
    let t = |k: &str, n: usize| cut(s(x, k).trim(), n);
    let nz = |v: String| if v.is_empty() { Value::Null } else { json!(v) };
    let idn = t("id_number", 20);
    if !idn.is_empty() && !idn.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(bad("Số căn cước chỉ gồm chữ số, chữ cái"));
    }
    let name = t("full_name", 200);
    if name.is_empty() && !anonymous {
        return Err(bad("Nhập họ tên người đứng đơn"));
    }
    Ok(json!({ "full_name": name, "id_number": nz(idn), "address": nz(t("address", 500)), "phone": nz(t("phone", 30)), "is_representative": i64::from(truthy(x, "is_representative")) }))
}

pub(super) async fn clean_petition(db: &SqlitePool, data: &mut Map<String, Value>, cur: Option<&Value>) -> R<()> {
    let mut m = cur.and_then(|c| c.as_object().cloned()).unwrap_or_default();
    for (k, v) in data.iter() {
        m.insert(k.clone(), v.clone());
    }
    let mv = Value::Object(m);
    let c = cfg(db).await;
    if let Some(pv) = data.get("petitioners").cloned() {
        let arr = pv.as_array().cloned().unwrap_or_default();
        if arr.len() > 500 {
            return Err(bad("Tối đa 500 người đứng đơn"));
        }
        let anon = truthy(&mv, "anonymous");
        let mut list = vec![];
        for x in &arr {
            let p = person_clean(if x.is_object() { x } else { &Value::Null }, anon)?;
            if !s(&p, "full_name").is_empty() || so(&p, "address").is_some() {
                list.push(p);
            }
        }
        if list.is_empty() && !anon {
            return Err(bad("Nhập ít nhất một người đứng đơn (hoặc đánh dấu đơn không rõ họ tên)"));
        }
        data.insert("petitioners".into(), Value::Array(list));
    }
    if data.contains_key("category") || data.contains_key("complaint_round") {
        let r = if s(&mv, "category") == "khieu_nai" && io(&mv, "complaint_round") == Some(2) { 2 } else { 1 };
        data.insert("complaint_round".into(), json!(r));
    }
    if let Some(cv) = data.get("categories").cloned() {
        let list: Vec<Value> = cv.as_array().cloned().unwrap_or_default().into_iter().filter(|x| x.as_str().is_some_and(|t| has_key(&CATEGORY, t))).collect();
        data.insert("categories".into(), json!(Value::Array(list).to_string()));
    }
    for k in ["is_multi", "anonymous"] {
        if let Some(v) = data.get(k).cloned() {
            data.insert(k.into(), json!(i64::from(v.as_i64().unwrap_or(0) != 0)));
        }
    }
    if s(&mv, "category") == "to_cao" {
        data.insert("confidential".into(), json!(1));
    } else if let Some(v) = data.get("confidential").cloned() {
        data.insert("confidential".into(), json!(i64::from(v.as_i64().unwrap_or(0) != 0)));
    }
    if let Some(a) = data.get("authority").and_then(|x| x.as_str()).filter(|a| !a.is_empty()) {
        if !c["authorities"].as_array().is_some_and(|l| l.iter().any(|x| s(x, "value") == a)) {
            return Err(bad("Thẩm quyền không hợp lệ"));
        }
    }
    if data.contains_key("conditions") || data.contains_key("category") {
        let input = match data.get("conditions") {
            Some(v) => v.clone(),
            None => jv(&mv, "conditions", json!({})),
        };
        let conds = conditions_of(&s(&mv, "category"), &input);
        let all_ok = conds.values().all(|v| v.as_bool().unwrap_or(false));
        data.insert("conditions".into(), json!(Value::Object(conds).to_string()));
        data.insert("eligible".into(), json!(i64::from(all_ok)));
    }
    if let Some(d) = data.get("duplicate_of").and_then(|x| x.as_i64()).filter(|d| *d != 0) {
        let ok_dup = get_petition(db, d).await.is_some() && cur.map_or(true, |p| vi(p, "id") != d);
        if !ok_dup {
            return Err(bad("Đơn trùng không hợp lệ"));
        }
    }
    if data.contains_key("source") && s(&mv, "source") != "transfer" {
        let so_ = data.get("source_org").cloned().filter(|x| x.as_str().is_some_and(|t| !t.is_empty())).unwrap_or(Value::Null);
        data.insert("source_org".into(), so_);
    }
    if data.contains_key("project_ref") || data.contains_key("project_name") {
        let dv = Value::Object(data.clone());
        let (r, n) = resolve_project(db, so(&dv, "project_ref").as_deref(), so(&dv, "project_name").as_deref()).await?;
        data.insert("project_ref".into(), r.map_or(Value::Null, Value::from));
        data.insert("project_name".into(), n.map_or(Value::Null, Value::from));
    }
    if data.get("received_date").and_then(|x| x.as_str()).is_some_and(|d| d > today().as_str()) {
        return Err(bad("Ngày nhận đơn không được sau ngày hôm nay"));
    }
    Ok(())
}

/// Giao xử lý (cập nhật người xử lý, tạo/hủy công việc, thông báo). Trả task_id.
pub(super) async fn assign_handler(db: &SqlitePool, u: &User, p: &Value, handler: i64, dept: Option<i64>, create_task_: bool, due_date: Option<String>, note: Option<String>) -> R<Option<i64>> {
    let prev_task = io(p, "task_id");
    let changed = Some(handler) != io(p, "handler_id");
    let mut task_id = prev_task;
    if changed && prev_task.is_some() {
        cancel_task(db, p).await;
    }
    if changed {
        task_id = None;
    }
    if create_task_ && (changed || prev_task.is_none()) {
        let due = due_date.or_else(|| current_due(p));
        if let Some(t) = create_task(db, u, p, handler, due, note.as_deref()).await {
            task_id = Some(t);
        }
    }
    run(db, "UPDATE ct_petitions SET handler_id = ?, handler_dept_id = ?, task_id = ?, updated_at = ? WHERE id = ?", &[P::I(handler), p_i(dept.filter(|d| *d != 0)), p_i(task_id), P::S(now()), P::I(vi(p, "id"))]).await?;
    let hn = user_name(db, Some(handler)).await;
    let dn = if dept.is_some_and(|d| d != 0) { format!(" ({})", dept_name(db, dept).await) } else { String::new() };
    let tk = if task_id.is_some() && task_id != prev_task { ", tạo công việc" } else { "" };
    let nt = note.as_deref().filter(|n| !n.is_empty()).map_or(String::new(), |n| format!(": {n}"));
    hist(db, "petition", vi(p, "id"), Some(u.id), "assign", &format!("giao {hn} xử lý{dn}{tk}{nt}")).await;
    if changed {
        let due = current_due(p).map(|d| format!("Hạn: {}", fmt_vn(&d)));
        notify_petition(db, &[handler], p, &format!("{} giao bạn xử lý {}", user_name(db, Some(u.id)).await, safe_title(p)), due.as_deref(), Some(u.id), "citizen.assign", true).await;
    }
    Ok(task_id)
}

/// Tạo đơn (vào sổ trực tiếp, từ lượt tiếp, khiếu nại lần hai). Trả `{id, code, lookup_code, initial_due, times_sent, duplicate_of}`.
pub(super) async fn create_petition(svc: &CitizenService, u: &User, body: &Value) -> R<Value> {
    let db = &svc.db;
    need(can_receive(u), "Chỉ người được giao tiếp nhận đơn được vào sổ đơn thư")?;
    let mut data = validate(body, &petition_rules(), false)?;
    if !data.contains_key("petitioners") {
        data.insert("petitioners".into(), json!([]));
    }
    clean_petition(db, &mut data, None).await?;
    let people: Vec<Value> = data.remove("petitioners").and_then(|v| v.as_array().cloned()).unwrap_or_default();
    let create_task_flag = data.remove("create_task").and_then(|v| v.as_i64());
    let handler = data.remove("handler_id").and_then(|v| v.as_i64()).filter(|h| *h != 0);
    if let Some(h) = handler {
        if !is_active_user(db, h).await {
            return Err(bad("Người xử lý không hợp lệ"));
        }
    }
    let dv = Value::Object(data.clone());
    if let Some(rid) = io(&dv, "reception_id").filter(|r| *r != 0) {
        let Some(rc) = get_reception(db, rid).await else { return Err(bad("Lượt tiếp không tồn tại")) };
        if io(&rc, "petition_id").is_some() {
            return Err(bad("Lượt tiếp này đã được vào sổ đơn thư"));
        }
    }
    if io(&dv, "times_sent").is_none() {
        let dups: Vec<Value> = find_duplicates(db, &people, &s(&dv, "summary"), so(&dv, "category").as_deref(), None, None).await.into_iter().filter(|x| truthy(x, "same_person")).collect();
        data.insert("times_sent".into(), json!(dups.len() as i64 + 1));
        if io(&dv, "duplicate_of").filter(|d| *d != 0).is_none() {
            if let Some(f) = dups.first() {
                data.insert("duplicate_of".into(), json!(vi(f, "id")));
            }
        }
    }
    let c = cfg(db).await;
    let cal = Cal::load(db).await;
    let t = now();
    let guard = CODE_LOCK.lock().await;
    let (code, year, seq) = next_code(db, "ct_petitions", "DT").await;
    let lookup = new_lookup_code(db).await?;
    let dv = Value::Object(data.clone());
    let category = s(&dv, "category");
    let round = io(&dv, "complaint_round").unwrap_or(1);
    let mut row = data.clone();
    set(&mut row, "code", code.clone());
    set(&mut row, "code_year", year);
    set(&mut row, "code_seq", seq);
    set(&mut row, "lookup_code", lookup.clone());
    set(&mut row, "complaint_round", round);
    set(&mut row, "status", "new");
    let initial = initial_due(&cal, &c, &dv, None);
    set(&mut row, "initial_due", initial.clone().map_or(Value::Null, Value::from));
    set(&mut row, "confidential", i64::from(truthy(&dv, "confidential")));
    set(&mut row, "is_multi", i64::from(truthy(&dv, "is_multi")));
    set(&mut row, "anonymous", i64::from(truthy(&dv, "anonymous")));
    if !row.contains_key("conditions") {
        set(&mut row, "conditions", Value::Object(conditions_of(&category, &json!({}))).to_string());
    }
    if !row.contains_key("eligible") {
        set(&mut row, "eligible", 0);
    }
    set(&mut row, "handler_id", Value::Null);
    set(&mut row, "created_by", u.id);
    set(&mut row, "created_at", t.clone());
    set(&mut row, "updated_at", t.clone());
    let id = db_insert(db, "ct_petitions", &row).await?;
    drop(guard);
    save_petitioners(db, id, &people).await?;
    if let Some(rid) = io(&dv, "reception_id").filter(|r| *r != 0) {
        run(db, "UPDATE ct_receptions SET petition_id = ?, result = 'petition', updated_at = ? WHERE id = ?", &[P::I(id), P::S(t.clone()), P::I(rid)]).await?;
        // Đơn bí mật (tố cáo luôn bí mật) vào sổ từ lượt tiếp ⇒ lượt tiếp cũng bí mật, kể cả khi lượt tiếp ghi loại khác.
        if truthy(&dv, "confidential") {
            sync_reception_secret(db, u.id, Some(rid), id).await?;
        }
    }
    let ts = io(&dv, "times_sent").unwrap_or(1);
    hist(
        db, "petition", id, Some(u.id), "create",
        &format!("vào sổ đơn thư ({}){}", lab(&SOURCE, &s(&dv, "source")), if ts > 1 { format!(", gửi lần thứ {ts}") } else { String::new() }),
    )
    .await;
    let p = get_petition(db, id).await.unwrap_or_else(|| json!({ "id": id }));
    if let Some(h) = handler {
        let flag = create_task_flag.map_or_else(|| truthy(&c, "create_task_default"), |f| f != 0);
        assign_handler(db, u, &p, h, io(&dv, "handler_dept_id"), flag, None, None).await?;
    }
    audit(db, u.id, "citizen.petition.create", "citizen_petition", Some(id), &format!("Vào sổ đơn {code}")).await;
    let managers = users_with_perm(db, MANAGE).await;
    notify_petition(
        db, &managers, &p, &format!("Đơn mới {} chờ xử lý ban đầu", safe_title(&p)),
        Some(&format!("Hạn xử lý ban đầu: {}", fmt_vn(&initial.clone().unwrap_or_default()))), Some(u.id), "citizen.petition", false,
    )
    .await;
    // Người vào sổ không được xem danh tính của đơn bí mật trùng người ⇒ không báo "gửi lần thứ N"/đơn trùng trong phản hồi.
    let dvw = dup_view(db, u, &p).await;
    let dup_of = if dvw.hide_link { Value::Null } else { dv.get("duplicate_of").cloned().unwrap_or(Value::Null) };
    Ok(json!({ "id": id, "code": code, "lookup_code": lookup, "initial_due": initial, "times_sent": if dvw.masked { dvw.times } else { ts }, "duplicate_of": dup_of }))
}

pub(super) async fn list_item(db: &SqlitePool, cal: &Cal, c: &Value, u: &User, p: &Value) -> Value {
    let people = petitioners_of(db, vi(p, "id")).await;
    let dvw = dup_view(db, u, p).await;
    let times = if dvw.masked { json!(dvw.times) } else { p["times_sent"].clone() };
    json!({
        "id": p["id"], "code": p["code"], "received_date": p["received_date"], "source": p["source"], "category": p["category"], "complaint_round": p["complaint_round"],
        "is_multi": truthy(p, "is_multi"), "petitioner": petitioner_label(u, p, &people), "people_count": people.len(), "summary": cut(&s(p, "summary"), 220),
        "status": p["status"], "due": current_due(p), "due_state": due_state(cal, c, p, &today()), "handler_id": p["handler_id"], "handler_name": user_name(db, io(p, "handler_id")).await,
        "confidential": truthy(p, "confidential"), "times_sent": times, "eligible": p["eligible"], "closed_at": p["closed_at"], "on_time": on_time(p),
        "result_kind": p["result_kind"], "authority": p["authority"],
    })
}

fn visible_where(u: &User, alias: &str) -> (String, Vec<P>) {
    if can_see_all(u) { ("1=1".into(), vec![]) } else { (format!("({alias}.handler_id = ? OR {alias}.created_by = ?)"), vec![P::I(u.id), P::I(u.id)]) }
}

pub(super) fn q_where(u: &User, q: &HashMap<String, String>, cal: &Cal, c: &Value) -> (String, Vec<P>) {
    let g = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let (vw, vp) = visible_where(u, "p");
    let mut w = vec!["p.deleted_at IS NULL".to_string(), vw];
    let mut ps = vp;
    let d = today();
    match g("status") {
        "open" => w.push("p.status IN ('new','processing','suspended')".into()),
        "closed" => w.push("p.status NOT IN ('new','processing','suspended')".into()),
        st if has_key(&STATUS, st) => {
            w.push("p.status = ?".into());
            ps.push(p_s(st));
        }
        _ => {}
    }
    if g("due") == "overdue" {
        w.push(format!("{DUE_SQL} < ?"));
        ps.push(p_s(&d));
    }
    if g("due") == "soon" {
        w.push(format!("{DUE_SQL} >= ? AND {DUE_SQL} <= ?"));
        ps.extend([p_s(&d), P::S(cal.add_working(&d, num_of(c, "remind_days")))]);
    }
    if g("scope") == "mine" {
        w.push("p.handler_id = ?".into());
        ps.push(P::I(u.id));
    }
    if has_key(&CATEGORY, g("category")) {
        w.push("p.category = ?".into());
        ps.push(p_s(g("category")));
    }
    if has_key(&SOURCE, g("source")) {
        w.push("p.source = ?".into());
        ps.push(p_s(g("source")));
    }
    if let Some(h) = g("handler_id").parse::<i64>().ok().filter(|h| *h != 0) {
        w.push("p.handler_id = ?".into());
        ps.push(P::I(h));
    }
    if is_ymd(g("from")) {
        w.push("p.received_date >= ?".into());
        ps.push(p_s(g("from")));
    }
    if is_ymd(g("to")) {
        w.push("p.received_date <= ?".into());
        ps.push(p_s(g("to")));
    }
    if g("dup") == "1" {
        if can_secret(u) {
            w.push("(p.duplicate_of IS NOT NULL OR p.times_sent > 1)".into());
        } else {
            // Người không được xem danh tính đơn bí mật: bỏ khỏi bộ lọc "đơn trùng" chính đơn bí mật, đơn trùng VỚI đơn bí
            // mật, và không tính lần gửi do đơn bí mật của cùng người tạo ra (khớp `dup_view`).
            w.push(format!(
                "((p.confidential = 0 OR p.created_by = ?) AND NOT EXISTS (SELECT 1 FROM ct_petitions c WHERE c.id = p.duplicate_of AND c.deleted_at IS NULL \
                 AND COALESCE(c.confidential, 0) <> 0 AND COALESCE(c.created_by, 0) <> ?) AND (COALESCE(p.duplicate_of, 0) <> 0 OR p.times_sent - {HIDDEN_PRIOR_SQL} > 1))"
            ));
            ps.extend([P::I(u.id), P::I(u.id), P::I(u.id)]);
        }
    }
    let t = cut(g("q").trim(), 100);
    if !t.is_empty() {
        let (secret_ok, mut sp) = if can_secret(u) { ("1=1".to_string(), vec![]) } else { ("(p.confidential = 0 OR p.created_by = ?)".to_string(), vec![P::I(u.id)]) };
        // So khớp số CCCD đủ chỉ dành cho người được xem CCCD đầy đủ — người chỉ thấy `********4321` không dò được số.
        let ds = if can_receive(u) { digits(&t) } else { String::new() };
        let idc = if ds.len() >= 6 { "OR x.id_norm = ?" } else { "" };
        w.push(format!(
            "(p.code LIKE ? OR p.summary LIKE ? OR p.lookup_code = ? OR ({secret_ok} AND EXISTS (SELECT 1 FROM ct_petitioners x WHERE x.petition_id = p.id AND (x.name_norm LIKE ? {idc}))))"
        ));
        ps.extend([P::S(format!("%{t}%")), P::S(format!("%{t}%")), P::S(t.to_uppercase())]);
        ps.append(&mut sp);
        ps.push(P::S(format!("%{}%", norm(&t))));
        if ds.len() >= 6 {
            ps.push(P::S(ds));
        }
    }
    (w.join(" AND "), ps)
}
pub(super) fn num_of(v: &Value, k: &str) -> i64 {
    match v.get(k) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) as i64,
        Some(Value::String(t)) => t.trim().parse().unwrap_or(0),
        _ => 0,
    }
}

pub(super) async fn list(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    list_of(&db, &u, &q).await
}

/// Cùng bộ lọc với `GET /petitions` nhưng nhận trong THÂN yêu cầu: họ tên/số CCCD dùng để tìm không nằm trên URL
/// (URL dễ lọt vào nhật ký truy cập, lịch sử trình duyệt, proxy).
pub(super) async fn search(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    list_of(&db, &u, &body_filters(&body_of(body))).await
}

async fn list_of(db: &SqlitePool, u: &User, q: &HashMap<String, String>) -> Out {
    let (db, u) = (db.clone(), u.clone());
    let (page, size, off) = paging(q, 30, 1000);
    let (cal, c) = (Cal::load(&db).await, cfg(&db).await);
    let (w, mut ps) = q_where(&u, q, &cal, &c);
    let total = crate::tables_svc::count(&db, &format!("SELECT COUNT(*) FROM ct_petitions p WHERE {w}"), &ps).await;
    let order = if q.get("sort").map(String::as_str) == Some("due") { format!("COALESCE({DUE_SQL}, '9999'), p.id") } else { "p.received_date DESC, p.id DESC".into() };
    ps.extend([P::I(size), P::I(off)]);
    let rows = all(&db, &format!("SELECT p.* FROM ct_petitions p WHERE {w} ORDER BY {order} LIMIT ? OFFSET ?"), &ps).await;
    let mut items = vec![];
    for p in &rows {
        items.push(list_item(&db, &cal, &c, &u, p).await);
    }
    ok(json!({ "items": items, "total": total, "page": page, "size": size, "can_create": can_receive(&u), "see_all": can_see_all(&u) }))
}

pub(super) async fn check_duplicates(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need(can_receive(&u) || can_handle(&u), NO_PERM)?;
    let b = body_of(body);
    // Số CCCD gửi lên chỉ được dùng để so khớp khi người gọi được xem CCCD đầy đủ (không thì thành phép thử "số này đúng không").
    let with_id = can_receive(&u);
    let people: Vec<Value> = b["petitioners"].as_array().cloned().unwrap_or_default().into_iter().take(50)
        .map(|x| json!({ "full_name": s(&x, "full_name"), "id_number": if with_id { s(&x, "id_number") } else { String::new() }, "address": s(&x, "address") }))
        .collect();
    let cat = so(&b, "category").filter(|c| has_key(&CATEGORY, c));
    let list = find_duplicates(&db, &people, &cut(&s(&b, "summary"), 20000), cat.as_deref(), io(&b, "exclude_id"), Some(&u)).await;
    let mut out = vec![];
    for x in list {
        if get_petition(&db, vi(&x, "id")).await.is_some_and(|p| can_view_petition(&u, &p)) {
            out.push(x);
        }
    }
    ok(Value::Array(out))
}

/// Vào sổ đơn thư.
///
/// **Phát sự kiện `citizen.petition.created` sang Node sau khi vào sổ xong.** Bản Node vẫn phát sự
/// kiện này (`server/modules/citizen/routes.js:598`), nhưng tuyến này nay do Rust xử lý, nên nếu
/// không phát lại thì **webhook đã đăng ký và các liên kết tự động của sổ đơn thư không chạy nữa** —
/// đúng lớp lỗi mà `crate::events` nói ở đầu tệp, và cổng kiểm hợp đồng không thấy được vì nó chỉ
/// đối chiếu phản hồi HTTP. Trường gửi đi **giữ y như bản Node**: chỉ mã đơn và phân loại, **không
/// có danh tính người gửi đơn** (kể cả đơn thường), nên không mở thêm đường lộ thông tin nào.
pub(super) async fn create(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let p = create_petition(&svc, &u, &body_of(body)).await?;
    st.events.emit("citizen.petition.created", json!({
        "id": vi(&p, "id"), "type": "citizen_petition", "title": format!("Đơn {}", vs(&p, "code")), "code": p["code"],
        "category": p["category"], "source": p["source"], "received_date": p["received_date"], "actor_id": u.id,
    }));
    ok(p)
}

async fn link_of(db: &SqlitePool, u: &User, id: Option<i64>) -> Value {
    let Some(id) = id else { return Value::Null };
    match get_petition(db, id).await {
        Some(x) => json!({ "id": vi(&x, "id"), "code": x["code"], "status": x["status"], "can_view": can_view_petition(u, &x) }),
        None => Value::Null,
    }
}

async fn petition_out(db: &SqlitePool, u: &User, p: &Value) -> Value {
    let pid = vi(p, "id");
    let (c, cal) = (cfg(db).await, Cal::load(db).await);
    let people: Vec<Value> = petitioners_of(db, pid).await.iter().map(|x| mask_person(u, p, x)).collect();
    let dvw = dup_view(db, u, p).await;
    let dup = match io(p, "duplicate_of") {
        Some(d) if !dvw.hide_link => get_petition(db, d).await,
        _ => None,
    };
    let task = match io(p, "task_id") {
        Some(t) => one(db, "SELECT id, status, due_date, assignee_id FROM tasks WHERE id = ?", &[P::I(t)]).await,
        None => None,
    };
    let job = match io(p, "workflow_job_id") {
        Some(j) if one(db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='wf_jobs'", &[]).await.is_some() => one(db, "SELECT id, code, status FROM wf_jobs WHERE id = ?", &[P::I(j)]).await,
        _ => None,
    };
    let vis = identity_visible(u, p);
    let mut deliveries = all(
        db,
        "SELECT d.*, u.full_name AS created_by_name FROM ct_deliveries d LEFT JOIN users u ON u.id = d.created_by WHERE d.petition_id = ? AND d.deleted_at IS NULL ORDER BY COALESCE(d.doc_date, d.created_at), d.id",
        &[P::I(pid)],
    )
    .await;
    if !vis {
        for d in &mut deliveries {
            if so(d, "recipient").is_some() {
                d["recipient"] = json!(SECRET);
            } else {
                d["recipient"] = Value::Null;
            }
        }
    }
    let mut o = p.clone();
    let label = petitioner_label(u, p, &people);
    o["conditions"] = jv(p, "conditions", json!({}));
    o["categories"] = jv(p, "categories", json!([]));
    o["petitioners"] = json!(people);
    o["petitioner"] = json!(label);
    o["identity_hidden"] = json!(!vis);
    o["cccd_full"] = json!(cccd_visible(u, p));
    o["lookup_code"] = if can_see_all(u) || can_work_petition(u, p) { p["lookup_code"].clone() } else { Value::Null };
    o["due"] = json!(current_due(p));
    o["due_state"] = due_state(&cal, &c, p, &today());
    o["on_time"] = on_time(p);
    o["type_key"] = json!(type_key(p));
    o["type_cfg"] = type_cfg(&c, p);
    o["authority_label"] = json!(authority_label(&c, &s(p, "authority")));
    o["handler_name"] = json!(user_name(db, io(p, "handler_id")).await);
    o["handler_dept_name"] = json!(dept_name(db, io(p, "handler_dept_id")).await);
    o["created_by_name"] = json!(user_name(db, io(p, "created_by")).await);
    o["duplicate"] = match &dup {
        Some(d) => json!({ "id": vi(d, "id"), "code": d["code"], "status": d["status"], "can_view": can_view_petition(u, d) }),
        None => Value::Null,
    };
    if dvw.hide_link {
        o["duplicate_of"] = Value::Null;
    }
    if dvw.masked {
        o["times_sent"] = json!(dvw.times);
    }
    // Đơn gửi lại: không nối đơn này với đơn bí mật mà người xem không được biết người đứng đơn (và ngược lại).
    o["duplicated_by"] = if !vis {
        json!([])
    } else if can_secret(u) {
        json!(all(db, "SELECT id, code, status FROM ct_petitions WHERE duplicate_of = ? AND deleted_at IS NULL ORDER BY id", &[P::I(pid)]).await)
    } else {
        json!(all(db, "SELECT id, code, status FROM ct_petitions WHERE duplicate_of = ? AND deleted_at IS NULL AND (confidential = 0 OR created_by = ?) ORDER BY id", &[P::I(pid), P::I(u.id)]).await)
    };
    o["prev"] = link_of(db, u, io(p, "prev_petition_id")).await;
    o["next"] = link_of(db, u, io(p, "next_petition_id")).await;
    o["reception"] = match io(p, "reception_id") {
        Some(r) => one(db, "SELECT id, code, received_at FROM ct_receptions WHERE id = ?", &[P::I(r)]).await.unwrap_or(Value::Null),
        None => Value::Null,
    };
    o["task"] = task.unwrap_or(Value::Null);
    o["workflow_job"] = job.unwrap_or(Value::Null);
    o["deliveries"] = json!(deliveries);
    o["followups"] = json!(
        all(db, "SELECT f.*, u.full_name AS created_by_name FROM ct_followups f LEFT JOIN users u ON u.id = f.created_by WHERE f.petition_id = ? ORDER BY f.date, f.id", &[P::I(pid)]).await
    );
    o["history"] = json!(history_view(history_of(db, "petition", pid).await, !vis, dvw.masked));
    // Tệp của đơn bí mật (bản quét đơn có họ tên, chữ ký): người không được xem danh tính chỉ biết CÓ bao nhiêu tệp.
    let (files, files_hidden) = files_view(files_for(db, u, "citizen_petition", pid).await, vis);
    o["files"] = json!(files);
    if let Some(n) = files_hidden {
        o["files_hidden"] = json!(n);
    }
    let open = OPEN_STATUS.contains(&s(p, "status").as_str());
    o["can"] = json!({
        "edit": can_edit_petition(u, p) && open, "decide": can_decide_petition(u, p), "work": can_work_petition(u, p),
        "assign": can_decide_petition(u, p) || can_manage(u), "manage": can_manage(u), "receive": can_receive(u),
        "workflow": can_decide_petition(u, p) && s(p, "category") != "to_cao" && io(p, "workflow_job_id").is_none(),
        "documents": can_work_petition(u, p) || can_receive(u),
    });
    o
}

#[derive(Clone, Copy, Default)]
struct Need {
    work: bool,
    decide: bool,
}
async fn load_petition(db: &SqlitePool, u: &User, id: &str, n: Need) -> R<Value> {
    let id = id_of(id)?;
    let Some(p) = get_petition(db, id).await else { return Err(not_found("Không tìm thấy đơn")) };
    need(can_view_petition(u, &p), "Bạn không có quyền xem đơn này")?;
    if n.work {
        need(can_work_petition(u, &p), "Bạn không được giao xử lý đơn này")?;
    }
    if n.decide {
        need(can_decide_petition(u, &p), "Chỉ người có quyền xử lý đơn được thực hiện thao tác này")?;
    }
    Ok(p)
}

pub(super) async fn detail(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let p = load_petition(&db, &u, &id, Need::default()).await?;
    ok(petition_out(&db, &u, &p).await)
}

pub(super) async fn update(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let p = load_petition(&db, &u, &id, Need::default()).await?;
    need(can_edit_petition(&u, &p), "Bạn không có quyền sửa đơn này")?;
    if !OPEN_STATUS.contains(&s(&p, "status").as_str()) {
        return Err(bad("Đơn đã kết thúc xử lý, không sửa được (dùng Mở lại nếu cần)"));
    }
    let mut b = body_of(body);
    let vis = identity_visible(&u, &p);
    let dvw = dup_view(&db, &u, &p).await;
    if let Some(o) = b.as_object_mut() {
        if !vis {
            o.remove("petitioners");
        }
        // Liên kết đơn trùng/lần gửi đang bị che với người sửa: không nhận lại giá trị che từ biểu mẫu (kẻo xoá mất liên kết thật).
        if dvw.masked {
            o.remove("duplicate_of");
            o.remove("times_sent");
        }
        for k in ["handler_id", "handler_dept_id", "create_task", "reception_id"] {
            o.remove(k);
        }
    }
    let mut data = validate(&b, &petition_rules(), true)?;
    clean_petition(&db, &mut data, Some(&p)).await?;
    // Gỡ chế độ giữ bí mật (đổi cờ, hoặc đổi phân loại kèm cờ) chỉ dành cho người được xem danh tính — từ chối rõ ràng.
    let cur_secret = truthy(&p, "confidential");
    let next_secret = next_flag(&data, cur_secret);
    let flag = flag_change(cur_secret, next_secret, vis);
    if flag == FlagChange::Denied {
        return Err(forbid(MSG_UNSECRET));
    }
    let dv = Value::Object(data.clone());
    if s(&p, "status") != "new"
        && ((so(&dv, "category").is_some_and(|c| c != s(&p, "category"))) || (io(&dv, "complaint_round").is_some_and(|r| Some(r) != io(&p, "complaint_round"))))
    {
        return Err(bad("Không đổi phân loại đơn sau khi đã thụ lý"));
    }
    let mut people = data.remove("petitioners").and_then(|v| v.as_array().cloned());
    // CCCD hiển thị dạng che: giữ số cũ nếu người sửa không được xem đầy đủ
    if let Some(list) = people.as_mut() {
        if !cccd_visible(&u, &p) {
            let old = petitioners_of(&db, vi(&p, "id")).await;
            restore_masked_ids(list, &old);
        }
    }
    if s(&p, "status") == "new" && (data.contains_key("category") || data.contains_key("complaint_round") || data.contains_key("received_date")) && !truthy(&p, "initial_extended") {
        let (c, cal) = (cfg(&db).await, Cal::load(&db).await);
        let mut merged = p.clone();
        for (k, v) in &data {
            merged[k.as_str()] = v.clone();
        }
        data.insert("initial_due".into(), initial_due(&cal, &c, &merged, None).map_or(Value::Null, Value::from));
    }
    set(&mut data, "updated_at", now());
    db_update(&db, "ct_petitions", vi(&p, "id"), &data).await?;
    if let Some(l) = people {
        save_petitioners(&db, vi(&p, "id"), &l).await?;
    }
    hist(&db, "petition", vi(&p, "id"), Some(u.id), "update", "cập nhật thông tin đơn").await;
    let flag_text = match flag {
        FlagChange::On => Some(HIST_SECRET_ON),
        FlagChange::Off => Some(HIST_SECRET_OFF),
        _ => None,
    };
    if let Some(t) = flag_text {
        hist(&db, "petition", vi(&p, "id"), Some(u.id), "confidential", t).await;
    }
    // Đơn (đang/vừa) bí mật có gắn lượt tiếp ⇒ lượt tiếp cũng phải bí mật.
    if next_secret {
        sync_reception_secret(&db, u.id, io(&p, "reception_id"), vi(&p, "id")).await?;
    }
    audit(&db, u.id, "citizen.petition.update", "citizen_petition", Some(vi(&p, "id")), &format!("Cập nhật đơn {}", s(&p, "code"))).await;
    if let Some(t) = flag_text {
        audit(&db, u.id, "citizen.petition.confidential", "citizen_petition", Some(vi(&p, "id")), &format!("Đơn {}: {t}", s(&p, "code"))).await;
    }
    ok(json!({ "ok": true }))
}

pub(super) async fn remove(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let p = load_petition(&db, &u, &id, Need::default()).await?;
    need(can_manage(&u), "Chỉ người quản lý công tác tiếp công dân được xóa đơn")?;
    let reason = s(&body_of(body), "reason").trim().to_string();
    if reason.is_empty() {
        return Err(bad("Nhập lý do xóa"));
    }
    let pid = vi(&p, "id");
    run(&db, "UPDATE ct_petitions SET deleted_at = ?, deleted_by = ?, delete_reason = ? WHERE id = ?", &[P::S(now()), P::I(u.id), P::S(cut(&reason, 500)), P::I(pid)]).await?;
    if let Some(r) = io(&p, "reception_id") {
        run(&db, "UPDATE ct_receptions SET petition_id = NULL WHERE id = ? AND petition_id = ?", &[P::I(r), P::I(pid)]).await?;
    }
    cancel_task(&db, &p).await;
    hist(&db, "petition", pid, Some(u.id), "delete", &format!("xóa đơn khỏi sổ: {reason}")).await;
    audit(&db, u.id, "citizen.petition.delete", "citizen_petition", Some(pid), &format!("Xóa đơn {}", s(&p, "code"))).await;
    ok(json!({ "ok": true }))
}

pub(super) async fn assign(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let p = load_petition(&db, &u, &id, Need::default()).await?;
    need(can_decide_petition(&u, &p) || can_manage(&u), "Bạn không có quyền giao xử lý đơn")?;
    if !OPEN_STATUS.contains(&s(&p, "status").as_str()) {
        return Err(bad("Đơn đã kết thúc xử lý"));
    }
    let rules = vec![
        rule("handler_id", T::Int, "Người xử lý").req(), rule("handler_dept_id", T::Int, ""), rule("create_task", T::Bool, ""),
        rule("due_date", T::Date, "Hạn công việc"), rule("note", T::Str, "").max(1000),
    ];
    let b = Value::Object(validate(&body_of(body), &rules, false)?);
    let handler = io(&b, "handler_id").unwrap_or(0);
    if !is_active_user(&db, handler).await {
        return Err(bad("Người xử lý không hợp lệ"));
    }
    let tid = assign_handler(&db, &u, &p, handler, io(&b, "handler_dept_id"), truthy(&b, "create_task"), so(&b, "due_date"), so(&b, "note")).await?;
    audit(&db, u.id, "citizen.petition.assign", "citizen_petition", Some(vi(&p, "id")), &format!("Giao xử lý đơn {} cho {}", s(&p, "code"), user_name(&db, Some(handler)).await)).await;
    ok(json!({ "ok": true, "task_id": tid }))
}

// ───────────────────────────── thao tác xử lý ─────────────────────────────
#[derive(Clone, Copy, PartialEq)]
enum Lvl {
    Decide,
    Work,
    Manage,
}
fn doc_rules() -> Vec<Rule> {
    vec![rule("doc_no", T::Str, "Số văn bản").max(100), rule("doc_date", T::Date, "Ngày văn bản")]
}
fn with(mut v: Vec<Rule>, more: Vec<Rule>) -> Vec<Rule> {
    v.extend(more);
    v
}
fn action_def(act: &str) -> Option<(Lvl, Vec<Rule>)> {
    let reason = |l: &'static str| rule("reason", T::Str, l).req().max(2000);
    Some(match act {
        "accept" => (Lvl::Decide, with(doc_rules(), vec![rule("accepted_date", T::Date, "Ngày thụ lý"), rule("note", T::Str, "").max(2000)])),
        "reject" => (Lvl::Decide, with(doc_rules(), vec![reason("Lý do không thụ lý")])),
        "guide" => (Lvl::Decide, with(doc_rules(), vec![rule("to_org", T::Str, "Cơ quan có thẩm quyền").req().max(300), rule("note", T::Str, "").max(2000)])),
        "forward" => (Lvl::Decide, with(doc_rules(), vec![rule("to_org", T::Str, "Cơ quan nhận đơn chuyển").req().max(300), rule("note", T::Str, "").max(2000)])),
        "return" => (Lvl::Decide, with(doc_rules(), vec![reason("Lý do trả đơn")])),
        "file" => (Lvl::Decide, vec![rule("reason_code", T::Enum, "Lý do lưu đơn").req().vals(&FILE_REASON), rule("reason", T::Str, "").max(2000)]),
        "withdraw" => (Lvl::Decide, vec![rule("partial", T::Bool, ""), rule("date", T::Date, "Ngày rút đơn"), rule("note", T::Str, "Nội dung rút (đơn rút, biên bản ghi nhận ý kiến)").req().max(2000)]),
        "suspend" => (Lvl::Decide, with(doc_rules(), vec![rule("date", T::Date, "Ngày tạm đình chỉ"), reason("Lý do tạm đình chỉ")])),
        "resume" => (Lvl::Decide, vec![rule("date", T::Date, "Ngày tiếp tục giải quyết"), rule("note", T::Str, "").max(2000)]),
        "terminate" => (Lvl::Decide, with(doc_rules(), vec![reason("Lý do đình chỉ")])),
        "extend" => (Lvl::Decide, with(doc_rules(), vec![reason("Lý do gia hạn")])),
        "extend_initial" => (Lvl::Decide, vec![reason("Lý do kéo dài")]),
        "set_due" => (Lvl::Manage, vec![rule("due", T::Date, "Hạn mới").req(), reason("Lý do điều chỉnh")]),
        "resolve" => (
            Lvl::Work,
            vec![
                rule("result_kind", T::Enum, "Kết quả giải quyết").req().vals(&RESULT), rule("doc_no", T::Str, "Số quyết định, văn bản").max(100),
                rule("doc_date", T::Date, "Ngày quyết định, văn bản"), rule("summary", T::Str, "Tóm tắt kết quả").max(5000), rule("date", T::Date, "Ngày hoàn thành"),
            ],
        ),
        "reopen" => (Lvl::Manage, vec![reason("Lý do mở lại")]),
        "note" => (Lvl::Work, vec![rule("text", T::Str, "Nội dung").req().max(5000)]),
        _ => return None,
    })
}
fn doc_text(b: &Value) -> String {
    let (no, dt) = (s(b, "doc_no"), s(b, "doc_date"));
    if no.is_empty() && dt.is_empty() {
        return String::new();
    }
    let parts: Vec<String> = [no, if dt.is_empty() { String::new() } else { format!("ngày {}", fmt_vn(&dt)) }].into_iter().filter(|x| !x.is_empty()).collect();
    format!(" (văn bản {})", parts.join(" "))
}
fn require_status(p: &Value, list: &[&str], msg: Option<&str>) -> R<()> {
    if list.contains(&s(p, "status").as_str()) {
        return Ok(());
    }
    Err(bad(msg.map_or_else(|| format!("Không thực hiện được khi đơn ở trạng thái \"{}\"", lab(&STATUS, &s(p, "status"))), String::from)))
}
fn nz(v: Option<String>) -> Value {
    v.map_or(Value::Null, Value::from)
}
/// Kết thúc xử lý: ghi hạn tại thời điểm kết thúc để tính đúng hạn/quá hạn.
async fn close_as(db: &SqlitePool, c: &Value, cal: &Cal, p: &Value, status: &str, mut extra: Map<String, Value>, date: Option<&str>) -> R<()> {
    let d = date.map_or_else(today, String::from);
    if d > today() {
        return Err(bad("Ngày kết thúc không được sau ngày hôm nay"));
    }
    let mut due = current_due(p);
    if s(p, "status") == "suspended" {
        if let (Some(rd), Some(sa)) = (so(p, "resolve_due"), so(p, "suspended_at")) {
            due = add_days(cal, c, &rd, days_between(&sa, &d).max(0), "cal");
        }
    }
    set(&mut extra, "status", status);
    set(&mut extra, "closed_at", format!("{d} {}", &now()[11..]));
    set(&mut extra, "closed_due", nz(due));
    set(&mut extra, "updated_at", now());
    db_update(db, "ct_petitions", vi(p, "id"), &extra).await?;
    if let Some(f) = get_petition(db, vi(p, "id")).await {
        if io(&f, "task_id").is_some() {
            cancel_task(db, &f).await;
        }
    }
    Ok(())
}
fn doc_close(b: &Value, to_org: Option<String>, reason: Option<String>) -> Map<String, Value> {
    let mut m = Map::new();
    set(&mut m, "close_doc_no", nz(so(b, "doc_no")));
    set(&mut m, "close_doc_date", nz(so(b, "doc_date")));
    set(&mut m, "close_reason", nz(reason));
    if let Some(o) = to_org {
        set(&mut m, "close_to_org", o);
    }
    m
}

async fn run_action(db: &SqlitePool, u: &User, act: &str, p: &Value, b: &Value) -> R<String> {
    let (c, cal) = (cfg(db).await, Cal::load(db).await);
    let pid = vi(p, "id");
    let upd = |m: Map<String, Value>| async move { db_update(db, "ct_petitions", pid, &m).await };
    let mut m = Map::new();
    set(&mut m, "updated_at", now());
    let dt = doc_text(b);
    let tc = type_cfg(&c, p);
    let unit_r = s(&tc, "resolve_unit");
    let _ = u;
    Ok(match act {
        "accept" => {
            require_status(p, &["new"], Some("Chỉ thụ lý đơn đang chờ xử lý ban đầu"))?;
            if so(p, "authority").is_some_and(|a| a != "ban") {
                return Err(bad("Đơn không thuộc thẩm quyền giải quyết của Ban: hướng dẫn hoặc chuyển đơn"));
            }
            let d = so(b, "accepted_date").unwrap_or_else(today);
            if d < s(p, "received_date") {
                return Err(bad("Ngày thụ lý không được trước ngày nhận đơn"));
            }
            if d > today() {
                return Err(bad("Ngày thụ lý không được sau ngày hôm nay"));
            }
            let due = resolve_due(&cal, &c, p, &d, None).unwrap_or_default();
            set(&mut m, "status", "processing");
            set(&mut m, "accepted_date", d.clone());
            set(&mut m, "resolve_due", due.clone());
            set(&mut m, "authority", "ban");
            set(&mut m, "accept_doc_no", nz(so(b, "doc_no")));
            set(&mut m, "accept_doc_date", nz(so(b, "doc_date")));
            upd(m).await?;
            let late = if d > s(p, "initial_due") { " (thụ lý sau hạn xử lý ban đầu)" } else { "" };
            let note = so(b, "note").map_or(String::new(), |n| format!(". {n}"));
            format!("thụ lý giải quyết từ ngày {}{dt}; hạn giải quyết {}{late}{note}", fmt_vn(&d), fmt_vn(&due))
        }
        "reject" => {
            require_status(p, &["new"], Some("Chỉ áp dụng cho đơn đang chờ xử lý ban đầu"))?;
            close_as(db, &c, &cal, p, "not_accepted", doc_close(b, None, Some(s(b, "reason"))), None).await?;
            format!("không thụ lý giải quyết{dt}: {}", s(b, "reason"))
        }
        "guide" | "forward" => {
            require_status(p, &["new"], Some(if act == "guide" { "Chỉ hướng dẫn đơn đang chờ xử lý ban đầu" } else { "Chỉ chuyển đơn đang chờ xử lý ban đầu" }))?;
            let to = s(b, "to_org");
            let mut ex = doc_close(b, Some(to.clone()), so(b, "note"));
            let auth = so(p, "authority").filter(|a| a != "ban").unwrap_or_else(|| "other".into());
            set(&mut ex, "authority", auth);
            set(&mut ex, "authority_org", to.clone());
            close_as(db, &c, &cal, p, if act == "guide" { "guided" } else { "forwarded" }, ex, None).await?;
            let note = so(b, "note").map_or(String::new(), |n| format!(". {n}"));
            format!("{} đến {to}{dt}{note}", if act == "guide" { "hướng dẫn người gửi đơn" } else { "chuyển đơn" })
        }
        "return" => {
            require_status(p, &["new", "processing"], None)?;
            close_as(db, &c, &cal, p, "returned", doc_close(b, None, Some(s(b, "reason"))), None).await?;
            format!("trả đơn{dt}: {}", s(b, "reason"))
        }
        "file" => {
            require_status(p, &["new"], Some("Chỉ lưu đơn đang chờ xử lý ban đầu"))?;
            let parts: Vec<String> = [lab(&FILE_REASON, &s(b, "reason_code")), s(b, "reason")].into_iter().filter(|x| !x.is_empty()).collect();
            let reason = parts.join(": ");
            let mut ex = Map::new();
            set(&mut ex, "close_reason", reason.clone());
            close_as(db, &c, &cal, p, "filed", ex, None).await?;
            format!("lưu đơn: {reason}")
        }
        "withdraw" => {
            require_status(p, &OPEN_STATUS, None)?;
            let d = so(b, "date").unwrap_or_else(today);
            if truthy(b, "partial") {
                return Ok(format!("ghi nhận người gửi đơn rút một phần nội dung (ngày {}): {}; nội dung còn lại tiếp tục giải quyết", fmt_vn(&d), s(b, "note")));
            }
            let mut ex = Map::new();
            set(&mut ex, "close_reason", s(b, "note"));
            close_as(db, &c, &cal, p, "withdrawn", ex, so(b, "date").as_deref()).await?;
            format!("người gửi đơn rút toàn bộ đơn (ngày {}): {}", fmt_vn(&d), s(b, "note"))
        }
        "suspend" => {
            require_status(p, &["processing"], Some("Chỉ tạm đình chỉ đơn đang giải quyết"))?;
            let d = so(b, "date").unwrap_or_else(today);
            set(&mut m, "status", "suspended");
            set(&mut m, "suspended_at", d.clone());
            upd(m).await?;
            format!("tạm đình chỉ giải quyết từ ngày {}{dt}: {} (thời gian tạm đình chỉ không tính vào thời hạn giải quyết)", fmt_vn(&d), s(b, "reason"))
        }
        "resume" => {
            require_status(p, &["suspended"], Some("Đơn không ở trạng thái tạm đình chỉ"))?;
            let d = so(b, "date").unwrap_or_else(today);
            let sa = s(p, "suspended_at");
            if d < sa {
                return Err(bad("Ngày tiếp tục không được trước ngày tạm đình chỉ"));
            }
            let n = if unit_r == "work" { (cal.between(&sa, &d) - 1).max(0) } else { days_between(&sa, &d).max(0) };
            let rd = s(p, "resolve_due");
            let due = if n > 0 { add_days(&cal, &c, &rd, n, &unit_r).unwrap_or(rd.clone()) } else { rd };
            set(&mut m, "status", "processing");
            set(&mut m, "suspended_at", Value::Null);
            set(&mut m, "suspended_days", io(p, "suspended_days").unwrap_or(0) + n);
            set(&mut m, "resolve_due", due.clone());
            upd(m).await?;
            let note = so(b, "note").map_or(String::new(), |x| format!(". {x}"));
            format!("tiếp tục giải quyết từ ngày {}; cộng {n} {} tạm đình chỉ, hạn mới {}{note}", fmt_vn(&d), unit_label(&unit_r), fmt_vn(&due))
        }
        "terminate" => {
            require_status(p, &OPEN_STATUS, None)?;
            close_as(db, &c, &cal, p, "terminated", doc_close(b, None, Some(s(b, "reason"))), None).await?;
            format!("đình chỉ giải quyết{dt}: {}", s(b, "reason"))
        }
        "extend" => {
            require_status(p, &["processing"], Some("Chỉ gia hạn đơn đang giải quyết"))?;
            let (complex, rdays, extd, extmax) = (num_of(&tc, "complex_days"), num_of(&tc, "resolve_days"), num_of(&tc, "ext_days"), num_of(&tc, "ext_max"));
            let cnt = io(p, "ext_count").unwrap_or(0);
            let (due, what);
            if complex > rdays && !truthy(p, "is_complex") {
                due = add_days(&cal, &c, &s(p, "accepted_date"), complex + io(p, "suspended_days").unwrap_or(0), &unit_r).unwrap_or_default();
                set(&mut m, "is_complex", 1);
                set(&mut m, "resolve_due", due.clone());
                what = format!("vụ việc phức tạp, kéo dài thời hạn giải quyết đến {complex} {} kể từ ngày thụ lý", unit_label(&unit_r));
            } else if extmax > cnt && extd > 0 {
                due = add_days(&cal, &c, &s(p, "resolve_due"), extd, &unit_r).unwrap_or_default();
                set(&mut m, "ext_count", cnt + 1);
                set(&mut m, "resolve_due", due.clone());
                what = format!("gia hạn lần {}, thêm {extd} {}", cnt + 1, unit_label(&unit_r));
            } else {
                return Err(bad("Đã hết số lần gia hạn theo quy định cho loại đơn này"));
            }
            upd(m).await?;
            format!("{what}{dt}; hạn mới {}. Lý do: {}", fmt_vn(&due), s(b, "reason"))
        }
        "extend_initial" => {
            require_status(p, &["new"], Some("Chỉ áp dụng cho đơn đang chờ xử lý ban đầu"))?;
            let (imax, idays) = (num_of(&tc, "initial_max_days"), num_of(&tc, "initial_days"));
            if truthy(p, "initial_extended") || imax <= idays {
                return Err(bad("Loại đơn này không được kéo dài thời hạn xử lý ban đầu"));
            }
            let due = initial_due(&cal, &c, p, Some(imax)).unwrap_or_default();
            set(&mut m, "initial_extended", 1);
            set(&mut m, "initial_due", due.clone());
            upd(m).await?;
            format!("kéo dài thời hạn xử lý ban đầu đến {imax} {} (hạn mới {}): {}", unit_label(&s(&tc, "initial_unit")), fmt_vn(&due), s(b, "reason"))
        }
        "set_due" => {
            require_status(p, &["new", "processing"], None)?;
            let new_due = s(b, "due");
            let new_phase = s(p, "status") == "new";
            set(&mut m, if new_phase { "initial_due" } else { "resolve_due" }, new_due.clone());
            upd(m).await?;
            format!("điều chỉnh hạn {} từ {} thành {}: {}", if new_phase { "xử lý ban đầu" } else { "giải quyết" }, fmt_vn(&current_due(p).unwrap_or_default()), fmt_vn(&new_due), s(b, "reason"))
        }
        "resolve" => {
            require_status(p, &["processing"], Some("Chỉ ghi kết quả cho đơn đang giải quyết"))?;
            let kind = s(b, "result_kind");
            let cat = s(p, "category");
            if !RESULT_FOR[&cat].as_array().is_some_and(|l| l.iter().any(|x| x.as_str() == Some(kind.as_str()))) {
                return Err(bad("Kết quả không phù hợp với loại đơn"));
            }
            if (cat == "khieu_nai" || cat == "to_cao") && s(b, "doc_no").is_empty() {
                return Err(bad("Nhập số quyết định giải quyết khiếu nại, kết luận nội dung tố cáo"));
            }
            let d = so(b, "date").or_else(|| so(b, "doc_date")).unwrap_or_else(today);
            if d < so(p, "accepted_date").unwrap_or_else(|| s(p, "received_date")) {
                return Err(bad("Ngày hoàn thành không được trước ngày thụ lý"));
            }
            let mut ex = Map::new();
            set(&mut ex, "result_kind", kind.clone());
            set(&mut ex, "result_doc_no", nz(so(b, "doc_no")));
            set(&mut ex, "result_doc_date", nz(so(b, "doc_date")));
            set(&mut ex, "result_summary", nz(so(b, "summary")));
            set(&mut ex, "resolved_date", d.clone());
            close_as(db, &c, &cal, p, "resolved", ex, Some(&d)).await?;
            let sm = so(b, "summary").map_or(String::new(), |x| format!(". {x}"));
            format!("ghi kết quả giải quyết: {}{dt}{sm}", lab(&RESULT, &kind).to_lowercase())
        }
        "reopen" => {
            if OPEN_STATUS.contains(&s(p, "status").as_str()) {
                return Err(bad("Đơn đang mở"));
            }
            let st = if so(p, "accepted_date").is_some() { "processing" } else { "new" };
            set(&mut m, "status", st);
            set(&mut m, "closed_at", Value::Null);
            set(&mut m, "closed_due", Value::Null);
            upd(m).await?;
            format!("mở lại đơn (trở về \"{}\"): {}", lab(&STATUS, st), s(b, "reason"))
        }
        "note" => format!("ghi chú tiến độ: {}", s(b, "text")),
        _ => return Err(not_found("Thao tác không tồn tại")),
    })
}

pub(super) async fn action(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path((id, act)): Path<(String, String)>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let Some((lvl, rules)) = action_def(&act) else { return Err(not_found("Thao tác không tồn tại")) };
    let p = load_petition(&db, &u, &id, Need { decide: lvl == Lvl::Decide, work: lvl == Lvl::Work }).await?;
    if lvl == Lvl::Manage {
        need(can_manage(&u), "Chỉ người quản lý công tác tiếp công dân được thực hiện")?;
    }
    let b = Value::Object(validate(&body_of(body), &rules, false)?);
    let text = run_action(&db, &u, &act, &p, &b).await?;
    let pid = vi(&p, "id");
    hist(&db, "petition", pid, Some(u.id), &act, &text).await;
    let fresh = get_petition(&db, pid).await.unwrap_or(p.clone());
    let label = lab(&ACTION_LABEL, &act);
    audit(&db, u.id, &format!("citizen.petition.{act}"), "citizen_petition", Some(pid), &format!("Đơn {}: {}", s(&p, "code"), if label.is_empty() { act.clone() } else { label.clone() })).await;
    if let Some(hid) = io(&fresh, "handler_id").filter(|h| *h != u.id) {
        if act != "note" {
            notify_petition(&db, &[hid], &fresh, &format!("{}: {label}", safe_title(&fresh)), Some(&format!("Trạng thái: {}", lab(&STATUS, &s(&fresh, "status")))), Some(u.id), "citizen.petition", false).await;
        }
    }
    ok(json!({ "ok": true, "status": fresh["status"], "due": current_due(&fresh), "text": text }))
}

// ───────────────────────────── theo dõi sau giải quyết ─────────────────────────────
pub(super) async fn add_followup(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let db = svc.db.clone();
    let p = load_petition(&db, &u, &id, Need { work: true, decide: false }).await?;
    let rules = vec![
        rule("kind", T::Enum, "Loại theo dõi").req().vals(&FOLLOWUP_KIND), rule("date", T::Date, "Ngày").req(), rule("org", T::Str, "Cơ quan, Tòa án").max(300),
        rule("note", T::Str, "").max(2000), rule("create_new", T::Bool, ""),
    ];
    let b = Value::Object(validate(&body_of(body), &rules, false)?);
    let kind = s(&b, "kind");
    let pid = vi(&p, "id");
    let mut next: Option<Value> = None;
    if truthy(&b, "create_new") && (kind == "complaint2" || kind == "denounce_again") {
        need(can_receive(&u), "Chỉ người được giao tiếp nhận đơn được vào sổ đơn mới")?;
        if io(&p, "next_petition_id").is_some() {
            return Err(bad("Đơn này đã có đơn tiếp theo được vào sổ"));
        }
        if !identity_visible(&u, &p) {
            return Err(forbid("Bạn không có quyền xem danh tính người đứng đơn để vào sổ đơn mới"));
        }
        let people = petitioners_of(&db, pid).await;
        let summary = cut(&format!("{} đối với kết quả giải quyết đơn {}. {}", if kind == "complaint2" { "Khiếu nại lần hai" } else { "Tố cáo tiếp" }, s(&p, "code"), s(&p, "summary")), 20000);
        let nb = json!({
            "received_date": s(&b, "date"), "source": "direct", "petitioner_kind": p["petitioner_kind"], "group_size": p["group_size"], "petitioners": people,
            "category": if kind == "complaint2" { "khieu_nai" } else { "to_cao" }, "complaint_round": if kind == "complaint2" { 2 } else { 1 },
            "field": p["field"], "project_ref": p["project_ref"], "project_name": p["project_name"], "confidential": p["confidential"], "summary": summary, "times_sent": 1,
        });
        let n = create_petition(&svc, &u, &nb).await?;
        run(&db, "UPDATE ct_petitions SET next_petition_id = ? WHERE id = ?", &[P::I(vi(&n, "id")), P::I(pid)]).await?;
        run(&db, "UPDATE ct_petitions SET prev_petition_id = ? WHERE id = ?", &[P::I(pid), P::I(vi(&n, "id"))]).await?;
        next = Some(n);
    }
    run(
        &db,
        "INSERT INTO ct_followups (petition_id, kind, date, org, note, next_petition_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(pid), p_s(&kind), P::S(s(&b, "date")), p_o(so(&b, "org")), p_o(so(&b, "note")), p_i(next.as_ref().map(|n| vi(n, "id"))), P::I(u.id), P::S(now())],
    )
    .await?;
    let org = so(&b, "org").map_or(String::new(), |o| format!(", {o}"));
    let nx = next.as_ref().map_or(String::new(), |n| format!("; vào sổ đơn {}", s(n, "code")));
    let nt = so(&b, "note").map_or(String::new(), |n| format!(". {n}"));
    hist(&db, "petition", pid, Some(u.id), "followup", &format!("{} ngày {}{org}{nx}{nt}", lab(&FOLLOWUP_KIND, &kind).to_lowercase(), fmt_vn(&s(&b, "date")))).await;
    audit(&db, u.id, "citizen.petition.followup", "citizen_petition", Some(pid), &format!("Đơn {}: {}", s(&p, "code"), lab(&FOLLOWUP_KIND, &kind))).await;
    ok(json!({ "ok": true, "next": next }))
}

// ───────────────────────────── tống đạt văn bản ─────────────────────────────
fn delivery_rules() -> Vec<Rule> {
    vec![
        rule("doc_kind", T::Enum, "Loại văn bản").req().vals(&DOC_KIND), rule("doc_no", T::Str, "Số văn bản").max(100), rule("doc_date", T::Date, "Ngày văn bản"),
        rule("method", T::Enum, "Hình thức tống đạt").req().vals(&DELIVERY_METHOD), rule("status", T::Enum, "Tình trạng").req().vals(&DELIVERY_STATUS),
        rule("delivered_date", T::Date, "Ngày tống đạt"), rule("recipient", T::Str, "Người nhận").max(300), rule("tracking_no", T::Str, "Mã bưu gửi").max(60),
        rule("note", T::Str, "").max(2000),
    ]
}
fn check_delivery(b: &Value) -> R<()> {
    if s(b, "status") == "done" && so(b, "delivered_date").is_none() {
        return Err(bad("Nhập ngày tống đạt"));
    }
    if so(b, "delivered_date").is_some_and(|d| d > today()) {
        return Err(bad("Ngày tống đạt không được sau ngày hôm nay"));
    }
    Ok(())
}
fn delivery_text(d: &Value) -> String {
    let dd = so(d, "delivered_date").map_or(String::new(), |x| format!(" ngày {}", fmt_vn(&x)));
    format!("{}: {}, {}{dd}", lab(&DOC_KIND, &s(d, "doc_kind")).to_lowercase(), lab(&DELIVERY_METHOD, &s(d, "method")).to_lowercase(), lab(&DELIVERY_STATUS, &s(d, "status")).to_lowercase())
}
pub(super) async fn add_delivery(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let p = load_petition(&db, &u, &id, Need { work: true, decide: false }).await?;
    let mut b = validate(&body_of(body), &delivery_rules(), false)?;
    check_delivery(&Value::Object(b.clone()))?;
    if !identity_visible(&u, &p) {
        b.insert("recipient".into(), Value::Null);
    }
    let t = now();
    set(&mut b, "petition_id", vi(&p, "id"));
    set(&mut b, "created_by", u.id);
    set(&mut b, "created_at", t.clone());
    set(&mut b, "updated_at", t);
    let did = db_insert(&db, "ct_deliveries", &b).await?;
    let bv = Value::Object(b);
    let no = so(&bv, "doc_no").map_or(String::new(), |n| format!(" số {n}"));
    let dt = delivery_text(&bv);
    let (k, rest) = dt.split_once(": ").unwrap_or((&dt, ""));
    hist(&db, "petition", vi(&p, "id"), Some(u.id), "delivery", &format!("tống đạt {k}{no}: {rest}")).await;
    audit(&db, u.id, "citizen.delivery.create", "citizen_petition", Some(vi(&p, "id")), &format!("Đơn {}: ghi nhận tống đạt văn bản", s(&p, "code"))).await;
    ok(json!({ "id": did }))
}
async fn load_delivery(db: &SqlitePool, u: &User, did: &str) -> R<(Value, Value)> {
    let id = id_of(did)?;
    let Some(d) = one(db, "SELECT * FROM ct_deliveries WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return Err(not_found("Không tìm thấy bản ghi tống đạt")) };
    let p = get_petition(db, vi(&d, "petition_id")).await;
    match p {
        Some(p) if can_work_petition(u, &p) => Ok((d, p)),
        _ => Err(forbid("Bạn không được giao xử lý đơn này")),
    }
}
pub(super) async fn upd_delivery(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(did): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let (d, p) = load_delivery(&db, &u, &did).await?;
    let mut b = validate(&body_of(body), &delivery_rules(), true)?;
    let mut merged = d.clone();
    for (k, v) in &b {
        merged[k.as_str()] = v.clone();
    }
    check_delivery(&merged)?;
    if !identity_visible(&u, &p) {
        b.remove("recipient");
    }
    set(&mut b, "updated_at", now());
    db_update(&db, "ct_deliveries", vi(&d, "id"), &b).await?;
    for (k, v) in &b {
        merged[k.as_str()] = v.clone();
    }
    hist(&db, "petition", vi(&p, "id"), Some(u.id), "delivery", &format!("cập nhật tống đạt {}", delivery_text(&merged))).await;
    audit(&db, u.id, "citizen.delivery.update", "citizen_petition", Some(vi(&p, "id")), &format!("Đơn {}: cập nhật tống đạt", s(&p, "code"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn del_delivery(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(did): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (d, p) = load_delivery(&db, &u, &did).await?;
    run(&db, "UPDATE ct_deliveries SET deleted_at = ? WHERE id = ?", &[P::S(now()), P::I(vi(&d, "id"))]).await?;
    hist(&db, "petition", vi(&p, "id"), Some(u.id), "delivery", &format!("xóa bản ghi tống đạt {}", lab(&DOC_KIND, &s(&d, "doc_kind")).to_lowercase())).await;
    audit(&db, u.id, "citizen.delivery.delete", "citizen_petition", Some(vi(&p, "id")), &format!("Đơn {}: xóa bản ghi tống đạt", s(&p, "code"))).await;
    ok(json!({ "ok": true }))
}

// ───────────────────────────── phiếu quy trình 3A/3B ─────────────────────────────
/// Kiểm quyền/điều kiện ở Rust (không lộ dữ liệu); việc tạo phiếu quy trình do Node thực hiện (phân hệ Quy trình).
pub(super) async fn workflow(State(st): State<crate::AppState>, Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, req: axum::extract::Request) -> Response {
    if !crate::auth::csrf_ok(req.headers()) {
        return forbid("thiếu header X-Requested-With");
    }
    let p = match load_petition(&db, &u, &id, Need { decide: true, work: false }).await {
        Ok(p) => p,
        Err(e) => return e,
    };
    if one(&db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='wf_templates'", &[]).await.is_none() {
        return bad("Hệ thống chưa có phân hệ Quy trình");
    }
    if s(&p, "category") == "to_cao" {
        return bad("Không tạo phiếu quy trình cho đơn tố cáo (giữ bí mật người tố cáo)");
    }
    if io(&p, "workflow_job_id").is_some() {
        return bad("Đơn đã có phiếu quy trình");
    }
    crate::proxy::proxy_handler(State(st), req).await
}
