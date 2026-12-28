//! groups — nhóm người dùng ngoài phòng ban (tổ công tác, ban chỉ đạo, hội đồng…), khớp `server/core/groups.js`.
//!
//! Nhóm mang vai trò là ĐƯỜNG CẤP QUYỀN THỨ HAI, nên chặt hơn bản Node:
//!   * thêm người mới vào nhóm ĐANG MANG VAI TRÒ cần `admin.roles.manage` — người quản lý nhóm (hay người chỉ
//!     có `admin.groups.manage`) không tự phát quyền được, kể cả cho chính mình;
//!   * vai trò `admin` và vai trò mang `*` không bao giờ gán được cho nhóm;
//!   * nhóm hết thời hạn thì không còn cấp quyền (xử lý trong `platform_core::rbac`).

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, put};
use axum::{Json, Router};
use platform_core::{PgPool, User};
use serde_json::{json, Value};
use std::collections::HashMap;

use crate::account::{audit, run};
use crate::auth::{csrf_ok, err, AuthUser};
use crate::tables_svc::{all, count, now_ts, one, P};
use crate::AppState;

const PERM_MANAGE: &str = "admin.groups.manage";
const PERM_ROLES: &str = "admin.roles.manage";
const KINDS: &[(&str, &str)] = &[("taskforce", "Tổ công tác"), ("steering", "Ban chỉ đạo"), ("council", "Hội đồng"), ("committee", "Tiểu ban"), ("other", "Nhóm khác")];

type Out = Result<Response, Response>;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/groups", get(list).post(create))
        .route("/api/groups/kinds", get(kinds))
        .route("/api/groups/{id}", get(detail).put(update).delete(remove))
        .route("/api/groups/{id}/members", get(members).post(add))
        .route("/api/groups/{id}/members/{uid}", delete(remove_member))
        .route("/api/groups/{id}/roles", put(set_roles_route))
}

fn bad(m: &str) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
/// Lỗi nhập liệu kèm tên trường, cùng dạng `validate` của Node.
fn bad_field(key: &str, m: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": m, "details": { (key): m } }))).into_response()
}
fn forb(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
fn nf() -> Response {
    err(StatusCode::NOT_FOUND, "Không tìm thấy nhóm")
}
fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn csrf(h: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(h) {
        Ok(())
    } else {
        Err(forb("Yêu cầu không hợp lệ (CSRF)"))
    }
}
fn ip_of(h: &HeaderMap) -> String {
    h.get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("").to_string()
}

async fn is_guest(db: &PgPool, uid: i64) -> bool {
    count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND account_type = 'guest'", &[P::I(uid)]).await > 0
}
async fn member_role(db: &PgPool, gid: i64, uid: i64) -> Option<String> {
    one(db, "SELECT role FROM user_group_members WHERE group_id = ? AND user_id = ?", &[P::I(gid), P::I(uid)])
        .await
        .map(|r| r["role"].as_str().unwrap_or("member").to_string())
}
async fn can_manage(db: &PgPool, u: &User, gid: i64) -> bool {
    u.can(PERM_MANAGE) || member_role(db, gid, u.id).await.as_deref() == Some("manager")
}
async fn has_roles(db: &PgPool, gid: i64) -> bool {
    count(db, "SELECT COUNT(*) FROM user_group_roles WHERE group_id = ?", &[P::I(gid)]).await > 0
}

/// Nhóm người này được xem (khách: chỉ nhóm của mình). Không xem được thì trả 404 như không tồn tại.
async fn load(db: &PgPool, u: &User, raw: &str) -> Result<(i64, Value), Response> {
    let id: i64 = raw.parse().map_err(|_| nf())?;
    let g = one(db, "SELECT * FROM user_groups WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(nf)?;
    if is_guest(db, u.id).await && member_role(db, id, u.id).await.is_none() {
        return Err(nf());
    }
    Ok((id, g))
}

async fn decorate(db: &PgPool, u: &User, mut g: Value) -> Value {
    let id = g["id"].as_i64().unwrap_or(0);
    let kind = g["kind"].as_str().unwrap_or("").to_string();
    let label = KINDS.iter().find(|(k, _)| *k == kind).map(|(_, l)| l.to_string()).unwrap_or(kind);
    let members = count(
        db,
        "SELECT COUNT(*) FROM user_group_members m JOIN users us ON us.id = m.user_id WHERE m.group_id = ? AND us.deleted_at IS NULL AND us.status = 'active'",
        &[P::I(id)],
    )
    .await;
    let managers: Vec<Value> = all(db, "SELECT user_id FROM user_group_members WHERE group_id = ? AND role = 'manager'", &[P::I(id)]).await.into_iter().map(|r| r["user_id"].clone()).collect();
    let roles = all(db, "SELECT r.code, r.name FROM user_group_roles gr JOIN roles r ON r.id = gr.role_id WHERE gr.group_id = ? ORDER BY r.id", &[P::I(id)]).await;
    let mine = member_role(db, id, u.id).await;
    let manage = can_manage(db, u, id).await;
    if let Some(o) = g.as_object_mut() {
        o.insert("kind_label".into(), json!(label));
        o.insert("member_count".into(), json!(members));
        o.insert("manager_ids".into(), json!(managers));
        o.insert("roles".into(), json!(roles));
        o.insert("my_role".into(), json!(mine));
        o.insert("can_manage".into(), json!(manage));
    }
    g
}

async fn member_rows(db: &PgPool, gid: i64, active_only: bool) -> Vec<Value> {
    let extra = if active_only { "AND u.status = 'active'" } else { "" };
    all(
        db,
        &format!(
            "SELECT m.user_id, m.role, m.position, m.added_at, u.full_name, u.username, u.title, u.status, u.account_type, u.department_id, d.name AS department_name \
             FROM user_group_members m JOIN users u ON u.id = m.user_id LEFT JOIN departments d ON d.id = u.department_id \
             WHERE m.group_id = ? AND u.deleted_at IS NULL {extra} ORDER BY CASE m.role WHEN 'manager' THEN 0 ELSE 1 END, u.full_name"
        ),
        &[P::I(gid)],
    )
    .await
}

fn id_list(v: Option<&Value>) -> Vec<i64> {
    let mut out: Vec<i64> = vec![];
    for x in v.and_then(Value::as_array).into_iter().flatten() {
        if let Some(n) = x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())) {
            if !out.contains(&n) {
                out.push(n);
            }
        }
    }
    out
}

