//! Sổ tiếp công dân. PII: họ tên/địa chỉ/CCCD/SĐT công dân — che theo `identity_visible` / `cccd_visible`.

use super::schedules::{body_of, id_of, schedule_out};
use super::*;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;

fn rec_rules() -> Vec<Rule> {
    vec![
        rule("received_at", T::DateTime, "Thời gian tiếp").req(),
        rule("kind", T::Enum, "Hình thức tiếp").req().vals(&RECEPTION_KIND),
        rule("schedule_id", T::Int, "Lịch tiếp"),
        rule("receiver_id", T::Int, "Người tiếp"),
        rule("host_id", T::Int, "Lãnh đạo chủ trì"),
        rule("co_receivers", T::IntArr, "Người cùng tiếp"),
        rule("full_name", T::Str, "Họ tên công dân").max(200),
        rule("address", T::Str, "Địa chỉ").max(500),
        rule("id_number", T::Str, "Số CCCD, giấy tờ tùy thân").max(20).alnum(),
        rule("phone", T::Str, "Số điện thoại").max(30),
        rule("is_group", T::Bool, ""),
        rule("group_size", T::Int, "Số người trong đoàn").min(1).max(100000),
        rule("representatives", T::Json, "Người đại diện"),
        rule("category", T::Enum, "Phân loại nội dung").req().vals(&RECEPTION_CATEGORY),
        rule("field", T::Str, "Lĩnh vực").max(200),
        rule("project_ref", T::Str, "").max(40),
        rule("project_name", T::Str, "Dự án liên quan").max(300),
        rule("content", T::Str, "Nội dung trình bày").req().max(20000),
        rule("result", T::Enum, "Hướng xử lý").req().vals(&RECEPTION_RESULT),
        rule("result_note", T::Str, "Nội dung hướng dẫn, trả lời").max(5000),
        rule("refuse_reason", T::Enum, "Lý do từ chối tiếp").vals(&REFUSE_REASON),
        rule("to_org", T::Str, "Cơ quan có thẩm quyền").max(300),
        rule("confidential", T::Bool, ""),
    ]
}

/// Đoàn đông người (Nội quy tiếp công dân, Điều 8): 5–10 người cử 1–2 đại diện; trên 10 người không quá 5.
fn group_warnings(is_group: bool, size: i64, reps: usize) -> Vec<String> {
    let mut w = vec![];
    if !is_group {
        return w;
    }
    if size >= 5 && reps == 0 {
        w.push("Đoàn từ 05 người trở lên phải cử người đại diện (Nội quy tiếp công dân, Điều 8).".to_string());
    }
    if (5..=10).contains(&size) && reps > 2 {
        w.push("Đoàn từ 05 đến 10 người chỉ cử 01 hoặc 02 người đại diện.".to_string());
    }
    if size > 10 && reps > 5 {
        w.push("Đoàn trên 10 người: tổng số người đại diện không quá 05 người.".to_string());
    }
    w
}
fn rep_clean(x: &Value) -> Value {
    let t = |k: &str, n: usize| cut(s(x, k).trim(), n);
    let nz = |v: String| if v.is_empty() { Value::Null } else { json!(v) };
    json!({ "full_name": t("full_name", 200), "id_number": nz(t("id_number", 20)), "address": nz(t("address", 500)), "phone": nz(t("phone", 30)) })
}

