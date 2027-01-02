//! admin — Quản trị hệ thống (`/api/admin/*`), khớp `server/modules/admin` (Node).
//!
//! PHẠM VI RUST (đợt 1): tài khoản/nhân sự (liệt kê, tạo, sửa, khóa/mở, đặt lại mật khẩu, xóa mềm), phòng ban,
//! chức danh, vai trò + quyền, đọc cấu hình, ngày lễ (CRUD), phiên đăng nhập, nhật ký hoạt động, lịch sử đăng nhập.
//! Dùng CHUNG bảng Node (không migration mới — module này không thêm bảng; không cần đánh số 0029).
//!
//! Mã API, webhook, thư, sao lưu, sử dụng, tài khoản dịch vụ: xem `admin/platform.rs` (kèm phần còn ở Node).
//! `PUT /settings` và `PUT /mail` ghi ở Rust rồi báo Node bỏ đệm (`core.settings.changed`).
//! Yêu cầu có `Authorization` (mã API Bearer)
//! hoặc xuất `format=csv|as=xlsx` cũng chuyển Node.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `User::can(admin.*)` (admin giữ "*"); (2) per-object — chỉ quản trị hệ thống
//! (vai trò `admin`) được đụng tài khoản quản trị (đặt lại mật khẩu / xóa / gán-gỡ vai trò admin); không ai tự
//! gỡ/khóa/xóa chính mình; vai trò hệ thống không xóa được; vai trò `admin` không sửa được tập quyền;
//! tài khoản khách/dịch vụ không được mang vai trò admin. Admin KHÔNG vượt các ràng buộc này.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod platform;
/// `GET /api/meta/logo` — gắn ở `account::routes()` vì tuyến này KHÔNG cần đăng nhập.
pub(crate) use platform::logo_get as platform_logo;

use platform_core::bootstrap::{cap_lien_ket, huy_lien_ket, CHUA_DAT, GIO_LIEN_KET};
use crate::auth::{csrf_ok, err, AuthUser};
use crate::proxy;
use crate::events::Events;
use crate::tables_svc::{all, count, now_ts, one, unaccent, P};
use crate::AppState;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, delete, get, post, put};
use axum::{Json, Router};
use axum_extra::extract::CookieJar;
use platform_core::{auth, rbac, PgPool, User};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const USERS_VIEW: &str = "admin.users.view";
const USERS_MANAGE: &str = "admin.users.manage";
const DEPTS: &str = "admin.departments.manage";
const ROLES: &str = "admin.roles.manage";
const SETTINGS: &str = "admin.settings.manage";
const AUDIT: &str = "admin.audit.view";

/// Module tài khoản khách KHÔNG bao giờ được dùng (khớp `GUEST_BLOCKED_MODULES` của `rbac.js`).
const GUEST_BLOCKED: &[&str] = &["admin", "hrm", "payroll", "kpi", "dashboard", "attendance", "onboarding", "delegation", "recruit", "training", "automation"];
/// Mã + tên 29 phân hệ (khớp `ctx.modules` của Node) — dùng lọc `allowed_modules` và tên nhóm quyền.
pub(crate) const MODULES: &[(&str, &str)] = &[
    ("admin", "Quản trị hệ thống"),
    ("portal", "Cổng nhân viên"),
    ("chat", "Tin nhắn"),
    ("dashboard", "Bảng điều hành"),
    ("news", "Bảng tin"),
    ("tasks", "Công việc"),
    ("goals", "Mục tiêu"),
    ("docs", "Văn bản – Văn thư"),
    ("requests", "Đề xuất – Phê duyệt"),
    ("workflow", "Quy trình"),
    ("esign", "Ký điện tử"),
    ("timeoff", "Nghỉ phép – Công tác"),
    ("attendance", "Chấm công – Phân ca"),
    ("meetings", "Lịch họp – Lịch công tác"),
    ("booking", "Đặt lịch tài nguyên"),
    ("delegation", "Ủy quyền"),
    ("ipm", "Dự án đầu tư"),
    ("citizen", "Tiếp công dân – Đơn thư"),
    ("gpmb", "Bồi thường – GPMB"),
    ("drive", "Tài liệu"),
    ("tables", "Bảng dữ liệu"),
    ("assets", "Tài sản công"),
    ("kpi", "Đánh giá xếp loại"),
    ("hrm", "Hồ sơ nhân sự"),
    ("onboarding", "Hội nhập – nghỉ việc"),
    ("payroll", "Lương"),
    ("recruit", "Tuyển dụng"),
    ("training", "Đào tạo – Bồi dưỡng"),
    ("automation", "Liên kết tự động"),
];
const SETTING_KEYS: &[&str] = &[
    "org.name", "org.office_name", "org.short_name", "org.parent", "org.app_name", "org.address", "org.phone", "org.email", "org.tax_code", "org.director_user_id",
    "work.morning_start", "work.morning_end", "work.afternoon_start", "work.afternoon_end", "work.saturday", "backup.auto", "backup.time", "backup.keep",
    "security.require_2fa_roles", "security.login_history_days", "profile.lock_phone", "profile.lock_birth_date", "api.rate_per_minute", "api.log_days",
    // Dòng 473 — cho phép gọi máy chủ định danh nằm trong mạng nội bộ. MẶC ĐỊNH TẮT: bật lên là mở
    // đường để người cấu hình bắt máy chủ gọi hộ vào chỗ họ không tới được, nên chỉ bật khi đang thử
    // với một máy chủ định danh dựng tạm.
    "sso.cho_phep_may_noi_bo",
    // Dòng 569 — dải IP được phép ĐĂNG NHẬP HỆ THỐNG (trước chỉ có cho chấm công). Rỗng = không giới
    // hạn. Xem `auth::ip_dang_nhap_duoc` và phần chống tự khoá mình ở `settings_put`.
    "security.login_ip_allow",
];

type Out = Result<Response, Response>;

// ── Phản hồi ────────────────────────────────────────────────────────────────────────────────
fn bad(m: impl Into<String>) -> Response {
    err(StatusCode::BAD_REQUEST, &m.into())
}
fn forb(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
fn nf() -> Response {
    err(StatusCode::NOT_FOUND, "Không tìm thấy dữ liệu")
}
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn dberr(e: sqlx::Error) -> Response {
    let m = e.to_string();
    if m.contains("UNIQUE constraint failed") {
        return err(StatusCode::CONFLICT, "Dữ liệu bị trùng (đã tồn tại)");
    }
    tracing::error!("admin: lỗi CSDL: {m}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn csrf(h: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(h) {
        Ok(())
    } else {
        Err(forb("thiếu header X-Requested-With"))
    }
}
/// Lớp 1 — per-request.
fn need(u: &User, perm: &str) -> Result<(), Response> {
    if u.can(perm) {
        Ok(())
    } else {
        Err(forb("Bạn không có quyền thực hiện thao tác này"))
    }
}
fn today() -> String {
    now_ts()[..10].to_string()
}

// ── Bộ kiểm dữ liệu (khớp `validate` của `server/core/http.js`) ────────────────────────────────
#[derive(Clone, Copy)]
enum K {
    S(usize),
    I(Option<i64>, Option<i64>),
    B,
    D,
    E(&'static [&'static str]),
    A,
}
struct F {
    key: &'static str,
    label: &'static str,
    k: K,
    req: bool,
}
const fn f(key: &'static str, label: &'static str, k: K, req: bool) -> F {
    F { key, label, k, req }
}
type Data = Vec<(&'static str, P)>;

fn jstr(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}
fn jnum(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                Some(0.0)
            } else {
                t.parse().ok()
            }
        }
        Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        _ => None,
    }
}
fn valid_username(s: &str) -> bool {
    let n = s.chars().count();
    (3..=50).contains(&n) && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}
fn is_ymd(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}
/// Ngày YYYY-MM-DD có thật (loại 2031-13-01, 2031-02-30).
fn valid_date(s: &str) -> bool {
    if !is_ymd(s) {
        return false;
    }
    let (y, m, d): (i32, u32, u32) = (s[0..4].parse().unwrap_or(0), s[5..7].parse().unwrap_or(0), s[8..10].parse().unwrap_or(0));
    if !(1..=12).contains(&m) || d < 1 {
        return false;
    }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let dim = match m {
        2 => if leap { 29 } else { 28 },
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    d <= dim
}
fn check(f: &F, v: &Value) -> Result<P, String> {
    let lab = f.label;
    match f.k {
        K::S(max) => {
            let s = jstr(v).trim().to_string();
            if f.req && s.is_empty() {
                return Err(format!("{lab} là bắt buộc"));
            }
            if max > 0 && s.chars().count() > max {
                return Err(format!("{lab} tối đa {max} ký tự"));
            }
            if f.key == "username" && !valid_username(&s) {
                return Err(format!("{lab} không đúng định dạng"));
            }
            if f.key == "code_lower" && !s.is_empty() && !s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') {
                return Err(format!("{lab} không đúng định dạng"));
            }
            Ok(P::S(s))
        }
        K::I(min, max) => {
            let n = jnum(v).filter(|n| n.fract() == 0.0 && n.is_finite()).ok_or_else(|| format!("{lab} phải là số nguyên"))? as i64;
            if let Some(m) = min {
                if n < m {
                    return Err(format!("{lab} tối thiểu {m}"));
                }
            }
            if let Some(m) = max {
                if n > m {
                    return Err(format!("{lab} tối đa {m}"));
                }
            }
            Ok(P::I(n))
        }
        K::B => {
            let t = match v {
                Value::Bool(b) => *b,
                Value::Number(n) => n.as_i64() == Some(1),
                Value::String(s) => matches!(s.as_str(), "1" | "true" | "on"),
                _ => false,
            };
            Ok(P::I(t as i64))
        }
        K::D => {
            let s: String = jstr(v).chars().take(10).collect();
            if !is_ymd(&s) {
                return Err(format!("{lab} không phải ngày hợp lệ"));
            }
            Ok(P::S(s))
        }
        K::E(vals) => {
            let s = jstr(v);
            if vals.contains(&s.as_str()) {
                Ok(P::S(s))
            } else {
                Err(format!("{lab} không hợp lệ"))
            }
        }
        K::A => match v {
            Value::Array(_) => Ok(P::S(v.to_string())),
            _ => Err(format!("{lab} phải là danh sách")),
        },
    }
}
fn validate(body: &Value, fs: &[F], partial: bool) -> Result<Data, String> {
    let mut out: Data = vec![];
    let mut first: Option<String> = None;
    for f in fs {
        let Some(v) = body.get(f.key) else {
            if !partial && f.req {
                first.get_or_insert(format!("{} là bắt buộc", f.label));
            }
            continue;
        };
        let mut v = v.clone();
        if v.as_str() == Some("") && !matches!(f.k, K::S(_)) {
            v = Value::Null;
        }
        if v.is_null() {
            if f.req {
                first.get_or_insert(format!("{} là bắt buộc", f.label));
            } else {
                out.push((f.key, P::N));
            }
            continue;
        }
        match check(f, &v) {
            Ok(p) => out.push((f.key, p)),
            Err(e) => {
                first.get_or_insert(e);
            }
        }
    }
    match first {
        Some(e) => Err(e),
        None => Ok(out),
    }
}
/// Như `validate`, lỗi trả về kèm `details` theo từng trường (cùng dạng `validate` của Node).
fn checked(body: &Value, fs: &[F], partial: bool) -> Result<Data, Response> {
    validate(body, fs, partial).map_err(|first| {
        let details: serde_json::Map<String, Value> =
            fs.iter().filter_map(|x| validate(body, std::slice::from_ref(x), partial).err().map(|m| (x.key.trim_end_matches("_lower").to_string(), json!(m)))).collect();
        (StatusCode::BAD_REQUEST, Json(json!({ "error": first, "details": details }))).into_response()
    })
}
fn d_get<'a>(d: &'a Data, k: &str) -> Option<&'a P> {
    d.iter().find(|(a, _)| *a == k).map(|(_, p)| p)
}
fn d_str(d: &Data, k: &str) -> Option<String> {
    match d_get(d, k) {
        Some(P::S(s)) => Some(s.clone()),
        _ => None,
    }
}
fn d_int(d: &Data, k: &str) -> Option<i64> {
    match d_get(d, k) {
        Some(P::I(i)) => Some(*i),
        _ => None,
    }
}
fn d_set(d: &mut Data, k: &'static str, p: P) {
    if let Some(x) = d.iter_mut().find(|(a, _)| *a == k) {
        x.1 = p;
    } else {
        d.push((k, p));
    }
}
fn d_json(d: &Data) -> Value {
    let mut m = serde_json::Map::new();
    for (k, p) in d {
        m.insert((*k).into(), match p {
            P::I(i) => json!(i),
            P::R(r) => json!(r),
            P::S(s) => json!(s),
            P::N => Value::Null,
        });
    }
    Value::Object(m)
}

const ACCOUNT_TYPES: &[&str] = &["staff", "guest", "service"];
const JOB_GROUPS: &[&str] = &["leader", "professional", "support"];
const USER_F: &[F] = &[
    f("username", "Tên đăng nhập", K::S(50), true),
    f("full_name", "Họ và tên", K::S(120), true),
    f("email", "email", K::S(120), false),
    f("phone", "phone", K::S(30), false),
    f("employee_code", "employee_code", K::S(30), false),
    f("gender", "gender", K::S(10), false),
    f("birth_date", "birth_date", K::D, false),
    f("joined_at", "joined_at", K::D, false),
    f("department_id", "department_id", K::I(None, None), false),
    f("position_id", "position_id", K::I(None, None), false),
    f("title", "title", K::S(200), false),
    f("manager_id", "manager_id", K::I(None, None), false),
    f("is_manager", "is_manager", K::B, false),
    f("job_group", "job_group", K::E(JOB_GROUPS), false),
    f("support_kind", "support_kind", K::S(20), false),
    f("sort_order", "sort_order", K::I(None, None), false),
    f("note", "note", K::S(1000), false),
    f("avatar_color", "avatar_color", K::S(20), false),
    f("account_type", "Loại tài khoản", K::E(ACCOUNT_TYPES), false),
    f("expires_at", "Ngày hết hạn", K::D, false),
    f("allowed_modules", "Chức năng được dùng", K::A, false),
    f("guest_org", "guest_org", K::S(200), false),
    f("hide_birth_date", "hide_birth_date", K::B, false),
];
const DEPT_F: &[F] = &[
    f("name", "Tên phòng ban", K::S(200), true),
    f("code", "code", K::S(30), false),
    f("parent_id", "parent_id", K::I(None, None), false),
    f("kind", "kind", K::E(&["board", "department", "team"]), false),
    f("head_user_id", "head_user_id", K::I(None, None), false),
    f("deputy_user_id", "deputy_user_id", K::I(None, None), false),
    f("leader_user_id", "leader_user_id", K::I(None, None), false),
    f("description", "description", K::S(2000), false),
    f("phone", "phone", K::S(30), false),
    f("sort_order", "sort_order", K::I(None, None), false),
];
const POS_F: &[F] = &[
    f("name", "Tên chức danh", K::S(120), true),
    f("code", "code", K::S(30), false),
    f("level", "level", K::I(Some(1), Some(9)), false),
    f("job_group", "job_group", K::E(JOB_GROUPS), false),
    f("description", "description", K::S(2000), false),
    f("sort_order", "sort_order", K::I(None, None), false),
];

