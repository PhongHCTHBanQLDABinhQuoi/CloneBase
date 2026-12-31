//! Module **BẢNG ĐIỀU HÀNH** — port từ `server/modules/dashboard/index.js` (ngang Node).
//!
//! CHỈ ĐỌC số liệu của phân hệ khác (kiểm `sqlite_master` trước khi truy vấn); phần nào đọc lỗi trả
//! `{"error": …}` như `safe()` của Node, không trả số 0 giả. Bảng riêng: `dash_boards`,
//! `dash_board_shares`.
//!
//! KIỂM QUYỀN 2 TẦNG:
//!   1) per-request: `dashboard.view` / `dashboard.view_all`; tài khoản khách phải được mở module.
//!   2) per-object: lọc theo phòng phụ trách; từng đề xuất/văn bản/cuộc họp trong danh sách gọi lại
//!      `can_view` của module chủ quản; bảng tùy chỉnh chỉ chủ sở hữu hoặc người được chia sẻ.
//!
//! "Việc cần tôi xử lý" (`my_work`) gom từ mọi phân hệ: tuyến lõi `home` đã bật ⇒ tính TẠI CHỖ
//! bằng `core_home::blocks`; chưa bật ⇒ hỏi `GET /api/home/summary` của Node bằng đúng cookie
//! phiên của người xem (Node tự kiểm quyền).

use crate::auth::{csrf_ok, err, AuthUser};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use platform_core::{PgPool, User};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use time::{Date, Duration, Month, OffsetDateTime, UtcOffset};

mod extra;
pub(crate) use extra::start_digest;

pub const PERM_VIEW: &str = "dashboard.view";
pub const PERM_VIEW_ALL: &str = "dashboard.view_all";
const MAX_WIDGETS: usize = 24;
const PRESETS: &[&str] = &["month", "last_month", "quarter", "year", "d30", "d90"];
const SECTION_ERROR: &str = "Không đọc được số liệu của phân hệ này";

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

fn ise() -> Response {
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("dashboard: {e}");
    ise()
}
fn bad(msg: impl Into<String>) -> Response {
    err(StatusCode::BAD_REQUEST, &msg.into())
}
/// Lỗi trường của biểu mẫu bảng: kèm `details` theo trường như `validate` của Node.
fn bad_field(msg: String) -> Response {
    let field = if msg.starts_with("Tên bảng") { "name" } else if msg.starts_with("description") { "description" } else { "preset" };
    (StatusCode::BAD_REQUEST, Json(json!({ "error": msg, "details": { field: msg } }))).into_response()
}
fn forbidden(msg: &str) -> Response {
    err(StatusCode::FORBIDDEN, msg)
}

// ── Thời gian (chuỗi địa phương GMT+7, khớp now()/today() Node) ──────────────────────────────
fn now_str() -> String {
    let d = OffsetDateTime::now_utc().to_offset(UtcOffset::from_hms(7, 0, 0).expect("offset hợp lệ"));
    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        d.year(), d.month() as u8, d.day(), d.hour(), d.minute(), d.second()
    )
}
fn parse_ymd(s: &str) -> Option<Date> {
    let y: i32 = s.get(0..4)?.parse().ok()?;
    let m: u8 = s.get(5..7)?.parse().ok()?;
    let d: u8 = s.get(8..10)?.parse().ok()?;
    Date::from_calendar_date(y, Month::try_from(m).ok()?, d).ok()
}
fn ymd(d: Date) -> String {
    format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())
}
fn add_days(s: &str, n: i64) -> String {
    parse_ymd(s).map(|d| ymd(d + Duration::days(n))).unwrap_or_else(|| s.to_string())
}
/// Thứ Hai của tuần chứa ngày `s`.
fn monday_of(s: &str) -> String {
    parse_ymd(s)
        .map(|d| ymd(d - Duration::days(d.weekday().number_days_from_monday() as i64)))
        .unwrap_or_else(|| s.to_string())
}
fn is_date(s: &str) -> bool {
    s.len() == 10 && parse_ymd(s).is_some()
}
fn rate(a: i64, b: i64) -> Option<f64> {
    (b != 0).then(|| (a as f64 / b as f64 * 1000.0).round() / 10.0)
}

// ── Truy vấn ─────────────────────────────────────────────────────────────────────────────────
/// Tham số bind theo đúng thứ tự dấu `?` trong SQL.
#[derive(Clone)]
enum P {
    S(String),
    I(i64),
}
fn s(v: &str) -> P {
    P::S(v.to_string())
}

#[derive(Clone)]
pub struct DashboardService {
    pub pg: PgPool,
}

struct Scope {
    all: bool,
    dept_ids: Option<Vec<i64>>,
    selected: Option<i64>,
    label: String,
    departments: Vec<(i64, String, Option<String>, Option<i64>)>,
}

impl Scope {
    /// ` AND col IN (…)` theo phạm vi phòng; rỗng khi xem toàn Ban. Danh sách rỗng ⇒ không thấy gì.
    fn in_dept(&self, col: &str) -> (String, Vec<P>) {
        match &self.dept_ids {
            None => (String::new(), vec![]),
            Some(ids) if ids.is_empty() => (" AND 0".to_string(), vec![]),
            Some(ids) => (
                format!(" AND {col} IN ({})", vec!["?"; ids.len()].join(",")),
                ids.iter().map(|i| P::I(*i)).collect(),
            ),
        }
    }
}

type Section = Result<Option<Value>, sqlx::Error>;

fn section(name: &str, r: Section) -> Value {
    match r {
        Ok(v) => v.unwrap_or(Value::Null),
        Err(e) => {
            tracing::error!("dashboard {name}: {e}");
            json!({ "error": SECTION_ERROR })
        }
    }
}
fn int(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(Value::as_i64).unwrap_or(0)
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or_default()
}
/// Chuỗi truy vấn của liên kết (giá trị chỉ gồm số, ngày và từ khóa cố định).
fn qs(pairs: &[(&str, Option<String>)]) -> String {
    let q: Vec<String> = pairs
        .iter()
        .filter_map(|(k, v)| v.as_ref().filter(|v| !v.is_empty()).map(|v| format!("{k}={v}")))
        .collect();
    if q.is_empty() {
        String::new()
    } else {
        format!("?{}", q.join("&"))
    }
}
fn some(v: &str) -> Option<String> {
    Some(v.to_string())
}

