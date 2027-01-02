//! tables — routes `/api/tables/*` (bảng, thành viên, cột, bản ghi, nhập, chế độ xem, biểu mẫu công khai).
//! Biểu mẫu công khai (`GET`/`POST /api/public/tables/forms/{token}`) đã port native (WAVE 8.4 Phase C) —
//! đọc trực tiếp `settings` từ SQLite dùng chung (public_forms_enabled, form_secret, giới hạn tần suất, org.name),
//! không phụ thuộc bộ nhớ đệm settings của Node; xử lý multipart thủ công (axum chưa bật feature `multipart`).
//! `PUT /api/tables/settings` ghi ở Rust rồi báo Node bỏ đệm. Còn ở Node: trang tĩnh `/form.html`.
//! Mở rộng so với Node: chế độ xem lịch/thư viện ảnh và giới hạn người thấy chế độ xem dùng chung.

use crate::assets_http::{collect, verr, F, T, V};
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::tables_calc as C;
use crate::tables_formula as FM;
use crate::tables_svc::*;
use crate::tables_svc::rows;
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

/// Quyền của phân hệ (khớp `permissions` + `roleDefaults` của `server/modules/tables/index.js`). Vai trò
/// chỉ được cấp khi quyền LẦN ĐẦU xuất hiện, để quyền quản trị đã gỡ không tự quay lại.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    use crate::tables_svc::PERM_MANAGE_ALL;
    for (code, name, roles) in [
        (PERM_CREATE, "Tạo bảng dữ liệu mới", &["director", "manager", "hr", "clerk", "staff"][..]),
        (PERM_FORMS, "Tạo biểu mẫu công khai thu thập dữ liệu vào bảng (khi quản trị đã bật chức năng)", &["director", "manager", "clerk"]),
        (PERM_MANAGE_ALL, "Quản lý toàn bộ bảng dữ liệu của cơ quan (xem, sửa cấu trúc, phân quyền mọi bảng)", &[]),
    ] {
        let moi = sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'tables', ?)")
            .bind(code)
            .bind(name)
            .execute(db)
            .await?
            .rows_affected();
        for role in roles.iter().filter(|_| moi == 1) {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?")
                .bind(code)
                .bind(role)
                .execute(db)
                .await?;
        }
    }
    Ok(())
}

pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    Router::new()
        .route("/api/tables/meta", get(meta))
        .route("/api/tables/settings", get(settings_get).put(settings_put))
        .route("/api/tables", get(tables_list).post(table_create))
        .route("/api/tables/{id}", get(table_get).put(table_update).delete(table_delete))
        .route("/api/tables/{id}/members", get(members_get).put(members_put))
        .route("/api/tables/{id}/row-rules", get(row_rules_get).put(row_rules_put))
        .route("/api/tables/{id}/columns", post(col_create))
        .route("/api/tables/{id}/columns/reorder", post(col_reorder))
        .route("/api/tables/{id}/columns/{cid}", put(col_update).delete(col_delete))
        .route("/api/tables/{id}/formula/check", post(formula_check))
        .route("/api/tables/{id}/options", get(options_get))
        .route("/api/tables/{id}/summary", get(summary_get))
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
        // Dòng 541 — chế độ xem được chia sẻ CHO TÔI (kể cả bảng tôi không có vai trò nào): chỉ đọc
        // Dòng 627 — chế độ xem lịch hỏi theo KHOẢNG ngày (giao nhau), không chỉ theo một cột ngày
        .route("/api/tables/{id}/calendar", get(calendar_range))
        .route("/api/tables/shared", get(shared_list))
        .route("/api/tables/shared/{vid}", get(shared_meta))
        .route("/api/tables/shared/{vid}/records", get(shared_records))
        .route("/api/tables/{id}/views/{vid}", put(view_update).delete(view_delete))
        // Dòng 541 — chia sẻ chế độ xem chỉ đọc (người quản lý bảng chỉ định người nhận)
        .route("/api/tables/{id}/views/{vid}/shares", get(shares_list).post(share_add))
        .route("/api/tables/{id}/views/{vid}/shares/{sid}", delete(share_revoke))
        .route("/api/tables/{id}/forms", get(forms_list).post(form_create))
        .route("/api/tables/{id}/forms/{fid}", put(form_update).delete(form_delete))
        .route("/api/tables/{id}/forms/{fid}/token", post(form_token))
        // Biểu mẫu công khai (không đăng nhập) — khớp Node `/api/public/tables/forms/:token`.
        .route(
            "/api/public/tables/forms/{token}",
            get(public_form_get).post(public_form_post).layer(axum::extract::DefaultBodyLimit::max(PF_MAX_FILE * PF_MAX_FILES_TOTAL + 2 * 1024 * 1024)),
        )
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

pub(crate) async fn load_table(db: &SqlitePool, u: &platform_core::User, id: i64, need: &str) -> R<(Value, &'static str)> {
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

/// Ghi cấu hình biểu mẫu công khai, khớp `r.put('/settings')` của Node: quyền cấu hình hệ thống, đúng ba khoá.
/// Ghi xong báo Node bỏ đệm.
async fn settings_put(State(st): State<crate::AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !u.can(SETTINGS_PERM) {
        return fb("Chỉ quản trị hệ thống (quyền cấu hình hệ thống) được thay đổi");
    }
    crate::admin::settings_body(&b, &["public_forms_enabled", "public_rate_ip", "public_rate_form_day"], &[])?;
    let specs = [
        F { name: "public_forms_enabled", label: "public_forms_enabled", t: T::B, required: false },
        F { name: "public_rate_ip", label: "Số lần gửi mỗi 10 phút", t: T::I(1, 100), required: false },
        F { name: "public_rate_form_day", label: "Số phản hồi tối đa mỗi ngày", t: T::I(10, 20000), required: false },
    ];
    let mut logged = Map::new();
    let mut items = Vec::new();
    for (k, v) in collect(&b, &specs, true).map_err(verr)? {
        let v = match v {
            V::Int(i) => json!(i),
            _ => Value::Null,
        };
        logged.insert(k.to_string(), v.clone());
        items.push(match k {
            "public_forms_enabled" => ("tables.public_forms_enabled", Value::Bool(v == json!(1))),
            "public_rate_ip" => ("tables.public_rate_ip", v),
            _ => ("tables.public_rate_form_day", v),
        });
    }
    crate::admin::save_settings(&st.pg, &st.events, u.id, &items).await?;
    let on = public_enabled(&st.pg).await;
    let summary = format!("Cấu hình biểu mẫu công khai: {}", if on { "bật" } else { "tắt" });
    crate::admin::audit(&st.pg, u.id, "tables.settings", "settings", None, &summary, Some(&Value::Object(logged))).await;
    ok(json!({ "ok": true, "public_forms_enabled": on }))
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
        if let Some(role) = role {
            let scope = rows::scope(&db, &u, vi(&t, "id"), role, "r").await;
            if scope.is_some() {
                t["record_count"] = json!(scoped_count(&db, vi(&t, "id"), false, &scope).await);
            }
        }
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
    audit(&db, u.id, "tables.create", "tables_table", Some(id), &format!("Tạo bảng dữ liệu #{id}"), None).await;
    st.events.emit("tables.table.created", json!({ "id": id, "type": "tables.table", "title": name, "actor_id": u.id }));
    ok(json!({ "id": id }))
}
async fn table_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let (t, role) = load_table(&db, &u, id, "viewer").await?;
    let cols = columns_of(&db, id).await;
    let mut out = t.clone();
    out["my_role"] = json!(role);
    out["owner_name"] = json!(user_name(&db, t.get("owner_id").and_then(|x| x.as_i64())).await);
    let scope = rows::scope(&db, &u, id, role, "r").await;
    out["record_count"] = json!(scoped_count(&db, id, false, &scope).await);
    out["trash_count"] = json!(scoped_count(&db, id, true, &scope).await);
    if scope.is_some() {
        out["row_restricted"] = json!(true);
    }
    let (hidden, readonly) = C::restricted(&cols, role);
    let mut columns = cols_out(&db, &cols).await;
    // Cột Tra cứu/Tổng hợp: báo kiểu giá trị để giao diện lọc, định dạng đúng.
    let mut resolved = cols.clone();
    resolved.retain(|c| !hidden.contains(&c.id));
    C::resolve(&db, Some(&u), &mut resolved).await;
    for c in resolved.iter().filter(|c| C::is_virtual(&c.ty)) {
        let Some(out_col) = columns.iter_mut().find(|x| vi(x, "id") == c.id) else { continue };
        match &c.calc {
            Some(calc) => {
                let lookup_target = calc.target.as_ref().filter(|_| c.ty == "lookup");
                out_col["value_type"] = json!(lookup_target.map_or(C::result_type(calc), |t| t.ty.as_str()));
                out_col["value_options"] = lookup_target.map_or_else(|| out_col["options"].clone(), |t| Value::Object(t.options.clone()));
            }
            None => out_col["no_access"] = json!(true),
        }
    }
    columns.retain(|c| !hidden.contains(&vi(c, "id")));
    for c in &mut columns {
        if readonly.contains(&vi(c, "id")) {
            c["readonly"] = json!(true);
        }
    }
    out["columns"] = Value::Array(columns);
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
    // Nhật ký chỉ ghi loại thao tác + id và TÊN TRƯỜNG đã sửa (không ghi tên bảng, mô tả).
    let mut fields: Vec<String> = d.iter().map(|(k, _)| k.to_string()).collect();
    fields.sort();
    audit(&db, u.id, "tables.update", "tables_table", Some(id), &format!("Sửa thông tin bảng #{id}"), Some(&json!({ "fields": fields }))).await;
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
    audit(&db, u.id, "tables.delete", "tables_table", Some(id), &format!("Xóa bảng dữ liệu #{id}"), None).await;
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
    audit(&db, u.id, "tables.members", "tables_table", Some(id), &format!("Cập nhật phân quyền bảng #{id}"), Some(&data)).await;
    let fresh = get_table(&db, id).await;
    let my = match &fresh {
        Some(f) => role_of(&db, &u, f).await,
        None => None,
    };
    ok(json!({ "ok": true, "my_role": my }))
}

// ── luật xem dòng ─────────────────────────────────────────────────────────────────────────────
/// Số bản ghi (còn sống hoặc trong thùng rác) mà người xem được thấy.
async fn scoped_count(db: &SqlitePool, tid: i64, trash: bool, scope: &Option<String>) -> i64 {
    let deleted = if trash { "IS NOT NULL" } else { "IS NULL" };
    count(db, &format!("SELECT COUNT(*) FROM tbl_records r WHERE r.table_id = ? AND r.deleted_at {deleted}{}", rows::and(scope)), &[P::I(tid)]).await
}
/// Bản ghi ngoài phạm vi trả đúng như bản ghi không tồn tại.
async fn must_see(db: &SqlitePool, rid: i64, scope: &Option<String>) -> R<()> {
    if rows::record_in(db, rid, scope).await {
        Ok(())
    } else {
        nf("Không tìm thấy bản ghi")
    }
}
const OUT_OF_SCOPE: &str = "Bản ghi sau khi lưu phải nằm trong phạm vi bạn được xem";
async fn row_rules_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    load_table(&db, &u, id, "manager").await?;
    ok(json!({ "rules": rows::load(&db, id).await? }))
}
async fn row_rules_put(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    let rules = rows::normalize(b.get("rules").unwrap_or(&Value::Null), &columns_of(&db, id).await)?;
    if rules.is_empty() {
        run(&db, "DELETE FROM tbl_row_rules WHERE table_id = ?", &[P::I(id)]).await?;
    } else {
        run(
            &db,
            "INSERT INTO tbl_row_rules (table_id, rules, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(table_id) DO UPDATE SET rules = excluded.rules, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
            &[P::I(id), P::S(Value::Array(rules.clone()).to_string()), P::I(u.id), P::S(now_ts())],
        )
        .await?;
    }
    audit(&db, u.id, "tables.row_rules", "tables_table", Some(id), &format!("Cập nhật luật xem dòng bảng #{id}: {} luật", rules.len()), None).await;
    ok(json!({ "ok": true, "rules": rules }))
}

