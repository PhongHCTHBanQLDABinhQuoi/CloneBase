//! assets — biến động tài sản (biên bản cấp phát, thu hồi, điều chuyển, sửa chữa, thanh lý, báo hỏng/mất).
//! Port từ Node `routes-moves.js`. Xuất CSV (`format=`) chuyển Node.

use crate::assets::{AssetService, AssetFin, ON_BOOK};
use crate::assets_http::*;
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, ok_count, today_str, Out};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite, SqliteConnection};
use std::collections::HashMap;

const MOVE_PREFIX: &[(&str, &str)] = &[("allocate", "BG"), ("revoke", "TH"), ("transfer", "DC"), ("repair", "SC"), ("dispose", "TL"), ("report", "BH")];
const OUTCOME: &[(&str, &str)] = &[("fixed", "Đã sửa xong, sử dụng bình thường"), ("maintained", "Đã bảo dưỡng"), ("unfixable", "Không sửa được")];

const LIST_SQL: &str = "SELECT m.*, cu.full_name AS created_by_name, tu.full_name AS to_user_name, td.name AS to_dept_name, tl.name AS to_location_name, \
      fu.full_name AS from_user_name, gu.full_name AS giver_name, ru.full_name AS receiver_name, \
      (SELECT COUNT(*) FROM ast_move_items i WHERE i.move_id = m.id) AS item_count, \
      (SELECT group_concat(a.code, ', ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS asset_codes, \
      (SELECT group_concat(a.name, '; ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS asset_names \
    FROM ast_moves m LEFT JOIN users cu ON cu.id = m.created_by LEFT JOIN users tu ON tu.id = m.to_user_id \
    LEFT JOIN departments td ON td.id = m.to_dept_id LEFT JOIN ast_locations tl ON tl.id = m.to_location_id \
    LEFT JOIN users fu ON fu.id = m.from_user_id LEFT JOIN users gu ON gu.id = m.giver_id LEFT JOIN users ru ON ru.id = m.receiver_id";

pub(crate) fn gi(d: &Map<String, Value>, k: &str) -> Option<i64> {
    d.get(k).and_then(|v| v.as_i64()).filter(|n| *n != 0)
}
pub(crate) fn gs(d: &Map<String, Value>, k: &str) -> Option<String> {
    d.get(k).and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(String::from)
}
pub(crate) fn i_of(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
pub(crate) fn lbl(tbl: &[(&str, &str)], k: &str) -> String {
    tbl.iter().find(|(a, _)| *a == k).map(|(_, b)| b.to_string()).unwrap_or_default()
}
fn fmt_date_vn(s: &str) -> String {
    if s.len() >= 10 { format!("{}/{}/{}", &s[8..10], &s[5..7], &s[0..4]) } else { String::new() }
}
fn short(list: &[String]) -> String {
    if list.len() > 3 { format!("{} và {} tài sản khác", list[..3].join("; "), list.len() - 3) } else { list.join("; ") }
}

pub(crate) async fn name_of(svc: &AssetService, id: Option<i64>) -> String {
    match id {
        Some(i) => sqlx::query_scalar::<_, String>("SELECT full_name FROM users WHERE id = ?").bind(i).fetch_optional(&svc.db).await.ok().flatten().unwrap_or_default(),
        None => String::new(),
    }
}
pub(crate) async fn dept_name(svc: &AssetService, id: Option<i64>) -> String {
    match id {
        Some(i) => sqlx::query_scalar::<_, String>("SELECT name FROM departments WHERE id = ?").bind(i).fetch_optional(&svc.db).await.ok().flatten().unwrap_or_default(),
        None => String::new(),
    }
}
pub(crate) async fn loc_name(svc: &AssetService, id: Option<i64>) -> String {
    match id {
        Some(i) => sqlx::query_scalar::<_, String>("SELECT name FROM ast_locations WHERE id = ?").bind(i).fetch_optional(&svc.db).await.ok().flatten().unwrap_or_default(),
        None => String::new(),
    }
}
async fn user_dept(svc: &AssetService, uid: i64) -> Option<i64> {
    sqlx::query_scalar::<_, Option<i64>>("SELECT department_id FROM users WHERE id = ?").bind(uid).fetch_optional(&svc.db).await.ok().flatten().flatten()
}

pub(crate) fn fin_of(a: &Value, decrease_override: Option<&str>) -> AssetFin {
    AssetFin {
        id: i_of(a, "id").unwrap_or(0),
        original_cost: a.get("original_cost").and_then(|x| x.as_f64()).unwrap_or(0.0),
        rate: a.get("depreciation_rate").and_then(|x| x.as_f64()).or_else(|| a.get("cat_rate").and_then(|x| x.as_f64())).unwrap_or(0.0),
        in_use_date: a["in_use_date"].as_str().map(String::from),
        purchase_date: a["purchase_date"].as_str().map(String::from),
        decrease_date: decrease_override.map(String::from).or_else(|| a["decrease_date"].as_str().map(String::from)),
        opening_depreciation: a.get("opening_depreciation").and_then(|x| x.as_f64()),
        opening_year: i_of(a, "opening_year"),
    }
}

pub(crate) async fn manager_ids(svc: &AssetService) -> Vec<i64> {
    let q = |perms: &'static str| async move {
        sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
            "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
             WHERE rp.perm_code IN ({perms}) AND u.deleted_at IS NULL AND u.status = 'active'"
        )))
        .fetch_all(&svc.db)
        .await
        .unwrap_or_default()
    };
    let ex = q("'assets.manage'").await;
    if ex.is_empty() { q("'assets.manage','*'").await } else { ex }
}

async fn notify_move(svc: &AssetService, m: &Value, ids: &[i64], title: &str, body: Option<&str>, actor: i64) {
    let mut seen: Vec<i64> = vec![];
    for id in ids.iter().copied().filter(|i| *i != 0 && *i != actor) {
        if seen.contains(&id) {
            continue;
        }
        seen.push(id);
        let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'asset', ?, ?, ?, 'asset_move', ?, ?, 0, ?, 0)")
            .bind(id)
            .bind(format!("{title} ({})", s_of(m, "code")).chars().take(300).collect::<String>())
            .bind(body.map(|b| b.chars().take(1000).collect::<String>()))
            .bind(format!("/assets/moves/{}", i_of(m, "id").unwrap_or(0)))
            .bind(i_of(m, "id"))
            .bind(actor)
            .bind(now_str())
            .execute(&svc.db)
            .await;
    }
}

// ── kết nối giao dịch ────────────────────────────────────────────────────────────────────────
pub(crate) async fn ins(c: &mut SqliteConnection, table: &str, m: &Map<String, Value>) -> Result<i64, Response> {
    let keys: Vec<&String> = m.keys().collect();
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("INSERT INTO {table} ("));
    qb.push(keys.iter().map(|k| k.as_str()).collect::<Vec<_>>().join(", ")).push(") VALUES (");
    for (i, k) in keys.iter().enumerate() {
        bind_json(&mut qb, &m[*k]);
        if i + 1 < keys.len() {
            qb.push(", ");
        }
    }
    qb.push(") RETURNING id");
    qb.build_query_scalar::<i64>().fetch_one(c).await.map_err(|e| into_resp(db_err(e)))
}
pub(crate) async fn upd(c: &mut SqliteConnection, table: &str, id: i64, m: &Map<String, Value>) -> Result<(), Response> {
    if m.is_empty() {
        return Ok(());
    }
    let keys: Vec<&String> = m.keys().collect();
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("UPDATE {table} SET "));
    for (i, k) in keys.iter().enumerate() {
        qb.push(format!("{k} = "));
        bind_json(&mut qb, &m[*k]);
        if i + 1 < keys.len() {
            qb.push(", ");
        }
    }
    qb.push(" WHERE id = ").push_bind(id);
    qb.build().execute(c).await.map_err(|e| into_resp(db_err(e)))?;
    Ok(())
}
async fn hist_c(c: &mut SqliteConnection, asset_id: i64, uid: i64, action: &str, text: &str, move_id: i64) -> Result<(), Response> {
    sqlx::query("INSERT INTO ast_history (asset_id, user_id, action, text, move_id, audit_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)")
        .bind(asset_id).bind(uid).bind(action).bind(text.chars().take(1000).collect::<String>()).bind(move_id).bind(now_str())
        .execute(c).await.map_err(|e| into_resp(db_err(e)))?;
    Ok(())
}
pub(crate) fn mp(pairs: Vec<(&str, Value)>) -> Map<String, Value> {
    pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect()
}

