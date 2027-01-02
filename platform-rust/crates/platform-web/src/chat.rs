//! chat — module TIN NHẮN NỘI BỘ, port từ Node `server/modules/chat/{service,routes,extra}.js` (dialect SQLite).
//!
//! Quyền: CHỈ thành viên đọc/gửi (per-object, đăng ký thực thể `chat_conversation` + `chat_message`);
//! `chat.manage_all` chỉ xem danh sách kênh nhóm + quản lý thành viên, KHÔNG đọc nội dung — admin hệ thống
//! cũng KHÔNG vượt quyền đọc tin. Tệp đính kèm tin: `can_attach`=false (như Node: `canAttach: noComment`).
//!
//! Đã port đủ API của Node (xem thêm `chat/extra.rs`: tệp, bình chọn, webhook, Trợ lý, công việc từ tin, chuông, nhật ký).
//! Thời gian thực + chuông đi qua cầu nội bộ sang Node (`chat.bridge`) vì Node giữ kết nối SSE; `/presence` để Node trả.
//! Lịch nền (đồng bộ thành viên, bản tin sáng) vẫn do Node chạy trên cùng CSDL.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::auth::AuthUser;
use crate::meetings::{bad, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, Out, R};
use crate::tables_svc::unaccent;
use async_trait::async_trait;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::sqlite::SqliteRow;
use sqlx::{Column, Row, SqlitePool};
use std::collections::{HashMap, HashSet};

pub const PERM_MANAGE_ALL: &str = "chat.manage_all";
/// Biểu tượng (như Node) + mã cảm xúc chuẩn hóa: đồng ý, đã rõ, đang làm, đã xong.
pub const REACTIONS: [&str; 11] = ["👍", "❤️", "😂", "😮", "😢", "🙏", "✅", "agree", "understood", "working", "done"];
const COLORS: [&str; 10] = ["#1d64d8", "#0891b2", "#059669", "#65a30d", "#d97706", "#dc2626", "#db2777", "#7c3aed", "#4f46e5", "#0d9488"];
const MAX_BODY: usize = 5000;
const MAX_FILES: usize = 20;
const UNREAD_COND: &str = "m.kind IN ('text','bot','poll') AND m.recalled_at IS NULL AND m.deleted_at IS NULL AND m.thread_root_id IS NULL \
     AND (m.user_id IS NULL OR m.user_id <> mb.user_id)";
const MSG_SELECT: &str = "SELECT m.*, u.full_name AS user_name, u.username, u.avatar_color FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id";

fn auto_scope_label(s: &str) -> Option<&'static str> {
    match s {
        "org" => Some("Toàn cơ quan"),
        "dept" => Some("Theo phòng ban"),
        "roles" => Some("Theo vai trò"),
        _ => None,
    }
}
/// Kênh riêng tư = mọi nhóm/kênh KHÔNG phải kênh toàn cơ quan (`auto_scope` ≠ 'org'): nhóm kín, kênh theo phòng ban, theo vai trò.
/// Ở kênh riêng tư, `chat.manage_all` KHÔNG đủ để thêm thành viên, đổi thành viên tự động hay quản lý webhook —
/// phải đang là thành viên có vai trò quản trị kênh (nếu không, người ngoài kênh tự mở đường vào đọc/bơm nội dung).
fn is_private(c: &Value) -> bool {
    vs(c, "auto_scope") != "org"
}
fn is_channel_admin(mb: Option<&Value>) -> bool {
    mb.map(|m| vs(m, "role") == "admin").unwrap_or(false)
}
/// Được quản lý thành viên/webhook của kênh `c`: quản trị kênh đang là thành viên; `manage_all` chỉ có tác dụng ở kênh toàn cơ quan.
fn can_manage_members(c: &Value, mb: Option<&Value>, manage_all: bool) -> bool {
    is_channel_admin(mb) || (!is_private(c) && manage_all)
}

// ── Tiện ích thuần (có test) ─────────────────────────────────────────────────────────────────
pub fn snippet(s: &str, n: usize) -> String {
    let t = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > n {
        format!("{}…", t.chars().take(n.saturating_sub(1)).collect::<String>())
    } else {
        t
    }
}
pub fn esc_like(s: &str) -> String {
    s.chars().fold(String::new(), |mut a, c| {
        if matches!(c, '\\' | '%' | '_') {
            a.push('\\');
        }
        a.push(c);
        a
    })
}
pub fn parse_id_list(s: &str) -> Vec<i64> {
    s.split(',').filter_map(|x| x.trim().parse::<i64>().ok()).filter(|n| *n > 0).collect()
}
/// Chuẩn hóa nội dung: CRLF→LF, bỏ dòng trống đầu + khoảng trắng cuối, giới hạn 5000 ký tự.
pub fn clean_body(raw: &str) -> Result<String, String> {
    let s = raw.replace("\r\n", "\n").replace('\r', "\n");
    let s = s.trim_start_matches(|c: char| c.is_whitespace() && c != ' ' && c != '\t').trim_end().to_string();
    if s.chars().count() > MAX_BODY {
        return Err(format!("Tin nhắn tối đa {MAX_BODY} ký tự"));
    }
    Ok(s)
}
/// Tên đăng nhập được @nhắc: `(^|\s)@([a-z0-9_.]+)`; thêm bản đã bỏ dấu chấm cuối.
pub fn mention_names(body: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let chars: Vec<char> = body.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '@' && (i == 0 || chars[i - 1].is_whitespace()) {
            let mut j = i + 1;
            while j < chars.len() && (chars[j].is_ascii_alphanumeric() || chars[j] == '_' || chars[j] == '.') {
                j += 1;
            }
            if j > i + 1 {
                let n: String = chars[i + 1..j].iter().collect::<String>().to_lowercase();
                out.push(n.trim_end_matches('.').to_string());
                out.push(n);
            }
            i = j;
        } else {
            i += 1;
        }
    }
    out.sort();
    out.dedup();
    out
}
pub fn direct_key(a: i64, b: i64) -> String {
    format!("{}:{}", a.min(b), a.max(b))
}
pub fn valid_color(v: &str) -> bool {
    v.len() == 7 && v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit())
}
fn is_null(v: &Value, k: &str) -> bool {
    v.get(k).map(|x| x.is_null()).unwrap_or(true)
}
/// Số giờ đã trôi qua kể từ `created` ("YYYY-MM-DD HH:MM:SS", GMT+7). Lỗi phân tích → 0 (không chặn).
pub fn age_hours(created: &str, now: &str) -> f64 {
    fn secs(s: &str) -> Option<i64> {
        let (d, t) = s.split_once(' ')?;
        let mut dp = d.split('-').map(|x| x.parse::<i64>().ok());
        let (y, m, dd) = (dp.next()??, dp.next()??, dp.next()??);
        let mut tp = t.split(':').map(|x| x.parse::<i64>().ok());
        let (h, mi, se) = (tp.next()??, tp.next()??, tp.next().flatten().unwrap_or(0));
        let (y2, m2) = if m <= 2 { (y - 1, m + 12) } else { (y, m) };
        let days = 365 * y2 + y2 / 4 - y2 / 100 + y2 / 400 + (153 * (m2 - 3) + 2) / 5 + dd;
        Some(days * 86400 + h * 3600 + mi * 60 + se)
    }
    match (secs(created), secs(now)) {
        (Some(a), Some(b)) => ((b - a).max(0) as f64) / 3600.0,
        _ => 0.0,
    }
}

// ── Chuyển hàng SQLite → JSON (động) ─────────────────────────────────────────────────────────
fn row_json(r: &SqliteRow) -> Value {
    let mut m = Map::new();
    for (i, c) in r.columns().iter().enumerate() {
        let v = if let Ok(x) = r.try_get::<Option<i64>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else if let Ok(x) = r.try_get::<Option<String>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else if let Ok(x) = r.try_get::<Option<f64>, _>(i) {
            x.map(Value::from).unwrap_or(Value::Null)
        } else {
            Value::Null
        };
        m.insert(c.name().to_string(), v);
    }
    Value::Object(m)
}
/// Đối số bind động. `Null` thay cho chuỗi rỗng-làm-NULL.
#[derive(Clone)]
pub enum Arg {
    I(i64),
    S(String),
    Null,
}
impl From<i64> for Arg {
    fn from(v: i64) -> Self {
        Arg::I(v)
    }
}
impl From<&str> for Arg {
    fn from(v: &str) -> Self {
        Arg::S(v.into())
    }
}
impl From<String> for Arg {
    fn from(v: String) -> Self {
        Arg::S(v)
    }
}
impl From<Option<i64>> for Arg {
    fn from(v: Option<i64>) -> Self {
        v.map(Arg::I).unwrap_or(Arg::Null)
    }
}
impl From<Option<String>> for Arg {
    fn from(v: Option<String>) -> Self {
        v.map(Arg::S).unwrap_or(Arg::Null)
    }
}
macro_rules! a {
    ($($x:expr),* $(,)?) => { vec![$(Arg::from($x)),*] };
}
type Q<'q> = sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments>;
fn bind_all<'q>(mut q: Q<'q>, args: &'q [Arg]) -> Q<'q> {
    for x in args {
        q = match x {
            Arg::I(i) => q.bind(*i),
            Arg::S(s) => q.bind(s.as_str()),
            Arg::Null => q.bind(Option::<i64>::None),
        };
    }
    q
}
fn vi(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(|x| x.as_i64()).unwrap_or(0)
}
fn vs<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}
fn vopt(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
fn jbool(b: &Value, k: &str) -> Option<bool> {
    b.get(k).map(|v| v.as_bool().unwrap_or(v.as_i64().unwrap_or(0) != 0))
}
fn ids_json(ids: &[i64]) -> String {
    serde_json::to_string(ids).unwrap_or_else(|_| "[]".into())
}

// ── Service ──────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct ChatService {
    pub db: SqlitePool,
    bridge: crate::events::Events,
}

