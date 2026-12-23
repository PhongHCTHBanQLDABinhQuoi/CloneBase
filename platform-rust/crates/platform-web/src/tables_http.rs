//! tables — routes `/api/tables/*` (bảng, thành viên, cột, bản ghi, nhập, chế độ xem, biểu mẫu công khai — phần quản lý).
//! Còn ở Node: `PUT /settings` và biểu mẫu công khai (`/api/public/tables/...`) — đi cặp với nhau vì Node giữ
//! bộ nhớ đệm `settings`, ghi từ Rust thì trang biểu mẫu (Node phục vụ) không thấy thay đổi.
//! Mở rộng so với Node: chế độ xem lịch/thư viện ảnh và giới hạn người thấy chế độ xem dùng chung.

use crate::assets_http::{collect, verr, F, T, V};
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::tables_formula as FM;
use crate::tables_svc::*;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::{delete, get, post, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};

#[derive(Clone)]
pub struct TblDb(pub SqlitePool);
type Db = Extension<TblDb>;

const SETTINGS_PERM: &str = "admin.settings.manage";

pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    Router::new()
        .route("/api/tables/meta", get(meta))
        .route("/api/tables/settings", get(settings_get).put(crate::proxy::proxy_handler))
        .route("/api/tables", get(tables_list).post(table_create))
        .route("/api/tables/{id}", get(table_get).put(table_update).delete(table_delete))
        .route("/api/tables/{id}/members", get(members_get).put(members_put))
        .route("/api/tables/{id}/columns", post(col_create))
        .route("/api/tables/{id}/columns/reorder", post(col_reorder))
        .route("/api/tables/{id}/columns/{cid}", put(col_update).delete(col_delete))
        .route("/api/tables/{id}/formula/check", post(formula_check))
        .route("/api/tables/{id}/options", get(options_get))
        .route("/api/tables/{id}/records", get(records_list).post(record_create))
        .route("/api/tables/{id}/records/bulk-delete", post(records_bulk_delete))
        .route("/api/tables/{id}/records/{rid}", get(record_get).put(record_update).delete(record_delete))
        .route("/api/tables/{id}/records/{rid}/restore", post(record_restore))
        .route("/api/tables/{id}/records/{rid}/purge", delete(record_purge))
        .route("/api/tables/{id}/trash/empty", post(trash_empty))
        .route("/api/tables/{id}/import", post(import_rows).layer(axum::extract::DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/tables/{id}/import/parse", post(import_parse).layer(axum::extract::DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/tables/{id}/export", get(export))
        .route("/api/tables/{id}/views", get(views_list).post(view_create))
        .route("/api/tables/{id}/views/{vid}", put(view_update).delete(view_delete))
        .route("/api/tables/{id}/forms", get(forms_list).post(form_create))
        .route("/api/tables/{id}/forms/{fid}", put(form_update).delete(form_delete))
        .route("/api/tables/{id}/forms/{fid}/token", post(form_token))
        .layer(Extension(TblDb(db)))
}

