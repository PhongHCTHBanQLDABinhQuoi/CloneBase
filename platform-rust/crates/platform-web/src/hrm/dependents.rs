//! hrm::dependents — NGƯỜI PHỤ THUỘC, GIA ĐÌNH (H3). Port từ `server/modules/hrm/dependents.js`.
//! `hrm_dependents` được module Tiền lương đọc để tính giảm trừ gia cảnh (chưa tích hợp ở đây).
//! Chính chủ + người có ĐÚNG quyền `hrm.manage` xem được (số định danh/mã số thuế là dữ liệu nhạy cảm).
//! HR sửa trực tiếp; nhân viên tự khai → tạo đề xuất cập nhật (`hrm_change_requests`, HR duyệt ở `hrm::changes`).

use super::{bind_one, e, id_param, vi, vs, HrmService, Q};
use crate::auth::AuthUser;
use crate::meetings::{bad, csv_response, db_err, fmt_d_vn, forbidden, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out};
use axum::extract::{Extension, Path, Query};
use axum::http::HeaderMap;
use axum::routing::{get, put};
use axum::{Json, Router};
use serde_json::{json, Map, Value};
use std::collections::HashMap;

type Svc = Extension<HrmService>;

pub(crate) const RELATIONS: &[&str] = &["Con", "Vợ", "Chồng", "Cha đẻ", "Mẹ đẻ", "Cha vợ", "Mẹ vợ", "Cha chồng", "Mẹ chồng", "Cha nuôi", "Mẹ nuôi", "Anh ruột", "Chị ruột", "Em ruột", "Ông nội", "Bà nội", "Ông ngoại", "Bà ngoại", "Cháu ruột", "Người khác"];

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/hrm/dependents/meta", get(meta))
        .route("/api/hrm/dependents/export", get(export))
        .route("/api/hrm/people/{uid}/dependents", get(list).post(create))
        .route("/api/hrm/dependents/{rid}", put(update).delete(remove))
}

fn validate(b: &Value, partial: bool) -> Result<Map<String, Value>, axum::response::Response> {
    let mut out = Map::new();
    match b.get("full_name") {
        Some(v) => {
            let s = v.as_str().unwrap_or("").trim().to_string();
            if s.is_empty() {
                return Err(into_resp(bad("Họ và tên là bắt buộc")));
            }
            if s.chars().count() > 200 {
                return Err(into_resp(bad("Họ và tên tối đa 200 ký tự")));
            }
            out.insert("full_name".into(), json!(s));
        }
        None if !partial => return Err(into_resp(bad("Họ và tên là bắt buộc"))),
        None => {}
    }
    match b.get("relation") {
        Some(v) => {
            let s = v.as_str().unwrap_or("").trim().to_string();
            if s.is_empty() || s.chars().count() > 60 {
                return Err(into_resp(bad("Quan hệ không hợp lệ")));
            }
            out.insert("relation".into(), json!(s));
        }
        None if !partial => return Err(into_resp(bad("Quan hệ là bắt buộc"))),
        None => {}
    }
    for (k, max, label) in [("id_number", 20usize, "Số định danh/CCCD"), ("tax_code", 20, "Mã số thuế"), ("note", 1000, "Ghi chú")] {
        if let Some(v) = b.get(k) {
            let s = v.as_str().unwrap_or("").trim().to_string();
            if s.chars().count() > max {
                return Err(into_resp(bad(format!("{label} tối đa {max} ký tự"))));
            }
            out.insert(k.into(), json!(s));
        }
    }
    for k in ["dob", "from_date", "to_date"] {
        if let Some(v) = b.get(k) {
            let s = v.as_str().unwrap_or("").to_string();
            out.insert(k.into(), if s.is_empty() { Value::Null } else { json!(s) });
        }
    }
    if let Some(v) = b.get("is_tax_dependent") {
        out.insert("is_tax_dependent".into(), json!(matches!(v, Value::Bool(true)) || v.as_i64() == Some(1)));
    }
    Ok(out)
}

