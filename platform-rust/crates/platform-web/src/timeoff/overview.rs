//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/timeoff/index.js.

use super::fund::Env;
use super::plan::describe;
use super::util::{f_of, fmt_n, i_of, one, rows, s_of, B, PARTS, STATUS};
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;

fn label<'a>(m: &[(&str, &'a str)], k: &str) -> Option<&'a str> {
    m.iter().find(|(c, _)| *c == k).map(|(_, v)| *v)
}

fn id_of(v: &Value) -> i64 {
    i_of(v, "id").unwrap_or(0)
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let env = Env::load(db).await;
    let (wh, mut ps) = env.visible_where(u, "r").await;
    let like = format!("%{q}%");
    for _ in 0..4 {
        ps.push(B::S(like.clone()));
    }
    let list = rows(
        db,
        &format!("SELECT r.*, u.full_name FROM to_requests r JOIN users u ON u.id = r.user_id WHERE r.deleted_at IS NULL AND {wh} AND (u.full_name LIKE ? OR r.reason LIKE ? OR r.location LIKE ? OR r.type_name LIKE ?) ORDER BY r.id DESC LIMIT 10"),
        &ps,
    )
    .await
    .map_err(|_| anyhow::anyhow!("lỗi truy vấn đơn nghỉ"))?;
    Ok(list
        .iter()
        .map(|r| {
            json!({ "type": "Nghỉ phép – Công tác", "title": format!("{} – {}", s_of(r, "full_name"), s_of(r, "type_name")), "subtitle": format!("{}, {}", describe(r), label(&STATUS, &s_of(r, "status")).unwrap_or("undefined")), "link": format!("/timeoff/{}", id_of(r)) })
        })
        .collect())
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let env = Env::load(db).await;
    let td = env.today.clone();
    let ps = env.principals_of(u.id).await;
    let mut sql = "SELECT COUNT(*) AS n FROM to_requests WHERE deleted_at IS NULL AND status = 'pending' AND (approver_id = ?".to_string();
    let mut binds = vec![B::I(u.id)];
    if !ps.is_empty() {
        sql += &format!(" OR (user_id <> ? AND approver_id IN ({}))", vec!["?"; ps.len()].join(","));
        binds.push(B::I(u.id));
        binds.extend(ps.iter().map(|p| B::I(*p)));
    }
    sql += ")";
    let to_approve = one(db, &sql, &binds).await.map_err(|_| anyhow::anyhow!("lỗi đếm đơn chờ duyệt"))?.and_then(|r| i_of(&r, "n")).unwrap_or(0);
    let year: i64 = td.get(0..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let bal = env.balance(u.id, year, 0, false).await;
    let absent = rows(
        db,
        "SELECT r.id, r.user_id, r.type_name, r.kind, r.location, d.part, u.full_name, dp.name AS department_name \
         FROM to_request_days d JOIN to_requests r ON r.id = d.request_id JOIN users u ON u.id = r.user_id \
         LEFT JOIN departments dp ON dp.id = r.department_id \
         WHERE d.date = ? AND r.status = 'approved' AND r.deleted_at IS NULL ORDER BY dp.sort_order, u.sort_order, u.full_name",
        &[B::S(td)],
    )
    .await
    .map_err(|_| anyhow::anyhow!("lỗi truy vấn vắng mặt"))?;
    let mut items = vec![];
    for a in absent.iter().take(12) {
        let id = id_of(a);
        let visible = match env.get_req(id).await.ok().flatten() {
            Some(r) => env.can_view(u, &r).await,
            None => false,
        };
        let location = s_of(a, "location");
        let place = if s_of(a, "kind") == "business" && !location.is_empty() { format!(" – {location}") } else { String::new() };
        let mut it = json!({
            "title": a["full_name"],
            "link": if visible { format!("/timeoff/{id}") } else { "/timeoff/calendar".to_string() },
            "subtitle": format!("{}, {}{place}", s_of(a, "department_name"), s_of(a, "type_name")),
            "badgeColor": if s_of(a, "kind") == "business" { "blue" } else { "orange" },
        });
        if let Some(p) = label(&PARTS, &s_of(a, "part")) {
            it["badge"] = json!(p);
        }
        items.push(it);
    }
    Ok(Some(json!({
        "cards": [
            { "label": "Đơn nghỉ/công tác chờ tôi duyệt", "value": to_approve, "link": "/timeoff?scope=approve", "tone": if to_approve > 0 { "orange" } else { "green" }, "icon": "umbrella" },
            { "label": "Phép năm còn lại của tôi", "value": fmt_n(f_of(&bal, "remaining")), "link": "/timeoff/balances", "tone": "cyan", "icon": "calendar", "kind": "info" },
        ],
        "lists": [{ "title": format!("Vắng mặt hôm nay ({})", absent.len()), "link": "/timeoff/calendar", "icon": "umbrella", "emptyText": "Hôm nay không có ai vắng mặt", "items": items }],
    })))
}
