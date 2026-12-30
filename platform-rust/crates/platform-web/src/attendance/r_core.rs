//! r_core — route lõi Chấm công: meta/counts/today/punch, ca, thiết lập, nhóm, phân ca, đổi ca.
//! Khớp `server/modules/attendance/routes.js` dòng 1–558. Kiểm quyền 2 lớp: per-request (`can_manage`/`can_schedule`)
//! + per-object (`can_schedule_group`, `can_view_group`, `can_decide_swap`, `can_see_swap`).

use super::engine as E;
use super::svc::{self as S, bd, cf, fb, fmt_d, hm_of, in_list, label_of, map_of, nf, nfd, today, Svc};
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::tables_svc::{all, count, now_ts, one, run, vi, vs, P};
use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::routing::{get, post, put};
use axum::{Extension, Router};
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

type Sv = Extension<Svc>;
type Q = Query<HashMap<String, String>>;

const COLORS: [&str; 7] = ["blue", "green", "orange", "red", "gray", "violet", "cyan"];

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/attendance/meta", get(meta))
        .route("/api/attendance/counts", get(counts))
        .route("/api/attendance/today", get(today_h))
        .route("/api/attendance/punch", post(punch))
        .route("/api/attendance/shifts", get(shifts).post(shift_create))
        .route("/api/attendance/shifts/{id}", put(shift_update).delete(shift_delete))
        .route("/api/attendance/settings", get(settings_get).put(settings_put))
        .route("/api/attendance/groups", get(groups).post(group_create))
        .route("/api/attendance/groups/{id}", put(group_update).delete(group_delete))
        .route("/api/attendance/schedule", get(schedule_get).put(schedule_put))
        .route("/api/attendance/schedule/copy-week", post(copy_week))
        .route("/api/attendance/schedule/publish", post(publish))
        .route("/api/attendance/swaps", get(swaps).post(swap_create))
        .route("/api/attendance/swaps/{id}", get(swap_get))
        .route("/api/attendance/swaps/{id}/approve", post(swap_approve))
        .route("/api/attendance/swaps/{id}/reject", post(swap_reject))
        .route("/api/attendance/swaps/{id}/cancel", post(swap_cancel))
}

// ── tiện ích chung ─────────────────────────────────────────────────────────────────────────
fn jb(b: &Bytes) -> Value {
    serde_json::from_slice::<Value>(b).ok().filter(|v| v.is_object()).unwrap_or_else(|| json!({}))
}
fn client_ip(h: &HeaderMap) -> String {
    let raw = h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(str::trim).filter(|s| !s.is_empty())
        .or_else(|| h.get("x-real-ip").and_then(|v| v.to_str().ok()).map(str::trim).filter(|s| !s.is_empty())).unwrap_or("");
    E::norm_ip(raw)
}
fn to_int(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}
fn num_of(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()),
        Value::Bool(b) => Some(*b as i64 as f64),
        _ => None,
    }
}
fn js_truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().unwrap_or(0.0) != 0.0,
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
fn p_of(v: &Value) -> P {
    match v {
        Value::Null => P::N,
        Value::Bool(b) => P::I(*b as i64),
        Value::Number(n) => n.as_i64().map_or_else(|| P::R(n.as_f64().unwrap_or(0.0)), P::I),
        Value::String(s) => P::S(s.clone()),
        o => P::S(o.to_string()),
    }
}
fn id_of(s: &str) -> Option<i64> {
    if !s.is_empty() && s.chars().all(|c| c.is_ascii_digit()) { s.parse().ok() } else { None }
}
fn link_of(t: &str, id: i64) -> String {
    format!("/attendance/requests?type={t}&open={id}")
}
fn missing<T>() -> crate::tables_svc::R<T> {
    nfd("Không tìm thấy")
}
fn obj_merge(base: &Value, extra: Value) -> Value {
    let mut o = base.as_object().cloned().unwrap_or_default();
    if let Value::Object(e) = extra {
        o.extend(e);
    }
    Value::Object(o)
}

// ── validate (khớp core/http.js) ───────────────────────────────────────────────────────────
#[derive(Clone, Copy)]
enum Pat {
    No,
    Hm,
    Code,
    Month,
}
#[derive(Clone)]
enum T {
    S(usize, Pat),
    I(Option<i64>, Option<i64>),
    N(Option<f64>, Option<f64>),
    B,
    D,
    E(Vec<&'static str>),
    A,
    AI,
    J,
}
struct Rule {
    k: &'static str,
    l: &'static str,
    t: T,
    req: bool,
    def: Option<Value>,
}
fn rule(k: &'static str, l: &'static str, t: T) -> Rule {
    Rule { k, l: if l.is_empty() { k } else { l }, t, req: false, def: None }
}
impl Rule {
    fn req(mut self) -> Self {
        self.req = true;
        self
    }
    fn def(mut self, v: Value) -> Self {
        self.def = Some(v);
        self
    }
}
fn str_of(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        o => o.to_string(),
    }
}
fn validate(body: &Value, rules: &[Rule], partial: bool) -> crate::tables_svc::R<Map<String, Value>> {
    let mut out = Map::new();
    for r in rules {
        let Some(v0) = body.get(r.k) else {
            if partial {
                continue;
            }
            if let Some(d) = &r.def {
                out.insert(r.k.into(), d.clone());
                continue;
            }
            if r.req {
                return bd(format!("{} là bắt buộc", r.l));
            }
            continue;
        };
        let mut v = v0.clone();
        if matches!(&v, Value::String(s) if s.is_empty()) && !matches!(r.t, T::S(..)) {
            v = Value::Null;
        }
        if v.is_null() {
            if r.req {
                return bd(format!("{} là bắt buộc", r.l));
            }
            out.insert(r.k.into(), Value::Null);
            continue;
        }
        let nv = match &r.t {
            T::S(max, pat) => {
                let s = str_of(&v).trim().to_string();
                if r.req && s.is_empty() {
                    return bd(format!("{} là bắt buộc", r.l));
                }
                if *max > 0 && s.chars().count() > *max {
                    return bd(format!("{} tối đa {} ký tự", r.l, max));
                }
                let good = match pat {
                    Pat::No => true,
                    Pat::Hm => E::is_hm(&s),
                    Pat::Code => s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)),
                    Pat::Month => s.len() == 7 && s.chars().enumerate().all(|(i, c)| if i == 4 { c == '-' } else { c.is_ascii_digit() }),
                };
                if !s.is_empty() && !good {
                    return bd(format!("{} không đúng định dạng", r.l));
                }
                json!(s)
            }
            T::I(mn, mx) => {
                let n = match num_of(&v) {
                    Some(n) if n.fract() == 0.0 => n as i64,
                    _ => return bd(format!("{} phải là số nguyên", r.l)),
                };
                if mn.is_some_and(|m| n < m) {
                    return bd(format!("{} tối thiểu {}", r.l, mn.unwrap()));
                }
                if mx.is_some_and(|m| n > m) {
                    return bd(format!("{} tối đa {}", r.l, mx.unwrap()));
                }
                json!(n)
            }
            T::N(mn, mx) => {
                let Some(n) = num_of(&v) else { return bd(format!("{} phải là số", r.l)) };
                if mn.is_some_and(|m| n < m) {
                    return bd(format!("{} tối thiểu {}", r.l, E::nv(mn.unwrap())));
                }
                if mx.is_some_and(|m| n > m) {
                    return bd(format!("{} tối đa {}", r.l, E::nv(mx.unwrap())));
                }
                E::nv(n)
            }
            T::B => json!(if matches!(&v, Value::Bool(true)) || matches!(&v, Value::Number(n) if n.as_f64() == Some(1.0)) || matches!(&v, Value::String(s) if matches!(s.as_str(), "1" | "true" | "on")) { 1 } else { 0 }),
            T::D => {
                let s: String = str_of(&v).chars().take(10).collect();
                let b = s.as_bytes();
                if b.len() != 10 || !b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() }) {
                    return bd(format!("{} không phải ngày hợp lệ", r.l));
                }
                json!(s)
            }
            T::E(vals) => match v.as_str() {
                Some(s) if vals.contains(&s) => v.clone(),
                _ => return bd(format!("{} không hợp lệ", r.l)),
            },
            T::A => {
                if !v.is_array() {
                    return bd(format!("{} phải là danh sách", r.l));
                }
                v.clone()
            }
            T::AI => match v.as_array() {
                Some(a) => json!(a.iter().filter_map(|x| num_of(x).filter(|f| f.fract() == 0.0).map(|f| f as i64)).collect::<Vec<_>>()),
                None => return bd(format!("{} phải là danh sách", r.l)),
            },
            T::J => match &v {
                Value::String(s) => match serde_json::from_str::<Value>(s) {
                    Ok(x) => x,
                    Err(_) => return bd(format!("{} không hợp lệ", r.l)),
                },
                _ => v.clone(),
            },
        };
        out.insert(r.k.into(), nv);
    }
    Ok(out)
}

