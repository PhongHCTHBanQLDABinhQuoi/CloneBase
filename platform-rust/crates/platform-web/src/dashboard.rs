//! Module **BẢNG ĐIỀU HÀNH** — bản port lõi sang Rust (lane `port-dashboard`, worktree
//! `module/dashboard`). Port từ `server/modules/dashboard/index.js`.
//!
//! CHỈ ĐỌC số liệu từ bảng của các module khác (tasks, req_requests/req_steps, wf_jobs,
//! doc_incoming, mt_meetings/mt_rooms, to_requests) — kiểm bảng tồn tại qua `sqlite_master`
//! TRƯỚC khi truy vấn (giống `has()`/`safe()` của Node): module/bảng nào chưa port thì phần đó
//! trả `null` thay vì lỗi 500. Module này chỉ sở hữu 2 bảng riêng (`dash_boards`,
//! `dash_board_shares`) cho "bảng điều hành tùy chỉnh".
//!
//! KIỂM QUYỀN 2 TẦNG sao y `service.js`/`index.js` Node:
//!   1) per-request: `dashboard.view` (chỉ phòng mình phụ trách) / `dashboard.view_all` (toàn Ban).
//!   2) data-scope phòng ban: `user.managed_dept_ids` lọc mọi truy vấn khi không có `view_all`.
//! Bảng tùy chỉnh (`dash_boards`) không dùng EntityRegistry (Node cũng không đăng ký) — quyền xem
//! là sở hữu (`owner_id`) hoặc được chia sẻ (`dash_board_shares`, theo người hoặc theo phòng).
//!
//! HOÃN sang đợt sau (ghi `[~]`, không chặn gate lõi): widget "Việc cần tôi xử lý" (my_work — cần
//! `homeSummary` tổng hợp mọi module, chưa có bên Rust), lọc theo quyền xem chi tiết từng bản ghi
//! đề xuất/họp/văn bản ở danh sách "quá hạn" (dashboard hiện lọc bằng scope phòng + điều kiện
//! `secrecy = 'normal'` cho văn bản — đủ an toàn cho số liệu tổng hợp, nhưng CHƯA gọi lại đúng
//! `can_view` chi tiết của từng module như Node), xuất CSV/xlsx.

use crate::auth::{csrf_ok, err, AuthUser};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use std::collections::HashMap;
use time::{Date, Duration, Month, OffsetDateTime, UtcOffset, Weekday};

pub const PERM_VIEW: &str = "dashboard.view";
pub const PERM_VIEW_ALL: &str = "dashboard.view_all";
const MAX_WIDGETS: usize = 24;

/// (key, label, description, scope "personal"|"dashboard", section).
const WIDGETS: &[(&str, &str, &str, &str, &str)] = &[
    ("my_work", "Việc cần tôi xử lý", "Số việc đang chờ người xem ở từng phân hệ", "personal", ""),
    ("kpi_tiles", "Chỉ số tổng hợp", "Công việc, đề xuất, quy trình, văn bản, lịch họp, nghỉ phép", "dashboard", ""),
    ("tasks_by_dept", "Công việc theo phòng", "Đang thực hiện, hoàn thành trong kỳ, đúng hạn, quá hạn", "dashboard", "tasks"),
    ("tasks_trend", "Xu hướng hoàn thành 12 tuần", "Số việc hoàn thành và đúng hạn theo tuần", "dashboard", "tasks"),
    ("requests", "Đề xuất – phê duyệt", "Chờ duyệt, quá hạn xử lý, theo loại", "dashboard", "requests"),
    ("workflow", "Phiếu quy trình theo bước", "Phiếu đang xử lý, quá hạn bước", "dashboard", "workflow"),
    ("docs", "Văn bản đến quá hạn xử lý", "Quá hạn, sắp đến hạn, đang xử lý", "dashboard", "docs"),
    ("meetings", "Lịch họp tuần này", "Các cuộc họp trong tuần", "dashboard", "meetings"),
    ("timeoff", "Nghỉ phép, công tác hôm nay", "Người vắng mặt hôm nay", "dashboard", "timeoff"),
];
fn widget_keys() -> Vec<&'static str> {
    WIDGETS.iter().map(|w| w.0).collect()
}

fn ise() -> Response {
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn bad(msg: impl Into<String>) -> Response {
    err(StatusCode::BAD_REQUEST, &msg.into())
}

// ── Thời gian (chuỗi địa phương GMT+7, khớp now()/today() Node) ──────────────────────────────
fn local_now() -> OffsetDateTime {
    OffsetDateTime::now_utc().to_offset(UtcOffset::from_hms(7, 0, 0).expect("offset hợp lệ"))
}
pub fn now_str() -> String {
    let d = local_now();
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        d.year(), d.month() as u8, d.day(), d.hour(), d.minute(), d.second()
    )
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
fn add_days(s: &str, n: i64) -> String {
    match parse_ymd(s) {
        Some(d) => ymd(d + Duration::days(n)),
        None => s.to_string(),
    }
}
/// Thứ Hai của tuần chứa ngày `s`.
fn monday_of(s: &str) -> String {
    match parse_ymd(s) {
        Some(d) => {
            let delta = d.weekday().number_days_from_monday() as i64;
            ymd(d - Duration::days(delta))
        }
        None => s.to_string(),
    }
}
fn is_date(s: &str) -> bool {
    s.len() >= 10 && parse_ymd(s).is_some()
}

fn rate(a: i64, b: i64) -> Option<f64> {
    if b == 0 {
        None
    } else {
        Some((a as f64 / b as f64 * 1000.0).round() / 10.0)
    }
}

// ── Service ──────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct DashboardService {
    pub pg: PgPool,
}

