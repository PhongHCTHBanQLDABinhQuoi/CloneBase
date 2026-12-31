//! Tiện ích dùng chung của module timeoff: bind động SQL, định dạng, lịch làm việc, cấu hình.
use crate::goals::row_json;
use crate::meetings::{add_days, bad, db_err, ApiErr};
use serde_json::{json, Map, Value};
use sqlx::{Executor, Sqlite, SqlitePool};
use std::collections::{HashMap, HashSet};
use time::{Date, Month, Weekday};

pub type R<T> = Result<T, ApiErr>;

/// Giá trị bind động.
#[derive(Clone, Debug)]
pub enum B {
    I(i64),
    F(f64),
    S(String),
    N,
}
impl From<i64> for B {
    fn from(v: i64) -> Self { B::I(v) }
}
impl From<i32> for B {
    fn from(v: i32) -> Self { B::I(v as i64) }
}
impl From<f64> for B {
    fn from(v: f64) -> Self { B::F(v) }
}
impl From<&str> for B {
    fn from(v: &str) -> Self { B::S(v.to_string()) }
}
impl From<String> for B {
    fn from(v: String) -> Self { B::S(v) }
}
impl From<&String> for B {
    fn from(v: &String) -> Self { B::S(v.clone()) }
}
impl From<Option<i64>> for B {
    fn from(v: Option<i64>) -> Self { v.map_or(B::N, B::I) }
}
impl From<Option<f64>> for B {
    fn from(v: Option<f64>) -> Self { v.map_or(B::N, B::F) }
}
impl From<Option<String>> for B {
    fn from(v: Option<String>) -> Self { v.map_or(B::N, B::S) }
}
impl From<Option<&str>> for B {
    fn from(v: Option<&str>) -> Self { v.map_or(B::N, |s| B::S(s.to_string())) }
}
#[macro_export]
macro_rules! tb {
    ($($x:expr),* $(,)?) => { vec![$($crate::timeoff::util::B::from($x)),*] };
}

macro_rules! bind_all {
    ($q:expr, $binds:expr) => {{
        let mut q = $q;
        for x in $binds {
            q = match x {
                B::I(i) => q.bind(*i),
                B::F(f) => q.bind(*f),
                B::S(s) => q.bind(s.clone()),
                B::N => q.bind(Option::<i64>::None),
            };
        }
        q
    }};
}

pub async fn rows<'e, E: Executor<'e, Database = Sqlite>>(ex: E, sql: &str, binds: &[B]) -> R<Vec<Value>> {
    let q = bind_all!(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), binds);
    let rs = q.fetch_all(ex).await.map_err(db_err)?;
    Ok(rs.iter().map(row_json).collect())
}
pub async fn one<'e, E: Executor<'e, Database = Sqlite>>(ex: E, sql: &str, binds: &[B]) -> R<Option<Value>> {
    let q = bind_all!(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), binds);
    let r = q.fetch_optional(ex).await.map_err(db_err)?;
    Ok(r.as_ref().map(row_json))
}
/// INSERT/UPDATE/DELETE; trả về last_insert_rowid.
pub async fn exec<'e, E: Executor<'e, Database = Sqlite>>(ex: E, sql: &str, binds: &[B]) -> R<i64> {
    let q = bind_all!(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), binds);
    let r = q.execute(ex).await.map_err(db_err)?;
    Ok(r.last_insert_rowid())
}
pub async fn scalar_f<'e, E: Executor<'e, Database = Sqlite>>(ex: E, sql: &str, binds: &[B]) -> R<f64> {
    Ok(one(ex, sql, binds).await?.and_then(|v| v.as_object().and_then(|o| o.values().next().and_then(Value::as_f64))).unwrap_or(0.0))
}
pub async fn scalar_i<'e, E: Executor<'e, Database = Sqlite>>(ex: E, sql: &str, binds: &[B]) -> R<i64> {
    Ok(one(ex, sql, binds).await?.and_then(|v| v.as_object().and_then(|o| o.values().next().and_then(Value::as_i64))).unwrap_or(0))
}
pub async fn exists<'e, E: Executor<'e, Database = Sqlite>>(ex: E, sql: &str, binds: &[B]) -> R<bool> {
    Ok(one(ex, sql, binds).await?.is_some())
}
pub fn qmarks(n: usize) -> String {
    vec!["?"; n].join(",")
}

