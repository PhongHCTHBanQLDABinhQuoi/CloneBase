//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/news/index.js.

use super::{NewsService, TYPES};
use crate::admin::overview::{all, i, js, num, part, s};
use crate::docs::db::P;
use crate::docs::now_str;
use crate::tables_svc::unaccent;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn type_label(t: &str) -> &str {
    TYPES.iter().find(|x| x.0 == t).map_or("undefined", |x| x.1)
}
fn fmt(x: &str) -> String {
    if x.is_empty() {
        return String::new();
    }
    format!("{} {}/{}/{}", part(x, 11, 16), part(x, 8, 10), part(x, 5, 7), part(x, 0, 4))
}
/// `encodeURIComponent` của JS.
fn encode_uri_component(x: &str) -> String {
    x.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let (w, ps) = NewsService::new(db.clone()).visible_where(u).await?;
    let nq = unaccent(q);
    let rows = all(
        db,
        &format!("SELECT p.id, p.title, p.body, p.type, p.publish_at FROM news_posts p WHERE p.deleted_at IS NULL AND {w} ORDER BY p.publish_at DESC, p.id DESC LIMIT 2000"),
        &ps,
    )
    .await?;
    let mut out: Vec<Value> = rows
        .iter()
        .filter(|p| unaccent(&format!("{} {}", js(p, "title"), s(p, "body"))).contains(&nq))
        .take(8)
        .map(|p| {
            let at = s(p, "publish_at");
            let day = if at.is_empty() { String::new() } else { format!("{}/{}/{}", part(at, 8, 10), part(at, 5, 7), part(at, 0, 4)) };
            json!({ "type": "Bảng tin", "title": p["title"], "subtitle": format!("{}, {day}", type_label(s(p, "type"))), "link": format!("/news/{}", i(p, "id")) })
        })
        .collect();
    let kb = all(db, "SELECT id, title, tags, body_text FROM news_kb_articles WHERE deleted_at IS NULL AND status = 'published' ORDER BY updated_at DESC LIMIT 2000", &[]).await?;
    for a in &kb {
        if out.len() >= 14 {
            break;
        }
        if unaccent(&format!("{} {}", js(a, "title"), s(a, "tags"))).contains(&nq) || s(a, "body_text").contains(&nq) {
            out.push(json!({ "type": "Kho tri thức", "title": a["title"], "subtitle": "Bài tri thức", "link": format!("/news/kb/{}", i(a, "id")) }));
        }
    }
    let lib = all(db, "SELECT id, title, description, doc_type, content_text FROM news_library WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 2000", &[]).await?;
    for l in &lib {
        if out.len() >= 18 {
            break;
        }
        if unaccent(&format!("{} {}", js(l, "title"), s(l, "description"))).contains(&nq) || s(l, "content_text").contains(&nq) {
            let dt = s(l, "doc_type");
            out.push(json!({ "type": "Thư viện tài liệu", "title": l["title"], "subtitle": if dt.is_empty() { "Tài liệu" } else { dt },
                             "link": format!("/news/kb?tab=library&q={}", encode_uri_component(q)) }));
        }
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let now = now_str();
    let (w, vps) = NewsService::new(db.clone()).visible_where(u).await?;
    let with = |pre: Vec<P>, post: Vec<P>| -> Vec<P> { pre.into_iter().chain(vps.iter().cloned()).chain(post).collect() };
    let unconfirmed = num(
        db,
        &format!("SELECT COUNT(*) FROM news_posts p LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ? WHERE p.deleted_at IS NULL AND {w} AND p.important = 1 AND p.author_id <> ? AND r.confirmed_at IS NULL"),
        &with(vec![P::I(u.id)], vec![P::I(u.id)]),
    )
    .await?;
    let latest = all(
        db,
        &format!("SELECT p.id, p.title, p.type, p.important, p.publish_at, u.full_name AS author_name, r.read_at, r.confirmed_at FROM news_posts p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN news_reads r ON r.post_id = p.id AND r.user_id = ? WHERE p.deleted_at IS NULL AND {w} AND p.type IN ('announcement','post','poll','event') ORDER BY p.publish_at DESC, p.id DESC LIMIT 5"),
        &with(vec![P::I(u.id)], vec![]),
    )
    .await?;
    let events = all(
        db,
        &format!("SELECT p.id, p.title, e.start_at, e.location, (SELECT status FROM news_event_rsvps r WHERE r.post_id = p.id AND r.user_id = ?) AS my_rsvp FROM news_posts p JOIN news_events e ON e.post_id = p.id AND e.deleted_at IS NULL WHERE p.deleted_at IS NULL AND {w} AND p.type = 'event' AND e.cancelled_at IS NULL AND e.start_at >= ? ORDER BY e.start_at LIMIT 5"),
        &with(vec![P::I(u.id)], vec![P::S(now)]),
    )
    .await?;
    let latest_items: Vec<Value> = latest
        .iter()
        .map(|p| {
            let need_confirm = i(p, "important") != 0 && s(p, "confirmed_at").is_empty();
            let badge = if need_confirm { json!("Quan trọng – chưa xác nhận") } else if s(p, "read_at").is_empty() { json!("Chưa đọc") } else { Value::Null };
            json!({ "title": p["title"], "link": format!("/news/{}", i(p, "id")),
                    "subtitle": format!("{}, {}, {}", type_label(s(p, "type")), s(p, "author_name"), fmt(s(p, "publish_at"))),
                    "badge": badge, "badgeColor": if need_confirm { "red" } else { "blue" } })
        })
        .collect();
    let mut lists = vec![json!({ "title": "Bảng tin mới", "link": "/news", "icon": "rss", "emptyText": "Chưa có bài viết", "items": latest_items })];
    if !events.is_empty() {
        let items: Vec<Value> = events
            .iter()
            .map(|e| {
                let loc = s(e, "location");
                let extra = if loc.is_empty() { String::new() } else { format!(", {loc}") };
                let mut o = json!({ "title": e["title"], "link": format!("/news/{}", i(e, "id")), "subtitle": format!("{}{extra}", fmt(s(e, "start_at"))) });
                match s(e, "my_rsvp") {
                    "" => {
                        o["badge"] = json!("Chưa đăng ký");
                        o["badgeColor"] = json!("blue");
                    }
                    r => {
                        let (b, c) = match r {
                            "going" => ("Tham gia", "green"),
                            "maybe" => ("Có thể", "orange"),
                            _ => ("Không tham gia", "gray"),
                        };
                        o["badge"] = json!(b);
                        o["badgeColor"] = json!(c);
                    }
                }
                o
            })
            .collect();
        lists.push(json!({ "title": "Sự kiện sắp diễn ra", "link": "/news?tab=events", "icon": "calendar", "emptyText": "Không có sự kiện sắp diễn ra", "items": items }));
    }
    Ok(Some(json!({
        "cards": [{ "label": "Thông báo quan trọng chưa đọc", "value": unconfirmed, "link": "/news?tab=feed&unconfirmed=1", "tone": if unconfirmed != 0 { "red" } else { "green" }, "icon": "bell" }],
        "lists": lists,
    })))
}
