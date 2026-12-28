//! booking — module ĐẶT LỊCH TÀI NGUYÊN (xe công, thiết bị, phòng họp). Port phần lõi từ
//! `server/modules/booking/` (`service.js` + `routes.js` + quy định/nhiên liệu của `ext.js`).
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node: đọc/ghi `bk_resources`, `bk_bookings`, `bk_participants`,
//! `bk_history`, `bk_resource_rules`; phòng họp đọc từ `mt_rooms` (không có bảng phòng riêng) và trùng lịch
//! hai chiều với `mt_meetings`. KHÔNG tạo bảng mới.
//!
//! Đã port đủ `routes.js` + `ext.js`: tài nguyên, lịch tuần, kiểm trùng, đăng ký, duyệt/từ chối/hủy/trả,
//! quy định theo tài nguyên, đặt lặp lại + nhiều tài nguyên (nhóm), đổi tài nguyên, nhận xe, báo cáo
//! (JSON/CSV/XLSX, chi tiết), thông báo, nhật ký, nhắc giờ/nhắc trả. Chưa có: bàn giao nhân sự (`handover`,
//! thuộc admin) và email theo thông báo (hạ tầng Node).
//! `GET /rules`, `POST /bookings/batch` nằm ở [`routes_rest`], `main.rs` merge cùng [`routes_with`].

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::auth::AuthUser;
use crate::meetings::series::Calendar;
use crate::meetings::{
    add_days, bad, bind_val, conflict as conflict_err, fmt_d_vn, forbidden, get_bool, get_dt,
    get_int, get_str, guard_csrf, into_resp, monday_of, need_perm, not_found, now_str, ok, q, str_of, int_of, to_i64, today_str,
    update_row, val_of, Out, Val,
};
use async_trait::async_trait;
use axum::extract::{Extension, Path, Query};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::Router;
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::collections::BTreeSet;

mod extra;

pub const PERM_MANAGE: &str = "booking.manage";
pub const KINDS: &[(&str, &str)] = &[("vehicle", "Xe công"), ("equipment", "Thiết bị"), ("room", "Phòng họp")];
pub const STATUS: &[(&str, &str)] = &[
    ("pending", "Chờ duyệt"),
    ("approved", "Đã duyệt"),
    ("rejected", "Từ chối"),
    ("cancelled", "Đã hủy"),
    ("completed", "Đã hoàn thành"),
];
/// Trạng thái chiếm lịch tài nguyên.
pub const BUSY: &[&str] = &["pending", "approved", "completed"];
const CATEGORIES: &[&str] = &["Máy chiếu", "Máy ảnh", "Máy quay phim", "Thiết bị đo đạc", "Máy tính xách tay", "Thiết bị âm thanh", "Khác"];
const MAX_DAYS: i64 = 31;

fn kind_label(k: &str) -> &'static str {
    KINDS.iter().find(|(c, _)| *c == k).map(|(_, n)| *n).unwrap_or("")
}
fn status_label(s: &str) -> &'static str {
    STATUS.iter().find(|(c, _)| *c == s).map(|(_, n)| *n).unwrap_or("")
}

// ── Logic thuần ──────────────────────────────────────────────────────────────────────────────
fn mins(s: &str) -> Option<i64> {
    // phút kể từ mốc cố định (đủ để so sánh/độ dài); dùng lịch ngày theo ngày Julian
    let d = time::Date::from_calendar_date(
        s.get(0..4)?.parse().ok()?,
        time::Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?,
        s.get(8..10)?.parse().ok()?,
    )
    .ok()?;
    Some(d.to_julian_day() as i64 * 1440 + s.get(11..13)?.parse::<i64>().ok()? * 60 + s.get(14..16)?.parse::<i64>().ok()?)
}
pub fn hours_between(a: &str, b: &str) -> f64 {
    match (mins(a), mins(b)) {
        (Some(x), Some(y)) => ((y - x).max(0)) as f64 / 60.0,
        _ => 0.0,
    }
}
/// Dịch chuỗi giờ đi `m` phút (khoảng đệm giữa các lượt).
pub fn shift_min(s: &str, m: i64) -> String {
    use time::{Date, Duration, Month, PrimitiveDateTime, Time};
    let parse = || -> Option<PrimitiveDateTime> {
        let d = Date::from_calendar_date(s.get(0..4)?.parse().ok()?, Month::try_from(s.get(5..7)?.parse::<u8>().ok()?).ok()?, s.get(8..10)?.parse().ok()?).ok()?;
        let t = Time::from_hms(s.get(11..13)?.parse().ok()?, s.get(14..16)?.parse().ok()?, s.get(17..19).and_then(|x| x.parse().ok()).unwrap_or(0)).ok()?;
        Some(PrimitiveDateTime::new(d, t))
    };
    match parse() {
        Some(p) => {
            let n = p + Duration::minutes(m);
            format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", n.year(), n.month() as u8, n.day(), n.hour(), n.minute(), n.second())
        }
        None => s.to_string(),
    }
}
/// “08:00–11:30 ngày 07/12/2026” hoặc “08:00 07/12/2026 đến 17:00 09/12/2026”.
pub fn describe_range(start: &str, end: &str) -> String {
    if start.len() < 16 || end.len() < 16 {
        return String::new();
    }
    if start[..10] == end[..10] {
        format!("{}–{} ngày {}", &start[11..16], &end[11..16], fmt_d_vn(start))
    } else {
        format!("{} {} đến {} {}", &start[11..16], fmt_d_vn(start), &end[11..16], fmt_d_vn(end))
    }
}
/// Kiểm thời gian một lượt đặt (đủ 16 ký tự, kết thúc sau bắt đầu, ≤ 31 ngày).
pub fn check_times(start: &str, end: &str) -> Result<(), String> {
    if start.len() < 16 || end.len() < 16 {
        return Err("Cần nhập đầy đủ ngày giờ bắt đầu và kết thúc".into());
    }
    if end <= start {
        return Err("Thời gian kết thúc phải sau thời gian bắt đầu".into());
    }
    if hours_between(start, end) > (MAX_DAYS * 24) as f64 {
        return Err(format!("Một lượt đặt không kéo dài quá {MAX_DAYS} ngày"));
    }
    Ok(())
}
/// Số người đi so với số chỗ xe.
pub fn check_seats(kind: &str, seats: Option<i64>, passengers: Option<i64>, participants: usize) -> Result<(), String> {
    if kind != "vehicle" {
        return Ok(());
    }
    let Some(seats) = seats.filter(|s| *s > 0) else { return Ok(()) };
    let n = passengers.unwrap_or(participants as i64 + 1);
    if n > seats {
        return Err(format!("Số người đi ({n}) vượt quá số chỗ của xe ({seats} chỗ)"));
    }
    Ok(())
}
/// Km đầu/cuối khi trả xe.
pub fn check_km(kind: &str, start: Option<i64>, end: Option<i64>) -> Result<(), String> {
    if kind != "vehicle" {
        return Ok(());
    }
    let (Some(s), Some(e)) = (start, end) else { return Err("Cần nhập số km đầu và số km cuối của chuyến xe".into()) };
    if e < s {
        return Err("Số km cuối phải lớn hơn hoặc bằng số km đầu".into());
    }
    if e - s > 10000 {
        return Err("Quãng đường vượt quá 10.000 km, kiểm tra lại số km".into());
    }
    Ok(())
}

// ── Kiểu dữ liệu ─────────────────────────────────────────────────────────────────────────────
/// Tài nguyên chuẩn hóa (xe/thiết bị từ `bk_resources`; phòng từ `mt_rooms`).
#[derive(Serialize, Clone, Debug, Default)]
pub struct Resource {
    pub id: i64,
    pub kind: String,
    pub name: String,
    pub code: Option<String>,
    pub plate_no: Option<String>,
    pub seats: Option<i64>,
    pub driver_id: Option<i64>,
    pub driver_name: Option<String>,
    pub odometer: Option<i64>,
    pub category: Option<String>,
    pub location: Option<String>,
    pub description: Option<String>,
    pub asset_code: Option<String>,
    pub manager_id: Option<i64>,
    pub require_approval: i64,
    pub active: i64,
    pub sort_order: Option<i64>,
    pub created_by: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub deleted_at: Option<String>,
    /// Người quản lý nhóm chứa tài nguyên (gói 6).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group_manager_id: Option<i64>,
}
impl Resource {
    pub fn label(&self) -> String {
        match (self.kind.as_str(), &self.plate_no) {
            ("vehicle", Some(p)) if !p.is_empty() => format!("{} ({p})", self.name),
            _ => self.name.clone(),
        }
    }
}
#[derive(sqlx::FromRow)]
struct ResRow {
    id: i64,
    kind: String,
    name: String,
    code: Option<String>,
    plate_no: Option<String>,
    seats: Option<i64>,
    driver_id: Option<i64>,
    driver_name: Option<String>,
    odometer: Option<i64>,
    category: Option<String>,
    location: Option<String>,
    description: Option<String>,
    asset_code: Option<String>,
    manager_id: Option<i64>,
    require_approval: i64,
    active: i64,
    sort_order: Option<i64>,
    created_by: Option<i64>,
    created_at: Option<String>,
    updated_at: Option<String>,
    deleted_at: Option<String>,
}
impl From<ResRow> for Resource {
    fn from(r: ResRow) -> Self {
        Resource {
            id: r.id, kind: r.kind, name: r.name, code: r.code, plate_no: r.plate_no, seats: r.seats, driver_id: r.driver_id,
            driver_name: r.driver_name, odometer: r.odometer, category: r.category, location: r.location, description: r.description,
            asset_code: r.asset_code, manager_id: r.manager_id, require_approval: r.require_approval, active: r.active, sort_order: r.sort_order,
            created_by: r.created_by, created_at: r.created_at, updated_at: r.updated_at, deleted_at: r.deleted_at,
            group_manager_id: None,
        }
    }
}
const RES_COLS: &str = "id, kind, name, code, plate_no, seats, driver_id, driver_name, odometer, category, location, description, asset_code, \
    manager_id, require_approval, active, sort_order, created_by, created_at, updated_at, deleted_at";

#[derive(sqlx::FromRow, Serialize, Clone, Debug)]
pub struct BookingRow {
    pub id: i64,
    pub resource_kind: String,
    pub resource_id: i64,
    pub title: String,
    pub start_at: String,
    pub end_at: String,
    pub destination: Option<String>,
    pub pickup: Option<String>,
    pub passengers: Option<i64>,
    pub participants_text: Option<String>,
    pub note: Option<String>,
    pub requester_id: i64,
    pub department_id: Option<i64>,
    pub status: String,
    pub decided_by: Option<i64>,
    pub decided_at: Option<String>,
    pub decision_note: Option<String>,
    pub cancelled_by: Option<i64>,
    pub cancelled_at: Option<String>,
    pub cancel_reason: Option<String>,
    pub km_start: Option<i64>,
    pub km_end: Option<i64>,
    pub returned_at: Option<String>,
    pub returned_by: Option<i64>,
    pub return_note: Option<String>,
    pub reminded_at: Option<String>,
    pub return_reminded_at: Option<String>,
    pub deleted_at: Option<String>,
    pub pickup_note: Option<String>,
    pub created_by: Option<i64>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
    pub group_id: Option<String>,
    pub repeat_text: Option<String>,
    pub picked_up_at: Option<String>,
    pub picked_up_by: Option<i64>,
    pub fuel_start_pct: Option<i64>,
    pub fuel_end_pct: Option<i64>,
    pub fuel_liters: Option<f64>,
    pub fuel_cost: Option<i64>,
}
const BK_COLS: &str = "b.id, b.resource_kind, b.resource_id, b.title, b.start_at, b.end_at, b.destination, b.pickup, b.passengers, \
    b.participants_text, b.note, b.requester_id, b.department_id, b.status, b.decided_by, b.decided_at, b.decision_note, b.cancelled_by, \
    b.cancelled_at, b.cancel_reason, b.km_start, b.km_end, b.returned_at, b.returned_by, b.return_note, b.created_by, b.created_at, \
    b.updated_at, b.group_id, b.repeat_text, b.picked_up_at, b.picked_up_by, b.fuel_start_pct, b.fuel_end_pct, b.fuel_liters, b.fuel_cost, \
    b.reminded_at, b.return_reminded_at, b.deleted_at, b.pickup_note";

#[derive(sqlx::FromRow, Serialize)]
struct BookingList {
    #[sqlx(flatten)]
    #[serde(flatten)]
    b: BookingRow,
    requester_name: Option<String>,
    department_name: Option<String>,
    decided_by_name: Option<String>,
}
#[derive(sqlx::FromRow, Serialize)]
pub(crate) struct BkConflict {
    pub(crate) id: i64,
    pub(crate) title: String,
    pub(crate) start_at: String,
    pub(crate) end_at: String,
    pub(crate) status: String,
    pub(crate) requester_name: Option<String>,
}
#[derive(sqlx::FromRow, Serialize)]
struct MtConflict {
    id: i64,
    title: String,
    start_at: String,
    end_at: String,
    in_week_schedule: i64,
}
pub struct Conflicts {
    pub(crate) bookings: Vec<BkConflict>,
    meetings: Vec<MtConflict>,
    buffer_min: i64,
}
impl Conflicts {
    pub fn any(&self) -> bool {
        !self.bookings.is_empty() || !self.meetings.is_empty()
    }
}
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Rules {
    pub max_per_month: Option<i64>,
    pub max_hours: Option<f64>,
    pub buffer_min: i64,
}

// ── Service ──────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct BookingService {
    db: SqlitePool,
}

impl BookingService {
    pub fn new(db: SqlitePool) -> Self {
        Self { db }
    }

