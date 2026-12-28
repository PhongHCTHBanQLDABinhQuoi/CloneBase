//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/ipm/index.js.

use super::{add_days, lookup_name, vn_date, IpmService, PERM_MANAGE, PHASES, STATUSES};
use crate::meetings::today_str;
use crate::tables_svc::{all, count, vi, vs, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    if !IpmService::can_view(u) {
        return Ok(vec![]);
    }
    let like = format!("%{q}%");
    Ok(all(db, "SELECT id, code, name, phase, status FROM ipm_projects WHERE deleted_at IS NULL AND (code LIKE ? OR name LIKE ? OR location LIKE ?) ORDER BY code LIMIT 10", &[P::S(like.clone()), P::S(like.clone()), P::S(like)])
        .await
        .iter()
        .map(|p| {
            json!({ "type": "Dự án đầu tư", "title": format!("{}: {}", vs(p, "code"), vs(p, "name")), "subtitle": format!("{}, {}", lookup_name(PHASES, &vs(p, "phase")), lookup_name(STATUSES, &vs(p, "status"))), "link": format!("/ipm/projects/{}", vi(p, "id")) })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    if !IpmService::can_view(u) {
        return Ok(None);
    }
    let svc = IpmService::new(db.clone());
    let mut cards = vec![];
    let mut lists = vec![];
    let t = today_str();
    if IpmService::can_finance(u) {
        let opts = svc.options().await;
        let lim = add_days(&t, opts.guarantee_days.iter().copied().fold(30, i64::max));
        let g = count(db, "SELECT COUNT(*) FROM ipm_guarantees g JOIN ipm_contracts c ON c.id = g.contract_id AND c.deleted_at IS NULL WHERE g.deleted_at IS NULL AND g.status = 'active' AND g.expiry_date <= ?", &[P::S(lim)]).await;
        if g > 0 {
            cards.push(json!({ "label": "Bảo lãnh hợp đồng sắp hết hạn", "value": g, "link": "/ipm/capital?tab=guarantees", "tone": "red", "icon": "shield" }));
        }
        let year: i64 = t.get(0..4).and_then(|y| y.parse().ok()).unwrap_or(0);
        let cat = svc.cat().await;
        let mut by_project: HashMap<i64, (i64, i64)> = HashMap::new();
        for x in svc.capital_summary(&opts, &cat, year, None, None, None).await {
            let o = by_project.entry(x.project_id).or_default();
            o.0 += x.plan;
            o.1 += x.disbursed;
        }
        let late = by_project.values().filter(|o| IpmService::late_flag(&opts, year, o.0, o.1).late).count();
        if late > 0 {
            cards.push(json!({ "label": format!("Dự án chậm giải ngân năm {year}"), "value": late, "link": "/ipm/capital", "tone": "orange", "icon": "layers" }));
        }
    }
    let mine = all(db, "SELECT m.id, m.name, m.planned_date, p.id AS project_id, p.code FROM ipm_milestones m JOIN ipm_projects p ON p.id = m.project_id AND p.deleted_at IS NULL WHERE m.deleted_at IS NULL AND m.actual_date IS NULL AND m.planned_date < ? AND p.officer_id = ? AND p.status = 'active' ORDER BY m.planned_date LIMIT 20", &[P::S(t), P::I(u.id)]).await;
    if !mine.is_empty() {
        cards.push(json!({ "label": "Mốc tiến độ dự án đã quá hạn", "value": mine.len(), "link": "/ipm?mine=1", "tone": "orange", "icon": "flag" }));
        let items: Vec<Value> = mine
            .iter()
            .take(6)
            .map(|m| json!({ "title": format!("{}: {}", vs(m, "code"), vs(m, "name")), "subtitle": format!("Kế hoạch {}", vn_date(&vs(m, "planned_date"))), "link": format!("/ipm/projects/{}?tab=progress", vi(m, "project_id")), "badge": "Quá hạn", "badgeColor": "red" }))
            .collect();
        lists.push(json!({ "title": "Mốc tiến độ dự án quá hạn", "link": "/ipm?mine=1", "icon": "flag", "emptyText": "Không có", "items": items }));
    }
    // Node: `canManage` dùng `rbac.can` (quản trị `*` cũng tính), `canFinance` kiểm đúng mã quyền.
    if u.can(PERM_MANAGE) || IpmService::can_finance(u) {
        let n = count(db, "SELECT COUNT(*) FROM ipm_projects WHERE deleted_at IS NULL AND status = 'active'", &[]).await;
        if n > 0 {
            cards.push(json!({ "label": "Dự án đầu tư đang triển khai", "value": n, "link": "/ipm", "tone": "blue", "icon": "layers", "kind": "info" }));
        }
    }
    if cards.is_empty() && lists.is_empty() {
        return Ok(None);
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
