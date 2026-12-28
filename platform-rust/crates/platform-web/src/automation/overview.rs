//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/automation/index.js.

use super::PERM;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    if !u.can(PERM) {
        return Ok(None);
    }
    let failed: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM auto_runs WHERE status IN ('failed','partial') AND retried_at IS NULL AND started_at >= datetime('now','localtime','-7 days')")
        .fetch_one(db)
        .await?;
    Ok((failed > 0).then(|| json!({ "cards": [{ "label": "Luật tự động chạy lỗi trong 7 ngày", "value": failed, "link": "/automation?tab=runs&status=failed", "tone": "red", "icon": "git-merge" }] })))
}
