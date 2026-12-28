//! `/api/recruit/*` phần 1: meta, cấu hình, lý do loại, kế hoạch năm, đề nghị của phòng, báo cáo, thời hạn lưu.

use super::*;
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, today_str, Out};
use crate::node_compat::{csv_response, ok};
use crate::tables_svc::{ids_p, placeholders};
use crate::AppState;
use axum::extract::{Path, Query, Request, State};
use axum::http::HeaderMap;
use axum::Json;
use std::collections::HashMap;

type Svc = Extension<RecruitService>;
type Qs = Query<HashMap<String, String>>;

pub(super) fn need_admin(svc: &RecruitService, u: &User) -> R<()> {
    if svc.can_admin(u) { Ok(()) } else { Err(forbidden("Chỉ người có quyền quản lý tuyển dụng được thực hiện")) }
}
fn need_manage(svc: &RecruitService, u: &User) -> R<()> {
    if svc.has_manage(u) { Ok(()) } else { Err(forbidden("Chỉ người có quyền quản lý tuyển dụng được thực hiện")) }
}
async fn need_view(svc: &RecruitService, u: &User) -> R<()> {
    if svc.can_view(u).await { Ok(()) } else { Err(forbidden("Bạn không có quyền xem thông tin tuyển dụng")) }
}
fn year_of(q: &HashMap<String, String>) -> Option<i64> {
    q.get("year").and_then(|y| y.parse().ok()).filter(|y| (2000..=2100).contains(y))
}
/// Sự kiện A3: chỉ id + loại + người thực hiện (không PII).
pub(super) fn emit(st: &AppState, name: &str, kind: &str, id: i64, actor: i64) {
    st.events.emit(name, json!({ "id": id, "type": kind, "actor_id": actor }));
}
/// Danh mục vị trí việc làm của module Hồ sơ (null nếu chưa có bảng).
pub(super) async fn hrm_positions(svc: &RecruitService) -> Option<Vec<Value>> {
    if !svc.table_exists("hrm_job_positions").await {
        return None;
    }
    Some(all(&svc.db, "SELECT id, name, NULL AS department_id FROM hrm_job_positions WHERE deleted_at IS NULL AND active = 1 ORDER BY CASE group_kind WHEN 'leader' THEN 0 WHEN 'professional' THEN 1 ELSE 2 END, sort_order, id", &[]).await)
}
pub(super) async fn check_department(svc: &RecruitService, id: Option<i64>) -> R<()> {
    match id {
        Some(d) if d != 0 && count(&svc.db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(d)]).await == 0 => Err(bad("Phòng không tồn tại")),
        _ => Ok(()),
    }
}
/// Kiểm vị trí việc làm + phòng; tự điền tên vị trí theo danh mục.
pub(super) async fn resolve_position(svc: &RecruitService, d: &mut Data, partial: bool) -> R<()> {
    if let Some(r) = d.i("position_ref").filter(|r| *r != 0) {
        let p = hrm_positions(svc).await.and_then(|l| l.into_iter().find(|x| vi(x, "id") == r)).ok_or_else(|| bad("Vị trí việc làm không tồn tại trong danh mục"))?;
        if d.s("position_name").unwrap_or_default().is_empty() {
            d.set("position_name", s(vs(&p, "name")));
        }
    }
    check_department(svc, d.i("department_id")).await?;
    let name = d.get("position_name");
    if (!partial && name.is_none()) || matches!(name, Some(P::N)) || d.s("position_name").as_deref() == Some("") {
        return Err(bad("Vị trí việc làm là bắt buộc"));
    }
    Ok(())
}

/// Xuất Excel (`format=xlsx`) chuyển sang Node — nơi có bộ dựng workbook và tự kiểm quyền.
fn wants_xlsx(req: &Request) -> bool {
    req.uri().query().is_some_and(|q| q.split('&').any(|kv| kv == "format=xlsx"))
}

