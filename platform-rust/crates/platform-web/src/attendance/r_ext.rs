//! r_ext — API bổ sung đợt 3 của Chấm công (`/api/attendance/*`), khớp `ext-routes.js`:
//! địa điểm + chính sách chấm công, ca mở, không sẵn sàng, khóa phân ca, chấm công hộ, xác nhận bảng công,
//! tổng hợp tháng cho Lương, dữ liệu in bảng công.
//! Kiểm quyền 2 lớp: per-request (`Svc::can_*`/`need_manage`) + per-object (`can_schedule_group`,
//! `can_view_user`, `manages`, người nộp chỉ hủy/xóa của mình).

use super::engine as E;
use super::svc::{bd, cf, fb, fmt_d, in_list, is_one, label_of, map_of, nf, nfd, today, Svc, PERM_MANAGE, PERM_PROXY, PUNCH_MODES};
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::tables_svc::{all, count, now_ts, one, run, vi, vs, P, R};
use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::routing::{delete, get, post, put};
use axum::{Extension, Router};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

type Q = Query<HashMap<String, String>>;

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/attendance/locations", get(loc_list).post(loc_create))
        .route("/api/attendance/locations/{id}", put(loc_update).delete(loc_delete))
        .route("/api/attendance/policies", get(pol_list).post(pol_save))
        .route("/api/attendance/policies/me", get(pol_me))
        .route("/api/attendance/policies/{id}", delete(pol_delete))
        .route("/api/attendance/open-shifts", get(open_list).post(open_create))
        .route("/api/attendance/open-shifts/{id}/cancel", post(open_cancel))
        .route("/api/attendance/open-shifts/{id}/claim", post(open_claim))
        .route("/api/attendance/open-claims/{id}/approve", post(claim_approve))
        .route("/api/attendance/open-claims/{id}/reject", post(claim_reject))
        .route("/api/attendance/open-claims/{id}/cancel", post(claim_cancel))
        .route("/api/attendance/unavailability", get(un_list).post(un_create))
        .route("/api/attendance/unavailability/{id}", delete(un_delete))
        .route("/api/attendance/schedule-locks", get(lock_list).post(lock_create))
        .route("/api/attendance/schedule-locks/{id}", delete(lock_delete))
        .route("/api/attendance/proxy-punch", post(proxy_punch))
        .route("/api/attendance/proxy-punches", get(proxy_list))
        .route("/api/attendance/confirmation", get(conf_mine).post(conf_save))
        .route("/api/attendance/confirmations", get(conf_list))
        .route("/api/attendance/confirmations/remind", post(conf_remind))
        .route("/api/attendance/confirmations/{uid}/respond", post(conf_respond))
        .route("/api/attendance/month-summary", get(month_summary))
        .route("/api/attendance/timesheet/print", get(ts_print))
}

// ── validate thủ công (theo schema Node) ───────────────────────────────────────────────────
fn body_of(b: &Bytes) -> Value {
    serde_json::from_slice::<Value>(b).ok().filter(|v| v.is_object()).unwrap_or_else(|| json!({}))
}
fn present<'a>(b: &'a Value, k: &str) -> Option<&'a Value> {
    match b.get(k) {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s.trim().is_empty() => None,
        Some(v) => Some(v),
    }
}
fn g_str(b: &Value, k: &str, label: &str, max: usize, required: bool) -> R<Option<String>> {
    match present(b, k) {
        None => {
            if required {
                bd(format!("{label} là bắt buộc"))
            } else {
                Ok(None)
            }
        }
        Some(v) => {
            let s = match v {
                Value::String(s) => s.trim().to_string(),
                Value::Number(n) => n.to_string(),
                _ => return bd(format!("{label} phải là chuỗi")),
            };
            if s.chars().count() > max {
                return bd(format!("{label} tối đa {max} ký tự"));
            }
            Ok(Some(s))
        }
    }
}
fn g_num(b: &Value, k: &str, label: &str, required: bool, min: f64, max: f64) -> R<Option<f64>> {
    match present(b, k) {
        None => {
            if required {
                bd(format!("{label} là bắt buộc"))
            } else {
                Ok(None)
            }
        }
        Some(v) => {
            let n = match v {
                Value::Number(n) => n.as_f64(),
                Value::String(s) => s.trim().parse::<f64>().ok(),
                _ => None,
            };
            match n {
                None => bd(format!("{label} phải là số")),
                Some(n) if n < min || n > max => bd(format!("{label} phải từ {min} đến {max}")),
                Some(n) => Ok(Some(n)),
            }
        }
    }
}
fn g_int(b: &Value, k: &str, label: &str, required: bool, min: i64, max: i64) -> R<Option<i64>> {
    match g_num(b, k, label, required, min as f64, max as f64)? {
        None => Ok(None),
        Some(n) if n.fract() != 0.0 => bd(format!("{label} phải là số nguyên")),
        Some(n) => Ok(Some(n as i64)),
    }
}
fn g_date(b: &Value, k: &str, label: &str, required: bool) -> R<Option<String>> {
    let s = g_str(b, k, label, 10, required)?;
    match s {
        Some(s) if !E::is_date(&s) => bd(format!("{label} không hợp lệ (YYYY-MM-DD)")),
        s => Ok(s),
    }
}
fn g_hm(b: &Value, k: &str, label: &str) -> R<Option<String>> {
    let s = g_str(b, k, label, 5, false)?;
    match s {
        Some(s) if !E::is_hm(&s) => bd(format!("{label} không hợp lệ (HH:MM)")),
        s => Ok(s),
    }
}
fn is_ym(s: &str) -> bool {
    s.len() == 7 && s.bytes().enumerate().all(|(i, c)| if i == 4 { c == b'-' } else { c.is_ascii_digit() })
}
fn g_month(b: &Value, k: &str) -> R<String> {
    match g_str(b, k, "Tháng", 7, true)? {
        Some(s) if is_ym(&s) => Ok(s),
        _ => bd("Tháng không hợp lệ (YYYY-MM)"),
    }
}
fn g_ids(b: &Value, k: &str, label: &str, required: bool) -> R<Option<Vec<i64>>> {
    match present(b, k) {
        None => {
            if required {
                bd(format!("{label} là bắt buộc"))
            } else {
                Ok(None)
            }
        }
        Some(Value::Array(a)) => {
            let mut out = vec![];
            for x in a {
                match x.as_f64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())) {
                    Some(n) if n.fract() == 0.0 => out.push(n as i64),
                    _ => return bd(format!("{label} phải gồm các số nguyên")),
                }
            }
            Ok(Some(out))
        }
        Some(_) => bd(format!("{label} phải là danh sách")),
    }
}
fn pid(s: &str, msg: &str) -> R<i64> {
    match s.parse::<i64>() {
        Ok(n) => Ok(n),
        Err(_) => nfd(msg),
    }
}
fn qi(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|s| s.trim().parse::<i64>().ok()).filter(|x| *x != 0)
}
fn qs<'a>(q: &'a HashMap<String, String>, k: &str) -> Option<&'a str> {
    q.get(k).map(String::as_str)
}
fn month_label(m: &str) -> String {
    format!("{}/{}", &m[5..7], &m[0..4])
}
fn j_opt(o: Option<String>) -> P {
    o.map_or(P::N, P::S)
}

/// Phòng và các phòng con.
async fn descendants(svc: &Svc, root: i64) -> HashSet<i64> {
    let rows = all(&svc.db, "SELECT id, parent_id FROM departments", &[]).await;
    let mut set: HashSet<i64> = HashSet::from([root]);
    loop {
        let before = set.len();
        for r in &rows {
            if nf(r, "parent_id").is_some_and(|p| set.contains(&p)) {
                set.insert(vi(r, "id"));
            }
        }
        if set.len() == before {
            return set;
        }
    }
}
async fn org_setting(svc: &Svc, key: &str, def: &str) -> String {
    match svc.raw_setting(key).await {
        Some(s) => match serde_json::from_str::<Value>(&s) {
            Ok(Value::String(v)) if !v.is_empty() => v,
            Ok(Value::String(_)) | Ok(Value::Null) | Ok(Value::Number(_)) | Ok(Value::Bool(_)) => def.to_string(),
            _ if !s.is_empty() => s,
            _ => def.to_string(),
        },
        None => def.to_string(),
    }
}

