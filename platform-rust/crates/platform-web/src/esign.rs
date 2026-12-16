//! esign — KÝ ĐIỆN TỬ NỘI BỘ `/api/esign/*`, khớp `server/modules/esign/` (index.js + service.js; pdf.js + sla.js CHƯA port).
//!
//! Chữ ký điện tử NỘI BỘ, xác thực lại bằng mật khẩu đăng nhập; KHÔNG thay thế chữ ký số CA (MISA eSign)
//! cho văn bản phát hành ra ngoài.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `esign.use` (mọi route), `esign.view_all` (xem toàn bộ hồ sơ),
//! `admin.settings.manage` (cấu hình); (2) per-object — [`EsignDocEntity`]/[`EsignSigEntity`] đăng ký vào
//! `EntityRegistry`: chỉ người trình ký, người ký/xác nhận có tên, người theo dõi hoặc người có `esign.view_all`
//! mới xem được một hồ sơ; ảnh chữ ký chỉ chủ sở hữu xem (KỂ CẢ ADMIN không xem qua API tệp). KHÓA XÓA: module
//! KHÔNG có route xóa hồ sơ/phiên bản (chỉ "thu hồi" đổi trạng thái `voided`, giữ nguyên lịch sử), và
//! `can_attach` của cả hai thực thể LUÔN false (tệp do hệ thống tạo khi ký, không ai — kể cả admin — đính/xóa
//! tay) — khớp `canAttach: () => false, canDeleteFile: () => false` của Node.
//!
//! NỢ KỸ THUẬT (ghi rõ, không giả lập): chưa có thư viện xử lý PDF/ảnh trong Rust (`pdf-lib`/`fontkit`/`qrcode`
//! bên Node). Phần "đóng dấu chữ ký + chữ + trang xác nhận cuối + mã QR" CHƯA port — `sign`/`approve`/`finalize`
//! vẫn chạy đúng máy trạng thái (lượt, lock, SLA bỏ qua) và tạo "phiên bản" mới nhưng COPY NGUYÊN byte tệp cũ,
//! không đóng dấu — response có `stamped: false` và lời cảnh báo. `inspect_pdf` chỉ kiểm `%PDF-`/mã hóa thô sơ,
//! không đếm trang chính xác (ước lượng bằng đếm `/Type /Page`). CHƯA port: ký hàng loạt, bước "Cấp số, ngày ban
//! hành" (cần module Văn bản), mẫu hiển thị chữ ký cá nhân, biên bản ký PDF, mã QR, nhà cung cấp CA,
//! SLA nhắc/quá hạn theo lịch (cần scheduler lane Nền), bàn giao người ký (`handover`), phát sự kiện đã có (`esign.completed/rejected/voided`).

use crate::auth::AuthUser;
use crate::events::Events;
use crate::goals::row_json;
use crate::meetings::{guard_csrf, now_str, today_str, Out};
use async_trait::async_trait;
use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, FromRequestParts, Path, Query};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use platform_core::entity::{EntityAccess, EntityRegistry};
use platform_core::User;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

#[cfg(test)]
mod tests;

pub const PERM_USE: &str = "esign.use";
pub const PERM_VIEW_ALL: &str = "esign.view_all";
const PERM_SETTINGS: &str = "admin.settings.manage";

#[derive(Clone)]
pub struct EsignService {
    db: SqlitePool,
    upload_dir: PathBuf,
    /// Tuần tự hóa mọi thao tác ghi (thay `withLock` của Node): chặn ký song song/bấm đúp tạo hai bản `final`,
    /// trùng số phiên bản, trùng mã hồ sơ. Một khóa chung là đủ ở quy mô cơ quan.
    write_lock: Arc<tokio::sync::Mutex<()>>,
}
impl EsignService {
    pub fn new(db: SqlitePool, upload_dir: PathBuf) -> Self {
        Self { db, upload_dir, write_lock: Default::default() }
    }
}
type Svc = Extension<EsignService>;

/// Phần lõi của AppState mà esign cần: sổ thực thể (kiểm quyền tệp nguồn) và cầu sự kiện A3.
pub struct Core {
    pub entities: Arc<EntityRegistry>,
    pub events: Option<Events>,
}
impl FromRequestParts<crate::AppState> for Core {
    type Rejection = std::convert::Infallible;
    async fn from_request_parts(_: &mut Parts, st: &crate::AppState) -> Result<Self, Self::Rejection> {
        Ok(Core { entities: st.entities.clone(), events: Some(st.events.clone()) })
    }
}
impl Core {
    /// Gọi SAU khi đã ghi CSDL; payload khớp `emit(...)` của Node.
    fn emit(&self, name: &str, d: &Value, actor: i64, extra: Value) {
        let Some(ev) = &self.events else { return };
        let mut p = json!({"id": i_of(d, "id"), "type": "esign_doc", "title": s_of(d, "title"), "actor_id": actor,
            "code": s_of(d, "code"), "source_type": d.get("source_type"), "source_id": d.get("source_id")});
        if let (Some(p), Some(x)) = (p.as_object_mut(), extra.as_object()) {
            p.extend(x.clone());
        }
        ev.emit(name, p);
    }
}
type Qs = Query<HashMap<String, String>>;

