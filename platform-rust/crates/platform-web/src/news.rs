//! news — module BẢNG TIN (phần lõi). MODULE ĐẦU TIÊN port sang Rust → đặt KHUÔN MẪU cho 28
//! module còn lại: migration (0004_news.sql) + seed quyền + đăng ký thực thể per-object + service
//! (bọc 4 tầng kiểm quyền) + routes gắn vào gateway.
//!
//! Đã port: chuyên mục, bài viết, đối tượng nhận theo phòng (dùng data-scope phòng ban), đã đọc/
//! xác nhận, thích. CHƯA port (đợt sau): kênh riêng, bình chọn, sự kiện, hỏi–đáp nâng cao, kho
//! tri thức, thư viện, duyệt bài, thùng rác — cùng thông báo/scheduler/audit/upload khi có hạ tầng.

use crate::auth::{csrf_ok, err, forbid_unless};
use crate::AppState;
use async_trait::async_trait;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

pub const PERM_POST: &str = "news.post";
pub const PERM_MANAGE: &str = "news.manage";
pub const PERM_PAGES: &str = "news.pages";
pub const PERM_REPORT: &str = "news.report";
pub const PERM_KB: &str = "news.kb";

/// Loại bài hợp lệ khi tạo ở phần lõi.
const POST_TYPES: &[&str] = &["announcement", "post", "question", "idea"];
/// Loại bài ai cũng được đăng (không cần quyền news.post).
const OPEN_TYPES: &[&str] = &["question", "idea"];
/// Loại bài được đánh dấu "quan trọng – yêu cầu xác nhận đã đọc".
const IMPORTANT_TYPES: &[&str] = &["announcement", "post"];

// ── Service: gom logic + kiểm quyền của module ──────────────────────────────────────────────
#[derive(Clone)]
pub struct NewsService {
    pg: PgPool,
}

/// Bản ghi bài viết (đủ để quyết quyền + hiển thị). Thời điểm lấy dạng TEXT (tránh phụ thuộc
/// feature `time` của sqlx cho TIMESTAMPTZ).
#[derive(sqlx::FromRow)]
pub struct PostRow {
    pub id: i64,
    #[sqlx(rename = "type")]
    pub type_: String,
    pub category_id: Option<i64>,
    pub title: String,
    pub body: Option<String>,
    pub audience: String,
    pub pinned: bool,
    pub important: bool,
    pub allow_comments: bool,
    pub status: String,
    pub author_id: i64,
    pub view_count: i64,
    pub is_published: bool,
    pub publish_at: Option<String>,
}

const POST_SELECT: &str = "SELECT id, type, category_id, title, body, audience, pinned, important, \
     allow_comments, status, author_id, view_count, \
     (status = 'published' AND publish_at IS NOT NULL AND publish_at <= datetime('now','localtime')) AS is_published, \
     publish_at \
     FROM news_posts";

