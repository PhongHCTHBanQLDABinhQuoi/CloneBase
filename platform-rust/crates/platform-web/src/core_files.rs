//! Tệp đính kèm dùng chung — nhóm lõi `files` (`PORTED_CORE=files`). Port `server/core/files.js`
//! và bốn tuyến `/api/files*` ở `server/core/routes.js`.
//!
//! Quyền 2 lớp: (1) đăng nhập; (2) per-object theo [`rules`]. Quản trị `*` KHÔNG vượt thực thể đã đăng ký;
//! tệp đang trình ký khóa xóa với mọi người.

mod rules;

use axum::body::{to_bytes, Body};
use axum::extract::{DefaultBodyLimit, Extension, FromRequest, Multipart, Path, Query, Request};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use platform_core::files::{classify_file_access, FileAccess, FileAcl};
use platform_core::{PgPool, User};
use rules::{Delete, FileRef, Rules};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use futures_core::Stream as _;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::auth::{csrf_ok, err, AuthUser};
use crate::AppState;

/// Đuôi tệp bị chặn — đúng danh sách `BLOCKED_EXT` của `server/core/files.js`.
const BLOCKED_EXT: &[&str] = &[
    "exe", "bat", "cmd", "com", "scr", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "msi", "msp", "dll", "cpl", "hta", "jar", "lnk", "reg", "sh",
    "php", "asp", "aspx", "jsp", "html", "htm", "svg",
];
const MAX_FILES: usize = 20;
/// Giới hạn một trường chữ (multer `fieldSize` mặc định).
const MAX_FIELD: usize = 1024 * 1024;
/// Thân không phải multipart: khớp `express.json({ limit: '5mb' })`.
const MAX_JSON: usize = 5 * 1024 * 1024;
/// Trần đọc bỏ khi từ chối sớm một yêu cầu tải lên.
const MAX_DRAIN: usize = 64 * 1024 * 1024;

struct Ctx {
    rules: Rules,
    upload_dir: PathBuf,
    max_mb: u64,
}
type Svc = Extension<Arc<Ctx>>;
type Out = Result<Response, Response>;

/// Router của nhóm. Phương thức khác trên cùng đường dẫn vẫn chuyển sang Node (không trả 405).
pub fn routes(db: PgPool) -> Router<AppState> {
    let upload_dir = PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()));
    let max_mb = std::env::var("UPLOAD_MAX_MB").ok().and_then(|x| x.parse().ok()).unwrap_or(50);
    let rules = Rules::new(db, upload_dir.clone());
    let ctx = Arc::new(Ctx { rules, upload_dir, max_mb });
    Router::new()
        .route("/api/files", get(list).post(upload).layer(DefaultBodyLimit::disable()).fallback(crate::proxy::proxy_handler))
        .route("/api/files/{id}", get(download).delete(remove).fallback(crate::proxy::proxy_handler))
        .layer(Extension(ctx))
}

fn internal<E: std::fmt::Display>(e: E) -> Response {
    tracing::error!("files: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "Lỗi hệ thống. Vui lòng thử lại hoặc liên hệ quản trị.")
}

/// Như `requireAuth` sau `csrfGuard` của Node: thiếu CSRF báo 403 trước, rồi mới 401.
fn guard_write(headers: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(headers) {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "Yêu cầu không hợp lệ (CSRF)"))
    }
}

/// `parseInt` của JS: khoảng trắng đầu, dấu, rồi các chữ số; không có chữ số ⇒ None.
fn to_int(s: &str) -> Option<i64> {
    let s = s.trim_start();
    let (sign, rest) = match s.as_bytes().first() {
        Some(b'-') => (-1, &s[1..]),
        Some(b'+') => (1, &s[1..]),
        _ => (1, s),
    };
    let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
    rest[..end].parse::<i64>().ok().map(|n| sign * n)
}

/// Tham số lặp ghép bằng "," như `String(array)` của Express.
fn param(q: &[(String, String)], name: &str) -> String {
    q.iter().filter(|(k, _)| k == name).map(|(_, v)| v.as_str()).collect::<Vec<_>>().join(",")
}

fn client_ip(headers: &HeaderMap) -> &str {
    headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()).and_then(|v| v.split(',').next()).map_or("", str::trim)
}