impl ChatService {
    pub fn new(db: SqlitePool) -> Self {
        let env = |k: &str, d: &str| std::env::var(k).unwrap_or_else(|_| d.into());
        let bridge = crate::events::Events::new(reqwest::Client::new(), &env("NODE_UPSTREAM", "http://127.0.0.1:8081"), &env("INTERNAL_EVENT_SECRET", ""));
        Self { db, bridge }
    }
    async fn all(&self, sql: &str, args: &[Arg]) -> R<Vec<Value>> {
        let rows = bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).fetch_all(&self.db).await.map_err(db_err)?;
        Ok(rows.iter().map(row_json).collect())
    }
    async fn one(&self, sql: &str, args: &[Arg]) -> R<Option<Value>> {
        let r = bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).fetch_optional(&self.db).await.map_err(db_err)?;
        Ok(r.as_ref().map(row_json))
    }
    async fn exec(&self, sql: &str, args: &[Arg]) -> R<u64> {
        Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).execute(&self.db).await.map_err(db_err)?.rows_affected())
    }
    async fn val(&self, sql: &str, args: &[Arg]) -> R<i64> {
        let r = bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).fetch_optional(&self.db).await.map_err(db_err)?;
        Ok(r.and_then(|r| r.try_get::<Option<i64>, _>(0).ok().flatten()).unwrap_or(0))
    }
    async fn insert_id(&self, sql: &str, args: &[Arg]) -> R<i64> {
        Ok(bind_all(sqlx::query(sqlx::AssertSqlSafe(sql.to_string())), args).execute(&self.db).await.map_err(db_err)?.last_insert_rowid())
    }

    pub async fn get_conv(&self, id: i64) -> R<Option<Value>> {
        self.one("SELECT * FROM chat_conversations WHERE id = ? AND deleted_at IS NULL", &a![id]).await
    }
    pub async fn membership(&self, cid: i64, uid: i64) -> R<Option<Value>> {
        self.one("SELECT * FROM chat_members WHERE conversation_id = ? AND user_id = ?", &a![cid, uid]).await
    }
    pub async fn member_ids(&self, cid: i64) -> R<Vec<i64>> {
        Ok(self.all("SELECT user_id FROM chat_members WHERE conversation_id = ?", &a![cid]).await?.iter().map(|r| vi(r, "user_id")).collect())
    }
    pub async fn is_member(&self, uid: i64, cid: i64) -> bool {
        matches!(self.get_conv(cid).await, Ok(Some(_))) && matches!(self.membership(cid, uid).await, Ok(Some(_)))
    }
    pub async fn can_view_message(&self, uid: i64, mid: i64) -> bool {
        match self.one("SELECT conversation_id FROM chat_messages WHERE id = ?", &a![mid]).await {
            Ok(Some(m)) => self.is_member(uid, vi(&m, "conversation_id")).await,
            _ => false,
        }
    }
    fn can_manage_all(u: &User) -> bool {
        u.can(PERM_MANAGE_ALL)
    }
    async fn user_name(&self, id: i64) -> String {
        self.one("SELECT full_name FROM users WHERE id = ?", &a![id]).await.ok().flatten().map(|u| vs(&u, "full_name").to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| "Người dùng".into())
    }
    async fn edit_window_hours(&self) -> i64 {
        // settings Node lưu JSON-string; thiếu/bảng chưa có → 24 giờ (mặc định Node).
        match self.one("SELECT value FROM settings WHERE key = 'chat.edit_window_hours'", &[]).await {
            Ok(Some(r)) => vs(&r, "value").trim_matches('"').parse::<i64>().unwrap_or(24),
            _ => 24,
        }
    }

    async fn load_for_member(&self, u: &User, cid: i64) -> R<(Value, Value)> {
        let c = self.get_conv(cid).await?.ok_or_else(|| not_found("Không tìm thấy hội thoại"))?;
        let mb = self.membership(cid, u.id).await?.ok_or_else(|| forbidden("Bạn không phải thành viên của hội thoại này"))?;
        Ok((c, mb))
    }
    async fn load_for_manage(&self, u: &User, cid: i64) -> R<Value> {
        let c = self.get_conv(cid).await?.ok_or_else(|| not_found("Không tìm thấy hội thoại"))?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Hội thoại cá nhân không có chức năng quản trị"));
        }
        let mb = self.membership(cid, u.id).await?;
        let is_admin = mb.as_ref().map(|m| vs(m, "role") == "admin").unwrap_or(false);
        if !is_admin && !Self::can_manage_all(u) {
            return Err(forbidden("Chỉ quản trị kênh mới thực hiện được thao tác này"));
        }
        Ok(c)
    }
    /// Như `load_for_manage`, nhưng ở kênh riêng tư chỉ nhận quản trị kênh đang là thành viên (dùng cho webhook).
    async fn load_for_channel_admin(&self, u: &User, cid: i64) -> R<Value> {
        let c = self.get_conv(cid).await?.ok_or_else(|| not_found("Không tìm thấy hội thoại"))?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Hội thoại cá nhân không có chức năng quản trị"));
        }
        let mb = self.membership(cid, u.id).await?;
        if !can_manage_members(&c, mb.as_ref(), Self::can_manage_all(u)) {
            return Err(forbidden("Chỉ quản trị kênh mới thực hiện được thao tác này"));
        }
        Ok(c)
    }
    fn can_post(c: &Value, mb: Option<&Value>) -> bool {
        match mb {
            None => false,
            Some(m) => vs(c, "kind") != "bot" && (vi(c, "admin_only_post") == 0 || vs(m, "role") == "admin"),
        }
    }

    // ── Thành viên tự động ──────────────────────────────────────────────────────────────────
    async fn admin_account_id(&self) -> i64 {
        self.val("SELECT id FROM users WHERE lower(username) = 'admin'", &[]).await.unwrap_or(0)
    }
    async fn desired_auto(&self, c: &Value) -> R<HashSet<i64>> {
        let admin = self.admin_account_id().await;
        let mut ids: Vec<i64> = vec![];
        match vs(c, "auto_scope") {
            "org" => ids = self.all("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL", &[]).await?.iter().map(|r| vi(r, "id")).collect(),
            "dept" if vi(c, "department_id") > 0 => {
                let did = vi(c, "department_id");
                let sql = if vi(c, "include_subdepts") != 0 {
                    "WITH RECURSIVE d(id) AS (SELECT ? UNION SELECT x.id FROM departments x JOIN d ON x.parent_id = d.id) \
                     SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN (SELECT id FROM d)"
                } else {
                    "SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id = ?"
                };
                ids = self.all(sql, &a![did]).await?.iter().map(|r| vi(r, "id")).collect();
            }
            "roles" => {
                for code in vs(c, "auto_roles").split(',').map(str::trim).filter(|s| !s.is_empty()) {
                    let rows = self
                        .all(
                            "SELECT ur.user_id AS id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
                             WHERE r.code = ? AND u.status = 'active' AND u.deleted_at IS NULL",
                            &a![code],
                        )
                        .await?;
                    ids.extend(rows.iter().map(|r| vi(r, "id")));
                }
            }
            _ => {}
        }
        Ok(ids.into_iter().filter(|i| *i != admin).collect())
    }
    /// Thêm người còn thiếu, bỏ người không còn thuộc phạm vi (trừ thành viên thủ công).
    pub async fn sync_auto(&self, c: &Value) -> R<(Vec<i64>, Vec<i64>)> {
        if vs(c, "auto_scope").is_empty() || !is_null(c, "deleted_at") {
            return Ok((vec![], vec![]));
        }
        let cid = vi(c, "id");
        let want = self.desired_auto(c).await?;
        let cur = self.all("SELECT user_id, source, role FROM chat_members WHERE conversation_id = ?", &a![cid]).await?;
        let have: HashSet<i64> = cur.iter().map(|r| vi(r, "user_id")).collect();
        let (mut added, mut removed) = (vec![], vec![]);
        let t = now_str();
        let scope = vs(c, "auto_scope").to_string();
        for uid in &want {
            if have.contains(uid) {
                continue;
            }
            self.exec(
                "INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', ?, ?, ?)",
                &a![cid, *uid, scope.clone(), vi(c, "last_message_id"), t.clone()],
            )
            .await?;
            added.push(*uid);
        }
        let mut removed_admin = false;
        for r in &cur {
            let uid = vi(r, "user_id");
            if vs(r, "source") != "manual" && !want.contains(&uid) {
                self.exec("DELETE FROM chat_members WHERE conversation_id = ? AND user_id = ?", &a![cid, uid]).await?;
                removed.push(uid);
                removed_admin |= vs(r, "role") == "admin";
            }
        }
        if !added.is_empty() || !removed.is_empty() {
            self.exec("UPDATE chat_conversations SET updated_at = ? WHERE id = ?", &a![t, cid]).await?;
            if removed_admin {
                self.ensure_admin(cid).await?;
            }
        }
        Ok((added, removed))
    }
    /// Đồng bộ mọi kênh tự động (gọi định kỳ từ Nền nếu muốn; không bắt buộc).
    pub async fn sync_all(&self) {
        if let Ok(rows) = self.all("SELECT * FROM chat_conversations WHERE deleted_at IS NULL AND auto_scope IS NOT NULL", &[]).await {
            for c in rows {
                if let Err(e) = self.sync_auto(&c).await {
                    tracing::error!("chat: đồng bộ thành viên kênh {} lỗi: {}", vi(&c, "id"), e.1);
                }
            }
        }
    }
    async fn sync_for_user(&self, uid: i64) -> R<()> {
        let rows = self
            .all(
                "SELECT c.* FROM chat_conversations c WHERE c.deleted_at IS NULL AND c.auto_scope IS NOT NULL \
                 AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id = c.id AND m.user_id = ?)",
                &a![uid],
            )
            .await?;
        for c in rows {
            if self.desired_auto(&c).await?.contains(&uid) {
                self.sync_auto(&c).await?;
            }
        }
        Ok(())
    }
    /// Nhóm không còn quản trị → chỉ định thành viên tham gia sớm nhất.
    async fn ensure_admin(&self, cid: i64) -> R<Option<i64>> {
        if self.one("SELECT 1 AS x FROM chat_members WHERE conversation_id = ? AND role = 'admin'", &a![cid]).await?.is_some() {
            return Ok(None);
        }
        let Some(m) = self.one("SELECT user_id FROM chat_members WHERE conversation_id = ? ORDER BY joined_at, user_id LIMIT 1", &a![cid]).await? else {
            return Ok(None);
        };
        match self.one("SELECT kind FROM chat_conversations WHERE id = ?", &a![cid]).await? {
            Some(c) if vs(&c, "kind") == "group" => {}
            _ => return Ok(None),
        }
        let uid = vi(&m, "user_id");
        self.exec("UPDATE chat_members SET role = 'admin' WHERE conversation_id = ? AND user_id = ?", &a![cid, uid]).await?;
        Ok(Some(uid))
    }

    // ── Tin nhắn: đọc & chuẩn hóa ───────────────────────────────────────────────────────────
    pub async fn serialize(&self, rows: Vec<Value>, viewer: Option<i64>) -> R<Vec<Value>> {
        if rows.is_empty() {
            return Ok(vec![]);
        }
        let ids = ids_json(&rows.iter().map(|r| vi(r, "id")).collect::<Vec<_>>());
        let links = self.all("SELECT message_id, kind, target_id FROM chat_msg_links WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY id", &a![ids.clone()]).await?;
        let saved: HashSet<i64> = match viewer {
            Some(v) => self
                .all("SELECT message_id FROM chat_saved WHERE user_id = ? AND message_id IN (SELECT value FROM json_each(?))", &a![v, ids.clone()])
                .await?
                .iter()
                .map(|r| vi(r, "message_id"))
                .collect(),
            None => HashSet::new(),
        };
        // Bảng chỉ có ở Rust; thiếu (CSDL chưa nâng cấp) thì coi như không tin nào khẩn.
        let urgent: HashSet<i64> = self.all("SELECT message_id FROM rs_chat_urgent WHERE message_id IN (SELECT value FROM json_each(?))", &a![ids.clone()]).await.unwrap_or_default().iter().map(|r| vi(r, "message_id")).collect();
        let reacts = self.all("SELECT message_id, emoji, user_id FROM chat_reactions WHERE message_id IN (SELECT value FROM json_each(?)) ORDER BY created_at, user_id", &a![ids]).await?;
        let reply_ids: Vec<i64> = rows.iter().filter_map(|r| vopt(r, "reply_to_id")).collect::<HashSet<_>>().into_iter().collect();
        let mut rep_map: HashMap<i64, Value> = HashMap::new();
        if !reply_ids.is_empty() {
            for r in self
                .all(
                    "SELECT m.id, m.user_id, m.body, m.recalled_at, m.has_files, u.full_name AS user_name FROM chat_messages m LEFT JOIN users u ON u.id = m.user_id \
                     WHERE m.id IN (SELECT value FROM json_each(?))",
                    &a![ids_json(&reply_ids)],
                )
                .await?
            {
                rep_map.insert(vi(&r, "id"), r);
            }
        }
        let files = self.files_of(&rows).await?;
        let polls = self.poll_data(&rows, viewer).await?;
        let mut codes: HashMap<i64, String> = HashMap::new();
        for l in links.iter().filter(|l| vs(l, "kind") == "request") {
            if let Ok(Some(r)) = self.one("SELECT code FROM req_requests WHERE id = ?", &a![vi(l, "target_id")]).await {
                codes.insert(vi(l, "target_id"), vs(&r, "code").to_string());
            }
        }
        let mut out = vec![];
        for m in rows {
            let id = vi(&m, "id");
            let recalled = !is_null(&m, "recalled_at");
            let mut rr: Vec<(String, Vec<i64>)> = vec![];
            for r in reacts.iter().filter(|r| vi(r, "message_id") == id) {
                let e = vs(r, "emoji").to_string();
                match rr.iter_mut().find(|(k, _)| *k == e) {
                    Some((_, v)) => v.push(vi(r, "user_id")),
                    None => rr.push((e, vec![vi(r, "user_id")])),
                }
            }
            let reply = vopt(&m, "reply_to_id").and_then(|rid| rep_map.get(&rid)).map(|r| {
                let rrec = !is_null(r, "recalled_at");
                json!({"id": vi(r, "id"), "user_id": r.get("user_id"), "user_name": if vs(r, "user_name").is_empty() { "Người dùng" } else { vs(r, "user_name") },
                       "recalled": rrec, "body": if rrec { Value::Null } else { json!(snippet(vs(r, "body"), 200)) }, "has_files": vi(r, "has_files") != 0})
            });
            let kind = vs(&m, "kind").to_string();
            let uname = if !vs(&m, "user_name").is_empty() {
                vs(&m, "user_name").to_string()
            } else if kind == "system" {
                "Hệ thống".into()
            } else if !vs(&m, "bot_name").is_empty() {
                vs(&m, "bot_name").to_string()
            } else {
                "Người dùng".into()
            };
            let meta = m.get("meta").and_then(|v| v.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok());
            let mlinks: Vec<Value> = links
                .iter()
                .filter(|l| vi(l, "message_id") == id)
                .map(|l| {
                    let label = match vs(l, "kind") {
                        "task" => format!("Công việc #{}", vi(l, "target_id")),
                        "request" => match codes.get(&vi(l, "target_id")).filter(|c| !c.is_empty()) {
                            Some(c) => format!("Đề xuất {c}"),
                            None => format!("Đề xuất #{}", vi(l, "target_id")),
                        },
                        k => format!("{k} #{}", vi(l, "target_id")),
                    };
                    json!({"kind": vs(l, "kind"), "target_id": vi(l, "target_id"), "label": label})
                })
                .collect();
            out.push(json!({
                "id": id, "conversation_id": vi(&m, "conversation_id"), "user_id": m.get("user_id"), "user_name": uname,
                "username": m.get("username"), "avatar_color": m.get("avatar_color"), "kind": kind, "bot_name": m.get("bot_name"),
                "thread_root_id": m.get("thread_root_id"), "thread_count": vi(&m, "thread_count"), "thread_last_at": m.get("thread_last_at"),
                "forwarded": vopt(&m, "forwarded_from_id").is_some(), "forwarded_from_name": m.get("forwarded_from_name"),
                "meta": meta, "poll": polls.get(&id), "links": mlinks,
                "body": if recalled { Value::Null } else { m.get("body").cloned().unwrap_or(Value::Null) },
                "recalled": recalled, "recalled_at": m.get("recalled_at"), "edited": !is_null(&m, "edited_at"), "edited_at": m.get("edited_at"),
                "reply_to": reply, "mentions": parse_id_list(vs(&m, "mentions")), "files": if recalled { vec![] } else {
                    files.iter().filter(|f| vi(f, "entity_id") == id).map(|f| json!({"id": vi(f, "id"), "original_name": f.get("original_name"), "mime": f.get("mime"), "size": f.get("size")})).collect::<Vec<_>>()
                },
                "reactions": rr.iter().map(|(e, u)| json!({"emoji": e, "count": u.len(), "user_ids": u})).collect::<Vec<_>>(),
                "pinned": !is_null(&m, "pinned_at"), "pinned_at": m.get("pinned_at"), "pinned_by": m.get("pinned_by"),
                "created_at": m.get("created_at"),
            }));
            if viewer.is_some() {
                if let Some(last) = out.last_mut() {
                    last["saved"] = json!(saved.contains(&id));
                }
            }
            // Chỉ thêm khi có, giữ nguyên hình dạng phản hồi của các tin thường.
            if urgent.contains(&id) {
                if let Some(last) = out.last_mut() {
                    last["urgent"] = json!(true);
                }
            }
        }
        Ok(out)
    }
    pub async fn get_message(&self, id: i64, viewer: Option<i64>) -> R<Option<Value>> {
        let rows = self.all(&format!("{MSG_SELECT} WHERE m.id = ?"), &a![id]).await?;
        Ok(self.serialize(rows, viewer).await?.into_iter().next())
    }
    async fn msg_or_404(&self, id: i64, viewer: Option<i64>) -> R<Value> {
        self.get_message(id, viewer).await?.ok_or_else(|| not_found("Không tìm thấy tin nhắn"))
    }

    pub async fn list_messages(&self, u: &User, cid: i64, q: &HashMap<String, String>) -> R<Value> {
        self.load_for_member(u, cid).await?;
        let n = |k: &str| q.get(k).and_then(|v| v.parse::<i64>().ok()).filter(|v| *v > 0);
        let limit = n("limit").unwrap_or(30).clamp(1, 100);
        let base = format!("{MSG_SELECT} WHERE m.conversation_id = ? AND m.deleted_at IS NULL AND m.thread_root_id IS NULL");
        let (items, has_before, has_after);
        if let Some(around) = n("around") {
            let half = (limit / 2).max(5);
            let older = self.all(&format!("{base} AND m.id <= ? ORDER BY m.id DESC LIMIT ?"), &a![cid, around, half + 1]).await?;
            let newer = self.all(&format!("{base} AND m.id > ? ORDER BY m.id ASC LIMIT ?"), &a![cid, around, half + 1]).await?;
            has_before = older.len() as i64 > half;
            has_after = newer.len() as i64 > half;
            let mut v: Vec<Value> = older.into_iter().take(half as usize).collect::<Vec<_>>().into_iter().rev().collect();
            v.extend(newer.into_iter().take(half as usize));
            items = v;
        } else if let Some(after) = n("after") {
            let rows = self.all(&format!("{base} AND m.id > ? ORDER BY m.id ASC LIMIT ?"), &a![cid, after, limit + 1]).await?;
            has_after = rows.len() as i64 > limit;
            has_before = true;
            items = rows.into_iter().take(limit as usize).collect();
        } else {
            let rows = match n("before") {
                Some(b) => self.all(&format!("{base} AND m.id < ? ORDER BY m.id DESC LIMIT ?"), &a![cid, b, limit + 1]).await?,
                None => self.all(&format!("{base} ORDER BY m.id DESC LIMIT ?"), &a![cid, limit + 1]).await?,
            };
            has_before = rows.len() as i64 > limit;
            has_after = false;
            items = rows.into_iter().take(limit as usize).collect::<Vec<_>>().into_iter().rev().collect();
        }
        Ok(json!({"items": self.serialize(items, Some(u.id)).await?, "has_more_before": has_before, "has_more_after": has_after}))
    }
    /// Tin gốc + các tin trả lời trong luồng.
    pub async fn thread_messages(&self, u: &User, msg_id: i64) -> R<Value> {
        let mut root = self.one("SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL", &a![msg_id]).await?.ok_or_else(|| not_found("Không tìm thấy tin nhắn"))?;
        self.load_for_member(u, vi(&root, "conversation_id")).await?;
        if let Some(r) = vopt(&root, "thread_root_id") {
            root = self.one("SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL", &a![r]).await?.ok_or_else(|| not_found("Không tìm thấy tin nhắn"))?;
        }
        let rid = vi(&root, "id");
        let rows = self.all(&format!("{MSG_SELECT} WHERE m.thread_root_id = ? AND m.deleted_at IS NULL ORDER BY m.id LIMIT 500"), &a![rid]).await?;
        Ok(json!({"root": self.get_message(rid, Some(u.id)).await?, "items": self.serialize(rows, Some(u.id)).await?}))
    }

    async fn resolve_mentions(&self, body: &str, cid: i64, sender: i64) -> R<Vec<i64>> {
        let names = mention_names(body);
        if names.is_empty() {
            return Ok(vec![]);
        }
        let nj = serde_json::to_string(&names).unwrap_or_else(|_| "[]".into());
        Ok(self
            .all(
                "SELECT DISTINCT u.id FROM users u JOIN chat_members mb ON mb.user_id = u.id AND mb.conversation_id = ? \
                 WHERE lower(u.username) IN (SELECT value FROM json_each(?)) AND u.id <> ?",
                &a![cid, nj, sender],
            )
            .await?
            .iter()
            .map(|r| vi(r, "id"))
            .collect())
    }
    fn mentions_col(ids: &[i64]) -> Arg {
        if ids.is_empty() {
            Arg::Null
        } else {
            Arg::S(format!(",{},", ids.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",")))
        }
    }
    /// Tin hệ thống (VD "A đã thêm B vào nhóm"); không tính chưa đọc.
    async fn post_system(&self, cid: i64, text: &str) -> R<i64> {
        let t = now_str();
        let body: String = text.chars().take(1000).collect();
        let id = self.insert_id("INSERT INTO chat_messages (conversation_id, user_id, kind, body, has_files, created_at) VALUES (?, NULL, 'system', ?, 0, ?)", &a![cid, body, t.clone()]).await?;
        self.exec("UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?", &a![id, t.clone(), t, cid]).await?;
        Ok(id)
    }

    pub async fn send_message(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        self.send_with_card(u, cid, b, None).await
    }

    /// Như `send_message`; `card` (chỉ mã máy chủ truyền vào, không nhận từ client) biến tin thành thẻ tương tác.
    pub(crate) async fn send_with_card(&self, u: &User, cid: i64, b: &Value, card: Option<Value>) -> R<Value> {
        let (c, mb) = self.load_for_member(u, cid).await?;
        if !Self::can_post(&c, Some(&mb)) {
            return Err(forbidden("Chỉ quản trị kênh được gửi tin nhắn trong kênh này"));
        }
        let body = clean_body(b.get("body").and_then(|v| v.as_str()).unwrap_or("")).map_err(bad)?;
        let file_ids: Vec<i64> = b.get("file_ids").and_then(|v| v.as_array()).into_iter().flatten().filter_map(|v| v.as_i64()).collect();
        if file_ids.len() > MAX_FILES {
            return Err(bad(format!("Tối đa {MAX_FILES} tệp mỗi tin nhắn")));
        }
        let n_files = self.attachable(u, &file_ids).await?;
        if body.is_empty() && n_files == 0 {
            return Err(bad(if file_ids.is_empty() { "Nội dung tin nhắn trống" } else { "Tệp đính kèm không hợp lệ (tệp phải do bạn vừa tải lên)" }));
        }
        let mut root: Option<i64> = None;
        if let Some(rid) = b.get("thread_root_id").and_then(|v| v.as_i64()) {
            match self.one("SELECT * FROM chat_messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL", &a![rid, cid]).await? {
                Some(r) if vopt(&r, "thread_root_id").is_none() && vs(&r, "kind") != "system" && is_null(&r, "recalled_at") => root = Some(rid),
                _ => return Err(bad("Tin nhắn gốc của luồng không hợp lệ")),
            }
        }
        let mut reply_id: Option<i64> = None;
        if let Some(rid) = b.get("reply_to_id").and_then(|v| v.as_i64()) {
            if self.one("SELECT id FROM chat_messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL", &a![rid, cid]).await?.is_none() {
                return Err(bad("Tin nhắn được trả lời không hợp lệ"));
            }
            reply_id = Some(rid);
        }
        let mentions = self.resolve_mentions(&body, cid, u.id).await?;
        let t = now_str();
        let mid = self
            .insert_id(
                "INSERT INTO chat_messages (conversation_id, user_id, kind, body, search_text, reply_to_id, mentions, has_files, created_at, thread_root_id) \
                 VALUES (?, ?, 'text', ?, ?, ?, ?, 0, ?, ?)",
                &[Arg::I(cid), Arg::I(u.id), Arg::S(body.clone()), Arg::S(unaccent(&body)), Arg::from(reply_id), Self::mentions_col(&mentions), Arg::S(t.clone()), Arg::from(root)],
            )
            .await?;
        if let Some(card) = card {
            self.exec("UPDATE chat_messages SET kind = 'bot', meta = ? WHERE id = ?", &a![card.to_string(), mid]).await?;
        }
        match root {
            Some(rid) => {
                self.exec(
                    "UPDATE chat_messages SET thread_count = (SELECT COUNT(*) FROM chat_messages x WHERE x.thread_root_id = ? AND x.deleted_at IS NULL), thread_last_at = ? WHERE id = ?",
                    &a![rid, t, rid],
                )
                .await?;
            }
            None => {
                self.exec("UPDATE chat_conversations SET last_message_id = ?, last_message_at = ?, updated_at = ? WHERE id = ?", &a![mid, t.clone(), t.clone(), cid]).await?;
                self.exec("UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?", &a![mid, t, cid, u.id]).await?;
            }
        }
        if n_files > 0 {
            self.attach(u, &file_ids, mid).await?;
        }
        self.push_message(cid, "message.new", mid).await;
        if let Some(rid) = root {
            self.push_message(cid, "message.update", rid).await;
        }
        self.after_send(u, cid, mid, &mentions, root).await;
        self.msg_or_404(mid, Some(u.id)).await
    }

    async fn load_own_message(&self, u: &User, mid: i64) -> R<(Value, Value)> {
        let m = self.one("SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL", &a![mid]).await?.ok_or_else(|| not_found("Không tìm thấy tin nhắn"))?;
        let (c, _) = self.load_for_member(u, vi(&m, "conversation_id")).await?;
        if vs(&m, "kind") != "text" || vi(&m, "user_id") != u.id {
            return Err(forbidden("Bạn chỉ được thao tác với tin nhắn của mình"));
        }
        if !is_null(&m, "recalled_at") {
            return Err(bad("Tin nhắn đã được thu hồi"));
        }
        let hours = self.edit_window_hours().await;
        if hours > 0 && age_hours(vs(&m, "created_at"), &now_str()) > hours as f64 {
            return Err(forbidden(&format!("Chỉ được sửa/thu hồi tin nhắn trong vòng {hours} giờ sau khi gửi")));
        }
        Ok((m, c))
    }
    pub async fn edit_message(&self, u: &User, mid: i64, raw: &str) -> R<Value> {
        let (m, c) = self.load_own_message(u, mid).await?;
        let body = clean_body(raw).map_err(bad)?;
        if body.is_empty() && vi(&m, "has_files") == 0 {
            return Err(bad("Nội dung tin nhắn trống"));
        }
        let mentions = self.resolve_mentions(&body, vi(&c, "id"), u.id).await?;
        let t = now_str();
        let search = unaccent(&body);
        self.exec(
            "UPDATE chat_messages SET body = ?, search_text = NULLIF(?, ''), mentions = ?, edited_at = ?, updated_at = ? WHERE id = ?",
            &[Arg::S(body), Arg::S(search), Self::mentions_col(&mentions), Arg::S(t.clone()), Arg::S(t), Arg::I(mid)],
        )
        .await?;
        self.push_message(vi(&c, "id"), "message.update", mid).await;
        let old = parse_id_list(vs(&m, "mentions"));
        let fresh: Vec<i64> = mentions.iter().copied().filter(|i| !old.contains(i)).collect();
        if !fresh.is_empty() {
            let cid = vi(&c, "id");
            let at = if vs(&c, "kind") == "group" { format!(" trong {}", vs(&c, "name")) } else { String::new() };
            let title = format!("{} nhắc đến bạn{at}", self.user_name(u.id).await);
            let text = self.one("SELECT body FROM chat_messages WHERE id = ?", &a![mid]).await?.map(|r| snippet(vs(&r, "body"), 200)).unwrap_or_default();
            self.notify(&fresh, "chat.mention", title, &text, &format!("/chat/{cid}?msg={mid}"), cid, u.id, false).await;
        }
        self.msg_or_404(mid, None).await
    }
    /// Thu hồi: xóa nội dung, bỏ cảm xúc + ghim.
    pub async fn recall_message(&self, u: &User, mid: i64) -> R<Value> {
        let (m, c) = self.load_own_message(u, mid).await?;
        let t = now_str();
        if vi(&m, "has_files") != 0 {
            self.exec("UPDATE files SET deleted_at = ?, deleted_by = ? WHERE entity = 'chat_message' AND entity_id = ? AND deleted_at IS NULL", &a![t.clone(), u.id, mid]).await?;
        }
        self.exec("UPDATE chat_messages SET body = NULL, search_text = NULL, mentions = NULL, recalled_at = ?, pinned_at = NULL, pinned_by = NULL, updated_at = ? WHERE id = ?", &a![t.clone(), t, mid]).await?;
        self.exec("DELETE FROM chat_reactions WHERE message_id = ?", &a![mid]).await?;
        self.push_message(vi(&c, "id"), "message.update", mid).await;
        self.msg_or_404(mid, None).await
    }
    async fn load_member_message(&self, u: &User, mid: i64) -> R<(Value, Value, Value)> {
        let m = self.one("SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL", &a![mid]).await?.ok_or_else(|| not_found("Không tìm thấy tin nhắn"))?;
        let (c, mb) = self.load_for_member(u, vi(&m, "conversation_id")).await?;
        Ok((m, c, mb))
    }
    /// Thành viên kênh bấm "Xác nhận" trên thẻ. Mỗi người một lần; ghi bằng một câu lệnh nên bấm đồng thời không mất.
    pub async fn confirm_card(&self, u: &User, mid: i64) -> R<Value> {
        let m = self.one("SELECT * FROM chat_messages WHERE id = ? AND deleted_at IS NULL AND recalled_at IS NULL", &a![mid]).await?.ok_or_else(|| not_found("Không tìm thấy tin nhắn"))?;
        let cid = vi(&m, "conversation_id");
        self.load_for_member(u, cid).await?;
        let meta: Value = serde_json::from_str(vs(&m, "meta")).unwrap_or(Value::Null);
        if meta["type"] != "card" || meta["confirm"] != true {
            return Err(bad("Tin này không yêu cầu xác nhận"));
        }
        self.exec(
            "UPDATE chat_messages SET meta = json_insert(meta, '$.confirmed[#]', ?) WHERE id = ? AND NOT EXISTS(SELECT 1 FROM json_each(meta, '$.confirmed') WHERE value = ?)",
            &a![u.id, mid, u.id],
        )
        .await?;
        self.push_message(cid, "message.update", mid).await;
        self.msg_or_404(mid, Some(u.id)).await
    }

    pub async fn toggle_reaction(&self, u: &User, mid: i64, emoji: &str) -> R<Value> {
        if !REACTIONS.contains(&emoji) {
            return Err(bad("Biểu tượng cảm xúc không hợp lệ"));
        }
        let (m, c, _) = self.load_member_message(u, mid).await?;
        if !["text", "bot", "poll"].contains(&vs(&m, "kind")) || !is_null(&m, "recalled_at") {
            return Err(bad("Không thể thả cảm xúc cho tin nhắn này"));
        }
        let had = self.exec("DELETE FROM chat_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?", &a![mid, u.id, emoji]).await?;
        if had == 0 {
            self.exec("INSERT INTO chat_reactions (message_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)", &a![mid, u.id, emoji, now_str()]).await?;
        }
        self.push_message(vi(&c, "id"), "message.update", mid).await;
        self.msg_or_404(mid, None).await
    }
    pub async fn pin_message(&self, u: &User, mid: i64, pinned: bool) -> R<Value> {
        let (m, c, mb) = self.load_member_message(u, mid).await?;
        if !Self::can_post(&c, Some(&mb)) {
            return Err(forbidden("Chỉ quản trị kênh được ghim tin nhắn trong kênh này"));
        }
        if !["text", "bot", "poll"].contains(&vs(&m, "kind")) || !is_null(&m, "recalled_at") {
            return Err(bad("Không thể ghim tin nhắn này"));
        }
        if pinned {
            self.exec("UPDATE chat_messages SET pinned_at = ?, pinned_by = ? WHERE id = ?", &a![now_str(), u.id, mid]).await?;
        } else {
            self.exec("UPDATE chat_messages SET pinned_at = NULL, pinned_by = NULL WHERE id = ?", &a![mid]).await?;
        }
        self.push_message(vi(&c, "id"), "message.update", mid).await;
        self.msg_or_404(mid, None).await
    }
    pub async fn pinned_messages(&self, u: &User, cid: i64) -> R<Value> {
        self.load_for_member(u, cid).await?;
        let rows = self.all(&format!("{MSG_SELECT} WHERE m.conversation_id = ? AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL ORDER BY m.pinned_at DESC LIMIT 100"), &a![cid]).await?;
        Ok(json!(self.serialize(rows, Some(u.id)).await?))
    }

    // ── Lưu tin / chuyển tiếp / định vị ─────────────────────────────────────────────────────
    pub async fn save_message(&self, u: &User, mid: i64, saved: bool) -> R<Value> {
        let (m, _, _) = self.load_member_message(u, mid).await?;
        if saved && (vs(&m, "kind") == "system" || !is_null(&m, "recalled_at")) {
            return Err(bad("Không lưu được tin nhắn này"));
        }
        if saved {
            self.exec("INSERT OR IGNORE INTO chat_saved (user_id, message_id, created_at) VALUES (?, ?, ?)", &a![u.id, mid, now_str()]).await?;
        } else {
            self.exec("DELETE FROM chat_saved WHERE user_id = ? AND message_id = ?", &a![u.id, mid]).await?;
        }
        Ok(json!({"saved": saved}))
    }
    /// Chỉ trả tin thuộc hội thoại mà người dùng CÒN là thành viên (đã rời nhóm → không đọc được nữa).
    pub async fn saved_messages(&self, u: &User) -> R<Value> {
        let rows = self
            .all(
                &format!(
                    "{MSG_SELECT} JOIN chat_saved s ON s.message_id = m.id AND s.user_id = ? \
                     JOIN chat_members mb ON mb.conversation_id = m.conversation_id AND mb.user_id = ? \
                     JOIN chat_conversations c ON c.id = m.conversation_id AND c.deleted_at IS NULL \
                     WHERE m.deleted_at IS NULL AND m.recalled_at IS NULL ORDER BY s.created_at DESC LIMIT 300"
                ),
                &a![u.id, u.id],
            )
            .await?;
        let mut items = self.serialize(rows, Some(u.id)).await?;
        for it in items.iter_mut() {
            let cid = vi(it, "conversation_id");
            let name = match self.get_conv(cid).await? {
                Some(c) if vs(&c, "kind") == "direct" => self.partners_of(&[cid], u.id).await?.get(&cid).map(|p| vs(p, "full_name").to_string()).unwrap_or_else(|| "Hội thoại cá nhân".into()),
                Some(c) => vs(&c, "name").to_string(),
                None => String::new(),
            };
            it["conversation_name"] = json!(name);
        }
        Ok(json!(items))
    }
    pub async fn locate(&self, u: &User, mid: i64) -> R<Value> {
        let (m, _, _) = self.load_member_message(u, mid).await?;
        Ok(json!({"conversation_id": vi(&m, "conversation_id"), "thread_root_id": m.get("thread_root_id")}))
    }

    // ── Đã đọc / chưa đọc ───────────────────────────────────────────────────────────────────
    pub async fn mark_read(&self, u: &User, cid: i64, up_to: Option<i64>) -> R<Value> {
        let (c, mb) = self.load_for_member(u, cid).await?;
        let last = vi(&c, "last_message_id");
        let target = match up_to {
            Some(x) if x > 0 => x.min(last),
            _ => last,
        };
        let mut last_read = vi(&mb, "last_read_id");
        if target > last_read {
            self.exec("UPDATE chat_members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?", &a![target, now_str(), cid, u.id]).await?;
            last_read = target;
        }
        let cleared = if last_read >= last {
            self.exec("UPDATE notifications SET is_read = 1 WHERE user_id = ? AND entity = 'chat_conversation' AND entity_id = ? AND is_read = 0", &a![u.id, cid]).await.unwrap_or(0)
        } else {
            0
        };
        Ok(json!({"last_read_id": last_read, "notifications_cleared": cleared}))
    }
    pub async fn unread_summary(&self, uid: i64) -> R<Value> {
        let r = self
            .one(
                &format!(
                    "SELECT COUNT(*) AS n, COUNT(DISTINCT mb.conversation_id) AS convs FROM chat_members mb \
                     JOIN chat_conversations c ON c.id = mb.conversation_id AND c.deleted_at IS NULL \
                     JOIN chat_messages m ON m.conversation_id = mb.conversation_id AND m.id > mb.last_read_id \
                     WHERE mb.user_id = ? AND mb.muted = 0 AND {UNREAD_COND}"
                ),
                &a![uid],
            )
            .await?
            .unwrap_or_else(|| json!({}));
        Ok(json!({"unread": vi(&r, "n"), "conversations": vi(&r, "convs")}))
    }

    // ── Danh sách & chi tiết hội thoại ──────────────────────────────────────────────────────
    async fn partners_of(&self, cids: &[i64], viewer: i64) -> R<HashMap<i64, Value>> {
        let mut out = HashMap::new();
        if cids.is_empty() {
            return Ok(out);
        }
        // Ai đang mở trang: hỏi Node MỘT LẦN cho cả danh sách, không hỏi theo từng người.
        let truc_tuyen = self.bridge.node_online().await;
        for mut r in self
            .all(
                "SELECT m.conversation_id, u.id, u.username, u.full_name, u.avatar_color, u.title, u.status, d.name AS department_name \
                 FROM chat_members m JOIN users u ON u.id = m.user_id LEFT JOIN departments d ON d.id = u.department_id \
                 WHERE m.conversation_id IN (SELECT value FROM json_each(?)) AND m.user_id <> ?",
                &a![ids_json(cids), viewer],
            )
            .await?
        {
            let cid = vi(&r, "conversation_id");
            let tt = truc_tuyen.contains(&vi(&r, "id"));
            if let Some(o) = r.as_object_mut() {
                o.remove("conversation_id");
                o.insert("online".into(), json!(tt));
            }
            out.insert(cid, r);
        }
        Ok(out)
    }
    pub async fn list_conversations(&self, u: &User) -> R<Value> {
        self.sync_for_user(u.id).await?;
        let rows = self
            .all(
                &format!(
                    "SELECT c.id, c.kind, c.name, c.description, c.color, c.department_id, c.auto_scope, c.admin_only_post, \
                     c.last_message_id, c.last_message_at, c.created_at, c.created_by, mb.role AS my_role, mb.pinned, mb.muted, mb.last_read_id, \
                     lm.user_id AS lm_user_id, lm.kind AS lm_kind, substr(lm.body, 1, 160) AS lm_body, lm.recalled_at AS lm_recalled, lm.has_files AS lm_files, \
                     lm.created_at AS lm_at, COALESCE(lu.full_name, lm.bot_name) AS lm_user_name, \
                     (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id AND m.id > mb.last_read_id AND {UNREAD_COND}) AS unread, \
                     EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = c.id AND m.id > mb.last_read_id AND {UNREAD_COND} AND m.mentions LIKE '%,' || mb.user_id || ',%') AS mention, \
                     (SELECT COUNT(*) FROM chat_members x WHERE x.conversation_id = c.id) AS member_count \
                     FROM chat_members mb JOIN chat_conversations c ON c.id = mb.conversation_id AND c.deleted_at IS NULL \
                     LEFT JOIN chat_messages lm ON lm.id = c.last_message_id LEFT JOIN users lu ON lu.id = lm.user_id \
                     WHERE mb.user_id = ? AND (c.kind <> 'direct' OR c.last_message_id IS NOT NULL OR c.created_by = mb.user_id) \
                     ORDER BY mb.pinned DESC, COALESCE(c.last_message_at, c.created_at) DESC, c.id"
                ),
                &a![u.id],
            )
            .await?;
        let dids: Vec<i64> = rows.iter().filter(|r| vs(r, "kind") == "direct").map(|r| vi(r, "id")).collect();
        let partners = self.partners_of(&dids, u.id).await?;
        let items: Vec<Value> = rows
            .iter()
            .map(|r| {
                let id = vi(r, "id");
                let direct = vs(r, "kind") == "direct";
                let partner = if direct { partners.get(&id).cloned() } else { None };
                let name = if direct {
                    partner.as_ref().map(|p| vs(p, "full_name").to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| "Hội thoại cá nhân".into())
                } else {
                    vs(r, "name").to_string()
                };
                let lm_rec = !is_null(r, "lm_recalled");
                let last_at = if is_null(r, "last_message_at") { r.get("created_at").cloned().unwrap_or(Value::Null) } else { r["last_message_at"].clone() };
                json!({"id": id, "kind": vs(r, "kind"), "name": name, "description": r.get("description"), "color": r.get("color"), "department_id": r.get("department_id"),
                       "auto_scope": r.get("auto_scope"), "admin_only_post": vi(r, "admin_only_post") != 0, "my_role": r.get("my_role"), "pinned": vi(r, "pinned") != 0, "muted": vi(r, "muted") != 0,
                       "last_read_id": vi(r, "last_read_id"), "last_message_id": r.get("last_message_id"), "last_message_at": last_at,
                       "unread": vi(r, "unread"), "mention": vi(r, "mention") != 0, "member_count": vi(r, "member_count"), "partner": partner,
                       "last_message": if vopt(r, "last_message_id").is_some() {
                           json!({"id": r.get("last_message_id"), "user_id": r.get("lm_user_id"), "user_name": r.get("lm_user_name"), "kind": r.get("lm_kind"),
                                  "body": if lm_rec { Value::Null } else { r.get("lm_body").cloned().unwrap_or(Value::Null) }, "recalled": lm_rec,
                                  "has_files": vi(r, "lm_files") != 0, "created_at": r.get("lm_at")})
                       } else { Value::Null }})
            })
            .collect();
        Ok(json!(items))
    }
    pub async fn detail(&self, u: &User, cid: i64) -> R<Value> {
        let c = self.get_conv(cid).await?.ok_or_else(|| not_found("Không tìm thấy hội thoại"))?;
        let mb = self.membership(cid, u.id).await?;
        let group = vs(&c, "kind") == "group";
        if mb.is_none() && !(group && Self::can_manage_all(u)) {
            return Err(forbidden("Bạn không phải thành viên của hội thoại này"));
        }
        let truc_tuyen = self.bridge.node_online().await;
        let members: Vec<Value> = self
            .all(
                "SELECT m.user_id, m.role, m.source, m.last_read_id, m.joined_at, u.username, u.full_name, u.avatar_color, u.title, u.status, d.name AS department_name \
                 FROM chat_members m JOIN users u ON u.id = m.user_id LEFT JOIN departments d ON d.id = u.department_id \
                 WHERE m.conversation_id = ? ORDER BY CASE m.role WHEN 'admin' THEN 0 ELSE 1 END, u.sort_order, u.full_name",
                &a![cid],
            )
            .await?
            .into_iter()
            .map(|mut m| {
                if let Some(o) = m.as_object_mut() {
                    let uid = o.get("user_id").and_then(Value::as_i64).unwrap_or(0);
                    o.insert("online".into(), json!(truc_tuyen.contains(&uid)));
                }
                m
            })
            .collect();
        let is_admin = mb.as_ref().map(|m| vs(m, "role") == "admin").unwrap_or(false);
        let manage = group && (is_admin || Self::can_manage_all(u));
        // Thêm thành viên: ở kênh riêng tư chat.manage_all không đủ (xem `is_private`).
        let manage_members = group && can_manage_members(&c, mb.as_ref(), Self::can_manage_all(u));
        let partner = if vs(&c, "kind") == "direct" { members.iter().find(|m| vi(m, "user_id") != u.id).cloned() } else { None };
        let dept = match vopt(&c, "department_id") {
            Some(d) => self.one("SELECT name FROM departments WHERE id = ?", &a![d]).await?,
            None => None,
        };
        let auto = vs(&c, "auto_scope").to_string();
        let can_post = Self::can_post(&c, mb.as_ref());
        let pinned_count = if mb.is_some() { self.val("SELECT COUNT(*) FROM chat_messages WHERE conversation_id = ? AND pinned_at IS NOT NULL AND deleted_at IS NULL", &a![cid]).await? } else { 0 };
        let created_by_name = match vopt(&c, "created_by") {
            Some(i) => json!(self.user_name(i).await),
            None => Value::Null,
        };
        let name = if vs(&c, "kind") == "direct" { json!(partner.as_ref().map(|p| vs(p, "full_name")).unwrap_or("Hội thoại cá nhân")) } else { c["name"].clone() };
        let roles: Vec<String> = if vs(&c, "auto_roles").is_empty() { vec![] } else { vs(&c, "auto_roles").split(',').map(String::from).collect() };
        Ok(json!({
            "id": cid, "kind": vs(&c, "kind"), "name": name,
            "description": c.get("description"), "color": c.get("color"), "department_id": c.get("department_id"), "department_name": dept.map(|d| d["name"].clone()),
            "auto_scope": c.get("auto_scope"), "auto_scope_label": auto_scope_label(&auto), "auto_roles": roles,
            "include_subdepts": vi(&c, "include_subdepts") != 0, "admin_only_post": vi(&c, "admin_only_post") != 0,
            "created_by": c.get("created_by"), "created_by_name": created_by_name, "created_at": c.get("created_at"), "last_message_id": vi(&c, "last_message_id"),
            "is_member": mb.is_some(), "my_role": mb.as_ref().map(|m| m["role"].clone()), "my_source": mb.as_ref().map(|m| m["source"].clone()), "is_bot": vs(&c, "kind") == "bot",
            "pinned": mb.as_ref().map(|m| vi(m, "pinned") != 0).unwrap_or(false), "muted": mb.as_ref().map(|m| vi(m, "muted") != 0).unwrap_or(false),
            "last_read_id": mb.as_ref().map(|m| vi(m, "last_read_id")).unwrap_or(0),
            "partner": partner, "member_count": members.len(), "members": members, "pinned_count": pinned_count, "edit_window_hours": self.edit_window_hours().await,
            "perms": {"post": can_post, "manage": manage,
                      "add_members": group && (manage_members || (mb.is_some() && auto.is_empty() && vi(&c, "admin_only_post") == 0)),
                      "leave": group && mb.as_ref().map(|m| vs(m, "source") == "manual").unwrap_or(false), "pin": can_post, "delete": manage,
                      // `webhook`: bày đúng luật của `load_for_channel_admin` — tuyến webhook vẫn kiểm lại y hệt.
                      "webhook": manage_members},
        }))
    }

    // ── Tạo / sửa / xóa ─────────────────────────────────────────────────────────────────────
    pub async fn get_or_create_direct(&self, u: &User, other: i64) -> R<Value> {
        if other <= 0 {
            return Err(bad("Chưa chọn người nhận"));
        }
        if other == u.id {
            return Err(bad("Không thể nhắn tin cho chính mình"));
        }
        match self.one("SELECT id, status FROM users WHERE id = ? AND deleted_at IS NULL", &a![other]).await? {
            Some(o) if vs(&o, "status") == "active" => {}
            _ => return Err(not_found("Người nhận không tồn tại hoặc đã ngừng hoạt động")),
        }
        let key = direct_key(u.id, other);
        if let Some(f) = self.one("SELECT id FROM chat_conversations WHERE direct_key = ?", &a![key.clone()]).await? {
            return Ok(json!({"id": vi(&f, "id"), "created": false}));
        }
        let t = now_str();
        let id = self.insert_id("INSERT INTO chat_conversations (kind, direct_key, created_by, created_at, updated_at) VALUES ('direct', ?, ?, ?, ?)", &a![key, u.id, t.clone(), t.clone()]).await?;
        for uid in [u.id, other] {
            self.exec("INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', 0, ?)", &a![id, uid, t.clone()]).await?;
        }
        Ok(json!({"id": id, "created": true}))
    }
    /// Kiểm tra + chuẩn hóa thành viên tự động → (scope, dept, include_sub, roles).
    /// Quyền: org/roles → manage_all; dept → manage_all hoặc quản lý phòng đó.
    async fn norm_auto(&self, u: &User, b: &Value, cur: Option<&Value>) -> R<(Option<String>, Option<i64>, i64, Option<String>)> {
        let curs = |k: &str| cur.map(|c| vs(c, k).to_string()).filter(|s| !s.is_empty());
        let scope = match b.get("auto_scope") {
            Some(v) => v.as_str().filter(|s| !s.is_empty()).map(String::from),
            None => curs("auto_scope"),
        };
        if let Some(s) = &scope {
            if auto_scope_label(s).is_none() {
                return Err(bad("Kiểu thành viên tự động không hợp lệ"));
            }
        }
        let (mut dept, mut inc, mut roles) = (None, 1i64, None);
        match scope.as_deref() {
            Some("dept") => {
                let did = b.get("department_id").and_then(|v| v.as_i64()).or_else(|| cur.and_then(|c| vopt(c, "department_id"))).unwrap_or(0);
                if self.one("SELECT id FROM departments WHERE id = ? AND deleted_at IS NULL", &a![did]).await?.is_none() {
                    return Err(bad("Chưa chọn phòng ban cho kênh"));
                }
                dept = Some(did);
                inc = match jbool(b, "include_subdepts") {
                    Some(v) => v as i64,
                    None => cur.map(|c| vi(c, "include_subdepts")).unwrap_or(1),
                };
            }
            Some("roles") => {
                let raw: Vec<String> = match b.get("auto_roles") {
                    Some(Value::Array(x)) => x.iter().filter_map(|y| y.as_str().map(|s| s.trim().to_string())).collect(),
                    Some(Value::String(s)) => s.split(',').map(|x| x.trim().to_string()).collect(),
                    _ => curs("auto_roles").map(|s| s.split(',').map(String::from).collect()).unwrap_or_default(),
                };
                let mut valid: Vec<String> = vec![];
                for code in raw.into_iter().filter(|s| !s.is_empty()) {
                    if !valid.contains(&code) && self.one("SELECT 1 AS x FROM roles WHERE code = ?", &a![code.clone()]).await?.is_some() {
                        valid.push(code);
                    }
                }
                if valid.is_empty() {
                    return Err(bad("Chưa chọn vai trò cho kênh"));
                }
                roles = Some(valid.join(","));
            }
            _ => {
                if let Some(d) = b.get("department_id").and_then(|v| v.as_i64()) {
                    dept = self.one("SELECT id FROM departments WHERE id = ? AND deleted_at IS NULL", &a![d]).await?.map(|r| vi(&r, "id"));
                }
            }
        }
        let changed = scope != curs("auto_scope") || dept != cur.and_then(|c| vopt(c, "department_id")) || roles != curs("auto_roles") || inc != cur.map(|c| vi(c, "include_subdepts")).unwrap_or(1);
        if scope.is_some() && changed && !Self::can_manage_all(u) {
            let own_dept = scope.as_deref() == Some("dept") && dept.map(|d| u.managed_dept_ids.contains(&d)).unwrap_or(false);
            if !own_dept {
                return Err(forbidden(if scope.as_deref() == Some("dept") {
                    "Chỉ quản trị hệ thống hoặc người quản lý phòng ban mới tạo được kênh tự đồng bộ theo phòng đó"
                } else {
                    "Chỉ quản trị hệ thống mới tạo được kênh toàn cơ quan hoặc theo vai trò"
                }));
            }
        }
        // Kênh riêng tư đang có: đổi phạm vi thành viên tự động sẽ kéo người mới vào đọc toàn bộ lịch sử →
        // chỉ quản trị kênh đang là thành viên mới được đổi (chat.manage_all không đủ).
        if let Some(c) = cur.filter(|c| scope.is_some() && changed && is_private(c)) {
            if !is_channel_admin(self.membership(vi(c, "id"), u.id).await?.as_ref()) {
                return Err(forbidden("Chỉ quản trị kênh mới đổi được thành viên tự động của kênh này"));
            }
        }
        Ok((scope, dept, inc, roles))
    }
    async fn active_user_ids(&self, ids: &Value) -> R<Vec<i64>> {
        let list: Vec<i64> = ids.as_array().map(|x| x.iter().filter_map(|y| y.as_i64()).filter(|n| *n > 0).collect::<HashSet<_>>().into_iter().collect()).unwrap_or_default();
        if list.is_empty() {
            return Ok(vec![]);
        }
        Ok(self
            .all("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))", &a![ids_json(&list)])
            .await?
            .iter()
            .map(|r| vi(r, "id"))
            .collect())
    }
    async fn names_of(&self, ids: &[i64], max: usize) -> String {
        if ids.is_empty() {
            return String::new();
        }
        let n: Vec<String> = self
            .all("SELECT full_name FROM users WHERE id IN (SELECT value FROM json_each(?)) ORDER BY full_name", &a![ids_json(ids)])
            .await
            .unwrap_or_default()
            .iter()
            .map(|r| vs(r, "full_name").to_string())
            .collect();
        if n.len() > max {
            format!("{} và {} người khác", n[..max].join(", "), n.len() - max)
        } else {
            n.join(", ")
        }
    }
    pub async fn create_group(&self, u: &User, b: &Value) -> R<i64> {
        let name = b.get("name").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        if name.is_empty() {
            return Err(bad("Tên nhóm/kênh là bắt buộc"));
        }
        if name.chars().count() > 150 {
            return Err(bad("Tên nhóm/kênh tối đa 150 ký tự"));
        }
        let desc: Option<String> = b.get("description").and_then(|v| v.as_str()).map(|s| s.trim().chars().take(1000).collect::<String>()).filter(|s| !s.is_empty());
        let (scope, dept, inc, roles) = self.norm_auto(u, b, None).await?;
        let color = b
            .get("color")
            .and_then(|v| v.as_str())
            .filter(|c| valid_color(c))
            .map(String::from)
            .unwrap_or_else(|| COLORS[now_str().bytes().map(|x| x as usize).sum::<usize>() % COLORS.len()].to_string());
        let extra: Vec<i64> = self.active_user_ids(b.get("member_ids").unwrap_or(&Value::Null)).await?.into_iter().filter(|i| *i != u.id).collect();
        let t = now_str();
        let id = self
            .insert_id(
                "INSERT INTO chat_conversations (kind, name, description, color, auto_scope, department_id, include_subdepts, auto_roles, admin_only_post, created_by, created_at, updated_at) \
                 VALUES ('group', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                &[
                    Arg::S(name.clone()),
                    Arg::from(desc),
                    Arg::S(color),
                    Arg::from(scope.clone()),
                    Arg::from(dept),
                    Arg::I(inc),
                    Arg::from(roles),
                    Arg::I(jbool(b, "admin_only_post").unwrap_or(false) as i64),
                    Arg::I(u.id),
                    Arg::S(t.clone()),
                    Arg::S(t.clone()),
                ],
            )
            .await?;
        self.exec("INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'admin', 'manual', 0, ?)", &a![id, u.id, t.clone()]).await?;
        for uid in extra {
            self.exec("INSERT OR IGNORE INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', 0, ?)", &a![id, uid, t.clone()]).await?;
        }
        let who = self.user_name(u.id).await;
        let sys = self.post_system(id, &format!("{who} đã tạo {} “{name}”", if scope.is_some() { "kênh" } else { "nhóm" })).await?;
        if let Some(c) = self.get_conv(id).await? {
            self.sync_auto(&c).await?;
        }
        self.exec("UPDATE chat_members SET last_read_id = ? WHERE conversation_id = ?", &a![sys, id]).await?;
        // Nhật ký + sự kiện conversation.update do handler `conv_create` ghi.
        Ok(id)
    }
    pub async fn update_group(&self, u: &User, cid: i64, b: &Value) -> R<Value> {
        let c = self.load_for_manage(u, cid).await?;
        let who = self.user_name(u.id).await;
        let mut new_name: Option<String> = None;
        if let Some(v) = b.get("name") {
            let name = v.as_str().unwrap_or("").trim().to_string();
            if name.is_empty() {
                return Err(bad("Tên nhóm/kênh là bắt buộc"));
            }
            if name.chars().count() > 150 {
                return Err(bad("Tên nhóm/kênh tối đa 150 ký tự"));
            }
            if name != vs(&c, "name") {
                new_name = Some(name);
            }
        }
        // Kiểm quyền/chuẩn hóa thành viên tự động TRƯỚC khi ghi bất cứ gì (như Node: bị từ chối thì không đổi gì).
        let auto = if ["auto_scope", "department_id", "include_subdepts", "auto_roles"].iter().any(|k| b.get(*k).is_some()) { Some(self.norm_auto(u, b, Some(&c)).await?) } else { None };
        if let Some(name) = &new_name {
            self.exec("UPDATE chat_conversations SET name = ? WHERE id = ?", &a![name.clone(), cid]).await?;
        }
        if let Some(v) = b.get("description") {
            let d: String = v.as_str().unwrap_or("").trim().chars().take(1000).collect();
            self.exec("UPDATE chat_conversations SET description = NULLIF(?, '') WHERE id = ?", &a![d, cid]).await?;
        }
        if let Some(col) = b.get("color").and_then(|v| v.as_str()).filter(|c| valid_color(c)) {
            self.exec("UPDATE chat_conversations SET color = ? WHERE id = ?", &a![col, cid]).await?;
        }
        if let Some(v) = jbool(b, "admin_only_post") {
            self.exec("UPDATE chat_conversations SET admin_only_post = ? WHERE id = ?", &a![v as i64, cid]).await?;
        }
        if let Some((scope, dept, inc, roles)) = auto {
            self.exec(
                "UPDATE chat_conversations SET auto_scope = ?, department_id = ?, include_subdepts = ?, auto_roles = ? WHERE id = ?",
                &[Arg::from(scope.clone()), Arg::from(dept), Arg::I(inc), Arg::from(roles), Arg::I(cid)],
            )
            .await?;
            if scope.as_deref().unwrap_or("") != vs(&c, "auto_scope") {
                // Đổi/bỏ chế độ tự động: thành viên tự động cũ chuyển theo chế độ mới (bỏ tự động → giữ dạng thủ công).
                self.exec("UPDATE chat_members SET source = ? WHERE conversation_id = ? AND source <> 'manual'", &a![scope.unwrap_or_else(|| "manual".into()), cid]).await?;
            }
        }
        self.exec("UPDATE chat_conversations SET updated_at = ? WHERE id = ?", &a![now_str(), cid]).await?;
        if let Some(n) = new_name {
            self.post_system(cid, &format!("{who} đã đổi tên thành “{n}”")).await?;
        }
        if let Some(fresh) = self.get_conv(cid).await? {
            self.sync_auto(&fresh).await?;
        }
        self.detail(u, cid).await
    }
    pub async fn add_members(&self, u: &User, cid: i64, ids: &Value) -> R<Value> {
        let c = self.get_conv(cid).await?.ok_or_else(|| not_found("Không tìm thấy hội thoại"))?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Không thể thêm thành viên vào hội thoại cá nhân — hãy tạo nhóm mới"));
        }
        let mb = self.membership(cid, u.id).await?;
        // Kênh riêng tư: chat.manage_all KHÔNG đủ — người ngoài kênh không được tự thêm mình/người khác vào để đọc lịch sử.
        let manage = can_manage_members(&c, mb.as_ref(), Self::can_manage_all(u));
        if !manage && !(mb.is_some() && vs(&c, "auto_scope").is_empty() && vi(&c, "admin_only_post") == 0) {
            return Err(forbidden("Chỉ quản trị kênh mới thêm được thành viên"));
        }
        let parent = self.one("SELECT parent_id FROM rs_chat_topics WHERE conversation_id = ?", &a![cid]).await.ok().flatten();
        let mut add = vec![];
        for id in self.active_user_ids(ids).await? {
            if let Some(p) = &parent {
                if self.membership(vi(p, "parent_id"), id).await?.is_none() {
                    return Err(bad("Chủ đề con chỉ nhận thành viên của nhóm cha"));
                }
            }
            if self.membership(cid, id).await?.is_none() {
                add.push(id);
            }
        }
        if add.is_empty() {
            return Err(bad("Không có thành viên mới để thêm"));
        }
        let t = now_str();
        for uid in &add {
            self.exec(
                "INSERT INTO chat_members (conversation_id, user_id, role, source, last_read_id, joined_at) VALUES (?, ?, 'member', 'manual', ?, ?)",
                &a![cid, *uid, vi(&c, "last_message_id"), t.clone()],
            )
            .await?;
        }
        let who = self.user_name(u.id).await;
        let sys = self.post_system(cid, &format!("{who} đã thêm {} vào nhóm", self.names_of(&add, 5).await)).await?;
        self.exec("UPDATE chat_members SET last_read_id = ? WHERE conversation_id = ? AND user_id IN (SELECT value FROM json_each(?))", &a![sys, cid, ids_json(&add)]).await?;
        self.detail(u, cid).await
    }
    pub async fn remove_member(&self, u: &User, cid: i64, uid: i64) -> R<Value> {
        if uid == u.id {
            return self.leave(u, cid).await;
        }
        self.load_for_manage(u, cid).await?;
        let target = self.membership(cid, uid).await?.ok_or_else(|| not_found("Người này không phải thành viên"))?;
        if vs(&target, "source") != "manual" {
            let src = vs(&target, "source");
            return Err(bad(format!("Thành viên được đồng bộ tự động ({}) — điều chỉnh phạm vi kênh hoặc phòng ban của người đó", auto_scope_label(src).unwrap_or(src))));
        }
        self.exec("DELETE FROM chat_members WHERE conversation_id = ? AND user_id = ?", &a![cid, uid]).await?;
        if vs(&target, "role") == "admin" {
            self.ensure_admin(cid).await?;
        }
        let (who, tn) = (self.user_name(u.id).await, self.user_name(uid).await);
        self.post_system(cid, &format!("{who} đã mời {tn} ra khỏi nhóm")).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn leave(&self, u: &User, cid: i64) -> R<Value> {
        let (c, mb) = self.load_for_member(u, cid).await?;
        if vs(&c, "kind") != "group" {
            return Err(bad("Không thể rời hội thoại cá nhân"));
        }
        if vs(&mb, "source") != "manual" {
            return Err(bad("Bạn là thành viên tự động của kênh này (theo cơ quan/phòng ban/vai trò) nên không thể rời — có thể tắt thông báo"));
        }
        self.exec("DELETE FROM chat_members WHERE conversation_id = ? AND user_id = ?", &a![cid, u.id]).await?;
        if self.member_ids(cid).await?.is_empty() {
            let t = now_str();
            self.exec("UPDATE chat_conversations SET deleted_at = ?, updated_at = ? WHERE id = ?", &a![t.clone(), t, cid]).await?;
        } else {
            if vs(&mb, "role") == "admin" {
                self.ensure_admin(cid).await?;
            }
            let who = self.user_name(u.id).await;
            self.post_system(cid, &format!("{who} đã rời nhóm")).await?;
        }
        Ok(json!({"ok": true}))
    }
    pub async fn set_role(&self, u: &User, cid: i64, uid: i64, role: &str) -> R<Value> {
        if role != "admin" && role != "member" {
            return Err(bad("Vai trò không hợp lệ"));
        }
        self.load_for_manage(u, cid).await?;
        let target = self.membership(cid, uid).await?.ok_or_else(|| not_found("Người này không phải thành viên"))?;
        if vs(&target, "role") == role {
            return self.detail(u, cid).await;
        }
        if role == "member" && self.val("SELECT COUNT(*) FROM chat_members WHERE conversation_id = ? AND role = 'admin'", &a![cid]).await? <= 1 && !Self::can_manage_all(u) {
            return Err(bad("Kênh cần ít nhất một quản trị — hãy chỉ định người khác trước"));
        }
        self.exec("UPDATE chat_members SET role = ? WHERE conversation_id = ? AND user_id = ?", &a![role, cid, uid]).await?;
        let (who, tn) = (self.user_name(u.id).await, self.user_name(uid).await);
        let text = if role == "admin" { format!("{who} đã chỉ định {tn} làm quản trị kênh") } else { format!("{who} đã bỏ quyền quản trị kênh của {tn}") };
        self.post_system(cid, &text).await?;
        self.detail(u, cid).await
    }
    pub async fn delete_group(&self, u: &User, cid: i64) -> R<Value> {
        self.load_for_manage(u, cid).await?;
        let t = now_str();
        self.exec("UPDATE chat_conversations SET deleted_at = ?, updated_at = ? WHERE id = ?", &a![t.clone(), t, cid]).await?;
        Ok(json!({"ok": true}))
    }
    pub async fn set_member_flag(&self, u: &User, cid: i64, field: &str, value: bool) -> R<Value> {
        self.load_for_member(u, cid).await?;
        let sql = if field == "muted" { "UPDATE chat_members SET muted = ? WHERE conversation_id = ? AND user_id = ?" } else { "UPDATE chat_members SET pinned = ? WHERE conversation_id = ? AND user_id = ?" };
        self.exec(sql, &a![value as i64, cid, u.id]).await?;
        Ok(json!({"ok": true}))
    }

    // ── Tìm kiếm + quản trị ─────────────────────────────────────────────────────────────────
    pub async fn search_messages(&self, u: &User, q: &str, conv: Option<i64>, limit: i64) -> R<Value> {
        let term = unaccent(q.trim());
        if term.chars().count() < 2 {
            return Ok(json!([]));
        }
        if let Some(c) = conv {
            self.load_for_member(u, c).await?;
        }
        let mut args = a![u.id, format!("%{}%", esc_like(&term))];
        let cond = if let Some(c) = conv {
            args.push(Arg::I(c));
            "AND m.conversation_id = ?"
        } else {
            ""
        };
        args.push(Arg::I(limit.clamp(1, 200)));
        let rows = self
            .all(
                &format!(
                    "SELECT m.id, m.conversation_id, m.user_id, substr(m.body, 1, 400) AS body, m.created_at, u.full_name AS user_name, u.avatar_color, c.kind, c.name, m.bot_name, m.thread_root_id \
                     FROM chat_messages m JOIN chat_members mb ON mb.conversation_id = m.conversation_id AND mb.user_id = ? \
                     JOIN chat_conversations c ON c.id = m.conversation_id AND c.deleted_at IS NULL LEFT JOIN users u ON u.id = m.user_id \
                     WHERE m.kind IN ('text','bot','poll') AND m.recalled_at IS NULL AND m.deleted_at IS NULL AND m.search_text LIKE ? ESCAPE '\\' {cond} ORDER BY m.id DESC LIMIT ?"
                ),
                &args,
            )
            .await?;
        let dids: Vec<i64> = rows.iter().filter(|r| vs(r, "kind") == "direct").map(|r| vi(r, "conversation_id")).collect::<HashSet<_>>().into_iter().collect();
        let partners = self.partners_of(&dids, u.id).await?;
        Ok(json!(rows
            .into_iter()
            .map(|mut r| {
                let cid = vi(&r, "conversation_id");
                let cname = if vs(&r, "kind") == "direct" {
                    partners.get(&cid).map(|p| vs(p, "full_name").to_string()).unwrap_or_else(|| "Hội thoại cá nhân".into())
                } else {
                    vs(&r, "name").to_string()
                };
                if vs(&r, "user_name").is_empty() {
                    let bn = r["bot_name"].clone();
                    r["user_name"] = bn;
                }
                r["conversation_name"] = json!(cname);
                r
            })
            .collect::<Vec<_>>()))
    }
    pub async fn admin_channels(&self, u: &User) -> R<Value> {
        if !Self::can_manage_all(u) {
            return Err(forbidden("bạn không có quyền dùng chức năng này"));
        }
        let rows = self
            .all(
                "SELECT c.id, c.name, c.description, c.color, c.auto_scope, c.auto_roles, c.department_id, c.admin_only_post, c.created_at, c.last_message_at, c.created_by, \
                 cu.full_name AS created_by_name, d.name AS department_name, \
                 (SELECT COUNT(*) FROM chat_members x WHERE x.conversation_id = c.id) AS member_count, \
                 (SELECT group_concat(uu.full_name, ', ') FROM chat_members x JOIN users uu ON uu.id = x.user_id WHERE x.conversation_id = c.id AND x.role = 'admin') AS admin_names, \
                 EXISTS (SELECT 1 FROM chat_members x WHERE x.conversation_id = c.id AND x.user_id = ?) AS is_member \
                 FROM chat_conversations c LEFT JOIN users cu ON cu.id = c.created_by LEFT JOIN departments d ON d.id = c.department_id \
                 WHERE c.kind = 'group' AND c.deleted_at IS NULL ORDER BY c.name COLLATE NOCASE",
                &a![u.id],
            )
            .await?;
        let direct = self.val("SELECT COUNT(*) FROM chat_conversations WHERE kind = 'direct' AND deleted_at IS NULL AND last_message_id IS NOT NULL", &[]).await?;
        let items: Vec<Value> = rows
            .into_iter()
            .map(|mut r| {
                let sc = vs(&r, "auto_scope").to_string();
                let (aop, mem) = (vi(&r, "admin_only_post") != 0, vi(&r, "is_member") != 0);
                r["admin_only_post"] = json!(aop);
                r["is_member"] = json!(mem);
                r["auto_scope_label"] = json!(auto_scope_label(&sc));
                r
            })
            .collect();
        Ok(json!({"items": items, "direct_count": direct}))
    }
}