impl DashboardService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    async fn scalar(&self, sql: String, ps: &[P]) -> Result<i64, sqlx::Error> {
        let mut q = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql));
        for p in ps {
            q = match p {
                P::S(v) => q.bind(v.clone()),
                P::I(v) => q.bind(*v),
            };
        }
        q.fetch_one(&self.pg).await
    }
    /// SQL trả MỘT cột `json_object(…)` mỗi dòng.
    async fn rows(&self, sql: String, ps: &[P]) -> Result<Vec<Value>, sqlx::Error> {
        let mut q = sqlx::query_scalar::<_, String>(sqlx::AssertSqlSafe(sql));
        for p in ps {
            q = match p {
                P::S(v) => q.bind(v.clone()),
                P::I(v) => q.bind(*v),
            };
        }
        Ok(q.fetch_all(&self.pg).await?.iter().filter_map(|r| serde_json::from_str(r).ok()).collect())
    }

    async fn has_tables(&self, names: &[&str]) -> Result<bool, sqlx::Error> {
        for n in names {
            if self.scalar("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?".into(), &[s(n)]).await? == 0 {
                return Ok(false);
            }
        }
        Ok(true)
    }
    async fn has_col(&self, table: &str, col: &str) -> Result<bool, sqlx::Error> {
        Ok(self.scalar("SELECT COUNT(*) FROM pragma_table_info(?) WHERE name = ?".into(), &[s(table), s(col)]).await? > 0)
    }

    /// Phạm vi phòng được xem — `view_all` ⇒ toàn Ban; ngược lại chỉ các phòng mình phụ trách.
    async fn scope_of(&self, user: &User, dept_param: Option<i64>) -> Result<Scope, (StatusCode, String)> {
        let all = user.can(PERM_VIEW_ALL);
        let managed = &user.managed_dept_ids;
        if !all && managed.is_empty() {
            return Err((StatusCode::FORBIDDEN, "Bạn chưa được phân công phụ trách phòng nào nên chưa có số liệu để xem".into()));
        }
        let depts: Vec<(i64, String, Option<String>, Option<i64>)> = sqlx::query_as(
            "SELECT id, name, code, parent_id FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name",
        )
        .fetch_all(&self.pg)
        .await
        .map_err(|e| {
            tracing::error!("dashboard scope: {e}");
            (StatusCode::INTERNAL_SERVER_ERROR, "Không tính được số liệu".to_string())
        })?;
        let allowed: Vec<_> = depts.into_iter().filter(|d| all || managed.contains(&d.0)).collect();
        let mut dept_ids = if all { None } else { Some(allowed.iter().map(|d| d.0).collect::<Vec<_>>()) };
        let mut selected = None;
        if let Some(id) = dept_param {
            if !allowed.iter().any(|d| d.0 == id) {
                return Err((StatusCode::FORBIDDEN, "Bạn chỉ được xem số liệu của phòng mình phụ trách".into()));
            }
            dept_ids = Some(vec![id]);
            selected = Some(id);
        }
        let label = match selected {
            Some(id) => allowed.iter().find(|d| d.0 == id).map(|d| d.1.clone()).unwrap_or_default(),
            None if all => "Toàn Ban".to_string(),
            None => allowed.iter().map(|d| d.1.clone()).collect::<Vec<_>>().join(", "),
        };
        Ok(Scope { all, dept_ids, selected, label, departments: allowed })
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
    extra::routes(Router::new())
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
        Err(forbidden("thiếu header X-Requested-With: qtdh"))
    }
}
fn can_dash(user: &User) -> bool {
    user.can(PERM_VIEW) || user.can(PERM_VIEW_ALL)
}
/// Tài khoản khách chỉ dùng được module được mở (khớp `apiGuard` của Node).
async fn guard_guest(pg: &PgPool, user: &User) -> Result<(), Response> {
    let row: Option<(Option<String>, Option<String>)> =
        sqlx::query_as("SELECT account_type, allowed_modules FROM users WHERE id = ?")
            .bind(user.id)
            .fetch_optional(pg)
            .await
            .map_err(db_err)?;
    let Some((kind, allowed)) = row else { return Err(forbidden("Tài khoản không hợp lệ")) };
    if kind.as_deref() != Some("guest") {
        return Ok(());
    }
    let mods: Vec<String> = allowed.and_then(|a| serde_json::from_str(&a).ok()).unwrap_or_default();
    if mods.iter().any(|m| m == "dashboard") {
        Ok(())
    } else {
        Err(forbidden("Tài khoản khách không được dùng chức năng này"))
    }
}

