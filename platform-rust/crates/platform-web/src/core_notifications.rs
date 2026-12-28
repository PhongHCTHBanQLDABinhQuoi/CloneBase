//! core_notifications — phía ĐỌC / ĐÁNH DẤU ĐÃ ĐỌC của thông báo (`/api/notifications*`, 6 tuyến), khớp
//! `server/core/routes.js`. Bật bằng `PORTED_CORE=notifications`. Bảng `notifications` do Node sở hữu và ghi
//! (bộ đẩy, SSE `/api/events` vẫn ở Node): module này không thêm cột, không migration.
//!
//! Kiểm quyền: per-request = đăng nhập (cổng chung ở `auth_middleware`); per-object = MỌI câu SQL đều kèm
//! `user_id = người gọi` — thông báo không có quyền nào cho phép xem hộ, kể cả quản trị `*`. Đánh dấu id của
//! người khác trả `{ok:true}` và không đổi gì, đúng như Node.
//!
//! Không ghi nội dung thông báo ra log (có thể chứa tên người, trích yếu đơn thư).

use crate::auth::{csrf_ok, err, AuthUser};
use crate::{proxy, AppState};
use axum::body::{to_bytes, Body};
use axum::extract::{Path, Query, Request, State};
use axum::http::{header, request::Parts, Method, StatusCode};
use axum::middleware::{from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use sqlx::sqlite::SqliteRow;
use sqlx::{Column, Row, SqlitePool, TypeInfo, ValueRef};

/// Giới hạn thân yêu cầu như `express.json({ limit: '5mb' })`.
const MAX_BODY: usize = 5 * 1024 * 1024;
const MENTION_SQL: &str = "(n.type = 'mention' OR n.type LIKE '%.mention' OR n.type LIKE 'mention.%')";

/// Phân hệ (trừ `admin`) theo đúng thứ tự Node nạp (`order`) — `category_of` lấy mục khớp ĐẦU TIÊN.
/// Phép thử `bang_phan_he_khop_voi_node` bắt lệch khi Node thêm/đổi phân hệ.
const MODULES: &[(&str, &str)] = &[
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

/// Mọi nhóm thông báo, đã xếp sẵn theo nhãn như `localeCompare(…, 'vi')` của Node (tập nhãn cố định nên
/// không cần thư viện đối chiếu tiếng Việt).
const BY_LABEL: &[&str] = &[
    "tables", "dashboard", "news", "comment", "gpmb", "attendance", "portal", "tasks", "ipm", "kpi", "training",
    "booking", "requests", "hrm", "onboarding", "esign", "meetings", "automation", "payroll", "goals", "timeoff",
    "workflow", "drive", "assets", "other", "citizen", "chat", "recruit", "delegation", "docs",
];

fn label_of(key: &str) -> &str {
    match key {
        "comment" => "Bình luận và nhắc tên",
        "other" => "Thông báo khác của hệ thống",
        _ => MODULES.iter().find(|(id, _)| *id == key).map_or(key, |(_, name)| *name),
    }
}

/// Nhóm của một loại thông báo — `categoryOf` trong `server/core/mail.js`.
fn category_of(kind: Option<&str>) -> &'static str {
    let t = kind.unwrap_or("").to_lowercase();
    if t.is_empty() || t == "info" {
        return "other";
    }
    if t == "comment" || t.starts_with("comment.") {
        return "comment";
    }
    let p = t.split(['.', '_', ':', '-', '/']).next().unwrap_or("");
    let plural = format!("{p}s");
    MODULES
        .iter()
        .find(|(id, _)| *id == p)
        .or_else(|| MODULES.iter().find(|(id, _)| *id == plural))
        .or_else(|| MODULES.iter().find(|(id, _)| id.starts_with(p) || p.starts_with(id)))
        .map_or("other", |(id, _)| *id)
}

// ── tham số kiểu JavaScript ───────────────────────────────────────────────────────────────────

/// Ép chuỗi như `String(v)`.
fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().map(|x| if x.is_null() { String::new() } else { js_string(x) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
        Value::Number(n) => n.as_f64().map_or_else(|| n.to_string(), |f| f.to_string()),
        other => other.to_string(),
    }
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `parseInt(s, 10)`; `None` = NaN. Số quá lớn thì chặn ở biên i64.
fn parse_int(s: &str) -> Option<i64> {
    let s = s.trim_start();
    let (neg, rest) = match s.as_bytes().first() {
        Some(b'-') => (true, &s[1..]),
        Some(b'+') => (false, &s[1..]),
        _ => (false, s),
    };
    let mut digits = rest.bytes().take_while(u8::is_ascii_digit).peekable();
    digits.peek()?;
    let n = digits.fold(0i64, |n, d| n.saturating_mul(10).saturating_add(i64::from(d - b'0')));
    Some(if neg { -n } else { n })
}

/// Gom cặp khóa/giá trị như `querystring` (bộ phân tích mặc định của Express 5 và `urlencoded` không mở
/// rộng): khóa lặp → mảng; `k[]` chỉ là một khóa tên `k[]`.
fn collect(pairs: Vec<(String, String)>) -> Map<String, Value> {
    let mut out = Map::new();
    for (key, value) in pairs {
        let value = Value::String(value);
        match out.get_mut(&key) {
            Some(Value::Array(a)) => a.push(value),
            Some(prev) => *prev = Value::Array(vec![prev.take(), value]),
            None => {
                out.insert(key, value);
            }
        }
    }
    out
}

/// `paging(query, 30, 100)` → (limit, offset).
fn paging(q: &Map<String, Value>) -> (i64, i64) {
    let int = |k: &str| q.get(k).and_then(|v| parse_int(&js_string(v))).filter(|n| *n != 0);
    let page = int("page").unwrap_or(1).max(1);
    let size = int("size").unwrap_or(30).clamp(1, 100);
    (size, (page - 1).saturating_mul(size))
}

// ── truy vấn ──────────────────────────────────────────────────────────────────────────────────

struct Filter {
    sql: String,
    /// Loại thông báo cho `IN (…)`, bind sau `user_id`.
    types: Vec<String>,
}

type Res<T> = Result<T, Response>;

fn db_err(e: sqlx::Error) -> Response {
    tracing::error!("notifications: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Lỗi hệ thống")
}

struct Group {
    key: &'static str,
    types: Vec<String>,
    count: i64,
    unread: i64,
}

/// `notifTypeGroups`: nhóm phân hệ của các loại thông báo người dùng đang có.
async fn type_groups(db: &SqlitePool, uid: i64) -> Res<Vec<Group>> {
    let rows: Vec<(Option<String>, i64, i64)> = sqlx::query_as(
        "SELECT type, COUNT(*), SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) FROM notifications WHERE user_id = ? GROUP BY type",
    )
    .bind(uid)
    .fetch_all(db)
    .await
    .map_err(db_err)?;
    let mut out: Vec<Group> = Vec::new();
    for (kind, count, unread) in rows {
        let key = category_of(kind.as_deref());
        let kind = kind.filter(|t| !t.is_empty()).unwrap_or_else(|| "info".into());
        match out.iter_mut().find(|g| g.key == key) {
            Some(g) => {
                g.types.push(kind);
                g.count += count;
                g.unread += unread;
            }
            None => out.push(Group { key, types: vec![kind], count, unread }),
        }
    }
    Ok(out)
}

/// `notifWhere`. `user_id` luôn là điều kiện đầu tiên.
async fn filter(db: &SqlitePool, uid: i64, q: &Map<String, Value>) -> Res<Filter> {
    let unread_flag = q.get("unread").and_then(Value::as_str) == Some("1");
    let tab = match q.get("tab") {
        Some(v) if truthy(Some(v)) => js_string(v),
        _ if unread_flag => "unread".into(),
        _ => String::new(),
    };
    let mut sql = String::from("n.user_id = ?");
    let mut types = Vec::new();
    if tab == "unread" || unread_flag {
        sql.push_str(" AND n.is_read = 0");
    }
    if tab == "action" {
        sql.push_str(" AND n.action = 1");
    }
    if tab == "mention" {
        sql.push_str(" AND ");
        sql.push_str(MENTION_SQL);
    }
    if let Some(m) = q.get("module").filter(|v| truthy(Some(v))) {
        let key = js_string(m);
        types = type_groups(db, uid).await?.into_iter().find(|g| g.key == key).map(|g| g.types).unwrap_or_default();
        if types.is_empty() {
            sql.push_str(" AND 0 = 1");
        } else {
            sql.push_str(&format!(" AND COALESCE(n.type, 'info') IN ({})", vec!["?"; types.len()].join(",")));
        }
    }
    Ok(Filter { sql, types })
}

/// Câu SQL chỉ ghép từ hằng số và dấu `?` — mọi giá trị đều đi qua bind.
fn bound<'q>(
    sql: String,
    uid: i64,
    types: &'q [String],
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql)).bind(uid);
    for t in types {
        q = q.bind(t.as_str());
    }
    q
}

