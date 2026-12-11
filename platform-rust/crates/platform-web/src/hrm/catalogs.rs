//! hrm::catalogs — DANH MỤC: loại hợp đồng (số ngày nhắc hết hạn riêng), lý do nghỉ việc (H3).
//! Port từ `server/modules/hrm/catalogs.js`. Đọc: mọi người đăng nhập (dùng cho biểu mẫu); sửa: `hrm.manage`.

use super::{bind_one, e, id_param, need_manage, HrmService, Q};
use crate::auth::AuthUser;
use crate::meetings::{bad, guard_csrf, into_resp, not_found, now_str, ok, Out};
use axum::extract::{Extension, Path, Query};
use axum::http::HeaderMap;
use axum::routing::{get, put};
use axum::{Json, Router};
use serde_json::{json, Map, Value};

type Svc = Extension<HrmService>;

const LR_CATEGORIES: &[(&str, &str)] = &[("voluntary", "Tự nguyện"), ("involuntary", "Không tự nguyện"), ("retire", "Nghỉ hưu"), ("transfer", "Chuyển công tác"), ("other", "Khác")];

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/hrm/contract-types", get(ct_list).post(ct_create))
        .route("/api/hrm/contract-types/{rid}", put(ct_update).delete(ct_remove))
        .route("/api/hrm/leave-reasons", get(lr_list).post(lr_create))
        .route("/api/hrm/leave-reasons/{rid}", put(lr_update).delete(lr_remove))
        .route("/api/hrm/leave-reason-categories", get(lr_categories))
}

fn str_field(b: &Value, out: &mut Map<String, Value>, key: &str, max: usize, label: &str, req: bool, partial: bool) -> Result<(), axum::response::Response> {
    match b.get(key) {
        None if !partial && req => return Err(into_resp(bad(format!("{label} là bắt buộc")))),
        None => {}
        Some(v) => {
            let s = v.as_str().unwrap_or("").trim().to_string();
            if req && s.is_empty() {
                return Err(into_resp(bad(format!("{label} là bắt buộc"))));
            }
            if s.chars().count() > max {
                return Err(into_resp(bad(format!("{label} tối đa {max} ký tự"))));
            }
            out.insert(key.into(), json!(s));
        }
    }
    Ok(())
}
fn int_field(b: &Value, out: &mut Map<String, Value>, key: &str, lo: i64, hi: i64, label: &str) -> Result<(), axum::response::Response> {
    if let Some(v) = b.get(key) {
        let n = v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).ok_or_else(|| into_resp(bad(format!("{label} phải là số nguyên"))))?;
        if !(lo..=hi).contains(&n) {
            return Err(into_resp(bad(format!("{label} tối thiểu {lo}, tối đa {hi}"))));
        }
        out.insert(key.into(), json!(n));
    }
    Ok(())
}
fn bool_field(b: &Value, out: &mut Map<String, Value>, key: &str) {
    if let Some(v) = b.get(key) {
        out.insert(key.into(), json!(matches!(v, Value::Bool(true)) || v.as_i64() == Some(1)));
    }
}

async fn used_of(svc: &HrmService, sql: &str, id: i64, name: &str) -> i64 {
    svc.count(sql, &[json!(id), json!(name)]).await.unwrap_or(0)
}

// ── Loại hợp đồng ────────────────────────────────────────────────────────────────────────────
fn validate_ct(b: &Value, partial: bool) -> Result<Map<String, Value>, axum::response::Response> {
    let mut out = Map::new();
    str_field(b, &mut out, "code", 30, "Mã loại", false, partial)?;
    str_field(b, &mut out, "name", 200, "Tên loại hợp đồng", true, partial)?;
    bool_field(b, &mut out, "has_term");
    int_field(b, &mut out, "remind_days", 0, 365, "Số ngày nhắc trước khi hết hạn")?;
    str_field(b, &mut out, "note", 1000, "Ghi chú", false, partial)?;
    int_field(b, &mut out, "sort_order", 0, 9999, "Thứ tự")?;
    bool_field(b, &mut out, "active");
    if out.get("has_term") == Some(&json!(false)) {
        out.insert("remind_days".into(), json!(0));
    }
    Ok(out)
}
const CT_USED_SQL: &str = "SELECT COUNT(*) FROM hrm_contracts WHERE deleted_at IS NULL AND (contract_type_id = ? OR (contract_type_id IS NULL AND contract_type = ?))";

