//! Bài viết: chuyên mục, danh sách, tạo/sửa/xóa, đã đọc, thích, hỏi đáp (chấp nhận), sáng kiến.

use super::*;
use axum::extract::{Path, Query, State};
use std::collections::HashMap;

type Q = Query<HashMap<String, String>>;
type St = State<AppState>;

fn qs<'a>(q: &'a HashMap<String, String>, k: &str) -> &'a str {
    q.get(k).map(String::as_str).unwrap_or("")
}

/// Trường lựa chọn: bỏ trống thì dùng mặc định, có giá trị thì phải nằm trong danh sách.
fn check_choice(b: &Value, key: &str, allowed: &[&str]) -> Result<(), E> {
    let v = s(b, key);
    if v.is_empty() || allowed.contains(&v.as_str()) {
        Ok(())
    } else {
        Err(bad(format!("Giá trị \"{key}\" không hợp lệ")))
    }
}

// ── Chuyên mục ─────────────────────────────────────────────────────────────────────────────
pub async fn categories(State(st): St, _u: crate::auth::AuthUser) -> R {
    let mut rows = st
        .news
        .all(
            "SELECT c.*, (SELECT COUNT(*) FROM news_posts p WHERE p.category_id = c.id AND p.deleted_at IS NULL) AS post_count \
             FROM news_categories c WHERE c.deleted_at IS NULL ORDER BY c.sort_order, c.name",
            &[],
        )
        .await?;
    for r in &mut rows {
        r["reviewer_ids"] = json!(parse_ids(&s(r, "reviewer_ids")));
        r["review_required"] = json!(i(r, "review_required") != 0);
    }
    ok(Value::Array(rows))
}

fn category_cols(b: &Value) -> Result<Vec<(&'static str, P)>, E> {
    let mut cols: Vec<(&str, P)> = vec![];
    if let Some(v) = opt_str(b, "name", 120, "Tên chuyên mục")? {
        if v.is_empty() {
            return Err(bad("Tên chuyên mục là bắt buộc"));
        }
        cols.push(("name", v.into()));
    }
    if let Some(v) = opt_str(b, "description", 1000, "Mô tả")? {
        cols.push(("description", v.into()));
    }
    if let Some(v) = opt_str(b, "color", 20, "Màu")? {
        if !v.is_empty() && !(v.starts_with('#') && v[1..].chars().all(|c| c.is_ascii_hexdigit())) {
            return Err(bad("Màu không hợp lệ"));
        }
        cols.push(("color", v.into()));
    }
    if let Some(v) = opt_int(b, "sort_order") {
        cols.push(("sort_order", v.into()));
    }
    if let Some(v) = opt_bool(b, "review_required") {
        cols.push(("review_required", v.into()));
    }
    if b.get("reviewer_ids").is_some() {
        cols.push(("reviewer_ids", json!(ids_of(b.get("reviewer_ids"))).to_string().into()));
    }
    Ok(cols)
}

pub async fn category_create(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    if !u.can(PERM_MANAGE) {
        return Err(deny("bạn không có quyền quản lý Bảng tin"));
    }
    let name = req_str(&b, "name", 120, "Tên chuyên mục")?;
    let mut cols = category_cols(&b)?;
    if opt_int(&b, "sort_order").is_none() {
        let n = st.news.num("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM news_categories", &[]).await?;
        cols.push(("sort_order", n.into()));
    }
    cols.extend([("created_by", u.id.into()), ("created_at", now_str().into()), ("updated_at", now_str().into())]);
    let id = st.news.insert("news_categories", cols).await?;
    st.news.audit(Some(u.id), "news_category.create", "news_category", id, &format!("Thêm chuyên mục {name}")).await;
    ok(json!({ "id": id }))
}

