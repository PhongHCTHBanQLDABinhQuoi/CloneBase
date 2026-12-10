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

// ── sổ tài sản (đọc): danh sách, tra mã ───────────────────────────────────────────────────────
const ASSET_SELECT: &str = "SELECT a.*, c.name AS category_name, c.code AS category_code, c.depreciation_rate AS cat_rate, \
    c.useful_life_years AS cat_life, c.maintenance_months AS cat_maint, \
    d.name AS department_name, u.full_name AS holder_name, l.name AS location_name, s.name AS source_name \
  FROM ast_assets a \
  LEFT JOIN ast_categories c ON c.id = a.category_id LEFT JOIN departments d ON d.id = a.department_id \
  LEFT JOIN users u ON u.id = a.holder_id LEFT JOIN ast_locations l ON l.id = a.location_id LEFT JOIN ast_sources s ON s.id = a.source_id";

fn f64_of(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(|x| x.as_f64())
}
fn label_of(tbl: &[(&str, &str)], k: &str) -> String {
    tbl.iter().find(|(a, _)| *a == k).map(|(_, b)| b.to_string()).unwrap_or_else(|| k.to_string())
}

/// Gắn hao mòn/giá trị còn lại + nhãn vào từng hàng (giống `decorate` của Node).
async fn decorate(svc: &AssetService, rows: &mut [Value], year: i64) {
    let rule = {
        let cfg = settings_json(svc).await;
        cfg.get("first_year_rule").and_then(|v| v.as_str()).unwrap_or("full").to_string()
    };
    let mut closed: HashMap<i64, HashMap<i64, (f64, f64)>> = HashMap::new();
    if let Ok(rs) = sqlx::query("SELECT asset_id, year, amount, accumulated FROM ast_depreciation").fetch_all(&svc.db).await {
        use sqlx::Row;
        for r in rs {
            closed.entry(r.get::<i64, _>(0)).or_default().insert(r.get::<i64, _>(1), (r.get::<f64, _>(2), r.get::<f64, _>(3)));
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
        m.insert("status_label".into(), json!(label_of(STATUS, &status)));
        m.insert("kind_label".into(), json!(label_of(KIND, &kind)));
        let on_book = crate::assets::ON_BOOK.contains(&status.as_str());
        m.insert("maintenance_due".into(), json!(next_m.map_or(false, |d| d <= due) && on_book));
    }
}

fn int_q(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|s| s.trim().parse().ok()).filter(|n: &i64| *n != 0)
}

async fn assets_list(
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

async fn assets_list_inner(svc: &AssetService, u: &platform_core::User, q: &HashMap<String, String>) -> Out {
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
    decorate(svc, &mut rows, year).await;
    let page = int_q(q, "page").unwrap_or(1).max(1);
    let size = int_q(q, "size").unwrap_or(50).clamp(1, 1000);
    let sum = |k: &str| rows.iter().map(|a| f64_of(a, k).unwrap_or(0.0)).sum::<f64>();
    let totals = json!({ "count": rows.len(), "quantity": sum("quantity"), "original_cost": sum("original_cost"), "accumulated": sum("accumulated"), "remaining": sum("remaining") });
    let total = rows.len();
    let items: Vec<Value> = rows.into_iter().skip(((page - 1) * size) as usize).take(size as usize).collect();
    ok(json!({ "items": items, "total": total, "page": page, "size": size, "totals": totals, "year": year }))
}

/// Tầng 2: quản lý/giữ/phòng quản lý, người từng giao-nhận-báo hỏng, tổ kiểm kê.
async fn can_view_asset(svc: &AssetService, u: &platform_core::User, a: &Value) -> bool {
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

async fn asset_lookup(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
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

async fn rows_of(svc: &AssetService, sql: &'static str, binds: &[i64]) -> Vec<Value> {
    let mut q = sqlx::query(sql);
    for b in binds {
        q = q.bind(*b);
    }
    q.fetch_all(&svc.db).await.map(|rs| rs.iter().map(row_json).collect()).unwrap_or_default()
}
async fn one_of(svc: &AssetService, sql: &'static str, binds: &[i64]) -> Value {
    rows_of(svc, sql, binds).await.into_iter().next().unwrap_or(Value::Null)
}

async fn asset_detail(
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
        .route("/api/assets", get(assets_list).post(crate::proxy::proxy_handler))
        .route("/api/assets/lookup", get(asset_lookup))
        .route("/api/assets/labels", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/assets/moves", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/assets/audits", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/assets/depreciation", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/assets/import", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/assets/mine", axum::routing::any(crate::proxy::proxy_handler))
        .route("/api/assets/{id}", get(asset_detail).put(crate::proxy::proxy_handler).delete(crate::proxy::proxy_handler))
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
