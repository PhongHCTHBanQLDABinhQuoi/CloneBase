//! portal — CỔNG NHÂN VIÊN (Base Me) `/api/portal/*`, khớp `server/modules/portal/` (index.js + calendar.js + fallbacks.js).
//!
//! Một trang tổng hợp dữ liệu CHÍNH người đăng nhập + lịch cá nhân (.ics). Module chỉ ĐỌC bảng của module khác
//! (kiểm bảng tồn tại, lỗi từng khối chỉ làm khối đó "không tải được") và sở hữu duy nhất `portal_ical_tokens` (0024).
//!
//! Kiểm quyền 2 lớp: (1) per-request — phải đăng nhập (`AuthUser`), mutating cần header CSRF; cổng không có quyền riêng
//! (`permissions: []` ở Node) vì chỉ trả dữ liệu của chính `user.id`, MỌI tham số `user_id` đều bị bỏ qua; (2) per-object —
//! mọi truy vấn lọc theo `user.id`; mã .ics gắn với đúng một người, chỉ lưu SHA-256, thu hồi được, bị giới hạn tần suất,
//! tài khoản khóa/hết hạn/dịch vụ/khách chưa được cấp phân hệ `portal` thì nguồn lịch trả 404. Admin KHÔNG xem hộ người khác.
//!
//! Khác Node (nợ): móc nối `module.portal(ctx, user)` (Rust chưa có sổ đăng ký module; cổng luôn đọc dự phòng),
//! khối chấm công tổng hợp công/đi muộn và kỳ nâng bậc lương (cần dịch vụ module tương ứng), thẻ `summary` thâm niên
//! trên bảng tổng quan. Cổng Node không phát sự kiện nào nên bản Rust cũng KHÔNG gọi `events.emit`.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{add_days, guard_csrf, now_str, today_str, Out};
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Extension, Json, Router};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

mod hooks;
mod hub;
mod ghi_chu;
pub(crate) use hub::internal_url;
use hooks::{booking as hooks_booking, onboarding as hooks_onboarding, payroll as hooks_payroll, recruit as hooks_recruit, training as hooks_training};
#[cfg(test)]
mod tests;

#[derive(Clone)]
pub struct PortalDb(pub SqlitePool);
type Db = Extension<PortalDb>;
type Qs = Query<HashMap<String, String>>;

// ── Truy vấn động (không dùng macro biên dịch; lỗi được trả để từng khối tự xử lý) ─────────────
#[derive(Clone, Debug)]
enum P {
    I(i64),
    S(String),
}
fn bind_all<'q>(mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>, ps: &[P]) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::S(s) => q.bind(s.clone()),
        };
    }
    q
}
type DbR<T> = Result<T, sqlx::Error>;
async fn qa(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<Vec<Value>> {
    Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).fetch_all(db).await?.iter().map(row_json).collect())
}
async fn q1(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<Option<Value>> {
    Ok(qa(db, sql, ps).await?.into_iter().next())
}
async fn qn(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<i64> {
    Ok(q1(db, sql, ps).await?.and_then(|r| r.as_object().and_then(|o| o.values().next().and_then(|v| v.as_i64()))).unwrap_or(0))
}
async fn qx(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<u64> {
    Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(db).await?.rows_affected())
}
fn is_ident(n: &str) -> bool {
    !n.is_empty() && n.chars().next().map_or(false, |c| c.is_ascii_alphabetic() || c == '_') && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}
async fn table_exists(db: &SqlitePool, n: &str) -> bool {
    is_ident(n) && qn(db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?", &[P::S(n.into())]).await.unwrap_or(0) > 0
}
async fn all_tables(db: &SqlitePool, names: &[&str]) -> bool {
    for n in names {
        if !table_exists(db, n).await {
            return false;
        }
    }
    true
}
fn s_of(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}
fn i_of(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64))).unwrap_or(0)
}
fn f_of(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}
fn opt_s(v: &Value, k: &str) -> Option<String> {
    let s = s_of(v, k);
    if s.is_empty() { None } else { Some(s) }
}

// ── Ngày giờ ──────────────────────────────────────────────────────────────────────────────────
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}
fn parse_ymd(s: &str) -> Option<(i64, i64, i64)> {
    let s = s.get(..10)?;
    let b = s.as_bytes();
    if b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let (y, m, d) = (s[..4].parse().ok()?, s[5..7].parse().ok()?, s[8..10].parse().ok()?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    Some((y, m, d))
}
fn is_date(s: &str) -> bool {
    s.len() == 10 && parse_ymd(s).is_some()
}
fn day_num(s: &str) -> i64 {
    parse_ymd(s).map_or(0, |(y, m, d)| days_from_civil(y, m, d))
}
fn days_to(s: &str) -> i64 {
    day_num(s) - day_num(&today_str())
}
fn month_len(y: i64, m: i64) -> i64 {
    match m {
        2 => if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 { 29 } else { 28 },
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}
fn fmt_d(s: &str) -> String {
    if s.len() < 10 { String::new() } else { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[..4]) }
}
fn fmt_dt(s: &str) -> String {
    if s.len() < 16 { String::new() } else { format!("{} {}", &s[11..16], fmt_d(s)) }
}
/// Số theo kiểu vi-VN (dấu phẩy thập phân, dấu chấm nghìn).
fn fmt_n(n: f64, dec: usize) -> String {
    let t = format!("{:.*}", dec, n);
    let (int, frac) = t.split_once('.').map_or((t.clone(), String::new()), |(a, b)| (a.to_string(), b.trim_end_matches('0').to_string()));
    let neg = int.starts_with('-');
    let digits: Vec<char> = int.trim_start_matches('-').chars().collect();
    let mut out = String::new();
    for (i, c) in digits.iter().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(*c);
    }
    format!("{}{}{}", if neg { "-" } else { "" }, out, if frac.is_empty() { String::new() } else { format!(",{frac}") })
}

// ── Giới hạn tần suất (trong bộ nhớ, đủ cho một tiến trình) ──────────────────────────────────
fn limiter_hit(key: &str, max: u32, window_secs: i64) -> bool {
    static L: OnceLock<Mutex<HashMap<String, (u32, i64)>>> = OnceLock::new();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    let mut m = L.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap_or_else(|e| e.into_inner());
    if m.len() > 5000 {
        m.retain(|_, v| v.1 > now);
    }
    let e = m.entry(key.to_string()).or_insert((0, now + window_secs));
    if e.1 <= now {
        *e = (0, now + window_secs);
    }
    e.0 += 1;
    e.0 <= max
}

// ── Khối thông tin (hợp đồng móc nối của Node) ───────────────────────────────────────────────
const TONES: [&str; 4] = ["red", "orange", "green", "blue"];
fn cut(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}
/// Chỉ nhận đường dẫn nội bộ ('/tasks/1'), bỏ liên kết ngoài.
fn lnk(v: Option<&str>) -> Value {
    match v {
        Some(s) => {
            let s = s.strip_prefix('#').unwrap_or(s);
            if s.starts_with('/') && !s.starts_with("//") { json!(cut(s, 300)) } else { Value::Null }
        }
        None => Value::Null,
    }
}
fn it(label: &str, value: impl ToString, link: Option<&str>, tone: Option<&str>) -> Value {
    let v = value.to_string();
    json!({"label": cut(label, 200), "value": if v.is_empty() { "—".to_string() } else { cut(&v, 300) }, "link": lnk(link),
           "tone": tone.filter(|t| TONES.contains(t))})
}
fn li(title: &str, subtitle: Option<String>, link: Option<&str>, badge: Option<&str>, color: &str) -> Value {
    json!({"title": cut(title, 300), "subtitle": subtitle.map(|s| cut(&s, 300)), "link": lnk(link), "badge": badge.map(|b| cut(b, 60)), "badgeColor": cut(color, 20)})
}
struct Blk<'a> {
    key: &'a str,
    module: &'a str,
    title: String,
    icon: &'a str,
    link: Option<&'a str>,
    order: i64,
    items: Vec<Value>,
    list: Vec<Value>,
    note: Option<&'a str>,
    empty: Option<&'a str>,
}
impl Blk<'_> {
    fn json(self) -> Value {
        json!({"key": self.key, "module": self.module, "title": cut(&self.title, 120), "icon": self.icon, "link": lnk(self.link), "order": self.order,
               "items": self.items.into_iter().take(20).collect::<Vec<_>>(), "list": self.list.into_iter().take(8).collect::<Vec<_>>(),
               "note": self.note, "empty": self.empty})
    }
}
fn error_block(key: &str, title: &str, icon: &str) -> Value {
    json!({"key": key, "module": null, "title": title, "icon": icon, "link": null, "order": 999, "items": [], "list": [], "note": null, "empty": null,
           "error": "Không tải được khối thông tin này"})
}

// ── Hồ sơ cá nhân ─────────────────────────────────────────────────────────────────────────────
async fn seniority(db: &SqlitePool, uid: i64) -> Value {
    let u = q1(db, "SELECT joined_at FROM users WHERE id = ?", &[P::I(uid)]).await.ok().flatten().unwrap_or(json!({}));
    let mut since = opt_s(&u, "joined_at").map(|s| s.chars().take(10).collect::<String>());
    let mut basis = "Ngày vào làm";
    if since.is_none() && table_exists(db, "hrm_profiles").await {
        if let Ok(Some(p)) = q1(db, "SELECT recruited_at FROM hrm_profiles WHERE user_id = ?", &[P::I(uid)]).await {
            if let Some(r) = opt_s(&p, "recruited_at") {
                since = Some(r.chars().take(10).collect());
                basis = "Ngày tuyển dụng";
            }
        }
    }
    let Some(since) = since.filter(|s| is_date(s)) else { return json!({"since": null, "text": null}) };
    let (ay, am, ad) = parse_ymd(&since).unwrap_or((0, 1, 1));
    let (by, bm, bd) = parse_ymd(&today_str()).unwrap_or((0, 1, 1));
    if day_num(&since) > day_num(&today_str()) {
        return json!({"since": since, "years": 0, "months": 0, "text": format!("Bắt đầu từ {}", fmt_d(&since)), "basis": basis});
    }
    let mut months = (by - ay) * 12 + (bm - am);
    if bd < ad {
        months -= 1;
    }
    let (years, rest) = (months / 12, months % 12);
    let text = if years > 0 { format!("{years} năm{}", if rest > 0 { format!(" {rest} tháng") } else { String::new() }) } else if rest > 0 { format!("{rest} tháng") } else { "Dưới 1 tháng".to_string() };
    json!({"since": since, "years": years, "months": rest, "total_months": months, "text": text, "basis": basis})
}

