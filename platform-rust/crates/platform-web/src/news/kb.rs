//! Kho tri thức (bài, phiên bản, nhãn, theo dõi) và Thư viện tài liệu.

use super::*;
use axum::extract::{Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use std::collections::HashMap;

type St = State<AppState>;
type Q = Query<HashMap<String, String>>;

pub async fn files_of(svc: &NewsService, entity: &str, id: i64) -> Result<Vec<Value>, sqlx::Error> {
    svc.all(
        "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, f.entity_id, u.full_name AS uploaded_by_name \
         FROM files f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.entity = ? AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id",
        &p![entity, id],
    )
    .await
}

/// Nhãn: cắt khoảng trắng, chữ thường, ≤40 ký tự, tối đa 15, khử trùng.
pub fn norm_tags(v: &Value) -> Vec<String> {
    let raw: Vec<String> = match v {
        Value::Array(a) => a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect(),
        Value::String(x) => x.split([',', ';']).map(str::to_string).collect(),
        _ => vec![],
    };
    let mut out: Vec<String> = vec![];
    for t in raw {
        let t: String = t.replace(',', " ").split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase().chars().take(40).collect();
        if !t.is_empty() && !out.contains(&t) && out.len() < 15 {
            out.push(t);
        }
    }
    out
}
pub fn tag_str(tags: &[String]) -> Option<String> {
    (!tags.is_empty()).then(|| format!(",{},", tags.join(",")))
}
fn tag_list(v: &str) -> Vec<&str> {
    v.split(',').filter(|x| !x.is_empty()).collect()
}

async fn article(svc: &NewsService, id: i64) -> Result<Option<Value>, sqlx::Error> {
    svc.one("SELECT * FROM news_kb_articles WHERE id = ? AND deleted_at IS NULL", &p![id]).await
}
fn can_edit(svc: &NewsService, u: &User, a: &Value) -> bool {
    i(a, "author_id") == u.id || extra::is_kb_manager(svc, u)
}
const MSG_NO_PUBLISH: &str = "Chỉ người quản lý Kho tri thức được đăng bài tri thức, hãy gửi duyệt";
const MSG_LIVE_EDIT: &str = "Bài đã đăng: muốn sửa nội dung thì gửi duyệt lại hoặc lưu nháp";

async fn load(st: &AppState, u: &User, id: i64, edit: bool) -> Result<Value, E> {
    let a = article(&st.news, id).await?.ok_or_else(|| missing("Không tìm thấy bài tri thức"))?;
    if s(&a, "status") != "published" && !can_edit(&st.news, u, &a) {
        return Err(deny("Bài tri thức đang ở dạng nháp"));
    }
    if edit && !can_edit(&st.news, u, &a) {
        return Err(deny("Chỉ tác giả hoặc người quản lý Kho tri thức được sửa bài này"));
    }
    Ok(a)
}
pub async fn save_version(svc: &NewsService, id: i64, uid: i64, note: &str) -> Result<i64, sqlx::Error> {
    let v = svc.num("SELECT COALESCE(MAX(version), 0) + 1 FROM news_kb_versions WHERE article_id = ?", &p![id]).await?;
    svc.run(
        "INSERT INTO news_kb_versions (article_id, version, title, body, tags, category_id, note, created_by, created_at) \
         SELECT id, ?, title, body, tags, category_id, ?, ?, ? FROM news_kb_articles WHERE id = ?",
        &p![v, note, uid, now_str(), id],
    )
    .await?;
    svc.update("news_kb_articles", id, vec![("version", v.into())]).await?;
    Ok(v)
}

// ══ Chuyên mục tri thức ════════════════════════════════════════════════════════════════════
fn require_kb(st: &AppState, u: &User) -> Result<(), E> {
    if extra::is_kb_manager(&st.news, u) { Ok(()) } else { Err(deny("Chỉ người quản lý Kho tri thức được thực hiện thao tác này")) }
}
pub async fn categories(State(st): St, _u: crate::auth::AuthUser) -> R {
    ok(json!(st
        .news
        .all(
            "SELECT c.*, (SELECT COUNT(*) FROM news_kb_articles a WHERE a.category_id = c.id AND a.deleted_at IS NULL AND a.status = 'published') AS article_count \
             FROM news_kb_categories c WHERE c.deleted_at IS NULL ORDER BY c.sort_order, c.name",
            &[],
        )
        .await?))
}
fn category_cols(b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "name", 150, "Tên chuyên mục")? {
        if v.is_empty() {
            return Err(bad("Tên chuyên mục là bắt buộc"));
        }
        cols.push(("name", v.into()));
    }
    if let Some(v) = opt_str(b, "description", 1000, "Mô tả")? {
        cols.push(("description", Some(v).filter(|x| !x.is_empty()).into()));
    }
    if let Some(v) = opt_int(b, "sort_order") {
        cols.push(("sort_order", v.into()));
    }
    Ok(cols)
}
pub async fn category_create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    require_kb(&st, &u)?;
    let name = req_str(&b, "name", 150, "Tên chuyên mục")?;
    let mut cols = category_cols(&b)?;
    cols.extend([("created_by", u.id.into()), ("created_at", now_str().into()), ("updated_at", now_str().into())]);
    let id = st.news.insert("news_kb_categories", cols).await?;
    st.news.audit(Some(u.id), "news.kb_category.create", "news_kb_category", id, &format!("Thêm chuyên mục tri thức: {name}")).await;
    ok(json!({ "id": id }))
}
async fn category(st: &AppState, id: i64) -> Result<Value, E> {
    st.news.one("SELECT * FROM news_kb_categories WHERE id = ? AND deleted_at IS NULL", &p![id]).await?.ok_or_else(|| missing("Không tìm thấy chuyên mục"))
}
pub async fn category_update(State(st): St, Mu(u): Mu, Path(tid): Path<i64>, Body(b): Body) -> R {
    require_kb(&st, &u)?;
    category(&st, tid).await?;
    let mut cols = category_cols(&b)?;
    cols.push(("updated_at", now_str().into()));
    st.news.update("news_kb_categories", tid, cols).await?;
    st.news.audit(Some(u.id), "news.kb_category.update", "news_kb_category", tid, "Sửa chuyên mục tri thức").await;
    ok(json!({ "ok": true }))
}
pub async fn category_delete(State(st): St, Mu(u): Mu, Path(tid): Path<i64>) -> R {
    require_kb(&st, &u)?;
    let c = category(&st, tid).await?;
    st.news.update("news_kb_categories", tid, vec![("deleted_at", now_str().into()), ("updated_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news.kb_category.delete", "news_kb_category", tid, &format!("Xóa chuyên mục tri thức: {}", s(&c, "name"))).await;
    ok(json!({ "ok": true }))
}

// ══ Bài tri thức ═══════════════════════════════════════════════════════════════════════════
pub async fn tags(State(st): St, _u: crate::auth::AuthUser) -> R {
    let mut count: HashMap<String, i64> = HashMap::new();
    for a in st.news.all("SELECT tags FROM news_kb_articles WHERE deleted_at IS NULL AND status = 'published' AND tags IS NOT NULL", &[]).await? {
        for t in tag_list(&s(&a, "tags")) {
            *count.entry(t.to_string()).or_default() += 1;
        }
    }
    let mut list: Vec<(String, i64)> = count.into_iter().collect();
    list.sort_by_key(|x| (-x.1, unaccent(&x.0)));
    ok(json!(list.into_iter().take(60).map(|(tag, n)| json!({ "tag": tag, "count": n })).collect::<Vec<_>>()))
}

/// Đoạn trích quanh từ khóa (theo ký tự, không cắt giữa UTF-8).
fn snippet(text: &str, needle: &str) -> Option<String> {
    let at = text.find(needle)?;
    let before = text[..at].chars().count();
    Some(text.chars().skip(before.saturating_sub(60)).take(needle.chars().count() + 140).collect())
}

pub async fn list(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    let u = u.0;
    let get = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let (page, size, offset) = posts::page_of(&q, 20, 100);
    let mut w: Vec<&str> = vec!["a.deleted_at IS NULL"];
    let mut ps: Vec<P> = vec![];
    let manager = extra::is_kb_manager(&st.news, &u);
    if matches!(get("status"), "draft" | "review") {
        w.push(if get("status") == "draft" { "a.status = 'draft'" } else { "a.status = 'review'" });
        if !manager {
            w.push("a.author_id = ?");
            ps.push(P::I(u.id));
        }
    } else {
        w.push("(a.status = 'published' OR a.author_id = ?)");
        ps.push(P::I(u.id));
    }
    if !get("category_id").is_empty() {
        w.push("a.category_id = ?");
        ps.push(P::I(get("category_id").parse().unwrap_or(0)));
    }
    if !get("tag").is_empty() {
        w.push("a.tags LIKE ?");
        ps.push(format!("%,{},%", get("tag").to_lowercase().replace(['%', '_'], "")).into());
    }
    if get("mine") == "1" {
        w.push("a.author_id = ?");
        ps.push(P::I(u.id));
    }
    if get("following") == "1" {
        w.push("EXISTS (SELECT 1 FROM news_follows f WHERE f.target_type = 'kb' AND f.target_id = a.id AND f.user_id = ?)");
        ps.push(P::I(u.id));
    }
    let sql = format!(
        "SELECT a.id, a.title, a.category_id, a.tags, a.version, a.status, a.author_id, a.view_count, a.updated_at, a.published_at, a.source_post_id, \
           a.body_text, c.name AS category_name, u.full_name AS author_name, \
           (SELECT COUNT(*) FROM news_follows f WHERE f.target_type = 'kb' AND f.target_id = a.id) AS follower_count, \
           (SELECT COUNT(*) FROM files fl WHERE fl.entity = 'news_kb' AND fl.entity_id = a.id AND fl.deleted_at IS NULL) AS file_count \
         FROM news_kb_articles a LEFT JOIN news_kb_categories c ON c.id = a.category_id LEFT JOIN users u ON u.id = a.author_id \
         WHERE {} ORDER BY a.updated_at DESC, a.id DESC",
        w.join(" AND ")
    );
    let mut rows = st.news.all(&sql, &ps).await?;
    let needle = unaccent(get("q").trim());
    if !needle.is_empty() {
        rows.retain(|a| unaccent(&format!("{} {}", s(a, "title"), s(a, "tags"))).contains(&needle) || s(a, "body_text").contains(&needle));
    }
    let total = rows.len();
    let mut items = vec![];
    for mut a in rows.into_iter().skip(offset as usize).take(size as usize) {
        let text = s(&a, "body_text");
        a.as_object_mut().map(|o| o.remove("body_text"));
        a["tags"] = json!(tag_list(&s(&a, "tags")));
        if !needle.is_empty() {
            a["match"] = json!(snippet(&text, &needle));
        }
        let body = st.news.one("SELECT body FROM news_kb_articles WHERE id = ?", &p![i(&a, "id")]).await?.map(|r| s(&r, "body")).unwrap_or_default();
        a["excerpt"] = json!(html::to_text(&body).chars().take(280).collect::<String>());
        items.push(a);
    }
    ok(json!({ "items": items, "total": total, "page": page, "size": size, "can_manage": manager }))
}

async fn article_cols(st: &AppState, b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "title", 300, "Tiêu đề")? {
        if v.is_empty() {
            return Err(bad("Tiêu đề là bắt buộc"));
        }
        cols.push(("title", v.into()));
    }
    if let Some(v) = b.get("body") {
        let raw = v.as_str().unwrap_or("");
        if raw.len() > 2_000_000 {
            return Err(bad("Nội dung quá dài"));
        }
        let body = html::sanitize(raw);
        cols.push(("body_text", unaccent(&html::to_text(&body)).chars().take(200_000).collect::<String>().into()));
        cols.push(("body", body.into()));
    }
    if b.get("category_id").is_some() {
        let id = opt_int(b, "category_id").filter(|x| *x > 0);
        if let Some(id) = id {
            if !st.news.exists("SELECT 1 AS x FROM news_kb_categories WHERE id = ? AND deleted_at IS NULL", &p![id]).await? {
                return Err(bad("Chuyên mục tri thức không tồn tại"));
            }
        }
        cols.push(("category_id", id.into()));
    }
    if let Some(v) = b.get("tags") {
        cols.push(("tags", tag_str(&norm_tags(v)).into()));
    }
    Ok(cols)
}
fn status_of(b: &Value) -> Result<Option<String>, E> {
    Ok(match opt_str(b, "status", 20, "Trạng thái")?.filter(|x| !x.is_empty()) {
        Some(v) if v == "draft" || v == "review" || v == "published" => Some(v),
        Some(_) => return Err(bad("Trạng thái không hợp lệ")),
        None => None,
    })
}

pub async fn create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    let title = req_str(&b, "title", 300, "Tiêu đề")?;
    let note = opt_str(&b, "note", 500, "Ghi chú phiên bản")?.filter(|x| !x.is_empty());
    let manager = extra::is_kb_manager(&st.news, &u);
    let status = status_of(&b)?.unwrap_or_else(|| if manager { "published" } else { "review" }.into());
    if !manager && status == "published" {
        return Err(deny(MSG_NO_PUBLISH));
    }
    let files = ids_of(b.get("file_ids"));
    posts::check_files(&st, &u, &files).await?;
    let t = now_str();
    let mut cols = article_cols(&st, &b).await?;
    cols.extend([
        ("status", status.clone().into()),
        ("published_at", (status == "published").then(|| t.clone()).into()),
        ("author_id", u.id.into()),
        ("created_by", u.id.into()),
        ("created_at", t.clone().into()),
        ("updated_by", u.id.into()),
        ("updated_at", t.into()),
    ]);
    let id = st.news.insert("news_kb_articles", cols).await?;
    save_version(&st.news, id, u.id, note.as_deref().unwrap_or("Tạo bài")).await?;
    posts::attach(&st, &u, &files, "news_kb", id).await?;
    extra::set_follow(&st.news, "kb", id, u.id, true).await?;
    if status == "review" {
        submit_for_review(&st.news, id, &u).await?;
    }
    let verb = match status.as_str() {
        "draft" => "Lưu nháp",
        "review" => "Gửi duyệt",
        _ => "Đăng",
    };
    st.news.audit(Some(u.id), "news.kb.create", "news_kb", id, &format!("{verb} bài tri thức: {title}")).await;
    ok(json!({ "id": id }))
}