impl NewsService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    pub async fn get(&self, id: i64) -> Result<Option<PostRow>, sqlx::Error> {
        // An toàn: chuỗi chỉ ghép từ hằng số (POST_SELECT), không có dữ liệu người dùng.
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "{POST_SELECT} WHERE id = ? AND deleted_at IS NULL"
        )))
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }

    pub fn is_manager(&self, user: &User) -> bool {
        user.can(PERM_MANAGE)
    }
    pub fn can_publish_official(&self, user: &User) -> bool {
        user.can(PERM_POST) || self.is_manager(user)
    }
    /// Quyền đăng theo loại bài (phần lõi, chưa có kênh riêng).
    pub fn can_post_type(&self, user: &User, type_: &str) -> bool {
        OPEN_TYPES.contains(&type_) || self.can_publish_official(user)
    }

    /// Phòng mà bài gửi tới thì người này xem được: phòng mình + các phòng cấp trên (bài gửi
    /// phòng cha thì phòng con cũng nhận) ∪ phòng mình quản lý (đã gồm phòng con — từ data-scope).
    pub async fn audience_dept_ids(&self, user: &User) -> Result<Vec<i64>, sqlx::Error> {
        let mut ids: HashSet<i64> = user.managed_dept_ids.iter().copied().collect();
        let mut cur = user.department_id;
        while let Some(id) = cur {
            if !ids.insert(id) {
                break;
            }
            cur = sqlx::query_scalar("SELECT parent_id FROM departments WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.pg)
                .await?
                .flatten();
        }
        Ok(ids.into_iter().collect())
    }

    async fn in_audience(&self, user: &User, p: &PostRow) -> Result<bool, sqlx::Error> {
        if p.audience != "depts" {
            return Ok(true);
        }
        let ids = self.audience_dept_ids(user).await?;
        if ids.is_empty() {
            return Ok(false);
        }
        // SQLite không bind được mảng → dựng IN (?,?,…) động; `ids` đã kiểm không rỗng ở trên.
        let ph = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let sql = format!(
            "SELECT post_id FROM news_post_depts WHERE post_id = ? AND department_id IN ({ph}) LIMIT 1"
        );
        let mut q = sqlx::query_as::<_, (i64,)>(sqlx::AssertSqlSafe(sql)).bind(p.id);
        for d in &ids {
            q = q.bind(*d);
        }
        let hit: Option<(i64,)> = q.fetch_optional(&self.pg).await?;
        Ok(hit.is_some())
    }

    /// Per-object: ai được XEM bài này.
    pub async fn can_view(&self, user: &User, p: &PostRow) -> Result<bool, sqlx::Error> {
        if p.author_id == user.id {
            return Ok(true);
        }
        if user.is_admin || self.is_manager(user) {
            return Ok(true);
        }
        if !p.is_published {
            return Ok(false);
        }
        self.in_audience(user, p).await
    }
    /// Per-object: ai được SỬA (và do đó đính kèm tệp) bài này.
    pub fn can_edit(&self, user: &User, p: &PostRow) -> bool {
        p.author_id == user.id || user.is_admin || self.is_manager(user)
    }
    /// Per-object: ai được BÌNH LUẬN (xem được + đã phát hành + cho phép bình luận).
    pub async fn can_comment(&self, user: &User, p: &PostRow) -> Result<bool, sqlx::Error> {
        Ok(p.allow_comments && p.is_published && self.can_view(user, p).await?)
    }
}

// ── Đăng ký 'news_post' vào sổ thực thể (per-object authz cho file/comment) ─────────────────
pub struct NewsPostEntity {
    svc: NewsService,
}
impl NewsPostEntity {
    pub fn new(svc: NewsService) -> Self {
        Self { svc }
    }
    async fn load(&self, id: i64) -> Option<PostRow> {
        self.svc.get(id).await.ok().flatten()
    }
}
#[async_trait]
impl EntityAccess for NewsPostEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.load(id).await {
            Some(p) => self.svc.can_view(user, &p).await.unwrap_or(false),
            None => false,
        }
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        match self.load(id).await {
            Some(p) => self.svc.can_comment(user, &p).await.unwrap_or(false),
            None => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.load(id).await {
            Some(p) => self.svc.can_edit(user, &p),
            None => false,
        }
    }
}

