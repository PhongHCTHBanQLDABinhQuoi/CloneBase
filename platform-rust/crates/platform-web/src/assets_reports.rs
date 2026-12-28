//! assets — báo cáo (tổng hợp, sổ TSCĐ, sổ CCDC, tăng/giảm), bảng hao mòn năm, chốt/mở lại hao mòn.
//! Port từ Node `routes-reports.js`. Xuất CSV (`format=`) chuyển Node.

use crate::assets::{AssetService, Scope, ON_BOOK};
use crate::assets_http::*;
use crate::assets_moves::{fin_of, i_of, lbl, manager_ids};
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{add_days, bad, conflict, db_err, forbidden, guard_csrf, into_resp, now_str, ok, today_str, Out};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{delete, get, post};
use axum::{Extension, Json, Router};
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;

const INC_DATE: &str = "COALESCE(a.in_use_date, a.purchase_date, substr(a.created_at, 1, 10))";
type Q = Query<HashMap<String, String>>;

fn qi(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|s| s.trim().parse::<i64>().ok()).filter(|n| *n != 0)
}
fn f_of(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.0)
}
fn cur_year() -> i64 {
    today_str().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0)
}
fn year_of(q: &HashMap<String, String>) -> Result<i64, Response> {
    let y = qi(q, "year").unwrap_or_else(cur_year);
    if !(1950..=2200).contains(&y) {
        return Err(into_resp(bad("Năm không hợp lệ")));
    }
    Ok(y)
}
async fn need_report(svc: &AssetService, u: &platform_core::User) -> Result<Scope, Response> {
    let sc = svc.scope_of(u).await;
    if !(sc.all || !sc.dept_ids.is_empty()) {
        return Err(into_resp(forbidden("Bạn không có quyền xem báo cáo tài sản")));
    }
    Ok(sc)
}
/// Điều kiện phạm vi: gọi sau `WHERE a.deleted_at IS NULL`.
fn push_scope(qb: &mut QueryBuilder<Sqlite>, sc: &Scope, q: &HashMap<String, String>) {
    if !sc.all {
        qb.push(" AND a.department_id IN (");
        let mut s = qb.separated(", ");
        for d in &sc.dept_ids { s.push_bind(*d); }
        qb.push(")");
    }
    for (k, col) in [("department_id", "a.department_id"), ("category_id", "a.category_id"), ("source_id", "a.source_id")] {
        if let Some(n) = qi(q, k) {
            qb.push(format!(" AND {col} = ")).push_bind(n);
        }
    }
}
fn base_query() -> QueryBuilder<Sqlite> {
    QueryBuilder::new(format!("{ASSET_SELECT} WHERE a.deleted_at IS NULL"))
}
async fn fetch(svc: &AssetService, mut qb: QueryBuilder<Sqlite>) -> Result<Vec<Value>, Response> {
    Ok(qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?.iter().map(row_json).collect())
}
fn proxy_csv(q: &HashMap<String, String>) -> bool {
    q.get("format").is_some()
}
async fn closed_map(svc: &AssetService) -> HashMap<i64, HashMap<i64, (f64, f64)>> {
    let mut m: HashMap<i64, HashMap<i64, (f64, f64)>> = HashMap::new();
    for r in rows_of(svc, "SELECT asset_id, year, amount, accumulated FROM ast_depreciation", &[]).await {
        m.entry(i_of(&r, "asset_id").unwrap_or(0)).or_default().insert(i_of(&r, "year").unwrap_or(0), (f_of(&r, "amount"), f_of(&r, "accumulated")));
    }
    m
}
async fn rule_of(svc: &AssetService) -> String {
    settings_json(svc).await["first_year_rule"].as_str().unwrap_or("full").to_string()
}
fn on_book(a: &Value) -> bool {
    ON_BOOK.contains(&s_of(a, "status").as_str())
}
fn sum_totals(rows: &[&Value], keys: &[&str]) -> Map<String, Value> {
    let mut m = Map::new();
    for k in keys {
        m.insert(k.to_string(), json!(rows.iter().map(|a| f_of(a, k)).sum::<f64>()));
    }
    m
}