async fn clean_reception(db: &SqlitePool, data: &mut Map<String, Value>, cur: &Value) -> R<Vec<String>> {
    let mut m = cur.as_object().cloned().unwrap_or_default();
    for (k, v) in data.iter() {
        m.insert(k.clone(), v.clone());
    }
    let mv = Value::Object(m);
    if let Some(r) = data.get("representatives").cloned() {
        let reps: Vec<Value> = match r {
            Value::Array(a) => a.iter().map(rep_clean).filter(|x| !s(x, "full_name").is_empty()).collect(),
            _ => vec![],
        };
        if reps.len() > 20 {
            return Err(bad("Tối đa 20 người đại diện"));
        }
        data.insert("representatives".into(), json!(Value::Array(reps).to_string()));
    }
    let is_group = truthy(&mv, "is_group");
    let size = mv.get("group_size").and_then(|x| x.as_f64()).unwrap_or(0.0) as i64;
    if is_group && size < 2 {
        return Err(bad("Đoàn đông người phải có từ 02 người trở lên"));
    }
    if !is_group {
        data.insert("group_size".into(), Value::Null);
    }
    let reps_v = match data.get("representatives") {
        Some(Value::String(t)) => serde_json::from_str::<Value>(t).unwrap_or(json!([])),
        Some(_) => json!([]),
        None => jv(&mv, "representatives", json!([])),
    };
    let nreps = reps_v.as_array().map_or(0, |a| a.len());
    let result = s(&mv, "result");
    if s(&mv, "full_name").is_empty() && !(is_group && nreps > 0) && result != "refused" {
        return Err(bad("Nhập họ tên công dân hoặc người đại diện"));
    }
    if result == "refused" && s(&mv, "refuse_reason").is_empty() {
        return Err(bad("Chọn lý do từ chối tiếp"));
    }
    if result != "refused" {
        data.insert("refuse_reason".into(), Value::Null);
    }
    // Tố cáo luôn bí mật; lượt tiếp gắn với đơn đang giữ bí mật cũng vậy (không gỡ cờ ở lượt tiếp khi đơn còn bí mật).
    let linked_secret = match io(cur, "petition_id") {
        Some(pid) => get_petition(db, pid).await.is_some_and(|p| truthy(&p, "confidential")),
        None => false,
    };
    if s(&mv, "category") == "to_cao" || linked_secret {
        data.insert("confidential".into(), json!(1));
    }
    for (k, msg) in [("receiver_id", "Người tiếp không hợp lệ"), ("host_id", "Lãnh đạo chủ trì không hợp lệ")] {
        if let Some(id) = data.get(k).and_then(|x| x.as_i64()).filter(|i| *i != 0) {
            if !is_active_user(db, id).await {
                return Err(bad(msg));
            }
        }
    }
    if let Some(a) = data.get("co_receivers").map(id_list) {
        let mut out: Vec<i64> = vec![];
        for id in a {
            if !out.contains(&id) && is_active_user(db, id).await {
                out.push(id);
            }
        }
        data.insert("co_receivers".into(), json!(json!(out).to_string()));
    }
    if let Some(sid) = data.get("schedule_id").and_then(|x| x.as_i64()).filter(|i| *i != 0) {
        if one(db, "SELECT 1 AS x FROM ct_schedules WHERE id = ? AND deleted_at IS NULL", &[P::I(sid)]).await.is_none() {
            return Err(bad("Lịch tiếp không tồn tại"));
        }
    }
    if data.contains_key("project_ref") || data.contains_key("project_name") {
        let dv = Value::Object(data.clone());
        let (r, n) = resolve_project(db, so(&dv, "project_ref").as_deref(), so(&dv, "project_name").as_deref()).await?;
        data.insert("project_ref".into(), r.map_or(Value::Null, Value::from));
        data.insert("project_name".into(), n.map_or(Value::Null, Value::from));
    }
    if let Some(n) = data.get("full_name").map(|x| x.as_str().unwrap_or("").to_string()) {
        data.insert("name_norm".into(), json!(norm(&n)));
    }
    if let Some(n) = data.get("id_number").map(|x| x.as_str().unwrap_or("").to_string()) {
        let d = digits(&n);
        data.insert("id_norm".into(), if d.is_empty() { Value::Null } else { json!(d) });
    }
    Ok(group_warnings(is_group, size, nreps))
}

async fn files_of(db: &SqlitePool, u: &User, entity: &str, id: i64) -> Vec<Value> {
    let mut v = all(
        db,
        "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name FROM files f LEFT JOIN users u ON u.id = f.uploaded_by \
         WHERE f.entity = ? AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id",
        &[p_s(entity), P::I(id)],
    )
    .await;
    for f in &mut v {
        f["can_delete"] = json!(can_receive(u) || io(f, "uploaded_by") == Some(u.id));
        if let Some(o) = f.as_object_mut() {
            o.remove("uploaded_by");
        }
    }
    v
}
pub(super) async fn files_for(db: &SqlitePool, u: &User, entity: &str, id: i64) -> Vec<Value> {
    files_of(db, u, entity, id).await
}