fn now() -> String {
    time::OffsetDateTime::now_utc()
        .to_offset(time::UtcOffset::from_hms(7, 0, 0).unwrap_or(time::UtcOffset::UTC))
        .format(time::macros::format_description!("[year]-[month]-[day] [hour]:[minute]:[second]"))
        .unwrap_or_default()
}

async fn audit(db: &PgPool, uid: i64, action: &str, entity: Option<&str>, id: Option<i64>, summary: &str, ip: &str) {
    let r = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(uid)
        .bind(action)
        .bind(entity)
        .bind(id)
        .bind(summary.chars().take(500).collect::<String>())
        .bind(ip)
        .bind(now())
        .execute(db)
        .await;
    if let Err(e) = r {
        tracing::warn!("files: không ghi được nhật ký: {e}");
    }
}

#[derive(sqlx::FromRow)]
struct FileRow {
    id: i64,
    original_name: String,
    stored_path: String,
    mime: Option<String>,
    size: i64,
    uploaded_by: Option<i64>,
    entity: Option<String>,
    entity_id: Option<i64>,
    deleted_at: Option<String>,
}

impl FileRow {
    /// Chuỗi rỗng = chưa gắn (JS coi `''` là sai).
    fn entity(&self) -> Option<&str> {
        self.entity.as_deref().filter(|e| !e.is_empty())
    }
    fn as_ref(&self) -> FileRef<'_> {
        FileRef { id: self.id, entity: self.entity(), entity_id: self.entity_id, uploaded_by: self.uploaded_by }
    }
}

async fn load(db: &PgPool, id: Option<i64>) -> Result<FileRow, Response> {
    let row: Option<FileRow> = sqlx::query_as(
        "SELECT id, original_name, stored_path, mime, size, uploaded_by, entity, entity_id, deleted_at FROM files WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(db)
    .await
    .map_err(internal)?;
    row.filter(|f| f.deleted_at.as_deref().is_none_or(str::is_empty))
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "Tệp không tồn tại"))
}

/// `canAccess` của Node.
async fn can_access(rules: &Rules, u: &User, f: &FileRow) -> Result<bool, Response> {
    let acl = FileAcl { uploaded_by: f.uploaded_by.unwrap_or(0), entity: f.entity().map(String::from), entity_id: f.entity_id, deleted: false };
    Ok(match classify_file_access(Rules::known, u, &acl) {
        FileAccess::Allow => true,
        FileAccess::Deny => false,
        FileAccess::ViaEntity(t, id) => {
            if !rules.column_allows(u, &t, id, f.id).await {
                false
            } else if Rules::known(&t) {
                rules.view_file(u, &t, id).await
            } else {
                rules.view(u, &t, id).await
            }
        }
        FileAccess::ViaComment(cid) => {
            let c: Option<(String, i64)> = sqlx::query_as("SELECT entity, entity_id FROM comments WHERE id = ?")
                .bind(cid)
                .fetch_optional(&rules.db)
                .await
                .map_err(internal)?;
            match c {
                Some((t, id)) => rules.view(u, &t, id).await,
                None => false,
            }
        }
    })
}

// ── GET /api/files?entity=&entity_id= ───────────────────────────────────────

async fn list(Extension(ctx): Svc, AuthUser(u): AuthUser, Query(q): Query<Vec<(String, String)>>) -> Out {
    let entity = param(&q, "entity");
    let id = to_int(&param(&q, "entity_id"));
    let rid = id.unwrap_or(0);
    if !ctx.rules.view(&u, &entity, rid).await || !ctx.rules.view_file(&u, &entity, rid).await {
        return Err(err(StatusCode::FORBIDDEN, "Không có quyền"));
    }
    type Row = (i64, String, Option<String>, i64, Option<String>, Option<i64>, Option<String>);
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name \
         FROM files f LEFT JOIN users u ON u.id = f.uploaded_by \
         WHERE f.entity = ? AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id",
    )
    .bind(&entity)
    .bind(id)
    .fetch_all(&ctx.rules.db)
    .await
    .map_err(internal)?;
    let mut out = Vec::with_capacity(rows.len());
    for (fid, name, mime, size, created_at, by, by_name) in rows {
        if !ctx.rules.column_allows(&u, &entity, rid, fid).await {
            continue;
        }
        let f = FileRef { id: fid, entity: Some(&entity), entity_id: id, uploaded_by: by };
        let decision = ctx.rules.delete(&u, &f).await;
        out.push(json!({
            "id": fid, "original_name": name, "mime": mime, "size": size, "created_at": created_at,
            "uploaded_by": by, "uploaded_by_name": by_name,
            "can_delete": matches!(decision, Delete::Allow),
            "locked_for_signing": matches!(decision, Delete::Locked),
        }));
    }
    Ok(Json(out).into_response())
}