#[derive(Clone)]
struct Scope {
    all: bool,
    dept_ids: Option<Vec<i64>>,
    selected: Option<i64>,
    label: String,
    departments: Vec<(i64, String, Option<String>, Option<i64>)>,
}

impl DashboardService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    /// Bảng này có tồn tại trong `app.db` không — tên bảng là HẰNG trong mã (không lấy từ người
    /// dùng), khớp cách Node kiểm `sqlite_master` trước khi truy vấn bảng của module khác.
    async fn has_table(&self, name: &str) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1")
            .bind(name)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .is_some()
    }
    async fn has_tables(&self, names: &[&str]) -> bool {
        for n in names {
            if !self.has_table(n).await {
                return false;
            }
        }
        true
    }
    /// Cột có trong bảng — PRAGMA nhận tên bảng là hằng trong mã (không nội suy từ request).
    async fn has_col(&self, table: &'static str, col: &str) -> bool {
        let sql = format!("PRAGMA table_info({table})");
        let rows: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
            .fetch_all(&self.pg)
            .await
            .unwrap_or_default();
        rows.iter().any(|(_, name)| name == col)
    }

    async fn departments(&self) -> Vec<(i64, String, Option<String>, Option<i64>, i64)> {
        sqlx::query_as(
            "SELECT id, name, code, parent_id, sort_order FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name",
        )
        .fetch_all(&self.pg)
        .await
        .unwrap_or_default()
    }

    /// Phạm vi phòng được xem — `view_all` ⇒ toàn Ban (`dept_ids = None`); ngược lại chỉ các phòng
    /// `managed_dept_ids` của người xem. `dept_param` lọc tiếp về đúng 1 phòng (phải thuộc phạm vi).
    async fn scope_of(&self, user: &User, dept_param: Option<i64>) -> Result<Scope, Response> {
        let all = user.can(PERM_VIEW_ALL);
        let managed = &user.managed_dept_ids;
        if !all && managed.is_empty() {
            return Err(err(
                StatusCode::FORBIDDEN,
                "Bạn chưa được phân công phụ trách phòng nào nên chưa có số liệu để xem",
            ));
        }
        let depts = self.departments().await;
        let allowed: Vec<(i64, String, Option<String>, Option<i64>)> = depts
            .into_iter()
            .filter(|d| all || managed.contains(&d.0))
            .map(|(id, name, code, parent_id, _)| (id, name, code, parent_id))
            .collect();
        let mut dept_ids = if all { None } else { Some(allowed.iter().map(|d| d.0).collect::<Vec<_>>()) };
        let mut selected = None;
        if let Some(id) = dept_param {
            if !allowed.iter().any(|d| d.0 == id) {
                return Err(err(StatusCode::FORBIDDEN, "Bạn chỉ được xem số liệu của phòng mình phụ trách"));
            }
            dept_ids = Some(vec![id]);
            selected = Some(id);
        }
        let label = if let Some(id) = selected {
            allowed.iter().find(|d| d.0 == id).map(|d| d.1.clone()).unwrap_or_default()
        } else if all {
            "Toàn Ban".to_string()
        } else {
            allowed.iter().map(|d| d.1.clone()).collect::<Vec<_>>().join(", ")
        };
        Ok(Scope { all, dept_ids, selected, label, departments: allowed })
    }
}

/// `col IN (...)` theo `dept_ids`, hoặc rỗng nếu xem toàn Ban (`None`).
fn in_dept_sql(col: &str, dept_ids: &Option<Vec<i64>>) -> (String, Vec<i64>) {
    match dept_ids {
        Some(ids) if !ids.is_empty() => {
            let ph: Vec<String> = ids.iter().map(|_| "?".to_string()).collect();
            (format!(" AND {col} IN ({})", ph.join(",")), ids.clone())
        }
        _ => (String::new(), vec![]),
    }
}

// ── seed_perms ───────────────────────────────────────────────────────────────────────────────
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let perms: &[(&str, &str)] = &[
        (PERM_VIEW, "Xem bảng điều hành (số liệu các phòng mình phụ trách)"),
        (PERM_VIEW_ALL, "Xem bảng điều hành toàn Ban (mọi phòng)"),
    ];
    for (code, desc) in perms {
        sqlx::query(
            "INSERT INTO permissions (code, module, name, description) VALUES (?1, 'dashboard', ?2, ?3) \
             ON CONFLICT (code) DO NOTHING",
        )
        .bind(code)
        .bind(desc)
        .bind(desc)
        .execute(pg)
        .await?;
    }
    // roleDefaults (khớp server/modules/dashboard/index.js): director → cả 2; manager → chỉ phòng mình.
    let grants: &[(&str, &[&str])] = &[("director", &[PERM_VIEW, PERM_VIEW_ALL]), ("manager", &[PERM_VIEW])];
    for (role_code, codes) in grants {
        for code in *codes {
            sqlx::query(
                "INSERT INTO role_permissions (role_id, perm_code) \
                 SELECT r.id, ?1 FROM roles r WHERE r.code = ?2 ON CONFLICT DO NOTHING",
            )
            .bind(code)
            .bind(role_code)
            .execute(pg)
            .await?;
        }
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/dashboard", get(main_dashboard))
        .route("/api/dashboard/widgets", get(list_widgets))
        .route("/api/dashboard/boards", get(list_boards).post(create_board))
        .route("/api/dashboard/boards/{id}", get(board_detail).put(update_board).delete(delete_board))
        .route("/api/dashboard/boards/{id}/data", get(board_data))
}

fn require_csrf(headers: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(headers) {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"))
    }
}

