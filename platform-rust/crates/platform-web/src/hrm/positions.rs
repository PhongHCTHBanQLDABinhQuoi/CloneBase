//! hrm::positions — DANH MỤC VỊ TRÍ VIỆC LÀM (NĐ 106/2020/NĐ-CP) + ĐỊNH BIÊN THEO PHÒNG (H3).
//! Port từ `server/modules/hrm/positions.js`. Mã, tên, nhóm (lãnh đạo/chuyên môn/hỗ trợ), bản mô tả
//! công việc, khung năng lực, chức danh nghề nghiệp tương ứng; định biên theo PHÒNG CẤP CAO NHẤT (tổ
//! thuộc phòng được cộng về phòng); số hiện có tự đếm từ hồ sơ; gán vị trí cho nhiều người; báo cáo
//! thiếu/thừa; xuất CSV (`?format=xlsx` → proxy Node, giống các tuyến xuất khác của `hrm.rs`).
//! Không có kiểm trường nhạy cảm (vị trí việc làm không phải dữ liệu cá nhân).

use super::{bind_one, e, id_param, need_manage, vi, vs, HrmService, Q};
use crate::auth::AuthUser;
use crate::meetings::{bad, csv_response, db_err, guard_csrf, into_resp, not_found, now_str, ok, today_str, Out, R};
use axum::extract::{Extension, Path, Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::User;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

const GROUPS: &[(&str, &str)] = &[("leader", "Lãnh đạo, quản lý"), ("professional", "Chuyên môn, nghiệp vụ"), ("support", "Hỗ trợ, phục vụ")];
fn group_label(k: &str) -> String {
    GROUPS.iter().find(|(c, _)| *c == k).map(|(_, n)| n.to_string()).unwrap_or_default()
}
fn is_valid_group(k: &str) -> bool {
    GROUPS.iter().any(|(c, _)| *c == k)
}

type Svc = Extension<HrmService>;

/// Phòng cấp cao nhất của mỗi phòng (tổ thuộc phòng cộng về phòng) + danh sách phòng gốc.
struct DeptMap {
    top: HashMap<i64, i64>,
    names: HashMap<i64, String>,
    roots: Vec<Value>,
}
async fn top_dept_map(svc: &HrmService) -> R<DeptMap> {
    let tree = svc.rows("SELECT id, parent_id, name, sort_order FROM departments WHERE deleted_at IS NULL", &[]).await?;
    let by_id: HashMap<i64, &Value> = tree.iter().map(|d| (vi(d, "id").unwrap_or(0), d)).collect();
    let mut top = HashMap::new();
    for d in &tree {
        let id = vi(d, "id").unwrap_or(0);
        let mut x = d;
        let mut guard = 0;
        while let Some(p) = vi(x, "parent_id") {
            if guard >= 20 {
                break;
            }
            match by_id.get(&p) {
                Some(next) => {
                    x = next;
                    guard += 1;
                }
                None => break,
            }
        }
        top.insert(id, vi(x, "id").unwrap_or(id));
    }
    let names: HashMap<i64, String> = tree.iter().map(|d| (vi(d, "id").unwrap_or(0), vs(d, "name"))).collect();
    let mut roots: Vec<&Value> = tree.iter().filter(|d| vi(d, "parent_id").map_or(true, |p| !by_id.contains_key(&p))).collect();
    roots.sort_by_key(|d| (vi(d, "sort_order").unwrap_or(0), vi(d, "id").unwrap_or(0)));
    Ok(DeptMap { top, names, roots: roots.into_iter().map(|d| json!({ "id": d["id"], "name": d["name"] })).collect() })
}

/// Danh sách vị trí (mặc định chỉ đang dùng) kèm định biên + số hiện có theo phòng.
async fn positions_list(svc: &HrmService, all: bool) -> R<Vec<Value>> {
    let rows = svc
        .rows(
            &format!(
                "SELECT * FROM hrm_job_positions WHERE deleted_at IS NULL {} \
                 ORDER BY CASE group_kind WHEN 'leader' THEN 0 WHEN 'professional' THEN 1 ELSE 2 END, sort_order, id",
                if all { "" } else { "AND active = 1" }
            ),
            &[],
        )
        .await?;
    if rows.is_empty() {
        return Ok(vec![]);
    }
    let dm = top_dept_map(svc).await?;
    let quotas = svc.rows("SELECT * FROM hrm_job_position_quotas", &[]).await?;
    let people = svc
        .rows(
            "SELECT p.job_position_id, u.department_id FROM hrm_profiles p JOIN users u ON u.id = p.user_id \
             WHERE p.job_position_id IS NOT NULL AND u.deleted_at IS NULL AND u.status = 'active' \
             AND COALESCE(p.work_status, 'working') IN ('working', 'leave')",
            &[],
        )
        .await?;
    let mut out = vec![];
    for mut r0 in rows {
        let pid = vi(&r0, "id").unwrap_or(0);
        // Map(department_id (phòng gốc, 0 = chưa xác định) -> {department_id, quota, current, note})
        let mut by_dept: Vec<(i64, Value)> = vec![];
        let upsert = |by_dept: &mut Vec<(i64, Value)>, dept: i64| -> usize {
            if let Some(i) = by_dept.iter().position(|(d, _)| *d == dept) {
                i
            } else {
                by_dept.push((dept, json!({ "department_id": if dept == 0 { Value::Null } else { json!(dept) }, "quota": Value::Null, "current": 0, "note": Value::Null })));
                by_dept.len() - 1
            }
        };
        for q in quotas.iter().filter(|q| vi(q, "position_id") == Some(pid)) {
            let d = vi(q, "department_id").unwrap_or(0);
            let i = upsert(&mut by_dept, d);
            by_dept[i].1 = json!({ "department_id": d, "quota": q["quota"].clone(), "current": 0, "note": q["note"].clone() });
        }
        for p in people.iter().filter(|p| vi(p, "job_position_id") == Some(pid)) {
            let d = vi(p, "department_id").map(|d| *dm.top.get(&d).unwrap_or(&d)).unwrap_or(0);
            let i = upsert(&mut by_dept, d);
            let cur = by_dept[i].1["current"].as_i64().unwrap_or(0) + 1;
            by_dept[i].1["current"] = json!(cur);
        }
        let mut quota_total = 0i64;
        let mut current_total = 0i64;
        let list: Vec<Value> = by_dept
            .into_iter()
            .map(|(d, mut v)| {
                quota_total += v["quota"].as_i64().unwrap_or(0);
                current_total += v["current"].as_i64().unwrap_or(0);
                let name = if d == 0 { "Chưa xác định phòng".to_string() } else { dm.names.get(&d).cloned().unwrap_or_else(|| format!("#{d}")) };
                v["department_name"] = json!(name);
                v
            })
            .collect();
        let group_name = group_label(&vs(&r0, "group_kind"));
        if let Some(m) = r0.as_object_mut() {
            m.insert("group_name".into(), json!(group_name));
            m.insert("quotas".into(), json!(list));
            m.insert("quota_total".into(), json!(quota_total));
            m.insert("current_total".into(), json!(current_total));
            m.insert("diff".into(), json!(current_total - quota_total));
        }
        out.push(r0);
    }
    Ok(out)
}

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/hrm/positions", get(list).post(create))
        .route("/api/hrm/positions/report", get(report))
        .route("/api/hrm/positions/export", get(export))
        .route("/api/hrm/positions/{rid}", get(detail).put(update).delete(remove))
        .route("/api/hrm/positions/{rid}/quotas", put(set_quotas))
        .route("/api/hrm/positions/{rid}/assign", post(assign))
}