    async fn has_table(&self, name: &str) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
            .bind(name)
            .fetch_optional(&self.db)
            .await
            .ok()
            .flatten()
            .is_some()
    }
    pub async fn rooms_need_approval(&self) -> bool {
        // Mặc định true (Node seed `booking.rooms_require_approval` = true).
        match sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = 'booking.rooms_require_approval'").fetch_optional(&self.db).await {
            Ok(Some(v)) => !matches!(v.trim_matches('"'), "false" | "0"),
            _ => true,
        }
    }
    pub async fn name_of(&self, uid: Option<i64>) -> String {
        match uid {
            Some(u) => sqlx::query_scalar::<_, String>("SELECT full_name FROM users WHERE id = ?").bind(u).fetch_optional(&self.db).await.ok().flatten().unwrap_or_default(),
            None => String::new(),
        }
    }

    pub async fn get_resource(&self, kind: &str, id: i64) -> Result<Option<Resource>, sqlx::Error> {
        if id <= 0 {
            return Ok(None);
        }
        if kind == "room" {
            if !self.has_table("mt_rooms").await {
                return Ok(None);
            }
            let need = self.rooms_need_approval().await;
            let r: Option<(i64, String, Option<i64>, Option<String>, Option<String>, i64, Option<i64>)> =
                sqlx::query_as("SELECT id, name, capacity, location, equipment, active, sort_order FROM mt_rooms WHERE id = ? AND deleted_at IS NULL")
                    .bind(id)
                    .fetch_optional(&self.db)
                    .await?;
            let gm = self.group_managers().await.get(&("room".to_string(), id)).copied();
            return Ok(r.map(|(id, name, cap, loc, eq, active, so)| Resource { group_manager_id: gm, ..room_res(id, name, cap, loc, eq, active, so, need) }));
        }
        if !KINDS.iter().any(|(c, _)| *c == kind) {
            return Ok(None);
        }
        let r: Option<ResRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {RES_COLS} FROM bk_resources WHERE id = ? AND kind = ? AND deleted_at IS NULL")))
            .bind(id)
            .bind(kind)
            .fetch_optional(&self.db)
            .await?;
        let gm = self.group_managers().await.get(&(kind.to_string(), id)).copied();
        Ok(r.map(|r| Resource { group_manager_id: gm, ..r.into() }))
    }
    pub async fn list_resources(&self, kind: Option<&str>, active_only: bool) -> Result<Vec<Resource>, sqlx::Error> {
        let mut out: Vec<Resource> = vec![];
        if kind != Some("room") {
            let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("SELECT {RES_COLS} FROM bk_resources WHERE deleted_at IS NULL"));
            if let Some(k) = kind {
                qb.push(" AND kind = ").push_bind(k.to_string());
            }
            if active_only {
                qb.push(" AND active = 1");
            }
            qb.push(" ORDER BY kind DESC, active DESC, sort_order, name");
            out.extend(qb.build_query_as::<ResRow>().fetch_all(&self.db).await?.into_iter().map(Resource::from));
        }
        if (kind.is_none() || kind == Some("room")) && self.has_table("mt_rooms").await {
            let need = self.rooms_need_approval().await;
            let rows: Vec<(i64, String, Option<i64>, Option<String>, Option<String>, i64, Option<i64>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT id, name, capacity, location, equipment, active, sort_order FROM mt_rooms WHERE deleted_at IS NULL{} ORDER BY active DESC, sort_order, name",
                if active_only { " AND active = 1" } else { "" }
            )))
            .fetch_all(&self.db)
            .await?;
            out.extend(rows.into_iter().map(|(id, name, cap, loc, eq, active, so)| room_res(id, name, cap, loc, eq, active, so, need)));
        }
        let managers = self.group_managers().await;
        for r in &mut out {
            r.group_manager_id = managers.get(&(r.kind.clone(), r.id)).copied();
        }
        Ok(out)
    }

    pub async fn get(&self, id: i64) -> Result<Option<BookingRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {BK_COLS} FROM bk_bookings b WHERE b.id = ? AND b.deleted_at IS NULL")))
            .bind(id)
            .fetch_optional(&self.db)
            .await
    }
    pub async fn participant_ids(&self, bid: i64) -> Result<Vec<i64>, sqlx::Error> {
        sqlx::query_scalar("SELECT user_id FROM bk_participants WHERE booking_id = ?").bind(bid).fetch_all(&self.db).await
    }
    async fn set_participants(&self, tx: &mut sqlx::SqliteConnection, bid: i64, ids: &[i64]) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM bk_participants WHERE booking_id = ?").bind(bid).execute(&mut *tx).await?;
        for uid in ids.iter().copied().filter(|x| *x > 0).collect::<BTreeSet<_>>() {
            sqlx::query("INSERT OR IGNORE INTO bk_participants (booking_id, user_id) VALUES (?, ?)").bind(bid).bind(uid).execute(&mut *tx).await?;
        }
        Ok(())
    }
    pub async fn hist(&self, bid: i64, uid: i64, action: &str, text: &str) {
        let t: String = text.chars().take(2000).collect();
        if let Err(er) = sqlx::query("INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)")
            .bind(bid).bind(uid).bind(action).bind(t).bind(now_str()).execute(&self.db).await
        {
            tracing::error!("booking: ghi lịch sử lỗi: {er}");
        }
    }

    /// Quản lý tài nguyên: `booking.manage` hoặc người được giao riêng. Phòng họp: chỉ `booking.manage`.
    pub fn is_approver_of(&self, user: &User, res: Option<&Resource>) -> bool {
        match res {
            Some(r) => user.can(PERM_MANAGE) || r.manager_id == Some(user.id) || r.group_manager_id == Some(user.id),
            None => false,
        }
    }
    pub async fn is_any_approver(&self, user: &User) -> Result<bool, sqlx::Error> {
        if user.can(PERM_MANAGE) {
            return Ok(true);
        }
        if self.group_managers().await.values().any(|m| *m == user.id) {
            return Ok(true);
        }
        Ok(sqlx::query_scalar::<_, i64>("SELECT 1 FROM bk_resources WHERE manager_id = ? AND deleted_at IS NULL LIMIT 1").bind(user.id).fetch_optional(&self.db).await?.is_some())
    }
    /// Người liên quan (per-object): người đăng ký/tạo, người đi cùng, lái xe, người duyệt.
    pub async fn is_involved(&self, user: &User, b: &BookingRow) -> Result<bool, sqlx::Error> {
        if b.requester_id == user.id || b.created_by == Some(user.id) {
            return Ok(true);
        }
        if sqlx::query_scalar::<_, i64>("SELECT 1 FROM bk_participants WHERE booking_id = ? AND user_id = ?").bind(b.id).bind(user.id).fetch_optional(&self.db).await?.is_some() {
            return Ok(true);
        }
        let res = self.get_resource(&b.resource_kind, b.resource_id).await?;
        if res.as_ref().and_then(|r| r.driver_id) == Some(user.id) {
            return Ok(true);
        }
        Ok(self.is_approver_of(user, res.as_ref()))
    }

    pub async fn rules_of(&self, kind: &str, rid: i64) -> Result<Rules, sqlx::Error> {
        let r: Option<(Option<i64>, Option<f64>, Option<i64>)> =
            sqlx::query_as("SELECT max_per_month, max_hours, buffer_min FROM bk_resource_rules WHERE kind = ? AND resource_id = ?").bind(kind).bind(rid).fetch_optional(&self.db).await.or_else(|e| {
                // Bảng quy định chỉ có sau migration đợt 3 của Node; thiếu bảng ⇒ không có quy định.
                if e.to_string().contains("no such table") { Ok(None) } else { Err(e) }
            })?;
        Ok(r.map(|(m, h, b)| Rules { max_per_month: m, max_hours: h, buffer_min: b.unwrap_or(0) }).unwrap_or_default())
    }

    /// Lịch trùng của tài nguyên trong [start, end): lượt đặt đang giữ chỗ + (phòng) cuộc họp chưa hủy; có khoảng đệm.
    pub async fn conflicts(&self, kind: &str, rid: i64, start: &str, end: &str, exclude: i64) -> Result<Conflicts, sqlx::Error> {
        let buf = self.rules_of(kind, rid).await?.buffer_min;
        let (s, en) = if buf > 0 { (shift_min(start, -buf), shift_min(end, buf)) } else { (start.to_string(), end.to_string()) };
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
            "SELECT b.id, b.title, b.start_at, b.end_at, b.status, u.full_name AS requester_name FROM bk_bookings b \
             LEFT JOIN users u ON u.id = b.requester_id WHERE b.deleted_at IS NULL AND b.resource_kind = ",
        );
        qb.push_bind(kind.to_string()).push(" AND b.resource_id = ").push_bind(rid).push(" AND b.id <> ").push_bind(exclude);
        qb.push(" AND b.status IN (");
        let mut sep = qb.separated(", ");
        for st in BUSY {
            sep.push_bind(*st);
        }
        qb.push(") AND b.start_at < ").push_bind(en.clone()).push(" AND b.end_at > ").push_bind(s.clone()).push(" ORDER BY b.start_at LIMIT 5");
        let bookings = qb.build_query_as::<BkConflict>().fetch_all(&self.db).await?;
        let meetings = if kind == "room" && self.has_table("mt_meetings").await {
            sqlx::query_as::<_, MtConflict>(
                "SELECT id, title, start_at, end_at, in_week_schedule FROM mt_meetings WHERE deleted_at IS NULL AND status <> 'cancelled' \
                 AND room_id = ? AND start_at < ? AND end_at > ? ORDER BY start_at LIMIT 5",
            )
            .bind(rid).bind(&en).bind(&s).fetch_all(&self.db).await?
        } else {
            vec![]
        };
        Ok(Conflicts { bookings, meetings, buffer_min: buf })
    }
    /// Tiêu đề cuộc họp được phép hiển thị (không lộ cuộc họp người dùng không xem được).
    async fn meeting_title_for(&self, user: &User, m: &MtConflict) -> String {
        let msvc = crate::meetings::MeetingService::new(self.db.clone());
        match msvc.get(m.id).await {
            Ok(Some(row)) if msvc.can_view(user, &row).await.unwrap_or(false) => m.title.clone(),
            _ if m.in_week_schedule != 0 => m.title.clone(),
            _ => "Cuộc họp (đã đặt phòng)".into(),
        }
    }
    async fn conflict_message(&self, user: &User, c: &Conflicts) -> String {
        let mut parts = vec![];
        for b in &c.bookings {
            parts.push(format!("lượt đặt “{}” ({}, {})", b.title, describe_range(&b.start_at, &b.end_at), status_label(&b.status).to_lowercase()));
        }
        for m in &c.meetings {
            let title = self.meeting_title_for(user, m).await;
            if title == m.title {
                parts.push(format!("cuộc họp “{title}” ({})", describe_range(&m.start_at, &m.end_at)));
            } else {
                parts.push(format!("một cuộc họp đã đặt phòng ({})", describe_range(&m.start_at, &m.end_at)));
            }
        }
        let mut s = format!("Tài nguyên đã có lịch trùng thời gian: {}", parts.join("; "));
        if c.buffer_min > 0 {
            s.push_str(&format!(" (tính cả khoảng đệm {} phút giữa các lượt)", c.buffer_min));
        }
        s
    }
    /// Vi phạm quy định tài nguyên (giờ/lượt, lượt/tháng); người quản lý không bị giới hạn.
    pub async fn rule_problem(&self, res: &Resource, start: &str, end: &str, uid: i64, is_approver: bool, exclude: i64) -> Result<Option<String>, sqlx::Error> {
        self.rule_problem_extra(res, start, end, uid, is_approver, exclude, 0).await
    }
    /// `extra` = số lượt khác cùng tháng đã xếp trong chính yêu cầu đang xử lý.
    #[allow(clippy::too_many_arguments)]
    async fn rule_problem_extra(&self, res: &Resource, start: &str, end: &str, uid: i64, is_approver: bool, exclude: i64, extra: i64) -> Result<Option<String>, sqlx::Error> {
        if is_approver {
            return Ok(None);
        }
        let r = self.rules_of(&res.kind, res.id).await?;
        let h = hours_between(start, end);
        if let Some(mh) = r.max_hours.filter(|x| *x > 0.0) {
            if h > mh + 1e-9 {
                return Ok(Some(format!("Mỗi lượt đặt {} tối đa {} giờ (lượt này {} giờ)", res.label(), fmt_num(mh), vn1(h))));
            }
        }
        if let Some(mx) = r.max_per_month.filter(|x| *x > 0) {
            let ym = &start[..start.len().min(7)];
            let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = ");
            qb.push_bind(res.kind.clone()).push(" AND resource_id = ").push_bind(res.id).push(" AND requester_id = ").push_bind(uid).push(" AND id <> ").push_bind(exclude);
            qb.push(" AND status IN (");
            let mut sep = qb.separated(", ");
            for st in BUSY { sep.push_bind(*st); }
            qb.push(") AND substr(start_at, 1, 7) = ").push_bind(ym.to_string());
            let n: i64 = qb.build_query_scalar().fetch_one(&self.db).await?;
            if n + extra >= mx {
                return Ok(Some(format!("Đã đạt số lượt tối đa {mx} lượt/tháng đối với {} trong tháng {}/{}", res.label(), &start[5..7], &start[..4])));
            }
        }
        Ok(None)
    }
}
fn fmt_num(f: f64) -> String {
    let s = if f.fract() == 0.0 { format!("{}", f as i64) } else { format!("{f}") };
    s.replace('.', ",")
}
#[allow(clippy::too_many_arguments)]
fn room_res(id: i64, name: String, cap: Option<i64>, loc: Option<String>, eq: Option<String>, active: i64, so: Option<i64>, need: bool) -> Resource {
    Resource {
        id, kind: "room".into(), name, seats: cap, location: loc, description: eq, active: (active != 0) as i64, sort_order: so,
        require_approval: need as i64, ..Default::default()
    }
}

// ── Entity per-object ────────────────────────────────────────────────────────────────────────
pub struct BookingEntity {
    svc: BookingService,
}
impl BookingEntity {
    pub fn new(svc: BookingService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for BookingEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(b)) => self.svc.is_involved(user, &b).await.unwrap_or(false),
            _ => false,
        }
    }
}

/// Gieo quyền `booking.manage` + vai trò mặc định (clerk, hr). Idempotent.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'booking', ?)")
        .bind(PERM_MANAGE)
        .bind("Quản lý tài nguyên dùng chung (xe công, thiết bị), duyệt lượt đặt, xem báo cáo sử dụng")
        .execute(db)
        .await?;
    for role in ["clerk", "hr"] {
        sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(PERM_MANAGE).bind(role).execute(db).await?;
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .merge(extra::routes())
        .route("/api/booking/meta", get(meta))
        .route("/api/booking/resources", get(resources).post(resource_create))
        .route("/api/booking/resources/{rid}", put(resource_update).delete(resource_delete))
        .route("/api/booking/resources/{rid}/log", get(resource_log))
        .route("/api/booking/resources/{rid}/{sub}/rules", put(rules_put))
        .route("/api/booking/bookings/batch/preview", post(batch_preview))
        .route("/api/booking/bookings/{id}/group", get(group_view))
        .route("/api/booking/bookings/{id}/group/cancel", post(group_cancel))
        .route("/api/booking/bookings/{id}/group/approve", post(group_approve))
        .route("/api/booking/bookings/{id}/change-resource", post(change_resource))
        .route("/api/booking/bookings/{id}/pickup", post(pickup))
        .route("/api/booking/settings", put(settings_put))
        .route("/api/booking/calendar", get(calendar))
        .route("/api/booking/conflicts", get(conflicts_q))
        .route("/api/booking/counts", get(counts))
        .route("/api/booking/report", get(report))
        .route("/api/booking/bookings", get(bookings).post(booking_create))
        .route("/api/booking/bookings/{id}", get(booking_detail).put(booking_update))
        .route("/api/booking/bookings/{id}/approve", post(approve))
        .route("/api/booking/bookings/{id}/reject", post(reject))
        .route("/api/booking/bookings/{id}/cancel", post(cancel))
        .route("/api/booking/bookings/{id}/return", post(do_return))
        .route("/api/booking/bookings/{id}/log", put(edit_log))
}
pub fn routes_with(svc: BookingService) -> Router<crate::AppState> {
    start_reminders(svc.clone());
    routes()
        .layer(Extension(svc))
        // Handler chỉ đọc `format`; giao diện lõi cũ gửi `format=csv&as=xlsx` (xem `docs::csv::as_xlsx`).
        .layer(axum::middleware::from_fn(crate::docs::csv::as_xlsx))
}
/// Quy định theo tài nguyên và đặt nhiều tài nguyên / lặp lại.
pub fn routes_rest(svc: BookingService) -> Router<crate::AppState> {
    Router::new()
        .route("/api/booking/rules", get(rules_list))
        .route("/api/booking/bookings/batch", post(batch_create))
        .layer(Extension(svc))
}
type Svc = Extension<BookingService>;