async fn scalar(db: &SqlitePool, sql: String, uid: i64, types: &[String]) -> Res<i64> {
    bound(sql, uid, types).fetch_one(db).await.and_then(|r| r.try_get(0)).map_err(db_err)
}

/// Một hàng → JSON theo kiểu GIÁ TRỊ của SQLite (như Node trả nguyên `n.*`).
fn row_json(row: &SqliteRow) -> Value {
    let mut m = Map::new();
    for col in row.columns() {
        let i = col.ordinal();
        let kind = match row.try_get_raw(i) {
            Ok(v) if !v.is_null() => v.type_info().name().to_string(),
            _ => String::new(),
        };
        let v = match kind.as_str() {
            "" => Value::Null,
            "INTEGER" => row.try_get_unchecked::<i64, _>(i).map_or(Value::Null, Value::from),
            "REAL" => row.try_get_unchecked::<f64, _>(i).map_or(Value::Null, Value::from),
            _ => row.try_get_unchecked::<String, _>(i).map_or(Value::Null, Value::from),
        };
        m.insert(col.name().to_string(), v);
    }
    Value::Object(m)
}

const UNREAD_SQL: &str = "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0";

// ── tuyến ─────────────────────────────────────────────────────────────────────────────────────

async fn list(State(st): State<AppState>, AuthUser(u): AuthUser, Query(pairs): Query<Vec<(String, String)>>) -> Res<Response> {
    let db = &st.pg;
    let q = collect(pairs);
    let (limit, offset) = paging(&q);
    let f = filter(db, u.id, &q).await?;
    let sql = format!(
        "SELECT n.*, u.full_name AS actor_name, u.avatar_color AS actor_color FROM notifications n \
         LEFT JOIN users u ON u.id = n.actor_id WHERE {} ORDER BY n.id DESC LIMIT ? OFFSET ?",
        f.sql
    );
    let rows = bound(sql, u.id, &f.types).bind(limit).bind(offset).fetch_all(db).await.map_err(db_err)?;
    let items: Vec<Value> = rows.iter().map(row_json).collect();
    let unread = scalar(db, UNREAD_SQL.into(), u.id, &[]).await?;
    let total = scalar(db, format!("SELECT COUNT(*) FROM notifications n WHERE {}", f.sql), u.id, &f.types).await?;
    let action = scalar(db, "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND action = 1 AND is_read = 0".into(), u.id, &[]).await?;
    let mention = scalar(db, format!("SELECT COUNT(*) FROM notifications n WHERE n.user_id = ? AND n.is_read = 0 AND {MENTION_SQL}"), u.id, &[]).await?;
    Ok(Json(json!({ "items": items, "unread": unread, "total": total, "counts": { "action": action, "mention": mention } })).into_response())
}