/// Thẻ người (quản lý trực tiếp / phụ trách phòng / lãnh đạo): dựng theo DANH SÁCH TRƯỜNG, không trả cờ thô.
/// Điện thoại, thư điện tử tôn trọng lựa chọn ẩn của từng người — cùng quy tắc với danh bạ `/api/directory/users`:
/// cờ bật thì giá trị là `null` kèm `phone_hidden` / `email_hidden`, trừ khi là chính mình hoặc người xem được xem tất cả.
fn person_card(row: &Value, viewer_id: i64, see_all: bool) -> Value {
    let open = see_all || i_of(row, "id") == viewer_id;
    let g = |k: &str| row.get(k).cloned().unwrap_or(Value::Null);
    let mut o = serde_json::Map::new();
    for k in ["id", "full_name", "title", "phone", "email", "avatar_color", "position_name"] {
        o.insert(k.into(), g(k));
    }
    if i_of(row, "hide_phone") != 0 && !open {
        o.insert("phone".into(), Value::Null);
        o.insert("phone_hidden".into(), json!(true));
    }
    if i_of(row, "hide_email") != 0 && !open {
        o.insert("email".into(), Value::Null);
        o.insert("email_hidden".into(), json!(true));
    }
    Value::Object(o)
}

/// Người xem được thấy điện thoại/thư đã ẩn? Khớp danh bạ Node: có `admin.users.view` và KHÔNG phải tài khoản khách.
async fn sees_hidden_contacts(db: &SqlitePool, user: &User) -> bool {
    if !user.can("admin.users.view") {
        return false;
    }
    let guest = q1(db, "SELECT COALESCE(account_type, 'staff') AS account_type FROM users WHERE id = ?", &[P::I(user.id)]).await.ok().flatten().map_or(false, |r| s_of(&r, "account_type") == "guest");
    !guest
}

async fn person(db: &SqlitePool, id: Option<i64>, viewer_id: i64, see_all: bool) -> Value {
    let Some(id) = id.filter(|i| *i > 0) else { return Value::Null };
    q1(db, "SELECT u.id, u.full_name, u.title, u.phone, u.email, u.avatar_color, u.hide_phone, u.hide_email, p.name AS position_name FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ? AND u.deleted_at IS NULL", &[P::I(id)])
        .await
        .ok()
        .flatten()
        .map_or(Value::Null, |r| person_card(&r, viewer_id, see_all))
}

async fn profile(db: &SqlitePool, user: &User) -> DbR<Value> {
    let mut u = q1(db, "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.employee_code, u.gender, u.birth_date, u.joined_at, u.title, u.department_id, u.job_group, u.avatar_color, u.manager_id, \
                        d.name AS department_name, d.kind AS department_kind, d.parent_id AS department_parent_id, d.head_user_id AS dept_head_id, d.leader_user_id AS dept_leader_id, p.name AS position_name \
                        FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?", &[P::I(user.id)])
        .await?
        .unwrap_or(json!({}));
    let active = |id: i64| async move { qn(db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(id)]).await.unwrap_or(0) > 0 };
    let declared = i_of(&u, "manager_id");
    let head = i_of(&u, "dept_head_id");
    let leader = i_of(&u, "dept_leader_id");
    // Quản lý trực tiếp: người được khai báo → trưởng phòng (không phải chính mình) → lãnh đạo phụ trách.
    let mut manager_id = None;
    let mut is_declared = false;
    if declared > 0 && declared != user.id && active(declared).await {
        manager_id = Some(declared);
        is_declared = true;
    } else if head > 0 && head != user.id && active(head).await {
        manager_id = Some(head);
    } else if leader > 0 && leader != user.id && active(leader).await {
        manager_id = Some(leader);
    }
    let parent_name = match i_of(&u, "department_parent_id") {
        0 => None,
        pid => q1(db, "SELECT name, kind FROM departments WHERE id = ?", &[P::I(pid)]).await?.filter(|p| s_of(p, "kind") != "board").map(|p| s_of(&p, "name")),
    };
    let colleagues = match user.department_id {
        Some(d) => qn(db, "SELECT COUNT(*) FROM users WHERE department_id = ? AND status = 'active' AND deleted_at IS NULL AND id <> ?", &[P::I(d), P::I(user.id)]).await?,
        None => 0,
    };
    let roles: Vec<String> = qa(db, "SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.name", &[P::I(user.id)]).await?.iter().map(|r| s_of(r, "name")).collect();
    let hrm = table_exists(db, "hrm_profiles").await || table_exists(db, "hrm_contracts").await;
    let see_all = sees_hidden_contacts(db, user).await;
    let m = person(db, manager_id, user.id, see_all).await;
    let dept_head = if head > 0 && Some(head) != manager_id && head != user.id { person(db, Some(head), user.id, see_all).await } else { Value::Null };
    let leader_p = if leader > 0 && leader != user.id && Some(leader) != manager_id && leader != head { person(db, Some(leader), user.id, see_all).await } else { Value::Null };
    if let Some(o) = u.as_object_mut() {
        o.remove("dept_head_id");
        o.remove("dept_leader_id");
        o.insert("parent_department_name".into(), json!(parent_name));
        o.insert("roles".into(), json!(roles));
        o.insert("manager".into(), m);
        o.insert("manager_is_declared".into(), json!(is_declared));
        o.insert("dept_head".into(), dept_head);
        o.insert("leader".into(), leader_p);
        o.insert("direct_reports".into(), json!(user.direct_report_ids.len()));
        o.insert("colleagues".into(), json!(colleagues));
        o.insert("seniority".into(), seniority(db, user.id).await);
        o.insert("links".into(), json!({"profile": "/profile", "hrm": if hrm { json!(format!("/hrm/{}", user.id)) } else { Value::Null }, "directory": "/directory"}));
    }
    Ok(u)
}

// ── Phạm vi xem bài bảng tin (khớp `visibleWhere` của module news) ─────────────────────────────
async fn has_column(db: &SqlitePool, table: &str, col: &str) -> bool {
    qn(db, "SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = ?", &[P::S(table.into()), P::S(col.into())]).await.unwrap_or(0) > 0
}
/// Điều kiện SQL (bí danh `p`) cho bài đã phát hành mà người này xem được, kèm tham số.
async fn news_visible(db: &SqlitePool, user: &User) -> DbR<(String, Vec<P>)> {
    let mut ps = vec![P::S(now_str())];
    let chan = has_column(db, "news_posts", "channel_id").await && all_tables(db, &["news_channels", "news_channel_members"]).await;
    let chan_cond = "(p.channel_id IS NOT NULL AND (p.author_id = ? OR EXISTS (SELECT 1 FROM news_channel_members cm JOIN news_channels ch ON ch.id = cm.channel_id AND ch.deleted_at IS NULL WHERE cm.channel_id = p.channel_id AND cm.user_id = ?)))";
    let base = "p.status = 'published' AND p.publish_at <= ?";
    let me = P::I(user.id);
    if user.is_admin || user.can(crate::news::PERM_MANAGE) {
        if !chan {
            return Ok((base.to_string(), ps));
        }
        ps.extend([me.clone(), me]);
        return Ok((format!("{base} AND (p.channel_id IS NULL OR {chan_cond})"), ps));
    }
    let mut any = vec!["p.audience = 'all'".to_string(), "p.author_id = ?".to_string()];
    ps.push(me.clone());
    let depts = crate::news::NewsService::new(db.clone()).audience_dept_ids(user).await?;
    if !depts.is_empty() && table_exists(db, "news_post_depts").await {
        any.push(format!("EXISTS (SELECT 1 FROM news_post_depts pd WHERE pd.post_id = p.id AND pd.department_id IN ({}))", vec!["?"; depts.len()].join(",")));
        ps.extend(depts.into_iter().map(P::I));
    }
    if table_exists(db, "news_post_users").await {
        any.push("EXISTS (SELECT 1 FROM news_post_users pu WHERE pu.post_id = p.id AND pu.user_id = ?)".into());
        ps.push(me.clone());
    }
    if table_exists(db, "news_post_roles").await {
        any.push("EXISTS (SELECT 1 FROM news_post_roles pr JOIN roles ro ON ro.code = pr.role_code JOIN user_roles ur ON ur.role_id = ro.id WHERE pr.post_id = p.id AND ur.user_id = ?)".into());
        ps.push(me.clone());
    }
    let mut cond = format!("({})", any.join(" OR "));
    if chan {
        cond = format!("((p.channel_id IS NULL AND {cond}) OR {chan_cond})");
        ps.extend([me.clone(), me]);
    }
    Ok((format!("{base} AND {cond}"), ps))
}

