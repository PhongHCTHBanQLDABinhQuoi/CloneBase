//! assets — routes danh mục (meta, loại tài sản, địa điểm, nguồn hình thành, cấu hình đọc).
//! Các tuyến còn lại của `/api/assets/*` (sổ, biến động, kiểm kê, báo cáo, CSV, QR, ghi cấu hình) chuyển Node.

use crate::assets::{AssetService, PERM_MANAGE};
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;

pub(crate) type Svc = Extension<AssetService>;

pub(crate) const STATUS: &[(&str, &str)] = &[
    ("in_use", "Đang sử dụng"),
    ("unused", "Chưa sử dụng"),
    ("broken", "Hỏng"),
    ("repairing", "Đang sửa chữa"),
    ("pending_disposal", "Chờ thanh lý"),
    ("disposed", "Đã thanh lý"),
    ("lost", "Mất"),
];
pub(crate) const KIND: &[(&str, &str)] = &[("fixed", "Tài sản cố định"), ("tool", "Công cụ, dụng cụ")];
pub(crate) const MOVE_TYPE: &[(&str, &str)] = &[
    ("allocate", "Cấp phát, bàn giao"),
    ("revoke", "Thu hồi"),
    ("transfer", "Điều chuyển"),
    ("repair", "Sửa chữa, bảo dưỡng"),
    ("dispose", "Thanh lý"),
    ("report", "Báo hỏng, mất"),
];
pub(crate) const MOVE_STATUS: &[(&str, &str)] =
    &[("pending", "Chờ xác nhận"), ("in_progress", "Đang thực hiện"), ("done", "Hoàn thành"), ("rejected", "Từ chối"), ("cancelled", "Đã hủy")];
pub(crate) const AUDIT_RESULT: &[(&str, &str)] =
    &[("pending", "Chưa kiểm"), ("found", "Có"), ("missing", "Không có"), ("broken", "Hỏng"), ("surplus", "Thừa")];
pub(crate) const FIRST_YEAR_RULES: &[(&str, &str)] = &[
    ("full", "Năm đưa vào sử dụng tính đủ hao mòn cả năm"),
    ("months", "Năm đưa vào sử dụng (và năm ghi giảm) tính theo số tháng sử dụng"),
    ("next_year", "Năm đưa vào sử dụng chưa tính, bắt đầu tính từ năm sau"),
];

pub(crate) fn obj(pairs: &[(&str, &str)]) -> Value {
    Value::Object(pairs.iter().map(|(k, v)| (k.to_string(), json!(v))).collect::<Map<_, _>>())
}

// ── cấu hình ──────────────────────────────────────────────────────────────────────────────────
pub(crate) fn default_of(k: &str) -> Value {
    match k {
        "code_pattern" => json!("{prefix}-{yyyy}-{seq:4}"),
        "first_year_rule" => json!("full"),
        "fixed_threshold" => json!(10000000),
        "maintenance_remind_days" => json!(7),
        "qr_base_url" => json!(""),
        "place_name" => json!(platform_core::cau_hinh::DIA_DANH_MAC_DINH),
        _ => Value::Null, // store_location_id
    }
}
pub(crate) const CFG_KEYS: &[&str] = &["code_pattern", "first_year_rule", "fixed_threshold", "maintenance_remind_days", "store_location_id", "qr_base_url", "place_name"];

pub(crate) async fn settings_json(svc: &AssetService) -> Value {
    let mut m = Map::new();
    for k in CFG_KEYS {
        let raw: Option<String> =
            sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(format!("assets.{k}")).fetch_optional(&svc.db).await.ok().flatten();
        let v = match raw {
            Some(s) => serde_json::from_str::<Value>(&s).unwrap_or(Value::String(s)),
            None => Value::Null,
        };
        let empty = v.is_null() || v.as_str() == Some("");
        let v = match (empty, *k) {
            (true, "place_name") => json!(platform_core::cau_hinh::dia_danh(&svc.db, None).await),
            (true, _) => default_of(k),
            _ => v,
        };
        m.insert(k.to_string(), v);
    }
    Value::Object(m)
}

// ── danh sách ─────────────────────────────────────────────────────────────────────────────────
pub(crate) async fn list_rows(svc: &AssetService, sql: &str) -> Vec<Value> {
    sqlx::query(sqlx::AssertSqlSafe(sql.to_string())).fetch_all(&svc.db).await.map(|rs| rs.iter().map(row_json).collect()).unwrap_or_default()
}
pub(crate) async fn list_categories(svc: &AssetService, all: bool) -> Vec<Value> {
    list_rows(
        svc,
        &format!(
            "SELECT c.*, (SELECT COUNT(*) FROM ast_assets a WHERE a.category_id = c.id AND a.deleted_at IS NULL) AS asset_count \
             FROM ast_categories c WHERE c.deleted_at IS NULL {} ORDER BY c.sort_order, c.name",
            if all { "" } else { "AND c.active = 1" }
        ),
    )
    .await
}
pub(crate) async fn list_locations(svc: &AssetService, all: bool) -> Vec<Value> {
    list_rows(
        svc,
        &format!(
            "SELECT l.*, d.name AS department_name, (SELECT COUNT(*) FROM ast_assets a WHERE a.location_id = l.id AND a.deleted_at IS NULL) AS asset_count \
             FROM ast_locations l LEFT JOIN departments d ON d.id = l.department_id WHERE l.deleted_at IS NULL {} ORDER BY l.sort_order, l.name",
            if all { "" } else { "AND l.active = 1" }
        ),
    )
    .await
}
pub(crate) async fn list_sources(svc: &AssetService, all: bool) -> Vec<Value> {
    list_rows(
        svc,
        &format!(
            "SELECT s.*, (SELECT COUNT(*) FROM ast_assets a WHERE a.source_id = s.id AND a.deleted_at IS NULL) AS asset_count \
             FROM ast_sources s WHERE s.deleted_at IS NULL {} ORDER BY s.sort_order, s.name",
            if all { "" } else { "AND s.active = 1" }
        ),
    )
    .await
}

pub(crate) fn all_flag(q: &HashMap<String, String>) -> bool {
    q.get("all").map(|s| s == "1").unwrap_or(false)
}

pub(crate) async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let s = svc.scope_of(&u).await;
    let all = all_flag(&q) && s.manage;
    let audit_member: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM ast_audits au WHERE au.deleted_at IS NULL AND (au.leader_id = ? OR EXISTS (SELECT 1 FROM ast_audit_members m WHERE m.audit_id = au.id AND m.user_id = ?))",
    )
    .bind(u.id)
    .bind(u.id)
    .fetch_one(&svc.db)
    .await
    .unwrap_or(0);
    let year: i64 = today_str().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    ok(json!({
        "status": obj(STATUS), "kind": obj(KIND), "moveType": obj(MOVE_TYPE), "moveStatus": obj(MOVE_STATUS),
        "auditResult": obj(AUDIT_RESULT), "firstYearRules": obj(FIRST_YEAR_RULES),
        "categories": list_categories(&svc, all).await, "locations": list_locations(&svc, all).await, "sources": list_sources(&svc, all).await,
        "settings": settings_json(&svc).await,
        "perm": { "manage": s.manage, "all": s.all, "deptIds": s.dept_ids, "report": s.all || !s.dept_ids.is_empty() },
        "audit_member": audit_member, "year": year,
    }))
}

// ── kiểm dữ liệu vào ──────────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy)]
pub(crate) enum T {
    S(usize),             // chuỗi, độ dài tối đa
    Sp(usize, fn(&str) -> bool), // chuỗi + kiểm mẫu
    N(f64, f64),          // số thực
    I(i64, i64),          // số nguyên
    B,                    // bool → 0/1
    D,                    // ngày YYYY-MM-DD
    E(&'static [&'static str]),
}
pub(crate) struct F {
    pub(crate) name: &'static str,
    pub(crate) label: &'static str,
    pub(crate) t: T,
    pub(crate) required: bool,
}
pub(crate) enum V {
    Null,
    Int(i64),
    Real(f64),
    Text(String),
}

pub(crate) fn num_of(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        Value::Bool(b) => Some(*b as i64 as f64),
        _ => None,
    }
}

/// Giống `validate` của Node: vắng ⇒ bỏ qua (partial hoặc không bắt buộc) / lỗi; "" (không phải chuỗi) hoặc null ⇒ NULL.
pub(crate) fn collect(b: &Value, specs: &[F], partial: bool) -> Result<Vec<(&'static str, V)>, (&'static str, String)> {
    let mut out = vec![];
    for f in specs {
        let raw = match b.get(f.name) {
            None => {
                if !partial && f.required {
                    return Err((f.name, format!("{} là bắt buộc", f.label)));
                }
                continue;
            }
            Some(v) => v,
        };
        let is_str = matches!(f.t, T::S(_) | T::Sp(..));
        if raw.is_null() || (!is_str && raw.as_str() == Some("")) {
            if f.required {
                return Err((f.name, format!("{} là bắt buộc", f.label)));
            }
            out.push((f.name, V::Null));
            continue;
        }
        let v = raw;
        out.push((
            f.name,
            match f.t {
                T::S(_) | T::Sp(..) => {
                    let s = match v {
                        Value::String(s) => s.trim().to_string(),
                        other => other.to_string().trim_matches('"').to_string(),
                    };
                    if f.required && s.is_empty() {
                        return Err((f.name, format!("{} là bắt buộc", f.label)));
                    }
                    let max = match f.t { T::S(m) | T::Sp(m, _) => m, _ => 0 };
                    if max > 0 && s.chars().count() > max {
                        return Err((f.name, format!("{} tối đa {max} ký tự", f.label)));
                    }
                    if let T::Sp(_, pat) = f.t {
                        if !s.is_empty() && !pat(&s) {
                            return Err((f.name, format!("{} không đúng định dạng", f.label)));
                        }
                    }
                    V::Text(s)
                }
                T::N(lo, hi) => {
                    let n = num_of(v).ok_or_else(|| (f.name, format!("{} phải là số", f.label)))?;
                    if n < lo {
                        return Err((f.name, format!("{} tối thiểu {lo}", f.label)));
                    }
                    if n > hi {
                        return Err((f.name, format!("{} tối đa {hi}", f.label)));
                    }
                    V::Real(n)
                }
                T::I(lo, hi) => {
                    let n = num_of(v).filter(|n| n.fract() == 0.0).ok_or_else(|| (f.name, format!("{} phải là số nguyên", f.label)))? as i64;
                    if n < lo {
                        return Err((f.name, format!("{} tối thiểu {lo}", f.label)));
                    }
                    if n > hi {
                        return Err((f.name, format!("{} tối đa {hi}", f.label)));
                    }
                    V::Int(n)
                }
                T::B => V::Int(match v {
                    Value::Bool(x) => *x as i64,
                    Value::Number(n) => (n.as_f64() == Some(1.0)) as i64,
                    Value::String(s) => matches!(s.as_str(), "1" | "true" | "on") as i64,
                    _ => 0,
                }),
                T::D => {
                    let s: String = v.as_str().map(String::from).unwrap_or_else(|| v.to_string()).chars().take(10).collect();
                    let ok = s.len() == 10 && s.char_indices().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
                    if !ok {
                        return Err((f.name, format!("{} không phải ngày hợp lệ", f.label)));
                    }
                    V::Text(s)
                }
                T::E(vals) => {
                    let s = v.as_str().unwrap_or("");
                    if !vals.contains(&s) {
                        return Err((f.name, format!("{} không hợp lệ", f.label)));
                    }
                    V::Text(s.to_string())
                }
            },
        ));
    }
    Ok(out)
}

