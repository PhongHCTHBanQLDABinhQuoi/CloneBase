//! r_requests — đề xuất chấm công (corrections), làm thêm giờ (overtime), nhập máy chấm công, nhật ký chấm công,
//! chấm công của tôi, vi phạm, bảng công tháng. Port `server/modules/attendance/routes.js` dòng 559–1201.
//! Kiểm quyền 2 lớp: per-request (`Svc::need_manage`, `can_view_all`) + per-object (`can_view_user`, `decide`,
//! `approval_state.can`); bảng công đã chốt khóa dữ liệu (`assert_open`) kể cả admin.
//! Xuất `?format=csv|xlsx` (làm thêm giờ, bảng công) chuyển proxy sang Node.

use super::engine as E;
use super::engine::{fnum, nv, round2};
use super::svc::{bd, cf, fb, fmt_d, fmt_n, label_of, nfd, today, Svc, CORR_KINDS, OT_COMP, PERM_MANAGE, REQ_STATUS};
use crate::auth::AuthUser;
use crate::meetings::{csv_response, guard_csrf, ok, Out};
use crate::tables_svc::{all, count, now_ts, one, parse_json, run, unaccent, vi, vs, P, R};
use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Extension, Json, Router};
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

type Q = Query<HashMap<String, String>>;

pub fn routes() -> Router<crate::AppState> {
    // Khai bằng string literal (không `format!`) để kiem-tuyen-gateway.mjs nhận diện tuyến Rust;
    // tĩnh (/overtime/preview, /timesheet/*) khai trước {id} để "tĩnh thắng tham số".
    Router::new()
        // đề xuất chấm công
        .route("/api/attendance/corrections", get(corr_list).post(corr_create))
        .route("/api/attendance/corrections/{id}", get(corr_detail))
        .route("/api/attendance/corrections/{id}/approve", post(corr_approve))
        .route("/api/attendance/corrections/{id}/reject", post(corr_reject))
        .route("/api/attendance/corrections/{id}/cancel", post(corr_cancel))
        // làm thêm giờ (tĩnh /preview trước {id})
        .route("/api/attendance/overtime", get(ot_list).post(ot_create))
        .route("/api/attendance/overtime/preview", get(ot_preview))
        .route("/api/attendance/overtime/{id}", get(ot_detail))
        .route("/api/attendance/overtime/{id}/approve", post(ot_approve))
        .route("/api/attendance/overtime/{id}/reject", post(ot_reject))
        .route("/api/attendance/overtime/{id}/cancel", post(ot_cancel))
        .route("/api/attendance/overtime/{id}/revoke", post(ot_revoke))
        .route("/api/attendance/overtime/{id}/actual", post(ot_actual))
        .route("/api/attendance/overtime/{id}/confirm-actual", post(ot_confirm_actual))
        // nhập máy chấm công, nhật ký
        .route("/api/attendance/import", post(import_csv).layer(DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/attendance/imports", get(imports_list))
        // Dòng 480 — máy chấm công tự đẩy lên: khai báo máy + tuyến nhận (xác thực bằng khóa thiết bị)
        .route("/api/attendance/devices", get(super::thiet_bi::list).post(super::thiet_bi::create))
        .route("/api/attendance/devices/{id}", axum::routing::put(super::thiet_bi::update).delete(super::thiet_bi::delete_one))
        .route("/api/attendance/devices/{id}/rotate-key", post(super::thiet_bi::rotate))
        .route("/api/attendance/devices/{id}/punches", post(super::thiet_bi::push))
        .route("/api/attendance/punches", get(punches_list))
        .route("/api/attendance/punches/{id}", delete(punch_delete))
        .route("/api/attendance/my", get(my))
        .route("/api/attendance/violations", get(violations))
        // bảng công tháng (tĩnh)
        .route("/api/attendance/timesheet", get(ts_get))
        .route("/api/attendance/timesheet/lock", post(ts_lock))
        .route("/api/attendance/timesheet/approvals", get(ts_approvals))
        .route("/api/attendance/timesheet/approve", post(ts_approve))
        .route("/api/attendance/timesheet/reject", post(ts_reject))
        .route("/api/attendance/timesheet/unlock", post(ts_unlock))
}

// ── tiện ích cục bộ ─────────────────────────────────────────────────────────────────────────────
fn pid(id: &str) -> R<i64> {
    if !id.is_empty() && id.bytes().all(|c| c.is_ascii_digit()) {
        id.parse().or_else(|_| nfd("Không tìm thấy"))
    } else {
        nfd("Không tìm thấy")
    }
}
fn body_of(b: Option<Json<Value>>) -> Value {
    b.map(|j| j.0).unwrap_or_else(|| json!({}))
}
fn link_of(t: &str, id: i64) -> String {
    format!("/attendance/requests?type={t}&open={id}")
}
/// Chỉ người duyệt được chỉ định (kể cả admin cũng không duyệt thay), chỉ khi đang chờ duyệt.
fn decide(x: &Value, u: &User) -> bool {
    vs(x, "status") == "pending" && vi(x, "approver_id") == u.id
}
fn pn(v: Option<i64>) -> P {
    v.map_or(P::N, P::I)
}
fn ps(v: &str) -> P {
    P::S(v.to_string())
}
fn pso(v: Option<&str>) -> P {
    match v {
        Some(s) if !s.is_empty() => P::S(s.to_string()),
        _ => P::N,
    }
}
fn nz(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64()).filter(|x| *x != 0)
}
fn js_round(x: f64) -> i64 {
    (x + 0.5).floor() as i64
}
fn is_month_q(s: &str) -> bool {
    s.len() == 7 && s.as_bytes()[4] == b'-' && s.bytes().enumerate().all(|(i, c)| i == 4 || c.is_ascii_digit())
}
fn qint(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|s| s.trim().parse::<i64>().ok()).filter(|x| *x != 0)
}
fn qs<'a>(q: &'a HashMap<String, String>, k: &str) -> &'a str {
    q.get(k).map(String::as_str).unwrap_or("")
}
fn month_label(m: &str) -> String {
    format!("{}/{}", &m[5..7], &m[0..4])
}

/// Chuỗi theo `validate` của Node: null/vắng ⇒ None (hoặc lỗi nếu bắt buộc); cắt khoảng trắng; kiểm tối đa.
fn vstr(b: &Value, k: &str, label: &str, required: bool, max: usize, trim: bool) -> R<Option<String>> {
    match b.get(k) {
        None | Some(Value::Null) => {
            if required {
                bd(format!("{label} là bắt buộc"))
            } else {
                Ok(None)
            }
        }
        Some(v) => {
            let mut s = match v {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            if trim {
                s = s.trim().to_string();
            }
            if required && s.is_empty() {
                return bd(format!("{label} là bắt buộc"));
            }
            if max > 0 && s.chars().count() > max {
                return bd(format!("{label} tối đa {max} ký tự"));
            }
            Ok(Some(s))
        }
    }
}
fn vhm(b: &Value, k: &str, label: &str, required: bool) -> R<Option<String>> {
    let v = vstr(b, k, label, required, 0, true)?;
    if let Some(s) = &v {
        if !s.is_empty() && !E::is_hm(s) {
            return bd(format!("{label} không đúng định dạng"));
        }
    }
    Ok(v.filter(|s| !s.is_empty()))
}
fn vdate(b: &Value, k: &str, label: &str, required: bool) -> R<Option<String>> {
    match b.get(k) {
        None | Some(Value::Null) => {
            if required {
                bd(format!("{label} là bắt buộc"))
            } else {
                Ok(None)
            }
        }
        Some(Value::String(s)) if s.is_empty() && !required => Ok(None),
        Some(v) => {
            let s: String = match v {
                Value::String(s) => s.chars().take(10).collect(),
                o => o.to_string().chars().take(10).collect(),
            };
            if !E::is_date(&s) {
                return bd(format!("{label} không phải ngày hợp lệ"));
            }
            Ok(Some(s))
        }
    }
}
fn vint_ids(b: &Value, k: &str) -> Vec<i64> {
    b.get(k).and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).collect()).unwrap_or_default()
}
fn vmonth(b: &Value) -> R<String> {
    let m = vstr(b, "month", "Tháng", true, 0, true)?.unwrap_or_default();
    if !is_month_q(&m) {
        return bd("Tháng không đúng định dạng");
    }
    Ok(m)
}

// ── Kiểm dữ liệu khớp `validate(body, schema)` của Node (core/http.js) ────────────────────────────
// Duyệt rule theo thứ tự khai; gom lỗi từng trường vào `details`; nếu có lỗi → 400 với
// body {"error": <thông điệp lỗi đầu tiên>, "details": {field: msg}} (badRequest(firstMsg, errors) của Node).
#[derive(Clone, Copy)]
enum VP {
    None,
    Hm,
    Month,
}
#[derive(Clone, Copy)]
enum VK {
    Str(usize, VP, bool), // max (0 = không giới hạn), pattern, trim
    Int,
    Bool,
    Date,
    Enum(&'static [&'static str]),
    ArrayInt,
}
struct VRule {
    key: &'static str,
    label: &'static str,
    req: bool,
    kind: VK,
}
const fn vr(key: &'static str, label: &'static str, req: bool, kind: VK) -> VRule {
    VRule { key, label, req, kind }
}

const CORR_KIND_KEYS: &[&str] = &["forgot", "wrong", "business", "other"];
const COMP_CHOICE_KEYS: &[&str] = &["pay", "comp"];

const R_CORR: &[VRule] = &[
    vr("date", "Ngày", true, VK::Date),
    vr("kind", "Loại đề xuất", true, VK::Enum(CORR_KIND_KEYS)),
    vr("check_in", "Giờ vào", false, VK::Str(0, VP::Hm, true)),
    vr("check_out", "Giờ ra", false, VK::Str(0, VP::Hm, true)),
    vr("reason", "Lý do / giải trình", true, VK::Str(2000, VP::None, true)),
    vr("file_ids", "file_ids", false, VK::ArrayInt),
];
const R_NOTE: &[VRule] = &[vr("note", "note", false, VK::Str(2000, VP::None, true))];
const R_REASON_REJECT: &[VRule] = &[vr("reason", "Lý do không duyệt", true, VK::Str(2000, VP::None, true))];
const R_REASON_REVOKE: &[VRule] = &[vr("reason", "Lý do thu hồi", true, VK::Str(2000, VP::None, true))];
const R_PUNCH_DEL: &[VRule] = &[vr("reason", "Lý do xóa", true, VK::Str(500, VP::None, true))];
const R_OT: &[VRule] = &[
    vr("user_id", "Người làm thêm", false, VK::Int),
    vr("date", "Ngày làm thêm", true, VK::Date),
    vr("start_time", "Từ giờ", true, VK::Str(0, VP::Hm, true)),
    vr("end_time", "Đến giờ", true, VK::Str(0, VP::Hm, true)),
    vr("reason", "Lý do, nội dung công việc", true, VK::Str(2000, VP::None, true)),
    vr("comp_choice", "Hình thức quy đổi", false, VK::Enum(COMP_CHOICE_KEYS)),
];
const R_OT_PREVIEW: &[VRule] = &[
    vr("user_id", "Người làm thêm", false, VK::Int),
    vr("date", "Ngày làm thêm", true, VK::Date),
    vr("start_time", "Từ giờ", true, VK::Str(0, VP::Hm, true)),
    vr("end_time", "Đến giờ", true, VK::Str(0, VP::Hm, true)),
    vr("comp_choice", "Hình thức quy đổi", false, VK::Enum(COMP_CHOICE_KEYS)),
];
const R_OT_ACTUAL: &[VRule] = &[
    vr("start_time", "Giờ bắt đầu thực tế", true, VK::Str(0, VP::Hm, true)),
    vr("end_time", "Giờ kết thúc thực tế", true, VK::Str(0, VP::Hm, true)),
    vr("note", "note", false, VK::Str(1000, VP::None, true)),
];
const R_OT_CONFIRM: &[VRule] = &[
    vr("start_time", "Giờ bắt đầu thực tế", false, VK::Str(0, VP::Hm, true)),
    vr("end_time", "Giờ kết thúc thực tế", false, VK::Str(0, VP::Hm, true)),
    vr("note", "note", false, VK::Str(1000, VP::None, true)),
];
const R_IMPORT: &[VRule] = &[
    vr("content", "Nội dung tệp", true, VK::Str(4 * 1024 * 1024, VP::None, false)),
    vr("file_name", "file_name", false, VK::Str(255, VP::None, true)),
    vr("dry_run", "dry_run", false, VK::Bool),
];
const R_TS_LOCK: &[VRule] = &[
    vr("month", "Tháng", true, VK::Str(0, VP::Month, true)),
    vr("note", "note", false, VK::Str(2000, VP::None, true)),
];
const R_TS_APPROVE: &[VRule] = &[
    vr("month", "Tháng", true, VK::Str(0, VP::Month, true)),
    vr("note", "note", false, VK::Str(2000, VP::None, true)),
    vr("department_ids", "department_ids", false, VK::ArrayInt),
];
const R_TS_REJECT: &[VRule] = &[
    vr("month", "Tháng", true, VK::Str(0, VP::Month, true)),
    vr("reason", "Lý do trả lại", true, VK::Str(2000, VP::None, true)),
];
const R_TS_UNLOCK: &[VRule] = &[
    vr("month", "Tháng", true, VK::Str(0, VP::Month, true)),
    vr("reason", "Lý do mở lại", true, VK::Str(2000, VP::None, true)),
];

