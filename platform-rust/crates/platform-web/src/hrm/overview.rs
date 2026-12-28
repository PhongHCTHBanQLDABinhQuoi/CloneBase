//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/hrm/index.js.

use super::HrmService;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};

fn fmt_d(s: &str) -> String {
    if s.len() >= 10 { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4]) } else { String::new() }
}
fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let dept_ids = HrmService::scope_dept_ids(u);
    if dept_ids.as_ref().is_some_and(Vec::is_empty) {
        return Ok(vec![]);
    }
    let like = format!("%{q}%");
    let mut qb = QueryBuilder::<Sqlite>::new(
        "SELECT u.id, u.full_name, d.name AS dept, p.rank_title, p.job_position FROM users u LEFT JOIN departments d ON d.id = u.department_id \
         LEFT JOIN hrm_profiles p ON p.user_id = u.id WHERE u.deleted_at IS NULL AND u.username <> 'admin' AND (u.full_name LIKE ",
    );
    qb.push_bind(like.clone()).push(" OR p.job_position LIKE ").push_bind(like).push(")");
    if let Some(ids) = &dept_ids {
        qb.push(" AND u.department_id IN (");
        let mut sep = qb.separated(",");
        for d in ids {
            sep.push_bind(*d);
        }
        qb.push(")");
    }
    qb.push(" ORDER BY u.full_name LIMIT 10");
    let rows: Vec<(i64, Option<String>, Option<String>, Option<String>, Option<String>)> = qb.build_query_as().fetch_all(db).await?;
    Ok(rows
        .into_iter()
        .map(|(id, name, dept, rank, job)| {
            let pos = job.filter(|x| !x.is_empty()).or(rank);
            let sub = [dept, pos].into_iter().flatten().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ");
            json!({ "type": "Hồ sơ nhân sự", "title": name, "subtitle": sub, "link": format!("/hrm/{id}") })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = HrmService::new(db.clone());
    let fail = |_| anyhow::anyhow!("không tính được số liệu nhân sự");
    let mut cards: Vec<Value> = vec![];
    let mut lists: Vec<Value> = vec![];
    if HrmService::has_sensitive(u) {
        let pending: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM hrm_change_requests WHERE status = 'pending' AND deleted_at IS NULL").fetch_one(db).await?;
        if pending > 0 {
            cards.push(json!({ "label": "Đề xuất cập nhật thông tin chờ duyệt", "value": pending, "link": "/hrm/changes", "tone": "red", "icon": "edit" }));
        }
        let docs: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id JOIN users u ON u.id = d.user_id \
             WHERE d.deleted_at IS NULL AND t.has_expiry = 1 AND u.status = 'active' AND u.deleted_at IS NULL AND d.expiry_date IS NOT NULL \
               AND d.expiry_date <= date(date('now','localtime'), '+' || t.remind_days || ' days')",
        )
        .fetch_one(db)
        .await?;
        if docs > 0 {
            cards.push(json!({ "label": "Giấy tờ sắp hết hạn, đã hết hạn", "value": docs, "link": "/hrm/documents?status=expiring", "tone": "orange", "icon": "file-text" }));
        }
    }
    if !HrmService::can_manage(u) {
        return Ok((!cards.is_empty()).then(|| json!({ "cards": cards, "lists": lists })));
    }
    let contract_days = svc.setting_i64("hrm.contract_remind_days", 30).await;
    let contracts = svc.expiring_contracts(contract_days, 0, &None, true).await.map_err(fail)?;
    let raise_days = svc.setting_i64("hrm.raise_remind_days", 60).await;
    let raises = svc.upcoming_raises(raise_days, &None, true).await.map_err(fail)?;
    let decisions: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM hrm_decisions WHERE status = 'pending' AND deleted_at IS NULL").fetch_one(db).await?;
    cards.push(json!({ "label": "Hợp đồng sắp hết hạn", "value": contracts.len(), "link": "/hrm/reports", "tone": if contracts.is_empty() { "green" } else { "red" }, "icon": "file-text" }));
    cards.push(json!({ "label": "Sắp đến kỳ nâng lương", "value": raises.len(), "link": "/hrm/reports", "tone": if raises.is_empty() { "green" } else { "violet" }, "icon": "award" }));
    if decisions > 0 {
        cards.push(json!({ "label": "Quyết định nhân sự chờ hiệu lực", "value": decisions, "link": "/hrm/decisions?status=pending", "tone": "blue", "icon": "clock", "kind": "info" }));
    }
    if !contracts.is_empty() || !raises.is_empty() {
        let items: Vec<Value> = contracts
            .iter()
            .take(6)
            .map(|c| json!({ "title": c["full_name"], "subtitle": format!("Hợp đồng {} hết hạn {}", s(c, "contract_no"), fmt_d(s(c, "end_date"))),
                "link": format!("/hrm/{}?tab=contracts", c["user_id"]), "badge": format!("Còn {} ngày", c["days_left"]), "badgeColor": "red" }))
            .chain(raises.iter().take(6).map(|x| {
                let badge = if x["overdue"].as_bool().unwrap_or(false) { "Đã đến hạn".to_string() } else { format!("Còn {} ngày", x["days_left"]) };
                json!({ "title": x["full_name"], "subtitle": format!("Nâng bậc dự kiến {}", fmt_d(s(x, "next_date"))), "link": format!("/hrm/{}?tab=salary", x["user_id"]), "badge": badge, "badgeColor": "violet" })
            }))
            .collect();
        lists.push(json!({ "title": "Nhân sự cần xử lý (hợp đồng, nâng lương)", "link": "/hrm/reports", "icon": "user-check", "emptyText": "Không có", "items": items }));
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