// ── Truy cập CSDL (giao dịch) ───────────────────────────────────────────────────────────────
fn bind<'q>(mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>, ps: &[P]) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::R(r) => q.bind(*r),
            P::S(s) => q.bind(s.clone()),
            P::N => q.bind(Option::<i64>::None),
        };
    }
    q
}
type Tx<'a> = sqlx::Transaction<'a, sqlx::Sqlite>;
async fn tx_run(tx: &mut Tx<'_>, sql: &str, ps: &[P]) -> Result<u64, Response> {
    bind(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(&mut **tx).await.map(|r| r.rows_affected()).map_err(dberr)
}
/// Giá trị mặc định theo lược đồ Node cho các cột mà CSDL do cổng Rust dựng trước (`0001_node_core`)
/// khai DEFAULT khác: `hide_birth_date` 0 thay vì 1 (ngày sinh mặc định KHÔNG công khai),
/// `sort_order` NULL thay vì 100/0. SQLite không đổi được DEFAULT của cột đã có ⇒ đặt tường minh lúc
/// chèn để hai kiểu CSDL (Node dựng trước / Rust dựng trước) cho cùng kết quả.
fn node_defaults(table: &str) -> &'static [(&'static str, i64)] {
    match table {
        "users" => &[("hide_birth_date", 1), ("sort_order", 100)],
        "departments" | "positions" => &[("sort_order", 0)],
        _ => &[],
    }
}
async fn tx_insert(tx: &mut Tx<'_>, table: &str, d: &Data) -> Result<i64, Response> {
    let mut cols: Vec<&str> = d.iter().map(|(k, _)| *k).collect();
    let mut ps: Vec<P> = d.iter().map(|(_, p)| p.clone()).collect();
    for (col, val) in node_defaults(table) {
        if !cols.contains(col) {
            cols.push(col);
            ps.push(P::I(*val));
        }
    }
    let ph = vec!["?"; cols.len()].join(",");
    let sql = format!("INSERT INTO {table} ({}) VALUES ({ph})", cols.join(","));
    let r = bind(sqlx::query(sqlx::AssertSqlSafe(sql)), &ps).execute(&mut **tx).await.map_err(dberr)?;
    Ok(r.last_insert_rowid())
}
async fn tx_update(tx: &mut Tx<'_>, table: &str, id: i64, d: &Data) -> Result<(), Response> {
    if d.is_empty() {
        return Ok(());
    }
    let set: Vec<String> = d.iter().map(|(k, _)| format!("{k} = ?")).collect();
    let mut ps: Vec<P> = d.iter().map(|(_, p)| p.clone()).collect();
    ps.push(P::I(id));
    tx_run(tx, &format!("UPDATE {table} SET {} WHERE id = ?", set.join(", ")), &ps).await.map(|_| ())
}
async fn begin(db: &PgPool) -> Result<Tx<'_>, Response> {
    db.begin().await.map_err(dberr)
}
async fn commit(tx: Tx<'_>) -> Result<(), Response> {
    tx.commit().await.map_err(dberr)
}

/// Ghi nhật ký hoạt động (khớp `audit.log` của Node).
pub(crate) async fn audit(db: &PgPool, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<&Value>) {
    let s: String = summary.chars().take(500).collect();
    let dj = data.map(|d| d.to_string().chars().take(20000).collect::<String>());
    let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(uid)
        .bind(action)
        .bind(entity)
        .bind(id.filter(|i| *i != 0))
        .bind(s)
        .bind(dj)
        .bind(now_ts())
        .execute(db)
        .await;
    if let Err(e) = r {
        tracing::error!("admin audit: {e}");
    }
}

fn is_admin_account_sql() -> &'static str {
    "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'admin'"
}
async fn is_admin_account(db: &PgPool, id: i64) -> bool {
    count(db, is_admin_account_sql(), &[P::I(id)]).await > 0
}
/// Chỉ "quản trị hệ thống" (quyền `*`) — admin KHÔNG vượt các ràng buộc thực thể ở dưới.
fn is_sysadmin(u: &User) -> bool {
    u.is_admin
}

fn rand_hex(n: usize) -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    // Nguồn ngẫu nhiên: băm token phiên (OS RNG) — không dùng đồng hồ làm nguồn duy nhất.
    let t = auth::new_session_token().unwrap_or_else(|_| format!("{:x}", SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(1)));
    t.chars().take(n).collect()
}
/// Mật khẩu tạm đạt chính sách (có chữ + số).
fn temp_password() -> String {
    format!("Bq@{}{}", rand_hex(6), 10 + (rand_hex(2).bytes().map(|b| b as u32).sum::<u32>() % 90))
}
/// Mật khẩu tạm dài đủ theo chính sách đang cấu hình.
async fn temp_password_for(db: &PgPool) -> String {
    let min = crate::policy::load(db).await.min_length as usize;
    let mut pw = temp_password();
    if pw.len() < min {
        let pad: String = rand_hex(min - pw.len());
        pw.push_str(&pad);
    }
    pw
}
fn check_policy(pw: &str) -> Result<(), Response> {
    if pw.chars().count() < 8 {
        return Err(bad("Mật khẩu phải có ít nhất 8 ký tự"));
    }
    if !pw.chars().any(|c| c.is_alphabetic()) || !pw.chars().any(|c| c.is_ascii_digit()) {
        return Err(bad("Mật khẩu phải gồm cả chữ và số"));
    }
    Ok(())
}
fn hash(pw: &str) -> Result<String, Response> {
    auth::hash_password(pw).map_err(|e| {
        tracing::error!("admin hash: {e}");
        err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi băm mật khẩu")
    })
}