// ── Truy vấn động, dạng JSON (không macro biên dịch) ─────────────────────────────────────────
#[derive(Clone, Debug)]
enum P {
    I(i64),
    S(String),
}
fn bind_all<'q>(mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>, ps: &[P]) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::S(s) => q.bind(s.clone()),
        };
    }
    q
}
type DbR<T> = Result<T, sqlx::Error>;
async fn qa(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<Vec<Value>> {
    Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).fetch_all(db).await?.iter().map(row_json).collect())
}
async fn q1(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<Option<Value>> {
    Ok(qa(db, sql, ps).await?.into_iter().next())
}
async fn qn(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<i64> {
    Ok(q1(db, sql, ps).await?.and_then(|r| r.as_object().and_then(|o| o.values().next().and_then(|v| v.as_i64()))).unwrap_or(0))
}
async fn qx(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<u64> {
    Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(db).await?.rows_affected())
}
async fn qins(db: &SqlitePool, sql: &str, ps: &[P]) -> DbR<i64> {
    Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), ps).execute(db).await?.last_insert_rowid())
}
fn s_of(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}
fn i_of(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64().or_else(|| x.as_f64().map(|f| f as i64))).unwrap_or(0)
}
fn opt_s(v: &Value, k: &str) -> Option<String> {
    let s = s_of(v, k);
    if s.is_empty() { None } else { Some(s) }
}
fn trunc(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
fn sha256_hex(b: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(b);
    h.finalize().iter().map(|x| format!("{x:02x}")).collect()
}
fn rand_hex(n: usize) -> String {
    let mut b = vec![0u8; n];
    let _ = getrandom::fill(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

// ── Nhãn ──────────────────────────────────────────────────────────────────────────────────────
const STATUS: [(&str, &str); 4] = [("pending", "Chờ ký"), ("completed", "Hoàn thành"), ("rejected", "Đã từ chối"), ("voided", "Đã vô hiệu")];
const ROLE: [(&str, &str); 3] = [("sign", "Ký"), ("initial", "Ký nháy"), ("approve", "Xác nhận")];
const SIGNER_STATUS: [(&str, &str); 6] = [("waiting", "Chưa đến lượt"), ("pending", "Đến lượt"), ("signed", "Đã ký"), ("approved", "Đã xác nhận"), ("rejected", "Từ chối"), ("skipped", "Không thực hiện")];
const SOURCE_TYPES: [(&str, &str); 4] = [("request", "Đề xuất"), ("workflow_job", "Quy trình"), ("doc_outgoing", "Văn bản đi"), ("doc_incoming", "Văn bản đến")];
fn lbl(list: &[(&str, &str)], k: &str) -> String {
    list.iter().find(|(c, _)| *c == k).map_or(k.to_string(), |(_, v)| v.to_string())
}
fn kv(list: &[(&str, &str)]) -> Value {
    json!(list.iter().map(|(k, v)| (k.to_string(), json!(v))).collect::<serde_json::Map<_, _>>())
}

/// Loại nguồn được phép trình ký; `doc_outgoing_signed` là tệp đã ký của văn bản đi (quyền theo `doc_outgoing`).
const FILE_ENTITIES: [&str; 5] = ["request", "workflow_job", "doc_outgoing", "doc_incoming", "doc_outgoing_signed"];
fn source_of(entity: &str) -> &str {
    if entity == "doc_outgoing_signed" { "doc_outgoing" } else { entity }
}
async fn is_active_user(svc: &EsignService, id: i64) -> DbR<bool> {
    Ok(qn(&svc.db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(id)]).await? > 0)
}

// ── PDF (nợ kỹ thuật — xem doc comment đầu file) ─────────────────────────────────────────────
struct PdfInfo {
    page_count: i64,
}
fn inspect_pdf(bytes: &[u8]) -> Result<PdfInfo, &'static str> {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]);
    if !head.contains("%PDF-") {
        return Err("Tệp không phải định dạng PDF");
    }
    let text = String::from_utf8_lossy(bytes);
    if text.contains("/Encrypt") {
        return Err("Tệp PDF đã được mã hóa/đặt mật khẩu — không thể ký. Hãy gỡ mật khẩu rồi tải lại.");
    }
    let pages = text.matches("/Type/Page").count() + text.matches("/Type /Page").count();
    let pages = pages.max(text.matches("/Type/Page>>").count());
    let page_count = pages.max(1) as i64;
    Ok(PdfInfo { page_count })
}

// ── Đường dẫn tệp ─────────────────────────────────────────────────────────────────────────────
impl EsignService {
    fn abs_path(&self, stored_path: &str) -> PathBuf {
        self.upload_dir.join(stored_path)
    }
    async fn file_row(&self, id: i64) -> Result<Value, Response> {
        q1(&self.db, "SELECT * FROM files WHERE id = ?", &[P::I(id)]).await.map_err(server_err)?
            .filter(|f| opt_s(f, "deleted_at").is_none())
            .ok_or_else(|| fail(StatusCode::CONFLICT, "Tệp của hồ sơ ký không còn trên hệ thống"))
    }
    async fn read_bytes(&self, f: &Value) -> Result<Vec<u8>, Response> {
        std::fs::read(self.abs_path(&s_of(f, "stored_path"))).map_err(|_| fail(StatusCode::CONFLICT, "Tệp của hồ sơ ký đã bị mất trên máy chủ. Liên hệ quản trị hệ thống."))
    }
    /// Ghi bytes làm tệp mới (`uploads/YYYY/MM/<ms>-<hex>`) + đăng ký vào bảng `files`. Trả (id, sha256).
    async fn save_bytes(&self, uid: i64, bytes: &[u8], name: &str, mime: &str, entity: Option<&str>, entity_id: Option<i64>) -> Result<(i64, String), Response> {
        let t = now_str();
        let (y, m) = (t[..4].to_string(), t[5..7].to_string());
        let dir = self.upload_dir.join(&y).join(&m);
        std::fs::create_dir_all(&dir).map_err(|e| { tracing::error!("esign: tạo thư mục lưu: {e}"); server_err_io() })?;
        let rel = format!("{y}/{m}/{}-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0), rand_hex(8));
        std::fs::write(dir.join(rel.rsplit('/').next().unwrap()), bytes).map_err(|_| server_err_io())?;
        let sha = sha256_hex(bytes);
        let id = qins(&self.db, "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[P::S(trunc(name, 255)), P::S(rel), P::S(mime.into()), P::I(bytes.len() as i64), P::S(sha.clone()), P::I(uid), entity.map_or(P::S(String::new()), |e| P::S(e.into())), entity_id.map_or(P::I(0), P::I), P::S(t)])
            .await.map_err(server_err)?;
        if entity.is_none() {
            let _ = qx(&self.db, "UPDATE files SET entity = NULL, entity_id = NULL WHERE id = ?", &[P::I(id)]).await;
        }
        Ok((id, sha))
    }
    async fn doc(&self, id: i64) -> DbR<Option<Value>> {
        q1(&self.db, "SELECT * FROM esign_docs WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
    }
    async fn my_signer(&self, doc_id: i64, uid: i64) -> DbR<Option<Value>> {
        q1(&self.db, "SELECT * FROM esign_signers WHERE doc_id = ? AND user_id = ?", &[P::I(doc_id), P::I(uid)]).await
    }
    async fn signer_rows(&self, doc_id: i64) -> DbR<Vec<Value>> {
        qa(&self.db, "SELECT * FROM esign_signers WHERE doc_id = ? ORDER BY step, id", &[P::I(doc_id)]).await
    }
    async fn watcher_ids(&self, doc_id: i64) -> DbR<Vec<i64>> {
        Ok(qa(&self.db, "SELECT user_id FROM esign_watchers WHERE doc_id = ?", &[P::I(doc_id)]).await?.iter().map(|r| i_of(r, "user_id")).collect())
    }
    async fn involved(&self, doc_id: i64) -> DbR<Vec<i64>> {
        let d = self.doc(doc_id).await?;
        let mut v: Vec<i64> = d.map(|x| i_of(&x, "created_by")).into_iter().chain(self.signer_rows(doc_id).await?.iter().map(|s| i_of(s, "user_id"))).chain(self.watcher_ids(doc_id).await?).collect();
        v.sort_unstable();
        v.dedup();
        Ok(v.into_iter().filter(|x| *x > 0).collect())
    }
    /// Lớp 2 (per-object): xem toàn bộ, người trình ký, có tên trong danh sách ký, hoặc người theo dõi.
    pub async fn can_view(&self, u: &User, d: &Value) -> bool {
        if u.can(PERM_VIEW_ALL) {
            return true;
        }
        if i_of(d, "created_by") == u.id {
            return true;
        }
        self.my_signer(i_of(d, "id"), u.id).await.ok().flatten().is_some() || self.watcher_ids(i_of(d, "id")).await.unwrap_or_default().contains(&u.id)
    }
    fn visible_where(&self, u: &User, alias: &str) -> (String, Vec<P>) {
        if u.can(PERM_VIEW_ALL) {
            return ("1=1".into(), vec![]);
        }
        (format!("({alias}.created_by = ? OR EXISTS (SELECT 1 FROM esign_signers s0 WHERE s0.doc_id = {alias}.id AND s0.user_id = ?) OR EXISTS (SELECT 1 FROM esign_watchers w0 WHERE w0.doc_id = {alias}.id AND w0.user_id = ?))"),
         vec![P::I(u.id), P::I(u.id), P::I(u.id)])
    }
    async fn hist(&self, doc_id: i64, uid: Option<i64>, action: &str, text: &str, ip: Option<&str>) -> DbR<()> {
        qx(&self.db, "INSERT INTO esign_history (doc_id, user_id, action, text, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(doc_id), uid.map_or(P::I(0), P::I), P::S(action.into()), P::S(text.into()), ip.map_or(P::S(String::new()), |s| P::S(s.into())), P::S(now_str())]).await.map(|_| ())
    }
    async fn name_of(&self, uid: i64) -> String {
        if uid <= 0 {
            return String::new();
        }
        q1(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(uid)]).await.ok().flatten().map(|u| s_of(&u, "full_name")).unwrap_or_default()
    }
    async fn notify_doc(&self, d: &Value, user_ids: &[i64], kind: &str, title: &str, body: &str, actor: Option<i64>) {
        let link = format!("/esign/{}", i_of(d, "id"));
        let t = now_str();
        for uid in user_ids {
            if *uid <= 0 || Some(*uid) == actor {
                continue;
            }
            let full_title = trunc(&format!("{title}: {}", s_of(d, "title")), 300);
            let _ = qx(&self.db, "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, 'esign_doc', ?, ?, 0, ?)",
                &[P::I(*uid), P::S(kind.into()), P::S(full_title), P::S(body.into()), P::S(link.clone()), P::I(i_of(d, "id")), actor.map_or(P::I(0), P::I), P::S(t.clone())]).await;
        }
    }
    async fn audit(&self, uid: i64, action: &str, id: Option<i64>, summary: &str) {
        let _ = qx(&self.db, "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, 'esign_doc', ?, ?, ?)",
            &[P::I(uid), P::S(action.into()), id.map_or(P::I(0), P::I), P::S(trunc(summary, 500)), P::S(now_str())]).await;
    }
}

// ── Response helpers ──────────────────────────────────────────────────────────────────────────
fn fail(code: StatusCode, msg: &str) -> Response {
    (code, Json(json!({ "error": msg }))).into_response()
}
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn server_err(e: sqlx::Error) -> Response {
    tracing::error!("esign: lỗi CSDL: {e}");
    fail(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn server_err_io() -> Response {
    fail(StatusCode::INTERNAL_SERVER_ERROR, "không ghi được tệp")
}
fn need_use(u: &User) -> Result<(), Response> {
    if u.can(PERM_USE) { Ok(()) } else { Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền sử dụng chức năng Ký điện tử")) }
}
fn need_settings(u: &User) -> Result<(), Response> {
    if u.can(PERM_SETTINGS) { Ok(()) } else { Err(fail(StatusCode::FORBIDDEN, "Chỉ quản trị hệ thống được cấu hình")) }
}
async fn load_doc(svc: &EsignService, u: &User, id: i64) -> Result<Value, Response> {
    let d = svc.doc(id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::NOT_FOUND, "Không tìm thấy hồ sơ ký"))?;
    if !svc.can_view(u, &d).await {
        return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền xem hồ sơ ký này"));
    }
    Ok(d)
}
async fn check_password(svc: &EsignService, u: &User, password: Option<&str>) -> Result<(), Response> {
    let Some(pw) = password.filter(|p| !p.is_empty()) else { return Err(fail(StatusCode::BAD_REQUEST, "Vui lòng nhập mật khẩu đăng nhập để xác thực")) };
    let row = q1(&svc.db, "SELECT password_hash FROM users WHERE id = ?", &[P::I(u.id)]).await.map_err(server_err)?;
    let ok = row.and_then(|r| opt_s(&r, "password_hash")).map_or(false, |h| platform_core::auth::verify_password(pw, &h));
    // KHÔNG dùng 401 (giao diện sẽ hiểu là hết phiên đăng nhập) — khớp Node.
    if ok { Ok(()) } else { Err(fail(StatusCode::BAD_REQUEST, "Mật khẩu xác thực không đúng")) }
}

// ── Mã hồ sơ, chuyển lượt ─────────────────────────────────────────────────────────────────────
async fn next_code(svc: &EsignService) -> DbR<String> {
    let y = &now_str()[..4];
    let n = qn(&svc.db, "SELECT COUNT(*) FROM esign_docs WHERE substr(created_at, 1, 4) = ?", &[P::S(y.into())]).await? + 1;
    Ok(format!("KĐT-{y}-{n:04}"))
}
/// Kích hoạt nhóm người ký kế tiếp (bước nhỏ nhất còn chờ). Trả danh sách vừa kích hoạt.
async fn activate_next(svc: &EsignService, doc_id: i64) -> DbR<Vec<Value>> {
    let rows = svc.signer_rows(doc_id).await?;
    let remaining: Vec<&Value> = rows.iter().filter(|r| ["waiting", "pending"].contains(&s_of(r, "status").as_str())).collect();
    if remaining.is_empty() || remaining.iter().any(|r| s_of(r, "status") == "pending") {
        return Ok(vec![]);
    }
    let step = remaining.iter().map(|r| i_of(r, "step")).min().unwrap_or(1);
    let next: Vec<Value> = remaining.into_iter().filter(|r| i_of(r, "step") == step).cloned().collect();
    let t = now_str();
    for r in &next {
        qx(&svc.db, "UPDATE esign_signers SET status = 'pending', activated_at = ? WHERE id = ?", &[P::S(t.clone()), P::I(i_of(r, "id"))]).await?;
    }
    Ok(next)
}
async fn notify_turn(svc: &EsignService, d: &Value, rows: &[Value], actor: i64) {
    let sign: Vec<i64> = rows.iter().filter(|r| s_of(r, "role") != "approve").map(|r| i_of(r, "user_id")).collect();
    let appr: Vec<i64> = rows.iter().filter(|r| s_of(r, "role") == "approve").map(|r| i_of(r, "user_id")).collect();
    let code = s_of(d, "code");
    if !sign.is_empty() {
        svc.notify_doc(d, &sign, "esign.turn", "Đến lượt bạn ký điện tử", &format!("Mã hồ sơ {code}"), Some(actor)).await;
    }
    if !appr.is_empty() {
        svc.notify_doc(d, &appr, "esign.turn", "Đến lượt bạn xác nhận tài liệu", &format!("Mã hồ sơ {code}"), Some(actor)).await;
    }
}
/// Sau mỗi lượt: kích hoạt lượt kế tiếp hoặc hoàn thành (COPY nguyên bytes — xem nợ kỹ thuật đầu file).
async fn advance(svc: &EsignService, core: &Core, u: &User, doc_id: i64) -> Result<&'static str, Response> {
    let rows = svc.signer_rows(doc_id).await.map_err(server_err)?;
    if rows.iter().all(|r| ["signed", "approved"].contains(&s_of(r, "status").as_str())) {
        let d = svc.doc(doc_id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::NOT_FOUND, "Không tìm thấy hồ sơ ký"))?;
        let cur = svc.file_row(i_of(&d, "current_file_id")).await?;
        let bytes = svc.read_bytes(&cur).await?;
        let orig = svc.file_row(i_of(&d, "original_file_id")).await?;
        let base = s_of(&orig, "original_name").trim_end_matches(".pdf").trim_end_matches(".PDF").to_string();
        let (fid, sha) = svc.save_bytes(u.id, &bytes, &format!("{base} (đã ký).pdf"), "application/pdf", Some("esign_doc"), Some(doc_id)).await?;
        let t = now_str();
        let ver = qn(&svc.db, "SELECT COALESCE(MAX(version), 0) FROM esign_versions WHERE doc_id = ?", &[P::I(doc_id)]).await.map_err(server_err)? + 1;
        qx(&svc.db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, user_id, created_at) VALUES (?, ?, ?, ?, 'final', ?, ?)",
            &[P::I(doc_id), P::I(ver), P::I(fid), P::S(sha.clone()), P::I(u.id), P::S(t.clone())]).await.map_err(server_err)?;
        qx(&svc.db, "UPDATE esign_docs SET status = 'completed', current_file_id = ?, final_file_id = ?, final_sha256 = ?, completed_at = ?, updated_at = ? WHERE id = ?",
            &[P::I(fid), P::I(fid), P::S(sha.clone()), P::S(t.clone()), P::S(t.clone()), P::I(doc_id)]).await.map_err(server_err)?;
        svc.hist(doc_id, None, "complete", &format!("hoàn thành ký (phiên bản {ver} — CHƯA đóng dấu/trang xác nhận, nợ kỹ thuật)"), None).await.map_err(server_err)?;
        let involved = svc.involved(doc_id).await.map_err(server_err)?;
        svc.notify_doc(&d, &involved, "esign.completed", "Đã hoàn thành ký", &format!("Mã hồ sơ {}", s_of(&d, "code")), Some(u.id)).await;
        core.emit("esign.completed", &d, u.id, json!({"final_file_id": fid, "final_sha256": sha, "completed_at": t}));
        return Ok("completed");
    }
    let next = activate_next(svc, doc_id).await.map_err(server_err)?;
    if !next.is_empty() {
        if let Some(d) = svc.doc(doc_id).await.map_err(server_err)? {
            notify_turn(svc, &d, &next, u.id).await;
        }
    }
    Ok("pending")
}

// ── Handlers ──────────────────────────────────────────────────────────────────────────────────
async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    ok(json!({
        "statuses": kv(&STATUS), "roles": kv(&ROLE), "signerStatuses": kv(&SIGNER_STATUS), "sourceTypes": kv(&SOURCE_TYPES),
        "disclaimer": "Đây là chữ ký điện tử NỘI BỘ, được xác thực bằng mật khẩu đăng nhập hệ thống, dấu thời gian của máy chủ và mã băm SHA-256; \
            chỉ có giá trị ghi nhận ý kiến, phê duyệt trong nội bộ cơ quan. KHÔNG thay thế chữ ký số CA (như MISA eSign) đối với văn bản phát hành ra bên ngoài.",
        "perms": {"viewAll": u.can(PERM_VIEW_ALL), "settings": u.can(PERM_SETTINGS)},
        "providers": [{"code": "internal", "name": "Chữ ký điện tử nội bộ", "configured": true, "builtin": true}],
        "pdfWarning": "Đóng dấu chữ ký lên PDF chưa port sang Rust (cần thư viện PDF) — phiên bản chỉ ghi nhận, nội dung tệp giữ nguyên.",
    }))
}

// ── Chữ ký của tôi ───────────────────────────────────────────────────────────────────────────
async fn sig_list(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    ok(json!(qa(&svc.db, "SELECT id, kind, name, file_id, width, height, is_default, created_at FROM esign_signatures WHERE user_id = ? AND deleted_at IS NULL ORDER BY kind DESC, is_default DESC, id DESC", &[P::I(u.id)]).await.map_err(server_err)?))
}
async fn sig_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let kind = if s_of(&b, "kind") == "initial" { "initial" } else { "signature" };
    let data_url = s_of(&b, "data_url");
    let (mime_tag, b64) = data_url.split_once(";base64,").ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký không hợp lệ (cần ảnh PNG hoặc JPG)"))?;
    if !(mime_tag.starts_with("data:image/png") || mime_tag.starts_with("data:image/jpeg") || mime_tag.starts_with("data:image/jpg")) {
        return Err(fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký không hợp lệ (cần ảnh PNG hoặc JPG)"));
    }
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64.split_whitespace().collect::<String>()).map_err(|_| fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký không hợp lệ (cần ảnh PNG hoặc JPG)"))?;
    if bytes.len() > 1_500_000 {
        return Err(fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký tối đa 1,5 MB"));
    }
    let is_png = bytes.starts_with(b"\x89PNG");
    let is_jpg = bytes.starts_with(&[0xFF, 0xD8]);
    if !is_png && !is_jpg {
        return Err(fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký không hợp lệ (cần ảnh PNG hoặc JPG)"));
    }
    if qn(&svc.db, "SELECT COUNT(*) FROM esign_signatures WHERE user_id = ? AND deleted_at IS NULL", &[P::I(u.id)]).await.map_err(server_err)? >= 20 {
        return Err(fail(StatusCode::BAD_REQUEST, "Tối đa 20 mẫu chữ ký"));
    }
    let name = { let n = trunc(s_of(&b, "name").trim(), 100); if n.is_empty() { if kind == "initial" { "Ký nháy".into() } else { "Chữ ký".into() } } else { n } };
    let t = now_str();
    let has_default = qn(&svc.db, "SELECT COUNT(*) FROM esign_signatures WHERE user_id = ? AND kind = ? AND is_default = 1 AND deleted_at IS NULL", &[P::I(u.id), P::S(kind.into())]).await.map_err(server_err)?;
    let is_default = b.get("is_default").and_then(Value::as_bool).unwrap_or(false) || has_default == 0;
    let sid = qins(&svc.db, "INSERT INTO esign_signatures (user_id, kind, name, is_default, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)",
        &[P::I(u.id), P::S(kind.into()), P::S(name.clone()), P::S(t.clone()), P::S(t)]).await.map_err(server_err)?;
    let ext = if is_png { "png" } else { "jpg" };
    let (fid, sha) = match svc.save_bytes(u.id, &bytes, &format!("chu-ky-{sid}.{ext}"), if is_png { "image/png" } else { "image/jpeg" }, Some("esign_signature"), Some(sid)).await {
        Ok(x) => x,
        Err(e) => { let _ = qx(&svc.db, "DELETE FROM esign_signatures WHERE id = ?", &[P::I(sid)]).await; return Err(e); }
    };
    if is_default {
        qx(&svc.db, "UPDATE esign_signatures SET is_default = 0 WHERE user_id = ? AND kind = ?", &[P::I(u.id), P::S(kind.into())]).await.map_err(server_err)?;
    }
    qx(&svc.db, "UPDATE esign_signatures SET file_id = ?, is_default = ? WHERE id = ?", &[P::I(fid), P::I(is_default as i64), P::I(sid)]).await.map_err(server_err)?;
    svc.audit(u.id, "esign.signature.create", None, &format!("Thêm mẫu {}: {name} (sha256 {})", if kind == "initial" { "ký nháy" } else { "chữ ký" }, &sha[..16])).await;
    ok(json!({"id": sid, "file_id": fid}))
}
async fn load_sig(svc: &EsignService, u: &User, sid: i64) -> Result<Value, Response> {
    q1(&svc.db, "SELECT * FROM esign_signatures WHERE id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(sid), P::I(u.id)]).await.map_err(server_err)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "Không tìm thấy mẫu chữ ký"))
}
async fn sig_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let s = load_sig(&svc, &u, sid).await?;
    let t = now_str();
    if let Some(name) = b.get("name").and_then(Value::as_str).filter(|n| !n.trim().is_empty()) {
        qx(&svc.db, "UPDATE esign_signatures SET name = ?, updated_at = ? WHERE id = ?", &[P::S(trunc(name, 100)), P::S(t.clone()), P::I(sid)]).await.map_err(server_err)?;
    }
    if b.get("is_default").and_then(Value::as_bool).unwrap_or(false) {
        qx(&svc.db, "UPDATE esign_signatures SET is_default = 0 WHERE user_id = ? AND kind = ?", &[P::I(u.id), P::S(s_of(&s, "kind"))]).await.map_err(server_err)?;
        qx(&svc.db, "UPDATE esign_signatures SET is_default = 1, updated_at = ? WHERE id = ?", &[P::S(t), P::I(sid)]).await.map_err(server_err)?;
    }
    svc.audit(u.id, "esign.signature.update", None, &format!("Cập nhật mẫu chữ ký: {}", s_of(&s, "name"))).await;
    ok(json!({"ok": true}))
}
async fn sig_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(sid): Path<i64>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let s = load_sig(&svc, &u, sid).await?;
    let t = now_str();
    qx(&svc.db, "UPDATE esign_signatures SET deleted_at = ?, is_default = 0 WHERE id = ?", &[P::S(t), P::I(sid)]).await.map_err(server_err)?;
    if i_of(&s, "is_default") == 1 {
        if let Some(nx) = q1(&svc.db, "SELECT id FROM esign_signatures WHERE user_id = ? AND kind = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1", &[P::I(u.id), P::S(s_of(&s, "kind"))]).await.map_err(server_err)? {
            qx(&svc.db, "UPDATE esign_signatures SET is_default = 1 WHERE id = ?", &[P::I(i_of(&nx, "id"))]).await.map_err(server_err)?;
        }
    }
    svc.audit(u.id, "esign.signature.delete", None, &format!("Xóa mẫu chữ ký: {}", s_of(&s, "name"))).await;
    ok(json!({"ok": true}))
}

// ── Danh sách / chi tiết ─────────────────────────────────────────────────────────────────────
const BOXES: [&str; 8] = ["created", "my_turn", "my_confirm", "waiting", "signed", "rejected", "voided", "following"];
fn list_where(svc: &EsignService, u: &User, q: &HashMap<String, String>) -> (String, Vec<P>) {
    let mut wh = vec!["d.deleted_at IS NULL".to_string()];
    let (vw, mut ps) = svc.visible_where(u, "d");
    wh.push(vw);
    let mine = "EXISTS (SELECT 1 FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?";
    let box_ = q.get("box").map(String::as_str).filter(|b| BOXES.contains(b)).unwrap_or("all");
    match box_ {
        "created" => { wh.push("d.created_by = ?".into()); ps.push(P::I(u.id)); }
        "my_turn" => { wh.push(format!("d.status = 'pending' AND {mine} AND s.status = 'pending' AND s.role <> 'approve')")); ps.push(P::I(u.id)); }
        "my_confirm" => { wh.push(format!("d.status = 'pending' AND {mine} AND s.status = 'pending' AND s.role = 'approve')")); ps.push(P::I(u.id)); }
        "waiting" => { wh.push(format!("d.status = 'pending' AND {mine} AND s.status = 'waiting')")); ps.push(P::I(u.id)); }
        "signed" => { wh.push(format!("{mine} AND s.status IN ('signed','approved'))")); ps.push(P::I(u.id)); }
        "rejected" | "voided" => {
            let involved_sql = "(d.created_by = ? OR EXISTS (SELECT 1 FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?) OR EXISTS (SELECT 1 FROM esign_watchers w WHERE w.doc_id = d.id AND w.user_id = ?))";
            wh.push(format!("d.status = '{box_}' AND {involved_sql}"));
            ps.extend([P::I(u.id), P::I(u.id), P::I(u.id)]);
        }
        "following" => { wh.push("EXISTS (SELECT 1 FROM esign_watchers w WHERE w.doc_id = d.id AND w.user_id = ?)".into()); ps.push(P::I(u.id)); }
        _ => {}
    }
    if let Some(st) = q.get("status").filter(|s| STATUS.iter().any(|(c, _)| *c == s.as_str())) {
        wh.push("d.status = ?".into());
        ps.push(P::S(st.clone()));
    }
    if let (Some(st), Some(sid)) = (q.get("source_type"), q.get("source_id").and_then(|s| s.parse::<i64>().ok())) {
        wh.push("d.source_type = ? AND d.source_id = ?".into());
        ps.push(P::S(st.clone()));
        ps.push(P::I(sid));
    }
    if let Some(qq) = q.get("q").filter(|s| !s.is_empty()) {
        wh.push("(d.title LIKE ? OR d.code LIKE ?)".into());
        ps.push(P::S(format!("%{qq}%")));
        ps.push(P::S(format!("%{qq}%")));
    }
    (wh.join(" AND "), ps)
}
const LIST_SQL: &str = "SELECT d.id, d.code, d.title, d.status, d.sign_order, d.source_type, d.source_id, d.due_date, d.page_count, \
    d.created_by, d.created_at, d.updated_at, d.completed_at, d.final_file_id, d.current_file_id, u.full_name AS creator_name, \
    (SELECT COUNT(*) FROM esign_signers s WHERE s.doc_id = d.id) AS signer_count, \
    (SELECT COUNT(*) FROM esign_signers s WHERE s.doc_id = d.id AND s.status IN ('signed','approved')) AS done_count, \
    d.replaces_id, d.replaced_by_id, d.provider FROM esign_docs d LEFT JOIN users u ON u.id = d.created_by WHERE ";

async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need_use(&u)?;
    let (wh, ps) = list_where(&svc, &u, &q);
    let total = qn(&svc.db, &format!("SELECT COUNT(*) FROM esign_docs d WHERE {wh}"), &ps).await.map_err(server_err)?;
    let items = qa(&svc.db, &format!("{LIST_SQL}{wh} ORDER BY d.id DESC LIMIT 200"), &ps).await.map_err(server_err)?;
    ok(json!({"items": items, "total": total}))
}
async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    let mut out = serde_json::Map::new();
    for box_ in ["created", "my_turn", "my_confirm", "waiting", "signed", "rejected", "voided", "following"] {
        let mut q = HashMap::new();
        q.insert("box".to_string(), box_.to_string());
        let (wh, ps) = list_where(&svc, &u, &q);
        out.insert(box_.into(), json!(qn(&svc.db, &format!("SELECT COUNT(*) FROM esign_docs d WHERE {wh}"), &ps).await.map_err(server_err)?));
    }
    ok(Value::Object(out))
}

fn decorate(mut d: Value) -> Value {
    let overdue = s_of(&d, "status") == "pending" && opt_s(&d, "due_date").map_or(false, |dd| dd < now_str());
    if let Some(o) = d.as_object_mut() {
        o.insert("overdue".into(), json!(overdue));
    }
    d
}
async fn detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    let d = load_doc(&svc, &u, id).await?;
    let signers = qa(&svc.db, "SELECT s.*, us.full_name, us.title AS user_title FROM esign_signers s JOIN users us ON us.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &[P::I(id)]).await.map_err(server_err)?;
    let versions = qa(&svc.db, "SELECT v.id, v.version, v.file_id, v.sha256, v.kind, v.user_id, v.created_at, uv.full_name AS user_name FROM esign_versions v LEFT JOIN users uv ON uv.id = v.user_id WHERE v.doc_id = ? ORDER BY v.version", &[P::I(id)]).await.map_err(server_err)?;
    let history = qa(&svc.db, "SELECT h.*, uh.full_name AS user_name FROM esign_history h LEFT JOIN users uh ON uh.id = h.user_id WHERE h.doc_id = ? ORDER BY h.id DESC", &[P::I(id)]).await.map_err(server_err)?;
    let mine = signers.iter().find(|s| i_of(s, "user_id") == u.id).cloned();
    let owner = i_of(&d, "created_by") == u.id || u.is_admin;
    let all_done = !signers.is_empty() && signers.iter().all(|s| ["signed", "approved"].contains(&s_of(s, "status").as_str()));
    let status = s_of(&d, "status");
    ok(json!({
        "doc": decorate(d.clone()), "creator_name": svc.name_of(i_of(&d, "created_by")).await,
        "signers": signers, "versions": versions, "history": history,
        "watchers": svc.watcher_ids(id).await.map_err(server_err)?, "me": mine,
        "perm": {
            "sign": status == "pending" && mine.as_ref().map_or(false, |m| s_of(m, "status") == "pending" && s_of(m, "role") != "approve"),
            "approve": status == "pending" && mine.as_ref().map_or(false, |m| s_of(m, "status") == "pending" && s_of(m, "role") == "approve"),
            "reject": status == "pending" && mine.as_ref().map_or(false, |m| s_of(m, "status") == "pending"),
            "void": status == "pending" && owner, "remind": status == "pending" && owner,
            "watchers": owner && ["pending", "completed"].contains(&status.as_str()), "finalize": status == "pending" && owner && all_done,
        },
    }))
}

// ── Tệp PDF nguồn ở module khác / hồ sơ theo nguồn ──────────────────────────────────────────
async fn source_files(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, Query(q): Qs) -> Out {
    need_use(&u)?;
    const SEL: &str = "SELECT f.id, f.original_name, f.size, f.mime, f.created_at, f.entity, f.entity_id, us.full_name AS uploaded_by_name \
        FROM files f LEFT JOIN users us ON us.id = f.uploaded_by WHERE f.deleted_at IS NULL AND (f.mime = 'application/pdf' OR lower(f.original_name) LIKE '%.pdf')";
    let rows = if let Some(t) = q.get("source_type").filter(|t| !t.is_empty()) {
        if !SOURCE_TYPES.iter().any(|(c, _)| c == t) {
            return Err(fail(StatusCode::BAD_REQUEST, "Loại nguồn không hợp lệ"));
        }
        let id = q.get("source_id").and_then(|s| s.parse::<i64>().ok()).filter(|i| *i > 0).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Thiếu mã mục nguồn"))?;
        if !core.entities.can_view(&u, t, id).await {
            return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền xem mục này"));
        }
        let alt = if t == "doc_outgoing" { "doc_outgoing_signed" } else { t.as_str() };
        qa(&svc.db, &format!("{SEL} AND f.entity IN (?, ?) AND f.entity_id = ? ORDER BY f.id DESC"), &[P::S(t.clone()), P::S(alt.into()), P::I(id)]).await.map_err(server_err)?
    } else {
        let types: &[&str] = match q.get("group").map(String::as_str) {
            Some("request") => &["request"],
            Some("workflow") => &["workflow_job"],
            Some("docs") => &["doc_outgoing", "doc_incoming", "doc_outgoing_signed"],
            _ => &FILE_ENTITIES,
        };
        let marks = vec!["?"; types.len()].join(",");
        let ps: Vec<P> = types.iter().map(|t| P::S(t.to_string())).collect();
        qa(&svc.db, &format!("{SEL} AND f.entity IN ({marks}) ORDER BY f.id DESC LIMIT 400"), &ps).await.map_err(server_err)?
    };
    let mut out = vec![];
    for mut f in rows {
        let (kind, eid) = (source_of(&s_of(&f, "entity")).to_string(), i_of(&f, "entity_id"));
        if !core.entities.can_view(&u, &kind, eid).await {
            continue;
        }
        if let Some(o) = f.as_object_mut() {
            o.insert("source_label".into(), json!(lbl(&SOURCE_TYPES, &kind)));
            o.insert("source_type".into(), json!(kind));
            o.insert("source_id".into(), json!(eid));
        }
        out.push(f);
        if out.len() == 60 {
            break;
        }
    }
    ok(json!(out))
}
/// Chỉ trả hồ sơ người dùng được xem (lọc per-object trong `list_where`).
async fn by_source(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need_use(&u)?;
    let ok_type = q.get("source_type").is_some_and(|t| SOURCE_TYPES.iter().any(|(c, _)| c == t));
    if !ok_type || q.get("source_id").and_then(|s| s.parse::<i64>().ok()).is_none_or(|i| i <= 0) {
        return Err(fail(StatusCode::BAD_REQUEST, "Thiếu nguồn"));
    }
    let (wh, ps) = list_where(&svc, &u, &q);
    let rows = qa(&svc.db, &format!("{LIST_SQL}{wh} ORDER BY d.id DESC LIMIT 50"), &ps).await.map_err(server_err)?;
    ok(json!(rows.into_iter().map(decorate).collect::<Vec<_>>()))
}

// ── Xác minh ──────────────────────────────────────────────────────────────────────────────────
/// Tóm tắt cho màn xác minh. Chặt hơn Node: người không được xem hồ sơ KHÔNG nhận tiêu đề, người ký, id.
async fn doc_brief(svc: &EsignService, u: &User, d: &Value) -> DbR<Value> {
    let can = svc.can_view(u, d).await;
    let status = s_of(d, "status");
    let mut out = json!({"can_view": can, "code": s_of(d, "code"), "status": status, "status_label": lbl(&STATUS, &status),
        "title": "", "id": null, "signers": []});
    if can {
        let rows = qa(&svc.db, "SELECT s.role, s.status, s.acted_at, COALESCE(s.signer_name, us.full_name) AS name, us.title AS title \
            FROM esign_signers s JOIN users us ON us.id = s.user_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &[P::I(i_of(d, "id"))]).await?;
        let signers: Vec<Value> = rows.iter().map(|x| json!({"name": x["name"], "title": x["title"], "role": lbl(&ROLE, &s_of(x, "role")),
            "status": lbl(&SIGNER_STATUS, &s_of(x, "status")), "acted_at": x["acted_at"]})).collect();
        out["id"] = d["id"].clone();
        out["title"] = d["title"].clone();
        out["signers"] = json!(signers);
        out["created_at"] = d["created_at"].clone();
        out["completed_at"] = d["completed_at"].clone();
        out["page_count"] = d["page_count"].clone();
        out["final_sha256"] = d["final_sha256"].clone();
        out["creator_name"] = json!(svc.name_of(i_of(d, "created_by")).await);
    }
    Ok(out)
}
async fn doc_by_token(svc: &EsignService, token: &str) -> Result<Value, Response> {
    q1(&svc.db, "SELECT * FROM esign_docs WHERE verify_token = ? AND deleted_at IS NULL", &[P::S(token.into())]).await.map_err(server_err)?
        .ok_or_else(|| fail(StatusCode::NOT_FOUND, "Mã xác minh không tồn tại trong hệ thống"))
}
async fn verify_by_code(Extension(svc): Svc, AuthUser(u): AuthUser, Path(code): Path<String>) -> Out {
    need_use(&u)?;
    let d = doc_by_token(&svc, &code).await?;
    ok(doc_brief(&svc, &u, &d).await.map_err(server_err)?)
}
/// Đối chiếu mã băm tệp PDF tải lên với các phiên bản đã ghi nhận. Tệp không được lưu lại.
async fn verify_file(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Query(q): Qs, bytes: Bytes) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    if bytes.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Vui lòng chọn tệp PDF cần xác minh"));
    }
    if !String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).contains("%PDF-") {
        return Err(fail(StatusCode::BAD_REQUEST, "Tệp không phải định dạng PDF"));
    }
    let hash = sha256_hex(&bytes);
    let target = match q.get("code").filter(|c| !c.is_empty()) {
        Some(c) => Some(doc_by_token(&svc, c).await?),
        None => None,
    };
    let mut sql = "SELECT v.doc_id, v.version, v.kind FROM esign_versions v JOIN esign_docs d ON d.id = v.doc_id WHERE v.sha256 = ? AND d.deleted_at IS NULL".to_string();
    let mut ps = vec![P::S(hash.clone())];
    if let Some(t) = &target {
        sql.push_str(" AND v.doc_id = ?");
        ps.push(P::I(i_of(t, "id")));
    }
    // Cùng một nội dung có thể được trình nhiều lần: ưu tiên bản cuối còn hiệu lực.
    sql.push_str(" ORDER BY (v.kind = 'final' AND d.status = 'completed') DESC, (d.status <> 'voided') DESC, v.id DESC LIMIT 1");
    let found = q1(&svc.db, &sql, &ps).await.map_err(server_err)?;
    let res = match found {
        None => {
            let brief = match &target { Some(t) => doc_brief(&svc, &u, t).await.map_err(server_err)?, None => Value::Null };
            json!({"valid": false, "level": "error", "doc": brief,
                "message": "KHÔNG HỢP LỆ: tệp không trùng phiên bản nào đã ghi nhận — không phải bản ký của hệ thống hoặc đã bị chỉnh sửa."})
        }
        Some(v) => {
            let d = svc.doc(i_of(&v, "doc_id")).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::NOT_FOUND, "Không tìm thấy hồ sơ ký"))?;
            let (code, ver) = (s_of(&d, "code"), i_of(&v, "version"));
            let (valid, level, message) = if s_of(&d, "status") == "voided" {
                (false, "error", format!("KHÔNG CÒN GIÁ TRỊ: tệp trùng phiên bản {ver} của hồ sơ {code} nhưng hồ sơ đã bị vô hiệu."))
            } else if s_of(&v, "kind") == "final" {
                (true, "success", format!("HỢP LỆ: tệp trùng khớp bản cuối đã hoàn thành ký của hồ sơ {code}. Lưu ý: bản này chưa được đóng dấu chữ ký lên nội dung PDF."))
            } else {
                (false, "warning", format!("Tệp trùng phiên bản {ver} của hồ sơ {code} — CHƯA phải bản cuối đã hoàn thành ký."))
            };
            json!({"valid": valid, "level": level, "message": message, "version": ver, "doc": doc_brief(&svc, &u, &d).await.map_err(server_err)?})
        }
    };
    let mut res = res;
    res["sha256"] = json!(hash);
    let doc_id = res["doc"]["id"].as_i64();
    svc.audit(u.id, "esign.verify", doc_id, &format!("Xác minh tệp PDF: {}", if res["valid"] == json!(true) { "hợp lệ" } else { "không hợp lệ" })).await;
    ok(res)
}

