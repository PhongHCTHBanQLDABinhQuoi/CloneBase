//! Handler HTTP H3: danh mục, trường tùy chỉnh, vị trí việc làm, người phụ thuộc, đề xuất cập nhật,
//! quy định tự cập nhật. Sao y `server/modules/hrm/{catalogs,customfields,positions,dependents,changes}.js`.
use super::*;

type St = State<crate::AppState>;
type Qs = Query<HashMap<String, String>>;

fn need_sensitive(u: &User) -> Result<(), Response> {
    if HrmService::has_sensitive(u) { Ok(()) } else { Err(into_resp(forbidden("Chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự được thực hiện"))) }
}
fn bad_r(m: impl Into<String>) -> Response {
    into_resp(bad(m))
}
fn check_body(body: &Value, rules: &[Rule], partial: bool) -> Result<Vec<(&'static str, Value)>, Response> {
    validate(body, rules, partial).map_err(bad_r)
}
fn code_ok(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}
/// Chuẩn hóa mã thành chữ hoa; bỏ giá trị null (cột NOT NULL giữ mặc định).
fn clean(data: Vec<(&'static str, Value)>) -> Vec<(&'static str, Value)> {
    data.into_iter()
        .filter(|(k, v)| !(v.is_null() && matches!(*k, "has_term" | "remind_days" | "sort_order" | "active" | "has_expiry" | "required" | "sensitive" | "is_tax_dependent" | "group_kind" | "name" | "code" | "label")))
        .map(|(k, v)| if k == "code" { (k, json!(v.as_str().unwrap_or("").to_uppercase())) } else { (k, v) })
        .collect()
}
fn get_s<'a>(d: &'a [(&'static str, Value)], k: &str) -> Option<&'a str> {
    d.iter().find(|(n, _)| *n == k).and_then(|(_, v)| v.as_str())
}

impl HrmService {
    pub(super) async fn insert_row(&self, table: &str, data: &[(&str, Value)]) -> R<i64> {
        let cols: Vec<&str> = data.iter().map(|(k, _)| *k).collect();
        let sql = format!("INSERT INTO {table} ({}) VALUES ({})", cols.join(", "), cols.iter().map(|_| "?").collect::<Vec<_>>().join(", "));
        let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
        for (_, v) in data {
            q = bind_one(q, v);
        }
        Ok(q.execute(&self.db).await.map_err(db_err)?.last_insert_rowid())
    }
    pub(super) async fn update_row(&self, table: &str, id: i64, data: &[(&str, Value)]) -> R<()> {
        let mut sets: Vec<String> = data.iter().map(|(k, _)| format!("{k} = ?")).collect();
        sets.push("updated_at = ?".into());
        let mut binds: Vec<Value> = data.iter().map(|(_, v)| v.clone()).collect();
        binds.extend([json!(now_str()), json!(id)]);
        self.exec(&format!("UPDATE {table} SET {} WHERE id = ?", sets.join(", ")), &binds).await?;
        Ok(())
    }
    pub(super) async fn live_row(&self, table: &str, id: i64, label: &str) -> R<Value> {
        self.row(&format!("SELECT * FROM {table} WHERE id = ? AND deleted_at IS NULL"), &[json!(id)]).await?.ok_or_else(|| not_found(&format!("Không tìm thấy {label}")))
    }
}

async fn live(svc: &HrmService, table: &str, rid: &str, label: &str) -> Result<Value, Response> {
    let id = id_param(rid)?;
    e(svc.live_row(table, id, label).await)
}

// ── Danh mục: loại hợp đồng, lý do nghỉ việc ─────────────────────────────────────────────────
#[derive(Clone, Copy)]
struct Cat {
    base: &'static str,
    table: &'static str,
    label: &'static str,
    used_sql: &'static str,
    rules: fn(bool) -> Vec<Rule>,
}
const CT: Cat = Cat {
    base: "contract-types", table: "hrm_contract_types", label: "loại hợp đồng",
    used_sql: "SELECT COUNT(*) FROM hrm_contracts WHERE deleted_at IS NULL AND (contract_type_id = ? OR (contract_type_id IS NULL AND contract_type = ?))",
    rules: ct_rules,
};
const LR: Cat = Cat {
    base: "leave-reasons", table: "hrm_leave_reasons", label: "lý do nghỉ việc",
    used_sql: "SELECT COUNT(*) FROM hrm_profiles WHERE leave_reason_id = ? AND ? IS NOT NULL",
    rules: lr_rules,
};

async fn cat_list_h(c: Cat, svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let all = q.get("all").map(String::as_str) == Some("1") && HrmService::can_manage(&u);
    ok(json!(e(svc.cat_list(c.table, all, c.used_sql).await)?))
}
async fn cat_create(c: Cat, svc: HrmService, u: User, h: HeaderMap, body: Value) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut data = clean(check_body(&body, &(c.rules)(true), false)?);
    if data.iter().any(|(k, v)| *k == "has_term" && v.as_i64() == Some(0)) {
        data.retain(|(k, _)| *k != "remind_days");
        data.push(("remind_days", json!(0)));
    }
    if let Some(code) = get_s(&data, "code").filter(|s| !s.is_empty()) {
        if svc.cat_code_taken(c.table, code, None).await {
            return Err(bad_r(format!("Mã {code} đã tồn tại")));
        }
    }
    let name = get_s(&data, "name").unwrap_or("").to_string();
    let t = now_str();
    data.extend([("created_at", json!(t)), ("updated_at", json!(t))]);
    let id = e(svc.insert_row(c.table, &data).await)?;
    svc.audit(Some(u.id), &format!("hrm.{}.create", c.base), c.table, Some(id), &format!("Thêm {}: {name}", c.label), None).await;
    ok(json!({ "id": id }))
}
async fn cat_update(c: Cat, svc: HrmService, u: User, h: HeaderMap, rid: String, body: Value) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let row = live(&svc, c.table, &rid, c.label).await?;
    let id = vi(&row, "id").unwrap_or(0);
    let mut data = clean(check_body(&body, &(c.rules)(true), true)?);
    let has_term = data.iter().find(|(k, _)| *k == "has_term").map(|(_, v)| v.as_i64()).unwrap_or_else(|| vi(&row, "has_term"));
    if c.base == "contract-types" && has_term == Some(0) {
        data.retain(|(k, _)| *k != "remind_days");
        data.push(("remind_days", json!(0)));
    }
    if let Some(code) = get_s(&data, "code").filter(|s| !s.is_empty()) {
        if svc.cat_code_taken(c.table, code, Some(id)).await {
            return Err(bad_r(format!("Mã {code} đã tồn tại")));
        }
    }
    e(svc.update_row(c.table, id, &data).await)?;
    let new_name = get_s(&data, "name").unwrap_or("").to_string();
    // Đổi tên loại hợp đồng → cập nhật trường chữ của hợp đồng đang gắn loại
    if c.base == "contract-types" && !new_name.is_empty() && new_name != vs(&row, "name") {
        e(svc.exec("UPDATE hrm_contracts SET contract_type = ? WHERE contract_type_id = ?", &[json!(new_name), json!(id)]).await)?;
    }
    let shown = if new_name.is_empty() { vs(&row, "name") } else { new_name };
    svc.audit(Some(u.id), &format!("hrm.{}.update", c.base), c.table, Some(id), &format!("Sửa {}: {shown}", c.label), None).await;
    ok(json!({ "ok": true }))
}
async fn cat_delete(c: Cat, svc: HrmService, u: User, h: HeaderMap, rid: String) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let row = live(&svc, c.table, &rid, c.label).await?;
    let id = vi(&row, "id").unwrap_or(0);
    let used = svc.cat_used(c.used_sql, id, &vs(&row, "name")).await;
    if used > 0 {
        return Err(bad_r(format!("Mục {} đang được dùng {used} lần: hãy ngừng sử dụng thay vì xóa", c.label)));
    }
    e(svc.exec(&format!("UPDATE {} SET deleted_at = ?, updated_at = ? WHERE id = ?", c.table), &[json!(now_str()), json!(now_str()), json!(id)]).await)?;
    svc.audit(Some(u.id), &format!("hrm.{}.delete", c.base), c.table, Some(id), &format!("Xóa {}: {}", c.label, vs(&row, "name")), None).await;
    ok(json!({ "ok": true }))
}
macro_rules! cat_handlers {
    ($c:ident, $list:ident, $create:ident, $update:ident, $delete:ident) => {
        pub(super) async fn $list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
            cat_list_h($c, svc, u, q).await
        }
        pub(super) async fn $create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
            cat_create($c, svc, u, h, b).await
        }
        pub(super) async fn $update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
            cat_update($c, svc, u, h, rid, b).await
        }
        pub(super) async fn $delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
            cat_delete($c, svc, u, h, rid).await
        }
    };
}
cat_handlers!(CT, ct_list, ct_create, ct_update, ct_delete);
cat_handlers!(LR, lr_list, lr_create, lr_update, lr_delete);
pub(super) async fn leave_reason_categories(AuthUser(_u): AuthUser) -> Out {
    let m: Map<String, Value> = LR_CATEGORIES.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    ok(Value::Object(m))
}

