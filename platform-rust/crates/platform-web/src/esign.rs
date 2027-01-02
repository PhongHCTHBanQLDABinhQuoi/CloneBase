//! esign — KÝ ĐIỆN TỬ NỘI BỘ `/api/esign/*`, khớp `server/modules/esign/` (index.js + service.js; pdf.js + sla.js CHƯA port).
//!
//! Chữ ký điện tử NỘI BỘ, xác thực lại bằng mật khẩu đăng nhập; KHÔNG thay thế chữ ký số CA (MISA eSign)
//! cho văn bản phát hành ra ngoài.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `esign.use` (mọi route), `esign.view_all` (xem toàn bộ hồ sơ),
//! `admin.settings.manage` (cấu hình); (2) per-object — [`EsignDocEntity`]/[`EsignSigEntity`] đăng ký vào
//! `EntityRegistry`: chỉ người trình ký, người ký/xác nhận có tên, người theo dõi hoặc người có `esign.view_all`
//! mới xem được một hồ sơ (hồ sơ có NGUỒN LÀ VĂN BẢN MẬT: `esign.view_all`/`*` không áp dụng — chỉ người liên quan;
//! quản trị không sửa người theo dõi/nhắc ký/thay thế hồ sơ của người khác, chỉ thu hồi được); ảnh chữ ký chỉ chủ sở hữu xem (KỂ CẢ ADMIN không xem qua API tệp). KHÓA XÓA: module
//! KHÔNG có route xóa hồ sơ/phiên bản (chỉ "thu hồi" đổi trạng thái `voided`, giữ nguyên lịch sử), và
//! `can_attach` của cả hai thực thể LUÔN false (tệp do hệ thống tạo khi ký, không ai — kể cả admin — đính/xóa
//! tay) — khớp `canAttach: () => false, canDeleteFile: () => false` của Node.
//!
//! NỢ KỸ THUẬT (ghi rõ, không giả lập): chưa có thư viện PDF trong Rust. Phần "đóng dấu chữ ký + chữ + trang
//! xác nhận cuối + mã QR", bước "Cấp số, ngày ban hành" (`/{id}/number`) và biên bản PDF (`record.pdf`) CHƯA port —
//! `sign`/`approve`/`finalize` chạy đúng máy trạng thái và tạo "phiên bản" mới nhưng COPY NGUYÊN byte tệp cũ
//! (`stamped: false` + cảnh báo). Bàn giao cả loạt khi nghỉ việc do module admin điều phối, chưa port (tự bàn giao từng lượt: `extra.rs`).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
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
use axum::routing::{any, get, post, put};
use axum::{Extension, Json, Router};
use platform_core::entity::{EntityAccess, EntityRegistry};
use platform_core::User;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