// ── Tạo hồ sơ trình ký ───────────────────────────────────────────────────────────────────────
pub(crate) async fn create(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let _guard = svc.write_lock.clone().lock_owned().await;
    let title = s_of(&b, "title").trim().to_string();
    if title.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Vui lòng nhập tiêu đề tài liệu trình ký"));
    }
    if title.chars().count() > 300 {
        return Err(fail(StatusCode::BAD_REQUEST, "Tiêu đề tối đa 300 ký tự"));
    }
    let order = if s_of(&b, "sign_order") == "parallel" { "parallel" } else { "sequential" };
    let file_id = i_of(&b, "file_id");
    let f = svc.file_row(file_id).await.map_err(|_| fail(StatusCode::NOT_FOUND, "Không tìm thấy tệp PDF cần trình ký"))?;

    // Quyền với tệp & nguồn (module khác) — kiểm per-object qua sổ thực thể, KỂ CẢ admin.
    let mut src_type = opt_s(&b, "source_type");
    let mut src_id = src_type.as_ref().map(|_| i_of(&b, "source_id"));
    if src_type.as_deref().is_some_and(|t| !SOURCE_TYPES.iter().any(|(c, _)| *c == t)) {
        return Err(fail(StatusCode::BAD_REQUEST, "Nơi ký (nguồn) không hợp lệ"));
    }
    if src_id.is_some_and(|i| i <= 0) {
        return Err(fail(StatusCode::BAD_REQUEST, "Thiếu mã mục nguồn"));
    }
    let file_entity = opt_s(&f, "entity");
    if let Some(ent) = file_entity.as_deref() {
        if !FILE_ENTITIES.contains(&ent) {
            return Err(fail(StatusCode::BAD_REQUEST, "Chỉ trình ký tệp PDF tải lên mới hoặc tệp đính kèm của đề xuất, phiếu quy trình, văn bản"));
        }
        let (kind, eid) = (source_of(ent), i_of(&f, "entity_id"));
        if !core.entities.can_view(&u, kind, eid).await {
            return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền xem tệp này"));
        }
        if src_type.as_deref().is_some_and(|t| t != kind || src_id != Some(eid)) {
            return Err(fail(StatusCode::BAD_REQUEST, "Tệp không thuộc mục nguồn đã chọn"));
        }
        src_type = Some(kind.to_string());
        src_id = Some(eid);
    } else if i_of(&f, "uploaded_by") != u.id {
        return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền sử dụng tệp này"));
    }
    if let (Some(t), Some(i)) = (&src_type, src_id) {
        if !core.entities.can_view(&u, t, i).await {
            return Err(fail(StatusCode::FORBIDDEN, "Bạn không có quyền xem mục nguồn"));
        }
    }
    let mime = s_of(&f, "mime");
    if mime != "application/pdf" && !s_of(&f, "original_name").to_lowercase().ends_with(".pdf") {
        return Err(fail(StatusCode::BAD_REQUEST, "Chỉ hỗ trợ trình ký tệp PDF"));
    }
    let bytes = svc.read_bytes(&f).await?;
    let info = inspect_pdf(&bytes).map_err(|m| fail(StatusCode::BAD_REQUEST, m))?;

    let signers_in = b.get("signers").and_then(Value::as_array).cloned().unwrap_or_default();
    if signers_in.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Cần chọn ít nhất một người ký / xác nhận"));
    }
    if signers_in.len() > 30 {
        return Err(fail(StatusCode::BAD_REQUEST, "Tối đa 30 người ký trong một hồ sơ"));
    }
    let mut signers = vec![];
    let mut seen = std::collections::HashSet::new();
    for (i, s) in signers_in.iter().enumerate() {
        let uid = if s.is_i64() || s.is_u64() { s.as_i64().unwrap_or(0) } else { i_of(s, "user_id") };
        let ur = q1(&svc.db, "SELECT id, full_name, status FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(uid)]).await.map_err(server_err)?;
        let Some(ur) = ur.filter(|x| s_of(x, "status") == "active") else { return Err(fail(StatusCode::BAD_REQUEST, &format!("Người ký thứ {} không hợp lệ hoặc đã ngừng hoạt động", i + 1))) };
        if !seen.insert(uid) {
            return Err(fail(StatusCode::BAD_REQUEST, &format!("{} được chọn trùng trong danh sách người ký", s_of(&ur, "full_name"))));
        }
        let role = match s.get("role").and_then(Value::as_str) { Some("initial") => "initial", Some("approve") => "approve", _ => "sign" };
        signers.push((uid, role, if order == "parallel" { 1 } else { i as i64 + 1 }));
    }
    let watchers: Vec<i64> = b.get("watchers").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    let mut active_watchers = vec![];
    for w in watchers {
        if is_active_user(&svc, w).await.map_err(server_err)? {
            active_watchers.push(w);
        }
    }
    let watchers = active_watchers;
    let due = opt_s(&b, "due_date").map(|s| if s.len() == 10 { format!("{s} 17:00:00") } else { s });
    if let Some(d) = &due {
        if d.as_str() < now_str().as_str() {
            return Err(fail(StatusCode::BAD_REQUEST, "Hạn ký phải sau thời điểm hiện tại"));
        }
    }
    let old = match i_of(&b, "replaces_id") {
        0 => None,
        rid => {
            let old = load_doc(&svc, &u, rid).await?;
            if i_of(&old, "created_by") != u.id && !u.is_admin {
                return Err(fail(StatusCode::FORBIDDEN, "Chỉ người trình hồ sơ cũ được tạo hồ sơ thay thế"));
            }
            if i_of(&old, "replaced_by_id") > 0 {
                return Err(fail(StatusCode::BAD_REQUEST, "Hồ sơ cũ đã được thay thế bởi hồ sơ khác"));
            }
            Some(old)
        }
    };
    let sha = sha256_hex(&bytes);
    let t = now_str();
    let code = next_code(&svc).await.map_err(server_err)?;
    let token = rand_hex(16);
    let mut orig_id = file_id;
    if file_entity.is_some() {
        let (nid, _) = svc.save_bytes(u.id, &bytes, &s_of(&f, "original_name"), "application/pdf", None, None).await?;
        orig_id = nid;
    }
    let doc_id = qins(&svc.db, "INSERT INTO esign_docs (code, title, description, sign_order, status, original_file_id, current_file_id, original_sha256, page_count, source_type, source_id, source_file_id, due_date, verify_token, provider, created_by, created_at, updated_at) \
                                VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'internal', ?, ?, ?)",
        &[P::S(code.clone()), P::S(trunc(&title, 300)), opt_s(&b, "description").map_or(P::S(String::new()), |d| P::S(trunc(&d, 5000))), P::S(order.into()),
          P::I(orig_id), P::I(orig_id), P::S(sha.clone()), P::I(info.page_count), src_type.clone().map_or(P::S(String::new()), P::S), src_id.map_or(P::I(0), P::I), if file_entity.is_some() { P::I(file_id) } else { P::I(0) },
          due.clone().map_or(P::S(String::new()), P::S), P::S(token), P::I(u.id), P::S(t.clone()), P::S(t.clone())])
        .await.map_err(server_err)?;
    qx(&svc.db, "UPDATE files SET entity = 'esign_doc', entity_id = ? WHERE id = ?", &[P::I(doc_id), P::I(orig_id)]).await.map_err(server_err)?;
    qx(&svc.db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, user_id, created_at) VALUES (?, 1, ?, ?, 'original', ?, ?)",
        &[P::I(doc_id), P::I(orig_id), P::S(sha), P::I(u.id), P::S(t.clone())]).await.map_err(server_err)?;
    for (uid, role, step) in &signers {
        qx(&svc.db, "INSERT INTO esign_signers (doc_id, user_id, step, role, status, placements, auto_placed) VALUES (?, ?, ?, ?, 'waiting', '[]', 1)",
            &[P::I(doc_id), P::I(*uid), P::I(*step), P::S((*role).into())]).await.map_err(server_err)?;
    }
    for w in &watchers {
        let _ = qx(&svc.db, "INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)", &[P::I(doc_id), P::I(*w)]).await;
    }
    svc.hist(doc_id, Some(u.id), "create", &format!("trình ký {} người ({})", signers.len(), if order == "parallel" { "song song" } else { "tuần tự" }), None).await.map_err(server_err)?;
    if let Some(old) = &old {
        let oid = i_of(old, "id");
        qx(&svc.db, "UPDATE esign_docs SET replaces_id = ? WHERE id = ?", &[P::I(oid), P::I(doc_id)]).await.map_err(server_err)?;
        qx(&svc.db, "UPDATE esign_docs SET replaced_by_id = ?, updated_at = ? WHERE id = ?", &[P::I(doc_id), P::S(t.clone()), P::I(oid)]).await.map_err(server_err)?;
        if s_of(old, "status") != "voided" {
            qx(&svc.db, "UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')", &[P::I(oid)]).await.map_err(server_err)?;
            qx(&svc.db, "UPDATE esign_docs SET status = 'voided', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?",
                &[P::S(t.clone()), P::I(u.id), P::S(format!("Được thay thế bởi hồ sơ {code}")), P::I(oid)]).await.map_err(server_err)?;
        }
        svc.hist(oid, Some(u.id), "replaced", &format!("bị vô hiệu, thay thế bởi hồ sơ {code}"), None).await.map_err(server_err)?;
        let involved = svc.involved(oid).await.map_err(server_err)?;
        svc.notify_doc(old, &involved, "esign.voided", &format!("{} đã thay thế hồ sơ ký", svc.name_of(u.id).await), &format!("Hồ sơ mới: {code}"), Some(u.id)).await;
        core.emit("esign.voided", old, u.id, json!({"replaced_by_id": doc_id}));
    }
    let first = activate_next(&svc, doc_id).await.map_err(server_err)?;
    let d = svc.doc(doc_id).await.map_err(server_err)?.unwrap_or_default();
    notify_turn(&svc, &d, &first, u.id).await;
    svc.notify_doc(&d, &watchers, "esign.follow", "Bạn được thêm theo dõi trình ký", &format!("Mã hồ sơ {code}"), Some(u.id)).await;
    svc.audit(u.id, "esign.create", Some(doc_id), &format!("Trình ký điện tử {code}: {title}")).await;
    ok(json!({"id": doc_id, "code": code}))
}

