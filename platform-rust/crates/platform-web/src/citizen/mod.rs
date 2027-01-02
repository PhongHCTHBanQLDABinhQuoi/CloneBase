//! citizen — Tiếp công dân – Đơn thư (`/api/citizen/*`), khớp `server/modules/citizen`. WAVE 7, **module PII nặng**.
//!
//! QUY TẮC DỮ LIỆU NHẠY CẢM (lệnh thường trực — KHÔNG nới):
//!  * Kiểm quyền bằng `perms` TRỰC TIẾP (`has`), KHÔNG dùng `User::can` (admin `*` KHÔNG tự xem dữ liệu công dân).
//!  * Danh tính người tố cáo / bản ghi "giữ bí mật" chỉ hiện với quyền `citizen.denunciation` hoặc người vào sổ.
//!  * CCCD đầy đủ chỉ với quyền tiếp nhận/quản lý; còn lại che `****1234`.
//!  * Không đưa họ tên, địa chỉ, CCCD, nội dung đơn vào thông báo, nhật ký hệ thống (audit), công việc, sự kiện.
//!  * Per-object: `citizen_petition`, `citizen_reception`, `citizen_template` đăng ký vào `EntityRegistry` (admin không vượt).
//! Bảng `ct_*` do migration `0029_citizen.sql` (đúng DDL Node, SQLite chung).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
pub mod consts;
mod files;
mod petition;
mod public;
mod receptions;
mod report;
mod rest;
mod schedules;
mod tpl;

use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::tables_svc::{all, insert_id, one, run, vi, vs, R, P};
use async_trait::async_trait;
use axum::extract::Request;
use axum::http::StatusCode;
use axum::extract::DefaultBodyLimit;
use axum::middleware::{from_fn, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use consts::*;
use platform_core::{entity::EntityAccess, User};
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub use crate::meetings::{now_str as now, today_str as today};

#[derive(Clone)]
pub struct CitizenService {
    pub db: SqlitePool,
}
impl CitizenService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }
}
pub(crate) type Svc = Extension<CitizenService>;

// ───────────────────────────── lỗi, tiện ích JSON ─────────────────────────────
pub(crate) fn fail(code: StatusCode, msg: impl Into<String>) -> Response {
    (code, Json(json!({ "error": msg.into() }))).into_response()
}
pub(crate) fn bad(m: impl Into<String>) -> Response {
    fail(StatusCode::BAD_REQUEST, m)
}
pub(crate) fn forbid(m: impl Into<String>) -> Response {
    fail(StatusCode::FORBIDDEN, m)
}
pub(crate) fn not_found(m: impl Into<String>) -> Response {
    fail(StatusCode::NOT_FOUND, m)
}
pub(crate) fn need(cond: bool, msg: &str) -> R<()> {
    if cond { Ok(()) } else { Err(forbid(msg)) }
}
pub(crate) const NO_PERM: &str = "Bạn không có quyền thực hiện thao tác này";

/// Chuỗi (rỗng nếu null).
pub(crate) fn s(v: &Value, k: &str) -> String {
    vs(v, k)
}
/// Chuỗi không rỗng, hoặc None.
pub(crate) fn so(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from)
}
/// Số nguyên, hoặc None (null/thiếu).
pub(crate) fn io(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
pub(crate) fn truthy(v: &Value, k: &str) -> bool {
    match v.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0),
        Some(Value::String(t)) => !t.is_empty() && t != "0" && t != "false",
        _ => false,
    }
}
pub(crate) fn p_s(v: &str) -> P {
    P::S(v.to_string())
}
pub(crate) fn p_o(v: Option<String>) -> P {
    v.map_or(P::N, P::S)
}
pub(crate) fn p_i(v: Option<i64>) -> P {
    v.map_or(P::N, P::I)
}
/// Cắt theo ký tự.
pub(crate) fn cut(t: &str, n: usize) -> String {
    t.chars().take(n).collect()
}
/// Cột JSON dạng chuỗi → Value (mặc định `def`).
pub(crate) fn jv(v: &Value, k: &str, def: Value) -> Value {
    match v.get(k) {
        Some(Value::String(t)) if !t.is_empty() => serde_json::from_str(t).unwrap_or(def),
        Some(Value::Null) | None => def,
        Some(Value::String(_)) => def,
        Some(o) => o.clone(),
    }
}
pub(crate) fn id_list(v: &Value) -> Vec<i64> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default()
}

// ───────────────────────────── ngày giờ ─────────────────────────────
pub(crate) fn parse_ymd(t: &str) -> Option<time::Date> {
    let t = t.get(..10)?;
    if t.get(4..5)? != "-" || t.get(7..8)? != "-" {
        return None;
    }
    let (y, m, d): (i32, u8, u8) = (t.get(0..4)?.parse().ok()?, t.get(5..7)?.parse().ok()?, t.get(8..10)?.parse().ok()?);
    time::Date::from_calendar_date(y, time::Month::try_from(m).ok()?, d).ok()
}
pub(crate) fn ymd(d: time::Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), u8::from(d.month()), d.day())
}
pub(crate) fn add_cal(t: &str, n: i64) -> String {
    parse_ymd(t).and_then(|d| d.checked_add(time::Duration::days(n))).map_or_else(|| t.to_string(), ymd)
}
pub(crate) fn days_between(a: &str, b: &str) -> i64 {
    match (parse_ymd(a), parse_ymd(b)) {
        (Some(a), Some(b)) => (b - a).whole_days(),
        _ => 0,
    }
}
pub(crate) fn is_ymd(t: &str) -> bool {
    t.len() == 10 && parse_ymd(t).is_some()
}
/// `dd/mm/yyyy`.
pub(crate) fn fmt_vn(t: &str) -> String {
    if t.len() >= 10 { format!("{}/{}/{}", &t[8..10], &t[5..7], &t[0..4]) } else { String::new() }
}

/// Lịch làm việc (bảng `holidays` + `work.saturday`) — khớp `createCalendar` của Node.
pub(crate) struct Cal {
    holidays: HashSet<String>,
    makeup: HashSet<String>,
    work_sat: bool,
}
impl Cal {
    pub async fn load(db: &SqlitePool) -> Cal {
        let mut c = Cal { holidays: HashSet::new(), makeup: HashSet::new(), work_sat: false };
        for r in all(db, "SELECT date, part, kind FROM holidays", &[]).await {
            let d = s(&r, "date");
            if s(&r, "kind") == "makeup" {
                c.makeup.insert(d);
            } else if !matches!(s(&r, "part").as_str(), "morning" | "afternoon") {
                c.holidays.insert(d);
            }
        }
        if let Some(r) = one(db, "SELECT value FROM settings WHERE key = 'work.saturday'", &[]).await {
            let raw = s(&r, "value");
            let v: Value = serde_json::from_str(&raw).unwrap_or(Value::String(raw));
            c.work_sat = match v {
                Value::Bool(b) => b,
                Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
                Value::String(t) => t == "true" || t == "1",
                _ => false,
            };
        }
        c
    }
    pub fn is_working(&self, t: &str) -> bool {
        let Some(d) = parse_ymd(t) else { return false };
        if self.makeup.contains(&ymd(d)) {
            return true;
        }
        match d.weekday() {
            time::Weekday::Sunday => false,
            time::Weekday::Saturday if !self.work_sat => false,
            _ => !self.holidays.contains(&ymd(d)),
        }
    }
    pub fn add_working(&self, from: &str, n: i64) -> String {
        let Some(mut d) = parse_ymd(from) else { return from.to_string() };
        let (mut added, mut guard) = (0, 0);
        while added < n && guard < 5000 {
            let Some(x) = d.next_day() else { break };
            d = x;
            added += i64::from(self.is_working(&ymd(d)));
            guard += 1;
        }
        ymd(d)
    }
    /// Số ngày làm việc trong [a, b].
    pub fn between(&self, a: &str, b: &str) -> i64 {
        let (Some(mut d), Some(e)) = (parse_ymd(a), parse_ymd(b)) else { return 0 };
        let (mut n, mut guard) = (0, 0);
        while d <= e && guard < 20000 {
            n += i64::from(self.is_working(&ymd(d)));
            guard += 1;
            let Some(x) = d.next_day() else { break };
            d = x;
        }
        n
    }
}

// ───────────────────────────── quyền (per-request) ─────────────────────────────
/// Quyền trực tiếp: admin `*` KHÔNG tự có.
pub(crate) fn has(u: &User, p: &str) -> bool {
    u.perms.iter().any(|x| x == p)
}
pub(crate) fn can_see_all(u: &User) -> bool {
    has(u, VIEW) || has(u, RECEIVE) || has(u, MANAGE)
}
pub(crate) fn can_receive(u: &User) -> bool {
    has(u, RECEIVE) || has(u, MANAGE)
}
pub(crate) fn can_handle(u: &User) -> bool {
    has(u, HANDLE) || has(u, MANAGE)
}
pub(crate) fn can_manage(u: &User) -> bool {
    has(u, MANAGE)
}
pub(crate) fn can_secret(u: &User) -> bool {
    has(u, SECRET_PERM)
}
pub(crate) fn can_report(u: &User) -> bool {
    has(u, VIEW) || has(u, MANAGE) || has(u, RECEIVE)
}
pub(crate) fn can_edit_schedule(u: &User) -> bool {
    can_receive(u)
}
pub(crate) fn perms_of(u: &User) -> Value {
    json!({
        "view": has(u, VIEW), "receive": has(u, RECEIVE), "handle": has(u, HANDLE), "manage": has(u, MANAGE), "secret": has(u, SECRET_PERM),
        "see_all": can_see_all(u), "can_receive": can_receive(u), "can_handle": can_handle(u), "report": can_report(u),
        "edit_schedule": can_edit_schedule(u), "config": can_manage(u) || u.perms.iter().any(|x| x == "*"),
    })
}

