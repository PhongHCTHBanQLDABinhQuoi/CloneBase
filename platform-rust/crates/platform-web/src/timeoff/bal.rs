//! Loại nghỉ, cấu hình, lịch vắng mặt, quỹ phép năm, báo cáo, nhật ký biến động, nghỉ bù, lịch tổng quan.
use super::fund::{Env, LedgerEntry, PERM_MANAGE};
use super::req::need_manage;
use super::util::*;
use super::Svc;
use crate::auth::AuthUser;
use crate::meetings::{bad, csv_response, forbidden, guard_csrf, into_resp, not_found, now_str, ok, Out};
use crate::tb;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::Extension;
use serde_json::{json, Value};
use std::collections::HashMap;

type Q = Query<HashMap<String, String>>;
type Resp = axum::response::Response;
fn e<T>(r: R<T>) -> Result<T, Resp> {
    r.map_err(into_resp)
}
fn year_of(qs: &HashMap<String, String>, k: &str, today: &str) -> i64 {
    qs.get(k).and_then(|v| v.parse::<i64>().ok()).filter(|y| *y > 2000 && *y < 2200).unwrap_or_else(|| today[..4].parse().unwrap_or(2026))
}
fn is_csv(qs: &HashMap<String, String>) -> bool {
    matches!(qs.get("format").map(String::as_str), Some("csv") | Some("xlsx"))
}
fn forbid(m: &str) -> Resp {
    into_resp(forbidden(m))
}

// ── Loại nghỉ / vắng ──────────────────────────────────────────────────────────────────────────
const COLORS: [&str; 7] = ["blue", "green", "orange", "red", "gray", "violet", "cyan"];

pub async fn types_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(qs): Q) -> Out {
    let all = qs.get("all").map(String::as_str) == Some("1");
    ok(Value::Array(e(rows(&svc.0, &format!("SELECT t.*, u.full_name AS approver_user_name FROM to_types t LEFT JOIN users u ON u.id = t.approver_user_id WHERE t.deleted_at IS NULL {} ORDER BY t.sort_order, t.id", if all { "" } else { "AND t.active = 1" }), &[]).await)?))
}