fn kv(list: &[(&str, &str)]) -> Value {
    Value::Object(list.iter().map(|(c, n)| (c.to_string(), json!(n))).collect::<Map<_, _>>())
}
/// Bản ghi như Node: xe/thiết bị = cả dòng `bk_resources`; phòng = các khóa của `normRoom`. Kèm `label`.
fn res_json(r: &Resource) -> Value {
    const ROOM: &[&str] = &["kind", "id", "name", "code", "seats", "location", "description", "active", "manager_id", "require_approval"];
    let mut v = serde_json::to_value(r).unwrap_or(Value::Null);
    if let Value::Object(o) = &mut v {
        if r.kind == "room" {
            o.retain(|k, _| ROOM.contains(&k.as_str()));
        }
        o.insert("label".into(), json!(r.label()));
    }
    v
}
impl BookingService {
    /// Họ tên theo id; không có ⇒ null (như LEFT JOIN / toán tử `? :` của Node).
    async fn opt_name(&self, uid: Option<i64>) -> Value {
        match uid.filter(|u| *u != 0) {
            Some(u) => json!(self.name_of(Some(u)).await),
            None => Value::Null,
        }
    }
}
async fn load(svc: &BookingService, id: i64) -> Result<BookingRow, axum::response::Response> {
    q(svc.get(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy lượt đặt")))
}

async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let has_rooms = svc.has_table("mt_rooms").await;
    let kinds: Vec<Value> = KINDS.iter().filter(|(k, _)| *k != "room" || has_rooms).map(|(k, l)| json!({"value": k, "label": l})).collect();
    ok(json!({
        "kinds": kinds, "statuses": kv(STATUS), "categories": CATEGORIES,
        "rooms_require_approval": svc.rooms_need_approval().await,
        "perms": {"manage": u.can(PERM_MANAGE), "approver": q(svc.is_any_approver(&u).await)?},
        "has_meetings": svc.has_table("mt_meetings").await,
        "features": {"batch": true, "rules": true, "pickup": true, "fuel": true},
    }))
}

#[derive(serde::Deserialize, Default)]
struct ResQ {
    kind: Option<String>,
    all: Option<String>,
}
async fn resources(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<ResQ>) -> Out {
    let kind = p.kind.as_deref().filter(|k| KINDS.iter().any(|(c, _)| c == k));
    let all = p.all.as_deref() == Some("1") && u.can(PERM_MANAGE);
    let mut out = vec![];
    for r in q(svc.list_resources(kind, !all).await)? {
        let rules = q(svc.rules_of(&r.kind, r.id).await)?;
        let mut v = res_json(&r);
        if let Value::Object(o) = &mut v {
            if r.kind != "room" {
                o.insert("manager_name".into(), svc.opt_name(r.manager_id).await);
                o.insert("driver_user_name".into(), svc.opt_name(r.driver_id).await);
            }
            o.insert("can_approve".into(), json!(svc.is_approver_of(&u, Some(&r))));
            o.insert("rules".into(), json!({"max_per_month": rules.max_per_month, "max_hours": rules.max_hours.map(jnum), "buffer_min": rules.buffer_min}));
        }
        out.push(v);
    }
    ok(json!(out))
}

fn validate_resource(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut out = vec![];
    match b.get("kind") {
        Some(Value::String(k)) if k == "vehicle" || k == "equipment" => out.push(("kind", Val::Str(k.clone()))),
        None if partial => {}
        _ => return Err("Loại tài nguyên không hợp lệ".into()),
    }
    match get_str(b, "name", 200, "Tên tài nguyên", true)? {
        Some(v) => out.push(("name", v)),
        None if !partial => return Err("Tên tài nguyên là bắt buộc".into()),
        None => {}
    }
    for (k, max, label) in [("code", 40, "Mã"), ("plate_no", 20, "Biển số"), ("driver_name", 120, "Lái xe"), ("category", 100, "Loại thiết bị"),
        ("location", 200, "Nơi để"), ("description", 2000, "Mô tả"), ("asset_code", 60, "Mã tài sản")] {
        if let Some(v) = get_str(b, k, max, label, false)? {
            out.push((k, v));
        }
    }
    for (k, lo, hi, label) in [("seats", 1, 100, "Số chỗ"), ("odometer", 0, 9_999_999, "Số km hiện tại")] {
        if let Some(v) = get_int(b, k, label)? {
            if let Val::Int(n) = v {
                if n < lo || n > hi {
                    return Err(format!("{label} phải từ {lo} đến {hi}"));
                }
            }
            out.push((k, v));
        }
    }
    for k in ["driver_id", "manager_id", "sort_order"] {
        if let Some(v) = get_int(b, k, k)? {
            out.push((k, v));
        }
    }
    for k in ["require_approval", "active"] {
        if let Some(v) = get_bool(b, k) {
            out.push((k, v));
        }
    }
    Ok(out)
}

async fn resource_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    check(&b, RESOURCE_SCHEMA, false)?;
    let d = validate_resource(&b, false).map_err(|m| into_resp(bad(m)))?;
    let t = now_str();
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("INSERT INTO bk_resources (");
    let mut cols: Vec<(&'static str, Val)> = d.clone();
    for (k, v) in [("require_approval", Val::Int(if matches!(val_of(&d, "require_approval"), Some(Val::Int(0))) { 0 } else { 1 })),
        ("active", Val::Int(if matches!(val_of(&d, "active"), Some(Val::Int(0))) { 0 } else { 1 })),
        ("created_by", Val::Int(u.id)), ("created_at", Val::Str(t.clone())), ("updated_at", Val::Str(t))] {
        cols.retain(|(n, _)| *n != k);
        cols.push((k, v));
    }
    qb.push(cols.iter().map(|(k, _)| *k).collect::<Vec<_>>().join(", ")).push(") VALUES (");
    for (i, (_, v)) in cols.iter().enumerate() {
        if i > 0 { qb.push(", "); }
        bind_val(&mut qb, v);
    }
    qb.push(")");
    let r = q(qb.build().execute(&svc.db).await)?;
    let id = r.last_insert_rowid();
    let (kind, name) = (str_of(&d, "kind").unwrap_or_default(), str_of(&d, "name").unwrap_or_default());
    svc.audit(u.id, "booking.resource.create", "booking_resource", Some(id), &format!("Thêm {}: {name}", kind_label(&kind).to_lowercase()), None).await;
    ok(json!({"id": id}))
}
async fn resource_cur(svc: &BookingService, rid: i64) -> Result<Resource, axum::response::Response> {
    q(svc.get_resource_any(rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên")))
}
impl BookingService {
    /// Tài nguyên trong `bk_resources` (xe/thiết bị) theo id — dùng cho CRUD (phòng quản lý ở module Lịch họp).
    async fn get_resource_any(&self, rid: i64) -> Result<Option<Resource>, sqlx::Error> {
        let r: Option<ResRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {RES_COLS} FROM bk_resources WHERE id = ? AND deleted_at IS NULL"))).bind(rid).fetch_optional(&self.db).await?;
        Ok(r.map(Into::into))
    }
}
async fn resource_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let cur = resource_cur(&svc, rid).await?;
    check(&b, RESOURCE_SCHEMA, true)?;
    let mut d = validate_resource(&b, true).map_err(|m| into_resp(bad(m)))?;
    d.retain(|(k, _)| *k != "kind"); // không đổi loại tài nguyên đã có lượt đặt
    q(update_row(&svc.db, "bk_resources", rid, &d, &[("updated_at", Val::Str(now_str()))]).await)?;
    svc.audit(u.id, "booking.resource.update", "booking_resource", Some(rid), &format!("Cập nhật tài nguyên: {}", cur.name), Some(&b)).await;
    ok(json!({"ok": true}))
}
async fn resource_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    let cur = resource_cur(&svc, rid).await?;
    let upcoming: i64 = q(sqlx::query_scalar("SELECT COUNT(*) FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = ? AND resource_id = ? AND status IN ('pending','approved') AND end_at > ?")
        .bind(&cur.kind).bind(rid).bind(now_str()).fetch_one(&svc.db).await)?;
    if upcoming > 0 {
        return Err(into_resp(bad(format!("Tài nguyên còn {upcoming} lượt đặt chưa diễn ra. Hãy hủy các lượt đặt đó hoặc chuyển sang “Tạm ngừng sử dụng”."))));
    }
    let t = now_str();
    q(update_row(&svc.db, "bk_resources", rid, &[], &[("deleted_at", Val::Str(t.clone())), ("updated_at", Val::Str(t))]).await)?;
    svc.audit(u.id, "booking.resource.delete", "booking_resource", Some(rid), &format!("Xóa tài nguyên: {}", cur.name), None).await;
    ok(json!({"ok": true}))
}
async fn resource_log(Extension(svc): Svc, AuthUser(_u): AuthUser, Path(rid): Path<i64>) -> Out {
    let cur = resource_cur(&svc, rid).await?;
    #[derive(sqlx::FromRow, Serialize)]
    struct L { id: i64, title: String, destination: Option<String>, start_at: String, end_at: String, km_start: Option<i64>, km_end: Option<i64>,
        returned_at: Option<String>, return_note: Option<String>, status: String, requester_name: Option<String> }
    let rows: Vec<L> = q(sqlx::query_as(
        "SELECT b.id, b.title, b.destination, b.start_at, b.end_at, b.km_start, b.km_end, b.returned_at, b.return_note, b.status, u.full_name AS requester_name \
         FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id WHERE b.deleted_at IS NULL AND b.resource_kind = ? AND b.resource_id = ? AND b.status = 'completed' \
         ORDER BY b.start_at DESC LIMIT 100").bind(&cur.kind).bind(rid).fetch_all(&svc.db).await)?;
    ok(json!({"resource": res_json(&cur), "rows": rows}))
}
async fn settings_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_perm(&u, PERM_MANAGE)?;
    check(&b, &[f("rooms_require_approval", Ty::Bool, "Duyệt đặt phòng họp").req()], false)?;
    let Some(Val::Int(v)) = get_bool(&b, "rooms_require_approval") else { return Err(into_resp(bad("Duyệt đặt phòng họp là bắt buộc"))) };
    // Node lưu giá trị JSON (true/false) trong settings.value.
    q(sqlx::query("INSERT INTO settings (key, value) VALUES ('booking.rooms_require_approval', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(if v != 0 { "true" } else { "false" }).execute(&svc.db).await)?;
    svc.audit(u.id, "booking.settings", "booking", None, &format!("Đặt phòng họp {}", if v != 0 { "cần duyệt" } else { "không cần duyệt" }), None).await;
    ok(json!({"ok": true}))
}

#[derive(serde::Deserialize, Default)]
struct CalQ {
    kind: Option<String>,
    date: Option<String>,
}
async fn calendar(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<CalQ>) -> Out {
    let has_rooms = svc.has_table("mt_rooms").await;
    let kind = match p.kind.as_deref() {
        Some(k @ ("vehicle" | "equipment")) => k,
        Some("room") if has_rooms => "room",
        _ => "vehicle",
    };
    let start = monday_of(p.date.as_deref().filter(|d| d.len() >= 10).unwrap_or(&today_str()));
    let end = add_days(&start, 6);
    let days: Vec<String> = (0..7).map(|i| add_days(&start, i)).collect();
    let (lo, hi) = (format!("{start} 00:00:00"), format!("{} 00:00:00", add_days(&end, 1)));
    let resources: Vec<Value> = q(svc.list_resources(Some(kind), true).await)?.iter().map(|x| json!({"id": x.id, "kind": x.kind, "name": x.name, "label": x.label(),
        "seats": x.seats, "plate_no": x.plate_no, "category": x.category, "location": x.location})).collect();
    #[derive(sqlx::FromRow, Serialize)]
    struct I { id: i64, resource_kind: String, resource_id: i64, title: String, start_at: String, end_at: String, status: String, destination: Option<String>, requester_id: i64, requester_name: Option<String> }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT b.id, b.resource_kind, b.resource_id, b.title, b.start_at, b.end_at, b.status, b.destination, b.requester_id, u.full_name AS requester_name FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id WHERE b.deleted_at IS NULL AND b.resource_kind = ");
    qb.push_bind(kind.to_string()).push(" AND b.status IN (");
    let mut sep = qb.separated(", ");
    for st in BUSY { sep.push_bind(*st); }
    qb.push(") AND b.start_at < ").push_bind(hi.clone()).push(" AND b.end_at > ").push_bind(lo.clone()).push(" ORDER BY b.start_at");
    let mut items: Vec<Value> = q(qb.build_query_as::<I>().fetch_all(&svc.db).await)?.into_iter().map(|b| {
        let mine = b.requester_id == u.id;
        let mut v = serde_json::to_value(&b).unwrap_or(Value::Null);
        if let Value::Object(o) = &mut v { o.insert("source".into(), json!("booking")); o.insert("link".into(), json!(format!("/booking/{}", b.id))); o.insert("mine".into(), json!(mine)); }
        v
    }).collect();
    if kind == "room" && svc.has_table("mt_meetings").await {
        #[derive(sqlx::FromRow)]
        struct M { id: i64, room_id: i64, title: String, start_at: String, end_at: String, in_week_schedule: i64, chair_name: Option<String> }
        let ms: Vec<M> = q(sqlx::query_as("SELECT m.id, m.room_id, m.title, m.start_at, m.end_at, m.in_week_schedule, u.full_name AS chair_name FROM mt_meetings m LEFT JOIN users u ON u.id = m.chair_id \
            WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.room_id IS NOT NULL AND m.start_at < ? AND m.end_at > ? ORDER BY m.start_at").bind(&hi).bind(&lo).fetch_all(&svc.db).await)?;
        for m in ms {
            let mc = MtConflict { id: m.id, title: m.title.clone(), start_at: m.start_at.clone(), end_at: m.end_at.clone(), in_week_schedule: m.in_week_schedule };
            let title = svc.meeting_title_for(&u, &mc).await;
            let visible = title == m.title;
            items.push(json!({"id": m.id, "resource_kind": "room", "resource_id": m.room_id, "title": title, "start_at": m.start_at, "end_at": m.end_at,
                "status": "meeting", "requester_name": if visible { json!(m.chair_name) } else { Value::Null }, "source": "meeting",
                "link": if visible { json!(format!("/meetings/{}", m.id)) } else { Value::Null }}));
        }
        items.sort_by(|a, b| a["start_at"].as_str().cmp(&b["start_at"].as_str()));
    }
    ok(json!({"kind": kind, "start": start, "end": end, "days": days, "today": today_str(), "resources": resources, "items": items}))
}

#[derive(serde::Deserialize, Default)]
struct ConfQ {
    kind: Option<String>,
    resource_id: Option<String>,
    start_at: Option<String>,
    end_at: Option<String>,
    exclude: Option<String>,
}
async fn conflicts_q(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<ConfQ>) -> Out {
    let none = json!({"any": false, "items": []});
    let kind = p.kind.unwrap_or_default();
    let rid = p.resource_id.as_deref().and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let norm = |s: &Option<String>| s.as_deref().filter(|x| !x.is_empty()).and_then(|x| crate::meetings::norm_datetime(x).ok());
    let (Some(s), Some(en)) = (norm(&p.start_at), norm(&p.end_at)) else { return ok(none) };
    if !KINDS.iter().any(|(c, _)| *c == kind) || rid == 0 || en <= s {
        return ok(none);
    }
    let excl = p.exclude.as_deref().and_then(|x| x.parse().ok()).unwrap_or(0);
    let c = q(svc.conflicts(&kind, rid, &s, &en, excl).await)?;
    let mut items: Vec<Value> = c.bookings.iter().map(|b| json!({"type": "booking", "id": b.id, "title": b.title, "start_at": b.start_at, "end_at": b.end_at,
        "status": status_label(&b.status), "by": b.requester_name})).collect();
    for m in &c.meetings {
        items.push(json!({"type": "meeting", "id": m.id, "title": svc.meeting_title_for(&u, m).await, "start_at": m.start_at, "end_at": m.end_at, "status": "Cuộc họp"}));
    }
    ok(json!({"any": c.any(), "items": items}))
}

#[derive(serde::Deserialize, Default)]
struct ListQ {
    scope: Option<String>,
    kind: Option<String>,
    resource_id: Option<String>,
    status: Option<String>,
    when: Option<String>,
    from: Option<String>,
    to: Option<String>,
    q: Option<String>,
    limit: Option<String>,
    format: Option<String>,
}
fn push_where(qb: &mut QueryBuilder<Sqlite>, user: &User, p: &ListQ) {
    qb.push(" WHERE b.deleted_at IS NULL");
    let uid = user.id;
    match p.scope.as_deref() {
        Some("approve") => {
            if !user.can(PERM_MANAGE) {
                qb.push(" AND ((b.resource_kind <> 'room' AND EXISTS (SELECT 1 FROM bk_resources x WHERE x.id = b.resource_id AND x.kind = b.resource_kind AND x.manager_id = ").push_bind(uid).push(")) OR EXISTS (SELECT 1 FROM bk_resource_groups rg JOIN bk_groups g ON g.id = rg.group_id AND g.deleted_at IS NULL WHERE rg.kind = b.resource_kind AND rg.resource_id = b.resource_id AND g.manager_id = ").push_bind(uid).push("))");
            }
            qb.push(" AND b.status = 'pending'");
        }
        Some("all") => {}
        _ => {
            qb.push(" AND (b.requester_id = ").push_bind(uid).push(" OR b.created_by = ").push_bind(uid);
            qb.push(" OR EXISTS (SELECT 1 FROM bk_participants p WHERE p.booking_id = b.id AND p.user_id = ").push_bind(uid).push(")");
            qb.push(" OR (b.resource_kind = 'vehicle' AND EXISTS (SELECT 1 FROM bk_resources x WHERE x.id = b.resource_id AND x.driver_id = ").push_bind(uid).push(")))");
        }
    }
    if let Some(k) = p.kind.as_deref().filter(|k| KINDS.iter().any(|(c, _)| c == k)) {
        qb.push(" AND b.resource_kind = ").push_bind(k.to_string());
    }
    if let Some(r) = p.resource_id.as_deref().and_then(|x| x.parse::<i64>().ok()).filter(|n| *n != 0) {
        qb.push(" AND b.resource_id = ").push_bind(r);
    }
    match p.status.as_deref() {
        Some("open") => { qb.push(" AND b.status IN ('pending','approved')"); }
        Some(s) if STATUS.iter().any(|(c, _)| *c == s) => { qb.push(" AND b.status = ").push_bind(s.to_string()); }
        _ => {}
    }
    if p.when.as_deref() == Some("upcoming") {
        qb.push(" AND b.end_at >= ").push_bind(now_str());
    }
    if let Some(f) = p.from.as_deref().filter(|x| !x.is_empty()) {
        qb.push(" AND b.end_at >= ").push_bind(format!("{} 00:00:00", &f[..f.len().min(10)]));
    }
    if let Some(t) = p.to.as_deref().filter(|x| !x.is_empty()) {
        qb.push(" AND b.start_at <= ").push_bind(format!("{} 23:59:59", &t[..t.len().min(10)]));
    }
    if let Some(s) = p.q.as_deref().filter(|x| !x.is_empty()) {
        let like = format!("%{s}%");
        qb.push(" AND (b.title LIKE ").push_bind(like.clone()).push(" OR b.destination LIKE ").push_bind(like.clone()).push(" OR u.full_name LIKE ").push_bind(like).push(")");
    }
}
fn list_sql() -> String {
    format!("SELECT {BK_COLS}, u.full_name AS requester_name, d.name AS department_name, dc.full_name AS decided_by_name FROM bk_bookings b \
             LEFT JOIN users u ON u.id = b.requester_id LEFT JOIN departments d ON d.id = b.department_id LEFT JOIN users dc ON dc.id = b.decided_by")
}
async fn decorate(svc: &BookingService, rows: Vec<BookingList>, user: &User) -> Result<Vec<Value>, axum::response::Response> {
    let mut cache: std::collections::HashMap<(String, i64), Option<Resource>> = Default::default();
    let mut out = vec![];
    for r in rows {
        let key = (r.b.resource_kind.clone(), r.b.resource_id);
        if !cache.contains_key(&key) {
            cache.insert(key.clone(), q(svc.get_resource(&key.0, key.1).await)?);
        }
        let res = cache.get(&key).and_then(|x| x.as_ref());
        let (label, can) = (res.map_or("(đã xóa)".to_string(), Resource::label), r.b.status == "pending" && svc.is_approver_of(user, res));
        let mut v = serde_json::to_value(&r).unwrap_or(Value::Null);
        if let Value::Object(o) = &mut v { o.insert("resource_label".into(), json!(label)); o.insert("can_approve".into(), json!(can)); }
        out.push(v);
    }
    Ok(out)
}
async fn bookings(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<ListQ>) -> Out {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(list_sql());
    push_where(&mut qb, &u, &p);
    let limit = p.limit.as_deref().and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(300).min(1000);
    qb.push(if p.scope.as_deref() == Some("approve") { " ORDER BY b.start_at ASC" } else { " ORDER BY b.start_at DESC" }).push(" LIMIT ").push_bind(limit);
    let rows = q(qb.build_query_as::<BookingList>().fetch_all(&svc.db).await)?;
    let out = decorate(&svc, rows, &u).await?;
    if let Some(fmt @ ("xlsx" | "csv")) = p.format.as_deref() {
        let headers = ["Loại", "Tài nguyên", "Mục đích", "Bắt đầu", "Kết thúc", "Người sử dụng", "Phòng ban", "Điểm đến", "Trạng thái", "Người duyệt"];
        let lines = out.iter().map(|v| {
            let c = |k: &str| cell(&v[k]);
            vec![kind_label(&c("resource_kind")).to_string(), c("resource_label"), c("title"), c("start_at"), c("end_at"), c("requester_name"), c("department_name"), c("destination"), status_label(&c("status")).to_string(), c("decided_by_name")]
        }).collect();
        return export(fmt, "danh-sach-dat-cho", &headers, lines);
    }
    ok(json!(out))
}
async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let count = |p: ListQ| {
        let (db, u) = (svc.db.clone(), u.clone());
        async move {
            let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM bk_bookings b LEFT JOIN users u ON u.id = b.requester_id");
            push_where(&mut qb, &u, &p);
            qb.build_query_scalar::<i64>().fetch_one(&db).await
        }
    };
    let mine = q(count(ListQ { scope: Some("mine".into()), status: Some("open".into()), when: Some("upcoming".into()), ..Default::default() }).await)?;
    let approve = if q(svc.is_any_approver(&u).await)? { q(count(ListQ { scope: Some("approve".into()), ..Default::default() }).await)? } else { 0 };
    ok(json!({"mine": mine, "approve": approve}))
}

fn validate_booking(b: &Value, partial: bool) -> Result<Vec<(&'static str, Val)>, String> {
    let mut out = vec![];
    match b.get("resource_kind") {
        Some(Value::String(k)) if KINDS.iter().any(|(c, _)| c == k) => out.push(("resource_kind", Val::Str(k.clone()))),
        None if partial => {}
        _ => return Err("Loại tài nguyên không hợp lệ".into()),
    }
    match get_int(b, "resource_id", "Tài nguyên")? {
        Some(v) if v != Val::Null => out.push(("resource_id", v)),
        None if partial => {}
        _ => return Err("Tài nguyên là bắt buộc".into()),
    }
    match get_str(b, "title", 300, "Mục đích sử dụng", true)? {
        Some(v) => out.push(("title", v)),
        None if !partial => return Err("Mục đích sử dụng là bắt buộc".into()),
        None => {}
    }
    for (k, label) in [("start_at", "Thời gian bắt đầu"), ("end_at", "Thời gian kết thúc")] {
        match get_dt(b, k, label, true)? {
            Some(v) => out.push((k, v)),
            None if !partial => return Err(format!("{label} là bắt buộc")),
            None => {}
        }
    }
    for (k, max, label) in [("destination", 300, "Điểm đến"), ("pickup", 300, "Điểm đón"), ("participants_text", 1000, "Khách, người ngoài cơ quan"), ("note", 3000, "Ghi chú")] {
        if let Some(v) = get_str(b, k, max, label, false)? { out.push((k, v)); }
    }
    if let Some(v) = get_int(b, "passengers", "Số người")? {
        if let Val::Int(n) = v { if !(1..=100).contains(&n) { return Err("Số người phải từ 1 đến 100".into()); } }
        out.push(("passengers", v));
    }
    if let Some(v) = get_int(b, "requester_id", "Người sử dụng")? { out.push(("requester_id", v)); }
    Ok(out)
}
fn participants_of(b: &Value) -> Option<Vec<i64>> {
    b.get("participants").and_then(Value::as_array).map(|a| a.iter().filter_map(to_i64).collect())
}

async fn booking_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    check(&b, BOOKING_SCHEMA, false)?;
    let d = validate_booking(&b, false).map_err(|m| into_resp(bad(m)))?;
    let (kind, rid) = (str_of(&d, "resource_kind").unwrap_or_default(), int_of(&d, "resource_id").unwrap_or(0));
    let (start, end) = (str_of(&d, "start_at").unwrap_or_default(), str_of(&d, "end_at").unwrap_or_default());
    check_times(&start, &end).map_err(|m| into_resp(bad(m)))?;
    let resource = q(svc.get_resource(&kind, rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên")))?;
    if resource.active == 0 {
        return Err(into_resp(bad("Tài nguyên đang tạm ngừng sử dụng")));
    }
    let is_approver = svc.is_approver_of(&u, Some(&resource));
    let want = int_of(&d, "requester_id").filter(|x| *x != u.id);
    let requester_id = match want { Some(w) => if is_approver { w } else { return Err(into_resp(forbidden("Chỉ người quản lý tài nguyên được đăng ký thay người khác"))) }, None => u.id };
    let requester: Option<(i64, Option<i64>)> = q(sqlx::query_as("SELECT id, department_id FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'").bind(requester_id).fetch_optional(&svc.db).await)?;
    let Some((_, dept)) = requester else { return Err(into_resp(bad("Người sử dụng không hợp lệ"))) };
    if !is_approver && start < crate::meetings::fmt_dt(crate::meetings::local_now() - time::Duration::minutes(15)) {
        return Err(into_resp(bad("Không đăng ký lùi thời gian đã qua. Liên hệ người quản lý tài nguyên để ghi nhận bổ sung.")));
    }
    let dest = str_of(&d, "destination").filter(|s| !s.is_empty());
    if kind == "vehicle" && dest.is_none() {
        return Err(into_resp(bad("Cần nhập điểm đến khi đặt xe")));
    }
    let parts: Vec<i64> = participants_of(&b).unwrap_or_default().into_iter().filter(|x| *x != requester_id).collect();
    check_seats(&kind, resource.seats, int_of(&d, "passengers"), parts.iter().collect::<BTreeSet<_>>().len()).map_err(|m| into_resp(bad(m)))?;
    if let Some(m) = q(svc.rule_problem(&resource, &start, &end, requester_id, is_approver, 0).await)? {
        return Err(into_resp(bad(m)));
    }
    let custom = svc.custom_of(&kind, &b).await?;
    let auto = resource.require_approval == 0 || is_approver;
    let t = now_str();
    let _lock = BOOK_LOCK.lock().await;
    let mut tx = q(svc.db.begin().await)?;
    let c = q(svc.conflicts(&kind, rid, &start, &end, 0).await)?;
    if c.any() {
        return Err(into_resp(conflict_err(svc.conflict_message(&u, &c).await)));
    }
    let note = if auto { Some(if resource.require_approval != 0 { "Người quản lý tài nguyên tự đăng ký" } else { "Tài nguyên không cần duyệt" }) } else { None };
    let r = q(sqlx::query("INSERT INTO bk_bookings (resource_kind, resource_id, title, start_at, end_at, destination, pickup, passengers, participants_text, note, requester_id, department_id, \
        status, decided_by, decided_at, decision_note, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(&kind).bind(rid).bind(str_of(&d, "title")).bind(&start).bind(&end).bind(dest).bind(str_of(&d, "pickup")).bind(int_of(&d, "passengers"))
        .bind(str_of(&d, "participants_text")).bind(str_of(&d, "note")).bind(requester_id).bind(dept)
        .bind(if auto { "approved" } else { "pending" }).bind(if auto { Some(u.id) } else { None }).bind(if auto { Some(t.clone()) } else { None }).bind(note)
        .bind(u.id).bind(&t).bind(&t).execute(&mut *tx).await)?;
    let bid = r.last_insert_rowid();
    q(svc.set_participants(&mut tx, bid, &parts).await)?;
    q(sqlx::query("INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, 'create', ?, ?)").bind(bid).bind(u.id)
        .bind(format!("đăng ký {} {}{}", kind_label(&kind).to_lowercase(), resource.label(), if auto { " (tự động duyệt)" } else { "" })).bind(&t).execute(&mut *tx).await)?;
    q(tx.commit().await)?;
    q(svc.save_custom(bid, &custom).await)?;
    let files: Vec<i64> = b.get("file_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(to_i64).collect()).unwrap_or_default();
    for f in files {
        q(sqlx::query("UPDATE files SET entity = 'booking', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL").bind(bid).bind(f).bind(u.id).execute(&svc.db).await)?;
    }
    let (label, title) = (resource.label(), str_of(&d, "title").unwrap_or_default());
    let body_txt = Some(fmt_booking(&title, &start, &end));
    let klow = kind_label(&kind).to_lowercase();
    if auto {
        let mut to = vec![Some(requester_id), resource.driver_id];
        to.extend(parts.iter().copied().map(Some));
        svc.notify(&to, Note { typ: "booking.approved", title: format!("Lịch {klow} đã được xác nhận: {label}"), body: body_txt, bid, actor: Some(u.id) }).await;
    } else {
        let my_name = svc.name_of(Some(u.id)).await;
        let ap = svc.approver_ids(&resource).await;
        svc.notify(&ap, Note { typ: "booking.pending", title: format!("{my_name} đăng ký {klow}: {label}"), body: body_txt, bid, actor: Some(u.id) }).await;
    }
    let status = if auto { "approved" } else { "pending" };
    svc.notify_watchers(&kind, rid, &[Some(requester_id), resource.driver_id], Note { typ: "booking.watch", title: format!("Lượt đặt mới: {label}"), body: Some(fmt_booking(&title, &start, &end)), bid, actor: Some(u.id) }).await;
    svc.audit(u.id, "booking.create", "booking", Some(bid), &format!("Đặt {label}: {title}"), Some(&json!({"start_at": start, "end_at": end, "status": status}))).await;
    ok(json!({"id": bid, "status": if auto { "approved" } else { "pending" }}))
}

async fn booking_detail(Extension(svc): Svc, AuthUser(me): AuthUser, Path(id): Path<i64>) -> Out {
    let b = load(&svc, id).await?;
    let res = q(svc.get_resource(&b.resource_kind, b.resource_id).await)?;
    let involved = q(svc.is_involved(&me, &b).await)?;
    let is_approver = svc.is_approver_of(&me, res.as_ref());
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(list_sql());
    qb.push(" WHERE b.id = ").push_bind(b.id);
    let row = q(qb.build_query_as::<BookingList>().fetch_one(&svc.db).await)?;
    let mut out = serde_json::to_value(&row).unwrap_or(Value::Null);
    let participants = q(svc.participant_ids(b.id).await)?;
    #[derive(sqlx::FromRow, Serialize)]
    struct H { id: i64, booking_id: i64, user_id: Option<i64>, action: Option<String>, text: Option<String>, created_at: Option<String>, user_name: Option<String> }
    let history: Vec<H> = if involved {
        q(sqlx::query_as("SELECT h.id, h.booking_id, h.user_id, h.action, h.text, h.created_at, u.full_name AS user_name FROM bk_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.booking_id = ? ORDER BY h.id DESC")
            .bind(b.id).fetch_all(&svc.db).await)?
    } else { vec![] };
    let rules = q(svc.rules_of(&b.resource_kind, b.resource_id).await)?;
    let group_count: i64 = match &b.group_id { Some(g) => q(sqlx::query_scalar("SELECT COUNT(*) FROM bk_bookings WHERE group_id = ? AND deleted_at IS NULL").bind(g).fetch_one(&svc.db).await)?, None => 0 };
    let open = b.status == "pending" || b.status == "approved";
    let is_owner = b.requester_id == me.id || b.created_by == Some(me.id);
    let is_driver = res.as_ref().and_then(|r| r.driver_id) == Some(me.id);
    let t = now_str();
    let conflicts = if b.status == "pending" {
        let c = q(svc.conflicts(&b.resource_kind, b.resource_id, &b.start_at, &b.end_at, b.id).await)?;
        if c.any() { Some(svc.conflict_message(&me, &c).await) } else { None }
    } else { None };
    let (rb, pb, cb) = (svc.opt_name(b.returned_by).await, svc.opt_name(b.picked_up_by).await, svc.opt_name(b.cancelled_by).await);
    let soon = crate::meetings::fmt_dt(crate::meetings::local_now() + time::Duration::hours(2));
    let can_pickup = b.status == "approved" && b.picked_up_at.is_none() && (is_owner || is_driver || is_approver || participants.contains(&me.id)) && b.start_at <= soon;
    let can_return = b.status == "approved" && (is_owner || is_driver || is_approver) && (b.start_at <= t || b.picked_up_at.is_some());
    if let Value::Object(o) = &mut out {
        o.insert("resource".into(), match &res {
            Some(r) => { let mut v = res_json(r); if let Value::Object(m) = &mut v {
                m.insert("driver_user_name".into(), svc.opt_name(r.driver_id).await);
                m.insert("manager_name".into(), svc.opt_name(r.manager_id).await); } v }
            None => Value::Null });
        o.insert("kind_label".into(), json!(kind_label(&b.resource_kind)));
        o.insert("participants".into(), json!(participants));
        o.insert("history".into(), json!(history));
        o.insert("returned_by_name".into(), json!(rb));
        o.insert("picked_up_by_name".into(), json!(pb));
        o.insert("cancelled_by_name".into(), json!(cb));
        o.insert("rules".into(), json!({"max_per_month": rules.max_per_month, "max_hours": rules.max_hours.map(jnum), "buffer_min": rules.buffer_min}));
        o.insert("group_count".into(), json!(group_count));
        o.insert("conflicts".into(), json!(conflicts));
        o.insert("can".into(), json!({
            "involved": involved,
            "approve": b.status == "pending" && is_approver,
            "edit": (b.status == "pending" && (is_owner || is_approver)) || (b.status == "approved" && is_approver),
            "cancel": open && (is_approver || (is_owner && b.end_at > t)),
            "return": can_return,
            "edit_log": b.status == "completed" && is_approver,
            "pickup": can_pickup,
            "change_resource": open && b.picked_up_at.is_none() && (is_approver || (is_owner && b.end_at > t)),
            "group_cancel": b.group_id.is_some() && (is_owner || is_approver),
        }));
        // Tệp và trao đổi do bản Node phục vụ, Node chưa biết nhóm tài nguyên: báo giao diện ẩn hai khối đó.
        let group_only = res.as_ref().is_some_and(|r| r.group_manager_id == Some(me.id) && r.manager_id != Some(me.id))
            && !me.can(PERM_MANAGE) && !is_owner && !is_driver && !participants.contains(&me.id);
        if group_only {
            o["can"]["files"] = json!(false);
        }
    }
    ok(out)
}

async fn booking_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, axum::Json(body): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let b = load(&svc, id).await?;
    let res = q(svc.get_resource(&b.resource_kind, b.resource_id).await)?;
    let is_approver = svc.is_approver_of(&u, res.as_ref());
    let is_owner = b.requester_id == u.id || b.created_by == Some(u.id);
    if !((b.status == "pending" && (is_owner || is_approver)) || (b.status == "approved" && is_approver)) {
        return Err(into_resp(forbidden("Chỉ sửa được lượt đặt đang chờ duyệt (người đăng ký) hoặc do người quản lý tài nguyên sửa")));
    }
    check(&body, BOOKING_SCHEMA, true)?;
    let mut d = validate_booking(&body, true).map_err(|m| into_resp(bad(m)))?;
    d.retain(|(k, _)| *k != "requester_id" && *k != "resource_kind"); // đổi tài nguyên chỉ trong cùng loại
    let rid = int_of(&d, "resource_id").unwrap_or(b.resource_id);
    let target = if rid == b.resource_id { res.clone() } else { q(svc.get_resource(&b.resource_kind, rid).await)? }.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên")))?;
    if rid != b.resource_id && target.active == 0 {
        return Err(into_resp(bad("Tài nguyên đang tạm ngừng sử dụng")));
    }
    let (start, end) = (str_of(&d, "start_at").unwrap_or(b.start_at.clone()), str_of(&d, "end_at").unwrap_or(b.end_at.clone()));
    check_times(&start, &end).map_err(|m| into_resp(bad(m)))?;
    let parts = match participants_of(&body) { Some(p) => p, None => q(svc.participant_ids(b.id).await)? };
    check_seats(&b.resource_kind, target.seats, int_of(&d, "passengers").or(b.passengers), parts.iter().filter(|x| **x != b.requester_id).collect::<BTreeSet<_>>().len()).map_err(|m| into_resp(bad(m)))?;
    if start != b.start_at || end != b.end_at || rid != b.resource_id {
        if let Some(m) = q(svc.rule_problem(&target, &start, &end, b.requester_id, svc.is_approver_of(&u, Some(&target)), b.id).await)? {
            return Err(into_resp(bad(m)));
        }
    }
    if b.resource_kind == "vehicle" && matches!(val_of(&d, "destination"), Some(Val::Str(s)) if s.is_empty()) {
        return Err(into_resp(bad("Cần nhập điểm đến khi đặt xe")));
    }
    let custom = match body.get("custom") {
        Some(_) => Some(svc.custom_of(&b.resource_kind, &body).await?),
        None => None,
    };
    let back_to_pending = b.status == "approved" && !svc.is_approver_of(&u, Some(&target));
    let _lock = BOOK_LOCK.lock().await;
    let mut tx = q(svc.db.begin().await)?;
    let c = q(svc.conflicts(&b.resource_kind, rid, &start, &end, b.id).await)?;
    if c.any() {
        return Err(into_resp(conflict_err(svc.conflict_message(&u, &c).await)));
    }
    let mut extra = vec![("updated_at", Val::Str(now_str()))];
    if start != b.start_at || end != b.end_at { extra.push(("reminded_at", Val::Null)); }
    if back_to_pending { extra.extend([("status", Val::Str("pending".into())), ("decided_by", Val::Null), ("decided_at", Val::Null), ("decision_note", Val::Null)]); }
    {
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE bk_bookings SET ");
        for (i, (k, v)) in d.iter().chain(extra.iter()).enumerate() {
            if i > 0 { qb.push(", "); }
            qb.push(*k).push(" = ");
            bind_val(&mut qb, v);
        }
        qb.push(" WHERE id = ").push_bind(b.id);
        q(qb.build().execute(&mut *tx).await)?;
    }
    if body.get("participants").is_some() {
        let p: Vec<i64> = parts.iter().copied().filter(|x| *x != b.requester_id).collect();
        q(svc.set_participants(&mut tx, b.id, &p).await)?;
    }
    q(sqlx::query("INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, 'update', ?, ?)").bind(b.id).bind(u.id)
        .bind(format!("cập nhật lượt đặt: {}{}", describe_range(&start, &end), if rid != b.resource_id { format!(", đổi sang {}", target.label()) } else { String::new() }))
        .bind(now_str()).execute(&mut *tx).await)?;
    q(tx.commit().await)?;
    if let Some(v) = &custom {
        q(svc.save_custom(b.id, v).await)?;
    }
    if !is_owner {
        let my_name = svc.name_of(Some(u.id)).await;
        svc.notify(&[Some(b.requester_id)], Note { typ: "booking.updated", title: format!("{my_name} cập nhật lượt đặt: {}", b.title), body: Some(describe_range(&start, &end)), bid: b.id, actor: Some(u.id) }).await;
    }
    let data: Map<String, Value> = d.iter().map(|(k, v)| (k.to_string(), match v { Val::Null => Value::Null, Val::Int(n) => json!(n), Val::Str(s) => json!(s) })).collect();
    svc.audit(u.id, "booking.update", "booking", Some(b.id), &format!("Sửa lượt đặt: {}", b.title), Some(&Value::Object(data))).await;
    ok(json!({"ok": true}))
}

#[derive(Clone, Copy)]
enum Decide { Approve, Reject, Cancel }
async fn decide(svc: &BookingService, u: &User, id: i64, body: &Value, how: Decide) -> Out {
    let b = load(svc, id).await?;
    let res = q(svc.get_resource(&b.resource_kind, b.resource_id).await)?;
    let is_approver = svc.is_approver_of(u, res.as_ref());
    let is_owner = b.requester_id == u.id || b.created_by == Some(u.id);
    let t = now_str();
    match how {
        Decide::Approve | Decide::Reject => {
            if !is_approver {
                return Err(into_resp(forbidden(if matches!(how, Decide::Approve) { "Chỉ người quản lý tài nguyên được duyệt" } else { "Chỉ người quản lý tài nguyên được từ chối" })));
            }
            if b.status != "pending" {
                return Err(into_resp(bad("Lượt đặt không ở trạng thái chờ duyệt")));
            }
            let req = matches!(how, Decide::Reject);
            let rule = f("note", Ty::Str, if req { "Lý do từ chối" } else { "" }).max(2000.0);
            check(body, &[if req { rule.req() } else { rule }], false)?;
            let note = match get_str(body, "note", 2000, "Lý do từ chối", req).map_err(|m| into_resp(bad(m)))? { Some(Val::Str(s)) if !s.is_empty() => Some(s), _ => None };
            if req && note.is_none() {
                return Err(into_resp(bad("Lý do từ chối là bắt buộc")));
            }
            let _lock = BOOK_LOCK.lock().await;
            let mut tx = q(svc.db.begin().await)?;
            if !req {
                // Kiểm tra lại: cuộc họp có thể đã đặt phòng sau khi lượt đặt được đăng ký.
                let c = q(svc.conflicts(&b.resource_kind, b.resource_id, &b.start_at, &b.end_at, b.id).await)?;
                if c.any() {
                    return Err(into_resp(conflict_err(format!("{}. Không thể duyệt — hãy từ chối hoặc đổi thời gian.", svc.conflict_message(u, &c).await))));
                }
            }
            q(sqlx::query("UPDATE bk_bookings SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?")
                .bind(if req { "rejected" } else { "approved" }).bind(u.id).bind(&t).bind(&note).bind(&t).bind(b.id).execute(&mut *tx).await)?;
            q(sqlx::query("INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)").bind(b.id).bind(u.id)
                .bind(if req { "reject" } else { "approve" })
                .bind(if req { format!("từ chối: {}", note.clone().unwrap_or_default()) } else { format!("duyệt lượt đặt{}", note.as_ref().map(|n| format!(": {n}")).unwrap_or_default()) })
                .bind(&t).execute(&mut *tx).await)?;
            q(tx.commit().await)?;
            let label = res.as_ref().map(Resource::label).unwrap_or_default();
            if req {
                let why = note.unwrap_or_default();
                svc.notify(&[Some(b.requester_id), b.created_by], Note { typ: "booking.rejected", title: format!("Không duyệt lượt đặt: {}", b.title),
                    body: Some(format!("{label}, {}. Lý do: {why}", describe_range(&b.start_at, &b.end_at))), bid: b.id, actor: Some(u.id) }).await;
                svc.audit(u.id, "booking.reject", "booking", Some(b.id), &format!("Từ chối lượt đặt: {}", b.title), Some(&json!({"note": why}))).await;
            } else {
                let to = svc.parties(&b, res.as_ref()).await;
                let body = format!("{}{}", fmt_booking(&b.title, &b.start_at, &b.end_at), note.map(|n| format!(". {n}")).unwrap_or_default());
                svc.notify_watchers(&b.resource_kind, b.resource_id, &to, Note { typ: "booking.watch", title: format!("Đã duyệt lượt đặt: {label}"), body: Some(body.clone()), bid: b.id, actor: Some(u.id) }).await;
                svc.notify(&to, Note { typ: "booking.approved", title: format!("Đã duyệt lịch {}: {label}", kind_label(&b.resource_kind).to_lowercase()), body: Some(body), bid: b.id, actor: Some(u.id) }).await;
                svc.audit(u.id, "booking.approve", "booking", Some(b.id), &format!("Duyệt lượt đặt: {}", b.title), None).await;
            }
        }
        Decide::Cancel => {
            if b.status != "pending" && b.status != "approved" {
                return Err(into_resp(bad("Lượt đặt đã kết thúc hoặc đã hủy")));
            }
            if !is_approver && !(is_owner && b.end_at > t) {
                return Err(into_resp(forbidden("Chỉ người đăng ký (trước khi kết thúc) hoặc người quản lý tài nguyên được hủy")));
            }
            check(body, &[f("reason", Ty::Str, "Lý do hủy").req().max(2000.0)], false)?;
            let reason = match get_str(body, "reason", 2000, "Lý do hủy", true).map_err(|m| into_resp(bad(m)))? { Some(Val::Str(s)) if !s.is_empty() => s, _ => return Err(into_resp(bad("Lý do hủy là bắt buộc"))) };
            q(sqlx::query("UPDATE bk_bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?").bind(u.id).bind(&t).bind(&reason).bind(&t).bind(b.id).execute(&svc.db).await)?;
            svc.hist(b.id, u.id, "cancel", &format!("hủy lượt đặt: {reason}")).await;
            let approvers = match &res { Some(r) => svc.approver_ids(r).await, None => vec![] };
            let to = if b.status == "approved" {
                let mut to = svc.parties(&b, res.as_ref()).await;
                if is_owner { to.extend(approvers); }
                to
            } else if is_owner { approvers } else { vec![Some(b.requester_id), b.created_by] };
            let my_name = svc.name_of(Some(u.id)).await;
            let label = res.as_ref().map(Resource::label).unwrap_or_default();
            svc.notify_watchers(&b.resource_kind, b.resource_id, &to, Note { typ: "booking.watch", title: format!("Hủy lượt đặt: {label}"), body: Some(describe_range(&b.start_at, &b.end_at)), bid: b.id, actor: Some(u.id) }).await;
            svc.notify(&to, Note { typ: "booking.cancelled", title: format!("{my_name} đã hủy lượt đặt: {}", b.title),
                body: Some(format!("{label}, {}. Lý do: {reason}", describe_range(&b.start_at, &b.end_at))), bid: b.id, actor: Some(u.id) }).await;
            svc.audit(u.id, "booking.cancel", "booking", Some(b.id), &format!("Hủy lượt đặt: {}", b.title), Some(&json!({"reason": reason}))).await;
        }
    }
    ok(json!({"ok": true}))
}
async fn approve(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide(&svc, &u, id, &body.map(|b| b.0).unwrap_or(json!({})), Decide::Approve).await
}
async fn reject(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide(&svc, &u, id, &body.map(|b| b.0).unwrap_or(json!({})), Decide::Reject).await
}
async fn cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide(&svc, &u, id, &body.map(|b| b.0).unwrap_or(json!({})), Decide::Cancel).await
}

struct ReturnData { km_start: Option<i64>, km_end: Option<i64>, returned_at: Option<String>, note: Option<String>, fuel_start_pct: Option<i64>, fuel_end_pct: Option<i64>, fuel_liters: Option<f64>, fuel_cost: Option<i64> }
fn parse_return(b: &Value) -> Result<ReturnData, String> {
    let opt_int = |k: &str, lo: i64, hi: i64, label: &str| -> Result<Option<i64>, String> {
        match get_int(b, k, label)? {
            Some(Val::Int(n)) if n < lo || n > hi => Err(format!("{label} phải từ {lo} đến {hi}")),
            Some(Val::Int(n)) => Ok(Some(n)),
            _ => Ok(None),
        }
    };
    let liters = match b.get("fuel_liters") {
        None | Some(Value::Null) => None,
        Some(v) => Some(v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())).filter(|f| (0.0..=10000.0).contains(f)).ok_or("Số lít nhiên liệu đổ thêm không hợp lệ")?),
    };
    Ok(ReturnData {
        km_start: opt_int("km_start", 0, 9_999_999, "Số km đầu")?, km_end: opt_int("km_end", 0, 9_999_999, "Số km cuối")?,
        returned_at: match get_dt(b, "returned_at", "Thời gian trả", false)? { Some(Val::Str(s)) => Some(s), _ => None },
        note: match get_str(b, "note", 2000, "Ghi chú", false)? { Some(Val::Str(s)) if !s.is_empty() => Some(s), _ => None },
        fuel_start_pct: opt_int("fuel_start_pct", 0, 100, "Mức nhiên liệu khi nhận (%)")?, fuel_end_pct: opt_int("fuel_end_pct", 0, 100, "Mức nhiên liệu khi trả (%)")?,
        fuel_liters: liters, fuel_cost: opt_int("fuel_cost", 0, 1_000_000_000, "Chi phí nhiên liệu (đồng)")?,
    })
}
async fn do_return(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, axum::Json(body): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let b = load(&svc, id).await?;
    let res = q(svc.get_resource(&b.resource_kind, b.resource_id).await)?;
    let is_approver = svc.is_approver_of(&u, res.as_ref());
    let is_owner = b.requester_id == u.id || b.created_by == Some(u.id);
    let is_driver = res.as_ref().and_then(|r| r.driver_id) == Some(u.id);
    if b.status != "approved" {
        return Err(into_resp(bad("Chỉ ghi nhận trả với lượt đặt đã duyệt")));
    }
    if !is_owner && !is_driver && !is_approver {
        return Err(into_resp(forbidden("Chỉ người đăng ký, lái xe hoặc người quản lý tài nguyên được ghi nhận trả")));
    }
    let t = now_str();
    if b.start_at > t && b.picked_up_at.is_none() {
        return Err(into_resp(bad("Chưa đến thời gian sử dụng")));
    }
    check(&body, RETURN_SCHEMA, false)?;
    let mut d = parse_return(&body).map_err(|m| into_resp(bad(m)))?;
    if d.km_start.is_none() { d.km_start = b.km_start; } // đã ghi khi nhận xe
    check_km(&b.resource_kind, d.km_start, d.km_end).map_err(|m| into_resp(bad(m)))?;
    let car = b.resource_kind == "vehicle";
    let mut tx = q(svc.db.begin().await)?;
    q(sqlx::query("UPDATE bk_bookings SET status = 'completed', km_start = ?, km_end = ?, returned_at = ?, return_note = ?, returned_by = ?, updated_at = ?, \
        fuel_start_pct = ?, fuel_end_pct = ?, fuel_liters = ?, fuel_cost = ?, picked_up_at = ? WHERE id = ?")
        .bind(if car { d.km_start } else { None }).bind(if car { d.km_end } else { None }).bind(d.returned_at.clone().unwrap_or(t.clone())).bind(&d.note).bind(u.id).bind(&t)
        .bind(if car { d.fuel_start_pct.or(b.fuel_start_pct) } else { None }).bind(if car { d.fuel_end_pct } else { None })
        .bind(if car { d.fuel_liters } else { None }).bind(if car { d.fuel_cost } else { None })
        .bind(b.picked_up_at.clone().unwrap_or(if b.start_at <= t { b.start_at.clone() } else { t.clone() })).bind(b.id).execute(&mut *tx).await)?;
    if car {
        if let (Some(r), Some(ke)) = (&res, d.km_end) {
            if r.odometer.unwrap_or(0) < ke {
                q(sqlx::query("UPDATE bk_resources SET odometer = ?, updated_at = ? WHERE id = ?").bind(ke).bind(&t).bind(r.id).execute(&mut *tx).await)?;
            }
        }
    }
    let text = if car {
        format!("trả xe, km {} – {} ({} km){}", d.km_start.unwrap_or(0), d.km_end.unwrap_or(0), d.km_end.unwrap_or(0) - d.km_start.unwrap_or(0), d.note.as_ref().map(|n| format!(": {n}")).unwrap_or_default())
    } else {
        format!("ghi nhận đã trả{}", d.note.as_ref().map(|n| format!(": {n}")).unwrap_or_default())
    };
    q(sqlx::query("INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, 'return', ?, ?)").bind(b.id).bind(u.id).bind(text).bind(&t).execute(&mut *tx).await)?;
    q(tx.commit().await)?;
    if !is_approver {
        if let Some(r) = &res {
            let my_name = svc.name_of(Some(u.id)).await;
            let ap = svc.approver_ids(r).await;
            svc.notify(&ap, Note { typ: "booking.returned", title: format!("{my_name} đã trả {}: {}", kind_label(&b.resource_kind).to_lowercase(), r.label()), body: d.note.clone(), bid: b.id, actor: Some(u.id) }).await;
        }
    }
    svc.audit(u.id, "booking.return", "booking", Some(b.id), &format!("Trả tài nguyên: {}", b.title), Some(&body)).await;
    ok(json!({"ok": true}))
}
async fn edit_log(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, axum::Json(body): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let b = load(&svc, id).await?;
    let res = q(svc.get_resource(&b.resource_kind, b.resource_id).await)?;
    if !svc.is_approver_of(&u, res.as_ref()) {
        return Err(into_resp(forbidden("Chỉ người quản lý tài nguyên được sửa nhật ký")));
    }
    if b.status != "completed" {
        return Err(into_resp(bad("Lượt đặt chưa ghi nhận trả")));
    }
    check(&body, RETURN_SCHEMA, false)?;
    let d = parse_return(&body).map_err(|m| into_resp(bad(m)))?;
    check_km(&b.resource_kind, d.km_start, d.km_end).map_err(|m| into_resp(bad(m)))?;
    let d_km = (d.km_start.unwrap_or(0), d.km_end.unwrap_or(0));
    let car = b.resource_kind == "vehicle";
    q(sqlx::query("UPDATE bk_bookings SET km_start = ?, km_end = ?, returned_at = ?, return_note = ?, updated_at = ?, fuel_start_pct = ?, fuel_end_pct = ?, fuel_liters = ?, fuel_cost = ? WHERE id = ?")
        .bind(if car { d.km_start } else { None }).bind(if car { d.km_end } else { None }).bind(d.returned_at.or(b.returned_at.clone())).bind(d.note.or(b.return_note.clone())).bind(now_str())
        .bind(if car { d.fuel_start_pct.or(b.fuel_start_pct) } else { None }).bind(if car { d.fuel_end_pct.or(b.fuel_end_pct) } else { None })
        .bind(if car { d.fuel_liters.or(b.fuel_liters) } else { None }).bind(if car { d.fuel_cost.or(b.fuel_cost) } else { None }).bind(b.id).execute(&svc.db).await)?;
    let text = if car { format!("sửa nhật ký xe: km {} – {}", d_km.0, d_km.1) } else { "sửa ghi chú trả".to_string() };
    svc.hist(b.id, u.id, "log", &text).await;
    svc.audit(u.id, "booking.log", "booking", Some(b.id), &format!("Sửa nhật ký: {}", b.title), Some(&body)).await;
    ok(json!({"ok": true}))
}

