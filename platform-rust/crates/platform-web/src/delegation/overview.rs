//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/delegation/index.js.

use crate::meetings::now_str;
use crate::tables_svc::{all, one, vi, vs, P};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

/// Tên (không trùng, giữ thứ tự) của cột `col` trong các ủy quyền — `nameOf` của Node: thiếu tên thì `#id`.
async fn names(db: &SqlitePool, rows: &[Value], col: &str) -> String {
    let mut out: Vec<String> = vec![];
    for d in rows {
        let id = vi(d, col);
        let name = if id == 0 {
            String::new()
        } else {
            let n = one(db, "SELECT full_name FROM users WHERE id = ?", &[P::I(id)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default();
            if n.is_empty() { format!("#{id}") } else { n }
        };
        if !out.contains(&name) {
            out.push(name);
        }
    }
    out.join(", ")
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let t = now_str();
    let ps = [P::I(u.id), P::S(t.clone()), P::S(t)];
    let received = all(db, "SELECT * FROM dl_delegations WHERE delegate_id = ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ?", &ps).await;
    let given = all(db, "SELECT * FROM dl_delegations WHERE principal_id = ? AND status = 'active' AND deleted_at IS NULL AND start_at <= ? AND end_at >= ?", &ps).await;
    let mut cards = vec![];
    if !received.is_empty() {
        cards.push(json!({ "label": format!("Đang xử lý thay {}", names(db, &received, "principal_id").await), "value": received.len(), "link": "/delegation?scope=received", "tone": "violet", "icon": "user-check", "kind": "info" }));
    }
    if !given.is_empty() {
        cards.push(json!({ "label": format!("Đang ủy quyền cho {}", names(db, &given, "delegate_id").await), "value": given.len(), "link": "/delegation?scope=mine", "tone": "cyan", "icon": "user-check", "kind": "info" }));
    }
    Ok(Some(json!({ "cards": cards, "lists": [] })))
}