async fn modules(State(st): State<AppState>, AuthUser(u): AuthUser) -> Res<Response> {
    let mut groups = type_groups(&st.pg, u.id).await?;
    groups.sort_by_key(|g| BY_LABEL.iter().position(|k| *k == g.key));
    let list: Vec<Value> = groups
        .iter()
        .map(|g| json!({ "key": g.key, "label": label_of(g.key), "count": g.count, "unread": g.unread }))
        .collect();
    Ok(Json(list).into_response())
}

async fn unread_count(State(st): State<AppState>, AuthUser(u): AuthUser) -> Res<Response> {
    let unread = scalar(&st.pg, UNREAD_SQL.into(), u.id, &[]).await?;
    Ok(Json(json!({ "unread": unread })).into_response())
}

/// Thân yêu cầu đã phân tích, do `gate` đặt vào extensions.
#[derive(Clone)]
struct Payload(Map<String, Value>);

async fn read_filtered(
    State(st): State<AppState>,
    AuthUser(u): AuthUser,
    Query(pairs): Query<Vec<(String, String)>>,
    axum::Extension(Payload(body)): axum::Extension<Payload>,
) -> Res<Response> {
    let mut q = collect(pairs);
    q.extend(body);
    let f = filter(&st.pg, u.id, &q).await?;
    let sql = format!(
        "UPDATE notifications SET is_read = 1 WHERE id IN (SELECT n.id FROM notifications n WHERE {} AND n.is_read = 0)",
        f.sql
    );
    let updated = bound(sql, u.id, &f.types).execute(&st.pg).await.map_err(db_err)?.rows_affected();
    Ok(Json(json!({ "ok": true, "updated": updated })).into_response())
}