/// Thêm / đổi vai trò trong nhóm cho danh sách người (bỏ qua id không tồn tại). Trả số dòng đổi.
async fn add_members(db: &PgPool, gid: i64, ids: &[i64], role: &str, actor: i64) -> Result<i64, Response> {
    let mut n = 0;
    for uid in ids {
        if count(db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(*uid)]).await == 0 {
            continue;
        }
        match member_role(db, gid, *uid).await {
            Some(cur) if cur != role => {
                run(db, "UPDATE user_group_members SET role = ? WHERE group_id = ? AND user_id = ?", &[P::S(role.into()), P::I(gid), P::I(*uid)]).await?;
                n += 1;
            }
            Some(_) => {}
            None => {
                run(db, "INSERT INTO user_group_members (group_id, user_id, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)", &[P::I(gid), P::I(*uid), P::S(role.into()), P::I(actor), P::S(now_ts())]).await?;
                n += 1;
            }
        }
    }
    Ok(n)
}

/// Chốt leo thang quyền: đưa người MỚI vào nhóm mang vai trò là cấp quyền.
async fn guard_new_members(db: &PgPool, u: &User, gid: i64, ids: &[i64], will_have_roles: bool) -> Result<(), Response> {
    if u.can(PERM_ROLES) || !(will_have_roles || has_roles(db, gid).await) {
        return Ok(());
    }
    for uid in ids {
        if member_role(db, gid, *uid).await.is_none() {
            return Err(forb("Nhóm này đang cấp quyền cho thành viên: chỉ người có quyền phân vai trò được thêm người vào nhóm"));
        }
    }
    Ok(())
}