// ── tải / quyền ──────────────────────────────────────────────────────────────────────────────
pub(crate) async fn can_view_move(svc: &AssetService, u: &platform_core::User, m: &Value) -> bool {
    let sc = svc.scope_of(u).await;
    if sc.all {
        return true;
    }
    for k in ["created_by", "to_user_id", "from_user_id", "giver_id", "receiver_id"] {
        if i_of(m, k) == Some(u.id) {
            return true;
        }
    }
    if !sc.dept_ids.is_empty() && (i_of(m, "to_dept_id").map_or(false, |d| sc.dept_ids.contains(&d)) || i_of(m, "from_dept_id").map_or(false, |d| sc.dept_ids.contains(&d))) {
        return true;
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ");
    qb.push_bind(i_of(m, "id")).push(" AND (a.holder_id = ").push_bind(u.id).push(" OR i.from_holder_id = ").push_bind(u.id);
    if !sc.dept_ids.is_empty() {
        qb.push(" OR a.department_id IN (");
        let mut s = qb.separated(", ");
        for d in &sc.dept_ids { s.push_bind(*d); }
        qb.push(") OR i.from_dept_id IN (");
        let mut s = qb.separated(", ");
        for d in &sc.dept_ids { s.push_bind(*d); }
        qb.push(")");
    }
    qb.push(")");
    qb.build_query_scalar::<i64>().fetch_one(&svc.db).await.unwrap_or(0) > 0
}

async fn load_move(svc: &AssetService, u: &platform_core::User, id: i64) -> Result<Value, Response> {
    let m = one_of(svc, "SELECT * FROM ast_moves WHERE id = ? AND deleted_at IS NULL", &[id]).await;
    if m.is_null() {
        return Err(into_resp(not_found("Không tìm thấy biên bản")));
    }
    if !can_view_move(svc, u, &m).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem biên bản này")));
    }
    Ok(m)
}
async fn move_items(svc: &AssetService, id: i64) -> Vec<Value> {
    rows_of(svc, "SELECT * FROM ast_move_items WHERE move_id = ? ORDER BY id", &[id]).await
}
async fn asset_list(svc: &AssetService, id: i64) -> Vec<String> {
    rows_of(svc, "SELECT a.code, a.name FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ?", &[id]).await
        .iter().map(|a| format!("{} – {}", s_of(a, "code"), s_of(a, "name"))).collect()
}
pub(crate) async fn get_asset(svc: &AssetService, id: i64) -> Option<Value> {
    let a = one_of(svc, "SELECT * FROM ast_assets WHERE id = ? AND deleted_at IS NULL", &[id]).await;
    if a.is_null() { None } else { Some(a) }
}
fn label_move(m: &mut Value) {
    let (t, s) = (s_of(m, "type"), s_of(m, "status"));
    let mo = m.as_object_mut().unwrap();
    mo.insert("type_label".into(), json!(if lbl(MOVE_TYPE, &t).is_empty() { t } else { lbl(MOVE_TYPE, &t) }));
    mo.insert("status_label".into(), json!(if lbl(MOVE_STATUS, &s).is_empty() { s } else { lbl(MOVE_STATUS, &s) }));
}
fn is_t(m: &Value, k: &str, vals: &[&str]) -> bool {
    vals.contains(&s_of(m, k).as_str())
}

async fn store_location(svc: &AssetService) -> Option<i64> {
    let cfg = settings_json(svc).await;
    if let Some(n) = cfg["store_location_id"].as_i64().or_else(|| cfg["store_location_id"].as_str().and_then(|s| s.parse().ok())).filter(|n| *n != 0) {
        return Some(n);
    }
    sqlx::query_scalar("SELECT id FROM ast_locations WHERE is_store = 1 AND deleted_at IS NULL AND active = 1 ORDER BY id LIMIT 1").fetch_optional(&svc.db).await.ok().flatten()
}
async fn is_store(svc: &AssetService, id: Option<i64>) -> bool {
    match id {
        Some(i) => sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM ast_locations WHERE id = ? AND is_store = 1").bind(i).fetch_one(&svc.db).await.unwrap_or(0) > 0,
        None => false,
    }
}

// ── danh sách ────────────────────────────────────────────────────────────────────────────────
async fn moves_list(
    axum::extract::State(st): axum::extract::State<crate::AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Query(q): Query<HashMap<String, String>>,
    req: axum::extract::Request,
) -> Response {
    if q.get("format").is_some() {
        return crate::proxy::proxy_handler(axum::extract::State(st), req).await;
    }
    match moves_list_inner(&svc, &u, &q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn moves_list_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let sc = svc.scope_of(u).await;
    // Mệnh đề WHERE (gồm lọc theo quyền của người gọi) được dựng MỘT lần, dùng cho cả truy vấn
    // lấy dữ liệu và truy vấn đếm tổng — để tổng số luôn tính SAU khi đã lọc quyền.
    let apply = |qb: &mut QueryBuilder<Sqlite>| {
        if sc.all {
            qb.push("1=1");
        } else {
            qb.push("(m.created_by = ").push_bind(u.id);
            for k in ["m.to_user_id", "m.from_user_id", "m.giver_id", "m.receiver_id"] {
                qb.push(format!(" OR {k} = ")).push_bind(u.id);
            }
            qb.push(" OR EXISTS (SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id AND (i.from_holder_id = ").push_bind(u.id).push(" OR a.holder_id = ").push_bind(u.id);
            if !sc.dept_ids.is_empty() {
                qb.push(" OR a.department_id IN (");
                let mut s = qb.separated(", ");
                for d in &sc.dept_ids { s.push_bind(*d); }
                qb.push(") OR i.from_dept_id IN (");
                let mut s = qb.separated(", ");
                for d in &sc.dept_ids { s.push_bind(*d); }
                qb.push(")");
            }
            qb.push("))");
            if !sc.dept_ids.is_empty() {
                qb.push(" OR m.to_dept_id IN (");
                let mut s = qb.separated(", ");
                for d in &sc.dept_ids { s.push_bind(*d); }
                qb.push(") OR m.from_dept_id IN (");
                let mut s = qb.separated(", ");
                for d in &sc.dept_ids { s.push_bind(*d); }
                qb.push(")");
            }
            qb.push(")");
        }
        if let Some(t) = q.get("type").filter(|t| MOVE_TYPE.iter().any(|(k, _)| k == t)) {
            qb.push(" AND m.type = ").push_bind(t.clone());
        }
        match q.get("status").map(|s| s.as_str()) {
            Some("open") => { qb.push(" AND m.status IN ('pending','in_progress')"); }
            Some(s) if MOVE_STATUS.iter().any(|(k, _)| *k == s) => { qb.push(" AND m.status = ").push_bind(s.to_string()); }
            _ => {}
        }
        if let Some(f) = q.get("from").filter(|s| !s.is_empty()) { qb.push(" AND m.move_date >= ").push_bind(f.clone()); }
        if let Some(t) = q.get("to").filter(|s| !s.is_empty()) { qb.push(" AND m.move_date <= ").push_bind(t.clone()); }
        if let Some(a) = q.get("asset_id").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n != 0) {
            qb.push(" AND EXISTS (SELECT 1 FROM ast_move_items i WHERE i.move_id = m.id AND i.asset_id = ").push_bind(a).push(")");
        }
        if q.get("scope").map(|s| s.as_str()) == Some("mine") {
            qb.push(" AND (m.created_by = ").push_bind(u.id).push(" OR m.to_user_id = ").push_bind(u.id).push(" OR m.from_user_id = ").push_bind(u.id).push(")");
        }
        if let Some(t) = q.get("q").map(|s| s.trim()).filter(|s| !s.is_empty()) {
            let like = format!("%{t}%");
            qb.push(" AND (m.code LIKE ").push_bind(like.clone());
            for c in ["m.reason", "m.decision_no", "m.vendor"] {
                qb.push(format!(" OR {c} LIKE ")).push_bind(like.clone());
            }
            qb.push(" OR EXISTS (SELECT 1 FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id AND (a.code LIKE ").push_bind(like.clone()).push(" OR a.name LIKE ").push_bind(like).push(")))");
        }
    };
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("{LIST_SQL} WHERE m.deleted_at IS NULL AND "));
    apply(&mut qb);
    let limit = q.get("limit").and_then(|s| s.parse::<i64>().ok()).filter(|n| *n != 0).unwrap_or(500).min(3000);
    qb.push(format!(" ORDER BY m.id DESC LIMIT {limit}"));
    let rs = qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let fetched = rs.len() as i64;
    let mut rows: Vec<Value> = rs.iter().map(row_json).collect();
    rows.iter_mut().for_each(label_move);
    // Chỉ đếm tổng khi danh sách CHẠM trần (có khả năng bị cắt) — tránh thêm truy vấn khi còn ít.
    let total = if fetched >= limit {
        let mut cqb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM ast_moves m WHERE m.deleted_at IS NULL AND ");
        apply(&mut cqb);
        cqb.build_query_scalar::<i64>().fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?
    } else {
        fetched
    };
    ok_count(Value::Array(rows), total, total > limit)
}