// ───────────────────────────── quyền (per-object) ─────────────────────────────
pub(crate) async fn get_petition(db: &SqlitePool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM ct_petitions WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
pub(crate) async fn get_reception(db: &SqlitePool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM ct_receptions WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
pub(crate) fn can_view_petition(u: &User, p: &Value) -> bool {
    can_see_all(u) || io(p, "handler_id") == Some(u.id) || io(p, "created_by") == Some(u.id)
}
pub(crate) fn can_work_petition(u: &User, p: &Value) -> bool {
    can_handle(u) || (io(p, "handler_id") == Some(u.id) && can_view_petition(u, p))
}
pub(crate) fn can_decide_petition(u: &User, p: &Value) -> bool {
    can_handle(u) && (can_see_all(u) || io(p, "handler_id") == Some(u.id))
}
pub(crate) fn can_edit_petition(u: &User, p: &Value) -> bool {
    can_receive(u) || (can_handle(u) && can_view_petition(u, p))
}
pub(crate) fn can_view_reception(u: &User, r: &Value) -> bool {
    can_see_all(u) || io(r, "created_by") == Some(u.id) || io(r, "receiver_id") == Some(u.id)
}
/// Danh tính hiện với: bản ghi không mật, hoặc có quyền `denunciation`, hoặc người vào sổ.
pub(crate) fn identity_visible(u: &User, rec: &Value) -> bool {
    !truthy(rec, "confidential") || can_secret(u) || io(rec, "created_by") == Some(u.id)
}
pub(crate) fn cccd_visible(u: &User, rec: &Value) -> bool {
    identity_visible(u, rec) && can_receive(u)
}
pub(crate) const SECRET: &str = "(Được giữ bí mật)";

// ───────────────────────────── chế độ "giữ bí mật": gỡ cờ, tệp, lịch sử, đơn trùng ─────────────────────────────
pub(crate) const MSG_UNSECRET: &str = "Chỉ người được xem danh tính người tố cáo mới được bỏ chế độ giữ bí mật";
pub(crate) const HIST_SECRET_ON: &str = "bật chế độ giữ bí mật";
pub(crate) const HIST_SECRET_OFF: &str = "bỏ chế độ giữ bí mật";
/// Kết quả so cờ "giữ bí mật" trước/sau khi lưu.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum FlagChange {
    Same,
    On,
    Off,
    /// Người sửa không được xem danh tính mà thao tác làm cờ về 0 → từ chối (403), KHÔNG lặng lẽ bỏ qua.
    Denied,
}
/// Quyết định THUẦN: `cur` cờ đang lưu, `next` cờ sau khi lưu, `vis` người sửa có được xem danh tính bản ghi không.
pub(crate) fn flag_change(cur: bool, next: bool, vis: bool) -> FlagChange {
    match (cur, next) {
        (true, false) if !vis => FlagChange::Denied,
        (true, false) => FlagChange::Off,
        (false, true) => FlagChange::On,
        _ => FlagChange::Same,
    }
}
/// Cờ sau khi lưu: lấy từ dữ liệu đã làm sạch nếu có khoá `confidential`, không thì giữ cờ cũ.
pub(crate) fn next_flag(data: &Map<String, Value>, cur: bool) -> bool {
    match data.get("confidential") {
        Some(v) => truthy(&json!({ "c": v }), "c"),
        None => cur,
    }
}
/// Cắt khỏi MỘT dòng lịch sử phần chỉ người được xem danh tính mới được thấy:
///  * `hide_files`: tên tệp trong dòng cũ ("đính kèm 2 tệp: a.pdf, b.pdf" → "đính kèm 2 tệp"; "xóa tệp a.pdf" → "xóa 1 tệp đính kèm");
///  * `hide_dup`: đoạn ", gửi lần thứ N" ở dòng vào sổ (nối đơn này với đơn bí mật của cùng người).
pub(crate) fn scrub_history_text(action: &str, text: &str, hide_files: bool, hide_dup: bool) -> String {
    if hide_files && action == "file" {
        if let Some(rest) = text.strip_prefix("đính kèm ") {
            let n: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
            if !n.is_empty() && rest[n.len()..].starts_with(" tệp: ") {
                return format!("đính kèm {n} tệp");
            }
        } else if text.starts_with("xóa tệp ") {
            return "xóa 1 tệp đính kèm".to_string();
        }
    }
    if hide_dup && action == "create" {
        const MARK: &str = ", gửi lần thứ ";
        let mut from = 0;
        while let Some(i) = text[from..].find(MARK).map(|i| i + from) {
            let after = i + MARK.len();
            let n = text[after..].chars().take_while(|c| c.is_ascii_digit()).count();
            if n > 0 {
                return format!("{}{}", &text[..i], &text[after + n..]);
            }
            from = after;
        }
    }
    text.to_string()
}
/// Lịch sử đã lọc theo quyền người xem (xem `scrub_history_text`).
pub(crate) fn history_view(mut rows: Vec<Value>, hide_files: bool, hide_dup: bool) -> Vec<Value> {
    if hide_files || hide_dup {
        for h in &mut rows {
            if let Some(t) = so(h, "text") {
                h["text"] = json!(scrub_history_text(&s(h, "action"), &t, hide_files, hide_dup));
            }
        }
    }
    rows
}
/// Tệp đính kèm theo quyền: người không được xem danh tính nhận danh sách RỖNG + số tệp bị ẩn (tên tệp bản quét
/// đơn thường chứa họ tên; nội dung tệp chính là đơn có chữ ký). `None` = không ẩn gì (không trả khoá `files_hidden`).
pub(crate) fn files_view(files: Vec<Value>, vis: bool) -> (Vec<Value>, Option<usize>) {
    if vis || files.is_empty() { (files, None) } else { (vec![], Some(files.len())) }
}
/// Kết quả dò trùng của một đơn BÍ MẬT mà người gọi không được xem danh tính: chỉ giữ khi trùng theo NỘI DUNG
/// (lý do "Nội dung gần trùng" — không phụ thuộc người đứng đơn), bỏ mọi lý do/điểm về họ tên, CCCD, địa chỉ.
/// `None` ⇒ loại khỏi kết quả (chỉ trùng theo người — nếu trả sẽ thành máy dò "ai đứng đơn tố cáo").
pub(crate) fn dup_entry_hidden(reasons: &[String]) -> Option<(i64, Vec<String>)> {
    reasons.iter().any(|r| r == DUP_CONTENT).then(|| (2, vec![DUP_CONTENT.to_string()]))
}
pub(crate) const DUP_CONTENT: &str = "Nội dung gần trùng";
/// Số lần gửi HIỂN THỊ: `hide` (đơn này hoặc đơn nó trùng là bí mật với người xem) → 1; ngược lại trừ số đơn bí mật
/// của cùng người vào sổ trước đó mà người xem không được biết (`hidden_prior`), tối thiểu 1.
pub(crate) fn shown_times(stored: i64, hide: bool, hidden_prior: i64) -> i64 {
    if hide {
        1
    } else if stored > 1 {
        (stored - hidden_prior).max(1)
    } else {
        stored
    }
}
/// Đếm (tương quan theo bí danh `p`, 1 tham số = id người xem) số đơn BÍ MẬT người xem không được xem danh tính,
/// vào sổ TRƯỚC đơn `p` và có chung người đứng đơn (cùng CCCD hoặc cùng họ tên không dấu).
pub(crate) const HIDDEN_PRIOR_SQL: &str = "(SELECT COUNT(*) FROM ct_petitions c WHERE c.deleted_at IS NULL AND COALESCE(c.confidential, 0) <> 0 AND COALESCE(c.created_by, 0) <> ? AND c.id < p.id \
     AND EXISTS (SELECT 1 FROM ct_petitioners a JOIN ct_petitioners b ON b.petition_id = c.id WHERE a.petition_id = p.id \
     AND ((a.id_norm IS NOT NULL AND b.id_norm = a.id_norm) OR (COALESCE(a.name_norm, '') <> '' AND b.name_norm = a.name_norm))))";
/// Liên kết "đơn trùng" theo quyền người xem (mục che: `duplicate_of`, `duplicate`, `times_sent`, "gửi lần thứ N").
pub(crate) struct DupView {
    /// Không trả liên kết tới đơn trùng (một trong hai đơn của cặp là bí mật với người xem).
    pub hide_link: bool,
    /// Số lần gửi hiển thị.
    pub times: i64,
    /// Có giá trị nào bị che so với CSDL (⇒ không nhận lại `duplicate_of`/`times_sent` từ biểu mẫu, cắt lịch sử).
    pub masked: bool,
}
pub(crate) async fn dup_view(db: &SqlitePool, u: &User, p: &Value) -> DupView {
    let stored = io(p, "times_sent").unwrap_or(1);
    let dup_of = io(p, "duplicate_of").filter(|d| *d != 0);
    if can_secret(u) || (dup_of.is_none() && stored <= 1) {
        return DupView { hide_link: false, times: stored, masked: false };
    }
    let mut hide = !identity_visible(u, p);
    if !hide {
        if let Some(d) = dup_of {
            hide = get_petition(db, d).await.is_some_and(|x| !identity_visible(u, &x));
        }
    }
    let prior = if !hide && stored > 1 {
        crate::tables_svc::count(db, &format!("SELECT {HIDDEN_PRIOR_SQL} FROM ct_petitions p WHERE p.id = ?"), &[P::I(u.id), P::I(vi(p, "id"))]).await
    } else {
        0
    };
    let times = shown_times(stored, hide, prior);
    DupView { hide_link: hide, times, masked: (hide && dup_of.is_some()) || times != stored }
}
/// Lượt tiếp gắn với đơn BÍ MẬT mà người xem không được xem danh tính của đơn đó (lượt tiếp ghi loại khác tố cáo
/// nhưng đơn vào sổ từ đó là tố cáo / được chuyển thành bí mật sau).
pub(crate) async fn reception_link_hidden(db: &SqlitePool, u: &User, x: &Value) -> bool {
    if can_secret(u) {
        return false;
    }
    match io(x, "petition_id") {
        Some(pid) => get_petition(db, pid).await.is_some_and(|p| !identity_visible(u, &p)),
        None => false,
    }
}
/// Bản ghi dùng để XÉT QUYỀN xem danh tính của lượt tiếp: bản thân lượt tiếp, hoặc — khi đơn liên kết là bí mật với
/// người xem — một bản coi như bí mật của người khác (mọi hàm `identity_visible`/`cccd_visible`/`mask_person` đều che).
pub(crate) async fn reception_vis_rec(db: &SqlitePool, u: &User, x: &Value) -> Value {
    let mut v = x.clone();
    if reception_link_hidden(db, u, x).await {
        v["confidential"] = json!(1);
        v["created_by"] = Value::Null;
    }
    v
}
/// Đơn bí mật có gắn lượt tiếp ⇒ lượt tiếp cũng phải bí mật (ghi một dòng lịch sử riêng ở lượt tiếp khi cờ đổi).
pub(crate) async fn sync_reception_secret(db: &SqlitePool, uid: i64, rid: Option<i64>, pid: i64) -> R<()> {
    let Some(rid) = rid.filter(|r| *r != 0) else { return Ok(()) };
    let n = run(
        db,
        "UPDATE ct_receptions SET confidential = 1, updated_at = ? WHERE id = ? AND petition_id = ? AND deleted_at IS NULL AND COALESCE(confidential, 0) = 0",
        &[P::S(now()), P::I(rid), P::I(pid)],
    )
    .await?;
    if n > 0 {
        hist(db, "reception", rid, Some(uid), "confidential", &format!("{HIST_SECRET_ON} (đơn vào sổ từ lượt tiếp này được giữ bí mật)")).await;
    }
    Ok(())
}
pub(crate) fn mask_id(t: &str) -> String {
    let n = t.chars().count();
    if n == 0 {
        return String::new();
    }
    format!("{}{}", "*".repeat(n.saturating_sub(4)), t.chars().skip(n.saturating_sub(4)).collect::<String>())
}
/// Che một người đứng đơn / đại diện theo quyền người xem.
pub(crate) fn mask_person(u: &User, rec: &Value, x: &Value) -> Value {
    let mut o = x.clone();
    // name_norm / id_norm là cột tra cứu nội bộ (tên không dấu + ĐỦ chữ số CCCD): để lọt ra ngoài thì việc che
    // danh tính người tố cáo và che CCCD thành vô nghĩa → KHÔNG BAO GIỜ trả, bất kể quyền người xem.
    if let Some(m) = o.as_object_mut() {
        m.remove("name_norm");
        m.remove("id_norm");
    }
    if !identity_visible(u, rec) {
        o["full_name"] = json!(SECRET);
        for k in ["address", "phone", "id_number"] {
            o[k] = Value::Null;
        }
        o["hidden"] = json!(true);
    } else if let Some(idn) = so(x, "id_number") {
        o["id_number"] = if cccd_visible(u, rec) { json!(idn) } else { json!(mask_id(&idn)) };
    } else {
        o["id_number"] = Value::Null;
    }
    o
}
/// Bộ lọc gửi trong thân yêu cầu (`POST …/search`) → cùng dạng map với query string (mọi giá trị là chuỗi).
pub(crate) fn body_filters(b: &Value) -> HashMap<String, String> {
    let mut o = HashMap::new();
    for (k, v) in b.as_object().into_iter().flatten() {
        match v {
            Value::String(t) => o.insert(k.clone(), t.clone()),
            Value::Number(n) => o.insert(k.clone(), n.as_i64().map_or_else(|| n.to_string(), |i| i.to_string())),
            Value::Bool(x) => o.insert(k.clone(), if *x { "1" } else { "0" }.to_string()),
            _ => None,
        };
    }
    o
}
/// Người sửa không được xem CCCD đầy đủ sẽ gửi lại số ở dạng che (`********1234`). Khôi phục số thật từ danh
/// sách cũ bằng cách KHỚP CHÍNH DẠNG CHE (ưu tiên cùng vị trí, rồi tới dòng cũ khác chưa dùng) — không khớp
/// theo thứ tự dòng thuần túy, để xóa/đảo dòng không gán số của người này cho người khác. Không khớp ⇒ bỏ trống.
pub(crate) fn restore_masked_ids(list: &mut [Value], old: &[Value]) {
    let masked: Vec<Option<String>> = old.iter().map(|o| so(o, "id_number").map(|n| mask_id(&n))).collect();
    let mut used = vec![false; old.len()];
    for (i, x) in list.iter_mut().enumerate() {
        let sent = s(x, "id_number");
        if !sent.contains('*') {
            continue;
        }
        let hit = if masked.get(i).is_some_and(|m| m.as_deref() == Some(sent.as_str())) && !used[i] {
            Some(i)
        } else {
            (0..old.len()).find(|&j| !used[j] && masked[j].as_deref() == Some(sent.as_str()))
        };
        x["id_number"] = match hit {
            Some(j) => {
                used[j] = true;
                old[j]["id_number"].clone()
            }
            None => Value::Null,
        };
    }
}
pub(crate) fn petitioner_label(u: &User, p: &Value, people: &[Value]) -> String {
    if !identity_visible(u, p) {
        return if s(p, "category") == "to_cao" { format!("Người tố cáo {}", SECRET.to_lowercase()) } else { SECRET.to_string() };
    }
    if truthy(p, "anonymous") && people.is_empty() {
        return "Đơn không rõ họ tên".into();
    }
    let Some(first) = people.first() else { return String::new() };
    let n = people.len();
    if n > 1 { format!("{} và {} người khác", s(first, "full_name"), n - 1) } else { s(first, "full_name") }
}

// ───────────────────────────── chuẩn hóa chuỗi ─────────────────────────────
pub(crate) fn norm(t: &str) -> String {
    let u = crate::tables_svc::unaccent(t);
    let cleaned: String = u.chars().map(|c| if c.is_ascii_lowercase() || c.is_ascii_digit() || c == ' ' { c } else { ' ' }).collect();
    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}
pub(crate) fn digits(t: &str) -> String {
    t.chars().filter(|c| c.is_ascii_digit()).collect()
}
const STOP: [&str; 26] = [
    "cua", "cho", "voi", "trong", "theo", "nhung", "cac", "mot", "duoc", "khong", "viec", "den", "tai", "ve", "va", "la", "co", "da", "de", "nay", "thi", "ong", "ba", "toi", "chung", "don",
];
pub(crate) fn tokens(t: &str) -> HashSet<String> {
    norm(t).split(' ').filter(|w| w.chars().count() >= 3 && !STOP.contains(w) && *w != "nam" && *w != "ngay" && *w != "thang").map(String::from).collect()
}

// ───────────────────────────── validate (khớp core/http.js) ─────────────────────────────
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum T {
    Str,
    Int,
    Bool,
    Date,
    DateTime,
    Enum,
    IntArr,
    Arr,
    Json,
}
pub(crate) struct Rule {
    pub key: &'static str,
    pub t: T,
    pub req: bool,
    pub max: i64,
    pub min: Option<i64>,
    pub label: &'static str,
    /// Tập giá trị cho Enum (lấy khóa từ map nhãn) hoặc danh sách cố định.
    pub values: Option<Vec<String>>,
    pub alnum: bool,
    pub time_hhmm: bool,
}
pub(crate) fn rule(key: &'static str, t: T, label: &'static str) -> Rule {
    Rule { key, t, req: false, max: 0, min: None, label, values: None, alnum: false, time_hhmm: false }
}
impl Rule {
    pub fn req(mut self) -> Self {
        self.req = true;
        self
    }
    pub fn max(mut self, n: i64) -> Self {
        self.max = n;
        self
    }
    pub fn min(mut self, n: i64) -> Self {
        self.min = Some(n);
        self
    }
    pub fn vals(mut self, m: &Value) -> Self {
        self.values = Some(keys(m));
        self
    }
    pub fn list(mut self, v: &[&str]) -> Self {
        self.values = Some(v.iter().map(|x| x.to_string()).collect());
        self
    }
    pub fn alnum(mut self) -> Self {
        self.alnum = true;
        self
    }
    pub fn hhmm(mut self) -> Self {
        self.time_hhmm = true;
        self
    }
}
fn lab_of(r: &Rule) -> &str {
    if r.label.is_empty() { r.key } else { r.label }
}
/// Giống `validate()` của Node: lỗi đầu tiên → 400. `partial`: bỏ qua trường vắng.
pub(crate) fn validate(body: &Value, rules: &[Rule], partial: bool) -> R<Map<String, Value>> {
    let mut out = Map::new();
    let empty = Map::new();
    let b = body.as_object().unwrap_or(&empty);
    let mut first_err: Option<String> = None;
    let mut err = |m: String| {
        if first_err.is_none() {
            first_err = Some(m);
        }
    };
    for r in rules {
        let Some(raw) = b.get(r.key) else {
            if !partial && r.req {
                err(format!("{} là bắt buộc", lab_of(r)));
            }
            continue;
        };
        let mut v = raw.clone();
        if matches!(&v, Value::String(t) if t.is_empty()) && r.t != T::Str {
            v = Value::Null;
        }
        if v.is_null() {
            if r.req {
                err(format!("{} là bắt buộc", lab_of(r)));
            } else {
                out.insert(r.key.into(), Value::Null);
            }
            continue;
        }
        let res: Result<Value, String> = (|| match r.t {
            T::Str => {
                let t = match &v {
                    Value::String(t) => t.trim().to_string(),
                    o => o.to_string().trim_matches('"').trim().to_string(),
                };
                if r.req && t.is_empty() {
                    return Err(format!("{} là bắt buộc", lab_of(r)));
                }
                if r.max > 0 && t.chars().count() as i64 > r.max {
                    return Err(format!("{} tối đa {} ký tự", lab_of(r), r.max));
                }
                if r.alnum && !t.chars().all(|c| c.is_ascii_alphanumeric()) {
                    return Err(format!("{} không đúng định dạng", lab_of(r)));
                }
                if r.time_hhmm && !t.is_empty() {
                    let ok = t.len() == 5 && t.as_bytes()[2] == b':' && t[..2].parse::<u32>().is_ok_and(|h| h < 24) && t[3..].parse::<u32>().is_ok_and(|m| m < 60);
                    if !ok {
                        return Err(format!("{} không đúng định dạng", lab_of(r)));
                    }
                }
                Ok(json!(t))
            }
            T::Int => {
                let n = match &v {
                    Value::Number(n) => n.as_f64(),
                    Value::String(t) => t.trim().parse::<f64>().ok(),
                    Value::Bool(b) => Some(f64::from(u8::from(*b))),
                    _ => None,
                };
                let Some(n) = n.filter(|n| n.fract() == 0.0 && n.is_finite()) else { return Err(format!("{} phải là số nguyên", lab_of(r))) };
                let n = n as i64;
                if r.min.is_some_and(|m| n < m) {
                    return Err(format!("{} tối thiểu {}", lab_of(r), r.min.unwrap_or(0)));
                }
                if r.max > 0 && n > r.max {
                    return Err(format!("{} tối đa {}", lab_of(r), r.max));
                }
                Ok(json!(n))
            }
            T::Bool => Ok(json!(i64::from(matches!(&v, Value::Bool(true)) || v == json!(1) || matches!(&v, Value::String(t) if t == "1" || t == "true" || t == "on")))),
            T::Date => {
                let t = match &v {
                    Value::String(t) => cut(t, 10),
                    o => cut(&o.to_string(), 10),
                };
                if !is_ymd(&t) {
                    return Err(format!("{} không phải ngày hợp lệ", lab_of(r)));
                }
                Ok(json!(t))
            }
            T::DateTime => crate::meetings::norm_datetime(v.as_str().unwrap_or("")).map(|x| json!(x)).map_err(|_| format!("{} không hợp lệ", lab_of(r))),
            T::Enum => {
                let t = v.as_str().unwrap_or("");
                if r.values.as_ref().is_some_and(|vs| vs.iter().any(|x| x == t)) { Ok(json!(t)) } else { Err(format!("{} không hợp lệ", lab_of(r))) }
            }
            T::IntArr => match &v {
                Value::Array(a) => Ok(Value::Array(a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|t| t.trim().parse().ok()))).map(|n| json!(n)).collect())),
                _ => Err(format!("{} phải là danh sách", lab_of(r))),
            },
            T::Arr => if v.is_array() { Ok(v.clone()) } else { Err(format!("{} phải là danh sách", lab_of(r))) },
            T::Json => match &v {
                Value::String(t) => serde_json::from_str(t).map_err(|_| format!("{} không hợp lệ", lab_of(r))),
                o => Ok(o.clone()),
            },
        })();
        match res {
            Ok(x) => {
                out.insert(r.key.into(), x);
            }
            Err(m) => err(m),
        }
    }
    match first_err {
        Some(m) => Err(bad(m)),
        None => Ok(out),
    }
}