async fn main_dashboard(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response, Response> {
    guard_guest(&st.pg, &user).await?;
    if !can_dash(&user) {
        return Err(forbidden("Bạn không có quyền thực hiện thao tác này"));
    }
    let data = build_dashboard(&st.dashboard, &user, &q).await.map_err(|(code, msg)| err(code, &msg))?;
    Ok(Json(data).into_response())
}

async fn list_widgets(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    guard_guest(&st.pg, &user).await?;
    let can = can_dash(&user);
    let list: Vec<Value> = WIDGETS
        .iter()
        .map(|(key, label, desc, scope, sec)| {
            let mut w = json!({
                "key": key, "label": label, "description": desc, "scope": scope,
                "available": *scope == "personal" || can,
            });
            if !sec.is_empty() {
                w["section"] = json!(sec);
            }
            w
        })
        .collect();
    Ok(Json(list).into_response())
}

/// Toàn bộ số liệu tổng hợp theo phạm vi (phòng) + kỳ `from..to` của người xem.
async fn build_dashboard(
    svc: &DashboardService,
    user: &User,
    q: &HashMap<String, String>,
) -> Result<Value, (StatusCode, String)> {
    let now = now_str();
    let td = now[..10].to_string();
    let from = q.get("from").filter(|v| is_date(v)).cloned().unwrap_or_else(|| format!("{}-01", &td[..7]));
    let to = q.get("to").filter(|v| is_date(v)).cloned().unwrap_or_else(|| td.clone());
    if from > to {
        return Err((StatusCode::BAD_REQUEST, "Ngày bắt đầu phải trước ngày kết thúc".into()));
    }
    let dept_param = match q.get("department_id").filter(|v| !v.is_empty()) {
        // Giá trị không phải số ⇒ coi như phòng ngoài phạm vi (fail-closed).
        Some(v) => Some(v.parse::<i64>().unwrap_or(-1)),
        None => None,
    };
    let sc = svc.scope_of(user, dept_param).await?;

    let tasks = section("tasks", tasks_section(svc, user, &sc, &from, &to, &now).await);
    let requests = section("requests", requests_section(svc, user, &sc, &from, &to, &now).await);
    let workflow = section("workflow", workflow_section(svc, &sc, &from, &to, &now).await);
    let docs = section("docs", docs_section(svc, user, &sc, &from, &to, &td).await);
    let meetings = section("meetings", meetings_section(svc, user, &sc, &td).await);
    let timeoff = section("timeoff", timeoff_section(svc, &sc, &td).await);

    Ok(json!({
        "generated_at": now, "range": { "from": from, "to": to },
        "scope": {
            "all": sc.all, "department_id": sc.selected, "label": sc.label,
            "departments": sc.departments.iter().map(|d| json!({ "id": d.0, "name": d.1, "code": d.2, "parent_id": d.3 })).collect::<Vec<_>>(),
        },
        "tasks": tasks, "requests": requests, "workflow": workflow, "docs": docs, "meetings": meetings, "timeoff": timeoff,
    }))
}

// ── CÔNG VIỆC ────────────────────────────────────────────────────────────────────────────────
const TASK_KEYS: [&str; 7] = ["open", "doing", "review", "overdue", "done", "done_due", "on_time"];

async fn tasks_section(svc: &DashboardService, user: &User, sc: &Scope, from: &str, to: &str, now: &str) -> Section {
    if !svc.has_tables(&["tasks"]).await? {
        return Ok(None);
    }
    let (d_sql, d_p) = sc.in_dept("t.department_id");
    let link_scope = if user.can("tasks.view_all") { "all" } else { "dept" };
    let link = |extra: Vec<(&str, Option<String>)>| {
        let mut p = vec![("scope", some(link_scope)), ("view", some("list"))];
        p.extend(extra);
        format!("/tasks{}", qs(&p))
    };
    const IN_RANGE: &str = "t.status = 'done' AND substr(t.completed_at, 1, 10) BETWEEN ? AND ?";
    let sql = format!(
        "SELECT json_object('id', t.department_id,
            'open', SUM(CASE WHEN t.status IN ('todo','doing','review') THEN 1 ELSE 0 END),
            'doing', SUM(CASE WHEN t.status = 'doing' THEN 1 ELSE 0 END),
            'review', SUM(CASE WHEN t.status = 'review' THEN 1 ELSE 0 END),
            'overdue', SUM(CASE WHEN t.status IN ('todo','doing') AND t.due_date IS NOT NULL AND t.due_date < ? THEN 1 ELSE 0 END),
            'done', SUM(CASE WHEN {IN_RANGE} THEN 1 ELSE 0 END),
            'done_due', SUM(CASE WHEN {IN_RANGE} AND t.due_date IS NOT NULL THEN 1 ELSE 0 END),
            'on_time', SUM(CASE WHEN {IN_RANGE} AND t.due_date IS NOT NULL AND COALESCE(t.submitted_at, t.completed_at) <= t.due_date THEN 1 ELSE 0 END))
          FROM tasks t WHERE t.deleted_at IS NULL AND t.parent_id IS NULL{d_sql} GROUP BY t.department_id"
    );
    let mut ps = vec![s(now), s(from), s(to), s(from), s(to), s(from), s(to)];
    ps.extend(d_p.clone());
    let by_id: HashMap<Option<i64>, Value> =
        svc.rows(sql, &ps).await?.into_iter().map(|r| (r["id"].as_i64(), r)).collect();

    let row = |id: Option<i64>, name: &str, code: Option<&str>, parent: Option<i64>| {
        let mut m = Map::new();
        let found = by_id.get(&id);
        for k in TASK_KEYS {
            m.insert(k.into(), json!(found.map(|r| int(r, k)).unwrap_or(0)));
        }
        let (on_time, done_due) = (m["on_time"].as_i64().unwrap_or(0), m["done_due"].as_i64().unwrap_or(0));
        m.insert("id".into(), json!(id));
        m.insert("name".into(), json!(name));
        m.insert("code".into(), json!(code));
        m.insert("parent_id".into(), json!(parent));
        m.insert("on_time_rate".into(), json!(rate(on_time, done_due)));
        m
    };

    let mut out = vec![];
    for d in sc.departments.iter().filter(|d| sc.dept_ids.as_ref().map(|i| i.contains(&d.0)).unwrap_or(true)) {
        let mut m = row(Some(d.0), &d.1, d.2.as_deref(), d.3);
        let dep = some(&d.0.to_string());
        m.insert("links".into(), json!({
            "open": link(vec![("department_id", dep.clone()), ("status", some("open"))]),
            "overdue": link(vec![("department_id", dep.clone()), ("status", some("open")), ("overdue", some("1"))]),
            "done": link(vec![("department_id", dep), ("status", some("done")), ("done_from", some(from)), ("done_to", some(to))]),
        }));
        out.push(Value::Object(m));
    }
    if sc.dept_ids.is_none() && by_id.contains_key(&None) {
        let mut m = row(None, "Chưa xác định phòng", Some("Khác"), None);
        m.insert("links".into(), json!({}));
        out.push(Value::Object(m));
    }
    let mut totals = Map::new();
    for k in TASK_KEYS {
        totals.insert(k.into(), json!(out.iter().map(|r| int(r, k)).sum::<i64>()));
    }
    let rt = rate(
        totals["on_time"].as_i64().unwrap_or(0),
        totals["done_due"].as_i64().unwrap_or(0),
    );
    totals.insert("on_time_rate".into(), json!(rt));

    // Xu hướng 12 tuần, kết thúc ở tuần chứa ngày "đến".
    let dq = sc.selected.map(|v| v.to_string());
    let first_mon = add_days(&monday_of(to), -77);
    let last_sun = add_days(&monday_of(to), 6);
    let sql = format!(
        "SELECT json_object('d', substr(t.completed_at, 1, 10), 'due', t.due_date, 'fin', COALESCE(t.submitted_at, t.completed_at)) \
         FROM tasks t WHERE t.deleted_at IS NULL AND t.parent_id IS NULL AND t.status = 'done' \
           AND substr(t.completed_at, 1, 10) BETWEEN ? AND ?{d_sql}"
    );
    let mut ps = vec![s(&first_mon), s(&last_sun)];
    ps.extend(d_p);
    let done = svc.rows(sql, &ps).await?;
    let trend: Vec<Value> = (0..12)
        .map(|i| {
            let wf = add_days(&first_mon, i * 7);
            let wt = add_days(&wf, 6);
            let in_w: Vec<&Value> =
                done.iter().filter(|x| text(x, "d") >= wf.as_str() && text(x, "d") <= wt.as_str()).collect();
            let on_time = in_w.iter().filter(|x| !text(x, "due").is_empty() && text(x, "fin") <= text(x, "due")).count();
            json!({
                "from": wf, "to": wt, "done": in_w.len(), "on_time": on_time,
                "link": link(vec![("department_id", dq.clone()), ("status", some("done")), ("done_from", some(&wf)), ("done_to", some(&wt))]),
            })
        })
        .collect();

    Ok(Some(json!({
        "rows": out, "totals": totals, "trend": trend,
        "links": {
            "open": link(vec![("department_id", dq.clone()), ("status", some("open"))]),
            "overdue": link(vec![("department_id", dq.clone()), ("status", some("open")), ("overdue", some("1"))]),
            "done": link(vec![("department_id", dq), ("status", some("done")), ("done_from", some(from)), ("done_to", some(to))]),
        },
    })))
}

