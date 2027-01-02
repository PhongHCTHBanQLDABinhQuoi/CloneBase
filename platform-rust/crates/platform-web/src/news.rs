//! news — Bảng tin nội bộ (Base Inside + Base Knowledge). Port đủ từ `server/modules/news` (Node).
//!
//! Tệp này: quyền per-request/per-object, phạm vi hiển thị, thông báo/nhật ký, thực thể, seed, routes.
//! Tệp con: `posts` (bài viết), `inside` (kênh, bình chọn, sự kiện, khối bên), `extra` (duyệt, lưu,
//! hỏi đáp, điểm, báo cáo, trang Đơn vị, thùng rác), `kb` (kho tri thức, thư viện), `html` (làm sạch).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
pub(crate) mod extra;
mod html;
mod inside;
mod kb;
mod posts;
mod social;
mod text;
#[cfg(test)]
mod tests;

use crate::auth::{csrf_ok, err};
use crate::docs::db::{self, P};
pub(crate) use crate::docs::db::{i, id_of, p, s};
pub(crate) use crate::docs::{marks, now_str, unaccent};
use crate::AppState;
use async_trait::async_trait;
use axum::extract::{FromRequest, FromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::Router;
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use std::collections::HashSet;

pub const PERM_POST: &str = "news.post";
pub const PERM_MANAGE: &str = "news.manage";
pub const PERM_PAGES: &str = "news.pages";
pub const PERM_REPORT: &str = "news.report";
pub const PERM_KB: &str = "news.kb";

pub(crate) const TYPES: &[(&str, &str)] = &[
    ("announcement", "Thông báo"),
    ("post", "Tin"),
    ("poll", "Bình chọn"),
    ("event", "Sự kiện"),
    ("question", "Hỏi – đáp"),
    ("idea", "Sáng kiến – Góp ý"),
];
/// Loại bài ai cũng được đăng.
const OPEN_TYPES: &[&str] = &["question", "idea", "poll"];
/// Loại bài được đăng trong kênh riêng.
const CHANNEL_TYPES: &[&str] = &["post", "announcement", "poll", "event", "question"];
pub(crate) const IMPORTANT_TYPES: &[&str] = &["announcement", "post"];

pub(crate) fn type_name(t: &str) -> &str {
    TYPES.iter().find(|x| x.0 == t).map_or(t, |x| x.1)
}

// ── Lỗi + extractor ────────────────────────────────────────────────────────────────────────
pub(crate) struct E(pub StatusCode, pub String);
impl IntoResponse for E {
    fn into_response(self) -> Response {
        err(self.0, &self.1)
    }
}
impl From<sqlx::Error> for E {
    fn from(e: sqlx::Error) -> Self {
        tracing::error!("news: lỗi truy vấn: {e}");
        E(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn".into())
    }
}
pub(crate) fn bad(m: impl Into<String>) -> E {
    E(StatusCode::BAD_REQUEST, m.into())
}
pub(crate) fn deny(m: impl Into<String>) -> E {
    E(StatusCode::FORBIDDEN, m.into())
}
pub(crate) fn missing(m: impl Into<String>) -> E {
    E(StatusCode::NOT_FOUND, m.into())
}
pub(crate) type R = Result<axum::Json<Value>, E>;
pub(crate) fn ok(v: Value) -> R {
    Ok(axum::Json(v))
}

/// Người dùng đã đăng nhập + đã qua kiểm CSRF (dùng cho mọi tuyến đổi trạng thái).
pub(crate) struct Mu(pub User);
impl<S: Send + Sync> FromRequestParts<S> for Mu {
    type Rejection = Response;
    async fn from_request_parts(parts: &mut Parts, st: &S) -> Result<Self, Self::Rejection> {
        let u = crate::auth::AuthUser::from_request_parts(parts, st).await?;
        if !csrf_ok(&parts.headers) {
            return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
        }
        Ok(Mu(u.0))
    }
}
/// Body JSON tùy chọn (rỗng ⇒ `{}`).
pub(crate) struct Body(pub Value);
impl<S: Send + Sync> FromRequest<S> for Body {
    type Rejection = Response;
    async fn from_request(req: Request, st: &S) -> Result<Self, Self::Rejection> {
        let b = axum::body::Bytes::from_request(req, st).await.map_err(IntoResponse::into_response)?;
        if b.is_empty() {
            return Ok(Body(json!({})));
        }
        match serde_json::from_slice::<Value>(&b) {
            Ok(v) if v.is_object() => Ok(Body(v)),
            _ => Err(err(StatusCode::BAD_REQUEST, "dữ liệu JSON không hợp lệ")),
        }
    }
}

// ── Kiểm dữ liệu vào ───────────────────────────────────────────────────────────────────────
/// Chuỗi đã cắt khoảng trắng; None nếu không gửi. Quá `max` ký tự ⇒ 400.
pub(crate) fn opt_str(b: &Value, k: &str, max: usize, label: &str) -> Result<Option<String>, E> {
    match b.get(k) {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(String::new())),
        Some(Value::String(x)) => {
            let t = x.trim().to_string();
            if t.chars().count() > max {
                return Err(bad(format!("{label} tối đa {max} ký tự")));
            }
            Ok(Some(t))
        }
        Some(_) => Err(bad(format!("{label} không hợp lệ"))),
    }
}
pub(crate) fn req_str(b: &Value, k: &str, max: usize, label: &str) -> Result<String, E> {
    opt_str(b, k, max, label)?.filter(|x| !x.is_empty()).ok_or_else(|| bad(format!("{label} là bắt buộc")))
}
pub(crate) fn truthy(v: &Value) -> bool {
    match v {
        Value::Bool(x) => *x,
        Value::Number(n) => n.as_i64() != Some(0),
        Value::String(x) => !matches!(x.as_str(), "" | "0" | "false"),
        _ => false,
    }
}
pub(crate) fn opt_bool(b: &Value, k: &str) -> Option<bool> {
    b.get(k).map(truthy)
}
pub(crate) fn opt_int(b: &Value, k: &str) -> Option<i64> {
    b.get(k).and_then(|x| x.as_i64().or_else(|| x.as_str().and_then(|t| t.trim().parse().ok())))
}
/// Mảng id nguyên dương, khử trùng.
pub(crate) fn ids_of(v: Option<&Value>) -> Vec<i64> {
    let mut seen = HashSet::new();
    v.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|t| t.parse().ok())))
        .filter(|x| *x > 0 && seen.insert(*x))
        .collect()
}
pub(crate) fn parse_ids(json_text: &str) -> Vec<i64> {
    ids_of(serde_json::from_str::<Value>(json_text).ok().as_ref())
}
/// `YYYY-MM-DD[ T]HH:MM[:SS]` → `YYYY-MM-DD HH:MM:SS`; chỉ ngày giữ nguyên. Sai ⇒ 400.
pub(crate) fn datetime(v: &str, label: &str) -> Result<String, E> {
    let t = v.trim().replace('T', " ");
    let digits = |r: std::ops::Range<usize>| t.get(r).is_some_and(|x| x.bytes().all(|c| c.is_ascii_digit()));
    let date_ok = digits(0..4) && digits(5..7) && digits(8..10) && t.get(4..5) == Some("-") && t.get(7..8) == Some("-");
    let time_ok = digits(11..13) && digits(14..16) && t.get(10..11) == Some(" ") && t.get(13..14) == Some(":");
    match t.len() {
        10 if date_ok => Ok(t),
        n if n >= 16 && date_ok && time_ok => {
            let sec = if digits(17..19) { &t[17..19] } else { "00" };
            Ok(format!("{}:{sec}", &t[..16]))
        }
        _ => Err(bad(format!("{label} không đúng định dạng"))),
    }
}
/// Như `datetime` nhưng đọc từ body: None = không gửi, Some(None) = xóa giá trị.
pub(crate) fn opt_datetime(b: &Value, k: &str, label: &str) -> Result<Option<Option<String>>, E> {
    Ok(match opt_str(b, k, 40, label)? {
        None => None,
        Some(x) if x.is_empty() => Some(None),
        Some(x) => Some(Some(datetime(&x, label)?)),
    })
}
/// `YYYY-MM-DD HH:MM` → `HH:MM DD/MM/YYYY`.
pub(crate) fn fmt_dt(v: &str) -> String {
    format!("{} {}", v.get(11..16).unwrap_or(""), crate::docs::fmt_d(v))
}
/// Tên tệp an toàn từ tiêu đề (không dấu, nối gạch).
pub(crate) fn slug(v: &str) -> String {
    let x: String = unaccent(v).chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let x: String = x.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-").chars().take(60).collect();
    if x.is_empty() { "bai-viet".into() } else { x }
}
pub(crate) fn id_list(ids: &[i64]) -> Vec<P> {
    ids.iter().map(|x| P::I(*x)).collect()
}

