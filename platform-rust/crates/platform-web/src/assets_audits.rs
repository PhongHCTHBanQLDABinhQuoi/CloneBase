//! assets — kiểm kê tài sản (đợt kiểm kê, quét mã, đánh dấu, mục thừa, chốt/mở lại/xóa đợt).
//! Port từ Node `routes-audits.js`. Xuất CSV (`format=`) chuyển Node.

use crate::assets::{AssetService, ON_BOOK};
use crate::assets_http::*;
use crate::assets_moves::{dept_name, fin_of, get_asset, gi, gs, i_of, ins, lbl, loc_name, manager_ids, mp, name_of, one_of_sql, setting_str, upd};
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;

fn parse_ids(s: &Value) -> Vec<i64> {
    s.as_str().and_then(|t| serde_json::from_str::<Vec<Value>>(t).ok()).map(|v| v.iter().filter_map(|x| x.as_i64()).filter(|n| *n != 0).collect()).unwrap_or_default()
}
async fn members(svc: &AssetService, aid: i64) -> Vec<i64> {
    rows_of(svc, "SELECT user_id FROM ast_audit_members WHERE audit_id = ?", &[aid]).await.iter().filter_map(|r| i_of(r, "user_id")).collect()
}

/// Vai trò của người dùng trong đợt: manage | team | view | None.
async fn audit_role(svc: &AssetService, u: &platform_core::User, au: &Value) -> Option<&'static str> {
    let sc = svc.scope_of(u).await;
    if sc.manage {
        return Some("manage");
    }
    if i_of(au, "leader_id") == Some(u.id) || members(svc, i_of(au, "id").unwrap_or(0)).await.contains(&u.id) {
        return Some("team");
    }
    if sc.all { Some("view") } else { None }
}
async fn load_audit(svc: &AssetService, u: &platform_core::User, id: i64) -> Result<(Value, &'static str), Response> {
    let au = one_of(svc, "SELECT * FROM ast_audits WHERE id = ? AND deleted_at IS NULL", &[id]).await;
    if au.is_null() {
        return Err(into_resp(not_found("Không tìm thấy đợt kiểm kê")));
    }
    let role = audit_role(svc, u, &au).await.ok_or_else(|| into_resp(forbidden("Bạn không thuộc tổ kiểm kê của đợt này")))?;
    Ok((au, role))
}
fn can_work(role: &str) -> bool {
    role == "manage" || role == "team"
}
/// Được CHỐT đợt kiểm kê: người quản lý tài sản HOẶC tổ trưởng của chính đợt đó.
/// Dùng chung cho tuyến `audit_close` (chặn thật) và cờ `perm.close` của chi tiết đợt,
/// để cờ hiển thị không bao giờ lệch với luật đang áp dụng. Luật "đợt còn mở" do `need_open` giữ.
fn may_close(role: &str, leader_id: Option<i64>, me: i64) -> bool {
    role == "manage" || leader_id == Some(me)
}
fn need_open(au: &Value) -> Result<(), Response> {
    if s_of(au, "status") != "open" { Err(into_resp(bad("Đợt kiểm kê đã chốt"))) } else { Ok(()) }
}
fn denied() -> Response {
    into_resp(forbidden("Bạn không có quyền thực hiện thao tác này"))
}

async fn notify_audit(svc: &AssetService, au: &Value, ids: &[i64], title: &str, body: Option<&str>, actor: i64) {
    let mut seen: Vec<i64> = vec![];
    for id in ids.iter().copied().filter(|i| *i != 0 && *i != actor) {
        if seen.contains(&id) {
            continue;
        }
        seen.push(id);
        let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'asset', ?, ?, ?, 'asset_audit', ?, ?, 0, ?, 0)")
            .bind(id)
            .bind(format!("{title}: {}", s_of(au, "name")).chars().take(300).collect::<String>())
            .bind(body.map(|b| b.chars().take(1000).collect::<String>()))
            .bind(format!("/assets/audits/{}", i_of(au, "id").unwrap_or(0)))
            .bind(i_of(au, "id"))
            .bind(actor)
            .bind(now_str())
            .execute(&svc.db)
            .await;
    }
}

async fn hist_a(c: &mut sqlx::SqliteConnection, asset_id: i64, uid: i64, action: &str, text: &str, audit_id: i64) -> Result<(), Response> {
    sqlx::query("INSERT INTO ast_history (asset_id, user_id, action, text, move_id, audit_id, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)")
        .bind(asset_id).bind(uid).bind(action).bind(text.chars().take(1000).collect::<String>()).bind(audit_id).bind(now_str())
        .execute(c).await.map_err(|e| into_resp(db_err(e)))?;
    Ok(())
}

