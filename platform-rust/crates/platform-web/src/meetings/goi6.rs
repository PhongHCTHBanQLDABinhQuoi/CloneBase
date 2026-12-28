//! Gói 6 (mức Base/Lark): lưới rảnh/bận, xuất `.ics`, việc tồn từ kỳ trước, điều hành họp trực tiếp,
//! đường dẫn họp trực tuyến. Tuyến RIÊNG của bản Rust (Node không có) nên không đổi JSON của tuyến cũ.

use super::*;
use crate::portal::{dt_ics, fold, ics_esc};

pub(super) fn routes<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/api/meetings/availability", get(availability))
        .route("/api/meetings/{id}/extras", get(extras))
        .route("/api/meetings/{id}/ics", get(ics_file))
        .route("/api/meetings/{id}/carry-over", get(carry_over))
        .route("/api/meetings/{id}/live", post(live))
        .route("/api/meetings/{id}/online", put(online))
}

const MAX_USERS: usize = 50;
const MAX_DAYS: i64 = 14;

/// Khoảng bận của một đơn nghỉ đã duyệt. `work` = (đầu sáng, cuối sáng, đầu chiều, cuối chiều) dạng `HH:MM`.
#[allow(clippy::too_many_arguments)]
pub(super) fn leave_span(unit: &str, from_date: &str, from_part: &str, to_date: &str, to_part: &str, from_time: Option<&str>, to_time: Option<&str>, work: &[String; 4]) -> (String, String) {
    if unit == "hour" {
        let a = from_time.unwrap_or(&work[0]);
        let b = to_time.unwrap_or(&work[3]);
        return (format!("{from_date} {a}:00"), format!("{from_date} {b}:00"));
    }
    let a = if from_part == "pm" { &work[2] } else { &work[0] };
    let b = if to_part == "am" { &work[1] } else { &work[3] };
    (format!("{from_date} {a}:00"), format!("{to_date} {b}:00"))
}

/// Gộp các khoảng chồng/nối nhau (đã cùng loại) để không lộ số cuộc họp và ranh giới từng cuộc.
pub(super) fn merge_spans(mut v: Vec<(String, String)>) -> Vec<(String, String)> {
    v.sort();
    let mut out: Vec<(String, String)> = vec![];
    for (s, e) in v {
        match out.last_mut() {
            Some(last) if s <= last.1 => {
                if e > last.1 {
                    last.1 = e;
                }
            }
            _ => out.push((s, e)),
        }
    }
    out
}

fn spans_json(v: Vec<(String, String)>, status: &str) -> Vec<Value> {
    merge_spans(v).into_iter().map(|(s, e)| json!({"start_at": s, "end_at": e, "status": status})).collect()
}

async fn work_hours(db: &SqlitePool) -> [String; 4] {
    let mut out = ["07:30".to_string(), "11:30".to_string(), "13:00".to_string(), "17:00".to_string()];
    for (i, k) in ["work.morning_start", "work.morning_end", "work.afternoon_start", "work.afternoon_end"].iter().enumerate() {
        if let Ok(Some(v)) = sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = ?").bind(*k).fetch_optional(db).await {
            let v = v.trim_matches('"');
            if v.len() == 5 {
                out[i] = v.to_string();
            }
        }
    }
    out
}

#[derive(serde::Deserialize, Default)]
struct AvailQ {
    user_ids: Option<String>,
    date: Option<String>,
    days: Option<i64>,
    room_id: Option<i64>,
    exclude_id: Option<i64>,
}