// ── Trường tùy chỉnh ─────────────────────────────────────────────────────────────────────────
pub(super) async fn cf_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let all = q.get("all").map(String::as_str) == Some("1") && HrmService::can_manage(&u);
    let mut rows = e(svc.custom_fields(all).await)?;
    for f in rows.iter_mut() {
        let n = e(svc.count("SELECT COUNT(*) FROM hrm_custom_values WHERE field_id = ?", &[f["id"].clone()]).await)?;
        f["value_count"] = json!(n);
    }
    ok(json!({ "rows": rows, "types": { "text": "Văn bản", "number": "Số", "date": "Ngày", "select": "Chọn một", "multiselect": "Chọn nhiều", "bool": "Có/không" } }))
}
pub(super) async fn cf_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut data = clean(check_body(&body, &cf_rules(true), false)?);
    let ty = get_s(&data, "field_type").unwrap_or("text").to_string();
    let label = get_s(&data, "label").unwrap_or("").to_string();
    let options = e(HrmService::clean_options(body.get("options"), &ty))?;
    let t = now_str();
    data.extend([("options", json!(options)), ("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t))]);
    let id = e(svc.insert_row("hrm_custom_fields", &data).await)?;
    svc.audit(Some(u.id), "hrm.custom_field.create", "hrm_custom_field", Some(id), &format!("Thêm trường tùy chỉnh: {label}"), None).await;
    ok(json!({ "id": id }))
}
pub(super) async fn cf_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let id = id_param(&rid)?;
    let f = e(svc.custom_field(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy trường tùy chỉnh")))?;
    let mut data = clean(check_body(&body, &cf_rules(true), true)?);
    let new_ty = get_s(&data, "field_type").map(String::from);
    let ty = new_ty.clone().unwrap_or_else(|| vs(&f, "field_type"));
    if new_ty.as_deref().is_some_and(|x| x != vs(&f, "field_type")) && e(svc.count("SELECT COUNT(*) FROM hrm_custom_values WHERE field_id = ?", &[json!(id)]).await)? > 0 {
        return Err(bad_r("Trường đã có dữ liệu: không đổi được kiểu dữ liệu. Hãy tạo trường mới."));
    }
    if body.get("options").is_some() || new_ty.is_some() {
        let options = e(HrmService::clean_options(body.get("options").or_else(|| f.get("options")), &ty))?;
        data.push(("options", json!(options)));
    }
    let label = get_s(&data, "label").map(String::from).unwrap_or_else(|| vs(&f, "label"));
    e(svc.update_row("hrm_custom_fields", id, &data).await)?;
    svc.audit(Some(u.id), "hrm.custom_field.update", "hrm_custom_field", Some(id), &format!("Sửa trường tùy chỉnh: {label}"), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn cf_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let id = id_param(&rid)?;
    let f = e(svc.custom_field(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy trường tùy chỉnh")))?;
    e(svc.update_row("hrm_custom_fields", id, &[("deleted_at", json!(now_str())), ("active", json!(0))]).await)?;
    svc.audit(Some(u.id), "hrm.custom_field.delete", "hrm_custom_field", Some(id), &format!("Xóa trường tùy chỉnh: {}", vs(&f, "label")), None).await;
    ok(json!({ "ok": true }))
}

// ── Vị trí việc làm ──────────────────────────────────────────────────────────────────────────
pub(super) async fn pos_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let all = q.get("all").map(String::as_str) == Some("1") && HrmService::can_manage(&u);
    let (_, roots) = e(svc.top_dept_map().await)?;
    let depts: Vec<Value> = roots.iter().map(|d| json!({ "id": d["id"], "name": d["name"] })).collect();
    let groups: Map<String, Value> = JP_GROUPS.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    ok(json!({ "rows": e(svc.positions(all).await)?, "groups": groups, "departments": depts }))
}
pub(super) async fn pos_report(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if q.get("format").map(String::as_str) == Some("xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match pos_report_local(svc, u).await {
        Ok(r) | Err(r) => r,
    }
}
async fn pos_report_local(svc: HrmService, u: User) -> Out {
    if !HrmService::can_view_all(&u) {
        need_manage(&u)?;
    }
    let list = e(svc.positions(false).await)?;
    let (_, roots) = e(svc.top_dept_map().await)?;
    let mut rows: Vec<Value> = vec![];
    for p in &list {
        for q in p["quotas"].as_array().into_iter().flatten() {
            let diff = q["quota"].as_i64().map(|n| q["current"].as_i64().unwrap_or(0) - n);
            rows.push(json!({
                "department_id": q["department_id"], "department_name": q["department_name"], "position_id": p["id"], "code": p["code"], "name": p["name"],
                "group_name": p["group_name"], "quota": q["quota"], "current": q["current"], "diff": diff,
            }));
        }
    }
    let order = |x: &Value| roots.iter().position(|d| d["id"] == x["department_id"]).unwrap_or(999);
    rows.sort_by(|a, b| order(a).cmp(&order(b)).then_with(|| vs(a, "code").cmp(&vs(b, "code"))));
    let mut depts: Vec<Value> = vec![];
    for x in &rows {
        let i = match depts.iter().position(|d| d["department_id"] == x["department_id"]) {
            Some(i) => i,
            None => {
                depts.push(json!({ "department_id": x["department_id"], "department_name": x["department_name"], "quota": 0, "current": 0, "lack": 0, "excess": 0 }));
                depts.len() - 1
            }
        };
        let diff = x["diff"].as_i64().unwrap_or(0);
        for (k, add) in [("quota", x["quota"].as_i64().unwrap_or(0)), ("current", x["current"].as_i64().unwrap_or(0)), ("lack", (-diff).max(0)), ("excess", diff.max(0))] {
            depts[i][k] = json!(depts[i][k].as_i64().unwrap_or(0) + add);
        }
    }
    let unassigned = e(svc.count(
        "SELECT COUNT(*) FROM users u LEFT JOIN hrm_profiles p ON p.user_id = u.id WHERE u.deleted_at IS NULL AND u.status = 'active' \
         AND u.username <> 'admin' AND p.job_position_id IS NULL AND COALESCE(p.work_status, 'working') IN ('working', 'leave')",
        &[],
    ).await)?;
    ok(json!({ "rows": rows, "departments": depts, "unassigned": unassigned }))
}
pub(super) async fn pos_export(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    let rows = match svc.positions(HrmService::can_manage(&u)).await {
        Ok(r) => r,
        Err(x) => return into_resp(x),
    };
    let cell = |x: &Value, k: &str| match &x[k] { Value::Null => String::new(), Value::String(s) => s.clone(), o => o.to_string() };
    let out: Vec<Vec<String>> = rows
        .iter()
        .map(|x| {
            let mut line: Vec<String> = ["code", "name", "group_name", "rank_title", "rank_grade", "rank_code", "quota_total", "current_total"].iter().map(|k| csv_safe(cell(x, k))).collect();
            line.push(if vi(x, "active").unwrap_or(0) != 0 { "Có".into() } else { "Không".into() });
            line.extend(["description", "competency"].iter().map(|k| csv_safe(cell(x, k))));
            line
        })
        .collect();
    csv_response(&format!("danh-muc-vi-tri-viec-lam-{}.csv", today_str()), &["Mã", "Tên vị trí việc làm", "Nhóm", "Chức danh nghề nghiệp", "Hạng", "Mã số CDNN", "Định biên", "Hiện có", "Đang sử dụng", "Mô tả công việc", "Khung năng lực"], out)
}
async fn position_of(svc: &HrmService, rid: &str) -> Result<Value, Response> {
    let id = id_param(rid)?;
    e(svc.job_position(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy vị trí việc làm")))
}
pub(super) async fn pos_detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    let p = position_of(&svc, &rid).await?;
    let mut full = e(svc.positions(true).await)?.into_iter().find(|x| x["id"] == p["id"]).unwrap_or_else(|| p.clone());
    let scope = HrmService::scope_dept_ids(&u);
    let people: Vec<Value> = e(svc.rows(
        "SELECT u.id, u.full_name, u.department_id, d.name AS department_name, u.title FROM hrm_profiles hp JOIN users u ON u.id = hp.user_id \
         LEFT JOIN departments d ON d.id = u.department_id WHERE hp.job_position_id = ? AND u.deleted_at IS NULL AND u.status = 'active' \
         AND COALESCE(hp.work_status, 'working') IN ('working', 'leave') ORDER BY d.sort_order, u.full_name",
        &[p["id"].clone()],
    ).await)?
    .into_iter()
    .filter(|x| scope.as_ref().is_none_or(|ids| vi(x, "department_id").is_some_and(|d| ids.contains(&d))) || vi(x, "id") == Some(u.id))
    .collect();
    full["people"] = json!(people);
    ok(full)
}
pub(super) async fn pos_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut data = clean(check_body(&body, &pos_rules(true), false)?);
    let code = get_s(&data, "code").unwrap_or("").to_string();
    let name = get_s(&data, "name").unwrap_or("").to_string();
    if !code_ok(&code) {
        return Err(bad_r("Mã vị trí chỉ gồm chữ không dấu, số và . - _"));
    }
    if e(svc.count("SELECT COUNT(*) FROM hrm_job_positions WHERE code = ? AND deleted_at IS NULL", &[json!(code)]).await)? > 0 {
        return Err(bad_r(format!("Mã vị trí {code} đã tồn tại")));
    }
    let t = now_str();
    data.extend([("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t))]);
    let id = e(svc.insert_row("hrm_job_positions", &data).await)?;
    svc.audit(Some(u.id), "hrm.position.create", "hrm_job_position", Some(id), &format!("Thêm vị trí việc làm: {code} {name}"), None).await;
    ok(json!({ "id": id }))
}
pub(super) async fn pos_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let p = position_of(&svc, &rid).await?;
    let id = vi(&p, "id").unwrap_or(0);
    let data = clean(check_body(&body, &pos_rules(true), true)?);
    if let Some(code) = get_s(&data, "code") {
        if !code_ok(code) {
            return Err(bad_r("Mã vị trí chỉ gồm chữ không dấu, số và . - _"));
        }
        if e(svc.count("SELECT COUNT(*) FROM hrm_job_positions WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[json!(code), json!(id)]).await)? > 0 {
            return Err(bad_r(format!("Mã vị trí {code} đã tồn tại")));
        }
    }
    e(svc.update_row("hrm_job_positions", id, &data).await)?;
    let name = get_s(&data, "name").map(String::from).unwrap_or_else(|| vs(&p, "name"));
    // Đổi tên vị trí → đồng bộ trường chữ của người đang gắn liên kết
    if name != vs(&p, "name") {
        e(svc.exec("UPDATE hrm_profiles SET job_position = ? WHERE job_position_id = ?", &[json!(name), json!(id)]).await)?;
    }
    let code = get_s(&data, "code").map(String::from).unwrap_or_else(|| vs(&p, "code"));
    let off = data.iter().any(|(k, v)| *k == "active" && v.as_i64() == Some(0));
    svc.audit(Some(u.id), "hrm.position.update", "hrm_job_position", Some(id), &format!("Sửa vị trí việc làm: {code} {name}{}", if off { " (vô hiệu hóa)" } else { "" }), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn pos_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let p = position_of(&svc, &rid).await?;
    let id = vi(&p, "id").unwrap_or(0);
    let used = e(svc.count("SELECT COUNT(*) FROM hrm_profiles WHERE job_position_id = ?", &[json!(id)]).await)?;
    if used > 0 {
        return Err(bad_r(format!("Vị trí đang gán cho {used} người: hãy vô hiệu hóa thay vì xóa")));
    }
    e(svc.update_row("hrm_job_positions", id, &[("deleted_at", json!(now_str()))]).await)?;
    e(svc.exec("DELETE FROM hrm_job_position_quotas WHERE position_id = ?", &[json!(id)]).await)?;
    svc.audit(Some(u.id), "hrm.position.delete", "hrm_job_position", Some(id), &format!("Xóa vị trí việc làm: {} {}", vs(&p, "code"), vs(&p, "name")), None).await;
    ok(json!({ "ok": true }))
}
/// Định biên theo phòng gốc — thay toàn bộ định biên của vị trí.
pub(super) async fn pos_quotas(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let p = position_of(&svc, &rid).await?;
    let id = vi(&p, "id").unwrap_or(0);
    let quotas = body.get("quotas").and_then(Value::as_array).ok_or_else(|| bad_r("Định biên là bắt buộc"))?;
    let (_, roots) = e(svc.top_dept_map().await)?;
    let mut list: Vec<(i64, i64, Option<String>)> = vec![];
    for q in quotas {
        let dep = q.get("department_id").and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).unwrap_or(0);
        if !roots.iter().any(|d| vi(d, "id") == Some(dep)) {
            return Err(bad_r("Phòng không hợp lệ (định biên đặt theo phòng cấp cao nhất)"));
        }
        let n = match q.get("quota") {
            None | Some(Value::Null) => continue,
            Some(Value::String(s)) if s.is_empty() => continue,
            Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
            Some(v) => v.as_i64(),
        };
        let n = n.filter(|n| (0..=500).contains(n)).ok_or_else(|| bad_r("Định biên phải là số nguyên từ 0 đến 500"))?;
        if list.iter().any(|x| x.0 == dep) {
            return Err(bad_r("Mỗi phòng chỉ khai một dòng định biên"));
        }
        list.push((dep, n, q.get("note").and_then(Value::as_str).filter(|s| !s.is_empty()).map(|s| s.chars().take(500).collect())));
    }
    let mut tx = svc.db.begin().await.map_err(|x| into_resp(db_err(x)))?;
    sqlx::query("DELETE FROM hrm_job_position_quotas WHERE position_id = ?").bind(id).execute(&mut *tx).await.map_err(|x| into_resp(db_err(x)))?;
    for (dep, n, note) in &list {
        sqlx::query("INSERT INTO hrm_job_position_quotas (position_id, department_id, quota, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(id).bind(dep).bind(n).bind(note).bind(u.id).bind(now_str())
            .execute(&mut *tx).await.map_err(|x| into_resp(db_err(x)))?;
    }
    tx.commit().await.map_err(|x| into_resp(db_err(x)))?;
    let total: i64 = list.iter().map(|x| x.1).sum();
    svc.audit(Some(u.id), "hrm.position.quota", "hrm_job_position", Some(id), &format!("Cập nhật định biên vị trí {}: tổng {total}", vs(&p, "code")), None).await;
    ok(json!({ "ok": true }))
}
fn id_list(body: &Value, key: &str, label: &str) -> Result<Vec<i64>, Response> {
    let ids: Option<Vec<i64>> = body.get(key).and_then(Value::as_array).and_then(|a| a.iter().map(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))).collect());
    ids.ok_or_else(|| bad_r(format!("{label} không hợp lệ")))
}
pub(super) async fn pos_assign(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let p = position_of(&svc, &rid).await?;
    let id = vi(&p, "id").unwrap_or(0);
    if vi(&p, "active").unwrap_or(0) == 0 {
        return Err(bad_r("Vị trí việc làm đã bị vô hiệu hóa"));
    }
    let ids = id_list(&body, "user_ids", "Nhân sự")?;
    if ids.is_empty() || ids.len() > 1000 {
        return Err(bad_r("Chọn từ 1 đến 1000 nhân sự"));
    }
    let mut valid = vec![];
    for uid in ids {
        if e(svc.user_row(uid).await)?.is_some() {
            e(svc.ensure_profile(uid).await)?;
            e(svc.exec("UPDATE hrm_profiles SET job_position_id = ?, job_position = ?, updated_by = ?, updated_at = ? WHERE user_id = ?", &[json!(id), p["name"].clone(), json!(u.id), json!(now_str()), json!(uid)]).await)?;
            valid.push(uid);
        }
    }
    svc.audit(Some(u.id), "hrm.position.assign", "hrm_job_position", Some(id), &format!("Gán vị trí {} {} cho {} nhân sự", vs(&p, "code"), vs(&p, "name"), valid.len()), Some(json!({ "user_ids": valid }))).await;
    ok(json!({ "ok": true, "assigned": valid.len() }))
}

// ── Người phụ thuộc ──────────────────────────────────────────────────────────────────────────
/// Nạp chủ hồ sơ; chỉ chính chủ và người có ĐÚNG `hrm.manage` (admin `*` KHÔNG).
async fn load_owner(svc: &HrmService, u: &User, uid: i64) -> Result<Value, Response> {
    let row = e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    if !HrmService::can_view_sensitive(u, uid) {
        return Err(into_resp(forbidden("Chỉ chính chủ và cán bộ tổ chức – nhân sự xem được thông tin gia đình")));
    }
    Ok(row)
}
async fn load_dep(svc: &HrmService, u: &User, rid: &str) -> Result<Value, Response> {
    let row = live(svc, "hrm_dependents", rid, "người phụ thuộc").await?;
    load_owner(svc, u, vi(&row, "user_id").unwrap_or(0)).await?;
    Ok(row)
}
pub(super) async fn dep_meta(AuthUser(_u): AuthUser) -> Out {
    ok(json!({ "relations": DEP_RELATIONS }))
}
pub(super) async fn dep_list(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    load_owner(&svc, &u, uid).await?;
    let td = today_str();
    let mut rows = e(svc.rows("SELECT * FROM hrm_dependents WHERE user_id = ? AND deleted_at IS NULL ORDER BY is_tax_dependent DESC, dob, id", &[json!(uid)]).await)?;
    for d in rows.iter_mut() {
        let (from, to) = (vs(d, "from_date"), vs(d, "to_date"));
        let active = vi(d, "is_tax_dependent").unwrap_or(0) != 0 && (from.is_empty() || from <= td) && (to.is_empty() || to >= td);
        d["active"] = json!(active);
    }
    let pending = e(svc.rows("SELECT id, action, target_id, summary, created_at FROM hrm_change_requests WHERE user_id = ? AND kind = 'dependent' AND status = 'pending' AND deleted_at IS NULL ORDER BY id", &[json!(uid)]).await)?;
    let hr = HrmService::has_sensitive(&u);
    ok(json!({ "rows": rows, "pending": pending, "can": { "manage": hr, "request": uid == u.id && !hr } }))
}
fn note_of(body: &Value) -> Option<String> {
    body.get("request_note").and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from)
}
pub(super) async fn dep_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    let owner = load_owner(&svc, &u, uid).await?;
    let data = check_body(&body, &dep_rules(true), false)?;
    let payload: Map<String, Value> = data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect();
    let payload = Value::Object(payload);
    e(check_dependent(&payload))?;
    let desc = format!("{} ({})", vs(&payload, "full_name"), vs(&payload, "relation"));
    if HrmService::has_sensitive(&u) {
        let id = e(svc.apply_dependent(uid, "create", None, &payload).await)?;
        svc.audit(Some(u.id), "hrm.dependent.create", "user", Some(uid), &format!("Thêm 1 người phụ thuộc cho {}", vs(&owner, "full_name")), None).await;
        if uid != u.id {
            let phong = platform_core::cau_hinh::phong_hc(&svc.db).await;
            svc.notify(&[uid], "hrm.update", &format!("{phong} cập nhật thông tin người phụ thuộc của bạn"), &desc, &format!("/hrm/{uid}?tab=family"), None, None, Some(u.id)).await;
        }
        return ok(json!({ "id": id, "request_id": null }));
    }
    // load_owner đã bảo đảm uid == u.id
    let rid = e(svc.create_dependent_request(&u, uid, "create", None, &payload, note_of(&body)).await)?;
    ok(json!({ "id": null, "request_id": rid }))
}
pub(super) async fn dep_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let row = load_dep(&svc, &u, &rid).await?;
    let (id, uid) = (vi(&row, "id").unwrap_or(0), vi(&row, "user_id").unwrap_or(0));
    let data = check_body(&body, &dep_rules(true), true)?;
    let mut merged = row.as_object().cloned().unwrap_or_default();
    let mut patch = Map::new();
    for (k, v) in &data {
        merged.insert(k.to_string(), v.clone());
        patch.insert(k.to_string(), v.clone());
    }
    e(check_dependent(&Value::Object(merged)))?;
    let patch = Value::Object(patch);
    if HrmService::has_sensitive(&u) {
        e(svc.apply_dependent(uid, "update", Some(id), &patch).await)?;
        // Nhật ký hệ thống không ghi tên thân nhân — chỉ tên nhân viên chủ hồ sơ.
        let owner = svc.name_of(Some(uid)).await;
        svc.audit(Some(u.id), "hrm.dependent.update", "user", Some(uid), &format!("Sửa 1 người phụ thuộc của {}", owner.as_str().unwrap_or("")), None).await;
        return ok(json!({ "ok": true, "request_id": null }));
    }
    let req = e(svc.create_dependent_request(&u, uid, "update", Some(id), &patch, note_of(&body)).await)?;
    ok(json!({ "ok": true, "request_id": req }))
}
pub(super) async fn dep_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let row = load_dep(&svc, &u, &rid).await?;
    let (id, uid) = (vi(&row, "id").unwrap_or(0), vi(&row, "user_id").unwrap_or(0));
    if HrmService::has_sensitive(&u) {
        e(svc.apply_dependent(uid, "delete", Some(id), &json!({})).await)?;
        let owner = svc.name_of(Some(uid)).await;
        svc.audit(Some(u.id), "hrm.dependent.delete", "user", Some(uid), &format!("Xóa 1 người phụ thuộc của {}", owner.as_str().unwrap_or("")), None).await;
        return ok(json!({ "ok": true, "request_id": null }));
    }
    let note = body.and_then(|Json(b)| note_of(&b));
    let req = e(svc.create_dependent_request(&u, uid, "delete", Some(id), &json!({}), note).await)?;
    ok(json!({ "ok": true, "request_id": req }))
}
/// Kiểm ràng buộc nghiệp vụ người phụ thuộc (dùng cả khi tạo đề xuất và khi áp dụng).
pub(super) fn check_dependent(d: &Value) -> R<()> {
    let (from, to, dob) = (vs(d, "from_date"), vs(d, "to_date"), vs(d, "dob"));
    if !to.is_empty() && !from.is_empty() && to < from {
        return Err(bad("“Đến ngày” giảm trừ phải sau “Từ ngày”"));
    }
    if vi(d, "is_tax_dependent").unwrap_or(0) != 0 && from.is_empty() {
        return Err(bad("Người phụ thuộc đăng ký giảm trừ gia cảnh cần có “Giảm trừ từ ngày”"));
    }
    if !dob.is_empty() && dob > today_str() {
        return Err(bad("Ngày sinh không được sau ngày hiện tại"));
    }
    Ok(())
}
/// Mẫu 07/ĐK-NPT-TNCN (Thông tư 80/2021/TT-BTC) — chỉ người có ĐÚNG `hrm.manage`.
pub(super) async fn dep_export(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if let Err(r) = need_sensitive(&u) {
        return r;
    }
    if q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match dep_export_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn dep_export_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let mut wh: Vec<String> = vec!["d.deleted_at IS NULL".into(), "u.deleted_at IS NULL".into()];
    let mut b: Vec<Value> = vec![];
    if q.get("all").map(String::as_str) != Some("1") {
        wh.push("d.is_tax_dependent = 1".into());
    }
    if q.get("active").map(String::as_str) != Some("0") {
        wh.push("(d.to_date IS NULL OR d.to_date = '' OR d.to_date >= ?)".into());
        b.push(json!(today_str()));
    }
    if let Some(from) = q.get("from").filter(|s| !s.is_empty()) {
        wh.push("COALESCE(d.from_date, substr(d.created_at, 1, 10)) >= ?".into());
        b.push(json!(from.chars().take(10).collect::<String>()));
    }
    if let Some(d) = q.get("department_id").and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0) {
        let tree = platform_core::scope::dept_tree(&svc.db).await.map_err(|x| into_resp(db_err(x)))?;
        let ids: Vec<i64> = platform_core::scope::with_descendants(&[d], &tree).into_iter().collect();
        wh.push(format!("u.department_id IN ({})", ids.iter().map(|_| "?").collect::<Vec<_>>().join(",")));
        b.extend(ids.iter().map(|i| json!(i)));
    }
    let rows = e(svc.rows(
        &format!(
            "SELECT d.*, u.full_name AS taxpayer_name, p.tax_code AS taxpayer_tax_code FROM hrm_dependents d JOIN users u ON u.id = d.user_id \
             LEFT JOIN hrm_profiles p ON p.user_id = d.user_id LEFT JOIN departments dp ON dp.id = u.department_id WHERE {} \
             ORDER BY dp.sort_order, u.sort_order, u.full_name, d.dob, d.id",
            wh.join(" AND ")
        ),
        &b,
    ).await)?;
    let nat = svc.setting("hrm.dependent_nationality").await.and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| "Việt Nam".into());
    let month = |s: String| if s.len() >= 7 { format!("{}/{}", &s[5..7], &s[..4]) } else { String::new() };
    let out: Vec<Vec<String>> = rows
        .iter()
        .enumerate()
        .map(|(i, x)| {
            let mut line = vec![(i + 1).to_string(), vs(x, "taxpayer_name"), vs(x, "taxpayer_tax_code"), vs(x, "full_name"), fmt_d_vn(&vs(x, "dob")), vs(x, "tax_code"), nat.clone(), vs(x, "id_number"), vs(x, "relation")];
            line.extend(std::iter::repeat_n(String::new(), 6));
            line.extend([month(vs(x, "from_date")), month(vs(x, "to_date"))]);
            line.into_iter().map(csv_safe).collect()
        })
        .collect();
    svc.audit(Some(u.id), "hrm.dependent.export", "user", None, &format!("Xuất danh sách đăng ký người phụ thuộc (mẫu 07/ĐK-NPT-TNCN), {} dòng", out.len()), None).await;
    Ok(csv_response(
        &format!("07-DK-NPT-TNCN-{}.csv", today_str()),
        &["STT", "Họ và tên người nộp thuế", "Mã số thuế của người nộp thuế", "Họ và tên người phụ thuộc", "Ngày sinh người phụ thuộc", "Mã số thuế của người phụ thuộc", "Quốc tịch người phụ thuộc",
          "Số CCCD/định danh cá nhân/hộ chiếu của người phụ thuộc", "Quan hệ với người nộp thuế", "Giấy khai sinh: Số", "Giấy khai sinh: Quyển số", "Giấy khai sinh: Quốc gia",
          "Giấy khai sinh: Tỉnh/Thành phố", "Giấy khai sinh: Quận/Huyện", "Giấy khai sinh: Phường/Xã", "Thời gian tính giảm trừ: Từ tháng", "Thời gian tính giảm trừ: Đến tháng"],
        out,
    ))
}

// ── Đề xuất cập nhật thông tin ───────────────────────────────────────────────────────────────
const CR_KINDS: &[(&str, &str)] = &[("profile", "Thông tin hồ sơ"), ("dependent", "Người phụ thuộc, gia đình"), ("document", "Giấy tờ")];
const CR_ACTIONS: &[(&str, &str)] = &[("update", "Cập nhật"), ("create", "Thêm mới"), ("delete", "Xóa")];
const CR_STATUS: &[(&str, &str)] = &[("pending", "Chờ duyệt"), ("approved", "Đã duyệt"), ("rejected", "Từ chối"), ("cancelled", "Đã hủy")];

/// Câu tóm tắt KHÔNG chứa dữ liệu gia đình/giấy tờ (tên thân nhân, loại giấy tờ) — cho người xem không đủ quyền.
pub(super) fn neutral_summary(kind: &str, action: &str) -> String {
    let a = match action { "create" => "Thêm mới", "delete" => "Xóa", _ => "Cập nhật" };
    format!("{a} {}", if kind == "dependent" { "người phụ thuộc" } else { "giấy tờ" })
}
/// Tóm tắt ghi nhật ký hệ thống: đề xuất người phụ thuộc không ghi tên thân nhân.
pub(super) fn audit_summary(kind: &str, action: &str, summary: &str) -> String {
    if kind == "dependent" { neutral_summary(kind, action) } else { summary.to_string() }
}
/// Che một dòng thay đổi của đề xuất người phụ thuộc/giấy tờ?
/// `open` = chính chủ, người gửi đề xuất hoặc người có ĐÚNG `hrm.manage`; `full` = được xem trường nhạy cảm.
/// Không `open` → che MỌI giá trị (họ tên, quan hệ, ngày sinh, ghi chú, ngày/nơi cấp…); `open` mà không `full` → chỉ che trường nhạy cảm.
fn family_mask(sens: bool, full: bool, open: bool) -> bool {
    !open || (sens && !full)
}
/// Rút gọn tóm tắt của một dòng trong DANH SÁCH đề xuất khi người xem không có đúng `hrm.manage`
/// và đề xuất người phụ thuộc/giấy tờ ấy không phải của mình / do mình gửi.
fn redact_list_row(c: &mut Value, viewer_id: i64, sensitive_viewer: bool) {
    let kind = vs(c, "kind");
    if sensitive_viewer || kind == "profile" || vi(c, "user_id") == Some(viewer_id) || vi(c, "created_by") == Some(viewer_id) {
        return;
    }
    c["summary"] = json!(neutral_summary(&kind, &vs(c, "action")));
}

fn add_labels(c: &mut Value) {
    let (k, a, s) = (label_of(CR_KINDS, &vs(c, "kind")), label_of(CR_ACTIONS, &vs(c, "action")), label_of(CR_STATUS, &vs(c, "status")));
    c["kind_label"] = json!(k);
    c["action_label"] = json!(a);
    c["status_label"] = json!(s);
}
pub(super) async fn chg_list(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx") {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match chg_list_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn chg_list_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let mut wh: Vec<String> = vec!["c.deleted_at IS NULL".into()];
    let mut b: Vec<Value> = vec![];
    let hr = HrmService::has_sensitive(&u) || HrmService::can_manage(&u);
    if !hr || q.get("mine").map(String::as_str) == Some("1") {
        wh.push("(c.user_id = ? OR c.created_by = ?)".into());
        b.extend([json!(u.id), json!(u.id)]);
    }
    for (key, list) in [("status", CR_STATUS), ("kind", CR_KINDS)] {
        if let Some(v) = q.get(key).filter(|v| !label_of(list, v).is_empty()) {
            wh.push(format!("c.{key} = ?"));
            b.push(json!(v));
        }
    }
    if let Some(n) = q.get("user_id").and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0) {
        wh.push("c.user_id = ?".into());
        b.push(json!(n));
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        // Người không có đúng quyền hrm.manage không được dò tên thân nhân qua ô tìm kiếm (tóm tắt của người khác đã bị rút gọn).
        if HrmService::has_sensitive(&u) {
            wh.push("(u.full_name LIKE ? OR c.summary LIKE ?)".into());
            b.extend([json!(format!("%{s}%")), json!(format!("%{s}%"))]);
        } else {
            wh.push("(u.full_name LIKE ? OR (c.summary LIKE ? AND (c.kind = 'profile' OR c.user_id = ? OR c.created_by = ?)))".into());
            b.extend([json!(format!("%{s}%")), json!(format!("%{s}%")), json!(u.id), json!(u.id)]);
        }
    }
    let wh = wh.join(" AND ");
    let page = q.get("page").and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(1);
    let size = q.get("size").and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0).unwrap_or(50).min(500);
    let total = e(svc.count(&format!("SELECT COUNT(*) FROM hrm_change_requests c LEFT JOIN users u ON u.id = c.user_id WHERE {wh}"), &b).await)?;
    let mut binds = b.clone();
    binds.extend([json!(size), json!((page - 1).saturating_mul(size))]);
    let mut rows = e(svc.rows(
        &format!(
            "SELECT c.id, c.user_id, c.kind, c.action, c.summary, c.status, c.note, c.source, c.created_by, c.created_at, c.reviewer_id, c.reviewed_at, c.review_note, \
             u.full_name AS user_name, d.name AS department_name, rv.full_name AS reviewer_name \
             FROM hrm_change_requests c LEFT JOIN users u ON u.id = c.user_id LEFT JOIN departments d ON d.id = u.department_id \
             LEFT JOIN users rv ON rv.id = c.reviewer_id WHERE {wh} ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.id DESC LIMIT ? OFFSET ?"
        ),
        &binds,
    ).await)?;
    rows.iter_mut().for_each(add_labels);
    // Tóm tắt đề xuất người phụ thuộc/giấy tờ của NGƯỜI KHÁC chứa tên thân nhân: rút gọn với người không có đúng quyền hrm.manage.
    let sensitive_viewer = HrmService::has_sensitive(&u);
    rows.iter_mut().for_each(|c| redact_list_row(c, u.id, sensitive_viewer));
    if q.get("format").map(String::as_str) == Some("csv") {
        let out = rows
            .iter()
            .map(|x| {
                [vi(x, "id").unwrap_or(0).to_string(), vs(x, "user_name"), vs(x, "department_name"), vs(x, "kind_label"), vs(x, "summary"), fmt_d_vn(&vs(x, "created_at")), vs(x, "status_label"), vs(x, "reviewer_name"), fmt_d_vn(&vs(x, "reviewed_at")), vs(x, "review_note")]
                    .into_iter().map(csv_safe).collect()
            })
            .collect();
        return Ok(csv_response("de-xuat-cap-nhat-thong-tin.csv", &["Số", "Nhân sự", "Phòng", "Loại", "Nội dung", "Ngày gửi", "Trạng thái", "Người duyệt", "Ngày duyệt", "Ý kiến"], out));
    }
    ok(json!({ "rows": rows, "total": total, "page": page, "size": size, "can_review": HrmService::has_sensitive(&u) }))
}