// ── ĐỀ XUẤT ──────────────────────────────────────────────────────────────────────────────────
async fn requests_section(svc: &DashboardService, user: &User, sc: &Scope, from: &str, to: &str, now: &str) -> Section {
    if !svc.has_tables(&["req_requests"]).await? {
        return Ok(None);
    }
    let (d_sql, d_p) = sc.in_dept("r.department_id");
    let link_scope = if user.can("requests.view_all") {
        "all"
    } else if !user.managed_dept_ids.is_empty() {
        "dept"
    } else {
        "mine"
    };
    let has_steps = svc.has_tables(&["req_steps"]).await?;
    let sla_ok = has_steps && svc.has_col("req_steps", "due_at").await?;
    let count = |cond: String, mut ps: Vec<P>| {
        let sql = format!("SELECT COUNT(*) FROM req_requests r WHERE r.deleted_at IS NULL AND {cond}{d_sql}");
        ps.extend(d_p.clone());
        async move { svc.scalar(sql, &ps).await }
    };
    let range = "COALESCE(r.submitted_at, r.created_at) BETWEEN ? AND ?";
    let rp = || vec![P::S(format!("{from} 00:00:00")), P::S(format!("{to} 23:59:59"))];
    let pending = count("r.status = 'pending'".into(), vec![]).await?;
    let overdue = if sla_ok {
        count(
            "r.status = 'pending' AND EXISTS (SELECT 1 FROM req_steps s WHERE s.id = r.current_step_id AND s.status = 'pending' AND s.due_at IS NOT NULL AND s.due_at < ?)".into(),
            vec![s(now)],
        )
        .await?
    } else {
        0
    };
    let returned = count("r.status = 'returned'".into(), vec![]).await?;
    let submitted = count(format!("r.status <> 'draft' AND {range}"), rp()).await?;
    let approved = count(format!("r.status = 'approved' AND {range}"), rp()).await?;
    let rejected = count(format!("r.status = 'rejected' AND {range}"), rp()).await?;

    let mut by_type = svc
        .rows(
            format!(
                "SELECT json_object('name', COALESCE(r.type_name, 'Khác'), 'type_id', r.type_id, 'n', COUNT(*)) FROM req_requests r \
                 WHERE r.deleted_at IS NULL AND r.status = 'pending'{d_sql} GROUP BY r.type_id ORDER BY COUNT(*) DESC LIMIT 6"
            ),
            &d_p,
        )
        .await?;
    for x in &mut by_type {
        let tid = x["type_id"].as_i64().map(|v| v.to_string());
        x["link"] = json!(format!("/requests{}", qs(&[("scope", some(link_scope)), ("status", some("pending")), ("type_id", tid)])));
    }

    let mut oldest = vec![];
    if has_steps {
        let due = if sla_ok { "s.due_at" } else { "NULL" };
        let sql = format!(
            "SELECT json_object('id', r.id, 'code', r.code, 'title', r.title, 'type_name', r.type_name, 'requester_id', r.requester_id, \
               'department_id', r.department_id, 'urgent', r.urgent, 'requester_name', u.full_name, 'step_name', s.name, \
               'activated_at', s.activated_at, 'due_at', {due}) \
             FROM req_requests r JOIN req_steps s ON s.id = r.current_step_id LEFT JOIN users u ON u.id = r.requester_id \
             WHERE r.deleted_at IS NULL AND r.status = 'pending'{d_sql} ORDER BY s.activated_at LIMIT 20"
        );
        let reqs = crate::requests::RequestService::new(svc.pg.clone());
        for mut x in svc.rows(sql, &d_p).await? {
            let id = int(&x, "id");
            let Some(r) = reqs.get(id).await? else { continue };
            if !reqs.can_view(user, &r).await {
                continue;
            }
            x["overdue"] = json!(!text(&x, "due_at").is_empty() && text(&x, "due_at") < now);
            x["link"] = json!(format!("/requests/{id}"));
            oldest.push(x);
            if oldest.len() == 6 {
                break;
            }
        }
    }

    let dep = sc.selected.map(|v| v.to_string());
    let link = |status: &str, ranged: bool| {
        format!(
            "/requests{}",
            qs(&[
                ("scope", some(link_scope)),
                ("status", some(status)),
                ("from", ranged.then(|| from.to_string())),
                ("to", ranged.then(|| to.to_string())),
                ("department_id", dep.clone()),
            ])
        )
    };
    Ok(Some(json!({
        "totals": { "pending": pending, "overdue": overdue, "returned": returned, "submitted": submitted, "approved": approved, "rejected": rejected },
        "by_type": by_type, "oldest": oldest,
        "links": {
            "pending": link("pending", false), "overdue": "/requests?scope=overdue",
            "returned": link("returned", false), "approved": link("approved", true),
        },
    })))
}

