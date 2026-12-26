//! delegation — Ủy quyền khi vắng mặt (`/api/delegation/*`), khớp `server/modules/delegation`.
//! Bảng `dl_delegations` do Node sở hữu; nhắc hiệu lực (scheduler), thẻ tổng quan và `ctx.delegation`
//! vẫn chạy ở Node. Tạo/hủy phát `delegation.created` / `delegation.cancelled` qua cầu A3. Xuất `?format=csv|xlsx` tự làm.

use crate::auth::AuthUser;
use crate::meetings::{csv_response, guard_csrf, ok, Out};
use crate::tables_svc::{all, insert_id, now_ts, one, run, vi, vs, P};
use axum::extract::{Path, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{from_fn, Next};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;

#[derive(Clone)]
struct DlDb(SqlitePool);
type Db = Extension<DlDb>;

const MANAGE: &str = "delegation.manage";
const SCOPES: [(&str, &str); 3] = [("requests", "Đề xuất – Phê duyệt"), ("timeoff", "Nghỉ phép – Công tác"), ("workflow", "Quy trình")];

pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'delegation', ?)")
        .bind(MANAGE)
        .bind("Quản lý ủy quyền: xem toàn bộ, tạo hộ, hủy hộ ủy quyền")
        .execute(db)
        .await?;
    for role in ["director", "hr"] {
        sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(MANAGE).bind(role).execute(db).await?;
    }
    Ok(())
}

