//! hrm::customfields — TRƯỜNG TÙY CHỈNH CỦA HỒ SƠ (H3). Port từ `server/modules/hrm/customfields.js`.
//! Người có `hrm.manage` định nghĩa nhóm, kiểu (văn bản/số/ngày/chọn một/chọn nhiều/có-không), bắt buộc,
//! cờ nhạy cảm (chỉ HR đúng quyền + chính chủ xem — áp dụng ở `hrm.rs::custom_values`/`validate_custom`).

use super::{bind_one, e, id_param, need_manage, HrmService, Q};
use crate::auth::AuthUser;
use crate::meetings::{bad, guard_csrf, into_resp, not_found, now_str, ok, Out};
use axum::extract::{Extension, Path, Query};
use axum::http::HeaderMap;
use axum::routing::{get, put};
use axum::{Json, Router};
use serde_json::{json, Map, Value};

const CF_TYPES: &[(&str, &str)] = &[("text", "Văn bản"), ("number", "Số"), ("date", "Ngày"), ("select", "Chọn một"), ("multiselect", "Chọn nhiều"), ("bool", "Có/không")];

type Svc = Extension<HrmService>;

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/hrm/custom-fields", get(list).post(create))
        .route("/api/hrm/custom-fields/{rid}", put(update).delete(remove))
}

/// Kiểm `body` theo `SCHEMA` của Node. `partial` = sửa (chỉ trường có gửi).
fn validate(b: &Value, partial: bool) -> Result<Map<String, Value>, axum::response::Response> {
    let mut out = Map::new();
    if let Some(v) = b.get("label") {
        let s = v.as_str().unwrap_or("").trim().to_string();
        if s.is_empty() {
            return Err(into_resp(bad("Tên trường là bắt buộc")));
        }
        if s.chars().count() > 200 {
            return Err(into_resp(bad("Tên trường tối đa 200 ký tự")));
        }
        out.insert("label".into(), json!(s));
    } else if !partial {
        return Err(into_resp(bad("Tên trường là bắt buộc")));
    }
    if let Some(v) = b.get("group_name") {
        let s = v.as_str().unwrap_or("").trim().to_string();
        if s.chars().count() > 120 {
            return Err(into_resp(bad("Nhóm tối đa 120 ký tự")));
        }
        out.insert("group_name".into(), json!(s));
    }
    match b.get("field_type") {
        Some(v) => {
            let s = v.as_str().unwrap_or("");
            if !CF_TYPES.iter().any(|(c, _)| *c == s) {
                return Err(into_resp(bad("Kiểu dữ liệu không hợp lệ")));
            }
            out.insert("field_type".into(), json!(s));
        }
        None if !partial => return Err(into_resp(bad("Kiểu dữ liệu là bắt buộc"))),
        None => {}
    }
    if let Some(v) = b.get("options") {
        if !v.is_array() {
            return Err(into_resp(bad("Danh sách lựa chọn phải là mảng")));
        }
        out.insert("options".into(), v.clone());
    }
    for k in ["required", "sensitive", "active"] {
        if let Some(v) = b.get(k) {
            out.insert(k.into(), json!(matches!(v, Value::Bool(true)) || v.as_i64() == Some(1)));
        }
    }
    if let Some(v) = b.get("help") {
        let s = v.as_str().unwrap_or("").trim().to_string();
        if s.chars().count() > 500 {
            return Err(into_resp(bad("Hướng dẫn tối đa 500 ký tự")));
        }
        out.insert("help".into(), json!(s));
    }
    if let Some(v) = b.get("sort_order") {
        let n = v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).ok_or_else(|| into_resp(bad("Thứ tự phải là số nguyên")))?;
        if !(0..=9999).contains(&n) {
            return Err(into_resp(bad("Thứ tự tối thiểu 0, tối đa 9999")));
        }
        out.insert("sort_order".into(), json!(n));
    }
    Ok(out)
}

/// Chuẩn hóa `options` (chỉ áp dụng cho kiểu select/multiselect): duy nhất, cắt khoảng trắng, bỏ rỗng, tối đa 200.
fn clean_options(opts_in: Option<&Value>, ty: &str) -> Result<Option<String>, axum::response::Response> {
    if !matches!(ty, "select" | "multiselect") {
        return Ok(None);
    }
    let mut seen = std::collections::BTreeSet::new();
    let mut out = vec![];
    for x in opts_in.and_then(Value::as_array).into_iter().flatten() {
        let s = x.as_str().unwrap_or("").trim().to_string();
        if !s.is_empty() && seen.insert(s.clone()) {
            out.push(s);
            if out.len() >= 200 {
                break;
            }
        }
    }
    if out.is_empty() {
        return Err(into_resp(bad("Kiểu chọn cần có ít nhất một lựa chọn")));
    }
    Ok(Some(serde_json::to_string(&out).unwrap_or_default()))
}