async fn stats(svc: &AssetService, aid: i64) -> Value {
    let items = rows_of(svc, "SELECT result, book_qty, counted_qty, book_cost, book_remaining, in_scope, asset_id FROM ast_audit_items WHERE audit_id = ?", &[aid]).await;
    let mut s: HashMap<&str, f64> = HashMap::new();
    let mut add = |k: &'static str, v: f64| *s.entry(k).or_insert(0.0) += v;
    for k in ["total", "checked", "pending", "found", "missing", "broken", "surplus", "book_qty", "book_cost", "book_remaining", "actual_qty", "missing_qty", "missing_cost", "missing_remaining", "surplus_qty", "surplus_cost", "broken_cost", "diff_qty"] {
        add(k, 0.0);
    }
    let f = |it: &Value, k: &str| it.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0);
    for it in &items {
        let result = s_of(it, "result");
        let in_scope = i_of(it, "in_scope").unwrap_or(0) != 0;
        let (bq, bc, br) = (f(it, "book_qty"), f(it, "book_cost"), f(it, "book_remaining"));
        if in_scope {
            add("total", 1.0);
            add("book_qty", bq);
            add("book_cost", bc);
            add("book_remaining", br);
        }
        let key: &'static str = match result.as_str() { "found" => "found", "missing" => "missing", "broken" => "broken", "surplus" => "surplus", _ => "pending" };
        add(key, 1.0);
        if result != "pending" {
            add("checked", 1.0);
        }
        let cq = it.get("counted_qty").and_then(|v| v.as_f64());
        let counted = cq.unwrap_or(match result.as_str() { "found" | "broken" => bq, "surplus" => 1.0, _ => 0.0 });
        if matches!(result.as_str(), "found" | "broken" | "surplus") {
            add("actual_qty", counted);
        }
        if result == "missing" {
            add("missing_qty", bq);
            add("missing_cost", bc);
            add("missing_remaining", br);
        }
        if result == "surplus" {
            add("surplus_qty", counted);
            add("surplus_cost", bc);
        }
        if result == "broken" {
            add("broken_cost", bc);
        }
        if matches!(result.as_str(), "found" | "broken") && in_scope {
            if let Some(c) = cq {
                let d = c - bq;
                if d < 0.0 { add("missing_qty", -d); } else if d > 0.0 { add("surplus_qty", d); }
            }
        }
    }
    let diff = s["actual_qty"] - s["book_qty"];
    s.insert("diff_qty", diff);
    let mut m = Map::new();
    for (k, v) in s {
        m.insert(k.to_string(), if v.fract() == 0.0 { json!(v as i64) } else { json!(v) });
    }
    Value::Object(m)
}

async fn audits_list(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let sc = svc.scope_of(&u).await;
    let rows = rows_of(&svc, "SELECT au.*, u.full_name AS leader_name, cu.full_name AS created_by_name, \
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.in_scope = 1) AS item_count, \
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result <> 'pending') AS checked_count, \
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result = 'missing') AS missing_count, \
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result = 'surplus') AS surplus_count, \
        (SELECT COUNT(*) FROM ast_audit_items it WHERE it.audit_id = au.id AND it.result = 'broken') AS broken_count \
      FROM ast_audits au LEFT JOIN users u ON u.id = au.leader_id LEFT JOIN users cu ON cu.id = au.created_by \
      WHERE au.deleted_at IS NULL ORDER BY au.id DESC", &[]).await;
    let mut out = vec![];
    for au in rows {
        if sc.all || i_of(&au, "leader_id") == Some(u.id) || i_of(&au, "created_by") == Some(u.id) || members(&svc, i_of(&au, "id").unwrap_or(0)).await.contains(&u.id) {
            out.push(au);
        }
    }
    ok(Value::Array(out))
}

fn int_arr(b: &Value, k: &str) -> Option<Vec<i64>> {
    b.get(k).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).collect())
}