// ── JSON accessor ─────────────────────────────────────────────────────────────────────────────
pub fn s_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}
pub fn i_of(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64)).or_else(|| x.as_str().and_then(|s| s.trim().parse().ok())))
}
pub fn f_of(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.trim().replace(',', ".").parse().ok()))).unwrap_or(0.0)
}
pub fn f_opt(v: &Value, k: &str) -> Option<f64> {
    v.get(k).filter(|x| !x.is_null()).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.trim().replace(',', ".").parse().ok())))
}
pub fn truthy(v: &Value, k: &str) -> bool {
    match v.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        Some(Value::String(s)) => matches!(s.as_str(), "1" | "true"),
        _ => false,
    }
}
pub fn opt_s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

// ── Số liệu, định dạng ────────────────────────────────────────────────────────────────────────
pub fn rd(n: f64) -> f64 {
    (n * 1e6).round() / 1e6
}
pub fn round2(n: f64) -> f64 {
    (n * 100.0).round() / 100.0
}
/// `1,5` — làm tròn 3 chữ số, dấu phẩy thập phân kiểu Việt.
pub fn fmt_n(n: f64) -> String {
    let r = (n * 1000.0).round() / 1000.0;
    let s = if r.fract() == 0.0 { format!("{}", r as i64) } else { format!("{r}") };
    s.replace('.', ",")
}
pub fn fmt_d(s: &str) -> String {
    if s.len() < 10 { String::new() } else { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4]) }
}
pub fn fmt_h(h: f64) -> String {
    let m = (h * 60.0).round() as i64;
    if m % 60 != 0 { format!("{} giờ {} phút", m / 60, m % 60) } else { format!("{} giờ", m / 60) }
}
pub fn hm_to_min(s: &str) -> Option<i64> {
    let (h, m) = s.trim().split_once(':')?;
    let (h, m): (i64, i64) = (h.parse().ok()?, m.parse().ok()?);
    if h < 0 || m < 0 || m > 59 || h > 24 { None } else { Some(h * 60 + m) }
}
pub fn is_hm(s: &str) -> bool {
    s.len() == 5 && matches!(hm_to_min(s), Some(m) if m < 24 * 60) && s.as_bytes()[2] == b':'
}
pub fn min_to_hm(m: i64) -> String {
    format!("{:02}:{:02}", m / 60, m % 60)
}
pub fn overlap(a1: i64, a2: i64, b1: i64, b2: i64) -> i64 {
    (a2.min(b2) - a1.max(b1)).max(0)
}

pub fn parse_d(s: &str) -> Option<Date> {
    let s = s.get(..10)?;
    if s.as_bytes().get(4) != Some(&b'-') || s.as_bytes().get(7) != Some(&b'-') {
        return None;
    }
    Date::from_calendar_date(s.get(0..4)?.parse().ok()?, Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?, s.get(8..10)?.parse().ok()?).ok()
}
pub fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
pub fn valid_date(s: &str) -> bool {
    s.len() == 10 && parse_d(s).is_some()
}
pub fn next_day(s: &str) -> String {
    add_days(s, 1)
}
pub fn days_between(a: &str, b: &str) -> i64 {
    match (parse_d(a), parse_d(b)) {
        (Some(x), Some(y)) => (y - x).whole_days(),
        _ => 0,
    }
}
/// Cộng `n` tháng (ngày cắt về cuối tháng nếu cần).
pub fn add_months(s: &str, n: i64) -> String {
    let Some(d) = parse_d(s) else { return s.to_string() };
    let total = d.year() as i64 * 12 + (d.month() as i64 - 1) + n;
    let (y, m) = ((total.div_euclid(12)) as i32, (total.rem_euclid(12) + 1) as u8);
    let month = Month::try_from(m).unwrap();
    let last = time::util::days_in_year_month(y, month);
    ymd(Date::from_calendar_date(y, month, d.day().min(last)).unwrap())
}
pub fn last_day_of_month(year: i32, month: u8) -> String {
    let m = Month::try_from(month).unwrap_or(Month::December);
    ymd(Date::from_calendar_date(year, m, time::util::days_in_year_month(year, m)).unwrap())
}