// ── tiện ích ──────────────────────────────────────────────────────────────────────────────────
async fn audit(db: &SqlitePool, uid: i64, action: &str, entity: &str, id: Option<i64>, summary: &str, data: Option<&Value>) {
    let _ = run(
        db,
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        &[P::I(uid), P::S(action.into()), P::S(entity.into()), pi(id), P::S(summary.chars().take(500).collect()), ps_(data.map(|d| d.to_string()).as_deref()), P::S(now_ts())],
    )
    .await;
}
async fn setting(db: &SqlitePool, k: &str) -> Option<Value> {
    let r = one(db, "SELECT value FROM settings WHERE key = ?", &[P::S(format!("tables.{k}"))]).await?;
    let s = r.get("value")?.as_str()?.to_string();
    Some(serde_json::from_str(&s).unwrap_or(Value::String(s)))
}
async fn public_enabled(db: &SqlitePool) -> bool {
    setting(db, "public_forms_enabled").await == Some(Value::Bool(true))
}
fn is_secure(h: &HeaderMap) -> bool {
    h.get("x-forwarded-proto").and_then(|v| v.to_str().ok()).map_or(false, |v| v.starts_with("https"))
}
fn v_p(v: &V) -> P {
    match v {
        V::Null => P::N,
        V::Int(i) => P::I(*i),
        V::Real(r) => P::R(*r),
        V::Text(s) => P::S(s.clone()),
    }
}
fn text_of_v(d: &[(&'static str, V)], k: &str) -> Option<String> {
    d.iter().find(|(n, _)| *n == k).and_then(|(_, v)| if let V::Text(s) = v { Some(s.clone()) } else { None })
}
fn int_of_v(d: &[(&'static str, V)], k: &str) -> Option<Option<i64>> {
    d.iter().find(|(n, _)| *n == k).map(|(_, v)| if let V::Int(i) = v { Some(*i) } else { None })
}
fn to_int(s: Option<&String>) -> Option<i64> {
    let s = s?.trim();
    let end = s.char_indices().take_while(|(i, c)| c.is_ascii_digit() || (*i == 0 && (*c == '-' || *c == '+'))).last().map(|(i, c)| i + c.len_utf8())?;
    s[..end].parse().ok()
}
fn body_int(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n.as_f64().map(|f| f.trunc() as i64),
        Value::String(s) => to_int(Some(s)),
        _ => None,
    }
}
fn label_or_seq(rec: &Value) -> String {
    rec.get("label").and_then(|l| l.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| format!("#{}", vi(rec, "seq")))
}
fn rand_token() -> String {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut b = [0u8; 24];
    let _ = getrandom::fill(&mut b);
    let mut out = String::new();
    for c in b.chunks(3) {
        let n = ((c[0] as u32) << 16) | ((c[1] as u32) << 8) | c[2] as u32;
        for sh in [18, 12, 6, 0] {
            out.push(A[((n >> sh) & 63) as usize] as char);
        }
    }
    out
}
async fn active_user(db: &SqlitePool, id: i64) -> bool {
    count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(id)]).await > 0
}

async fn load_table(db: &SqlitePool, u: &platform_core::User, id: i64, need: &str) -> R<(Value, &'static str)> {
    let Some(t) = get_table(db, id).await else { return Err(crate::meetings::into_resp(crate::meetings::not_found("Không tìm thấy bảng dữ liệu"))) };
    let Some(role) = role_of(db, u, &t).await else { return fb("Bạn không có quyền xem bảng dữ liệu này") };
    let rk = |r: &str| match r {
        "viewer" => 1,
        "editor" => 2,
        _ => 3,
    };
    if rk(role) < rk(need) {
        return fb(if need == "manager" { "Chỉ người quản lý bảng được thực hiện thao tác này" } else { "Bạn chỉ có quyền xem bảng này" });
    }
    Ok((t, role))
}
fn nf<T>(m: &str) -> R<T> {
    Err(crate::meetings::into_resp(crate::meetings::not_found(m)))
}
async fn load_record(db: &SqlitePool, tid: i64, rid: i64, trash: bool) -> R<Value> {
    match get_record_row(db, tid, rid).await {
        Some(r) if r.get("deleted_at").map_or(false, |d| !d.is_null()) == trash => Ok(r),
        _ => nf("Không tìm thấy bản ghi"),
    }
}
fn col_out(c: &Col, cols: &[Col], link_name: Option<String>) -> Value {
    let mut o = c.options.clone();
    if c.ty == "formula" {
        let f = FM::to_display(c.options.get("expr").and_then(|e| e.as_str()).unwrap_or(""), &|id| cols.iter().find(|x| x.id == id).map(|x| x.name.clone()));
        o.insert("formula".into(), json!(f));
    }
    if c.ty == "link" {
        o.insert("table_name".into(), json!(link_name.unwrap_or_else(|| "(bảng đã xóa)".into())));
    }
    json!({ "id": c.id, "key": key(c.id), "name": c.name, "type": c.ty, "type_label": type_label(&c.ty), "required": c.required, "is_primary": c.is_primary,
            "description": c.description, "hidden": c.hidden, "width": c.width, "options": o })
}
async fn cols_out(db: &SqlitePool, cols: &[Col]) -> Vec<Value> {
    let mut out = vec![];
    for c in cols {
        let ln = if c.ty == "link" { get_table(db, c.opt_i("table_id").unwrap_or(0)).await.map(|t| vs(&t, "name")) } else { None };
        out.push(col_out(c, cols, ln));
    }
    out
}
fn read_query(q: &HashMap<String, String>) -> R<(String, Vec<Value>, Vec<Value>, bool)> {
    let parse = |k: &str, msg: &str| -> R<Vec<Value>> {
        match q.get(k).filter(|s| !s.is_empty()) {
            None => Ok(vec![]),
            Some(s) => match serde_json::from_str::<Value>(s) {
                Ok(Value::Array(a)) => Ok(a),
                Ok(_) => Ok(vec![]),
                Err(_) => bd(msg),
            },
        }
    };
    Ok((q.get("q").cloned().unwrap_or_default(), parse("filters", "Điều kiện lọc không hợp lệ")?, parse("sort", "Sắp xếp không hợp lệ")?, q.get("match").map_or(false, |m| m == "any")))
}
fn paging(q: &HashMap<String, String>, def: i64, max: i64) -> (i64, i64, i64) {
    let page = to_int(q.get("page")).filter(|p| *p != 0).unwrap_or(1).max(1);
    let size = to_int(q.get("size")).filter(|p| *p != 0).unwrap_or(def).clamp(1, max);
    (page, size, (page - 1) * size)
}
fn pairs_obj(p: &[(&str, &str)]) -> Value {
    Value::Object(p.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}

// ── meta, cấu hình ────────────────────────────────────────────────────────────────────────────
async fn meta(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    ok(json!({
        "types": pairs_obj(TYPES), "roles": pairs_obj(ROLES),
        "limits": { "columns": MAX_COLUMNS, "records": MAX_RECORDS, "choices": 100, "links": 100, "files": 10, "text": 1000, "longtext": 20000 },
        "colors": CHOICE_COLORS, "public_types": PUBLIC_FORM_TYPES,
        "perms": { "create": u.can(PERM_CREATE), "manage_all": has_manage_all(&u), "forms": u.can(PERM_FORMS), "settings": u.can(SETTINGS_PERM) },
        "public_forms_enabled": public_enabled(&db).await, "secure": is_secure(&h),
    }))
}
async fn settings_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    if !u.can(SETTINGS_PERM) {
        return fb("Bạn không có quyền thực hiện thao tác này");
    }
    let n = |v: Option<Value>, d: i64| v.and_then(|x| x.as_f64()).filter(|x| *x != 0.0).map(|x| x as i64).unwrap_or(d);
    ok(json!({
        "public_forms_enabled": public_enabled(&db).await,
        "public_rate_ip": n(setting(&db, "public_rate_ip").await, 5),
        "public_rate_form_day": n(setting(&db, "public_rate_form_day").await, 500),
        "secure": is_secure(&h), "https_configured": false,
        "forms_count": count(&db, "SELECT COUNT(*) FROM tbl_forms WHERE deleted_at IS NULL AND enabled = 1", &[]).await,
    }))
}

// ── bảng ──────────────────────────────────────────────────────────────────────────────────────
fn table_specs() -> Vec<F> {
    vec![
        F { name: "name", label: "Tên bảng", t: T::S(150), required: true },
        F { name: "description", label: "Mô tả", t: T::S(2000), required: false },
        F { name: "owner_id", label: "Người quản lý", t: T::I(i64::MIN, i64::MAX), required: false },
    ]
}
async fn tables_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let (wh, ps) = visible_where(&db, &u, "t").await;
    let rows = all(
        &db,
        &format!(
            "SELECT t.*, u.full_name AS owner_name,
        (SELECT COUNT(*) FROM tbl_records x WHERE x.table_id = t.id AND x.deleted_at IS NULL) AS record_count,
        (SELECT COUNT(*) FROM tbl_columns c WHERE c.table_id = t.id AND c.deleted_at IS NULL) AS column_count,
        (SELECT COUNT(*) FROM tbl_forms f WHERE f.table_id = t.id AND f.deleted_at IS NULL AND f.enabled = 1) AS form_count
      FROM tbl_tables t LEFT JOIN users u ON u.id = t.owner_id
      WHERE t.deleted_at IS NULL AND {wh} ORDER BY t.updated_at DESC, t.id DESC"
        ),
        &ps,
    )
    .await;
    let qs = unaccent(q.get("q").map(|s| s.trim()).unwrap_or(""));
    let mut out = vec![];
    for mut t in rows {
        if !qs.is_empty() && !unaccent(&format!("{} {}", vs(&t, "name"), vs(&t, "description"))).contains(&qs) {
            continue;
        }
        let role = role_of(&db, &u, &t).await;
        t["my_role"] = role.map_or(Value::Null, |r| json!(r));
        out.push(t);
    }
    ok(Value::Array(out))
}
async fn table_create(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !u.can(PERM_CREATE) {
        return fb("Bạn không có quyền tạo bảng dữ liệu");
    }
    let d = collect(&b, &table_specs(), false).map_err(verr)?;
    let name = text_of_v(&d, "name").unwrap_or_default();
    let desc = text_of_v(&d, "description").filter(|s| !s.is_empty());
    let want = int_of_v(&d, "owner_id").flatten().filter(|i| *i != 0);
    let owner = match want {
        Some(o) if active_user(&db, o).await => o,
        _ => u.id,
    };
    let ts = now_ts();
    let id = insert_id(&db, "INSERT INTO tbl_tables (name, description, owner_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", &[P::S(name.clone()), ps_(desc.as_deref()), P::I(owner), P::I(u.id), P::S(ts.clone()), P::S(ts.clone())]).await?;
    run(&db, "INSERT INTO tbl_columns (table_id, name, type, required, is_primary, options, sort_order, created_at, updated_at) VALUES (?, 'Tên', 'text', 1, 1, '{}', 0, ?, ?)", &[P::I(id), P::S(ts.clone()), P::S(ts)]).await?;
    if owner != u.id {
        run(&db, "INSERT OR IGNORE INTO tbl_members (table_id, kind, ref_id, role) VALUES (?, 'user', ?, 'manager')", &[P::I(id), P::I(u.id)]).await?;
    }
    audit(&db, u.id, "tables.create", "tables_table", Some(id), &format!("Tạo bảng dữ liệu: {name}"), None).await;
    st.events.emit("tables.table.created", json!({ "id": id, "type": "tables.table", "title": name, "actor_id": u.id }));
    ok(json!({ "id": id }))
}
async fn table_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let (t, role) = load_table(&db, &u, id, "viewer").await?;
    let cols = columns_of(&db, id).await;
    let mut out = t.clone();
    out["my_role"] = json!(role);
    out["owner_name"] = json!(user_name(&db, t.get("owner_id").and_then(|x| x.as_i64())).await);
    out["record_count"] = json!(record_count(&db, id).await);
    out["trash_count"] = json!(count(&db, "SELECT COUNT(*) FROM tbl_records WHERE table_id = ? AND deleted_at IS NOT NULL", &[P::I(id)]).await);
    out["columns"] = Value::Array(cols_out(&db, &cols).await);
    out["perm"] = json!({ "view": true, "edit": role != "viewer", "manage": role == "manager", "forms": role == "manager" && u.can(PERM_FORMS) });
    out["public_forms_enabled"] = json!(public_enabled(&db).await);
    ok(out)
}
async fn table_update(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let d = collect(&b, &table_specs(), true).map_err(verr)?;
    if let Some(o) = int_of_v(&d, "owner_id") {
        match o {
            Some(o) if o != 0 && active_user(&db, o).await => {}
            _ => return bd("Người quản lý không hợp lệ"),
        }
    }
    let mut sets = vec![];
    let mut ps = vec![];
    for (k, v) in &d {
        sets.push(format!("{k} = ?"));
        ps.push(v_p(v));
    }
    sets.push("updated_at = ?".into());
    ps.push(P::S(now_ts()));
    ps.push(P::I(id));
    run(&db, &format!("UPDATE tbl_tables SET {} WHERE id = ?", sets.join(", ")), &ps).await?;
    let name = text_of_v(&d, "name").unwrap_or_else(|| vs(&t, "name"));
    let data: Map<String, Value> = d.iter().map(|(k, v)| (k.to_string(), match v { V::Null => Value::Null, V::Int(i) => json!(i), V::Real(r) => json!(r), V::Text(s) => json!(s) })).collect();
    audit(&db, u.id, "tables.update", "tables_table", Some(id), &format!("Sửa thông tin bảng: {name}"), Some(&Value::Object(data))).await;
    st.events.emit("tables.table.updated", json!({ "id": id, "type": "tables.table", "title": name, "actor_id": u.id }));
    ok(json!({ "ok": true }))
}
async fn table_delete(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let refs = all(
        &db,
        "SELECT c.name, tt.name AS table_name FROM tbl_columns c JOIN tbl_tables tt ON tt.id = c.table_id
         WHERE c.deleted_at IS NULL AND tt.deleted_at IS NULL AND c.type = 'link' AND tt.id <> ? AND json_extract(c.options, '$.table_id') = ?",
        &[P::I(id), P::I(id)],
    )
    .await;
    if !refs.is_empty() && q.get("force").map(|s| s.as_str()) != Some("1") {
        let list: Vec<String> = refs.iter().map(|x| format!("{} (cột {})", vs(x, "table_name"), vs(x, "name"))).collect();
        return bd(format!("Bảng đang được liên kết từ: {}. Xóa các cột liên kết trước hoặc xác nhận xóa bắt buộc.", list.join("; ")));
    }
    run(&db, "UPDATE tbl_tables SET deleted_at = ?, deleted_by = ? WHERE id = ?", &[P::S(now_ts()), P::I(u.id), P::I(id)]).await?;
    run(&db, "UPDATE tbl_forms SET enabled = 0 WHERE table_id = ?", &[P::I(id)]).await?;
    audit(&db, u.id, "tables.delete", "tables_table", Some(id), &format!("Xóa bảng dữ liệu: {}", vs(&t, "name")), None).await;
    st.events.emit("tables.table.deleted", json!({ "id": id, "type": "tables.table", "title": vs(&t, "name"), "actor_id": u.id }));
    ok(json!({ "ok": true }))
}

// ── thành viên ────────────────────────────────────────────────────────────────────────────────
async fn members_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let (t, _) = load_table(&db, &u, id, "viewer").await?;
    let rows = all(&db, "SELECT kind, ref_id, role FROM tbl_members WHERE table_id = ? ORDER BY kind DESC, role DESC", &[P::I(id)]).await;
    let mut out = vec![];
    for mut m in rows {
        let rid = vi(&m, "ref_id");
        let name = if vs(&m, "kind") == "user" { user_name(&db, Some(rid)).await } else { one(&db, "SELECT name FROM departments WHERE id = ?", &[P::I(rid)]).await.map(|d| vs(&d, "name")).unwrap_or_else(|| format!("Phòng #{rid}")) };
        m["name"] = json!(name);
        out.push(m);
    }
    let owner = t.get("owner_id").and_then(|x| x.as_i64());
    ok(json!({ "owner_id": t["owner_id"], "owner_name": user_name(&db, owner).await, "members": out }))
}
async fn members_put(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let Some(list) = b.get("members").and_then(|m| m.as_array()) else { return bd("Danh sách thành viên không hợp lệ") };
    if list.len() > 300 {
        return bd("Tối đa 300 người hoặc phòng");
    }
    let mut clean: Vec<(String, i64, String)> = vec![];
    for m in list {
        let kind = if m.get("kind").and_then(|k| k.as_str()) == Some("dept") { "dept" } else { "user" };
        let rf = body_int(m.get("ref_id")).filter(|r| *r != 0);
        let role = m.get("role").and_then(|r| r.as_str()).filter(|r| ROLES.iter().any(|(k, _)| k == r));
        let (Some(rf), Some(role)) = (rf, role) else { return bd("Thành viên hoặc vai trò không hợp lệ") };
        let exists = if kind == "user" { count(&db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(rf)]).await } else { count(&db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(rf)]).await };
        if exists == 0 {
            return bd(if kind == "user" { format!("Người dùng #{rf} không tồn tại") } else { format!("Phòng #{rf} không tồn tại") });
        }
        clean.retain(|(k, r, _)| !(k == kind && *r == rf));
        clean.push((kind.to_string(), rf, role.to_string()));
    }
    let mut owner = t.get("owner_id").and_then(|x| x.as_i64());
    if let Some(ov) = b.get("owner_id") {
        let o = body_int(Some(ov)).filter(|o| *o != 0);
        match o {
            Some(o) if active_user(&db, o).await => owner = Some(o),
            _ => return bd("Người quản lý chính không hợp lệ"),
        }
    }
    run(&db, "DELETE FROM tbl_members WHERE table_id = ?", &[P::I(id)]).await?;
    for (k, r, role) in &clean {
        run(&db, "INSERT INTO tbl_members (table_id, kind, ref_id, role) VALUES (?, ?, ?, ?)", &[P::I(id), P::S(k.clone()), P::I(*r), P::S(role.clone())]).await?;
    }
    run(&db, "UPDATE tbl_tables SET owner_id = ?, updated_at = ? WHERE id = ?", &[pi(owner), P::S(now_ts()), P::I(id)]).await?;
    let data = json!({ "owner_id": owner, "members": clean.iter().map(|(k, r, role)| json!({ "kind": k, "ref": r, "role": role })).collect::<Vec<_>>() });
    audit(&db, u.id, "tables.members", "tables_table", Some(id), &format!("Cập nhật phân quyền bảng: {}", vs(&t, "name")), Some(&data)).await;
    let fresh = get_table(&db, id).await;
    let my = match &fresh {
        Some(f) => role_of(&db, &u, f).await,
        None => None,
    };
    ok(json!({ "ok": true, "my_role": my }))
}