// ── Khối dự phòng (chỉ đọc, chỉ dữ liệu của chính người dùng) ────────────────────────────────
async fn b_tasks(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["tasks"]).await {
        return Ok(None);
    }
    let (n, week) = (now_str(), format!("{} 23:59:59", add_days(&today_str(), 7)));
    let base = "FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')";
    let u = P::I(user.id);
    let open = qn(db, &format!("SELECT COUNT(*) {base}"), &[u.clone()]).await?;
    let overdue = qn(db, &format!("SELECT COUNT(*) {base} AND due_date < ?"), &[u.clone(), P::S(n.clone())]).await?;
    let soon = qn(db, &format!("SELECT COUNT(*) {base} AND due_date >= ? AND due_date <= ?"), &[u.clone(), P::S(n.clone()), P::S(week)]).await?;
    let review = qn(db, "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND assignee_id <> ? AND status = 'review'", &[u.clone(), u.clone()]).await?;
    let rows = qa(db, &format!("SELECT id, title, due_date, status {base} ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date LIMIT 6"), &[u]).await?;
    let mut items = vec![
        it("Việc tôi chủ trì đang thực hiện", open, Some("/tasks?scope=mine"), None),
        it("Quá hạn", overdue, Some("/tasks?scope=mine&overdue=1"), Some(if overdue > 0 { "red" } else { "green" })),
        it("Đến hạn trong 7 ngày tới", soon, None, if soon > 0 { Some("orange") } else { None }),
    ];
    if review > 0 {
        items.push(it("Kết quả chờ tôi duyệt", review, Some("/tasks?scope=assigned&status=review"), Some("orange")));
    }
    let list = rows.iter().map(|t| {
        let due = s_of(t, "due_date");
        let late = !due.is_empty() && due < n;
        let doing = s_of(t, "status") == "doing";
        li(&s_of(t, "title"), Some(if due.is_empty() { "Không thời hạn".into() } else { format!("Hạn {}", fmt_dt(&due)) }), Some(&format!("/tasks/{}", i_of(t, "id"))),
           Some(if late { "Quá hạn" } else if doing { "Đang thực hiện" } else { "Chưa thực hiện" }), if late { "red" } else if doing { "blue" } else { "gray" })
    }).collect();
    Ok(Some(Blk { key: "tasks", module: "tasks", title: "Việc cần làm".into(), icon: "check-square", link: Some("/tasks?scope=mine"), order: 5, items, list, note: None, empty: Some("Không có việc đang mở") }.json()))
}

async fn b_news(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["news_posts", "news_reads"]).await {
        return Ok(None);
    }
    let (vis, vp) = news_visible(db, user).await?;
    let mut ps = vec![P::I(user.id)];
    ps.extend(vp);
    ps.push(P::I(user.id));
    let rows = qa(db, &format!("SELECT p.id, p.title, p.publish_at, p.important, r.read_at, r.confirmed_at FROM news_posts p LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ? \
                       WHERE p.deleted_at IS NULL AND {vis} AND p.author_id <> ? AND p.type IN ('announcement','post') \
                         AND ((p.important = 1 AND r.confirmed_at IS NULL) OR r.read_at IS NULL) ORDER BY p.important DESC, p.publish_at DESC LIMIT 40"), &ps).await?;
    let important: Vec<&Value> = rows.iter().filter(|p| i_of(p, "important") == 1 && s_of(p, "confirmed_at").is_empty()).collect();
    let unread = rows.iter().filter(|p| s_of(p, "read_at").is_empty()).count();
    let mut shown: Vec<&Value> = important.clone();
    shown.extend(rows.iter().filter(|p| !important.iter().any(|x| std::ptr::eq(*x, *p))));
    let list = shown.iter().take(6).map(|p| {
        let need = i_of(p, "important") == 1 && s_of(p, "confirmed_at").is_empty();
        li(&s_of(p, "title"), Some(fmt_dt(&s_of(p, "publish_at"))), Some(&format!("/news/{}", i_of(p, "id"))), Some(if need { "Cần xác nhận" } else { "Chưa đọc" }), if need { "red" } else { "blue" })
    }).collect();
    let items = vec![
        it("Thông báo quan trọng chưa xác nhận đã đọc", important.len(), Some("/news?tab=feed&unconfirmed=1"), Some(if important.is_empty() { "green" } else { "red" })),
        it("Bài viết chưa đọc", if unread >= 40 { "40+".to_string() } else { unread.to_string() }, Some("/news"), None),
    ];
    Ok(Some(Blk { key: "news", module: "news", title: "Thông báo, chính sách cần đọc".into(), icon: "rss", link: Some("/news"), order: 8, items, list, note: None, empty: Some("Đã đọc hết thông báo") }.json()))
}

async fn b_docs(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["doc_incoming", "doc_incoming_assignees"]).await {
        return Ok(None);
    }
    let rows = qa(db, "SELECT d.id, d.symbol, d.summary, d.issuer, d.due_date, d.status, a.role, a.read_at FROM doc_incoming_assignees a JOIN doc_incoming d ON d.id = a.doc_id \
                       WHERE a.user_id = ? AND d.deleted_at IS NULL AND (a.read_at IS NULL OR (a.role IN ('main','handler') AND d.status IN ('pending_direction','processing'))) \
                       GROUP BY d.id ORDER BY CASE WHEN a.read_at IS NULL THEN 0 ELSE 1 END, COALESCE(d.due_date, '9999'), d.id DESC LIMIT 30", &[P::I(user.id)]).await?;
    let mk = |items, list| Blk { key: "docs", module: "docs", title: "Văn bản cần đọc, xử lý".into(), icon: "file-text", link: Some("/docs"), order: 9, items, list, note: None, empty: Some("Không có văn bản đến chờ bạn đọc hoặc xử lý") }.json();
    if rows.is_empty() {
        return Ok(Some(mk(vec![], vec![])));
    }
    let unread = rows.iter().filter(|r| s_of(r, "read_at").is_empty()).count();
    let handling = rows.iter().filter(|r| ["main", "handler"].contains(&s_of(r, "role").as_str()) && ["pending_direction", "processing"].contains(&s_of(r, "status").as_str())).count();
    let role = |r: &str| match r { "main" => "Chủ trì", "collab" => "Phối hợp", "handler" => "Giải quyết", "info" => "Để biết", x => x }.to_string();
    let list = rows.iter().take(6).map(|d| {
        let read = !s_of(d, "read_at").is_empty();
        let sym = s_of(d, "symbol");
        let due = s_of(d, "due_date");
        li(&s_of(d, "summary"), Some(format!("{}{}{}{}", sym, if sym.is_empty() { "" } else { ", " }, s_of(d, "issuer"), if due.is_empty() { String::new() } else { format!(", hạn {}", fmt_d(&due)) })),
           Some(&format!("/docs/incoming/{}", i_of(d, "id"))), Some(&if read { role(&s_of(d, "role")) } else { "Chưa đọc".into() }), if read { "blue" } else { "orange" })
    }).collect();
    Ok(Some(mk(vec![it("Văn bản đến chưa đọc", unread, None, if unread > 0 { Some("orange") } else { None }), it("Văn bản tôi chủ trì, giải quyết đang xử lý", handling, None, None)], list)))
}

async fn b_hrm(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["hrm_contracts"]).await {
        return Ok(None);
    }
    let c = q1(db, "SELECT * FROM hrm_contracts WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC, id DESC LIMIT 1", &[P::I(user.id)]).await?;
    let mut items = vec![];
    if let Some(c) = c {
        let no = s_of(&c, "contract_no");
        let ty = s_of(&c, "contract_type");
        let name = [ty, if no.is_empty() { String::new() } else { format!("số {no}") }].iter().filter(|x| !x.is_empty()).cloned().collect::<Vec<_>>().join(" ");
        items.push(it("Hợp đồng hiện tại", if name.is_empty() { "Có".to_string() } else { name }, None, None));
        let (st, en) = (s_of(&c, "start_date"), s_of(&c, "end_date"));
        let from = if st.is_empty() { "…".to_string() } else { fmt_d(&st) };
        items.push(it("Hiệu lực", if en.is_empty() { format!("Từ {from}, không xác định thời hạn") } else { format!("{from} đến {}", fmt_d(&en)) }, None, None));
        if !en.is_empty() {
            let left = days_to(&en);
            items.push(it(if left >= 0 { "Thời hạn còn lại" } else { "Đã hết hạn" }, if left >= 0 { format!("{left} ngày") } else { format!("{} ngày trước", -left) }, None,
                if left < 0 { Some("red") } else if left <= 30 { Some("orange") } else { None }));
        }
    } else {
        items.push(it("Hợp đồng hiện tại", "Chưa cập nhật", None, None));
    }
    if table_exists(db, "hrm_profiles").await {
        if let Some(p) = q1(db, "SELECT staff_type, rank_title, job_position, step_date, grade_group, raise_cycle_months, raise_delay_months, salary_step FROM hrm_profiles WHERE user_id = ?", &[P::I(user.id)]).await? {
            let st = s_of(&p, "staff_type");
            if !st.is_empty() {
                items.push(it("Loại nhân sự", match st.as_str() { "vien_chuc" => "Viên chức", "hdld" => "Hợp đồng lao động", "hd111" => "Hợp đồng theo NĐ 111/2022/NĐ-CP", x => x }, None, None));
            }
            if let Some(r) = opt_s(&p, "rank_title") {
                items.push(it("Chức danh nghề nghiệp, ngạch", r, None, None));
            }
            if let Some(r) = opt_s(&p, "job_position") {
                items.push(it("Vị trí việc làm", r, None, None));
            }
            if opt_s(&p, "step_date").is_some() {
                let u = q1(db, "SELECT u.job_group, ps.name AS position_name FROM users u LEFT JOIN positions ps ON ps.id = u.position_id WHERE u.id = ?", &[P::I(user.id)]).await?.unwrap_or(json!({}));
                if let Some(d) = crate::hrm::HrmService::new(db.clone()).next_raise_date(&p, &u).await {
                    let tone = (days_to(&d) <= 60).then_some("blue");
                    items.push(it("Kỳ nâng bậc lương dự kiến", fmt_d(&d), None, tone));
                }
            }
        }
    }
    Ok(Some(Blk { key: "hrm", module: "hrm", title: "Hợp đồng, hồ sơ nhân sự".into(), icon: "user-check", link: Some(&format!("/hrm/{}", user.id)), order: 10, items, list: vec![], note: None, empty: None }.json()))
}

