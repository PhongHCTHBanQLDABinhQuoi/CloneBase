//! ipm — DỰ ÁN ĐẦU TƯ (`/api/ipm/*`). Port từ `server/modules/ipm/` (`index.js`, `service.js`, `catalogs.js`,
//! `routes-projects.js`, `routes-procure.js`, `routes-finance.js`, `routes-reports.js`).
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node: 14 bảng `ipm_*` (migration `0031_ipm.sql`). Đọc ngoài module:
//! `users`, `departments`, `settings`, `files`, `task_projects`, `gpmb_cases/gpmb_case_steps/gpmb_payments` (chỉ đếm).
//!
//! KIỂM QUYỀN 2 LỚP (dữ liệu thương mại: hợp đồng, nhà thầu, giải ngân, kế hoạch vốn):
//!  - per-request: `ipm.view` xem danh mục/hồ sơ pháp lý/tiến độ (KHÔNG kèm số tiền); `ipm.manage` (Phòng QLCTXD) ghi
//!    dự án/hồ sơ/gói thầu/hợp đồng và thấy giá trị; `ipm.finance` (Phòng KH-TC) vốn, giải ngân, bảo lãnh.
//!    Quyền GHI và quyền thấy SỐ TIỀN kiểm ĐÚNG mã quyền được cấp — quản trị `*` KHÔNG tự có (khác Node, vốn cho
//!    admin ghi). Quản trị chỉ còn ĐỌC danh mục không kèm số tiền (hợp đồng kiểm thử gốc yêu cầu).
//!  - per-object: thực thể `ipm_project`, `ipm_legal`, `ipm_contract`, `ipm_package` đăng ký vào `EntityRegistry`;
//!    tệp đính kèm hợp đồng/gói thầu chỉ người được cấp trực tiếp manage/finance xem được (admin KHÔNG vượt).
//!  - danh sách công khai (ipm.view) được lược số tiền (`strip_values`).
//!
//! Chuyển tiếp: lịch nhắc 07:40 hằng ngày, `summary`/`search`/`handover` (hook của Node) vẫn do Node chạy trên cùng
//! CSDL; `POST /reminders/run` chạy bản Rust của cùng logic.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod catalogs;
mod extra;
mod finance;
mod procure;
mod projects;
mod reports;
mod xlsx;

use async_trait::async_trait;
use axum::routing::{get, post, put};
use axum::{Extension, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::Arc;
use axum::response::IntoResponse;

use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, now_str, today_str, Out};
use crate::recruit::{bad, forbidden, not_found, parse_date, s, t, vf, Data, R};
use crate::tables_svc::{all, count, one, pi, vi, vs, P};
use catalogs::*;

/// Số tròn ghi như Node (`95`, không phải `95.0`).
fn plain_numbers(v: &mut Value) {
    match v {
        Value::Number(n) if n.is_f64() => {
            if let Some(f) = n.as_f64().filter(|f| f.fract() == 0.0 && f.abs() < 9e15) {
                *v = json!(f as i64);
            }
        }
        Value::Array(a) => a.iter_mut().for_each(plain_numbers),
        Value::Object(o) => o.values_mut().for_each(plain_numbers),
        _ => {}
    }
}

fn ok(mut v: Value) -> Out {
    plain_numbers(&mut v);
    crate::meetings::ok(v)
}

/// Như `recruit::validate`, lỗi trả thêm `details` theo từng trường giống Node.
fn validate(body: &Value, schema: &[crate::recruit::Field], partial: bool) -> R<Data> {
    crate::recruit::validate(body, schema, partial).map_err(|first| {
        let mut details = Map::new();
        for &(key, ty, required, label) in schema {
            if let Err(m) = crate::recruit::validate_message(body, (key, ty, required, label), partial) {
                details.insert(key.into(), json!(m));
            }
        }
        match details.values().next().cloned() {
            Some(error) => (axum::http::StatusCode::BAD_REQUEST, axum::Json(json!({ "error": error, "details": details }))).into_response(),
            None => first,
        }
    })
}

pub(crate) use catalogs::{lookup_name, Table};

type Svc = Extension<IpmService>;

#[derive(Clone)]
pub struct IpmService {
    pub(crate) db: SqlitePool,
}