// ── lập biên bản ─────────────────────────────────────────────────────────────────────────────
fn move_specs() -> Vec<F> {
    let big = i64::MAX;
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    vec![
        f("type", "Nghiệp vụ", T::E(&["allocate", "revoke", "transfer", "repair", "dispose", "report"]), true),
        f("move_date", "Ngày", T::D, false),
        f("to_user_id", "to_user_id", T::I(i64::MIN, big), false), f("to_dept_id", "to_dept_id", T::I(i64::MIN, big), false),
        f("to_location_id", "to_location_id", T::I(i64::MIN, big), false), f("giver_id", "giver_id", T::I(i64::MIN, big), false),
        f("receiver_id", "receiver_id", T::I(i64::MIN, big), false),
        f("reason", "reason", T::S(2000), false), f("note", "note", T::S(2000), false),
        f("repair_kind", "repair_kind", T::E(&["repair", "maintenance"]), false), f("vendor", "vendor", T::S(300), false),
        f("cost", "Chi phí", T::I(0, 10_000_000_000_000), false),
        f("decision_no", "Số quyết định", T::S(100), false), f("decision_date", "decision_date", T::D, false),
        f("method", "method", T::S(200), false), f("recovery_value", "Giá trị thu hồi", T::I(0, 10_000_000_000_000), false),
        f("report_kind", "Loại báo cáo", T::E(&["broken", "lost"]), false), f("assignee_id", "assignee_id", T::I(i64::MIN, big), false),
    ]
}
fn int_array(b: &Value, k: &str) -> Option<Vec<i64>> {
    b.get(k).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).collect())
}