/// Đổi tập vai trò của nhóm (chỉ người có `admin.roles.manage`).
async fn check_roles(db: &PgPool, u: &User, codes: &Value) -> Result<Vec<i64>, Response> {
    if !u.can(PERM_ROLES) {
        return Err(forb("Bạn không có quyền gán vai trò cho nhóm"));
    }
    let Some(list) = codes.as_array() else { return Err(bad("Danh sách vai trò không hợp lệ")) };
    let mut ids = vec![];
    for code in list.iter().filter_map(Value::as_str) {
        let row = one(
            db,
            "SELECT r.id, (SELECT COUNT(*) FROM role_permissions p WHERE p.role_id = r.id AND p.perm_code = '*') AS star FROM roles r WHERE r.code = ? AND r.code <> 'admin'",
            &[P::S(code.into())],
        )
        .await;
        let Some(row) = row else { continue };
        if row["star"].as_i64().unwrap_or(0) > 0 {
            return Err(bad("Không gán được vai trò có toàn quyền cho nhóm"));
        }
        let id = row["id"].as_i64().unwrap_or(0);
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    Ok(ids)
}
/// Gán vai trò cho nhóm đang có người cũng là cấp quyền cho chính mình nếu mình là thành viên: ghi nhật ký đủ.
async fn write_roles(db: &PgPool, gid: i64, ids: &[i64]) -> Result<(), Response> {
    run(db, "DELETE FROM user_group_roles WHERE group_id = ?", &[P::I(gid)]).await?;
    for r in ids {
        run(db, "INSERT OR IGNORE INTO user_group_roles (group_id, role_id) VALUES (?, ?)", &[P::I(gid), P::I(*r)]).await?;
    }
    Ok(())
}

fn valid_date(s: &str) -> bool {
    let p: Vec<&str> = s.split('-').collect();
    if s.len() != 10 || p.len() != 3 {
        return false;
    }
    let (Ok(y), Ok(m), Ok(d)) = (p[0].parse::<i32>(), p[1].parse::<u8>(), p[2].parse::<u8>()) else { return false };
    time::Month::try_from(m).is_ok_and(|m| time::Date::from_calendar_date(y, m, d).is_ok())
}

/// Trường của nhóm có trong thân yêu cầu, đã kiểm. `partial` = sửa (không bắt buộc tên).
fn fields(b: &Value, partial: bool) -> Result<Vec<(&'static str, P)>, Response> {
    let mut out = vec![];
    for (key, label, max) in [("name", "Tên nhóm", 200), ("code", "code", 40), ("description", "description", 2000), ("decision_ref", "decision_ref", 200)] {
        let Some(v) = b.get(key) else {
            if key == "name" && !partial {
                return Err(bad_field("name", "Tên nhóm là bắt buộc"));
            }
            continue;
        };
        let s = match v {
            Value::Null => String::new(),
            Value::String(s) => s.trim().to_string(),
            other => other.to_string(),
        };
        if key == "name" && s.is_empty() {
            return Err(bad_field("name", "Tên nhóm là bắt buộc"));
        }
        if s.chars().count() > max {
            return Err(bad_field(key, &format!("{label} tối đa {max} ký tự")));
        }
        out.push((key, if s.is_empty() { P::N } else { P::S(s) }));
    }
    if let Some(v) = b.get("kind").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        let k = v.as_str().filter(|k| KINDS.iter().any(|(c, _)| c == k)).ok_or_else(|| bad_field("kind", "Loại nhóm không hợp lệ"))?;
        out.push(("kind", P::S(k.into())));
    }
    for key in ["start_date", "end_date"] {
        let Some(v) = b.get(key) else { continue };
        let s = v.as_str().unwrap_or("");
        if v.is_null() || s.is_empty() {
            out.push((key, P::N));
            continue;
        }
        let d: String = s.chars().take(10).collect();
        if !valid_date(&d) {
            return Err(bad_field(key, &format!("{key} không phải ngày hợp lệ")));
        }
        out.push((key, P::S(d)));
    }
    Ok(out)
}
fn text_of<'a>(f: &'a [(&'static str, P)], k: &str) -> Option<&'a str> {
    f.iter().find(|(a, _)| *a == k).and_then(|(_, p)| match p {
        P::S(s) => Some(s.as_str()),
        _ => None,
    })
}
fn check_range(start: Option<&str>, end: Option<&str>) -> Result<(), Response> {
    match (start, end) {
        (Some(s), Some(e)) if !s.is_empty() && !e.is_empty() && e < s => Err(bad("Ngày kết thúc phải sau ngày bắt đầu")),
        _ => Ok(()),
    }
}

/// Nhóm người dùng cho `/api/search` (Node: `ctx.groups.list(user, { q })`): khách chỉ thấy nhóm của mình.
pub(crate) async fn search(db: &PgPool, u: &User, q: &str) -> Vec<Value> {
    let mut wh = vec!["g.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if is_guest(db, u.id).await {
        wh.push("EXISTS (SELECT 1 FROM user_group_members m WHERE m.group_id = g.id AND m.user_id = ?)".into());
        ps.push(P::I(u.id));
    }
    let like = format!("%{q}%");
    wh.push("(g.name LIKE ? OR g.code LIKE ?)".into());
    ps.push(P::S(like.clone()));
    ps.push(P::S(like));
    let rows = all(db, &format!("SELECT g.* FROM user_groups g WHERE {} ORDER BY g.name", wh.join(" AND ")), &ps).await;
    let mut out = vec![];
    for g in rows {
        let g = decorate(db, u, g).await;
        out.push(json!({
            "type": "Nhóm", "title": g["name"],
            "subtitle": format!("{}, {} thành viên", g["kind_label"].as_str().unwrap_or(""), g["member_count"]),
            "link": format!("/directory?tab=groups&group={}", g["id"]),
        }));
    }
    out
}

// ── Tuyến ──────────────────────────────────────────────────────────────────────────────────
async fn kinds(AuthUser(_u): AuthUser) -> Out {
    ok(Value::Array(KINDS.iter().map(|(v, l)| json!({ "value": v, "label": l })).collect()))
}

async fn list(State(st): State<AppState>, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let db = &st.pg;
    let mut wh = vec!["g.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if q.get("mine").map(String::as_str) == Some("1") || is_guest(db, u.id).await {
        wh.push("EXISTS (SELECT 1 FROM user_group_members m WHERE m.group_id = g.id AND m.user_id = ?)".into());
        ps.push(P::I(u.id));
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        let like = format!("%{}%", s.chars().take(100).collect::<String>());
        wh.push("(g.name LIKE ? OR g.code LIKE ?)".into());
        ps.push(P::S(like.clone()));
        ps.push(P::S(like));
    }
    let rows = all(db, &format!("SELECT g.* FROM user_groups g WHERE {} ORDER BY g.name", wh.join(" AND ")), &ps).await;
    let mut out = vec![];
    for g in rows {
        out.push(decorate(db, &u, g).await);
    }
    ok(Value::Array(out))
}

async fn detail(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (gid, g) = load(&st.pg, &u, &id).await?;
    let mut g = decorate(&st.pg, &u, g).await;
    g["members"] = Value::Array(member_rows(&st.pg, gid, false).await);
    ok(g)
}

async fn members(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>) -> Out {
    let (gid, _) = load(&st.pg, &u, &id).await?;
    ok(Value::Array(member_rows(&st.pg, gid, q.get("all").map(String::as_str) != Some("1")).await))
}

async fn create(State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    if !u.can(PERM_MANAGE) {
        return Err(forb("Bạn không có quyền tạo nhóm người dùng"));
    }
    let db = &st.pg;
    let mut f = fields(&b, false)?;
    check_range(text_of(&f, "start_date"), text_of(&f, "end_date"))?;
    // Kiểm quyền gán vai trò TRƯỚC khi ghi bất cứ thứ gì.
    let roles = match b.get("roles").and_then(Value::as_array) {
        Some(a) if !a.is_empty() => Some(check_roles(db, &u, &b["roles"]).await?),
        _ => None,
    };
    if text_of(&f, "kind").is_none() {
        f.push(("kind", P::S("taskforce".into())));
    }
    let ts = now_ts();
    f.push(("created_by", P::I(u.id)));
    f.push(("created_at", P::S(ts.clone())));
    f.push(("updated_at", P::S(ts)));
    let cols: Vec<&str> = f.iter().map(|(k, _)| *k).collect();
    let marks = vec!["?"; cols.len()].join(", ");
    let name = text_of(&f, "name").unwrap_or("").to_string();
    let row = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!("INSERT INTO user_groups ({}) VALUES ({marks}) RETURNING id", cols.join(", "))));
    let mut q = row;
    for (_, p) in &f {
        q = match p {
            P::I(i) => q.bind(*i),
            P::R(r) => q.bind(*r),
            P::S(s) => q.bind(s.clone()),
            P::N => q.bind(Option::<String>::None),
        };
    }
    let gid = q.fetch_one(db).await.map_err(|e| {
        tracing::error!("groups: {e}");
        err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
    })?;
    add_members(db, gid, &id_list(b.get("member_ids")), "member", u.id).await?;
    add_members(db, gid, &id_list(b.get("manager_ids")), "manager", u.id).await?;
    if let Some(r) = roles {
        write_roles(db, gid, &r).await?;
    }
    audit(db, Some(u.id), "group.create", "user_group", Some(gid), &format!("Tạo nhóm {name}"), &ip_of(&h)).await;
    ok(json!({ "id": gid }))
}

