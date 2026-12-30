//! meetings::series_api — CHUỖI HỌP LẶP LẠI (port `server/modules/meetings/series.js`): sinh/gỡ/bố trí lại
//! từng lần họp, CRUD `/api/meetings/series*`, tạm dừng/tiếp tục/kết thúc, "lần này và các lần sau".
//! Chuỗi được giữ dưới dạng `Map` (cột của `mt_series`) giống đối tượng JS. Tác vụ hằng ngày
//! `meetings.series_generate` vẫn do bộ lập lịch của Node chạy trên cùng CSDL (không chạy lặp ở đây).

use super::series::{normalize_rule, rule_dates, rule_text, Calendar, Rule, HORIZON_DAYS, SERIES_ROLES};
use super::*;
use crate::goals::row_json;
use platform_core::cau_hinh;
use sqlx::SqliteConnection;
use std::collections::HashSet;

pub(super) type Obj = Map<String, Value>;

const NO_ROOM: &str = "Chưa bố trí phòng";
const FREQ: &[(&str, &str)] = &[("daily", "Hằng ngày (ngày làm việc)"), ("weekly", "Hằng tuần"), ("monthly", "Hằng tháng")];
const STATUS: &[(&str, &str)] = &[("active", "Đang áp dụng"), ("paused", "Tạm dừng"), ("ended", "Đã kết thúc")];
const TEMPLATE_KEYS: &[&str] = &[
    "title", "kind", "start_time", "end_time", "room_id", "location", "chair_id", "chair_text", "secretary_id", "department_id",
    "guests", "agenda", "participants_text", "in_week_schedule", "all_staff",
];
const MEMBER_KEYS: &[&str] = &["member_ids", "member_dept_ids", "member_roles", "all_staff", "chair_id", "secretary_id"];
const RULE_KEYS: &[&str] = &[
    "freq", "interval_n", "weekdays", "monthly_mode", "month_day", "nth", "nth_weekday", "start_date", "end_mode", "until_date",
    "count_limit", "skip_holidays",
];
const JSON_KEYS: &[&str] = &["weekdays", "member_ids", "member_dept_ids", "member_roles"];
/// Mọi cột ghi được của `mt_series` (tên cột lấy từ hằng — an toàn để ghép SQL).
const SERIES_COLS: &[&str] = &[
    "title", "kind", "start_time", "end_time", "room_id", "location", "chair_id", "chair_text", "secretary_id", "department_id",
    "guests", "agenda", "participants_text", "in_week_schedule", "all_staff", "member_ids", "member_dept_ids", "member_roles",
    "freq", "interval_n", "weekdays", "monthly_mode", "month_day", "nth", "nth_weekday", "start_date", "end_mode", "until_date",
    "count_limit", "skip_holidays", "status", "generated_until", "paused_at", "paused_by", "pause_reason", "ended_at", "ended_by",
    "end_reason", "created_by", "created_at", "updated_at",
];

fn gs(m: &Obj, k: &str) -> Option<String> {
    m.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string)
}
fn gi(m: &Obj, k: &str) -> Option<i64> {
    m.get(k).and_then(to_i64)
}
fn pid(m: &Obj, k: &str) -> Option<i64> {
    gi(m, k).filter(|x| *x > 0)
}
fn on(m: &Obj, k: &str) -> bool {
    m.get(k).map_or(false, truthy)
}
fn jarr(v: Option<&Value>) -> Vec<Value> {
    match v {
        Some(Value::Array(a)) => a.clone(),
        Some(Value::String(s)) => serde_json::from_str::<Vec<Value>>(s).unwrap_or_default(),
        _ => vec![],
    }
}
fn ids(m: &Obj, k: &str) -> Vec<i64> {
    uniq(jarr(m.get(k)).iter().filter_map(to_i64))
}
fn strs(m: &Obj, k: &str) -> Vec<String> {
    jarr(m.get(k)).iter().filter_map(|v| v.as_str().map(str::to_string)).collect()
}
fn val(v: Option<&Value>) -> Val {
    match v {
        None | Some(Value::Null) => Val::Null,
        Some(Value::Bool(b)) => Val::Int(*b as i64),
        Some(Value::Number(n)) => n.as_i64().map(Val::Int).unwrap_or_else(|| Val::Str(n.to_string())),
        Some(Value::String(s)) => Val::Str(s.clone()),
        Some(other) => Val::Str(other.to_string()),
    }
}
/// Giá trị cột khi lưu: các cột danh sách được tuần tự hóa JSON.
fn col_val(s: &Obj, k: &str) -> Val {
    if JSON_KEYS.contains(&k) {
        Val::Str(Value::Array(jarr(s.get(k))).to_string())
    } else {
        val(s.get(k))
    }
}
/// So sánh hai giá trị cột kiểu `String(a ?? '') !== String(b ?? '')` của JS.
fn text_of(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(o) => o.to_string(),
    }
}
fn fmt_dm(s: &str) -> String {
    if s.len() < 10 { String::new() } else { format!("{}/{}", &s[8..10], &s[5..7]) }
}
fn hm(s: &str) -> &str {
    s.get(11..16).unwrap_or("")
}
fn lookup<'a>(t: &'a [(&str, &str)], k: &str) -> Option<&'a str> {
    t.iter().find(|x| x.0 == k).map(|x| x.1)
}

pub(super) fn rule_of(s: &Obj) -> Rule {
    Rule {
        freq: gs(s, "freq").unwrap_or_default(),
        interval_n: gi(s, "interval_n").filter(|n| *n != 0).unwrap_or(1),
        weekdays: jarr(s.get("weekdays")).iter().filter_map(to_i64).collect(),
        monthly_mode: gs(s, "monthly_mode"),
        month_day: gi(s, "month_day"),
        nth: gi(s, "nth"),
        nth_weekday: gi(s, "nth_weekday"),
        start_date: gs(s, "start_date").unwrap_or_default(),
        end_mode: gs(s, "end_mode").unwrap_or_else(|| "never".into()),
        until_date: gs(s, "until_date"),
        count_limit: gi(s, "count_limit"),
        skip_holidays: on(s, "skip_holidays"),
        start_time: gs(s, "start_time").unwrap_or_default(),
        end_time: gs(s, "end_time").unwrap_or_default(),
    }
}
fn text(s: &Obj) -> String {
    rule_text(&rule_of(s), true, true)
}

pub(super) fn can_manage_series(u: &User, s: &Obj) -> bool {
    u.is_admin || ["created_by", "chair_id", "secretary_id"].iter().any(|k| gi(s, k) == Some(u.id))
}