// ── Lịch làm việc (khớp createCalendar của Node) ──────────────────────────────────────────────
#[derive(Default, Clone)]
pub struct Cal {
    pub full: HashSet<String>,
    pub half: HashMap<String, String>,
    pub makeup: HashSet<String>,
    pub names: HashMap<String, String>,
    pub work_sat: bool,
}
impl Cal {
    pub async fn load(db: &SqlitePool) -> Cal {
        let mut c = Cal::default();
        let rs = match rows(db, "SELECT date, name, part, kind FROM holidays", &[]).await {
            Ok(r) => r,
            // Bảng cũ chưa có part/kind (hoặc chưa có bảng holidays)
            Err(_) => rows(db, "SELECT date, name FROM holidays", &[]).await.unwrap_or_default(),
        };
        for r in rs {
            let d = s_of(&r, "date");
            c.names.insert(d.clone(), s_of(&r, "name"));
            let (part, kind) = (s_of(&r, "part"), s_of(&r, "kind"));
            if kind == "makeup" {
                c.makeup.insert(d);
            } else if part == "morning" || part == "afternoon" {
                c.half.insert(d, part);
            } else {
                c.full.insert(d);
            }
        }
        if let Ok(Some(v)) = one(db, "SELECT value FROM settings WHERE key = 'work.saturday'", &[]).await {
            c.work_sat = matches!(s_of(&v, "value").as_str(), "true" | "1");
        }
        c
    }
    pub fn is_working(&self, d: &str) -> bool {
        let key = &d[..d.len().min(10)];
        if self.makeup.contains(key) {
            return true;
        }
        match parse_d(key).map(|x| x.weekday()) {
            Some(Weekday::Sunday) => false,
            Some(Weekday::Saturday) if !self.work_sat => false,
            Some(_) => !self.full.contains(key),
            None => false,
        }
    }
    pub fn off_part(&self, d: &str) -> Option<String> {
        if !self.is_working(d) {
            return Some("full".into());
        }
        self.half.get(&d[..10]).cloned()
    }
    pub fn fraction(&self, d: &str) -> f64 {
        match self.off_part(d).as_deref() {
            Some("full") => 0.0,
            Some(_) => 0.5,
            None => 1.0,
        }
    }
    pub fn working_days_between(&self, from: &str, to: &str) -> i64 {
        let (mut d, mut n) = (from.to_string(), 0);
        while d.as_str() <= to {
            if self.is_working(&d) {
                n += 1;
            }
            d = next_day(&d);
        }
        n
    }
    pub fn add_working_days(&self, from: &str, n: i64) -> String {
        let (mut d, mut added) = (from.to_string(), 0);
        while added < n {
            d = next_day(&d);
            if self.is_working(&d) {
                added += 1;
            }
        }
        d
    }
}

