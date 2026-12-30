//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/kpi/index.js.

use super::{status_label, KpiService};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    if !KpiService::can_see_all(u) {
        return Ok(vec![]);
    }
    let rows: Vec<(i64, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT e.id, u.full_name, p.name AS period_name, e.status FROM kpi_evaluations e JOIN users u ON u.id = e.user_id JOIN kpi_periods p ON p.id = e.period_id \
         WHERE e.deleted_at IS NULL AND p.deleted_at IS NULL AND u.full_name LIKE ? ORDER BY p.year DESC, p.month DESC LIMIT 10",
    )
    .bind(format!("%{q}%"))
    .fetch_all(db)
    .await?;
    let phong = platform_core::cau_hinh::phong_hc(db).await;
    Ok(rows
        .into_iter()
        .map(|(id, name, period, st)| {
            json!({ "type": "Đánh giá xếp loại", "title": format!("Phiếu đánh giá {} — {}", name.unwrap_or_default(), period.unwrap_or_default()),
                "subtitle": status_label(st.as_deref().unwrap_or(""), &phong), "link": format!("/kpi/evaluations/{id}") })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let svc = KpiService::new(db.clone());
    let mut items = svc.inbox(u).await.map_err(|_| anyhow::anyhow!("không đọc được việc cần xử lý"))?;
    // `inbox` bản Rust nối sẵn phiếu năm vào cuối; Node tách hai nguồn (`inbox` và `annualInbox`).
    let annual = svc.annual_inbox(u).await.unwrap_or_default();
    items.truncate(items.len().saturating_sub(annual.len()));
    let is_self = |x: &Value| x["kind"] == "self";
    let others: Vec<Value> = items.iter().filter(|x| !is_self(x)).cloned().collect();
    let mut cards = vec![json!({ "label": "Phiếu đánh giá cần tôi xử lý", "value": others.len(), "link": "/kpi", "tone": if others.is_empty() { "green" } else { "violet" }, "icon": "award" })];
    for it in items.iter().filter(|x| is_self(x)).take(2) {
        let value = if it["returned"].as_bool().unwrap_or(false) {
            "Bị trả lại".to_string()
        } else {
            match it["deadline"].as_str().filter(|d| !d.is_empty()) {
                Some(d) => format!("Hạn {}/{}", d.get(8..10).unwrap_or(""), d.get(5..7).unwrap_or("")),
                None => "Chưa nộp".into(),
            }
        };
        cards.push(json!({ "label": format!("Phiếu tự đánh giá kỳ {} chưa nộp", it["period_name"].as_str().unwrap_or("")), "value": value, "link": it["link"], "tone": "orange", "icon": "award" }));
    }
    let annual_others: Vec<Value> = annual.iter().filter(|x| !is_self(x)).cloned().collect();
    if !annual_others.is_empty() {
        cards.push(json!({ "label": "Phiếu đánh giá năm cần tôi xử lý", "value": annual_others.len(), "link": "/kpi/annual", "tone": "violet", "icon": "award" }));
    }
    for it in annual.iter().filter(|x| is_self(x)).take(1) {
        cards.push(json!({ "label": it["title"], "value": "Chưa nộp", "link": it["link"], "tone": "orange", "icon": "award" }));
    }
    let all: Vec<Value> = others.into_iter().chain(annual_others).take(8).collect();
    let lists = if all.is_empty() {
        json!([])
    } else {
        json!([{ "title": "Đánh giá xếp loại — việc cần xử lý", "link": "/kpi", "icon": "award", "emptyText": "Không có phiếu chờ xử lý", "items": all }])
    };
    Ok(Some(json!({ "cards": cards, "lists": lists })))
}
