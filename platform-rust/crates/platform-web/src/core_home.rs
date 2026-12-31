//! `GET /api/home/summary` — thẻ tổng quan trang chủ (nhóm `PORTED_CORE=home`). Bản gốc: `homeSummary` của Node.

use crate::auth::AuthUser;
use crate::core_overview::{allowed, block, guest_modules, MODULES};
use crate::AppState;
use axum::{extract::State, routing::get, Json, Router};
use platform_core::User;
use serde_json::Value;
use sqlx::SqlitePool;

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/home/summary", get(summary))
}

async fn summary(State(st): State<AppState>, AuthUser(u): AuthUser) -> Json<Value> {
    Json(Value::Array(blocks(&st.pg, &u).await))
}

/// Khối tổng quan của mọi phân hệ mà người xem được mở — dùng chung cho tuyến
/// `/api/home/summary` và cho thẻ "Việc cần tôi xử lý" của Bảng điều hành, để Bảng điều hành
/// KHÔNG phải hỏi vòng sang Node nữa khi tuyến lõi `home` đã bật.
pub(crate) async fn blocks(db: &SqlitePool, u: &User) -> Vec<Value> {
    let guest = guest_modules(db, u.id).await;
    let tat = crate::apps::dang_tat(db).await;
    let mut out = vec![];
    for m in MODULES {
        if !allowed(&guest, m.0) || tat.contains(m.0) {
            continue;
        }
        match module_summary(m.0, db, u).await {
            Ok(Some(s)) => out.push(block(*m, s)),
            Ok(None) => {}
            Err(e) => tracing::error!("[summary] {}: {e}", m.0),
        }
    }
    out
}

async fn module_summary(id: &str, db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    match id {
        "admin" => crate::admin::overview::summary(db, u).await,
        "assets" => crate::assets::overview::summary(db, u).await,
        "attendance" => crate::attendance::overview::summary(db, u).await,
        "automation" => crate::automation::overview::summary(db, u).await,
        "booking" => crate::booking::overview::summary(db, u).await,
        "chat" => crate::chat::overview::summary(db, u).await,
        "citizen" => crate::citizen::overview::summary(db, u).await,
        "delegation" => crate::delegation::overview::summary(db, u).await,
        "docs" => crate::docs::overview::summary(db, u).await,
        "drive" => crate::drive::overview::summary(db, u).await,
        "esign" => crate::esign::overview::summary(db, u).await,
        "goals" => crate::goals::overview::summary(db, u).await,
        "gpmb" => crate::gpmb::overview::summary(db, u).await,
        "hrm" => crate::hrm::overview::summary(db, u).await,
        "ipm" => crate::ipm::overview::summary(db, u).await,
        "kpi" => crate::kpi::overview::summary(db, u).await,
        "meetings" => crate::meetings::overview::summary(db, u).await,
        "news" => crate::news::overview::summary(db, u).await,
        "onboarding" => crate::onboarding::overview::summary(db, u).await,
        "payroll" => crate::payroll::overview::summary(db, u).await,
        "portal" => crate::portal::overview::summary(db, u).await,
        "recruit" => crate::recruit::overview::summary(db, u).await,
        "requests" => crate::requests::overview::summary(db, u).await,
        "tables" => crate::tables_svc::overview::summary(db, u).await,
        "tasks" => crate::tasks::overview::summary(db, u).await,
        "timeoff" => crate::timeoff::overview::summary(db, u).await,
        "training" => crate::training::overview::summary(db, u).await,
        "workflow" => crate::workflow::overview::summary(db, u).await,
        _ => Ok(None),
    }
}