// ── QUY TRÌNH ────────────────────────────────────────────────────────────────────────────────
async fn workflow_section(svc: &DashboardService, sc: &Scope, from: &str, to: &str, now: &str) -> Section {
    if !svc.has_tables(&["wf_jobs", "wf_templates"]).await? {
        return Ok(None);
    }
    let (d_sql, d_p) = sc.in_dept("j.department_id");
    let (join, cols) = if svc.has_tables(&["wf_steps"]).await? {
        ("LEFT JOIN wf_steps s ON s.id = j.current_step_id", ("s.name", "s.step_no"))
    } else {
        ("", ("NULL", "NULL"))
    };
    let (step_name, step_no) = cols;
    let sql = format!(
        "SELECT json_object('template_id', j.template_id, 'template_name', t.name, 'step_id', j.current_step_id, \
           'step_name', {step_name}, 'step_no', {step_no}, 'n', COUNT(*), \
           'overdue', SUM(CASE WHEN j.step_due_at IS NOT NULL AND j.step_due_at < ? THEN 1 ELSE 0 END)) \
         FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id {join} \
         WHERE j.deleted_at IS NULL AND j.status = 'active'{d_sql} \
         GROUP BY j.template_id, j.current_step_id ORDER BY t.name, {step_no}"
    );
    let mut ps = vec![s(now)];
    ps.extend(d_p.clone());

    // (template_id, tên, đang xử lý, quá hạn, các bước) — giữ thứ tự theo tên mẫu.
    let mut tpls: Vec<(i64, String, i64, i64, Vec<Value>)> = vec![];
    for r in svc.rows(sql, &ps).await? {
        let tid = int(&r, "template_id");
        let i = match tpls.iter().position(|t| t.0 == tid) {
            Some(i) => i,
            None => {
                tpls.push((tid, text(&r, "template_name").to_string(), 0, 0, vec![]));
                tpls.len() - 1
            }
        };
        let (n, od) = (int(&r, "n"), int(&r, "overdue"));
        let t = &mut tpls[i];
        t.2 += n;
        t.3 += od;
        let name = r["step_name"].as_str().filter(|v| !v.is_empty()).unwrap_or("Chưa xác định bước");
        t.4.push(json!({ "id": r["step_id"], "name": name, "step_no": r["step_no"], "n": n, "overdue": od }));
    }
    tpls.sort_by_key(|t| std::cmp::Reverse(t.2));

    let mut finished = [0i64; 2];
    for (i, (col, status)) in [("completed_at", "done"), ("failed_at", "failed")].iter().enumerate() {
        if svc.has_col("wf_jobs", col).await? {
            let sql = format!(
                "SELECT COUNT(*) FROM wf_jobs j WHERE j.deleted_at IS NULL AND j.status = '{status}' AND substr(j.{col}, 1, 10) BETWEEN ? AND ?{d_sql}"
            );
            let mut ps = vec![s(from), s(to)];
            ps.extend(d_p.clone());
            finished[i] = svc.scalar(sql, &ps).await?;
        }
    }
    let active: i64 = tpls.iter().map(|t| t.2).sum();
    let overdue: i64 = tpls.iter().map(|t| t.3).sum();
    Ok(Some(json!({
        "totals": { "active": active, "overdue": overdue, "done": finished[0], "failed": finished[1] },
        "templates": tpls.into_iter().map(|(id, name, active, overdue, steps)| json!({
            "id": id, "name": name, "active": active, "overdue": overdue, "steps": steps, "link": format!("/workflow/templates/{id}"),
        })).collect::<Vec<_>>(),
        "links": {
            "active": "/workflow?scope=visible&tab=active", "overdue": "/workflow?scope=visible&tab=overdue",
            "done": "/workflow?scope=visible&tab=done",
        },
    })))
}

// ── VĂN BẢN ĐẾN ──────────────────────────────────────────────────────────────────────────────
async fn docs_section(svc: &DashboardService, user: &User, sc: &Scope, from: &str, to: &str, td: &str) -> Section {
    if !svc.has_tables(&["doc_incoming"]).await? {
        return Ok(None);
    }
    let (d_sql, d_p) = sc.in_dept("i.main_dept_id");
    const OPEN: &str = "i.status IN ('registered','pending_direction','processing')";
    let count = |cond: String, mut ps: Vec<P>| {
        let sql = format!("SELECT COUNT(*) FROM doc_incoming i WHERE i.deleted_at IS NULL AND {cond}{d_sql}");
        ps.extend(d_p.clone());
        async move { svc.scalar(sql, &ps).await }
    };
    let open = count(OPEN.into(), vec![]).await?;
    let overdue = count(format!("{OPEN} AND i.due_date IS NOT NULL AND i.due_date < ?"), vec![s(td)]).await?;
    let due_soon = count(
        format!("{OPEN} AND i.due_date IS NOT NULL AND i.due_date BETWEEN ? AND ?"),
        vec![s(td), P::S(add_days(td, 3))],
    )
    .await?;
    let received = count("i.received_date BETWEEN ? AND ?".into(), vec![s(from), s(to)]).await?;

    // Danh sách quá hạn: chỉ văn bản độ mật thường VÀ người xem được xem theo module docs.
    let sql = format!(
        "SELECT json_object('id', i.id, 'number', i.number, 'year', i.year, 'symbol', i.symbol, 'issuer', i.issuer, 'summary', i.summary, \
           'due_date', i.due_date, 'secrecy', i.secrecy, 'status', i.status, 'main_user_id', i.main_user_id, 'main_dept_id', i.main_dept_id, \
           'main_user_name', u.full_name, 'main_dept_name', dp.name) \
         FROM doc_incoming i LEFT JOIN users u ON u.id = i.main_user_id LEFT JOIN departments dp ON dp.id = i.main_dept_id \
         WHERE i.deleted_at IS NULL AND {OPEN} AND i.due_date IS NOT NULL AND i.due_date < ? AND i.secrecy = 'normal'{d_sql} \
         ORDER BY i.due_date LIMIT 40"
    );
    let mut ps = vec![s(td)];
    ps.extend(d_p.clone());
    let docs = crate::docs::DocsService::new(svc.pg.clone());
    let mut list = vec![];
    for mut x in svc.rows(sql, &ps).await? {
        let id = int(&x, "id");
        if !docs.can_view_in(user, id).await {
            continue;
        }
        let late = parse_ymd(td).zip(parse_ymd(text(&x, "due_date"))).map(|(a, b)| (a - b).whole_days()).unwrap_or(0);
        x["days_late"] = json!(late);
        x["link"] = json!(format!("/docs/incoming/{id}"));
        list.push(x);
        if list.len() == 8 {
            break;
        }
    }
    Ok(Some(json!({
        "totals": { "open": open, "overdue": overdue, "due_soon": due_soon, "received": received },
        "overdue_list": list,
        "links": { "overdue": "/docs/incoming?overdue=1&year=", "open": "/docs/incoming?year=" },
    })))
}

// ── LỊCH HỌP TUẦN NÀY ────────────────────────────────────────────────────────────────────────
async fn meetings_section(svc: &DashboardService, user: &User, sc: &Scope, td: &str) -> Section {
    if !svc.has_tables(&["mt_meetings"]).await? {
        return Ok(None);
    }
    let mon = monday_of(td);
    let sun = add_days(&mon, 6);
    let (join, room) = if svc.has_tables(&["mt_rooms"]).await? {
        ("LEFT JOIN mt_rooms rm ON rm.id = m.room_id", "rm.name")
    } else {
        ("", "NULL")
    };
    let (cond, dept_p) = match sc.in_dept("m.department_id") {
        (c, p) if c.is_empty() => (c, p),
        (c, p) => (
            format!(" AND ({} OR m.in_week_schedule = 1 OR m.all_staff = 1)", c.trim_start_matches(" AND ")),
            p,
        ),
    };
    let sql = format!(
        "SELECT json_object('id', m.id, 'title', m.title, 'start_at', m.start_at, 'end_at', m.end_at, 'location', m.location, \
           'chair_text', m.chair_text, 'room_name', {room}, 'chair_name', u.full_name, 'department_name', dp.name) \
         FROM mt_meetings m {join} LEFT JOIN users u ON u.id = m.chair_id LEFT JOIN departments dp ON dp.id = m.department_id \
         WHERE m.deleted_at IS NULL AND m.status <> 'cancelled' AND m.start_at BETWEEN ? AND ?{cond} ORDER BY m.start_at"
    );
    let mut ps = vec![P::S(format!("{mon} 00:00:00")), P::S(format!("{sun} 23:59:59"))];
    ps.extend(dept_p);
    let mt = crate::meetings::MeetingService::new(svc.pg.clone());
    let mut items = vec![];
    for x in svc.rows(sql, &ps).await? {
        let id = int(&x, "id");
        let Some(m) = mt.get(id).await? else { continue };
        if !mt.can_view(user, &m).await? {
            continue;
        }
        let pick = |a: &str, b: &str| {
            let v = text(&x, a);
            if v.is_empty() { text(&x, b).to_string() } else { v.to_string() }
        };
        items.push(json!({
            "id": id, "title": x["title"], "start_at": x["start_at"], "end_at": x["end_at"],
            "place": pick("room_name", "location"), "chair": pick("chair_name", "chair_text"),
            "department_name": x["department_name"], "link": format!("/meetings/{id}"),
        }));
    }
    let on = |d: &str| items.iter().filter(|m| text(m, "start_at").starts_with(d)).count();
    let days: Vec<Value> = (0..7)
        .map(|i| {
            let d = add_days(&mon, i);
            let n = on(&d);
            json!({ "date": d, "n": n })
        })
        .collect();
    let today = on(td);
    let total = items.len();
    items.truncate(40);
    Ok(Some(json!({ "from": mon, "to": sun, "total": total, "today": today, "days": days, "items": items, "link": "/meetings" })))
}

