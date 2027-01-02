//! Mẫu quy trình: meta, CRUD, chuẩn hóa bước/cấu hình, thống kê, báo cáo phễu, xuất lịch sử bước,
//! lưu trữ hàng loạt, nạp mẫu theo Base. Port `server/modules/workflow/{index,extras,seed}.js`.

use super::engine::{self, can_manage};
use super::kit::{self, list, st, text_of, truthy};
use super::{fields, *};
use crate::auth::AuthUser;
use crate::meetings::now_str;
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use std::collections::{BTreeSet, HashSet};

pub(crate) type Q = Query<HashMap<String, String>>;

/// Quy trình chưa xóa, không có ⇒ 404.
pub(crate) async fn load_tpl(db: &mut Db, id: &str) -> R<Value> {
    db.tpl(id_param(id)?).await?.ok_or_else(|| nf("Không tìm thấy quy trình"))
}
pub(crate) fn step_title(step_no: &Value, name: &str) -> String {
    if name.starts_with(|c: char| c.is_ascii_digit()) {
        name.to_string()
    } else {
        format!("{}. {name}", int(step_no).unwrap_or(0))
    }
}
pub(crate) async fn can_import(u: &User, t: &Value) -> bool {
    u.can(PERM_TEMPLATES) || can_manage(u, t)
}
fn round1(x: f64) -> Value {
    kit::num((x * 10.0).round() / 10.0)
}
fn pct(a: usize, b: usize) -> Value {
    if b == 0 { Value::Null } else { round1(a as f64 * 100.0 / b as f64) }
}

// ── Cấu hình ─────────────────────────────────────────────────────────────────
/// Đã cấu hình máy chủ thư hay chưa — CHỈ báo trạng thái, không bật và không gửi gì.
/// Khớp `isConfigured()` của Node (`server/core/mail.js`): có `mail.host` VÀ có địa chỉ gửi
/// (`mail.from_addr`, hoặc `mail.user` nếu nó là một địa chỉ thư hợp lệ).
pub(super) async fn mail_configured(db: &mut Db) -> R<bool> {
    let host = super::extras::setting_str(db, "mail.host", "").await?;
    let mut from = super::extras::setting_str(db, "mail.from_addr", "").await?;
    if from.is_empty() {
        let user = super::extras::setting_str(db, "mail.user", "").await?;
        if crate::recruit::email_ok(&user) {
            from = user;
        }
    }
    Ok(!host.is_empty() && !from.is_empty())
}
pub async fn meta(w: Wf, AuthUser(u): AuthUser) -> Out {
    let mut db = w.read(&u).await?;
    let mail_cfg = mail_configured(&mut db).await?;
    let roles = db.rows("SELECT code, name FROM roles ORDER BY id", &[]).await?;
    let tables: Vec<Value> = db
        .rows("SELECT id, name FROM tbl_tables WHERE deleted_at IS NULL ORDER BY name", &[])
        .await
        .unwrap_or_default()
        .iter()
        .map(|t| json!({ "id": text_of(&t["id"]), "name": t["name"] }))
        .collect();
    ok(json!({
        "assigneeTypes": assignee_types(), "fieldTypes": fields::field_types(),
        "ioTypes": { "input": "Đầu vào (cần có khi vào bước)", "output": "Đầu ra (nhập trước khi chuyển bước)" },
        "statuses": job_statuses(), "visitResults": visit_results(), "counterReset": counter_resets(),
        "defaultCounterPattern": DEFAULT_COUNTER_PATTERN, "otherReason": OTHER_REASON, "roles": roles,
        "canManageTemplates": u.can(PERM_TEMPLATES), "canViewAll": u.can(PERM_VIEW_ALL),
        "assignKinds": assign_kinds(), "prevEdit": prev_edit(), "backModes": back_modes(),
        "emailEvents": email_events(), "emailTo": email_to(), "emailVars": ["ma_phieu", "so_phieu", "tieu_de", "quy_trinh", "buoc", "nguoi_xu_ly", "han_buoc", "nguoi_tao", "lien_ket"],
        "colTypes": kit::col_types(), "condOps": kit::ops(), "mailConfigured": mail_cfg,
        "hasTables": !tables.is_empty(), "tables": tables, "hasEsign": u.can("esign.use"), "hasRequests": true,
    }))
}
fn email_events() -> Value {
    json!({ "enter": "Phiếu vào bước", "done": "Phiếu hoàn thành", "failed": "Phiếu thất bại", "overdue": "Phiếu quá hạn bước" })
}
fn email_to() -> Value {
    json!({ "assignee": "Người xử lý", "creator": "Người tạo phiếu", "followers": "Người theo dõi", "managers": "Quản lý quy trình" })
}

// ── Đọc mẫu ──────────────────────────────────────────────────────────────────
/// `t` là bản ghi đã `decode_tpl`.
async fn tpl_out(db: &mut Db, u: &User, mut x: Value, lite: bool) -> R<Value> {
    let id = n(&x, "id").unwrap_or(0);
    let steps = db.steps_of(id).await?;
    let manage = can_manage(u, &x);
    let create = truthy(x.get("is_active")) && engine::can_create(db, u, &x).await?;
    let view_all = engine::can_view_tpl_jobs(db, u, &x).await?;
    let mut fw = vec![];
    for f in ids_of(&x["forwards"]) {
        if let Some(r) = db.row("SELECT id, name, is_active FROM wf_templates WHERE id = ? AND deleted_at IS NULL", &p![f]).await? {
            fw.push(r);
        }
    }
    let next = engine::counter_next(&x);
    let count = list(&x, "fields").iter().filter(|f| st(f, "type") != "title").count();
    let import = can_import(u, &x).await;
    if let Some(m) = x.as_object_mut() {
        m.insert("steps".into(), json!(steps));
        m.insert("can_manage_jobs".into(), json!(manage));
        m.insert("can_create".into(), json!(create));
        m.insert("can_view_all_jobs".into(), json!(view_all));
        m.insert("can_import".into(), json!(import));
        m.insert("counter_next".into(), json!(next));
        m.insert("forwards_info".into(), json!(fw));
        m.insert("field_count".into(), json!(count));
        if lite {
            m.remove("fields");
        }
    }
    Ok(x)
}

pub async fn list_all(w: Wf, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let mut db = w.read(&u).await?;
    let all = q.get("all").is_some_and(|v| v == "1") && u.can(PERM_TEMPLATES);
    let lite = q.get("lite").is_some_and(|v| v == "1");
    let (vis, vb) = engine::visible_where(&mut db, &u).await?;
    let mut binds = vec![json!(now_str()), json!(u.id)];
    binds.extend(vb);
    let sql = format!(
        "SELECT j.template_id, j.status, COUNT(*) AS n, SUM(CASE WHEN j.status = 'active' AND j.step_due_at < ? THEN 1 ELSE 0 END) AS od, \
         SUM(CASE WHEN j.status = 'active' AND j.assignee_id = ? THEN 1 ELSE 0 END) AS mine \
         FROM wf_jobs j WHERE j.deleted_at IS NULL AND {vis} GROUP BY j.template_id, j.status"
    );
    let counts = db.rows(&sql, &binds).await?;
    let rows = db
        .rows(
            &format!(
                "SELECT t.*, d.name AS department_name, d.sort_order AS dept_sort FROM wf_templates t LEFT JOIN departments d ON d.id = t.department_id \
                 WHERE t.deleted_at IS NULL {} ORDER BY t.is_active DESC, COALESCE(d.sort_order, 999), t.sort_order, t.id",
                if all { "" } else { "AND t.is_active = 1" }
            ),
            &[],
        )
        .await?;
    let mut out = vec![];
    for r in rows {
        let id = n(&r, "id");
        let mine: Vec<&Value> = counts.iter().filter(|c| n(c, "template_id") == id).collect();
        let by = |s: &str| mine.iter().filter(|c| st(c, "status") == s).filter_map(|c| n(c, "n")).sum::<i64>();
        let sum = |k: &str| mine.iter().filter_map(|c| n(c, k)).sum::<i64>();
        let extra = json!({ "active_count": by("active"), "done_count": by("done"), "failed_count": by("failed"), "overdue_count": sum("od"), "my_count": sum("mine") });
        let mut x = tpl_out(&mut db, &u, engine::decode_tpl(r), lite).await?;
        if let (Some(a), Some(b)) = (x.as_object_mut(), extra.as_object()) {
            a.extend(b.clone());
        }
        out.push(x);
    }
    ok(json!(out))
}