#[derive(serde::Deserialize, Default)]
struct ListQ {
    all: Option<String>,
}
async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<ListQ>) -> Out {
    let all = q.all.as_deref() == Some("1") && HrmService::can_manage(&u);
    let dm = e(top_dept_map(&svc).await)?;
    ok(json!({
        "rows": e(positions_list(&svc, all).await)?,
        "groups": GROUPS.iter().map(|(c, n)| (c.to_string(), json!(n))).collect::<Map<_, _>>(),
        "departments": dm.roots,
    }))
}

fn validate_create(b: &Value, partial: bool) -> Result<Map<String, Value>, Response> {
    let mut out = Map::new();
    macro_rules! str_field {
        ($k:literal, $max:expr, $label:literal, $req:expr) => {
            match b.get($k) {
                None if !partial && $req => return Err(into_resp(bad(format!("{} là bắt buộc", $label)))),
                None => {}
                Some(v) => {
                    let s = v.as_str().unwrap_or("").trim().to_string();
                    if $req && s.is_empty() {
                        return Err(into_resp(bad(format!("{} là bắt buộc", $label))));
                    }
                    if s.chars().count() > $max {
                        return Err(into_resp(bad(format!("{} tối đa {} ký tự", $label, $max))));
                    }
                    out.insert($k.into(), json!(s));
                }
            }
        };
    }
    str_field!("code", 30usize, "Mã vị trí", true);
    if let Some(Value::String(c)) = out.get("code") {
        if !c.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_')) {
            return Err(into_resp(bad("Mã vị trí không đúng định dạng")));
        }
    }
    str_field!("name", 200usize, "Tên vị trí việc làm", true);
    match b.get("group_kind") {
        None if !partial => return Err(into_resp(bad("Nhóm vị trí là bắt buộc"))),
        None => {}
        Some(v) => {
            let s = v.as_str().unwrap_or("");
            if !is_valid_group(s) {
                return Err(into_resp(bad("Nhóm vị trí không hợp lệ")));
            }
            out.insert("group_kind".into(), json!(s));
        }
    }
    str_field!("description", 10000usize, "Bản mô tả công việc", false);
    str_field!("competency", 10000usize, "Khung năng lực", false);
    str_field!("rank_title", 200usize, "Chức danh nghề nghiệp tương ứng", false);
    str_field!("rank_grade", 60usize, "Hạng", false);
    str_field!("rank_code", 30usize, "Mã số chức danh nghề nghiệp", false);
    str_field!("note", 2000usize, "Ghi chú", false);
    if let Some(v) = b.get("sort_order") {
        let n = v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())).ok_or_else(|| into_resp(bad("Thứ tự phải là số nguyên")))?;
        if !(0..=9999).contains(&n) {
            return Err(into_resp(bad("Thứ tự tối thiểu 0, tối đa 9999")));
        }
        out.insert("sort_order".into(), json!(n));
    }
    if let Some(v) = b.get("active") {
        out.insert("active".into(), json!(if matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) { 1 } else { 0 }));
    }
    Ok(out)
}