// ── Cổng (gate) ────────────────────────────────────────────────────────────────────────────
/// (a) Yêu cầu dùng mã API Bearer hoặc xuất tệp (`format=csv`/`as=`) → Node (Node sở hữu xác thực Bearer + xuất xlsx).
/// (b) Khớp cổng chung của Node: tài khoản hết hạn → 401, khách → 403, chưa đổi mật khẩu lần đầu → 403.
async fn gate(State(st): State<AppState>, req: Request, next: Next) -> Response {
    let q = req.uri().query().unwrap_or("");
    // Xuất báo cáo sử dụng đã sinh .xlsx ở Rust (giao diện có thể gắn thêm `format=xlsx`).
    let export = req.uri().path() != "/api/admin/usage/export" && (q.contains("format=") || q.split('&').any(|p| p.starts_with("as=")));
    if req.headers().contains_key(axum::http::header::AUTHORIZATION) || export {
        return proxy::proxy_handler(State(st), req).await;
    }
    if let Some(uid) = req.extensions().get::<User>().map(|u| u.id) {
        let row = sqlx::query_as::<_, (Option<String>, Option<String>, Option<i64>)>("SELECT expires_at, account_type, must_change_password FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(&st.pg)
            .await;
        let Ok(Some((expires, kind, must_change))) = row else { return err(StatusCode::UNAUTHORIZED, "chưa đăng nhập") };
        let deny = |msg: &str, code: &str| (StatusCode::FORBIDDEN, Json(json!({ "error": msg, "details": { "code": code } }))).into_response();
        if expires.as_deref().and_then(|e| e.get(..10)).is_some_and(|d| Some(d) < now_ts().get(..10)) {
            return err(StatusCode::UNAUTHORIZED, "Tài khoản đã hết hạn");
        }
        if kind.as_deref() == Some("guest") {
            return deny("Tài khoản khách không được dùng chức năng này", "GUEST_FORBIDDEN");
        }
        if must_change.unwrap_or(0) != 0 {
            return deny("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống", "MUST_CHANGE_PASSWORD");
        }
    }
    next.run(req).await
}

// ── Seed quyền ─────────────────────────────────────────────────────────────────────────────
/// Gieo quyền `admin.*` (INSERT OR IGNORE — Node đã gieo; bảo đảm khi Rust chạy trước) + mặc định theo vai trò.
pub async fn seed_perms(db: &PgPool) -> Result<(), sqlx::Error> {
    let perms: &[(&str, &str)] = &[
        (USERS_VIEW, "Xem danh sách tài khoản, nhân sự (chi tiết)"),
        (USERS_MANAGE, "Thêm/sửa/khóa tài khoản, đặt lại mật khẩu"),
        (DEPTS, "Quản lý phòng ban, chức danh, cơ cấu tổ chức"),
        (ROLES, "Quản lý vai trò và phân quyền"),
        (SETTINGS, "Cấu hình hệ thống, ngày nghỉ lễ"),
        (AUDIT, "Xem nhật ký hoạt động"),
        ("admin.backup.manage", "Sao lưu và phục hồi dữ liệu"),
        ("admin.groups.manage", "Quản lý nhóm người dùng (tổ công tác, ban chỉ đạo, hội đồng)"),
        ("admin.api.manage", "Quản lý mã truy cập API, webhook, xem tài liệu API"),
        ("admin.handover.manage", "Bàn giao công việc khi nhân sự nghỉ việc, điều chuyển"),
        ("admin.usage.view", "Xem báo cáo sử dụng hệ thống"),
    ];
    for (c, n) in perms {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'admin', ?)").bind(c).bind(n).execute(db).await?;
    }
    let defaults: &[(&str, &[&str])] = &[
        ("director", &[USERS_VIEW, AUDIT, "admin.usage.view"]),
        ("hr", &[USERS_VIEW, USERS_MANAGE, DEPTS, "admin.groups.manage", "admin.handover.manage", "admin.usage.view"]),
        ("manager", &[USERS_VIEW]),
    ];
    for (role, ps) in defaults {
        for p in *ps {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

// ── Thực thể per-object `user` ────────────────────────────────────────────────────────────
/// Thực thể `user` (khớp `ctx.entities.register('user')`: ai đăng nhập cũng xem được liên kết người dùng đang hoạt động).
/// Admin KHÔNG vượt: bản ghi đã xóa mềm không hiển thị với ai.
pub struct UserEntity(pub PgPool);
#[async_trait::async_trait]
impl platform_core::entity::EntityAccess for UserEntity {
    async fn can_view(&self, _user: &User, id: i64) -> bool {
        count(&self.0, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0
    }
}

// ── Routes ─────────────────────────────────────────────────────────────────────────────────
pub fn routes_with(st: AppState) -> Router<AppState> {
    Router::new()
        // Tài khoản — tuyến tĩnh đặt TRƯỚC `{id}` (tránh `{id}` nuốt `import`/`bulk`).
        .route("/api/admin/users", get(users_list).post(user_create))
        .route("/api/admin/users/import", post(users_import))
        .route("/api/admin/users/bulk", post(users_bulk))
        .route("/api/admin/users/{id}", put(user_update).delete(user_delete).fallback(proxy::proxy_handler))
        .route("/api/admin/users/{id}/reset-password", post(user_reset_password))
        .route("/api/admin/users/{id}/status", post(user_status))
        .route("/api/admin/users/{id}/reset-2fa", post(user_reset_2fa))
        // Phòng ban, chức danh
        .route("/api/admin/departments", post(dept_create).fallback(proxy::proxy_handler))
        .route("/api/admin/departments/{id}", put(dept_update).delete(dept_delete).fallback(proxy::proxy_handler))
        .route("/api/admin/departments/{id}/merge", post(dept_merge))
        .route("/api/admin/departments/{id}/split", post(dept_split))
        .route("/api/admin/positions", post(pos_create).fallback(proxy::proxy_handler))
        .route("/api/admin/positions/{id}", put(pos_update).delete(pos_delete).fallback(proxy::proxy_handler))
        // Vai trò, quyền
        .route("/api/admin/roles", get(roles_list).post(role_create))
        .route("/api/admin/roles/{id}", put(role_update).delete(role_delete).fallback(proxy::proxy_handler))
        .route("/api/admin/permissions", get(perms_list))
        // Cấu hình: đọc ở Rust; GHI ở Node (Node giữ bộ nhớ đệm cấu hình, ghi từ Rust sẽ làm lệch).
        .route("/api/admin/settings", get(settings_get).put(settings_put))
        // Ngày lễ: CRUD + khai báo nhiều năm (bulk/copy).
        .route("/api/admin/holidays", get(holidays_list).post(holiday_create))
        .route("/api/admin/holidays/bulk", post(holidays_bulk))
        .route("/api/admin/holidays/copy", post(holidays_copy))
        .route("/api/admin/holidays/{id}", put(holiday_update).delete(holiday_delete).fallback(proxy::proxy_handler))
        // Giám sát
        .route("/api/admin/login-history", get(login_history))
        .route("/api/admin/audit", get(audit_list))
        .route("/api/admin/audit/{id}", get(audit_one))
        .route("/api/admin/sessions", get(sessions_list))
        .route("/api/admin/sessions/{prefix}", delete(session_revoke).fallback(proxy::proxy_handler))
        // Nền tảng: mã API, webhook, thư, sao lưu, bàn giao, sử dụng… (admin/platform.rs).
        .merge(platform::routes())
        // Còn lại (biểu trưng, bàn giao thực hiện, tài liệu API…) → Node. Tuyến tĩnh/`{id}` ở trên thắng ký tự đại diện.
        .route("/api/admin/{*rest}", any(proxy::proxy_handler))
        .route_layer(from_fn_with_state(st, gate))
}

// ── Tài khoản ──────────────────────────────────────────────────────────────────────────────
async fn users_list(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, USERS_VIEW)?;
    let mut wh = vec!["u.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    let nz = |k: &str| q.get(k).filter(|v| !v.is_empty()).cloned();
    if let Some(v) = nz("department_id").and_then(|v| v.parse::<i64>().ok()) {
        wh.push("u.department_id = ?".into());
        ps.push(P::I(v));
    }
    if let Some(v) = nz("status") {
        wh.push("u.status = ?".into());
        ps.push(P::S(v));
    }
    if let Some(v) = nz("type") {
        wh.push("COALESCE(u.account_type, 'staff') = ?".into());
        ps.push(P::S(v));
    }
    if let Some(v) = nz("role") {
        wh.push("EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id AND r.code = ?)".into());
        ps.push(P::S(v));
    }
    if let Some(v) = nz("q") {
        wh.push("(u.full_name LIKE ? OR u.username LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)".into());
        let like = format!("%{v}%");
        for _ in 0..4 {
            ps.push(P::S(like.clone()));
        }
    }
    let sql = format!(
        "SELECT u.id, u.username, u.full_name, u.email, u.phone, u.employee_code, u.gender, u.birth_date, u.joined_at, \
                u.department_id, u.position_id, u.title, u.is_manager, u.job_group, u.support_kind, u.avatar_color, u.status, u.manager_id, \
                (SELECT m.full_name FROM users m WHERE m.id = u.manager_id) AS manager_name, \
                u.must_change_password, u.locked_until, u.last_login_at, u.sort_order, u.note, u.created_at, \
                CASE WHEN u.totp_secret IS NOT NULL THEN 1 ELSE 0 END AS twofa, u.avatar_path, u.avatar_updated_at, \
                COALESCE(u.account_type, 'staff') AS account_type, u.expires_at, u.allowed_modules, u.guest_org, u.hide_birth_date, \
                d.name AS department_name, p.name AS position_name, \
                (SELECT group_concat(r.code) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS role_codes \
         FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id \
         WHERE {} ORDER BY d.sort_order, COALESCE(p.level, 9), u.sort_order, u.full_name",
        wh.join(" AND ")
    );
    let mut rows = all(&st.pg, &sql, &ps).await;
    // Trạng thái bảo mật tài khoản (2 lớp, buộc đổi mật khẩu, khóa, lần đăng nhập cuối, ghi chú quản trị) chỉ dành cho
    // người có quyền quản lý tài khoản; người chỉ có quyền xem nhận `null` (giữ khóa để hình dạng JSON không đổi).
    let full = u.can(USERS_MANAGE);
    for r in rows.iter_mut() {
        let Some(o) = r.as_object_mut() else { continue };
        if !full {
            for k in ["twofa", "must_change_password", "locked_until", "last_login_at", "note"] {
                if let Some(v) = o.get_mut(k) {
                    *v = Value::Null;
                }
            }
        }
        let roles: Vec<Value> = o.remove("role_codes").and_then(|v| v.as_str().map(String::from)).map(|s| s.split(',').map(|x| json!(x)).collect()).unwrap_or_default();
        o.insert("roles".into(), Value::Array(roles));
        let has_avatar = o.get("avatar_path").is_some_and(|v| v.as_str().is_some_and(|s| !s.is_empty()));
        let av = if has_avatar {
            let v = o.get("avatar_updated_at").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).unwrap_or("1").to_string();
            let id = o.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
            json!(format!("/api/avatars/{id}?v={}", urlenc(&v)))
        } else {
            Value::Null
        };
        o.insert("avatar_url".into(), av);
        o.remove("avatar_path");
        o.remove("avatar_updated_at");
        let am = o.get("allowed_modules").and_then(|v| v.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).filter(|v| v.is_array()).unwrap_or_else(|| json!([]));
        o.insert("allowed_modules".into(), am);
    }
    ok(Value::Array(rows))
}
fn urlenc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// `setRoles` của Node: cần quyền phân vai trò; khách/dịch vụ không mang `admin`; không tự gỡ `admin` của mình.
async fn set_roles(tx: &mut Tx<'_>, db: &PgPool, req_user: &User, user_id: i64, account_type: &str, roles: &Value) -> Result<(), Response> {
    if !req_user.can(ROLES) {
        return Err(forb("Bạn không có quyền phân vai trò"));
    }
    let codes: Vec<String> = roles.as_array().map(|a| a.iter().map(jstr).collect()).unwrap_or_default();
    // Loại tài khoản truyền từ ngoài vào: bản ghi mới/đổi loại còn nằm trong giao dịch chưa commit.
    if account_type != "staff" && codes.iter().any(|c| c == "admin") {
        return Err(bad("Tài khoản khách, tài khoản dịch vụ không được mang vai trò Quản trị hệ thống"));
    }
    if user_id == req_user.id && !codes.iter().any(|c| c == "admin") && is_admin_account(db, req_user.id).await {
        return Err(bad("Không thể tự gỡ vai trò Quản trị hệ thống của chính mình"));
    }
    // Gán/gỡ vai trò `admin` chỉ dành cho quản trị hệ thống (admin KHÔNG bị nâng quyền gián tiếp bởi người có admin.roles.manage).
    let had_admin = is_admin_account(db, user_id).await;
    let wants_admin = codes.iter().any(|c| c == "admin");
    if had_admin != wants_admin && !is_sysadmin(req_user) {
        return Err(forb("Chỉ quản trị hệ thống được gán hoặc gỡ vai trò Quản trị hệ thống"));
    }
    // Vai trò tùy chỉnh mang toàn quyền `*` cũng là quyền quản trị hệ thống: người thường không gán được.
    if !is_sysadmin(req_user) {
        for c in &codes {
            let star = count(db, "SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.code = ? AND r.code <> 'admin' AND rp.perm_code = '*'", &[P::S(c.clone())]).await;
            if star > 0 {
                return Err(forb("Chỉ quản trị hệ thống được gán vai trò có toàn quyền"));
            }
        }
    }
    tx_run(tx, "DELETE FROM user_roles WHERE user_id = ?", &[P::I(user_id)]).await?;
    for c in &codes {
        tx_run(tx, "INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = ?", &[P::I(user_id), P::S(c.clone())]).await?;
    }
    Ok(())
}

/// `normAccount` của Node. Trả loại tài khoản.
fn norm_account(data: &mut Data, old: Option<&Value>) -> Result<String, Response> {
    let ov = |k: &str| old.and_then(|o| o.get(k)).and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from);
    let new_type = d_str(data, "account_type");
    let typ = new_type.clone().or_else(|| ov("account_type")).unwrap_or_else(|| "staff".into());
    if let Some(p) = d_get(data, "allowed_modules").cloned() {
        let arr: Vec<String> = match p {
            P::S(s) => serde_json::from_str::<Vec<Value>>(&s).unwrap_or_default().iter().map(jstr).collect(),
            _ => vec![],
        };
        let mut seen: Vec<String> = vec![];
        for m in arr {
            if MODULES.iter().any(|(id, _)| *id == m) && !GUEST_BLOCKED.contains(&m.as_str()) && !seen.contains(&m) {
                seen.push(m);
            }
        }
        d_set(data, "allowed_modules", P::S(serde_json::to_string(&seen).unwrap_or_else(|_| "[]".into())));
    }
    let exp = d_str(data, "expires_at");
    if typ == "guest" && new_type.as_deref() == Some("guest") && exp.is_none() && ov("expires_at").is_none() {
        return Err(bad("Tài khoản khách phải có ngày hết hạn"));
    }
    if let Some(e) = &exp {
        if *e < today() && new_type.clone().or_else(|| ov("account_type")).as_deref() == Some("guest") && old.is_none() {
            return Err(bad("Ngày hết hạn phải từ hôm nay trở đi"));
        }
    }
    if typ == "staff" && new_type.as_deref() == Some("staff") {
        d_set(data, "allowed_modules", P::N);
        d_set(data, "guest_org", P::N);
    }
    Ok(typ)
}

async fn user_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let mut data = checked(&b, USER_F, false)?;
    let typ = norm_account(&mut data, None)?;
    // `None` = không gõ mật khẩu và không cấu hình DEFAULT_PASSWORD ⇒ không đặt mật khẩu nào, cấp liên kết.
    let pw = if typ == "service" {
        Some(format!("Sv@{}1", rand_hex(32)))
    } else if let Some(p) = b.get("password").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        Some(jstr(p))
    } else {
        mat_khau_mac_dinh()
    };
    if let Some(pw) = &pw {
        check_policy(pw)?;
    }
    // Mật khẩu người quản trị tự gõ phải đạt chính sách đang cấu hình (mật khẩu mặc định thì bắt đổi ngay).
    if typ != "service" && b.get("password").is_some_and(|v| v.as_str().is_some_and(|s| !s.is_empty())) {
        crate::policy::check(&st.pg, None, pw.as_deref().unwrap_or_default()).await.map_err(bad)?;
    }
    let username = d_str(&data, "username").unwrap_or_default();
    let full_name = d_str(&data, "full_name").unwrap_or_default();
    let ts = now_ts();
    let hp = match &pw {
        Some(pw) => hash(pw)?,
        None => CHUA_DAT.to_string(),
    };
    data.push(("password_hash", P::S(hp)));
    data.push(("status", P::S("active".into())));
    data.push(("must_change_password", P::I(if typ == "service" { 0 } else { 1 })));
    data.push(("created_at", P::S(ts.clone())));
    data.push(("updated_at", P::S(ts)));
    let roles = match b.get("roles") {
        Some(Value::Array(a)) if !a.is_empty() => b["roles"].clone(),
        _ => json!(["staff"]),
    };
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "users", &data).await?;
    set_roles(&mut tx, &st.pg, &u, id, &typ, &roles).await?;
    let mut links = vec![];
    if pw.is_none() {
        links.push(lien_ket(&mut tx, id, &username, &full_name).await?);
    }
    commit(tx).await?;
    let tag = if typ == "staff" { "" } else if typ == "guest" { " (khách)" } else { " (dịch vụ)" };
    audit(&st.pg, u.id, "user.create", "user", Some(id), &format!("Tạo tài khoản {username} – {full_name}{tag}"), None).await;
    ok(json!({ "id": id, "links": links }))
}

/// Mật khẩu chung người vận hành cấu hình; `None` khi không đặt (không có giá trị dự phòng).
fn mat_khau_mac_dinh() -> Option<String> {
    std::env::var("DEFAULT_PASSWORD").ok().filter(|p| !p.is_empty())
}

/// Một dòng `links` trả cho người quản trị. Mã chỉ nằm trong phản hồi này, CSDL giữ bản băm.
async fn lien_ket(tx: &mut Tx<'_>, id: i64, username: &str, full_name: &str) -> Result<Value, Response> {
    let token = cap_lien_ket(&mut **tx, id, GIO_LIEN_KET).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "không cấp được liên kết"))?;
    Ok(json!({ "id": id, "username": username, "full_name": full_name, "token": token }))
}

async fn huy_lien_ket_cua(conn: &mut sqlx::SqliteConnection, id: i64) -> Result<(), Response> {
    huy_lien_ket(conn, id).await.map_err(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "không huỷ được liên kết cũ"))
}

async fn user_update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let old = one(&st.pg, "SELECT * FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(nf)?;
    let mut data = checked(&b, USER_F, true)?;
    // Per-object: các trường cho phép chiếm/khóa tài khoản quản trị chỉ quản trị hệ thống được đổi.
    const GUARDED: [&str; 4] = ["username", "email", "expires_at", "account_type"];
    if id != u.id && !is_sysadmin(&u) && GUARDED.iter().any(|k| d_get(&data, k).is_some()) && is_admin_account(&st.pg, id).await {
        return Err(forb("Chỉ quản trị hệ thống được đổi thông tin đăng nhập của tài khoản quản trị"));
    }
    if d_int(&data, "manager_id") == Some(id) {
        return Err(bad("Quản lý trực tiếp không thể là chính người này"));
    }
    let typ = norm_account(&mut data, Some(&old))?;
    let new_type = d_str(&data, "account_type");
    if new_type.as_deref().is_some_and(|t| t != "staff") && id == u.id {
        return Err(bad("Không thể tự đổi tài khoản của mình sang khách hoặc dịch vụ"));
    }
    let old_type = old.get("account_type").and_then(|v| v.as_str()).unwrap_or("staff");
    if new_type.as_deref() == Some("service") && old_type != "service" {
        d_set(&mut data, "must_change_password", P::I(0));
    }
    // Đổi vai trò admin của chính người này chỉ khi có `roles`; ràng buộc kiểm trong set_roles.
    let mut upd = data.clone();
    upd.push(("updated_at", P::S(now_ts())));
    let mut tx = begin(&st.pg).await?;
    tx_update(&mut tx, "users", id, &upd).await?;
    if let Some(ne) = d_str(&data, "expires_at") {
        let oe = old.get("expires_at").and_then(|v| v.as_str()).unwrap_or("");
        let status = old.get("status").and_then(|v| v.as_str()).unwrap_or("");
        // Gia hạn tài khoản đã hết hạn → mở lại.
        if status == "disabled" && ne >= today() && !oe.is_empty() && oe < today().as_str() {
            tx_run(&mut tx, "UPDATE users SET status = 'active' WHERE id = ?", &[P::I(id)]).await?;
        }
    }
    if let Some(r) = b.get("roles") {
        set_roles(&mut tx, &st.pg, &u, id, &typ, r).await?;
    }
    commit(tx).await?;
    let uname = old.get("username").and_then(|v| v.as_str()).unwrap_or("");
    audit(&st.pg, u.id, "user.update", "user", Some(id), &format!("Cập nhật tài khoản {uname}"), Some(&json!({ "changes": d_json(&data), "roles": b.get("roles") }))).await;
    ok(json!({ "ok": true }))
}