pub async fn detail(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let mut db = w.read(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    if !truthy(t.get("is_active")) && !u.can(PERM_TEMPLATES) {
        return Err(nf("Quy trình đã ngừng sử dụng"));
    }
    let dept = match n(&t, "department_id") {
        Some(d) => db.row("SELECT name FROM departments WHERE id = ?", &p![d]).await?.map(|r| r["name"].clone()),
        None => None,
    };
    let mut out = tpl_out(&mut db, &u, t, false).await?;
    out["department_name"] = dept.unwrap_or(Value::Null);
    ok(out)
}

// ── Chuẩn hóa dữ liệu gửi lên ────────────────────────────────────────────────
fn loose_bool(v: &Value) -> bool {
    match v {
        Value::Bool(b) => *b,
        Value::Number(x) => x.as_f64().is_some_and(|f| f != 0.0),
        Value::String(s) => matches!(s.as_str(), "1" | "true"),
        _ => false,
    }
}
async fn exists(db: &mut Db, table_sql: &'static str, id: i64) -> R<bool> {
    Ok(db.int(table_sql, &p![id]).await? > 0)
}
const USER_SQL: &str = "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL";
const DEPT_SQL: &str = "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL";
async fn keep(db: &mut Db, sql: &'static str, v: &Value, max: usize) -> R<Vec<i64>> {
    let mut out = vec![];
    for id in ids_of(v) {
        if out.len() < max && exists(db, sql, id).await? {
            out.push(id);
        }
    }
    Ok(out)
}
async fn role_exists(db: &mut Db, code: &str) -> R<bool> {
    Ok(db.int("SELECT COUNT(*) FROM roles WHERE code = ?", &p![code]).await? > 0)
}

fn gen_key(used: &HashSet<String>) -> String {
    loop {
        let mut b = [0u8; 4];
        let _ = getrandom::fill(&mut b);
        let k = format!("b{:06x}", u32::from_le_bytes(b) & 0xff_ffff);
        if !used.contains(&k) {
            return k;
        }
    }
}

/// Đích giao (user / role / department) của bước hoặc quy tắc → ghi vào `out`.
async fn put_target(db: &mut Db, src: &Value, kind: &str, out: &mut Map<String, Value>, at: &str) -> R<()> {
    match kind {
        "user" => {
            let id = n(src, "assignee_user_id").unwrap_or(0);
            if !exists(db, USER_SQL, id).await? {
                return Err(bad(format!("{at}: cần chọn người phụ trách")));
            }
            out.insert("assignee_user_id".into(), json!(id));
        }
        "role" => {
            let code = s(src, "assignee_role");
            if !role_exists(db, &code).await? {
                return Err(bad(format!("{at}: cần chọn vai trò")));
            }
            out.insert("assignee_role".into(), json!(code));
        }
        "department" => {
            let id = n(src, "assignee_dept_id").unwrap_or(0);
            if !exists(db, DEPT_SQL, id).await? {
                return Err(bad(format!("{at}: cần chọn phòng")));
            }
            out.insert("assignee_dept_id".into(), json!(id));
        }
        _ => {}
    }
    Ok(())
}

async fn norm_steps(db: &mut Db, raw: &Value) -> R<Vec<Value>> {
    let parsed = engine::parse(raw, Value::Null);
    let Some(items) = parsed.as_array().filter(|a| !a.is_empty()) else { return Err(bad("Quy trình cần ít nhất một bước")) };
    if items.len() > 40 {
        return Err(bad("Quy trình tối đa 40 bước"));
    }
    let mut used = HashSet::new();
    let mut out = vec![];
    for (i, x) in items.iter().enumerate() {
        let name = text(x, "name", 200).ok_or_else(|| bad(format!("Bước thứ {} chưa có tên", i + 1)))?;
        let kind = match st(x, "assignee_type") {
            "" => "creator",
            k => k,
        };
        if assignee_types().get(kind).is_none() {
            return Err(bad(format!("Bước \"{name}\": cách xác định người phụ trách không hợp lệ")));
        }
        let mut key = s(x, "step_key").trim().to_string();
        let valid = !key.is_empty() && key.len() <= 40 && key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
        if !valid || used.contains(&key) {
            key = gen_key(&used);
        }
        used.insert(key.clone());
        let days = match x.get("duration_days") {
            None | Some(Value::Null) => None,
            Some(Value::String(v)) if v.is_empty() => None,
            Some(v) => Some(int(v).filter(|d| (0..=365).contains(d)).ok_or_else(|| bad(format!("Bước \"{name}\": thời hạn phải là số ngày làm việc từ 0 đến 365")))?),
        };
        let followers = keep(db, USER_SQL, &x["followers"], 200).await?;
        let follower_depts = keep(db, DEPT_SQL, &x["follower_depts"], 200).await?;
        let mut m = Map::new();
        m.insert("id".into(), json!(n(x, "id").filter(|v| *v > 0)));
        m.insert("name".into(), json!(name));
        m.insert("step_key".into(), json!(key));
        m.insert("description".into(), json!(text(x, "description", 2000)));
        m.insert("assignee_type".into(), json!(kind));
        m.insert("duration_days".into(), json!(days));
        m.insert("is_final".into(), json!(truthy(x.get("is_final")) as i64));
        m.insert("followers".into(), json!(followers));
        m.insert("follower_depts".into(), json!(follower_depts));
        m.insert("config".into(), x.get("config").filter(|c| c.is_object()).cloned().unwrap_or(json!({})));
        put_target(db, x, kind, &mut m, &format!("Bước \"{name}\"")).await?;
        out.push(Value::Object(m));
    }
    Ok(out)
}

fn cond_of(x: &Value, flds: &[Value], at: &str) -> R<Value> {
    kit::norm_cond_tree(x.get("cond"), flds, at).map_err(bad)?.ok_or_else(|| bad(format!("{at}: cần ít nhất một điều kiện")))
}

async fn norm_step_config(db: &mut Db, cfg: &Value, flds: &[Value], name: &str, step_no: usize, order: &HashMap<String, usize>) -> R<Value> {
    let mut out = Map::new();
    let kind = if assign_kinds().get(st(cfg, "assign_kind")).is_some() { st(cfg, "assign_kind") } else { "default" };
    if kind != "default" {
        out.insert("assign_kind".into(), json!(kind));
    }
    let pu = keep(db, USER_SQL, &cfg["pool_users"], 200).await?;
    let pd = keep(db, DEPT_SQL, &cfg["pool_depts"], 50).await?;
    if matches!(kind, "random" | "least_busy") && pu.is_empty() && pd.is_empty() {
        return Err(bad(format!("Bước \"{name}\": kiểu giao {} cần chọn người hoặc phòng trong nhóm", text_of(&assign_kinds()[kind]).to_lowercase())));
    }
    if !pu.is_empty() {
        out.insert("pool_users".into(), json!(pu));
    }
    if !pd.is_empty() {
        out.insert("pool_depts".into(), json!(pd));
    }
    let mut rules = vec![];
    for (i, r) in list(cfg, "assign_rules").iter().take(20).enumerate() {
        let at = format!("Bước \"{name}\", quy tắc giao người thứ {}", i + 1);
        let cond = cond_of(r, flds, &at)?;
        let k = if assignee_types().get(st(r, "assignee_type")).is_some() { st(r, "assignee_type") } else { "user" };
        let mut m = Map::new();
        m.insert("cond".into(), cond);
        m.insert("assignee_type".into(), json!(k));
        put_target(db, r, k, &mut m, &at).await?;
        rules.push(Value::Object(m));
    }
    if !rules.is_empty() {
        out.insert("assign_rules".into(), json!(rules));
    }
    let mut jumps = vec![];
    for (i, r) in list(cfg, "jumps").iter().take(10).enumerate() {
        let at = format!("Bước \"{name}\", quy tắc tự chuyển bước thứ {}", i + 1);
        let cond = cond_of(r, flds, &at)?;
        let to = s(r, "to");
        let no = order.get(&to).copied().ok_or_else(|| bad(format!("{at}: bước đến không hợp lệ")))?;
        if no <= step_no {
            return Err(bad(format!("{at}: chỉ tự chuyển tới bước phía sau")));
        }
        jumps.push(json!({ "cond": cond, "to": to }));
    }
    if !jumps.is_empty() {
        out.insert("jumps".into(), json!(jumps));
    }
    let mut sla = vec![];
    for (i, r) in list(cfg, "sla_rules").iter().take(10).enumerate() {
        let at = format!("Bước \"{name}\", thời hạn theo điều kiện thứ {}", i + 1);
        let cond = cond_of(r, flds, &at)?;
        let days = n(r, "days").filter(|d| (0..=365).contains(d)).ok_or_else(|| bad(format!("{at}: thời hạn phải là số ngày làm việc từ 0 đến 365")))?;
        sla.push(json!({ "cond": cond, "days": days }));
    }
    if !sla.is_empty() {
        out.insert("sla_rules".into(), json!(sla));
    }
    // Bắt buộc ký thì đương nhiên được phép trình ký.
    if truthy(cfg.get("require_sign")) {
        out.insert("require_sign".into(), json!(true));
        out.insert("esign".into(), json!(true));
    }
    let cl: Vec<String> = kit::options_of(cfg.get("checklist"), &['\n'])
        .into_iter()
        .map(|x| x.trim().chars().take(300).collect::<String>())
        .filter(|x| !x.is_empty())
        .take(30)
        .collect();
    if !cl.is_empty() {
        out.insert("checklist".into(), json!(cl));
        if truthy(cfg.get("checklist_required")) {
            out.insert("checklist_required".into(), json!(true));
        }
    }
    if truthy(cfg.get("esign")) {
        out.insert("esign".into(), json!(true));
    }
    // Chế độ nhận việc của bước. Tên lấy Y NGUYÊN từ `requests::flow::STEP_MODES` để hai
    // phân hệ không đặt hai bộ tên cho cùng một khái niệm. `sequential` = hành vi hiện tại.
    // Xem `docs/giao-dien/BUOC-SONG-SONG-QUY-TRINH.md`.
    if let Some(v) = cfg.get("mode").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        let m = v.as_str().unwrap_or("");
        if !crate::requests::flow::STEP_MODES.iter().any(|(k, _)| *k == m) {
            return Err(bad(format!("Bước \"{name}\": chế độ nhận việc không hợp lệ")));
        }
        if m != "sequential" {
            out.insert("mode".into(), json!(m));
        }
    }

    // Hạn PHÂN CÔNG (ngày làm việc), tách khỏi hạn LÀM XONG. Dùng khi bước để người phụ
    // trách tự chọn người xử lý (`assign_kind = owner_decides`): bao lâu phải chọn xong.
    if let Some(v) = cfg.get("assign_sla_days").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        let d = int(v)
            .filter(|d| (0..=365).contains(d))
            .ok_or_else(|| bad(format!("Bước \"{name}\": hạn phân công phải từ 0 đến 365 ngày")))?;
        if d > 0 {
            out.insert("assign_sla_days".into(), json!(d));
        }
    }
    Ok(Value::Object(out))
}