// ── cột ───────────────────────────────────────────────────────────────────────────────────────
fn col_specs() -> Vec<F> {
    vec![
        F { name: "name", label: "Tên cột", t: T::S(100), required: true },
        F { name: "type", label: "Kiểu cột", t: T::E(&["text", "longtext", "number", "currency", "date", "select", "multiselect", "checkbox", "user", "file", "formula", "link", "lookup", "rollup"]), required: true },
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
    load_table(&db, &u, id, "manager").await?;
    let d = collect(&b, &col_specs(), false).map_err(verr)?;
    let opts = json_field(&b, "options", "options")?;
    let name = text_of_v(&d, "name").unwrap_or_default();
    let ty = text_of_v(&d, "type").unwrap_or_default();
    let cols = columns_of(&db, id).await;
    if cols.len() >= MAX_COLUMNS {
        return bd(format!("Mỗi bảng tối đa {MAX_COLUMNS} cột"));
    }
    assert_name(&cols, &name, None)?;
    let mut options = norm_options(&db, &u, &cols, &ty, &opts.clone().unwrap_or(json!({})), None, None).await?;
    if let Some(acl) = opts.as_ref().and_then(|o| o.get("acl")).and_then(C::norm_acl) {
        options["acl"] = acl;
    }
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
    audit(&db, u.id, "tables.column.create", "tables_table", Some(id), &format!("Thêm cột #{cid} ({}) vào bảng #{id}", type_label(&ty)), None).await;
    ok(json!({ "id": cid }))
}
fn convertible(t: &str) -> bool {
    ["text", "longtext", "number", "currency", "date", "select", "multiselect", "checkbox", "user"].contains(&t)
}
async fn col_update(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, cid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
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
    if new_type != col.ty && rows::uses_column(&db, id, col.id).await {
        return bd("Cột đang được dùng trong luật xem dòng; hãy sửa luật trước");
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
    let mut options = norm_options(&db, &u, &cols, &new_type, &raw_opts, Some(col.id), Some(&col)).await?;
    // Không gửi `acl` = giữ nguyên quyền cột đang có.
    let acl = raw_opts.get("acl").cloned().or_else(|| col.options.get("acl").cloned());
    if let Some(acl) = acl.as_ref().and_then(C::norm_acl).filter(|_| !col.is_primary) {
        options["acl"] = acl;
    }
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
    audit(&db, u.id, "tables.column.update", "tables_table", Some(id), &format!("Sửa cột #{} của bảng #{id}", col.id), Some(&json!({ "type": new_type }))).await;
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
            let mut o = Opts { lenient: true, add_choice: None, users: None, link_scope: None, keep: HashSet::new() };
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
    load_table(&db, &u, id, "manager").await?;
    let cols = columns_of(&db, id).await;
    let Some(col) = cols.iter().find(|c| c.id == cid).cloned() else { return nf("Không tìm thấy cột") };
    if col.is_primary {
        return bd("Không xóa được cột \"Tên\" (cột chính của bảng)");
    }
    let users: Vec<&str> = cols.iter().filter(|c| c.ty == "formula" && c.refs().contains(&col.id)).map(|c| c.name.as_str()).collect();
    if !users.is_empty() {
        return bd(format!("Cột đang được dùng trong công thức: {}", users.join(", ")));
    }
    let calc_users: Vec<&str> = cols.iter().filter(|c| C::is_virtual(&c.ty) && c.opt_i("link_col") == Some(col.id)).map(|c| c.name.as_str()).collect();
    if !calc_users.is_empty() {
        return bd(format!("Cột đang được dùng bởi cột Tra cứu/Tổng hợp: {}", calc_users.join(", ")));
    }
    if rows::uses_column(&db, id, col.id).await {
        return bd("Cột đang được dùng trong luật xem dòng; hãy sửa luật trước");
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
    audit(&db, u.id, "tables.column.delete", "tables_table", Some(id), &format!("Xóa cột #{} của bảng #{id}", col.id), None).await;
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
                    tmp.push(Col { id: -1, name: "__thu".into(), ty: "formula".into(), required: false, is_primary: false, hidden: false, description: None, width: None, options: opts, calc: None });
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
    let Some(role) = role_of(&db, &u, &t).await else { return fb("Bạn không có quyền xem bảng dữ liệu này") };
    let scope = rows::scope(&db, &u, id, role, "r").await;
    ok(Value::Array(options(&db, id, q.get("q").map(|s| s.as_str()).unwrap_or(""), to_int(q.get("limit")).filter(|l| *l != 0).unwrap_or(50), &scope).await))
}
async fn records_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let (cols, secret) = readable_cols(&db, &u, id, role).await;
    let (qs, filters, sort, any) = read_query(&q)?;
    let (page, size, offset) = paging(&q, 50, 1000);
    // Ô tìm không so khớp trên nhãn bản ghi nguồn của cột liên kết mà người xem không xem được bảng nguồn.
    let mut hidden_links = if qs.trim().is_empty() { HashSet::new() } else { hidden_link_ids(&db, Some(&u), &cols).await };
    if !qs.trim().is_empty() {
        hidden_links.extend(secret.iter().copied());
    }
    let mut bq = build_query(id, &cols, u.id, &qs, &filters, any, &sort, q.get("trash").map(|s| s.as_str()) == Some("1"), &hidden_links)?;
    bq.where_.push_str(&rows::and(&rows::scope(&db, &u, id, role, "r").await));
    let total = count(&db, &format!("SELECT COUNT(*) FROM tbl_records r WHERE {}", bq.where_), &bq.params).await;
    let mut ps = bq.params.clone();
    ps.extend(bq.order_params.clone());
    ps.push(P::I(size));
    ps.push(P::I(offset));
    let rows = all(&db, &format!("SELECT r.* FROM tbl_records r WHERE {} ORDER BY {} LIMIT ? OFFSET ?", bq.where_, bq.order), &ps).await;
    let mut records = decorate(&db, Some(&u), &cols, &rows).await;
    C::strip_hidden(&mut records, &secret);
    ok(json!({ "total": total, "page": page, "size": size, "records": records }))
}
/// Cột người dùng được đọc (đã gắn phần tính Tra cứu/Tổng hợp) và id các cột bị ẩn với vai trò đó.
/// Một con số tổng hợp của Bảng dữ liệu, tính **theo quyền của người được ghi trong cấu hình**
/// chứ không phải người đang xem. Phân hệ khác (Mục tiêu) gọi vào đây để lấy số, nên tuyệt đối
/// không được để lọt dữ liệu của bảng mà người đó không có quyền xem.
///
/// `field` nhận `count` (đếm dòng) hoặc `c<mã cột>:<sum|avg|min|max|count>`.
pub(crate) async fn aggregate_for(db: &SqlitePool, u: &platform_core::User, tid: i64, field: &str) -> Result<f64, String> {
    let Ok((_t, role)) = load_table(db, u, tid, "viewer").await else {
        return Err("Người được chỉ định không còn quyền xem bảng dữ liệu này".into());
    };
    let (cols, _secret) = readable_cols(db, u, tid, role).await;
    let mut where_ = "r.table_id = ? AND r.deleted_at IS NULL".to_string();
    let params = vec![P::I(tid)];
    if let Some(sc) = rows::scope(db, u, tid, role, "r").await {
        where_.push_str(&format!(" AND ({sc})"));
    }
    let field = field.trim();
    if field == "count" {
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM tbl_records r WHERE {where_}")))
            .bind(tid)
            .fetch_one(db)
            .await
            .map_err(|e| format!("Không đếm được số dòng: {e}"))?;
        return Ok(n as f64);
    }
    let fields = C::parse_fields(field, &cols);
    let Some((col, agg)) = fields.first() else {
        return Err("Cột tổng hợp không còn, đã đổi kiểu, hoặc người được chỉ định không được xem cột đó".into());
    };
    let vals = C::summarize(db, &[(*col, *agg)], &where_, &params).await;
    // `summarize` trả {"<cột>": {"agg": .., "value": ..}}; ô rỗng (chưa có dòng nào) thì value = null,
    // tính là 0. Nhưng KHÔNG có khóa nào thì là lỗi thật, đừng lặng lẽ trả 0.
    let Some(o) = vals.values().next() else {
        return Err("Không tính được số từ cột này".into());
    };
    Ok(o.get("value").and_then(Value::as_f64).unwrap_or(0.0))
}

pub(crate) async fn readable_cols(db: &SqlitePool, u: &platform_core::User, tid: i64, role: &str) -> (Vec<Col>, HashSet<i64>) {
    let mut cols = columns_of(db, tid).await;
    let (hidden, _) = C::restricted(&cols, role);
    cols.retain(|c| !hidden.contains(&c.id));
    C::resolve(db, Some(u), &mut cols).await;
    (cols, hidden)
}
/// Chặn ghi vào cột bị ẩn hoặc chỉ đọc; trả tập cột đó để bỏ qua kiểm "bắt buộc".
fn guard_cols(cols: &[Col], role: &str, input: &Value) -> R<(HashSet<i64>, HashSet<i64>)> {
    let (hidden, readonly) = C::restricted(cols, role);
    let locked: HashSet<i64> = hidden.union(&readonly).copied().collect();
    if let Some(m) = input.as_object() {
        if m.keys().any(|k| k.trim_start_matches('c').parse::<i64>().is_ok_and(|id| locked.contains(&id))) {
            return fb("Bạn không được sửa một số cột của bảng này");
        }
    }
    Ok((hidden, locked))
}
async fn summary_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let (cols, secret) = readable_cols(&db, &u, id, role).await;
    let (qs, filters, _, any) = read_query(&q)?;
    let mut hidden_links = if qs.trim().is_empty() { HashSet::new() } else { hidden_link_ids(&db, Some(&u), &cols).await };
    if !qs.trim().is_empty() {
        hidden_links.extend(secret.iter().copied());
    }
    let mut bq = build_query(id, &cols, u.id, &qs, &filters, any, &[], false, &hidden_links)?;
    bq.where_.push_str(&rows::and(&rows::scope(&db, &u, id, role, "r").await));
    let total = count(&db, &format!("SELECT COUNT(*) FROM tbl_records r WHERE {}", bq.where_), &bq.params).await;
    let fields = C::parse_fields(q.get("fields").map(String::as_str).unwrap_or(""), &cols);
    let values = C::summarize(&db, &fields, &bq.where_, &bq.params).await;
    let mut out = json!({ "total": total, "values": values });
    let group = q.get("group").and_then(|g| g.trim_start_matches('c').parse::<i64>().ok()).and_then(|g| cols.iter().find(|c| c.id == g));
    if let Some(col) = group {
        let mut groups = C::group_counts(&db, col, &bq.where_, &bq.params).await;
        // Nhãn nhóm theo đúng cách hiện ở ô (người dùng, liên kết).
        let labelled = col.ty == "user" || (col.ty == "link" && !hidden_link_ids(&db, Some(&u), std::slice::from_ref(col)).await.contains(&col.id));
        for g in &mut groups {
            if labelled && !g["value"].is_null() {
                let raw = g["value"].as_str().and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or_else(|| g["value"].clone());
                g["label"] = json!(text_of(&db, col, Some(&raw), false).await);
            }
        }
        out["groups"] = Value::Array(groups);
    }
    ok(out)
}
async fn record_create(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, role) = load_table(&db, &u, id, "editor").await?;
    let mut cols = columns_of(&db, id).await;
    assert_capacity(&db, id, 1).await?;
    let input = b.get("data").cloned().filter(|d| !d.is_null() && d.as_bool() != Some(false)).unwrap_or(json!({}));
    let (secret, locked) = guard_cols(&cols, role, &input)?;
    let data = prepare(&db, Some(&u), &cols, &input, PrepOpts { current: None, partial: false, lenient: false, skip_required: Some(&locked) }, None, None).await?;
    if !rows::data_in(&db, &data, Some(u.id), &rows::scope(&db, &u, id, role, "r").await).await {
        return fb(OUT_OF_SCOPE);
    }
    let rid = insert_record(&db, Some(&u), id, &cols, &data, "app", None, None).await?;
    let rec = get_record_row(&db, id, rid).await.unwrap_or(Value::Null);
    audit(&db, u.id, "tables.record.create", "tables_record", Some(rid), &format!("Thêm bản ghi #{rid} vào bảng #{id}"), None).await;
    st.events.emit("tables.record.created", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": vs(&rec, "label"), "actor_id": u.id, "source": "app" }));
    C::resolve(&db, Some(&u), &mut cols).await;
    let mut dec = decorate(&db, Some(&u), &cols, &[rec]).await;
    C::strip_hidden(&mut dec, &secret);
    ok(json!({ "id": rid, "record": dec.into_iter().next() }))
}
async fn records_bulk_delete(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, role) = load_table(&db, &u, id, "editor").await?;
    let scope = rows::scope(&db, &u, id, role, "r").await;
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
        if !rows::record_in(&db, rid, &scope).await {
            continue;
        }
        let ch = run(&db, "UPDATE tbl_records SET deleted_at = ?, deleted_by = ? WHERE id = ? AND table_id = ? AND deleted_at IS NULL", &[P::S(ts.clone()), P::I(u.id), P::I(rid), P::I(id)]).await?;
        if ch > 0 {
            n += 1;
            hist(&db, rid, id, Some(u.id), "delete", None, None, &ts).await;
            st.events.emit("tables.record.deleted", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": "", "actor_id": u.id }));
        }
    }
    audit(&db, u.id, "tables.record.bulk_delete", "tables_table", Some(id), &format!("Chuyển {n} bản ghi của bảng #{id} vào thùng rác"), None).await;
    ok(json!({ "ok": true, "deleted": n }))
}
async fn record_get(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>) -> Out {
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let (cols, secret) = readable_cols(&db, &u, id, role).await;
    let Some(rec) = get_record_row(&db, id, rid).await else { return nf("Không tìm thấy bản ghi") };
    must_see(&db, rid, &rows::scope(&db, &u, id, role, "r").await).await?;
    let mut dec = decorate(&db, Some(&u), &cols, &[rec.clone()]).await;
    C::strip_hidden(&mut dec, &secret);
    let mut out = dec.into_iter().next().unwrap_or(Value::Null);
    let hs = all(&db, "SELECT h.*, u.full_name AS user_name FROM tbl_record_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.record_id = ? ORDER BY h.id DESC LIMIT 200", &[P::I(rid)]).await;
    // Nhãn bản ghi nguồn trong lịch sử của cột liên kết bị che khi người xem không xem được bảng nguồn.
    let hidden_links = hidden_history_links(&db, Some(&u), id).await;
    let (past_hidden, _) = C::restricted(&all_columns_of(&db, id).await, role);
    out["history"] = Value::Array(
        hs.into_iter()
            .map(|mut h| {
                let mut c = parse_json(h.get("changes").and_then(|x| x.as_str()), Value::Null);
                mask_history_changes(&mut c, &hidden_links);
                if let Some(list) = c.as_array_mut() {
                    list.retain(|ch| !ch.get("c").and_then(|x| x.as_i64()).is_some_and(|x| secret.contains(&x) || past_hidden.contains(&x)));
                }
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
    let (t, role) = load_table(&db, &u, id, "editor").await?;
    let mut cols = columns_of(&db, id).await;
    let rec = load_record(&db, id, rid, false).await?;
    let scope = rows::scope(&db, &u, id, role, "r").await;
    must_see(&db, rid, &scope).await?;
    let input = b.get("data").cloned().filter(|d| !d.is_null() && d.as_bool() != Some(false)).unwrap_or(json!({}));
    let (secret, locked) = guard_cols(&cols, role, &input)?;
    let data = prepare(&db, Some(&u), &cols, &input, PrepOpts { current: Some(&rec), partial: true, lenient: false, skip_required: Some(&locked) }, None, None).await?;
    if !rows::data_in(&db, &data, rec.get("created_by").and_then(|x| x.as_i64()), &scope).await {
        return fb(OUT_OF_SCOPE);
    }
    let changes = update_record(&db, Some(&u), id, &cols, &rec, &data).await?;
    let after = get_record_row(&db, id, rid).await.unwrap_or(Value::Null);
    if !changes.is_empty() {
        // Nhật ký chỉ ghi id cột đã đổi (không ghi tên cột, nhãn bản ghi).
        let col_ids: Vec<Value> = changes.iter().map(|c| c["c"].clone()).collect();
        audit(&db, u.id, "tables.record.update", "tables_record", Some(rid), &format!("Sửa bản ghi #{rid} của bảng #{id}"), Some(&json!({ "cols": col_ids }))).await;
        st.events.emit("tables.record.updated", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": vs(&after, "label"), "actor_id": u.id }));
    }
    C::resolve(&db, Some(&u), &mut cols).await;
    let mut dec = decorate(&db, Some(&u), &cols, &[after]).await;
    C::strip_hidden(&mut dec, &secret);
    ok(json!({ "ok": true, "changed": changes.len(), "record": dec.into_iter().next() }))
}
async fn record_delete(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (t, role) = load_table(&db, &u, id, "editor").await?;
    let rec = load_record(&db, id, rid, false).await?;
    must_see(&db, rid, &rows::scope(&db, &u, id, role, "r").await).await?;
    let ts = now_ts();
    run(&db, "UPDATE tbl_records SET deleted_at = ?, deleted_by = ? WHERE id = ?", &[P::S(ts.clone()), P::I(u.id), P::I(rid)]).await?;
    hist(&db, rid, id, Some(u.id), "delete", None, None, &ts).await;
    audit(&db, u.id, "tables.record.delete", "tables_record", Some(rid), &format!("Chuyển bản ghi #{rid} của bảng #{id} vào thùng rác"), None).await;
    st.events.emit("tables.record.deleted", json!({ "id": rid, "type": "tables.record", "table_id": id, "table_name": vs(&t, "name"), "title": vs(&rec, "label"), "actor_id": u.id }));
    ok(json!({ "ok": true }))
}
async fn record_restore(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, rid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (_, role) = load_table(&db, &u, id, "editor").await?;
    load_record(&db, id, rid, true).await?;
    must_see(&db, rid, &rows::scope(&db, &u, id, role, "r").await).await?;
    assert_capacity(&db, id, 1).await?;
    let ts = now_ts();
    run(&db, "UPDATE tbl_records SET deleted_at = NULL, deleted_by = NULL, updated_at = ? WHERE id = ?", &[P::S(ts.clone()), P::I(rid)]).await?;
    hist(&db, rid, id, Some(u.id), "restore", None, None, &ts).await;
    audit(&db, u.id, "tables.record.restore", "tables_record", Some(rid), &format!("Khôi phục bản ghi #{rid} của bảng #{id}"), None).await;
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
    load_table(&db, &u, id, "manager").await?;
    load_record(&db, id, rid, true).await?;
    purge(&db, u.id, rid).await;
    audit(&db, u.id, "tables.record.purge", "tables_table", Some(id), &format!("Xóa vĩnh viễn bản ghi #{rid} của bảng #{id}"), None).await;
    ok(json!({ "ok": true }))
}
async fn trash_empty(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    let rows = all(&db, "SELECT id FROM tbl_records WHERE table_id = ? AND deleted_at IS NOT NULL", &[P::I(id)]).await;
    for r in &rows {
        purge(&db, u.id, vi(r, "id")).await;
    }
    audit(&db, u.id, "tables.trash.empty", "tables_table", Some(id), &format!("Dọn thùng rác bảng #{id}: xóa vĩnh viễn {} bản ghi", rows.len()), None).await;
    ok(json!({ "ok": true, "purged": rows.len() }))
}

// ── nhập dữ liệu ──────────────────────────────────────────────────────────────────────────────
async fn import_rows(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_, role) = load_table(&db, &u, id, "editor").await?;
    let mut cols = columns_of(&db, id).await;
    let Some(rows) = b.get("rows").and_then(|r| r.as_array()) else { return bd("Không có dữ liệu nhập") };
    if rows.len() > 2000 {
        return bd("Mỗi lần gửi tối đa 2.000 dòng");
    }
    let mapping: Vec<Option<i64>> = b.get("mapping").and_then(|m| m.as_array()).map(|a| a.iter().map(|x| if x.is_null() || x.as_i64() == Some(0) || x.as_str() == Some("") { None } else { body_int(Some(x)).filter(|n| *n != 0) }).collect()).unwrap_or_default();
    let (hidden, readonly) = C::restricted(&cols, role);
    let targets: HashMap<i64, Col> = cols.iter().filter(|c| !C::is_computed(&c.ty) && !hidden.contains(&c.id) && !readonly.contains(&c.id)).map(|c| (c.id, c.clone())).collect();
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
    let scope = rows::scope(&db, &u, id, role, "r").await;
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
            Ok(data) if rows::data_in(&db, &data, Some(u.id), &scope).await => ready.push((start_line + i as i64, data)),
            Ok(_) => errors.push(if errors.len() < 200 { Some(json!({ "line": start_line + i as i64, "error": OUT_OF_SCOPE })) } else { None }),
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
    audit(&db, u.id, "tables.import", "tables_table", Some(id), &format!("Nhập {created} bản ghi vào bảng #{id}{extra}"), None).await;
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
    let (t, role) = load_table(&db, &u, id, "viewer").await?;
    let (cols, secret) = readable_cols(&db, &u, id, role).await;
    let (qs, filters, sort, any) = read_query(&q)?;
    let hidden: HashSet<i64> = q.get("hidden").map(|s| s.split(',').filter_map(|x| x.trim().parse().ok()).collect()).unwrap_or_default();
    let mut hidden_links = if qs.trim().is_empty() { HashSet::new() } else { hidden_link_ids(&db, Some(&u), &cols).await };
    if !qs.trim().is_empty() {
        hidden_links.extend(secret.iter().copied());
    }
    let mut bq = build_query(id, &cols, u.id, &qs, &filters, any, &sort, false, &hidden_links)?;
    bq.where_.push_str(&rows::and(&rows::scope(&db, &u, id, role, "r").await));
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
                "lookup" | "rollup" => v.cloned().unwrap_or(Value::Null),
                _ => json!(text_of(&db, c, v, false).await),
            });
        }
        line.push(rec["created_at"].clone());
        out.push(line);
    }
    let name = vs(&t, "name");
    audit(&db, u.id, "tables.export", "tables_table", Some(id), &format!("Xuất {} bản ghi bảng #{id}", recs.len()), None).await;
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
    // Dòng 541 — `cols`: danh sách cột ĐƯỢC HIỆN, nói thẳng thay vì suy từ `hidden`.
    //
    // Chế độ xem thường dùng `hidden` (cột bị ẩn), mặc định là hiện hết. Với chia sẻ ra ngoài thì
    // mặc định "hiện hết" là sai hướng: phải nói rõ cho xem cột nào. Khóa này chỉ xuất hiện khi
    // người soạn đặt, và chỉ nó mới dùng được để chia sẻ.
    let cot_hien: Vec<Value> = c
        .get("cols")
        .and_then(|x| x.as_array())
        .map(|a| a.iter().take(200).filter_map(col_ref).map(Value::String).collect())
        .unwrap_or_default();
    if !cot_hien.is_empty() {
        out["cols"] = Value::Array(cot_hien);
    }
    // Khóa mở rộng chỉ xuất hiện khi dùng tới, để chế độ lưới/kanban giữ nguyên dạng của Node.
    let typed_col = |k: &str, ty: &str| c.get(k).and_then(|v| js_str(v).trim_start_matches('c').parse::<i64>().ok()).filter(|i| cols.iter().any(|x| x.id == *i && x.ty == ty));
    if mode == "calendar" {
        out["date_col"] = json!(typed_col("date_col", "date"));
        if let Some(end) = typed_col("end_col", "date") {
            out["end_col"] = json!(end);
        }
        if c.get("cal").and_then(|v| v.as_str()) == Some("week") {
            out["cal"] = json!("week");
        }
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
    // Lưới: thanh tổng hợp, cố định cột, độ rộng và nhóm dòng theo từng chế độ xem.
    let col_id = |s: &str| s.trim_start_matches('c').parse::<i64>().ok().filter(|i| ids.contains(i));
    let summary: Map<String, Value> = c.get("summary").and_then(|v| v.as_object()).into_iter().flatten()
        .filter_map(|(k, v)| Some((format!("c{}", col_id(k)?), json!(v.as_str().filter(|a| C::AGGS.contains(a))?)))).collect();
    if !summary.is_empty() {
        out["summary"] = Value::Object(summary);
    }
    let widths: Map<String, Value> = c.get("widths").and_then(|v| v.as_object()).into_iter().flatten()
        .filter_map(|(k, v)| Some((format!("c{}", col_id(k)?), json!(v.as_i64()?.clamp(60, 800))))).collect();
    if !widths.is_empty() {
        out["widths"] = Value::Object(widths);
    }
    if let Some(n) = c.get("freeze").and_then(|v| v.as_i64()).filter(|n| (1..=5).contains(n)) {
        out["freeze"] = json!(n);
    }
    if let Some(g) = c.get("group_by").and_then(|v| v.as_str()).and_then(col_id) {
        out["group_by"] = json!(g);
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
// ── Dòng 627: chế độ xem LỊCH theo KHOẢNG ngày ───────────────────────────────────────
//
// Cấu hình chế độ xem vốn đã lưu `date_col` (ngày bắt đầu) và `end_col` (ngày kết thúc), nhưng không
// tuyến nào dùng tới `end_col`: màn hình chỉ hỏi được "bản ghi nào có ngày nằm trong tháng này", nên
// một công việc kéo dài từ 25/01 đến 05/02 biến mất khỏi lịch tháng 2.
//
// Ở đây hỏi theo **giao nhau**: lấy bản ghi nào có khoảng `[bắt đầu, kết thúc]` chạm vào khoảng đang
// xem. Không có `end_col` (hoặc ô kết thúc trống) thì coi như việc một ngày.
async fn calendar_range(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let (_t, role) = load_table(&db, &u, id, "viewer").await?;
    let (cols, secret) = readable_cols(&db, &u, id, role).await;
    let ngay = |k: &str| -> Option<String> {
        let v = q.get(k)?.trim().to_string();
        // Chỉ nhận yyyy-mm-dd. Thả chuỗi lạ xuống SQL là mở đường cho so sánh ngoài ý muốn.
        (v.len() == 10 && v.as_bytes()[4] == b'-' && v.as_bytes()[7] == b'-' && v.bytes().filter(|c| c.is_ascii_digit()).count() == 8).then_some(v)
    };
    let (Some(tu), Some(den)) = (ngay("from"), ngay("to")) else {
        return bd("Cần khoảng ngày `from` và `to` dạng yyyy-mm-dd");
    };
    if tu > den {
        return bd("Ngày đầu khoảng phải trước ngày cuối");
    }
    // Cột ngày: ưu tiên của chế độ xem được chỉ định, nếu không thì nhận thẳng tham số.
    let (mut c_bd, mut c_kt) = (None, None);
    if let Some(vid) = q.get("view_id").and_then(|x| x.parse::<i64>().ok()) {
        if let Some(v) = one(&db, "SELECT config FROM tbl_views WHERE id = ? AND table_id = ? AND deleted_at IS NULL", &[P::I(vid), P::I(id)]).await {
            let cfg = clean_view_config(&parse_json(v.get("config").and_then(|x| x.as_str()), json!({})), &cols);
            c_bd = cfg.get("date_col").and_then(|x| x.as_i64());
            c_kt = cfg.get("end_col").and_then(|x| x.as_i64());
        }
    }
    let so = |k: &str| q.get(k).and_then(|x| x.trim_start_matches('c').parse::<i64>().ok());
    let c_bd = c_bd.or_else(|| so("date_col"));
    let c_kt = c_kt.or_else(|| so("end_col"));
    let la_ngay = |cid: i64| cols.iter().any(|c| c.id == cid && (c.ty == "date" || c.ty == "datetime") && !secret.contains(&cid));
    let Some(bd_id) = c_bd.filter(|x| la_ngay(*x)) else {
        return bd("Chế độ xem lịch chưa chọn cột ngày bắt đầu, hoặc bạn không được xem cột đó");
    };
    let kt_id = c_kt.filter(|x| la_ngay(*x));
    // Giao nhau: bắt_đầu <= đến  AND  coalesce(kết_thúc, bắt_đầu) >= từ.
    let kbd = format!("json_extract(r.data, '$.{}')", key(bd_id));
    let kkt = match kt_id {
        Some(k) => format!("COALESCE(NULLIF(json_extract(r.data, '$.{}'), ''), {kbd})", key(k)),
        None => kbd.clone(),
    };
    let mut where_ = format!(
        "r.table_id = ? AND r.deleted_at IS NULL AND NULLIF({kbd}, '') IS NOT NULL AND substr({kbd}, 1, 10) <= ? AND substr({kkt}, 1, 10) >= ?"
    );
    let mut ps = vec![P::I(id), P::S(den.clone()), P::S(tu.clone())];
    if let Some(sc) = rows::scope(&db, &u, id, role, "r").await {
        where_.push_str(&format!(" AND ({sc})"));
    }
    let sql = format!("SELECT r.* FROM tbl_records r WHERE {where_} ORDER BY substr({kbd}, 1, 10), r.id LIMIT 1000");
    let rs = all(&db, &sql, &ps).await;
    let mut records = decorate(&db, Some(&u), &cols, &rs).await;
    C::strip_hidden(&mut records, &secret);
    ps.truncate(3);
    ok(json!({
        "from": tu, "to": den, "date_col": key(bd_id), "end_col": kt_id.map(key),
        "total": records.len(), "records": records,
    }))
}

// ── Dòng 541: chia sẻ một chế độ xem CHỈ ĐỌC, có THU HẸP quyền dữ liệu ───────────────
//
// `config.audience` vốn chỉ *ẩn chế độ xem khỏi danh sách* — quyền dữ liệu vẫn theo vai trò bảng, nên
// nó không chia sẻ được gì cho người chưa có quyền. Ở đây người quản lý bảng chỉ đích danh người (hoặc
// phòng) được xem ĐÚNG một chế độ xem: đúng cột nó chọn, đúng dòng bộ lọc của nó giữ lại.
//
// Ranh giới, cố ý và không nới:
//
// * **Không có liên kết công khai / ẩn danh.** Bảng ở đây chứa hồ sơ người dân; một đường dẫn đoán được
//   hay chuyển tiếp được là cách rò dữ liệu mà không ai biết ai đã xem.
// * **Chỉ đọc.** Không một tuyến ghi nào nhận đường này.
// * **Chế độ xem phải liệt kê cột.** Không liệt kê ⇒ TỪ CHỐI chia sẻ, thay vì hiểu là "chia sẻ tất cả".
// * **Phải có hạn**, tối đa 180 ngày. Thu hồi được. Mỗi lần mở ghi nhật ký.
// * Cột kiểu liên kết **không trả nhãn bản ghi nguồn** — người nhận không có quyền ở bảng nguồn; phần
//   này do `decorate` lo sẵn khi truyền đúng người đang xem.
const CHIA_SE_NGAY_TOI_DA: i64 = 180;

/// Các mã cột mà chế độ xem chọn hiện. Rỗng = chế độ xem không nói gì ⇒ không chia sẻ được.
fn cot_cua_che_do_xem(cfg: &Value) -> Vec<i64> {
    let mut out = vec![];
    for c in cfg.get("cols").and_then(|x| x.as_array()).into_iter().flatten().take(200) {
        let id = match c {
            Value::Number(n) => n.as_i64(),
            Value::String(s) => s.strip_prefix('c').unwrap_or(s).parse().ok(),
            Value::Object(_) => c.get("id").and_then(|x| x.as_i64()).or_else(|| c.get("col").and_then(|x| x.as_i64())),
            _ => None,
        };
        if let Some(id) = id.filter(|x| *x > 0) {
            if !out.contains(&id) {
                out.push(id);
            }
        }
    }
    out
}

/// Chế độ xem đang được chia sẻ cho `u` (còn hạn, chưa thu hồi), kèm bảng của nó.
///
/// Trả cả chế độ xem của bảng mà `u` **không** có vai trò nào — đó chính là điểm của tính năng này.
async fn chia_se_cho_toi(db: &SqlitePool, u: &platform_core::User, vid: Option<i64>) -> Vec<Value> {
    let depts = dept_chain(db, u).await;
    let mut sql = "SELECT s.*, v.name AS view_name, v.config AS view_config, v.shared AS view_shared, v.deleted_at AS view_deleted, \
                   t.name AS table_name, t.deleted_at AS table_deleted, us.full_name AS created_by_name \
                   FROM tbl_view_shares s JOIN tbl_views v ON v.id = s.view_id JOIN tbl_tables t ON t.id = s.table_id \
                   LEFT JOIN users us ON us.id = s.created_by \
                   WHERE s.revoked_at IS NULL AND v.deleted_at IS NULL AND t.deleted_at IS NULL \
                   AND (s.expires_at IS NULL OR s.expires_at > ?) AND ((s.kind = 'user' AND s.ref_id = ?)"
        .to_string();
    let mut ps = vec![P::S(now_ts()), P::I(u.id)];
    if !depts.is_empty() {
        sql.push_str(&format!(" OR (s.kind = 'dept' AND s.ref_id IN ({}))", placeholders(depts.len())));
        ps.extend(ids_p(&depts));
    }
    sql.push(')');
    if let Some(v) = vid {
        sql.push_str(" AND s.view_id = ?");
        ps.push(P::I(v));
    }
    sql.push_str(" ORDER BY s.id DESC");
    all(db, &sql, &ps).await
}

/// Cột người nhận được thấy: giao của (cột chế độ xem chọn) × (cột người CHỈ XEM được đọc).
///
/// Lấy quyền cột theo vai trò `viewer` — vai trò thấp nhất — chứ **không** theo vai trò của người đã
/// chia sẻ. Chia sẻ là để thu hẹp, không phải để mượn quyền của người khác.
async fn cot_duoc_thay(db: &SqlitePool, u: &platform_core::User, tid: i64, cfg: &Value) -> (Vec<Col>, HashSet<i64>) {
    let (cols, secret) = readable_cols(db, u, tid, "viewer").await;
    let chon = cot_cua_che_do_xem(cfg);
    let cols: Vec<Col> = cols.into_iter().filter(|c| chon.contains(&c.id) && !secret.contains(&c.id)).collect();
    (cols, secret)
}

async fn shares_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, vid)): Path<(i64, i64)>) -> Out {
    load_table(&db, &u, id, "manager").await?;
    let rows = all(
        &db,
        "SELECT s.*, us.full_name AS user_name, d.name AS dept_name, ub.full_name AS created_by_name \
         FROM tbl_view_shares s LEFT JOIN users us ON us.id = s.ref_id AND s.kind = 'user' \
         LEFT JOIN departments d ON d.id = s.ref_id AND s.kind = 'dept' LEFT JOIN users ub ON ub.id = s.created_by \
         WHERE s.view_id = ? AND s.table_id = ? ORDER BY s.id DESC",
        &[P::I(vid), P::I(id)],
    )
    .await;
    let now = now_ts();
    ok(json!({
        "items": rows.into_iter().map(|mut r| {
            let het = vs(&r, "expires_at");
            r["ten"] = json!(if vs(&r, "kind") == "dept" { vs(&r, "dept_name") } else { vs(&r, "user_name") });
            r["con_hieu_luc"] = json!(r.get("revoked_at").is_none_or(Value::is_null) && (het.is_empty() || het > now));
            r
        }).collect::<Vec<_>>(),
        "ngay_toi_da": CHIA_SE_NGAY_TOI_DA,
    }))
}

