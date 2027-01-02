//! engine — bộ tính chấm công THUẦN (không truy cập CSDL). Port từ `server/modules/attendance/engine.js`.
//! Thời gian 'YYYY-MM-DD HH:MM:SS' ↔ giây tuyệt đối; hình học ca; ghép lần chấm vào ca; đánh giá ngày;
//! ký hiệu bảng công; tách giờ làm thêm; IP mạng cơ quan; CSV máy chấm công.

use crate::tables_svc::unaccent;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

pub const DAY: i64 = 86400;

pub fn round2(n: f64) -> f64 {
    let n = if n.is_finite() { n } else { 0.0 };
    (n * 100.0).round() / 100.0
}
/// Số → JSON (nguyên nếu là số nguyên) — giống cách JS in số.
pub fn nv(x: f64) -> Value {
    if x.is_finite() && x.fract() == 0.0 && x.abs() < 1e15 {
        json!(x as i64)
    } else {
        json!(x)
    }
}
pub fn fnum(v: &Value, k: &str) -> f64 {
    match v.get(k) {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.trim().parse().unwrap_or(0.0),
        Some(Value::Bool(b)) => *b as i64 as f64,
        _ => 0.0,
    }
}
pub fn fstr<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

// ── ngày tháng ───────────────────────────────────────────────────────────────────────────────
fn civil_to_days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
fn days_to_civil(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}
fn num_at(s: &str, a: usize, b: usize) -> i64 {
    s.get(a..b).and_then(|x| x.parse().ok()).unwrap_or(0)
}
pub fn day_index(date: &str) -> i64 {
    civil_to_days(num_at(date, 0, 4), num_at(date, 5, 7), num_at(date, 8, 10))
}
pub fn date_of_index(i: i64) -> String {
    let (y, m, d) = days_to_civil(i);
    format!("{y:04}-{m:02}-{d:02}")
}
pub fn add_days(date: &str, n: i64) -> String {
    date_of_index(day_index(date) + n)
}
/// 0 = Chủ nhật … 6 = Thứ bảy.
pub fn dow(date: &str) -> i64 {
    (day_index(date) + 4).rem_euclid(7)
}
pub fn is_date(s: &str) -> bool {
    s.len() == 10
        && s.as_bytes()[4] == b'-'
        && s.as_bytes()[7] == b'-'
        && s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
        && date_of_index(day_index(s)) == s
}
pub fn is_hm(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5
        && b[2] == b':'
        && [0usize, 1, 3, 4].iter().all(|i| b[*i].is_ascii_digit())
        && s[0..2].parse::<u32>().is_ok_and(|h| h < 24)
        && s[3..5].parse::<u32>().is_ok_and(|m| m < 60)
}
pub fn is_month(s: &str) -> bool {
    s.len() == 7 && s.as_bytes()[4] == b'-' && s[0..4].chars().all(|c| c.is_ascii_digit()) && s[5..7].chars().all(|c| c.is_ascii_digit()) && s[5..7].parse::<u32>().is_ok_and(|m| (1..=12).contains(&m))
}
/// 'H:MM' → phút.
pub fn hm_to_min(s: &str) -> Option<i64> {
    let (h, rest) = s.split_once(':')?;
    if h.is_empty() || h.len() > 2 || !h.chars().all(|c| c.is_ascii_digit()) || rest.len() < 2 || !rest[..2].chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some(h.parse::<i64>().ok()? * 60 + rest[..2].parse::<i64>().ok()?)
}
pub fn hm(s: &str) -> i64 {
    hm_to_min(s).unwrap_or(0)
}
pub fn ts_to_abs(ts: &str) -> i64 {
    let t = ts.get(11..19).unwrap_or("");
    let mut it = t.split(':').map(|x| x.parse::<i64>().unwrap_or(0));
    let (h, m, s) = (it.next().unwrap_or(0), it.next().unwrap_or(0), it.next().unwrap_or(0));
    day_index(ts.get(0..10).unwrap_or("1970-01-01")) * DAY + h * 3600 + m * 60 + s
}
pub fn abs_to_ts(a: i64) -> String {
    let di = a.div_euclid(DAY);
    let mut r = a - di * DAY;
    let h = r / 3600;
    r -= h * 3600;
    let m = r / 60;
    let s = r - m * 60;
    format!("{} {h:02}:{m:02}:{s:02}", date_of_index(di))
}
pub fn month_days(month: &str) -> Vec<String> {
    let y = num_at(month, 0, 4);
    let m = num_at(month, 5, 7);
    let next = format!("{:04}-{:02}-01", if m == 12 { y + 1 } else { y }, if m == 12 { 1 } else { m + 1 });
    let last = day_index(&next) - day_index(&format!("{y:04}-{m:02}-01"));
    (1..=last).map(|d| format!("{y:04}-{m:02}-{d:02}")).collect()
}