// ───────────────────────────── ghi CSDL từ Map ─────────────────────────────
fn p_of(v: &Value) -> P {
    match v {
        Value::Null => P::N,
        Value::Bool(b) => P::I(i64::from(*b)),
        Value::Number(n) => n.as_i64().map_or_else(|| P::R(n.as_f64().unwrap_or(0.0)), P::I),
        Value::String(t) => P::S(t.clone()),
        o => P::S(o.to_string()),
    }
}
fn col_ok(k: &str) -> bool {
    !k.is_empty() && k.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}
/// INSERT từ Map (khóa là tên cột — chỉ khóa do mã nguồn đặt, đã lọc ký tự).
pub(crate) async fn db_insert(db: &SqlitePool, table: &str, m: &Map<String, Value>) -> R<i64> {
    let ks: Vec<&String> = m.keys().filter(|k| col_ok(k)).collect();
    let sql = format!("INSERT INTO {table} ({}) VALUES ({})", ks.iter().map(|k| k.as_str()).collect::<Vec<_>>().join(", "), vec!["?"; ks.len()].join(", "));
    let ps: Vec<P> = ks.iter().map(|k| p_of(&m[*k])).collect();
    insert_id(db, &sql, &ps).await
}
pub(crate) async fn db_update(db: &SqlitePool, table: &str, id: i64, m: &Map<String, Value>) -> R<u64> {
    let ks: Vec<&String> = m.keys().filter(|k| col_ok(k)).collect();
    if ks.is_empty() {
        return Ok(0);
    }
    let sql = format!("UPDATE {table} SET {} WHERE id = ?", ks.iter().map(|k| format!("{k} = ?")).collect::<Vec<_>>().join(", "));
    let mut ps: Vec<P> = ks.iter().map(|k| p_of(&m[*k])).collect();
    ps.push(P::I(id));
    run(db, &sql, &ps).await
}
pub(crate) fn set(m: &mut Map<String, Value>, k: &str, v: impl Into<Value>) {
    m.insert(k.into(), v.into());
}

