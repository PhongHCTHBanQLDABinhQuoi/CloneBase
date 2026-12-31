//! Đơn nghỉ: xem trước, tạo (cá nhân/hộ/hàng loạt), danh sách, chi tiết, sửa, duyệt, từ chối, hủy.
//! Kiểm quyền 2 lớp: per-request (perm timeoff.*) + per-object (`Env::can_view/can_decide`, người nộp/người duyệt/…).
use super::fund::{Env, PERM_MANAGE};
use super::plan::{describe, Plan, PlanOpts};
use super::util::*;
use super::Svc;
use crate::auth::AuthUser;
use crate::meetings::{bad, csv_response, forbidden, guard_csrf, into_resp, not_found, now_str, ok, q, Out};
use crate::tb;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::Extension;
use platform_core::{cau_hinh, User};
use serde_json::{json, Value};
use std::collections::HashMap;

type Q = Query<HashMap<String, String>>;

pub(super) fn need_manage(env: &Env, u: &User) -> Result<(), axum::response::Response> {
    if env.can_manage(u) { Ok(()) } else { Err(into_resp(forbidden("Chỉ Phòng Hành chính - Tổng hợp (quyền quản lý nghỉ phép) được thực hiện"))) }
}
fn e<T>(r: R<T>) -> Result<T, axum::response::Response> {
    r.map_err(into_resp)
}

/// Kiểm đầu vào đơn: loại, ngày, lý do, buổi, giờ, độ dài chuỗi.
pub fn check_req(b: &Value) -> Result<(), crate::meetings::ApiErr> {
    if i_of(b, "type_id").is_none() {
        return Err(bad("Loại nghỉ / vắng mặt là bắt buộc"));
    }
    if !valid_date(&s_of(b, "from_date")) {
        return Err(bad("Từ ngày là bắt buộc và phải dạng YYYY-MM-DD"));
    }
    if let Some(t) = opt_s(b, "to_date") {
        if !valid_date(&t) {
            return Err(bad("Đến ngày không hợp lệ"));
        }
    }
    match opt_s(b, "reason") {
        None => return Err(bad("Lý do / nội dung là bắt buộc")),
        Some(r) if r.chars().count() > 3000 => return Err(bad("Lý do / nội dung tối đa 3000 ký tự")),
        _ => {}
    }
    if let Some(u) = opt_s(b, "unit") {
        if u != "day" && u != "hour" {
            return Err(bad("Đơn vị nghỉ không hợp lệ"));
        }
    }
    for k in ["from_part", "to_part"] {
        if let Some(p) = opt_s(b, k) {
            if !PARTS.iter().any(|(c, _)| *c == p) {
                return Err(bad("Buổi nghỉ không hợp lệ"));
            }
        }
    }
    for k in ["from_time", "to_time"] {
        if let Some(t) = opt_s(b, k) {
            if !is_hm(&t) {
                return Err(bad("Giờ phải dạng HH:MM"));
            }
        }
    }
    if opt_s(b, "location").map_or(false, |l| l.chars().count() > 500) || opt_s(b, "handover_note").map_or(false, |l| l.chars().count() > 2000) {
        return Err(bad("Địa điểm tối đa 500 ký tự, ghi chú bàn giao tối đa 2000 ký tự"));
    }
    Ok(())
}