// ── ca làm việc ───────────────────────────────────────────────────────────────────────────────
#[derive(Clone, Debug)]
pub struct Geo {
    pub start: i64,
    pub end: i64,
    pub b_start: Option<i64>,
    pub b_end: Option<i64>,
    pub hours: f64,
    pub overnight: bool,
}
pub fn shift_geometry(shift: &Value, date: &str) -> Geo {
    let base = day_index(date) * DAY;
    let s = hm(fstr(shift, "start_time")) * 60;
    let mut e = hm(fstr(shift, "end_time")) * 60;
    if e <= s {
        e += DAY;
    }
    let mut bounds = (None, None);
    if !fstr(shift, "break_start").is_empty() && !fstr(shift, "break_end").is_empty() {
        let mut bs = hm(fstr(shift, "break_start")) * 60;
        let mut be = hm(fstr(shift, "break_end")) * 60;
        if bs < s {
            bs += DAY;
        }
        if be <= bs {
            be += DAY;
        }
        if bs > s && be < e {
            bounds = (Some(base + bs), Some(base + be));
        }
    }
    let break_sec = match bounds {
        (Some(a), Some(b)) => b - a,
        _ => (fnum(shift, "break_minutes") as i64).max(0) * 60,
    };
    Geo { start: base + s, end: base + e, b_start: bounds.0, b_end: bounds.1, hours: round2((e - s - break_sec) as f64 / 3600.0), overnight: e > DAY }
}
pub fn shift_label(shift: &Value) -> String {
    let s = hm(fstr(shift, "start_time"));
    let e = hm(fstr(shift, "end_time"));
    let mut t = format!("{}–{}", fstr(shift, "start_time"), fstr(shift, "end_time"));
    if e == s {
        t += " (24 giờ)";
    } else if e < s {
        t += " hôm sau";
    }
    if !fstr(shift, "break_start").is_empty() && !fstr(shift, "break_end").is_empty() {
        t += &format!(" (nghỉ {}–{})", fstr(shift, "break_start"), fstr(shift, "break_end"));
    } else if fnum(shift, "break_minutes") > 0.0 {
        t += &format!(" (nghỉ {} phút)", fnum(shift, "break_minutes") as i64);
    }
    t
}

// ── ghép lần chấm vào ca ──────────────────────────────────────────────────────────────────────
#[derive(Clone, Debug, Default)]
pub struct Punch {
    pub id: i64,
    pub abs: i64,
    pub kind: Option<String>,
    pub source: Option<String>,
    pub ip: Option<String>,
}
impl Punch {
    pub fn from_row(r: &Value) -> Punch {
        let opt = |k: &str| r.get(k).and_then(|x| x.as_str()).map(String::from);
        Punch { id: r.get("id").and_then(|x| x.as_i64()).unwrap_or(0), abs: ts_to_abs(fstr(r, "ts")), kind: opt("kind"), source: opt("source"), ip: opt("ip") }
    }
}
#[derive(Clone, Debug)]
pub struct Slot {
    pub key: String,
    pub start: i64,
    pub end: i64,
}
pub fn assign_punches(slots: &[Slot], punches: &[Punch], before: i64, after: i64) -> (HashMap<String, Vec<Punch>>, Vec<Punch>) {
    let mut by_key: HashMap<String, Vec<Punch>> = slots.iter().map(|s| (s.key.clone(), vec![])).collect();
    let mut unassigned = vec![];
    let fits = |p: &Punch, s: &Slot| match p.kind.as_deref() {
        Some("in") => p.abs >= s.start - before && p.abs < s.end,
        Some("out") => p.abs > s.start && p.abs <= s.end + after,
        _ => p.abs >= s.start - before && p.abs <= s.end + after,
    };
    for p in punches {
        let cands: Vec<&Slot> = slots.iter().filter(|s| fits(p, s)).collect();
        if cands.is_empty() {
            unassigned.push(p.clone());
            continue;
        }
        let dist = |s: &Slot| match p.kind.as_deref() {
            Some("in") => (p.abs - s.start).abs(),
            Some("out") => (p.abs - s.end).abs(),
            _ => (p.abs - s.start).abs().min((p.abs - s.end).abs()),
        };
        let mut best = cands[0];
        for c in &cands[1..] {
            if dist(c) < dist(best) {
                best = c;
            }
        }
        by_key.entry(best.key.clone()).or_default().push(p.clone());
    }
    for v in by_key.values_mut() {
        v.sort_by_key(|p| p.abs);
    }
    (by_key, unassigned)
}
fn near_abs(date: &str, hmv: &str, reference: i64) -> i64 {
    let base = day_index(date) * DAY + hm(hmv) * 60;
    [base - DAY, base, base + DAY].into_iter().reduce(|a, b| if (b - reference).abs() < (a - reference).abs() { b } else { a }).unwrap_or(base)
}

