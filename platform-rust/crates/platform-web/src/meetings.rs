//! meetings — module LỊCH HỌP & LỊCH CÔNG TÁC TUẦN (phần lõi). Port từ `server/modules/meetings/`
//! (`service.js` + `routes.js`).
//!
//! DIALECT SQLITE, dùng CHUNG tệp `app.db` với Node (quyết định 09/12 — `01-BAN-GIAO-TU-NODE-DOT3.md`
//! §3.3): đọc/ghi đúng các bảng `mt_*` do Node sở hữu; thời gian là chuỗi `YYYY-MM-DD HH:MM:SS`
//! giờ địa phương (GMT+7) y như Node; xóa mềm `deleted_at`. KHÔNG tạo bảng mới.
//!
//! Tự đóng gói: service giữ `SqlitePool`; routes dùng `Extension<MeetingService>` + extractor
//! `AuthUser` (độc lập kiểu state) nên `routes()` gắn được vào bất kỳ `Router<S>` nào.
//!
//! Đã port: phần lõi ở tệp này; chuỗi họp lặp `meetings/series_api.rs`; đợt 3 `meetings/ext.rs`;
//! thống kê, mẫu, in, xuất, gửi kết luận `meetings/extra.rs`. Còn ở Node: tải mẫu .docx lên, xuất Word,
//! gửi thư khách mời (cần crate zip/SMTP), tác vụ định kỳ (nhắc họp, sinh chuỗi).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod ext;
mod extra;
mod goi6;
pub mod series;
mod series_api;

use crate::auth::{csrf_ok, err, AuthUser};
use async_trait::async_trait;
use axum::extract::{Extension, FromRef, Path, Query, State};
use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderMap, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::collections::{BTreeSet, HashMap};
use time::{Date, Duration, Month, OffsetDateTime, UtcOffset};

pub const PERM_ROOMS: &str = "meetings.rooms.manage";
pub const PERM_VIEW_ALL: &str = "meetings.view_all";
pub const PERM_FIXED: &str = "meetings.fixed_schedule";
pub const PERM_TEMPLATES: &str = "meetings.templates";
pub const PERM_STATS: &str = "meetings.stats";

/// Ngưỡng MẶC ĐỊNH phút đến muộn mới bị tính.
///
/// 15 phút là quy định riêng của Ban QLDA Bình Quới (QĐ 09/QĐ-BQLDA-HCTH, Điều 4 1.a(iii)).
/// Cơ quan khác có quy chế khác, đổi bằng thiết lập `meetings.late_threshold_minutes`,
/// KHÔNG phải sửa mã.
pub const LATE_THRESHOLD: i64 = 15;

pub const KINDS: &[(&str, &str)] = &[
    ("weekly_briefing", "Giao ban tuần"),
    ("topic", "Họp chuyên đề"),
    ("dept", "Họp phòng"),
    ("external", "Làm việc với đơn vị ngoài"),
    ("citizen", "Tiếp công dân"),
    ("flag_ceremony", "Lễ chào cờ đầu tuần"),
    ("business_trip", "Công tác ngoài cơ quan"),
];
const RESPONSES: &[(&str, &str)] = &[("pending", "Chưa phản hồi"), ("accept", "Tham dự"), ("decline", "Không tham dự")];
const ATTENDANCE: &[(&str, &str)] = &[("present", "Có mặt"), ("late", "Đến muộn"), ("absent", "Vắng")];
const WEEKDAYS: [&str; 7] = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

fn kind_name(k: &str) -> String {
    KINDS.iter().find(|(c, _)| *c == k).map(|(_, n)| n.to_string()).unwrap_or_else(|| k.to_string())
}

// ── Thời gian (chuỗi địa phương GMT+7, khớp `now()`/`today()` của Node) ──────────────────────
pub(crate) fn local_now() -> OffsetDateTime {
    OffsetDateTime::now_utc().to_offset(UtcOffset::from_hms(7, 0, 0).expect("offset hợp lệ"))
}
pub(crate) fn fmt_dt(d: OffsetDateTime) -> String {
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        d.year(), d.month() as u8, d.day(), d.hour(), d.minute(), d.second()
    )
}
pub fn now_str() -> String {
    fmt_dt(local_now())
}
pub fn today_str() -> String {
    now_str()[..10].to_string()
}
fn parse_ymd(s: &str) -> Option<Date> {
    let s = s.get(..10)?;
    let y: i32 = s.get(0..4)?.parse().ok()?;
    let m: u8 = s.get(5..7)?.parse().ok()?;
    let d: u8 = s.get(8..10)?.parse().ok()?;
    Date::from_calendar_date(y, Month::try_from(m).ok()?, d).ok()
}
fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
pub fn add_days(s: &str, n: i64) -> String {
    parse_ymd(s).map(|d| ymd(d + Duration::days(n))).unwrap_or_else(|| s.to_string())
}
/// Thứ Hai của tuần chứa ngày `s` (không hợp lệ ⇒ hôm nay).
pub fn monday_of(s: &str) -> String {
    let d = parse_ymd(s).or_else(|| parse_ymd(&today_str())).expect("ngày hôm nay hợp lệ");
    let dow = d.weekday().number_days_from_monday() as i64; // T2=0 … CN=6
    ymd(d - Duration::days(dow))
}
/// `HH:MM DD/MM/YYYY`
pub fn fmt_dt_vn(s: &str) -> String {
    if s.len() < 16 {
        return String::new();
    }
    format!("{} {}/{}/{}", &s[11..16], &s[8..10], &s[5..7], &s[0..4])
}
pub fn fmt_d_vn(s: &str) -> String {
    if s.len() < 10 {
        return String::new();
    }
    format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4])
}
/// Chuẩn hóa ngày giờ người gửi về `YYYY-MM-DD HH:MM:SS` (khớp `normDateTime` của Node, bỏ nhánh
/// `new Date(...)` đa định dạng — chỉ nhận `YYYY-MM-DD`, `YYYY-MM-DD[T ]HH:MM[:SS]`).
pub fn norm_datetime(v: &str) -> Result<String, String> {
    let s = v.trim();
    let b = s.as_bytes();
    let digits = |r: std::ops::Range<usize>| b.get(r).map_or(false, |x| x.iter().all(u8::is_ascii_digit));
    let date_ok = s.len() >= 10 && digits(0..4) && b[4] == b'-' && digits(5..7) && b[7] == b'-' && digits(8..10);
    if date_ok && s.len() == 10 {
        return Ok(s.to_string());
    }
    let time_ok = date_ok
        && (b[10] == b'T' || b[10] == b' ')
        && s.len() >= 16
        && digits(11..13)
        && b[13] == b':'
        && digits(14..16)
        && (s.len() == 16 || (s.len() == 19 && b[16] == b':' && digits(17..19)));
    if time_ok && parse_ymd(s).is_some() {
        let t = if s.len() == 16 { format!("{}:00", &s[11..16]) } else { s[11..19].to_string() };
        return Ok(format!("{} {}", &s[..10], t));
    }
    Err(format!("Ngày giờ không hợp lệ: {s}"))
}

// ── Logic thuần (không CSDL) — có unit test ──────────────────────────────────────────────────
/// Dữ liệu tối thiểu của cuộc họp để quyết quyền.
#[derive(Clone, Debug, Default)]
pub struct Perm4 {
    pub created_by: Option<i64>,
    pub chair_id: Option<i64>,
    pub secretary_id: Option<i64>,
    pub in_week_schedule: bool,
}

/// Người tổ chức: người tạo, chủ trì, thư ký (và quản trị hệ thống). Khớp `canManage`.
pub fn can_manage_pure(user: &User, m: &Perm4) -> bool {
    user.is_admin || [m.created_by, m.chair_id, m.secretary_id].contains(&Some(user.id))
}
/// Quyền xem (per-object): có `meetings.view_all`, hoặc lịch cơ quan, hoặc là tổ chức/thành viên.
pub fn can_view_pure(user: &User, m: &Perm4, is_member: bool) -> bool {
    user.can(PERM_VIEW_ALL)
        || m.in_week_schedule
        || [m.created_by, m.chair_id, m.secretary_id].contains(&Some(user.id))
        || is_member
}
/// Kiểm thời gian (khớp `checkTimes`): đủ 16 ký tự, kết thúc sau bắt đầu, nhiều ngày ≤ 31 ngày.
pub fn check_times(start: &str, end: &str) -> Result<(), String> {
    if start.len() < 16 || end.len() < 16 {
        return Err("Cần nhập đầy đủ ngày giờ bắt đầu và kết thúc".into());
    }
    if end <= start {
        return Err("Thời gian kết thúc phải sau thời gian bắt đầu".into());
    }
    if end[..10] != start[..10] {
        let (ds, de) = (parse_ymd(start), parse_ymd(end));
        if let (Some(a), Some(b)) = (ds, de) {
            let hm = |s: &str| s[11..13].parse::<i64>().unwrap_or(0) * 60 + s[14..16].parse::<i64>().unwrap_or(0);
            let mins = (b - a).whole_days() * 1440 + hm(end) - hm(start);
            if mins > 31 * 1440 {
                return Err("Một sự kiện không kéo dài quá 31 ngày".into());
            }
        }
    }
    Ok(())
}
/// Nhãn "Thành phần" của lịch công tác tuần.
pub fn participants_label(
    participants_text: Option<&str>,
    all_staff: bool,
    guests: Option<&str>,
    member_names: &[String],
) -> String {
    if let Some(t) = participants_text.filter(|t| !t.is_empty()) {
        return t.to_string();
    }
    if all_staff {
        return "Toàn thể viên chức, người lao động".into();
    }
    let txt = if member_names.len() > 8 {
        format!("{} và {} người khác", member_names[..8].join(", "), member_names.len() - 8)
    } else {
        member_names.join(", ")
    };
    let g = guests
        .filter(|g| !g.is_empty())
        .map(|g| {
            let joined = g.split('\n').map(str::trim).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("; ");
            format!("Khách mời: {joined}")
        })
        .unwrap_or_default();
    [txt, g].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(". ")
}

// ── Kiểu dữ liệu hàng ────────────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow, Serialize, Clone, Debug)]
pub struct MeetingRow {
    pub id: i64,
    pub title: String,
    pub kind: String,
    pub start_at: String,
    pub end_at: String,
    pub room_id: Option<i64>,
    pub location: Option<String>,
    pub chair_id: Option<i64>,
    pub chair_text: Option<String>,
    pub secretary_id: Option<i64>,
    pub department_id: Option<i64>,
    pub guests: Option<String>,
    pub agenda: Option<String>,
    pub participants_text: Option<String>,
    pub in_week_schedule: i64,
    pub all_staff: i64,
    pub status: String,
    pub cancel_reason: Option<String>,
    pub cancelled_by: Option<i64>,
    pub cancelled_at: Option<String>,
    pub minutes: Option<String>,
    pub minutes_by: Option<i64>,
    pub minutes_at: Option<String>,
    pub conclusion_notice: Option<String>,
    pub reminded_at: Option<String>,
    pub created_by: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub series_id: Option<i64>,
    pub series_date: Option<String>,
    pub series_detached: i64,
    pub deleted_at: Option<String>,
    pub concl_drafter_id: Option<i64>,
    pub concl_submitted_at: Option<String>,
    pub concl_approved_by: Option<i64>,
    pub concl_approved_at: Option<String>,
    pub concl_return_note: Option<String>,
    pub concl_recipients: Option<String>,
    pub concl_sent_at: Option<String>,
    pub concl_sent_by: Option<i64>,
    pub notice_no: Option<String>,
    pub notice_date: Option<String>,
    pub signer_mode: Option<String>,
    pub signer_name: Option<String>,
    pub invite_no: Option<String>,
    pub minutes_no: Option<String>,
    pub concl_status: String,
    pub concl_visibility: String,
}
impl MeetingRow {
    fn perm4(&self) -> Perm4 {
        Perm4 {
            created_by: self.created_by,
            chair_id: self.chair_id,
            secretary_id: self.secretary_id,
            in_week_schedule: self.in_week_schedule != 0,
        }
    }
}

/// Hàng danh sách = cột `mt_meetings` + tên liên quan + số đếm (khớp `LIST_SQL` của Node).
#[derive(sqlx::FromRow, Serialize, Clone, Debug)]
struct ListRow {
    #[sqlx(flatten)]
    #[serde(flatten)]
    m: MeetingRow,
    room_name: Option<String>,
    chair_name: Option<String>,
    secretary_name: Option<String>,
    department_name: Option<String>,
    member_count: i64,
    accept_count: i64,
    decline_count: i64,
}

#[derive(sqlx::FromRow, Serialize)]
struct MemberRow {
    meeting_id: i64,
    user_id: i64,
    role: String,
    response: String,
    response_note: Option<String>,
    responded_at: Option<String>,
    attendance: Option<String>,
    late_minutes: Option<i64>,
    excused: i64,
    attendance_note: Option<String>,
    checked_by: Option<i64>,
    checked_at: Option<String>,
    user_name: Option<String>,
    department_id: Option<i64>,
    department_name: Option<String>,
}

#[derive(sqlx::FromRow, Serialize, Clone)]
pub struct RoomRow {
    pub id: i64,
    pub name: String,
    pub capacity: Option<i64>,
    pub location: Option<String>,
    pub equipment: Option<String>,
    pub active: i64,
    pub sort_order: Option<i64>,
    pub created_by: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub deleted_at: Option<String>,
}

#[derive(sqlx::FromRow, Serialize)]
struct RoomListRow {
    #[sqlx(flatten)]
    #[serde(flatten)]
    r: RoomRow,
    upcoming: i64,
}

#[derive(sqlx::FromRow, Serialize, Clone)]
struct ConclusionRow {
    id: i64,
    meeting_id: i64,
    content: String,
    assignee_id: Option<i64>,
    due_date: Option<String>,
    task_id: Option<i64>,
    sort_order: Option<i64>,
    created_by: Option<i64>,
    created_at: Option<String>,
    updated_at: Option<String>,
    assignee_name: Option<String>,
    task_status: Option<String>,
    task_progress: Option<i64>,
    task_due: Option<String>,
    task_completed_at: Option<String>,
}

#[derive(sqlx::FromRow, Serialize)]
struct HistoryRow {
    id: i64,
    meeting_id: i64,
    user_id: Option<i64>,
    action: Option<String>,
    text: Option<String>,
    created_at: Option<String>,
    user_name: Option<String>,
}

#[derive(sqlx::FromRow, Serialize)]
struct RoomConflict {
    id: i64,
    booking_id: Option<i64>,
    title: String,
    start_at: String,
    end_at: String,
    chair_name: Option<String>,
}

#[derive(sqlx::FromRow, Serialize)]
struct MemberConflict {
    user_id: i64,
    user_name: Option<String>,
    meeting_id: i64,
    title: String,
    start_at: String,
    end_at: String,
}

// ── Che dữ liệu theo quyền xem (logic thuần — có unit test) ──────────────────────────────────
/// Một dòng trùng lịch thành viên trả cho người gọi — dùng CHUNG cho `/check` và `warnings[]` khi tạo/sửa
/// (khớp Node `shapeMemberConflicts`). Cuộc họp người gọi không được xem (`visible = false`): chỉ còn
/// "ai bận từ…đến…", không tiêu đề, không mã cuộc họp.
fn member_conflict_json(c: &MemberConflict, visible: bool) -> Value {
    if visible {
        json!({"user_id": c.user_id, "user_name": c.user_name, "meeting_id": c.meeting_id, "title": c.title, "start_at": c.start_at, "end_at": c.end_at})
    } else {
        json!({"user_id": c.user_id, "user_name": c.user_name, "meeting_id": null, "title": "Lịch khác", "start_at": c.start_at, "end_at": c.end_at})
    }
}
/// Phòng trùng lịch trả cho `/check` (khớp Node `shapeRoomConflict`). Cuộc họp người gọi không được xem:
/// chỉ còn "phòng bận từ…đến…", không tiêu đề, không mã cuộc họp, không tên chủ trì.
fn room_conflict_json(c: &RoomConflict, visible: bool) -> Value {
    if visible {
        json!({"id": c.id, "booking_id": c.booking_id, "title": c.title, "start_at": c.start_at, "end_at": c.end_at, "chair_name": c.chair_name})
    } else {
        json!({"id": null, "booking_id": null, "title": "Đã có lịch", "start_at": c.start_at, "end_at": c.end_at, "chair_name": null})
    }
}
/// Quyền xem kết luận của một cuộc họp — khớp Node `canViewConclusion` + `canViewNotice` (`ext.js`).
/// Trả `(xem được kết luận, xem được nội dung thông báo kết luận)`. `can_view`: người gọi xem được cuộc họp.
/// Bản tổng hợp chưa phê duyệt chỉ người tổ chức, người tổng hợp, chủ trì xem nội dung thông báo.
pub(crate) fn concl_access(u: &User, m: &MeetingRow, is_member: bool, can_view: bool) -> (bool, bool) {
    let manage = can_manage_pure(u, &m.perm4());
    let drafter = m.concl_drafter_id.filter(|x| *x > 0).or(m.secretary_id).or(m.created_by);
    let recipients: Vec<i64> = m
        .concl_recipients
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok())
        .map(|a| a.iter().filter_map(to_i64).collect())
        .unwrap_or_default();
    let see = manage
        || drafter == Some(u.id)
        || recipients.contains(&u.id)
        || match m.concl_visibility.as_str() {
            "restricted" => false,
            "members" => is_member || u.can(PERM_VIEW_ALL),
            _ => can_view,
        };
    let chair = match m.chair_id {
        Some(c) => c == u.id,
        None => m.created_by == Some(u.id),
    };
    (see, see && (m.concl_status == "approved" || manage || drafter == Some(u.id) || chair))
}
/// Nhãn chung thay cho `text` của dòng lịch sử mang nội dung kết luận / giao việc từ kết luận (khớp Node `HIST_CONCL_LABEL`).
fn concl_history_label(action: &str) -> Option<&'static str> {
    match action {
        "conclusion" => Some("cập nhật kết luận cuộc họp"),
        "assign" => Some("giao việc từ kết luận cuộc họp"),
        _ => None,
    }
}
/// Người không được xem kết luận: các dòng lịch sử thuộc loại kết luận chỉ còn nhãn chung.
/// Che lúc XUẤT (không đổi dữ liệu đã ghi) nên các dòng cũ cũng được che.
pub(crate) fn mask_concl_history(history: &mut Value) {
    for h in history.as_array_mut().into_iter().flatten() {
        if let Some(label) = h.get("action").and_then(Value::as_str).and_then(concl_history_label) {
            h["text"] = json!(label);
        }
    }
}

