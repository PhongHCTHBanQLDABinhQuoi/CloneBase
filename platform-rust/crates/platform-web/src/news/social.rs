//! news — cảm xúc, trả lời lồng nhau, tắt thông báo theo bài, cây tri thức và xác nhận đã đọc.
//! Mọi tuyến kiểm quyền xem của chính bài đó trước (kênh riêng: quản trị cũng phải là thành viên).

use super::*;
use axum::extract::{Path, State};
use platform_core::User;
use serde_json::{json, Value};

type St = State<AppState>;

pub(super) const REACTIONS: &[&str] = &["tim", "vui", "ngac_nhien", "buon", "ung_ho"];
const MAX_DEPTH: usize = 20;

async fn post_of(st: &AppState, u: &User, id: i64) -> Result<Value, E> {
    let p = st.news.get(id).await?.ok_or_else(|| missing("Không tìm thấy bài"))?;
    if !st.news.can_view(u, &p).await? {
        return Err(deny("Bạn không có quyền xem bài này"));
    }
    Ok(p)
}

async fn reaction_state(st: &AppState, pid: i64, uid: i64) -> Result<Value, E> {
    let rows = st.news.all("SELECT r.kind, r.user_id, u.full_name FROM news_reactions r JOIN users u ON u.id = r.user_id WHERE r.post_id = ? ORDER BY r.created_at LIMIT 500", &p![pid]).await?;
    let mine = rows.iter().find(|r| i(r, "user_id") == uid).map(|r| s(r, "kind"));
    let kinds: Vec<Value> = REACTIONS
        .iter()
        .map(|k| {
            let names: Vec<String> = rows.iter().filter(|r| s(r, "kind") == *k).map(|r| s(r, "full_name")).collect();
            json!({ "kind": k, "count": names.len(), "names": names.into_iter().take(20).collect::<Vec<_>>() })
        })
        .collect();
    let muted = st.news.num("SELECT COUNT(*) FROM news_mutes WHERE post_id = ? AND user_id = ?", &p![pid, uid]).await? > 0;
    Ok(json!({ "kinds": kinds, "mine": mine, "muted": muted }))
}
pub(super) async fn reactions(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    post_of(&st, &u.0, id).await?;
    ok(reaction_state(&st, id, u.0.id).await?)
}
/// `{ kind }` để thả hoặc đổi; `{ kind: null }` để bỏ.
pub(super) async fn react(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let p = post_of(&st, &u, id).await?;
    if s(&p, "status") != "published" {
        return Err(bad("Chỉ thả cảm xúc trên bài đã đăng"));
    }
    let kind = s(&b, "kind");
    if kind.is_empty() {
        st.news.run("DELETE FROM news_reactions WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    } else {
        if !REACTIONS.contains(&kind.as_str()) {
            return Err(bad("Cảm xúc không hợp lệ"));
        }
        st.news
            .run("INSERT INTO news_reactions (post_id, user_id, kind, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, user_id) DO UPDATE SET kind = excluded.kind", &p![id, u.id, kind, now_str()])
            .await?;
    }
    ok(reaction_state(&st, id, u.id).await?)
}
/// Tắt / bật lại thông báo của riêng một bài (kể cả bình chọn) cho chính mình.
pub(super) async fn mute(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    post_of(&st, &u, id).await?;
    let muted = b.get("muted").and_then(Value::as_bool).unwrap_or(true);
    if muted {
        st.news.run("INSERT OR IGNORE INTO news_mutes (post_id, user_id, created_at) VALUES (?, ?, ?)", &p![id, u.id, now_str()]).await?;
    } else {
        st.news.run("DELETE FROM news_mutes WHERE post_id = ? AND user_id = ?", &p![id, u.id]).await?;
    }
    ok(json!({ "muted": muted }))
}

/// Quan hệ cha – con giữa các bình luận của bài (bình luận vẫn nằm ở bảng chung).
pub(super) async fn replies(State(st): St, u: crate::auth::AuthUser, Path(id): Path<i64>) -> R {
    post_of(&st, &u.0, id).await?;
    let rows = st
        .news
        .all("SELECT l.comment_id, l.parent_id FROM news_reply_links l JOIN comments c ON c.id = l.comment_id WHERE c.entity = 'news_post' AND c.entity_id = ? AND c.deleted_at IS NULL", &p![id])
        .await?;
    ok(json!({ "items": rows }))
}
pub(super) async fn reply(State(st): St, Mu(u): Mu, Path(id): Path<i64>, Body(b): Body) -> R {
    let p = post_of(&st, &u, id).await?;
    if !st.news.can_comment(&u, &p).await? {
        return Err(deny("Bài này không nhận bình luận"));
    }
    let body = req_str(&b, "body", 5000, "Nội dung trả lời")?;
    let parent = b.get("parent_id").and_then(Value::as_i64).unwrap_or(0);
    let target = st
        .news
        .one("SELECT user_id FROM comments WHERE id = ? AND entity = 'news_post' AND entity_id = ? AND deleted_at IS NULL", &p![parent, id])
        .await?
        .ok_or_else(|| missing("Bình luận được trả lời không còn"))?;
    let mut depth = 0;
    let mut cur = parent;
    while depth < MAX_DEPTH {
        match st.news.ids("SELECT parent_id FROM news_reply_links WHERE comment_id = ?", &p![cur]).await?.first() {
            Some(x) => cur = *x,
            None => break,
        }
        depth += 1;
    }
    if depth >= MAX_DEPTH {
        return Err(bad("Chuỗi trả lời quá sâu"));
    }
    let cid = st.news.insert("comments", vec![("entity", "news_post".into()), ("entity_id", id.into()), ("user_id", u.id.into()), ("body", body.clone().into()), ("created_at", now_str().into())]).await?;
    st.news.run("INSERT INTO news_reply_links (comment_id, parent_id) VALUES (?, ?)", &p![cid, parent]).await?;
    // Chỉ báo người được trả lời nếu họ còn xem được bài.
    let to = i(&target, "user_id");
    if to != u.id {
        if let Some(other) = platform_core::rbac::load_user(&st.news.pg, to).await? {
            if st.news.can_view(&other, &p).await? {
                let title = format!("{} đã trả lời bình luận của bạn", st.news.name_of(u.id).await);
                st.news.notify(&[to], "news.reply", &title, Some(&body), &format!("/news/{id}"), ("news_post", id), Some(u.id)).await;
            }
        }
    }
    ok(json!({ "id": cid }))
}

// ── cây tri thức ──────────────────────────────────────────────────────────────────────────────
/// Mọi bài người gọi xem được, kèm bài cha và trạng thái xác nhận đọc của chính họ.
pub(super) async fn tree(State(st): St, u: crate::auth::AuthUser) -> R {
    let user = u.0;
    let manage = extra::is_kb_manager(&st.news, &user);
    let mut rows = st
        .news
        .all(
            "SELECT a.id, a.title, a.status, a.version, a.category_id, a.author_id, t.parent_id, COALESCE(t.require_ack, 0) AS require_ack, k.version AS acked_version, k.acked_at \
             FROM news_kb_articles a LEFT JOIN news_kb_tree t ON t.article_id = a.id LEFT JOIN news_kb_acks k ON k.article_id = a.id AND k.user_id = ? \
             WHERE a.deleted_at IS NULL ORDER BY a.title COLLATE NOCASE",
            &p![user.id],
        )
        .await?;
    rows.retain(|a| s(a, "status") == "published" || manage || i(a, "author_id") == user.id);
    let visible: std::collections::HashSet<i64> = rows.iter().map(|a| i(a, "id")).collect();
    for a in &mut rows {
        let required = i(a, "require_ack") != 0;
        let acked = i(a, "acked_version") == i(a, "version") && !a["acked_version"].is_null();
        a["require_ack"] = json!(required);
        a["acked"] = json!(acked);
        // Bài cha không xem được thì hiện ở gốc, không lộ bài đó.
        if a["parent_id"].as_i64().is_some_and(|p| !visible.contains(&p)) {
            a["parent_id"] = Value::Null;
        }
    }
    ok(json!({ "items": rows, "can_manage": manage }))
}
async fn article(st: &AppState, u: &User, id: i64) -> Result<Value, E> {
    let a = st.news.one("SELECT id, title, status, version, author_id FROM news_kb_articles WHERE id = ? AND deleted_at IS NULL", &p![id]).await?.ok_or_else(|| missing("Không tìm thấy bài tri thức"))?;
    if s(&a, "status") != "published" && i(&a, "author_id") != u.id && !extra::is_kb_manager(&st.news, u) {
        return Err(deny("Bài tri thức đang ở dạng nháp"));
    }
    Ok(a)
}
/// Đặt bài cha và yêu cầu xác nhận đọc. Tác giả hoặc người quản lý Kho tri thức.
pub(super) async fn place(State(st): St, Mu(u): Mu, Path(kid): Path<i64>, Body(b): Body) -> R {
    let a = article(&st, &u, kid).await?;
    if i(&a, "author_id") != u.id && !extra::is_kb_manager(&st.news, &u) {
        return Err(deny("Chỉ tác giả hoặc người quản lý Kho tri thức được sắp xếp bài này"));
    }
    let parent = b.get("parent_id").and_then(Value::as_i64).filter(|x| *x > 0);
    if let Some(p) = parent {
        article(&st, &u, p).await?;
        let mut cur = Some(p);
        for _ in 0..MAX_DEPTH {
            let Some(c) = cur else { break };
            if c == kid {
                return Err(bad("Không đặt bài vào chính nó hoặc bài con của nó"));
            }
            cur = st.news.one("SELECT parent_id FROM news_kb_tree WHERE article_id = ?", &p![c]).await?.and_then(|r| r["parent_id"].as_i64());
        }
        if cur.is_some() {
            return Err(bad("Cây tri thức tối đa 20 cấp"));
        }
    }
    let require = b.get("require_ack").and_then(Value::as_bool);
    let old = st.news.one("SELECT require_ack FROM news_kb_tree WHERE article_id = ?", &p![kid]).await?.map_or(0, |r| i(&r, "require_ack"));
    let require = require.map_or(old, i64::from);
    st.news
        .run("INSERT INTO news_kb_tree (article_id, parent_id, require_ack) VALUES (?, ?, ?) ON CONFLICT(article_id) DO UPDATE SET parent_id = excluded.parent_id, require_ack = excluded.require_ack", &p![kid, parent, require])
        .await?;
    st.news.audit(Some(u.id), "news.kb.place", "news_kb", kid, &format!("Sắp xếp bài tri thức: {}", s(&a, "title"))).await;
    ok(json!({ "ok": true }))
}
/// Xác nhận đã đọc phiên bản hiện hành; bài sửa bản mới thì phải xác nhận lại.
pub(super) async fn ack(State(st): St, Mu(u): Mu, Path(kid): Path<i64>) -> R {
    let a = article(&st, &u, kid).await?;
    if s(&a, "status") != "published" {
        return Err(bad("Bài chưa đăng"));
    }
    st.news
        .run("INSERT INTO news_kb_acks (article_id, user_id, version, acked_at) VALUES (?, ?, ?, ?) ON CONFLICT(article_id, user_id) DO UPDATE SET version = excluded.version, acked_at = excluded.acked_at", &p![kid, u.id, i(&a, "version"), now_str()])
        .await?;
    ok(json!({ "ok": true }))
}
/// Ai đã / chưa xác nhận — chỉ người quản lý Kho tri thức và tác giả.
pub(super) async fn acks(State(st): St, u: crate::auth::AuthUser, Path(kid): Path<i64>) -> R {
    let a = article(&st, &u.0, kid).await?;
    if i(&a, "author_id") != u.0.id && !extra::is_kb_manager(&st.news, &u.0) {
        return Err(deny("Bạn không xem được danh sách xác nhận"));
    }
    let rows = st
        .news
        .all(
            "SELECT u.id, u.full_name, CASE WHEN k.version = ? THEN k.acked_at END AS acked_at FROM users u \
             LEFT JOIN news_kb_acks k ON k.article_id = ? AND k.user_id = u.id \
             WHERE u.status = 'active' AND u.deleted_at IS NULL ORDER BY acked_at IS NULL, u.full_name LIMIT 2000",
            &p![i(&a, "version"), kid],
        )
        .await?;
    ok(json!({ "items": rows }))
}
