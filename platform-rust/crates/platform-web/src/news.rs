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
use axum::routing::{delete, get, post, put};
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
        .route("/api/news/trash", get(trash_list))
        .route("/api/news/{id}", get(detail).put(update_post).delete(delete_post))
        .route("/api/news/{id}/pin", post(pin_post))
        .route("/api/news/{id}/restore", post(restore_post))
        .route("/api/news/{id}/purge", delete(purge_post))
        .route("/api/news/{id}/read", post(mark_read))
        .route("/api/news/{id}/like", post(like).delete(unlike))
        .route("/api/news/categories", get(list_categories).post(create_category))
        .route(
            "/api/news/categories/{cid}",
            put(update_category).delete(delete_category),
        )
}

/// Nhãn loại bài (phần lõi) để hiển thị trong thùng rác.
fn type_label(t: &str) -> &'static str {
    match t {
        "announcement" => "Thông báo",
        "question" => "Câu hỏi",
        "idea" => "Ý tưởng",
        _ => "Bài viết",
    }
}

const TRASH_DAYS: i64 = 30;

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
    // comment_count: đếm từ bảng `comments` dùng chung (0003_comments.sql). Rust chỉ ĐỌC để đếm;
    // route /api/comments vẫn do Node phục vụ cho tới khi lõi comments được port.
    let sql = format!(
        "SELECT p.id, p.type, p.title, p.pinned, p.important, p.publish_at AS publish_at, \
            u.full_name AS author_name, c.name AS category_name, c.color AS category_color, \
            (SELECT count(*) FROM news_likes l WHERE l.post_id = p.id) AS like_count, \
            (SELECT count(*) FROM comments cm WHERE cm.entity = 'news_post' AND cm.entity_id = p.id \
                AND cm.deleted_at IS NULL) AS comment_count, \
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

#[derive(Deserialize)]
struct UpdateReq {
    title: Option<String>,
    body: Option<String>,
    category_id: Option<i64>,
    audience: Option<String>,
    #[serde(default)]
    dept_ids: Option<Vec<i64>>,
    important: Option<bool>,
    pinned: Option<bool>,
    allow_comments: Option<bool>,
    status: Option<String>,
    publish_at: Option<String>,
}

const STATUSES: &[&str] = &["draft", "published", "hidden"];

/// Nạp bài để SỬA: tồn tại + chưa xóa + người này được sửa (tác giả / quản trị / quản lý Bảng tin).
async fn load_editable(st: &AppState, user: &User, id: i64) -> Result<PostRow, Response> {
    let p = st
        .news
        .get(id)
        .await
        .map_err(|_| ise())?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "không tìm thấy bài"))?;
    if !st.news.can_edit(user, &p) {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền sửa bài này"));
    }
    Ok(p)
}