/// Lỗi nghiệp vụ → (mã HTTP, thông điệp).
pub type ApiErr = (StatusCode, String);
pub(crate) fn bad(m: impl Into<String>) -> ApiErr {
    (StatusCode::BAD_REQUEST, m.into())
}
pub(crate) fn forbidden(m: &str) -> ApiErr {
    (StatusCode::FORBIDDEN, m.into())
}
pub(crate) fn not_found(m: &str) -> ApiErr {
    (StatusCode::NOT_FOUND, m.into())
}
pub(crate) fn conflict(m: impl Into<String>) -> ApiErr {
    (StatusCode::CONFLICT, m.into())
}
pub(crate) fn db_err(e: sqlx::Error) -> ApiErr {
    tracing::error!("meetings: lỗi CSDL: {e}");
    (StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn".into())
}
pub(crate) fn into_resp(e: ApiErr) -> Response {
    err(e.0, &e.1)
}
pub(crate) type R<T> = Result<T, ApiErr>;

// ── Service ──────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct MeetingService {
    db: SqlitePool,
}

const MEETING_COLS: &str = "m.id, m.title, m.kind, m.start_at, m.end_at, m.room_id, m.location, m.chair_id, m.chair_text, \
    m.secretary_id, m.department_id, m.guests, m.agenda, m.participants_text, m.in_week_schedule, m.all_staff, m.status, \
    m.cancel_reason, m.cancelled_by, m.cancelled_at, m.minutes, m.minutes_by, m.minutes_at, m.conclusion_notice, m.reminded_at, \
    m.created_by, m.created_at, m.updated_at, m.series_id, m.series_date, COALESCE(m.series_detached, 0) AS series_detached, \
    m.deleted_at, m.concl_drafter_id, m.concl_submitted_at, m.concl_approved_by, m.concl_approved_at, m.concl_return_note, m.concl_recipients, m.concl_sent_at, m.concl_sent_by, m.notice_no, m.notice_date, m.signer_mode, m.signer_name, m.invite_no, m.minutes_no, m.concl_status, m.concl_visibility";

fn list_select() -> String {
    format!(
        "SELECT {MEETING_COLS}, r.name AS room_name, cu.full_name AS chair_name, su.full_name AS secretary_name, \
         d.name AS department_name, \
         (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id) AS member_count, \
         (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.response = 'accept') AS accept_count, \
         (SELECT COUNT(*) FROM mt_members x WHERE x.meeting_id = m.id AND x.response = 'decline') AS decline_count \
         FROM mt_meetings m LEFT JOIN mt_rooms r ON r.id = m.room_id LEFT JOIN users cu ON cu.id = m.chair_id \
         LEFT JOIN users su ON su.id = m.secretary_id LEFT JOIN departments d ON d.id = m.department_id"
    )
}

/// Bộ lọc danh sách (khớp `listQuery` của Node).
#[derive(Default, Clone, Debug)]
pub struct ListFilter {
    pub scope: String,
    pub from: Option<String>,
    pub to: Option<String>,
    pub when: String,
    pub kind: Option<String>,
    pub room_id: Option<i64>,
    pub status: Option<String>,
    pub dept_id: Option<i64>,
    pub q: Option<String>,
}

impl MeetingService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    pub async fn get(&self, id: i64) -> Result<Option<MeetingRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {MEETING_COLS} FROM mt_meetings m WHERE m.id = ? AND m.deleted_at IS NULL"
        )))
        .bind(id)
        .fetch_optional(&self.db)
        .await
    }
    pub async fn get_room(&self, id: i64) -> Result<Option<RoomRow>, sqlx::Error> {
        sqlx::query_as(
            "SELECT id, name, capacity, location, equipment, active, sort_order, created_by, created_at, updated_at, deleted_at \
             FROM mt_rooms WHERE id = ? AND deleted_at IS NULL",
        )
        .bind(id)
        .fetch_optional(&self.db)
        .await
    }
    pub async fn is_member(&self, mid: i64, uid: i64) -> Result<bool, sqlx::Error> {
        Ok(sqlx::query_scalar::<_, i64>("SELECT 1 FROM mt_members WHERE meeting_id = ? AND user_id = ?")
            .bind(mid)
            .bind(uid)
            .fetch_optional(&self.db)
            .await?
            .is_some())
    }
    pub async fn member_ids(&self, mid: i64) -> Result<Vec<i64>, sqlx::Error> {
        sqlx::query_scalar("SELECT user_id FROM mt_members WHERE meeting_id = ?").bind(mid).fetch_all(&self.db).await
    }
    pub async fn name_of(&self, uid: Option<i64>) -> String {
        match uid {
            Some(u) => sqlx::query_scalar::<_, String>("SELECT full_name FROM users WHERE id = ?")
                .bind(u)
                .fetch_optional(&self.db)
                .await
                .ok()
                .flatten()
                .unwrap_or_default(),
            None => String::new(),
        }
    }

    /// Per-object: xem được cuộc họp không.
    pub async fn can_view(&self, user: &User, m: &MeetingRow) -> Result<bool, sqlx::Error> {
        let p = m.perm4();
        if can_view_pure(user, &p, false) {
            return Ok(true);
        }
        self.is_member(m.id, user.id).await
    }
    pub fn can_manage(&self, user: &User, m: &MeetingRow) -> bool {
        can_manage_pure(user, &m.perm4())
    }

    pub async fn hist(&self, mid: i64, uid: i64, action: &str, text: &str) {
        let t: String = text.chars().take(2000).collect();
        let r = sqlx::query("INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)")
            .bind(mid)
            .bind(uid)
            .bind(action)
            .bind(t)
            .bind(now_str())
            .execute(&self.db)
            .await;
        if let Err(e) = r {
            tracing::error!("meetings: ghi lịch sử lỗi: {e}");
        }
    }

    /// Toàn thể viên chức đang làm việc (có phòng ban).
    async fn all_staff(&self) -> Result<Vec<i64>, sqlx::Error> {
        sqlx::query_scalar("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IS NOT NULL")
            .fetch_all(&self.db)
            .await
    }
    async fn dept_members(&self, dept_ids: &[i64]) -> Result<Vec<i64>, sqlx::Error> {
        if dept_ids.is_empty() {
            return Ok(vec![]);
        }
        let mut qb: QueryBuilder<Sqlite> =
            QueryBuilder::new("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN (");
        let mut sep = qb.separated(", ");
        for d in dept_ids {
            sep.push_bind(*d);
        }
        qb.push(")");
        qb.build_query_scalar().fetch_all(&self.db).await
    }

    /// Phòng họp đã có lịch trùng khoảng thời gian.
    /// CHỈ xét cuộc họp. Trùng với lượt đặt phòng của phân hệ Đặt lịch do `room_conflict_any` lo —
    /// mọi nơi gọi thật đều dùng hàm đó (đã rà 02/01/2027), hàm này để riêng cho phép kiểm đơn vị.
    pub async fn room_conflict(&self, room_id: i64, start: &str, end: &str, exclude: i64) -> Result<Option<RoomConflict>, sqlx::Error> {
        sqlx::query_as(
            "SELECT m.id, NULL AS booking_id, m.title, m.start_at, m.end_at, u.full_name AS chair_name FROM mt_meetings m \
             LEFT JOIN users u ON u.id = m.chair_id \
             WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id = ? AND m.id <> ? \
               AND m.start_at < ? AND m.end_at > ? ORDER BY m.start_at LIMIT 1",
        )
        .bind(room_id)
        .bind(exclude)
        .bind(end)
        .bind(start)
        .fetch_optional(&self.db)
        .await
        .and_then(|r: Option<RoomConflict>| Ok(r))
    }
    /// Chặn trùng hai chiều với phân hệ Đặt lịch (lượt đặt phòng họp) — khớp `ctx.bookingService.conflicts('room', …)` của Node.
    pub async fn room_conflict_any(&self, room_id: i64, start: &str, end: &str, exclude: i64) -> Result<Option<RoomConflict>, sqlx::Error> {
        if let Some(c) = self.room_conflict(room_id, start, end, exclude).await? {
            return Ok(Some(c));
        }
        let has: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'bk_bookings'").fetch_one(&self.db).await?;
        if has == 0 {
            return Ok(None);
        }
        let c = crate::booking::BookingService::new(self.db.clone()).conflicts("room", room_id, start, end, 0).await?;
        Ok(c.bookings.into_iter().next().map(|b| RoomConflict {
            id: 0,
            booking_id: Some(b.id),
            title: format!("Lượt đặt phòng “{}”", b.title),
            start_at: b.start_at,
            end_at: b.end_at,
            chair_name: b.requester_name,
        }))
    }
    /// Thành viên bị trùng lịch với cuộc họp khác (chỉ cảnh báo).
    pub async fn member_conflicts(&self, ids: &[i64], start: &str, end: &str, exclude: i64) -> Result<Vec<MemberConflict>, sqlx::Error> {
        if ids.is_empty() {
            return Ok(vec![]);
        }
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
            "SELECT x.user_id, u.full_name AS user_name, m.id AS meeting_id, m.title, m.start_at, m.end_at FROM mt_members x \
             JOIN mt_meetings m ON m.id = x.meeting_id JOIN users u ON u.id = x.user_id \
             WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.id <> ",
        );
        qb.push_bind(exclude).push(" AND m.start_at < ").push_bind(end.to_string());
        qb.push(" AND m.end_at > ").push_bind(start.to_string());
        qb.push(" AND x.response <> 'decline' AND x.user_id IN (");
        let mut sep = qb.separated(", ");
        for i in ids {
            sep.push_bind(*i);
        }
        qb.push(") ORDER BY u.full_name, m.start_at");
        qb.build_query_as().fetch_all(&self.db).await
    }

    /// Trùng lịch thành viên đã che theo quyền xem của người gọi — dùng CHUNG cho `/check` và `warnings[]` khi tạo/sửa.
    async fn shape_member_conflicts(&self, user: &User, list: Vec<MemberConflict>) -> Result<Vec<Value>, sqlx::Error> {
        let mut seen: HashMap<i64, bool> = HashMap::new();
        let mut out = Vec::with_capacity(list.len());
        for c in &list {
            let vis = match seen.get(&c.meeting_id) {
                Some(v) => *v,
                None => {
                    let v = match self.get(c.meeting_id).await? {
                        Some(o) => self.can_view(user, &o).await?,
                        None => false,
                    };
                    seen.insert(c.meeting_id, v);
                    v
                }
            };
            out.push(member_conflict_json(c, vis));
        }
        Ok(out)
    }

    /// Thêm điều kiện "người này được xem" vào câu truy vấn (khớp `visibleWhere`).
    fn push_visible(qb: &mut QueryBuilder<Sqlite>, user: &User) {
        if user.can(PERM_VIEW_ALL) {
            qb.push("1=1");
            return;
        }
        let u = user.id;
        qb.push("(m.in_week_schedule = 1 OR m.created_by = ").push_bind(u);
        qb.push(" OR m.chair_id = ").push_bind(u);
        qb.push(" OR m.secretary_id = ").push_bind(u);
        qb.push(" OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ").push_bind(u).push("))");
    }

    fn push_filter<'a>(qb: &mut QueryBuilder<Sqlite>, user: &User, f: &'a ListFilter, now: &'a str) {
        qb.push(" WHERE m.deleted_at IS NULL AND ");
        Self::push_visible(qb, user);
        let u = user.id;
        match f.scope.as_str() {
            "mine" => {
                qb.push(" AND (m.created_by = ").push_bind(u).push(" OR m.chair_id = ").push_bind(u);
                qb.push(" OR m.secretary_id = ").push_bind(u);
                qb.push(" OR EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ").push_bind(u).push("))");
            }
            "invites" => {
                qb.push(" AND EXISTS (SELECT 1 FROM mt_members x WHERE x.meeting_id = m.id AND x.user_id = ").push_bind(u);
                qb.push(" AND x.response = 'pending') AND m.status = 'scheduled' AND m.end_at >= ").push_bind(now);
            }
            "created" => {
                qb.push(" AND (m.created_by = ").push_bind(u).push(" OR m.chair_id = ").push_bind(u);
                qb.push(" OR m.secretary_id = ").push_bind(u).push(")");
            }
            "org" => {
                qb.push(" AND m.in_week_schedule = 1");
            }
            _ => {}
        }
        if let Some(from) = &f.from {
            qb.push(" AND m.end_at >= ").push_bind(format!("{} 00:00:00", &from[..from.len().min(10)]));
        }
        if let Some(to) = &f.to {
            qb.push(" AND m.start_at <= ").push_bind(format!("{} 23:59:59", &to[..to.len().min(10)]));
        }
        if f.when == "upcoming" {
            qb.push(" AND m.end_at >= ").push_bind(now);
        }
        if f.when == "past" {
            qb.push(" AND m.end_at < ").push_bind(now);
        }
        if let Some(k) = &f.kind {
            qb.push(" AND m.kind = ").push_bind(k.as_str());
        }
        if let Some(r) = f.room_id {
            qb.push(" AND m.room_id = ").push_bind(r);
        }
        if let Some(s) = &f.status {
            qb.push(" AND m.status = ").push_bind(s.as_str());
        }
        if let Some(d) = f.dept_id {
            qb.push(" AND (m.department_id = ").push_bind(d);
            qb.push(" OR EXISTS (SELECT 1 FROM mt_members x JOIN users xu ON xu.id = x.user_id WHERE x.meeting_id = m.id AND xu.department_id = ");
            qb.push_bind(d).push("))");
        }
        if let Some(q) = f.q.as_ref().filter(|q| !q.is_empty()) {
            let like = format!("%{q}%");
            qb.push(" AND (m.title LIKE ").push_bind(like.clone());
            qb.push(" OR m.agenda LIKE ").push_bind(like.clone());
            qb.push(" OR m.location LIKE ").push_bind(like).push(")");
        }
    }

    async fn list(&self, user: &User, f: &ListFilter, order: &str, limit: i64) -> Result<Vec<ListRow>, sqlx::Error> {
        let now = now_str();
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(list_select());
        Self::push_filter(&mut qb, user, f, &now);
        // `order` và `limit` là hằng/số do server quyết định, không lấy chuỗi từ người dùng.
        qb.push(" ORDER BY ").push(order).push(" LIMIT ").push_bind(limit);
        qb.build_query_as().fetch_all(&self.db).await
    }

    async fn count(&self, user: &User, f: &ListFilter) -> Result<i64, sqlx::Error> {
        let now = now_str();
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM mt_meetings m");
        Self::push_filter(&mut qb, user, f, &now);
        qb.build_query_scalar().fetch_one(&self.db).await
    }

    async fn members_of(&self, mid: i64) -> Result<Vec<MemberRow>, sqlx::Error> {
        sqlx::query_as(
            "SELECT x.meeting_id, x.user_id, x.role, x.response, x.response_note, x.responded_at, x.attendance, x.late_minutes, \
             x.excused, x.attendance_note, x.checked_by, x.checked_at, u.full_name AS user_name, u.department_id, d.name AS department_name \
             FROM mt_members x JOIN users u ON u.id = x.user_id LEFT JOIN departments d ON d.id = u.department_id \
             WHERE x.meeting_id = ? \
             ORDER BY CASE x.role WHEN 'chair' THEN 0 WHEN 'secretary' THEN 1 ELSE 2 END, d.sort_order, u.sort_order, u.full_name",
        )
        .bind(mid)
        .fetch_all(&self.db)
        .await
    }

    /// Đồng bộ thành viên: người đã điểm danh thì giữ lại; người tạo tự động "accept".
    async fn sync_members(
        &self,
        tx: &mut sqlx::SqliteConnection,
        mid: i64,
        want: &[i64],
        chair: Option<i64>,
        secretary: Option<i64>,
        creator: Option<i64>,
    ) -> Result<(Vec<i64>, Vec<i64>), sqlx::Error> {
        let existing: Vec<(i64, Option<String>)> = sqlx::query_as("SELECT user_id, attendance FROM mt_members WHERE meeting_id = ?")
            .bind(mid)
            .fetch_all(&mut *tx)
            .await?;
        let want_set: BTreeSet<i64> = want.iter().copied().collect();
        let have: HashMap<i64, Option<String>> = existing.into_iter().collect();
        let (mut added, mut removed) = (vec![], vec![]);
        for (uid, att) in &have {
            if !want_set.contains(uid) && att.is_none() {
                sqlx::query("DELETE FROM mt_members WHERE meeting_id = ? AND user_id = ?").bind(mid).bind(uid).execute(&mut *tx).await?;
                removed.push(*uid);
            }
        }
        let t = now_str();
        for uid in &want_set {
            let role = if Some(*uid) == chair {
                "chair"
            } else if Some(*uid) == secretary {
                "secretary"
            } else {
                "member"
            };
            if have.contains_key(uid) {
                sqlx::query("UPDATE mt_members SET role = ? WHERE meeting_id = ? AND user_id = ?").bind(role).bind(mid).bind(uid).execute(&mut *tx).await?;
            } else {
                let is_creator = Some(*uid) == creator;
                sqlx::query("INSERT INTO mt_members (meeting_id, user_id, role, response, responded_at) VALUES (?, ?, ?, ?, ?)")
                    .bind(mid)
                    .bind(uid)
                    .bind(role)
                    .bind(if is_creator { "accept" } else { "pending" })
                    .bind(if is_creator { Some(t.clone()) } else { None })
                    .execute(&mut *tx)
                    .await?;
                added.push(*uid);
            }
        }
        Ok((added, removed))
    }
}