async fn share_add(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, vid)): Path<(i64, i64)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (t, role) = load_table(&db, &u, id, "manager").await?;
    let v = load_view(&db, &u, id, vid, role).await?;
    let cfg = parse_json(v.get("config").and_then(|x| x.as_str()), json!({}));
    // Chế độ xem RIÊNG là của một người; chia sẻ nó đi là chia sẻ thứ người khác chưa từng đồng ý.
    if vi(&v, "shared") == 0 {
        return fb("Chỉ chia sẻ được chế độ xem dùng chung — hãy lưu chế độ xem này thành dùng chung trước");
    }
    if cot_cua_che_do_xem(&cfg).is_empty() {
        return bd("Chế độ xem chưa chọn cột nào để hiện — chia sẻ lúc này là chia sẻ cả bảng, không phải thu hẹp");
    }
    let kind = js_str(b.get("kind").unwrap_or(&json!("user")));
    if kind != "user" && kind != "dept" {
        return bd("Chỉ chia sẻ cho người dùng hoặc phòng ban");
    }
    let Some(ref_id) = b.get("ref_id").and_then(|x| x.as_i64()).filter(|x| *x > 0) else { return bd("Thiếu người hoặc phòng được chia sẻ") };
    let co = if kind == "dept" {
        count(&db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(ref_id)]).await
    } else {
        count(&db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active'", &[P::I(ref_id)]).await
    };
    if co == 0 {
        return bd(if kind == "dept" { "Phòng ban không tồn tại" } else { "Người dùng không tồn tại hoặc đã ngừng hoạt động" });
    }
    // Hạn BẮT BUỘC: một quyền xem không hạn thì không ai nhớ mà gỡ.
    let ngay = b.get("ngay").and_then(|x| x.as_i64()).unwrap_or(30);
    if !(1..=CHIA_SE_NGAY_TOI_DA).contains(&ngay) {
        return bd(format!("Thời hạn chia sẻ phải từ 1 đến {CHIA_SE_NGAY_TOI_DA} ngày"));
    }
    let het = crate::meetings::add_days(&now_ts()[..10], ngay);
    let note: String = js_str(b.get("note").unwrap_or(&json!(""))).trim().chars().take(300).collect();
    let da = count(&db, "SELECT COUNT(*) FROM tbl_view_shares WHERE view_id = ? AND kind = ? AND ref_id = ? AND revoked_at IS NULL", &[P::I(vid), P::S(kind.clone()), P::I(ref_id)]).await;
    if da > 0 {
        return bd("Đã chia sẻ chế độ xem này cho người/phòng đó rồi");
    }
    run(
        &db,
        "INSERT INTO tbl_view_shares (view_id, table_id, kind, ref_id, note, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(vid), P::I(id), P::S(kind.clone()), P::I(ref_id), P::S(note), P::S(format!("{het} 23:59:59")), P::I(u.id), P::S(now_ts())],
    )
    .await
    .map_err(|_| crate::meetings::into_resp(crate::meetings::bad("Không lưu được chia sẻ")))?;
    audit(&db, u.id, "tables.view.share", "tables_view", Some(vid), &format!("Chia sẻ chế độ xem \"{}\" của bảng \"{}\" tới {kind} #{ref_id}, hết hạn {het}", vs(&v, "name"), vs(&t, "name")), None).await;
    ok(json!({ "ok": true, "expires_at": het }))
}