// ── Service ────────────────────────────────────────────────────────────────────────────────
#[derive(Clone)]
pub struct NewsService {
    pub(crate) pg: PgPool,
}

impl NewsService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    // ---- truy vấn ----
    pub(crate) async fn all(&self, sql: &str, ps: &[P]) -> Result<Vec<Value>, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::all(&mut c, sql, ps).await
    }
    pub(crate) async fn one(&self, sql: &str, ps: &[P]) -> Result<Option<Value>, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::one(&mut c, sql, ps).await
    }
    pub(crate) async fn num(&self, sql: &str, ps: &[P]) -> Result<i64, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::num(&mut c, sql, ps).await
    }
    pub(crate) async fn exists(&self, sql: &str, ps: &[P]) -> Result<bool, sqlx::Error> {
        Ok(self.one(sql, ps).await?.is_some())
    }
    /// Chạy lệnh ghi → (rowid, số dòng).
    pub(crate) async fn run(&self, sql: &str, ps: &[P]) -> Result<(i64, u64), sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::exec(&mut c, sql, ps).await
    }
    pub(crate) async fn insert(&self, table: &str, cols: Vec<(&str, P)>) -> Result<i64, sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::insert(&mut c, table, cols).await
    }
    pub(crate) async fn update(&self, table: &str, id: i64, cols: Vec<(&str, P)>) -> Result<(), sqlx::Error> {
        let mut c = self.pg.acquire().await?;
        db::update(&mut c, table, id, cols).await
    }
    pub(crate) async fn ids(&self, sql: &str, ps: &[P]) -> Result<Vec<i64>, sqlx::Error> {
        Ok(self
            .all(sql, ps)
            .await?
            .iter()
            .filter_map(|r| r.as_object().and_then(|o| o.values().next()).and_then(Value::as_i64))
            .collect())
    }
    pub(crate) async fn name_of(&self, uid: i64) -> String {
        self.one("SELECT full_name FROM users WHERE id = ?", &p![uid]).await.ok().flatten().map(|r| s(&r, "full_name")).unwrap_or_default()
    }
    pub(crate) async fn setting(&self, key: &str) -> Option<Value> {
        let r = self.one("SELECT value FROM settings WHERE key = ?", &p![key]).await.ok().flatten()?;
        serde_json::from_str(&s(&r, "value")).ok()
    }
    pub(crate) async fn set_setting(&self, key: &str, v: &Value, uid: i64) -> Result<(), sqlx::Error> {
        self.run(
            "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) \
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &p![key, v.to_string(), now_str(), uid],
        )
        .await?;
        Ok(())
    }

    // ---- quyền per-request ----
    pub fn is_manager(&self, user: &User) -> bool {
        user.can(PERM_MANAGE)
    }
    pub(crate) fn official(&self, user: &User) -> bool {
        user.can(PERM_POST) || self.is_manager(user)
    }

    // ---- nhân sự ----
    pub(crate) async fn role_codes(&self, uid: i64) -> Result<Vec<String>, sqlx::Error> {
        Ok(self
            .all("SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?", &p![uid])
            .await?
            .iter()
            .map(|r| s(r, "code"))
            .collect())
    }
    /// Người đang hoạt động có quyền `perm` (không tính quyền `*`).
    pub(crate) async fn users_with_perm(&self, perm: &str) -> Result<Vec<i64>, sqlx::Error> {
        self.ids(
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id \
             JOIN users u ON u.id = ur.user_id WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL",
            &p![perm],
        )
        .await
    }

    /// Phòng mà bài gửi tới thì người này xem được: phòng mình + cấp trên ∪ phòng mình quản lý.
    pub async fn audience_dept_ids(&self, user: &User) -> Result<Vec<i64>, sqlx::Error> {
        let mut ids: HashSet<i64> = user.managed_dept_ids.iter().copied().collect();
        let mut cur = user.department_id;
        let mut seen = HashSet::new();
        while let Some(id) = cur {
            if !seen.insert(id) {
                break;
            }
            ids.insert(id);
            cur = self.one("SELECT parent_id FROM departments WHERE id = ?", &p![id]).await?.and_then(|r| id_of(&r, "parent_id"));
        }
        let mut v: Vec<i64> = ids.into_iter().collect();
        v.sort_unstable();
        Ok(v)
    }

    // ---- kênh ----
    pub(crate) async fn channel(&self, id: i64) -> Result<Option<Value>, sqlx::Error> {
        self.one("SELECT * FROM news_channels WHERE id = ? AND deleted_at IS NULL", &p![id]).await
    }
    pub(crate) async fn channel_role(&self, cid: i64, uid: i64) -> Result<Option<String>, sqlx::Error> {
        Ok(self
            .one(
                "SELECT m.role FROM news_channel_members m JOIN news_channels c ON c.id = m.channel_id AND c.deleted_at IS NULL \
                 WHERE m.channel_id = ? AND m.user_id = ?",
                &p![cid, uid],
            )
            .await?
            .map(|r| s(&r, "role")))
    }
    pub(crate) async fn is_member(&self, cid: i64, uid: i64) -> Result<bool, sqlx::Error> {
        Ok(self.channel_role(cid, uid).await?.is_some())
    }
    pub(crate) async fn can_manage_channel(&self, user: &User, ch: &Value) -> Result<bool, sqlx::Error> {
        Ok(user.is_admin
            || self.is_manager(user)
            || i(ch, "owner_id") == user.id
            || self.channel_role(i(ch, "id"), user.id).await?.as_deref() == Some("owner"))
    }
    /// Quyền đăng theo loại bài (và theo kênh).
    pub(crate) async fn can_post_type(&self, user: &User, type_: &str, channel: Option<&Value>) -> Result<bool, sqlx::Error> {
        if let Some(ch) = channel {
            let Some(role) = self.channel_role(i(ch, "id"), user.id).await? else { return Ok(false) };
            if !CHANNEL_TYPES.contains(&type_) {
                return Ok(false);
            }
            return Ok(type_ != "announcement" || self.official(user) || i(ch, "owner_id") == user.id || role == "owner");
        }
        Ok(OPEN_TYPES.contains(&type_) || self.official(user))
    }

    // ---- duyệt bài ----
    /// Cấu hình duyệt của bài: (người duyệt, là kênh?, tên). None = không cần duyệt.
    pub(crate) async fn review_config(&self, channel_id: Option<i64>, category_id: Option<i64>) -> Result<Option<(Vec<i64>, bool, String)>, sqlx::Error> {
        if let Some(cid) = channel_id {
            let Some(ch) = self.channel(cid).await? else { return Ok(None) };
            if i(&ch, "review_required") == 0 {
                return Ok(None);
            }
            let mut ids = vec![];
            for u in parse_ids(&s(&ch, "reviewer_ids")) {
                if self.is_member(cid, u).await? {
                    ids.push(u);
                }
            }
            if ids.is_empty() {
                ids = self.ids("SELECT user_id FROM news_channel_members WHERE channel_id = ? AND role = 'owner'", &p![cid]).await?;
            }
            return Ok(Some((ids, true, format!("kênh {}", s(&ch, "name")))));
        }
        let Some(cat) = self.one("SELECT * FROM news_categories WHERE id = ? AND deleted_at IS NULL", &p![category_id]).await? else {
            return Ok(None);
        };
        if i(&cat, "review_required") == 0 {
            return Ok(None);
        }
        let mut ids = parse_ids(&s(&cat, "reviewer_ids"));
        if ids.is_empty() {
            ids = self.users_with_perm(PERM_MANAGE).await?;
        }
        Ok(Some((ids, false, format!("chuyên mục {}", s(&cat, "name")))))
    }
    pub(crate) async fn is_reviewer(&self, user: &User, post: &Value) -> Result<bool, sqlx::Error> {
        Ok(match self.review_config(id_of(post, "channel_id"), id_of(post, "category_id")).await? {
            None => false,
            Some((ids, channel, _)) => ids.contains(&user.id) || (!channel && user.can(PERM_MANAGE)),
        })
    }
    /// Người này đăng vào nơi này có phải chờ duyệt không.
    pub(crate) async fn needs_review(&self, user: &User, channel_id: Option<i64>, category_id: Option<i64>) -> Result<bool, sqlx::Error> {
        Ok(self
            .review_config(channel_id, category_id)
            .await?
            .is_some_and(|(ids, channel, _)| !(ids.contains(&user.id) || (!channel && user.can(PERM_MANAGE)))))
    }

    // ---- bài viết ----
    pub(crate) async fn get(&self, id: i64) -> Result<Option<Value>, sqlx::Error> {
        self.one("SELECT * FROM news_posts WHERE id = ? AND deleted_at IS NULL", &p![id]).await
    }
    pub(crate) fn is_published(post: &Value) -> bool {
        let at = s(post, "publish_at");
        s(post, "status") == "published" && !at.is_empty() && at <= now_str()
    }
    async fn in_audience(&self, user: &User, post: &Value) -> Result<bool, sqlx::Error> {
        if s(post, "audience") != "depts" {
            return Ok(true);
        }
        let pid = i(post, "id");
        let depts = self.audience_dept_ids(user).await?;
        if !depts.is_empty() {
            let mut ps = p![pid];
            ps.extend(id_list(&depts));
            let sql = format!("SELECT 1 AS x FROM news_post_depts WHERE post_id = ? AND department_id IN ({})", marks(depts.len()));
            if self.exists(&sql, &ps).await? {
                return Ok(true);
            }
        }
        if self.exists("SELECT 1 AS x FROM news_post_users WHERE post_id = ? AND user_id = ?", &p![pid, user.id]).await? {
            return Ok(true);
        }
        let roles = self.role_codes(user.id).await?;
        if roles.is_empty() {
            return Ok(false);
        }
        let mut ps = p![pid];
        ps.extend(roles.iter().map(P::from));
        self.exists(&format!("SELECT 1 AS x FROM news_post_roles WHERE post_id = ? AND role_code IN ({})", marks(roles.len())), &ps).await
    }
    /// Per-object: ai được XEM bài.
    pub(crate) async fn can_view(&self, user: &User, post: &Value) -> Result<bool, sqlx::Error> {
        if i(post, "author_id") == user.id {
            return Ok(true);
        }
        if s(post, "status") == "review" {
            return self.is_reviewer(user, post).await;
        }
        // Kênh riêng: chỉ thành viên (quản trị cũng phải là thành viên).
        if let Some(cid) = id_of(post, "channel_id") {
            return Ok(Self::is_published(post) && self.is_member(cid, user.id).await?);
        }
        if user.is_admin || self.is_manager(user) {
            return Ok(true);
        }
        Ok(Self::is_published(post) && self.in_audience(user, post).await?)
    }
    /// Per-object: ai được SỬA (và đính kèm tệp).
    pub(crate) async fn can_edit(&self, user: &User, post: &Value) -> Result<bool, sqlx::Error> {
        if i(post, "author_id") == user.id {
            return Ok(true);
        }
        if !(user.is_admin || self.is_manager(user)) {
            return Ok(false);
        }
        Ok(match id_of(post, "channel_id") {
            Some(cid) => self.is_member(cid, user.id).await?,
            None => true,
        })
    }
    pub(crate) async fn can_comment(&self, user: &User, post: &Value) -> Result<bool, sqlx::Error> {
        Ok(i(post, "allow_comments") != 0 && Self::is_published(post) && self.can_view(user, post).await?)
    }
    /// Nạp bài + kiểm quyền xem (404/403).
    pub(crate) async fn viewable(&self, user: &User, id: i64) -> Result<Value, E> {
        let post = self.get(id).await?.ok_or_else(|| missing("Không tìm thấy bài viết"))?;
        if !self.can_view(user, &post).await? {
            return Err(deny("Bạn không có quyền xem bài viết này"));
        }
        Ok(post)
    }
    pub(crate) async fn editable(&self, user: &User, id: i64) -> Result<Value, E> {
        let post = self.viewable(user, id).await?;
        if !self.can_edit(user, &post).await? {
            return Err(deny("Chỉ tác giả hoặc người quản lý Bảng tin được thực hiện thao tác này"));
        }
        Ok(post)
    }

    /// Điều kiện SQL: bài đã phát hành mà người dùng xem được (bí danh `p`).
    pub(crate) async fn visible_where(&self, user: &User) -> Result<(String, Vec<P>), sqlx::Error> {
        let now = now_str();
        let chan = "(p.channel_id IS NOT NULL AND (p.author_id = ? OR EXISTS (SELECT 1 FROM news_channel_members cm \
                    JOIN news_channels ch2 ON ch2.id = cm.channel_id AND ch2.deleted_at IS NULL \
                    WHERE cm.channel_id = p.channel_id AND cm.user_id = ?)))";
        if user.is_admin || self.is_manager(user) {
            return Ok((
                format!("(p.status = 'published' AND p.publish_at <= ? AND (p.channel_id IS NULL OR {chan}))"),
                p![now, user.id, user.id],
            ));
        }
        let depts = self.audience_dept_ids(user).await?;
        let roles = self.role_codes(user.id).await?;
        let mut cond = String::from("p.audience = 'all' OR p.author_id = ?");
        let mut ps = p![now, user.id];
        if !depts.is_empty() {
            cond += &format!(" OR EXISTS (SELECT 1 FROM news_post_depts pd WHERE pd.post_id = p.id AND pd.department_id IN ({}))", marks(depts.len()));
            ps.extend(id_list(&depts));
        }
        cond += " OR EXISTS (SELECT 1 FROM news_post_users pu WHERE pu.post_id = p.id AND pu.user_id = ?)";
        ps.push(P::I(user.id));
        if !roles.is_empty() {
            cond += &format!(" OR EXISTS (SELECT 1 FROM news_post_roles pr WHERE pr.post_id = p.id AND pr.role_code IN ({}))", marks(roles.len()));
            ps.extend(roles.iter().map(P::from));
        }
        ps.extend(p![user.id, user.id]);
        Ok((format!("(p.status = 'published' AND p.publish_at <= ? AND ((p.channel_id IS NULL AND ({cond})) OR {chan}))"), ps))
    }

    /// Người nhận của bài (đang hoạt động, trừ tài khoản admin hệ thống).
    pub(crate) async fn recipients(&self, post: &Value, exclude_author: bool) -> Result<Vec<Value>, sqlx::Error> {
        let mut base = String::from(
            "SELECT u.id, u.full_name, u.title, u.department_id, d.name AS department_name, u.avatar_color \
             FROM users u LEFT JOIN departments d ON d.id = u.department_id \
             WHERE u.deleted_at IS NULL AND u.status = 'active' AND u.username <> 'admin'",
        );
        let mut ps: Vec<P> = vec![];
        if exclude_author {
            base += " AND u.id <> ?";
            ps.push(P::I(i(post, "author_id")));
        }
        let order = " ORDER BY d.sort_order, u.sort_order, u.full_name";
        let pid = i(post, "id");
        if let Some(cid) = id_of(post, "channel_id") {
            ps.push(P::I(cid));
            return self.all(&format!("{base} AND u.id IN (SELECT user_id FROM news_channel_members WHERE channel_id = ?){order}"), &ps).await;
        }
        if s(post, "audience") != "depts" {
            return self.all(&format!("{base}{order}"), &ps).await;
        }
        ps.extend(p![pid, pid, pid]);
        let sql = format!(
            "{base} AND (u.department_id IN (WITH RECURSIVE t(id) AS (SELECT department_id FROM news_post_depts WHERE post_id = ? \
                 UNION SELECT d2.id FROM departments d2 JOIN t ON d2.parent_id = t.id) SELECT id FROM t) \
             OR u.id IN (SELECT user_id FROM news_post_users WHERE post_id = ?) \
             OR u.id IN (SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id \
                         JOIN news_post_roles pr ON pr.role_code = r.code WHERE pr.post_id = ?)){order}"
        );
        self.all(&sql, &ps).await
    }

    pub(crate) async fn mark_read(&self, post_id: i64, uid: i64, confirm: bool) -> Result<(), sqlx::Error> {
        let t = now_str();
        self.run(
            "INSERT INTO news_reads (post_id, user_id, read_at, confirmed_at) VALUES (?, ?, ?, ?) \
             ON CONFLICT(post_id, user_id) DO UPDATE SET read_at = COALESCE(news_reads.read_at, excluded.read_at), \
             confirmed_at = COALESCE(news_reads.confirmed_at, excluded.confirmed_at)",
            &p![post_id, uid, t.clone(), confirm.then_some(t)],
        )
        .await?;
        Ok(())
    }

    // ---- thông báo + nhật ký (lỗi không chặn nghiệp vụ) ----
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn notify(&self, ids: &[i64], typ: &str, title: &str, body: Option<&str>, link: &str, entity: (&str, i64), actor: Option<i64>) -> usize {
        let mut seen = HashSet::new();
        let title: String = title.chars().take(300).collect();
        let body: Option<String> = body.map(|b| b.chars().take(500).collect());
        let mut n = 0;
        // Người đã tắt thông báo của bài thì bỏ qua.
        let muted = if entity.0 == "news_post" {
            self.ids("SELECT user_id FROM news_mutes WHERE post_id = ?", &p![entity.1]).await.unwrap_or_default()
        } else {
            vec![]
        };
        for id in ids.iter().copied().filter(|x| *x > 0 && Some(*x) != actor && !muted.contains(x)) {
            if !seen.insert(id) {
                continue;
            }
            let r = self
                .run(
                    "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &p![id, typ, title.clone(), body.clone(), link, entity.0, entity.1, actor, now_str()],
                )
                .await;
            match r {
                Ok(_) => n += 1,
                Err(e) => tracing::warn!("news: không gửi được thông báo: {e}"),
            }
        }
        n
    }
    pub(crate) async fn audit(&self, uid: Option<i64>, action: &str, entity: &str, id: i64, summary: &str) {
        let summary: String = summary.chars().take(500).collect();
        if let Err(e) = self
            .run(
                "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                &p![uid, action, entity, id, summary, now_str()],
            )
            .await
        {
            tracing::debug!("news: bỏ qua nhật ký: {e}");
        }
    }

    /// Gửi thông báo phát hành (đúng một lần).
    pub(crate) async fn dispatch_publish(&self, id: i64) -> Result<(), sqlx::Error> {
        let Some(post) = self.get(id).await? else { return Ok(()) };
        if !Self::is_published(&post) {
            return Ok(());
        }
        // Giành quyền gửi bằng một UPDATE có điều kiện — tránh gửi trùng khi chạy song song.
        if self.run("UPDATE news_posts SET notified_at = ? WHERE id = ? AND notified_at IS NULL", &p![now_str(), id]).await?.1 == 0 {
            return Ok(());
        }
        let author = i(&post, "author_id");
        let type_ = s(&post, "type");
        let important = i(&post, "important") != 0;
        let title = s(&post, "title");
        let body: String = s(&post, "body").split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect();
        let link = format!("/news/{id}");
        let channel = match id_of(&post, "channel_id") {
            Some(c) => self.channel(c).await?,
            None => None,
        };
        let official_poll = type_ == "poll"
            && self
                .exists(
                    "SELECT 1 AS x FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id WHERE ur.user_id = ? AND rp.perm_code IN (?, ?, '*')",
                    &p![author, PERM_POST, PERM_MANAGE],
                )
                .await?;
        if type_ == "announcement" || important || type_ == "event" || official_poll || channel.is_some() {
            let ids: Vec<i64> = self.recipients(&post, true).await?.iter().map(|u| i(u, "id")).collect();
            let head = format!(
                "{}{}{}: {title}",
                if important { "[Quan trọng] " } else { "" },
                channel.as_ref().map(|c| format!("Kênh {}, ", s(c, "name"))).unwrap_or_default(),
                type_name(&type_)
            );
            let body = if important { format!("Yêu cầu xác nhận đã đọc. {body}") } else { body.clone() };
            self.notify(&ids, "news", &head, Some(&body), &link, ("news_post", id), Some(author)).await;
        }
        if type_ == "idea" {
            let mut ids = self.users_with_perm(PERM_MANAGE).await?;
            ids.extend(self.ids("SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.code = 'director'", &[]).await?);
            let head = format!("Sáng kiến – góp ý mới của {}: {title}", self.name_of(author).await);
            self.notify(&ids, "news.idea", &head, Some(&body), &link, ("news_post", id), Some(author)).await;
        }
        if type_ == "question" {
            if let Some(t) = self.one("SELECT * FROM news_qa_topics WHERE id = ? AND deleted_at IS NULL", &p![id_of(&post, "qa_topic_id")]).await? {
                let experts = parse_ids(&s(&t, "expert_ids"));
                let name = self.name_of(author).await;
                let head = format!("Câu hỏi mới cần chuyên gia ({}): {title}", s(&t, "name"));
                self.notify(&experts, "news.qa", &head, Some(&format!("{name} đặt câu hỏi")), &link, ("news_post", id), Some(author)).await;
                let mut fol = self.followers("topic", i(&t, "id")).await?;
                fol.retain(|u| !experts.contains(u));
                let head = format!("Câu hỏi mới trong chủ đề {}: {title}", s(&t, "name"));
                self.notify(&fol, "news.qa", &head, Some(&format!("{name} đặt câu hỏi")), &link, ("news_post", id), Some(author)).await;
            }
        }
        Ok(())
    }

    pub(crate) async fn followers(&self, kind: &str, id: i64) -> Result<Vec<i64>, sqlx::Error> {
        self.ids("SELECT user_id FROM news_follows WHERE target_type = ? AND target_id = ?", &p![kind, id]).await
    }
}