async fn user_reset_password(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let t = one(&st.pg, "SELECT id, username FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(nf)?;
    if id != u.id && is_admin_account(&st.pg, id).await && !is_sysadmin(&u) {
        return Err(forb("Chỉ quản trị hệ thống mới đặt lại mật khẩu tài khoản quản trị"));
    }
    let given = body.as_ref().and_then(|Json(b)| b.get("password")).filter(|v| !v.is_null() && v.as_str() != Some("")).map(jstr);
    let pw = match given {
        Some(p) => {
            check_policy(&p)?;
            crate::policy::check(&st.pg, Some(id), &p).await.map_err(bad)?;
            p
        }
        None => temp_password_for(&st.pg).await,
    };
    let hp = hash(&pw)?;
    let db = &st.pg;
    crate::policy::remember(db, id).await;
    sqlx::query("UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?")
        .bind(hp)
        .bind(now_ts())
        .bind(id)
        .execute(db)
        .await
        .map_err(dberr)?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?").bind(id).execute(db).await.map_err(dberr)?;
    huy_lien_ket_cua(&mut *db.acquire().await.map_err(dberr)?, id).await?;
    let un = t.get("username").and_then(|v| v.as_str()).unwrap_or("");
    audit(db, u.id, "user.reset_password", "user", Some(id), &format!("Đặt lại mật khẩu {un}"), None).await;
    ok(json!({ "password": pw }))
}

async fn user_status(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let active = body.as_ref().and_then(|Json(b)| b.get("status")).and_then(|v| v.as_str()) == Some("active");
    let status = if active { "active" } else { "disabled" };
    if id == u.id && !active {
        return Err(bad("Không thể tự khóa tài khoản của chính mình"));
    }
    let t = one(&st.pg, "SELECT id, username FROM users WHERE id = ?", &[P::I(id)]).await.ok_or_else(nf)?;
    // Per-object: chỉ quản trị hệ thống được khóa tài khoản quản trị.
    if !active && is_admin_account(&st.pg, id).await && !is_sysadmin(&u) {
        return Err(forb("Chỉ quản trị hệ thống được khóa tài khoản quản trị"));
    }
    // Đang làm thủ tục nghỉ việc mà còn việc mở thì nhắc bàn giao trước; `force` để khóa khẩn cấp.
    let force = body.as_ref().is_some_and(|Json(b)| b["force"] == json!(true));
    let pending = if active { 0 } else { crate::hrm::offboard_pending(&st.pg, id).await.map_err(dberr)? };
    if pending > 0 && !force {
        let msg = format!("Người này đang làm thủ tục nghỉ việc và còn {pending} việc chưa bàn giao");
        return Err((StatusCode::CONFLICT, Json(json!({ "error": msg, "details": { "code": "HANDOVER_PENDING", "open": pending } }))).into_response());
    }
    sqlx::query("UPDATE users SET status = ?, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?").bind(status).bind(now_ts()).bind(id).execute(&st.pg).await.map_err(dberr)?;
    if !active {
        sqlx::query("DELETE FROM sessions WHERE user_id = ?").bind(id).execute(&st.pg).await.map_err(dberr)?;
    }
    let un = t.get("username").and_then(|v| v.as_str()).unwrap_or("");
    audit(&st.pg, u.id, if active { "user.enable" } else { "user.disable" }, "user", Some(id), &format!("{} tài khoản {un}{}", if active { "Mở khóa" } else { "Vô hiệu hóa" }, if pending > 0 { format!(" (khi còn {pending} việc chưa bàn giao)") } else { String::new() }), None).await;
    ok(json!({ "ok": true }))
}

async fn user_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    if !is_sysadmin(&u) {
        return Err(forb("Chỉ quản trị hệ thống được xóa tài khoản"));
    }
    if id == u.id {
        return Err(bad("Không thể xóa chính mình"));
    }
    let t = one(&st.pg, "SELECT id, username FROM users WHERE id = ?", &[P::I(id)]).await.ok_or_else(nf)?;
    sqlx::query("UPDATE users SET deleted_at = ?, status = 'disabled', username = username || '#xoa' || id WHERE id = ?").bind(now_ts()).bind(id).execute(&st.pg).await.map_err(dberr)?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?").bind(id).execute(&st.pg).await.map_err(dberr)?;
    let un = t.get("username").and_then(|v| v.as_str()).unwrap_or("");
    audit(&st.pg, u.id, "user.delete", "user", Some(id), &format!("Xóa tài khoản {un}"), None).await;
    ok(json!({ "ok": true }))
}

/// Gộp đơn vị `src` vào `dst`: chuyển người và đơn vị trực thuộc rồi xóa mềm `src`. Hồ sơ cũ (công việc,
/// văn bản...) vẫn ghi theo đơn vị cũ nên không ai tự nhiên xem được thêm qua lịch sử.
async fn merge_departments(db: &PgPool, src: i64, dst: i64, at: &str) -> Result<(u64, u64), String> {
    let fail = |e: sqlx::Error| {
        tracing::error!("dept merge: {e}");
        "Không gộp được phòng ban".to_string()
    };
    if src == dst {
        return Err("Chọn một phòng ban khác để gộp vào".into());
    }
    let mut tx = db.begin().await.map_err(fail)?;
    for id in [src, dst] {
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_one(&mut *tx).await.map_err(fail)?;
        if n == 0 {
            return Err("Phòng ban không tồn tại".into());
        }
    }
    let below: i64 = sqlx::query_scalar(
        "WITH RECURSIVE d(id) AS (SELECT ?1 UNION SELECT c.id FROM departments c JOIN d ON c.parent_id = d.id WHERE c.deleted_at IS NULL) SELECT COUNT(*) FROM d WHERE id = ?2",
    )
    .bind(src)
    .bind(dst)
    .fetch_one(&mut *tx)
    .await
    .map_err(fail)?;
    if below > 0 {
        return Err("Không gộp được vào đơn vị trực thuộc của chính nó".into());
    }
    let users = sqlx::query("UPDATE users SET department_id = ?1, updated_at = ?2 WHERE department_id = ?3 AND deleted_at IS NULL")
        .bind(dst).bind(at).bind(src).execute(&mut *tx).await.map_err(fail)?.rows_affected();
    let children = sqlx::query("UPDATE departments SET parent_id = ?1, updated_at = ?2 WHERE parent_id = ?3 AND deleted_at IS NULL")
        .bind(dst).bind(at).bind(src).execute(&mut *tx).await.map_err(fail)?.rows_affected();
    sqlx::query("UPDATE departments SET deleted_at = ?1 WHERE id = ?2").bind(at).bind(src).execute(&mut *tx).await.map_err(fail)?;
    tx.commit().await.map_err(fail)?;
    Ok((users, children))
}
async fn dept_merge(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    // Chuyển người sang đơn vị khác là sửa tài khoản, nên cần cả hai quyền.
    need(&u, DEPTS)?;
    need(&u, "admin.users.manage")?;
    let into = b.get("into_id").and_then(Value::as_i64).ok_or_else(|| bad("Chọn phòng ban nhận"))?;
    let (users, children) = merge_departments(&st.pg, id, into, &now_ts()).await.map_err(bad)?;
    audit(&st.pg, u.id, "department.merge", "department", Some(id), &format!("Gộp phòng ban #{id} vào #{into}: {users} người, {children} đơn vị trực thuộc"), None).await;
    ok(json!({ "ok": true, "users": users, "children": children }))
}

/// Tách một đơn vị: lập đơn vị mới ngang cấp (cùng cha, cùng loại) rồi chuyển đúng những người và đơn vị trực thuộc
/// được chọn từ `src` sang. Chọn sai (người hay đơn vị không thuộc `src`) thì không đổi gì cả.
async fn split_department(db: &PgPool, src: i64, name: &str, code: Option<&str>, users: &[i64], children: &[i64], at: &str) -> Result<i64, String> {
    let fail = |e: sqlx::Error| {
        tracing::error!("dept split: {e}");
        "Không tách được phòng ban (kiểm tra tên, mã không trùng)".to_string()
    };
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 200 {
        return Err("Nhập tên đơn vị mới (tối đa 200 ký tự)".into());
    }
    if users.is_empty() && children.is_empty() {
        return Err("Chọn người hoặc đơn vị trực thuộc cần chuyển sang đơn vị mới".into());
    }
    let mut tx = db.begin().await.map_err(fail)?;
    let new_id = sqlx::query("INSERT INTO departments (name, code, parent_id, kind, created_at, updated_at) SELECT ?1, ?2, parent_id, kind, ?3, ?3 FROM departments WHERE id = ?4 AND deleted_at IS NULL")
        .bind(name).bind(code.map(str::trim).filter(|c| !c.is_empty())).bind(at).bind(src).execute(&mut *tx).await.map_err(fail)?;
    if new_id.rows_affected() == 0 {
        return Err("Phòng ban không tồn tại".into());
    }
    let new_id = new_id.last_insert_rowid();
    for u in users {
        let n = sqlx::query("UPDATE users SET department_id = ?1, updated_at = ?2 WHERE id = ?3 AND department_id = ?4 AND deleted_at IS NULL")
            .bind(new_id).bind(at).bind(u).bind(src).execute(&mut *tx).await.map_err(fail)?.rows_affected();
        if n != 1 {
            return Err("Có người không thuộc đơn vị đang tách".into());
        }
    }
    for c in children {
        let n = sqlx::query("UPDATE departments SET parent_id = ?1, updated_at = ?2 WHERE id = ?3 AND parent_id = ?4 AND deleted_at IS NULL")
            .bind(new_id).bind(at).bind(c).bind(src).execute(&mut *tx).await.map_err(fail)?.rows_affected();
        if n != 1 {
            return Err("Có đơn vị không trực thuộc đơn vị đang tách".into());
        }
    }
    tx.commit().await.map_err(fail)?;
    Ok(new_id)
}
async fn dept_split(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    need(&u, "admin.users.manage")?;
    let ids = |k: &str| {
        let mut v: Vec<i64> = b[k].as_array().map(|l| l.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
        v.sort_unstable();
        v.dedup();
        v
    };
    let (users, children) = (ids("user_ids"), ids("child_ids"));
    let name = b["name"].as_str().unwrap_or("");
    let new_id = split_department(&st.pg, id, name, b["code"].as_str(), &users, &children, &now_ts()).await.map_err(bad)?;
    audit(&st.pg, u.id, "department.split", "department", Some(id), &format!("Tách phòng ban #{id} thành #{new_id}: {} người, {} đơn vị trực thuộc", users.len(), children.len()), None).await;
    ok(json!({ "ok": true, "id": new_id, "users": users.len(), "children": children.len() }))
}

#[cfg(test)]
mod merge_tests {
    use super::*;

    #[tokio::test]
    async fn gop_chuyen_nguoi_va_don_vi_con() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO departments (id, name, created_at, updated_at) VALUES (91,'A','x','x'), (92,'B','x','x')",
            "INSERT INTO departments (id, name, parent_id, created_at, updated_at) VALUES (93,'A1',91,'x','x')",
            "INSERT INTO users (id, username, full_name, department_id, status, password_hash) VALUES (91,'u91','U',91,'active','x')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert!(merge_departments(&db, 91, 91, "t").await.is_err());
        assert!(merge_departments(&db, 91, 93, "t").await.is_err(), "không gộp vào đơn vị con");
        assert_eq!(merge_departments(&db, 91, 92, "t").await.unwrap(), (1, 1));
        assert!(merge_departments(&db, 91, 92, "t").await.is_err(), "đơn vị đã xóa");
        let parent: i64 = sqlx::query_scalar("SELECT parent_id FROM departments WHERE id = 93").fetch_one(&db).await.unwrap();
        assert_eq!(parent, 92);
    }

    #[tokio::test]
    async fn tach_chi_chuyen_dung_nguoi_duoc_chon() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO departments (id, name, created_at, updated_at) VALUES (91,'A','x','x'), (92,'B','x','x')",
            "INSERT INTO users (id, username, full_name, department_id, status, password_hash) VALUES (91,'u91','U',91,'active','x'), (92,'u92','V',92,'active','x')",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        assert!(split_department(&db, 91, "Mới", None, &[91, 92], &[], "t").await.is_err(), "người đơn vị khác");
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM departments WHERE name = 'Mới'").fetch_one(&db).await.unwrap();
        assert_eq!(n, 0, "lỗi thì không đổi gì");
        let id = split_department(&db, 91, "Mới", None, &[91], &[], "t").await.unwrap();
        let d: i64 = sqlx::query_scalar("SELECT department_id FROM users WHERE id = 91").fetch_one(&db).await.unwrap();
        assert_eq!(d, id);
    }
}