/// Dựng tệp Excel từ kết quả JSON của một báo cáo.
async fn as_xlsx(report: &str, out: Out, q: &HashMap<String, String>) -> Response {
    let res = match out {
        Ok(r) => r,
        Err(r) => return r,
    };
    let data = axum::body::to_bytes(res.into_body(), 64 * 1024 * 1024).await.ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    match data.and_then(|d| crate::assets_xlsx::workbook(report, &d, q.get("part").map(String::as_str).unwrap_or(""))) {
        Some((name, bytes)) => crate::docgen::attachment(crate::docgen::XLSX_MIME, &name, bytes),
        None => into_resp(bad("Không dựng được tệp Excel")),
    }
}

macro_rules! guard {
    ($report:literal, $st:expr, $svc:expr, $u:expr, $q:expr, $req:expr, $body:expr) => {{
        if crate::assets_xlsx::wanted(&$q) {
            return as_xlsx($report, $body.await, &$q).await;
        }
        if proxy_csv(&$q) {
            return crate::proxy::proxy_handler(axum::extract::State($st), $req).await;
        }
        match $body.await {
            Ok(r) | Err(r) => r,
        }
    }};
}

// ── tổng hợp ─────────────────────────────────────────────────────────────────────────────────
async fn summary_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let sc = need_report(svc, u).await?;
    let year = year_of(q)?;
    let mut qb = base_query();
    push_scope(&mut qb, &sc, q);
    let mut rows = fetch(svc, qb).await?;
    decorate(svc, &mut rows, year, false).await;
    let group = |key_fn: &dyn Fn(&Value) -> Value, label_fn: &dyn Fn(&Value) -> String, only_book: bool| -> Vec<Value> {
        let mut gs: Vec<(Value, Map<String, Value>)> = vec![];
        for a in &rows {
            if only_book && !on_book(a) { continue; }
            let k = { let k = key_fn(a); if k.is_null() { json!("") } else { k } };
            let idx = match gs.iter().position(|(kk, _)| *kk == k) {
                Some(i) => i,
                None => {
                    let l = label_fn(a);
                    let mut m = Map::new();
                    m.insert("key".into(), k.clone());
                    m.insert("label".into(), json!(if l.is_empty() { "(Chưa xác định)".to_string() } else { l }));
                    for f in ["count", "quantity", "original_cost", "accumulated", "remaining"] { m.insert(f.into(), json!(0.0)); }
                    gs.push((k.clone(), m));
                    gs.len() - 1
                }
            };
            let g = &mut gs[idx].1;
            let add = |g: &mut Map<String, Value>, f: &str, v: f64| { let c = g[f].as_f64().unwrap_or(0.0); g.insert(f.into(), json!(c + v)); };
            add(g, "count", 1.0); add(g, "quantity", f_of(a, "quantity")); add(g, "original_cost", f_of(a, "original_cost"));
            if on_book(a) { add(g, "accumulated", f_of(a, "accumulated")); add(g, "remaining", f_of(a, "remaining")); }
        }
        gs.sort_by(|x, y| y.1["original_cost"].as_f64().partial_cmp(&x.1["original_cost"].as_f64()).unwrap_or(std::cmp::Ordering::Equal));
        gs.into_iter().map(|(_, m)| Value::Object(m)).collect()
    };
    let book: Vec<&Value> = rows.iter().filter(|a| on_book(a)).collect();
    let mut totals = sum_totals(&book, &["quantity", "original_cost", "accumulated", "remaining"]);
    totals.insert("count".into(), json!(book.len()));
    let days = settings_json(svc).await["maintenance_remind_days"].as_i64().unwrap_or(0);
    let limit = add_days(&today_str(), days);
    let due = book.iter().filter(|a| a["next_maintenance_date"].as_str().map_or(false, |d| d <= limit.as_str()) && s_of(a, "status") != "pending_disposal").count();
    let pending: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_moves WHERE type = 'report' AND status = 'pending' AND deleted_at IS NULL").fetch_one(&svc.db).await.unwrap_or(0);
    let by = |col: &'static str| move |a: &Value| a.get(col).cloned().unwrap_or(Value::Null);
    ok(json!({
        "year": year, "totals": totals,
        "by_category": group(&by("category_id"), &|a| s_of(a, "category_name"), true),
        "by_kind": group(&by("kind"), &|a| lbl(KIND, &s_of(a, "kind")), true),
        "by_source": group(&by("source_id"), &|a| s_of(a, "source_name"), true),
        "by_status": group(&by("status"), &|a| lbl(STATUS, &s_of(a, "status")), false),
        "by_department": group(&by("department_id"), &|a| { let n = s_of(a, "department_name"); if n.is_empty() { "Kho / chưa giao phòng".into() } else { n } }, true),
        "by_location": group(&by("location_id"), &|a| s_of(a, "location_name"), true),
        "pending_reports": pending, "maintenance_due": due,
    }))
}
async fn summary(axum::extract::State(st): axum::extract::State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q, req: axum::extract::Request) -> Response {
    guard!("summary", st, svc, u, q, req, summary_inner(&svc, &u, &q))
}

