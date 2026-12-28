//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/citizen/index.js.

use super::{all, can_receive, cfg, current_due, fmt_vn, num, safe_title, Cal, P};
use crate::meetings::today_str;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let d = today_str();
    let (c, cal) = (cfg(db).await, Cal::load(db).await);
    let soon = cal.add_working(&d, num(&c, "remind_days"));
    const DUE: &str = "(CASE status WHEN 'new' THEN initial_due WHEN 'processing' THEN resolve_due END)";
    let mine = all(db, &format!("SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND handler_id = ? AND status IN ('new','processing') AND {DUE} <= ? ORDER BY {DUE} LIMIT 8"), &[P::I(u.id), P::S(soon)]).await;
    let due_of = |p: &Value| current_due(p).unwrap_or_default();
    let overdue = mine.iter().filter(|p| due_of(p) < d).count();
    let due_soon = mine.len() - overdue;
    let mut cards = vec![];
    if overdue > 0 {
        cards.push(json!({ "label": "Đơn thư quá hạn của tôi", "value": overdue, "link": "/citizen/petitions?scope=mine&due=overdue", "tone": "red", "icon": "users" }));
    }
    if due_soon > 0 {
        cards.push(json!({ "label": "Đơn thư sắp đến hạn của tôi", "value": due_soon, "link": "/citizen/petitions?scope=mine&due=soon", "tone": "orange", "icon": "users" }));
    }
    if can_receive(u) {
        let pending = all(db, "SELECT COUNT(*) AS n FROM ct_petitions WHERE deleted_at IS NULL AND status = 'new' AND handler_id IS NULL", &[]).await.first().and_then(|r| r["n"].as_i64()).unwrap_or(0);
        if pending > 0 {
            cards.push(json!({ "label": "Đơn mới chờ phân loại, giao xử lý", "value": pending, "link": "/citizen/petitions?status=new", "tone": "blue", "icon": "inbox" }));
        }
    }
    let mut lists = vec![];
    if !mine.is_empty() {
        let items: Vec<Value> = mine
            .iter()
            .map(|p| {
                let due = due_of(p);
                let late = due < d;
                let kind = if p["status"] == "new" { "Hạn xử lý ban đầu" } else { "Hạn giải quyết" };
                json!({ "title": safe_title(p), "subtitle": format!("{kind} {}", fmt_vn(&due)), "link": format!("/citizen/petitions/{}", p["id"]), "badge": if late { "Quá hạn" } else { "Sắp đến hạn" }, "badgeColor": if late { "red" } else { "orange" } })
            })
            .collect();
        lists.push(json!({ "title": "Đơn thư sắp đến hạn, quá hạn của tôi", "link": "/citizen/petitions?scope=mine&sort=due", "icon": "users", "emptyText": "Không có đơn sắp đến hạn", "items": items }));
    }
    if cards.is_empty() && lists.is_empty() {
        return Ok(None);
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