// ── Cấu hình `timeoff.*` ──────────────────────────────────────────────────────────────────────
pub const DEFAULT_ORDER: [&str; 3] = ["carried", "annual", "comp"];
pub fn setting_defaults() -> Map<String, Value> {
    let mut m = Map::new();
    for (k, v) in [
        ("annual_base", json!(12)), ("seniority_step_years", json!(5)), ("urgent_late_days", json!(3)), ("carry_expiry", json!("")),
        ("hours_per_day", json!(8)), ("hour_rounding", json!(30)), ("work_start", json!("07:30")), ("work_end", json!("17:00")),
        ("break_start", json!("11:30")), ("break_end", json!("13:00")), ("accrual_mode", json!("annual")), ("carry_max", Value::Null),
        ("deduct_order", json!(DEFAULT_ORDER)), ("comp_expiry_months", json!(6)),
        // Cách tính phép thâm niên: "step" = cứ đủ N năm thêm 01 ngày (Điều 114 Bộ luật Lao động,
        // mặc định của ta); "table" = bảng bậc do cơ quan tự đặt; "off" = không cộng thâm niên.
        ("seniority_mode", json!("step")), ("seniority_table", json!([])), ("seniority_max", Value::Null),
    ] {
        m.insert(k.to_string(), v);
    }
    m
}
#[derive(Clone)]
pub struct Cfg(pub Map<String, Value>);
impl Cfg {
    pub async fn load(db: &SqlitePool) -> Cfg {
        let mut m = setting_defaults();
        if let Ok(rs) = rows(db, "SELECT key, value FROM settings WHERE key LIKE 'timeoff.%'", &[]).await {
            for r in rs {
                let k = s_of(&r, "key").trim_start_matches("timeoff.").to_string();
                let raw = s_of(&r, "value");
                let v = serde_json::from_str::<Value>(&raw).unwrap_or(Value::String(raw));
                if m.contains_key(&k) {
                    m.insert(k, v);
                }
            }
        }
        Cfg(m)
    }
    pub fn get(&self, k: &str) -> Value {
        self.0.get(k).cloned().unwrap_or(Value::Null)
    }
    pub fn f(&self, k: &str) -> f64 {
        let v = self.get(k);
        v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0)
    }
    pub fn s(&self, k: &str) -> String {
        self.get(k).as_str().unwrap_or("").to_string()
    }
    pub fn hpd(&self) -> f64 {
        let v = self.f("hours_per_day");
        if v > 0.0 { v } else { 8.0 }
    }
    pub fn monthly(&self) -> bool {
        self.s("accrual_mode") == "monthly"
    }
    /// Số ngày phép cộng thêm do thâm niên, theo đúng cách tính cơ quan đang chọn.
    /// `service_years` = số năm đã làm tính đến năm đang xét.
    pub fn seniority_days(&self, service_years: f64) -> f64 {
        if service_years < 0.0 {
            return 0.0;
        }
        let d = match self.s("seniority_mode").as_str() {
            "off" => 0.0,
            "table" => {
                // Bảng bậc: lấy bậc CAO NHẤT mà số năm làm việc đã đạt tới.
                let mut best = 0.0;
                for x in self.get("seniority_table").as_array().cloned().unwrap_or_default() {
                    let n = |v: &Value| v.as_f64().or_else(|| v.as_str().and_then(|t| t.parse().ok())).unwrap_or(0.0);
                    let (y, days) = (n(&x["years"]), n(&x["days"]));
                    if service_years >= y && days > best {
                        best = days;
                    }
                }
                best
            }
            // Mặc định "step": cứ đủ `seniority_step_years` năm thì thêm 01 ngày.
            _ => {
                let step = self.f("seniority_step_years");
                if step > 0.0 { (service_years / step).floor() } else { 0.0 }
            }
        };
        match self.get("seniority_max").as_f64() {
            Some(m) if m >= 0.0 => d.min(m),
            _ => d,
        }
    }
    pub fn deduct_order(&self) -> Vec<String> {
        let list: Vec<String> = self.get("deduct_order").as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        let mut out: Vec<String> = vec![];
        for k in list.iter().chain(std::iter::empty()) {
            if FUNDS.iter().any(|(c, _)| c == k) && !out.contains(k) {
                out.push(k.clone());
            }
        }
        if out.is_empty() { vec!["carried".into(), "annual".into()] } else { out }
    }
}

pub async fn set_setting(db: &SqlitePool, key: &str, v: &Value, uid: i64) -> R<()> {
    exec(
        db,
        "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
        &crate::tb![format!("timeoff.{key}"), v.to_string(), crate::meetings::now_str(), uid],
    )
    .await?;
    Ok(())
}