// ── Phòng ban ──────────────────────────────────────────────────────────────────────────────
async fn dept_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    let mut d = checked(&b, DEPT_F, false)?;
    let name = d_str(&d, "name").unwrap_or_default();
    let ts = now_ts();
    d.push(("created_at", P::S(ts.clone())));
    d.push(("updated_at", P::S(ts)));
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "departments", &d).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "department.create", "department", Some(id), &format!("Tạo {name}"), None).await;
    ok(json!({ "id": id }))
}
async fn dept_update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    let d = checked(&b, DEPT_F, true)?;
    if let Some(pid) = d_int(&d, "parent_id").filter(|p| *p != 0) {
        let n = count(
            &st.pg,
            "WITH RECURSIVE d(id) AS (SELECT ? UNION SELECT c.id FROM departments c JOIN d ON c.parent_id = d.id WHERE c.deleted_at IS NULL) SELECT COUNT(*) FROM d WHERE id = ?",
            &[P::I(id), P::I(pid)],
        )
        .await;
        if n > 0 {
            return Err(bad("Phòng ban cha không hợp lệ (tạo vòng lặp)"));
        }
    }
    let mut upd = d.clone();
    upd.push(("updated_at", P::S(now_ts())));
    let mut tx = begin(&st.pg).await?;
    tx_update(&mut tx, "departments", id, &upd).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "department.update", "department", Some(id), &format!("Cập nhật phòng ban #{id}"), Some(&d_json(&d))).await;
    ok(json!({ "ok": true }))
}
async fn dept_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    if count(&st.pg, "SELECT COUNT(*) FROM users WHERE department_id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(id)]).await > 0 {
        return Err(bad("Phòng ban còn nhân sự, hãy chuyển nhân sự trước khi xóa"));
    }
    if count(&st.pg, "SELECT COUNT(*) FROM departments WHERE parent_id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0 {
        return Err(bad("Phòng ban còn đơn vị trực thuộc"));
    }
    sqlx::query("UPDATE departments SET deleted_at = ? WHERE id = ?").bind(now_ts()).bind(id).execute(&st.pg).await.map_err(dberr)?;
    audit(&st.pg, u.id, "department.delete", "department", Some(id), &format!("Xóa phòng ban #{id}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Chức danh ──────────────────────────────────────────────────────────────────────────────
async fn pos_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    let mut d = checked(&b, POS_F, false)?;
    let name = d_str(&d, "name").unwrap_or_default();
    d.push(("created_at", P::S(now_ts())));
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "positions", &d).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "position.create", "position", Some(id), &format!("Tạo chức danh {name}"), None).await;
    ok(json!({ "id": id }))
}
async fn pos_update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    let d = checked(&b, POS_F, true)?;
    let mut tx = begin(&st.pg).await?;
    tx_update(&mut tx, "positions", id, &d).await?;
    commit(tx).await?;
    audit(&st.pg, u.id, "position.update", "position", Some(id), &format!("Cập nhật chức danh #{id}"), None).await;
    ok(json!({ "ok": true }))
}
async fn pos_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, DEPTS)?;
    if count(&st.pg, "SELECT COUNT(*) FROM users WHERE position_id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0 {
        return Err(bad("Chức danh đang được sử dụng"));
    }
    sqlx::query("UPDATE positions SET deleted_at = ? WHERE id = ?").bind(now_ts()).bind(id).execute(&st.pg).await.map_err(dberr)?;
    audit(&st.pg, u.id, "position.delete", "position", Some(id), &format!("Xóa chức danh #{id}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Vai trò & quyền ────────────────────────────────────────────────────────────────────────
/// `parent_role_id` trong thân yêu cầu: vắng = giữ nguyên, `null` = bỏ cha, số = đặt cha.
fn parent_field(b: &Value) -> Result<Option<Option<i64>>, Response> {
    match b.get("parent_role_id") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(v) => v.as_i64().filter(|n| *n > 0).map(|n| Some(Some(n))).ok_or_else(|| bad("Vai trò cha không hợp lệ")),
    }
}

/// `scope` trong thân yêu cầu: `[{kind: "own_department"} | {kind: "department"|"user", id}]`; vắng = giữ nguyên.
fn scope_field(b: &Value) -> Result<Option<Vec<(String, i64)>>, Response> {
    let Some(v) = b.get("scope") else { return Ok(None) };
    let invalid = || bad("Phạm vi quản lý không hợp lệ");
    let arr = v.as_array().filter(|a| a.len() <= 500).ok_or_else(invalid)?;
    let mut out = Vec::new();
    for x in arr {
        let kind = x.get("kind").and_then(Value::as_str).ok_or_else(invalid)?;
        let id = match kind {
            "own_department" => 0,
            "department" | "user" => x.get("id").and_then(Value::as_i64).filter(|n| *n > 0).ok_or_else(invalid)?,
            _ => return Err(invalid()),
        };
        out.push((kind.to_string(), id));
    }
    Ok(Some(out))
}

async fn set_parent(tx: &mut Tx<'_>, id: i64, parent: Option<i64>) -> Result<(), Response> {
    let Some(pid) = parent else {
        tx_run(tx, "UPDATE roles SET parent_role_id = NULL WHERE id = ?", &[P::I(id)]).await?;
        return Ok(());
    };
    if tx_run(tx, "UPDATE roles SET parent_role_id = ? WHERE id = ? AND EXISTS (SELECT 1 FROM roles p WHERE p.id = ?)", &[P::I(pid), P::I(id), P::I(pid)]).await? == 0 {
        return Err(bad("Vai trò cha không tồn tại"));
    }
    Ok(())
}

async fn set_scope(tx: &mut Tx<'_>, id: i64, items: &[(String, i64)]) -> Result<(), Response> {
    tx_run(tx, "DELETE FROM role_manage_scopes WHERE role_id = ?", &[P::I(id)]).await?;
    for (kind, target) in items {
        let exists = match kind.as_str() {
            "department" => "SELECT 1 FROM departments WHERE id = ? AND deleted_at IS NULL",
            "user" => "SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL",
            _ => "SELECT 1 WHERE ? = 0",
        };
        let found: Option<i64> = sqlx::query_scalar(exists).bind(target).fetch_optional(&mut **tx).await.map_err(dberr)?;
        if found.is_none() {
            return Err(bad("Phạm vi quản lý trỏ tới phòng ban hoặc người không tồn tại"));
        }
        tx_run(tx, "INSERT OR IGNORE INTO role_manage_scopes (role_id, kind, target_id) VALUES (?, ?, ?)", &[P::I(id), P::S(kind.clone()), P::I(*target)]).await?;
    }
    Ok(())
}

/// Kiểm trạng thái SAU khi ghi: cây không vòng, không quá sâu; vai trò `id` không vượt cha và
/// các vai trò con của nó không vượt nó (cả quyền lẫn phạm vi quản lý). Sai ⇒ từ chối, không tự cắt.
async fn check_role_tree(tx: &mut Tx<'_>, id: i64) -> Result<(), Response> {
    let rows: Vec<(i64, Option<i64>, String)> = sqlx::query_as("SELECT id, parent_role_id, name FROM roles").fetch_all(&mut **tx).await.map_err(dberr)?;
    let parents: HashMap<i64, Option<i64>> = rows.iter().map(|r| (r.0, r.1)).collect();
    for r in rows.iter().filter(|r| r.1.is_some()) {
        match rbac::role_ancestors(r.0, &parents) {
            Ok(_) => {}
            Err(rbac::RoleTreeError::Cycle) => return Err(bad("Không thể đặt vai trò cha như vậy: tạo thành vòng lặp")),
            Err(rbac::RoleTreeError::TooDeep) => return Err(bad(format!("Cây vai trò tối đa {} cấp", rbac::MAX_ROLE_DEPTH))),
            // Cha đã bị xóa ở nơi khác: chỉ chặn khi chính vai trò đang sửa bị mồ côi.
            Err(rbac::RoleTreeError::MissingParent) if r.0 == id => return Err(bad("Vai trò cha không tồn tại")),
            Err(rbac::RoleTreeError::MissingParent) => {}
        }
    }
    let edges = rows.iter().filter_map(|r| r.1.filter(|p| parents.contains_key(p)).map(|p| (r.0, p, r.2.as_str()))).filter(|e| e.0 == id || e.1 == id);
    for (child, parent, child_name) in edges {
        let extra = rbac::excess_perms(&tx_perms(tx, child).await?, &tx_perms(tx, parent).await?);
        if !extra.is_empty() {
            return Err(bad(format!("Vai trò con “{child_name}” có quyền vai trò cha không có: {}", extra.join(", "))));
        }
        if scope_exceeds(tx, child, parent).await? {
            return Err(bad(format!("Vai trò con “{child_name}” có phạm vi quản lý rộng hơn vai trò cha")));
        }
    }
    Ok(())
}

async fn tx_perms(tx: &mut Tx<'_>, role: i64) -> Result<HashSet<String>, Response> {
    let v: Vec<String> = sqlx::query_scalar("SELECT perm_code FROM role_permissions WHERE role_id = ?").bind(role).fetch_all(&mut **tx).await.map_err(dberr)?;
    Ok(v.into_iter().collect())
}

/// Con có mục phạm vi nào cha không bao trùm: phòng được bao bởi chính nó hoặc phòng cấp trên; người được
/// bao bởi chính người đó hoặc phòng (cấp trên) của họ; "phòng của mình" chỉ được bao bởi cùng mục đó.
async fn scope_exceeds(tx: &mut Tx<'_>, child: i64, parent: i64) -> Result<bool, Response> {
    let n: i64 = sqlx::query_scalar(
        "WITH RECURSIVE cover(id) AS ( \
           SELECT target_id FROM role_manage_scopes WHERE role_id = ?2 AND kind = 'department' \
           UNION SELECT d.id FROM departments d JOIN cover c ON d.parent_id = c.id WHERE d.deleted_at IS NULL) \
         SELECT COUNT(*) FROM role_manage_scopes s WHERE s.role_id = ?1 \
           AND NOT EXISTS (SELECT 1 FROM role_manage_scopes p WHERE p.role_id = ?2 AND p.kind = s.kind AND p.target_id = s.target_id) \
           AND NOT (s.kind = 'department' AND s.target_id IN (SELECT id FROM cover)) \
           AND NOT (s.kind = 'user' AND EXISTS (SELECT 1 FROM users u WHERE u.id = s.target_id AND u.department_id IN (SELECT id FROM cover)))",
    )
    .bind(child)
    .bind(parent)
    .fetch_one(&mut **tx)
    .await
    .map_err(dberr)?;
    Ok(n > 0)
}

async fn roles_list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, USERS_VIEW)?;
    let mut roles = all(
        &st.pg,
        "SELECT r.*, (SELECT COUNT(*) FROM user_roles ur JOIN users u ON u.id = ur.user_id WHERE ur.role_id = r.id AND u.deleted_at IS NULL) AS user_count \
         FROM roles r ORDER BY r.is_system DESC, r.id",
        &[],
    )
    .await;
    for r in roles.iter_mut() {
        let id = r.get("id").and_then(|v| v.as_i64()).unwrap_or(0);
        let perms: Vec<Value> = all(&st.pg, "SELECT perm_code FROM role_permissions WHERE role_id = ?", &[P::I(id)]).await.into_iter().filter_map(|x| x.get("perm_code").cloned()).collect();
        let scope = all(&st.pg, "SELECT kind, NULLIF(target_id, 0) AS id FROM role_manage_scopes WHERE role_id = ? ORDER BY kind, target_id", &[P::I(id)]).await;
        // Quyền vượt vai trò cha (seed lúc khởi động hoặc Node ghi thêm): không còn hiệu lực, phải cho quản trị thấy.
        let excess: Vec<Value> = match r.get("parent_role_id").and_then(|v| v.as_i64()) {
            Some(pid) => {
                let parent = all(&st.pg, "SELECT perm_code FROM role_permissions WHERE role_id = ?", &[P::I(pid)]).await;
                let parent: HashSet<&str> = parent.iter().filter_map(|x| x.get("perm_code").and_then(Value::as_str)).collect();
                perms.iter().filter(|p| !parent.contains("*") && !p.as_str().is_some_and(|c| parent.contains(c))).cloned().collect()
            }
            None => Vec::new(),
        };
        if let Some(o) = r.as_object_mut() {
            o.insert("perms".into(), Value::Array(perms));
            o.insert("scope".into(), Value::Array(scope));
            o.insert("excess_perms".into(), Value::Array(excess));
        }
    }
    ok(Value::Array(roles))
}
async fn perms_list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, USERS_VIEW)?;
    let mut rows = all(&st.pg, "SELECT * FROM permissions WHERE code <> '*' ORDER BY module, sort_order", &[]).await;
    for p in rows.iter_mut() {
        let m = p.get("module").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let name = MODULES.iter().find(|(id, _)| *id == m).map_or(m.clone(), |(_, n)| n.to_string());
        if let Some(o) = p.as_object_mut() {
            o.insert("module_name".into(), json!(name));
        }
    }
    ok(Value::Array(rows))
}
async fn role_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, ROLES)?;
    const RF: &[F] = &[f("code_lower", "Mã vai trò", K::S(40), true), f("name", "Tên vai trò", K::S(120), true), f("description", "description", K::S(500), false)];
    // `code` gửi lên → kiểm theo mẫu `^[a-z0-9_]+$` (khóa nội bộ `code_lower`).
    let mut body = b.clone();
    if let Some(c) = b.get("code") {
        body["code_lower"] = c.clone();
    }
    let d0 = checked(&body, RF, false)?;
    let mut d: Data = vec![];
    for (k, p) in d0 {
        d.push((if k == "code_lower" { "code" } else { k }, p));
    }
    let name = d_str(&d, "name").unwrap_or_default();
    d.push(("is_system", P::I(0)));
    d.push(("created_at", P::S(now_ts())));
    let parent = parent_field(&b)?.flatten();
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "roles", &d).await?;
    if let Some(pid) = parent {
        set_parent(&mut tx, id, Some(pid)).await?;
        check_role_tree(&mut tx, id).await?;
    }
    commit(tx).await?;
    audit(&st.pg, u.id, "role.create", "role", Some(id), &format!("Tạo vai trò {name}"), None).await;
    ok(json!({ "id": id }))
}
async fn role_update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, ROLES)?;
    let role = one(&st.pg, "SELECT * FROM roles WHERE id = ?", &[P::I(id)]).await.ok_or_else(nf)?;
    const RF: &[F] = &[f("name", "name", K::S(120), false), f("description", "description", K::S(500), false)];
    let d = checked(&b, RF, true)?;
    let code = role.get("code").and_then(|v| v.as_str()).unwrap_or("").to_string();
    // Chỉ quản trị hệ thống được cấp hoặc sửa vai trò có `*` (chặn tự nâng quyền qua ma trận phân quyền).
    if !is_sysadmin(&u) {
        let wants_star = b.get("perms").and_then(|v| v.as_array()).is_some_and(|a| a.iter().any(|p| p.as_str() == Some("*")));
        let has_star = count(&st.pg, "SELECT COUNT(*) FROM role_permissions WHERE role_id = ? AND perm_code = '*'", &[P::I(id)]).await > 0;
        if code != "admin" && (wants_star || (has_star && b.get("perms").is_some())) {
            return Err(forb("Chỉ quản trị hệ thống được cấp hoặc sửa quyền toàn hệ thống"));
        }
    }
    let parent = parent_field(&b)?;
    let scope = scope_field(&b)?;
    if parent.flatten().is_some() || scope.as_ref().is_some_and(|s| !s.is_empty()) {
        if code == "admin" {
            return Err(bad("Vai trò Quản trị hệ thống không có vai trò cha hay phạm vi quản lý"));
        }
    }
    if scope.is_some() && !is_sysadmin(&u) && count(&st.pg, "SELECT COUNT(*) FROM role_permissions WHERE role_id = ? AND perm_code = '*'", &[P::I(id)]).await > 0 {
        return Err(forb("Chỉ quản trị hệ thống được cấp hoặc sửa quyền toàn hệ thống"));
    }
    let mut tx = begin(&st.pg).await?;
    // Ghi trước, kiểm sau trong cùng giao dịch: lệnh ghi đầu tiên giữ khóa ghi, hai yêu cầu song song
    // không thể cùng lọt (A nhận cha B, B nhận cha A).
    tx_run(&mut tx, "UPDATE roles SET id = id WHERE id = ?", &[P::I(id)]).await?;
    tx_update(&mut tx, "roles", id, &d).await?;
    if let Some(p) = parent {
        set_parent(&mut tx, id, p).await?;
    }
    if let Some(items) = &scope {
        set_scope(&mut tx, id, items).await?;
    }
    if let Some(arr) = b.get("perms").and_then(|v| v.as_array()) {
        if code != "admin" {
            // Per-object: vai trò `admin` giữ "*" — không ai sửa tập quyền của nó (admin cũng không).
            tx_run(&mut tx, "DELETE FROM role_permissions WHERE role_id = ?", &[P::I(id)]).await?;
            for c in arr.iter().map(jstr) {
                tx_run(&mut tx, "INSERT INTO role_permissions (role_id, perm_code) SELECT ?, code FROM permissions WHERE code = ?", &[P::I(id), P::S(c)]).await?;
            }
        }
    }
    let perms_changed = code != "admin" && b.get("perms").is_some_and(Value::is_array);
    if parent.is_some() || scope.is_some() || perms_changed {
        check_role_tree(&mut tx, id).await?;
    }
    commit(tx).await?;
    let rn = role.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let mut changed = json!({ "perms": b.get("perms") });
    for k in ["parent_role_id", "scope"] {
        if let Some(v) = b.get(k) {
            changed[k] = v.clone();
        }
    }
    audit(&st.pg, u.id, "role.update", "role", Some(id), &format!("Cập nhật vai trò {rn}"), Some(&changed)).await;
    ok(json!({ "ok": true }))
}
async fn role_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, ROLES)?;
    let role = one(&st.pg, "SELECT * FROM roles WHERE id = ?", &[P::I(id)]).await.ok_or_else(nf)?;
    if role.get("is_system").and_then(|v| v.as_i64()).unwrap_or(0) != 0 {
        return Err(bad("Không thể xóa vai trò hệ thống"));
    }
    // Xóa cha sẽ gỡ ràng buộc của con ⇒ từ chối. Kiểm ngay trong lệnh xóa để không hở khi chạy song song.
    let gone = sqlx::query("DELETE FROM roles WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM roles c WHERE c.parent_role_id = ?1)")
        .bind(id)
        .execute(&st.pg)
        .await
        .map_err(dberr)?;
    if gone.rows_affected() == 0 {
        return Err(bad("Vai trò đang có vai trò con — chuyển hoặc gỡ vai trò con trước"));
    }
    sqlx::query("DELETE FROM role_manage_scopes WHERE role_id = ?").bind(id).execute(&st.pg).await.map_err(dberr)?;
    let rn = role.get("name").and_then(|v| v.as_str()).unwrap_or("");
    audit(&st.pg, u.id, "role.delete", "role", Some(id), &format!("Xóa vai trò {rn}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Cấu hình (đọc) ─────────────────────────────────────────────────────────────────────────
async fn settings_get(State(st): State<AppState>, AuthUser(u): AuthUser) -> Out {
    need(&u, USERS_VIEW)?;
    let mut out = serde_json::Map::new();
    for k in SETTING_KEYS {
        let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(*k).fetch_optional(&st.pg).await.map_err(dberr)?.flatten();
        let v = match raw {
            Some(s) => serde_json::from_str::<Value>(&s).unwrap_or(Value::String(s)),
            // Node trả mảng rỗng khi chưa cấu hình; giao diện lặp trực tiếp trên giá trị này.
            None if *k == "security.require_2fa_roles" => json!([]),
            None => Value::Null,
        };
        out.insert((*k).into(), v);
    }
    ok(Value::Object(out))
}

// ── Cấu hình (ghi) ─────────────────────────────────────────────────────────────────────────
/// Ghi một lượt khoá vào `settings` (giá trị JSON như `settings.set` của Node) rồi báo Node bỏ đệm.
pub(crate) async fn save_settings(db: &PgPool, events: &Events, uid: i64, items: &[(&str, Value)]) -> Result<(), Response> {
    if items.is_empty() {
        return Ok(());
    }
    let mut tx = begin(db).await?;
    for (k, v) in items {
        tx_run(
            &mut tx,
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[P::S((*k).into()), P::S(v.to_string()), P::S(now_ts()), P::I(uid)],
        )
        .await?;
    }
    commit(tx).await?;
    let keys: Vec<&str> = items.iter().map(|(k, _)| *k).collect();
    events.settings_changed(&keys).await;
    Ok(())
}

/// Thân yêu cầu của tuyến cấu hình phân hệ: phải là đối tượng và chỉ gồm khoá trong `keys`; giá trị không được là
/// danh sách hay đối tượng, trừ khoá có trong `nested`.
pub(crate) fn settings_body<'a>(b: &'a Value, keys: &[&str], nested: &[&str]) -> Result<&'a serde_json::Map<String, Value>, Response> {
    let body = b.as_object().ok_or_else(|| bad("Dữ liệu cấu hình không hợp lệ"))?;
    if body.keys().any(|k| !keys.contains(&k.as_str())) {
        return Err(bad("Có khóa cấu hình không được phép ghi"));
    }
    match body.iter().find(|(k, v)| (v.is_array() || v.is_object()) && !nested.contains(&k.as_str())) {
        Some((k, _)) => Err(bad(format!("Giá trị của khóa {k} không hợp lệ"))),
        None => Ok(body),
    }
}