// ── đánh giá một ngày ────────────────────────────────────────────────────────────────────────
pub struct DayInput<'a> {
    pub date: &'a str,
    pub shift: Option<&'a Value>,
    pub source: Option<&'a str>,
    pub is_off: bool,
    pub holiday: Option<&'a str>,
    pub leaves: &'a [Value],
    pub correction: Option<&'a Value>,
    pub punches: &'a [Punch],
    pub now_abs: i64,
    pub whole_day_excuse: bool,
}
fn is_hourly(l: &Value) -> bool {
    !fstr(l, "from_time").is_empty() && !fstr(l, "to_time").is_empty()
}
fn punch_json(p: &Punch) -> Value {
    json!({ "ts": abs_to_ts(p.abs), "kind": p.kind, "source": p.source })
}
pub fn evaluate_day(i: &DayInput) -> Map<String, Value> {
    let date = i.date;
    let mut rec = Map::new();
    let put = |r: &mut Map<String, Value>, k: &str, v: Value| {
        r.insert(k.to_string(), v);
    };
    for (k, v) in [
        ("date", json!(date)),
        ("dow", json!(dow(date))),
        ("holiday", json!(i.holiday)),
        ("source", if i.shift.is_some() { json!(i.source.unwrap_or("default")) } else { Value::Null }),
        ("is_off", json!(i.is_off)),
        ("shift", Value::Null),
        ("expected_start", Value::Null),
        ("expected_end", Value::Null),
        ("leaves", json!(i.leaves)),
        ("correction_id", i.correction.map_or(Value::Null, |c| c["id"].clone())),
        ("check_in", Value::Null),
        ("check_out", Value::Null),
        ("in_source", Value::Null),
        ("out_source", Value::Null),
        ("punches", Value::Array(i.punches.iter().map(punch_json).collect())),
        ("late_minutes", json!(0)),
        ("early_minutes", json!(0)),
        ("status", json!("off")),
        ("excused", json!(false)),
        ("excuse_reason", Value::Null),
        ("finalized", json!(false)),
        ("units_expected", json!(0)),
        ("units_actual", json!(0)),
        ("units_leave", json!(0)),
        ("units_leave_unpaid", json!(0)),
        ("units_business", json!(0)),
        ("units_absent", json!(0)),
        ("hours_expected", json!(0)),
        ("hours_leave", json!(0)),
        // Dòng 576: giờ công THỰC TẾ, tính thẳng từ giờ vào/ra chứ không quy ra ngày công.
        ("hours_actual", json!(0)),
    ] {
        put(&mut rec, k, v);
    }
    let punches = i.punches;
    let Some(shift) = i.shift else {
        put(&mut rec, "status", json!(if i.holiday.is_some() { "holiday" } else { "off" }));
        if !punches.is_empty() {
            put(&mut rec, "status", json!("extra"));
            put(&mut rec, "check_in", json!(abs_to_ts(punches[0].abs)));
            if punches.len() > 1 {
                put(&mut rec, "check_out", json!(abs_to_ts(punches[punches.len() - 1].abs)));
                // Ngày không xếp ca mà vẫn có chấm: người hưởng lương theo giờ vẫn được tính giờ.
                let sec = punches[punches.len() - 1].abs - punches[0].abs;
                put(&mut rec, "hours_actual", nv(round2((sec.max(0) as f64 / 3600.0).min(24.0))));
            }
        }
        put(&mut rec, "finalized", json!(i.now_abs > (day_index(date) + 1) * DAY));
        return rec;
    };
    let g = shift_geometry(shift, date);
    let units = fnum(shift, "work_units");
    let color = shift.get("color").filter(|c| c.as_str().is_some_and(|s| !s.is_empty())).cloned().unwrap_or(Value::Null);
    put(
        &mut rec,
        "shift",
        json!({ "id": shift["id"], "code": shift["code"], "name": shift["name"], "start_time": shift["start_time"], "end_time": shift["end_time"], "color": color, "work_units": nv(units), "hours": nv(g.hours) }),
    );
    put(&mut rec, "units_expected", nv(units));
    put(&mut rec, "hours_expected", nv(g.hours));
    let finalized = i.now_abs > g.end;
    put(&mut rec, "finalized", json!(finalized));

    let has_break = g.b_start.is_some();
    let (b_start, b_end) = (g.b_start.unwrap_or(0), g.b_end.unwrap_or(0));
    let am_frac = if has_break {
        let am = (b_start - g.start) as f64;
        let pm = (g.end - b_end) as f64;
        if am + pm > 0.0 {
            am / (am + pm)
        } else {
            0.5
        }
    } else {
        0.5
    };
    let frac = [am_frac, 1.0 - am_frac];
    let halves = ["am", "pm"];
    let mut cover: [Option<&str>; 2] = [None, None];
    let mut cover_item: [Option<&Value>; 2] = [None, None];
    let hourly: Vec<&Value> = i.leaves.iter().filter(|l| is_hourly(l)).collect();
    for l in i.leaves.iter() {
        if is_hourly(l) {
            continue;
        }
        let kind = fstr(l, "kind");
        let part = fstr(l, "part");
        for (h, half) in halves.iter().enumerate() {
            if !(part == "full" || part == *half) {
                continue;
            }
            if cover[h].is_none() || (cover[h] == Some("business") && kind == "leave") {
                cover[h] = Some(if kind == "leave" { "leave" } else { "business" });
                cover_item[h] = Some(l);
            }
        }
    }
    let (mut u_leave, mut u_unpaid, mut u_biz) = (0.0f64, 0.0f64, 0.0f64);
    for h in 0..2 {
        if cover[h] == Some("leave") {
            u_leave += units * frac[h];
            if cover_item[h].is_some_and(|c| c.get("paid").and_then(|p| p.as_i64()) == Some(0)) {
                u_unpaid += units * frac[h];
            }
        }
        if cover[h] == Some("business") {
            u_biz += units * frac[h];
        }
    }
    let full_covered = cover[0].is_some() && cover[1].is_some();
    let mut covered_frac = (if cover[0].is_some() { frac[0] } else { 0.0 }) + (if cover[1].is_some() { frac[1] } else { 0.0 });
    let (mut exp_start, mut exp_end) = (g.start, g.end);
    if !full_covered && has_break {
        if cover[0].is_some() {
            exp_start = b_end;
        }
        if cover[1].is_some() {
            exp_end = b_start;
        }
    }
    let mut hours_leave = 0.0f64;
    if !full_covered && !hourly.is_empty() && g.hours > 0.0 {
        let base = day_index(date) * DAY;
        let work_sec = |a: i64, b: i64| (b.min(g.end) - a.max(g.start)).max(0) - if has_break { (b.min(b_end) - a.max(b_start)).max(0) } else { 0 };
        let mut sorted = hourly.clone();
        sorted.sort_by_key(|l| hm(fstr(l, "from_time")));
        for l in sorted {
            let a = base + hm(fstr(l, "from_time")) * 60;
            let b = base + hm(fstr(l, "to_time")) * 60;
            let sec = work_sec(a, b).max(0);
            if sec == 0 {
                continue;
            }
            let f = (1.0 - covered_frac).min(sec as f64 / (g.hours * 3600.0));
            covered_frac += f;
            hours_leave = round2(hours_leave + sec as f64 / 3600.0);
            if fstr(l, "kind") == "business" {
                u_biz += units * f;
            } else {
                u_leave += units * f;
                if l.get("paid").and_then(|p| p.as_i64()) == Some(0) {
                    u_unpaid += units * f;
                }
            }
            if a <= exp_start && b > exp_start {
                exp_start = if has_break && b >= b_start && b < b_end { b_end } else { b };
            }
            if b >= exp_end && a < exp_end {
                exp_end = if has_break && a > b_start && a <= b_end { b_start } else { a };
            }
        }
        if exp_end <= exp_start {
            exp_start = g.start;
            exp_end = g.end;
        }
    }
    put(&mut rec, "hours_leave", nv(hours_leave));
    put(&mut rec, "expected_start", json!(abs_to_ts(exp_start)));
    put(&mut rec, "expected_end", json!(abs_to_ts(exp_end)));

    if full_covered {
        let st = if cover[0] == Some("business") && cover[1] == Some("business") {
            "business"
        } else if cover[0] == Some("business") || cover[1] == Some("business") {
            "leave_business"
        } else {
            "leave"
        };
        put(&mut rec, "status", json!(st));
        put(&mut rec, "excused", json!(true));
        put(&mut rec, "excuse_reason", json!("leave"));
        put(&mut rec, "units_actual", nv(round2(if finalized { u_biz } else { 0.0 })));
        put(&mut rec, "units_leave", nv(round2(u_leave)));
        put(&mut rec, "units_business", nv(round2(u_biz)));
        put(&mut rec, "units_leave_unpaid", nv(round2(u_unpaid)));
        // Dòng 576: nghỉ/công tác có hưởng lương vẫn là giờ được trả cho người hưởng lương theo giờ.
        if finalized && units > 0.0 {
            let tra = (u_leave - u_unpaid + u_biz).max(0.0);
            put(&mut rec, "hours_actual", nv(round2((g.hours * tra / units).min(g.hours))));
        }
        if !punches.is_empty() {
            put(&mut rec, "check_in", json!(abs_to_ts(punches[0].abs)));
            if punches.len() > 1 {
                put(&mut rec, "check_out", json!(abs_to_ts(punches[punches.len() - 1].abs)));
            }
        }
        return rec;
    }

    let ins: Vec<&Punch> = punches.iter().filter(|p| p.kind.as_deref() != Some("out")).collect();
    let outs: Vec<&Punch> = punches.iter().filter(|p| p.kind.as_deref() != Some("in")).collect();
    let mut cin: Option<&Punch> = ins.first().copied();
    let mut cout: Option<&Punch> = outs.last().copied();
    if let (Some(a), Some(b)) = (cin, cout) {
        if b.abs <= a.abs {
            if std::ptr::eq(a, b) {
                if (a.abs - exp_start).abs() <= (a.abs - exp_end).abs() {
                    cout = None;
                } else {
                    cin = None;
                }
            } else {
                cout = None;
            }
        }
    }
    let mut in_abs = cin.map(|p| p.abs);
    let mut out_abs = cout.map(|p| p.abs);
    let mut in_src = cin.and_then(|p| p.source.clone());
    let mut out_src = cout.and_then(|p| p.source.clone());
    let mut excused = false;
    let mut excuse_reason: Option<&str> = None;
    if let Some(c) = i.correction {
        if !fstr(c, "check_in").is_empty() {
            in_abs = Some(near_abs(date, fstr(c, "check_in"), exp_start));
            in_src = Some("correction".into());
        }
        if !fstr(c, "check_out").is_empty() {
            out_abs = Some(near_abs(date, fstr(c, "check_out"), exp_end));
            out_src = Some("correction".into());
        }
        excused = true;
        excuse_reason = Some("correction");
    }
    if let (Some(a), Some(b)) = (in_abs, out_abs) {
        if b <= a {
            out_abs = None;
            out_src = None;
        }
    }
    put(&mut rec, "in_source", json!(in_src));
    put(&mut rec, "out_source", json!(out_src));
    put(&mut rec, "check_in", in_abs.map_or(Value::Null, |a| json!(abs_to_ts(a))));
    put(&mut rec, "check_out", out_abs.map_or(Value::Null, |a| json!(abs_to_ts(a))));
    if !excused && (cover[0].is_some() || cover[1].is_some() || hours_leave > 0.0) && (i.whole_day_excuse || !has_break) {
        excused = true;
        excuse_reason = Some("leave");
    }
    put(&mut rec, "excused", json!(excused));
    put(&mut rec, "excuse_reason", json!(excuse_reason));

    let started = i.now_abs >= exp_start;
    let ended = i.now_abs > exp_end;
    let (mut late, mut early) = (0i64, 0i64);
    if let Some(a) = in_abs {
        let l = (a - exp_start).div_euclid(60);
        if l > fnum(shift, "late_grace") as i64 {
            late = l;
        }
    }
    if let Some(b) = out_abs {
        if ended {
            let e = (exp_end - b).div_euclid(60);
            if e > fnum(shift, "early_grace") as i64 {
                early = e;
            }
        }
    }
    put(&mut rec, "late_minutes", json!(late));
    put(&mut rec, "early_minutes", json!(early));
    let worked = units * (1.0 - covered_frac);
    let has_corr = i.correction.is_some();
    let status = if !started && in_abs.is_none() && out_abs.is_none() {
        "future"
    } else if !ended {
        "ongoing"
    } else if in_abs.is_none() && out_abs.is_none() {
        if has_corr {
            "present"
        } else {
            "absent"
        }
    } else if in_abs.is_none() || out_abs.is_none() {
        "incomplete"
    } else if late > 0 && early > 0 {
        "late_early"
    } else if late > 0 {
        "late"
    } else if early > 0 {
        "early"
    } else {
        "present"
    };
    put(&mut rec, "status", json!(status));
    let (mut actual, mut absent) = (0.0f64, 0.0f64);
    if finalized {
        actual = if matches!(status, "present" | "late" | "early" | "late_early") { worked + u_biz } else { u_biz };
        if status == "absent" {
            absent = worked;
        }
    }
    put(&mut rec, "units_actual", nv(round2(actual)));
    // Dòng 576 — làm việc THEO GIỜ. Ngày công quy ra đơn vị ngày không đủ cho người hưởng lương
    // theo giờ, nên tính thêm số giờ có mặt THẬT: phần [vào, ra] nằm trong ca, trừ nghỉ giữa ca,
    // cộng số giờ nghỉ/công tác đã có người duyệt (vẫn là giờ được trả).
    let mut hours_actual = 0.0f64;
    if finalized {
        if let (Some(a), Some(b)) = (in_abs, out_abs) {
            let trong_ca = (b.min(g.end) - a.max(g.start)).max(0);
            let nghi_giua = if has_break { (b.min(b_end) - a.max(b_start)).max(0) } else { 0 };
            hours_actual = (trong_ca - nghi_giua).max(0) as f64 / 3600.0;
        }
        hours_actual += hours_leave;
        if g.hours > 0.0 {
            hours_actual = hours_actual.min(g.hours);
        }
    }
    put(&mut rec, "hours_actual", nv(round2(hours_actual)));
    put(&mut rec, "units_leave", nv(round2(u_leave)));
    put(&mut rec, "units_leave_unpaid", nv(round2(u_unpaid)));
    put(&mut rec, "units_business", nv(round2(u_biz)));
    put(&mut rec, "units_absent", nv(round2(absent)));
    rec
}