// ── tiện ích chung ────────────────────────────────────────────────────────────────────────────
pub(crate) fn today() -> String {
    today_str()
}
pub(crate) fn fmt_ymd(d: time::Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
pub(crate) fn add_days(d: &str, n: i64) -> String {
    parse_date(d).map(|x| fmt_ymd(x + time::Duration::days(n))).unwrap_or_default()
}
/// a − b (ngày).
pub(crate) fn day_diff(a: &str, b: &str) -> i64 {
    match (parse_date(a), parse_date(b)) {
        (Some(x), Some(y)) => (x - y).whole_days(),
        _ => 0,
    }
}
/// Cộng tháng kiểu JS `setMonth` (tràn ngày sang tháng sau).
pub(crate) fn add_months(d: &str, n: i64) -> String {
    let Some(x) = parse_date(d) else { return String::new() };
    let total = x.year() as i64 * 12 + x.month() as i64 - 1 + n;
    let (y, m) = (total.div_euclid(12) as i32, (total.rem_euclid(12) + 1) as u8);
    match time::Month::try_from(m).ok().and_then(|mo| time::Date::from_calendar_date(y, mo, 1).ok()) {
        Some(first) => fmt_ymd(first + time::Duration::days(x.day() as i64 - 1)),
        None => String::new(),
    }
}
pub(crate) fn vn_date(d: &str) -> String {
    if d.len() >= 10 { format!("{}/{}/{}", &d[8..10], &d[5..7], &d[0..4]) } else { String::new() }
}
/// `toLocaleString('vi-VN')` cho số nguyên: nhóm nghìn bằng dấu chấm.
pub(crate) fn vn_num(n: i64) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(c);
    }
    if n < 0 { format!("-{out}") } else { out }
}
pub(crate) fn pct1(a: f64, b: f64) -> f64 {
    if b != 0.0 { (a / b * 1000.0).round() / 10.0 } else { 0.0 }
}
pub(crate) fn id_of(v: &str, label: &str) -> R<i64> {
    match v.parse::<i64>() {
        Ok(n) if n >= 1 => Ok(n),
        _ => Err(not_found(&format!("Không tìm thấy {label}"))),
    }
}
pub(crate) fn need(okk: bool, msg: &str) -> R<()> {
    if okk { Ok(()) } else { Err(forbidden(msg)) }
}
/// `toInt` của Node: số nguyên khác 0 từ chuỗi truy vấn.
pub(crate) fn q_int(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|v| v.trim().parse::<f64>().ok()).filter(|n| n.fract() == 0.0 && *n != 0.0).map(|n| n as i64)
}
pub(crate) fn year_q(q: &HashMap<String, String>) -> i64 {
    q_int(q, "year").filter(|y| (2000..=2100).contains(y)).unwrap_or_else(|| today()[..4].parse().unwrap_or(2026))
}
pub(crate) fn p_json(p: &P) -> Value {
    match p {
        P::I(i) => json!(i),
        P::R(r) => json!(r),
        P::S(x) => json!(x),
        P::N => Value::Null,
    }
}
pub(crate) fn json_p(v: &Value) -> P {
    match v {
        Value::Null => P::N,
        Value::Bool(b) => P::I(*b as i64),
        Value::Number(n) => n.as_i64().map(P::I).unwrap_or_else(|| P::R(n.as_f64().unwrap_or(0.0))),
        Value::String(x) => P::S(x.clone()),
        other => P::S(other.to_string()),
    }
}
pub(crate) fn data_obj(d: &Data) -> Map<String, Value> {
    d.0.iter().map(|(k, v)| (k.to_string(), p_json(v))).collect()
}
/// `{ ...mặc định, ...dữ liệu }` → cột ghi vào CSDL.
pub(crate) fn with_defaults(defaults: Vec<(&'static str, P)>, d: Data) -> Vec<(&'static str, P)> {
    let mut out = defaults;
    for (k, v) in d.0 {
        out.retain(|(c, _)| *c != k);
        out.push((k, v));
    }
    out
}
pub(crate) fn set_col(cols: &mut Vec<(&'static str, P)>, k: &'static str, v: P) {
    cols.retain(|(c, _)| *c != k);
    cols.push((k, v));
}
pub(crate) fn omit(d: &mut Data, keys: &[&str]) {
    d.0.retain(|(k, _)| !keys.contains(k));
}
pub(crate) fn objm(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}
pub(crate) fn id_list(rows: &[Value], k: &str) -> Vec<i64> {
    rows.iter().map(|r| vi(r, k)).collect()
}
pub(crate) fn in_marks(n: usize) -> String {
    vec!["?"; n].join(",")
}
pub(crate) fn ids_p(v: &[i64]) -> Vec<P> {
    v.iter().map(|x| P::I(*x)).collect()
}
pub(crate) fn sum_i(rows: &[Value], k: &str) -> i64 {
    rows.iter().map(|r| vi(r, k)).sum()
}
pub(crate) fn num_of(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str().and_then(|x| x.trim().parse::<f64>().ok())).filter(|n| n.is_finite())
}
pub(crate) fn parse_list(raw: &str) -> Vec<String> {
    serde_json::from_str::<Value>(raw).ok().and_then(|v| v.as_array().map(|a| a.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect())).unwrap_or_default()
}

/// Cấu hình tham số (đã chuẩn hóa).
#[derive(Clone)]
pub(crate) struct Opts {
    pub guarantee_days: Vec<i64>,
    pub targets: Vec<f64>,
    pub tolerance: f64,
    pub milestone_days: i64,
    pub raw: Value,
}
impl Opts {
    pub fn target_at(&self, m: i64) -> f64 {
        self.targets.get((m - 1).clamp(0, 11) as usize).copied().unwrap_or(0.0)
    }
    pub fn max_guarantee_days(&self) -> i64 {
        self.guarantee_days.iter().copied().max().unwrap_or(0)
    }
}

/// Ảnh chụp các danh mục (một lần mỗi yêu cầu).
pub(crate) struct Cat {
    items: HashMap<&'static str, Vec<Value>>,
}
impl Cat {
    pub fn get(&self, k: &str) -> &[Value] {
        self.items.get(k).map(|v| v.as_slice()).unwrap_or(&[])
    }
    pub fn name_of(&self, k: &str, code: &str) -> String {
        if code.is_empty() {
            return String::new();
        }
        self.get(k).iter().find(|x| vs(x, "code") == code).map(|x| vs(x, "name")).unwrap_or_else(|| code.to_string())
    }
    pub fn name_v(&self, k: &str, v: &Value) -> String {
        self.name_of(k, v.as_str().unwrap_or(""))
    }
}

/// Cờ chậm giải ngân.
#[derive(Clone)]
pub(crate) struct Flag {
    pub late: bool,
    pub target: f64,
    pub rate: f64,
    pub month: Option<i64>,
}
impl Flag {
    pub fn put(&self, o: &mut Map<String, Value>) {
        o.insert("late".into(), json!(self.late));
        o.insert("target".into(), json!(self.target));
        o.insert("rate".into(), json!(self.rate));
        if let Some(m) = self.month {
            o.insert("month".into(), json!(m));
        }
    }
}
/// Một dòng tổng hợp dự án × nguồn vốn.
#[derive(Clone)]
pub(crate) struct CapRow {
    pub project_id: i64,
    pub source: Option<String>,
    pub initial: i64,
    pub adjust: i64,
    pub supplement: i64,
    pub plan: i64,
    pub disbursed: i64,
    pub code: String,
    pub name: String,
    pub source_name: String,
    pub flag: Flag,
}
impl CapRow {
    pub fn json(&self) -> Value {
        let mut o = Map::new();
        o.insert("project_id".into(), json!(self.project_id));
        o.insert("funding_source".into(), json!(self.source));
        for (k, v) in [("initial", self.initial), ("adjust", self.adjust), ("supplement", self.supplement), ("plan", self.plan), ("disbursed", self.disbursed)] {
            o.insert(k.into(), json!(v));
        }
        o.insert("project_code".into(), json!(self.code));
        o.insert("project_name".into(), json!(self.name));
        o.insert("source_name".into(), json!(self.source_name));
        self.flag.put(&mut o);
        Value::Object(o)
    }
}
/// Số liệu tài chính một hợp đồng.
#[derive(Clone, Default)]
pub(crate) struct Fig {
    pub current_value: i64,
    pub amend_change: i64,
    pub amended_end: Option<String>,
    pub advance: i64,
    pub payment: i64,
    pub other: i64,
    pub recovered: i64,
    pub advance_outstanding: i64,
    pub disbursed: i64,
    pub remaining: i64,
    pub paid_pct: f64,
}

impl IpmService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    // ── quyền ──
    /// Quyền được cấp TRỰC TIẾP (không tính `*` của quản trị).
    pub(crate) fn has(u: &User, p: &str) -> bool {
        u.perms.iter().any(|x| x == p)
    }
    /// Đọc danh mục không kèm số tiền: gồm quản trị (hợp đồng kiểm thử gốc), số tiền vẫn bị lược.
    pub(crate) fn can_view(u: &User) -> bool {
        u.can(PERM_VIEW) || u.can(PERM_MANAGE) || Self::has(u, PERM_FINANCE)
    }
    /// Quyền xem thực thể per-object: phải được cấp trực tiếp (admin không vượt).
    pub(crate) fn can_view_exact(u: &User) -> bool {
        Self::has(u, PERM_VIEW) || Self::has(u, PERM_MANAGE) || Self::has(u, PERM_FINANCE)
    }
    pub(crate) fn can_manage(u: &User) -> bool {
        Self::has(u, PERM_MANAGE)
    }
    pub(crate) fn can_finance(u: &User) -> bool {
        Self::has(u, PERM_FINANCE)
    }
    pub(crate) fn can_values(u: &User) -> bool {
        Self::has(u, PERM_MANAGE) || Self::has(u, PERM_FINANCE)
    }
    pub(crate) fn can_procure(u: &User) -> bool {
        Self::can_values(u)
    }
    pub(crate) fn perms_of(u: &User) -> Value {
        json!({ "view": Self::can_view(u), "manage": Self::can_manage(u), "finance": Self::can_finance(u), "values": Self::can_values(u),
                "procure": Self::can_procure(u), "settings": Self::can_procure(u) })
    }

    // ── cấu hình ──
    pub(crate) async fn setting(&self, key: &str) -> Option<Value> {
        let r = one(&self.db, "SELECT value FROM settings WHERE key = ?", &[s(key)]).await?;
        let raw = vs(&r, "value");
        match serde_json::from_str::<Value>(&raw) {
            Ok(Value::Null) => None,
            Ok(v) => Some(v),
            Err(_) => Some(Value::String(raw)),
        }
    }
    pub(crate) async fn set_setting(&self, key: &str, v: &Value, uid: i64) -> R<()> {
        if v.is_null() {
            return crate::recruit::exec(&self.db, "DELETE FROM settings WHERE key = ?", &[s(key)]).await.map(|_| ());
        }
        crate::recruit::exec(&self.db, "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[s(key), s(v.to_string()), t(), P::I(uid)]).await.map(|_| ())
    }
    pub(crate) async fn cat_items(&self, key: &str) -> Vec<Value> {
        match self.setting(&format!("ipm.catalog.{key}")).await {
            Some(Value::Array(a)) if !a.is_empty() => a,
            _ => default_items(key),
        }
    }
    pub(crate) async fn cat_customized(&self, key: &str) -> bool {
        matches!(self.setting(&format!("ipm.catalog.{key}")).await, Some(Value::Array(_)))
    }
    pub(crate) async fn cat(&self) -> Cat {
        let mut items = HashMap::new();
        for (k, ..) in CATALOGS {
            items.insert(*k, self.cat_items(k).await);
        }
        Cat { items }
    }
    pub(crate) fn cat_json(c: &Cat) -> Value {
        Value::Object(CATALOGS.iter().map(|(k, ..)| (k.to_string(), Value::Array(c.get(k).to_vec()))).collect())
    }
    pub(crate) async fn options(&self) -> Opts {
        let mut o = options_default();
        if let (Some(Value::Object(x)), Some(m)) = (self.setting("ipm.options").await, o.as_object_mut()) {
            m.extend(x);
        }
        let def = options_default();
        if !o["disburse_targets"].as_array().is_some_and(|a| a.len() == 12) {
            o["disburse_targets"] = def["disburse_targets"].clone();
        }
        if !o["guarantee_remind_days"].is_array() {
            o["guarantee_remind_days"] = def["guarantee_remind_days"].clone();
        }
        Opts {
            guarantee_days: o["guarantee_remind_days"].as_array().map(|a| a.iter().filter_map(num_of).map(|n| n as i64).collect()).unwrap_or_default(),
            targets: o["disburse_targets"].as_array().map(|a| a.iter().map(|x| num_of(x).unwrap_or(0.0)).collect()).unwrap_or_default(),
            tolerance: num_of(&o["disburse_tolerance"]).unwrap_or(0.0),
            milestone_days: num_of(&o["milestone_remind_days"]).unwrap_or(0.0) as i64,
            raw: o,
        }
    }
    /// Cột báo cáo giám sát: (khóa, nhãn, tiền?, tài chính?, %?).
    pub(crate) async fn monitor_columns(&self) -> Vec<(&'static str, String, bool, bool, bool)> {
        let cfg = self.setting("ipm.report.monitor_columns").await;
        let keys: Vec<String> = cfg.as_ref().and_then(|c| c["keys"].as_array()).filter(|a| !a.is_empty())
            .map(|a| a.iter().map(|x| x.as_str().unwrap_or("").to_string()).collect())
            .unwrap_or_else(|| MONITOR_DEFAULT.iter().map(|x| x.to_string()).collect());
        let labels = cfg.as_ref().map(|c| c["labels"].clone()).unwrap_or(Value::Null);
        keys.iter().filter_map(|k| MONITOR_COLUMNS.iter().find(|c| c.0 == k)).map(|c| {
            let label = labels.get(c.0).and_then(|x| x.as_str()).filter(|x| !x.is_empty()).unwrap_or(c.1).to_string();
            (c.0, label, c.2, c.3, c.4)
        }).collect()
    }

    // ── tra cứu ──
    pub(crate) async fn name_of_user(&self, id: Option<i64>) -> String {
        match id.filter(|i| *i != 0) {
            Some(i) => one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(i)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default(),
            None => String::new(),
        }
    }
    pub(crate) async fn dept_name(&self, id: Option<i64>) -> String {
        match id.filter(|i| *i != 0) {
            Some(i) => one(&self.db, "SELECT name FROM departments WHERE id = ?", &[P::I(i)]).await.map(|r| vs(&r, "name")).unwrap_or_default(),
            None => String::new(),
        }
    }
    pub(crate) async fn table_exists(&self, name: &str) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?", &[s(name)]).await > 0
    }
    pub(crate) async fn get_project(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM ipm_projects WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    pub(crate) async fn get_contract(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM ipm_contracts WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    pub(crate) async fn get_package(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM ipm_packages WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }

    // ── ghi phụ: nhật ký, thông báo ──
    pub(crate) async fn audit(&self, uid: i64, action: &str, entity: &str, eid: Option<i64>, summary: &str) {
        let _ = crate::recruit::exec(&self.db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(uid), s(action), s(entity), pi(eid), s(summary.chars().take(500).collect::<String>()), t()]).await;
    }
    pub(crate) async fn notify(&self, to: &[i64], kind: &str, title: &str, body: Option<&str>, link: &str, entity: &str, eid: i64, actor: Option<i64>) -> usize {
        let mut seen = std::collections::HashSet::new();
        let mut n = 0;
        for &u in to {
            if u == 0 || Some(u) == actor || !seen.insert(u) {
                continue;
            }
            let r = crate::recruit::exec(&self.db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)",
                &[P::I(u), s(kind), s(title.chars().take(300).collect::<String>()), body.map_or(P::N, |b| s(b.chars().take(1000).collect::<String>())), s(link), s(entity), P::I(eid), pi(actor), t()]).await;
            n += r.is_ok() as usize;
        }
        n
    }
    /// Người được cấp ĐÚNG quyền qua vai trò (không gồm `*`).
    pub(crate) async fn users_with_perm(&self, perm: &str) -> Vec<i64> {
        all(&self.db, "SELECT DISTINCT ur.user_id AS id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
                       WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL", &[s(perm)]).await.iter().map(|r| vi(r, "id")).collect()
    }

    // ── số tiền theo quyền ──
    /// Đặt các trường tiền = null khi người dùng không có quyền xem giá trị.
    pub(crate) fn strip_values(v: Value, u: &User) -> Value {
        if Self::can_values(u) {
            return v;
        }
        let Value::Object(mut o) = v else { return v };
        for k in MONEY_KEYS {
            if o.contains_key(*k) {
                o.insert((*k).into(), Value::Null);
            }
        }
        o.insert("values_hidden".into(), json!(true));
        Value::Object(o)
    }

    // ── dự án ──
    pub(crate) async fn decisions_of(&self, pid: i64) -> Vec<Value> {
        all(&self.db, "SELECT * FROM ipm_decisions WHERE project_id = ? AND deleted_at IS NULL ORDER BY COALESCE(date, '9999'), id", &[P::I(pid)]).await
    }
    pub(crate) async fn decisions_map(&self, pids: &[i64]) -> HashMap<i64, Vec<Value>> {
        let mut m: HashMap<i64, Vec<Value>> = HashMap::new();
        if pids.is_empty() {
            return m;
        }
        let rows = all(&self.db, &format!("SELECT * FROM ipm_decisions WHERE deleted_at IS NULL AND project_id IN ({}) ORDER BY COALESCE(date, '9999'), id", in_marks(pids.len())), &ids_p(pids)).await;
        for r in rows {
            m.entry(vi(&r, "project_id")).or_default().push(r);
        }
        m
    }
    /// (hiện hành, chủ trương, số lần điều chỉnh).
    pub(crate) fn current_decisions(list: &[Value]) -> (Option<&Value>, Option<&Value>, i64) {
        let appr: Vec<&Value> = list.iter().filter(|d| matches!(vs(d, "kind").as_str(), "approve" | "adjust")).collect();
        let policy = list.iter().filter(|d| vs(d, "kind") == "policy").last();
        let adj = appr.iter().filter(|d| vs(d, "kind") == "adjust").count() as i64;
        (appr.last().copied(), policy, adj)
    }
    pub(crate) async fn decorate_project(&self, p: &Value, u: &User, decs: &[Value], cat: &Cat) -> Value {
        let (cur, policy, adj) = Self::current_decisions(decs);
        let mut o = objm(p);
        let sources = parse_list(&vs(p, "funding_sources"));
        o.insert("funding_sources".into(), json!(sources));
        o.insert("group_name".into(), json!(cat.name_v("groups", &p["group_code"])));
        o.insert("work_type_name".into(), json!(cat.name_v("work_types", &p["work_type"])));
        o.insert("work_level_name".into(), json!(cat.name_v("work_levels", &p["work_level"])));
        o.insert("decision_level_name".into(), json!(cat.name_v("decision_levels", &p["decision_level"])));
        let (ph, st) = (vs(p, "phase"), vs(p, "status"));
        o.insert("phase_name".into(), json!(Some(lookup_name(PHASES, &ph)).filter(|x| !x.is_empty()).unwrap_or(&ph)));
        o.insert("status_name".into(), json!(Some(lookup_name(STATUSES, &st)).filter(|x| !x.is_empty()).unwrap_or(&st)));
        o.insert("officer_name".into(), json!(self.name_of_user(p["officer_id"].as_i64()).await));
        o.insert("department_name".into(), json!(self.dept_name(p["department_id"].as_i64()).await));
        o.insert("decision_no".into(), cur.map_or(Value::Null, |d| d["number"].clone()));
        o.insert("decision_date".into(), cur.map_or(Value::Null, |d| d["date"].clone()));
        o.insert("adjust_count".into(), json!(adj));
        o.insert("policy_no".into(), policy.map_or(Value::Null, |d| d["number"].clone()));
        o.insert("policy_date".into(), policy.map_or(Value::Null, |d| d["date"].clone()));
        let total = match (cur, policy) {
            (Some(d), _) => d["total"].clone(),
            (None, Some(d)) => d["total"].clone(),
            _ => Value::Null,
        };
        o.insert("total".into(), total);
        o.insert("costs".into(), cur.map_or(Value::Null, |d| Value::Object(COST_FIELDS.iter().map(|(k, _)| (k.to_string(), d[*k].clone())).collect())));
        o.insert("sources_text".into(), json!(sources.iter().map(|c| cat.name_of("funding_sources", c)).collect::<Vec<_>>().join("; ")));
        if !Self::can_values(u) {
            o.insert("total".into(), Value::Null);
            o.insert("costs".into(), Value::Null);
            o.insert("values_hidden".into(), json!(true));
        }
        Value::Object(o)
    }

    // ── hợp đồng ──
    pub(crate) async fn contract_figures(&self, ids: &[i64]) -> HashMap<i64, Fig> {
        let mut m = HashMap::new();
        if ids.is_empty() {
            return m;
        }
        let ph = in_marks(ids.len());
        let am = all(&self.db, &format!("SELECT contract_id, SUM(COALESCE(value_change,0)) AS v, MAX(new_end_date) AS e FROM ipm_contract_amendments WHERE deleted_at IS NULL AND contract_id IN ({ph}) GROUP BY contract_id"), &ids_p(ids)).await;
        let ds = all(&self.db, &format!("SELECT contract_id, kind, SUM(amount) AS a, SUM(COALESCE(advance_recovered,0)) AS r FROM ipm_disbursements WHERE deleted_at IS NULL AND contract_id IN ({ph}) GROUP BY contract_id, kind"), &ids_p(ids)).await;
        let base = all(&self.db, &format!("SELECT id, value FROM ipm_contracts WHERE id IN ({ph})"), &ids_p(ids)).await;
        for c in base {
            let id = vi(&c, "id");
            let a = am.iter().find(|x| vi(x, "contract_id") == id);
            let rows: Vec<&Value> = ds.iter().filter(|x| vi(x, "contract_id") == id).collect();
            let by = |k: &str| rows.iter().filter(|x| vs(x, "kind") == k).map(|x| vi(x, "a")).sum::<i64>();
            let (advance, payment, other) = (by("advance"), by("payment"), by("other"));
            let recovered: i64 = rows.iter().map(|x| vi(x, "r")).sum();
            let change = a.map_or(0, |x| vi(x, "v"));
            let current = vi(&c, "value") + change;
            let disbursed = advance + payment + other;
            m.insert(id, Fig {
                current_value: current, amend_change: change, amended_end: a.and_then(|x| x["e"].as_str().map(String::from)),
                advance, payment, other, recovered, advance_outstanding: advance - recovered, disbursed, remaining: current - disbursed,
                paid_pct: pct1(disbursed as f64, current as f64),
            });
        }
        m
    }
    pub(crate) async fn decorate_contract(&self, c: &Value, u: &User, fig: Option<&Fig>, cat: &Cat) -> Value {
        let mut o = objm(c);
        let st = vs(c, "status");
        o.insert("contract_type_name".into(), json!(cat.name_v("contract_types", &c["contract_type"])));
        o.insert("status_name".into(), json!(Some(lookup_name(CONTRACT_STATUS, &st)).filter(|x| !x.is_empty()).unwrap_or(&st)));
        let (acc, we) = (vs(c, "acceptance_date"), vs(c, "warranty_end"));
        o.insert("warranty_active".into(), json!(!acc.is_empty() && !we.is_empty() && we >= today()));
        let p = match c["project_id"].as_i64() {
            Some(pid) => one(&self.db, "SELECT code, name FROM ipm_projects WHERE id = ?", &[P::I(pid)]).await,
            None => None,
        };
        o.insert("project_code".into(), p.as_ref().map_or(Value::Null, |x| x["code"].clone()));
        o.insert("project_name".into(), p.as_ref().map_or(Value::Null, |x| x["name"].clone()));
        let k = match c["contractor_id"].as_i64() {
            Some(i) => one(&self.db, "SELECT name FROM ipm_contractors WHERE id = ?", &[P::I(i)]).await,
            None => None,
        };
        o.insert("contractor_name".into(), k.map_or(Value::Null, |x| x["name"].clone()));
        let g = match c["package_id"].as_i64() {
            Some(i) => one(&self.db, "SELECT name FROM ipm_packages WHERE id = ?", &[P::I(i)]).await,
            None => None,
        };
        o.insert("package_name".into(), g.map_or(Value::Null, |x| x["name"].clone()));
        if let Some(f) = fig {
            if Self::can_values(u) {
                o.insert("current_value".into(), json!(f.current_value));
            }
            if Self::can_finance(u) {
                for (k, v) in [("advance", f.advance), ("payment", f.payment), ("other", f.other), ("recovered", f.recovered), ("advance_outstanding", f.advance_outstanding), ("disbursed", f.disbursed), ("remaining", f.remaining)] {
                    o.insert(k.into(), json!(v));
                }
                o.insert("paid_pct".into(), json!(f.paid_pct));
            }
            o.insert("amended_end".into(), json!(f.amended_end));
        }
        Self::strip_values(Value::Object(o), u)
    }

    // ── kế hoạch vốn, giải ngân ──
    pub(crate) async fn plans_of(&self, year: i64, project_id: Option<i64>, source: Option<&str>) -> Vec<Value> {
        let mut w = vec!["deleted_at IS NULL".to_string(), "year = ?".to_string()];
        let mut ps = vec![P::I(year)];
        if let Some(p) = project_id {
            w.push("project_id = ?".into());
            ps.push(P::I(p));
        }
        if let Some(sx) = source {
            w.push("funding_source = ?".into());
            ps.push(s(sx));
        }
        all(&self.db, &format!("SELECT project_id, funding_source, kind, SUM(amount) AS a FROM ipm_capital_plans WHERE {} GROUP BY project_id, funding_source, kind", w.join(" AND ")), &ps).await
    }
    pub(crate) async fn disb_of(&self, year: i64, project_id: Option<i64>, source: Option<&str>, up_to: Option<&str>, from: Option<&str>) -> Vec<Value> {
        let mut w = vec!["deleted_at IS NULL".to_string(), "plan_year = ?".to_string()];
        let mut ps = vec![P::I(year)];
        if let Some(p) = project_id {
            w.push("project_id = ?".into());
            ps.push(P::I(p));
        }
        if let Some(sx) = source {
            w.push("funding_source = ?".into());
            ps.push(s(sx));
        }
        if let Some(u) = up_to {
            w.push("pay_date <= ?".into());
            ps.push(s(u));
        }
        if let Some(f) = from {
            w.push("pay_date >= ?".into());
            ps.push(s(f));
        }
        all(&self.db, &format!("SELECT project_id, funding_source, SUM(amount) AS a FROM ipm_disbursements WHERE {} GROUP BY project_id, funding_source", w.join(" AND ")), &ps).await
    }
    /// Tháng dùng để so chỉ tiêu: năm hiện tại → tháng hiện tại; năm đã qua → 12; năm sau → 0.
    pub(crate) fn ref_month(year: i64) -> i64 {
        let t = today();
        let y: i64 = t[..4].parse().unwrap_or(0);
        if year < y { 12 } else if year > y { 0 } else { t[5..7].parse().unwrap_or(0) }
    }
    pub(crate) fn late_flag(o: &Opts, year: i64, plan: i64, disbursed: i64) -> Flag {
        let m = Self::ref_month(year);
        let rate = if plan != 0 { pct1(disbursed as f64, plan as f64) } else { 0.0 };
        if plan == 0 || m == 0 {
            return Flag { late: false, target: 0.0, rate, month: None };
        }
        let target = o.target_at(m);
        Flag { late: rate + o.tolerance < target, target, rate, month: Some(m) }
    }
    pub(crate) async fn capital_summary(&self, o: &Opts, cat: &Cat, year: i64, project_id: Option<i64>, source: Option<&str>, up_to: Option<&str>) -> Vec<CapRow> {
        let mut rows: Vec<CapRow> = Vec::new();
        let blank = |pid: i64, src: Option<String>| CapRow { project_id: pid, source: src, initial: 0, adjust: 0, supplement: 0, plan: 0, disbursed: 0, code: String::new(), name: String::new(), source_name: String::new(), flag: Flag { late: false, target: 0.0, rate: 0.0, month: None } };
        let src_of = |r: &Value| r["funding_source"].as_str().map(String::from);
        for r in self.plans_of(year, project_id, source).await {
            let (pid, src) = (vi(&r, "project_id"), src_of(&r));
            let i = match rows.iter().position(|x| x.project_id == pid && x.source == src) {
                Some(i) => i,
                None => { rows.push(blank(pid, src)); rows.len() - 1 }
            };
            let a = vi(&r, "a");
            match vs(&r, "kind").as_str() {
                "initial" => rows[i].initial += a,
                "adjust" => rows[i].adjust += a,
                "supplement" => rows[i].supplement += a,
                _ => {}
            }
            rows[i].plan += a;
        }
        for r in self.disb_of(year, project_id, source, up_to, None).await {
            let (pid, src) = (vi(&r, "project_id"), src_of(&r));
            let i = match rows.iter().position(|x| x.project_id == pid && x.source == src) {
                Some(i) => i,
                None => { rows.push(blank(pid, src)); rows.len() - 1 }
            };
            rows[i].disbursed += vi(&r, "a");
        }
        let mut names: HashMap<i64, (String, String)> = HashMap::new();
        for r in rows.iter_mut() {
            if !names.contains_key(&r.project_id) {
                let p = one(&self.db, "SELECT id, code, name FROM ipm_projects WHERE id = ?", &[P::I(r.project_id)]).await;
                names.insert(r.project_id, p.map_or((String::new(), "(đã xóa)".into()), |p| (vs(&p, "code"), vs(&p, "name"))));
            }
            let (c, n) = &names[&r.project_id];
            r.code = c.clone();
            r.name = n.clone();
            r.source_name = match &r.source {
                Some(x) if !x.is_empty() => cat.name_of("funding_sources", x),
                _ => "Chưa xác định nguồn".into(),
            };
            r.flag = Self::late_flag(o, year, r.plan, r.disbursed);
        }
        rows.sort_by(|a, b| a.code.cmp(&b.code).then(a.source_name.cmp(&b.source_name)));
        rows
    }
    /// Giải ngân theo tháng so với kế hoạch.
    pub(crate) async fn monthly(&self, o: &Opts, year: i64, project_id: Option<i64>, source: Option<&str>) -> Value {
        let plan = sum_i(&self.plans_of(year, project_id, source).await, "a");
        let mut w = vec!["deleted_at IS NULL".to_string(), "plan_year = ?".to_string()];
        let mut ps = vec![P::I(year)];
        if let Some(p) = project_id {
            w.push("project_id = ?".into());
            ps.push(P::I(p));
        }
        if let Some(sx) = source {
            w.push("funding_source = ?".into());
            ps.push(s(sx));
        }
        let rows = all(&self.db, &format!("SELECT pay_date, amount FROM ipm_disbursements WHERE {}", w.join(" AND ")), &ps).await;
        let mut months = Vec::new();
        let mut cum = 0i64;
        let mut cums = [0i64; 12];
        for m in 1..=12i64 {
            let amount: i64 = rows.iter().filter(|r| {
                let d = vs(r, "pay_date");
                let y: i64 = d.get(..4).and_then(|x| x.parse().ok()).unwrap_or(0);
                let mm: i64 = d.get(5..7).and_then(|x| x.parse().ok()).unwrap_or(0);
                (y == year && mm == m) || (m == 12 && y > year) || (m == 1 && y < year)
            }).map(|r| vi(r, "amount")).sum();
            cum += amount;
            cums[(m - 1) as usize] = cum;
            months.push(json!({ "m": m, "amount": amount, "cum": cum, "rate": pct1(cum as f64, plan as f64), "target": o.target_at(m) }));
        }
        let rm = Self::ref_month(year);
        let flag = Self::late_flag(o, year, plan, if rm > 0 { cums[(rm - 1) as usize] } else { 0 });
        json!({ "year": year, "plan": plan, "disbursed": cum, "rate": pct1(cum as f64, plan as f64), "months": months, "ref_month": rm, "late": flag.late, "target": flag.target })
    }
    pub(crate) async fn capital_prior(&self, pid: i64, year: i64) -> i64 {
        count(&self.db, "SELECT COALESCE(SUM(amount),0) FROM ipm_capital_plans WHERE deleted_at IS NULL AND project_id = ? AND year < ?", &[P::I(pid), P::I(year)]).await
    }
    pub(crate) async fn disb_cumulative(&self, pid: i64, up_to: &str) -> i64 {
        count(&self.db, "SELECT COALESCE(SUM(amount),0) FROM ipm_disbursements WHERE deleted_at IS NULL AND project_id = ? AND pay_date <= ?", &[P::I(pid), s(up_to)]).await
    }

    // ── thống kê GPMB (chỉ số tổng hợp — không thông tin người dân, không số tiền) ──
    pub(crate) async fn gpmb_total(&self, pid: i64) -> i64 {
        if !self.table_exists("gpmb_cases").await {
            return 0;
        }
        count(&self.db, "SELECT COUNT(*) FROM gpmb_cases WHERE project_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await
    }
    async fn gpmb_step_done(&self, has_steps: bool, case_id: i64, key: &str) -> bool {
        has_steps && count(&self.db, "SELECT COUNT(*) FROM gpmb_case_steps WHERE case_id = ? AND step_key = ? AND done_date IS NOT NULL", &[P::I(case_id), s(key)]).await > 0
    }
    pub(crate) async fn gpmb_stats(&self, pid: i64) -> Value {
        if !self.table_exists("gpmb_cases").await {
            return Value::Null;
        }
        let rows = all(&self.db, "SELECT id, status, recover_area, handover_area, handover_date, plan_decision_no, plan_decision_date FROM gpmb_cases WHERE project_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await;
        let has_steps = self.table_exists("gpmb_case_steps").await;
        let has_pay = self.table_exists("gpmb_payments").await;
        let (mut total, mut counted, mut listed, mut approved, mut paid, mut handed, mut blocked) = (0i64, 0i64, 0i64, 0i64, 0i64, 0i64, 0i64);
        let (mut area_total, mut area_handed) = (0f64, 0f64);
        for c in &rows {
            let id = vi(c, "id");
            let step_done = |key: &'static str| self.gpmb_step_done(has_steps, id, key);
            total += 1;
            if step_done("s02").await { counted += 1; }
            if step_done("s12").await { listed += 1; }
            if step_done("s15").await || !vs(c, "plan_decision_no").is_empty() || !vs(c, "plan_decision_date").is_empty() { approved += 1; }
            let paid_any = has_pay && count(&self.db, "SELECT COUNT(*) FROM gpmb_payments WHERE case_id = ? AND deleted_at IS NULL AND amount > 0", &[P::I(id)]).await > 0;
            if step_done("s18").await || paid_any { paid += 1; }
            let handed_c = step_done("s20").await || !vs(c, "handover_date").is_empty();
            if handed_c { handed += 1; }
            if vs(c, "status") == "blocked" { blocked += 1; }
            let ra = vf(c, "recover_area");
            area_total += ra;
            if handed_c {
                let ha = vf(c, "handover_area");
                area_handed += if ha != 0.0 { ha } else if !vs(c, "handover_date").is_empty() { ra } else { 0.0 };
            }
        }
        let r1 = |x: f64| (x * 10.0).round() / 10.0;
        json!({ "total": total, "counted": counted, "listed": listed, "approved": approved, "paid": paid, "handed": handed, "blocked": blocked,
                "area_total": r1(area_total), "area_handed": r1(area_handed) })
    }

    // ── nhắc bảo lãnh sắp hết hạn, mốc tiến độ sắp đến hạn (mỗi mốc nhắc một lần) ──
    pub(crate) async fn run_reminders(&self) -> (i64, i64) {
        let o = self.options().await;
        let tday = today();
        let mut stages = o.guarantee_days.clone();
        stages.sort();
        let max_days = stages.iter().copied().max().unwrap_or(0).max(0);
        let (mut sent_g, mut sent_m) = (0i64, 0i64);
        if max_days > 0 {
            let rows = all(&self.db, "SELECT g.*, c.number AS contract_number, c.project_id, p.code AS project_code, p.officer_id FROM ipm_guarantees g \
                JOIN ipm_contracts c ON c.id = g.contract_id AND c.deleted_at IS NULL JOIN ipm_projects p ON p.id = c.project_id AND p.deleted_at IS NULL \
                WHERE g.deleted_at IS NULL AND g.status = 'active' AND g.expiry_date IS NOT NULL AND g.expiry_date <= ?", &[s(add_days(&tday, max_days))]).await;
            let finance = self.users_with_perm(PERM_FINANCE).await;
            for g in rows {
                let exp = vs(&g, "expiry_date");
                let left = day_diff(&exp, &tday);
                let stage = if left < 0 { Some(-1) } else { stages.iter().copied().find(|d| left <= *d) };
                let Some(stage) = stage else { continue };
                if let Some(rs) = g["reminded_stage"].as_i64() {
                    if rs <= stage {
                        continue;
                    }
                }
                let n = crate::recruit::exec(&self.db, "UPDATE ipm_guarantees SET reminded_stage = ? WHERE id = ? AND (reminded_stage IS NULL OR reminded_stage > ?)", &[P::I(stage), P::I(vi(&g, "id")), P::I(stage)]).await.unwrap_or(0);
                if n == 0 {
                    continue;
                }
                let kind = lookup_name(GUARANTEE_KINDS, &vs(&g, "kind"));
                let title = if left < 0 {
                    format!("{kind} hợp đồng số {} (dự án {}) đã hết hiệu lực ngày {}", vs(&g, "contract_number"), vs(&g, "project_code"), vn_date(&exp))
                } else {
                    format!("{kind} hợp đồng số {} (dự án {}) hết hiệu lực ngày {}, còn {left} ngày", vs(&g, "contract_number"), vs(&g, "project_code"), vn_date(&exp))
                };
                // Bảo lãnh là dữ liệu chỉ-finance (`/api/ipm/guarantees`, chi tiết hợp đồng): thông báo nêu loại bảo lãnh, số hợp
                // đồng, ngày hết hiệu lực nên CHỈ gửi người được cấp đúng `ipm.finance`. Cán bộ phụ trách dự án chỉ nhận khi chính
                // họ có `ipm.finance` (khi đó đã nằm trong `finance`) — khớp `runReminders` của Node.
                self.notify(&finance, "ipm.guarantee", &title, Some("Đề nghị đôn đốc nhà thầu gia hạn hoặc thực hiện thủ tục theo hợp đồng."), &format!("/ipm/contracts/{}", vi(&g, "contract_id")), "ipm_contract", vi(&g, "contract_id"), None).await;
                sent_g += 1;
            }
        }
        if o.milestone_days > 0 {
            let ms = all(&self.db, "SELECT m.*, p.code AS project_code, p.officer_id FROM ipm_milestones m JOIN ipm_projects p ON p.id = m.project_id AND p.deleted_at IS NULL \
                WHERE m.deleted_at IS NULL AND m.actual_date IS NULL AND m.reminded_at IS NULL AND m.planned_date IS NOT NULL AND m.planned_date <= ? AND m.planned_date >= ? \
                AND p.officer_id IS NOT NULL AND p.status = 'active'", &[s(add_days(&tday, o.milestone_days)), s(&tday)]).await;
            for m in ms {
                let n = crate::recruit::exec(&self.db, "UPDATE ipm_milestones SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL", &[t(), P::I(vi(&m, "id"))]).await.unwrap_or(0);
                if n == 0 {
                    continue;
                }
                self.notify(&[vi(&m, "officer_id")], "ipm.milestone", &format!("Mốc tiến độ “{}” (dự án {}) đến hạn ngày {}", vs(&m, "name"), vs(&m, "project_code"), vn_date(&vs(&m, "planned_date"))),
                    None, &format!("/ipm/projects/{}?tab=progress", vi(&m, "project_id")), "ipm_project", vi(&m, "project_id"), None).await;
                sent_m += 1;
            }
        }
        (sent_g, sent_m)
    }

    // ── gieo quyền, vai trò ──
    pub async fn seed(&self) -> Result<(), sqlx::Error> {
        for (code, name) in [
            (PERM_VIEW, "Xem danh mục dự án đầu tư, hồ sơ pháp lý, tiến độ (không kèm số liệu tài chính)"),
            (PERM_MANAGE, "Quản lý dự án đầu tư (Phòng QLCTXD): dự án, quyết định, hồ sơ pháp lý, gói thầu, hợp đồng, nghiệm thu, tiến độ; xem giá trị dự án, hợp đồng"),
            (PERM_FINANCE, "Tài chính dự án (Phòng KH-TC): kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh; xem toàn bộ số liệu tài chính"),
        ] {
            sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'ipm', ?)").bind(code).bind(name).execute(&self.db).await?;
        }
        for (code, name, desc) in [
            ("ipm_manager", "Quản lý dự án đầu tư (Phòng QLCTXD)", "Phòng Quản lý công trình xây dựng: danh mục dự án, hồ sơ pháp lý, gói thầu, hợp đồng, nghiệm thu, bảo hành, tiến độ."),
            ("ipm_finance", "Kế hoạch – Tài chính dự án (Phòng KH-TC)", "Phòng Kế hoạch – Tài chính: kế hoạch vốn, giải ngân, tạm ứng, thanh toán, bảo lãnh; số liệu chi trả bồi thường."),
            ("gpmb_officer", "Cán bộ bồi thường, GPMB (Phòng BT&PTQĐ, các Tổ)", "Phòng Bồi thường và Phát triển quỹ đất, các Tổ nghiệp vụ Bồi thường, Tổ Pháp chế: hồ sơ hộ dân, tiến trình, phương án, chi trả, bàn giao mặt bằng."),
        ] {
            sqlx::query("INSERT INTO roles (code, name, description, is_system, created_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(code) DO NOTHING")
                .bind(code).bind(name).bind(desc).bind(now_str()).execute(&self.db).await?;
        }
        for (role, perms) in [
            ("director", vec![PERM_VIEW, PERM_FINANCE]), ("manager", vec![PERM_VIEW]), ("ipm_manager", vec![PERM_VIEW, PERM_MANAGE]),
            ("ipm_finance", vec![PERM_VIEW, PERM_FINANCE]), ("gpmb_officer", vec![PERM_VIEW]),
        ] {
            for p in perms {
                sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(&self.db).await?;
            }
        }
        Ok(())
    }
}

pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    IpmService::new(db.clone()).seed().await
}

// ── thực thể per-object ───────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Project,
    Legal,
    Contract,
    Package,
}
impl Kind {
    /// Quyền XEM thực thể (tệp đính kèm, bình luận) — phần luật thuần, chưa xét bản ghi còn tồn tại.
    /// Hợp đồng/gói thầu (bản scan chứa giá trị thương mại) đòi `can_values`: người chỉ có `ipm.view` KHÔNG xem được.
    /// PHẢI KHỚP `entities.register('ipm_*')` ở `server/modules/ipm/index.js` (Node phục vụ `/api/files`, `/api/comments`).
    fn view_perm(self, u: &User) -> bool {
        match self {
            Kind::Project | Kind::Legal => IpmService::can_view_exact(u),
            Kind::Contract | Kind::Package => IpmService::can_values(u),
        }
    }
    fn comment_perm(self, u: &User) -> bool {
        matches!(self, Kind::Project) && IpmService::can_view_exact(u)
    }
    fn attach_perm(self, u: &User) -> bool {
        match self {
            Kind::Project | Kind::Legal => IpmService::can_manage(u),
            Kind::Contract | Kind::Package => IpmService::can_procure(u),
        }
    }
}
struct Entity {
    svc: IpmService,
    kind: Kind,
}
impl Entity {
    async fn exists(&self, id: i64) -> bool {
        let sql = match self.kind {
            Kind::Project => "SELECT COUNT(*) FROM ipm_projects WHERE id = ? AND deleted_at IS NULL",
            Kind::Legal => "SELECT COUNT(*) FROM ipm_legal_items WHERE id = ? AND deleted_at IS NULL",
            Kind::Contract => "SELECT COUNT(*) FROM ipm_contracts WHERE id = ? AND deleted_at IS NULL",
            Kind::Package => "SELECT COUNT(*) FROM ipm_packages WHERE id = ? AND deleted_at IS NULL",
        };
        count(&self.svc.db, sql, &[P::I(id)]).await > 0
    }
}
#[async_trait]
impl EntityAccess for Entity {
    /// Tầng 2 (per-object): quyền được cấp trực tiếp, KHÔNG nhận `*` của admin; hợp đồng/gói thầu (số tiền thương mại)
    /// chỉ cho người được cấp manage/finance.
    async fn can_view(&self, u: &User, id: i64) -> bool {
        self.kind.view_perm(u) && self.exists(id).await
    }
    async fn can_comment(&self, u: &User, id: i64) -> bool {
        self.kind.comment_perm(u) && self.exists(id).await
    }
    async fn can_attach(&self, u: &User, id: i64) -> bool {
        self.kind.attach_perm(u) && self.exists(id).await
    }
}
pub fn entities(svc: IpmService) -> Vec<(&'static str, Arc<dyn EntityAccess>)> {
    [("ipm_project", Kind::Project), ("ipm_legal", Kind::Legal), ("ipm_contract", Kind::Contract), ("ipm_package", Kind::Package)]
        .into_iter()
        .map(|(n, kind)| (n, Arc::new(Entity { svc: svc.clone(), kind }) as Arc<dyn EntityAccess>))
        .collect()
}