// ── Trường dữ liệu cuộc họp (khớp `mSchema`) ─────────────────────────────────────────────────
#[derive(Clone, Debug, PartialEq)]
pub enum Val {
    Null,
    Int(i64),
    Str(String),
}

pub(crate) fn get_str(b: &Value, key: &str, max: usize, label: &str, required: bool) -> Result<Option<Val>, String> {
    match b.get(key) {
        None => Ok(None),
        Some(Value::Null) => {
            if required { Err(format!("{label} là bắt buộc")) } else { Ok(Some(Val::Null)) }
        }
        Some(v) => {
            let s = match v {
                Value::String(s) => s.trim().to_string(),
                other => other.to_string(),
            };
            if required && s.is_empty() {
                return Err(format!("{label} là bắt buộc"));
            }
            if s.chars().count() > max {
                return Err(format!("{label} tối đa {max} ký tự"));
            }
            Ok(Some(Val::Str(s)))
        }
    }
}
pub(crate) fn to_i64(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}
pub(crate) fn get_int(b: &Value, key: &str, label: &str) -> Result<Option<Val>, String> {
    match b.get(key) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(Val::Null)),
        Some(Value::String(s)) if s.is_empty() => Ok(Some(Val::Null)),
        Some(v) => to_i64(v).map(|n| Some(Val::Int(n))).ok_or_else(|| format!("{label} phải là số nguyên")),
    }
}
pub(crate) fn truthy(v: &Value) -> bool {
    matches!(v, Value::Bool(true))
        || matches!(v, Value::Number(n) if n.as_i64() == Some(1))
        || matches!(v, Value::String(s) if matches!(s.as_str(), "1" | "true" | "on"))
}
pub(crate) fn get_bool(b: &Value, key: &str) -> Option<Val> {
    b.get(key).map(|v| if v.is_null() { Val::Null } else { Val::Int(truthy(v) as i64) })
}
pub(crate) fn get_dt(b: &Value, key: &str, label: &str, required: bool) -> Result<Option<Val>, String> {
    match b.get(key) {
        None => Ok(None),
        Some(Value::Null) => if required { Err(format!("{label} là bắt buộc")) } else { Ok(Some(Val::Null)) },
        Some(Value::String(s)) if s.is_empty() => if required { Err(format!("{label} là bắt buộc")) } else { Ok(Some(Val::Null)) },
        Some(Value::String(s)) => norm_datetime(s).map(|x| Some(Val::Str(x))),
        Some(_) => Err(format!("{label} không hợp lệ")),
    }
}