/// Lớp per-request khớp cổng chung của Node (`auth.js`): `AuthUser` chỉ xét phiên, nên ở đây chặn thêm
/// tài khoản hết hạn (401), tài khoản khách (403 — khách không bao giờ được dùng phân hệ này) và chưa đổi
/// mật khẩu lần đầu (403). Chưa đăng nhập thì để `AuthUser` trả 401. Lỗi CSDL ⇒ chặn.
async fn gate(Extension(DlDb(db)): Db, req: Request, next: Next) -> axum::response::Response {
    if let Some(uid) = req.extensions().get::<User>().map(|u| u.id) {
        let row = sqlx::query_as::<_, (Option<String>, Option<String>, Option<i64>)>("SELECT expires_at, account_type, must_change_password FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(&db)
            .await;
        let Ok(Some((expires, kind, must_change))) = row else { return fail(StatusCode::UNAUTHORIZED, "chưa đăng nhập") };
        let deny = |msg: &str, code: &str| (StatusCode::FORBIDDEN, Json(json!({ "error": msg, "details": { "code": code } }))).into_response();
        // So theo ngày như Node: ngày hết hạn vẫn còn dùng được.
        if expires.as_deref().and_then(|e| e.get(..10)).is_some_and(|d| Some(d) < now_ts().get(..10)) {
            return fail(StatusCode::UNAUTHORIZED, "Tài khoản đã hết hạn");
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

pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    Router::new()
        .route("/api/delegation", get(list).post(create))
        .route("/api/delegation/meta", get(meta))
        .route("/api/delegation/current", get(current))
        .route("/api/delegation/{id}", get(detail))
        .route("/api/delegation/{id}/cancel", post(cancel))
        .route_layer(from_fn(gate))
        .layer(Extension(DlDb(db)))
}

fn fail(code: StatusCode, msg: impl Into<String>) -> axum::response::Response {
    (code, Json(json!({ "error": msg.into() }))).into_response()
}
fn bad(m: impl Into<String>) -> axum::response::Response {
    fail(StatusCode::BAD_REQUEST, m)
}

fn scope_name(c: &str) -> &'static str {
    SCOPES.iter().find(|(k, _)| *k == c).map_or("", |(_, v)| *v)
}
fn parse_scopes(v: &Value) -> Vec<String> {
    let a: Vec<Value> = match v {
        Value::String(s) => serde_json::from_str(s).unwrap_or_default(),
        Value::Array(a) => a.clone(),
        _ => vec![],
    };
    let mut out: Vec<String> = vec![];
    for s in a.iter().filter_map(|x| x.as_str()) {
        if !scope_name(s).is_empty() && !out.iter().any(|o| o == s) {
            out.push(s.to_string());
        }
    }
    out
}
fn scope_text(s: &[String]) -> String {
    s.iter().map(|c| scope_name(c)).collect::<Vec<_>>().join(", ")
}
/// Phạm vi trùng nhau giữa bản ghi và danh sách chọn.
fn shared(d: &Value, scopes: &[String]) -> Vec<String> {
    parse_scopes(&d["scopes"]).into_iter().filter(|s| scopes.contains(s)).collect()
}
fn fmt_dt(s: &str) -> String {
    match (s.get(11..16), s.get(8..10), s.get(5..7), s.get(0..4)) {
        (Some(t), Some(d), Some(m), Some(y)) => format!("{t} {d}/{m}/{y}"),
        _ => String::new(),
    }
}
fn state_of(d: &Value, t: &str) -> &'static str {
    if vs(d, "status") == "cancelled" {
        "cancelled"
    } else if t < vs(d, "start_at").as_str() {
        "upcoming"
    } else if t > vs(d, "end_at").as_str() {
        "expired"
    } else {
        "active"
    }
}
fn involved(u: &User, d: &Value) -> bool {
    [vi(d, "principal_id"), vi(d, "delegate_id"), vi(d, "created_by")].contains(&u.id)
}
/// Gắn `scopes` (mảng), `state`, `can_cancel` như Node.
fn out_row(u: &User, mut d: Value, t: &str) -> Value {
    let state = state_of(&d, t);
    let can_cancel = matches!(state, "upcoming" | "active") && (u.can(MANAGE) || involved(u, &d));
    d["scopes"] = json!(parse_scopes(&d["scopes"]));
    d["state"] = json!(state);
    d["can_cancel"] = json!(can_cancel);
    d
}

const OUT_SQL: &str = "SELECT d.*, p.full_name AS principal_name, p.department_id AS principal_department_id, pd.name AS principal_department_name, \
 g.full_name AS delegate_name, gd.name AS delegate_department_name, c.full_name AS created_by_name, x.full_name AS cancelled_by_name \
 FROM dl_delegations d LEFT JOIN users p ON p.id = d.principal_id LEFT JOIN departments pd ON pd.id = p.department_id \
 LEFT JOIN users g ON g.id = d.delegate_id LEFT JOIN departments gd ON gd.id = g.department_id \
 LEFT JOIN users c ON c.id = d.created_by LEFT JOIN users x ON x.id = d.cancelled_by";

async fn meta(AuthUser(u): AuthUser) -> Out {
    let scopes: serde_json::Map<String, Value> = SCOPES.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    ok(json!({
        "scopes": scopes,
        "statuses": { "upcoming": "Chưa đến hiệu lực", "active": "Đang hiệu lực", "expired": "Đã hết hạn", "cancelled": "Đã hủy" },
        "canManage": u.can(MANAGE),
    }))
}

async fn current(Extension(DlDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    let t = now_ts();
    let sql = format!("{OUT_SQL} WHERE d.deleted_at IS NULL AND d.status = 'active' AND d.end_at >= ? AND (d.principal_id = ? OR d.delegate_id = ?) ORDER BY d.start_at");
    let rows: Vec<Value> = all(&db, &sql, &[P::S(t.clone()), P::I(u.id), P::I(u.id)]).await.into_iter().map(|r| out_row(&u, r, &t)).collect();
    let pick = |k: &str| rows.iter().filter(|d| vi(d, k) == u.id).cloned().collect::<Vec<_>>();
    ok(json!({ "given": pick("principal_id"), "received": pick("delegate_id") }))
}

const EXPORT_HEADER: [&str; 9] = ["Người ủy quyền", "Phòng", "Người nhận ủy quyền", "Từ", "Đến", "Phạm vi", "Trạng thái", "Ghi chú", "Người tạo"];

/// Cột xuất tệp (cùng thứ tự với `sendCsv` của Node), thêm "Lý do hủy" ở cuối.
fn export_row(d: &Value) -> Vec<String> {
    let scopes: Vec<String> = d["scopes"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect();
    let state = match vs(d, "state").as_str() {
        "upcoming" => "Chưa đến hiệu lực",
        "active" => "Đang hiệu lực",
        "expired" => "Đã hết hạn",
        "cancelled" => "Đã hủy",
        _ => "",
    };
    vec![
        vs(d, "principal_name"), vs(d, "principal_department_name"), vs(d, "delegate_name"), fmt_dt(&vs(d, "start_at")), fmt_dt(&vs(d, "end_at")),
        scope_text(&scopes), state.to_string(), vs(d, "note"), vs(d, "created_by_name"), vs(d, "cancel_reason"),
    ]
}

fn export(format: &str, rows: &[Value]) -> Out {
    let mut header = EXPORT_HEADER.to_vec();
    header.push("Lý do hủy");
    let data: Vec<Vec<String>> = rows.iter().map(export_row).collect();
    if format == "csv" {
        return Ok(csv_response("danh-sach-uy-quyen.csv", &header, data));
    }
    let bytes = crate::docgen::xlsx_bytes("danh-sach-uy-quyen", &header, &data).map_err(|e| {
        tracing::error!("delegation: xuất xlsx: {e}");
        fail(StatusCode::INTERNAL_SERVER_ERROR, "không tạo được tệp Excel")
    })?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            (header::CONTENT_DISPOSITION, "attachment; filename=\"danh-sach-uy-quyen.xlsx\""),
        ],
        bytes,
    )
        .into_response())
}