// ── cột ───────────────────────────────────────────────────────────────────────────────────────
fn col_specs() -> Vec<F> {
    vec![
        F { name: "name", label: "Tên cột", t: T::S(100), required: true },
        F { name: "type", label: "Kiểu cột", t: T::E(&["text", "longtext", "number", "currency", "date", "select", "multiselect", "checkbox", "user", "file", "formula", "link"]), required: true },
        F { name: "required", label: "required", t: T::B, required: false },
        F { name: "hidden", label: "hidden", t: T::B, required: false },
        F { name: "description", label: "Mô tả", t: T::S(500), required: false },
        F { name: "width", label: "width", t: T::I(60, 800), required: false },
    ]
}
/// `options` kiểu json của Node: chuỗi JSON được parse; vắng ⇒ None.
fn json_field(b: &Value, k: &str, label: &str) -> Result<Option<Value>, axum::response::Response> {
    match b.get(k) {
        None => Ok(None),
        Some(Value::String(s)) => match serde_json::from_str::<Value>(s) {
            Ok(v) => Ok(Some(v)),
            Err(_) => bd(format!("{label} không hợp lệ")),
        },
        Some(v) => Ok(Some(v.clone())),
    }
}
fn assert_name(cols: &[Col], name: &str, except: Option<i64>) -> R<()> {
    let k = unaccent(name).trim().to_string();
    if name.contains('{') || name.contains('}') {
        return bd("Tên cột không được chứa dấu ngoặc nhọn { }");
    }
    if cols.iter().any(|c| Some(c.id) != except && unaccent(&c.name).trim() == k) {
        return bd(format!("Đã có cột tên \"{name}\""));
    }
    Ok(())
}
async fn col_create(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let d = collect(&b, &col_specs(), false).map_err(verr)?;
    let opts = json_field(&b, "options", "options")?;
    let name = text_of_v(&d, "name").unwrap_or_default();
    let ty = text_of_v(&d, "type").unwrap_or_default();
    let cols = columns_of(&db, id).await;
    if cols.len() >= MAX_COLUMNS {
        return bd(format!("Mỗi bảng tối đa {MAX_COLUMNS} cột"));
    }
    assert_name(&cols, &name, None)?;
    let options = norm_options(&db, &u, &cols, &ty, &opts.unwrap_or(json!({})), None, None).await?;
    let ts = now_ts();
    let req = if ty == "formula" || ty == "checkbox" { 0 } else { int_of_v(&d, "required").flatten().unwrap_or(0) };
    let sort = count(&db, "SELECT COALESCE(MAX(sort_order), 0) FROM tbl_columns WHERE table_id = ?", &[P::I(id)]).await + 1;
    let desc = text_of_v(&d, "description").filter(|s| !s.is_empty());
    let cid = insert_id(
        &db,
        "INSERT INTO tbl_columns (table_id, name, type, required, is_primary, options, description, hidden, width, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(id), P::S(name.clone()), P::S(ty.clone()), P::I(req), P::S(options.to_string()), ps_(desc.as_deref()), P::I(int_of_v(&d, "hidden").flatten().unwrap_or(0)), pi(int_of_v(&d, "width").flatten().filter(|w| *w != 0)), P::I(sort), P::S(ts.clone()), P::S(ts.clone())],
    )
    .await?;
    run(&db, "UPDATE tbl_tables SET updated_at = ? WHERE id = ?", &[P::S(ts), P::I(id)]).await?;
    if ty == "formula" {
        let all_cols = columns_of(&db, id).await;
        let disp = FM::to_display(options["expr"].as_str().unwrap_or(""), &|i| all_cols.iter().find(|c| c.id == i).map(|c| c.name.clone()));
        compile_user_formula(&all_cols, &disp, Some(cid))?;
        reindex_all(&db, id, None).await;
    }
    audit(&db, u.id, "tables.column.create", "tables_table", Some(id), &format!("Thêm cột \"{name}\" ({}) vào bảng {}", type_label(&ty), vs(&t, "name")), None).await;
    ok(json!({ "id": cid }))
}
fn convertible(t: &str) -> bool {
    ["text", "longtext", "number", "currency", "date", "select", "multiselect", "checkbox", "user"].contains(&t)
}
async fn col_update(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, cid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let cols = columns_of(&db, id).await;
    let Some(col) = cols.iter().find(|c| c.id == cid).cloned() else { return nf("Không tìm thấy cột") };
    let d = collect(&b, &col_specs(), true).map_err(verr)?;
    let opts_in = json_field(&b, "options", "options")?;
    let new_name = text_of_v(&d, "name");
    if let Some(n) = &new_name {
        assert_name(&cols, n, Some(col.id))?;
    }
    let new_type = text_of_v(&d, "type").unwrap_or_else(|| col.ty.clone());
    if col.is_primary && new_type != "text" {
        return bd("Cột \"Tên\" luôn là kiểu Văn bản");
    }
    if new_type != col.ty && (!convertible(&new_type) || !convertible(&col.ty)) {
        return bd(format!("Không đổi được kiểu cột từ {} sang {}; hãy tạo cột mới", type_label(&col.ty), type_label(&new_type)));
    }
    if new_type != col.ty {
        let users: Vec<&str> = cols.iter().filter(|c| c.ty == "formula" && c.refs().contains(&col.id)).map(|c| c.name.as_str()).collect();
        if !users.is_empty() {
            return bd(format!("Cột đang được dùng trong công thức: {}", users.join(", ")));
        }
    }
    let mut raw_opts: Value = match &opts_in {
        Some(o) => match o {
            Value::Object(_) => o.clone(),
            _ => json!({}),
        },
        None => Value::Object(col.options.clone()),
    };
    if new_type == "formula" && opts_in.as_ref().map_or(false, |o| o.is_object() && o.get("formula").is_none()) {
        if let Some(e) = col.options.get("expr").and_then(|e| e.as_str()).filter(|e| !e.is_empty()) {
            raw_opts["formula"] = json!(FM::to_display(e, &|i| cols.iter().find(|c| c.id == i).map(|c| c.name.clone())));
        }
    }
    let mut renames: HashMap<String, String> = HashMap::new();
    if new_type == "select" || new_type == "multiselect" {
        if let Some(arr) = raw_opts.get("choices").and_then(|c| c.as_array()) {
            for c in arr {
                let (old, lab) = (c.get("old").map(js_str).unwrap_or_default(), c.get("label").map(js_str).unwrap_or_default());
                if !old.is_empty() && !lab.is_empty() && old != lab {
                    renames.insert(old, lab.trim().to_string());
                }
            }
        }
    }
    if (new_type == "select" || new_type == "multiselect") && col.ty != "select" && col.ty != "multiselect" && raw_opts.get("choices").and_then(|c| c.as_array()).map_or(true, |a| a.is_empty()) {
        let mut seen: Vec<(String, String)> = vec![];
        for r0 in all(&db, "SELECT data FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL", &[P::I(id)]).await {
            let dd = data_of(&r0);
            let txt = text_of(&db, &col, dd.get(&key(col.id)), false).await;
            let parts: Vec<String> = if new_type == "multiselect" { split_semicolon(&txt) } else { vec![txt] };
            for part in parts {
                let p: String = part.trim().chars().take(120).collect();
                if !p.is_empty() && !seen.iter().any(|(k, _)| *k == unaccent(&p)) && seen.len() < 100 {
                    seen.push((unaccent(&p), p));
                }
            }
        }
        raw_opts["choices"] = Value::Array(seen.into_iter().map(|(_, l)| json!({ "label": l })).collect());
    }
    let options = norm_options(&db, &u, &cols, &new_type, &raw_opts, Some(col.id), Some(&col)).await?;
    let required = if col.is_primary {
        1
    } else if new_type == "formula" || new_type == "checkbox" {
        0
    } else {
        int_of_v(&d, "required").flatten().unwrap_or(col.required as i64)
    };
    let mut sets = vec!["type = ?", "required = ?", "options = ?", "updated_at = ?"];
    let mut ps = vec![P::S(new_type.clone()), P::I(required), P::S(options.to_string()), P::S(now_ts())];
    for (k, v) in &d {
        if matches!(*k, "name" | "description" | "hidden" | "width") {
            sets.push(match *k {
                "name" => "name = ?",
                "description" => "description = ?",
                "hidden" => "hidden = ?",
                _ => "width = ?",
            });
            ps.push(v_p(v));
        }
    }
    ps.push(P::I(col.id));
    run(&db, &format!("UPDATE tbl_columns SET {} WHERE id = ?", sets.join(", ")), &ps).await?;
    let mut after = col.clone();
    after.ty = new_type.clone();
    after.options = options.as_object().cloned().unwrap_or_default();
    let new_multi = after.opt_b("multi");
    let mutation = if new_type != col.ty {
        Some(Mut::Convert { old: col.clone(), new: after.clone() })
    } else if new_type == "select" || new_type == "multiselect" {
        Some(Mut::Choices { id: col.id, multi: new_type == "multiselect", renames, labels: after.choices().into_iter().map(|(l, _)| l).collect() })
    } else if new_type == "user" && col.opt_b("multi") != new_multi {
        Some(Mut::UserMulti { id: col.id, multi: new_multi })
    } else if new_type == "link" && col.opt_b("multi") && !new_multi {
        Some(Mut::LinkSingle { id: col.id })
    } else {
        None
    };
    if mutation.is_some() || new_type == "formula" {
        reindex_with(&db, id, mutation.as_ref()).await;
    }
    audit(&db, u.id, "tables.column.update", "tables_table", Some(id), &format!("Sửa cột \"{}\" của bảng {}", col.name, vs(&t, "name")), Some(&json!({ "name": new_name, "type": new_type }))).await;
    ok(json!({ "ok": true }))
}
fn split_semicolon(s: &str) -> Vec<String> {
    // /;\s*/
    let mut out = vec![];
    let mut cur = String::new();
    let mut skip = false;
    for c in s.chars() {
        if skip && c.is_whitespace() {
            continue;
        }
        skip = false;
        if c == ';' {
            out.push(std::mem::take(&mut cur));
            skip = true;
        } else {
            cur.push(c);
        }
    }
    out.push(cur);
    out
}