async fn share_revoke(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, vid, sid)): Path<(i64, i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    let n = run(
        &db,
        "UPDATE tbl_view_shares SET revoked_at = ?, revoked_by = ? WHERE id = ? AND view_id = ? AND table_id = ? AND revoked_at IS NULL",
        &[P::S(now_ts()), P::I(u.id), P::I(sid), P::I(vid), P::I(id)],
    )
    .await
    .unwrap_or(0);
    if n == 0 {
        return nf("Không tìm thấy chia sẻ này, hoặc đã thu hồi rồi");
    }
    audit(&db, u.id, "tables.view.unshare", "tables_view", Some(vid), &format!("Thu hồi chia sẻ #{sid} của chế độ xem #{vid}"), None).await;
    ok(json!({ "ok": true }))
}

/// GET /api/tables/shared — các chế độ xem đang được chia sẻ CHO TÔI.
async fn shared_list(Extension(TblDb(db)): Db, AuthUser(u): AuthUser) -> Out {
    let rows = chia_se_cho_toi(&db, &u, None).await;
    let mut out = vec![];
    let mut da_co = HashSet::new();
    for r in rows {
        let vid = vi(&r, "view_id");
        if !da_co.insert(vid) {
            continue;
        }
        out.push(json!({
            "view_id": vid, "table_id": vi(&r, "table_id"), "view_name": r["view_name"], "table_name": r["table_name"],
            "expires_at": r["expires_at"], "note": r["note"], "created_by_name": r["created_by_name"],
        }));
    }
    ok(json!({ "items": out }))
}