/// Kiểm + chuẩn hóa dữ liệu loại nghỉ → danh sách cột cần ghi. `partial`: chỉ cột có trong body.
fn type_cols(b: &Value, partial: bool, cur: Option<&Value>) -> Result<Vec<(&'static str, B)>, crate::meetings::ApiErr> {
    let mut c: Vec<(&'static str, B)> = vec![];
    let has = |k: &str| b.get(k).is_some();
    if has("code") || !partial {
        let code = opt_s(b, "code").ok_or_else(|| bad("Mã loại là bắt buộc"))?;
        if code.chars().count() > 20 || !code.chars().all(|ch| ch.is_ascii_alphanumeric() || "_.-".contains(ch)) {
            return Err(bad("Mã loại chỉ gồm chữ, số, _ . - và tối đa 20 ký tự"));
        }
        c.push(("code", code.to_uppercase().into()));
    }
    if has("name") || !partial {
        let n = opt_s(b, "name").ok_or_else(|| bad("Tên loại là bắt buộc"))?;
        if n.chars().count() > 200 {
            return Err(bad("Tên loại tối đa 200 ký tự"));
        }
        c.push(("name", n.into()));
    }
    for k in ["description", "note"] {
        if has(k) {
            let v = opt_s(b, k);
            if v.as_ref().map_or(false, |s| s.chars().count() > 3000) {
                return Err(bad("Mô tả/ghi chú tối đa 3000 ký tự"));
            }
            c.push((if k == "description" { "description" } else { "note" }, v.into()));
        }
    }
    if has("kind") {
        let k = s_of(b, "kind");
        if !KINDS.iter().any(|(x, _)| *x == k) { return Err(bad("Nhóm không hợp lệ")); }
        c.push(("kind", k.into()));
    }
    for k in ["paid", "counts_as_working", "require_attachment", "allow_urgent", "active", "allow_hourly"] {
        if has(k) {
            c.push((match k { "paid" => "paid", "counts_as_working" => "counts_as_working", "require_attachment" => "require_attachment", "allow_urgent" => "allow_urgent", "active" => "active", _ => "allow_hourly" }, (if truthy(b, k) { 1i64 } else { 0 }).into()));
        }
    }
    if has("advance_days") {
        let n = i_of(b, "advance_days").ok_or_else(|| bad("Số ngày làm việc phải nộp trước không hợp lệ"))?;
        if !(0..=60).contains(&n) { return Err(bad("Số ngày làm việc phải nộp trước từ 0 đến 60")); }
        c.push(("advance_days", n.into()));
    }
    if has("approver_rule") {
        let r = s_of(b, "approver_rule");
        if !RULES.iter().any(|(x, _)| *x == r) { return Err(bad("Người duyệt không hợp lệ")); }
        c.push(("approver_rule", r.into()));
    }
    if has("approver_user_id") { c.push(("approver_user_id", i_of(b, "approver_user_id").filter(|x| *x != 0).into())); }
    if has("max_days") {
        let m = f_opt(b, "max_days");
        if m.map_or(false, |m| !(0.0..=400.0).contains(&m)) { return Err(bad("Số ngày tối đa mỗi đơn từ 0 đến 400")); }
        c.push(("max_days", m.into()));
    }
    if has("color") {
        let k = s_of(b, "color");
        if !COLORS.contains(&k.as_str()) { return Err(bad("Màu không hợp lệ")); }
        c.push(("color", k.into()));
    }
    if has("sort_order") { c.push(("sort_order", i_of(b, "sort_order").unwrap_or(0).into())); }
    if has("max_per_month") {
        let m = i_of(b, "max_per_month").filter(|m| *m != 0);
        if m.map_or(false, |m| !(1..=100).contains(&m)) { return Err(bad("Số đơn tối đa mỗi tháng từ 1 đến 100")); }
        c.push(("max_per_month", m.into()));
    }
    if has("late_policy") {
        let l = opt_s(b, "late_policy").unwrap_or_else(|| "block".into());
        if l != "block" && l != "warn" { return Err(bad("Xử lý nộp muộn không hợp lệ")); }
        c.push(("late_policy", l.into()));
    }
    // Đồng bộ cờ deduct_annual với cách trừ quỹ (khớp normFund)
    let cur_fm = cur.map(|x| s_of(x, "fund_mode")).unwrap_or_default();
    if has("fund_mode") {
        let f = s_of(b, "fund_mode");
        if !FUND_MODES.iter().any(|(x, _)| *x == f) { return Err(bad("Cách trừ quỹ phép không hợp lệ")); }
        c.push(("deduct_annual", (if f == "pool" { 1i64 } else { 0 }).into()));
        c.push(("fund_mode", f.into()));
    } else if has("deduct_annual") {
        let on = truthy(b, "deduct_annual");
        c.push(("deduct_annual", (if on { 1i64 } else { 0 }).into()));
        c.push(("fund_mode", (if on { "pool".to_string() } else if cur_fm == "comp" { "comp".to_string() } else { "none".to_string() }).into()));
    }
    Ok(c)
}

pub async fn type_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let mut cols = e(type_cols(&b, false, None).map_err(|x| x))?;
    if s_of(&b, "approver_rule") == "user" && i_of(&b, "approver_user_id").unwrap_or(0) == 0 {
        return Err(into_resp(bad("Chọn người duyệt chỉ định")));
    }
    let code = cols.iter().find(|c| c.0 == "code").map(|c| match &c.1 { B::S(s) => s.clone(), _ => String::new() }).unwrap_or_default();
    if e(exists(&svc.0, "SELECT 1 FROM to_types WHERE code = ?", &tb![&code]).await)? {
        return Err(into_resp(bad("Mã loại đã tồn tại")));
    }
    for (k, v) in [("kind", B::from("leave")), ("approver_rule", B::from("duration")), ("advance_days", B::from(0i64)), ("active", B::from(1i64))] {
        if !cols.iter().any(|c| c.0 == k) { cols.push((k, v)); }
    }
    cols.push(("created_by", u.id.into()));
    cols.push(("created_at", now_str().into()));
    cols.push(("updated_at", now_str().into()));
    let id = e(insert(&svc.0, "to_types", cols).await)?;
    audit(&svc.0, u.id, "timeoff_type.create", "timeoff_type", Some(id), &format!("Thêm loại nghỉ {code} – {}", s_of(&b, "name"))).await;
    ok(json!({"id": id}))
}
pub async fn type_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let t = e(one(&svc.0, "SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL", &tb![tid]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy loại nghỉ")))?;
    let mut cols = e(type_cols(&b, true, Some(&t)))?;
    if let Some(code) = cols.iter().find(|c| c.0 == "code").and_then(|c| match &c.1 { B::S(s) => Some(s.clone()), _ => None }) {
        if code != s_of(&t, "code") {
            if e(exists(&svc.0, "SELECT 1 FROM to_requests WHERE type_id = ?", &tb![tid]).await)? { return Err(into_resp(bad("Loại đã có đơn sử dụng, không đổi mã được"))); }
            if e(exists(&svc.0, "SELECT 1 FROM to_types WHERE code = ? AND id <> ?", &tb![&code, tid]).await)? { return Err(into_resp(bad("Mã loại đã tồn tại"))); }
        }
    }
    let rule = opt_s(&b, "approver_rule").unwrap_or_else(|| s_of(&t, "approver_rule"));
    let au = if b.get("approver_user_id").is_some() { i_of(&b, "approver_user_id").unwrap_or(0) } else { i_of(&t, "approver_user_id").unwrap_or(0) };
    if rule == "user" && au == 0 {
        return Err(into_resp(bad("Chọn người duyệt chỉ định")));
    }
    cols.push(("updated_at", now_str().into()));
    e(update_by_id(&svc.0, "to_types", tid, cols).await)?;
    audit(&svc.0, u.id, "timeoff_type.update", "timeoff_type", Some(tid), &format!("Sửa loại nghỉ {} – {}", s_of(&t, "code"), s_of(&t, "name"))).await;
    ok(json!({"ok": true}))
}
pub async fn type_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let t = e(one(&svc.0, "SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL", &tb![tid]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy loại nghỉ")))?;
    let used = e(exists(&svc.0, "SELECT 1 FROM to_requests WHERE type_id = ? AND deleted_at IS NULL", &tb![tid]).await)?;
    let col = if used { "active" } else { "deleted_at" };
    let cols: Vec<(&str, B)> = if used { vec![(col, 0i64.into()), ("updated_at", now_str().into())] } else { vec![(col, now_str().into()), ("updated_at", now_str().into())] };
    e(update_by_id(&svc.0, "to_types", tid, cols).await)?;
    audit(&svc.0, u.id, if used { "timeoff_type.deactivate" } else { "timeoff_type.delete" }, "timeoff_type", Some(tid), &format!("{} loại nghỉ {} – {}", if used { "Ngừng sử dụng" } else { "Xóa" }, s_of(&t, "code"), s_of(&t, "name"))).await;
    ok(json!({"ok": true, "deactivated": used}))
}

// ── Cấu hình ──────────────────────────────────────────────────────────────────────────────────
pub async fn settings_get(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let cfg = Cfg::load(&svc.0).await;
    let mut out = cfg.0.clone();
    out.insert("funds".into(), kv(&FUNDS));
    ok(Value::Object(out))
}
pub async fn settings_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let mut data: serde_json::Map<String, Value> = serde_json::Map::new();
    let num = |k: &str, lo: f64, hi: f64, label: &str| -> Result<Option<f64>, crate::meetings::ApiErr> {
        match f_opt(&b, k) {
            None if b.get(k).map_or(true, Value::is_null) => Ok(None),
            Some(v) if (lo..=hi).contains(&v) => Ok(Some(v)),
            _ => Err(bad(format!("{label} phải từ {lo} đến {hi}"))),
        }
    };
    for (k, lo, hi, label) in [("annual_base", 0.0, 30.0, "Số ngày phép năm cơ bản"), ("seniority_step_years", 0.0, 20.0, "Số năm để tăng 01 ngày phép"), ("urgent_late_days", 0.0, 30.0, "Hạn nộp bổ sung đơn nghỉ đột xuất"),
        ("hours_per_day", 1.0, 24.0, "Số giờ chuẩn mỗi ngày"), ("hour_rounding", 0.0, 60.0, "Bước làm tròn nghỉ theo giờ (phút)"), ("comp_expiry_months", 0.0, 60.0, "Hạn dùng nghỉ bù (tháng)")] {
        if let Some(v) = e(num(k, lo, hi, label))? { data.insert(k.into(), json!(v)); }
    }
    if let Some(v) = e(num("carry_max", 0.0, 60.0, "Trần phép tồn chuyển sang năm sau"))? { data.insert("carry_max".into(), json!(v)); }
    else if b.get("carry_max").map_or(false, Value::is_null) { data.insert("carry_max".into(), Value::Null); }
    if let Some(v) = data.get("hour_rounding").and_then(Value::as_f64) {
        if ![0.0, 5.0, 10.0, 15.0, 20.0, 30.0, 60.0].contains(&v) {
            return Err(into_resp(bad("Bước làm tròn nghỉ theo giờ chọn 15 hoặc 30 phút (hoặc 0, 5, 10, 20, 60)")));
        }
    }
    for k in ["work_start", "work_end", "break_start", "break_end"] {
        if let Some(s) = opt_s(&b, k) {
            if !is_hm(&s) { return Err(into_resp(bad("Giờ phải dạng HH:MM"))); }
            data.insert(k.into(), json!(s));
        }
    }
    if let Some(m) = opt_s(&b, "accrual_mode") {
        if m != "annual" && m != "monthly" { return Err(into_resp(bad("Chính sách cấp phép năm không hợp lệ"))); }
        data.insert("accrual_mode".into(), json!(m));
    }
    // ── Cách tính phép thâm niên ──
    if let Some(m) = opt_s(&b, "seniority_mode") {
        if !["step", "table", "off"].contains(&m.as_str()) {
            return Err(into_resp(bad("Cách tính phép thâm niên không hợp lệ")));
        }
        data.insert("seniority_mode".into(), json!(m));
    }
    if let Some(arr) = b.get("seniority_table").and_then(Value::as_array) {
        if arr.len() > 20 {
            return Err(into_resp(bad("Bảng bậc thâm niên tối đa 20 bậc")));
        }
        let n = |v: &Value| v.as_f64().or_else(|| v.as_str().and_then(|t| t.parse().ok()));
        let mut list: Vec<Value> = vec![];
        for (i, x) in arr.iter().enumerate() {
            let (Some(y), Some(d)) = (n(&x["years"]), n(&x["days"])) else {
                return Err(into_resp(bad(format!("Bậc thâm niên thứ {}: cần số năm và số ngày", i + 1))));
            };
            if !(0.0..=50.0).contains(&y) || y.fract() != 0.0 {
                return Err(into_resp(bad(format!("Bậc thâm niên thứ {}: số năm phải là số nguyên từ 0 đến 50", i + 1))));
            }
            if !(0.0..=30.0).contains(&d) {
                return Err(into_resp(bad(format!("Bậc thâm niên thứ {}: số ngày cộng thêm phải từ 0 đến 30", i + 1))));
            }
            if list.iter().any(|z| z["years"].as_f64() == Some(y)) {
                return Err(into_resp(bad(format!("Bậc thâm niên thứ {}: trùng mốc {} năm", i + 1, y as i64))));
            }
            list.push(json!({"years": y as i64, "days": d}));
        }
        list.sort_by_key(|z| z["years"].as_i64().unwrap_or(0));
        data.insert("seniority_table".into(), json!(list));
    }
    if let Some(v) = e(num("seniority_max", 0.0, 30.0, "Trần ngày phép thâm niên"))? { data.insert("seniority_max".into(), json!(v)); }
    else if b.get("seniority_max").map_or(false, Value::is_null) { data.insert("seniority_max".into(), Value::Null); }
    // Chọn bảng bậc thì phải có bậc, không thì người ta tưởng đã cấu hình xong mà thật ra cộng 0 ngày.
    let che_do = data.get("seniority_mode").and_then(Value::as_str).map(String::from).unwrap_or_else(|| env.cfg.s("seniority_mode"));
    if che_do == "table" {
        let bac = data.get("seniority_table").cloned().unwrap_or_else(|| env.cfg.get("seniority_table"));
        if bac.as_array().map_or(true, |a| a.is_empty()) {
            return Err(into_resp(bad("Chọn cách tính theo bảng bậc thì phải nhập ít nhất một bậc thâm niên")));
        }
    }
    if let Some(arr) = b.get("deduct_order").and_then(Value::as_array) {
        let mut list: Vec<String> = vec![];
        for x in arr.iter().filter_map(Value::as_str) {
            if FUNDS.iter().any(|(c, _)| *c == x) && !list.iter().any(|y| y == x) { list.push(x.to_string()); }
        }
        if list.is_empty() { return Err(into_resp(bad("Thứ tự trừ quỹ phải có ít nhất một quỹ"))); }
        data.insert("deduct_order".into(), json!(list));
    }
    let g = |k: &str| data.get(k).and_then(Value::as_str).map(String::from).unwrap_or_else(|| env.cfg.s(k));
    let (ws, we, bs, be) = (g("work_start"), g("work_end"), g("break_start"), g("break_end"));
    if !(ws < bs && bs < be && be < we) {
        return Err(into_resp(bad("Khung giờ làm việc không hợp lệ: giờ bắt đầu < nghỉ trưa từ < nghỉ trưa đến < giờ kết thúc")));
    }
    if b.get("carry_expiry").is_some() {
        let ce = opt_s(&b, "carry_expiry").unwrap_or_default();
        if ce.is_empty() { data.insert("carry_expiry".into(), json!("")); } else {
            let Some((d, m)) = super::fund::parse_expiry(&ce) else { return Err(into_resp(bad("Hạn dùng phép tồn năm trước nhập dạng ngày/tháng, ví dụ 31/03 (để trống nếu không giới hạn)"))) };
            data.insert("carry_expiry".into(), json!(format!("{d:02}/{m:02}")));
        }
    }
    let mode_changed = data.get("accrual_mode").and_then(Value::as_str).map_or(false, |m| m != env.cfg.s("accrual_mode"));
    for (k, v) in &data {
        e(set_setting(&svc.0, k, v, u.id).await)?;
    }
    let accrual = if mode_changed { Some(e(Env::load(&svc.0).await.run_accrual(Some(u.id)).await)?) } else { None };
    audit(&svc.0, u.id, "timeoff.settings", "settings", None, "Cập nhật cấu hình nghỉ phép").await;
    ok(json!({"ok": true, "accrual": accrual}))
}

// ── Lịch vắng mặt ─────────────────────────────────────────────────────────────────────────────
pub async fn calendar(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let from = qs.get("from").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| env.today.clone());
    let to = qs.get("to").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| from.clone());
    if to < from { return Err(into_resp(bad("Khoảng ngày không hợp lệ"))); }
    if days_between(&from, &to) > 62 { return Err(into_resp(bad("Tối đa 62 ngày mỗi lần xem"))); }
    let mut w = "r.deleted_at IS NULL AND r.status IN ('approved','pending') AND d.date BETWEEN ? AND ?".to_string();
    let mut p = tb![&from, &to];
    if let Some(d) = qs.get("department_id").and_then(|v| v.parse::<i64>().ok()) { w += " AND r.department_id = ?"; p.push(d.into()); }
    if let Some(k) = qs.get("kind").filter(|v| !v.is_empty()) { w += " AND r.kind = ?"; p.push(k.clone().into()); }
    let rs = e(rows(&svc.0, &format!("SELECT d.date, d.part, d.portion, d.from_time, d.to_time, d.hours, r.id AS request_id, r.user_id, r.department_id, r.type_code, r.type_name, r.kind, r.status, r.location, r.approver_id, r.created_by, r.handover_user_id, r.decided_by, u.full_name, u.avatar_color, dp.name AS department_name, t.color FROM to_request_days d JOIN to_requests r ON r.id = d.request_id JOIN users u ON u.id = r.user_id LEFT JOIN departments dp ON dp.id = r.department_id LEFT JOIN to_types t ON t.id = r.type_id WHERE {w} ORDER BY d.date, dp.sort_order, u.sort_order, u.full_name"), &p).await)?;
    let show_pending = qs.get("pending").map(String::as_str) != Some("0");
    let mut out = vec![];
    for x in rs {
        let mut obj = x.clone();
        set(&mut obj, "id", json!(i_of(&x, "request_id")));
        let visible = env.can_view(&u, &obj).await; // lớp 2
        if s_of(&x, "status") == "approved" || (show_pending && visible) {
            out.push(json!({"date": x["date"], "part": x["part"], "portion": x["portion"], "from_time": x["from_time"], "to_time": x["to_time"], "hours": x["hours"], "request_id": x["request_id"], "user_id": x["user_id"], "full_name": x["full_name"], "avatar_color": x["avatar_color"], "department_id": x["department_id"], "department_name": x["department_name"], "type_code": x["type_code"], "type_name": x["type_name"], "kind": x["kind"], "status": x["status"], "color": x["color"], "location": if s_of(&x, "kind") == "business" { x["location"].clone() } else { Value::Null }, "can_open": visible}));
        }
    }
    let hol = rows(&svc.0, "SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?", &tb![&from, &to]).await.unwrap_or_default();
    ok(json!({"from": from, "to": to, "items": out, "holidays": hol}))
}
pub async fn today(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let td = qs.get("date").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| env.today.clone());
    let rs = e(rows(&svc.0, "SELECT r.id, r.user_id, r.department_id, r.created_by, r.approver_id, r.decided_by, r.handover_user_id, r.status, r.type_name, r.type_code, r.kind, r.location, r.to_date, r.to_part, r.return_date, d.part, d.from_time, d.to_time, d.hours, u.full_name, u.avatar_color, dp.name AS department_name, t.color FROM to_request_days d JOIN to_requests r ON r.id = d.request_id JOIN users u ON u.id = r.user_id LEFT JOIN departments dp ON dp.id = r.department_id LEFT JOIN to_types t ON t.id = r.type_id WHERE d.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL ORDER BY dp.sort_order, u.sort_order, u.full_name", &tb![&td]).await)?;
    let mut items = vec![];
    for mut x in rs {
        let can = env.can_view(&u, &x).await;
        if s_of(&x, "kind") != "business" { set(&mut x, "location", Value::Null); }
        if let Value::Object(m) = &mut x { for k in ["department_id", "created_by", "approver_id", "decided_by", "handover_user_id", "status"] { m.remove(k); } }
        set(&mut x, "can_open", json!(can));
        items.push(x);
    }
    ok(json!({"date": td, "items": items}))
}