// ── Thao tác ký ──────────────────────────────────────────────────────────────────────────────
async fn do_sign(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    ok(sign_doc(&svc, &core, &u, id, &b).await?)
}

/// WAVE 6: lõi thao tác ký — tách khỏi handler để `requests::sign-approve` gọi lại được
/// (xác thực mật khẩu qua `platform_core::auth::verify_password`, đọc cả scrypt cũ lẫn Argon2id).
/// Caller tự lo `need_use`/CSRF. Trả JSON kết quả, hoặc Response lỗi (để handler/caller `?`).
pub(crate) async fn sign_doc(svc: &EsignService, core: &Core, u: &User, id: i64, b: &Value) -> Result<Value, Response> {
    let _guard = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(svc, u, id).await?;
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Hồ sơ ký đang ở trạng thái “{}”, không thể ký", lbl(&STATUS, &s_of(&d, "status")))));
    }
    let s = svc.my_signer(id, u.id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::FORBIDDEN, "Bạn không có tên trong danh sách người ký của hồ sơ này"))?;
    if s_of(&s, "role") == "approve" {
        return Err(fail(StatusCode::BAD_REQUEST, "Bạn là người xác nhận — dùng chức năng “Xác nhận”"));
    }
    if s_of(&s, "status") == "waiting" {
        return Err(fail(StatusCode::FORBIDDEN, "Chưa đến lượt bạn ký (hồ sơ ký theo thứ tự)"));
    }
    if s_of(&s, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Bạn đã thực hiện ({})", lbl(&SIGNER_STATUS, &s_of(&s, "status")))));
    }
    check_password(svc, u, b.get("password").and_then(Value::as_str)).await?;
    let note = b.get("note").and_then(Value::as_str).map(|n| trunc(n.trim(), 1000));
    let cur = svc.file_row(i_of(&d, "current_file_id")).await?;
    let bytes = svc.read_bytes(&cur).await?;
    let orig = svc.file_row(i_of(&d, "original_file_id")).await?;
    let base = s_of(&orig, "original_name").trim_end_matches(".pdf").trim_end_matches(".PDF").to_string();
    let ver = qn(&svc.db, "SELECT COALESCE(MAX(version), 0) FROM esign_versions WHERE doc_id = ?", &[P::I(id)]).await.map_err(server_err)? + 1;
    let (fid, sha) = svc.save_bytes(u.id, &bytes, &format!("{base} (v{ver}).pdf"), "application/pdf", Some("esign_doc"), Some(id)).await?;
    let t = now_str();
    qx(&svc.db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, signer_id, user_id, created_at) VALUES (?, ?, ?, ?, 'signed', ?, ?, ?)",
        &[P::I(id), P::I(ver), P::I(fid), P::S(sha.clone()), P::I(i_of(&s, "id")), P::I(u.id), P::S(t.clone())]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_signers SET status = 'signed', acted_at = ?, signer_name = ?, note = ? WHERE id = ?",
        &[P::S(t.clone()), P::S(svc.name_of(u.id).await), note.clone().map_or(P::S(String::new()), P::S), P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET current_file_id = ?, updated_at = ? WHERE id = ?", &[P::I(fid), P::S(t), P::I(id)]).await.map_err(server_err)?;
    let role_label = if s_of(&s, "role") == "initial" { "ký nháy" } else { "ký" };
    svc.hist(id, Some(u.id), "sign", &format!("{role_label} (phiên bản {ver}, SHA-256 {}…)", &sha[..16]), None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.sign", Some(id), &format!("Ký điện tử {}: {}", s_of(&d, "code"), s_of(&d, "title"))).await;
    let status = advance(svc, core, u, id).await?;
    Ok(json!({"ok": true, "version": ver, "sha256": sha, "status": status, "stamped": false,
        "warning": "Đóng dấu chữ ký lên PDF chưa port sang Rust — phiên bản đã ghi nhận nhưng nội dung tệp giữ nguyên bản trước (nợ kỹ thuật)."}))
}
async fn do_approve(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let _guard = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(&svc, &u, id).await?;
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Hồ sơ ký đang ở trạng thái “{}”", lbl(&STATUS, &s_of(&d, "status")))));
    }
    let s = svc.my_signer(id, u.id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::FORBIDDEN, "Bạn không có tên trong danh sách xác nhận của hồ sơ này"))?;
    if s_of(&s, "role") != "approve" {
        return Err(fail(StatusCode::BAD_REQUEST, "Bạn là người ký — dùng chức năng “Ký”"));
    }
    if s_of(&s, "status") == "waiting" {
        return Err(fail(StatusCode::FORBIDDEN, "Chưa đến lượt bạn xác nhận (hồ sơ ký theo thứ tự)"));
    }
    if s_of(&s, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Bạn đã thực hiện ({})", lbl(&SIGNER_STATUS, &s_of(&s, "status")))));
    }
    check_password(&svc, &u, b.get("password").and_then(Value::as_str)).await?;
    let note = b.get("note").and_then(Value::as_str).map(|n| trunc(n.trim(), 1000));
    let t = now_str();
    qx(&svc.db, "UPDATE esign_signers SET status = 'approved', acted_at = ?, signer_name = ?, note = ? WHERE id = ?",
        &[P::S(t.clone()), P::S(svc.name_of(u.id).await), note.map_or(P::S(String::new()), P::S), P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET updated_at = ? WHERE id = ?", &[P::S(t), P::I(id)]).await.map_err(server_err)?;
    svc.hist(id, Some(u.id), "approve", "xác nhận đã đọc", None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.approve", Some(id), &format!("Xác nhận tài liệu {}: {}", s_of(&d, "code"), s_of(&d, "title"))).await;
    let status = advance(&svc, &core, &u, id).await?;
    ok(json!({"ok": true, "status": status}))
}
async fn do_reject(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let _guard = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(&svc, &u, id).await?;
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Hồ sơ ký đang ở trạng thái “{}”", lbl(&STATUS, &s_of(&d, "status")))));
    }
    let s = svc.my_signer(id, u.id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::FORBIDDEN, "Bạn không có tên trong danh sách người ký của hồ sơ này"))?;
    if s_of(&s, "status") != "pending" {
        return Err(fail(StatusCode::FORBIDDEN, if s_of(&s, "status") == "waiting" { "Chưa đến lượt bạn" } else { "Bạn đã thực hiện xong lượt của mình" }));
    }
    let reason = s_of(&b, "reason").trim().to_string();
    if reason.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Vui lòng nhập lý do từ chối"));
    }
    if reason.chars().count() > 2000 {
        return Err(fail(StatusCode::BAD_REQUEST, "Lý do tối đa 2000 ký tự"));
    }
    let t = now_str();
    qx(&svc.db, "UPDATE esign_signers SET status = 'rejected', acted_at = ?, note = ?, signer_name = ? WHERE id = ?", &[P::S(t.clone()), P::S(trunc(&reason, 2000)), P::S(svc.name_of(u.id).await), P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')", &[P::I(id)]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET status = 'rejected', rejected_at = ?, rejected_by = ?, reject_reason = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::I(u.id), P::S(trunc(&reason, 2000)), P::S(t), P::I(id)]).await.map_err(server_err)?;
    svc.hist(id, Some(u.id), "reject", &format!("từ chối: {reason}"), None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.reject", Some(id), &format!("Từ chối ký {}: {}", s_of(&d, "code"), s_of(&d, "title"))).await;
    let involved = svc.involved(id).await.map_err(server_err)?;
    svc.notify_doc(&d, &involved, "esign.rejected", &format!("{} đã từ chối ký", svc.name_of(u.id).await), &reason, Some(u.id)).await;
    core.emit("esign.rejected", &d, u.id, json!({}));
    ok(json!({"ok": true}))
}
async fn do_void(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let _guard = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(&svc, &u, id).await?;
    if i_of(&d, "created_by") != u.id && !u.is_admin {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ người trình ký được thu hồi hồ sơ"));
    }
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, "Chỉ thu hồi được hồ sơ đang chờ ký (chưa hoàn thành)"));
    }
    let reason = s_of(&b, "reason").trim().to_string();
    if reason.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Vui lòng nhập lý do thu hồi"));
    }
    let t = now_str();
    qx(&svc.db, "UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')", &[P::I(id)]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET status = 'voided', voided_at = ?, voided_by = ?, void_reason = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::I(u.id), P::S(trunc(&reason, 2000)), P::S(t), P::I(id)]).await.map_err(server_err)?;
    svc.hist(id, Some(u.id), "void", &format!("thu hồi, vô hiệu hồ sơ ký: {reason}"), None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.void", Some(id), &format!("Thu hồi/vô hiệu hồ sơ ký {}: {}", s_of(&d, "code"), s_of(&d, "title"))).await;
    let involved = svc.involved(id).await.map_err(server_err)?;
    svc.notify_doc(&d, &involved, "esign.voided", &format!("{} đã thu hồi hồ sơ ký", svc.name_of(u.id).await), &reason, Some(u.id)).await;
    core.emit("esign.voided", &d, u.id, json!({}));
    ok(json!({"ok": true}))
}
async fn remind(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let d = load_doc(&svc, &u, id).await?;
    if i_of(&d, "created_by") != u.id && !u.is_admin {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ người trình ký được nhắc ký"));
    }
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, "Hồ sơ không ở trạng thái chờ ký"));
    }
    let pending: Vec<i64> = qa(&svc.db, "SELECT user_id FROM esign_signers WHERE doc_id = ? AND status = 'pending'", &[P::I(id)]).await.map_err(server_err)?.iter().map(|r| i_of(r, "user_id")).collect();
    svc.notify_doc(&d, &pending, "esign.remind", &format!("{} nhắc bạn ký/xác nhận", svc.name_of(u.id).await), &format!("Mã hồ sơ {}", s_of(&d, "code")), Some(u.id)).await;
    svc.audit(u.id, "esign.remind", Some(id), &format!("Nhắc ký {}", s_of(&d, "code"))).await;
    ok(json!({"ok": true, "count": pending.len()}))
}
async fn watchers_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let d = load_doc(&svc, &u, id).await?;
    if i_of(&d, "created_by") != u.id && !u.is_admin {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ người trình ký được sửa người theo dõi"));
    }
    let mut list: Vec<i64> = b.get("watchers").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    list.sort_unstable();
    list.dedup();
    let mut active = vec![];
    for w in list {
        if is_active_user(&svc, w).await.map_err(server_err)? {
            active.push(w);
        }
    }
    let list = active;
    let before = svc.watcher_ids(id).await.map_err(server_err)?;
    qx(&svc.db, "DELETE FROM esign_watchers WHERE doc_id = ?", &[P::I(id)]).await.map_err(server_err)?;
    for w in &list {
        let _ = qx(&svc.db, "INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)", &[P::I(id), P::I(*w)]).await;
    }
    svc.hist(id, Some(u.id), "watchers", "cập nhật người theo dõi", None).await.map_err(server_err)?;
    let added: Vec<i64> = list.iter().filter(|x| !before.contains(x)).copied().collect();
    svc.notify_doc(&d, &added, "esign.follow", "Bạn được thêm theo dõi trình ký", &format!("Mã hồ sơ {}", s_of(&d, "code")), Some(u.id)).await;
    svc.audit(u.id, "esign.watchers", Some(id), &format!("Cập nhật người theo dõi hồ sơ ký {}", s_of(&d, "code"))).await;
    ok(json!({"ok": true}))
}
async fn finalize(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let _guard = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(&svc, &u, id).await?;
    if i_of(&d, "created_by") != u.id && !u.is_admin {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ người trình ký được thực hiện"));
    }
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, "Hồ sơ không ở trạng thái chờ ký"));
    }
    let rows = svc.signer_rows(id).await.map_err(server_err)?;
    if !rows.iter().all(|s| ["signed", "approved"].contains(&s_of(s, "status").as_str())) {
        return Err(fail(StatusCode::BAD_REQUEST, "Còn người chưa ký / xác nhận"));
    }
    let status = advance(&svc, &core, &u, id).await?;
    ok(json!({"ok": true, "status": status}))
}

