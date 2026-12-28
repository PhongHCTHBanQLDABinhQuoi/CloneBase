//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/recruit/index.js.

use super::{fmt_dtv, lookup, RecruitService, CAMPAIGN_STATUS, PERM_VIEW};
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

async fn can_view(svc: &RecruitService, u: &User, leader: bool) -> bool {
    u.can(PERM_VIEW) || svc.can_admin(u) || leader
}

async fn count(db: &SqlitePool, sql: &'static str) -> anyhow::Result<i64> {
    Ok(sqlx::query_scalar(sql).fetch_one(db).await?)
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = RecruitService::new(db.clone());
    let mut cards: Vec<Value> = vec![];
    let mut lists: Vec<Value> = vec![];
    let pending = svc.pending_sheets(u.id, 50).await;
    if !pending.is_empty() || !svc.council_campaign_ids(u.id).await.is_empty() {
        cards.push(json!({ "label": "Phiếu chấm tuyển dụng tôi cần chấm", "value": pending.len(), "link": "/recruit/scoring", "tone": if pending.is_empty() { "green" } else { "orange" }, "icon": "user-check" }));
    }
    if !pending.is_empty() {
        let items: Vec<Value> = pending
            .iter()
            .take(8)
            .map(|x| json!({ "title": format!("{}, {}", s(x, "full_name"), s(x, "round_name")), "subtitle": format!("{}, {}", s(x, "campaign_title"), fmt_dtv(s(x, "start_at"))),
                "link": format!("/recruit/candidates/{}?round={}", x["candidate_id"], x["round_id"]), "badge": "Chưa chấm", "badgeColor": "orange" }))
            .collect();
        lists.push(json!({ "title": "Phiếu chấm tuyển dụng cần chấm", "link": "/recruit/scoring", "icon": "user-check", "emptyText": "Không có phiếu cần chấm", "items": items }));
    }
    let leader = is_leader(db, u, svc.is_leader(u).await).await?;
    if leader || svc.can_admin(u) {
        let n = count(db, "SELECT COUNT(*) FROM rc_requests WHERE deleted_at IS NULL AND status = 'pending'").await?;
        if n > 0 {
            cards.push(json!({ "label": "Đề nghị tuyển dụng của phòng chờ duyệt", "value": n, "link": "/recruit/requests?scope=pending", "tone": "orange", "icon": "user-check" }));
        }
    }
    if leader {
        let n = count(db, "SELECT COUNT(*) FROM rc_plans WHERE deleted_at IS NULL AND status = 'submitted'").await?;
        if n > 0 {
            cards.push(json!({ "label": "Kế hoạch tuyển dụng chờ duyệt", "value": n, "link": "/recruit/plans", "tone": "red", "icon": "user-check" }));
        }
    }
    if can_view(&svc, u, leader).await {
        let n = count(db, "SELECT COUNT(*) FROM rc_campaigns WHERE deleted_at IS NULL AND status IN ('open','in_progress','finalized')").await?;
        if n > 0 {
            cards.push(json!({ "label": "Đợt tuyển dụng đang triển khai", "value": n, "link": "/recruit/campaigns", "tone": "blue", "icon": "user-check", "kind": "info" }));
        }
    }
    Ok((!cards.is_empty() || !lists.is_empty()).then(|| json!({ "cards": cards, "lists": lists })))
}

/// Chỉ tìm đợt tuyển dụng — không đưa hồ sơ ứng viên (dữ liệu cá nhân) vào tìm kiếm toàn cục.
pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let svc = RecruitService::new(db.clone());
    let leader = is_leader(db, u, svc.is_leader(u).await).await?;
    let ids = if can_view(&svc, u, leader).await { None } else { Some(svc.council_campaign_ids(u.id).await) };
    if ids.as_ref().is_some_and(Vec::is_empty) {
        return Ok(vec![]);
    }
    let like = format!("%{q}%");
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT id, code, title, year, status FROM rc_campaigns WHERE deleted_at IS NULL AND (title LIKE ");
    qb.push_bind(like.clone()).push(" OR code LIKE ").push_bind(like).push(")");
    if let Some(ids) = &ids {
        qb.push(" AND id IN (");
        let mut sep = qb.separated(",");
        for id in ids {
            sep.push_bind(*id);
        }
        qb.push(")");
    }
    qb.push(" ORDER BY id DESC LIMIT 8");
    let rows: Vec<(i64, Option<String>, Option<String>, Option<i64>, Option<String>)> = qb.build_query_as().fetch_all(db).await?;
    Ok(rows
        .into_iter()
        .map(|(id, code, title, year, st)| {
            json!({ "type": "Tuyển dụng", "title": title, "subtitle": format!("{}, năm {}, {}", code.unwrap_or_default(), year.map_or("null".into(), |y| y.to_string()), lookup(CAMPAIGN_STATUS, st.as_deref().unwrap_or(""))),
                "link": format!("/recruit/campaigns/{id}") })
        })
        .collect())
}