// ── Quỹ phép năm ──────────────────────────────────────────────────────────────────────────────
async fn ledger_adjust(env: &Env, uid: i64, year: i64, before: &Value, after: &Value, actor: i64, note: &str) -> R<()> {
    let bo = |v: &Value, k: &str| f_opt(v, k);
    if bo(before, "base_override") != bo(after, "base_override") {
        env.sync_annual_ledger(uid, year, Some(actor)).await?;
    }
    let dc = rd(f_of(after, "carried_over") - f_of(before, "carried_over"));
    if dc.abs() > 1e-9 {
        env.ledger(&env.db, LedgerEntry { user_id: uid, year: Some(year), fund: "carried", kind: "adjust", days: dc, actor: Some(actor), note: Some(format!("Phép tồn năm trước: {} thành {} ngày; {note}", fmt_n(f_of(before, "carried_over")), fmt_n(f_of(after, "carried_over")))), ..Default::default() }).await?;
    }
    let da = rd(f_of(after, "adjustment") - f_of(before, "adjustment"));
    if da.abs() > 1e-9 {
        env.ledger(&env.db, LedgerEntry { user_id: uid, year: Some(year), fund: "annual", kind: "adjust", days: da, actor: Some(actor), note: Some(format!("Điều chỉnh: {} thành {} ngày; {note}", fmt_n(f_of(before, "adjustment")), fmt_n(f_of(after, "adjustment")))), ..Default::default() }).await?;
    }
    Ok(())
}

pub async fn balance_get(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let year = year_of(&qs, "year", &env.today);
    let uid = qs.get("user_id").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v != 0).unwrap_or(u.id);
    if !env.can_see_user(&u, uid).await {
        return Err(forbid("Bạn không có quyền xem quỹ phép của người này"));
    }
    let ur = e(env.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let mut b = env.balance(uid, year, 0, true).await;
    set(&mut b, "full_name", json!(s_of(&ur, "full_name")));
    let alloc = b.get("allocation").cloned().unwrap_or(json!({}));
    let mut reqs = e(rows(&svc.0, "SELECT r.id, r.type_name, r.type_code, r.unit, r.from_date, r.from_part, r.to_date, r.to_part, r.from_time, r.to_time, r.hours, r.status, r.fund_mode, (SELECT SUM(portion) FROM to_request_days d WHERE d.request_id = r.id AND substr(d.date,1,4) = ?) AS days_in_year FROM to_requests r WHERE r.user_id = ? AND r.deleted_at IS NULL AND r.status IN ('approved','pending') AND (r.fund_mode <> 'none' OR r.deduct_annual = 1) AND EXISTS (SELECT 1 FROM to_request_days d WHERE d.request_id = r.id AND substr(d.date,1,4) = ?) ORDER BY r.from_date", &tb![year.to_string(), uid, year.to_string()]).await)?;
    for x in reqs.iter_mut() {
        let a = alloc.get(i_of(x, "id").unwrap_or(0).to_string()).cloned().unwrap_or(json!({"carried": 0.0, "regular": 0.0, "comp": 0.0}));
        set(x, "from_carried", a["carried"].clone());
        set(x, "from_regular", a["regular"].clone());
        set(x, "from_comp", a["comp"].clone());
        set(x, "allocation_text", json!(Env::allocation_text(&env.allocations_of(i_of(x, "id").unwrap_or(0)).await)));
    }
    if let Value::Object(m) = &mut b { m.remove("allocation"); }
    set(&mut b, "requests", json!(reqs));
    set(&mut b, "comp", env.comp_balance(uid, 0).await);
    set(&mut b, "deduct_order", json!(env.fund_order("pool")));
    set(&mut b, "by_type", json!(e(rows(&svc.0, "SELECT r.type_code, r.type_name, SUM(d.portion) AS days FROM to_request_days d JOIN to_requests r ON r.id = d.request_id WHERE r.user_id = ? AND r.status = 'approved' AND r.deleted_at IS NULL AND substr(d.date,1,4) = ? GROUP BY r.type_code, r.type_name ORDER BY r.type_code", &tb![uid, year.to_string()]).await)?));
    ok(b)
}

pub async fn balance_all(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let year = year_of(&qs, "year", &env.today);
    let all = env.can_view_all(&u);
    if !all && u.managed_dept_ids.is_empty() {
        return Err(forbid("Bạn không có quyền xem quỹ phép của người khác"));
    }
    let mut w = "u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin'".to_string();
    let mut p: Vec<B> = vec![];
    if !all {
        w += &format!(" AND u.department_id IN ({})", qmarks(u.managed_dept_ids.len()));
        p.extend(u.managed_dept_ids.iter().map(|d| B::I(*d)));
    }
    if let Some(d) = qs.get("department_id").and_then(|v| v.parse::<i64>().ok()) {
        if !all && !u.managed_dept_ids.contains(&d) { return Err(forbid("Bạn không có quyền xem quỹ phép phòng này")); }
        w += " AND u.department_id = ?";
        p.push(d.into());
    }
    let users = e(rows(&svc.0, &format!("SELECT u.id, u.username, u.full_name, u.joined_at, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE {w} ORDER BY d.sort_order, COALESCE(p.level, 9), u.sort_order, u.full_name"), &p).await)?;
    let mut out = vec![];
    for x in &users {
        let uid = i_of(x, "id").unwrap_or(0);
        let cb = env.comp_balance(uid, 0).await;
        let mut b = env.balance(uid, year, 0, false).await;
        set(&mut b, "full_name", x["full_name"].clone());
        set(&mut b, "username", x["username"].clone());
        set(&mut b, "department_name", x["department_name"].clone());
        set(&mut b, "department_id", x["department_id"].clone());
        set(&mut b, "comp_available", cb["available"].clone());
        set(&mut b, "comp_available_hours", cb["available_hours"].clone());
        out.push(b);
    }
    if is_csv(&qs) {
        let header = ["Họ và tên", "Phòng", "Ngày vào làm", "Phép cơ bản", "Thâm niên (+ngày)", "Phép năm được hưởng", "Phép năm trước chuyển sang", "Điều chỉnh", "Tổng", "Đã nghỉ", "Chờ duyệt", "Còn lại", "Ghi chú", "Tên đăng nhập", "Phép tồn đã dùng", "Phép tồn hết hạn", "Hạn dùng phép tồn", "Nghỉ bù còn (ngày)"];
        let n = |x: &Value, k: &str| fmt_n(f_of(x, k));
        let data = out.iter().map(|x| vec![s_of(x, "full_name"), s_of(x, "department_name"), fmt_d(&s_of(x, "joined_at")), n(x, "base"), n(x, "seniority"), n(x, "annual"), n(x, "carried_over"), n(x, "adjustment"), n(x, "total"), n(x, "used"), n(x, "pending"), n(x, "remaining"), s_of(x, "note"), s_of(x, "username"), n(x, "carried_used"), n(x, "carried_expired"), fmt_d(&s_of(x, "carry_expiry")), n(x, "comp_available")]).collect();
        return Ok(csv_response(&format!("quy-phep-nam-{year}.csv"), &header, data));
    }
    ok(json!({"year": year, "rows": out, "can_edit": env.can_manage(&u), "carry_expiry": env.carry_expiry(year), "accrual_mode": if env.cfg.monthly() { "monthly" } else { "annual" }}))
}

async fn upsert_balance(db: &sqlx::SqlitePool, uid: i64, year: i64, row: &Value, actor: i64) -> R<()> {
    exec(db, "INSERT INTO to_balances (user_id, year, base_override, carried_over, adjustment, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, year) DO UPDATE SET base_override = excluded.base_override, carried_over = excluded.carried_over, adjustment = excluded.adjustment, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
        &tb![uid, year, f_opt(row, "base_override"), f_of(row, "carried_over"), f_of(row, "adjustment"), opt_s(row, "note"), actor, now_str()]).await?;
    Ok(())
}