async fn audit_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !svc.scope_of(&u).await.manage {
        return Err(into_resp(forbidden("Chỉ người quản lý tài sản được tạo đợt kiểm kê")));
    }
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    let specs = vec![
        f("name", "Tên đợt kiểm kê", T::S(300), true), f("audit_date", "Ngày kiểm kê", T::D, false),
        f("kind", "kind", T::E(&["", "fixed", "tool"]), false), f("leader_id", "leader_id", T::I(i64::MIN, i64::MAX), false),
        f("note", "note", T::S(2000), false),
    ];
    let data = to_map(collect(&b, &specs, false).map_err(verr)?);
    let (dept_ids, cat_ids, loc_ids, team_ids) = (int_arr(&b, "dept_ids").unwrap_or_default(), int_arr(&b, "category_ids").unwrap_or_default(), int_arr(&b, "location_ids").unwrap_or_default(), int_arr(&b, "team_ids").unwrap_or_default());
    let date = gs(&data, "audit_date").unwrap_or(today_str());
    let kind = gs(&data, "kind");
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("{ASSET_SELECT} WHERE a.deleted_at IS NULL AND a.status IN ("));
    let mut sp = qb.separated(", ");
    for s in ON_BOOK { sp.push_bind(*s); }
    qb.push(")");
    for (col, ids) in [("a.department_id", &dept_ids), ("a.category_id", &cat_ids), ("a.location_id", &loc_ids)] {
        if !ids.is_empty() {
            qb.push(format!(" AND {col} IN ("));
            let mut sp = qb.separated(", ");
            for i in ids { sp.push_bind(*i); }
            qb.push(")");
        }
    }
    if let Some(k) = &kind { qb.push(" AND a.kind = ").push_bind(k.clone()); }
    qb.push(" ORDER BY d.name, a.code");
    let assets: Vec<Value> = qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?.iter().map(row_json).collect();
    if assets.is_empty() {
        return Err(into_resp(bad("Không có tài sản nào trong phạm vi đã chọn")));
    }
    let year: i64 = date.get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let cfg = settings_json(&svc).await;
    let rule = cfg["first_year_rule"].as_str().unwrap_or("full").to_string();
    let mut closed: HashMap<i64, HashMap<i64, (f64, f64)>> = HashMap::new();
    for r in rows_of(&svc, "SELECT asset_id, year, amount, accumulated FROM ast_depreciation", &[]).await {
        closed.entry(i_of(&r, "asset_id").unwrap_or(0)).or_default().insert(i_of(&r, "year").unwrap_or(0), (r["amount"].as_f64().unwrap_or(0.0), r["accumulated"].as_f64().unwrap_or(0.0)));
    }
    let empty = HashMap::new();
    let seq = svc.next_seq(&format!("audit|{year_s}", year_s = date.get(..4).unwrap_or("0000"))).await.map_err(|e| into_resp(db_err(e)))?;
    let code = format!("KK-{}-{seq:02}", date.get(..4).unwrap_or("0000"));
    let leader = gi(&data, "leader_id").unwrap_or(u.id);
    let now = now_str();
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    let aid = ins(&mut tx, "ast_audits", &mp(vec![
        ("code", json!(code)), ("name", data["name"].clone()), ("audit_date", json!(date)),
        ("scope_dept_ids", json!(serde_json::to_string(&dept_ids).unwrap())), ("scope_category_ids", json!(serde_json::to_string(&cat_ids).unwrap())),
        ("scope_location_ids", json!(serde_json::to_string(&loc_ids).unwrap())), ("scope_kind", json!(kind)),
        ("leader_id", json!(leader)), ("status", json!("open")), ("note", json!(gs(&data, "note"))),
        ("created_by", json!(u.id)), ("created_at", json!(now)), ("updated_at", json!(now)),
    ])).await?;
    let mut team: Vec<i64> = vec![];
    for t in team_ids.iter().copied().chain(std::iter::once(leader)) {
        if !team.contains(&t) { team.push(t); }
    }
    for t in &team {
        sqlx::query("INSERT OR IGNORE INTO ast_audit_members (audit_id, user_id) VALUES (?, ?)").bind(aid).bind(*t).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    }
    for a in &assets {
        let aid_a = i_of(a, "id").unwrap_or(0);
        let v = crate::assets::schedule(&fin_of(a, None), year, closed.get(&aid_a).unwrap_or(&empty), &rule);
        ins(&mut tx, "ast_audit_items", &mp(vec![
            ("audit_id", json!(aid)), ("asset_id", json!(aid_a)), ("book_qty", json!(a["quantity"].as_i64().filter(|q| *q != 0).unwrap_or(1))),
            ("book_cost", json!(a["original_cost"].as_f64().unwrap_or(0.0))), ("book_remaining", json!(v.remaining)),
            ("book_status", a["status"].clone()), ("book_dept_id", a["department_id"].clone()), ("book_holder_id", a["holder_id"].clone()),
            ("book_location_id", a["location_id"].clone()), ("result", json!("pending")), ("in_scope", json!(1)),
        ])).await?;
    }
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    let au = one_of(&svc, "SELECT * FROM ast_audits WHERE id = ?", &[aid]).await;
    let dvn = date.split('-').rev().collect::<Vec<_>>().join("/");
    notify_audit(&svc, &au, &members(&svc, aid).await, "Bạn được phân công trong tổ kiểm kê tài sản", Some(&format!("{} tài sản cần kiểm — ngày {dvn}", assets.len())), u.id).await;
    audit(&svc, u.id, "asset_audit.create", "asset_audit", Some(aid), &format!("Tạo đợt kiểm kê {} – {} ({} tài sản)", s_of(&au, "code"), s_of(&au, "name"), assets.len()), Some(&b)).await;
    ok(json!({ "id": aid, "code": au["code"], "count": assets.len() }))
}