impl ChatService {
    /// Sau thao tác quản trị: ghi nhật ký, báo thành viên còn lại / bị loại, phát tin hệ thống mới nhất.
    async fn after_change(&self, u: &User, cid: i64, before: Vec<i64>, action: &str, label: &str) {
        let after = self.member_ids(cid).await.unwrap_or_default();
        let conv = self.get_conv(cid).await.ok().flatten();
        let name = conv.as_ref().map(|c| vs(c, "name").to_string()).unwrap_or_default();
        self.audit(u.id, action, "chat_conversation", Some(cid), format!("{label}: {name}")).await;
        let gone: Vec<i64> = before.iter().copied().filter(|i| conv.is_none() || !after.contains(i)).collect();
        self.push(&gone, "conversation.removed", json!({"conversation_id": cid}));
        if let Some(c) = conv {
            self.push(&after, "conversation.update", json!({"conversation_id": cid}));
            if let Some(last) = vopt(&c, "last_message_id") {
                self.push_message(cid, "message.new", last).await;
            }
        }
    }
}

/// Lỗi có kèm chi tiết theo trường (giống `validate` của Node: `{error, details:{field: msg}}`).
/// `Debug` để test `.unwrap()` vẫn biên dịch; `From<ApiErr>` để `?` trên các truy vấn R tự chuyển.
#[derive(Debug)]
pub enum CErr {
    Plain(axum::http::StatusCode, String),
    Field(String, String),
}
impl From<crate::meetings::ApiErr> for CErr {
    fn from(e: crate::meetings::ApiErr) -> Self {
        CErr::Plain(e.0, e.1)
    }
}