async fn b_timeoff(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["to_requests"]).await {
        return Ok(None);
    }
    let td = today_str();
    let year = &td[..4];
    let mut items = vec![];
    if all_tables(db, &["to_allocations", "to_balances"]).await {
        let b = crate::timeoff::balance_of(db, user.id, year.parse().unwrap_or(0)).await;
        let n = |k: &str| f_of(&b, k).unwrap_or(0.0);
        items.push(it(&format!("Phép năm {year} còn lại"), format!("{} ngày", fmt_n(n("remaining"), 1)), Some("/timeoff/balances"), Some(if n("remaining") <= 0.0 { "orange" } else { "green" })));
        let wait = if n("pending") > 0.0 { format!(", chờ duyệt {} ngày", fmt_n(n("pending"), 1)) } else { String::new() };
        items.push(it("Được hưởng, đã nghỉ", format!("{} ngày, đã nghỉ {} ngày{wait}", fmt_n(n("total"), 1), fmt_n(n("used"), 1)), None, None));
    }
    let pending = qn(db, "SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND user_id = ? AND status = 'pending'", &[P::I(user.id)]).await?;
    if pending > 0 {
        items.push(it("Đơn của tôi đang chờ duyệt", pending, Some("/timeoff"), Some("orange")));
    }
    let to_approve = qn(db, "SELECT COUNT(*) FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND approver_id = ?", &[P::I(user.id)]).await?;
    if to_approve > 0 {
        items.push(it("Đơn chờ tôi duyệt", to_approve, Some("/timeoff?scope=approve"), Some("orange")));
    }
    let up = qa(db, "SELECT id, type_name, from_date, to_date, days, status FROM to_requests WHERE deleted_at IS NULL AND user_id = ? AND status IN ('approved','pending') AND to_date >= ? ORDER BY from_date LIMIT 4", &[P::I(user.id), P::S(td)]).await?;
    let list = up.iter().map(|r| {
        let (f, t, d) = (s_of(r, "from_date"), s_of(r, "to_date"), fmt_n(f_of(r, "days").unwrap_or(0.0), 1));
        let ok = s_of(r, "status") == "approved";
        li(&s_of(r, "type_name"), Some(if f == t { format!("Ngày {}, {d} ngày", fmt_d(&f)) } else { format!("{} đến {}, {d} ngày", fmt_d(&f), fmt_d(&t)) }), Some(&format!("/timeoff/{}", i_of(r, "id"))), Some(if ok { "Đã duyệt" } else { "Chờ duyệt" }), if ok { "green" } else { "orange" })
    }).collect();
    Ok(Some(Blk { key: "timeoff", module: "timeoff", title: "Nghỉ phép, công tác".into(), icon: "umbrella", link: Some("/timeoff"), order: 20, items, list, note: None, empty: None }.json()))
}

async fn b_requests(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["req_requests", "req_approvers", "req_steps"]).await {
        return Ok(None);
    }
    let todo = qn(db, "SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.user_id = ? AND a.status = 'pending' \
                       JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending' WHERE r.deleted_at IS NULL AND r.status = 'pending'", &[P::I(user.id)]).await?;
    let mine = qa(db, "SELECT id, title, type_name, status FROM req_requests WHERE deleted_at IS NULL AND requester_id = ? AND status IN ('pending','returned','draft') \
                       ORDER BY CASE status WHEN 'returned' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, id DESC LIMIT 20", &[P::I(user.id)]).await?;
    let cnt = |s: &str| mine.iter().filter(|r| s_of(r, "status") == s).count();
    let (pending, returned, drafts) = (cnt("pending"), cnt("returned"), cnt("draft"));
    let mut items = vec![it("Đề xuất chờ tôi duyệt", todo, Some("/requests?scope=todo"), if todo > 0 { Some("orange") } else { None }), it("Đề xuất của tôi đang chờ duyệt", pending, Some("/requests?scope=mine&status=open"), None)];
    if returned > 0 {
        items.push(it("Bị trả lại, cần bổ sung", returned, Some("/requests?scope=mine&status=open"), Some("red")));
    }
    if drafts > 0 {
        items.push(it("Đề xuất nháp chưa gửi", drafts, Some("/requests?scope=mine"), None));
    }
    let list = mine.iter().filter(|r| s_of(r, "status") != "draft").take(4).map(|r| {
        let (b, c) = match s_of(r, "status").as_str() { "pending" => ("Chờ duyệt", "blue"), "returned" => ("Trả lại bổ sung", "orange"), _ => ("Nháp", "gray") };
        li(&s_of(r, "title"), opt_s(r, "type_name"), Some(&format!("/requests/{}", i_of(r, "id"))), Some(b), c)
    }).collect();
    Ok(Some(Blk { key: "requests", module: "requests", title: "Đề xuất – phê duyệt".into(), icon: "send", link: Some("/requests"), order: 25, items, list, note: None, empty: None }.json()))
}

async fn b_attendance(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["att_punches"]).await {
        return Ok(None);
    }
    let td = today_str();
    let month = &td[..7];
    let t = q1(db, "SELECT MIN(ts) AS first, MAX(ts) AS last, COUNT(*) AS n FROM att_punches WHERE user_id = ? AND deleted_at IS NULL AND substr(ts, 1, 10) = ?", &[P::I(user.id), P::S(td.clone())]).await?.unwrap_or(json!({}));
    let today_txt = if i_of(&t, "n") > 0 {
        let first = s_of(&t, "first");
        format!("Vào {}{}", first.get(11..16).unwrap_or(""), if i_of(&t, "n") > 1 { format!(", ra {}", s_of(&t, "last").get(11..16).unwrap_or("")) } else { String::new() })
    } else { "Chưa chấm công".into() };
    let l = Some("/attendance");
    // Chỉ số tháng lấy từ chính phân hệ chấm công (như Node dùng `attendanceService.monthFor`).
    let (_, m) = crate::attendance::svc::Svc { db: db.clone() }.month_for(user.id, Some(month)).await;
    let n = |k: &str| m.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let cong = |k: &str| fmt_n(n(k), 2);
    let mut items = vec![it("Hôm nay", today_txt, l, None), it("Công thực tế, công chuẩn", format!("{} / {}", cong("units_actual"), cong("units_standard")), l, None)];
    let (under, over) = (n("viol_under30") as i64, n("viol_over30") as i64);
    let viol = under + over;
    let viol_txt = match (viol, over) {
        (0, _) => "Không có".to_string(),
        (_, 0) => format!("{viol} lần"),
        _ => format!("{viol} lần, {over} lần từ 30 phút"),
    };
    items.push(it("Đi muộn, về sớm", viol_txt, None, Some(if over > 0 { "red" } else if viol > 0 { "orange" } else { "green" })));
    if n("units_leave") != 0.0 {
        items.push(it("Nghỉ phép, chế độ", format!("{} công", cong("units_leave")), None, None));
    }
    if n("units_business") != 0.0 {
        items.push(it("Công tác", format!("{} công", cong("units_business")), None, None));
    }
    if n("absent_days") != 0.0 {
        items.push(it("Vắng không lý do", format!("{} ngày", fmt_n(n("absent_days"), 0)), None, Some("red")));
    }
    if n("incomplete") != 0.0 {
        items.push(it("Thiếu lượt chấm", format!("{} ngày", fmt_n(n("incomplete"), 0)), None, Some("orange")));
    }
    if n("ot_hours") != 0.0 || n("ot_hours_pending") != 0.0 {
        let wait = if n("ot_hours_pending") != 0.0 { format!(", chờ duyệt {} giờ", cong("ot_hours_pending")) } else { String::new() };
        items.push(it("Làm thêm giờ", format!("{} giờ{wait}", cong("ot_hours")), None, None));
    }
    Ok(Some(Blk { key: "attendance", module: "attendance", title: format!("Chấm công tháng {}/{}", &month[5..7], &month[..4]), icon: "clock", link: Some("/attendance"), order: 30, items, list: vec![], note: None, empty: None }.json()))
}

async fn b_meetings(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["mt_meetings", "mt_members"]).await {
        return Ok(None);
    }
    let (n, td) = (now_str(), today_str());
    let lim = format!("{} 23:59:59", add_days(&td, 7));
    let rooms = if table_exists(db, "mt_rooms").await { "LEFT JOIN mt_rooms r ON r.id = m.room_id" } else { "" };
    let rname = if rooms.is_empty() { "NULL AS room_name" } else { "r.name AS room_name" };
    let rows = qa(db, &format!("SELECT m.id, m.title, m.start_at, m.end_at, m.location, x.response, {rname} FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ? {rooms} \
                                WHERE m.deleted_at IS NULL AND m.status = 'scheduled' AND x.response <> 'decline' AND m.end_at >= ? AND m.start_at <= ? ORDER BY m.start_at LIMIT 30"),
        &[P::I(user.id), P::S(n), P::S(lim)]).await?;
    let today_n = rows.iter().filter(|m| s_of(m, "start_at")[..10] <= *td && s_of(m, "end_at")[..10] >= *td).count();
    let invites = rows.iter().filter(|m| s_of(m, "response") == "pending").count();
    let mut items = vec![it("Cuộc họp hôm nay", today_n, None, None), it("Trong 7 ngày tới", rows.len(), None, None)];
    if invites > 0 {
        items.push(it("Lời mời chờ phản hồi", invites, Some("/meetings?tab=mine"), Some("orange")));
    }
    let list = rows.iter().take(4).map(|m| {
        let place = opt_s(m, "room_name").or_else(|| opt_s(m, "location"));
        let pend = s_of(m, "response") == "pending";
        li(&s_of(m, "title"), Some(format!("{}{}", fmt_dt(&s_of(m, "start_at")), place.map(|p| format!(", {p}")).unwrap_or_default())), Some(&format!("/meetings/{}", i_of(m, "id"))),
           if pend { Some("Chưa phản hồi") } else if s_of(m, "start_at")[..10] == *td { Some("Hôm nay") } else { None }, if pend { "orange" } else { "blue" })
    }).collect();
    Ok(Some(Blk { key: "meetings", module: "meetings", title: "Lịch họp của tôi".into(), icon: "calendar", link: Some("/meetings?tab=mine"), order: 35, items, list, note: None, empty: Some("Không có lịch họp trong 7 ngày tới") }.json()))
}