async fn audit_detail(
    axum::extract::State(st): axum::extract::State<crate::AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(aid): Path<i64>,
    Query(q): Query<HashMap<String, String>>,
    req: axum::extract::Request,
) -> Response {
    if q.get("format").is_some() {
        return crate::proxy::proxy_handler(axum::extract::State(st), req).await;
    }
    match audit_detail_inner(&svc, &u, aid).await {
        Ok(r) | Err(r) => r,
    }
}
async fn audit_detail_inner(svc: &AssetService, u: &platform_core::User, aid: i64) -> Out {
    let (mut au, role) = load_audit(svc, u, aid).await?;
    let leader = name_of(svc, i_of(&au, "leader_id")).await;
    let team = members(svc, aid).await;
    let mut depts = vec![];
    for id in parse_ids(&au["scope_dept_ids"]) { depts.push(dept_name(svc, Some(id)).await); }
    let mut cats = vec![];
    for id in parse_ids(&au["scope_category_ids"]) {
        let n = sqlx::query_scalar::<_, String>("SELECT name FROM ast_categories WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&svc.db).await.ok().flatten();
        cats.push(n.unwrap_or(format!("#{id}")));
    }
    let mut locs = vec![];
    for id in parse_ids(&au["scope_location_ids"]) { locs.push(loc_name(svc, Some(id)).await); }
    let kind = au["scope_kind"].as_str().filter(|s| !s.is_empty()).map(|k| lbl(KIND, k));
    let mut items = rows_of(svc, "SELECT it.*, a.code, a.name, a.spec, a.serial_no, a.unit, a.kind, c.name AS category_name, d.name AS book_dept_name, u.full_name AS book_holder_name, l.name AS book_location_name, cu.full_name AS checked_by_name FROM ast_audit_items it LEFT JOIN ast_assets a ON a.id = it.asset_id LEFT JOIN ast_categories c ON c.id = a.category_id LEFT JOIN departments d ON d.id = it.book_dept_id LEFT JOIN users u ON u.id = it.book_holder_id LEFT JOIN ast_locations l ON l.id = it.book_location_id LEFT JOIN users cu ON cu.id = it.checked_by WHERE it.audit_id = ? ORDER BY it.in_scope DESC, d.name, a.code, it.id", &[aid]).await;
    for it in items.iter_mut() {
        let (r, bs) = (s_of(it, "result"), s_of(it, "book_status"));
        let o = it.as_object_mut().unwrap();
        o.insert("result_label".into(), json!(lbl(AUDIT_RESULT, &r)));
        o.insert("book_status_label".into(), json!(lbl(STATUS, &bs)));
    }
    let cfg = settings_json(svc).await;
    let org = json!({ "name": setting_str(svc, "org.name").await, "parent": setting_str(svc, "org.parent").await, "place": cfg["place_name"] });
    let st = stats(svc, aid).await;
    let open = s_of(&au, "status") == "open";
    // `close`: bày đúng luật của `audit_close` — cờ hiển thị, tuyến chốt vẫn kiểm lại y hệt.
    let can_close = may_close(role, i_of(&au, "leader_id"), u.id) && open;
    let o = au.as_object_mut().unwrap();
    o.insert("role".into(), json!(role));
    o.insert("leader_name".into(), json!(leader));
    o.insert("team".into(), json!(team));
    o.insert("scope".into(), json!({ "depts": depts, "categories": cats, "locations": locs, "kind": kind }));
    o.insert("items".into(), Value::Array(items));
    o.insert("stats".into(), st);
    o.insert("org".into(), org);
    o.insert("perm".into(), json!({ "work": can_work(role) && open, "manage": role == "manage", "close": can_close }));
    ok(au)
}

async fn audit_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if role != "manage" {
        return Err(denied());
    }
    need_open(&au)?;
    let f = |name: &'static str, label: &'static str, t: T| F { name, label, t, required: false };
    let specs = vec![
        f("name", "name", T::S(300)), f("audit_date", "audit_date", T::D), f("leader_id", "leader_id", T::I(i64::MIN, i64::MAX)),
        f("note", "note", T::S(2000)), f("conclusion", "conclusion", T::S(5000)),
    ];
    let data = to_map(collect(&b, &specs, true).map_err(verr)?);
    let team_ids = int_arr(&b, "team_ids");
    let before = members(&svc, aid).await;
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    let mut set = data.clone();
    set.insert("updated_at".into(), json!(now_str()));
    upd(&mut tx, "ast_audits", aid, &set).await?;
    if let Some(ids) = team_ids {
        sqlx::query("DELETE FROM ast_audit_members WHERE audit_id = ?").bind(aid).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
        let leader = gi(&data, "leader_id").or(i_of(&au, "leader_id"));
        let mut all: Vec<i64> = vec![];
        for t in ids.into_iter().chain(leader) {
            if !all.contains(&t) { all.push(t); }
        }
        for t in all {
            sqlx::query("INSERT OR IGNORE INTO ast_audit_members (audit_id, user_id) VALUES (?, ?)").bind(aid).bind(t).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
        }
    }
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    let added: Vec<i64> = members(&svc, aid).await.into_iter().filter(|x| !before.contains(x)).collect();
    if !added.is_empty() {
        notify_audit(&svc, &au, &added, "Bạn được phân công trong tổ kiểm kê tài sản", None, u.id).await;
    }
    audit(&svc, u.id, "asset_audit.update", "asset_audit", Some(aid), &format!("Cập nhật đợt kiểm kê {}", s_of(&au, "code")), Some(&Value::Object(data))).await;
    ok(json!({ "ok": true }))
}

