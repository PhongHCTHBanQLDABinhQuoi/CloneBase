//! Tuyến đề xuất: tạo / xem / sửa / xóa, xử lý duyệt, liên kết, chuyển loại, nhãn, khóa tệp.

use super::fields::{self, DataOpts};
use super::flow::{self, Outbox, WRITE_LOCK};
use super::util::*;
use super::{PERM_INVALIDATE, PERM_TYPES};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::Json;
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

type Out = R<axum::response::Response>;
type Body = Option<Json<Value>>;
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn body(b: Body) -> Value {
    b.map(|Json(v)| v).unwrap_or_else(|| json!({}))
}
fn flush(st: &AppState, ob: Outbox) {
    for (n, p) in ob {
        st.events.emit(n, p);
    }
}
fn changed(st: &AppState, id: i64, actor: i64) {
    st.events.emit("request.updated", json!({ "id": id, "type": "request", "actor_id": actor }));
}

pub(super) async fn load(st: &AppState, user: &User, id: i64) -> R<Value> {
    let r = flow::get_req(&st.pg, id).await.ok_or_else(|| nf("Không tìm thấy đề xuất"))?;
    if !flow::can_view(&st.pg, user, &r).await {
        return Err(forbid("Bạn không có quyền xem đề xuất này"));
    }
    Ok(r)
}
fn owner(r: &Value, u: &User) -> bool {
    vi(r, "requester_id") == u.id || u.is_admin
}
fn code_name(r: &Value) -> String {
    let c = vs(r, "code");
    if c.is_empty() { vs(r, "title") } else { c }
}

/// Bỏ bản nháp lập dở (thay cho rollback): trả tệp về trạng thái chưa gắn để dùng lại.
async fn discard(db: &sqlx::SqlitePool, id: i64) -> R<()> {
    exec(db, "UPDATE files SET entity = NULL, entity_id = NULL WHERE entity = 'request' AND entity_id = ?", &[P::I(id)]).await?;
    exec(db, "UPDATE req_requests SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(id)]).await?;
    Ok(())
}

// ── tạo / sửa ────────────────────────────────────────────────────────────────
pub(super) async fn create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let t = match b.get("type_id").and_then(to_int) {
        Some(id) => flow::get_type(db, id).await,
        None => None,
    };
    let t = t.filter(|t| truthy(&t["is_active"])).ok_or_else(|| bad("Loại đề xuất không tồn tại hoặc đã ngừng sử dụng"))?;
    if !flow::can_use_type(db, &u, &t).await {
        return Err(forbid(format!("Bạn không thuộc phạm vi được sử dụng loại đề xuất “{}” ({})", vs(&t, "name"), flow::scope_text(db, &t).await)));
    }
    let title = opt_str(&b, "title", 500, "Tiêu đề đề xuất")?.filter(|s| !s.is_empty()).ok_or_else(|| bad("Tiêu đề đề xuất là bắt buộc"))?;
    let submit = truthy(&b["submit"]);
    let flds = jarr(&t, "fields");
    let data = fields::validate_data(db, &flds, &b["data"], DataOpts { draft: !submit, check: Some((u.id, None)), ..Default::default() }).await?;
    let choices = flow::norm_choices(db, &t, &b["approver_choices"], u.id, false).await?;
    let sla = if truthy(&t["sla_editable"]) { flow::norm_sla_overrides(&t, &b["sla_overrides"])? } else { json!({}) };
    let now = now_ts();
    let id = insert(
        db,
        "INSERT INTO req_requests (type_id, type_name, fields, title, data, approver_choices, sla_overrides, urgent, requester_id, \
         department_id, status, round, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, ?, ?)",
        &[P::I(vi(&t, "id")), ps(vs(&t, "name")), ps(Value::Array(flds.clone()).to_string()), ps(title.clone()), ps(Value::Object(data.clone()).to_string()),
            ps(choices.to_string()), ps(sla.to_string()), P::I(as_bool(&b["urgent"]) as i64), P::I(u.id), pint(user_dept(db, u.id).await), P::I(u.id), ps(now.clone()), ps(now)],
    )
    .await?;
    let mut followers = uniq_ints(&t["default_followers"]);
    followers.extend(uniq_ints(&b["followers"]));
    flow::set_followers(db, id, &followers, u.id).await?;
    flow::attach_files(db, u.id, &uniq_ints(&b["file_ids"]), id).await?;
    flow::attach_field_files(db, u.id, &flds, id, &data).await?;
    flow::hist(db, id, Some(u.id), "create", &format!("lập đề xuất “{}”", vs(&t, "name")), None).await;
    let mut r = flow::get_req(db, id).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    // Liên kết kèm theo lúc lập (kiểm quyền mục đích trước khi nối).
    if truthy(&b["link"]["target_type"]) {
        if let Some(tid) = to_int(&b["link"]["target_id"]) {
            if let Err(e) = add_link(&st, &u, &r, &vs(&b["link"], "target_type"), tid, &vs(&b["link"], "note"), true).await {
                discard(db, id).await?;
                return Err(e);
            }
        }
    }
    let mut ob = Vec::new();
    st.events.emit("request.draft_created", json!({ "id": id, "type": "request", "actor_id": u.id }));
    if submit {
        // Gửi lỗi (vd thiếu người duyệt) → bỏ bản vừa tạo, không để lại nháp mồ côi.
        match flow::submit(db, &u, &r, &mut ob).await {
            Ok(after) => r = after,
            Err(e) => {
                discard(db, id).await?;
                st.events.emit("request.deleted", json!({ "id": id, "type": "request", "actor_id": u.id }));
                return Err(e);
            }
        }
    }
    audit(db, &u, if submit { "request.submit" } else { "request.create" }, "request", Some(id), &format!("{} đề xuất: {} {title}", if submit { "Gửi" } else { "Lưu nháp" }, vs(&r, "code")), None).await;
    flush(&st, ob);
    ok(json!({ "id": id, "code": r["code"], "counter_label": r["counter_label"], "status": r["status"] }))
}