async fn create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut d = validate_create(&b, false)?;
    let code = d.get("code").and_then(Value::as_str).unwrap_or("").to_uppercase();
    if e(svc.row("SELECT 1 AS x FROM hrm_job_positions WHERE code = ? AND deleted_at IS NULL", &[json!(code)]).await)?.is_some() {
        return Err(into_resp(bad(format!("Mã vị trí {code} đã tồn tại"))));
    }
    d.insert("code".into(), json!(code));
    d.entry("active").or_insert(json!(1));
    let t = now_str();
    let mut cols: Vec<String> = d.keys().cloned().collect();
    let mut binds: Vec<Value> = cols.iter().map(|k| d[k].clone()).collect();
    for (c, v) in [("created_by", json!(u.id)), ("created_at", json!(&t)), ("updated_at", json!(&t))] {
        cols.push(c.into());
        binds.push(v);
    }
    let sql = format!("INSERT INTO hrm_job_positions ({}) VALUES ({})", cols.join(", "), cols.iter().map(|_| "?").collect::<Vec<_>>().join(", "));
    let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
    for v in &binds {
        q = bind_one(q, v);
    }
    let id = e(q.execute(&svc.db).await.map_err(db_err))?.last_insert_rowid();
    let name = d.get("name").and_then(Value::as_str).unwrap_or("");
    svc.audit(Some(u.id), "hrm.position.create", "hrm_job_position", Some(id), &format!("Thêm vị trí việc làm: {code} {name}"), None).await;
    ok(json!({ "id": id }))
}