// ================================================================ THÔNG TIN CHUNG
async fn group_brief(s: &Svc, u: &User, g: &Value) -> Value {
    json!({ "id": g["id"], "name": g["name"], "schedule_only": g["schedule_only"], "manager_id": g["manager_id"],
        "member_ids": s.group_members(vi(g, "id")).await, "can_schedule": s.can_schedule_group(u, g).await })
}

async fn meta(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    let ip = client_ip(&h);
    let allowed = s.setting_str("allowed_ips").await;
    let mut groups = vec![];
    for g in s.visible_groups(&u).await {
        groups.push(group_brief(&s, &u, &g).await);
    }
    let has_timeoff = count(&s.db, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'to_types'", &[]).await > 0;
    let levels: Vec<Value> = s.approval_levels().await.into_iter().map(|k| json!({ "label": label_of(S::APPROVAL_LEVELS, &k), "key": k })).collect();
    ok(json!({
        "today": today(), "now": now_ts(), "ip": ip, "ip_allowed": E::ip_allowed(&ip, &allowed), "ip_restricted": !allowed.trim().is_empty(),
        "perms": { "manage": Svc::can_manage(&u), "schedule": Svc::can_schedule(&u), "view_all": Svc::can_view_all(&u), "timesheet": !s.scope_users(&u).await.is_empty(), "proxy": Svc::can_proxy(&u) },
        "policy": s.policy_for(u.id).await, "punch_modes": map_of(S::PUNCH_MODES), "ot_comp": map_of(S::OT_COMP), "ot_comp_policy": s.setting("ot_comp_policy").await,
        "ot_rates": s.ot_rates().await, "approval_levels": levels, "correction_month_limit": s.setting("correction_month_limit").await,
        "symbols": s.symbol_legend().await, "has_timeoff": has_timeoff,
        "shifts": s.all_shifts(true).await.iter().map(Svc::decorate_shift).collect::<Vec<_>>(),
        "groups": groups,
        "limits": { "ot_month": E::nv(s.num("ot_month_limit").await), "ot_year": E::nv(s.num("ot_year_limit").await), "ot_day": E::nv(s.num("ot_day_limit").await), "ot_block": s.setting_bool("ot_limit_block").await },
        "corr_kinds": map_of(S::CORR_KINDS), "day_status": map_of(S::DAY_STATUS), "req_status": map_of(S::REQ_STATUS),
    }))
}

async fn counts(Extension(s): Sv, AuthUser(u): AuthUser) -> Out {
    let uid = u.id;
    let c = |t: &'static str, w: &'static str, ps: Vec<P>| {
        let db = s.db.clone();
        async move { count(&db, &format!("SELECT COUNT(*) FROM {t} WHERE deleted_at IS NULL AND status = 'pending' AND {w}"), &ps).await }
    };
    let mut claims = 0;
    for g in s.visible_groups(&u).await {
        if s.can_schedule_group(&u, &g).await {
            claims += count(&s.db, "SELECT COUNT(*) FROM att_open_claims c JOIN att_open_shifts o ON o.id = c.open_id WHERE c.status = 'pending' AND o.deleted_at IS NULL AND o.status = 'open' AND o.group_id = ?", &[P::I(vi(&g, "id"))]).await;
        }
    }
    ok(json!({
        "corrections_approve": c("att_corrections", "approver_id = ?", vec![P::I(uid)]).await, "overtime_approve": c("att_overtime", "approver_id = ?", vec![P::I(uid)]).await,
        "swaps_approve": c("att_swaps", "approver_id = ?", vec![P::I(uid)]).await,
        "corrections_mine": c("att_corrections", "user_id = ?", vec![P::I(uid)]).await, "overtime_mine": c("att_overtime", "user_id = ?", vec![P::I(uid)]).await,
        "swaps_mine": c("att_swaps", "(requester_id = ? OR target_id = ?)", vec![P::I(uid), P::I(uid)]).await,
        "overtime_actual": count(&s.db, "SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'approved' AND actual_status = 'declared' AND approver_id = ?", &[P::I(uid)]).await,
        "claims_approve": claims,
    }))
}

// ================================================================ CHẤM CÔNG TRÊN WEB
async fn today_payload(s: &Svc, u: &User, h: &HeaderMap) -> Value {
    let (now, d, _) = s.current_shift_state(u.id).await;
    let ip = client_ip(h);
    let allowed = s.setting_str("allowed_ips").await;
    let pol = s.policy_for(u.id).await;
    let ip_ok = E::ip_allowed(&ip, &allowed);
    let has_in = !vs(&d, "check_in").is_empty();
    let can_in = if !has_in || vs(&d, "in_source") == "correction" { !matches!(vs(&d, "status").as_str(), "leave" | "business" | "leave_business") } else { false };
    let mode = vs(&pol, "mode");
    let date = vs(&d, "date");
    json!({
        "now": now, "ip": ip, "ip_allowed": ip_ok, "ip_restricted": !allowed.trim().is_empty(), "day": d,
        "can_in": can_in, "can_out": true, "locked": s.is_locked(date.get(..7).unwrap_or("")).await,
        "policy": pol, "needs_gps": matches!(mode.as_str(), "gps" | "ip_and_gps") || (mode == "ip_or_gps" && !ip_ok),
        "ip_required": matches!(mode.as_str(), "ip" | "ip_and_gps"),
    })
}
async fn today_h(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    ok(today_payload(&s, &u, &h).await)
}

async fn punch(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let b = jb(&body);
    let d = validate(&b, &[
        rule("kind", "Loại chấm công", T::E(vec!["in", "out"])).req(), rule("note", "", T::S(300, Pat::No)),
        rule("lat", "Vĩ độ", T::N(Some(-90.0), Some(90.0))), rule("lng", "Kinh độ", T::N(Some(-180.0), Some(180.0))), rule("accuracy", "", T::N(Some(0.0), Some(100000.0))),
    ], false)?;
    let kind = d["kind"].as_str().unwrap_or("in").to_string();
    let ip = client_ip(&h);
    let geo = match (d.get("lat").and_then(|x| x.as_f64()), d.get("lng").and_then(|x| x.as_f64())) {
        (Some(la), Some(ln)) => Some((la, ln, d.get("accuracy").and_then(|x| x.as_f64()).unwrap_or(0.0))),
        _ => None,
    };
    let chk = s.check_punch(u.id, &ip, geo).await;
    if chk["ok"] != json!(true) {
        let g = &chk["gps"];
        let extra = if g.is_null() { String::new() } else { format!(", cách địa điểm {} m, sai số {} m", g["distance"].as_i64().unwrap_or(0), E::fnum(g, "accuracy").round() as i64) };
        s.audit(u.id, "attendance.punch_denied", "user", Some(u.id), &format!("Từ chối chấm công ({}) từ IP {ip}{extra}", vs(&chk["policy"], "mode_label"))).await;
        return fb(&vs(&chk, "message"))?;
    }
    let (_, day, _) = s.current_shift_state(u.id).await;
    s.assert_open(&vs(&day, "date"), "chấm công").await?;
    let ci = vs(&day, "check_in");
    if kind == "in" && !ci.is_empty() && vs(&day, "in_source") != "correction" {
        return cf(format!("Bạn đã chấm công vào ca lúc {} ngày {}", hm_of(&ci), fmt_d(ci.get(..10).unwrap_or(""))))?;
    }
    let ts = now_ts();
    let dedupe = s.num("punch_dedupe_seconds").await as i64;
    if dedupe > 0 {
        let lo = E::abs_to_ts(E::ts_to_abs(&ts) - dedupe);
        if let Some(dup) = one(&s.db, "SELECT ts, kind FROM att_punches WHERE user_id = ? AND deleted_at IS NULL AND ts >= ? AND ts <= ? AND (kind IS NULL OR kind = ?)", &[P::I(u.id), P::S(lo), P::S(ts.clone()), P::S(kind.clone())]).await {
            return cf(format!("Bạn vừa chấm công lúc {} — không cần chấm lại", hm_of(&vs(&dup, "ts"))))?;
        }
    }
    let g = chk["gps"].clone();
    let gv = |k: &str| if g.is_null() { P::N } else { p_of(&g[k]) };
    let ua: String = h.get("user-agent").and_then(|v| v.to_str().ok()).unwrap_or("").chars().take(300).collect();
    let note = d.get("note").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map_or(P::N, |x| P::S(x.to_string()));
    let id = s.insert("att_punches", vec![
        ("user_id", P::I(u.id)), ("ts", P::S(ts.clone())), ("kind", P::S(kind.clone())), ("source", P::S("web".into())), ("ip", P::S(ip.clone())), ("user_agent", P::S(ua)), ("note", note),
        ("lat", gv("lat")), ("lng", gv("lng")), ("accuracy", gv("accuracy")),
        ("location_id", if g.is_null() { P::N } else { p_of(&g["location"]["id"]) }), ("distance", gv("distance")),
        ("method", p_of(&chk["method"])), ("created_by", P::I(u.id)), ("created_at", P::S(ts.clone())),
    ]).await?;
    let loc = if g["ok"] == json!(true) { format!(", vị trí: {}, cách {} m", vs(&g["location"], "name"), g["distance"].as_i64().unwrap_or(0)) } else { String::new() };
    s.audit(u.id, "attendance.punch", "attendance_punch", Some(id), &format!("Chấm công {} ca trên web lúc {} (IP {ip}{loc})", if kind == "in" { "vào" } else { "ra" }, hm_of(&ts))).await;
    let p = today_payload(&s, &u, &h).await;
    let day = &p["day"];
    let in_shift = day["punches"].as_array().is_some_and(|a| a.iter().any(|x| vs(x, "ts") == ts));
    let dir = if kind == "in" { "vào" } else { "ra" };
    let msg = if day["shift"].is_null() || !in_shift {
        let sh = if day["shift"].is_null() { String::new() } else { format!(" ({} {}–{})", vs(&day["shift"], "name"), vs(&day["shift"], "start_time"), vs(&day["shift"], "end_time")) };
        format!("Đã ghi nhận chấm công {dir} lúc {} — ngoài khung giờ ca làm việc{sh}; làm thêm giờ cần có đăng ký được duyệt", hm_of(&ts))
    } else if kind == "in" {
        let late = E::fnum(day, "late_minutes");
        format!("Đã chấm công vào ca lúc {}{}", hm_of(&ts), if late != 0.0 { format!(" — đi muộn {} phút", E::nv(late)) } else { String::new() })
    } else {
        format!("Đã chấm công ra ca lúc {}{}", hm_of(&ts), if vs(day, "check_in").is_empty() { " — chưa có giờ vào ca, hãy “Tự đề xuất chấm công” nếu quên chấm" } else { "" })
    };
    ok(obj_merge(&p, json!({ "ok": true, "id": id, "ts": ts, "ip": ip, "message": msg })))
}

// ================================================================ CA LÀM VIỆC
async fn shifts(Extension(s): Sv, _u: AuthUser, Query(q): Q) -> Out {
    let active_only = q.get("all").map(String::as_str) != Some("1");
    ok(json!(s.all_shifts(active_only).await.iter().map(Svc::decorate_shift).collect::<Vec<_>>()))
}
fn shift_rules() -> Vec<Rule> {
    vec![
        rule("code", "Mã ca", T::S(20, Pat::Code)).req(), rule("name", "Tên ca", T::S(120, Pat::No)).req(),
        rule("start_time", "Giờ vào ca", T::S(0, Pat::Hm)).req(), rule("end_time", "Giờ ra ca", T::S(0, Pat::Hm)).req(),
        rule("break_start", "Bắt đầu nghỉ giữa ca", T::S(0, Pat::Hm)), rule("break_end", "Kết thúc nghỉ giữa ca", T::S(0, Pat::Hm)),
        rule("break_minutes", "Số phút nghỉ giữa ca", T::I(Some(0), Some(720))), rule("work_units", "Số công", T::N(Some(0.0), Some(5.0))),
        rule("late_grace", "Ngưỡng đi muộn được phép (phút)", T::I(Some(0), Some(240))), rule("early_grace", "Ngưỡng về sớm được phép (phút)", T::I(Some(0), Some(240))),
        rule("color", "", T::E(COLORS.to_vec())), rule("is_default", "", T::B), rule("active", "", T::B), rule("sort_order", "", T::I(None, None)), rule("note", "", T::S(2000, Pat::No)),
    ]
}
fn norm_shift(d: &mut Map<String, Value>) {
    for (k, v) in [("break_minutes", json!(0)), ("late_grace", json!(0)), ("early_grace", json!(0)), ("work_units", json!(1)), ("is_default", json!(0)), ("active", json!(1))] {
        if d.get(k).is_some_and(|x| x.is_null()) {
            d.insert(k.into(), v);
        }
    }
}
fn check_shift(x: &Value) -> crate::tables_svc::R<()> {
    let bs = !vs(x, "break_start").is_empty();
    let be = !vs(x, "break_end").is_empty();
    if bs != be {
        return bd("Nhập đủ giờ bắt đầu và kết thúc nghỉ giữa ca (hoặc để trống cả hai)");
    }
    if bs && E::shift_geometry(x, "2026-01-05").b_start.is_none() {
        return bd("Giờ nghỉ giữa ca phải nằm trong khoảng giờ vào – giờ ra ca");
    }
    Ok(())
}
async fn shift_create(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let mut d = validate(&jb(&body), &shift_rules(), false)?;
    norm_shift(&mut d);
    let code = vs(&Value::Object(d.clone()), "code").to_uppercase();
    d.insert("code".into(), json!(code));
    for k in ["break_start", "break_end"] {
        if vs(&Value::Object(d.clone()), k).is_empty() {
            d.insert(k.into(), Value::Null);
        }
    }
    check_shift(&Value::Object(d.clone()))?;
    if count(&s.db, "SELECT 1 FROM att_shifts WHERE code = ? AND deleted_at IS NULL", &[P::S(code.clone())]).await > 0 {
        return cf("Mã ca đã tồn tại")?;
    }
    if d.get("is_default").is_some_and(js_truthy) {
        run(&s.db, "UPDATE att_shifts SET is_default = 0 WHERE is_default = 1", &[]).await?;
    }
    let t = now_ts();
    let active = if d.get("active") == Some(&json!(0)) { 0 } else { 1 };
    let mut cols: Vec<(&str, P)> = vec![("break_minutes", P::I(0)), ("work_units", P::I(1)), ("late_grace", P::I(0)), ("early_grace", P::I(0))];
    for (k, v) in d.iter() {
        if k == "active" || (v.is_null() && k != "break_start" && k != "break_end") {
            continue;
        }
        cols.retain(|c| c.0 != k.as_str());
        cols.push((k.as_str(), p_of(v)));
    }
    cols.push(("active", P::I(active)));
    cols.push(("created_by", P::I(u.id)));
    cols.push(("created_at", P::S(t.clone())));
    cols.push(("updated_at", P::S(t)));
    let id = s.insert("att_shifts", cols).await?;
    let dv = Value::Object(d);
    s.audit(u.id, "attendance.shift.create", "attendance_shift", Some(id), &format!("Thêm ca {} – {} ({})", vs(&dv, "code"), vs(&dv, "name"), E::shift_label(&dv))).await;
    ok(json!({ "id": id }))
}
async fn shift_update(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(sh) = s.get_shift(id).await else { return nfd("Không tìm thấy ca")? };
    let mut d = validate(&jb(&body), &shift_rules(), true)?;
    norm_shift(&mut d);
    if d.get("code").is_some_and(js_truthy) {
        let code = vs(&Value::Object(d.clone()), "code").to_uppercase();
        d.insert("code".into(), json!(code.clone()));
        if count(&s.db, "SELECT 1 FROM att_shifts WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[P::S(code), P::I(id)]).await > 0 {
            return cf("Mã ca đã tồn tại")?;
        }
    }
    for k in ["break_start", "break_end"] {
        if d.get(k) == Some(&json!("")) {
            d.insert(k.into(), Value::Null);
        }
    }
    let merged = obj_merge(&sh, Value::Object(d.clone()));
    check_shift(&merged)?;
    if S::is_one(&sh, "is_default") && d.get("active") == Some(&json!(0)) {
        return bd("Không thể ngừng sử dụng ca mặc định — chọn ca mặc định khác trước")?;
    }
    if d.get("is_default").is_some_and(js_truthy) {
        run(&s.db, "UPDATE att_shifts SET is_default = 0 WHERE is_default = 1 AND id <> ?", &[P::I(id)]).await?;
    }
    let mut cols: Vec<(&str, P)> = d.iter().map(|(k, v)| (k.as_str(), p_of(v))).collect();
    cols.push(("updated_at", P::S(now_ts())));
    s.update("att_shifts", id, cols).await?;
    s.audit(u.id, "attendance.shift.update", "attendance_shift", Some(id), &format!("Sửa ca {} – {} ({})", vs(&merged, "code"), vs(&merged, "name"), E::shift_label(&merged))).await;
    ok(json!({ "ok": true }))
}
async fn shift_delete(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(sh) = s.get_shift(id).await else { return nfd("Không tìm thấy ca")? };
    if S::is_one(&sh, "is_default") {
        return bd("Không thể xóa ca mặc định")?;
    }
    let used = count(&s.db, "SELECT COUNT(*) FROM att_schedules WHERE shift_id = ? AND deleted_at IS NULL", &[P::I(id)]).await;
    if used > 0 {
        return bd(format!("Ca đã được phân trong {used} ô lịch làm việc — chỉ có thể chuyển sang “Ngừng sử dụng”"))?;
    }
    let t = now_ts();
    s.update("att_shifts", id, vec![("deleted_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
    s.audit(u.id, "attendance.shift.delete", "attendance_shift", Some(id), &format!("Xóa ca {} – {}", vs(&sh, "code"), vs(&sh, "name"))).await;
    ok(json!({ "ok": true }))
}

// ================================================================ THIẾT LẬP
async fn settings_get(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    Svc::need_manage(&u)?;
    let mut out = Map::new();
    for (k, _) in S::setting_defaults() {
        out.insert(k.replace("attendance.", ""), s.setting(k).await);
    }
    out.insert("symbols".into(), s.symbols().await);
    let types = all(&s.db, "SELECT code, name FROM to_types WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await;
    let rates = s.ot_rates().await;
    out.insert("my_ip".into(), json!(client_ip(&h)));
    out.insert("punch_modes".into(), map_of(S::PUNCH_MODES));
    out.insert("ot_comp".into(), map_of(S::OT_COMP));
    out.insert("approval_level_labels".into(), map_of(S::APPROVAL_LEVELS));
    out.insert("symbol_labels".into(), map_of(S::SYMBOL_LABELS));
    out.insert("leave_types".into(), json!(types));
    out.insert("night_factors".into(), json!(["normal", "weekend", "holiday"].iter().map(|t| json!({ "type": t, "factor": E::nv(Svc::night_factor(&rates, t)) })).collect::<Vec<_>>()));
    ok(Value::Object(out))
}
async fn settings_put(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let pm: Vec<&'static str> = S::PUNCH_MODES.iter().map(|x| x.0).collect();
    let oc: Vec<&'static str> = S::OT_COMP.iter().map(|x| x.0).collect();
    let i = |k, l, a, b| rule(k, l, T::I(Some(a), Some(b)));
    let n = |k, l, a, b| rule(k, l, T::N(Some(a), Some(b)));
    let rules = vec![
        rule("allowed_ips", "Dải IP được phép", T::S(3000, Pat::No)),
        i("ot_month_limit", "Giới hạn làm thêm/tháng", 0, 300), i("ot_year_limit", "Giới hạn làm thêm/năm", 0, 1000), i("ot_day_limit", "Giới hạn giờ làm/ngày", 0, 24),
        i("punch_dedupe_seconds", "Khoảng gộp lần chấm trùng (giây)", 0, 3600), i("window_before", "Chấm vào sớm tối đa trước ca (phút)", 0, 720), i("window_after", "Chấm ra muộn tối đa sau ca (phút)", 0, 720),
        rule("leave_excuses_whole_day", "", T::B), rule("punch_mode", "Cách kiểm tra chấm công", T::E(pm)), i("gps_max_accuracy", "Sai số vị trí tối đa (m)", 0, 5000),
        rule("ot_comp_policy", "Hình thức quy đổi làm thêm giờ", T::E(oc)),
        n("ot_both_comp_percent", "Tỷ lệ nghỉ bù khi áp dụng cả hai (%)", 0.0, 100.0), n("ot_comp_hour_ratio", "Số giờ nghỉ bù cho 1 giờ làm thêm", 0.0, 5.0),
        n("ot_rate_normal", "Hệ số ngày thường (%)", 100.0, 1000.0), n("ot_rate_weekend", "Hệ số ngày nghỉ hằng tuần (%)", 100.0, 1000.0), n("ot_rate_holiday", "Hệ số ngày lễ, Tết (%)", 100.0, 1000.0),
        n("ot_night_bonus", "Phụ cấp làm việc ban đêm (%)", 0.0, 200.0), n("ot_night_day_extra", "Trả thêm khi làm thêm ban đêm (% đơn giá ban ngày)", 0.0, 200.0),
        rule("night_start", "Giờ bắt đầu ban đêm", T::S(0, Pat::Hm)), rule("night_end", "Giờ kết thúc ban đêm", T::S(0, Pat::Hm)),
        rule("ot_limit_block", "", T::B), rule("ot_require_actual", "", T::B), i("ot_actual_tolerance", "Ngưỡng lệch giờ thực tế (phút)", 0, 240),
        i("correction_month_limit", "Số lần tự đề xuất chấm công tối đa mỗi tháng", 0, 31),
        rule("approval_levels", "Các cấp duyệt bảng công", T::A), rule("symbols", "Ký hiệu bảng công", T::J),
    ];
    let mut d = validate(&jb(&body), &rules, true)?;
    if d.contains_key("approval_levels") {
        let mut ks: Vec<String> = vec![];
        for x in d["approval_levels"].as_array().cloned().unwrap_or_default() {
            let k = str_of(&x);
            if !label_of(S::APPROVAL_LEVELS, &k).is_empty() && !ks.contains(&k) {
                ks.push(k);
            }
        }
        ks.sort_by_key(|k| S::APPROVAL_LEVELS.iter().position(|(a, _)| a == k).unwrap_or(99));
        d.insert("approval_levels".into(), json!(ks));
    }
    if d.get("symbols").is_some_and(|x| !x.is_null()) {
        let x = d["symbols"].clone();
        let clean = |o: &Value, max: usize| -> Map<String, Value> {
            o.as_object().map(|m| m.iter().map(|(k, v)| (k.chars().take(30).collect::<String>(), json!(if v.is_null() { String::new() } else { str_of(v).trim().chars().take(max).collect::<String>() }))).collect()).unwrap_or_default()
        };
        let mut codes = clean(&x["codes"], 8);
        let types = clean(&x["types"], 8);
        codes.retain(|k, _| !label_of(S::SYMBOL_LABELS, k).is_empty());
        if codes.get("work").and_then(|v| v.as_str()).is_none_or(|v| v.is_empty()) {
            return bd("Ký hiệu “Làm việc đủ công” không được để trống")?;
        }
        let mut priority = Map::new();
        if let Some(m) = x["priority"].as_object() {
            for (k, v) in m {
                if let (k, Some(nn)) = (k.trim(), num_of(v)) {
                    if !k.is_empty() {
                        priority.insert(k.chars().take(8).collect(), json!(nn.round().clamp(0.0, 999.0) as i64));
                    }
                }
            }
        }
        d.insert("symbols".into(), json!({ "codes": codes, "types": types, "priority": priority, "marks": js_truthy(&x["marks"]), "shift_code": js_truthy(&x["shift_code"]) }));
    }
    let ip = client_ip(&h);
    let mut warning = Value::Null;
    if d.contains_key("allowed_ips") {
        let text = if d["allowed_ips"].is_null() { String::new() } else { str_of(&d["allowed_ips"]) };
        let (rules, errors) = E::parse_ip_rules(&text);
        if !errors.is_empty() {
            return bd(format!("Dải IP không hợp lệ: {}", errors.join(", ")))?;
        }
        let joined = rules.iter().map(|x| x.0.clone()).collect::<Vec<_>>().join("\n");
        if !joined.is_empty() && !E::ip_allowed(&ip, &joined) {
            warning = json!(format!("IP hiện tại của bạn ({ip}) nằm ngoài dải vừa lưu."));
        }
        d.insert("allowed_ips".into(), json!(joined));
    }
    for (k, v) in &d {
        let v = if matches!(k.as_str(), "leave_excuses_whole_day" | "ot_limit_block" | "ot_require_actual") { json!(js_truthy(v)) } else { v.clone() };
        s.set_setting(k, &v, u.id).await?;
    }
    s.audit(u.id, "attendance.settings", "settings", None, "Cập nhật thiết lập chấm công").await;
    let mut res = ok(json!({ "ok": true, "warning": warning }))?;
    if !warning_is_null(&res, &warning) {
        res.headers_mut().insert("X-Warning", axum::http::HeaderValue::from_static("ip-outside"));
    }
    Ok(res)
}
fn warning_is_null<T>(_r: &T, w: &Value) -> bool {
    w.is_null()
}

// ================================================================ NHÓM PHÂN CA
fn group_rules() -> Vec<Rule> {
    vec![
        rule("name", "Tên nhóm", T::S(120, Pat::No)).req(), rule("description", "", T::S(2000, Pat::No)), rule("manager_id", "Người phụ trách phân ca", T::I(None, None)),
        rule("schedule_only", "", T::B), rule("member_ids", "Thành viên", T::AI),
    ]
}
async fn group_out(s: &Svc, g: &Value, u: &User) -> Value {
    let ids = s.group_members(vi(g, "id")).await;
    let mut members = vec![];
    for id in &ids {
        members.push(json!({ "id": id, "full_name": s.name_of(Some(*id)).await }));
    }
    obj_merge(g, json!({ "member_ids": ids, "members": members, "manager_name": s.name_of(nf(g, "manager_id")).await, "can_schedule": s.can_schedule_group(u, g).await }))
}
async fn check_members(s: &Svc, u: &User, ids: &[i64]) -> crate::tables_svc::R<()> {
    for id in ids {
        if s.user_info(*id).await.is_none() {
            return bd(format!("Không tìm thấy nhân sự #{id}"));
        }
        if !Svc::can_manage(u) && !s.manages(u, *id).await {
            return fb(&format!("Bạn chỉ phân ca cho nhân sự do mình quản lý ({} không thuộc phạm vi)", s.name_of(Some(*id)).await));
        }
    }
    Ok(())
}
async fn save_members(s: &Svc, gid: i64, ids: &[i64]) -> crate::tables_svc::R<()> {
    run(&s.db, "DELETE FROM att_group_members WHERE group_id = ?", &[P::I(gid)]).await?;
    for (i, uid) in ids.iter().enumerate() {
        run(&s.db, "INSERT OR IGNORE INTO att_group_members (group_id, user_id, sort_order) VALUES (?, ?, ?)", &[P::I(gid), P::I(*uid), P::I(i as i64)]).await?;
    }
    Ok(())
}
fn dedup(v: &Value) -> Vec<i64> {
    let mut out: Vec<i64> = vec![];
    for x in v.as_array().cloned().unwrap_or_default() {
        if let Some(i) = x.as_i64() {
            if !out.contains(&i) {
                out.push(i);
            }
        }
    }
    out
}
async fn groups(Extension(s): Sv, AuthUser(u): AuthUser) -> Out {
    let mut out = vec![];
    for g in s.visible_groups(&u).await {
        out.push(group_out(&s, &g, &u).await);
    }
    ok(json!(out))
}
async fn group_create(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    if !Svc::can_schedule(&u) {
        return fb("Bạn không có quyền phân ca")?;
    }
    let d = validate(&jb(&body), &group_rules(), false)?;
    let ids = dedup(d.get("member_ids").unwrap_or(&Value::Null));
    check_members(&s, &u, &ids).await?;
    let t = now_ts();
    let name = d["name"].as_str().unwrap_or("").to_string();
    let mgr = d.get("manager_id").and_then(|x| x.as_i64()).filter(|x| *x != 0).unwrap_or(u.id);
    let desc = d.get("description").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map_or(P::N, |x| P::S(x.into()));
    let gid = s.insert("att_groups", vec![
        ("name", P::S(name.clone())), ("description", desc), ("manager_id", P::I(mgr)), ("schedule_only", P::I(d.get("schedule_only").and_then(|x| x.as_i64()).unwrap_or(0))),
        ("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]).await?;
    save_members(&s, gid, &ids).await?;
    s.audit(u.id, "attendance.group.create", "attendance_group", Some(gid), &format!("Tạo nhóm phân ca “{name}” ({} người)", ids.len())).await;
    ok(json!({ "id": gid }))
}
async fn group_update(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(g) = s.get_group(id).await else { return nfd("Không tìm thấy nhóm")? };
    if !s.can_schedule_group(&u, &g).await {
        return fb("Bạn không phụ trách phân ca nhóm này")?;
    }
    let d = validate(&jb(&body), &group_rules(), true)?;
    let mut ids: Option<Vec<i64>> = None;
    if d.get("member_ids").is_some_and(js_truthy) {
        let v = dedup(&d["member_ids"]);
        let cur = s.group_members(id).await;
        let fresh: Vec<i64> = v.iter().copied().filter(|x| !cur.contains(x)).collect();
        check_members(&s, &u, &fresh).await?;
        ids = Some(v);
    }
    let mut cols: Vec<(&str, P)> = d.iter().filter(|(k, _)| k.as_str() != "member_ids").map(|(k, v)| (k.as_str(), p_of(v))).collect();
    cols.push(("updated_at", P::S(now_ts())));
    s.update("att_groups", id, cols).await?;
    if let Some(v) = ids {
        save_members(&s, id, &v).await?;
    }
    let nm = d.get("name").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from).unwrap_or_else(|| vs(&g, "name"));
    s.audit(u.id, "attendance.group.update", "attendance_group", Some(id), &format!("Sửa nhóm phân ca “{nm}”")).await;
    ok(json!({ "ok": true }))
}
async fn group_delete(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    guard_csrf(&h)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(g) = s.get_group(id).await else { return nfd("Không tìm thấy nhóm")? };
    if !s.can_schedule_group(&u, &g).await {
        return fb("Bạn không phụ trách phân ca nhóm này")?;
    }
    let t = now_ts();
    s.update("att_groups", id, vec![("deleted_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
    s.audit(u.id, "attendance.group.delete", "attendance_group", Some(id), &format!("Xóa nhóm phân ca “{}” (giữ nguyên lịch đã phân)", vs(&g, "name"))).await;
    ok(json!({ "ok": true }))
}

// ================================================================ PHÂN CA
async fn load_group(s: &Svc, u: &User, gid: Option<i64>, edit: bool) -> crate::tables_svc::R<Value> {
    let g = match gid {
        Some(i) => s.get_group(i).await,
        None => None,
    };
    let Some(g) = g else { return nfd("Không tìm thấy nhóm phân ca") };
    let allowed = if edit { s.can_schedule_group(u, &g).await } else { s.can_view_group(u, &g).await };
    if !allowed {
        return fb(if edit { "Bạn không có quyền phân ca cho nhóm này" } else { "Bạn không có quyền xem lịch của nhóm này" });
    }
    Ok(g)
}
async fn cell_of(s: &Svc, uid: i64, date: &str) -> Option<Value> {
    one(&s.db, "SELECT * FROM att_schedules WHERE user_id = ? AND date = ? AND deleted_at IS NULL", &[P::I(uid), P::S(date.into())]).await
}
/// Ghi một ô lịch: shift_id → phân ca; is_off → “Nghỉ”; cả hai trống → xóa ô. Trả 1 nếu có thay đổi.
#[allow(clippy::too_many_arguments)]
async fn write_cell(s: &Svc, uid: i64, date: &str, shift_id: Option<i64>, is_off: bool, group_id: Option<i64>, user_id: i64, status: &str, note: Option<String>) -> crate::tables_svc::R<i64> {
    let ex = cell_of(s, uid, date).await;
    let t = now_ts();
    if shift_id.is_none() && !is_off {
        if let Some(e) = ex {
            s.update("att_schedules", vi(&e, "id"), vec![("deleted_at", P::S(t.clone())), ("updated_at", P::S(t))]).await?;
            return Ok(1);
        }
        return Ok(0);
    }
    let off = (is_off && shift_id.is_none()) as i64;
    let sid = shift_id.map_or(P::N, P::I);
    if let Some(e) = ex {
        if nf(&e, "shift_id") == shift_id && vi(&e, "is_off") == off && vs(&e, "status") == status {
            return Ok(0);
        }
        let gid = group_id.or_else(|| nf(&e, "group_id")).map_or(P::N, P::I);
        let note_p = match note { Some(n) => P::S(n), None => p_of(&e["note"]) };
        s.update("att_schedules", vi(&e, "id"), vec![("shift_id", sid), ("is_off", P::I(off)), ("status", P::S(status.into())), ("group_id", gid), ("note", note_p), ("updated_at", P::S(t))]).await?;
        return Ok(1);
    }
    s.insert("att_schedules", vec![
        ("user_id", P::I(uid)), ("date", P::S(date.into())), ("shift_id", sid), ("is_off", P::I(off)), ("status", P::S(status.into())), ("group_id", group_id.map_or(P::N, P::I)),
        ("note", note.map_or(P::N, P::S)), ("created_by", P::I(user_id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]).await?;
    Ok(1)
}
fn ints(ids: &[i64]) -> Vec<P> {
    ids.iter().map(|i| P::I(*i)).collect()
}

async fn schedule_get(Extension(s): Sv, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let gid = q.get("group_id").and_then(|x| x.trim().parse::<i64>().ok());
    let g = load_group(&s, &u, gid, false).await?;
    let (month, from, to) = Svc::month_range(q.get("month").map(String::as_str));
    let can_edit = s.can_schedule_group(&u, &g).await;
    let gid = vi(&g, "id");
    let ids = s.group_members(gid).await;
    let mut members = vec![];
    for id in &ids {
        if let Some(x) = s.user_info(*id).await {
            members.push(json!({ "id": x["id"], "full_name": x["full_name"], "username": x["username"], "title": x["title"], "department_name": x["department_name"] }));
        }
    }
    let cells = if ids.is_empty() { vec![] } else {
        let mut ps = vec![P::S(from.clone()), P::S(to.clone())];
        ps.extend(ints(&ids));
        all(&s.db, &format!("SELECT id, user_id, date, shift_id, is_off, status, note FROM att_schedules WHERE deleted_at IS NULL AND date BETWEEN ? AND ? AND user_id IN ({}) {}", in_list(&ids), if can_edit { "" } else { "AND status = 'published'" }), &ps).await
    };
    let hol: HashMap<String, String> = all(&s.db, "SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?", &[P::S(from.clone()), P::S(to.clone())]).await.iter().map(|h| (vs(h, "date"), vs(h, "name"))).collect();
    let cal = s.calendar().await;
    let days: Vec<Value> = E::month_days(&month).iter().map(|d| json!({ "date": d, "dow": E::dow(d), "holiday": hol.get(d), "working": cal.is_working_day(d) })).collect();
    let swaps = if ids.is_empty() { vec![] } else {
        let mut ps = ints(&ids);
        ps.extend([P::S(from.clone()), P::S(to.clone()), P::S(from.clone()), P::S(to.clone())]);
        all(&s.db, &format!("SELECT s.*, a.full_name AS requester_name, b.full_name AS target_name FROM att_swaps s JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id \
            WHERE s.deleted_at IS NULL AND s.status = 'pending' AND (s.requester_id IN ({})) AND (s.date BETWEEN ? AND ? OR s.target_date BETWEEN ? AND ?)", in_list(&ids)), &ps).await
    };
    let unavailable: Vec<Value> = s.unavailable_in(&ids, &from, &to).await.iter().map(|x| {
        let see = can_edit || vi(x, "user_id") == u.id;
        json!({ "id": x["id"], "user_id": x["user_id"], "from_date": x["from_date"], "to_date": x["to_date"], "from_time": x["from_time"], "to_time": x["to_time"], "reason": if see { x["reason"].clone() } else { Value::Null } })
    }).collect();
    let locks = all(&s.db, "SELECT l.*, u.full_name AS created_by_name FROM att_schedule_locks l LEFT JOIN users u ON u.id = l.created_by \
        WHERE l.deleted_at IS NULL AND (l.group_id IS NULL OR l.group_id = ?) AND l.from_date <= ? AND l.to_date >= ? ORDER BY l.from_date", &[P::I(gid), P::S(to.clone()), P::S(from.clone())]).await;
    let open = all(&s.db, "SELECT o.*, s.code AS shift_code, s.name AS shift_name, s.color AS shift_color, \
        (SELECT COUNT(*) FROM att_open_claims c WHERE c.open_id = o.id AND c.status = 'approved') AS approved_count, \
        (SELECT COUNT(*) FROM att_open_claims c WHERE c.open_id = o.id AND c.status = 'pending') AS pending_count, \
        (SELECT c.status FROM att_open_claims c WHERE c.open_id = o.id AND c.user_id = ? ORDER BY c.id DESC LIMIT 1) AS my_claim \
        FROM att_open_shifts o LEFT JOIN att_shifts s ON s.id = o.shift_id \
        WHERE o.deleted_at IS NULL AND o.group_id = ? AND o.date BETWEEN ? AND ? AND o.status <> 'cancelled' ORDER BY o.date", &[P::I(u.id), P::I(gid), P::S(from.clone()), P::S(to.clone())]).await;
    let drafts = cells.iter().filter(|c| vs(c, "status") != "published").count();
    ok(json!({
        "month": month, "from": from, "to": to, "group": group_out(&s, &g, &u).await, "members": members, "days": days, "cells": cells, "can_edit": can_edit, "locked": s.is_locked(&month).await,
        "drafts": drafts, "shifts": s.all_shifts(true).await.iter().map(Svc::decorate_shift).collect::<Vec<_>>(), "swaps": swaps,
        "unavailable": unavailable, "schedule_locks": locks, "open_shifts": open, "is_member": ids.contains(&u.id),
    }))
}

async fn schedule_put(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let d = validate(&jb(&body), &[rule("group_id", "Nhóm", T::I(None, None)).req(), rule("items", "Danh sách ô", T::A).req()], false)?;
    let g = load_group(&s, &u, d["group_id"].as_i64(), true).await?;
    let gid = vi(&g, "id");
    let raw = d["items"].as_array().cloned().unwrap_or_default();
    if raw.is_empty() {
        return bd("Chưa có ô lịch nào")?;
    }
    if raw.len() > 2000 {
        return bd("Tối đa 2.000 ô mỗi lần lưu")?;
    }
    let mem: HashSet<i64> = s.group_members(gid).await.into_iter().collect();
    let shifts: HashMap<i64, Value> = s.all_shifts(true).await.into_iter().map(|x| (vi(&x, "id"), x)).collect();
    let gname = vs(&g, "name");
    let mut items: Vec<(i64, String, Option<i64>, bool)> = vec![];
    for it in &raw {
        let uid = to_int(&it["user_id"]).unwrap_or(0);
        let date = str_of(it.get("date").filter(|x| !x.is_null()).unwrap_or(&json!("")));
        let sid = if js_truthy(&it["shift_id"]) { to_int(&it["shift_id"]) } else { None };
        if !mem.contains(&uid) {
            return bd(format!("Nhân sự #{} không thuộc nhóm “{gname}”", if it["user_id"].is_null() { "undefined".to_string() } else { str_of(&it["user_id"]) }))?;
        }
        if !E::is_date(&date) {
            return bd(format!("Ngày không hợp lệ: {date}"))?;
        }
        if let Some(x) = sid {
            if shifts.get(&x).is_none() {
                return bd("Ca làm việc không hợp lệ hoặc đã ngừng sử dụng")?;
            }
        }
        s.assert_open(&date, "phân ca").await?;
        s.assert_schedule_open(&date, Some(gid), "phân ca").await?;
        items.push((uid, date, sid, js_truthy(&it["is_off"])));
    }
    let mut warnings: Vec<String> = vec![];
    if items.iter().any(|i| i.2.is_some()) {
        let mut dates: Vec<&String> = items.iter().filter(|i| i.2.is_some()).map(|i| &i.1).collect();
        dates.sort();
        let mut uids: Vec<i64> = items.iter().map(|i| i.0).collect();
        uids.sort();
        uids.dedup();
        let un = s.unavailable_in(&uids, dates[0], dates[dates.len() - 1]).await;
        for it in items.iter().filter(|x| x.2.is_some()) {
            if let Some(x) = un.iter().find(|x| vi(x, "user_id") == it.0 && vs(x, "from_date") <= it.1 && vs(x, "to_date") >= it.1) {
                let ft = vs(x, "from_time");
                let reason = vs(x, "reason");
                warnings.push(format!("{} đã khai báo không sẵn sàng ngày {}{}{}", s.name_of(Some(it.0)).await, fmt_d(&it.1),
                    if ft.is_empty() { String::new() } else { format!(" ({ft}–{})", vs(x, "to_time")) }, if reason.is_empty() { String::new() } else { format!(": {reason}") }));
            }
        }
    }
    let mut changed = 0;
    for it in &items {
        changed += write_cell(&s, it.0, &it.1, it.2, it.3, Some(gid), u.id, "draft", None).await?;
    }
    if changed > 0 {
        let desc = if items.len() == 1 {
            let it = &items[0];
            format!("{} ngày {}: {}", s.name_of(Some(it.0)).await, fmt_d(&it.1), match it.2 { Some(x) => vs(&shifts[&x], "code"), None if it.3 => "Nghỉ".into(), None => "xóa ca".into() })
        } else { format!("{changed} ô") };
        s.audit(u.id, "attendance.schedule.update", "attendance_group", Some(gid), &format!("Phân ca nhóm “{gname}”: {desc}")).await;
    }
    ok(json!({ "ok": true, "changed": changed, "warnings": warnings }))
}

async fn copy_week(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let d = validate(&jb(&body), &[
        rule("group_id", "Nhóm", T::I(None, None)).req(), rule("source_start", "Tuần nguồn", T::D).req(), rule("target_start", "Tuần đích", T::D).req(),
        rule("weeks", "Số tuần", T::I(Some(1), Some(8))).def(json!(1)),
    ], false)?;
    let g = load_group(&s, &u, d["group_id"].as_i64(), true).await?;
    let gid = vi(&g, "id");
    let weeks = d["weeks"].as_i64().unwrap_or(1);
    let monday = |x: &str| E::add_days(x, -((E::dow(x) + 6) % 7));
    let src = monday(d["source_start"].as_str().unwrap_or(""));
    let dst = monday(d["target_start"].as_str().unwrap_or(""));
    if src == dst {
        return bd("Tuần đích phải khác tuần nguồn")?;
    }
    let ids = s.group_members(gid).await;
    for w in 0..weeks {
        for i in 0..7 {
            let x = E::add_days(&dst, w * 7 + i);
            s.assert_open(&x, "sao chép lịch").await?;
            s.assert_schedule_open(&x, Some(gid), "sao chép lịch").await?;
        }
    }
    let mut changed = 0;
    for uid in &ids {
        for i in 0..7 {
            let c = cell_of(&s, *uid, &E::add_days(&src, i)).await;
            for w in 0..weeks {
                changed += write_cell(&s, *uid, &E::add_days(&dst, w * 7 + i), c.as_ref().and_then(|c| nf(c, "shift_id")), c.as_ref().is_some_and(|c| vi(c, "is_off") != 0), Some(gid), u.id, "draft", None).await?;
            }
        }
    }
    s.audit(u.id, "attendance.schedule.copy", "attendance_group", Some(gid), &format!("Sao chép lịch tuần {} → {weeks} tuần từ {} (nhóm “{}”, {changed} ô)", fmt_d(&src), fmt_d(&dst), vs(&g, "name"))).await;
    ok(json!({ "ok": true, "changed": changed, "source_start": src, "target_start": dst }))
}

async fn publish(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let d = validate(&jb(&body), &[rule("group_id", "", T::I(None, None)).req(), rule("month", "Tháng", T::S(0, Pat::Month)).req()], false)?;
    let g = load_group(&s, &u, d["group_id"].as_i64(), true).await?;
    let gid = vi(&g, "id");
    let (month, from, to) = Svc::month_range(d["month"].as_str());
    let ids = s.group_members(gid).await;
    if ids.is_empty() {
        return bd("Nhóm chưa có thành viên")?;
    }
    let mut ps = vec![P::S(from.clone()), P::S(to.clone())];
    ps.extend(ints(&ids));
    let drafts = all(&s.db, &format!("SELECT * FROM att_schedules WHERE deleted_at IS NULL AND status <> 'published' AND date BETWEEN ? AND ? AND user_id IN ({})", in_list(&ids)), &ps).await;
    if drafts.is_empty() {
        return bd("Không có thay đổi nào chưa xuất bản trong tháng này")?;
    }
    let t = now_ts();
    let mut by_user: Vec<(i64, i64)> = vec![];
    for c in &drafts {
        s.update("att_schedules", vi(c, "id"), vec![("status", P::S("published".into())), ("published_at", P::S(t.clone())), ("published_by", P::I(u.id)), ("updated_at", P::S(t.clone()))]).await?;
        let uid = vi(c, "user_id");
        match by_user.iter_mut().find(|x| x.0 == uid) {
            Some(x) => x.1 += 1,
            None => by_user.push((uid, 1)),
        }
    }
    let label = format!("{}/{}", &month[5..7], &month[0..4]);
    let gname = vs(&g, "name");
    for (uid, n) in &by_user {
        let total = count(&s.db, "SELECT COUNT(*) FROM att_schedules WHERE deleted_at IS NULL AND user_id = ? AND date BETWEEN ? AND ? AND shift_id IS NOT NULL", &[P::I(*uid), P::S(from.clone()), P::S(to.clone())]).await;
        s.notify(&[Some(*uid)], "attendance.schedule", &format!("Lịch làm việc tháng {label} ({gname}) đã được xuất bản"),
            &format!("{n} ô lịch mới/cập nhật; tổng {total} ca trong tháng. Xem chi tiết tại “Chấm công của tôi”."), &format!("/attendance?month={month}"), u.id).await;
    }
    s.audit(u.id, "attendance.schedule.publish", "attendance_group", Some(gid), &format!("Xuất bản lịch tháng {label} nhóm “{gname}” ({} ô, {} người)", drafts.len(), by_user.len())).await;
    ok(json!({ "ok": true, "published": drafts.len(), "notified": by_user.len() }))
}

// ================================================================ ĐỔI CA
const SWAP_SQL: &str = "SELECT s.*, a.full_name AS requester_name, b.full_name AS target_name, ap.full_name AS approver_name \
    FROM att_swaps s JOIN users a ON a.id = s.requester_id JOIN users b ON b.id = s.target_id LEFT JOIN users ap ON ap.id = s.approver_id";

async fn swap_row(s: &Svc, id: i64) -> Option<Value> {
    one(&s.db, &format!("{SWAP_SQL} WHERE s.id = ? AND s.deleted_at IS NULL"), &[P::I(id)]).await
}
async fn cell_label(s: &Svc, c: &Option<Value>) -> String {
    let Some(c) = c else { return "Không phân ca".into() };
    let sid = nf(c, "shift_id");
    if vi(c, "is_off") != 0 || sid.is_none() {
        return "Nghỉ".into();
    }
    let sid = sid.unwrap();
    let sh = match s.get_shift(sid).await {
        Some(x) => Some(x),
        None => one(&s.db, "SELECT * FROM att_shifts WHERE id = ?", &[P::I(sid)]).await,
    };
    sh.map_or("Ca đã xóa".into(), |x| format!("{} – {}", vs(&x, "code"), vs(&x, "name")))
}
async fn can_decide_swap(s: &Svc, u: &User, sw: &Value) -> bool {
    if vs(sw, "status") != "pending" {
        return false;
    }
    if nf(sw, "approver_id") == Some(u.id) || Svc::can_manage(u) {
        return true;
    }
    let g = match nf(sw, "group_id") {
        Some(i) if i != 0 => s.get_group(i).await,
        _ => None,
    };
    match g {
        Some(g) => s.can_schedule_group(u, &g).await && u.id != vi(sw, "requester_id") && u.id != vi(sw, "target_id"),
        None => false,
    }
}
async fn can_see_swap(s: &Svc, u: &User, sw: &Value) -> bool {
    [nf(sw, "requester_id"), nf(sw, "target_id"), nf(sw, "approver_id"), nf(sw, "decided_by")].contains(&Some(u.id))
        || can_decide_swap(s, u, sw).await || Svc::can_view_all(u) || s.can_view_user(u, vi(sw, "requester_id")).await
}
fn swap_dates(sw: &Value) -> Vec<String> {
    let a = vs(sw, "date");
    let b = vs(sw, "target_date");
    if a == b || b.is_empty() { vec![a] } else { vec![a, b] }
}
async fn decorate_swap(s: &Svc, sw: &Value, u: &User) -> Value {
    let mut cells = vec![];
    for d in swap_dates(sw) {
        let r = cell_of(s, vi(sw, "requester_id"), &d).await;
        let t = cell_of(s, vi(sw, "target_id"), &d).await;
        cells.push(json!({ "date": d, "requester": cell_label(s, &r).await, "target": cell_label(s, &t).await }));
    }
    obj_merge(sw, json!({
        "status_label": label_of(S::REQ_STATUS, &vs(sw, "status")), "cells": cells,
        "can": { "decide": can_decide_swap(s, u, sw).await, "cancel": vs(sw, "status") == "pending" && vi(sw, "requester_id") == u.id },
    }))
}

async fn swaps(Extension(s): Sv, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let scope = q.get("scope").map(String::as_str).filter(|x| !x.is_empty()).unwrap_or("mine");
    let mut wh = "s.deleted_at IS NULL".to_string();
    let mut ps: Vec<P> = vec![];
    if scope == "approve" {
        wh += " AND s.status = 'pending'";
    } else if scope == "all" {
        if !Svc::can_view_all(&u) && !Svc::can_schedule(&u) {
            return fb("Bạn không có quyền xem toàn bộ đề xuất đổi ca")?;
        }
    } else {
        wh += " AND (s.requester_id = ? OR s.target_id = ?)";
        ps.extend([P::I(u.id), P::I(u.id)]);
    }
    if let Some(st) = q.get("status").filter(|x| !label_of(S::REQ_STATUS, x).is_empty()) {
        wh += " AND s.status = ?";
        ps.push(P::S(st.clone()));
    }
    let rows = all(&s.db, &format!("{SWAP_SQL} WHERE {wh} ORDER BY s.id DESC LIMIT 500"), &ps).await;
    let mut out = vec![];
    for r in rows {
        if scope == "approve" && !can_decide_swap(&s, &u, &r).await {
            continue;
        }
        if scope == "all" && !can_see_swap(&s, &u, &r).await {
            continue;
        }
        out.push(decorate_swap(&s, &r, &u).await);
    }
    ok(json!(out))
}
async fn swap_get(Extension(s): Sv, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(sw) = swap_row(&s, id).await else { return nfd("Không tìm thấy đề xuất đổi ca")? };
    if !can_see_swap(&s, &u, &sw).await {
        return fb("Bạn không có quyền xem đề xuất này")?;
    }
    ok(obj_merge(&decorate_swap(&s, &sw, &u).await, json!({ "history": s.history_of("swap", id).await })))
}
async fn swap_create(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let d = validate(&jb(&body), &[
        rule("target_user_id", "Người đổi ca", T::I(None, None)).req(), rule("date", "Ngày đổi ca", T::D).req(), rule("target_date", "Ngày trả ca", T::D),
        rule("reason", "Lý do", T::S(2000, Pat::No)).req(),
    ], false)?;
    let me = u.id;
    let target = d["target_user_id"].as_i64().unwrap_or(0);
    let date = vs(&Value::Object(d.clone()), "date");
    let tdate = d.get("target_date").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).unwrap_or(&date).to_string();
    let reason = vs(&Value::Object(d.clone()), "reason");
    if target == me {
        return bd("Không thể đổi ca với chính mình")?;
    }
    if !s.is_active(target).await {
        return bd("Người đổi ca không hợp lệ")?;
    }
    let td = today();
    if date < td || tdate < td {
        return bd("Chỉ đổi ca cho ngày từ hôm nay trở đi")?;
    }
    let dates = swap_dates(&json!({ "date": date, "target_date": tdate }));
    for x in &dates {
        s.assert_open(x, "đổi ca").await?;
        s.assert_schedule_open(x, None, "đổi ca").await?;
    }
    let mine = cell_of(&s, me, &date).await;
    if mine.as_ref().and_then(|m| nf(m, "shift_id")).is_none() {
        return bd(format!("Bạn không có ca được phân ngày {} để đổi", fmt_d(&date)))?;
    }
    let mut differs = false;
    for x in &dates {
        let key = |c: Option<Value>| c.map_or(String::new(), |c| format!("{}|{}", c["shift_id"], c["is_off"]));
        if key(cell_of(&s, me, x).await) != key(cell_of(&s, target, x).await) {
            differs = true;
        }
    }
    if !differs {
        return bd("Lịch của hai người trong (các) ngày đã chọn giống nhau — không có gì để đổi")?;
    }
    if count(&s.db, "SELECT 1 FROM att_swaps WHERE deleted_at IS NULL AND status = 'pending' AND requester_id = ? AND date = ?", &[P::I(me), P::S(date.clone())]).await > 0 {
        return cf("Bạn đã có đề xuất đổi ca ngày này đang chờ duyệt")?;
    }
    let grp = one(&s.db, "SELECT g.* FROM att_groups g JOIN att_group_members a ON a.group_id = g.id AND a.user_id = ? JOIN att_group_members b ON b.group_id = g.id AND b.user_id = ? WHERE g.deleted_at IS NULL ORDER BY g.id LIMIT 1", &[P::I(me), P::I(target)]).await;
    let mgr = grp.as_ref().and_then(|g| nf(g, "manager_id")).filter(|m| *m != 0 && *m != me && *m != target);
    let mut approver = match mgr {
        Some(m) if s.is_active(m).await => Some(m),
        _ => s.approver_for(me).await,
    };
    if approver == Some(target) {
        approver = s.approver_for(target).await;
    }
    let Some(approver) = approver else { return bd(format!("Chưa xác định được người duyệt (quản lý trực tiếp). Liên hệ {}.", platform_core::cau_hinh::phong_hc(&s.db).await))? };
    let t = now_ts();
    let id = s.insert("att_swaps", vec![
        ("requester_id", P::I(me)), ("target_id", P::I(target)), ("date", P::S(date.clone())), ("target_date", P::S(tdate.clone())),
        ("group_id", grp.as_ref().map_or(P::N, |g| P::I(vi(g, "id")))), ("reason", P::S(reason.clone())), ("status", P::S("pending".into())), ("approver_id", P::I(approver)),
        ("created_by", P::I(me)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]).await?;
    let tname = s.name_of(Some(target)).await;
    s.hist("swap", id, Some(me), "create", &format!("đề xuất đổi ca với {tname} ngày {}{}", fmt_d(&date), if tdate != date { format!(", trả ca ngày {}", fmt_d(&tdate)) } else { String::new() })).await;
    let my_name = s.name_of(Some(me)).await;
    s.notify(&[Some(approver)], "attendance.swap", &format!("{my_name} đề xuất đổi ca ngày {}", fmt_d(&date)), &format!("Đổi với {tname} — {reason}"), &link_of("swap", id), me).await;
    s.notify(&[Some(target)], "attendance.swap", &format!("{my_name} đề xuất đổi ca với bạn ngày {}", fmt_d(&date)), &format!("{reason}. Người duyệt: {}.", s.name_of(Some(approver)).await), &link_of("swap", id), me).await;
    s.audit(me, "attendance.swap.create", "attendance_swap", Some(id), &format!("Đề xuất đổi ca với {tname} ngày {}", fmt_d(&date))).await;
    ok(json!({ "id": id, "approver_id": approver }))
}
async fn swap_approve(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(sw) = swap_row(&s, id).await else { return nfd("Không tìm thấy đề xuất đổi ca")? };
    if !can_decide_swap(&s, &u, &sw).await {
        return fb("Bạn không có thẩm quyền duyệt đề xuất đổi ca này")?;
    }
    let d = validate(&jb(&body), &[rule("note", "", T::S(2000, Pat::No))], false)?;
    let note = d.get("note").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from);
    let gid = nf(&sw, "group_id").filter(|g| *g != 0);
    let (rq, tg) = (vi(&sw, "requester_id"), vi(&sw, "target_id"));
    let dates = swap_dates(&sw);
    for x in &dates {
        s.assert_open(x, "đổi ca").await?;
        s.assert_schedule_open(x, gid, "đổi ca").await?;
    }
    let tag = format!("Đổi ca #{id}");
    for x in &dates {
        let a = cell_of(&s, rq, x).await;
        let b = cell_of(&s, tg, x).await;
        write_cell(&s, rq, x, b.as_ref().and_then(|c| nf(c, "shift_id")), b.as_ref().is_some_and(|c| vi(c, "is_off") != 0), gid, u.id, "published", Some(tag.clone())).await?;
        write_cell(&s, tg, x, a.as_ref().and_then(|c| nf(c, "shift_id")), a.as_ref().is_some_and(|c| vi(c, "is_off") != 0), gid, u.id, "published", Some(tag.clone())).await?;
    }
    let t = now_ts();
    s.update("att_swaps", id, vec![("status", P::S("approved".into())), ("decided_by", P::I(u.id)), ("decided_at", P::S(t.clone())), ("decision_note", note.clone().map_or(P::N, P::S)), ("updated_at", P::S(t))]).await?;
    s.hist("swap", id, Some(u.id), "approve", &format!("duyệt đổi ca{}", note.as_ref().map_or(String::new(), |n| format!(": {n}")))).await;
    let (rn, tn) = (vs(&sw, "requester_name"), vs(&sw, "target_name"));
    s.notify(&[Some(rq), Some(tg)], "attendance.swap", &format!("Đã duyệt đổi ca ngày {}: {rn} ↔ {tn}", fmt_d(&vs(&sw, "date"))), note.as_deref().unwrap_or("Lịch làm việc đã được cập nhật."), &link_of("swap", id), u.id).await;
    s.audit(u.id, "attendance.swap.approve", "attendance_swap", Some(id), &format!("Duyệt đổi ca {rn} ↔ {tn} ngày {}", fmt_d(&vs(&sw, "date")))).await;
    ok(json!({ "ok": true }))
}
async fn swap_reject(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    guard_csrf(&h)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(sw) = swap_row(&s, id).await else { return nfd("Không tìm thấy đề xuất đổi ca")? };
    let is_target = vs(&sw, "status") == "pending" && vi(&sw, "target_id") == u.id;
    let decide = can_decide_swap(&s, &u, &sw).await;
    if !decide && !is_target {
        return fb("Bạn không có thẩm quyền từ chối đề xuất đổi ca này")?;
    }
    let d = validate(&jb(&body), &[rule("reason", "Lý do", T::S(2000, Pat::No)).req()], false)?;
    let reason = vs(&Value::Object(d), "reason");
    let t = now_ts();
    s.update("att_swaps", id, vec![("status", P::S("rejected".into())), ("decided_by", P::I(u.id)), ("decided_at", P::S(t.clone())), ("decision_note", P::S(reason.clone())), ("updated_at", P::S(t))]).await?;
    s.hist("swap", id, Some(u.id), "reject", &format!("{}: {reason}", if is_target && !decide { "không đồng ý đổi ca" } else { "không duyệt" })).await;
    s.notify(&[nf(&sw, "requester_id"), nf(&sw, "target_id"), nf(&sw, "approver_id")], "attendance.swap", &format!("Đề xuất đổi ca ngày {} không được chấp thuận", fmt_d(&vs(&sw, "date"))), &reason, &link_of("swap", id), u.id).await;
    s.audit(u.id, "attendance.swap.reject", "attendance_swap", Some(id), &format!("Từ chối đổi ca {} ↔ {}: {reason}", vs(&sw, "requester_name"), vs(&sw, "target_name"))).await;
    ok(json!({ "ok": true }))
}
async fn swap_cancel(Extension(s): Sv, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    guard_csrf(&h)?;
    let Some(id) = id_of(&id) else { return missing()? };
    let Some(sw) = swap_row(&s, id).await else { return nfd("Không tìm thấy đề xuất đổi ca")? };
    if vi(&sw, "requester_id") != u.id || vs(&sw, "status") != "pending" {
        return fb("Chỉ người đề xuất được hủy đề xuất đang chờ duyệt")?;
    }
    s.update("att_swaps", id, vec![("status", P::S("cancelled".into())), ("updated_at", P::S(now_ts()))]).await?;
    s.hist("swap", id, Some(u.id), "cancel", "hủy đề xuất").await;
    s.audit(u.id, "attendance.swap.cancel", "attendance_swap", Some(id), "Hủy đề xuất đổi ca").await;
    ok(json!({ "ok": true }))
}