pub(crate) enum Mut {
    Convert { old: Col, new: Col },
    Choices { id: i64, multi: bool, renames: HashMap<String, String>, labels: Vec<String> },
    UserMulti { id: i64, multi: bool },
    LinkSingle { id: i64 },
    DeleteKey { id: i64 },
}
async fn apply_mut(db: &SqlitePool, m: &Mut, data: &mut Map<String, Value>) {
    match m {
        Mut::DeleteKey { id } => {
            data.remove(&key(*id));
        }
        Mut::Convert { old, new } => {
            let k = key(old.id);
            let Some(v) = data.get(&k).cloned() else { return };
            let txt = text_of(db, old, Some(&v), false).await;
            data.remove(&k);
            if txt.is_empty() {
                return;
            }
            let input = if new.ty == "multiselect" { json!(split_semicolon(&txt)) } else { json!(txt) };
            let mut o = Opts { lenient: true, add_choice: None, users: None };
            if let Ok(Some(v)) = clean_value(db, new, &input, &mut o).await {
                if !is_empty(Some(&v)) && !(new.ty == "checkbox" && v.as_i64() == Some(0)) {
                    data.insert(k, v);
                }
            }
        }
        Mut::Choices { id, multi, renames, labels } => {
            let k = key(*id);
            let Some(v) = data.get(&k).cloned() else { return };
            if !*multi {
                let s = js_str(&v);
                let nv = renames.get(&s).cloned().unwrap_or(s);
                if labels.contains(&nv) {
                    data.insert(k, json!(nv));
                } else {
                    data.remove(&k);
                }
            } else {
                let items = match v {
                    Value::Array(a) => a,
                    o => vec![o],
                };
                let mut out: Vec<String> = vec![];
                for x in items {
                    let s = js_str(&x);
                    let n = renames.get(&s).cloned().unwrap_or(s);
                    if labels.contains(&n) && !out.contains(&n) {
                        out.push(n);
                    }
                }
                if out.is_empty() {
                    data.remove(&k);
                } else {
                    data.insert(k, json!(out));
                }
            }
        }
        Mut::UserMulti { id, multi } => {
            let k = key(*id);
            let Some(v) = data.get(&k).cloned() else { return };
            let nv = if *multi {
                if v.is_array() { v } else { json!([v]) }
            } else {
                match v {
                    Value::Array(a) => a.into_iter().next().unwrap_or(Value::Null),
                    o => o,
                }
            };
            data.insert(k, nv);
        }
        Mut::LinkSingle { id } => {
            let k = key(*id);
            if let Some(Value::Array(a)) = data.get(&k).cloned() {
                if a.len() > 1 {
                    data.insert(k, json!([a[0].clone()]));
                }
            }
        }
    }
}
pub(crate) async fn reindex_with(db: &SqlitePool, tid: i64, m: Option<&Mut>) {
    let cols = columns_of(db, tid).await;
    for r in all(db, "SELECT id, data FROM tbl_records WHERE table_id = ?", &[P::I(tid)]).await {
        let mut data = data_of(&r);
        if let Some(m) = m {
            apply_mut(db, m, &mut data).await;
        }
        compute_formulas(&cols, &mut data);
        let (sdata, search, label) = index_of(db, &cols, &data).await;
        let _ = run(
            db,
            "UPDATE tbl_records SET data = ?, sdata = ?, search_text = ?, label = ? WHERE id = ?",
            &[P::S(Value::Object(data).to_string()), P::S(Value::Object(sdata).to_string()), P::S(search), ps_(label.as_deref()), P::I(vi(&r, "id"))],
        )
        .await;
    }
}
async fn col_delete(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, cid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let cols = columns_of(&db, id).await;
    let Some(col) = cols.iter().find(|c| c.id == cid).cloned() else { return nf("Không tìm thấy cột") };
    if col.is_primary {
        return bd("Không xóa được cột \"Tên\" (cột chính của bảng)");
    }
    let users: Vec<&str> = cols.iter().filter(|c| c.ty == "formula" && c.refs().contains(&col.id)).map(|c| c.name.as_str()).collect();
    if !users.is_empty() {
        return bd(format!("Cột đang được dùng trong công thức: {}", users.join(", ")));
    }
    let forms: Vec<Value> = all(&db, "SELECT id, name, fields FROM tbl_forms WHERE table_id = ? AND deleted_at IS NULL", &[P::I(id)])
        .await
        .into_iter()
        .filter(|f| parse_json(f.get("fields").and_then(|x| x.as_str()), json!([])).as_array().map_or(false, |a| a.iter().any(|x| body_int(x.get("col_id")) == Some(col.id))))
        .collect();
    run(&db, "UPDATE tbl_columns SET deleted_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(col.id)]).await?;
    for f in &forms {
        let fields = parse_json(f.get("fields").and_then(|x| x.as_str()), json!([]));
        let keep: Vec<Value> = fields.as_array().cloned().unwrap_or_default().into_iter().filter(|x| body_int(x.get("col_id")) != Some(col.id)).collect();
        run(&db, "UPDATE tbl_forms SET fields = ? WHERE id = ?", &[P::S(Value::Array(keep).to_string()), P::I(vi(f, "id"))]).await?;
    }
    for lc in all(&db, "SELECT id, options FROM tbl_columns WHERE deleted_at IS NULL AND type = 'link' AND json_extract(options, '$.table_id') = ?", &[P::I(id)]).await {
        let mut o = parse_json(lc.get("options").and_then(|x| x.as_str()), json!({}));
        let lk: Vec<i64> = o.get("lookup_cols").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_i64()).collect()).unwrap_or_default();
        if lk.contains(&col.id) {
            o["lookup_cols"] = json!(lk.into_iter().filter(|x| *x != col.id).collect::<Vec<_>>());
            run(&db, "UPDATE tbl_columns SET options = ? WHERE id = ?", &[P::S(o.to_string()), P::I(vi(&lc, "id"))]).await?;
        }
    }
    reindex_with(&db, id, Some(&Mut::DeleteKey { id: col.id })).await;
    audit(&db, u.id, "tables.column.delete", "tables_table", Some(id), &format!("Xóa cột \"{}\" của bảng {}", col.name, vs(&t, "name")), None).await;
    ok(json!({ "ok": true, "forms_updated": forms.len() }))
}
async fn col_reorder(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    let ids: Vec<i64> = b.get("ids").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_f64().or_else(|| js_str(x).trim().parse().ok()).map(|n| n as i64)).collect()).unwrap_or_default();
    let cols = columns_of(&db, id).await;
    let Some(primary) = primary_col(&cols) else { return ok(json!({ "ok": true })) };
    let mut order = vec![primary.id];
    for i in ids {
        if i != primary.id && cols.iter().any(|c| c.id == i) && !order.contains(&i) {
            order.push(i);
        }
    }
    for c in &cols {
        if !order.contains(&c.id) {
            order.push(c.id);
        }
    }
    for (i, cid) in order.iter().enumerate() {
        run(&db, "UPDATE tbl_columns SET sort_order = ? WHERE id = ? AND table_id = ?", &[P::I(i as i64), P::I(*cid), P::I(id)]).await?;
    }
    ok(json!({ "ok": true }))
}
async fn formula_check(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    let cols = columns_of(&db, id).await;
    let cid = body_int(b.get("col_id")).filter(|c| *c != 0);
    let src = b.get("formula").map(js_str).unwrap_or_default();
    match compile_user_formula(&cols, &src, cid) {
        Ok((expr, refs)) => {
            let sample = match one(&db, "SELECT data FROM tbl_records WHERE table_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1", &[P::I(id)]).await {
                Some(last) => {
                    let mut data = data_of(&last);
                    let mut tmp: Vec<Col> = cols.iter().filter(|c| Some(c.id) != cid).cloned().collect();
                    let mut opts = Map::new();
                    opts.insert("expr".into(), json!(expr));
                    opts.insert("decimals".into(), json!(6));
                    tmp.push(Col { id: -1, name: "__thu".into(), ty: "formula".into(), required: false, is_primary: false, hidden: false, description: None, width: None, options: opts });
                    compute_formulas(&tmp, &mut data);
                    data.get("c-1").cloned().unwrap_or(Value::Null)
                }
                None => Value::Null,
            };
            let names: Vec<Value> = refs.iter().map(|i| cols.iter().find(|c| c.id == *i).map_or(Value::Null, |c| json!(c.name))).collect();
            ok(json!({ "ok": true, "refs": names, "sample": sample }))
        }
        Err(resp) => {
            if resp.status() == axum::http::StatusCode::BAD_REQUEST {
                let body = axum::body::to_bytes(resp.into_body(), 1 << 16).await.unwrap_or_default();
                let msg = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v.get("error").and_then(|e| e.as_str()).map(String::from)).unwrap_or_default();
                return ok(json!({ "ok": false, "error": msg }));
            }
            Err(resp)
        }
    }
}