// ── Cấu hình (admin.settings.manage) ────────────────────────────────────────────────────────
async fn settings_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    need_settings(&u)?;
    guard_csrf(&h)?;
    let t = now_str();
    for (key, col) in [("base_url", "esign.base_url"), ("place_name", "esign.place_name"), ("font_path", "esign.font_path")] {
        if let Some(v) = b.get(key).and_then(Value::as_str) {
            qx(&svc.db, "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
                &[P::S(col.into()), P::S(json!(v).to_string()), P::S(t.clone()), P::I(u.id)]).await.map_err(server_err)?;
        }
    }
    svc.audit(u.id, "esign.settings", None, "Cập nhật cấu hình Ký điện tử").await;
    ok(json!({"ok": true}))
}

// ── Báo cáo (rút gọn: tổng theo trạng thái) ─────────────────────────────────────────────────
async fn report(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need_use(&u)?;
    if !u.can(PERM_VIEW_ALL) && !u.can(PERM_SETTINGS) {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ lãnh đạo hoặc quản trị được xem báo cáo ký"));
    }
    let y = &today_str()[..4];
    let from = q.get("from").cloned().unwrap_or_else(|| format!("{y}-01-01"));
    let to = q.get("to").cloned().unwrap_or_else(today_str);
    if from > to {
        return Err(fail(StatusCode::BAD_REQUEST, "Khoảng thời gian không hợp lệ"));
    }
    let docs = qa(&svc.db, "SELECT status, COUNT(*) AS n FROM esign_docs WHERE deleted_at IS NULL AND created_at BETWEEN ? AND ? GROUP BY status", &[P::S(format!("{from} 00:00:00")), P::S(format!("{to} 23:59:59"))]).await.map_err(server_err)?;
    let by_status: serde_json::Map<String, Value> = STATUS.iter().map(|(k, _)| (k.to_string(), json!(docs.iter().find(|x| s_of(x, "status") == *k).map_or(0, |x| i_of(x, "n"))))).collect();
    ok(json!({"from": from, "to": to, "docs": by_status, "docs_total": docs.iter().map(|x| i_of(x, "n")).sum::<i64>()}))
}