async fn get_position(svc: &HrmService, rid: i64) -> R<Value> {
    svc.row("SELECT * FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL", &[json!(rid)]).await?.ok_or_else(|| not_found("Không tìm thấy vị trí việc làm"))
}

async fn update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let p = e(get_position(&svc, rid).await)?;
    let mut d = validate_create(&b, true)?;
    if let Some(Value::String(c)) = d.get_mut("code") {
        *c = c.to_uppercase();
        if e(svc.row("SELECT 1 AS x FROM hrm_job_positions WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[json!(c.clone()), json!(rid)]).await)?.is_some() {
            return Err(into_resp(bad(format!("Mã vị trí {c} đã tồn tại"))));
        }
    }
    if d.is_empty() {
        return ok(json!({ "ok": true }));
    }
    let t = now_str();
    let mut sets: Vec<String> = d.keys().map(|k| format!("{k} = ?")).collect();
    let mut binds: Vec<Value> = d.values().cloned().collect();
    sets.push("updated_at = ?".into());
    binds.push(json!(t));
    let mut tx = e(svc.db.begin().await.map_err(db_err))?;
    {
        let sql = format!("UPDATE hrm_job_positions SET {} WHERE id = ?", sets.join(", "));
        let mut q: Q = sqlx::query(sqlx::AssertSqlSafe(sql));
        for v in &binds {
            q = bind_one(q, v);
        }
        q = q.bind(rid);
        e(q.execute(&mut *tx).await.map_err(db_err))?;
    }
    // Đổi tên vị trí → cập nhật trường chữ của người đang gắn liên kết (giữ đồng bộ với trích ngang cũ)
    if let Some(new_name) = d.get("name").and_then(Value::as_str) {
        if new_name != vs(&p, "name") {
            e(sqlx::query("UPDATE hrm_profiles SET job_position = ? WHERE job_position_id = ?").bind(new_name).bind(rid).execute(&mut *tx).await.map_err(db_err))?;
        }
    }
    e(tx.commit().await.map_err(db_err))?;
    let code = d.get("code").and_then(Value::as_str).map(String::from).unwrap_or_else(|| vs(&p, "code"));
    let name = d.get("name").and_then(Value::as_str).map(String::from).unwrap_or_else(|| vs(&p, "name"));
    let disabling = d.get("active") == Some(&json!(0));
    svc.audit(Some(u.id), "hrm.position.update", "hrm_job_position", Some(rid), &format!("Sửa vị trí việc làm: {code} {name}{}", if disabling { " (vô hiệu hóa)" } else { "" }), None).await;
    ok(json!({ "ok": true }))
}