pub(crate) fn verr(e: (&'static str, String)) -> Response {
    (axum::http::StatusCode::BAD_REQUEST, Json(json!({ "error": e.1, "details": { e.0: e.1 } }))).into_response()
}
pub(crate) fn get_text<'a>(d: &'a [(&'static str, V)], k: &str) -> Option<&'a str> {
    d.iter().find(|(n, _)| *n == k).and_then(|(_, v)| if let V::Text(s) = v { Some(s.as_str()) } else { None })
}
pub(crate) fn put_text(d: &mut Vec<(&'static str, V)>, k: &'static str, s: String) {
    d.retain(|(n, _)| *n != k);
    d.push((k, V::Text(s)));
}

pub(crate) fn bind_v(qb: &mut QueryBuilder<Sqlite>, v: V) {
    match v {
        V::Null => {
            qb.push_bind(Option::<String>::None);
        }
        V::Int(i) => {
            qb.push_bind(i);
        }
        V::Real(f) => {
            qb.push_bind(f);
        }
        V::Text(s) => {
            qb.push_bind(s);
        }
    }
}

pub(crate) async fn insert_row(svc: &AssetService, table: &'static str, mut d: Vec<(&'static str, V)>, uid: i64) -> Result<i64, Response> {
    if !d.iter().any(|(n, _)| *n == "active") {
        d.push(("active", V::Int(1)));
    }
    let now = now_str();
    d.push(("created_by", V::Int(uid)));
    d.push(("created_at", V::Text(now.clone())));
    d.push(("updated_at", V::Text(now)));
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("INSERT INTO {table} ("));
    let mut sep = qb.separated(", ");
    for (n, _) in &d {
        sep.push(*n);
    }
    qb.push(") VALUES (");
    let n = d.len();
    for (i, (_, v)) in d.into_iter().enumerate() {
        bind_v(&mut qb, v);
        if i + 1 < n {
            qb.push(", ");
        }
    }
    qb.push(") RETURNING id");
    qb.build_query_scalar::<i64>().fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))
}

pub(crate) async fn update_row(svc: &AssetService, table: &'static str, id: i64, mut d: Vec<(&'static str, V)>) -> Result<(), Response> {
    d.push(("updated_at", V::Text(now_str())));
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("UPDATE {table} SET "));
    let n = d.len();
    for (i, (name, v)) in d.into_iter().enumerate() {
        qb.push(format!("{name} = "));
        bind_v(&mut qb, v);
        if i + 1 < n {
            qb.push(", ");
        }
    }
    qb.push(" WHERE id = ").push_bind(id);
    qb.build().execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    Ok(())
}

use axum::response::{IntoResponse, Response};

pub(crate) async fn audit(svc: &AssetService, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<&Value>) {
    let _ = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(uid)
        .bind(action)
        .bind(entity)
        .bind(id)
        .bind(summary.chars().take(500).collect::<String>())
        .bind(data.map(|d| d.to_string().chars().take(20000).collect::<String>()))
        .bind(now_str())
        .execute(&svc.db)
        .await;
    svc.emit_change(uid, action, entity, id);
}

pub(crate) async fn need_manage(svc: &AssetService, u: &platform_core::User) -> Result<(), Response> {
    if u.can(PERM_MANAGE) {
        Ok(())
    } else {
        let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
        Err(into_resp(forbidden(&format!("Chỉ người quản lý tài sản ({phong}) được thực hiện"))))
    }
}

pub(crate) async fn row_by_id(svc: &AssetService, table: &str, id: i64) -> Option<Value> {
    sqlx::query(sqlx::AssertSqlSafe(format!("SELECT * FROM {table} WHERE id = ? AND deleted_at IS NULL"))).bind(id).fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r))
}
pub(crate) fn s_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
pub(crate) async fn count_used(svc: &AssetService, col: &str, id: i64) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM ast_assets WHERE {col} = ? AND deleted_at IS NULL"))).bind(id).fetch_one(&svc.db).await.unwrap_or(0)
}

// ── loại tài sản ──────────────────────────────────────────────────────────────────────────────
pub(crate) fn cat_specs() -> Vec<F> {
    vec![
        F { name: "code", label: "Mã loại", t: T::S(20), required: true },
        F { name: "name", label: "Tên loại tài sản", t: T::S(200), required: true },
        F { name: "kind", label: "Phân loại", t: T::E(&["fixed", "tool"]), required: true },
        F { name: "code_prefix", label: "Tiền tố mã", t: T::S(20), required: false },
        F { name: "useful_life_years", label: "Thời gian sử dụng", t: T::N(0.0, 200.0), required: false },
        F { name: "depreciation_rate", label: "Tỷ lệ hao mòn", t: T::N(0.0, 100.0), required: false },
        F { name: "maintenance_months", label: "Chu kỳ bảo dưỡng", t: T::I(0, 120), required: false },
        F { name: "unit", label: "Đơn vị", t: T::S(30), required: false },
        F { name: "description", label: "Mô tả", t: T::S(2000), required: false },
        F { name: "sort_order", label: "Thứ tự", t: T::I(i64::MIN, i64::MAX), required: false },
        F { name: "active", label: "Đang dùng", t: T::B, required: false },
    ]
}
pub(crate) fn code_ok(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
}
pub(crate) fn norm_cat(d: &mut Vec<(&'static str, V)>) -> Result<(), String> {
    for (k, label) in [("code", "Mã loại"), ("code_prefix", "Tiền tố mã")] {
        if let Some(s) = get_text(d, k) {
            if !code_ok(s) {
                return Err(format!("{label} chỉ gồm chữ, số, . _ -"));
            }
            let up = s.to_uppercase();
            put_text(d, if k == "code" { "code" } else { "code_prefix" }, up);
        }
    }
    let life = d.iter().find(|(n, _)| *n == "useful_life_years").and_then(|(_, v)| if let V::Real(x) = v { Some(*x) } else { None });
    let has_rate = d.iter().any(|(n, v)| *n == "depreciation_rate" && !matches!(v, V::Null));
    if let Some(l) = life.filter(|l| *l > 0.0) {
        if !has_rate {
            d.retain(|(n, _)| *n != "depreciation_rate");
            d.push(("depreciation_rate", V::Real((100.0 / l * 100.0).round() / 100.0)));
        }
    }
    Ok(())
}
pub(crate) async fn cat_dup(svc: &AssetService, code: &str, except: i64) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM ast_categories WHERE code = ? AND deleted_at IS NULL AND id <> ?")
        .bind(code)
        .bind(except)
        .fetch_one(&svc.db)
        .await
        .unwrap_or(0)
        > 0
}