fn norm_options(o: &Value, keys: &HashSet<String>) -> R<Value> {
    let mut out = Map::new();
    if truthy(o.get("lock_general")) {
        out.insert("lock_general".into(), json!(true));
    }
    for (k, all, def) in [("prev_edit", prev_edit(), "locked"), ("back_mode", back_modes(), "any")] {
        let v = st(o, k);
        if all.get(v).is_some() && v != def {
            out.insert(k.into(), json!(v));
        }
    }
    let days = o.get("auto_archive_days").filter(|v| !v.is_null() && v.as_str() != Some(""));
    if let Some(v) = days {
        let d = int(v).filter(|d| (0..=3650).contains(d)).ok_or_else(|| bad("Số ngày tự lưu trữ phải từ 0 đến 3650"))?;
        if d > 0 {
            out.insert("auto_archive_days".into(), json!(d));
        }
    }
    // Lý do lưu trữ: mặc định cho lần tự lưu trữ, và có bắt buộc nhập khi lưu trữ tay không.
    let ly_do = st(o, "auto_archive_reason");
    if !ly_do.is_empty() {
        if ly_do.chars().count() > 200 {
            return Err(bad("Lý do lưu trữ mặc định không quá 200 ký tự"));
        }
        out.insert("auto_archive_reason".into(), json!(ly_do));
    }
    if truthy(o.get("archive_reason_required")) {
        out.insert("archive_reason_required".into(), json!(true));
    }
    // Thư được xếp hàng ở `mail.rs` khi phiếu vào bước / kết thúc / quá hạn.
    let mut rules = vec![];
    for (i, r) in list(o, "email_rules").iter().take(20).enumerate() {
        let at = format!("Mẫu email thứ {}", i + 1);
        if email_events().get(st(r, "event")).is_none() {
            return Err(bad(format!("{at}: sự kiện không hợp lệ")));
        }
        let to: BTreeSet<String> = list(r, "to").iter().map(text_of).filter(|x| email_to().get(x).is_some()).collect();
        if to.is_empty() {
            return Err(bad(format!("{at}: cần chọn người nhận")));
        }
        let subject = text(r, "subject", 200).ok_or_else(|| bad(format!("{at}: cần nhập tiêu đề thư")))?;
        let step = if keys.contains(st(r, "step_key")) { st(r, "step_key") } else { "" };
        rules.push(json!({ "event": r["event"], "step_key": step, "to": to, "subject": subject, "body": text(r, "body", 4000).unwrap_or_default(), "active": r["active"] != json!(false) }));
    }
    if !rules.is_empty() {
        out.insert("email_rules".into(), json!(rules));
    }
    Ok(Value::Object(out))
}