/// Đánh dấu một mục kiểm kê.
async fn mark_item(svc: &AssetService, uid: i64, it: &Value, result: &str, counted: Option<i64>, note: Option<Option<String>>) -> Result<(), Response> {
    if !AUDIT_RESULT.iter().any(|(k, _)| *k == result) {
        return Err(into_resp(bad("Kết quả không hợp lệ")));
    }
    let in_scope = i_of(it, "in_scope").unwrap_or(0) != 0;
    if result == "surplus" && in_scope {
        return Err(into_resp(bad("Tài sản trong danh sách cần kiểm không đánh dấu \"Thừa\" — dùng \"Có\" và nhập số lượng thực tế")));
    }
    if result != "surplus" && !in_scope {
        return Err(into_resp(bad("Mục thừa chỉ có kết quả \"Thừa\"")));
    }
    let counted_v = if result == "pending" {
        Value::Null
    } else {
        match counted {
            Some(c) => json!(c),
            None if result == "missing" => json!(0),
            None => match it.get("counted_qty").filter(|v| !v.is_null()) {
                Some(v) => v.clone(),
                None => if in_scope { it["book_qty"].clone() } else { json!(1) },
            },
        }
    };
    let note_v = match note { Some(n) => json!(n), None => it["note"].clone() };
    let m = mp(vec![
        ("result", json!(result)), ("counted_qty", counted_v), ("note", note_v),
        ("checked_by", if result == "pending" { Value::Null } else { json!(uid) }),
        ("checked_at", if result == "pending" { Value::Null } else { json!(now_str()) }),
    ]);
    let mut conn = svc.db.acquire().await.map_err(|e| into_resp(db_err(e)))?;
    upd(&mut conn, "ast_audit_items", i_of(it, "id").unwrap_or(0), &m).await
}
fn note_arg(d: &Map<String, Value>) -> Option<Option<String>> {
    d.get("note").map(|v| v.as_str().map(String::from))
}