/// Kiểm ràng buộc nghiệp vụ trên bộ giá trị đã hợp nhất (mới ∪ cũ), khớp Node `check(d)`.
fn check(d: &Map<String, Value>) -> Result<(), axum::response::Response> {
    let from = d.get("from_date").and_then(Value::as_str);
    let to = d.get("to_date").and_then(Value::as_str);
    if let (Some(f), Some(t)) = (from, to) {
        if !t.is_empty() && !f.is_empty() && t < f {
            return Err(into_resp(bad("\u{201c}Đến ngày\u{201d} giảm trừ phải sau \u{201c}Từ ngày\u{201d}")));
        }
    }
    let is_td = d.get("is_tax_dependent").and_then(Value::as_bool).unwrap_or(false);
    if is_td && from.unwrap_or("").is_empty() {
        return Err(into_resp(bad("Người phụ thuộc đăng ký giảm trừ gia cảnh cần có \u{201c}Giảm trừ từ ngày\u{201d}")));
    }
    if let Some(dob) = d.get("dob").and_then(Value::as_str) {
        if !dob.is_empty() && dob > today_str().as_str() {
            return Err(into_resp(bad("Ngày sinh không được sau ngày hiện tại")));
        }
    }
    Ok(())
}

fn norm_id(d: &mut Map<String, Value>) {
    for k in ["id_number", "tax_code"] {
        if let Some(Value::String(s)) = d.get(k) {
            let n: String = s.chars().filter(|c| !c.is_whitespace()).collect();
            d.insert(k.into(), if n.is_empty() { Value::Null } else { json!(n) });
        }
    }
}

async fn load_owner(svc: &HrmService, u: &crate::auth::AuthUser, uid: i64) -> Result<Value, axum::response::Response> {
    let row = e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    if !HrmService::can_view_sensitive(&u.0, uid) {
        return Err(into_resp(forbidden("Chỉ chính chủ và cán bộ tổ chức – nhân sự xem được thông tin gia đình")));
    }
    Ok(row)
}

async fn meta() -> Out {
    ok(json!({ "relations": RELATIONS }))
}

async fn list(Extension(svc): Svc, u: AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    load_owner(&svc, &u, uid).await?;
    let td = today_str();
    let mut rows = e(svc.rows("SELECT * FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_tax_dependent DESC, dob, id", &[json!(uid)]).await)?;
    for d in rows.iter_mut() {
        let is_td = vi(d, "is_tax_dependent").unwrap_or(0) != 0;
        let from_ok = d.get("from_date").and_then(Value::as_str).map_or(true, |f| f <= td.as_str());
        let to_ok = d.get("to_date").and_then(Value::as_str).map_or(true, |t| t >= td.as_str());
        if let Some(m) = d.as_object_mut() {
            m.insert("active".into(), json!(is_td && from_ok && to_ok));
        }
    }
    let pending = e(svc
        .rows(
            "SELECT id, action, target_id, summary, created_at FROM hrm_change_requests WHERE user_id = ? AND kind = 'dependent' AND status = 'pending' AND deleted_at IS NULL ORDER BY id",
            &[json!(uid)],
        )
        .await)?;
    let is_hr = HrmService::has_sensitive(&u.0);
    ok(json!({ "rows": rows, "pending": pending, "can": { "manage": is_hr, "request": uid == u.0.id && !is_hr } }))
}