// ── tuyến gốc ─────────────────────────────────────────────────────────────────────────────────
async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem module Dự án đầu tư")?;
    let cat = svc.cat().await;
    let o = svc.options().await;
    let cost_fields: Vec<Value> = COST_FIELDS.iter().map(|(k, l)| json!({ "key": k, "label": l })).collect();
    ok(json!({
        "perms": IpmService::perms_of(&u), "catalogs": IpmService::cat_json(&cat), "options": o.raw,
        "phases": crate::recruit::map_of(PHASES), "statuses": crate::recruit::map_of(STATUSES), "decision_kinds": crate::recruit::map_of(DECISION_KINDS),
        "legal_status": crate::recruit::map_of(LEGAL_STATUS), "package_status": crate::recruit::map_of(PACKAGE_STATUS), "contract_status": crate::recruit::map_of(CONTRACT_STATUS),
        "guarantee_kinds": crate::recruit::map_of(GUARANTEE_KINDS), "guarantee_status": crate::recruit::map_of(GUARANTEE_STATUS), "disb_kinds": crate::recruit::map_of(DISB_KINDS),
        "plan_kinds": crate::recruit::map_of(PLAN_KINDS), "milestone_kinds": crate::recruit::map_of(MILESTONE_KINDS), "ratings": crate::recruit::map_of(RATINGS),
        "cost_fields": cost_fields, "has_tasks": svc.table_exists("task_projects").await, "has_gpmb": svc.table_exists("gpmb_cases").await, "today": today(),
    }))
}
async fn reminders_run(Extension(svc): Svc, AuthUser(u): AuthUser, h: axum::http::HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_finance(&u) || IpmService::can_manage(&u), "Bạn không có quyền thực hiện thao tác này")?;
    let (g, m) = svc.run_reminders().await;
    svc.audit(u.id, "ipm.reminders", "ipm", None, &format!("Chạy nhắc hạn: {g} bảo lãnh, {m} mốc tiến độ")).await;
    ok(json!({ "guarantees": g, "milestones": m }))
}