// ══════════════════════════════════════════════════════════════ ĐỊA ĐIỂM CHẤM CÔNG
async fn loc_list(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    ok(json!(svc.locations(qs(&q, "all") != Some("1") || !Svc::can_manage(&u)).await))
}

fn bool_i(v: &Value) -> i64 {
    match v {
        Value::Bool(b) => *b as i64,
        Value::Number(n) => (n.as_f64().unwrap_or(0.0) != 0.0) as i64,
        Value::String(s) => (!matches!(s.trim(), "" | "0" | "false")) as i64,
        _ => 1,
    }
}
/// Cột địa điểm: `partial` (PUT) chỉ lấy khóa có mặt trong body.
fn loc_cols(b: &Value, partial: bool) -> R<Vec<(&'static str, P)>> {
    let mut cols: Vec<(&'static str, P)> = vec![];
    let has = |k: &str| b.get(k).is_some();
    if !partial || has("name") {
        cols.push(("name", P::S(g_str(b, "name", "Tên địa điểm", 200, true)?.unwrap_or_default())));
    }
    if has("address") {
        cols.push(("address", j_opt(g_str(b, "address", "address", 500, false)?)));
    }
    if !partial || has("lat") {
        cols.push(("lat", P::R(g_num(b, "lat", "Vĩ độ", true, -90.0, 90.0)?.unwrap_or(0.0))));
    }
    if !partial || has("lng") {
        cols.push(("lng", P::R(g_num(b, "lng", "Kinh độ", true, -180.0, 180.0)?.unwrap_or(0.0))));
    }
    if !partial || has("radius") {
        cols.push(("radius", P::I(g_int(b, "radius", "Bán kính (m)", true, 10, 5000)?.unwrap_or(0))));
    }
    if has("note") {
        cols.push(("note", j_opt(g_str(b, "note", "note", 1000, false)?)));
    }
    if has("active") && !b["active"].is_null() {
        cols.push(("active", P::I(bool_i(&b["active"]))));
    } else if !partial {
        cols.push(("active", P::I(1)));
    }
    Ok(cols)
}
fn col_s(cols: &[(&'static str, P)], k: &str) -> String {
    match cols.iter().find(|c| c.0 == k) {
        Some((_, P::S(s))) => s.clone(),
        _ => String::new(),
    }
}

async fn loc_create(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let b = body_of(&bytes);
    let mut cols = loc_cols(&b, false)?;
    let name = col_s(&cols, "name");
    let radius = b.get("radius").map_or(0, |v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).unwrap_or(0));
    let t = now_ts();
    cols.extend([("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]);
    let id = svc.insert("att_locations", cols).await?;
    svc.audit(u.id, "attendance.location.create", "attendance_location", Some(id), &format!("Thêm địa điểm chấm công “{name}” (bán kính {radius} m)")).await;
    ok(json!({ "id": id }))
}
async fn loc_update(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let id = pid(&id, "Không tìm thấy địa điểm")?;
    let Some(l) = one(&svc.db, "SELECT * FROM att_locations WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nfd("Không tìm thấy địa điểm") };
    let b = body_of(&bytes);
    let mut cols = loc_cols(&b, true)?;
    let name = col_s(&cols, "name");
    cols.push(("updated_at", P::S(now_ts())));
    svc.update("att_locations", id, cols).await?;
    let shown = if name.is_empty() { vs(&l, "name") } else { name };
    svc.audit(u.id, "attendance.location.update", "attendance_location", Some(id), &format!("Sửa địa điểm chấm công “{shown}”")).await;
    ok(json!({ "ok": true }))
}
async fn loc_delete(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let id = pid(&id, "Không tìm thấy địa điểm")?;
    let Some(l) = one(&svc.db, "SELECT * FROM att_locations WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nfd("Không tìm thấy địa điểm") };
    let t = now_ts();
    svc.update("att_locations", id, vec![("deleted_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
    svc.audit(u.id, "attendance.location.delete", "attendance_location", Some(id), &format!("Xóa địa điểm chấm công “{}”", vs(&l, "name"))).await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════ CHÍNH SÁCH CHẤM CÔNG
async fn pol_out(svc: &Svc, mut p: Value) -> Value {
    let ids = match serde_json::from_str::<Value>(&vs(&p, "location_ids")) {
        Ok(v) if v.is_array() => v,
        _ => json!([]),
    };
    let mode = vs(&p, "mode");
    let tid = vi(&p, "target_id");
    let target = if vs(&p, "scope") == "user" {
        svc.name_of(Some(tid)).await
    } else {
        match svc.get_group(tid).await {
            Some(g) => vs(&g, "name"),
            None => format!("Nhóm #{tid}"),
        }
    };
    let label = label_of(PUNCH_MODES, &mode);
    p["location_ids"] = ids;
    p["mode_label"] = json!(if label.is_empty() { mode.as_str() } else { label });
    p["target_name"] = json!(target);
    p
}
async fn pol_list(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser) -> Out {
    Svc::need_manage(&u)?;
    let mut rows = vec![];
    for p in all(&svc.db, "SELECT * FROM att_punch_policies WHERE deleted_at IS NULL ORDER BY scope, id", &[]).await {
        rows.push(pol_out(&svc, p).await);
    }
    ok(json!({ "default_mode": svc.setting("punch_mode").await, "modes": map_of(PUNCH_MODES), "rows": rows }))
}
async fn pol_me(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let uid = match qi(&q, "user_id") {
        Some(x) if svc.can_view_user(&u, x).await => x,
        _ => u.id,
    };
    ok(svc.policy_for(uid).await)
}
async fn pol_save(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let b = body_of(&bytes);
    let scope = g_str(&b, "scope", "Phạm vi áp dụng", 10, true)?.unwrap_or_default();
    if scope != "group" && scope != "user" {
        return bd("Phạm vi áp dụng không hợp lệ");
    }
    let target = g_int(&b, "target_id", "Nhóm / nhân sự", true, i64::MIN / 2, i64::MAX / 2)?.unwrap_or(0);
    let mode = g_str(&b, "mode", "Cách kiểm tra", 20, true)?.unwrap_or_default();
    if label_of(PUNCH_MODES, &mode).is_empty() {
        return bd("Cách kiểm tra không hợp lệ");
    }
    let loc_in = g_ids(&b, "location_ids", "location_ids", false)?.unwrap_or_default();
    let note = g_str(&b, "note", "note", 500, false)?;
    if scope == "group" && svc.get_group(target).await.is_none() {
        return bd("Không tìm thấy nhóm phân ca");
    }
    if scope == "user" && svc.user_info(target).await.is_none() {
        return bd("Không tìm thấy nhân sự");
    }
    let mut locs: Vec<i64> = vec![];
    for id in loc_in {
        if count(&svc.db, "SELECT 1 FROM att_locations WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0 {
            locs.push(id);
        }
    }
    if matches!(mode.as_str(), "gps" | "ip_or_gps" | "ip_and_gps") && svc.locations(true).await.is_empty() {
        return bd("Chưa có địa điểm chấm công nào; khai báo địa điểm trước khi áp dụng chấm công theo vị trí");
    }
    let locs_json = serde_json::to_string(&locs).unwrap_or_else(|_| "[]".into());
    let t = now_ts();
    let ex = one(&svc.db, "SELECT * FROM att_punch_policies WHERE deleted_at IS NULL AND scope = ? AND target_id = ?", &[P::S(scope.clone()), P::I(target)]).await;
    let id = match ex {
        Some(e) => {
            svc.update("att_punch_policies", vi(&e, "id"), vec![("mode", P::S(mode.clone())), ("location_ids", P::S(locs_json)), ("note", j_opt(note)), ("updated_at", P::S(t))]).await?;
            vi(&e, "id")
        }
        None => {
            svc.insert("att_punch_policies", vec![("scope", P::S(scope.clone())), ("target_id", P::I(target)), ("mode", P::S(mode.clone())), ("location_ids", P::S(locs_json)),
                ("note", j_opt(note)), ("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?
        }
    };
    let p = match one(&svc.db, "SELECT * FROM att_punch_policies WHERE id = ?", &[P::I(id)]).await {
        Some(r) => pol_out(&svc, r).await,
        None => json!({}),
    };
    svc.audit(u.id, "attendance.policy.save", "attendance_policy", Some(id),
        &format!("Áp dụng chấm công “{}” cho {} {}", vs(&p, "mode_label"), if scope == "user" { "nhân sự" } else { "nhóm" }, vs(&p, "target_name"))).await;
    ok(json!({ "id": id }))
}
async fn pol_delete(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let id = pid(&id, "Không tìm thấy chính sách")?;
    let Some(p) = one(&svc.db, "SELECT * FROM att_punch_policies WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nfd("Không tìm thấy chính sách") };
    let t = now_ts();
    svc.update("att_punch_policies", id, vec![("deleted_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
    let name = vs(&pol_out(&svc, p).await, "target_name");
    svc.audit(u.id, "attendance.policy.delete", "attendance_policy", Some(id), &format!("Bỏ chính sách chấm công riêng của {name} (về mặc định)")).await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════ CA MỞ
async fn open_row(svc: &Svc, id: i64) -> Option<Value> {
    one(&svc.db, "SELECT o.*, g.name AS group_name, g.manager_id, s.code AS shift_code, s.name AS shift_name, s.start_time, s.end_time \
        FROM att_open_shifts o JOIN att_groups g ON g.id = o.group_id LEFT JOIN att_shifts s ON s.id = o.shift_id WHERE o.id = ? AND o.deleted_at IS NULL", &[P::I(id)]).await
}
async fn claims_of(svc: &Svc, oid: i64) -> Vec<Value> {
    all(&svc.db, "SELECT c.*, u.full_name FROM att_open_claims c JOIN users u ON u.id = c.user_id WHERE c.open_id = ? ORDER BY c.id", &[P::I(oid)]).await
}
async fn cell_of(svc: &Svc, uid: i64, date: &str) -> Option<Value> {
    one(&svc.db, "SELECT * FROM att_schedules WHERE user_id = ? AND date = ? AND deleted_at IS NULL", &[P::I(uid), P::S(date.into())]).await
}
async fn claim_row(svc: &Svc, id: i64) -> Option<Value> {
    one(&svc.db, "SELECT c.*, u.full_name FROM att_open_claims c JOIN users u ON u.id = c.user_id WHERE c.id = ?", &[P::I(id)]).await
}

/// Danh sách ca mở trong tháng: thành viên thấy ca mở của nhóm mình; người phân ca thấy kèm đăng ký.
async fn open_list(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let (_, from, to) = Svc::month_range(qs(&q, "month"));
    let gid = qi(&q, "group_id");
    let groups: Vec<Value> = svc.visible_groups(&u).await.into_iter().filter(|g| gid.is_none_or(|x| vi(g, "id") == x)).collect();
    if groups.is_empty() {
        return ok(json!([]));
    }
    let ids: Vec<i64> = groups.iter().map(|g| vi(g, "id")).collect();
    let mut ps = vec![P::S(from), P::S(to)];
    ps.extend(ids.iter().map(|i| P::I(*i)));
    let rows = all(&svc.db, &format!("SELECT o.*, g.name AS group_name, s.code AS shift_code, s.name AS shift_name, s.start_time, s.end_time, s.color AS shift_color \
        FROM att_open_shifts o JOIN att_groups g ON g.id = o.group_id LEFT JOIN att_shifts s ON s.id = o.shift_id \
        WHERE o.deleted_at IS NULL AND o.status <> 'cancelled' AND o.date BETWEEN ? AND ? AND o.group_id IN ({}) ORDER BY o.date, o.id", in_list(&ids)), &ps).await;
    let t = today();
    let mut out = vec![];
    for mut o in rows {
        let Some(g) = groups.iter().find(|g| vi(g, "id") == vi(&o, "group_id")) else { continue };
        let can_sched = svc.can_schedule_group(&u, g).await;
        let claims = claims_of(&svc, vi(&o, "id")).await;
        let mine = claims.iter().filter(|c| vi(c, "user_id") == u.id).next_back();
        let approved = claims.iter().filter(|c| vs(c, "status") == "approved").count();
        let members = svc.group_members(vi(&o, "group_id")).await;
        let can_claim = vs(&o, "status") == "open" && vs(&o, "date") >= t && members.contains(&u.id) && mine.is_none_or(|c| matches!(vs(c, "status").as_str(), "rejected" | "cancelled"));
        o["approved_count"] = json!(approved);
        o["can_schedule"] = json!(can_sched);
        o["my_claim"] = mine.map_or(Value::Null, |c| json!({ "id": c["id"], "status": c["status"] }));
        o["claims"] = if can_sched {
            json!(claims)
        } else {
            json!(claims.iter().filter(|c| vs(c, "status") == "approved").map(|c| json!({ "id": c["id"], "user_id": c["user_id"], "full_name": c["full_name"], "status": c["status"] })).collect::<Vec<_>>())
        };
        o["can_claim"] = json!(can_claim);
        out.push(o);
    }
    ok(json!(out))
}
async fn open_create(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let b = body_of(&bytes);
    let gid = g_int(&b, "group_id", "Nhóm", true, i64::MIN / 2, i64::MAX / 2)?.unwrap_or(0);
    let date = g_date(&b, "date", "Ngày", true)?.unwrap_or_default();
    let shift_id = g_int(&b, "shift_id", "Ca", true, i64::MIN / 2, i64::MAX / 2)?.unwrap_or(0);
    let slots = g_int(&b, "slots", "Số người cần", false, 1, 50)?;
    let note = g_str(&b, "note", "note", 500, false)?;
    let Some(g) = svc.get_group(gid).await else { return nfd("Không tìm thấy nhóm phân ca") };
    if !svc.can_schedule_group(&u, &g).await {
        return fb("Bạn không phụ trách phân ca nhóm này");
    }
    let s = match svc.get_shift(shift_id).await {
        Some(s) if is_one(&s, "active") => s,
        _ => return bd("Ca làm việc không hợp lệ hoặc đã ngừng sử dụng"),
    };
    if date < today() {
        return bd("Chỉ đăng ca mở cho ngày từ hôm nay trở đi");
    }
    svc.assert_open(&date, "đăng ca mở").await?;
    svc.assert_schedule_open(&date, Some(vi(&g, "id")), "đăng ca mở").await?;
    let n = slots.unwrap_or(1);
    let t = now_ts();
    let id = svc.insert("att_open_shifts", vec![("group_id", P::I(vi(&g, "id"))), ("date", P::S(date.clone())), ("shift_id", P::I(vi(&s, "id"))), ("slots", P::I(n)), ("note", j_opt(note.clone())),
        ("status", P::S("open".into())), ("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
    svc.hist("open_shift", id, Some(u.id), "create", &format!("đăng ca mở {} ngày {} ({n} người)", vs(&s, "code"), fmt_d(&date))).await;
    let mem: Vec<i64> = svc.group_members(vi(&g, "id")).await.into_iter().filter(|x| *x != u.id).collect();
    if !mem.is_empty() {
        let to: Vec<Option<i64>> = mem.iter().map(|x| Some(*x)).collect();
        svc.notify(&to, "attendance.open_shift", &format!("Ca mở ngày {}: {} ({}–{})", fmt_d(&date), vs(&s, "name"), vs(&s, "start_time"), vs(&s, "end_time")),
            &format!("{}, cần {n} người. {}", vs(&g, "name"), note.clone().unwrap_or_else(|| "Bấm để đăng ký nhận ca.".into())),
            &format!("/attendance/schedule?group_id={}&month={}", vi(&g, "id"), &date[..7]), u.id).await;
    }
    svc.audit(u.id, "attendance.open_shift.create", "attendance_group", Some(vi(&g, "id")), &format!("Đăng ca mở {} ngày {} nhóm “{}” ({n} người)", vs(&s, "code"), fmt_d(&date), vs(&g, "name"))).await;
    ok(json!({ "id": id, "notified": mem.len() }))
}
async fn open_cancel(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy ca mở")?;
    let Some(o) = open_row(&svc, id).await else { return nfd("Không tìm thấy ca mở") };
    let gid = vi(&o, "group_id");
    let allowed = match svc.get_group(gid).await {
        Some(g) => svc.can_schedule_group(&u, &g).await,
        None => false,
    };
    if !allowed {
        return fb("Bạn không phụ trách phân ca nhóm này");
    }
    if vs(&o, "status") != "open" {
        return bd("Ca mở đã kết thúc");
    }
    let t = now_ts();
    svc.update("att_open_shifts", id, vec![("status", P::S("cancelled".into())), ("updated_at", P::S(t.clone()))]).await?;
    run(&svc.db, "UPDATE att_open_claims SET status = 'cancelled', updated_at = ? WHERE open_id = ? AND status = 'pending'", &[P::S(t), P::I(id)]).await?;
    let pend: Vec<Option<i64>> = claims_of(&svc, id).await.iter().filter(|c| vs(c, "status") == "cancelled").map(|c| Some(vi(c, "user_id"))).collect();
    if !pend.is_empty() {
        svc.notify(&pend, "attendance.open_shift", &format!("Ca mở ngày {} đã hủy", fmt_d(&vs(&o, "date"))), &format!("{}, {}", vs(&o, "shift_name"), vs(&o, "group_name")), "/attendance/schedule", u.id).await;
    }
    svc.audit(u.id, "attendance.open_shift.cancel", "attendance_group", Some(gid), &format!("Hủy ca mở {} ngày {}", vs(&o, "shift_code"), fmt_d(&vs(&o, "date")))).await;
    ok(json!({ "ok": true }))
}
async fn open_claim(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy ca mở")?;
    let Some(o) = open_row(&svc, id).await else { return nfd("Không tìm thấy ca mở") };
    let (gid, date) = (vi(&o, "group_id"), vs(&o, "date"));
    if vs(&o, "status") != "open" {
        return bd("Ca mở đã đủ người hoặc đã hủy");
    }
    if !svc.group_members(gid).await.contains(&u.id) {
        return fb("Chỉ thành viên nhóm được đăng ký ca mở");
    }
    if date < today() {
        return bd("Ca mở đã qua");
    }
    let note = g_str(&body_of(&bytes), "note", "note", 500, false)?;
    svc.assert_open(&date, "đăng ký ca").await?;
    svc.assert_schedule_open(&date, Some(gid), "đăng ký ca").await?;
    if count(&svc.db, "SELECT 1 FROM att_open_claims WHERE open_id = ? AND user_id = ? AND status IN ('pending','approved')", &[P::I(id), P::I(u.id)]).await > 0 {
        return cf("Bạn đã đăng ký ca mở này");
    }
    if let Some(cell) = cell_of(&svc, u.id, &date).await {
        if nf(&cell, "shift_id").is_some_and(|s| s != 0) {
            return bd(format!("Bạn đã có ca ngày {}; không đăng ký thêm ca mở cùng ngày", fmt_d(&date)));
        }
    }
    if !svc.unavailable_in(&[u.id], &date, &date).await.is_empty() {
        return bd(format!("Bạn đã khai báo không sẵn sàng ngày {}; xóa khai báo trước khi đăng ký ca", fmt_d(&date)));
    }
    let t = now_ts();
    let cid = svc.insert("att_open_claims", vec![("open_id", P::I(id)), ("user_id", P::I(u.id)), ("note", j_opt(note.clone())), ("status", P::S("pending".into())), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
    svc.hist("open_shift", id, Some(u.id), "claim", &format!("đăng ký nhận ca{}", note.as_ref().map_or(String::new(), |n| format!(": {n}")))).await;
    let approvers = [nf(&o, "manager_id"), nf(&o, "created_by")].map(|x| x.filter(|v| *v != 0));
    svc.notify(&approvers, "attendance.open_shift", &format!("{} đăng ký ca mở ngày {}", svc.name_of(Some(u.id)).await, fmt_d(&date)),
        &format!("{} ({}–{}), {}", vs(&o, "shift_name"), vs(&o, "start_time"), vs(&o, "end_time"), vs(&o, "group_name")),
        &format!("/attendance/schedule?group_id={gid}&month={}", &date[..7]), u.id).await;
    svc.audit(u.id, "attendance.open_shift.claim", "attendance_group", Some(gid), &format!("Đăng ký ca mở {} ngày {}", vs(&o, "shift_code"), fmt_d(&date))).await;
    ok(json!({ "id": cid }))
}
async fn claim_approve(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy đăng ký")?;
    let Some(c) = claim_row(&svc, id).await else { return nfd("Không tìm thấy đăng ký") };
    let Some(o) = open_row(&svc, vi(&c, "open_id")).await else { return nfd("Không tìm thấy ca mở") };
    let (gid, date, oid) = (vi(&o, "group_id"), vs(&o, "date"), vi(&o, "id"));
    let allowed = match svc.get_group(gid).await {
        Some(g) => svc.can_schedule_group(&u, &g).await,
        None => false,
    };
    if !allowed {
        return fb("Chỉ người phụ trách phân ca nhóm được chấp nhận");
    }
    if vs(&c, "status") != "pending" {
        return bd("Đăng ký không ở trạng thái chờ");
    }
    if vs(&o, "status") != "open" {
        return bd("Ca mở đã đủ người hoặc đã hủy");
    }
    let note = g_str(&body_of(&bytes), "note", "note", 500, false)?;
    svc.assert_open(&date, "phân ca").await?;
    svc.assert_schedule_open(&date, Some(gid), "phân ca").await?;
    let cuid = vi(&c, "user_id");
    let cell = cell_of(&svc, cuid, &date).await;
    if cell.as_ref().is_some_and(|x| nf(x, "shift_id").is_some_and(|s| s != 0)) {
        return bd(format!("{} đã có ca ngày {}", vs(&c, "full_name"), fmt_d(&date)));
    }
    let t = now_ts();
    run(&svc.db, "UPDATE att_open_claims SET status = 'approved', decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?",
        &[P::I(u.id), P::S(t.clone()), j_opt(note), P::S(t.clone()), P::I(id)]).await?;
    let note_s = format!("Ca mở #{oid}");
    let shift_id = vi(&o, "shift_id");
    match cell {
        Some(cl) => {
            svc.update("att_schedules", vi(&cl, "id"), vec![("shift_id", P::I(shift_id)), ("is_off", P::I(0)), ("status", P::S("published".into())), ("group_id", P::I(gid)),
                ("note", P::S(note_s)), ("published_at", P::S(t.clone())), ("published_by", P::I(u.id)), ("updated_at", P::S(t.clone()))]).await?;
        }
        None => {
            svc.insert("att_schedules", vec![("user_id", P::I(cuid)), ("date", P::S(date.clone())), ("shift_id", P::I(shift_id)), ("is_off", P::I(0)), ("group_id", P::I(gid)),
                ("status", P::S("published".into())), ("note", P::S(note_s)), ("published_at", P::S(t.clone())), ("published_by", P::I(u.id)), ("created_by", P::I(u.id)),
                ("created_at", P::S(t.clone())), ("updated_at", P::S(t.clone()))]).await?;
        }
    }
    let n = count(&svc.db, "SELECT COUNT(*) FROM att_open_claims WHERE open_id = ? AND status = 'approved'", &[P::I(oid)]).await;
    let filled = n >= vi(&o, "slots");
    if filled {
        svc.update("att_open_shifts", oid, vec![("status", P::S("filled".into())), ("updated_at", P::S(t.clone()))]).await?;
        run(&svc.db, "UPDATE att_open_claims SET status = 'rejected', decision_note = 'Ca đã đủ người', decided_by = ?, decided_at = ?, updated_at = ? WHERE open_id = ? AND status = 'pending'",
            &[P::I(u.id), P::S(t.clone()), P::S(t), P::I(oid)]).await?;
    }
    svc.hist("open_shift", oid, Some(u.id), "approve", &format!("chấp nhận {} nhận ca{}", vs(&c, "full_name"), if filled { "; ca đã đủ người" } else { "" })).await;
    svc.notify(&[Some(cuid)], "attendance.open_shift", &format!("Bạn được nhận ca {} ngày {}", vs(&o, "shift_code"), fmt_d(&date)),
        &format!("{} ({}–{}), {}", vs(&o, "shift_name"), vs(&o, "start_time"), vs(&o, "end_time"), vs(&o, "group_name")), &format!("/attendance?month={}", &date[..7]), u.id).await;
    svc.audit(u.id, "attendance.open_shift.approve", "attendance_group", Some(gid), &format!("Chấp nhận {} nhận ca mở {} ngày {}", vs(&c, "full_name"), vs(&o, "shift_code"), fmt_d(&date))).await;
    ok(json!({ "ok": true, "filled": filled }))
}
async fn claim_reject(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy đăng ký")?;
    let Some(c) = claim_row(&svc, id).await else { return nfd("Không tìm thấy đăng ký") };
    let o = open_row(&svc, vi(&c, "open_id")).await;
    let allowed = match &o {
        Some(o) => match svc.get_group(vi(o, "group_id")).await {
            Some(g) => svc.can_schedule_group(&u, &g).await,
            None => false,
        },
        None => false,
    };
    let Some(o) = o.filter(|_| allowed) else { return fb("Chỉ người phụ trách phân ca nhóm được từ chối") };
    if vs(&c, "status") != "pending" {
        return bd("Đăng ký không ở trạng thái chờ");
    }
    let reason = g_str(&body_of(&bytes), "reason", "Lý do", 500, true)?.unwrap_or_default();
    let t = now_ts();
    run(&svc.db, "UPDATE att_open_claims SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?",
        &[P::I(u.id), P::S(t.clone()), P::S(reason.clone()), P::S(t), P::I(id)]).await?;
    let (oid, gid, date) = (vi(&o, "id"), vi(&o, "group_id"), vs(&o, "date"));
    svc.hist("open_shift", oid, Some(u.id), "reject", &format!("không nhận {}: {reason}", vs(&c, "full_name"))).await;
    svc.notify(&[Some(vi(&c, "user_id"))], "attendance.open_shift", &format!("Đăng ký ca mở ngày {} không được chấp nhận", fmt_d(&date)), &reason, &format!("/attendance/schedule?group_id={gid}"), u.id).await;
    svc.audit(u.id, "attendance.open_shift.reject", "attendance_group", Some(gid), &format!("Không chấp nhận {} nhận ca mở ngày {}: {reason}", vs(&c, "full_name"), fmt_d(&date))).await;
    ok(json!({ "ok": true }))
}
async fn claim_cancel(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy đăng ký")?;
    let c = claim_row(&svc, id).await.filter(|c| vi(c, "user_id") == u.id);
    let Some(c) = c else { return fb("Chỉ người đăng ký được hủy") };
    if vs(&c, "status") != "pending" {
        return bd("Chỉ hủy được đăng ký đang chờ");
    }
    run(&svc.db, "UPDATE att_open_claims SET status = 'cancelled', updated_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(id)]).await?;
    svc.hist("open_shift", vi(&c, "open_id"), Some(u.id), "cancel", "hủy đăng ký nhận ca").await;
    svc.audit(u.id, "attendance.open_shift.unclaim", "attendance_open_claim", Some(id), "Hủy đăng ký ca mở").await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════ KHÔNG SẴN SÀNG
async fn un_list(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let uid = qi(&q, "user_id").unwrap_or(u.id);
    if !svc.can_view_user(&u, uid).await {
        return fb("Bạn không có quyền xem khai báo của người này");
    }
    let from = qs(&q, "from").filter(|s| E::is_date(s)).map_or_else(|| E::add_days(&today(), -31), String::from);
    let to = qs(&q, "to").filter(|s| E::is_date(s)).map_or_else(|| E::add_days(&today(), 366), String::from);
    ok(json!(svc.unavailable_in(&[uid], &from, &to).await))
}
async fn un_create(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let b = body_of(&bytes);
    let from = g_date(&b, "from_date", "Từ ngày", true)?.unwrap_or_default();
    let to_in = g_date(&b, "to_date", "Đến ngày", false)?;
    let ft = g_hm(&b, "from_time", "Từ giờ")?;
    let tt = g_hm(&b, "to_time", "Đến giờ")?;
    let reason = g_str(&b, "reason", "reason", 500, false)?;
    let to = to_in.unwrap_or_else(|| from.clone());
    if to < from {
        return bd("Đến ngày phải sau hoặc bằng từ ngày");
    }
    if from < today() {
        return bd("Chỉ khai báo không sẵn sàng từ hôm nay trở đi");
    }
    if E::day_index(&to) - E::day_index(&from) > 92 {
        return bd("Mỗi lần khai báo tối đa 93 ngày");
    }
    if ft.is_some() != tt.is_some() {
        return bd("Nhập đủ từ giờ và đến giờ (hoặc để trống cả hai nếu không sẵn sàng cả ngày)");
    }
    if let (Some(a), Some(z)) = (&ft, &tt) {
        if z <= a {
            return bd("Đến giờ phải sau từ giờ");
        }
    }
    let id = svc.insert("att_unavailability", vec![("user_id", P::I(u.id)), ("from_date", P::S(from.clone())), ("to_date", P::S(to.clone())), ("from_time", j_opt(ft)), ("to_time", j_opt(tt)),
        ("reason", j_opt(reason.clone())), ("created_by", P::I(u.id)), ("created_at", P::S(now_ts()))]).await?;
    let mgr: Vec<Option<i64>> = all(&svc.db, "SELECT DISTINCT g.manager_id FROM att_groups g JOIN att_group_members m ON m.group_id = g.id WHERE m.user_id = ? AND g.deleted_at IS NULL AND g.manager_id IS NOT NULL", &[P::I(u.id)]).await
        .iter().map(|x| nf(x, "manager_id")).filter(|x| *x != Some(u.id)).collect();
    if !mgr.is_empty() {
        let when = if from == to { format!("ngày {}", fmt_d(&to)) } else { format!("từ {} đến {}", fmt_d(&from), fmt_d(&to)) };
        svc.notify(&mgr, "attendance.unavailable", &format!("{} khai báo không sẵn sàng {when}", svc.name_of(Some(u.id)).await), &reason.unwrap_or_default(), "/attendance/schedule", u.id).await;
    }
    svc.audit(u.id, "attendance.unavailable.create", "attendance_unavailability", Some(id), &format!("Khai báo không sẵn sàng {} đến {}", fmt_d(&from), fmt_d(&to))).await;
    ok(json!({ "id": id }))
}
async fn un_delete(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy khai báo")?;
    let Some(r) = one(&svc.db, "SELECT * FROM att_unavailability WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nfd("Không tìm thấy khai báo") };
    if vi(&r, "user_id") != u.id && !Svc::can_manage(&u) {
        return fb("Chỉ người khai báo được xóa");
    }
    svc.update("att_unavailability", id, vec![("deleted_at", P::S(now_ts()))]).await?;
    svc.audit(u.id, "attendance.unavailable.delete", "attendance_unavailability", Some(id), &format!("Xóa khai báo không sẵn sàng {} đến {}", fmt_d(&vs(&r, "from_date")), fmt_d(&vs(&r, "to_date")))).await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════ KHÓA PHÂN CA THEO KHOẢNG NGÀY
async fn lock_list(Extension(svc): Extension<Svc>, AuthUser(_u): AuthUser, Query(q): Q) -> Out {
    let gid = qi(&q, "group_id");
    let sql = format!("SELECT l.*, g.name AS group_name, u.full_name AS created_by_name FROM att_schedule_locks l LEFT JOIN att_groups g ON g.id = l.group_id \
        LEFT JOIN users u ON u.id = l.created_by WHERE l.deleted_at IS NULL {} ORDER BY l.from_date DESC LIMIT 200", if gid.is_some() { "AND (l.group_id IS NULL OR l.group_id = ?)" } else { "" });
    let ps: Vec<P> = gid.map(P::I).into_iter().collect();
    ok(json!(all(&svc.db, &sql, &ps).await))
}
async fn lock_create(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let b = body_of(&bytes);
    let gid = g_int(&b, "group_id", "Nhóm", false, i64::MIN / 2, i64::MAX / 2)?.filter(|x| *x != 0);
    let from = g_date(&b, "from_date", "Từ ngày", true)?.unwrap_or_default();
    let to = g_date(&b, "to_date", "Đến ngày", true)?.unwrap_or_default();
    let reason = g_str(&b, "reason", "reason", 500, false)?;
    if to < from {
        return bd("Đến ngày phải sau hoặc bằng từ ngày");
    }
    let mut gname = String::new();
    match gid {
        Some(gid) => {
            let Some(g) = svc.get_group(gid).await else { return nfd("Không tìm thấy nhóm") };
            if !svc.can_schedule_group(&u, &g).await {
                return fb("Bạn không phụ trách phân ca nhóm này");
            }
            gname = vs(&g, "name");
        }
        None => Svc::need_manage(&u)?,
    }
    let id = svc.insert("att_schedule_locks", vec![("group_id", gid.map_or(P::N, P::I)), ("from_date", P::S(from.clone())), ("to_date", P::S(to.clone())), ("reason", j_opt(reason)),
        ("created_by", P::I(u.id)), ("created_at", P::S(now_ts()))]).await?;
    let scope = if gid.is_some() { format!("nhóm “{gname}”") } else { "toàn cơ quan".into() };
    svc.audit(u.id, "attendance.schedule.lock", "attendance_schedule_lock", Some(id), &format!("Khóa phân ca {scope} từ {} đến {}", fmt_d(&from), fmt_d(&to))).await;
    ok(json!({ "id": id }))
}
async fn lock_delete(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id, "Không tìm thấy khóa phân ca")?;
    let Some(l) = one(&svc.db, "SELECT * FROM att_schedule_locks WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nfd("Không tìm thấy khóa phân ca") };
    match nf(&l, "group_id").filter(|g| *g != 0) {
        Some(gid) => {
            let allowed = match svc.get_group(gid).await {
                Some(g) => svc.can_schedule_group(&u, &g).await,
                None => false,
            };
            if !allowed {
                return fb("Bạn không phụ trách phân ca nhóm này");
            }
        }
        None => Svc::need_manage(&u)?,
    }
    svc.update("att_schedule_locks", id, vec![("deleted_at", P::S(now_ts())), ("deleted_by", P::I(u.id))]).await?;
    svc.audit(u.id, "attendance.schedule.unlock", "attendance_schedule_lock", Some(id), &format!("Mở khóa phân ca từ {} đến {}", fmt_d(&vs(&l, "from_date")), fmt_d(&vs(&l, "to_date")))).await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════ CHẤM CÔNG HỘ
/// Per-object: quản lý chấm công, hoặc có quyền chấm công hộ + quản lý người đó (không tự chấm hộ mình).
async fn can_proxy_for(svc: &Svc, u: &platform_core::User, uid: i64) -> bool {
    Svc::can_manage(u) || (u.can(PERM_PROXY) && uid != u.id && svc.manages(u, uid).await)
}
async fn proxy_punch(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    if !Svc::can_manage(&u) && !u.can(PERM_PROXY) {
        return fb("Bạn không có quyền chấm công hộ");
    }
    let b = body_of(&bytes);
    let user_ids = g_ids(&b, "user_ids", "Nhân sự", true)?.unwrap_or_default();
    let date = g_date(&b, "date", "Ngày", true)?.unwrap_or_default();
    let check_in = g_hm(&b, "check_in", "Giờ vào")?;
    let check_out = g_hm(&b, "check_out", "Giờ ra")?;
    let reason = g_str(&b, "reason", "Lý do chấm công hộ", 1000, true)?.unwrap_or_default();
    let mut ids: Vec<i64> = vec![];
    for i in user_ids {
        if !ids.contains(&i) {
            ids.push(i);
        }
    }
    if ids.is_empty() {
        return bd("Chưa chọn nhân sự");
    }
    if ids.len() > 200 {
        return bd("Mỗi lần tối đa 200 người");
    }
    if check_in.is_none() && check_out.is_none() {
        return bd("Nhập giờ vào và/hoặc giờ ra");
    }
    let td = today();
    if date > td {
        return bd("Chỉ chấm công hộ cho ngày đã qua hoặc hôm nay");
    }
    if date < E::add_days(&td, -62) {
        return bd("Chỉ chấm công hộ trong vòng 62 ngày gần nhất");
    }
    svc.assert_open(&date, "chấm công hộ").await?;
    let ts_in = check_in.as_ref().map(|c| format!("{date} {c}:00"));
    let ts_out = check_out.as_ref().map(|c| match &check_in {
        Some(ci) if c <= ci => format!("{} {c}:00", E::add_days(&date, 1)),
        _ => format!("{date} {c}:00"),
    });
    let mut results: Vec<Value> = vec![];
    for uid in &ids {
        let Some(info) = svc.user_info(*uid).await else {
            results.push(json!({ "user_id": uid, "ok": false, "error": "Không tìm thấy nhân sự" }));
            continue;
        };
        let name = vs(&info, "full_name");
        if !can_proxy_for(&svc, &u, *uid).await {
            results.push(json!({ "user_id": uid, "full_name": name, "ok": false, "error": "Ngoài phạm vi phụ trách" }));
            continue;
        }
        let mut added = 0;
        for (ts, kind) in [(&ts_in, "in"), (&ts_out, "out")] {
            let Some(ts) = ts else { continue };
            if count(&svc.db, "SELECT 1 FROM att_punches WHERE user_id = ? AND ts = ? AND deleted_at IS NULL", &[P::I(*uid), P::S(ts.clone())]).await > 0 {
                continue;
            }
            svc.insert("att_punches", vec![("user_id", P::I(*uid)), ("ts", P::S(ts.clone())), ("kind", P::S(kind.into())), ("source", P::S("proxy".into())), ("method", P::S("proxy".into())),
                ("note", P::S(format!("Chấm công hộ: {reason}"))), ("created_by", P::I(u.id)), ("created_at", P::S(now_ts()))]).await?;
            added += 1;
        }
        results.push(json!({ "user_id": uid, "full_name": name, "ok": true, "added": added }));
    }
    let ok_ids: Vec<i64> = results.iter().filter(|x| x["ok"] == json!(true) && x["added"].as_i64().unwrap_or(0) > 0).map(|x| vi(x, "user_id")).collect();
    if !ok_ids.is_empty() {
        let (ci, co) = (check_in.clone().unwrap_or_default(), check_out.clone().unwrap_or_default());
        let body = format!("{}{}{}. Lý do: {reason}", if ci.is_empty() { String::new() } else { format!("Vào {ci}") }, if !ci.is_empty() && !co.is_empty() { ", " } else { "" }, if co.is_empty() { String::new() } else { format!("ra {co}") });
        let to: Vec<Option<i64>> = ok_ids.iter().map(|i| Some(*i)).collect();
        svc.notify(&to, "attendance.proxy", &format!("{} đã chấm công hộ bạn ngày {}", svc.name_of(Some(u.id)).await, fmt_d(&date)), &body, &format!("/attendance?month={}", &date[..7]), u.id).await;
    }
    svc.audit(u.id, "attendance.proxy_punch", "attendance_punch", None, &format!("Chấm công hộ ngày {} cho {}/{} người: {reason}", fmt_d(&date), ok_ids.len(), ids.len())).await;
    let done = results.iter().filter(|x| x["ok"] == json!(true)).count();
    ok(json!({ "total": ids.len(), "done": done, "results": results }))
}
async fn proxy_list(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    if !Svc::can_manage(&u) && !u.can(PERM_PROXY) {
        return fb("Bạn không có quyền xem");
    }
    let (_, from, to) = Svc::month_range(qs(&q, "month"));
    let rows = all(&svc.db, "SELECT p.id, p.user_id, p.ts, p.kind, p.note, p.created_at, u.full_name, c.full_name AS created_by_name FROM att_punches p \
        JOIN users u ON u.id = p.user_id LEFT JOIN users c ON c.id = p.created_by WHERE p.deleted_at IS NULL AND p.source = 'proxy' AND p.ts >= ? AND p.ts < ? ORDER BY p.ts DESC LIMIT 2000",
        &[P::S(format!("{from} 00:00:00")), P::S(format!("{} 00:00:00", E::add_days(&to, 1)))]).await;
    if Svc::can_manage(&u) {
        return ok(json!(rows));
    }
    let mut out = vec![];
    for r in rows {
        if can_proxy_for(&svc, &u, vi(&r, "user_id")).await {
            out.push(r);
        }
    }
    ok(json!(out))
}

// ══════════════════════════════════════════════════════════════ XÁC NHẬN BẢNG CÔNG
async fn conf_mine(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let (month, _, _) = Svc::month_range(qs(&q, "month"));
    let sheet = svc.sheet_of(&month).await;
    let mine = one(&svc.db, "SELECT * FROM att_confirmations WHERE month = ? AND user_id = ?", &[P::S(month.clone()), P::I(u.id)]).await.unwrap_or(Value::Null);
    let open = sheet.as_ref().is_none_or(|s| vs(s, "status") == "open");
    ok(json!({
        "month": month, "mine": mine,
        "deadline": sheet.as_ref().map_or(Value::Null, |s| s["confirm_deadline"].clone()),
        "requested_at": sheet.as_ref().map_or(Value::Null, |s| s["confirm_requested_at"].clone()),
        "can_confirm": open && month.as_str() <= &today()[..7],
    }))
}
async fn conf_save(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    let b = body_of(&bytes);
    let month = g_month(&b, "month")?;
    let status = g_str(&b, "status", "Ý kiến", 10, true)?.unwrap_or_default();
    if status != "agree" && status != "comment" {
        return bd("Ý kiến không hợp lệ");
    }
    let comment = g_str(&b, "comment", "comment", 2000, false)?;
    if month.as_str() > &today()[..7] {
        return bd("Chưa đến tháng này");
    }
    if let Some(sh) = svc.sheet_of(&month).await {
        if vs(&sh, "status") != "open" {
            let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
            return bd(format!("Bảng công tháng {} đã chốt, không xác nhận được nữa. Liên hệ {phong} nếu có ý kiến.", month_label(&month)));
        }
    }
    if status == "comment" && comment.as_deref().unwrap_or("").trim().is_empty() {
        return bd("Nhập nội dung ý kiến về bảng công");
    }
    let (_, sum) = svc.month_for(u.id, Some(&month)).await;
    let pick = |k: &str| sum.get(k).cloned().unwrap_or(Value::Null);
    let summary = json!({ "units_actual": pick("units_actual"), "units_standard": pick("units_standard"), "units_leave": pick("units_leave"), "ot_hours": pick("ot_hours"),
        "viol_under30": pick("viol_under30"), "viol_over30": pick("viol_over30") }).to_string();
    let t = now_ts();
    let exists = count(&svc.db, "SELECT 1 FROM att_confirmations WHERE month = ? AND user_id = ?", &[P::S(month.clone()), P::I(u.id)]).await > 0;
    if exists {
        run(&svc.db, "UPDATE att_confirmations SET status = ?, comment = ?, summary = ?, updated_at = ?, response = NULL, responded_by = NULL, responded_at = NULL WHERE month = ? AND user_id = ?",
            &[P::S(status.clone()), j_opt(comment.clone()), P::S(summary), P::S(t), P::S(month.clone()), P::I(u.id)]).await?;
    } else {
        run(&svc.db, "INSERT INTO att_confirmations (month, user_id, status, comment, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &[P::S(month.clone()), P::I(u.id), P::S(status.clone()), j_opt(comment.clone()), P::S(summary), P::S(t.clone()), P::S(t)]).await?;
    }
    if status == "comment" {
        let to: Vec<Option<i64>> = svc.users_with_perm(PERM_MANAGE).await.into_iter().filter(|x| *x != u.id).map(Some).collect();
        svc.notify(&to, "attendance.confirmation", &format!("{} có ý kiến về bảng công tháng {}", svc.name_of(Some(u.id)).await, month_label(&month)), &comment.unwrap_or_default(),
            &format!("/attendance/timesheet?month={month}&tab=confirm"), u.id).await;
    }
    svc.audit(u.id, "attendance.timesheet.confirm", "attendance_timesheet", None, &format!("{} bảng công tháng {month}", if status == "agree" { "Đồng ý" } else { "Có ý kiến về" })).await;
    ok(json!({ "ok": true }))
}
async fn conf_list(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let (month, _, _) = Svc::month_range(qs(&q, "month"));
    let mut users = svc.scope_users(&u).await;
    if users.is_empty() {
        return fb("Bạn không có quyền xem tình trạng xác nhận bảng công");
    }
    if let Some(dep) = qi(&q, "department_id") {
        let ids = descendants(&svc, dep).await;
        users.retain(|x| nf(x, "department_id").is_some_and(|d| ids.contains(&d)));
    }
    let conf: HashMap<i64, Value> = all(&svc.db, "SELECT * FROM att_confirmations WHERE month = ?", &[P::S(month.clone())]).await.into_iter().map(|c| (vi(&c, "user_id"), c)).collect();
    let rem: HashMap<i64, Value> = all(&svc.db, "SELECT * FROM att_confirm_reminders WHERE month = ?", &[P::S(month.clone())]).await.into_iter().map(|c| (vi(&c, "user_id"), c)).collect();
    let sheet = svc.sheet_of(&month).await;
    let rows: Vec<Value> = users.iter().map(|x| {
        let id = vi(x, "id");
        let (c, rm) = (conf.get(&id), rem.get(&id));
        let cg = |k: &str| c.map_or(Value::Null, |c| c[k].clone());
        json!({ "user_id": id, "full_name": x["full_name"], "department_name": x["department_name"], "status": c.map_or(json!("none"), |c| c["status"].clone()),
            "comment": cg("comment"), "confirmed_at": cg("updated_at"), "response": cg("response"), "responded_at": cg("responded_at"),
            "reminded_at": rm.map_or(Value::Null, |r| r["reminded_at"].clone()), "remind_count": rm.map_or(json!(0), |r| r["remind_count"].clone()) })
    }).collect();
    let st = |s: &str| rows.iter().filter(|x| x["status"] == json!(s)).count();
    ok(json!({
        "month": month, "deadline": sheet.as_ref().map_or(Value::Null, |s| s["confirm_deadline"].clone()), "requested_at": sheet.as_ref().map_or(Value::Null, |s| s["confirm_requested_at"].clone()),
        "sheet_status": sheet.as_ref().map_or("open".to_string(), |s| vs(s, "status")),
        "stats": { "total": rows.len(), "agree": st("agree"), "comment": st("comment"), "none": st("none") }, "rows": rows, "can_remind": Svc::can_manage(&u),
    }))
}
/// Gửi đề nghị xác nhận (lần đầu, kèm hạn) hoặc nhắc những người chưa xác nhận.
async fn conf_remind(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let b = body_of(&bytes);
    let month = g_month(&b, "month")?;
    let deadline_in = g_date(&b, "deadline", "Hạn xác nhận", false)?;
    let only = g_ids(&b, "user_ids", "user_ids", false)?.unwrap_or_default();
    let note = g_str(&b, "note", "note", 500, false)?;
    if month.as_str() > &today()[..7] {
        return bd("Chưa đến tháng này");
    }
    let t = now_ts();
    let mut sheet = svc.sheet_of(&month).await;
    if sheet.as_ref().is_some_and(|s| vs(s, "status") != "open") {
        return bd("Bảng công đã chốt, không cần nhắc xác nhận");
    }
    if sheet.is_none() {
        svc.insert("att_timesheets", vec![("month", P::S(month.clone())), ("status", P::S("open".into())), ("created_at", P::S(t.clone())), ("updated_at", P::S(t.clone()))]).await?;
        sheet = svc.sheet_of(&month).await;
    }
    let Some(sheet) = sheet else { return bd("Không tạo được bảng công tháng") };
    let sid = vi(&sheet, "id");
    let old_deadline = Some(vs(&sheet, "confirm_deadline")).filter(|s| !s.is_empty());
    let deadline = deadline_in.or(old_deadline);
    let requested_at = Some(vs(&sheet, "confirm_requested_at")).filter(|s| !s.is_empty()).unwrap_or_else(|| t.clone());
    let requested_by = nf(&sheet, "confirm_requested_by").filter(|x| *x != 0).unwrap_or(u.id);
    svc.update("att_timesheets", sid, vec![("confirm_deadline", j_opt(deadline.clone())), ("confirm_requested_at", P::S(requested_at)), ("confirm_requested_by", P::I(requested_by)), ("updated_at", P::S(t.clone()))]).await?;
    let done: HashSet<i64> = all(&svc.db, "SELECT user_id FROM att_confirmations WHERE month = ?", &[P::S(month.clone())]).await.iter().map(|x| vi(x, "user_id")).collect();
    let mut targets: Vec<i64> = svc.active_users().await.iter().map(|x| vi(x, "id")).filter(|i| !done.contains(i)).collect();
    if !only.is_empty() {
        targets.retain(|i| only.contains(i));
    }
    for uid in &targets {
        run(&svc.db, "INSERT INTO att_confirm_reminders (month, user_id, reminded_at, remind_count) VALUES (?, ?, ?, 1) \
            ON CONFLICT(month, user_id) DO UPDATE SET reminded_at = excluded.reminded_at, remind_count = att_confirm_reminders.remind_count + 1",
            &[P::S(month.clone()), P::I(*uid), P::S(t.clone())]).await?;
    }
    if !targets.is_empty() {
        let to: Vec<Option<i64>> = targets.iter().map(|i| Some(*i)).collect();
        let body = format!("{}Xem bảng công của bạn và chọn “Đồng ý” hoặc “Có ý kiến”{}.", note.map_or(String::new(), |n| format!("{n}. ")),
            deadline.as_ref().map_or(String::new(), |d| format!(" trước ngày {}", fmt_d(d))));
        svc.notify(&to, "attendance.confirmation", &format!("Đề nghị xác nhận bảng công tháng {}", month_label(&month)), &body, &format!("/attendance?month={month}"), u.id).await;
    }
    svc.audit(u.id, "attendance.timesheet.remind", "attendance_timesheet", Some(sid), &format!("Nhắc xác nhận bảng công tháng {month}: {} người", targets.len())).await;
    ok(json!({ "ok": true, "reminded": targets.len() }))
}
/// Phòng HCTH phản hồi ý kiến của nhân viên về bảng công.
async fn conf_respond(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Path(uid): Path<String>, h: HeaderMap, bytes: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let uid = uid.parse::<i64>().unwrap_or(0);
    let b = body_of(&bytes);
    let month = g_month(&b, "month")?;
    let response = g_str(&b, "response", "Nội dung phản hồi", 2000, true)?.unwrap_or_default();
    if count(&svc.db, "SELECT 1 FROM att_confirmations WHERE month = ? AND user_id = ?", &[P::S(month.clone()), P::I(uid)]).await == 0 {
        return nfd("Nhân sự chưa gửi ý kiến cho tháng này");
    }
    run(&svc.db, "UPDATE att_confirmations SET response = ?, responded_by = ?, responded_at = ? WHERE month = ? AND user_id = ?",
        &[P::S(response.clone()), P::I(u.id), P::S(now_ts()), P::S(month.clone()), P::I(uid)]).await?;
    let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
    svc.notify(&[Some(uid)], "attendance.confirmation", &format!("{phong} phản hồi ý kiến bảng công tháng {}", month_label(&month)), &response, &format!("/attendance?month={month}"), u.id).await;
    svc.audit(u.id, "attendance.timesheet.respond", "user", Some(uid), &format!("Phản hồi ý kiến bảng công tháng {month} của {}", svc.name_of(Some(uid)).await)).await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════ TỔNG HỢP CHO LƯƠNG, IN BẢNG CÔNG
async fn month_summary(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    if !Svc::can_view_all(&u) {
        return fb("Bạn không có quyền xem tổng hợp công toàn cơ quan");
    }
    let (month, _, _) = Svc::month_range(qs(&q, "month"));
    ok(svc.month_summary(Some(&month)).await)
}
/// Dữ liệu in bảng công tháng theo thể thức hành chính (JSON, giống Node).
async fn ts_print(Extension(svc): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let mut users = svc.scope_users(&u).await;
    if users.is_empty() {
        return fb("Bạn không có quyền in bảng công");
    }
    let (month, from, to) = Svc::month_range(qs(&q, "month"));
    let dep = qi(&q, "department_id");
    if let Some(d) = dep {
        let ids = descendants(&svc, d).await;
        users.retain(|x| nf(x, "department_id").is_some_and(|i| ids.contains(&i)));
    }
    let rows = svc.timesheet(&users, Some(&month)).await;
    let mut plain = svc.symbols().await;
    plain["marks"] = json!(false);
    let hol: HashMap<String, String> = all(&svc.db, "SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?", &[P::S(from.clone()), P::S(to.clone())]).await.iter().map(|h| (vs(h, "date"), vs(h, "name"))).collect();
    let days: Vec<Value> = E::month_days(&month).iter().map(|d| json!({ "date": d, "dow": E::dow(d), "holiday": hol.get(d) })).collect();
    let appr = svc.approval_state(&month, None).await;
    let sheet = svc.sheet_of(&month).await;
    let dept_row = match dep {
        Some(d) => one(&svc.db, "SELECT * FROM departments WHERE id = ?", &[P::I(d)]).await,
        None => None,
    };
    let mut signers = vec![];
    for l in appr["levels"].as_array().cloned().unwrap_or_default() {
        let key = vs(&l, "key");
        let approvals = l["approvals"].as_array().cloned().unwrap_or_default();
        let (mut name, mut at) = (Value::Null, Value::Null);
        if key == "dept_head" {
            if let Some(dr) = &dept_row {
                let x = l["departments"].as_array().and_then(|a| a.iter().find(|y| vi(y, "id") == vi(dr, "id")));
                match x {
                    Some(x) => {
                        name = if !x["approved_by"].is_null() && x["approved_by"] != json!("") { x["approved_by"].clone() } else { x["head_name"].clone() };
                        at = x["approved_at"].clone();
                    }
                    None => name = json!(svc.name_of(nf(dr, "head_user_id")).await),
                }
            }
        } else if let Some(last) = approvals.last() {
            name = last["full_name"].clone();
            at = last["created_at"].clone();
        } else if key == "director" {
            name = json!(svc.name_of(svc.director_id().await).await);
        } else if key == "preparer" {
            if let Some(lb) = sheet.as_ref().and_then(|s| nf(s, "locked_by")).filter(|x| *x != 0) {
                name = json!(svc.name_of(Some(lb)).await);
            }
        }
        signers.push(json!({ "key": l["key"], "label": l["label"], "name": name, "at": at, "status": l["status"] }));
    }
    let out_rows: Vec<Value> = rows.iter().map(|r| {
        let codes: Vec<String> = r["days"].as_array().map(|a| a.iter().map(|d| E::symbol_code(d, &plain)).collect()).unwrap_or_default();
        json!({ "user": { "id": r["user"]["id"], "full_name": r["user"]["full_name"], "title": r["user"]["title"], "department_name": r["user"]["department_name"] }, "codes": codes, "summary": r["summary"] })
    }).collect();
    ok(json!({
        "month": month, "from": from, "to": to, "days": days,
        "org": org_setting(&svc, "org.name", platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH).await,
        "parent": org_setting(&svc, "org.parent", platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await,
        "department": dept_row.as_ref().map_or(Value::Null, |d| d["name"].clone()),
        "sheet_status": sheet.as_ref().map_or("open".to_string(), |s| vs(s, "status")),
        "legend": svc.symbol_legend().await, "signers": signers, "rows": out_rows,
    }))
}
