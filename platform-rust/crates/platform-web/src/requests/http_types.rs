//! Tuyến quản trị: loại đề xuất, nhãn, kiểm SLA, thay người duyệt.

use super::fields;
use super::flow::{self, WRITE_LOCK};
use super::util::*;
use super::{PERM_TYPES};
use crate::auth::{forbid_unless, AuthUser};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::Json;
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

type Q = Query<HashMap<String, String>>;
type Out = R<axum::response::Response>;
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}

async fn type_out(st: &AppState, user: &User, t: Value) -> Value {
    let mut x = flow::decode_type(t);
    x["can_use"] = json!(flow::can_use_type(&st.pg, user, &x).await);
    x["restricted"] = json!(flow::is_restricted(&x));
    x["scope_text"] = json!(flow::scope_text(&st.pg, &x).await);
    x
}

pub(super) async fn list_types(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let all_types = q.get("all").is_some_and(|v| v == "1") && u.can(PERM_TYPES);
    let sql = format!(
        "SELECT t.*, (SELECT COUNT(*) FROM req_requests x WHERE x.type_id = t.id AND x.deleted_at IS NULL AND x.status <> 'draft') AS request_count \
         FROM req_types t WHERE t.deleted_at IS NULL {} ORDER BY t.sort_order, t.id",
        if all_types { "" } else { "AND t.is_active = 1" }
    );
    let usable = q.get("usable").is_some_and(|v| v == "1");
    let mut out = Vec::new();
    for t in all(&st.pg, &sql, &[]).await {
        let x = type_out(&st, &u, t).await;
        if !usable || truthy(&x["can_use"]) {
            out.push(x);
        }
    }
    ok(Value::Array(out))
}

pub(super) async fn type_detail(State(st): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>) -> Out {
    match flow::get_type(&st.pg, tid).await {
        Some(t) if truthy(&t["is_active"]) || u.can(PERM_TYPES) => ok(type_out(&st, &u, t).await),
        _ => Err(nf("Không tìm thấy loại đề xuất")),
    }
}

