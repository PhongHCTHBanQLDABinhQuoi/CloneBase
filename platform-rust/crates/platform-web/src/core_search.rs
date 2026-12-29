//! `GET /api/search` — tìm toàn cục (nhóm `PORTED_CORE=search`). Bản gốc: `server/core/routes.js`.

use crate::auth::AuthUser;
use crate::core_overview::{allowed, guest_modules, guest_scope_ids, MODULES};
use crate::tables_svc::unaccent;
use crate::AppState;
use axum::{extract::{Query, State}, routing::get, Json, Router};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/search", get(search))
}

/// `String(req.query.q || '').trim()` — tham số lặp lại được Express ghép bằng dấu phẩy.
fn query_q(pairs: &[(String, String)]) -> String {
    let parts: Vec<&str> = pairs.iter().filter(|(k, _)| k == "q").map(|(_, v)| v.as_str()).collect();
    parts.join(",").trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}').to_string()
}

async fn search(State(st): State<AppState>, AuthUser(u): AuthUser, Query(pairs): Query<Vec<(String, String)>>) -> Json<Value> {
    let q = query_q(&pairs);
    if q.encode_utf16().count() < 2 {
        return Json(json!([]));
    }
    let db = &st.pg;
    let guest = guest_modules(db, u.id).await;
    let mut results = people(db, &u, &q, guest.is_some()).await;
    results.extend(crate::groups::search(db, &u, &q).await);
    let tat = crate::apps::dang_tat(db).await;
    for (id, name, _) in MODULES {
        if !allowed(&guest, id) || tat.contains(id) {
            continue;
        }
        match module_search(id, db, &u, &q).await {
            Ok(items) => {
                for mut it in items.into_iter().take(10) {
                    if it.get("type").and_then(Value::as_str).is_none_or(str::is_empty) {
                        it["type"] = json!(name);
                    }
                    results.push(it);
                }
            }
            Err(e) => tracing::error!("[search] {id}: {e}"),
        }
        if results.len() >= 60 {
            break;
        }
    }
    results.truncate(60);
    Json(Value::Array(results))
}

/// Danh bạ: khách chỉ thấy người trong phạm vi; không ai thấy tài khoản dịch vụ.
async fn people(db: &SqlitePool, u: &User, q: &str, is_guest: bool) -> Vec<Value> {
    let nq = unaccent(q);
    let scope = if is_guest { Some(guest_scope_ids(db, u).await) } else { None };
    let rows: Vec<(i64, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT u.id, u.full_name, u.username, d.name AS dept FROM users u LEFT JOIN departments d ON d.id = u.department_id \
         WHERE u.deleted_at IS NULL AND u.status = 'active' AND COALESCE(u.account_type, 'staff') <> 'service'",
    )
    .fetch_all(db)
    .await
    .unwrap_or_else(|e| {
        tracing::error!("[search] người dùng: {e}");
        vec![]
    });
    rows.into_iter()
        .filter(|(id, ..)| scope.as_ref().is_none_or(|s| s.contains(id)))
        .filter(|(_, name, user, _)| {
            unaccent(name.as_deref().unwrap_or("")).contains(&nq) || user.as_deref().unwrap_or("").to_lowercase().contains(&nq)
        })
        .map(|(id, name, _, dept)| json!({ "type": "Nhân sự", "title": name, "subtitle": dept.unwrap_or_default(), "link": format!("/directory?user={id}") }))
        .collect()
}

async fn module_search(id: &str, db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    match id {
        "assets" => crate::assets::overview::search(db, u, q).await,
        "booking" => crate::booking::overview::search(db, u, q).await,
        "chat" => crate::chat::overview::search(db, u, q).await,
        "docs" => crate::docs::overview::search(db, u, q).await,
        "drive" => crate::drive::overview::search(db, u, q).await,
        "esign" => crate::esign::overview::search(db, u, q).await,
        "goals" => crate::goals::overview::search(db, u, q).await,
        "hrm" => crate::hrm::overview::search(db, u, q).await,
        "ipm" => crate::ipm::overview::search(db, u, q).await,
        "kpi" => crate::kpi::overview::search(db, u, q).await,
        "meetings" => crate::meetings::overview::search(db, u, q).await,
        "news" => crate::news::overview::search(db, u, q).await,
        "onboarding" => crate::onboarding::overview::search(db, u, q).await,
        "payroll" => crate::payroll::overview::search(db, u, q).await,
        "recruit" => crate::recruit::overview::search(db, u, q).await,
        "requests" => crate::requests::overview::search(db, u, q).await,
        "tables" => crate::tables_svc::overview::search(db, u, q).await,
        "tasks" => crate::tasks::overview::search(db, u, q).await,
        "timeoff" => crate::timeoff::overview::search(db, u, q).await,
        "training" => crate::training::overview::search(db, u, q).await,
        "workflow" => crate::workflow::overview::search(db, u, q).await,
        _ => Ok(vec![]),
    }
}
