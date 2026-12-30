//! meetings::series — ĐỘNG CƠ QUY TẮC LẶP của cuộc họp lặp lại (port phần thuần của `series.js`):
//! `rule_dates` (sinh ngày theo quy tắc), `rule_text` (mô tả tiếng Việt), `normalize_rule` (kiểm &
//! chuẩn hóa), `Calendar` (ngày làm việc/ngày lễ đọc từ bảng `holidays` + `settings` của Node).
//! CHƯA port: sinh/gỡ/bố trí lại từng lần họp (`generate`, `healIssues`…), routes `/series*`, tác vụ
//! hằng ngày — cần scheduler + thông báo của lane Nền (xem MEETINGS-GHI-CHU-TICH-HOP.md).

use sqlx::SqlitePool;
use std::collections::HashSet;
use time::{util::days_in_month, Date, Duration, Month};

pub const HORIZON_DAYS: i64 = 56;
pub const SERIES_ROLES: &[(&str, &str)] = &[
    ("director", platform_core::cau_hinh::BAN_LANH_DAO_MAC_DINH),
    ("manager", "Trưởng/Phó phòng, tổ trưởng"),
    ("hr", "Tổ chức – Nhân sự"),
    ("clerk", "Văn thư"),
];
const WD_ISO: [&str; 8] = ["", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];

/// Quy tắc lặp + mẫu giờ của một chuỗi (cột tương ứng của `mt_series`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rule {
    pub freq: String, // daily | weekly | monthly
    pub interval_n: i64,
    pub weekdays: Vec<i64>, // 1=T2 … 7=CN
    pub monthly_mode: Option<String>, // day | nth
    pub month_day: Option<i64>,
    pub nth: Option<i64>, // 1..5 hoặc -1 (tuần cuối)
    pub nth_weekday: Option<i64>,
    pub start_date: String,
    pub end_mode: String, // never | until | count
    pub until_date: Option<String>,
    pub count_limit: Option<i64>,
    pub skip_holidays: bool,
    pub start_time: String,
    pub end_time: String,
}

fn parse(s: &str) -> Option<Date> {
    let s = s.get(..10)?;
    Date::from_calendar_date(s.get(0..4)?.parse().ok()?, Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?, s.get(8..10)?.parse().ok()?).ok()
}
fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
fn iso_dow(d: Date) -> i64 {
    d.weekday().number_from_monday() as i64
}
fn monday(d: Date) -> Date {
    d - Duration::days(iso_dow(d) - 1)
}
fn weeks_between(a: Date, b: Date) -> i64 {
    (monday(b) - monday(a)).whole_days().div_euclid(7)
}
fn months_between(a: Date, b: Date) -> i64 {
    (b.year() as i64 - a.year() as i64) * 12 + (b.month() as i64 - a.month() as i64)
}
fn fmt_d(s: &str) -> String {
    if s.len() < 10 { String::new() } else { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4]) }
}

/// Lịch làm việc: ngày lễ (nghỉ cả ngày), ngày làm bù, có làm thứ Bảy không.
#[derive(Clone, Debug, Default)]
pub struct Calendar {
    pub holidays: HashSet<String>,
    pub makeup: HashSet<String>,
    pub work_saturday: bool,
}
impl Calendar {
    /// Đọc bảng `holidays` (date, part, kind) + `settings.work.saturday` của Node.
    pub async fn load(db: &SqlitePool) -> Result<Self, sqlx::Error> {
        let rows: Vec<(String, Option<String>, Option<String>)> = sqlx::query_as("SELECT date, part, kind FROM holidays").fetch_all(db).await?;
        let mut c = Calendar::default();
        for (date, part, kind) in rows {
            if kind.as_deref() == Some("makeup") {
                c.makeup.insert(date);
            } else if !matches!(part.as_deref(), Some("morning" | "afternoon")) {
                c.holidays.insert(date); // chỉ nghỉ CẢ NGÀY (khớp holidaySet của Node)
            }
        }
        let sat: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'work.saturday'").fetch_optional(db).await?;
        c.work_saturday = matches!(sat.as_deref().map(|s| s.trim_matches('"')), Some("true" | "1"));
        Ok(c)
    }
    pub fn is_holiday(&self, d: &str) -> bool {
        self.holidays.contains(d)
    }
    pub fn is_working_day(&self, d: &str) -> bool {
        let Some(dt) = parse(d) else { return false };
        let key = ymd(dt);
        if self.makeup.contains(&key) {
            return true;
        }
        match iso_dow(dt) {
            7 => false,
            6 if !self.work_saturday => false,
            _ => !self.holidays.contains(&key),
        }
    }
}