/// Cột dùng chung khi cập nhật trên kết nối giao dịch.
async fn update_conn(c: &mut SqliteConnection, table: &'static str, id: i64, data: &[(&'static str, Val)]) -> Result<(), sqlx::Error> {
    if data.is_empty() {
        return Ok(());
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("UPDATE {table} SET "));
    for (i, (k, v)) in data.iter().enumerate() {
        if i > 0 {
            qb.push(", ");
        }
        qb.push(*k).push(" = ");
        bind_val(&mut qb, v);
    }
    qb.push(" WHERE id = ").push_bind(id);
    qb.build().execute(&mut *c).await?;
    Ok(())
}
async fn hist_c(c: &mut SqliteConnection, mid: i64, uid: Option<i64>, action: &str, txt: &str) -> Result<(), sqlx::Error> {
    let t: String = txt.chars().take(2000).collect();
    sqlx::query("INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(mid)
        .bind(uid)
        .bind(action)
        .bind(t)
        .bind(now_str())
        .execute(&mut *c)
        .await?;
    Ok(())
}
async fn resolve_c(c: &mut SqliteConnection, mid: i64, note: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE mt_series_issues SET resolved_at = ?, resolved_note = ? WHERE meeting_id = ? AND resolved_at IS NULL")
        .bind(now_str())
        .bind(note)
        .bind(mid)
        .execute(&mut *c)
        .await?;
    Ok(())
}
async fn member_ids_c(c: &mut SqliteConnection, mid: i64) -> Result<Vec<i64>, sqlx::Error> {
    sqlx::query_scalar("SELECT user_id FROM mt_members WHERE meeting_id = ?").bind(mid).fetch_all(&mut *c).await
}

/// Một lần họp (cột cần cho đồng bộ theo chuỗi).
#[derive(sqlx::FromRow, Clone)]
struct Occ {
    id: i64,
    title: String,
    kind: String,
    start_at: String,
    end_at: String,
    room_id: Option<i64>,
    location: Option<String>,
    chair_id: Option<i64>,
    chair_text: Option<String>,
    secretary_id: Option<i64>,
    department_id: Option<i64>,
    guests: Option<String>,
    agenda: Option<String>,
    participants_text: Option<String>,
    in_week_schedule: i64,
    all_staff: i64,
    series_date: Option<String>,
}
impl Occ {
    fn date(&self) -> String {
        self.series_date.clone().unwrap_or_else(|| self.start_at.get(..10).unwrap_or("").to_string())
    }
    fn col(&self, k: &str) -> Val {
        let s = |v: &Option<String>| v.clone().map(Val::Str).unwrap_or(Val::Null);
        let i = |v: Option<i64>| v.map(Val::Int).unwrap_or(Val::Null);
        match k {
            "title" => Val::Str(self.title.clone()),
            "kind" => Val::Str(self.kind.clone()),
            "start_at" => Val::Str(self.start_at.clone()),
            "end_at" => Val::Str(self.end_at.clone()),
            "room_id" => i(self.room_id),
            "location" => s(&self.location),
            "chair_id" => i(self.chair_id),
            "chair_text" => s(&self.chair_text),
            "secretary_id" => i(self.secretary_id),
            "department_id" => i(self.department_id),
            "guests" => s(&self.guests),
            "agenda" => s(&self.agenda),
            "participants_text" => s(&self.participants_text),
            "in_week_schedule" => Val::Int(self.in_week_schedule),
            "all_staff" => Val::Int(self.all_staff),
            _ => Val::Null,
        }
    }
}
const OCC_COLS: &str = "m.id, m.title, m.kind, m.start_at, m.end_at, m.room_id, m.location, m.chair_id, m.chair_text, m.secretary_id, \
    m.department_id, m.guests, m.agenda, m.participants_text, m.in_week_schedule, m.all_staff, m.series_date";

struct Place {
    room_id: Option<i64>,
    location: Option<String>,
    /// (loại, mô tả, tên phòng, cuộc trùng: id, tiêu đề, bắt đầu, kết thúc)
    issue: Option<(&'static str, String, String, Option<(i64, String, String, String)>)>,
}

#[derive(Default)]
pub(super) struct Generated {
    pub created: Vec<(i64, String, bool)>,
    pub conflicts: Vec<Value>,
}

impl MeetingService {
    pub(super) async fn series(&self, id: i64) -> Result<Option<Obj>, sqlx::Error> {
        let r = sqlx::query("SELECT * FROM mt_series WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&self.db).await?;
        Ok(r.and_then(|r| match row_json(&r) {
            Value::Object(o) => Some(o),
            _ => None,
        }))
    }
    pub(super) async fn calendar(&self) -> Calendar {
        // Thiếu bảng holidays/settings (CSDL tối giản) ⇒ lịch rỗng.
        Calendar::load(&self.db).await.unwrap_or_default()
    }
    async fn horizon(&self) -> i64 {
        let v: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'meetings.series_horizon_days'")
            .fetch_optional(&self.db)
            .await
            .ok()
            .flatten();
        v.and_then(|s| s.trim_matches('"').parse::<i64>().ok()).filter(|n| *n != 0).unwrap_or(HORIZON_DAYS).clamp(7, 366)
    }
    pub(super) async fn director_id(&self) -> Option<i64> {
        let v: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'org.director_user_id'").fetch_optional(&self.db).await.ok().flatten();
        if let Some(n) = v.and_then(|s| s.trim_matches('"').parse::<i64>().ok()).filter(|n| *n > 0) {
            return Some(n);
        }
        sqlx::query_scalar("SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
                            WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1")
            .fetch_optional(&self.db)
            .await
            .ok()
            .flatten()
    }
    async fn role_users(&self, code: &str) -> Result<Vec<i64>, sqlx::Error> {
        let mut out: Vec<i64> = sqlx::query_scalar(
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'",
        )
        .bind(code)
        .fetch_all(&self.db)
        .await?;
        // Vai trò thừa hưởng qua nhóm (bảng có thể chưa tồn tại).
        let grp: Result<Vec<i64>, _> = sqlx::query_scalar(
            "SELECT DISTINCT m.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
             JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id JOIN users u ON u.id = m.user_id \
             WHERE r.code = ? AND r.code <> 'admin' AND u.status = 'active' AND u.deleted_at IS NULL AND u.account_type <> 'guest'",
        )
        .bind(code)
        .fetch_all(&self.db)
        .await;
        out.extend(grp.unwrap_or_default());
        Ok(out)
    }
    /// Thành phần: chọn riêng + cả phòng + theo vai trò + toàn cơ quan + chủ trì, thư ký (người đang làm việc).
    pub(super) async fn series_members(&self, s: &Obj) -> Result<Vec<i64>, sqlx::Error> {
        let mut v = ids(s, "member_ids");
        if on(s, "all_staff") {
            v.extend(self.all_staff().await?);
        }
        v.extend(self.dept_members(&ids(s, "member_dept_ids")).await?);
        for role in strs(s, "member_roles") {
            if SERIES_ROLES.iter().any(|r| r.0 == role) {
                v.extend(self.role_users(&role).await?);
            }
        }
        v.extend(pid(s, "chair_id"));
        v.extend(pid(s, "secretary_id"));
        let v = uniq(v);
        if v.is_empty() {
            return Ok(v);
        }
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (");
        let mut sep = qb.separated(", ");
        for id in &v {
            sep.push_bind(*id);
        }
        qb.push(")");
        qb.build_query_scalar().fetch_all(&self.db).await
    }
    pub(super) async fn series_place_name(&self, s: &Obj) -> String {
        match pid(s, "room_id") {
            Some(r) => self.get_room(r).await.ok().flatten().map(|r| r.name).unwrap_or_default(),
            None => gs(s, "location").unwrap_or_default(),
        }
    }
    pub(super) async fn notify_series(&self, s: &Obj, to: &[i64], title: &str, body: Option<&str>, actor: i64) {
        let sid = gi(s, "id").unwrap_or(0);
        let title: String = format!("{title}: {}", gs(s, "title").unwrap_or_default()).chars().take(300).collect();
        let body: Option<String> = body.filter(|b| !b.is_empty()).map(|b| b.chars().take(1000).collect());
        for uid in to.iter().copied().filter(|x| *x > 0 && *x != actor).collect::<BTreeSet<i64>>() {
            let r = sqlx::query(
                "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) \
                 VALUES (?, 'meeting', ?, ?, ?, 'meeting_series', ?, ?, 0, ?, 0)",
            )
            .bind(uid)
            .bind(&title)
            .bind(&body)
            .bind(format!("/meetings/series/{sid}"))
            .bind(sid)
            .bind(if actor > 0 { Some(actor) } else { None })
            .bind(now_str())
            .execute(&self.db)
            .await;
            if let Err(x) = r {
                tracing::warn!("thông báo chuỗi họp {sid}: {x}");
            }
        }
    }
    pub(super) async fn audit(&self, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<Value>) {
        let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(uid)
            .bind(action)
            .bind(entity)
            .bind(id)
            .bind(summary)
            .bind(data.map(|d| d.to_string()))
            .bind(now_str())
            .execute(&self.db)
            .await;
        if let Err(x) = r {
            tracing::warn!("nhật ký {action}: {x}");
        }
    }

    // ── Phòng họp & trùng phòng từng lần ──────────────────────────────────────────────────
    async fn place_for(&self, c: &mut SqliteConnection, s: &Obj, start: &str, end: &str, exclude: i64) -> Result<Place, sqlx::Error> {
        let location = gs(s, "location");
        let Some(rid) = pid(s, "room_id") else {
            return Ok(Place { room_id: None, location, issue: None });
        };
        let room: Option<(String, i64)> = sqlx::query_as("SELECT name, active FROM mt_rooms WHERE id = ? AND deleted_at IS NULL").bind(rid).fetch_optional(&mut *c).await?;
        let (name, active) = match &room {
            Some((n, a)) => (n.clone(), *a != 0),
            None => (String::new(), false),
        };
        if !active {
            let why = if room.is_some() { format!("Phòng “{name}” đang ngừng sử dụng") } else { "Phòng họp của chuỗi đã bị xóa".into() };
            return Ok(Place { room_id: None, location: Some(format!("{NO_ROOM} ({})", why.to_lowercase())), issue: Some(("room_inactive", why, name, None)) });
        }
        let mut hit: Option<(i64, String, String, String)> = sqlx::query_as(
            "SELECT id, title, start_at, end_at FROM mt_meetings WHERE deleted_at IS NULL AND status <> 'cancelled' AND room_id = ? AND id <> ? \
             AND start_at < ? AND end_at > ? ORDER BY start_at LIMIT 1",
        )
        .bind(rid)
        .bind(exclude)
        .bind(end)
        .bind(start)
        .fetch_optional(&mut *c)
        .await?;
        if hit.is_none() {
            // Lượt đặt phòng của phân hệ Đặt lịch (meetings đã kiểm ở trên).
            hit = self.room_conflict_any(rid, start, end, exclude).await?.filter(|x| x.booking_id.is_some()).map(|x| (0, x.title, x.start_at, x.end_at));
        }
        Ok(match hit {
            None => Place { room_id: Some(rid), location, issue: None },
            Some(h) => Place {
                room_id: None,
                location: Some(format!("{NO_ROOM} – {name} đã có lịch")),
                issue: Some(("room_conflict", format!("Phòng “{name}” đã có lịch {}–{}", hm(&h.2), hm(&h.3)), name, Some(h))),
            },
        })
    }

    #[allow(clippy::too_many_arguments)]
    async fn add_issue(c: &mut SqliteConnection, sid: i64, mid: i64, date: &str, place: &Place, start: &str, end: &str) -> Result<Value, sqlx::Error> {
        let Some((kind, detail, room_name, hit)) = &place.issue else { return Ok(Value::Null) };
        sqlx::query("INSERT INTO mt_series_issues (series_id, meeting_id, date, kind, detail, conflict_meeting_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(sid)
            .bind(mid)
            .bind(date)
            .bind(kind)
            .bind(detail)
            .bind(hit.as_ref().map(|h| h.0))
            .bind(now_str())
            .execute(&mut *c)
            .await?;
        Ok(json!({
            "series_id": sid, "meeting_id": mid, "date": date, "start_at": start, "end_at": end, "kind": kind, "detail": detail, "room_name": room_name,
            "conflict_meeting_id": hit.as_ref().map(|h| h.0), "conflict_title": hit.as_ref().map(|h| h.1.clone()),
            "conflict_start": hit.as_ref().map(|h| h.2.clone()), "conflict_end": hit.as_ref().map(|h| h.3.clone()),
        }))
    }

    // ── Lần họp ───────────────────────────────────────────────────────────────────────────
    /// Đồng bộ thành viên một lần họp theo chuỗi; thành viên mới mặc định "Tham dự".
    async fn sync_occ(c: &mut SqliteConnection, mid: i64, s: &Obj, want: &[i64]) -> Result<(Vec<i64>, Vec<i64>), sqlx::Error> {
        let existing: Vec<(i64, String, Option<String>)> =
            sqlx::query_as("SELECT user_id, role, attendance FROM mt_members WHERE meeting_id = ?").bind(mid).fetch_all(&mut *c).await?;
        let set: BTreeSet<i64> = want.iter().copied().collect();
        let have: HashMap<i64, String> = existing.iter().map(|x| (x.0, x.1.clone())).collect();
        let (mut added, mut removed) = (vec![], vec![]);
        for (uid, _, att) in &existing {
            if !set.contains(uid) && att.is_none() {
                sqlx::query("DELETE FROM mt_members WHERE meeting_id = ? AND user_id = ?").bind(mid).bind(uid).execute(&mut *c).await?;
                removed.push(*uid);
            }
        }
        for uid in set {
            let role = if pid(s, "chair_id") == Some(uid) { "chair" } else if pid(s, "secretary_id") == Some(uid) { "secretary" } else { "member" };
            match have.get(&uid) {
                Some(r) if r != role => {
                    sqlx::query("UPDATE mt_members SET role = ? WHERE meeting_id = ? AND user_id = ?").bind(role).bind(mid).bind(uid).execute(&mut *c).await?;
                }
                Some(_) => {}
                None => {
                    sqlx::query("INSERT INTO mt_members (meeting_id, user_id, role, response) VALUES (?, ?, ?, 'accept')").bind(mid).bind(uid).bind(role).execute(&mut *c).await?;
                    added.push(uid);
                }
            }
        }
        Ok((added, removed))
    }

    async fn create_occurrence(&self, c: &mut SqliteConnection, s: &Obj, date: &str, members: &[i64], actor: Option<i64>) -> Result<(i64, bool, Option<Value>), sqlx::Error> {
        let sid = gi(s, "id").unwrap_or(0);
        let title = gs(s, "title").unwrap_or_default();
        let start = format!("{date} {}:00", gs(s, "start_time").unwrap_or_default());
        let end = format!("{date} {}:00", gs(s, "end_time").unwrap_or_default());
        // Cuộc họp đơn lẻ cùng tên, cùng giờ đã tạo tay → gắn vào chuỗi thay vì tạo bản trùng.
        let same: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM mt_meetings WHERE series_id IS NULL AND deleted_at IS NULL AND status = 'scheduled' AND title = ? AND start_at = ? LIMIT 1",
        )
        .bind(&title)
        .bind(&start)
        .fetch_optional(&mut *c)
        .await?;
        if let Some(id) = same {
            sqlx::query("UPDATE mt_meetings SET series_id = ?, series_date = ?, series_detached = 1, updated_at = ? WHERE id = ?")
                .bind(sid)
                .bind(date)
                .bind(now_str())
                .bind(id)
                .execute(&mut *c)
                .await?;
            hist_c(c, id, actor, "series", &format!("gắn vào cuộc họp lặp lại “{title}”")).await?;
            return Ok((id, true, None));
        }
        let place = self.place_for(c, s, &start, &end, 0).await?;
        let t = now_str();
        let mut d: Vec<(&'static str, Val)> = vec![];
        for k in ["title", "kind", "chair_id", "chair_text", "secretary_id", "department_id", "guests", "agenda", "participants_text", "created_by"] {
            let v = match val(s.get(k)) {
                Val::Int(0) if k.ends_with("_id") => Val::Null,
                Val::Str(x) if x.is_empty() => Val::Null,
                v => v,
            };
            d.push((k, v));
        }
        d.extend([
            ("start_at", Val::Str(start.clone())),
            ("end_at", Val::Str(end.clone())),
            ("room_id", place.room_id.map(Val::Int).unwrap_or(Val::Null)),
            ("location", place.location.clone().map(Val::Str).unwrap_or(Val::Null)),
            ("in_week_schedule", Val::Int(on(s, "in_week_schedule") as i64)),
            ("all_staff", Val::Int(on(s, "all_staff") as i64)),
            ("status", Val::Str("scheduled".into())),
            ("series_id", Val::Int(sid)),
            ("series_date", Val::Str(date.to_string())),
            ("series_detached", Val::Int(0)),
            ("created_at", Val::Str(t.clone())),
            ("updated_at", Val::Str(t)),
        ]);
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("INSERT INTO mt_meetings (");
        qb.push(d.iter().map(|x| x.0).collect::<Vec<_>>().join(", ")).push(") VALUES (");
        for (i, (_, v)) in d.iter().enumerate() {
            if i > 0 {
                qb.push(", ");
            }
            bind_val(&mut qb, v);
        }
        qb.push(") RETURNING id");
        let mid: i64 = qb.build_query_scalar().fetch_one(&mut *c).await?;
        Self::sync_occ(c, mid, s, members).await?;
        hist_c(c, mid, actor, "create", &format!("tạo tự động từ cuộc họp lặp lại ({})", rule_text(&rule_of(s), true, false))).await?;
        let mut conflict = None;
        if let Some((_, detail, _, _)) = &place.issue {
            conflict = Some(Self::add_issue(c, sid, mid, date, &place, &start, &end).await?);
            hist_c(c, mid, actor, "series", &format!("{detail} → lần họp này chưa bố trí phòng")).await?;
        }
        Ok((mid, false, conflict))
    }

    /// Gỡ một lần họp chưa diễn ra do hệ thống: xóa mềm + bỏ `series_date` để có thể sinh lại.
    async fn remove_occurrence(c: &mut SqliteConnection, mid: i64, reason: &str, actor: i64) -> Result<(), sqlx::Error> {
        let t = now_str();
        sqlx::query("UPDATE mt_meetings SET deleted_at = ?, series_date = NULL, updated_at = ? WHERE id = ?").bind(&t).bind(&t).bind(mid).execute(&mut *c).await?;
        resolve_c(c, mid, "gỡ khỏi lịch").await?;
        hist_c(c, mid, Some(actor), "delete", &format!("gỡ khỏi lịch: {reason}")).await
    }

    /// Sinh các lần còn thiếu trong [max(hôm nay, ngày bắt đầu, from), hôm nay + horizon]; không sinh trùng.
    async fn generate(&self, c: &mut SqliteConnection, s: &Obj, actor: Option<i64>, from: Option<&str>, cal: &Calendar, members: &[i64], horizon: i64) -> Result<Generated, sqlx::Error> {
        let mut res = Generated::default();
        if gs(s, "status").as_deref() != Some("active") {
            return Ok(res);
        }
        let sid = gi(s, "id").unwrap_or(0);
        let td = today_str();
        let n = now_str();
        let lo = [Some(td.clone()), gs(s, "start_date"), from.map(str::to_string)].into_iter().flatten().max().unwrap_or_default();
        let dates: Vec<String> = rule_dates(&rule_of(s), &add_days(&td, horizon), cal).into_iter().filter(|d| *d >= lo).collect();
        if dates.is_empty() {
            return Ok(res);
        }
        let mut existing: HashSet<String> = sqlx::query_scalar::<_, String>("SELECT series_date FROM mt_meetings WHERE series_id = ? AND series_date IS NOT NULL")
            .bind(sid)
            .fetch_all(&mut *c)
            .await?
            .into_iter()
            .collect();
        let end_time = gs(s, "end_time").unwrap_or_default();
        for d in &dates {
            if existing.contains(d) || format!("{d} {end_time}:00") <= n {
                continue;
            }
            let (id, adopted, conflict) = self.create_occurrence(c, s, d, members, actor).await?;
            existing.insert(d.clone());
            res.created.push((id, d.clone(), adopted));
            res.conflicts.extend(conflict);
        }
        if let (false, Some(last)) = (res.created.is_empty(), dates.last()) {
            sqlx::query("UPDATE mt_series SET generated_until = ? WHERE id = ? AND (generated_until IS NULL OR generated_until < ?)")
                .bind(last)
                .bind(sid)
                .bind(last)
                .execute(&mut *c)
                .await?;
        }
        Ok(res)
    }

    fn is_finished(s: &Obj, cal: &Calendar, horizon: i64) -> bool {
        let td = today_str();
        let r = rule_of(s);
        if r.end_mode == "until" && r.until_date.as_deref().map_or(false, |u| u < td.as_str()) {
            return true;
        }
        if r.end_mode == "count" {
            let ds = rule_dates(&r, &add_days(&td, horizon), cal);
            return ds.len() as i64 >= r.count_limit.unwrap_or(0) && ds.last().map_or(true, |d| *d < td);
        }
        false
    }

    /// Kiểm tra & chuẩn hóa một chuỗi đầy đủ (mẫu + quy tắc).
    pub(super) async fn normalize_series(&self, mut x: Obj, user_id: i64, room_changed: bool) -> Result<Obj, Response> {
        let fail = |m: &str| into_resp(bad(m));
        if gs(&x, "title").is_none() {
            return Err(fail("Tiêu đề là bắt buộc"));
        }
        if !KINDS.iter().any(|k| gs(&x, "kind").as_deref() == Some(k.0)) {
            x.insert("kind".into(), json!("topic"));
        }
        let mut r = rule_of(&x);
        r.interval_n = gi(&x, "interval_n").filter(|n| *n != 0).unwrap_or(1);
        r.end_mode = gs(&x, "end_mode").filter(|m| m == "until" || m == "count").unwrap_or_else(|| "never".into());
        let r = normalize_rule(r).map_err(|m| fail(&m))?;
        for (k, v) in [
            ("interval_n", json!(r.interval_n)), ("weekdays", json!(r.weekdays)), ("monthly_mode", json!(r.monthly_mode)),
            ("month_day", json!(r.month_day)), ("nth", json!(r.nth)), ("nth_weekday", json!(r.nth_weekday)), ("end_mode", json!(r.end_mode)),
            ("until_date", json!(r.until_date)), ("count_limit", json!(r.count_limit)),
        ] {
            x.insert(k.into(), v);
        }
        let skip = !matches!(x.get("skip_holidays"), Some(Value::Bool(false))) && x.get("skip_holidays").and_then(Value::as_i64) != Some(0);
        x.insert("skip_holidays".into(), json!(skip as i64));
        for k in ["in_week_schedule", "all_staff"] {
            let v = on(&x, k) as i64;
            x.insert(k.into(), json!(v));
        }
        if let (Some(rid), true) = (pid(&x, "room_id"), room_changed) {
            let room = q(self.get_room(rid).await)?.ok_or_else(|| fail("Phòng họp không tồn tại"))?;
            if room.active == 0 {
                return Err(fail(&format!("Phòng “{}” đang ngừng sử dụng", room.name)));
            }
        }
        if pid(&x, "room_id").is_none() {
            x.insert("room_id".into(), Value::Null);
            if gs(&x, "location").is_none() {
                return Err(fail("Cần chọn phòng họp hoặc nhập địa điểm"));
            }
        }
        let (m, d) = (ids(&x, "member_ids"), ids(&x, "member_dept_ids"));
        x.insert("member_ids".into(), json!(m));
        x.insert("member_dept_ids".into(), json!(d));
        let mut roles: Vec<String> = strs(&x, "member_roles").into_iter().filter(|r| SERIES_ROLES.iter().any(|s| s.0 == r)).collect();
        let mut seen = HashSet::new();
        roles.retain(|r| seen.insert(r.clone()));
        x.insert("member_roles".into(), json!(roles));
        if pid(&x, "chair_id").is_none() && gs(&x, "chair_text").is_none() {
            x.insert("chair_id".into(), json!(user_id));
        }
        if q(self.series_members(&x).await)?.is_empty() {
            return Err(fail("Cần chọn thành phần tham dự"));
        }
        Ok(x)
    }

    // ── Tạo / sửa / tạm dừng / kết thúc ───────────────────────────────────────────────────
    async fn begin_write(&self) -> Result<sqlx::Transaction<'static, Sqlite>, sqlx::Error> {
        self.db.begin_with("BEGIN IMMEDIATE").await
    }

    /// Trả `(kết quả JSON, id các lần họp mới)`.
    pub(super) async fn create_series(&self, mut data: Obj, actor: i64, actor_name: &str, notify: bool) -> Result<(Value, Vec<i64>), sqlx::Error> {
        let t = now_str();
        data.insert("status".into(), json!("active"));
        if pid(&data, "created_by").is_none() {
            data.insert("created_by".into(), json!(actor));
        }
        data.insert("created_at".into(), json!(t));
        data.insert("updated_at".into(), json!(t));
        let members = self.series_members(&data).await?;
        let (cal, horizon) = (self.calendar().await, self.horizon().await);
        let mut tx = self.begin_write().await?;
        let cols: Vec<&'static str> = SERIES_COLS.iter().copied().filter(|c| data.contains_key(*c)).collect();
        let vals: Vec<Val> = cols.iter().map(|c| col_val(&data, c)).collect();
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("INSERT INTO mt_series (");
        qb.push(cols.join(", ")).push(") VALUES (");
        for (i, v) in vals.iter().enumerate() {
            if i > 0 {
                qb.push(", ");
            }
            bind_val(&mut qb, v);
        }
        qb.push(") RETURNING id");
        let sid: i64 = qb.build_query_scalar().fetch_one(&mut *tx).await?;
        data.insert("id".into(), json!(sid));
        let g = self.generate(&mut tx, &data, Some(actor), None, &cal, &members, horizon).await?;
        tx.commit().await?;
        let first: Option<(i64, String)> = sqlx::query_as(
            "SELECT id, start_at FROM mt_meetings WHERE series_id = ? AND deleted_at IS NULL AND status = 'scheduled' ORDER BY start_at LIMIT 1",
        )
        .bind(sid)
        .fetch_optional(&self.db)
        .await?;
        if notify {
            let body = format!(
                "{} tại {}{}",
                text(&data),
                self.series_place_name(&data).await,
                first.as_ref().map(|f| format!(" — lần đầu: {}", fmt_dt_vn(&f.1))).unwrap_or_default()
            );
            self.notify_series(&data, &members, &format!("{actor_name} mời bạn tham dự cuộc họp lặp lại"), Some(&body), actor).await;
        }
        let title = gs(&data, "title").unwrap_or_default();
        let dates: Vec<Value> = g.conflicts.iter().map(|c| c["date"].clone()).collect();
        self.audit(actor, "meeting_series.create", "meeting_series", Some(sid), &format!("Tạo cuộc họp lặp lại: {title}"),
            Some(json!({"rule": text(&data), "created": g.created.len(), "conflicts": dates}))).await;
        let mids: Vec<i64> = g.created.iter().map(|c| c.0).collect();
        Ok((json!({"id": sid, "created": g.created.len(), "meeting_ids": mids, "conflicts": g.conflicts, "first_meeting_id": first.map(|f| f.0)}), mids))
    }

    /// Cập nhật mẫu/quy tắc của chuỗi và áp cho các lần chưa diễn ra từ `from`.
    pub(super) async fn update_series(&self, s: &Obj, patch: &Obj, from: &str, edit: Option<(i64, String)>, u: &User) -> Result<Value, sqlx::Error> {
        let sid = gi(s, "id").unwrap_or(0);
        let actor = u.id;
        let t = now_str();
        let (cal, horizon) = (self.calendar().await, self.horizon().await);
        let cols: Vec<&'static str> = SERIES_COLS.iter().copied().filter(|c| patch.contains_key(*c)).collect();
        let mut fresh = s.clone();
        for c in &cols {
            fresh.insert((*c).into(), patch[*c].clone());
        }
        let changed: Vec<&'static str> = cols
            .iter()
            .copied()
            .filter(|c| {
                if JSON_KEYS.contains(c) {
                    Value::Array(jarr(s.get(*c))) != Value::Array(jarr(fresh.get(*c)))
                } else {
                    text_of(s.get(*c)) != text_of(fresh.get(*c))
                }
            })
            .collect();
        let tpl_changed: Vec<&'static str> = changed.iter().copied().filter(|k| TEMPLATE_KEYS.contains(k)).collect();
        let mem_changed = changed.iter().any(|k| MEMBER_KEYS.contains(k));
        let time_keys = changed.contains(&"start_time") || changed.contains(&"end_time");
        let place_keys = changed.contains(&"room_id") || changed.contains(&"location");
        let members = self.series_members(&fresh).await?;

        let (mut updated, mut removed, mut removed_dates, mut conflicts) = (0, 0, vec![], vec![]);
        let (mut recips, mut added, mut dropped) = (BTreeSet::new(), BTreeSet::new(), BTreeSet::new());
        let mut tx = self.begin_write().await?;
        let mut data: Vec<(&'static str, Val)> = cols.iter().map(|c| (*c, col_val(&fresh, c))).collect();
        data.push(("updated_at", Val::Str(t.clone())));
        update_conn(&mut tx, "mt_series", sid, &data).await?;
        let occ: Vec<Occ> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {OCC_COLS} FROM mt_meetings m WHERE m.series_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled' \
             AND ((COALESCE(m.series_date, substr(m.start_at, 1, 10)) >= ? AND m.start_at > ?) OR m.id = ?) ORDER BY m.start_at"
        )))
        .bind(sid)
        .bind(from)
        .bind(&t)
        .bind(edit.as_ref().map_or(0, |e| e.0))
        .fetch_all(&mut *tx)
        .await?;
        let max_date = occ.iter().filter_map(|o| o.series_date.clone()).fold(add_days(&today_str(), horizon), |a, b| a.max(b));
        let valid: HashSet<String> = rule_dates(&rule_of(&fresh), &max_date, &cal).into_iter().collect();
        for o in &occ {
            let is_edit = edit.as_ref().map_or(false, |e| e.0 == o.id);
            recips.extend(member_ids_c(&mut tx, o.id).await?);
            if let Some(sd) = o.series_date.as_ref().filter(|d| !is_edit && !valid.contains(*d)) {
                Self::remove_occurrence(&mut tx, o.id, "không còn khớp quy tắc lặp lại sau khi sửa chuỗi", actor).await?;
                removed += 1;
                removed_dates.push(sd.clone());
                continue;
            }
            let mut upd: Vec<(&'static str, Val)> = vec![];
            let keys: Vec<&'static str> = if is_edit { TEMPLATE_KEYS.to_vec() } else { tpl_changed.clone() };
            for k in keys.into_iter().filter(|k| !["start_time", "end_time", "room_id", "location"].contains(k)) {
                upd.push((k, col_val(&fresh, k)));
            }
            let date = edit.as_ref().filter(|_| is_edit).map(|e| e.1.clone()).unwrap_or_else(|| o.date());
            let (mut start, mut end) = (o.start_at.clone(), o.end_at.clone());
            if is_edit || time_keys {
                start = format!("{date} {}:00", gs(&fresh, "start_time").unwrap_or_default());
                end = format!("{date} {}:00", gs(&fresh, "end_time").unwrap_or_default());
            }
            let time_changed = start != o.start_at || end != o.end_at;
            if time_changed {
                upd.extend([("start_at", Val::Str(start.clone())), ("end_at", Val::Str(end.clone())), ("reminded_at", Val::Null)]);
            }
            if is_edit || place_keys || time_changed {
                let place = self.place_for(&mut tx, &fresh, &start, &end, o.id).await?;
                if place.room_id != o.room_id || place.location != o.location {
                    upd.push(("room_id", place.room_id.map(Val::Int).unwrap_or(Val::Null)));
                    upd.push(("location", place.location.clone().map(Val::Str).unwrap_or(Val::Null)));
                }
                resolve_c(&mut tx, o.id, "cập nhật theo chuỗi").await?;
                if place.issue.is_some() {
                    conflicts.push(Self::add_issue(&mut tx, sid, o.id, &date, &place, &start, &end).await?);
                }
            }
            if is_edit {
                upd.push(("series_detached", Val::Int(0)));
            }
            // Chỉ ghi cột thực sự đổi (riêng reminded_at chỉ khi đổi giờ).
            upd.retain(|(k, v)| *k == "reminded_at" || *k == "series_detached" || o.col(k) != *v);
            let real = !upd.is_empty();
            if real {
                upd.push(("updated_at", Val::Str(t.clone())));
                update_conn(&mut tx, "mt_meetings", o.id, &upd).await?;
            }
            let (mut a, mut d) = (vec![], vec![]);
            if mem_changed {
                (a, d) = Self::sync_occ(&mut tx, o.id, &fresh, &members).await?;
            }
            added.extend(a.iter().copied());
            dropped.extend(d.iter().copied());
            if time_changed {
                sqlx::query("UPDATE mt_members SET response = 'pending', responded_at = NULL WHERE meeting_id = ? AND response = 'decline'")
                    .bind(o.id)
                    .execute(&mut *tx)
                    .await?;
            }
            if real || !a.is_empty() || !d.is_empty() {
                let scope = if is_edit { "lần này và các lần sau".to_string() } else { format!("áp dụng từ {}", fmt_d_vn(from)) };
                let time = if time_changed { format!(": thời gian → {}–{}", hm(&start), hm(&end)) } else { String::new() };
                hist_c(&mut tx, o.id, Some(actor), "update", &format!("cập nhật theo cuộc họp lặp lại ({scope}){time}")).await?;
                updated += 1;
            }
        }
        let g = self.generate(&mut tx, &fresh, Some(actor), Some(from), &cal, &members, horizon).await?;
        conflicts.extend(g.conflicts);
        if gs(&fresh, "status").as_deref() == Some("active") && Self::is_finished(&fresh, &cal, horizon) {
            sqlx::query("UPDATE mt_series SET status = 'ended', ended_at = ?, end_reason = 'Hết lịch theo quy tắc lặp lại' WHERE id = ?")
                .bind(&t)
                .bind(sid)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        if !changed.is_empty() {
            let place = self.series_place_name(&fresh).await;
            let all: Vec<i64> = recips.iter().chain(members.iter()).copied().filter(|x| !added.contains(x) && !dropped.contains(x)).collect();
            let gone = if removed_dates.is_empty() {
                String::new()
            } else {
                format!(". Không còn họp các ngày: {}", removed_dates.iter().map(|d| fmt_dm(d)).collect::<Vec<_>>().join(", "))
            };
            let body = format!("Áp dụng từ {}: {} tại {place}{gone}", fmt_d_vn(from), text(&fresh));
            self.notify_series(&fresh, &all, &format!("{} thay đổi cuộc họp lặp lại", self.name_of(Some(u.id)).await), Some(&body), actor).await;
            let a: Vec<i64> = added.into_iter().collect();
            self.notify_series(&fresh, &a, &format!("{} mời bạn tham dự cuộc họp lặp lại", self.name_of(Some(u.id)).await), Some(&format!("{} tại {place}", text(&fresh))), actor).await;
            let d: Vec<i64> = dropped.into_iter().collect();
            self.notify_series(&fresh, &d, "Bạn không còn trong thành phần cuộc họp lặp lại", Some(&format!("Từ ngày {}", fmt_d_vn(from))), actor).await;
        }
        let dates: Vec<Value> = conflicts.iter().map(|c| c["date"].clone()).collect();
        self.audit(actor, "meeting_series.update", "meeting_series", Some(sid),
            &format!("Sửa cuộc họp lặp lại{}: {}", if edit.is_some() { " (lần này và các lần sau)" } else { "" }, gs(&fresh, "title").unwrap_or_default()),
            Some(json!({"from": from, "changed": changed, "updated": updated, "removed": removed_dates, "created": g.created.len(), "conflicts": dates}))).await;
        Ok(json!({"updated": updated, "removed": removed, "created": g.created.len(), "conflicts": conflicts, "removed_dates": removed_dates, "changed": changed}))
    }

    /// "Lần này và các lần sau" từ một lần họp (thân theo biểu mẫu cuộc họp).
    pub(super) async fn edit_following(&self, u: &User, m: &MeetingRow, b: &Value) -> Result<Value, Response> {
        let fail = |x: &str| into_resp(bad(x));
        let s = match m.series_id {
            Some(sid) => q(self.series(sid).await)?,
            None => return Err(fail("Cuộc họp này không thuộc chuỗi lặp lại")),
        };
        let s = s.ok_or_else(|| into_resp(not_found("Không tìm thấy cuộc họp lặp lại")))?;
        if !can_manage_series(u, &s) {
            return Err(into_resp(forbidden("Chỉ người tạo, chủ trì hoặc thư ký của cuộc họp lặp lại được sửa các lần sau")));
        }
        if gs(&s, "status").as_deref() == Some("ended") {
            return Err(fail("Cuộc họp lặp lại đã kết thúc — chỉ sửa được riêng lần này"));
        }
        if m.status != "scheduled" {
            return Err(fail("Cuộc họp đã hủy"));
        }
        let data = validate_meeting(b, true).map_err(|x| fail(&x))?;
        let start = str_of(&data, "start_at").unwrap_or_else(|| m.start_at.clone());
        let end = str_of(&data, "end_at").unwrap_or_else(|| m.end_at.clone());
        check_times(&start, &end).map_err(|x| fail(&x))?;
        if start.get(..10) != end.get(..10) {
            return Err(fail("Cuộc họp lặp lại phải bắt đầu và kết thúc trong cùng một ngày"));
        }
        if start.get(..10) != m.start_at.get(..10) {
            return Err(fail("Khi sửa “lần này và các lần sau” chỉ đổi được giờ họp; muốn đổi thứ/ngày lặp lại, hãy sửa quy tắc ở thẻ “Cuộc họp lặp lại”"));
        }
        let mut patch = Obj::new();
        for (k, v) in &data {
            if TEMPLATE_KEYS.contains(k) {
                patch.insert((*k).into(), match v {
                    Val::Null => Value::Null,
                    Val::Int(n) => json!(n),
                    Val::Str(x) => json!(x),
                });
            }
        }
        patch.insert("start_time".into(), json!(hm(&start)));
        patch.insert("end_time".into(), json!(hm(&end)));
        // Địa điểm tự ghi khi trùng phòng → giữ phòng họp của chuỗi.
        if pid(&patch, "room_id").is_none() && gs(&patch, "location").map_or(false, |l| l.starts_with(NO_ROOM)) {
            patch.remove("room_id");
            patch.remove("location");
        }
        if pid(&patch, "room_id").is_some() {
            patch.insert("location".into(), Value::Null);
        }
        if b.get("member_ids").is_some() {
            patch.insert("member_ids".into(), json!(uniq(ids_of(b, "member_ids"))));
            patch.insert("member_dept_ids".into(), json!(uniq(ids_of(b, "member_dept_ids"))));
            patch.insert("member_roles".into(), json!([]));
        }
        let mut merged = s.clone();
        merged.extend(patch.clone());
        let room_changed = patch.contains_key("room_id") && pid(&patch, "room_id") != pid(&s, "room_id");
        let merged = self.normalize_series(merged, u.id, room_changed).await?;
        let fin: Obj = patch.keys().map(|k| (k.clone(), merged.get(k).cloned().unwrap_or(Value::Null))).collect();
        let from = m.series_date.clone().unwrap_or_else(|| m.start_at[..10].to_string());
        q(self.update_series(&s, &fin, &from, Some((m.id, start[..10].to_string())), u).await)
    }

    async fn pause_series(&self, s: &Obj, u: &User, reason: Option<&str>) -> Result<usize, sqlx::Error> {
        let sid = gi(s, "id").unwrap_or(0);
        let t = now_str();
        let mut tx = self.begin_write().await?;
        sqlx::query("UPDATE mt_series SET status = 'paused', paused_at = ?, paused_by = ?, pause_reason = ?, updated_at = ? WHERE id = ?")
            .bind(&t)
            .bind(u.id)
            .bind(reason)
            .bind(&t)
            .bind(sid)
            .execute(&mut *tx)
            .await?;
        let occ: Vec<(i64, String)> = sqlx::query_as(
            "SELECT id, start_at FROM mt_meetings m WHERE m.series_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.start_at > ? \
             AND COALESCE(m.series_date, substr(m.start_at, 1, 10)) >= ? \
             AND NOT EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance IS NOT NULL) ORDER BY m.start_at",
        )
        .bind(sid)
        .bind(&t)
        .bind(today_str())
        .fetch_all(&mut *tx)
        .await?;
        let mut recips = BTreeSet::new();
        let why = reason.map(|r| format!(" ({r})")).unwrap_or_default();
        for o in &occ {
            recips.extend(member_ids_c(&mut tx, o.0).await?);
            Self::remove_occurrence(&mut tx, o.0, &format!("tạm dừng cuộc họp lặp lại{why}"), u.id).await?;
        }
        tx.commit().await?;
        if let Some(first) = occ.first() {
            let why = reason.map(|r| format!(" — Lý do: {r}")).unwrap_or_default();
            let body = format!("Các lần họp từ {} tạm hoãn ({} lần){why}", fmt_d_vn(&first.1), occ.len());
            let to: Vec<i64> = recips.into_iter().collect();
            self.notify_series(s, &to, &format!("{} TẠM DỪNG cuộc họp lặp lại", self.name_of(Some(u.id)).await), Some(&body), u.id).await;
        }
        let dates: Vec<&str> = occ.iter().filter_map(|o| o.1.get(..10)).collect();
        self.audit(u.id, "meeting_series.pause", "meeting_series", Some(sid), &format!("Tạm dừng cuộc họp lặp lại: {}", gs(s, "title").unwrap_or_default()),
            Some(json!({"reason": reason, "removed": dates}))).await;
        Ok(occ.len())
    }

    async fn resume_series(&self, s: &Obj, u: &User) -> Result<Generated, sqlx::Error> {
        let sid = gi(s, "id").unwrap_or(0);
        let mut fresh = s.clone();
        fresh.insert("status".into(), json!("active"));
        let members = self.series_members(&fresh).await?;
        let (cal, horizon) = (self.calendar().await, self.horizon().await);
        let mut tx = self.begin_write().await?;
        sqlx::query("UPDATE mt_series SET status = 'active', paused_at = NULL, paused_by = NULL, pause_reason = NULL, updated_at = ? WHERE id = ?")
            .bind(now_str())
            .bind(sid)
            .execute(&mut *tx)
            .await?;
        let g = self.generate(&mut tx, &fresh, Some(u.id), None, &cal, &members, horizon).await?;
        tx.commit().await?;
        let next: Option<String> = sqlx::query_scalar(
            "SELECT start_at FROM mt_meetings WHERE series_id = ? AND deleted_at IS NULL AND status = 'scheduled' AND end_at >= ? ORDER BY start_at LIMIT 1",
        )
        .bind(sid)
        .bind(now_str())
        .fetch_optional(&self.db)
        .await?;
        let body = format!(
            "{} tại {}{}",
            text(&fresh),
            self.series_place_name(&fresh).await,
            next.map(|n| format!(" — lần kế tiếp: {}", fmt_dt_vn(&n))).unwrap_or_default()
        );
        self.notify_series(&fresh, &members, &format!("{} TIẾP TỤC cuộc họp lặp lại", self.name_of(Some(u.id)).await), Some(&body), u.id).await;
        self.audit(u.id, "meeting_series.resume", "meeting_series", Some(sid), &format!("Tiếp tục cuộc họp lặp lại: {}", gs(s, "title").unwrap_or_default()),
            Some(json!({"created": g.created.len()}))).await;
        Ok(g)
    }

    /// Hủy các lần (chưa điểm danh) từ ngày `from` và kết thúc chuỗi.
    pub(super) async fn end_series(&self, s: &Obj, u: &User, from: &str, reason: &str) -> Result<Value, sqlx::Error> {
        let sid = gi(s, "id").unwrap_or(0);
        let t = now_str();
        let horizon = self.horizon().await;
        let members = self.series_members(s).await?;
        let mut status = gs(s, "status").unwrap_or_default();
        let mut tx = self.begin_write().await?;
        let occ: Vec<(i64, String, Option<i64>, Option<i64>, Option<i64>)> = sqlx::query_as(
            "SELECT id, start_at, created_by, chair_id, secretary_id FROM mt_meetings m WHERE m.series_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled' \
             AND COALESCE(m.series_date, substr(m.start_at, 1, 10)) >= ? \
             AND NOT EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance IS NOT NULL) ORDER BY m.start_at",
        )
        .bind(sid)
        .bind(from)
        .fetch_all(&mut *tx)
        .await?;
        let mut recips = BTreeSet::new();
        for o in &occ {
            recips.extend([o.2, o.3, o.4].into_iter().flatten());
            recips.extend(member_ids_c(&mut tx, o.0).await?);
            sqlx::query("UPDATE mt_meetings SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ?, updated_at = ? WHERE id = ?")
                .bind(reason)
                .bind(u.id)
                .bind(&t)
                .bind(&t)
                .bind(o.0)
                .execute(&mut *tx)
                .await?;
            resolve_c(&mut tx, o.0, "đã hủy").await?;
            hist_c(&mut tx, o.0, Some(u.id), "cancel", &format!("hủy (kết thúc cuộc họp lặp lại từ ngày {}): {reason}", fmt_d_vn(from))).await?;
        }
        let mut upd = vec![
            ("end_mode", Val::Str("until".into())),
            ("until_date", Val::Str(add_days(from, -1))),
            ("count_limit", Val::Null),
            ("end_reason", Val::Str(reason.to_string())),
            ("updated_at", Val::Str(t.clone())),
        ];
        if from <= add_days(&today_str(), horizon).as_str() {
            upd.extend([("status", Val::Str("ended".into())), ("ended_at", Val::Str(t.clone())), ("ended_by", Val::Int(u.id))]);
            status = "ended".into();
        }
        update_conn(&mut tx, "mt_series", sid, &upd).await?;
        tx.commit().await?;
        recips.extend(members);
        let to: Vec<i64> = recips.into_iter().collect();
        self.notify_series(s, &to, &format!("{} đã HỦY cuộc họp lặp lại từ ngày {}", u.username, fmt_d_vn(from)),
            Some(&format!("{} lần họp bị hủy — Lý do: {reason}", occ.len())), u.id).await;
        let dates: Vec<&str> = occ.iter().filter_map(|o| o.1.get(..10)).collect();
        self.audit(u.id, "meeting_series.end", "meeting_series", Some(sid), &format!("Kết thúc cuộc họp lặp lại từ {}: {}", fmt_d_vn(from), gs(s, "title").unwrap_or_default()),
            Some(json!({"reason": reason, "cancelled": dates}))).await;
        Ok(json!({"cancelled": occ.len(), "cancelled_ids": occ.iter().map(|o| o.0).collect::<Vec<_>>(), "status": status}))
    }

    /// Tác vụ hằng ngày (chạy tay): với mọi chuỗi đang áp dụng — gỡ lần không còn khớp quy tắc, bố trí lại
    /// phòng khi đã trống, bổ sung lần còn thiếu, đánh dấu kết thúc khi hết lịch.
    pub(super) async fn generate_all(&self, actor: i64) -> Result<Value, sqlx::Error> {
        let (cal, horizon) = (self.calendar().await, self.horizon().await);
        let list: Vec<i64> = sqlx::query_scalar("SELECT id FROM mt_series WHERE deleted_at IS NULL AND status = 'active' ORDER BY id").fetch_all(&self.db).await?;
        let (mut series, mut created, mut removed, mut healed, mut ended) = (0, 0, 0, 0, 0);
        let (mut conflicts, mut errors) = (vec![], vec![]);
        for sid in list {
            series += 1;
            match self.generate_one(sid, actor, &cal, horizon).await {
                Ok((g, r, h, e)) => {
                    created += g.created.len();
                    conflicts.extend(g.conflicts);
                    removed += r;
                    healed += h;
                    ended += e as usize;
                }
                Err(x) => {
                    tracing::error!("meetings: lỗi sinh lịch chuỗi {sid}: {x}");
                    errors.push(json!({"series_id": sid, "error": "lỗi truy vấn"}));
                }
            }
        }
        Ok(json!({"series": series, "created": created, "removed": removed, "healed": healed, "ended": ended, "conflicts": conflicts, "errors": errors}))
    }

    async fn generate_one(&self, sid: i64, actor: i64, cal: &Calendar, horizon: i64) -> Result<(Generated, usize, usize, bool), sqlx::Error> {
        let Some(s) = self.series(sid).await? else { return Ok((Generated::default(), 0, 0, false)) };
        let members = self.series_members(&s).await?;
        let place = self.series_place_name(&s).await;
        let now = now_str();
        let valid: HashSet<String> = rule_dates(&rule_of(&s), &add_days(&today_str(), horizon + 400), cal).into_iter().collect();
        let mut tx = self.begin_write().await?;
        // Gỡ lần chưa diễn ra (chưa sửa riêng, chưa điểm danh) không còn khớp quy tắc, VD ngày lễ mới khai báo.
        let occ: Vec<(i64, String, String, String)> = sqlx::query_as(
            "SELECT id, series_date, start_at, title FROM mt_meetings m WHERE m.series_id = ? AND m.deleted_at IS NULL AND m.status = 'scheduled' \
             AND m.start_at > ? AND m.series_date >= ? AND m.series_detached = 0 \
             AND NOT EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance IS NOT NULL) ORDER BY m.start_at",
        )
        .bind(sid)
        .bind(&now)
        .bind(today_str())
        .fetch_all(&mut *tx)
        .await?;
        let mut gone = vec![];
        for o in occ.into_iter().filter(|o| !valid.contains(&o.1)) {
            let holiday = cal.is_holiday(&o.1);
            let who = member_ids_c(&mut tx, o.0).await?;
            Self::remove_occurrence(&mut tx, o.0, if holiday { "trùng ngày nghỉ lễ" } else { "không còn khớp quy tắc lặp lại" }, actor).await?;
            gone.push((o, who, holiday));
        }
        // Lần "Chưa bố trí phòng" do trùng → phòng đã trống thì bố trí lại.
        let mut healed: Vec<(i64, String, String)> = vec![];
        if pid(&s, "room_id").is_some() {
            let waiting: Vec<(i64, String, String, String)> = sqlx::query_as(
                "SELECT m.id, m.start_at, m.end_at, m.title FROM mt_series_issues i JOIN mt_meetings m ON m.id = i.meeting_id \
                 WHERE i.series_id = ? AND i.resolved_at IS NULL AND m.deleted_at IS NULL AND m.status = 'scheduled' \
                 AND m.series_detached = 0 AND m.room_id IS NULL AND m.start_at > ? GROUP BY m.id",
            )
            .bind(sid)
            .bind(&now)
            .fetch_all(&mut *tx)
            .await?;
            for m in waiting {
                let p = self.place_for(&mut tx, &s, &m.1, &m.2, m.0).await?;
                if p.issue.is_some() {
                    continue;
                }
                update_conn(&mut tx, "mt_meetings", m.0, &[
                    ("room_id", p.room_id.map(Val::Int).unwrap_or(Val::Null)),
                    ("location", p.location.map(Val::Str).unwrap_or(Val::Null)),
                    ("updated_at", Val::Str(now_str())),
                ])
                .await?;
                resolve_c(&mut tx, m.0, "phòng đã trống — tự động bố trí lại").await?;
                hist_c(&mut tx, m.0, None, "series", &format!("phòng “{place}” đã trống — tự động bố trí lại phòng họp")).await?;
                healed.push((m.0, m.1, m.3));
            }
        }
        let g = self.generate(&mut tx, &s, Some(actor), None, cal, &members, horizon).await?;
        let finished = Self::is_finished(&s, cal, horizon);
        if finished {
            let t = now_str();
            sqlx::query("UPDATE mt_series SET status = 'ended', ended_at = ?, end_reason = 'Hết lịch theo quy tắc lặp lại', updated_at = ? WHERE id = ?")
                .bind(&t)
                .bind(&t)
                .bind(sid)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        let removed = gone.len();
        for (o, who, holiday) in gone {
            let mut head = s.clone();
            head.insert("title".into(), json!(o.3));
            let why = if holiday { "Trùng ngày nghỉ lễ" } else { "Lịch lặp lại đã thay đổi" };
            self.notify_series(&head, &who, &format!("Không họp ngày {}", fmt_d_vn(&o.2)), Some(why), 0).await;
        }
        for (mid, start, _) in &healed {
            if let Some(m) = self.get(*mid).await? {
                let who = self.member_ids(m.id).await?;
                self.notify(&m, &who, &format!("Đã bố trí phòng {place}"), Some(&fmt_dt_vn(start)), 0).await;
            }
        }
        if !g.conflicts.is_empty() {
            let body = g.conflicts.iter().map(|c| format!("{}: {}", fmt_dm(c["date"].as_str().unwrap_or("")), c["detail"].as_str().unwrap_or(""))).collect::<Vec<_>>().join("; ");
            let to: Vec<i64> = [pid(&s, "created_by"), pid(&s, "secretary_id")].into_iter().flatten().collect();
            self.notify_series(&s, &to, "Lịch họp lặp lại bị trùng phòng", Some(&body), 0).await;
        }
        Ok((g, removed, healed.len(), finished))
    }

    /// `series` + `series_issue` cho trang chi tiết cuộc họp.
    pub(super) async fn series_detail_of(&self, u: &User, m: &MeetingRow) -> Result<(Value, Value), sqlx::Error> {
        let Some(sid) = m.series_id else { return Ok((Value::Null, Value::Null)) };
        let Some(s) = self.series(sid).await? else { return Ok((Value::Null, Value::Null)) };
        let info = json!({"id": sid, "title": s.get("title"), "rule_text": text(&s), "status": s.get("status"),
            "can_manage": can_manage_series(u, &s), "detached": m.series_detached != 0});
        let issue = sqlx::query("SELECT * FROM mt_series_issues WHERE meeting_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1")
            .bind(m.id)
            .fetch_optional(&self.db)
            .await?;
        let issue = match issue {
            Some(r) => {
                let mut v = row_json(&r);
                let title = match v["conflict_meeting_id"].as_i64() {
                    Some(c) => self.visible_title(u, c).await?,
                    None => Value::Null,
                };
                v["conflict_title"] = title;
                v
            }
            None => Value::Null,
        };
        Ok((info, issue))
    }
    /// Tiêu đề cuộc gây trùng; người không có quyền xem chỉ thấy "Đã có lịch".
    async fn visible_title(&self, u: &User, mid: i64) -> Result<Value, sqlx::Error> {
        Ok(match self.get(mid).await? {
            Some(o) if self.can_view(u, &o).await? => json!(o.title),
            _ => json!("Đã có lịch"),
        })
    }
    pub(super) async fn shape_conflicts(&self, u: &User, mut list: Vec<Value>) -> Result<Vec<Value>, sqlx::Error> {
        for c in &mut list {
            let title = match c["conflict_meeting_id"].as_i64() {
                // id 0 = lượt đặt phòng (phân hệ booking)
                Some(id) if id > 0 => self.visible_title(u, id).await?,
                _ => Value::Null,
            };
            c["conflict_title"] = title;
        }
        Ok(list)
    }
}

// ═══════════════════════════════════════ API /api/meetings/series… ═══════════════════════════════
/// Nhãn vai trò, riêng vai lãnh đạo theo `org.leadership`.
async fn roles_json(db: &SqlitePool) -> Value {
    let mut m: Map<String, Value> = SERIES_ROLES.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    m.insert("director".into(), json!(cau_hinh::ban_lanh_dao(db).await));
    Value::Object(m)
}

/// Khối `series` của `/meta`.
pub(super) async fn meta(svc: &MeetingService) -> Value {
    let obj = |t: &[(&str, &str)]| Value::Object(t.iter().map(|(k, v)| (k.to_string(), json!(v))).collect());
    json!({"horizonDays": svc.horizon().await, "roles": roles_json(&svc.db).await, "statuses": obj(STATUS), "freqs": obj(FREQ)})
}

fn hhmm_ok(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && b.iter().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit()) && &s[..2] < "24" && &s[3..] < "60"
}
fn date_field(b: &Value, k: &str, label: &str) -> Result<Option<Value>, String> {
    match b.get(k) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(Value::Null)),
        Some(Value::String(s)) if s.is_empty() => Ok(Some(Value::Null)),
        Some(v) => {
            let s: String = v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string()).chars().take(10).collect();
            let ok = s.len() == 10 && s.bytes().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == b'-' } else { c.is_ascii_digit() });
            if ok { Ok(Some(json!(s))) } else { Err(format!("{label} không phải ngày hợp lệ")) }
        }
    }
}