pub(super) async fn update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    if !owner(&x, &u) {
        return Err(forbid("Chỉ người đề xuất được sửa"));
    }
    if !matches!(vs(&x, "status").as_str(), "draft" | "returned") {
        return Err(bad("Chỉ sửa được đề xuất nháp hoặc bị trả lại bổ sung"));
    }
    let requester = vi(&x, "requester_id");
    let submit = truthy(&b["submit"]);
    let t = flow::get_type(db, vi(&x, "type_id")).await;
    let flds = t.as_ref().map(|t| jarr(t, "fields")).unwrap_or_else(|| jarr(&x, "fields"));
    let mut set: Vec<(&str, P)> = vec![("updated_at", ps(now_ts()))];
    if let Some(title) = opt_str(&b, "title", 500, "Tiêu đề đề xuất")? {
        if title.is_empty() {
            return Err(bad("Tiêu đề đề xuất là bắt buộc"));
        }
        set.push(("title", ps(title)));
    }
    if let Some(v) = b.get("urgent").filter(|v| !v.is_null()) {
        set.push(("urgent", P::I(as_bool(v) as i64)));
    }
    let mut new_data = None;
    if let Some(d) = b.get("data") {
        let base = jobj(&x, "data");
        let data = fields::validate_data(db, &flds, d, DataOpts { draft: !submit, base: Some(&base), check: Some((u.id, Some(id))), only: None }).await?;
        set.push(("data", ps(Value::Object(data.clone()).to_string())));
        set.push(("fields", ps(Value::Array(flds.clone()).to_string())));
        new_data = Some(data);
    }
    if let (Some(c), Some(t)) = (b.get("approver_choices"), &t) {
        set.push(("approver_choices", ps(flow::norm_choices(db, t, c, requester, false).await?.to_string())));
    }
    if let (Some(s), Some(t)) = (b.get("sla_overrides"), &t) {
        let v = if truthy(&t["sla_editable"]) { flow::norm_sla_overrides(t, s)? } else { json!({}) };
        set.push(("sla_overrides", ps(v.to_string())));
    }
    let sql = format!("UPDATE req_requests SET {} WHERE id = ?", set.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", "));
    let mut p: Vec<P> = set.into_iter().map(|(_, v)| v).collect();
    p.push(P::I(id));
    exec(db, &sql, &p).await?;
    if b.get("followers").is_some_and(|v| !v.is_null()) {
        flow::set_followers(db, id, &uniq_ints(&b["followers"]), requester).await?;
    }
    flow::attach_files(db, u.id, &uniq_ints(&b["file_ids"]), id).await?;
    if let Some(d) = &new_data {
        flow::attach_field_files(db, u.id, &flds, id, d).await?;
    }
    flow::hist(db, id, Some(u.id), "update", "cập nhật nội dung đề xuất", None).await;
    let mut r = flow::get_req(db, id).await.ok_or_else(|| nf("không tìm thấy đề xuất"))?;
    let mut ob = Vec::new();
    if submit {
        r = flow::submit(db, &u, &r, &mut ob).await?;
    }
    audit(db, &u, if submit { "request.submit" } else { "request.update" }, "request", Some(id), &format!("{} đề xuất: {} {}", if submit { "Gửi" } else { "Cập nhật" }, vs(&r, "code"), vs(&r, "title")), None).await;
    changed(&st, id, u.id);
    flush(&st, ob);
    ok(json!({ "ok": true, "status": r["status"], "code": r["code"], "counter_label": r["counter_label"] }))
}

pub(super) async fn delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    if !owner(&x, &u) {
        return Err(forbid("Chỉ người đề xuất được xóa"));
    }
    if vs(&x, "status") != "draft" {
        return Err(bad("Chỉ xóa được đề xuất nháp. Đề xuất đã gửi hãy dùng chức năng Hủy."));
    }
    exec(&st.pg, "UPDATE req_requests SET deleted_at = ? WHERE id = ?", &[ps(now_ts()), P::I(id)]).await?;
    audit(&st.pg, &u, "request.delete", "request", Some(id), &format!("Xóa đề xuất nháp: {}", vs(&x, "title")), None).await;
    st.events.emit("request.deleted", json!({ "id": id, "type": "request", "actor_id": u.id }));
    ok(json!({ "ok": true }))
}