// ── META, CẤU HÌNH ──
pub(super) async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let depts = svc.request_dept_ids(&u);
    let admin = svc.can_admin(&u);
    let mut names: Vec<String> = Vec::new();
    for tbl in ["rc_plan_items", "rc_requests", "rc_campaign_positions"] {
        names.extend(all(&svc.db, &format!("SELECT DISTINCT position_name FROM {tbl} WHERE deleted_at IS NULL AND position_name IS NOT NULL LIMIT 200"), &[]).await.iter().map(|r| vs(r, "position_name")));
    }
    let has_hrm = svc.table_exists("hrm_profiles").await;
    if has_hrm {
        names.extend(all(&svc.db, "SELECT DISTINCT job_position FROM hrm_profiles WHERE job_position IS NOT NULL AND job_position <> '' LIMIT 200", &[]).await.iter().map(|r| vs(r, "job_position")));
    }
    names.sort_by_key(|n| (crate::tables_svc::unaccent(n), n.clone()));
    names.dedup();
    ok(json!({
        "perms": {
            "view": svc.can_view(&u).await, "admin": admin, "manage": svc.has_manage(&u), "leader": svc.is_leader(&u).await || u.is_admin,
            "accounts": u.can("admin.users.manage"), "request": !depts.is_empty() || admin,
        },
        "council_campaign_ids": svc.council_campaign_ids(u.id).await,
        "request_dept_ids": if admin { Value::Null } else { json!(depts) },
        "methods": map_of(METHODS), "plan_status": map_of(PLAN_STATUS), "req_status": map_of(REQ_STATUS), "campaign_status": map_of(CAMPAIGN_STATUS),
        "council_roles": map_of(COUNCIL_ROLES), "round_kinds": map_of(ROUND_KINDS), "scoring": map_of(SCORING), "results": map_of(RESULT),
        "priorities": svc.priorities().await, "cfg": svc.cfg().await, "legal_basis": LEGAL_BASIS,
        "reasons": all(&svc.db, "SELECT id, name FROM rc_reject_reasons WHERE deleted_at IS NULL AND active = 1 ORDER BY sort_order, id", &[]).await,
        "positions": hrm_positions(&svc).await, "position_suggestions": names,
        "mail_configured": svc.mail_configured().await, "template_vars": map_of(TEMPLATE_VARS),
        "has_onboarding": svc.table_exists("ob_templates").await, "has_hrm": has_hrm, "today": today_str(),
    }))
}
pub(super) async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let leader = svc.is_leader(&u).await;
    let requests = if leader || svc.can_admin(&u) { count(&svc.db, "SELECT COUNT(*) FROM rc_requests WHERE deleted_at IS NULL AND status = 'pending'", &[]).await } else { 0 };
    let plans = if leader || u.is_admin { count(&svc.db, "SELECT COUNT(*) FROM rc_plans WHERE deleted_at IS NULL AND status = 'submitted'", &[]).await } else { 0 };
    ok(json!({ "sheets": svc.pending_sheets(u.id, 1000).await.len(), "requests": requests, "plans": plans }))
}
pub(super) async fn get_settings(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_admin(&svc, &u)?;
    ok(json!({
        "cfg": svc.cfg().await, "priorities": svc.priorities().await, "templates": svc.templates().await,
        "defaults": { "cfg": default_cfg(), "priorities": default_priorities(), "templates": default_templates() },
        "vars": map_of(TEMPLATE_VARS), "legal_basis": LEGAL_BASIS,
    }))
}
pub(super) async fn put_settings(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_admin(&svc, &u)?;
    // Kiểm tra toàn bộ trước, ghi sau — không để cấu hình lưu dở dang.
    let mut writes: Vec<(&str, Value)> = Vec::new();
    let mut changed = Vec::new();
    if let Some(c) = b.get("cfg").filter(|c| c.is_object()) {
        let d = validate(c, &[
            ("pass_score", T::Num(0.0, 100.0), false, "Điểm tối thiểu vòng cuối"), ("round1_pass_percent", T::Num(0.0, 100.0), false, "Tỷ lệ đạt vòng 1"),
            ("priority_for_hdld", T::Bool, false, ""), ("apply_min_days", T::Int(0, 365), false, "Thời hạn nhận hồ sơ tối thiểu"),
            ("complete_days", T::Int(1, 365), false, "Thời hạn hoàn thiện hồ sơ"), ("retention_months", T::Int(1, 120), false, "Thời hạn lưu dữ liệu ứng viên"),
            ("contact_phone", T::Str(40), false, "Điện thoại liên hệ"), ("notes", T::Str(2000), false, ""),
        ], true)?;
        let mut cur = svc.cfg().await;
        for (k, v) in d.0 {
            cur[k] = match v {
                P::I(i) if k == "priority_for_hdld" => json!(i != 0),
                P::I(i) => json!(i),
                P::R(r) => json!(r),
                P::S(x) => json!(x),
                P::N => Value::Null,
            };
        }
        writes.push(("recruit.config", cur));
        changed.push("ngưỡng, thời hạn");
    }
    if let Some(list) = b.get("priorities") {
        let list = list.as_array().ok_or_else(|| bad("Danh sách đối tượng ưu tiên không hợp lệ"))?;
        let mut codes = HashSet::new();
        let mut out = Vec::new();
        for p in list {
            let v = validate(p, &[("code", T::Str(20), true, "Mã ưu tiên"), ("label", T::Str(1000), true, "Đối tượng"), ("points", T::Num(0.0, 20.0), true, "Điểm cộng")], false)?;
            let code = v.s("code").unwrap_or_default();
            if !codes.insert(code.clone()) {
                return Err(bad(format!("Mã ưu tiên {code} bị trùng")));
            }
            out.push(json!({ "code": code, "label": v.s("label"), "points": v.f("points") }));
        }
        writes.push(("recruit.priorities", Value::Array(out)));
        changed.push("đối tượng ưu tiên");
    }
    if let Some(tp) = b.get("templates").filter(|x| x.is_object()) {
        let mut cur = svc.templates().await;
        for k in ["invite", "result_pass", "result_fail"] {
            if let Some(x) = tp.get(k).filter(|x| x.is_object()) {
                let v = validate(x, &[("subject", T::Str(250), true, "Tiêu đề thư"), ("body", T::Str(5000), true, "Nội dung thư")], false)?;
                cur[k] = json!({ "subject": v.s("subject"), "body": v.s("body") });
            }
        }
        writes.push(("recruit.templates", cur));
        changed.push("mẫu thư");
    }
    for (k, v) in &writes {
        svc.set_setting(k, v, u.id).await?;
    }
    let what = if changed.is_empty() { "không thay đổi".to_string() } else { changed.join(", ") };
    svc.audit(u.id, "recruit.settings", "recruit", None, &format!("Cập nhật cấu hình tuyển dụng: {what}")).await;
    ok(json!({ "ok": true }))
}