// ───────────────────────────── cấu hình, hạn ─────────────────────────────
/// Cấu hình đã gộp mặc định + `settings['citizen.config']`.
/// Không dùng `cau_hinh::gop`: cấu hình này phải giữ cả khoá không có trong mặc định.
pub(crate) async fn cfg(db: &SqlitePool) -> Value {
    let mut out = default_config();
    let saved: Value = match one(db, "SELECT value FROM settings WHERE key = 'citizen.config'", &[]).await {
        Some(r) => serde_json::from_str(&s(&r, "value")).unwrap_or(Value::Null),
        None => Value::Null,
    };
    if let Some(so_) = saved.as_object() {
        for (k, v) in so_ {
            if k == "types" {
                continue;
            }
            out[k] = v.clone();
        }
        if let Some(st) = saved.get("types").and_then(|x| x.as_object()) {
            for (tk, tv) in st {
                if let (Some(dst), Some(src)) = (out["types"].get_mut(tk).and_then(|x| x.as_object_mut()), tv.as_object()) {
                    for (a, b) in src {
                        dst.insert(a.clone(), b.clone());
                    }
                }
            }
        }
    }
    // Cơ quan chưa đặt địa danh riêng cho phân hệ này thì theo địa danh chung `org.place`.
    out["place"] = Value::String(platform_core::cau_hinh::dia_danh(db, saved.get("place").and_then(Value::as_str)).await);
    let def = default_config();
    for k in ["authorities", "fields"] {
        if !out[k].as_array().is_some_and(|a| !a.is_empty()) {
            out[k] = def[k].clone();
        }
    }
    theo_cap_tren(db, &mut out).await;
    out
}
/// Nhãn thẩm quyền còn nguyên văn mặc định thì đổi theo `org.parent`; nhãn quản trị tự viết giữ nguyên.
pub(crate) async fn theo_cap_tren(db: &SqlitePool, cfg: &mut Value) {
    let Some(thu_truong) = platform_core::cau_hinh::thu_truong_cap_tren_rieng(db).await else { return };
    let goc = default_config();
    let goc = authority_label(&goc, "ubnd_phuong");
    for a in cfg["authorities"].as_array_mut().into_iter().flatten() {
        if a["label"] == goc.as_str() {
            a["label"] = Value::String(consts::nhan_cap_tren(&thu_truong));
        }
    }
}
pub(crate) fn type_key(p: &Value) -> &'static str {
    let cat = s(p, "category");
    if cat == "khieu_nai" && io(p, "complaint_round") == Some(2) {
        "khieu_nai_2"
    } else {
        match cat.as_str() {
            "khieu_nai" => "khieu_nai",
            "to_cao" => "to_cao",
            "kien_nghi" => "kien_nghi",
            "phan_anh" => "phan_anh",
            _ => "",
        }
    }
}
pub(crate) fn type_cfg(cfg: &Value, p: &Value) -> Value {
    cfg["types"].get(type_key(p)).cloned().unwrap_or_else(|| cfg["types"]["kien_nghi"].clone())
}
pub(crate) fn authority_label(cfg: &Value, v: &str) -> String {
    cfg["authorities"].as_array().and_then(|a| a.iter().find(|x| s(x, "value") == v)).map_or_else(|| v.to_string(), |x| s(x, "label"))
}
fn num(v: &Value, k: &str) -> i64 {
    match v.get(k) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) as i64,
        Some(Value::String(t)) => t.trim().parse().unwrap_or(0),
        _ => 0,
    }
}
/// Cộng n ngày: 'work' ngày làm việc; ngược lại ngày lịch (dời sang ngày làm việc nếu `shift_holiday`).
pub(crate) fn add_days(cal: &Cal, cfg: &Value, from: &str, n: i64, unit: &str) -> Option<String> {
    if from.is_empty() {
        return None;
    }
    let from = &from[..from.len().min(10)];
    if n <= 0 {
        return Some(from.to_string());
    }
    if unit == "work" {
        return Some(cal.add_working(from, n));
    }
    let mut t = add_cal(from, n);
    if cfg.get("shift_holiday").map_or(true, |x| x.as_bool().unwrap_or(true)) {
        let mut g = 0;
        while !cal.is_working(&t) && g < 30 {
            t = add_cal(&t, 1);
            g += 1;
        }
    }
    Some(t)
}
pub(crate) fn unit_label(u: &str) -> &'static str {
    if u == "work" { "ngày làm việc" } else { "ngày" }
}
pub(crate) fn initial_due(cal: &Cal, cfg: &Value, p: &Value, days: Option<i64>) -> Option<String> {
    let t = type_cfg(cfg, p);
    add_days(cal, cfg, &s(p, "received_date"), days.unwrap_or_else(|| num(&t, "initial_days")), &s(&t, "initial_unit"))
}
pub(crate) fn resolve_due(cal: &Cal, cfg: &Value, p: &Value, accepted: &str, days: Option<i64>) -> Option<String> {
    let t = type_cfg(cfg, p);
    add_days(cal, cfg, accepted, days.unwrap_or_else(|| num(&t, "resolve_days")), &s(&t, "resolve_unit"))
}
pub(crate) fn current_due(p: &Value) -> Option<String> {
    match s(p, "status").as_str() {
        "new" => so(p, "initial_due"),
        "processing" => so(p, "resolve_due"),
        _ => None,
    }
}
pub(crate) fn due_state(cal: &Cal, cfg: &Value, p: &Value, d: &str) -> Value {
    let Some(due) = current_due(p) else { return Value::Null };
    if due.as_str() < d {
        return json!("overdue");
    }
    let soon = cal.add_working(d, num(cfg, "remind_days"));
    json!(if due <= soon { "soon" } else { "ok" })
}
pub(crate) fn on_time(p: &Value) -> Value {
    match (so(p, "closed_at"), so(p, "closed_due")) {
        (Some(c), Some(d)) => json!(c[..10] <= *d),
        _ => Value::Null,
    }
}
pub(crate) fn type_label_of(p: &Value) -> String {
    if s(p, "category") == "khieu_nai" && io(p, "complaint_round") == Some(2) {
        "khiếu nại lần hai".into()
    } else {
        lab(&CATEGORY, &s(p, "category")).to_lowercase()
    }
}
/// Tiêu đề KHÔNG chứa thông tin công dân.
pub(crate) fn safe_title(p: &Value) -> String {
    format!("Đơn {} ({})", s(p, "code"), type_label_of(p))
}

