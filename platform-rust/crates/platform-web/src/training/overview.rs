//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/training/index.js.

use super::{fmt_d, TrainingService, COURSE_STATUS};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};

/// `user.roles.includes('director') || user.id === directorId()` — Node tính cả vai trò thừa hưởng qua nhóm.
async fn is_leader(db: &SqlitePool, u: &User, direct: bool) -> anyhow::Result<bool> {
    if direct {
        return Ok(true);
    }
    let n: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
         JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id WHERE m.user_id = ? AND r.code = 'director'",
    )
    .bind(u.id)
    .fetch_one(db)
    .await?;
    Ok(n > 0)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = TrainingService::new(db.clone());
    let td: String = sqlx::query_scalar("SELECT date('now','localtime')").fetch_one(db).await?;
    let todo: Vec<(i64, Option<String>, Option<i64>, String, String)> = sqlx::query_as(
        "SELECT e.course_id, e.due_date, CAST(e.progress_pct AS INTEGER), c.title, c.kind FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id AND c.deleted_at IS NULL AND c.status = 'published' \
         WHERE e.user_id = ? AND e.status = 'active' ORDER BY COALESCE(e.due_date, '9999'), e.id LIMIT 20",
    )
    .bind(u.id)
    .fetch_all(db)
    .await?;
    let mut cards: Vec<Value> = vec![];
    let mut lists: Vec<Value> = vec![];
    if !todo.is_empty() {
        let late = |d: &Option<String>| d.as_deref().is_some_and(|d| !d.is_empty() && d < td.as_str());
        let overdue = todo.iter().any(|e| late(&e.1));
        cards.push(json!({ "label": "Khóa học tôi cần hoàn thành", "value": todo.len(), "link": "/training", "tone": if overdue { "red" } else { "orange" }, "icon": "book" }));
        let items: Vec<Value> = todo
            .iter()
            .take(8)
            .map(|(course, due, pct, title, kind)| {
                let has_due = due.as_deref().filter(|d| !d.is_empty());
                let sub = format!("{}, tiến độ {}%{}", if kind == "policy" { "Đọc và xác nhận" } else { "Khóa học" }, pct.map_or("null".into(), |p| p.to_string()), has_due.map_or(String::new(), |d| format!(", hạn {}", fmt_d(d))));
                let badge = if late(due) { "Quá hạn".to_string() } else { has_due.map_or("Đang học".to_string(), |d| format!("Hạn {}", fmt_d(d))) };
                json!({ "title": title, "subtitle": sub, "link": format!("/training/learn/{course}"), "badge": badge, "badgeColor": if late(due) { "red" } else { "blue" } })
            })
            .collect();
        lists.push(json!({ "title": "Khóa học, tài liệu cần hoàn thành", "link": "/training", "icon": "book", "emptyText": "Không có khóa học cần hoàn thành", "items": items }));
    }
    let gids = if svc.can_manage(u) { None } else { Some(svc.grader_course_ids(u.id).await) };
    if gids.as_ref().is_none_or(|g| !g.is_empty()) {
        let mut qb = QueryBuilder::<Sqlite>::new("SELECT COUNT(*) FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE a.status = 'pending_grading'");
        if let Some(ids) = &gids {
            qb.push(" AND q.course_id IN (");
            let mut sep = qb.separated(",");
            for id in ids {
                sep.push_bind(*id);
            }
            qb.push(")");
        }
        let n: i64 = qb.build_query_scalar().fetch_one(db).await?;
        if n > 0 {
            cards.push(json!({ "label": "Bài kiểm tra tự luận chờ chấm", "value": n, "link": "/training/grading", "tone": "orange", "icon": "book" }));
        }
    }
    if is_leader(db, u, svc.is_leader(u).await).await? {
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM tr_plans WHERE deleted_at IS NULL AND status = 'submitted'").fetch_one(db).await?;
        if n > 0 {
            cards.push(json!({ "label": "Kế hoạch đào tạo chờ duyệt", "value": n, "link": "/training/plans", "tone": "red", "icon": "book" }));
        }
    }
    Ok((!cards.is_empty()).then(|| json!({ "cards": cards, "lists": lists })))
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let manage = TrainingService::new(db.clone()).can_manage(u);
    let like = format!("%{q}%");
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT c.id, c.title, c.code, c.status FROM tr_courses c WHERE c.deleted_at IS NULL AND (c.title LIKE ");
    qb.push_bind(like.clone()).push(" OR c.code LIKE ").push_bind(like).push(")");
    if !manage {
        qb.push(" AND c.status = 'published' AND (c.self_enroll = 1 OR EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = c.id AND e.user_id = ").push_bind(u.id).push(" AND e.status <> 'cancelled'))");
    }
    qb.push(" ORDER BY c.id DESC LIMIT 8");
    let rows: Vec<(i64, Option<String>, Option<String>, Option<String>)> = qb.build_query_as().fetch_all(db).await?;
    Ok(rows
        .into_iter()
        .map(|(id, title, code, st)| {
            let label = COURSE_STATUS.iter().find(|(k, _)| Some(*k) == st.as_deref()).map_or("", |(_, v)| *v);
            let link = if manage { format!("/training/courses/{id}") } else { format!("/training/learn/{id}") };
            json!({ "type": "Đào tạo – Bồi dưỡng", "title": title, "subtitle": format!("{}, {label}", code.unwrap_or_default()), "link": link })
        })
        .collect())
}
