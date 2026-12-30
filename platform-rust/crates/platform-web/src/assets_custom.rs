//! assets — trường tùy biến (`/api/assets/custom-fields`, `/api/assets/{id}/custom`), khớp Node
//! `routes-catalog.js` / `routes-assets.js`. Định nghĩa và giá trị để bảng riêng, không đổi hình dạng `ast_assets`.
//! Đọc giá trị theo quyền xem từng tài sản (`load_asset_full`); ghi chỉ người quản lý tài sản.

use crate::assets::AssetService;
use crate::assets_http::{audit, load_asset_full, need_manage, Svc};
use crate::auth::AuthUser;
use crate::goals::row_json;
use crate::meetings::{bad, db_err, guard_csrf, into_resp, not_found, now_str, ok, Out};
use axum::extract::Path;
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Value};

const TYPES: &[&str] = &["text", "number", "date", "select", "bool"];

fn fail(m: impl Into<String>) -> Response {
    into_resp(bad(m.into()))
}
fn db_fail(e: sqlx::Error) -> Response {
    into_resp(db_err(e))
}
fn text_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.trim().to_string(),
        o => o.to_string(),
    }
}
/// `options` lưu dạng JSON, `required` lưu 0/1 → trả ra mảng và cờ.
fn decode(mut f: Value) -> Value {
    let options: Value = f["options"].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_else(|| json!([]));
    f["options"] = options;
    f["required"] = json!(f["required"].as_i64().unwrap_or(0) != 0);
    f
}

async fn field_list(svc: &AssetService) -> Result<Vec<Value>, Response> {
    let rows = sqlx::query("SELECT id, label, type, options, required, sort_order FROM ast_custom_fields WHERE deleted_at IS NULL ORDER BY sort_order, id")
        .fetch_all(&svc.db).await.map_err(db_fail)?;
    Ok(rows.iter().map(|r| decode(row_json(r))).collect())
}

struct FieldInput {
    label: String,
    kind: String,
    options: String,
    required: i64,
    sort_order: i64,
}

async fn field_input(svc: &AssetService, b: &Value, except: i64) -> Result<FieldInput, Response> {
    let label = text_of(&b["label"]);
    if label.is_empty() || label.chars().count() > 100 {
        return Err(fail("Tên trường là bắt buộc, tối đa 100 ký tự"));
    }
    let kind = if b["type"].is_null() { "text".to_string() } else { text_of(&b["type"]) };
    if !TYPES.contains(&kind.as_str()) {
        return Err(fail("Kiểu trường không hợp lệ"));
    }
    let mut options: Vec<String> = vec![];
    if kind == "select" {
        for x in b["options"].as_array().into_iter().flatten().map(text_of) {
            if !x.is_empty() && !options.contains(&x) {
                options.push(x);
            }
        }
        if options.is_empty() || options.len() > 50 || options.iter().any(|x| x.chars().count() > 100) {
            return Err(fail("Danh sách chọn cần 1–50 mục, mỗi mục tối đa 100 ký tự"));
        }
    }
    let same = |f: &Value| f["label"].as_str().is_some_and(|l| l.to_lowercase() == label.to_lowercase());
    if field_list(svc).await?.iter().any(|f| f["id"].as_i64() != Some(except) && same(f)) {
        return Err(fail("Đã có trường cùng tên"));
    }
    let required = matches!(&b["required"], Value::Bool(true)) || b["required"].as_i64().is_some_and(|n| n != 0);
    Ok(FieldInput { label, kind, options: serde_json::to_string(&options).unwrap_or_else(|_| "[]".into()), required: required as i64, sort_order: b["sort_order"].as_i64().unwrap_or(0) })
}

async fn need_field(svc: &AssetService, id: i64) -> Result<(), Response> {
    let found: Option<i64> = sqlx::query_scalar("SELECT id FROM ast_custom_fields WHERE id = ? AND deleted_at IS NULL")
        .bind(id).fetch_optional(&svc.db).await.map_err(db_fail)?;
    found.map(|_| ()).ok_or_else(|| into_resp(not_found("Không tìm thấy trường")))
}

async fn fields_list(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(Value::Array(field_list(&svc).await?))
}

async fn field_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let d = field_input(&svc, &b, 0).await?;
    let t = now_str();
    let id = sqlx::query("INSERT INTO ast_custom_fields (label, type, options, required, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(&d.label).bind(&d.kind).bind(&d.options).bind(d.required).bind(d.sort_order).bind(u.id).bind(&t).bind(&t)
        .execute(&svc.db).await.map_err(db_fail)?.last_insert_rowid();
    audit(&svc, u.id, "asset.field.create", "asset_field", Some(id), &format!("Thêm trường tùy biến tài sản: {}", d.label), None).await;
    ok(json!({ "id": id }))
}

async fn field_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    need_field(&svc, id).await?;
    let d = field_input(&svc, &b, id).await?;
    sqlx::query("UPDATE ast_custom_fields SET label = ?, type = ?, options = ?, required = ?, sort_order = ?, updated_at = ? WHERE id = ?")
        .bind(&d.label).bind(&d.kind).bind(&d.options).bind(d.required).bind(d.sort_order).bind(now_str()).bind(id)
        .execute(&svc.db).await.map_err(db_fail)?;
    audit(&svc, u.id, "asset.field.update", "asset_field", Some(id), &format!("Sửa trường tùy biến tài sản: {}", d.label), None).await;
    ok(json!({ "ok": true }))
}