// ── sổ TSCĐ ──────────────────────────────────────────────────────────────────────────────────
async fn fixed_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let sc = need_report(svc, u).await?;
    let year = year_of(q)?;
    let mut qb = base_query();
    push_scope(&mut qb, &sc, q);
    qb.push(" AND a.kind = 'fixed' AND ").push(INC_DATE).push(" <= ").push_bind(format!("{year}-12-31"));
    qb.push(" AND (a.decrease_date IS NULL OR a.decrease_date >= ").push_bind(format!("{year}-01-01")).push(") ORDER BY c.sort_order, a.code");
    let mut rows = fetch(svc, qb).await?;
    decorate(svc, &mut rows, year, false).await;
    for (i, a) in rows.iter_mut().enumerate() {
        let (st, dd) = (s_of(a, "status"), s_of(a, "decrease_date"));
        let o = a.as_object_mut().unwrap();
        o.insert("stt".into(), json!(i + 1));
        o.insert("status_label".into(), json!(lbl(STATUS, &st)));
        o.insert("decreased_in_year".into(), json!(dd.get(..4) == Some(year.to_string().as_str())));
    }
    let refs: Vec<&Value> = rows.iter().collect();
    let totals = sum_totals(&refs, &["original_cost", "accumulated_begin", "amount_year", "accumulated", "remaining"]);
    let closed: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_depreciation_runs WHERE year = ?").bind(year).fetch_one(&svc.db).await.unwrap_or(0);
    ok(json!({ "year": year, "items": rows, "totals": totals, "rule": rule_of(svc).await, "closed": closed > 0 }))
}
async fn fixed(axum::extract::State(st): axum::extract::State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q, req: axum::extract::Request) -> Response {
    guard!("fixed-register", st, svc, u, q, req, fixed_inner(&svc, &u, &q))
}

// ── sổ CCDC ──────────────────────────────────────────────────────────────────────────────────
async fn tools_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let sc = need_report(svc, u).await?;
    let mut qb = base_query();
    push_scope(&mut qb, &sc, q);
    qb.push(" AND a.kind = 'tool' AND a.status IN (");
    let mut s = qb.separated(", ");
    for st in ON_BOOK { s.push_bind(*st); }
    qb.push(") ORDER BY d.sort_order, d.name, a.code");
    let rows = fetch(svc, qb).await?;
    let mut groups: Vec<(i64, Map<String, Value>)> = vec![];
    let n = rows.len();
    for mut a in rows {
        let st = s_of(&a, "status");
        let qty = f_of(&a, "quantity");
        let cost = f_of(&a, "original_cost");
        let up = if qty != 0.0 { (cost / qty).round() } else { cost };
        {
            let o = a.as_object_mut().unwrap();
            o.insert("status_label".into(), json!(lbl(STATUS, &st)));
            o.insert("unit_price".into(), json!(up));
        }
        let did = i_of(&a, "department_id");
        let key = did.unwrap_or(0);
        let idx = match groups.iter().position(|(k, _)| *k == key) {
            Some(i) => i,
            None => {
                let mut m = Map::new();
                m.insert("department_id".into(), json!(did));
                let dn = s_of(&a, "department_name");
                m.insert("department_name".into(), json!(if dn.is_empty() { "Kho / chưa giao phòng".to_string() } else { dn }));
                m.insert("items".into(), json!([]));
                m.insert("quantity".into(), json!(0.0));
                m.insert("value".into(), json!(0.0));
                groups.push((key, m));
                groups.len() - 1
            }
        };
        let g = &mut groups[idx].1;
        g["items"].as_array_mut().unwrap().push(a);
        let (q0, v0) = (g["quantity"].as_f64().unwrap_or(0.0), g["value"].as_f64().unwrap_or(0.0));
        g.insert("quantity".into(), json!(q0 + qty));
        g.insert("value".into(), json!(v0 + cost));
    }
    let list: Vec<Value> = groups.into_iter().map(|(_, m)| Value::Object(m)).collect();
    let totals = json!({ "quantity": list.iter().map(|g| f_of(g, "quantity")).sum::<f64>(), "value": list.iter().map(|g| f_of(g, "value")).sum::<f64>(), "count": n });
    ok(json!({ "groups": list, "totals": totals }))
}
async fn tools(axum::extract::State(st): axum::extract::State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q, req: axum::extract::Request) -> Response {
    guard!("tools", st, svc, u, q, req, tools_inner(&svc, &u, &q))
}