/// Chỉ trả khoảng giờ + `busy` | `timeoff`: KHÔNG tiêu đề, địa điểm, mã cuộc họp hay thành phần.
async fn availability(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<AvailQ>) -> Out {
    // Khách mời ngoài cơ quan không được dò lịch bận và ngày nghỉ của cán bộ.
    let guest: Option<i64> = q(sqlx::query_scalar("SELECT 1 FROM users WHERE id = ? AND account_type = 'guest'").bind(u.id).fetch_optional(&svc.db).await)?;
    if guest.is_some() {
        return Err(into_resp(forbidden("Tài khoản khách không xem được lịch bận")));
    }
    let mut ids = uniq(p.user_ids.as_deref().unwrap_or("").split(',').filter_map(|x| x.trim().parse::<i64>().ok()));
    if ids.len() > MAX_USERS {
        return Err(into_resp(bad(format!("Chỉ xem tối đa {MAX_USERS} người một lần"))));
    }
    let date = p.date.filter(|d| d.len() == 10 && parse_ymd(d).is_some()).ok_or_else(|| into_resp(bad("Ngày không hợp lệ")))?;
    let days = p.days.unwrap_or(1).clamp(1, MAX_DAYS);
    let last = add_days(&date, days - 1);
    let (lo, hi) = (format!("{date} 00:00:00"), format!("{} 00:00:00", add_days(&date, days)));
    let exclude = p.exclude_id.unwrap_or(0);
    let work = work_hours(&svc.db).await;
    let mut users = vec![];
    for uid in ids.drain(..) {
        let Some(name): Option<String> = q(sqlx::query_scalar("SELECT full_name FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'").bind(uid).fetch_optional(&svc.db).await)? else {
            continue;
        };
        let meetings: Vec<(String, String)> = q(sqlx::query_as(
            "SELECT m.start_at, m.end_at FROM mt_meetings m JOIN mt_members x ON x.meeting_id = m.id AND x.user_id = ? \
             WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND x.response <> 'decline' AND m.id <> ? AND m.start_at < ? AND m.end_at > ?",
        )
        .bind(uid).bind(exclude).bind(&hi).bind(&lo).fetch_all(&svc.db).await)?;
        let mut busy = spans_json(meetings, "busy");
        type Leave = (String, String, String, String, String, Option<String>, Option<String>);
        let leaves: Vec<Leave> = sqlx::query_as(
            "SELECT unit, from_date, from_part, to_date, to_part, from_time, to_time FROM to_requests \
             WHERE deleted_at IS NULL AND status = 'approved' AND user_id = ? AND from_date <= ? AND to_date >= ?",
        )
        .bind(uid).bind(&last).bind(&date).fetch_all(&svc.db).await
        // Máy chủ chưa bật phân hệ nghỉ phép thì chưa có bảng.
        .or_else(|e| if e.to_string().contains("no such table") { Ok(vec![]) } else { q(Err(e)) })?;
        let spans = leaves.iter().map(|l| leave_span(&l.0, &l.1, &l.2, &l.3, &l.4, l.5.as_deref(), l.6.as_deref(), &work)).collect();
        busy.extend(spans_json(spans, "timeoff"));
        users.push(json!({"user_id": uid, "name": name, "busy": busy}));
    }
    let room = match p.room_id.filter(|r| *r > 0) {
        Some(rid) => {
            let mut v: Vec<(String, String)> = q(sqlx::query_as(
                "SELECT start_at, end_at FROM mt_meetings WHERE deleted_at IS NULL AND status <> 'cancelled' AND room_id = ? AND id <> ? AND start_at < ? AND end_at > ?",
            )
            .bind(rid).bind(exclude).bind(&hi).bind(&lo).fetch_all(&svc.db).await)?;
            let bookings: Vec<(String, String)> = sqlx::query_as(
                "SELECT start_at, end_at FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = 'room' AND resource_id = ? \
                 AND status IN ('pending','approved','completed') AND start_at < ? AND end_at > ?",
            )
            .bind(rid).bind(&hi).bind(&lo).fetch_all(&svc.db).await
            .or_else(|e| if e.to_string().contains("no such table") { Ok(vec![]) } else { q(Err(e)) })?;
            v.extend(bookings);
            json!(spans_json(v, "busy"))
        }
        None => Value::Null,
    };
    ok(json!({"date": date, "days": days, "work": work, "users": users, "room": room}))
}

async fn extras(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let m = load(&svc, &u, id).await?;
    let link: Option<String> = q(sqlx::query_scalar("SELECT link FROM mt_online WHERE meeting_id = ?").bind(m.id).fetch_optional(&svc.db).await)?;
    let live: Option<(String, Option<i64>, Option<String>, Option<String>, Option<String>)> =
        q(sqlx::query_as("SELECT state, agenda_id, agenda_started_at, started_at, ended_at FROM mt_live WHERE meeting_id = ?").bind(m.id).fetch_optional(&svc.db).await)?;
    let remote: Vec<i64> = q(sqlx::query_scalar("SELECT user_id FROM mt_remote WHERE meeting_id = ?").bind(m.id).fetch_all(&svc.db).await)?;
    ok(json!({
        "online_link": link, "remote_user_ids": remote, "now": now_str(),
        "state": meeting_state(&m.status, &m.start_at, &m.end_at, live.as_ref().map(|l| l.0.as_str()), &now_str()),
        "live": live.map(|(state, agenda_id, agenda_started_at, started_at, ended_at)| json!({
            "state": state, "agenda_id": agenda_id, "agenda_started_at": agenda_started_at, "started_at": started_at, "ended_at": ended_at})),
    }))
}

/// `cancelled` | `live` (đang họp) | `ended` (đã kết thúc) | `scheduled` (chưa diễn ra).
pub(super) fn meeting_state(status: &str, start: &str, end: &str, live: Option<&str>, now: &str) -> &'static str {
    match (status, live) {
        ("cancelled", _) => "cancelled",
        (_, Some("live")) => "live",
        (_, Some("ended")) => "ended",
        _ if end < now => "ended",
        _ if start <= now => "live",
        _ => "scheduled",
    }
}