fn d_f(d: &Value, k: &str) -> f64 {
    fnum(d, k)
}
pub fn truthy(d: &Value, k: &str) -> bool {
    d.get(k).is_some_and(|v| !v.is_null() && v != &json!(false) && v != &json!(0) && v != &json!(""))
}
/// Các lần đi muộn / về sớm (chỉ ngày đã kết thúc ca).
pub fn lateness_of(days: &[Value]) -> Vec<Value> {
    let mut out = vec![];
    for d in days {
        if d["shift"].is_null() || !truthy(d, "finalized") {
            continue;
        }
        for (key, kind) in [("late_minutes", "late"), ("early_minutes", "early")] {
            let m = d_f(d, key);
            if m > 0.0 {
                out.push(json!({ "date": d["date"], "minutes": m as i64, "kind": kind, "over30": m >= 30.0, "excused": truthy(d, "excused") }));
            }
        }
    }
    out
}
pub fn summarize(days: &[Value], ot_approved: f64, ot_pending: f64, demote_times: i64) -> Value {
    let mut s: HashMap<&'static str, f64> = HashMap::new();
    fn add(s: &mut HashMap<&'static str, f64>, k: &'static str, v: f64) {
        *s.entry(k).or_insert(0.0) += v;
    }
    for d in days {
        add(&mut s, "units_standard", d_f(d, "units_expected"));
        // Dòng 576: giờ công chuẩn theo LỊCH CA của tháng, và giờ nghỉ có duyệt.
        add(&mut s, "hours_standard", d_f(d, "hours_expected"));
        add(&mut s, "hours_leave", d_f(d, "hours_leave"));
        add(&mut s, "units_leave", d_f(d, "units_leave"));
        add(&mut s, "units_leave_unpaid", d_f(d, "units_leave_unpaid"));
        add(&mut s, "units_business", d_f(d, "units_business"));
        if !truthy(d, "finalized") {
            continue;
        }
        add(&mut s, "units_actual", d_f(d, "units_actual"));
        add(&mut s, "hours_actual", d_f(d, "hours_actual"));
        add(&mut s, "units_absent", d_f(d, "units_absent"));
        let st = fstr(d, "status");
        if st == "absent" {
            add(&mut s, "absent_days", 1.0);
        }
        if st == "incomplete" {
            add(&mut s, "incomplete", 1.0);
        }
        if st == "extra" {
            add(&mut s, "extra_days", 1.0);
        }
        if !d["correction_id"].is_null() {
            add(&mut s, "corrected", 1.0);
        }
        if matches!(st, "present" | "late" | "early" | "late_early") {
            add(&mut s, "days_worked", 1.0);
        }
    }
    for v in lateness_of(days) {
        if v["excused"] == json!(true) {
            add(&mut s, "excused_count", 1.0);
            continue;
        }
        let m = v["minutes"].as_f64().unwrap_or(0.0);
        let over = v["over30"] == json!(true);
        if v["kind"] == json!("late") {
            add(&mut s, "late_minutes", m);
            add(&mut s, if over { "late_over30" } else { "late_under30" }, 1.0);
        } else {
            add(&mut s, "early_minutes", m);
            add(&mut s, if over { "early_over30" } else { "early_under30" }, 1.0);
        }
        add(&mut s, if over { "viol_over30" } else { "viol_under30" }, 1.0);
    }
    let g = |k: &str| s.get(k).copied().unwrap_or(0.0);
    let mut o = Map::new();
    for k in ["units_standard", "units_actual", "units_leave", "units_leave_unpaid", "units_business", "units_absent", "hours_standard", "hours_actual", "hours_leave"] {
        o.insert(k.into(), nv(round2(g(k))));
    }
    for k in ["absent_days", "days_worked", "incomplete", "extra_days", "corrected", "late_under30", "late_over30", "early_under30", "early_over30", "viol_under30", "viol_over30", "excused_count", "late_minutes", "early_minutes"] {
        o.insert(k.into(), json!(g(k) as i64));
    }
    o.insert("ot_hours".into(), nv(round2(ot_approved)));
    o.insert("ot_hours_pending".into(), nv(round2(ot_pending)));
    o.insert("demote_flag".into(), json!(g("viol_over30") as i64 >= demote_times));
    Value::Object(o)
}