pub(crate) async fn cats_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(Value::Array(list_categories(&svc, all_flag(&q)).await))
}
pub(crate) async fn cat_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let mut d = collect(&b, &cat_specs(), false).map_err(verr)?;
    norm_cat(&mut d).map_err(|m| into_resp(bad(m)))?;
    let code = get_text(&d, "code").unwrap_or("").to_string();
    if cat_dup(&svc, &code, 0).await {
        return Err(into_resp(bad(format!("Mã loại {code} đã tồn tại"))));
    }
    let id = insert_row(&svc, "ast_categories", d, u.id).await?;
    audit(&svc, u.id, "asset_category.create", "asset_category", Some(id), &format!("Thêm loại tài sản {}", s_of(&b, "name")), Some(&b)).await;
    ok(json!({ "id": id }))
}
pub(crate) async fn cat_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let c = row_by_id(&svc, "ast_categories", cid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy loại tài sản")))?;
    let mut d = collect(&b, &cat_specs(), true).map_err(verr)?;
    norm_cat(&mut d).map_err(|m| into_resp(bad(m)))?;
    if let Some(code) = get_text(&d, "code") {
        if code != s_of(&c, "code") && cat_dup(&svc, code, cid).await {
            return Err(into_resp(bad(format!("Mã loại {code} đã tồn tại"))));
        }
    }
    let new_kind = get_text(&d, "kind").map(|s| s.to_string());
    let mut tx = svc.db.begin().await.map_err(|e| into_resp(db_err(e)))?;
    {
        d.push(("updated_at", V::Text(now_str())));
        let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE ast_categories SET ");
        let n = d.len();
        for (i, (name, v)) in d.into_iter().enumerate() {
            qb.push(format!("{name} = "));
            bind_v(&mut qb, v);
            if i + 1 < n {
                qb.push(", ");
            }
        }
        qb.push(" WHERE id = ").push_bind(cid);
        qb.build().execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    }
    if let Some(k) = new_kind.filter(|k| *k != s_of(&c, "kind")) {
        sqlx::query("UPDATE ast_assets SET kind = ?, updated_at = ? WHERE category_id = ?").bind(k).bind(now_str()).bind(cid).execute(&mut *tx).await.map_err(|e| into_resp(db_err(e)))?;
    }
    tx.commit().await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_category.update", "asset_category", Some(cid), &format!("Cập nhật loại tài sản {}", s_of(&c, "name")), Some(&b)).await;
    ok(json!({ "ok": true }))
}
pub(crate) async fn cat_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let c = row_by_id(&svc, "ast_categories", cid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    if count_used(&svc, "category_id", cid).await > 0 {
        return Err(into_resp(bad("Loại này đang có tài sản — chỉ có thể ngừng sử dụng (bỏ chọn \"Đang dùng\")")));
    }
    sqlx::query("UPDATE ast_categories SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(cid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_category.delete", "asset_category", Some(cid), &format!("Xóa loại tài sản {}", s_of(&c, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── địa điểm ──────────────────────────────────────────────────────────────────────────────────
pub(crate) fn loc_specs() -> Vec<F> {
    vec![
        F { name: "name", label: "Tên địa điểm", t: T::S(200), required: true },
        F { name: "code", label: "Mã", t: T::S(30), required: false },
        F { name: "department_id", label: "Phòng", t: T::I(1, i64::MAX), required: false },
        F { name: "is_store", label: "Kho", t: T::B, required: false },
        F { name: "description", label: "Mô tả", t: T::S(1000), required: false },
        F { name: "sort_order", label: "Thứ tự", t: T::I(i64::MIN, i64::MAX), required: false },
        F { name: "active", label: "Đang dùng", t: T::B, required: false },
    ]
}
pub(crate) async fn locs_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(Value::Array(list_locations(&svc, all_flag(&q)).await))
}
pub(crate) async fn loc_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let d = collect(&b, &loc_specs(), false).map_err(verr)?;
    let id = insert_row(&svc, "ast_locations", d, u.id).await?;
    audit(&svc, u.id, "asset_location.create", "asset_location", Some(id), &format!("Thêm địa điểm {}", s_of(&b, "name")), None).await;
    ok(json!({ "id": id }))
}
pub(crate) async fn loc_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let l = row_by_id(&svc, "ast_locations", lid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy địa điểm")))?;
    let d = collect(&b, &loc_specs(), true).map_err(verr)?;
    update_row(&svc, "ast_locations", lid, d).await?;
    audit(&svc, u.id, "asset_location.update", "asset_location", Some(lid), &format!("Cập nhật địa điểm {}", s_of(&l, "name")), Some(&b)).await;
    ok(json!({ "ok": true }))
}
pub(crate) async fn loc_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let l = row_by_id(&svc, "ast_locations", lid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    if count_used(&svc, "location_id", lid).await > 0 {
        return Err(into_resp(bad("Địa điểm đang có tài sản — chỉ có thể ngừng sử dụng")));
    }
    sqlx::query("UPDATE ast_locations SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(lid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_location.delete", "asset_location", Some(lid), &format!("Xóa địa điểm {}", s_of(&l, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── nguồn hình thành ──────────────────────────────────────────────────────────────────────────
pub(crate) fn src_specs() -> Vec<F> {
    vec![
        F { name: "code", label: "Mã nguồn", t: T::S(20), required: true },
        F { name: "name", label: "Tên nguồn", t: T::S(200), required: true },
        F { name: "description", label: "Mô tả", t: T::S(1000), required: false },
        F { name: "sort_order", label: "Thứ tự", t: T::I(i64::MIN, i64::MAX), required: false },
        F { name: "active", label: "Đang dùng", t: T::B, required: false },
    ]
}
pub(crate) async fn srcs_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(Value::Array(list_sources(&svc, all_flag(&q)).await))
}
pub(crate) async fn src_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let d = collect(&b, &src_specs(), false).map_err(verr)?;
    let id = insert_row(&svc, "ast_sources", d, u.id).await?;
    audit(&svc, u.id, "asset_source.create", "asset_source", Some(id), &format!("Thêm nguồn hình thành {}", s_of(&b, "name")), None).await;
    ok(json!({ "id": id }))
}
pub(crate) async fn src_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(sid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let s = row_by_id(&svc, "ast_sources", sid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy nguồn hình thành")))?;
    let d = collect(&b, &src_specs(), true).map_err(verr)?;
    update_row(&svc, "ast_sources", sid, d).await?;
    audit(&svc, u.id, "asset_source.update", "asset_source", Some(sid), &format!("Cập nhật nguồn {}", s_of(&s, "name")), Some(&b)).await;
    ok(json!({ "ok": true }))
}
pub(crate) async fn src_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(sid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let s = row_by_id(&svc, "ast_sources", sid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    if count_used(&svc, "source_id", sid).await > 0 {
        return Err(into_resp(bad("Nguồn đang được dùng — chỉ có thể ngừng sử dụng")));
    }
    sqlx::query("UPDATE ast_sources SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(sid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_source.delete", "asset_source", Some(sid), &format!("Xóa nguồn {}", s_of(&s, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── sổ tài sản (đọc): danh sách, tra mã ───────────────────────────────────────────────────────
pub(crate) const ASSET_SELECT: &str = "SELECT a.*, c.name AS category_name, c.code AS category_code, c.depreciation_rate AS cat_rate, \
    c.useful_life_years AS cat_life, c.maintenance_months AS cat_maint, \
    d.name AS department_name, u.full_name AS holder_name, l.name AS location_name, s.name AS source_name \
  FROM ast_assets a \
  LEFT JOIN ast_categories c ON c.id = a.category_id LEFT JOIN departments d ON d.id = a.department_id \
  LEFT JOIN users u ON u.id = a.holder_id LEFT JOIN ast_locations l ON l.id = a.location_id LEFT JOIN ast_sources s ON s.id = a.source_id";

pub(crate) fn f64_of(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}
pub(crate) fn label_of(tbl: &[(&str, &str)], k: &str) -> String {
    tbl.iter().find(|(a, _)| *a == k).map(|(_, b)| b.to_string()).unwrap_or_else(|| k.to_string())
}

/// Gắn hao mòn/giá trị còn lại + nhãn vào từng hàng (giống `decorate` của Node).
pub(crate) async fn decorate(svc: &AssetService, rows: &mut [Value], year: i64, labels: bool) {
    let rule = {
        let cfg = settings_json(svc).await;
        cfg.get("first_year_rule").and_then(|v| v.as_str()).unwrap_or("full").to_string()
    };
    let mut closed: HashMap<i64, HashMap<i64, (f64, f64)>> = HashMap::new();
    if let Ok(rs) = sqlx::query("SELECT asset_id, year, amount, accumulated FROM ast_depreciation").fetch_all(&svc.db).await {
        use sqlx::Row;
        for r in rs {
            let n = |i: usize| r.try_get::<f64, _>(i).or_else(|_| r.try_get::<i64, _>(i).map(|x| x as f64)).unwrap_or(0.0);
            closed.entry(r.get::<i64, _>(0)).or_default().insert(r.get::<i64, _>(1), (n(2), n(3)));
        }
    }
    let empty = HashMap::new();
    let due = today_str();
    for a in rows.iter_mut() {
        let id = a.get("id").and_then(|x| x.as_i64()).unwrap_or(0);
        let fin = crate::assets::AssetFin {
            id,
            original_cost: f64_of(a, "original_cost").unwrap_or(0.0),
            rate: f64_of(a, "depreciation_rate").or_else(|| f64_of(a, "cat_rate")).unwrap_or(0.0),
            in_use_date: a.get("in_use_date").and_then(|x| x.as_str()).map(String::from),
            purchase_date: a.get("purchase_date").and_then(|x| x.as_str()).map(String::from),
            decrease_date: a.get("decrease_date").and_then(|x| x.as_str()).map(String::from),
            opening_depreciation: f64_of(a, "opening_depreciation"),
            opening_year: a.get("opening_year").and_then(|x| x.as_i64()),
        };
        let sc = crate::assets::schedule(&fin, year, closed.get(&id).unwrap_or(&empty), &rule);
        let status = a.get("status").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let kind = a.get("kind").and_then(|x| x.as_str()).unwrap_or("").to_string();
        let next_m = a.get("next_maintenance_date").and_then(|x| x.as_str()).map(String::from);
        let m = a.as_object_mut().unwrap();
        m.insert("rate".into(), json!(sc.rate));
        m.insert("annual_amount".into(), json!(sc.annual));
        m.insert("accumulated".into(), json!(sc.accumulated));
        m.insert("remaining".into(), json!(sc.remaining));
        m.insert("amount_year".into(), json!(sc.amount_year));
        m.insert("accumulated_begin".into(), json!(sc.accumulated_begin));
        m.insert("value_year".into(), json!(year));
        if labels {
            m.insert("status_label".into(), json!(label_of(STATUS, &status)));
            m.insert("kind_label".into(), json!(label_of(KIND, &kind)));
            let on_book = crate::assets::ON_BOOK.contains(&status.as_str());
            m.insert("maintenance_due".into(), json!(next_m.map_or(false, |d| d <= due) && on_book));
        }
    }
}

pub(crate) fn int_q(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|s| s.trim().parse().ok()).filter(|n: &i64| *n != 0)
}

pub(crate) async fn assets_list(
    axum::extract::State(st): axum::extract::State<crate::AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Query(q): Query<HashMap<String, String>>,
    req: axum::extract::Request,
) -> axum::response::Response {
    if q.get("format").is_some() {
        return crate::proxy::proxy_handler(axum::extract::State(st), req).await;
    }
    match assets_list_inner(&svc, &u, &q).await {
        Ok(r) | Err(r) => r,
    }
}

pub(crate) async fn list_qb(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> QueryBuilder<Sqlite> {
    let sc = svc.scope_of(u).await;
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(format!("{ASSET_SELECT} WHERE a.deleted_at IS NULL AND "));
    if sc.all {
        qb.push("1=1");
    } else {
        qb.push("(a.holder_id = ").push_bind(u.id);
        if !sc.dept_ids.is_empty() {
            qb.push(" OR a.department_id IN (");
            let mut sp = qb.separated(", ");
            for d in &sc.dept_ids {
                sp.push_bind(*d);
            }
            qb.push(")");
        }
        qb.push(")");
    }
    match q.get("scope").map(|s| s.as_str()) {
        Some("mine") => {
            qb.push(" AND a.holder_id = ").push_bind(u.id);
        }
        Some("dept") => {
            if u.managed_dept_ids.is_empty() {
                qb.push(" AND 0");
            } else {
                qb.push(" AND a.department_id IN (");
                let mut sp = qb.separated(", ");
                for d in &u.managed_dept_ids {
                    sp.push_bind(*d);
                }
                qb.push(")");
            }
        }
        _ => {}
    }
    let st = q.get("status").map(|s| s.as_str()).unwrap_or("");
    if st.is_empty() || st == "active" {
        qb.push(" AND a.status IN (");
        let mut sp = qb.separated(", ");
        for s in crate::assets::ON_BOOK {
            sp.push_bind(*s);
        }
        qb.push(")");
    } else if st != "all" {
        let list: Vec<&str> = st.split(',').filter(|s| STATUS.iter().any(|(k, _)| k == s)).collect();
        if !list.is_empty() {
            qb.push(" AND a.status IN (");
            let mut sp = qb.separated(", ");
            for s in list {
                sp.push_bind(s.to_string());
            }
            qb.push(")");
        }
    }
    if let Some(k) = q.get("kind").filter(|k| KIND.iter().any(|(a, _)| a == k)) {
        qb.push(" AND a.kind = ").push_bind(k.clone());
    }
    for (k, col) in [("category_id", "a.category_id"), ("department_id", "a.department_id"), ("location_id", "a.location_id"), ("holder_id", "a.holder_id"), ("source_id", "a.source_id")] {
        if q.get(k).map(|s| s.as_str()) == Some("none") {
            qb.push(format!(" AND {col} IS NULL"));
        } else if let Some(n) = int_q(q, k) {
            qb.push(format!(" AND {col} = ")).push_bind(n);
        }
    }
    if let Some(ids) = q.get("ids").filter(|s| !s.is_empty()) {
        let v: Vec<i64> = ids.split(',').filter_map(|x| x.trim().parse().ok()).filter(|n: &i64| *n != 0).take(2000).collect();
        if v.is_empty() {
            qb.push(" AND 0");
        } else {
            qb.push(" AND a.id IN (");
            let mut sp = qb.separated(", ");
            for n in v {
                sp.push_bind(n);
            }
            qb.push(")");
        }
    }
    if q.get("maintenance_due").map(|s| s.as_str()) == Some("1") {
        let days = settings_json(svc).await.get("maintenance_remind_days").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0);
        qb.push(" AND a.next_maintenance_date IS NOT NULL AND a.next_maintenance_date <= ").push_bind(crate::meetings::add_days(&today_str(), days));
        qb.push(" AND a.status IN ('in_use','unused','broken')");
    }
    if let Some(t) = q.get("q").map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let like = format!("%{t}%");
        qb.push(" AND (a.code LIKE ").push_bind(like.clone());
        for col in ["a.name", "a.serial_no", "a.spec", "a.note"] {
            qb.push(format!(" OR {col} LIKE ")).push_bind(like.clone());
        }
        qb.push(")");
    }
    qb
}

pub(crate) async fn assets_list_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
    let mut qb = list_qb(svc, u, q).await;
    let order = match q.get("sort").map(|s| s.as_str()) {
        Some("name") => "a.name",
        Some("cost") => "a.original_cost DESC",
        Some("in_use") => "a.in_use_date DESC",
        Some("created") => "a.id DESC",
        Some("dept") => "d.name, a.code",
        _ => "a.code",
    };
    qb.push(format!(" ORDER BY {order}"));
    let rs = qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let mut rows: Vec<Value> = rs.iter().map(row_json).collect();
    let year = int_q(q, "year").unwrap_or_else(|| today_str().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0));
    decorate(svc, &mut rows, year, true).await;
    let page = int_q(q, "page").unwrap_or(1).max(1);
    let size = int_q(q, "size").unwrap_or(50).clamp(1, 1000);
    let sum = |k: &str| rows.iter().map(|a| f64_of(a, k).unwrap_or(0.0)).sum::<f64>();
    let totals = json!({ "count": rows.len(), "quantity": sum("quantity"), "original_cost": sum("original_cost"), "accumulated": sum("accumulated"), "remaining": sum("remaining") });
    let total = rows.len();
    let items: Vec<Value> = rows.into_iter().skip(((page - 1) * size) as usize).take(size as usize).collect();
    ok(json!({ "items": items, "total": total, "page": page, "size": size, "totals": totals, "year": year }))
}

/// Tầng 2: quản lý/giữ/phòng quản lý, người từng giao-nhận-báo hỏng, tổ kiểm kê.
pub(crate) async fn can_view_asset(svc: &AssetService, u: &platform_core::User, a: &Value) -> bool {
    let sc = svc.scope_of(u).await;
    let holder = a.get("holder_id").and_then(|x| x.as_i64());
    let dept = a.get("department_id").and_then(|x| x.as_i64());
    if AssetService::can_view_basic(&sc, u.id, holder, dept) {
        return true;
    }
    let id = a.get("id").and_then(|x| x.as_i64()).unwrap_or(0);
    let moved: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.deleted_at IS NULL \
         AND (m.created_by = ? OR m.to_user_id = ? OR m.from_user_id = ? OR m.giver_id = ? OR m.receiver_id = ? OR i.from_holder_id = ?)",
    )
    .bind(id).bind(u.id).bind(u.id).bind(u.id).bind(u.id).bind(u.id).bind(u.id)
    .fetch_one(&svc.db).await.unwrap_or(0);
    if moved > 0 {
        return true;
    }
    sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*) FROM ast_audit_items it JOIN ast_audits au ON au.id = it.audit_id WHERE it.asset_id = ? AND au.deleted_at IS NULL \
         AND (au.leader_id = ? OR au.created_by = ? OR EXISTS (SELECT 1 FROM ast_audit_members m WHERE m.audit_id = au.id AND m.user_id = ?))",
    )
    .bind(id).bind(u.id).bind(u.id).bind(u.id)
    .fetch_one(&svc.db).await.unwrap_or(0)
        > 0
}

pub(crate) async fn asset_lookup(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    use crate::assets::{parse_code_input, CodeInput};
    let input = q.get("code").cloned().unwrap_or_default();
    let (row, shown) = match parse_code_input(&input) {
        CodeInput::Id(id) => (sqlx::query("SELECT * FROM ast_assets WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&svc.db).await, id.to_string()),
        CodeInput::Code(c) => (sqlx::query("SELECT * FROM ast_assets WHERE upper(code) = upper(?) AND deleted_at IS NULL").bind(c.clone()).fetch_optional(&svc.db).await, c),
        CodeInput::Empty => (Ok(None), String::new()),
    };
    let a = row.map_err(|e| into_resp(db_err(e)))?.map(|r| row_json(&r)).ok_or_else(|| into_resp(not_found(&format!("Không tìm thấy tài sản có mã {shown}"))))?;
    if !can_view_asset(&svc, &u, &a).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem tài sản này")));
    }
    ok(json!({ "id": a["id"], "code": a["code"], "name": a["name"] }))
}

pub(crate) async fn rows_of(svc: &AssetService, sql: &'static str, binds: &[i64]) -> Vec<Value> {
    let mut q = sqlx::query(sql);
    for b in binds {
        q = q.bind(*b);
    }
    q.fetch_all(&svc.db).await.map(|rs| rs.iter().map(row_json).collect()).unwrap_or_default()
}
pub(crate) async fn one_of(svc: &AssetService, sql: &'static str, binds: &[i64]) -> Value {
    rows_of(svc, sql, binds).await.into_iter().next().unwrap_or(Value::Null)
}

pub(crate) async fn asset_detail(
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Out {
    let mut a = one_of(&svc, "SELECT a.*, c.name AS category_name, c.code AS category_code, c.depreciation_rate AS cat_rate, c.useful_life_years AS cat_life, c.maintenance_months AS cat_maint, d.name AS department_name, u.full_name AS holder_name, l.name AS location_name, s.name AS source_name FROM ast_assets a LEFT JOIN ast_categories c ON c.id = a.category_id LEFT JOIN departments d ON d.id = a.department_id LEFT JOIN users u ON u.id = a.holder_id LEFT JOIN ast_locations l ON l.id = a.location_id LEFT JOIN ast_sources s ON s.id = a.source_id WHERE a.id = ? AND a.deleted_at IS NULL", &[id]).await;
    if a.is_null() {
        return Err(into_resp(not_found("Không tìm thấy tài sản")));
    }
    if !can_view_asset(&svc, &u, &a).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem tài sản này")));
    }
    let cfg = settings_json(&svc).await;
    let rule = cfg["first_year_rule"].as_str().unwrap_or("full").to_string();
    let cur_year: i64 = today_str().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let mut closed: HashMap<i64, (f64, f64)> = HashMap::new();
    for r in rows_of(&svc, "SELECT year, amount, accumulated FROM ast_depreciation WHERE asset_id = ?", &[id]).await {
        closed.insert(r["year"].as_i64().unwrap_or(0), (r["amount"].as_f64().unwrap_or(0.0), r["accumulated"].as_f64().unwrap_or(0.0)));
    }
    let fin = crate::assets::AssetFin {
        id,
        original_cost: f64_of(&a, "original_cost").unwrap_or(0.0),
        rate: f64_of(&a, "depreciation_rate").or_else(|| f64_of(&a, "cat_rate")).unwrap_or(0.0),
        in_use_date: a["in_use_date"].as_str().map(String::from),
        purchase_date: a["purchase_date"].as_str().map(String::from),
        decrease_date: a["decrease_date"].as_str().map(String::from),
        opening_depreciation: f64_of(&a, "opening_depreciation"),
        opening_year: a["opening_year"].as_i64(),
    };
    let start = fin.in_use_date.clone().or(fin.purchase_date.clone());
    let sy: i64 = start.as_deref().and_then(|s| s.get(..4)).and_then(|y| y.parse().ok()).unwrap_or(cur_year);
    let life = if fin.rate > 0.0 { (100.0 / fin.rate).ceil() as i64 + 1 } else { 0 };
    let to = (sy + 150).min(cur_year.max(sy + life));
    let mut full = crate::assets::schedule(&fin, to, &closed, &rule);
    if let Some(ey) = full.end_year {
        full.rows.retain(|x| x.year <= ey.max(cur_year));
    }
    let cur = crate::assets::schedule(&fin, cur_year, &closed, &rule);
    let opening = match (fin.opening_depreciation, fin.opening_year) {
        (Some(op), Some(oy)) if fin.rate > 0.0 && fin.original_cost > 0.0 && start.is_some() && oy > 0 => json!({ "year": oy, "accumulated": fin.original_cost.min(op.max(0.0)) }),
        _ => Value::Null,
    };
    let rows_json: Vec<Value> = full.rows.iter().map(|r| json!({ "year": r.year, "amount": r.amount, "accumulated": r.accumulated, "remaining": r.remaining, "closed": r.closed })).collect();
    let status = a["status"].as_str().unwrap_or("").to_string();
    let kind = a["kind"].as_str().unwrap_or("").to_string();
    let history = rows_of(&svc, "SELECT h.*, u.full_name AS user_name, m.code AS move_code FROM ast_history h LEFT JOIN users u ON u.id = h.user_id LEFT JOIN ast_moves m ON m.id = h.move_id WHERE h.asset_id = ? ORDER BY h.id DESC", &[id]).await;
    let mut moves = rows_of(&svc, "SELECT m.id, m.code, m.type, m.status, m.move_date, m.report_kind, m.repair_kind, m.cost, m.vendor, m.reason, m.created_at, m.to_user_id, tu.full_name AS to_user_name, td.name AS to_dept_name, i.before_status, i.after_status, i.from_holder_id, fu.full_name AS from_holder_name FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id LEFT JOIN users tu ON tu.id = m.to_user_id LEFT JOIN departments td ON td.id = m.to_dept_id LEFT JOIN users fu ON fu.id = i.from_holder_id WHERE i.asset_id = ? AND m.deleted_at IS NULL ORDER BY m.id DESC", &[id]).await;
    let mut repair_total = 0.0;
    for m in moves.iter_mut() {
        let (t, st) = (m["type"].as_str().unwrap_or("").to_string(), m["status"].as_str().unwrap_or("").to_string());
        if t == "repair" && st == "done" {
            repair_total += f64_of(m, "cost").unwrap_or(0.0);
        }
        let mo = m.as_object_mut().unwrap();
        mo.insert("type_label".into(), json!(label_of(MOVE_TYPE, &t)));
        mo.insert("status_label".into(), json!(label_of(MOVE_STATUS, &st)));
    }
    let audits = rows_of(&svc, "SELECT au.id, au.code, au.name, au.audit_date, au.status, it.result FROM ast_audit_items it JOIN ast_audits au ON au.id = it.audit_id WHERE it.asset_id = ? AND au.deleted_at IS NULL ORDER BY au.id DESC LIMIT 20", &[id]).await;
    let pending_move = match a["pending_move_id"].as_i64() {
        Some(pm) => one_of(&svc, "SELECT id, code, type, to_user_id, status FROM ast_moves WHERE id = ?", &[pm]).await,
        None => Value::Null,
    };
    let pending_report = one_of(&svc, "SELECT m.id, m.code, m.report_kind FROM ast_moves m JOIN ast_move_items i ON i.move_id = m.id WHERE i.asset_id = ? AND m.type = 'report' AND m.status = 'pending' AND m.deleted_at IS NULL LIMIT 1", &[id]).await;
    let base = match cfg["qr_base_url"].as_str().filter(|s| !s.is_empty()) {
        Some(b) => b.to_string(),
        None => format!("http://{}", headers.get("host").and_then(|h| h.to_str().ok()).unwrap_or("")),
    };
    let code = a["code"].as_str().unwrap_or("").to_string();
    let enc: String = code.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let maint = a["maintenance_months"].as_i64().filter(|n| *n != 0).or_else(|| a["cat_maint"].as_i64().filter(|n| *n != 0));
    let thr = cfg["fixed_threshold"].as_f64().or_else(|| cfg["fixed_threshold"].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0);
    let cost = fin.original_cost;
    let warn = if kind == "fixed" && thr > 0.0 && cost < thr { json!(format!("Nguyên giá thấp hơn ngưỡng tài sản cố định ({})", crate::assets::fmt_money(Some(thr)))) } else { Value::Null };
    let sc = svc.scope_of(&u).await;
    let on_book = crate::assets::ON_BOOK.contains(&status.as_str());
    let holder = a["holder_id"].as_i64();
    let dept = a["department_id"].as_i64();
    let can_report = sc.manage || holder == Some(u.id) || dept.map_or(false, |d| u.managed_dept_ids.contains(&d));
    let confirm = pending_move.get("to_user_id").and_then(|x| x.as_i64()) == Some(u.id);
    let m = a.as_object_mut().unwrap();
    m.insert("status_label".into(), json!(label_of(STATUS, &status)));
    m.insert("kind_label".into(), json!(label_of(KIND, &kind)));
    m.insert("depreciation".into(), json!({ "rate": full.rate, "annual": full.annual, "rows": rows_json, "start_year": full.start_year, "end_year": full.end_year, "opening": opening }));
    m.insert("accumulated".into(), json!(cur.accumulated));
    m.insert("remaining".into(), json!(cur.remaining));
    m.insert("amount_year".into(), json!(cur.amount_year));
    m.insert("value_year".into(), json!(cur_year));
    m.insert("history".into(), Value::Array(history));
    m.insert("moves".into(), Value::Array(moves));
    m.insert("repair_total".into(), json!(repair_total));
    m.insert("audits".into(), Value::Array(audits));
    m.insert("pending_move".into(), pending_move);
    m.insert("pending_report".into(), pending_report.clone());
    m.insert("qr_content".into(), json!(format!("{}/#/assets/code/{enc}", base.trim_end_matches('/'))));
    m.insert("maint_months_effective".into(), json!(maint));
    m.insert("threshold_warning".into(), warn);
    m.insert("perm".into(), json!({ "manage": sc.manage, "report": on_book && pending_report.is_null() && can_report, "confirm": confirm, "comment": true }));
    ok(a)
}

// ── ghi sổ tài sản: thêm / sửa / đổi tình trạng / xóa ────────────────────────────────────────
pub(crate) fn asset_code_pat(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-/".contains(c))
}
pub(crate) fn asset_specs() -> Vec<F> {
    let big = i64::MAX;
    vec![
        F { name: "code", label: "Mã tài sản", t: T::Sp(40, asset_code_pat), required: false },
        F { name: "name", label: "Tên tài sản", t: T::S(300), required: true },
        F { name: "category_id", label: "Loại tài sản", t: T::I(i64::MIN, big), required: true },
        F { name: "spec", label: "spec", t: T::S(2000), required: false },
        F { name: "serial_no", label: "serial_no", t: T::S(100), required: false },
        F { name: "origin_country", label: "origin_country", t: T::S(100), required: false },
        F { name: "manufacture_year", label: "Năm sản xuất", t: T::I(1900, 2100), required: false },
        F { name: "purchase_date", label: "Ngày mua", t: T::D, required: false },
        F { name: "in_use_date", label: "Ngày đưa vào sử dụng", t: T::D, required: false },
        F { name: "original_cost", label: "Nguyên giá", t: T::I(0, 100_000_000_000_000), required: false },
        F { name: "source_id", label: "source_id", t: T::I(i64::MIN, big), required: false },
        F { name: "supplier", label: "supplier", t: T::S(200), required: false },
        F { name: "voucher_no", label: "voucher_no", t: T::S(100), required: false },
        F { name: "voucher_date", label: "voucher_date", t: T::D, required: false },
        F { name: "warranty_until", label: "warranty_until", t: T::D, required: false },
        F { name: "quantity", label: "Số lượng", t: T::I(1, 1_000_000), required: false },
        F { name: "unit", label: "unit", t: T::S(30), required: false },
        F { name: "department_id", label: "department_id", t: T::I(i64::MIN, big), required: false },
        F { name: "holder_id", label: "holder_id", t: T::I(i64::MIN, big), required: false },
        F { name: "location_id", label: "location_id", t: T::I(i64::MIN, big), required: false },
        F { name: "status", label: "Tình trạng", t: T::E(&["in_use", "unused", "broken", "pending_disposal"]), required: false },
        F { name: "depreciation_rate", label: "Tỷ lệ hao mòn", t: T::N(0.0, 100.0), required: false },
        F { name: "useful_life_years", label: "Thời gian sử dụng", t: T::N(0.0, 200.0), required: false },
        F { name: "opening_depreciation", label: "Hao mòn lũy kế đầu kỳ", t: T::I(0, big), required: false },
        F { name: "opening_year", label: "Năm số dư", t: T::I(1900, 2100), required: false },
        F { name: "maintenance_months", label: "Chu kỳ bảo dưỡng", t: T::I(0, 120), required: false },
        F { name: "last_maintenance_date", label: "last_maintenance_date", t: T::D, required: false },
        F { name: "next_maintenance_date", label: "next_maintenance_date", t: T::D, required: false },
        F { name: "photo_file_id", label: "photo_file_id", t: T::I(i64::MIN, big), required: false },
        F { name: "note", label: "note", t: T::S(2000), required: false },
    ]
}
pub(crate) fn field_label(k: &str) -> &str {
    match k {
        "code" => "mã", "name" => "tên", "category_id" => "loại", "spec" => "quy cách", "serial_no" => "số seri",
        "origin_country" => "nước sản xuất", "manufacture_year" => "năm sản xuất", "purchase_date" => "ngày mua",
        "in_use_date" => "ngày đưa vào sử dụng", "original_cost" => "nguyên giá", "source_id" => "nguồn hình thành",
        "supplier" => "nhà cung cấp", "voucher_no" => "số chứng từ", "voucher_date" => "ngày chứng từ",
        "warranty_until" => "hạn bảo hành", "quantity" => "số lượng", "unit" => "đơn vị tính",
        "department_id" => "phòng sử dụng", "holder_id" => "người sử dụng", "location_id" => "địa điểm", "status" => "tình trạng",
        "depreciation_rate" => "tỷ lệ hao mòn", "useful_life_years" => "thời gian sử dụng",
        "opening_depreciation" => "hao mòn lũy kế đầu kỳ", "opening_year" => "năm số dư", "maintenance_months" => "chu kỳ bảo dưỡng",
        "last_maintenance_date" => "ngày bảo dưỡng gần nhất", "next_maintenance_date" => "hạn bảo dưỡng kế tiếp",
        "photo_file_id" => "ảnh", "note" => "ghi chú",
        other => other,
    }
}

pub(crate) fn v_json(v: &V) -> Value {
    match v {
        V::Null => Value::Null,
        V::Int(i) => json!(i),
        V::Real(f) => json!(f),
        V::Text(s) => json!(s),
    }
}
pub(crate) fn same(a: &Value, b: &Value) -> bool {
    match (a.as_f64(), b.as_f64()) {
        (Some(x), Some(y)) => x == y,
        _ => a == b,
    }
}
pub(crate) fn json_to_v(v: &Value) -> V {
    match v {
        Value::Null => V::Null,
        Value::Number(n) if n.is_i64() => V::Int(n.as_i64().unwrap()),
        Value::Number(n) => V::Real(n.as_f64().unwrap_or(0.0)),
        Value::String(s) => V::Text(s.clone()),
        Value::Bool(b) => V::Int(*b as i64),
        o => V::Text(o.to_string()),
    }
}

pub(crate) fn add_months(date: &str, n: i64) -> String {
    let y: i64 = date.get(..4).and_then(|x| x.parse().ok()).unwrap_or(1970);
    let m: i64 = date.get(5..7).and_then(|x| x.parse().ok()).unwrap_or(1);
    let d: i64 = date.get(8..10).and_then(|x| x.parse().ok()).unwrap_or(1);
    let total = y * 12 + (m - 1) + n;
    let (ny, nm) = (total.div_euclid(12), total.rem_euclid(12) + 1);
    let dim = match nm { 1 | 3 | 5 | 7 | 8 | 10 | 12 => 31, 4 | 6 | 9 | 11 => 30, _ => if (ny % 4 == 0 && ny % 100 != 0) || ny % 400 == 0 { 29 } else { 28 } };
    format!("{ny:04}-{nm:02}-{:02}", d.min(dim))
}

pub(crate) async fn exists(svc: &AssetService, sql: &'static str, id: i64) -> bool {
    sqlx::query_scalar::<_, i64>(sql).bind(id).fetch_one(&svc.db).await.unwrap_or(0) > 0
}

pub(crate) async fn hist(svc: &AssetService, asset_id: i64, uid: Option<i64>, action: &str, text: &str) {
    let _ = sqlx::query("INSERT INTO ast_history (asset_id, user_id, action, text, move_id, audit_id, created_at) VALUES (?, ?, ?, ?, NULL, NULL, ?)")
        .bind(asset_id).bind(uid).bind(action).bind(text.chars().take(1000).collect::<String>()).bind(now_str())
        .execute(&svc.db).await;
}

/// Thông báo trong ứng dụng (ghi bảng `notifications`; đẩy SSE tức thời do Node đảm nhiệm — hạ tầng sau).
pub(crate) async fn notify_asset(svc: &AssetService, a: &Value, ids: &[i64], title: &str, body: Option<&str>, actor: i64) {
    let mut seen = vec![];
    for id in ids.iter().copied().filter(|i| *i != 0 && *i != actor) {
        if seen.contains(&id) {
            continue;
        }
        seen.push(id);
        let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'asset', ?, ?, ?, 'asset', ?, ?, 0, ?, 0)")
            .bind(id)
            .bind(format!("{title}: {} – {}", s_of(a, "code"), s_of(a, "name")).chars().take(300).collect::<String>())
            .bind(body.map(|b| b.chars().take(1000).collect::<String>()))
            .bind(format!("/assets/{}", a["id"].as_i64().unwrap_or(0)))
            .bind(a["id"].as_i64())
            .bind(actor)
            .bind(now_str())
            .execute(&svc.db).await;
    }
}

pub(crate) async fn attach_files(svc: &AssetService, uid: i64, ids: &[i64], asset_id: i64) {
    for fid in ids {
        let _ = sqlx::query("UPDATE files SET entity = 'asset', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id = ?")
            .bind(asset_id).bind(uid).bind(*fid).execute(&svc.db).await;
    }
}

pub(crate) async fn load_asset_full(svc: &AssetService, u: &platform_core::User, id: i64) -> Result<Value, Response> {
    let r = sqlx::query(sqlx::AssertSqlSafe(format!("{ASSET_SELECT} WHERE a.id = ? AND a.deleted_at IS NULL"))).bind(id).fetch_optional(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let a = r.map(|r| row_json(&r)).ok_or_else(|| into_resp(not_found("Không tìm thấy tài sản")))?;
    if !can_view_asset(svc, u, &a).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem tài sản này")));
    }
    Ok(a)
}

/// Kiểm tra tham chiếu + ràng buộc; đặt `kind` theo loại. Trả lỗi 400.
pub(crate) async fn prepare_asset(svc: &AssetService, data: &mut Map<String, Value>, cat: Option<&Value>, existing: Option<&Value>) -> Result<(), Response> {
    let id_of = |k: &str| data.get(k).and_then(|v| v.as_i64()).filter(|n| *n != 0);
    for (k, sql, msg) in [
        ("holder_id", "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", "Người sử dụng không tồn tại"),
        ("department_id", "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", "Phòng sử dụng không tồn tại"),
        ("location_id", "SELECT COUNT(*) FROM ast_locations WHERE id = ? AND deleted_at IS NULL", "Địa điểm không tồn tại"),
        ("source_id", "SELECT COUNT(*) FROM ast_sources WHERE id = ? AND deleted_at IS NULL", "Nguồn hình thành không tồn tại"),
    ] {
        if let Some(i) = id_of(k) {
            if !exists(svc, sql, i).await {
                return Err(into_resp(bad(msg)));
            }
        }
    }
    let pick = |k: &str| match data.get(k) {
        Some(v) => v.clone(),
        None => existing.and_then(|e| e.get(k).cloned()).unwrap_or(Value::Null),
    };
    let cost = pick("original_cost").as_f64().unwrap_or(0.0);
    let opening = pick("opening_depreciation").as_f64().unwrap_or(0.0);
    if opening > cost {
        return Err(into_resp(bad("Hao mòn lũy kế đầu kỳ không được lớn hơn nguyên giá")));
    }
    let (iu, pu) = (pick("in_use_date"), pick("purchase_date"));
    if let (Some(i), Some(p)) = (iu.as_str().filter(|s| !s.is_empty()), pu.as_str().filter(|s| !s.is_empty())) {
        if i < p {
            return Err(into_resp(bad("Ngày đưa vào sử dụng không được trước ngày mua")));
        }
    }
    if let Some(c) = cat {
        data.insert("kind".into(), c["kind"].clone());
    }
    Ok(())
}

pub(crate) fn to_map(d: Vec<(&'static str, V)>) -> Map<String, Value> {
    d.into_iter().map(|(k, v)| (k.to_string(), v_json(&v))).collect()
}
pub(crate) fn bind_json(qb: &mut QueryBuilder<Sqlite>, v: &Value) {
    bind_v(qb, json_to_v(v));
}

pub(crate) async fn create_asset(svc: &AssetService, u: &platform_core::User, mut data: Map<String, Value>, file_ids: Vec<i64>, silent: bool) -> Result<i64, Response> {
    let cid = data.get("category_id").and_then(|v| v.as_i64()).unwrap_or(0);
    let cat = row_by_id(svc, "ast_categories", cid).await.ok_or_else(|| into_resp(bad("Loại tài sản không tồn tại")))?;
    prepare_asset(svc, &mut data, Some(&cat), None).await?;
    let g = |d: &Map<String, Value>, k: &str| d.get(k).cloned().unwrap_or(Value::Null);
    let truthy = |v: &Value| !(v.is_null() || v.as_i64() == Some(0) || v.as_str() == Some(""));
    if truthy(&g(&data, "holder_id")) && !truthy(&g(&data, "department_id")) {
        let d: Option<i64> = sqlx::query_scalar("SELECT department_id FROM users WHERE id = ?").bind(g(&data, "holder_id").as_i64()).fetch_optional(&svc.db).await.ok().flatten().flatten();
        data.insert("department_id".into(), json!(d));
    }
    if !truthy(&g(&data, "status")) {
        let st = if truthy(&g(&data, "holder_id")) || truthy(&g(&data, "department_id")) { "in_use" } else { "unused" };
        data.insert("status".into(), json!(st));
    }
    let cfg = settings_json(svc).await;
    let today = today_str();
    let date_for_code = [g(&data, "in_use_date"), g(&data, "purchase_date")].into_iter().find_map(|v| v.as_str().filter(|s| !s.is_empty()).map(String::from)).unwrap_or(today.clone());
    match g(&data, "code").as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        Some(code) => {
            let taken: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_assets WHERE code = ? AND deleted_at IS NULL").bind(&code).fetch_one(&svc.db).await.unwrap_or(0);
            if taken > 0 {
                return Err(into_resp(bad(format!("Mã tài sản {code} đã tồn tại"))));
            }
            data.insert("code".into(), json!(code));
        }
        None => {
            let prefix = cat["code_prefix"].as_str().filter(|s| !s.is_empty()).or(cat["code"].as_str()).unwrap_or("");
            let pattern = cfg["code_pattern"].as_str().unwrap_or("{prefix}-{yyyy}-{seq:4}").to_string();
            let code = svc.gen_asset_code(&pattern, prefix, &date_for_code).await.map_err(|e| into_resp(bad(e.to_string())))?;
            data.insert("code".into(), json!(code));
        }
    }
    if !truthy(&g(&data, "unit")) {
        data.insert("unit".into(), cat["unit"].clone());
    }
    if !truthy(&g(&data, "quantity")) {
        data.insert("quantity".into(), json!(1));
    }
    let cur_year: i64 = today.get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    if truthy(&g(&data, "opening_depreciation")) && !truthy(&g(&data, "opening_year")) {
        data.insert("opening_year".into(), json!(cur_year - 1));
    }
    if !truthy(&g(&data, "location_id")) && !truthy(&g(&data, "holder_id")) && !truthy(&g(&data, "department_id")) {
        data.insert("location_id".into(), cfg["store_location_id"].clone());
    }
    let months = [g(&data, "maintenance_months"), cat["maintenance_months"].clone()].into_iter().find_map(|v| v.as_i64().filter(|n| *n != 0));
    if let Some(m) = months {
        if !truthy(&g(&data, "next_maintenance_date")) {
            let last = g(&data, "last_maintenance_date");
            let base = [last.clone(), g(&data, "in_use_date")].into_iter().find_map(|v| v.as_str().filter(|s| !s.is_empty()).map(String::from)).unwrap_or(today.clone());
            let mut k = 1;
            let mut next = add_months(&base, m);
            if !truthy(&last) {
                while next < today && k < 1200 {
                    k += 1;
                    next = add_months(&base, m * k);
                }
            }
            data.insert("next_maintenance_date".into(), json!(next));
        }
    }
    if !truthy(&g(&data, "original_cost")) {
        data.insert("original_cost".into(), json!(0));
    }
    let now = now_str();
    data.insert("created_by".into(), json!(u.id));
    data.insert("created_at".into(), json!(now));
    data.insert("updated_at".into(), json!(now));
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("INSERT INTO ast_assets (");
    let keys: Vec<String> = data.keys().cloned().collect();
    qb.push(keys.join(", ")).push(") VALUES (");
    for (i, k) in keys.iter().enumerate() {
        bind_json(&mut qb, &data[k]);
        if i + 1 < keys.len() {
            qb.push(", ");
        }
    }
    qb.push(") RETURNING id");
    let id: i64 = qb.build_query_scalar().fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let mut att = file_ids;
    if let Some(p) = data.get("photo_file_id").and_then(|v| v.as_i64()) {
        att.push(p);
    }
    attach_files(svc, u.id, &att, id).await;
    let cost = data.get("original_cost").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let mut text = String::from("ghi tăng tài sản");
    if cost > 0.0 {
        text.push_str(&format!(" — nguyên giá {}", crate::assets::fmt_money(Some(cost))));
    }
    if let Some(h) = data.get("holder_id").and_then(|v| v.as_i64()).filter(|n| *n != 0) {
        let n: String = sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?").bind(h).fetch_optional(&svc.db).await.ok().flatten().unwrap_or_default();
        text.push_str(&format!(", người sử dụng: {n}"));
    }
    if silent {
        text.push_str(" (nhập từ CSV)");
    }
    hist(svc, id, Some(u.id), "create", &text).await;
    Ok(id)
}

pub(crate) fn file_ids_of(b: &Value) -> Vec<i64> {
    b.get("file_ids").and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).collect()).unwrap_or_default()
}

pub(crate) async fn asset_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let d = collect(&b, &asset_specs(), false).map_err(verr)?;
    let id = create_asset(&svc, &u, to_map(d), file_ids_of(&b), false).await?;
    let a = one_of(&svc, "SELECT a.*, c.kind AS kind0 FROM ast_assets a LEFT JOIN ast_categories c ON c.id = a.category_id WHERE a.id = ?", &[id]).await;
    let cfg = settings_json(&svc).await;
    audit(&svc, u.id, "asset.create", "asset", Some(id), &format!("Ghi tăng tài sản {} – {}", s_of(&a, "code"), s_of(&a, "name")), Some(&json!({ "original_cost": a["original_cost"], "category_id": a["category_id"] }))).await;
    if let Some(hid) = a["holder_id"].as_i64() {
        let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
        notify_asset(&svc, &a, &[hid], "Bạn được ghi nhận là người sử dụng tài sản", Some(&format!("{phong} ghi tăng tài sản và giao bạn sử dụng")), u.id).await;
    }
    let thr = cfg["fixed_threshold"].as_f64().or_else(|| cfg["fixed_threshold"].as_str().and_then(|s| s.parse().ok())).unwrap_or(0.0);
    let cost = a["original_cost"].as_f64().unwrap_or(0.0);
    let warning = if s_of(&a, "kind") == "fixed" && thr > 0.0 && cost < thr {
        json!(format!("Lưu ý: nguyên giá {} thấp hơn ngưỡng tài sản cố định {} — kiểm tra lại loại tài sản (có thể là công cụ, dụng cụ)", crate::assets::fmt_money(Some(cost)), crate::assets::fmt_money(Some(thr))))
    } else {
        Value::Null
    };
    ok(json!({ "id": id, "code": a["code"], "warning": warning }))
}