/// Gieo quyền `esign.use`/`esign.view_all` + vai trò mặc định (khớp `roleDefaults` của Node).
pub async fn seed_perms(db: &SqlitePool) -> anyhow::Result<()> {
    for (code, name) in [(PERM_USE, "Sử dụng ký điện tử nội bộ (trình ký, ký, chữ ký của tôi)"), (PERM_VIEW_ALL, "Xem toàn bộ hồ sơ ký điện tử")] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'esign', ?)").bind(code).bind(name).execute(db).await?;
    }
    for (role, perms) in [("director", vec![PERM_USE, PERM_VIEW_ALL]), ("manager", vec![PERM_USE]), ("hr", vec![PERM_USE]), ("clerk", vec![PERM_USE]), ("staff", vec![PERM_USE])] {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

// ── Thực thể per-object ───────────────────────────────────────────────────────────────────────
pub struct EsignDocEntity(pub EsignService);
#[async_trait]
impl EntityAccess for EsignDocEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.0.doc(id).await {
            Ok(Some(d)) => self.0.can_view(user, &d).await,
            _ => false,
        }
    }
    /// Tệp của hồ sơ ký do hệ thống tạo khi ký — không ai đính kèm/xóa tay (khớp `canAttach/canDeleteFile: () => false`).
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}
/// Ảnh chữ ký: tệp riêng tư — chỉ chủ sở hữu xem được, KỂ CẢ ADMIN không xem qua API tệp.
pub struct EsignSigEntity(pub EsignService);
#[async_trait]
impl EntityAccess for EsignSigEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        qn(&self.0.db, "SELECT COUNT(*) FROM esign_signatures WHERE id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(id), P::I(user.id)]).await.unwrap_or(0) > 0
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}