async fn audit_scan(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if !can_work(role) {
        return Err(denied());
    }
    need_open(&au)?;
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    let specs = vec![
        f("code", "Mã tài sản", T::S(500), true), f("result", "result", T::E(&["found", "broken"]), false),
        f("counted_qty", "counted_qty", T::I(0, i64::MAX), false), f("note", "note", T::S(1000), false),
    ];
    let data = to_map(collect(&b, &specs, false).map_err(verr)?);
    use crate::assets::{parse_code_input, CodeInput};
    let (a, shown) = match parse_code_input(&gs(&data, "code").unwrap_or_default()) {
        CodeInput::Id(i) => (get_asset(&svc, i).await, i.to_string()),
        CodeInput::Code(c) => (sqlx::query("SELECT * FROM ast_assets WHERE upper(code) = upper(?) AND deleted_at IS NULL").bind(c.clone()).fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r)), c),
        CodeInput::Empty => (sqlx::query("SELECT * FROM ast_assets WHERE upper(code) = upper('') AND deleted_at IS NULL").fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r)), String::new()),
    };
    let a = a.ok_or_else(|| into_resp(not_found(&format!("Không tìm thấy tài sản có mã \"{shown}\" trên sổ — nếu là tài sản thừa chưa có trên sổ, dùng \"Thêm tài sản thừa\""))))?;
    let asset_id = i_of(&a, "id").unwrap_or(0);
    let existing = one_of(&svc, "SELECT * FROM ast_audit_items WHERE audit_id = ? AND asset_id = ?", &[aid, asset_id]).await;
    let counted = data.get("counted_qty").and_then(|v| v.as_i64());
    let state;
    let item_id;
    if !existing.is_null() && i_of(&existing, "in_scope").unwrap_or(0) != 0 {
        state = if s_of(&existing, "result") == "pending" { "checked" } else { "already" };
        mark_item(&svc, u.id, &existing, &gs(&data, "result").unwrap_or("found".into()), counted, note_arg(&data)).await?;
        item_id = i_of(&existing, "id").unwrap_or(0);
    } else if !existing.is_null() {
        state = "already_surplus";
        item_id = i_of(&existing, "id").unwrap_or(0);
    } else {
        let year: i64 = au["audit_date"].as_str().unwrap_or(&today_str()).get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
        let full = sqlx::query(sqlx::AssertSqlSafe(format!("{ASSET_SELECT} WHERE a.id = ?"))).bind(asset_id).fetch_one(&svc.db).await.map(|r| row_json(&r)).map_err(|e| into_resp(db_err(e)))?;
        let cfg = settings_json(&svc).await;
        let rule = cfg["first_year_rule"].as_str().unwrap_or("full").to_string();
        let mut closed: HashMap<i64, (f64, f64)> = HashMap::new();
        for r in rows_of(&svc, "SELECT year, amount, accumulated FROM ast_depreciation WHERE asset_id = ?", &[asset_id]).await {
            closed.insert(i_of(&r, "year").unwrap_or(0), (r["amount"].as_f64().unwrap_or(0.0), r["accumulated"].as_f64().unwrap_or(0.0)));
        }
        let v = crate::assets::schedule(&fin_of(&full, None), year, &closed, &rule);
        let status = s_of(&a, "status");
        let dn = match i_of(&a, "department_id") { Some(d) => format!(", {}", dept_name(&svc, Some(d)).await), None => String::new() };
        let default_note = format!("Ngoài phạm vi đợt kiểm kê ({}{dn})", { let l = lbl(STATUS, &status); if l.is_empty() { status.clone() } else { l } });
        let mut conn = svc.db.acquire().await.map_err(|e| into_resp(db_err(e)))?;
        item_id = ins(&mut conn, "ast_audit_items", &mp(vec![
            ("audit_id", json!(aid)), ("asset_id", json!(asset_id)), ("book_qty", json!(0)),
            ("counted_qty", json!(counted.or(a["quantity"].as_i64()).unwrap_or(1))), ("book_cost", a["original_cost"].clone()), ("book_remaining", json!(v.remaining)),
            ("book_status", a["status"].clone()), ("book_dept_id", a["department_id"].clone()), ("book_holder_id", a["holder_id"].clone()), ("book_location_id", a["location_id"].clone()),
            ("result", json!("surplus")), ("in_scope", json!(0)), ("note", json!(gs(&data, "note").unwrap_or(default_note))),
            ("checked_by", json!(u.id)), ("checked_at", json!(now_str())),
        ])).await?;
        state = "surplus_added";
    }
    let mut item = one_of(&svc, "SELECT * FROM ast_audit_items WHERE id = ?", &[item_id]).await;
    let rl = lbl(AUDIT_RESULT, &s_of(&item, "result"));
    item.as_object_mut().unwrap().insert("result_label".into(), json!(rl));
    ok(json!({ "state": state, "asset": { "id": a["id"], "code": a["code"], "name": a["name"] }, "item": item, "stats": stats(&svc, aid).await }))
}

async fn load_item(svc: &AssetService, aid: i64, iid: i64) -> Option<Value> {
    let it = one_of(svc, "SELECT * FROM ast_audit_items WHERE id = ? AND audit_id = ?", &[iid, aid]).await;
    if it.is_null() { None } else { Some(it) }
}

