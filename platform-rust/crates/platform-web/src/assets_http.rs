//! assets — routes danh mục (meta, loại tài sản, địa điểm, nguồn hình thành, cấu hình đọc).
//! Các tuyến còn lại của `/api/assets/*` (sổ, biến động, kiểm kê, báo cáo, CSV, QR, ghi cấu hình) chuyển Node.

use crate::assets::{AssetService, PERM_MANAGE};
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, db_err, forbidden, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::routing::{get, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Map, Value};
use sqlx::{QueryBuilder, Sqlite};
use std::collections::HashMap;

type Svc = Extension<AssetService>;

const STATUS: &[(&str, &str)] = &[
    ("in_use", "Đang sử dụng"),
    ("unused", "Chưa sử dụng"),
    ("broken", "Hỏng"),
    ("repairing", "Đang sửa chữa"),
    ("pending_disposal", "Chờ thanh lý"),
    ("disposed", "Đã thanh lý"),
    ("lost", "Mất"),
];
const KIND: &[(&str, &str)] = &[("fixed", "Tài sản cố định"), ("tool", "Công cụ, dụng cụ")];
const MOVE_TYPE: &[(&str, &str)] = &[
    ("allocate", "Cấp phát, bàn giao"),
    ("revoke", "Thu hồi"),
    ("transfer", "Điều chuyển"),
    ("repair", "Sửa chữa, bảo dưỡng"),
    ("dispose", "Thanh lý"),
    ("report", "Báo hỏng, mất"),
];
const MOVE_STATUS: &[(&str, &str)] =
    &[("pending", "Chờ xác nhận"), ("in_progress", "Đang thực hiện"), ("done", "Hoàn thành"), ("rejected", "Từ chối"), ("cancelled", "Đã hủy")];
const AUDIT_RESULT: &[(&str, &str)] =
    &[("pending", "Chưa kiểm"), ("found", "Có"), ("missing", "Không có"), ("broken", "Hỏng"), ("surplus", "Thừa")];
const FIRST_YEAR_RULES: &[(&str, &str)] = &[
    ("full", "Năm đưa vào sử dụng tính đủ hao mòn cả năm"),
    ("months", "Năm đưa vào sử dụng (và năm ghi giảm) tính theo số tháng sử dụng"),
    ("next_year", "Năm đưa vào sử dụng chưa tính, bắt đầu tính từ năm sau"),
];

fn obj(pairs: &[(&str, &str)]) -> Value {
    Value::Object(pairs.iter().map(|(k, v)| (k.to_string(), json!(v))).collect::<Map<_, _>>())
}

// ── cấu hình ──────────────────────────────────────────────────────────────────────────────────
fn default_of(k: &str) -> Value {
    match k {
        "code_pattern" => json!("{prefix}-{yyyy}-{seq:4}"),
        "first_year_rule" => json!("full"),
        "fixed_threshold" => json!(10000000),
        "maintenance_remind_days" => json!(7),
        "qr_base_url" => json!(""),
        "place_name" => json!("Bình Quới"),
        _ => Value::Null, // store_location_id
    }
}
const CFG_KEYS: &[&str] = &["code_pattern", "first_year_rule", "fixed_threshold", "maintenance_remind_days", "store_location_id", "qr_base_url", "place_name"];

async fn settings_json(svc: &AssetService) -> Value {
    let mut m = Map::new();
    for k in CFG_KEYS {
        let raw: Option<String> =
            sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(format!("assets.{k}")).fetch_optional(&svc.db).await.ok().flatten();
        let v = match raw {
            Some(s) => serde_json::from_str::<Value>(&s).unwrap_or(Value::String(s)),
            None => Value::Null,
        };
        let empty = v.is_null() || v.as_str() == Some("");
        m.insert(k.to_string(), if empty { default_of(k) } else { v });
    }
    Value::Object(m)
}