#[derive(serde::Deserialize, Default)]
struct ListQ {
    all: Option<String>,
}
async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<ListQ>) -> Out {
    let all = q.all.as_deref() == Some("1") && HrmService::can_manage(&u);
    let mut rows = e(svc.custom_fields(all).await)?;
    for f in rows.iter_mut() {
        let n = e(svc.count("SELECT COUNT(*) FROM hrm_custom_values WHERE field_id = ?", &[f["id"].clone()]).await)?;
        if let Some(m) = f.as_object_mut() {
            m.insert("value_count".into(), json!(n));
        }
    }
    ok(json!({ "rows": rows, "types": CF_TYPES.iter().map(|(c, n)| (c.to_string(), json!(n))).collect::<Map<_, _>>() }))
}

async fn create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let d = validate(&b, false)?;
    let ty = d["field_type"].as_str().unwrap_or("");
    let options = clean_options(d.get("options"), ty)?;
    let t = now_str();
    let mut q: Q = sqlx::query(
        "INSERT INTO hrm_custom_fields (label, group_name, field_type, options, required, sensitive, help, sort_order, active, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    let group_name = d.get("group_name").and_then(Value::as_str).filter(|s| !s.is_empty());
    let help = d.get("help").and_then(Value::as_str).filter(|s| !s.is_empty());
    let required = d.get("required").map_or(0, |v| v.as_bool().unwrap_or(false) as i64);
    let sensitive = d.get("sensitive").map_or(0, |v| v.as_bool().unwrap_or(false) as i64);
    let sort_order = d.get("sort_order").and_then(Value::as_i64).unwrap_or(0);
    let active = d.get("active").map_or(1, |v| v.as_bool().unwrap_or(true) as i64);
    q = bind_one(q, &json!(d["label"]));
    q = bind_one(q, &json!(group_name));
    q = bind_one(q, &json!(ty));
    q = bind_one(q, &json!(options));
    q = bind_one(q, &json!(required));
    q = bind_one(q, &json!(sensitive));
    q = bind_one(q, &json!(help));
    q = bind_one(q, &json!(sort_order));
    q = bind_one(q, &json!(active));
    q = bind_one(q, &json!(u.id));
    q = bind_one(q, &json!(t));
    q = bind_one(q, &json!(t));
    let id = e(q.execute(&svc.db).await.map_err(crate::meetings::db_err))?.last_insert_rowid();
    svc.audit(Some(u.id), "hrm.custom_field.create", "hrm_custom_field", Some(id), &format!("Thêm trường tùy chỉnh: {}", d["label"].as_str().unwrap_or("")), None).await;
    ok(json!({ "id": id }))
}

async fn update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let f = e(svc.custom_field(rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy trường tùy chỉnh")))?;
    let d = validate(&b, true)?;
    let ty = d.get("field_type").and_then(Value::as_str).map(String::from).unwrap_or_else(|| f["field_type"].as_str().unwrap_or("").to_string());
    if let Some(new_ty) = d.get("field_type").and_then(Value::as_str) {
        if new_ty != f["field_type"].as_str().unwrap_or("") {
            let used = e(svc.count("SELECT COUNT(*) FROM hrm_custom_values WHERE field_id = ?", &[json!(rid)]).await)?;
            if used > 0 {
                return Err(into_resp(bad("Trường đã có dữ liệu: không đổi được kiểu dữ liệu. Hãy tạo trường mới.")));
            }
        }
    }
    let mut upd = d.clone();
    if d.contains_key("options") || d.contains_key("field_type") {
        let opts_src = d.get("options").or(f.get("options"));
        let opts = clean_options(opts_src, &ty)?;
        upd.insert("options".into(), json!(opts));
    }
    if upd.is_empty() {
        return ok(json!({ "ok": true }));
    }
    let t = now_str();
    let mut sets: Vec<String> = upd.keys().map(|k| format!("{k} = ?")).collect();
    let mut binds: Vec<Value> = upd.values().cloned().collect();
    sets.push("updated_at = ?".into());
    binds.push(json!(t));
    let sql = format!("UPDATE hrm_custom_fields SET {} WHERE id = ?", sets.join(", "));
    let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for v in &binds {
        q = bind_one(q, v);
    }
    q = q.bind(rid);
    e(q.execute(&svc.db).await.map_err(crate::meetings::db_err))?;
    let label = d.get("label").and_then(Value::as_str).map(String::from).unwrap_or_else(|| f["label"].as_str().unwrap_or("").to_string());
    svc.audit(Some(u.id), "hrm.custom_field.update", "hrm_custom_field", Some(rid), &format!("Sửa trường tùy chỉnh: {label}"), None).await;
    ok(json!({ "ok": true }))
}

async fn remove(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let f = e(svc.custom_field(rid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy trường tùy chỉnh")))?;
    let t = now_str();
    e(sqlx::query("UPDATE hrm_custom_fields SET deleted_at = ?, active = 0, updated_at = ? WHERE id = ?").bind(&t).bind(&t).bind(rid).execute(&svc.db).await.map_err(crate::meetings::db_err))?;
    svc.audit(Some(u.id), "hrm.custom_field.delete", "hrm_custom_field", Some(rid), &format!("Xóa trường tùy chỉnh: {}", f["label"].as_str().unwrap_or("")), None).await;
    ok(json!({ "ok": true }))
}