/// Tạo đề xuất cập nhật người phụ thuộc (nhân viên tự khai, HR duyệt). Chỉ phần kind=dependent;
/// phê duyệt/từ chối chung do `hrm::changes` xử lý.
pub(crate) async fn create_dependent_request(svc: &HrmService, actor: &platform_core::User, uid: i64, action: &str, target_id: Option<i64>, payload: &Value, note: Option<String>) -> Result<i64, axum::response::Response> {
    let before = match target_id {
        Some(id) => e(svc.row("SELECT * FROM hrm_dependents WHERE id = ?", &[json!(id)]).await)?,
        None => None,
    };
    let full_name = payload.get("full_name").and_then(Value::as_str).map(String::from).or_else(|| before.as_ref().map(|b| vs(b, "full_name"))).unwrap_or_default();
    let action_label = match action {
        "create" => "Thêm mới",
        "delete" => "Xóa",
        _ => "Cập nhật",
    };
    let summary: String = format!("{action_label} người phụ thuộc: {full_name}").chars().take(500).collect();
    let note: Option<String> = note.map(|n| n.chars().take(2000).collect());
    let assigned = svc.setting("hrm.change_reviewer_id").await.and_then(|v| v.as_i64());
    let t = now_str();
    let mut q: Q = sqlx::query(
        "INSERT INTO hrm_change_requests (user_id, kind, action, target_id, payload, before_data, summary, note, status, assigned_to, created_by, created_at, updated_at) \
         VALUES (?, 'dependent', ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)",
    );
    q = bind_one(q, &json!(uid));
    q = bind_one(q, &json!(action));
    q = bind_one(q, &json!(target_id));
    q = bind_one(q, &json!(payload.to_string()));
    q = bind_one(q, &json!(before.map(|b| b.to_string())));
    q = bind_one(q, &json!(summary));
    q = bind_one(q, &json!(note));
    q = bind_one(q, &json!(assigned));
    q = bind_one(q, &json!(actor.id));
    q = bind_one(q, &json!(t));
    q = bind_one(q, &json!(t));
    let id = e(q.execute(&svc.db).await.map_err(db_err))?.last_insert_rowid();
    let subject_name = e(svc.user_row(uid).await)?.map(|r| vs(&r, "full_name")).unwrap_or_default();
    svc.audit(Some(actor.id), "hrm.change.create", "hrm_change_request", Some(id), &format!("Gửi đề xuất cập nhật thông tin ({subject_name}): {summary}"), None).await;
    let reviewers = match assigned {
        Some(a) => vec![a],
        None => svc.hr_ids().await,
    };
    let body: String = summary.chars().take(300).collect();
    svc.notify(&reviewers, "hrm.change_request", &format!("Đề xuất cập nhật thông tin nhân sự: {subject_name}"), &body, &format!("/hrm/changes/{id}"), Some("hrm_change_request"), Some(id), Some(actor.id)).await;
    Ok(id)
}

async fn create(Extension(svc): Svc, u: AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    let owner = load_owner(&svc, &u, uid).await?;
    let mut d = validate(&b, false)?;
    norm_id(&mut d);
    check(&d)?;
    let is_hr = HrmService::has_sensitive(&u.0);
    if is_hr {
        let is_td = d.get("is_tax_dependent").and_then(Value::as_bool).unwrap_or(false);
        let t = now_str();
        let mut q: Q = sqlx::query(
            "INSERT INTO hrm_dependents (full_name, relation, dob, id_number, tax_code, is_tax_dependent, from_date, to_date, note, user_id, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        );
        q = bind_one(q, &json!(d.get("full_name")));
        q = bind_one(q, &json!(d.get("relation")));
        q = bind_one(q, d.get("dob").unwrap_or(&Value::Null));
        q = bind_one(q, d.get("id_number").unwrap_or(&Value::Null));
        q = bind_one(q, d.get("tax_code").unwrap_or(&Value::Null));
        q = bind_one(q, &json!(is_td as i64));
        q = bind_one(q, d.get("from_date").unwrap_or(&Value::Null));
        q = bind_one(q, d.get("to_date").unwrap_or(&Value::Null));
        q = bind_one(q, d.get("note").unwrap_or(&Value::Null));
        q = bind_one(q, &json!(uid));
        q = bind_one(q, &json!(t));
        q = bind_one(q, &json!(t));
        let id = e(q.execute(&svc.db).await.map_err(db_err))?.last_insert_rowid();
        let full_name = d.get("full_name").and_then(Value::as_str).unwrap_or("");
        let relation = d.get("relation").and_then(Value::as_str).unwrap_or("");
        svc.audit(Some(u.0.id), "hrm.dependent.create", "user", Some(uid), &format!("Thêm người phụ thuộc cho {}: {full_name} ({relation})", vs(&owner, "full_name")), None).await;
        if uid != u.0.id {
            svc.notify(&[uid], "hrm.update", "Phòng HCTH cập nhật thông tin người phụ thuộc của bạn", &format!("{full_name} ({relation})"), &format!("/hrm/{uid}?tab=family"), None, None, Some(u.0.id)).await;
        }
        return ok(json!({ "id": id, "request_id": null }));
    }
    if uid != u.0.id {
        return Err(into_resp(forbidden("Bạn chỉ được khai báo người phụ thuộc của chính mình")));
    }
    let note = b.get("request_note").and_then(Value::as_str).map(String::from);
    let cr_id = create_dependent_request(&svc, &u.0, uid, "create", None, &json!(d), note).await?;
    ok(json!({ "id": null, "request_id": cr_id }))
}

async fn load_dep(svc: &HrmService, u: &AuthUser, rid: i64) -> Result<Value, axum::response::Response> {
    let row = e(svc.row("SELECT * FROM hrm_dependents WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy người phụ thuộc")))?;
    load_owner(svc, u, vi(&row, "user_id").unwrap_or(0)).await?;
    Ok(row)
}