async fn update(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let (gid, g) = load(db, &u, &id).await?;
    if !can_manage(db, &u, gid).await {
        return Err(forb("Bạn không có quyền sửa nhóm này"));
    }
    let mut f = fields(&b, true)?;
    let manage_all = u.can(PERM_MANAGE);
    if !manage_all {
        // Người quản lý nhóm không đổi loại nhóm, cũng không tự nới thời hạn cấp quyền của nhóm.
        let granting = has_roles(db, gid).await && !u.can(PERM_ROLES);
        f.retain(|(k, _)| *k != "kind" && !(granting && matches!(*k, "start_date" | "end_date")));
    }
    let merged = |k: &str| text_of(&f, k).map(String::from).or_else(|| if f.iter().any(|(a, _)| *a == k) { None } else { g[k].as_str().map(String::from) });
    check_range(merged("start_date").as_deref(), merged("end_date").as_deref())?;
    // Kiểm hết mọi quyền trước, rồi mới ghi.
    let roles = match b.get("roles").filter(|v| v.is_array()) {
        Some(v) => Some(check_roles(db, &u, v).await?),
        None => None,
    };
    let members_change = b.get("member_ids").is_some_and(Value::is_array) || b.get("manager_ids").is_some_and(Value::is_array);
    let mut plan: Option<(Vec<i64>, Vec<i64>, Vec<i64>)> = None;
    if members_change {
        let current = member_rows(db, gid, false).await;
        let ids_of = |role: &str| current.iter().filter(|m| m["role"].as_str().unwrap_or("member") == role).filter_map(|m| m["user_id"].as_i64()).collect::<Vec<_>>();
        let managers = if b.get("manager_ids").is_some_and(Value::is_array) { id_list(b.get("manager_ids")) } else { ids_of("manager") };
        let plain: Vec<i64> = if b.get("member_ids").is_some_and(Value::is_array) { id_list(b.get("member_ids")) } else { ids_of("member") }.into_iter().filter(|i| !managers.contains(i)).collect();
        if !manage_all && !managers.contains(&u.id) {
            return Err(bad("Không thể tự gỡ mình khỏi vai trò người quản lý nhóm"));
        }
        let all_ids: Vec<i64> = managers.iter().chain(plain.iter()).copied().collect();
        guard_new_members(db, &u, gid, &all_ids, roles.as_ref().is_some_and(|r| !r.is_empty())).await?;
        let gone: Vec<i64> = current.iter().filter_map(|m| m["user_id"].as_i64()).filter(|i| !all_ids.contains(i)).collect();
        plan = Some((plain, managers, gone));
    }
    if !f.is_empty() {
        let set: Vec<String> = f.iter().map(|(k, _)| format!("{k} = ?")).collect();
        let mut ps: Vec<P> = f.iter().map(|(_, p)| p.clone()).collect();
        ps.push(P::S(now_ts()));
        ps.push(P::I(gid));
        run(db, &format!("UPDATE user_groups SET {}, updated_at = ? WHERE id = ?", set.join(", ")), &ps).await?;
    }
    if let Some((plain, managers, gone)) = plan {
        for uid in gone {
            run(db, "DELETE FROM user_group_members WHERE group_id = ? AND user_id = ?", &[P::I(gid), P::I(uid)]).await?;
        }
        add_members(db, gid, &plain, "member", u.id).await?;
        add_members(db, gid, &managers, "manager", u.id).await?;
    }
    if let Some(r) = roles {
        write_roles(db, gid, &r).await?;
    }
    let name = g["name"].as_str().unwrap_or("");
    let roles_note = b.get("roles").map(|r| format!(", vai trò {r}")).unwrap_or_default();
    audit(db, Some(u.id), "group.update", "user_group", Some(gid), &format!("Cập nhật nhóm {name}{roles_note}"), &ip_of(&h)).await;
    ok(json!({ "ok": true }))
}