pub async fn balance_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let ur = e(env.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let Some(year) = i_of(&b, "year").filter(|y| (2000..=2199).contains(y)) else { return Err(into_resp(bad("Thiếu năm hoặc năm không hợp lệ"))) };
    let chk = |k: &str, lo: f64, hi: f64, label: &str| -> Result<(), crate::meetings::ApiErr> {
        match f_opt(&b, k) { Some(v) if !(lo..=hi).contains(&v) => Err(bad(format!("{label} phải từ {lo} đến {hi}"))), _ => Ok(()) }
    };
    e(chk("base_override", 0.0, 60.0, "Số ngày phép năm (ghi đè)"))?;
    e(chk("carried_over", 0.0, 60.0, "Phép năm trước chuyển sang"))?;
    e(chk("adjustment", -60.0, 60.0, "Điều chỉnh"))?;
    let before = env.balance(uid, year, 0, false).await;
    let cur = e(one(&svc.0, "SELECT * FROM to_balances WHERE user_id = ? AND year = ?", &tb![uid, year]).await)?;
    let curv = cur.clone().unwrap_or(json!({}));
    let row = json!({
        "base_override": if b.get("base_override").is_some() { b["base_override"].clone() } else { curv.get("base_override").cloned().unwrap_or(Value::Null) },
        "carried_over": if b.get("carried_over").is_some() { f_of(&b, "carried_over") } else { f_of(&curv, "carried_over") },
        "adjustment": if b.get("adjustment").is_some() { f_of(&b, "adjustment") } else { f_of(&curv, "adjustment") },
        "note": if b.get("note").is_some() { b["note"].clone() } else { curv.get("note").cloned().unwrap_or(Value::Null) },
    });
    e(upsert_balance(&svc.0, uid, year, &row, u.id).await)?;
    let env2 = Env::load(&svc.0).await;
    let phong = platform_core::cau_hinh::phong_hc(&svc.0).await;
    let note = opt_s(&row, "note").unwrap_or_else(|| format!("{phong} điều chỉnh"));
    e(ledger_adjust(&env2, uid, year, &json!({"base_override": before["base_override"], "carried_over": before["carried_over"], "adjustment": before["adjustment"]}), &row, u.id, &note).await)?;
    let after = env2.balance(uid, year, 0, false).await;
    audit(&svc.0, u.id, "timeoff.balance", "user", Some(uid), &format!("Điều chỉnh quỹ phép {year} của {}: tổng {} → {}", s_of(&ur, "full_name"), fmt_n(f_of(&before, "total")), fmt_n(f_of(&after, "total")))).await;
    notify(&svc.0, &[uid], "timeoff.balance", &format!("{phong} cập nhật quỹ phép năm {year} của bạn"), &format!("Tổng: {} ngày, còn lại {} ngày", fmt_n(f_of(&after, "total")), fmt_n(f_of(&after, "remaining"))), 0, Some(u.id)).await;
    ok(after)
}

pub async fn carry_over(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let Some(fy) = i_of(&b, "from_year").filter(|y| (2000..=2198).contains(y)) else { return Err(into_resp(bad("Năm chuyển là bắt buộc (2000–2198)"))) };
    let cfg_max = env.cfg.get("carry_max");
    let max_days = f_opt(&b, "max_days").or_else(|| cfg_max.as_f64());
    let users = e(rows(&svc.0, "SELECT id, full_name FROM users WHERE deleted_at IS NULL AND status = 'active' AND username <> 'admin'", &[]).await)?;
    let (mut n, mut capped) = (0, 0);
    for x in &users {
        let uid = i_of(x, "id").unwrap_or(0);
        let bal = env.balance(uid, fy, 0, false).await;
        let remain = f_of(&bal, "remaining").max(0.0);
        let mut carry = remain;
        if let Some(m) = max_days { carry = carry.min(m); }
        if carry < remain { capped += 1; }
        let prev = f_of(&env.bal_row(uid, fy + 1).await, "carried_over");
        e(exec(&svc.0, "INSERT INTO to_balances (user_id, year, carried_over, adjustment, updated_by, updated_at) VALUES (?, ?, ?, 0, ?, ?) ON CONFLICT(user_id, year) DO UPDATE SET carried_over = excluded.carried_over, updated_by = excluded.updated_by, updated_at = excluded.updated_at", &tb![uid, fy + 1, rd(carry), u.id, now_str()]).await)?;
        if (carry - prev).abs() > 1e-9 {
            e(env.ledger(&svc.0, LedgerEntry { user_id: uid, year: Some(fy + 1), fund: "carried", kind: "carry", days: rd(carry - prev), actor: Some(u.id), note: Some(format!("Kết chuyển phép còn lại năm {fy}: còn {} ngày{}, chuyển {} ngày{}", fmt_n(remain), max_days.map(|m| format!(", trần {} ngày", fmt_n(m))).unwrap_or_default(), fmt_n(carry), if prev != 0.0 { format!(" (thay {} ngày đã ghi trước)", fmt_n(prev)) } else { String::new() })), ..Default::default() }).await)?;
        }
        n += 1;
    }
    audit(&svc.0, u.id, "timeoff.carry_over", "settings", None, &format!("Chuyển phép còn lại năm {fy} sang năm {} cho {n} người{}", fy + 1, max_days.map(|m| format!(" (trần {} ngày, {capped} người bị cắt theo trần)", fmt_n(m))).unwrap_or_default())).await;
    ok(json!({"ok": true, "count": n, "max_days": max_days, "capped": capped}))
}

const IMPORT_HEADS: [(&str, &[&str]); 6] = [
    ("username", &["ten dang nhap", "username", "tai khoan", "ten tai khoan"]),
    ("full_name", &["ho va ten", "ho ten", "ten"]),
    ("base_override", &["phep nam", "phep nam an dinh", "so ngay phep nam", "an dinh", "so ngay phep"]),
    ("carried_over", &["phep ton", "phep ton nam truoc", "phep nam truoc", "phep nam truoc chuyen sang", "chuyen sang"]),
    ("adjustment", &["dieu chinh", "so ngay dieu chinh"]),
    ("note", &["ghi chu", "can cu", "ly do"]),
];

/// Nhập quỹ phép từ văn bản dán Excel (tab/;): cột 1 = tên đăng nhập, cột 2 = số ngày (theo `target`), cột 3 = ghi chú.
pub async fn balance_import(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let Some(year) = i_of(&b, "year").filter(|y| (2000..=2199).contains(y)) else { return Err(into_resp(bad("Năm là bắt buộc"))) };
    let text = s_of(&b, "text");
    if text.trim().is_empty() { return Err(into_resp(bad("Không có dữ liệu"))); }
    let target = { let t = s_of(&b, "target"); if ["carried_over", "adjustment", "base_override"].contains(&t.as_str()) { t } else { "carried_over".to_string() } };
    let add = s_of(&b, "mode") == "add";
    let apply = truthy(&b, "apply");
    let lines: Vec<&str> = text.trim_start_matches('\u{feff}').lines().map(str::trim_end).filter(|l| !l.trim().is_empty()).collect();
    if lines.len() > 2000 { return Err(into_resp(bad("Tối đa 2.000 dòng mỗi lần"))); }
    let split = |l: &str| -> Vec<String> { (if l.contains('\t') { l.split('\t').map(str::to_string).collect::<Vec<_>>() } else { l.split(';').map(str::to_string).collect() }).into_iter().map(|c| c.trim().to_string()).collect() };
    let num = |s: &str| -> Option<Option<f64>> { let v: String = s.split_whitespace().collect(); if v.is_empty() { Some(None) } else { v.replace(',', ".").parse::<f64>().ok().map(Some) } };
    let first = split(lines[0]);
    // Tiêu đề tiếng Việt có/không dấu (cùng bộ từ khóa với bản Node).
    let norm = |t: &str| crate::tables_svc::unaccent(t).split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    let is_header = first.len() > 1 && first[1].replace(',', ".").parse::<f64>().is_err() && first.iter().any(|c| IMPORT_HEADS[0].1.contains(&norm(c).as_str()));
    let mut cols: HashMap<&str, usize> = HashMap::new();
    if is_header {
        for (i, c) in first.iter().enumerate() {
            let n = norm(c);
            if let Some((k, _)) = IMPORT_HEADS.iter().find(|(_, words)| words.contains(&n.as_str())) {
                cols.entry(*k).or_insert(i);
            }
        }
        if !cols.contains_key("username") { return Err(into_resp(bad("Không tìm thấy cột “Tên đăng nhập” trong dòng tiêu đề"))); }
    }
    let body = if is_header { &lines[1..] } else { &lines[..] };
    let users = e(rows(&svc.0, "SELECT id, username, full_name, status FROM users WHERE deleted_at IS NULL", &[]).await)?;
    let mut out_rows: Vec<Value> = vec![];
    let mut seen = std::collections::HashSet::new();
    for (i, l) in body.iter().enumerate() {
        let c = split(l);
        let line = i + if is_header { 2 } else { 1 };
        let username = c.get(if is_header { cols["username"] } else { 0 }).cloned().unwrap_or_default();
        let mut o = json!({"line": line, "username": username, "ok": false});
        if username.is_empty() { set(&mut o, "error", json!("Thiếu tên đăng nhập")); out_rows.push(o); continue; }
        let Some(ur) = users.iter().find(|x| s_of(x, "username").to_lowercase() == username.to_lowercase()) else { set(&mut o, "error", json!("Không tìm thấy tài khoản")); out_rows.push(o); continue; };
        let uid = i_of(ur, "id").unwrap_or(0);
        set(&mut o, "user_id", json!(uid)); set(&mut o, "full_name", ur["full_name"].clone());
        if !seen.insert(uid) { set(&mut o, "error", json!("Trùng tài khoản với dòng trên")); out_rows.push(o); continue; }
        let mut vals: HashMap<&str, Option<f64>> = HashMap::new();
        let mut note: Option<String> = None;
        let mut bad_num = false;
        if is_header {
            for k in ["base_override", "carried_over", "adjustment"] {
                if let Some(ix) = cols.get(k) { match num(c.get(*ix).map(String::as_str).unwrap_or("")) { Some(Some(v)) => { vals.insert(k, Some(v)); } Some(None) => {} None => bad_num = true } }
            }
            if let Some(ix) = cols.get("note") { note = c.get(*ix).filter(|s| !s.is_empty()).map(|s| s.chars().take(1000).collect()); }
        } else {
            match num(c.get(1).map(String::as_str).unwrap_or("")) { Some(Some(v)) => { vals.insert(target.as_str(), Some(v)); } Some(None) => {} None => bad_num = true }
            note = c.get(2).filter(|s| !s.is_empty()).map(|s| s.chars().take(1000).collect());
        }
        if let Some(t) = cols.get("full_name").and_then(|ix| c.get(*ix)).filter(|t| !t.is_empty()) {
            if crate::tables_svc::unaccent(t) != crate::tables_svc::unaccent(&s_of(ur, "full_name")) {
                set(&mut o, "warning", json!(format!("Họ tên trong tệp “{t}” khác họ tên tài khoản")));
            }
        }
        if bad_num { set(&mut o, "error", json!("Số ngày không hợp lệ")); out_rows.push(o); continue; }
        if vals.is_empty() && note.is_none() { set(&mut o, "error", json!("Không có số ngày để cập nhật")); out_rows.push(o); continue; }
        let cur = e(one(&svc.0, "SELECT * FROM to_balances WHERE user_id = ? AND year = ?", &tb![uid, year]).await)?.unwrap_or(json!({}));
        let before = env.balance(uid, year, 0, false).await;
        let mut next = json!({"base_override": cur.get("base_override").cloned().unwrap_or(Value::Null), "carried_over": f_of(&cur, "carried_over"), "adjustment": f_of(&cur, "adjustment"), "note": cur.get("note").cloned().unwrap_or(Value::Null)});
        for k in ["base_override", "carried_over", "adjustment"] {
            if let Some(Some(v)) = vals.get(k) {
                let nv = if add && k != "base_override" { round2(f_of(&next, k) + v) } else { round2(*v) };
                set(&mut next, k, json!(nv));
            }
        }
        if let Some(n) = note { set(&mut next, "note", json!(n)); }
        if f_opt(&next, "base_override").map_or(false, |v| !(0.0..=60.0).contains(&v)) { set(&mut o, "error", json!("Số ngày phép năm phải từ 0 đến 60")); out_rows.push(o); continue; }
        if !(0.0..=60.0).contains(&f_of(&next, "carried_over")) { set(&mut o, "error", json!("Phép tồn năm trước phải từ 0 đến 60")); out_rows.push(o); continue; }
        if !(-60.0..=60.0).contains(&f_of(&next, "adjustment")) { set(&mut o, "error", json!("Điều chỉnh phải từ -60 đến 60")); out_rows.push(o); continue; }
        set(&mut o, "ok", json!(true));
        set(&mut o, "before", json!({"base_override": before["base_override"], "carried_over": before["carried_over"], "adjustment": before["adjustment"], "total": before["total"], "annual": before["annual_full"]}));
        let after_total = round2(f_opt(&next, "base_override").unwrap_or_else(|| f_of(&before, "annual")) + f_of(&next, "carried_over") + f_of(&next, "adjustment"));
        set(&mut o, "after", next);
        set(&mut o, "after_total", json!(after_total));
        if s_of(ur, "status") != "active" { set(&mut o, "warning", json!("Tài khoản đã ngừng hoạt động")); }
        out_rows.push(o);
    }
    let valid: Vec<&Value> = out_rows.iter().filter(|x| truthy(x, "ok")).collect();
    if apply {
        if valid.is_empty() { return Err(into_resp(bad("Không có dòng hợp lệ để cập nhật"))); }
        let phong = platform_core::cau_hinh::phong_hc(&svc.0).await;
        for x in &valid {
            let uid = i_of(x, "user_id").unwrap_or(0);
            e(upsert_balance(&svc.0, uid, year, &x["after"], u.id).await)?;
            let env2 = Env::load(&svc.0).await;
            let note = format!("Nhập quỹ phép từ Excel{}", opt_s(&x["after"], "note").map(|n| format!(": {n}")).unwrap_or_default());
            e(ledger_adjust(&env2, uid, year, &x["before"], &x["after"], u.id, &note).await)?;
            let after = env2.balance(uid, year, 0, false).await;
            notify(&svc.0, &[uid], "timeoff.balance", &format!("{phong} cập nhật quỹ phép năm {year} của bạn"), &format!("Tổng: {} ngày, còn lại {} ngày", fmt_n(f_of(&after, "total")), fmt_n(f_of(&after, "remaining"))), 0, Some(u.id)).await;
        }
        audit(&svc.0, u.id, "timeoff.balance_import", "settings", None, &format!("Nhập quỹ phép năm {year} từ Excel: {}/{} dòng", valid.len(), out_rows.len())).await;
    }
    let (total, nvalid) = (out_rows.len(), valid.len());
    ok(json!({"applied": apply, "header": is_header, "target": target, "mode": if add { "add" } else { "set" }, "total": total, "valid": nvalid, "invalid": total - nvalid, "rows": out_rows}))
}