mod extra;
mod tools;

// ── Chặn theo trạng thái tài khoản (như Node `requireAuth`; `AuthUser` chung chưa kiểm) ───────
impl ChatService {
    /// Lý do chặn: khách không được cấp `chat`, tài khoản hết hạn, chưa đổi mật khẩu, chưa bật 2FA bắt buộc.
    async fn account_block(&self, uid: i64) -> R<Option<&'static str>> {
        let Some(a) = self.one("SELECT * FROM users WHERE id = ?", &a![uid]).await? else { return Ok(Some("Tài khoản không tồn tại")) };
        if vs(&a, "account_type") == "guest" && !vs(&a, "allowed_modules").split(|c: char| !c.is_ascii_alphanumeric() && c != '_').any(|m| m == "chat") {
            return Ok(Some("Tài khoản khách không được dùng chức năng này"));
        }
        let expires = vs(&a, "expires_at");
        if expires.len() >= 10 && expires[..10] < now_str()[..10] {
            return Ok(Some("Tài khoản đã hết hạn"));
        }
        if vi(&a, "must_change_password") != 0 {
            return Ok(Some("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống"));
        }
        if vs(&a, "account_type") != "service" && vi(&a, "totp_enabled") == 0 {
            let required: Vec<String> = self
                .one("SELECT value FROM settings WHERE key = 'security.require_2fa_roles'", &[])
                .await
                .ok()
                .flatten()
                .and_then(|r| serde_json::from_str(vs(&r, "value")).ok())
                .unwrap_or_default();
            if !required.is_empty() {
                let roles = self.all("SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?", &a![uid]).await?;
                if roles.iter().any(|r| required.iter().any(|x| x == vs(r, "code"))) {
                    return Ok(Some("Vai trò của bạn bắt buộc bật xác thực hai lớp trước khi sử dụng hệ thống"));
                }
            }
        }
        Ok(None)
    }
}
async fn account_gate(req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let who = req.extensions().get::<User>().map(|u| u.id);
    let svc = req.extensions().get::<ChatService>().cloned();
    if let (Some(uid), Some(s)) = (who, svc) {
        match s.account_block(uid).await {
            Ok(None) => {}
            Ok(Some(msg)) => return into_resp(forbidden(msg)),
            Err(e) => return into_resp(e),
        }
    }
    next.run(req).await
}