/// Kiểm & làm sạch dữ liệu cuộc họp. `partial` = sửa (chỉ trường có gửi lên).
pub fn validate_meeting(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut out: Vec<(&'static str, Val)> = vec![];
    let mut put = |k: &'static str, v: Option<Val>, required: bool, label: &str| -> Result<(), String> {
        match v {
            Some(v) => out.push((k, v)),
            None if required && !partial => return Err(format!("{label} là bắt buộc")),
            None => {}
        }
        Ok(())
    };
    put("title", get_str(b, "title", 300, "Tiêu đề", true)?, true, "Tiêu đề")?;
    let kind = match b.get("kind") {
        None => None,
        Some(Value::String(s)) if KINDS.iter().any(|(c, _)| c == s) => Some(Val::Str(s.clone())),
        Some(_) => return Err("Loại cuộc họp không hợp lệ".into()),
    };
    put("kind", kind, true, "Loại cuộc họp")?;
    put("start_at", get_dt(b, "start_at", "Thời gian bắt đầu", true)?, true, "Thời gian bắt đầu")?;
    put("end_at", get_dt(b, "end_at", "Thời gian kết thúc", true)?, true, "Thời gian kết thúc")?;
    put("room_id", get_int(b, "room_id", "Phòng họp")?, false, "")?;
    put("location", get_str(b, "location", 300, "Địa điểm", false)?, false, "")?;
    put("chair_id", get_int(b, "chair_id", "Chủ trì")?, false, "")?;
    put("chair_text", get_str(b, "chair_text", 200, "chair_text", false)?, false, "")?;
    put("secretary_id", get_int(b, "secretary_id", "Thư ký")?, false, "")?;
    put("department_id", get_int(b, "department_id", "department_id")?, false, "")?;
    put("guests", get_str(b, "guests", 3000, "guests", false)?, false, "")?;
    put("agenda", get_str(b, "agenda", 20000, "agenda", false)?, false, "")?;
    put("participants_text", get_str(b, "participants_text", 1000, "participants_text", false)?, false, "")?;
    put("in_week_schedule", get_bool(b, "in_week_schedule"), false, "")?;
    put("all_staff", get_bool(b, "all_staff"), false, "")?;
    Ok(out)
}
pub(crate) fn val_of<'a>(d: &'a [(&'static str, Val)], k: &str) -> Option<&'a Val> {
    d.iter().find(|(n, _)| *n == k).map(|(_, v)| v)
}
pub(crate) fn str_of(d: &[(&'static str, Val)], k: &str) -> Option<String> {
    match val_of(d, k) {
        Some(Val::Str(s)) => Some(s.clone()),
        _ => None,
    }
}
pub(crate) fn int_of(d: &[(&'static str, Val)], k: &str) -> Option<i64> {
    match val_of(d, k) {
        Some(Val::Int(n)) => Some(*n),
        _ => None,
    }
}
fn set_val(d: &mut Vec<(&'static str, Val)>, k: &'static str, v: Val) {
    if let Some(e) = d.iter_mut().find(|(n, _)| *n == k) {
        e.1 = v;
    } else {
        d.push((k, v));
    }
}

pub(crate) fn uniq(it: impl IntoIterator<Item = i64>) -> Vec<i64> {
    it.into_iter().filter(|x| *x > 0).collect::<BTreeSet<_>>().into_iter().collect()
}
fn ids_of(b: &Value, key: &str) -> Vec<i64> {
    b.get(key).and_then(Value::as_array).map(|a| a.iter().filter_map(to_i64).collect()).unwrap_or_default()
}

impl MeetingService {
    /// Thành phần = member_ids ∪ (all_staff) ∪ thành viên các phòng ∪ chủ trì ∪ thư ký (khớp `expandMembers`).
    async fn expand_members(&self, body: &Value, all_staff: bool, chair: Option<i64>, secretary: Option<i64>) -> Result<Vec<i64>, sqlx::Error> {
        let mut ids = ids_of(body, "member_ids");
        if all_staff {
            ids.extend(self.all_staff().await?);
        }
        let depts = uniq(ids_of(body, "member_dept_ids"));
        ids.extend(self.dept_members(&depts).await?);
        ids.extend(chair);
        ids.extend(secretary);
        Ok(uniq(ids))
    }

    /// Kiểm hợp lệ trước khi lưu (phòng tồn tại/đang dùng, có nơi họp, không trùng phòng).
    async fn validate_place(&self, user: &User, start: &str, end: &str, room_id: Option<i64>, location: Option<&str>, exclude: i64) -> R<()> {
        check_times(start, end).map_err(bad)?;
        if let Some(rid) = room_id {
            let room = self.get_room(rid).await.map_err(db_err)?.ok_or_else(|| bad("Phòng họp không tồn tại"))?;
            if room.active == 0 {
                return Err(bad(format!("Phòng “{}” đang ngừng sử dụng", room.name)));
            }
        }
        if room_id.is_none() && location.map_or(true, str::is_empty) {
            return Err(bad("Cần chọn phòng họp hoặc nhập địa điểm"));
        }
        if let Some(rid) = room_id {
            if let Some(rc) = self.room_conflict_any(rid, start, end, exclude).await.map_err(db_err)? {
                let other = self.get(rc.id).await.map_err(db_err)?;
                let vis = rc.booking_id.is_some()
                    || match &other {
                        Some(o) => self.can_view(user, o).await.map_err(db_err)?,
                        None => false,
                    };
                let title = if vis { format!(": “{}”", rc.title) } else { String::new() };
                return Err(conflict(format!(
                    "Phòng họp đã có lịch từ {} đến {}{} — vui lòng chọn phòng hoặc thời gian khác",
                    &rc.start_at[11..16.min(rc.start_at.len())],
                    fmt_dt_vn(&rc.end_at),
                    title
                )));
            }
        }
        Ok(())
    }

    async fn place_name(&self, m: &MeetingRow) -> String {
        if let Some(rid) = m.room_id {
            if let Ok(Some(r)) = self.get_room(rid).await {
                return r.name;
            }
            return String::new();
        }
        m.location.clone().unwrap_or_default()
    }

    /// Làm giàu một dòng danh sách (khớp `decorate` + `guardListRow` của Node). Chỉ gọi cho cuộc họp người xem
    /// ĐÃ được xem (danh sách đã lọc quyền, chi tiết đã qua `load`): nội dung kết luận chỉ trả khi có quyền xem
    /// kết luận — cùng điều kiện với trang chi tiết; không thì null.
    async fn decorate(&self, row: ListRow, u: &User) -> Result<Value, sqlx::Error> {
        let uid = u.id;
        let me: Option<(String, Option<String>, Option<i64>, i64)> =
            sqlx::query_as("SELECT response, attendance, late_minutes, excused FROM mt_members WHERE meeting_id = ? AND user_id = ?")
                .bind(row.m.id)
                .bind(uid)
                .fetch_optional(&self.db)
                .await?;
        let place = row.room_name.clone().filter(|s| !s.is_empty()).or_else(|| row.m.location.clone()).unwrap_or_default();
        let kn = kind_name(&row.m.kind);
        let (see_concl, see_notice) = concl_access(u, &row.m, me.is_some(), true);
        let mut v = serde_json::to_value(&row).unwrap_or(Value::Null);
        if let Value::Object(o) = &mut v {
            if !see_notice {
                o.insert("conclusion_notice".into(), Value::Null);
            }
            if !see_concl {
                o.insert("concl_return_note".into(), Value::Null);
            }
            o.insert("my_response".into(), me.as_ref().map_or(Value::Null, |x| json!(x.0)));
            o.insert("my_attendance".into(), me.as_ref().map_or(Value::Null, |x| json!(x.1)));
            o.insert("my_late_minutes".into(), me.as_ref().map_or(Value::Null, |x| json!(x.2)));
            o.insert("my_excused".into(), json!(me.as_ref().map_or(0, |x| x.3)));
            o.insert("place".into(), json!(place));
            o.insert("kind_name".into(), json!(kn));
        }
        Ok(v)
    }
}

// ── Entity per-object (đăng ký "meeting" vào EntityRegistry) ─────────────────────────────────
pub struct MeetingEntity {
    svc: MeetingService,
}
impl MeetingEntity {
    pub fn new(svc: MeetingService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for MeetingEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(m)) => self.svc.can_view(user, &m).await.unwrap_or(false),
            _ => false,
        }
    }
    /// Bình luận: ai xem được thì bình luận được (như Node).
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    /// Đính kèm: người tổ chức hoặc thành viên (khớp `perm.upload`).
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(m)) => self.svc.can_manage(user, &m) || self.svc.is_member(m.id, user.id).await.unwrap_or(false),
            _ => false,
        }
    }
}

// ── Seed quyền (khớp `permissions` + `roleDefaults` của module Node; idempotent) ─────────────
/// Node đã tự gieo các quyền này khi chạy; hàm này chỉ đảm bảo đủ khi Rust khởi động trước.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    let perms = [
        (PERM_ROOMS, "Quản lý danh mục phòng họp"),
        (PERM_VIEW_ALL, "Xem toàn bộ lịch họp của cơ quan"),
        (PERM_FIXED, "Tạo lịch họp cố định hằng tuần của cơ quan"),
        (PERM_TEMPLATES, "Quản lý mẫu Word giấy mời, biên bản, thông báo kết luận cuộc họp"),
        (PERM_STATS, "Xem thống kê họp toàn cơ quan (số cuộc, giờ họp, tỷ lệ tham dự, việc sau họp)"),
    ];
    for (code, name) in perms {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'meetings', ?)")
            .bind(code)
            .bind(name)
            .execute(db)
            .await?;
    }
    let grants: [(&str, &[&str]); 4] = [
        ("director", &[PERM_VIEW_ALL, PERM_STATS]),
        ("manager", &[PERM_ROOMS]),
        ("clerk", &[PERM_ROOMS, PERM_TEMPLATES]),
        ("hr", &[PERM_STATS, PERM_TEMPLATES]),
    ];
    for (role, codes) in grants {
        for code in codes {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?")
                .bind(code)
                .bind(role)
                .execute(db)
                .await?;
        }
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────
/// Gắn bằng `.merge(meetings::routes())` + `.layer(Extension(MeetingService))` (hoặc dùng
/// [`routes_with`]). Segment tĩnh (`rooms`, `check`, `week`…) ưu tiên hơn `{id}`; mọi phương thức
/// của `{id}` (GET/PUT/DELETE) đều có — tránh lỗi 405/nuốt tuyến (§3.1).
pub fn routes<S: Clone + Send + Sync + 'static>() -> Router<S>
where
    Gateway: FromRef<S>,
{
    Router::new()
        .route("/api/meetings/meta", get(meta))
        .route("/api/meetings/rooms", get(rooms_list).post(room_create))
        .route("/api/meetings/rooms/schedule", get(rooms_schedule))
        .route("/api/meetings/rooms/{rid}", put(room_update).delete(room_delete))
        .route("/api/meetings/check", post(check))
        .route("/api/meetings/counts", get(counts))
        .route("/api/meetings/week", get(week))
        .route("/api/meetings/conclusions/{cid}", put(conclusion_update).delete(conclusion_delete))
        .route("/api/meetings/conclusions/{cid}/assign", post(conclusion_assign))
        .route("/api/meetings", get(list).post(create))
        .route("/api/meetings/{id}", get(detail).put(update).delete(remove))
        .route("/api/meetings/{id}/cancel", post(cancel))
        .route("/api/meetings/{id}/respond", post(respond))
        .route("/api/meetings/{id}/attendance", put(attendance))
        .route("/api/meetings/{id}/minutes", put(minutes))
        .route("/api/meetings/{id}/conclusions", post(conclusion_create))
        .merge(ext::routes())
        .merge(extra::routes())
        .merge(series_api::routes())
        .merge(goi6::routes())
}

/// Ba đường dẫn gốc `/series`, `/stats`, `/templates` đã viết native nhưng `main.rs` còn khai proxy Node
/// cho chúng (khai trùng sẽ panic). Nền thay 3 dòng proxy đó bằng `.merge(meetings::root_routes(meetings_svc.clone()))`.
#[allow(dead_code)]
pub fn root_routes<S: Clone + Send + Sync + 'static>(svc: MeetingService) -> Router<S>
where
    Gateway: FromRef<S>,
{
    series_api::root_routes::<S>().merge(extra::root_routes::<S>()).layer(Extension(svc))
}

/// Tiện ích: routes đã gắn sẵn service (trả `Router<S>` gắn được vào gateway bất kỳ state nào).
pub fn routes_with<S: Clone + Send + Sync + 'static>(svc: MeetingService) -> Router<S>
where
    Gateway: FromRef<S>,
{
    routes::<S>()
        .layer(Extension(svc))
        // Handler chỉ đọc `format`; giao diện lõi cũ gửi `format=csv&as=xlsx` (xem `docs::csv::as_xlsx`).
        .layer(axum::middleware::from_fn(crate::docs::csv::as_xlsx))
}

type Svc = Extension<MeetingService>;

/// Phần của gateway mà handler cuộc họp cần: cầu nối sự kiện và chuyển tiếp sang Node.
#[derive(Clone)]
pub struct Gateway(crate::AppState);

impl FromRef<crate::AppState> for Gateway {
    fn from_ref(s: &crate::AppState) -> Self {
        Gateway(s.clone())
    }
}

impl Gateway {
    /// Phát `meeting.*` sau khi đã commit — payload cùng dạng `ctx.events.emit` của bản Node.
    async fn emit(&self, svc: &MeetingService, name: &str, id: i64, actor: i64) {
        if !self.0.events.is_enabled() {
            return;
        }
        // Đọc trực tiếp (không lọc deleted_at) để sự kiện xóa vẫn có đủ trường.
        let row = sqlx::query_as::<_, (String, String, String, String, String, Option<i64>, Option<i64>)>(
            "SELECT title, kind, start_at, end_at, status, room_id, series_id FROM mt_meetings WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&svc.db)
        .await;
        match row {
            Ok(Some((title, kind, start_at, end_at, status, room_id, series_id))) => self.0.events.emit(
                name,
                json!({"id": id, "type": "meeting", "title": title, "actor_id": actor, "kind": kind,
                       "start_at": start_at, "end_at": end_at, "status": status, "room_id": room_id, "series_id": series_id}),
            ),
            Ok(None) => {}
            Err(x) => tracing::warn!("phát sự kiện '{name}': không đọc được cuộc họp {id}: {x}"),
        }
    }

    /// Chuyển nguyên yêu cầu sang Node, Node tự xác thực phiên và kiểm quyền trên cùng CSDL.
    /// Nay CHỈ còn một chỗ gọi: gửi thông báo kết luận **có mời khách ngoài**, vì thư ra ngoài đi qua
    /// hàng đợi SMTP của Node (cố ý — WAVE 8.4 giữ Node làm worker nền). Lịch họp định kỳ, kể cả thao
    /// tác "lần này và các lần sau", đã port native: xem `meetings/series_api.rs`.
    async fn forward(self, method: Method, path: String, h: HeaderMap, u: User, body: &Value) -> Out {
        let mut req = Request::new(Body::from(body.to_string()));
        *req.method_mut() = method;
        *req.uri_mut() = path.parse().map_err(|_| err(StatusCode::BAD_REQUEST, "đường dẫn không hợp lệ"))?;
        *req.headers_mut() = h;
        req.extensions_mut().insert(u);
        Ok(crate::proxy::proxy_handler(State(self.0), req).await)
    }
}

fn following(b: &Value) -> bool {
    b.get("scope").and_then(Value::as_str) == Some("following")
}
pub(crate) type Out = Result<Response, Response>;

pub(crate) fn guard_csrf(h: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(h) { Ok(()) } else { Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With")) }
}
pub(crate) fn need_perm(u: &User, p: &str) -> Result<(), Response> {
    if u.can(p) { Ok(()) } else { Err(err(StatusCode::FORBIDDEN, "bạn không có quyền dùng chức năng này")) }
}
pub(crate) fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
/// Như `ok` nhưng đính kèm tổng số bản ghi THẬT (đếm SAU khi đã lọc theo quyền của người gọi) và
/// cờ "đã cắt bớt" qua HTTP header `X-Total-Count` / `X-Truncated`. Giữ nguyên hình dạng JSON (mảng
/// phẳng) để KHÔNG phá bên gọi cũ; giao diện đọc header để báo "đang hiện N trên tổng M — lọc hẹp lại".
pub(crate) fn ok_count(v: Value, total: i64, truncated: bool) -> Out {
    use axum::http::{HeaderName, HeaderValue};
    let mut resp = Json(v).into_response();
    let h = resp.headers_mut();
    if let Ok(hv) = HeaderValue::from_str(&total.to_string()) {
        h.insert(HeaderName::from_static("x-total-count"), hv);
    }
    h.insert(HeaderName::from_static("x-truncated"), HeaderValue::from_static(if truncated { "1" } else { "0" }));
    Ok(resp)
}
pub(crate) fn e<T>(r: R<T>) -> Result<T, Response> {
    r.map_err(into_resp)
}
pub(crate) fn q<T>(r: Result<T, sqlx::Error>) -> Result<T, Response> {
    r.map_err(|x| into_resp(db_err(x)))
}

/// Nạp cuộc họp + kiểm quyền xem (404/403).
async fn load(svc: &MeetingService, user: &User, id: i64) -> Result<MeetingRow, Response> {
    let m = q(svc.get(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy cuộc họp")))?;
    if !q(svc.can_view(user, &m).await)? {
        return Err(into_resp(forbidden("Bạn không có quyền xem cuộc họp này")));
    }
    Ok(m)
}

async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let rooms: Vec<RoomRow> = q(sqlx::query_as(
        "SELECT id, name, capacity, location, equipment, active, sort_order, created_by, created_at, updated_at, deleted_at \
         FROM mt_rooms WHERE deleted_at IS NULL ORDER BY active DESC, sort_order, name",
    )
    .fetch_all(&svc.db)
    .await)?;
    let setting = |k: &'static str, d: &'static str| {
        let db = svc.db.clone();
        async move {
            sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = ?")
                .bind(k)
                .fetch_optional(&db)
                .await
                .ok()
                .flatten()
                .map(|s| s.trim_matches('"').to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| d.to_string())
        }
    };
    let remind: i64 = setting("meetings.remind_minutes", "30").await.parse().unwrap_or(30);
    let late: i64 = setting("meetings.late_threshold_minutes", "15").await.parse().unwrap_or(LATE_THRESHOLD);
    let pair = |a: String, b: String| json!([a, b]);
    let kinds: Map<String, Value> = KINDS.iter().map(|(c, n)| (c.to_string(), json!(n))).collect();
    let responses: Map<String, Value> = RESPONSES.iter().map(|(c, n)| (c.to_string(), json!(n))).collect();
    let attendance: Map<String, Value> = ATTENDANCE.iter().map(|(c, n)| (c.to_string(), json!(n))).collect();
    ok(json!({
        "kinds": kinds, "responses": responses, "attendance": attendance, "lateThreshold": if late > 0 { late } else { LATE_THRESHOLD },
        "remindMinutes": if remind > 0 { remind } else { 30 },
        "rooms": rooms,
        "perms": {
            "rooms": u.can(PERM_ROOMS), "viewAll": u.can(PERM_VIEW_ALL),
            "fixed": u.is_admin || u.can(PERM_FIXED), "admin": u.is_admin,
            "stats": u.can(PERM_VIEW_ALL) || u.can(PERM_STATS) || !u.managed_dept_ids.is_empty(),
            "templates": u.can(PERM_TEMPLATES),
        },
        "series": series_api::meta(&svc).await,
        "workHours": {
            "morning": pair(setting("work.morning_start", "07:30").await, setting("work.morning_end", "11:30").await),
            "afternoon": pair(setting("work.afternoon_start", "13:00").await, setting("work.afternoon_end", "17:00").await),
        },
        "orgName": setting("org.name", "").await, "parentOrg": setting("org.parent", "").await,
    }))
}

// ---- Phòng họp
#[derive(serde::Deserialize, Default)]
struct RoomsQ {
    active: Option<String>,
}
async fn rooms_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(p): Query<RoomsQ>) -> Out {
    let only_active = if p.active.as_deref() == Some("1") { " AND r.active = 1" } else { "" };
    let sql = format!(
        "SELECT r.id, r.name, r.capacity, r.location, r.equipment, r.active, r.sort_order, r.created_by, r.created_at, r.updated_at, r.deleted_at, \
         (SELECT COUNT(*) FROM mt_meetings m WHERE m.room_id = r.id AND m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.end_at >= ?) AS upcoming \
         FROM mt_rooms r WHERE r.deleted_at IS NULL{only_active} ORDER BY r.active DESC, r.sort_order, r.name"
    );
    // An toàn: `only_active` là hằng, không có dữ liệu người dùng.
    let rows: Vec<RoomListRow> = q(sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(now_str()).fetch_all(&svc.db).await)?;
    ok(json!(rows))
}

#[derive(serde::Deserialize, Default)]
struct ScheduleQ {
    from: Option<String>,
    to: Option<String>,
}
async fn rooms_schedule(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<ScheduleQ>) -> Out {
    let from = p.from.unwrap_or_else(today_str);
    let from = from[..from.len().min(10)].to_string();
    let to = p.to.unwrap_or_else(|| add_days(&from, 6));
    let to = to[..to.len().min(10)].to_string();
    #[derive(sqlx::FromRow)]
    struct S {
        id: i64,
        title: String,
        kind: String,
        start_at: String,
        end_at: String,
        room_id: i64,
        chair_id: Option<i64>,
        created_by: Option<i64>,
        in_week_schedule: i64,
        chair_name: Option<String>,
    }
    let rows: Vec<S> = q(sqlx::query_as(
        "SELECT m.id, m.title, m.kind, m.start_at, m.end_at, m.room_id, m.chair_id, m.created_by, m.in_week_schedule, u.full_name AS chair_name \
         FROM mt_meetings m LEFT JOIN users u ON u.id = m.chair_id \
         WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id IS NOT NULL AND m.start_at < ? AND m.end_at > ? ORDER BY m.start_at",
    )
    .bind(format!("{to} 23:59:59"))
    .bind(format!("{from} 00:00:00"))
    .fetch_all(&svc.db)
    .await)?;
    // Lịch phòng là thông tin công khai (phòng bận); tiêu đề chỉ hiện với người được xem.
    let mut items = vec![];
    for r in rows {
        let m = q(svc.get(r.id).await)?;
        let can = match &m {
            Some(m) => q(svc.can_view(&u, m).await)?,
            None => false,
        };
        items.push(if can {
            json!({"id": r.id, "title": r.title, "kind": r.kind, "start_at": r.start_at, "end_at": r.end_at, "room_id": r.room_id,
                   "chair_id": r.chair_id, "created_by": r.created_by, "in_week_schedule": r.in_week_schedule,
                   "chair_name": r.chair_name, "can_view": true})
        } else {
            json!({"id": r.id, "room_id": r.room_id, "start_at": r.start_at, "end_at": r.end_at, "title": "Đã có lịch", "can_view": false})
        });
    }
    ok(json!({"from": from, "to": to, "items": items}))
}

/// Kiểm & làm sạch dữ liệu phòng (khớp `roomSchema`).
fn validate_room(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut out = vec![];
    match get_str(b, "name", 120, "Tên phòng", true)? {
        Some(v) => out.push(("name", v)),
        None if !partial => return Err("Tên phòng là bắt buộc".into()),
        None => {}
    }
    if let Some(v) = get_int(b, "capacity", "Sức chứa")? {
        if let Val::Int(n) = v {
            if !(0..=10000).contains(&n) {
                return Err("Sức chứa phải từ 0 đến 10000".into());
            }
        }
        out.push(("capacity", v));
    }
    if let Some(v) = get_str(b, "location", 300, "location", false)? { out.push(("location", v)); }
    if let Some(v) = get_str(b, "equipment", 1000, "equipment", false)? { out.push(("equipment", v)); }
    if let Some(v) = get_bool(b, "active") { out.push(("active", v)); }
    if let Some(v) = get_int(b, "sort_order", "sort_order")? { out.push(("sort_order", v)); }
    Ok(out)
}
pub(crate) fn bind_val<'a>(qb: &mut QueryBuilder<Sqlite>, v: &'a Val) {
    match v {
        Val::Null => { qb.push_bind(Option::<i64>::None); }
        Val::Int(n) => { qb.push_bind(*n); }
        Val::Str(s) => { qb.push_bind(s.as_str()); }
    }
}
/// UPDATE động; tên cột lấy từ hằng `&'static str` do code quyết định (không từ người dùng).
pub(crate) async fn update_row(db: &SqlitePool, table: &'static str, id: i64, data: &[(&'static str, Val)], extra: &[(&'static str, Val)]) -> Result<(), sqlx::Error> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("UPDATE {table} SET "));
    let mut first = true;
    for (k, v) in data.iter().chain(extra.iter()) {
        if !first { qb.push(", "); }
        first = false;
        qb.push(*k).push(" = ");
        bind_val(&mut qb, v);
    }
    if first { return Ok(()); }
    qb.push(" WHERE id = ").push_bind(id);
    qb.build().execute(db).await?;
    Ok(())
}

async fn room_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_ROOMS)?;
    let d = validate_room(&b, false).map_err(|m| into_resp(bad(m)))?;
    let t = now_str();
    let active = match val_of(&d, "active") { Some(Val::Int(0)) => 0, _ => 1 };
    let r = q(sqlx::query("INSERT INTO mt_rooms (name, capacity, location, equipment, active, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(str_of(&d, "name"))
        .bind(int_of(&d, "capacity"))
        .bind(str_of(&d, "location"))
        .bind(str_of(&d, "equipment"))
        .bind(active)
        .bind(int_of(&d, "sort_order").unwrap_or(0))
        .bind(u.id)
        .bind(&t)
        .bind(&t)
        .execute(&svc.db)
        .await)?;
    let rid = r.last_insert_rowid();
    svc.audit(u.id, "meeting_room.create", "meeting_room", Some(rid), &format!("Thêm phòng họp {}", str_of(&d, "name").unwrap_or_default()), None).await;
    ok(json!({"id": rid}))
}
async fn room_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_ROOMS)?;
    let room = q(svc.get_room(rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phòng họp")))?;
    let d = validate_room(&b, true).map_err(|m| into_resp(bad(m)))?;
    q(update_row(&svc.db, "mt_rooms", room.id, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    svc.audit(u.id, "meeting_room.update", "meeting_room", Some(room.id), &format!("Sửa phòng họp {}", room.name), Some(b.clone())).await;
    ok(json!({"ok": true}))
}
async fn room_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_ROOMS)?;
    let room = q(svc.get_room(rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy phòng họp")))?;
    let future: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM mt_meetings WHERE room_id = ? AND deleted_at IS NULL AND status <> 'cancelled' AND end_at >= ?")
        .bind(room.id)
        .bind(now_str())
        .fetch_one(&svc.db)
        .await)?;
    if future > 0 {
        return Err(into_resp(bad(format!("Phòng còn {future} lịch họp sắp tới — hãy chuyển lịch hoặc ngừng sử dụng phòng thay vì xóa"))));
    }
    q(update_row(&svc.db, "mt_rooms", room.id, &[], &[("deleted_at", Val::Str(now_str()))]).await)?;
    svc.audit(u.id, "meeting_room.delete", "meeting_room", Some(room.id), &format!("Xóa phòng họp {}", room.name), None).await;
    ok(json!({"ok": true}))
}

// ---- Kiểm trùng lịch
async fn check(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let pick = |k: &str| b.get(k).and_then(to_i64);
    let start = get_dt(&b, "start_at", "Thời gian bắt đầu", true).map_err(|m| into_resp(bad(m)))?;
    let end = get_dt(&b, "end_at", "Thời gian kết thúc", true).map_err(|m| into_resp(bad(m)))?;
    let (Some(Val::Str(start)), Some(Val::Str(end))) = (start, end) else {
        return ok(json!({"room_conflict": null, "member_conflicts": [], "invalid": true}));
    };
    if end <= start {
        return ok(json!({"room_conflict": null, "member_conflicts": [], "invalid": true}));
    }
    let all_staff = b.get("all_staff").map_or(false, truthy);
    let members = q(svc.expand_members(&b, all_staff, pick("chair_id"), pick("secretary_id")).await)?;
    let exclude = pick("exclude_id").unwrap_or(0);
    let room = match pick("room_id") { Some(r) => q(svc.get_room(r).await)?, None => None };
    let rc = match pick("room_id") { Some(r) => q(svc.room_conflict_any(r, &start, &end, exclude).await)?, None => None };
    let rc_json = match rc {
        Some(c) => {
            let other = q(svc.get(c.id).await)?;
            let vis = c.booking_id.is_some() || match &other { Some(o) => q(svc.can_view(&u, o).await)?, None => false };
            Some(room_conflict_json(&c, vis))
        }
        None => None,
    };
    let mcs = q(svc.shape_member_conflicts(&u, q(svc.member_conflicts(&members, &start, &end, exclude).await)?).await)?;
    let cap = room.and_then(|r| r.capacity.filter(|c| *c > 0 && (members.len() as i64) > *c).map(|c| format!("Số thành phần ({}) vượt sức chứa phòng ({c})", members.len())));
    ok(json!({"room_conflict": rc_json, "member_conflicts": mcs, "capacity_warning": cap, "member_count": members.len()}))
}

// ---- Danh sách, đếm, lịch tuần
#[derive(serde::Deserialize, Default)]
struct ListQ {
    scope: Option<String>,
    from: Option<String>,
    to: Option<String>,
    when: Option<String>,
    kind: Option<String>,
    room_id: Option<String>,
    status: Option<String>,
    dept_id: Option<String>,
    q: Option<String>,
    limit: Option<String>,
    format: Option<String>,
    date: Option<String>,
    include_cancelled: Option<String>,
    /// Dòng 607 — khoảng hiển thị của lịch: `day` | `week` (mặc định) | `month`.
    span: Option<String>,
}
fn nz(s: &Option<String>) -> Option<String> {
    s.as_ref().filter(|x| !x.is_empty()).cloned()
}
fn nz_int(s: &Option<String>) -> Option<i64> {
    s.as_ref().and_then(|x| x.trim().parse().ok()).filter(|n| *n != 0)
}
fn filter_of(p: &ListQ) -> ListFilter {
    ListFilter {
        scope: p.scope.clone().unwrap_or_default(),
        from: nz(&p.from),
        to: nz(&p.to),
        when: p.when.clone().unwrap_or_default(),
        kind: nz(&p.kind),
        room_id: nz_int(&p.room_id),
        status: nz(&p.status),
        dept_id: nz_int(&p.dept_id),
        q: nz(&p.q),
    }
}

/// Ô CSV an toàn: bọc nháy khi cần + chống chèn công thức Excel (`=`, `+`, `-`, `@`).
pub(crate) fn csv_cell(s: &str) -> String {
    let mut t = s.to_string();
    if t.starts_with(['=', '+', '-', '@']) {
        t.insert(0, '\'');
    }
    if t.contains([',', '"', '\n', '\r']) { format!("\"{}\"", t.replace('"', "\"\"")) } else { t }
}
pub(crate) fn csv_response(name: &str, header: &[&str], rows: Vec<Vec<String>>) -> Response {
    let mut out = String::from('\u{feff}');
    out.push_str(&header.iter().map(|h| csv_cell(h)).collect::<Vec<_>>().join(","));
    out.push_str("\r\n");
    for r in rows {
        out.push_str(&r.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(","));
        out.push_str("\r\n");
    }
    (
        [(header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\""))],
        out,
    )
        .into_response()
}

async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<ListQ>) -> Out {
    let f = filter_of(&p);
    let order = if f.when == "past" { "m.start_at DESC" } else { "m.start_at" };
    let limit = p.limit.as_ref().and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(500).min(3000);
    let rows = q(svc.list(&u, &f, order, limit).await)?;
    if p.format.as_deref() == Some("csv") {
        let mut out = vec![];
        for r in rows {
            let members = q(svc.members_of(r.m.id).await)?;
            out.push(csv_row(&r, &members));
        }
        return Ok(csv_response("danh-sach-cuoc-hop.csv", &CSV_HEADER[1..], out.into_iter().map(|r| r[1..].to_vec()).collect()));
    }
    let mut res = vec![];
    for r in rows {
        res.push(q(svc.decorate(r, &u).await)?);
    }
    ok(json!(res))
}
const CSV_HEADER: [&str; 12] = ["", "Ngày", "Bắt đầu", "Kết thúc", "Nội dung", "Loại", "Địa điểm", "Chủ trì", "Thư ký", "Thành phần", "Lịch công tác tuần", "Trạng thái"];
/// Hàng CSV: phần tử 0 là cột phụ (Thứ,ngày/Buổi — dùng cho lịch tuần), 1.. là cột chung.
fn csv_row(r: &ListRow, members: &[MemberRow]) -> Vec<String> {
    let names: Vec<String> = members.iter().filter(|x| x.role == "member").filter_map(|x| x.user_name.clone()).collect();
    let place = r.room_name.clone().filter(|s| !s.is_empty()).or_else(|| r.m.location.clone()).unwrap_or_default();
    vec![
        String::new(),
        fmt_d_vn(&r.m.start_at),
        r.m.start_at.get(11..16).unwrap_or("").to_string(),
        fmt_dt_vn(&r.m.end_at),
        r.m.title.clone(),
        kind_name(&r.m.kind),
        place,
        r.chair_name.clone().or_else(|| r.m.chair_text.clone()).unwrap_or_default(),
        r.secretary_name.clone().unwrap_or_default(),
        participants_label(r.m.participants_text.as_deref(), r.m.all_staff != 0, r.m.guests.as_deref(), &names),
        if r.m.in_week_schedule != 0 { "Có".into() } else { String::new() },
        if r.m.status == "cancelled" { "Đã hủy".into() } else { "Theo lịch".into() },
    ]
}