async fn main_dashboard(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response, Response> {
    if !(user.can(PERM_VIEW) || user.can(PERM_VIEW_ALL)) {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem bảng điều hành"));
    }
    build_dashboard(&st.dashboard, &user, &q).await
}

async fn list_widgets(AuthUser(user): AuthUser) -> Response {
    let can_dash = user.can(PERM_VIEW) || user.can(PERM_VIEW_ALL);
    Json(
        WIDGETS
            .iter()
            .map(|(key, label, desc, scope, section)| {
                json!({
                    "key": key, "label": label, "description": desc, "scope": scope, "section": section,
                    "available": *scope == "personal" || can_dash,
                })
            })
            .collect::<Vec<_>>(),
    )
    .into_response()
}

/// Tính toàn bộ số liệu tổng hợp theo phạm vi (phòng) + kỳ `from..to` của người xem.
async fn build_dashboard(svc: &DashboardService, user: &User, q: &HashMap<String, String>) -> Result<Response, Response> {
    let td = today_str();
    let now = now_str();
    let from = q.get("from").filter(|s| is_date(s)).cloned().unwrap_or_else(|| format!("{}-01", &td[..7]));
    let to = q.get("to").filter(|s| is_date(s)).cloned().unwrap_or_else(|| td.clone());
    if from > to {
        return Err(bad("Ngày bắt đầu phải trước ngày kết thúc"));
    }
    let dept_param = q.get("department_id").and_then(|v| v.parse::<i64>().ok());
    let sc = svc.scope_of(user, dept_param).await?;

    let tasks = tasks_section(svc, user, &sc, &from, &to, &now).await;
    let requests = requests_section(svc, &sc, &from, &to, &now).await;
    let workflow = workflow_section(svc, &sc, &from, &to, &now).await;
    let docs = docs_section(svc, &sc, &from, &to, &td).await;
    let meetings = meetings_section(svc, &sc, &td).await;
    let timeoff = timeoff_section(svc, &sc, &td).await;

    Ok(Json(json!({
        "generated_at": now, "range": { "from": from, "to": to },
        "scope": {
            "all": sc.all, "department_id": sc.selected, "label": sc.label,
            "departments": sc.departments.iter().map(|d| json!({ "id": d.0, "name": d.1, "code": d.2, "parent_id": d.3 })).collect::<Vec<_>>(),
        },
        "tasks": tasks, "requests": requests, "workflow": workflow, "docs": docs, "meetings": meetings, "timeoff": timeoff,
    }))
    .into_response())
}

// ── CÔNG VIỆC ────────────────────────────────────────────────────────────────────────────────
async fn tasks_section(svc: &DashboardService, user: &User, sc: &Scope, from: &str, to: &str, now: &str) -> Option<Value> {
    if !svc.has_table("tasks").await {
        return None;
    }
    let (d_sql, d_p) = in_dept_sql("t.department_id", &sc.dept_ids);
    let sql = format!(
        "SELECT t.department_id AS id,
            SUM(CASE WHEN t.status IN ('todo','doing','review') THEN 1 ELSE 0 END) AS open,
            SUM(CASE WHEN t.status = 'doing' THEN 1 ELSE 0 END) AS doing,
            SUM(CASE WHEN t.status = 'review' THEN 1 ELSE 0 END) AS review,
            SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date IS NOT NULL AND t.due_date < ?1 THEN 1 ELSE 0 END) AS overdue,
            SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ?2 AND ?3 THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ?2 AND ?3 AND t.due_date IS NOT NULL THEN 1 ELSE 0 END) AS done_due,
            SUM(CASE WHEN t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ?2 AND ?3 AND t.due_date IS NOT NULL
                     AND COALESCE(t.submitted_at, t.completed_at) <= t.due_date THEN 1 ELSE 0 END) AS on_time
          FROM tasks t WHERE t.deleted_at IS NULL AND t.parent_id IS NULL{d_sql} GROUP BY t.department_id"
    );
    let mut query = sqlx::query_as::<_, (Option<i64>, i64, i64, i64, i64, i64, i64, i64)>(sqlx::AssertSqlSafe(sql))
        .bind(now)
        .bind(from)
        .bind(to);
    for p in &d_p {
        query = query.bind(p);
    }
    let rows = query.fetch_all(&svc.pg).await.unwrap_or_default();
    let by_id: HashMap<Option<i64>, (i64, i64, i64, i64, i64, i64, i64)> =
        rows.into_iter().map(|(id, open, doing, review, overdue, done, done_due, on_time)| (id, (open, doing, review, overdue, done, done_due, on_time))).collect();

    let dept_scope: Vec<&(i64, String, Option<String>, Option<i64>)> = match &sc.dept_ids {
        Some(ids) => sc.departments.iter().filter(|d| ids.contains(&d.0)).collect(),
        None => sc.departments.iter().collect(),
    };
    let zero = (0, 0, 0, 0, 0, 0, 0);
    let mut out: Vec<Value> = dept_scope
        .iter()
        .map(|dp| {
            let r = by_id.get(&Some(dp.0)).unwrap_or(&zero);
            json!({
                "id": dp.0, "name": dp.1, "code": dp.2, "parent_id": dp.3,
                "open": r.0, "doing": r.1, "review": r.2, "overdue": r.3, "done": r.4, "done_due": r.5, "on_time": r.6,
                "on_time_rate": rate(r.6, r.5),
            })
        })
        .collect();
    if sc.dept_ids.is_none() {
        if let Some(r) = by_id.get(&None) {
            out.push(json!({
                "id": Value::Null, "name": "Chưa xác định phòng", "code": "Khác", "parent_id": Value::Null,
                "open": r.0, "doing": r.1, "review": r.2, "overdue": r.3, "done": r.4, "done_due": r.5, "on_time": r.6,
                "on_time_rate": rate(r.6, r.5),
            }));
        }
    }
    let sum = |k: &str| -> i64 { out.iter().filter_map(|r| r.get(k).and_then(Value::as_i64)).sum() };
    let (open, doing, review, overdue, done, done_due, on_time) = (sum("open"), sum("doing"), sum("review"), sum("overdue"), sum("done"), sum("done_due"), sum("on_time"));

    // Xu hướng 12 tuần, kết thúc ở tuần chứa ngày "đến".
    let first_mon = add_days(&monday_of(to), -77);
    let last_sun = add_days(&monday_of(to), 6);
    let sql2 = format!(
        "SELECT substr(t.completed_at, 1, 10) AS d, t.due_date, COALESCE(t.submitted_at, t.completed_at) AS fin \
         FROM tasks t WHERE t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status = 'done' \
           AND substr(t.completed_at, 1, 10) BETWEEN ?1 AND ?2{d_sql}"
    );
    let mut q2 = sqlx::query_as::<_, (Option<String>, Option<String>, Option<String>)>(sqlx::AssertSqlSafe(sql2))
        .bind(&first_mon)
        .bind(&last_sun);
    for p in &d_p {
        q2 = q2.bind(p);
    }
    let done_rows = q2.fetch_all(&svc.pg).await.unwrap_or_default();
    let mut trend = Vec::with_capacity(12);
    for i in 0..12 {
        let wf = add_days(&first_mon, i * 7);
        let wt = add_days(&wf, 6);
        let in_w: Vec<_> = done_rows.iter().filter(|(d, _, _)| d.as_deref().map(|d| d >= wf.as_str() && d <= wt.as_str()).unwrap_or(false)).collect();
        let on_time_n = in_w.iter().filter(|(_, due, fin)| matches!((due, fin), (Some(d), Some(f)) if f <= d)).count();
        trend.push(json!({ "from": wf, "to": wt, "done": in_w.len(), "on_time": on_time_n }));
    }
    let _ = user; // suất ra link theo scope đã bỏ (đợt sau), giữ tham số cho rõ chữ ký

    Some(json!({
        "rows": out,
        "totals": { "open": open, "doing": doing, "review": review, "overdue": overdue, "done": done, "done_due": done_due, "on_time": on_time, "on_time_rate": rate(on_time, done_due) },
        "trend": trend,
    }))
}