// ── POST /api/files ─────────────────────────────────────────────────────────

/// Tệp đã ghi đĩa nhưng chưa vào CSDL: xóa khi yêu cầu hỏng giữa chừng (multer cũng gỡ như vậy).
#[derive(Default)]
struct Staged(Vec<StagedFile>);
struct StagedFile {
    path: PathBuf,
    rel: String,
    name: String,
    mime: String,
    size: u64,
    sha: String,
    kept: bool,
}
impl Drop for Staged {
    fn drop(&mut self) {
        for f in self.0.iter().filter(|f| !f.kept) {
            let _ = std::fs::remove_file(&f.path);
        }
    }
}

/// `path.extname` (không tính dấu chấm đầu tên), viết thường, không gồm dấu chấm.
fn ext_of(name: &str) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 && !name[..i].chars().all(|c| c == '.') => name[i + 1..].to_lowercase(),
        _ => String::new(),
    }
}

/// busboy: chỉ giữ `loại/kiểu` viết thường, bỏ tham số.
fn clean_mime(ct: Option<&str>) -> String {
    let m = ct.unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if m.split_once('/').is_some_and(|(a, b)| !a.is_empty() && !b.is_empty()) {
        m
    } else {
        "application/octet-stream".to_string()
    }
}

/// Cắt như `slice(0, 255)` của JS (đơn vị UTF-16), không cắt đôi ký tự.
fn cut_name(s: &str) -> String {
    let mut n = 0;
    s.chars().take_while(|c| {
        n += c.len_utf16();
        n <= 255
    })
    .collect()
}

fn text_value(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) if n.as_f64() != Some(0.0) => Some(n.to_string()),
        Value::Bool(true) => Some("true".into()),
        _ => None,
    }
}

async fn read_multipart(ctx: &Ctx, mp: &mut Multipart, staged: &mut Staged) -> Result<(Option<String>, Option<String>), Response> {
    let limit = ctx.max_mb * 1024 * 1024;
    let (mut entity, mut entity_id) = (None, None);
    while let Some(mut field) = mp.next_field().await.map_err(internal)? {
        let name = field.name().unwrap_or("").to_string();
        let Some(raw) = field.file_name().map(str::to_string) else {
            let mut buf = Vec::new();
            while let Some(c) = field.chunk().await.map_err(internal)? {
                if buf.len() + c.len() > MAX_FIELD {
                    return Err(internal("trường chữ quá dài"));
                }
                buf.extend_from_slice(&c);
            }
            let v = String::from_utf8_lossy(&buf).into_owned();
            match name.as_str() {
                "entity" => entity = Some(v).filter(|s| !s.is_empty()),
                "entity_id" => entity_id = Some(v).filter(|s| !s.is_empty()),
                _ => {}
            }
            continue;
        };
        let original = raw.rsplit(['/', '\\']).next().unwrap_or("").to_string();
        if original.is_empty() {
            continue; // ô chọn tệp bỏ trống
        }
        // Lỗi của người gửi ⇒ 400, cùng thông điệp với bộ xử lý lỗi của Node.
        if name != "files" || staged.0.len() >= MAX_FILES {
            return Err(err(StatusCode::BAD_REQUEST, "Tệp gửi lên sai tên trường hoặc quá số tệp cho phép"));
        }
        let ext = ext_of(&original);
        if BLOCKED_EXT.contains(&ext.as_str()) {
            return Err(err(StatusCode::BAD_REQUEST, &format!("Không cho phép tải lên tệp có đuôi .{ext}")));
        }
        let mime = clean_mime(field.content_type());
        let today = now();
        let dir_rel = format!("{}/{}", &today[0..4], &today[5..7]);
        let dir = ctx.upload_dir.join(&today[0..4]).join(&today[5..7]);
        tokio::fs::create_dir_all(&dir).await.map_err(internal)?;
        let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
        let mut rnd = [0u8; 8];
        getrandom::fill(&mut rnd).map_err(internal)?;
        let fname = format!("{ms}-{}", rnd.iter().map(|b| format!("{b:02x}")).collect::<String>());
        let path = dir.join(&fname);
        let mut out = tokio::fs::File::create(&path).await.map_err(internal)?;
        staged.0.push(StagedFile { path, rel: format!("{dir_rel}/{fname}"), name: original, mime, size: 0, sha: String::new(), kept: false });
        let (mut hasher, mut size) = (Sha256::new(), 0u64);
        while let Some(c) = field.chunk().await.map_err(internal)? {
            size += c.len() as u64;
            if size > limit {
                return Err(err(StatusCode::PAYLOAD_TOO_LARGE, &format!("Tệp vượt quá dung lượng cho phép ({} MB)", ctx.max_mb)));
            }
            hasher.update(&c);
            out.write_all(&c).await.map_err(internal)?;
        }
        out.flush().await.map_err(internal)?;
        if let Some(f) = staged.0.last_mut() {
            f.size = size;
            f.sha = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        }
    }
    Ok((entity, entity_id))
}