// ── tăng / giảm ──────────────────────────────────────────────────────────────────────────────
fn is_date(s: &str) -> bool {
    s.len() == 10 && s.char_indices().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() })
}
async fn movements_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let sc = need_report(svc, u).await?;
    let y = cur_year();
    let from = q.get("from").filter(|s| is_date(s)).cloned().unwrap_or(format!("{y}-01-01"));
    let to = q.get("to").filter(|s| is_date(s)).cloned().unwrap_or(today_str());
    if from > to {
        return Err(into_resp(bad("Từ ngày phải trước đến ngày")));
    }
    let mut qb = base_query();
    push_scope(&mut qb, &sc, q);
    qb.push(" AND ").push(INC_DATE).push(" BETWEEN ").push_bind(from.clone()).push(" AND ").push_bind(to.clone());
    qb.push(format!(" ORDER BY {INC_DATE}, a.code"));
    let mut inc = fetch(svc, qb).await?;
    let mut qb = base_query();
    push_scope(&mut qb, &sc, q);
    qb.push(" AND a.decrease_date BETWEEN ").push_bind(from.clone()).push(" AND ").push_bind(to.clone()).push(" ORDER BY a.decrease_date, a.code");
    let mut dec = fetch(svc, qb).await?;
    let closed = closed_map(svc).await;
    let rule = rule_of(svc).await;
    let empty = HashMap::new();
    for a in dec.iter_mut() {
        let yr: i64 = s_of(a, "decrease_date").get(..4).and_then(|x| x.parse().ok()).unwrap_or(0);
        let v = crate::assets::schedule(&fin_of(a, None), yr, closed.get(&i_of(a, "id").unwrap_or(0)).unwrap_or(&empty), &rule);
        let rv: Option<Value> = sqlx::query("SELECT m.recovery_value FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.type = 'dispose' AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 1")
            .bind(i_of(a, "id")).fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r)["recovery_value"].clone());
        let o = a.as_object_mut().unwrap();
        o.insert("accumulated".into(), json!(v.accumulated));
        o.insert("remaining".into(), json!(v.remaining));
        o.insert("recovery_value".into(), rv.unwrap_or(Value::Null));
    }
    for a in inc.iter_mut() {
        let d = ["in_use_date", "purchase_date"].iter().find_map(|k| a[*k].as_str().filter(|s| !s.is_empty()).map(String::from)).unwrap_or_else(|| s_of(a, "created_at").chars().take(10).collect());
        let k = lbl(KIND, &s_of(a, "kind"));
        let o = a.as_object_mut().unwrap();
        o.insert("increase_date".into(), json!(d));
        o.insert("kind_label".into(), json!(k));
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT m.type, COUNT(*) AS count, SUM((SELECT COUNT(*) FROM ast_move_items i WHERE i.move_id = m.id)) AS assets, SUM(COALESCE(m.cost, 0)) AS cost FROM ast_moves m WHERE m.deleted_at IS NULL AND m.move_date BETWEEN ");
    qb.push_bind(from.clone()).push(" AND ").push_bind(to.clone()).push(" AND m.status NOT IN ('cancelled','rejected')");
    if !sc.all {
        qb.push(" AND EXISTS (SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id AND (a.department_id IN (");
        let mut s = qb.separated(", ");
        for d in &sc.dept_ids { s.push_bind(*d); }
        qb.push(") OR i.from_dept_id IN (");
        let mut s = qb.separated(", ");
        for d in &sc.dept_ids { s.push_bind(*d); }
        qb.push(")))");
    }
    qb.push(" GROUP BY m.type");
    let mut moves: Vec<Value> = qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?.iter().map(row_json).collect();
    for m in moves.iter_mut() {
        let l = lbl(MOVE_TYPE, &s_of(m, "type"));
        m.as_object_mut().unwrap().insert("label".into(), json!(l));
    }
    let sum = |l: &[Value], k: &str| l.iter().map(|a| f_of(a, k)).sum::<f64>();
    ok(json!({
        "from": from, "to": to, "increases": inc, "decreases": dec, "moves": moves,
        "totals": { "inc_count": inc.len(), "inc_cost": sum(&inc, "original_cost"), "dec_count": dec.len(), "dec_cost": sum(&dec, "original_cost"), "dec_remaining": sum(&dec, "remaining"), "dec_recovery": sum(&dec, "recovery_value") },
    }))
}
async fn movements(axum::extract::State(st): axum::extract::State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q, req: axum::extract::Request) -> Response {
    guard!("movements", st, svc, u, q, req, movements_inner(&svc, &u, &q))
}