// ── Seed quyền của module + gán theo vai trò mặc định ────────────────────────────────────────
/// Gieo 5 quyền news.* + gán theo vai trò (roleDefaults của module Node). Idempotent.
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let perms = [
        (PERM_POST, "Đăng thông báo, tin trên Bảng tin"),
        (PERM_MANAGE, "Quản lý Bảng tin: chuyên mục, sửa/ẩn/xóa mọi bài"),
        (PERM_PAGES, "Sửa trang Đơn vị"),
        (PERM_REPORT, "Xem báo cáo tương tác Bảng tin"),
        (PERM_KB, "Quản lý Kho tri thức"),
    ];
    for (code, desc) in perms {
        sqlx::query(
            "INSERT INTO permissions (code, module, name, description) VALUES (?, 'news', ?, ?) \
             ON CONFLICT (code) DO NOTHING",
        )
        .bind(code)
        .bind(desc)
        .bind(desc)
        .execute(pg)
        .await?;
    }
    // roleDefaults: director/hr = tất cả; manager = post; clerk = post+kb; staff = không.
    let grants: [(&str, &[&str]); 4] = [
        ("director", &[PERM_POST, PERM_MANAGE, PERM_PAGES, PERM_REPORT, PERM_KB]),
        ("hr", &[PERM_POST, PERM_MANAGE, PERM_PAGES, PERM_REPORT, PERM_KB]),
        ("manager", &[PERM_POST]),
        ("clerk", &[PERM_POST, PERM_KB]),
    ];
    for (role_code, codes) in grants {
        for code in codes {
            sqlx::query(
                "INSERT INTO role_permissions (role_id, perm_code) \
                 SELECT r.id, ? FROM roles r WHERE r.code = ? ON CONFLICT DO NOTHING",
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
    Router::new()
        .route("/api/news", get(list).post(create))
        .route("/api/news/{id}", get(detail))
        .route("/api/news/{id}/read", post(mark_read))
        .route("/api/news/{id}/like", post(like).delete(unlike))
        .route("/api/news/categories", get(list_categories).post(create_category))
}

fn ise() -> Response {
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}

#[derive(sqlx::FromRow)]
struct FeedRow {
    id: i64,
    #[sqlx(rename = "type")]
    type_: String,
    title: String,
    pinned: bool,
    important: bool,
    publish_at: Option<String>,
    author_name: Option<String>,
    category_name: Option<String>,
    category_color: Option<String>,
    like_count: i64,
    comment_count: i64,
    liked: bool,
    read_at: Option<String>,
    confirmed_at: Option<String>,
}

fn feed_json(r: FeedRow) -> Value {
    json!({
        "id": r.id, "type": r.type_, "title": r.title, "pinned": r.pinned, "important": r.important,
        "publish_at": r.publish_at, "author_name": r.author_name,
        "category_name": r.category_name, "category_color": r.category_color,
        "like_count": r.like_count, "comment_count": r.comment_count, "liked": r.liked,
        "read_at": r.read_at, "confirmed_at": r.confirmed_at,
        "unread": r.read_at.is_none(),
    })
}

/// GET /api/news — dòng tin: bài đã phát hành mà người dùng xem được (data-scope theo phòng).
async fn list(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
) -> Result<Response, Response> {
    let user = user.0;
    let is_mgr = user.is_admin || st.news.is_manager(&user);
    let dept_ids = st.news.audience_dept_ids(&user).await.map_err(|_| ise())?;
    // Điều khoản "bài gửi phòng mình" dựng IN (?,…) động (SQLite không bind mảng); rỗng ⇒ '0' (sai).
    let dept_clause = if dept_ids.is_empty() {
        "0".to_string()
    } else {
        let ph = dept_ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        format!(
            "EXISTS (SELECT 1 FROM news_post_depts pd WHERE pd.post_id = p.id AND pd.department_id IN ({ph}))"
        )
    };
    // comment_count: bảng `comments` (per-object) CHƯA port/CHƯA có trong app.db ⇒ tạm 0 (đợt sau).
    let sql = format!(
        "SELECT p.id, p.type, p.title, p.pinned, p.important, p.publish_at AS publish_at, \
            u.full_name AS author_name, c.name AS category_name, c.color AS category_color, \
            (SELECT count(*) FROM news_likes l WHERE l.post_id = p.id) AS like_count, \
            0 AS comment_count, \
            EXISTS (SELECT 1 FROM news_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked, \
            r.read_at AS read_at, r.confirmed_at AS confirmed_at \
         FROM news_posts p \
         LEFT JOIN users u ON u.id = p.author_id \
         LEFT JOIN news_categories c ON c.id = p.category_id \
         LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ? \
         WHERE p.deleted_at IS NULL AND p.status = 'published' AND p.publish_at <= datetime('now','localtime') \
           AND (? OR p.audience = 'all' OR p.author_id = ? OR {dept_clause}) \
         ORDER BY p.pinned DESC, p.publish_at DESC, p.id DESC LIMIT 50"
    );
    // Bind đúng thứ tự dấu ? xuất hiện: liked(user.id) → join read(user.id) → is_mgr → author(user.id) → từng phòng.
    let mut q = sqlx::query_as::<_, FeedRow>(sqlx::AssertSqlSafe(sql))
        .bind(user.id)
        .bind(user.id)
        .bind(is_mgr)
        .bind(user.id);
    for d in &dept_ids {
        q = q.bind(*d);
    }
    let rows: Vec<FeedRow> = q.fetch_all(&st.pg).await.map_err(|_| ise())?;
    Ok(Json(json!({ "posts": rows.into_iter().map(feed_json).collect::<Vec<_>>() })).into_response())
}

/// GET /api/news/{id} — chi tiết một bài (kiểm per-object canView) + đánh dấu đã đọc.
async fn detail(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    let user = user.0;
    let Some(p) = st.news.get(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy bài viết"));
    };
    if !st.news.can_view(&user, &p).await.map_err(|_| ise())? {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem bài viết này"));
    }
    // Đánh dấu đã đọc (không ghi đè confirmed_at đã có).
    let _ = sqlx::query(
        "INSERT INTO news_reads (post_id, user_id, read_at) VALUES (?, ?, datetime('now','localtime')) \
         ON CONFLICT (post_id, user_id) DO UPDATE SET read_at = COALESCE(read_at, datetime('now','localtime'))",
    )
    .bind(id)
    .bind(user.id)
    .execute(&st.pg)
    .await;

    let author_name: Option<String> =
        sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?")
            .bind(p.author_id)
            .fetch_optional(&st.pg)
            .await
            .ok()
            .flatten();
    let like_count: i64 = sqlx::query_scalar("SELECT count(*) FROM news_likes WHERE post_id = ?")
        .bind(id)
        .fetch_one(&st.pg)
        .await
        .unwrap_or(0);
    Ok(Json(json!({
        "id": p.id, "type": p.type_, "title": p.title, "body": p.body,
        "audience": p.audience, "pinned": p.pinned, "important": p.important,
        "allow_comments": p.allow_comments, "status": p.status, "publish_at": p.publish_at,
        "author_id": p.author_id, "author_name": author_name, "category_id": p.category_id,
        "view_count": p.view_count, "like_count": like_count,
        "can_edit": st.news.can_edit(&user, &p),
        "can_comment": st.news.can_comment(&user, &p).await.unwrap_or(false),
    }))
    .into_response())
}

#[derive(Deserialize)]
struct CreateReq {
    #[serde(default = "default_type")]
    r#type: String,
    title: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    category_id: Option<i64>,
    #[serde(default = "audience_all")]
    audience: String,
    #[serde(default)]
    dept_ids: Vec<i64>,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    important: bool,
    #[serde(default = "yes")]
    allow_comments: bool,
}
fn default_type() -> String {
    "post".into()
}
fn audience_all() -> String {
    "all".into()
}
fn yes() -> bool {
    true
}

/// POST /api/news — tạo bài. Kiểm CSRF + quyền đăng theo loại; important/pinned chỉ người đăng
/// chính thức / quản lý mới đặt được; audience='depts' cần danh sách phòng hợp lệ.
async fn create(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    headers: HeaderMap,
    Json(b): Json<CreateReq>,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    let type_ = b.r#type.trim();
    if !POST_TYPES.contains(&type_) {
        return Err(err(StatusCode::BAD_REQUEST, "loại bài không hợp lệ"));
    }
    if !st.news.can_post_type(&user, type_) {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền đăng loại bài này"));
    }
    let title = b.title.trim();
    if title.is_empty() || title.chars().count() > 300 {
        return Err(err(StatusCode::BAD_REQUEST, "tiêu đề bắt buộc, tối đa 300 ký tự"));
    }
    let official = st.news.can_publish_official(&user);
    let important = b.important && official && IMPORTANT_TYPES.contains(&type_);
    let pinned = b.pinned && st.news.is_manager(&user);

    // Kiểm chuyên mục + đối tượng nhận.
    if let Some(cid) = b.category_id {
        let ok: Option<(i64,)> =
            sqlx::query_as("SELECT id FROM news_categories WHERE id = ? AND deleted_at IS NULL")
                .bind(cid)
                .fetch_optional(&st.pg)
                .await
                .map_err(|_| ise())?;
        if ok.is_none() {
            return Err(err(StatusCode::BAD_REQUEST, "chuyên mục không tồn tại"));
        }
    }
    let depts: Vec<i64> = b.dept_ids.iter().copied().filter(|d| *d > 0).collect();
    let audience = if b.audience == "depts" { "depts" } else { "all" };
    if audience == "depts" {
        if depts.is_empty() {
            return Err(err(StatusCode::BAD_REQUEST, "cần chọn ít nhất một phòng nhận"));
        }
        let ph = depts.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let mut q = sqlx::query_as::<_, (i64,)>(sqlx::AssertSqlSafe(format!(
            "SELECT id FROM departments WHERE deleted_at IS NULL AND id IN ({ph})"
        )));
        for d in &depts {
            q = q.bind(*d);
        }
        let ok: Vec<(i64,)> = q.fetch_all(&st.pg).await.map_err(|_| ise())?;
        if ok.len() != depts.len() {
            return Err(err(StatusCode::BAD_REQUEST, "phòng nhận không hợp lệ"));
        }
    }

    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    let (post_id,): (i64,) = sqlx::query_as(
        "INSERT INTO news_posts (type, category_id, title, body, audience, pinned, important, \
            allow_comments, status, publish_at, author_id, created_by, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'published', datetime('now','localtime'), ?, ?, datetime('now','localtime')) RETURNING id",
    )
    .bind(type_)
    .bind(b.category_id)
    .bind(title)
    .bind(b.body.as_deref())
    .bind(audience)
    .bind(pinned)
    .bind(important)
    .bind(b.allow_comments)
    .bind(user.id)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ise())?;
    if audience == "depts" {
        for d in &depts {
            sqlx::query(
                "INSERT INTO news_post_depts (post_id, department_id) VALUES (?, ?) \
                 ON CONFLICT DO NOTHING",
            )
            .bind(post_id)
            .bind(d)
            .execute(&mut *tx)
            .await
            .map_err(|_| ise())?;
        }
    }
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "id": post_id })).into_response())
}