async fn load_req(env: &Env, u: &User, id: i64) -> Result<Value, axum::response::Response> {
    let x = e(env.get_req(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy đơn")))?;
    if !env.can_view(u, &x).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem đơn này")));
    }
    Ok(x)
}
async fn req_dates(env: &Env, rid: i64) -> Vec<String> {
    rows(&env.db, "SELECT date FROM to_request_days WHERE request_id = ?", &tb![rid]).await.unwrap_or_default().iter().map(|d| s_of(d, "date")).collect()
}

const LIST_SQL: &str = "SELECT r.*, u.full_name AS user_name, u.avatar_color, d.name AS department_name, a.full_name AS approver_name, h.full_name AS handover_name, \
 CASE WHEN r.decided_on_behalf_of IS NOT NULL AND dc.full_name IS NOT NULL THEN dc.full_name || ' (thay mặt ' || COALESCE(dob.full_name, '') || ')' ELSE dc.full_name END AS decided_by_name, \
 t.color AS type_color, cb.full_name AS created_by_name, \
 (SELECT COUNT(*) FROM files f WHERE f.entity = 'timeoff_request' AND f.entity_id = r.id AND f.deleted_at IS NULL) AS file_count \
 FROM to_requests r JOIN users u ON u.id = r.user_id LEFT JOIN departments d ON d.id = r.department_id \
 LEFT JOIN users a ON a.id = r.approver_id LEFT JOIN users h ON h.id = r.handover_user_id LEFT JOIN users dc ON dc.id = r.decided_by \
 LEFT JOIN users dob ON dob.id = r.decided_on_behalf_of LEFT JOIN users cb ON cb.id = r.created_by LEFT JOIN to_types t ON t.id = r.type_id WHERE ";

fn approver_info(env_name: &str, p: &Plan) -> Value {
    json!({"approver_id": p.approver.id, "approver_name": env_name, "approver_level": p.approver.level, "approver_basis": p.approver.basis, "self_approve": p.approver.self_approve})
}

// ── Xem trước ─────────────────────────────────────────────────────────────────────────────────
pub async fn preview(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let g = |k: &str| qs.get(k).cloned().unwrap_or_default();
    let has_files = g("has_files") == "1";
    let mut input = json!({
        "type_id": g("type_id").parse::<i64>().ok(), "unit": if g("unit") == "hour" { "hour" } else { "day" }, "from_date": g("from_date"),
        "to_date": if g("to_date").is_empty() { g("from_date") } else { g("to_date") }, "from_part": g("from_part"), "to_part": g("to_part"),
        "from_time": g("from_time"), "to_time": g("to_time"), "is_urgent": g("is_urgent") == "1" || g("is_urgent") == "true",
        "location": if g("location").is_empty() { "x".to_string() } else { g("location") }, "handover_user_id": g("handover_user_id").parse::<i64>().ok(),
        "file_ids": if has_files { json!([0]) } else { json!([]) },
    });
    if g("from_time").is_empty() { set(&mut input, "from_time", Value::Null); }
    if g("to_time").is_empty() { set(&mut input, "to_time", Value::Null); }
    let exclude = g("exclude_id").parse::<i64>().unwrap_or(0);
    let mut uid = u.id;
    if let Some(t) = g("user_id").parse::<i64>().ok().filter(|t| *t != u.id) {
        if !env.can_manage(&u) {
            return ok(json!({"ok": false, "error": "Chỉ Phòng Hành chính - Tổng hợp được tạo hộ đơn"}));
        }
        uid = t;
    }
    if exclude != 0 {
        match e(env.get_req(exclude).await)? {
            Some(x) if i_of(&x, "user_id") == Some(uid) => {}
            _ => return ok(json!({"ok": false, "error": "Không tìm thấy đơn đang sửa"})),
        }
    }
    let relax = uid != u.id && g("relax") != "0";
    match env.plan(uid, &input, &PlanOpts { exclude_id: exclude, has_files, relax }).await {
        Ok(p) => {
            let dates: Vec<String> = p.days.iter().map(|d| d.date.clone()).collect();
            let period_warn = match env.assert_period(Some(&u), &dates, if exclude != 0 { "sửa" } else { "tạo" }).await {
                Ok(w) => w,
                Err((_, m)) => return ok(json!({"ok": false, "error": m})),
            };
            let mut warnings = p.warnings.clone();
            warnings.extend(period_warn);
            let mut bal = vec![];
            if p.fund_mode == "pool" {
                for (y, _) in &p.per_year {
                    bal.push(env.balance(uid, y.parse().unwrap_or(0), exclude, false).await);
                }
            }
            let comp = if p.fund_mode == "comp" || (p.fund_mode == "pool" && env.fund_order("pool").iter().any(|f| f == "comp")) { env.comp_balance(uid, exclude).await } else { Value::Null };
            let an = env.name_of(Some(p.approver.id)).await;
            let mut out = json!({
                "ok": true, "days": p.total, "day_list": p.days.iter().map(super::plan::day_json).collect::<Vec<_>>(), "return_date": p.return_date, "urgent_deadline": p.deadline,
                "warnings": warnings, "balances": bal, "unit": p.unit, "hours": p.hours, "raw_minutes": p.span.as_ref().map(|s| s.raw_minutes), "is_late": p.is_late,
                "fund_mode": p.fund_mode, "allocation": p.allocation, "allocation_text": Env::allocation_text(&p.allocation), "comp": comp,
            });
            if let (Value::Object(o), Value::Object(a)) = (&mut out, approver_info(&an, &p)) {
                o.extend(a);
            }
            ok(out)
        }
        Err((st, m)) if st.as_u16() < 500 => ok(json!({"ok": false, "error": m})),
        Err(er) => Err(into_resp(er)),
    }
}

// ── Tạo đơn ───────────────────────────────────────────────────────────────────────────────────
struct Created {
    id: i64,
    x: Value,
    p: Plan,
}
async fn create_request(env: &Env, u: &User, target: &Value, data: &Value, relax: bool) -> R<Created> {
    let phong = platform_core::cau_hinh::phong_hc(&env.db).await;
    let tid = i_of(target, "id").unwrap_or(0);
    let on_behalf = tid != u.id;
    let mut p = env.plan(tid, data, &PlanOpts { exclude_id: 0, has_files: false, relax }).await?;
    let dates: Vec<String> = p.days.iter().map(|d| d.date.clone()).collect();
    if let Some(w) = env.assert_period(Some(u), &dates, "tạo").await? {
        p.warnings.push(w);
    }
    let t = now_str();
    let is_self = p.approver.self_approve;
    let cap_tren = if is_self { cau_hinh::chu_quan_ngan_rieng(&env.db).await } else { None };
    let tr = &p.type_row;
    let tname = s_of(tr, "name");
    let tfull = s_of(target, "full_name");
    let who_approver = env.name_of(Some(p.approver.id)).await; // đọc trước khi mở giao dịch (tránh chờ kết nối)
    // Trường khai báo riêng của loại nghỉ (dòng 631): kiểm TRƯỚC khi mở giao dịch.
    let extra_fields = super::bal::check_field_values(&env.db, i_of(tr, "id").unwrap_or(0), data.get("fields").unwrap_or(&Value::Null))
        .await
        .map_err(bad)?;
    let mut tx = env.db.begin().await.map_err(crate::meetings::db_err)?;
    let rid = insert(
        &mut *tx,
        "to_requests",
        vec![
            ("user_id", tid.into()), ("department_id", i_of(target, "department_id").into()), ("type_id", i_of(tr, "id").into()), ("type_code", s_of(tr, "code").into()),
            ("type_name", tname.clone().into()), ("kind", s_of(tr, "kind").into()), ("paid", i_of(tr, "paid").unwrap_or(1).into()),
            ("deduct_annual", (if p.fund_mode == "pool" { 1i64 } else { 0 }).into()), ("counts_as_working", i_of(tr, "counts_as_working").unwrap_or(0).into()),
            ("fund_mode", p.fund_mode.clone().into()), ("unit", p.unit.into()), ("from_time", p.from_time.clone().into()), ("to_time", p.to_time.clone().into()),
            ("hours", p.hours.into()), ("is_late", (if p.is_late { 1i64 } else { 0 }).into()), ("from_date", p.from.clone().into()), ("from_part", p.from_part.clone().into()),
            ("to_date", p.to.clone().into()), ("to_part", p.to_part.clone().into()), ("days", p.total.into()), ("return_date", p.return_date.clone().into()),
            ("is_urgent", (if p.urgent { 1i64 } else { 0 }).into()), ("urgent_deadline", p.deadline.clone().into()), ("reason", s_of(data, "reason").trim().to_string().into()),
            ("location", opt_s(data, "location").into()), ("handover_user_id", i_of(data, "handover_user_id").filter(|h| *h != 0).into()), ("handover_note", opt_s(data, "handover_note").into()),
            ("step_seq", p.approver.step_seq.into()), ("status", (if is_self { "approved" } else { "pending" }).into()), ("approver_id", p.approver.id.into()), ("approver_level", p.approver.level.into()), ("approver_basis", p.approver.basis.clone().into()),
            ("decided_by", (if is_self { Some(tid) } else { None }).into()), ("decided_at", (if is_self { Some(t.clone()) } else { None }).into()),
            ("decision_note", (if is_self { Some(format!("Giám đốc tự đăng ký; ghi nhận, {phong} tổng hợp báo cáo {}", cap_tren.clone().unwrap_or_else(|| format!("UBND phường {}", cau_hinh::DIA_DANH_MAC_DINH)))) } else { None }).into()),
            ("self_registered", (if is_self { 1i64 } else { 0 }).into()), ("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_at", t.clone().into()),
        ],
    )
    .await?;
    save_days(&mut tx, rid, tid, &p).await?;
    // Duyệt nhiều bước (dòng 544): ghi sẵn bước đang chờ để người dùng thấy đơn đang ở đâu.
    if let Some(seq) = p.approver.step_seq {
        insert(&mut *tx, "to_request_steps", vec![
            ("request_id", rid.into()), ("seq", seq.into()), ("level", p.approver.level.into()), ("approver_id", p.approver.id.into()),
        ]).await?;
    }
    for (fid, val) in &extra_fields {
        insert(&mut *tx, "to_field_values", vec![("request_id", rid.into()), ("field_id", (*fid).into()), ("value", val.clone().into())]).await?;
    }
    attach_files(&mut tx, u.id, rid, data).await?;
    Env::save_allocations(&mut tx, rid, tid, &p.allocation).await?;
    let alloc = if p.allocation.is_empty() { String::new() } else { format!("; trừ {}", Env::allocation_text(&p.allocation)) };
    hist(
        &mut *tx, rid, u.id, "create",
        &format!(
            "{}{}{}{}, {}{} ngày; người duyệt: {}{}",
            if on_behalf { format!("tạo hộ đơn cho {tfull}: ") } else { "nộp đơn ".to_string() }, tname,
            if p.urgent { " (nghỉ đột xuất, nộp bổ sung)" } else { "" }, if p.is_late { " (nộp muộn)" } else { "" },
            if p.unit == "hour" { format!("{} = ", fmt_h(p.hours.unwrap_or(0.0))) } else { String::new() }, fmt_n(p.total), who_approver, alloc
        ),
        None,
    )
    .await?;
    if is_self {
        hist(&mut *tx, rid, u.id, "self", "Giám đốc tự đăng ký, hệ thống ghi nhận đã duyệt", None).await?;
        let r = json!({"id": rid, "user_id": tid, "type_name": tname});
        env.ledger_for_request(&mut tx, &r, &p.allocation, "deduct", Some(u.id), None).await?;
    }
    tx.commit().await.map_err(crate::meetings::db_err)?;
    let x = env.get_req(rid).await?.unwrap_or(Value::Null);
    let desc = describe(&x);
    let who = if on_behalf { format!("{} (tạo hộ cho {tfull})", u.username) } else { u.username.clone() };
    let who_name = one(&env.db, "SELECT full_name FROM users WHERE id = ?", &tb![u.id]).await?.map(|v| s_of(&v, "full_name")).unwrap_or(who);
    let who_label = if on_behalf { format!("{who_name} (tạo hộ cho {tfull})") } else { who_name.clone() };
    let tlow = tname.to_lowercase();
    let ho = i_of(&x, "handover_user_id");
    if is_self {
        let mut to = env.hr_ids().await;
        to.extend(ho);
        notify(&env.db, &to, "timeoff.self", &format!("Giám đốc {tfull} đăng ký {tlow}"), &format!("{desc}. Đề nghị {phong} tổng hợp báo cáo {}.", cap_tren.as_deref().unwrap_or("UBND phường")), rid, Some(u.id)).await;
    } else {
        notify_approver(env, &x, p.approver.id, &format!("{who_label} gửi đơn {tlow} chờ bạn duyệt"), &format!("{desc}{}{}", if p.urgent { ", NGHỈ ĐỘT XUẤT" } else { "" }, if p.is_late { ", NỘP MUỘN" } else { "" }), Some(u.id), "timeoff.submit").await;
        if p.urgent {
            notify(&env.db, &env.hr_ids().await, "timeoff.urgent", &format!("Nghỉ đột xuất: {tfull}"), &desc, rid, Some(u.id)).await;
        }
        if let Some(h) = ho {
            notify(&env.db, &[h], "timeoff.handover", &format!("{tfull} đề nghị bạn nhận bàn giao công việc"), &format!("{desc} (chờ duyệt)"), rid, Some(u.id)).await;
        }
    }
    if on_behalf {
        notify(&env.db, &[tid], "timeoff.on_behalf", &format!("{who_name} đã tạo hộ đơn {tlow} cho bạn"), &desc, rid, Some(u.id)).await;
    }
    audit(&env.db, u.id, if on_behalf { "timeoff.create_on_behalf" } else { "timeoff.create" }, "timeoff_request", Some(rid), &format!("{}: {desc}", if on_behalf { format!("Tạo hộ đơn cho {tfull}") } else { "Nộp đơn".to_string() })).await;
    Ok(Created { id: rid, x, p })
}
/// Gắn tệp đã tải lên vào đơn (như `files.attach` của Node): chỉ tệp do chính người thao tác tải và chưa gắn đâu.
async fn attach_files(tx: &mut sqlx::SqliteConnection, uploader: i64, rid: i64, data: &Value) -> R<()> {
    for fid in data.get("file_ids").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_i64) {
        sqlx::query("UPDATE files SET entity = 'timeoff_request', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL")
            .bind(rid).bind(fid).bind(uploader).execute(&mut *tx).await.map_err(crate::meetings::db_err)?;
    }
    Ok(())
}