pub fn routes_with(svc: EsignService) -> Router<crate::AppState> {
    Router::new()
        .route("/api/esign/meta", get(meta))
        .route("/api/esign/settings", axum::routing::put(settings_put))
        .route("/api/esign/report", get(report))
        .route("/api/esign/signatures", get(sig_list).post(sig_create))
        .route("/api/esign/signatures/{sid}", axum::routing::put(sig_update).delete(sig_delete))
        .route("/api/esign/verify", post(verify_file).layer(DefaultBodyLimit::max(30 * 1024 * 1024)))
        .route("/api/esign/verify/{code}", get(verify_by_code))
        .route("/api/esign/counts", get(counts))
        .route("/api/esign/source-files", get(source_files))
        .route("/api/esign/by-source", get(by_source))
        .route("/api/esign", get(list).post(create))
        .route("/api/esign/{id}", get(detail))
        .route("/api/esign/{id}/sign", post(do_sign))
        .route("/api/esign/{id}/approve", post(do_approve))
        .route("/api/esign/{id}/reject", post(do_reject))
        .route("/api/esign/{id}/void", post(do_void))
        .route("/api/esign/{id}/finalize", post(finalize))
        .route("/api/esign/{id}/remind", post(remind))
        .route("/api/esign/{id}/watchers", axum::routing::put(watchers_put))
        .layer(Extension(svc))
}