// ── ký hiệu bảng công ────────────────────────────────────────────────────────────────────────
pub fn symbol_code(d: &Value, sym: &Value) -> String {
    let codes = &sym["codes"];
    let types = &sym["types"];
    let pri = &sym["priority"];
    let c_of = |k: &str| -> String {
        match codes.get(k) {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Null) | None => String::new(),
            Some(o) => o.to_string(),
        }
    };
    let prio = |c: &str| pri.get(c).and_then(|x| x.as_f64()).unwrap_or(50.0);
    let leave_sym = |l: &Value| -> String {
        match types.get(fstr(l, "type_code")).and_then(|x| x.as_str()) {
            Some(s) if !s.is_empty() => s.to_string(),
            _ => c_of(if fstr(l, "kind") == "business" { "business" } else { "leave" }),
        }
    };
    let best = |list: Vec<String>| -> String {
        let mut b: Option<String> = None;
        for c in list.into_iter().filter(|c| !c.is_empty()) {
            if b.as_ref().is_none_or(|x| prio(&c) < prio(x)) {
                b = Some(c);
            }
        }
        b.unwrap_or_default()
    };
    let empty = vec![];
    let leaves = d["leaves"].as_array().unwrap_or(&empty);
    let full: Vec<&Value> = leaves.iter().filter(|l| !is_hourly(l)).collect();
    let holiday = d.get("holiday").is_some_and(|h| h.as_str().is_some_and(|s| !s.is_empty()));
    if d["shift"].is_null() {
        let mut c = vec![];
        if holiday {
            c.push(c_of("holiday"));
        }
        if fstr(d, "status") == "extra" {
            c.push(c_of("extra"));
        }
        for l in &full {
            c.push(leave_sym(l));
        }
        return best(c);
    }
    let status_sym = match fstr(d, "status") {
        "present" | "late" | "early" | "late_early" => Some("work"),
        "absent" => Some("absent"),
        "incomplete" => Some("incomplete"),
        "ongoing" => Some("ongoing"),
        _ => None,
    };
    let shift_code_on = truthy(sym, "shift_code");
    let half = |h: &str| -> String {
        let mut c = vec![];
        if holiday {
            c.push(c_of("holiday"));
        }
        for l in &full {
            if fstr(l, "part") == "full" || fstr(l, "part") == h {
                c.push(leave_sym(l));
            }
        }
        if let Some(ss) = status_sym {
            if c.is_empty() {
                c.push(if ss == "work" && shift_code_on && fstr(d, "source") == "schedule" && !fstr(&d["shift"], "code").is_empty() {
                    fstr(&d["shift"], "code").to_string()
                } else {
                    c_of(ss)
                });
            } else {
                c.push(c_of(ss));
            }
        }
        best(c)
    };
    let (am, pm) = (half("am"), half("pm"));
    let wu = d_f(&d["shift"], "work_units");
    let mut out = if am == pm {
        if am == c_of("work") && wu > 0.0 && wu < 1.0 {
            c_of("half")
        } else {
            am
        }
    } else if am.is_empty() || pm.is_empty() {
        if am.is_empty() {
            pm
        } else {
            am
        }
    } else {
        format!("{am}/{pm}")
    };
    if truthy(sym, "marks") && !out.is_empty() {
        for l in leaves.iter().filter(|l| is_hourly(l)) {
            out += &format!(" {}{}g", leave_sym(l), round2(d_f(l, "hours")).to_string().replace('.', ","));
        }
        let (lm, em) = (d_f(d, "late_minutes") as i64, d_f(d, "early_minutes") as i64);
        if lm > 0 {
            out += &format!(" M{lm}");
        }
        if em > 0 {
            out += &format!(" S{em}");
        }
        if !d["correction_id"].is_null() {
            out += "*";
        }
    }
    out
}