// ── ĐỀ XUẤT ──────────────────────────────────────────────────────────────────────────────────
async fn requests_section(svc: &DashboardService, sc: &Scope, from: &str, to: &str, now: &str) -> Option<Value> {
    if !svc.has_table("req_requests").await {
        return None;
    }
    let (d_sql, d_p) = in_dept_sql("r.department_id", &sc.dept_ids);
    let sla_ok = svc.has_table("req_steps").await && svc.has_col("req_steps", "due_at").await;
    let count = |cond: &str, extra: Vec<String>| {
        let sql = format!("SELECT COUNT(*) FROM req_requests r WHERE r.deleted_at IS NULL AND {cond}{d_sql}");
        (sql, extra)
    };
    async fn run_count(svc: &DashboardService, sql: String, extra: Vec<String>, d_p: &[i64]) -> i64 {
        let mut q = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql));
        for e in &extra {
            q = q.bind(e);
        }
        for p in d_p {
            q = q.bind(p);
        }
        q.fetch_one(&svc.pg).await.unwrap_or(0)
    }
    let r_from = format!("{from} 00:00:00");
    let r_to = format!("{to} 23:59:59");
    let range_cond = "COALESCE(r.submitted_at, r.created_at) BETWEEN ?1 AND ?2";
    let overdue_cond = "r.status = 'pending' AND EXISTS (SELECT 1 FROM req_steps s WHERE s.id = r.current_step_id AND s.status = 'pending' AND s.due_at IS NOT NULL AND s.due_at < ?1)";

    let (sql_p, p_p) = count("r.status = 'pending'", vec![]);
    let pending = run_count(svc, sql_p, p_p, &d_p).await;
    let overdue = if sla_ok {
        let (sql_o, p_o) = count(overdue_cond, vec![now.to_string()]);
        run_count(svc, sql_o, p_o, &d_p).await
    } else {
        0
    };
    let (sql_r, p_r) = count("r.status = 'returned'", vec![]);
    let returned = run_count(svc, sql_r, p_r, &d_p).await;
    let (sql_s, p_s) = count(&format!("r.status <> 'draft' AND {range_cond}"), vec![r_from.clone(), r_to.clone()]);
    let submitted = run_count(svc, sql_s, p_s, &d_p).await;
    let (sql_a, p_a) = count(&format!("r.status = 'approved' AND {range_cond}"), vec![r_from.clone(), r_to.clone()]);
    let approved = run_count(svc, sql_a, p_a, &d_p).await;
    let (sql_j, p_j) = count(&format!("r.status = 'rejected' AND {range_cond}"), vec![r_from, r_to]);
    let rejected = run_count(svc, sql_j, p_j, &d_p).await;

    let sql_t = format!(
        "SELECT COALESCE(r.type_name, 'Khác') AS name, r.type_id, COUNT(*) AS n FROM req_requests r \
         WHERE r.deleted_at IS NULL AND r.status = 'pending'{d_sql} GROUP BY r.type_id ORDER BY n DESC LIMIT 6"
    );
    let mut qt = sqlx::query_as::<_, (String, Option<i64>, i64)>(sqlx::AssertSqlSafe(sql_t));
    for p in &d_p {
        qt = qt.bind(p);
    }
    let by_type = qt.fetch_all(&svc.pg).await.unwrap_or_default();

    let mut oldest = vec![];
    if svc.has_table("req_steps").await {
        let due_col = if sla_ok { ", s.due_at" } else { "" };
        let sql_old = format!(
            "SELECT r.id, r.code, r.title, r.type_name, r.requester_id, r.department_id, r.urgent, u.full_name AS requester_name, \
               s.name AS step_name, s.activated_at{due_col} \
             FROM req_requests r JOIN req_steps s ON s.id = r.current_step_id LEFT JOIN users u ON u.id = r.requester_id \
             WHERE r.deleted_at IS NULL AND r.status = 'pending'{d_sql} ORDER BY s.activated_at LIMIT 6"
        );
        let mut qo = sqlx::query(sqlx::AssertSqlSafe(sql_old));
        for p in &d_p {
            qo = qo.bind(p);
        }
        if let Ok(rows) = qo.fetch_all(&svc.pg).await {
            use sqlx::Row;
            for row in rows {
                let id: i64 = row.try_get("id").unwrap_or(0);
                let due_at: Option<String> = if sla_ok { row.try_get("due_at").ok() } else { None };
                oldest.push(json!({
                    "id": id,
                    "code": row.try_get::<Option<String>, _>("code").ok().flatten(),
                    "title": row.try_get::<String, _>("title").unwrap_or_default(),
                    "type_name": row.try_get::<Option<String>, _>("type_name").ok().flatten(),
                    "requester_name": row.try_get::<Option<String>, _>("requester_name").ok().flatten(),
                    "department_id": row.try_get::<Option<i64>, _>("department_id").ok().flatten(),
                    "step_name": row.try_get::<Option<String>, _>("step_name").ok().flatten(),
                    "overdue": due_at.as_deref().map(|d| d < now).unwrap_or(false),
                    "link": format!("/requests/{id}"),
                }));
            }
        }
    }

    Some(json!({
        "totals": { "pending": pending, "overdue": overdue, "returned": returned, "submitted": submitted, "approved": approved, "rejected": rejected },
        "by_type": by_type.into_iter().map(|(name, type_id, n)| json!({ "name": name, "type_id": type_id, "n": n })).collect::<Vec<_>>(),
        "oldest": oldest,
    }))
}

