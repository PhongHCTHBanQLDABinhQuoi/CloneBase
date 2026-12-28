//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/workflow/index.js.

use super::{engine, open};
use crate::admin::overview::{all, i, js, part, s};
use crate::docs::db::P;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn status_label(x: &str) -> &'static str {
    match x {
        "active" => "Đang xử lý",
        "done" => "Hoàn thành",
        "failed" => "Thất bại",
        "cancelled" => "Đã hủy",
        _ => "undefined",
    }
}
fn counter(j: &Value) -> String {
    match s(j, "counter_no") {
        "" => match i(j, "counter_no") {
            0 => String::new(),
            n => format!("[{n}] "),
        },
        c => format!("[{c}] "),
    }
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let (w, binds) = {
        let mut wf = open(db, u.id, false).await.map_err(|_| anyhow::anyhow!("không mở được phân hệ Quy trình"))?;
        engine::visible_where(&mut wf, u).await.map_err(|_| anyhow::anyhow!("không dựng được phạm vi phiếu"))?
    };
    let mut ps: Vec<P> = binds.iter().map(P::from).collect();
    ps.extend(std::iter::repeat_n(P::S(format!("%{q}%")), 5));
    let rows = all(
        db,
        &format!("SELECT j.id, j.code, j.counter_no, j.title, j.status, t.name AS template_name, s.name AS step_name FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id WHERE j.deleted_at IS NULL AND {w} AND (j.title LIKE ? OR j.code LIKE ? OR j.counter_no LIKE ? OR j.data LIKE ? OR j.description LIKE ?) ORDER BY j.id DESC LIMIT 10"),
        &ps,
    )
    .await?;
    Ok(rows
        .iter()
        .map(|j| {
            let status = s(j, "status");
            let tail = if status == "active" { format!("bước: {}", s(j, "step_name")) } else { status_label(status).to_string() };
            json!({ "type": "Quy trình", "title": format!("{}{}, {}", counter(j), js(j, "code"), js(j, "title")),
                    "subtitle": format!("{}, {tail}", js(j, "template_name")), "link": format!("/workflow/jobs/{}", i(j, "id")) })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let n = crate::meetings::now_str();
    let mut wf = open(db, u.id, false).await.map_err(|_| anyhow::anyhow!("không mở được phân hệ Quy trình"))?;
    // Phiếu tôi xử lý + phiếu của người đang ủy quyền cho tôi.
    let ids: Vec<i64> = std::iter::once(u.id).chain(wf.principals.iter().copied()).collect();
    let ps: Vec<P> = ids.iter().map(|x| P::I(*x)).collect();
    let mine = all(
        db,
        &format!("SELECT j.id, j.code, j.counter_no, j.title, j.step_due_at, j.urgent, j.assignee_id, t.name AS template_name, s.name AS step_name FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id LEFT JOIN wf_steps s ON s.id = j.current_step_id WHERE j.deleted_at IS NULL AND j.status = 'active' AND j.assignee_id IN ({}) ORDER BY CASE WHEN j.step_due_at IS NULL THEN 1 ELSE 0 END, j.step_due_at, j.id", crate::docs::marks(ids.len())),
        &ps,
    )
    .await?;
    let is_late = |j: &Value| {
        let d = s(j, "step_due_at");
        !d.is_empty() && d < n.as_str()
    };
    let overdue = mine.iter().filter(|j| is_late(j)).count();
    let mut items = vec![];
    for j in mine.iter().take(8) {
        let od = is_late(j);
        let urgent = i(j, "urgent") != 0;
        let due = s(j, "step_due_at");
        let due = if due.is_empty() { String::new() } else { format!(", hạn {}/{}", part(due, 8, 10), part(due, 5, 7)) };
        let behalf = if i(j, "assignee_id") != u.id {
            let name = wf.name_of(Some(i(j, "assignee_id"))).await.map_err(|_| anyhow::anyhow!("không đọc được tên người xử lý"))?;
            format!(", xử lý thay {name}")
        } else {
            String::new()
        };
        items.push(json!({
            "title": format!("{}{}, {}", counter(j), js(j, "code"), js(j, "title")), "link": format!("/workflow/jobs/{}", i(j, "id")),
            "subtitle": format!("{}, bước: {}{due}{behalf}", js(j, "template_name"), s(j, "step_name")),
            "badge": if od { "Quá hạn" } else if urgent { "Khẩn" } else { "Đang xử lý" },
            "badgeColor": if od || urgent { "red" } else { "blue" },
        }));
    }
    Ok(Some(json!({
        "cards": [
            { "label": "Phiếu quy trình tôi đang xử lý", "value": mine.len(), "link": "/workflow?scope=mine", "tone": "blue", "icon": "workflow" },
            { "label": "Phiếu quá hạn bước", "value": overdue, "link": "/workflow?scope=mine&tab=overdue", "tone": if overdue != 0 { "red" } else { "green" }, "icon": "alert" },
        ],
        "lists": [{ "title": "Phiếu quy trình đang chờ tôi xử lý", "link": "/workflow?scope=mine", "icon": "workflow", "emptyText": "Không có phiếu nào đang chờ", "items": items }],
    })))
}