// ───────────────────────────── tiện ích DB ─────────────────────────────
pub(crate) async fn user_name(db: &SqlitePool, id: Option<i64>) -> String {
    let Some(id) = id else { return String::new() };
    one(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map(|r| s(&r, "full_name")).unwrap_or_default()
}
pub(crate) async fn is_active_user(db: &SqlitePool, id: i64) -> bool {
    one(db, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(id)]).await.is_some()
}
pub(crate) async fn dept_name(db: &SqlitePool, id: Option<i64>) -> String {
    let Some(id) = id else { return String::new() };
    one(db, "SELECT name FROM departments WHERE id = ?", &[P::I(id)]).await.map(|r| s(&r, "name")).unwrap_or_default()
}
/// Lịch sử nội bộ (KHÔNG vào nhật ký hệ thống).
pub(crate) async fn hist(db: &SqlitePool, entity: &str, eid: i64, uid: Option<i64>, action: &str, text: &str) {
    let _ = run(
        db,
        "INSERT INTO ct_history (entity, entity_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        &[p_s(entity), P::I(eid), p_i(uid), p_s(action), if text.is_empty() { P::N } else { P::S(cut(text, 2000)) }, P::S(now())],
    )
    .await;
}
pub(crate) async fn history_of(db: &SqlitePool, entity: &str, id: i64) -> Vec<Value> {
    all(
        db,
        "SELECT h.*, u.full_name AS user_name FROM ct_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.entity = ? AND h.entity_id = ? ORDER BY h.id",
        &[p_s(entity), P::I(id)],
    )
    .await
}
/// Nhật ký hệ thống: chỉ số vào sổ, KHÔNG họ tên/địa chỉ/CCCD/nội dung đơn.
pub(crate) async fn audit(db: &SqlitePool, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str) {
    let _ = run(
        db,
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        &[P::I(uid), p_s(action), p_s(entity), p_i(id), P::S(cut(summary, 500)), P::S(now())],
    )
    .await;
}
/// Thông báo (không kèm dữ liệu công dân). Bỏ người gửi, trùng, rỗng.
pub(crate) async fn notify(db: &SqlitePool, to: &[i64], actor: Option<i64>, kind: &str, title: &str, body: Option<&str>, link: &str, entity: Option<(&str, i64)>, action: bool) {
    let mut seen = HashSet::new();
    for &uid in to {
        if uid == 0 || Some(uid) == actor || !seen.insert(uid) {
            continue;
        }
        let _ = run(
            db,
            "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
            &[
                P::I(uid), p_s(kind), P::S(cut(title, 300)), body.map_or(P::N, |b| P::S(cut(b, 1000))), p_s(link),
                entity.map_or(P::N, |e| p_s(e.0)), entity.map_or(P::N, |e| P::I(e.1)), p_i(actor), P::S(now()), P::I(i64::from(action)),
            ],
        )
        .await;
    }
}
pub(crate) async fn notify_petition(db: &SqlitePool, to: &[i64], p: &Value, title: &str, body: Option<&str>, actor: Option<i64>, kind: &str, action: bool) {
    let id = vi(p, "id");
    notify(db, to, actor, kind, title, body, &format!("/citizen/petitions/{id}"), Some(("citizen_petition", id)), action).await;
}
/// Người có quyền `perm` TRỰC TIẾP (không tính admin `*`).
pub(crate) async fn users_with_perm(db: &SqlitePool, perm: &str) -> Vec<i64> {
    all(
        db,
        "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
         WHERE rp.perm_code = ? AND u.deleted_at IS NULL AND u.status = 'active'",
        &[p_s(perm)],
    )
    .await
    .iter()
    .map(|r| vi(r, "id"))
    .collect()
}

pub(crate) async fn petitioners_of(db: &SqlitePool, pid: i64) -> Vec<Value> {
    all(db, "SELECT * FROM ct_petitioners WHERE petition_id = ? ORDER BY sort_order, id", &[P::I(pid)]).await
}
pub(crate) async fn save_petitioners(db: &SqlitePool, pid: i64, list: &[Value]) -> R<()> {
    run(db, "DELETE FROM ct_petitioners WHERE petition_id = ?", &[P::I(pid)]).await?;
    for (i, x) in list.iter().enumerate() {
        let idn = so(x, "id_number");
        run(
            db,
            "INSERT INTO ct_petitioners (petition_id, sort_order, full_name, id_number, address, phone, is_representative, name_norm, id_norm) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[
                P::I(pid), P::I(i as i64), p_s(&s(x, "full_name")), p_o(idn.clone()), p_o(so(x, "address")), p_o(so(x, "phone")),
                P::I(i64::from(truthy(x, "is_representative"))), P::S(norm(&s(x, "full_name"))), idn.map(|d| digits(&d)).filter(|d| !d.is_empty()).map_or(P::N, P::S),
            ],
        )
        .await?;
    }
    Ok(())
}

/// Số vào sổ `PREFIX-YYYY-NNNN`. Gọi trong vùng khóa `CODE_LOCK` để không trùng.
pub(crate) static CODE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
pub(crate) async fn next_code(db: &SqlitePool, table: &str, prefix: &str) -> (String, i64, i64) {
    let year: i64 = today()[..4].parse().unwrap_or(2026);
    let seq = crate::tables_svc::count(db, &format!("SELECT COALESCE(MAX(code_seq), 0) FROM {table} WHERE code_year = ?"), &[P::I(year)]).await + 1;
    (format!("{prefix}-{year}-{seq:04}"), year, seq)
}
const LOOKUP_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
pub(crate) async fn new_lookup_code(db: &SqlitePool) -> R<String> {
    for _ in 0..20 {
        let mut b = [0u8; 10];
        let _ = getrandom::fill(&mut b);
        let t: String = b.iter().map(|x| LOOKUP_ALPHABET[(*x as usize) % LOOKUP_ALPHABET.len()] as char).collect();
        let code = format!("{}-{}", &t[..5], &t[5..]);
        if one(db, "SELECT 1 AS x FROM ct_petitions WHERE lookup_code = ?", &[p_s(&code)]).await.is_none() {
            return Ok(code);
        }
    }
    Err(fail(StatusCode::INTERNAL_SERVER_ERROR, "Không tạo được mã tra cứu"))
}
pub(crate) fn norm_lookup(t: &str) -> Option<String> {
    let t: String = t.to_uppercase().chars().filter(|c| c.is_ascii_uppercase() || c.is_ascii_digit()).collect();
    if t.len() == 10 { Some(format!("{}-{}", &t[..5], &t[5..])) } else { None }
}