/// Lỗi biểu mẫu: (trường, thông điệp). `form` = lỗi chung, không kèm `details`.
type Invalid = (&'static str, String);
fn invalid_resp((key, msg): Invalid) -> Response {
    if key == "form" {
        return into_resp(bad(msg));
    }
    (StatusCode::BAD_REQUEST, Json(json!({"error": msg, "details": {key: msg}}))).into_response()
}

/// Đọc dữ liệu chuỗi từ biểu mẫu: mẫu cuộc họp + quy tắc; giờ lấy từ start_at/end_at hoặc start_time/end_time.
fn read_body(b: &Value, partial: bool) -> Result<Obj, Invalid> {
    let mut out = Obj::new();
    let tpl = validate_meeting(b, true).map_err(|m| ("form", m))?;
    if !partial {
        for (k, label) in [("title", "Tiêu đề"), ("kind", "Loại cuộc họp")] {
            if val_of(&tpl, k).is_none() {
                return Err((k, format!("{label} là bắt buộc")));
            }
        }
    }
    for (k, v) in &tpl {
        if *k != "start_at" && *k != "end_at" {
            out.insert((*k).into(), match v {
                Val::Null => Value::Null,
                Val::Int(n) => json!(n),
                Val::Str(s) => json!(s),
            });
        }
    }
    match b.get("freq") {
        None if !partial => return Err(("freq", "Kiểu lặp lại là bắt buộc".into())),
        None => {}
        Some(Value::String(s)) if ["daily", "weekly", "monthly"].contains(&s.as_str()) => {
            out.insert("freq".into(), json!(s));
        }
        Some(_) => return Err(("freq", "Kiểu lặp lại không hợp lệ".into())),
    }
    for (k, min, max, label) in [
        ("interval_n", 1, 12, "Chu kỳ lặp"), ("month_day", 1, 31, "Ngày trong tháng"), ("nth", -1, 5, "Tuần thứ"),
        ("nth_weekday", 1, 7, "Thứ"), ("count_limit", 1, 1000, "Số lần họp"),
    ] {
        match get_int(b, k, label).map_err(|m| (k, m))? {
            None => {}
            Some(Val::Int(n)) if n < min => return Err((k, format!("{label} tối thiểu {min}"))),
            Some(Val::Int(n)) if n > max => return Err((k, format!("{label} tối đa {max}"))),
            Some(Val::Int(n)) => {
                out.insert(k.into(), json!(n));
            }
            Some(_) => {
                out.insert(k.into(), Value::Null);
            }
        }
    }
    if let Some(v) = b.get("weekdays") {
        match v {
            Value::Array(a) => out.insert("weekdays".into(), json!(a.iter().filter_map(to_i64).collect::<Vec<_>>())),
            Value::Null => out.insert("weekdays".into(), Value::Null),
            _ => return Err(("weekdays", "Các thứ trong tuần phải là danh sách".into())),
        };
    }
    for (k, allowed, label) in [("monthly_mode", &["day", "nth"][..], "Kiểu lặp hằng tháng"), ("end_mode", &["never", "until", "count"][..], "Điều kiện kết thúc")] {
        match b.get(k) {
            None => {}
            Some(Value::Null) => {
                out.insert(k.into(), Value::Null);
            }
            Some(Value::String(s)) if s.is_empty() => {
                out.insert(k.into(), Value::Null);
            }
            Some(Value::String(s)) if allowed.contains(&s.as_str()) => {
                out.insert(k.into(), json!(s));
            }
            Some(_) => return Err((k, format!("{label} không hợp lệ"))),
        }
    }
    if let Some(v) = date_field(b, "until_date", "Ngày kết thúc").map_err(|m| ("until_date", m))? {
        out.insert("until_date".into(), v);
    }
    if let Some(v) = b.get("skip_holidays") {
        out.insert("skip_holidays".into(), if v.is_null() { Value::Null } else { json!(truthy(v) as i64) });
    }
    if b.get("start_at").is_some() || b.get("end_at").is_some() {
        let dt = |k: &'static str, label: &str| match get_dt(b, k, label, true).map_err(|m| (k, m))? {
            Some(Val::Str(s)) => Ok::<String, Invalid>(s),
            _ => Err((k, format!("{label} là bắt buộc"))),
        };
        let (s, e) = (dt("start_at", "Thời gian bắt đầu")?, dt("end_at", "Thời gian kết thúc")?);
        check_times(&s, &e).map_err(|m| ("form", m))?;
        if s.get(..10) != e.get(..10) {
            return Err(("form", "Cuộc họp lặp lại phải bắt đầu và kết thúc trong cùng một ngày".into()));
        }
        out.insert("start_date".into(), json!(&s[..10]));
        out.insert("start_time".into(), json!(hm(&s)));
        out.insert("end_time".into(), json!(hm(&e)));
    } else {
        match date_field(b, "start_date", "Ngày bắt đầu").map_err(|m| ("start_date", m))? {
            Some(v) if !v.is_null() => {
                out.insert("start_date".into(), v);
            }
            _ if !partial => return Err(("start_date", "Ngày bắt đầu là bắt buộc".into())),
            _ => {}
        }
        for (k, label) in [("start_time", "Giờ bắt đầu"), ("end_time", "Giờ kết thúc")] {
            match b.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                Some(s) if hhmm_ok(s) => {
                    out.insert(k.into(), json!(s));
                }
                Some(_) => return Err((k, format!("{label} không đúng định dạng"))),
                None if !partial => return Err((k, format!("{label} là bắt buộc"))),
                None => {}
            }
        }
    }
    for k in ["member_ids", "member_dept_ids"] {
        if b.get(k).is_some() {
            out.insert(k.into(), json!(uniq(ids_of(b, k))));
        }
    }
    if let Some(r) = b.get("member_roles") {
        out.insert("member_roles".into(), if r.is_array() { r.clone() } else { json!([]) });
    }
    if pid(&out, "room_id").is_some() {
        out.insert("location".into(), Value::Null);
    }
    Ok(out)
}