pub fn geo_distance(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let r = 6371000.0f64;
    let rad = |x: f64| x * std::f64::consts::PI / 180.0;
    let (dl, dg) = (rad(lat2 - lat1), rad(lng2 - lng1));
    let a = (dl / 2.0).sin().powi(2) + rad(lat1).cos() * rad(lat2).cos() * (dg / 2.0).sin().powi(2);
    2.0 * r * a.sqrt().min(1.0).asin()
}

// ── làm thêm giờ ─────────────────────────────────────────────────────────────────────────────
pub struct OtSplit {
    pub hours: f64,
    pub day: [f64; 3],   // normal, weekend, holiday
    pub night: [f64; 3], // idem
    pub night_total: f64,
}
pub fn dt_idx(t: &str) -> usize {
    match t {
        "weekend" => 1,
        "holiday" => 2,
        _ => 0,
    }
}
pub fn ot_split(date: &str, start: &str, end: &str, day_type_of: &dyn Fn(&str) -> String, night_start: &str, night_end: &str) -> OtSplit {
    let s = hm(start);
    let mut e = hm(end);
    if e <= s {
        e += 1440;
    }
    let (ns, ne) = (hm(night_start), hm(night_end));
    let nights: Vec<(i64, i64)> = if ns > ne { vec![(ns - 1440, ne), (ns, 1440 + ne), (1440 + ns, 2880 + ne)] } else { vec![(ns, ne), (1440 + ns, 1440 + ne)] };
    let ov = |a: i64, b: i64, c: i64, d: i64| (b.min(d) - a.max(c)).max(0);
    let mut out = OtSplit { hours: round2((e - s) as f64 / 60.0), day: [0.0; 3], night: [0.0; 3], night_total: 0.0 };
    for (a, b, dt) in [(s, e.min(1440), date.to_string()), (1440, e, add_days(date, 1))] {
        if b <= a {
            continue;
        }
        let t = dt_idx(&day_type_of(&dt));
        let nm: i64 = nights.iter().map(|(c, d2)| ov(a, b, *c, *d2)).sum();
        out.day[t] += (b - a - nm) as f64 / 60.0;
        out.night[t] += nm as f64 / 60.0;
    }
    for k in 0..3 {
        out.day[k] = round2(out.day[k]);
        out.night[k] = round2(out.night[k]);
    }
    out.night_total = round2(out.night.iter().sum());
    out
}

