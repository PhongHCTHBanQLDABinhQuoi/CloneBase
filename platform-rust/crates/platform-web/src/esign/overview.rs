//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/esign/index.js.

use super::{i_of, qa, qn, s_of, visible_sql, P, PERM_USE, PERM_VIEW_ALL, ROLE, STATUS};
use crate::meetings::now_str;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn label<'a>(m: &[(&str, &'a str)], k: &str) -> Option<&'a str> {
    m.iter().find(|(c, _)| *c == k).map(|(_, v)| *v)
}

/// `HH:mm dd/MM/yyyy`.
fn fmt_stamp(t: &str) -> String {
    let p = |a: usize, b: usize| t.get(a..b.min(t.len())).unwrap_or("");
    format!("{} {}/{}/{}", p(11, 16), p(8, 10), p(5, 7), p(0, 4))
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    if !u.can(PERM_USE) {
        return Ok(vec![]);
    }
    let (wh, mut ps) = visible_sql(u.can(PERM_VIEW_ALL), u.id, "d");
    let like = format!("%{q}%");
    ps.push(P::S(like.clone()));
    ps.push(P::S(like));
    let rows = qa(
        db,
        &format!("SELECT d.id, d.code, d.title, d.status FROM esign_docs d WHERE d.deleted_at IS NULL AND {wh} AND (d.title LIKE ? OR d.code LIKE ?) ORDER BY d.id DESC LIMIT 10"),
        &ps,
    )
    .await?;
    Ok(rows
        .iter()
        .map(|d| {
            json!({ "type": "Ký điện tử", "title": d["title"], "subtitle": format!("{}, {}", s_of(d, "code"), label(&STATUS, &s_of(d, "status")).unwrap_or("undefined")), "link": format!("/esign/{}", i_of(d, "id")) })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    if !u.can(PERM_USE) {
        return Ok(None);
    }
    let my_turn = qa(
        db,
        "SELECT d.id, d.code, d.title, d.due_date, s.role FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id \
         WHERE s.user_id = ? AND s.status = 'pending' AND d.status = 'pending' AND d.deleted_at IS NULL ORDER BY COALESCE(d.due_date, '9999'), d.id LIMIT 8",
        &[P::I(u.id)],
    )
    .await?;
    let mine = [P::I(u.id)];
    let n_sign = qn(db, "SELECT COUNT(*) FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id WHERE s.user_id = ? AND s.status = 'pending' AND s.role <> 'approve' AND d.status = 'pending' AND d.deleted_at IS NULL", &mine).await?;
    let n_confirm = qn(db, "SELECT COUNT(*) FROM esign_signers s JOIN esign_docs d ON d.id = s.doc_id WHERE s.user_id = ? AND s.status = 'pending' AND s.role = 'approve' AND d.status = 'pending' AND d.deleted_at IS NULL", &mine).await?;
    let n_mine = qn(db, "SELECT COUNT(*) FROM esign_docs WHERE created_by = ? AND status = 'pending' AND deleted_at IS NULL", &mine).await?;
    if n_sign == 0 && n_confirm == 0 && n_mine == 0 {
        return Ok(None);
    }
    let n = now_str();
    let items: Vec<Value> = my_turn
        .iter()
        .map(|d| {
            let due = s_of(d, "due_date");
            let late = !due.is_empty() && due < n;
            let mut it = json!({
                "title": d["title"], "link": format!("/esign/{}", i_of(d, "id")),
                "subtitle": if due.is_empty() { s_of(d, "code") } else { format!("{}, Hạn {}", s_of(d, "code"), fmt_stamp(&due)) },
                "badgeColor": if late { "red" } else { "violet" },
            });
            if let Some(b) = if late { Some("Quá hạn") } else { label(&ROLE, &s_of(d, "role")) } {
                it["badge"] = json!(b);
            }
            it
        })
        .collect();
    let lists = if items.is_empty() {
        json!([])
    } else {
        json!([{ "title": "Tài liệu chờ tôi ký / xác nhận", "link": "/esign?box=my_turn", "icon": "edit", "emptyText": "Không có", "items": items }])
    };
    Ok(Some(json!({
        "cards": [
            { "label": "Đến lượt tôi ký điện tử", "value": n_sign, "link": "/esign?box=my_turn", "tone": if n_sign > 0 { "violet" } else { "green" }, "icon": "edit" },
            { "label": "Chờ tôi xác nhận tài liệu", "value": n_confirm, "link": "/esign?box=my_confirm", "tone": "cyan", "icon": "check-square" },
            { "label": "Hồ sơ tôi trình đang chờ ký", "value": n_mine, "link": "/esign?box=created&status=pending", "tone": "blue", "icon": "send" },
        ],
        "lists": lists,
    })))
}