fn empty_lists() -> Obj {
    ["member_ids", "member_dept_ids", "member_roles"].iter().map(|k| (k.to_string(), json!([]))).collect()
}

async fn load_series(svc: &MeetingService, u: &User, sid: i64) -> Result<Obj, Response> {
    let s = q(svc.series(sid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy cuộc họp lặp lại")))?;
    if !q(can_view_series(svc, u, &s).await)? {
        return Err(into_resp(forbidden("Bạn không có quyền xem cuộc họp lặp lại này")));
    }
    Ok(s)
}
async fn can_view_series(svc: &MeetingService, u: &User, s: &Obj) -> Result<bool, sqlx::Error> {
    if u.can(PERM_VIEW_ALL) || on(s, "in_week_schedule") || ["created_by", "chair_id", "secretary_id"].iter().any(|k| gi(s, k) == Some(u.id)) {
        return Ok(true);
    }
    Ok(sqlx::query_scalar::<_, i64>("SELECT 1 FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id WHERE m.series_id = ? AND x.user_id = ? LIMIT 1")
        .bind(gi(s, "id"))
        .bind(u.id)
        .fetch_optional(&svc.db)
        .await?
        .is_some())
}
fn need_manage(u: &User, s: &Obj) -> Result<(), Response> {
    if can_manage_series(u, s) { Ok(()) } else { Err(into_resp(forbidden("Chỉ người tạo, chủ trì hoặc thư ký của cuộc họp lặp lại được thực hiện"))) }
}

fn series_sql() -> String {
    let occ = "FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'scheduled'";
    format!(
        "SELECT s.*, rm.name AS room_name, cu.full_name AS chair_name, su.full_name AS secretary_name, d.name AS department_name, \
         (SELECT COUNT(*) {occ} AND m.end_at < ?1) AS held_count, (SELECT COUNT(*) {occ} AND m.end_at >= ?1) AS upcoming_count, \
         (SELECT COUNT(*) FROM mt_meetings m WHERE m.series_id = s.id AND m.deleted_at IS NULL AND m.status = 'cancelled') AS cancelled_count, \
         (SELECT MIN(m.start_at) {occ} AND m.end_at >= ?1) AS next_at, (SELECT m.id {occ} AND m.end_at >= ?1 ORDER BY m.start_at LIMIT 1) AS next_id, \
         (SELECT COUNT(DISTINCT i.meeting_id) FROM mt_series_issues i JOIN mt_meetings m ON m.id = i.meeting_id WHERE i.series_id = s.id AND i.resolved_at IS NULL \
            AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ?1) AS issue_count \
         FROM mt_series s LEFT JOIN mt_rooms rm ON rm.id = s.room_id LEFT JOIN users cu ON cu.id = s.chair_id LEFT JOIN users su ON su.id = s.secretary_id \
         LEFT JOIN departments d ON d.id = s.department_id WHERE s.deleted_at IS NULL"
    )
}
fn decorate_series(mut v: Value, u: &User) -> Value {
    let Value::Object(o) = &mut v else { return v };
    for k in JSON_KEYS {
        let a = jarr(o.get(*k));
        o.insert((*k).into(), Value::Array(a));
    }
    let get = |k: &str| gs(o, k).unwrap_or_default();
    let (freq, kind, status) = (get("freq"), get("kind"), get("status"));
    let place = gs(o, "room_name").or_else(|| gs(o, "location")).unwrap_or_default();
    let rt = text(o);
    let manage = can_manage_series(u, o);
    o.insert("rule_text".into(), json!(rt));
    o.insert("freq_name".into(), json!(lookup(FREQ, &freq).unwrap_or(&freq)));
    o.insert("kind_name".into(), json!(kind_name(&kind)));
    o.insert("status_name".into(), json!(lookup(STATUS, &status).unwrap_or(&status)));
    o.insert("place".into(), json!(place));
    o.insert("can_manage".into(), json!(manage));
    v
}

#[derive(serde::Deserialize)]
struct SeriesQ {
    status: Option<String>,
    scope: Option<String>,
    q: Option<String>,
}

async fn series_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<SeriesQ>) -> Out {
    let mut sql = series_sql();
    // Chỉ ghép số nguyên (id người dùng) và hằng; giá trị người dùng nhập đều được bind.
    if !u.can(PERM_VIEW_ALL) {
        sql.push_str(&format!(
            " AND (s.in_week_schedule = 1 OR s.created_by = {0} OR s.chair_id = {0} OR s.secretary_id = {0} \
              OR EXISTS (SELECT 1 FROM mt_meetings m2 JOIN mt_members x2 ON x2.meeting_id = m2.id WHERE m2.series_id = s.id AND x2.user_id = {0}))",
            u.id
        ));
    }
    if p.scope.as_deref() == Some("mine") {
        sql.push_str(&format!(" AND (s.created_by = {0} OR s.chair_id = {0} OR s.secretary_id = {0})", u.id));
    }
    let status = p.status.filter(|s| lookup(STATUS, s).is_some());
    let like = p.q.filter(|s| !s.is_empty()).map(|s| format!("%{s}%"));
    sql.push_str(" AND (?2 IS NULL OR s.status = ?2) AND (?3 IS NULL OR s.title LIKE ?3)");
    sql.push_str(" ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, s.start_time, s.title");
    let rows = q(sqlx::query(sqlx::AssertSqlSafe(sql)).bind(now_str()).bind(status).bind(like).fetch_all(&svc.db).await)?;
    ok(json!(rows.iter().map(|r| decorate_series(row_json(r), &u)).collect::<Vec<_>>()))
}

async fn series_preview(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let mut from = today_str();
    let base = match b.get("series_id").and_then(to_i64) {
        Some(id) => match q(svc.series(id).await)? {
            Some(s) if q(can_view_series(&svc, &u, &s).await)? => Some(s),
            _ => None,
        },
        None => None,
    };
    let invalid = |m: String| ok(json!({ "invalid": m }));
    let mut body = match read_body(&b, base.is_some()) {
        Ok(x) => x,
        Err((_, m)) => return invalid(m),
    };
    if let Some(base) = &base {
        // Sửa chuỗi: ngày trên biểu mẫu là "áp dụng từ"; chuỗi đã bắt đầu thì giữ ngày bắt đầu gốc.
        let td = today_str();
        let fd = gs(&body, "start_date").filter(|d| *d > td).unwrap_or_else(|| td.clone());
        body.remove("start_date");
        let bsd = gs(base, "start_date").unwrap_or_default();
        if bsd > td || fd < bsd {
            body.insert("start_date".into(), json!(fd));
        }
        if fd > from {
            from = fd;
        }
    }
    let room_changed = base.as_ref().map_or(true, |s| body.contains_key("room_id") && pid(&body, "room_id") != pid(s, "room_id"));
    let mut x = empty_lists();
    if let Some(s) = &base {
        x.extend(s.clone());
    }
    x.extend(body);
    let x = match svc.normalize_series(x, u.id, room_changed).await {
        Ok(x) => x,
        Err(resp) if resp.status() == StatusCode::BAD_REQUEST => {
            let bytes = axum::body::to_bytes(resp.into_body(), 65536).await.unwrap_or_default();
            let v: Value = serde_json::from_slice(&bytes).unwrap_or_default();
            return invalid(v["error"].as_str().unwrap_or_default().to_string());
        }
        Err(resp) => return Err(resp),
    };
    let cal = svc.calendar().await;
    let horizon = svc.horizon().await;
    let to = add_days(&today_str(), horizon);
    let rule = rule_of(&x);
    if rule.start_date > from {
        from = rule.start_date.clone();
    }
    let n = now_str();
    let dates: Vec<String> = rule_dates(&rule, &to, &cal).into_iter().filter(|d| *d >= from && format!("{d} {}:00", rule.end_time) > n).collect();
    let mut all = rule.clone();
    all.skip_holidays = false;
    let no_holidays = Calendar { holidays: HashSet::new(), ..cal.clone() };
    let plain: Vec<String> = rule_dates(&all, &to, &no_holidays).into_iter().filter(|d| *d >= from).collect();
    let hol: HashMap<String, Option<String>> = sqlx::query_as::<_, (String, Option<String>)>("SELECT date, name FROM holidays WHERE date BETWEEN ? AND ?")
        .bind(&from)
        .bind(&to)
        .fetch_all(&svc.db)
        .await
        .unwrap_or_default()
        .into_iter()
        .collect();
    let skipped: Vec<Value> = plain.iter().filter(|d| hol.contains_key(*d) && !dates.contains(d)).map(|d| json!({"date": d, "name": hol[d]})).collect();
    let mut conflicts = vec![];
    if let Some(rid) = pid(&x, "room_id") {
        let sid = base.as_ref().and_then(|s| gi(s, "id")).unwrap_or(0);
        for d in &dates {
            let (start, end) = (format!("{d} {}:00", rule.start_time), format!("{d} {}:00", rule.end_time));
            let rc: Option<(i64, String, String, String)> = q(sqlx::query_as(
                "SELECT m.id, m.title, m.start_at, m.end_at FROM mt_meetings m WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id = ? \
                 AND m.start_at < ? AND m.end_at > ? AND (? = 0 OR COALESCE(m.series_id, 0) <> ?) ORDER BY m.start_at LIMIT 1",
            )
            .bind(rid)
            .bind(&end)
            .bind(&start)
            .bind(sid)
            .bind(sid)
            .fetch_optional(&svc.db)
            .await)?;
            if let Some(c) = rc {
                conflicts.push(json!({"date": d, "start_at": start, "end_at": end, "conflict_meeting_id": c.0, "conflict_title": c.1, "conflict_start": c.2, "conflict_end": c.3}));
            }
        }
    }
    let count = q(svc.series_members(&x).await)?.len() as i64;
    let room = match pid(&x, "room_id") {
        Some(r) => q(svc.get_room(r).await)?,
        None => None,
    };
    let cap = room.and_then(|r| r.capacity.filter(|c| *c > 0 && count > *c).map(|c| format!("Số thành phần ({count}) vượt sức chứa phòng ({c})")));
    let conflicts = q(svc.shape_conflicts(&u, conflicts).await)?;
    ok(json!({"rule_text": text(&x), "horizon_days": horizon, "dates": dates, "total": dates.len(), "skipped_holidays": skipped,
        "conflicts": conflicts, "member_count": count, "capacity_warning": cap}))
}

async fn emit_created(gw: &Gateway, svc: &MeetingService, mids: &[i64], actor: i64) {
    for id in mids {
        gw.emit(svc, "meeting.created", *id, actor).await;
    }
}

async fn series_create(State(gw): State<Gateway>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let mut body = read_body(&b, false).map_err(invalid_resp)?;
    if gs(&body, "start_date").map_or(true, |d| d < today_str()) {
        return Err(into_resp(bad("Ngày bắt đầu lặp lại không được trước hôm nay")));
    }
    if gs(&body, "kind").as_deref() == Some("flag_ceremony") && b.get("all_staff").is_none() {
        body.insert("all_staff".into(), json!(1));
    }
    let mut x = empty_lists();
    x.extend(body);
    let mut data = svc.normalize_series(x, u.id, true).await?;
    data.insert("created_by".into(), json!(u.id));
    let name = svc.name_of(Some(u.id)).await;
    let (mut out, mids) = q(svc.create_series(data, u.id, &name, true).await)?;
    // Đính kèm tệp (đã tải lên, chưa gắn) vào lần họp đầu tiên.
    if let Some(first) = out["first_meeting_id"].as_i64() {
        for fid in ids_of(&b, "file_ids") {
            q(sqlx::query("UPDATE files SET entity = 'meeting', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL")
                .bind(first)
                .bind(fid)
                .bind(u.id)
                .execute(&svc.db)
                .await)?;
        }
    }
    emit_created(&gw, &svc, &mids, u.id).await;
    let c = out["conflicts"].as_array().cloned().unwrap_or_default();
    out["conflicts"] = json!(q(svc.shape_conflicts(&u, c).await)?);
    ok(out)
}

async fn series_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(sid): Path<i64>) -> Out {
    let s0 = load_series(&svc, &u, sid).await?;
    let now = now_str();
    let row = q(sqlx::query(sqlx::AssertSqlSafe(format!("{} AND s.id = ?2", series_sql()))).bind(&now).bind(sid).fetch_one(&svc.db).await)?;
    let mut s = decorate_series(row_json(&row), &u);
    s["created_by_name"] = json!(svc.name_of(gi(&s0, "created_by")).await);
    s["member_count"] = json!(q(svc.series_members(&s0).await)?.len());
    let roles = roles_json(&svc.db).await;
    s["role_names"] = json!(strs(&s0, "member_roles").iter().filter_map(|r| roles[r.as_str()].as_str()).collect::<Vec<_>>());
    let depts = ids(&s0, "member_dept_ids");
    let mut names: Vec<String> = vec![];
    if !depts.is_empty() {
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT name FROM departments WHERE id IN (");
        let mut sep = qb.separated(", ");
        for d in &depts {
            sep.push_bind(*d);
        }
        qb.push(")");
        names = q(qb.build_query_scalar().fetch_all(&svc.db).await)?;
    }
    s["dept_names"] = json!(names);
    for (key, cond, order, limit) in [("upcoming", ">=", "ASC", 500), ("past", "<", "DESC", 200)] {
        let sql = format!(
            "SELECT m.id, m.title, m.start_at, m.end_at, m.status, m.cancel_reason, m.series_date, m.series_detached, m.room_id, m.location, \
             m.created_by, m.chair_id, m.secretary_id, m.in_week_schedule, r.name AS room_name, \
             CASE WHEN COALESCE(m.minutes, '') <> '' THEN 1 ELSE 0 END AS has_minutes, \
             (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id) AS member_count, \
             (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance = 'present') AS present_count, \
             (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance = 'late') AS late_count, \
             (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.attendance = 'absent') AS absent_count, \
             (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.response = 'decline') AS decline_count, \
             (SELECT COUNT(*) FROM mt_conclusions c WHERE c.meeting_id = m.id AND c.deleted_at IS NULL) AS conclusion_count, \
             (SELECT COUNT(*) FROM mt_series_issues i WHERE i.meeting_id = m.id AND i.resolved_at IS NULL) AS issue_open \
             FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id WHERE m.series_id = ? AND m.deleted_at IS NULL AND m.end_at {cond} ? \
             ORDER BY m.start_at {order} LIMIT {limit}"
        );
        let rows = q(sqlx::query(sqlx::AssertSqlSafe(sql)).bind(sid).bind(&now).fetch_all(&svc.db).await)?;
        let mut list = vec![];
        for r in &rows {
            let v = row_json(r);
            if let Some(m) = q(svc.get(v["id"].as_i64().unwrap_or(0)).await)? {
                if q(svc.can_view(&u, &m).await)? {
                    list.push(v);
                }
            }
        }
        s[key] = Value::Array(list);
    }
    let issues = q(sqlx::query(
        "SELECT i.*, m.title, m.start_at, m.end_at, m.location, c.title AS conflict_title, c.start_at AS conflict_start, c.end_at AS conflict_end \
         FROM mt_series_issues i JOIN mt_meetings m ON m.id = i.meeting_id LEFT JOIN mt_meetings c ON c.id = i.conflict_meeting_id \
         WHERE i.series_id = ? AND i.resolved_at IS NULL AND m.deleted_at IS NULL AND m.status = 'scheduled' AND m.end_at >= ? ORDER BY m.start_at",
    )
    .bind(sid)
    .bind(&now)
    .fetch_all(&svc.db)
    .await)?;
    s["issues"] = json!(q(svc.shape_conflicts(&u, issues.iter().map(row_json).collect()).await)?);
    let manage = can_manage_series(&u, &s0);
    let st = gs(&s0, "status").unwrap_or_default();
    s["perm"] = json!({"manage": manage, "edit": manage && st != "ended", "pause": manage && st == "active", "resume": manage && st == "paused", "end": manage && st != "ended"});
    s["horizon_days"] = json!(svc.horizon().await);
    ok(s)
}

async fn series_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let s = load_series(&svc, &u, sid).await?;
    need_manage(&u, &s)?;
    if gs(&s, "status").as_deref() == Some("ended") {
        return Err(into_resp(bad("Cuộc họp lặp lại đã kết thúc")));
    }
    let mut body = read_body(&b, true).map_err(invalid_resp)?;
    let td = today_str();
    let mut from: String = b.get("from_date").and_then(Value::as_str).filter(|x| !x.is_empty()).map(str::to_string)
        .or_else(|| gs(&body, "start_date")).unwrap_or_else(|| td.clone()).chars().take(10).collect();
    if from.len() != 10 || !from.bytes().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == b'-' } else { c.is_ascii_digit() }) {
        return Err(into_resp(bad("Ngày áp dụng không hợp lệ")));
    }
    if from < td {
        from = td.clone();
    }
    // Chuỗi chưa bắt đầu: ngày áp dụng là ngày bắt đầu mới; đã bắt đầu: giữ ngày bắt đầu gốc (mốc chu kỳ, số lần).
    body.remove("start_date");
    let sd = gs(&s, "start_date").unwrap_or_default();
    if sd > td || from < sd {
        body.insert("start_date".into(), json!(from));
        if sd < from {
            from = sd;
        }
    }
    if gs(&body, "kind").as_deref() == Some("flag_ceremony") && b.get("all_staff").is_none() {
        body.remove("all_staff");
    }
    let mut merged = s.clone();
    merged.extend(body.clone());
    let room_changed = body.contains_key("room_id") && pid(&body, "room_id") != pid(&s, "room_id");
    let merged = svc.normalize_series(merged, u.id, room_changed).await?;
    let mut patch = Obj::new();
    for k in TEMPLATE_KEYS.iter().chain(RULE_KEYS).chain(["member_ids", "member_dept_ids", "member_roles"].iter()) {
        if body.contains_key(*k) || (RULE_KEYS.contains(k) && body.contains_key("freq")) {
            patch.insert((*k).into(), merged.get(*k).cloned().unwrap_or(Value::Null));
        }
    }
    let mut out = q(svc.update_series(&s, &patch, &from, None, &u).await)?;
    let c = out["conflicts"].as_array().cloned().unwrap_or_default();
    out["conflicts"] = json!(q(svc.shape_conflicts(&u, c).await)?);
    out["ok"] = json!(true);
    ok(out)
}