async fn category(st: &AppState, id: i64) -> Result<Value, E> {
    st.news
        .one("SELECT * FROM news_categories WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await?
        .ok_or_else(|| missing("Không tìm thấy chuyên mục"))
}

pub async fn category_update(State(st): St, Mu(u): Mu, Path(cid): Path<i64>, Body(b): Body) -> R {
    if !u.can(PERM_MANAGE) {
        return Err(deny("bạn không có quyền quản lý Bảng tin"));
    }
    let c = category(&st, cid).await?;
    let mut cols = category_cols(&b)?;
    cols.push(("updated_at", now_str().into()));
    st.news.update("news_categories", cid, cols).await?;
    st.news.audit(Some(u.id), "news_category.update", "news_category", cid, &format!("Sửa chuyên mục {}", s(&c, "name"))).await;
    ok(json!({ "ok": true }))
}

pub async fn category_delete(State(st): St, Mu(u): Mu, Path(cid): Path<i64>) -> R {
    if !u.can(PERM_MANAGE) {
        return Err(deny("bạn không có quyền quản lý Bảng tin"));
    }
    let c = category(&st, cid).await?;
    st.news.update("news_categories", cid, vec![("deleted_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news_category.delete", "news_category", cid, &format!("Xóa chuyên mục {}", s(&c, "name"))).await;
    ok(json!({ "ok": true }))
}

// ── Danh sách ──────────────────────────────────────────────────────────────────────────────
const SELECT_SQL: &str = "SELECT p.*, u.full_name AS author_name, u.avatar_color AS author_color, u.title AS author_title, \
  c.name AS category_name, c.color AS category_color, r.read_at, r.confirmed_at, \
  (SELECT ch.name FROM news_channels ch WHERE ch.id = p.channel_id AND ch.deleted_at IS NULL) AS channel_name, \
  (SELECT COUNT(*) FROM news_views vw WHERE vw.post_id = p.id AND vw.user_id <> p.author_id) AS viewer_count, \
  (SELECT COUNT(*) FROM news_likes l WHERE l.post_id = p.id) AS like_count, \
  EXISTS (SELECT 1 FROM news_likes l WHERE l.post_id = p.id AND l.user_id = ?) AS liked, \
  EXISTS (SELECT 1 FROM news_saved sv WHERE sv.post_id = p.id AND sv.user_id = ?) AS saved, \
  EXISTS (SELECT 1 FROM news_stars st WHERE st.post_id = p.id AND st.user_id = ?) AS starred, \
  (SELECT COUNT(*) FROM news_stars st WHERE st.post_id = p.id) AS star_count, \
  (SELECT t.name FROM news_qa_topics t WHERE t.id = p.qa_topic_id) AS topic_name, \
  (SELECT COUNT(*) FROM comments cm WHERE cm.entity = 'news_post' AND cm.entity_id = p.id AND cm.deleted_at IS NULL) AS comment_count, \
  (SELECT f.id FROM files f WHERE f.entity = 'news_post' AND f.entity_id = p.id AND f.deleted_at IS NULL AND f.mime LIKE 'image/%' ORDER BY f.id LIMIT 1) AS cover_file_id, \
  (SELECT COUNT(*) FROM files f WHERE f.entity = 'news_post' AND f.entity_id = p.id AND f.deleted_at IS NULL) AS file_count";
const FROM_SQL: &str = "FROM news_posts p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN news_categories c ON c.id = p.category_id \
  LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ?";

/// WHERE + tham số (chưa gồm tham số của `FROM_SQL`).
async fn list_where(st: &AppState, user: &User, q: &HashMap<String, String>) -> Result<(String, Vec<P>), E> {
    let mut w: Vec<String> = vec!["p.deleted_at IS NULL".into()];
    let mut ps: Vec<P> = vec![];
    let manager = user.is_admin || st.news.is_manager(user);
    // Bài trong kênh riêng chưa phát hành: chỉ tác giả.
    let chan_draft = |w: &mut Vec<String>, ps: &mut Vec<P>| {
        w.push("(p.channel_id IS NULL OR p.author_id = ?)".into());
        ps.push(P::I(user.id));
    };
    let mine_only = |w: &mut Vec<String>, ps: &mut Vec<P>| {
        w.push("p.author_id = ?".into());
        ps.push(P::I(user.id));
    };
    match qs(q, "status") {
        "draft" => {
            w.push("p.status = 'draft'".into());
            if user.is_admin { chan_draft(&mut w, &mut ps) } else { mine_only(&mut w, &mut ps) }
        }
        "scheduled" => {
            w.push("p.status = 'published' AND p.publish_at > ?".into());
            ps.push(now_str().into());
            if manager { chan_draft(&mut w, &mut ps) } else { mine_only(&mut w, &mut ps) }
        }
        "review" => {
            w.push("p.status = 'review'".into());
            mine_only(&mut w, &mut ps);
        }
        "hidden" => {
            w.push("p.status = 'hidden'".into());
            if manager { chan_draft(&mut w, &mut ps) } else { mine_only(&mut w, &mut ps) }
        }
        _ => {
            let (cond, mut vp) = st.news.visible_where(user).await?;
            w.push(cond);
            ps.append(&mut vp);
        }
    }
    let types: Vec<&str> = if TYPES.iter().any(|t| t.0 == qs(q, "type")) {
        vec![qs(q, "type")]
    } else {
        match qs(q, "tab") {
            "feed" => vec!["announcement", "post", "poll", "event"],
            "announce" => vec!["announcement"],
            "events" => vec!["event"],
            "polls" => vec!["poll"],
            "qa" => vec!["question"],
            "ideas" => vec!["idea"],
            _ => vec![],
        }
    };
    if !types.is_empty() {
        w.push(format!("p.type IN ({})", marks(types.len())));
        ps.extend(types.iter().map(|t| P::from(*t)));
    }
    for (key, col) in [("category_id", "p.category_id"), ("channel_id", "p.channel_id"), ("topic_id", "p.qa_topic_id")] {
        if !qs(q, key).is_empty() {
            w.push(format!("{col} = ?"));
            ps.push(P::I(qs(q, key).parse().unwrap_or(0)));
        }
    }
    let flag = |k: &str| qs(q, k) == "1";
    if flag("mine") {
        mine_only(&mut w, &mut ps);
    }
    if flag("important") {
        w.push("p.important = 1".into());
    }
    if flag("unread") {
        w.push("r.read_at IS NULL AND p.author_id <> ?".into());
        ps.push(P::I(user.id));
    }
    if flag("unconfirmed") {
        w.push("p.important = 1 AND r.confirmed_at IS NULL AND p.author_id <> ?".into());
        ps.push(P::I(user.id));
    }
    if !qs(q, "idea_status").is_empty() {
        w.push("p.idea_status = ?".into());
        ps.push(qs(q, "idea_status").into());
    }
    for (key, sql) in [
        ("saved", "EXISTS (SELECT 1 FROM news_saved sv2 WHERE sv2.post_id = p.id AND sv2.user_id = ?)"),
        ("starred", "EXISTS (SELECT 1 FROM news_stars st2 WHERE st2.post_id = p.id AND st2.user_id = ?)"),
        ("following", "EXISTS (SELECT 1 FROM news_follows fo WHERE fo.target_type = 'post' AND fo.target_id = p.id AND fo.user_id = ?)"),
    ] {
        if flag(key) {
            w.push(sql.into());
            ps.push(P::I(user.id));
        }
    }
    if flag("bounty") {
        w.push("p.bounty > 0".into());
    }
    match qs(q, "resolved") {
        "1" => w.push("p.resolved = 1".into()),
        "0" => w.push("p.resolved = 0".into()),
        _ => {}
    }
    Ok((w.join(" AND "), ps))
}

fn with_user(uid: i64, ps: &[P]) -> Vec<P> {
    let mut v = vec![P::I(uid)];
    v.extend_from_slice(ps);
    v
}

pub(super) fn page_of(q: &HashMap<String, String>, def: i64, max: i64) -> (i64, i64, i64) {
    let page = qs(q, "page").parse::<i64>().unwrap_or(1).clamp(1, 100_000);
    let size = qs(q, "size").parse::<i64>().unwrap_or(def).clamp(1, max);
    (page, size, (page - 1) * size)
}

fn flags(r: &mut Value) {
    for k in ["liked", "saved", "starred"] {
        r[k] = json!(i(r, k) != 0);
    }
}

pub async fn list(State(st): St, u: crate::auth::AuthUser, Query(q): Q) -> R {
    let user = u.0;
    let (page, size, offset) = page_of(&q, 15, 100);
    let (w, ps) = list_where(&st, &user, &q).await?;
    // `sort=popular`: nhiều tương tác trước (thích, cảm xúc, bình luận tính đôi).
    let order = if qs(&q, "sort") == "popular" {
        "ORDER BY p.pinned DESC, ((SELECT COUNT(*) FROM news_likes l WHERE l.post_id = p.id) + (SELECT COUNT(*) FROM news_reactions x WHERE x.post_id = p.id) + 2 * (SELECT COUNT(*) FROM comments c2 WHERE c2.entity = 'news_post' AND c2.entity_id = p.id AND c2.deleted_at IS NULL)) DESC, p.id DESC"
    } else {
        "ORDER BY p.pinned DESC, COALESCE(p.publish_at, p.created_at) DESC, p.id DESC"
    };
    let pre = p![user.id, user.id, user.id, user.id];
    let needle = unaccent(qs(&q, "q").trim());
    let (mut rows, total) = if needle.is_empty() {
        let total = st.news.num(&format!("SELECT COUNT(*) {FROM_SQL} WHERE {w}"), &with_user(user.id, &ps)).await?;
        let mut all = pre.clone();
        all.extend(ps.iter().cloned());
        all.extend(p![size, offset]);
        (st.news.all(&format!("{SELECT_SQL} {FROM_SQL} WHERE {w} {order} LIMIT ? OFFSET ?"), &all).await?, total)
    } else {
        // Tìm không dấu trong tiêu đề + nội dung.
        let found: Vec<i64> = st
            .news
            .all(&format!("SELECT p.id, p.title, p.body {FROM_SQL} WHERE {w} {order} LIMIT 5000"), &with_user(user.id, &ps))
            .await?
            .iter()
            .filter(|r| unaccent(&format!("{} {}", s(r, "title"), s(r, "body"))).contains(&needle))
            .map(|r| i(r, "id"))
            .collect();
        let total = found.len() as i64;
        let ids: Vec<i64> = found.into_iter().skip(offset as usize).take(size as usize).collect();
        let rows = if ids.is_empty() {
            vec![]
        } else {
            let mut all = pre.clone();
            all.extend(id_list(&ids));
            st.news.all(&format!("{SELECT_SQL} {FROM_SQL} WHERE p.id IN ({}) {order}", marks(ids.len())), &all).await?
        };
        (rows, total)
    };
    let now = now_str();
    for r in &mut rows {
        let excerpt: String = s(r, "body").chars().take(320).collect();
        if let Some(o) = r.as_object_mut() {
            o.remove("body");
        }
        r["excerpt"] = json!(excerpt);
        r["scheduled"] = json!(s(r, "status") == "published" && s(r, "publish_at") > now);
        flags(r);
        r["unread"] = json!(r["read_at"].is_null() && i(r, "author_id") != user.id);
        match s(r, "type").as_str() {
            "poll" => r["poll"] = inside::poll_view(&st.news, r, &user, true).await?,
            "event" => r["event"] = inside::event_view(&st.news, r, &user, true).await?,
            _ => {}
        }
    }
    // `posts` giữ cho giao diện Vue mới; `items` là khuôn của giao diện đang chạy.
    ok(json!({ "items": rows, "total": total, "page": page, "size": size }))
}

pub async fn counts(State(st): St, u: crate::auth::AuthUser) -> R {
    let user = u.0;
    let mut out = serde_json::Map::new();
    for tab in ["feed", "announce", "events", "polls", "qa", "ideas"] {
        let q = HashMap::from([("tab".to_string(), tab.to_string()), ("unread".into(), "1".into())]);
        let (w, ps) = list_where(&st, &user, &q).await?;
        out.insert(tab.into(), json!(st.news.num(&format!("SELECT COUNT(*) {FROM_SQL} WHERE {w}"), &with_user(user.id, &ps)).await?));
    }
    let (w, ps) = list_where(&st, &user, &HashMap::from([("unconfirmed".to_string(), "1".to_string())])).await?;
    out.insert("unconfirmed".into(), json!(st.news.num(&format!("SELECT COUNT(*) {FROM_SQL} WHERE {w}"), &with_user(user.id, &ps)).await?));
    ok(Value::Object(out))
}

pub async fn read_all(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    let q = HashMap::from([("tab".to_string(), s(&b, "tab")), ("unread".into(), "1".into())]);
    let (w, ps) = list_where(&st, &u, &q).await?;
    let ids = st.news.ids(&format!("SELECT p.id {FROM_SQL} WHERE {w}"), &with_user(u.id, &ps)).await?;
    for id in &ids {
        st.news.mark_read(*id, u.id, false).await?;
    }
    ok(json!({ "ok": true, "count": ids.len() }))
}

// ── Tạo / sửa ──────────────────────────────────────────────────────────────────────────────
#[derive(Default)]
struct Targets {
    depts: Vec<i64>,
    users: Vec<i64>,
    roles: Vec<String>,
}

fn role_list(v: Option<&Value>) -> Vec<String> {
    let mut out: Vec<String> = v
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|x| x.as_str().map(|t| t.trim().to_string()))
        .filter(|t| !t.is_empty())
        .collect();
    out.sort();
    out.dedup();
    out
}

async fn check_targets(st: &AppState, depts: Vec<i64>, users: Vec<i64>, roles: Vec<String>) -> Result<Targets, E> {
    if depts.is_empty() && users.is_empty() && roles.is_empty() {
        return Err(bad("Cần chọn ít nhất một phòng, cá nhân hoặc vai trò nhận"));
    }
    for (table, ids, msg) in [("departments", &depts, "Phòng nhận không hợp lệ"), ("users", &users, "Người nhận không hợp lệ")] {
        if !ids.is_empty() {
            let sql = format!("SELECT COUNT(*) FROM {table} WHERE deleted_at IS NULL AND id IN ({})", marks(ids.len()));
            if st.news.num(&sql, &id_list(ids)).await? != ids.len() as i64 {
                return Err(bad(msg));
            }
        }
    }
    if !roles.is_empty() {
        let ps: Vec<P> = roles.iter().map(P::from).collect();
        if st.news.num(&format!("SELECT COUNT(*) FROM roles WHERE code IN ({})", marks(roles.len())), &ps).await? != roles.len() as i64 {
            return Err(bad("Vai trò nhận không hợp lệ"));
        }
    }
    Ok(Targets { depts, users, roles })
}

async fn set_targets(st: &AppState, pid: i64, t: &Targets) -> Result<(), E> {
    for tb in ["news_post_depts", "news_post_users", "news_post_roles"] {
        st.news.run(&format!("DELETE FROM {tb} WHERE post_id = ?"), &p![pid]).await?;
    }
    for d in &t.depts {
        st.news.run("INSERT OR IGNORE INTO news_post_depts (post_id, department_id) VALUES (?, ?)", &p![pid, *d]).await?;
    }
    for u in &t.users {
        st.news.run("INSERT OR IGNORE INTO news_post_users (post_id, user_id) VALUES (?, ?)", &p![pid, *u]).await?;
    }
    for r in &t.roles {
        st.news.run("INSERT OR IGNORE INTO news_post_roles (post_id, role_code) VALUES (?, ?)", &p![pid, r]).await?;
    }
    Ok(())
}

async fn check_category(st: &AppState, id: Option<i64>) -> Result<Option<i64>, E> {
    let Some(id) = id.filter(|x| *x > 0) else { return Ok(None) };
    if !st.news.exists("SELECT 1 AS x FROM news_categories WHERE id = ? AND deleted_at IS NULL", &p![id]).await? {
        return Err(bad("chuyên mục không tồn tại"));
    }
    Ok(Some(id))
}
async fn check_topic(st: &AppState, id: Option<i64>) -> Result<Option<i64>, E> {
    let Some(id) = id.filter(|x| *x > 0) else { return Ok(None) };
    if !st.news.exists("SELECT 1 AS x FROM news_qa_topics WHERE id = ? AND deleted_at IS NULL", &p![id]).await? {
        return Err(bad("Chủ đề hỏi – đáp không tồn tại"));
    }
    Ok(Some(id))
}
async fn check_channel(st: &AppState, user: &User, id: Option<i64>) -> Result<Option<Value>, E> {
    let Some(id) = id.filter(|x| *x > 0) else { return Ok(None) };
    let ch = st.news.channel(id).await?.ok_or_else(|| bad("Kênh không tồn tại"))?;
    if !st.news.is_member(id, user.id).await? {
        return Err(deny("Bạn không phải thành viên kênh này"));
    }
    // Kênh ĐÃ ĐÓNG: đọc tiếp được, đăng bài mới thì không. Chặn ở ĐÂY vì mọi lối vào (tạo bài, đổi
    // kênh của bài, chuyển bài sang kênh khác) đều đi qua hàm này — chặn ở từng handler là sót.
    if !ch["closed_at"].is_null() {
        return Err(bad(format!("Kênh “{}” đã đóng — không đăng bài mới được nữa", s(&ch, "name"))));
    }
    Ok(Some(ch))
}

/// Tệp đính kèm phải là tệp vừa tải lên (chưa gắn) của chính mình.
pub(super) async fn check_files(st: &AppState, user: &User, ids: &[i64]) -> Result<(), E> {
    for fid in ids {
        if !st.news.exists("SELECT 1 AS x FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &p![*fid, user.id]).await? {
            return Err(bad("Tệp đính kèm không hợp lệ hoặc đã được sử dụng"));
        }
    }
    Ok(())
}
/// Gắn tệp (đã qua `check_files`) vào thực thể.
pub(super) async fn attach(st: &AppState, user: &User, ids: &[i64], entity: &str, id: i64) -> Result<(), E> {
    for fid in ids {
        st.news
            .run("UPDATE files SET entity = ?, entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &p![entity, id, *fid, user.id])
            .await?;
    }
    Ok(())
}

/// Thiếu loại bài / tiêu đề: trả đủ `details` theo từng trường như `validate` của Node.
fn missing_fields(b: &Value) -> Option<Response> {
    let empty = |k: &str| b.get(k).and_then(Value::as_str).map_or(true, |x| x.trim().is_empty());
    let kind = b.get("type").and_then(Value::as_str).unwrap_or("");
    let mut details = serde_json::Map::new();
    if kind.is_empty() {
        details.insert("type".into(), json!("Loại bài là bắt buộc"));
    } else if !TYPES.iter().any(|t| t.0 == kind) {
        details.insert("type".into(), json!("Loại bài không hợp lệ"));
    }
    if empty("title") {
        details.insert("title".into(), json!("Tiêu đề là bắt buộc"));
    }
    let first = details.get("type").or_else(|| details.get("title"))?.clone();
    Some((StatusCode::BAD_REQUEST, axum::Json(json!({ "error": first, "details": details }))).into_response())
}

pub async fn create(st: St, u: Mu, Body(b): Body) -> Response {
    if let Some(r) = missing_fields(&b) {
        return r;
    }
    create_post(st, u, Body(b)).await.into_response()
}

pub(crate) async fn create_post(State(st): St, Mu(u): Mu, Body(b): Body) -> R {
    let type_ = opt_str(&b, "type", 20, "Loại bài")?.filter(|x| !x.is_empty()).unwrap_or_else(|| "post".into());
    if !TYPES.iter().any(|t| t.0 == type_) {
        return Err(bad("loại bài không hợp lệ"));
    }
    let title = req_str(&b, "title", 300, "Tiêu đề")?;
    let body = opt_str(&b, "body", 50_000, "Nội dung")?.filter(|x| !x.is_empty());
    let channel = check_channel(&st, &u, opt_int(&b, "channel_id")).await?;
    if !st.news.can_post_type(&u, &type_, channel.as_ref()).await? {
        return Err(deny(format!("Bạn không có quyền đăng {}", type_name(&type_).to_lowercase())));
    }
    let official = st.news.official(&u);
    let now = now_str();
    let poll = if type_ == "poll" { Some(inside::norm_poll(&st.news, b.get("poll"), None).await?) } else { None };
    let event = if type_ == "event" { Some(inside::norm_event(&st.news, b.get("event"), None).await?) } else { None };
    // Giá trị lạ phải bị từ chối: hiểu ngầm thành "published" / "all" sẽ phát tán bài ngoài ý người đăng.
    check_choice(&b, "status", &["draft", "published"])?;
    check_choice(&b, "audience", &["all", "depts"])?;
    let status = if s(&b, "status") == "draft" { "draft" } else { "published" };
    let mut publish_at = opt_datetime(&b, "publish_at", "Thời điểm đăng")?.flatten();
    if status == "published" && publish_at.as_deref().is_none_or(|t| t < now.as_str()) {
        publish_at = Some(now.clone());
    }
    let audience = if channel.is_none() && s(&b, "audience") == "depts" { "depts" } else { "all" };
    let targets = if audience == "depts" {
        check_targets(&st, ids_of(b.get("dept_ids")), ids_of(b.get("user_ids")), role_list(b.get("role_codes"))).await?
    } else {
        Targets::default()
    };
    let category_id = check_category(&st, opt_int(&b, "category_id")).await?;
    let topic = if type_ == "question" { check_topic(&st, opt_int(&b, "qa_topic_id")).await? } else { None };
    let bounty = if type_ == "question" { opt_int(&b, "bounty").unwrap_or(0).max(0) } else { 0 };
    if bounty > 0 {
        let max = extra::points(&st.news).await.max_bounty;
        if bounty > max {
            return Err(bad(format!("Điểm thưởng treo tối đa {max} điểm")));
        }
        let bal = extra::balance(&st.news, u.id).await?;
        if bounty > bal {
            return Err(bad(format!("Bạn chỉ còn {bal} điểm thưởng, không đủ để treo {bounty} điểm")));
        }
    }
    let file_ids = ids_of(b.get("file_ids"));
    check_files(&st, &u, &file_ids).await?;
    let channel_id = channel.as_ref().map(|c| i(c, "id"));
    let review = status == "published" && st.news.needs_review(&u, channel_id, category_id).await?;
    let allow = type_ == "question" || opt_bool(&b, "allow_comments") != Some(false);
    let id = st
        .news
        .insert(
            "news_posts",
            vec![
                ("type", type_.clone().into()),
                ("category_id", category_id.into()),
                ("title", title.clone().into()),
                ("body", body.into()),
                ("audience", audience.into()),
                ("pinned", (official && opt_bool(&b, "pinned") == Some(true)).into()),
                ("important", (official && opt_bool(&b, "important") == Some(true) && IMPORTANT_TYPES.contains(&type_.as_str())).into()),
                ("allow_comments", allow.into()),
                // Bài cần duyệt giữ ở nháp cho tới khi gửi duyệt xong (không bao giờ lộ trước).
                ("status", if review { "draft".into() } else { status.into() }),
                ("publish_at", publish_at.clone().into()),
                ("author_id", u.id.into()),
                ("channel_id", channel_id.into()),
                ("idea_status", (type_ == "idea").then_some("new").into()),
                ("qa_topic_id", topic.into()),
                ("bounty", bounty.into()),
                ("created_by", u.id.into()),
                ("created_at", now.clone().into()),
                ("updated_by", u.id.into()),
                ("updated_at", now.clone().into()),
            ],
        )
        .await?;
    set_targets(&st, id, &targets).await?;
    if bounty > 0 {
        extra::ledger(&st.news, u.id, -bounty, "bounty_hold", Some(id), &format!("Treo điểm thưởng cho câu hỏi: {title}")).await?;
    }
    if type_ == "question" {
        extra::set_follow(&st.news, "post", id, u.id, true).await?;
    }
    if let Some(d) = poll {
        inside::save_poll(&st.news, id, d, u.id).await?;
    }
    if let Some(d) = event {
        inside::save_event(&st.news, id, d, u.id).await?;
    }
    attach(&st, &u, &file_ids, "news_post", id).await?;
    st.news.mark_read(id, u.id, false).await?;
    if type_ == "idea" {
        st.news
            .insert("news_idea_history", vec![("post_id", id.into()), ("user_id", u.id.into()), ("to_status", "new".into()), ("note", "Gửi sáng kiến – góp ý".into()), ("created_at", now.clone().into())])
            .await?;
    }
    if review {
        extra::submit_for_review(&st.news, id, &u).await?;
    } else if status == "published" {
        st.news.dispatch_publish(id).await?;
    }
    let verb = if status == "draft" { "Lưu nháp" } else if review { "Gửi duyệt" } else { "Đăng" };
    st.news.audit(Some(u.id), "news.create", "news_post", id, &format!("{verb} {}: {title}", type_name(&type_).to_lowercase())).await;
    let scheduled = !review && status == "published" && publish_at.is_some_and(|t| t > now);
    let final_status = if review { "review" } else { status };
    ok(json!({ "id": id, "status": final_status, "review": review, "scheduled": scheduled }))
}

async fn names(st: &AppState, table: &str, col: &str, key: &str, keys: &[P]) -> Result<Vec<String>, E> {
    if keys.is_empty() {
        return Ok(vec![]);
    }
    let sql = format!("SELECT {col} AS n FROM {table} WHERE {key} IN ({}) ORDER BY {col}", marks(keys.len()));
    Ok(st.news.all(&sql, keys).await?.iter().map(|r| s(r, "n")).collect())
}

async fn post_targets(st: &AppState, id: i64) -> Result<Targets, E> {
    let depts = st.news.ids("SELECT department_id FROM news_post_depts WHERE post_id = ?", &p![id]).await?;
    let users = st.news.ids("SELECT user_id FROM news_post_users WHERE post_id = ?", &p![id]).await?;
    let roles = st.news.all("SELECT role_code FROM news_post_roles WHERE post_id = ?", &p![id]).await?.iter().map(|r| s(r, "role_code")).collect();
    Ok(Targets { depts, users, roles })
}

async fn name_or_null(st: &AppState, uid: Option<i64>) -> Value {
    match uid {
        Some(x) => json!(st.news.name_of(x).await),
        None => Value::Null,
    }
}

pub async fn detail(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    let user = u.0;
    let p0 = st.news.viewable(&user, id).await?;
    let published = NewsService::is_published(&p0);
    if published {
        st.news.mark_read(id, user.id, false).await?;
        let t = now_str();
        st.news
            .run(
                "INSERT INTO news_views (post_id, user_id, first_at, last_at, view_count) VALUES (?, ?, ?, ?, 1) \
                 ON CONFLICT(post_id, user_id) DO UPDATE SET last_at = excluded.last_at, view_count = news_views.view_count + 1",
                &p![id, user.id, t.clone(), t],
            )
            .await?;
        st.news.run("UPDATE news_posts SET view_count = view_count + 1 WHERE id = ?", &p![id]).await?;
    }
    let mut r = st
        .news
        .one(&format!("{SELECT_SQL} {FROM_SQL} WHERE p.id = ?"), &p![user.id, user.id, user.id, user.id, id])
        .await?
        .ok_or_else(|| missing("Không tìm thấy bài viết"))?;
    flags(&mut r);
    let type_ = s(&r, "type");
    match type_.as_str() {
        "poll" => r["poll"] = inside::poll_view(&st.news, &p0, &user, false).await?,
        "event" => r["event"] = inside::event_view(&st.news, &p0, &user, false).await?,
        _ => {}
    }
    if let Some(cid) = id_of(&p0, "channel_id") {
        r["channel"] = st.news.channel(cid).await?.map_or(Value::Null, |c| json!({ "id": c["id"], "name": c["name"], "color": c["color"] }));
    }
    r["scheduled"] = json!(s(&r, "status") == "published" && s(&r, "publish_at") > now_str());
    let t = post_targets(&st, id).await?;
    r["dept_names"] = json!(names(&st, "departments", "name", "id", &id_list(&t.depts)).await?);
    r["user_names"] = json!(names(&st, "users", "full_name", "id", &id_list(&t.users)).await?);
    r["role_names"] = json!(names(&st, "roles", "name", "code", &t.roles.iter().map(P::from).collect::<Vec<_>>()).await?);
    r["dept_ids"] = json!(t.depts);
    r["user_ids"] = json!(t.users);
    r["role_codes"] = json!(t.roles);
    r["review"] = match st.news.review_config(id_of(&p0, "channel_id"), id_of(&p0, "category_id")).await? {
        Some((_, chan, name)) => json!({ "required": true, "source": if chan { "channel" } else { "category" }, "name": name }),
        None => json!({ "required": false }),
    };
    for (key, col) in [("reviewed_by_name", "reviewed_by"), ("bounty_awarded_name", "bounty_awarded_to"), ("idea_decided_by_name", "idea_decided_by")] {
        r[key] = name_or_null(&st, id_of(&p0, col)).await;
    }
    let mut following = false;
    let mut followers = 0;
    let mut experts = vec![];
    if type_ == "question" {
        let f = st.news.followers("post", id).await?;
        following = f.contains(&user.id);
        followers = f.len();
        if let Some(t) = st.news.one("SELECT * FROM news_qa_topics WHERE id = ? AND deleted_at IS NULL", &p![id_of(&p0, "qa_topic_id")]).await? {
            experts = parse_ids(&s(&t, "expert_ids"));
            let fl = st.news.followers("topic", i(&t, "id")).await?.contains(&user.id);
            r["topic"] = json!({ "id": t["id"], "name": t["name"], "expert_ids": experts, "following": fl });
        }
    }
    r["following"] = json!(following);
    r["follower_count"] = json!(followers);
    r["kb_article"] = st
        .news
        .one("SELECT id, title, status FROM news_kb_articles WHERE id = ? AND deleted_at IS NULL", &p![id_of(&p0, "kb_article_id")])
        .await?
        .unwrap_or(Value::Null);
    r["files"] = json!(kb::files_of(&st.news, "news_post", id).await?);
    r["idea_history"] = json!(if type_ == "idea" {
        st.news.all("SELECT h.*, u.full_name AS user_name FROM news_idea_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.post_id = ? ORDER BY h.id DESC", &p![id]).await?
    } else {
        vec![]
    });
    r["accepted_comment"] = st
        .news
        .one(
            "SELECT c.id, c.body, c.created_at, c.user_id, u.full_name AS user_name, u.avatar_color FROM comments c JOIN users u ON u.id = c.user_id \
             WHERE c.id = ? AND c.deleted_at IS NULL",
            &p![id_of(&p0, "accepted_comment_id")],
        )
        .await?
        .unwrap_or(Value::Null);
    let edit = st.news.can_edit(&user, &p0).await?;
    let comment = st.news.can_comment(&user, &p0).await?;
    let review_post = s(&p0, "status") == "review" && st.news.is_reviewer(&user, &p0).await?;
    let director = st.news.role_codes(user.id).await?.iter().any(|x| x == "director");
    r["perm"] = json!({
        "edit": edit, "delete": edit, "stats": edit, "viewers": edit,
        "pin": edit && st.news.official(&user),
        "comment": comment,
        "like": published,
        "confirm": published && i(&p0, "important") != 0 && i(&p0, "author_id") != user.id,
        "accept": type_ == "question" && edit,
        "review": type_ == "idea" && (st.news.is_manager(&user) || director),
        "review_post": review_post,
        "save": true,
        "star": published,
        "to_kb": type_ == "question" && published && (edit || experts.contains(&user.id) || extra::is_kb_manager(&st.news, &user)),
        "export": (type_ == "poll" || type_ == "event") && (edit || user.can(PERM_REPORT) || st.news.is_manager(&user)),
    });
    if edit && published {
        let ids: Vec<i64> = st.news.recipients(&p0, true).await?.iter().map(|x| i(x, "id")).collect();
        let reads = read_rows(&st, id, &ids).await?;
        r["read_stats"] = json!({
            "total": ids.len(),
            "read": reads.values().filter(|x| !x["read_at"].is_null()).count(),
            "confirmed": reads.values().filter(|x| !x["confirmed_at"].is_null()).count(),
        });
    }
    ok(r)
}

pub async fn update(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let post = st.news.editable(&u, id).await?;
    let type_ = s(&post, "type");
    let official = st.news.official(&u);
    let now = now_str();
    let mut upd: Vec<(&str, P)> = vec![("updated_by", u.id.into()), ("updated_at", now.clone().into())];
    let mut new_title = s(&post, "title");
    if let Some(t) = opt_str(&b, "title", 300, "Tiêu đề")? {
        if t.is_empty() {
            return Err(bad("Tiêu đề là bắt buộc"));
        }
        new_title = t.clone();
        upd.push(("title", t.into()));
    }
    if let Some(t) = opt_str(&b, "body", 50_000, "Nội dung")? {
        upd.push(("body", Some(t).filter(|x| !x.is_empty()).into()));
    }
    let mut category_id = id_of(&post, "category_id");
    if b.get("category_id").is_some() {
        category_id = check_category(&st, opt_int(&b, "category_id")).await?;
        upd.push(("category_id", category_id.into()));
    }
    if official {
        if let Some(v) = opt_bool(&b, "pinned") {
            upd.push(("pinned", v.into()));
        }
        if let Some(v) = opt_bool(&b, "important") {
            upd.push(("important", (v && IMPORTANT_TYPES.contains(&type_.as_str())).into()));
        }
    }
    if type_ != "question" {
        if let Some(v) = opt_bool(&b, "allow_comments") {
            upd.push(("allow_comments", v.into()));
        }
    }
    if type_ == "question" && b.get("qa_topic_id").is_some() {
        upd.push(("qa_topic_id", check_topic(&st, opt_int(&b, "qa_topic_id")).await?.into()));
    }
    // Chuyển kênh.
    let old_channel = id_of(&post, "channel_id");
    let mut channel_id = old_channel;
    let mut moved_into = false;
    if b.get("channel_id").is_some() {
        let want = opt_int(&b, "channel_id").filter(|x| *x > 0);
        if want != old_channel {
            let ch = check_channel(&st, &u, want).await?;
            if !st.news.can_post_type(&u, &type_, ch.as_ref()).await? {
                return Err(deny("Bạn không được chuyển bài này sang nơi đăng đã chọn"));
            }
            channel_id = want;
            moved_into = want.is_some();
            upd.push(("channel_id", want.into()));
        }
    }
    let mut targets: Option<Targets> = None;
    if channel_id.is_some() {
        if b.get("audience").is_some() || moved_into {
            upd.push(("audience", "all".into()));
            targets = Some(Targets::default());
        }
    } else {
        let has_list = ["dept_ids", "user_ids", "role_codes"].iter().any(|k| b.get(*k).is_some());
        if b.get("audience").is_some() {
            check_choice(&b, "audience", &["all", "depts"])?;
            let a = if s(&b, "audience") == "depts" { "depts" } else { "all" };
            upd.push(("audience", a.into()));
            targets = Some(if a == "depts" {
                check_targets(&st, ids_of(b.get("dept_ids")), ids_of(b.get("user_ids")), role_list(b.get("role_codes"))).await?
            } else {
                Targets::default()
            });
        } else if has_list && s(&post, "audience") == "depts" {
            let cur = post_targets(&st, id).await?;
            let d = if b.get("dept_ids").is_some() { ids_of(b.get("dept_ids")) } else { cur.depts };
            let us = if b.get("user_ids").is_some() { ids_of(b.get("user_ids")) } else { cur.users };
            let ro = if b.get("role_codes").is_some() { role_list(b.get("role_codes")) } else { cur.roles };
            targets = Some(check_targets(&st, d, us, ro).await?);
        }
    }
    let old_status = s(&post, "status");
    let mut status = old_status.clone();
    if let Some(v) = opt_str(&b, "status", 20, "Trạng thái")?.filter(|x| !x.is_empty()) {
        if !["draft", "published", "hidden"].contains(&v.as_str()) {
            return Err(bad("trạng thái không hợp lệ"));
        }
        // Bài đang chờ duyệt: tác giả sửa không tự đăng được.
        if !(old_status == "review" && v == "published") {
            status = v;
        }
    }
    let new_publish = opt_datetime(&b, "publish_at", "Thời điểm đăng")?.flatten();
    let notified = !post["notified_at"].is_null();
    let was_live = NewsService::is_published(&post);
    let needs = st.news.needs_review(&u, channel_id, category_id).await?;
    // Cần duyệt khi: đăng lần đầu, hoặc chuyển bài sang nơi có kiểm duyệt.
    let relocated = channel_id != old_channel || category_id != id_of(&post, "category_id");
    let first_publish = !["published", "review"].contains(&old_status.as_str()) && !notified;
    let review_now = needs && status == "published" && (relocated || first_publish);
    let mut publish_at = new_publish;
    if status == "published" {
        let pa = publish_at.clone().unwrap_or_else(|| s(&post, "publish_at"));
        if pa.is_empty() || (!notified && pa < now) {
            publish_at = Some(now.clone());
        }
    }
    if let Some(pa) = publish_at {
        upd.push(("publish_at", pa.into()));
    }
    upd.push(("status", if review_now { "draft".into() } else { status.clone().into() }));
    let poll = match b.get("poll") {
        Some(v) if type_ == "poll" => {
            let ex = inside::get_poll(&st.news, id).await?;
            Some(inside::norm_poll(&st.news, Some(v), ex).await?)
        }
        _ => None,
    };
    let event = match b.get("event") {
        Some(v) if type_ == "event" => {
            let ex = inside::get_event(&st.news, id).await?;
            Some(inside::norm_event(&st.news, Some(v), ex).await?)
        }
        _ => None,
    };
    let file_ids = ids_of(b.get("file_ids"));
    check_files(&st, &u, &file_ids).await?;
    st.news.update("news_posts", id, upd).await?;
    if let Some(t) = &targets {
        set_targets(&st, id, t).await?;
    }
    if let Some(d) = poll {
        inside::save_poll(&st.news, id, d, u.id).await?;
    }
    let mut moved = false;
    if let Some(d) = event {
        moved = inside::save_event(&st.news, id, d, u.id).await?;
    }
    attach(&st, &u, &file_ids, "news_post", id).await?;
    if review_now {
        extra::submit_for_review(&st.news, id, &u).await?;
        status = "review".into();
    } else if status == "published" {
        st.news.dispatch_publish(id).await?;
    }
    if moved && was_live {
        inside::notify_event_changed(&st.news, id, u.id).await?;
    }
    let verb = if review_now { "Sửa và gửi duyệt" } else { "Sửa" };
    st.news.audit(Some(u.id), "news.update", "news_post", id, &format!("{verb} bài: {new_title}")).await;
    ok(json!({ "ok": true, "status": status, "review": review_now }))
}

pub async fn remove(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let post = st.news.editable(&u, id).await?;
    let t = now_str();
    st.news.update("news_posts", id, vec![("deleted_at", t.clone().into()), ("deleted_by", u.id.into()), ("updated_by", u.id.into()), ("updated_at", t.into())]).await?;
    // Hoàn điểm treo chưa trao.
    let bounty = i(&post, "bounty");
    if bounty > 0 && id_of(&post, "bounty_awarded_to").is_none() {
        extra::ledger(&st.news, i(&post, "author_id"), bounty, "bounty_refund", Some(id), "Hoàn điểm treo do câu hỏi bị xóa").await?;
        st.news.update("news_posts", id, vec![("bounty", 0i64.into())]).await?;
    }
    st.news.audit(Some(u.id), "news.delete", "news_post", id, &format!("Xóa bài (vào thùng rác 30 ngày): {}", s(&post, "title"))).await;
    ok(json!({ "ok": true, "trash_days": 30 }))
}

pub async fn set_status(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let post = st.news.editable(&u, id).await?;
    let mut status = s(&b, "status");
    if !["draft", "published", "hidden"].contains(&status.as_str()) {
        return Err(bad("Trạng thái không hợp lệ"));
    }
    let publish = status == "published";
    if s(&post, "status") == "review" && publish {
        return Err(bad("Bài đang chờ duyệt, người duyệt sẽ đăng khi duyệt"));
    }
    let now = now_str();
    let notified = !post["notified_at"].is_null();
    let review = publish && !notified && st.news.needs_review(&u, id_of(&post, "channel_id"), id_of(&post, "category_id")).await?;
    let mut upd: Vec<(&str, P)> = vec![("updated_by", u.id.into()), ("updated_at", now.clone().into())];
    if publish {
        let pa = s(&post, "publish_at");
        if pa.is_empty() || (!notified && pa < now) {
            upd.push(("publish_at", now.into()));
        }
    }
    if !review {
        upd.push(("status", status.clone().into()));
    }
    st.news.update("news_posts", id, upd).await?;
    if review {
        extra::submit_for_review(&st.news, id, &u).await?;
        status = "review".into();
    } else if publish {
        st.news.dispatch_publish(id).await?;
    }
    let label = match status.as_str() {
        "review" => "Gửi duyệt",
        "draft" => "Chuyển về nháp",
        "hidden" => "Ẩn",
        _ => "Đăng",
    };
    st.news.audit(Some(u.id), &format!("news.{status}"), "news_post", id, &format!("{label} bài: {}", s(&post, "title"))).await;
    ok(json!({ "ok": true, "review": review }))
}

pub async fn pin(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let post = st.news.editable(&u, id).await?;
    if !st.news.official(&u) {
        return Err(deny("bạn không có quyền ghim bài"));
    }
    // Không gửi `pinned` ⇒ đảo trạng thái (giao diện Vue mới).
    let pinned = opt_bool(&b, "pinned").unwrap_or(i(&post, "pinned") == 0);
    st.news.update("news_posts", id, vec![("pinned", pinned.into()), ("updated_by", u.id.into()), ("updated_at", now_str().into())]).await?;
    let verb = if pinned { "Ghim" } else { "Bỏ ghim" };
    st.news.audit(Some(u.id), "news.pin", "news_post", id, &format!("{verb} bài: {}", s(&post, "title"))).await;
    ok(json!({ "ok": true, "pinned": i64::from(pinned) }))
}

// ── Thích ──────────────────────────────────────────────────────────────────────────────────
async fn set_like(st: &AppState, u: &User, id: i64, want: Option<bool>) -> R {
    let post = st.news.viewable(u, id).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Bài viết chưa được đăng"));
    }
    let had = st.news.exists("SELECT 1 AS x FROM news_likes WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    let want = want.unwrap_or(!had);
    if want {
        st.news.run("INSERT OR IGNORE INTO news_likes (post_id, user_id, created_at) VALUES (?, ?, ?)", &p![id, u.id, now_str()]).await?;
    } else {
        st.news.run("DELETE FROM news_likes WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    }
    let n = st.news.num("SELECT COUNT(*) FROM news_likes WHERE post_id = ?", &p![id]).await?;
    ok(json!({ "liked": want, "like_count": n }))
}
/// POST đảo trạng thái thích (khớp Node).
pub async fn like(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    set_like(&st, &u, id, None).await
}
pub async fn unlike(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    set_like(&st, &u, id, Some(false)).await
}
pub async fn likes(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    st.news.viewable(&u.0, id).await?;
    ok(json!(st
        .news
        .all(
            "SELECT l.user_id, l.created_at, u.full_name, u.avatar_color, u.title, d.name AS department_name \
             FROM news_likes l JOIN users u ON u.id = l.user_id LEFT JOIN departments d ON d.id = u.department_id \
             WHERE l.post_id = ? ORDER BY l.created_at DESC",
            &p![id],
        )
        .await?))
}

// ── Đã đọc / xác nhận ──────────────────────────────────────────────────────────────────────
pub async fn read(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    st.news.viewable(&u, id).await?;
    st.news.mark_read(id, u.id, opt_bool(&b, "confirm") == Some(true)).await?;
    ok(json!({ "ok": true }))
}
/// Bài quan trọng người dùng nhìn thấy được mà chưa xác nhận đã đọc.
pub(super) async fn pending_confirm(news: &super::NewsService, u: &platform_core::User) -> Result<Vec<Value>, sqlx::Error> {
    let (cond, mut ps) = news.visible_where(u).await?;
    ps.push(P::I(u.id));
    news.all(
        &format!("SELECT p.id, p.title, p.publish_at FROM news_posts p WHERE p.deleted_at IS NULL AND p.important = 1 AND {cond} AND NOT EXISTS (SELECT 1 FROM news_reads r WHERE r.post_id = p.id AND r.user_id = ? AND r.confirmed_at IS NOT NULL) ORDER BY p.publish_at DESC LIMIT 50"),
        &ps,
    )
    .await
}

pub async fn must_confirm(State(st): St, Mu(u): Mu) -> R {
    ok(json!({ "items": pending_confirm(&st.news, &u).await? }))
}

pub async fn confirm(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let post = st.news.viewable(&u, id).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Bài viết chưa được đăng"));
    }
    if i(&post, "important") == 0 {
        return Err(bad("Bài viết không yêu cầu xác nhận đã đọc"));
    }
    st.news.mark_read(id, u.id, true).await?;
    st.news.audit(Some(u.id), "news.confirm", "news_post", id, &format!("Xác nhận đã đọc: {}", s(&post, "title"))).await;
    let r = st.news.one("SELECT confirmed_at FROM news_reads WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    ok(json!({ "ok": true, "confirmed_at": r.map(|x| x["confirmed_at"].clone()) }))
}

async fn read_rows(st: &AppState, id: i64, ids: &[i64]) -> Result<HashMap<i64, Value>, E> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let mut ps = p![id];
    ps.extend(id_list(ids));
    let sql = format!("SELECT user_id, read_at, confirmed_at FROM news_reads WHERE post_id = ? AND user_id IN ({})", marks(ids.len()));
    Ok(st.news.all(&sql, &ps).await?.into_iter().map(|r| (i(&r, "user_id"), r)).collect())
}

pub async fn reads(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    let post = st.news.editable(&u.0, id).await?;
    let mut items = st.news.recipients(&post, true).await?;
    let ids: Vec<i64> = items.iter().map(|x| i(x, "id")).collect();
    let map = read_rows(&st, id, &ids).await?;
    let (mut read, mut confirmed) = (0, 0);
    for x in &mut items {
        let r = map.get(&i(x, "id"));
        x["read_at"] = r.map_or(Value::Null, |r| r["read_at"].clone());
        x["confirmed_at"] = r.map_or(Value::Null, |r| r["confirmed_at"].clone());
        read += i64::from(!x["read_at"].is_null());
        confirmed += i64::from(!x["confirmed_at"].is_null());
    }
    ok(json!({ "important": i(&post, "important") != 0, "total": items.len(), "read": read, "confirmed": confirmed, "items": items }))
}

pub async fn viewers(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    let post = st.news.editable(&u.0, id).await?;
    let items = st
        .news
        .all(
            "SELECT v.user_id, v.first_at, v.last_at, v.view_count, u.full_name, u.title, u.avatar_color, d.name AS department_name \
             FROM news_views v JOIN users u ON u.id = v.user_id LEFT JOIN departments d ON d.id = u.department_id \
             WHERE v.post_id = ? AND v.user_id <> ? ORDER BY v.first_at DESC",
            &p![id, i(&post, "author_id")],
        )
        .await?;
    ok(json!({ "total": items.len(), "items": items }))
}

pub async fn remind(State(st): St, Mu(u): Mu, Path(id): Path<i64>) -> R {
    let post = st.news.editable(&u, id).await?;
    if !NewsService::is_published(&post) {
        return Err(bad("Bài viết chưa được đăng"));
    }
    let important = i(&post, "important") != 0;
    let col = if important { "confirmed_at" } else { "read_at" };
    let done = st.news.ids(&format!("SELECT user_id FROM news_reads WHERE post_id = ? AND {col} IS NOT NULL"), &p![id]).await?;
    let targets: Vec<i64> = st.news.recipients(&post, true).await?.iter().map(|x| i(x, "id")).filter(|x| !done.contains(x)).collect();
    let title = format!("Nhắc {}: {}", if important { "xác nhận đã đọc" } else { "đọc" }, s(&post, "title"));
    let body = important.then_some("Đề nghị đọc và bấm \"Xác nhận đã đọc\".");
    let n = st.news.notify(&targets, "news.remind", &title, body, &format!("/news/{id}"), ("news_post", id), Some(u.id)).await;
    st.news.audit(Some(u.id), "news.remind", "news_post", id, &format!("Nhắc {n} người: {}", s(&post, "title"))).await;
    ok(json!({ "ok": true, "count": n }))
}

// ── Hỏi đáp: chọn câu trả lời ──────────────────────────────────────────────────────────────
pub async fn accept(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let post = st.news.editable(&u, id).await?;
    if s(&post, "type") != "question" {
        return Err(bad("Chỉ áp dụng cho câu hỏi trên diễn đàn"));
    }
    let now = now_str();
    let Some(cid) = opt_int(&b, "comment_id").filter(|x| *x > 0) else {
        st.news.update("news_posts", id, vec![("accepted_comment_id", P::N), ("accepted_at", P::N), ("resolved", 0i64.into()), ("resolved_at", P::N), ("updated_at", now.into())]).await?;
        extra::settle_bounty(&st.news, id, None).await?;
        st.news.audit(Some(u.id), "news.unaccept", "news_post", id, &format!("Bỏ chọn câu trả lời: {}", s(&post, "title"))).await;
        return ok(json!({ "ok": true }));
    };
    let c = st
        .news
        .one("SELECT * FROM comments WHERE id = ? AND entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL", &p![cid, id])
        .await?
        .ok_or_else(|| bad("Câu trả lời không thuộc câu hỏi này"))?;
    st.news.update("news_posts", id, vec![("accepted_comment_id", cid.into()), ("accepted_at", now.clone().into()), ("resolved", 1i64.into()), ("resolved_at", now.clone().into()), ("updated_at", now.into())]).await?;
    let answerer = i(&c, "user_id");
    extra::settle_bounty(&st.news, id, Some(answerer)).await?;
    let text: String = s(&c, "body").chars().take(200).collect();
    st.news
        .notify(&[answerer], "news.accepted", &format!("Câu trả lời của bạn được chấp nhận: {}", s(&post, "title")), Some(&text), &format!("/news/{id}"), ("news_post", id), Some(u.id))
        .await;
    st.news.audit(Some(u.id), "news.accept", "news_post", id, &format!("Chấp nhận câu trả lời #{cid}: {}", s(&post, "title"))).await;
    ok(json!({ "ok": true }))
}
pub async fn resolve(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let post = st.news.editable(&u, id).await?;
    if s(&post, "type") != "question" {
        return Err(bad("Chỉ áp dụng cho câu hỏi trên diễn đàn"));
    }
    let v = opt_bool(&b, "resolved") == Some(true);
    st.news.update("news_posts", id, vec![("resolved", v.into()), ("resolved_at", v.then(now_str).into()), ("updated_at", now_str().into())]).await?;
    st.news.audit(Some(u.id), "news.resolve", "news_post", id, &format!("Cập nhật giải đáp: {}", s(&post, "title"))).await;
    ok(json!({ "ok": true }))
}

// ── Sáng kiến ──────────────────────────────────────────────────────────────────────────────
fn loi_xet_sang_kien(lanh_dao: &str) -> String {
    format!("Chỉ {lanh_dao} hoặc người quản lý Bảng tin được xét sáng kiến")
}

pub async fn idea_status(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    const NAMES: [(&str, &str); 4] = [("new", "Mới"), ("reviewing", "Đang xem xét"), ("applied", "Được áp dụng"), ("rejected", "Không áp dụng")];
    let post = st.news.viewable(&u, id).await?;
    if s(&post, "type") != "idea" {
        return Err(bad("Bài viết không phải sáng kiến – góp ý"));
    }
    if !(st.news.is_manager(&u) || st.news.role_codes(u.id).await?.iter().any(|x| x == "director")) {
        return Err(deny(&loi_xet_sang_kien(&platform_core::cau_hinh::ban_lanh_dao(&st.news.pg).await)));
    }
    let status = s(&b, "status");
    let label = NAMES.iter().find(|x| x.0 == status).map(|x| x.1).ok_or_else(|| bad("Trạng thái không hợp lệ"))?;
    let note = opt_str(&b, "note", 5000, "Ý kiến")?;
    let effect = opt_str(&b, "effect", 5000, "Hiệu quả")?;
    let now = now_str();
    let mut upd: Vec<(&str, P)> = vec![("idea_status", status.clone().into()), ("idea_decided_by", u.id.into()), ("idea_decided_at", now.clone().into()), ("updated_at", now.clone().into())];
    if let Some(v) = &note {
        upd.push(("idea_note", Some(v.clone()).filter(|x| !x.is_empty()).into()));
    }
    if let Some(v) = &effect {
        upd.push(("idea_effect", Some(v.clone()).filter(|x| !x.is_empty()).into()));
    }
    let applied: P = if status == "applied" {
        match opt_str(&b, "applied_at", 10, "Ngày áp dụng")?.filter(|x| !x.is_empty()) {
            Some(d) => format!("{} {}", datetime(&d, "Ngày áp dụng")?, &now[11..]).into(),
            None if s(&post, "idea_status") == "applied" && !s(&post, "applied_at").is_empty() => s(&post, "applied_at").into(),
            None => now.clone().into(),
        }
    } else {
        P::N
    };
    upd.push(("applied_at", applied));
    st.news.update("news_posts", id, upd).await?;
    let hist = [note.clone().filter(|x| !x.is_empty()), effect.clone().filter(|x| !x.is_empty()).map(|x| format!("Hiệu quả: {x}"))]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join("\n");
    st.news
        .insert("news_idea_history", vec![("post_id", id.into()), ("user_id", u.id.into()), ("from_status", post["idea_status"].as_str().into()), ("to_status", status.clone().into()), ("note", Some(hist).filter(|x| !x.is_empty()).into()), ("created_at", now.into())])
        .await?;
    if s(&post, "idea_status") != status {
        let body = note.or(effect).filter(|x| !x.is_empty());
        st.news
            .notify(&[i(&post, "author_id")], "news.idea_status", &format!("Sáng kiến \"{}\": {label}", s(&post, "title")), body.as_deref(), &format!("/news/{id}"), ("news_post", id), Some(u.id))
            .await;
    }
    st.news.audit(Some(u.id), "news.idea_status", "news_post", id, &format!("Sáng kiến \"{}\": {label}", s(&post, "title"))).await;
    ok(json!({ "ok": true }))
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[test]
    fn loi_xet_sang_kien_theo_ban_lanh_dao() {
        assert_eq!(loi_xet_sang_kien(platform_core::cau_hinh::BAN_LANH_DAO_MAC_DINH), "Chỉ Ban Giám đốc hoặc người quản lý Bảng tin được xét sáng kiến");
        assert!(loi_xet_sang_kien("Ban Lãnh đạo Sở").starts_with("Chỉ Ban Lãnh đạo Sở hoặc"));
    }
}