// ── bản ghi ───────────────────────────────────────────────────────────────────────────────────
pub(crate) async fn options_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let Some(t) = get_table(&db, id).await else { return fb("Bạn không có quyền xem bảng dữ liệu này") };
    if role_of(&db, &u, &t).await.is_none() {
        return fb("Bạn không có quyền xem bảng dữ liệu này");
    }
    ok(Value::Array(options(&db, id, q.get("q").map(|s| s.as_str()).unwrap_or(""), to_int(q.get("limit")).filter(|l| *l != 0).unwrap_or(50)).await))
}
async fn records_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let (_t, _) = load_table(&db, &u, id, "viewer").await?;
    let cols = columns_of(&db, id).await;
    let (qs, filters, sort, any) = read_query(&q)?;
    let (page, size, offset) = paging(&q, 50, 1000);
    let bq = build_query(id, &cols, u.id, &qs, &filters, any, &sort, q.get("trash").map(|s| s.as_str()) == Some("1"))?;
    let total = count(&db, &format!("SELECT COUNT(*) FROM tbl_records r WHERE {}", bq.where_), &bq.params).await;
    let mut ps = bq.params.clone();
    ps.extend(bq.order_params.clone());
    ps.push(P::I(size));
    ps.push(P::I(offset));
    let rows = all(&db, &format!("SELECT r.* FROM tbl_records r WHERE {} ORDER BY {} LIMIT ? OFFSET ?", bq.where_, bq.order), &ps).await;
    ok(json!({ "total": total, "page": page, "size": size, "records": decorate(&db, Some(&u), &cols, &rows).await }))
}
async fn record_create(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "editor").await?;
    let cols = columns_of(&db, id).await;
    assert_capacity(&db, id, 1).await?;
    let input = b.get("data").cloned().filter(|d| !d.is_null() && d.as_bool() != Some(false)).unwrap_or(json!({}));
    let data = prepare(&db, Some(&u), &cols, &input, PrepOpts { current: None, partial: false, lenient: false, skip_required: None }, None, None).await?;
    let rid = insert_record(&db, Some(&u), id, &cols, &data, "app", None, None).await?;
    let rec = get_record_row(&db, id, rid).await.unwrap_or(Value::Null);
    audit(&db, u.id, "tables.record.create", "tables_record", Some(rid), &format!("Thêm bản ghi vào bảng {}: {}", vs(&t, "name"), label_or_seq(&rec)), None).await;
    st.events.emit("tables.record.created", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": vs(&rec, "label"), "actor_id": u.id, "source": "app" }));
    let dec = decorate(&db, Some(&u), &cols, &[rec]).await;
    ok(json!({ "id": rid, "record": dec.into_iter().next() }))
}
async fn records_bulk_delete(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "editor").await?;
    let mut ids: Vec<i64> = vec![];
    for x in b.get("ids").and_then(|a| a.as_array()).cloned().unwrap_or_default() {
        if let Some(n) = x.as_f64().or_else(|| js_str(&x).trim().parse().ok()).filter(|n| n.fract() == 0.0) {
            if !ids.contains(&(n as i64)) {
                ids.push(n as i64);
            }
        }
    }
    ids.truncate(5000);
    if ids.is_empty() {
        return bd("Chưa chọn bản ghi");
    }
    let ts = now_ts();
    let mut n = 0;
    for rid in ids {
        let ch = run(&db, "UPDATE tbl_records SET deleted_at = ?, deleted_by = ? WHERE id = ? AND table_id = ? AND deleted_at IS NULL", &[P::S(ts.clone()), P::I(u.id), P::I(rid), P::I(id)]).await?;
        if ch > 0 {
            n += 1;
            hist(&db, rid, id, Some(u.id), "delete", None, None, &ts).await;
            st.events.emit("tables.record.deleted", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": "", "actor_id": u.id }));
        }
    }
    audit(&db, u.id, "tables.record.bulk_delete", "tables_table", Some(id), &format!("Chuyển {n} bản ghi của bảng {} vào thùng rác", vs(&t, "name")), None).await;
    ok(json!({ "ok": true, "deleted": n }))
}
async fn record_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>) -> Out {
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let cols = columns_of(&db, id).await;
    let Some(rec) = get_record_row(&db, id, rid).await else { return nf("Không tìm thấy bản ghi") };
    let mut out = decorate(&db, Some(&u), &cols, &[rec.clone()]).await.into_iter().next().unwrap_or(Value::Null);
    let hs = all(&db, "SELECT h.*, u.full_name AS user_name FROM tbl_record_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.record_id = ? ORDER BY h.id DESC LIMIT 200", &[P::I(rid)]).await;
    out["history"] = Value::Array(
        hs.into_iter()
            .map(|mut h| {
                let c = parse_json(h.get("changes").and_then(|x| x.as_str()), Value::Null);
                h["changes"] = c;
                h
            })
            .collect(),
    );
    out["form_name"] = match rec.get("form_id").and_then(|f| f.as_i64()) {
        Some(f) => one(&db, "SELECT name FROM tbl_forms WHERE id = ?", &[P::I(f)]).await.map_or(Value::Null, |x| x["name"].clone()),
        None => Value::Null,
    };
    out["can_edit"] = json!(role != "viewer" && rec.get("deleted_at").map_or(true, |d| d.is_null()));
    ok(out)
}
async fn record_update(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "editor").await?;
    let cols = columns_of(&db, id).await;
    let rec = load_record(&db, id, rid, false).await?;
    let input = b.get("data").cloned().filter(|d| !d.is_null() && d.as_bool() != Some(false)).unwrap_or(json!({}));
    let data = prepare(&db, Some(&u), &cols, &input, PrepOpts { current: Some(&rec), partial: true, lenient: false, skip_required: None }, None, None).await?;
    let changes = update_record(&db, Some(&u), id, &cols, &rec, &data).await?;
    let after = get_record_row(&db, id, rid).await.unwrap_or(Value::Null);
    if !changes.is_empty() {
        let names: Vec<Value> = changes.iter().map(|c| c["n"].clone()).collect();
        audit(&db, u.id, "tables.record.update", "tables_record", Some(rid), &format!("Sửa bản ghi bảng {}: {}", vs(&t, "name"), label_or_seq(&after)), Some(&json!({ "cols": names }))).await;
        st.events.emit("tables.record.updated", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": vs(&after, "label"), "actor_id": u.id }));
    }
    let dec = decorate(&db, Some(&u), &cols, &[after]).await;
    ok(json!({ "ok": true, "changed": changes.len(), "record": dec.into_iter().next() }))
}
async fn record_delete(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "editor").await?;
    let rec = load_record(&db, id, rid, false).await?;
    let ts = now_ts();
    run(&db, "UPDATE tbl_records SET deleted_at = ?, deleted_by = ? WHERE id = ?", &[P::S(ts.clone()), P::I(u.id), P::I(rid)]).await?;
    hist(&db, rid, id, Some(u.id), "delete", None, None, &ts).await;
    audit(&db, u.id, "tables.record.delete", "tables_record", Some(rid), &format!("Chuyển vào thùng rác: {} (bảng {})", label_or_seq(&rec), vs(&t, "name")), None).await;
    st.events.emit("tables.record.deleted", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": vs(&rec, "label"), "actor_id": u.id }));
    ok(json!({ "ok": true }))
}
async fn record_restore(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "editor").await?;
    let rec = load_record(&db, id, rid, true).await?;
    assert_capacity(&db, id, 1).await?;
    let ts = now_ts();
    run(&db, "UPDATE tbl_records SET deleted_at = NULL, deleted_by = NULL, updated_at = ? WHERE id = ?", &[P::S(ts.clone()), P::I(rid)]).await?;
    hist(&db, rid, id, Some(u.id), "restore", None, None, &ts).await;
    audit(&db, u.id, "tables.record.restore", "tables_record", Some(rid), &format!("Khôi phục bản ghi: {} (bảng {})", label_or_seq(&rec), vs(&t, "name")), None).await;
    ok(json!({ "ok": true }))
}
async fn purge(db: &SqlitePool, uid: i64, rid: i64) {
    let ids: Vec<i64> = all(db, "SELECT id FROM files WHERE entity = 'tables_record' AND entity_id = ? AND deleted_at IS NULL", &[P::I(rid)]).await.iter().map(|f| vi(f, "id")).collect();
    if !ids.is_empty() {
        let mut ps = vec![P::S(now_ts()), P::I(uid)];
        ps.extend(ids_p(&ids));
        let _ = run(db, &format!("UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id IN ({})", placeholders(ids.len())), &ps).await;
    }
    let _ = run(db, "DELETE FROM tbl_record_history WHERE record_id = ?", &[P::I(rid)]).await;
    let _ = run(db, "DELETE FROM comments WHERE entity = 'tables_record' AND entity_id = ?", &[P::I(rid)]).await;
    let _ = run(db, "DELETE FROM tbl_records WHERE id = ?", &[P::I(rid)]).await;
}
async fn record_purge(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let rec = load_record(&db, id, rid, true).await?;
    purge(&db, u.id, rid).await;
    audit(&db, u.id, "tables.record.purge", "tables_table", Some(id), &format!("Xóa vĩnh viễn bản ghi #{} của bảng {}", vi(&rec, "seq"), vs(&t, "name")), None).await;
    ok(json!({ "ok": true }))
}
async fn trash_empty(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, _) = load_table(&db, &u, id, "manager").await?;
    let rows = all(&db, "SELECT id FROM tbl_records WHERE table_id = ? AND deleted_at IS NOT NULL", &[P::I(id)]).await;
    for r in &rows {
        purge(&db, u.id, vi(r, "id")).await;
    }
    audit(&db, u.id, "tables.trash.empty", "tables_table", Some(id), &format!("Dọn thùng rác bảng {}: xóa vĩnh viễn {} bản ghi", vs(&t, "name"), rows.len()), None).await;
    ok(json!({ "ok": true, "purged": rows.len() }))
}

