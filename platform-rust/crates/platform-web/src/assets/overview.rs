//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/assets/index.js.

use super::{fmt_money, AssetService, Scope, ON_BOOK, PERM_MANAGE};
use crate::assets_http::{settings_json, STATUS};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::{QueryBuilder, Row, Sqlite, SqlitePool};

/// `svc.visibleWhere(user)` của Node: toàn bộ, hoặc tài sản mình giữ / thuộc phòng mình quản lý.
fn push_visible(qb: &mut QueryBuilder<Sqlite>, s: &Scope, uid: i64) {
    if s.all {
        qb.push("1=1");
        return;
    }
    qb.push("(a.holder_id = ").push_bind(uid);
    if !s.dept_ids.is_empty() {
        qb.push(" OR a.department_id IN (");
        let mut sep = qb.separated(",");
        for d in &s.dept_ids {
            sep.push_bind(*d);
        }
        qb.push(")");
    }
    qb.push(")");
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let scope = AssetService::new(db.clone()).scope_of(u).await;
    let like = format!("%{q}%");
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT a.id, a.code, a.name, a.status, CAST(a.original_cost AS REAL) AS original_cost, u.full_name AS holder FROM ast_assets a LEFT JOIN users u ON u.id = a.holder_id WHERE a.deleted_at IS NULL AND ");
    push_visible(&mut qb, &scope, u.id);
    qb.push(" AND (a.code LIKE ").push_bind(like.clone()).push(" OR a.name LIKE ").push_bind(like.clone()).push(" OR a.serial_no LIKE ").push_bind(like).push(") ORDER BY a.code LIMIT 10");
    let rows = qb.build().fetch_all(db).await?;
    let mut out = vec![];
    for r in rows {
        let (id, code, name): (i64, Option<String>, Option<String>) = (r.try_get("id")?, r.try_get("code")?, r.try_get("name")?);
        let status: Option<String> = r.try_get("status")?;
        let holder: Option<String> = r.try_get("holder")?;
        let cost: Option<f64> = r.try_get("original_cost")?;
        let mut sub = STATUS.iter().find(|(k, _)| Some(*k) == status.as_deref()).map_or("", |(_, v)| *v).to_string();
        if let Some(h) = holder.filter(|h| !h.is_empty()) {
            sub += &format!(", {h}");
        }
        if let Some(c) = cost.filter(|c| *c != 0.0) {
            sub += &format!(", {}", fmt_money(Some(c)));
        }
        out.push(json!({ "type": "Tài sản", "title": format!("{} – {}", code.unwrap_or_default(), name.unwrap_or_default()), "subtitle": sub, "link": format!("/assets/{id}") }));
    }
    Ok(out)
}

async fn count(db: &SqlitePool, sql: &'static str) -> anyhow::Result<i64> {
    Ok(sqlx::query_scalar(sql).fetch_one(db).await?)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = AssetService::new(db.clone());
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND holder_id = ");
    qb.push_bind(u.id).push(" AND status IN (");
    let mut sep = qb.separated(",");
    for s in ON_BOOK {
        sep.push_bind(*s);
    }
    qb.push(")");
    let held: i64 = qb.build_query_scalar().fetch_one(db).await?;
    let pending: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_moves WHERE deleted_at IS NULL AND status = 'pending' AND type IN ('allocate','transfer') AND to_user_id = ?").bind(u.id).fetch_one(db).await?;
    let mut cards = vec![json!({ "label": "Tài sản tôi đang giữ", "value": held, "link": "/assets/mine", "tone": "cyan", "icon": "archive" })];
    if pending > 0 {
        cards.push(json!({ "label": "Tài sản chờ tôi xác nhận đã nhận", "value": pending, "link": "/assets/mine", "tone": "orange", "icon": "user-check" }));
    }
    let mut lists = vec![];
    if u.can(PERM_MANAGE) {
        let reports: Vec<(i64, Option<String>, Option<String>, String, Option<String>, Option<String>)> = sqlx::query_as(
            "SELECT m.id, m.report_kind, m.reason, m.created_at, u.full_name AS reporter, \
               (SELECT group_concat(a.code, ', ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS codes \
             FROM ast_moves m LEFT JOIN users u ON u.id = m.created_by \
             WHERE m.deleted_at IS NULL AND m.type = 'report' AND m.status = 'pending' ORDER BY m.id DESC",
        )
        .fetch_all(db)
        .await?;
        let broken = count(db, "SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND status = 'broken'").await?;
        let repairing = count(db, "SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND status = 'repairing'").await?;
        let days = settings_json(&svc).await.get("maintenance_remind_days").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0);
        let due: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM ast_assets WHERE deleted_at IS NULL AND status IN ('in_use','unused','broken') AND next_maintenance_date IS NOT NULL AND next_maintenance_date <= date('now','localtime', ?)",
        )
        .bind(format!("{days:+} days"))
        .fetch_one(db)
        .await?;
        let n = reports.len() as i64;
        cards.push(json!({
            "label": format!("Tài sản chờ sửa chữa/báo hỏng ({n} báo cáo chờ xác nhận, {broken} hỏng, {repairing} đang sửa)"),
            "value": n + broken, "link": if n > 0 { "/assets/moves?type=report&status=pending" } else { "/assets?status=broken" },
            "tone": if n + broken > 0 { "red" } else { "green" }, "icon": "alert",
        }));
        cards.push(json!({ "label": "Tài sản đến hạn bảo dưỡng", "value": due, "link": "/assets?maintenance_due=1", "tone": if due > 0 { "orange" } else { "green" }, "icon": "clock" }));
        let items: Vec<Value> = reports
            .into_iter()
            .take(8)
            .map(|(id, kind, reason, at, reporter, codes)| {
                let full: Vec<u16> = format!("{} — {}", codes.unwrap_or_default(), reason.unwrap_or_default()).encode_utf16().take(160).collect();
                let p = |a: usize, b: usize| at.get(a..b).unwrap_or("").to_string();
                json!({
                    "title": String::from_utf16_lossy(&full),
                    "subtitle": format!("{}, {} {}/{}", reporter.unwrap_or_default(), p(11, 16), p(8, 10), p(5, 7)),
                    "link": format!("/assets/moves/{id}"), "badge": if kind.as_deref() == Some("lost") { "Mất" } else { "Hỏng" }, "badgeColor": "red",
                })
            })
            .collect();
        lists.push(json!({ "title": "Báo hỏng, mất tài sản chờ xác nhận", "link": "/assets/moves?type=report&status=pending", "icon": "alert", "emptyText": "Không có báo cáo chờ xử lý", "items": items }));
    }
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