// ── chi tiết ─────────────────────────────────────────────────────────────────
pub(super) async fn detail(State(st): State<AppState>, AuthUser(me): AuthUser, Path(id): Path<i64>) -> Out {
    let db = &st.pg;
    let x = load(&st, &me, id).await?;
    let t = flow::get_type(db, vi(&x, "type_id")).await;
    let status = vs(&x, "status");
    let editing = status == "draft" || status == "returned";
    let data = jobj(&x, "data");
    let flds = match &t {
        Some(t) if editing => jarr(t, "fields"),
        _ => jarr(&x, "fields"),
    };
    let mut out = x.clone();
    let tb = |k: &str| t.as_ref().is_some_and(|t| truthy(&t[k]));
    let tv = |k: &str| t.as_ref().map_or(Value::Null, |t| t[k].clone());
    let type_active = tb("is_active");
    out["data"] = Value::Object(data.clone());
    out["fields"] = json!(flds);
    out["type_active"] = json!(type_active);
    out["type_description"] = tv("description");
    out["requester_name"] = json!(name_of(db, vi(&x, "requester_id")).await);
    out["department_name"] = match x["department_id"].as_i64() {
        Some(d) => json!(dept_name(db, d).await),
        None => Value::Null,
    };
    out["followers"] = json!(flow::follower_ids(db, id).await);
    let mut steps = all(db, "SELECT * FROM req_steps WHERE request_id = ? ORDER BY round, step_no", &[P::I(id)]).await;
    let appr = all(
        db,
        "SELECT a.*, u.full_name AS user_name, b.full_name AS added_by_name, ab.full_name AS acted_by_name, rf.full_name AS replaced_from_name \
         FROM req_approvers a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users b ON b.id = a.added_by \
         LEFT JOIN users ab ON ab.id = a.acted_by LEFT JOIN users rf ON rf.id = a.replaced_from WHERE a.request_id = ? ORDER BY a.id",
        &[P::I(id)],
    )
    .await;
    let now = now_ts();
    let mut overdue = false;
    for s in steps.iter_mut() {
        let list: Vec<Value> = appr.iter().filter(|a| a["step_id"] == s["id"]).cloned().collect();
        let join = |only_pending: bool| list.iter().filter(|a| !only_pending || vs(a, "status") == "pending").map(|a| vs(a, "user_name")).collect::<Vec<_>>().join(", ");
        s["approver_names"] = json!(join(false));
        s["pending_names"] = json!(join(true));
        s["approvers"] = json!(list);
        let od = vs(s, "status") == "pending" && !vs(s, "due_at").is_empty() && vs(s, "due_at") < now;
        s["overdue"] = json!(od);
        overdue |= od && s["id"] == x["current_step_id"];
    }
    out["steps"] = json!(steps);
    out["overdue"] = json!(overdue);
    out["approver_choices"] = Value::Object(jobj(&x, "approver_choices"));
    out["starred"] = json!(flow::is_starred(db, id, me.id).await);
    out["attach_label"] = tv("attach_label");
    out["attach_required"] = json!(tb("attach_required"));
    out["counter_enabled"] = json!(tb("counter_enabled"));
    out["history"] = json!(all(
        db,
        "SELECT h.*, CASE WHEN h.on_behalf_of IS NOT NULL AND u.full_name IS NOT NULL \
         THEN u.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE u.full_name END AS user_name \
         FROM req_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN users ob ON ob.id = h.on_behalf_of \
         WHERE h.request_id = ? ORDER BY h.id DESC",
        &[P::I(id)],
    )
    .await);
    if let Some(by) = x["invalidated_by"].as_i64() {
        out["invalidated_by_name"] = json!(name_of(db, by).await);
    }
    // Công việc tạo từ đề xuất.
    let mut tasks = Vec::new();
    for tid in ids(db, "SELECT task_id FROM req_task_links WHERE request_id = ? ORDER BY created_at", &[P::I(id)]).await {
        let Some(tk) = one(db, "SELECT id, title, status, assignee_id, due_date FROM tasks WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await else { continue };
        if st.entities.can_view(&me, "task", tid).await {
            let mut o = tk.clone();
            o["assignee_name"] = json!(name_of(db, vi(&tk, "assignee_id")).await);
            tasks.push(o);
        } else {
            tasks.push(json!({ "id": tid, "hidden": true, "title": "Công việc (không có quyền xem)", "status": tk["status"] }));
        }
    }
    out["tasks"] = json!(tasks);
    // Tệp của trường "nhiều tệp".
    let fids: Vec<i64> = flds.iter().filter(|f| vs(f, "type") == "files").flat_map(|f| uniq_ints(data.get(&vs(f, "key")).unwrap_or(&Value::Null))).collect();
    let mut meta = Map::new();
    if !fids.is_empty() {
        for f in all(db, &format!("SELECT id, original_name, size, mime FROM files WHERE deleted_at IS NULL AND id IN ({})", flow::csv_ids(&fids)), &[]).await {
            meta.insert(vi(&f, "id").to_string(), f);
        }
    }
    out["files_meta"] = Value::Object(meta);
    let actor = flow::actor_row(db, &x, me.id).await;
    let cur = flow::current_step(db, &x).await;
    out["current_step_key"] = cur.as_ref().map_or(Value::Null, |c| c["step_key"].clone());
    out["approver_fields"] = match (&actor, &cur) {
        (Some(_), Some(c)) => json!(flow::approver_fields_of(&x, c).iter().map(|f| vs(f, "key")).collect::<Vec<_>>()),
        _ => json!([]),
    };
    out["sla_overrides"] = Value::Object(jobj(&x, "sla_overrides"));
    out["sla_editable"] = json!(tb("sla_editable"));
    out["links"] = json!(links_of(&st, &me, id).await);
    out["group_name"] = json!(t.as_ref().map(|t| vs(t, "group_name")).unwrap_or_default());
    out["labels"] = json!(all(db, "SELECT l.id, l.name, l.color, l.group_name FROM req_request_labels rl JOIN req_labels l ON l.id = rl.label_id WHERE rl.request_id = ? AND l.deleted_at IS NULL ORDER BY l.sort_order, l.name", &[P::I(id)]).await);
    out["locked_files"] = json!(all(db, "SELECT file_id, locked_by, locked_at FROM req_locked_files WHERE request_id = ?", &[P::I(id)]).await);
    out["esign_docs"] = json!(esign_docs(&st, &me, id).await);
    out["print_templates"] = json!(all(db, "SELECT id, name, description FROM req_print_templates WHERE type_id = ? AND deleted_at IS NULL AND is_active = 1 ORDER BY sort_order, id", &[P::I(vi(&x, "type_id"))]).await);
    let approved_only = tb("print_approved_only");
    out["print_approved_only"] = json!(approved_only);
    let is_req = vi(&x, "requester_id") == me.id;
    let admin = me.is_admin;
    let own = is_req || admin;
    let approver_any = flow::is_approver_any(db, id, me.id).await;
    let involved = own || approver_any;
    let on_behalf = actor.as_ref().and_then(|a| a.1);
    out["perm"] = json!({
        "edit": own && editing,
        "submit": own && editing && type_active,
        "remove": own && status == "draft",
        "cancel": own && (status == "pending" || status == "returned"),
        "approve": actor.is_some(),
        "act": actor.is_some(),
        "following": flow::is_follower(db, id, me.id).await,
        "on_behalf_of": on_behalf,
        "on_behalf_name": match on_behalf { Some(p) => json!(name_of(db, p).await), None => Value::Null },
        "followers": own,
        "attach": st.entities.get("request").is_some() && can_attach(&st, &me, &x).await,
        "star": true,
        "invalidate": status == "approved" && me.can(PERM_INVALIDATE),
        "task": status == "approved" && me.can("tasks.create"),
        "transfer_step": status == "pending" && (actor.is_some() || me.can(PERM_TYPES)),
        "link": can_link_from(&st, &me, &x).await,
        "convert": own && status != "cancelled",
        "labels": status != "draft" && (involved || me.can(PERM_TYPES)),
        "lock_files": involved && status != "draft" && status != "cancelled",
        "esign": me.can("esign.use") && (is_req || approver_any) && !["draft", "cancelled", "invalidated"].contains(&status.as_str()),
        "print": status != "draft" && (!approved_only || status == "approved"),
    });
    super::extra::detail_extras(db, &me, &x, &mut out).await;
    ok(out)
}
async fn can_attach(st: &AppState, me: &User, x: &Value) -> bool {
    st.entities.can_attach(me, "request", vi(x, "id")).await
}
async fn esign_docs(st: &AppState, me: &User, rid: i64) -> Vec<Value> {
    let db = &st.pg;
    let mut docs = all(db, "SELECT id, code, title, status, source_file_id, created_by, created_at, completed_at, final_file_id FROM esign_docs WHERE source_type = 'request' AND source_id = ? AND deleted_at IS NULL ORDER BY id", &[P::I(rid)]).await;
    let label = |m: &[(&str, &str)], s: &str| m.iter().find(|(k, _)| *k == s).map_or(s.to_string(), |(_, v)| v.to_string());
    for d in docs.iter_mut() {
        let mut signers = all(db, "SELECT s.user_id, s.role, s.status, s.acted_at, u.full_name AS name FROM esign_signers s LEFT JOIN users u ON u.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &[P::I(vi(d, "id"))]).await;
        let mine = signers.iter().find(|s| vi(s, "user_id") == me.id).map(|s| (vs(s, "status"), vs(s, "role")));
        for s in signers.iter_mut() {
            s["status_label"] = json!(label(&[("waiting", "Chưa đến lượt"), ("pending", "Đến lượt"), ("signed", "Đã ký"), ("approved", "Đã xác nhận"), ("rejected", "Từ chối"), ("skipped", "Không thực hiện")], &vs(s, "status")));
        }
        let status = vs(d, "status");
        let turn = mine.filter(|m| m.0 == "pending" && status == "pending");
        d["status_label"] = json!(label(&[("pending", "Chờ ký"), ("completed", "Hoàn thành"), ("rejected", "Đã từ chối"), ("voided", "Đã vô hiệu")], &status));
        d["link"] = json!(format!("/esign/{}", vi(d, "id")));
        d["signers"] = json!(signers);
        d["my_turn"] = json!(turn.as_ref().is_some_and(|m| m.1 != "approve"));
        d["my_confirm"] = json!(turn.as_ref().is_some_and(|m| m.1 == "approve"));
    }
    docs
}

// ── xử lý ────────────────────────────────────────────────────────────────────
pub(super) async fn submit(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let mut ob = Vec::new();
    let a = flow::submit(&st.pg, &u, &x, &mut ob).await?;
    audit(&st.pg, &u, "request.submit", "request", Some(id), &format!("Gửi đề xuất: {} {}", vs(&a, "code"), vs(&a, "title")), None).await;
    flush(&st, ob);
    ok(json!({ "ok": true, "status": a["status"], "code": a["code"], "counter_label": a["counter_label"] }))
}

pub(super) async fn approve(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let note = opt_str(&b, "note", 4000, "Ý kiến")?.unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let mut ob = Vec::new();
    let mut out = flow::approve(&st.pg, &u, &x, &note, &b["data"], &mut ob).await?;
    audit(&st.pg, &u, "request.approve", "request", Some(id), &format!("Duyệt đề xuất: {} {}", vs(&x, "code"), vs(&x, "title")), Some(json!({ "note": note }))).await;
    flush(&st, ob);
    out["ok"] = json!(true);
    out["status"] = flow::get_req(&st.pg, id).await.map_or(Value::Null, |r| r["status"].clone());
    ok(out)
}

/// WAVE 6 — Ký điện tử + duyệt trong một thao tác (người duyệt đang đến lượt cũng là người ký
/// đang đến lượt của hồ sơ ký thuộc đề xuất). Native, thay cho proxy Node: xác thực mật khẩu bằng
/// `platform_core::auth::verify_password` (đọc CẢ scrypt cũ lẫn Argon2id) nên không còn bị Node
/// từ chối mật khẩu đúng sau khi cổng Rust nâng cấp hash sang Argon2id.
pub(super) async fn sign_approve(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let esign_doc_id = b.get("esign_doc_id").and_then(Value::as_i64).ok_or_else(|| bad("Thiếu hồ sơ ký (esign_doc_id)"))?;
    if b.get("password").and_then(Value::as_str).map_or(true, |p| p.is_empty()) {
        return Err(bad("Vui lòng nhập mật khẩu đăng nhập để xác thực"));
    }
    let note = opt_str(&b, "note", 1000, "Ý kiến")?.unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    // Hồ sơ ký phải thuộc đúng đề xuất này.
    let doc_code: Option<String> = sqlx::query_scalar(
        "SELECT code FROM esign_docs WHERE id = ? AND source_type = 'request' AND source_id = ? AND deleted_at IS NULL",
    )
    .bind(esign_doc_id)
    .bind(id)
    .fetch_optional(&st.pg)
    .await
    .map_err(|_| bad("Lỗi truy vấn hồ sơ ký"))?;
    let Some(doc_code) = doc_code else {
        return Err(bad("Hồ sơ ký không thuộc đề xuất này"));
    };
    // 1) Ký điện tử (verify mật khẩu bằng Rust — đọc cả scrypt lẫn Argon2id). Lock esign nằm trong sign_doc.
    let core = crate::esign::Core { entities: st.entities.clone(), events: Some(st.events.clone()) };
    let signed = crate::esign::sign_doc(&st.esign, &core, &u, esign_doc_id, &b).await?;
    // 2) Duyệt đề xuất.
    let note_full = if note.is_empty() {
        format!("Đã ký điện tử {doc_code}")
    } else {
        format!("{note} (đã ký điện tử {doc_code})")
    };
    let mut ob = Vec::new();
    let mut out = flow::approve(&st.pg, &u, &x, &note_full, &b["data"], &mut ob).await?;
    audit(&st.pg, &u, "request.sign_approve", "request", Some(id), &format!("Ký điện tử {doc_code} và duyệt đề xuất: {} {}", vs(&x, "code"), vs(&x, "title")), Some(json!({ "esign_doc_id": esign_doc_id }))).await;
    flush(&st, ob);
    out["ok"] = json!(true);
    out["esign"] = signed;
    out["status"] = flow::get_req(&st.pg, id).await.map_or(Value::Null, |r| r["status"].clone());
    ok(out)
}

/// Kết quả duyệt hàng loạt cho id không tồn tại HOẶC người gọi không xem được: giống hệt nhau,
/// không lộ mã / tiêu đề (không dò được đề xuất của người khác).
fn bulk_unseen(id: i64) -> Value {
    json!({ "id": id, "ok": false, "code": null, "title": null, "error": "Không tìm thấy đề xuất" })
}

/// Duyệt nhiều đề xuất — từng phiếu kiểm quyền riêng.
pub(super) async fn bulk_approve(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let note = opt_str(&b, "note", 4000, "Ý kiến")?.unwrap_or_default();
    let list = uniq_ints(&b["ids"]);
    if list.is_empty() {
        return Err(bad("Chưa chọn đề xuất nào"));
    }
    if list.len() > 200 {
        return Err(bad("Mỗi lần duyệt tối đa 200 đề xuất"));
    }
    let _g = WRITE_LOCK.lock().await;
    let mut results = Vec::new();
    for id in list {
        // Không tồn tại / không xem được → cùng một kết quả trung tính, không kèm mã hay tiêu đề.
        let x = match flow::get_req(&st.pg, id).await {
            Some(x) if flow::can_view(&st.pg, &u, &x).await => x,
            _ => {
                results.push(bulk_unseen(id));
                continue;
            }
        };
        let mut ob = Vec::new();
        match flow::approve(&st.pg, &u, &x, &note, &Value::Null, &mut ob).await {
            Ok(o) => {
                audit(&st.pg, &u, "request.approve", "request", Some(id), &format!("Duyệt đề xuất (duyệt hàng loạt): {} {}", vs(&x, "code"), vs(&x, "title")), None).await;
                flush(&st, ob);
                let status = flow::get_req(&st.pg, id).await.map_or(Value::Null, |r| r["status"].clone());
                let on = o["onBehalf"].as_i64();
                results.push(json!({ "id": id, "ok": true, "code": x["code"], "title": x["title"], "final": truthy(&o["final"]), "step_done": truthy(&o["stepDone"]),
                    "on_behalf_of": on, "on_behalf_name": match on { Some(p) => json!(name_of(&st.pg, p).await), None => Value::Null }, "status": status }));
            }
            Err(resp) => {
                let msg = axum::body::to_bytes(resp.into_body(), 64 * 1024)
                    .await
                    .ok()
                    .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
                    .map(|v| vs(&v, "error"))
                    .unwrap_or_else(|| "Lỗi hệ thống".into());
                results.push(json!({ "id": id, "ok": false, "code": x["code"], "title": x["title"], "error": msg }));
            }
        }
    }
    let n = results.iter().filter(|r| truthy(&r["ok"])).count();
    ok(json!({ "total": results.len(), "approved": n, "failed": results.len() - n, "results": results }))
}

async fn decline(st: AppState, u: User, id: i64, h: HeaderMap, b: Body, reject: bool) -> Out {
    csrf(&h)?;
    let b = body(b);
    let note = req_str(&b, "note", 4000, if reject { "Lý do từ chối" } else { "Nội dung yêu cầu bổ sung" })?;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let mut ob = Vec::new();
    flow::decline(&st.pg, &u, &x, &note, reject, &mut ob).await?;
    let (a, verb) = if reject { ("request.reject", "Từ chối") } else { ("request.return", "Trả lại") };
    audit(&st.pg, &u, a, "request", Some(id), &format!("{verb} đề xuất: {} {}", vs(&x, "code"), vs(&x, "title")), Some(json!({ "note": note }))).await;
    flush(&st, ob);
    ok(json!({ "ok": true }))
}
pub(super) async fn reject(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    decline(st, u, id, h, b, true).await
}
pub(super) async fn give_back(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    decline(st, u, id, h, b, false).await
}

pub(super) async fn forward(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let to = req_int(&b, "user_id", "Người nhận")?;
    let note = opt_str(&b, "note", 4000, "Ghi chú")?.unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    flow::forward(&st.pg, &u, &x, to, &note).await?;
    audit(&st.pg, &u, "request.forward", "request", Some(id), &format!("Chuyển tiếp đề xuất {}", vs(&x, "code")), Some(json!({ "to": to }))).await;
    changed(&st, id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn transfer_step(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let to = req_int(&b, "user_id", "Người nhận")?;
    let note = opt_str(&b, "note", 4000, "Ghi chú")?.unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    flow::transfer_step(&st.pg, &u, &x, to, &note).await?;
    audit(&st.pg, &u, "request.transfer_step", "request", Some(id), &format!("Giao bước của đề xuất {}", vs(&x, "code")), Some(json!({ "to": to }))).await;
    changed(&st, id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn add_approvers(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let list = uniq_ints(&b["user_ids"]);
    if list.is_empty() {
        return Err(bad("Cần chọn người duyệt bổ sung"));
    }
    let note = opt_str(&b, "note", 4000, "Ghi chú")?.unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let added = flow::add_approvers(&st.pg, &u, &x, &list, &note).await?;
    audit(&st.pg, &u, "request.add_approver", "request", Some(id), &format!("Bổ sung người duyệt đề xuất {}: {}", vs(&x, "code"), names(&st.pg, &added).await), None).await;
    changed(&st, id, u.id);
    ok(json!({ "ok": true, "added": added }))
}
pub(super) async fn invalidate(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    if !u.can(PERM_INVALIDATE) {
        return Err(forbid("Bạn không có quyền vô hiệu hóa đề xuất"));
    }
    let reason = req_str(&b, "reason", 2000, "Lý do vô hiệu hóa")?;
    let mut ob = Vec::new();
    flow::invalidate(&st.pg, &u, &x, &reason, &mut ob).await?;
    audit(&st.pg, &u, "request.invalidate", "request", Some(id), &format!("Vô hiệu hóa đề xuất đã duyệt: {} {}", vs(&x, "code"), vs(&x, "title")), None).await;
    flush(&st, ob);
    ok(json!({ "ok": true }))
}
pub(super) async fn cancel(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let reason = opt_str(&b, "reason", 2000, "Lý do")?.or(opt_str(&b, "note", 2000, "Lý do")?).unwrap_or_default();
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let mut ob = Vec::new();
    flow::cancel(&st.pg, &u, &x, &reason, &mut ob).await?;
    audit(&st.pg, &u, "request.cancel", "request", Some(id), &format!("Hủy đề xuất: {} {}", vs(&x, "code"), vs(&x, "title")), None).await;
    flush(&st, ob);
    ok(json!({ "ok": true }))
}

// ── sao, người theo dõi ──────────────────────────────────────────────────────
pub(super) async fn star(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let _g = WRITE_LOCK.lock().await;
    let _ = load(&st, &u, id).await?;
    let want = match b.get("starred").filter(|v| !v.is_null()) {
        Some(v) => as_bool(v),
        None => !flow::is_starred(&st.pg, id, u.id).await,
    };
    if want {
        exec(&st.pg, "INSERT OR IGNORE INTO req_stars (request_id, user_id, created_at) VALUES (?, ?, ?)", &[P::I(id), P::I(u.id), ps(now_ts())]).await?;
    } else {
        exec(&st.pg, "DELETE FROM req_stars WHERE request_id = ? AND user_id = ?", &[P::I(id), P::I(u.id)]).await?;
    }
    ok(json!({ "ok": true, "starred": want }))
}
pub(super) async fn set_followers(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    if !owner(&x, &u) {
        return Err(forbid("Chỉ người đề xuất được thay đổi người theo dõi"));
    }
    if !b["user_ids"].is_array() {
        return Err(bad("Người theo dõi là bắt buộc"));
    }
    let before = flow::follower_ids(&st.pg, id).await;
    flow::set_followers(&st.pg, id, &uniq_ints(&b["user_ids"]), vi(&x, "requester_id")).await?;
    flow::hist(&st.pg, id, Some(u.id), "followers", "cập nhật người theo dõi", None).await;
    let added: Vec<i64> = flow::follower_ids(&st.pg, id).await.into_iter().filter(|i| !before.contains(i)).collect();
    if !added.is_empty() && vs(&x, "status") != "draft" {
        let title = format!("{} thêm bạn theo dõi đề xuất", name_of(&st.pg, u.id).await);
        flow::notify_req(&st.pg, &x, &added, &title, None, Some(u.id), "request").await;
    }
    changed(&st, id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn follow(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let _ = load(&st, &u, id).await?;
    exec(&st.pg, "INSERT OR IGNORE INTO req_followers (request_id, user_id) VALUES (?, ?)", &[P::I(id), P::I(u.id)]).await?;
    ok(json!({ "ok": true, "following": true }))
}
pub(super) async fn unfollow(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let _ = load(&st, &u, id).await?;
    exec(&st.pg, "DELETE FROM req_followers WHERE request_id = ? AND user_id = ?", &[P::I(id), P::I(u.id)]).await?;
    ok(json!({ "ok": true, "following": false }))
}

// ── liên kết ─────────────────────────────────────────────────────────────────
const LINK_TYPES: [(&str, &str); 3] = [("request", "Đề xuất"), ("task", "Công việc"), ("workflow_job", "Phiếu quy trình")];
fn link_label(t: &str) -> &'static str {
    LINK_TYPES.iter().find(|(k, _)| *k == t).map_or("", |(_, v)| *v)
}
/// Mục liên kết mà người xem KHÔNG được xem: chỉ id + cờ; không trả mã, số, tiêu đề, trạng thái thật
/// (`code` giữ khóa = null cho giao diện).
fn hidden_target(ty: &str, id: i64) -> Value {
    let label = link_label(ty);
    json!({ "id": id, "type": ty, "type_label": label, "hidden": true, "can_view": false, "code": null, "title": format!("{label} (không có quyền xem)") })
}
async fn target_info(st: &AppState, user: &User, ty: &str, id: i64) -> Option<Value> {
    let sql = match ty {
        "request" => "SELECT id, code, counter_label, title, status FROM req_requests WHERE id = ? AND deleted_at IS NULL",
        "task" => "SELECT id, title, status FROM tasks WHERE id = ? AND deleted_at IS NULL",
        "workflow_job" => "SELECT id, code, counter_no, title, status FROM wf_jobs WHERE id = ? AND deleted_at IS NULL",
        _ => return None,
    };
    let row = one(&st.pg, sql, &[P::I(id)]).await?;
    let label = link_label(ty);
    let can = match ty {
        "request" => match flow::get_req(&st.pg, id).await {
            Some(r) => flow::can_view(&st.pg, user, &r).await,
            None => false,
        },
        _ => st.entities.can_view(user, ty, id).await,
    };
    if !can {
        return Some(hidden_target(ty, id));
    }
    let number = if truthy(&row["counter_label"]) { row["counter_label"].clone() } else { row["counter_no"].clone() };
    let base = match ty {
        "request" => "/requests",
        "task" => "/tasks",
        _ => "/workflow/jobs",
    };
    Some(json!({ "id": id, "type": ty, "type_label": label, "code": row["code"], "number": number, "title": row["title"], "status": row["status"], "link": format!("{base}/{id}") }))
}
async fn links_of(st: &AppState, user: &User, rid: i64) -> Vec<Value> {
    let rows = all(
        &st.pg,
        "SELECT l.*, 'out' AS dir FROM req_links l WHERE l.request_id = ? UNION ALL \
         SELECT l.*, 'in' AS dir FROM req_links l WHERE l.target_type = 'request' AND l.target_id = ? ORDER BY id",
        &[P::I(rid), P::I(rid)],
    )
    .await;
    let mut out = Vec::new();
    for l in rows {
        let (ty, tid) = if vs(&l, "dir") == "out" { (vs(&l, "target_type"), vi(&l, "target_id")) } else { ("request".into(), vi(&l, "request_id")) };
        let Some(t) = target_info(st, user, &ty, tid).await else { continue };
        let by = name_of(&st.pg, vi(&l, "created_by")).await;
        out.push(json!({ "id": l["id"], "dir": l["dir"], "note": l["note"], "created_by": l["created_by"], "created_by_name": by, "created_at": l["created_at"], "target": t }));
    }
    out
}
async fn can_link_from(st: &AppState, user: &User, r: &Value) -> bool {
    flow::can_view(&st.pg, user, r).await && (vs(r, "status") != "draft" || owner(r, user))
}
async fn add_link(st: &AppState, user: &User, r: &Value, ty: &str, target: i64, note: &str, silent: bool) -> R<i64> {
    let db = &st.pg;
    let label = link_label(ty);
    if label.is_empty() {
        return Err(bad("Loại liên kết không hợp lệ"));
    }
    if target <= 0 {
        return Err(bad("Chọn mục cần liên kết"));
    }
    let rid = vi(r, "id");
    if ty == "request" && target == rid {
        return Err(bad("Không liên kết đề xuất với chính nó"));
    }
    let lower = label.to_lowercase();
    let info = target_info(st, user, ty, target).await.ok_or_else(|| nf(format!("Không tìm thấy {lower} #{target}")))?;
    if truthy(&info["hidden"]) {
        return Err(forbid(format!("Bạn không có quyền xem {lower} này")));
    }
    let dup = one(db, "SELECT 1 AS x FROM req_links WHERE request_id = ? AND target_type = ? AND target_id = ?", &[P::I(rid), ps(ty), P::I(target)]).await.is_some()
        || (ty == "request" && one(db, "SELECT 1 AS x FROM req_links WHERE request_id = ? AND target_type = 'request' AND target_id = ?", &[P::I(target), P::I(rid)]).await.is_some());
    if dup {
        return Err(bad("Đã có liên kết này"));
    }
    let id = insert(db, "INSERT INTO req_links (request_id, target_type, target_id, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)", &[P::I(rid), ps(ty), P::I(target), popt(Some(&cut(note, 500))), P::I(user.id), ps(now_ts())]).await?;
    let title = format!("{} {}", vs(&info, "code"), vs(&info, "title"));
    flow::hist(db, rid, Some(user.id), "link", &format!("liên kết {lower} {}", title.trim()), None).await;
    if ty == "request" {
        flow::hist(db, target, Some(user.id), "link", &format!("được liên kết với đề xuất {} {}", vs(r, "code"), vs(r, "title")), None).await;
        if !silent {
            if let Some(o) = flow::get_req(db, target).await.filter(|o| vi(o, "requester_id") != user.id) {
                let t = format!("{} liên kết đề xuất của bạn với {} {}", name_of(db, user.id).await, code_name(r), vs(r, "title"));
                flow::notify_req(db, &o, &[vi(&o, "requester_id")], &t, Some(note), Some(user.id), "request").await;
            }
        }
    }
    Ok(id)
}
pub(super) async fn links(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let _ = load(&st, &u, id).await?;
    ok(Value::Array(links_of(&st, &u, id).await))
}
pub(super) async fn create_link(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    if !can_link_from(&st, &u, &x).await {
        return Err(forbid("Bạn không được liên kết đề xuất này"));
    }
    let ty = req_str(&b, "target_type", 30, "Loại liên kết")?;
    let target = req_int(&b, "target_id", "Mục liên kết")?;
    let note = opt_str(&b, "note", 500, "Ghi chú")?.unwrap_or_default();
    let lid = add_link(&st, &u, &x, &ty, target, &note, false).await?;
    audit(&st.pg, &u, "request.link", "request", Some(id), &format!("Liên kết đề xuất {} với {} #{target}", code_name(&x), link_label(&ty)), None).await;
    changed(&st, id, u.id);
    ok(json!({ "id": lid }))
}
pub(super) async fn delete_link(State(st): State<AppState>, AuthUser(u): AuthUser, Path((id, lid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let l = one(&st.pg, "SELECT * FROM req_links WHERE id = ? AND (request_id = ? OR (target_type = 'request' AND target_id = ?))", &[P::I(lid), P::I(id), P::I(id)])
        .await
        .ok_or_else(|| nf("Không tìm thấy liên kết"))?;
    let owner_req = flow::get_req(&st.pg, vi(&l, "request_id")).await;
    if !(vi(&l, "created_by") == u.id || owner(&x, &u) || owner_req.is_some_and(|o| vi(&o, "requester_id") == u.id)) {
        return Err(forbid("Chỉ người tạo liên kết hoặc người đề xuất được bỏ liên kết"));
    }
    exec(&st.pg, "DELETE FROM req_links WHERE id = ?", &[P::I(lid)]).await?;
    let other = if vi(&l, "request_id") == id { vi(&l, "target_id") } else { vi(&l, "request_id") };
    flow::hist(&st.pg, id, Some(u.id), "unlink", &format!("bỏ liên kết {} #{other}", link_label(&vs(&l, "target_type")).to_lowercase()), None).await;
    audit(&st.pg, &u, "request.unlink", "request", Some(id), &format!("Bỏ liên kết của đề xuất {}", code_name(&x)), None).await;
    changed(&st, id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn link_search(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let ty = q.get("type").map(String::as_str).filter(|s| !s.is_empty()).unwrap_or("request");
    let term = cut(q.get("q").map(|s| s.trim()).unwrap_or(""), 100);
    let like = ps(format!("%{term}%"));
    let db = &st.pg;
    let mut out = Vec::new();
    match ty {
        "request" => {
            let vis = flow::visible_where(db, &u).await;
            let sql = format!("SELECT r.id, r.code, r.title, r.status FROM req_requests r WHERE r.deleted_at IS NULL AND r.status <> 'draft' AND {vis} AND (r.code LIKE ? OR r.title LIKE ? OR r.counter_label LIKE ?) ORDER BY r.id DESC LIMIT 20");
            for x in all(db, &sql, &[ps(format!("%{term}%")), ps(format!("%{term}%")), like]).await {
                out.push(json!({ "id": x["id"], "label": format!("{} {}", vs(&x, "code"), vs(&x, "title")).trim(), "status": flow::status_label(&vs(&x, "status")) }));
            }
        }
        "task" | "workflow_job" => {
            let sql = if ty == "task" {
                "SELECT id, title FROM tasks WHERE deleted_at IS NULL AND (title LIKE ? OR CAST(id AS TEXT) = ?) ORDER BY id DESC LIMIT 60"
            } else {
                "SELECT id, code, title FROM wf_jobs WHERE deleted_at IS NULL AND (title LIKE ? OR code = ?) ORDER BY id DESC LIMIT 60"
            };
            for x in all(db, sql, &[like, ps(term.clone())]).await {
                if out.len() < 20 && st.entities.can_view(&u, ty, vi(&x, "id")).await {
                    let pre = if ty == "task" { format!("#{}", vi(&x, "id")) } else { vs(&x, "code") };
                    out.push(json!({ "id": x["id"], "label": format!("{pre} {}", vs(&x, "title")) }));
                }
            }
        }
        _ => {}
    }
    ok(Value::Array(out))
}

// ── chuyển loại ──────────────────────────────────────────────────────────────
fn suggest_mapping(src: &[Value], dst: &Value) -> Map<String, Value> {
    let mut out = Map::new();
    for f in jarr(dst, "fields").iter().filter(|f| !fields::no_input(&vs(f, "type"))) {
        let s = src
            .iter()
            .find(|x| vs(x, "key") == vs(f, "key") && vs(x, "type") != "title")
            .or_else(|| src.iter().find(|x| vs(x, "type") != "title" && unaccent(&vs(x, "label")) == unaccent(&vs(f, "label"))));
        out.insert(vs(f, "key"), s.map_or(Value::Null, |s| s["key"].clone()));
    }
    out
}
pub(super) async fn convert_preview(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let x = load(&st, &u, id).await?;
    let dst = match q.get("type_id").and_then(|s| s.parse().ok()) {
        Some(t) => flow::get_type(&st.pg, t).await,
        None => None,
    };
    let dst = dst.filter(|d| truthy(&d["is_active"])).ok_or_else(|| nf("Không tìm thấy loại đề xuất đích"))?;
    let src = jarr(&x, "fields");
    let target: Vec<Value> = jarr(&dst, "fields").into_iter().filter(|f| !fields::no_input(&vs(f, "type"))).collect();
    let source: Vec<Value> = src.iter().filter(|f| vs(f, "type") != "title").cloned().collect();
    let mode = if matches!(vs(&x, "status").as_str(), "draft" | "returned") { "inplace" } else { "copy" };
    ok(json!({ "target": { "id": dst["id"], "name": dst["name"], "fields": target }, "source_fields": source, "mapping": suggest_mapping(&src, &dst), "mode": mode }))
}
pub(super) async fn convert(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    if !owner(&x, &u) {
        return Err(forbid("Chỉ người đề xuất được chuyển loại đề xuất"));
    }
    if vs(&x, "status") == "cancelled" {
        return Err(bad("Đề xuất đã hủy"));
    }
    let dst = flow::get_type(db, req_int(&b, "type_id", "Loại đề xuất đích")?).await;
    let dst = dst.filter(|d| truthy(&d["is_active"])).ok_or_else(|| bad("Loại đề xuất đích không tồn tại hoặc đã ngừng sử dụng"))?;
    if vi(&dst, "id") == vi(&x, "type_id") {
        return Err(bad("Đề xuất đã thuộc loại này"));
    }
    let requester = vi(&x, "requester_id");
    let who = if requester == u.id { Some(u.clone()) } else { platform_core::rbac::load_user(db, requester).await.ok().flatten() };
    let allowed = match &who {
        Some(w) => flow::can_use_type(db, w, &dst).await,
        None => false,
    };
    if !allowed {
        return Err(forbid(format!("Người đề xuất không thuộc phạm vi được sử dụng loại “{}”", vs(&dst, "name"))));
    }
    let title = opt_str(&b, "title", 500, "Tiêu đề")?.filter(|s| !s.is_empty()).unwrap_or_else(|| vs(&x, "title"));
    let src = jarr(&x, "fields");
    let src_data = jobj(&x, "data");
    let mapping = parse_json(&b["mapping"]).as_object().cloned().unwrap_or_else(|| suggest_mapping(&src, &dst));
    let inplace = matches!(vs(&x, "status").as_str(), "draft" | "returned");
    let dfields = jarr(&dst, "fields");
    let mut raw = Map::new();
    let mut copied = Vec::new();
    let opts = DataOpts { draft: true, ..Default::default() };
    for f in &dfields {
        let Some(sk) = mapping.get(&vs(f, "key")).map(as_str).filter(|s| !s.is_empty()) else { continue };
        let Some(sf) = src.iter().find(|y| vs(y, "key") == sk) else { continue };
        if !inplace && (vs(f, "type") == "files" || vs(sf, "type") == "files") {
            continue;
        }
        let Some(v) = fields::convert_value(db, sf, f, src_data.get(&sk).unwrap_or(&Value::Null)).await else { continue };
        if let Ok(c) = fields::clean_value(db, f, &v, &opts).await {
            raw.insert(vs(f, "key"), c);
            copied.push(vs(f, "label"));
        }
    }
    let every: HashSet<String> = dfields.iter().map(|f| vs(f, "key")).collect();
    let data = fields::validate_data(db, &dfields, &Value::Object(raw), DataOpts { draft: true, only: Some(&every), ..Default::default() }).await?;
    let now = now_ts();
    let dname = vs(&dst, "name");
    let keep = if copied.is_empty() { String::new() } else { format!("; sao chép: {}", copied.join(", ")) };
    let (new_id, mode) = if inplace {
        exec(db, "UPDATE req_requests SET type_id = ?, type_name = ?, fields = ?, data = ?, approver_choices = '{}', sla_overrides = '{}', title = ?, updated_at = ? WHERE id = ?",
            &[P::I(vi(&dst, "id")), ps(dname.clone()), ps(Value::Array(dfields.clone()).to_string()), ps(Value::Object(data).to_string()), ps(title), ps(now), P::I(id)]).await?;
        exec(db, "DELETE FROM req_request_labels WHERE request_id = ?", &[P::I(id)]).await?;
        flow::hist(db, id, Some(u.id), "convert", &format!("chuyển loại đề xuất từ “{}” sang “{dname}”{keep}", vs(&x, "type_name")), None).await;
        changed(&st, id, u.id);
        (id, "inplace")
    } else {
        let nid = insert(db, "INSERT INTO req_requests (type_id, type_name, fields, title, data, approver_choices, sla_overrides, urgent, requester_id, department_id, status, round, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '{}', '{}', ?, ?, ?, 'draft', 0, ?, ?, ?)",
            &[P::I(vi(&dst, "id")), ps(dname.clone()), ps(Value::Array(dfields.clone()).to_string()), ps(title), ps(Value::Object(data).to_string()), P::I(vi(&x, "urgent")), P::I(requester), pint(x["department_id"].as_i64()), P::I(u.id), ps(now.clone()), ps(now.clone())]).await?;
        flow::set_followers(db, nid, &flow::follower_ids(db, id).await, requester).await?;
        exec(db, "INSERT INTO req_links (request_id, target_type, target_id, note, created_by, created_at) VALUES (?, 'request', ?, 'Chuyển loại đề xuất', ?, ?)", &[P::I(nid), P::I(id), P::I(u.id), ps(now)]).await?;
        flow::hist(db, nid, Some(u.id), "create", &format!("lập đề xuất “{dname}” chuyển từ đề xuất {} ({}){keep}", vs(&x, "code"), vs(&x, "type_name")), None).await;
        flow::hist(db, id, Some(u.id), "convert", &format!("tạo đề xuất nháp loại “{dname}” từ đề xuất này"), None).await;
        st.events.emit("request.draft_created", json!({ "id": nid, "type": "request", "actor_id": u.id }));
        (nid, "copy")
    };
    audit(db, &u, "request.convert", "request", Some(id), &format!("Chuyển loại đề xuất {} sang “{dname}”", code_name(&x)), None).await;
    ok(json!({ "id": new_id, "mode": mode, "copied": copied }))
}

// ── nhãn của đề xuất, khóa tệp ───────────────────────────────────────────────
pub(super) async fn set_labels(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let involved = owner(&x, &u) || flow::is_approver_any(db, id, u.id).await || u.can(PERM_TYPES);
    if vs(&x, "status") == "draft" || !involved {
        return Err(forbid("Chỉ người đề xuất, người duyệt hoặc người quản lý loại đề xuất được gắn nhãn"));
    }
    if !b["label_ids"].is_array() {
        return Err(bad("Nhãn là bắt buộc"));
    }
    let want = label_ids_of(&b["label_ids"]);
    let group = flow::get_type(db, vi(&x, "type_id")).await.map(|t| vs(&t, "group_name")).unwrap_or_default();
    let mut names_ = Vec::new();
    for l in &want {
        match one(db, "SELECT name FROM req_labels WHERE id = ? AND deleted_at IS NULL AND (group_name = ? OR group_name = '')", &[P::I(*l), ps(group.clone())]).await {
            Some(r) => names_.push(vs(&r, "name")),
            None => return Err(bad("Có nhãn không thuộc nhóm của đề xuất")),
        }
    }
    if want.len() > 10 {
        return Err(bad("Mỗi đề xuất tối đa 10 nhãn"));
    }
    exec(db, "DELETE FROM req_request_labels WHERE request_id = ?", &[P::I(id)]).await?;
    for l in &want {
        exec(db, "INSERT OR IGNORE INTO req_request_labels (request_id, label_id, created_by, created_at) VALUES (?, ?, ?, ?)", &[P::I(id), P::I(*l), P::I(u.id), ps(now_ts())]).await?;
    }
    let text = if names_.is_empty() { "bỏ toàn bộ nhãn".into() } else { format!("gắn nhãn: {}", names_.join(", ")) };
    flow::hist(db, id, Some(u.id), "labels", &text, None).await;
    audit(db, &u, "request.labels", "request", Some(id), &format!("Gắn nhãn đề xuất {}", code_name(&x)), None).await;
    changed(&st, id, u.id);
    ok(json!({ "ok": true, "label_ids": want }))
}

/// `label_ids` theo đúng `validate(..., { type: 'array', of: 'int' })` của Node:
/// `v.map(Number).filter(Number.isInteger)` — `null` thành **0** và VẪN được giữ lại, nên phép kiểm
/// "nhãn có thuộc nhóm không" ở dưới trả 400. `uniq_ints` thì bỏ mọi số không dương, khiến một phần
/// tử sai kiểu bị **bỏ qua trong im lặng** và tuyến trả 200 nơi Node trả 400.
fn label_ids_of(v: &Value) -> Vec<i64> {
    let items: &[Value] = match v {
        Value::Array(a) => a,
        _ => &[],
    };
    let mut seen = std::collections::HashSet::new();
    items
        .iter()
        .filter_map(|x| {
            // Như `Number()` của JS: null → 0, chuỗi rỗng → 0, true → 1, mảng/đối tượng → NaN (bỏ).
            let f: f64 = match x {
                Value::Null => 0.0,
                Value::Bool(b) => f64::from(u8::from(*b)),
                Value::Number(n) => n.as_f64()?,
                Value::String(s) => {
                    let t = s.trim();
                    if t.is_empty() {
                        0.0
                    } else {
                        t.parse().ok()?
                    }
                }
                _ => return None,
            };
            (f.is_finite() && f.fract() == 0.0).then_some(f as i64)
        })
        .filter(|n| seen.insert(*n))
        .collect()
}

/// Khóa tệp trước khi trình ký. Tệp đang trình ký không mở khóa được (kể cả admin).
pub(super) async fn lock_file(State(st): State<AppState>, AuthUser(u): AuthUser, Path((id, fid)): Path<(i64, i64)>, h: HeaderMap, b: Body) -> Out {
    csrf(&h)?;
    let b = body(b);
    let db = &st.pg;
    let _g = WRITE_LOCK.lock().await;
    let x = load(&st, &u, id).await?;
    let f = one(db, "SELECT entity, entity_id, original_name FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(fid)])
        .await
        .filter(|f| vs(f, "entity") == "request" && vi(f, "entity_id") == id)
        .ok_or_else(|| nf("Tệp không thuộc đề xuất này"))?;
    if !(owner(&x, &u) || flow::is_approver_any(db, id, u.id).await) {
        return Err(forbid("Chỉ người đề xuất hoặc người duyệt được khóa tệp"));
    }
    let want = b.get("locked").filter(|v| !v.is_null()).map_or(true, as_bool);
    if want {
        if vs(&x, "status") == "draft" {
            return Err(bad("Gửi đề xuất trước khi khóa tệp trình ký"));
        }
        exec(db, "INSERT OR IGNORE INTO req_locked_files (file_id, request_id, locked_by, locked_at) VALUES (?, ?, ?, ?)", &[P::I(fid), P::I(id), P::I(u.id), ps(now_ts())]).await?;
    } else {
        if !owner(&x, &u) {
            return Err(forbid("Chỉ người đề xuất được mở khóa tệp"));
        }
        if one(db, "SELECT 1 AS x FROM esign_docs WHERE source_type = 'request' AND source_id = ? AND source_file_id = ? AND status = 'pending' AND deleted_at IS NULL", &[P::I(id), P::I(fid)]).await.is_some() {
            return Err(bad("Tệp đang được trình ký — không mở khóa được"));
        }
        exec(db, "DELETE FROM req_locked_files WHERE file_id = ?", &[P::I(fid)]).await?;
    }
    let (act, verb) = if want { ("lock_file", "khóa") } else { ("unlock_file", "mở khóa") };
    flow::hist(db, id, Some(u.id), act, &format!("{verb} tệp “{}”", vs(&f, "original_name")), None).await;
    audit(db, &u, &format!("request.{act}"), "request", Some(id), &format!("{verb} tệp của đề xuất {}", vs(&x, "code")), None).await;
    changed(&st, id, u.id);
    ok(json!({ "ok": true, "locked": want }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// R-1: id không xem được / không tồn tại → cùng một kết quả, không có mã hay tiêu đề.
    #[test]
    fn bulk_unseen_is_neutral() {
        let v = bulk_unseen(42);
        let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(keys, ["code", "error", "id", "ok", "title"]);
        assert_eq!(v["id"], 42);
        assert_eq!(v["ok"], false);
        assert!(v["code"].is_null() && v["title"].is_null());
        assert_eq!(v["error"], "Không tìm thấy đề xuất");
        // Chỉ khác nhau ở id.
        let mut w = bulk_unseen(7);
        w["id"] = json!(42);
        assert_eq!(v, w);
    }

    /// R-2: mục liên kết không xem được → không trả mã / số / tiêu đề thật / trạng thái / đường dẫn.
    #[test]
    fn hidden_target_has_no_real_fields() {
        for (ty, label) in LINK_TYPES {
            let v = hidden_target(ty, 9);
            let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
            keys.sort_unstable();
            assert_eq!(keys, ["can_view", "code", "hidden", "id", "title", "type", "type_label"]);
            assert_eq!(v["id"], 9);
            assert_eq!(v["can_view"], false);
            assert_eq!(v["hidden"], true);
            assert!(v["code"].is_null());
            assert_eq!(v["title"], format!("{label} (không có quyền xem)"));
        }
    }
}