async fn remove(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let p = e(get_position(&svc, rid).await)?;
    let used = e(svc.count("SELECT COUNT(*) FROM hrm_profiles WHERE job_position_id = ?", &[json!(rid)]).await)?;
    if used > 0 {
        return Err(into_resp(bad(format!("Vị trí đang gán cho {used} người: hãy vô hiệu hóa thay vì xóa"))));
    }
    let mut tx = e(svc.db.begin().await.map_err(db_err))?;
    let t = now_str();
    e(sqlx::query("UPDATE hrm_job_positions SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(&t).bind(&t).bind(rid).execute(&mut *tx).await.map_err(db_err))?;
    e(sqlx::query("DELETE FROM hrm_job_position_quotas WHERE position_id = ?").bind(rid).execute(&mut *tx).await.map_err(db_err))?;
    e(tx.commit().await.map_err(db_err))?;
    svc.audit(Some(u.id), "hrm.position.delete", "hrm_job_position", Some(rid), &format!("Xóa vị trí việc làm: {} {}", vs(&p, "code"), vs(&p, "name")), None).await;
    ok(json!({ "ok": true }))
}

async fn detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    let rid = id_param(&rid)?;
    let p = e(get_position(&svc, rid).await)?;
    let full = e(positions_list(&svc, true).await)?.into_iter().find(|x| vi(x, "id") == Some(rid)).unwrap_or(p);
    let dept_ids = HrmService::scope_dept_ids(&u);
    let people = e(svc
        .rows(
            "SELECT u.id, u.full_name, u.department_id, d.name AS department_name, u.title FROM hrm_profiles hp JOIN users u ON u.id = hp.user_id \
             LEFT JOIN departments d ON d.id = u.department_id WHERE hp.job_position_id = ? AND u.deleted_at IS NULL AND u.status = 'active' \
             AND COALESCE(hp.work_status, 'working') IN ('working', 'leave') ORDER BY d.sort_order, u.full_name",
            &[json!(rid)],
        )
        .await)?
        .into_iter()
        .filter(|x| dept_ids.as_ref().map_or(true, |ids| vi(x, "department_id").map_or(false, |d| ids.contains(&d)) || vi(x, "id") == Some(u.id)))
        .collect::<Vec<_>>();
    let mut out = full;
    if let Some(m) = out.as_object_mut() {
        m.insert("people".into(), json!(people));
    }
    ok(out)
}

#[derive(serde::Deserialize, Default)]
struct RepQ {
    department_id: Option<String>,
    format: Option<String>,
}
/// Báo cáo định biên theo phòng × vị trí: `rows` (chi tiết) + `departments` (tổng hợp) + `unassigned`.
async fn report_rows(svc: &HrmService) -> R<(Vec<Value>, Vec<Value>, i64)> {
    let list = positions_list(svc, false).await?;
    let dm = top_dept_map(svc).await?;
    let mut rows = vec![];
    for p in &list {
        for q in p["quotas"].as_array().cloned().unwrap_or_default() {
            let quota = q["quota"].as_i64();
            let current = q["current"].as_i64().unwrap_or(0);
            rows.push(json!({
                "department_id": q["department_id"], "department_name": q["department_name"], "position_id": p["id"], "code": p["code"], "name": p["name"],
                "group_name": p["group_name"], "quota": q["quota"], "current": current, "diff": quota.map(|n| current - n),
            }));
        }
    }
    let order: HashMap<i64, usize> = dm.roots.iter().enumerate().filter_map(|(i, d)| vi(d, "id").map(|id| (id, i))).collect();
    rows.sort_by(|a, b| {
        let oa = a["department_id"].as_i64().and_then(|d| order.get(&d)).copied().unwrap_or(999);
        let ob = b["department_id"].as_i64().and_then(|d| order.get(&d)).copied().unwrap_or(999);
        oa.cmp(&ob).then_with(|| vs(a, "code").cmp(&vs(b, "code")))
    });
    let mut by_dept: Vec<(i64, Value)> = vec![];
    for x in &rows {
        let k = x["department_id"].as_i64().unwrap_or(0);
        if !by_dept.iter().any(|(d, _)| *d == k) {
            by_dept.push((k, json!({ "department_id": x["department_id"], "department_name": x["department_name"], "quota": 0, "current": 0, "lack": 0, "excess": 0 })));
        }
        let s = &mut by_dept.iter_mut().find(|(d, _)| *d == k).unwrap().1;
        let q = x["quota"].as_i64().unwrap_or(0);
        s["quota"] = json!(s["quota"].as_i64().unwrap_or(0) + q);
        s["current"] = json!(s["current"].as_i64().unwrap_or(0) + x["current"].as_i64().unwrap_or(0));
        if let Some(d) = x["diff"].as_i64() {
            if d < 0 {
                s["lack"] = json!(s["lack"].as_i64().unwrap_or(0) - d);
            } else if d > 0 {
                s["excess"] = json!(s["excess"].as_i64().unwrap_or(0) + d);
            }
        }
    }
    let unassigned = svc
        .count(
            "SELECT COUNT(*) FROM users u LEFT JOIN hrm_profiles p ON p.user_id = u.id WHERE u.deleted_at IS NULL AND u.status = 'active' \
             AND u.username <> 'admin' AND p.job_position_id IS NULL AND COALESCE(p.work_status, 'working') IN ('working', 'leave')",
            &[],
        )
        .await?;
    Ok((rows, by_dept.into_iter().map(|(_, v)| v).collect(), unassigned))
}
async fn report(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<RepQ>, req: axum::extract::Request) -> Response {
    if !HrmService::can_view_all(&u) {
        if let Err(r) = need_manage(&u) {
            return r;
        }
    }
    if q.format.as_deref() == Some("xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    let _ = q.department_id; // lọc theo phòng chưa cần ở JSON (Node cũng không lọc report theo query này)
    match report_local(svc, u).await {
        Ok(r) | Err(r) => r,
    }
}
async fn report_local(svc: HrmService, u: User) -> Out {
    let (rows, departments, unassigned) = e(report_rows(&svc).await)?;
    svc.audit(Some(u.id), "hrm.positions.report", "hrm_job_position", None, "Xem báo cáo định biên vị trí việc làm", None).await;
    ok(json!({ "rows": rows, "departments": departments, "unassigned": unassigned }))
}

#[derive(serde::Deserialize, Default)]
struct ExportQ {
    format: Option<String>,
    as_: Option<String>,
}
async fn export(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, req: axum::extract::Request) -> Response {
    let fmt = req.uri().query().map(String::from).unwrap_or_default();
    if fmt.split('&').any(|kv| kv == "format=xlsx" || kv == "as=xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match export_local(svc, u).await {
        Ok(r) | Err(r) => r,
    }
}
async fn export_local(svc: HrmService, u: User) -> Out {
    let rows = e(positions_list(&svc, HrmService::can_manage(&u)).await)?;
    let header = ["Mã", "Tên vị trí việc làm", "Nhóm", "Chức danh nghề nghiệp", "Hạng", "Mã số CDNN", "Định biên", "Hiện có", "Đang sử dụng", "Mô tả công việc", "Khung năng lực"];
    let out: Vec<Vec<String>> = rows
        .iter()
        .map(|x| {
            vec![
                vs(x, "code"), vs(x, "name"), vs(x, "group_name"), vs(x, "rank_title"), vs(x, "rank_grade"), vs(x, "rank_code"),
                x["quota_total"].as_i64().map(|n| n.to_string()).unwrap_or_default(), x["current_total"].as_i64().map(|n| n.to_string()).unwrap_or_default(),
                if vi(x, "active").unwrap_or(0) != 0 { "Có".into() } else { "Không".into() }, vs(x, "description"), vs(x, "competency"),
            ]
        })
        .collect();
    Ok(csv_response(&format!("danh-muc-vi-tri-viec-lam-{}.csv", today_str()), &header, out))
}

async fn set_quotas(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let p = e(get_position(&svc, rid).await)?;
    let arr = b.get("quotas").and_then(Value::as_array).ok_or_else(|| into_resp(bad("Định biên là bắt buộc")))?;
    let dm = e(top_dept_map(&svc).await)?;
    let valid: std::collections::HashSet<i64> = dm.roots.iter().filter_map(|d| vi(d, "id")).collect();
    let mut clean: Vec<(i64, i64, Option<String>)> = vec![];
    for q in arr {
        let dep = q.get("department_id").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok())));
        let Some(dep) = dep.filter(|d| valid.contains(d)) else {
            return Err(into_resp(bad("Phòng không hợp lệ (định biên đặt theo phòng cấp cao nhất)")));
        };
        let qv = q.get("quota");
        let empty = qv.map_or(true, |v| v.is_null() || v.as_str() == Some(""));
        if empty {
            continue;
        }
        let n = qv.and_then(|v| v.as_i64().filter(|_| v.is_number())).ok_or_else(|| into_resp(bad("Định biên phải là số nguyên từ 0 đến 500")))?;
        if !(0..=500).contains(&n) {
            return Err(into_resp(bad("Định biên phải là số nguyên từ 0 đến 500")));
        }
        let note = q.get("note").and_then(Value::as_str).map(|s| s.chars().take(500).collect::<String>());
        clean.push((dep, n, note));
    }
    let total: i64 = clean.iter().map(|(_, n, _)| n).sum();
    let mut tx = e(svc.db.begin().await.map_err(db_err))?;
    e(sqlx::query("DELETE FROM hrm_job_position_quotas WHERE position_id = ?").bind(rid).execute(&mut *tx).await.map_err(db_err))?;
    let t = now_str();
    for (dep, n, note) in &clean {
        e(sqlx::query("INSERT INTO hrm_job_position_quotas (position_id, department_id, quota, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(rid).bind(dep).bind(n).bind(note).bind(u.id).bind(&t)
            .execute(&mut *tx).await.map_err(db_err))?;
    }
    e(tx.commit().await.map_err(db_err))?;
    svc.audit(Some(u.id), "hrm.position.quota", "hrm_job_position", Some(rid), &format!("Cập nhật định biên vị trí {}: tổng {total}", vs(&p, "code")), None).await;
    ok(json!({ "ok": true }))
}