async fn item_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path((aid, iid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if !can_work(role) {
        return Err(denied());
    }
    need_open(&au)?;
    let it = load_item(&svc, aid, iid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy mục kiểm kê")))?;
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    let specs = vec![
        f("result", "Kết quả", T::E(&["pending", "found", "missing", "broken", "surplus"]), true), f("counted_qty", "counted_qty", T::I(0, i64::MAX), false),
        f("note", "note", T::S(1000), false), f("surplus_name", "surplus_name", T::S(300), false),
    ];
    let data = to_map(collect(&b, &specs, false).map_err(verr)?);
    mark_item(&svc, u.id, &it, &gs(&data, "result").unwrap_or_default(), data.get("counted_qty").and_then(|v| v.as_i64()), note_arg(&data)).await?;
    if let Some(n) = data.get("surplus_name") {
        if it["asset_id"].is_null() {
            let mut conn = svc.db.acquire().await.map_err(|e| into_resp(db_err(e)))?;
            upd(&mut conn, "ast_audit_items", iid, &mp(vec![("surplus_name", n.clone())])).await?;
        }
    }
    ok(json!({ "ok": true, "stats": stats(&svc, aid).await }))
}

async fn surplus_add(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if !can_work(role) {
        return Err(denied());
    }
    need_open(&au)?;
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    let specs = vec![
        f("name", "Tên tài sản thừa", T::S(300), true), f("quantity", "quantity", T::I(1, 100000), false),
        f("value", "value", T::I(0, i64::MAX), false), f("note", "note", T::S(1000), false),
    ];
    let data = to_map(collect(&b, &specs, false).map_err(verr)?);
    let qty = data.get("quantity").and_then(|v| v.as_i64()).filter(|n| *n != 0).unwrap_or(1);
    let val = data.get("value").and_then(|v| v.as_i64()).unwrap_or(0);
    let mut conn = svc.db.acquire().await.map_err(|e| into_resp(db_err(e)))?;
    let id = ins(&mut conn, "ast_audit_items", &mp(vec![
        ("audit_id", json!(aid)), ("asset_id", Value::Null), ("book_qty", json!(0)), ("counted_qty", json!(qty)), ("book_cost", json!(val)), ("book_remaining", json!(val)),
        ("result", json!("surplus")), ("in_scope", json!(0)), ("surplus_name", data["name"].clone()),
        ("note", json!(gs(&data, "note").unwrap_or("Chưa có trên sổ tài sản".into()))), ("checked_by", json!(u.id)), ("checked_at", json!(now_str())),
    ])).await?;
    drop(conn);
    audit(&svc, u.id, "asset_audit.surplus", "asset_audit", Some(aid), &format!("Kiểm kê {}: ghi nhận tài sản thừa \"{}\"", s_of(&au, "code"), s_of(&Value::Object(data), "name")), None).await;
    ok(json!({ "id": id, "stats": stats(&svc, aid).await }))
}

async fn item_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path((aid, iid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if !can_work(role) {
        return Err(denied());
    }
    need_open(&au)?;
    let it = load_item(&svc, aid, iid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy dữ liệu")))?;
    if i_of(&it, "in_scope").unwrap_or(0) != 0 {
        return Err(into_resp(bad("Chỉ xóa được mục thừa ghi nhận thêm")));
    }
    sqlx::query("DELETE FROM ast_audit_items WHERE id = ?").bind(iid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    ok(json!({ "ok": true, "stats": stats(&svc, aid).await }))
}

async fn audit_close(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if !may_close(role, i_of(&au, "leader_id"), u.id) {
        return Err(into_resp(forbidden("Chỉ tổ trưởng kiểm kê hoặc người quản lý tài sản được chốt đợt")));
    }
    need_open(&au)?;
    let f = |name: &'static str, label: &'static str, t: T| F { name, label, t, required: false };
    let specs = vec![f("conclusion", "conclusion", T::S(5000)), f("apply_broken", "apply_broken", T::B), f("force", "force", T::B)];
    let data = to_map(collect(&b, &specs, false).map_err(verr)?);
    let st = stats(&svc, aid).await;
    let pending = st["pending"].as_i64().unwrap_or(0);
    let truthy = |k: &str| data.get(k).and_then(|v| v.as_i64()) == Some(1);
    if pending > 0 && !truthy("force") {
        return Err((axum::http::StatusCode::BAD_REQUEST, Json(json!({ "error": format!("Còn {pending} tài sản chưa kiểm"), "details": { "pending": pending } }))).into_response());
    }
    let apply_broken = truthy("apply_broken") && svc.scope_of(&u).await.manage;
    let now = now_str();
    let code = s_of(&au, "code");
    let audit_date = au["audit_date"].as_str().map(String::from).unwrap_or(today_str());
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    let items = rows_of(&svc, "SELECT * FROM ast_audit_items WHERE audit_id = ? AND asset_id IS NOT NULL", &[aid]).await;
    for it in items {
        let Some(a) = get_asset(&svc, i_of(&it, "asset_id").unwrap_or(0)).await else { continue };
        let aid_a = i_of(&a, "id").unwrap_or(0);
        let result = s_of(&it, "result");
        if ["found", "broken", "surplus"].contains(&result.as_str()) {
            upd(&mut tx, "ast_assets", aid_a, &mp(vec![("last_audit_id", json!(aid)), ("last_audited_at", json!(audit_date))])).await?;
        }
        if result == "broken" && apply_broken && ["in_use", "unused"].contains(&s_of(&a, "status").as_str()) {
            upd(&mut tx, "ast_assets", aid_a, &mp(vec![("status", json!("broken")), ("updated_at", json!(now))])).await?;
            hist_a(&mut tx, aid_a, u.id, "audit.broken", &format!("kiểm kê {code}: ghi nhận HỎNG"), aid).await?;
        } else if result != "pending" && i_of(&it, "in_scope").unwrap_or(0) != 0 {
            let n = it["note"].as_str().filter(|s| !s.is_empty()).map(|s| format!(" ({s})")).unwrap_or_default();
            hist_a(&mut tx, aid_a, u.id, "audit", &format!("kiểm kê {code}: {}{n}", lbl(AUDIT_RESULT, &result)), aid).await?;
        }
    }
    let concl = gs(&data, "conclusion").or(au["conclusion"].as_str().filter(|s| !s.is_empty()).map(String::from));
    upd(&mut tx, "ast_audits", aid, &mp(vec![("status", json!("closed")), ("conclusion", json!(concl)), ("closed_by", json!(u.id)), ("closed_at", json!(now)), ("updated_at", json!(now))])).await?;
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    let g = |k: &str| st[k].as_i64().unwrap_or(0);
    let body = format!("Có {}, Hỏng {}, Không có {}, Thừa {}{}", g("found"), g("broken"), g("missing"), g("surplus"), if pending > 0 { format!(", chưa kiểm {pending}") } else { String::new() });
    let mut who = members(&svc, aid).await;
    who.extend(manager_ids(&svc).await);
    notify_audit(&svc, &au, &who, "Đã chốt đợt kiểm kê tài sản", Some(&body), u.id).await;
    audit(&svc, u.id, "asset_audit.close", "asset_audit", Some(aid), &format!("Chốt đợt kiểm kê {code}: {body}"), Some(&json!({ "stats": st, "apply_broken": apply_broken }))).await;
    ok(json!({ "ok": true, "stats": st }))
}

async fn audit_reopen(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if role != "manage" {
        return Err(denied());
    }
    if s_of(&au, "status") != "closed" {
        return Err(into_resp(bad("Đợt kiểm kê đang mở")));
    }
    let mut conn = svc.db.acquire().await.map_err(|e| into_resp(db_err(e)))?;
    upd(&mut conn, "ast_audits", aid, &mp(vec![("status", json!("open")), ("closed_at", Value::Null), ("closed_by", Value::Null), ("updated_at", json!(now_str()))])).await?;
    drop(conn);
    audit(&svc, u.id, "asset_audit.reopen", "asset_audit", Some(aid), &format!("Mở lại đợt kiểm kê {}", s_of(&au, "code")), None).await;
    ok(json!({ "ok": true }))
}

async fn audit_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (au, role) = load_audit(&svc, &u, aid).await?;
    if role != "manage" {
        return Err(denied());
    }
    if s_of(&au, "status") != "open" {
        return Err(into_resp(bad("Không xóa đợt kiểm kê đã chốt")));
    }
    sqlx::query("UPDATE ast_audits SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(aid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_audit.delete", "asset_audit", Some(aid), &format!("Xóa đợt kiểm kê {}", s_of(&au, "code")), None).await;
    ok(json!({ "ok": true }))
}

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/assets/audits", get(audits_list).post(audit_create))
        .route("/api/assets/audits/{aid}", get(audit_detail).put(audit_update).delete(audit_delete))
        .route("/api/assets/audits/{aid}/scan", post(audit_scan))
        .route("/api/assets/audits/{aid}/surplus", post(surplus_add))
        .route("/api/assets/audits/{aid}/items/{iid}", put(item_update).delete(item_delete))
        .route("/api/assets/audits/{aid}/close", post(audit_close))
        .route("/api/assets/audits/{aid}/reopen", post(audit_reopen))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Khớp luật của `audit_close` (Node: `routes-audits.js` → "Chỉ tổ trưởng kiểm kê hoặc người
    /// quản lý tài sản được chốt đợt"): người quản lý tài sản, hoặc tổ trưởng của chính đợt đó.
    #[test]
    fn may_close_khop_luat_chot_dot() {
        // người quản lý tài sản: chốt được mọi đợt, kể cả đợt do người khác làm tổ trưởng
        assert!(may_close("manage", Some(9), 2));
        assert!(may_close("manage", None, 2));
        // tổ trưởng của chính đợt này: chốt được
        assert!(may_close("team", Some(2), 2));
        // thành viên tổ nhưng không phải tổ trưởng: KHÔNG
        assert!(!may_close("team", Some(9), 2));
        // người chỉ được xem, và đợt không có tổ trưởng: KHÔNG
        assert!(!may_close("view", Some(9), 2));
        assert!(!may_close("team", None, 2));
    }
}