// ── Báo cáo / tổng hợp ────────────────────────────────────────────────────────────────────────
pub async fn report(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let year = year_of(&qs, "year", &env.today);
    let month = qs.get("month").and_then(|v| v.parse::<u8>().ok()).filter(|m| (1..=12).contains(m));
    let (from, to) = match month { Some(m) => (format!("{year}-{m:02}-01"), last_day_of_month(year as i32, m)), None => (format!("{year}-01-01"), format!("{year}-12-31")) };
    let all = env.can_view_all(&u);
    let mut dept_ids: Option<Vec<i64>> = if all { None } else { Some(u.managed_dept_ids.clone()) };
    if let Some(d) = qs.get("department_id").and_then(|v| v.parse::<i64>().ok()) {
        if !all && !u.managed_dept_ids.contains(&d) { return Err(forbid("Bạn không có quyền xem báo cáo phòng này")); }
        dept_ids = Some(vec![d]);
    }
    let (uw, up): (String, Vec<B>) = match &dept_ids {
        None => (String::new(), vec![]),
        Some(d) if !d.is_empty() => (format!("AND u.department_id IN ({})", qmarks(d.len())), d.iter().map(|x| B::I(*x)).collect()),
        Some(_) => ("AND u.id = ?".into(), vec![B::I(u.id)]),
    };
    let users = e(rows(&svc.0, &format!("SELECT u.id, u.full_name, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' {uw} ORDER BY d.sort_order, COALESCE(p.level, 9), u.sort_order, u.full_name"), &up).await)?;
    let ids: Vec<i64> = users.iter().filter_map(|x| i_of(x, "id")).collect();
    let agg = if ids.is_empty() { vec![] } else {
        let mut p = tb![&from, &to];
        p.extend(ids.iter().map(|i| B::I(*i)));
        e(rows(&svc.0, &format!("SELECT r.user_id, substr(d.date, 1, 7) AS ym, r.type_code, r.type_name, r.counts_as_working, SUM(d.portion) AS days FROM to_request_days d JOIN to_requests r ON r.id = d.request_id WHERE r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ? AND r.user_id IN ({}) GROUP BY r.user_id, ym, r.type_code, r.type_name, r.counts_as_working ORDER BY ym", qmarks(ids.len())), &p).await)?
    };
    let types = e(rows(&svc.0, "SELECT code, name, counts_as_working, color FROM to_types WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await)?;
    if is_csv(&qs) {
        let header = ["Họ và tên", "Phòng", "Tháng", "Mã loại", "Loại nghỉ / vắng mặt", "Số ngày", "Tính ngày làm việc thực tế"];
        let data = agg.iter().map(|a| { let usr = users.iter().find(|x| i_of(x, "id") == i_of(a, "user_id")).cloned().unwrap_or(json!({})); let ym = s_of(a, "ym"); vec![s_of(&usr, "full_name"), s_of(&usr, "department_name"), format!("{}/{}", &ym[5..7], &ym[..4]), s_of(a, "type_code"), s_of(a, "type_name"), fmt_n(f_of(a, "days")), if i_of(a, "counts_as_working") == Some(1) { "Có" } else { "Không" }.into()] }).collect();
        return Ok(csv_response(&format!("bao-cao-nghi-phep-cong-tac-{}{year}.csv", month.map(|m| format!("{m:02}-")).unwrap_or_default()), &header, data));
    }
    let rows_out: Vec<Value> = users.iter().map(|usr| {
        let uid = i_of(usr, "id");
        let (mut by_type, mut by_month) = (serde_json::Map::new(), serde_json::Map::new());
        let (mut nw, mut bz) = (0.0, 0.0);
        for a in agg.iter().filter(|a| i_of(a, "user_id") == uid) {
            let t = s_of(a, "type_code");
            let m = s_of(a, "ym")[5..7].to_string();
            by_type.insert(t.clone(), json!(rd(by_type.get(&t).and_then(Value::as_f64).unwrap_or(0.0) + f_of(a, "days"))));
            by_month.insert(m.clone(), json!(rd(by_month.get(&m).and_then(Value::as_f64).unwrap_or(0.0) + f_of(a, "days"))));
            if i_of(a, "counts_as_working") == Some(1) { bz += f_of(a, "days") } else { nw += f_of(a, "days") }
        }
        let mut o = usr.clone();
        set(&mut o, "byType", Value::Object(by_type)); set(&mut o, "byMonth", Value::Object(by_month));
        set(&mut o, "total", json!(rd(nw + bz))); set(&mut o, "nonWorking", json!(rd(nw))); set(&mut o, "business", json!(rd(bz)));
        o
    }).collect();
    ok(json!({"year": year, "month": month, "from": from, "to": to, "types": types, "rows": rows_out, "calendar_working_days": env.cal.working_days_between(&from, &to)}))
}

/// Tổng hợp nghỉ/vắng đã duyệt trong [from, to] — cho module KPI (`leaveSummary`).
pub async fn leave_summary(env: &Env, uid: i64, from: &str, to: &str) -> R<Value> {
    let rs = rows(&env.db, "SELECT r.type_code, r.counts_as_working, SUM(d.portion) AS days FROM to_request_days d JOIN to_requests r ON r.id = d.request_id WHERE r.user_id = ? AND r.status = 'approved' AND r.deleted_at IS NULL AND d.date BETWEEN ? AND ? GROUP BY r.type_code, r.counts_as_working", &tb![uid, from, to]).await?;
    let (mut by_type, mut nw, mut bz) = (serde_json::Map::new(), 0.0, 0.0);
    for r in &rs {
        let t = s_of(r, "type_code");
        by_type.insert(t.clone(), json!(rd(by_type.get(&t).and_then(Value::as_f64).unwrap_or(0.0) + f_of(r, "days"))));
        if i_of(r, "counts_as_working") == Some(1) { bz += f_of(r, "days") } else { nw += f_of(r, "days") }
    }
    let cwd = if valid_date(from) && valid_date(to) && from <= to { env.cal.working_days_between(from, to) } else { 0 } as f64;
    let nw = rd(nw);
    Ok(json!({"byType": by_type, "nonWorkingDays": nw, "businessDays": rd(bz), "calendarWorkingDays": cwd, "actualWorkingDays": rd((cwd - nw).max(0.0))}))
}
pub async fn summary(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let uid = qs.get("user_id").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v != 0).unwrap_or(u.id);
    if !env.can_see_user(&u, uid).await { return Err(forbid("Bạn không có quyền xem tổng hợp của người này")); }
    let from = qs.get("from").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| format!("{}-01", &env.today[..7]));
    let to = qs.get("to").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| env.today.clone());
    let mut s = e(leave_summary(&env, uid, &from, &to).await)?;
    set(&mut s, "user_id", json!(uid)); set(&mut s, "from", json!(from)); set(&mut s, "to", json!(to));
    ok(s)
}