/// Kiểm và chuẩn hoá một khoá, khớp `r.put('/settings')` của Node. Chặt hơn Node: giá trị của khoá
/// thường không được là danh sách hay đối tượng.
fn setting_value(key: &str, v: &Value, roles: &HashSet<String>) -> Result<Value, String> {
    let int_in = |lo: i64, hi: i64, msg: String| match jnum(v) {
        Some(n) if n.fract() == 0.0 && n >= lo as f64 && n <= hi as f64 => Ok(json!(n as i64)),
        _ => Err(msg),
    };
    match key {
        // Cờ bật/tắt: chỉ nhận "1" hoặc rỗng, để không ai ghi được chuỗi lạ vào chỗ quyết định
        // máy chủ được gọi ra đâu.
        "sso.cho_phep_may_noi_bo" => Ok(json!(if matches!(v, Value::Bool(true)) || jstr(v) == "1" || jstr(v) == "true" { "1" } else { "" })),
        // Dòng 569 — dải IP được phép đăng nhập. Nhận đúng dạng mà phần chấm công vẫn dùng
        // (`1.2.3.4`, `1.2.3.0/24`, `1.2.3.1-1.2.3.50`); dòng nào sai thì TỪ CHỐI cả lệnh ghi, vì một
        // dòng sai lặng lẽ bị bỏ qua là mất đúng phần giới hạn mà người ta tưởng đã đặt.
        "security.login_ip_allow" => {
            let t: String = jstr(v).trim().chars().take(2000).collect();
            if t.is_empty() {
                return Ok(json!(""));
            }
            let (rules, errors) = crate::attendance::engine::parse_ip_rules(&t);
            if !errors.is_empty() {
                return Err(format!("Dải IP không hợp lệ: {}", errors.join(", ")));
            }
            if rules.is_empty() {
                return Err("Dải IP không hợp lệ".into());
            }
            Ok(json!(t))
        }
        "security.require_2fa_roles" => {
            let list = match v {
                Value::Null => &[][..],
                Value::Array(a) => a.as_slice(),
                _ => return Err("Danh sách vai trò bắt buộc xác thực hai lớp không hợp lệ".into()),
            };
            let mut seen = HashSet::new();
            Ok(Value::Array(list.iter().map(jstr).filter(|c| roles.contains(c) && seen.insert(c.clone())).map(Value::String).collect()))
        }
        "profile.lock_phone" | "profile.lock_birth_date" => Ok(Value::Bool(crate::account::js_truthy(v))),
        _ if v.is_array() || v.is_object() => Err(format!("Giá trị của khóa {key} không hợp lệ")),
        _ if v.is_null() => Ok(Value::Null),
        "security.login_history_days" => int_in(30, 3650, "Số ngày lưu lịch sử đăng nhập phải từ 30 đến 3650".into()),
        "api.rate_per_minute" => int_in(10, 5000, "Giá trị giới hạn lượt gọi API mỗi phút phải từ 10 đến 5000".into()),
        "api.log_days" => int_in(7, 3650, "Giá trị số ngày lưu nhật ký API phải từ 7 đến 3650".into()),
        _ => Ok(v.clone()),
    }
}

/// Chỉ ghi được các khoá trong `SETTING_KEYS`; có khoá lạ thì từ chối cả yêu cầu, không ghi gì.
async fn settings_put(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let body = b.as_object().ok_or_else(|| bad("Dữ liệu cấu hình không hợp lệ"))?;
    if body.keys().any(|k| !SETTING_KEYS.contains(&k.as_str())) {
        return Err(bad("Có khóa cấu hình không được phép ghi"));
    }
    let roles: HashSet<String> = sqlx::query_scalar::<_, String>("SELECT code FROM roles").fetch_all(&st.pg).await.map_err(dberr)?.into_iter().collect();
    let mut items = Vec::new();
    for k in SETTING_KEYS {
        if let Some(v) = body.get(*k) {
            items.push((*k, setting_value(k, v, &roles).map_err(bad)?));
        }
    }
    // Dòng 569 — CHỐNG TỰ KHOÁ MÌNH: đặt dải IP mà chính máy đang đặt không nằm trong đó thì sau khi
    // lưu không ai vào được nữa, kể cả người vừa lưu. Từ chối trước, đừng để phải gỡ bằng tay trong
    // cơ sở dữ liệu.
    if let Some((_, v)) = items.iter().find(|(k, _)| *k == "security.login_ip_allow") {
        let t = v.as_str().unwrap_or("");
        let ip = crate::auth::client_ip(&h);
        if !t.trim().is_empty() && !crate::attendance::engine::ip_allowed(&ip, t) {
            return Err(bad(format!("Máy bạn đang dùng ({ip}) không nằm trong dải IP vừa đặt — lưu xong sẽ không ai đăng nhập được nữa")));
        }
    }
    save_settings(&st.pg, &st.events, u.id, &items).await?;
    let changed = Value::Object(items.into_iter().map(|(k, v)| (k.to_string(), v)).collect());
    audit(&st.pg, u.id, "settings.update", "settings", None, "Cập nhật cấu hình hệ thống", Some(&changed)).await;
    ok(json!({ "ok": true }))
}

#[cfg(test)]
mod settings_write_tests {
    use super::*;

    async fn db() -> PgPool {
        let db = PgPool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER)").execute(&db).await.unwrap();
        db
    }

    /// Node tắt hoặc cầu tắt: lệnh ghi vẫn phải thành công.
    #[tokio::test]
    async fn ghi_thanh_cong_khi_khong_bao_duoc_node() {
        let db = db().await;
        for (upstream, secret, name) in [("http://127.0.0.1:1", "khoa-thu", "Node tắt"), ("", "", "cầu tắt")] {
            let events = Events::new(reqwest::Client::new(), upstream, secret);
            assert!(save_settings(&db, &events, 1, &[("org.name", json!(name))]).await.is_ok(), "{name}");
            let v: String = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'org.name'").fetch_one(&db).await.unwrap();
            assert_eq!(v, json!(name).to_string());
        }
    }

    #[test]
    fn than_cau_hinh_phan_he() {
        let ok = |b: Value| settings_body(&b, &["a", "m"], &["m"]).is_ok();
        assert!(ok(json!({ "a": 1, "m": { "x": 1 } })));
        assert!(!ok(json!({ "a": 1, "la": 1 })), "khóa lạ: từ chối cả yêu cầu");
        assert!(!ok(json!({ "a": [1] })));
        assert!(!ok(json!([])));
    }

    #[test]
    fn chuan_hoa_gia_tri() {
        let roles: HashSet<String> = ["admin".to_string(), "hr".to_string()].into();
        let f = |k: &str, v: Value| setting_value(k, &v, &roles);
        assert_eq!(f("security.require_2fa_roles", json!(["hr", "la", "hr"])), Ok(json!(["hr"])));
        assert_eq!(f("security.require_2fa_roles", Value::Null), Ok(json!([])));
        assert!(f("security.require_2fa_roles", json!("hr")).is_err());
        assert_eq!(f("api.log_days", json!("30")), Ok(json!(30)));
        assert!(f("api.log_days", json!(6)).is_err());
        assert!(f("security.login_history_days", json!(30.5)).is_err());
        assert_eq!(f("profile.lock_phone", json!("")), Ok(json!(false)));
        assert!(f("org.name", json!({ "a": 1 })).is_err());
    }
}

// ── Ngày lễ ────────────────────────────────────────────────────────────────────────────────
async fn holidays_list(State(st): State<AppState>, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let rows = match q.get("year").and_then(|y| y.parse::<i64>().ok()).filter(|y| *y != 0) {
        Some(y) => all(&st.pg, "SELECT * FROM holidays WHERE date LIKE ? ORDER BY date", &[P::S(format!("{y}-%"))]).await,
        None => all(&st.pg, "SELECT * FROM holidays ORDER BY date", &[]).await,
    };
    ok(Value::Array(rows))
}
async fn holiday_create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    const HF: &[F] = &[
        f("date", "Ngày", K::D, true),
        f("name", "Tên ngày lễ", K::S(200), true),
        f("part", "Buổi nghỉ", K::E(&["full", "morning", "afternoon"]), false),
        f("kind", "Loại ngày", K::E(&["holiday", "makeup"]), false),
    ];
    let mut d = checked(&b, HF, false)?;
    if d_get(&d, "part").is_none() {
        d.push(("part", P::S("full".into())));
    }
    if d_get(&d, "kind").is_none() {
        d.push(("kind", P::S("holiday".into())));
    }
    let kind = d_str(&d, "kind").unwrap_or_default();
    if kind == "makeup" {
        d_set(&mut d, "part", P::S("full".into()));
    }
    let date = d_str(&d, "date").unwrap_or_default();
    if !valid_date(&date) {
        return Err(bad("Ngày không hợp lệ"));
    }
    if count(&st.pg, "SELECT COUNT(*) FROM holidays WHERE date = ?", &[P::S(date.clone())]).await > 0 {
        return Err(bad("Ngày này đã được khai báo, hãy sửa dòng hiện có"));
    }
    let name = d_str(&d, "name").unwrap_or_default();
    let part = d_str(&d, "part").unwrap_or_default();
    let mut tx = begin(&st.pg).await?;
    let id = tx_insert(&mut tx, "holidays", &d).await?;
    commit(tx).await?;
    let extra = if kind == "makeup" { " (làm bù)".to_string() } else if part != "full" { format!(" (nghỉ buổi {})", if part == "morning" { "sáng" } else { "chiều" }) } else { String::new() };
    audit(&st.pg, u.id, "holiday.create", "holiday", Some(id), &format!("{date} – {name}{extra}"), None).await;
    ok(json!({ "id": id }))
}
async fn holiday_update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let old = one(&st.pg, "SELECT * FROM holidays WHERE id = ?", &[P::I(id)]).await.ok_or_else(nf)?;
    const HF: &[F] = &[
        f("date", "Ngày", K::D, false),
        f("name", "Tên ngày lễ", K::S(200), false),
        f("part", "part", K::E(&["full", "morning", "afternoon"]), false),
        f("kind", "kind", K::E(&["holiday", "makeup"]), false),
    ];
    let mut d = checked(&b, HF, true)?;
    let kind = d_str(&d, "kind").or_else(|| old.get("kind").and_then(|v| v.as_str()).map(String::from)).unwrap_or_default();
    if kind == "makeup" {
        d_set(&mut d, "part", P::S("full".into()));
    }
    if let Some(dt) = d_str(&d, "date") {
        if !valid_date(&dt) {
            return Err(bad("Ngày không hợp lệ"));
        }
    }
    let mut tx = begin(&st.pg).await?;
    tx_update(&mut tx, "holidays", id, &d).await?;
    commit(tx).await?;
    let od = old.get("date").and_then(|v| v.as_str()).unwrap_or("");
    let on = old.get("name").and_then(|v| v.as_str()).unwrap_or("");
    audit(&st.pg, u.id, "holiday.update", "holiday", Some(id), &format!("Sửa ngày {od} – {on}"), Some(&d_json(&d))).await;
    ok(json!({ "ok": true }))
}
async fn holiday_delete(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    sqlx::query("DELETE FROM holidays WHERE id = ?").bind(id).execute(&st.pg).await.map_err(dberr)?;
    audit(&st.pg, u.id, "holiday.delete", "holiday", Some(id), "Xóa ngày lễ", None).await;
    ok(json!({ "ok": true }))
}