pub(crate) async fn asset_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let a = load_asset_full(&svc, &u, id).await?;
    let mut data = to_map(collect(&b, &asset_specs(), true).map_err(verr)?);
    for k in ["status", "quantity", "original_cost", "category_id", "name"] {
        if data.get(k).map_or(false, |v| v.is_null()) {
            data.remove(k);
        }
    }
    let st = s_of(&a, "status");
    let locked = st == "disposed" || st == "lost";
    for k in ["status", "holder_id", "department_id", "location_id"] {
        if let Some(v) = data.get(k) {
            if !same(v, a.get(k).unwrap_or(&Value::Null)) {
                if locked {
                    return Err(into_resp(bad("Tài sản đã ghi giảm (thanh lý/mất) — không thể đổi tình trạng, người/phòng sử dụng")));
                }
                if !a["pending_move_id"].is_null() {
                    return Err(into_resp(bad("Tài sản đang có biên bản chờ người nhận xác nhận — xử lý biên bản trước")));
                }
            }
        }
    }
    if data.get("status").map_or(false, |v| !v.is_null()) && st == "repairing" {
        return Err(into_resp(bad("Tài sản đang sửa chữa — hoàn thành phiếu sửa chữa để đổi tình trạng")));
    }
    let mut cat = None;
    if let Some(c) = data.get("category_id").and_then(|v| v.as_i64()).filter(|c| Some(*c) != a["category_id"].as_i64()) {
        cat = Some(row_by_id(&svc, "ast_categories", c).await.ok_or_else(|| into_resp(bad("Loại tài sản không tồn tại")))?);
    }
    prepare_asset(&svc, &mut data, cat.as_ref(), Some(&a)).await?;
    if let Some(v) = data.get("code").cloned() {
        match v.as_str().filter(|s| !s.is_empty()) {
            None => {
                data.remove("code");
            }
            Some(code) => {
                if code != s_of(&a, "code") {
                    let t: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ast_assets WHERE code = ? AND deleted_at IS NULL AND id <> ?").bind(code).bind(id).fetch_one(&svc.db).await.unwrap_or(0);
                    if t > 0 {
                        return Err(into_resp(bad(format!("Mã tài sản {code} đã tồn tại"))));
                    }
                }
            }
        }
    }
    if let Some(hid) = data.get("holder_id").and_then(|v| v.as_i64()).filter(|n| *n != 0) {
        if Some(hid) != a["holder_id"].as_i64() && !data.contains_key("department_id") {
            let d: Option<i64> = sqlx::query_scalar("SELECT department_id FROM users WHERE id = ?").bind(hid).fetch_optional(&svc.db).await.ok().flatten().flatten();
            data.insert("department_id".into(), json!(d));
        }
    }
    let mut upd = Map::new();
    let mut changes: Vec<String> = vec![];
    for (k, v) in &data {
        if k == "kind" {
            if !same(v, &a["kind"]) {
                upd.insert(k.clone(), v.clone());
            }
            continue;
        }
        if !same(v, a.get(k).unwrap_or(&Value::Null)) {
            upd.insert(k.clone(), v.clone());
            changes.push(field_label(k).to_string());
        }
    }
    let order: Vec<&str> = asset_specs().iter().map(|f| f.name).collect();
    let mut keyed: Vec<(usize, String)> = data.keys().filter(|k| upd.contains_key(*k) && *k != "kind").map(|k| (order.iter().position(|o| o == k).unwrap_or(99), field_label(k).to_string())).collect();
    keyed.sort();
    changes = keyed.into_iter().map(|x| x.1).collect();
    if upd.is_empty() {
        return ok(json!({ "ok": true, "changed": [] }));
    }
    upd.insert("updated_at".into(), json!(now_str()));
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("UPDATE ast_assets SET ");
    let keys: Vec<String> = upd.keys().cloned().collect();
    for (i, k) in keys.iter().enumerate() {
        qb.push(format!("{k} = "));
        bind_json(&mut qb, &upd[k]);
        if i + 1 < keys.len() {
            qb.push(", ");
        }
    }
    qb.push(" WHERE id = ").push_bind(id);
    qb.build().execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if let Some(p) = upd.get("photo_file_id").and_then(|v| v.as_i64()) {
        attach_files(&svc, u.id, &[p], id).await;
    }
    hist(&svc, id, Some(u.id), "update", &format!("điều chỉnh thông tin: {}", changes.join(", "))).await;
    if let Some(nh) = upd.get("holder_id") {
        if let Some(n) = nh.as_i64() {
            notify_asset(&svc, &a, &[n], "Bạn được ghi nhận là người sử dụng tài sản", Some("Điều chỉnh thông tin trên sổ tài sản"), u.id).await;
        }
        if let Some(old) = a["holder_id"].as_i64() {
            notify_asset(&svc, &a, &[old], "Bạn không còn là người sử dụng tài sản", Some("Điều chỉnh thông tin trên sổ tài sản"), u.id).await;
        }
    }
    audit(&svc, u.id, "asset.update", "asset", Some(id), &format!("Sửa tài sản {}: {}", s_of(&a, "code"), changes.join(", ")), Some(&Value::Object(upd))).await;
    ok(json!({ "ok": true, "changed": changes }))
}

