//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/requests/index.js.

use super::{flow, util};
use crate::admin::overview::{all, i, js, num, s};
use crate::docs::db::P;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let w = flow::visible_where(db, u).await;
    let like = P::S(format!("%{q}%"));
    let rows = all(
        db,
        &format!("SELECT r.id, r.code, r.counter_label, r.title, r.status, r.type_name, r.requester_id FROM req_requests r WHERE r.deleted_at IS NULL AND {w} AND (r.title LIKE ? OR r.code LIKE ? OR r.counter_label LIKE ? OR r.data LIKE ?) ORDER BY r.id DESC LIMIT 10"),
        &[like.clone(), like.clone(), like.clone(), like],
    )
    .await?;
    let mut out = vec![];
    for x in rows {
        let code = s(&x, "code");
        let counter = s(&x, "counter_label");
        let counter = if counter.is_empty() { String::new() } else { format!(" (số {counter})") };
        out.push(json!({ "type": "Đề xuất",
            "title": format!("{}{counter}, {}", if code.is_empty() { "Nháp" } else { code }, js(&x, "title")),
            "subtitle": format!("{}, {}, {}", flow::status_label(s(&x, "status")), s(&x, "type_name"), util::name_of(db, i(&x, "requester_id")).await),
            "link": format!("/requests/{}", i(&x, "id")) }));
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let t = crate::meetings::now_str();
    // Lượt duyệt của tôi + của người đang ủy quyền cho tôi (không tính đề xuất do tôi lập).
    let principals: Vec<i64> = util::principals_of(db, u.id).await.into_iter().filter(|x| *x != u.id).collect();
    let (who, who_ps): (String, Vec<P>) = if principals.is_empty() {
        ("a.user_id = ?".into(), vec![P::I(u.id)])
    } else {
        (
            format!("(a.user_id = ? OR (r.requester_id <> ? AND a.user_id IN ({})))", crate::docs::marks(principals.len())),
            [u.id, u.id].into_iter().chain(principals.iter().copied()).map(P::I).collect(),
        )
    };
    let mut ps = vec![P::I(u.id)];
    ps.extend(who_ps.iter().cloned());
    ps.push(P::S(t.clone()));
    let todo = all(
        db,
        &format!("SELECT r.id, r.code, r.counter_label, r.title, r.type_name, r.requester_id, r.urgent, s.name AS step_name, s.activated_at, s.due_at, MIN(CASE WHEN a.user_id = ? THEN 0 ELSE a.user_id END) AS for_user FROM req_requests r JOIN req_steps s ON s.id = r.current_step_id JOIN req_approvers a ON a.step_id = s.id AND a.status = 'pending' AND {who} WHERE r.deleted_at IS NULL AND r.status = 'pending' AND s.status = 'pending' GROUP BY r.id ORDER BY r.urgent DESC, CASE WHEN s.due_at IS NOT NULL AND s.due_at < ? THEN 0 ELSE 1 END, s.activated_at LIMIT 8"),
        &ps,
    )
    .await?;
    let count = format!("SELECT COUNT(DISTINCT r.id) FROM req_requests r JOIN req_approvers a ON a.step_id = r.current_step_id AND a.status = 'pending' AND {who} JOIN req_steps s ON s.id = r.current_step_id AND s.status = 'pending'");
    let tail = "WHERE r.deleted_at IS NULL AND r.status = 'pending'";
    let todo_count = num(db, &format!("{count} {tail}"), &who_ps).await?;
    let mut ps = who_ps.clone();
    ps.push(P::S(t.clone()));
    let todo_overdue = num(db, &format!("{count} AND s.due_at IS NOT NULL AND s.due_at < ? {tail}"), &ps).await?;
    let mine = num(db, "SELECT COUNT(*) FROM req_requests WHERE deleted_at IS NULL AND requester_id = ? AND status IN ('pending','returned')", &[P::I(u.id)]).await?;
    let mut cards = vec![
        json!({ "label": "Đề xuất chờ tôi duyệt", "value": todo_count, "link": "/requests?scope=todo", "tone": "violet", "icon": "send" }),
        json!({ "label": "Đề xuất của tôi đang chờ", "value": mine, "link": "/requests?scope=mine&status=open", "tone": "cyan", "icon": "clock" }),
    ];
    if todo_overdue != 0 {
        cards.push(json!({ "label": "Đề xuất quá hạn chờ tôi duyệt", "value": todo_overdue, "link": "/requests?scope=overdue", "tone": "red", "icon": "alert" }));
    }
    let mut items = vec![];
    for x in &todo {
        let due = s(x, "due_at");
        let late = !due.is_empty() && due < t.as_str();
        let urgent = i(x, "urgent") != 0;
        let counter = s(x, "counter_label");
        let counter = if counter.is_empty() { String::new() } else { format!(" (số {counter})") };
        let behalf = match i(x, "for_user") {
            0 => String::new(),
            p => format!(", duyệt thay {}", util::name_of(db, p).await),
        };
        items.push(json!({
            "title": format!("{}{counter}, {}", js(x, "code"), js(x, "title")), "link": format!("/requests/{}", i(x, "id")),
            "subtitle": format!("{}, {}, bước: {}{behalf}", util::name_of(db, i(x, "requester_id")).await, s(x, "type_name"), js(x, "step_name")),
            "badge": if late { "Quá hạn" } else if urgent { "Khẩn" } else { "Chờ duyệt" },
            "badgeColor": if late || urgent { "red" } else { "violet" },
        }));
    }
    Ok(Some(json!({
        "cards": cards,
        "lists": [{ "title": "Đề xuất chờ tôi duyệt", "link": "/requests?scope=todo", "icon": "send", "emptyText": "Không có đề xuất nào chờ duyệt", "items": items }],
    })))
}