async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let mut out = Map::new();
    for scope in ["mine", "invites", "created"] {
        let f = ListFilter { scope: scope.into(), when: "upcoming".into(), status: Some("scheduled".into()), ..Default::default() };
        out.insert(scope.into(), json!(q(svc.count(&u, &f).await)?));
    }
    ok(Value::Object(out))
}

async fn week(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<ListQ>) -> Out {
    // Dòng 607 — LỊCH HỢP NHẤT: cùng một tuyến phục vụ cả ngày, tuần và tháng. Giao diện chỉ đổi
    // `span`, không phải gọi năm lần rồi tự ghép (gọi năm lần là năm lần chờ, và dễ lệch nhau).
    let moc = p.date.as_deref().filter(|s| !s.is_empty()).unwrap_or(&today_str()).to_string();
    let span = match p.span.as_deref() {
        Some("day") => "day",
        Some("month") => "month",
        _ => "week",
    };
    let (start, end) = match span {
        "day" => (moc.clone(), moc.clone()),
        "month" => {
            let dau = format!("{}-01", moc.get(..7).unwrap_or("2026-01"));
            // Cuối tháng = ngày 1 tháng sau lùi một ngày; khỏi phải nhớ tháng nào 30, tháng nào 31,
            // và năm nào nhuận.
            let (y, m) = (dau[..4].parse::<i32>().unwrap_or(2026), dau[5..7].parse::<u32>().unwrap_or(1));
            let (ys, ms) = if m == 12 { (y + 1, 1) } else { (y, m + 1) };
            (dau, add_days(&format!("{ys:04}-{ms:02}-01"), -1))
        }
        _ => {
            let s = monday_of(&moc);
            let e = add_days(&s, 6);
            (s, e)
        }
    };
    let scope = match p.scope.as_deref() {
        Some(s @ ("org" | "mine" | "dept" | "all")) => s.to_string(),
        _ => "org".to_string(),
    };
    let mut f = ListFilter {
        scope: if scope == "all" || scope == "dept" { String::new() } else { scope.clone() },
        from: Some(start.clone()),
        to: Some(end.clone()),
        ..Default::default()
    };
    if scope == "dept" {
        f.dept_id = nz_int(&p.dept_id).or(u.department_id).filter(|n| *n != 0);
    }
    if p.include_cancelled.as_deref() != Some("1") {
        f.status = Some("scheduled".into());
    }
    let rows = q(svc.list(&u, &f, "m.start_at, m.end_at", 100000).await)?;
    if p.format.as_deref() == Some("csv") {
        let mut out = vec![];
        for r in &rows {
            let members = q(svc.members_of(r.m.id).await)?;
            let mut row = csv_row(r, &members);
            let wd = parse_ymd(&r.m.start_at).map_or("", |d| WEEKDAYS[(d.weekday().number_days_from_sunday()) as usize]);
            row[0] = format!("{wd}, {}", fmt_d_vn(&r.m.start_at));
            let session = if r.m.start_at.get(11..13).unwrap_or("00") < "12" { "Sáng" } else { "Chiều" };
            row.insert(1, session.into());
            out.push(row);
        }
        let mut header = vec!["Thứ, ngày", "Buổi"];
        header.extend_from_slice(&CSV_HEADER[2..]);
        return Ok(csv_response(&format!("lich-cong-tac-tuan-{start}.csv"), &header, out));
    }
    let mut items = vec![];
    for r in rows {
        let mid = r.m.id;
        let mut v = q(svc.decorate(r, &u).await)?;
        let members = q(svc.members_of(mid).await)?;
        let names: Vec<String> = members.iter().filter(|x| x.role == "member").filter_map(|x| x.user_name.clone()).collect();
        if let Value::Object(o) = &mut v {
            let label = participants_label(
                o.get("participants_text").and_then(Value::as_str),
                o.get("all_staff").and_then(Value::as_i64) == Some(1),
                o.get("guests").and_then(Value::as_str),
                &names,
            );
            o.insert("member_ids".into(), json!(members.iter().map(|x| x.user_id).collect::<Vec<_>>()));
            o.insert("participants_label".into(), json!(label));
        }
        items.push(v);
    }
    let mut days: Vec<String> = vec![];
    let mut d = start.clone();
    while d <= end && days.len() < 40 {
        days.push(d.clone());
        d = add_days(&d, 1);
    }
    ok(json!({"start": start, "end": end, "scope": scope, "span": span, "days": days, "items": items}))
}

// ---- Tạo / chi tiết / sửa / hủy / xóa
async fn create(State(gw): State<Gateway>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let mut d = validate_meeting(&b, false).map_err(|m| into_resp(bad(m)))?;
    // in_week_schedule/all_staff mặc định 0; chào cờ mặc định toàn thể nếu không gửi all_staff.
    let mut all_staff = matches!(val_of(&d, "all_staff"), Some(Val::Int(1)));
    if str_of(&d, "kind").as_deref() == Some("flag_ceremony") && b.get("all_staff").is_none() {
        all_staff = true;
    }
    set_val(&mut d, "all_staff", Val::Int(all_staff as i64));
    let in_week = matches!(val_of(&d, "in_week_schedule"), Some(Val::Int(1)));
    set_val(&mut d, "in_week_schedule", Val::Int(in_week as i64));
    if int_of(&d, "chair_id").is_none() && str_of(&d, "chair_text").map_or(true, |s| s.is_empty()) {
        set_val(&mut d, "chair_id", Val::Int(u.id));
    }
    let (start, end) = (str_of(&d, "start_at").unwrap_or_default(), str_of(&d, "end_at").unwrap_or_default());
    e(svc.validate_place(&u, &start, &end, int_of(&d, "room_id"), str_of(&d, "location").as_deref(), 0).await)?;
    let (chair, secretary) = (int_of(&d, "chair_id"), int_of(&d, "secretary_id"));
    let members = q(svc.expand_members(&b, all_staff, chair, secretary).await)?;
    if members.is_empty() {
        return Err(into_resp(bad("Cần chọn thành phần tham dự")));
    }
    let t = now_str();
    let mut tx = q(svc.db.begin().await)?;
    let res = q(sqlx::query(
        "INSERT INTO mt_meetings (title, kind, start_at, end_at, room_id, location, chair_id, chair_text, secretary_id, department_id, \
         guests, agenda, participants_text, in_week_schedule, all_staff, status, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)",
    )
    .bind(str_of(&d, "title"))
    .bind(str_of(&d, "kind"))
    .bind(&start)
    .bind(&end)
    .bind(int_of(&d, "room_id"))
    .bind(str_of(&d, "location"))
    .bind(chair)
    .bind(str_of(&d, "chair_text"))
    .bind(secretary)
    .bind(int_of(&d, "department_id"))
    .bind(str_of(&d, "guests"))
    .bind(str_of(&d, "agenda"))
    .bind(str_of(&d, "participants_text"))
    .bind(in_week as i64)
    .bind(all_staff as i64)
    .bind(u.id)
    .bind(&t)
    .bind(&t)
    .execute(&mut *tx)
    .await)?;
    let id = res.last_insert_rowid();
    q(svc.sync_members(&mut tx, id, &members, chair, secretary, Some(u.id)).await)?;
    q(sqlx::query("INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, 'create', ?, ?)")
        .bind(id)
        .bind(u.id)
        .bind(format!("tạo lịch: {} – {}", fmt_dt_vn(&start), &end[11..16]))
        .bind(&t)
        .execute(&mut *tx)
        .await)?;
    q(tx.commit().await)?;
    gw.emit(&svc, "meeting.created", id, u.id).await;
    if let Some(m) = q(svc.get(id).await)? {
        let body = format!("{} tại {}", fmt_dt_vn(&m.start_at), svc.place_name(&m).await);
        svc.notify(&m, &members, &format!("{} mời bạn tham dự", svc.name_of(Some(u.id)).await), Some(&body), u.id).await;
    }
    svc.attach(u.id, &b, "meeting", id).await;
    svc.audit(u.id, "meeting.create", "meeting", Some(id), &format!("Tạo cuộc họp: {}", str_of(&d, "title").unwrap_or_default()), Some(json!({"start": start, "room": int_of(&d, "room_id")}))).await;
    let warnings = q(svc.shape_member_conflicts(&u, q(svc.member_conflicts(&members, &start, &end, id).await)?).await)?;
    ok(json!({"id": id, "warnings": warnings}))
}

async fn detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let m = load(&svc, &u, id).await?;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(list_select());
    qb.push(" WHERE m.id = ").push_bind(m.id);
    let row: ListRow = q(qb.build_query_as().fetch_one(&svc.db).await)?;
    let mut full = q(svc.decorate(row, &u).await)?;
    let members = q(svc.members_of(m.id).await)?;
    // Node chỉ nối `tasks` khi module Công việc có; Rust đọc thẳng bảng `tasks` (chung SQLite) nên luôn nối được.
    let conclusions: Vec<ConclusionRow> = q(sqlx::query_as(
        "SELECT c.id, c.meeting_id, c.content, c.assignee_id, c.due_date, c.task_id, c.sort_order, c.created_by, c.created_at, c.updated_at, \
         u.full_name AS assignee_name, t.status AS task_status, t.progress AS task_progress, t.due_date AS task_due, t.completed_at AS task_completed_at \
         FROM mt_conclusions c LEFT JOIN users u ON u.id = c.assignee_id LEFT JOIN tasks t ON t.id = c.task_id AND t.deleted_at IS NULL \
         WHERE c.meeting_id = ? AND c.deleted_at IS NULL ORDER BY c.sort_order, c.id",
    )
    .bind(m.id)
    .fetch_all(&svc.db)
    .await)?;
    let history: Vec<HistoryRow> = q(sqlx::query_as(
        "SELECT h.id, h.meeting_id, h.user_id, h.action, h.text, h.created_at, u.full_name AS user_name \
         FROM mt_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.meeting_id = ? ORDER BY h.id DESC",
    )
    .bind(m.id)
    .fetch_all(&svc.db)
    .await)?;
    let manage = svc.can_manage(&u, &m);
    let scheduled = m.status == "scheduled";
    let is_member = q(svc.is_member(m.id, u.id).await)?;
    let attended: Option<i64> = q(sqlx::query_scalar("SELECT 1 FROM mt_members WHERE meeting_id = ? AND attendance IS NOT NULL")
        .bind(m.id)
        .fetch_optional(&svc.db)
        .await)?;
    let soon = fmt_dt(local_now() + Duration::minutes(30));
    let names: Vec<String> = members.iter().filter(|x| x.role == "member").filter_map(|x| x.user_name.clone()).collect();
    let label = participants_label(m.participants_text.as_deref(), m.all_staff != 0, m.guests.as_deref(), &names);
    let (series, series_issue) = q(svc.series_detail_of(&u, &m).await)?;
    let (mb, cb) = (svc.name_of(m.minutes_by).await, svc.name_of(m.created_by).await);
    if let Value::Object(o) = &mut full {
        o.insert("members".into(), json!(members));
        o.insert("participants_label".into(), json!(label));
        o.insert("conclusions".into(), json!(conclusions));
        o.insert("history".into(), json!(history));
        o.insert("minutes_by_name".into(), json!(mb));
        o.insert("created_by_name".into(), json!(cb));
        o.insert("perm".into(), json!({
            "manage": manage, "edit": manage && scheduled, "cancel": manage && scheduled,
            "remove": manage && attended.is_none(),
            "respond": scheduled && is_member && m.end_at >= now_str(),
            "attendance": manage && scheduled && m.start_at <= soon,
            "minutes": manage, "conclusions": manage,
            "assign": manage, "upload": manage || is_member,
        }));
        o.insert("has_tasks".into(), json!(true));
        o.insert("series".into(), series);
        o.insert("series_issue".into(), series_issue);
    }
    q(ext::decorate(&svc, &u, &m, &mut full).await)?;
    ok(full)
}