#[derive(Deserialize)]
struct ReadReq {
    #[serde(default)]
    confirm: bool,
}

/// POST /api/news/{id}/read — đánh dấu đã đọc (confirm=true: xác nhận bài quan trọng).
async fn mark_read(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    body: Option<Json<ReadReq>>,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    let confirm = body.map(|b| b.confirm).unwrap_or(false);
    let Some(p) = st.news.get(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy bài viết"));
    };
    if !st.news.can_view(&user, &p).await.map_err(|_| ise())? {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem bài viết này"));
    }
    sqlx::query(
        "INSERT INTO news_reads (post_id, user_id, read_at, confirmed_at) \
         VALUES (?, ?, datetime('now','localtime'), CASE WHEN ? THEN datetime('now','localtime') ELSE NULL END) \
         ON CONFLICT (post_id, user_id) DO UPDATE SET \
           read_at = COALESCE(read_at, datetime('now','localtime')), \
           confirmed_at = COALESCE(confirmed_at, CASE WHEN ? THEN datetime('now','localtime') ELSE NULL END)",
    )
    .bind(id)
    .bind(user.id)
    .bind(confirm)
    .bind(confirm)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true })).into_response())
}

async fn require_viewable(
    st: &AppState,
    user: &User,
    id: i64,
) -> Result<PostRow, Response> {
    let Some(p) = st.news.get(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy bài viết"));
    };
    if !st.news.can_view(user, &p).await.map_err(|_| ise())? {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem bài viết này"));
    }
    Ok(p)
}