// ── Đăng ký 'news_post' vào sổ thực thể ────────────────────────────────────────────────────
pub struct NewsPostEntity {
    svc: NewsService,
}
impl NewsPostEntity {
    pub fn new(svc: NewsService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for NewsPostEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(p)) => self.svc.can_view(user, &p).await.unwrap_or(false),
            _ => false,
        }
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(p)) => self.svc.can_comment(user, &p).await.unwrap_or(false),
            _ => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await {
            Ok(Some(p)) => self.svc.can_edit(user, &p).await.unwrap_or(false),
            _ => false,
        }
    }
}

// ── Seed quyền + dữ liệu ban đầu + tác vụ định kỳ ──────────────────────────────────────────
/// Gieo quyền news.* theo vai trò, dữ liệu danh mục ban đầu, và bật tác vụ định kỳ. Idempotent.
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let svc = NewsService::new(pg.clone());
    let perms = [
        (PERM_POST, "Đăng thông báo, tin trên Bảng tin"),
        (PERM_MANAGE, "Quản lý Bảng tin: chuyên mục, sửa/ẩn/xóa mọi bài"),
        (PERM_PAGES, "Sửa trang Đơn vị"),
        (PERM_REPORT, "Xem báo cáo tương tác Bảng tin"),
        (PERM_KB, "Quản lý Kho tri thức"),
    ];
    for (code, desc) in perms {
        svc.run("INSERT INTO permissions (code, module, name, description) VALUES (?, 'news', ?, ?) ON CONFLICT (code) DO NOTHING", &p![code, desc, desc]).await?;
    }
    let all: &[&str] = &[PERM_POST, PERM_MANAGE, PERM_PAGES, PERM_REPORT, PERM_KB];
    for (role, codes) in [("director", all), ("hr", all), ("manager", &[PERM_POST]), ("clerk", &[PERM_POST, PERM_KB])] {
        for code in codes {
            svc.run("INSERT INTO role_permissions (role_id, perm_code) SELECT r.id, ? FROM roles r WHERE r.code = ? ON CONFLICT DO NOTHING", &p![*code, role]).await?;
        }
    }
    extra::seed_data(&svc).await?;

    // Bài hẹn giờ, nhắc sự kiện, bình chọn hết hạn, dọn thùng rác — mỗi phút.
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        let mut purged_on = String::new();
        loop {
            tick.tick().await;
            if let Err(e) = inside::run_scheduled(&svc).await {
                tracing::warn!("news: tác vụ định kỳ lỗi: {e}");
            }
            let today = now_str()[..10].to_string();
            if today != purged_on {
                match extra::purge_expired(&svc).await {
                    Ok(()) => purged_on = today,
                    Err(e) => tracing::warn!("news: dọn thùng rác lỗi: {e}"),
                }
            }
        }
    });
    Ok(())
}