async fn b_assets(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["ast_assets"]).await {
        return Ok(None);
    }
    let cols: Vec<String> = qa(db, "SELECT name FROM pragma_table_info('ast_assets')", &[]).await?.iter().map(|c| s_of(c, "name")).collect();
    if !cols.iter().any(|c| c == "holder_id") {
        return Ok(None);
    }
    let has = |c: &str| cols.iter().any(|x| x == c);
    let rows = qa(db, &format!("SELECT id, {}, name, {} FROM ast_assets WHERE holder_id = ? {} {} ORDER BY id LIMIT 200",
        if has("code") { "code" } else { "'' AS code" }, if has("status") { "status" } else { "'' AS status" }, if has("deleted_at") { "AND deleted_at IS NULL" } else { "" },
        if has("status") { "AND status IN ('in_use','unused','broken','repairing','pending_disposal')" } else { "" }), &[P::I(user.id)]).await?;
    let broken = rows.iter().filter(|a| ["broken", "repairing"].contains(&s_of(a, "status").as_str())).count();
    let mut items = vec![it("Số tài sản, công cụ đang giữ", rows.len(), Some("/assets/mine"), None)];
    if broken > 0 {
        items.push(it("Hỏng, đang sửa chữa", broken, None, Some("orange")));
    }
    let list = rows.iter().take(6).map(|a| {
        let st = s_of(a, "status");
        let code = s_of(a, "code");
        let label = match st.as_str() { "in_use" => Some("Đang sử dụng"), "unused" => Some("Chưa sử dụng"), "broken" => Some("Hỏng"), "repairing" => Some("Đang sửa chữa"), "pending_disposal" => Some("Chờ thanh lý"), _ => None };
        li(&format!("{}{}", if code.is_empty() { String::new() } else { format!("{code} – ") }, s_of(a, "name")), None, Some(&format!("/assets/{}", i_of(a, "id"))), label, if ["broken", "repairing"].contains(&st.as_str()) { "orange" } else { "gray" })
    }).collect();
    Ok(Some(Blk { key: "assets", module: "assets", title: "Tài sản đang giữ".into(), icon: "archive", link: Some("/assets/mine"), order: 40, items, list, note: None, empty: Some("Bạn chưa được bàn giao tài sản nào") }.json()))
}

async fn b_kpi(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["kpi_evaluations", "kpi_periods"]).await {
        return Ok(None);
    }
    let rank = |r: &str| match r { "HTXS" => ("Hoàn thành xuất sắc nhiệm vụ", Some("green")), "HTT" => ("Hoàn thành tốt nhiệm vụ", Some("blue")), "HT" => ("Hoàn thành nhiệm vụ", Some("orange")), "KHT" => ("Không hoàn thành nhiệm vụ", Some("red")), _ => ("", None) };
    let phong = platform_core::cau_hinh::phong_hc(db).await;
    let mut items = vec![];
    let last = q1(db, "SELECT e.id, e.final_rank, e.official_score, p.name AS period_name FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id \
                       WHERE e.user_id = ? AND e.deleted_at IS NULL AND p.deleted_at IS NULL AND e.status = 'approved' ORDER BY p.year DESC, COALESCE(p.month, 0) DESC, p.id DESC LIMIT 1", &[P::I(user.id)]).await?;
    if let Some(l) = last {
        let fr = s_of(&l, "final_rank");
        let (lab, tone) = rank(&fr);
        items.push(it(&format!("Kết quả {}", s_of(&l, "period_name")), if lab.is_empty() { if fr.is_empty() { "Đã phê duyệt".to_string() } else { fr.clone() } } else { lab.to_string() }, Some(&format!("/kpi/evaluations/{}", i_of(&l, "id"))), tone));
        if let Some(sc) = f_of(&l, "official_score") {
            items.push(it("Điểm chính thức", fmt_n(sc, 2), None, None));
        }
    } else {
        items.push(it("Kết quả gần nhất", "Chưa có kỳ được phê duyệt", None, None));
    }
    if table_exists(db, "kpi_quarter_results").await {
        let qr = q1(db, "SELECT q.final_rank, p.name AS period_name FROM kpi_quarter_results q JOIN kpi_periods p ON p.id = q.period_id \
                          WHERE q.user_id = ? AND p.deleted_at IS NULL AND p.approved_at IS NOT NULL ORDER BY p.year DESC, p.quarter DESC LIMIT 1", &[P::I(user.id)]).await?;
        if let Some(x) = qr {
            let fr = s_of(&x, "final_rank");
            let (lab, tone) = rank(&fr);
            items.push(it(&format!("Xếp loại {}", s_of(&x, "period_name")), if lab.is_empty() { fr.clone() } else { lab.to_string() }, None, tone));
        }
    }
    let cur = q1(db, "SELECT e.id, e.status, p.name AS period_name, p.deadline FROM kpi_evaluations e JOIN kpi_periods p ON p.id = e.period_id \
                      WHERE e.user_id = ? AND e.deleted_at IS NULL AND p.deleted_at IS NULL AND p.status = 'open' AND e.status <> 'approved' ORDER BY p.year DESC, COALESCE(p.month, 0) DESC LIMIT 1", &[P::I(user.id)]).await?;
    if let Some(c) = cur {
        let draft = s_of(&c, "status") == "draft";
        let dl = s_of(&c, "deadline");
        items.push(it(&format!("Phiếu {}", s_of(&c, "period_name")), if draft { format!("Chưa nộp{}", if dl.is_empty() { String::new() } else { format!(", hạn {}", fmt_d(&dl)) }) } else { match s_of(&c, "status").as_str() {
                "submitted" => "Chờ trưởng phòng nhận xét".to_string(),
                "dept_reviewed" => format!("Chờ {phong} rà soát, tổng hợp"),
                "hr_reviewed" => "Chờ Giám đốc phê duyệt".to_string(),
                x => x.to_string(),
            } },
            Some(&format!("/kpi/evaluations/{}", i_of(&c, "id"))), if draft { Some("orange") } else { None }));
    }
    Ok(Some(Blk { key: "kpi", module: "kpi", title: "Đánh giá xếp loại".into(), icon: "award", link: Some("/kpi"), order: 50, items, list: vec![], note: None, empty: None }.json()))
}

async fn b_goals(db: &SqlitePool, user: &User) -> DbR<Option<Value>> {
    if !all_tables(db, &["gl_goals", "gl_periods"]).await {
        return Ok(None);
    }
    let rows = qa(db, "SELECT g.id, g.title, g.progress, p.end_date AS due_date FROM gl_goals g LEFT JOIN gl_periods p ON p.id = g.period_id WHERE g.owner_id = ? AND g.deleted_at IS NULL AND COALESCE(g.status, '') NOT IN ('done','completed','cancelled','canceled','closed','archived','achieved','failed') ORDER BY g.id DESC LIMIT 20", &[P::I(user.id)]).await?;
    let items = vec![it("Mục tiêu đang thực hiện", rows.len(), Some("/goals"), None)];
    let list = rows.iter().take(5).map(|x| {
        let due = s_of(x, "due_date");
        li(&s_of(x, "title"), if due.is_empty() { None } else { Some(format!("Hạn {}", fmt_d(&due))) }, Some(&format!("/goals/{}", i_of(x, "id"))), f_of(x, "progress").map(|p| format!("{}%", p.round() as i64)).as_deref(), "blue")
    }).collect();
    Ok(Some(Blk { key: "goals", module: "goals", title: "Mục tiêu đang theo đuổi".into(), icon: "target", link: Some("/goals"), order: 55, items, list, note: None, empty: Some("Chưa có mục tiêu đang thực hiện") }.json()))
}

async fn home_blocks(db: &SqlitePool, user: &User) -> Vec<Value> {
    macro_rules! run {
        ($f:ident, $key:expr, $title:expr, $icon:expr) => {
            match $f(db, user).await {
                Ok(Some(b)) => Some(b),
                Ok(None) => None,
                Err(e) => {
                    tracing::error!("portal: khối {}: {e}", $key);
                    Some(error_block($key, $title, $icon))
                }
            }
        };
    }
    let mut blocks: Vec<Value> = [
        run!(b_tasks, "tasks", "Việc cần làm", "check-square"),
        run!(b_news, "news", "Thông báo, chính sách cần đọc", "rss"),
        run!(b_docs, "docs", "Văn bản cần đọc, xử lý", "file-text"),
        run!(b_hrm, "hrm", "Hợp đồng, hồ sơ nhân sự", "user-check"),
        run!(b_timeoff, "timeoff", "Nghỉ phép, công tác", "umbrella"),
        run!(b_requests, "requests", "Đề xuất – phê duyệt", "send"),
        run!(b_attendance, "attendance", "Chấm công tháng này", "clock"),
        run!(b_meetings, "meetings", "Lịch họp của tôi", "calendar"),
        run!(b_assets, "assets", "Tài sản đang giữ", "archive"),
        run!(b_kpi, "kpi", "Đánh giá xếp loại", "award"),
        run!(b_goals, "goals", "Mục tiêu đang theo đuổi", "target"),
        // Khối do chính phân hệ khai báo (bản Rust của `module.portal`).
        run!(hooks_booking, "booking", "Đặt lịch tài nguyên", "car"),
        run!(hooks_onboarding, "onboarding", "Hội nhập – nghỉ việc", "clipboard"),
        run!(hooks_payroll, "payroll", "Lương", "briefcase"),
        run!(hooks_recruit, "recruit", "Tuyển dụng", "user-check"),
        run!(hooks_training, "training", "Đào tạo – Bồi dưỡng", "book"),
    ].into_iter().flatten().collect();
    blocks.sort_by(|a, b| i_of(a, "order").cmp(&i_of(b, "order")).then_with(|| s_of(a, "title").cmp(&s_of(b, "title"))));
    blocks
}