async fn update(Extension(svc): Svc, u: AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let rid = id_param(&rid)?;
    let row = load_dep(&svc, &u, rid).await?;
    let user_id = vi(&row, "user_id").unwrap_or(0);
    let mut d = validate(&b, true)?;
    norm_id(&mut d);
    let mut merged = Map::new();
    if let Some(o) = row.as_object() {
        for (k, v) in o {
            merged.insert(k.clone(), v.clone());
        }
    }
    for (k, v) in &d {
        merged.insert(k.clone(), v.clone());
    }
    check(&merged)?;
    let is_hr = HrmService::has_sensitive(&u.0);
    if is_hr {
        if d.is_empty() {
            return ok(json!({ "ok": true, "request_id": null }));
        }
        let t = now_str();
        let mut sets: Vec<String> = d.keys().map(|k| format!("{k} = ?")).collect();
        let mut binds: Vec<Value> = d.values().cloned().collect();
        sets.push("updated_at = ?".into());
        binds.push(json!(t));
        let sql = format!("UPDATE hrm_dependents SET {} WHERE id = ?", sets.join(", "));
        let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
        for v in &binds {
            q = bind_one(q, v);
        }
        q = q.bind(rid);
        e(q.execute(&svc.db).await.map_err(db_err))?;
        let name = d.get("full_name").and_then(Value::as_str).map(String::from).unwrap_or_else(|| vs(&row, "full_name"));
        svc.audit(Some(u.0.id), "hrm.dependent.update", "user", Some(user_id), &format!("Sửa người phụ thuộc: {name}"), None).await;
        return ok(json!({ "ok": true, "request_id": null }));
    }
    if user_id != u.0.id {
        return Err(into_resp(forbidden("Bạn chỉ được đề nghị sửa người phụ thuộc của chính mình")));
    }
    let note = b.get("request_note").and_then(Value::as_str).map(String::from);
    let cr_id = create_dependent_request(&svc, &u.0, user_id, "update", Some(rid), &json!(d), note).await?;
    ok(json!({ "ok": true, "request_id": cr_id }))
}