async fn read_all(State(st): State<AppState>, AuthUser(u): AuthUser) -> Res<Response> {
    sqlx::query("UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0")
        .bind(u.id)
        .execute(&st.pg)
        .await
        .map_err(db_err)?;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn read_one(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>) -> Res<Response> {
    sqlx::query("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?")
        .bind(parse_int(&id))
        .bind(u.id)
        .execute(&st.pg)
        .await
        .map_err(db_err)?;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── cổng ──────────────────────────────────────────────────────────────────────────────────────

/// Phân tích thân yêu cầu như `express.json` + `express.urlencoded` của Node.
fn parse_body(parts: &Parts, bytes: &[u8]) -> Res<Map<String, Value>> {
    let kind = parts.headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let kind = kind.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if kind == "application/x-www-form-urlencoded" {
        let uri = format!("/?{}", String::from_utf8_lossy(bytes)).parse::<axum::http::Uri>();
        let pairs = uri.ok().and_then(|u| Query::<Vec<(String, String)>>::try_from_uri(&u).ok());
        return Ok(pairs.map(|Query(p)| collect(p)).unwrap_or_default());
    }
    if kind != "application/json" || bytes.is_empty() {
        return Ok(Map::new());
    }
    // Chế độ strict của Express: chỉ nhận đối tượng hoặc mảng.
    match serde_json::from_slice::<Value>(bytes) {
        Ok(Value::Object(m)) => Ok(m),
        Ok(Value::Array(_)) => Ok(Map::new()),
        _ => Err(err(StatusCode::BAD_REQUEST, "Dữ liệu gửi lên không đúng định dạng JSON")),
    }
}

/// Thứ tự chặn như Node: mã truy cập API → Node; thân hỏng 400; CSRF 403; (401 do `AuthUser`).
async fn gate(State(st): State<AppState>, req: Request, next: Next) -> Response {
    // Node sở hữu xác thực Bearer (phạm vi, giới hạn tần suất, nhật ký mã) — chuyển nguyên yêu cầu.
    let bearer = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.get(..7).is_some_and(|p| p.eq_ignore_ascii_case("bearer ")));
    if bearer {
        return proxy::proxy_handler(State(st), req).await;
    }
    if req.method() != Method::POST {
        return next.run(req).await;
    }
    let (mut parts, body) = req.into_parts();
    let Ok(bytes) = to_bytes(body, MAX_BODY).await else {
        return err(StatusCode::PAYLOAD_TOO_LARGE, "request entity too large");
    };
    let payload = match parse_body(&parts, &bytes) {
        Ok(p) => p,
        Err(r) => return r,
    };
    if !csrf_ok(&parts.headers) {
        return err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)");
    }
    parts.extensions.insert(Payload(payload));
    next.run(Request::from_parts(parts, Body::empty())).await
}

