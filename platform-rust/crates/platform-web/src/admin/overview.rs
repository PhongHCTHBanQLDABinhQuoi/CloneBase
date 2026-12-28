//! Phần của phân hệ cho `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/admin/index.js.
//! Kèm vài hàm đọc/định dạng nhỏ dùng chung cho các tệp `overview.rs` khác.

use crate::docs::db::{self, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

pub(crate) async fn all(pool: &SqlitePool, sql: &str, ps: &[P]) -> anyhow::Result<Vec<Value>> {
    let mut c = pool.acquire().await?;
    Ok(db::all(&mut c, sql, ps).await?)
}
pub(crate) async fn num(pool: &SqlitePool, sql: &str, ps: &[P]) -> anyhow::Result<i64> {
    let mut c = pool.acquire().await?;
    Ok(db::num(&mut c, sql, ps).await?)
}
/// Chuỗi của trường; NULL/thiếu → rỗng (`x || ''`).
pub(crate) fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
pub(crate) fn i(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(Value::as_i64).unwrap_or(0)
}
/// `${x}` của JS: NULL → "null".
pub(crate) fn js(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(x) => x.to_string(),
        None => "undefined".into(),
    }
}
/// `str.slice(0, n)` của JS (đếm theo đơn vị UTF-16).
pub(crate) fn cut(s: &str, n: usize) -> String {
    String::from_utf16_lossy(&s.encode_utf16().take(n).collect::<Vec<_>>())
}
/// `HH:MM DD/MM` hoặc `HH:MM DD/MM/YYYY` từ `YYYY-MM-DD HH:MM:SS`.
pub(crate) fn part(s: &str, a: usize, b: usize) -> &str {
    s.get(a..b.min(s.len())).unwrap_or("")
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    if !u.can("admin.users.view") {
        return Ok(None);
    }
    let n = num(db, "SELECT COUNT(*) FROM users WHERE status = 'active' AND deleted_at IS NULL AND username <> 'admin'", &[]).await?;
    Ok(Some(json!({ "cards": [{ "label": "Nhân sự đang hoạt động", "value": n, "link": "/directory", "tone": "blue", "kind": "info" }] })))
}