async fn list(Extension(DlDb(db)): Db, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let get = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let mut w: Vec<&str> = vec!["d.deleted_at IS NULL"];
    let mut ps: Vec<P> = vec![];
    match get("scope") {
        "mine" => {
            w.push("d.principal_id = ?");
            ps.push(P::I(u.id));
        }
        "received" => {
            w.push("d.delegate_id = ?");
            ps.push(P::I(u.id));
        }
        "all" => {
            if !u.can(MANAGE) {
                return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền xem toàn bộ ủy quyền"));
            }
        }
        _ => {
            w.push("(d.principal_id = ? OR d.delegate_id = ? OR d.created_by = ?)");
            ps.extend([P::I(u.id), P::I(u.id), P::I(u.id)]);
        }
    }
    let t = now_ts();
    match get("status") {
        "upcoming" => {
            w.push("d.status = 'active' AND d.start_at > ?");
            ps.push(P::S(t.clone()));
        }
        "active" => {
            w.push("d.status = 'active' AND d.start_at <= ? AND d.end_at >= ?");
            ps.extend([P::S(t.clone()), P::S(t.clone())]);
        }
        "expired" => {
            w.push("d.status = 'active' AND d.end_at < ?");
            ps.push(P::S(t.clone()));
        }
        "cancelled" => w.push("d.status = 'cancelled'"),
        "open" => {
            w.push("d.status = 'active' AND d.end_at >= ?");
            ps.push(P::S(t.clone()));
        }
        _ => {}
    }
    if let Ok(uid) = get("user_id").parse::<i64>() {
        w.push("(d.principal_id = ? OR d.delegate_id = ?)");
        ps.extend([P::I(uid), P::I(uid)]);
    }
    if !scope_name(get("scope_code")).is_empty() {
        w.push("d.scopes LIKE ?");
        ps.push(P::S(format!("%\"{}\"%", get("scope_code"))));
    }
    if !get("q").is_empty() {
        w.push("(p.full_name LIKE ? OR g.full_name LIKE ? OR d.note LIKE ?)");
        let like = format!("%{}%", get("q"));
        ps.extend([P::S(like.clone()), P::S(like.clone()), P::S(like)]);
    }
    ps.push(P::S(t.clone()));
    let sql = format!(
        "{OUT_SQL} WHERE {} ORDER BY CASE WHEN d.status = 'active' AND d.end_at >= ? THEN 0 ELSE 1 END, d.start_at DESC, d.id DESC LIMIT 2000",
        w.join(" AND ")
    );
    let rows: Vec<Value> = all(&db, &sql, &ps).await.into_iter().map(|r| out_row(&u, r, &t)).collect();
    match get("format") {
        f @ ("csv" | "xlsx") => export(f, &rows),
        _ => ok(Value::Array(rows)),
    }
}

const NOT_FOUND: &str = "Không tìm thấy ủy quyền";

