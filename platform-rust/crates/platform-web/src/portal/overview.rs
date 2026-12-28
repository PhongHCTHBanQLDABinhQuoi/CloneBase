//! Phần của phân hệ cho `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/portal/index.js.

use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let s = super::seniority(db, u.id).await;
    let Some(text) = s["text"].as_str().filter(|t| !t.is_empty()) else { return Ok(None) };
    Ok(Some(json!({ "cards": [{ "label": "Thâm niên công tác tại Ban", "value": text, "link": "/me", "tone": "cyan", "icon": "user", "kind": "info" }] })))
}