async fn remove(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let (gid, g) = load(&st.pg, &u, &id).await?;
    if !u.can(PERM_MANAGE) {
        return Err(forb("Bạn không có quyền xóa nhóm"));
    }
    run(&st.pg, "UPDATE user_groups SET deleted_at = ? WHERE id = ?", &[P::S(now_ts()), P::I(gid)]).await?;
    audit(&st.pg, Some(u.id), "group.delete", "user_group", Some(gid), &format!("Xóa nhóm {}", g["name"].as_str().unwrap_or("")), &ip_of(&h)).await;
    ok(json!({ "ok": true }))
}

async fn add(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let (gid, g) = load(db, &u, &id).await?;
    if !can_manage(db, &u, gid).await {
        return Err(forb("Bạn không có quyền sửa thành viên nhóm này"));
    }
    let role = if b["role"].as_str() == Some("manager") { "manager" } else { "member" };
    let ids = if b.get("user_ids").is_some_and(Value::is_array) { id_list(b.get("user_ids")) } else { id_list(Some(&json!([b["user_id"]]))) };
    guard_new_members(db, &u, gid, &ids, false).await?;
    let n = add_members(db, gid, &ids, role, u.id).await?;
    if let (Some(pos), [one_id]) = (b.get("position"), ids.as_slice()) {
        let pos: String = pos.as_str().unwrap_or("").chars().take(100).collect();
        run(db, "UPDATE user_group_members SET position = ? WHERE group_id = ? AND user_id = ?", &[if pos.is_empty() { P::N } else { P::S(pos) }, P::I(gid), P::I(*one_id)]).await?;
    }
    let who = ids.iter().map(|i| format!("#{i}")).collect::<Vec<_>>().join(", ");
    audit(db, Some(u.id), "group.members_add", "user_group", Some(gid), &format!("Thêm {n} thành viên ({who}) vào nhóm {}", g["name"].as_str().unwrap_or("")), &ip_of(&h)).await;
    ok(json!({ "ok": true, "added": n }))
}