// ---- Báo cáo sử dụng theo tháng
#[derive(serde::Deserialize, Default)]
struct RepQ {
    month: Option<String>,
    kind: Option<String>,
    format: Option<String>,
    detail: Option<String>,
}
/// Ô CSV khớp `sendCsv` của Node (chống chèn công thức, trừ số thuần; bọc nháy cả khi có `;`).
fn csv_cell_node(v: &str) -> String {
    let numeric = |x: &str| {
        let x = x.strip_prefix('-').unwrap_or(x);
        x.splitn(2, ['.', ',']).all(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()))
    };
    let mut s = v.to_string();
    if s.starts_with(['=', '+', '-', '@', '\t', '\r']) && !numeric(&s) {
        s.insert(0, '\'');
    }
    if s.contains([',', '"', '\n', '\r', ';']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
}
fn export(format: &str, base: &str, headers: &[&str], rows: Vec<Vec<String>>) -> Out {
    use axum::http::header;
    let (name, ctype, body) = if format == "xlsx" {
        let buf = crate::docgen::xlsx_bytes(&base.chars().take(31).collect::<String>(), headers, &rows).map_err(|e| {
            tracing::error!("booking: xuất xlsx lỗi: {e}");
            into_resp((axum::http::StatusCode::INTERNAL_SERVER_ERROR, "Không xuất được tệp".into()))
        })?;
        (format!("{base}.xlsx"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buf)
    } else {
        let line = |r: Vec<&str>| r.iter().map(|c| csv_cell_node(c)).collect::<Vec<_>>().join(",");
        let mut lines = vec![line(headers.to_vec())];
        lines.extend(rows.iter().map(|r| line(r.iter().map(String::as_str).collect())));
        (format!("{base}.csv"), "text/csv; charset=utf-8", format!("\u{feff}{}", lines.join("\r\n")).into_bytes())
    };
    Ok(([(header::CONTENT_TYPE, ctype.to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{name}"))], body).into_response())
}
fn cell(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        v => v.to_string(),
    }
}
async fn report(Extension(svc): Svc, AuthUser(u): AuthUser, Query(p): Query<RepQ>) -> Out {
    need_perm(&u, PERM_MANAGE)?;
    let month = match p.month.as_deref() { Some(m) if m.len() == 7 && m.as_bytes()[4] == b'-' && m[..4].parse::<i32>().is_ok() && m[5..].parse::<u8>().map_or(false, |x| (1..=12).contains(&x)) => m.to_string(), _ => today_str()[..7].to_string() };
    let (y, m): (i32, u8) = (month[..4].parse().unwrap_or(2026), month[5..].parse().unwrap_or(1));
    let next = if m == 12 { format!("{}-01", y + 1) } else { format!("{y}-{:02}", m + 1) };
    let (lo, hi) = (format!("{month}-01 00:00:00"), format!("{next}-01 00:00:00"));
    let has_rooms = svc.has_table("mt_rooms").await;
    let kinds: Vec<&str> = match p.kind.as_deref().filter(|k| KINDS.iter().any(|(c, _)| c == k)) {
        Some(k) => vec![KINDS.iter().find(|(c, _)| *c == k).unwrap().0],
        None => KINDS.iter().map(|(c, _)| *c).filter(|c| *c != "room" || has_rooms).collect(),
    };
    #[derive(sqlx::FromRow)]
    struct Bk { start_at: String, end_at: String, status: String, km_start: Option<i64>, km_end: Option<i64>, requester_id: i64, fuel_liters: Option<f64>, fuel_cost: Option<i64> }
    let now = now_str();
    let mut rows = vec![];
    for k in kinds {
        for x in q(svc.list_resources(Some(k), false).await)? {
            let bs: Vec<Bk> = q(sqlx::query_as("SELECT start_at, end_at, status, km_start, km_end, requester_id, fuel_liters, fuel_cost FROM bk_bookings WHERE deleted_at IS NULL AND resource_kind = ? AND resource_id = ? \
                AND status IN ('approved','completed') AND start_at >= ? AND start_at < ?").bind(k).bind(x.id).bind(&lo).bind(&hi).fetch_all(&svc.db).await)?;
            let meetings: Vec<(String, String)> = if k == "room" && svc.has_table("mt_meetings").await {
                q(sqlx::query_as("SELECT start_at, end_at FROM mt_meetings WHERE deleted_at IS NULL AND status <> 'cancelled' AND room_id = ? AND start_at >= ? AND start_at < ?").bind(x.id).bind(&lo).bind(&hi).fetch_all(&svc.db).await)?
            } else { vec![] };
            if x.active == 0 && bs.is_empty() && meetings.is_empty() { continue; }
            let r1 = |f: f64| (f * 10.0).round() / 10.0;
            let hours: f64 = bs.iter().map(|b| hours_between(&b.start_at, &b.end_at)).sum();
            let km: i64 = bs.iter().filter_map(|b| b.km_end.zip(b.km_start).map(|(e, s)| e - s)).sum();
            let mh: f64 = meetings.iter().map(|(s, e)| hours_between(s, e)).sum();
            let users = bs.iter().map(|b| b.requester_id).collect::<BTreeSet<_>>().len();
            let car = k == "vehicle";
            rows.push(json!({"kind": k, "kind_label": kind_label(k), "resource_id": x.id, "name": x.label(),
                "code": x.code.clone().filter(|c| !c.is_empty()).or(x.plate_no.clone()).unwrap_or_default(),
                "count": bs.len(), "completed": bs.iter().filter(|b| b.status == "completed").count(), "hours": jnum(r1(hours)),
                "km": if car { json!(km) } else { Value::Null }, "users": users,
                "meetings": if k == "room" { json!(meetings.len()) } else { Value::Null }, "meeting_hours": if k == "room" { jnum(r1(mh)) } else { Value::Null },
                "not_returned": if k != "room" { json!(bs.iter().filter(|b| b.status == "approved" && b.end_at < now).count()) } else { Value::Null },
                "fuel_liters": if car { jnum(r1(bs.iter().map(|b| b.fuel_liters.unwrap_or(0.0)).sum())) } else { Value::Null },
                "fuel_cost": if car { json!(bs.iter().map(|b| b.fuel_cost.unwrap_or(0)).sum::<i64>()) } else { Value::Null }}));
        }
    }
    if let Some(fmt @ ("csv" | "xlsx")) = p.format.as_deref() {
        if p.detail.as_deref() == Some("1") {
            return report_detail(&svc, fmt, &month, &lo, &hi, p.kind.as_deref()).await;
        }
        let keys = ["kind_label", "name", "code", "count", "completed", "hours", "km", "fuel_liters", "fuel_cost", "users", "not_returned", "meetings", "meeting_hours"];
        let out: Vec<Vec<String>> = rows.iter().map(|r| keys.iter().map(|k| cell(&r[*k])).collect()).collect();
        return export(fmt, &format!("bao-cao-su-dung-tai-nguyen-{month}"), &["Loại", "Tài nguyên", "Mã, biển số", "Số lượt đặt", "Đã hoàn thành", "Số giờ sử dụng", "Số km",
            "Số lít nhiên liệu", "Chi phí nhiên liệu (đồng)", "Số người sử dụng", "Chưa ghi nhận trả", "Cuộc họp đặt phòng", "Số giờ họp"], out);
    }
    let total = |k: &str| rows.iter().map(|r| r[k].as_f64().unwrap_or(0.0)).sum::<f64>();
    ok(json!({"month": month, "rows": rows, "totals": {"count": jnum(total("count")), "hours": jnum((total("hours") * 10.0).round() / 10.0), "km": jnum(total("km")),
        "meetings": jnum(total("meetings")), "fuel_liters": jnum((total("fuel_liters") * 10.0).round() / 10.0), "fuel_cost": jnum(total("fuel_cost"))}}))
}
/// Nhật ký chi tiết từng lượt trong tháng (`report?format=…&detail=1`).
async fn report_detail(svc: &BookingService, fmt: &str, month: &str, lo: &str, hi: &str, kind: Option<&str>) -> Out {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(list_sql());
    qb.push(" WHERE b.deleted_at IS NULL AND b.status IN ('approved','completed') AND b.start_at >= ").push_bind(lo.to_string()).push(" AND b.start_at < ").push_bind(hi.to_string());
    if let Some(k) = kind.filter(|k| KINDS.iter().any(|(c, _)| c == k)) {
        qb.push(" AND b.resource_kind = ").push_bind(k.to_string());
    }
    qb.push(" ORDER BY b.resource_kind, b.resource_id, b.start_at");
    let mut out = vec![];
    for r in q(qb.build_query_as::<BookingList>().fetch_all(&svc.db).await)? {
        let b = &r.b;
        let label = svc.res_of(b).await?.map_or("(đã xóa)".to_string(), |x| x.label());
        let s = |v: &Option<String>| v.clone().unwrap_or_default();
        let n = |v: Option<i64>| v.map(|x| x.to_string()).unwrap_or_default();
        out.push(vec![kind_label(&b.resource_kind).to_string(), label, b.title.clone(), b.start_at.clone(), b.end_at.clone(),
            jnum((hours_between(&b.start_at, &b.end_at) * 10.0).round() / 10.0).to_string(), s(&r.requester_name), s(&r.department_name), s(&b.destination),
            n(b.km_start), n(b.km_end), n(b.km_end.zip(b.km_start).map(|(e, s)| e - s)), s(&b.picked_up_at), n(b.fuel_start_pct), n(b.fuel_end_pct),
            b.fuel_liters.map(|x| jnum(x).to_string()).unwrap_or_default(), n(b.fuel_cost), status_label(&b.status).to_string(), s(&b.return_note)]);
    }
    export(fmt, &format!("nhat-ky-su-dung-tai-nguyen-{month}"), &["Loại", "Tài nguyên", "Mục đích", "Bắt đầu", "Kết thúc", "Số giờ", "Người sử dụng", "Phòng", "Điểm đến",
        "Km đầu", "Km cuối", "Số km", "Nhận lúc", "Nhiên liệu khi nhận (%)", "Nhiên liệu khi trả (%)", "Số lít đổ thêm", "Chi phí nhiên liệu (đồng)", "Trạng thái", "Ghi chú khi trả"], out)
}

// ═════════════════════════════ ĐỢT 3 (port `ext.js`): quy định, đặt lặp/nhiều tài nguyên, nhóm, đổi, nhận ═════
/// Khóa tuần tự hóa "kiểm trùng → ghi" trong tiến trình (giao dịch SQLite deferred không tự chặn đọc).
static BOOK_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
const MAX_OCC: usize = 120;
const WD_NAMES: [&str; 7] = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

/// Số JSON như JS: số nguyên không kèm `.0`.
fn jnum(f: f64) -> Value {
    if f.fract() == 0.0 && f.abs() < 9e15 { json!(f as i64) } else { json!(f) }
}
/// Số làm tròn 1 chữ số, hiển thị kiểu Việt (dấu phẩy).
fn vn1(f: f64) -> String {
    fmt_num((f * 10.0).round() / 10.0)
}
fn bad_r(m: impl Into<String>) -> axum::response::Response {
    into_resp(bad(m))
}
/// Kiểm một số theo lược đồ Node (`type: int|number, min, max`); thiếu/rỗng ⇒ None.
fn vnum(b: &Value, k: &str, label: &str, min: f64, max: f64, int: bool) -> Result<Option<f64>, String> {
    let n = match b.get(k) {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::String(s)) if s.is_empty() => return Ok(None),
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
        Some(Value::Bool(x)) => Some(*x as i64 as f64),
        Some(_) => None,
    };
    let kind = if int { "số nguyên" } else { "số" };
    let Some(n) = n.filter(|x| x.is_finite() && (!int || x.fract() == 0.0)) else { return Err(format!("{label} phải là {kind}")) };
    if n < min {
        return Err(format!("{label} tối thiểu {min}"));
    }
    if n > max {
        return Err(format!("{label} tối đa {max}"));
    }
    Ok(Some(n))
}
/// Chuỗi tùy chọn theo lược đồ: cắt trắng, giới hạn độ dài; rỗng ⇒ None.
fn vtext(b: &Value, k: &str, max: usize, label: &str) -> Result<Option<String>, String> {
    Ok(match get_str(b, k, max, label, false)? {
        Some(Val::Str(s)) if !s.is_empty() => Some(s),
        _ => None,
    })
}
fn vreq(b: &Value, k: &str, max: usize, label: &str) -> Result<String, String> {
    vtext(b, k, max, label)?.ok_or_else(|| format!("{label} là bắt buộc"))
}

// ── Kiểm dữ liệu theo lược đồ (khớp `validate` của Node: lỗi kèm `details` theo từng trường) ──
#[derive(Clone, Copy)]
enum Ty { Str, Int, Num, Bool, Dt, List, Json, Enum(&'static [&'static str]) }
#[derive(Clone, Copy)]
struct F { key: &'static str, ty: Ty, req: bool, min: Option<f64>, max: Option<f64>, label: &'static str }
const fn f(key: &'static str, ty: Ty, label: &'static str) -> F {
    F { key, ty, req: false, min: None, max: None, label }
}
impl F {
    const fn req(mut self) -> F { self.req = true; self }
    const fn max(mut self, x: f64) -> F { self.max = Some(x); self }
    const fn range(mut self, a: f64, b: f64) -> F { self.min = Some(a); self.max = Some(b); self }
}
fn field_error(r: &F, v: &Value) -> Option<String> {
    let l = if r.label.is_empty() { r.key } else { r.label };
    let required = || Some(format!("{l} là bắt buộc"));
    if v.is_null() || (v.as_str() == Some("") && !matches!(r.ty, Ty::Str)) {
        return if r.req { required() } else { None };
    }
    match r.ty {
        Ty::Str => {
            let s = v.as_str().map_or_else(|| v.to_string(), |s| s.trim().to_string());
            if r.req && s.is_empty() {
                return required();
            }
            r.max.filter(|m| s.chars().count() as f64 > *m).map(|m| format!("{l} tối đa {m} ký tự"))
        }
        Ty::Int | Ty::Num => {
            let int = matches!(r.ty, Ty::Int);
            let n = match v {
                Value::Number(n) => n.as_f64(),
                Value::String(s) => s.trim().parse().ok(),
                Value::Bool(x) => Some(*x as i64 as f64),
                _ => None,
            };
            let Some(n) = n.filter(|x: &f64| x.is_finite() && (!int || x.fract() == 0.0)) else {
                return Some(format!("{l} phải là {}", if int { "số nguyên" } else { "số" }));
            };
            if let Some(m) = r.min.filter(|m| n < *m) {
                return Some(format!("{l} tối thiểu {m}"));
            }
            r.max.filter(|m| n > *m).map(|m| format!("{l} tối đa {m}"))
        }
        Ty::Dt => {
            let s = v.as_str().map_or_else(|| v.to_string(), str::to_string);
            crate::meetings::norm_datetime(&s).err()
        }
        Ty::List => (!v.is_array()).then(|| format!("{l} phải là danh sách")),
        Ty::Json => v.as_str().filter(|s| serde_json::from_str::<Value>(s).is_err()).map(|_| format!("{l} không hợp lệ")),
        Ty::Enum(values) => (!v.as_str().is_some_and(|s| values.contains(&s))).then(|| format!("{l} không hợp lệ")),
        Ty::Bool => None,
    }
}
fn check(body: &Value, schema: &[F], partial: bool) -> Result<(), axum::response::Response> {
    let mut first = None;
    let mut details = Map::new();
    for r in schema {
        let err = match body.get(r.key) {
            Some(v) => field_error(r, v),
            None if r.req && !partial => Some(format!("{} là bắt buộc", if r.label.is_empty() { r.key } else { r.label })),
            None => None,
        };
        if let Some(e) = err {
            first.get_or_insert_with(|| e.clone());
            details.insert(r.key.into(), json!(e));
        }
    }
    match first {
        None => Ok(()),
        Some(e) => Err((axum::http::StatusCode::BAD_REQUEST, axum::Json(json!({"error": e, "details": details}))).into_response()),
    }
}
const RESOURCE_SCHEMA: &[F] = &[
    f("kind", Ty::Enum(&["vehicle", "equipment"]), "Loại tài nguyên").req(), f("name", Ty::Str, "Tên tài nguyên").req().max(200.0),
    f("code", Ty::Str, "Mã").max(40.0), f("plate_no", Ty::Str, "Biển số").max(20.0), f("seats", Ty::Int, "Số chỗ").range(1.0, 100.0),
    f("driver_id", Ty::Int, "Lái xe"), f("driver_name", Ty::Str, "Lái xe (ngoài danh sách)").max(120.0), f("category", Ty::Str, "Loại thiết bị").max(100.0),
    f("location", Ty::Str, "Nơi để").max(200.0), f("description", Ty::Str, "Mô tả").max(2000.0), f("asset_code", Ty::Str, "Mã tài sản").max(60.0),
    f("manager_id", Ty::Int, "Người quản lý"), f("require_approval", Ty::Bool, ""), f("odometer", Ty::Int, "Số km hiện tại").range(0.0, 9_999_999.0),
    f("active", Ty::Bool, ""), f("sort_order", Ty::Int, ""),
];
const BOOKING_SCHEMA: &[F] = &[
    f("resource_kind", Ty::Enum(&["vehicle", "equipment", "room"]), "Loại tài nguyên").req(), f("resource_id", Ty::Int, "Tài nguyên").req(),
    f("title", Ty::Str, "Mục đích sử dụng").req().max(300.0), f("start_at", Ty::Dt, "Thời gian bắt đầu").req(), f("end_at", Ty::Dt, "Thời gian kết thúc").req(),
    f("destination", Ty::Str, "Điểm đến").max(300.0), f("pickup", Ty::Str, "Điểm đón").max(300.0), f("passengers", Ty::Int, "Số người").range(1.0, 100.0),
    f("participants", Ty::List, "Người tham gia, đi cùng"), f("participants_text", Ty::Str, "Khách, người ngoài cơ quan").max(1000.0),
    f("note", Ty::Str, "Ghi chú").max(3000.0), f("requester_id", Ty::Int, "Người sử dụng"),
];
const BATCH_SCHEMA: &[F] = &[
    f("resources", Ty::List, "Tài nguyên").req(), f("title", Ty::Str, "Mục đích sử dụng").req().max(300.0),
    f("start_at", Ty::Dt, "Thời gian bắt đầu").req(), f("end_at", Ty::Dt, "Thời gian kết thúc").req(), f("repeat", Ty::Json, "Lặp lại"),
    f("destination", Ty::Str, "").max(300.0), f("pickup", Ty::Str, "").max(300.0), f("passengers", Ty::Int, "").range(1.0, 100.0),
    f("participants", Ty::List, ""), f("participants_text", Ty::Str, "").max(1000.0), f("note", Ty::Str, "").max(3000.0),
    f("requester_id", Ty::Int, ""), f("skip_conflicts", Ty::Bool, ""),
];
const RETURN_SCHEMA: &[F] = &[
    f("fuel_end_pct", Ty::Int, "Mức nhiên liệu khi trả (%)").range(0.0, 100.0), f("fuel_liters", Ty::Num, "Số lít nhiên liệu đổ thêm").range(0.0, 10000.0),
    f("fuel_cost", Ty::Int, "Chi phí nhiên liệu (đồng)").range(0.0, 1_000_000_000.0), f("fuel_start_pct", Ty::Int, "Mức nhiên liệu khi nhận (%)").range(0.0, 100.0),
    f("km_start", Ty::Int, "Số km đầu").range(0.0, 9_999_999.0), f("km_end", Ty::Int, "Số km cuối").range(0.0, 9_999_999.0),
    f("returned_at", Ty::Dt, "Thời gian trả"), f("note", Ty::Str, "Ghi chú").max(2000.0),
];

// ── Thông báo, nhật ký (best-effort, không chặn nghiệp vụ) ───────────────────────────────────
struct Note<'a> {
    typ: &'a str,
    title: String,
    body: Option<String>,
    bid: i64,
    actor: Option<i64>,
}
impl BookingService {
    async fn notify(&self, to: &[Option<i64>], n: Note<'_>) {
        let mut seen = BTreeSet::new();
        let action = [".pending", ".remind", ".returned"].iter().any(|s| n.typ.ends_with(s)) as i64;
        for uid in to.iter().flatten().copied() {
            if uid == 0 || Some(uid) == n.actor || !seen.insert(uid) {
                continue;
            }
            let title: String = n.title.chars().take(300).collect();
            let body: Option<String> = n.body.as_ref().map(|b| b.chars().take(1000).collect());
            let r = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, 'booking', ?, ?, 0, ?, ?)")
                .bind(uid).bind(n.typ).bind(title).bind(body).bind(format!("/booking/{}", n.bid)).bind(n.bid).bind(n.actor).bind(now_str()).bind(action)
                .execute(&self.db).await;
            if let Err(e) = r {
                tracing::error!("booking: gửi thông báo lỗi: {e}");
            }
        }
    }
    async fn audit(&self, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<&Value>) {
        let s: String = summary.chars().take(500).collect();
        let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(uid).bind(action).bind(entity).bind(id).bind(s).bind(data.map(|d| d.to_string().chars().take(20000).collect::<String>())).bind(now_str())
            .execute(&self.db).await;
        if let Err(e) = r {
            tracing::error!("booking: ghi nhật ký lỗi: {e}");
        }
    }
    /// Người duyệt của tài nguyên: người được giao riêng, hoặc những người có `booking.manage`.
    async fn approver_ids(&self, res: &Resource) -> Vec<Option<i64>> {
        let mut own: Vec<Option<i64>> = [res.manager_id, res.group_manager_id].into_iter().flatten().map(Some).collect();
        own.dedup();
        if !own.is_empty() {
            return own;
        }
        for sql in [
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'",
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE (rp.perm_code = ? OR rp.perm_code = '*') AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'",
        ] {
            let ids: Vec<i64> = sqlx::query_scalar(sql).bind(PERM_MANAGE).fetch_all(&self.db).await.unwrap_or_default();
            if !ids.is_empty() {
                return ids.into_iter().map(Some).collect();
            }
        }
        vec![]
    }
    async fn res_of(&self, b: &BookingRow) -> Result<Option<Resource>, axum::response::Response> {
        q(self.get_resource(&b.resource_kind, b.resource_id).await)
    }
    /// Người đăng ký, người tạo, lái xe, người đi cùng.
    async fn parties(&self, b: &BookingRow, res: Option<&Resource>) -> Vec<Option<i64>> {
        let mut v = vec![Some(b.requester_id), b.created_by, res.and_then(|r| r.driver_id)];
        v.extend(self.participant_ids(b.id).await.unwrap_or_default().into_iter().map(Some));
        v
    }
}
fn fmt_booking(title: &str, start: &str, end: &str) -> String {
    format!("{title} ({})", describe_range(start, end))
}