// ── Hằng nhãn ─────────────────────────────────────────────────────────────────────────────────
pub const PARTS: [(&str, &str); 3] = [("full", "Cả ngày"), ("am", "Buổi sáng"), ("pm", "Buổi chiều")];
pub const STATUS: [(&str, &str); 4] = [("pending", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Không duyệt"), ("cancelled", "Đã hủy")];
pub const FUNDS: [(&str, &str); 3] = [("carried", "Phép tồn năm trước"), ("annual", "Phép năm"), ("comp", "Nghỉ bù")];
pub const FUND_MODES: [(&str, &str); 3] = [("none", "Không trừ quỹ phép"), ("pool", "Trừ quỹ phép theo thứ tự cấu hình"), ("comp", "Chỉ trừ quỹ nghỉ bù")];
pub const RULES: [(&str, &str); 6] = [
    ("duration", "Theo thời lượng: đến nửa buổi do Phụ trách phòng; 01 ngày do Lãnh đạo Ban phụ trách; trên 01 ngày do Giám đốc"),
    ("dept_head", "Phụ trách phòng"),
    ("leader", "Lãnh đạo Ban phụ trách phòng"),
    ("director", "Giám đốc"),
    ("user", "Người duyệt chỉ định"),
    ("steps", "Duyệt nhiều bước theo cấu hình của loại nghỉ"),
];
/// Cấp duyệt dùng được cho một bước trong luồng nhiều bước (dòng 544).
pub const STEP_LEVELS: [&str; 4] = ["head", "leader", "director", "user"];
pub const KINDS: [(&str, &str); 2] = [("leave", "Nghỉ"), ("business", "Công tác / đi họp ngoài cơ quan")];
pub const LEDGER_KINDS: [(&str, &str); 11] = [
    ("grant", "Cấp phép năm"), ("accrual", "Cộng dồn phép hằng tháng"), ("deduct", "Trừ phép (đơn được duyệt)"), ("refund", "Hoàn phép (hủy đơn đã duyệt)"),
    ("adjust", "Điều chỉnh quỹ phép"), ("carry", "Kết chuyển phép tồn sang năm sau"), ("expire", "Phép tồn năm trước hết hạn"),
    ("comp_grant", "Cộng nghỉ bù từ làm thêm giờ"), ("comp_adjust", "Điều chỉnh nghỉ bù"), ("comp_revoke", "Thu hồi nghỉ bù"), ("comp_expire", "Nghỉ bù hết hạn"),
];
pub fn lbl(list: &[(&str, &str)], k: &str) -> String {
    list.iter().find(|(c, _)| *c == k).map(|(_, n)| n.to_string()).unwrap_or_else(|| k.to_string())
}
pub fn kv(list: &[(&str, &str)]) -> Value {
    Value::Object(list.iter().map(|(c, n)| (c.to_string(), json!(n))).collect())
}
pub fn bad_s(m: impl Into<String>) -> ApiErr {
    bad(m)
}

// ── INSERT/UPDATE theo danh sách cột (tên cột là hằng trong mã, không từ người dùng) ───────────
pub async fn insert<'e, E: Executor<'e, Database = Sqlite>>(ex: E, table: &str, cols: Vec<(&str, B)>) -> R<i64> {
    let names: Vec<&str> = cols.iter().map(|c| c.0).collect();
    let binds: Vec<B> = cols.iter().map(|c| c.1.clone()).collect();
    exec(ex, &format!("INSERT INTO {table} ({}) VALUES ({})", names.join(", "), qmarks(names.len())), &binds).await
}
pub async fn update_by_id<'e, E: Executor<'e, Database = Sqlite>>(ex: E, table: &str, id: i64, cols: Vec<(&str, B)>) -> R<()> {
    let sets: Vec<String> = cols.iter().map(|c| format!("{} = ?", c.0)).collect();
    let mut binds: Vec<B> = cols.iter().map(|c| c.1.clone()).collect();
    binds.push(B::I(id));
    exec(ex, &format!("UPDATE {table} SET {} WHERE id = ?", sets.join(", ")), &binds).await?;
    Ok(())
}
pub fn set(v: &mut Value, k: &str, x: Value) {
    if let Value::Object(m) = v {
        m.insert(k.to_string(), x);
    }
}
/// Ghi thông báo (bỏ qua người thực hiện, trùng lặp, id rỗng).
pub async fn notify(db: &SqlitePool, to: &[i64], kind: &str, title: &str, body: &str, req_id: i64, actor: Option<i64>) {
    let mut seen = HashSet::new();
    for &uid in to {
        if uid == 0 || Some(uid) == actor || !seen.insert(uid) {
            continue;
        }
        let b = crate::tb![uid, kind, title.chars().take(300).collect::<String>(), body.chars().take(1000).collect::<String>(), format!("/timeoff/{req_id}"), req_id, actor, crate::meetings::now_str()];
        let r = exec(db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, 'timeoff_request', ?, ?, 0, ?, 0)", &b).await;
        if r.is_err() {
            let _ = exec(db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, 'timeoff_request', ?, ?, 0, ?)", &b).await;
        }
    }
}
pub async fn audit(db: &SqlitePool, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str) {
    let _ = exec(db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)", &crate::tb![uid, action, entity, id, summary.chars().take(500).collect::<String>(), crate::meetings::now_str()]).await;
}
pub async fn hist<'e, E: Executor<'e, Database = Sqlite>>(ex: E, rid: i64, uid: i64, action: &str, text: &str, on_behalf: Option<i64>) -> R<()> {
    exec(ex, "INSERT INTO to_history (request_id, user_id, action, text, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?)", &crate::tb![rid, uid, action, text, crate::meetings::now_str(), on_behalf]).await?;
    Ok(())
}