// ── Entity per-object ────────────────────────────────────────────────────────────────────────
/// `chat_conversation`: CHỈ thành viên xem; admin hệ thống KHÔNG vượt quyền; không bình luận/đính kèm.
pub struct ChatConversationEntity(pub ChatService);
#[async_trait]
impl EntityAccess for ChatConversationEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        self.0.is_member(user.id, id).await
    }
    async fn can_comment(&self, _user: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}
/// `chat_message`: tệp đính kèm tin chỉ thành viên hội thoại tải được.
pub struct ChatMessageEntity(pub ChatService);
#[async_trait]
impl EntityAccess for ChatMessageEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        self.0.can_view_message(user.id, id).await
    }
    async fn can_comment(&self, _user: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}

/// Seed quyền (idempotent). roleDefaults của Node: mọi vai trò đều rỗng → không cấp mặc định.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'chat', 'Quản lý mọi kênh tin nhắn (danh sách kênh, thành viên — không đọc nội dung tin nhắn)')")
        .bind(PERM_MANAGE_ALL)
        .execute(db)
        .await?;
    Ok(())
}

// ── HTTP ─────────────────────────────────────────────────────────────────────────────────────
type Svc = Extension<ChatService>;
fn j(r: R<Value>) -> Out {
    r.map(|v| Json(v).into_response()).map_err(into_resp)
}