async fn update(State(gw): State<Gateway>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if following(&b) {
        // "Lần này và các lần sau": cập nhật chuỗi + các lần chưa diễn ra.
        let mut out = svc.edit_following(&u, &m, &b).await?;
        let c = out["conflicts"].as_array().cloned().unwrap_or_default();
        out["conflicts"] = json!(q(svc.shape_conflicts(&u, c).await)?);
        out["ok"] = json!(true);
        out["series_id"] = json!(m.series_id);
        gw.emit(&svc, "meeting.updated", m.id, u.id).await;
        return ok(out);
    }
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ người tạo, chủ trì hoặc thư ký được sửa cuộc họp")));
    }
    if m.status != "scheduled" {
        return Err(into_resp(bad("Cuộc họp đã hủy")));
    }
    let mut d = validate_meeting(&b, true).map_err(|x| into_resp(bad(x)))?;
    for k in ["in_week_schedule", "all_staff"] {
        if let Some(v) = val_of(&d, k).cloned() {
            let on = matches!(v, Val::Int(1));
            set_val(&mut d, if k == "in_week_schedule" { "in_week_schedule" } else { "all_staff" }, Val::Int(on as i64));
        }
    }
    // Giá trị sau hợp nhất (để kiểm hợp lệ)
    let eff_str = |k: &str, cur: &str| str_of(&d, k).unwrap_or_else(|| cur.to_string());
    let (start, end) = (eff_str("start_at", &m.start_at), eff_str("end_at", &m.end_at));
    let room_id = match val_of(&d, "room_id") { Some(Val::Int(n)) => Some(*n), Some(_) => None, None => m.room_id };
    let location = match val_of(&d, "location") { Some(Val::Str(s)) => Some(s.clone()), Some(_) => None, None => m.location.clone() };
    if matches!(val_of(&d, "room_id"), Some(Val::Null)) && location.as_deref().map_or(true, str::is_empty) {
        return Err(into_resp(bad("Cần chọn phòng họp hoặc nhập địa điểm")));
    }
    e(svc.validate_place(&u, &start, &end, room_id, location.as_deref(), m.id).await)?;
    let time_changed = start != m.start_at || end != m.end_at;
    let place_changed = room_id != m.room_id || location != m.location;
    let chair = match val_of(&d, "chair_id") { Some(Val::Int(n)) => Some(*n), Some(_) => None, None => m.chair_id };
    let secretary = match val_of(&d, "secretary_id") { Some(Val::Int(n)) => Some(*n), Some(_) => None, None => m.secretary_id };
    let all_staff = match val_of(&d, "all_staff") { Some(Val::Int(n)) => *n != 0, _ => m.all_staff != 0 };
    let touch = b.get("member_ids").is_some() || b.get("member_dept_ids").is_some() || val_of(&d, "all_staff").is_some()
        || val_of(&d, "chair_id").is_some() || val_of(&d, "secretary_id").is_some();

    let mut extra = vec![("updated_at", Val::Str(now_str()))];
    if time_changed { extra.push(("reminded_at", Val::Null)); }
    if m.series_id.is_some() { extra.push(("series_detached", Val::Int(1))); }
    let (mut added, mut removed) = (vec![], vec![]);
    let mut tx = q(svc.db.begin().await)?;
    // Cập nhật trong giao dịch (UPDATE động dùng QueryBuilder trên kết nối giao dịch).
    {
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE mt_meetings SET ");
        for (i, (k, v)) in d.iter().chain(extra.iter()).enumerate() {
            if i > 0 { qb.push(", "); }
            qb.push(*k).push(" = ");
            bind_val(&mut qb, v);
        }
        qb.push(" WHERE id = ").push_bind(m.id);
        q(qb.build().execute(&mut *tx).await)?;
    }
    if touch {
        let current = if b.get("member_ids").is_some() { vec![] } else { q(svc.member_ids(m.id).await)? };
        let mut members = current;
        members.extend(q(svc.expand_members(&b, all_staff, chair, secretary).await)?);
        let members = uniq(members);
        if members.is_empty() {
            return Err(into_resp(bad("Cần chọn thành phần tham dự")));
        }
        (added, removed) = q(svc.sync_members(&mut tx, m.id, &members, chair, secretary, m.created_by).await)?;
    }
    if time_changed {
        q(sqlx::query("UPDATE mt_members SET response = 'pending', responded_at = NULL WHERE meeting_id = ? AND response = 'decline'")
            .bind(m.id)
            .execute(&mut *tx)
            .await)?;
    }
    let mut chg = vec![];
    if time_changed { chg.push(format!("thời gian → {} – {}", fmt_dt_vn(&start), &end[11..16])); }
    if place_changed { chg.push("địa điểm".into()); }
    if !added.is_empty() { chg.push(format!("thêm {} thành viên", added.len())); }
    if !removed.is_empty() { chg.push(format!("bớt {} thành viên", removed.len())); }
    let text = if chg.is_empty() { "cập nhật thông tin".to_string() } else { format!("cập nhật: {}", chg.join(", ")) };
    q(sqlx::query("INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, 'update', ?, ?)")
        .bind(m.id)
        .bind(u.id)
        .bind(text)
        .bind(now_str())
        .execute(&mut *tx)
        .await)?;
    q(tx.commit().await)?;
    gw.emit(&svc, "meeting.updated", m.id, u.id).await;
    svc.audit(u.id, "meeting.update", "meeting", Some(m.id), &format!("Sửa cuộc họp: {}", str_of(&d, "title").unwrap_or_else(|| m.title.clone())), Some(b.clone())).await;
    let ids = q(svc.member_ids(m.id).await)?;
    if let Some(fresh) = q(svc.get(m.id).await)? {
        let place = svc.place_name(&fresh).await;
        if fresh.series_id.is_some() && (fresh.room_id.is_some() || !fresh.location.as_deref().unwrap_or("").starts_with("Chưa bố trí phòng")) {
            svc.resolve_issues(fresh.id, "đã sửa riêng lần họp (chọn phòng/địa điểm khác)").await;
        }
        let body = format!("{} tại {place}", fmt_dt_vn(&fresh.start_at));
        let kept: Vec<i64> = ids.iter().copied().filter(|x| !added.contains(x)).collect();
        svc.notify(&fresh, &kept, &format!("{} thay đổi lịch", svc.name_of(Some(u.id)).await), Some(&body), u.id).await;
        svc.notify(&fresh, &added, &format!("{} mời bạn tham dự", svc.name_of(Some(u.id)).await), Some(&body), u.id).await;
        svc.notify(&fresh, &removed, "Bạn không còn trong thành phần cuộc họp", None, u.id).await;
    }
    let warnings = q(svc.shape_member_conflicts(&u, q(svc.member_conflicts(&ids, &start, &end, m.id).await)?).await)?;
    ok(json!({"ok": true, "warnings": warnings}))
}

async fn cancel(State(gw): State<Gateway>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if m.status != "scheduled" {
        return Err(into_resp(bad("Cuộc họp đã hủy")));
    }
    let reason = match get_str(&b, "reason", 2000, "Lý do hủy", true).map_err(|x| into_resp(bad(x)))? {
        Some(Val::Str(s)) => s,
        _ => return Err(into_resp(bad("Lý do hủy là bắt buộc"))),
    };
    if following(&b) {
        // Hủy lần này và mọi lần sau (kết thúc chuỗi từ ngày của lần này).
        let s = match m.series_id {
            Some(sid) => q(svc.series(sid).await)?,
            None => None,
        };
        let s = s.ok_or_else(|| into_resp(bad("Cuộc họp này không thuộc chuỗi lặp lại")))?;
        if !series_api::can_manage_series(&u, &s) {
            return Err(into_resp(forbidden("Chỉ người tạo, chủ trì hoặc thư ký của cuộc họp lặp lại được hủy các lần sau")));
        }
        if s.get("status").and_then(Value::as_str) == Some("ended") {
            return Err(into_resp(bad("Cuộc họp lặp lại đã kết thúc")));
        }
        let from = m.series_date.clone().unwrap_or_else(|| m.start_at[..10].to_string()).max(today_str());
        let mut out = q(svc.end_series(&s, &u, &from, &reason).await)?;
        out["ok"] = json!(true);
        out["series_id"] = json!(m.series_id);
        gw.emit(&svc, "meeting.updated", m.id, u.id).await;
        return ok(out);
    }
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ người tạo, chủ trì hoặc thư ký được hủy cuộc họp")));
    }
    let t = now_str();
    let mut tx = q(svc.db.begin().await)?;
    q(sqlx::query("UPDATE mt_meetings SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ?, updated_at = ? WHERE id = ?")
        .bind(&reason)
        .bind(u.id)
        .bind(&t)
        .bind(&t)
        .bind(m.id)
        .execute(&mut *tx)
        .await)?;
    q(sqlx::query("INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, 'cancel', ?, ?)")
        .bind(m.id)
        .bind(u.id)
        .bind(format!("hủy cuộc họp: {reason}"))
        .bind(&t)
        .execute(&mut *tx)
        .await)?;
    q(tx.commit().await)?;
    gw.emit(&svc, "meeting.updated", m.id, u.id).await;
    svc.audit(u.id, "meeting.cancel", "meeting", Some(m.id), &format!("Hủy cuộc họp: {}", m.title), Some(json!({"reason": reason}))).await;
    if m.series_id.is_some() {
        svc.resolve_issues(m.id, "đã hủy").await;
    }
    let body = format!("{} — Lý do: {reason}", fmt_dt_vn(&m.start_at));
    svc.notify(&m, &svc.watchers(&m).await, &format!("{} đã HỦY cuộc họp", svc.name_of(Some(u.id)).await), Some(&body), u.id).await;
    ok(json!({"ok": true}))
}

async fn remove(State(gw): State<Gateway>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("bạn không có quyền dùng chức năng này")));
    }
    let attended: Option<i64> = q(sqlx::query_scalar("SELECT 1 FROM mt_members WHERE meeting_id = ? AND attendance IS NOT NULL")
        .bind(m.id)
        .fetch_optional(&svc.db)
        .await)?;
    if attended.is_some() {
        return Err(into_resp(bad("Cuộc họp đã điểm danh — không thể xóa (dữ liệu dùng cho đánh giá xếp loại)")));
    }
    // Lần họp lặp lại giữ series_date nên không bị sinh lại.
    q(update_row(&svc.db, "mt_meetings", m.id, &[], &[("deleted_at", Val::Str(now_str()))]).await)?;
    svc.hist(m.id, u.id, "delete", "xóa cuộc họp").await;
    gw.emit(&svc, "meeting.deleted", m.id, u.id).await;
    if m.series_id.is_some() {
        svc.resolve_issues(m.id, "đã xóa").await;
    }
    if m.status == "scheduled" && m.end_at >= now_str() {
        svc.notify(&m, &svc.watchers(&m).await, &format!("{} đã HỦY cuộc họp", svc.name_of(Some(u.id)).await), Some(&fmt_dt_vn(&m.start_at)), u.id).await;
    }
    svc.audit(u.id, "meeting.delete", "meeting", Some(m.id), &format!("Xóa cuộc họp: {}", m.title), None).await;
    ok(json!({"ok": true}))
}

// ---- Thông báo trong ứng dụng (tương đương `notify.send` của Node; đẩy SSE tức thời là việc của Node)
impl MeetingService {
    /// Gửi cho `ids` (bỏ trùng, bỏ người thực hiện). Lỗi chỉ ghi log, không làm hỏng thao tác đã commit.
    pub(crate) async fn notify(&self, m: &MeetingRow, ids: &[i64], title: &str, body: Option<&str>, actor: i64) {
        let title: String = format!("{title}: {}", m.title).chars().take(300).collect();
        let body: Option<String> = body.filter(|b| !b.is_empty()).map(|b| b.chars().take(1000).collect());
        for uid in ids.iter().copied().filter(|x| *x > 0 && *x != actor).collect::<BTreeSet<i64>>() {
            let r = sqlx::query(
                "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) \
                 VALUES (?, 'meeting', ?, ?, ?, 'meeting', ?, ?, 0, ?, 0)",
            )
            .bind(uid)
            .bind(&title)
            .bind(&body)
            .bind(format!("/meetings/{}", m.id))
            .bind(m.id)
            .bind(actor)
            .bind(now_str())
            .execute(&self.db)
            .await;
            if let Err(x) = r {
                tracing::warn!("thông báo cuộc họp {}: {x}", m.id);
            }
        }
    }

    /// Gắn tệp đã tải lên (của chính người này, chưa gắn đâu) theo `file_ids` — như `files.attach` của Node.
    pub(crate) async fn attach(&self, uid: i64, body: &Value, entity: &str, id: i64) {
        for fid in ids_of(body, "file_ids") {
            let r = sqlx::query("UPDATE files SET entity = ?, entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL")
                .bind(entity)
                .bind(id)
                .bind(fid)
                .bind(uid)
                .execute(&self.db)
                .await;
            if let Err(x) = r {
                tracing::warn!("đính kèm tệp {fid}: {x}");
            }
        }
    }

    /// Người tạo, chủ trì, thư ký và mọi thành viên.
    pub(crate) async fn watchers(&self, m: &MeetingRow) -> Vec<i64> {
        let mut ids: Vec<i64> = [m.created_by, m.chair_id, m.secretary_id].into_iter().flatten().collect();
        match self.member_ids(m.id).await {
            Ok(v) => ids.extend(v),
            Err(x) => tracing::warn!("thành viên cuộc họp {}: {x}", m.id),
        }
        ids
    }

    /// Đóng cảnh báo của lần họp thuộc chuỗi lặp lại (tương đương `series.resolveIssues`).
    pub(crate) async fn resolve_issues(&self, mid: i64, note: &str) {
        let r = sqlx::query("UPDATE mt_series_issues SET resolved_at = ?, resolved_note = ? WHERE meeting_id = ? AND resolved_at IS NULL")
            .bind(now_str())
            .bind(note)
            .bind(mid)
            .execute(&self.db)
            .await;
        if let Err(x) = r {
            tracing::warn!("đóng cảnh báo chuỗi họp {mid}: {x}");
        }
    }
}

// ---- Phản hồi, điểm danh, biên bản
async fn respond(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !q(svc.is_member(m.id, u.id).await)? {
        return Err(into_resp(forbidden("Bạn không có trong thành phần cuộc họp")));
    }
    if m.status != "scheduled" {
        return Err(into_resp(bad("Cuộc họp đã hủy")));
    }
    let resp = match b.get("response").and_then(Value::as_str) {
        Some(r @ ("accept" | "decline" | "tentative")) => r,
        _ => return Err(into_resp(bad("Phản hồi không hợp lệ"))),
    };
    let note = match get_str(&b, "note", 1000, "note", false).map_err(|x| into_resp(bad(x)))? {
        Some(Val::Str(s)) if !s.is_empty() => Some(s),
        _ => None,
    };
    if resp == "decline" && note.is_none() {
        return Err(into_resp(bad("Vui lòng nêu lý do không tham dự")));
    }
    q(sqlx::query("UPDATE mt_members SET response = ?, response_note = ?, responded_at = ? WHERE meeting_id = ? AND user_id = ?")
        .bind(resp)
        .bind(&note)
        .bind(now_str())
        .bind(m.id)
        .bind(u.id)
        .execute(&svc.db)
        .await)?;
    // "Xin dự trực tuyến": lưu riêng để không đổi bảng dùng chung với Node.
    let remote = resp != "decline" && b.get("remote").map_or(false, truthy);
    q(sqlx::query(if remote { "INSERT OR IGNORE INTO mt_remote (meeting_id, user_id) VALUES (?, ?)" } else { "DELETE FROM mt_remote WHERE meeting_id = ? AND user_id = ?" })
        .bind(m.id)
        .bind(u.id)
        .execute(&svc.db)
        .await)?;
    let note_copy = note.as_ref().map(|n| n.to_string());
    let text = if resp == "accept" { "xác nhận tham dự".to_string() } else if resp == "tentative" { "phản hồi có thể tham dự".to_string() } else { format!("báo không tham dự: {}", note.unwrap_or_default()) };
    svc.hist(m.id, u.id, "respond", &text).await;
    svc.audit(u.id, "meeting.respond", "meeting", Some(m.id), &format!("{}: {}", match resp { "accept" => "Tham dự", "tentative" => "Có thể tham dự", _ => "Không tham dự" }, m.title), Some(b.clone())).await;
    if resp == "decline" {
        let to: Vec<i64> = [m.chair_id, m.secretary_id, m.created_by].into_iter().flatten().collect();
        svc.notify(&m, &to, &format!("{} báo không tham dự", svc.name_of(Some(u.id)).await), note_copy.as_deref(), u.id).await;
    }
    ok(json!({"ok": true}))
}