async fn series_pause(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let s = load_series(&svc, &u, sid).await?;
    need_manage(&u, &s)?;
    if gs(&s, "status").as_deref() != Some("active") {
        return Err(into_resp(bad("Chỉ tạm dừng được cuộc họp lặp lại đang áp dụng")));
    }
    let b = body.map(|j| j.0).unwrap_or(Value::Null);
    let reason = match get_str(&b, "reason", 1000, "reason", false).map_err(|m| into_resp(bad(m)))? {
        Some(Val::Str(r)) if !r.is_empty() => Some(r),
        _ => None,
    };
    let n = q(svc.pause_series(&s, &u, reason.as_deref()).await)?;
    ok(json!({"ok": true, "removed": n}))
}

async fn series_resume(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let s = load_series(&svc, &u, sid).await?;
    need_manage(&u, &s)?;
    if gs(&s, "status").as_deref() != Some("paused") {
        return Err(into_resp(bad("Cuộc họp lặp lại không ở trạng thái tạm dừng")));
    }
    let g = q(svc.resume_series(&s, &u).await)?;
    let n = g.created.len();
    let c = q(svc.shape_conflicts(&u, g.conflicts).await)?;
    ok(json!({"ok": true, "created": n, "conflicts": c}))
}

async fn series_end(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let s = load_series(&svc, &u, sid).await?;
    need_manage(&u, &s)?;
    if gs(&s, "status").as_deref() == Some("ended") {
        return Err(into_resp(bad("Cuộc họp lặp lại đã kết thúc")));
    }
    let from = date_field(&b, "from_date", "Từ ngày").map_err(|m| into_resp(bad(m)))?.and_then(|v| v.as_str().map(str::to_string));
    let reason = match get_str(&b, "reason", 2000, "Lý do", true).map_err(|m| into_resp(bad(m)))? {
        Some(Val::Str(r)) => r,
        _ => return Err(into_resp(bad("Lý do là bắt buộc"))),
    };
    let from = from.unwrap_or_else(today_str);
    if from < today_str() {
        return Err(into_resp(bad("Chỉ hủy được các lần họp từ hôm nay trở đi")));
    }
    let mut out = q(svc.end_series(&s, &u, &from, &reason).await)?;
    out["ok"] = json!(true);
    ok(out)
}