/// Số phiên bản của sự kiện lịch: tăng theo lần sửa gần nhất, nên đổi giờ/hủy là phần mềm lịch cập nhật.
fn ics_sequence(updated_at: &str) -> i64 {
    let digits = |a: usize, b: usize| updated_at.get(a..b).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    match parse_ymd(updated_at) {
        Some(d) => ((d.to_julian_day() as i64 - 2_461_000).max(0)) * 86_400 + digits(11, 13) * 3600 + digits(14, 16) * 60 + digits(17, 19),
        None => 0,
    }
}

pub(super) fn meeting_ics(id: i64, title: &str, start: &str, end: &str, place: &str, cancelled: bool, updated_at: &str, link: Option<&str>) -> String {
    let mut l: Vec<String> = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CloneBase//Lich hop//VI", "CALSCALE:GREGORIAN"].iter().map(|s| s.to_string()).collect();
    l.push(format!("METHOD:{}", if cancelled { "CANCEL" } else { "PUBLISH" }));
    l.extend(["BEGIN:VTIMEZONE", "TZID:Asia/Ho_Chi_Minh", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0700", "TZOFFSETTO:+0700", "END:STANDARD", "END:VTIMEZONE", "BEGIN:VEVENT"].iter().map(|s| s.to_string()));
    // UID trùng với nguồn đăng ký lịch của Cổng để không sinh hai sự kiện.
    l.push(format!("UID:meeting-{id}@qtdh-binhquoi"));
    l.push(format!("DTSTAMP:{}Z", dt_ics(updated_at)));
    l.push(format!("SEQUENCE:{}", ics_sequence(updated_at)));
    l.push(format!("DTSTART;TZID=Asia/Ho_Chi_Minh:{}", dt_ics(start)));
    l.push(format!("DTEND;TZID=Asia/Ho_Chi_Minh:{}", dt_ics(end)));
    l.push(format!("SUMMARY:{}", ics_esc(title)));
    if !place.is_empty() {
        l.push(format!("LOCATION:{}", ics_esc(place)));
    }
    if let Some(u) = link {
        l.push(format!("URL:{}", ics_esc(u)));
    }
    l.push(format!("STATUS:{}", if cancelled { "CANCELLED" } else { "CONFIRMED" }));
    l.extend(["END:VEVENT", "END:VCALENDAR"].iter().map(|s| s.to_string()));
    format!("{}\r\n", l.iter().map(|x| fold(x)).collect::<Vec<_>>().join("\r\n"))
}

async fn ics_file(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let m = load(&svc, &u, id).await?;
    let link: Option<String> = q(sqlx::query_scalar("SELECT link FROM mt_online WHERE meeting_id = ?").bind(m.id).fetch_optional(&svc.db).await)?;
    let place = svc.place_name(&m).await;
    let updated = m.updated_at.clone().or_else(|| m.created_at.clone()).unwrap_or_else(now_str);
    let body = meeting_ics(m.id, &m.title, &m.start_at, &m.end_at, &place, m.status == "cancelled", &updated, link.as_deref());
    Ok((
        [
            (header::CONTENT_TYPE, "text/calendar; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename=\"cuoc-hop-{}.ics\"", m.id)),
        ],
        body,
    )
        .into_response())
}

/// Kết luận chưa xong của các kỳ TRƯỚC trong cùng chuỗi; mỗi kỳ vẫn phải qua quyền xem kết luận.
async fn carry_over(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let m = load(&svc, &u, id).await?;
    let Some(sid) = m.series_id else { return ok(json!({"series": false, "items": []})) };
    let prev: Vec<i64> = q(sqlx::query_scalar(
        "SELECT id FROM mt_meetings WHERE series_id = ? AND deleted_at IS NULL AND status <> 'cancelled' AND start_at < ? ORDER BY start_at DESC LIMIT 26",
    )
    .bind(sid).bind(&m.start_at).fetch_all(&svc.db).await)?;
    let mut items = vec![];
    for pid in prev {
        let Some(p) = q(svc.get(pid).await)? else { continue };
        let is_member = q(svc.is_member(p.id, u.id).await)?;
        let can_view = q(svc.can_view(&u, &p).await)?;
        if !concl_access(&u, &p, is_member, can_view).0 {
            continue;
        }
        type Row = (i64, String, Option<String>, Option<String>, Option<i64>, Option<String>, Option<i64>);
        let rows: Vec<Row> = q(sqlx::query_as(
            "SELECT c.id, c.content, u.full_name, COALESCE(t.due_date, c.due_date), c.task_id, t.status, t.progress FROM mt_conclusions c \
             LEFT JOIN users u ON u.id = c.assignee_id LEFT JOIN tasks t ON t.id = c.task_id AND t.deleted_at IS NULL \
             WHERE c.meeting_id = ? AND c.deleted_at IS NULL AND (t.id IS NULL OR t.status NOT IN ('done','cancelled')) ORDER BY c.sort_order, c.id",
        )
        .bind(p.id).fetch_all(&svc.db).await)?;
        for (cid, content, assignee, due, task_id, status, progress) in rows {
            items.push(json!({"id": cid, "meeting_id": p.id, "meeting_start": p.start_at, "content": content, "assignee_name": assignee,
                "due_date": due, "task_id": task_id, "task_status": status, "task_progress": progress}));
        }
    }
    ok(json!({"series": true, "items": items}))
}

async fn live(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ chủ trì, thư ký hoặc người tạo được điều hành cuộc họp")));
    }
    if m.status == "cancelled" {
        return Err(into_resp(bad("Cuộc họp đã hủy")));
    }
    let now = now_str();
    let action = b.get("action").and_then(Value::as_str).unwrap_or("");
    match action {
        "start" => {
            q(sqlx::query("INSERT INTO mt_live (meeting_id, state, started_at, updated_by) VALUES (?, 'live', ?, ?) \
                ON CONFLICT(meeting_id) DO UPDATE SET state = 'live', ended_at = NULL, started_at = COALESCE(mt_live.started_at, excluded.started_at), updated_by = excluded.updated_by")
                .bind(m.id).bind(&now).bind(u.id).execute(&svc.db).await)?;
        }
        "agenda" => {
            let aid = b.get("agenda_id").and_then(to_i64);
            if let Some(a) = aid {
                let found: Option<i64> = q(sqlx::query_scalar("SELECT 1 FROM mt_agenda_items WHERE id = ? AND meeting_id = ? AND deleted_at IS NULL").bind(a).bind(m.id).fetch_optional(&svc.db).await)?;
                if found.is_none() {
                    return Err(into_resp(bad("Mục chương trình không thuộc cuộc họp này")));
                }
            }
            let n = q(sqlx::query("UPDATE mt_live SET agenda_id = ?, agenda_started_at = ?, updated_by = ? WHERE meeting_id = ? AND state = 'live'")
                .bind(aid).bind(aid.map(|_| now.clone())).bind(u.id).bind(m.id).execute(&svc.db).await)?;
            if n.rows_affected() == 0 {
                return Err(into_resp(bad("Hãy bắt đầu cuộc họp trước")));
            }
        }
        "end" => {
            let n = q(sqlx::query("UPDATE mt_live SET state = 'ended', agenda_id = NULL, agenda_started_at = NULL, ended_at = ?, updated_by = ? WHERE meeting_id = ? AND state = 'live'")
                .bind(&now).bind(u.id).bind(m.id).execute(&svc.db).await)?;
            if n.rows_affected() == 0 {
                return Err(into_resp(bad("Cuộc họp chưa bắt đầu hoặc đã kết thúc")));
            }
        }
        _ => return Err(into_resp(bad("Thao tác không hợp lệ"))),
    }
    if action != "agenda" {
        svc.hist(m.id, u.id, "live", if action == "start" { "bắt đầu cuộc họp" } else { "kết thúc cuộc họp" }).await;
    }
    ok(json!({"ok": true}))
}