// ── Quy định theo tài nguyên ─────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow, Serialize)]
struct RuleRow {
    kind: String,
    resource_id: i64,
    max_per_month: Option<i64>,
    #[serde(serialize_with = "ser_opt_num")]
    max_hours: Option<f64>,
    buffer_min: Option<i64>,
    updated_by: Option<i64>,
    updated_at: Option<String>,
}
fn ser_opt_num<S: serde::Serializer>(v: &Option<f64>, s: S) -> Result<S::Ok, S::Error> {
    v.map(jnum).unwrap_or(Value::Null).serialize(s)
}
async fn rules_list(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let rows: Vec<RuleRow> = q(sqlx::query_as("SELECT kind, resource_id, max_per_month, max_hours, buffer_min, updated_by, updated_at FROM bk_resource_rules ORDER BY kind, resource_id").fetch_all(&svc.db).await)?;
    ok(json!(rows))
}
/// Đường dẫn Node `/resources/:kind/:rid/rules` (đoạn đầu dùng chung tên tham số với `/resources/{rid}`).
async fn rules_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path((kind, rid)): Path<(String, String)>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !KINDS.iter().any(|(c, _)| *c == kind) {
        return Err(into_resp(not_found("Loại tài nguyên không hợp lệ")));
    }
    let res = q(svc.get_resource(&kind, rid.parse().unwrap_or(0)).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên")))?;
    if !svc.is_approver_of(&u, Some(&res)) {
        return Err(into_resp(forbidden("Chỉ người quản lý tài nguyên được đặt quy định")));
    }
    check(&b, &[f("max_per_month", Ty::Int, "Số lượt tối đa mỗi tháng").range(1.0, 1000.0), f("max_hours", Ty::Num, "Số giờ tối đa mỗi lượt").range(0.25, 744.0),
        f("buffer_min", Ty::Int, "Khoảng đệm (phút)").range(0.0, 1440.0)], false)?;
    let mpm = vnum(&b, "max_per_month", "Số lượt tối đa mỗi tháng", 1.0, 1000.0, true).map_err(bad_r)?.map(|x| x as i64);
    let mh = vnum(&b, "max_hours", "Số giờ tối đa mỗi lượt", 0.25, 744.0, false).map_err(bad_r)?;
    let buf = vnum(&b, "buffer_min", "Khoảng đệm (phút)", 0.0, 1440.0, true).map_err(bad_r)?.map(|x| x as i64);
    q(sqlx::query("INSERT INTO bk_resource_rules (kind, resource_id, max_per_month, max_hours, buffer_min, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) \
        ON CONFLICT(kind, resource_id) DO UPDATE SET max_per_month = excluded.max_per_month, max_hours = excluded.max_hours, buffer_min = excluded.buffer_min, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
        .bind(&kind).bind(res.id).bind(mpm).bind(mh).bind(buf.unwrap_or(0)).bind(u.id).bind(now_str()).execute(&svc.db).await)?;
    let data = json!({"max_per_month": mpm, "max_hours": mh.map(jnum), "buffer_min": buf});
    svc.audit(u.id, "booking.resource.rules", "booking_resource", Some(res.id), &format!("Quy định đặt {}", res.label()), Some(&data)).await;
    ok(json!({"ok": true}))
}

// ── Lặp lại ──────────────────────────────────────────────────────────────────────────────────
fn falsy_flag(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(false))) || v.and_then(Value::as_i64) == Some(0)
}
fn rep_freq(rep: Option<&Value>) -> Option<&str> {
    rep.and_then(|r| r.get("freq")).and_then(Value::as_str).filter(|f| !f.is_empty() && *f != "none")
}
/// Các lần lặp (giữ giờ bắt đầu và độ dài), khớp `occurrences` của Node.
pub fn occurrences(cal: &Calendar, start: &str, end: &str, rep: Option<&Value>) -> Result<Vec<(String, String)>, String> {
    let Some(freq) = rep_freq(rep) else { return Ok(vec![(start.to_string(), end.to_string())]) };
    let rep = rep.cloned().unwrap_or_default();
    let until = rep.get("until").and_then(Value::as_str).unwrap_or("");
    if !(until.len() == 10 && crate::meetings::norm_datetime(until).is_ok()) {
        return Err("Cần chọn ngày kết thúc lặp lại".into());
    }
    if until < &start[..10] {
        return Err("Ngày kết thúc lặp lại phải sau ngày bắt đầu".into());
    }
    if freq != "daily" && freq != "weekly" {
        return Err("Kiểu lặp lại không hợp lệ".into());
    }
    let dur = (hours_between(start, end) * 60.0).round() as i64;
    let interval = rep.get("interval").and_then(to_i64).filter(|n| *n != 0).unwrap_or(1).clamp(1, 8);
    let first = &start[..10];
    // Thứ ISO (T2=1 … CN=7).
    let iso = |d: &str| -> i64 {
        let m = monday_of(d);
        (0..7).find(|i| add_days(&m, *i) == d).unwrap_or(0) + 1
    };
    let weekdays: Vec<i64> = match rep.get("weekdays").and_then(Value::as_array).filter(|a| !a.is_empty()) {
        Some(a) => a.iter().filter_map(to_i64).collect(),
        None => vec![iso(first)],
    };
    let start_monday = monday_of(first);
    let working_only = !falsy_flag(rep.get("working_days_only"));
    let skip_hol = rep.get("skip_holidays").map_or(false, |v| !matches!(v, Value::Null | Value::Bool(false)) && v.as_i64() != Some(0));
    let mut days = vec![];
    let mut d = first.to_string();
    let mut guard = 0;
    while d.as_str() <= until && guard < 800 {
        guard += 1;
        let take = if freq == "daily" {
            !working_only || cal.is_working_day(&d)
        } else {
            let wk = (hours_between(&format!("{start_monday} 00:00:00"), &format!("{d} 00:00:00")) / 168.0).floor() as i64;
            weekdays.contains(&iso(&d)) && wk % interval == 0 && !(skip_hol && cal.is_holiday(&d))
        };
        if take {
            days.push(d.clone());
        }
        d = add_days(&d, 1);
    }
    if days.is_empty() {
        return Err("Không có ngày nào khớp quy tắc lặp lại".into());
    }
    if days.len() > MAX_OCC {
        return Err(format!("Quá nhiều lần lặp ({}); tối đa {MAX_OCC} lần mỗi yêu cầu", days.len()));
    }
    let t0 = &start[11..];
    Ok(days.into_iter().map(|x| { let s = format!("{x} {t0}"); let e = shift_min(&s, dur); (s, e) }).collect())
}
pub fn repeat_text(rep: Option<&Value>) -> Option<String> {
    let freq = rep_freq(rep)?;
    let rep = rep?;
    let until = rep.get("until").and_then(Value::as_str).filter(|u| u.len() >= 10).map(fmt_d_vn).unwrap_or_default();
    if freq == "daily" {
        return Some(format!("Hằng ngày{} đến ngày {until}", if falsy_flag(rep.get("working_days_only")) { "" } else { " (ngày làm việc)" }));
    }
    let mut w: Vec<i64> = rep.get("weekdays").and_then(Value::as_array).map(|a| a.iter().filter_map(to_i64).collect()).unwrap_or_default();
    w.sort_unstable();
    let wd = w.iter().map(|i| WD_NAMES[i.rem_euclid(7) as usize]).collect::<Vec<_>>().join(", ");
    let n = rep.get("interval").and_then(to_i64).unwrap_or(0);
    Some(format!("Hằng tuần{}{} đến ngày {until}",
        if n > 1 { format!(" ({n} tuần một lần)") } else { String::new() },
        if wd.is_empty() { String::new() } else { format!(" vào {wd}") }))
}