// ── nhập dữ liệu ──────────────────────────────────────────────────────────────────────────────
async fn import_rows(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, role) = load_table(&db, &u, id, "editor").await?;
    let mut cols = columns_of(&db, id).await;
    let Some(rows) = b.get("rows").and_then(|r| r.as_array()) else { return bd("Không có dữ liệu nhập") };
    if rows.len() > 2000 {
        return bd("Mỗi lần gửi tối đa 2.000 dòng");
    }
    let mapping: Vec<Option<i64>> = b.get("mapping").and_then(|m| m.as_array()).map(|a| a.iter().map(|x| if x.is_null() || x.as_i64() == Some(0) || x.as_str() == Some("") { None } else { body_int(Some(x)).filter(|n| *n != 0) }).collect()).unwrap_or_default();
    let targets: HashMap<i64, Col> = cols.iter().filter(|c| c.ty != "formula").map(|c| (c.id, c.clone())).collect();
    if !mapping.iter().any(|m| m.map_or(false, |m| targets.contains_key(&m))) {
        return bd("Cần ghép ít nhất một cột dữ liệu với cột của bảng");
    }
    let primary = primary_col(&cols).cloned().unwrap();
    if !mapping.contains(&Some(primary.id)) {
        return bd(format!("Cần ghép một cột với cột \"{}\"", primary.name));
    }
    let truthy = |k: &str| matches!(b.get(k), Some(Value::Bool(true))) || b.get(k).and_then(|x| x.as_i64()) == Some(1) || b.get(k).and_then(|x| x.as_str()) == Some("1");
    let dry = truthy("dry_run");
    let add_choices = (matches!(b.get("add_choices"), Some(Value::Bool(true))) || b.get("add_choices").and_then(|x| x.as_i64()) == Some(1)) && role == "manager";
    let start_line = body_int(b.get("start_line")).filter(|n| *n != 0).unwrap_or(2);
    let mut new_choices: HashMap<i64, Vec<String>> = HashMap::new();
    let users = load_user_idx(&db).await;
    let mut errors: Vec<Option<Value>> = vec![];
    let mut ready: Vec<(i64, Map<String, Value>)> = vec![];
    for (i, row) in rows.iter().enumerate() {
        let Some(cells) = row.as_array() else { continue };
        if cells.iter().all(|v| v.is_null() || js_str(v).trim().is_empty()) {
            continue;
        }
        let mut input = Map::new();
        for (idx, cid) in mapping.iter().enumerate() {
            let Some(cid) = cid else { continue };
            let Some(col) = targets.get(cid) else { continue };
            let Some(mut v) = cells.get(idx).cloned() else { continue };
            if v.is_null() || js_str(&v).trim().is_empty() {
                continue;
            }
            if col.ty == "multiselect" || col.ty == "link" || (col.ty == "user" && col.opt_b("multi")) {
                let parts: Vec<Value> = js_str(&v).split(|c| c == ';' || c == '\n').flat_map(|s| s.split(',').map(String::from).collect::<Vec<_>>()).map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).map(Value::String).collect();
                v = Value::Array(parts);
            }
            if col.ty == "file" {
                continue;
            }
            input.insert(key(*cid), v);
        }
        match prepare(&db, Some(&u), &cols, &Value::Object(input), PrepOpts { current: None, partial: false, lenient: true, skip_required: None }, if add_choices { Some(&mut new_choices) } else { None }, Some(&users)).await {
            Ok(data) => ready.push((start_line + i as i64, data)),
            Err(resp) => {
                if resp.status() != axum::http::StatusCode::BAD_REQUEST {
                    return Err(resp);
                }
                let body = axum::body::to_bytes(resp.into_body(), 1 << 16).await.unwrap_or_default();
                let msg = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v.get("error").and_then(|e| e.as_str()).map(String::from)).unwrap_or_default();
                errors.push(if errors.len() < 200 { Some(json!({ "line": start_line + i as i64, "error": msg })) } else { None });
            }
        }
    }
    let err_count = errors.len();
    let err_list: Vec<Value> = errors.iter().flatten().cloned().collect();
    if dry {
        let nc: Map<String, Value> = new_choices.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
        return ok(json!({ "ok": true, "valid": ready.len(), "errors": err_list, "error_count": err_count, "new_choices": nc }));
    }
    if err_count > 0 && b.get("skip_errors") != Some(&Value::Bool(true)) {
        return Ok(axum::response::IntoResponse::into_response((axum::http::StatusCode::BAD_REQUEST, Json(json!({ "error": format!("Có {err_count} dòng lỗi; sửa dữ liệu hoặc chọn bỏ qua dòng lỗi"), "details": { "errors": err_list } })))));
    }
    assert_capacity(&db, id, ready.len() as i64).await?;
    for (cid, labels) in &new_choices {
        if let Some(col) = cols.iter_mut().find(|c| c.id == *cid) {
            let mut choices: Vec<Value> = col.options.get("choices").and_then(|c| c.as_array()).cloned().unwrap_or_default();
            let base = choices.len();
            for (i, l) in labels.iter().enumerate() {
                choices.push(json!({ "label": l, "color": CHOICE_COLORS[(base + i) % CHOICE_COLORS.len()] }));
            }
            col.options.insert("choices".into(), Value::Array(choices));
            run(&db, "UPDATE tbl_columns SET options = ?, updated_at = ? WHERE id = ?", &[P::S(Value::Object(col.options.clone()).to_string()), P::S(now_ts()), P::I(*cid)]).await?;
        }
    }
    let note = b.get("file_name").map(js_str).filter(|s| !s.is_empty()).map(|f| format!("Nhập từ {}", f.chars().take(120).collect::<String>())).unwrap_or_else(|| "Nhập dữ liệu".into());
    let mut created = 0;
    for (_, data) in &ready {
        insert_record(&db, Some(&u), id, &cols, data, "import", None, Some(&note)).await?;
        created += 1;
    }
    let extra = if err_count > 0 { format!(", bỏ qua {err_count} dòng lỗi") } else { String::new() };
    audit(&db, u.id, "tables.import", "tables_table", Some(id), &format!("Nhập {created} bản ghi vào bảng {}{extra}", vs(&t, "name")), None).await;
    ok(json!({ "ok": true, "created": created, "skipped": err_count, "errors": err_list }))
}
// ── xuất dữ liệu (CSV mặc định, ?format=xlsx) ─────────────────────────────────────────────────
fn encode_component(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}
/// Một ô CSV như `sendCsv` của Node (chống chèn công thức khi mở bằng Excel, trừ số thuần).
fn csv_cell(s: &str) -> String {
    let plain_number = {
        let t = s.strip_prefix('-').unwrap_or(s);
        let parts: Vec<&str> = t.split(['.', ',']).collect();
        parts.len() <= 2 && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
    };
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) && !plain_number { format!("'{s}") } else { s.to_string() };
    if s.contains(['"', ',', '\n', '\r', ';']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
}
/// `None` = ô trống; số giữ kiểu số khi ghi .xlsx.
fn export_workbook(sheet: &str, head: &[(String, f64)], rows: &[Vec<Value>]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut wb = rust_xlsxwriter::Workbook::new();
    let ws = wb.add_worksheet();
    let _ = ws.set_name(sheet);
    let bold = rust_xlsxwriter::Format::new().set_bold();
    for (c, (h, w)) in head.iter().enumerate() {
        ws.write_string_with_format(0, c as u16, h, &bold)?;
        ws.set_column_width(c as u16, *w)?;
    }
    for (r, row) in rows.iter().enumerate() {
        for (c, v) in row.iter().enumerate() {
            match v {
                Value::Number(n) => ws.write_number(r as u32 + 1, c as u16, n.as_f64().unwrap_or(0.0))?,
                Value::Null => continue,
                v => ws.write_string(r as u32 + 1, c as u16, js_str(v).chars().take(32_000).collect::<String>())?,
            };
        }
    }
    wb.save_to_buffer()
}
async fn export(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let (t, _) = load_table(&db, &u, id, "viewer").await?;
    let cols = columns_of(&db, id).await;
    let (qs, filters, sort, any) = read_query(&q)?;
    let hidden: HashSet<i64> = q.get("hidden").map(|s| s.split(',').filter_map(|x| x.trim().parse().ok()).collect()).unwrap_or_default();
    let bq = build_query(id, &cols, u.id, &qs, &filters, any, &sort, false)?;
    let mut ps = bq.params.clone();
    ps.extend(bq.order_params.clone());
    let rows = all(&db, &format!("SELECT r.* FROM tbl_records r WHERE {} ORDER BY {} LIMIT {MAX_RECORDS}", bq.where_, bq.order), &ps).await;
    let recs = decorate(&db, Some(&u), &cols, &rows).await;
    let shown: Vec<&Col> = cols.iter().filter(|c| !hidden.contains(&c.id)).collect();
    let mut head: Vec<(String, f64)> = vec![("STT".into(), 8.0)];
    head.extend(shown.iter().map(|c| (c.name.clone(), if c.ty == "longtext" { 50.0 } else { 20.0 })));
    head.push(("Ngày tạo".into(), 18.0));
    let mut out: Vec<Vec<Value>> = Vec::with_capacity(recs.len());
    for rec in &recs {
        let mut line = vec![rec["seq"].clone()];
        for c in &shown {
            let k = key(c.id);
            let v = rec["data"].get(&k);
            let joined = |group: &str, f: &dyn Fn(&Value) -> String| rec[group].get(&k).and_then(|x| x.as_array()).map(|a| a.iter().map(f).collect::<Vec<_>>().join("; ")).unwrap_or_default();
            line.push(match c.ty.as_str() {
                "link" => json!(joined("links", &|l| if l["hidden"].as_bool() == Some(true) { format!("#{}", vi(l, "id")) } else { vs(l, "label") })),
                "file" => json!(joined("files", &|f| vs(f, "original_name"))),
                "number" | "currency" | "formula" => v.filter(|x| x.is_number()).cloned().unwrap_or(Value::Null),
                "date" => v.cloned().unwrap_or(Value::Null),
                _ => json!(text_of(&db, c, v, false).await),
            });
        }
        line.push(rec["created_at"].clone());
        out.push(line);
    }
    let name = vs(&t, "name");
    audit(&db, u.id, "tables.export", "tables_table", Some(id), &format!("Xuất {} bản ghi bảng {name}", recs.len()), None).await;
    let mut base = String::new();
    let mut bad_run = false;
    for c in name.chars() {
        let is_bad = "\\/:*?\"<>|".contains(c);
        if !is_bad { base.push(c) } else if !bad_run { base.push(' ') }
        bad_run = is_bad;
    }
    let mut base: String = base.trim().chars().take(80).collect();
    if base.is_empty() {
        base = "bang-du-lieu".into();
    }
    let xlsx = q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx");
    let (ctype, ext, body) = if xlsx {
        let sheet: String = base.chars().take(31).collect();
        let Ok(bytes) = export_workbook(&sheet, &head, &out) else { return bd("Không tạo được tệp Excel") };
        ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx", bytes)
    } else {
        let mut lines = vec![head.iter().map(|(h, _)| csv_cell(h)).collect::<Vec<_>>().join(",")];
        lines.extend(out.iter().map(|r| r.iter().map(|v| if v.is_null() { String::new() } else { csv_cell(&js_str(v)) }).collect::<Vec<_>>().join(",")));
        ("text/csv; charset=utf-8", "csv", format!("\u{feff}{}", lines.join("\r\n")).into_bytes())
    };
    let disposition = format!("attachment; filename*=UTF-8''{}", encode_component(&format!("{base}.{ext}")));
    Ok(axum::response::IntoResponse::into_response(([(axum::http::header::CONTENT_TYPE, ctype.to_string()), (axum::http::header::CONTENT_DISPOSITION, disposition)], body)))
}

