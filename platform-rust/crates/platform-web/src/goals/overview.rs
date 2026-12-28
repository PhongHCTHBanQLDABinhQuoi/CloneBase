//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/goals/index.js.

use super::{next_checkin_due, Goal, GoalService, GOAL_SELECT};
use crate::admin::overview::{all, i, s};
use crate::docs::db::P;
use crate::meetings::today_str;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn level_label(l: &str) -> &'static str {
    match l {
        "org" => "Cấp Ban",
        "dept" => "Cấp phòng",
        "personal" => "Cá nhân",
        _ => "undefined",
    }
}
fn progress(g: &Value) -> f64 {
    g["progress"].as_f64().unwrap_or(0.0)
}
/// `Math.round` của JS.
fn round(x: f64) -> i64 {
    (x + 0.5).floor() as i64
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let svc = GoalService::new(db.clone());
    let like = format!("%{q}%");
    let rows = all(
        db,
        "SELECT g.id, g.title, g.level, g.progress, p.name AS period_name FROM gl_goals g JOIN gl_periods p ON p.id = g.period_id AND p.deleted_at IS NULL WHERE g.deleted_at IS NULL AND (g.title LIKE ? OR g.description LIKE ?) ORDER BY g.id DESC LIMIT 40",
        &[P::S(like.clone()), P::S(like)],
    )
    .await?;
    let mut out = vec![];
    for g in rows {
        let goal: Goal = sqlx::query_as(sqlx::AssertSqlSafe(format!("{GOAL_SELECT} WHERE id = ?"))).bind(i(&g, "id")).fetch_one(db).await?;
        if !svc.can_view(u, &goal).await {
            continue;
        }
        out.push(json!({ "type": "Mục tiêu", "title": g["title"],
            "subtitle": format!("{}, {}, tiến độ {}%", level_label(s(&g, "level")), s(&g, "period_name"), round(progress(&g))),
            "link": format!("/goals/{}", i(&g, "id")) }));
        if out.len() >= 10 {
            break;
        }
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let td = today_str();
    let rows = all(
        db,
        "SELECT g.*, p.name AS period_name, p.status AS period_status, p.start_date AS p_start FROM gl_goals g JOIN gl_periods p ON p.id = g.period_id AND p.deleted_at IS NULL AND p.status = 'open' AND p.end_date >= ? AND p.start_date <= ? WHERE g.deleted_at IS NULL AND g.status = 'active' AND (g.owner_id = ? OR EXISTS (SELECT 1 FROM gl_key_results k WHERE k.goal_id = g.id AND k.owner_id = ? AND k.deleted_at IS NULL)) ORDER BY g.progress, g.id",
        &[P::S(td.clone()), P::S(td.clone()), P::I(u.id), P::I(u.id)],
    )
    .await?;
    if rows.is_empty() {
        return Ok(None);
    }
    // Kỳ đã được lọc ở trên (đang mở, đã bắt đầu) nên chỉ còn xét hạn check-in.
    let need: Vec<bool> = rows
        .iter()
        .map(|g| {
            let freq = g["checkin_freq"].as_str().unwrap_or("");
            next_checkin_due(freq, s(g, "status"), g["last_checkin_at"].as_str(), g["created_at"].as_str()).is_some_and(|d| d.as_str() <= td.as_str())
        })
        .collect();
    let due = need.iter().filter(|x| **x).count();
    let avg = round(rows.iter().map(progress).sum::<f64>() / rows.len() as f64);
    let items: Vec<Value> = rows
        .iter()
        .zip(&need)
        .take(8)
        .map(|(g, need)| {
            let conf = match s(g, "confidence") {
                "on_track" => Some(("Đúng hướng", "green")),
                "at_risk" => Some(("Có rủi ro", "orange")),
                "off_track" => Some(("Chệch hướng", "red")),
                _ => None,
            };
            json!({ "title": g["title"], "link": format!("/goals/{}", i(g, "id")),
                    "subtitle": format!("{}, {}, tiến độ {}%", level_label(s(g, "level")), s(g, "period_name"), round(progress(g))),
                    "badge": if *need { "Đến hạn check-in" } else { conf.map_or("Chưa check-in", |c| c.0) },
                    "badgeColor": if *need { "orange" } else { conf.map_or("gray", |c| c.1) } })
        })
        .collect();
    Ok(Some(json!({
        "cards": [
            { "label": "Mục tiêu đến hạn check-in", "value": due, "link": "/goals?tab=mine", "tone": if due != 0 { "orange" } else { "green" }, "icon": "target" },
            { "label": "Tiến độ bình quân mục tiêu của tôi", "value": format!("{avg}%"), "link": "/goals?tab=mine", "tone": "blue", "icon": "target", "kind": "info" },
        ],
        "lists": [{ "title": "Mục tiêu của tôi", "link": "/goals?tab=mine", "icon": "target", "emptyText": "Chưa có mục tiêu", "items": items }],
    })))
}