// ── Lịch họp cố định hằng tuần & tác vụ sinh lịch (quản trị) ───────────────────────────────────
/// (tiêu đề, loại, bắt đầu, kết thúc, toàn cơ quan, vai trò, phòng, nhãn thành phần, nội dung)
type Fixed = (&'static str, &'static str, &'static str, &'static str, bool, &'static [&'static str], Option<&'static str>, Option<&'static str>, &'static str);
const FIXED_WEEKLY: &[Fixed] = &[
    ("Chào cờ đầu tuần", "flag_ceremony", "07:15", "07:30", true, &[], None, None, "Lễ chào cờ đầu tuần."),
    ("Họp cơ quan đầu tuần", "weekly_briefing", "07:30", "09:00", true, &[], None, None,
        "Đánh giá kết quả công tác tuần trước; triển khai nhiệm vụ trọng tâm trong tuần."),
    ("Họp cán bộ quản lý", "weekly_briefing", "09:00", "10:30", false, &["director", "manager"], Some("Phòng họp lớn"),
        Some("Ban Giám đốc; Trưởng phòng, Tổ trưởng (phụ trách) các phòng, tổ"),
        "Ban Giám đốc họp với cán bộ quản lý: tiến độ công việc, dự án; các vướng mắc cần chỉ đạo."),
];