// ── đọc tệp Excel để xem trước khi nhập ───────────────────────────────────────────────────────
/// Mọi sheet → `{name,total,rows}`; bỏ hàng trống và ô trống cuối hàng như bộ đọc của Node.
fn parse_workbook(bytes: Vec<u8>) -> Option<Vec<Value>> {
    use calamine::{Data, Reader, Xlsx};
    let mut wb: Xlsx<_> = calamine::open_workbook_from_rs(std::io::Cursor::new(bytes)).ok()?;
    let mut sheets = vec![];
    for name in wb.sheet_names() {
        let range = wb.worksheet_range(&name).ok()?;
        let lead = range.start().map_or(0, |(_, c)| c as usize);
        let mut rows: Vec<Vec<String>> = vec![];
        for row in range.rows() {
            let mut cells = vec![String::new(); lead];
            cells.extend(row.iter().map(|c| {
                let s = match c {
                    Data::Empty => String::new(),
                    Data::String(s) => s.clone(),
                    Data::Bool(b) => if *b { "1".into() } else { "0".into() },
                    Data::DateTime(d) => d.as_f64().to_string(),
                    other => other.to_string(),
                };
                s.chars().take(20_000).collect::<String>()
            }));
            while cells.last().is_some_and(String::is_empty) {
                cells.pop();
            }
            if !cells.is_empty() {
                rows.push(cells);
            }
        }
        let total = rows.len();
        rows.truncate(MAX_RECORDS as usize + 1);
        sheets.push(json!({ "name": name, "total": total, "rows": rows }));
    }
    Some(sheets)
}
async fn import_parse(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "editor").await?;
    let b64 = b.get("file_b64").and_then(|v| v.as_str()).unwrap_or("");
    if b64.is_empty() {
        return bd("Chưa chọn tệp Excel");
    }
    const BAD: &str = "Không đọc được tệp Excel (.xlsx). Hãy lưu lại tệp dạng .xlsx rồi thử lại";
    let Ok(buf) = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, b64.trim()) else { return bd(BAD) };
    if buf.len() > 3_670_016 {
        return bd("Tệp Excel quá lớn (tối đa 3,5 MB); hãy chia nhỏ hoặc dán dữ liệu");
    }
    match tokio::task::spawn_blocking(move || parse_workbook(buf)).await.ok().flatten() {
        Some(sheets) => ok(json!({ "sheets": sheets })),
        None => bd(BAD),
    }
}