/// POST /api/news/{id}/like — thích bài.
async fn like(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    require_viewable(&st, &user, id).await?;
    sqlx::query(
        "INSERT INTO news_likes (post_id, user_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
    )
    .bind(id)
    .bind(user.id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "liked": true })).into_response())
}

/// DELETE /api/news/{id}/like — bỏ thích.
async fn unlike(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    sqlx::query("DELETE FROM news_likes WHERE post_id = ? AND user_id = ?")
        .bind(id)
        .bind(user.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "liked": false })).into_response())
}

/// GET /api/news/categories — danh sách chuyên mục kèm số bài.
async fn list_categories(State(st): State<AppState>, _user: crate::auth::AuthUser) -> Response {
    let rows: Vec<(i64, String, Option<String>, Option<String>, i32, i64)> = match sqlx::query_as(
        "SELECT c.id, c.name, c.description, c.color, c.sort_order, \
            (SELECT count(*) FROM news_posts p WHERE p.category_id = c.id AND p.deleted_at IS NULL) AS post_count \
         FROM news_categories c WHERE c.deleted_at IS NULL ORDER BY c.sort_order, c.name",
    )
    .fetch_all(&st.pg)
    .await
    {
        Ok(r) => r,
        Err(_) => return ise(),
    };
    let cats: Vec<Value> = rows
        .into_iter()
        .map(|(id, name, description, color, sort_order, post_count)| {
            json!({ "id": id, "name": name, "description": description, "color": color,
                    "sort_order": sort_order, "post_count": post_count })
        })
        .collect();
    Json(json!({ "categories": cats })).into_response()
}

#[derive(Deserialize)]
struct CategoryReq {
    name: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    color: Option<String>,
    #[serde(default)]
    sort_order: Option<i32>,
}

/// POST /api/news/categories — tạo chuyên mục (cần quyền news.manage).
async fn create_category(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    headers: HeaderMap,
    Json(b): Json<CategoryReq>,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    forbid_unless(&user, PERM_MANAGE)?;
    let name = b.name.trim();
    if name.is_empty() || name.chars().count() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "tên chuyên mục bắt buộc, tối đa 120 ký tự"));
    }
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO news_categories (name, description, color, sort_order, created_by, created_at) \
         VALUES (?, ?, ?, COALESCE(?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM news_categories)), ?, datetime('now','localtime')) \
         RETURNING id",
    )
    .bind(name)
    .bind(b.description.as_deref())
    .bind(b.color.as_deref())
    .bind(b.sort_order)
    .bind(user.id)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "id": id })).into_response())
}