// ── Nhật ký biến động ─────────────────────────────────────────────────────────────────────────
const LEDGER_SQL: &str = "SELECT l.*, u.full_name, d.name AS department_name, a.full_name AS actor_name FROM to_ledger l JOIN users u ON u.id = l.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users a ON a.id = l.actor_id";
fn ledger_out(mut x: Value) -> Value {
    let (k, f) = (s_of(&x, "kind"), s_of(&x, "fund"));
    set(&mut x, "kind_label", json!(lbl(&LEDGER_KINDS, &k)));
    set(&mut x, "fund_label", json!(lbl(&FUNDS, &f)));
    x
}
pub async fn ledger(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let uid = qs.get("user_id").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v != 0).unwrap_or(u.id);
    if !env.can_see_user(&u, uid).await { return Err(forbid("Bạn không có quyền xem nhật ký biến động phép của người này")); }
    let mut w = "l.user_id = ?".to_string();
    let mut p = tb![uid];
    if qs.contains_key("year") { let y = year_of(&qs, "year", &env.today); w += " AND (l.year = ? OR substr(l.created_at, 1, 4) = ?)"; p.push(y.into()); p.push(y.to_string().into()); }
    if let Some(f) = qs.get("fund").filter(|f| FUNDS.iter().any(|(c, _)| c == f)) { w += " AND l.fund = ?"; p.push(f.clone().into()); }
    let rs: Vec<Value> = e(rows(&svc.0, &format!("{LEDGER_SQL} WHERE {w} ORDER BY l.created_at DESC, l.id DESC LIMIT 2000"), &p).await)?.into_iter().map(ledger_out).collect();
    ok(json!({"user_id": uid, "full_name": env.name_of(Some(uid)).await, "rows": rs, "kinds": kv(&LEDGER_KINDS), "funds": kv(&FUNDS)}))
}
pub async fn ledger_report(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let year = year_of(&qs, "year", &env.today);
    let all = env.can_view_all(&u);
    if !all && u.managed_dept_ids.is_empty() { return Err(forbid("Bạn không có quyền xem báo cáo biến động phép")); }
    let mut w = "l.year = ?".to_string();
    let mut p = tb![year];
    let mut dept: Option<Vec<i64>> = if all { None } else { Some(u.managed_dept_ids.clone()) };
    if let Some(d) = qs.get("department_id").and_then(|v| v.parse::<i64>().ok()) {
        if !all && !u.managed_dept_ids.contains(&d) { return Err(forbid("Bạn không có quyền xem báo cáo phòng này")); }
        let tree = platform_core::scope::dept_tree(&svc.0).await.unwrap_or_default();
        dept = Some(platform_core::scope::with_descendants(&[d], &tree).into_iter().collect());
    }
    if let Some(d) = &dept { w += &format!(" AND u.department_id IN ({})", qmarks(d.len().max(1))); if d.is_empty() { p.push(0i64.into()); } p.extend(d.iter().map(|x| B::I(*x))); }
    if let Some(f) = qs.get("fund").filter(|f| FUNDS.iter().any(|(c, _)| c == f)) { w += " AND l.fund = ?"; p.push(f.clone().into()); }
    if let Some(k) = qs.get("kind").filter(|k| LEDGER_KINDS.iter().any(|(c, _)| c == k)) { w += " AND l.kind = ?"; p.push(k.clone().into()); }
    let rs: Vec<Value> = e(rows(&svc.0, &format!("{LEDGER_SQL} WHERE {w} ORDER BY d.sort_order, u.full_name, l.created_at, l.id"), &p).await)?.into_iter().map(ledger_out).collect();
    let mut sum: Vec<Value> = vec![];
    for x in &rs {
        let (uid, fund) = (i_of(x, "user_id"), s_of(x, "fund"));
        let idx = match sum.iter().position(|s| i_of(s, "user_id") == uid && s_of(s, "fund") == fund) { Some(i) => i, None => { sum.push(json!({"user_id": uid, "full_name": x["full_name"], "department_name": x["department_name"], "fund": fund, "fund_label": x["fund_label"], "plus": 0.0, "minus": 0.0, "net": 0.0, "count": 0})); sum.len() - 1 } };
        let d = f_of(x, "days");
        let s = &mut sum[idx];
        if d >= 0.0 { s["plus"] = json!(rd(f_of(s, "plus") + d)); } else { s["minus"] = json!(rd(f_of(s, "minus") - d)); }
        s["net"] = json!(rd(f_of(s, "plus") - f_of(s, "minus")));
        s["count"] = json!(i_of(s, "count").unwrap_or(0) + 1);
    }
    if is_csv(&qs) {
        let header = ["Thời điểm", "Họ và tên", "Phòng", "Quỹ", "Năm", "Loại biến động", "Số ngày (+ cộng, − trừ)", "Số giờ", "Đơn", "Kỳ", "Người thực hiện", "Nội dung, lý do"];
        let data = rs.iter().map(|x| vec![s_of(x, "created_at"), s_of(x, "full_name"), s_of(x, "department_name"), s_of(x, "fund_label"), i_of(x, "year").map(|y| y.to_string()).unwrap_or_default(), s_of(x, "kind_label"), fmt_n(f_of(x, "days")), x.get("hours").and_then(Value::as_f64).map(fmt_n).unwrap_or_default(), i_of(x, "request_id").map(|r| format!("#{r}")).unwrap_or_default(), s_of(x, "period"), { let a = s_of(x, "actor_name"); if a.is_empty() { "Hệ thống".into() } else { a } }, s_of(x, "note")]).collect();
        return Ok(csv_response(&format!("bien-dong-phep-{year}.csv"), &header, data));
    }
    let total = rs.len();
    ok(json!({"year": year, "rows": rs.into_iter().take(3000).collect::<Vec<_>>(), "total": total, "summary": sum, "kinds": kv(&LEDGER_KINDS), "funds": kv(&FUNDS)}))
}