/// Dựng danh sách (cột, giá trị) cần ghi từ thân yêu cầu.
async fn type_payload(st: &AppState, body: &Value, partial: bool) -> R<Vec<(&'static str, P)>> {
    let db = &st.pg;
    let mut out: Vec<(&'static str, P)> = Vec::new();
    let has = |k: &str| body.get(k).is_some();
    if !partial || has("name") {
        out.push(("name", ps(req_str(body, "name", 200, "Tên loại đề xuất")?)));
    }
    for (k, max, label) in [("group_name", 100, "Nhóm"), ("description", 2000, "Mô tả")] {
        if has(k) {
            out.push((k, popt(opt_str(body, k, max, label)?.as_deref())));
        }
    }
    for k in ["is_active", "counter_enabled", "attach_required", "sla_editable", "print_approved_only"] {
        if let Some(v) = body.get(k).filter(|v| !v.is_null()) {
            out.push((k, P::I(as_bool(v) as i64)));
        }
    }
    if let Some(n) = body.get("sort_order").and_then(to_int) {
        out.push(("sort_order", P::I(n)));
    }
    if has("counter_start") {
        let v = &body["counter_start"];
        let n = if v.is_null() || v.as_str() == Some("") {
            1
        } else {
            to_int(v).filter(|n| (1..=999_999_999).contains(n)).ok_or_else(|| bad("Số bắt đầu của bộ đếm không hợp lệ"))?
        };
        out.push(("counter_start", P::I(n)));
    }
    if has("counter_pattern") {
        let p = opt_str(body, "counter_pattern", 100, "Mẫu bộ đếm")?.filter(|p| !p.is_empty());
        if p.as_ref().is_some_and(|p| !p.contains("{counter}")) {
            return Err(bad("Mẫu bộ đếm phải chứa {counter}, ví dụ: {counter}/{day}-{month}-{year}"));
        }
        out.push(("counter_pattern", popt(p.as_deref())));
    }
    if has("attach_label") {
        out.push(("attach_label", popt(opt_str(body, "attach_label", 200, "Nhãn mục tài liệu đính kèm")?.as_deref())));
    }
    let flds = fields::norm_fields(body.get("fields").unwrap_or(&Value::Null))?;
    if !partial || has("fields") {
        out.push(("fields", ps(Value::Array(flds.clone()).to_string())));
    }
    if !partial || has("steps") {
        let steps = flow::norm_steps(db, &body["steps"], &flds).await?;
        let keys: HashSet<String> = steps.iter().map(|s| vs(s, "key")).collect();
        if let Some(f) = flds.iter().find(|f| truthy(&f["approver_step"]) && !keys.contains(&vs(f, "approver_step"))) {
            return Err(bad(format!("Trường “{}” dành cho người duyệt gắn với bước không có trong luồng duyệt", vs(f, "label"))));
        }
        out.push(("steps", ps(Value::Array(steps).to_string())));
    }
    if has("cond_followers") {
        let c = flow::norm_cond_followers(db, &body["cond_followers"], &flds).await?;
        out.push(("cond_followers", ps(Value::Array(c).to_string())));
    }
    if has("default_followers") {
        let l = filter_users(db, &uniq_ints(&body["default_followers"])).await;
        out.push(("default_followers", ps(json!(l).to_string())));
    }
    if has("allow_users") {
        let mut l = filter_users(db, &uniq_ints(&body["allow_users"])).await;
        l.truncate(500);
        out.push(("allow_users", ps(json!(l).to_string())));
    }
    if has("allow_depts") {
        let mut l = Vec::new();
        for d in uniq_ints(&body["allow_depts"]) {
            if dept_exists(db, d).await {
                l.push(d);
            }
        }
        out.push(("allow_depts", ps(json!(l).to_string())));
    }
    if has("allow_roles") {
        let mut l: Vec<String> = Vec::new();
        for c in body["allow_roles"].as_array().into_iter().flatten().map(as_str) {
            if !l.contains(&c) && one(db, "SELECT 1 AS x FROM roles WHERE code = ?", &[ps(c.clone())]).await.is_some() {
                l.push(c);
            }
        }
        out.push(("allow_roles", ps(json!(l).to_string())));
    }
    Ok(out)
}

pub(super) async fn create_type(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    forbid_unless(&u, PERM_TYPES)?;
    let data = type_payload(&st, &b, false).await?;
    let _g = WRITE_LOCK.lock().await;
    let mut cols: Vec<&str> = data.iter().map(|(k, _)| *k).collect();
    let has_sort = cols.contains(&"sort_order");
    let mut vals: Vec<P> = data.into_iter().map(|(_, v)| v).collect();
    if !has_sort {
        cols.push("sort_order");
        vals.push(P::I(value_i(&st.pg, "SELECT COALESCE(MAX(sort_order), 0) + 1 FROM req_types", &[]).await));
    }
    cols.extend(["created_by", "created_at", "updated_at"]);
    vals.extend([P::I(u.id), ps(now_ts()), ps(now_ts())]);
    let sql = format!("INSERT INTO req_types ({}) VALUES ({})", cols.join(","), crate::tables_svc::placeholders(cols.len()));
    let id = insert(&st.pg, &sql, &vals).await?;
    audit(&st.pg, &u, "request_type.create", "request_type", Some(id), &format!("Tạo loại đề xuất: {}", vs(&b, "name")), None).await;
    st.events.emit("request.type.created", json!({ "id": id, "actor_id": u.id }));
    ok(json!({ "id": id }))
}

pub(super) async fn update_type(State(st): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>, h: HeaderMap, Json(mut b): Json<Value>) -> Out {
    csrf(&h)?;
    forbid_unless(&u, PERM_TYPES)?;
    let t = flow::get_type(&st.pg, tid).await.ok_or_else(|| nf("Không tìm thấy loại đề xuất"))?;
    if !b.is_object() {
        return Err(bad("Dữ liệu không hợp lệ"));
    }
    if b.get("steps").is_some() && b.get("fields").is_none() {
        b["fields"] = t["fields"].clone();
    }
    if b.get("fields").is_some() && b.get("steps").is_none() {
        b["steps"] = t["steps"].clone();
    }
    let data = type_payload(&st, &b, true).await?;
    let _g = WRITE_LOCK.lock().await;
    let mut set: Vec<String> = data.iter().map(|(k, _)| format!("{k} = ?")).collect();
    let mut vals: Vec<P> = data.into_iter().map(|(_, v)| v).collect();
    set.push("updated_at = ?".into());
    vals.push(ps(now_ts()));
    vals.push(P::I(tid));
    exec(&st.pg, &format!("UPDATE req_types SET {} WHERE id = ?", set.join(", ")), &vals).await?;
    audit(&st.pg, &u, "request_type.update", "request_type", Some(tid), &format!("Cập nhật loại đề xuất: {}", vs(&t, "name")), None).await;
    st.events.emit("request.type.updated", json!({ "id": tid, "actor_id": u.id }));
    ok(json!({ "ok": true }))
}

pub(super) async fn delete_type(State(st): State<AppState>, AuthUser(u): AuthUser, Path(tid): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    forbid_unless(&u, PERM_TYPES)?;
    let _g = WRITE_LOCK.lock().await;
    let t = flow::get_type(&st.pg, tid).await.ok_or_else(|| nf("Không tìm thấy loại đề xuất"))?;
    let open = value_i(&st.pg, "SELECT COUNT(*) FROM req_requests WHERE type_id = ? AND deleted_at IS NULL AND status IN ('pending','returned')", &[P::I(tid)]).await;
    if open > 0 {
        return Err(bad(format!("Còn {open} đề xuất đang xử lý thuộc loại này. Hãy ngừng sử dụng thay vì xóa.")));
    }
    exec(&st.pg, "UPDATE req_types SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(tid)]).await?;
    audit(&st.pg, &u, "request_type.delete", "request_type", Some(tid), &format!("Xóa loại đề xuất: {}", vs(&t, "name")), None).await;
    st.events.emit("request.type.deleted", json!({ "id": tid, "actor_id": u.id }));
    ok(json!({ "ok": true }))
}

pub(super) async fn sla_check(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    csrf(&h)?;
    forbid_unless(&u, PERM_TYPES)?;
    let _g = WRITE_LOCK.lock().await;
    let out = flow::check_sla(&st.pg).await?;
    audit(&st.pg, &u, "request.sla_check", "request", None, "Kiểm tra quá hạn đề xuất", Some(out.clone())).await;
    ok(out)
}

// ── thay người duyệt hàng loạt ───────────────────────────────────────────────
pub(super) async fn replace_preview(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    forbid_unless(&u, PERM_TYPES)?;
    let from: i64 = q.get("from_user_id").and_then(|s| s.parse().ok()).filter(|x| *x > 0).ok_or_else(|| bad("Chọn người cần thay thế"))?;
    let rows = all(
        &st.pg,
        "SELECT r.id, r.code, r.title, r.current_step_id, a.step_id, a.status, s.name AS step_name, s.step_no \
         FROM req_approvers a JOIN req_steps s ON s.id = a.step_id JOIN req_requests r ON r.id = a.request_id \
         WHERE a.user_id = ? AND a.status IN ('pending','queued') AND r.status = 'pending' AND r.deleted_at IS NULL \
         AND s.status IN ('pending','waiting') AND s.round = r.round ORDER BY r.id, s.step_no",
        &[P::I(from)],
    )
    .await;
    let mut list: Vec<Value> = Vec::new();
    for x in &rows {
        if list.last().is_none_or(|l| l["id"] != x["id"]) {
            list.push(json!({ "id": x["id"], "code": x["code"], "title": x["title"], "steps": [], "current": false }));
        }
        if let Some(o) = list.last_mut() {
            if let Some(a) = o["steps"].as_array_mut() {
                a.push(json!(format!("{}. {}", vi(x, "step_no"), vs(x, "step_name"))));
            }
            if x["step_id"] == x["current_step_id"] && vs(x, "status") == "pending" {
                o["current"] = json!(true);
            }
        }
    }
    ok(json!({ "from_user_id": from, "from_name": name_of(&st.pg, from).await, "requests": list, "rows": rows.len(), "types": flow::types_using(&st.pg, from).await }))
}

pub(super) async fn replace(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    forbid_unless(&u, PERM_TYPES)?;
    let from = req_int(&b, "from_user_id", "Người cần thay thế")?;
    let to = req_int(&b, "to_user_id", "Người thay thế")?;
    let note = opt_str(&b, "note", 2000, "Ghi chú")?.unwrap_or_default();
    let mut ob = Vec::new();
    let _g = WRITE_LOCK.lock().await;
    let mut out = flow::replace_approver(&st.pg, &u, from, to, &note, &mut ob).await?;
    out["types"] = if as_bool(&b["include_types"]) { json!(flow::replace_in_types(&st.pg, from, to).await?) } else { json!([]) };
    let (nr, nt) = (out["requests"].as_array().map_or(0, Vec::len), out["types"].as_array().map_or(0, Vec::len));
    let (fname, tname) = (name_of(&st.pg, from).await, name_of(&st.pg, to).await);
    audit(&st.pg, &u, "request.replace_approver", "request", None, &format!("Thay thế người duyệt {fname} bằng {tname}: {nr} đề xuất, {nt} loại đề xuất"), None).await;
    if nr + nt > 0 {
        let title = format!("{} đã chuyển các lượt duyệt đề xuất của bạn cho {tname}", name_of(&st.pg, u.id).await);
        let body = if note.is_empty() { format!("{nr} đề xuất đang chờ") } else { format!("{nr} đề xuất đang chờ. {note}") };
        notify(&st.pg, &[from], Note { kind: "request", title, body: Some(body), link: "/requests".into(), entity_id: None, actor: Some(u.id) }).await;
    }
    for (n, p) in ob {
        st.events.emit(n, p);
    }
    ok(out)
}

// ── nhãn theo nhóm ───────────────────────────────────────────────────────────
const COLORS: [&str; 7] = ["blue", "green", "orange", "red", "violet", "cyan", "gray"];

pub(super) async fn labels(State(st): State<AppState>, AuthUser(_u): AuthUser, Query(q): Q) -> Out {
    let (w, p) = match q.get("group") {
        Some(g) => ("AND (l.group_name = ? OR l.group_name = '')", vec![ps(g.clone())]),
        None => ("", vec![]),
    };
    let sql = format!(
        "SELECT l.*, (SELECT COUNT(*) FROM req_request_labels rl WHERE rl.label_id = l.id) AS used FROM req_labels l \
         WHERE l.deleted_at IS NULL {w} ORDER BY l.group_name, l.sort_order, l.name"
    );
    ok(Value::Array(all(&st.pg, &sql, &p).await))
}
fn label_color(b: &Value) -> R<Option<String>> {
    let c = opt_str(b, "color", 20, "Màu nhãn")?.filter(|s| !s.is_empty());
    if c.as_ref().is_some_and(|c| !COLORS.contains(&c.as_str())) {
        return Err(bad("Màu nhãn không hợp lệ"));
    }
    Ok(c)
}
pub(super) async fn create_label(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    if !u.can(PERM_TYPES) {
        return Err(forbid("Chỉ người quản lý loại đề xuất được tạo nhãn"));
    }
    let name = req_str(&b, "name", 60, "Tên nhãn")?;
    let group = opt_str(&b, "group_name", 100, "Nhóm")?.unwrap_or_default();
    let color = label_color(&b)?.unwrap_or_else(|| "blue".into());
    let _g = WRITE_LOCK.lock().await;
    let dup = all(&st.pg, "SELECT name FROM req_labels WHERE deleted_at IS NULL AND group_name = ?", &[ps(group.clone())])
        .await
        .iter()
        .any(|x| vs(x, "name").to_lowercase() == name.to_lowercase());
    if dup {
        return Err(bad("Nhãn đã có trong nhóm này"));
    }
    let sort = b.get("sort_order").and_then(to_int).unwrap_or(0);
    let id = insert(
        &st.pg,
        "INSERT INTO req_labels (group_name, name, color, sort_order, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        &[ps(group), ps(name.clone()), ps(color), P::I(sort), P::I(u.id), ps(now_ts())],
    )
    .await?;
    audit(&st.pg, &u, "request_label.create", "request_label", Some(id), &format!("Tạo nhãn đề xuất “{name}”"), None).await;
    ok(json!({ "id": id }))
}
async fn label_row(st: &AppState, id: i64) -> R<Value> {
    one(&st.pg, "SELECT * FROM req_labels WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| nf("Không tìm thấy nhãn"))
}
pub(super) async fn update_label(State(st): State<AppState>, AuthUser(u): AuthUser, Path(lid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    if !u.can(PERM_TYPES) {
        return Err(forbid("Chỉ người quản lý loại đề xuất được sửa nhãn"));
    }
    let _g = WRITE_LOCK.lock().await;
    let l = label_row(&st, lid).await?;
    let mut m = Map::new();
    if let Some(n) = opt_str(&b, "name", 60, "Tên nhãn")?.filter(|s| !s.is_empty()) {
        m.insert("name".into(), json!(n));
    }
    if let Some(g) = opt_str(&b, "group_name", 100, "Nhóm")? {
        m.insert("group_name".into(), json!(g));
    }
    if let Some(c) = label_color(&b)? {
        m.insert("color".into(), json!(c));
    }
    if let Some(n) = b.get("sort_order").and_then(to_int) {
        m.insert("sort_order".into(), json!(n));
    }
    for (k, v) in &m {
        let p = v.as_i64().map_or_else(|| ps(as_str(v)), P::I);
        exec(&st.pg, &format!("UPDATE req_labels SET {k} = ? WHERE id = ?"), &[p, P::I(lid)]).await?;
    }
    audit(&st.pg, &u, "request_label.update", "request_label", Some(lid), &format!("Sửa nhãn đề xuất “{}”", vs(&l, "name")), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_label(State(st): State<AppState>, AuthUser(u): AuthUser, Path(lid): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    if !u.can(PERM_TYPES) {
        return Err(forbid("Chỉ người quản lý loại đề xuất được xóa nhãn"));
    }
    let _g = WRITE_LOCK.lock().await;
    let l = label_row(&st, lid).await?;
    exec(&st.pg, "UPDATE req_labels SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(lid)]).await?;
    exec(&st.pg, "DELETE FROM req_request_labels WHERE label_id = ?", &[P::I(lid)]).await?;
    audit(&st.pg, &u, "request_label.delete", "request_label", Some(lid), &format!("Xóa nhãn đề xuất “{}”", vs(&l, "name")), None).await;
    ok(json!({ "ok": true }))
}
