//! Số học ngày trên chuỗi `YYYY-MM-DD[...]` và lịch làm việc (bảng `holidays`).

use super::cx::{st, truthy, Cx, R};
use serde_json::json;
use std::collections::HashSet;
use time::{Date, Duration, Month};

pub fn parse(s: &str) -> Option<Date> {
    if s.get(4..5) != Some("-") || s.get(7..8) != Some("-") {
        return None;
    }
    let y = s.get(0..4)?.parse().ok()?;
    let m: u8 = s.get(5..7)?.parse().ok()?;
    let d = s.get(8..10)?.parse().ok()?;
    Date::from_calendar_date(y, Month::try_from(m).ok()?, d).ok()
}
pub fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), u8::from(d.month()), d.day())
}
/// Cộng n ngày lịch, giữ phần giờ.
pub fn shift(s: &str, n: i64) -> String {
    match parse(s).and_then(|d| d.checked_add(Duration::days(n))) {
        Some(d) if n != 0 => format!("{}{}", ymd(d), s.get(10..).unwrap_or("")),
        _ => s.to_string(),
    }
}
pub fn diff(a: &str, b: &str) -> i64 {
    match (parse(a), parse(b)) {
        (Some(a), Some(b)) => (b - a).whole_days(),
        _ => 0,
    }
}
/// `DD/MM/YYYY`.
pub fn vn(s: &str) -> String {
    crate::docs::fmt_d(s)
}
/// `HH:MM DD/MM/YYYY`.
pub fn vn_time(s: &str) -> String {
    format!("{} {}", s.get(11..16).unwrap_or(""), vn(s))
}
pub fn last_day(y: i32, m: u8) -> u8 {
    Month::try_from(m).map(|m| m.length(y)).unwrap_or(30)
}
/// Ngày (kẹp trong tháng).
pub fn date(y: i32, m: u8, d: u8) -> Date {
    Date::from_calendar_date(y, Month::try_from(m).unwrap_or(Month::January), d.clamp(1, last_day(y, m))).unwrap_or(Date::MIN)
}
pub fn month_end(today: &str) -> String {
    match parse(today) {
        Some(d) => ymd(date(d.year(), u8::from(d.month()), 31)),
        None => today.to_string(),
    }
}

pub struct Calendar {
    holidays: HashSet<String>,
    makeup: HashSet<String>,
    work_sat: bool,
}
impl Calendar {
    pub async fn load(cx: &mut Cx) -> R<Calendar> {
        let mut c = Calendar { holidays: HashSet::new(), makeup: HashSet::new(), work_sat: false };
        for r in cx.all("SELECT date, part, kind FROM holidays", json!([])).await? {
            let d = st(&r, "date").to_string();
            if st(&r, "kind") == "makeup" {
                c.makeup.insert(d);
            } else if !matches!(st(&r, "part"), "morning" | "afternoon") {
                c.holidays.insert(d);
            }
        }
        c.work_sat = truthy(&cx.setting("work.saturday").await?);
        Ok(c)
    }
    pub fn is_working(&self, d: Date) -> bool {
        let key = ymd(d);
        if self.makeup.contains(&key) {
            return true;
        }
        match d.weekday() {
            time::Weekday::Sunday => false,
            time::Weekday::Saturday if !self.work_sat => false,
            _ => !self.holidays.contains(&key),
        }
    }
    /// Số ngày làm việc trong [a, b].
    pub fn count(&self, a: &str, b: &str) -> i64 {
        let (Some(mut d), Some(e)) = (parse(a), parse(b)) else { return 0 };
        let mut n = 0;
        let mut guard = 0;
        while d <= e && guard < 20000 {
            n += i64::from(self.is_working(d));
            guard += 1;
            let Some(x) = d.next_day() else { break };
            d = x;
        }
        n
    }
    pub fn add_working_days(&self, from: &str, n: i64) -> String {
        let Some(mut d) = parse(from) else { return from.to_string() };
        let (mut added, mut guard) = (0, 0);
        while added < n && guard < 5000 {
            let Some(x) = d.next_day() else { break };
            d = x;
            added += i64::from(self.is_working(d));
            guard += 1;
        }
        ymd(d)
    }
}