// ── Quỹ nghỉ bù / cộng dồn ────────────────────────────────────────────────────────────────────
pub async fn comp_get(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let uid = qs.get("user_id").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v != 0).unwrap_or(u.id);
    if !env.can_see_user(&u, uid).await { return Err(forbid("Bạn không có quyền xem quỹ nghỉ bù của người này")); }
    let mut c = env.comp_balance(uid, 0).await;
    set(&mut c, "user_id", json!(uid)); set(&mut c, "full_name", json!(env.name_of(Some(uid)).await)); set(&mut c, "expiry_months", json!(env.cfg.f("comp_expiry_months") as i64));
    ok(c)
}
pub async fn comp_add(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let Some(uid) = i_of(&b, "user_id").filter(|x| *x != 0) else { return Err(into_resp(bad("Nhân sự là bắt buộc"))) };
    let hours = f_of(&b, "hours");
    if !(0.25..=200.0).contains(&hours) { return Err(into_resp(bad("Số giờ nghỉ bù phải từ 0,25 đến 200"))); }
    let wd = s_of(&b, "work_date");
    if !valid_date(&wd) { return Err(into_resp(bad("Ngày làm việc phát sinh nghỉ bù là bắt buộc"))); }
    let Some(note) = opt_s(&b, "note").filter(|n| n.chars().count() <= 500) else { return Err(into_resp(bad("Căn cứ, lý do là bắt buộc (tối đa 500 ký tự)"))) };
    let ur = e(env.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let days = rd(hours / env.hpd());
    let months = env.cfg.f("comp_expiry_months") as i64;
    let expires = if months > 0 { Some(add_months(&wd, months)) } else { None };
    let gid = e(exec(&svc.0, "INSERT INTO to_comp_grants (user_id, source_type, source_id, work_date, hours, days, expires_on, note, status, created_by, created_at, updated_at) VALUES (?, 'manual', NULL, ?, ?, ?, ?, ?, 'active', ?, ?, ?)", &tb![uid, &wd, rd(hours), days, expires.clone(), &note, u.id, now_str(), now_str()]).await)?;
    let phong = platform_core::cau_hinh::phong_hc(&svc.0).await;
    e(env.ledger(&svc.0, LedgerEntry { user_id: uid, year: wd[..4].parse().ok(), fund: "comp", kind: "comp_grant", days, hours: Some(rd(hours)), grant_id: Some(gid), actor: Some(u.id), note: Some(format!("{phong} cộng nghỉ bù ngày {}: {}{}; {note}", fmt_d(&wd), fmt_h(hours), expires.as_ref().map(|x| format!(", hạn dùng đến {}", fmt_d(x))).unwrap_or_default())), ..Default::default() }).await)?;
    notify(&svc.0, &[uid], "timeoff.balance", &format!("{phong} cộng {} nghỉ bù cho bạn", fmt_h(hours)), &note, 0, Some(u.id)).await;
    audit(&svc.0, u.id, "timeoff.comp_add", "user", Some(uid), &format!("Cộng {} nghỉ bù cho {} (ngày {})", fmt_h(hours), s_of(&ur, "full_name"), fmt_d(&wd))).await;
    ok(json!({"ok": true, "id": gid, "days": days, "expires_on": expires}))
}
pub async fn comp_revoke(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(gid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let g = e(one(&svc.0, "SELECT * FROM to_comp_grants WHERE id = ? AND status = 'active'", &tb![gid]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy khoản nghỉ bù đang hiệu lực")))?;
    let Some(reason) = opt_s(&b, "reason").filter(|n| n.chars().count() <= 500) else { return Err(into_resp(bad("Lý do thu hồi là bắt buộc (tối đa 500 ký tự)"))) };
    let (st, sid) = (s_of(&g, "source_type"), i_of(&g, "source_id"));
    let left = if st == "manual" || sid.is_none() {
        e(exec(&svc.0, "UPDATE to_comp_grants SET source_id = id WHERE id = ?", &tb![gid]).await)?;
        e(env.revoke_comp_grant(&st, gid, Some(u.id), Some(reason.clone())).await)?
    } else {
        e(env.revoke_comp_grant(&st, sid.unwrap_or(0), Some(u.id), Some(reason.clone())).await)?
    };
    let uid = i_of(&g, "user_id").unwrap_or(0);
    notify(&svc.0, &[uid], "timeoff.balance", &format!("{} thu hồi một khoản nghỉ bù của bạn", platform_core::cau_hinh::phong_hc(&svc.0).await), &reason, 0, Some(u.id)).await;
    audit(&svc.0, u.id, "timeoff.comp_revoke", "user", Some(uid), &format!("Thu hồi khoản nghỉ bù #{gid} của {}: {} ngày còn lại", env.name_of(Some(uid)).await, fmt_n(left))).await;
    ok(json!({"ok": true, "revoked_days": left}))
}
pub async fn accrue(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let mut r = e(env.run_accrual(Some(u.id)).await)?;
    let x = e(env.log_expirations().await)?;
    set(&mut r, "expired", json!(x));
    audit(&svc.0, u.id, "timeoff.accrue", "settings", None, &format!("Chạy cấp/cộng dồn phép năm {}: {} người có biến động; {x} khoản hết hạn", r["year"], r["changed"])).await;
    ok(r)
}

// ── Lịch tổng quan nhân sự ────────────────────────────────────────────────────────────────────
pub async fn overview(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let from = qs.get("from").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| format!("{}-01", &env.today[..7]));
    let to = qs.get("to").filter(|v| valid_date(v)).cloned().unwrap_or_else(|| { let d = parse_d(&from).unwrap(); last_day_of_month(d.year(), d.month() as u8) });
    if to < from { return Err(into_resp(bad("Khoảng ngày không hợp lệ"))); }
    if days_between(&from, &to) > 62 { return Err(into_resp(bad("Tối đa 62 ngày mỗi lần xem"))); }
    let mut uw = "u.deleted_at IS NULL AND u.status = 'active' AND lower(u.username) <> 'admin'".to_string();
    let mut up: Vec<B> = vec![];
    if let Some(d) = qs.get("department_id").and_then(|v| v.parse::<i64>().ok()) {
        let tree = platform_core::scope::dept_tree(&svc.0).await.unwrap_or_default();
        let ids: Vec<i64> = platform_core::scope::with_descendants(&[d], &tree).into_iter().collect();
        uw += &format!(" AND u.department_id IN ({})", qmarks(ids.len().max(1)));
        if ids.is_empty() { up.push(0i64.into()); }
        up.extend(ids.iter().map(|i| B::I(*i)));
    }
    let q = qs.get("q").map(|s| s.trim().to_lowercase()).unwrap_or_default();
    let users: Vec<Value> = e(rows(&svc.0, &format!("SELECT u.id, u.full_name, u.title, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE {uw} ORDER BY COALESCE(d.sort_order, 99), COALESCE(p.level, 9), u.sort_order, u.full_name"), &up).await)?
        .into_iter().filter(|x| q.is_empty() || s_of(x, "full_name").to_lowercase().contains(&q)).collect();
    let ids: Vec<i64> = users.iter().filter_map(|x| i_of(x, "id")).collect();
    let rs = if ids.is_empty() { vec![] } else {
        let mut p = tb![&from, &to];
        p.extend(ids.iter().map(|i| B::I(*i)));
        e(rows(&svc.0, &format!("SELECT d.date, d.part, d.portion, d.from_time, d.to_time, d.hours, r.id AS request_id, r.user_id, r.department_id, r.type_code, r.type_name, r.kind, r.status, r.approver_id, r.created_by, r.handover_user_id, r.decided_by, t.color FROM to_request_days d JOIN to_requests r ON r.id = d.request_id LEFT JOIN to_types t ON t.id = r.type_id WHERE r.deleted_at IS NULL AND r.status IN ('approved','pending') AND d.date BETWEEN ? AND ? AND r.user_id IN ({}) ORDER BY d.date", qmarks(ids.len())), &p).await)?
    };
    let mut items = vec![];
    for x in rs {
        let mut probe = x.clone();
        set(&mut probe, "id", x["request_id"].clone());
        let can_open = env.can_view(&u, &probe).await; // lý do nghỉ không trả về; đơn chờ duyệt chỉ hiện cho người xem được
        if s_of(&x, "status") == "approved" || can_open {
            items.push(json!({"date": x["date"], "part": x["part"], "portion": x["portion"], "from_time": x["from_time"], "to_time": x["to_time"], "hours": x["hours"], "request_id": x["request_id"], "user_id": x["user_id"], "type_code": x["type_code"], "type_name": x["type_name"], "kind": x["kind"], "status": x["status"], "color": x["color"], "can_open": can_open}));
        }
    }
    let hol = rows(&svc.0, "SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?", &tb![&from, &to]).await.unwrap_or_default();
    let mut days = vec![];
    let mut d = from.clone();
    while d <= to {
        let dow = parse_d(&d).map(|x| x.weekday().number_days_from_sunday()).unwrap_or(0);
        days.push(json!({"date": d, "dow": dow, "working": env.cal.is_working(&d), "holiday": hol.iter().find(|h| s_of(h, "date") == d).map(|h| s_of(h, "name"))}));
        d = next_day(&d);
    }
    let dates: Vec<String> = days.iter().map(|x| s_of(x, "date")).collect();
    let locked: Vec<String> = env.locked_months(&dates).await.into_iter().map(|l| l.0).collect();
    ok(json!({"from": from, "to": to, "days": days, "users": users, "items": items, "can_create": env.can_manage(&u), "locked_months": locked}))
}

// ── Mẫu in đơn .docx (cần hạ tầng tệp + docx — lane Nền; chỉ đọc danh sách/biến) ───────────────
pub async fn templates_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let env = Env::load(&svc.0).await;
    let all = qs.get("all").map(String::as_str) == Some("1") && env.can_manage(&u);
    let rs = e(rows(&svc.0, &format!("SELECT * FROM to_templates WHERE deleted_at IS NULL {} ORDER BY is_default DESC, name", if all { "" } else { "AND active = 1" }), &[]).await)?;
    let out: Vec<Value> = rs.into_iter().map(|mut t| {
        let parse = |k: &str| t.get(k).and_then(Value::as_str).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!([]));
        let (tc, ph) = (parse("type_codes"), parse("placeholders"));
        set(&mut t, "type_codes", tc);
        set(&mut t, "placeholders", ph);
        t
    }).collect();
    ok(Value::Array(out))
}
pub async fn not_ported(AuthUser(_u): AuthUser) -> Out {
    Err((axum::http::StatusCode::NOT_IMPLEMENTED, axum::Json(json!({"error": "Chức năng mẫu in đơn .docx chưa port sang Rust (cần hạ tầng tệp/docx của lane Nền); dùng bản Node."}))).into_response_pair())
}
trait Pair { fn into_response_pair(self) -> Resp; }
impl Pair for (axum::http::StatusCode, axum::Json<Value>) {
    fn into_response_pair(self) -> Resp { axum::response::IntoResponse::into_response(self) }
}
pub(super) fn _keep() { let _ = PERM_MANAGE; }

// ══ Trường khai báo riêng từng loại nghỉ (dòng 631) ══════════════════════════
// Mỗi loại nghỉ có thể hỏi thêm vài thông tin riêng (nghỉ ốm: số giấy nghỉ BHXH; việc riêng:
// quan hệ thân nhân). Giá trị gắn theo đơn và **đi theo đúng luật xem của lý do nghỉ** —
// lịch tổng quan không trả lý do thì cũng không trả các trường này.

const FIELD_TYPES: &[&str] = &["text", "number", "date", "select"];

fn field_cols(b: &Value, tid: i64) -> Result<Vec<(&'static str, B)>, String> {
    let label = s_of(b, "label").trim().to_string();
    if label.is_empty() || label.chars().count() > 200 {
        return Err("Tên trường là bắt buộc (tối đa 200 ký tự)".into());
    }
    let ty = {
        let t = s_of(b, "type");
        if t.trim().is_empty() { "text".to_string() } else { t }
    };
    if !FIELD_TYPES.contains(&ty.as_str()) {
        return Err("Kiểu trường không hợp lệ (chỉ: chữ, số, ngày, danh sách chọn)".into());
    }
    let options = s_of(b, "options").trim().to_string();
    if ty == "select" && options.lines().all(|l| l.trim().is_empty()) {
        return Err("Trường dạng danh sách chọn cần ít nhất một lựa chọn".into());
    }
    if options.chars().count() > 2000 {
        return Err("Danh sách lựa chọn quá dài (tối đa 2000 ký tự)".into());
    }
    let required = b.get("required").map_or(false, |v| v.as_bool().unwrap_or(v.as_i64() == Some(1))) as i64;
    let sort = i_of(b, "sort_order").unwrap_or(0);
    Ok(vec![
        ("type_id", tid.into()),
        ("label", label.into()),
        ("type", ty.into()),
        ("options", (if options.is_empty() { None } else { Some(options) }).into()),
        ("required", required.into()),
        ("sort_order", sort.into()),
    ])
}

/// Các trường đang dùng của một loại nghỉ, theo thứ tự hiển thị.
pub async fn fields_of(db: &platform_core::PgPool, tid: i64) -> Vec<Value> {
    rows(db, "SELECT id, type_id, label, type, options, required, sort_order FROM to_fields WHERE type_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &tb![tid])
        .await
        .unwrap_or_default()
}

pub async fn fields_get(Extension(svc): Svc, AuthUser(_u): AuthUser, Path(tid): Path<i64>) -> Out {
    ok(json!(fields_of(&svc.0, tid).await))
}

async fn load_type(svc: &platform_core::PgPool, tid: i64) -> Result<Value, axum::response::Response> {
    e(one(svc, "SELECT * FROM to_types WHERE id = ? AND deleted_at IS NULL", &tb![tid]).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy loại nghỉ")))
}

pub async fn field_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let t = load_type(&svc.0, tid).await?;
    if fields_of(&svc.0, tid).await.len() >= 20 {
        return Err(into_resp(bad("Mỗi loại nghỉ chỉ khai báo tối đa 20 trường")));
    }
    let mut cols = field_cols(&b, tid).map_err(|m| into_resp(bad(m)))?;
    cols.push(("created_at", now_str().into()));
    let id = e(insert(&svc.0, "to_fields", cols).await)?;
    audit(&svc.0, u.id, "timeoff_field.create", "timeoff_type", Some(tid), &format!("Thêm trường \"{}\" cho loại nghỉ {}", s_of(&b, "label"), s_of(&t, "name"))).await;
    ok(json!({"id": id}))
}

async fn load_field(svc: &platform_core::PgPool, fid: i64) -> Result<Value, axum::response::Response> {
    e(one(svc, "SELECT * FROM to_fields WHERE id = ? AND deleted_at IS NULL", &tb![fid]).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy trường khai báo")))
}

pub async fn field_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(fid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let f = load_field(&svc.0, fid).await?;
    let tid = i_of(&f, "type_id").unwrap_or(0);
    // Không cho đổi trường sang loại nghỉ khác: giá trị đã nhập ở các đơn cũ sẽ lạc chỗ.
    let cols = field_cols(&b, tid).map_err(|m| into_resp(bad(m)))?;
    e(update_by_id(&svc.0, "to_fields", fid, cols).await)?;
    audit(&svc.0, u.id, "timeoff_field.update", "timeoff_type", Some(tid), &format!("Sửa trường khai báo \"{}\"", s_of(&b, "label"))).await;
    ok(json!({"ok": true}))
}

pub async fn field_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(fid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let f = load_field(&svc.0, fid).await?;
    // Xóa mềm: giá trị đã nhập ở các đơn cũ vẫn tra lại được, chỉ không hỏi nữa ở đơn mới.
    e(update_by_id(&svc.0, "to_fields", fid, vec![("deleted_at", now_str().into())]).await)?;
    audit(&svc.0, u.id, "timeoff_field.delete", "timeoff_type", i_of(&f, "type_id"), &format!("Xóa trường khai báo \"{}\"", s_of(&f, "label"))).await;
    ok(json!({"ok": true}))
}

/// Kiểm giá trị người nộp khai, trả về cặp (mã trường, giá trị) để ghi cùng đơn.
/// `vals` là đối tượng `{"<mã trường>": "<giá trị>"}`.
pub async fn check_field_values(db: &platform_core::PgPool, tid: i64, vals: &Value) -> Result<Vec<(i64, String)>, String> {
    let fields = fields_of(db, tid).await;
    let m = vals.as_object();
    if vals.is_null() || vals.as_object().is_some_and(|x| x.is_empty()) {
        // Không khai gì: chỉ chặn nếu loại nghỉ có trường bắt buộc.
        if let Some(f) = fields.iter().find(|f| i_of(f, "required") == Some(1)) {
            return Err(format!("Loại nghỉ này bắt buộc khai “{}”", s_of(f, "label")));
        }
        return Ok(vec![]);
    }
    let Some(m) = m else {
        return Err("Phần khai thêm phải là một đối tượng {mã trường: giá trị}".into());
    };
    for k in m.keys() {
        let id: i64 = k.trim().parse().unwrap_or(0);
        if !fields.iter().any(|f| i_of(f, "id") == Some(id)) {
            return Err("Có trường khai thêm không thuộc loại nghỉ này".into());
        }
    }
    let mut out = vec![];
    for f in &fields {
        let id = i_of(f, "id").unwrap_or(0);
        let label = s_of(f, "label");
        let raw = m.get(&id.to_string()).cloned().unwrap_or(Value::Null);
        let v = match &raw {
            Value::Null => String::new(),
            Value::String(x) => x.trim().to_string(),
            Value::Number(n) => n.to_string(),
            Value::Bool(x) => x.to_string(),
            _ => return Err(format!("Giá trị của “{label}” không hợp lệ")),
        };
        if v.is_empty() {
            if i_of(f, "required") == Some(1) {
                return Err(format!("Bắt buộc khai “{label}”"));
            }
            continue;
        }
        if v.chars().count() > 500 {
            return Err(format!("“{label}” quá dài (tối đa 500 ký tự)"));
        }
        match s_of(f, "type").as_str() {
            "number" => {
                if v.parse::<f64>().map_or(true, |x: f64| !x.is_finite()) {
                    return Err(format!("“{label}” phải là số"));
                }
            }
            "date" => {
                if !valid_date(&v) {
                    return Err(format!("“{label}” phải là ngày dạng YYYY-MM-DD"));
                }
            }
            "select" => {
                let opts = s_of(f, "options");
                if !opts.lines().any(|l| l.trim() == v) {
                    return Err(format!("“{label}” phải chọn trong danh sách đã khai báo"));
                }
            }
            _ => {}
        }
        out.push((id, v));
    }
    Ok(out)
}

/// Phần khai thêm của một đơn, kèm nhãn trường (gồm cả trường đã xóa mềm, để tra lại đơn cũ).
pub async fn field_values_of(db: &platform_core::PgPool, rid: i64) -> Vec<Value> {
    rows(
        db,
        "SELECT f.id, f.label, f.type, v.value FROM to_field_values v JOIN to_fields f ON f.id = v.field_id \
         WHERE v.request_id = ? ORDER BY f.sort_order, f.id",
        &tb![rid],
    )
    .await
    .unwrap_or_default()
}

// ── Bước duyệt của loại nghỉ (dòng 544) ─────────────────────────────────────────────────────
// Phòng HCTH đặt chuỗi bước cho từng loại nghỉ, ví dụ Phụ trách phòng → Lãnh đạo Ban → Giám
// đốc. Bước có thể đặt ngưỡng số ngày: đơn ngắn chỉ qua bước đầu, đơn dài mới đi hết chuỗi.
fn step_cols(b: &Value, tid: i64) -> Result<Vec<(&'static str, B)>, String> {
    let level = {
        let l = s_of(b, "level");
        if l.trim().is_empty() { "head".to_string() } else { l }
    };
    if !STEP_LEVELS.contains(&level.as_str()) {
        return Err("Cấp duyệt của bước không hợp lệ".into());
    }
    let user_id = i_of(b, "user_id").filter(|x| *x != 0);
    if level == "user" && user_id.is_none() {
        return Err("Bước giao cho người duyệt chỉ định thì phải chọn người".into());
    }
    let seq = i_of(b, "seq").ok_or("Thiếu thứ tự bước")?;
    if !(1..=20).contains(&seq) {
        return Err("Thứ tự bước từ 1 đến 20".into());
    }
    let min_days = f_opt(b, "min_days");
    if min_days.is_some_and(|m| !(0.0..=400.0).contains(&m)) {
        return Err("Ngưỡng số ngày của bước từ 0 đến 400".into());
    }
    let note = s_of(b, "note").trim().to_string();
    if note.chars().count() > 500 {
        return Err("Ghi chú của bước tối đa 500 ký tự".into());
    }
    Ok(vec![
        ("type_id", tid.into()),
        ("seq", seq.into()),
        ("user_id", (if level == "user" { user_id } else { None }).into()),
        ("level", level.into()),
        ("min_days", min_days.into()),
        ("note", (if note.is_empty() { None } else { Some(note) }).into()),
    ])
}

/// Các bước đã cấu hình của một loại nghỉ, kèm tên người duyệt chỉ định.
pub async fn steps_of(db: &platform_core::PgPool, tid: i64) -> Vec<Value> {
    rows(
        db,
        "SELECT s.id, s.type_id, s.seq, s.level, s.user_id, s.min_days, s.note, u.full_name AS user_name \
         FROM to_type_steps s LEFT JOIN users u ON u.id = s.user_id \
         WHERE s.type_id = ? AND s.deleted_at IS NULL ORDER BY s.seq, s.id",
        &tb![tid],
    )
    .await
    .unwrap_or_default()
}

pub async fn steps_get(Extension(svc): Svc, AuthUser(_u): AuthUser, Path(tid): Path<i64>) -> Out {
    ok(json!(steps_of(&svc.0, tid).await))
}

pub async fn step_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let t = load_type(&svc.0, tid).await?;
    let cur = steps_of(&svc.0, tid).await;
    if cur.len() >= 20 {
        return Err(into_resp(bad("Mỗi loại nghỉ chỉ đặt tối đa 20 bước duyệt")));
    }
    let mut cols = step_cols(&b, tid).map_err(|m| into_resp(bad(m)))?;
    let seq = i_of(&b, "seq").unwrap_or(0);
    if cur.iter().any(|x| i_of(x, "seq") == Some(seq)) {
        return Err(into_resp(bad(format!("Loại nghỉ này đã có bước thứ {seq}"))));
    }
    cols.push(("created_at", now_str().into()));
    let id = e(insert(&svc.0, "to_type_steps", cols).await)?;
    audit(&svc.0, u.id, "timeoff_step.create", "timeoff_type", Some(tid), &format!("Thêm bước duyệt {seq} cho loại nghỉ {}", s_of(&t, "name"))).await;
    ok(json!({"id": id}))
}

async fn load_step(svc: &platform_core::PgPool, sid: i64) -> Result<Value, axum::response::Response> {
    e(one(svc, "SELECT * FROM to_type_steps WHERE id = ? AND deleted_at IS NULL", &tb![sid]).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy bước duyệt")))
}

pub async fn step_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let st = load_step(&svc.0, sid).await?;
    let tid = i_of(&st, "type_id").unwrap_or(0);
    // Không đổi bước sang loại nghỉ khác, và không trùng thứ tự với bước khác cùng loại.
    let cols = step_cols(&b, tid).map_err(|m| into_resp(bad(m)))?;
    let seq = i_of(&b, "seq").unwrap_or(0);
    if steps_of(&svc.0, tid).await.iter().any(|x| i_of(x, "seq") == Some(seq) && i_of(x, "id") != Some(sid)) {
        return Err(into_resp(bad(format!("Loại nghỉ này đã có bước thứ {seq}"))));
    }
    e(update_by_id(&svc.0, "to_type_steps", sid, cols).await)?;
    audit(&svc.0, u.id, "timeoff_step.update", "timeoff_type", Some(tid), &format!("Sửa bước duyệt {seq}")).await;
    ok(json!({"ok": true}))
}

pub async fn step_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let env = Env::load(&svc.0).await;
    need_manage(&env, &u)?;
    let st = load_step(&svc.0, sid).await?;
    // Xóa mềm: nhật ký bước của các đơn cũ vẫn đọc được.
    e(update_by_id(&svc.0, "to_type_steps", sid, vec![("deleted_at", now_str().into())]).await)?;
    audit(&svc.0, u.id, "timeoff_step.delete", "timeoff_type", i_of(&st, "type_id"), &format!("Xóa bước duyệt {}", i_of(&st, "seq").unwrap_or(0))).await;
    ok(json!({"ok": true}))
}

/// Nhật ký bước duyệt của một đơn: bước nào ai duyệt, lúc nào.
pub async fn request_steps(db: &platform_core::PgPool, rid: i64) -> Vec<Value> {
    rows(
        db,
        "SELECT s.seq, s.level, s.approver_id, s.decision, s.decided_by, s.decided_at, s.note, \
                u.full_name AS approver_name, d.full_name AS decided_by_name \
         FROM to_request_steps s LEFT JOIN users u ON u.id = s.approver_id LEFT JOIN users d ON d.id = s.decided_by \
         WHERE s.request_id = ? ORDER BY s.seq",
        &tb![rid],
    )
    .await
    .unwrap_or_default()
}