mod ext;
mod extra;
pub(crate) mod pdf; // WAVE 8.4C: engine PDF dùng chung (esign/docs/workflow) — lopdf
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
    /// Đếm lần sai mật khẩu xác thực (chống dò): user → thời điểm sai.
    fails: Arc<std::sync::Mutex<HashMap<i64, Vec<Instant>>>>,
    /// Lần nhắc ký gần nhất của mỗi hồ sơ.
    reminds: Arc<std::sync::Mutex<HashMap<i64, Instant>>>,
}
impl EsignService {
    pub fn new(db: SqlitePool, upload_dir: PathBuf) -> Self {
        Self { db, upload_dir, write_lock: Default::default(), fails: Default::default(), reminds: Default::default() }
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
    N,
}
fn opt_p(v: Option<String>) -> P {
    v.filter(|s| !s.is_empty()).map_or(P::N, P::S)
}
fn id_p(v: Option<i64>) -> P {
    v.filter(|i| *i > 0).map_or(P::N, P::I)
}
fn bind_all<'q>(mut q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>, ps: &[P]) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    for p in ps {
        q = match p {
            P::I(i) => q.bind(*i),
            P::S(s) => q.bind(s.clone()),
            P::N => q.bind(Option::<String>::None),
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
const ROLE: [(&str, &str); 4] = [("sign", "Ký"), ("initial", "Ký nháy"), ("approve", "Xác nhận"), ("number", "Cấp số, ngày ban hành")];
const SIGNER_STATUS: [(&str, &str); 6] = [("waiting", "Chưa đến lượt"), ("pending", "Đến lượt"), ("signed", "Đã ký"), ("approved", "Đã xác nhận"), ("rejected", "Từ chối"), ("skipped", "Không thực hiện")];
const SOURCE_TYPES: [(&str, &str); 6] = [("hrm_decision", "Quyết định nhân sự"), ("hrm_contract", "Hợp đồng lao động"), ("request", "Đề xuất"), ("workflow_job", "Quy trình"), ("doc_outgoing", "Văn bản đi"), ("doc_incoming", "Văn bản đến")];
const SOURCE_TYPES_ALL: [(&str, &str); 7] = [("hrm_decision", "Quyết định nhân sự"), ("hrm_contract", "Hợp đồng lao động"), ("request", "Đề xuất"), ("workflow_job", "Quy trình"), ("doc_outgoing", "Văn bản đi"), ("doc_incoming", "Văn bản đến"), ("doc_outgoing_signed", "Văn bản đi")];
fn lbl(list: &[(&str, &str)], k: &str) -> String {
    list.iter().find(|(c, _)| *c == k).map_or(k.to_string(), |(_, v)| v.to_string())
}
fn kv(list: &[(&str, &str)]) -> Value {
    json!(list.iter().map(|(k, v)| (k.to_string(), json!(v))).collect::<serde_json::Map<_, _>>())
}

/// Loại nguồn được phép trình ký; `doc_outgoing_signed` là tệp đã ký của văn bản đi (quyền theo `doc_outgoing`).
const FILE_ENTITIES: [&str; 7] = ["hrm_decision", "hrm_contract", "request", "workflow_job", "doc_outgoing", "doc_incoming", "doc_outgoing_signed"];
fn source_of(entity: &str) -> &str {
    if entity == "doc_outgoing_signed" { "doc_outgoing" } else { entity }
}

// ── Nguồn là văn bản MẬT ──────────────────────────────────────────────────────────────────────
// Hồ sơ ký lấy nguồn từ văn bản đến/đi có độ mật khác `normal`: quy tắc "văn bản mật" của văn thư phải giữ
// nguyên trên bản sao trình ký — `esign.view_all` (kể cả `*` của quản trị) KHÔNG áp dụng; chỉ người trình,
// người ký/xác nhận được giao và người theo dõi xem được hồ sơ cùng tệp của nó (khớp `SECRET_SRC` của Node).
/// Bảng văn bản nguồn có cột `secrecy` ứng với loại nguồn; loại nguồn khác (đề xuất, quy trình…) không có độ mật.
fn secret_src_table(source_type: &str) -> Option<&'static str> {
    match source_type {
        "doc_incoming" => Some("doc_incoming"),
        "doc_outgoing" | "doc_outgoing_signed" => Some("doc_outgoing"),
        _ => None,
    }
}
/// Giá trị cột `secrecy` có phải "mật" (khác rỗng và khác `normal`) — khớp `isSecret` của module Văn bản.
fn is_secrecy(v: &str) -> bool {
    !matches!(v, "" | "normal")
}
/// Điều kiện SQL "nguồn của hồ sơ ký `alias` là văn bản mật".
fn secret_src_sql(alias: &str) -> String {
    let one = |tbl: &str, types: &str, x: &str| format!("(COALESCE({alias}.source_type, '') IN ({types}) AND EXISTS (SELECT 1 FROM {tbl} {x} WHERE {x}.id = {alias}.source_id AND COALESCE({x}.secrecy, 'normal') NOT IN ('', 'normal')))");
    // Hợp đồng, quyết định nhân sự có thông tin lương: cũng kín như văn bản mật.
    format!("({} OR {} OR COALESCE({alias}.source_type, '') IN ('hrm_contract', 'hrm_decision'))", one("doc_incoming", "'doc_incoming'", "si0"), one("doc_outgoing", "'doc_outgoing', 'doc_outgoing_signed'", "so0"))
}
/// Điều kiện danh sách (lớp 2): người liên quan; người có `esign.view_all` xem thêm mọi hồ sơ KHÔNG có nguồn mật.
fn visible_sql(view_all: bool, uid: i64, alias: &str) -> (String, Vec<P>) {
    let mine = format!("({alias}.created_by = ? OR EXISTS (SELECT 1 FROM esign_signers s0 WHERE s0.doc_id = {alias}.id AND s0.user_id = ?) OR EXISTS (SELECT 1 FROM esign_watchers w0 WHERE w0.doc_id = {alias}.id AND w0.user_id = ?))");
    let ps = vec![P::I(uid), P::I(uid), P::I(uid)];
    if view_all {
        return (format!("(NOT {} OR {mine})", secret_src_sql(alias)), ps);
    }
    (mine, ps)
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
    // Đếm đối tượng /Page (không tính /Pages) và /Count của cây trang; PDF nén đối tượng (ObjStm) không đếm được.
    let mut objs = 0i64;
    for key in ["/Type/Page", "/Type /Page"] {
        objs += text.match_indices(key).filter(|(i, _)| !text[i + key.len()..].starts_with('s')).count() as i64;
    }
    let tree = text.match_indices("/Count ").filter_map(|(i, _)| text[i + 7..].split(|c: char| !c.is_ascii_digit()).next()?.parse::<i64>().ok()).max().unwrap_or(0);
    let pages = if text.contains("/Type/Pages") || text.contains("/Type /Pages") { objs.max(tree) } else { objs };
    let page_count = match pages {
        0 if text.contains("/ObjStm") => 0,
        n => n.clamp(1, 5000),
    };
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
    /// Nguồn của hồ sơ ký là văn bản đến/đi có độ mật khác `normal` (khớp `sourceSecret` của Node).
    /// Lỗi đọc CSDL → coi là mật (đóng lại, không mở ra).
    async fn source_secret(&self, d: &Value) -> bool {
        if ["hrm_contract", "hrm_decision"].contains(&s_of(d, "source_type").as_str()) {
            return true;
        }
        let (Some(tbl), sid) = (secret_src_table(&s_of(d, "source_type")), i_of(d, "source_id")) else { return false };
        if sid <= 0 {
            return false;
        }
        match q1(&self.db, &format!("SELECT secrecy FROM {tbl} WHERE id = ?"), &[P::I(sid)]).await {
            Ok(r) => r.is_some_and(|r| is_secrecy(&s_of(&r, "secrecy"))),
            Err(e) => {
                tracing::error!("esign: đọc độ mật văn bản nguồn: {e}");
                true
            }
        }
    }
    /// Lớp 2 (per-object): xem toàn bộ, người trình ký, có tên trong danh sách ký, hoặc người theo dõi.
    /// Hồ sơ có nguồn là văn bản MẬT: `esign.view_all` (kể cả `*` của quản trị) KHÔNG áp dụng — chỉ người liên quan.
    pub async fn can_view(&self, u: &User, d: &Value) -> bool {
        if u.can(PERM_VIEW_ALL) && !self.source_secret(d).await {
            return true;
        }
        if i_of(d, "created_by") == u.id {
            return true;
        }
        self.my_signer(i_of(d, "id"), u.id).await.ok().flatten().is_some() || self.watcher_ids(i_of(d, "id")).await.unwrap_or_default().contains(&u.id)
    }
    fn visible_where(&self, u: &User, alias: &str) -> (String, Vec<P>) {
        visible_sql(u.can(PERM_VIEW_ALL), u.id, alias)
    }
    async fn hist(&self, doc_id: i64, uid: Option<i64>, action: &str, text: &str, ip: Option<&str>) -> DbR<()> {
        qx(&self.db, "INSERT INTO esign_history (doc_id, user_id, action, text, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(doc_id), id_p(uid), P::S(action.into()), P::S(text.into()), opt_p(ip.map(str::to_string)), P::S(now_str())]).await.map(|_| ())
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
const MAX_FAILS: usize = 5;
const LOCK_MINUTES: u64 = 15;
async fn check_password(svc: &EsignService, u: &User, password: Option<&str>) -> Result<(), Response> {
    let window = Duration::from_secs(LOCK_MINUTES * 60);
    let count = {
        let mut f = svc.fails.lock().unwrap_or_else(|e| e.into_inner());
        let v = f.entry(u.id).or_default();
        v.retain(|t| t.elapsed() < window);
        v.len()
    };
    if count >= MAX_FAILS {
        return Err(fail(StatusCode::TOO_MANY_REQUESTS, &format!("Bạn đã nhập sai mật khẩu xác thực {MAX_FAILS} lần. Vui lòng thử lại sau {LOCK_MINUTES} phút.")));
    }
    let Some(pw) = password.filter(|p| !p.is_empty()) else { return Err(fail(StatusCode::BAD_REQUEST, "Vui lòng nhập mật khẩu đăng nhập để xác thực")) };
    let row = q1(&svc.db, "SELECT password_hash FROM users WHERE id = ?", &[P::I(u.id)]).await.map_err(server_err)?;
    let ok = row.and_then(|r| opt_s(&r, "password_hash")).map_or(false, |h| platform_core::auth::verify_password(pw, &h));
    if ok {
        svc.fails.lock().unwrap_or_else(|e| e.into_inner()).remove(&u.id);
        return Ok(());
    }
    svc.fails.lock().unwrap_or_else(|e| e.into_inner()).entry(u.id).or_default().push(Instant::now());
    svc.audit(u.id, "esign.auth_failed", None, "Xác thực ký điện tử thất bại (sai mật khẩu)").await;
    let left = MAX_FAILS - count - 1;
    // KHÔNG dùng 401 (giao diện sẽ hiểu là hết phiên đăng nhập) — khớp Node.
    let msg = if left > 0 { format!("Mật khẩu xác thực không đúng (còn {left} lần thử)") } else { format!("Mật khẩu xác thực không đúng. Chức năng ký tạm khóa {LOCK_MINUTES} phút.") };
    Err((StatusCode::BAD_REQUEST, Json(json!({"error": msg, "code": "ESIGN_BAD_PASSWORD"}))).into_response())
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
    let d = svc.doc(doc_id).await?.unwrap_or_default();
    let due = ext::Sla::load(svc).await.add_minutes(&t, ext::sla_hours_of(svc, &d).await * 60.0);
    for r in &next {
        qx(&svc.db, "UPDATE esign_signers SET status = 'pending', activated_at = ?, sla_due_at = ?, sla_reminded_at = NULL, sla_overdue_at = NULL WHERE id = ?", &[P::S(t.clone()), opt_p(due.clone()), P::I(i_of(r, "id"))]).await?;
    }
    Ok(next)
}
async fn notify_turn(svc: &EsignService, d: &Value, rows: &[Value], actor: i64) {
    let sign: Vec<i64> = rows.iter().filter(|r| s_of(r, "role") != "approve").map(|r| i_of(r, "user_id")).collect();
    let appr: Vec<i64> = rows.iter().filter(|r| s_of(r, "role") == "approve").map(|r| i_of(r, "user_id")).collect();
    let body = match opt_s(d, "due_date") {
        Some(due) => format!("Hạn ký: {}", ext::fmt_stamp(&due)),
        None => format!("Mã hồ sơ {}", s_of(d, "code")),
    };
    if !sign.is_empty() {
        svc.notify_doc(d, &sign, "esign.turn", "Đến lượt bạn ký điện tử", &body, Some(actor)).await;
    }
    if !appr.is_empty() {
        svc.notify_doc(d, &appr, "esign.turn", "Đến lượt bạn xác nhận tài liệu", &body, Some(actor)).await;
    }
}
/// Hoàn tất hồ sơ: thêm TRANG XÁC NHẬN + QR vào bản đã ký, lưu bản `(đã ký).pdf` cuối + mã băm
/// (port `service.js complete` + `pdf.js appendCertificate`). Gọi bên trong khóa ghi.
async fn complete(svc: &EsignService, core: &Core, u: &User, c: &Client, doc_id: i64) -> Result<(), Response> {
    let d = svc.doc(doc_id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::NOT_FOUND, "Không tìm thấy hồ sơ ký"))?;
    let cur = svc.file_row(i_of(&d, "current_file_id")).await?;
    let bytes = svc.read_bytes(&cur).await?;
    let t = now_str();
    let bytes = extra::apply_marks(svc, c.host.as_deref(), c.proto.as_deref(), &d, bytes, &t).await?;
    let out = ext::build_certificate(svc, c.host.as_deref(), c.proto.as_deref(), &d, &bytes, &t).await?;
    let orig = svc.file_row(i_of(&d, "original_file_id")).await?;
    let base = s_of(&orig, "original_name").trim_end_matches(".pdf").trim_end_matches(".PDF").to_string();
    let ver = qn(&svc.db, "SELECT COALESCE(MAX(version), 0) FROM esign_versions WHERE doc_id = ?", &[P::I(doc_id)]).await.map_err(server_err)? + 1;
    let (fid, sha) = svc.save_bytes(u.id, &out, &format!("{base} (đã ký).pdf"), "application/pdf", Some("esign_doc"), Some(doc_id)).await?;
    qx(&svc.db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, user_id, created_at) VALUES (?, ?, ?, ?, 'final', ?, ?)",
        &[P::I(doc_id), P::I(ver), P::I(fid), P::S(sha.clone()), P::I(u.id), P::S(t.clone())]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET status = 'completed', current_file_id = ?, final_file_id = ?, final_sha256 = ?, completed_at = ?, updated_at = ? WHERE id = ?",
        &[P::I(fid), P::I(fid), P::S(sha.clone()), P::S(t.clone()), P::S(t.clone()), P::I(doc_id)]).await.map_err(server_err)?;
    svc.hist(doc_id, None, "complete", &format!("hoàn thành ký — tạo bản cuối kèm trang xác nhận (phiên bản {ver}, SHA-256 {sha})"), None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.complete", Some(doc_id), &format!("Hoàn thành ký điện tử {}", s_of(&d, "code"))).await;
    let involved = svc.involved(doc_id).await.map_err(server_err)?;
    svc.notify_doc(&d, &involved, "esign.completed", "Đã hoàn thành ký", &format!("Mã hồ sơ {}. Bản cuối có trang xác nhận và mã QR xác minh.", s_of(&d, "code")), Some(u.id)).await;
    core.emit("esign.completed", &d, u.id, json!({"final_file_id": fid, "final_sha256": sha, "completed_at": t}));
    Ok(())
}

/// Sau mỗi lượt: kích hoạt lượt kế tiếp hoặc hoàn thành.
async fn advance(svc: &EsignService, core: &Core, u: &User, c: &Client, doc_id: i64) -> Result<&'static str, Response> {
    let rows = svc.signer_rows(doc_id).await.map_err(server_err)?;
    if rows.iter().all(|r| ["signed", "approved"].contains(&s_of(r, "status").as_str())) {
        // Mọi người đã ký/xác nhận → tạo bản cuối kèm trang xác nhận. Nếu lỗi: lượt ký VẪN được ghi nhận,
        // hồ sơ giữ "pending" để người trình ký bấm "Hoàn tất lại" (khớp xử lý nuốt lỗi của Node `advance`).
        match complete(svc, core, u, c, doc_id).await {
            Ok(()) => return Ok("completed"),
            Err(_) => {
                svc.audit(u.id, "esign.complete_failed", Some(doc_id), "Lỗi tạo bản cuối hồ sơ ký — đã ghi nhận lượt ký, dùng “Hoàn tất lại”").await;
                return Ok("pending");
            }
        }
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
// ── Chữ ký của tôi ───────────────────────────────────────────────────────────────────────────
async fn sig_list(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    ok(json!(qa(&svc.db, "SELECT id, kind, name, file_id, width, height, is_default, created_at FROM esign_signatures WHERE user_id = ? AND deleted_at IS NULL ORDER BY kind DESC, is_default DESC, id DESC", &[P::I(u.id)]).await.map_err(server_err)?))
}
/// Kích thước ảnh PNG (IHDR) hoặc JPEG (khung SOF).
fn image_size(b: &[u8]) -> Option<(i64, i64)> {
    let be = |i: usize, n: usize| b.get(i..i + n).map(|x| x.iter().fold(0i64, |a, c| a * 256 + *c as i64));
    if b.starts_with(b"\x89PNG") {
        return Some((be(16, 4)?, be(20, 4)?));
    }
    let mut i = 2;
    while b.get(i) == Some(&0xFF) {
        let m = *b.get(i + 1)?;
        if (0xC0..=0xCF).contains(&m) && ![0xC4, 0xC8, 0xCC].contains(&m) {
            return Some((be(i + 7, 2)?, be(i + 5, 2)?));
        }
        i += 2 + be(i + 2, 2)? as usize;
    }
    None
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
    let (width, height) = image_size(&bytes).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Không đọc được ảnh chữ ký"))?;
    if width < 10 || height < 5 {
        return Err(fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký quá nhỏ"));
    }
    if width > 5000 || height > 5000 {
        return Err(fail(StatusCode::BAD_REQUEST, "Ảnh chữ ký quá lớn (tối đa 5000 px mỗi chiều)"));
    }
    let name = { let n = trunc(s_of(&b, "name").trim(), 100); if n.is_empty() { if kind == "initial" { "Ký nháy".into() } else { "Chữ ký".into() } } else { n } };
    let t = now_str();
    let has_default = qn(&svc.db, "SELECT COUNT(*) FROM esign_signatures WHERE user_id = ? AND kind = ? AND is_default = 1 AND deleted_at IS NULL", &[P::I(u.id), P::S(kind.into())]).await.map_err(server_err)?;
    let is_default = b.get("is_default").and_then(Value::as_bool).unwrap_or(false) || has_default == 0;
    let sid = qins(&svc.db, "INSERT INTO esign_signatures (user_id, kind, name, width, height, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
        &[P::I(u.id), P::S(kind.into()), P::S(name.clone()), P::I(width), P::I(height), P::S(t.clone()), P::S(t)]).await.map_err(server_err)?;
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
    if let Some(r) = q.get("role").filter(|r| ROLE.iter().any(|(c, _)| *c == r.as_str())) {
        wh.push(format!("{mine} AND s.role = ?)"));
        ps.extend([P::I(u.id), P::S(r.clone())]);
    }
    if let Some(st) = q.get("status").filter(|s| STATUS.iter().any(|(c, _)| *c == s.as_str())) {
        wh.push("d.status = ?".into());
        ps.push(P::S(st.clone()));
    }
    match q.get("source").map(String::as_str) {
        Some("esign") => wh.push("(d.source_type IS NULL OR d.source_type = '')".into()),
        Some(g) => {
            if let Some(ts) = ext::group_types(g) {
                wh.push(format!("d.source_type IN ({})", vec!["?"; ts.len()].join(",")));
                ps.extend(ts.iter().map(|t| P::S(t.to_string())));
            }
        }
        None => {}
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
    (SELECT group_concat(s.user_id) FROM (SELECT user_id FROM esign_signers WHERE doc_id = d.id ORDER BY step, id) s) AS signer_ids, \
    (SELECT group_concat(s.user_id) FROM esign_signers s WHERE s.doc_id = d.id AND s.status = 'pending') AS pending_ids, \
    (SELECT s.status FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?) AS my_status, \
    (SELECT s.role FROM esign_signers s WHERE s.doc_id = d.id AND s.user_id = ?) AS my_role, \
    (SELECT MIN(s.sla_due_at) FROM esign_signers s WHERE s.doc_id = d.id AND s.status = 'pending') AS sla_due_at, \
    d.replaces_id, d.replaced_by_id, d.provider FROM esign_docs d LEFT JOIN users u ON u.id = d.created_by WHERE ";

async fn list_rows(svc: &EsignService, u: &User, wh: &str, ps: Vec<P>, limit: i64, offset: i64) -> DbR<Vec<Value>> {
    let mut all = vec![P::I(u.id), P::I(u.id)];
    all.extend(ps);
    all.extend([P::I(limit), P::I(offset)]);
    Ok(qa(&svc.db, &format!("{LIST_SQL}{wh} ORDER BY d.id DESC LIMIT ? OFFSET ?"), &all).await?.into_iter().map(decorate).collect())
}
async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need_use(&u)?;
    let (wh, ps) = list_where(&svc, &u, &q);
    let int = |k: &str| q.get(k).and_then(|s| s.parse::<i64>().ok()).filter(|n| *n != 0);
    let page = int("page").unwrap_or(1).max(1);
    let size = int("size").unwrap_or(30).clamp(1, 200);
    let total = qn(&svc.db, &format!("SELECT COUNT(*) FROM esign_docs d WHERE {wh}"), &ps).await.map_err(server_err)?;
    let items = list_rows(&svc, &u, &wh, ps, size, (page - 1).saturating_mul(size)).await.map_err(server_err)?;
    ok(json!({"items": items, "total": total, "page": page, "size": size}))
}
async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_use(&u)?;
    let mut out = serde_json::Map::new();
    for box_ in ["created", "my_turn", "my_confirm", "waiting", "signed", "rejected", "voided", "following"] {
        let mut q = HashMap::new();
        q.insert("box".to_string(), box_.to_string());
        if box_ == "created" || box_ == "following" {
            q.insert("status".to_string(), "pending".to_string());
        }
        let (wh, ps) = list_where(&svc, &u, &q);
        out.insert(box_.into(), json!(qn(&svc.db, &format!("SELECT COUNT(*) FROM esign_docs d WHERE {wh}"), &ps).await.map_err(server_err)?));
    }
    ok(Value::Object(out))
}

fn decorate(mut d: Value) -> Value {
    let n = now_str();
    let pending = s_of(&d, "status") == "pending";
    let late = |k: &str| pending && opt_s(&d, k).is_some_and(|x| x < n);
    let (overdue, sla_overdue) = (late("due_date"), late("sla_due_at"));
    let ids = |k: &str| s_of(&d, k).split(',').filter_map(|x| x.parse::<i64>().ok()).collect::<Vec<_>>();
    let (signer_ids, pending_ids) = (ids("signer_ids"), ids("pending_ids"));
    let group = ext::group_of(&s_of(&d, "source_type"));
    if let Some(o) = d.as_object_mut() {
        o.insert("signer_ids".into(), json!(signer_ids));
        o.insert("pending_ids".into(), json!(pending_ids));
        o.insert("source_group".into(), json!(group));
        o.insert("overdue".into(), json!(overdue));
        o.insert("sla_overdue".into(), json!(sla_overdue));
    }
    d
}
async fn detail(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    let mut d = load_doc(&svc, &u, id).await?;
    // `marks` lưu dạng chuỗi JSON trong bảng; trả ra phải là ĐỐI TƯỢNG như `placements`, nếu không màn
    // hình phải tự tháo chuỗi — mỗi nơi tháo một kiểu là mỗi nơi vẽ khung một chỗ.
    if let Some(m) = opt_s(&d, "marks").and_then(|m| serde_json::from_str::<Value>(&m).ok()) {
        if let Some(o) = d.as_object_mut() {
            o.insert("marks".into(), m);
        }
    }
    let d = d;
    let p = [P::I(id)];
    let mut signers = qa(&svc.db, "SELECT s.*, us.full_name, us.title AS user_title, us.avatar_color, po.name AS position_name FROM esign_signers s JOIN users us ON us.id = s.user_id LEFT JOIN positions po ON po.id = us.position_id WHERE s.doc_id = ? ORDER BY s.step, s.id", &p).await.map_err(server_err)?;
    for s in &mut signers {
        let pl = serde_json::from_str::<Value>(&s_of(s, "placements")).unwrap_or_else(|_| json!([]));
        if let Some(o) = s.as_object_mut() {
            o.remove("user_agent");
            o.insert("placements".into(), pl);
        }
    }
    let versions = qa(&svc.db, "SELECT v.id, v.version, v.file_id, v.sha256, v.kind, v.user_id, v.created_at, uv.full_name AS user_name, f.original_name, f.size, s.role FROM esign_versions v LEFT JOIN users uv ON uv.id = v.user_id LEFT JOIN files f ON f.id = v.file_id LEFT JOIN esign_signers s ON s.id = v.signer_id WHERE v.doc_id = ? ORDER BY v.version", &p).await.map_err(server_err)?;
    let history = qa(&svc.db, "SELECT h.*, uh.full_name AS user_name FROM esign_history h LEFT JOIN users uh ON uh.id = h.user_id WHERE h.doc_id = ? ORDER BY h.id DESC", &p).await.map_err(server_err)?;
    let src_type = opt_s(&d, "source_type");
    let source = match &src_type {
        Some(t) => {
            let sid = i_of(&d, "source_id");
            let can = core.entities.can_view(&u, t, sid).await;
            let title = if can { ext::source_title(&svc, t, sid).await } else { None };
            json!({"type": t, "id": sid, "label": lbl(&SOURCE_TYPES_ALL, t), "group": ext::group_of(t), "can_view": can, "title": title, "link": if can { source_link(t, sid) } else { None }})
        }
        None => Value::Null,
    };
    let mine = signers.iter().find(|s| i_of(s, "user_id") == u.id).cloned();
    // Người trình ký tự quản hồ sơ (người theo dõi, nhắc ký, thay thế). Quản trị chỉ còn lối thoát: thu hồi, hoàn tất lại.
    let creator = i_of(&d, "created_by") == u.id;
    let owner = creator || u.is_admin;
    let all_done = !signers.is_empty() && signers.iter().all(|s| ["signed", "approved"].contains(&s_of(s, "status").as_str()));
    let status = s_of(&d, "status");
    let pending = status == "pending";
    let my_turn = pending && mine.as_ref().is_some_and(|m| s_of(m, "status") == "pending");
    let my_role = mine.as_ref().map(|m| s_of(m, "role")).unwrap_or_default();
    let replaced = i_of(&d, "replaced_by_id") > 0;
    let mut refs = vec![];
    for k in ["replaces_id", "replaced_by_id"] {
        refs.push(match svc.doc(i_of(&d, k)).await.map_err(server_err)? {
            Some(x) => {
                let can = svc.can_view(&u, &x).await;
                // Người không được xem hồ sơ liên kết không nhận tiêu đề.
                json!({"id": x["id"], "code": x["code"], "title": if can { x["title"].clone() } else { json!("") }, "status": x["status"], "can_view": can})
            }
            None => Value::Null,
        });
    }
    let mut out = d.clone();
    let extra = json!({
        "creator_name": svc.name_of(i_of(&d, "created_by")).await, "rejected_by_name": svc.name_of(i_of(&d, "rejected_by")).await,
        "voided_by_name": svc.name_of(i_of(&d, "voided_by")).await,
        "overdue": pending && opt_s(&d, "due_date").is_some_and(|x| x < now_str()),
        "signers": signers, "versions": versions, "history": history, "watchers": svc.watcher_ids(id).await.map_err(server_err)?,
        "source": source, "me": mine, "source_group": ext::group_of(src_type.as_deref().unwrap_or("")),
        "verify_url": ext::verify_url(&svc, &h, &d).await, "disclaimer": ext::disclaimer(&svc).await,
        "replaces": refs[0], "replaced_by": refs[1], "provider_name": "Chữ ký điện tử nội bộ", "sla_hours": ext::jnum(ext::sla_hours_of(&svc, &d).await),
        "perm": {
            "handover": pending && mine.as_ref().is_some_and(|m| ["pending", "waiting"].contains(&s_of(m, "status").as_str()) && s_of(m, "role") != "number"),
            "sign": my_turn && !["approve", "number"].contains(&my_role.as_str()),
            "number": my_turn && my_role == "number",
            "replace": creator && !replaced && ["pending", "rejected", "completed", "voided"].contains(&status.as_str()),
            "approve": my_turn && my_role == "approve",
            "reject": my_turn,
            "void": pending && owner, "remind": pending && creator,
            "watchers": creator && ["pending", "completed"].contains(&status.as_str()), "finalize": pending && owner && all_done,
        },
    });
    if let (Some(o), Value::Object(x)) = (out.as_object_mut(), extra) {
        o.extend(x);
    }
    ok(out)
}
fn source_link(kind: &str, id: i64) -> Option<String> {
    match kind {
        "request" => Some(format!("/requests/{id}")),
        "workflow_job" => Some(format!("/workflow/jobs/{id}")),
        _ => None,
    }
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
            o.insert("source_title".into(), json!(ext::source_title(&svc, &kind, eid).await));
            o.insert("source_link".into(), json!(source_link(&kind, eid)));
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
    let q: HashMap<String, String> = q.into_iter().filter(|(k, _)| k == "source_type" || k == "source_id").collect();
    let (wh, ps) = list_where(&svc, &u, &q);
    ok(json!(list_rows(&svc, &u, &wh, ps, 50, 0).await.map_err(server_err)?))
}

// ── Xác minh ──────────────────────────────────────────────────────────────────────────────────
/// Tóm tắt cho màn xác minh. Chặt hơn Node: người không được xem hồ sơ KHÔNG nhận tiêu đề, người ký, id.
async fn doc_brief(svc: &EsignService, u: &User, d: &Value) -> DbR<Value> {
    let can = svc.can_view(u, d).await;
    let status = s_of(d, "status");
    let mut out = json!({"can_view": can, "code": s_of(d, "code"), "status": status, "status_label": lbl(&STATUS, &status),
        "title": "", "id": null, "signers": []});
    if can {
        let rows = qa(&svc.db, "SELECT s.role, s.status, s.acted_at, COALESCE(s.signer_name, us.full_name) AS name, COALESCE(s.signer_title, us.title) AS title \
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
        if (t == "hrm_contract" || t == "hrm_decision") && !crate::hrm::HrmService::can_manage(&u) {
            return Err(fail(StatusCode::FORBIDDEN, "Chỉ cán bộ quản lý hồ sơ nhân sự được trình ký văn bản nhân sự"));
        }
        if t == "request" && !crate::requests::may_esign(&svc.db, i, u.id).await {
            return Err(fail(StatusCode::FORBIDDEN, "Chỉ người đề xuất hoặc người duyệt được trình ký tệp của đề xuất"));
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
    // PDF không đếm được trang (nén đối tượng): chấp nhận vị trí tới 5000 trang, vị trí tự động ở trang cuối đã biết.
    let max_page = if info.page_count == 0 { 5000 } else { info.page_count };
    let number_users = ext::number_users(&svc).await;
    let mut signers = vec![];
    let mut seen = std::collections::HashSet::new();
    let mut auto_n = 0usize;
    for (i, s) in signers_in.iter().enumerate() {
        let uid = if s.is_i64() || s.is_u64() { s.as_i64().unwrap_or(0) } else { i_of(s, "user_id") };
        let ur = q1(&svc.db, "SELECT id, full_name, status FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(uid)]).await.map_err(server_err)?;
        let Some(ur) = ur.filter(|x| s_of(x, "status") == "active") else { return Err(fail(StatusCode::BAD_REQUEST, &format!("Người ký thứ {} không hợp lệ hoặc đã ngừng hoạt động", i + 1))) };
        let name = s_of(&ur, "full_name");
        if !seen.insert(uid) {
            return Err(fail(StatusCode::BAD_REQUEST, &format!("{name} được chọn trùng trong danh sách người ký")));
        }
        let role = match s.get("role").and_then(Value::as_str) { Some("initial") => "initial", Some("approve") => "approve", Some("number") => "number", _ => "sign" };
        if role == "number" && !number_users.contains(&uid) {
            return Err(fail(StatusCode::BAD_REQUEST, &format!("{name} không phải văn thư (không có quyền cấp số) — không giao bước “Cấp số, ngày ban hành”")));
        }
        let mut placements = if role == "approve" { vec![] } else { ext::norm_placements(s.get("placements"), max_page, &name)? };
        if role == "number" && placements.len() > 2 {
            return Err(fail(StatusCode::BAD_REQUEST, "Bước cấp số chỉ đặt tối đa 2 ô: ô Số và ô Ngày ban hành"));
        }
        let auto = role != "approve" && placements.is_empty();
        if auto && role == "number" {
            placements = ext::number_placements();
        } else if auto {
            placements.push(ext::auto_placement(info.page_count.max(1), role, auto_n));
            auto_n += 1;
        }
        signers.push((uid, role, if order == "parallel" { 1 } else { i as i64 + 1 }, json!(placements).to_string(), auto));
    }
    number_step_last(&mut signers)?;
    let marks = extra::norm_marks(b.get("marks"), max_page)?;
    // Bước cấp số do Node hoàn tất hồ sơ nên chưa đóng được khung ở bước đó.
    if marks.is_some() && signers.iter().any(|s| s.1 == "number") {
        return Err(fail(StatusCode::BAD_REQUEST, "Khung mã QR / ngày ký chưa dùng được cùng bước cấp số"));
    }
    let watchers: Vec<i64> = b.get("watchers").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    let mut active_watchers = vec![];
    for w in watchers {
        if is_active_user(&svc, w).await.map_err(server_err)? {
            active_watchers.push(w);
        }
    }
    let watchers = active_watchers;
    let due = ext::norm_due(&s_of(&b, "due_date"))?;
    if let Some(d) = &due {
        if d.as_str() < now_str().as_str() {
            return Err(fail(StatusCode::BAD_REQUEST, "Hạn ký phải sau thời điểm hiện tại"));
        }
    }
    let provider = opt_s(&b, "provider").unwrap_or_else(|| "internal".into());
    match provider.as_str() {
        "internal" => {}
        "ca" => return Err(fail(StatusCode::BAD_REQUEST, "Chữ ký số qua nhà cung cấp (CA): chưa được cấu hình — hiện chỉ dùng được chữ ký điện tử nội bộ")),
        _ => return Err(fail(StatusCode::BAD_REQUEST, "Hình thức ký không hợp lệ")),
    }
    let sla_hours = match b.get("sla_hours").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        Some(v) => Some(v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).filter(|h| (1.0..=720.0).contains(h))
            .ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Thời hạn ký mỗi lượt phải từ 1 đến 720 giờ làm việc"))?),
        None => None,
    };
    let old = match i_of(&b, "replaces_id") {
        0 => None,
        rid => {
            let old = load_doc(&svc, &u, rid).await?;
            // Thay thế là việc của người trình — quản trị không thay hồ sơ ký của người khác.
            if i_of(&old, "created_by") != u.id {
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
        &[P::S(code.clone()), P::S(trunc(&title, 300)), opt_p(opt_s(&b, "description").map(|d| trunc(&d, 5000))), P::S(order.into()),
          P::I(orig_id), P::I(orig_id), P::S(sha.clone()), P::I(info.page_count.max(1)), opt_p(src_type.clone()), id_p(src_id), id_p(file_entity.is_some().then_some(file_id)),
          opt_p(due.clone()), P::S(token), P::I(u.id), P::S(t.clone()), P::S(t.clone())])
        .await.map_err(server_err)?;
    if let Some(h) = sla_hours {
        qx(&svc.db, "UPDATE esign_docs SET sla_hours = CAST(? AS REAL) WHERE id = ?", &[P::S(h.to_string()), P::I(doc_id)]).await.map_err(server_err)?;
    }
    if let Some(m) = &marks {
        qx(&svc.db, "UPDATE esign_docs SET marks = ? WHERE id = ?", &[P::S(m.to_string()), P::I(doc_id)]).await.map_err(server_err)?;
    }
    qx(&svc.db, "UPDATE files SET entity = 'esign_doc', entity_id = ? WHERE id = ?", &[P::I(doc_id), P::I(orig_id)]).await.map_err(server_err)?;
    qx(&svc.db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, user_id, created_at) VALUES (?, 1, ?, ?, 'original', ?, ?)",
        &[P::I(doc_id), P::I(orig_id), P::S(sha), P::I(u.id), P::S(t.clone())]).await.map_err(server_err)?;
    for (uid, role, step, placements, auto) in &signers {
        qx(&svc.db, "INSERT INTO esign_signers (doc_id, user_id, step, role, status, placements, auto_placed) VALUES (?, ?, ?, ?, 'waiting', ?, ?)",
            &[P::I(doc_id), P::I(*uid), P::I(*step), P::S((*role).into()), P::S(placements.clone()), P::I(*auto as i64)]).await.map_err(server_err)?;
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
    svc.audit(u.id, "esign.create", Some(doc_id), &format!("Trình ký điện tử {code}")).await;
    ok(json!({"id": doc_id, "code": code}))
}

/// Mã xác minh công khai của một hồ sơ ký (dùng chung với bản cho `workflow`).
pub fn ma_xac_minh() -> String {
    rand_hex(16)
}

/// Dòng 537 / 551 — **tự dựng hồ sơ ký khi một bước của luồng yêu cầu ký điện tử**.
///
/// Trước đây một bước có thể *đòi* chữ ký (`req_steps.require_sign`), nhưng người duyệt phải tự sang
/// phân hệ Ký điện tử, tự chọn tệp, tự chọn người ký rồi mới quay lại duyệt được. Thực tế là họ
/// không biết phải làm gì và phiếu đứng im. Nay vừa tới bước ấy là hồ sơ ký đã có sẵn, đúng người,
/// đúng tệp — việc còn lại chỉ là ký.
///
/// Làm **một cách dè dặt**, và đây là lý do từng điều kiện:
/// - Chỉ tự dựng khi nguồn có **đúng MỘT tệp PDF**. Nhiều tệp thì máy chủ không thể đoán thay người
///   ta ký bản nào; lúc đó giữ nguyên lối cũ (người duyệt tự trình ký).
/// - Đã có hồ sơ ký còn hiệu lực cho nguồn này thì **thôi**, không dựng thêm — hai hồ sơ cho một
///   phiếu là chỗ chữ ký đi lạc.
/// - Người ký là **chính những người đang chờ duyệt ở bước đó**, xếp tuần tự đúng thứ tự, vai "sign".
///   Không tự thêm ai khác: quyền ký không phải thứ máy chủ tự cấp.
/// - Không có người nào hợp lệ (nghỉ việc, ngừng dùng) thì không dựng.
///
/// Trả `Some((mã hồ sơ, số người ký))` khi đã dựng. Mọi lỗi đều **nuốt** và trả `None`: luồng duyệt
/// không được đứng lại chỉ vì không dựng được hồ sơ ký — lối trình ký tay vẫn còn nguyên.
pub async fn tu_dung_cho_buoc(db: &SqlitePool, nguon: &str, nguon_id: i64, tieu_de: &str, nguoi_ky: &[i64], nguoi_theo_doi: i64) -> Option<(String, usize)> {
    if !SOURCE_TYPES.iter().any(|(c, _)| *c == nguon) || nguon_id <= 0 || nguoi_ky.is_empty() {
        return None;
    }
    // Đã có hồ sơ ký còn hiệu lực cho nguồn này ⇒ thôi.
    if qn(db, "SELECT COUNT(*) FROM esign_docs WHERE source_type = ? AND source_id = ? AND status IN ('pending','completed') AND deleted_at IS NULL", &[P::S(nguon.into()), P::I(nguon_id)])
        .await
        .unwrap_or(1)
        > 0
    {
        return None;
    }
    // Đúng một tệp PDF đính kèm.
    let ent = nguon;
    let tep = qa(
        db,
        "SELECT id, original_name, mime FROM files WHERE entity = ? AND entity_id = ? AND deleted_at IS NULL",
        &[P::S(ent.into()), P::I(nguon_id)],
    )
    .await
    .ok()?;
    let pdfs: Vec<&Value> = tep.iter().filter(|f| s_of(f, "mime") == "application/pdf" || s_of(f, "original_name").to_lowercase().ends_with(".pdf")).collect();
    if pdfs.len() != 1 {
        return None;
    }
    let file_id = i_of(pdfs[0], "id");

    // Người ký: giữ đúng thứ tự gọi vào, bỏ người trùng và người không còn dùng được.
    let mut ds: Vec<i64> = vec![];
    for uid in nguoi_ky {
        if ds.contains(uid) {
            continue;
        }
        if qn(db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(*uid)]).await.unwrap_or(0) > 0 {
            ds.push(*uid);
        }
    }
    if ds.is_empty() || ds.len() > 30 {
        return None;
    }

    let t = now_str();
    let y = &t[..4];
    let n = qn(db, "SELECT COUNT(*) FROM esign_docs WHERE substr(created_at, 1, 4) = ?", &[P::S(y.into())]).await.ok()? + 1;
    let code = format!("KĐT-{y}-{n:04}");
    let doc_id = qins(
        db,
        "INSERT INTO esign_docs (code, title, description, sign_order, status, original_file_id, current_file_id, original_sha256, page_count, source_type, source_id, source_file_id, verify_token, provider, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, 'sequential', 'pending', ?, ?, '', 1, ?, ?, ?, ?, 'internal', ?, ?, ?)",
        &[
            P::S(code.clone()),
            P::S(trunc(tieu_de, 300)),
            P::S("Hồ sơ ký do luồng duyệt tự dựng khi tới bước yêu cầu ký điện tử.".into()),
            P::I(file_id),
            P::I(file_id),
            P::S(nguon.into()),
            P::I(nguon_id),
            P::I(file_id),
            P::S(rand_hex(16)),
            P::I(nguoi_theo_doi),
            P::S(t.clone()),
            P::S(t.clone()),
        ],
    )
    .await
    .ok()?;
    let _ = qx(db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, user_id, created_at) VALUES (?, 1, ?, '', 'original', ?, ?)", &[P::I(doc_id), P::I(file_id), P::I(nguoi_theo_doi), P::S(t.clone())]).await;
    for (i, uid) in ds.iter().enumerate() {
        let _ = qx(
            db,
            "INSERT INTO esign_signers (doc_id, user_id, step, role, status, placements, auto_placed) VALUES (?, ?, ?, 'sign', 'waiting', '[]', 1)",
            &[P::I(doc_id), P::I(*uid), P::I(i as i64 + 1)],
        )
        .await;
    }
    let _ = qx(db, "INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)", &[P::I(doc_id), P::I(nguoi_theo_doi)]).await;
    // Người đầu tiên tới lượt ngay, để không ai phải chờ một cú bấm của máy chủ.
    let _ = qx(db, "UPDATE esign_signers SET status = 'pending' WHERE doc_id = ? AND step = 1", &[P::I(doc_id)]).await;
    let _ = qx(
        db,
        "INSERT INTO esign_history (doc_id, user_id, action, text, created_at) VALUES (?, ?, 'create', ?, ?)",
        &[P::I(doc_id), P::I(nguoi_theo_doi), P::S(format!("luồng duyệt tự dựng hồ sơ ký cho {} người (tuần tự)", ds.len())), P::S(t)],
    )
    .await;
    Some((code, ds.len()))
}

/// Bước cấp số (khớp `normSigners` của Node): tối đa một, phải có người Ký, và luôn là bước cuối —
/// văn thư điền số SAU KHI lãnh đạo ký. Thao tác điền số do Node phục vụ (`/{id}/number`), nên khi đã tắt
/// hẳn Node (`NODE_UPSTREAM` rỗng) thì không nhận bước này để hồ sơ khỏi kẹt.
fn number_step_last(signers: &mut Vec<(i64, &'static str, i64, String, bool)>) -> Result<(), Response> {
    let count = signers.iter().filter(|s| s.1 == "number").count();
    if count == 0 {
        return Ok(());
    }
    if count > 1 {
        return Err(fail(StatusCode::BAD_REQUEST, "Mỗi hồ sơ chỉ có một bước “Cấp số, ngày ban hành”"));
    }
    if !signers.iter().any(|s| s.1 == "sign") {
        return Err(fail(StatusCode::BAD_REQUEST, "Bước cấp số phải sau ít nhất một người ký"));
    }
    if std::env::var("NODE_UPSTREAM").is_ok_and(|v| v.is_empty()) {
        return Err(fail(StatusCode::BAD_REQUEST, "Bước “Cấp số, ngày ban hành” chưa dùng được vì máy chủ cấp số đang tắt"));
    }
    let pos = signers.iter().position(|s| s.1 == "number").unwrap_or(0);
    let mut n = signers.remove(pos);
    n.2 = signers.iter().map(|s| s.2).max().unwrap_or(0) + 1;
    signers.push(n);
    Ok(())
}

// ── Thao tác ký ──────────────────────────────────────────────────────────────────────────────
/// IP (sau proxy) và trình duyệt của người thao tác — ghi vào bằng chứng ký.
#[derive(Default)]
struct Client {
    ip: Option<String>,
    agent: Option<String>,
    host: Option<String>,   // để dựng verifyUrl khi hoàn tất (nếu chưa cấu hình esign.base_url)
    proto: Option<String>,
}
fn client(h: &HeaderMap) -> Client {
    let get = |k: &str| h.get(k).and_then(|v| v.to_str().ok());
    Client {
        ip: get("x-forwarded-for").and_then(|v| v.split(',').next()).map(|s| trunc(s.trim(), 64)),
        agent: get("user-agent").map(|s| trunc(s, 300)),
        host: get("host").map(|s| trunc(s, 255)),
        proto: get("x-forwarded-proto").and_then(|v| v.split(',').next()).map(|s| trunc(s.trim(), 16)),
    }
}
async fn do_sign(Extension(svc): Svc, AuthUser(u): AuthUser, core: Core, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    ok(sign_inner(&svc, &core, &u, id, &b, false, &client(&h)).await?)
}

/// WAVE 6: lõi thao tác ký — `requests`/`workflow` gọi lại được (xác thực mật khẩu qua
/// `platform_core::auth::verify_password`). Caller tự lo `need_use`/CSRF.
pub(crate) async fn sign_doc(svc: &EsignService, core: &Core, u: &User, id: i64, b: &Value) -> Result<Value, Response> {
    sign_inner(svc, core, u, id, b, false, &Client::default()).await
}

/// Mẫu chữ ký dùng để ký: theo id người dùng chọn, nếu không thì đúng loại → mặc định → mới nhất.
async fn pick_signature(svc: &EsignService, u: &User, role: &str, sig_id: i64) -> Result<i64, Response> {
    if sig_id > 0 {
        let s = q1(&svc.db, "SELECT id FROM esign_signatures WHERE id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(sig_id), P::I(u.id)]).await.map_err(server_err)?;
        return s.map(|s| i_of(&s, "id")).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Mẫu chữ ký không hợp lệ"));
    }
    let kind = if role == "initial" { "initial" } else { "signature" };
    let s = q1(&svc.db, "SELECT id FROM esign_signatures WHERE user_id = ? AND deleted_at IS NULL ORDER BY (kind = ?) DESC, is_default DESC, id DESC LIMIT 1", &[P::I(u.id), P::S(kind.into())]).await.map_err(server_err)?;
    s.map(|s| i_of(&s, "id")).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Bạn chưa có mẫu chữ ký. Vào “Chữ ký của tôi” để vẽ hoặc tải ảnh chữ ký."))
}

/// Phút làm việc từ lúc tới lượt đến lúc xử lý.
async fn work_minutes(svc: &EsignService, s: &Value, t: &str) -> P {
    match opt_s(s, "activated_at") {
        Some(a) => P::I(ext::Sla::load(svc).await.between(&a, t)),
        None => P::N,
    }
}

async fn sign_inner(svc: &EsignService, core: &Core, u: &User, id: i64, b: &Value, verified: bool, c: &Client) -> Result<Value, Response> {
    let _guard = svc.write_lock.clone().lock_owned().await;
    let d = load_doc(svc, u, id).await?;
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Hồ sơ ký đang ở trạng thái “{}”, không thể ký", lbl(&STATUS, &s_of(&d, "status")))));
    }
    let s = svc.my_signer(id, u.id).await.map_err(server_err)?.ok_or_else(|| fail(StatusCode::FORBIDDEN, "Bạn không có tên trong danh sách người ký của hồ sơ này"))?;
    let role = s_of(&s, "role");
    if role == "approve" {
        return Err(fail(StatusCode::BAD_REQUEST, "Bạn là người xác nhận — dùng chức năng “Xác nhận”"));
    }
    if role == "number" {
        return Err(fail(StatusCode::BAD_REQUEST, "Bước của bạn là cấp số, ngày ban hành — dùng chức năng “Điền số, ngày ban hành”"));
    }
    if s_of(&s, "status") == "waiting" {
        return Err(fail(StatusCode::FORBIDDEN, "Chưa đến lượt bạn ký (hồ sơ ký theo thứ tự)"));
    }
    if s_of(&s, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, &format!("Bạn đã thực hiện ({})", lbl(&SIGNER_STATUS, &s_of(&s, "status")))));
    }
    if !verified {
        check_password(svc, u, b.get("password").and_then(Value::as_str)).await?;
    }
    let ap = ext::effective_appearance(svc, u.id).await;
    let sig_id = i_of(b, "signature_id");
    let signature = if ap["show_image"] == json!(true) || sig_id > 0 { Some(pick_signature(svc, u, &role, sig_id).await?) } else { None };
    let note = b.get("note").and_then(Value::as_str).map(|n| trunc(n.trim(), 1000)).filter(|n| !n.is_empty());
    let cur = svc.file_row(i_of(&d, "current_file_id")).await?;
    let bytes = svc.read_bytes(&cur).await?;
    // Toàn vẹn: tệp hiện tại phải trùng mã băm phiên bản đã lưu.
    let last = q1(&svc.db, "SELECT version, sha256 FROM esign_versions WHERE doc_id = ? ORDER BY version DESC LIMIT 1", &[P::I(id)]).await.map_err(server_err)?;
    if last.as_ref().is_some_and(|v| s_of(v, "sha256") != sha256_hex(&bytes)) {
        return Err(fail(StatusCode::CONFLICT, "Tệp phiên bản hiện tại không khớp mã băm đã lưu (có thể bị thay đổi ngoài hệ thống) — không thể ký. Liên hệ quản trị."));
    }
    let orig = svc.file_row(i_of(&d, "original_file_id")).await?;
    let base = s_of(&orig, "original_name").trim_end_matches(".pdf").trim_end_matches(".PDF").to_string();
    let ver = last.map_or(0, |v| i_of(&v, "version")) + 1;
    let t = now_str();

    // ── GAP-E1: đóng CHỮ KÝ lên PDF (ảnh chữ ký + dòng xác nhận) theo vị trí đã đặt ──
    let (name, title) = ext::name_title(svc, u.id).await;
    let text = ext::sign_text(&ap, &role, &name, &title, &t);
    // Ảnh chữ ký: chỉ khi mẫu hiển thị bật ảnh VÀ đã chọn được mẫu (khớp Node).
    let image = if ap["show_image"] == json!(true) {
        match signature {
            Some(sid) => {
                let srow = q1(&svc.db, "SELECT file_id FROM esign_signatures WHERE id = ?", &[P::I(sid)]).await.map_err(server_err)?
                    .ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Mẫu chữ ký không hợp lệ"))?;
                let fr = svc.file_row(i_of(&srow, "file_id")).await?;
                Some(svc.read_bytes(&fr).await?)
            }
            None => None,
        }
    } else { None };
    if image.is_none() && text.is_empty() {
        return Err(fail(StatusCode::BAD_REQUEST, "Mẫu hiển thị chữ ký đang tắt cả ảnh và chữ — vào “Chữ ký của tôi” để chỉnh"));
    }
    // Vị trí người ký đã đặt (JSON đã chuẩn hóa lúc tạo); rỗng → vị trí tự động ở trang cuối.
    let page_count = i_of(&d, "page_count").max(1);
    let mut placements: Vec<Value> = opt_s(&s, "placements")
        .and_then(|p| serde_json::from_str::<Value>(&p).ok())
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    if placements.is_empty() { placements.push(ext::auto_placement(page_count, &role, 0)); }
    let font_path = ext::setting_str(svc, "esign.font_path", "").await;
    let mut fonts = pdf::Fonts::resolve(&font_path);
    let color = ap["color"].as_str().unwrap_or("blue");
    let out = pdf::stamp_signature(&bytes, &placements, image.as_deref(), &text, color, &mut fonts)
        .map_err(|e| { tracing::error!("esign: đóng chữ ký lỗi: {e}"); fail(StatusCode::BAD_REQUEST, &format!("Không đóng được chữ ký vào PDF: {e}")) })?;
    let font_warning = fonts.warning.clone();

    let (fid, sha) = svc.save_bytes(u.id, &out, &format!("{base} (v{ver}).pdf"), "application/pdf", Some("esign_doc"), Some(id)).await?;
    let vid = qins(&svc.db, "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, signer_id, user_id, created_at) VALUES (?, ?, ?, ?, 'signed', ?, ?, ?)",
        &[P::I(id), P::I(ver), P::I(fid), P::S(sha.clone()), P::I(i_of(&s, "id")), P::I(u.id), P::S(t.clone())]).await.map_err(server_err)?;
    let minutes = work_minutes(svc, &s, &t).await;
    qx(&svc.db, "UPDATE esign_signers SET status = 'signed', acted_at = ?, ip = ?, user_agent = ?, signature_id = ?, version_id = ?, signer_name = ?, signer_title = ?, note = ?, work_minutes = ? WHERE id = ?",
        &[P::S(t.clone()), opt_p(c.ip.clone()), opt_p(c.agent.clone()), id_p(signature), P::I(vid), P::S(name.clone()), opt_p(Some(title.clone())), opt_p(note.clone()), minutes, P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET current_file_id = ?, updated_at = ? WHERE id = ?", &[P::I(fid), P::S(t.clone()), P::I(id)]).await.map_err(server_err)?;
    let (action, label) = if role == "initial" { ("initial", "ký nháy") } else { ("sign", "ký") };
    let extra = note.map(|n| format!(": {n}")).unwrap_or_default();
    svc.hist(id, Some(u.id), action, &format!("{label} (phiên bản {ver}, SHA-256 {}…){extra}", &sha[..16]), c.ip.as_deref()).await.map_err(server_err)?;
    svc.audit(u.id, &format!("esign.{action}"), Some(id), &format!("{} điện tử {}", if role == "initial" { "Ký nháy" } else { "Ký" }, s_of(&d, "code"))).await;
    let status = advance(svc, core, u, c, id).await?;
    Ok(json!({"ok": true, "version": ver, "sha256": sha, "status": status, "stamped": true, "warning": font_warning}))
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
    let note = b.get("note").and_then(Value::as_str).map(|n| trunc(n.trim(), 1000)).filter(|n| !n.is_empty());
    let t = now_str();
    let c = client(&h);
    let cur = q1(&svc.db, "SELECT id, version FROM esign_versions WHERE doc_id = ? ORDER BY version DESC LIMIT 1", &[P::I(id)]).await.map_err(server_err)?;
    let (name, title) = ext::name_title(&svc, u.id).await;
    let minutes = work_minutes(&svc, &s, &t).await;
    qx(&svc.db, "UPDATE esign_signers SET status = 'approved', acted_at = ?, ip = ?, user_agent = ?, version_id = ?, signer_name = ?, signer_title = ?, note = ?, work_minutes = ? WHERE id = ?",
        &[P::S(t.clone()), opt_p(c.ip.clone()), opt_p(c.agent.clone()), id_p(cur.as_ref().map(|v| i_of(v, "id"))), P::S(name), opt_p(Some(title)), opt_p(note.clone()), minutes, P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET updated_at = ? WHERE id = ?", &[P::S(t), P::I(id)]).await.map_err(server_err)?;
    let extra = note.map(|n| format!(": {n}")).unwrap_or_default();
    svc.hist(id, Some(u.id), "approve", &format!("xác nhận đã đọc (phiên bản {}){extra}", cur.map_or(1, |v| i_of(&v, "version"))), c.ip.as_deref()).await.map_err(server_err)?;
    svc.audit(u.id, "esign.approve", Some(id), &format!("Xác nhận tài liệu {}", s_of(&d, "code"))).await;
    let status = advance(&svc, &core, &u, &c, id).await?;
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
    qx(&svc.db, "UPDATE esign_signers SET status = 'rejected', acted_at = ?, note = ?, signer_name = ?, ip = ? WHERE id = ?", &[P::S(t.clone()), P::S(trunc(&reason, 2000)), P::S(svc.name_of(u.id).await), opt_p(client(&h).ip), P::I(i_of(&s, "id"))]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')", &[P::I(id)]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET status = 'rejected', rejected_at = ?, rejected_by = ?, reject_reason = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::I(u.id), P::S(trunc(&reason, 2000)), P::S(t), P::I(id)]).await.map_err(server_err)?;
    svc.hist(id, Some(u.id), "reject", &format!("từ chối {}: {reason}", if s_of(&s, "role") == "approve" { "xác nhận" } else { "ký" }), client(&h).ip.as_deref()).await.map_err(server_err)?;
    svc.audit(u.id, "esign.reject", Some(id), &format!("Từ chối ký {}", s_of(&d, "code"))).await;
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
    // Quản trị được thu hồi hồ sơ của người khác như LỐI THOÁT (có ghi nhật ký `esign.void` bên dưới); các thao tác
    // quản lý khác (người theo dõi, nhắc ký, thay thế) chỉ người trình ký được làm.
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
    if reason.chars().count() > 2000 {
        return Err(fail(StatusCode::BAD_REQUEST, "Lý do tối đa 2000 ký tự"));
    }
    let t = now_str();
    qx(&svc.db, "UPDATE esign_signers SET status = 'skipped' WHERE doc_id = ? AND status IN ('waiting','pending')", &[P::I(id)]).await.map_err(server_err)?;
    qx(&svc.db, "UPDATE esign_docs SET status = 'voided', voided_at = ?, voided_by = ?, void_reason = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::I(u.id), P::S(trunc(&reason, 2000)), P::S(t), P::I(id)]).await.map_err(server_err)?;
    svc.hist(id, Some(u.id), "void", &format!("thu hồi, vô hiệu hồ sơ ký: {reason}"), None).await.map_err(server_err)?;
    svc.audit(u.id, "esign.void", Some(id), &format!("Thu hồi/vô hiệu hồ sơ ký {}", s_of(&d, "code"))).await;
    let involved = svc.involved(id).await.map_err(server_err)?;
    svc.notify_doc(&d, &involved, "esign.voided", &format!("{} đã thu hồi hồ sơ ký", svc.name_of(u.id).await), &reason, Some(u.id)).await;
    core.emit("esign.voided", &d, u.id, json!({}));
    ok(json!({"ok": true}))
}
async fn remind(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let d = load_doc(&svc, &u, id).await?;
    if i_of(&d, "created_by") != u.id {
        return Err(fail(StatusCode::FORBIDDEN, "Chỉ người trình ký được nhắc ký"));
    }
    if s_of(&d, "status") != "pending" {
        return Err(fail(StatusCode::BAD_REQUEST, "Hồ sơ không ở trạng thái chờ ký"));
    }
    let pending: Vec<i64> = qa(&svc.db, "SELECT user_id FROM esign_signers WHERE doc_id = ? AND status = 'pending'", &[P::I(id)]).await.map_err(server_err)?.iter().map(|r| i_of(r, "user_id")).collect();
    {
        let mut m = svc.reminds.lock().unwrap_or_else(|e| e.into_inner());
        if m.get(&id).is_some_and(|t| t.elapsed() < Duration::from_secs(5 * 60)) {
            return Err(fail(StatusCode::BAD_REQUEST, "Vừa gửi nhắc ký, vui lòng thử lại sau ít phút"));
        }
        m.insert(id, Instant::now());
    }
    let body = opt_s(&d, "due_date").map_or_else(|| format!("Mã hồ sơ {}", s_of(&d, "code")), |x| format!("Hạn ký: {}", ext::fmt_stamp(&x)));
    svc.notify_doc(&d, &pending, "esign.remind", &format!("{} nhắc bạn ký/xác nhận", svc.name_of(u.id).await), &body, Some(u.id)).await;
    let mut names = vec![];
    for p in &pending {
        names.push(svc.name_of(*p).await);
    }
    let names = names.join(", ");
    svc.hist(id, Some(u.id), "remind", &format!("nhắc ký: {names}"), client(&h).ip.as_deref()).await.map_err(server_err)?;
    svc.audit(u.id, "esign.remind", Some(id), &format!("Nhắc ký {}: {names}", s_of(&d, "code"))).await;
    ok(json!({"ok": true, "count": pending.len()}))
}
async fn watchers_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<i64>, Json(b): Json<Value>) -> Out {
    need_use(&u)?;
    guard_csrf(&h)?;
    let d = load_doc(&svc, &u, id).await?;
    // Quản trị không tự thêm mình (hay ai khác) làm người theo dõi hồ sơ của người khác — đó là đường đọc hồ sơ.
    if i_of(&d, "created_by") != u.id {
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
    let status = advance(&svc, &core, &u, &client(&h), id).await?;
    let sha = svc.doc(id).await.map_err(server_err)?.map(|d| d["final_sha256"].clone());
    ok(json!({"ok": true, "status": status, "sha256": sha}))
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
    ext::spawn_jobs(svc.clone());
    Router::new()
        .route("/api/esign/meta", get(ext::meta))
        .route("/api/esign/settings", put(ext::settings_put))
        .route("/api/esign/report", get(ext::report))
        .route("/api/esign/appearance", get(ext::appearance_get))
        .route("/api/esign/appearance/me", put(ext::appearance_put).delete(ext::appearance_delete))
        .route("/api/esign/providers", get(ext::providers))
        .route("/api/esign/batch-sign", post(ext::batch_sign))
        .route("/api/esign/sla/run", post(ext::sla_run))
        .route("/api/esign/signatures", get(sig_list).post(sig_create))
        .route("/api/esign/signatures/{sid}", put(sig_update).delete(sig_delete))
        .route("/api/esign/verify", post(verify_file).layer(DefaultBodyLimit::max(30 * 1024 * 1024)))
        .route("/api/esign/verify/{code}", get(verify_by_code))
        .route("/api/esign/counts", get(counts))
        .route("/api/esign/drafts", get(extra::draft_list).post(extra::draft_create))
        .route("/api/esign/drafts/{id}", put(extra::draft_update).delete(extra::draft_delete))
        .route("/api/esign/{id}/handover", get(extra::handover_options).post(extra::handover))
        .route("/api/esign/source-files", get(source_files))
        .route("/api/esign/by-source", get(by_source))
        .route("/api/esign", get(list).post(create))
        .route("/api/esign/{id}", get(detail))
        .route("/api/esign/{id}/record", get(ext::record))
        .route("/api/esign/{id}/record.pdf", get(ext::record_pdf))
        .route("/api/esign/{id}/sign", post(do_sign))
        // CẤP SỐ, ĐÓNG DẤU công văn CHÍNH THỨC: GIỮ PROXY sang Node worker (quyết định WAVE 8.5 GAP-E3).
        // Phần đóng số vào PDF (`pdf::stamp_text`) ĐÃ có; `docs::numbers` ĐÃ mở `pub(crate)`
        // {number_outgoing, reserve_number, get_reservation, mark_used} cho esign gọi. NHƯNG đường cấp số
        // văn bản đi (source_type='doc_outgoing', ĐƯỜNG CHÍNH của công văn) lệch hành vi Node mà KHÔNG sửa
        // được trong phạm vi esign (`docs/*` là module khác, cấm sửa):
        //   (A) `docs::outgoing::do_number` BẮT BUỘC văn bản `status='signed'`, trong khi Node `numberOutgoing`
        //       chấp nhận `['signing','signed','reviewing']` — ở luồng ký điện tử văn bản đi thường còn
        //       'signing'/'reviewing' khi văn thư cấp số ⇒ Rust SẼ TỪ CHỐI cấp số hợp lệ (không phải ca biên).
        //   (B) `docs::numbers::number_outgoing` dùng per-object `load_out` (chặt hơn Node `getOut`) + trả LỖI
        //       khi đã có số, trong khi Node TRẢ LẠI số cũ (idempotent).
        // Vì đây là đánh số công văn CHÍNH THỨC (rủi ro cao) và khác biệt nằm ngoài esign, GIỮ Node đúng hơn
        // là ship cấp số sai. GATE Node↔Rust cho /number cũng KHÔNG dựng được: harness replay chạy
        // `NODE_UPSTREAM=''` nên route proxy trả 502 (lệch Node), và happy-path cần seed esign_doc ở trạng thái
        // number-pending + PDF trên đĩa khớp SHA trên 2 DATA_DIR độc lập (record/replay) — không tái lập tin cậy.
        // CẦN Nền nới `docs` khớp Node (nhận signing/signed/reviewing; idempotent khi đã có số; chốt chính sách
        // per-object) HOẶC mở một hàm dịch vụ lỏng riêng cho esign, rồi mới port native. Route tường minh để
        // `{id}` không nuốt/405.
        .route("/api/esign/{id}/number", any(crate::proxy::proxy_handler))
        .route("/api/esign/{id}/approve", post(do_approve))
        .route("/api/esign/{id}/reject", post(do_reject))
        .route("/api/esign/{id}/void", post(do_void))
        .route("/api/esign/{id}/finalize", post(finalize))
        .route("/api/esign/{id}/remind", post(remind))
        .route("/api/esign/{id}/watchers", put(watchers_put))
        .layer(Extension(svc))
}
