//! Bình luận dùng chung (nhóm `PORTED_CORE=comments`) — port `comments.{list,add,update,remove}` của
//! `server/core/services.js` và 4 tuyến `/api/comments*` ở `server/core/routes.js`.
//!
//! Quyền xem/bình luận hỏi `EntityRegistry`. Chỉ xử lý native loại thực thể mà **Node cũng đăng ký** và Rust đã có
//! trong sổ ([`NATIVE`]); loại còn lại chuyển nguyên yêu cầu sang Node để Node quyết (sổ Rust chưa đủ, và có loại
//! Rust đăng ký mà Node không: `pr_period`, `pr_row` — xử lý ở đây là NỚI quyền).
//!
//! Thông báo sau khi bình luận (tiêu đề, liên kết, người theo dõi, @nhắc tên, SSE, email) do Node gửi: gateway báo
//! qua cầu nối nội bộ `core.comment.added`. Thiếu cầu nối mà vẫn có Node ⇒ POST chuyển hẳn sang Node.

use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, Request, State};
use axum::http::{header, request::Parts, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, put};
use axum::{Json, Router};
use platform_core::User;
use serde_json::{json, Value};
use std::collections::HashMap;

use crate::auth::{csrf_ok, err};
use crate::tables_svc::{all, insert_id, js_str, one, placeholders, run, vi, vs, P};
use crate::{proxy, AppState};

/// Loại thực thể được quyết quyền ngay tại gateway (đã đối chiếu với `entities.register` của Node).
/// Cố ý để ngoài vì sổ Rust quyết khác Node: `esign_signature` (Rust cho bình luận, Node cấm), `rc_plan`,
/// `citizen_template`, `rc_candidate`.
const NATIVE: &[&str] = &[
    "booking", "chat_conversation", "chat_message", "citizen_petition", "citizen_reception",
    "doc_incoming", "doc_outgoing", "drive_file", "esign_doc", "goal", "goal_checkin", "gpmb_case",
    "hrm_contract", "hrm_profile", "ipm_contract", "ipm_legal", "ipm_package", "ipm_project", "kpi_evaluation",
    "kpi_violation", "meeting", "news_post", "rc_campaign", "request", "task", "task_project",
    "timeoff_request", "tr_course", "tr_lesson", "tr_plan", "user", "workflow_job",
];

/// Giới hạn thân JSON của Express (`express.json({ limit: '5mb' })`).
const MAX_JSON: usize = 5 * 1024 * 1024;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/comments", get(list).post(add).fallback(proxy::proxy_handler))
        .route("/api/comments/{id}", put(update).delete(remove).fallback(proxy::proxy_handler))
        .route("/api/comments/{id}/resolve", axum::routing::post(resolve).fallback(proxy::proxy_handler))
}

// ── Luật quyền (một chỗ duy nhất cho cả DELETE/PUT lẫn cờ `can_delete`/`can_edit`) ──────────────────────────

/// Xóa: người viết; hoặc quản trị `*` VÀ xem được thực thể chứa bình luận.
fn may_delete(u: &User, owner: i64, can_see: bool) -> bool {
    owner == u.id || (u.is_admin && can_see)
}

/// Sửa: chỉ người viết VÀ còn xem được thực thể.
fn may_edit(u: &User, owner: i64, can_see: bool) -> bool {
    owner == u.id && can_see
}

/// Đánh dấu đã giải quyết (dòng 584): người nêu góp ý, hoặc người bình luận được nội dung đó
/// (tức người đang theo việc), hoặc quản trị `*`.
fn may_resolve(u: &User, owner: i64, can_comment: bool) -> bool {
    owner == u.id || can_comment || u.is_admin
}

/// Người gọi đang XEM được thực thể (điều kiện để có danh sách) ⇒ gắn cờ cho từng bình luận.
fn add_flags(u: &User, rows: &mut [Value]) {
    for r in rows {
        let owner = vi(r, "user_id");
        if let Some(o) = r.as_object_mut() {
            o.insert("can_delete".into(), json!(may_delete(u, owner, true)));
            o.insert("can_edit".into(), json!(may_edit(u, owner, true)));
            // Người gọi xem được thực thể, nhưng bình luận được hay không thì danh sách không biết
            // ⇒ cờ này chỉ nói "người viết / quản trị", phía máy chủ vẫn hỏi lại khi POST.
            o.insert("can_resolve".into(), json!(owner == u.id || u.is_admin));
        }
    }
}