// ── Giám sát: lịch sử đăng nhập, nhật ký, phiên ───────────────────────────────────────────
fn paging(q: &HashMap<String, String>, def: i64, max: i64) -> (i64, i64) {
    let page = q.get("page").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v >= 1).unwrap_or(1);
    let size = q.get("size").and_then(|v| v.parse::<i64>().ok()).filter(|v| *v >= 1).unwrap_or(def).min(max);
    (size, (page - 1) * size)
}
async fn login_history(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    if !(u.can(AUDIT) || u.can(USERS_MANAGE)) {
        return Err(forb("Bạn không có quyền thực hiện thao tác này"));
    }
    let mut wh = vec!["1=1".to_string()];
    let mut ps: Vec<P> = vec![];
    let nz = |k: &str| q.get(k).filter(|v| !v.is_empty()).cloned();
    if let Some(v) = nz("user_id").and_then(|v| v.parse::<i64>().ok()) {
        wh.push("h.user_id = ?".into());
        ps.push(P::I(v));
    }
    if let Some(v) = q.get("success").filter(|v| *v == "1" || *v == "0") {
        wh.push("h.success = ?".into());
        ps.push(P::I(v.parse().unwrap_or(0)));
    }
    if let Some(v) = nz("from") {
        wh.push("h.created_at >= ?".into());
        ps.push(P::S(format!("{} 00:00:00", v.chars().take(10).collect::<String>())));
    }
    if let Some(v) = nz("to") {
        wh.push("h.created_at <= ?".into());
        ps.push(P::S(format!("{} 23:59:59", v.chars().take(10).collect::<String>())));
    }
    if let Some(v) = nz("ip") {
        wh.push("h.ip LIKE ?".into());
        ps.push(P::S(format!("%{}%", v.chars().take(60).collect::<String>())));
    }
    if let Some(v) = nz("q") {
        wh.push("(h.username LIKE ? OR u.full_name LIKE ?)".into());
        let l = format!("%{}%", v.chars().take(60).collect::<String>());
        ps.push(P::S(l.clone()));
        ps.push(P::S(l));
    }
    let base = format!("FROM login_history h LEFT JOIN users u ON u.id = h.user_id WHERE {}", wh.join(" AND "));
    let (limit, offset) = paging(&q, 50, 200);
    let mut ps2 = ps.clone();
    ps2.push(P::I(limit));
    ps2.push(P::I(offset));
    let items = all(
        &st.pg,
        &format!("SELECT h.id, h.user_id, h.username, h.success, h.method, h.reason, h.ip, h.browser, h.created_at, u.full_name {base} ORDER BY h.id DESC LIMIT ? OFFSET ?"),
        &ps2,
    )
    .await;
    let total = count(&st.pg, &format!("SELECT COUNT(*) {base}"), &ps).await;
    ok(json!({ "total": total, "items": items }))
}
async fn audit_list(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    need(&u, AUDIT)?;
    let mut wh = vec!["1=1".to_string()];
    let mut ps: Vec<P> = vec![];
    let nz = |k: &str| q.get(k).filter(|v| !v.is_empty()).cloned();
    if let Some(v) = nz("user_id").and_then(|v| v.parse::<i64>().ok()) {
        wh.push("a.user_id = ?".into());
        ps.push(P::I(v));
    }
    if let Some(v) = nz("entity") {
        wh.push("a.entity = ?".into());
        ps.push(P::S(v));
    }
    if let Some(v) = nz("action") {
        wh.push("a.action LIKE ?".into());
        ps.push(P::S(format!("{v}%")));
    }
    if let Some(v) = nz("from") {
        wh.push("a.created_at >= ?".into());
        ps.push(P::S(format!("{v} 00:00:00")));
    }
    if let Some(v) = nz("to") {
        wh.push("a.created_at <= ?".into());
        ps.push(P::S(format!("{v} 23:59:59")));
    }
    if let Some(v) = nz("q") {
        wh.push("(a.summary LIKE ? OR a.action LIKE ?)".into());
        ps.push(P::S(format!("%{v}%")));
        ps.push(P::S(format!("%{v}%")));
    }
    let w = wh.join(" AND ");
    let total = count(&st.pg, &format!("SELECT COUNT(*) FROM audit_logs a WHERE {w}"), &ps).await;
    let (limit, offset) = paging(&q, 50, 200);
    let mut ps2 = ps.clone();
    ps2.push(P::I(limit));
    ps2.push(P::I(offset));
    let items = all(
        &st.pg,
        &format!(
            "SELECT a.id, a.user_id, a.action, a.entity, a.entity_id, a.summary, a.ip, a.created_at, u.full_name AS user_name \
             FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE {w} ORDER BY a.id DESC LIMIT ? OFFSET ?"
        ),
        &ps2,
    )
    .await;
    ok(json!({ "total": total, "items": items }))
}
async fn audit_one(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need(&u, AUDIT)?;
    let id: i64 = id.parse().map_err(|_| nf())?;
    let row = one(&st.pg, "SELECT * FROM audit_logs WHERE id = ?", &[P::I(id)]).await.ok_or_else(nf)?;
    ok(row)
}
async fn sessions_list(State(st): State<AppState>, AuthUser(u): AuthUser, jar: CookieJar) -> Out {
    need(&u, USERS_MANAGE)?;
    let cur = jar.get(auth::SESSION_COOKIE).map(|c| auth::hash_token(c.value()));
    let rows = all(
        &st.pg,
        "SELECT s.id, s.user_id, s.created_at, s.last_seen_at, s.expires_at, s.ip, s.user_agent, u.full_name, u.username \
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY s.last_seen_at DESC",
        &[P::S(now_ts())],
    )
    .await;
    let out: Vec<Value> = rows
        .into_iter()
        .map(|mut r| {
            let full = r.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if let Some(o) = r.as_object_mut() {
                o.insert("id".into(), json!(full.chars().take(16).collect::<String>()));
                o.insert("current".into(), json!(cur.as_deref() == Some(full.as_str())));
            }
            r
        })
        .collect();
    ok(Value::Array(out))
}
async fn session_revoke(State(st): State<AppState>, AuthUser(u): AuthUser, Path(prefix): Path<String>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    if prefix.len() != 16 || !prefix.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) {
        return Err(bad("Yêu cầu không hợp lệ"));
    }
    sqlx::query("DELETE FROM sessions WHERE substr(id, 1, 16) = ?").bind(&prefix).execute(&st.pg).await.map_err(dberr)?;
    audit(&st.pg, u.id, "session.revoke", "session", None, "Thu hồi phiên đăng nhập", None).await;
    ok(json!({ "ok": true }))
}

// ── Thao tác hàng loạt, nhập từ tệp, đặt lại 2FA ───────────────────────────────────────────
async fn tx_id(tx: &mut Tx<'_>, sql: &str, ps: &[P]) -> Result<Option<i64>, Response> {
    use sqlx::Row;
    let row = bind(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).fetch_optional(&mut **tx).await.map_err(dberr)?;
    Ok(row.and_then(|r| r.try_get::<i64, _>(0).ok()))
}

const BULK: &[&str] = &["disable", "enable", "reset_password", "password_link", "set_department", "add_role", "remove_role"];