pub(crate) async fn asset_status(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let a = load_asset_full(&svc, &u, id).await?;
    let specs = vec![
        F { name: "status", label: "Tình trạng", t: T::E(&["in_use", "unused", "broken", "pending_disposal"]), required: true },
        F { name: "note", label: "note", t: T::S(1000), required: false },
    ];
    let d = collect(&b, &specs, false).map_err(verr)?;
    let status = get_text(&d, "status").unwrap_or("").to_string();
    let note = get_text(&d, "note").filter(|s| !s.is_empty()).map(String::from);
    let cur = s_of(&a, "status");
    if !crate::assets::ON_BOOK.contains(&cur.as_str()) {
        return Err(into_resp(bad("Tài sản đã ghi giảm")));
    }
    if cur == "repairing" {
        return Err(into_resp(bad("Tài sản đang sửa chữa — hoàn thành phiếu sửa chữa để đổi tình trạng")));
    }
    if status == cur {
        return ok(json!({ "ok": true }));
    }
    sqlx::query("UPDATE ast_assets SET status = ?, updated_at = ? WHERE id = ?").bind(&status).bind(now_str()).bind(id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let (from, to) = (label_of(STATUS, &cur), label_of(STATUS, &status));
    hist(&svc, id, Some(u.id), "status", &format!("đổi tình trạng: {from} → {to}{}", note.as_ref().map(|n| format!(" ({n})")).unwrap_or_default())).await;
    if let Some(hid) = a["holder_id"].as_i64() {
        notify_asset(&svc, &a, &[hid], &format!("Tài sản chuyển sang \"{to}\""), note.as_deref(), u.id).await;
    }
    audit(&svc, u.id, "asset.status", "asset", Some(id), &format!("Đổi tình trạng {}: {from} → {to}", s_of(&a, "code")), Some(&json!({ "note": note }))).await;
    ok(json!({ "ok": true }))
}

pub(crate) async fn asset_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let a = load_asset_full(&svc, &u, id).await?;
    if exists(&svc, "SELECT COUNT(*) FROM ast_move_items i JOIN ast_moves m ON m.id = i.move_id WHERE i.asset_id = ? AND m.deleted_at IS NULL", id).await {
        return Err(into_resp(bad("Tài sản đã phát sinh biến động — không xóa được. Dùng nghiệp vụ Thanh lý hoặc Báo mất để ghi giảm.")));
    }
    if exists(&svc, "SELECT COUNT(*) FROM ast_depreciation WHERE asset_id = ?", id).await {
        return Err(into_resp(bad("Tài sản đã có số hao mòn được chốt — không xóa được")));
    }
    sqlx::query("UPDATE ast_assets SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let _ = sqlx::query("DELETE FROM ast_audit_items WHERE asset_id = ? AND audit_id IN (SELECT id FROM ast_audits WHERE status = 'open')").bind(id).execute(&svc.db).await;
    hist(&svc, id, Some(u.id), "delete", "xóa tài sản (ghi nhầm)").await;
    audit(&svc, u.id, "asset.delete", "asset", Some(id), &format!("Xóa tài sản ghi nhầm {} – {}", s_of(&a, "code"), s_of(&a, "name")), None).await;
    ok(json!({ "ok": true }))
}

async fn assets_mine(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let book: Vec<String> = crate::assets::ON_BOOK.iter().map(|s| s.to_string()).collect();
    let ph = book.iter().map(|_| "?").collect::<Vec<_>>().join(",");
    let year: i64 = today_str().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let q = |sql: String, ids: Vec<i64>, strs: Vec<String>| {
        let svc = svc.clone();
        async move {
            let mut qy = sqlx::query(sqlx::AssertSqlSafe(sql));
            for i in ids { qy = qy.bind(i); }
            for s in strs { qy = qy.bind(s); }
            qy.fetch_all(&svc.db).await.map(|rs| rs.iter().map(row_json).collect::<Vec<Value>>()).unwrap_or_default()
        }
    };
    let mut items = q(format!("{ASSET_SELECT} WHERE a.deleted_at IS NULL AND a.holder_id = ? AND a.status IN ({ph}) ORDER BY a.code"), vec![u.id], book.clone()).await;
    decorate(&svc, &mut items, year, true).await;
    let mut pending = rows_of(&svc, "SELECT m.*, u.full_name AS created_by_name, g.full_name AS giver_name FROM ast_moves m LEFT JOIN users u ON u.id = m.created_by LEFT JOIN users g ON g.id = m.giver_id WHERE m.deleted_at IS NULL AND m.status = 'pending' AND m.type IN ('allocate','transfer') AND m.to_user_id = ? ORDER BY m.id DESC", &[u.id]).await;
    for m in pending.iter_mut() {
        let mid = m["id"].as_i64().unwrap_or(0);
        let t = s_of(m, "type");
        let its = rows_of(&svc, "SELECT a.id, a.code, a.name, i.quantity FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = ?", &[mid]).await;
        let o = m.as_object_mut().unwrap();
        o.insert("type_label".into(), json!(label_of(MOVE_TYPE, &t)));
        o.insert("items".into(), Value::Array(its));
    }
    let mut reports = rows_of(&svc, "SELECT m.id, m.code, m.type, m.status, m.report_kind, m.move_date, m.reason, m.decided_note, m.created_at, (SELECT group_concat(a.code, ', ') FROM ast_move_items i JOIN ast_assets a ON a.id = i.asset_id WHERE i.move_id = m.id) AS asset_codes FROM ast_moves m WHERE m.deleted_at IS NULL AND m.type = 'report' AND m.created_by = ? ORDER BY m.id DESC LIMIT 20", &[u.id]).await;
    for m in reports.iter_mut() {
        let st = s_of(m, "status");
        m.as_object_mut().unwrap().insert("status_label".into(), json!(label_of(MOVE_STATUS, &st)));
    }
    let ids = u.managed_dept_ids.clone();
    let mut dept: Vec<Value> = vec![];
    if !ids.is_empty() {
        let p1 = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        dept = q(format!("{ASSET_SELECT} WHERE a.deleted_at IS NULL AND a.department_id IN ({p1}) AND a.status IN ({ph}) ORDER BY d.name, a.code LIMIT 2000"), ids.clone(), book).await;
        decorate(&svc, &mut dept, year, true).await;
    }
    ok(json!({ "items": items, "pending": pending, "reports": reports, "dept": dept, "managed_dept_ids": ids }))
}

async fn asset_depreciation(
    axum::extract::State(st): axum::extract::State<crate::AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(id): Path<i64>,
    Query(q): Query<HashMap<String, String>>,
    req: axum::extract::Request,
) -> Response {
    if q.get("format").is_some() {
        return crate::proxy::proxy_handler(axum::extract::State(st), req).await;
    }
    match asset_depreciation_inner(&svc, &u, id).await {
        Ok(r) | Err(r) => r,
    }
}
async fn asset_depreciation_inner(svc: &AssetService, u: &platform_core::User, id: i64) -> Out {
    let a = load_asset_full(svc, u, id).await?;
    let cfg = settings_json(svc).await;
    let rule = cfg["first_year_rule"].as_str().unwrap_or("full").to_string();
    let cur_year: i64 = today_str().get(..4).and_then(|y| y.parse().ok()).unwrap_or(0);
    let mut closed: HashMap<i64, (f64, f64)> = HashMap::new();
    for r in rows_of(svc, "SELECT year, amount, accumulated FROM ast_depreciation WHERE asset_id = ?", &[id]).await {
        closed.insert(r["year"].as_i64().unwrap_or(0), (r["amount"].as_f64().unwrap_or(0.0), r["accumulated"].as_f64().unwrap_or(0.0)));
    }
    let fin = fin_of_value(&a);
    let start = fin.in_use_date.clone().or(fin.purchase_date.clone());
    let sy: i64 = start.as_deref().and_then(|s| s.get(..4)).and_then(|y| y.parse().ok()).unwrap_or(cur_year);
    let life = if fin.rate > 0.0 { (100.0 / fin.rate).ceil() as i64 + 1 } else { 0 };
    let to = (sy + 150).min(cur_year.max(sy + life));
    let mut full = crate::assets::schedule(&fin, to, &closed, &rule);
    if let Some(ey) = full.end_year {
        full.rows.retain(|x| x.year <= ey.max(cur_year));
    }
    let opening = match (fin.opening_depreciation, fin.opening_year) {
        (Some(op), Some(oy)) if fin.rate > 0.0 && fin.original_cost > 0.0 && start.is_some() && oy > 0 => json!({ "year": oy, "accumulated": fin.original_cost.min(op.max(0.0)) }),
        _ => Value::Null,
    };
    let rows_json: Vec<Value> = full.rows.iter().map(|r| json!({ "year": r.year, "amount": r.amount, "accumulated": r.accumulated, "remaining": r.remaining, "closed": r.closed })).collect();
    let mut out = json!({
        "code": a["code"], "name": a["name"], "original_cost": a["original_cost"],
        "rate": full.rate, "annual": full.annual, "rows": rows_json, "accumulated": full.accumulated, "remaining": full.remaining,
        "amount_year": full.amount_year, "accumulated_begin": full.accumulated_begin, "start_year": full.start_year, "end_year": full.end_year,
    });
    if !opening.is_null() {
        out["opening"] = opening;
    }
    ok(out)
}
pub(crate) fn fin_of_value(a: &Value) -> crate::assets::AssetFin {
    crate::assets::AssetFin {
        id: a["id"].as_i64().unwrap_or(0),
        original_cost: f64_of(a, "original_cost").unwrap_or(0.0),
        rate: f64_of(a, "depreciation_rate").or_else(|| f64_of(a, "cat_rate")).unwrap_or(0.0),
        in_use_date: a["in_use_date"].as_str().map(String::from),
        purchase_date: a["purchase_date"].as_str().map(String::from),
        decrease_date: a["decrease_date"].as_str().map(String::from),
        opening_depreciation: f64_of(a, "opening_depreciation"),
        opening_year: a["opening_year"].as_i64(),
    }
}

// ── mã QR & tem ──────────────────────────────────────────────────────────────────────────────
pub(crate) fn qr_svg(content: &str, margin: usize) -> String {
    use qrcode::{Color, EcLevel, QrCode};
    let Ok(code) = QrCode::with_error_correction_level(content.as_bytes(), EcLevel::M) else { return String::new() };
    let w = code.width();
    let total = w + margin * 2;
    let mut d = String::new();
    for y in 0..w {
        for x in 0..w {
            if code[(x, y)] == Color::Dark {
                d.push_str(&format!("M{} {}h1v1h-1z", x + margin, y + margin));
            }
        }
    }
    format!("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {total} {total}\" shape-rendering=\"crispEdges\"><path fill=\"#ffffff\" d=\"M0 0h{total}v{total}H0z\"/><path fill=\"#000000\" d=\"{d}\"/></svg>")
}
fn b64(data: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in data.chunks(3) {
        let n = ((c[0] as u32) << 16) | ((*c.get(1).unwrap_or(&0) as u32) << 8) | (*c.get(2).unwrap_or(&0) as u32);
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}
fn enc_uri(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}
fn qr_content(cfg: &Value, headers: &HeaderMap, code: &str) -> String {
    let base = match cfg["qr_base_url"].as_str().filter(|s| !s.is_empty()) {
        Some(b) => b.to_string(),
        None => format!("http://{}", headers.get("host").and_then(|h| h.to_str().ok()).unwrap_or("")),
    };
    format!("{}/#/assets/code/{}", base.trim_end_matches('/'), enc_uri(code))
}

pub(crate) async fn asset_qr(
    axum::extract::State(st): axum::extract::State<crate::AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(id): Path<i64>,
    Query(q): Query<HashMap<String, String>>,
    headers: HeaderMap,
    req: axum::extract::Request,
) -> Response {
    if q.get("format").map(|f| f == "png").unwrap_or(false) {
        return crate::proxy::proxy_handler(axum::extract::State(st), req).await;
    }
    let a = match load_asset_full(&svc, &u, id).await {
        Ok(a) => a,
        Err(r) => return r,
    };
    let code = s_of(&a, "code");
    let content = qr_content(&settings_json(&svc).await, &headers, &code);
    let svg = qr_svg(&content, 1);
    (
        [
            (axum::http::header::CONTENT_TYPE, "image/svg+xml; charset=utf-8".to_string()),
            (axum::http::header::CONTENT_DISPOSITION, format!("inline; filename=\"QR-{}.svg\"", enc_uri(&code))),
        ],
        svg,
    )
        .into_response()
}

pub(crate) async fn assets_labels(Extension(svc): Svc, AuthUser(u): AuthUser, Query(mut q): Query<HashMap<String, String>>, headers: HeaderMap) -> Out {
    if q.get("status").map_or(true, |s| s.is_empty()) {
        q.insert("status".into(), if q.contains_key("ids") { "all".into() } else { String::new() });
    }
    let mut qb = list_qb(&svc, &u, &q).await;
    qb.push(" ORDER BY a.code LIMIT 1000");
    let rows = qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let cfg = settings_json(&svc).await;
    let mut out = vec![];
    for r in rows {
        let a = row_json(&r);
        let svg = qr_svg(&qr_content(&cfg, &headers, &s_of(&a, "code")), 0);
        let year: String = ["in_use_date", "purchase_date"].iter().find_map(|k| a[*k].as_str().filter(|s| !s.is_empty())).unwrap_or("").chars().take(4).collect();
        out.push(json!({
            "id": a["id"], "code": a["code"], "name": a["name"], "category_name": a["category_name"], "department_name": a["department_name"],
            "location_name": a["location_name"], "holder_name": a["holder_name"], "serial_no": a["serial_no"],
            "in_use_year": year, "qr": format!("data:image/svg+xml;base64,{}", b64(svg.as_bytes())),
        }));
    }
    ok(Value::Array(out))
}

pub(crate) async fn settings_get(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(settings_json(&svc).await)
}

/// Mẫu mã tài sản phải có `{seq}` hoặc `{seq:N}`.
fn has_seq(p: &str) -> bool {
    p.match_indices("{seq").any(|(i, m)| {
        let rest = &p[i + m.len()..];
        rest.starts_with('}')
            || rest.strip_prefix(':').is_some_and(|d| {
                let n = d.bytes().take_while(u8::is_ascii_digit).count();
                n > 0 && d[n..].starts_with('}')
            })
    })
}

/// Ghi cấu hình Tài sản, khớp `r.put('/settings')` trong `routes-catalog.js`: quyền `assets.manage`, chỉ các khoá
/// trong `CFG_KEYS`; chuỗi rỗng ghi thành `null` (đặt lại mặc định). Ghi xong báo Node bỏ đệm.
pub(crate) async fn settings_put(
    State(st): State<crate::AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    h: HeaderMap,
    Json(b): Json<Value>,
) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    crate::admin::settings_body(&b, CFG_KEYS, &[])?;
    let specs = [
        F { name: "code_pattern", label: "Mẫu mã tài sản", t: T::S(60), required: false },
        F { name: "first_year_rule", label: "Quy tắc năm đầu", t: T::E(&["full", "months", "next_year"]), required: false },
        F { name: "fixed_threshold", label: "Ngưỡng nguyên giá TSCĐ", t: T::I(0, i64::MAX), required: false },
        F { name: "maintenance_remind_days", label: "Số ngày nhắc bảo dưỡng", t: T::I(0, 90), required: false },
        F { name: "store_location_id", label: "store_location_id", t: T::I(i64::MIN, i64::MAX), required: false },
        F { name: "qr_base_url", label: "Địa chỉ hệ thống in trên mã QR", t: T::S(200), required: false },
        F { name: "place_name", label: "Địa danh ghi trên biên bản", t: T::S(100), required: false },
    ];
    let d = collect(&b, &specs, true).map_err(verr)?;
    let pattern = get_text(&d, "code_pattern").unwrap_or("");
    if !pattern.is_empty() && !has_seq(pattern) {
        return Err(into_resp(bad("Mẫu mã phải có {seq} hoặc {seq:N} (số thứ tự)")));
    }
    if !pattern.chars().all(|c| c.is_ascii_alphanumeric() || "_.-{}:/".contains(c)) {
        return Err(into_resp(bad("Mẫu mã chỉ gồm chữ không dấu, số, dấu - _ . / và các biến {prefix} {yyyy} {yy} {seq:N}")));
    }
    let url = get_text(&d, "qr_base_url").unwrap_or("");
    let url_ok = url.strip_prefix("http://").or_else(|| url.strip_prefix("https://"))
        .is_some_and(|r| !r.is_empty() && !r.chars().any(|c| c.is_whitespace() || "\"'<>".contains(c)));
    if !url.is_empty() && !url_ok {
        return Err(into_resp(bad("Địa chỉ hệ thống phải bắt đầu bằng http:// hoặc https://")));
    }

    let mut logged = Map::new();
    let mut items = Vec::new();
    let keys: Vec<String> = d.iter().map(|(k, _)| format!("assets.{k}")).collect();
    for ((k, v), key) in d.into_iter().zip(&keys) {
        let v = match v {
            V::Null => Value::Null,
            V::Int(i) => json!(i),
            V::Real(f) => json!(f),
            V::Text(s) => Value::String(s),
        };
        logged.insert(k.to_string(), v.clone());
        items.push((key.as_str(), if v.as_str() == Some("") { Value::Null } else { v }));
    }
    crate::admin::save_settings(&st.pg, &st.events, u.id, &items).await?;
    crate::admin::audit(&st.pg, u.id, "asset_settings.update", "asset_settings", None, "Cập nhật cấu hình tài sản", Some(&Value::Object(logged))).await;
    ok(settings_json(&svc).await)
}

/// Ô CSV khớp `esc` của `sendCsv` (core/http.js): chống chèn công thức khi mở bằng Excel
/// (tiền tố `'` nếu bắt đầu bằng `= + - @` tab CR — trừ số thuần `^-?\d+([.,]\d+)?$`),
/// rồi bọc nháy kép nếu chứa `" , \n \r ;` (nháy trong ô nhân đôi).
fn csv_cell(v: &str) -> String {
    let pure_number = {
        let b = v.strip_prefix('-').unwrap_or(v);
        let mut parts = b.splitn(2, |c| c == '.' || c == ',');
        let intp = parts.next().unwrap_or("");
        !intp.is_empty()
            && intp.chars().all(|c| c.is_ascii_digit())
            && match parts.next() {
                None => true,
                Some(frac) => !frac.is_empty() && frac.chars().all(|c| c.is_ascii_digit()),
            }
    };
    let s = if v.starts_with(['=', '+', '-', '@', '\t', '\r']) && !pure_number { format!("'{v}") } else { v.to_string() };
    if s.contains(['"', ',', '\n', '\r', ';']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}

/// Mã phòng ghi vào dòng mẫu khi cơ quan chưa khai phòng nào.
async fn ma_phong_mau(db: &sqlx::SqlitePool) -> String {
    platform_core::cau_hinh::chuoi(db, "docs.tl_dept_code").await.unwrap_or_else(|| platform_core::cau_hinh::MA_PHONG_TL_MAC_DINH.into())
}

/// `GET /api/assets/import/template` — tệp mẫu CSV để nhập tài sản hàng loạt (khớp
/// `server/modules/assets/routes-assets.js`): tiêu đề tiếng Việt + 2 dòng mẫu, BOM + CRLF.
/// `?format=xlsx` / `?as=xlsx` ⇒ cùng nội dung dưới dạng Excel. Cần quyền quản lý.
pub(crate) async fn import_template(
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let xlsx = q.get("format").is_some_and(|f| f == "xlsx") || q.get("as").is_some_and(|f| f == "xlsx");
    if let Err(r) = need_manage(&svc, &u).await {
        return r;
    }
    let cat_code: String = sqlx::query_scalar("SELECT code FROM ast_categories WHERE deleted_at IS NULL AND kind = 'fixed' ORDER BY sort_order LIMIT 1")
        .fetch_optional(&svc.db)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "CNTT".to_string());
    let dept_code: Option<String> = sqlx::query_scalar("SELECT code FROM departments WHERE deleted_at IS NULL AND code IS NOT NULL ORDER BY sort_order LIMIT 1")
        .fetch_optional(&svc.db)
        .await
        .ok()
        .flatten();
    let dept_code = match dept_code {
        Some(c) => c,
        None => ma_phong_mau(&svc.db).await,
    };
    let headers: [&str; 24] = [
        "Mã tài sản", "Tên tài sản", "Loại tài sản", "Quy cách", "Số seri", "Nước sản xuất", "Năm sản xuất", "Ngày mua",
        "Ngày đưa vào sử dụng", "Nguyên giá", "Nguồn hình thành", "Số lượng", "Đơn vị tính", "Phòng sử dụng", "Người sử dụng",
        "Địa điểm", "Tình trạng", "Tỷ lệ hao mòn", "Hao mòn lũy kế", "Năm số dư hao mòn", "Số chứng từ", "Nhà cung cấp",
        "Chu kỳ bảo dưỡng", "Ghi chú",
    ];
    let row1: [&str; 24] = [
        "", "Máy tính để bàn Dell OptiPlex 7010", cat_code.as_str(), "Core i5, RAM 16GB, SSD 512GB", "SN123456", "Trung Quốc",
        "2024", "15/03/2025", "01/04/2025", "18.500.000", "NSNN", "1", "bộ", dept_code.as_str(), "nv01", "", "Đang sử dụng",
        "", "", "", "HĐ 0001234", "", "12", "Để trống Mã tài sản → hệ thống tự sinh",
    ];
    let row2: [&str; 24] = [
        "", "Ghế xoay văn phòng", "CCDC", "", "", "Việt Nam", "", "2024-06-10", "2024-06-10", "6000000",
        "Quỹ phát triển hoạt động sự nghiệp", "4", "cái", dept_code.as_str(), "", "", "", "", "", "", "", "", "",
        "Công cụ dụng cụ: nguyên giá là tổng giá trị của cả số lượng",
    ];
    if xlsx {
        let rows: Vec<Vec<String>> = [&row1, &row2].iter().map(|r| r.iter().map(|c| c.to_string()).collect()).collect();
        return match crate::docgen::xlsx_bytes("Tai san", &headers, &rows) {
            Ok(b) => crate::docgen::attachment(crate::docgen::XLSX_MIME, "mau-nhap-tai-san.xlsx", b),
            Err(_) => into_resp(bad("Không dựng được tệp mẫu")),
        };
    }
    let mut lines: Vec<String> = Vec::with_capacity(3);
    lines.push(headers.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(","));
    for row in [&row1, &row2] {
        lines.push(row.iter().map(|c| csv_cell(c)).collect::<Vec<_>>().join(","));
    }
    let body = format!("\u{feff}{}", lines.join("\r\n"));
    (
        [
            (axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", enc_uri("mau-nhap-tai-san.csv"))),
        ],
        body,
    )
        .into_response()
}

pub fn routes_with(svc: AssetService) -> Router<crate::AppState> {
    Router::new()
        .route("/api/assets/meta", get(meta))
        .route("/api/assets/categories", get(cats_list).post(cat_create))
        .route("/api/assets/categories/{cid}", put(cat_update).delete(cat_delete))
        .route("/api/assets/locations", get(locs_list).post(loc_create))
        .route("/api/assets/locations/{lid}", put(loc_update).delete(loc_delete))
        .route("/api/assets/sources", get(srcs_list).post(src_create))
        .route("/api/assets/sources/{sid}", put(src_update).delete(src_delete))
        .route("/api/assets", get(assets_list).post(asset_create))
        .route("/api/assets/lookup", get(asset_lookup))
        .route("/api/assets/labels", get(assets_labels))
        .route("/api/assets/import/template", get(import_template))
        .route("/api/assets/import", axum::routing::post(crate::assets_import::import).layer(axum::extract::DefaultBodyLimit::max(8 * 1024 * 1024)))
        .route("/api/assets/mine", get(assets_mine))
        .route("/api/assets/{id}/depreciation", get(asset_depreciation))
        .route("/api/assets/{id}/qr", get(asset_qr))
        .route("/api/assets/{id}", get(asset_detail).put(asset_update).delete(asset_delete))
        .route("/api/assets/{id}/status", post(asset_status))
        .route("/api/assets/settings", get(settings_get).put(settings_put))
        .merge(crate::assets_custom::routes())
        .merge(crate::assets_moves::routes())
        .merge(crate::assets_audits::routes())
        .merge(crate::assets_reports::routes())
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn collect_rules() {
        let sp = cat_specs();
        assert!(collect(&json!({"name":"x"}), &sp, false).is_err());
        let mut d = collect(&json!({"code":"abc","name":"X","kind":"fixed","useful_life_years":"8"}), &sp, false).unwrap();
        norm_cat(&mut d).unwrap();
        assert_eq!(get_text(&d, "code"), Some("ABC"));
        assert!(d.iter().any(|(n, v)| *n == "depreciation_rate" && matches!(v, V::Real(x) if (*x - 12.5).abs() < 1e-9)));
        assert!(collect(&json!({"code":"a","name":"X","kind":"zzz"}), &sp, false).is_err());
        let p = collect(&json!({"name":"Y"}), &sp, true).unwrap();
        assert_eq!(p.len(), 1);
        assert!(collect(&json!({"name":""}), &sp, true).is_err());
    }

    #[test]
    fn csv_cell_khop_node() {
        // bọc nháy khi có dấu phẩy (giá trị "Quy cách" của dòng mẫu)
        assert_eq!(csv_cell("Core i5, RAM 16GB, SSD 512GB"), "\"Core i5, RAM 16GB, SSD 512GB\"");
        // số thuần KHÔNG bị tiền tố '
        assert_eq!(csv_cell("18.500.000"), "18.500.000");
        assert_eq!(csv_cell("6000000"), "6000000");
        // chuỗi bắt đầu bằng '=' (không phải số) ⇒ chèn ' chống công thức
        assert_eq!(csv_cell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
        // '-12,5' là số thuần ⇒ không tiền tố, nhưng chứa ',' ⇒ bọc nháy
        assert_eq!(csv_cell("-12,5"), "\"-12,5\"");
        // nháy kép trong ô được nhân đôi
        assert_eq!(csv_cell("a\"b"), "\"a\"\"b\"");
        // giá trị thường không đổi
        assert_eq!(csv_cell("Để trống Mã tài sản → hệ thống tự sinh"), "Để trống Mã tài sản → hệ thống tự sinh");
    }
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[tokio::test]
    async fn ma_phong_mau_theo_cau_hinh() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        assert_eq!(ma_phong_mau(&db).await, "HCTH");
        sqlx::query("INSERT INTO settings VALUES ('docs.tl_dept_code', '\"VP\"')").execute(&db).await.unwrap();
        assert_eq!(ma_phong_mau(&db).await, "VP");
    }
}

#[cfg(test)]
mod settings_tests {
    use super::has_seq;

    #[test]
    fn mau_ma_phai_co_seq() {
        for p in ["{seq}", "TS-{yyyy}-{seq:4}", "{seqx}{seq}"] {
            assert!(has_seq(p), "{p}");
        }
        for p in ["TS", "{seq:}", "{seq:a}", "{seq:4", "{sequence}"] {
            assert!(!has_seq(p), "{p}");
        }
    }
}