/// Các ngày (YYYY-MM-DD) theo quy tắc từ `start_date` đến hết `to` (đã áp điều kiện kết thúc và bỏ ngày nghỉ).
pub fn rule_dates(r: &Rule, to: &str, cal: &Calendar) -> Vec<String> {
    let mut out = vec![];
    let (Some(start), Some(mut end)) = (parse(&r.start_date), parse(to)) else { return out };
    if r.end_mode == "until" {
        if let Some(u) = r.until_date.as_deref().and_then(parse) {
            if u < end {
                end = u;
            }
        }
    }
    let limit = if r.end_mode == "count" { r.count_limit.unwrap_or(0).max(0) as usize } else { usize::MAX };
    let interval = r.interval_n.max(1);
    let mut d = start;
    let mut guard = 0;
    while d <= end && out.len() < limit && guard < 40000 {
        guard += 1;
        let ds = ymd(d);
        let dow = iso_dow(d);
        let ok = match r.freq.as_str() {
            "daily" => cal.is_working_day(&ds),
            "weekly" => r.weekdays.contains(&dow) && weeks_between(start, d) % interval == 0 && !(r.skip_holidays && cal.is_holiday(&ds)),
            "monthly" if months_between(start, d) % interval == 0 => {
                let dim = days_in_month(d.month(), d.year()) as i64;
                let day = d.day() as i64;
                if r.monthly_mode.as_deref() == Some("nth") {
                    let n = r.nth.unwrap_or(0);
                    Some(dow) == r.nth_weekday
                        && (if n > 0 { (day + 6) / 7 == n } else { day + 7 > dim })
                        && !(r.skip_holidays && cal.is_holiday(&ds))
                } else {
                    day == r.month_day.unwrap_or(1).min(dim) && !(r.skip_holidays && !cal.is_working_day(&ds))
                }
            }
            _ => false,
        };
        if ok {
            out.push(ds);
        }
        d += Duration::days(1);
    }
    out
}

/// Mô tả quy tắc bằng tiếng Việt, VD "Thứ Hai hằng tuần, 07:15–07:30".
pub fn rule_text(r: &Rule, with_time: bool, with_end: bool) -> String {
    let n = r.interval_n.max(1);
    let wd = |i: i64| WD_ISO.get(i as usize).copied().unwrap_or("");
    let mut t = match r.freq.as_str() {
        "daily" => "Hằng ngày làm việc".to_string(),
        "weekly" => {
            let mut w = r.weekdays.clone();
            w.sort();
            let days = w.iter().map(|x| wd(*x)).filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ");
            format!("{} {}", if days.is_empty() { "—" } else { &days }, if n > 1 { format!("({n} tuần một lần)") } else { "hằng tuần".into() })
        }
        "monthly" => {
            let every = if n > 1 { format!("({n} tháng một lần)") } else { "hằng tháng".into() };
            if r.monthly_mode.as_deref() == Some("nth") {
                let nth = r.nth.unwrap_or(0);
                format!("{} {} {every}", wd(r.nth_weekday.unwrap_or(0)), if nth > 0 { format!("tuần thứ {nth}") } else { "tuần cuối".into() })
            } else {
                format!("Ngày {} {every}", r.month_day.unwrap_or(0))
            }
        }
        _ => String::new(),
    };
    if with_time && !r.start_time.is_empty() {
        t.push_str(&format!(", {}–{}", r.start_time, r.end_time));
    }
    if with_end {
        if r.end_mode == "until" {
            if let Some(u) = r.until_date.as_deref().filter(|u| !u.is_empty()) {
                t.push_str(&format!(", đến {}", fmt_d(u)));
            }
        } else if r.end_mode == "count" {
            if let Some(c) = r.count_limit.filter(|c| *c > 0) {
                t.push_str(&format!(", {c} lần"));
            }
        }
    }
    if r.skip_holidays && r.freq != "daily" {
        t.push_str(" (bỏ qua ngày lễ)");
    }
    t
}

fn is_hhmm(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && s[..2].parse::<u8>().map_or(false, |h| h < 24) && s[3..].parse::<u8>().map_or(false, |m| m < 60)
}