async fn attendance(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ chủ trì, thư ký hoặc người tạo được điểm danh")));
    }
    if m.status != "scheduled" {
        return Err(into_resp(bad("Cuộc họp đã hủy")));
    }
    if m.start_at > fmt_dt(local_now() + Duration::minutes(30)) {
        return Err(into_resp(bad("Chỉ điểm danh khi cuộc họp sắp bắt đầu (trước 30 phút) hoặc đã diễn ra")));
    }
    let items = b.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    if items.is_empty() {
        return Err(into_resp(bad("Không có dữ liệu điểm danh")));
    }
    let members: BTreeSet<i64> = q(svc.member_ids(m.id).await)?.into_iter().collect();
    let (mut present, mut late_n, mut absent) = (0i64, 0i64, 0i64);
    let t = now_str();
    let mut tx = q(svc.db.begin().await)?;
    for it in &items {
        let uid = it.get("user_id").and_then(to_i64).ok_or_else(|| into_resp(bad("user_id là bắt buộc")))?;
        if !members.contains(&uid) {
            let n = svc.name_of(Some(uid)).await;
            return Err(into_resp(bad(format!("{} không có trong thành phần cuộc họp", if n.is_empty() { "Người dùng".into() } else { n }))));
        }
        let status = it.get("status").and_then(Value::as_str).filter(|s| !s.is_empty());
        let Some(status) = status else {
            q(sqlx::query("UPDATE mt_members SET attendance = NULL, late_minutes = NULL, excused = 0, attendance_note = NULL, checked_by = NULL, checked_at = NULL WHERE meeting_id = ? AND user_id = ?")
                .bind(m.id)
                .bind(uid)
                .execute(&mut *tx)
                .await)?;
            continue;
        };
        if !["present", "late", "absent", "absent_excused", "absent_unexcused"].contains(&status) {
            return Err(into_resp(bad("Trạng thái điểm danh không hợp lệ")));
        }
        let mut excused = it.get("excused").map_or(false, truthy);
        let st = match status {
            "absent_excused" => { excused = true; "absent" }
            "absent_unexcused" => { excused = false; "absent" }
            s => s,
        };
        if st == "present" { excused = false; }
        let late_val = it.get("late_minutes").and_then(to_i64).unwrap_or(0);
        if !(0..=1440).contains(&late_val) {
            return Err(into_resp(bad("Số phút đến muộn phải từ 0 đến 1440")));
        }
        let late = if st == "late" { Some(late_val) } else { None };
        if st == "late" && late_val == 0 {
            return Err(into_resp(bad(format!("Nhập số phút đến muộn của {}", svc.name_of(Some(uid)).await))));
        }
        let note = it.get("note").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(|s| s.chars().take(500).collect::<String>());
        q(sqlx::query("UPDATE mt_members SET attendance = ?, late_minutes = ?, excused = ?, attendance_note = ?, checked_by = ?, checked_at = ? WHERE meeting_id = ? AND user_id = ?")
            .bind(st)
            .bind(late)
            .bind(excused as i64)
            .bind(note)
            .bind(u.id)
            .bind(&t)
            .bind(m.id)
            .bind(uid)
            .execute(&mut *tx)
            .await)?;
        match st { "present" => present += 1, "late" => late_n += 1, _ => absent += 1 }
    }
    q(sqlx::query("INSERT INTO mt_history (meeting_id, user_id, action, text, created_at) VALUES (?, ?, 'attendance', ?, ?)")
        .bind(m.id)
        .bind(u.id)
        .bind(format!("điểm danh: {present} có mặt, {late_n} đến muộn, {absent} vắng"))
        .bind(&t)
        .execute(&mut *tx)
        .await)?;
    q(tx.commit().await)?;
    svc.audit(u.id, "meeting.attendance", "meeting", Some(m.id), &format!("Điểm danh cuộc họp: {}", m.title), Some(json!({"present": present, "late": late_n, "absent": absent}))).await;
    ok(json!({"ok": true, "summary": {"present": present, "late": late_n, "absent": absent}}))
}

async fn minutes(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ thư ký, chủ trì hoặc người tạo được ghi biên bản")));
    }
    let mut d: Vec<(&'static str, Val)> = vec![];
    if let Some(v) = get_str(&b, "minutes", 100000, "minutes", false).map_err(|x| into_resp(bad(x)))? { d.push(("minutes", v)); }
    if let Some(v) = get_str(&b, "conclusion_notice", 50000, "conclusion_notice", false).map_err(|x| into_resp(bad(x)))? { d.push(("conclusion_notice", v)); }
    let t = now_str();
    let extra = [("minutes_by", Val::Int(u.id)), ("minutes_at", Val::Str(t.clone())), ("updated_at", Val::Str(t))];
    q(update_row(&svc.db, "mt_meetings", m.id, &d, &extra).await)?;
    if matches!(val_of(&d, "conclusion_notice"), Some(Val::Str(n)) if Some(n.as_str()) != m.conclusion_notice.as_deref()) {
        ext::conclusion_changed(&svc, m.id, u.id).await;
    }
    let only_notice = val_of(&d, "conclusion_notice").is_some() && val_of(&d, "minutes").is_none();
    svc.hist(m.id, u.id, "minutes", if only_notice { "cập nhật nội dung thông báo kết luận" } else { "cập nhật biên bản cuộc họp" }).await;
    svc.attach(u.id, &b, "meeting_minutes", m.id).await;
    svc.audit(u.id, "meeting.minutes", "meeting", Some(m.id), &format!("Biên bản cuộc họp: {}", m.title), None).await;
    if b.get("notify").map_or(false, truthy) {
        svc.notify(&m, &svc.watchers(&m).await, &format!("{} đã cập nhật biên bản/kết luận", svc.name_of(Some(u.id)).await), None, u.id).await;
    }
    ok(json!({"ok": true}))
}

// ---- Kết luận
fn validate_conclusion(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut out = vec![];
    match get_str(b, "content", 5000, "Nội dung kết luận", true)? {
        Some(v) => out.push(("content", v)),
        None if !partial => return Err("Nội dung kết luận là bắt buộc".into()),
        None => {}
    }
    if let Some(v) = get_int(b, "assignee_id", "assignee_id")? { out.push(("assignee_id", v)); }
    match b.get("due_date") {
        None => {}
        Some(Value::Null) => out.push(("due_date", Val::Null)),
        Some(Value::String(s)) if s.is_empty() => out.push(("due_date", Val::Null)),
        Some(Value::String(s)) => {
            let d: String = s.chars().take(10).collect();
            if parse_ymd(&d).is_none() || d.len() != 10 {
                return Err("Hạn không phải ngày hợp lệ".into());
            }
            out.push(("due_date", Val::Str(d)));
        }
        Some(_) => return Err("Hạn không phải ngày hợp lệ".into()),
    }
    if let Some(v) = get_int(b, "sort_order", "sort_order")? { out.push(("sort_order", v)); }
    Ok(out)
}

async fn conclusion_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load(&svc, &u, id).await?;
    if !svc.can_manage(&u, &m) {
        return Err(into_resp(forbidden("Chỉ chủ trì, thư ký hoặc người tạo được ghi kết luận")));
    }
    let d = validate_conclusion(&b, false).map_err(|x| into_resp(bad(x)))?;
    let want_assign = b.get("assign").map_or(false, truthy);
    if want_assign && int_of(&d, "assignee_id").is_none() {
        return Err(into_resp(bad("Cần chọn người chủ trì thực hiện")));
    }
    let max: i64 = q(sqlx::query_scalar("SELECT COALESCE(MAX(sort_order), 0) FROM mt_conclusions WHERE meeting_id = ?").bind(m.id).fetch_one(&svc.db).await)?;
    let t = now_str();
    let content = str_of(&d, "content").unwrap_or_default();
    let r = q(sqlx::query("INSERT INTO mt_conclusions (meeting_id, content, assignee_id, due_date, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(m.id)
        .bind(&content)
        .bind(int_of(&d, "assignee_id"))
        .bind(str_of(&d, "due_date"))
        .bind(int_of(&d, "sort_order").unwrap_or(max + 1))
        .bind(u.id)
        .bind(&t)
        .bind(&t)
        .execute(&svc.db)
        .await)?;
    svc.hist(m.id, u.id, "conclusion", &format!("thêm kết luận: {}", content.chars().take(200).collect::<String>())).await;
    ext::conclusion_changed(&svc, m.id, u.id).await;
    let cid = r.last_insert_rowid();
    let mut task_id = Value::Null;
    if want_assign {
        let c = q(load_conclusion_raw(&svc, cid).await)?;
        match assign_task(&svc, &u, &m, &c, &b).await {
            Ok(t) => task_id = json!(t),
            Err(e) => {
                let _ = sqlx::query("DELETE FROM mt_conclusions WHERE id = ?").bind(cid).execute(&svc.db).await;
                return Err(e);
            }
        }
    }
    svc.audit(u.id, "meeting.conclusion", "meeting", Some(m.id), &format!("Thêm kết luận: {}", content.chars().take(200).collect::<String>()), Some(json!({"taskId": task_id}))).await;
    ok(json!({"id": cid, "task_id": task_id}))
}

async fn load_conclusion(svc: &MeetingService, u: &User, cid: i64) -> Result<(ConclusionRow, MeetingRow), Response> {
    let c: ConclusionRow = q(sqlx::query_as(
        "SELECT c.id, c.meeting_id, c.content, c.assignee_id, c.due_date, c.task_id, c.sort_order, c.created_by, c.created_at, c.updated_at, \
         NULL AS assignee_name, NULL AS task_status, NULL AS task_progress, NULL AS task_due, NULL AS task_completed_at FROM mt_conclusions c WHERE c.id = ? AND c.deleted_at IS NULL",
    )
    .bind(cid)
    .fetch_optional(&svc.db)
    .await)?
    .ok_or_else(|| into_resp(not_found("Không tìm thấy kết luận")))?;
    let m = q(svc.get(c.meeting_id).await)?.ok_or_else(|| into_resp(forbidden("bạn không có quyền dùng chức năng này")))?;
    if !q(svc.can_view(u, &m).await)? {
        return Err(into_resp(forbidden("bạn không có quyền dùng chức năng này")));
    }
    if !svc.can_manage(u, &m) {
        return Err(into_resp(forbidden("Chỉ chủ trì, thư ký hoặc người tạo được cập nhật kết luận")));
    }
    Ok((c, m))
}
async fn conclusion_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, m) = load_conclusion(&svc, &u, cid).await?;
    let d = validate_conclusion(&b, true).map_err(|x| into_resp(bad(x)))?;
    q(update_row(&svc.db, "mt_conclusions", c.id, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    if str_of(&d, "content").map_or(false, |n| n != c.content) {
        ext::conclusion_changed(&svc, m.id, u.id).await;
    }
    let text = str_of(&d, "content").unwrap_or(c.content);
    svc.hist(m.id, u.id, "conclusion", &format!("sửa kết luận: {}", text.chars().take(200).collect::<String>())).await;
    ok(json!({"ok": true}))
}
async fn conclusion_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let (c, m) = load_conclusion(&svc, &u, cid).await?;
    if c.task_id.is_some() {
        return Err(into_resp(bad("Kết luận đã giao việc — hãy hủy công việc liên kết trước")));
    }
    q(update_row(&svc.db, "mt_conclusions", c.id, &[], &[("deleted_at", Val::Str(now_str()))]).await)?;
    ext::conclusion_changed(&svc, m.id, u.id).await;
    svc.hist(m.id, u.id, "conclusion", &format!("xóa kết luận: {}", c.content.chars().take(200).collect::<String>())).await;
    ok(json!({"ok": true}))
}
async fn load_conclusion_raw(svc: &MeetingService, cid: i64) -> Result<ConclusionRow, sqlx::Error> {
    sqlx::query_as(
        "SELECT c.id, c.meeting_id, c.content, c.assignee_id, c.due_date, c.task_id, c.sort_order, c.created_by, c.created_at, c.updated_at, \
         NULL AS assignee_name, NULL AS task_status, NULL AS task_progress, NULL AS task_due, NULL AS task_completed_at FROM mt_conclusions c WHERE c.id = ?",
    )
    .bind(cid)
    .fetch_one(&svc.db)
    .await
}

/// Giao việc từ kết luận: tạo công việc qua `TaskService::create` (nguồn `meeting`) rồi gắn `task_id` vào kết luận.
async fn assign_task(svc: &MeetingService, u: &User, m: &MeetingRow, c: &ConclusionRow, b: &Value) -> Result<i64, Response> {
    if c.task_id.is_some() {
        return Err(into_resp(bad("Kết luận này đã được giao việc")));
    }
    let assignee = b.get("assignee_id").and_then(|v| v.as_i64()).filter(|x| *x > 0).or(c.assignee_id).ok_or_else(|| into_resp(bad("Cần chọn người chủ trì thực hiện")))?;
    let due = match b.get("due_date").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
        Some(s) => {
            let d: String = s.chars().take(10).collect();
            if d.len() != 10 || parse_ymd(&d).is_none() {
                return Err(into_resp(bad("Hạn không phải ngày hợp lệ")));
            }
            Some(d)
        }
        None => c.due_date.clone(),
    };
    let chair = if m.chair_id.is_some() { format!(" do {} chủ trì", svc.name_of(m.chair_id).await) } else { String::new() };
    let title: String = c.content.split('\n').next().unwrap_or("").chars().take(480).collect();
    let tasks = crate::tasks::TaskService::new(svc.db.clone());
    let nt = crate::tasks::NewTask {
        title,
        assignee_id: assignee,
        description: Some(format!("Kết luận tại cuộc họp “{}” ngày {}{}:\n{}\nXem cuộc họp: /#/meetings/{}", m.title, fmt_d_vn(&m.start_at), chair, c.content, m.id)),
        expected_output: b.get("expected_output").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        due_date: due.clone(),
        source_type: Some("meeting".into()),
        source_id: Some(m.id),
        collaborators: b.get("collaborators").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default(),
        ..Default::default()
    };
    let tid = tasks.create(u, nt).await.map_err(|(code, msg)| match code {
        403 => into_resp(forbidden(&msg)),
        404 => into_resp(not_found(&msg)),
        _ => into_resp(bad(msg)),
    })?;
    q(sqlx::query("UPDATE mt_conclusions SET task_id = ?, assignee_id = ?, due_date = ?, updated_at = ? WHERE id = ?").bind(tid).bind(assignee).bind(&due).bind(now_str()).bind(c.id).execute(&svc.db).await)?;
    svc.hist(m.id, u.id, "assign", &format!("giao việc #{tid} cho {}: {}", svc.name_of(Some(assignee)).await, c.content.chars().take(200).collect::<String>())).await;
    Ok(tid)
}