async fn move_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let d = to_map(collect(&b, &move_specs(), false).map_err(verr)?);
    if b.get("asset_ids").map_or(true, |v| v.is_null()) {
        return Err(verr(("asset_ids", "Tài sản là bắt buộc".into())));
    }
    let mut ids: Vec<i64> = vec![];
    for i in int_array(&b, "asset_ids").unwrap_or_default() {
        if !ids.contains(&i) {
            ids.push(i);
        }
    }
    let file_ids = int_array(&b, "file_ids").unwrap_or_default();
    let ty = s_of(&Value::Object(d.clone()), "type");
    if ids.is_empty() {
        return Err(into_resp(bad("Chọn ít nhất một tài sản")));
    }
    if ids.len() > 500 {
        return Err(into_resp(bad("Mỗi biên bản tối đa 500 tài sản")));
    }
    let sc = svc.scope_of(&u).await;
    if ty != "report" && !sc.manage {
        let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
        return Err(into_resp(forbidden(&format!("Chỉ người quản lý tài sản ({phong}) được lập biên bản này"))));
    }
    let today = today_str();
    let move_date = gs(&d, "move_date").unwrap_or(today.clone());
    let (to_user, to_dept, to_loc) = (gi(&d, "to_user_id"), gi(&d, "to_dept_id"), gi(&d, "to_location_id"));
    if let Some(t) = to_user {
        if sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'").bind(t).fetch_one(&svc.db).await.unwrap_or(0) == 0 {
            return Err(into_resp(bad("Người nhận không tồn tại hoặc đã nghỉ")));
        }
    }
    if let Some(t) = to_dept {
        if sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL").bind(t).fetch_one(&svc.db).await.unwrap_or(0) == 0 {
            return Err(into_resp(bad("Phòng nhận không tồn tại")));
        }
    }
    if let Some(t) = to_loc {
        if sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM ast_locations WHERE id = ? AND deleted_at IS NULL").bind(t).fetch_one(&svc.db).await.unwrap_or(0) == 0 {
            return Err(into_resp(bad("Địa điểm không tồn tại")));
        }
    }
    let mut assets: Vec<Value> = vec![];
    for id in &ids {
        let r = sqlx::query(sqlx::AssertSqlSafe(format!("{ASSET_SELECT} WHERE a.id = ? AND a.deleted_at IS NULL"))).bind(*id).fetch_optional(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
        let a = r.map(|r| row_json(&r)).ok_or_else(|| into_resp(bad(format!("Không tìm thấy tài sản #{id}"))))?;
        if !can_view_asset(&svc, &u, &a).await {
            return Err(into_resp(forbidden(&format!("Bạn không có quyền với tài sản {}", s_of(&a, "code")))));
        }
        if !ON_BOOK.contains(&s_of(&a, "status").as_str()) {
            return Err(into_resp(bad(format!("Tài sản {} đã ghi giảm ({})", s_of(&a, "code"), lbl(STATUS, &s_of(&a, "status"))))));
        }
        if !a["pending_move_id"].is_null() {
            return Err(into_resp(bad(format!("Tài sản {} đang có biên bản chờ người nhận xác nhận", s_of(&a, "code")))));
        }
        assets.push(a);
    }
    let fail = |a: &Value, msg: &str| -> Response { into_resp(bad(format!("{}: {msg}", s_of(a, "code")))) };
    let reason = gs(&d, "reason");
    match ty.as_str() {
        "allocate" => {
            if to_user.is_none() && to_dept.is_none() {
                return Err(into_resp(bad("Chọn người nhận hoặc phòng nhận")));
            }
            for a in &assets {
                if !is_t(a, "status", &["unused", "in_use"]) {
                    return Err(fail(a, &format!("đang ở tình trạng \"{}\", không cấp phát được", lbl(STATUS, &s_of(a, "status")))));
                }
                if i_of(a, "holder_id").is_some() {
                    return Err(fail(a, &format!("đang do {} sử dụng — dùng nghiệp vụ Điều chuyển hoặc Thu hồi", s_of(a, "holder_name"))));
                }
            }
        }
        "transfer" => {
            if to_user.is_none() && to_dept.is_none() && to_loc.is_none() {
                return Err(into_resp(bad("Chọn người, phòng hoặc địa điểm nhận điều chuyển")));
            }
            for a in &assets {
                if s_of(a, "status") == "repairing" {
                    return Err(fail(a, "đang sửa chữa"));
                }
                if to_user.is_some() && i_of(a, "holder_id") == to_user {
                    return Err(fail(a, "người nhận đang là người sử dụng"));
                }
                if to_user.is_none() && to_dept.is_some() && i_of(a, "department_id") == to_dept && i_of(a, "holder_id").is_none() && to_loc.is_none() {
                    return Err(fail(a, "đã thuộc phòng nhận"));
                }
            }
        }
        "revoke" => {
            for a in &assets {
                if i_of(a, "holder_id").is_none() && i_of(a, "department_id").is_none() {
                    return Err(fail(a, "chưa cấp phát cho người/phòng nào"));
                }
                if s_of(a, "status") == "repairing" {
                    return Err(fail(a, "đang sửa chữa"));
                }
            }
        }
        "repair" => {
            for a in &assets {
                if s_of(a, "status") == "repairing" {
                    return Err(fail(a, "đang có phiếu sửa chữa chưa hoàn thành"));
                }
            }
            if reason.is_none() {
                return Err(into_resp(bad("Nhập nội dung hư hỏng / yêu cầu sửa chữa, bảo dưỡng")));
            }
        }
        "dispose" => {
            if gs(&d, "decision_no").is_none() {
                return Err(into_resp(bad("Nhập số quyết định thanh lý")));
            }
            for a in &assets {
                if s_of(a, "status") == "repairing" {
                    return Err(fail(a, "đang sửa chữa"));
                }
            }
        }
        "report" => {
            let rk = gs(&d, "report_kind").ok_or_else(|| into_resp(bad("Chọn báo Hỏng hay Mất")))?;
            if reason.is_none() {
                return Err(into_resp(bad("Mô tả tình trạng hỏng / hoàn cảnh mất")));
            }
            for a in &assets {
                let can = sc.manage || i_of(a, "holder_id") == Some(u.id) || i_of(a, "department_id").map_or(false, |x| u.managed_dept_ids.contains(&x));
                if !can {
                    let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
                    return Err(fail(a, &format!("chỉ người đang sử dụng, trưởng phòng sử dụng hoặc {phong} được báo")));
                }
                if rk == "broken" && s_of(a, "status") == "broken" {
                    return Err(fail(a, "đã ở tình trạng Hỏng"));
                }
                if sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.type = 'report' AND m.status = 'pending' AND m.deleted_at IS NULL").bind(i_of(a, "id")).fetch_one(&svc.db).await.unwrap_or(0) > 0 {
                    return Err(fail(a, "đã có báo cáo đang chờ xác nhận"));
                }
            }
        }
        _ => {}
    }
    let uniq = |f: &str| -> Vec<i64> {
        let mut v: Vec<i64> = vec![];
        for a in &assets {
            if let Some(x) = i_of(a, f) {
                if !v.contains(&x) { v.push(x); }
            }
        }
        v
    };
    let (holders, depts) = (uniq("holder_id"), uniq("department_id"));
    let common_holder = if holders.len() == 1 && assets.iter().all(|a| i_of(a, "holder_id") == Some(holders[0])) { Some(holders[0]) } else { None };
    let common_dept = if depts.len() == 1 && assets.iter().all(|a| i_of(a, "department_id") == Some(depts[0])) { Some(depts[0]) } else { None };
    let alloc_like = ty == "allocate" || ty == "transfer";
    let pending_confirm = alloc_like && to_user.is_some();
    let to_dept_eff = match to_dept { Some(x) => Some(x), None => match to_user { Some(t) => user_dept(&svc, t).await, None => None } };
    let cfg = settings_json(&svc).await;
    let rule = cfg["first_year_rule"].as_str().unwrap_or("full").to_string();

    let t = now_str();
    let prefix = MOVE_PREFIX.iter().find(|(k, _)| *k == ty).map(|(_, v)| *v).unwrap_or("BB");
    let year = move_date.get(..4).unwrap_or("0000").to_string();
    let seq = svc.next_seq(&format!("move|{ty}|{year}")).await.map_err(|e| into_resp(db_err(e)))?;
    let code = format!("{prefix}-{year}-{seq:03}");
    let to_location = if matches!(ty.as_str(), "allocate" | "transfer" | "revoke") {
        match to_loc { Some(l) => Some(l), None => if ty == "revoke" { store_location(&svc).await } else { None } }
    } else { None };
    let status = if pending_confirm { "pending" } else if ty == "repair" { "in_progress" } else if ty == "report" { "pending" } else { "done" };
    let mut giver = gi(&d, "giver_id").unwrap_or(if matches!(ty.as_str(), "revoke" | "transfer" | "report") { common_holder.unwrap_or(u.id) } else { u.id });
    let mut from_user = common_holder;
    if ty == "report" {
        giver = u.id;
        from_user = Some(common_holder.unwrap_or(u.id));
    }
    let receiver = gi(&d, "receiver_id").or(if alloc_like { to_user } else if ty == "revoke" { Some(u.id) } else { None });
    let rk = gs(&d, "repair_kind").unwrap_or("repair".into());
    let mv = mp(vec![
        ("code", json!(code)), ("type", json!(ty)), ("move_date", json!(move_date)), ("status", json!(status)),
        ("from_user_id", json!(from_user)), ("from_dept_id", json!(common_dept)),
        ("to_user_id", json!(if alloc_like { to_user } else { None })),
        ("to_dept_id", json!(if alloc_like { to_dept_eff } else { None })),
        ("to_location_id", json!(to_location)),
        ("giver_id", json!(giver)), ("receiver_id", json!(receiver)),
        ("reason", json!(reason)), ("note", json!(gs(&d, "note"))),
        ("repair_kind", json!(if ty == "repair" { Some(rk.clone()) } else { None })),
        ("vendor", json!(if ty == "repair" { gs(&d, "vendor") } else { None })),
        ("cost", json!(if ty == "repair" || ty == "dispose" { d.get("cost").cloned().filter(|v| !v.is_null()) } else { None })),
        ("decision_no", json!(if ty == "dispose" { gs(&d, "decision_no") } else { None })),
        ("decision_date", json!(if ty == "dispose" { gs(&d, "decision_date") } else { None })),
        ("method", json!(if ty == "dispose" { gs(&d, "method") } else { None })),
        ("recovery_value", json!(if ty == "dispose" { d.get("recovery_value").cloned().filter(|v| !v.is_null()) } else { None })),
        ("report_kind", json!(if ty == "report" { gs(&d, "report_kind") } else { None })),
        ("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t)),
    ]);
    // Tính trước (đọc) rồi ghi trong một giao dịch
    let mut closed: HashMap<i64, HashMap<i64, (f64, f64)>> = HashMap::new();
    for r in rows_of(&svc, "SELECT asset_id, year, amount, accumulated FROM ast_depreciation", &[]).await {
        closed.entry(i_of(&r, "asset_id").unwrap_or(0)).or_default().insert(i_of(&r, "year").unwrap_or(0), (r["amount"].as_f64().unwrap_or(0.0), r["accumulated"].as_f64().unwrap_or(0.0)));
    }
    let empty = HashMap::new();
    struct Plan { id: i64, before: Value, after: Value, text: String, remaining: f64, quantity: Value, cost: Value }
    let mut plans: Vec<Plan> = vec![];
    let dec_no = gs(&d, "decision_no").unwrap_or_default();
    for a in &assets {
        let aid = i_of(a, "id").unwrap_or(0);
        let before = json!({ "holder_id": a["holder_id"], "department_id": a["department_id"], "location_id": a["location_id"], "status": a["status"] });
        let mut after = before.clone();
        let (a_holder, a_dept) = (i_of(a, "holder_id"), i_of(a, "department_id"));
        let mut text = String::new();
        match ty.as_str() {
            "allocate" => {
                after["holder_id"] = json!(to_user); after["department_id"] = json!(to_dept_eff);
                after["location_id"] = json!(if to_loc.is_some() { to_loc } else if is_store(&svc, i_of(a, "location_id")).await { None } else { i_of(a, "location_id") });
                after["status"] = json!("in_use");
                let who: Vec<String> = [name_of(&svc, to_user).await, dept_name(&svc, to_dept_eff).await].into_iter().filter(|s| !s.is_empty()).collect();
                text = format!("cấp phát, bàn giao cho {}{}", who.join(" – "), if pending_confirm { " (chờ người nhận xác nhận)" } else { "" });
            }
            "transfer" => {
                if to_user.is_some() { after["holder_id"] = json!(to_user); after["department_id"] = json!(to_dept_eff); }
                else if to_dept.is_some() { after["holder_id"] = Value::Null; after["department_id"] = json!(to_dept); }
                if to_loc.is_some() { after["location_id"] = json!(to_loc); }
                else if (to_user.is_some() || to_dept.is_some()) && is_store(&svc, i_of(a, "location_id")).await { after["location_id"] = Value::Null; }
                if s_of(a, "status") == "unused" && (!after["holder_id"].is_null() || !after["department_id"].is_null()) { after["status"] = json!("in_use"); }
                let (ah, ad) = (i_of(&after, "holder_id"), i_of(&after, "department_id"));
                let mut to_parts: Vec<String> = vec![];
                if ah.is_some() { to_parts.push(name_of(&svc, ah).await); }
                if ad != a_dept || ah.is_none() { to_parts.push(dept_name(&svc, ad).await); }
                if to_loc.is_some() { to_parts.push(loc_name(&svc, to_loc).await); }
                to_parts.retain(|s| !s.is_empty());
                let from_h = if a_holder.is_some() { format!("từ {} ", name_of(&svc, a_holder).await) } else { String::new() };
                let from_d = if a_dept.is_some() && a_dept != ad { format!("({}) ", dept_name(&svc, a_dept).await) } else { String::new() };
                text = format!("điều chuyển {from_h}{from_d}sang {}{}", to_parts.join(" – "), if pending_confirm { " (chờ người nhận xác nhận)" } else { "" });
            }
            "revoke" => {
                after["holder_id"] = Value::Null; after["department_id"] = Value::Null;
                after["location_id"] = json!(to_location.or(i_of(a, "location_id")));
                if s_of(a, "status") == "in_use" { after["status"] = json!("unused"); }
                text = format!("thu hồi{}{}{}",
                    if a_holder.is_some() { format!(" từ {}", name_of(&svc, a_holder).await) } else { String::new() },
                    if a_dept.is_some() { format!(" ({})", dept_name(&svc, a_dept).await) } else { String::new() },
                    if to_location.is_some() { format!(" về {}", loc_name(&svc, to_location).await) } else { String::new() });
            }
            "repair" => {
                if rk == "repair" { after["status"] = json!("repairing"); }
                text = format!("{}{}: {}", if rk == "repair" { "đưa đi sửa chữa" } else { "bảo dưỡng" }, gs(&d, "vendor").map(|v| format!(" tại {v}")).unwrap_or_default(), reason.clone().unwrap_or_default());
            }
            "dispose" => {
                after["status"] = json!("disposed"); after["holder_id"] = Value::Null;
                text = format!("thanh lý theo quyết định {dec_no}{}{}", gs(&d, "decision_date").map(|x| format!(" ngày {}", fmt_date_vn(&x))).unwrap_or_default(), gs(&d, "method").map(|m| format!(" — hình thức: {m}")).unwrap_or_default());
            }
            "report" => {
                text = format!("báo {}: {}", if gs(&d, "report_kind").as_deref() == Some("lost") { "MẤT" } else { "HỎNG" }, reason.clone().unwrap_or_default());
            }
            _ => {}
        }
        let fin = fin_of(a, if ty == "dispose" { Some(move_date.as_str()) } else { None });
        let sc_ = crate::assets::schedule(&fin, move_date.get(..4).and_then(|y| y.parse().ok()).unwrap_or(0), closed.get(&aid).unwrap_or(&empty), &rule);
        plans.push(Plan { id: aid, before, after, text, remaining: sc_.remaining, quantity: a["quantity"].clone(), cost: a["original_cost"].clone() });
    }
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    let move_id = ins(&mut tx, "ast_moves", &mv).await?;
    for p in &plans {
        ins(&mut tx, "ast_move_items", &mp(vec![
            ("move_id", json!(move_id)), ("asset_id", json!(p.id)), ("quantity", p.quantity.clone()),
            ("before_status", p.before["status"].clone()), ("after_status", p.after["status"].clone()),
            ("from_holder_id", p.before["holder_id"].clone()), ("from_dept_id", p.before["department_id"].clone()), ("from_location_id", p.before["location_id"].clone()),
            ("book_cost", p.cost.clone()), ("book_remaining", json!(p.remaining)),
        ])).await?;
        let mut up = mp(vec![
            ("holder_id", p.after["holder_id"].clone()), ("department_id", p.after["department_id"].clone()),
            ("location_id", p.after["location_id"].clone()), ("status", p.after["status"].clone()), ("updated_at", json!(t)),
        ]);
        if pending_confirm { up.insert("pending_move_id".into(), json!(move_id)); }
        if ty == "dispose" {
            up.insert("decrease_date".into(), json!(move_date));
            up.insert("decrease_reason".into(), json!(format!("Thanh lý theo QĐ {dec_no}")));
        }
        if ty != "report" { upd(&mut tx, "ast_assets", p.id, &up).await?; }
        hist_c(&mut tx, p.id, u.id, &format!("move.{ty}"), &p.text, move_id).await?;
    }
    for fid in &file_ids {
        let _ = sqlx::query("UPDATE files SET entity = 'asset_move', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id = ?").bind(move_id).bind(u.id).bind(*fid).execute(&mut *tx).await;
    }
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    let m = one_of(&svc, "SELECT * FROM ast_moves WHERE id = ?", &[move_id]).await;
    let list = asset_list(&svc, move_id).await;
    // Giao việc theo dõi sửa chữa
    if ty == "repair" {
        if let Some(assignee) = gi(&d, "assignee_id") {
            let mut desc = format!("Biên bản {}. Nội dung: {}", s_of(&m, "code"), reason.clone().unwrap_or_default());
            if let Some(v) = gs(&d, "vendor") { desc.push_str(&format!("\nĐơn vị thực hiện: {v}")); }
            if let Some(c) = m["cost"].as_f64().filter(|c| *c != 0.0) { desc.push_str(&format!("\nChi phí dự kiến: {}", crate::assets::fmt_money(Some(c)))); }
            let nt = crate::tasks::NewTask {
                title: format!("{} tài sản: {}", if rk == "repair" { "Sửa chữa" } else { "Bảo dưỡng" }, short(&list)).chars().take(480).collect(),
                assignee_id: assignee, description: Some(desc), priority: Some("normal".into()),
                source_type: Some("asset_move".into()), source_id: Some(move_id), require_approval: Some(false),
                due_date: Some(add_months(&move_date, 1)), ..Default::default()
            };
            let tasks = crate::tasks::TaskService::new(svc.db.clone());
            match tasks.create(&u, nt).await {
                Ok(tid) => { let _ = sqlx::query("UPDATE ast_moves SET task_id = ? WHERE id = ?").bind(tid).bind(move_id).execute(&svc.db).await; }
                Err(e) => tracing::error!("assets: không tạo được công việc sửa chữa: {}", e.1),
            }
        }
    }
    let managers = manager_ids(&svc).await;
    let uname = name_of(&svc, Some(u.id)).await;
    let n = list.len();
    let reason_s = reason.clone().unwrap_or_default();
    match ty.as_str() {
        "allocate" | "transfer" => {
            if let Some(t) = i_of(&m, "to_user_id") {
                notify_move(&svc, &m, &[t], &format!("{uname} bàn giao {n} tài sản cho bạn — vui lòng xác nhận đã nhận"), Some(&short(&list)), u.id).await;
            }
            if ty == "transfer" {
                let hs: Vec<i64> = holders.iter().copied().filter(|h| Some(*h) != i_of(&m, "to_user_id")).collect();
                notify_move(&svc, &m, &hs, "Tài sản bạn đang sử dụng được điều chuyển", Some(&short(&list)), u.id).await;
            }
        }
        "revoke" => {
            let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
            notify_move(&svc, &m, &holders, &format!("{phong} thu hồi {n} tài sản bạn đang sử dụng"), Some(&short(&list)), u.id).await
        }
        "repair" => notify_move(&svc, &m, &holders, &format!("Tài sản bạn đang sử dụng được đưa đi {}", if rk == "repair" { "sửa chữa" } else { "bảo dưỡng" }), Some(&short(&list)), u.id).await,
        "dispose" => notify_move(&svc, &m, &holders, "Tài sản bạn đang sử dụng đã được thanh lý", Some(&format!("QĐ {dec_no}: {}", short(&list))), u.id).await,
        "report" => notify_move(&svc, &m, &managers, &format!("{uname} báo {} tài sản — cần xác nhận", if s_of(&m, "report_kind") == "lost" { "MẤT" } else { "HỎNG" }), Some(&format!("{}. {reason_s}", short(&list))), u.id).await,
        _ => {}
    }
    audit(&svc, u.id, &format!("asset_move.{ty}"), "asset_move", Some(move_id), &format!("{} {}: {}", lbl(MOVE_TYPE, &ty), s_of(&m, "code"), short(&list)), Some(&json!({ "asset_ids": ids, "to_user_id": m["to_user_id"], "to_dept_id": m["to_dept_id"] }))).await;
    ok(json!({ "id": move_id, "code": m["code"], "status": m["status"] }))
}