// ── Đặt nhiều lượt (batch) ───────────────────────────────────────────────────────────────────
struct Item {
    res: usize,
    start: String,
    end: String,
    reason: Option<String>,
    auto: bool,
}
struct Plan {
    title: String,
    start: String,
    end: String,
    destination: Option<String>,
    pickup: Option<String>,
    passengers: Option<i64>,
    participants: Vec<i64>,
    participants_text: Option<String>,
    note: Option<String>,
    skip_conflicts: bool,
    requester: (i64, Option<i64>),
    resources: Vec<Resource>,
    items: Vec<Item>,
    repeat_text: Option<String>,
}
fn item_json(p: &Plan, it: &Item) -> Value {
    let r = &p.resources[it.res];
    json!({"resource_kind": r.kind, "resource_id": r.id, "resource_label": r.label(), "start_at": it.start, "end_at": it.end,
        "ok": it.reason.is_none(), "reason": it.reason, "auto_approve": it.auto})
}
async fn plan_batch(svc: &BookingService, u: &User, b: &Value) -> Result<Plan, axum::response::Response> {
    check(b, BATCH_SCHEMA, false)?;
    let list = match b.get("resources") {
        Some(Value::Array(a)) => a.clone(),
        None | Some(Value::Null) => return Err(bad_r("Tài nguyên là bắt buộc")),
        Some(_) => return Err(bad_r("Tài nguyên phải là danh sách")),
    };
    let title = vreq(b, "title", 300, "Mục đích sử dụng").map_err(bad_r)?;
    let mut times = vec![];
    for (k, label) in [("start_at", "Thời gian bắt đầu"), ("end_at", "Thời gian kết thúc")] {
        match get_dt(b, k, label, true).map_err(bad_r)? {
            Some(Val::Str(s)) => times.push(s),
            _ => return Err(bad_r(format!("{label} là bắt buộc"))),
        }
    }
    let (start, end) = (times.remove(0), times.remove(0));
    let repeat = match b.get("repeat") {
        Some(Value::String(s)) if !s.is_empty() => Some(serde_json::from_str::<Value>(s).map_err(|_| bad_r("Lặp lại không hợp lệ"))?),
        Some(v @ Value::Object(_)) => Some(v.clone()),
        _ => None,
    };
    let destination = vtext(b, "destination", 300, "destination").map_err(bad_r)?;
    let pickup = vtext(b, "pickup", 300, "pickup").map_err(bad_r)?;
    let passengers = vnum(b, "passengers", "passengers", 1.0, 100.0, true).map_err(bad_r)?.map(|x| x as i64);
    let participants = participants_of(b).unwrap_or_default();
    let participants_text = vtext(b, "participants_text", 1000, "participants_text").map_err(bad_r)?;
    let note = vtext(b, "note", 3000, "note").map_err(bad_r)?;
    let want = b.get("requester_id").and_then(to_i64).filter(|x| *x != 0 && *x != u.id);
    let skip_conflicts = b.get("skip_conflicts").map_or(false, |v| matches!(get_bool(&json!({"v": v}), "v"), Some(Val::Int(1))));

    check_times(&start, &end).map_err(bad_r)?;
    if start[..10] != end[..10] && rep_freq(repeat.as_ref()).is_some() {
        return Err(bad_r("Đặt lặp lại chỉ áp dụng cho lượt trong cùng một ngày"));
    }
    let mut seen = BTreeSet::new();
    let mut resources = vec![];
    for x in &list {
        let kind = x.get("kind").and_then(Value::as_str).unwrap_or("").to_string();
        let id = x.get("id").and_then(to_i64).unwrap_or(0);
        if !KINDS.iter().any(|(c, _)| *c == kind) || id == 0 || !seen.insert((kind.clone(), id)) {
            continue;
        }
        resources.push(q(svc.get_resource(&kind, id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên")))?);
    }
    if resources.is_empty() {
        return Err(bad_r("Chọn ít nhất một tài nguyên"));
    }
    if resources.len() > 10 {
        return Err(bad_r("Tối đa 10 tài nguyên mỗi lần đặt"));
    }
    let cal = q(Calendar::load(&svc.db).await)?;
    let occ = occurrences(&cal, &start, &end, repeat.as_ref()).map_err(bad_r)?;
    if occ.len() * resources.len() > 300 {
        return Err(bad_r("Quá nhiều lượt đặt trong một yêu cầu (tối đa 300)"));
    }
    let requester_id = match want {
        Some(w) if resources.iter().all(|r| svc.is_approver_of(u, Some(r))) => w,
        Some(_) => return Err(into_resp(forbidden("Chỉ người quản lý (của tất cả tài nguyên đã chọn) được đăng ký thay người khác"))),
        None => u.id,
    };
    let requester: (i64, Option<i64>) = q(sqlx::query_as("SELECT id, department_id FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'").bind(requester_id).fetch_optional(&svc.db).await)?
        .ok_or_else(|| bad_r("Người sử dụng không hợp lệ"))?;
    if resources.iter().any(|r| r.kind == "vehicle") && destination.is_none() {
        return Err(bad_r("Cần nhập điểm đến khi đặt xe"));
    }
    let past = crate::meetings::fmt_dt(crate::meetings::local_now() - time::Duration::minutes(15));
    let others = participants.iter().copied().filter(|x| *x > 0 && *x != requester_id).collect::<BTreeSet<_>>().len();
    let mut items = vec![];
    let mut per_month: std::collections::HashMap<(usize, String), i64> = Default::default();
    for (ri, r) in resources.iter().enumerate() {
        let approver = svc.is_approver_of(u, Some(r));
        for (s, e) in &occ {
            let mut reason = if r.active == 0 {
                Some("Tài nguyên đang tạm ngừng sử dụng".to_string())
            } else if !approver && *s < past {
                Some("Thời gian đã qua".to_string())
            } else {
                check_seats(&r.kind, r.seats, passengers, others).err()
            };
            let mk = (ri, s[..7].to_string());
            if reason.is_none() {
                reason = q(svc.rule_problem_extra(r, s, e, requester_id, approver, 0, *per_month.get(&mk).unwrap_or(&0)).await)?;
            }
            if reason.is_none() {
                let c = q(svc.conflicts(&r.kind, r.id, s, e, 0).await)?;
                if c.any() {
                    reason = Some(svc.conflict_message(u, &c).await);
                }
            }
            if reason.is_none() {
                *per_month.entry(mk).or_default() += 1;
            }
            items.push(Item { res: ri, start: s.clone(), end: e.clone(), reason, auto: r.require_approval == 0 || approver });
        }
    }
    let repeat_text = repeat_text(repeat.as_ref());
    Ok(Plan { title, start, end, destination, pickup, passengers, participants, participants_text, note, skip_conflicts, requester, resources, items, repeat_text })
}
async fn batch_preview(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = plan_batch(&svc, &u, &b).await?;
    let good = p.items.iter().filter(|x| x.reason.is_none()).count();
    ok(json!({"items": p.items.iter().map(|i| item_json(&p, i)).collect::<Vec<_>>(), "ok": good, "problems": p.items.len() - good, "repeat_text": p.repeat_text}))
}
fn group_code() -> String {
    format!("G{:X}", time::OffsetDateTime::now_utc().unix_timestamp_nanos() / 1000)
}
async fn batch_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let _g = BOOK_LOCK.lock().await;
    let p = plan_batch(&svc, &u, &b).await?;
    let bad_items: Vec<&Item> = p.items.iter().filter(|x| x.reason.is_some()).collect();
    if !bad_items.is_empty() && !p.skip_conflicts {
        let head = bad_items.iter().take(3).map(|x| format!("{} {} ({})", p.resources[x.res].label(), describe_range(&x.start, &x.end), x.reason.as_deref().unwrap_or(""))).collect::<Vec<_>>().join("; ");
        return Err(into_resp(conflict_err(format!("{} lượt không đặt được: {head}{}. Chọn “Bỏ qua các lượt bị trùng” để đặt các lượt còn lại.", bad_items.len(), if bad_items.len() > 3 { "…" } else { "" }))));
    }
    let good: Vec<&Item> = p.items.iter().filter(|x| x.reason.is_none()).collect();
    if good.is_empty() {
        return Err(bad_r("Không có lượt nào đặt được"));
    }
    // Các lượt trong cùng yêu cầu cũng không được đè nhau (tính cả khoảng đệm).
    for (i, a) in good.iter().enumerate() {
        let r = &p.resources[a.res];
        let buf = q(svc.rules_of(&r.kind, r.id).await)?.buffer_min;
        if good[..i].iter().any(|x| x.res == a.res && x.start < shift_min(&a.end, buf) && x.end > shift_min(&a.start, -buf)) {
            return Err(into_resp(conflict_err(format!("Các lượt trong cùng yêu cầu đè nhau với {}", r.label()))));
        }
    }
    let mut custom = std::collections::HashMap::new();
    for it in &good {
        let k = p.resources[it.res].kind.clone();
        if !custom.contains_key(&k) {
            let v = svc.custom_of(&k, &b).await?;
            custom.insert(k, v);
        }
    }
    let group = group_code();
    let t = now_str();
    let parts: Vec<i64> = p.participants.iter().copied().filter(|x| *x != p.requester.0).collect();
    let mut ids = vec![];
    let mut tx = q(svc.db.begin().await)?;
    for it in &good {
        let r = &p.resources[it.res];
        let car = r.kind == "vehicle";
        let note = it.auto.then(|| if r.require_approval != 0 { "Người quản lý tài nguyên tự đăng ký" } else { "Tài nguyên không cần duyệt" });
        let ins = q(sqlx::query("INSERT INTO bk_bookings (resource_kind, resource_id, title, start_at, end_at, destination, pickup, passengers, participants_text, note, requester_id, department_id, \
            status, decided_by, decided_at, decision_note, group_id, repeat_text, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&r.kind).bind(r.id).bind(&p.title).bind(&it.start).bind(&it.end)
            .bind(car.then(|| p.destination.clone()).flatten()).bind(car.then(|| p.pickup.clone()).flatten()).bind(car.then_some(p.passengers).flatten())
            .bind(&p.participants_text).bind(&p.note).bind(p.requester.0).bind(p.requester.1)
            .bind(if it.auto { "approved" } else { "pending" }).bind(it.auto.then_some(u.id)).bind(it.auto.then(|| t.clone())).bind(note)
            .bind(&group).bind(&p.repeat_text).bind(u.id).bind(&t).bind(&t).execute(&mut *tx).await)?;
        let bid = ins.last_insert_rowid();
        q(svc.set_participants(&mut tx, bid, &parts).await)?;
        let text = format!("đăng ký {} {}{}{}{}", kind_label(&r.kind).to_lowercase(), r.label(),
            p.repeat_text.as_ref().map(|x| format!(" ({x})")).unwrap_or_default(),
            if good.len() > 1 { format!(", nhóm {} lượt", good.len()) } else { String::new() }, if it.auto { " (tự động duyệt)" } else { "" });
        q(sqlx::query("INSERT INTO bk_history (booking_id, user_id, action, text, created_at) VALUES (?, ?, 'create', ?, ?)").bind(bid).bind(u.id).bind(text).bind(&t).execute(&mut *tx).await)?;
        ids.push(bid);
    }
    q(tx.commit().await)?;
    for (it, bid) in good.iter().zip(&ids) {
        let r = &p.resources[it.res];
        if let Some(v) = custom.get(&r.kind) {
            q(svc.save_custom(*bid, v).await)?;
        }
        svc.notify_watchers(&r.kind, r.id, &[Some(p.requester.0)], Note { typ: "booking.watch", title: format!("Lượt đặt mới: {}", r.label()), body: Some(fmt_booking(&p.title, &it.start, &it.end)), bid: *bid, actor: Some(u.id) }).await;
    }
    // Thông báo gộp theo người duyệt.
    let pending = good.iter().filter(|x| !x.auto).count();
    let mut by: std::collections::BTreeMap<i64, i64> = Default::default();
    for it in good.iter().filter(|x| !x.auto) {
        for a in svc.approver_ids(&p.resources[it.res]).await.into_iter().flatten() {
            *by.entry(a).or_default() += 1;
        }
    }
    let first = ids[0];
    let my_name = svc.name_of(Some(u.id)).await;
    for (a, n) in by {
        svc.notify(&[Some(a)], Note { typ: "booking.pending", title: format!("{my_name} đăng ký {n} lượt: {}", p.title),
            body: Some(p.repeat_text.clone().unwrap_or_else(|| describe_range(&p.start, &p.end))), bid: first, actor: Some(u.id) }).await;
    }
    if p.requester.0 != u.id {
        svc.notify(&[Some(p.requester.0)], Note { typ: "booking.approved", title: format!("{my_name} đăng ký {} lượt cho bạn: {}", ids.len(), p.title), body: None, bid: first, actor: Some(u.id) }).await;
    }
    let data = json!({"group": group, "skipped": bad_items.len()});
    svc.audit(u.id, "booking.batch", "booking", Some(first), &format!("Đặt {} lượt ({} tài nguyên){}: {}", ids.len(), p.resources.len(),
        p.repeat_text.as_ref().map(|x| format!(", {x}")).unwrap_or_default(), p.title), Some(&data)).await;
    let n = ids.len();
    ok(json!({"ok": true, "group_id": group, "ids": ids, "created": n, "skipped": bad_items.len(), "pending": pending}))
}

// ── Nhóm lượt đặt ────────────────────────────────────────────────────────────────────────────
async fn group_rows(svc: &BookingService, group: &str) -> Result<Vec<BookingRow>, axum::response::Response> {
    q(sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {BK_COLS} FROM bk_bookings b WHERE b.group_id = ? AND b.deleted_at IS NULL ORDER BY b.start_at, b.resource_kind, b.resource_id")))
        .bind(group).fetch_all(&svc.db).await)
}
async fn group_view(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let b = load(&svc, id).await?;
    if !q(svc.is_involved(&u, &b).await)? {
        return Err(into_resp(forbidden("Bạn không có quyền thực hiện thao tác này")));
    }
    let Some(g) = b.group_id.clone() else { return ok(json!({"group_id": null, "items": []})) };
    let mut items = vec![];
    for x in group_rows(&svc, &g).await? {
        let res = svc.res_of(&x).await?;
        items.push(json!({"id": x.id, "resource_kind": x.resource_kind, "resource_id": x.resource_id, "start_at": x.start_at, "end_at": x.end_at, "status": x.status,
            "resource_label": res.as_ref().map(Resource::label).unwrap_or_default(), "status_label": status_label(&x.status),
            "can_approve": x.status == "pending" && svc.is_approver_of(&u, res.as_ref())}));
    }
    ok(json!({"group_id": g, "repeat_text": b.repeat_text, "items": items}))
}
async fn group_cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let body = body.map(|x| x.0).unwrap_or_default();
    let b = load(&svc, id).await?;
    let Some(g) = b.group_id.clone() else { return Err(bad_r("Lượt đặt không thuộc nhóm")) };
    check(&body, &[f("reason", Ty::Str, "Lý do hủy").req().max(2000.0), f("from_this", Ty::Bool, "")], false)?;
    let reason = vreq(&body, "reason", 2000, "Lý do hủy").map_err(bad_r)?;
    let from_this = matches!(get_bool(&body, "from_this"), Some(Val::Int(1)));
    let t = now_str();
    let mut n = 0;
    let rows = group_rows(&svc, &g).await?;
    for x in rows.iter().filter(|x| (x.status == "pending" || x.status == "approved") && x.end_at > t && (!from_this || x.start_at >= b.start_at)) {
        let res = svc.res_of(x).await?;
        if !svc.is_approver_of(&u, res.as_ref()) && x.requester_id != u.id && x.created_by != Some(u.id) {
            continue;
        }
        q(sqlx::query("UPDATE bk_bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?").bind(u.id).bind(&t).bind(&reason).bind(&t).bind(x.id).execute(&svc.db).await)?;
        svc.hist(x.id, u.id, "cancel", &format!("hủy theo nhóm: {reason}")).await;
        n += 1;
    }
    if n == 0 {
        return Err(into_resp(forbidden("Không có lượt nào bạn được hủy")));
    }
    let my_name = svc.name_of(Some(u.id)).await;
    svc.notify(&[Some(b.requester_id), b.created_by], Note { typ: "booking.cancelled", title: format!("{my_name} đã hủy {n} lượt đặt: {}", b.title), body: Some(format!("Lý do: {reason}")), bid: b.id, actor: Some(u.id) }).await;
    svc.audit(u.id, "booking.group.cancel", "booking", Some(b.id), &format!("Hủy {n} lượt đặt trong nhóm {g}"), Some(&json!({"reason": reason}))).await;
    ok(json!({"ok": true, "cancelled": n}))
}
async fn group_approve(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let body = body.map(|x| x.0).unwrap_or_default();
    let b = load(&svc, id).await?;
    let Some(g) = b.group_id.clone() else { return Err(bad_r("Lượt đặt không thuộc nhóm")) };
    check(&body, &[f("note", Ty::Str, "").max(2000.0)], false)?;
    let note = vtext(&body, "note", 2000, "note").map_err(bad_r)?;
    let _l = BOOK_LOCK.lock().await;
    let t = now_str();
    let mut n = 0;
    let mut fails = vec![];
    for x in group_rows(&svc, &g).await?.iter().filter(|x| x.status == "pending") {
        let res = svc.res_of(x).await?;
        if !svc.is_approver_of(&u, res.as_ref()) {
            continue;
        }
        if q(svc.conflicts(&x.resource_kind, x.resource_id, &x.start_at, &x.end_at, x.id).await)?.any() {
            fails.push(describe_range(&x.start_at, &x.end_at));
            continue;
        }
        q(sqlx::query("UPDATE bk_bookings SET status = 'approved', decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?").bind(u.id).bind(&t).bind(&note).bind(&t).bind(x.id).execute(&svc.db).await)?;
        svc.hist(x.id, u.id, "approve", &format!("duyệt theo nhóm{}", note.as_ref().map(|n| format!(": {n}")).unwrap_or_default())).await;
        n += 1;
    }
    if n == 0 && fails.is_empty() {
        return Err(into_resp(forbidden("Không có lượt chờ duyệt nào bạn được duyệt")));
    }
    let body_txt = (!fails.is_empty()).then(|| format!("{} lượt bị trùng lịch, chưa duyệt", fails.len()));
    svc.notify(&[Some(b.requester_id), b.created_by], Note { typ: "booking.approved", title: format!("Đã duyệt {n} lượt đặt: {}", b.title), body: body_txt, bid: b.id, actor: Some(u.id) }).await;
    svc.audit(u.id, "booking.group.approve", "booking", Some(b.id), &format!("Duyệt {n} lượt đặt trong nhóm {g}"), None).await;
    ok(json!({"ok": true, "approved": n, "conflicts": fails}))
}

// ── Đổi tài nguyên, nhận (check-in) ──────────────────────────────────────────────────────────
async fn change_resource(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, axum::Json(body): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let b = load(&svc, id).await?;
    let cur = svc.res_of(&b).await?;
    let owner = b.requester_id == u.id || b.created_by == Some(u.id);
    let approver = svc.is_approver_of(&u, cur.as_ref());
    if b.status != "pending" && b.status != "approved" {
        return Err(bad_r("Chỉ đổi tài nguyên của lượt đặt đang chờ duyệt hoặc đã duyệt"));
    }
    if !owner && !approver {
        return Err(into_resp(forbidden("Chỉ người đăng ký hoặc người quản lý tài nguyên được đổi tài nguyên")));
    }
    if b.picked_up_at.is_some() {
        return Err(bad_r("Đã nhận tài nguyên — không đổi được, hãy trả rồi đặt lượt mới"));
    }
    if !approver && b.end_at <= now_str() {
        return Err(bad_r("Lượt đặt đã kết thúc"));
    }
    check(&body, &[f("resource_id", Ty::Int, "Tài nguyên mới").req(), f("reason", Ty::Str, "Lý do đổi").req().max(2000.0)], false)?;
    let rid = vnum(&body, "resource_id", "Tài nguyên mới", f64::MIN, f64::MAX, true).map_err(bad_r)?.ok_or_else(|| bad_r("Tài nguyên mới là bắt buộc"))? as i64;
    let reason = vreq(&body, "reason", 2000, "Lý do đổi").map_err(bad_r)?;
    if rid == b.resource_id {
        return Err(bad_r("Chọn tài nguyên khác tài nguyên đang đặt"));
    }
    let target = q(svc.get_resource(&b.resource_kind, rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy tài nguyên mới (chỉ đổi trong cùng loại)")))?;
    if target.active == 0 {
        return Err(bad_r("Tài nguyên mới đang tạm ngừng sử dụng"));
    }
    let others = q(svc.participant_ids(b.id).await)?.into_iter().filter(|x| *x != b.requester_id).count();
    check_seats(&target.kind, target.seats, b.passengers, others).map_err(bad_r)?;
    let t_approver = svc.is_approver_of(&u, Some(&target));
    if let Some(m) = q(svc.rule_problem(&target, &b.start_at, &b.end_at, b.requester_id, t_approver, 0).await)? {
        return Err(bad_r(m));
    }
    let status = if target.require_approval == 0 || t_approver { "approved" } else { "pending" };
    let ok_now = status == "approved";
    let t = now_str();
    let cur_label = cur.as_ref().map(Resource::label).unwrap_or_default();
    {
        let _l = BOOK_LOCK.lock().await;
        let c = q(svc.conflicts(&b.resource_kind, target.id, &b.start_at, &b.end_at, b.id).await)?;
        if c.any() {
            return Err(into_resp(conflict_err(svc.conflict_message(&u, &c).await)));
        }
        let note = ok_now.then(|| if target.require_approval != 0 { "Người quản lý tài nguyên đổi tài nguyên" } else { "Tài nguyên không cần duyệt" });
        q(sqlx::query("UPDATE bk_bookings SET resource_id = ?, status = ?, decided_by = ?, decided_at = ?, decision_note = ?, reminded_at = NULL, updated_at = ? WHERE id = ?")
            .bind(target.id).bind(status).bind(ok_now.then_some(u.id)).bind(ok_now.then(|| t.clone())).bind(note).bind(&t).bind(b.id).execute(&svc.db).await)?;
    }
    svc.hist(b.id, u.id, "change_resource", &format!("đổi {cur_label} sang {}: {reason}{}", target.label(), if ok_now { "" } else { " (chờ duyệt lại)" })).await;
    let label = format!("{cur_label} sang {}", target.label());
    let mut to = svc.parties(&b, cur.as_ref()).await;
    to.push(target.driver_id);
    svc.notify(&to, Note { typ: "booking.updated", title: format!("Đổi tài nguyên lượt đặt: {}", b.title), body: Some(format!("{label}. Lý do: {reason}")), bid: b.id, actor: Some(u.id) }).await;
    if !ok_now {
        let my_name = svc.name_of(Some(u.id)).await;
        let ap = svc.approver_ids(&target).await;
        svc.notify(&ap, Note { typ: "booking.pending", title: format!("{my_name} đổi sang {}: {}", target.label(), b.title), body: Some(fmt_booking(&b.title, &b.start_at, &b.end_at)), bid: b.id, actor: Some(u.id) }).await;
    }
    svc.audit(u.id, "booking.change_resource", "booking", Some(b.id), &format!("Đổi tài nguyên: {label}"), Some(&json!({"reason": reason}))).await;
    ok(json!({"ok": true, "status": status}))
}
async fn pickup(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, body: Option<axum::Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let body = body.map(|x| x.0).unwrap_or_default();
    let b = load(&svc, id).await?;
    let res = svc.res_of(&b).await?;
    let approver = svc.is_approver_of(&u, res.as_ref());
    let owner = b.requester_id == u.id || b.created_by == Some(u.id);
    let driver = res.as_ref().and_then(|r| r.driver_id) == Some(u.id);
    if !owner && !driver && !approver && !q(svc.participant_ids(b.id).await)?.contains(&u.id) {
        return Err(into_resp(forbidden("Chỉ người sử dụng, lái xe hoặc người quản lý tài nguyên ghi nhận nhận")));
    }
    if b.status != "approved" {
        return Err(bad_r("Chỉ nhận tài nguyên với lượt đặt đã duyệt"));
    }
    if b.picked_up_at.is_some() {
        return Err(bad_r("Đã ghi nhận nhận trước đó"));
    }
    if b.start_at > crate::meetings::fmt_dt(crate::meetings::local_now() + time::Duration::hours(2)) {
        return Err(bad_r("Chỉ nhận tài nguyên trong vòng 02 giờ trước giờ sử dụng"));
    }
    check(&body, &[f("km_start", Ty::Int, "Số km khi nhận").range(0.0, 9_999_999.0), f("fuel_start_pct", Ty::Int, "Mức nhiên liệu khi nhận (%)").range(0.0, 100.0),
        f("note", Ty::Str, "").max(2000.0), f("at", Ty::Dt, "Thời gian nhận")], false)?;
    let km = vnum(&body, "km_start", "Số km khi nhận", 0.0, 9_999_999.0, true).map_err(bad_r)?.map(|x| x as i64);
    let fuel = vnum(&body, "fuel_start_pct", "Mức nhiên liệu khi nhận (%)", 0.0, 100.0, true).map_err(bad_r)?.map(|x| x as i64);
    let note = vtext(&body, "note", 2000, "note").map_err(bad_r)?;
    let at = match get_dt(&body, "at", "Thời gian nhận", false).map_err(bad_r)? { Some(Val::Str(s)) => Some(s), _ => None };
    let car = b.resource_kind == "vehicle";
    if car && km.is_none() {
        return Err(bad_r("Cần nhập số km đồng hồ khi nhận xe"));
    }
    let t = now_str();
    q(sqlx::query("UPDATE bk_bookings SET picked_up_at = ?, picked_up_by = ?, pickup_note = ?, km_start = ?, fuel_start_pct = ?, updated_at = ? WHERE id = ?")
        .bind(at.clone().unwrap_or_else(|| t.clone())).bind(u.id).bind(&note).bind(if car { km } else { b.km_start }).bind(if car { fuel } else { None }).bind(&t).bind(b.id).execute(&svc.db).await)?;
    let mut text = format!("nhận {}", kind_label(&b.resource_kind).to_lowercase());
    if car {
        text.push_str(&format!(", km {}", km.unwrap_or(0)));
        if let Some(f) = fuel {
            text.push_str(&format!(", nhiên liệu {f}%"));
        }
    }
    if let Some(n) = &note {
        text.push_str(&format!(": {n}"));
    }
    svc.hist(b.id, u.id, "pickup", &text).await;
    let odo = res.as_ref().and_then(|r| r.odometer).unwrap_or(0);
    let warn = (car && odo != 0 && km.unwrap_or(0) < odo).then(|| format!("Số km nhận ({}) nhỏ hơn số km đã ghi của xe ({odo})", km.unwrap_or(0)));
    let data = json!({"km_start": km, "fuel_start_pct": fuel, "note": note, "at": at});
    svc.audit(u.id, "booking.pickup", "booking", Some(b.id), &format!("Nhận tài nguyên: {}", b.title), Some(&data)).await;
    ok(json!({"ok": true, "warning": warn}))
}

// ── Nhắc lịch (khớp 2 tác vụ `scheduler.every` của Node; cờ *_reminded_at chống gửi trùng) ─────
async fn remind_tick(svc: &BookingService, returns: bool) -> Result<(), sqlx::Error> {
    let now = now_str();
    let rows: Vec<BookingRow> = if returns {
        let lim = crate::meetings::fmt_dt(crate::meetings::local_now() - time::Duration::hours(2));
        sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {BK_COLS} FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status = 'approved' AND b.resource_kind <> 'room' AND b.return_reminded_at IS NULL AND b.end_at <= ?")))
            .bind(lim).fetch_all(&svc.db).await?
    } else {
        let lim = crate::meetings::fmt_dt(crate::meetings::local_now() + time::Duration::hours(1));
        sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {BK_COLS} FROM bk_bookings b WHERE b.deleted_at IS NULL AND b.status = 'approved' AND b.reminded_at IS NULL AND b.start_at > ? AND b.start_at <= ?")))
            .bind(&now).bind(lim).fetch_all(&svc.db).await?
    };
    for b in rows {
        let mark = if returns { "UPDATE bk_bookings SET return_reminded_at = ? WHERE id = ? AND return_reminded_at IS NULL" } else { "UPDATE bk_bookings SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL" };
        if sqlx::query(mark).bind(now_str()).bind(b.id).execute(&svc.db).await?.rows_affected() == 0 {
            continue;
        }
        let res = svc.get_resource(&b.resource_kind, b.resource_id).await?;
        let label = res.as_ref().map(Resource::label).unwrap_or_default();
        let kind = kind_label(&b.resource_kind).to_lowercase();
        let driver = res.as_ref().and_then(|r| r.driver_id);
        if returns {
            let body = if b.resource_kind == "vehicle" { "Đề nghị nhập nhật ký xe (km đầu, km cuối) và xác nhận trả xe." } else { "Đề nghị xác nhận đã trả thiết bị." };
            svc.notify(&[Some(b.requester_id), driver], Note { typ: "booking.return", title: format!("Chưa ghi nhận trả {kind}: {label}"), body: Some(body.into()), bid: b.id, actor: None }).await;
        } else {
            let mut to = vec![Some(b.requester_id), driver];
            to.extend(svc.participant_ids(b.id).await?.into_iter().map(Some));
            let body = format!("{}{}", b.title, b.destination.as_ref().filter(|d| !d.is_empty()).map(|d| format!(", đến {d}")).unwrap_or_default());
            svc.notify(&to, Note { typ: "booking.remind", title: format!("Nhắc lịch {kind} lúc {}: {label}", b.start_at.get(11..16).unwrap_or("")), body: Some(body), bid: b.id, actor: None }).await;
        }
    }
    Ok(())
}
fn start_reminders(svc: BookingService) {
    if std::env::var("DISABLE_JOBS").map_or(false, |v| v == "true" || v == "1") {
        return;
    }
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(600));
        let mut n: u64 = 0;
        loop {
            tick.tick().await;
            if let Err(e) = extra::sla_tick(&svc, &now_str()).await {
                tracing::error!("booking.sla: {e}");
            }
            if let Err(e) = remind_tick(&svc, false).await {
                tracing::error!("booking.remind: {e}");
            }
            if n % 3 == 0 {
                if let Err(e) = remind_tick(&svc, true).await {
                    tracing::error!("booking.return_remind: {e}");
                }
            }
            n += 1;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, perms: &[&str]) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }
    fn res(kind: &str, manager: Option<i64>) -> Resource {
        Resource { id: 1, kind: kind.into(), name: "Xe".into(), plate_no: Some("51A-1".into()), manager_id: manager, active: 1, ..Default::default() }
    }

    #[test]
    fn time_and_range_helpers() {
        assert!(check_times("2026-12-09 08:00:00", "2026-12-09 09:00:00").is_ok());
        assert!(check_times("2026-12-09 09:00:00", "2026-12-09 09:00:00").is_err());
        assert!(check_times("2026-12-01 08:00:00", "2027-01-05 08:00:00").is_err());
        assert_eq!(hours_between("2026-12-09 08:00:00", "2026-12-09 10:30:00"), 2.5);
        assert_eq!(shift_min("2026-12-09 08:00:00", -30), "2026-12-09 07:30:00");
        assert_eq!(shift_min("2026-12-10 00:10:00", -30), "2026-12-09 23:40:00");
        assert_eq!(describe_range("2026-12-07 08:00:00", "2026-12-07 11:30:00"), "08:00–11:30 ngày 07/12/2026");
        assert!(describe_range("2026-12-07 08:00:00", "2026-12-09 17:00:00").contains("đến"));
    }
    #[test]
    fn seats_and_km() {
        assert!(check_seats("vehicle", Some(7), None, 6).is_ok()); // 6 + người đăng ký = 7
        assert!(check_seats("vehicle", Some(7), None, 7).is_err());
        assert!(check_seats("equipment", Some(1), Some(50), 0).is_ok());
        assert!(check_km("vehicle", Some(100), Some(90)).is_err());
        assert!(check_km("vehicle", None, Some(90)).is_err());
        assert!(check_km("vehicle", Some(0), Some(20000)).is_err());
        assert!(check_km("equipment", None, None).is_ok());
    }
    #[tokio::test]
    async fn approver_rules() {
        let svc = BookingService::new(sqlx::SqlitePool::connect_lazy("sqlite::memory:").unwrap());
        let r = res("vehicle", Some(5));
        assert!(svc.is_approver_of(&user(5, &[]), Some(&r))); // người quản lý riêng
        assert!(svc.is_approver_of(&user(9, &[PERM_MANAGE]), Some(&r)));
        assert!(!svc.is_approver_of(&user(9, &[]), Some(&r)));
        assert!(!svc.is_approver_of(&user(9, &[]), None));
        assert_eq!(r.label(), "Xe (51A-1)");
    }
    #[test]
    fn booking_validation() {
        let ok = json!({"resource_kind": "vehicle", "resource_id": 1, "title": " Đi công tác ", "start_at": "2026-12-09T08:00", "end_at": "2026-12-09T11:00", "passengers": 3});
        let d = validate_booking(&ok, false).unwrap();
        assert_eq!(str_of(&d, "title").as_deref(), Some("Đi công tác"));
        assert_eq!(str_of(&d, "start_at").as_deref(), Some("2026-12-09 08:00:00"));
        assert!(validate_booking(&json!({"resource_kind": "boat", "resource_id": 1}), false).is_err());
        assert!(validate_booking(&json!({"resource_kind": "room", "resource_id": 1, "title": "x", "start_at": "2026-12-09 08:00", "end_at": "2026-12-09 09:00", "passengers": 500}), false).is_err());
    }

    async fn mem() -> SqlitePool {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for ddl in [
            "CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT)",
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)",
            "CREATE TABLE mt_rooms (id INTEGER PRIMARY KEY, name TEXT, capacity INTEGER, location TEXT, equipment TEXT, active INTEGER DEFAULT 1, sort_order INTEGER, deleted_at TEXT)",
            "CREATE TABLE mt_meetings (id INTEGER PRIMARY KEY, title TEXT, start_at TEXT, end_at TEXT, room_id INTEGER, status TEXT DEFAULT 'scheduled', in_week_schedule INTEGER DEFAULT 0, deleted_at TEXT)",
            "CREATE TABLE bk_resource_rules (kind TEXT, resource_id INTEGER, max_per_month INTEGER, max_hours REAL, buffer_min INTEGER, PRIMARY KEY (kind, resource_id))",
            "CREATE TABLE bk_bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, resource_kind TEXT, resource_id INTEGER, title TEXT, start_at TEXT, end_at TEXT, requester_id INTEGER, status TEXT, deleted_at TEXT)",
            "INSERT INTO users VALUES (1,'A'),(2,'B')",
            "INSERT INTO mt_rooms VALUES (1,'P1',10,NULL,NULL,1,0,NULL)",
            "INSERT INTO mt_meetings VALUES (7,'Họp riêng','2026-12-09 08:00:00','2026-12-09 09:00:00',1,'scheduled',0,NULL)",
            "INSERT INTO bk_bookings (resource_kind,resource_id,title,start_at,end_at,requester_id,status) VALUES ('room',1,'Đã đặt','2026-12-09 10:00:00','2026-12-09 11:00:00',2,'approved'),('room',1,'Đã hủy','2026-12-09 13:00:00','2026-12-09 14:00:00',2,'cancelled')",
            "INSERT INTO bk_resource_rules VALUES ('room',1,2,1.5,15)",
        ] {
            sqlx::query(ddl).execute(&db).await.unwrap();
        }
        db
    }
    #[tokio::test]
    async fn conflicts_include_meetings_buffer_and_ignore_cancelled() {
        let svc = BookingService::new(mem().await);
        // trùng cuộc họp 08:00–09:00
        assert_eq!(svc.conflicts("room", 1, "2026-12-09 08:30:00", "2026-12-09 09:30:00", 0).await.unwrap().meetings.len(), 1);
        // lượt đã hủy không chiếm lịch
        assert!(!svc.conflicts("room", 1, "2026-12-09 13:00:00", "2026-12-09 14:00:00", 0).await.unwrap().any());
        // khoảng đệm 15': 09:00–09:10 chạm mép cuộc họp → trùng; 09:20 thì không
        assert!(svc.conflicts("room", 1, "2026-12-09 09:00:00", "2026-12-09 09:10:00", 0).await.unwrap().any());
        assert!(!svc.conflicts("room", 1, "2026-12-09 09:20:00", "2026-12-09 09:40:00", 0).await.unwrap().any());
        // loại chính nó
        assert!(!svc.conflicts("room", 1, "2026-12-09 10:30:00", "2026-12-09 10:45:00", 1).await.unwrap().any());
    }
    #[tokio::test]
    async fn rules_limit_hours_and_monthly_count_but_not_for_approver() {
        let svc = BookingService::new(mem().await);
        let room = svc.get_resource("room", 1).await.unwrap().unwrap();
        assert_eq!(room.kind, "room");
        let msg = svc.rule_problem(&room, "2026-12-20 08:00:00", "2026-12-20 10:00:00", 2, false, 0).await.unwrap();
        assert!(msg.unwrap().contains("tối đa 1,5 giờ"));
        assert!(svc.rule_problem(&room, "2026-12-20 08:00:00", "2026-12-20 10:00:00", 2, true, 0).await.unwrap().is_none());
        // người 2 đã có 1 lượt trong tháng, tối đa 2 → lượt thứ 2 còn được
        assert!(svc.rule_problem(&room, "2026-12-20 08:00:00", "2026-12-20 09:00:00", 2, false, 0).await.unwrap().is_none());
    }
}
