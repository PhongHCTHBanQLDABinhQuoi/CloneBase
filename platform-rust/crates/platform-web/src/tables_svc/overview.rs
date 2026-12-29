//! Phần của phân hệ cho `/api/search` và `/api/home/summary` (đợt 3, w6). Bản gốc: server/modules/tables/index.js.

use super::{all, columns_of, hidden_link_ids, role_of, rows, search_word_sql, unaccent, visible_where, Col, P};
use crate::tables_calc::restricted as restricted_cols;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
fn i(v: &Value, k: &str) -> i64 {
    v.get(k).and_then(Value::as_i64).unwrap_or(0)
}
fn marks(n: usize) -> String {
    vec!["?"; n].join(",")
}

async fn full(db: &SqlitePool, tid: i64) -> Value {
    super::get_table(db, tid).await.unwrap_or(Value::Null)
}

pub(crate) async fn search(db: &SqlitePool, u: &User, q: &str) -> anyhow::Result<Vec<Value>> {
    let (wh, ps) = visible_where(db, u, "t").await;
    let nq = unaccent(q).trim().to_string();
    if nq.is_empty() {
        return Ok(vec![]);
    }
    let tables = all(db, &format!("SELECT t.id, t.name, t.description FROM tbl_tables t WHERE t.deleted_at IS NULL AND {wh}"), &ps).await;
    let mut out: Vec<Value> = tables
        .iter()
        .filter(|t| unaccent(&format!("{} {}", s(t, "name"), s(t, "description"))).contains(&nq))
        .take(5)
        .map(|t| json!({ "type": "Bảng dữ liệu", "title": t["name"], "subtitle": s(t, "description"), "link": format!("/tables/{}", i(t, "id")) }))
        .collect();
    if tables.is_empty() {
        return Ok(out);
    }
    let names: HashMap<i64, Value> = tables.iter().map(|t| (i(t, "id"), t["name"].clone())).collect();
    let like = format!("%{}%", nq.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let all_ids: Vec<i64> = tables.iter().map(|t| i(t, "id")).collect();
    let link_rows = all(
        db,
        &format!("SELECT * FROM tbl_columns WHERE deleted_at IS NULL AND type = 'link' AND table_id IN ({})", marks(all_ids.len())),
        &all_ids.iter().map(|x| P::I(*x)).collect::<Vec<_>>(),
    )
    .await;
    let link_cols: Vec<Col> = link_rows.iter().map(Col::from_json).collect();
    let hidden = hidden_link_ids(db, Some(u), &link_cols).await;
    // Tìm riêng từng bảng khi người xem bị giới hạn ở đó: cột liên kết tới nguồn không được xem, cột ẩn theo
    // vai trò, hoặc luật xem dòng — `search_text` chung không biết gì về ba thứ này.
    let mut restricted: HashSet<i64> = HashSet::new();
    let mut own: HashMap<i64, (Vec<Col>, HashSet<i64>, Option<String>)> = HashMap::new();
    for t in &tables {
        let tid = i(t, "id");
        let Some(role) = role_of(db, u, &full(db, tid).await).await else { continue };
        let cols = columns_of(db, tid).await;
        let (mut hide, _) = restricted_cols(&cols, role);
        hide.extend(cols.iter().filter(|c| hidden.contains(&c.id)).map(|c| c.id));
        let scope = rows::scope(db, u, tid, role, "r").await;
        if !hide.is_empty() || scope.is_some() {
            restricted.insert(tid);
            own.insert(tid, (cols, hide, scope));
        }
    }
    let ids: Vec<i64> = all_ids.iter().copied().filter(|x| !restricted.contains(x)).collect();
    let mut hits = if ids.is_empty() {
        vec![]
    } else {
        let mut ps: Vec<P> = ids.iter().map(|x| P::I(*x)).collect();
        ps.push(P::S(like.clone()));
        all(
            db,
            &format!("SELECT id, table_id, seq, label FROM tbl_records WHERE deleted_at IS NULL AND table_id IN ({}) AND search_text LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 8", marks(ids.len())),
            &ps,
        )
        .await
    };
    for tid in all_ids.iter().filter(|x| restricted.contains(x)) {
        let (cols, hide, scope) = &own[tid];
        let (sql, n) = search_word_sql(cols, hide);
        let sql = format!("{sql}{}", rows::and(scope));
        let mut ps = vec![P::I(*tid)];
        ps.extend((0..n).map(|_| P::S(like.clone())));
        hits.extend(all(db, &format!("SELECT r.id, r.table_id, r.seq, r.label FROM tbl_records r WHERE r.deleted_at IS NULL AND r.table_id = ? AND {sql} ORDER BY r.id DESC LIMIT 8"), &ps).await);
    }
    if !restricted.is_empty() {
        hits.sort_by(|a, b| i(b, "id").cmp(&i(a, "id")));
        hits.truncate(8);
    }
    for r in hits {
        let title = if s(&r, "label").is_empty() { format!("Bản ghi {}", i(&r, "seq")) } else { s(&r, "label").to_string() };
        out.push(json!({ "type": "Bản ghi bảng dữ liệu", "title": title, "subtitle": names.get(&i(&r, "table_id")), "link": format!("/tables/{}?record={}", i(&r, "table_id"), i(&r, "id")) }));
    }
    Ok(out)
}

pub(crate) async fn summary(db: &SqlitePool, u: &User) -> anyhow::Result<Option<Value>> {
    let (wh, ps) = visible_where(db, u, "t").await;
    let since: String = sqlx::query_scalar("SELECT datetime('now','localtime','-7 days')").fetch_one(db).await?;
    let mut all_ps = vec![P::S(since)];
    all_ps.extend(ps);
    let found = all(
        db,
        &format!("SELECT t.id, t.name, t.owner_id, (SELECT COUNT(*) FROM tbl_records r WHERE r.table_id = t.id AND r.deleted_at IS NULL AND r.source = 'form' AND r.created_at >= ?) AS n FROM tbl_tables t WHERE t.deleted_at IS NULL AND {wh}"),
        &all_ps,
    )
    .await;
    let mut rows = vec![];
    for t in found {
        if i(&t, "n") > 0 && role_of(db, u, &t).await == Some("manager") {
            rows.push(t);
        }
    }
    if rows.is_empty() {
        return Ok(None);
    }
    let total: i64 = rows.iter().map(|t| i(t, "n")).sum();
    let items: Vec<Value> = rows.iter().take(6).map(|t| json!({ "title": t["name"], "subtitle": format!("{} phản hồi trong 7 ngày", i(t, "n")), "link": format!("/tables/{}", i(t, "id")) })).collect();
    Ok(Some(json!({
        "cards": [{ "label": "Phản hồi biểu mẫu công khai trong 7 ngày", "value": total, "link": "/tables", "tone": "cyan", "icon": "database", "kind": "info" }],
        "lists": [{ "title": "Phản hồi biểu mẫu mới", "link": "/tables", "icon": "database", "emptyText": "Không có phản hồi mới", "items": items }],
    })))
}