// ── chi tiết / sửa ───────────────────────────────────────────────────────────────────────────
async fn pos_of(svc: &AssetService, uid: Option<i64>) -> Value {
    match uid {
        Some(i) => one_of(svc, "SELECT u.title, p.name AS position_name, d.name AS department_name FROM users u LEFT JOIN positions p ON p.id = u.position_id LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ?", &[i]).await,
        None => Value::Null,
    }
}
pub(crate) async fn setting_str(svc: &AssetService, key: &str) -> String {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&svc.db).await.ok().flatten();
    match raw { Some(s) => match serde_json::from_str::<Value>(&s) { Ok(Value::String(x)) => x, Ok(Value::Null) => String::new(), Ok(o) => o.to_string(), Err(_) => s }, None => String::new() }
}

async fn move_detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>) -> Out {
    let base = load_move(&svc, &u, mid).await?;
    let id = i_of(&base, "id").unwrap_or(0);
    let mut m = one_of_sql(&svc, &format!("{LIST_SQL} WHERE m.id = ?"), id).await;
    label_move(&mut m);
    let mut items = rows_of(&svc, "SELECT i.*, a.code, a.name, a.spec, a.serial_no, a.unit, a.original_cost, a.status AS current_status, a.holder_id AS current_holder_id, a.kind, c.name AS category_name, fu.full_name AS from_holder_name, fd.name AS from_dept_name, fl.name AS from_location_name FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id LEFT JOIN ast_categories c ON c.id = a.category_id LEFT JOIN users fu ON fu.id = i.from_holder_id LEFT JOIN departments fd ON fd.id = i.from_dept_id LEFT JOIN ast_locations fl ON fl.id = i.from_location_id WHERE i.move_id = ? ORDER BY i.id", &[id]).await;
    for it in items.iter_mut() {
        let (b, a, c) = (s_of(it, "before_status"), s_of(it, "after_status"), s_of(it, "current_status"));
        let o = it.as_object_mut().unwrap();
        o.insert("before_label".into(), json!(lbl(STATUS, &b)));
        o.insert("after_label".into(), json!(lbl(STATUS, &a)));
        o.insert("current_label".into(), json!(lbl(STATUS, &c)));
    }
    let sc = svc.scope_of(&u).await;
    let (giver, receiver, from_user, creator) = (pos_of(&svc, i_of(&m, "giver_id")).await, pos_of(&svc, i_of(&m, "receiver_id")).await, pos_of(&svc, i_of(&m, "from_user_id")).await, pos_of(&svc, i_of(&m, "created_by")).await);
    let fdn = dept_name(&svc, i_of(&m, "from_dept_id")).await;
    let cbn = name_of(&svc, i_of(&m, "confirmed_by")).await;
    let cfg = settings_json(&svc).await;
    let org = json!({ "name": setting_str(&svc, "org.name").await, "parent": setting_str(&svc, "org.parent").await, "place": cfg["place_name"] });
    let manage = sc.manage;
    let (ty, st) = (s_of(&m, "type"), s_of(&m, "status"));
    let pending_transfer = (ty == "allocate" || ty == "transfer") && st == "pending";
    let to_me = i_of(&m, "to_user_id") == Some(u.id);
    let perm = json!({
        "manage": manage,
        "confirm": (pending_transfer && (to_me || manage)) || (ty == "report" && st == "pending" && manage),
        "reject": (pending_transfer && (to_me || manage)) || (ty == "report" && st == "pending" && manage),
        "cancel": (manage && (pending_transfer || (ty == "repair" && st == "in_progress") || (ty == "report" && st == "pending"))) || (ty == "report" && st == "pending" && i_of(&m, "created_by") == Some(u.id)),
        "complete": manage && ty == "repair" && st == "in_progress",
        "edit": manage && st != "cancelled",
        "attach": manage || i_of(&m, "created_by") == Some(u.id) || to_me,
    });
    let outcome = lbl(OUTCOME, &s_of(&m, "outcome"));
    let o = m.as_object_mut().unwrap();
    o.insert("items".into(), Value::Array(items));
    o.insert("from_dept_name".into(), json!(fdn));
    o.insert("confirmed_by_name".into(), json!(cbn));
    o.insert("outcome_label".into(), json!(outcome));
    o.insert("giver_info".into(), giver);
    o.insert("receiver_info".into(), receiver);
    o.insert("from_user_info".into(), from_user);
    o.insert("creator_info".into(), creator);
    o.insert("org".into(), org);
    o.insert("perm".into(), perm);
    ok(m)
}
pub(crate) async fn one_of_sql(svc: &AssetService, sql: &str, id: i64) -> Value {
    sqlx::query(sqlx::AssertSqlSafe(sql.to_string())).bind(id).fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r)).unwrap_or(Value::Null)
}