/// Cột cần ghi (tên cột cố định trong mã) + danh sách bước (None = không đổi bước).
async fn payload(db: &mut Db, body: &Value, tid: Option<i64>) -> R<(Vec<(&'static str, Value)>, Option<Vec<Value>>)> {
    let partial = tid.is_some();
    let empty = Map::new();
    let b = body.as_object().unwrap_or(&empty);
    let mut data: Vec<(&'static str, Value)> = vec![];
    let cur = match tid {
        Some(id) => db.tpl(id).await?,
        None => None,
    };

    if !partial || b.contains_key("name") {
        data.push(("name", json!(text(body, "name", 200).ok_or_else(|| bad("Tên quy trình là bắt buộc"))?)));
    }
    if let Some(c) = text(body, "code", 40) {
        if c.chars().count() > 10 || !c.chars().all(|x| x.is_ascii_alphanumeric() || x == 'Đ' || x == 'đ') {
            return Err(bad("Ký hiệu mã phiếu không hợp lệ (tối đa 10 chữ, số)"));
        }
        data.push(("code", json!(c.to_uppercase())));
    }
    if b.contains_key("description") {
        data.push(("description", json!(text(body, "description", 4000))));
    }
    if b.contains_key("color") {
        let c = text(body, "color", 20);
        if c.as_deref().is_some_and(|c| !c.starts_with('#') || !(4..=9).contains(&c.len()) || !c[1..].chars().all(|x| x.is_ascii_hexdigit())) {
            return Err(bad("Màu không hợp lệ"));
        }
        data.push(("color", json!(c)));
    }
    if b.contains_key("department_id") {
        let d = n(body, "department_id").filter(|d| *d > 0);
        if let Some(d) = d {
            if !exists(db, DEPT_SQL, d).await? {
                return Err(bad("Phòng phụ trách không tồn tại"));
            }
        }
        data.push(("department_id", json!(d)));
    }
    for (k, col) in [("is_active", "is_active"), ("counter_enabled", "counter_enabled")] {
        if let Some(v) = b.get(k).filter(|v| !v.is_null()) {
            data.push((col, json!(loose_bool(v) as i64)));
        }
    }
    if let Some(v) = n(body, "sort_order") {
        data.push(("sort_order", json!(v)));
    }
    if b.contains_key("counter_pattern") {
        let p = text(body, "counter_pattern", 100).unwrap_or_else(|| DEFAULT_COUNTER_PATTERN.into());
        if !p.contains("{counter}") {
            return Err(bad("Mẫu số phiếu phải có {counter}"));
        }
        data.push(("counter_pattern", json!(p)));
    }
    let mut reset = None;
    if let Some(r) = text(body, "counter_reset", 10) {
        if counter_resets().get(&r).is_none() {
            return Err(bad("Cách đánh số không hợp lệ"));
        }
        data.push(("counter_reset", json!(r)));
        reset = Some(r);
    }
    if let Some(v) = b.get("counter_next").filter(|v| !v.is_null() && v.as_str() != Some("")) {
        let next = int(v).filter(|x| (1..=1_000_000_000).contains(x)).ok_or_else(|| bad("Số phiếu tiếp theo phải là số nguyên dương"))?;
        let reset = reset.or_else(|| cur.as_ref().map(|c| s(c, "counter_reset"))).unwrap_or_else(|| "none".into());
        data.push(("counter_value", json!(next - 1)));
        data.push(("counter_period", json!(engine::period_key(&reset))));
    }

    let existing = match tid {
        Some(id) => db.steps_of(id).await?,
        None => vec![],
    };
    let mut steps = None;
    if !partial || b.contains_key("steps") {
        steps = Some(norm_steps(db, body.get("steps").unwrap_or(&Value::Null)).await?);
    }
    let keys: HashSet<String> = steps.as_deref().unwrap_or(&existing).iter().map(|x| s(x, "step_key")).collect();

    let mut flds: Vec<Value> = cur.as_ref().map(|c| list(c, "fields").to_vec()).unwrap_or_default();
    if !partial || b.contains_key("fields") {
        flds = fields::norm_fields(body.get("fields").unwrap_or(&Value::Null), &keys)?;
        for f in flds.iter_mut() {
            if !f.get("secure").is_some_and(Value::is_object) {
                continue;
            }
            let users = keep(db, USER_SQL, &f["secure"]["users"], 500).await?;
            let none = users.is_empty() && list(&f["secure"], "steps").is_empty();
            f["secure"]["users"] = json!(users);
            if none {
                if let Some(m) = f.as_object_mut() {
                    m.remove("secure");
                }
            }
        }
        data.push(("fields", json!(json!(flds).to_string())));
    } else if steps.is_some() {
        // Trường cũ không được trỏ tới bước đã xóa.
        fields::norm_fields(&json!(flds), &keys)?;
    }
    if let Some(list_) = steps.as_mut() {
        let order: HashMap<String, usize> = list_.iter().enumerate().map(|(i, x)| (s(x, "step_key"), i + 1)).collect();
        for (i, step) in list_.iter_mut().enumerate() {
            let name = s(step, "name");
            let cfg = step["config"].clone();
            step["config"] = norm_step_config(db, &cfg, &flds, &name, i + 1, &order).await?;
        }
    }
    if let Some(o) = b.get("options") {
        data.push(("options", json!(norm_options(o, &keys)?.to_string())));
    }
    if let Some(v) = b.get("start_step_key") {
        let k = text_of(v);
        data.push(("start_step_key", if keys.contains(&k) { json!(k) } else { Value::Null }));
    } else if let (true, Some(c)) = (steps.is_some(), cur.as_ref()) {
        if !st(c, "start_step_key").is_empty() && !keys.contains(st(c, "start_step_key")) {
            data.push(("start_step_key", Value::Null));
        }
    }
    for (k, sql) in [("default_followers", USER_SQL), ("managers", USER_SQL), ("create_depts", DEPT_SQL), ("view_depts", DEPT_SQL)] {
        if let Some(v) = b.get(k) {
            let ids = keep(db, sql, v, 500).await?;
            data.push((k, json!(json!(ids).to_string())));
        }
    }
    if let Some(v) = b.get("fail_reasons") {
        let raw: Vec<String> = kit::options_of(Some(v), &['\n']);
        let mut reasons: Vec<String> = vec![];
        for x in raw {
            let x: String = x.trim().chars().take(200).collect();
            if !x.is_empty() && x != OTHER_REASON && !reasons.contains(&x) {
                reasons.push(x);
            }
        }
        if reasons.len() > 30 {
            return Err(bad("Tối đa 30 lý do thất bại"));
        }
        data.push(("fail_reasons", json!(json!(reasons).to_string())));
    }
    if let Some(v) = b.get("forwards") {
        let mut ids = vec![];
        for id in ids_of(v) {
            if Some(id) != tid && exists(db, "SELECT COUNT(*) FROM wf_templates WHERE id = ? AND deleted_at IS NULL", id).await? {
                ids.push(id);
            }
        }
        data.push(("forwards", json!(json!(ids).to_string())));
    }
    Ok((data, steps))
}

/// Lưu bước: giữ id bước cũ (lịch sử phiếu); bước bị bỏ → xóa mềm nếu không còn phiếu đang ở đó.
async fn save_steps(db: &mut Db, tid: i64, steps: &[Value]) -> R<()> {
    let existing = db.steps_of(tid).await?;
    let kept: HashSet<i64> = steps.iter().filter_map(|x| n(x, "id")).filter(|id| existing.iter().any(|e| n(e, "id") == Some(*id))).collect();
    for e in &existing {
        let id = n(e, "id").unwrap_or(0);
        if kept.contains(&id) {
            continue;
        }
        let used = db.int("SELECT COUNT(*) FROM wf_jobs WHERE current_step_id = ? AND status = 'active' AND deleted_at IS NULL", &p![id]).await?;
        if used > 0 {
            return Err(bad(format!("Bước “{}” đang có {used} phiếu xử lý — không thể xóa. Hãy chuyển các phiếu sang bước khác trước.", st(e, "name"))));
        }
        db.exec("UPDATE wf_steps SET deleted_at = ? WHERE id = ?", &p![now_str(), id]).await?;
    }
    for (i, x) in steps.iter().enumerate() {
        let vals = [
            json!(i + 1), x["step_key"].clone(), x["name"].clone(), x["description"].clone(), x["assignee_type"].clone(), x["assignee_user_id"].clone(),
            x["assignee_role"].clone(), x["assignee_dept_id"].clone(), x["duration_days"].clone(), x["is_final"].clone(),
            json!(x["followers"].to_string()), json!(x["follower_depts"].to_string()), json!(x["config"].to_string()),
        ];
        match n(x, "id").filter(|id| kept.contains(id)) {
            Some(id) => {
                let mut b = vals.to_vec();
                b.push(json!(id));
                db.exec("UPDATE wf_steps SET step_no = ?, step_key = ?, name = ?, description = ?, assignee_type = ?, assignee_user_id = ?, assignee_role = ?, assignee_dept_id = ?, duration_days = ?, is_final = ?, followers = ?, follower_depts = ?, config = ? WHERE id = ?", &b).await?;
            }
            None => {
                let mut b = vec![json!(tid)];
                b.extend(vals);
                db.exec("INSERT INTO wf_steps (template_id, step_no, step_key, name, description, assignee_type, assignee_user_id, assignee_role, assignee_dept_id, duration_days, is_final, followers, follower_depts, config) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", &b).await?;
            }
        }
    }
    Ok(())
}

async fn insert_tpl(db: &mut Db, cols: &[(&'static str, Value)]) -> R<i64> {
    let names: Vec<&str> = cols.iter().map(|c| c.0).collect();
    let binds: Vec<Value> = cols.iter().map(|c| c.1.clone()).collect();
    db.exec(&format!("INSERT INTO wf_templates ({}) VALUES ({})", names.join(", "), marks(cols.len())), &binds).await
}

pub async fn create(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let (mut data, steps) = payload(&mut db, &body, None).await?;
    let has = |d: &[(&'static str, Value)], k: &str| d.iter().any(|c| c.0 == k);
    if !has(&data, "code") {
        data.push(("code", json!("QT")));
    }
    if !has(&data, "is_active") {
        data.push(("is_active", json!(1)));
    }
    if !has(&data, "sort_order") {
        let next = db.int("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM wf_templates", &[]).await?;
        data.push(("sort_order", json!(next)));
    }
    data.extend([("created_by", json!(u.id)), ("created_at", json!(now_str())), ("updated_at", json!(now_str()))]);
    let name = data.iter().find(|c| c.0 == "name").map(|c| text_of(&c.1)).unwrap_or_default();
    let id = insert_tpl(&mut db, &data).await?;
    save_steps(&mut db, id, &steps.unwrap_or_default()).await?;
    db.audit(&u, "workflow_template.create", "workflow_template", id, &format!("Tạo quy trình: {name}")).await?;
    w.commit(db).await?;
    ok(json!({ "id": id }))
}

pub async fn update(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let t = load_tpl(&mut db, &id).await?;
    let tid = n(&t, "id").unwrap_or(0);
    let (mut data, steps) = payload(&mut db, &body, Some(tid)).await?;
    data.push(("updated_at", json!(now_str())));
    let set: Vec<String> = data.iter().map(|c| format!("{} = ?", c.0)).collect();
    let mut binds: Vec<Value> = data.iter().map(|c| c.1.clone()).collect();
    binds.push(json!(tid));
    db.exec(&format!("UPDATE wf_templates SET {} WHERE id = ?", set.join(", ")), &binds).await?;
    if let Some(steps) = steps {
        save_steps(&mut db, tid, &steps).await?;
    }
    db.audit(&u, "workflow_template.update", "workflow_template", tid, &format!("Cập nhật quy trình: {}", st(&t, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true }))
}

pub async fn status(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let t = load_tpl(&mut db, &id).await?;
    let tid = n(&t, "id").unwrap_or(0);
    let active = loose_bool(&body["is_active"]) as i64;
    db.exec("UPDATE wf_templates SET is_active = ?, updated_at = ? WHERE id = ?", &p![active, now_str(), tid]).await?;
    let (act, word) = if active == 1 { ("workflow_template.activate", "Kích hoạt") } else { ("workflow_template.deactivate", "Ngừng sử dụng") };
    db.audit(&u, act, "workflow_template", tid, &format!("{word} quy trình: {}", st(&t, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "is_active": active }))
}

pub async fn remove(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let t = load_tpl(&mut db, &id).await?;
    let tid = n(&t, "id").unwrap_or(0);
    let used = db.int("SELECT COUNT(*) FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL", &p![tid]).await?;
    if used > 0 {
        return Err(bad(format!("Quy trình đã có {used} phiếu — không thể xóa. Hãy chọn “Ngừng sử dụng”.")));
    }
    db.exec("UPDATE wf_templates SET deleted_at = ? WHERE id = ?", &p![now_str(), tid]).await?;
    db.audit(&u, "workflow_template.delete", "workflow_template", tid, &format!("Xóa quy trình: {}", st(&t, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true }))
}

// ── Nạp mẫu theo Base ────────────────────────────────────────────────────────
const BASE_TEMPLATES: &str = include_str!("base-templates.json");

async fn active_username(db: &mut Db, name: &str) -> R<Option<i64>> {
    Ok(db.ids("SELECT id FROM users WHERE lower(username) = lower(?) AND deleted_at IS NULL AND status = 'active'", &p![name]).await?.first().copied())
}
async fn dept_code(db: &mut Db, code: &str) -> R<Option<i64>> {
    Ok(db.ids("SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL", &p![code]).await?.first().copied())
}

pub async fn seed_base(w: Wf, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    need_templates(&u)?;
    let mut db = w.write(&u, &h).await?;
    let defs: Vec<Value> = serde_json::from_str(BASE_TEMPLATES).map_err(|_| bad("Không đọc được bộ mẫu quy trình"))?;
    let norm = |x: &str| fields::norm_label(x);
    let mut existing: HashMap<String, i64> = db
        .rows("SELECT id, name FROM wf_templates WHERE deleted_at IS NULL", &[])
        .await?
        .iter()
        .map(|r| (norm(st(r, "name")), n(r, "id").unwrap_or(0)))
        .collect();
    let (mut created, mut skipped, mut new_ids) = (vec![], vec![], vec![]);
    for (di, def) in defs.iter().enumerate() {
        let name = s(def, "name");
        if existing.contains_key(&norm(&name)) {
            skipped.push(name);
            continue;
        }
        let steps = list(def, "steps");
        let keys: HashSet<String> = (1..=steps.len()).map(|i| format!("b{i}")).collect();
        let mut raw: Vec<Value> = list(def, "fields").to_vec();
        for f in raw.iter_mut() {
            f["stage_key"] = json!("");
        }
        for (i, x) in steps.iter().enumerate() {
            for f in list(x, "fields") {
                let mut f = f.clone();
                f["stage_key"] = json!(format!("b{}", i + 1));
                if st(&f, "io").is_empty() {
                    f["io"] = json!("output");
                }
                raw.push(f);
            }
        }
        let mut titles = 0;
        for f in raw.iter_mut() {
            if st(f, "key").is_empty() {
                titles += 1;
                f["key"] = json!(format!("tieu_de_{titles}"));
            }
        }
        let flds = fields::norm_fields(&json!(raw), &keys)?;
        let mut depts = [vec![], vec![]];
        for (slot, k) in ["create_depts", "view_depts"].iter().enumerate() {
            for c in list(def, k) {
                depts[slot].extend(dept_code(&mut db, &text_of(c)).await?);
            }
        }
        // `managers`: mảng tên đăng nhập, hoặc '@<khóa>' tra trong bảng phân công ngoài kho.
        let mut managers = vec![];
        let mgr_names: Vec<String> = match def["managers"].as_str() {
            Some(k) => crate::phan_cong::list("workflow", k.trim_start_matches('@')),
            None => list(def, "managers").iter().map(text_of).collect(),
        };
        for m in mgr_names {
            managers.extend(active_username(&mut db, &m).await?);
        }
        let dept = dept_code(&mut db, st(def, "dept")).await?;
        let counter = &def["counter"];
        let pattern = match st(counter, "pattern") {
            "" => DEFAULT_COUNTER_PATTERN,
            x => x,
        };
        let reset = match st(counter, "reset") {
            "" => "none",
            x => x,
        };
        let start = n(def, "start").and_then(|i| usize::try_from(i).ok()).filter(|i| *i < steps.len()).map(|i| format!("b{}", i + 1));
        let cols: Vec<(&'static str, Value)> = vec![
            ("name", json!(name)), ("code", def["code"].clone()), ("description", def["description"].clone()), ("department_id", json!(dept)),
            ("color", def["color"].clone()), ("fields", json!(json!(flds).to_string())), ("default_followers", json!("[]")), ("is_active", json!(1)),
            ("sort_order", json!(n(def, "sort").unwrap_or(0))), ("fail_reasons", json!(json!(list(def, "fail_reasons")).to_string())), ("forwards", json!("[]")),
            ("create_depts", json!(json!(depts[0]).to_string())), ("view_depts", json!(json!(depts[1]).to_string())), ("managers", json!(json!(managers).to_string())),
            ("counter_enabled", json!(truthy(counter.get("enabled")) as i64)), ("counter_pattern", json!(pattern)), ("counter_reset", json!(reset)),
            ("counter_value", json!(0)), ("counter_period", json!("")), ("start_step_key", json!(start)),
            ("created_at", json!(now_str())), ("updated_at", json!(now_str())),
        ];
        let id = insert_tpl(&mut db, &cols).await?;
        for (i, x) in steps.iter().enumerate() {
            // `who`: creator | director | direct_manager | dept_head | dept_leader
            //        | u:<tên đăng nhập>:<mã phòng> | u:@<khóa nghiệp vụ>:<mã phòng>
            let who = st(x, "who");
            let (mut kind, mut uid, mut did) = ("creator", None, None);
            if ["director", "direct_manager", "dept_head", "dept_leader"].contains(&who) {
                kind = who;
            } else if let Some(rest) = who.strip_prefix("u:") {
                let mut part = rest.split(':');
                // '@<khóa nghiệp vụ>' ⇒ tra tên đăng nhập trong bảng phân công NGOÀI KHO (data/phan-cong.json).
                // Không có tệp / không khai báo khóa ⇒ coi như không có tài khoản ⇒ rơi về phòng dự phòng.
                let raw = part.next().unwrap_or("");
                let name = match raw.strip_prefix('@') {
                    Some(k) => crate::phan_cong::one("workflow", k),
                    None => Some(raw.to_string()),
                };
                uid = match name {
                    Some(ref n) => active_username(&mut db, n).await?,
                    None => None,
                };
                if uid.is_some() {
                    kind = "user";
                } else {
                    did = dept_code(&mut db, part.next().unwrap_or("")).await?;
                    if did.is_some() {
                        kind = "department";
                    }
                }
            }
            db.exec(
                "INSERT INTO wf_steps (template_id, step_no, step_key, name, description, assignee_type, assignee_user_id, assignee_dept_id, duration_days, is_final, followers, follower_depts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]')",
                &p![id, i + 1, format!("b{}", i + 1), x["name"], x["desc"], kind, uid, did, n(x, "days").filter(|d| *d > 0), truthy(x.get("final")) as i64],
            )
            .await?;
        }
        existing.insert(norm(&name), id);
        new_ids.push((di, id));
        created.push(name);
    }
    // Chuyển tiếp: chỉ thiết lập cho quy trình vừa tạo.
    for (di, id) in new_ids {
        let fw: Vec<i64> = list(&defs[di], "forwards").iter().filter_map(|x| existing.get(&norm(&text_of(x))).copied()).filter(|x| *x != id).collect();
        if !fw.is_empty() {
            db.exec("UPDATE wf_templates SET forwards = ? WHERE id = ?", &p![json!(fw).to_string(), id]).await?;
        }
    }
    let summary = format!("Nạp mẫu quy trình theo Base: tạo mới {}, bỏ qua {} (đã có)", created.len(), skipped.len());
    db.audit(&u, "workflow_template.seed_base", "workflow_template", 0, &summary).await?;
    w.commit(db).await?;
    ok(json!({ "created": created, "skipped": skipped }))
}

// ── Thống kê, báo cáo ────────────────────────────────────────────────────────
fn hours_between(a: &str, b: &str) -> Option<f64> {
    let parse = |x: &str| -> Option<f64> {
        let num = |r: std::ops::Range<usize>| x.get(r)?.parse::<i64>().ok();
        let date = time::Date::from_calendar_date(num(0..4)? as i32, time::Month::try_from(num(5..7)? as u8).ok()?, num(8..10)? as u8).ok()?;
        let secs = num(11..13).unwrap_or(0) * 3600 + num(14..16).unwrap_or(0) * 60 + num(17..19).unwrap_or(0);
        Some(date.to_julian_day() as f64 * 24.0 + secs as f64 / 3600.0)
    };
    let h = parse(b)? - parse(a)?;
    (h >= 0.0).then_some(h)
}
pub(crate) fn hours1(a: &str, b: &str) -> Value {
    hours_between(a, b).map_or(Value::Null, round1)
}

/// Phiếu trong phạm vi được xem của một quy trình (kể cả đã lưu trữ), lọc theo ngày tạo.
async fn scoped_jobs(db: &mut Db, u: &User, tid: i64, q: &HashMap<String, String>) -> R<(Vec<Value>, Vec<Value>)> {
    let (mut wh, mut binds) = engine::visible_where(db, u).await?;
    wh.push_str(" AND j.deleted_at IS NULL AND j.template_id = ?");
    binds.push(json!(tid));
    for (k, op, t) in [("from", ">=", "00:00:00"), ("to", "<=", "23:59:59")] {
        if let Some(d) = q.get(k).and_then(|d| kit::date_of(d)) {
            wh.push_str(&format!(" AND j.created_at {op} ?"));
            binds.push(json!(format!("{d} {t}")));
        }
    }
    let jobs = db.rows(&format!("SELECT j.* FROM wf_jobs j WHERE {wh} ORDER BY j.id"), &binds).await?;
    let visits = db
        .rows(
            &format!("SELECT v.*, u.full_name AS assignee_name, e.full_name AS ended_name FROM wf_visits v LEFT JOIN users u ON u.id = v.assignee_id LEFT JOIN users e ON e.id = v.ended_by WHERE v.job_id IN (SELECT j.id FROM wf_jobs j WHERE {wh}) ORDER BY v.job_id, v.id"),
            &binds,
        )
        .await?;
    Ok((jobs, visits))
}
/// Bước của quy trình: bước còn dùng + bước đã xóa nhưng còn lượt xử lý.
async fn report_steps(db: &mut Db, tid: i64, visits: &[Value]) -> R<Vec<Value>> {
    let all = db.rows("SELECT * FROM wf_steps WHERE template_id = ? ORDER BY deleted_at IS NOT NULL, step_no, id", &p![tid]).await?;
    Ok(all.into_iter().filter(|x| !truthy(x.get("deleted_at")) || visits.iter().any(|v| n(v, "step_id") == n(x, "id"))).collect())
}
fn count_status(jobs: &[Value], status: &str) -> usize {
    jobs.iter().filter(|j| st(j, "status") == status).count()
}

/// Dòng 482 — GET `/api/workflow/templates/{id}/variables`: biến dùng được ở **từng bước**.
///
/// Người soạn mẫu cần biết ở bước này gõ được `{{ma}}` nào. Câu trả lời không giống nhau giữa các
/// bước: trường của bước SAU lúc ấy chưa ai nhập, và trường mật thì không bao giờ thay được.
pub async fn variables(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let mut db = w.read(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    let steps = db.steps_of(n(&t, "id").unwrap_or(0)).await?;
    let mo_ta = |f: &Value| {
        json!({
            "key": f["key"], "label": f["label"], "type": f["type"],
            "stage_key": f["stage_key"], "io": f["io"],
            "mau": format!("{{{{{}}}}}", st(f, "key")),
        })
    };
    let mut theo_buoc = vec![];
    for s_ in &steps {
        theo_buoc.push(json!({
            "step_key": s_["step_key"], "step_name": s_["name"],
            "fields": super::bien::truong_dung_duoc(&t, &steps, st(s_, "step_key")).iter().map(|f| mo_ta(f)).collect::<Vec<_>>(),
        }));
    }
    ok(json!({
        // Mức phiếu (ngoài mọi bước) chỉ dùng được trường chung.
        "chung": super::bien::truong_dung_duoc(&t, &steps, "").iter().map(|f| mo_ta(f)).collect::<Vec<_>>(),
        "steps": theo_buoc,
        "ghi_chu": "Trường mật không thay được; trường của bước sau chưa có giá trị nên giữ nguyên mã.",
    }))
}

pub async fn stats(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q) -> Out {
    let mut db = w.read(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    let tid = n(&t, "id").unwrap_or(0);
    let now = now_str();
    let (jobs, visits) = scoped_jobs(&mut db, &u, tid, &q).await?;
    let overdue = |j: &&Value| st(j, "status") == "active" && !st(j, "step_due_at").is_empty() && st(j, "step_due_at") < now.as_str();
    let mut rows = vec![];
    for x in report_steps(&mut db, tid, &visits).await? {
        let sid = n(&x, "id");
        // Gộp theo (phiếu, bước) như Node.
        let mut per_job: HashMap<i64, (f64, bool)> = HashMap::new();
        for v in visits.iter().filter(|v| n(v, "step_id") == sid && !st(v, "ended_at").is_empty()) {
            let e = per_job.entry(n(v, "job_id").unwrap_or(0)).or_default();
            e.0 += hours_between(st(v, "started_at"), st(v, "ended_at")).unwrap_or(0.0);
            e.1 |= !st(v, "due_at").is_empty() && st(v, "ended_at") > st(v, "due_at") && st(v, "result") != "reassign";
        }
        let at: Vec<&Value> = jobs.iter().filter(|j| n(j, "current_step_id") == sid).collect();
        rows.push(json!({
            "step_id": x["id"], "step_no": x["step_no"], "name": x["name"], "deleted": truthy(x.get("deleted_at")), "duration_days": x["duration_days"],
            "open": at.iter().filter(|j| st(j, "status") == "active").count(), "overdue": at.iter().copied().filter(overdue).count(),
            "failed": at.iter().filter(|j| st(j, "status") == "failed").count(),
            "processed": per_job.len(), "late": per_job.values().filter(|v| v.1).count(),
            "avg_hours": if per_job.is_empty() { Value::Null } else { round1(per_job.values().map(|v| v.0).sum::<f64>() / per_job.len() as f64) },
        }));
    }
    let done: Vec<f64> = jobs.iter().filter(|j| st(j, "status") == "done").filter_map(|j| hours_between(st(j, "created_at"), st(j, "completed_at"))).collect();
    let mut reasons: HashMap<String, i64> = HashMap::new();
    for j in jobs.iter().filter(|j| st(j, "status") == "failed") {
        let r = match st(j, "fail_reason") {
            "" => "Không ghi",
            x => x,
        };
        *reasons.entry(r.to_string()).or_default() += 1;
    }
    let mut reasons: Vec<(String, i64)> = reasons.into_iter().collect();
    reasons.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    if let Some(fmt) = q.get("format").filter(|f| *f == "csv" || *f == "xlsx") {
        let head = ["Bước", "Thời hạn (ngày làm việc)", "Phiếu đang ở bước", "Quá hạn bước", "Thất bại tại bước", "Số phiếu đã xử lý qua bước", "Số phiếu xử lý trễ hạn", "Thời gian xử lý trung bình (giờ)"];
        let data = rows
            .iter()
            .map(|x| {
                let mut r = vec![format!("{}{}", step_title(&x["step_no"], st(x, "name")), if x["deleted"] == json!(true) { " (đã xóa)" } else { "" })];
                r.extend(["duration_days", "open", "overdue", "failed", "processed", "late", "avg_hours"].iter().map(|k| text_of(&x[*k])));
                r
            })
            .collect();
        return super::extras::table_response(&format!("thong-ke-quy-trinh-{tid}-{}", today_str()), &head, data, fmt);
    }
    let totals = json!({
        "total": jobs.len(), "active": count_status(&jobs, "active"), "done": count_status(&jobs, "done"), "failed": count_status(&jobs, "failed"),
        "cancelled": count_status(&jobs, "cancelled"), "overdue": jobs.iter().filter(overdue).count(),
        "avg_total_hours": if done.is_empty() { Value::Null } else { round1(done.iter().sum::<f64>() / done.len() as f64) },
        "fail_reasons": reasons.iter().map(|(r, c)| json!({ "reason": r, "count": c })).collect::<Vec<_>>(),
    });
    ok(json!({ "template_id": tid, "steps": rows, "totals": totals }))
}

pub async fn report(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q) -> Out {
    let mut db = w.read(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    let tid = n(&t, "id").unwrap_or(0);
    let (jobs, visits) = scoped_jobs(&mut db, &u, tid, &q).await?;
    let steps = report_steps(&mut db, tid, &visits).await?;
    let total = jobs.len();
    let mut prev: Option<usize> = None;
    let mut funnel = vec![];
    for x in &steps {
        let sid = n(x, "id");
        let vs: Vec<&Value> = visits.iter().filter(|v| n(v, "step_id") == sid).collect();
        let reached = vs.iter().filter_map(|v| n(v, "job_id")).collect::<HashSet<_>>().len();
        let here = |s: &str| jobs.iter().filter(|j| st(j, "status") == s && n(j, "current_step_id") == sid).count();
        funnel.push(json!({
            "step_id": x["id"], "step_no": x["step_no"], "name": x["name"], "deleted": truthy(x.get("deleted_at")), "reached": reached, "pct_total": pct(reached, total),
            "conversion": prev.map_or(Value::Null, |p| pct(reached, p)), "at_step": here("active"), "failed_here": here("failed"), "done_here": here("done"),
            "backs": vs.iter().filter(|v| st(v, "result") == "back").count(),
        }));
        if !truthy(x.get("deleted_at")) {
            prev = Some(reached);
        }
    }
    // Thời gian trung bình theo bước và người (lượt đã kết thúc, không tính "giao lại").
    let mut agg: Vec<(Value, usize, f64, usize)> = vec![];
    for v in visits.iter().filter(|v| !st(v, "ended_at").is_empty() && st(v, "result") != "reassign") {
        let i = match agg.iter().position(|a| n(&a.0, "step_id") == n(v, "step_id") && n(&a.0, "assignee_id") == n(v, "assignee_id")) {
            Some(i) => i,
            None => {
                agg.push((v.clone(), 0, 0.0, 0));
                agg.len() - 1
            }
        };
        agg[i].1 += 1;
        agg[i].2 += hours_between(st(v, "started_at"), st(v, "ended_at")).unwrap_or(0.0);
        if !st(v, "due_at").is_empty() && st(v, "ended_at") > st(v, "due_at") {
            agg[i].3 += 1;
        }
    }
    agg.sort_by(|a, b| n(&a.0, "step_no").cmp(&n(&b.0, "step_no")).then(b.1.cmp(&a.1)));
    let by_user: Vec<Value> = agg
        .iter()
        .map(|(v, c, hours, late)| {
            json!({ "step_id": v["step_id"], "step_name": v["step_name"], "step_no": v["step_no"], "user_id": v["assignee_id"], "name": v["assignee_name"], "n": c, "late": late, "avg_hours": round1(hours / *c as f64) })
        })
        .collect();
    let failed: Vec<&Value> = jobs.iter().filter(|j| st(j, "status") == "failed").collect();
    let mut reasons: Vec<(String, Vec<String>)> = vec![];
    for j in &failed {
        let key = match st(j, "fail_reason") {
            "" => "Không ghi lý do",
            x => x,
        };
        let step = steps.iter().find(|x| n(x, "id") == n(j, "current_step_id")).map(|x| s(x, "name")).unwrap_or_default();
        match reasons.iter_mut().find(|r| r.0 == key) {
            Some(r) => r.1.push(step),
            None => reasons.push((key.to_string(), vec![step])),
        }
    }
    reasons.sort_by(|a, b| b.1.len().cmp(&a.1.len()));
    let fail_reasons: Vec<Value> = reasons
        .iter()
        .map(|(r, list_)| {
            let mut by: Vec<(&String, usize)> = vec![];
            for x in list_ {
                match by.iter_mut().find(|b| b.0 == x) {
                    Some(b) => b.1 += 1,
                    None => by.push((x, 1)),
                }
            }
            json!({ "reason": r, "count": list_.len(), "pct": pct(list_.len(), failed.len()), "steps": by.iter().map(|(n_, c)| json!({ "name": n_, "count": c })).collect::<Vec<_>>() })
        })
        .collect();
    if q.get("format").is_some_and(|f| f == "xlsx") {
        let num = |v: &Value| v.clone();
        let title = |x: &Value, k: &str| json!(step_title(&x["step_no"], st(x, k)));
        let sheets = vec![
            (
                "Phễu chuyển đổi",
                vec!["Bước", "Số phiếu đã đến bước", "% so với tổng số phiếu", "% chuyển đổi từ bước trước", "Đang ở bước", "Thất bại tại bước", "Hoàn thành tại bước", "Số lần kéo ngược từ bước"],
                funnel.iter().map(|x| vec![title(x, "name"), num(&x["reached"]), num(&x["pct_total"]), num(&x["conversion"]), num(&x["at_step"]), num(&x["failed_here"]), num(&x["done_here"]), num(&x["backs"])]).collect(),
            ),
            (
                "TG theo bước và người",
                vec!["Bước", "Người xử lý", "Số lượt", "Thời gian TB (giờ)", "Lượt trễ hạn"],
                by_user.iter().map(|x| vec![title(x, "step_name"), num(&x["name"]), num(&x["n"]), num(&x["avg_hours"]), num(&x["late"])]).collect(),
            ),
            (
                "Lý do thất bại",
                vec!["Lý do", "Số phiếu", "Tỷ lệ (%)", "Theo bước"],
                fail_reasons
                    .iter()
                    .map(|x| vec![num(&x["reason"]), num(&x["count"]), num(&x["pct"]), json!(list(x, "steps").iter().map(|s| format!("{}: {}", st(s, "name"), text_of(&s["count"]))).collect::<Vec<_>>().join("; "))])
                    .collect(),
            ),
        ];
        return super::extras::book_response(&format!("bao-cao-quy-trinh-{tid}-{}", today_str()), sheets);
    }
    let done = count_status(&jobs, "done");
    let totals = json!({ "total": total, "active": count_status(&jobs, "active"), "done": done, "failed": failed.len(), "cancelled": count_status(&jobs, "cancelled"),
        "done_pct": pct(done, total), "fail_pct": pct(failed.len(), total) });
    ok(json!({ "template_id": tid, "from": q.get("from").and_then(|d| kit::date_of(d)).unwrap_or_default(), "to": q.get("to").and_then(|d| kit::date_of(d)).unwrap_or_default(),
        "totals": totals, "funnel": funnel, "by_step_user": by_user, "fail_reasons": fail_reasons }))
}

pub async fn visits_export(w: Wf, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q) -> Out {
    // GET có ghi nhật ký nên mở giao dịch ghi (không đổi dữ liệu nghiệp vụ).
    let mut db = w.log(&u).await?;
    let t = load_tpl(&mut db, &id).await?;
    let tid = n(&t, "id").unwrap_or(0);
    let now = now_str();
    let (jobs, visits) = scoped_jobs(&mut db, &u, tid, &q).await?;
    let job_of: HashMap<i64, &Value> = jobs.iter().map(|j| (n(j, "id").unwrap_or(0), j)).collect();
    let mut back_into: HashMap<(i64, i64), i64> = HashMap::new();
    let mut pulled = vec![false; visits.len()];
    for i in 1..visits.len() {
        let (p, v) = (&visits[i - 1], &visits[i]);
        if n(p, "job_id") == n(v, "job_id") && st(p, "result") == "back" {
            *back_into.entry((n(v, "job_id").unwrap_or(0), n(v, "step_id").unwrap_or(0))).or_default() += 1;
            pulled[i] = true;
        }
    }
    let end_or_now = |v: &Value| if st(v, "ended_at").is_empty() { now.clone() } else { s(v, "ended_at") };
    let late = |v: &Value| !st(v, "due_at").is_empty() && end_or_now(v).as_str() > st(v, "due_at") && st(v, "result") != "reassign";
    let yes = |b: bool| json!(if b { "Có" } else { "" });
    let mut rows_v = vec![];
    for (i, v) in visits.iter().enumerate() {
        let jid = n(v, "job_id").unwrap_or(0);
        let Some(j) = job_of.get(&jid) else { continue };
        let result = match st(v, "result") {
            "" => json!("Đang xử lý"),
            r => visit_results().get(r).cloned().unwrap_or(json!(r)),
        };
        let other = n(v, "ended_by").is_some() && n(v, "ended_by") != n(v, "assignee_id");
        rows_v.push(vec![
            j["code"].clone(), j["counter_no"].clone(), j["title"].clone(), json!(step_title(&v["step_no"], st(v, "step_name"))), v["assignee_name"].clone(),
            v["started_at"].clone(), v["ended_at"].clone(), hours1(st(v, "started_at"), &end_or_now(v)), v["due_at"].clone(), yes(late(v)), result,
            if other { v["ended_name"].clone() } else { json!("") }, yes(pulled[i]), json!(back_into.get(&(jid, n(v, "step_id").unwrap_or(0))).copied().unwrap_or(0)),
        ]);
    }
    let rows_j = jobs
        .iter()
        .map(|j| {
            let vs: Vec<&Value> = visits.iter().filter(|v| n(v, "job_id") == n(j, "id")).collect();
            let ended = ["completed_at", "failed_at", "cancelled_at"].iter().map(|k| s(j, k)).find(|x| !x.is_empty()).unwrap_or_default();
            vec![
                j["code"].clone(), j["counter_no"].clone(), j["title"].clone(), job_statuses()[st(j, "status")].clone(), j["created_at"].clone(), json!(ended),
                hours1(st(j, "created_at"), if ended.is_empty() { &now } else { &ended }),
                json!(vs.iter().filter_map(|v| n(v, "step_id")).collect::<HashSet<_>>().len()), json!(vs.len()),
                json!(vs.iter().filter(|v| st(v, "result") == "back").count()), json!(vs.iter().filter(|v| late(v)).count()),
            ]
        })
        .collect();
    db.audit(&u, "workflow_template.visits_export", "workflow_template", tid, &format!("Xuất lịch sử thời gian từng bước quy trình “{}” ({} phiếu)", st(&t, "name"), jobs.len())).await?;
    w.commit(db).await?;
    super::extras::book_response(
        &format!("lich-su-buoc-{tid}-{}", today_str()),
        vec![
            ("Lịch sử từng bước", vec!["Mã phiếu", "Số phiếu", "Tiêu đề phiếu", "Bước", "Người xử lý", "Vào bước", "Ra khỏi bước", "Thời lượng (giờ)", "Hạn bước", "Trễ hạn", "Kết quả", "Người thực hiện thay", "Vào bước do bị kéo ngược", "Số lần bị kéo ngược về bước này"], rows_v),
            ("Tổng hợp theo phiếu", vec!["Mã phiếu", "Số phiếu", "Tiêu đề phiếu", "Trạng thái", "Ngày tạo", "Ngày kết thúc", "Tổng thời gian (giờ)", "Số bước đã qua", "Số lượt xử lý", "Số lần kéo ngược", "Số lượt trễ hạn"], rows_j),
        ],
    )
}

// ── Lưu trữ ──────────────────────────────────────────────────────────────────
pub async fn archive(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, Json(body): Json<Value>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let t = load_tpl(&mut db, &id).await?;
    if !can_manage(&u, &t) {
        return Err(deny("Chỉ quản lý quy trình được lưu trữ phiếu hàng loạt"));
    }
    let tid = n(&t, "id").unwrap_or(0);
    let before = kit::date_of(st(&body, "before")).ok_or_else(|| bad("Kết thúc trước ngày là bắt buộc"))?;
    let sts: Vec<String> = match body.get("statuses").and_then(Value::as_array) {
        Some(a) => a.iter().map(text_of).filter(|x| ["done", "cancelled", "failed"].contains(&x.as_str())).collect(),
        None => ["done", "cancelled", "failed"].iter().map(|x| x.to_string()).collect(),
    };
    if sts.is_empty() {
        return Err(bad("Chọn trạng thái phiếu cần lưu trữ"));
    }
    let mut binds = vec![json!(tid)];
    binds.extend(sts.iter().map(|x| json!(x)));
    binds.push(json!(format!("{before} 00:00:00")));
    let ids = db
        .ids(&format!("SELECT id FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL AND archived_at IS NULL AND status IN ({}) AND COALESCE(completed_at, failed_at, cancelled_at, updated_at) < ?", marks(sts.len())), &binds)
        .await?;
    for jid in &ids {
        db.exec("UPDATE wf_jobs SET archived_at = ?, archived_by = ? WHERE id = ?", &p![now_str(), u.id, jid]).await?;
        engine::hist(&mut db, *jid, Some(u.id), "archive", "lưu trữ phiếu (lưu trữ hàng loạt)", None).await?;
    }
    db.audit(&u, "workflow_job.archive_bulk", "workflow_template", tid, &format!("Lưu trữ {} phiếu đã kết thúc trước {before} của quy trình “{}”", ids.len(), st(&t, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "count": ids.len() }))
}

pub async fn auto_archive(w: Wf, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    let mut db = w.write(&u, &h).await?;
    let t = load_tpl(&mut db, &id).await?;
    if !can_manage(&u, &t) {
        return Err(deny("Chỉ quản lý quy trình được chạy tự lưu trữ"));
    }
    let tid = n(&t, "id").unwrap_or(0);
    let days = n(&t["options"], "auto_archive_days").filter(|d| *d > 0).ok_or_else(|| bad("Quy trình chưa cấu hình số ngày tự lưu trữ"))?;
    let ly_do = st(&t["options"], "auto_archive_reason");
    let ly_do = if ly_do.trim().is_empty() { None } else { Some(ly_do) };
    let count = engine::auto_archive(&mut db, Some(u.id), tid, days, ly_do.as_deref()).await?;
    db.audit(&u, "workflow_job.auto_archive", "workflow_template", tid, &format!("Tự lưu trữ {count} phiếu đã kết thúc quá {days} ngày của quy trình “{}”", st(&t, "name"))).await?;
    w.commit(db).await?;
    ok(json!({ "ok": true, "count": count }))
}