/// `GET /api/chat/presence?ids=1,2,3` — trong những người này, ai đang MỞ trang.
///
/// Chỉ trả về id, không kèm tên hay phòng ban: người gọi đã biết mình hỏi ai. Giới hạn 300 id mỗi
/// lượt như bản Node, để một yêu cầu không biến thành bản đồ "ai đang ngồi máy" của cả cơ quan.
async fn presence(Extension(s): Svc, AuthUser(_u): AuthUser, Query(q): Query<PresenceQ>) -> Out {
    let ids: Vec<i64> = q
        .ids
        .unwrap_or_default()
        .split(',')
        .filter_map(|x| x.trim().parse::<i64>().ok())
        .filter(|x| *x > 0)
        .take(300)
        .collect();
    let truc_tuyen = s.bridge.node_online().await;
    j(Ok(json!({ "online": ids.into_iter().filter(|x| truc_tuyen.contains(x)).collect::<Vec<_>>() })))
}

#[derive(serde::Deserialize)]
struct PresenceQ {
    ids: Option<String>,
}

async fn unread(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.unread_summary(u.id).await)
}
async fn search(Extension(s): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    j(s.search_messages(&u, q.get("q").map(String::as_str).unwrap_or(""), None, q.get("limit").and_then(|v| v.parse().ok()).unwrap_or(50)).await)
}
async fn admin_channels(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.admin_channels(&u).await)
}
async fn conv_list(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.list_conversations(&u).await)
}
async fn conv_create(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let id = s.create_group(&u, &b).await.map_err(into_resp)?;
    let members = s.member_ids(id).await.map_err(into_resp)?;
    let name = s.get_conv(id).await.map_err(into_resp)?.map(|c| vs(&c, "name").to_string()).unwrap_or_default();
    s.audit(u.id, "chat.channel.create", "chat_conversation", Some(id), format!("Tạo nhóm/kênh tin nhắn: {name} ({} thành viên)", members.len())).await;
    s.push(&members, "conversation.update", json!({"conversation_id": id}));
    j(s.detail(&u, id).await)
}
async fn direct(Extension(s): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.get_or_create_direct(&u, b.get("user_id").and_then(|v| v.as_i64()).unwrap_or(0)).await)
}
async fn conv_detail(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.detail(&u, id).await)
}
async fn conv_update(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let before = s.member_ids(id).await.map_err(into_resp)?;
    let out = s.update_group(&u, id, &b).await.map_err(into_resp)?;
    s.after_change(&u, id, before, "chat.channel.update", "Cập nhật kênh tin nhắn").await;
    j(Ok(out))
}
async fn conv_delete(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let before = s.member_ids(id).await.map_err(into_resp)?;
    let name = s.get_conv(id).await.map_err(into_resp)?.map(|c| vs(&c, "name").to_string()).unwrap_or_default();
    let out = s.delete_group(&u, id).await.map_err(into_resp)?;
    s.audit(u.id, "chat.channel.delete", "chat_conversation", Some(id), format!("Xóa kênh tin nhắn: {name}")).await;
    s.push(&before, "conversation.removed", json!({"conversation_id": id}));
    j(Ok(out))
}
async fn msg_list(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    j(s.list_messages(&u, id, &q).await)
}
async fn msg_send(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.send_message(&u, id, &b).await)
}
async fn conv_read(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let out = s.mark_read(&u, id, b.get("message_id").and_then(|v| v.as_i64())).await.map_err(into_resp)?;
    // Nhóm lớn: sự kiện "đã xem" chỉ gửi cho chính người đọc (giảm tải SSE)
    let members = s.member_ids(id).await.map_err(into_resp)?;
    let to = if members.len() > 50 { vec![u.id] } else { members };
    s.push(&to, "read", json!({"conversation_id": id, "user_id": u.id, "last_read_id": out["last_read_id"]}));
    j(Ok(out))
}
async fn conv_typing(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    s.load_for_member(&u, id).await.map_err(into_resp)?;
    if extra::hit(format!("typing:{}:{id}", u.id), 1, std::time::Duration::from_millis(1500)) {
        let others: Vec<i64> = s.member_ids(id).await.map_err(into_resp)?.into_iter().filter(|i| *i != u.id).collect();
        let name = s.user_name(u.id).await;
        s.push(&others, "typing", json!({"conversation_id": id, "user_id": u.id, "full_name": name}));
    }
    ok(json!({"ok": true}))
}
async fn conv_pin(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.set_member_flag(&u, id, "pinned", jbool(&b, "pinned").unwrap_or(false)).await)
}
async fn conv_mute(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.set_member_flag(&u, id, "muted", jbool(&b, "muted").unwrap_or(false)).await)
}
async fn conv_pins(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.pinned_messages(&u, id).await)
}
async fn conv_files(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    j(s.conversation_files(&u, id).await)
}
async fn conv_search(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    j(s.search_messages(&u, q.get("q").map(String::as_str).unwrap_or(""), Some(id), q.get("limit").and_then(|v| v.parse().ok()).unwrap_or(100)).await)
}
async fn members_add(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    match b.get("user_ids").and_then(|v| v.as_array()) {
        Some(x) if !x.is_empty() => {
            let before = s.member_ids(id).await.map_err(into_resp)?;
            let out = s.add_members(&u, id, &b["user_ids"]).await.map_err(into_resp)?;
            s.after_change(&u, id, before, "chat.member.add", "Thêm thành viên").await;
            j(Ok(out))
        }
        _ => Err(into_resp(bad("Chưa chọn thành viên"))),
    }
}
async fn conv_leave(Extension(s): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let before = s.member_ids(id).await.map_err(into_resp)?;
    let out = s.leave(&u, id).await.map_err(into_resp)?;
    s.after_change(&u, id, before, "chat.member.leave", "Rời nhóm").await;
    j(Ok(out))
}
async fn member_role(Extension(s): Svc, AuthUser(u): AuthUser, Path((id, uid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let before = s.member_ids(id).await.map_err(into_resp)?;
    let out = s.set_role(&u, id, uid, b.get("role").and_then(|v| v.as_str()).unwrap_or("")).await.map_err(into_resp)?;
    s.after_change(&u, id, before, "chat.member.role", "Đổi quản trị kênh").await;
    j(Ok(out))
}
async fn member_remove(Extension(s): Svc, AuthUser(u): AuthUser, Path((id, uid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let before = s.member_ids(id).await.map_err(into_resp)?;
    let out = s.remove_member(&u, id, uid).await.map_err(into_resp)?;
    s.after_change(&u, id, before, "chat.member.remove", "Xóa thành viên").await;
    j(Ok(out))
}
async fn msg_edit(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.edit_message(&u, mid, b.get("body").and_then(|v| v.as_str()).unwrap_or("")).await)
}
async fn msg_get(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>) -> Out {
    s.load_member_message(&u, mid).await.map_err(into_resp)?;
    j(s.msg_or_404(mid, Some(u.id)).await)
}
async fn msg_locate(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>) -> Out {
    j(s.locate(&u, mid).await)
}
async fn msg_thread(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>) -> Out {
    j(s.thread_messages(&u, mid).await)
}
async fn msg_recall(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.recall_message(&u, mid).await)
}
async fn msg_card_confirm(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    j(s.confirm_card(&u, mid).await)
}
async fn msg_react(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.toggle_reaction(&u, mid, b.get("emoji").and_then(|v| v.as_str()).unwrap_or("")).await)
}
async fn msg_pin(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    j(s.pin_message(&u, mid, jbool(&b, "pinned").unwrap_or(false)).await)
}
async fn msg_save(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let want = match jbool(&b, "saved") {
        Some(v) => v,
        None => s.val("SELECT COUNT(*) FROM chat_saved WHERE user_id = ? AND message_id = ?", &a![u.id, mid]).await.map_err(into_resp)? == 0,
    };
    j(s.save_message(&u, mid, want).await)
}
async fn msg_forward(Extension(s): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let sent = s.forward(&u, mid, &b).await.map_err(into_resp)?;
    for (cid, id) in &sent {
        s.push_message(*cid, "message.new", *id).await;
        s.after_send(&u, *cid, *id, &[], None).await;
    }
    ok(json!({"ok": true, "items": sent.iter().map(|(c, m)| json!({"conversation_id": c, "message_id": m})).collect::<Vec<_>>()}))
}
async fn saved_list(Extension(s): Svc, AuthUser(u): AuthUser) -> Out {
    j(s.saved_messages(&u).await)
}

pub fn routes<S: Clone + Send + Sync + 'static>() -> Router<S> {
    tools::routes(extra::routes(Router::new()))
        // Route tĩnh TRƯỚC route có tham số `{id}` (bẫy 405 → không rơi proxy).
        .route("/api/chat/unread", get(unread))
        .route("/api/chat/presence", get(presence))
        .route("/api/chat/search", get(search))
        .route("/api/chat/saved", get(saved_list))
        .route("/api/chat/admin/channels", get(admin_channels))
        .route("/api/chat/direct", post(direct))
        .route("/api/chat/conversations", get(conv_list).post(conv_create))
        .route("/api/chat/conversations/{id}", get(conv_detail).put(conv_update).delete(conv_delete))
        .route("/api/chat/conversations/{id}/messages", get(msg_list).post(msg_send))
        .route("/api/chat/conversations/{id}/read", post(conv_read))
        .route("/api/chat/conversations/{id}/typing", post(conv_typing))
        .route("/api/chat/conversations/{id}/pin", post(conv_pin))
        .route("/api/chat/conversations/{id}/mute", post(conv_mute))
        .route("/api/chat/conversations/{id}/pins", get(conv_pins))
        .route("/api/chat/conversations/{id}/files", get(conv_files))
        .route("/api/chat/conversations/{id}/search", get(conv_search))
        .route("/api/chat/conversations/{id}/members", post(members_add))
        .route("/api/chat/conversations/{id}/leave", post(conv_leave))
        .route("/api/chat/conversations/{id}/members/{uid}", put(member_role).delete(member_remove))
        .route("/api/chat/messages/{mid}", get(msg_get).put(msg_edit))
        .route("/api/chat/messages/{mid}/locate", get(msg_locate))
        .route("/api/chat/messages/{mid}/thread", get(msg_thread))
        .route("/api/chat/messages/{mid}/recall", post(msg_recall))
        .route("/api/chat/messages/{mid}/react", post(msg_react))
        .route("/api/chat/messages/{mid}/card-confirm", post(msg_card_confirm))
        .route("/api/chat/messages/{mid}/pin", post(msg_pin))
        .route("/api/chat/messages/{mid}/save", post(msg_save))
        .route("/api/chat/messages/{mid}/forward", post(msg_forward))
        .route_layer(axum::middleware::from_fn(account_gate))
}