async fn detail(Extension(DlDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let id: i64 = id.parse().map_err(|_| fail(StatusCode::NOT_FOUND, NOT_FOUND))?;
    let sql = format!("{OUT_SQL} WHERE d.id = ? AND d.deleted_at IS NULL");
    let Some(row) = one(&db, &sql, &[P::I(id)]).await else { return Err(fail(StatusCode::NOT_FOUND, NOT_FOUND)) };
    if !u.can(MANAGE) && !involved(&u, &row) {
        return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền xem ủy quyền này"));
    }
    ok(out_row(&u, row, &now_ts()))
}

async fn name_of(db: &SqlitePool, id: i64) -> String {
    one(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map_or_else(|| format!("#{id}"), |r| vs(&r, "full_name"))
}

/// Số nguyên kiểu `validate` của Node: vắng/null/"" ⇒ None.
fn int_field(b: &Value, k: &str, label: &str) -> Result<Option<i64>, axum::response::Response> {
    let err = || bad(format!("{label} phải là số nguyên"));
    match b.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if s.is_empty() => Ok(None),
        Some(Value::String(s)) => s.trim().parse().map(Some).map_err(|_| err()),
        Some(v) => v.as_f64().filter(|n| n.fract() == 0.0).map(|n| Some(n as i64)).ok_or_else(err),
    }
}

/// 'YYYY-MM-DD[ T]HH:MM[:SS]' hoặc 'YYYY-MM-DD' (bổ sung `day_time`).
fn dt_field(b: &Value, k: &str, label: &str, day_time: &str) -> Result<Option<String>, axum::response::Response> {
    let s = match b.get(k).and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => return Ok(None),
    };
    let shape = |s: &str, p: &str| s.len() == p.len() && s.bytes().zip(p.bytes()).all(|(c, p)| if p == b'9' { c.is_ascii_digit() } else if p == b'T' { c == b'T' || c == b' ' } else { c == p });
    if shape(s, "9999-99-99") {
        Ok(Some(format!("{s} {day_time}")))
    } else if shape(s, "9999-99-99T99:99") {
        Ok(Some(format!("{} {}:00", &s[..10], &s[11..])))
    } else if shape(s, "9999-99-99T99:99:99") {
        Ok(Some(format!("{} {}", &s[..10], &s[11..])))
    } else {
        Err(bad(format!("Ngày giờ không hợp lệ: {label}")))
    }
}

/// Ủy quyền chưa hủy, chưa hết hạn, giao nhau về thời gian và phạm vi với [start, end].
async fn overlapping(db: &SqlitePool, principal: i64, delegate: i64, start: &str, end: &str, scopes: &[String]) -> Option<Value> {
    all(
        db,
        "SELECT * FROM dl_delegations WHERE principal_id = ? AND delegate_id = ? AND status = 'active' AND deleted_at IS NULL AND end_at >= ? AND start_at <= ? AND end_at >= ?",
        &[P::I(principal), P::I(delegate), P::S(now_ts()), P::S(end.into()), P::S(start.into())],
    )
    .await
    .into_iter()
    .find(|d| !shared(d, scopes).is_empty())
}

async fn notify(db: &SqlitePool, to: i64, kind: &str, title: String, body: &str, link: &str, id: i64, actor: i64) {
    if to == actor {
        return;
    }
    let _ = run(
        db,
        "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, 'delegation', ?, ?, 0, ?, 0)",
        &[P::I(to), P::S(kind.into()), P::S(title.chars().take(300).collect()), P::S(body.chars().take(1000).collect()), P::S(link.into()), P::I(id), P::I(actor), P::S(now_ts())],
    )
    .await;
}

async fn audit(db: &SqlitePool, uid: i64, action: &str, id: i64, summary: &str) {
    let _ = run(
        db,
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'delegation', ?, ?, ?)",
        &[P::I(uid), P::S(action.into()), P::I(id), P::S(summary.chars().take(500).collect()), P::S(now_ts())],
    )
    .await;
}

/// Trường bắt buộc còn thiếu khi tạo ủy quyền: thông báo đầu tiên và `details` theo từng trường, như Node.
fn missing_required(b: &Value) -> Option<(String, serde_json::Map<String, Value>)> {
    let mut first = None;
    let mut details = serde_json::Map::new();
    for (key, label) in [("delegate_id", "Người nhận ủy quyền"), ("end_at", "Thời điểm kết thúc"), ("scopes", "Phạm vi ủy quyền")] {
        if b.get(key).is_none_or(|v| v.is_null() || v.as_str() == Some("")) {
            let msg = format!("{label} là bắt buộc");
            first.get_or_insert_with(|| msg.clone());
            details.insert(key.into(), json!(msg));
        }
    }
    first.map(|f| (f, details))
}