// ── NGHỈ PHÉP, CÔNG TÁC HÔM NAY ──────────────────────────────────────────────────────────────
async fn timeoff_section(svc: &DashboardService, sc: &Scope, td: &str) -> Section {
    if !svc.has_tables(&["to_requests", "to_request_days"]).await? {
        return Ok(None);
    }
    let (d_sql, d_p) = sc.in_dept("r.department_id");
    let sql = format!(
        "SELECT json_object('id', r.id, 'user_id', r.user_id, 'full_name', u.full_name, 'department_id', r.department_id, \
           'department_name', dp.name, 'type_name', r.type_name, 'kind', r.kind, 'part', x.part, 'from_date', r.from_date, \
           'to_date', r.to_date, 'link', '/timeoff/calendar') \
         FROM to_request_days x JOIN to_requests r ON r.id = x.request_id JOIN users u ON u.id = r.user_id \
         LEFT JOIN departments dp ON dp.id = r.department_id \
         WHERE x.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL{d_sql} ORDER BY dp.sort_order, u.full_name"
    );
    let mut ps = vec![s(td)];
    ps.extend(d_p.clone());
    let items = svc.rows(sql, &ps).await?;
    let (ud_sql, ud_p) = sc.in_dept("u.department_id");
    let headcount = svc
        .scalar(
            format!(
                "SELECT COUNT(*) FROM users u WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin' \
                 AND u.department_id IS NOT NULL{ud_sql}"
            ),
            &ud_p,
        )
        .await?;
    let pending = svc
        .scalar(
            format!("SELECT COUNT(*) FROM to_requests r WHERE r.deleted_at IS NULL AND r.status = 'pending'{d_sql}"),
            &d_p,
        )
        .await?;
    let total = items.iter().map(|r| int(r, "user_id")).collect::<HashSet<_>>().len();
    Ok(Some(json!({
        "date": td, "total": total, "headcount": headcount, "pending": pending, "items": items, "link": "/timeoff/calendar",
    })))
}

// ── BẢNG TÙY CHỈNH ───────────────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow)]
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
const BOARD_COLS: &str =
    "b.id, b.name, b.description, b.owner_id, b.widgets, b.preset, b.created_at, b.updated_at";

async fn board_shares(pg: &PgPool, id: i64) -> Result<Vec<(String, i64)>, Response> {
    sqlx::query_as("SELECT kind, target_id FROM dash_board_shares WHERE board_id = ?")
        .bind(id)
        .fetch_all(pg)
        .await
        .map_err(db_err)
}
fn targets(shares: &[(String, i64)], kind: &str) -> Vec<i64> {
    shares.iter().filter(|(k, _)| k == kind).map(|(_, t)| *t).collect()
}
fn can_view_board(user: &User, owner_id: i64, shares: &[(String, i64)]) -> bool {
    owner_id == user.id
        || shares.iter().any(|(kind, target)| {
            (kind == "user" && *target == user.id) || (kind == "dept" && user.department_id == Some(*target))
        })
}
fn parse_widgets(raw: &str) -> Vec<Value> {
    serde_json::from_str::<Vec<Value>>(raw).unwrap_or_default()
}
/// Chỉ giữ widget có trong thư viện; giá trị không phải danh sách ⇒ lỗi.
fn clean_widgets(list: &Value) -> Result<String, String> {
    let list = list.as_array().ok_or("Danh sách widget không hợp lệ")?;
    let ws: Vec<Value> = list
        .iter()
        .filter_map(|w| {
            let key = w.get("key")?.as_str()?;
            let size = if w.get("size").and_then(Value::as_str) == Some("full") { "full" } else { "half" };
            if key == "query" {
                return extra::clean_query(w.get("query")?).map(|q| json!({ "key": key, "size": size, "query": q }));
            }
            (WIDGETS.iter().any(|x| x.0 == key) || extra::EXTRA_WIDGETS.iter().any(|x| x.0 == key)).then(|| json!({ "key": key, "size": size }))
        })
        .collect();
    if ws.len() > MAX_WIDGETS {
        return Err(format!("Mỗi bảng tối đa {MAX_WIDGETS} widget"));
    }
    Ok(Value::Array(ws).to_string())
}
/// Id trong danh sách chia sẻ (nhận cả số lẫn chuỗi số như `Number()` của Node), bỏ trùng.
fn ids_of(v: &Value) -> Vec<i64> {
    let mut ids: Vec<i64> = v
        .as_array()
        .map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str()?.trim().parse().ok())).collect())
        .unwrap_or_default();
    ids.sort_unstable();
    ids.dedup();
    ids
}