// ── QUY TRÌNH (hoãn — `wf_jobs`/`wf_templates` chưa port sang Rust) ───────────────────────────
async fn workflow_section(svc: &DashboardService, sc: &Scope, _from: &str, _to: &str, _now: &str) -> Option<Value> {
    let _ = sc;
    if !svc.has_tables(&["wf_jobs", "wf_templates"]).await {
        return None;
    }
    // Bảng tồn tại (đợt port workflow sau) nhưng phần tổng hợp theo bước CHƯA port ở đợt này — [~] treo.
    Some(json!({ "totals": { "active": 0, "overdue": 0, "done": 0, "failed": 0 }, "templates": [], "note": "[~] treo — chưa port tổng hợp workflow" }))
}

// ── VĂN BẢN ĐẾN ──────────────────────────────────────────────────────────────────────────────
async fn docs_section(svc: &DashboardService, sc: &Scope, from: &str, to: &str, td: &str) -> Option<Value> {
    if !svc.has_table("doc_incoming").await {
        return None;
    }
    let (d_sql, d_p) = in_dept_sql("i.main_dept_id", &sc.dept_ids);
    const OPEN: &str = "i.status IN ('registered','pending_direction','processing')";
    async fn run_count(svc: &DashboardService, sql: String, extra: Vec<String>, d_p: &[i64]) -> i64 {
        let mut q = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql));
        for e in &extra {
            q = q.bind(e);
        }
        for p in d_p {
            q = q.bind(p);
        }
        q.fetch_one(&svc.pg).await.unwrap_or(0)
    }
    let open = run_count(svc, format!("SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND {OPEN}{d_sql}"), vec![], &d_p).await;
    let overdue = run_count(
        svc,
        format!("SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND {OPEN} AND i.due_date IS NOT NULL AND i.due_date < ?1{d_sql}"),
        vec![td.to_string()],
        &d_p,
    )
    .await;
    let due_soon = run_count(
        svc,
        format!("SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND {OPEN} AND i.due_date IS NOT NULL AND i.due_date BETWEEN ?1 AND ?2{d_sql}"),
        vec![td.to_string(), add_days(td, 3)],
        &d_p,
    )
    .await;
    let received = run_count(
        svc,
        format!("SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND i.received_date BETWEEN ?1 AND ?2{d_sql}"),
        vec![from.to_string(), to.to_string()],
        &d_p,
    )
    .await;

    // Danh sách quá hạn — CHỈ văn bản thường (secrecy = 'normal'); văn bản mật cần can_view chi tiết
    // của module docs (chưa gọi lại ở đợt này — [~] treo, xem ghi chú đầu tệp).
    let sql_list = format!(
        "SELECT i.id, i.number, i.year, i.symbol, i.issuer, i.summary, i.due_date, i.main_user_id, i.main_dept_id, \
           u.full_name AS main_user_name, dp.name AS main_dept_name \
         FROM doc_incoming i LEFT JOIN users u ON u.id = i.main_user_id LEFT JOIN departments dp ON dp.id = i.main_dept_id \
         WHERE i.deleted_at IS NULL AND {OPEN} AND i.due_date IS NOT NULL AND i.due_date < ?1 AND i.secrecy = 'normal'{d_sql} \
         ORDER BY i.due_date LIMIT 8"
    );
    let mut ql = sqlx::query(sqlx::AssertSqlSafe(sql_list)).bind(td);
    for p in &d_p {
        ql = ql.bind(p);
    }
    use sqlx::Row;
    let mut list = vec![];
    if let Ok(rows) = ql.fetch_all(&svc.pg).await {
        for row in rows {
            let due_date: String = row.try_get("due_date").unwrap_or_default();
            let days_late = parse_ymd(td).zip(parse_ymd(&due_date)).map(|(a, b)| (a - b).whole_days()).unwrap_or(0);
            let id: i64 = row.try_get("id").unwrap_or(0);
            list.push(json!({
                "id": id,
                "number": row.try_get::<i64, _>("number").unwrap_or(0),
                "year": row.try_get::<i64, _>("year").unwrap_or(0),
                "symbol": row.try_get::<Option<String>, _>("symbol").ok().flatten(),
                "issuer": row.try_get::<String, _>("issuer").unwrap_or_default(),
                "summary": row.try_get::<String, _>("summary").unwrap_or_default(),
                "due_date": due_date, "days_late": days_late,
                "main_user_name": row.try_get::<Option<String>, _>("main_user_name").ok().flatten(),
                "main_dept_name": row.try_get::<Option<String>, _>("main_dept_name").ok().flatten(),
                "link": format!("/docs/incoming/{id}"),
            }));
        }
    }
    Some(json!({ "totals": { "open": open, "overdue": overdue, "due_soon": due_soon, "received": received }, "overdue_list": list }))
}