// ── Lịch của tôi ──────────────────────────────────────────────────────────────────────────────
const SOURCES: [(&str, &str, &[&str]); 6] = [
    ("tasks", "Hạn công việc", &["tasks"]),
    ("meetings", "Cuộc họp", &["mt_meetings", "mt_members"]),
    ("timeoff", "Nghỉ phép, công tác", &["to_requests"]),
    ("booking", "Đặt xe, thiết bị", &["bk_bookings"]),
    ("news", "Sự kiện bảng tin", &["news_events", "news_posts"]),
    ("esign", "Hạn ký điện tử", &["esign_docs", "esign_signers"]),
];
fn has_time(s: &str) -> bool {
    s.len() > 10 && !(s.ends_with(" 00:00") || s.ends_with(" 00:00:00"))
}
fn ev(uid: String, source: &str, title: String, start: &str, end: &str, all_day: bool, location: Option<String>, link: String, badge: Option<&str>) -> Value {
    json!({"uid": uid, "source": source, "title": title, "start": start, "end": end, "all_day": all_day, "location": location, "link": link, "badge": badge})
}

async fn build_source(db: &SqlitePool, key: &str, uid: i64, from: &str, to: &str) -> DbR<Vec<Value>> {
    let (me, to_end, from_start) = (P::I(uid), format!("{to} 23:59:59"), format!("{from} 00:00:00"));
    Ok(match key {
        "tasks" => {
            let part = table_exists(db, "task_participants").await;
            let sql = format!("SELECT t.id, t.title, t.priority, t.due_date FROM tasks t WHERE t.deleted_at IS NULL AND t.status IN ('todo','doing','review') AND t.due_date IS NOT NULL AND t.due_date BETWEEN ? AND ? \
                               AND (t.assignee_id = ?{}) ORDER BY t.due_date LIMIT 500", if part { " OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = ?)" } else { "" });
            let mut ps = vec![P::S(from.into()), P::S(to_end), me.clone()];
            if part { ps.push(me); }
            qa(db, &sql, &ps).await?.iter().map(|t| {
                let due = s_of(t, "due_date");
                let hot = ["urgent", "high"].contains(&s_of(t, "priority").as_str());
                ev(format!("task-{}", i_of(t, "id")), "tasks", format!("Hạn: {}", s_of(t, "title")), &due, &due, !has_time(&due), None, format!("/tasks/{}", i_of(t, "id")), if hot { Some("Ưu tiên cao") } else { None })
            }).collect()
        }
        "meetings" => {
            let rooms = table_exists(db, "mt_rooms").await;
            let all_staff = if guest_modules(db, uid).await.is_some() { "" } else { " OR m.all_staff = 1" };
            let sql = format!("SELECT m.id, m.title, m.start_at, m.end_at, m.location{} FROM mt_meetings m {} WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.start_at <= ? AND m.end_at >= ? \
                               AND (EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ?) OR m.chair_id = ? OR m.secretary_id = ? OR m.created_by = ?{all_staff}) ORDER BY m.start_at LIMIT 500",
                if rooms { ", rm.name AS room_name" } else { "" }, if rooms { "LEFT JOIN mt_rooms rm ON rm.id = m.room_id" } else { "" });
            qa(db, &sql, &[P::S(to_end), P::S(from_start), me.clone(), me.clone(), me.clone(), me]).await?.iter().map(|m| {
                ev(format!("meeting-{}", i_of(m, "id")), "meetings", s_of(m, "title"), &s_of(m, "start_at"), &s_of(m, "end_at"), false, opt_s(m, "room_name").or_else(|| opt_s(m, "location")), format!("/meetings/{}", i_of(m, "id")), None)
            }).collect()
        }
        "timeoff" => qa(db, "SELECT id, type_name, kind, from_date, from_part, to_date, to_part, status, location FROM to_requests WHERE user_id = ? AND deleted_at IS NULL AND status IN ('approved','pending') AND from_date <= ? AND to_date >= ? ORDER BY from_date LIMIT 300",
            &[me, P::S(to.into()), P::S(from.into())]).await?.iter().map(|r| {
            let (f, t) = (s_of(r, "from_date"), s_of(r, "to_date"));
            let part = if f == t { match s_of(r, "from_part").as_str() { "morning" => " (buổi sáng)", "afternoon" => " (buổi chiều)", _ => "" } } else { "" };
            let pend = s_of(r, "status") == "pending";
            ev(format!("timeoff-{}", i_of(r, "id")), "timeoff", format!("{}{}{}", s_of(r, "type_name"), part, if pend { " (chờ duyệt)" } else { "" }), &f, &t, true,
               if s_of(r, "kind") == "business" { opt_s(r, "location") } else { None }, format!("/timeoff/{}", i_of(r, "id")), if pend { Some("Chờ duyệt") } else { None })
        }).collect(),
        "booking" => {
            let part = table_exists(db, "bk_participants").await;
            let res = table_exists(db, "bk_resources").await;
            let sql = format!("SELECT b.id, b.title, b.start_at, b.end_at, b.status, b.destination, b.resource_kind{} FROM bk_bookings b {} WHERE b.deleted_at IS NULL AND b.status IN ('pending','approved') AND b.start_at <= ? AND b.end_at >= ? \
                               AND (b.requester_id = ?{}) ORDER BY b.start_at LIMIT 300", if res { ", r.name AS resource_name" } else { "" }, if res { "LEFT JOIN bk_resources r ON r.id = b.resource_id" } else { "" },
                if part { " OR EXISTS (SELECT 1 FROM bk_participants p WHERE p.booking_id = b.id AND p.user_id = ?)" } else { "" });
            let mut ps = vec![P::S(to_end), P::S(from_start), me.clone()];
            if part { ps.push(me); }
            qa(db, &sql, &ps).await?.iter().map(|b| {
                let pend = s_of(b, "status") == "pending";
                let rn = s_of(b, "resource_name");
                ev(format!("booking-{}", i_of(b, "id")), "booking", format!("{}{}: {}{}", if s_of(b, "resource_kind") == "vehicle" { "Đi xe" } else { "Mượn thiết bị" }, if rn.is_empty() { String::new() } else { format!(" {rn}") }, s_of(b, "title"), if pend { " (chờ duyệt)" } else { "" }),
                   &s_of(b, "start_at"), &s_of(b, "end_at"), false, opt_s(b, "destination"), format!("/booking/{}", i_of(b, "id")), if pend { Some("Chờ duyệt") } else { None })
            }).collect()
        }
        "news" => {
            let Some(user) = platform_core::rbac::load_user(db, uid).await? else { return Ok(vec![]) };
            let (vis, vp) = news_visible(db, &user).await?;
            let mut ps = vec![P::S(from_start), P::S(to_end)];
            ps.extend(vp);
            qa(db, &format!("SELECT e.post_id, e.start_at, e.end_at, e.location, p.title FROM news_events e JOIN news_posts p ON p.id = e.post_id WHERE e.deleted_at IS NULL AND e.cancelled_at IS NULL AND p.deleted_at IS NULL \
                          AND e.start_at BETWEEN ? AND ? AND {vis} ORDER BY e.start_at LIMIT 300"), &ps).await?.iter().map(|e| {
            let st = s_of(e, "start_at");
            let en = opt_s(e, "end_at").unwrap_or_else(|| st.clone());
            ev(format!("news-{}", i_of(e, "post_id")), "news", s_of(e, "title"), &st, &en, !has_time(&st), opt_s(e, "location"), format!("/news/{}", i_of(e, "post_id")), None)
            }).collect()
        }
        "esign" => qa(db, "SELECT d.id, d.title, d.due_date, s.status FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id WHERE s.user_id = ? AND s.status IN ('pending','waiting') AND d.status = 'pending' AND d.deleted_at IS NULL \
                           AND d.due_date IS NOT NULL AND d.due_date BETWEEN ? AND ? ORDER BY d.due_date LIMIT 300", &[me, P::S(from.into()), P::S(to_end)]).await?.iter().map(|d| {
            let due = s_of(d, "due_date");
            ev(format!("esign-{}", i_of(d, "id")), "esign", format!("Hạn ký: {}", s_of(d, "title")), &due, &due, !has_time(&due), None, format!("/esign/{}", i_of(d, "id")), if s_of(d, "status") == "pending" { Some("Đến lượt ký") } else { None })
        }).collect(),
        _ => vec![],
    })
}