// ── hao mòn năm ──────────────────────────────────────────────────────────────────────────────
async fn dep_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let sc = need_report(svc, u).await?;
    let year = year_of(q)?;
    let mut qb = base_query();
    push_scope(&mut qb, &sc, q);
    qb.push(" AND ").push(INC_DATE).push(" <= ").push_bind(format!("{year}-12-31"));
    qb.push(" AND (a.decrease_date IS NULL OR a.decrease_date >= ").push_bind(format!("{year}-01-01")).push(") ORDER BY c.sort_order, a.code");
    let all = fetch(svc, qb).await?;
    let closed = closed_map(svc).await;
    let rule = rule_of(svc).await;
    let empty = HashMap::new();
    let mut rows: Vec<Value> = vec![];
    for a in &all {
        let s = crate::assets::schedule(&fin_of(a, None), year, closed.get(&i_of(a, "id").unwrap_or(0)).unwrap_or(&empty), &rule);
        let row = s.rows.iter().find(|x| x.year == year);
        if row.is_none() && !(s.rate > 0.0) { continue; }
        let in_use = a["in_use_date"].as_str().filter(|s| !s.is_empty()).or(a["purchase_date"].as_str()).map(String::from);
        rows.push(json!({
            "id": a["id"], "code": a["code"], "name": a["name"], "category_name": a["category_name"], "department_name": a["department_name"], "kind": a["kind"],
            "in_use_date": in_use, "original_cost": a["original_cost"], "rate": s.rate, "accumulated_begin": s.accumulated_begin,
            "amount": row.map_or(0.0, |r| r.amount), "accumulated": s.accumulated, "remaining": s.remaining,
            "closed": row.map_or(false, |r| r.closed), "decrease_date": a["decrease_date"],
        }));
    }
    let refs: Vec<&Value> = rows.iter().collect();
    let totals = sum_totals(&refs, &["original_cost", "accumulated_begin", "amount", "accumulated", "remaining"]);
    let run = one_of(svc, "SELECT r.*, u.full_name AS run_by_name FROM ast_depreciation_runs r LEFT JOIN users u ON u.id = r.run_by WHERE r.year = ?", &[year]).await;
    let mut out = json!({ "year": year, "items": rows, "totals": totals, "run": run, "rule": rule, "scope_all": sc.all });
    if let Some(l) = FIRST_YEAR_RULES.iter().find(|(k, _)| *k == rule) {
        out["rule_label"] = json!(l.1);
    }
    ok(out)
}
async fn depreciation(axum::extract::State(st): axum::extract::State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q, req: axum::extract::Request) -> Response {
    guard!("depreciation", st, svc, u, q, req, dep_inner(&svc, &u, &q))
}

async fn runs_list(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let sc = svc.scope_of(&u).await;
    if !(sc.all || !sc.dept_ids.is_empty()) {
        return Err(into_resp(forbidden("Bạn không có quyền thực hiện thao tác này")));
    }
    ok(Value::Array(rows_of(&svc, "SELECT r.*, u.full_name AS run_by_name FROM ast_depreciation_runs r LEFT JOIN users u ON u.id = r.run_by ORDER BY r.year DESC", &[]).await))
}