/// GET /api/tables/shared/{vid} — cột được thấy của một chế độ xem được chia sẻ.
async fn shared_meta(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(vid): Path<i64>) -> Out {
    let Some(sh) = chia_se_cho_toi(&db, &u, Some(vid)).await.into_iter().next() else {
        return nf("Chế độ xem này không được chia sẻ cho bạn, hoặc đã hết hạn");
    };
    let tid = vi(&sh, "table_id");
    let cfg = parse_json(sh.get("view_config").and_then(|x| x.as_str()), json!({}));
    let (cols, _) = cot_duoc_thay(&db, &u, tid, &cfg).await;
    ok(json!({
        "view_id": vid, "table_id": tid, "view_name": sh["view_name"], "table_name": sh["table_name"],
        "expires_at": sh["expires_at"], "note": sh["note"], "created_by_name": sh["created_by_name"],
        "cols": cols_out(&db, &cols).await,
        "chi_doc": true,
    }))
}

/// GET /api/tables/shared/{vid}/records — dữ liệu, đã thu hẹp theo chính chế độ xem ấy.
async fn shared_records(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path(vid): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let Some(sh) = chia_se_cho_toi(&db, &u, Some(vid)).await.into_iter().next() else {
        return nf("Chế độ xem này không được chia sẻ cho bạn, hoặc đã hết hạn");
    };
    let tid = vi(&sh, "table_id");
    let cfg = parse_json(sh.get("view_config").and_then(|x| x.as_str()), json!({}));
    let (cols, secret) = cot_duoc_thay(&db, &u, tid, &cfg).await;
    if cols.is_empty() {
        return fb("Chế độ xem này không còn cột nào bạn được xem");
    }
    // Bộ lọc LẤY TỪ CHÍNH CHẾ ĐỘ XEM, không nhận của người gọi: nhận thì họ tự nới ra được.
    let ra = clean_view_config(&cfg, &cols);
    let filters: Vec<Value> = ra.get("filters").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let sort: Vec<Value> = ra.get("sort").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    // Người nhận chỉ được TÌM trong phạm vi đó, không được lọc thêm và không được xem thùng rác.
    let qs: String = q.get("q").cloned().unwrap_or_default().chars().take(200).collect();
    let (page, size, offset) = paging(&q, 50, 200);
    let hidden_links = hidden_link_ids(&db, Some(&u), &cols).await;
    let mut bq = build_query(tid, &cols, u.id, &qs, &filters, false, &sort, false, &hidden_links)?;
    // Phạm vi dòng theo luật của bảng, xét người nhận như người CHỈ XEM — chia sẻ không nới luật ấy.
    bq.where_.push_str(&rows::and(&rows::scope(&db, &u, tid, "viewer", "r").await));
    let total = count(&db, &format!("SELECT COUNT(*) FROM tbl_records r WHERE {}", bq.where_), &bq.params).await;
    let mut ps = bq.params.clone();
    ps.extend(bq.order_params.clone());
    ps.push(P::I(size));
    ps.push(P::I(offset));
    let rs = all(&db, &format!("SELECT r.* FROM tbl_records r WHERE {} ORDER BY {} LIMIT ? OFFSET ?", bq.where_, bq.order), &ps).await;
    let mut records = decorate(&db, Some(&u), &cols, &rs).await;
    C::strip_hidden(&mut records, &secret);
    // `decorate` dựng cả ô của những cột khác vốn nằm sẵn trong bản ghi. Cắt đi: người nhận chỉ được
    // thấy đúng các cột chế độ xem chọn. Cổng kiểm đã bắt đúng chỗ này — 8 cột lọt ra thay vì 2.
    let duoc: HashSet<String> = cols.iter().map(|c| key(c.id)).collect();
    for r in records.iter_mut() {
        if let Some(d) = r.get_mut("data").and_then(|x| x.as_object_mut()) {
            d.retain(|k, _| duoc.contains(k));
        }
    }
    audit(&db, u.id, "tables.view.shared_read", "tables_view", Some(vid), &format!("Xem chế độ xem được chia sẻ #{vid} của bảng #{tid} ({total} dòng)"), None).await;
    ok(json!({ "total": total, "page": page, "size": size, "records": records, "chi_doc": true }))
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
        let mut item = json!({ "col_id": col.id, "label": if lab.is_empty() { col.name.clone() } else { lab }, "required": req, "help": help });
        // Chỉ hiện khi một trường đứng TRƯỚC (danh sách chọn hoặc ô đánh dấu) có đúng giá trị này.
        if let Some(rule) = f.get("show_if").filter(|v| v.is_object()) {
            let src = body_int(rule.get("col_id")).filter(|i| seen.contains(i) && *i != col.id).and_then(|i| cols.iter().find(|c| c.id == i));
            let Some(src) = src.filter(|c| matches!(c.ty.as_str(), "select" | "checkbox")) else {
                return bd(format!("\"{}\": điều kiện hiển thị phải dựa vào một danh sách chọn hoặc ô đánh dấu đứng phía trên", col.name));
            };
            if col.required {
                return bd(format!("Cột \"{}\" bắt buộc trong bảng nên không đặt điều kiện hiển thị được", col.name));
            }
            let value = if src.ty == "checkbox" { "1".to_string() } else { rule.get("value").map(js_str).unwrap_or_default() };
            if src.ty == "select" && !src.choices().iter().any(|(l, _)| *l == value) {
                return bd(format!("\"{}\": giá trị điều kiện không có trong danh sách của \"{}\"", col.name, src.name));
            }
            item["show_if"] = json!({ "col_id": src.id, "value": value });
        }
        out.push(item);
    }
    if out.is_empty() {
        return bd("Biểu mẫu cần ít nhất một trường");
    }
    let missing: Vec<&str> = cols.iter().filter(|c| c.required && !C::is_computed(&c.ty) && !seen.contains(&c.id)).map(|c| c.name.as_str()).collect();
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
    load_form_mgr(&db, &u, id).await?;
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
    audit(&db, u.id, "tables.form.create", "tables_table", Some(id), &format!("Tạo biểu mẫu công khai #{fid} cho bảng #{id}"), None).await;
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
    load_form(&db, id, fid).await?;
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
    audit(&db, u.id, "tables.form.update", "tables_table", Some(id), &format!("Sửa biểu mẫu công khai #{fid} của bảng #{id}{en}"), None).await;
    let _ = t;
    let nf_ = one(&db, "SELECT * FROM tbl_forms WHERE id = ?", &[P::I(fid)]).await.map(form_out);
    ok(json!({ "ok": true, "form": nf_ }))
}
async fn form_token(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, fid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    load_form_mgr(&db, &u, id).await?;
    load_form(&db, id, fid).await?;
    run(&db, "UPDATE tbl_forms SET token = ?, updated_at = ? WHERE id = ?", &[P::S(rand_token()), P::S(now_ts()), P::I(fid)]).await?;
    audit(&db, u.id, "tables.form.token", "tables_table", Some(id), &format!("Đổi đường dẫn biểu mẫu công khai #{fid} của bảng #{id} (đường dẫn cũ hết hiệu lực)"), None).await;
    let nf_ = one(&db, "SELECT * FROM tbl_forms WHERE id = ?", &[P::I(fid)]).await.map(form_out);
    ok(json!({ "ok": true, "form": nf_ }))
}
async fn form_delete(Extension(TblDb(db)): Db, AuthUser(u): AuthUser, Path((id, fid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    load_table(&db, &u, id, "manager").await?;
    load_form(&db, id, fid).await?;
    run(&db, "UPDATE tbl_forms SET deleted_at = ?, enabled = 0 WHERE id = ?", &[P::S(now_ts()), P::I(fid)]).await?;
    audit(&db, u.id, "tables.form.delete", "tables_table", Some(id), &format!("Xóa biểu mẫu công khai #{fid} của bảng #{id}"), None).await;
    ok(json!({ "ok": true }))
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// BIỂU MẪU CÔNG KHAI — /api/public/tables/forms/{token}  (khớp server/modules/tables/publicforms.js)
//   GET  cấu hình biểu mẫu (chỉ các trường được chọn, KHÔNG trả dữ liệu bảng); POST nộp phản hồi (multipart).
//   Bảo vệ: toàn hệ thống mặc định TẮT (settings 'tables.public_forms_enabled'); mã bí mật; giới hạn tần suất;
//   ô bẫy chống bot + chữ ký thời điểm mở (gửi quá nhanh/quá lâu bị từ chối); kiểm tệp (đuôi + nội dung thật).
// ══════════════════════════════════════════════════════════════════════════════════════════════
use axum::body::Bytes;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use base64::Engine as _;
use std::sync::{Mutex, OnceLock};

const PF_MAX_FILE: usize = 5 * 1024 * 1024;
const PF_MAX_FILES_TOTAL: usize = 5;
const PF_FORM_NF: &str = "Biểu mẫu không tồn tại hoặc đã ngừng nhận phản hồi";
const PF_ORG_DEFAULT: &str = platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH;
const PF_ALLOWED_EXT: &[&str] = &[
    ".pdf", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".txt", ".csv", ".zip", ".rar", ".7z", ".dwg", ".dxf",
];
const PF_BLOCKED_EXT: &[&str] = &[
    ".exe", ".bat", ".cmd", ".com", ".scr", ".ps1", ".psm1", ".vbs", ".vbe", ".js", ".jse", ".mjs", ".wsf", ".wsh", ".msi", ".msp", ".msix", ".appx", ".dll", ".cpl", ".hta", ".jar", ".lnk", ".reg",
    ".sh", ".php", ".phtml", ".asp", ".aspx", ".jsp", ".html", ".htm", ".xhtml", ".svg", ".svgz", ".xml", ".mht", ".mhtml", ".pif", ".scf", ".url", ".iso", ".img", ".vhd", ".apk", ".chm", ".inf",
    ".sys", ".docm", ".xlsm", ".pptm", ".dotm", ".xlam", ".py", ".pl", ".rb", ".gadget",
];

fn pf_err(code: StatusCode, msg: &str) -> Response {
    crate::auth::err(code, msg)
}
fn pf_nf() -> Response {
    pf_err(StatusCode::NOT_FOUND, PF_FORM_NF)
}
fn pf_bad(msg: &str) -> Response {
    pf_err(StatusCode::BAD_REQUEST, msg)
}
fn pf_too_many() -> Response {
    pf_err(StatusCode::TOO_MANY_REQUESTS, "Bạn đã gửi quá nhiều lần. Vui lòng thử lại sau ít phút.")
}
fn pf_valid_token(t: &str) -> bool {
    (20..=64).contains(&t.len()) && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}
fn pf_ip(h: &HeaderMap) -> String {
    let ip = h
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| "unknown".into());
    ip.chars().take(64).collect()
}
fn pf_n(v: Option<Value>, d: i64) -> i64 {
    match v {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(d),
        Some(Value::String(s)) => s.trim().parse().unwrap_or(d),
        _ => d,
    }
}
// Giới hạn tần suất trong bộ nhớ (một tiến trình) — khớp ctx.auth.limiter của Node đủ cho cổng.
fn pf_hit(key: &str, max: i64, window_secs: i64) -> bool {
    static L: OnceLock<Mutex<HashMap<String, (i64, i64)>>> = OnceLock::new();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    let mut m = L.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap_or_else(|e| e.into_inner());
    if m.len() > 5000 {
        m.retain(|_, v| v.1 > now);
    }
    let e = m.entry(key.to_string()).or_insert((0, now + window_secs));
    if e.1 <= now {
        *e = (0, now + window_secs);
    }
    e.0 += 1;
    e.0 <= max
}
fn pf_now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}
// HMAC-SHA256 → base64url (không đệm), lấy 32 ký tự đầu (khớp Node `.digest('base64url').slice(0, 32)`).
fn pf_sign(secret: &[u8], token: &str, ts: i64) -> String {
    use sha2::{Digest, Sha256};
    let mut k = [0u8; 64];
    if secret.len() > 64 {
        k[..32].copy_from_slice(&Sha256::digest(secret));
    } else {
        k[..secret.len()].copy_from_slice(secret);
    }
    let msg = format!("{token}.{ts}");
    let inner = Sha256::new().chain_update(k.map(|b| b ^ 0x36)).chain_update(msg.as_bytes()).finalize();
    let out = Sha256::new().chain_update(k.map(|b| b ^ 0x5c)).chain_update(inner).finalize();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(out).chars().take(32).collect()
}
async fn pf_secret(db: &SqlitePool) -> Vec<u8> {
    if let Some(Value::String(s)) = setting(db, "form_secret").await {
        if !s.is_empty() {
            return s.into_bytes();
        }
    }
    let mut b = [0u8; 32];
    let _ = getrandom::fill(&mut b);
    let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
    let _ = run(db, "INSERT INTO settings (key, value) VALUES ('tables.form_secret', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[P::S(json!(hex).to_string())]).await;
    hex.into_bytes()
}
async fn pf_org_name(db: &SqlitePool) -> String {
    match one(db, "SELECT value FROM settings WHERE key = 'org.name'", &[]).await.and_then(|r| r.get("value").and_then(|v| v.as_str()).map(String::from)) {
        Some(s) => match serde_json::from_str::<Value>(&s) {
            Ok(Value::String(x)) if !x.is_empty() => x,
            Ok(Value::Null) => PF_ORG_DEFAULT.into(),
            Ok(_) => if s.is_empty() { PF_ORG_DEFAULT.into() } else { s },
            Err(_) => if s.is_empty() { PF_ORG_DEFAULT.into() } else { s },
        },
        None => PF_ORG_DEFAULT.into(),
    }
}

// Trường biểu mẫu đã tải: cột + nhãn/bắt buộc/trợ giúp đã lưu (chỉ các cột thuộc PUBLIC_FORM_TYPES).
struct PfField {
    col: Col,
    label: String,
    required: bool,
    help: String,
    /// (cột điều kiện, giá trị): trường chỉ hiện và chỉ được nhận khi điều kiện đúng.
    show_if: Option<(i64, String)>,
}
/// Trường đang hiện với dữ liệu gửi lên không (điều kiện xét theo chuỗi: trường nguồn luôn đứng trước).
fn pf_visible(fields: &[PfField], sent: &[(String, String)]) -> HashSet<i64> {
    let mut shown = HashSet::new();
    for x in fields {
        let ok = x.show_if.as_ref().map_or(true, |(src, want)| shown.contains(src) && sent.iter().any(|(k, v)| *k == format!("f{src}") && v.trim() == want));
        if ok {
            shown.insert(x.col.id);
        }
    }
    shown
}
// Tải biểu mẫu theo mã công khai; trả 404 nếu tắt/không tồn tại/không có trường hợp lệ. Khớp loadForm() của Node.
async fn pf_load(db: &SqlitePool, token: &str) -> R<(Value, Value, Vec<Col>, Vec<PfField>)> {
    if !public_enabled(db).await {
        return Err(pf_nf());
    }
    if !pf_valid_token(token) {
        return Err(pf_nf());
    }
    let f = one(db, "SELECT * FROM tbl_forms WHERE token = ? AND deleted_at IS NULL", &[P::S(token.into())]).await.ok_or_else(pf_nf)?;
    if vi(&f, "enabled") == 0 {
        return Err(pf_nf());
    }
    let t = get_table(db, vi(&f, "table_id")).await.ok_or_else(pf_nf)?;
    let cols = columns_of(db, vi(&t, "id")).await;
    let stored = parse_json(f.get("fields").and_then(|x| x.as_str()), json!([]));
    let mut fields = vec![];
    for x in stored.as_array().cloned().unwrap_or_default() {
        let Some(cid) = body_int(x.get("col_id")) else { continue };
        let Some(col) = cols.iter().find(|c| c.id == cid) else { continue };
        if !PUBLIC_FORM_TYPES.contains(&col.ty.as_str()) {
            continue;
        }
        let label = x.get("label").and_then(|l| l.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| col.name.clone());
        let required = x.get("required").map_or(false, |r| r.as_bool() == Some(true) || r.as_i64().map_or(false, |n| n != 0)) || col.required;
        let help = x.get("help").and_then(|h| h.as_str()).filter(|s| !s.is_empty()).map(String::from).or_else(|| col.description.clone()).unwrap_or_default();
        let show_if = x.get("show_if").and_then(|r| Some((body_int(r.get("col_id"))?, r.get("value")?.as_str()?.to_string())));
        fields.push(PfField { col: col.clone(), label, required, help, show_if });
    }
    if fields.is_empty() {
        return Err(pf_nf());
    }
    Ok((f, t, cols, fields))
}

async fn public_form_get(Extension(TblDb(db)): Db, h: HeaderMap, Path(token): Path<String>) -> Out {
    if !pf_hit(&format!("tables.form.get:{}", pf_ip(&h)), 120, 10 * 60) {
        return Err(pf_too_many());
    }
    let (f, _t, _cols, fields) = pf_load(&db, &token).await?;
    let ts = pf_now_ms();
    let org = pf_org_name(&db).await;
    let out_fields: Vec<Value> = fields
        .iter()
        .map(|x| {
            let c = &x.col;
            let mut o = Map::new();
            o.insert("name".into(), json!(format!("f{}", c.id)));
            o.insert("label".into(), json!(x.label));
            o.insert("type".into(), json!(c.ty));
            o.insert("required".into(), json!(x.required));
            o.insert("help".into(), json!(x.help));
            if let Some((src, value)) = &x.show_if {
                o.insert("show_if".into(), json!({ "name": format!("f{src}"), "value": value }));
            }
            match c.ty.as_str() {
                "select" | "multiselect" => {
                    o.insert("choices".into(), json!(c.choices().into_iter().map(|(l, _)| l).collect::<Vec<_>>()));
                }
                "date" => {
                    o.insert("with_time".into(), json!(c.opt_b("with_time")));
                }
                "number" | "currency" => {
                    o.insert("decimals".into(), json!(c.opt_i("decimals").unwrap_or(0)));
                }
                "file" => {
                    let mx = c.opt_i("max_files").filter(|n| *n > 0).unwrap_or(3).min(PF_MAX_FILES_TOTAL as i64);
                    o.insert("max_files".into(), json!(mx));
                }
                "text" => {
                    o.insert("maxlength".into(), json!(1000));
                }
                "longtext" => {
                    o.insert("maxlength".into(), json!(5000));
                }
                _ => {}
            }
            Value::Object(o)
        })
        .collect();
    let secret = pf_secret(&db).await;
    let body = json!({
        "name": vs(&f, "name"),
        "intro": f.get("intro").and_then(|x| x.as_str()).unwrap_or(""),
        "org_name": org,
        "fields": out_fields,
        "ts": ts,
        "sig": pf_sign(&secret, &vs(&f, "token"), ts),
        "max_file_mb": PF_MAX_FILE / 1024 / 1024,
        "accept": PF_ALLOWED_EXT.join(","),
    });
    let mut resp = Json(body).into_response();
    resp.headers_mut().insert(axum::http::header::CACHE_CONTROL, "no-store".parse().unwrap());
    Ok(resp)
}

// ── Multipart/form-data: phân tích thủ công (axum chưa bật feature `multipart`, không được sửa Cargo.toml) ──
struct PfFile {
    field: String,
    filename: String,
    mime: String,
    data: Vec<u8>,
}
struct PfBody {
    fields: Vec<(String, String)>,
    files: Vec<PfFile>,
}
fn find_sub(hay: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from >= hay.len() || needle.len() > hay.len() - from {
        return None;
    }
    hay[from..].windows(needle.len()).position(|w| w == needle).map(|p| p + from)
}
fn pf_parse_multipart(ct: &str, body: &[u8]) -> Option<PfBody> {
    let boundary = ct.split(';').find_map(|p| p.trim().strip_prefix("boundary=").map(|b| b.trim().trim_matches('"').to_string()))?;
    if boundary.is_empty() {
        return None;
    }
    let delim = format!("--{boundary}");
    let delim = delim.as_bytes();
    let mut crlf_delim = vec![b'\r', b'\n'];
    crlf_delim.extend_from_slice(delim);
    let mut out = PfBody { fields: vec![], files: vec![] };
    let mut pos = find_sub(body, delim, 0)? + delim.len();
    loop {
        if body.get(pos..pos + 2) == Some(b"--") {
            break;
        }
        if body.get(pos..pos + 2) == Some(b"\r\n") {
            pos += 2;
        } else {
            return None;
        }
        let hdr_end = find_sub(body, b"\r\n\r\n", pos)?;
        let headers = std::str::from_utf8(&body[pos..hdr_end]).ok()?;
        let start = hdr_end + 4;
        let next = find_sub(body, &crlf_delim, start)?;
        let content = &body[start..next];
        let (mut name, mut filename, mut mime) = (String::new(), None::<String>, "application/octet-stream".to_string());
        for line in headers.split("\r\n") {
            let lower = line.to_ascii_lowercase();
            if lower.starts_with("content-disposition:") {
                for part in line.split(';').skip(1) {
                    let part = part.trim();
                    if let Some(v) = part.strip_prefix("name=") {
                        name = v.trim().trim_matches('"').to_string();
                    } else if let Some(v) = part.strip_prefix("filename=") {
                        filename = Some(v.trim().trim_matches('"').to_string());
                    }
                }
            } else if let Some(idx) = lower.strip_prefix("content-type:") {
                let _ = idx;
                mime = line[line.find(':').map(|i| i + 1).unwrap_or(0)..].trim().to_string();
            }
        }
        match filename {
            Some(fname) if !fname.is_empty() => out.files.push(PfFile { field: name, filename: fname, mime, data: content.to_vec() }),
            _ => out.fields.push((name, String::from_utf8_lossy(content).into_owned())),
        }
        pos = next + crlf_delim.len();
    }
    Some(out)
}

// Giới hạn kích thước của một lần gửi — khớp cấu hình multer của Node (publicforms.js: fileSize, files, fieldSize,
// fields, parts) cùng mã trạng thái và lời lỗi: tệp quá cỡ → 413, quá số tệp → 400.
const PF_MAX_FIELD_BYTES: usize = 30 * 1024;
const PF_MAX_FIELDS: usize = 150;
const PF_MAX_PARTS: usize = 160;
fn pf_check_limits(form: &PfBody) -> Result<(), (StatusCode, String)> {
    for (i, fl) in form.files.iter().enumerate() {
        if i >= PF_MAX_FILES_TOTAL {
            return Err((StatusCode::BAD_REQUEST, format!("Tối đa {PF_MAX_FILES_TOTAL} tệp mỗi lần gửi")));
        }
        if fl.data.len() > PF_MAX_FILE {
            return Err((StatusCode::PAYLOAD_TOO_LARGE, format!("Mỗi tệp tối đa {} MB", PF_MAX_FILE / 1024 / 1024)));
        }
    }
    if form.fields.iter().any(|(_, v)| v.len() > PF_MAX_FIELD_BYTES) {
        return Err((StatusCode::BAD_REQUEST, "Nội dung một trường quá dài".into()));
    }
    if form.fields.len() > PF_MAX_FIELDS || form.fields.len() + form.files.len() > PF_MAX_PARTS {
        return Err((StatusCode::BAD_REQUEST, "Dữ liệu gửi lên vượt giới hạn cho phép".into()));
    }
    Ok(())
}

// Kiểm tệp (đuôi + nội dung thật) — khớp checkFile() của Node. Trả tên đã làm sạch.
fn pf_check_file(fl: &PfFile) -> R<String> {
    let mut name: String = fl.filename.chars().map(|c| if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || (c as u32) <= 0x1f { '_' } else { c }).collect();
    name = name.trim().chars().take(200).collect();
    if name.is_empty() {
        name = "tep".into();
    }
    let lower = name.to_lowercase();
    let ext = lower.rfind('.').map(|i| lower[i..].to_string()).filter(|e| e.len() > 1).unwrap_or_default();
    if ext.is_empty() || PF_BLOCKED_EXT.contains(&ext.as_str()) || !PF_ALLOWED_EXT.contains(&ext.as_str()) {
        return Err(pf_bad(&format!("Không nhận tệp có đuôi {}. Chấp nhận: {}", if ext.is_empty() { "(không có đuôi)".into() } else { ext }, PF_ALLOWED_EXT.join(", "))));
    }
    // Tên kép kiểu "a.exe.pdf": chặn nếu phần giữa là đuôi nguy hiểm.
    let parts: Vec<&str> = lower.split('.').collect();
    if parts.len() > 2 {
        for inner in &parts[1..parts.len() - 1] {
            if PF_BLOCKED_EXT.contains(&format!(".{inner}").as_str()) {
                return Err(pf_bad("Tên tệp chứa đuôi không được phép"));
            }
        }
    }
    let head = &fl.data[..fl.data.len().min(64)];
    let magic_bad: [&[u8]; 4] = [b"MZ", &[0x7f, 0x45, 0x4c, 0x46], b"#!", b"<?php"];
    if magic_bad.iter().any(|m| head.starts_with(m)) {
        return Err(pf_bad("Tệp có nội dung chương trình chạy được, không được phép tải lên"));
    }
    let head_str: String = head.iter().map(|&b| b as char).collect::<String>().to_lowercase();
    let head_trim = head_str.trim_start();
    if ["<html", "<!doctype", "<script", "<svg"].iter().any(|p| head_trim.starts_with(p)) {
        return Err(pf_bad("Tệp có nội dung trang web, không được phép tải lên"));
    }
    if [".jpg", ".jpeg", ".png", ".webp"].contains(&ext.as_str()) && pf_sniff_image(&fl.data).is_none() {
        return Err(pf_bad(&format!("Tệp {name} không phải ảnh hợp lệ")));
    }
    if ext == ".pdf" {
        let probe: String = fl.data[..fl.data.len().min(1024)].iter().map(|&b| b as char).collect();
        if !probe.contains("%PDF") {
            return Err(pf_bad(&format!("Tệp {name} không phải PDF hợp lệ")));
        }
    }
    Ok(name)
}
fn pf_sniff_image(b: &[u8]) -> Option<&'static str> {
    if b.len() < 12 {
        return None;
    }
    if b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff {
        return Some("jpg");
    }
    if b[..8] == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] {
        return Some("png");
    }
    if &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        return Some("webp");
    }
    None
}
async fn pf_store_file(db: &SqlitePool, fl: &PfFile, name: &str, rid: i64) -> R<i64> {
    use sha2::{Digest, Sha256};
    let base = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    let now = now_ts();
    let (y, m) = (now.get(0..4).unwrap_or("0000").to_string(), now.get(5..7).unwrap_or("00").to_string());
    let dir = std::path::Path::new(&base).join(&y).join(&m);
    std::fs::create_dir_all(&dir).map_err(|e| {
        tracing::error!("tables/form: tạo thư mục lưu: {e}");
        pf_err(StatusCode::INTERNAL_SERVER_ERROR, "không ghi được tệp")
    })?;
    let mut rb = [0u8; 8];
    let _ = getrandom::fill(&mut rb);
    let hex: String = rb.iter().map(|x| format!("{x:02x}")).collect();
    let fname = format!("{}-{hex}", pf_now_ms());
    let abs = dir.join(&fname);
    std::fs::write(&abs, &fl.data).map_err(|e| {
        tracing::error!("tables/form: ghi tệp: {e}");
        pf_err(StatusCode::INTERNAL_SERVER_ERROR, "không ghi được tệp")
    })?;
    let rel = format!("{y}/{m}/{fname}");
    let sha: String = Sha256::digest(&fl.data).iter().map(|x| format!("{x:02x}")).collect();
    let mime = if fl.mime.contains('/') && fl.mime.chars().all(|c| c.is_ascii_graphic()) { fl.mime.clone() } else { "application/octet-stream".into() };
    insert_id(
        db,
        "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, NULL, 'tables_record', ?, ?)",
        &[P::S(name.into()), P::S(rel), P::S(mime), P::I(fl.data.len() as i64), P::S(sha), P::I(rid), P::S(now_ts())],
    )
    .await
}