async fn remove(Extension(svc): Svc, u: AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    let rid = id_param(&rid)?;
    let row = load_dep(&svc, &u, rid).await?;
    let user_id = vi(&row, "user_id").unwrap_or(0);
    let is_hr = HrmService::has_sensitive(&u.0);
    if is_hr {
        let t = now_str();
        e(sqlx::query("UPDATE hrm_dependents SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(&t).bind(&t).bind(rid).execute(&svc.db).await.map_err(db_err))?;
        svc.audit(Some(u.0.id), "hrm.dependent.delete", "user", Some(user_id), &format!("Xóa người phụ thuộc: {}", vs(&row, "full_name")), None).await;
        return ok(json!({ "ok": true, "request_id": null }));
    }
    if user_id != u.0.id {
        return Err(into_resp(forbidden("Bạn chỉ được đề nghị xóa người phụ thuộc của chính mình")));
    }
    let cr_id = create_dependent_request(&svc, &u.0, user_id, "delete", Some(rid), &json!({}), None).await?;
    ok(json!({ "ok": true, "request_id": cr_id }))
}

#[derive(serde::Deserialize, Default)]
struct ExportQ {
    all: Option<String>,
    active: Option<String>,
    from: Option<String>,
    department_id: Option<String>,
}
async fn export(Extension(svc): Svc, u: AuthUser, Query(q): Query<ExportQ>) -> Out {
    if !HrmService::has_sensitive(&u.0) {
        return Err(into_resp(forbidden("Thao tác có dữ liệu nhạy cảm: chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự thực hiện")));
    }
    let mut wh = vec!["d.deleted_at IS NULL".to_string(), "u.deleted_at IS NULL".to_string()];
    let mut binds: Vec<Value> = vec![];
    if q.all.as_deref() != Some("1") {
        wh.push("d.is_tax_dependent = 1".into());
    }
    if q.active.as_deref() != Some("0") {
        wh.push("(d.to_date IS NULL OR d.to_date >= ?)".into());
        binds.push(json!(today_str()));
    }
    if let Some(f) = q.from.as_deref().filter(|s| !s.is_empty()) {
        wh.push("COALESCE(d.from_date, substr(d.created_at, 1, 10)) >= ?".into());
        binds.push(json!(f.chars().take(10).collect::<String>()));
    }
    if let Some(did) = q.department_id.as_deref().and_then(|s| s.parse::<i64>().ok()).filter(|n| *n > 0) {
        let tree = e(platform_core::scope::dept_tree(&svc.db).await.map_err(db_err))?;
        let ids: Vec<i64> = platform_core::scope::with_descendants(&[did], &tree).into_iter().collect();
        if !ids.is_empty() {
            let ph = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
            wh.push(format!("u.department_id IN ({ph})"));
            for i in &ids {
                binds.push(json!(i));
            }
        }
    }
    let sql = format!(
        "SELECT d.*, u.full_name AS taxpayer_name, u.employee_code, u.username, p.tax_code AS taxpayer_tax_code \
         FROM hrm_dependents d JOIN users u ON u.id = d.user_id LEFT JOIN hrm_profiles p ON p.user_id = d.user_id \
         LEFT JOIN departments dp ON dp.id = u.department_id \
         WHERE {} ORDER BY dp.sort_order, u.sort_order, u.full_name, d.dob, d.id",
        wh.join(" AND ")
    );
    let rows = e(svc.rows(&sql, &binds).await)?;
    let nat = svc.setting("hrm.dependent_nationality").await.and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| "Việt Nam".into());
    let mm_yyyy = |s: &str| if s.len() >= 7 { format!("{}/{}", &s[5..7], &s[0..4]) } else { String::new() };
    let mut map: HashMap<String, String> = HashMap::new();
    map.insert("Quốc tịch người phụ thuộc".into(), nat);
    let header = [
        "STT",
        "Họ và tên người nộp thuế",
        "Mã số thuế của người nộp thuế",
        "Họ và tên người phụ thuộc",
        "Ngày sinh người phụ thuộc",
        "Mã số thuế của người phụ thuộc",
        "Quốc tịch người phụ thuộc",
        "Số CCCD/định danh cá nhân/hộ chiếu của người phụ thuộc",
        "Quan hệ với người nộp thuế",
        "Giấy khai sinh: Số",
        "Giấy khai sinh: Quyển số",
        "Giấy khai sinh: Quốc gia",
        "Giấy khai sinh: Tỉnh/Thành phố",
        "Giấy khai sinh: Quận/Huyện",
        "Giấy khai sinh: Phường/Xã",
        "Thời gian tính giảm trừ: Từ tháng",
        "Thời gian tính giảm trừ: Đến tháng",
    ];
    let mut out_rows: Vec<Vec<String>> = vec![];
    for (i, x) in rows.iter().enumerate() {
        out_rows.push(vec![
            (i + 1).to_string(),
            vs(x, "taxpayer_name"),
            vs(x, "taxpayer_tax_code"),
            vs(x, "full_name"),
            fmt_d_vn(&vs(x, "dob")),
            vs(x, "tax_code"),
            map.get("Quốc tịch người phụ thuộc").cloned().unwrap_or_default(),
            vs(x, "id_number"),
            vs(x, "relation"),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
            mm_yyyy(&vs(x, "from_date")),
            mm_yyyy(&vs(x, "to_date")),
        ]);
    }
    svc.audit(Some(u.0.id), "hrm.dependent.export", "user", None, &format!("Xuất danh sách đăng ký người phụ thuộc (mẫu 07/ĐK-NPT-TNCN), {} dòng", rows.len()), None).await;
    Ok(csv_response(&format!("07-DK-NPT-TNCN-{}.csv", today_str()), &header, out_rows))
}