async fn dep_close(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !svc.scope_of(&u).await.manage {
        return Err(into_resp(forbidden("Chỉ người quản lý tài sản được chốt hao mòn")));
    }
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    let specs = vec![f("year", "Năm", T::I(1950, 2200), true), f("note", "note", T::S(1000), false), f("rerun", "rerun", T::B, false)];
    let d = to_map(collect(&b, &specs, false).map_err(verr)?);
    let year = d["year"].as_i64().unwrap_or(0);
    let note = d.get("note").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from);
    let rerun = d.get("rerun").and_then(|v| v.as_i64()) == Some(1);
    if year > cur_year() {
        return Err(into_resp(bad("Không chốt hao mòn cho năm chưa đến")));
    }
    let existing = one_of(&svc, "SELECT * FROM ast_depreciation_runs WHERE year = ?", &[year]).await;
    if !existing.is_null() && !rerun {
        return Err(into_resp(conflict(format!("Năm {year} đã chốt hao mòn — chọn \"Chạy lại\" để tính lại"))));
    }
    let later: Option<i64> = sqlx::query_scalar("SELECT year FROM ast_depreciation_runs WHERE year > ? ORDER BY year LIMIT 1").bind(year).fetch_optional(&svc.db).await.ok().flatten();
    if let Some(l) = later {
        return Err(into_resp(bad(format!("Đã chốt hao mòn năm {l} — mở lại năm {l} trước khi chốt lại năm {year}"))));
    }
    // ── closeYear ──
    let rule = rule_of(&svc).await;
    let assets = fetch(&svc, base_query()).await?;
    let mut closed = closed_map(&svc).await;
    for m in closed.values_mut() { m.remove(&year); }
    let t = now_str();
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("DELETE FROM ast_depreciation WHERE year = ?").bind(year).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("DELETE FROM ast_depreciation_runs WHERE year = ?").bind(year).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    let run_id: i64 = sqlx::query_scalar("INSERT INTO ast_depreciation_runs (year, rule, note, run_by, run_at) VALUES (?, ?, ?, ?, ?) RETURNING id").bind(year).bind(&rule).bind(&note).bind(u.id).bind(&t).fetch_one(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    let (mut n, mut cost, mut amount, mut acc, mut rem) = (0i64, 0.0, 0.0, 0.0, 0.0);
    let empty = HashMap::new();
    for a in &assets {
        let id = i_of(a, "id").unwrap_or(0);
        let s = crate::assets::schedule(&fin_of(a, None), year, closed.get(&id).unwrap_or(&empty), &rule);
        let Some(row) = s.rows.iter().find(|x| x.year == year) else { continue };
        sqlx::query("INSERT INTO ast_depreciation (asset_id, year, run_id, original_cost, rate, amount, accumulated, remaining, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(id).bind(year).bind(run_id).bind(a["original_cost"].as_f64()).bind(s.rate).bind(row.amount).bind(row.accumulated).bind(row.remaining).bind(&t)
            .execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
        n += 1; cost += f_of(a, "original_cost"); amount += row.amount; acc += row.accumulated; rem += row.remaining;
    }
    sqlx::query("UPDATE ast_depreciation_runs SET asset_count = ?, total_cost = ?, total_amount = ?, total_accumulated = ?, total_remaining = ? WHERE id = ?")
        .bind(n).bind(cost).bind(amount).bind(acc).bind(rem).bind(run_id).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    let out = json!({ "id": run_id, "year": year, "asset_count": n, "total_cost": cost, "total_amount": amount, "total_accumulated": acc, "total_remaining": rem });
    let money = |x: f64| crate::assets::fmt_money(Some(x));
    audit(&svc, u.id, if existing.is_null() { "asset_depreciation.close" } else { "asset_depreciation.rerun" }, "asset_depreciation", Some(run_id),
        &format!("{} hao mòn năm {year}: {n} tài sản, hao mòn năm {}", if existing.is_null() { "Chốt" } else { "Chạy lại" }, money(amount)), Some(&out)).await;
    let ids = manager_ids(&svc).await;
    for id in ids.into_iter().filter(|i| *i != u.id) {
        let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'asset', ?, ?, ?, NULL, NULL, ?, 0, ?, 0)")
            .bind(id).bind(format!("Đã chốt hao mòn tài sản cố định năm {year}"))
            .bind(format!("{n} tài sản — hao mòn năm {}, giá trị còn lại {}", money(amount), money(rem)))
            .bind(format!("/assets/reports?tab=depreciation&year={year}")).bind(u.id).bind(now_str()).execute(&svc.db).await;
    }
    ok(out)
}