// Id người quản lý bảng còn hoạt động (chủ sở hữu + thành viên vai trò manager, mở rộng xuống phòng con). Khớp S.managerIds.
async fn pf_manager_ids(db: &SqlitePool, t: &Value) -> Vec<i64> {
    let mut ids: Vec<i64> = vec![];
    let owner = vi(t, "owner_id");
    if owner != 0 {
        ids.push(owner);
    }
    for mrow in all(db, "SELECT kind, ref_id FROM tbl_members WHERE table_id = ? AND role = 'manager'", &[P::I(vi(t, "id"))]).await {
        let ref_id = vi(&mrow, "ref_id");
        if vs(&mrow, "kind") == "user" {
            if ref_id != 0 && !ids.contains(&ref_id) {
                ids.push(ref_id);
            }
        } else {
            // phòng + mọi phòng con
            let mut depts = vec![ref_id];
            let mut i = 0;
            while i < depts.len() {
                for r in all(db, "SELECT id FROM departments WHERE parent_id = ? AND deleted_at IS NULL", &[P::I(depts[i])]).await {
                    let id = vi(&r, "id");
                    if !depts.contains(&id) {
                        depts.push(id);
                    }
                }
                i += 1;
            }
            if !depts.is_empty() {
                for r in all(db, &format!("SELECT id FROM users WHERE status = 'active' AND deleted_at IS NULL AND department_id IN ({})", placeholders(depts.len())), &ids_p(&depts)).await {
                    let id = vi(&r, "id");
                    if id != 0 && !ids.contains(&id) {
                        ids.push(id);
                    }
                }
            }
        }
    }
    let mut out = vec![];
    for id in ids {
        if count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(id)]).await > 0 {
            out.push(id);
        }
    }
    out
}