pub async fn detail(State(st): St, u: crate::auth::AuthUser, Path(kid): Path<i64>) -> R {
    let u = u.0;
    let mut a = load(&st, &u, kid, false).await?;
    st.news.run("UPDATE news_kb_articles SET view_count = view_count + 1 WHERE id = ?", &p![kid]).await?;
    a["view_count"] = json!(i(&a, "view_count") + 1);
    a["body"] = json!(html::sanitize(&s(&a, "body")));
    a["tags"] = json!(tag_list(&s(&a, "tags")));
    a.as_object_mut().map(|o| o.remove("body_text"));
    a["category_name"] = json!(st.news.one("SELECT name FROM news_kb_categories WHERE id = ?", &p![id_of(&a, "category_id")]).await?.map(|r| s(&r, "name")));
    a["author_name"] = json!(st.news.name_of(i(&a, "author_id")).await);
    a["updated_by_name"] = json!(st.news.name_of(i(&a, "updated_by")).await);
    a["files"] = json!(files_of(&st.news, "news_kb", kid).await?);
    let fl = st.news.followers("kb", kid).await?;
    a["follower_count"] = json!(fl.len());
    a["following"] = json!(fl.contains(&u.id));
    // Câu hỏi nguồn: chỉ lộ tiêu đề khi người đọc xem được câu hỏi.
    a["source_post"] = Value::Null;
    if let Some(pid) = id_of(&a, "source_post_id") {
        if let Ok(post) = st.news.viewable(&u, pid).await {
            a["source_post"] = json!({ "id": pid, "title": post["title"] });
        }
    }
    let edit = can_edit(&st.news, &u, &a);
    a["versions"] = json!(st
        .news
        .all(
            "SELECT v.id, v.version, v.title, v.note, v.created_at, u.full_name AS created_by_name FROM news_kb_versions v \
             LEFT JOIN users u ON u.id = v.created_by WHERE v.article_id = ? ORDER BY v.version DESC",
            &p![kid],
        )
        .await?);
    // Ý kiến trả lại là trao đổi giữa tác giả và người quản lý, không đưa cho người đọc.
    if !edit {
        a["review_note"] = Value::Null;
    }
    a["perm"] = json!({ "edit": edit, "delete": edit, "manage": extra::is_kb_manager(&st.news, &u) });
    ok(a)
}