impl HrmService {
    async fn name_of(&self, id: Option<i64>) -> Value {
        match id {
            Some(id) => self.row("SELECT full_name FROM users WHERE id = ?", &[json!(id)]).await.ok().flatten().map_or(Value::Null, |x| x["full_name"].clone()),
            None => Value::Null,
        }
    }
    /// Danh sách thay đổi (nhãn, cũ, mới). Người không có quyền xem nhạy cảm: che `***`.
    /// Đề xuất người phụ thuộc/giấy tờ: người không `open` (không phải chính chủ, người gửi, hay có đúng `hrm.manage`)
    /// chỉ thấy nhãn trường — mọi giá trị đều bị che (xem [`family_mask`]).
    async fn change_lines(&self, cr: &Value, payload: &Value, before: &Value, full: bool, open: bool) -> R<Vec<Value>> {
        let mut lines = vec![];
        if vs(cr, "kind") == "profile" {
            for (k, v) in payload.as_object().cloned().unwrap_or_default() {
                if k == "custom" {
                    for (fid, cv) in v.as_object().cloned().unwrap_or_default() {
                        let n: i64 = fid.trim_start_matches("cf_").parse().unwrap_or(0);
                        // Kể cả trường đã xóa; không tra được thì coi là nhạy cảm (đóng khi lỗi)
                        let f = self.row("SELECT label, sensitive FROM hrm_custom_fields WHERE id = ?", &[json!(n)]).await?;
                        let sens = f.as_ref().is_none_or(|f| vi(f, "sensitive").unwrap_or(0) != 0);
                        let mask = sens && !full;
                        let old = before.get("custom").and_then(|c| c.get(&fid)).cloned().unwrap_or(Value::Null);
                        lines.push(json!({ "key": format!("cf_{n}"), "label": f.map(|f| vs(&f, "label")).unwrap_or_else(|| format!("Trường #{n}")),
                            "before": if mask { json!("***") } else { old }, "after": if mask { json!("***") } else { cv }, "sensitive": sens }));
                    }
                    continue;
                }
                let sens = is_sensitive_key_static(&k);
                let mask = sens && !full;
                lines.push(json!({ "key": k, "label": self.field_label(&k).await,
                    "before": if mask { json!("***") } else { before.get(&k).cloned().unwrap_or(Value::Null) },
                    "after": if mask { json!("***") } else { v }, "sensitive": sens }));
            }
            return Ok(lines);
        }
        let dependent = vs(cr, "kind") == "dependent";
        let labels: &[(&str, &str)] = if dependent {
            &[("full_name", "Họ và tên"), ("relation", "Quan hệ"), ("dob", "Ngày sinh"), ("id_number", "Số định danh/CCCD"), ("tax_code", "Mã số thuế"), ("is_tax_dependent", "Đăng ký giảm trừ gia cảnh"), ("from_date", "Giảm trừ từ ngày"), ("to_date", "Đến ngày"), ("note", "Ghi chú")]
        } else {
            &[("type_id", "Loại giấy tờ"), ("doc_no", "Số hiệu"), ("issue_date", "Ngày cấp"), ("issue_place", "Nơi cấp"), ("expiry_date", "Ngày hết hạn"), ("note", "Ghi chú")]
        };
        let delete = vs(cr, "action") == "delete";
        for (k, label) in labels {
            if (if delete { before.get(*k) } else { payload.get(*k) }).is_none() {
                continue;
            }
            let sens = if dependent { matches!(*k, "id_number" | "tax_code") } else { *k == "doc_no" };
            let mask = family_mask(sens, full, open);
            let mut old = before.get(*k).cloned().unwrap_or(Value::Null);
            let mut new = if delete { Value::Null } else { payload.get(*k).cloned().unwrap_or(Value::Null) };
            if *k == "type_id" {
                for v in [&mut old, &mut new] {
                    let name = match v.as_i64() {
                        Some(id) => self.row("SELECT name FROM hrm_doc_types WHERE id = ?", &[json!(id)]).await?.map_or(Value::Null, |x| x["name"].clone()),
                        None => Value::Null,
                    };
                    *v = name;
                }
            }
            lines.push(json!({ "key": k, "label": label, "before": if mask { json!("***") } else { old }, "after": if mask { json!("***") } else { new }, "sensitive": sens }));
        }
        Ok(lines)
    }
}
async fn change_of(svc: &HrmService, rid: &str) -> Result<Value, Response> {
    let id = id_param(rid)?;
    e(svc.get_change_request(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy đề xuất")))
}
pub(super) async fn chg_detail(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    let mut cr = change_of(&svc, &rid).await?;
    let may_files = HrmService::can_view_change_request(&u, &cr);
    if !may_files && !HrmService::can_manage(&u) {
        return Err(into_resp(forbidden("Bạn không có quyền xem đề xuất này")));
    }
    let uid = vi(&cr, "user_id").unwrap_or(0);
    let full = HrmService::can_view_sensitive(&u, uid);
    let payload = parse_json(cr["payload"].as_str(), json!({}));
    let before = parse_json(cr["before_data"].as_str(), Value::Null);
    // Thông tin gia đình, giấy tờ: chỉ chính chủ, người gửi đề xuất và người có ĐÚNG quyền hrm.manage thấy giá trị.
    let open = full || vi(&cr, "created_by") == Some(u.id);
    let lines = e(svc.change_lines(&cr, &payload, &before, full, open).await)?;
    if !open && vs(&cr, "kind") != "profile" {
        cr["summary"] = json!(neutral_summary(&vs(&cr, "kind"), &vs(&cr, "action")));
    }
    let subject = e(svc.user_row(uid).await)?.unwrap_or_default();
    let files = if may_files {
        e(svc.rows("SELECT id, original_name, mime, size, created_at FROM files WHERE entity = 'hrm_change_request' AND entity_id = ? AND deleted_at IS NULL ORDER BY id", &[cr["id"].clone()]).await)?
    } else {
        vec![]
    };
    add_labels(&mut cr);
    let pending = vs(&cr, "status") == "pending";
    let mine = vi(&cr, "created_by") == Some(u.id) || uid == u.id;
    let created_by_name = svc.name_of(vi(&cr, "created_by")).await;
    let reviewer_name = svc.name_of(vi(&cr, "reviewer_id")).await;
    cr["payload"] = if full { payload } else { Value::Null };
    cr["before_data"] = if full { before } else { Value::Null };
    cr["user_name"] = subject["full_name"].clone();
    cr["department_name"] = subject["department_name"].clone();
    cr["created_by_name"] = created_by_name;
    cr["reviewer_name"] = reviewer_name;
    cr["lines"] = json!(lines);
    cr["files"] = json!(files);
    cr["can"] = json!({ "decide": pending && HrmService::has_sensitive(&u), "cancel": pending && mine });
    ok(cr)
}
/// Duyệt/từ chối + phát `hrm.change_request.decided` (không kèm giá trị trường) sang cầu A3.
async fn decide(st: &crate::AppState, svc: &HrmService, u: &User, cr: &Value, approve: bool, note: Option<String>) -> R<Option<i64>> {
    let result = svc.decide_change_request(u, cr, approve, note.clone()).await?;
    crate::onboarding::on_change_decided(&st.pg, cr, if approve { "approved" } else { "rejected" }, u.id, note.as_deref()).await;
    st.events.emit("hrm.change_request.decided", json!({
        "id": cr["id"], "type": "hrm.change_request", "title": cr["summary"], "status": if approve { "approved" } else { "rejected" },
        "user_id": cr["user_id"], "actor_id": u.id, "source": cr["source"], "source_id": cr["source_id"], "note": note,
    }));
    Ok(result)
}
fn review_note(body: Option<Json<Value>>) -> Result<Option<String>, Response> {
    let note = body.and_then(|Json(b)| b.get("note").and_then(Value::as_str).map(|s| s.trim().to_string())).filter(|s| !s.is_empty());
    if note.as_ref().is_some_and(|n| n.chars().count() > 2000) {
        return Err(bad_r("Ý kiến tối đa 2000 ký tự"));
    }
    Ok(note)
}
pub(super) async fn chg_approve(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let cr = change_of(&svc, &rid).await?;
    let note = review_note(body)?;
    let result = e(decide(&st, &svc, &u, &cr, true, note).await)?;
    ok(json!({ "ok": true, "result_id": result }))
}
pub(super) async fn chg_reject(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let cr = change_of(&svc, &rid).await?;
    let note = review_note(body)?.ok_or_else(|| bad_r("Lý do từ chối là bắt buộc"))?;
    e(decide(&st, &svc, &u, &cr, false, Some(note)).await)?;
    ok(json!({ "ok": true }))
}
/// Duyệt/từ chối hàng loạt: đề xuất lỗi không làm hỏng các đề xuất khác.
pub(super) async fn chg_bulk(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let ids = id_list(&body, "ids", "Danh sách đề xuất")?;
    if ids.is_empty() {
        return Err(bad_r("Chưa chọn đề xuất nào"));
    }
    if ids.len() > 200 {
        return Err(bad_r("Tối đa 200 đề xuất mỗi lần"));
    }
    let approve = match body.get("action").and_then(Value::as_str) {
        Some("approve") => true,
        Some("reject") => false,
        _ => return Err(bad_r("Thao tác không hợp lệ")),
    };
    let note = review_note(Some(Json(body.clone())))?;
    if !approve && note.is_none() {
        return Err(bad_r("Cần nhập lý do từ chối"));
    }
    let mut results = vec![];
    for id in ids {
        let r0 = match e(svc.get_change_request(id).await)? {
            None => json!({ "id": id, "ok": false, "error": "Không tìm thấy" }),
            Some(cr) => match decide(&st, &svc, &u, &cr, approve, note.clone()).await {
                Ok(_) => json!({ "id": id, "ok": true }),
                Err((_, m)) => json!({ "id": id, "ok": false, "error": m }),
            },
        };
        results.push(r0);
    }
    let done = results.iter().filter(|x| x["ok"] == json!(true)).count();
    ok(json!({ "ok": true, "done": done, "failed": results.len() - done, "results": results }))
}
pub(super) async fn chg_cancel(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    let cr = change_of(&svc, &rid).await?;
    if vi(&cr, "created_by") != Some(u.id) && vi(&cr, "user_id") != Some(u.id) {
        return Err(into_resp(forbidden("Chỉ người gửi được hủy đề xuất")));
    }
    let n = e(svc.exec("UPDATE hrm_change_requests SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'", &[json!(now_str()), cr["id"].clone()]).await)?;
    if n == 0 {
        return Err(bad_r("Đề xuất không còn ở trạng thái chờ duyệt"));
    }
    svc.audit(Some(u.id), "hrm.change.cancel", "hrm_change_request", vi(&cr, "id"), &format!("Hủy đề xuất cập nhật thông tin: {}", audit_summary(&vs(&cr, "kind"), &vs(&cr, "action"), &vs(&cr, "summary"))), None).await;
    crate::onboarding::on_change_decided(&st.pg, &cr, "cancelled", u.id, None).await;
    st.events.emit("hrm.change_request.decided", json!({ "id": cr["id"], "type": "hrm.change_request", "status": "cancelled", "user_id": cr["user_id"], "actor_id": u.id, "source": cr["source"], "source_id": cr["source_id"] }));
    ok(json!({ "ok": true }))
}

// ── Quy định tự cập nhật ─────────────────────────────────────────────────────────────────────
const POLICY: &[(&str, &str)] = &[("direct", "Sửa thẳng"), ("approval", "Phải duyệt"), ("none", "Không được tự sửa")];
pub(super) async fn edit_policy_get(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let pol = e(svc.policy().await)?;
    let item = |k: String, label: String, group: String, allow: bool| json!({ "value": pol.get(&k).cloned().unwrap_or(Value::Null), "key": k, "label": label, "group": group, "allow_direct": allow });
    let mut items: Vec<Value> = USER_FIELDS.iter().map(|f| item(f.key.into(), f.label.into(), "Thông tin chung".into(), f.key != "joined_at")).collect();
    for f in FIELDS {
        let group = match f.group {
            "personal" => "Cá nhân, liên hệ",
            "sensitive" => "Giấy tờ tùy thân, BHXH, thuế, ngân hàng (nhạy cảm)",
            "qualification" => "Trình độ",
            _ => "Công việc, tiền lương",
        };
        items.push(item(f.key.into(), f.label.into(), group.into(), f.group != "employment"));
    }
    for f in e(svc.custom_fields(true).await)? {
        let g = vs(&f, "group_name");
        items.push(item(format!("cf_{}", vi(&f, "id").unwrap_or(0)), vs(&f, "label"), format!("Trường tùy chỉnh{}", if g.is_empty() { String::new() } else { format!(": {g}") }), true));
    }
    let options: Map<String, Value> = POLICY.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    ok(json!({ "items": items, "options": options, "note": "Người phụ thuộc và giấy tờ do nhân viên tự khai luôn phải được duyệt." }))
}
pub(super) async fn edit_policy_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let pol = e(svc.policy().await)?;
    let mut saved = svc.setting("hrm.self_edit_policy").await.and_then(|v| v.as_object().cloned()).unwrap_or_default();
    for (k, v) in body.as_object().cloned().unwrap_or_default() {
        if !pol.contains_key(&k) {
            continue;
        }
        if label_of(POLICY, v.as_str().unwrap_or("")).is_empty() {
            return Err(bad_r(format!("Giá trị không hợp lệ cho {}", svc.field_label(&k).await)));
        }
        saved.insert(k, v);
    }
    let saved = Value::Object(saved);
    e(svc.set_setting("hrm.self_edit_policy", &saved, u.id).await)?;
    svc.audit(Some(u.id), "hrm.edit_policy", "settings", None, "Cập nhật quy định tự cập nhật thông tin hồ sơ", Some(saved)).await;
    ok(json!({ "ok": true, "policy": e(svc.policy().await)? }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    #[test]
    fn tom_tat_trung_tinh_khong_co_ten_than_nhan() {
        assert_eq!(neutral_summary("dependent", "create"), "Thêm mới người phụ thuộc");
        assert_eq!(neutral_summary("dependent", "delete"), "Xóa người phụ thuộc");
        assert_eq!(neutral_summary("document", "update"), "Cập nhật giấy tờ");
        // Nhật ký: người phụ thuộc bỏ tên; hồ sơ và giấy tờ giữ nguyên tóm tắt (không chứa tên thân nhân).
        assert_eq!(audit_summary("dependent", "create", "Thêm mới người phụ thuộc: Nguyễn Văn B"), "Thêm mới người phụ thuộc");
        assert_eq!(audit_summary("profile", "update", "Cập nhật: Dân tộc"), "Cập nhật: Dân tộc");
        assert_eq!(audit_summary("document", "create", "Thêm mới giấy tờ: Bằng đại học"), "Thêm mới giấy tờ: Bằng đại học");
    }

    #[test]
    fn che_gia_tri_gia_dinh_theo_nguoi_xem() {
        // Không open (quản trị `*`): che mọi trường, kể cả trường không nhạy cảm.
        assert!(family_mask(false, false, false));
        assert!(family_mask(true, false, false));
        // Người gửi đề xuất nhưng không phải chính chủ: chỉ che trường nhạy cảm.
        assert!(!family_mask(false, false, true));
        assert!(family_mask(true, false, true));
        // Chính chủ / đúng quyền hrm.manage: không che gì.
        assert!(!family_mask(false, true, true));
        assert!(!family_mask(true, true, true));
    }

    #[test]
    fn danh_sach_rut_gon_tom_tat_cua_nguoi_khac() {
        let row = || json!({ "id": 1, "user_id": 2, "created_by": 2, "kind": "dependent", "action": "create", "summary": "Thêm mới người phụ thuộc: Nguyễn Văn B" });
        let mut c = row();
        redact_list_row(&mut c, 9, false);
        assert_eq!(c["summary"], json!("Thêm mới người phụ thuộc"));
        for (viewer, sensitive) in [(2, false), (9, true)] {
            let mut c = row();
            redact_list_row(&mut c, viewer, sensitive);
            assert_eq!(c["summary"], json!("Thêm mới người phụ thuộc: Nguyễn Văn B"), "chính chủ / đúng quyền hrm.manage giữ nguyên");
        }
        let mut p = json!({ "user_id": 2, "created_by": 2, "kind": "profile", "action": "update", "summary": "Cập nhật: Dân tộc" });
        redact_list_row(&mut p, 9, false);
        assert_eq!(p["summary"], json!("Cập nhật: Dân tộc"));
    }

    #[tokio::test]
    async fn dong_de_xuat_nguoi_phu_thuoc_bi_che_khi_khong_du_quyen() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        let svc = HrmService::new(db);
        let cr = json!({ "id": 1, "user_id": 2, "created_by": 2, "kind": "dependent", "action": "create" });
        let payload = json!({ "full_name": "Nguyễn Văn B", "relation": "Con", "dob": "2015-01-02", "id_number": "079000000001", "note": "ghi chú" });
        // Quản trị `*` (không đúng quyền hrm.manage, không phải chính chủ/người gửi): mọi giá trị là `***`, nhãn giữ nguyên.
        let admin = user(1, &["*"], true);
        let full = HrmService::can_view_sensitive(&admin, 2);
        assert!(!full);
        let lines = svc.change_lines(&cr, &payload, &Value::Null, full, false).await.unwrap();
        assert_eq!(lines.len(), 5);
        for l in &lines {
            assert_eq!(l["before"], json!("***"), "{l}");
            assert_eq!(l["after"], json!("***"), "{l}");
            assert!(!l["label"].as_str().unwrap_or("").is_empty());
        }
        assert!(!serde_json::to_string(&lines).unwrap().contains("Nguyễn Văn B"));
        // Đúng quyền hrm.manage: thấy đủ.
        let hr = user(3, &[PERM_MANAGE], false);
        let full = HrmService::can_view_sensitive(&hr, 2);
        let lines = svc.change_lines(&cr, &payload, &Value::Null, full, full).await.unwrap();
        let get = |k: &str| lines.iter().find(|l| l["key"] == json!(k)).map(|l| l["after"].clone()).unwrap_or(Value::Null);
        assert_eq!(get("full_name"), json!("Nguyễn Văn B"));
        assert_eq!(get("id_number"), json!("079000000001"));
        // Người gửi không phải chính chủ: thấy giá trị thường, trường nhạy cảm vẫn che.
        let lines = svc.change_lines(&cr, &payload, &Value::Null, false, true).await.unwrap();
        let get = |k: &str| lines.iter().find(|l| l["key"] == json!(k)).map(|l| l["after"].clone()).unwrap_or(Value::Null);
        assert_eq!(get("relation"), json!("Con"));
        assert_eq!(get("id_number"), json!("***"));
    }
}