async fn public_form_post(Extension(TblDb(db)): Db, State(st): State<crate::AppState>, h: HeaderMap, Path(token): Path<String>, body: Bytes) -> Out {
    // CSRF: Node kiểm `app.use('/api', csrfGuard)` toàn cục trước mọi route (kể cả /api/public).
    guard_csrf(&h)?;
    let ip = pf_ip(&h);
    // Kiểm rẻ TRƯỚC: đang bật + mã hợp lệ (khớp precheck của Node — trước khi nhận tệp).
    if !public_enabled(&db).await || !pf_valid_token(&token) {
        return Err(pf_nf());
    }
    let per_ip = pf_n(setting(&db, "public_rate_ip").await, 5).max(1);
    if body.len() > PF_MAX_FILE * PF_MAX_FILES_TOTAL + 1024 * 1024 {
        return Err(pf_err(StatusCode::PAYLOAD_TOO_LARGE, "Dữ liệu gửi lên quá lớn"));
    }
    // Giới hạn mỗi tệp / tổng số tệp / độ dài trường: Node (multer) từ chối ngay khi nhận thân yêu cầu, trước mọi xử lý
    // khác (không tính vào tần suất gửi, không cần biểu mẫu tồn tại).
    let ct = h.get(axum::http::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let form = pf_parse_multipart(ct, &body);
    if let Some(Err((code, msg))) = form.as_ref().map(pf_check_limits) {
        return Err(pf_err(code, &msg));
    }
    if !pf_hit(&format!("tables.form.post:{ip}"), per_ip, 10 * 60) {
        return Err(pf_too_many());
    }
    let (f, t, cols, fields) = pf_load(&db, &token).await?;
    let fid = vi(&f, "id");
    let tid = vi(&t, "id");
    let thanks = f.get("thanks").and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| "Cảm ơn bạn đã gửi thông tin. Ban Quản lý dự án sẽ xem xét và phản hồi theo quy định.".into());

    let form = form.ok_or_else(|| pf_bad("Dữ liệu gửi lên không hợp lệ"))?;
    let get1 = |n: &str| form.fields.iter().find(|(k, _)| k == n).map(|(_, v)| v.trim().to_string()).unwrap_or_default();

    // Ô bẫy chống bot: người thật không nhìn thấy ô này.
    if !get1("website").is_empty() || !get1("fax_number").is_empty() {
        pf_audit_anon(&db, "tables.form.spam", "tables_form", Some(fid), &format!("Chặn phản hồi nghi tự động (ô bẫy) biểu mẫu công khai #{fid}")).await;
        return Ok(Json(json!({ "ok": true, "thanks": thanks })).into_response());
    }
    // Chữ ký thời điểm mở biểu mẫu + nhịp gửi.
    let ts: Option<i64> = form.fields.iter().find(|(k, _)| k == "_ts").and_then(|(_, v)| v.trim().parse().ok());
    let sig = get1("_sig");
    let secret = pf_secret(&db).await;
    let valid = ts.map_or(false, |ts| {
        let expect = pf_sign(&secret, &vs(&f, "token"), ts);
        sig.len() == expect.len() && sig.as_bytes().iter().zip(expect.as_bytes()).fold(0u8, |a, (x, y)| a | (x ^ y)) == 0
    });
    if !valid {
        return Err(pf_bad("Phiên biểu mẫu không hợp lệ. Vui lòng tải lại trang rồi gửi lại."));
    }
    let age = pf_now_ms() - ts.unwrap_or(0);
    if age < 2500 {
        return Err(pf_bad("Bạn gửi quá nhanh. Vui lòng kiểm tra lại thông tin rồi gửi lại."));
    }
    if age > 6 * 3600 * 1000 {
        return Err(pf_bad("Biểu mẫu đã mở quá lâu. Vui lòng tải lại trang rồi gửi lại."));
    }
    let per_day = pf_n(setting(&db, "public_rate_form_day").await, 500).max(10);
    if !pf_hit(&format!("tables.form.total:{fid}"), per_day, 24 * 3600) {
        return Err(pf_err(StatusCode::TOO_MANY_REQUESTS, "Biểu mẫu đã nhận đủ số phản hồi trong ngày. Vui lòng gửi lại vào ngày mai."));
    }

    // Dữ liệu: chỉ nhận các trường của biểu mẫu.
    let field_names: HashSet<String> = fields.iter().map(|x| format!("f{}", x.col.id)).collect();
    for fl in &form.files {
        if !field_names.contains(&fl.field) {
            return Err(pf_bad("Tệp gửi lên không thuộc trường nào của biểu mẫu"));
        }
    }
    let mut input = Map::new();
    let mut pending_files: Vec<(i64, Vec<(usize, String)>)> = vec![];
    // Trường đang ẩn theo điều kiện: bỏ qua cả giá trị lẫn yêu cầu bắt buộc.
    let shown = pf_visible(&fields, &form.fields);
    for x in fields.iter().filter(|x| shown.contains(&x.col.id)) {
        let c = &x.col;
        let name = format!("f{}", c.id);
        if c.ty == "file" {
            let idxs: Vec<usize> = form.files.iter().enumerate().filter(|(_, fl)| fl.field == name).map(|(i, _)| i).collect();
            let max = c.opt_i("max_files").filter(|n| *n > 0).unwrap_or(3).min(PF_MAX_FILES_TOTAL as i64) as usize;
            if idxs.len() > max {
                return Err(pf_bad(&format!("\"{}\": tối đa {max} tệp", x.label)));
            }
            let mut okf = vec![];
            for i in idxs {
                let nm = pf_check_file(&form.files[i])?;
                okf.push((i, nm));
            }
            if x.required && okf.is_empty() {
                return Err(pf_bad(&format!("Vui lòng đính kèm \"{}\"", x.label)));
            }
            if !okf.is_empty() {
                pending_files.push((c.id, okf));
            }
            continue;
        }
        let vals: Vec<String> = form.fields.iter().filter(|(k, _)| *k == name).map(|(_, v)| v.clone()).collect();
        let v: Value = if c.ty == "multiselect" {
            if vals.len() > 1 {
                Value::Array(vals.iter().map(|s| json!(s)).collect())
            } else if vals.len() == 1 {
                json!(vals[0].trim())
            } else {
                Value::Null
            }
        } else {
            vals.first().map(|s| json!(s.trim())).unwrap_or(Value::Null)
        };
        if c.ty == "longtext" {
            if let Some(s) = v.as_str() {
                if s.chars().count() > 5000 {
                    return Err(pf_bad(&format!("\"{}\" tối đa 5.000 ký tự", x.label)));
                }
            }
        }
        let empty = matches!(&v, Value::Null) || matches!(&v, Value::String(s) if s.is_empty()) || matches!(&v, Value::Array(a) if a.is_empty());
        if x.required && empty {
            return Err(pf_bad(&format!("Vui lòng nhập \"{}\"", x.label)));
        }
        if c.ty == "checkbox" && x.required {
            let s = v.as_str().unwrap_or("").to_lowercase();
            if !matches!(s.as_str(), "1" | "true" | "on" | "có") {
                return Err(pf_bad(&format!("Vui lòng đánh dấu \"{}\"", x.label)));
            }
        }
        let skip = matches!(&v, Value::Null) || matches!(&v, Value::String(s) if s.is_empty());
        if !skip {
            input.insert(key(c.id), v);
        }
    }

    assert_capacity(&db, tid, 1).await?;
    let skip_req: HashSet<i64> = fields.iter().filter(|x| x.col.ty == "file").map(|x| x.col.id).collect();
    let data = prepare(&db, None, &cols, &Value::Object(input), PrepOpts { current: None, partial: false, lenient: false, skip_required: Some(&skip_req) }, None, None).await?;
    let note = format!("Gửi qua biểu mẫu công khai “{}”", vs(&f, "name"));
    let rid = insert_record(&db, None, tid, &cols, &data, "form", Some(fid), Some(&note)).await?;
    if !pending_files.is_empty() {
        let mut d2 = data.clone();
        for (cid, list) in &pending_files {
            let mut fids = vec![];
            for (i, nm) in list {
                let id = pf_store_file(&db, &form.files[*i], nm, rid).await?;
                fids.push(json!(id));
            }
            d2.insert(key(*cid), Value::Array(fids));
        }
        let (sdata, search, _label) = index_of(&db, &cols, &d2).await;
        run(
            &db,
            "UPDATE tbl_records SET data = ?, sdata = ?, search_text = ? WHERE id = ?",
            &[P::S(Value::Object(d2).to_string()), P::S(Value::Object(sdata).to_string()), P::S(search), P::I(rid)],
        )
        .await?;
    }
    run(&db, "UPDATE tbl_forms SET submissions = submissions + 1, last_submit_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(fid)]).await?;
    pf_audit_anon(&db, "tables.form.submit", "tables_record", Some(rid), &format!("Nhận phản hồi biểu mẫu công khai #{fid} (bản ghi #{rid} của bảng #{tid})")).await;

    // Báo người quản lý bảng: gộp — mỗi người chỉ giữ một thông báo chưa đọc cho mỗi biểu mẫu.
    let pending: HashSet<i64> = all(&db, "SELECT user_id FROM notifications WHERE type = 'tables.form' AND entity = 'tables_form' AND entity_id = ? AND is_read = 0", &[P::I(fid)]).await.iter().map(|r| vi(r, "user_id")).collect();
    let to: Vec<i64> = pf_manager_ids(&db, &t).await.into_iter().filter(|id| !pending.contains(id)).collect();
    for uid in &to {
        let _ = run(
            &db,
            "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'tables.form', ?, ?, ?, 'tables_form', ?, NULL, 0, ?, 0)",
            &[
                P::I(*uid),
                P::S(format!("Biểu mẫu “{}” có phản hồi mới", vs(&f, "name"))),
                P::S(format!("Bảng dữ liệu: {}. Mở bảng để xem các phản hồi mới.", vs(&t, "name"))),
                P::S(format!("/tables/{tid}?record={rid}")),
                P::I(fid),
                P::S(now_ts()),
            ],
        )
        .await;
    }
    let rec = get_record_row(&db, tid, rid).await.unwrap_or(Value::Null);
    st.events.emit(
        "tables.record.created",
        json!({ "id": rid, "type": "tables.record", "table_id": tid, "table_name": vs(&t, "name"), "title": vs(&rec, "label"), "actor_id": Value::Null, "source": "form", "form_id": fid }),
    );
    let now = now_ts();
    let code = format!("{}{}{}-{rid}", now.get(0..4).unwrap_or(""), now.get(5..7).unwrap_or(""), now.get(8..10).unwrap_or(""));
    Ok(Json(json!({ "ok": true, "thanks": thanks, "code": code })).into_response())
}

// Nhật ký cho hành động ẩn danh (user_id NULL) — khớp audit.log({ user: null }) của Node.
async fn pf_audit_anon(db: &SqlitePool, action: &str, entity: &str, id: Option<i64>, summary: &str) {
    let _ = run(
        db,
        "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (NULL, ?, ?, ?, ?, NULL, ?)",
        &[P::S(action.into()), P::S(entity.into()), pi(id), P::S(summary.chars().take(500).collect()), P::S(now_ts())],
    )
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(len: usize) -> PfFile {
        PfFile { field: "f1".into(), filename: "a.pdf".into(), mime: "application/pdf".into(), data: vec![0u8; len] }
    }
    fn body(files: Vec<PfFile>, fields: Vec<(String, String)>) -> PfBody {
        PfBody { fields, files }
    }

    #[test]
    fn bieu_mau_cong_khai_gioi_han_moi_tep() {
        // Đúng 5 MB được nhận; hơn 1 byte → 413 như Node (multer LIMIT_FILE_SIZE).
        assert!(pf_check_limits(&body(vec![file(PF_MAX_FILE)], vec![])).is_ok());
        let e = pf_check_limits(&body(vec![file(PF_MAX_FILE + 1)], vec![])).unwrap_err();
        assert_eq!(e, (StatusCode::PAYLOAD_TOO_LARGE, "Mỗi tệp tối đa 5 MB".to_string()));
    }

    #[test]
    fn bieu_mau_cong_khai_gioi_han_tong_so_tep() {
        // 5 tệp được nhận; tệp thứ 6 → 400 như Node (multer LIMIT_FILE_COUNT).
        assert!(pf_check_limits(&body((0..5).map(|_| file(10)).collect(), vec![])).is_ok());
        let e = pf_check_limits(&body((0..7).map(|_| file(10)).collect(), vec![])).unwrap_err();
        assert_eq!(e, (StatusCode::BAD_REQUEST, "Tối đa 5 tệp mỗi lần gửi".to_string()));
        // Tệp quá cỡ đứng trước tệp thứ 6 → báo lỗi kích thước trước (theo thứ tự nhận).
        let mut files: Vec<PfFile> = (0..7).map(|_| file(10)).collect();
        files[1] = file(PF_MAX_FILE + 1);
        assert_eq!(pf_check_limits(&body(files, vec![])).unwrap_err().0, StatusCode::PAYLOAD_TOO_LARGE);
    }

    #[test]
    fn bieu_mau_cong_khai_gioi_han_truong() {
        let long = "x".repeat(PF_MAX_FIELD_BYTES + 1);
        let e = pf_check_limits(&body(vec![], vec![("f2".into(), long)])).unwrap_err();
        assert_eq!(e, (StatusCode::BAD_REQUEST, "Nội dung một trường quá dài".to_string()));
        let many: Vec<(String, String)> = (0..=PF_MAX_FIELDS).map(|i| (format!("f{i}"), "x".into())).collect();
        let e = pf_check_limits(&body(vec![], many)).unwrap_err();
        assert_eq!(e, (StatusCode::BAD_REQUEST, "Dữ liệu gửi lên vượt giới hạn cho phép".to_string()));
        assert!(pf_check_limits(&body(vec![], vec![("f2".into(), "x".repeat(PF_MAX_FIELD_BYTES))])).is_ok());
    }

    #[test]
    fn truong_co_dieu_kien_chi_hien_khi_truong_nguon_dung_gia_tri() {
        let col = |id: i64| Col { id, name: "c".into(), ty: "text".into(), required: false, is_primary: false, hidden: false, description: None, width: None, options: Map::new(), calc: None };
        let field = |id: i64, show_if: Option<(i64, &str)>| PfField { col: col(id), label: "x".into(), required: false, help: String::new(), show_if: show_if.map(|(a, b)| (a, b.to_string())) };
        let fields = vec![field(1, None), field(2, Some((1, "Có"))), field(3, Some((2, "1")))];
        let sent = |v: &[(&str, &str)]| v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>();
        assert_eq!(pf_visible(&fields, &sent(&[("f1", "Có"), ("f2", "1")])), [1, 2, 3].into_iter().collect());
        // Trường 2 ẩn thì trường 3 phụ thuộc nó cũng ẩn, dù trình duyệt vẫn gửi giá trị.
        assert_eq!(pf_visible(&fields, &sent(&[("f1", "Không"), ("f2", "1")])), [1].into_iter().collect());
    }
}