/// Chỉ nhận đường dẫn http(s) để không gắn được `javascript:` vào thẻ cuộc họp.
pub(super) fn valid_link(s: &str) -> bool {
    let low = s.to_ascii_lowercase();
    (low.starts_with("https://") || low.starts_with("http://")) && s.len() <= 500 && !s.chars().any(|c| c.is_whitespace() || c.is_control())
}

async fn online(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ chủ trì, thư ký hoặc người tạo được đặt đường dẫn họp")));
    }
    let link = b.get("link").and_then(Value::as_str).unwrap_or("").trim();
    if link.is_empty() {
        q(sqlx::query("DELETE FROM mt_online WHERE meeting_id = ?").bind(m.id).execute(&svc.db).await)?;
    } else {
        if !valid_link(link) {
            return Err(into_resp(bad("Đường dẫn phải bắt đầu bằng http:// hoặc https:// và không có khoảng trắng")));
        }
        q(sqlx::query("INSERT INTO mt_online (meeting_id, link, updated_by, updated_at) VALUES (?, ?, ?, ?) \
            ON CONFLICT(meeting_id) DO UPDATE SET link = excluded.link, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
            .bind(m.id).bind(link).bind(u.id).bind(now_str()).execute(&svc.db).await)?;
    }
    svc.hist(m.id, u.id, "online", if link.is_empty() { "gỡ đường dẫn họp trực tuyến" } else { "đặt đường dẫn họp trực tuyến" }).await;
    ok(json!({"ok": true}))
}

#[cfg(test)]
mod tests;