/// Phát hiện đơn trùng / gửi nhiều lần (đơn của cùng người có nội dung tương tự; nội dung gần trùng).
///
/// `viewer`: người GỌI kiểm tra trùng (`None` = hệ thống tự tính khi vào sổ, khớp đầy đủ). Với đơn BÍ MẬT mà người gọi
/// không được xem danh tính, kết quả chỉ còn phần trùng theo nội dung (xem `dup_entry_hidden`) — nếu không, gửi một họ
/// tên/CCCD bất kỳ là biết người đó có đứng đơn tố cáo hay không.
pub(crate) async fn find_duplicates(db: &SqlitePool, people: &[Value], summary: &str, category: Option<&str>, exclude: Option<i64>, viewer: Option<&User>) -> Vec<Value> {
    let people: Vec<&Value> = people.iter().filter(|x| !s(x, "full_name").is_empty()).collect();
    let mut ids: Vec<String> = vec![];
    for x in &people {
        let d = digits(&s(x, "id_number"));
        if d.len() >= 9 && !ids.contains(&d) {
            ids.push(d);
        }
    }
    let mut names: Vec<String> = vec![];
    let mut addr_of: HashMap<String, String> = HashMap::new();
    for x in &people {
        let n = norm(&s(x, "full_name"));
        if n.is_empty() {
            continue;
        }
        if !names.contains(&n) {
            names.push(n.clone());
        }
        addr_of.insert(n, norm(&s(x, "address")));
    }
    let mut cand: HashMap<i64, (i64, Vec<String>)> = HashMap::new();
    let mut add = |pid: i64, reason: &str, w: i64, cand: &mut HashMap<i64, (i64, Vec<String>)>| {
        let c = cand.entry(pid).or_insert((0, vec![]));
        c.0 += w;
        if !c.1.iter().any(|r| r == reason) {
            c.1.push(reason.to_string());
        }
    };
    if !ids.is_empty() {
        let sql = format!("SELECT DISTINCT petition_id FROM ct_petitioners WHERE id_norm IN ({})", crate::tables_svc::placeholders(ids.len()));
        let ps: Vec<P> = ids.iter().map(|x| P::S(x.clone())).collect();
        for r in all(db, &sql, &ps).await {
            add(vi(&r, "petition_id"), "Trùng số căn cước của người đứng đơn", 3, &mut cand);
        }
    }
    if !names.is_empty() {
        let sql = format!("SELECT petition_id, name_norm, address FROM ct_petitioners WHERE name_norm IN ({})", crate::tables_svc::placeholders(names.len()));
        let ps: Vec<P> = names.iter().map(|x| P::S(x.clone())).collect();
        for r in all(db, &sql, &ps).await {
            let a = addr_of.get(&s(&r, "name_norm")).cloned().unwrap_or_default();
            let ra = norm(&s(&r, "address"));
            if !a.is_empty() && !ra.is_empty() && ra == a {
                add(vi(&r, "petition_id"), "Trùng họ tên và địa chỉ người đứng đơn", 2, &mut cand);
            } else {
                add(vi(&r, "petition_id"), "Trùng họ tên người đứng đơn", 1, &mut cand);
            }
        }
    }
    let tk = tokens(summary);
    let sim = |t: &str| -> f64 {
        let b = tokens(t);
        if tk.is_empty() || b.is_empty() {
            return 0.0;
        }
        tk.iter().filter(|w| b.contains(*w)).count() as f64 / tk.len().min(b.len()) as f64
    };
    let since = format!("{}-01-01", today()[..4].parse::<i64>().unwrap_or(2026) - 3);
    let mut sql = "SELECT id, summary, category FROM ct_petitions WHERE deleted_at IS NULL AND received_date >= ?".to_string();
    let mut ps = vec![P::S(since)];
    if let Some(c) = category {
        sql.push_str(" AND category = ?");
        ps.push(p_s(c));
    }
    sql.push_str(" ORDER BY id DESC LIMIT 3000");
    let mut sim_of: HashMap<i64, f64> = HashMap::new();
    for r in all(db, &sql, &ps).await {
        let sc = sim(&s(&r, "summary"));
        sim_of.insert(vi(&r, "id"), sc);
        if sc >= 0.7 {
            add(vi(&r, "id"), "Nội dung gần trùng", 2, &mut cand);
        }
    }
    let mut out: Vec<Value> = vec![];
    for (pid, (mut score, mut reasons)) in cand {
        if exclude == Some(pid) {
            continue;
        }
        let Some(p) = get_petition(db, pid).await else { continue };
        if viewer.is_some_and(|v| !identity_visible(v, &p)) {
            let Some((sc2, rs)) = dup_entry_hidden(&reasons) else { continue };
            score = sc2;
            reasons = rs;
        }
        let sc = sim_of.get(&pid).copied().unwrap_or_else(|| sim(&s(&p, "summary")));
        if sc >= 0.4 && !reasons.iter().any(|r| r == "Nội dung gần trùng") {
            score += 1;
            reasons.push("Nội dung tương tự".into());
        }
        let same = reasons.iter().any(|r| r.starts_with("Trùng"));
        let likely = (same && (sc >= 0.4 || category.is_some_and(|c| s(&p, "category") == c))) || sc >= 0.7;
        if !likely {
            continue;
        }
        out.push(json!({ "id": pid, "code": s(&p, "code"), "received_date": s(&p, "received_date"), "category": s(&p, "category"), "status": s(&p, "status"),
            "similarity": (sc * 100.0).round() as i64, "score": score, "reasons": reasons, "same_person": same }));
    }
    out.sort_by(|a, b| vi(b, "score").cmp(&vi(a, "score")).then(vi(b, "id").cmp(&vi(a, "id"))));
    out.truncate(10);
    out
}

// ───────────────────────────── dự án liên quan (bảng ipm/gpmb nếu có) ─────────────────────────────
pub(crate) struct ProjSrc {
    pub module: &'static str,
    pub table: &'static str,
    pub label: String,
    pub code: Option<String>,
    pub soft: bool,
}
pub(crate) async fn project_sources(db: &SqlitePool) -> Vec<ProjSrc> {
    let mut out = vec![];
    for (module, table) in [("ipm", "ipm_projects"), ("gpmb", "gpmb_projects")] {
        if one(db, "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", &[p_s(table)]).await.is_none() {
            continue;
        }
        let cols: Vec<String> = all(db, &format!("PRAGMA table_info({table})"), &[]).await.iter().map(|c| s(c, "name")).collect();
        let Some(label) = ["name", "title", "project_name", "ten"].iter().find(|c| cols.iter().any(|x| x == *c)) else { continue };
        let code = ["code", "short_code", "ma"].iter().find(|c| cols.iter().any(|x| x == *c)).map(|c| c.to_string());
        out.push(ProjSrc { module, table, label: label.to_string(), code, soft: cols.iter().any(|x| x == "deleted_at") });
    }
    out
}
pub(crate) async fn project_options(db: &SqlitePool, q: &str, limit: i64) -> Vec<Value> {
    let mut out = vec![];
    for sx in project_sources(db).await {
        let mut w = vec![if sx.soft { "deleted_at IS NULL".to_string() } else { "1=1".to_string() }];
        let mut ps: Vec<P> = vec![];
        if !q.is_empty() {
            w.push(format!("({} LIKE ?{})", sx.label, sx.code.as_ref().map_or(String::new(), |c| format!(" OR {c} LIKE ?"))));
            ps.push(P::S(format!("%{q}%")));
            if sx.code.is_some() {
                ps.push(P::S(format!("%{q}%")));
            }
        }
        let sql = format!(
            "SELECT id, {} AS label{} FROM {} WHERE {} ORDER BY id DESC LIMIT {limit}",
            sx.label,
            sx.code.as_ref().map_or(String::new(), |c| format!(", {c} AS code")),
            sx.table,
            w.join(" AND ")
        );
        for r in all(db, &sql, &ps).await {
            let l = s(&r, "label");
            out.push(json!({ "ref": format!("{}:{}", sx.module, vi(&r, "id")), "label": match so(&r, "code") { Some(c) => format!("{c} – {l}"), None => l } }));
        }
    }
    out
}
/// `{project_ref, project_name}` — ref phải tồn tại; không ref thì giữ tên nhập tay.
pub(crate) async fn resolve_project(db: &SqlitePool, pref: Option<&str>, pname: Option<&str>) -> R<(Option<String>, Option<String>)> {
    if let Some(rf) = pref.filter(|x| !x.is_empty()) {
        let mut it = rf.splitn(2, ':');
        let (module, id) = (it.next().unwrap_or(""), it.next().and_then(|x| x.parse::<i64>().ok()).unwrap_or(0));
        let srcs = project_sources(db).await;
        let Some(sx) = srcs.iter().find(|x| x.module == module).filter(|_| id > 0) else { return Err(bad("Dự án liên quan không tồn tại")) };
        // Dự án đã xoá mềm không còn chọn được (và không lộ lại tên qua đường gắn dự án).
        let alive = if sx.soft { " AND deleted_at IS NULL" } else { "" };
        let sql = format!("SELECT id, {} AS label{} FROM {} WHERE id = ?{alive}", sx.label, sx.code.as_ref().map_or(String::new(), |c| format!(", {c} AS code")), sx.table);
        let Some(r) = one(db, &sql, &[P::I(id)]).await else { return Err(bad("Dự án liên quan không tồn tại")) };
        let l = s(&r, "label");
        return Ok((Some(format!("{module}:{}", vi(&r, "id"))), Some(match so(&r, "code") { Some(c) => format!("{c} – {l}"), None => l })));
    }
    Ok((None, pname.filter(|x| !x.is_empty()).map(|x| cut(x, 300))))
}

// ───────────────────────────── giao việc (bảng tasks) ─────────────────────────────
/// Tạo công việc xử lý đơn: tiêu đề/mô tả KHÔNG chứa thông tin công dân.
pub(crate) async fn create_task(db: &SqlitePool, user: &User, p: &Value, assignee: i64, due: Option<String>, note: Option<&str>) -> Option<i64> {
    if one(db, "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'tasks'", &[]).await.is_none() {
        return None;
    }
    let t = now();
    let desc = format!(
        "Xử lý đơn theo phân hệ Tiếp công dân – Đơn thư (mở đơn {} để xem nội dung; cần quyền theo quy định).{}\nKhông ghi họ tên, địa chỉ, số căn cước, nội dung đơn của công dân vào công việc này.",
        s(p, "code"),
        note.filter(|n| !n.is_empty()).map_or(String::new(), |n| format!("\nGhi chú giao việc: {}", cut(n, 500)))
    );
    let dept = one(db, "SELECT department_id FROM users WHERE id = ?", &[P::I(assignee)]).await.and_then(|r| io(&r, "department_id"));
    insert_id(
        db,
        "INSERT INTO tasks (title, description, assigner_id, assignee_id, department_id, priority, status, progress, due_date, original_due_date, require_approval, source_type, source_id, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, 'high', 'todo', 0, ?, ?, 0, 'citizen_petition', ?, ?, ?, ?)",
        &[P::S(format!("Xử lý {}", safe_title(p))), P::S(desc), P::I(user.id), P::I(assignee), p_i(dept), p_o(due.clone()), p_o(due), P::I(vi(p, "id")), P::I(user.id), p_s(&t), p_s(&t)],
    )
    .await
    .ok()
}
pub(crate) async fn cancel_task(db: &SqlitePool, p: &Value) {
    if let Some(tid) = io(p, "task_id") {
        let _ = run(db, "UPDATE tasks SET status = 'cancelled', updated_at = ? WHERE id = ? AND status NOT IN ('done','cancelled')", &[P::S(now()), P::I(tid)]).await;
    }
}