async fn conclusion_assign(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(cid): Path<i64>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, m) = load_conclusion(&svc, &u, cid).await?;
    let tid = assign_task(&svc, &u, &m, &c, &b).await?;
    ok(json!({"ok": true, "task_id": tid}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User {
            id,
            username: format!("u{id}"),
            perms: perms.iter().map(|s| s.to_string()).collect(),
            is_admin: admin,
            department_id: None,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }
    fn p4(created: i64, chair: Option<i64>, sec: Option<i64>, week: bool) -> Perm4 {
        Perm4 { created_by: Some(created), chair_id: chair, secretary_id: sec, in_week_schedule: week }
    }

    #[test]
    fn manage_is_organizer_or_admin_only() {
        let m = p4(1, Some(2), Some(3), false);
        assert!(can_manage_pure(&user(1, &[], false), &m));
        assert!(can_manage_pure(&user(2, &[], false), &m));
        assert!(can_manage_pure(&user(3, &[], false), &m));
        assert!(!can_manage_pure(&user(9, &[], false), &m));
        assert!(!can_manage_pure(&user(9, &[PERM_VIEW_ALL], false), &m)); // xem-tất-cả KHÔNG cho quyền quản lý
        assert!(can_manage_pure(&user(9, &["*"], true), &m));
    }

    #[test]
    fn view_rules() {
        let private = p4(1, Some(2), None, false);
        assert!(!can_view_pure(&user(9, &[], false), &private, false)); // người ngoài
        assert!(can_view_pure(&user(9, &[], false), &private, true)); // thành viên
        assert!(can_view_pure(&user(2, &[], false), &private, false)); // chủ trì
        assert!(can_view_pure(&user(9, &[PERM_VIEW_ALL], false), &private, false));
        assert!(can_view_pure(&user(9, &[], false), &p4(1, None, None, true), false)); // lịch cơ quan
        // admin KHÔNG mặc nhiên xem họp riêng của người khác nếu không có view_all/không liên quan:
        // khớp Node (`canView` chỉ xét rbac.can(viewAll), mà admin giữ wildcard nên có view_all).
        assert!(can_view_pure(&user(9, &["*"], true), &private, false));
    }

    #[test]
    fn times_validation() {
        assert!(check_times("2026-12-09 08:00:00", "2026-12-09 09:00:00").is_ok());
        assert!(check_times("2026-12-09 08:00:00", "2026-12-09 08:00:00").is_err());
        assert!(check_times("2026-12-09", "2026-12-09 09:00:00").is_err());
        assert!(check_times("2026-12-01 08:00:00", "2027-01-05 08:00:00").is_err()); // > 31 ngày
        assert!(check_times("2026-12-01 08:00:00", "2026-12-31 08:00:00").is_ok());
    }

    #[test]
    fn datetime_normalisation() {
        assert_eq!(norm_datetime("2026-12-09T08:30").unwrap(), "2026-12-09 08:30:00");
        assert_eq!(norm_datetime("2026-12-09 08:30:15").unwrap(), "2026-12-09 08:30:15");
        assert_eq!(norm_datetime("2026-12-09").unwrap(), "2026-12-09");
        assert!(norm_datetime("2026-13-09 08:30").is_err());
        assert!(norm_datetime("hôm qua").is_err());
        assert!(norm_datetime("2026-12-09 8:30").is_err());
    }

    #[test]
    fn week_math() {
        assert_eq!(monday_of("2026-12-09"), "2026-12-07"); // thứ Tư → thứ Hai
        assert_eq!(monday_of("2026-12-13"), "2026-12-07"); // Chủ nhật vẫn thuộc tuần đó
        assert_eq!(monday_of("2026-12-07"), "2026-12-07");
        assert_eq!(add_days("2026-12-30", 3), "2027-01-02");
        assert_eq!(fmt_dt_vn("2026-12-09 08:30:00"), "08:30 09/12/2026");
    }

    #[test]
    fn participants_label_rules() {
        let names: Vec<String> = (1..=10).map(|i| format!("N{i}")).collect();
        assert_eq!(participants_label(Some("Cả Ban"), false, None, &names), "Cả Ban");
        assert_eq!(participants_label(None, true, None, &names), "Toàn thể viên chức, người lao động");
        let l = participants_label(None, false, Some("A\n B "), &names);
        assert!(l.starts_with("N1, N2, N3, N4, N5, N6, N7, N8 và 2 người khác"));
        assert!(l.ends_with("Khách mời: A; B"));
    }

    #[test]
    fn meeting_validation() {
        let ok = json!({"title": " Họp ", "kind": "topic", "start_at": "2026-12-09T08:00", "end_at": "2026-12-09T09:00", "all_staff": "on"});
        let d = validate_meeting(&ok, false).unwrap();
        assert_eq!(str_of(&d, "title").as_deref(), Some("Họp"));
        assert_eq!(str_of(&d, "start_at").as_deref(), Some("2026-12-09 08:00:00"));
        assert_eq!(int_of(&d, "all_staff"), Some(1));
        assert!(validate_meeting(&json!({"kind": "topic"}), false).is_err()); // thiếu tiêu đề
        assert!(validate_meeting(&json!({"title": "x", "kind": "la", "start_at": "2026-12-09 08:00", "end_at": "2026-12-09 09:00"}), false).is_err());
        // sửa một phần: chỉ trường có gửi; room_id null được giữ là Null
        let p = validate_meeting(&json!({"room_id": null}), true).unwrap();
        assert_eq!(p, vec![("room_id", Val::Null)]);
    }

    #[test]
    fn csv_cells_are_escaped_and_formula_safe() {
        assert_eq!(csv_cell("a,b"), "\"a,b\"");
        assert_eq!(csv_cell("=1+1"), "'=1+1");
        assert_eq!(csv_cell("nói \"hay\""), "\"nói \"\"hay\"\"\"");
    }

    // ── Kiểm thử với SQLite thật (bộ nhớ) dùng đúng DDL bảng Node ──────────────────────────────
    async fn mem_db() -> SqlitePool {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for ddl in [
            "CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT, department_id INTEGER, status TEXT DEFAULT 'active', deleted_at TEXT, sort_order INTEGER)",
            "CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT, sort_order INTEGER)",
            "CREATE TABLE mt_rooms (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, capacity INTEGER, location TEXT, equipment TEXT, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT)",
            "CREATE TABLE mt_meetings (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'topic', start_at TEXT NOT NULL, end_at TEXT NOT NULL, room_id INTEGER, location TEXT, chair_id INTEGER, chair_text TEXT, secretary_id INTEGER, department_id INTEGER, guests TEXT, agenda TEXT, participants_text TEXT, in_week_schedule INTEGER NOT NULL DEFAULT 0, all_staff INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'scheduled', cancel_reason TEXT, cancelled_by INTEGER, cancelled_at TEXT, minutes TEXT, minutes_by INTEGER, minutes_at TEXT, conclusion_notice TEXT, reminded_at TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT, series_id INTEGER, series_date TEXT, series_detached INTEGER NOT NULL DEFAULT 0, concl_status TEXT NOT NULL DEFAULT 'draft', concl_visibility TEXT NOT NULL DEFAULT 'viewers', concl_drafter_id INTEGER, concl_submitted_at TEXT, concl_approved_by INTEGER, concl_approved_at TEXT, concl_return_note TEXT, concl_recipients TEXT, concl_sent_at TEXT, concl_sent_by INTEGER, notice_no TEXT, notice_date TEXT, signer_mode TEXT, signer_name TEXT, invite_no TEXT, minutes_no TEXT)",
            "CREATE TABLE mt_members (meeting_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role TEXT NOT NULL DEFAULT 'member', response TEXT NOT NULL DEFAULT 'pending', response_note TEXT, responded_at TEXT, attendance TEXT, late_minutes INTEGER, excused INTEGER NOT NULL DEFAULT 0, attendance_note TEXT, checked_by INTEGER, checked_at TEXT, PRIMARY KEY (meeting_id, user_id))",
            "INSERT INTO users (id, full_name, department_id) VALUES (1,'A',1),(2,'B',1),(3,'C',1)",
            "INSERT INTO mt_rooms (id, name, active) VALUES (1,'P1',1)",
            "INSERT INTO mt_meetings (id,title,start_at,end_at,room_id,chair_id,created_by,in_week_schedule) VALUES (10,'Riêng','2026-12-09 08:00:00','2026-12-09 09:00:00',1,1,1,0),(11,'Cơ quan','2026-12-09 14:00:00','2026-12-09 15:00:00',NULL,1,1,1)",
            "INSERT INTO mt_members (meeting_id,user_id,role) VALUES (10,2,'member')",
        ] {
            sqlx::query(ddl).execute(&db).await.unwrap();
        }
        db
    }

    #[tokio::test]
    async fn room_conflict_detects_overlap_only() {
        let svc = MeetingService::new(mem_db().await);
        assert!(svc.room_conflict(1, "2026-12-09 08:30:00", "2026-12-09 09:30:00", 0).await.unwrap().is_some());
        assert!(svc.room_conflict(1, "2026-12-09 09:00:00", "2026-12-09 10:00:00", 0).await.unwrap().is_none()); // liền kề
        assert!(svc.room_conflict(1, "2026-12-09 08:30:00", "2026-12-09 09:30:00", 10).await.unwrap().is_none()); // loại chính nó
    }

    #[tokio::test]
    async fn list_respects_visibility() {
        let svc = MeetingService::new(mem_db().await);
        let f = ListFilter::default();
        let titles = |rows: Vec<ListRow>| rows.into_iter().map(|r| r.m.title).collect::<Vec<_>>();
        // B là thành viên họp 10 + thấy lịch cơ quan 11
        assert_eq!(titles(svc.list(&user(2, &[], false), &f, "m.start_at", 50).await.unwrap()), ["Riêng", "Cơ quan"]);
        // C chỉ thấy lịch cơ quan — KHÔNG thấy họp riêng
        assert_eq!(titles(svc.list(&user(3, &[], false), &f, "m.start_at", 50).await.unwrap()), ["Cơ quan"]);
        // view_all thấy hết
        assert_eq!(svc.list(&user(3, &[PERM_VIEW_ALL], false), &f, "m.start_at", 50).await.unwrap().len(), 2);
        // đếm "mine" của C = 0
        let mine = ListFilter { scope: "mine".into(), ..Default::default() };
        assert_eq!(svc.count(&user(3, &[], false), &mine).await.unwrap(), 0);
    }

    // ── WAVE 8.7: che dữ liệu cuộc họp kín / kết luận theo quyền xem ───────────────────────────
    #[test]
    fn conflict_rows_hide_private_meeting() {
        let mc = MemberConflict { user_id: 2, user_name: Some("B".into()), meeting_id: 10, title: "Riêng".into(), start_at: "2026-12-09 08:00:00".into(), end_at: "2026-12-09 09:00:00".into() };
        let open = member_conflict_json(&mc, true);
        assert_eq!(open["title"], "Riêng");
        assert_eq!(open["meeting_id"], 10);
        let hidden = member_conflict_json(&mc, false);
        assert_eq!(hidden["title"], "Lịch khác");
        assert!(hidden["meeting_id"].is_null());
        assert_eq!(hidden["user_id"], 2); // vẫn biết AI bận, từ…đến…
        assert_eq!(hidden["start_at"], "2026-12-09 08:00:00");
        assert!(!hidden.to_string().contains("Riêng"));

        let rc = RoomConflict { id: 10, booking_id: None, title: "Riêng".into(), start_at: "2026-12-09 08:00:00".into(), end_at: "2026-12-09 09:00:00".into(), chair_name: Some("A".into()) };
        let open = room_conflict_json(&rc, true);
        assert_eq!(open["id"], 10);
        assert_eq!(open["chair_name"], "A");
        let hidden = room_conflict_json(&rc, false);
        assert_eq!(hidden["title"], "Đã có lịch");
        assert!(hidden["id"].is_null() && hidden["chair_name"].is_null() && hidden["booking_id"].is_null());
        assert_eq!(hidden["end_at"], "2026-12-09 09:00:00"); // giữ "phòng bận từ…đến…"
    }

    #[test]
    fn conclusion_history_is_masked_on_output() {
        let mut h: Value = serde_json::from_str(
            r#"[{"id":5,"action":"assign","text":"giao việc #7 cho B: nội dung mật"},
                {"id":4,"action":"conclusion","text":"thêm kết luận: nội dung mật"},
                {"id":3,"action":"conclusion","text":"trả lại kết luận để chỉnh sửa: nội dung mật"},
                {"id":2,"action":"minutes","text":"cập nhật biên bản cuộc họp"},
                {"id":1,"action":"create","text":"tạo lịch: 08:00 09/12/2026 – 09:00"}]"#,
        )
        .unwrap();
        mask_concl_history(&mut h);
        assert!(!h.to_string().contains("nội dung mật"));
        assert_eq!(h[0]["text"], "giao việc từ kết luận cuộc họp");
        assert_eq!(h[1]["text"], "cập nhật kết luận cuộc họp");
        assert_eq!(h[2]["text"], "cập nhật kết luận cuộc họp");
        assert_eq!(h[3]["text"], "cập nhật biên bản cuộc họp"); // loại khác giữ nguyên
        assert_eq!(h[4]["id"], 1);
        assert_eq!(h.as_array().unwrap().len(), 5); // không bỏ dòng
        let mut none = Value::Null;
        mask_concl_history(&mut none); // không có lịch sử thì không lỗi
    }

    #[tokio::test]
    async fn conclusion_access_rules() {
        let svc = MeetingService::new(mem_db().await);
        // Họp 11: lịch cơ quan, người tạo + chủ trì = 1.
        let mut m = svc.get(11).await.unwrap().unwrap();
        let (a, b, c) = (user(1, &[], false), user(2, &[], false), user(3, &[], false));
        // Mặc định "viewers": ai xem được cuộc họp thì xem được kết luận; bản CHƯA phê duyệt thì chỉ người tổ chức thấy thông báo.
        assert_eq!(concl_access(&a, &m, false, true), (true, true));
        assert_eq!(concl_access(&c, &m, false, true), (true, false));
        m.concl_status = "approved".into();
        assert_eq!(concl_access(&c, &m, false, true), (true, true));
        // "members": chỉ thành phần dự họp (hoặc view_all).
        m.concl_visibility = "members".into();
        assert_eq!(concl_access(&c, &m, false, true), (false, false));
        assert_eq!(concl_access(&c, &m, true, true), (true, true));
        assert_eq!(concl_access(&user(3, &[PERM_VIEW_ALL], false), &m, false, true), (true, true));
        // "restricted": chỉ người tổ chức, người tổng hợp, người liên quan — view_all KHÔNG đủ.
        m.concl_visibility = "restricted".into();
        assert_eq!(concl_access(&b, &m, true, true), (false, false));
        assert_eq!(concl_access(&user(3, &[PERM_VIEW_ALL], false), &m, false, true), (false, false));
        assert_eq!(concl_access(&a, &m, false, true), (true, true));
        m.concl_recipients = Some("[3, \"x\"]".into());
        assert_eq!(concl_access(&c, &m, false, true), (true, true)); // người liên quan
        m.concl_recipients = None;
        m.concl_drafter_id = Some(2);
        m.concl_status = "draft".into();
        assert_eq!(concl_access(&b, &m, false, true), (true, true)); // người tổng hợp xem được bản nháp
    }

    #[tokio::test]
    async fn member_conflicts_are_shaped_by_viewer() {
        let svc = MeetingService::new(mem_db().await);
        // B (id 2) là thành viên họp kín 10 (08:00–09:00).
        let hits = |svc: &MeetingService| {
            let svc = svc.clone();
            async move { svc.member_conflicts(&[2], "2026-12-09 08:30:00", "2026-12-09 09:30:00", 0).await.unwrap() }
        };
        // C (id 3) không được xem họp 10 → không tiêu đề, không mã cuộc họp.
        let out = svc.shape_member_conflicts(&user(3, &[], false), hits(&svc).await).await.unwrap();
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["title"], "Lịch khác");
        assert!(out[0]["meeting_id"].is_null());
        // B là thành viên → thấy đủ.
        let out = svc.shape_member_conflicts(&user(2, &[], false), hits(&svc).await).await.unwrap();
        assert_eq!(out[0]["title"], "Riêng");
        assert_eq!(out[0]["meeting_id"], 10);
    }

    #[tokio::test]
    async fn list_rows_hide_conclusion_notice_without_access() {
        let svc = MeetingService::new(mem_db().await);
        sqlx::query("UPDATE mt_meetings SET conclusion_notice = 'KL mật', concl_return_note = 'ý kiến mật', concl_status = 'approved', concl_visibility = 'restricted' WHERE id = 11")
            .execute(&svc.db)
            .await
            .unwrap();
        let f = ListFilter::default();
        let row_of = |rows: Vec<ListRow>| rows.into_iter().find(|r| r.m.id == 11).unwrap();
        // C thấy lịch cơ quan 11 trong danh sách nhưng không được xem kết luận.
        let c = user(3, &[], false);
        let v = svc.decorate(row_of(svc.list(&c, &f, "m.start_at", 50).await.unwrap()), &c).await.unwrap();
        assert_eq!(v["title"], "Cơ quan");
        assert!(v["conclusion_notice"].is_null() && v["concl_return_note"].is_null());
        assert!(!v.to_string().contains("mật"));
        // Chủ trì (id 1) thấy đủ.
        let a = user(1, &[], false);
        let v = svc.decorate(row_of(svc.list(&a, &f, "m.start_at", 50).await.unwrap()), &a).await.unwrap();
        assert_eq!(v["conclusion_notice"], "KL mật");
        assert_eq!(v["concl_return_note"], "ý kiến mật");
    }

    #[tokio::test]
    async fn sync_members_keeps_checked_in_and_auto_accepts_creator() {
        let svc = MeetingService::new(mem_db().await);
        sqlx::query("UPDATE mt_members SET attendance = 'present' WHERE meeting_id = 10 AND user_id = 2").execute(&svc.db).await.unwrap();
        let mut conn = svc.db.acquire().await.unwrap();
        let (added, removed) = svc.sync_members(&mut conn, 10, &[1, 3], Some(1), None, Some(1)).await.unwrap();
        let mut added = added;
        added.sort();
        assert_eq!(added, vec![1, 3]);
        assert!(removed.is_empty(), "người đã điểm danh phải được giữ lại");
        let r: String = sqlx::query_scalar("SELECT response FROM mt_members WHERE meeting_id = 10 AND user_id = 1").fetch_one(&mut *conn).await.unwrap();
        assert_eq!(r, "accept");
    }
}