/// Kiểm tra & chuẩn hóa quy tắc (khớp `normalize` ở phần quy tắc). Trả lỗi 400 (chuỗi) khi không hợp lệ.
pub fn normalize_rule(mut x: Rule) -> Result<Rule, String> {
    if !is_hhmm(&x.start_time) || !is_hhmm(&x.end_time) {
        return Err("Cần nhập giờ bắt đầu và giờ kết thúc".into());
    }
    if x.end_time <= x.start_time {
        return Err("Giờ kết thúc phải sau giờ bắt đầu (mỗi lần họp diễn ra trong một ngày)".into());
    }
    let sd = (x.start_date.len() == 10).then(|| parse(&x.start_date)).flatten().ok_or("Cần chọn ngày bắt đầu lặp lại")?;
    x.interval_n = x.interval_n.clamp(1, 12);
    match x.freq.as_str() {
        "daily" => {
            x.interval_n = 1;
            x.weekdays.clear();
            (x.monthly_mode, x.month_day, x.nth, x.nth_weekday) = (None, None, None, None);
        }
        "weekly" => {
            x.weekdays.retain(|d| (1..=7).contains(d));
            x.weekdays.sort();
            x.weekdays.dedup();
            if x.weekdays.is_empty() {
                return Err("Chọn ít nhất một thứ trong tuần".into());
            }
            (x.monthly_mode, x.month_day, x.nth, x.nth_weekday) = (None, None, None, None);
        }
        "monthly" => {
            x.weekdays.clear();
            if x.monthly_mode.as_deref() == Some("nth") {
                let nth = x.nth.filter(|n| *n != 0).unwrap_or((sd.day() as i64 + 6) / 7);
                if nth > 5 || nth < -1 || nth == 0 {
                    return Err("Tuần thứ không hợp lệ".into());
                }
                let wd = x.nth_weekday.filter(|n| *n != 0).unwrap_or(iso_dow(sd));
                if !(1..=7).contains(&wd) {
                    return Err("Thứ trong tuần không hợp lệ".into());
                }
                (x.monthly_mode, x.nth, x.nth_weekday, x.month_day) = (Some("nth".into()), Some(nth), Some(wd), None);
            } else {
                let md = x.month_day.filter(|n| *n != 0).unwrap_or(sd.day() as i64);
                if !(1..=31).contains(&md) {
                    return Err("Ngày trong tháng phải từ 1 đến 31".into());
                }
                (x.monthly_mode, x.month_day, x.nth, x.nth_weekday) = (Some("day".into()), Some(md), None, None);
            }
        }
        _ => return Err("Chọn kiểu lặp lại: hằng ngày, hằng tuần hoặc hằng tháng".into()),
    }
    match x.end_mode.as_str() {
        "until" => {
            let u = x.until_date.clone().filter(|u| !u.is_empty()).ok_or("Chọn ngày kết thúc lặp lại")?;
            if u < x.start_date {
                return Err("Ngày kết thúc lặp lại phải sau ngày bắt đầu".into());
            }
            x.count_limit = None;
        }
        "count" => {
            let c = x.count_limit.unwrap_or(0);
            if !(1..=1000).contains(&c) {
                return Err("Số lần họp phải từ 1 đến 1000".into());
            }
            x.until_date = None;
        }
        _ => {
            x.end_mode = "never".into();
            x.until_date = None;
            x.count_limit = None;
        }
    }
    Ok(x)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(freq: &str) -> Rule {
        Rule { freq: freq.into(), interval_n: 1, start_date: "2026-12-01".into(), end_mode: "never".into(), skip_holidays: true, start_time: "07:15".into(), end_time: "07:30".into(), ..Default::default() }
    }

    #[test]
    fn weekly_monday_skips_holiday() {
        let mut r = rule("weekly");
        r.weekdays = vec![1];
        let mut cal = Calendar::default();
        assert_eq!(rule_dates(&r, "2026-12-31", &cal), ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
        cal.holidays.insert("2026-12-14".into());
        assert_eq!(rule_dates(&r, "2026-12-31", &cal), ["2026-12-07", "2026-12-21", "2026-12-28"]);
    }

    #[test]
    fn weekly_interval_two_counts_from_start_week() {
        let mut r = rule("weekly");
        r.weekdays = vec![3];
        r.interval_n = 2;
        // tuần chứa 01/12 (thứ Ba) là tuần 0 → thứ Tư 02/12, 16/12, 30/12
        assert_eq!(rule_dates(&r, "2026-12-31", &Calendar::default()), ["2026-12-02", "2026-12-16", "2026-12-30"]);
    }

    #[test]
    fn daily_working_days_only_with_makeup() {
        let r = rule("daily");
        let mut cal = Calendar::default();
        cal.holidays.insert("2026-12-03".into());
        cal.makeup.insert("2026-12-05".into()); // thứ Bảy làm bù
        let d = rule_dates(&r, "2026-12-08", &cal);
        assert_eq!(d, ["2026-12-01", "2026-12-02", "2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08"]);
    }

    #[test]
    fn monthly_day_clamps_and_nth_weekday() {
        let mut r = rule("monthly");
        r.start_date = "2026-01-31".into();
        r.monthly_mode = Some("day".into());
        r.month_day = Some(31);
        r.skip_holidays = false;
        let d = rule_dates(&r, "2026-04-30", &Calendar::default());
        assert_eq!(d, ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]); // kẹp về cuối tháng
        let mut n = rule("monthly");
        n.monthly_mode = Some("nth".into());
        n.nth = Some(2);
        n.nth_weekday = Some(2); // thứ Ba tuần thứ 2
        assert_eq!(rule_dates(&n, "2027-01-31", &Calendar::default()), ["2026-12-08", "2027-01-12"]);
        n.nth = Some(-1); // thứ Ba cuối tháng
        assert_eq!(rule_dates(&n, "2027-01-31", &Calendar::default()), ["2026-12-29", "2027-01-26"]);
    }

    #[test]
    fn end_conditions() {
        let mut r = rule("weekly");
        r.weekdays = vec![1];
        r.end_mode = "count".into();
        r.count_limit = Some(2);
        assert_eq!(rule_dates(&r, "2027-12-31", &Calendar::default()).len(), 2);
        r.end_mode = "until".into();
        r.until_date = Some("2026-12-14".into());
        assert_eq!(rule_dates(&r, "2027-12-31", &Calendar::default()), ["2026-12-07", "2026-12-14"]);
    }

    #[test]
    fn rule_text_vn() {
        let mut r = rule("weekly");
        r.weekdays = vec![3, 1];
        assert_eq!(rule_text(&r, true, true), "Thứ Hai, Thứ Tư hằng tuần, 07:15–07:30 (bỏ qua ngày lễ)");
        let mut m = rule("monthly");
        m.monthly_mode = Some("nth".into());
        m.nth = Some(-1);
        m.nth_weekday = Some(5);
        m.skip_holidays = false;
        assert_eq!(rule_text(&m, false, false), "Thứ Sáu tuần cuối hằng tháng");
    }

    #[test]
    fn normalize_validates() {
        assert!(normalize_rule(rule("weekly")).is_err()); // thiếu thứ
        let mut w = rule("weekly");
        w.weekdays = vec![9, 2, 2];
        assert_eq!(normalize_rule(w).unwrap().weekdays, vec![2]);
        let mut bad = rule("daily");
        bad.end_time = "07:00".into();
        assert!(normalize_rule(bad).is_err());
        let mut c = rule("daily");
        c.end_mode = "count".into();
        assert!(normalize_rule(c).is_err());
        assert!(normalize_rule(rule("yearly")).is_err());
        let m = normalize_rule(rule("monthly")).unwrap(); // mặc định ngày = ngày bắt đầu
        assert_eq!((m.monthly_mode.as_deref(), m.month_day), (Some("day"), Some(1)));
    }

    #[tokio::test]
    async fn calendar_loads_from_node_tables() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for q in [
            "CREATE TABLE holidays (date TEXT, name TEXT, part TEXT, kind TEXT)",
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)",
            "INSERT INTO holidays VALUES ('2026-12-25','Lễ','full','holiday'),('2026-12-24','nửa','morning','holiday'),('2026-12-26','bù','full','makeup')",
            "INSERT INTO settings VALUES ('work.saturday','false')",
        ] {
            sqlx::query(q).execute(&db).await.unwrap();
        }
        let c = Calendar::load(&db).await.unwrap();
        assert!(c.is_holiday("2026-12-25") && !c.is_holiday("2026-12-24"));
        assert!(c.is_working_day("2026-12-26")); // thứ Bảy làm bù
        assert!(!c.is_working_day("2026-12-27")); // Chủ nhật
        assert!(!c.is_working_day("2026-12-25"));
    }
}