async fn create(Extension(DlDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if let Some((first, details)) = missing_required(&b) {
        return Err((StatusCode::BAD_REQUEST, Json(json!({ "error": first, "details": details }))).into_response());
    }
    let principal = int_field(&b, "principal_id", "Người ủy quyền")?.filter(|v| *v != 0).unwrap_or(u.id);
    let Some(delegate) = int_field(&b, "delegate_id", "Người nhận ủy quyền")? else { return Err(bad("Người nhận ủy quyền là bắt buộc")) };
    let start_in = dt_field(&b, "start_at", "Thời điểm bắt đầu", "00:00:00")?;
    let Some(end) = dt_field(&b, "end_at", "Thời điểm kết thúc", "23:59:59")? else { return Err(bad("Thời điểm kết thúc là bắt buộc")) };
    let Some(raw_scopes) = b.get("scopes").filter(|v| !v.is_null()) else { return Err(bad("Phạm vi ủy quyền là bắt buộc")) };
    if !raw_scopes.is_array() {
        return Err(bad("Phạm vi ủy quyền phải là danh sách"));
    }
    let note: String = b.get("note").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if note.chars().count() > 2000 {
        return Err(bad("note tối đa 2000 ký tự"));
    }
    if principal != u.id && !u.can(MANAGE) {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ người có quyền quản lý ủy quyền được tạo hộ cho người khác"));
    }
    if one(&db, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(principal)]).await.is_none() {
        return Err(bad("Người ủy quyền không tồn tại"));
    }
    if delegate == principal {
        return Err(bad("Không thể ủy quyền cho chính mình"));
    }
    if one(&db, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(delegate)]).await.is_none() {
        return Err(bad("Người nhận ủy quyền không tồn tại hoặc đã ngừng hoạt động"));
    }
    let scopes = parse_scopes(raw_scopes);
    if scopes.is_empty() {
        return Err(bad("Cần chọn ít nhất một phạm vi ủy quyền (đề xuất, nghỉ phép, quy trình)"));
    }
    let t = now_ts();
    let start = start_in.filter(|s| *s >= t).unwrap_or_else(|| t.clone()); // không ủy quyền lùi về quá khứ
    if end <= start {
        return Err(bad("Thời điểm kết thúc phải sau thời điểm bắt đầu và sau thời điểm hiện tại"));
    }
    let max_day = format!("{}{}", t.get(..4).and_then(|y| y.parse::<i32>().ok()).unwrap_or(0) + 1, t.get(4..10).unwrap_or(""));
    if end.get(..10).unwrap_or("") > max_day.as_str() {
        return Err(bad("Mỗi lần ủy quyền tối đa 01 năm"));
    }

    // Kiểm tra trùng rồi ghi phải tuần tự, tránh hai yêu cầu song song cùng lọt qua.
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = LOCK.lock().await;
    let (pname, dname) = (name_of(&db, principal).await, name_of(&db, delegate).await);
    if let Some(c) = overlapping(&db, delegate, principal, &start, &end, &scopes).await {
        return Err(fail(
            StatusCode::CONFLICT,
            format!("Không thể ủy quyền vòng tròn: {dname} đang ủy quyền cho {pname} ({}) từ {} đến {}", scope_text(&shared(&c, &scopes)), fmt_dt(&vs(&c, "start_at")), fmt_dt(&vs(&c, "end_at"))),
        ));
    }
    if let Some(c) = overlapping(&db, principal, delegate, &start, &end, &scopes).await {
        return Err(fail(
            StatusCode::CONFLICT,
            format!("Đã có ủy quyền cho {dname} ({}) từ {} đến {}. Hãy hủy ủy quyền cũ trước khi tạo mới.", scope_text(&shared(&c, &scopes)), fmt_dt(&vs(&c, "start_at")), fmt_dt(&vs(&c, "end_at"))),
        ));
    }
    // Cảnh báo (không chặn): người nhận cũng đang vắng trong thời gian này.
    let mut warnings: Vec<String> = vec![];
    let away = all(
        &db,
        "SELECT * FROM dl_delegations WHERE principal_id = ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ?",
        &[P::I(delegate), P::S(end.clone()), P::S(start.clone())],
    )
    .await;
    if let Some(a) = away.iter().find(|d| !shared(d, &scopes).is_empty()) {
        warnings.push(format!("{dname} cũng đã ủy quyền cho {} trong thời gian này (ủy quyền không chuyển tiếp).", name_of(&db, vi(a, "delegate_id")).await));
    }

    let started = start <= t;
    let id = insert_id(
        &db,
        "INSERT INTO dl_delegations (principal_id, delegate_id, start_at, end_at, scopes, note, status, start_notified_at, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)",
        &[
            P::I(principal), P::I(delegate), P::S(start.clone()), P::S(end.clone()), P::S(json!(scopes).to_string()),
            if note.is_empty() { P::N } else { P::S(note.clone()) },
            if started { P::S(t.clone()) } else { P::N },
            P::I(u.id), P::S(t.clone()), P::S(t.clone()),
        ],
    )
    .await?;
    let note_part = if note.is_empty() { String::new() } else { format!(". Ghi chú: {note}") };
    let body = format!("Phạm vi: {}; từ {} đến {}{note_part}", scope_text(&scopes), fmt_dt(&start), fmt_dt(&end));
    let me = name_of(&db, u.id).await;
    let on_behalf = if principal != u.id { format!(" (do {me} tạo hộ)") } else { String::new() };
    notify(&db, delegate, "delegation.received", format!("{pname} ủy quyền cho bạn xử lý thay{on_behalf}"), &body, "/delegation?scope=received", id, u.id).await;
    if principal != u.id {
        notify(&db, principal, "delegation.created", format!("{me} tạo hộ ủy quyền: bạn ủy quyền cho {dname}"), &body, "/delegation?scope=mine", id, u.id).await;
    }
    audit(&db, u.id, "delegation.create", id, &format!("Ủy quyền: {pname} cho {dname} ({}) từ {} đến {}", scope_text(&scopes), fmt_dt(&start), fmt_dt(&end))).await;
    st.events.emit("delegation.created", json!({ "id": id, "type": "delegation", "actor_id": u.id, "principal_id": principal, "delegate_id": delegate }));
    ok(json!({ "id": id, "state": if started { "active" } else { "upcoming" }, "warnings": warnings }))
}