/// Phương thức khác trên các đường dẫn này rơi xuống Node (như khi cờ tắt), không trả 405.
pub(crate) fn routes(state: AppState) -> Router<AppState> {
    Router::new()
        .route("/api/notifications", get(list).fallback(proxy::proxy_handler))
        .route("/api/notifications/modules", get(modules).fallback(proxy::proxy_handler))
        .route("/api/notifications/read-filtered", post(read_filtered).fallback(proxy::proxy_handler))
        .route("/api/notifications/count", get(unread_count).fallback(proxy::proxy_handler))
        .route("/api/notifications/read-all", post(read_all).fallback(proxy::proxy_handler))
        .route("/api/notifications/{id}/read", post(read_one).fallback(proxy::proxy_handler))
        .route_layer(from_fn_with_state(state, gate))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nhom_thong_bao_nhu_node() {
        assert_eq!(category_of(None), "other");
        assert_eq!(category_of(Some("info")), "other");
        assert_eq!(category_of(Some("Comment.mention")), "comment");
        assert_eq!(category_of(Some("task.assigned")), "tasks");
        assert_eq!(category_of(Some("doc_sign")), "docs");
        assert_eq!(category_of(Some("admin.handover")), "other");
        assert_eq!(category_of(Some("mention")), "other");
    }

    #[test]
    fn tham_so_nhu_express() {
        let q = |p: &[(&str, &str)]| collect(p.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect());
        assert_eq!(paging(&q(&[])), (30, 0));
        assert_eq!(paging(&q(&[("page", "3x"), ("size", "500")])), (100, 200));
        assert_eq!(paging(&q(&[("page", "-2"), ("size", "-5")])), (1, 0));
        assert_eq!(paging(&q(&[("page", "abc"), ("size", "0")])), (30, 0));
        assert!(!q(&[("module[]", "tasks")]).contains_key("module"));
        assert_eq!(js_string(&q(&[("module", "a"), ("module", "b")])["module"]), "a,b");
        assert_eq!(parse_int("12abc"), Some(12));
        assert_eq!(parse_int("abc"), None);
    }

    /// Node thêm/đổi/bỏ phân hệ thì bảng `MODULES` và `BY_LABEL` phải sửa theo.
    #[test]
    fn bang_phan_he_khop_voi_node() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../server/modules");
        let mut found = 0;
        for entry in std::fs::read_dir(dir).expect("thư mục server/modules") {
            let path = entry.expect("mục").path();
            let Ok(src) = std::fs::read_to_string(path.join("index.js")) else { continue };
            let id = path.file_name().and_then(|n| n.to_str()).expect("tên").to_string();
            if id == "admin" {
                continue;
            }
            found += 1;
            let name = MODULES.iter().find(|(m, _)| *m == id).map(|(_, n)| *n).unwrap_or_else(|| panic!("thiếu phân hệ {id}"));
            assert!(src.contains(&format!("name: '{name}'")), "nhãn của {id} lệch Node");
            assert!(BY_LABEL.contains(&id.as_str()), "BY_LABEL thiếu {id}");
        }
        assert_eq!(found, MODULES.len());
        assert_eq!(BY_LABEL.len(), MODULES.len() + 2);
    }
}