#[derive(serde::Deserialize, Default)]
struct AllQ {
    all: Option<String>,
}
async fn ct_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<AllQ>) -> Out {
    let all = q.all.as_deref() == Some("1") && HrmService::can_manage(&u);
    let mut rows = e(svc.rows(&format!("SELECT * FROM hrm_contract_types WHERE deleted_at IS NULL {} ORDER BY sort_order, id", if all { "" } else { "AND active = 1" }), &[]).await)?;
    for x in rows.iter_mut() {
        let used = used_of(&svc, CT_USED_SQL, x["id"].as_i64().unwrap_or(0), x["name"].as_str().unwrap_or("")).await;
        if let Some(m) = x.as_object_mut() {
            m.insert("used".into(), json!(used));
        }
    }
    ok(json!(rows))
}
async fn ct_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut d = validate_ct(&b, false)?;
    if let Some(Value::String(c)) = d.get_mut("code") {
        *c = c.to_uppercase();
        if e(svc.row("SELECT 1 AS x FROM hrm_contract_types WHERE code = ? AND deleted_at IS NULL", &[json!(c.clone())]).await)?.is_some() {
            return Err(into_resp(bad(format!("Mã {c} đã tồn tại"))));
        }
    }
    d.entry("active").or_insert(json!(true));
    let t = now_str();
    let mut cols: Vec<String> = d.keys().cloned().collect();
    let mut binds: Vec<Value> = cols.iter().map(|k| bool_to_int(&d[k])).collect();
    for (c, v) in [("created_at", json!(t.clone())), ("updated_at", json!(t))] {
        cols.push(c.into());
        binds.push(v);
    }
    let sql = format!("INSERT INTO hrm_contract_types ({}) VALUES ({})", cols.join(", "), cols.iter().map(|_| "?").collect::<Vec<_>>().join(", "));
    let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for v in &binds {
        q = bind_one(q, v);
    }
    let id = e(q.execute(&svc.db).await.map_err(crate::meetings::db_err))?.last_insert_rowid();
    svc.audit(Some(u.id), "hrm.contract-types.create", "hrm_contract_types", Some(id), &format!("Thêm loại hợp đồng: {}", d["name"].as_str().unwrap_or("")), None).await;
    ok(json!({ "id": id }))
}
async fn ct_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let row = e(svc.row("SELECT * FROM hrm_contract_types WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy loại hợp đồng")))?;
    let mut d = validate_ct(&b, true)?;
    if row["has_term"].as_i64().unwrap_or(1) == 0 || d.get("has_term") == Some(&json!(false)) {
        d.insert("remind_days".into(), json!(0));
    }
    if let Some(Value::String(c)) = d.get_mut("code") {
        *c = c.to_uppercase();
        if e(svc.row("SELECT 1 AS x FROM hrm_contract_types WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[json!(c.clone()), json!(rid)]).await)?.is_some() {
            return Err(into_resp(bad(format!("Mã {c} đã tồn tại"))));
        }
    }
    if d.is_empty() {
        return ok(json!({ "ok": true }));
    }
    let t = now_str();
    let mut tx = e(svc.db.begin().await.map_err(crate::meetings::db_err))?;
    {
        let mut sets: Vec<String> = d.keys().map(|k| format!("{k} = ?")).collect();
        let mut binds: Vec<Value> = d.values().map(bool_to_int).collect();
        sets.push("updated_at = ?".into());
        binds.push(json!(t));
        let sql = format!("UPDATE hrm_contract_types SET {} WHERE id = ?", sets.join(", "));
        let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
        for v in &binds {
            q = bind_one(q, v);
        }
        q = q.bind(rid);
        e(q.execute(&mut *tx).await.map_err(crate::meetings::db_err))?;
    }
    if let Some(new_name) = d.get("name").and_then(Value::as_str) {
        if new_name != row["name"].as_str().unwrap_or("") {
            e(sqlx::query("UPDATE hrm_contracts SET contract_type = ? WHERE contract_type_id = ?").bind(new_name).bind(rid).execute(&mut *tx).await.map_err(crate::meetings::db_err))?;
        }
    }
    e(tx.commit().await.map_err(crate::meetings::db_err))?;
    let name = d.get("name").and_then(Value::as_str).map(String::from).unwrap_or_else(|| row["name"].as_str().unwrap_or("").to_string());
    svc.audit(Some(u.id), "hrm.contract-types.update", "hrm_contract_types", Some(rid), &format!("Sửa loại hợp đồng: {name}"), None).await;
    ok(json!({ "ok": true }))
}
async fn ct_remove(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let row = e(svc.row("SELECT * FROM hrm_contract_types WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy loại hợp đồng")))?;
    let used = used_of(&svc, CT_USED_SQL, rid, row["name"].as_str().unwrap_or("")).await;
    if used > 0 {
        return Err(into_resp(bad(format!("Loại hợp đồng đang được dùng {used} lần: hãy ngừng sử dụng thay vì xóa"))));
    }
    let t = now_str();
    e(sqlx::query("UPDATE hrm_contract_types SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(&t).bind(&t).bind(rid).execute(&svc.db).await.map_err(crate::meetings::db_err))?;
    svc.audit(Some(u.id), "hrm.contract-types.delete", "hrm_contract_types", Some(rid), &format!("Xóa loại hợp đồng: {}", row["name"].as_str().unwrap_or("")), None).await;
    ok(json!({ "ok": true }))
}

// ── Lý do nghỉ việc ──────────────────────────────────────────────────────────────────────────
fn validate_lr(b: &Value, partial: bool) -> Result<Map<String, Value>, axum::response::Response> {
    let mut out = Map::new();
    str_field(b, &mut out, "code", 30, "Mã", false, partial)?;
    str_field(b, &mut out, "name", 300, "Lý do nghỉ việc", true, partial)?;
    match b.get("category") {
        Some(v) => {
            let s = v.as_str().unwrap_or("");
            if !LR_CATEGORIES.iter().any(|(c, _)| *c == s) {
                return Err(into_resp(bad("Nhóm lý do không hợp lệ")));
            }
            out.insert("category".into(), json!(s));
        }
        None if !partial => return Err(into_resp(bad("Nhóm lý do là bắt buộc"))),
        None => {}
    }
    int_field(b, &mut out, "sort_order", 0, 9999, "Thứ tự")?;
    bool_field(b, &mut out, "active");
    Ok(out)
}
const LR_USED_SQL: &str = "SELECT COUNT(*) FROM hrm_profiles WHERE leave_reason_id = ? AND ? IS NOT NULL";

async fn lr_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<AllQ>) -> Out {
    let all = q.all.as_deref() == Some("1") && HrmService::can_manage(&u);
    let mut rows = e(svc.rows(&format!("SELECT * FROM hrm_leave_reasons WHERE deleted_at IS NULL {} ORDER BY sort_order, id", if all { "" } else { "AND active = 1" }), &[]).await)?;
    for x in rows.iter_mut() {
        let used = used_of(&svc, LR_USED_SQL, x["id"].as_i64().unwrap_or(0), x["name"].as_str().unwrap_or("")).await;
        if let Some(m) = x.as_object_mut() {
            m.insert("used".into(), json!(used));
        }
    }
    ok(json!(rows))
}
async fn lr_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut d = validate_lr(&b, false)?;
    if let Some(Value::String(c)) = d.get_mut("code") {
        *c = c.to_uppercase();
        if e(svc.row("SELECT 1 AS x FROM hrm_leave_reasons WHERE code = ? AND deleted_at IS NULL", &[json!(c.clone())]).await)?.is_some() {
            return Err(into_resp(bad(format!("Mã {c} đã tồn tại"))));
        }
    }
    d.entry("active").or_insert(json!(true));
    let t = now_str();
    let mut cols: Vec<String> = d.keys().cloned().collect();
    let mut binds: Vec<Value> = cols.iter().map(|k| bool_to_int(&d[k])).collect();
    for (c, v) in [("created_at", json!(t.clone())), ("updated_at", json!(t))] {
        cols.push(c.into());
        binds.push(v);
    }
    let sql = format!("INSERT INTO hrm_leave_reasons ({}) VALUES ({})", cols.join(", "), cols.iter().map(|_| "?").collect::<Vec<_>>().join(", "));
    let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for v in &binds {
        q = bind_one(q, v);
    }
    let id = e(q.execute(&svc.db).await.map_err(crate::meetings::db_err))?.last_insert_rowid();
    svc.audit(Some(u.id), "hrm.leave-reasons.create", "hrm_leave_reasons", Some(id), &format!("Thêm lý do nghỉ việc: {}", d["name"].as_str().unwrap_or("")), None).await;
    ok(json!({ "id": id }))
}
async fn lr_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let row = e(svc.row("SELECT * FROM hrm_leave_reasons WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy lý do nghỉ việc")))?;
    let mut d = validate_lr(&b, true)?;
    if let Some(Value::String(c)) = d.get_mut("code") {
        *c = c.to_uppercase();
        if e(svc.row("SELECT 1 AS x FROM hrm_leave_reasons WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[json!(c.clone()), json!(rid)]).await)?.is_some() {
            return Err(into_resp(bad(format!("Mã {c} đã tồn tại"))));
        }
    }
    if d.is_empty() {
        return ok(json!({ "ok": true }));
    }
    let t = now_str();
    let mut sets: Vec<String> = d.keys().map(|k| format!("{k} = ?")).collect();
    let mut binds: Vec<Value> = d.values().map(bool_to_int).collect();
    sets.push("updated_at = ?".into());
    binds.push(json!(t));
    let sql = format!("UPDATE hrm_leave_reasons SET {} WHERE id = ?", sets.join(", "));
    let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for v in &binds {
        q = bind_one(q, v);
    }
    q = q.bind(rid);
    e(q.execute(&svc.db).await.map_err(crate::meetings::db_err))?;
    let name = d.get("name").and_then(Value::as_str).map(String::from).unwrap_or_else(|| row["name"].as_str().unwrap_or("").to_string());
    svc.audit(Some(u.id), "hrm.leave-reasons.update", "hrm_leave_reasons", Some(rid), &format!("Sửa lý do nghỉ việc: {name}"), None).await;
    ok(json!({ "ok": true }))
}
async fn lr_remove(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let row = e(svc.row("SELECT * FROM hrm_leave_reasons WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy lý do nghỉ việc")))?;
    let used = used_of(&svc, LR_USED_SQL, rid, row["name"].as_str().unwrap_or("")).await;
    if used > 0 {
        return Err(into_resp(bad(format!("Lý do nghỉ việc đang được dùng {used} lần: hãy ngừng sử dụng thay vì xóa"))));
    }
    let t = now_str();
    e(sqlx::query("UPDATE hrm_leave_reasons SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(&t).bind(&t).bind(rid).execute(&svc.db).await.map_err(crate::meetings::db_err))?;
    svc.audit(Some(u.id), "hrm.leave-reasons.delete", "hrm_leave_reasons", Some(rid), &format!("Xóa lý do nghỉ việc: {}", row["name"].as_str().unwrap_or("")), None).await;
    ok(json!({ "ok": true }))
}
async fn lr_categories(AuthUser(_u): AuthUser) -> Out {
    ok(json!(LR_CATEGORIES.iter().map(|(c, n)| (c.to_string(), json!(n))).collect::<Map<_, _>>()))
}

/// `bool` JSON (từ `bool_field`) → 0/1 để bind SQLite (cột INTEGER).
fn bool_to_int(v: &Value) -> Value {
    match v {
        Value::Bool(b) => json!(*b as i64),
        o => o.clone(),
    }
}