async fn series_fixed(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    if !(u.is_admin || u.can(PERM_FIXED)) {
        return Err(into_resp(forbidden("Chỉ quản trị hệ thống được tạo lịch họp cố định hằng tuần")));
    }
    let notify = body.map_or(true, |j| j.0.get("notify") != Some(&Value::Bool(false)));
    // Thư ký lịch họp theo bảng phân công NGOÀI KHO (data/phan-cong.json → meetings.thu_ky_lich_hop);
    // không khai báo / không có tài khoản ⇒ tài khoản admin, rồi tới chính người bấm.
    let mut names: Vec<String> = crate::phan_cong::one("meetings", "thu_ky_lich_hop").into_iter().collect();
    names.push("admin".to_string());
    let mut sec = None;
    for name in names {
        sec = q(sqlx::query_scalar::<_, i64>("SELECT id FROM users WHERE username = ? AND status = 'active' AND deleted_at IS NULL")
            .bind(&name)
            .fetch_optional(&svc.db)
            .await)?;
        if sec.is_some() {
            break;
        }
    }
    let sec = sec.unwrap_or(u.id);
    let director = svc.director_id().await;
    // Phòng đầu mối của lịch cố định: `meetings.config.office_dept_code`, mặc định như cũ; không có thì để trống.
    let cfg = cau_hinh::doc_khoa(&svc.db, "meetings.config").await;
    let office = cfg["office_dept_code"].as_str().map(str::trim).filter(|x| !x.is_empty()).unwrap_or(cau_hinh::MA_PHONG_TL_MAC_DINH);
    let hcth: Option<i64> = q(sqlx::query_scalar("SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL").bind(office).fetch_optional(&svc.db).await)?;
    let lanh_dao = cau_hinh::ban_lanh_dao(&svc.db).await;
    let thay = |t: &str| t.replace(cau_hinh::BAN_LANH_DAO_MAC_DINH, &lanh_dao);
    let key = |x: &str| x.to_lowercase().split_whitespace().collect::<Vec<_>>().join(" ");
    let existing: Vec<(i64, String)> = q(sqlx::query_as("SELECT id, title FROM mt_series WHERE deleted_at IS NULL AND status <> 'ended'").fetch_all(&svc.db).await)?;
    let name = svc.name_of(Some(sec)).await;
    let (mut created, mut skipped, mut errors) = (vec![], vec![], vec![]);
    for f in FIXED_WEEKLY {
        if let Some(x) = existing.iter().find(|x| key(&x.1) == key(f.0)) {
            skipped.push(json!({"id": x.0, "title": f.0}));
            continue;
        }
        let room: Option<i64> = match f.6 {
            Some(n) => q(sqlx::query_scalar("SELECT id FROM mt_rooms WHERE deleted_at IS NULL AND active = 1 ORDER BY CASE WHEN name = ? THEN 0 ELSE 1 END, capacity DESC LIMIT 1")
                .bind(n)
                .fetch_optional(&svc.db)
                .await)?,
            None => None,
        };
        let data = json!({
            "title": f.0, "kind": f.1, "start_time": f.2, "end_time": f.3, "room_id": room, "location": if room.is_some() { Value::Null } else { json!("Trụ sở Ban QLDA") },
            "chair_id": director, "chair_text": if director.is_some() { Value::Null } else { json!("Giám đốc Ban") }, "secretary_id": sec, "department_id": hcth,
            "agenda": thay(f.8), "participants_text": f.7.map(&thay), "in_week_schedule": 1, "all_staff": f.4 as i64, "member_ids": [], "member_dept_ids": [], "member_roles": f.5,
            "freq": "weekly", "interval_n": 1, "weekdays": [1], "start_date": today_str(), "end_mode": "never", "skip_holidays": 1, "created_by": sec,
        });
        let Value::Object(data) = data else { continue };
        match svc.normalize_series(data, u.id, true).await {
            Ok(data) => {
                let (r, _) = q(svc.create_series(data, sec, &name, notify).await)?;
                let c = q(svc.shape_conflicts(&u, r["conflicts"].as_array().cloned().unwrap_or_default()).await)?;
                created.push(json!({"id": r["id"], "title": f.0, "meetings": r["created"], "conflicts": c}));
            }
            Err(_) => errors.push(json!({"title": f.0, "error": "không hợp lệ (kiểm tra thành phần, địa điểm)"})),
        }
    }
    let titles = |v: &[Value]| v.iter().map(|x| x["title"].clone()).collect::<Vec<_>>();
    svc.audit(u.id, "meeting_series.fixed", "meeting_series", None, "Tạo lịch họp cố định hằng tuần",
        Some(json!({"created": titles(&created), "skipped": titles(&skipped)}))).await;
    ok(json!({"created": created, "skipped": skipped, "errors": errors}))
}