async fn move_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_move(&svc, &u, mid).await?;
    if !svc.scope_of(&u).await.manage {
        return Err(into_resp(forbidden("Bạn không có quyền thực hiện thao tác này")));
    }
    if s_of(&m, "status") == "cancelled" {
        return Err(into_resp(bad("Biên bản đã hủy")));
    }
    let f = |name: &'static str, label: &'static str, t: T| F { name, label, t, required: false };
    let specs = vec![
        f("move_date", "move_date", T::D), f("giver_id", "giver_id", T::I(i64::MIN, i64::MAX)), f("receiver_id", "receiver_id", T::I(i64::MIN, i64::MAX)),
        f("reason", "reason", T::S(2000)), f("note", "note", T::S(2000)), f("vendor", "vendor", T::S(300)), f("cost", "cost", T::I(0, i64::MAX)),
        f("decision_no", "decision_no", T::S(100)), f("decision_date", "decision_date", T::D), f("method", "method", T::S(200)),
        f("recovery_value", "recovery_value", T::I(0, i64::MAX)), f("result", "result", T::S(2000)),
    ];
    let data = to_map(collect(&b, &specs, true).map_err(verr)?);
    if s_of(&m, "type") == "dispose" && data.get("decision_no").and_then(|v| v.as_str()) == Some("") {
        return Err(into_resp(bad("Số quyết định thanh lý là bắt buộc")));
    }
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    let mut set = data.clone();
    set.insert("updated_at".into(), json!(now_str()));
    upd(&mut tx, "ast_moves", mid, &set).await?;
    if s_of(&m, "type") == "dispose" && (data.contains_key("move_date") || data.contains_key("decision_no")) {
        let dd = gs(&data, "move_date").unwrap_or(s_of(&m, "move_date"));
        let qd = gs(&data, "decision_no").unwrap_or(s_of(&m, "decision_no"));
        for it in move_items(&svc, mid).await {
            let up = mp(vec![("decrease_date", json!(dd)), ("decrease_reason", json!(format!("Thanh lý theo QĐ {qd}"))), ("updated_at", json!(now_str()))]);
            upd(&mut tx, "ast_assets", i_of(&it, "asset_id").unwrap_or(0), &up).await?;
        }
    }
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_move.update", "asset_move", Some(mid), &format!("Sửa biên bản {}", s_of(&m, "code")), Some(&Value::Object(data))).await;
    ok(json!({ "ok": true }))
}

// ── xác nhận / từ chối / hủy / hoàn thành ────────────────────────────────────────────────────
async fn revert_items(tx: &mut SqliteConnection, svc: &AssetService, m: &Value, uid: i64, text: &str) -> Result<(), Response> {
    let mid = i_of(m, "id").unwrap_or(0);
    for it in move_items(svc, mid).await {
        let aid = i_of(&it, "asset_id").unwrap_or(0);
        let Some(a) = get_asset(svc, aid).await else { continue };
        if i_of(&a, "pending_move_id") != Some(mid) { continue; }
        upd(tx, "ast_assets", aid, &mp(vec![
            ("holder_id", it["from_holder_id"].clone()), ("department_id", it["from_dept_id"].clone()), ("location_id", it["from_location_id"].clone()),
            ("status", it["before_status"].clone()), ("pending_move_id", Value::Null), ("updated_at", json!(now_str())),
        ])).await?;
        hist_c(tx, aid, uid, &format!("move.{}.revert", s_of(m, "type")), text, mid).await?;
    }
    Ok(())
}
fn note_of(b: &Value, required: bool) -> Result<Option<String>, Response> {
    let f = vec![F { name: "note", label: if required { "Lý do" } else { "note" }, t: T::S(2000), required }];
    let d = collect(b, &f, false).map_err(verr)?;
    Ok(get_text(&d, "note").filter(|s| !s.is_empty()).map(String::from))
}