// ── Tiện ích ─────────────────────────────────────────────────────────────────────────────────────────────

/// `parseInt(v, 10)` của JS.
fn parse_int(s: &str) -> Option<i64> {
    let s = s.trim_start();
    let (sign, rest) = match s.strip_prefix('-') {
        Some(r) => (-1, r),
        None => (1, s.strip_prefix('+').unwrap_or(s)),
    };
    let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
    rest[..end].parse::<i64>().ok().map(|n| n * sign)
}

/// `String(v || '')` của JS.
fn js_text(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) | Some(Value::Bool(false)) => String::new(),
        Some(Value::Number(n)) if n.as_f64() == Some(0.0) => String::new(),
        Some(v) => js_str(v),
    }
}

fn native(st: &AppState, entity: &str) -> bool {
    NATIVE.contains(&entity) && st.entities.get(entity).is_some()
}

/// Node đăng ký `user` là `canView: () => true` (kể cả id không tồn tại); `UserEntity` của Rust đòi bản ghi còn sống.
async fn can_view(st: &AppState, u: &User, entity: &str, id: i64) -> bool {
    entity == "user" || st.entities.can_view(u, entity, id).await
}

async fn can_comment(st: &AppState, u: &User, entity: &str, id: i64) -> bool {
    entity == "user" || st.entities.can_comment(u, entity, id).await
}

async fn forward(st: &AppState, parts: Parts, body: Bytes) -> Response {
    proxy::proxy_handler(State(st.clone()), Request::from_parts(parts, Body::from(body))).await
}

/// Luật xem dòng chỉ cổng Rust biết: phải chặn TRƯỚC khi chuyển tiếp sang Node.
async fn row_hidden(st: &AppState, u: &User, entity: &str, id: Option<i64>) -> bool {
    match id {
        Some(id) if entity == "tables_record" => crate::tables_svc::rows::blocked(&st.pg, u, id).await,
        _ => false,
    }
}

/// Loại thực thể ngoài tầm gateway: có Node thì Node quyết, không có thì từ chối.
async fn forward_or_deny(st: &AppState, parts: Parts, body: Bytes, msg: &str) -> Response {
    if st.node_upstream.is_empty() {
        return err(StatusCode::FORBIDDEN, msg);
    }
    forward(st, parts, body).await
}

/// Thân yêu cầu như `express.json` đọc: `Ok(None)` = không phải JSON (để Node tự xử).
fn parse_body(h: &HeaderMap, raw: &Bytes) -> Result<Option<Value>, Response> {
    let ct = h.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    if !ct.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("application/json") {
        return Ok(if raw.is_empty() { Some(json!({})) } else { None });
    }
    if raw.is_empty() {
        return Ok(Some(json!({})));
    }
    match serde_json::from_slice::<Value>(raw) {
        Ok(v @ (Value::Object(_) | Value::Array(_))) => Ok(Some(v)),
        _ => Err(err(StatusCode::BAD_REQUEST, "Dữ liệu gửi lên không đúng định dạng JSON")),
    }
}