pub(super) async fn reception_out(db: &SqlitePool, u: &User, x: &Value, full: bool) -> Value {
    // `xv`: bản ghi dùng để xét quyền xem danh tính — tính cả trường hợp đơn vào sổ từ lượt tiếp này là bí mật.
    let xv = reception_vis_rec(db, u, x).await;
    let vis = identity_visible(u, &xv);
    let reps: Vec<Value> = jv(x, "representatives", json!([])).as_array().cloned().unwrap_or_default().iter().map(|p| mask_person(u, &xv, p)).collect();
    let idn = so(x, "id_number");
    let id_out = match idn {
        Some(n) if cccd_visible(u, &xv) => json!(n),
        Some(n) if vis => json!(mask_id(&n)),
        _ => Value::Null,
    };
    let pid = io(x, "petition_id");
    let petition_code = match pid {
        Some(p) => one(db, "SELECT code FROM ct_petitions WHERE id = ?", &[P::I(p)]).await.map(|r| s(&r, "code")).map_or(Value::Null, Value::from),
        None => Value::Null,
    };
    let content = s(x, "content");
    let mut o = json!({
        "id": vi(x, "id"), "code": x["code"], "received_at": x["received_at"], "kind": x["kind"], "schedule_id": x["schedule_id"], "receiver_id": x["receiver_id"], "host_id": x["host_id"],
        "receiver_name": user_name(db, io(x, "receiver_id")).await, "host_name": user_name(db, io(x, "host_id")).await, "co_receivers": jv(x, "co_receivers", json!([])),
        "full_name": if vis { x["full_name"].clone() } else { json!(SECRET) }, "address": if vis { x["address"].clone() } else { Value::Null },
        "phone": if vis { x["phone"].clone() } else { Value::Null }, "id_number": id_out, "identity_hidden": !vis,
        "is_group": truthy(x, "is_group"), "group_size": x["group_size"], "representatives": reps,
        "category": x["category"], "field": x["field"], "project_ref": x["project_ref"], "project_name": x["project_name"],
        "content": if full { json!(content) } else { json!(cut(&content, 240)) },
        "result": x["result"], "refuse_reason": x["refuse_reason"], "to_org": x["to_org"], "confidential": truthy(&xv, "confidential"),
        "petition_id": x["petition_id"], "petition_code": petition_code,
        "created_by": x["created_by"], "created_by_name": user_name(db, io(x, "created_by")).await, "created_at": x["created_at"], "updated_at": x["updated_at"],
    });
    if full {
        o["result_note"] = x["result_note"].clone();
        o["can_edit"] = json!(can_receive(u) || io(x, "created_by") == Some(u.id));
        o["can_delete"] = json!(can_manage(u));
        o["can_petition"] = json!(can_receive(u) && pid.is_none());
        o["history"] = json!(history_view(history_of(db, "reception", vi(x, "id")).await, !vis, false));
        let (files, files_hidden) = files_view(files_of(db, u, "citizen_reception", vi(x, "id")).await, vis);
        o["files"] = json!(files);
        if let Some(n) = files_hidden {
            o["files_hidden"] = json!(n);
        }
        if vis && (so(x, "id_norm").is_some() || so(x, "name_norm").is_some()) {
            // Số lượt đã tiếp của cùng công dân: không đếm lượt tiếp bí mật mà người xem không được biết là của ai.
            let mut sql = "SELECT COUNT(*) FROM ct_receptions WHERE deleted_at IS NULL AND id <> ? AND ((id_norm IS NOT NULL AND id_norm = ?) OR (name_norm = ? AND COALESCE(address,'') = COALESCE(?, '')))".to_string();
            let mut ps = vec![P::I(vi(x, "id")), p_s(&so(x, "id_norm").unwrap_or_else(|| "-".into())), p_s(&so(x, "name_norm").unwrap_or_else(|| "-".into())), p_o(so(x, "address"))];
            if !can_secret(u) {
                sql.push_str(" AND (confidential = 0 OR created_by = ?)");
                ps.push(P::I(u.id));
            }
            o["visits"] = json!(crate::tables_svc::count(db, &sql, &ps).await);
        }
        o["schedule"] = match io(x, "schedule_id") {
            Some(sid) => match one(db, "SELECT * FROM ct_schedules WHERE id = ?", &[P::I(sid)]).await {
                Some(sc) => schedule_out(db, sc).await,
                None => Value::Null,
            },
            None => Value::Null,
        };
        let nreps = jv(x, "representatives", json!([])).as_array().map_or(0, |a| a.len());
        o["warnings"] = json!(group_warnings(truthy(x, "is_group"), io(x, "group_size").unwrap_or(0), nreps));
    }
    o
}