// ── LÝ DO LOẠI ──
const REASON: &[Field] = &[("name", T::Str(300), true, "Lý do"), ("active", T::Bool, false, ""), ("sort_order", T::Int(-100000, 100000), false, "")];
pub(super) async fn reasons(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(json!(all(&svc.db, "SELECT * FROM rc_reject_reasons WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await))
}
pub(super) async fn create_reason(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_admin(&svc, &u)?;
    let d = validate(&b, REASON, false)?;
    let name = d.s("name").unwrap_or_default();
    let id = insert(&svc.db, "rc_reject_reasons", &[("name", s(name.clone())), ("active", P::I(d.i("active").unwrap_or(1))), ("sort_order", P::I(d.i("sort_order").unwrap_or(0))), ("created_at", t()), ("updated_at", t())]).await?;
    svc.audit(u.id, "recruit.reason.create", "rc_reason", Some(id), &format!("Thêm lý do loại: {name}")).await;
    ok(json!({ "id": id }))
}
async fn load_reason(svc: &RecruitService, id: i64) -> R<Value> {
    one(&svc.db, "SELECT * FROM rc_reject_reasons WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy lý do"))
}
pub(super) async fn update_reason(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_admin(&svc, &u)?;
    let id = pid(&id)?;
    let cur = load_reason(&svc, id).await?;
    let mut d = validate(&b, REASON, true)?;
    let name = d.s("name").unwrap_or_else(|| vs(&cur, "name"));
    if name.is_empty() {
        return Err(bad("Lý do là bắt buộc"));
    }
    d.set("updated_at", t());
    update(&svc.db, "rc_reject_reasons", id, &d.0).await?;
    svc.audit(u.id, "recruit.reason.update", "rc_reason", Some(id), &format!("Sửa lý do loại: {name}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_reason(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_admin(&svc, &u)?;
    let id = pid(&id)?;
    let cur = load_reason(&svc, id).await?;
    update(&svc.db, "rc_reject_reasons", id, &[("deleted_at", t())]).await?;
    svc.audit(u.id, "recruit.reason.delete", "rc_reason", Some(id), &format!("Xóa lý do loại: {}", vs(&cur, "name"))).await;
    ok(json!({ "ok": true }))
}

// ── KẾ HOẠCH NĂM ──
const PLAN: &[Field] = &[("year", T::Int(2000, 2100), true, "Năm"), ("title", T::Str(300), true, "Tên kế hoạch"), ("note", T::Str(5000), false, "")];
const ITEM: &[Field] = &[
    ("position_ref", T::Int(0, i64::MAX), false, "Vị trí việc làm"), ("position_name", T::Str(300), false, "Vị trí việc làm"), ("department_id", T::Int(0, i64::MAX), false, "Phòng"),
    ("quantity", T::Int(1, 500), true, "Số lượng"), ("method", T::Enum(METHODS), true, "Hình thức"), ("requirements", T::Str(3000), false, ""),
    ("expected_time", T::Str(100), false, "Thời gian dự kiến"), ("note", T::Str(2000), false, ""), ("sort_order", T::Int(-100000, 100000), false, ""),
];
async fn plan_items(svc: &RecruitService, id: i64) -> Vec<Value> {
    all(&svc.db, "SELECT i.*, d.name AS department_name FROM rc_plan_items i LEFT JOIN departments d ON d.id = i.department_id WHERE i.plan_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.id", &[P::I(id)]).await
}
pub(super) async fn list_plans(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need_view(&svc, &u).await?;
    let (cond, ps) = match year_of(&q) {
        Some(y) => ("AND p.year = ?", vec![P::I(y)]),
        None => ("", vec![]),
    };
    ok(json!(all(&svc.db, &format!("SELECT p.*, u.full_name AS created_by_name, dc.full_name AS decided_by_name, (SELECT COUNT(*) FROM rc_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS item_count, (SELECT COALESCE(SUM(quantity),0) FROM rc_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS total_quantity FROM rc_plans p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users dc ON dc.id = p.decided_by WHERE p.deleted_at IS NULL {cond} ORDER BY p.year DESC, p.id DESC"), &ps).await))
}
pub(super) async fn create_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_admin(&svc, &u)?;
    let mut d = validate(&b, PLAN, false)?;
    let title = d.s("title").unwrap_or_default();
    for (k, v) in [("status", s("draft")), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let id = insert(&svc.db, "rc_plans", &d.0).await?;
    svc.audit(u.id, "recruit.plan.create", "rc_plan", Some(id), &format!("Lập kế hoạch tuyển dụng: {title}")).await;
    emit(&st, "recruit.plan.created", "rc_plan", id, u.id);
    ok(json!({ "id": id }))
}
async fn load_plan(svc: &RecruitService, u: &User, id: &str) -> R<Value> {
    need_view(svc, u).await?;
    svc.plan(pid(id)?).await.ok_or_else(|| not_found("Không tìm thấy kế hoạch"))
}
async fn editable_plan(svc: &RecruitService, u: &User, id: &str) -> R<Value> {
    need_admin(svc, u)?;
    let p = load_plan(svc, u, id).await?;
    if !["draft", "rejected"].contains(&vs(&p, "status").as_str()) {
        return Err(bad("Kế hoạch đã trình hoặc đã duyệt, không sửa được"));
    }
    Ok(p)
}
pub(super) async fn get_plan(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let p = load_plan(&svc, &u, &id).await?;
    let pid = vi(&p, "id");
    let status = vs(&p, "status");
    let mut out = p.clone();
    out["created_by_name"] = json!(svc.name_of(vo(&p, "created_by")).await);
    out["decided_by_name"] = json!(svc.name_of(vo(&p, "decided_by")).await);
    out["submitted_by_name"] = json!(svc.name_of(vo(&p, "submitted_by")).await);
    out["items"] = json!(plan_items(&svc, pid).await);
    out["can_edit"] = json!(svc.can_admin(&u) && ["draft", "rejected"].contains(&status.as_str()));
    out["can_decide"] = json!(status == "submitted" && (svc.is_leader(&u).await || u.is_admin));
    out["campaigns"] = json!(all(&svc.db, "SELECT id, code, title, status FROM rc_campaigns WHERE plan_id = ? AND deleted_at IS NULL ORDER BY id", &[P::I(pid)]).await);
    ok(out)
}
pub(super) async fn update_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, &id).await?;
    let mut d = validate(&b, PLAN, true)?;
    if d.s("title").as_deref() == Some("") {
        return Err(bad("Tên kế hoạch là bắt buộc"));
    }
    d.set("updated_at", t());
    update(&svc.db, "rc_plans", vi(&p, "id"), &d.0).await?;
    svc.audit(u.id, "recruit.plan.update", "rc_plan", vo(&p, "id"), &format!("Sửa kế hoạch tuyển dụng: {}", vs(&p, "title"))).await;
    emit(&st, "recruit.plan.updated", "rc_plan", vi(&p, "id"), u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, &id).await?;
    let id = vi(&p, "id");
    let mut tx = begin(&svc.db).await?;
    tx_update(&mut tx, "rc_plans", id, &[("deleted_at", t())]).await?;
    tx_exec(&mut tx, "UPDATE rc_requests SET plan_id = NULL, plan_item_id = NULL WHERE plan_id = ?", &[P::I(id)]).await?;
    commit(tx).await?;
    svc.audit(u.id, "recruit.plan.delete", "rc_plan", Some(id), &format!("Xóa kế hoạch tuyển dụng: {}", vs(&p, "title"))).await;
    emit(&st, "recruit.plan.deleted", "rc_plan", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn add_item(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, &id).await?;
    let mut d = validate(&b, ITEM, false)?;
    resolve_position(&svc, &mut d, false).await?;
    let (name, qty) = (d.s("position_name").unwrap_or_default(), d.i("quantity").unwrap_or(1));
    for (k, v) in [("plan_id", P::I(vi(&p, "id"))), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let iid = insert(&svc.db, "rc_plan_items", &d.0).await?;
    svc.audit(u.id, "recruit.plan.item", "rc_plan", vo(&p, "id"), &format!("Thêm vị trí {name} ({qty}) vào kế hoạch {}", vs(&p, "title"))).await;
    ok(json!({ "id": iid }))
}
async fn load_item(svc: &RecruitService, plan: i64, iid: &str) -> R<Value> {
    one(&svc.db, "SELECT * FROM rc_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL", &[P::I(pid(iid)?), P::I(plan)]).await.ok_or_else(|| not_found("Không tìm thấy dòng kế hoạch"))
}
pub(super) async fn update_item(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(String, String)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, &id).await?;
    let it = load_item(&svc, vi(&p, "id"), &iid).await?;
    let mut d = validate(&b, ITEM, true)?;
    resolve_position(&svc, &mut d, true).await?;
    d.set("updated_at", t());
    update(&svc.db, "rc_plan_items", vi(&it, "id"), &d.0).await?;
    svc.audit(u.id, "recruit.plan.item", "rc_plan", vo(&p, "id"), &format!("Sửa vị trí {} trong kế hoạch {}", vs(&it, "position_name"), vs(&p, "title"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_item(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(String, String)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, &id).await?;
    let it = load_item(&svc, vi(&p, "id"), &iid).await?;
    let mut tx = begin(&svc.db).await?;
    tx_update(&mut tx, "rc_plan_items", vi(&it, "id"), &[("deleted_at", t())]).await?;
    tx_exec(&mut tx, "UPDATE rc_requests SET plan_id = NULL, plan_item_id = NULL WHERE plan_item_id = ?", &[P::I(vi(&it, "id"))]).await?;
    commit(tx).await?;
    svc.audit(u.id, "recruit.plan.item", "rc_plan", vo(&p, "id"), &format!("Bỏ vị trí {} khỏi kế hoạch {}", vs(&it, "position_name"), vs(&p, "title"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn submit_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, &id).await?;
    let id = vi(&p, "id");
    if plan_items(&svc, id).await.is_empty() {
        return Err(bad("Kế hoạch chưa có vị trí tuyển dụng nào"));
    }
    update(&svc.db, "rc_plans", id, &[("status", s("submitted")), ("submitted_at", t()), ("submitted_by", P::I(u.id)), ("decision_note", P::N), ("updated_at", t())]).await?;
    let mut leaders: Vec<i64> = svc.director_id().await.into_iter().collect();
    leaders.extend(all(&svc.db, "SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' AND u.deleted_at IS NULL", &[]).await.iter().map(|r| vi(r, "id")));
    svc.notify(&leaders, "recruit.plan", &format!("Trình duyệt kế hoạch tuyển dụng năm {}: {}", vi(&p, "year"), vs(&p, "title")), None, &format!("/recruit/plans/{id}"), "rc_plan", id, u.id, false).await;
    svc.audit(u.id, "recruit.plan.submit", "rc_plan", Some(id), &format!("Trình duyệt kế hoạch tuyển dụng {}", vs(&p, "title"))).await;
    emit(&st, "recruit.plan.updated", "rc_plan", id, u.id);
    ok(json!({ "ok": true }))
}
async fn decide_plan(st: AppState, svc: RecruitService, u: User, id: String, b: Value, approve: bool) -> Out {
    let p = load_plan(&svc, &u, &id).await?;
    if !(svc.is_leader(&u).await || u.is_admin) {
        return Err(forbidden("Chỉ lãnh đạo Ban được duyệt kế hoạch tuyển dụng"));
    }
    if vs(&p, "status") != "submitted" {
        return Err(bad("Kế hoạch không ở trạng thái chờ duyệt"));
    }
    let d = validate(&b, &[("note", T::Str(2000), !approve, "Lý do không duyệt"), ("decision_no", T::Str(100), false, "Số quyết định")], false)?;
    let id = vi(&p, "id");
    let note = d.s("note").filter(|x| !x.is_empty());
    update(&svc.db, "rc_plans", id, &[("status", s(if approve { "approved" } else { "rejected" })), ("decided_by", P::I(u.id)), ("decided_at", t()), ("decision_note", ps_(note.as_deref())), ("decision_no", ps_(d.s("decision_no").filter(|x| !x.is_empty()).as_deref())), ("updated_at", t())]).await?;
    let mut to: Vec<i64> = [vo(&p, "created_by"), vo(&p, "submitted_by")].into_iter().flatten().collect();
    to.extend(svc.managers().await);
    let verb = if approve { "Đã duyệt" } else { "Không duyệt" };
    svc.notify(&to, "recruit.plan", &format!("{verb} kế hoạch tuyển dụng: {}", vs(&p, "title")), note.as_deref(), &format!("/recruit/plans/{id}"), "rc_plan", id, u.id, false).await;
    svc.audit(u.id, if approve { "recruit.plan.approve" } else { "recruit.plan.reject" }, "rc_plan", Some(id), &format!("{} kế hoạch tuyển dụng {}", if approve { "Duyệt" } else { "Không duyệt" }, vs(&p, "title"))).await;
    emit(&st, "recruit.plan.updated", "rc_plan", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn approve_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide_plan(st, svc, u, id, body.map_or(json!({}), |b| b.0), true).await
}
pub(super) async fn reject_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide_plan(st, svc, u, id, body.map_or(json!({}), |b| b.0), false).await
}
pub(super) async fn export_plan(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, req: Request) -> Out {
    if wants_xlsx(&req) {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let p = load_plan(&svc, &u, &id).await?;
    let rows = plan_items(&svc, vi(&p, "id")).await.iter().enumerate().map(|(i, x)| {
        vec![(i + 1).to_string(), vs(x, "position_name"), vs(x, "department_name"), vi(x, "quantity").to_string(), lookup(METHODS, &vs(x, "method")).to_string(), vs(x, "requirements"), vs(x, "expected_time"), vs(x, "note")]
    }).collect();
    Ok(csv_response(&format!("ke-hoach-tuyen-dung-{}.csv", vi(&p, "year")), &["STT", "Vị trí việc làm", "Phòng", "Số lượng", "Hình thức", "Yêu cầu, điều kiện", "Thời gian dự kiến", "Ghi chú"], rows))
}

// ── ĐỀ NGHỊ TUYỂN DỤNG CỦA PHÒNG ──
const REQ: &[Field] = &[
    ("department_id", T::Int(1, i64::MAX), true, "Phòng"), ("position_ref", T::Int(0, i64::MAX), false, ""), ("position_name", T::Str(300), false, "Vị trí việc làm"),
    ("quantity", T::Int(1, 100), true, "Số lượng"), ("method", T::Enum(METHODS), true, "Hình thức đề xuất"),
    ("reason", T::Str(3000), true, "Lý do, sự cần thiết"), ("requirements", T::Str(3000), false, ""), ("needed_by", T::Date, false, "Thời gian cần"),
];
const REQ_SELECT: &str = "SELECT q.*, d.name AS department_name, u.full_name AS requested_by_name, dc.full_name AS decided_by_name, p.title AS plan_title FROM rc_requests q LEFT JOIN departments d ON d.id = q.department_id LEFT JOIN users u ON u.id = q.requested_by LEFT JOIN users dc ON dc.id = q.decided_by LEFT JOIN rc_plans p ON p.id = q.plan_id";
async fn can_decide_req(svc: &RecruitService, u: &User) -> bool {
    svc.can_admin(u) || svc.is_leader(u).await
}
async fn load_req(svc: &RecruitService, u: &User, id: &str) -> R<Value> {
    let q = one(&svc.db, &format!("{REQ_SELECT} WHERE q.id = ? AND q.deleted_at IS NULL"), &[P::I(pid(id)?)]).await;
    if let Some(q) = q {
        if vi(&q, "requested_by") == u.id || can_decide_req(svc, u).await || svc.can_view(u).await || svc.request_dept_ids(u).contains(&vi(&q, "department_id")) {
            return Ok(q);
        }
    }
    Err(not_found("Không tìm thấy đề nghị"))
}
pub(super) async fn list_requests(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let mut cond = vec!["q.deleted_at IS NULL".to_string()];
    let mut ps = Vec::new();
    let decide = can_decide_req(&svc, &u).await;
    match q.get("scope").map(String::as_str).unwrap_or("mine") {
        "pending" => {
            if !decide {
                return Err(forbidden("Bạn không có quyền thực hiện"));
            }
            cond.push("q.status = 'pending'".into());
        }
        "all" => {
            if !(decide || svc.can_view(&u).await) {
                return Err(forbidden("Bạn không có quyền xem toàn bộ đề nghị"));
            }
        }
        _ => {
            let depts = svc.request_dept_ids(&u);
            let extra = if depts.is_empty() { String::new() } else { format!("OR q.department_id IN ({})", placeholders(depts.len())) };
            cond.push(format!("(q.requested_by = ? {extra})"));
            ps.push(P::I(u.id));
            ps.extend(ids_p(&depts));
        }
    }
    if let Some(x) = q.get("status").filter(|x| keys(REQ_STATUS).contains(&x.as_str())) {
        cond.push("q.status = ?".into());
        ps.push(s(x.clone()));
    }
    if let Some(y) = year_of(&q) {
        cond.push("substr(q.created_at, 1, 4) = ?".into());
        ps.push(s(y.to_string()));
    }
    if let Some(x) = q.get("q").filter(|x| !x.is_empty()) {
        cond.push("(q.position_name LIKE ? OR q.reason LIKE ?)".into());
        ps.extend([s(format!("%{x}%")), s(format!("%{x}%"))]);
    }
    let mut rows = all(&svc.db, &format!("{REQ_SELECT} WHERE {} ORDER BY CASE q.status WHEN 'pending' THEN 0 ELSE 1 END, q.id DESC LIMIT 500", cond.join(" AND ")), &ps).await;
    let admin = svc.can_admin(&u);
    for r in &mut rows {
        let pending = vs(r, "status") == "pending";
        r["can_decide"] = json!(pending && decide);
        r["can_edit"] = json!(pending && (vi(r, "requested_by") == u.id || admin));
    }
    ok(json!(rows))
}
pub(super) async fn create_request(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let mut d = validate(&b, REQ, false)?;
    resolve_position(&svc, &mut d, false).await?;
    let dept = d.i("department_id").unwrap_or(0);
    if !svc.can_admin(&u) && !svc.request_dept_ids(&u).contains(&dept) {
        return Err(forbidden("Bạn chỉ lập đề nghị tuyển dụng cho phòng mình phụ trách"));
    }
    let (name, qty) = (d.s("position_name").unwrap_or_default(), d.i("quantity").unwrap_or(1));
    for (k, v) in [("status", s("pending")), ("requested_by", P::I(u.id)), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let id = insert(&svc.db, "rc_requests", &d.0).await?;
    let dname = one(&svc.db, "SELECT name FROM departments WHERE id = ?", &[P::I(dept)]).await.map(|r| vs(&r, "name")).unwrap_or_default();
    svc.notify(&svc.managers().await, "recruit.request", &format!("Đề nghị tuyển dụng: {name} ({qty} người)"), Some(&format!("Phòng đề nghị: {dname}")), "/recruit/requests?scope=pending", "rc_request", id, u.id, false).await;
    svc.audit(u.id, "recruit.request.create", "rc_request", Some(id), &format!("Đề nghị tuyển dụng {name} ({qty})")).await;
    emit(&st, "recruit.request.created", "rc_request", id, u.id);
    ok(json!({ "id": id }))
}
pub(super) async fn get_request(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    ok(load_req(&svc, &u, &id).await?)
}
pub(super) async fn update_request(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let q = load_req(&svc, &u, &id).await?;
    if vs(&q, "status") != "pending" {
        return Err(bad("Đề nghị đã được xử lý, không sửa được"));
    }
    if vi(&q, "requested_by") != u.id && !svc.can_admin(&u) {
        return Err(forbidden("Chỉ người lập đề nghị được sửa"));
    }
    let mut d = validate(&b, REQ, true)?;
    resolve_position(&svc, &mut d, true).await?;
    if d.i("department_id").is_some_and(|x| !svc.can_admin(&u) && !svc.request_dept_ids(&u).contains(&x)) {
        return Err(forbidden("Bạn chỉ lập đề nghị cho phòng mình phụ trách"));
    }
    d.set("updated_at", t());
    update(&svc.db, "rc_requests", vi(&q, "id"), &d.0).await?;
    svc.audit(u.id, "recruit.request.update", "rc_request", vo(&q, "id"), &format!("Sửa đề nghị tuyển dụng {}", vs(&q, "position_name"))).await;
    emit(&st, "recruit.request.updated", "rc_request", vi(&q, "id"), u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn cancel_request(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let q = load_req(&svc, &u, &id).await?;
    if vs(&q, "status") != "pending" {
        return Err(bad("Chỉ hủy được đề nghị đang chờ duyệt"));
    }
    if vi(&q, "requested_by") != u.id && !svc.can_admin(&u) {
        return Err(forbidden("Chỉ người lập đề nghị được hủy"));
    }
    update(&svc.db, "rc_requests", vi(&q, "id"), &[("status", s("cancelled")), ("updated_at", t())]).await?;
    svc.audit(u.id, "recruit.request.cancel", "rc_request", vo(&q, "id"), &format!("Hủy đề nghị tuyển dụng {}", vs(&q, "position_name"))).await;
    emit(&st, "recruit.request.updated", "rc_request", vi(&q, "id"), u.id);
    ok(json!({ "ok": true }))
}
fn item_from_request(q: &Value, plan: i64) -> Vec<(&'static str, P)> {
    let needed = vs(q, "needed_by");
    vec![
        ("plan_id", P::I(plan)), ("position_ref", jp(&q["position_ref"])), ("position_name", s(vs(q, "position_name"))), ("department_id", jp(&q["department_id"])),
        ("quantity", jp(&q["quantity"])), ("method", s(vs(q, "method"))), ("requirements", jp(&q["requirements"])),
        ("expected_time", if needed.is_empty() { P::N } else { s(fmt_d(&needed)) }), ("request_id", P::I(vi(q, "id"))), ("created_at", t()), ("updated_at", t()),
    ]
}
async fn draft_plan(svc: &RecruitService, id: i64) -> R<Value> {
    svc.plan(id).await.filter(|p| ["draft", "rejected"].contains(&vs(p, "status").as_str())).ok_or_else(|| bad("Chỉ đưa được vào kế hoạch đang soạn"))
}
async fn decide_req(st: AppState, svc: RecruitService, u: User, id: String, b: Value, approve: bool) -> Out {
    let q = load_req(&svc, &u, &id).await?;
    if !can_decide_req(&svc, &u).await {
        return Err(forbidden("Bạn không có quyền duyệt đề nghị tuyển dụng"));
    }
    if vs(&q, "status") != "pending" {
        return Err(bad("Đề nghị không ở trạng thái chờ duyệt"));
    }
    let d = validate(&b, &[("note", T::Str(2000), !approve, "Lý do không duyệt"), ("plan_id", T::Int(0, i64::MAX), false, "")], false)?;
    let plan = d.i("plan_id").filter(|p| approve && *p != 0);
    if let Some(p) = plan {
        draft_plan(&svc, p).await?;
        if !svc.can_admin(&u) {
            return Err(forbidden("Chỉ người quản lý tuyển dụng đưa đề nghị vào kế hoạch"));
        }
    }
    let id = vi(&q, "id");
    let note = d.s("note").filter(|x| !x.is_empty());
    let mut tx = begin(&svc.db).await?;
    // Chốt trạng thái trước (chỉ khi còn chờ) để hai người duyệt cùng lúc không tạo hai dòng kế hoạch.
    let n = tx_exec(&mut tx, "UPDATE rc_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
        &[s(if approve { "approved" } else { "rejected" }), P::I(u.id), t(), ps_(note.as_deref()), t(), P::I(id)]).await?;
    if n == 0 {
        return Err(bad("Đề nghị không ở trạng thái chờ duyệt"));
    }
    let mut item = None;
    if let Some(p) = plan {
        let iid = tx_insert(&mut tx, "rc_plan_items", &item_from_request(&q, p)).await?;
        tx_update(&mut tx, "rc_requests", id, &[("plan_id", P::I(p)), ("plan_item_id", P::I(iid))]).await?;
        item = Some(iid);
    }
    commit(tx).await?;
    let verb = if approve { "Đã duyệt" } else { "Không duyệt" };
    svc.notify(&[vi(&q, "requested_by")], "recruit.request", &format!("{verb} đề nghị tuyển dụng: {}", vs(&q, "position_name")), note.as_deref(), "/recruit/requests", "rc_request", id, u.id, false).await;
    svc.audit(u.id, if approve { "recruit.request.approve" } else { "recruit.request.reject" }, "rc_request", Some(id), &format!("{} đề nghị tuyển dụng {}", if approve { "Duyệt" } else { "Không duyệt" }, vs(&q, "position_name"))).await;
    emit(&st, "recruit.request.updated", "rc_request", id, u.id);
    ok(json!({ "ok": true, "plan_item_id": item }))
}
pub(super) async fn approve_request(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide_req(st, svc, u, id, body.map_or(json!({}), |b| b.0), true).await
}
pub(super) async fn reject_request(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide_req(st, svc, u, id, body.map_or(json!({}), |b| b.0), false).await
}
pub(super) async fn request_to_plan(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_admin(&svc, &u)?;
    let q = load_req(&svc, &u, &id).await?;
    if vs(&q, "status") != "approved" {
        return Err(bad("Chỉ đưa đề nghị đã duyệt vào kế hoạch"));
    }
    if vo(&q, "plan_item_id").is_some_and(|x| x != 0) {
        return Err(bad("Đề nghị đã có trong kế hoạch"));
    }
    let d = validate(&b, &[("plan_id", T::Int(1, i64::MAX), true, "Kế hoạch")], false)?;
    let p = draft_plan(&svc, d.i("plan_id").unwrap_or(0)).await?;
    let mut tx = begin(&svc.db).await?;
    let iid = tx_insert(&mut tx, "rc_plan_items", &item_from_request(&q, vi(&p, "id"))).await?;
    if tx_exec(&mut tx, "UPDATE rc_requests SET plan_id = ?, plan_item_id = ?, updated_at = ? WHERE id = ? AND plan_item_id IS NULL", &[P::I(vi(&p, "id")), P::I(iid), t(), P::I(vi(&q, "id"))]).await? == 0 {
        return Err(bad("Đề nghị đã có trong kế hoạch"));
    }
    commit(tx).await?;
    svc.audit(u.id, "recruit.request.to_plan", "rc_request", vo(&q, "id"), &format!("Đưa đề nghị {} vào kế hoạch {}", vs(&q, "position_name"), vs(&p, "title"))).await;
    ok(json!({ "ok": true, "plan_item_id": iid }))
}

// ── BÁO CÁO (chỉ số liệu tổng hợp, không có dữ liệu cá nhân) ──
async fn report_rows(svc: &RecruitService, year: Option<i64>) -> Vec<Value> {
    let (cond, ps) = match year {
        Some(y) => ("AND year = ?", vec![P::I(y)]),
        None => ("", vec![]),
    };
    let mut out = Vec::new();
    for c in all(&svc.db, &format!("SELECT * FROM rc_campaigns WHERE deleted_at IS NULL {cond} ORDER BY year DESC, id DESC"), &ps).await {
        let id = P::I(vi(&c, "id"));
        let base = "SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL";
        let total = count(&svc.db, base, &[id.clone()]).await;
        let quota = count(&svc.db, "SELECT COALESCE(SUM(quota),0) FROM rc_campaign_positions WHERE campaign_id = ? AND deleted_at IS NULL", &[id.clone()]).await;
        let mut reached = Vec::new();
        for r in svc.rounds(vi(&c, "id")).await {
            let seq = P::I(vi(&r, "seq"));
            reached.push(json!({
                "seq": r["seq"], "name": r["name"],
                "reached": count(&svc.db, &format!("{base} AND (round_seq > ? OR (round_seq = ? AND (status = 'active' OR rejected_round = ?)))"), &[id.clone(), seq.clone(), seq.clone(), seq]).await,
                "passed": count(&svc.db, "SELECT COUNT(*) FROM rc_round_results rr JOIN rc_candidates x ON x.id = rr.candidate_id WHERE x.campaign_id = ? AND x.deleted_at IS NULL AND rr.round_id = ? AND rr.passed = 1", &[id.clone(), P::I(vi(&r, "id"))]).await,
            }));
        }
        let hired = count(&svc.db, &format!("{base} AND result = 'passed'"), &[id.clone()]).await;
        let rejected = count(&svc.db, &format!("{base} AND status = 'rejected'"), &[id]).await;
        let first = |ks: &[&str]| ks.iter().map(|k| vs(&c, k)).find(|x| !x.is_empty()).map(|x| x.chars().take(10).collect::<String>()).unwrap_or_default();
        let start = first(&["notice_date", "apply_from", "created_at"]);
        let end = first(&["announced_at", "finalized_at"]);
        let days = parse_date(&start).zip(parse_date(&end)).map(|(a, b)| (b - a).whole_days());
        let ratio = |a: i64, b: i64, k: f64| if b > 0 { json!((a as f64 / b as f64 * k).round() / 10.0) } else { Value::Null };
        out.push(json!({
            "id": c["id"], "code": c["code"], "title": c["title"], "year": c["year"], "method": c["method"], "method_label": lookup(METHODS, &vs(&c, "method")),
            "status": c["status"], "status_label": lookup(CAMPAIGN_STATUS, &vs(&c, "status")), "quota": quota, "total": total, "rejected": rejected, "hired": hired, "rounds": reached,
            "hire_rate": ratio(hired, total, 1000.0), "fill_rate": ratio(hired, quota, 1000.0), "competition": ratio(total, quota, 10.0),
            "days": days, "start": start, "end": if end.is_empty() { Value::Null } else { json!(end) },
        }));
    }
    out
}
pub(super) async fn reports(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: Request) -> Out {
    if wants_xlsx(&req) {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    need_view(&svc, &u).await?;
    let year = year_of(&q);
    let rows = report_rows(&svc, year).await;
    if q.get("format").is_some_and(|f| !f.is_empty()) {
        let max = rows.iter().map(|x| x["rounds"].as_array().map_or(0, Vec::len)).max().unwrap_or(0);
        let mut head: Vec<String> = ["Mã đợt", "Đợt tuyển dụng", "Năm", "Hình thức", "Trạng thái", "Chỉ tiêu", "Số hồ sơ"].map(String::from).to_vec();
        for i in 0..max {
            head.push(format!("Vòng {}: số dự", i + 1));
            head.push(format!("Vòng {}: số đạt", i + 1));
        }
        head.extend(["Bị loại", "Trúng tuyển", "Tỷ lệ trúng tuyển trên hồ sơ (%)", "Tỷ lệ hoàn thành chỉ tiêu (%)", "Tỷ lệ chọi (hồ sơ/chỉ tiêu)", "Ngày bắt đầu", "Ngày có kết quả", "Thời gian tuyển (ngày)"].map(String::from));
        let cell = |v: &Value| match v {
            Value::Null => String::new(),
            Value::String(x) => x.clone(),
            Value::Number(n) => num(n.as_f64().unwrap_or(0.0)),
            other => other.to_string(),
        };
        let data = rows.iter().map(|x| {
            let mut line: Vec<String> = ["code", "title", "year", "method_label", "status_label", "quota", "total"].iter().map(|k| cell(&x[*k])).collect();
            for i in 0..max {
                line.push(cell(&x["rounds"][i]["reached"]));
                line.push(cell(&x["rounds"][i]["passed"]));
            }
            line.extend(["rejected", "hired", "hire_rate", "fill_rate", "competition", "start", "end", "days"].iter().map(|k| cell(&x[*k])));
            line
        }).collect();
        let head: Vec<&str> = head.iter().map(String::as_str).collect();
        return Ok(csv_response(&format!("bao-cao-tuyen-dung{}.csv", year.map(|y| format!("-{y}")).unwrap_or_default()), &head, data));
    }
    let sum = |k: &str| rows.iter().map(|x| vi(x, k)).sum::<i64>();
    let days: Vec<i64> = rows.iter().filter_map(|x| vo(x, "days")).collect();
    let avg = if days.is_empty() { None } else { Some((days.iter().sum::<i64>() as f64 / days.len() as f64).round() as i64) };
    ok(json!({ "totals": { "campaigns": rows.len(), "quota": sum("quota"), "total": sum("total"), "hired": sum("hired"), "avg_days": avg }, "rows": rows }))
}

// ── THỜI HẠN LƯU DỮ LIỆU ỨNG VIÊN ──
pub(super) async fn retention(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_manage(&svc, &u)?;
    ok(json!({
        "months": svc.cfg().await["retention_months"], "due": svc.retention_due().await.len(),
        "anonymized": count(&svc.db, "SELECT COUNT(*) FROM rc_candidates WHERE anonymized_at IS NOT NULL", &[]).await,
    }))
}
pub(super) async fn retention_run(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u)?;
    let due = svc.retention_due().await;
    let n = svc.anonymize(&due, u.id).await?;
    svc.audit(u.id, "recruit.anonymize", "rc_candidate", None, &format!("Ẩn danh {n} hồ sơ ứng viên hết thời hạn lưu (chạy thủ công)")).await;
    ok(json!({ "anonymized": n }))
}