// ── danh sách ─────────────────────────────────────────────────────────────────────────────────
async fn list_rows(svc: &AssetService, sql: &str) -> Vec<Value> {
    sqlx::query(sqlx::AssertSqlSafe(sql.to_string())).fetch_all(&svc.db).await.map(|rs| rs.iter().map(row_json).collect()).unwrap_or_default()
}
async fn list_categories(svc: &AssetService, all: bool) -> Vec<Value> {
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
async fn list_locations(svc: &AssetService, all: bool) -> Vec<Value> {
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
async fn list_sources(svc: &AssetService, all: bool) -> Vec<Value> {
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

fn all_flag(q: &HashMap<String, String>) -> bool {
    q.get("all").map(|s| s == "1").unwrap_or(false)
}

async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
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
enum T {
    S(usize),             // chuỗi, độ dài tối đa
    N(f64, f64),          // số thực
    I(i64, i64),          // số nguyên
    B,                    // bool → 0/1
    E(&'static [&'static str]),
}
struct F {
    name: &'static str,
    label: &'static str,
    t: T,
    required: bool,
}
enum V {
    Null,
    Int(i64),
    Real(f64),
    Text(String),
}

fn num_of(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

/// Trả về danh sách (cột, giá trị) hợp lệ; `partial` ⇒ chỉ các trường có mặt.
fn collect(b: &Value, specs: &[F], partial: bool) -> Result<Vec<(&'static str, V)>, String> {
    let mut out = vec![];
    for f in specs {
        let raw = b.get(f.name);
        let missing = raw.map_or(true, |v| v.is_null() || v.as_str().map_or(false, |s| s.trim().is_empty() && !matches!(f.t, T::S(_))));
        let blank_str = raw.and_then(|v| v.as_str()).map_or(false, |s| s.trim().is_empty());
        if missing || (blank_str && f.required) {
            if f.required && !partial {
                return Err(format!("{} là bắt buộc", f.label));
            }
            if f.required && partial && raw.is_some() {
                return Err(format!("{} là bắt buộc", f.label));
            }
            if raw.is_some() && !partial {
                continue;
            }
            if raw.is_some() {
                out.push((f.name, V::Null));
            }
            continue;
        }
        let v = raw.unwrap();
        out.push((
            f.name,
            match f.t {
                T::S(max) => {
                    let s = v.as_str().map(|s| s.trim().to_string()).ok_or_else(|| format!("{} không hợp lệ", f.label))?;
                    if s.chars().count() > max {
                        return Err(format!("{} tối đa {max} ký tự", f.label));
                    }
                    if s.is_empty() { V::Null } else { V::Text(s) }
                }
                T::N(lo, hi) => {
                    let n = num_of(v).ok_or_else(|| format!("{} phải là số", f.label))?;
                    if n < lo || n > hi {
                        return Err(format!("{} phải từ {lo} đến {hi}", f.label));
                    }
                    V::Real(n)
                }
                T::I(lo, hi) => {
                    let n = num_of(v).filter(|n| n.fract() == 0.0).ok_or_else(|| format!("{} phải là số nguyên", f.label))? as i64;
                    if n < lo || n > hi {
                        return Err(format!("{} phải từ {lo} đến {hi}", f.label));
                    }
                    V::Int(n)
                }
                T::B => V::Int(match v {
                    Value::Bool(x) => *x as i64,
                    Value::Number(n) => (n.as_f64().unwrap_or(0.0) != 0.0) as i64,
                    Value::String(s) => matches!(s.as_str(), "1" | "true") as i64,
                    _ => 0,
                }),
                T::E(vals) => {
                    let s = v.as_str().unwrap_or("");
                    if !vals.contains(&s) {
                        return Err(format!("{} không hợp lệ", f.label));
                    }
                    V::Text(s.to_string())
                }
            },
        ));
    }
    Ok(out)
}

fn get_text<'a>(d: &'a [(&'static str, V)], k: &str) -> Option<&'a str> {
    d.iter().find(|(n, _)| *n == k).and_then(|(_, v)| if let V::Text(s) = v { Some(s.as_str()) } else { None })
}
fn put_text(d: &mut Vec<(&'static str, V)>, k: &'static str, s: String) {
    d.retain(|(n, _)| *n != k);
    d.push((k, V::Text(s)));
}

fn bind_v(qb: &mut QueryBuilder<Sqlite>, v: V) {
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

async fn insert_row(svc: &AssetService, table: &'static str, mut d: Vec<(&'static str, V)>, uid: i64) -> Result<i64, Response> {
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

async fn update_row(svc: &AssetService, table: &'static str, id: i64, mut d: Vec<(&'static str, V)>) -> Result<(), Response> {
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

use axum::response::Response;

async fn audit(svc: &AssetService, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<&Value>) {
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
}

async fn need_manage(u: &platform_core::User) -> Result<(), Response> {
    if u.can(PERM_MANAGE) {
        Ok(())
    } else {
        Err(into_resp(forbidden("Chỉ người quản lý tài sản (Phòng HCTH) được thực hiện")))
    }
}

async fn row_by_id(svc: &AssetService, table: &str, id: i64) -> Option<Value> {
    sqlx::query(sqlx::AssertSqlSafe(format!("SELECT * FROM {table} WHERE id = ? AND deleted_at IS NULL"))).bind(id).fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r))
}
fn s_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
async fn count_used(svc: &AssetService, col: &str, id: i64) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM ast_assets WHERE {col} = ? AND deleted_at IS NULL"))).bind(id).fetch_one(&svc.db).await.unwrap_or(0)
}

// ── loại tài sản ──────────────────────────────────────────────────────────────────────────────
fn cat_specs() -> Vec<F> {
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
fn code_ok(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c))
}
fn norm_cat(d: &mut Vec<(&'static str, V)>) -> Result<(), String> {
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
        if !has_rate && !d.iter().any(|(n, _)| *n == "depreciation_rate") {
            d.push(("depreciation_rate", V::Real((100.0 / l * 100.0).round() / 100.0)));
        }
    }
    Ok(())
}
async fn cat_dup(svc: &AssetService, code: &str, except: i64) -> bool {
    sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM ast_categories WHERE code = ? AND deleted_at IS NULL AND id <> ?")
        .bind(code)
        .bind(except)
        .fetch_one(&svc.db)
        .await
        .unwrap_or(0)
        > 0
}

async fn cats_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(Value::Array(list_categories(&svc, all_flag(&q)).await))
}
async fn cat_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let mut d = collect(&b, &cat_specs(), false).map_err(|m| into_resp(bad(m)))?;
    norm_cat(&mut d).map_err(|m| into_resp(bad(m)))?;
    let code = get_text(&d, "code").unwrap_or("").to_string();
    if cat_dup(&svc, &code, 0).await {
        return Err(into_resp(bad(format!("Mã loại {code} đã tồn tại"))));
    }
    let id = insert_row(&svc, "ast_categories", d, u.id).await?;
    audit(&svc, u.id, "asset_category.create", "asset_category", Some(id), &format!("Thêm loại tài sản {}", s_of(&b, "name")), Some(&b)).await;
    ok(json!({ "id": id }))
}
async fn cat_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let c = row_by_id(&svc, "ast_categories", cid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy loại tài sản")))?;
    let mut d = collect(&b, &cat_specs(), true).map_err(|m| into_resp(bad(m)))?;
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
async fn cat_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let c = row_by_id(&svc, "ast_categories", cid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    if count_used(&svc, "category_id", cid).await > 0 {
        return Err(into_resp(bad("Loại này đang có tài sản — chỉ có thể ngừng sử dụng (bỏ chọn \"Đang dùng\")")));
    }
    sqlx::query("UPDATE ast_categories SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(cid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_category.delete", "asset_category", Some(cid), &format!("Xóa loại tài sản {}", s_of(&c, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── địa điểm ──────────────────────────────────────────────────────────────────────────────────
fn loc_specs() -> Vec<F> {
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
async fn locs_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(Value::Array(list_locations(&svc, all_flag(&q)).await))
}
async fn loc_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let d = collect(&b, &loc_specs(), false).map_err(|m| into_resp(bad(m)))?;
    let id = insert_row(&svc, "ast_locations", d, u.id).await?;
    audit(&svc, u.id, "asset_location.create", "asset_location", Some(id), &format!("Thêm địa điểm {}", s_of(&b, "name")), None).await;
    ok(json!({ "id": id }))
}
async fn loc_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let l = row_by_id(&svc, "ast_locations", lid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy địa điểm")))?;
    let d = collect(&b, &loc_specs(), true).map_err(|m| into_resp(bad(m)))?;
    update_row(&svc, "ast_locations", lid, d).await?;
    audit(&svc, u.id, "asset_location.update", "asset_location", Some(lid), &format!("Cập nhật địa điểm {}", s_of(&l, "name")), Some(&b)).await;
    ok(json!({ "ok": true }))
}
async fn loc_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let l = row_by_id(&svc, "ast_locations", lid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    if count_used(&svc, "location_id", lid).await > 0 {
        return Err(into_resp(bad("Địa điểm đang có tài sản — chỉ có thể ngừng sử dụng")));
    }
    sqlx::query("UPDATE ast_locations SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(lid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_location.delete", "asset_location", Some(lid), &format!("Xóa địa điểm {}", s_of(&l, "name")), None).await;
    ok(json!({ "ok": true }))
}

// ── nguồn hình thành ──────────────────────────────────────────────────────────────────────────
fn src_specs() -> Vec<F> {
    vec![
        F { name: "code", label: "Mã nguồn", t: T::S(20), required: true },
        F { name: "name", label: "Tên nguồn", t: T::S(200), required: true },
        F { name: "description", label: "Mô tả", t: T::S(1000), required: false },
        F { name: "sort_order", label: "Thứ tự", t: T::I(i64::MIN, i64::MAX), required: false },
        F { name: "active", label: "Đang dùng", t: T::B, required: false },
    ]
}
async fn srcs_list(Extension(svc): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    ok(Value::Array(list_sources(&svc, all_flag(&q)).await))
}
async fn src_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let d = collect(&b, &src_specs(), false).map_err(|m| into_resp(bad(m)))?;
    let id = insert_row(&svc, "ast_sources", d, u.id).await?;
    audit(&svc, u.id, "asset_source.create", "asset_source", Some(id), &format!("Thêm nguồn hình thành {}", s_of(&b, "name")), None).await;
    ok(json!({ "id": id }))
}
async fn src_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(sid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let s = row_by_id(&svc, "ast_sources", sid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy nguồn hình thành")))?;
    let d = collect(&b, &src_specs(), true).map_err(|m| into_resp(bad(m)))?;
    update_row(&svc, "ast_sources", sid, d).await?;
    audit(&svc, u.id, "asset_source.update", "asset_source", Some(sid), &format!("Cập nhật nguồn {}", s_of(&s, "name")), Some(&b)).await;
    ok(json!({ "ok": true }))
}
async fn src_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(sid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u).await?;
    let s = row_by_id(&svc, "ast_sources", sid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy")))?;
    if count_used(&svc, "source_id", sid).await > 0 {
        return Err(into_resp(bad("Nguồn đang được dùng — chỉ có thể ngừng sử dụng")));
    }
    sqlx::query("UPDATE ast_sources SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(sid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    audit(&svc, u.id, "asset_source.delete", "asset_source", Some(sid), &format!("Xóa nguồn {}", s_of(&s, "name")), None).await;
    ok(json!({ "ok": true }))
}

async fn settings_get(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(settings_json(&svc).await)
}

/// `GET /api/assets/settings` đọc ở Rust; `PUT` (ghi cấu hình, bộ nhớ đệm Node) vẫn do Node xử lý.
pub fn routes_with(svc: AssetService) -> Router<crate::AppState> {
    Router::new()
        .route("/api/assets/meta", get(meta))
        .route("/api/assets/categories", get(cats_list).post(cat_create))
        .route("/api/assets/categories/{cid}", put(cat_update).delete(cat_delete))
        .route("/api/assets/locations", get(locs_list).post(loc_create))
        .route("/api/assets/locations/{lid}", put(loc_update).delete(loc_delete))
        .route("/api/assets/sources", get(srcs_list).post(src_create))
        .route("/api/assets/sources/{sid}", put(src_update).delete(src_delete))
        .route("/api/assets/settings", get(settings_get).put(crate::proxy::proxy_handler))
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
}