// ── LỊCH HỌP TUẦN NÀY ────────────────────────────────────────────────────────────────────────
async fn meetings_section(svc: &DashboardService, sc: &Scope, td: &str) -> Option<Value> {
    if !svc.has_table("mt_meetings").await {
        return None;
    }
    let mon = monday_of(td);
    let sun = add_days(&mon, 6);
    let has_rooms = svc.has_table("mt_rooms").await;
    let room_join = if has_rooms { "LEFT JOIN mt_rooms rm ON rm.id = m.room_id" } else { "" };
    let room_col = if has_rooms { "rm.name" } else { "NULL" };
    let (dept_cond, dept_p) = match &sc.dept_ids {
        Some(ids) if !ids.is_empty() => {
            let ph: Vec<String> = ids.iter().map(|_| "?".to_string()).collect();
            (format!(" AND (m.department_id IN ({}) OR m.in_week_schedule = 1 OR m.all_staff = 1)", ph.join(",")), ids.clone())
        }
        _ => (String::new(), vec![]),
    };
    let sql = format!(
        "SELECT m.id, m.title, m.start_at, m.end_at, m.location, m.chair_text, m.department_id, {room_col} AS room_name, \
           u.full_name AS chair_name, dp.name AS department_name \
         FROM mt_meetings m {room_join} LEFT JOIN users u ON u.id = m.chair_id LEFT JOIN departments dp ON dp.id = m.department_id \
         WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.start_at BETWEEN ?1 AND ?2{dept_cond} ORDER BY m.start_at"
    );
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql)).bind(format!("{mon} 00:00:00")).bind(format!("{sun} 23:59:59"));
    for p in &dept_p {
        q = q.bind(p);
    }
    use sqlx::Row;
    let mut items = vec![];
    if let Ok(rows) = q.fetch_all(&svc.pg).await {
        for row in rows {
            let id: i64 = row.try_get("id").unwrap_or(0);
            let start_at: String = row.try_get("start_at").unwrap_or_default();
            let room_name: Option<String> = row.try_get::<Option<String>, _>("room_name").ok().flatten();
            let location: Option<String> = row.try_get::<Option<String>, _>("location").ok().flatten();
            let chair_name: Option<String> = row.try_get::<Option<String>, _>("chair_name").ok().flatten();
            let chair_text: Option<String> = row.try_get::<Option<String>, _>("chair_text").ok().flatten();
            items.push(json!({
                "id": id, "title": row.try_get::<String, _>("title").unwrap_or_default(),
                "start_at": start_at.clone(), "end_at": row.try_get::<Option<String>, _>("end_at").ok().flatten(),
                "place": room_name.or(location).unwrap_or_default(),
                "chair": chair_name.or(chair_text).unwrap_or_default(),
                "department_name": row.try_get::<Option<String>, _>("department_name").ok().flatten(),
                "link": format!("/meetings/{id}"),
            }));
        }
    }
    let mut days = vec![];
    for i in 0..7 {
        let dd = add_days(&mon, i);
        let n = items.iter().filter(|m| m["start_at"].as_str().map(|s| s.starts_with(&dd)).unwrap_or(false)).count();
        days.push(json!({ "date": dd, "n": n }));
    }
    let today_n = items.iter().filter(|m| m["start_at"].as_str().map(|s| s.starts_with(td)).unwrap_or(false)).count();
    Some(json!({ "from": mon, "to": sun, "total": items.len(), "today": today_n, "days": days, "items": items.iter().take(40).collect::<Vec<_>>(), "link": "/meetings" }))
}

// ── NGHỈ PHÉP, CÔNG TÁC HÔM NAY (hoãn — `to_requests`/`to_request_days` chưa port sang Rust) ──
async fn timeoff_section(svc: &DashboardService, sc: &Scope, td: &str) -> Option<Value> {
    let _ = sc;
    let _ = td;
    if !svc.has_tables(&["to_requests", "to_request_days"]).await {
        return None;
    }
    Some(json!({ "date": td, "total": 0, "headcount": 0, "pending": 0, "items": [], "note": "[~] treo — chưa port tổng hợp nghỉ phép" }))
}

// ── BẢNG TÙY CHỈNH ───────────────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow, Clone)]
struct BoardRow {
    id: i64,
    name: String,
    description: Option<String>,
    owner_id: i64,
    widgets: String,
    preset: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
}