fn q_where(u: &User, q: &HashMap<String, String>) -> (String, Vec<P>) {
    let g = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let mut w = vec!["r.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if !can_see_all(u) {
        w.push("(r.created_by = ? OR r.receiver_id = ?)".into());
        ps.extend([P::I(u.id), P::I(u.id)]);
    }
    if is_ymd(g("from")) {
        w.push("r.received_at >= ?".into());
        ps.push(p_s(g("from")));
    }
    if is_ymd(g("to")) {
        w.push("r.received_at <= ?".into());
        ps.push(P::S(format!("{} 23:59:59", g("to"))));
    }
    for (k, col, m) in [("category", "r.category", &*RECEPTION_CATEGORY), ("kind", "r.kind", &*RECEPTION_KIND), ("result", "r.result", &*RECEPTION_RESULT)] {
        if has_key(m, g(k)) {
            w.push(format!("{col} = ?"));
            ps.push(p_s(g(k)));
        }
    }
    if g("group") == "1" {
        w.push("r.is_group = 1".into());
    }
    if let Ok(sid) = g("schedule_id").parse::<i64>() {
        if sid != 0 {
            w.push("r.schedule_id = ?".into());
            ps.push(P::I(sid));
        }
    }
    let t = cut(g("q").trim(), 100);
    if !t.is_empty() {
        // Tìm theo họ tên, CCCD chỉ trên bản ghi người dùng được xem danh tính (không suy ra danh tính người tố cáo).
        // Lượt tiếp gắn với đơn bí mật (dù lượt tiếp chưa đánh dấu) cũng không tìm được theo họ tên/CCCD.
        let (secret_ok, mut sp) = if can_secret(u) {
            ("1=1".to_string(), vec![])
        } else {
            (
                "((r.confidential = 0 OR r.created_by = ?) AND NOT EXISTS (SELECT 1 FROM ct_petitions lp WHERE lp.id = r.petition_id AND lp.deleted_at IS NULL \
                 AND COALESCE(lp.confidential, 0) <> 0 AND COALESCE(lp.created_by, 0) <> ?))"
                    .to_string(),
                vec![P::I(u.id), P::I(u.id)],
            )
        };
        // So khớp số CCCD đủ chỉ dành cho người được xem CCCD đầy đủ (quyền tiếp nhận).
        let ds = if can_receive(u) { digits(&t) } else { String::new() };
        let idc = if ds.len() >= 6 { "OR r.id_norm = ?" } else { "" };
        w.push(format!("(r.code LIKE ? OR r.content LIKE ? OR ({secret_ok} AND (r.name_norm LIKE ? {idc})))"));
        ps.extend([P::S(format!("%{t}%")), P::S(format!("%{t}%"))]);
        ps.append(&mut sp);
        ps.push(P::S(format!("%{}%", norm(&t))));
        if ds.len() >= 6 {
            ps.push(P::S(ds));
        }
    }
    (w.join(" AND "), ps)
}

pub(super) fn paging(q: &HashMap<String, String>, def: i64, max: i64) -> (i64, i64, i64) {
    let page = q.get("page").and_then(|x| x.trim().parse::<i64>().ok()).filter(|n| *n != 0).unwrap_or(1).max(1);
    let size = q.get("size").and_then(|x| x.trim().parse::<i64>().ok()).filter(|n| *n != 0).unwrap_or(def).clamp(1, max);
    (page, size, (page - 1) * size)
}

pub(super) async fn list(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    list_of(&db, &u, &q).await
}

/// Tìm kiếm với bộ lọc trong THÂN yêu cầu (họ tên/CCCD không nằm trên URL) — xem `petition::search`.
pub(super) async fn search(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    list_of(&db, &u, &body_filters(&body_of(body))).await
}