// ───────────────────────────── per-object: EntityAccess ─────────────────────────────
#[derive(Clone, Copy)]
enum Kind {
    Petition,
    Reception,
    Template,
}
struct Entity {
    db: SqlitePool,
    kind: Kind,
}
#[async_trait]
impl EntityAccess for Entity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.kind {
            Kind::Petition => get_petition(&self.db, id).await.is_some_and(|p| can_view_petition(user, &p)),
            Kind::Reception => get_reception(&self.db, id).await.is_some_and(|r| can_view_reception(user, &r)),
            Kind::Template => can_manage(user) || can_see_all(user) || can_handle(user),
        }
    }
    // Luật riêng cho TỆP (xem được bản ghi VÀ được xem danh tính) KHÔNG nằm ở đây mà ở
    // `core_files/rules.rs:265 view_file` — vì `/api/files/*` nay do Rust phục vụ và phải hỏi luật
    // trước khi trả danh sách lẫn khi tải từng tệp. Đã đối chiếu với `canViewFile` bản Node
    // (02/01/2027): đơn dùng `identity_visible`, lượt tiếp dùng `identity_visible(reception_vis_rec)`.
    // Đây là chỗ dễ lọt PII nhất của phân hệ này: bản quét đơn tố cáo có họ tên và chữ ký, nên
    // người bị che danh tính không được mở, dù xem được bản ghi.
    // Tệp tải qua /api/citizen/... — không bình luận, không đính kèm qua lõi chung.
    async fn can_comment(&self, _user: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}
/// Sổ thực thể per-object (admin KHÔNG vượt quyền).
pub fn entities(svc: CitizenService) -> Vec<(&'static str, Arc<dyn EntityAccess>)> {
    [("citizen_petition", Kind::Petition), ("citizen_reception", Kind::Reception), ("citizen_template", Kind::Template)]
        .into_iter()
        .map(|(n, kind)| (n, Arc::new(Entity { db: svc.db.clone(), kind }) as Arc<dyn EntityAccess>))
        .collect()
}