pub async fn update(State(st): St, Mu(u): Mu, Path(kid): Path<i64>, Body(b): Body) -> R {
    let a = load(&st, &u, kid, true).await?;
    let note = opt_str(&b, "note", 500, "Ghi chú phiên bản")?.filter(|x| !x.is_empty());
    let status = status_of(&b)?;
    let files = ids_of(b.get("file_ids"));
    posts::check_files(&st, &u, &files).await?;
    let mut cols = article_cols(&st, &b).await?;
    let changed = cols.iter().any(|(k, v)| {
        let new = match v {
            P::S(x) => x.clone(),
            P::I(n) => n.to_string(),
            P::N => String::new(),
        };
        ["title", "body", "tags", "category_id"].contains(k) && new != s(&a, k)
    });
    let manager = extra::is_kb_manager(&st.news, &u);
    let old = s(&a, "status");
    let next = status.as_deref();
    if !manager && next == Some("published") {
        return Err(deny(MSG_NO_PUBLISH));
    }
    if old == "review" && next == Some("published") {
        return Err(bad("Bài đang chờ duyệt, người duyệt sẽ đăng khi duyệt"));
    }
    if !manager && old == "published" && (changed || !files.is_empty()) && !matches!(next, Some("draft" | "review")) {
        return Err(deny(MSG_LIVE_EDIT));
    }
    if old == "review" && next == Some("draft") {
        cols.push(("review_status", P::N));
    }
    let mut published = false;
    if let Some(v) = &status {
        cols.push(("status", v.clone().into()));
        if v == "published" && a["published_at"].is_null() {
            cols.push(("published_at", now_str().into()));
            published = true;
        }
    }
    cols.extend([("updated_by", u.id.into()), ("updated_at", now_str().into())]);
    st.news.update("news_kb_articles", kid, cols).await?;
    let mut version = i(&a, "version");
    if changed || published {
        let def = if published { "Đăng bài" } else { "Cập nhật" };
        version = save_version(&st.news, kid, u.id, note.as_deref().unwrap_or(def)).await?;
    }
    posts::attach(&st, &u, &files, "news_kb", kid).await?;
    if status.as_deref() == Some("review") && old != "review" {
        submit_for_review(&st.news, kid, &u).await?;
    }
    let after = article(&st.news, kid).await?.ok_or_else(|| missing("Không tìm thấy bài tri thức"))?;
    if (changed || published) && s(&after, "status") == "published" {
        let kind = if published { "Bài tri thức mới" } else { "Bài tri thức được cập nhật" };
        let head = format!("{kind} (phiên bản {version}): {}", s(&after, "title"));
        let followers = st.news.followers("kb", kid).await?;
        st.news.notify(&followers, "news.kb", &head, note.as_deref(), &format!("/news/kb/{kid}"), ("news_kb", kid), Some(u.id)).await;
    }
    st.news.audit(Some(u.id), "news.kb.update", "news_kb", kid, &format!("Cập nhật bài tri thức (phiên bản {version}): {}", s(&after, "title"))).await;
    ok(json!({ "ok": true, "version": version }))
}