/// Trường chữ của bảng: `None` = không gửi; `Some(None)` = xóa trống.
struct BoardInput {
    name: Option<String>,
    description: Option<Option<String>>,
    preset: Option<Option<String>>,
}
/// Kiểm dữ liệu theo đúng lược đồ Node (`validate`, `partial` khi sửa).
fn board_input(b: &Value, partial: bool) -> Result<BoardInput, String> {
    let as_text = |v: &Value| match v {
        Value::Null => None,
        Value::String(x) => Some(x.trim().to_string()),
        other => Some(other.to_string()),
    };
    let name = match b.get("name") {
        None if partial => None,
        v => {
            let n = v.and_then(as_text).filter(|n| !n.is_empty()).ok_or("Tên bảng là bắt buộc")?;
            if n.chars().count() > 120 {
                return Err("Tên bảng tối đa 120 ký tự".into());
            }
            Some(n)
        }
    };
    let description = match b.get("description").map(as_text) {
        Some(Some(d)) if d.chars().count() > 500 => return Err("description tối đa 500 ký tự".into()),
        other => other,
    };
    let preset = match b.get("preset").map(as_text) {
        Some(Some(p)) if p.is_empty() => Some(None),
        Some(Some(p)) if !PRESETS.contains(&p.as_str()) => return Err("preset không hợp lệ".into()),
        other => other,
    };
    Ok(BoardInput { name, description, preset })
}

async fn board_json(pg: &PgPool, b: &BoardRow, user: &User) -> Result<Value, Response> {
    let shares = board_shares(pg, b.id).await?;
    let owner_name: Option<String> = sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?")
        .bind(b.owner_id)
        .fetch_optional(pg)
        .await
        .map_err(db_err)?;
    Ok(json!({
        "id": b.id, "name": b.name, "description": b.description, "owner_id": b.owner_id,
        "preset": b.preset.as_deref().filter(|p| !p.is_empty()).unwrap_or("month"),
        "owner_name": owner_name, "widgets": parse_widgets(&b.widgets), "can_edit": b.owner_id == user.id,
        "created_at": b.created_at, "updated_at": b.updated_at,
        "share_users": targets(&shares, "user"), "share_depts": targets(&shares, "dept"),
    }))
}

/// Ghi lại danh sách chia sẻ trong giao dịch; bỏ người/phòng không hợp lệ.
async fn set_shares(c: &mut sqlx::SqliteConnection, id: i64, users: &[i64], depts: &[i64]) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM dash_board_shares WHERE board_id = ?").bind(id).execute(&mut *c).await?;
    let lists = [
        ("user", users, "SELECT ?, 'user', id FROM users WHERE id = ? AND deleted_at IS NULL AND COALESCE(account_type, 'staff') = 'staff'"),
        ("dept", depts, "SELECT ?, 'dept', id FROM departments WHERE id = ? AND deleted_at IS NULL"),
    ];
    for (_, ids, select) in lists {
        for target in ids {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "INSERT OR IGNORE INTO dash_board_shares (board_id, kind, target_id) {select}"
            )))
            .bind(id)
            .bind(target)
            .execute(&mut *c)
            .await?;
        }
    }
    Ok(())
}

/// Nhật ký thao tác (best-effort) + sự kiện A3 sang Node, gọi SAU khi đã ghi CSDL.
async fn record(st: &AppState, actor: i64, event: &str, action: &str, id: i64, summary: String) {
    let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'dash_board', ?, ?, ?)")
        .bind(actor)
        .bind(action)
        .bind(id)
        .bind(summary)
        .bind(now_str())
        .execute(&st.pg)
        .await;
    if let Err(e) = r {
        tracing::warn!("dashboard: ghi nhật ký lỗi: {e}");
    }
    st.events.emit(event, json!({ "id": id, "actor_id": actor }));
}

/// Tải bảng + kiểm per-object; không xem được thì 404 (không lộ bảng tồn tại).
async fn load_board(st: &AppState, user: &User, id: &str) -> Result<BoardRow, Response> {
    guard_guest(&st.pg, user).await?;
    let missing = || err(StatusCode::NOT_FOUND, "Không tìm thấy bảng điều hành");
    let id: i64 = id.parse().map_err(|_| missing())?;
    let b: BoardRow = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {BOARD_COLS} FROM dash_boards b WHERE b.id = ? AND b.deleted_at IS NULL"
    )))
    .bind(id)
    .fetch_optional(&st.pg)
    .await
    .map_err(db_err)?
    .ok_or_else(missing)?;
    let shares = board_shares(&st.pg, id).await?;
    if !can_view_board(user, b.owner_id, &shares) {
        return Err(missing());
    }
    Ok(b)
}

async fn list_boards(State(st): State<AppState>, AuthUser(user): AuthUser) -> Result<Response, Response> {
    guard_guest(&st.pg, &user).await?;
    let rows: Vec<BoardRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {BOARD_COLS} FROM dash_boards b \
         WHERE b.deleted_at IS NULL AND (b.owner_id = ?1 OR EXISTS ( \
           SELECT 1 FROM dash_board_shares s WHERE s.board_id = b.id AND ((s.kind = 'user' AND s.target_id = ?1) OR (s.kind = 'dept' AND s.target_id = ?2)))) \
         ORDER BY b.owner_id = ?1 DESC, b.name"
    )))
    .bind(user.id)
    .bind(user.department_id.unwrap_or(-1))
    .fetch_all(&st.pg)
    .await
    .map_err(db_err)?;
    let mut out = vec![];
    for b in &rows {
        out.push(board_json(&st.pg, b, &user).await?);
    }
    Ok(Json(out).into_response())
}

async fn create_board(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    guard_guest(&st.pg, &user).await?;
    let input = board_input(&b, false).map_err(bad_field)?;
    let default_widgets = json!([{ "key": "my_work", "size": "full" }]);
    let widgets = clean_widgets(b.get("widgets").filter(|w| !w.is_null()).unwrap_or(&default_widgets)).map_err(bad)?;
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM dash_boards WHERE owner_id = ? AND deleted_at IS NULL")
        .bind(user.id)
        .fetch_one(&st.pg)
        .await
        .map_err(db_err)?;
    if count >= 30 {
        return Err(bad("Mỗi người tối đa 30 bảng"));
    }
    let name = input.name.unwrap_or_default();
    let t = now_str();
    let mut tx = st.pg.begin().await.map_err(db_err)?;
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO dash_boards (name, description, owner_id, widgets, preset, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6) RETURNING id",
    )
    .bind(&name)
    .bind(input.description.flatten())
    .bind(user.id)
    .bind(&widgets)
    .bind(input.preset.flatten())
    .bind(&t)
    .fetch_one(&mut *tx)
    .await
    .map_err(db_err)?;
    set_shares(&mut tx, id, &ids_of(&b["share_users"]), &ids_of(&b["share_depts"])).await.map_err(db_err)?;
    tx.commit().await.map_err(db_err)?;
    record(&st, user.id, "dashboard.board.created", "dashboard.board_create", id, format!("Tạo bảng điều hành \"{name}\"")).await;
    Ok(Json(json!({ "id": id })).into_response())
}

async fn board_detail(State(st): State<AppState>, AuthUser(user): AuthUser, Path(id): Path<String>) -> Result<Response, Response> {
    let b = load_board(&st, &user, &id).await?;
    Ok(Json(board_json(&st.pg, &b, &user).await?).into_response())
}