async fn remove_member(State(st): State<AppState>, AuthUser(u): AuthUser, Path((id, uid)): Path<(String, String)>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let (gid, g) = load(db, &u, &id).await?;
    let uid: i64 = uid.parse().map_err(|_| bad("Người dùng không hợp lệ"))?;
    if !can_manage(db, &u, gid).await {
        return Err(forb("Bạn không có quyền sửa thành viên nhóm này"));
    }
    if uid == u.id && !u.can(PERM_MANAGE) {
        return Err(bad("Không thể tự gỡ mình khỏi nhóm đang quản lý"));
    }
    if run(db, "DELETE FROM user_group_members WHERE group_id = ? AND user_id = ?", &[P::I(gid), P::I(uid)]).await? == 0 {
        return Err(err(StatusCode::NOT_FOUND, "Người này không thuộc nhóm"));
    }
    audit(db, Some(u.id), "group.members_remove", "user_group", Some(gid), &format!("Gỡ thành viên #{uid} khỏi nhóm {}", g["name"].as_str().unwrap_or("")), &ip_of(&h)).await;
    ok(json!({ "ok": true }))
}

async fn set_roles_route(State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let db = &st.pg;
    let (gid, g) = load(db, &u, &id).await?;
    let ids = check_roles(db, &u, &b["roles"]).await?;
    write_roles(db, gid, &ids).await?;
    audit(db, Some(u.id), "group.roles", "user_group", Some(gid), &format!("Gán {} vai trò cho nhóm {}", ids.len(), g["name"].as_str().unwrap_or("")), &ip_of(&h)).await;
    ok(json!({ "ok": true, "roles": ids.len() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    /// CSDL thật từ migration: vai trò `ketoan` (quyền `payroll.manage`), nhóm 1 mang vai trò đó; người 2 là
    /// quản lý nhóm, người 3 chỉ có `admin.groups.manage`, người 4 là người ngoài.
    async fn setup() -> PgPool {
        let db = SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO users (id, username, full_name, status) VALUES (1,'a','A','active'), (2,'b','B','active'), (3,'c','C','active'), (4,'d','D','active')",
            "INSERT OR IGNORE INTO permissions (code, module, name) VALUES ('*','core','Toàn quyền'), ('payroll.manage','payroll','Lương')",
            "INSERT INTO roles (id, code, name) VALUES (90,'ketoan','Kế toán'), (91,'sieu','Siêu'), (92,'admin','Quản trị') ON CONFLICT DO NOTHING",
            "INSERT OR IGNORE INTO role_permissions (role_id, perm_code) VALUES (90,'payroll.manage'), (91,'*')",
            "INSERT INTO user_groups (id, name, kind) VALUES (1,'Tổ thử','taskforce')",
            "INSERT INTO user_group_members (group_id, user_id, role) VALUES (1, 2, 'manager')",
            "INSERT INTO user_group_roles (group_id, role_id) VALUES (1, 90)",
        ] {
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        db
    }
    fn user(id: i64, perms: &[&str]) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    #[tokio::test]
    async fn khong_co_quyen_phan_vai_tro_thi_khong_dua_nguoi_vao_nhom_co_quyen() {
        let db = setup().await;
        // Người quản lý nhóm (không quyền hệ thống) và người chỉ quản lý nhóm người dùng đều bị chặn,
        // kể cả khi tự thêm chính mình.
        assert!(guard_new_members(&db, &user(2, &[]), 1, &[4], false).await.is_err());
        assert!(guard_new_members(&db, &user(3, &[PERM_MANAGE]), 1, &[3], false).await.is_err());
        // Người đã ở trong nhóm (đổi vai trò trong nhóm) thì không phải cấp quyền mới.
        assert!(guard_new_members(&db, &user(2, &[]), 1, &[2], false).await.is_ok());
        assert!(guard_new_members(&db, &user(3, &[PERM_MANAGE, PERM_ROLES]), 1, &[4], false).await.is_ok());
    }

    #[tokio::test]
    async fn thanh_vien_thua_huong_quyen_nhom_con_hieu_luc_va_khong_bao_gio_len_toan_quyen() {
        let db = setup().await;
        add_members(&db, 1, &[4], "member", 1).await.unwrap();
        let u = platform_core::rbac::load_user(&db, 4).await.unwrap().unwrap();
        assert!(u.can("payroll.manage") && !u.is_admin);
        // Vai trò mang `*` hay `admin` chèn thẳng vào CSDL cũng không làm thành viên lên toàn quyền.
        sqlx::query("INSERT INTO user_group_roles (group_id, role_id) SELECT 1, id FROM roles WHERE code IN ('sieu','admin')").execute(&db).await.unwrap();
        assert!(!platform_core::rbac::load_user(&db, 4).await.unwrap().unwrap().is_admin);
        // Nhóm hết thời hạn ⇒ mất quyền thừa hưởng.
        sqlx::query("UPDATE user_groups SET end_date = '2000-01-01' WHERE id = 1").execute(&db).await.unwrap();
        assert!(!platform_core::rbac::load_user(&db, 4).await.unwrap().unwrap().can("payroll.manage"));
    }

    #[tokio::test]
    async fn khong_gan_duoc_vai_tro_toan_quyen_cho_nhom() {
        let db = setup().await;
        let boss = user(1, &[PERM_ROLES]);
        assert!(check_roles(&db, &boss, &json!(["sieu"])).await.is_err());
        assert_eq!(check_roles(&db, &boss, &json!(["admin", "ketoan"])).await.unwrap(), vec![90]);
        assert!(check_roles(&db, &user(3, &[PERM_MANAGE]), &json!(["ketoan"])).await.is_err());
    }
}
