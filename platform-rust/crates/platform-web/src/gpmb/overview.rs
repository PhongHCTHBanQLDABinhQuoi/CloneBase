//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/gpmb/index.js.

use super::{payment_overdue, progress_of, GpmbService, CASE_STATUS, PERM_FINANCE};
use crate::tables_svc::{all, vi, vs, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = GpmbService::new(db.clone());
    let access = svc.access(u).await;
    if !access.can_view() {
        return Ok(None);
    }
    let mut cards = vec![];
    let mut lists = vec![];
    let mine = all(db, "SELECT * FROM gpmb_cases WHERE deleted_at IS NULL AND officer_id = ? AND status IN ('open','blocked') ORDER BY updated_at DESC", &[P::I(u.id)]).await;
    if !mine.is_empty() {
        let blocked = mine.iter().filter(|c| vs(c, "status") == "blocked").count();
        cards.push(json!({ "label": "Hồ sơ bồi thường tôi phụ trách đang thực hiện", "value": mine.len(), "link": "/gpmb?officer=me", "tone": "cyan", "icon": "map-pin", "kind": "info" }));
        if blocked > 0 {
            cards.push(json!({ "label": "Hồ sơ bồi thường vướng mắc (tôi phụ trách)", "value": blocked, "link": "/gpmb?officer=me&status=blocked", "tone": "orange", "icon": "alert" }));
        }
        let ids: Vec<i64> = mine.iter().map(|c| vi(c, "id")).collect();
        let pm = svc.paid_map(&ids).await;
        let opts = svc.options().await;
        let overdue = mine.iter().filter(|c| payment_overdue(c, pm.get(&vi(c, "id")).copied().unwrap_or(0), &opts)).count();
        if overdue > 0 {
            cards.push(json!({ "label": "Hồ sơ đã duyệt phương án quá hạn chi trả", "value": overdue, "link": "/gpmb?officer=me&overdue=1", "tone": "red", "icon": "clock" }));
        }
        let sm = svc.step_map(&ids).await;
        let steps = svc.cats().await.get("steps");
        let empty = HashMap::new();
        let items: Vec<Value> = mine
            .iter()
            .take(6)
            .map(|c| {
                let pr = progress_of(c, sm.get(&vi(c, "id")).unwrap_or(&empty), &steps, 0);
                let next = &pr["next_step"];
                let subtitle = if next.is_null() {
                    "Đã qua các bước".to_string()
                } else {
                    let no = vs(next, "no");
                    format!("Bước tiếp theo: {}{}", if no.is_empty() { String::new() } else { format!("{no} ") }, vs(next, "name"))
                };
                let st = vs(c, "status");
                let mut it = json!({ "title": format!("Hồ sơ {}", vs(c, "code")), "subtitle": subtitle, "link": format!("/gpmb/cases/{}", vi(c, "id")), "badgeColor": if st == "blocked" { "orange" } else { "blue" } });
                if let Some((_, b)) = CASE_STATUS.iter().find(|(k, _)| *k == st) {
                    it["badge"] = json!(b);
                }
                it
            })
            .collect();
        lists.push(json!({ "title": "Hồ sơ bồi thường tôi phụ trách", "link": "/gpmb?officer=me", "icon": "map-pin", "emptyText": "Không có hồ sơ", "items": items }));
    } else if access.has(PERM_FINANCE) {
        let n = svc.stats("1=1", &[]).await["overdue_payment"].as_i64().unwrap_or(0);
        if n > 0 {
            cards.push(json!({ "label": "Hồ sơ bồi thường quá hạn chi trả", "value": n, "link": "/gpmb?overdue=1", "tone": "red", "icon": "clock" }));
        }
    }
    if cards.is_empty() && lists.is_empty() {
        return Ok(None);
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