pub async fn remove(State(st): St, Mu(u): Mu, Path(kid): Path<i64>) -> R {
    let a = load(&st, &u, kid, true).await?;
    st.news.update("news_kb_articles", kid, vec![("deleted_at", now_str().into()), ("deleted_by", u.id.into()), ("updated_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news.kb.delete", "news_kb", kid, &format!("Xóa bài tri thức (vào thùng rác): {}", s(&a, "title"))).await;
    ok(json!({ "ok": true }))
}

async fn load_version(st: &AppState, kid: i64, vid: i64) -> Result<Value, E> {
    st.news.one("SELECT * FROM news_kb_versions WHERE id = ? AND article_id = ?", &p![vid, kid]).await?.ok_or_else(|| missing("Không tìm thấy phiên bản"))
}
pub async fn version(State(st): St, u: crate::auth::AuthUser, Path((kid, vid)): Path<(i64, i64)>) -> R {
    load(&st, &u.0, kid, false).await?;
    let mut v = load_version(&st, kid, vid).await?;
    v["body"] = json!(html::sanitize(&s(&v, "body")));
    v["tags"] = json!(tag_list(&s(&v, "tags")));
    v["created_by_name"] = json!(st.news.name_of(i(&v, "created_by")).await);
    ok(v)
}
pub async fn version_restore(State(st): St, Mu(u): Mu, Path((kid, vid)): Path<(i64, i64)>) -> R {
    let a = load(&st, &u, kid, true).await?;
    if s(&a, "status") == "published" && !extra::is_kb_manager(&st.news, &u) {
        return Err(deny(MSG_LIVE_EDIT));
    }
    let v = load_version(&st, kid, vid).await?;
    let body = html::sanitize(&s(&v, "body"));
    let text: String = unaccent(&html::to_text(&body)).chars().take(200_000).collect();
    st.news
        .update("news_kb_articles", kid, vec![("title", s(&v, "title").into()), ("body", body.into()), ("body_text", text.into()), ("tags", v["tags"].as_str().into()), ("updated_by", u.id.into()), ("updated_at", now_str().into())])
        .await?;
    let n = save_version(&st.news, kid, u.id, &format!("Khôi phục từ phiên bản {}", i(&v, "version"))).await?;
    st.news.audit(Some(u.id), "news.kb.restore_version", "news_kb", kid, &format!("Khôi phục phiên bản {} bài tri thức: {}", i(&v, "version"), s(&a, "title"))).await;
    ok(json!({ "ok": true, "version": n }))
}
pub async fn follow(State(st): St, Mu(u): Mu, Path(kid): Path<i64>, Body(b): Body) -> R {
    load(&st, &u, kid, false).await?;
    let (following, n) = extra::toggle_follow(&st.news, "kb", kid, u.id, &b).await?;
    ok(json!({ "following": following, "follower_count": n }))
}

// ══ Duyệt bài tri thức ═════════════════════════════════════════════════════════════════════
async fn review_hist(svc: &NewsService, id: i64, uid: i64, action: &str, note: Option<String>) -> Result<(), sqlx::Error> {
    svc.run("INSERT INTO news_kb_review_history (article_id, user_id, action, note, created_at) VALUES (?, ?, ?, ?, ?)", &p![id, uid, action, note, now_str()]).await?;
    Ok(())
}
/// Chuyển bài sang chờ duyệt, báo người quản lý Kho tri thức.
async fn submit_for_review(svc: &NewsService, id: i64, user: &User) -> Result<(), E> {
    let t = now_str();
    svc.update("news_kb_articles", id, vec![("status", "review".into()), ("review_status", "pending".into()), ("submitted_at", t.clone().into()), ("updated_at", t.into())]).await?;
    review_hist(svc, id, user.id, "submit", None).await?;
    let Some(a) = article(svc, id).await? else { return Ok(()) };
    let mut ids = svc.users_with_perm(PERM_KB).await?;
    ids.extend(svc.users_with_perm(PERM_MANAGE).await?);
    let body = format!("{} gửi bài tri thức chờ duyệt trước khi đăng", svc.name_of(user.id).await);
    svc.notify(&ids, "news.review", &format!("Bài tri thức chờ duyệt: {}", s(&a, "title")), Some(&body), &format!("/news/kb/{id}"), ("news_kb", id), Some(user.id)).await;
    Ok(())
}
/// Người không quản lý nhận hàng chờ rỗng.
async fn queue(svc: &NewsService, u: &User) -> Result<Vec<Value>, E> {
    if !extra::is_kb_manager(svc, u) {
        return Ok(vec![]);
    }
    let rows = svc
        .all(
            "SELECT a.id, a.title, a.body, a.author_id, a.submitted_at, u.full_name AS author_name, c.name AS category_name FROM news_kb_articles a \
             LEFT JOIN users u ON u.id = a.author_id LEFT JOIN news_kb_categories c ON c.id = a.category_id \
             WHERE a.deleted_at IS NULL AND a.status = 'review' ORDER BY a.submitted_at, a.id",
            &[],
        )
        .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            let text = html::to_text(&s(&r, "body")).split_whitespace().collect::<Vec<_>>().join(" ");
            json!({
                "id": r["id"], "title": r["title"], "author_id": r["author_id"], "author_name": r["author_name"],
                "category_name": r["category_name"], "submitted_at": r["submitted_at"], "excerpt": text.chars().take(240).collect::<String>(),
            })
        })
        .collect())
}
pub async fn review_queue(State(st): St, u: crate::auth::AuthUser) -> R {
    ok(Value::Array(queue(&st.news, &u.0).await?))
}
pub async fn review_count(State(st): St, u: crate::auth::AuthUser) -> R {
    ok(json!({ "count": queue(&st.news, &u.0).await?.len() }))
}
pub async fn review(State(st): St, Mu(u): Mu, Path(kid): Path<i64>, Body(b): Body) -> R {
    let a = article(&st.news, kid).await?.ok_or_else(|| missing("Không tìm thấy bài tri thức"))?;
    require_kb(&st, &u)?;
    if s(&a, "status") != "review" {
        return Err(bad("Bài tri thức không ở trạng thái chờ duyệt"));
    }
    let action = s(&b, "action");
    if action != "approve" && action != "return" {
        return Err(bad("Thao tác không hợp lệ"));
    }
    let note = opt_str(&b, "note", 3000, "Ý kiến")?.filter(|x| !x.is_empty());
    let approve = action == "approve";
    if !approve && note.is_none() {
        return Err(bad("Nhập ý kiến khi trả lại bài để tác giả chỉnh sửa"));
    }
    let t = now_str();
    let first = approve && a["published_at"].is_null();
    let mut upd: Vec<(&str, P)> = vec![
        ("status", if approve { "published" } else { "draft" }.into()),
        ("review_status", if approve { "approved" } else { "returned" }.into()),
        ("review_note", note.clone().into()),
        ("updated_at", t.clone().into()),
    ];
    if first {
        upd.push(("published_at", t.into()));
    }
    st.news.update("news_kb_articles", kid, upd).await?;
    let version = if first { save_version(&st.news, kid, u.id, "Đăng bài").await? } else { i(&a, "version") };
    review_hist(&st.news, kid, u.id, &action, note.clone()).await?;
    let name = st.news.name_of(u.id).await;
    let title = s(&a, "title");
    let link = format!("/news/kb/{kid}");
    let (head, body) = if approve {
        let note = note.map(|n| format!(". Ý kiến: {n}")).unwrap_or_default();
        (format!("Bài tri thức đã được duyệt: {title}"), format!("{name} đã duyệt, bài đã được đăng{note}"))
    } else {
        (format!("Bài tri thức bị trả lại, cần chỉnh sửa: {title}"), format!("Ý kiến của {name}: {}", note.unwrap_or_default()))
    };
    st.news.notify(&[i(&a, "author_id")], "news.review_result", &head, Some(&body), &link, ("news_kb", kid), Some(u.id)).await;
    if approve {
        let kind = if first { "Bài tri thức mới" } else { "Bài tri thức được cập nhật" };
        let followers = st.news.followers("kb", kid).await?;
        st.news.notify(&followers, "news.kb", &format!("{kind} (phiên bản {version}): {title}"), None, &link, ("news_kb", kid), Some(u.id)).await;
    }
    let verb = if approve { "Duyệt" } else { "Trả lại" };
    st.news.audit(Some(u.id), &format!("news.kb.review_{action}"), "news_kb", kid, &format!("{verb} bài tri thức: {title}")).await;
    ok(json!({ "ok": true }))
}
pub async fn review_history(State(st): St, u: crate::auth::AuthUser, Path(kid): Path<i64>) -> R {
    let a = load(&st, &u.0, kid, false).await?;
    if !can_edit(&st.news, &u.0, &a) {
        return Err(deny("Chỉ tác giả hoặc người quản lý Kho tri thức được xem lịch sử duyệt"));
    }
    ok(json!(st.news.all("SELECT h.*, u.full_name AS user_name FROM news_kb_review_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.article_id = ? ORDER BY h.id DESC", &p![kid]).await?))
}