fn num_val(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::Bool(b) => Some(*b as i64 as f64),
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                Some(0.0)
            } else {
                t.parse().ok()
            }
        }
        _ => None,
    }
    .filter(|x: &f64| x.is_finite())
}

/// 400 kèm `details` (map field→message) như `badRequest(msg, errors)` của Node.
fn vd_err(first: &str, details: &[(&'static str, String)]) -> Response {
    let map: Map<String, Value> = details.iter().map(|(k, v)| ((*k).to_string(), json!(v))).collect();
    (StatusCode::BAD_REQUEST, Json(json!({ "error": first, "details": Value::Object(map) }))).into_response()
}

fn validate(body: &Value, rules: &[VRule], partial: bool) -> Result<(), Response> {
    let mut errs: Vec<(&'static str, String)> = vec![];
    for r in rules {
        let Some(v0) = body.get(r.key) else {
            if !partial && r.req {
                errs.push((r.key, format!("{} là bắt buộc", r.label)));
            }
            continue;
        };
        let is_str = matches!(r.kind, VK::Str(..));
        // Node: `v === '' && type !== 'string'` ⇒ null; null (hoặc rỗng-không-string) + required ⇒ lỗi.
        let empty_non_str = matches!(v0, Value::String(s) if s.is_empty()) && !is_str;
        if empty_non_str || v0.is_null() {
            if r.req {
                errs.push((r.key, format!("{} là bắt buộc", r.label)));
            }
            continue;
        }
        let v = v0;
        match r.kind {
            VK::Str(max, pat, trim) => {
                let mut s = match v {
                    Value::String(s) => s.clone(),
                    other => other.to_string(),
                };
                if trim {
                    s = s.trim().to_string();
                }
                if r.req && s.is_empty() {
                    errs.push((r.key, format!("{} là bắt buộc", r.label)));
                } else if max > 0 && s.chars().count() > max {
                    errs.push((r.key, format!("{} tối đa {} ký tự", r.label, max)));
                } else {
                    let good = match pat {
                        VP::None => true,
                        VP::Hm => E::is_hm(&s),
                        VP::Month => is_month_q(&s),
                    };
                    if !s.is_empty() && !good {
                        errs.push((r.key, format!("{} không đúng định dạng", r.label)));
                    }
                }
            }
            VK::Int => match num_val(v) {
                Some(n) if n.fract() == 0.0 => {}
                _ => errs.push((r.key, format!("{} phải là số nguyên", r.label))),
            },
            VK::Bool => {}
            VK::Date => {
                let s: String = match v {
                    Value::String(s) => s.chars().take(10).collect(),
                    other => other.to_string().chars().take(10).collect(),
                };
                if !E::is_date(&s) {
                    errs.push((r.key, format!("{} không phải ngày hợp lệ", r.label)));
                }
            }
            VK::Enum(vals) => {
                if !v.as_str().is_some_and(|s| vals.contains(&s)) {
                    errs.push((r.key, format!("{} không hợp lệ", r.label)));
                }
            }
            VK::ArrayInt => {
                if !v.is_array() {
                    errs.push((r.key, format!("{} phải là danh sách", r.label)));
                }
            }
        }
    }
    if let Some((_, first)) = errs.first() {
        return Err(vd_err(first, &errs));
    }
    Ok(())
}

fn ctx_ip(h: &HeaderMap) -> String {
    let raw = h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(str::trim).filter(|s| !s.is_empty())
        .or_else(|| h.get("x-real-ip").and_then(|v| v.to_str().ok()).map(str::trim))
        .unwrap_or("");
    E::norm_ip(raw)
}

/// Đồng bộ quỹ nghỉ bù (module Nghỉ phép, `syncComp` của Node): giờ chọn nghỉ bù → cộng quỹ; đăng ký bị hủy/thu hồi
/// hoặc không còn giờ nghỉ bù → thu hồi. Cấu hình "chỉ tính giờ thực tế đã xác nhận" thì chỉ cộng sau khi xác nhận.
async fn sync_comp(s: &Svc, o: &Value, actor: i64) -> Option<Value> {
    let env = crate::timeoff::Env::load(&s.db).await;
    let id = vi(o, "id");
    let active = vs(o, "status") == "approved" && (!s.setting_bool("ot_require_actual").await || vs(o, "actual_status") == "confirmed");
    let c = if active { s.ot_compute(o, None).await } else { Value::Null };
    let hours = c["comp_hours"].as_f64().unwrap_or(0.0);
    let (grant, saved) = if hours <= 0.0 {
        let why = if vs(o, "status") != "approved" { "Đăng ký làm thêm giờ không còn hiệu lực" } else { "Không còn giờ quy đổi nghỉ bù" };
        if env.revoke_comp_grant("overtime", id, Some(actor), Some(why.into())).await.is_err() {
            tracing::warn!("thu hồi nghỉ bù của đăng ký làm thêm #{id} lỗi");
            return None;
        }
        (None, 0.0)
    } else {
        let date = vs(o, "date");
        let confirmed = if c["confirmed"] == json!(true) { " (giờ thực tế đã xác nhận)" } else { "" };
        let note = format!("Làm thêm {} {}–{}{confirmed}", fmt_d(&date), vs(&c, "start"), vs(&c, "end"));
        match env.upsert_comp_grant(vi(o, "user_id"), "overtime", id, &date, hours, Some(actor), Some(note)).await {
            Ok(g) => (g, hours),
            Err(_) => {
                tracing::warn!("cộng nghỉ bù cho đăng ký làm thêm #{id} lỗi");
                return None;
            }
        }
    };
    let gid = grant.as_ref().and_then(|g| g["grant_id"].as_i64()).map_or(P::N, P::I);
    if run(&s.db, "UPDATE att_overtime SET comp_hours = ?, comp_grant_id = ? WHERE id = ?", &[P::R(saved), gid, P::I(id)]).await.is_err() {
        tracing::warn!("ghi giờ nghỉ bù vào đăng ký làm thêm #{id} lỗi");
    }
    grant
}

// ── phạm vi danh sách đề xuất ───────────────────────────────────────────────────────────────────
async fn list_scope(s: &Svc, u: &User, alias: &str, q: &HashMap<String, String>) -> R<(String, Vec<P>)> {
    let scope = if qs(q, "scope").is_empty() { "mine" } else { qs(q, "scope") };
    if scope == "approve" {
        return Ok((format!("{alias}.approver_id = ? AND {alias}.status = 'pending'"), vec![P::I(u.id)]));
    }
    if scope == "all" || scope == "team" {
        if Svc::can_view_all(u) {
            return Ok(("1=1".into(), vec![]));
        }
        let ids: Vec<i64> = s.scope_users(u).await.iter().map(|x| vi(x, "id")).collect();
        if ids.is_empty() {
            return fb("Bạn không có quyền xem đề xuất của người khác");
        }
        let mut ps_: Vec<P> = ids.iter().map(|i| P::I(*i)).collect();
        ps_.push(P::I(u.id));
        return Ok((format!("({alias}.user_id IN ({}) OR {alias}.approver_id = ?)", vec!["?"; ids.len()].join(",")), ps_));
    }
    Ok((format!("{alias}.user_id = ?"), vec![P::I(u.id)]))
}

// ================================================================ ĐỀ XUẤT CHẤM CÔNG
const CORR_SEL: &str = "SELECT c.*, u.full_name, u.username, d.name AS department_name, ap.full_name AS approver_name, dc.full_name AS decided_name \
 FROM att_corrections c JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = c.department_id \
 LEFT JOIN users ap ON ap.id = c.approver_id LEFT JOIN users dc ON dc.id = c.decided_by WHERE c.id = ? AND c.deleted_at IS NULL";
async fn corr_row(s: &Svc, id: i64) -> Option<Value> {
    one(&s.db, CORR_SEL, &[P::I(id)]).await
}

async fn corr_list(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let (w0, p0) = list_scope(&s, &u, "c", &q).await?;
    let mut w = vec!["c.deleted_at IS NULL".to_string(), w0];
    let mut p = p0;
    let st = qs(&q, "status");
    if !st.is_empty() && !label_of(REQ_STATUS, st).is_empty() {
        w.push("c.status = ?".into());
        p.push(ps(st));
    }
    if is_month_q(qs(&q, "month")) {
        w.push("substr(c.date, 1, 7) = ?".into());
        p.push(ps(qs(&q, "month")));
    }
    if let Some(uid) = qint(&q, "user_id") {
        w.push("c.user_id = ?".into());
        p.push(P::I(uid));
    }
    let sql = format!("SELECT c.*, u.full_name, d.name AS department_name, ap.full_name AS approver_name FROM att_corrections c JOIN users u ON u.id = c.user_id \
        LEFT JOIN departments d ON d.id = c.department_id LEFT JOIN users ap ON ap.id = c.approver_id WHERE {} ORDER BY c.id DESC LIMIT 1000", w.join(" AND "));
    ok(Value::Array(all(&s.db, &sql, &p).await))
}

async fn corr_detail(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let id = pid(&id)?;
    let Some(c) = corr_row(&s, id).await else { return nfd("Không tìm thấy đề xuất chấm công") };
    // tầng per-object: người nộp / người duyệt / người quyết / người được xem bảng công của người nộp
    let can_see = vi(&c, "user_id") == u.id || vi(&c, "approver_id") == u.id || vi(&c, "decided_by") == u.id || s.can_view_user(&u, vi(&c, "user_id")).await;
    if !can_see {
        return fb("Bạn không có quyền xem đề xuất này");
    }
    let date = vs(&c, "date");
    let day = s.compute_range(&[vi(&c, "user_id")], &date, &date, None).await.remove(&vi(&c, "user_id")).and_then(|r| r.days.into_iter().next()).unwrap_or(Value::Null);
    let files = all(&s.db, "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name FROM files f LEFT JOIN users u ON u.id = f.uploaded_by \
        WHERE f.entity = 'attendance_correction' AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id", &[P::I(id)]).await;
    let mut out = c.clone();
    out["kind_label"] = json!(label_of(CORR_KINDS, &vs(&c, "kind")));
    out["day"] = day;
    out["history"] = json!(s.history_of("correction", id).await);
    out["files"] = json!(files);
    out["can"] = json!({ "decide": decide(&c, &u), "cancel": vs(&c, "status") == "pending" && vi(&c, "user_id") == u.id });
    ok(out)
}

async fn corr_create(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    validate(&b, R_CORR, false)?;
    let date = vdate(&b, "date", "Ngày", true)?.unwrap_or_default();
    let kind = vstr(&b, "kind", "Loại đề xuất", true, 0, true)?.unwrap_or_default();
    if label_of(CORR_KINDS, &kind).is_empty() {
        return bd("Loại đề xuất không hợp lệ");
    }
    let check_in = vhm(&b, "check_in", "Giờ vào", false)?;
    let check_out = vhm(&b, "check_out", "Giờ ra", false)?;
    let reason = vstr(&b, "reason", "Lý do / giải trình", true, 2000, true)?.unwrap_or_default();
    let file_ids = vint_ids(&b, "file_ids");
    let td = today();
    if date > td {
        return bd("Chỉ đề xuất chấm công cho ngày đã qua hoặc hôm nay");
    }
    if date < E::add_days(&td, -62) {
        return bd("Chỉ đề xuất chấm công trong vòng 62 ngày gần nhất");
    }
    s.assert_open(&date, "tự đề xuất chấm công").await?;
    if matches!(kind.as_str(), "forgot" | "wrong") && check_in.is_none() && check_out.is_none() {
        return bd("Nhập giờ vào và/hoặc giờ ra thực tế cần ghi nhận");
    }
    if count(&s.db, "SELECT 1 FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND user_id = ? AND date = ?", &[P::I(u.id), ps(&date)]).await > 0 {
        return cf(format!("Bạn đã có đề xuất chấm công ngày {} đang chờ duyệt", fmt_d(&date)));
    }
    let lim = s.num("correction_month_limit").await;
    if lim > 0.0 {
        let used = count(&s.db, "SELECT COUNT(*) FROM att_corrections WHERE deleted_at IS NULL AND status IN ('pending','approved') AND user_id = ? AND substr(date, 1, 7) = ?", &[P::I(u.id), ps(&date[..7])]).await;
        if used as f64 >= lim {
            return bd(format!("Mỗi tháng chỉ được tự đề xuất chấm công tối đa {} lần; tháng {}/{} bạn đã có {} đề xuất (chờ duyệt hoặc đã duyệt). Liên hệ người phụ trách chấm công để được chấm công hộ nếu có lý do chính đáng.", fmt_n(lim), &date[5..7], &date[0..4], used));
        }
    }
    let Some(approver) = s.approver_for(u.id).await else { return bd(format!("Chưa xác định được quản lý trực tiếp để duyệt. Liên hệ {}.", platform_core::cau_hinh::phong_hc(&s.db).await)) };
    let t = now_ts();
    let dept = s.user_info(u.id).await.and_then(|x| nz(&x, "department_id")).or(u.department_id);
    let id = s.insert("att_corrections", vec![
        ("user_id", P::I(u.id)), ("department_id", pn(dept)), ("date", ps(&date)), ("kind", ps(&kind)), ("check_in", pso(check_in.as_deref())),
        ("check_out", pso(check_out.as_deref())), ("reason", ps(&reason)), ("status", ps("pending")), ("approver_id", P::I(approver)),
        ("created_by", P::I(u.id)), ("created_at", ps(&t)), ("updated_at", ps(&t)),
    ]).await?;
    s.hist("correction", id, Some(u.id), "create", &format!("tự đề xuất chấm công ngày {} ({})", fmt_d(&date), label_of(CORR_KINDS, &kind))).await;
    if !file_ids.is_empty() {
        let mut p = vec![ps("attendance_correction"), P::I(id), P::I(u.id)];
        p.extend(file_ids.iter().map(|i| P::I(*i)));
        let _ = run(&s.db, &format!("UPDATE files SET entity = ?, entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN ({})", vec!["?"; file_ids.len()].join(",")), &p).await;
    }
    let full = one(&s.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(u.id)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default();
    let times = [check_in.as_ref().map(|x| format!("vào {x}")), check_out.as_ref().map(|x| format!("ra {x}"))].into_iter().flatten().collect::<Vec<_>>().join(", ");
    let kl = label_of(CORR_KINDS, &kind);
    let tm = if times.is_empty() { String::new() } else { format!(" ({times})") };
    s.notify(&[Some(approver)], "attendance.correction", &format!("{full} tự đề xuất chấm công ngày {}", fmt_d(&date)), &format!("{kl}{tm} — {reason}"), &link_of("correction", id), u.id).await;
    s.audit(u.id, "attendance.correction.create", "attendance_correction", Some(id), &format!("Tự đề xuất chấm công ngày {}: {kl}{tm}", fmt_d(&date))).await;
    ok(json!({ "id": id, "approver_id": approver, "approver_name": s.name_of(Some(approver)).await }))
}

fn not_decider_msg(c: &Value, what: &str) -> String {
    if vs(c, "status") != "pending" {
        format!("{what} không ở trạng thái chờ duyệt")
    } else {
        format!("Chỉ quản lý trực tiếp được phân công mới duyệt được{}", if what == "Đề xuất" { " đề xuất này" } else { "" })
    }
}

async fn corr_approve(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(c) = corr_row(&s, id).await else { return nfd("Không tìm thấy đề xuất chấm công") };
    if !decide(&c, &u) {
        return fb(&not_decider_msg(&c, "Đề xuất"));
    }
    let b = body_of(body);
    validate(&b, R_NOTE, false)?;
    let note = vstr(&b, "note", "Ghi chú", false, 2000, true)?.filter(|x| !x.is_empty());
    let date = vs(&c, "date");
    s.assert_open(&date, "duyệt đề xuất chấm công").await?;
    let t = now_ts();
    s.update("att_corrections", id, vec![("status", ps("approved")), ("decided_by", P::I(u.id)), ("decided_at", ps(&t)), ("decision_note", pso(note.as_deref())), ("updated_at", ps(&t))]).await?;
    s.hist("correction", id, Some(u.id), "approve", &format!("duyệt đề xuất{}", note.as_ref().map_or(String::new(), |n| format!(": {n}")))).await;
    let kl = label_of(CORR_KINDS, &vs(&c, "kind"));
    s.notify(&[nz(&c, "user_id")], "attendance.correction", &format!("Đề xuất chấm công ngày {} đã được duyệt", fmt_d(&date)), note.as_deref().unwrap_or(kl), &link_of("correction", id), u.id).await;
    s.audit(u.id, "attendance.correction.approve", "attendance_correction", Some(id), &format!("Duyệt đề xuất chấm công của {} ngày {}", vs(&c, "full_name"), fmt_d(&date))).await;
    ok(json!({ "ok": true }))
}

async fn corr_reject(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(c) = corr_row(&s, id).await else { return nfd("Không tìm thấy đề xuất chấm công") };
    if !decide(&c, &u) {
        return fb(&not_decider_msg(&c, "Đề xuất"));
    }
    let b = body_of(body);
    validate(&b, R_REASON_REJECT, false)?;
    let reason = vstr(&b, "reason", "Lý do không duyệt", true, 2000, true)?.unwrap_or_default();
    let date = vs(&c, "date");
    let t = now_ts();
    s.update("att_corrections", id, vec![("status", ps("rejected")), ("decided_by", P::I(u.id)), ("decided_at", ps(&t)), ("decision_note", ps(&reason)), ("updated_at", ps(&t))]).await?;
    s.hist("correction", id, Some(u.id), "reject", &format!("không duyệt: {reason}")).await;
    s.notify(&[nz(&c, "user_id")], "attendance.correction", &format!("Đề xuất chấm công ngày {} không được duyệt", fmt_d(&date)), &reason, &link_of("correction", id), u.id).await;
    s.audit(u.id, "attendance.correction.reject", "attendance_correction", Some(id), &format!("Không duyệt đề xuất chấm công của {} ngày {}: {reason}", vs(&c, "full_name"), fmt_d(&date))).await;
    ok(json!({ "ok": true }))
}

async fn corr_cancel(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(c) = corr_row(&s, id).await else { return nfd("Không tìm thấy đề xuất chấm công") };
    if vi(&c, "user_id") != u.id || vs(&c, "status") != "pending" {
        return fb("Chỉ người đề xuất được hủy đề xuất đang chờ duyệt");
    }
    let t = now_ts();
    s.update("att_corrections", id, vec![("status", ps("cancelled")), ("cancelled_at", ps(&t)), ("updated_at", ps(&t))]).await?;
    s.hist("correction", id, Some(u.id), "cancel", "hủy đề xuất").await;
    s.audit(u.id, "attendance.correction.cancel", "attendance_correction", Some(id), &format!("Hủy đề xuất chấm công ngày {}", fmt_d(&vs(&c, "date")))).await;
    ok(json!({ "ok": true }))
}

// ================================================================ LÀM THÊM GIỜ
const OT_SEL: &str = "SELECT o.*, u.full_name, d.name AS department_name, ap.full_name AS approver_name, ab.full_name AS actual_by_name FROM att_overtime o JOIN users u ON u.id = o.user_id \
 LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN users ap ON ap.id = o.approver_id LEFT JOIN users ab ON ab.id = o.actual_by WHERE o.id = ? AND o.deleted_at IS NULL";
async fn ot_row(s: &Svc, id: i64) -> Option<Value> {
    one(&s.db, OT_SEL, &[P::I(id)]).await
}

async fn comp_policy(s: &Svc) -> String {
    let p = s.setting_str("ot_comp_policy").await;
    let p = if p.is_empty() { "pay".to_string() } else { p };
    if label_of(OT_COMP, &p).is_empty() { "pay".into() } else { p }
}

struct Plan {
    uid: i64,
    hours: f64,
    policy: String,
    choice: Option<String>,
    compute: Value,
    day_type: String,
    w: Value,
}
impl Plan {
    fn json(&self) -> Value {
        let mut m = Map::new();
        m.insert("uid".into(), json!(self.uid));
        m.insert("hours".into(), nv(self.hours));
        m.insert("policy".into(), json!(self.policy));
        m.insert("choice".into(), json!(self.choice));
        m.insert("compute".into(), self.compute.clone());
        m.insert("day_type".into(), json!(self.day_type));
        if let Value::Object(w) = &self.w {
            for (k, v) in w {
                m.insert(k.clone(), v.clone());
            }
        }
        Value::Object(m)
    }
    fn warnings(&self) -> Vec<String> {
        self.w["warnings"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
    }
}

async fn ot_plan(s: &Svc, u: &User, uid_in: Option<i64>, date: &str, start: &str, end: &str, comp_choice: Option<&str>, exclude: i64) -> R<Plan> {
    let uid = uid_in.unwrap_or(u.id);
    if uid != u.id && !Svc::can_manage(u) && !s.manages(u, uid).await {
        return fb("Bạn chỉ đăng ký làm thêm giờ cho bản thân hoặc nhân sự do mình quản lý");
    }
    if s.user_info(uid).await.is_none() {
        return bd("Không tìm thấy nhân sự");
    }
    let hours = Svc::ot_hours(start, end);
    if hours <= 0.0 || hours > 16.0 {
        return bd("Khung giờ làm thêm không hợp lệ (tối đa 16 giờ một lần đăng ký)");
    }
    let sm = E::hm(start);
    let e = sm + (hours * 60.0).round() as i64;
    for o in all(&s.db, "SELECT * FROM att_overtime WHERE deleted_at IS NULL AND status IN ('pending','approved') AND user_id = ? AND date = ? AND id <> ?", &[P::I(uid), ps(date), P::I(exclude)]).await {
        let os = E::hm(&vs(&o, "start_time"));
        let oe = os + (fnum(&o, "hours") * 60.0).round() as i64;
        if sm < oe && os < e {
            return cf(format!("Trùng khung giờ với đăng ký làm thêm #{} ({}–{})", vi(&o, "id"), vs(&o, "start_time"), vs(&o, "end_time")));
        }
    }
    let policy = comp_policy(s).await;
    let choice = if policy == "choice" { Some(comp_choice.unwrap_or("pay").to_string()) } else { None };
    let probe = json!({ "date": date, "start_time": start, "end_time": end, "hours": hours, "comp_mode": policy, "comp_choice": choice });
    let cal = s.calendar().await;
    let compute = s.ot_compute(&probe, Some(&cal)).await;
    let w = s.ot_warnings(uid, date, hours, exclude).await;
    Ok(Plan { uid, hours, policy, choice, compute, day_type: cal.day_type(date), w })
}

/// Node (node:sqlite) emit cột REAL số nguyên không có `.0` (vd `2` thay `2.0`); sqlx đọc REAL → f64 → `2.0`.
/// Chuẩn hóa các cột REAL echo nguyên từ hàng để khớp JSON của Node.
fn norm_ot_reals(m: &mut Value) {
    for k in ["hours", "night_hours", "actual_hours", "comp_hours"] {
        if let Some(f) = m.get(k).and_then(Value::as_f64) {
            m[k] = nv(f);
        }
    }
}

async fn ot_out(s: &Svc, o: &Value, user: Option<&User>) -> Value {
    let mut m = o.clone();
    norm_ot_reals(&mut m);
    m["warnings"] = parse_json(o["warnings"].as_str(), json!([]));
    m["actual_check"] = parse_json(o["actual_check"].as_str(), Value::Null);
    m["compute"] = s.ot_compute(o, None).await;
    m["comp_mode_label"] = json!(match label_of(OT_COMP, &vs(o, "comp_mode")) { "" => vs(o, "comp_mode"), l => l.to_string() });
    let date = vs(o, "date");
    m["day_type"] = if vs(o, "day_type").is_empty() { json!(s.calendar().await.day_type(&date)) } else { o["day_type"].clone() };
    if let Some(user) = user {
        let own = vi(o, "user_id") == user.id || vi(o, "created_by") == user.id;
        let approved = vs(o, "status") == "approved";
        let not_confirmed = vs(o, "actual_status") != "confirmed";
        let unlocked = !s.is_locked(&date[..7]).await;
        let t = today();
        m["can"] = json!({
            "decide": decide(o, user),
            "cancel": vs(o, "status") == "pending" && own,
            "declare": approved && not_confirmed && own && date <= t && unlocked,
            "confirm": approved && not_confirmed && (vi(o, "approver_id") == user.id || Svc::can_manage(user)) && date <= t && unlocked,
            "revoke": approved && Svc::can_manage(user) && unlocked,
        });
    }
    m
}

/// Đối chiếu giờ làm thêm với dữ liệu chấm công (khung [bắt đầu − 2 giờ, kết thúc + 2 giờ]); lệch quá ngưỡng thì cảnh báo.
async fn punch_check(s: &Svc, o: &Value, start: &str, end: &str) -> Value {
    let tol = { let n = s.num("ot_actual_tolerance").await as i64; if n == 0 { 15 } else { n } };
    let date = vs(o, "date");
    let uid = vi(o, "user_id");
    let base = E::day_index(&date) * E::DAY;
    let sa = base + E::hm(start) * 60;
    let mut ea = base + E::hm(end) * 60;
    if ea <= sa {
        ea += E::DAY;
    }
    let hm_abs = |a: i64| E::abs_to_ts(a)[11..16].to_string();
    let ps_ = all(&s.db, "SELECT ts, kind, source FROM att_punches WHERE deleted_at IS NULL AND user_id = ? AND ts BETWEEN ? AND ? ORDER BY ts",
        &[P::I(uid), P::S(E::abs_to_ts(sa - 7200)), P::S(E::abs_to_ts(ea + 7200))]).await;
    let first = ps_.first().map(|p| E::ts_to_abs(&vs(p, "ts")));
    let last = ps_.last().map(|p| E::ts_to_abs(&vs(p, "ts")));
    let day = s.compute_range(&[uid], &date, &date, None).await.remove(&uid).and_then(|r| r.days.into_iter().next());
    let after_shift = day.as_ref().is_some_and(|d| !d["shift"].is_null() && d["expected_end"].as_str().is_some_and(|x| !x.is_empty() && (sa - E::ts_to_abs(x)).abs() <= 3600));
    let mut findings: Vec<Value> = vec![];
    if let (Some(first), Some(last)) = (first, last) {
        if !after_shift {
            let d_in = js_round((first - sa) as f64 / 60.0);
            findings.push(json!({ "ok": d_in <= tol, "text": if d_in <= tol { format!("Có lần chấm lúc {}, phù hợp giờ bắt đầu {start}", hm_abs(first)) } else { format!("Lần chấm sớm nhất lúc {}, muộn {d_in} phút so với giờ bắt đầu {start}", hm_abs(first)) } }));
        } else {
            let name = day.as_ref().map(|d| vs(&d["shift"], "name")).unwrap_or_default();
            findings.push(json!({ "ok": true, "text": format!("Làm thêm nối tiếp ca làm việc ({name}), không yêu cầu lần chấm lúc bắt đầu") }));
        }
        let d_out = js_round((ea - last) as f64 / 60.0);
        findings.push(json!({ "ok": d_out <= tol, "text": if d_out <= tol { format!("Có lần chấm lúc {}, phù hợp giờ kết thúc {end}", hm_abs(last)) } else { format!("Lần chấm muộn nhất lúc {}, sớm {d_out} phút so với giờ kết thúc {end}", hm_abs(last)) } }));
    } else {
        findings.push(json!({ "ok": false, "text": "Không có dữ liệu chấm công trong khung giờ làm thêm" }));
    }
    json!({
        "ok": findings.iter().all(|f| f["ok"] == json!(true)), "tolerance": tol,
        "punches": ps_.iter().map(|p| json!({ "ts": p["ts"], "kind": p["kind"], "source": p["source"] })).collect::<Vec<_>>(),
        "findings": findings, "punch_start": first.map(&hm_abs), "punch_end": last.map(&hm_abs),
    })
}

async fn ot_list(Extension(s): Extension<Svc>, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Query(q): Q, req: Request) -> Out {
    // Xuất xlsx: Node dựng workbook — chuyển proxy. csv đã port bên dưới.
    if qs(&q, "format") == "xlsx" {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let (w0, p0) = if qs(&q, "actual") == "declared" && qs(&q, "scope") == "approve" {
        ("o.approver_id = ?".to_string(), vec![P::I(u.id)])
    } else {
        list_scope(&s, &u, "o", &q).await?
    };
    let mut w = vec!["o.deleted_at IS NULL".to_string(), w0];
    let mut p = p0;
    let stt = qs(&q, "status");
    if !stt.is_empty() && !label_of(REQ_STATUS, stt).is_empty() {
        w.push("o.status = ?".into());
        p.push(ps(stt));
    }
    if qs(&q, "actual") == "declared" {
        w.push("o.status = 'approved' AND o.actual_status = 'declared'".into());
    }
    if qs(&q, "actual") == "none" {
        w.push("o.status = 'approved' AND o.actual_status IS NULL".into());
    }
    if is_month_q(qs(&q, "month")) {
        w.push("substr(o.date, 1, 7) = ?".into());
        p.push(ps(qs(&q, "month")));
    }
    if let Some(uid) = qint(&q, "user_id") {
        w.push("o.user_id = ?".into());
        p.push(P::I(uid));
    }
    let rows = all(&s.db, &format!("SELECT o.*, u.full_name, d.name AS department_name, ap.full_name AS approver_name FROM att_overtime o JOIN users u ON u.id = o.user_id \
        LEFT JOIN departments d ON d.id = o.department_id LEFT JOIN users ap ON ap.id = o.approver_id WHERE {} ORDER BY o.date DESC, o.id DESC LIMIT 1000", w.join(" AND ")), &p).await;
    let cal = s.calendar().await;
    let mut out = vec![];
    for o in rows {
        let mut m = o.clone();
        norm_ot_reals(&mut m);
        m["warnings"] = parse_json(o["warnings"].as_str(), json!([]));
        if let Value::Object(mm) = &mut m {
            mm.remove("actual_check");
        }
        m["compute"] = s.ot_compute(&o, Some(&cal)).await;
        m["comp_mode_label"] = json!(match label_of(OT_COMP, &vs(&o, "comp_mode")) { "" => vs(&o, "comp_mode"), l => l.to_string() });
        out.push(m);
    }
    if qs(&q, "format") == "csv" {
        const DT: &[(&str, &str)] = &[("normal", "Ngày thường"), ("weekend", "Ngày nghỉ hằng tuần"), ("holiday", "Ngày lễ, Tết")];
        let header = ["Họ và tên", "Phòng", "Ngày", "Loại ngày", "Khung giờ đăng ký", "Giờ thực tế đã xác nhận", "Số giờ", "Giờ ban đêm", "Hình thức", "Giờ trả tiền quy đổi theo hệ số", "Giờ nghỉ bù", "Nội dung", "Người duyệt", "Trạng thái"];
        let csv_rows: Vec<Vec<String>> = out
            .iter()
            .map(|o| {
                let dtk = vs(o, "day_type");
                let dtk = if dtk.is_empty() { cal.day_type(&vs(o, "date")) } else { dtk };
                let actual = if vs(o, "actual_status") == "confirmed" { format!("{}–{}", vs(o, "actual_start"), vs(o, "actual_end")) } else { String::new() };
                let mode_label = vs(o, "comp_mode_label");
                let mode = if vs(o, "comp_mode") == "choice" { format!("{mode_label}: {}", if vs(o, "comp_choice") == "comp" { "nghỉ bù" } else { "trả tiền" }) } else { mode_label };
                vec![
                    vs(o, "full_name"),
                    vs(o, "department_name"),
                    fmt_d(&vs(o, "date")),
                    label_of(DT, &dtk).to_string(),
                    format!("{}–{}", vs(o, "start_time"), vs(o, "end_time")),
                    actual,
                    fmt_n(o["compute"]["hours"].as_f64().unwrap_or(0.0)),
                    fmt_n(o["compute"]["split"]["night_total"].as_f64().unwrap_or(0.0)),
                    mode,
                    fmt_n(o["compute"]["weighted"].as_f64().unwrap_or(0.0)),
                    fmt_n(o["compute"]["comp_hours"].as_f64().unwrap_or(0.0)),
                    vs(o, "reason"),
                    vs(o, "approver_name"),
                    label_of(REQ_STATUS, &vs(o, "status")).to_string(),
                ]
            })
            .collect();
        s.audit(u.id, "attendance.overtime.export", "attendance_overtime", None, &format!("Xuất danh sách làm thêm giờ ({} dòng)", csv_rows.len())).await;
        return Ok(csv_response("lam-them-gio.csv", &header, csv_rows));
    }
    ok(Value::Array(out))
}

async fn ot_preview(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let b = Value::Object(q.iter().map(|(k, v)| (k.clone(), json!(v))).collect());
    validate(&b, R_OT_PREVIEW, false)?;
    let date = vdate(&b, "date", "Ngày làm thêm", true)?.unwrap_or_default();
    let start = vhm(&b, "start_time", "Từ giờ", true)?.unwrap_or_default();
    let end = vhm(&b, "end_time", "Đến giờ", true)?.unwrap_or_default();
    let choice = vstr(&b, "comp_choice", "Hình thức quy đổi", false, 0, true)?.filter(|x| !x.is_empty());
    if let Some(c) = &choice {
        if c != "pay" && c != "comp" {
            return bd("Hình thức quy đổi không hợp lệ");
        }
    }
    let pl = ot_plan(&s, &u, qint(&q, "user_id"), &date, &start, &end, choice.as_deref(), 0).await?;
    let mut out = pl.json();
    out["rates"] = s.ot_rates().await;
    out["block"] = json!(s.setting_bool("ot_limit_block").await);
    ok(out)
}

async fn ot_detail(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    let can_see = vi(&o, "user_id") == u.id || vi(&o, "created_by") == u.id || vi(&o, "approver_id") == u.id || s.can_view_user(&u, vi(&o, "user_id")).await;
    if !can_see {
        return fb("Bạn không có quyền xem đăng ký này");
    }
    let date = vs(&o, "date");
    let live = if vs(&o, "status") == "pending" { s.ot_warnings(vi(&o, "user_id"), &date, fnum(&o, "hours"), id).await } else { Value::Null };
    let check = if vs(&o, "status") == "approved" && date <= today() {
        let st = if vs(&o, "actual_start").is_empty() { vs(&o, "start_time") } else { vs(&o, "actual_start") };
        let en = if vs(&o, "actual_end").is_empty() { vs(&o, "end_time") } else { vs(&o, "actual_end") };
        punch_check(&s, &o, &st, &en).await
    } else {
        Value::Null
    };
    let mut out = ot_out(&s, &o, Some(&u)).await;
    out["live"] = live;
    out["punch_check"] = check;
    out["history"] = json!(s.history_of("overtime", id).await);
    out["rates"] = s.ot_rates().await;
    ok(out)
}

async fn ot_create(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    validate(&b, R_OT, false)?;
    let uid_in = b.get("user_id").and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|v| v.parse().ok()))).filter(|x| *x != 0);
    let date = vdate(&b, "date", "Ngày làm thêm", true)?.unwrap_or_default();
    let start = vhm(&b, "start_time", "Từ giờ", true)?.unwrap_or_default();
    let end = vhm(&b, "end_time", "Đến giờ", true)?.unwrap_or_default();
    let reason = vstr(&b, "reason", "Lý do, nội dung công việc", true, 2000, true)?.unwrap_or_default();
    let choice = vstr(&b, "comp_choice", "Hình thức quy đổi", false, 0, true)?.filter(|x| !x.is_empty());
    if let Some(c) = &choice {
        if c != "pay" && c != "comp" {
            return bd("Hình thức quy đổi không hợp lệ");
        }
    }
    s.assert_open(&date, "đăng ký làm thêm giờ").await?;
    if date < E::add_days(&today(), -62) {
        return bd("Chỉ đăng ký làm thêm giờ trong vòng 62 ngày gần nhất");
    }
    let pl = ot_plan(&s, &u, uid_in, &date, &start, &end, choice.as_deref(), 0).await?;
    let warns = pl.warnings();
    if !warns.is_empty() && s.setting_bool("ot_limit_block").await {
        return bd(format!("Vượt giới hạn làm thêm giờ, không đăng ký được: {}", warns.join(" ")));
    }
    let Some(approver) = s.approver_for(pl.uid).await else { return bd(format!("Chưa xác định được quản lý trực tiếp để duyệt. Liên hệ {}.", platform_core::cau_hinh::phong_hc(&s.db).await)) };
    let target = s.user_info(pl.uid).await.unwrap_or(Value::Null);
    let t = now_ts();
    let warn_json = if warns.is_empty() { P::N } else { P::S(json!(warns).to_string()) };
    let id = s.insert("att_overtime", vec![
        ("user_id", P::I(pl.uid)), ("department_id", pn(nz(&target, "department_id"))), ("date", ps(&date)), ("start_time", ps(&start)), ("end_time", ps(&end)),
        ("hours", P::R(pl.hours)), ("reason", ps(&reason)), ("status", ps("pending")), ("approver_id", P::I(approver)), ("warnings", warn_json),
        ("comp_mode", ps(&pl.policy)), ("comp_choice", pso(pl.choice.as_deref())), ("day_type", ps(&pl.day_type)), ("night_hours", P::R(fnum(&pl.compute["split"], "night_total"))),
        ("created_by", P::I(u.id)), ("created_at", ps(&t)), ("updated_at", ps(&t)),
    ]).await?;
    let full = vs(&target, "full_name");
    let for_who = if pl.uid != u.id { format!(" cho {full}") } else { String::new() };
    let choice_txt = match pl.choice.as_deref() { Some("comp") => " (chọn nghỉ bù)", Some(_) => " (chọn trả tiền)", None => "" };
    s.hist("overtime", id, Some(u.id), "create", &format!("đăng ký làm thêm {} giờ ngày {} ({start}–{end}){for_who}; hình thức: {}{choice_txt}", fmt_n(pl.hours), fmt_d(&date), label_of(OT_COMP, &pl.policy))).await;
    let warn_body = if warns.is_empty() { String::new() } else { format!(". Cảnh báo: {}", warns.join(" ")) };
    s.notify(&[Some(approver), Some(pl.uid)], "attendance.overtime", &format!("Đăng ký làm thêm giờ: {full}, {} ({} giờ)", fmt_d(&date), fmt_n(pl.hours)), &format!("{start}–{end}: {reason}{warn_body}"), &link_of("overtime", id), u.id).await;
    s.audit(u.id, "attendance.overtime.create", "attendance_overtime", Some(id), &format!("Đăng ký làm thêm giờ {full} ngày {} {start}–{end} ({} giờ){}", fmt_d(&date), fmt_n(pl.hours), if warns.is_empty() { "" } else { ", có cảnh báo vượt giới hạn" })).await;
    ok(json!({ "id": id, "hours": nv(pl.hours), "warnings": warns, "totals": { "month": pl.w["month"], "year": pl.w["year"], "day": pl.w["day"] }, "limits": pl.w["limits"], "approver_id": approver, "compute": pl.compute }))
}

async fn ot_approve(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    if !decide(&o, &u) {
        return fb(&not_decider_msg(&o, "Đăng ký"));
    }
    let b = body_of(body);
    validate(&b, R_NOTE, false)?;
    let note = vstr(&b, "note", "Ghi chú", false, 2000, true)?.filter(|x| !x.is_empty());
    let date = vs(&o, "date");
    s.assert_open(&date, "duyệt làm thêm giờ").await?;
    let w = s.ot_warnings(vi(&o, "user_id"), &date, fnum(&o, "hours"), id).await;
    let warns: Vec<String> = w["warnings"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    if !warns.is_empty() && s.setting_bool("ot_limit_block").await {
        return bd(format!("Vượt giới hạn làm thêm giờ, không duyệt được: {}", warns.join(" ")));
    }
    let t = now_ts();
    s.update("att_overtime", id, vec![("status", ps("approved")), ("decided_by", P::I(u.id)), ("decided_at", ps(&t)), ("decision_note", pso(note.as_deref())),
        ("warnings", if warns.is_empty() { P::N } else { P::S(json!(warns).to_string()) }), ("updated_at", ps(&t))]).await?;
    let mut o2 = o.clone();
    o2["status"] = json!("approved");
    let grant = sync_comp(&s, &o2, u.id).await;
    let gh = grant.as_ref().map_or(0.0, |g| fnum(g, "hours"));
    s.hist("overtime", id, Some(u.id), "approve", &format!("duyệt làm thêm giờ{}{}{}", if warns.is_empty() { "" } else { " (đã được cảnh báo vượt giới hạn)" },
        if grant.is_some() { format!("; cộng {} giờ vào quỹ nghỉ bù", fmt_n(gh)) } else { String::new() }, note.as_ref().map_or(String::new(), |n| format!(": {n}")))).await;
    let body_t = format!("{}{}", note.clone().unwrap_or_else(|| vs(&o, "reason")), if grant.is_some() { format!(". Đã cộng {} giờ nghỉ bù", fmt_n(gh)) } else { String::new() });
    s.notify(&[nz(&o, "user_id"), nz(&o, "created_by")], "attendance.overtime", &format!("Đã duyệt làm thêm giờ ngày {} ({} giờ)", fmt_d(&date), fmt_n(fnum(&o, "hours"))), &body_t, &link_of("overtime", id), u.id).await;
    s.audit(u.id, "attendance.overtime.approve", "attendance_overtime", Some(id), &format!("Duyệt làm thêm giờ {} ngày {} ({} giờ)", vs(&o, "full_name"), fmt_d(&date), fmt_n(fnum(&o, "hours")))).await;
    ok(json!({ "ok": true, "warnings": warns, "comp": grant }))
}

async fn ot_reject(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    if !decide(&o, &u) {
        return fb(&not_decider_msg(&o, "Đăng ký"));
    }
    let b = body_of(body);
    validate(&b, R_REASON_REJECT, false)?;
    let reason = vstr(&b, "reason", "Lý do không duyệt", true, 2000, true)?.unwrap_or_default();
    let date = vs(&o, "date");
    let t = now_ts();
    s.update("att_overtime", id, vec![("status", ps("rejected")), ("decided_by", P::I(u.id)), ("decided_at", ps(&t)), ("decision_note", ps(&reason)), ("updated_at", ps(&t))]).await?;
    s.hist("overtime", id, Some(u.id), "reject", &format!("không duyệt: {reason}")).await;
    s.notify(&[nz(&o, "user_id"), nz(&o, "created_by")], "attendance.overtime", &format!("Không duyệt làm thêm giờ ngày {}", fmt_d(&date)), &reason, &link_of("overtime", id), u.id).await;
    s.audit(u.id, "attendance.overtime.reject", "attendance_overtime", Some(id), &format!("Không duyệt làm thêm giờ {} ngày {}: {reason}", vs(&o, "full_name"), fmt_d(&date))).await;
    ok(json!({ "ok": true }))
}

async fn ot_cancel(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    if vs(&o, "status") != "pending" || (vi(&o, "user_id") != u.id && vi(&o, "created_by") != u.id) {
        return fb("Chỉ người đăng ký được hủy đăng ký đang chờ duyệt");
    }
    s.update("att_overtime", id, vec![("status", ps("cancelled")), ("updated_at", ps(&now_ts()))]).await?;
    s.hist("overtime", id, Some(u.id), "cancel", "hủy đăng ký").await;
    s.audit(u.id, "attendance.overtime.cancel", "attendance_overtime", Some(id), &format!("Hủy đăng ký làm thêm giờ ngày {}", fmt_d(&vs(&o, "date")))).await;
    ok(json!({ "ok": true }))
}

/// Phòng HCTH thu hồi đăng ký làm thêm đã duyệt (sai sót): giờ nghỉ bù chưa dùng bị thu hồi.
async fn ot_revoke(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    if vs(&o, "status") != "approved" {
        return bd("Chỉ thu hồi được đăng ký đã duyệt");
    }
    let b = body_of(body);
    validate(&b, R_REASON_REVOKE, false)?;
    let reason = vstr(&b, "reason", "Lý do thu hồi", true, 2000, true)?.unwrap_or_default();
    let date = vs(&o, "date");
    s.assert_open(&date, "thu hồi làm thêm giờ").await?;
    s.update("att_overtime", id, vec![("status", ps("cancelled")), ("revoked_reason", ps(&reason)), ("updated_at", ps(&now_ts()))]).await?;
    let mut o2 = o.clone();
    o2["status"] = json!("cancelled");
    let _ = sync_comp(&s, &o2, u.id).await;
    let phong = platform_core::cau_hinh::phong_hc(&s.db).await;
    s.hist("overtime", id, Some(u.id), "revoke", &format!("{phong} thu hồi đăng ký đã duyệt: {reason}")).await;
    s.notify(&[nz(&o, "user_id"), nz(&o, "approver_id")], "attendance.overtime", &format!("Đăng ký làm thêm giờ ngày {} đã bị thu hồi", fmt_d(&date)), &reason, &link_of("overtime", id), u.id).await;
    s.audit(u.id, "attendance.overtime.revoke", "attendance_overtime", Some(id), &format!("Thu hồi làm thêm giờ {} ngày {}: {reason}", vs(&o, "full_name"), fmt_d(&date))).await;
    ok(json!({ "ok": true }))
}

/// Người làm thêm khai giờ thực tế sau khi làm (chờ người duyệt xác nhận).
async fn ot_actual(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    if vi(&o, "user_id") != u.id && vi(&o, "created_by") != u.id {
        return fb("Chỉ người làm thêm (hoặc người đăng ký hộ) khai giờ thực tế");
    }
    if vs(&o, "status") != "approved" {
        return bd("Chỉ khai giờ thực tế cho đăng ký đã duyệt");
    }
    if vs(&o, "actual_status") == "confirmed" {
        return bd("Giờ thực tế đã được xác nhận");
    }
    let date = vs(&o, "date");
    if date > today() {
        return bd("Chưa đến ngày làm thêm");
    }
    s.assert_open(&date, "khai giờ làm thêm thực tế").await?;
    let b = body_of(body);
    validate(&b, R_OT_ACTUAL, false)?;
    let st = vhm(&b, "start_time", "Giờ bắt đầu thực tế", true)?.unwrap_or_default();
    let en = vhm(&b, "end_time", "Giờ kết thúc thực tế", true)?.unwrap_or_default();
    let note = vstr(&b, "note", "Ghi chú", false, 1000, true)?.filter(|x| !x.is_empty());
    let hours = Svc::ot_hours(&st, &en);
    if hours <= 0.0 || hours > 16.0 {
        return bd("Khung giờ thực tế không hợp lệ");
    }
    let chk = punch_check(&s, &o, &st, &en).await;
    let t = now_ts();
    s.update("att_overtime", id, vec![("actual_start", ps(&st)), ("actual_end", ps(&en)), ("actual_hours", P::R(hours)), ("actual_status", ps("declared")), ("actual_note", pso(note.as_deref())),
        ("actual_by", P::I(u.id)), ("actual_at", ps(&t)), ("actual_check", P::S(chk.to_string())), ("updated_at", ps(&t))]).await?;
    let okk = chk["ok"] == json!(true);
    s.hist("overtime", id, Some(u.id), "declare", &format!("khai giờ thực tế {st}–{en} ({} giờ){}", fmt_n(hours), if okk { "" } else { "; chưa khớp dữ liệu chấm công" })).await;
    let bad_txt = chk["findings"].as_array().map(|a| a.iter().filter(|f| f["ok"] != json!(true)).filter_map(|f| f["text"].as_str()).collect::<Vec<_>>().join("; ")).unwrap_or_default();
    s.notify(&[nz(&o, "approver_id")], "attendance.overtime", &format!("{} khai giờ làm thêm thực tế ngày {}, chờ bạn xác nhận", vs(&o, "full_name"), fmt_d(&date)),
        &format!("{st}–{en} ({} giờ){}", fmt_n(hours), if okk { String::new() } else { format!(". {bad_txt}") }), &link_of("overtime", id), u.id).await;
    s.audit(u.id, "attendance.overtime.declare", "attendance_overtime", Some(id), &format!("Khai giờ làm thêm thực tế ngày {}: {st}–{en}", fmt_d(&date))).await;
    ok(json!({ "ok": true, "hours": nv(hours), "punch_check": chk }))
}

/// Người duyệt (hoặc Phòng HCTH) xác nhận giờ làm thêm thực tế; quỹ nghỉ bù cập nhật theo giờ đã xác nhận.
async fn ot_confirm_actual(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id = pid(&id)?;
    let Some(o) = ot_row(&s, id).await else { return nfd("Không tìm thấy đăng ký làm thêm giờ") };
    if vi(&o, "approver_id") != u.id && !Svc::can_manage(&u) {
        let phong = platform_core::cau_hinh::phong_hc(&s.db).await;
        return fb(&format!("Chỉ người duyệt đăng ký hoặc {phong} xác nhận giờ thực tế"));
    }
    if vs(&o, "status") != "approved" {
        return bd("Chỉ xác nhận cho đăng ký đã duyệt");
    }
    if vs(&o, "actual_status") == "confirmed" {
        return bd("Giờ thực tế đã được xác nhận");
    }
    let date = vs(&o, "date");
    if date > today() {
        return bd("Chưa đến ngày làm thêm");
    }
    s.assert_open(&date, "xác nhận giờ làm thêm thực tế").await?;
    let b = body_of(body);
    validate(&b, R_OT_CONFIRM, false)?;
    let d_st = vhm(&b, "start_time", "Giờ bắt đầu thực tế", false)?;
    let d_en = vhm(&b, "end_time", "Giờ kết thúc thực tế", false)?;
    let note = vstr(&b, "note", "Ghi chú", false, 1000, true)?.filter(|x| !x.is_empty());
    let pick = |a: Option<String>, k1: &str, k2: &str| a.or_else(|| Some(vs(&o, k1)).filter(|x| !x.is_empty())).unwrap_or_else(|| vs(&o, k2));
    let st = pick(d_st, "actual_start", "start_time");
    let en = pick(d_en, "actual_end", "end_time");
    let hours = Svc::ot_hours(&st, &en);
    if hours <= 0.0 || hours > 16.0 {
        return bd("Khung giờ thực tế không hợp lệ");
    }
    let chk = punch_check(&s, &o, &st, &en).await;
    let t = now_ts();
    let note_v = note.or_else(|| Some(vs(&o, "actual_note")).filter(|x| !x.is_empty()));
    s.update("att_overtime", id, vec![("actual_start", ps(&st)), ("actual_end", ps(&en)), ("actual_hours", P::R(hours)), ("actual_status", ps("confirmed")), ("actual_note", pso(note_v.as_deref())),
        ("actual_by", P::I(u.id)), ("actual_at", ps(&t)), ("actual_check", P::S(chk.to_string())), ("updated_at", ps(&t))]).await?;
    let fresh = one(&s.db, "SELECT * FROM att_overtime WHERE id = ?", &[P::I(id)]).await.unwrap_or(o.clone());
    let grant = sync_comp(&s, &fresh, u.id).await;
    let okk = chk["ok"] == json!(true);
    s.hist("overtime", id, Some(u.id), "confirm", &format!("xác nhận giờ thực tế {st}–{en} ({} giờ){}{}", fmt_n(hours), if okk { ", khớp dữ liệu chấm công" } else { ", chưa khớp dữ liệu chấm công" },
        grant.as_ref().map_or(String::new(), |g| format!("; nghỉ bù {} giờ", fmt_n(fnum(g, "hours")))))).await;
    s.notify(&[nz(&o, "user_id")], "attendance.overtime", &format!("Giờ làm thêm thực tế ngày {} đã được xác nhận", fmt_d(&date)), &format!("{st}–{en} ({} giờ)", fmt_n(hours)), &link_of("overtime", id), u.id).await;
    s.audit(u.id, "attendance.overtime.confirm", "attendance_overtime", Some(id), &format!("Xác nhận giờ làm thêm thực tế {} ngày {}: {st}–{en}", vs(&o, "full_name"), fmt_d(&date))).await;
    ok(json!({ "ok": true, "hours": nv(hours), "punch_check": chk, "comp": grant }))
}

// ================================================================ NHẬP DỮ LIỆU MÁY CHẤM CÔNG (CSV)
/// Dấu phân cách đoán như `parse_device_csv` (để trả `delimiter`).
fn csv_delim(text: &str) -> String {
    let text = text.trim_start_matches('\u{feff}');
    let first = text.split('\n').map(|l| l.trim_end_matches('\r')).find(|l| !l.trim().is_empty()).unwrap_or("");
    let d = [',', ';', '\t'].into_iter().map(|c| (c, first.split(c).count())).fold((',', 0), |a, b| if b.1 > a.1 { b } else { a }).0;
    if d == '\t' { "Tab".into() } else { d.to_string() }
}

async fn import_csv(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    validate(&b, R_IMPORT, false)?;
    let content = vstr(&b, "content", "Nội dung tệp", true, 4 * 1024 * 1024, false)?.unwrap_or_default();
    let file_name = vstr(&b, "file_name", "Tên tệp", false, 255, true)?.filter(|x| !x.is_empty());
    let dry_run = matches!(b.get("dry_run"), Some(Value::Bool(true))) || matches!(b.get("dry_run"), Some(Value::Number(n)) if n.as_i64() == Some(1))
        || matches!(b.get("dry_run").and_then(|x| x.as_str()), Some("1" | "true" | "on"));
    let (rows, perrs) = E::parse_device_csv(&content);
    if rows.is_empty() && perrs.is_empty() {
        return bd("Tệp không có dòng dữ liệu nào");
    }
    if rows.len() > 50000 {
        return bd("Tệp quá lớn (tối đa 50.000 dòng mỗi lần nhập)");
    }
    let mut map: HashMap<String, i64> = HashMap::new();
    for r in all(&s.db, "SELECT id, username, employee_code FROM users WHERE deleted_at IS NULL", &[]).await {
        map.insert(vs(&r, "username").to_lowercase(), vi(&r, "id"));
        let ec = vs(&r, "employee_code");
        if !ec.trim().is_empty() {
            map.insert(ec.trim().to_lowercase(), vi(&r, "id"));
        }
    }
    let mut errors: Vec<(usize, String)> = perrs.clone();
    let dedupe = s.num("punch_dedupe_seconds").await as i64;
    let now_abs = E::ts_to_abs(&now_ts());
    let mut locked_cache: HashMap<String, bool> = HashMap::new();
    struct Cand<'a> {
        row: &'a E::CsvRow,
        uid: i64,
        abs: i64,
    }
    let mut cand: Vec<Cand> = vec![];
    for row in &rows {
        let Some(uid) = map.get(&row.user.to_lowercase()).copied() else {
            errors.push((row.line, format!("Không tìm thấy nhân sự “{}” (theo tên đăng nhập hoặc mã nhân viên)", row.user.chars().take(40).collect::<String>())));
            continue;
        };
        let abs = E::ts_to_abs(&row.ts);
        if abs > now_abs + 300 {
            errors.push((row.line, format!("Thời điểm {} ở tương lai", row.ts)));
            continue;
        }
        let m = row.ts[..7].to_string();
        let locked = match locked_cache.get(&m) {
            Some(v) => *v,
            None => {
                let v = s.is_locked(&m).await;
                locked_cache.insert(m.clone(), v);
                v
            }
        };
        if locked {
            errors.push((row.line, format!("Bảng công tháng {} đã chốt", month_label(&m))));
            continue;
        }
        cand.push(Cand { row, uid, abs });
    }
    cand.sort_by(|a, b| a.uid.cmp(&b.uid).then(a.abs.cmp(&b.abs)));
    let mut existing: HashMap<i64, Vec<i64>> = HashMap::new();
    if !cand.is_empty() {
        let uids: Vec<i64> = cand.iter().map(|x| x.uid).collect::<HashSet<_>>().into_iter().collect();
        let lo = E::abs_to_ts(cand.iter().map(|x| x.abs).min().unwrap_or(0) - dedupe);
        let hi = E::abs_to_ts(cand.iter().map(|x| x.abs).max().unwrap_or(0) + dedupe);
        let mut p = vec![P::S(lo), P::S(hi)];
        p.extend(uids.iter().map(|i| P::I(*i)));
        for r in all(&s.db, &format!("SELECT user_id, ts FROM att_punches WHERE deleted_at IS NULL AND ts BETWEEN ? AND ? AND user_id IN ({})", vec!["?"; uids.len()].join(",")), &p).await {
            existing.entry(vi(&r, "user_id")).or_default().push(E::ts_to_abs(&vs(&r, "ts")));
        }
    }
    let mut accepted: Vec<&Cand> = vec![];
    let mut duplicates = 0usize;
    let mut last_kept: HashMap<i64, i64> = HashMap::new();
    for x in &cand {
        let ex = existing.get(&x.uid);
        let last = last_kept.get(&x.uid);
        if ex.is_some_and(|v| v.iter().any(|a| (a - x.abs).abs() <= dedupe)) || last.is_some_and(|l| x.abs - l <= dedupe) {
            duplicates += 1;
            continue;
        }
        accepted.push(x);
        last_kept.insert(x.uid, x.abs);
    }
    let mut dates: Vec<String> = accepted.iter().map(|x| x.row.ts[..10].to_string()).collect();
    dates.sort();
    errors.sort_by_key(|e| e.0);
    let errs_json: Vec<Value> = errors.iter().take(300).map(|(l, r)| json!({ "line": l, "reason": r })).collect();
    let total = rows.len() + perrs.len();
    let users_n = accepted.iter().map(|x| x.uid).collect::<HashSet<_>>().len();
    let mut preview = vec![];
    for x in accepted.iter().take(20) {
        preview.push(json!({ "line": x.row.line, "user": x.row.user, "full_name": s.name_of(Some(x.uid)).await, "ts": x.row.ts, "kind": x.row.kind, "device": x.row.device }));
    }
    let mut out = json!({
        "file_name": file_name, "total": total, "valid": accepted.len(), "duplicates": duplicates, "error_count": errors.len(), "errors": errs_json, "users": users_n,
        "date_from": dates.first(), "date_to": dates.last(), "delimiter": csv_delim(&content), "preview": preview, "dry_run": dry_run, "import_id": Value::Null,
    });
    if !dry_run && !accepted.is_empty() {
        let t = now_ts();
        let mut tx = s.db.begin().await.map_err(crate::tables_svc::de)?;
        let err_blob: Option<String> = if errors.is_empty() { None } else { Some(Value::Array(errs_json.iter().take(100).cloned().collect()).to_string()) };
        let iid: i64 = sqlx::query_scalar("INSERT INTO att_imports (file_name, total, imported, duplicates, errors, error_json, date_from, date_to, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
            .bind(file_name.clone()).bind(total as i64).bind(accepted.len() as i64).bind(duplicates as i64).bind(errors.len() as i64).bind(err_blob)
            .bind(dates.first().cloned()).bind(dates.last().cloned()).bind(u.id).bind(&t).fetch_one(&mut *tx).await.map_err(crate::tables_svc::de)?;
        for x in &accepted {
            sqlx::query("INSERT INTO att_punches (user_id, ts, kind, source, device, import_id, created_by, created_at) VALUES (?, ?, ?, 'device', ?, ?, ?, ?)")
                .bind(x.uid).bind(&x.row.ts).bind(x.row.kind).bind(x.row.device.clone()).bind(iid).bind(u.id).bind(&t).execute(&mut *tx).await.map_err(crate::tables_svc::de)?;
        }
        tx.commit().await.map_err(crate::tables_svc::de)?;
        out["import_id"] = json!(iid);
        s.audit(u.id, "attendance.import", "attendance_import", Some(iid), &format!("Nhập dữ liệu máy chấm công “{}”: {} lần chấm, bỏ {duplicates} trùng, {} lỗi", file_name.clone().unwrap_or_else(|| "CSV".into()), accepted.len(), errors.len())).await;
    } else if !dry_run {
        out["message"] = json!("Không có dòng hợp lệ mới để nhập");
    }
    ok(out)
}

async fn imports_list(Extension(s): Extension<Svc>, AuthUser(u): AuthUser) -> Out {
    Svc::need_manage(&u)?;
    let rows = all(&s.db, "SELECT i.*, u.full_name AS created_by_name FROM att_imports i LEFT JOIN users u ON u.id = i.created_by ORDER BY i.id DESC LIMIT 200", &[]).await;
    ok(Value::Array(rows.into_iter().map(|mut i| {
        let list = parse_json(i["error_json"].as_str(), json!([]));
        if let Value::Object(m) = &mut i {
            m.remove("error_json");
        }
        i["errors_list"] = list;
        i
    }).collect()))
}

// ================================================================ NHẬT KÝ CHẤM CÔNG
async fn punches_list(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let uid = qint(&q, "user_id");
    let allowed = match uid {
        Some(x) => s.can_view_user(&u, x).await,
        None => Svc::can_view_all(&u),
    };
    if !allowed {
        return fb("Bạn không có quyền xem nhật ký chấm công này");
    }
    let td = today();
    let from = if E::is_date(qs(&q, "from")) { qs(&q, "from").to_string() } else { E::add_days(&td, -30) };
    let to = if E::is_date(qs(&q, "to")) { qs(&q, "to").to_string() } else { td };
    let mut w = vec!["p.deleted_at IS NULL".to_string(), "p.ts >= ?".into(), "p.ts < ?".into()];
    let mut p = vec![P::S(format!("{from} 00:00:00")), P::S(format!("{} 00:00:00", E::add_days(&to, 1)))];
    if let Some(x) = uid {
        w.push("p.user_id = ?".into());
        p.push(P::I(x));
    }
    if matches!(qs(&q, "source"), "web" | "device") {
        w.push("p.source = ?".into());
        p.push(ps(qs(&q, "source")));
    }
    ok(Value::Array(all(&s.db, &format!("SELECT p.id, p.user_id, p.ts, p.kind, p.source, p.ip, p.device, p.import_id, p.note, u.full_name, d.name AS department_name \
        FROM att_punches p JOIN users u ON u.id = p.user_id LEFT JOIN departments d ON d.id = u.department_id WHERE {} ORDER BY p.ts DESC LIMIT 3000", w.join(" AND ")), &p).await))
}

async fn punch_delete(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    let id = pid(&id)?;
    let Some(p) = one(&s.db, "SELECT * FROM att_punches WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else { return nfd("Không tìm thấy lần chấm công") };
    let b = body_of(body);
    validate(&b, R_PUNCH_DEL, false)?;
    let reason = vstr(&b, "reason", "Lý do xóa", true, 500, true)?.unwrap_or_default();
    let ts = vs(&p, "ts");
    s.assert_open(&ts[..10.min(ts.len())], "xóa dữ liệu chấm công").await?;
    let old = vs(&p, "note");
    let note = format!("{}Xóa: {reason}", if old.is_empty() { String::new() } else { format!("{old}; ") });
    s.update("att_punches", id, vec![("deleted_at", ps(&now_ts())), ("deleted_by", P::I(u.id)), ("note", P::S(note))]).await?;
    s.audit(u.id, "attendance.punch.delete", "attendance_punch", Some(id), &format!("Xóa lần chấm công {} lúc {ts}: {reason}", s.name_of(nz(&p, "user_id")).await)).await;
    ok(json!({ "ok": true }))
}

// ================================================================ CHẤM CÔNG CỦA TÔI / CỦA MỘT NGƯỜI
async fn today_payload(s: &Svc, u: &User, h: &HeaderMap) -> Value {
    let (now, d, _t) = s.current_shift_state(u.id).await;
    let ip = ctx_ip(h);
    let allowed = s.setting_str("allowed_ips").await;
    let pol = s.policy_for(u.id).await;
    let ip_ok = E::ip_allowed(&ip, &allowed);
    let mode = vs(&pol, "mode");
    let st = vs(&d, "status");
    let can_in = if d["check_in"].is_null() || vs(&d, "in_source") == "correction" { !matches!(st.as_str(), "leave" | "business" | "leave_business") } else { false };
    let locked = s.is_locked(&vs(&d, "date")[..7]).await;
    json!({
        "now": now, "ip": ip, "ip_allowed": ip_ok, "ip_restricted": !allowed.trim().is_empty(), "day": d, "can_in": can_in, "can_out": true, "locked": locked,
        "policy": pol, "needs_gps": matches!(mode.as_str(), "gps" | "ip_and_gps") || (mode == "ip_or_gps" && !ip_ok), "ip_required": matches!(mode.as_str(), "ip" | "ip_and_gps"),
    })
}

async fn my(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Query(q): Q) -> Out {
    let uid = qint(&q, "user_id").unwrap_or(u.id);
    if !s.can_view_user(&u, uid).await {
        return fb("Bạn không có quyền xem bảng công của người này");
    }
    let Some(info) = s.user_info(uid).await else { return nfd("Không tìm thấy nhân sự") };
    let (month, from, to) = Svc::month_range(q.get("month").map(String::as_str));
    let (days, summary) = s.month_for(uid, Some(&month)).await;
    let sheet = s.sheet_of(&month).await;
    let locked = s.is_locked(&month).await;
    let today_v = if uid == u.id { today_payload(&s, &u, &h).await } else { Value::Null };
    ok(json!({
        "user": { "id": info["id"], "full_name": info["full_name"], "username": info["username"], "department_name": info["department_name"], "title": info["title"] },
        "month": month, "from": from, "to": to, "days": days, "summary": summary,
        "sheet": sheet.map(|x| json!({ "status": x["status"], "locked_at": x["locked_at"], "approved_at": x["approved_at"] })), "locked": locked, "today": today_v,
    }))
}

async fn violations(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let uid = qint(&q, "user_id").unwrap_or(u.id);
    if !s.can_view_user(&u, uid).await {
        return fb("Bạn không có quyền xem dữ liệu này");
    }
    let (_, mut from, mut to) = Svc::month_range(q.get("month").map(String::as_str));
    if E::is_date(qs(&q, "from")) && E::is_date(qs(&q, "to")) {
        from = qs(&q, "from").to_string();
        to = qs(&q, "to").to_string();
    }
    let items = s.lateness_violations(uid, &from, &to).await;
    ok(json!({ "user_id": uid, "from": from, "to": to, "items": items }))
}

// ================================================================ BẢNG CÔNG THÁNG
async fn sheet_users(s: &Svc, u: &User, q: &HashMap<String, String>) -> R<Vec<Value>> {
    let users = s.scope_users(u).await;
    if users.is_empty() {
        return fb("Bạn chỉ xem được bảng công của bản thân tại mục “Chấm công của tôi”");
    }
    let mut list = users;
    if let Some(dep) = qint(q, "department_id") {
        let ids: HashSet<i64> = all(&s.db, "WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT d.id FROM departments d JOIN t ON d.parent_id = t.id) SELECT id FROM t", &[P::I(dep)]).await.iter().map(|r| vi(r, "id")).collect();
        list.retain(|x| nz(x, "department_id").is_some_and(|d| ids.contains(&d)));
    }
    if let Some(gid) = qint(q, "group_id") {
        let ok_g = match s.get_group(gid).await {
            Some(g) => s.can_view_group(u, &g).await,
            None => false,
        };
        if !ok_g {
            return fb("Không xem được nhóm này");
        }
        let mem: HashSet<i64> = s.group_members(gid).await.into_iter().collect();
        list.retain(|x| mem.contains(&vi(x, "id")));
    }
    let qq = unaccent(qs(q, "q").trim());
    if !qq.is_empty() {
        list.retain(|x| unaccent(&format!("{} {}", vs(x, "full_name"), vs(x, "username"))).contains(&qq));
    }
    Ok(list)
}

async fn sheet_info(s: &Svc, month: &str) -> Value {
    match s.sheet_of(month).await {
        Some(mut x) => {
            if let Value::Object(m) = &mut x {
                m.remove("snapshot");
            }
            x["locked_by_name"] = json!(s.name_of(nz(&x, "locked_by")).await);
            x["approved_by_name"] = json!(s.name_of(nz(&x, "approved_by")).await);
            x["unlocked_by_name"] = json!(s.name_of(nz(&x, "unlocked_by")).await);
            x["returned_by_name"] = json!(s.name_of(nz(&x, "returned_by")).await);
            x
        }
        None => json!({ "month": month, "status": "open" }),
    }
}

/// Ảnh chụp số liệu khi chốt/duyệt: mã ngày, tổng hợp, số liệu cho module Lương.
async fn make_snapshot(s: &Svc, month: &str) -> String {
    let users = s.active_users().await;
    let rows = s.timesheet(&users, Some(month)).await;
    let (_, from, to) = Svc::month_range(Some(month));
    let pay: HashMap<i64, Value> = s.payroll_rows(&users, month, &from, &to).await.into_iter().map(|p| (vi(&p, "user_id"), p)).collect();
    Value::Array(rows.iter().map(|r| {
        let uid = vi(&r["user"], "id");
        json!({ "user_id": uid, "codes": r["days"].as_array().map(|a| a.iter().map(|x| x["code"].clone()).collect::<Vec<_>>()).unwrap_or_default(), "summary": r["summary"], "payroll": pay.get(&uid) })
    }).collect()).to_string()
}

async fn confirm_stats(s: &Svc, month: &str, ids: &[i64]) -> Value {
    let rows = if ids.is_empty() { vec![] } else {
        let mut p = vec![ps(month)];
        p.extend(ids.iter().map(|i| P::I(*i)));
        all(&s.db, &format!("SELECT status, COUNT(*) AS n FROM att_confirmations WHERE month = ? AND user_id IN ({}) GROUP BY status", vec!["?"; ids.len()].join(",")), &p).await
    };
    let n = |k: &str| rows.iter().find(|x| vs(x, "status") == k).map_or(0, |x| vi(x, "n"));
    let (agree, comment) = (n("agree"), n("comment"));
    json!({ "total": ids.len(), "agree": agree, "comment": comment, "none": ids.len() as i64 - agree - comment })
}

async fn ts_get(Extension(s): Extension<Svc>, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Query(q): Q, req: Request) -> Out {
    // Xuất xlsx: Node dựng workbook — chuyển proxy. csv đã port bên dưới.
    if qs(&q, "format") == "xlsx" {
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let users = sheet_users(&s, &u, &q).await?;
    let (month, from, to) = Svc::month_range(q.get("month").map(String::as_str));
    let rows = s.timesheet(&users, Some(&month)).await;
    let hol: HashMap<String, String> = all(&s.db, "SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?", &[ps(&from), ps(&to)]).await.iter().map(|h| (vs(h, "date"), vs(h, "name"))).collect();
    let days: Vec<Value> = E::month_days(&month).into_iter().map(|d| json!({ "date": d, "dow": E::dow(&d), "holiday": hol.get(&d) })).collect();
    if qs(&q, "format") == "csv" {
        const SUM_COLS: &[(&str, &str)] = &[
            ("units_standard", "Công chuẩn"), ("units_actual", "Công thực tế"), ("units_leave", "Nghỉ phép/chế độ (công)"),
            ("units_leave_unpaid", "Trong đó nghỉ không hưởng lương (công)"), ("units_business", "Công tác (công)"), ("absent_days", "Vắng không lý do (ngày)"),
            ("incomplete", "Thiếu giờ vào/ra (ngày)"), ("viol_under30", "Đi muộn/về sớm < 30 phút (lần)"), ("viol_over30", "Đi muộn/về sớm ≥ 30 phút (lần)"),
            ("late_minutes", "Tổng phút đi muộn"), ("early_minutes", "Tổng phút về sớm"), ("excused_count", "Đã giải trình/được duyệt (lần)"), ("ot_hours", "Giờ làm thêm đã duyệt"),
        ];
        let mut header: Vec<String> = vec!["STT".into(), "Họ và tên".into(), "Tên đăng nhập".into(), "Phòng/Tổ".into()];
        header.extend(days.iter().map(|d| vs(d, "date")[8..10].to_string()));
        header.extend(SUM_COLS.iter().map(|(_, l)| l.to_string()));
        header.push("Ghi chú".into());
        let header_refs: Vec<&str> = header.iter().map(String::as_str).collect();
        let csv_rows: Vec<Vec<String>> = rows
            .iter()
            .enumerate()
            .map(|(i, r)| {
                let mut row = vec![(i + 1).to_string(), vs(&r["user"], "full_name"), vs(&r["user"], "username"), vs(&r["user"], "department_name")];
                row.extend(r["days"].as_array().map(|a| a.iter().map(|d| vs(d, "code")).collect::<Vec<_>>()).unwrap_or_default());
                row.extend(SUM_COLS.iter().map(|(k, _)| fmt_n(r["summary"][k].as_f64().unwrap_or(0.0))));
                row.push(if r["summary"]["demote_flag"] == json!(true) {
                    format!("Đi muộn/về sớm từ 30 phút {} lần, căn cứ hạ 01 bậc xếp loại (QĐ 09, HD Điều 4.1.a(i))", r["summary"]["viol_over30"].as_f64().unwrap_or(0.0) as i64)
                } else {
                    String::new()
                });
                row
            })
            .collect();
        s.audit(u.id, "attendance.timesheet.export", "attendance_timesheet", None, &format!("Xuất bảng công tháng {month} ({} người)", csv_rows.len())).await;
        return Ok(csv_response(&format!("bang-cong-{month}.csv"), &header_refs, csv_rows));
    }
    let m = Svc::can_manage(&u);
    let sh = sheet_info(&s, &month).await;
    let open = vs(&sh, "status") == "open";
    let appr = s.approval_state(&month, Some(&u)).await;
    let uids: Vec<i64> = users.iter().map(|x| vi(x, "id")).collect();
    let confirm = if m || Svc::can_view_all(&u) { confirm_stats(&s, &month, &uids).await } else { Value::Null };
    let rows_out: Vec<Value> = rows.iter().map(|r| json!({
        "user": { "id": r["user"]["id"], "full_name": r["user"]["full_name"], "username": r["user"]["username"], "department_id": r["user"]["department_id"], "department_name": r["user"]["department_name"], "title": r["user"]["title"] },
        "days": r["days"].as_array().map(|a| a.iter().map(|d| json!({ "code": d["code"], "status": d["status"], "late": d["late_minutes"], "early": d["early_minutes"], "excused": d["excused"],
            "shift": if d["shift"].is_null() { Value::Null } else { d["shift"]["code"].clone() }, "pending": !d["pending_correction_id"].is_null() })).collect::<Vec<_>>()).unwrap_or_default(),
        "summary": r["summary"],
    })).collect();
    ok(json!({
        "month": month, "from": from, "to": to, "days": days, "sheet": sh, "approval": appr, "legend": s.symbol_legend().await, "confirm": confirm,
        "can": { "lock": m && open, "approve": appr["can"]["approve"] == json!(true), "reject": appr["can"]["reject"] == json!(true), "unlock": m && !open, "confirm_request": m && open, "remind": m },
        "rows": rows_out,
    }))
}

async fn ts_lock(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    validate(&b, R_TS_LOCK, false)?;
    let month = vmonth(&b)?;
    let note = vstr(&b, "note", "Ghi chú", false, 2000, true)?.filter(|x| !x.is_empty());
    let sh = s.sheet_of(&month).await;
    if sh.as_ref().is_some_and(|x| vs(x, "status") != "open") {
        return bd("Bảng công tháng này đã được chốt");
    }
    if month.as_str() > &today()[..7] {
        return bd("Không thể chốt bảng công của tháng chưa đến");
    }
    let users = s.active_users().await;
    let pending = count(&s.db, "SELECT COUNT(*) FROM att_corrections WHERE deleted_at IS NULL AND status = 'pending' AND substr(date, 1, 7) = ?", &[ps(&month)]).await
        + count(&s.db, "SELECT COUNT(*) FROM att_overtime WHERE deleted_at IS NULL AND status = 'pending' AND substr(date, 1, 7) = ?", &[ps(&month)]).await;
    let uids: Vec<i64> = users.iter().map(|x| vi(x, "id")).collect();
    let conf = confirm_stats(&s, &month, &uids).await;
    let snapshot = make_snapshot(&s, &month).await;
    let levels = s.approval_levels().await;
    let t = now_ts();
    run(&s.db, "UPDATE att_sheet_approvals SET revoked_at = ? WHERE month = ? AND revoked_at IS NULL", &[ps(&t), ps(&month)]).await?;
    let sid = match &sh {
        Some(x) => {
            let id = vi(x, "id");
            s.update("att_timesheets", id, vec![("status", ps("locked")), ("locked_by", P::I(u.id)), ("locked_at", ps(&t)), ("note", pso(note.as_deref())), ("snapshot", P::S(snapshot)),
                ("approved_by", P::N), ("approved_at", P::N), ("updated_at", ps(&t))]).await?;
            id
        }
        None => s.insert("att_timesheets", vec![("month", ps(&month)), ("status", ps("locked")), ("locked_by", P::I(u.id)), ("locked_at", ps(&t)), ("note", pso(note.as_deref())),
            ("snapshot", P::S(snapshot)), ("created_at", ps(&t)), ("updated_at", ps(&t))]).await?,
    };
    // Người chốt là người lập bảng: tự ký cấp “Người lập”
    if levels.first().map(String::as_str) == Some("preparer") {
        run(&s.db, "INSERT INTO att_sheet_approvals (month, level, user_id, note, created_at) VALUES (?, ?, ?, ?, ?)", &[ps(&month), ps("preparer"), P::I(u.id), ps("Lập và chốt bảng công"), ps(&t)]).await?;
    }
    let next: Vec<Option<i64>> = s.approvers_of(&month).await.into_iter().filter(|x| *x != u.id).map(Some).collect();
    let full = s.name_of(Some(u.id)).await;
    if !next.is_empty() {
        s.notify(&next, "attendance.timesheet", &format!("Bảng công tháng {} chờ bạn duyệt", month_label(&month)), &format!("{full} đã chốt bảng công ({} người)", users.len()), &format!("/attendance/timesheet?month={month}"), u.id).await;
    }
    let none = vi(&conf, "none");
    s.audit(u.id, "attendance.timesheet.lock", "attendance_timesheet", Some(sid), &format!("Chốt bảng công tháng {month} ({} người){}{}", users.len(),
        if pending > 0 { format!(", còn {pending} đề xuất chờ duyệt") } else { String::new() }, if none > 0 { format!(", {none} người chưa xác nhận") } else { String::new() })).await;
    ok(json!({ "ok": true, "users": users.len(), "pending_requests": pending, "unconfirmed": none, "comments": conf["comment"] }))
}

async fn ts_approvals(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let (month, _, _) = Svc::month_range(q.get("month").map(String::as_str));
    let mut st = s.approval_state(&month, Some(&u)).await;
    st["sheet"] = sheet_info(&s, &month).await;
    ok(st)
}

/// Duyệt bảng công theo cấp hiện tại; cấp trưởng phòng duyệt theo từng phòng; duyệt xong cấp cuối → “Đã duyệt”.
async fn ts_approve(Extension(s): Extension<Svc>, State(st_app): State<crate::AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    validate(&b, R_TS_APPROVE, false)?;
    let month = vmonth(&b)?;
    let note = vstr(&b, "note", "Ghi chú", false, 2000, true)?.filter(|x| !x.is_empty());
    let dept_ids = vint_ids(&b, "department_ids");
    let sh = match s.sheet_of(&month).await {
        Some(x) if vs(&x, "status") == "locked" => x,
        Some(x) if vs(&x, "status") == "approved" => return bd("Bảng công tháng này đã được duyệt"),
        _ => return bd("Cần chốt bảng công trước khi duyệt"),
    };
    let levels = s.approval_levels().await;
    let t = now_ts();
    if levels.is_empty() {
        Svc::need_manage(&u)?;
    } else {
        let st = s.approval_state(&month, Some(&u)).await;
        if st["can"]["approve"] != json!(true) {
            let cur = st["current"].as_str().unwrap_or("");
            return fb(&format!("Bảng công đang chờ cấp “{}” duyệt; bạn không thuộc cấp này hoặc đã duyệt phần của mình", label_of(super::svc::APPROVAL_LEVELS, cur)));
        }
        let cur = st["current"].as_str().unwrap_or("").to_string();
        if cur == "dept_head" {
            let can_d: Vec<i64> = st["can"]["departments"].as_array().map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default();
            let ids: Vec<i64> = if dept_ids.is_empty() { can_d } else { can_d.into_iter().filter(|x| dept_ids.contains(x)).collect() };
            if ids.is_empty() {
                return bd("Không có phòng nào bạn được duyệt");
            }
            for id in ids {
                run(&s.db, "INSERT INTO att_sheet_approvals (month, level, department_id, user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)", &[ps(&month), ps("dept_head"), P::I(id), P::I(u.id), pso(note.as_deref()), ps(&t)]).await?;
            }
        } else {
            run(&s.db, "INSERT INTO att_sheet_approvals (month, level, user_id, note, created_at) VALUES (?, ?, ?, ?, ?)", &[ps(&month), ps(&cur), P::I(u.id), pso(note.as_deref()), ps(&t)]).await?;
        }
    }
    let after = s.approval_state(&month, None).await;
    let done = levels.is_empty() || after["levels"].as_array().is_some_and(|a| a.iter().all(|x| x["status"] == json!("done")));
    let label = month_label(&month);
    let sid = vi(&sh, "id");
    let full = s.name_of(Some(u.id)).await;
    if done {
        let snap = make_snapshot(&s, &month).await;
        let note_v = note.clone().or_else(|| Some(vs(&sh, "note")).filter(|x| !x.is_empty()));
        s.update("att_timesheets", sid, vec![("status", ps("approved")), ("approved_by", P::I(u.id)), ("approved_at", ps(&t)), ("note", pso(note_v.as_deref())), ("snapshot", P::S(snap)), ("updated_at", ps(&t))]).await?;
        let mut to: Vec<Option<i64>> = s.users_with_perm(PERM_MANAGE).await.into_iter().map(Some).collect();
        to.push(nz(&sh, "locked_by"));
        s.notify(&to, "attendance.timesheet", &format!("Bảng công tháng {label} đã được duyệt"), &format!("Duyệt cuối: {full}. Số liệu sẵn sàng cho tính lương."), &format!("/attendance/timesheet?month={month}"), u.id).await;
        // Phát sau khi đã ghi CSDL; payload tối thiểu, khớp `ctx.events.emit` của Node (module Lương/automation nghe).
        st_app.events.emit("attendance.timesheet.approved", json!({ "id": sid, "type": "attendance_timesheet", "title": format!("Bảng công tháng {label}"), "actor_id": u.id, "month": month }));
    } else {
        let next: Vec<Option<i64>> = s.approvers_of(&month).await.into_iter().filter(|x| *x != u.id).map(Some).collect();
        if !next.is_empty() {
            let cur = after["current"].as_str().unwrap_or("");
            s.notify(&next, "attendance.timesheet", &format!("Bảng công tháng {label} chờ bạn duyệt"), &format!("Cấp hiện tại: {}", label_of(super::svc::APPROVAL_LEVELS, cur)), &format!("/attendance/timesheet?month={month}"), u.id).await;
        }
    }
    s.audit(u.id, "attendance.timesheet.approve", "attendance_timesheet", Some(sid), &format!("Duyệt bảng công tháng {month}{}", if done { " (duyệt cuối)" } else { "" })).await;
    ok(json!({ "ok": true, "approved": done, "current": if done { Value::Null } else { after["current"].clone() } }))
}

/// Người duyệt ở cấp hiện tại trả lại bảng công (mở lại để điều chỉnh); các cấp đã duyệt bị hủy.
async fn ts_reject(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    validate(&b, R_TS_REJECT, false)?;
    let month = vmonth(&b)?;
    let reason = vstr(&b, "reason", "Lý do trả lại", true, 2000, true)?.unwrap_or_default();
    let Some(sh) = s.sheet_of(&month).await.filter(|x| vs(x, "status") == "locked") else { return bd("Bảng công không ở trạng thái chờ duyệt") };
    let st = s.approval_state(&month, Some(&u)).await;
    if st["can"]["reject"] != json!(true) && !Svc::can_manage(&u) {
        return fb("Chỉ người duyệt ở cấp hiện tại được trả lại bảng công");
    }
    let t = now_ts();
    let sid = vi(&sh, "id");
    s.update("att_timesheets", sid, vec![("status", ps("open")), ("returned_by", P::I(u.id)), ("returned_at", ps(&t)), ("return_reason", ps(&reason)),
        ("unlock_reason", P::S(format!("Trả lại: {reason}"))), ("unlocked_by", P::I(u.id)), ("unlocked_at", ps(&t)), ("updated_at", ps(&t))]).await?;
    run(&s.db, "UPDATE att_sheet_approvals SET revoked_at = ? WHERE month = ? AND revoked_at IS NULL", &[ps(&t), ps(&month)]).await?;
    let mut to: Vec<Option<i64>> = s.users_with_perm(PERM_MANAGE).await.into_iter().map(Some).collect();
    to.push(nz(&sh, "locked_by"));
    let full = s.name_of(Some(u.id)).await;
    s.notify(&to, "attendance.timesheet", &format!("Bảng công tháng {} bị trả lại", month_label(&month)), &format!("{full}: {reason}"), &format!("/attendance/timesheet?month={month}"), u.id).await;
    s.audit(u.id, "attendance.timesheet.reject", "attendance_timesheet", Some(sid), &format!("Trả lại bảng công tháng {month}: {reason}")).await;
    ok(json!({ "ok": true }))
}

async fn ts_unlock(Extension(s): Extension<Svc>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    Svc::need_manage(&u)?;
    validate(&b, R_TS_UNLOCK, false)?;
    let month = vmonth(&b)?;
    let reason = vstr(&b, "reason", "Lý do mở lại", true, 2000, true)?.unwrap_or_default();
    let Some(sh) = s.sheet_of(&month).await.filter(|x| vs(x, "status") != "open") else { return bd("Bảng công tháng này chưa chốt") };
    let t = now_ts();
    let sid = vi(&sh, "id");
    s.update("att_timesheets", sid, vec![("status", ps("open")), ("unlocked_by", P::I(u.id)), ("unlocked_at", ps(&t)), ("unlock_reason", ps(&reason)), ("updated_at", ps(&t))]).await?;
    run(&s.db, "UPDATE att_sheet_approvals SET revoked_at = ? WHERE month = ? AND revoked_at IS NULL", &[ps(&t), ps(&month)]).await?;
    s.audit(u.id, "attendance.timesheet.unlock", "attendance_timesheet", Some(sid), &format!("Mở lại bảng công tháng {month}: {reason}")).await;
    ok(json!({ "ok": true }))
}

#[allow(dead_code)]
fn _keep(_: f64) -> f64 {
    round2(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chi_nguoi_duyet_duoc_chi_dinh_moi_duyet() {
        let user = |id, is_admin| User {
            id, is_admin, username: String::new(), perms: vec![], department_id: None, is_manager: false,
            managed_dept_ids: vec![], direct_report_ids: vec![],
        };
        let x = json!({ "status": "pending", "approver_id": 7 });
        assert!(decide(&x, &user(7, false)));
        assert!(!decide(&x, &user(1, true)), "admin không duyệt thay");
        assert!(!decide(&json!({ "status": "pending", "approver_id": null }), &user(1, true)));
        assert!(!decide(&json!({ "status": "approved", "approver_id": 7 }), &user(7, false)));
    }
}