// ── IP mạng cơ quan ──────────────────────────────────────────────────────────────────────────
fn ipv4_to_int(s: &str) -> Option<i64> {
    let p: Vec<&str> = s.split('.').collect();
    if p.len() != 4 {
        return None;
    }
    let mut n = 0i64;
    for x in p {
        if x.is_empty() || x.len() > 3 || !x.chars().all(|c| c.is_ascii_digit()) || x.parse::<i64>().ok()? > 255 {
            return None;
        }
        n = n * 256 + x.parse::<i64>().ok()?;
    }
    Some(n)
}
pub fn norm_ip(ip: &str) -> String {
    let mut s = ip.trim().to_lowercase();
    if s.starts_with("::ffff:") && s.contains('.') {
        s = s[7..].to_string();
    }
    if s == "::1" {
        s = "127.0.0.1".into();
    }
    s
}
pub enum IpRule {
    Range(i64, i64),
    Exact(String),
}
pub fn parse_ip_rules(text: &str) -> (Vec<(String, IpRule)>, Vec<String>) {
    let (mut rules, mut errors) = (vec![], vec![]);
    for raw in text.split(|c: char| c.is_whitespace() || c == ',' || c == ';').map(str::trim).filter(|x| !x.is_empty()) {
        let t = raw.to_lowercase();
        if let Some((a, b)) = t.split_once('/') {
            match (ipv4_to_int(a), b.parse::<u32>()) {
                (Some(base), Ok(bits)) if bits <= 32 && b.len() <= 2 => {
                    let size = 2i64.pow(32 - bits);
                    let lo = base.div_euclid(size) * size;
                    rules.push((raw.to_string(), IpRule::Range(lo, lo + size - 1)));
                }
                _ => errors.push(raw.to_string()),
            }
        } else if t.contains('*') && t.chars().all(|c| c.is_ascii_digit() || c == '.' || c == '*') {
            let parts: Vec<&str> = t.split('.').collect();
            if parts.len() != 4 || parts.iter().any(|x| *x != "*" && (x.is_empty() || x.len() > 3 || !x.chars().all(|c| c.is_ascii_digit()) || x.parse::<i64>().unwrap_or(999) > 255)) {
                errors.push(raw.to_string());
                continue;
            }
            let f = |fill: &str| ipv4_to_int(&parts.iter().map(|x| if *x == "*" { fill } else { *x }).collect::<Vec<_>>().join("."));
            match (f("0"), f("255")) {
                (Some(lo), Some(hi)) => rules.push((raw.to_string(), IpRule::Range(lo, hi))),
                _ => errors.push(raw.to_string()),
            }
        } else if let Some((a, b)) = t.split_once('-').filter(|(a, b)| a.contains('.') && b.contains('.')) {
            match (ipv4_to_int(a), ipv4_to_int(b)) {
                (Some(lo), Some(hi)) if hi >= lo => rules.push((raw.to_string(), IpRule::Range(lo, hi))),
                _ => errors.push(raw.to_string()),
            }
        } else if let Some(n) = ipv4_to_int(&t) {
            rules.push((raw.to_string(), IpRule::Range(n, n)));
        } else if t.contains(':') && t.chars().all(|c| c.is_ascii_hexdigit() || c == ':') {
            rules.push((raw.to_string(), IpRule::Exact(norm_ip(&t))));
        } else {
            errors.push(raw.to_string());
        }
    }
    (rules, errors)
}
pub fn ip_allowed(ip: &str, text: &str) -> bool {
    let (rules, _) = parse_ip_rules(text);
    if rules.is_empty() {
        return true;
    }
    let s = norm_ip(ip);
    let n = ipv4_to_int(&s);
    rules.iter().any(|(_, r)| match r {
        IpRule::Exact(e) => *e == s,
        IpRule::Range(lo, hi) => n.is_some_and(|n| n >= *lo && n <= *hi),
    })
}