/// Phần chung của 4 tuyến, đúng thứ tự Node: đọc thân → CSRF → đăng nhập.
/// Có `Authorization` mà không có phiên (mã truy cập API) ⇒ Node xử (gateway không kiểm mã API).
async fn open(st: &AppState, req: Request) -> Result<(Parts, Bytes, Value, User), Response> {
    let (parts, body) = req.into_parts();
    let raw = axum::body::to_bytes(body, MAX_JSON)
        .await
        .map_err(|_| err(StatusCode::PAYLOAD_TOO_LARGE, "request entity too large"))?;
    let user = parts.extensions.get::<User>().cloned();
    if user.is_none() && parts.headers.contains_key(header::AUTHORIZATION) && !st.node_upstream.is_empty() {
        return Err(forward(st, parts, raw).await);
    }
    let write = !matches!(parts.method.as_str(), "GET" | "HEAD" | "OPTIONS");
    let json_body = if write { parse_body(&parts.headers, &raw)? } else { Some(json!({})) };
    let Some(json_body) = json_body else { return Err(forward(st, parts, raw).await) };
    if write && !csrf_ok(&parts.headers) {
        return Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"));
    }
    let Some(user) = user else {
        return Err(err(StatusCode::UNAUTHORIZED, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"));
    };
    Ok((parts, raw, json_body, user))
}

async fn audit(st: &AppState, h: &HeaderMap, uid: i64, action: &str, entity: &str, id: i64, summary: String) {
    let ip = h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map(str::trim);
    let _ = run(
        &st.pg,
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, ip, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, datetime('now','localtime'))",
        &[P::I(uid), P::S(action.into()), P::S(entity.into()), P::I(id), P::S(summary), ip.map_or(P::N, |v| P::S(v.into()))],
    )
    .await;
}

async fn live_comment(st: &AppState, id: &str) -> Option<Value> {
    let id = parse_int(id)?;
    one(&st.pg, "SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}

// ── Handlers ─────────────────────────────────────────────────────────────────────────────────────────────

async fn list(State(st): State<AppState>, Query(q): Query<HashMap<String, String>>, req: Request) -> Response {
    let (parts, raw, _, u) = match open(&st, req).await {
        Ok(x) => x,
        Err(r) => return r,
    };
    let entity = q.get("entity").cloned().unwrap_or_default();
    // Thiếu `entity_id`: Node so với NULL (danh sách rỗng), riêng `user` vẫn được xem ⇒ dùng id không thể tồn tại.
    let id = q.get("entity_id").and_then(|v| parse_int(v)).or((entity == "user").then_some(i64::MIN));
    let denied = "Bạn không có quyền xem nội dung này";
    if row_hidden(&st, &u, &entity, id).await {
        return err(StatusCode::FORBIDDEN, denied);
    }
    let (true, Some(id)) = (native(&st, &entity), id) else {
        if st.node_upstream.is_empty() {
            return err(StatusCode::FORBIDDEN, denied);
        }
        return flag_upstream(&st, &u, forward(&st, parts, raw).await).await;
    };
    if !can_view(&st, &u, &entity, id).await {
        return err(StatusCode::FORBIDDEN, denied);
    }
    let ps = [P::S(entity), P::I(id)];
    // Lọc theo đoạn và theo trạng thái đã giải quyết (dòng 584). Không truyền gì thì trả hết như cũ.
    let mut loc = String::new();
    let mut ps2: Vec<P> = ps.to_vec();
    if let Some(a) = q.get("anchor").map(|x| x.trim().to_string()).filter(|x| !x.is_empty()) {
        loc.push_str(" AND c.anchor = ?");
        ps2.push(P::S(a));
    }
    match q.get("resolved").map(String::as_str) {
        Some("1") | Some("true") => loc.push_str(" AND c.resolved_at IS NOT NULL"),
        Some("0") | Some("false") => loc.push_str(" AND c.resolved_at IS NULL"),
        _ => {}
    }
    let mut rows = all(
        &st.pg,
        &format!(
            "SELECT c.*, u.full_name AS user_name, u.avatar_color, r.full_name AS resolved_by_name \
             FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN users r ON r.id = c.resolved_by \
             WHERE c.entity = ? AND c.entity_id = ? AND c.deleted_at IS NULL{loc} ORDER BY c.id"
        ),
        &ps2,
    )
    .await;
    let files = all(
        &st.pg,
        "SELECT id, original_name, mime, size, entity_id FROM files WHERE entity = 'comment' AND deleted_at IS NULL \
         AND entity_id IN (SELECT id FROM comments WHERE entity = ? AND entity_id = ?)",
        &ps,
    )
    .await;
    for r in &mut rows {
        let cid = vi(r, "id");
        let mine: Vec<Value> = files.iter().filter(|f| vi(f, "entity_id") == cid).cloned().collect();
        r["files"] = Value::Array(mine);
    }
    add_flags(&u, &mut rows);
    Json(rows).into_response()
}

/// Danh sách do Node trả (200 ⇒ người gọi xem được thực thể): bổ sung cờ bằng đúng luật ở trên.
async fn flag_upstream(st: &AppState, u: &User, res: Response) -> Response {
    if res.status() != StatusCode::OK {
        return res;
    }
    let (mut parts, body) = res.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, usize::MAX).await else {
        return err(StatusCode::BAD_GATEWAY, "lỗi đọc phản hồi upstream");
    };
    let Ok(Value::Array(rows)) = serde_json::from_slice::<Value>(&bytes) else {
        return Response::from_parts(parts, Body::from(bytes));
    };
    // Lọc theo chính dữ liệu Node trả về, phòng khi hai bên đọc chuỗi truy vấn khác nhau.
    let mut kept = Vec::with_capacity(rows.len());
    for r in rows {
        if !row_hidden(st, u, &vs(&r, "entity"), Some(vi(&r, "entity_id"))).await {
            kept.push(r);
        }
    }
    let mut rows = kept;
    add_flags(u, &mut rows);
    parts.headers.remove(header::ETAG);
    Response::from_parts(parts, Body::from(Value::Array(rows).to_string()))
}

async fn add(State(st): State<AppState>, req: Request) -> Response {
    let (parts, raw, b, u) = match open(&st, req).await {
        Ok(x) => x,
        Err(r) => return r,
    };
    let entity = js_text(b.get("entity"));
    let id = b.get("entity_id").and_then(|v| parse_int(&js_str(v)));
    let file_ids = match b.get("file_ids") {
        None | Some(Value::Null) => Some(&[][..]),
        Some(Value::Array(a)) => Some(a.as_slice()),
        _ => None,
    };
    // Node có mà cầu nối tắt ⇒ để Node ghi luôn, nếu không người theo dõi mất thông báo.
    let lost_notify = !st.node_upstream.is_empty() && !st.events.is_enabled();
    let denied = "Bạn không có quyền bình luận";
    if entity == "tables_record" {
        // Chỉ nhận id viết đúng dạng số nguyên, để Rust và Node không hiểu khác nhau.
        let exact = b.get("entity_id").map(js_str).is_some_and(|v| !v.is_empty() && v.bytes().all(|c| c.is_ascii_digit()));
        if !exact || row_hidden(&st, &u, &entity, id).await {
            return err(StatusCode::FORBIDDEN, denied);
        }
    }
    let (true, false, Some(id), Some(file_ids)) = (native(&st, &entity), lost_notify, id, file_ids) else {
        return forward_or_deny(&st, parts, raw, denied).await;
    };
    if !can_comment(&st, &u, &entity, id).await {
        return err(StatusCode::FORBIDDEN, denied);
    }
    let body = js_text(b.get("body")).trim().to_string();
    if body.is_empty() && file_ids.is_empty() {
        return err(StatusCode::BAD_REQUEST, "Nội dung bình luận trống");
    }
    if body.encode_utf16().count() > 10000 {
        return err(StatusCode::BAD_REQUEST, "Bình luận quá dài");
    }
    // Gắn vào một đoạn cụ thể, hoặc trả lời một bình luận đang có (dòng 584).
    let anchor = js_text(b.get("anchor")).trim().to_string();
    if anchor.chars().count() > 200 {
        return err(StatusCode::BAD_REQUEST, "Mã đoạn được trỏ tới quá dài (tối đa 200 ký tự)");
    }
    let anchor_text = js_text(b.get("anchor_text")).trim().to_string();
    if anchor_text.encode_utf16().count() > 2000 {
        return err(StatusCode::BAD_REQUEST, "Đoạn trích quá dài (tối đa 2000 ký tự)");
    }
    let parent = b.get("parent_id").and_then(|v| parse_int(&js_str(v))).filter(|x| *x > 0);
    // Bình luận trả lời phải thuộc đúng thực thể này, và không trả lời một bình luận trả lời
    // (chỉ một tầng, để mạch góp ý còn đọc được).
    let mut anchor = anchor;
    let mut anchor_text = anchor_text;
    if let Some(pid) = parent {
        let Some(pc) = one(&st.pg, "SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL", &[P::I(pid)]).await else {
            return err(StatusCode::BAD_REQUEST, "Không tìm thấy bình luận được trả lời");
        };
        if vs(&pc, "entity") != entity || vi(&pc, "entity_id") != id {
            return err(StatusCode::BAD_REQUEST, "Bình luận được trả lời không thuộc nội dung này");
        }
        if pc.get("parent_id").and_then(Value::as_i64).unwrap_or(0) > 0 {
            return err(StatusCode::BAD_REQUEST, "Chỉ trả lời bình luận gốc của mạch góp ý");
        }
        // Trả lời thì theo đúng đoạn của bình luận gốc, không để lệch chỗ.
        anchor = vs(&pc, "anchor");
        anchor_text = vs(&pc, "anchor_text");
    }
    let cid = match insert_id(
        &st.pg,
        "INSERT INTO comments (entity, entity_id, user_id, body, anchor, anchor_text, parent_id, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))",
        &[
            P::S(entity.clone()), P::I(id), P::I(u.id), P::S(body),
            if anchor.is_empty() { P::N } else { P::S(anchor) },
            if anchor_text.is_empty() { P::N } else { P::S(anchor_text) },
            match parent { Some(x) => P::I(x), None => P::N },
        ],
    )
    .await
    {
        Ok(v) => v,
        Err(r) => return r,
    };
    let files: Vec<i64> = file_ids.iter().filter_map(|v| v.as_i64().or_else(|| v.as_str()?.trim().parse().ok())).collect();
    if !files.is_empty() {
        // Chỉ nhận tệp chính người này tải lên và chưa gắn vào đâu.
        let mut ps = vec![P::I(cid), P::I(u.id)];
        ps.extend(files.iter().map(|f| P::I(*f)));
        let sql = format!(
            "UPDATE files SET entity = 'comment', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND id IN ({})",
            placeholders(files.len())
        );
        if let Err(r) = run(&st.pg, &sql, &ps).await {
            return r;
        }
    }
    let Some(comment) = one(&st.pg, "SELECT * FROM comments WHERE id = ?", &[P::I(cid)]).await else {
        return err(StatusCode::INTERNAL_SERVER_ERROR, "Lỗi hệ thống. Vui lòng thử lại hoặc liên hệ quản trị.");
    };
    st.events.emit("core.comment.added", json!({ "id": cid }));
    audit(&st, &parts.headers, u.id, "comment", &entity, id, format!("Bình luận #{cid}")).await;
    Json(comment).into_response()
}

async fn update(State(st): State<AppState>, Path(id): Path<String>, req: Request) -> Response {
    let (parts, raw, b, u) = match open(&st, req).await {
        Ok(x) => x,
        Err(r) => return r,
    };
    let Some(c) = live_comment(&st, &id).await else { return err(StatusCode::NOT_FOUND, "Không tìm thấy bình luận") };
    let owner = vi(&c, "user_id");
    if owner != u.id {
        return err(StatusCode::FORBIDDEN, "Chỉ người viết mới được sửa bình luận");
    }
    let entity = vs(&c, "entity");
    let gone = "Bạn không còn quyền với nội dung này";
    if row_hidden(&st, &u, &entity, Some(vi(&c, "entity_id"))).await {
        return err(StatusCode::FORBIDDEN, gone);
    }
    if !native(&st, &entity) {
        return forward_or_deny(&st, parts, raw, gone).await;
    }
    if !may_edit(&u, owner, can_view(&st, &u, &entity, vi(&c, "entity_id")).await) {
        return err(StatusCode::FORBIDDEN, gone);
    }
    let body = js_text(b.get("body")).trim().to_string();
    if let Err(r) = run(
        &st.pg,
        "UPDATE comments SET body = ?, updated_at = datetime('now','localtime') WHERE id = ?",
        &[P::S(body), P::I(vi(&c, "id"))],
    )
    .await
    {
        return r;
    }
    Json(json!({ "ok": true })).into_response()
}

async fn remove(State(st): State<AppState>, Path(id): Path<String>, req: Request) -> Response {
    let (parts, raw, _, u) = match open(&st, req).await {
        Ok(x) => x,
        Err(r) => return r,
    };
    let Some(c) = live_comment(&st, &id).await else { return err(StatusCode::NOT_FOUND, "Không tìm thấy bình luận") };
    let owner = vi(&c, "user_id");
    let entity = vs(&c, "entity");
    let eid = vi(&c, "entity_id");
    let denied = "Chỉ người viết mới được xóa bình luận";
    let can_see = if owner == u.id {
        false // người viết luôn xóa được, khỏi hỏi sổ thực thể
    } else if !u.is_admin {
        false
    } else if native(&st, &entity) {
        can_view(&st, &u, &entity, eid).await
    } else {
        return forward_or_deny(&st, parts, raw, denied).await;
    };
    if !may_delete(&u, owner, can_see) {
        return err(StatusCode::FORBIDDEN, denied);
    }
    let cid = vi(&c, "id");
    if let Err(r) = run(&st.pg, "UPDATE comments SET deleted_at = datetime('now','localtime') WHERE id = ?", &[P::I(cid)]).await {
        return r;
    }
    audit(&st, &parts.headers, u.id, "comment.delete", &entity, eid, format!("Xóa bình luận #{cid}")).await;
    Json(json!({ "ok": true })).into_response()
}

/// Đánh dấu một mạch góp ý là **đã giải quyết**, hoặc mở lại (dòng 584).
///
/// Ai được đánh dấu: người viết bình luận gốc, hoặc người **sửa được chính nội dung** đang bàn
/// (hỏi sổ thực thể, không tự đặt luật riêng). Đánh dấu trên bình luận gốc thì cả mạch trả lời
/// theo cùng, vì một mạch chỉ có một trạng thái.
async fn resolve(State(st): State<AppState>, Path(id): Path<String>, req: Request) -> Response {
    let (parts, raw, b, u) = match open(&st, req).await {
        Ok(x) => x,
        Err(r) => return r,
    };
    let Some(c) = live_comment(&st, &id).await else { return err(StatusCode::NOT_FOUND, "Không tìm thấy bình luận") };
    let entity = vs(&c, "entity");
    let eid = vi(&c, "entity_id");
    let gone = "Bạn không còn quyền với nội dung này";
    if row_hidden(&st, &u, &entity, Some(eid)).await {
        return err(StatusCode::FORBIDDEN, gone);
    }
    if !native(&st, &entity) {
        return forward_or_deny(&st, parts, raw, gone).await;
    }
    if !can_view(&st, &u, &entity, eid).await {
        return err(StatusCode::FORBIDDEN, gone);
    }
    // Trả lời thì trạng thái thuộc về bình luận gốc của mạch.
    let goc = match c.get("parent_id").and_then(Value::as_i64).filter(|x| *x > 0) {
        Some(pid) => match one(&st.pg, "SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL", &[P::I(pid)]).await {
            Some(x) => x,
            None => c.clone(),
        },
        None => c.clone(),
    };
    let gid = vi(&goc, "id");
    if !may_resolve(&u, vi(&goc, "user_id"), can_comment(&st, &u, &entity, eid).await) {
        return err(StatusCode::FORBIDDEN, "Chỉ người nêu góp ý hoặc người sửa được nội dung mới đánh dấu đã giải quyết");
    }
    // Không truyền gì thì coi là đánh dấu đã giải quyết.
    let xong = match b.get("resolved") {
        None | Some(Value::Null) => true,
        Some(Value::Bool(x)) => *x,
        Some(v) => !matches!(js_str(v).as_str(), "" | "0" | "false"),
    };
    let sql = if xong {
        "UPDATE comments SET resolved_at = datetime('now','localtime'), resolved_by = ?2 WHERE (id = ?1 OR parent_id = ?1) AND deleted_at IS NULL"
    } else {
        "UPDATE comments SET resolved_at = NULL, resolved_by = NULL WHERE (id = ?1 OR parent_id = ?1) AND deleted_at IS NULL"
    };
    let ps = if xong { vec![P::I(gid), P::I(u.id)] } else { vec![P::I(gid)] };
    if let Err(r) = run(&st.pg, sql, &ps).await {
        return r;
    }
    let viec = if xong { "comment.resolve" } else { "comment.reopen" };
    let mo_ta = if xong { format!("Đánh dấu đã giải quyết góp ý #{gid}") } else { format!("Mở lại góp ý #{gid}") };
    audit(&st, &parts.headers, u.id, viec, &entity, eid, mo_ta).await;
    let out = one(&st.pg, "SELECT * FROM comments WHERE id = ?", &[P::I(gid)]).await.unwrap_or(json!({ "id": gid }));
    Json(out).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, is_admin: bool) -> User {
        User {
            id,
            username: format!("u{id}"),
            perms: vec![],
            is_admin,
            department_id: None,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }

    #[test]
    fn quyen_xoa_va_sua() {
        // Người viết xóa được cả khi mất quyền xem; sửa thì không.
        assert!(may_delete(&user(5, false), 5, false));
        assert!(!may_edit(&user(5, false), 5, false));
        // Quản trị chỉ dọn được trên thực thể mình xem được, và không sửa lời người khác.
        assert!(may_delete(&user(1, true), 5, true));
        assert!(!may_delete(&user(1, true), 5, false));
        assert!(!may_edit(&user(1, true), 5, true));
        assert!(!may_delete(&user(9, false), 5, true));
    }

    #[test]
    fn khong_nhan_loai_node_khong_dang_ky() {
        for t in ["pr_period", "pr_row", "esign_signature", "rc_plan", "citizen_template", "comment", "public", ""] {
            assert!(!NATIVE.contains(&t), "{t}");
        }
    }

    #[test]
    fn parse_int_va_js_text_nhu_node() {
        assert_eq!(parse_int("12abc"), Some(12));
        assert_eq!(parse_int(" -3"), Some(-3));
        assert_eq!(parse_int("abc"), None);
        assert_eq!(js_text(Some(&json!(0))), "");
        assert_eq!(js_text(Some(&json!(7))), "7");
        assert_eq!(js_text(Some(&json!({}))), "[object Object]");
    }
}