/// Phân hệ tài khoản khách KHÔNG BAO GIỜ được dùng (khớp `GUEST_BLOCKED_MODULES` của `rbac.js`).
const GUEST_BLOCKED: [&str; 11] = ["admin", "hrm", "payroll", "kpi", "dashboard", "attendance", "onboarding", "delegation", "recruit", "training", "automation"];
/// Tài khoản hết hạn: so theo NGÀY như Node (ngày hết hạn vẫn còn dùng được).
fn is_expired(expires_at: &str) -> bool {
    expires_at.get(..10).map_or(false, |d| d < today_str().as_str())
}
/// Lớp per-request của cổng, khớp cổng chung của Node (`auth.js`): tài khoản hết hạn → 401, khách chưa được cấp
/// phân hệ `portal` → 403, chưa đổi mật khẩu lần đầu → 403.
async fn gate(db: &SqlitePool, uid: i64) -> Result<(), Response> {
    let u = q1(db, "SELECT expires_at, must_change_password FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(uid)])
        .await
        .map_err(server_err)?
        .ok_or_else(|| fail(StatusCode::UNAUTHORIZED, "chưa đăng nhập"))?;
    if is_expired(&s_of(&u, "expires_at")) {
        return Err(fail(StatusCode::UNAUTHORIZED, "Tài khoản đã hết hạn"));
    }
    let deny = |msg: &str, code: &str| (StatusCode::FORBIDDEN, Json(json!({"error": msg, "details": {"code": code}}))).into_response();
    if guest_modules(db, uid).await.map_or(false, |g| !g.iter().any(|m| m == "portal")) {
        return Err(deny("Tài khoản khách không được dùng chức năng này", "GUEST_FORBIDDEN"));
    }
    if i_of(&u, "must_change_password") != 0 {
        return Err(deny("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống", "MUST_CHANGE_PASSWORD"));
    }
    Ok(())
}

/// Tài khoản khách: Some(danh sách phân hệ được cấp) — người thường: None.
async fn guest_modules(db: &SqlitePool, uid: i64) -> Option<Vec<String>> {
    let u = q1(db, "SELECT account_type, allowed_modules FROM users WHERE id = ?", &[P::I(uid)]).await.ok().flatten()?;
    if s_of(&u, "account_type") != "guest" {
        return None;
    }
    let mut list = serde_json::from_str::<Vec<String>>(&s_of(&u, "allowed_modules")).unwrap_or_default();
    list.retain(|m| !GUEST_BLOCKED.contains(&m.as_str()));
    Some(list)
}

async fn cal_items(db: &SqlitePool, uid: i64, from: &str, to: &str, only: Option<&[String]>) -> (Vec<Value>, Vec<Value>) {
    let guest = guest_modules(db, uid).await;
    let (mut out, mut sources) = (vec![], vec![]);
    for (key, label, tables) in SOURCES {
        let module_ok = guest.as_ref().map_or(true, |g| g.iter().any(|m| m == key));
        let available = module_ok && all_tables(db, tables).await;
        let mut info = json!({"key": key, "label": label, "available": available, "count": 0});
        if available && only.map_or(true, |o| o.iter().any(|k| k == key)) {
            match build_source(db, key, uid, from, to).await {
                Ok(list) => {
                    info["count"] = json!(list.len());
                    out.extend(list);
                }
                Err(e) => {
                    tracing::error!("portal/calendar {key}: {e}");
                    info["error"] = json!("Không đọc được dữ liệu của phân hệ này");
                }
            }
        }
        sources.push(info);
    }
    out.sort_by(|a, b| s_of(a, "start").cmp(&s_of(b, "start")));
    (out, sources)
}

// ── iCalendar (.ics, RFC 5545) ───────────────────────────────────────────────────────────────
pub(crate) fn ics_esc(s: &str) -> String {
    s.replace('\\', "\\\\").replace(';', "\\;").replace(',', "\\,").replace("\r\n", "\\n").replace('\n', "\\n")
}
/// Gấp dòng dài hơn 75 byte (RFC 5545 mục 3.1).
pub(crate) fn fold(line: &str) -> String {
    if line.len() <= 75 {
        return line.to_string();
    }
    let (mut parts, mut cur, mut len): (Vec<String>, String, usize) = (vec![], String::new(), 0);
    for ch in line.chars() {
        let b = ch.len_utf8();
        if len + b > if parts.is_empty() { 75 } else { 74 } {
            parts.push(std::mem::take(&mut cur));
            len = 0;
        }
        cur.push(ch);
        len += b;
    }
    parts.push(cur);
    parts.join("\r\n ")
}
pub(crate) fn dt_ics(s: &str) -> String {
    let mut t: String = s.chars().filter(|c| *c != '-' && *c != ':').map(|c| if c == ' ' { 'T' } else { c }).take(15).collect();
    while t.len() < 15 {
        t.push('0');
    }
    t
}
fn d_ics(s: &str) -> String {
    s.chars().take(10).filter(|c| *c != '-').collect()
}
fn ics(list: &[Value], name: &str, base: Option<&str>) -> String {
    let mut l: Vec<String> = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ban QLDA DTXD phuong Binh Quoi//He thong Quan tri Dieu hanh//VI", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"].iter().map(|s| s.to_string()).collect();
    l.push(format!("X-WR-CALNAME:{}", ics_esc(name)));
    l.extend(["X-WR-TIMEZONE:Asia/Ho_Chi_Minh", "BEGIN:VTIMEZONE", "TZID:Asia/Ho_Chi_Minh", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0700", "TZOFFSETTO:+0700", "TZNAME:ICT", "END:STANDARD", "END:VTIMEZONE"].iter().map(|s| s.to_string()));
    let n = now_str();
    let stamp = format!("{}Z", dt_ics(&n)); // giờ địa phương gắn Z chỉ để làm dấu thời gian tạo (Node dùng UTC; chênh lệch không ảnh hưởng hiển thị)
    for it in list {
        l.push("BEGIN:VEVENT".into());
        l.push(format!("UID:{}@qtdh-binhquoi", s_of(it, "uid")));
        l.push(format!("DTSTAMP:{stamp}"));
        let (start, end) = (s_of(it, "start"), s_of(it, "end"));
        if it["all_day"].as_bool().unwrap_or(false) {
            let e: String = if end.is_empty() { start.chars().take(10).collect() } else { end.chars().take(10).collect() };
            l.push(format!("DTSTART;VALUE=DATE:{}", d_ics(&start)));
            l.push(format!("DTEND;VALUE=DATE:{}", d_ics(&add_days(&e, 1))));
        } else {
            let e = if !end.is_empty() && end > start { end } else { start.clone() };
            l.push(format!("DTSTART;TZID=Asia/Ho_Chi_Minh:{}", dt_ics(&start)));
            l.push(format!("DTEND;TZID=Asia/Ho_Chi_Minh:{}", dt_ics(&e)));
        }
        l.push(format!("SUMMARY:{}", ics_esc(&s_of(it, "title"))));
        if let Some(loc) = opt_s(it, "location") {
            l.push(format!("LOCATION:{}", ics_esc(&loc)));
        }
        if let (Some(b), Some(link)) = (base, opt_s(it, "link")) {
            l.push(format!("URL:{}", ics_esc(&format!("{b}/#{link}"))));
        }
        let src = s_of(it, "source");
        l.push(format!("CATEGORIES:{}", ics_esc(SOURCES.iter().find(|s| s.0 == src).map_or(src.as_str(), |s| s.1))));
        l.push("END:VEVENT".into());
    }
    l.push("END:VCALENDAR".into());
    format!("{}\r\n", l.iter().map(|x| fold(x)).collect::<Vec<_>>().join("\r\n"))
}
fn ics_response(body: String, disposition: Option<String>, cache: bool) -> Response {
    let mut r = (StatusCode::OK, body).into_response();
    let h = r.headers_mut();
    h.insert(header::CONTENT_TYPE, "text/calendar; charset=utf-8".parse().unwrap());
    if let Some(d) = disposition.and_then(|d| d.parse().ok()) {
        h.insert(header::CONTENT_DISPOSITION, d);
    }
    if cache {
        h.insert(header::CACHE_CONTROL, "private, max-age=900".parse().unwrap());
    }
    r
}

fn range_of(q: &HashMap<String, String>) -> Result<(String, String), Response> {
    let td = today_str();
    let from = q.get("from").filter(|s| is_date(s)).cloned().unwrap_or_else(|| format!("{}-01", &td[..7]));
    let to = q.get("to").filter(|s| is_date(s)).cloned().unwrap_or_else(|| {
        let (y, m, _) = parse_ymd(&from).unwrap_or((2000, 1, 1));
        format!("{}{:02}", &from[..8], month_len(y, m))
    });
    if from > to {
        return Err(fail(StatusCode::BAD_REQUEST, "Ngày bắt đầu phải trước ngày kết thúc"));
    }
    if day_num(&to) - day_num(&from) > 400 {
        return Err(fail(StatusCode::BAD_REQUEST, "Khoảng thời gian tối đa 400 ngày"));
    }
    Ok((from, to))
}
fn fail(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn server_err(e: sqlx::Error) -> Response {
    tracing::error!("portal: lỗi CSDL: {e}");
    fail(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}

// ── Địa chỉ tuyệt đối ─────────────────────────────────────────────────────────────────────────
/// Địa chỉ ứng dụng cấu hình ở `settings.mail.app_url` (Node lưu dạng JSON), bỏ dấu `/` cuối.
pub(crate) async fn app_url(db: &SqlitePool) -> Option<String> {
    let raw: String = sqlx::query_scalar::<_, Option<String>>("SELECT value FROM settings WHERE key = 'mail.app_url'").fetch_optional(db).await.ok().flatten().flatten()?;
    let v = serde_json::from_str::<String>(&raw).unwrap_or(raw);
    let v = v.trim().trim_end_matches('/');
    (v.starts_with("http://") || v.starts_with("https://")).then(|| v.to_string())
}
/// Gốc URL từ chính yêu cầu (dùng khi chưa cấu hình `mail.app_url`).
pub(crate) fn origin_of(h: &HeaderMap) -> Option<String> {
    let host = h.get(header::HOST)?.to_str().ok()?;
    let proto = h.get("x-forwarded-proto").and_then(|v| v.to_str().ok()).filter(|p| *p == "https").unwrap_or("http");
    Some(format!("{proto}://{host}"))
}

// ── Handlers ──────────────────────────────────────────────────────────────────────────────────
/// GET /api/portal — cổng của CHÍNH người đăng nhập (mọi tham số bị bỏ qua).
async fn home(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    let prof = match profile(&db, &u).await {
        Ok(p) => p,
        Err(e) => {
            tracing::error!("portal: hồ sơ: {e}");
            Value::Null
        }
    };
    let guest = guest_modules(&db, u.id).await;
    let mut blocks = home_blocks(&db, &u).await;
    if let Some(g) = guest {
        blocks.retain(|b| g.iter().any(|m| m == &s_of(b, "module")));
    }
    ok(json!({"profile": prof, "blocks": blocks, "generated_at": now_str()}))
}

async fn calendar(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    gate(&db, u.id).await?;
    let (from, to) = range_of(&q)?;
    let only: Option<Vec<String>> = q.get("sources").map(|s| s.split(',').filter(|x| !x.is_empty()).map(String::from).collect());
    let (items, sources) = cal_items(&db, u.id, &from, &to, only.as_deref()).await;
    let holidays = if table_exists(&db, "holidays").await {
        qa(&db, "SELECT date, name, part, kind FROM holidays WHERE date BETWEEN ? AND ? ORDER BY date", &[P::S(from.clone()), P::S(to.clone())]).await.map_err(server_err)?
    } else {
        vec![]
    };
    ok(json!({"from": from, "to": to, "items": items, "sources": sources, "holidays": holidays}))
}

async fn calendar_ics(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, Query(q): Qs) -> Result<Response, Response> {
    gate(&db, u.id).await?;
    let (from, to) = range_of(&q)?;
    let (items, _) = cal_items(&db, u.id, &from, &to, None).await;
    let name = full_name(&db, u.id).await;
    Ok(ics_response(ics(&items, &format!("Lịch công tác, {name}"), app_url(&db).await.as_deref()), Some(format!("attachment; filename=\"lich-cua-toi-{from}-{to}.ics\"")), false))
}
async fn full_name(db: &SqlitePool, uid: i64) -> String {
    q1(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(uid)]).await.ok().flatten().map(|u| s_of(&u, "full_name")).unwrap_or_default()
}

async fn ical_status(db: &SqlitePool, uid: i64) -> Value {
    match q1(db, "SELECT id, prefix, created_at, last_used_at, use_count FROM portal_ical_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC LIMIT 1", &[P::I(uid)]).await {
        Ok(Some(r)) => json!({"active": true, "prefix": r["prefix"], "created_at": r["created_at"], "last_used_at": r["last_used_at"], "use_count": r["use_count"]}),
        _ => json!({"active": false}),
    }
}
async fn ical_get(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    gate(&db, u.id).await?;
    ok(ical_status(&db, u.id).await)
}
async fn audit(db: &SqlitePool, uid: i64, action: &str, summary: &str) {
    let _ = qx(db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'user', ?, ?, ?)", &[P::I(uid), P::S(action.into()), P::I(uid), P::S(summary.into()), P::S(now_str())]).await;
}
/// POST /api/portal/ical-token — tạo (hoặc tạo lại): thu hồi mã cũ, trả mã mới MỘT LẦN.
async fn ical_new(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    if !limiter_hit(&format!("ical-new:{}", u.id), 10, 3600) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Tạo lại quá nhiều lần, vui lòng đợi"));
    }
    let mut b = [0u8; 32];
    getrandom::fill(&mut b).map_err(|_| fail(StatusCode::INTERNAL_SERVER_ERROR, "không sinh được mã"))?;
    let raw: String = b.iter().map(|x| format!("{x:02x}")).collect(); // 64 ký tự hex, khớp /^[A-Za-z0-9_-]{30,80}$/
    let t = now_str();
    let mut tx = db.begin().await.map_err(server_err)?;
    sqlx::query("UPDATE portal_ical_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL").bind(&t).bind(u.id).execute(&mut *tx).await.map_err(server_err)?;
    sqlx::query("INSERT INTO portal_ical_tokens (user_id, token_hash, prefix, created_at) VALUES (?, ?, ?, ?)")
        .bind(u.id).bind(platform_core::auth::hash_token(&raw)).bind(&raw[..6]).bind(&t).execute(&mut *tx).await.map_err(server_err)?;
    tx.commit().await.map_err(server_err)?;
    audit(&db, u.id, "portal.ical_token", "Tạo đường dẫn đăng ký lịch cá nhân (.ics)").await;
    let path = format!("/api/public/portal/ical/{raw}.ics");
    let mut out = ical_status(&db, u.id).await;
    out["path"] = json!(path);
    let base = app_url(&db).await.or_else(|| origin_of(&h)).unwrap_or_default();
    out["url"] = json!(format!("{base}{path}"));
    ok(out)
}
async fn ical_revoke(Extension(PortalDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    gate(&db, u.id).await?;
    let n = qx(&db, "UPDATE portal_ical_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", &[P::S(now_str()), P::I(u.id)]).await.map_err(server_err)?;
    if n > 0 {
        audit(&db, u.id, "portal.ical_revoke", "Thu hồi đường dẫn đăng ký lịch cá nhân").await;
    }
    ok(json!({"ok": true, "revoked": n}))
}

/// GET /api/public/portal/ical/{token}.ics — nguồn đăng ký lịch công khai (không cần đăng nhập, xác thực bằng mã bí mật).
async fn ical_feed(Extension(PortalDb(db)): Db, headers: HeaderMap, Path(token): Path<String>) -> Result<Response, Response> {
    let ip = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(|s| s.trim().to_string()).unwrap_or_else(|| "unknown".into());
    if !limiter_hit(&format!("ical-ip:{ip}"), 120, 3600) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Truy cập quá nhiều lần, vui lòng thử lại sau"));
    }
    let raw = token.strip_suffix(".ics").or_else(|| token.strip_suffix(".ICS")).unwrap_or(&token);
    let nf = || fail(StatusCode::NOT_FOUND, "Không tìm thấy lịch");
    if !(30..=80).contains(&raw.len()) || !raw.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        return Err(nf());
    }
    let row = q1(&db, "SELECT * FROM portal_ical_tokens WHERE token_hash = ? AND revoked_at IS NULL", &[P::S(platform_core::auth::hash_token(raw))]).await.map_err(server_err)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "Không tìm thấy lịch hoặc đường dẫn đã bị thu hồi"))?;
    if !limiter_hit(&format!("ical-token:{}", i_of(&row, "id")), 60, 3600) {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, "Truy cập quá nhiều lần, vui lòng thử lại sau"));
    }
    let uid = i_of(&row, "user_id");
    let user = q1(&db, "SELECT id, full_name, status, expires_at, account_type, allowed_modules FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(uid)]).await.map_err(server_err)?.ok_or_else(nf)?;
    let expired = is_expired(&s_of(&user, "expires_at"));
    let atype = s_of(&user, "account_type");
    if s_of(&user, "status") != "active" || expired || atype == "service" {
        return Err(nf());
    }
    if atype == "guest" && !guest_modules(&db, uid).await.unwrap_or_default().iter().any(|m| m == "portal") {
        return Err(nf());
    }
    let _ = qx(&db, "UPDATE portal_ical_tokens SET last_used_at = ?, last_ip = ?, use_count = use_count + 1 WHERE id = ?", &[P::S(now_str()), P::S(cut(&ip, 60)), P::I(i_of(&row, "id"))]).await;
    let td = today_str();
    let (items, _) = cal_items(&db, uid, &add_days(&td, -60), &add_days(&td, 365), None).await;
    Ok(ics_response(ics(&items, &format!("Lịch công tác, {}", s_of(&user, "full_name")), app_url(&db).await.as_deref()), None, true))
}