// ── CSV máy chấm công ────────────────────────────────────────────────────────────────────────
fn split_csv_line(line: &str, delim: char) -> Vec<String> {
    let (mut out, mut cur, mut q) = (vec![], String::new(), false);
    let cs: Vec<char> = line.chars().collect();
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i];
        if q {
            if c == '"' && cs.get(i + 1) == Some(&'"') {
                cur.push('"');
                i += 1;
            } else if c == '"' {
                q = false;
            } else {
                cur.push(c);
            }
        } else if c == '"' {
            q = true;
        } else if c == delim {
            out.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(c);
        }
        i += 1;
    }
    out.push(cur.trim().to_string());
    out
}
const H_USER: &[&str] = &["username", "tendangnhap", "taikhoan", "manv", "manhanvien", "mavienchuc", "employeecode", "employeeid", "empcode", "userid", "enrollnumber", "enrollno", "acno", "ma", "id", "code", "nhanvien"];
const H_DT: &[&str] = &["thoidiem", "thoigian", "thoigiancham", "thoigianchamcong", "ngaygio", "datetime", "timestamp", "checktime", "punchtime", "logtime"];
const H_DATE: &[&str] = &["ngay", "ngaycham", "date"];
const H_TIME: &[&str] = &["gio", "giocham", "time"];
const H_KIND: &[&str] = &["loai", "kieu", "type", "checktype", "inout", "trangthai", "status", "vaora"];
const H_DEV: &[&str] = &["may", "maychamcong", "thietbi", "device", "sn", "machine", "terminal"];
fn norm_head(h: &str) -> String {
    unaccent(h).chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).collect()
}
pub fn parse_date_time(s: &str, time_part: Option<&str>) -> Option<String> {
    let mut st = s.trim().to_string();
    if let Some(t) = time_part.map(str::trim).filter(|t| !t.is_empty()) {
        st = format!("{st} {t}");
    }
    let st = st.replace('T', " ").split_whitespace().collect::<Vec<_>>().join(" ");
    let low = st.to_lowercase();
    let mut ap = "";
    let mut body = low.as_str();
    for suf in ["am", "pm", "sa", "ch"] {
        if let Some(b) = body.strip_suffix(suf) {
            body = b.trim_end();
            ap = suf;
            break;
        }
    }
    let (dpart, tpart) = body.split_once(' ')?;
    let ds: Vec<&str> = dpart.split(['-', '/', '.']).collect();
    if ds.len() != 3 || ds.iter().any(|x| x.is_empty() || !x.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    let (y, mo, d) = if ds[0].len() == 4 {
        (ds[0], ds[1], ds[2])
    } else if ds[2].len() == 4 {
        (ds[2], ds[1], ds[0])
    } else {
        return None;
    };
    let tp = tpart.split('.').next().unwrap_or("");
    let ts: Vec<&str> = tp.split(':').collect();
    if ts.len() < 2 || ts.len() > 3 || ts.iter().any(|x| x.is_empty() || x.len() > 2 || !x.chars().all(|c| c.is_ascii_digit())) {
        return None;
    }
    let mut h: i64 = ts[0].parse().ok()?;
    let mi: i64 = ts[1].parse().ok()?;
    let se: i64 = ts.get(2).map_or(Some(0), |x| x.parse().ok())?;
    if matches!(ap, "pm" | "ch") {
        if h < 12 {
            h += 12;
        }
    } else if matches!(ap, "am" | "sa") && h == 12 {
        h = 0;
    }
    let date = format!("{:04}-{:02}-{:02}", y.parse::<i64>().ok()?, mo.parse::<i64>().ok()?, d.parse::<i64>().ok()?);
    if !is_date(&date) || h > 23 || mi > 59 || se > 59 {
        return None;
    }
    Some(format!("{date} {h:02}:{mi:02}:{se:02}"))
}
pub fn parse_kind(v: &str) -> Option<&'static str> {
    let t: String = unaccent(v).chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).collect();
    match t.as_str() {
        "in" | "i" | "vao" | "checkin" | "c" | "0" | "vaoca" | "den" => Some("in"),
        "out" | "o" | "ra" | "checkout" | "1" | "raca" | "ve" => Some("out"),
        _ => None,
    }
}
pub struct CsvRow {
    pub line: usize,
    pub user: String,
    pub ts: String,
    pub kind: Option<&'static str>,
    pub device: Option<String>,
}
pub fn parse_device_csv(text: &str) -> (Vec<CsvRow>, Vec<(usize, String)>) {
    let text = text.trim_start_matches('\u{feff}');
    let lines: Vec<&str> = text.split('\n').map(|l| l.trim_end_matches('\r')).collect();
    let first = lines.iter().find(|l| !l.trim().is_empty()).copied().unwrap_or("");
    let delim = [',', ';', '\t'].into_iter().map(|c| (c, first.split(c).count())).fold((',', 0), |a, b| if b.1 > a.1 { b } else { a }).0;
    let (mut rows, mut errors) = (vec![], vec![]);
    let Some(first_idx) = lines.iter().position(|l| !l.trim().is_empty()) else { return (rows, errors) };
    let head: Vec<String> = split_csv_line(lines[first_idx], delim).iter().map(|h| norm_head(h)).collect();
    let find = |keys: &[&str]| head.iter().position(|h| keys.contains(&h.as_str())).map(|x| x as i64).unwrap_or(-1);
    let (cu, cdt, cd, ct, ck, cdv) = (find(H_USER), find(H_DT), find(H_DATE), find(H_TIME), find(H_KIND), find(H_DEV));
    let (col, start) = if cu >= 0 && (cdt >= 0 || cd >= 0) { ((cu, cdt, cd, ct, ck, cdv), first_idx + 1) } else { ((0, 1, -1, -1, 2, 3), first_idx) };
    for (i, line) in lines.iter().enumerate().skip(start) {
        if line.trim().is_empty() {
            continue;
        }
        let c = split_csv_line(line, delim);
        let at = |ix: i64| -> String {
            if ix < 0 {
                String::new()
            } else {
                c.get(ix as usize).cloned().unwrap_or_default()
            }
        };
        let user = at(col.0).trim().to_string();
        let has_clock = |s: &str| s.as_bytes().windows(3).any(|w| w[0].is_ascii_digit() && w[1] == b':' && w[2].is_ascii_digit());
        let mut ts = if col.1 >= 0 {
            let dt = at(col.1);
            let tp = if col.3 >= 0 && !has_clock(&dt) { Some(at(col.3)) } else { None };
            parse_date_time(&dt, tp.as_deref())
        } else {
            let tp = if col.3 >= 0 { Some(at(col.3)) } else { None };
            parse_date_time(&at(col.2), tp.as_deref())
        };
        if ts.is_none() && col.1 == 1 && col.2 < 0 && c.len() >= 3 {
            ts = parse_date_time(&c[1], Some(&c[2]));
        }
        if user.is_empty() {
            errors.push((i + 1, "Thiếu mã nhân viên / tên đăng nhập".to_string()));
            continue;
        }
        let Some(ts) = ts else {
            let raw = at(if col.1 >= 0 { col.1 } else { col.2 });
            errors.push((i + 1, format!("Thời điểm không hợp lệ: “{}”", raw.chars().take(40).collect::<String>())));
            continue;
        };
        rows.push(CsvRow {
            line: i + 1,
            user,
            ts,
            kind: if col.4 >= 0 { parse_kind(&at(col.4)) } else { None },
            device: if col.5 >= 0 { Some(at(col.5).chars().take(60).collect::<String>()).filter(|s| !s.is_empty()) } else { None },
        });
    }
    (rows, errors)
}