async fn dep_reopen(Extension(svc): Svc, AuthUser(u): AuthUser, Path(year): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    if !svc.scope_of(&u).await.manage {
        return Err(into_resp(forbidden("Bạn không có quyền thực hiện thao tác này")));
    }
    let run = one_of(&svc, "SELECT * FROM ast_depreciation_runs WHERE year = ?", &[year]).await;
    if run.is_null() {
        return Err(into_resp(bad("Năm này chưa chốt hao mòn")));
    }
    let later: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_depreciation_runs WHERE year > ?").bind(year).fetch_one(&svc.db).await.unwrap_or(0);
    if later > 0 {
        return Err(into_resp(bad("Chỉ mở lại được năm chốt gần nhất")));
    }
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("DELETE FROM ast_depreciation WHERE year = ?").bind(year).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("DELETE FROM ast_depreciation_runs WHERE year = ?").bind(year).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_depreciation.reopen", "asset_depreciation", i_of(&run, "id"), &format!("Mở lại (hủy chốt) hao mòn năm {year}"), None).await;
    ok(json!({ "ok": true }))
}

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/assets/reports/summary", get(summary))
        .route("/api/assets/reports/fixed-register", get(fixed))
        .route("/api/assets/reports/tools", get(tools))
        .route("/api/assets/reports/movements", get(movements))
        .route("/api/assets/depreciation", get(depreciation))
        .route("/api/assets/depreciation/runs", get(runs_list))
        .route("/api/assets/depreciation/runs/{year}", delete(dep_reopen))
        .route("/api/assets/depreciation/close", post(dep_close))
}

/// Nhắc bảo dưỡng định kỳ (bản Rust của tác vụ `assets.maintenance` 07:45 bên Node): gửi người quản lý tài sản danh sách
/// tài sản đến hạn, mỗi hạn nhắc một lần (`maintenance_notified_for`). Trả số tài sản vừa nhắc.
pub(crate) async fn remind_maintenance(svc: &AssetService) -> usize {
    let days = settings_json(svc).await["maintenance_remind_days"].as_i64().unwrap_or(0);
    let limit = add_days(&today_str(), days);
    let rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT id, code, next_maintenance_date FROM ast_assets WHERE deleted_at IS NULL AND status IN ('in_use','unused','broken') \
         AND next_maintenance_date IS NOT NULL AND next_maintenance_date <= ? \
         AND (maintenance_notified_for IS NULL OR maintenance_notified_for <> next_maintenance_date) ORDER BY next_maintenance_date",
    )
    .bind(limit)
    .fetch_all(&svc.db)
    .await
    .unwrap_or_default();
    // Giành từng dòng trước khi báo: nếu bên kia vừa nhắc thì bỏ qua.
    let mut mine = vec![];
    for (id, code, date) in rows {
        let n = sqlx::query("UPDATE ast_assets SET maintenance_notified_for = ? WHERE id = ? AND (maintenance_notified_for IS NULL OR maintenance_notified_for <> ?)")
            .bind(&date)
            .bind(id)
            .bind(&date)
            .execute(&svc.db)
            .await
            .map_or(0, |r| r.rows_affected());
        if n == 1 {
            mine.push((code, date));
        }
    }
    if mine.is_empty() {
        return 0;
    }
    let dmy = |d: &str| d.split('-').rev().collect::<Vec<_>>().join("/");
    let mut body = mine.iter().take(5).map(|(c, d)| format!("{c} ({})", dmy(d))).collect::<Vec<_>>().join(", ");
    if mine.len() > 5 {
        body.push('…');
    }
    let title = format!("{} tài sản đến hạn bảo dưỡng định kỳ", mine.len());
    for uid in manager_ids(svc).await {
        let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'asset.maintenance', ?, ?, '/assets?maintenance_due=1', NULL, NULL, NULL, 0, ?, 0)")
            .bind(uid)
            .bind(&title)
            .bind(&body)
            .bind(now_str())
            .execute(&svc.db)
            .await;
    }
    mine.len()
}