/// Gieo quyền: cổng không có quyền riêng (khớp `permissions: []` của Node) — giữ hàm để Nền gọi đồng bộ với các module khác.
pub async fn seed_perms(_db: &SqlitePool) -> Result<(), sqlx::Error> {
    Ok(())
}

pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    Router::new()
        .route("/api/portal", get(home))
        .route("/api/portal/calendar", get(calendar))
        .route("/api/portal/calendar.ics", get(calendar_ics))
        .route("/api/portal/ical-token", get(ical_get).post(ical_new).delete(ical_revoke))
        .route("/api/public/portal/ical/{token}", get(ical_feed))
        .merge(hub::routes())
        // Dòng 619 — ghi chú cá nhân + tài liệu ghim (kiểu Xspace)
        .merge(ghi_chu::routes())
        .layer(Extension(PortalDb(db)))
}

#[allow(dead_code)]
fn _keep(_: State<crate::AppState>) {}

#[cfg(test)]
mod person_card_tests {
    use super::*;

    fn row(hide_phone: i64, hide_email: i64) -> Value {
        json!({ "id": 2, "full_name": "Trưởng phòng", "title": "Trưởng phòng", "phone": "0900000002", "email": "tp@example.test", "avatar_color": "#123456",
                "hide_phone": hide_phone, "hide_email": hide_email, "position_name": "Trưởng phòng" })
    }

    #[test]
    fn the_nguoi_che_dien_thoai_thu_khi_co_an_bat() {
        let c = person_card(&row(1, 1), 3, false);
        assert_eq!(c["phone"], Value::Null);
        assert_eq!(c["email"], Value::Null);
        assert_eq!(c["phone_hidden"], json!(true));
        assert_eq!(c["email_hidden"], json!(true));
        assert_eq!(c["full_name"], json!("Trưởng phòng"));
        // Không trả cờ thô.
        assert!(c.get("hide_phone").is_none() && c.get("hide_email").is_none());
        assert!(!c.to_string().contains("0900000002") && !c.to_string().contains("tp@example.test"));
    }

    #[test]
    fn the_nguoi_giu_nguyen_khi_khong_an_hoac_duoc_xem_tat_ca() {
        // Cờ tắt: đủ giá trị, không có khóa *_hidden.
        let c = person_card(&row(0, 0), 3, false);
        assert_eq!(c["phone"], json!("0900000002"));
        assert_eq!(c["email"], json!("tp@example.test"));
        assert!(c.get("phone_hidden").is_none() && c.get("email_hidden").is_none());
        assert_eq!(c.as_object().map(|o| o.len()), Some(7));
        // Người có `admin.users.view` (see_all) hoặc chính mình: thấy dù cờ bật.
        for (viewer, see_all) in [(3, true), (2, false)] {
            let c = person_card(&row(1, 1), viewer, see_all);
            assert_eq!(c["phone"], json!("0900000002"));
            assert_eq!(c["email"], json!("tp@example.test"));
            assert!(c.get("phone_hidden").is_none());
        }
        // Chỉ ẩn một trong hai.
        let c = person_card(&row(1, 0), 3, false);
        assert_eq!(c["phone"], Value::Null);
        assert_eq!(c["email"], json!("tp@example.test"));
        assert!(c.get("email_hidden").is_none());
    }
}