/// PUT /api/news/{id} — sửa trường lõi của bài. KHÔNG gồm kênh/bình chọn/sự kiện/duyệt (đợt sau).
async fn update_post(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<UpdateReq>,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    let p = load_editable(&st, &user, id).await?;
    let official = st.news.can_publish_official(&user);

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
    if let Some(t) = &b.title {
        if t.trim().is_empty() || t.trim().chars().count() > 300 {
            return Err(err(StatusCode::BAD_REQUEST, "tiêu đề bắt buộc, tối đa 300 ký tự"));
        }
    }
    // Đối tượng nhận (nếu đổi): 'depts' cần phòng hợp lệ; 'all' ⇒ xóa phòng nhận.
    let mut new_audience: Option<&str> = None;
    let mut new_depts: Option<Vec<i64>> = None;
    if let Some(a) = &b.audience {
        let a = if a == "depts" { "depts" } else { "all" };
        new_audience = Some(a);
        if a == "depts" {
            let depts: Vec<i64> = b
                .dept_ids
                .clone()
                .unwrap_or_default()
                .into_iter()
                .filter(|d| *d > 0)
                .collect();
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
            let okd: Vec<(i64,)> = q.fetch_all(&st.pg).await.map_err(|_| ise())?;
            if okd.len() != depts.len() {
                return Err(err(StatusCode::BAD_REQUEST, "phòng nhận không hợp lệ"));
            }
            new_depts = Some(depts);
        } else {
            new_depts = Some(vec![]);
        }
    }

    // Dựng UPDATE động CHỈ với trường được gửi (QueryBuilder tự ra placeholder theo dialect).
    let mut qb: sqlx::QueryBuilder<sqlx::Sqlite> = sqlx::QueryBuilder::new(
        "UPDATE news_posts SET updated_at = datetime('now','localtime'), updated_by = ",
    );
    qb.push_bind(user.id);
    if let Some(t) = &b.title {
        qb.push(", title = ").push_bind(t.trim().to_string());
    }
    if let Some(body) = &b.body {
        let v = body.trim();
        if v.is_empty() {
            qb.push(", body = NULL");
        } else {
            qb.push(", body = ").push_bind(v.to_string());
        }
    }
    if b.category_id.is_some() {
        qb.push(", category_id = ").push_bind(b.category_id);
    }
    if let Some(a) = new_audience {
        qb.push(", audience = ").push_bind(a.to_string());
    }
    if official {
        if let Some(pin) = b.pinned {
            qb.push(", pinned = ").push_bind(pin);
        }
        if let Some(imp) = b.important {
            let v = imp && IMPORTANT_TYPES.contains(&p.type_.as_str());
            qb.push(", important = ").push_bind(v);
        }
    }
    if p.type_ != "question" {
        if let Some(ac) = b.allow_comments {
            qb.push(", allow_comments = ").push_bind(ac);
        }
    }
    let mut final_status = p.status.clone();
    if let Some(s) = &b.status {
        if !STATUSES.contains(&s.as_str()) {
            return Err(err(StatusCode::BAD_REQUEST, "trạng thái không hợp lệ"));
        }
        qb.push(", status = ").push_bind(s.clone());
        final_status = s.clone();
    }
    if let Some(pa) = &b.publish_at {
        qb.push(", publish_at = ").push_bind(pa.clone());
    }
    // Đăng mà chưa đặt giờ ⇒ đăng ngay.
    if final_status == "published" {
        let has_pub = b
            .publish_at
            .as_ref()
            .map(|s| !s.is_empty())
            .unwrap_or(p.publish_at.is_some());
        if !has_pub {
            qb.push(", publish_at = datetime('now','localtime')");
        }
    }
    qb.push(" WHERE id = ")
        .push_bind(p.id)
        .push(" AND deleted_at IS NULL");

    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    qb.build().execute(&mut *tx).await.map_err(|_| ise())?;
    if let Some(depts) = new_depts {
        sqlx::query("DELETE FROM news_post_depts WHERE post_id = ?")
            .bind(p.id)
            .execute(&mut *tx)
            .await
            .map_err(|_| ise())?;
        for d in &depts {
            sqlx::query(
                "INSERT INTO news_post_depts (post_id, department_id) VALUES (?, ?) \
                 ON CONFLICT DO NOTHING",
            )
            .bind(p.id)
            .bind(*d)
            .execute(&mut *tx)
            .await
            .map_err(|_| ise())?;
        }
    }
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "status": final_status })).into_response())
}

/// DELETE /api/news/{id} — xóa mềm (vào thùng rác 30 ngày). news_posts không có cột deleted_by.
async fn delete_post(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    let p = load_editable(&st, &user, id).await?;
    sqlx::query(
        "UPDATE news_posts SET deleted_at = datetime('now','localtime'), \
         updated_by = ?, updated_at = datetime('now','localtime') WHERE id = ?",
    )
    .bind(user.id)
    .bind(p.id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "trash_days": 30 })).into_response())
}

#[derive(Deserialize)]
struct PinReq {
    #[serde(default)]
    pinned: bool,
}

/// POST /api/news/{id}/pin — ghim / bỏ ghim (cần quyền đăng tin chính thức).
async fn pin_post(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<PinReq>,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    let p = load_editable(&st, &user, id).await?;
    if !st.news.can_publish_official(&user) {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền ghim bài"));
    }
    sqlx::query(
        "UPDATE news_posts SET pinned = ?, updated_by = ?, \
         updated_at = datetime('now','localtime') WHERE id = ?",
    )
    .bind(b.pinned)
    .bind(user.id)
    .bind(p.id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "pinned": b.pinned })).into_response())
}

/// GET /api/news/trash — thùng rác: bài đã xóa mềm mà mình là tác giả, hoặc mình là quản lý/admin.
async fn trash_list(State(st): State<AppState>, user: crate::auth::AuthUser) -> Response {
    let user = user.0;
    let mgr = st.news.is_manager(&user);
    let rows: Vec<(i64, String, String, i64, Option<String>, Option<String>, i64)> =
        match sqlx::query_as(
            "SELECT p.id, p.title, p.type, p.author_id, p.deleted_at, a.full_name AS author_name, \
                max(0, ? - CAST(julianday('now','localtime') - julianday(p.deleted_at) AS INTEGER)) AS days_left \
             FROM news_posts p LEFT JOIN users a ON a.id = p.author_id \
             WHERE p.deleted_at IS NOT NULL ORDER BY p.deleted_at DESC",
        )
        .bind(TRASH_DAYS)
        .fetch_all(&st.pg)
        .await
        {
            Ok(r) => r,
            Err(_) => return ise(),
        };
    let items: Vec<Value> = rows
        .iter()
        .filter(|(_, _, _, author_id, _, _, _)| *author_id == user.id || mgr)
        .map(|(id, title, type_, _author_id, deleted_at, author_name, days_left)| {
            json!({
                "kind": "post", "id": id, "title": title,
                "type_name": type_label(type_), "author_name": author_name,
                "deleted_at": deleted_at, "days_left": days_left,
            })
        })
        .collect();
    Json(json!({ "items": items, "trash_days": TRASH_DAYS })).into_response()
}