/// Đọc bỏ phần thân còn lại trước khi báo lỗi (như Node): đóng kết nối giữa chừng thì trình duyệt chỉ thấy
/// "lỗi mạng" thay vì thông điệp. Có trần để người chưa đăng nhập không bắt máy chủ đọc vô hạn.
async fn drain(body: Body) {
    let mut body = body.into_data_stream();
    let mut left = MAX_DRAIN;
    while let Some(Ok(chunk)) = std::future::poll_fn(|cx| Pin::new(&mut body).poll_next(cx)).await {
        match left.checked_sub(chunk.len()) {
            Some(n) => left = n,
            None => break,
        }
    }
}

async fn upload(Extension(ctx): Svc, user: Result<AuthUser, Response>, req: Request) -> Out {
    let headers = req.headers().clone();
    let user = match guard_write(&headers).and(user) {
        Ok(AuthUser(u)) => u,
        Err(e) => {
            drain(req.into_body()).await;
            return Err(e);
        }
    };
    let u = user;
    let ct = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
    let mut staged = Staged::default();
    let (entity, entity_id) = if ct.starts_with("multipart/") {
        let mut mp = Multipart::from_request(req, &()).await.map_err(internal)?;
        match read_multipart(&ctx, &mut mp, &mut staged).await {
            Ok(v) => v,
            Err(e) => {
                while let Ok(Some(mut f)) = mp.next_field().await {
                    while let Ok(Some(_)) = f.chunk().await {}
                }
                return Err(e);
            }
        }
    } else if ct.starts_with("application/json") {
        let body = to_bytes(req.into_body(), MAX_JSON).await.map_err(internal)?;
        let v: Value = if body.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&body).map_err(|_| err(StatusCode::BAD_REQUEST, "Dữ liệu gửi lên không đúng định dạng JSON"))?
        };
        (v.get("entity").and_then(text_value), v.get("entity_id").and_then(text_value))
    } else {
        (None, None)
    };

    let mut target: Option<(String, Option<i64>)> = None;
    if let (Some(e), Some(raw)) = (entity, entity_id) {
        let id = to_int(&raw);
        if !ctx.rules.attach(&u, &e, id.unwrap_or(0)).await {
            return Err(err(StatusCode::FORBIDDEN, "Bạn không có quyền đính kèm tệp vào mục này"));
        }
        target = Some((e, id));
    }
    let entity = target.as_ref().map(|t| t.0.as_str());
    let entity_id = target.as_ref().and_then(|t| t.1);
    let created = now();
    let mut out = Vec::with_capacity(staged.0.len());
    let mut ids = Vec::with_capacity(staged.0.len());
    for f in &mut staged.0 {
        let name = cut_name(&f.name);
        let id = sqlx::query(
            "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&name)
        .bind(&f.rel)
        .bind(&f.mime)
        .bind(f.size as i64)
        .bind(&f.sha)
        .bind(u.id)
        .bind(entity)
        .bind(entity_id)
        .bind(&created)
        .execute(&ctx.rules.db)
        .await
        .map_err(internal)?
        .last_insert_rowid();
        f.kept = true;
        ids.push(format!("#{id}"));
        out.push(json!({
            "id": id, "original_name": name, "mime": f.mime, "size": f.size, "created_at": created,
            "entity": entity, "entity_id": entity_id,
        }));
    }
    // Nhật ký KHÔNG ghi tên tệp (thường chứa họ tên, số CCCD) — chỉ ghi mã tệp.
    if entity.is_some() {
        let summary = format!("Tải lên {} tệp ({})", out.len(), ids.join(", "));
        audit(&ctx.rules.db, u.id, "file.upload", entity, entity_id, &summary, client_ip(&headers)).await;
    }
    Ok(Json(out).into_response())
}