async fn move_confirm(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_move(&svc, &u, mid).await?;
    let manage = svc.scope_of(&u).await.manage;
    let note = note_of(&b, false)?;
    if s_of(&m, "status") != "pending" {
        return Err(into_resp(bad("Biên bản không ở trạng thái chờ xác nhận")));
    }
    let list = asset_list(&svc, mid).await;
    let uname = name_of(&svc, Some(u.id)).await;
    let ty = s_of(&m, "type");
    let now = now_str();
    if ty == "allocate" || ty == "transfer" {
        let to = i_of(&m, "to_user_id");
        if to != Some(u.id) && !manage {
            return Err(into_resp(forbidden("Chỉ người nhận được xác nhận")));
        }
        let on_behalf = to != Some(u.id);
        let to_name = name_of(&svc, to).await;
        let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
        let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
        let dn = note.clone().or(if on_behalf { Some(format!("{phong} xác nhận thay (đã ký biên bản giấy)")) } else { None });
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("done")), ("confirmed_by", json!(u.id)), ("confirmed_at", json!(now)), ("decided_note", json!(dn)), ("updated_at", json!(now))])).await?;
        for it in move_items(&svc, mid).await {
            let aid = i_of(&it, "asset_id").unwrap_or(0);
            sqlx::query("UPDATE ast_assets SET pending_move_id = NULL, received_confirmed_at = ?, updated_at = ? WHERE id = ? AND pending_move_id = ?").bind(&now).bind(&now).bind(aid).bind(mid).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
            let text = if on_behalf { format!("xác nhận thay người nhận {to_name} đã nhận bàn giao") } else { "xác nhận đã nhận bàn giao".to_string() };
            hist_c(&mut tx, aid, u.id, "move.confirm", &text, mid).await?;
        }
        tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
        notify_move(&svc, &m, &[i_of(&m, "created_by").unwrap_or(0), i_of(&m, "giver_id").unwrap_or(0)], &format!("{} đã nhận bàn giao tài sản", if on_behalf { format!("{uname} xác nhận thay") } else { uname.clone() }), Some(&note.clone().unwrap_or_else(|| short(&list))), u.id).await;
        audit(&svc, u.id, "asset_move.confirm", "asset_move", Some(mid), &format!("Xác nhận nhận bàn giao {}{}", s_of(&m, "code"), if on_behalf { " (xác nhận thay)" } else { "" }), None).await;
        return ok(json!({ "ok": true }));
    }
    if ty == "report" {
        if !manage {
            return Err(into_resp(forbidden("Chỉ người quản lý tài sản được xác nhận báo hỏng/mất")));
        }
        let lost = s_of(&m, "report_kind") == "lost";
        let today = today_str();
        let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
        for it in move_items(&svc, mid).await {
            let aid = i_of(&it, "asset_id").unwrap_or(0);
            let Some(a) = get_asset(&svc, aid).await else { continue };
            if !ON_BOOK.contains(&s_of(&a, "status").as_str()) { continue; }
            let mut up = mp(vec![("updated_at", json!(now))]);
            let mut after = s_of(&a, "status");
            if lost {
                up.insert("status".into(), json!("lost")); up.insert("holder_id".into(), Value::Null);
                up.insert("decrease_date".into(), json!(today)); up.insert("decrease_reason".into(), json!(format!("Mất (biên bản {})", s_of(&m, "code"))));
                up.insert("pending_move_id".into(), Value::Null); after = "lost".into();
            } else if s_of(&a, "status") != "repairing" {
                up.insert("status".into(), json!("broken")); after = "broken".into();
            }
            upd(&mut tx, "ast_assets", aid, &up).await?;
            upd(&mut tx, "ast_move_items", i_of(&it, "id").unwrap_or(0), &mp(vec![("after_status", json!(after))])).await?;
            let nn = note.as_ref().map(|n| format!(" ({n})")).unwrap_or_default();
            hist_c(&mut tx, aid, u.id, "move.report.confirm", &if lost { format!("xác nhận MẤT — ghi giảm tài sản{nn}") } else { format!("xác nhận HỎNG{nn}") }, mid).await?;
        }
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("done")), ("confirmed_by", json!(u.id)), ("confirmed_at", json!(now)), ("decided_note", json!(note)), ("updated_at", json!(now))])).await?;
        tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
        notify_move(&svc, &m, &[i_of(&m, "created_by").unwrap_or(0)], &format!("{} đã xác nhận báo {} tài sản", platform_core::cau_hinh::phong_hc(&svc.db).await, if lost { "mất" } else { "hỏng" }), Some(&note.clone().unwrap_or_else(|| short(&list))), u.id).await;
        audit(&svc, u.id, "asset_move.report_confirm", "asset_move", Some(mid), &format!("Xác nhận báo {} {}: {}", if lost { "mất" } else { "hỏng" }, s_of(&m, "code"), short(&list)), Some(&json!({ "note": note }))).await;
        return ok(json!({ "ok": true }));
    }
    Err(into_resp(bad("Biên bản không cần xác nhận")))
}

async fn move_reject(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_move(&svc, &u, mid).await?;
    let manage = svc.scope_of(&u).await.manage;
    let note = note_of(&b, true)?.unwrap_or_default();
    if s_of(&m, "status") != "pending" {
        return Err(into_resp(bad("Biên bản không ở trạng thái chờ xác nhận")));
    }
    let ty = s_of(&m, "type");
    let now = now_str();
    let uname = name_of(&svc, Some(u.id)).await;
    if ty == "allocate" || ty == "transfer" {
        if i_of(&m, "to_user_id") != Some(u.id) && !manage {
            return Err(into_resp(forbidden("Chỉ người nhận được từ chối")));
        }
        let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
        revert_items(&mut tx, &svc, &m, u.id, &format!("người nhận từ chối nhận bàn giao ({note}) — hoàn nguyên")).await?;
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("rejected")), ("confirmed_by", json!(u.id)), ("confirmed_at", json!(now)), ("decided_note", json!(note)), ("updated_at", json!(now))])).await?;
        tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
        let mut who = vec![i_of(&m, "created_by").unwrap_or(0), i_of(&m, "giver_id").unwrap_or(0)];
        who.extend(manager_ids(&svc).await);
        notify_move(&svc, &m, &who, &format!("{uname} từ chối nhận bàn giao tài sản"), Some(&note), u.id).await;
        audit(&svc, u.id, "asset_move.reject", "asset_move", Some(mid), &format!("Từ chối nhận bàn giao {}", s_of(&m, "code")), Some(&json!({ "note": note }))).await;
        return ok(json!({ "ok": true }));
    }
    if ty == "report" {
        if !manage {
            return Err(into_resp(forbidden("Chỉ người quản lý tài sản được xử lý báo hỏng/mất")));
        }
        let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("rejected")), ("confirmed_by", json!(u.id)), ("confirmed_at", json!(now)), ("decided_note", json!(note)), ("updated_at", json!(now))])).await?;
        for it in move_items(&svc, mid).await {
            hist_c(&mut tx, i_of(&it, "asset_id").unwrap_or(0), u.id, "move.report.reject", &format!("không xác nhận báo {}: {note}", if s_of(&m, "report_kind") == "lost" { "mất" } else { "hỏng" }), mid).await?;
        }
        tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
        notify_move(&svc, &m, &[i_of(&m, "created_by").unwrap_or(0)], &format!("{} không xác nhận báo cáo tài sản", platform_core::cau_hinh::phong_hc(&svc.db).await), Some(&note), u.id).await;
        audit(&svc, u.id, "asset_move.report_reject", "asset_move", Some(mid), &format!("Không xác nhận báo cáo {}", s_of(&m, "code")), Some(&json!({ "note": note }))).await;
        return ok(json!({ "ok": true }));
    }
    Err(into_resp(bad("Biên bản không cần xác nhận")))
}