// ══ Thư viện tài liệu ══════════════════════════════════════════════════════════════════════
fn ext_of(name: &str) -> String {
    name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default()
}
fn format_of(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "pdf" => "PDF",
        "doc" | "docx" => "Word",
        "xls" | "xlsx" => "Excel",
        "ppt" | "pptx" => "PowerPoint",
        _ => return None,
    })
}
/// Đường dẫn tệp trong thư mục tải lên; chặn đường dẫn thoát ra ngoài.
pub(super) fn upload_path(stored: &str) -> Option<std::path::PathBuf> {
    let rel = std::path::Path::new(stored);
    let safe = !stored.is_empty() && rel.components().all(|c| matches!(c, std::path::Component::Normal(_)));
    safe.then(|| std::path::PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".into())).join(rel))
}

/// Trích chữ để tìm trong nội dung (xem `text.rs`).
async fn index(svc: &NewsService, id: i64) -> Result<bool, sqlx::Error> {
    let Some(f) = svc.one("SELECT f.original_name, f.stored_path FROM news_library l JOIN files f ON f.id = l.file_id WHERE l.id = ?", &p![id]).await? else {
        return Ok(false);
    };
    let ext = ext_of(&s(&f, "original_name"));
    let Some(path) = upload_path(&s(&f, "stored_path")) else { return Ok(false) };
    let Ok(bytes) = tokio::fs::read(path).await else { return Ok(false) };
    // Giải nén, đọc PDF chạy ở luồng riêng; thư viện đọc tệp hỏng có hoảng loạn thì chỉ mất chỉ mục.
    let Ok(Some(text)) = tokio::task::spawn_blocking(move || super::text::extract(&ext, &bytes)).await else { return Ok(false) };
    let text: String = unaccent(&text).chars().take(500_000).collect();
    svc.update("news_library", id, vec![("content_text", text.into()), ("indexed_at", now_str().into())]).await?;
    Ok(true)
}

pub async fn library(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    let get = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let (page, size, offset) = posts::page_of(&q, 24, 100);
    let mut w = vec!["l.deleted_at IS NULL"];
    let mut ps: Vec<P> = vec![];
    for (k, cond) in [("doc_type", "l.doc_type = ?"), ("format", "l.format = ?")] {
        if !get(k).is_empty() {
            w.push(cond);
            ps.push(get(k).into());
        }
    }
    let sql = format!(
        "SELECT l.id, l.title, l.description, l.doc_type, l.format, l.file_id, l.cover_file_id, l.download_count, l.size, l.created_at, l.created_by, \
           l.issued_date, u.full_name AS created_by_name, (l.content_text IS NOT NULL) AS indexed, f.original_name \
         FROM news_library l LEFT JOIN users u ON u.id = l.created_by LEFT JOIN files f ON f.id = l.file_id \
         WHERE {} ORDER BY COALESCE(l.issued_date, substr(l.created_at, 1, 10)) DESC, l.id DESC",
        w.join(" AND ")
    );
    let needle = unaccent(get("q").trim());
    let mut rows = vec![];
    for mut l in st.news.all(&sql, &ps).await? {
        l["indexed"] = json!(i(&l, "indexed") != 0);
        l["match"] = Value::Null;
        let head = format!("{} {} {} {}", s(&l, "title"), s(&l, "description"), s(&l, "doc_type"), s(&l, "original_name"));
        if needle.is_empty() || unaccent(&head).contains(&needle) {
            rows.push(l);
            continue;
        }
        let content = st.news.one("SELECT content_text FROM news_library WHERE id = ?", &p![i(&l, "id")]).await?.map(|r| s(&r, "content_text")).unwrap_or_default();
        if let Some(m) = snippet(&content, &needle) {
            l["match"] = json!(m);
            rows.push(l);
        }
    }
    let total = rows.len();
    let items: Vec<Value> = rows.into_iter().skip(offset as usize).take(size as usize).collect();
    ok(json!({ "items": items, "total": total, "page": page, "size": size, "types": extra::lib_types(&st.news).await, "can_manage": extra::is_kb_manager(&st.news, &u.0) }))
}

/// Tệp vừa tải lên của chính người này (chưa gắn).
async fn free_file(st: &AppState, u: &User, fid: i64) -> Result<Option<Value>, E> {
    Ok(st.news.one("SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &p![fid, u.id]).await?)
}
async fn doc_file(st: &AppState, u: &User, fid: i64) -> Result<(Value, &'static str), E> {
    let f = free_file(st, u, fid).await?.ok_or_else(|| bad("Tệp tài liệu không hợp lệ hoặc đã được sử dụng"))?;
    let fmt = format_of(&ext_of(&s(&f, "original_name"))).ok_or_else(|| bad("Thư viện chỉ nhận tệp PDF, Word, Excel, PowerPoint"))?;
    Ok((f, fmt))
}
async fn check_cover(st: &AppState, u: &User, fid: i64) -> Result<(), E> {
    let good = free_file(st, u, fid).await?.is_some_and(|f| ["image/png", "image/jpeg", "image/jpg", "image/webp"].contains(&s(&f, "mime").as_str()));
    if good { Ok(()) } else { Err(bad("Ảnh bìa phải là ảnh JPG, PNG hoặc WebP vừa tải lên")) }
}
async fn library_cols(st: &AppState, b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "title", 300, "Tên tài liệu")? {
        if v.is_empty() {
            return Err(bad("Tên tài liệu là bắt buộc"));
        }
        cols.push(("title", v.into()));
    }
    if let Some(v) = opt_str(b, "description", 3000, "Mô tả")? {
        cols.push(("description", Some(v).filter(|x| !x.is_empty()).into()));
    }
    if let Some(v) = opt_str(b, "doc_type", 100, "Loại tài liệu")? {
        if !v.is_empty() && !extra::lib_types(&st.news).await.contains(&v) {
            return Err(bad("Loại tài liệu không hợp lệ"));
        }
        cols.push(("doc_type", Some(v).filter(|x| !x.is_empty()).into()));
    }
    if let Some(v) = opt_datetime(b, "issued_date", "Ngày ban hành")? {
        cols.push(("issued_date", v.into()));
    }
    Ok(cols)
}

pub async fn library_create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    require_kb(&st, &u)?;
    let title = req_str(&b, "title", 300, "Tên tài liệu")?;
    let fid = opt_int(&b, "file_id").filter(|x| *x > 0).ok_or_else(|| bad("Chọn tệp tài liệu"))?;
    let (f, fmt) = doc_file(&st, &u, fid).await?;
    let cover = opt_int(&b, "cover_file_id").filter(|x| *x > 0);
    if let Some(c) = cover {
        check_cover(&st, &u, c).await?;
    }
    let t = now_str();
    let mut cols = library_cols(&st, &b).await?;
    cols.extend([
        ("format", fmt.into()), ("file_id", fid.into()), ("cover_file_id", cover.into()), ("size", i(&f, "size").into()),
        ("created_by", u.id.into()), ("created_at", t.clone().into()), ("updated_by", u.id.into()), ("updated_at", t.into()),
    ]);
    let id = st.news.insert("news_library", cols).await?;
    let mut ids = vec![fid];
    ids.extend(cover);
    posts::attach(&st, &u, &ids, "news_lib", id).await?;
    index(&st.news, id).await?;
    st.news.audit(Some(u.id), "news.library.create", "news_lib", id, &format!("Thêm tài liệu thư viện: {title}")).await;
    ok(json!({ "id": id }))
}

async fn load_lib(st: &AppState, id: i64) -> Result<Value, E> {
    st.news.one("SELECT * FROM news_library WHERE id = ? AND deleted_at IS NULL", &p![id]).await?.ok_or_else(|| missing("Không tìm thấy tài liệu"))
}
pub async fn library_detail(State(st): St, u: crate::auth::AuthUser, Path(lid): Path<i64>) -> R {
    let mut l = load_lib(&st, lid).await?;
    l.as_object_mut().map(|o| o.remove("content_text"));
    let f = st.news.one("SELECT original_name, mime FROM files WHERE id = ?", &p![id_of(&l, "file_id")]).await?.unwrap_or(json!({}));
    l["original_name"] = f["original_name"].clone();
    l["mime"] = f["mime"].clone();
    l["created_by_name"] = json!(st.news.name_of(i(&l, "created_by")).await);
    l["can_manage"] = json!(extra::is_kb_manager(&st.news, &u.0));
    ok(l)
}
pub async fn library_update(State(st): St, Mu(u): Mu, Path(lid): Path<i64>, Body(b): Body) -> R {
    require_kb(&st, &u)?;
    let l = load_lib(&st, lid).await?;
    let mut cols = library_cols(&st, &b).await?;
    let mut attach_ids = vec![];
    let mut reindex = false;
    if let Some(fid) = opt_int(&b, "file_id").filter(|x| *x > 0 && Some(*x) != id_of(&l, "file_id")) {
        let (f, fmt) = doc_file(&st, &u, fid).await?;
        cols.extend([("file_id", fid.into()), ("format", fmt.into()), ("size", i(&f, "size").into()), ("content_text", P::N)]);
        attach_ids.push(fid);
        reindex = true;
    }
    if b.get("cover_file_id").is_some() {
        let c = opt_int(&b, "cover_file_id").filter(|x| *x > 0);
        if c != id_of(&l, "cover_file_id") {
            if let Some(c) = c {
                check_cover(&st, &u, c).await?;
                attach_ids.push(c);
            }
            cols.push(("cover_file_id", c.into()));
        }
    }
    cols.extend([("updated_by", u.id.into()), ("updated_at", now_str().into())]);
    st.news.update("news_library", lid, cols).await?;
    posts::attach(&st, &u, &attach_ids, "news_lib", lid).await?;
    if reindex {
        index(&st.news, lid).await?;
    }
    st.news.audit(Some(u.id), "news.library.update", "news_lib", lid, &format!("Sửa tài liệu thư viện: {}", s(&l, "title"))).await;
    ok(json!({ "ok": true }))
}
pub async fn library_delete(State(st): St, Mu(u): Mu, Path(lid): Path<i64>) -> R {
    require_kb(&st, &u)?;
    let l = load_lib(&st, lid).await?;
    st.news.update("news_library", lid, vec![("deleted_at", now_str().into()), ("deleted_by", u.id.into()), ("updated_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news.library.delete", "news_lib", lid, &format!("Xóa tài liệu thư viện (vào thùng rác): {}", s(&l, "title"))).await;
    ok(json!({ "ok": true }))
}
pub async fn library_reindex(State(st): St, Mu(u): Mu, Path(lid): Path<i64>) -> R {
    require_kb(&st, &u)?;
    load_lib(&st, lid).await?;
    ok(json!({ "ok": true, "indexed": index(&st.news, lid).await? }))
}
pub async fn library_download(State(st): St, _u: crate::auth::AuthUser, Path(lid): Path<i64>, Query(q): Q) -> Result<Response, E> {
    let l = load_lib(&st, lid).await?;
    let gone = || missing("Không tìm thấy tệp");
    let f = st.news.one("SELECT original_name, stored_path FROM files WHERE id = ? AND deleted_at IS NULL", &p![id_of(&l, "file_id")]).await?.ok_or_else(gone)?;
    let path = upload_path(&s(&f, "stored_path")).ok_or_else(gone)?;
    let bytes = tokio::fs::read(path).await.map_err(|_| gone())?;
    // Chỉ PDF được mở ngay trong trình duyệt; loại khác luôn tải về.
    let pdf = ext_of(&s(&f, "original_name")) == "pdf";
    let inline = pdf && q.get("inline").is_some_and(|v| v == "1");
    if !inline {
        st.news.run("UPDATE news_library SET download_count = download_count + 1 WHERE id = ?", &p![lid]).await?;
    }
    let name: String = s(&f, "original_name").bytes().map(|b| if b.is_ascii_alphanumeric() || b".-_".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let kind = if inline { "inline" } else { "attachment" };
    let mime = if pdf { "application/pdf" } else { "application/octet-stream" };
    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CONTENT_DISPOSITION, format!("{kind}; filename*=UTF-8''{name}")),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    )
        .into_response())
}