async fn cancel(Extension(DlDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let id: i64 = id.parse().map_err(|_| fail(StatusCode::NOT_FOUND, NOT_FOUND))?;
    let Some(d) = one(&db, "SELECT * FROM dl_delegations WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await else {
        return Err(fail(StatusCode::NOT_FOUND, NOT_FOUND));
    };
    if !u.can(MANAGE) && !involved(&u, &d) {
        return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền với ủy quyền này"));
    }
    let t = now_ts();
    let state = state_of(&d, &t);
    if !matches!(state, "upcoming" | "active") {
        return Err(bad("Ủy quyền đã kết thúc hoặc đã hủy"));
    }
    let reason: String = body.as_ref().and_then(|b| b.0.get("reason")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if reason.chars().count() > 2000 {
        return Err(bad("reason tối đa 2000 ký tự"));
    }
    let n = run(
        &db,
        "UPDATE dl_delegations SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ? AND status = 'active'",
        &[P::S(t.clone()), P::I(u.id), if reason.is_empty() { P::N } else { P::S(reason.clone()) }, P::S(t), P::I(id)],
    )
    .await?;
    if n == 0 {
        return Err(bad("Ủy quyền đã kết thúc hoặc đã hủy"));
    }
    let (pname, dname) = (name_of(&db, vi(&d, "principal_id")).await, name_of(&db, vi(&d, "delegate_id")).await);
    let reason_part = if reason.is_empty() { String::new() } else { format!(". Lý do: {reason}") };
    let msg = format!("Phạm vi: {}{reason_part}", scope_text(&parse_scopes(&d["scopes"])));
    let title = format!("{} đã hủy ủy quyền: {pname} cho {dname}", name_of(&db, u.id).await);
    for other in [vi(&d, "principal_id"), vi(&d, "delegate_id")] {
        notify(&db, other, "delegation.cancelled", title.clone(), &msg, "/delegation", id, u.id).await;
    }
    audit(&db, u.id, "delegation.cancel", id, &format!("Hủy ủy quyền: {pname} cho {dname}{}", if state == "active" { " (trước hạn)" } else { "" })).await;
    st.events.emit("delegation.cancelled", json!({ "id": id, "type": "delegation", "actor_id": u.id, "principal_id": vi(&d, "principal_id"), "delegate_id": vi(&d, "delegate_id") }));
    ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn date_and_state() {
        let b = json!({ "a": "2026-01-02", "b": "2026-01-02T08:30", "c": "mai" });
        assert_eq!(dt_field(&b, "a", "A", "23:59:59").unwrap().unwrap(), "2026-01-02 23:59:59");
        assert_eq!(dt_field(&b, "b", "B", "00:00:00").unwrap().unwrap(), "2026-01-02 08:30:00");
        assert!(dt_field(&b, "c", "C", "00:00:00").is_err());
        let d = json!({ "status": "active", "start_at": "2026-01-02 00:00:00", "end_at": "2026-01-03 00:00:00" });
        assert_eq!(state_of(&d, "2026-01-01 00:00:00"), "upcoming");
        assert_eq!(state_of(&d, "2026-01-04 00:00:00"), "expired");
    }
}