async fn update_board(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(b): Json<Value>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let board = load_board(&st, &user, &id).await?;
    if board.owner_id != user.id {
        return Err(forbidden("Chỉ người tạo bảng được sửa"));
    }
    let input = board_input(&b, true).map_err(bad_field)?;
    let widgets = match b.get("widgets") {
        Some(w) => clean_widgets(w).map_err(bad)?,
        None => board.widgets.clone(),
    };
    let mut tx = st.pg.begin().await.map_err(db_err)?;
    sqlx::query("UPDATE dash_boards SET name = ?, description = ?, preset = ?, widgets = ?, updated_at = ? WHERE id = ?")
        .bind(input.name.unwrap_or_else(|| board.name.clone()))
        .bind(input.description.unwrap_or_else(|| board.description.clone()))
        .bind(input.preset.unwrap_or_else(|| board.preset.clone()))
        .bind(widgets)
        .bind(now_str())
        .bind(board.id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
    if b.get("share_users").is_some() || b.get("share_depts").is_some() {
        let cur = board_shares(&st.pg, board.id).await?;
        let users = b.get("share_users").map(ids_of).unwrap_or_else(|| targets(&cur, "user"));
        let depts = b.get("share_depts").map(ids_of).unwrap_or_else(|| targets(&cur, "dept"));
        set_shares(&mut tx, board.id, &users, &depts).await.map_err(db_err)?;
    }
    tx.commit().await.map_err(db_err)?;
    record(&st, user.id, "dashboard.board.updated", "dashboard.board_update", board.id, format!("Cập nhật bảng điều hành \"{}\"", board.name)).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn delete_board(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let board = load_board(&st, &user, &id).await?;
    if board.owner_id != user.id {
        return Err(forbidden("Chỉ người tạo bảng được xóa"));
    }
    sqlx::query("UPDATE dash_boards SET deleted_at = ? WHERE id = ?")
        .bind(now_str())
        .bind(board.id)
        .execute(&st.pg)
        .await
        .map_err(db_err)?;
    record(&st, user.id, "dashboard.board.deleted", "dashboard.board_delete", board.id, format!("Xóa bảng điều hành \"{}\"", board.name)).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Thẻ "Việc cần tôi xử lý": gom tổng quan mọi phân hệ, bỏ thẻ thông tin.
///
/// Tuyến lõi `home` đã bật ⇒ tính TẠI CHỖ bằng `core_home::blocks` (cùng hàm phục vụ
/// `GET /api/home/summary`), nên quyền vẫn do từng phân hệ tự kiểm theo đúng người xem.
/// Chưa bật ⇒ giữ nguyên cách cũ: hỏi Node bằng đúng cookie phiên của người xem.
async fn my_work(st: &AppState, user: &User, headers: &HeaderMap) -> Option<Vec<Value>> {
    let blocks: Vec<Value> = if st.home_noi_bo {
        crate::core_home::blocks(&st.pg, user).await
    } else {
        if st.node_upstream.is_empty() {
            return None;
        }
        let cookie = headers.get(header::COOKIE)?.to_str().ok()?;
        let sid = cookie.split(';').map(str::trim).find(|c| c.starts_with("qtdh_sid="))?;
        let res = st
            .http
            .get(format!("{}/api/home/summary", st.node_upstream.trim_end_matches('/')))
            .header("cookie", sid)
            .timeout(std::time::Duration::from_secs(8))
            .send()
            .await
            .ok()?;
        if !res.status().is_success() {
            return None;
        }
        serde_json::from_slice(&res.bytes().await.ok()?).ok()?
    };
    let mut out = vec![];
    for x in &blocks {
        for c in x["cards"].as_array().into_iter().flatten().filter(|c| c["kind"] != "info") {
            let mut card = c.clone();
            if card["icon"].as_str().unwrap_or_default().is_empty() {
                card["icon"] = x["icon"].clone();
            }
            card["module"] = x["module"].clone();
            out.push(card);
        }
    }
    Some(out)
}

/// Số liệu của bảng tùy chỉnh — tính theo quyền của NGƯỜI XEM (không phải người tạo bảng).
async fn board_data(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let b = load_board(&st, &user, &id).await?;
    let widgets = parse_widgets(&b.widgets);
    let keys: Vec<&str> = widgets.iter().filter_map(|w| w["key"].as_str()).collect();
    let mut dash: Option<Value> = None;
    let mut dash_error: Option<String> = None;
    if keys.iter().any(|k| WIDGETS.iter().any(|w| w.0 == *k && w.3 == "dashboard")) {
        if !can_dash(&user) {
            dash_error = Some("Bạn chưa có quyền xem số liệu bảng điều hành".to_string());
        } else {
            match build_dashboard(&st.dashboard, &user, &q).await {
                Ok(v) => dash = Some(v),
                Err((_, msg)) => dash_error = Some(msg),
            }
        }
    }
    let mut work: Option<Vec<Value>> = None;
    let mut work_error: Option<&str> = None;
    if keys.contains(&"my_work") {
        let got = my_work(&st, &user, &headers).await;
        if got.is_none() {
            work_error = Some("Chưa lấy được danh sách việc cần xử lý");
        }
        work = Some(got.unwrap_or_default());
    }
    let mut body = json!({
        "board": board_json(&st.pg, &b, &user).await?,
        "range": dash.as_ref().map(|d| d["range"].clone()),
        "scope": dash.as_ref().map(|d| d["scope"].clone()),
        "generated_at": now_str(),
        "dashboard": dash, "dashboard_error": dash_error, "my_work": work,
    });
    if let Some(e) = work_error {
        body["my_work_error"] = json!(e);
    }
    Ok(Json(body).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn widgets_la_bi_loai_va_gioi_han() {
        let w = clean_widgets(&json!([{ "key": "my_work", "size": "full" }, { "key": "xxx" }, { "key": "docs" }])).unwrap();
        assert_eq!(parse_widgets(&w).len(), 2);
        assert!(clean_widgets(&json!("abc")).is_err());
        assert!(clean_widgets(&Value::Array(vec![json!({ "key": "docs" }); 25])).is_err());
    }

    #[test]
    fn kiem_du_lieu_bang() {
        assert!(board_input(&json!({ "name": "  " }), false).is_err());
        assert!(board_input(&json!({}), false).is_err());
        assert!(board_input(&json!({}), true).is_ok());
        assert!(board_input(&json!({ "name": "a", "preset": "tuần" }), false).is_err());
    }

    #[test]
    fn pham_vi_rong_khong_thay_gi() {
        let sc = Scope { all: false, dept_ids: Some(vec![]), selected: None, label: String::new(), departments: vec![] };
        assert_eq!(sc.in_dept("x").0, " AND 0");
    }
}