async fn save_days(tx: &mut sqlx::SqliteConnection, rid: i64, uid: i64, p: &Plan) -> R<()> {
    exec(&mut *tx, "DELETE FROM to_request_days WHERE request_id = ?", &tb![rid]).await?;
    for d in &p.days {
        exec(&mut *tx, "INSERT INTO to_request_days (request_id, user_id, date, part, portion, from_time, to_time, hours) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", &tb![rid, uid, &d.date, &d.part, d.portion, d.from_time.clone(), d.to_time.clone(), d.hours]).await?;
    }
    Ok(())
}
/// Thông báo người duyệt + người đang được người duyệt ủy quyền.
pub async fn notify_approver(env: &Env, x: &Value, approver: i64, title: &str, body: &str, actor: Option<i64>, kind: &str) {
    if approver == 0 {
        return;
    }
    let rid = i_of(x, "id").unwrap_or(0);
    notify(&env.db, &[approver], kind, title, body, rid, actor).await;
    let ds: Vec<i64> = env.delegates_of(approver).await.into_iter().filter(|d| Some(*d) != i_of(x, "user_id")).collect();
    if !ds.is_empty() {
        notify(&env.db, &ds, kind, &format!("{title} (thay mặt {}, theo ủy quyền)", env.name_of(Some(approver)).await), body, rid, actor).await;
    }
}
async fn target_user(env: &Env, uid: i64) -> Result<Value, axum::response::Response> {
    let t = e(one(&env.db, "SELECT id, full_name, department_id, status FROM users WHERE id = ? AND deleted_at IS NULL", &tb![uid]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    if s_of(&t, "status") != "active" {
        return Err(into_resp(bad(format!("{} không còn hoạt động", s_of(&t, "full_name")))));
    }
    Ok(t)
}

pub async fn create(svc: Svc, u: AuthUser, h: HeaderMap, b: axum::Json<Value>) -> Out {
    ok(create_value(svc, u, h, b).await?)
}

/// Lõi của `create`, trả JSON để tầng route phát sự kiện.
pub async fn create_value(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Result<Value, axum::response::Response> {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    e(check_req(&b).map_err(|x| x))?;
    let mut target = e(one(&env.db, "SELECT id, full_name, department_id, status FROM users WHERE id = ?", &tb![u.id]).await)?.unwrap_or(json!({"id": u.id, "full_name": u.username, "department_id": u.department_id}));
    if let Some(t) = i_of(&b, "user_id").filter(|t| *t != u.id && *t != 0) {
        need_manage(&env, &u)?; // lớp 1: quyền tạo hộ
        target = target_user(&env, t).await?;
    }
    let relax = i_of(&target, "id") != Some(u.id) && !(b.get("relax_deadline").map_or(false, |v| !truthy(&json!({"v": v}), "v")));
    let c = e(create_request(&env, &u, &target, &b, relax).await)?;
    Ok(json!({"id": c.id, "status": s_of(&c.x, "status"), "days": c.p.total, "hours": c.p.hours, "approver_id": i_of(&c.x, "approver_id"), "approver_name": env.name_of(i_of(&c.x, "approver_id")).await, "warnings": c.p.warnings, "user_id": i_of(&target, "id"), "allocation": c.p.allocation}))
}

pub async fn bulk(svc: Svc, u: AuthUser, h: HeaderMap, b: axum::Json<Value>) -> Out {
    ok(bulk_value(svc, u, h, b).await?)
}

pub async fn bulk_value(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Result<Value, axum::response::Response> {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    e(check_req(&b))?;
    let mut ids: Vec<i64> = b.get("user_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    ids.sort();
    ids.dedup();
    if ids.is_empty() {
        return Err(into_resp(bad("Chưa chọn nhân sự")));
    }
    if ids.len() > 300 {
        return Err(into_resp(bad("Mỗi lần tạo tối đa 300 đơn")));
    }
    let relax_off = b.get("relax_deadline").map_or(false, |v| !truthy(&json!({"v": v}), "v"));
    let mut results = vec![];
    for uid in &ids {
        let mut name = env.name_of(Some(*uid)).await;
        let r: R<Created> = async {
            let target = target_user(&env, *uid).await.map_err(|_| bad("Không tìm thấy nhân sự hoặc không còn hoạt động"))?;
            name = s_of(&target, "full_name");
            let mut input = b.clone();
            set(&mut input, "file_ids", json!([]));
            if i_of(&b, "handover_user_id") == Some(*uid) {
                set(&mut input, "handover_user_id", Value::Null);
            }
            create_request(&env, &u, &target, &input, *uid != u.id && !relax_off).await
        }
        .await;
        match r {
            Ok(c) => results.push(json!({"user_id": uid, "name": name, "ok": true, "id": c.id, "status": s_of(&c.x, "status"), "days": c.p.total, "approver_name": env.name_of(i_of(&c.x, "approver_id")).await, "warnings": c.p.warnings})),
            Err((st, m)) => results.push(json!({"user_id": uid, "name": name, "ok": false, "error": if st.as_u16() < 500 { m } else { "Lỗi hệ thống".to_string() }})),
        }
    }
    let created = results.iter().filter(|x| truthy(x, "ok")).count();
    audit(&env.db, u.id, "timeoff.bulk_create", "timeoff_request", None, &format!("Tạo hộ đơn hàng loạt: {created}/{} người", results.len())).await;
    Ok(json!({"total": results.len(), "created": created, "failed": results.len() - created, "results": results}))
}

// ── Danh sách / đếm / chi tiết ────────────────────────────────────────────────────────────────
async fn list_query(env: &Env, u: &User, qs: &HashMap<String, String>) -> Result<(String, Vec<B>), axum::response::Response> {
    let mut where_ = vec!["r.deleted_at IS NULL".to_string()];
    let mut params: Vec<B> = vec![];
    let scope = qs.get("scope").map(String::as_str).unwrap_or("");
    if scope == "all" {
        if !env.can_view_all(u) {
            return Err(into_resp(forbidden("Bạn không có quyền xem toàn bộ đơn của cơ quan")));
        }
    } else {
        let (w, p) = env.visible_where(u, "r").await; // lớp 2: chỉ đơn được xem
        where_.push(w);
        params.extend(p);
    }
    match scope {
        "mine" => { where_.push("r.user_id = ?".into()); params.push(B::I(u.id)); }
        "approve" => {
            let ps = env.principals_of(u.id).await;
            let mut w = "(r.approver_id = ? OR r.decided_by = ?".to_string();
            params.push(B::I(u.id));
            params.push(B::I(u.id));
            if !ps.is_empty() {
                w += &format!(" OR (r.status = 'pending' AND r.user_id <> ? AND r.approver_id IN ({}))", qmarks(ps.len()));
                params.push(B::I(u.id));
                params.extend(ps.iter().map(|p| B::I(*p)));
            }
            where_.push(w + ")");
        }
        "dept" => {
            if u.managed_dept_ids.is_empty() {
                where_.push("0".into());
            } else {
                where_.push(format!("r.department_id IN ({})", qmarks(u.managed_dept_ids.len())));
                params.extend(u.managed_dept_ids.iter().map(|d| B::I(*d)));
            }
        }
        _ => {}
    }
    let g = |k: &str| qs.get(k).filter(|v| !v.is_empty()).cloned();
    if let Some(v) = g("status") { where_.push("r.status = ?".into()); params.push(v.into()); }
    if let Some(v) = g("type_id").and_then(|v| v.parse::<i64>().ok()) { where_.push("r.type_id = ?".into()); params.push(v.into()); }
    if let Some(v) = g("kind") { where_.push("r.kind = ?".into()); params.push(v.into()); }
    if let Some(v) = g("unit").filter(|v| v == "hour" || v == "day") { where_.push("r.unit = ?".into()); params.push(v.into()); }
    if let Some(v) = g("user_id").and_then(|v| v.parse::<i64>().ok()) { where_.push("r.user_id = ?".into()); params.push(v.into()); }
    if let Some(v) = g("department_id").and_then(|v| v.parse::<i64>().ok()) { where_.push("r.department_id = ?".into()); params.push(v.into()); }
    if let Some(v) = g("from") { where_.push("r.to_date >= ?".into()); params.push(v.into()); }
    if let Some(v) = g("to") { where_.push("r.from_date <= ?".into()); params.push(v.into()); }
    if let Some(v) = g("year") { where_.push("(substr(r.from_date,1,4) = ? OR substr(r.to_date,1,4) = ?)".into()); params.push(v.clone().into()); params.push(v.into()); }
    if let Some(v) = g("q") {
        where_.push("(u.full_name LIKE ? OR r.reason LIKE ? OR r.location LIKE ?)".into());
        for _ in 0..3 { params.push(format!("%{v}%").into()); }
    }
    Ok((where_.join(" AND "), params))
}

pub async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let (w, params) = list_query(&env, &u, &qs).await?;
    let limit = qs.get("limit").and_then(|l| l.parse::<i64>().ok()).filter(|l| *l > 0).unwrap_or(1000).min(3000);
    let mut rs = e(rows(&env.db, &format!("{LIST_SQL}{w} ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.from_date DESC, r.id DESC LIMIT {limit}"), &params).await)?;
    let ps = env.principals_of(u.id).await;
    for x in rs.iter_mut() {
        let ob = s_of(x, "status") == "pending" && i_of(x, "approver_id") != Some(u.id) && i_of(x, "user_id") != Some(u.id) && i_of(x, "approver_id").map_or(false, |a| ps.contains(&a));
        let a = i_of(x, "approver_id");
        set(x, "on_behalf_of", if ob { json!(a) } else { Value::Null });
    }
    if matches!(qs.get("format").map(String::as_str), Some("csv") | Some("xlsx")) {
        let header = ["Số đơn", "Họ và tên", "Phòng", "Loại", "Từ ngày", "Đến ngày", "Số giờ", "Số ngày", "Tính ngày làm việc thực tế", "Nghỉ đột xuất", "Nộp muộn", "Lý do / nội dung", "Địa điểm", "Người nhận bàn giao", "Người duyệt", "Trạng thái", "Ngày duyệt", "Ý kiến người duyệt", "Ngày nộp"];
        let hr = |x: &Value, d: &str, p: &str, t: &str| if s_of(x, "unit") == "hour" { format!("{} {}", fmt_d(&s_of(x, d)), s_of(x, t)) } else { format!("{} {}", fmt_d(&s_of(x, d)), lbl(&PARTS, &s_of(x, p))) };
        let data = rs.iter().map(|x| vec![
            i_of(x, "id").unwrap_or(0).to_string(), s_of(x, "user_name"), s_of(x, "department_name"), s_of(x, "type_name"), hr(x, "from_date", "from_part", "from_time"), hr(x, "to_date", "to_part", "to_time"),
            if s_of(x, "unit") == "hour" { fmt_n(f_of(x, "hours")) } else { String::new() }, fmt_n(f_of(x, "days")), if i_of(x, "counts_as_working") == Some(1) { "Có" } else { "Không" }.into(),
            if i_of(x, "is_urgent") == Some(1) { "Có".into() } else { String::new() }, if i_of(x, "is_late") == Some(1) { "Có".into() } else { String::new() }, s_of(x, "reason"), s_of(x, "location"),
            s_of(x, "handover_name"), s_of(x, "approver_name"), lbl(&STATUS, &s_of(x, "status")), s_of(x, "decided_at"), s_of(x, "decision_note"), s_of(x, "created_at"),
        ]).collect();
        return Ok(csv_response("danh-sach-don-nghi-phep-cong-tac.csv", &header, data));
    }
    ok(Value::Array(rs))
}

pub async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let env = Env::load(&svc.0).await;
    let ps = env.principals_of(u.id).await;
    let mine = e(scalar_i(&env.db, "SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND user_id = ? AND status = 'pending'", &tb![u.id]).await)?;
    let mut sql = "SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND (approver_id = ?".to_string();
    let mut b = tb![u.id];
    if !ps.is_empty() {
        sql += &format!(" OR (user_id <> ? AND approver_id IN ({}))", qmarks(ps.len()));
        b.push(B::I(u.id));
        b.extend(ps.iter().map(|p| B::I(*p)));
    }
    let approve = e(scalar_i(&env.db, &(sql + ")"), &b).await)?;
    let dept = if u.managed_dept_ids.is_empty() { 0 } else {
        e(scalar_i(&env.db, &format!("SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND department_id IN ({})", qmarks(u.managed_dept_ids.len())), &u.managed_dept_ids.iter().map(|d| B::I(*d)).collect::<Vec<_>>()).await)?
    };
    let all = if env.can_view_all(&u) { json!(e(scalar_i(&env.db, "SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending'", &[]).await)?) } else { Value::Null };
    ok(json!({"mine": mine, "approve": approve, "dept": dept, "all": all}))
}

pub async fn detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let env = Env::load(&svc.0).await;
    let x0 = load_req(&env, &u, id).await?;
    let mut x = e(one(&env.db, &format!("{LIST_SQL}r.id = ?"), &tb![id]).await)?.unwrap_or(x0.clone());
    let day_list = e(rows(&env.db, "SELECT date, part, portion, from_time, to_time, hours FROM to_request_days WHERE request_id = ? ORDER BY date", &tb![id]).await)?;
    let history = e(rows(&env.db, "SELECT h.*, CASE WHEN h.on_behalf_of IS NOT NULL AND u.full_name IS NOT NULL THEN u.full_name || ' (thay mặt ' || COALESCE(ob.full_name, '') || ')' ELSE u.full_name END AS user_name FROM to_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN users ob ON ob.id = h.on_behalf_of WHERE h.request_id = ? ORDER BY h.id DESC", &tb![id]).await)?;
    let td = env.today.clone();
    let owner = i_of(&x, "user_id") == Some(u.id) || i_of(&x, "created_by") == Some(u.id);
    let mode = env.decide_mode(&u, &x).await;
    let dates: Vec<String> = day_list.iter().map(|d| s_of(d, "date")).collect();
    let locked = env.locked_months(&dates).await;
    let period_blocked = !locked.is_empty() && !env.can_override_period(&u);
    let (st, from_date) = (s_of(&x, "status"), s_of(&x, "from_date"));
    let manage = env.can_manage(&u);
    set(&mut x, "day_list", json!(day_list));
    set(&mut x, "history", json!(history));
    // Phần khai thêm đi theo đúng luật xem của chi tiết đơn (lịch tổng quan không gọi tuyến này).
    set(&mut x, "fields", json!(super::bal::field_values_of(&env.db, id).await));
    // Chuỗi bước duyệt đã đi qua (dòng 544): trống nếu loại nghỉ duyệt một cấp như cũ.
    set(&mut x, "steps", json!(super::bal::request_steps(&env.db, id).await));
    let xs = x.clone(); // bản đọc (tránh mượn đồng thời khi ghi vào x)
    set(&mut x, "type", e(env.get_type(i_of(&xs, "type_id").unwrap_or(0)).await)?.unwrap_or(Value::Null));
    set(&mut x, "period", if locked.is_empty() { Value::Null } else { json!({"months": locked.iter().map(|l| l.0.clone()).collect::<Vec<_>>(), "status": locked.iter().map(|l| l.1.clone()).collect::<Vec<_>>(), "override": env.can_override_period(&u)}) });
    let decide = env.can_decide(&u, &x).await && !period_blocked;
    let delegate_for = env.is_delegate_for(&u, &x).await;
    set(&mut x, "perm", json!({
        "decide": decide, "decide_mode": mode,
        "on_behalf_name": if mode == Some("delegate") { json!(env.name_of(i_of(&xs, "approver_id")).await) } else { Value::Null },
        "edit": owner && st == "pending" && !period_blocked,
        "cancel": ((owner && (st == "pending" || (st == "approved" && from_date > td))) || (manage && (st == "pending" || st == "approved"))) && !period_blocked,
        "attach": owner || i_of(&xs, "approver_id") == Some(u.id) || manage || delegate_for, "manage": manage,
    }));
    set(&mut x, "created_on_behalf", json!(i_of(&xs, "created_by").is_some() && i_of(&xs, "created_by") != i_of(&xs, "user_id")));
    let allocs = env.allocations_of(id).await;
    set(&mut x, "allocation_text", json!(Env::allocation_text(&allocs)));
    if s_of(&x, "fund_mode") == "pool" {
        let y: i64 = from_date[..4].parse().unwrap_or(0);
        let mut bal = env.balance(i_of(&x, "user_id").unwrap_or(0), y, 0, true).await;
        let a = bal.get("allocation").and_then(|a| a.get(id.to_string())).cloned().unwrap_or(Value::Null);
        if let Value::Object(m) = &mut bal {
            m.remove("allocation");
        }
        set(&mut x, "balance", bal);
        set(&mut x, "allocation", a);
    }
    if s_of(&x, "fund_mode") == "comp" || allocs.iter().any(|a| s_of(a, "fund") == "comp") {
        set(&mut x, "comp", env.comp_balance(i_of(&xs, "user_id").unwrap_or(0), 0).await);
    }
    set(&mut x, "allocations", json!(allocs));
    ok(x)
}

// ── Sửa đơn (người nộp, khi chưa duyệt) ───────────────────────────────────────────────────────
pub async fn update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, axum::Json(mut b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    let x = load_req(&env, &u, id).await?;
    if i_of(&x, "user_id") != Some(u.id) && i_of(&x, "created_by") != Some(u.id) {
        return Err(into_resp(forbidden("Chỉ người nộp đơn được sửa")));
    }
    if s_of(&x, "status") != "pending" {
        return Err(into_resp(bad("Chỉ sửa được đơn đang chờ duyệt")));
    }
    if i_of(&b, "type_id").is_none() {
        set(&mut b, "type_id", json!(i_of(&x, "type_id")));
    }
    e(check_req(&b))?;
    let uid = i_of(&x, "user_id").unwrap_or(0);
    let has_files = e(scalar_i(&env.db, "SELECT COUNT(*) FROM files WHERE entity = 'timeoff_request' AND entity_id = ? AND deleted_at IS NULL", &tb![id]).await).unwrap_or(0) > 0;
    e(env.assert_period(Some(&u), &req_dates(&env, id).await, "sửa").await)?;
    let p = e(env.plan(uid, &b, &PlanOpts { exclude_id: id, has_files, relax: uid != u.id && env.can_manage(&u) }).await)?;
    let dates: Vec<String> = p.days.iter().map(|d| d.date.clone()).collect();
    e(env.assert_period(Some(&u), &dates, "sửa").await)?;
    if p.approver.self_approve {
        return Err(into_resp(bad("Đơn của Giám đốc được ghi nhận ngay, không sửa được; hãy hủy và đăng ký lại")));
    }
    let tr = &p.type_row;
    let an = env.name_of(Some(p.approver.id)).await;
    let mut tx = e(env.db.begin().await.map_err(crate::meetings::db_err))?;
    let upd = update_by_id(
        &mut *tx, "to_requests", id,
        vec![
            ("type_id", i_of(tr, "id").into()), ("type_code", s_of(tr, "code").into()), ("type_name", s_of(tr, "name").into()), ("kind", s_of(tr, "kind").into()), ("paid", i_of(tr, "paid").unwrap_or(1).into()),
            ("deduct_annual", (if p.fund_mode == "pool" { 1i64 } else { 0 }).into()), ("counts_as_working", i_of(tr, "counts_as_working").unwrap_or(0).into()), ("fund_mode", p.fund_mode.clone().into()),
            ("unit", p.unit.into()), ("from_time", p.from_time.clone().into()), ("to_time", p.to_time.clone().into()), ("hours", p.hours.into()), ("is_late", (if p.is_late { 1i64 } else { 0 }).into()),
            ("from_date", p.from.clone().into()), ("from_part", p.from_part.clone().into()), ("to_date", p.to.clone().into()), ("to_part", p.to_part.clone().into()), ("days", p.total.into()),
            ("return_date", p.return_date.clone().into()), ("is_urgent", (if p.urgent { 1i64 } else { 0 }).into()), ("urgent_deadline", p.deadline.clone().into()),
            ("reason", s_of(&b, "reason").trim().to_string().into()), ("location", opt_s(&b, "location").into()), ("handover_user_id", i_of(&b, "handover_user_id").filter(|h| *h != 0).into()),
            ("handover_note", opt_s(&b, "handover_note").into()), ("approver_id", p.approver.id.into()), ("approver_level", p.approver.level.into()), ("approver_basis", p.approver.basis.clone().into()),
            ("updated_at", now_str().into()),
        ],
    )
    .await;
    if let Err(er) = upd { return Err(into_resp(er)); }
    e(save_days(&mut tx, id, uid, &p).await)?;
    e(attach_files(&mut tx, u.id, id, &b).await)?;
    e(Env::save_allocations(&mut tx, id, uid, &p.allocation).await)?;
    e(hist(&mut *tx, id, u.id, "update", &format!("sửa đơn: {} ngày; người duyệt: {an}{}", fmt_n(p.total), if p.allocation.is_empty() { String::new() } else { format!("; trừ {}", Env::allocation_text(&p.allocation)) }), None).await)?;
    e(tx.commit().await.map_err(crate::meetings::db_err))?;
    let y = e(env.get_req(id).await)?.unwrap_or(Value::Null);
    let uname = u_name(&env, u.id).await;
    notify_approver(&env, &y, i_of(&y, "approver_id").unwrap_or(0), &format!("{uname} cập nhật đơn {}", s_of(&y, "type_name").to_lowercase()), &describe(&y), Some(u.id), "timeoff.update").await;
    if i_of(&x, "approver_id") != i_of(&y, "approver_id") {
        notify(&env.db, &i_of(&x, "approver_id").into_iter().collect::<Vec<_>>(), "timeoff.update", &format!("Đơn của {} đã chuyển người duyệt khác", env.name_of(i_of(&y, "user_id")).await), &describe(&y), id, Some(u.id)).await;
    }
    audit(&env.db, u.id, "timeoff.update", "timeoff_request", Some(id), &format!("Sửa đơn: {}", describe(&y))).await;
    ok(json!({"ok": true, "approver_id": i_of(&y, "approver_id"), "days": f_of(&y, "days"), "warnings": p.warnings}))
}
async fn u_name(env: &Env, id: i64) -> String {
    env.name_of(Some(id)).await
}

// ── Duyệt / không duyệt / hủy ─────────────────────────────────────────────────────────────────
pub async fn approve(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    let b = body.map(|x| x.0).unwrap_or(json!({}));
    let x = load_req(&env, &u, id).await?;
    if s_of(&x, "status") != "pending" {
        return Err(into_resp(bad("Đơn không ở trạng thái chờ duyệt")));
    }
    if !env.can_decide(&u, &x).await {
        return Err(into_resp(forbidden("Bạn không phải người có thẩm quyền duyệt đơn này")));
    }
    let mode = env.decide_mode(&u, &x).await;
    let on_behalf = if mode == Some("delegate") { i_of(&x, "approver_id") } else { None };
    let note = opt_s(&b, "note");
    if note.as_ref().map_or(false, |n| n.chars().count() > 2000) {
        return Err(into_resp(bad("Ghi chú tối đa 2000 ký tự")));
    }
    // ── Duyệt nhiều bước (dòng 544) ──────────────────────────────────────────────────────
    // Loại nghỉ có cấu hình chuỗi bước: duyệt xong một bước thì đơn CHƯA được duyệt hẳn mà
    // chuyển sang người ở bước kế. Chỉ bước cuối mới trừ quỹ phép và đổi trạng thái.
    if let Some(cur) = i_of(&x, "step_seq") {
        let tid_loai = i_of(&x, "type_id").unwrap_or(0);
        let nguoi_nghi = i_of(&x, "user_id").unwrap_or(0);
        let so_ngay = f_of(&x, "days");
        if let Some((seq, lv, ke, ghi)) = e(env.next_step(nguoi_nghi, tid_loai, so_ngay, Some(cur)).await)? {
            let tong = e(env.steps_of(tid_loai, so_ngay).await)?.len();
            let uname = u_name(&env, u.id).await;
            let ten_ke = env.name_of(Some(ke)).await;
            let mut tx = e(env.db.begin().await.map_err(crate::meetings::db_err))?;
            e(sqlx::query("UPDATE to_request_steps SET decision = 'approve', decided_by = ?, decided_at = ?, note = ? WHERE request_id = ? AND seq = ?")
                .bind(u.id).bind(now_str()).bind(note.clone()).bind(id).bind(cur)
                .execute(&mut *tx).await.map_err(crate::meetings::db_err))?;
            e(insert(&mut *tx, "to_request_steps", vec![
                ("request_id", id.into()), ("seq", seq.into()), ("level", lv.into()), ("approver_id", ke.into()),
            ]).await)?;
            let can_cu = format!(
                "Loại “{}” duyệt {tong} bước; bước {seq}/{tong}: {} ({ten_ke}){}",
                s_of(&x, "type_name"),
                super::plan::LEVEL_NAMES.iter().find(|(k, _)| *k == lv).map(|(_, v)| *v).unwrap_or("Người duyệt"),
                if ghi.is_empty() { String::new() } else { format!(" — {ghi}") }
            );
            e(update_by_id(&mut *tx, "to_requests", id, vec![
                ("step_seq", seq.into()), ("approver_id", ke.into()), ("approver_level", lv.into()),
                ("approver_basis", can_cu.clone().into()), ("updated_at", now_str().into()),
            ]).await)?;
            e(hist(&mut *tx, id, u.id, "approve_step",
                &format!("duyệt bước {cur}, chuyển sang bước {seq}/{tong}: {ten_ke}{}", note.as_ref().map(|n| format!(". {n}")).unwrap_or_default()),
                None).await)?;
            e(tx.commit().await.map_err(crate::meetings::db_err))?;
            let desc = describe(&x);
            notify(&env.db, &[ke], "timeoff.pending", &format!("Đơn {} của {} chờ bạn duyệt (bước {seq}/{tong})", s_of(&x, "type_name").to_lowercase(), env.name_of(Some(nguoi_nghi)).await), &desc, id, Some(u.id)).await;
            notify(&env.db, &[nguoi_nghi], "timeoff.step", &format!("{uname} đã duyệt bước {cur}/{tong}, đơn chuyển sang {ten_ke}"), &desc, id, Some(u.id)).await;
            audit(&env.db, u.id, "timeoff.approve_step", "timeoff_request", Some(id), &format!("Duyệt bước {cur}/{tong}, chuyển sang {ten_ke}")).await;
            return ok(json!({"ok": true, "step": seq, "steps": tong, "next_approver": ke, "approved": false}));
        }
    }
    let day_rows = e(rows(&env.db, "SELECT date, part, portion, from_time, to_time, hours FROM to_request_days WHERE request_id = ? ORDER BY date", &tb![id]).await)?;
    let days: Vec<super::fund::DayPlan> = day_rows.iter().map(|d| super::fund::DayPlan { date: s_of(d, "date"), part: s_of(d, "part"), portion: f_of(d, "portion"), from_time: opt_s(d, "from_time"), to_time: opt_s(d, "to_time"), hours: f_opt(d, "hours") }).collect();
    let dates: Vec<String> = days.iter().map(|d| d.date.clone()).collect();
    let period_warn = e(env.assert_period(Some(&u), &dates, "duyệt").await)?;
    let fm = s_of(&x, "fund_mode");
    let alloc = if !fm.is_empty() && fm != "none" {
        let a = env.allocate(i_of(&x, "user_id").unwrap_or(0), &days, id, &fm, false, true).await;
        if !a.ok {
            return Err(into_resp(bad(format!("Không duyệt được: {}", a.message.unwrap_or_default()))));
        }
        Some(a.allocations)
    } else { None };
    let uname = u_name(&env, u.id).await;
    let who = match on_behalf { Some(o) => format!("{uname} (thay mặt {})", env.name_of(Some(o)).await), None => uname.clone() };
    let mut tx = e(env.db.begin().await.map_err(crate::meetings::db_err))?;
    e(update_by_id(&mut *tx, "to_requests", id, vec![("status", "approved".into()), ("decided_by", u.id.into()), ("decided_on_behalf_of", on_behalf.into()), ("decided_at", now_str().into()), ("decision_note", note.clone().into()), ("updated_at", now_str().into())]).await)?;
    if let Some(a) = &alloc {
        e(Env::save_allocations(&mut tx, id, i_of(&x, "user_id").unwrap_or(0), a).await)?;
        e(env.ledger_for_request(&mut tx, &x, a, "deduct", Some(u.id), None).await)?;
    }
    let at = alloc.as_ref().filter(|a| !a.is_empty()).map(|a| format!("; trừ {}", Env::allocation_text(a))).unwrap_or_default();
    if let Some(cur) = i_of(&x, "step_seq") {
        e(sqlx::query("UPDATE to_request_steps SET decision = 'approve', decided_by = ?, decided_at = ?, note = ? WHERE request_id = ? AND seq = ?")
            .bind(u.id).bind(now_str()).bind(note.clone()).bind(id).bind(cur)
            .execute(&mut *tx).await.map_err(crate::meetings::db_err))?;
    }
    e(hist(&mut *tx, id, u.id, "approve", &format!("duyệt đơn{}{at}{}", if mode == Some("director") { " (Giám đốc duyệt thay)" } else { "" }, note.as_ref().map(|n| format!(": {n}")).unwrap_or_default()), on_behalf).await)?;
    e(tx.commit().await.map_err(crate::meetings::db_err))?;
    let y = e(env.get_req(id).await)?.unwrap_or(Value::Null);
    let (desc, uid, tl) = (describe(&y), i_of(&y, "user_id").unwrap_or(0), s_of(&y, "type_name").to_lowercase());
    let uown = env.name_of(Some(uid)).await;
    let nb = format!("{desc}{}", note.as_ref().map(|n| format!(". {n}")).unwrap_or_default());
    notify(&env.db, &[uid], "timeoff.approved", &format!("{who} đã duyệt đơn {tl} của bạn"), &nb, id, Some(u.id)).await;
    if let Some(ho) = i_of(&y, "handover_user_id") {
        notify(&env.db, &[ho], "timeoff.handover", &format!("Bạn nhận bàn giao công việc của {uown}"), &desc, id, Some(u.id)).await;
    }
    notify(&env.db, &env.hr_ids().await.into_iter().filter(|i| *i != uid).collect::<Vec<_>>(), "timeoff.approved", &format!("Đã duyệt: {uown} – {}", s_of(&y, "type_name")), &desc, id, Some(u.id)).await;
    let ap = i_of(&y, "approver_id").unwrap_or(0);
    if mode == Some("director") {
        notify(&env.db, &[ap], "timeoff.approved", &format!("Giám đốc đã duyệt thay đơn của {uown}"), &desc, id, Some(u.id)).await;
    }
    if mode == Some("delegate") {
        notify(&env.db, &[ap], "timeoff.approved", &format!("{uname} (được bạn ủy quyền) đã duyệt đơn của {uown}"), &desc, id, Some(u.id)).await;
    }
    audit(&env.db, u.id, "timeoff.approve", "timeoff_request", Some(id), &format!("Duyệt đơn: {uown} – {desc}{}", match on_behalf { Some(o) => format!(", thay mặt {}", env.name_of(Some(o)).await), None => String::new() })).await;
    ok(json!({"ok": true, "warning": period_warn, "allocation": alloc.unwrap_or_default()}))
}

pub async fn reject(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    let b = body.map(|x| x.0).unwrap_or(json!({}));
    let x = load_req(&env, &u, id).await?;
    if s_of(&x, "status") != "pending" {
        return Err(into_resp(bad("Đơn không ở trạng thái chờ duyệt")));
    }
    if !env.can_decide(&u, &x).await {
        return Err(into_resp(forbidden("Bạn không phải người có thẩm quyền duyệt đơn này")));
    }
    let mode = env.decide_mode(&u, &x).await;
    let on_behalf = if mode == Some("delegate") { i_of(&x, "approver_id") } else { None };
    let Some(reason) = opt_s(&b, "reason") else { return Err(into_resp(bad("Lý do không duyệt là bắt buộc"))) };
    if reason.chars().count() > 2000 {
        return Err(into_resp(bad("Lý do tối đa 2000 ký tự")));
    }
    e(env.assert_period(Some(&u), &req_dates(&env, id).await, "không duyệt").await)?;
    let uname = u_name(&env, u.id).await;
    let who = match on_behalf { Some(o) => format!("{uname} (thay mặt {})", env.name_of(Some(o)).await), None => uname.clone() };
    let mut tx = e(env.db.begin().await.map_err(crate::meetings::db_err))?;
    e(update_by_id(&mut *tx, "to_requests", id, vec![("status", "rejected".into()), ("decided_by", u.id.into()), ("decided_on_behalf_of", on_behalf.into()), ("decided_at", now_str().into()), ("decision_note", reason.clone().into()), ("updated_at", now_str().into())]).await)?;
    // Nhiều bước (dòng 544): từ chối ở bất kỳ bước nào là đơn hỏng luôn, không đi tiếp.
    if let Some(cur) = i_of(&x, "step_seq") {
        e(sqlx::query("UPDATE to_request_steps SET decision = 'reject', decided_by = ?, decided_at = ?, note = ? WHERE request_id = ? AND seq = ?")
            .bind(u.id).bind(now_str()).bind(reason.clone()).bind(id).bind(cur)
            .execute(&mut *tx).await.map_err(crate::meetings::db_err))?;
    }
    e(hist(&mut *tx, id, u.id, "reject", &format!("không duyệt: {reason}"), on_behalf).await)?;
    e(tx.commit().await.map_err(crate::meetings::db_err))?;
    let (desc, uid, tl) = (describe(&x), i_of(&x, "user_id").unwrap_or(0), s_of(&x, "type_name").to_lowercase());
    let uown = env.name_of(Some(uid)).await;
    notify(&env.db, &[uid], "timeoff.rejected", &format!("{who} không duyệt đơn {tl} của bạn"), &reason, id, Some(u.id)).await;
    let ap = i_of(&x, "approver_id").unwrap_or(0);
    if mode == Some("director") {
        notify(&env.db, &[ap], "timeoff.rejected", &format!("Giám đốc đã cho ý kiến không duyệt đơn của {uown}"), &reason, id, Some(u.id)).await;
    }
    if mode == Some("delegate") {
        notify(&env.db, &[ap], "timeoff.rejected", &format!("{uname} (được bạn ủy quyền) đã không duyệt đơn của {uown}"), &reason, id, Some(u.id)).await;
    }
    if let Some(ho) = i_of(&x, "handover_user_id") {
        notify(&env.db, &[ho], "timeoff.rejected", &format!("Đơn của {uown} không được duyệt, không cần nhận bàn giao"), &desc, id, Some(u.id)).await;
    }
    audit(&env.db, u.id, "timeoff.reject", "timeoff_request", Some(id), &format!("Không duyệt đơn: {uown} – {desc}")).await;
    ok(json!({"ok": true}))
}

pub async fn cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    let b = body.map(|x| x.0).unwrap_or(json!({}));
    let x = load_req(&env, &u, id).await?;
    let owner = i_of(&x, "user_id") == Some(u.id) || i_of(&x, "created_by") == Some(u.id);
    let manage = env.can_manage(&u);
    let st = s_of(&x, "status");
    if st != "pending" && st != "approved" {
        return Err(into_resp(bad("Đơn đã kết thúc, không hủy được")));
    }
    if !manage {
        if !owner {
            return Err(into_resp(forbidden("Chỉ người nộp đơn được hủy")));
        }
        if st == "approved" && s_of(&x, "from_date") <= env.today {
            let phong = platform_core::cau_hinh::phong_hc(&svc.0).await;
            return Err(into_resp(bad(&format!("Đơn đã duyệt và đã tới ngày nghỉ, không tự hủy được. Liên hệ {phong} nếu có sai sót."))));
        }
    }
    let reason = opt_s(&b, "reason");
    if reason.is_none() && !owner {
        return Err(into_resp(bad("Lý do hủy là bắt buộc")));
    }
    if reason.as_ref().map_or(false, |r| r.chars().count() > 2000) {
        return Err(into_resp(bad("Lý do tối đa 2000 ký tự")));
    }
    e(env.assert_period(Some(&u), &req_dates(&env, id).await, "hủy").await)?;
    let was_approved = st == "approved";
    let allocs = env.allocations_of(id).await;
    let refund = if was_approved { rd(allocs.iter().map(|a| f_of(a, "days")).sum()) } else { 0.0 };
    let refund_text = if was_approved && !allocs.is_empty() { Env::allocation_text(&allocs) } else { String::new() };
    let mut tx = e(env.db.begin().await.map_err(crate::meetings::db_err))?;
    e(update_by_id(&mut *tx, "to_requests", id, vec![("status", "cancelled".into()), ("cancelled_by", u.id.into()), ("cancelled_at", now_str().into()), ("cancel_reason", reason.clone().into()), ("updated_at", now_str().into())]).await)?;
    if was_approved && !allocs.is_empty() {
        e(env.ledger_for_request(&mut tx, &x, &allocs, "refund", Some(u.id), Some(format!("Hủy đơn #{id}: {}{}", s_of(&x, "type_name"), reason.as_ref().map(|r| format!(", {r}")).unwrap_or_default()))).await)?;
    }
    e(hist(&mut *tx, id, u.id, "cancel", &format!("hủy đơn{}{}{}", if was_approved { " đã duyệt" } else { "" }, if refund_text.is_empty() { String::new() } else { format!("; hoàn {refund_text}") }, reason.as_ref().map(|r| format!(": {r}")).unwrap_or_default()), None).await)?;
    e(tx.commit().await.map_err(crate::meetings::db_err))?;
    let desc = describe(&x);
    let uname = u_name(&env, u.id).await;
    let who = if owner { uname } else { format!("{uname} ({})", platform_core::cau_hinh::phong_hc(&env.db).await) };
    let mut to: Vec<i64> = vec![i_of(&x, "approver_id").unwrap_or(0), i_of(&x, "user_id").unwrap_or(0)];
    if was_approved {
        to.extend(i_of(&x, "handover_user_id"));
        to.extend(env.hr_ids().await);
    }
    notify(&env.db, &to, "timeoff.cancelled", &format!("{who} đã hủy đơn {} của {}", s_of(&x, "type_name").to_lowercase(), env.name_of(i_of(&x, "user_id")).await), &format!("{desc}{}", reason.as_ref().map(|r| format!(". {r}")).unwrap_or_default()), id, Some(u.id)).await;
    audit(&env.db, u.id, "timeoff.cancel", "timeoff_request", Some(id), &format!("Hủy đơn: {} – {desc}{}", env.name_of(i_of(&x, "user_id")).await, if refund_text.is_empty() { String::new() } else { format!(" (hoàn {refund_text})") })).await;
    ok(json!({"ok": true, "refunded": refund, "refund_text": refund_text}))
}

pub(super) fn _unused() { let _ = PERM_MANAGE; let _ = q::<()>; }
