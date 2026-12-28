//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/chat/index.js.

use crate::admin::overview::{cut, i, js, part, s};
use crate::tables_svc::unaccent;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let svc = super::ChatService::new(db.clone());
    let mut out = vec![];
    let nq = unaccent(q);
    let convs = svc.list_conversations(u).await.map_err(|_| anyhow::anyhow!("không đọc được hội thoại"))?;
    for c in convs.as_array().into_iter().flatten() {
        if s(c, "kind") == "group" && unaccent(s(c, "name")).contains(&nq) {
            let desc = s(c, "description");
            let extra = if desc.is_empty() { String::new() } else { format!(", {desc}") };
            out.push(json!({ "type": "Kênh tin nhắn", "title": c["name"], "subtitle": format!("{} thành viên{extra}", i(c, "member_count")), "link": format!("/chat/{}", i(c, "id")) }));
        }
        if out.len() >= 5 {
            break;
        }
    }
    let msgs = svc.search_messages(u, q, None, 8).await.map_err(|_| anyhow::anyhow!("không tìm được tin nhắn"))?;
    for m in msgs.as_array().into_iter().flatten() {
        let body = s(m, "body");
        let title = if body.encode_utf16().count() > 120 { format!("{}…", cut(body, 119)) } else { body.to_string() };
        let at = s(m, "created_at");
        out.push(json!({
            "type": "Tin nhắn", "title": title,
            "subtitle": format!("{}, {}, {} {}/{}/{}", s(m, "user_name"), js(m, "conversation_name"), part(at, 11, 16), part(at, 8, 10), part(at, 5, 7), part(at, 0, 4)),
            "link": format!("/chat/{}?msg={}", i(m, "conversation_id"), i(m, "id")),
        }));
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let r = super::ChatService::new(db.clone()).unread_summary(u.id).await.map_err(|_| anyhow::anyhow!("không đếm được tin chưa đọc"))?;
    let (unread, convs) = (i(&r, "unread"), i(&r, "conversations"));
    let label = if convs != 0 { format!("Tin nhắn chưa đọc ({convs} hội thoại)") } else { "Tin nhắn chưa đọc".to_string() };
    Ok(Some(json!({ "cards": [{ "label": label, "value": unread, "link": "/chat", "tone": if unread != 0 { "orange" } else { "cyan" }, "icon": "message" }] })))
}