pub fn routes_with<S: Clone + Send + Sync + 'static>(svc: ChatService) -> Router<S> {
    routes().layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mentions() {
        assert_eq!(mention_names("chào @An.Nguyen. và @bao_1"), vec!["an.nguyen", "an.nguyen.", "bao_1"]);
        assert!(mention_names("mail a@b.com").is_empty());
    }
    #[test]
    fn bodies() {
        assert_eq!(clean_body("\r\n\n  xin chào  \n").unwrap(), "  xin chào");
        assert!(clean_body(&"a".repeat(5001)).is_err());
        assert_eq!(snippet("a   b\n c", 200), "a b c");
        assert_eq!(snippet(&"x".repeat(10), 5), "xxxx…");
    }
    #[test]
    fn keys() {
        assert_eq!(direct_key(9, 3), "3:9");
        assert!(valid_color("#1d64d8") && !valid_color("red") && !valid_color("#12345"));
        assert_eq!(esc_like("50%_a\\"), "50\\%\\_a\\\\");
        assert_eq!(parse_id_list(",3,15,x,-1,"), vec![3, 15]);
    }
    fn user(id: i64, admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: if admin { vec!["*".to_string()] } else { vec![] }, is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }
    async fn mem() -> ChatService {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::raw_sql(include_str!("../../platform-core/migrations/0001_node_core.sql")).execute(&db).await.unwrap();
        sqlx::raw_sql(include_str!("../../platform-core/migrations/0016_chat.sql")).execute(&db).await.unwrap();
        for (id, un, name) in [(1, "admin", "Quản trị"), (2, "an", "An"), (3, "binh", "Bình"), (4, "chi", "Chi")] {
            sqlx::query("INSERT INTO users (id, username, full_name, status) VALUES (?, ?, ?, 'active')").bind(id as i64).bind(un).bind(name).execute(&db).await.unwrap();
        }
        ChatService::new(db)
    }
    #[tokio::test]
    async fn only_members_read_and_admin_cannot_override() {
        let s = mem().await;
        let (an, binh, chi, admin) = (user(2, false), user(3, false), user(4, false), user(1, true));
        let g = s.create_group(&an, &json!({"name": "Nhóm A", "member_ids": [3]})).await.unwrap();
        s.send_message(&an, g, &json!({"body": "Chào @binh"})).await.unwrap();
        // người ngoài nhóm và cả admin hệ thống KHÔNG đọc/gửi được (per-object)
        for u in [&chi, &admin] {
            assert_eq!(s.list_messages(u, g, &HashMap::new()).await.unwrap_err().0, axum::http::StatusCode::FORBIDDEN);
            assert!(s.send_message(u, g, &json!({"body": "x"})).await.is_err());
            assert!(!s.is_member(u.id, g).await);
        }
        let l = s.list_messages(&binh, g, &HashMap::new()).await.unwrap();
        assert_eq!(l["items"].as_array().unwrap().len(), 2); // tin hệ thống + tin gửi
        // chưa đọc: Bình có 1 (tin của An); An (người gửi) 0
        assert_eq!(s.unread_summary(3).await.unwrap()["unread"], 1);
        assert_eq!(s.unread_summary(2).await.unwrap()["unread"], 0);
        s.mark_read(&binh, g, None).await.unwrap();
        assert_eq!(s.unread_summary(3).await.unwrap()["unread"], 0);
        // @nhắc ghi vào mentions
        let m = &l["items"][1];
        assert_eq!(m["mentions"], json!([3]));
    }
    #[tokio::test]
    async fn edit_recall_react_pin_rules() {
        let s = mem().await;
        let (an, binh) = (user(2, false), user(3, false));
        let g = s.create_group(&an, &json!({"name": "G", "member_ids": [3]})).await.unwrap();
        let m = s.send_message(&an, g, &json!({"body": "Tiếng Việt có dấu"})).await.unwrap();
        let mid = vi(&m, "id");
        assert!(s.edit_message(&binh, mid, "sửa").await.is_err()); // chỉ sửa tin của mình
        assert_eq!(s.edit_message(&an, mid, "đã sửa").await.unwrap()["edited"], true);
        assert_eq!(s.search_messages(&binh, "da sua", None, 10).await.unwrap().as_array().unwrap().len(), 1); // tìm không dấu
        assert_eq!(s.toggle_reaction(&binh, mid, "👍").await.unwrap()["reactions"][0]["count"], 1);
        assert!(s.toggle_reaction(&binh, mid, "🤮").await.is_err());
        assert_eq!(s.pin_message(&an, mid, true).await.unwrap()["pinned"], true);
        let r = s.recall_message(&an, mid).await.unwrap();
        assert!(r["body"].is_null() && r["recalled"] == true && r["pinned"] == false && r["reactions"].as_array().unwrap().is_empty());
        assert!(s.search_messages(&binh, "da sua", None, 10).await.unwrap().as_array().unwrap().is_empty());
        assert!(s.edit_message(&an, mid, "x").await.is_err()); // đã thu hồi
    }
    #[tokio::test]
    async fn direct_threads_and_channel_rules() {
        let s = mem().await;
        let (an, binh, chi) = (user(2, false), user(3, false), user(4, false));
        let d = s.get_or_create_direct(&an, 3).await.unwrap();
        assert_eq!(s.get_or_create_direct(&binh, 2).await.unwrap()["id"], d["id"]);
        assert!(s.get_or_create_direct(&an, 2).await.is_err());
        let did = vi(&d, "id");
        let root = s.send_message(&an, did, &json!({"body": "gốc"})).await.unwrap();
        let rid = vi(&root, "id");
        s.send_message(&binh, did, &json!({"body": "trả lời luồng", "thread_root_id": rid})).await.unwrap();
        let main = s.list_messages(&an, did, &HashMap::new()).await.unwrap();
        assert_eq!(main["items"].as_array().unwrap().len(), 1); // tin trong luồng không hiện ở dòng chính
        assert_eq!(s.thread_messages(&an, rid).await.unwrap()["items"].as_array().unwrap().len(), 1);
        assert_eq!(s.unread_summary(2).await.unwrap()["unread"], 0); // luồng không tính chưa đọc
        // kênh chỉ quản trị đăng
        let g = s.create_group(&an, &json!({"name": "TB", "member_ids": [3, 4], "admin_only_post": true})).await.unwrap();
        assert!(s.send_message(&chi, g, &json!({"body": "x"})).await.is_err());
        assert!(s.send_message(&an, g, &json!({"body": "thông báo"})).await.is_ok());
        // chuyển tiếp: phải là thành viên cả nguồn lẫn đích
        let fm = s.send_message(&an, did, &json!({"body": "bí mật"})).await.unwrap();
        assert!(s.forward(&chi, vi(&fm, "id"), &json!({"conversation_ids": [g]})).await.is_err()); // Chi không thấy tin nguồn
        assert!(s.forward(&an, vi(&fm, "id"), &json!({"conversation_ids": [g]})).await.is_ok());
        // tạo kênh toàn cơ quan cần chat.manage_all
        assert!(s.create_group(&an, &json!({"name": "Cả cơ quan", "auto_scope": "org"})).await.is_err());
        // rời nhóm: nhóm còn lại tự chọn quản trị mới
        s.leave(&an, g).await.unwrap();
        assert!(s.detail(&binh, g).await.unwrap()["members"].as_array().unwrap().iter().any(|m| m["role"] == "admin"));
    }
    #[test]
    fn private_channel_member_management() {
        let (closed, dept, roles, org) = (json!({"auto_scope": null}), json!({"auto_scope": "dept"}), json!({"auto_scope": "roles"}), json!({"auto_scope": "org"}));
        let (owner, member) = (json!({"role": "admin"}), json!({"role": "member"}));
        for c in [&closed, &dept, &roles] {
            assert!(is_private(c));
            assert!(!can_manage_members(c, None, true)); // manage_all ngoài kênh: KHÔNG
            assert!(!can_manage_members(c, Some(&member), true)); // manage_all là thành viên thường: KHÔNG
            assert!(can_manage_members(c, Some(&owner), false)); // quản trị kênh: được
        }
        assert!(!is_private(&org));
        assert!(can_manage_members(&org, None, true)); // kênh toàn cơ quan giữ hành vi cũ
        assert!(!can_manage_members(&org, None, false) && !can_manage_members(&org, Some(&member), false));
        assert!(is_channel_admin(Some(&owner)) && !is_channel_admin(Some(&member)) && !is_channel_admin(None));
    }
    #[tokio::test]
    async fn manage_all_cannot_enter_private_channel() {
        let s = mem().await;
        extra_schema(&s).await;
        let (an, binh, admin) = (user(2, false), user(3, false), user(1, true));
        let g = s.create_group(&an, &json!({"name": "Nhóm kín", "member_ids": [3]})).await.unwrap();
        s.send_message(&an, g, &json!({"body": "nội bộ"})).await.unwrap();
        const F: axum::http::StatusCode = axum::http::StatusCode::FORBIDDEN;
        // C1: quản trị hệ thống không tự thêm mình/người khác vào kênh riêng tư mình không tham gia
        for ids in [json!([1]), json!([4])] {
            let e = s.add_members(&admin, g, &ids).await.unwrap_err();
            assert_eq!((e.0, e.1.as_str()), (F, "Chỉ quản trị kênh mới thêm được thành viên"));
        }
        assert!(!s.is_member(1, g).await && !s.is_member(4, g).await);
        assert!(s.list_messages(&admin, g, &HashMap::new()).await.is_err());
        assert_eq!(s.detail(&admin, g).await.unwrap()["perms"]["add_members"], false);
        // nghi vấn auto_scope: không biến kênh riêng tư thành kênh toàn cơ quan/theo vai trò để kéo người vào
        sqlx::query("INSERT INTO roles (code, name) VALUES ('staff', 'Nhân viên')").execute(&s.db).await.unwrap();
        for b in [json!({"auto_scope": "org"}), json!({"name": "Đổi tên kèm", "auto_scope": "roles", "auto_roles": ["staff"]})] {
            if let Err(e) = s.update_group(&admin, g, &b).await {
                assert_eq!(e.0, F, "{b}");
            } else {
                panic!("manage_all đổi được thành viên tự động của kênh riêng tư: {b}");
            }
        }
        assert_eq!(s.member_ids(g).await.unwrap().len(), 2);
        assert_eq!(s.get_conv(g).await.unwrap().unwrap()["name"], "Nhóm kín"); // bị từ chối thì không ghi dở tên mới
        // C3: webhook của kênh riêng tư — liệt kê/tạo/thu hồi đều cần quản trị kênh đang là thành viên
        let w = s.create_webhook(&an, g, &json!({"name": "bot"})).await.unwrap();
        assert_eq!(s.list_webhooks(&admin, g).await.unwrap_err().0, F);
        assert!(s.create_webhook(&admin, g, &json!({"name": "bot lạ"})).await.is_err());
        assert_eq!(s.revoke_webhook(&admin, g, vi(&w, "id")).await.unwrap_err().0, F);
        assert_eq!(s.val("SELECT COUNT(*) FROM chat_webhooks WHERE conversation_id = ? AND revoked_at IS NULL", &a![g]).await.unwrap(), 1);
        // thành viên thường của nhóm mở vẫn mời được người (hành vi cũ); quản trị kênh vẫn thêm được
        assert!(s.add_members(&binh, g, &json!([4])).await.is_ok());
        // kênh toàn cơ quan (công khai) giữ hành vi cũ: manage_all ngoài kênh vẫn quản lý được thành viên, webhook
        let org = s.create_group(&admin, &json!({"name": "Cả cơ quan", "auto_scope": "org"})).await.unwrap();
        s.leave(&admin, org).await.unwrap();
        assert!(!s.is_member(1, org).await);
        assert!(s.list_webhooks(&admin, org).await.is_ok());
        assert_eq!(s.detail(&admin, org).await.unwrap()["perms"]["add_members"], true);
        // quản trị hệ thống là quản trị kênh của kênh riêng do chính mình lập: vẫn làm được mọi việc
        let mine = s.create_group(&admin, &json!({"name": "Của quản trị"})).await.unwrap();
        assert!(s.add_members(&admin, mine, &json!([2])).await.is_ok());
        assert!(s.update_group(&admin, mine, &json!({"auto_scope": "org"})).await.is_ok());
    }
    async fn extra_schema(s: &ChatService) {
        sqlx::raw_sql(
            "CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, original_name TEXT, stored_path TEXT, mime TEXT, size INTEGER, sha256 TEXT, uploaded_by INTEGER, entity TEXT, entity_id INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER);
             CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, type TEXT, title TEXT, body TEXT, link TEXT, entity TEXT, entity_id INTEGER, actor_id INTEGER, is_read INTEGER, created_at TEXT, action INTEGER);
             CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT, entity TEXT, entity_id INTEGER, summary TEXT, data TEXT, created_at TEXT);
             CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER);",
        )
        .execute(&s.db)
        .await
        .unwrap();
    }
    #[tokio::test]
    async fn files_polls_forward_and_webhooks() {
        let s = mem().await;
        extra_schema(&s).await;
        let (an, binh, chi, admin) = (user(2, false), user(3, false), user(4, false), user(1, true));
        let g = s.create_group(&an, &json!({"name": "K", "member_ids": [3]})).await.unwrap();
        // tệp: chỉ gắn được tệp do chính mình tải lên
        sqlx::query("INSERT INTO files (id, original_name, uploaded_by) VALUES (7, 'a.pdf', 3)").execute(&s.db).await.unwrap();
        assert!(s.send_message(&an, g, &json!({"file_ids": [7]})).await.is_err());
        let m = s.send_message(&binh, g, &json!({"file_ids": [7]})).await.unwrap();
        assert_eq!(m["files"][0]["original_name"], "a.pdf");
        assert_eq!(s.conversation_files(&an, g).await.unwrap().as_array().unwrap().len(), 1);
        assert!(s.conversation_files(&admin, g).await.is_err());
        s.recall_message(&binh, vi(&m, "id")).await.unwrap();
        assert!(s.conversation_files(&an, g).await.unwrap().as_array().unwrap().is_empty());
        // bình chọn
        let p = s.create_poll(&an, g, &json!({"question": "Chọn?", "options": ["A", "B"]})).await.unwrap();
        assert!(s.create_poll(&an, g, &json!({"question": "?", "options": ["A", "a"]})).await.is_err());
        let opts: Vec<i64> = s.get_message(p, Some(3)).await.unwrap().unwrap()["poll"]["options"].as_array().unwrap().iter().map(|o| vi(o, "id")).collect();
        assert!(s.vote(&chi, p, &json!({"option_ids": [opts[0]]})).await.is_err());
        assert!(s.vote(&binh, p, &json!({"option_ids": opts})).await.is_err());
        s.vote(&binh, p, &json!({"option_ids": [opts[1]]})).await.unwrap();
        assert_eq!(s.get_message(p, Some(3)).await.unwrap().unwrap()["poll"]["my_votes"], json!([opts[1]]));
        assert!(s.close_poll(&binh, p).await.is_err());
        s.close_poll(&an, p).await.unwrap();
        assert!(s.vote(&binh, p, &json!({"option_ids": [opts[0]]})).await.is_err());
        // nhắc @ tạo chuông
        s.send_message(&an, g, &json!({"body": "@binh xem"})).await.unwrap();
        assert_eq!(s.val("SELECT COUNT(*) FROM notifications WHERE user_id = 3 AND type = 'chat.mention'", &[]).await.unwrap(), 1);
        // webhook: chỉ quản trị kênh tạo; mã sai bị từ chối; thẻ HTML bị bỏ
        assert!(s.create_webhook(&binh, g, &json!({"name": "bot"})).await.is_err());
        let w = s.create_webhook(&an, g, &json!({"name": "bot"})).await.unwrap();
        let (hid, token) = (vi(&w, "id"), vs(&w, "token").to_string());
        assert!(s.hook_receive(hid, &"0".repeat(48), br#"{"text":"x"}"#).await.is_err());
        let id = s.hook_receive(hid, &token, br#"{"text":"<b>Xong</b><script>x()</script>"}"#).await.unwrap();
        assert_eq!(s.get_message(id, None).await.unwrap().unwrap()["body"], "Xong");
        s.revoke_webhook(&an, g, hid).await.unwrap();
        assert!(s.hook_receive(hid, &token, br#"{"text":"x"}"#).await.is_err());
        // Trợ lý: gửi thử tạo hội thoại bot riêng, không ai gửi vào được
        let d = s.assistant_preview(&binh).await.unwrap();
        assert!(s.send_message(&binh, vi(&d, "conversation_id"), &json!({"body": "x"})).await.is_err());
        assert!(s.assistant_settings(&binh, &json!({"enabled": false})).await.is_err());
        assert!(s.assistant_settings(&admin, &json!({"time": "08:00", "until": "07:00"})).await.is_err());
    }
    #[tokio::test]
    async fn blocked_accounts() {
        let s = mem().await;
        sqlx::query("UPDATE users SET must_change_password = 0").execute(&s.db).await.unwrap();
        assert!(s.account_block(2).await.unwrap().is_none());
        for (set, ok) in [
            ("account_type = 'guest', allowed_modules = '[\"tasks\"]'", false),
            ("account_type = 'guest', allowed_modules = '[\"chat\"]'", true),
            ("account_type = 'staff', expires_at = '2000-01-01'", false),
            ("expires_at = NULL, must_change_password = 1", false),
        ] {
            sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE users SET {set} WHERE id = 2"))).execute(&s.db).await.unwrap();
            assert_eq!(s.account_block(2).await.unwrap().is_none(), ok, "{set}");
        }
    }
    #[test]
    fn datetime_and_hook_text() {
        assert_eq!(extra::norm_datetime("2026-12-20T08:00").as_deref(), Some("2026-12-20 08:00:00"));
        assert!(extra::norm_datetime("20/12/2026").is_none());
        assert_eq!(extra::clean_hook_text("a<!-- b -->\u{202e}<i>c</i> 1 < 2"), "ac 1 < 2");
    }
    #[test]
    fn age() {
        assert_eq!(age_hours("2026-12-11 08:00:00", "2026-12-11 10:30:00"), 2.5);
        assert_eq!(age_hours("2026-02-28 23:00:00", "2026-03-01 01:00:00"), 2.0);
        assert_eq!(age_hours("bad", "2026-12-11 10:30:00"), 0.0);
    }
}