async fn move_cancel(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_move(&svc, &u, mid).await?;
    let manage = svc.scope_of(&u).await.manage;
    let note = note_of(&b, false)?;
    let (ty, st) = (s_of(&m, "type"), s_of(&m, "status"));
    let pending_transfer = (ty == "allocate" || ty == "transfer") && st == "pending";
    let now = now_str();
    let nn = note.as_ref().map(|n| format!(" ({n})")).unwrap_or_default();
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    let mut notify_to: Option<i64> = None;
    if pending_transfer && manage {
        revert_items(&mut tx, &svc, &m, u.id, &format!("hủy biên bản {}{nn} — hoàn nguyên", s_of(&m, "code"))).await?;
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("cancelled")), ("decided_note", json!(note)), ("updated_at", json!(now))])).await?;
        notify_to = i_of(&m, "to_user_id");
    } else if ty == "repair" && st == "in_progress" && manage {
        for it in move_items(&svc, mid).await {
            let aid = i_of(&it, "asset_id").unwrap_or(0);
            if let Some(a) = get_asset(&svc, aid).await {
                if s_of(&a, "status") == "repairing" {
                    let bs = s_of(&it, "before_status");
                    let ns = if bs == "repairing" { "broken".to_string() } else { bs };
                    upd(&mut tx, "ast_assets", aid, &mp(vec![("status", json!(ns)), ("updated_at", json!(now))])).await?;
                }
            }
            hist_c(&mut tx, aid, u.id, "move.repair.cancel", &format!("hủy phiếu sửa chữa {}{nn}", s_of(&m, "code")), mid).await?;
        }
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("cancelled")), ("decided_note", json!(note)), ("updated_at", json!(now))])).await?;
    } else if ty == "report" && st == "pending" && (manage || i_of(&m, "created_by") == Some(u.id)) {
        upd(&mut tx, "ast_moves", mid, &mp(vec![("status", json!("cancelled")), ("decided_note", json!(note)), ("updated_at", json!(now))])).await?;
        for it in move_items(&svc, mid).await {
            hist_c(&mut tx, i_of(&it, "asset_id").unwrap_or(0), u.id, "move.report.cancel", &format!("rút báo cáo {}", s_of(&m, "code")), mid).await?;
        }
    } else {
        return Err(into_resp(forbidden("Không thể hủy biên bản này")));
    }
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    if let Some(t) = notify_to {
        notify_move(&svc, &m, &[t], "Biên bản bàn giao tài sản cho bạn đã bị hủy", note.as_deref(), u.id).await;
    }
    audit(&svc, u.id, "asset_move.cancel", "asset_move", Some(mid), &format!("Hủy biên bản {}", s_of(&m, "code")), Some(&json!({ "note": note }))).await;
    ok(json!({ "ok": true }))
}

async fn move_complete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let m = load_move(&svc, &u, mid).await?;
    if !svc.scope_of(&u).await.manage {
        return Err(into_resp(forbidden("Bạn không có quyền thực hiện thao tác này")));
    }
    if s_of(&m, "type") != "repair" || s_of(&m, "status") != "in_progress" {
        return Err(into_resp(bad("Chỉ hoàn thành phiếu sửa chữa, bảo dưỡng đang thực hiện")));
    }
    let f = |name: &'static str, label: &'static str, t: T, required: bool| F { name, label, t, required };
    let specs = vec![
        f("finish_date", "Ngày hoàn thành", T::D, false), f("cost", "Chi phí thực tế", T::I(0, 10_000_000_000_000), false),
        f("result", "result", T::S(2000), false), f("outcome", "Kết quả", T::E(&["fixed", "maintained", "unfixable"]), true),
        f("propose_disposal", "propose_disposal", T::B, false),
    ];
    let data = to_map(collect(&b, &specs, false).map_err(verr)?);
    let finish = gs(&data, "finish_date").unwrap_or(today_str());
    if finish < s_of(&m, "move_date") {
        return Err(into_resp(bad("Ngày hoàn thành không được trước ngày lập phiếu")));
    }
    let outcome = gs(&data, "outcome").unwrap_or_default();
    let propose = data.get("propose_disposal").and_then(|v| v.as_i64()) == Some(1);
    let cost = data.get("cost").cloned().filter(|v| !v.is_null());
    let result = gs(&data, "result");
    let rk = s_of(&m, "repair_kind");
    let now = now_str();
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    for it in move_items(&svc, mid).await {
        let aid = i_of(&it, "asset_id").unwrap_or(0);
        let Some(a) = get_asset(&svc, aid).await else { continue };
        let cur = s_of(&a, "status");
        let bs = s_of(&it, "before_status");
        let mut status = cur.clone();
        if outcome == "unfixable" {
            status = if propose { "pending_disposal".into() } else { "broken".into() };
        } else if ["broken", "repairing"].contains(&cur.as_str()) || ["broken", "repairing"].contains(&bs.as_str()) {
            status = if i_of(&a, "holder_id").is_some() || i_of(&a, "department_id").is_some() { "in_use".into() } else { "unused".into() };
        }
        let months = a["maintenance_months"].as_i64().filter(|n| *n != 0).or(sqlx::query_scalar::<_, Option<i64>>("SELECT maintenance_months FROM ast_categories WHERE id = ?").bind(i_of(&a, "category_id")).fetch_optional(&svc.db).await.ok().flatten().flatten().filter(|n| *n != 0));
        let next = match months { Some(mo) => json!(add_months(&finish, mo)), None => a["next_maintenance_date"].clone() };
        upd(&mut tx, "ast_assets", aid, &mp(vec![("status", json!(status)), ("last_maintenance_date", json!(finish)), ("next_maintenance_date", next), ("maintenance_notified_for", Value::Null), ("updated_at", json!(now))])).await?;
        upd(&mut tx, "ast_move_items", i_of(&it, "id").unwrap_or(0), &mp(vec![("after_status", json!(status))])).await?;
        let ctext = cost.as_ref().and_then(|c| c.as_f64()).map(|c| format!(" — chi phí {}", crate::assets::fmt_money(Some(c)))).unwrap_or_default();
        let rtext = result.as_ref().map(|r| format!(" ({r})")).unwrap_or_default();
        hist_c(&mut tx, aid, u.id, "move.repair.complete", &format!("hoàn thành {}: {}{ctext}{rtext}", if rk == "repair" { "sửa chữa" } else { "bảo dưỡng" }, lbl(OUTCOME, &outcome)), mid).await?;
    }
    upd(&mut tx, "ast_moves", mid, &mp(vec![
        ("status", json!("done")), ("finish_date", json!(finish)), ("cost", cost.clone().unwrap_or(m["cost"].clone())), ("result", json!(result)),
        ("outcome", json!(outcome)), ("confirmed_by", json!(u.id)), ("confirmed_at", json!(now)), ("updated_at", json!(now)),
    ])).await?;
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    let mut who: Vec<i64> = rows_of(&svc, "SELECT DISTINCT a.holder_id FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ? AND a.holder_id IS NOT NULL", &[mid]).await.iter().filter_map(|r| i_of(r, "holder_id")).collect();
    who.push(i_of(&m, "created_by").unwrap_or(0));
    notify_move(&svc, &m, &who, &format!("Hoàn thành {} tài sản", if rk == "repair" { "sửa chữa" } else { "bảo dưỡng" }), Some(&lbl(OUTCOME, &outcome)), u.id).await;
    audit(&svc, u.id, "asset_move.complete", "asset_move", Some(mid), &format!("Hoàn thành phiếu {}: {}", s_of(&m, "code"), lbl(OUTCOME, &outcome)), Some(&Value::Object(data))).await;
    ok(json!({ "ok": true }))
}

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/assets/moves", get(moves_list).post(move_create))
        .route("/api/assets/moves/{mid}", get(move_detail).put(move_update))
        .route("/api/assets/moves/{mid}/confirm", post(move_confirm))
        .route("/api/assets/moves/{mid}/reject", post(move_reject))
        .route("/api/assets/moves/{mid}/cancel", post(move_cancel))
        .route("/api/assets/moves/{mid}/complete", post(move_complete))
}