async fn list_of(db: &SqlitePool, u: &User, q: &HashMap<String, String>) -> Out {
    let (db, u) = (db.clone(), u.clone());
    let (page, size, off) = paging(q, 30, 1000);
    let (w, mut ps) = q_where(&u, q);
    let total = crate::tables_svc::count(&db, &format!("SELECT COUNT(*) FROM ct_receptions r WHERE {w}"), &ps).await;
    ps.extend([P::I(size), P::I(off)]);
    let rows = all(&db, &format!("SELECT r.* FROM ct_receptions r WHERE {w} ORDER BY r.received_at DESC, r.id DESC LIMIT ? OFFSET ?"), &ps).await;
    let mut items = vec![];
    for x in &rows {
        items.push(reception_out(&db, &u, x, false).await);
    }
    ok(json!({ "items": items, "total": total, "page": page, "size": size, "can_create": can_receive(&u) }))
}

pub(super) async fn create(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need(can_receive(&u), "Chỉ người được giao tiếp công dân được vào sổ tiếp công dân")?;
    let mut data = validate(&body_of(body), &rec_rules(), false)?;
    let warnings = clean_reception(&db, &mut data, &json!({})).await?;
    let t = now();
    let _g = CODE_LOCK.lock().await;
    let (code, year, seq) = next_code(&db, "ct_receptions", "TD").await;
    let dv = Value::Object(data.clone());
    let mut row = data.clone();
    set(&mut row, "code", code.clone());
    set(&mut row, "code_year", year);
    set(&mut row, "code_seq", seq);
    set(&mut row, "receiver_id", io(&dv, "receiver_id").filter(|x| *x != 0).unwrap_or(u.id));
    set(&mut row, "confidential", i64::from(truthy(&dv, "confidential")));
    set(&mut row, "is_group", i64::from(truthy(&dv, "is_group")));
    if !row.contains_key("representatives") {
        set(&mut row, "representatives", "[]");
    }
    if !row.contains_key("co_receivers") {
        set(&mut row, "co_receivers", "[]");
    }
    set(&mut row, "created_by", u.id);
    set(&mut row, "created_at", t.clone());
    set(&mut row, "updated_at", t.clone());
    let id = db_insert(&db, "ct_receptions", &row).await?;
    drop(_g);
    hist(&db, "reception", id, Some(u.id), "create", "vào sổ tiếp công dân").await;
    if let Some(sid) = io(&dv, "schedule_id").filter(|x| *x != 0) {
        run(&db, "UPDATE ct_schedules SET status = 'done', updated_at = ? WHERE id = ? AND status = 'planned'", &[P::S(t), P::I(sid)]).await?;
    }
    audit(&db, u.id, "citizen.reception.create", "citizen_reception", Some(id), &format!("Vào sổ tiếp công dân {code}")).await;
    ok(json!({ "id": id, "code": code, "warnings": warnings }))
}

pub(super) async fn detail(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    let id = id_of(&rid)?;
    let Some(x) = get_reception(&db, id).await else { return Err(not_found("Không tìm thấy lượt tiếp")) };
    need(can_view_reception(&u, &x), "Bạn không có quyền xem lượt tiếp này")?;
    ok(reception_out(&db, &u, &x, true).await)
}

pub(super) async fn update(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = id_of(&rid)?;
    let Some(x) = get_reception(&db, id).await else { return Err(not_found("Không tìm thấy lượt tiếp")) };
    need(can_receive(&u) || io(&x, "created_by") == Some(u.id), NO_PERM)?;
    let mut b = body_of(body);
    let vis = identity_visible(&u, &reception_vis_rec(&db, &u, &x).await);
    if !vis {
        if let Some(o) = b.as_object_mut() {
            for k in ["full_name", "address", "id_number", "phone", "representatives"] {
                o.remove(k);
            }
        }
    }
    let mut data = validate(&b, &rec_rules(), true)?;
    let warnings = clean_reception(&db, &mut data, &x).await?;
    for k in ["is_group", "confidential"] {
        if let Some(v) = data.get(k).cloned() {
            data.insert(k.into(), json!(i64::from(v.as_i64().unwrap_or(0) != 0)));
        }
    }
    // Gỡ chế độ giữ bí mật chỉ dành cho người được xem danh tính — từ chối rõ ràng, không lặng lẽ bỏ qua.
    let cur_secret = truthy(&x, "confidential");
    let flag = flag_change(cur_secret, next_flag(&data, cur_secret), vis);
    if flag == FlagChange::Denied {
        return Err(forbid(MSG_UNSECRET));
    }
    set(&mut data, "updated_at", now());
    db_update(&db, "ct_receptions", id, &data).await?;
    hist(&db, "reception", id, Some(u.id), "update", "cập nhật thông tin lượt tiếp").await;
    let flag_text = match flag {
        FlagChange::On => Some(HIST_SECRET_ON),
        FlagChange::Off => Some(HIST_SECRET_OFF),
        _ => None,
    };
    if let Some(t) = flag_text {
        hist(&db, "reception", id, Some(u.id), "confidential", t).await;
    }
    audit(&db, u.id, "citizen.reception.update", "citizen_reception", Some(id), &format!("Cập nhật lượt tiếp {}", s(&x, "code"))).await;
    if let Some(t) = flag_text {
        audit(&db, u.id, "citizen.reception.confidential", "citizen_reception", Some(id), &format!("Lượt tiếp {}: {t}", s(&x, "code"))).await;
    }
    ok(json!({ "ok": true, "warnings": warnings }))
}