// ── Routes ─────────────────────────────────────────────────────────────────────────────────
pub fn routes() -> Router<AppState> {
    Router::new()
        // bài viết
        .route("/api/news", get(posts::list).post(posts::create))
        .route("/api/news/counts", get(posts::counts))
        .route("/api/news/read-all", post(posts::read_all))
        .route("/api/news/must-confirm", get(posts::must_confirm))
        .route("/api/news/categories", get(posts::categories).post(posts::category_create))
        .route("/api/news/categories/{cid}", put(posts::category_update).delete(posts::category_delete))
        .route("/api/news/{id}", get(posts::detail).put(posts::update).delete(posts::remove))
        .route("/api/news/{id}/status", post(posts::set_status))
        .route("/api/news/{id}/pin", post(posts::pin))
        .route("/api/news/{id}/like", post(posts::like).delete(posts::unlike))
        .route("/api/news/{id}/likes", get(posts::likes))
        .route("/api/news/{id}/reactions", get(social::reactions).post(social::react))
        .route("/api/news/{id}/mute", post(social::mute))
        .route("/api/news/{id}/replies", get(social::replies).post(social::reply))
        .route("/api/news/{id}/confirm", post(posts::confirm))
        // Node không có tuyến này (đọc bài là đã đánh dấu đọc): trả đúng 404 của Node thay vì chuyển tiếp.
        .route("/api/news/{id}/read", post(|| async { err(StatusCode::NOT_FOUND, "API không tồn tại") }))
        .route("/api/news/{id}/reads", get(posts::reads))
        .route("/api/news/{id}/viewers", get(posts::viewers))
        .route("/api/news/{id}/remind", post(posts::remind))
        .route("/api/news/{id}/accept", post(posts::accept))
        .route("/api/news/{id}/resolve", post(posts::resolve))
        .route("/api/news/{id}/idea-status", post(posts::idea_status))
        // kênh, bình chọn, sự kiện, khối bên phải
        .route("/api/news/sidebar", get(inside::sidebar))
        .route("/api/news/prefs", get(inside::prefs).put(inside::prefs_save))
        .route("/api/news/channels", get(inside::channels).post(inside::channel_create))
        .route("/api/news/channels/{cid}", get(inside::channel_detail).put(inside::channel_update).delete(inside::channel_delete))
        .route("/api/news/channels/{cid}/close", post(inside::channel_close).delete(inside::channel_reopen))
        .route("/api/news/channels/{cid}/leave", post(inside::channel_leave))
        .route("/api/news/{id}/poll", get(inside::poll_get))
        .route("/api/news/{id}/poll/vote", post(inside::poll_vote).delete(inside::poll_unvote))
        .route("/api/news/{id}/poll/close", post(inside::poll_close))
        .route("/api/news/{id}/poll/reopen", post(inside::poll_reopen))
        .route("/api/news/{id}/poll/export", get(inside::poll_export))
        .route("/api/news/{id}/event/rsvp", post(inside::rsvp))
        .route("/api/news/{id}/event/cancel", post(inside::event_cancel))
        .route("/api/news/{id}/attendees", get(inside::attendees))
        .route("/api/news/{id}/attendees/export", get(inside::attendees_export))
        // duyệt, lưu, hỏi đáp, điểm, báo cáo, trang Đơn vị, thùng rác
        // Dòng 611 — trang Chào đón thành viên mới (tĩnh, khai TRƯỚC /api/news/{id})
        .route("/api/news/welcome", get(extra::welcome))
        .route("/api/news/welcome/{uid}/greets", get(extra::greets))
        .route("/api/news/welcome/{uid}/greet", post(extra::greet).delete(extra::greet_delete))
        .route("/api/news/roles", get(extra::roles))
        .route("/api/news/settings", get(extra::settings).put(extra::settings_save))
        .route("/api/news/review/queue", get(extra::review_queue))
        .route("/api/news/review/count", get(extra::review_count))
        .route("/api/news/{id}/review", post(extra::review))
        .route("/api/news/{id}/review-history", get(extra::review_history))
        .route("/api/news/{id}/save", post(extra::save))
        .route("/api/news/{id}/star", post(extra::star))
        .route("/api/news/{id}/follow", post(extra::follow))
        .route("/api/news/{id}/answers", get(extra::answers))
        .route("/api/news/{id}/answers/{aid}/vote", post(extra::answer_vote))
        .route("/api/news/{id}/to-kb", post(extra::to_kb))
        .route("/api/news/qa/topics", get(extra::topics).post(extra::topic_create))
        .route("/api/news/qa/topics/{tid}", put(extra::topic_update).delete(extra::topic_delete))
        .route("/api/news/qa/topics/{tid}/follow", post(extra::topic_follow))
        .route("/api/news/points/me", get(extra::points_me))
        .route("/api/news/rewards", get(extra::rewards).post(extra::reward_create))
        .route("/api/news/rewards/claims", get(extra::reward_claims))
        .route("/api/news/rewards/claims/{cid}", post(extra::reward_claim_decide))
        .route("/api/news/rewards/{id}", put(extra::reward_update).delete(extra::reward_delete))
        .route("/api/news/rewards/{id}/redeem", post(extra::reward_redeem))
        .route("/api/news/leaderboard", get(extra::leaderboard))
        .route("/api/news/report", get(extra::report))
        .route("/api/news/report/export", get(extra::report_export))
        .route("/api/news/pages", get(extra::pages))
        .route("/api/news/pages/{key}", get(extra::page_get).put(extra::page_save))
        .route("/api/news/trash", get(extra::trash))
        .route("/api/news/trash/{kind}/{id}", delete(extra::trash_purge))
        .route("/api/news/trash/{kind}/{id}/restore", post(extra::trash_restore))
        .route("/api/news/{id}/restore", post(extra::post_restore))
        .route("/api/news/{id}/purge", delete(extra::post_purge))
        // kho tri thức + thư viện
        .route("/api/news/kb", get(kb::list).post(kb::create))
        .route("/api/news/kb/tags", get(kb::tags))
        .route("/api/news/kb/tree", get(social::tree))
        .route("/api/news/kb/{kid}/place", put(social::place))
        .route("/api/news/kb/{kid}/ack", post(social::ack))
        .route("/api/news/kb/{kid}/acks", get(social::acks))
        .route("/api/news/kb/categories", get(kb::categories).post(kb::category_create))
        .route("/api/news/kb/categories/{tid}", put(kb::category_update).delete(kb::category_delete))
        // Tuyến tĩnh khai trước {kid}.
        .route("/api/news/kb/review/queue", get(kb::review_queue))
        .route("/api/news/kb/review/count", get(kb::review_count))
        .route("/api/news/kb/{kid}/review", post(kb::review))
        .route("/api/news/kb/{kid}/review-history", get(kb::review_history))
        .route("/api/news/kb/{kid}", get(kb::detail).put(kb::update).delete(kb::remove))
        .route("/api/news/kb/{kid}/follow", post(kb::follow))
        .route("/api/news/kb/{kid}/versions/{vid}", get(kb::version))
        .route("/api/news/kb/{kid}/versions/{vid}/restore", post(kb::version_restore))
        .route("/api/news/library", get(kb::library).post(kb::library_create))
        .route("/api/news/library/{lid}", get(kb::library_detail).put(kb::library_update).delete(kb::library_delete))
        .route("/api/news/library/{lid}/download", get(kb::library_download))
        .route("/api/news/library/{lid}/reindex", post(kb::library_reindex))
}