async fn board_shares(pg: &PgPool, id: i64) -> Vec<(String, i64)> {
    sqlx::query_as("SELECT kind, target_id FROM dash_board_shares WHERE board_id = ?1").bind(id).fetch_all(pg).await.unwrap_or_default()
}
fn can_view_board(user: &User, b: &BoardRow, shares: &[(String, i64)]) -> bool {
    if b.owner_id == user.id {
        return true;
    }
    shares.iter().any(|(kind, target)| {
        (kind == "user" && *target == user.id) || (kind == "dept" && user.department_id == Some(*target))
    })
}
fn parse_widgets(raw: &str) -> Vec<Value> {
    serde_json::from_str::<Value>(raw).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default()
}
fn clean_widgets(list: &[Value]) -> Result<Vec<Value>, Response> {
    let keys = widget_keys();
    let ws: Vec<Value> = list
        .iter()
        .filter(|w| w.get("key").and_then(Value::as_str).map(|k| keys.contains(&k)).unwrap_or(false))
        .map(|w| {
            let key = w.get("key").and_then(Value::as_str).unwrap_or_default();
            let size = if w.get("size").and_then(Value::as_str) == Some("full") { "full" } else { "half" };
            json!({ "key": key, "size": size })
        })
        .collect();
    if ws.len() > MAX_WIDGETS {
        return Err(bad(format!("Mỗi bảng tối đa {MAX_WIDGETS} widget")));
    }
    Ok(ws)
}
async fn board_json(pg: &PgPool, b: &BoardRow, user: &User) -> Value {
    let shares = board_shares(pg, b.id).await;
    let owner_name: Option<String> = sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?1").bind(b.owner_id).fetch_optional(pg).await.ok().flatten();
    json!({
        "id": b.id, "name": b.name, "description": b.description, "owner_id": b.owner_id,
        "preset": b.preset.clone().unwrap_or_else(|| "month".to_string()),
        "owner_name": owner_name, "widgets": parse_widgets(&b.widgets), "can_edit": b.owner_id == user.id,
        "created_at": b.created_at, "updated_at": b.updated_at,
        "share_users": shares.iter().filter(|(k, _)| k == "user").map(|(_, t)| *t).collect::<Vec<_>>(),
        "share_depts": shares.iter().filter(|(k, _)| k == "dept").map(|(_, t)| *t).collect::<Vec<_>>(),
    })
}
async fn set_shares(pg: &PgPool, id: i64, users: &[i64], depts: &[i64]) {
    let _ = sqlx::query("DELETE FROM dash_board_shares WHERE board_id = ?1").bind(id).execute(pg).await;
    let valid_u: std::collections::HashSet<i64> =
        sqlx::query_scalar("SELECT id FROM users WHERE deleted_at IS NULL AND COALESCE(account_type, 'staff') = 'staff'").fetch_all(pg).await.unwrap_or_default().into_iter().collect();
    let valid_d: std::collections::HashSet<i64> = sqlx::query_scalar("SELECT id FROM departments WHERE deleted_at IS NULL").fetch_all(pg).await.unwrap_or_default().into_iter().collect();
    let mut uu: Vec<i64> = users.to_vec();
    uu.sort_unstable();
    uu.dedup();
    for u in uu {
        if valid_u.contains(&u) {
            let _ = sqlx::query("INSERT OR IGNORE INTO dash_board_shares (board_id, kind, target_id) VALUES (?1, 'user', ?2)").bind(id).bind(u).execute(pg).await;
        }
    }
    let mut dd: Vec<i64> = depts.to_vec();
    dd.sort_unstable();
    dd.dedup();
    for d in dd {
        if valid_d.contains(&d) {
            let _ = sqlx::query("INSERT OR IGNORE INTO dash_board_shares (board_id, kind, target_id) VALUES (?1, 'dept', ?2)").bind(id).bind(d).execute(pg).await;
        }
    }
}
fn i64_arr(v: &Value) -> Vec<i64> {
    v.as_array().map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default()
}

async fn get_board(st: &AppState, user: &User, id: i64) -> Result<BoardRow, Response> {
    let Some(b): Option<BoardRow> = sqlx::query_as("SELECT id, name, description, owner_id, widgets, preset, created_at, updated_at FROM dash_boards WHERE id = ?1 AND deleted_at IS NULL")
        .bind(id)
        .fetch_optional(&st.pg)
        .await
        .map_err(|_| ise())?
    else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy bảng điều hành"));
    };
    let shares = board_shares(&st.pg, id).await;
    if !can_view_board(user, &b, &shares) {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy bảng điều hành"));
    }
    Ok(b)
}

async fn list_boards(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    let rows: Vec<BoardRow> = sqlx::query_as(
        "SELECT b.id, b.name, b.description, b.owner_id, b.widgets, b.preset, b.created_at, b.updated_at FROM dash_boards b \
         WHERE b.deleted_at IS NULL AND (b.owner_id = ?1 OR EXISTS ( \
           SELECT 1 FROM dash_board_shares s WHERE s.board_id = b.id AND ((s.kind = 'user' AND s.target_id = ?1) OR (s.kind = 'dept' AND s.target_id = ?2)))) \
         ORDER BY b.owner_id <> ?1, b.name",
    )
    .bind(user.id)
    .bind(user.department_id.unwrap_or(-1))
    .fetch_all(&st.pg)
    .await
    .map_err(|_| ise())?;
    let mut out = vec![];
    for b in &rows {
        out.push(board_json(&st.pg, b, &user).await);
    }
    Ok(Json(out).into_response())
}