async fn field_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    need_field(&svc, id).await?;
    sqlx::query("UPDATE ast_custom_fields SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(id).execute(&svc.db).await.map_err(db_fail)?;
    audit(&svc, u.id, "asset.field.delete", "asset_field", Some(id), "Xóa trường tùy biến tài sản", None).await;
    ok(json!({ "ok": true }))
}

async fn values_of(svc: &AssetService, asset_id: i64) -> Result<Vec<Value>, Response> {
    let rows = sqlx::query(
        "SELECT f.id, f.label, f.type, f.options, f.required, v.value FROM ast_custom_fields f \
         LEFT JOIN ast_custom_values v ON v.field_id = f.id AND v.asset_id = ? WHERE f.deleted_at IS NULL ORDER BY f.sort_order, f.id",
    )
    .bind(asset_id).fetch_all(&svc.db).await.map_err(db_fail)?;
    Ok(rows.iter().map(|r| decode(row_json(r))).collect())
}

fn is_number(s: &str) -> bool {
    let s = s.strip_prefix('-').unwrap_or(s);
    let digits = |p: &str| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit());
    match s.split_once('.') {
        Some((a, b)) => digits(a) && digits(b),
        None => digits(s),
    }
}
fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    let shape = b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() });
    shape && matches!(s[5..7].parse(), Ok(1..=12u32)) && matches!(s[8..10].parse(), Ok(1..=31u32))
}

/// Chuẩn hóa một giá trị theo kiểu trường; `None` = xóa giá trị.
fn clean_value(f: &Value, raw: &Value) -> Result<Option<String>, String> {
    let label = f["label"].as_str().unwrap_or("");
    let s = text_of(raw);
    if s.is_empty() {
        return if f["required"] == json!(true) { Err(format!("{label} là bắt buộc")) } else { Ok(None) };
    }
    let invalid = || format!("{label} không hợp lệ");
    let valid = match f["type"].as_str().unwrap_or("text") {
        "number" => is_number(&s),
        "date" => is_date(&s),
        "select" => f["options"].as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(s.as_str()))),
        "bool" => return match s.as_str() { "true" | "1" => Ok(Some("1".into())), "false" | "0" => Ok(Some("0".into())), _ => Err(invalid()) },
        _ => s.chars().count() <= 1000,
    };
    if valid { Ok(Some(s)) } else { Err(invalid()) }
}

async fn values_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    load_asset_full(&svc, &u, id).await?;
    ok(json!({ "fields": values_of(&svc, id).await? }))
}

async fn values_put(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    load_asset_full(&svc, &u, id).await?;
    let Some(values) = b["values"].as_object() else { return Err(fail("Thiếu giá trị cần lưu")) };
    let fields = values_of(&svc, id).await?;
    let mut changes = vec![];
    for (k, raw) in values {
        let Some(f) = fields.iter().find(|f| f["id"].as_i64().is_some_and(|i| i.to_string() == *k)) else { return Err(fail("Trường tùy biến không tồn tại")) };
        changes.push((f["id"].as_i64().unwrap_or(0), f["label"].as_str().unwrap_or("").to_string(), clean_value(f, raw).map_err(fail)?));
    }
    let mut tx = svc.db.begin().await.map_err(db_fail)?;
    for (fid, _, v) in &changes {
        let q = match v {
            None => sqlx::query("DELETE FROM ast_custom_values WHERE asset_id = ? AND field_id = ?").bind(id).bind(*fid),
            Some(v) => sqlx::query(
                "INSERT INTO ast_custom_values (asset_id, field_id, value, updated_at) VALUES (?, ?, ?, ?) \
                 ON CONFLICT(asset_id, field_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            )
            .bind(id).bind(*fid).bind(v.clone()).bind(now_str()),
        };
        q.execute(&mut *tx).await.map_err(db_fail)?;
    }
    tx.commit().await.map_err(db_fail)?;
    if !changes.is_empty() {
        let names: Vec<&str> = changes.iter().map(|c| c.1.as_str()).collect();
        audit(&svc, u.id, "asset.update", "asset", Some(id), &format!("Sửa trường tùy biến: {}", names.join(", ")), None).await;
    }
    ok(json!({ "ok": true }))
}

pub(crate) fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/assets/custom-fields", get(fields_list).post(field_create))
        .route("/api/assets/custom-fields/{fid}", put(field_update).delete(field_delete))
        .route("/api/assets/{id}/custom", get(values_get).put(values_put))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gia_tri_theo_kieu_truong() {
        let f = |t: &str, req: bool| json!({ "label": "Trường", "type": t, "required": req, "options": ["A", "B"] });
        assert_eq!(clean_value(&f("number", false), &json!("-12.5")), Ok(Some("-12.5".into())));
        assert!(clean_value(&f("number", false), &json!("1e3")).is_err());
        assert!(clean_value(&f("date", false), &json!("2026-13-01")).is_err());
        assert!(clean_value(&f("select", false), &json!("C")).is_err());
        assert_eq!(clean_value(&f("bool", false), &json!(true)), Ok(Some("1".into())));
        assert_eq!(clean_value(&f("text", false), &json!("  ")), Ok(None));
        assert!(clean_value(&f("text", true), &Value::Null).is_err());
    }
}