/// Nạp bài ĐÃ xóa mềm trong thùng rác + kiểm quyền (tác giả hoặc quản lý). Trả author_id.
async fn load_trashed(st: &AppState, user: &User, id: i64) -> Result<(), Response> {
    let row: Option<(i64,)> =
        sqlx::query_as("SELECT author_id FROM news_posts WHERE id = ? AND deleted_at IS NOT NULL")
            .bind(id)
            .fetch_optional(&st.pg)
            .await
            .map_err(|_| ise())?;
    let Some((author_id,)) = row else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy mục trong thùng rác"));
    };
    if author_id != user.id && !st.news.is_manager(user) {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền với mục này"));
    }
    Ok(())
}

/// POST /api/news/{id}/restore — khôi phục bài từ thùng rác.
async fn restore_post(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    load_trashed(&st, &user, id).await?;
    sqlx::query(
        "UPDATE news_posts SET deleted_at = NULL, updated_by = ?, \
         updated_at = datetime('now','localtime') WHERE id = ?",
    )
    .bind(user.id)
    .bind(id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// DELETE /api/news/{id}/purge — xóa VĨNH VIỄN bài trong thùng rác (kèm phòng nhận/đã đọc/thích/bình luận).
async fn purge_post(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    load_trashed(&st, &user, id).await?;
    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    for sql in [
        "DELETE FROM news_post_depts WHERE post_id = ?",
        "DELETE FROM news_reads WHERE post_id = ?",
        "DELETE FROM news_likes WHERE post_id = ?",
    ] {
        sqlx::query(sql).bind(id).execute(&mut *tx).await.map_err(|_| ise())?;
    }
    sqlx::query("DELETE FROM comments WHERE entity = 'news_post' AND entity_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|_| ise())?;
    sqlx::query("DELETE FROM news_posts WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(|_| ise())?;
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true })).into_response())
}

#[derive(Deserialize)]
struct CatUpdateReq {
    name: Option<String>,
    description: Option<String>,
    color: Option<String>,
    sort_order: Option<i32>,
}

/// PUT /api/news/categories/{cid} — sửa chuyên mục (cần quyền quản lý Bảng tin).
async fn update_category(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(cid): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<CatUpdateReq>,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    forbid_unless(&user, PERM_MANAGE)?;
    let exists: Option<(i64,)> =
        sqlx::query_as("SELECT id FROM news_categories WHERE id = ? AND deleted_at IS NULL")
            .bind(cid)
            .fetch_optional(&st.pg)
            .await
            .map_err(|_| ise())?;
    if exists.is_none() {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy chuyên mục"));
    }
    let mut qb: sqlx::QueryBuilder<sqlx::Sqlite> = sqlx::QueryBuilder::new(
        "UPDATE news_categories SET updated_at = datetime('now','localtime')",
    );
    if let Some(name) = &b.name {
        let v = name.trim();
        if v.is_empty() || v.chars().count() > 150 {
            return Err(err(StatusCode::BAD_REQUEST, "tên chuyên mục bắt buộc, tối đa 150 ký tự"));
        }
        qb.push(", name = ").push_bind(v.to_string());
    }
    if let Some(desc) = &b.description {
        qb.push(", description = ").push_bind(desc.clone());
    }
    if let Some(color) = &b.color {
        qb.push(", color = ").push_bind(color.clone());
    }
    if let Some(so) = b.sort_order {
        qb.push(", sort_order = ").push_bind(so);
    }
    qb.push(" WHERE id = ").push_bind(cid);
    qb.build().execute(&st.pg).await.map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// DELETE /api/news/categories/{cid} — xóa mềm chuyên mục (cần quyền quản lý Bảng tin).
async fn delete_category(
    State(st): State<AppState>,
    user: crate::auth::AuthUser,
    Path(cid): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    let user = user.0;
    if !csrf_ok(&headers) {
        return Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"));
    }
    forbid_unless(&user, PERM_MANAGE)?;
    let res = sqlx::query(
        "UPDATE news_categories SET deleted_at = datetime('now','localtime') \
         WHERE id = ? AND deleted_at IS NULL",
    )
    .bind(cid)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    if res.rows_affected() == 0 {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy chuyên mục"));
    }
    Ok(Json(json!({ "ok": true })).into_response())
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