async fn create_board(State(st): State<AppState>, AuthUser(user): AuthUser, headers: HeaderMap, Json(b): Json<Value>) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let name = b.get("name").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or_else(|| bad("Thiếu tên bảng"))?;
    if name.chars().count() > 120 {
        return Err(bad("Tên bảng tối đa 120 ký tự"));
    }
    let description = b.get("description").and_then(Value::as_str);
    let preset = b.get("preset").and_then(Value::as_str).filter(|p| ["month", "last_month", "quarter", "year", "d30", "d90"].contains(p));
    let default_widgets = json!([{ "key": "my_work", "size": "full" }]);
    let widgets_in = b.get("widgets").and_then(Value::as_array).cloned().unwrap_or_else(|| default_widgets.as_array().unwrap().clone());
    let widgets = clean_widgets(&widgets_in)?;
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dash_boards WHERE owner_id = ?1 AND deleted_at IS NULL").bind(user.id).fetch_one(&st.pg).await.unwrap_or(0);
    if count >= 30 {
        return Err(bad("Mỗi người tối đa 30 bảng"));
    }
    let t = now_str();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO dash_boards (name, description, owner_id, widgets, preset, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6) RETURNING id",
    )
    .bind(name)
    .bind(description)
    .bind(user.id)
    .bind(serde_json::to_string(&widgets).unwrap_or_else(|_| "[]".into()))
    .bind(preset)
    .bind(&t)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    set_shares(&st.pg, id, &i64_arr(b.get("share_users").unwrap_or(&Value::Null)), &i64_arr(b.get("share_depts").unwrap_or(&Value::Null))).await;
    Ok(Json(json!({ "id": id })).into_response())
}

async fn board_detail(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<i64>) -> Result<Response, Response> {
    let b = get_board(&st, &user, id).await?;
    Ok(Json(board_json(&st.pg, &b, &user).await).into_response())
}

async fn update_board(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<i64>, headers: HeaderMap, Json(b): Json<Value>) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let board = get_board(&st, &user, id).await?;
    if board.owner_id != user.id {
        return Err(err(StatusCode::FORBIDDEN, "Chỉ người tạo bảng được sửa"));
    }
    let name = b.get("name").and_then(Value::as_str).unwrap_or(&board.name).to_string();
    let description = b.get("description").and_then(Value::as_str).map(str::to_string).or_else(|| board.description.clone());
    let preset = b.get("preset").and_then(Value::as_str).filter(|p| ["month", "last_month", "quarter", "year", "d30", "d90"].contains(p)).map(str::to_string).or_else(|| board.preset.clone());
    let widgets_json = if let Some(arr) = b.get("widgets").and_then(Value::as_array) {
        serde_json::to_string(&clean_widgets(arr)?).unwrap_or_else(|_| board.widgets.clone())
    } else {
        board.widgets.clone()
    };
    sqlx::query("UPDATE dash_boards SET name = ?1, description = ?2, preset = ?3, widgets = ?4, updated_at = ?5 WHERE id = ?6")
        .bind(&name)
        .bind(&description)
        .bind(&preset)
        .bind(&widgets_json)
        .bind(now_str())
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    if b.get("share_users").is_some() || b.get("share_depts").is_some() {
        let cur = board_shares(&st.pg, id).await;
        let users = b.get("share_users").map(i64_arr).unwrap_or_else(|| cur.iter().filter(|(k, _)| k == "user").map(|(_, t)| *t).collect());
        let depts = b.get("share_depts").map(i64_arr).unwrap_or_else(|| cur.iter().filter(|(k, _)| k == "dept").map(|(_, t)| *t).collect());
        set_shares(&st.pg, id, &users, &depts).await;
    }
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn delete_board(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<i64>, headers: HeaderMap) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let board = get_board(&st, &user, id).await?;
    if board.owner_id != user.id {
        return Err(err(StatusCode::FORBIDDEN, "Chỉ người tạo bảng được xóa"));
    }
    sqlx::query("UPDATE dash_boards SET deleted_at = ?1 WHERE id = ?2").bind(now_str()).bind(id).execute(&st.pg).await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Số liệu của bảng tùy chỉnh — tính theo quyền của NGƯỜI XEM (không phải người tạo bảng).
async fn board_data(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Result<Response, Response> {
    let b = get_board(&st, &user, id).await?;
    let widgets = parse_widgets(&b.widgets);
    let keys: Vec<&str> = widgets.iter().filter_map(|w| w.get("key").and_then(Value::as_str)).collect();
    let need_dash = keys.iter().any(|k| WIDGETS.iter().any(|w| w.0 == *k && w.3 == "dashboard"));
    let mut dash: Option<Value> = None;
    let mut dash_error: Option<String> = None;
    if need_dash {
        if !(user.can(PERM_VIEW) || user.can(PERM_VIEW_ALL)) {
            dash_error = Some("Bạn chưa có quyền xem số liệu bảng điều hành".to_string());
        } else {
            match build_dashboard(&st.dashboard, &user, &q).await {
                Ok(resp) => {
                    let (_, body) = resp.into_parts();
                    if let Ok(bytes) = axum::body::to_bytes(body, usize::MAX).await {
                        dash = serde_json::from_slice(&bytes).ok();
                    }
                }
                Err(_) => dash_error = Some("Không tính được số liệu".to_string()),
            }
        }
    }
    // my_work (tổng hợp mọi module) — [~] treo, chưa có bên Rust.
    let my_work: Option<Value> = if keys.contains(&"my_work") { Some(json!([])) } else { None };
    Ok(Json(json!({
        "board": board_json(&st.pg, &b, &user).await,
        "range": dash.as_ref().and_then(|d| d.get("range")).cloned(),
        "scope": dash.as_ref().and_then(|d| d.get("scope")).cloned(),
        "generated_at": now_str(),
        "dashboard": dash, "dashboard_error": dash_error, "my_work": my_work,
    }))
    .into_response())
}