pub fn routes_with(svc: IpmService) -> Router<crate::AppState> {
    use finance as f;
    use procure as c;
    use projects as p;
    use reports as r;
    Router::new()
        .route("/api/ipm/meta", get(meta))
        .route("/api/ipm/reminders/run", post(reminders_run))
        // dự án
        .route("/api/ipm/projects", get(p::list).post(p::create))
        .route("/api/ipm/projects/{id}", get(p::detail).put(p::project_update).delete(p::remove))
        .route("/api/ipm/projects/{id}/decisions", post(p::decision_create))
        .route("/api/ipm/decisions/{did}", put(p::decision_update).delete(p::decision_delete))
        .route("/api/ipm/projects/{id}/legal", get(p::legal_list).post(p::legal_create))
        .route("/api/ipm/projects/{id}/legal/template", post(p::legal_template))
        .route("/api/ipm/legal/{lid}", put(p::legal_update).delete(p::legal_delete))
        .route("/api/ipm/projects/{id}/progress", get(p::progress_get).post(p::progress_post))
        .route("/api/ipm/projects/{id}/milestones", post(p::milestone_create))
        .route("/api/ipm/milestones/{mid}", put(p::milestone_update).delete(p::milestone_delete))
        // gói thầu, nhà thầu, hợp đồng
        .route("/api/ipm/packages", get(c::package_list).post(c::package_create))
        .route("/api/ipm/packages/{gid}", get(c::package_get).put(c::package_update).delete(c::package_delete))
        .route("/api/ipm/packages/{gid}/result", put(c::package_result))
        .route("/api/ipm/contractors", get(c::contractor_list).post(c::contractor_create))
        .route("/api/ipm/contractors/{kid}", get(c::contractor_get).put(c::contractor_update).delete(c::contractor_delete))
        .route("/api/ipm/contractors/{kid}/reviews", post(c::review_create))
        .route("/api/ipm/reviews/{vid}", get(c::review_gone).put(extra::review_update).delete(c::review_delete))
        .route("/api/ipm/contracts", get(c::contract_list).post(c::contract_create))
        .route("/api/ipm/contracts/{cid}", get(c::contract_get).put(c::contract_update).delete(c::contract_delete))
        .route("/api/ipm/contracts/{cid}/amendments", post(c::amendment_create))
        .route("/api/ipm/amendments/{aid}", put(c::amendment_update).delete(c::amendment_delete))
        .route("/api/ipm/contracts/{cid}/guarantees", post(c::guarantee_create))
        .route("/api/ipm/guarantees", get(c::guarantee_list))
        .route("/api/ipm/guarantees/{bid}", put(c::guarantee_update).delete(c::guarantee_delete))
        // kế hoạch vốn, giải ngân
        .route("/api/ipm/capital/plans", get(f::plan_list).post(f::plan_create))
        .route("/api/ipm/capital/plans/{kid}", put(f::plan_update).delete(f::plan_delete))
        .route("/api/ipm/capital/summary", get(f::summary))
        .route("/api/ipm/disbursements", get(f::disb_list).post(f::disb_create))
        .route("/api/ipm/disbursements/{did}", put(f::disb_update).delete(f::disb_delete))
        // báo cáo, cấu hình
        .route("/api/ipm/reports/catalog", get(r::report_catalog))
        .route("/api/ipm/reports/disbursement", get(r::report_disbursement))
        .route("/api/ipm/reports/monitoring", get(r::report_monitoring))
        .route("/api/ipm/reports/notes", put(r::report_notes))
        // Chỉ có ở cổng Rust (xem `extra.rs`).
        .route("/api/ipm/reports/monitoring/docx", get(extra::monitoring_docx))
        .route("/api/ipm/projects/{id}/history", get(extra::project_history))
        .route("/api/ipm/contracts/{cid}/history", get(extra::contract_history))
        .route("/api/ipm/payment-requests", get(extra::payment_requests))
        .route("/api/ipm/settings/payment-approval", get(extra::approval_get).put(extra::approval_put))
        .route("/api/ipm/import/{kind}", get(extra::import_template).post(extra::import).layer(axum::extract::DefaultBodyLimit::max(5 * 1024 * 1024)))
        .route("/api/ipm/settings", get(r::settings_get))
        .route("/api/ipm/settings/catalogs/{key}", put(r::catalog_put).delete(r::catalog_delete))
        .route("/api/ipm/settings/options", put(r::options_put))
        .route("/api/ipm/settings/monitor-columns", put(r::monitor_put))
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(perms: &[&str]) -> User {
        User { id: 9, username: "u9".into(), perms: perms.iter().map(|p| p.to_string()).collect(), is_admin: perms.contains(&"*"), department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }
    const ALL: [Kind; 4] = [Kind::Project, Kind::Legal, Kind::Contract, Kind::Package];

    /// Người chỉ có `ipm.view`: xem được tệp dự án/hồ sơ pháp lý, KHÔNG xem được tệp hợp đồng/gói thầu (bản scan lộ giá trị).
    #[test]
    fn view_only_user_cannot_see_contract_or_package_files() {
        let u = user(&[PERM_VIEW]);
        assert!(Kind::Project.view_perm(&u));
        assert!(Kind::Legal.view_perm(&u));
        assert!(!Kind::Contract.view_perm(&u));
        assert!(!Kind::Package.view_perm(&u));
        for k in ALL {
            assert!(!k.attach_perm(&u), "{k:?}: ipm.view không được đính kèm");
        }
    }

    /// `ipm.manage` hoặc `ipm.finance` cấp trực tiếp mới xem/đính kèm tệp hợp đồng, gói thầu.
    #[test]
    fn values_permission_opens_contract_and_package_files() {
        for p in [PERM_MANAGE, PERM_FINANCE] {
            let u = user(&[p]);
            for k in ALL {
                assert!(k.view_perm(&u), "{k:?} xem với {p}");
            }
            assert!(Kind::Contract.attach_perm(&u) && Kind::Package.attach_perm(&u), "đính kèm hợp đồng/gói thầu với {p}");
        }
        // Tệp dự án, hồ sơ pháp lý: chỉ `ipm.manage` đính kèm (finance thì không).
        assert!(Kind::Project.attach_perm(&user(&[PERM_MANAGE])) && Kind::Legal.attach_perm(&user(&[PERM_MANAGE])));
        assert!(!Kind::Project.attach_perm(&user(&[PERM_FINANCE])) && !Kind::Legal.attach_perm(&user(&[PERM_FINANCE])));
    }

    /// Quản trị `*` và người không có quyền ipm nào: KHÔNG vượt luật per-object của bất kỳ thực thể ipm nào.
    #[test]
    fn admin_star_and_outsider_are_denied_everywhere() {
        for u in [user(&["*"]), user(&[]), user(&["tasks.view_all"])] {
            for k in ALL {
                assert!(!k.view_perm(&u) && !k.comment_perm(&u) && !k.attach_perm(&u), "{k:?} với {:?}", u.perms);
            }
        }
    }

    /// Bình luận chỉ có ở thực thể dự án.
    #[test]
    fn only_project_accepts_comments() {
        let u = user(&[PERM_VIEW, PERM_MANAGE, PERM_FINANCE]);
        assert!(Kind::Project.comment_perm(&u));
        assert!(!Kind::Legal.comment_perm(&u) && !Kind::Contract.comment_perm(&u) && !Kind::Package.comment_perm(&u));
    }
}