async fn assign(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let rid = id_param(&rid)?;
    let p = e(get_position(&svc, rid).await)?;
    if vi(&p, "active").unwrap_or(0) == 0 {
        return Err(into_resp(bad("Vị trí việc làm đã bị vô hiệu hóa")));
    }
    let ids: Vec<i64> = b.get("user_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    if ids.is_empty() {
        return Err(into_resp(bad("Chưa chọn nhân sự")));
    }
    let sql = format!("SELECT id FROM users WHERE deleted_at IS NULL AND id IN ({})", ids.iter().map(|_| "?").collect::<Vec<_>>().join(","));
    let binds: Vec<Value> = ids.iter().map(|i| json!(i)).collect();
    let valid: Vec<i64> = e(svc.rows(&sql, &binds).await)?.into_iter().filter_map(|r0| vi(&r0, "id")).collect();
    let t = now_str();
    let name = vs(&p, "name");
    let mut tx = e(svc.db.begin().await.map_err(db_err))?;
    for uid in &valid {
        e(sqlx::query("INSERT OR IGNORE INTO hrm_profiles (user_id, created_at, updated_at) VALUES (?, ?, ?)").bind(uid).bind(&t).bind(&t).execute(&mut *tx).await.map_err(db_err))?;
        e(sqlx::query("UPDATE hrm_profiles SET job_position_id = ?, job_position = ?, updated_by = ?, updated_at = ? WHERE user_id = ?")
            .bind(rid).bind(&name).bind(u.id).bind(&t).bind(uid)
            .execute(&mut *tx).await.map_err(db_err))?;
    }
    e(tx.commit().await.map_err(db_err))?;
    svc.audit(Some(u.id), "hrm.position.assign", "hrm_job_position", Some(rid), &format!("Gán vị trí {} {name} cho {} nhân sự", vs(&p, "code"), valid.len()), Some(json!({ "user_ids": valid }))).await;
    ok(json!({ "ok": true, "assigned": valid.len() }))
}