// ── chế độ xem ────────────────────────────────────────────────────────────────────────────────
fn view_specs() -> Vec<F> {
    vec![F { name: "name", label: "Tên chế độ xem", t: T::S(100), required: true }, F { name: "shared", label: "shared", t: T::B, required: false }]
}
fn clean_view_config(cfg: &Value, cols: &[Col]) -> Value {
    let ids: HashSet<i64> = cols.iter().map(|c| c.id).collect();
    let col_ref = |v: &Value| -> Option<String> {
        let s = js_str(v);
        if ["_seq", "_created_at", "_updated_at", "_created_by"].contains(&s.as_str()) {
            return Some(s);
        }
        let n = s.strip_prefix('c').unwrap_or(&s).to_string();
        n.parse::<i64>().ok().filter(|i| ids.contains(i)).map(|i| format!("c{i}"))
    };
    let c = if cfg.is_object() { cfg.clone() } else { json!({}) };
    let filters: Vec<Value> = c.get("filters").and_then(|f| f.as_array()).map(|a| a.iter().take(30).filter_map(|f| {
        let col = col_ref(f.get("col").unwrap_or(&Value::Null))?;
        let mut o = json!({ "col": col, "op": js_str(f.get("op").unwrap_or(&json!(""))).chars().take(20).collect::<String>(),
            "value": f.get("value").map(|v| js_str(v).chars().take(200).collect::<String>()).unwrap_or_default() });
        if let Some(v2) = f.get("value2").filter(|v| !is_empty(Some(v)) && v.as_bool() != Some(false)) {
            o["value2"] = json!(js_str(v2).chars().take(40).collect::<String>());
        }
        Some(o)
    }).collect()).unwrap_or_default();
    let sort: Vec<Value> = c.get("sort").and_then(|f| f.as_array()).map(|a| a.iter().take(3).filter_map(|s| {
        let col = col_ref(s.get("col").unwrap_or(&Value::Null))?;
        Some(json!({ "col": col, "dir": if s.get("dir").and_then(|d| d.as_str()) == Some("desc") { "desc" } else { "asc" } }))
    }).collect()).unwrap_or_default();
    let group = c.get("group_col").filter(|g| !is_empty(Some(g))).and_then(|g| js_str(g).strip_prefix('c').map(String::from).or_else(|| Some(js_str(g))).and_then(|s| s.parse::<i64>().ok())).filter(|i| ids.contains(i));
    let hidden: Vec<i64> = c.get("hidden").and_then(|h| h.as_array()).map(|a| a.iter().filter_map(|x| x.as_f64().or_else(|| js_str(x).trim().parse().ok())).map(|n| n as i64).filter(|i| ids.contains(i)).collect()).unwrap_or_default();
    let size = c.get("size").and_then(|s| s.as_f64().or_else(|| js_str(s).trim().parse().ok())).filter(|n| [20.0, 50.0, 100.0, 200.0].contains(n)).map(|n| n as i64).unwrap_or(50);
    let mode = match c.get("mode").and_then(|m| m.as_str()) {
        Some(m @ ("kanban" | "calendar" | "gallery")) => m,
        _ => "grid",
    };
    let mut out = json!({
        "mode": mode,
        "q": js_str(c.get("q").filter(|q| !is_empty(Some(q))).unwrap_or(&json!(""))).chars().take(200).collect::<String>(),
        "match": if c.get("match").and_then(|m| m.as_str()) == Some("any") { "any" } else { "all" },
        "filters": filters, "sort": sort, "group_col": group, "hidden": hidden, "size": size,
    });
    // Khóa mở rộng chỉ xuất hiện khi dùng tới, để chế độ lưới/kanban giữ nguyên dạng của Node.
    let typed_col = |k: &str, ty: &str| c.get(k).and_then(|v| js_str(v).trim_start_matches('c').parse::<i64>().ok()).filter(|i| cols.iter().any(|x| x.id == *i && x.ty == ty));
    if mode == "calendar" {
        out["date_col"] = json!(typed_col("date_col", "date"));
    }
    if mode == "gallery" {
        out["cover_col"] = json!(typed_col("cover_col", "file"));
    }
    let mut audience: Vec<Value> = vec![];
    for a in c.get("audience").and_then(|a| a.as_array()).into_iter().flatten().take(100) {
        let kind = if a.get("kind").and_then(|k| k.as_str()) == Some("dept") { "dept" } else { "user" };
        if let Some(r) = body_int(a.get("ref_id")).filter(|r| *r > 0) {
            audience.push(json!({ "kind": kind, "ref_id": r }));
        }
    }
    if !audience.is_empty() {
        out["audience"] = Value::Array(audience);
    }
    out
}
/// Chế độ xem dùng chung có `audience` chỉ hiện với người/phòng được chọn, người tạo và người quản lý bảng.
/// Đây là phân quyền HIỂN THỊ chế độ xem, không thu hẹp dữ liệu (quyền dữ liệu vẫn theo vai trò bảng).
fn in_audience(cfg: &Value, uid: i64, depts: &[i64]) -> bool {
    match cfg.get("audience").and_then(|a| a.as_array()).filter(|a| !a.is_empty()) {
        None => true,
        Some(a) => a.iter().any(|x| {
            let r = vi(x, "ref_id");
            if vs(x, "kind") == "dept" { depts.contains(&r) } else { r == uid }
        }),
    }
}
async fn views_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let depts = dept_chain(&db, &u).await;
    let rows = all(&db, "SELECT v.*, u.full_name AS created_by_name FROM tbl_views v LEFT JOIN users u ON u.id = v.created_by WHERE v.table_id = ? AND v.deleted_at IS NULL AND (v.shared = 1 OR v.created_by = ?) ORDER BY v.shared DESC, v.name", &[P::I(id), P::I(u.id)]).await;
    ok(Value::Array(
        rows.into_iter()
            .map(|mut v| {
                v["config"] = parse_json(v.get("config").and_then(|x| x.as_str()), json!({}));
                v["shared"] = json!(vi(&v, "shared") != 0);
                v["mine"] = json!(vi(&v, "created_by") == u.id);
                v
            })
            .filter(|v| role == "manager" || vi(v, "created_by") == u.id || in_audience(&v["config"], u.id, &depts))
            .collect(),
    ))
}
async fn view_create(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let d = collect(&b, &view_specs(), false).map_err(verr)?;
    let cfg = json_field(&b, "config", "Cấu hình")?;
    let Some(cfg) = cfg.filter(|c| !c.is_null()) else { return bd("Cấu hình là bắt buộc") };
    let shared = int_of_v(&d, "shared").flatten().unwrap_or(0);
    if shared == 1 && role != "manager" {
        return fb("Chỉ người quản lý bảng được lưu chế độ xem dùng chung");
    }
    if count(&db, "SELECT COUNT(*) FROM tbl_views WHERE table_id = ? AND deleted_at IS NULL AND created_by = ?", &[P::I(id), P::I(u.id)]).await >= 50 {
        return bd("Tối đa 50 chế độ xem mỗi người");
    }
    let ts = now_ts();
    let cols = columns_of(&db, id).await;
    let vid = insert_id(&db, "INSERT INTO tbl_views (table_id, name, shared, config, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", &[P::I(id), P::S(text_of_v(&d, "name").unwrap_or_default()), P::I(shared), P::S(clean_view_config(&cfg, &cols).to_string()), P::I(u.id), P::S(ts.clone()), P::S(ts)]).await?;
    ok(json!({ "id": vid }))
}
async fn load_view(db: &SqlitePool, u: &platform_core::User, tid: i64, vid: i64, role: &str) -> R<Value> {
    let Some(v) = one(db, "SELECT * FROM tbl_views WHERE id = ? AND table_id = ? AND deleted_at IS NULL", &[P::I(vid), P::I(tid)]).await else { return nf("Không tìm thấy chế độ xem") };
    if vi(&v, "created_by") != u.id && !(vi(&v, "shared") != 0 && role == "manager") {
        return fb("Bạn không sửa được chế độ xem này");
    }
    Ok(v)
}
async fn view_update(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, vid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let v = load_view(&db, &u, id, vid, role).await?;
    let d = collect(&b, &view_specs(), true).map_err(verr)?;
    let cfg = json_field(&b, "config", "Cấu hình")?;
    let shared = int_of_v(&d, "shared");
    if shared == Some(Some(1)) && role != "manager" {
        return fb("Chỉ người quản lý bảng được lưu chế độ xem dùng chung");
    }
    let mut sets = vec![];
    let mut ps = vec![];
    if let Some(n) = text_of_v(&d, "name") {
        sets.push("name = ?");
        ps.push(P::S(n));
    }
    if let Some(s) = shared {
        sets.push("shared = ?");
        ps.push(P::I(s.unwrap_or(0)));
    }
    if let Some(c) = cfg.filter(|c| !c.is_null() && c.as_bool() != Some(false)) {
        sets.push("config = ?");
        ps.push(P::S(clean_view_config(&c, &columns_of(&db, id).await).to_string()));
    }
    sets.push("updated_at = ?");
    ps.push(P::S(now_ts()));
    ps.push(P::I(vi(&v, "id")));
    run(&db, &format!("UPDATE tbl_views SET {} WHERE id = ?", sets.join(", ")), &ps).await?;
    ok(json!({ "ok": true }))
}
async fn view_delete(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, vid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let v = load_view(&db, &u, id, vid, role).await?;
    run(&db, "UPDATE tbl_views SET deleted_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(vi(&v, "id"))]).await?;
    ok(json!({ "ok": true }))
}

// ── biểu mẫu công khai (quản lý) ──────────────────────────────────────────────────────────────
fn form_out(mut f: Value) -> Value {
    f["fields"] = parse_json(f.get("fields").and_then(|x| x.as_str()), json!([]));
    f["enabled"] = json!(vi(&f, "enabled") != 0);
    f["url"] = json!(format!("/form.html?f={}", vs(&f, "token")));
    f
}
fn form_specs() -> Vec<F> {
    vec![
        F { name: "name", label: "Tên biểu mẫu", t: T::S(200), required: true },
        F { name: "intro", label: "Lời giới thiệu", t: T::S(4000), required: false },
        F { name: "thanks", label: "Lời cảm ơn", t: T::S(2000), required: false },
        F { name: "enabled", label: "enabled", t: T::B, required: false },
    ]
}
fn form_fields_in(b: &Value, required: bool) -> R<Option<Vec<Value>>> {
    match b.get("fields") {
        None | Some(Value::Null) => {
            if required {
                return bd("Các trường là bắt buộc");
            }
            Ok(None)
        }
        Some(Value::Array(a)) => Ok(Some(a.clone())),
        Some(_) => bd("Các trường phải là danh sách"),
    }
}
async fn clean_form_fields(db: &SqlitePool, tid: i64, list: &[Value]) -> R<Vec<Value>> {
    let cols = columns_of(db, tid).await;
    let mut out = vec![];
    let mut seen: HashSet<i64> = HashSet::new();
    for f in list.iter().take(60) {
        let Some(col) = body_int(f.get("col_id")).and_then(|i| cols.iter().find(|c| c.id == i)) else { continue };
        if seen.contains(&col.id) {
            continue;
        }
        if !PUBLIC_FORM_TYPES.contains(&col.ty.as_str()) {
            return bd(format!("Cột \"{}\" ({}) không dùng được trong biểu mẫu công khai", col.name, type_label(&col.ty)));
        }
        seen.insert(col.id);
        let lab = f.get("label").filter(|l| !is_empty(Some(l))).map(js_str).unwrap_or_else(|| col.name.clone());
        let lab: String = lab.chars().filter(|c| (*c as u32) > 0x1f && *c as u32 != 0x7f).collect::<String>().trim().chars().take(200).collect();
        let req = f.get("required").map_or(false, |r| r.as_bool() == Some(true) || r.as_i64().map_or(false, |n| n != 0) || r.as_str().map_or(false, |s| !s.is_empty())) || col.required;
        let help = f.get("help").filter(|h| !is_empty(Some(h))).map(|h| js_str(h).chars().filter(|c| !matches!(*c as u32, 0..=8 | 0x0B | 0x0C | 0x0E..=0x1F | 0x7F)).take(500).collect::<String>()).unwrap_or_default();
        out.push(json!({ "col_id": col.id, "label": if lab.is_empty() { col.name.clone() } else { lab }, "required": req, "help": help }));
    }
    if out.is_empty() {
        return bd("Biểu mẫu cần ít nhất một trường");
    }
    let missing: Vec<&str> = cols.iter().filter(|c| c.required && c.ty != "formula" && !seen.contains(&c.id)).map(|c| c.name.as_str()).collect();
    if !missing.is_empty() {
        return bd(format!("Biểu mẫu phải có các cột bắt buộc của bảng: {}", missing.join(", ")));
    }
    Ok(out)
}
async fn load_form_mgr(db: &SqlitePool, u: &platform_core::User, id: i64) -> R<Value> {
    let (t, _) = load_table(db, u, id, "manager").await?;
    if !u.can(PERM_FORMS) {
        return fb("Bạn chưa được cấp quyền tạo biểu mẫu công khai");
    }
    Ok(t)
}
async fn forms_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    load_table(&db, &u, id, "manager").await?;
    ok(Value::Array(all(&db, "SELECT * FROM tbl_forms WHERE table_id = ? AND deleted_at IS NULL ORDER BY id DESC", &[P::I(id)]).await.into_iter().map(form_out).collect()))
}
async fn form_create(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load_form_mgr(&db, &u, id).await?;
    let d = collect(&b, &form_specs(), false).map_err(verr)?;
    let list = form_fields_in(&b, true)?.unwrap_or_default();
    let fields = clean_form_fields(&db, id, &list).await?;
    if count(&db, "SELECT COUNT(*) FROM tbl_forms WHERE table_id = ? AND deleted_at IS NULL", &[P::I(id)]).await >= 20 {
        return bd("Mỗi bảng tối đa 20 biểu mẫu");
    }
    let ts = now_ts();
    let name = text_of_v(&d, "name").unwrap_or_default();
    let enabled = if int_of_v(&d, "enabled") == Some(Some(0)) && b.get("enabled").and_then(|e| e.as_i64()) == Some(0) { 0 } else { 1 };
    let fid = insert_id(
        &db,
        "INSERT INTO tbl_forms (table_id, token, name, intro, thanks, fields, enabled, submissions, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
        &[P::I(id), P::S(rand_token()), P::S(name.clone()), ps_(text_of_v(&d, "intro").filter(|s| !s.is_empty()).as_deref()), ps_(text_of_v(&d, "thanks").filter(|s| !s.is_empty()).as_deref()), P::S(Value::Array(fields).to_string()), P::I(enabled), P::I(u.id), P::S(ts.clone()), P::S(ts)],
    )
    .await?;
    audit(&db, u.id, "tables.form.create", "tables_table", Some(id), &format!("Tạo biểu mẫu công khai \"{name}\" cho bảng {}", vs(&t, "name")), None).await;
    let f = one(&db, "SELECT * FROM tbl_forms WHERE id = ?", &[P::I(fid)]).await.map(form_out);
    ok(json!({ "id": fid, "form": f }))
}
async fn load_form(db: &SqlitePool, tid: i64, fid: i64) -> R<Value> {
    match one(db, "SELECT * FROM tbl_forms WHERE id = ? AND table_id = ? AND deleted_at IS NULL", &[P::I(fid), P::I(tid)]).await {
        Some(f) => Ok(f),
        None => nf("Không tìm thấy biểu mẫu"),
    }
}
async fn form_update(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, fid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let t = load_form_mgr(&db, &u, id).await?;
    let f = load_form(&db, id, fid).await?;
    let d = collect(&b, &form_specs(), true).map_err(verr)?;
    let fields = form_fields_in(&b, false)?;
    let mut sets = vec![];
    let mut ps = vec![];
    for (k, v) in &d {
        sets.push(format!("{k} = ?"));
        ps.push(v_p(v));
    }
    sets.push("updated_at = ?".into());
    ps.push(P::S(now_ts()));
    if let Some(list) = fields {
        let cleaned = clean_form_fields(&db, id, &list).await?;
        sets.push("fields = ?".into());
        ps.push(P::S(Value::Array(cleaned).to_string()));
    }
    ps.push(P::I(fid));
    run(&db, &format!("UPDATE tbl_forms SET {} WHERE id = ?", sets.join(", ")), &ps).await?;
    let en = match int_of_v(&d, "enabled") {
        Some(Some(1)) => " (mở)",
        Some(_) => " (đóng)",
        None => "",
    };
    audit(&db, u.id, "tables.form.update", "tables_table", Some(id), &format!("Sửa biểu mẫu công khai \"{}\"{en}", text_of_v(&d, "name").unwrap_or_else(|| vs(&f, "name"))), None).await;
    let _ = t;
    let nf_ = one(&db, "SELECT * FROM tbl_forms WHERE id = ?", &[P::I(fid)]).await.map(form_out);
    ok(json!({ "ok": true, "form": nf_ }))
}
async fn form_token(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, fid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    load_form_mgr(&db, &u, id).await?;
    let f = load_form(&db, id, fid).await?;
    run(&db, "UPDATE tbl_forms SET token = ?, updated_at = ? WHERE id = ?", &[P::S(rand_token()), P::S(now_ts()), P::I(fid)]).await?;
    audit(&db, u.id, "tables.form.token", "tables_table", Some(id), &format!("Đổi đường dẫn biểu mẫu \"{}\" (đường dẫn cũ hết hiệu lực)", vs(&f, "name")), None).await;
    let nf_ = one(&db, "SELECT * FROM tbl_forms WHERE id = ?", &[P::I(fid)]).await.map(form_out);
    ok(json!({ "ok": true, "form": nf_ }))
}
async fn form_delete(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, fid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    let f = load_form(&db, id, fid).await?;
    run(&db, "UPDATE tbl_forms SET deleted_at = ?, enabled = 0 WHERE id = ?", &[P::S(now_ts()), P::I(fid)]).await?;
    audit(&db, u.id, "tables.form.delete", "tables_table", Some(id), &format!("Xóa biểu mẫu công khai \"{}\"", vs(&f, "name")), None).await;
    ok(json!({ "ok": true }))
}