// ── GET /api/files/{id} ─────────────────────────────────────────────────────

/// `encodeURIComponent` của JS.
fn encode_uri_component(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// Loại được mở ngay trong trình duyệt (`INLINE_MIME` của Node).
fn is_inline_mime(m: &str) -> bool {
    matches!(
        m,
        "image/png" | "image/jpg" | "image/jpeg" | "image/gif" | "image/webp" | "image/bmp" | "application/pdf" | "text/plain" | "video/mp4" | "audio/mpeg"
    )
}

/// Đường dẫn tệp trong kho; thoát ra ngoài kho ⇒ 400.
fn abs_path(root: &std::path::Path, rel: &str) -> Result<PathBuf, Response> {
    use std::path::Component;
    let p = std::path::Path::new(rel);
    if p.components().any(|c| !matches!(c, Component::Normal(_) | Component::CurDir)) {
        return Err(err(StatusCode::BAD_REQUEST, "Đường dẫn tệp không hợp lệ"));
    }
    Ok(root.join(p))
}

async fn download(Extension(ctx): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Query<Vec<(String, String)>>) -> Out {
    let f = load(&ctx.rules.db, to_int(&id)).await?;
    if !can_access(&ctx.rules, &u, &f).await? {
        return Err(err(StatusCode::FORBIDDEN, "Bạn không có quyền tải tệp này"));
    }
    let path = abs_path(&ctx.upload_dir, &f.stored_path)?;
    let file = tokio::fs::File::open(&path).await.map_err(|_| err(StatusCode::NOT_FOUND, "Tệp đã bị mất trên máy chủ"))?;
    let mime = f.mime.as_deref().filter(|m| !m.is_empty());
    let inline = param(&q, "inline") == "1" && mime.is_some_and(is_inline_mime);
    let size = f.size.max(0) as u64;
    let stream = tokio_util::io::ReaderStream::new(file.take(size));
    let mut res = Response::new(Body::from_stream(stream));
    let h = res.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_str(mime.unwrap_or("application/octet-stream")).map_err(internal)?);
    h.insert(header::CONTENT_LENGTH, HeaderValue::from(size));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    // PDF: trình xem của Chrome không chạy trong tài liệu bị sandbox → chỉ giới hạn nhúng khung.
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(if inline && mime == Some("application/pdf") {
            "frame-ancestors 'self'"
        } else {
            "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"
        }),
    );
    let disposition = format!("{}; filename*=UTF-8''{}", if inline { "inline" } else { "attachment" }, encode_uri_component(&f.original_name));
    h.insert(header::CONTENT_DISPOSITION, HeaderValue::from_str(&disposition).map_err(internal)?);
    Ok(res)
}

// ── DELETE /api/files/{id} ──────────────────────────────────────────────────

async fn remove(Extension(ctx): Svc, user: Result<AuthUser, Response>, Path(id): Path<String>, headers: HeaderMap) -> Out {
    guard_write(&headers)?;
    let AuthUser(u) = user?;
    let f = load(&ctx.rules.db, to_int(&id)).await?;
    match ctx.rules.delete(&u, &f.as_ref()).await {
        Delete::Locked => return Err(err(StatusCode::FORBIDDEN, "Tệp đã khóa để trình ký, không xóa được")),
        Delete::Deny => return Err(err(StatusCode::FORBIDDEN, "Bạn không có quyền xóa tệp này")),
        Delete::Allow => {}
    }
    // Xóa mềm; tệp trên đĩa giữ nguyên.
    sqlx::query("UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?")
        .bind(now())
        .bind(u.id)
        .bind(f.id)
        .execute(&ctx.rules.db)
        .await
        .map_err(internal)?;
    audit(&ctx.rules.db, u.id, "file.delete", f.entity.as_deref(), f.entity_id, &format!("Xóa tệp #{}", f.id), client_ip(&headers)).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

#[cfg(test)]
mod tests;
