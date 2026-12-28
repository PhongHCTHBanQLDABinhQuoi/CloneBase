//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/payroll/index.js.

use super::svc::{can_approve, can_manage, can_read};
use crate::tables_svc::unaccent;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn status(s: &str) -> &'static str {
    match s {
        "draft" => "Nháp",
        "pending" => "Chờ duyệt",
        "approved" => "Đã duyệt",
        "sent" => "Đã gửi phiếu",
        _ => "",
    }
}
fn adv_status(s: &str) -> &'static str {
    match s {
        "pending" => "Chờ duyệt",
        "approved" => "Đã duyệt",
        "rejected" => "Không duyệt",
        "cancelled" => "Đã hủy",
        _ => "",
    }
}

async fn count(db: &SqlitePool, sql: &'static str) -> anyhow::Result<i64> {
    Ok(sqlx::query_scalar(sql).fetch_one(db).await?)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let mut cards: Vec<Value> = vec![];
    if can_approve(u) {
        let n = count(db, "SELECT COUNT(*) FROM pr_periods WHERE deleted_at IS NULL AND status = 'pending'").await?;
        cards.push(json!({ "label": "Bảng lương chờ duyệt", "value": n, "link": "/payroll?tab=periods&status=pending", "tone": "orange", "icon": "briefcase" }));
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pr_advances WHERE deleted_at IS NULL AND status = 'pending' AND user_id <> ?").bind(u.id).fetch_one(db).await?;
        cards.push(json!({ "label": "Đề xuất ứng lương chờ duyệt", "value": n, "link": "/payroll?tab=advances&scope=pending", "tone": "orange", "icon": "briefcase" }));
    }
    if can_manage(u) {
        let n = count(db, "SELECT COUNT(*) FROM pr_periods WHERE deleted_at IS NULL AND status = 'approved'").await?;
        cards.push(json!({ "label": "Bảng lương đã duyệt chờ gửi phiếu", "value": n, "link": "/payroll?tab=periods&status=approved", "tone": "blue", "icon": "briefcase" }));
        let n = count(db, "SELECT COUNT(*) FROM pr_inquiries WHERE deleted_at IS NULL AND status = 'open'").await?;
        cards.push(json!({ "label": "Thắc mắc phiếu lương chờ phản hồi", "value": n, "link": "/payroll?tab=inquiries", "tone": "violet", "icon": "message" }));
    }
    let (fresh, unconfirmed): (i64, i64) = sqlx::query_as(
        "SELECT COALESCE(SUM(CASE WHEN v.viewed_at IS NULL THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN v.confirmed_at IS NULL THEN 1 ELSE 0 END), 0) \
         FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL \
         LEFT JOIN pr_slip_views v ON v.period_id = p.id AND v.user_id = ? WHERE p.deleted_at IS NULL AND p.status = 'sent'",
    )
    .bind(u.id)
    .bind(u.id)
    .fetch_one(db)
    .await?;
    if fresh > 0 {
        cards.push(json!({ "label": "Phiếu lương mới", "value": fresh, "link": "/payroll?tab=slips", "tone": "green", "icon": "briefcase", "kind": "info" }));
    }
    if unconfirmed > 0 {
        cards.push(json!({ "label": "Phiếu lương chưa xác nhận", "value": unconfirmed, "link": "/payroll?tab=slips", "tone": "blue", "icon": "file-text" }));
    }
    Ok((!cards.is_empty()).then(|| json!({ "cards": cards })))
}

/// Chỉ trả kết quả người đó được xem; không có số liệu lương.
pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let nq = unaccent(q).trim().to_string();
    if nq.is_empty() {
        return Ok(vec![]);
    }
    let hit = |s: &str| unaccent(s).contains(&nq);
    let mut out: Vec<Value> = vec![];
    if can_read(u) {
        let periods: Vec<(i64, String, i64, i64, String, i64)> = sqlx::query_as(
            "SELECT p.id, p.name, p.month, p.year, p.status, (SELECT COUNT(*) FROM pr_rows r WHERE r.period_id = p.id AND r.deleted_at IS NULL) AS n \
             FROM pr_periods p WHERE p.deleted_at IS NULL ORDER BY p.year DESC, p.month DESC, p.id DESC LIMIT 300",
        )
        .fetch_all(db)
        .await?;
        for (id, name, m, y, st, n) in periods {
            if hit(&format!("{name} bang luong thang {m:02}/{y} {m}/{y}")) {
                out.push(json!({ "type": "Bảng lương", "title": name, "subtitle": format!("{}, {n} người", status(&st)), "link": format!("/payroll/periods/{id}") }));
            }
            if out.len() >= 5 {
                break;
            }
        }
        let advances: Vec<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT a.status, a.created_at, u.full_name FROM pr_advances a JOIN users u ON u.id = a.user_id WHERE a.deleted_at IS NULL ORDER BY a.id DESC LIMIT 300",
        )
        .fetch_all(db)
        .await?;
        for (st, at, name) in advances {
            let name = name.unwrap_or_default();
            if hit(&format!("de xuat ung luong {name}")) {
                let d = |a: usize, b: usize| at.get(a..b).unwrap_or("").to_string();
                out.push(json!({ "type": "Ứng lương", "title": format!("Đề xuất ứng lương: {name}"), "subtitle": format!("{}, {}/{}/{}", adv_status(&st), d(8, 10), d(5, 7), d(0, 4)), "link": "/payroll?tab=advances&scope=all" }));
            }
            if out.len() >= 8 {
                break;
            }
        }
    }
    let slips: Vec<(i64, String, i64, i64)> = sqlx::query_as(
        "SELECT p.id, p.name, p.month, p.year FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL \
         WHERE p.deleted_at IS NULL AND p.status = 'sent' ORDER BY p.year DESC, p.month DESC LIMIT 60",
    )
    .bind(u.id)
    .fetch_all(db)
    .await?;
    for (id, name, m, y) in slips {
        if hit(&format!("phieu luong {name} thang {m:02}/{y} {m}/{y}")) {
            out.push(json!({ "type": "Phiếu lương", "title": format!("Phiếu lương: {name}"), "subtitle": "Phiếu lương của tôi", "link": format!("/payroll/slips/{id}") }));
        }
        if out.len() >= 10 {
            break;
        }
    }
    if hit("ung luong") || hit("tam ung") {
        let mine: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM pr_advances WHERE deleted_at IS NULL AND user_id = ?").bind(u.id).fetch_one(db).await?;
        if mine > 0 {
            out.push(json!({ "type": "Ứng lương", "title": "Đề xuất ứng lương của tôi", "subtitle": format!("{mine} đề xuất"), "link": "/payroll?tab=advances" }));
        }
    }
    out.truncate(10);
    Ok(out)
}