pub(super) async fn remove(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = id_of(&rid)?;
    let Some(x) = get_reception(&db, id).await else { return Err(not_found("Không tìm thấy lượt tiếp")) };
    need(can_manage(&u), "Chỉ người quản lý công tác tiếp công dân được xóa lượt tiếp")?;
    let reason = s(&body_of(body), "reason").trim().to_string();
    if reason.is_empty() {
        return Err(bad("Nhập lý do xóa"));
    }
    run(&db, "UPDATE ct_receptions SET deleted_at = ?, deleted_by = ? WHERE id = ?", &[P::S(now()), P::I(u.id), P::I(id)]).await?;
    hist(&db, "reception", id, Some(u.id), "delete", &format!("xóa lượt tiếp: {reason}")).await;
    audit(&db, u.id, "citizen.reception.delete", "citizen_reception", Some(id), &format!("Xóa lượt tiếp {}", s(&x, "code"))).await;
    ok(json!({ "ok": true }))
}

/// Vào sổ đơn thư từ lượt tiếp (đơn nộp trực tiếp tại buổi tiếp).
pub(super) async fn to_petition(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let db = svc.db.clone();
    let id = id_of(&rid)?;
    let Some(x) = get_reception(&db, id).await else { return Err(not_found("Không tìm thấy lượt tiếp")) };
    need(can_receive(&u) && identity_visible(&u, &x), "Bạn không có quyền vào sổ đơn từ lượt tiếp này")?;
    if io(&x, "petition_id").is_some() {
        return Err(bad("Lượt tiếp này đã được vào sổ đơn thư"));
    }
    let reps: Vec<Value> = jv(&x, "representatives", json!([])).as_array().cloned().unwrap_or_default();
    let is_group = truthy(&x, "is_group");
    let people: Vec<Value> = if is_group && !reps.is_empty() {
        reps.iter().map(|p| {
            let mut p = p.clone();
            p["is_representative"] = json!(1);
            p
        }).collect()
    } else {
        vec![json!({ "full_name": x["full_name"], "address": x["address"], "id_number": x["id_number"], "phone": x["phone"] })]
    };
    let cat = s(&x, "category");
    let mut b = json!({
        "received_date": cut(&s(&x, "received_at"), 10), "source": "direct", "petitioner_kind": if is_group { "group" } else { "individual" },
        "group_size": if is_group { x["group_size"].clone() } else { Value::Null },
        "petitioners": people.into_iter().filter(|p| !s(p, "full_name").is_empty()).collect::<Vec<_>>(),
        "category": if has_key(&CATEGORY, &cat) { cat } else { "kien_nghi".into() }, "field": x["field"], "project_ref": x["project_ref"],
        "project_name": x["project_name"], "summary": x["content"], "confidential": x["confidential"],
    });
    if let (Some(o), Some(extra)) = (b.as_object_mut(), body_of(body).as_object()) {
        for (k, v) in extra {
            o.insert(k.clone(), v.clone());
        }
        o.insert("reception_id".into(), json!(id));
    }
    let out = super::petition::create_petition(&svc, &u, &b).await?;
    ok(out)
}