async fn users_bulk(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let db = &st.pg;
    let mut ids: Vec<i64> = vec![];
    for i in b.get("ids").and_then(|v| v.as_array()).into_iter().flatten().filter_map(jnum).filter(|n| n.fract() == 0.0).map(|n| n as i64) {
        if !ids.contains(&i) && ids.len() < 500 {
            ids.push(i);
        }
    }
    if ids.is_empty() {
        return Err(bad("Chưa chọn tài khoản nào"));
    }
    let action = b.get("action").and_then(|v| v.as_str()).unwrap_or("");
    if !BULK.contains(&action) {
        return Err(bad("Thao tác không hợp lệ"));
    }
    let mut dept: Option<(i64, String)> = None;
    let mut role: Option<(i64, String, String)> = None;
    if action == "set_department" {
        let did = b.get("department_id").and_then(jnum).map_or(0, |n| n as i64);
        let d = one(db, "SELECT id, name FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(did)]).await.ok_or_else(|| bad("Phòng ban không hợp lệ"))?;
        dept = Some((did, d.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string()));
    }
    if action == "add_role" || action == "remove_role" {
        if !u.can(ROLES) {
            return Err(forb("Bạn không có quyền phân vai trò"));
        }
        let code = b.get("role").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let r = one(db, "SELECT id, code, name FROM roles WHERE code = ?", &[P::S(code.clone())]).await.ok_or_else(|| bad("Vai trò không hợp lệ"))?;
        if code == "admin" && !is_sysadmin(&u) {
            return Err(forb("Chỉ quản trị hệ thống được gán hoặc gỡ vai trò Quản trị hệ thống"));
        }
        role = Some((r.get("id").and_then(|v| v.as_i64()).unwrap_or(0), code, r.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string()));
    }
    let tag = "(thao tác hàng loạt)";
    let (mut done, mut skipped, mut passwords) = (0, Vec::<String>::new(), Vec::<Value>::new());
    let mut links: Vec<Value> = vec![];
    for id in ids {
        let Some(t) = one(db, "SELECT id, username, full_name, status, department_id, last_login_at, password_changed_at, COALESCE(account_type, 'staff') AS account_type FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else {
            skipped.push(format!("#{id}: không tồn tại"));
            continue;
        };
        let s = |k: &str| t.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let (un, full) = (s("username"), s("full_name"));
        let admin_acc = is_admin_account(db, id).await;
        let ts = now_ts();
        let mut tx = begin(db).await?;
        let step: Result<(&str, String, Option<Value>), String> = match action {
            "disable" => {
                if id == u.id {
                    Err("không thể tự khóa tài khoản của chính mình".into())
                } else if admin_acc && !is_sysadmin(&u) {
                    Err("chỉ quản trị hệ thống được khóa tài khoản quản trị".into())
                } else if crate::hrm::offboard_pending(db, id).await.map_err(dberr)? > 0 {
                    Err("đang làm thủ tục nghỉ việc, còn việc chưa bàn giao (khóa riêng từng tài khoản nếu khẩn cấp)".into())
                } else {
                    tx_run(&mut tx, "UPDATE users SET status = 'disabled', failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?", &[P::S(ts), P::I(id)]).await?;
                    tx_run(&mut tx, "DELETE FROM sessions WHERE user_id = ?", &[P::I(id)]).await?;
                    Ok(("user.disable", format!("Vô hiệu hóa tài khoản {un} {tag}"), None))
                }
            }
            "enable" => {
                tx_run(&mut tx, "UPDATE users SET status = 'active', failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?", &[P::S(ts), P::I(id)]).await?;
                Ok(("user.enable", format!("Mở khóa tài khoản {un} {tag}"), None))
            }
            "reset_password" => {
                if id != u.id && admin_acc && !is_sysadmin(&u) {
                    Err("chỉ quản trị hệ thống mới đặt lại mật khẩu tài khoản quản trị".into())
                } else {
                    let pw = temp_password_for(db).await;
                    let hp = hash(&pw)?;
                    tx_run(&mut tx, "UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?", &[P::S(hp), P::S(ts), P::I(id)]).await?;
                    tx_run(&mut tx, "DELETE FROM sessions WHERE user_id = ?", &[P::I(id)]).await?;
                    huy_lien_ket_cua(&mut *tx, id).await?;
                    passwords.push(json!({ "id": id, "username": un, "full_name": full, "password": pw }));
                    Ok(("user.reset_password", format!("Đặt lại mật khẩu {un} {tag}"), None))
                }
            }
            // Chỉ cho tài khoản chưa ai dùng: mật khẩu tạm / mặc định đang có bị bỏ, chỉ liên kết mới đặt được.
            "password_link" => {
                if admin_acc && !is_sysadmin(&u) {
                    Err("chỉ quản trị hệ thống mới cấp liên kết cho tài khoản quản trị".into())
                } else if s("account_type") == "service" {
                    Err("tài khoản dịch vụ không đăng nhập bằng mật khẩu".into())
                } else if s("status") != "active" {
                    Err("tài khoản đang bị khóa".into())
                } else if !s("last_login_at").is_empty() || !s("password_changed_at").is_empty() {
                    Err("đã đăng nhập hoặc đã tự đặt mật khẩu; dùng \"Đặt lại mật khẩu\"".into())
                } else {
                    tx_run(&mut tx, "UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_until = NULL, updated_at = ? WHERE id = ?", &[P::S(CHUA_DAT.into()), P::S(ts), P::I(id)]).await?;
                    tx_run(&mut tx, "DELETE FROM sessions WHERE user_id = ?", &[P::I(id)]).await?;
                    tx_run(&mut tx, "DELETE FROM login_challenges WHERE user_id = ?", &[P::I(id)]).await?;
                    links.push(lien_ket(&mut tx, id, &un, &full).await?);
                    Ok(("user.password_link", format!("Cấp liên kết đặt mật khẩu cho {un} {tag}"), None))
                }
            }
            "set_department" => {
                let (did, dname) = dept.clone().unwrap_or_default();
                tx_run(&mut tx, "UPDATE users SET department_id = ?, updated_at = ? WHERE id = ?", &[P::I(did), P::S(ts), P::I(id)]).await?;
                Ok(("user.update", format!("Chuyển {un} sang {dname} {tag}"), Some(json!({ "department_id": { "from": t.get("department_id"), "to": did } }))))
            }
            "add_role" => {
                let (rid, code, name) = role.clone().unwrap_or_default();
                if code == "admin" && s("account_type") != "staff" {
                    Err("tài khoản khách, dịch vụ không được mang vai trò Quản trị hệ thống".into())
                } else if tx_run(&mut tx, "INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", &[P::I(id), P::I(rid)]).await? == 0 {
                    Err(format!("đã có vai trò {name}"))
                } else {
                    Ok(("user.roles", format!("Gán vai trò {name} cho {un} {tag}"), Some(json!({ "add": code }))))
                }
            }
            _ => {
                let (rid, code, name) = role.clone().unwrap_or_default();
                if id == u.id && code == "admin" {
                    Err("không thể tự gỡ vai trò Quản trị hệ thống của chính mình".into())
                } else if tx_run(&mut tx, "DELETE FROM user_roles WHERE user_id = ? AND role_id = ?", &[P::I(id), P::I(rid)]).await? == 0 {
                    Err(format!("không có vai trò {name}"))
                } else {
                    Ok(("user.roles", format!("Gỡ vai trò {name} của {un} {tag}"), Some(json!({ "remove": code }))))
                }
            }
        };
        match step {
            Ok((act, summary, data)) => {
                commit(tx).await?;
                audit(db, u.id, act, "user", Some(id), &summary, data.as_ref()).await;
                done += 1;
            }
            Err(m) => skipped.push(format!("{full}: {m}")),
        }
    }
    ok(json!({ "action": action, "done": done, "skipped": skipped, "passwords": passwords, "links": links }))
}

async fn users_import(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let db = &st.pg;
    let rows = b.get("rows").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let update_existing = b.get("update_existing").is_some_and(|v| !matches!(v, Value::Null | Value::Bool(false)) && v.as_str() != Some(""));
    let default_hash = match mat_khau_mac_dinh() {
        Some(p) => Some(hash(&p)?),
        None => None,
    };
    let mut links: Vec<Value> = vec![];
    let (mut created, mut updated, mut managers) = (0, 0, 0);
    let (mut skipped, mut errors) = (Vec::<String>::new(), Vec::<String>::new());
    let mut pending: Vec<(i64, String, usize)> = vec![];
    let mut tx = begin(db).await?;
    for (i, row) in rows.iter().enumerate() {
        let line = i + 2;
        let text = |k: &str| row.get(k).filter(|v| !v.is_null()).map(jstr).filter(|s| !s.is_empty());
        let mut dept_id = Value::Null;
        if let Some(d) = text("department") {
            match tx_id(&mut tx, "SELECT id FROM departments WHERE (code = ? OR name = ?) AND deleted_at IS NULL", &[P::S(d.clone()), P::S(d.clone())]).await? {
                Some(x) => dept_id = json!(x),
                None => {
                    errors.push(format!("Dòng {line}: không tìm thấy phòng/tổ \"{d}\""));
                    continue;
                }
            }
        }
        let mut pos_id = Value::Null;
        if let Some(p) = text("position") {
            if let Some(x) = tx_id(&mut tx, "SELECT id FROM positions WHERE (code = ? OR name = ?) AND deleted_at IS NULL", &[P::S(p.clone()), P::S(p)]).await? {
                pos_id = json!(x);
            }
        }
        let mut clean = row.as_object().cloned().unwrap_or_default();
        clean.remove("manager");
        clean.remove("manager_id");
        if text("job_group").is_some_and(|g| !JOB_GROUPS.contains(&g.as_str())) {
            clean.remove("job_group");
        }
        clean.insert("department_id".into(), dept_id);
        clean.insert("position_id".into(), pos_id);
        let mut data = match validate(&Value::Object(clean), USER_F, false) {
            Ok(d) => d,
            Err(e) => {
                errors.push(format!("Dòng {line}: {e}"));
                continue;
            }
        };
        let username = d_str(&data, "username").unwrap_or_default();
        let existing = tx_id(&mut tx, "SELECT id FROM users WHERE lower(username) = lower(?) AND deleted_at IS NULL", &[P::S(username.clone())]).await?;
        let uid = if let Some(id) = existing {
            if !update_existing {
                skipped.push(format!("{username} (đã tồn tại)"));
                continue;
            }
            // Per-object: người không phải quản trị hệ thống không được sửa tài khoản quản trị qua tệp nhập.
            if id != u.id && !is_sysadmin(&u) && is_admin_account(db, id).await {
                errors.push(format!("Dòng {line}: chỉ quản trị hệ thống được sửa tài khoản quản trị"));
                continue;
            }
            let mut upd: Data = vec![("updated_at", P::S(now_ts()))];
            for k in ["full_name", "title", "department_id", "position_id", "job_group", "support_kind", "email", "phone"] {
                match d_get(&data, k) {
                    Some(P::N) | None => {}
                    Some(P::S(s)) if s.is_empty() => {}
                    Some(p) => upd.push((k, p.clone())),
                }
            }
            tx_update(&mut tx, "users", id, &upd).await?;
            updated += 1;
            id
        } else {
            let ts = now_ts();
            let full_name = d_str(&data, "full_name").unwrap_or_default();
            data.push(("password_hash", P::S(default_hash.clone().unwrap_or_else(|| CHUA_DAT.to_string()))));
            data.push(("status", P::S("active".into())));
            data.push(("must_change_password", P::I(1)));
            data.push(("created_at", P::S(ts.clone())));
            data.push(("updated_at", P::S(ts)));
            let id = match tx_insert(&mut tx, "users", &data).await {
                Ok(id) => id,
                Err(_) => {
                    errors.push(format!("Dòng {line}: không lưu được (dữ liệu trùng hoặc không hợp lệ)"));
                    continue;
                }
            };
            tx_run(&mut tx, "INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'staff'", &[P::I(id)]).await?;
            if default_hash.is_none() {
                links.push(lien_ket(&mut tx, id, &username, &full_name).await?);
            }
            created += 1;
            id
        };
        if let Some(m) = text("manager") {
            pending.push((uid, m.trim().to_lowercase(), line));
        }
    }
    // Lượt 2: gán quản lý trực tiếp (người quản lý có thể nằm sau trong tệp).
    for (uid, mgr, line) in pending {
        match tx_id(&mut tx, "SELECT id FROM users WHERE lower(username) = ? AND deleted_at IS NULL", &[P::S(mgr.clone())]).await? {
            None => errors.push(format!("Dòng {line}: không tìm thấy quản lý \"{mgr}\"")),
            Some(m) if m != uid => {
                tx_run(&mut tx, "UPDATE users SET manager_id = ? WHERE id = ?", &[P::I(m), P::I(uid)]).await?;
                managers += 1;
            }
            Some(_) => {}
        }
    }
    commit(tx).await?;
    audit(db, u.id, "user.import", "user", None, &format!("Nhập tài khoản từ tệp: tạo {created}, cập nhật {updated}, gán quản lý {managers}"), None).await;
    ok(json!({ "created": created, "updated": updated, "managers": managers, "skipped": skipped, "errors": errors, "links": links }))
}

async fn user_reset_2fa(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    need(&u, USERS_MANAGE)?;
    let db = &st.pg;
    let t = one(db, "SELECT username, CASE WHEN totp_secret IS NOT NULL THEN 1 ELSE 0 END AS twofa FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(nf)?;
    if id != u.id && is_admin_account(db, id).await && !is_sysadmin(&u) {
        return Err(forb("Chỉ quản trị hệ thống mới đặt lại xác thực hai lớp của tài khoản quản trị"));
    }
    if t.get("twofa").and_then(|v| v.as_i64()) != Some(1) {
        return Err(bad("Tài khoản này chưa bật xác thực hai lớp"));
    }
    let mut tx = begin(db).await?;
    tx_run(&mut tx, "UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_pending_at = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?", &[P::I(id)]).await?;
    tx_run(&mut tx, "DELETE FROM user_backup_codes WHERE user_id = ?", &[P::I(id)]).await?;
    tx_run(&mut tx, "DELETE FROM login_challenges WHERE user_id = ?", &[P::I(id)]).await?;
    tx_run(
        &mut tx,
        "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) \
         VALUES (?, 'security.2fa_reset', 'Xác thực hai lớp của bạn đã được quản trị đặt lại', \
         'Bạn có thể bật lại tại trang Thông tin cá nhân. Nếu không yêu cầu việc này, hãy liên hệ ngay quản trị hệ thống.', \
         '/profile?tab=security', 'user', ?, ?, 0, ?, 0)",
        &[P::I(id), P::I(id), P::I(u.id), P::S(now_ts())],
    )
    .await?;
    commit(tx).await?;
    let un = t.get("username").and_then(|v| v.as_str()).unwrap_or("");
    audit(db, u.id, "user.reset_2fa", "user", Some(id), &format!("Đặt lại xác thực hai lớp của {un}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Ngày lễ nhiều năm ──────────────────────────────────────────────────────────────────────
/// `true` = thêm mới, `false` = cập nhật dòng đã có cùng ngày.
async fn upsert_holiday(tx: &mut Tx<'_>, date: &str, name: &str, part: &str, kind: &str) -> Result<bool, Response> {
    let ps = [P::S(name.into()), P::S(part.into()), P::S(kind.into()), P::S(date.into())];
    if tx_run(tx, "UPDATE holidays SET name = ?, part = ?, kind = ? WHERE date = ?", &ps).await? > 0 {
        return Ok(false);
    }
    tx_run(tx, "INSERT INTO holidays (name, part, kind, date) VALUES (?, ?, ?, ?)", &ps).await?;
    Ok(true)
}
/// Dòng "YYYY-MM-DD|dd/mm/yyyy; Tên; buổi; loại" → mục khai báo.
fn parse_holiday_line(l: &str) -> Value {
    let mut it = l.split([';', '\t', '|']).map(str::trim);
    let (date, name, part, kind) = (it.next().unwrap_or(""), it.next().unwrap_or(""), it.next().unwrap_or(""), it.next().unwrap_or(""));
    let dmy: Vec<&str> = date.split('/').collect();
    let num = |s: &str, lo: usize, hi: usize| (lo..=hi).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_digit());
    let d = if dmy.len() == 3 && num(dmy[0], 1, 2) && num(dmy[1], 1, 2) && num(dmy[2], 4, 4) {
        format!("{}-{:0>2}-{:0>2}", dmy[2], dmy[1], dmy[0])
    } else {
        date.to_string()
    };
    let p = unaccent(part).to_lowercase();
    let k = unaccent(kind).to_lowercase();
    let part = if p.contains("sang") || p.contains("morning") { "morning" } else if p.contains("chieu") || p.contains("afternoon") { "afternoon" } else { "full" };
    let kind = if ["makeup", "lam bu", "di lam"].iter().any(|x| k.contains(x)) { "makeup" } else { "holiday" };
    json!({ "date": d, "name": name, "part": part, "kind": kind })
}
async fn holidays_bulk(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let mut items = b.get("items").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    if items.is_empty() {
        if let Some(t) = b.get("text").and_then(|v| v.as_str()) {
            items = t.lines().map(str::trim).filter(|l| !l.is_empty()).map(parse_holiday_line).collect();
        }
    }
    if items.is_empty() {
        return Err(bad("Chưa có dòng khai báo nào"));
    }
    if items.len() > 400 {
        return Err(bad("Tối đa 400 dòng mỗi lần"));
    }
    let (mut created, mut updated, mut errors) = (0, 0, Vec::<String>::new());
    let mut tx = begin(&st.pg).await?;
    for (i, it) in items.iter().enumerate() {
        let s = |k: &str| it.get(k).filter(|v| !v.is_null()).map(jstr).unwrap_or_default();
        let date: String = s("date").chars().take(10).collect();
        let name: String = s("name").trim().chars().take(200).collect();
        if !valid_date(&date) {
            errors.push(format!("Dòng {}: ngày không hợp lệ", i + 1));
            continue;
        }
        if name.is_empty() {
            errors.push(format!("Dòng {}: thiếu tên ngày", i + 1));
            continue;
        }
        let kind = if s("kind") == "makeup" { "makeup" } else { "holiday" };
        let p = s("part");
        let part = if kind != "makeup" && (p == "morning" || p == "afternoon") { p.as_str() } else { "full" };
        if upsert_holiday(&mut tx, &date, &name, part, kind).await? {
            created += 1;
        } else {
            updated += 1;
        }
    }
    commit(tx).await?;
    audit(&st.pg, u.id, "holiday.bulk", "holiday", None, &format!("Khai báo hàng loạt ngày lễ: thêm {created}, cập nhật {updated}"), None).await;
    ok(json!({ "created": created, "updated": updated, "errors": errors }))
}
async fn holidays_copy(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    need(&u, SETTINGS)?;
    let ints = |k: &str| -> Vec<i64> { b.get(k).and_then(|v| v.as_array()).into_iter().flatten().filter_map(jnum).filter(|n| n.fract() == 0.0).map(|n| n as i64).collect() };
    let ids: Vec<i64> = ints("ids").into_iter().take(400).collect();
    let mut years: Vec<i64> = vec![];
    for y in ints("years") {
        if (2000..=2100).contains(&y) && !years.contains(&y) {
            years.push(y);
        }
    }
    if ids.is_empty() {
        return Err(bad("Chọn ít nhất một ngày để sao chép"));
    }
    if years.is_empty() {
        return Err(bad("Chọn năm cần sao chép tới"));
    }
    let ph = vec!["?"; ids.len()].join(",");
    let ps: Vec<P> = ids.iter().map(|i| P::I(*i)).collect();
    let src = all(&st.pg, &format!("SELECT * FROM holidays WHERE id IN ({ph})"), &ps).await;
    let (mut created, mut updated, mut skipped) = (0, 0, Vec::<String>::new());
    let mut tx = begin(&st.pg).await?;
    for hd in &src {
        let s = |k: &str| hd.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string();
        let (od, name) = (s("date"), s("name"));
        let part = Some(s("part")).filter(|x| !x.is_empty()).unwrap_or_else(|| "full".into());
        let kind = Some(s("kind")).filter(|x| !x.is_empty()).unwrap_or_else(|| "holiday".into());
        for y in &years {
            let date = format!("{y}{}", od.get(4..).unwrap_or(""));
            if date == od {
                continue;
            }
            if !valid_date(&date) {
                skipped.push(format!("{name} ({y})"));
                continue;
            }
            if upsert_holiday(&mut tx, &date, &name, &part, &kind).await? {
                created += 1;
            } else {
                updated += 1;
            }
        }
    }
    commit(tx).await?;
    let ys = years.iter().map(|y| y.to_string()).collect::<Vec<_>>().join(", ");
    audit(&st.pg, u.id, "holiday.copy", "holiday", None, &format!("Sao chép {} ngày lễ sang năm {ys}: thêm {created}, cập nhật {updated}", src.len()), None).await;
    ok(json!({ "created": created, "updated": updated, "skipped": skipped }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn date_validation() {
        assert!(valid_date("2031-04-29"));
        assert!(!valid_date("2031-13-01"));
        assert!(!valid_date("2031-02-30"));
        assert!(valid_date("2032-02-29"));
        assert!(!valid_date("2031-2-3"));
    }
    #[test]
    fn username_rule() {
        assert!(valid_username("khach.tvgs"));
        assert!(!valid_username("ab"));
        assert!(!valid_username("có dấu"));
    }
    #[test]
    fn validate_required_and_enum() {
        let e = validate(&json!({ "full_name": "A" }), USER_F, false).unwrap_err();
        assert_eq!(e, "Tên đăng nhập là bắt buộc");
        let e = validate(&json!({ "username": "abc", "full_name": "A", "job_group": "x" }), USER_F, false).unwrap_err();
        assert_eq!(e, "job_group không hợp lệ");
        let d = validate(&json!({ "department_id": "", "is_manager": true }), USER_F, true).unwrap();
        assert!(matches!(d_get(&d, "department_id"), Some(P::N)));
        assert!(matches!(d_get(&d, "is_manager"), Some(P::I(1))));
    }
    #[test]
    fn temp_password_meets_policy() {
        assert!(check_policy(&temp_password()).is_ok());
    }
}
