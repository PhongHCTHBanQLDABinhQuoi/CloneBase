//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/onboarding/index.js.

use super::{all, fmt_d, progress, visible_where, P, KINDS, MANAGE, PROC_STATUS};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn label(t: &[(&str, &'static str)], k: &str) -> &'static str {
    t.iter().find(|(c, _)| *c == k).map_or("", |(_, v)| *v)
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let (wh, mut ps) = visible_where(u, "p");
    let like = format!("%{q}%");
    ps.push(P::S(like.clone()));
    ps.push(P::S(like));
    let rows = all(
        db,
        &format!("SELECT p.id, p.kind, p.status, p.start_date, e.full_name AS employee_name FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id WHERE p.deleted_at IS NULL AND {wh} AND (e.full_name LIKE ? OR p.template_name LIKE ?) ORDER BY p.id DESC LIMIT 10"),
        &ps,
    )
    .await;
    Ok(rows
        .iter()
        .map(|p| json!({ "type": "Hội nhập – nghỉ việc", "title": format!("{}: {}", label(KINDS, s(p, "kind")), s(p, "employee_name")),
            "subtitle": format!("Bắt đầu {}, {}", fmt_d(s(p, "start_date")), label(PROC_STATUS, s(p, "status"))), "link": format!("/onboarding/{}", p["id"]) }))
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let manage = u.can(MANAGE);
    let mut cards: Vec<Value> = vec![];
    let mut lists: Vec<Value> = vec![];
    if manage {
        let active = all(db, "SELECT p.*, e.full_name AS employee_name FROM ob_processes p LEFT JOIN users e ON e.id = p.employee_id WHERE p.deleted_at IS NULL AND p.status = 'active' ORDER BY p.start_date LIMIT 50", &[]).await;
        let overdue: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.due_date < date('now','localtime')").fetch_one(db).await?;
        let unassigned: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id WHERE p.deleted_at IS NULL AND p.status = 'active' AND i.status IN ('open','pending') AND i.owner_id IS NULL").fetch_one(db).await?;
        cards.push(json!({ "label": "Quy trình hội nhập, nghỉ việc đang thực hiện", "value": active.len(), "link": "/onboarding?status=active", "tone": "cyan", "icon": "clipboard", "kind": "info" }));
        if overdue > 0 {
            cards.push(json!({ "label": "Đầu mục hội nhập, nghỉ việc quá hạn", "value": overdue, "link": "/onboarding?status=active", "tone": "red", "icon": "clipboard" }));
        }
        if unassigned > 0 {
            cards.push(json!({ "label": "Đầu mục hội nhập, nghỉ việc chưa có người phụ trách", "value": unassigned, "link": "/onboarding?status=active", "tone": "orange", "icon": "clipboard" }));
        }
        if !active.is_empty() {
            let mut items = vec![];
            for p in active.iter().take(6) {
                let pr = progress(db, p["id"].as_i64().unwrap_or(0)).await;
                items.push(json!({ "title": p["employee_name"], "subtitle": format!("{}, bắt đầu {}", label(KINDS, s(p, "kind")), fmt_d(s(p, "start_date"))),
                    "link": format!("/onboarding/{}", p["id"]), "badge": format!("{}%", pr["pct"]), "badgeColor": if pr["overdue"].as_i64().unwrap_or(0) > 0 { "red" } else { "blue" } }));
            }
            lists.push(json!({ "title": "Hội nhập, nghỉ việc đang thực hiện", "link": "/onboarding", "icon": "clipboard", "emptyText": "Không có quy trình đang thực hiện", "items": items }));
        }
    } else {
        let mine: Option<(i64, String)> = sqlx::query_as("SELECT id, kind FROM ob_processes WHERE deleted_at IS NULL AND status = 'active' AND employee_id = ? ORDER BY id DESC LIMIT 1")
            .bind(u.id)
            .fetch_optional(db)
            .await?;
        if let Some((id, kind)) = mine {
            let pr = progress(db, id).await;
            cards.push(json!({ "label": if kind == "onboard" { "Tiến độ hội nhập của tôi" } else { "Tiến độ thủ tục nghỉ việc của tôi" }, "value": format!("{}%", pr["pct"]),
                "link": format!("/onboarding/{id}"), "tone": "cyan", "icon": "clipboard", "kind": "info" }));
        }
    }
    Ok((!cards.is_empty() || !lists.is_empty()).then(|| json!({ "cards": cards, "lists": lists })))
}
