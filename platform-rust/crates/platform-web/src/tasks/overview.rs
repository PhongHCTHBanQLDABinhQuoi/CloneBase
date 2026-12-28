//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/tasks/index.js.

use super::cx::Cx;
use super::service::status_text;
use crate::admin::overview::{all, i, num, part, s};
use crate::docs::db::P;
use crate::docs::now_str;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let cx = Cx::detached(db, u.clone(), false).await.map_err(|_| anyhow::anyhow!("không mở được phân hệ Công việc"))?;
    let w = cx.visible_where();
    let code_id = cx.parse_code(q).filter(|x| *x != 0).unwrap_or(-1);
    let like = format!("%{q}%");
    let rows = all(
        db,
        &format!("SELECT t.id, t.title, t.status, u.full_name AS assignee FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id WHERE t.deleted_at IS NULL AND {w} AND (t.id = ? OR t.title LIKE ? OR t.description LIKE ?) ORDER BY t.id = ? DESC, t.id DESC LIMIT 10"),
        &[P::I(code_id), P::S(like.clone()), P::S(like), P::I(code_id)],
    )
    .await?;
    Ok(rows
        .iter()
        .map(|t| {
            json!({ "type": "Công việc", "title": format!("{} {}", cx.code_of(i(t, "id")), s(t, "title")),
                    "subtitle": format!("{}, {}", status_text(s(t, "status")), s(t, "assignee")), "link": format!("/tasks/{}", i(t, "id")) })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let n = now_str();
    let me = || P::I(u.id);
    let mine_open = num(db, "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing')", &[me()]).await?;
    let overdue = num(db, "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing') AND due_date < ?", &[me(), P::S(n.clone())]).await?;
    let to_approve = num(db, "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND status = 'review'", &[me()]).await?
        + num(db, "SELECT COUNT(*) FROM task_extensions e JOIN tasks t ON t.id = e.task_id WHERE e.status = 'pending' AND t.assigner_id = ? AND t.deleted_at IS NULL", &[me()]).await?;
    let assigned_open = num(db, "SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL AND assigner_id = ? AND assignee_id <> ? AND status IN ('todo','doing','review')", &[me(), me()]).await?;
    let soon = all(db, "SELECT id, title, due_date, status FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status IN ('todo','doing') AND due_date IS NOT NULL ORDER BY due_date LIMIT 8", &[me()]).await?;
    let items: Vec<Value> = soon
        .iter()
        .map(|t| {
            let due = s(t, "due_date");
            let late = due < n.as_str();
            let st = s(t, "status");
            json!({ "title": t["title"], "link": format!("/tasks/{}", i(t, "id")),
                    "subtitle": format!("Hạn: {} {}/{}/{}", part(due, 11, 16), part(due, 8, 10), part(due, 5, 7), part(due, 0, 4)),
                    "badge": if late { "Quá hạn" } else { status_text(st) },
                    "badgeColor": if late { "red" } else if st == "doing" { "blue" } else { "gray" } })
        })
        .collect();
    Ok(Some(json!({
        "cards": [
            { "label": "Việc tôi chủ trì đang thực hiện", "value": mine_open, "link": "/tasks?scope=mine", "tone": "blue", "icon": "check-square" },
            { "label": "Việc quá hạn của tôi", "value": overdue, "link": "/tasks?scope=mine&overdue=1", "tone": if overdue != 0 { "red" } else { "green" }, "icon": "alert" },
            { "label": "Chờ tôi duyệt (kết quả, gia hạn)", "value": to_approve, "link": "/tasks?scope=assigned&status=review", "tone": "violet", "icon": "user-check" },
            { "label": "Việc tôi đã giao đang chạy", "value": assigned_open, "link": "/tasks?scope=assigned", "tone": "cyan", "icon": "send" },
        ],
        "lists": [{ "title": "Công việc của tôi theo hạn", "link": "/tasks?scope=mine", "icon": "clock", "emptyText": "Không có việc đang mở", "items": items }],
    })))
}