// ───────────────────────────── quyền module ─────────────────────────────
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    let perms = [
        (VIEW, "Xem sổ tiếp công dân, sổ đơn thư, báo cáo (thông tin công dân)"),
        (RECEIVE, "Tiếp công dân, tiếp nhận và vào sổ đơn thư (Tổ Tiếp dân); xem đầy đủ số CCCD"),
        (HANDLE, "Xử lý đơn: thụ lý, không thụ lý, hướng dẫn, chuyển, trả, lưu, đình chỉ, gia hạn, giao xử lý"),
        (MANAGE, "Quản lý công tác tiếp công dân: cấu hình thời hạn, mẫu văn bản, xóa bản ghi, điều chỉnh hạn, mở lại đơn"),
        (SECRET_PERM, "Xem danh tính người tố cáo và bản ghi được giữ bí mật (quyền đặc biệt)"),
    ];
    for (code, name) in perms {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'citizen', ?)").bind(code).bind(name).execute(db).await?;
    }
    // roleDefaults: citizen_officer đủ 5 quyền; director: view, handle, denunciation. Các vai trò khác KHÔNG có.
    let defaults: [(&str, &[&str]); 2] = [("citizen_officer", &[VIEW, RECEIVE, HANDLE, MANAGE, SECRET_PERM]), ("director", &[VIEW, HANDLE, SECRET_PERM])];
    for (role, list) in defaults {
        for p in list {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(*p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

/// Lớp per-request khớp cổng chung của Node: hết hạn (401), khách (403), chưa đổi mật khẩu (403).
async fn gate(Extension(CitizenService { db }): Svc, req: Request, next: Next) -> Response {
    if let Some(uid) = req.extensions().get::<User>().map(|u| u.id) {
        let row = sqlx::query_as::<_, (Option<String>, Option<String>, Option<i64>)>("SELECT expires_at, account_type, must_change_password FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(&db)
            .await;
        let Ok(Some((expires, kind, must_change))) = row else { return fail(StatusCode::UNAUTHORIZED, "chưa đăng nhập") };
        let deny = |msg: &str, code: &str| (StatusCode::FORBIDDEN, Json(json!({ "error": msg, "details": { "code": code } }))).into_response();
        if expires.as_deref().and_then(|e| e.get(..10)).is_some_and(|d| Some(d) < now().get(..10)) {
            return fail(StatusCode::UNAUTHORIZED, "Tài khoản đã hết hạn");
        }
        if kind.as_deref() == Some("guest") {
            return deny("Tài khoản khách không được dùng chức năng này", "GUEST_FORBIDDEN");
        }
        if must_change.unwrap_or(0) != 0 {
            return deny("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống", "MUST_CHANGE_PASSWORD");
        }
    }
    next.run(req).await
}

pub fn routes_with(svc: CitizenService) -> Router<crate::AppState> {
    let px = rest::proxy_any;
    let gated = Router::new()
        .route("/api/citizen/meta", get(rest::meta))
        .route("/api/citizen/overview", get(rest::overview))
        .route("/api/citizen/projects", get(rest::projects))
        .route("/api/citizen/deadline-preview", get(rest::deadline_preview))
        // lịch tiếp (tĩnh trước {sid})
        .route("/api/citizen/schedules", get(schedules::list).post(schedules::create))
        .route("/api/citizen/schedules/generate", post(schedules::generate))
        .route("/api/citizen/schedules/{sid}", get(rest::nf).put(schedules::update).delete(schedules::remove))
        // sổ tiếp công dân (xuất CSV/xlsx, tệp: chuyển Node — Node tự kiểm quyền trên cùng phiên)
        .route("/api/citizen/receptions", get(receptions::list).post(receptions::create))
        .route("/api/citizen/receptions/search", post(receptions::search))
        .route("/api/citizen/receptions/export", get(px))
        .route("/api/citizen/receptions/{rid}", get(receptions::detail).put(receptions::update).delete(receptions::remove))
        .route("/api/citizen/receptions/{rid}/petition", post(receptions::to_petition))
        .route("/api/citizen/receptions/{rid}/files", post(files::upload_receptions).layer(DefaultBodyLimit::max(files::body_limit())))
        // sổ đơn thư
        .route("/api/citizen/petitions", get(petition::list).post(petition::create))
        .route("/api/citizen/petitions/export", get(px))
        .route("/api/citizen/petitions/search", post(petition::search))
        .route("/api/citizen/petitions/check-duplicates", post(petition::check_duplicates))
        .route("/api/citizen/petitions/{id}", get(petition::detail).put(petition::update).delete(petition::remove))
        .route("/api/citizen/petitions/{id}/assign", post(petition::assign))
        .route("/api/citizen/petitions/{id}/action/{act}", post(petition::action))
        .route("/api/citizen/petitions/{id}/followups", post(petition::add_followup))
        .route("/api/citizen/petitions/{id}/deliveries", post(petition::add_delivery))
        .route("/api/citizen/petitions/{id}/workflow", post(petition::workflow))
        .route("/api/citizen/petitions/{id}/files", post(files::upload_petitions).layer(DefaultBodyLimit::max(files::body_limit())))
        .route("/api/citizen/petitions/{id}/docdata/{kind}", get(tpl::docdata))
        .route("/api/citizen/petitions/{id}/docx/{kind}", get(tpl::docx))
        .route("/api/citizen/deliveries/{did}", get(rest::nf).put(petition::upd_delivery).delete(petition::del_delivery))
        .route("/api/citizen/files/{fid}", get(rest::nf).delete(px))
        // văn bản mẫu (.docx) — port native (GAP citizen-2)
        .route("/api/citizen/templates", get(tpl::templates_list).post(tpl::template_create).layer(DefaultBodyLimit::max(files::body_limit())))
        .route("/api/citizen/templates/vars", get(tpl::templates_vars))
        .route("/api/citizen/templates/default/{kind}", get(tpl::template_default))
        .route("/api/citizen/templates/{tid}/download", get(tpl::template_download))
        .route("/api/citizen/templates/{tid}", get(rest::nf).delete(tpl::template_delete))
        // cấu hình, tác vụ, báo cáo
        .route("/api/citizen/config", get(rest::get_config).put(px))
        .route("/api/citizen/jobs/deadlines", post(rest::job_deadlines))
        .route("/api/citizen/reports", get(report::report))
        .route("/api/citizen/reports/export", get(px))
        .route_layer(from_fn(gate))
        .layer(Extension(svc.clone()));
    // Route công khai (tra cứu tình trạng đơn) — NGOÀI lớp `gate`, khớp Node mount `/api/public/citizen`.
    gated.merge(public::public_routes(svc))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn nhan_tham_quyen_theo_co_quan_chu_quan() {
        let db = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        let mac_dinh = "Thuộc thẩm quyền Chủ tịch UBND phường Bình Quới (Ban tham mưu hoặc chuyển đơn)";
        assert_eq!(authority_label(&cfg(&db).await, "ubnd_phuong"), mac_dinh);
        // Cấu hình đã lưu còn nguyên nhãn mặc định (giao diện lưu cả danh sách) cũng phải đổi theo.
        let luu = json!({"authorities": [{"value": "ubnd_phuong", "label": mac_dinh}, {"value": "rieng", "label": "Nhãn tự viết"}]}).to_string();
        run(&db, "INSERT INTO settings VALUES ('citizen.config', ?)", &[P::S(luu)]).await.unwrap();
        run(&db, "INSERT INTO settings VALUES ('org.parent', 'Ủy ban nhân dân xã Thử')", &[]).await.unwrap();
        let c = cfg(&db).await;
        assert_eq!(authority_label(&c, "ubnd_phuong"), "Thuộc thẩm quyền Chủ tịch UBND xã Thử (Ban tham mưu hoặc chuyển đơn)");
        assert_eq!(authority_label(&c, "rieng"), "Nhãn tự viết");
    }

    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User {
            id, username: format!("u{id}"), perms: if admin { vec!["*".into()] } else { perms.iter().map(|p| p.to_string()).collect() },
            is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![],
        }
    }

    #[test]
    fn admin_star_has_no_citizen_access() {
        let admin = user(1, &[], true);
        let pet = json!({ "id": 5, "handler_id": 9, "created_by": 9, "confidential": 1 });
        assert!(!can_see_all(&admin) && !can_receive(&admin) && !can_handle(&admin) && !can_manage(&admin) && !can_secret(&admin));
        assert!(!can_view_petition(&admin, &pet));
        assert!(!can_view_reception(&admin, &json!({ "created_by": 9, "receiver_id": 9 })));
        // quyền cấu hình thì admin có (khớp Node: rbac.can)
        assert!(perms_of(&admin)["config"].as_bool().unwrap_or(false));
        assert!(!perms_of(&admin)["see_all"].as_bool().unwrap_or(true));
    }

    #[test]
    fn identity_and_cccd_masking() {
        let leader = user(2, &[VIEW, HANDLE, SECRET_PERM], false);
        let officer = user(3, &[VIEW, RECEIVE], false);
        let rec = json!({ "confidential": 1, "created_by": 3 });
        let person = json!({ "full_name": "Người Thử", "id_number": "079000001234", "address": "Địa chỉ giả", "phone": "0900000000" });
        // người vào sổ xem được danh tính + CCCD đầy đủ
        assert_eq!(mask_person(&officer, &rec, &person)["id_number"], "079000001234");
        // lãnh đạo có quyền tố cáo thấy tên nhưng CCCD bị che (không có quyền tiếp nhận)
        assert_eq!(mask_person(&leader, &rec, &person)["id_number"], "********1234");
        // người khác không có quyền bí mật: ẩn hoàn toàn
        let other = user(4, &[VIEW], false);
        let m = mask_person(&other, &rec, &person);
        assert_eq!(m["full_name"], SECRET);
        assert!(m["address"].is_null() && m["id_number"].is_null() && m["phone"].is_null());
        assert_eq!(petitioner_label(&other, &json!({ "confidential": 1, "category": "to_cao" }), &[person]), "Người tố cáo (được giữ bí mật)");
    }

    #[test]
    fn mask_person_never_leaks_search_columns() {
        let rec = json!({ "confidential": 1, "created_by": 3 });
        let person = json!({ "full_name": "Người Thử", "id_number": "079000001234", "name_norm": "nguoi thu", "id_norm": "079000001234" });
        for u in [user(3, &[VIEW, RECEIVE], false), user(2, &[VIEW, HANDLE, SECRET_PERM], false), user(4, &[VIEW], false)] {
            let m = mask_person(&u, &rec, &person);
            assert!(m.get("name_norm").is_none() && m.get("id_norm").is_none());
            assert!(!m.to_string().contains("nguoi thu"));
        }
        // người chỉ được xem CCCD dạng che không nhận được đủ số ở bất kỳ trường nào
        let m = mask_person(&user(2, &[VIEW, HANDLE, SECRET_PERM], false), &rec, &person);
        assert!(!m.to_string().contains("079000001234"));
    }

    #[test]
    fn restore_masked_ids_matches_by_mask_not_by_row_order() {
        let old = vec![json!({ "full_name": "A", "id_number": "079000001111" }), json!({ "full_name": "B", "id_number": "079000002222" }), json!({ "full_name": "C", "id_number": null })];
        // giữ nguyên thứ tự
        let mut same = vec![json!({ "full_name": "A", "id_number": "********1111" }), json!({ "full_name": "B", "id_number": "********2222" })];
        restore_masked_ids(&mut same, &old);
        assert_eq!((same[0]["id_number"].as_str(), same[1]["id_number"].as_str()), (Some("079000001111"), Some("079000002222")));
        // bỏ dòng A: B lên vị trí 0 vẫn nhận ĐÚNG số của B, không nhận số của A
        let mut dropped = vec![json!({ "full_name": "B", "id_number": "********2222" })];
        restore_masked_ids(&mut dropped, &old);
        assert_eq!(dropped[0]["id_number"], "079000002222");
        // dạng che không khớp dòng cũ nào ⇒ bỏ trống, không đoán
        let mut unknown = vec![json!({ "full_name": "X", "id_number": "********9999" })];
        restore_masked_ids(&mut unknown, &old);
        assert!(unknown[0]["id_number"].is_null());
        // số nhập mới (không che) giữ nguyên
        let mut fresh = vec![json!({ "full_name": "A", "id_number": "079000003333" })];
        restore_masked_ids(&mut fresh, &old);
        assert_eq!(fresh[0]["id_number"], "079000003333");
    }
    #[test]
    fn unsecret_needs_identity_access() {
        // gỡ cờ khi KHÔNG được xem danh tính → từ chối; được xem → cho, ghi nhận chiều đổi
        assert_eq!(flag_change(true, false, false), FlagChange::Denied);
        assert_eq!(flag_change(true, false, true), FlagChange::Off);
        assert_eq!(flag_change(false, true, false), FlagChange::On);
        assert_eq!(flag_change(false, true, true), FlagChange::On);
        // không đổi cờ thì ai sửa cũng được (kể cả người không thấy danh tính)
        assert_eq!(flag_change(true, true, false), FlagChange::Same);
        assert_eq!(flag_change(false, false, false), FlagChange::Same);
        // cờ sau khi lưu: có khoá thì theo khoá, không có thì giữ cờ cũ (đổi category khỏi tố cáo mà không gửi cờ ⇒ vẫn 1)
        let with = |v: Value| json!({ "confidential": v }).as_object().cloned().unwrap_or_default();
        assert!(!next_flag(&with(json!(0)), true));
        assert!(next_flag(&with(json!(1)), false));
        assert!(next_flag(&Map::new(), true) && !next_flag(&Map::new(), false));
        // người chỉ có quyền xử lý, không phải người vào sổ: không được xem danh tính đơn bí mật ⇒ gỡ cờ bị từ chối
        let handler = user(6, &[VIEW, HANDLE], false);
        let pet = json!({ "confidential": 1, "created_by": 7, "category": "kien_nghi" });
        let cur = truthy(&pet, "confidential");
        assert_eq!(flag_change(cur, next_flag(&with(json!(0)), cur), identity_visible(&handler, &pet)), FlagChange::Denied);
        let secret = user(2, &[VIEW, HANDLE, SECRET_PERM], false);
        assert_eq!(flag_change(cur, next_flag(&with(json!(0)), cur), identity_visible(&secret, &pet)), FlagChange::Off);
    }

    #[test]
    fn history_scrub_cuts_file_names_and_resend_count() {
        let f = "đính kèm 2 tệp: don-to-cao-NGUOI-A.pdf, cccd tệp: x.jpg";
        assert_eq!(scrub_history_text("file", f, true, false), "đính kèm 2 tệp");
        assert_eq!(scrub_history_text("file", "xóa tệp don-to-cao-NGUOI-A.pdf", true, false), "xóa 1 tệp đính kèm");
        // dòng mới (chỉ có số tệp) và người được xem danh tính: giữ nguyên
        assert_eq!(scrub_history_text("file", "đính kèm 2 tệp", true, true), "đính kèm 2 tệp");
        assert_eq!(scrub_history_text("file", f, false, true), f);
        // hành động khác có chữ giống vậy không bị cắt
        assert_eq!(scrub_history_text("note", f, true, true), f);
        let c = "vào sổ đơn thư (Trực tiếp), gửi lần thứ 12";
        assert_eq!(scrub_history_text("create", c, false, true), "vào sổ đơn thư (Trực tiếp)");
        assert_eq!(scrub_history_text("create", c, true, false), c);
        assert_eq!(scrub_history_text("create", "vào sổ đơn thư (Trực tiếp)", true, true), "vào sổ đơn thư (Trực tiếp)");
        let rows = history_view(vec![json!({ "id": 1, "action": "file", "text": f }), json!({ "id": 2, "action": "update", "text": null })], true, true);
        assert_eq!(rows[0]["text"], "đính kèm 2 tệp");
        assert!(rows[1]["text"].is_null());
    }

    #[test]
    fn hidden_files_and_duplicate_results() {
        let files = vec![json!({ "id": 33, "original_name": "don-to-cao.pdf" })];
        let (shown, hidden) = files_view(files.clone(), false);
        assert!(shown.is_empty() && hidden == Some(1));
        let (shown, hidden) = files_view(files, true);
        assert!(shown.len() == 1 && hidden.is_none());
        // không có tệp thì không có khoá files_hidden, dù người xem bị che danh tính
        assert_eq!(files_view(vec![], false), (vec![], None));

        // đơn bí mật, người gọi không được xem danh tính: chỉ trùng theo người ⇒ loại khỏi kết quả
        let person_only = vec!["Trùng họ tên người đứng đơn".to_string(), "Nội dung tương tự".to_string()];
        assert!(dup_entry_hidden(&person_only).is_none());
        assert!(dup_entry_hidden(&["Trùng số căn cước của người đứng đơn".to_string()]).is_none());
        // trùng cả người lẫn nội dung ⇒ giữ, nhưng chỉ còn lý do nội dung và điểm của riêng nội dung
        let both = vec!["Trùng số căn cước của người đứng đơn".to_string(), "Trùng họ tên và địa chỉ người đứng đơn".to_string(), DUP_CONTENT.to_string()];
        let (score, reasons) = dup_entry_hidden(&both).unwrap_or_default();
        assert_eq!((score, reasons.clone()), (2, vec![DUP_CONTENT.to_string()]));
        assert!(!reasons.iter().any(|r| r.starts_with("Trùng")));

        // số lần gửi hiển thị
        assert_eq!(shown_times(3, true, 0), 1);
        assert_eq!(shown_times(3, false, 1), 2);
        assert_eq!(shown_times(2, false, 5), 1);
        assert_eq!(shown_times(1, false, 3), 1);
        assert_eq!(shown_times(4, false, 0), 4);
    }

    #[test]
    fn deadline_math_and_norm() {
        let cal = Cal { holidays: ["2026-12-17".to_string()].into_iter().collect(), makeup: HashSet::new(), work_sat: false };
        // thứ Hai 2026-12-14 + 3 ngày làm việc, bỏ ngày nghỉ 17/12 → 18/12? (15, 16, 18)
        assert_eq!(cal.add_working("2026-12-14", 3), "2026-12-18");
        assert_eq!(norm("Nguyễn  Văn Đạt!"), "nguyen van dat");
        assert_eq!(norm_lookup("abcde-23456"), Some("ABCDE-23456".to_string()));
        assert_eq!(mask_id("079000001234"), "********1234");
        assert_eq!(add_cal("2026-12-31", 1), "2027-01-01");
    }
}