async fn series_generate(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    if !u.is_admin {
        return Err(into_resp(forbidden("Chỉ quản trị hệ thống được chạy tác vụ sinh lịch họp")));
    }
    let mut out = q(svc.generate_all(u.id).await)?;
    svc.audit(u.id, "meeting_series.generate", "meeting_series", None, "Chạy tác vụ sinh lịch họp lặp lại",
        Some(json!({"series": out["series"], "created": out["created"], "removed": out["removed"], "healed": out["healed"], "ended": out["ended"]}))).await;
    let c = out["conflicts"].as_array().cloned().unwrap_or_default();
    out["conflicts"] = json!(q(svc.shape_conflicts(&u, c).await)?);
    ok(out)
}

/// Các tuyến con `/series/...` (chạy được ngay; không đụng tuyến proxy đang khai ở `main.rs`).
pub(super) fn routes<S: Clone + Send + Sync + 'static>() -> Router<S>
where
    Gateway: FromRef<S>,
{
    Router::new()
        .route("/api/meetings/series/preview", post(series_preview))
        .route("/api/meetings/series/fixed", post(series_fixed))
        .route("/api/meetings/series/generate", post(series_generate))
        .route("/api/meetings/series/{sid}", get(series_get).put(series_put))
        .route("/api/meetings/series/{sid}/pause", post(series_pause))
        .route("/api/meetings/series/{sid}/resume", post(series_resume))
        .route("/api/meetings/series/{sid}/end", post(series_end))
}

/// `/api/meetings/series` (danh sách + tạo): chỉ gắn khi `main.rs` đã bỏ dòng proxy tương ứng.
pub(super) fn root_routes<S: Clone + Send + Sync + 'static>() -> Router<S>
where
    Gateway: FromRef<S>,
{
    Router::new().route("/api/meetings/series", get(series_list).post(series_create))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lich_co_dinh_va_nhan_vai_tro_theo_cau_hinh() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for s in [
            "INSERT INTO departments (id, name, code) VALUES (1,'Phòng HC','HCTH'), (2,'Văn phòng','VP')",
            "INSERT INTO users (id, username, password_hash, full_name, status) VALUES (901,'admin','x','Quản trị','active')",
        ] {
            sqlx::query(s).execute(&db).await.unwrap();
        }
        assert_eq!(roles_json(&db).await["director"], "Ban Giám đốc");
        let svc = MeetingService::new(db.clone());
        let u = User { id: 901, username: "admin".into(), perms: vec!["*".into()], is_admin: true, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] };
        let mut h = HeaderMap::new();
        h.insert("x-requested-with", "qtdh".parse().unwrap());
        let doc = "SELECT department_id, participants_text, agenda FROM mt_series WHERE title = 'Họp cán bộ quản lý' AND deleted_at IS NULL ORDER BY id DESC LIMIT 1";
        for (phong, lanh_dao) in [(1i64, "Ban Giám đốc"), (2, "Ban Lãnh đạo Sở")] {
            if phong == 2 {
                for (k, x) in [("org.leadership", lanh_dao), ("meetings.config", r#"{"office_dept_code":"VP"}"#)] {
                    sqlx::query("INSERT INTO settings VALUES (?, ?)").bind(k).bind(x).execute(&db).await.unwrap();
                }
                sqlx::query("UPDATE mt_series SET deleted_at = '2026-12-01 00:00:00'").execute(&db).await.unwrap();
            }
            let r = series_fixed(Extension(svc.clone()), AuthUser(u.clone()), h.clone(), Some(Json(json!({"notify": false})))).await;
            assert!(r.is_ok());
            let (d, tp, nd): (i64, String, String) = sqlx::query_as(doc).fetch_one(&db).await.unwrap();
            assert_eq!(d, phong);
            assert_eq!(tp, format!("{lanh_dao}; Trưởng phòng, Tổ trưởng (phụ trách) các phòng, tổ"));
            assert!(nd.starts_with(&format!("{lanh_dao} họp với cán bộ quản lý")), "{nd}");
        }
        assert_eq!(roles_json(&db).await["director"], "Ban Lãnh đạo Sở");
    }
}
