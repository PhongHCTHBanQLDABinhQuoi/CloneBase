//! Nghiệp vụ Quy trình (port `server/modules/workflow/service.js`): quyền, giao người, SLA,
//! lượt xử lý và các thao tác phiếu. Mọi hàm chạy trên một giao dịch `Db`.
//!
//! Email theo mẫu quy trình: xem `mail.rs` (chỉ xếp hàng, Node gửi).

use super::fields::{self, Scope};
use super::bien;
use super::kit::{self, list, st, text_of, truthy};
use super::*;
use std::collections::HashSet;

// ── Đọc mẫu / bước / phiếu ───────────────────────────────────────────────────
pub fn parse(s: &Value, def: Value) -> Value {
    match s {
        Value::String(x) if !x.is_empty() => serde_json::from_str(x).unwrap_or(def),
        Value::Null | Value::String(_) => def,
        o => o.clone(),
    }
}
pub fn tpl_options(raw: &Value) -> Value {
    let o = parse(raw, json!({}));
    let prev = if prev_edit().get(st(&o, "prev_edit")).is_some() { st(&o, "prev_edit") } else { "locked" };
    let back = if back_modes().get(st(&o, "back_mode")).is_some() { st(&o, "back_mode") } else { "any" };
    json!({
        "lock_general": truthy(o.get("lock_general")), "prev_edit": prev, "back_mode": back,
        "auto_archive_days": o.get("auto_archive_days").and_then(Value::as_i64).filter(|n| *n > 0).unwrap_or(0),
        "auto_archive_reason": st(&o, "auto_archive_reason"),
        "archive_reason_required": truthy(o.get("archive_reason_required")),
        "email_rules": o.get("email_rules").filter(|x| x.is_array()).cloned().unwrap_or(json!([])),
    })
}
pub fn decode_tpl(mut t: Value) -> Value {
    if let Some(m) = t.as_object_mut() {
        for k in ["default_followers", "fail_reasons", "forwards", "create_depts", "view_depts", "managers", "fields"] {
            let v = parse(m.get(k).unwrap_or(&Value::Null), json!([]));
            m.insert(k.into(), v);
        }
        let f: Vec<Value> = m["fields"].as_array().cloned().unwrap_or_default().into_iter().map(fields::with_defaults).collect();
        m.insert("fields".into(), json!(f));
        if m.get("counter_pattern").is_none_or(|v| !truthy(Some(v))) {
            m.insert("counter_pattern".into(), json!(DEFAULT_COUNTER_PATTERN));
        }
        if m.get("counter_reset").is_none_or(|v| !truthy(Some(v))) {
            m.insert("counter_reset".into(), json!("none"));
        }
        let o = tpl_options(m.get("options").unwrap_or(&Value::Null));
        m.insert("options".into(), o);
    }
    t
}
pub fn decode_step(mut s: Value) -> Value {
    if let Some(m) = s.as_object_mut() {
        for (k, d) in [("followers", json!([])), ("follower_depts", json!([])), ("config", json!({}))] {
            let v = parse(m.get(k).unwrap_or(&Value::Null), d);
            m.insert(k.into(), v);
        }
    }
    s
}
impl Db {
    /// Mẫu chưa xóa.
    pub async fn tpl(&mut self, id: i64) -> R<Option<Value>> {
        Ok(self.row("SELECT * FROM wf_templates WHERE id = ? AND deleted_at IS NULL", &p![id]).await?.map(decode_tpl))
    }
    /// Mẫu kể cả đã xóa mềm (phiếu cũ vẫn mở được).
    pub async fn tpl_any(&mut self, id: i64) -> R<Value> {
        self.row("SELECT * FROM wf_templates WHERE id = ?", &p![id]).await?.map(decode_tpl).ok_or_else(|| nf("Quy trình không còn tồn tại"))
    }
    pub async fn steps_of(&mut self, tid: i64) -> R<Vec<Value>> {
        Ok(self.rows("SELECT * FROM wf_steps WHERE template_id = ? AND deleted_at IS NULL ORDER BY step_no, id", &p![tid]).await?.into_iter().map(decode_step).collect())
    }
    pub async fn step(&mut self, id: Option<i64>) -> R<Option<Value>> {
        Ok(match id {
            Some(id) => self.row("SELECT * FROM wf_steps WHERE id = ?", &p![id]).await?.map(decode_step),
            None => None,
        })
    }
    pub async fn job(&mut self, id: i64) -> R<Option<Value>> {
        self.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &p![id]).await
    }
    pub async fn job_req(&mut self, id: i64) -> R<Value> {
        self.job(id).await?.ok_or_else(|| nf("Không tìm thấy phiếu"))
    }
    pub async fn followers(&mut self, jid: i64) -> R<Vec<i64>> {
        self.ids("SELECT user_id FROM wf_job_followers WHERE job_id = ?", &p![jid]).await
    }
    pub async fn name_of(&mut self, uid: Option<i64>) -> R<String> {
        let Some(uid) = uid.filter(|x| *x != 0) else { return Ok(String::new()) };
        Ok(self.row("SELECT full_name FROM users WHERE id = ?", &p![uid]).await?.map(|r| s(&r, "full_name")).filter(|x| !x.is_empty()).unwrap_or_else(|| format!("#{uid}")))
    }
    pub async fn active_user(&mut self, uid: i64) -> R<bool> {
        Ok(uid > 0 && self.int("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &p![uid]).await? > 0)
    }
}
pub fn start_step<'a>(tpl: &Value, steps: &'a [Value]) -> Option<&'a Value> {
    let k = st(tpl, "start_step_key");
    steps.iter().find(|x| !k.is_empty() && st(x, "step_key") == k).or_else(|| steps.first())
}

// ── Cơ cấu tổ chức ───────────────────────────────────────────────────────────
pub async fn with_descendants(db: &mut Db, roots: &[i64]) -> R<HashSet<i64>> {
    let tree: Vec<platform_core::scope::DeptNode> = db
        .rows("SELECT id, parent_id FROM departments WHERE deleted_at IS NULL", &[])
        .await?
        .iter()
        .map(|r| platform_core::scope::DeptNode { id: n(r, "id").unwrap_or(0), parent_id: n(r, "parent_id"), head_user_id: None, deputy_user_id: None, leader_user_id: None })
        .collect();
    Ok(platform_core::scope::with_descendants(roots, &tree))
}
pub async fn director_id(db: &mut Db) -> R<Option<i64>> {
    if let Some(r) = db.row("SELECT value FROM settings WHERE key = 'org.director_user_id'", &[]).await? {
        if let Some(id) = int(&parse(&r["value"], Value::Null)).filter(|x| *x > 0) {
            return Ok(Some(id));
        }
    }
    Ok(db.ids("SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1", &[]).await?.first().copied())
}
/// Trưởng phòng (hoặc phó) của người dùng, leo lên phòng cha; `leader` = lãnh đạo Ban phụ trách.
async fn dept_person(db: &mut Db, uid: i64, leader: bool) -> R<Option<i64>> {
    let mut dept = db.row("SELECT department_id FROM users WHERE id = ?", &p![uid]).await?.and_then(|r| n(&r, "department_id"));
    let has_dept = dept.is_some();
    for _ in 0..20 {
        let Some(d) = dept else { break };
        let Some(row) = db.row("SELECT * FROM departments WHERE id = ?", &p![d]).await? else { break };
        let cols: &[&str] = if leader { &["leader_user_id"] } else { &["head_user_id", "deputy_user_id"] };
        if let Some(x) = cols.iter().filter_map(|c| n(&row, c)).find(|x| *x != uid && *x > 0) {
            return Ok(Some(x));
        }
        dept = n(&row, "parent_id");
    }
    if leader && has_dept {
        return director_id(db).await;
    }
    Ok(None)
}
async fn users_with_role(db: &mut Db, code: &str) -> R<Vec<i64>> {
    db.ids(
        "SELECT u.id FROM users u WHERE u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest' AND u.id IN ( \
           SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.code = ? \
           UNION SELECT m.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
             JOIN user_group_roles gr ON gr.group_id = m.group_id JOIN roles r ON r.id = gr.role_id WHERE r.code = ? AND r.code <> 'admin') ORDER BY u.id",
        &p![code, code],
    )
    .await
}

/// Người phụ trách mặc định của bước đối với phiếu do `creator` tạo (None = phải chọn).
pub async fn default_assignee(db: &mut Db, step: &Value, creator: i64) -> R<Option<i64>> {
    let id = match st(step, "assignee_type") {
        "creator" => Some(creator),
        "user" => n(step, "assignee_user_id"),
        "direct_manager" => {
            let m = db.row("SELECT manager_id FROM users WHERE id = ?", &p![creator]).await?.and_then(|r| n(&r, "manager_id")).filter(|m| *m != creator);
            match m {
                Some(m) if db.active_user(m).await? => Some(m),
                _ => dept_person(db, creator, false).await?,
            }
        }
        "dept_head" => dept_person(db, creator, false).await?,
        "dept_leader" => dept_person(db, creator, true).await?,
        "director" => director_id(db).await?,
        "role" => {
            let ids = users_with_role(db, st(step, "assignee_role")).await?;
            let same = db.ids("SELECT id FROM users WHERE department_id = (SELECT department_id FROM users WHERE id = ?)", &p![creator]).await?;
            ids.iter().find(|u| same.contains(u)).or(ids.first()).copied()
        }
        "department" => match db.row("SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL", &p![n(step, "assignee_dept_id")]).await? {
            Some(d) => {
                let mut pick = None;
                for c in [n(&d, "head_user_id"), n(&d, "deputy_user_id")].into_iter().flatten() {
                    if db.active_user(c).await? {
                        pick = Some(c);
                        break;
                    }
                }
                if pick.is_none() {
                    pick = db.ids("SELECT u.id FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.department_id = ? AND u.deleted_at IS NULL AND u.status = 'active' ORDER BY COALESCE(p.level, 9), u.sort_order, u.id LIMIT 1", &p![n(&d, "id")]).await?.first().copied();
                }
                pick
            }
            None => None,
        },
        _ => None,
    };
    Ok(match id {
        Some(i) if db.active_user(i).await? => Some(i),
        _ => None,
    })
}

/// Danh sách ĐẦY ĐỦ người nhận của một bước — chỉ dùng cho bước song song.
///
/// `default_assignee` ở trên trả về MỘT người kể cả khi nguồn vốn là danh sách
/// (`role`, `department`): nó chọn người cùng phòng, không có thì lấy người đầu. Bước song
/// song cần cả danh sách, nên hàm này mở ra đúng hai nguồn đó và giữ nguyên thứ tự ưu tiên
/// của `default_assignee` (người đầu danh sách ở đây chính là người `default_assignee` chọn,
/// nên phiếu vẫn trỏ vào đúng người như trước — xem `start_visit`).
///
/// Các `assignee_type` còn lại chỉ ra được một người, nên trả đúng một phần tử: bước song
/// song cấu hình trên chúng sẽ chạy y như bước tuần tự, không lỗi.
pub async fn all_assignees(db: &mut Db, step: &Value, creator: i64) -> R<Vec<i64>> {
    let nhieu: Vec<i64> = match st(step, "assignee_type") {
        "role" => {
            let ids = users_with_role(db, st(step, "assignee_role")).await?;
            let same = db
                .ids("SELECT id FROM users WHERE department_id = (SELECT department_id FROM users WHERE id = ?)", &p![creator])
                .await?;
            // Cùng phòng lên trước, cho khớp lựa chọn của `default_assignee`.
            let (mut a, b): (Vec<i64>, Vec<i64>) = ids.into_iter().partition(|u| same.contains(u));
            a.extend(b);
            a
        }
        "department" => match db.row("SELECT * FROM departments WHERE id = ? AND deleted_at IS NULL", &p![n(step, "assignee_dept_id")]).await? {
            Some(d) => {
                let mut v: Vec<i64> = [n(&d, "head_user_id"), n(&d, "deputy_user_id")].into_iter().flatten().collect();
                v.extend(db.ids("SELECT u.id FROM users u WHERE u.department_id = ? AND u.deleted_at IS NULL", &p![n(&d, "id")]).await?);
                v
            }
            None => vec![],
        },
        _ => vec![],
    };
    let mut ra: Vec<i64> = vec![];
    for u in nhieu {
        if !ra.contains(&u) && db.active_user(u).await? {
            ra.push(u);
        }
    }
    if ra.is_empty() {
        // Không mở ra được danh sách thì về đúng một người như bước tuần tự.
        ra.extend(default_assignee(db, step, creator).await?);
    }
    Ok(ra)
}

async fn cond_holds(db: &mut Db, tpl: &Value, data: &Map<String, Value>, jid: Option<i64>, cond: &Value) -> R<bool> {
    let tags = match jid {
        Some(j) => db.rows("SELECT tag FROM wf_job_tags WHERE job_id = ?", &p![j]).await?.iter().map(|r| s(r, "tag")).collect(),
        None => vec![],
    };
    Ok(kit::eval_cond_tree(cond, list(tpl, "fields"), data, &tags))
}

/// Quy tắc giao theo điều kiện → ngẫu nhiên / ít việc nhất → mặc định. Trả (id, cách giao).
pub async fn resolve_assignee(db: &mut Db, step: &Value, tpl: &Value, creator: i64, data: &Map<String, Value>, jid: Option<i64>) -> R<(Option<i64>, &'static str)> {
    let cfg = step.get("config").cloned().unwrap_or(json!({}));
    for r in list(&cfg, "assign_rules") {
        if cond_holds(db, tpl, data, jid, &r["cond"]).await? {
            let mut st2 = step.clone();
            if let (Some(a), Some(b)) = (st2.as_object_mut(), r.as_object()) {
                a.extend(b.clone());
            }
            if let Some(id) = default_assignee(db, &st2, creator).await? {
                return Ok((Some(id), "rule"));
            }
        }
    }
    let kind = st(&cfg, "assign_kind");
    if kind == "random" || kind == "least_busy" {
        let mut pool = ids_of(&cfg["pool_users"]);
        let depts = ids_of(&cfg["pool_depts"]);
        if !depts.is_empty() {
            let all: Vec<i64> = with_descendants(db, &depts).await?.into_iter().collect();
            let q = format!("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN ({})", marks(all.len()));
            for id in db.ids(&q, &vals(&all)).await? {
                if !pool.contains(&id) {
                    pool.push(id);
                }
            }
        }
        let mut live = vec![];
        for id in pool {
            if db.active_user(id).await? {
                live.push(id);
            }
        }
        if !live.is_empty() {
            if kind == "random" {
                let r = db.int("SELECT abs(random() % ?)", &p![live.len() as i64]).await?;
                return Ok((Some(live[r as usize % live.len()]), "random"));
            }
            let q = format!("SELECT assignee_id, COUNT(*) AS c FROM wf_jobs WHERE status = 'active' AND deleted_at IS NULL AND assignee_id IN ({}) GROUP BY assignee_id", marks(live.len()));
            let load: HashMap<i64, i64> = db.rows(&q, &vals(&live)).await?.iter().map(|r| (n(r, "assignee_id").unwrap_or(0), n(r, "c").unwrap_or(0))).collect();
            live.sort_by_key(|id| (load.get(id).copied().unwrap_or(0), *id));
            return Ok((Some(live[0]), "least_busy"));
        }
    }
    let id = default_assignee(db, step, creator).await?;
    Ok((id, if kind == "owner_decides" { "owner_decides" } else { "default" }))
}

/// Thời hạn bước: SLA theo điều kiện hoặc số ngày làm việc mặc định.
pub async fn due_for(db: &mut Db, step: &Value, tpl: &Value, data: &Map<String, Value>, jid: Option<i64>) -> R<Option<String>> {
    let mut days = n(step, "duration_days");
    for r in list(&step["config"], "sla_rules") {
        if cond_holds(db, tpl, data, jid, &r["cond"]).await? {
            days = n(r, "days");
            break;
        }
    }
    Ok(days.filter(|d| *d > 0).map(|d| {
        let day = db.cal.add_working_days(&today_str(), d);
        // Ngày nghỉ buổi chiều thì hạn là hết buổi sáng.
        let time = if db.cal.half.get(&day[..10]).is_some_and(|p| p == "afternoon") { "11:30:00" } else { "17:00:00" };
        format!("{day} {time}")
    }))
}

// ── Quyền ────────────────────────────────────────────────────────────────────
/// Quản lý quy trình: quản trị, quản lý phòng phụ trách, hoặc được chỉ định trong `managers`.
pub fn can_manage(u: &User, tpl: &Value) -> bool {
    u.is_admin || n(tpl, "department_id").is_some_and(|d| u.managed_dept_ids.contains(&d)) || ids_of(&parse(&tpl["managers"], json!([]))).contains(&u.id)
}
pub async fn in_depts(db: &mut Db, u: &User, depts: &[i64]) -> R<bool> {
    Ok(match u.department_id {
        Some(d) if !depts.is_empty() => with_descendants(db, depts).await?.contains(&d),
        _ => false,
    })
}
pub async fn can_view_tpl_jobs(db: &mut Db, u: &User, tpl: &Value) -> R<bool> {
    Ok(u.can(PERM_VIEW_ALL) || can_manage(u, tpl) || in_depts(db, u, &ids_of(&parse(&tpl["view_depts"], json!([])))).await?)
}
pub async fn can_create(db: &mut Db, u: &User, tpl: &Value) -> R<bool> {
    let d = ids_of(&tpl["create_depts"]);
    Ok(d.is_empty() || can_manage(u, tpl) || in_depts(db, u, &d).await?)
}
/// Người ủy quyền mà `uid` đang xử lý thay trên phiếu này. Ủy quyền không áp dụng cho phiếu do chính mình lập.
fn delegated_from(principals: &[i64], uid: i64, job: &Value) -> Option<i64> {
    let a = n(job, "assignee_id")?;
    (st(job, "status") == "active" && a != uid && n(job, "created_by") != Some(uid) && principals.contains(&a)).then_some(a)
}
/// Người đang xử lý, hoặc được người xử lý ủy quyền.
/// Người đang giữ phiếu: cột `assignee_id` (bước tuần tự), HOẶC một trong những người có
/// lượt còn mở (`holders`) khi bước chạy song song.
///
/// Hàm này ĐỒNG BỘ nên không đọc được CSDL — vì vậy `holders` phải đi kèm dòng phiếu
/// (`LIST_SELECT` trong `jobs.rs`). Hôm nay mỗi phiếu chỉ có một lượt mở nên `holders`
/// trùng `assignee_id`: phép hợp dưới đây chỉ NỚI RA ở bước song song, không bao giờ siết
/// lại so với trước. Xem `docs/giao-dien/BUOC-SONG-SONG-QUY-TRINH.md`.
pub fn is_handler(db: &Db, u: &User, job: &Value) -> bool {
    n(job, "assignee_id") == Some(u.id) || is_holder(job, u.id) || on_behalf_of(db, u, job).is_some()
}
/// `u` có lượt còn mở trên phiếu không (đọc chuỗi `holders` dạng "3|7|12").
pub fn is_holder(job: &Value, uid: i64) -> bool {
    st(job, "holders").split('|').filter(|x| !x.is_empty()).any(|x| x.parse::<i64>() == Ok(uid))
}
pub fn on_behalf_of(db: &Db, u: &User, job: &Value) -> Option<i64> {
    delegated_from(&db.principals, u.id, job).filter(|p| db.tpl_limits.get(p).is_none_or(|l| n(job, "template_id").is_some_and(|t| l.contains(&t))))
}
/// Điều kiện SQL "người xử lý của phiếu `j` đang ủy quyền cho tôi trên quy trình này".
pub fn behalf_sql(db: &Db) -> Option<(String, Vec<Value>)> {
    if db.principals.is_empty() {
        return None;
    }
    let (mut parts, mut binds) = (vec![], vec![]);
    for p in &db.principals {
        match db.tpl_limits.get(p) {
            None => {
                parts.push("j.assignee_id = ?".to_string());
                binds.push(json!(p));
            }
            Some(l) if !l.is_empty() => {
                parts.push(format!("(j.assignee_id = ? AND j.template_id IN ({}))", marks(l.len())));
                binds.push(json!(p));
                binds.extend(vals(l));
            }
            Some(_) => {}
        }
    }
    (!parts.is_empty()).then(|| (format!("(j.status = 'active' AND ({}))", parts.join(" OR ")), binds))
}
pub async fn can_manage_job(db: &mut Db, u: &User, job: &Value) -> R<bool> {
    if u.is_admin {
        return Ok(true);
    }
    Ok(db.row("SELECT department_id, managers FROM wf_templates WHERE id = ?", &p![n(job, "template_id")]).await?.is_some_and(|t| can_manage(u, &t)))
}
pub async fn can_view(db: &mut Db, u: &User, job: &Value) -> R<bool> {
    if let Some(t) = db.row("SELECT department_id, managers, view_depts FROM wf_templates WHERE id = ?", &p![n(job, "template_id")]).await? {
        if can_view_tpl_jobs(db, u, &t).await? {
            return Ok(true);
        }
    }
    if n(job, "created_by") == Some(u.id) || is_handler(db, u, job) {
        return Ok(true);
    }
    let jid = n(job, "id");
    Ok(db.int("SELECT (SELECT COUNT(*) FROM wf_visits WHERE job_id = ? AND (assignee_id = ? OR ended_by = ?)) + (SELECT COUNT(*) FROM wf_job_followers WHERE job_id = ? AND user_id = ?)", &p![jid, u.id, u.id, jid, u.id]).await? > 0)
}
pub async fn can_handle(db: &mut Db, u: &User, job: &Value) -> R<bool> {
    Ok(st(job, "status") == "active" && (is_handler(db, u, job) || can_manage_job(db, u, job).await?))
}
/// Điều kiện SQL các phiếu được xem (bí danh bảng `j`).
pub async fn visible_where(db: &mut Db, u: &User) -> R<(String, Vec<Value>)> {
    if u.can(PERM_VIEW_ALL) {
        return Ok(("1=1".into(), vec![]));
    }
    let mut w = "(j.created_by = ? OR j.assignee_id = ? OR EXISTS (SELECT 1 FROM wf_visits v WHERE v.job_id = j.id AND (v.assignee_id = ? OR v.ended_by = ?)) \
                 OR EXISTS (SELECT 1 FROM wf_job_followers f WHERE f.job_id = j.id AND f.user_id = ?)"
        .to_string();
    let mut binds = vals(&[u.id; 5]);
    let mut tids = vec![];
    for t in db.rows("SELECT id, department_id, managers, view_depts FROM wf_templates", &[]).await? {
        if can_view_tpl_jobs(db, u, &t).await? {
            tids.push(n(&t, "id").unwrap_or(0));
        }
    }
    if !tids.is_empty() {
        w.push_str(&format!(" OR j.template_id IN ({})", marks(tids.len())));
        binds.extend(vals(&tids));
    }
    if let Some((cond, more)) = behalf_sql(db) {
        w.push_str(&format!(" OR {cond}"));
        binds.extend(more);
    }
    w.push(')');
    Ok((w, binds))
}

// ── Nhật ký, theo dõi, thông báo ─────────────────────────────────────────────
pub async fn hist(db: &mut Db, jid: i64, uid: Option<i64>, action: &str, text: &str, ob: Option<i64>) -> R<()> {
    let text: String = text.chars().take(4000).collect();
    db.exec("INSERT INTO wf_history (job_id, user_id, action, text, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?)", &p![jid, uid, action, text, now_str(), ob]).await?;
    Ok(())
}
pub async fn set_followers(db: &mut Db, jid: i64, ids: &[i64]) -> R<()> {
    db.exec("DELETE FROM wf_job_followers WHERE job_id = ?", &p![jid]).await?;
    for id in ids {
        db.exec("INSERT OR IGNORE INTO wf_job_followers (job_id, user_id) SELECT ?, id FROM users WHERE id = ? AND deleted_at IS NULL", &p![jid, id]).await?;
    }
    Ok(())
}
/// Người theo dõi của bước được thêm vào phiếu khi phiếu vào bước. Trả id mới thêm.
async fn add_step_followers(db: &mut Db, jid: i64, step: &Value) -> R<Vec<i64>> {
    let mut ids = ids_of(&step["followers"]);
    let depts = ids_of(&step["follower_depts"]);
    if !depts.is_empty() {
        let all: Vec<i64> = with_descendants(db, &depts).await?.into_iter().collect();
        let q = format!("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN ({})", marks(all.len()));
        ids.extend(db.ids(&q, &vals(&all)).await?);
    }
    let mut added = vec![];
    for id in ids {
        if db.active_user(id).await? && db.run("INSERT OR IGNORE INTO wf_job_followers (job_id, user_id) VALUES (?, ?)", &p![jid, id]).await? > 0 {
            added.push(id);
        }
    }
    Ok(added)
}
fn label(j: &Value) -> String {
    let c = st(j, "counter_no");
    format!("{}{} {}", if c.is_empty() { String::new() } else { format!("[{c}] ") }, st(j, "code"), st(j, "title"))
}
pub async fn notify_job(db: &mut Db, j: &Value, to: &[i64], title: &str, body: Option<&str>, actor: Option<i64>, ty: &str) -> R<()> {
    let jid = n(j, "id").unwrap_or(0);
    let mut seen = HashSet::new();
    for uid in to.iter().filter(|x| **x > 0 && Some(**x) != actor && seen.insert(**x)) {
        db.exec(
            "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, created_at) SELECT id, ?, ?, ?, ?, 'workflow_job', ?, ?, ? FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'",
            &p![ty, format!("{title}: {}", label(j)), body, format!("/workflow/jobs/{jid}"), jid, actor, now_str(), uid],
        )
        .await?;
    }
    Ok(())
}
/// Thông báo người xử lý + người đang được người xử lý ủy quyền.
pub async fn notify_assignee(db: &mut Db, j: &Value, assignee: i64, title: &str, body: Option<&str>, actor: Option<i64>, ty: &str) -> R<()> {
    notify_job(db, j, &[assignee], title, body, actor, ty).await?;
    let t = now_str();
    let ds = db
        .ids("SELECT d.delegate_id FROM dl_delegations d JOIN users u ON u.id = d.delegate_id AND u.deleted_at IS NULL AND u.status = 'active' WHERE d.principal_id = ? AND d.status = 'active' AND d.deleted_at IS NULL AND d.start_at <= ? AND d.end_at >= ? AND d.scopes LIKE '%workflow%' AND (d.limits IS NULL OR json_type(d.limits, '$.workflow_templates') IS NULL OR EXISTS (SELECT 1 FROM json_each(d.limits, '$.workflow_templates') WHERE value = ?))", &p![assignee, t, t, j["template_id"]])
        .await
        .unwrap_or_default();
    if !ds.is_empty() {
        let title = format!("{title} (thay mặt {}, theo ủy quyền)", db.name_of(Some(assignee)).await?);
        notify_job(db, j, &ds, &title, body, actor, ty).await?;
    }
    Ok(())
}
async fn notify_principal(db: &mut Db, j: &Value, ob: Option<i64>, u: &User, what: &str, note: Option<&str>) -> R<()> {
    if let Some(p) = ob {
        let who = db.name_of(Some(u.id)).await?;
        notify_job(db, j, &[p], &format!("{who} (được bạn ủy quyền) đã {what}"), note, Some(u.id), "workflow").await?;
    }
    Ok(())
}
async fn actor_name(db: &mut Db, u: &User, ob: Option<i64>) -> R<String> {
    let me = db.name_of(Some(u.id)).await?;
    Ok(match ob {
        Some(p) => format!("{me} (thay mặt {})", db.name_of(Some(p)).await?),
        None => me,
    })
}
fn fmt_due(s: &str) -> String {
    match (s.get(8..10), s.get(5..7), s.get(0..4)) {
        (Some(d), Some(m), Some(y)) => format!("{d}/{m}/{y}"),
        _ => String::new(),
    }
}
/// Sự kiện liên module — phát SAU khi giao dịch commit.
pub fn queue_event(db: &mut Db, name: &str, j: &Value, actor: Option<i64>, extra: Value) {
    let mut p = json!({ "id": j["id"], "type": "workflow_job", "title": j["title"], "code": j["code"], "counter_no": j["counter_no"], "template_id": j["template_id"],
        "status": j["status"], "step_id": j["current_step_id"], "assignee_id": j["assignee_id"], "created_by": j["created_by"], "actor_id": actor });
    if let (Some(a), Some(b)) = (p.as_object_mut(), extra.as_object()) {
        a.extend(b.clone());
    }
    db.events.push((name.to_string(), p));
}

// ── Số phiếu ─────────────────────────────────────────────────────────────────
pub fn period_key(reset: &str) -> String {
    let d = today_str();
    match reset {
        "year" => d[0..4].into(),
        "month" => d[0..7].into(),
        "day" => d,
        _ => String::new(),
    }
}
pub fn counter_next(t: &Value) -> i64 {
    if st(t, "counter_period") == period_key(st(t, "counter_reset")) { n(t, "counter_value").unwrap_or(0) + 1 } else { 1 }
}
fn format_counter(pattern: &str, num: i64) -> String {
    let d = today_str();
    let p = if pattern.is_empty() { DEFAULT_COUNTER_PATTERN } else { pattern };
    p.replace("{counter}", &num.to_string()).replace("{day}", &d[8..10]).replace("{month}", &d[5..7]).replace("{year}", &d[0..4]).replace("{yy}", &d[2..4]).chars().take(60).collect()
}
async fn take_counter(db: &mut Db, tid: i64) -> R<(Value, Value)> {
    let t = db.row("SELECT * FROM wf_templates WHERE id = ?", &p![tid]).await?;
    let Some(t) = t.filter(|t| truthy(t.get("counter_enabled"))) else { return Ok((Value::Null, Value::Null)) };
    let num = counter_next(&t);
    db.exec("UPDATE wf_templates SET counter_value = ?, counter_period = ? WHERE id = ?", &p![num, period_key(st(&t, "counter_reset")), tid]).await?;
    Ok((json!(format_counter(st(&t, "counter_pattern"), num)), json!(num)))
}

// ── Dữ liệu phiếu, trường bảo mật, tệp ───────────────────────────────────────
pub fn full_data(job: &Value) -> Map<String, Value> {
    let mut m = parse(&job["data"], json!({})).as_object().cloned().unwrap_or_default();
    m.extend(parse(&job["secure_data"], json!({})).as_object().cloned().unwrap_or_default());
    m
}
pub struct SecureCtx {
    uid: i64,
    steps: HashSet<String>,
}
pub async fn secure_ctx(db: &mut Db, u: &User, job: &Value) -> R<SecureCtx> {
    let mut steps: HashSet<String> = db
        .rows("SELECT DISTINCT s.step_key FROM wf_visits v JOIN wf_steps s ON s.id = v.step_id WHERE v.job_id = ? AND (v.assignee_id = ? OR v.ended_by = ?)", &p![n(job, "id"), u.id, u.id])
        .await?
        .iter()
        .map(|r| s(r, "step_key"))
        .collect();
    if st(job, "status") == "active" && is_handler(db, u, job) {
        if let Some(c) = db.step(n(job, "current_step_id")).await? {
            steps.insert(s(&c, "step_key"));
        }
    }
    Ok(SecureCtx { uid: u.id, steps })
}
pub fn can_see_field(f: &Value, sc: &SecureCtx) -> bool {
    match f.get("secure").filter(|x| x.is_object()) {
        None => true,
        Some(x) => ids_of(&x["users"]).contains(&sc.uid) || list(x, "steps").iter().any(|k| sc.steps.contains(&text_of(k))),
    }
}
/// Dữ liệu người dùng được xem: (data, mã trường bị ẩn).
pub async fn visible_data(db: &mut Db, u: &User, job: &Value, tpl: &Value) -> R<(Map<String, Value>, Vec<String>)> {
    let mut all = full_data(job);
    let mut hidden = vec![];
    if list(tpl, "fields").iter().any(|f| f.get("secure").is_some_and(Value::is_object)) {
        let sc = secure_ctx(db, u, job).await?;
        for f in list(tpl, "fields") {
            if !can_see_field(f, &sc) {
                all.remove(st(f, "key"));
                hidden.push(st(f, "key").to_string());
            }
        }
    }
    Ok((all, hidden))
}
pub async fn check_secure_input(db: &mut Db, u: &User, tpl: &Value, job: Option<&Value>, input: &Value) -> R<()> {
    let Some(input) = input.as_object() else { return Ok(()) };
    let sf: Vec<&Value> = list(tpl, "fields").iter().filter(|f| f.get("secure").is_some_and(Value::is_object) && input.contains_key(st(f, "key"))).collect();
    if sf.is_empty() {
        return Ok(());
    }
    let sc = match job {
        Some(j) => secure_ctx(db, u, j).await?,
        None => {
            // Khi tạo phiếu: người tạo coi như thuộc bước bắt đầu.
            let steps = db.steps_of(n(tpl, "id").unwrap_or(0)).await?;
            SecureCtx { uid: u.id, steps: start_step(tpl, &steps).map(|x| s(x, "step_key")).into_iter().collect() }
        }
    };
    match sf.iter().find(|f| !can_see_field(f, &sc)) {
        Some(f) => Err(deny(format!("Bạn không được xem / nhập trường bảo mật “{}”", st(f, "label")))),
        None => Ok(()),
    }
}
pub async fn alive_files(db: &mut Db, ids: &[i64]) -> R<Vec<i64>> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let q = format!("SELECT id FROM files WHERE deleted_at IS NULL AND id IN ({})", marks(ids.len()));
    let ok = db.ids(&q, &vals(ids)).await?;
    Ok(ids.iter().copied().filter(|i| ok.contains(i)).collect())
}
fn file_ids(tpl: &Value, data: &Map<String, Value>) -> Vec<i64> {
    list(tpl, "fields").iter().filter(|f| st(f, "type") == "file").flat_map(|f| data.get(st(f, "key")).map(ids_of).unwrap_or_default()).collect()
}
/// Gắn tệp do chính người dùng tải lên (chưa gắn) vào phiếu; tệp khác bị từ chối.
pub async fn attach_files(db: &mut Db, u: &User, ids: &[i64], jid: i64) -> R<()> {
    for id in ids {
        db.run("UPDATE files SET entity = 'workflow_job', entity_id = ? WHERE id = ? AND deleted_at IS NULL AND entity IS NULL AND uploaded_by = ?", &p![jid, id, u.id]).await?;
    }
    Ok(())
}
pub async fn check_file_ids(db: &mut Db, u: &User, ids: &[i64], jid: Option<i64>) -> R<()> {
    for id in ids {
        let f = db.row("SELECT entity, entity_id, uploaded_by FROM files WHERE id = ? AND deleted_at IS NULL", &p![id]).await?;
        let ok = f.is_some_and(|f| (st(&f, "entity") == "workflow_job" && jid.is_some() && n(&f, "entity_id") == jid) || (st(&f, "entity").is_empty() && n(&f, "uploaded_by") == Some(u.id)));
        if !ok {
            return Err(bad(format!("Tệp #{id} không hợp lệ (không tồn tại hoặc không do bạn tải lên)")));
        }
    }
    Ok(())
}
/// Làm sạch dữ liệu nhập + kiểm tra tệp.
pub async fn prepare_data(db: &mut Db, u: &User, tpl: &Value, jid: Option<i64>, input: &Value, sc: Scope<'_>) -> R<Map<String, Value>> {
    let out = fields::validate_data(db, list(tpl, "fields"), input, sc).await?;
    check_file_ids(db, u, &file_ids(tpl, &out), jid).await?;
    Ok(out)
}
/// Lưu dữ liệu đầy đủ (tính công thức, tách trường bảo mật).
pub async fn store_data(db: &mut Db, tpl: &Value, jid: i64, merged: &mut Map<String, Value>) -> R<()> {
    kit::compute_formulas(list(tpl, "fields"), merged);
    let (data, secure) = split_data(tpl, merged);
    db.exec("UPDATE wf_jobs SET data = ?, secure_data = ?, updated_at = ? WHERE id = ?", &p![data, secure, now_str(), jid]).await?;
    Ok(())
}
fn split_data(tpl: &Value, merged: &Map<String, Value>) -> (String, String) {
    let sk: HashSet<&str> = list(tpl, "fields").iter().filter(|f| f.get("secure").is_some_and(Value::is_object)).map(|f| st(f, "key")).collect();
    let (mut d, mut sec) = (Map::new(), Map::new());
    for (k, v) in merged {
        if sk.contains(k.as_str()) { sec.insert(k.clone(), v.clone()) } else { d.insert(k.clone(), v.clone()) };
    }
    (Value::Object(d).to_string(), Value::Object(sec).to_string())
}
pub async fn save_data(db: &mut Db, u: &User, tpl: &Value, jid: i64, merged: &mut Map<String, Value>) -> R<()> {
    store_data(db, tpl, jid, merged).await?;
    attach_files(db, u, &file_ids(tpl, merged), jid).await
}

/// Trường bắt buộc còn thiếu trước khi rời bước `cur` để vào `target` (None = kết thúc).
pub async fn missing_for_leave(db: &mut Db, tpl: &Value, data: &Map<String, Value>, cur: Option<&Value>, target: Option<&Value>) -> R<Vec<Value>> {
    let ids = file_ids(tpl, data);
    let alive: HashSet<i64> = alive_files(db, &ids).await?.into_iter().collect();
    let f = list(tpl, "fields");
    let mut groups = vec![];
    let mut push = |title: String, l: Vec<&Value>| {
        if !l.is_empty() {
            groups.push(json!({ "title": title, "fields": l.iter().map(|f| json!({ "key": f["key"], "label": f["label"], "stage_key": f["stage_key"], "io": f["io"] })).collect::<Vec<_>>() }));
        }
    };
    push("Thông tin chung".into(), fields::missing_required(f, data, &alive, |x| st(x, "stage_key").is_empty()));
    for (step, io, what) in [(cur, "output", "đầu ra"), (target, "input", "đầu vào")] {
        if let Some(st_) = step {
            push(format!("Bước “{}” — {what}", st(st_, "name")), fields::missing_required(f, data, &alive, |x| st(x, "stage_key") == st(st_, "step_key") && st(x, "io") == io));
        }
    }
    Ok(groups)
}
fn missing_err(groups: Vec<Value>, action: &str) -> Response {
    let text: Vec<String> = groups.iter().map(|g| format!("{}: {}", st(g, "title"), list(g, "fields").iter().map(|f| st(f, "label")).collect::<Vec<_>>().join(", "))).collect();
    (StatusCode::BAD_REQUEST, Json(json!({ "error": format!("Chưa nhập đủ trường bắt buộc để {action} — {}", text.join(", ")), "missing": groups }))).into_response()
}

// ── Việc cần làm, lượt xử lý ─────────────────────────────────────────────────
pub async fn checklist_of(db: &mut Db, visit: Option<i64>) -> R<Vec<Value>> {
    match visit {
        Some(v) => db.rows("SELECT * FROM wf_checklist WHERE visit_id = ? ORDER BY sort_order, id", &p![v]).await,
        None => Ok(vec![]),
    }
}
async fn require_checklist(db: &mut Db, job: &Value, step: Option<&Value>) -> R<()> {
    let Some(step) = step.filter(|s| truthy(s["config"].get("checklist_required"))) else { return Ok(()) };
    let left: Vec<String> = checklist_of(db, n(job, "current_visit_id")).await?.iter().filter(|c| !truthy(c.get("done"))).map(|c| s(c, "content")).collect();
    if left.is_empty() {
        return Ok(());
    }
    Err(bad(format!("Còn {} việc cần làm của bước “{}” chưa hoàn thành: {}", left.len(), st(step, "name"), left.iter().take(5).cloned().collect::<Vec<_>>().join(", "))))
}
/// Bắt đầu một lượt xử lý tại bước. `enter` = vào bước mới (sinh việc cần làm mặc định).
pub async fn start_visit(db: &mut Db, job: &Value, step: &Value, assignee: i64, due: Option<&str>, enter: bool) -> R<i64> {
    let t = now_str();
    let jid = n(job, "id").unwrap_or(0);
    let vid = db
        .exec("INSERT INTO wf_visits (job_id, step_id, step_no, step_name, assignee_id, started_at, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)", &p![jid, step["id"], step["step_no"], step["name"], assignee, t, due])
        .await?;
    // Hạn PHÂN CÔNG: chỉ đặt khi phiếu VÀO bước (`enter`). Phân công lại cũng đi qua đây
    // với `enter = false` — lúc đó việc đã giao xong nên xoá hạn, không đặt lại.
    // Đơn vị là NGÀY LÀM VIỆC cho khớp cả phân hệ (`duration_days`, `sla_rules.days`).
    // Base tính theo giờ, nhưng `Db` ở đây bọc transaction nên không gọi được
    // `requests::add_working_hours` (cần pool) — thà một đơn vị thống nhất còn hơn nhân
    // bản phép tính giờ làm việc thành hai bản.
    let han_giao: Option<String> = if enter {
        n(&step["config"], "assign_sla_days").filter(|d| *d > 0).map(|d| {
            let day = db.cal.add_working_days(&today_str(), d);
            let gio = if db.cal.half.get(&day[..10]).is_some_and(|p| p == "afternoon") { "11:30:00" } else { "17:00:00" };
            format!("{day} {gio}")
        })
    } else {
        None
    };
    db.exec("UPDATE wf_jobs SET current_step_id = ?, current_visit_id = ?, assignee_id = ?, step_started_at = ?, step_due_at = ?, assign_due_at = ?, overdue_notified_at = NULL, updated_at = ? WHERE id = ?", &p![step["id"], vid, assignee, t, due, han_giao, t, jid]).await?;
    if enter {
        // Dòng 482 — việc cần làm mặc định của bước được thay `{{ma_truong}}` bằng giá trị ĐÃ NHẬP,
        // kể cả giá trị nhập ở các bước TRƯỚC. Người soạn mẫu viết một lần "Đối chiếu hồ sơ của
        // {{ho_ten}}", mỗi phiếu ra đúng tên người của phiếu ấy. Trường mật không bị thay (xem
        // `bien.rs`). Lỗi ở khâu này không được làm hỏng việc chuyển bước: hỏng thì giữ nguyên chữ.
        let (tpl_b, steps_b, data_b) = match db.tpl(n(job, "template_id").unwrap_or(0)).await {
            Ok(Some(tp)) => {
                let ss = db.steps_of(n(job, "template_id").unwrap_or(0)).await.unwrap_or_default();
                // Đọc LẠI dữ liệu phiếu từ cơ sở dữ liệu: `job` là bản chụp trước khi người xử lý
                // bấm chuyển bước, còn `save_data` vừa ghi giá trị họ nhập ở bước trước xong. Dùng
                // bản chụp thì số tiền vừa nhập ra 0 — đúng cái bẫy cổng kiểm đã bắt.
                let moi = db.row("SELECT data, secure_data FROM wf_jobs WHERE id = ?", &p![jid]).await.ok().flatten();
                let dd = full_data(moi.as_ref().unwrap_or(job));
                let ten = bien::ten_nguoi(db, &tp, &dd).await.unwrap_or_default();
                (Some(tp), ss, Some((dd, ten)))
            }
            _ => (None, vec![], None),
        };
        for (i, c) in list(&step["config"], "checklist").iter().enumerate() {
            let goc = text_of(c);
            let noi_dung = match (&tpl_b, &data_b) {
                (Some(tp), Some((dd, ten))) => bien::thay(&goc, tp, &steps_b, st(step, "step_key"), dd, ten),
                _ => goc,
            };
            db.exec("INSERT INTO wf_checklist (job_id, step_id, visit_id, content, sort_order, done, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)", &p![jid, step["id"], vid, noi_dung, i as i64, t]).await?;
        }
    } else if let Some(old) = n(job, "current_visit_id") {
        db.exec("UPDATE wf_checklist SET visit_id = ? WHERE visit_id = ?", &p![vid, old]).await?;
    }
    if enter {
        fan_out(db, job, step, assignee, due).await?;
        // Dòng 551 — bước yêu cầu ký điện tử: dựng sẵn hồ sơ ký cho người đang xử lý, thay vì bắt họ
        // tự sang phân hệ Ký điện tử ráp lại rồi mới chuyển bước được.
        if step["config"]["require_sign"] == json!(true) {
            if let Some((ma, sl)) = tu_dung_ho_so_ky(db, job, step, assignee).await? {
                hist(db, jid, None, "esign", &format!("tự dựng hồ sơ ký {ma} cho {sl} người ở bước “{}”", st(step, "name")), None).await?;
            }
        }
    }
    Ok(vid)
}

/// Dòng 551 — bản cho `workflow` của [`crate::esign::tu_dung_cho_buoc`].
///
/// Phải viết riêng vì `Db` ở đây bọc một transaction, không cầm pool, nên không gọi được hàm kia.
/// **Các điều kiện phải giống hệt bên ấy** — sửa một bên thì sửa cả bên kia:
/// đúng MỘT tệp PDF của phiếu, chưa có hồ sơ ký nào còn hiệu lực, người ký là chính người đang xử lý
/// và phải còn dùng được. Không thoả thì thôi, lối trình ký tay vẫn còn nguyên.
async fn tu_dung_ho_so_ky(db: &mut Db, job: &Value, step: &Value, assignee: i64) -> R<Option<(String, usize)>> {
    let jid = n(job, "id").unwrap_or(0);
    if jid <= 0 || assignee <= 0 {
        return Ok(None);
    }
    if db
        .int(
            "SELECT COUNT(*) FROM esign_docs WHERE source_type = 'workflow_job' AND source_id = ? AND status IN ('pending','completed') AND deleted_at IS NULL",
            &p![jid],
        )
        .await?
        > 0
    {
        return Ok(None);
    }
    let tep = db
        .rows("SELECT id, original_name, mime FROM files WHERE entity = 'workflow_job' AND entity_id = ? AND deleted_at IS NULL", &p![jid])
        .await?;
    let pdfs: Vec<&Value> = tep.iter().filter(|f| st(f, "mime") == "application/pdf" || st(f, "original_name").to_lowercase().ends_with(".pdf")).collect();
    if pdfs.len() != 1 {
        return Ok(None);
    }
    let file_id = n(pdfs[0], "id").unwrap_or(0);
    if db.int("SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &p![assignee]).await? == 0 {
        return Ok(None);
    }
    let t = now_str();
    let nam = t[..4].to_string();
    let so = db.int("SELECT COUNT(*) FROM esign_docs WHERE substr(created_at, 1, 4) = ?", &p![nam.clone()]).await? + 1;
    let ma = format!("KĐT-{nam}-{so:04}");
    let tieu_de = format!("{} — {}", st(job, "code"), st(job, "title"));
    let token = crate::esign::ma_xac_minh();
    let doc_id = db
        .exec(
            "INSERT INTO esign_docs (code, title, description, sign_order, status, original_file_id, current_file_id, original_sha256, page_count, source_type, source_id, source_file_id, verify_token, provider, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, 'sequential', 'pending', ?, ?, '', 1, 'workflow_job', ?, ?, ?, 'internal', ?, ?, ?)",
            &p![
                ma.clone(),
                tieu_de.chars().take(300).collect::<String>(),
                "Hồ sơ ký do quy trình tự dựng khi phiếu vào bước yêu cầu ký điện tử.",
                file_id,
                file_id,
                jid,
                file_id,
                token,
                assignee,
                t.clone(),
                t.clone()
            ],
        )
        .await?;
    db.exec(
        "INSERT INTO esign_versions (doc_id, version, file_id, sha256, kind, user_id, created_at) VALUES (?, 1, ?, '', 'original', ?, ?)",
        &p![doc_id, file_id, assignee, t.clone()],
    )
    .await?;
    db.exec(
        "INSERT INTO esign_signers (doc_id, user_id, step, role, status, placements, auto_placed) VALUES (?, ?, 1, 'sign', 'pending', '[]', 1)",
        &p![doc_id, assignee],
    )
    .await?;
    db.exec("INSERT OR IGNORE INTO esign_watchers (doc_id, user_id) VALUES (?, ?)", &p![doc_id, assignee]).await?;
    db.exec(
        "INSERT INTO esign_history (doc_id, user_id, action, text, created_at) VALUES (?, ?, 'create', ?, ?)",
        &p![doc_id, assignee, format!("quy trình tự dựng hồ sơ ký ở bước “{}”", st(step, "name")), t],
    )
    .await?;
    Ok(Some((ma, 1)))
}

/// Mở thêm lượt cho những người còn lại của bước SONG SONG.
///
/// Đặt trong `start_visit` chứ không ở sáu chỗ gọi, để không chỗ nào quên — y như cách
/// `assign_due_at` đã làm. Bước tuần tự không có `mode` nên hàm này thoát ngay.
///
/// Phiếu vẫn giữ `current_visit_id` và `assignee_id` trỏ vào người ĐẦU TIÊN, nên toàn bộ mã
/// cũ (70 chỗ đọc `assignee_id`, 13 chỗ đọc `current_visit_id`) chạy y như trước. Những
/// người còn lại nhận việc qua `holders` — `jobs.rs` gom sẵn mọi lượt chưa đóng vào cột đó,
/// và `is_handler` đã chấp nhận họ (xem `BUOC-SONG-SONG-QUY-TRINH.md`).
///
/// `wf_visits` KHÔNG có ràng buộc duy nhất trên `(job_id, step_id)` nên N lượt cùng mở được,
/// không cần bảng mới.
async fn fan_out(db: &mut Db, job: &Value, step: &Value, da_giao: i64, due: Option<&str>) -> R<()> {
    let mode = st(&step["config"], "mode");
    if mode != "parallel" && mode != "any" {
        return Ok(());
    }
    let jid = n(job, "id").unwrap_or(0);
    let creator = n(job, "created_by").unwrap_or(da_giao);
    let t = now_str();
    for u in all_assignees(db, step, creator).await? {
        if u == da_giao {
            continue;
        }
        db.exec(
            "INSERT INTO wf_visits (job_id, step_id, step_no, step_name, assignee_id, started_at, due_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &p![jid, n(step, "id"), n(step, "step_no"), st(step, "name"), u, t, due],
        )
        .await?;
    }
    Ok(())
}
pub async fn end_visit(db: &mut Db, job: &Value, result: &str, note: Option<&str>, actor: Option<i64>, ob: Option<i64>) -> R<()> {
    // Đóng MỌI lượt còn mở của phiếu, không chỉ `current_visit_id`: ở bước song song phiếu
    // có N lượt mở cùng lúc (xem `fan_out`), bỏ sót thì `holders` vẫn còn tên họ và phiếu
    // sẽ nằm trong danh sách việc của người đã xong việc.
    //
    // HAI QUYẾT ĐỊNH NGỮ NGHĨA, ghi ở đây vì tài liệu Base KHÔNG trả lời được — 81 bài hướng
    // dẫn Base Workflow về bước song song đều là ảnh chụp màn hình, không câu nào nói luật:
    //  1. Một người từ chối thì HỎNG CẢ PHIẾU, không đi tiếp vì người khác đã duyệt. Theo lệ
    //     trình ký: một người không duyệt là trả lại. `fail` vốn đã ở mức phiếu
    //     (`wf_jobs.status`) nên đây cũng là cách ít sửa nhất.
    //  2. Hạn CHUNG cho bước (`step_due_at` trên phiếu), riêng cho việc phân công
    //     (`assign_due_at` theo từng lượt). Không thêm cột nào.
    // Cả hai đều đảo lại được: đổi điều kiện ở đây và ở `forward`.
    if n(job, "current_visit_id").is_some() {
        db.exec(
            "UPDATE wf_visits SET ended_at = ?, result = ?, note = ?, ended_by = ?, ended_on_behalf_of = ? WHERE job_id = ? AND ended_at IS NULL",
            &p![now_str(), result, note.filter(|x| !x.is_empty()), actor, ob, n(job, "id")],
        )
        .await?;
    }
    Ok(())
}
/// Tự chuyển bước theo điều kiện khi phiếu vừa vào bước (tối đa 10 lần).
pub async fn auto_jump(db: &mut Db, actor: Option<i64>, jid: i64, notify: bool) -> R<()> {
    for _ in 0..10 {
        let Some(job) = db.job(jid).await?.filter(|j| st(j, "status") == "active") else { break };
        let Some(cur) = db.step(n(&job, "current_step_id")).await? else { break };
        let tpl = db.tpl_any(n(&job, "template_id").unwrap_or(0)).await?;
        let data = full_data(&job);
        let mut rule = None;
        for j in list(&cur["config"], "jumps") {
            if cond_holds(db, &tpl, &data, Some(jid), &j["cond"]).await? {
                rule = Some(j.clone());
                break;
            }
        }
        let Some(rule) = rule else { break };
        let steps = db.steps_of(n(&tpl, "id").unwrap_or(0)).await?;
        let Some(target) = steps.iter().find(|s| st(s, "step_key") == st(&rule, "to") && n(s, "step_no") > n(&cur, "step_no")) else { break };
        let creator = n(&job, "created_by").unwrap_or(0);
        let assignee = resolve_assignee(db, target, &tpl, creator, &data, Some(jid)).await?.0.unwrap_or(creator);
        let text = kit::cond_text(&rule["cond"], list(&tpl, "fields"));
        end_visit(db, &job, "auto", Some(&format!("Tự chuyển bước theo điều kiện: {text}")), actor, None).await?;
        let due = due_for(db, target, &tpl, &data, Some(jid)).await?;
        start_visit(db, &job, target, assignee, due.as_deref(), true).await?;
        add_step_followers(db, jid, target).await?;
        let who = db.name_of(Some(assignee)).await?;
        hist(db, jid, None, "auto", &format!("tự chuyển từ bước “{}” sang “{}” theo điều kiện ({text}), giao {who}", st(&cur, "name"), st(target, "name")), None).await?;
        let after = db.job_req(jid).await?;
        if notify {
            notify_assignee(db, &after, assignee, &format!("Phiếu tự chuyển đến bạn xử lý (bước “{}”)", st(target, "name")), None, actor, "workflow.assigned").await?;
        }
        queue_event(db, "workflow.stage", &after, actor, json!({ "from_step": cur["name"], "to_step": target["name"], "direction": "auto" }));
    }
    Ok(())
}

// ── Thao tác phiếu ───────────────────────────────────────────────────────────
pub async fn steps_after(db: &mut Db, job: &Value) -> R<Vec<Value>> {
    let Some(cur) = db.step(n(job, "current_step_id")).await? else { return Ok(vec![]) };
    Ok(db.steps_of(n(job, "template_id").unwrap_or(0)).await?.into_iter().filter(|s| n(s, "step_no") > n(&cur, "step_no")).collect())
}
/// Các bước trước, gần nhất đứng đầu.
pub async fn steps_before(db: &mut Db, job: &Value) -> R<Vec<Value>> {
    let Some(cur) = db.step(n(job, "current_step_id")).await? else { return Ok(vec![]) };
    let mut v: Vec<Value> = db.steps_of(n(job, "template_id").unwrap_or(0)).await?.into_iter().filter(|s| n(s, "step_no") < n(&cur, "step_no")).collect();
    v.reverse();
    Ok(v)
}
pub async fn can_complete_at(db: &mut Db, job: &Value) -> R<bool> {
    let cur = db.step(n(job, "current_step_id")).await?;
    Ok(match cur {
        Some(c) => truthy(c.get("is_final")) || steps_after(db, job).await?.is_empty(),
        None => false,
    })
}
pub async fn last_handler(db: &mut Db, jid: i64, step: i64) -> R<Option<i64>> {
    let v = db.row("SELECT assignee_id FROM wf_visits WHERE job_id = ? AND step_id = ? ORDER BY id DESC LIMIT 1", &p![jid, step]).await?.and_then(|r| n(&r, "assignee_id"));
    Ok(match v {
        Some(x) if db.active_user(x).await? => Some(x),
        _ => None,
    })
}
/// Mã phiếu kế tiếp theo tiền tố + năm.
async fn next_code(db: &mut Db, tpl: &Value) -> R<(String, String, i64, i64)> {
    let code = st(tpl, "code");
    let prefix = if code.is_empty() { "QT".to_string() } else { code.to_uppercase() };
    let year: i64 = today_str()[0..4].parse().unwrap_or(0);
    let seq = db.int("SELECT COALESCE(MAX(code_seq), 0) + 1 FROM wf_jobs WHERE code_prefix = ? AND code_year = ?", &p![prefix, year]).await?;
    Ok((format!("{prefix}-{year}-{seq:04}"), prefix, year, seq))
}

pub struct NewJob<'a> {
    pub title: &'a str,
    pub description: Option<&'a str>,
    pub data: Map<String, Value>,
    pub urgent: bool,
    pub followers: Vec<i64>,
    pub assignee_id: Option<i64>,
    pub start_step_id: Option<i64>,
    pub owner_id: Option<i64>,
    pub silent: bool,
}

/// Tạo phiếu (dữ liệu đã làm sạch). Trả id.
pub async fn create(db: &mut Db, u: &User, tpl: &Value, o: NewJob<'_>) -> R<i64> {
    let tid = n(tpl, "id").unwrap_or(0);
    let steps = db.steps_of(tid).await?;
    if steps.is_empty() {
        return Err(bad("Quy trình chưa có bước nào"));
    }
    let first = match o.start_step_id {
        Some(s) => steps.iter().find(|x| n(x, "id") == Some(s)),
        None => start_step(tpl, &steps),
    }
    .ok_or_else(|| bad("Bước bắt đầu không hợp lệ"))?
    .clone();
    let owner = match o.owner_id {
        Some(x) if db.active_user(x).await? => x,
        _ => u.id,
    };
    let mut merged = o.data;
    kit::compute_formulas(list(tpl, "fields"), &mut merged);
    let (auto, how) = resolve_assignee(db, &first, tpl, owner, &merged, None).await?;
    let chosen = match o.assignee_id {
        Some(x) if db.active_user(x).await? => Some(x),
        _ => None,
    };
    let assignee = chosen.or(auto).unwrap_or(owner);
    let t = now_str();
    let (data, secure) = split_data(tpl, &merged);
    let (code, prefix, year, seq) = next_code(db, tpl).await?;
    let (counter_no, counter_seq) = take_counter(db, tid).await?;
    let dept = db.row("SELECT department_id FROM users WHERE id = ?", &p![owner]).await?.and_then(|r| n(&r, "department_id"));
    let id = db
        .exec(
            "INSERT INTO wf_jobs (template_id, code, code_prefix, code_year, code_seq, counter_no, counter_seq, title, description, data, secure_data, urgent, status, department_id, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)",
            &p![tid, code, prefix, year, seq, counter_no, counter_seq, o.title, o.description, data, secure, o.urgent, dept, owner, t, t],
        )
        .await?;
    let mut fol = ids_of(&tpl["default_followers"]);
    fol.extend(o.followers);
    set_followers(db, id, &fol).await?;
    attach_files(db, u, &file_ids(tpl, &merged), id).await?;
    let job = db.job_req(id).await?;
    let due = due_for(db, &first, tpl, &merged, None).await?;
    start_visit(db, &job, &first, assignee, due.as_deref(), true).await?;
    let added = add_step_followers(db, id, &first).await?;
    let mut text = format!("tạo phiếu theo quy trình “{}”", st(tpl, "name"));
    if let Some(c) = counter_no.as_str() {
        text.push_str(&format!(" (số {c})"));
    }
    text.push_str(&format!("; bước “{}” giao {} xử lý", st(&first, "name"), db.name_of(Some(assignee)).await?));
    if owner != u.id {
        text.push_str(&format!(" (người tạo: {})", db.name_of(Some(owner)).await?));
    }
    if chosen.is_none() {
        text.push_str(match how {
            "rule" => " (theo quy tắc giao người)",
            "random" => " (giao ngẫu nhiên)",
            "least_busy" => " (người ít việc nhất)",
            "owner_decides" => " (người phụ trách bước phân công)",
            _ => "",
        });
    }
    hist(db, id, Some(u.id), "create", &text, None).await?;
    let after = db.job_req(id).await?;
    if !o.silent {
        let me = db.name_of(Some(u.id)).await?;
        let due = st(&after, "step_due_at");
        let body = format!(
            "Bước: {}{}{}",
            st(&first, "name"),
            if due.is_empty() { String::new() } else { format!(" — hạn {}", fmt_due(due)) },
            if how == "owner_decides" && chosen.is_none() { " — đề nghị phân công người xử lý" } else { "" }
        );
        notify_assignee(db, &after, assignee, &format!("{me} giao bạn xử lý phiếu"), Some(&body), Some(u.id), "workflow.assigned").await?;
        let others: Vec<i64> = db.followers(id).await?.into_iter().filter(|x| !added.contains(x)).collect();
        notify_job(db, &after, &others, &format!("{me} thêm bạn theo dõi phiếu"), None, Some(u.id), "workflow").await?;
        notify_job(db, &after, &added, &format!("Bạn được thêm theo dõi phiếu ở bước “{}”", st(&first, "name")), None, Some(u.id), "workflow").await?;
    }
    queue_event(db, "workflow.created", &after, Some(u.id), json!({ "template_name": tpl["name"], "step_name": first["name"] }));
    auto_jump(db, Some(u.id), id, !o.silent).await?;
    Ok(id)
}

#[derive(Default)]
pub struct Step {
    pub assignee_id: Option<i64>,
    pub note: Option<String>,
    pub data: Option<Value>,
    pub to_step_id: Option<i64>,
}

/// Áp dữ liệu nhập khi rời bước (chỉ trường được phép). Trả dữ liệu đầy đủ sau khi trộn.
async fn merge_input(db: &mut Db, u: &User, tpl: &Value, job: &Value, input: Option<&Value>, cur: Option<&Value>, next: Option<&Value>) -> R<Map<String, Value>> {
    let mut data = full_data(job);
    if let Some(input) = input.filter(|x| x.is_object()) {
        check_secure_input(db, u, tpl, Some(job), input).await?;
        let ck = cur.map(|c| s(c, "step_key"));
        let nk = next.map(|c| s(c, "step_key"));
        let only = move |f: &Value| {
            let k = st(f, "stage_key");
            k.is_empty() || Some(k) == ck.as_deref() || (Some(k) == nk.as_deref() && st(f, "io") == "input")
        };
        let upd = prepare_data(db, u, tpl, n(job, "id"), input, Scope { only: &only, draft: &|_| true, partial: true }).await?;
        data.extend(upd);
        kit::compute_formulas(list(tpl, "fields"), &mut data);
    }
    Ok(data)
}

/// Bước bắt buộc ký: người thao tác phải đã ký một hồ sơ của phiếu kể từ khi phiếu vào bước.
async fn require_signature(db: &mut Db, u: &User, job: &Value, step: Option<&Value>) -> R<()> {
    let Some(step) = step.filter(|c| c["config"]["require_sign"] == json!(true)) else { return Ok(()) };
    let signed = db
        .int(
            "SELECT COUNT(*) FROM esign_docs d JOIN esign_signers s ON s.doc_id = d.id WHERE d.source_type = 'workflow_job' AND d.source_id = ? \
             AND d.deleted_at IS NULL AND d.status IN ('pending','completed') AND s.user_id = ? AND s.status = 'signed' AND s.acted_at >= ?",
            &p![job["id"], u.id, job["step_started_at"]],
        )
        .await?;
    if signed == 0 {
        return Err(bad(format!("Bước “{}” yêu cầu ký điện tử: hãy trình ký và ký tệp của phiếu trước khi chuyển", st(step, "name"))));
    }
    Ok(())
}
pub async fn forward(db: &mut Db, u: &User, job: &Value, o: Step) -> R<()> {
    if !can_handle(db, u, job).await? {
        return Err(deny("Chỉ người đang xử lý hoặc quản lý quy trình được chuyển bước"));
    }
    let jid = n(job, "id").unwrap_or(0);
    let tpl = db.tpl_any(n(job, "template_id").unwrap_or(0)).await?;
    let cur = db.step(n(job, "current_step_id")).await?;
    require_signature(db, u, job, cur.as_ref()).await?;
    let later = steps_after(db, job).await?;
    let mut next = later.first().cloned();
    if let Some(to) = o.to_step_id {
        let target = later.iter().find(|s| n(s, "id") == Some(to)).ok_or_else(|| bad("Bước chuyển đến không hợp lệ (chỉ chuyển sang các bước sau)"))?;
        if next.as_ref().and_then(|x| n(x, "id")) != n(target, "id") && !can_manage(u, &tpl) {
            return Err(deny("Chỉ quản lý quy trình được chuyển vượt bước"));
        }
        next = Some(target.clone());
    }
    let next = next.ok_or_else(|| bad("Phiếu đang ở bước cuối — hãy chọn “Hoàn thành”"))?;
    let mut data = merge_input(db, u, &tpl, job, o.data.as_ref(), cur.as_ref(), Some(&next)).await?;
    let miss = missing_for_leave(db, &tpl, &data, cur.as_ref(), Some(&next)).await?;
    if !miss.is_empty() {
        return Err(missing_err(miss, &format!("chuyển sang bước “{}”", st(&next, "name"))));
    }
    require_checklist(db, job, cur.as_ref()).await?;
    // `parallel` = CHỜ ĐỦ mọi người mới đi tiếp; `any` = ai xong trước thì phiếu đi luôn.
    //
    // Cho tới commit trước, HAI CHẾ ĐỘ CHẠY GIỐNG HỆT NHAU — đều là `any`: `fan_out` mở N lượt
    // nhưng `forward` không hề hỏi còn ai chưa xong. Đoạn này mới làm `parallel` đúng nghĩa.
    //
    // Chỉ chặn khi người bấm LÀ một trong những người đang giữ. Quản lý quy trình không giữ lượt
    // nào mà bấm chuyển thì vẫn đi — đó là quyền vượt của họ, `can_handle` ở đầu hàm đã gác.
    if cur.as_ref().is_some_and(|c| st(&c["config"], "mode") == "parallel") {
        let cua_minh = db
            .ids("SELECT id FROM wf_visits WHERE job_id = ? AND ended_at IS NULL AND assignee_id = ?", &p![jid, u.id])
            .await?;
        let con_lai = db
            .ids(
                "SELECT id FROM wf_visits WHERE job_id = ? AND ended_at IS NULL AND assignee_id IS NOT NULL AND assignee_id <> ?",
                &p![jid, u.id],
            )
            .await?;
        if !cua_minh.is_empty() {
            if let Some(&tiep) = con_lai.first() {
                let ob = on_behalf_of(db, u, job);
                let note = o.note.as_deref().filter(|x| !x.is_empty());
                if o.data.is_some() {
                    save_data(db, u, &tpl, jid, &mut data).await?;
                }
                db.exec(
                    "UPDATE wf_visits SET ended_at = ?, result = 'forward', note = ?, ended_by = ?, ended_on_behalf_of = ? \
                     WHERE job_id = ? AND assignee_id = ? AND ended_at IS NULL",
                    &p![now_str(), note, u.id, ob, jid, u.id],
                )
                .await?;
                // Phiếu ở NGUYÊN bước, trỏ sang một người còn đang giữ để nằm đúng việc của họ.
                let ke = db.row("SELECT assignee_id FROM wf_visits WHERE id = ?", &p![tiep]).await?.and_then(|r| n(&r, "assignee_id"));
                db.exec("UPDATE wf_jobs SET current_visit_id = ?, assignee_id = ?, updated_at = ? WHERE id = ?", &p![tiep, ke, now_str(), jid]).await?;
                let cname = cur.as_ref().map(|c| s(c, "name")).unwrap_or_default();
                let con = con_lai.len();
                hist(db, jid, Some(u.id), "forward", &format!("xong phần của mình ở bước “{cname}”, còn {con} người chưa xong"), ob).await?;
                return Ok(());
            }
        }
    }
    let creator = n(job, "created_by").unwrap_or(0);
    let auto = resolve_assignee(db, &next, &tpl, creator, &data, Some(jid)).await?.0;
    let assignee = o.assignee_id.or(auto).ok_or_else(|| bad(format!("Cần chọn người xử lý bước “{}”", st(&next, "name"))))?;
    if !db.active_user(assignee).await? {
        return Err(bad("Người xử lý không tồn tại hoặc đã ngừng hoạt động"));
    }
    if o.data.is_some() {
        save_data(db, u, &tpl, jid, &mut data).await?;
    }
    let ob = on_behalf_of(db, u, job);
    let note = o.note.as_deref().filter(|x| !x.is_empty());
    end_visit(db, job, "forward", note, Some(u.id), ob).await?;
    let due = due_for(db, &next, &tpl, &data, Some(jid)).await?;
    start_visit(db, job, &next, assignee, due.as_deref(), true).await?;
    let added: Vec<i64> = add_step_followers(db, jid, &next).await?.into_iter().filter(|x| *x != assignee).collect();
    let (cname, nname) = (cur.as_ref().map(|c| s(c, "name")).unwrap_or_default(), s(&next, "name"));
    let who = db.name_of(Some(assignee)).await?;
    hist(db, jid, Some(u.id), "forward", &format!("chuyển bước “{cname}” → “{nname}”, giao {who} xử lý{}", note.map(|x| format!(": {x}")).unwrap_or_default()), ob).await?;
    let after = db.job_req(jid).await?;
    let due_text = (!st(&after, "step_due_at").is_empty()).then(|| format!("Hạn bước: {}", fmt_due(st(&after, "step_due_at"))));
    notify_assignee(db, &after, assignee, &format!("Phiếu chuyển đến bạn xử lý (bước “{nname}”)"), note.or(due_text.as_deref()), Some(u.id), "workflow.assigned").await?;
    notify_job(db, &after, &added, &format!("Bạn được thêm theo dõi phiếu ở bước “{nname}”"), None, Some(u.id), "workflow").await?;
    notify_principal(db, &after, ob, u, &format!("chuyển bước thay bạn sang “{nname}”"), note).await?;
    queue_event(db, "workflow.stage", &after, Some(u.id), json!({ "from_step": cname, "to_step": nname, "direction": "forward" }));
    auto_jump(db, Some(u.id), jid, true).await
}

/// Các bước được kéo ngược về theo mức cho phép của quy trình.
pub async fn back_targets(db: &mut Db, u: &User, job: &Value, tpl: &Value) -> R<Vec<Value>> {
    let mut prevs = steps_before(db, job).await?;
    let manage = can_manage(u, tpl);
    match st(&tpl["options"], "back_mode") {
        "disabled" => prevs.clear(),
        "manager" if !manage => prevs.clear(),
        "previous" if !manage => prevs.truncate(1),
        _ => {}
    }
    Ok(prevs)
}

pub async fn back(db: &mut Db, u: &User, job: &Value, to: Option<i64>, note: &str) -> R<()> {
    if !can_handle(db, u, job).await? {
        return Err(deny("Chỉ người đang xử lý hoặc quản lý quy trình được trả về"));
    }
    let jid = n(job, "id").unwrap_or(0);
    let tpl = db.tpl_any(n(job, "template_id").unwrap_or(0)).await?;
    let cur = db.step(n(job, "current_step_id")).await?;
    if steps_before(db, job).await?.is_empty() {
        return Err(bad("Phiếu đang ở bước đầu tiên, không thể trả về"));
    }
    let prevs = back_targets(db, u, job, &tpl).await?;
    if prevs.is_empty() {
        let mode = back_modes().get(st(&tpl["options"], "back_mode")).map(text_of).unwrap_or_default().to_lowercase();
        return Err(deny(format!("Quy trình không cho phép kéo ngược phiếu ({mode})")));
    }
    let target = match to {
        Some(t) => prevs.iter().find(|s| n(s, "id") == Some(t)),
        None => prevs.first(),
    }
    .ok_or_else(|| bad("Bước trả về không hợp lệ (chỉ trả về các bước trước, theo mức quy trình cho phép)"))?
    .clone();
    let creator = n(job, "created_by").unwrap_or(0);
    let assignee = match last_handler(db, jid, n(&target, "id").unwrap_or(0)).await? {
        Some(a) => a,
        None => default_assignee(db, &target, creator).await?.unwrap_or(creator),
    };
    let ob = on_behalf_of(db, u, job);
    end_visit(db, job, "back", Some(note), Some(u.id), ob).await?;
    let due = due_for(db, &target, &tpl, &full_data(job), Some(jid)).await?;
    start_visit(db, job, &target, assignee, due.as_deref(), true).await?;
    add_step_followers(db, jid, &target).await?;
    let (cname, tname) = (cur.as_ref().map(|c| s(c, "name")).unwrap_or_default(), s(&target, "name"));
    let who = db.name_of(Some(assignee)).await?;
    hist(db, jid, Some(u.id), "back", &format!("trả về bước “{tname}” (từ “{cname}”), giao {who}: {note}"), ob).await?;
    let after = db.job_req(jid).await?;
    let actor = actor_name(db, u, ob).await?;
    notify_assignee(db, &after, assignee, &format!("{actor} trả phiếu về bước “{tname}”"), Some(note), Some(u.id), "workflow.returned").await?;
    if creator != assignee {
        notify_job(db, &after, &[creator], &format!("Phiếu bị trả về bước “{tname}”"), Some(note), Some(u.id), "workflow.returned").await?;
    }
    notify_principal(db, &after, ob, u, &format!("trả phiếu về bước “{tname}” thay bạn"), Some(note)).await?;
    queue_event(db, "workflow.stage", &after, Some(u.id), json!({ "from_step": cname, "to_step": tname, "direction": "back" }));
    Ok(())
}

pub async fn reassign(db: &mut Db, u: &User, job: &Value, to: i64, note: Option<&str>) -> R<()> {
    if !can_handle(db, u, job).await? {
        return Err(deny("Chỉ người đang xử lý hoặc quản lý quy trình được giao lại"));
    }
    if !db.active_user(to).await? {
        return Err(bad("Người xử lý không tồn tại hoặc đã ngừng hoạt động"));
    }
    let old = n(job, "assignee_id");
    if old == Some(to) {
        return Err(bad("Người này đang xử lý phiếu"));
    }
    let jid = n(job, "id").unwrap_or(0);
    let cur = db.step(n(job, "current_step_id")).await?.ok_or_else(|| bad("Bước hiện tại không còn tồn tại"))?;
    let ob = on_behalf_of(db, u, job);
    let note = note.filter(|x| !x.is_empty());
    end_visit(db, job, "reassign", note, Some(u.id), ob).await?;
    let due = job.get("step_due_at").and_then(Value::as_str);
    start_visit(db, job, &cur, to, due, false).await?;
    let (from, tn) = (db.name_of(old).await?, db.name_of(Some(to)).await?);
    hist(db, jid, Some(u.id), "reassign", &format!("giao lại bước “{}”: {from} → {tn}{}", st(&cur, "name"), note.map(|x| format!(" ({x})")).unwrap_or_default()), ob).await?;
    let after = db.job_req(jid).await?;
    let actor = actor_name(db, u, ob).await?;
    notify_assignee(db, &after, to, &format!("{actor} giao bạn xử lý phiếu (bước “{}”)", st(&cur, "name")), note, Some(u.id), "workflow.assigned").await?;
    if let Some(old) = old.filter(|x| *x != u.id) {
        let msg = match ob {
            Some(_) => format!("{} (được bạn ủy quyền) đã giao phiếu cho {tn} xử lý", db.name_of(Some(u.id)).await?),
            None => "Phiếu đã được giao cho người khác xử lý".into(),
        };
        notify_job(db, &after, &[old], &msg, note, Some(u.id), "workflow").await?;
    }
    queue_event(db, "workflow.updated", &after, Some(u.id), json!({ "change": "reassign" }));
    Ok(())
}

pub async fn complete(db: &mut Db, u: &User, job: &Value, o: Step) -> R<()> {
    if !can_handle(db, u, job).await? {
        return Err(deny("Chỉ người đang xử lý hoặc quản lý quy trình được hoàn thành phiếu"));
    }
    if !can_complete_at(db, job).await? {
        return Err(bad("Chỉ hoàn thành được ở bước kết thúc của quy trình"));
    }
    let jid = n(job, "id").unwrap_or(0);
    let ob = on_behalf_of(db, u, job);
    let tpl = db.tpl_any(n(job, "template_id").unwrap_or(0)).await?;
    let cur = db.step(n(job, "current_step_id")).await?;
    require_signature(db, u, job, cur.as_ref()).await?;
    let mut data = merge_input(db, u, &tpl, job, o.data.as_ref(), cur.as_ref(), None).await?;
    let miss = missing_for_leave(db, &tpl, &data, cur.as_ref(), None).await?;
    if !miss.is_empty() {
        return Err(missing_err(miss, "hoàn thành phiếu"));
    }
    require_checklist(db, job, cur.as_ref()).await?;
    if o.data.is_some() {
        save_data(db, u, &tpl, jid, &mut data).await?;
    }
    let note = o.note.as_deref().filter(|x| !x.is_empty());
    let t = now_str();
    end_visit(db, job, "complete", note, Some(u.id), ob).await?;
    db.exec("UPDATE wf_jobs SET status = 'done', completed_at = ?, step_due_at = NULL, updated_at = ? WHERE id = ?", &p![t, t, jid]).await?;
    let cname = cur.as_ref().map(|c| s(c, "name")).unwrap_or_default();
    hist(db, jid, Some(u.id), "complete", &format!("hoàn thành phiếu tại bước “{cname}”{}", note.map(|x| format!(": {x}")).unwrap_or_default()), ob).await?;
    let after = db.job_req(jid).await?;
    let mut to = vec![n(job, "created_by").unwrap_or(0)];
    to.extend(db.followers(jid).await?);
    let actor = actor_name(db, u, ob).await?;
    notify_job(db, &after, &to, &format!("{actor} đã hoàn thành phiếu"), note, Some(u.id), "workflow.done").await?;
    notify_principal(db, &after, ob, u, "hoàn thành phiếu thay bạn", note).await?;
    queue_event(db, "workflow.done", &after, Some(u.id), json!({ "step_name": cname }));
    Ok(())
}

pub async fn cancel(db: &mut Db, u: &User, job: &Value, reason: &str) -> R<()> {
    if st(job, "status") != "active" {
        return Err(bad("Phiếu không còn đang xử lý"));
    }
    if n(job, "created_by") != Some(u.id) && !can_manage_job(db, u, job).await? {
        return Err(deny("Chỉ người tạo phiếu hoặc quản lý quy trình được hủy phiếu"));
    }
    let jid = n(job, "id").unwrap_or(0);
    let t = now_str();
    end_visit(db, job, "cancel", Some(reason), Some(u.id), None).await?;
    db.exec("UPDATE wf_jobs SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, step_due_at = NULL, updated_at = ? WHERE id = ?", &p![t, reason, t, jid]).await?;
    hist(db, jid, Some(u.id), "cancel", &format!("hủy phiếu: {reason}"), None).await?;
    let after = db.job_req(jid).await?;
    let mut to = vec![n(job, "created_by").unwrap_or(0), n(job, "assignee_id").unwrap_or(0)];
    to.extend(db.followers(jid).await?);
    let me = db.name_of(Some(u.id)).await?;
    notify_job(db, &after, &to, &format!("{me} đã hủy phiếu"), Some(reason), Some(u.id), "workflow.cancelled").await?;
    queue_event(db, "workflow.updated", &after, Some(u.id), json!({ "change": "cancel" }));
    Ok(())
}

pub async fn fail(db: &mut Db, u: &User, job: &Value, reason: &str, note: &str) -> R<()> {
    if !can_handle(db, u, job).await? {
        return Err(deny("Chỉ người đang xử lý hoặc quản lý quy trình được đánh dấu thất bại"));
    }
    let tpl = db.tpl_any(n(job, "template_id").unwrap_or(0)).await?;
    let (reason, note) = (reason.trim(), note.trim());
    if reason.is_empty() {
        return Err(bad("Cần chọn lý do thất bại"));
    }
    let reasons = list(&tpl, "fail_reasons");
    if !reasons.is_empty() && !reasons.iter().any(|r| r.as_str() == Some(reason)) && reason != OTHER_REASON {
        return Err(bad("Lý do thất bại không có trong danh sách cấu hình của quy trình"));
    }
    if reason == OTHER_REASON && note.is_empty() {
        return Err(bad("Lý do “Khác”: cần ghi rõ nội dung"));
    }
    let jid = n(job, "id").unwrap_or(0);
    let cur = db.step(n(job, "current_step_id")).await?;
    let t = now_str();
    let ob = on_behalf_of(db, u, job);
    let full = if note.is_empty() { reason.to_string() } else { format!("{reason}: {note}") };
    end_visit(db, job, "fail", Some(&full), Some(u.id), ob).await?;
    db.exec(
        "UPDATE wf_jobs SET status = 'failed', failed_at = ?, failed_by = ?, fail_reason = ?, fail_note = ?, step_due_at = NULL, updated_at = ? WHERE id = ?",
        &p![t, u.id, reason.chars().take(300).collect::<String>(), (!note.is_empty()).then(|| note.chars().take(4000).collect::<String>()), t, jid],
    )
    .await?;
    let cname = cur.as_ref().map(|c| s(c, "name")).unwrap_or_default();
    hist(db, jid, Some(u.id), "fail", &format!("đánh dấu THẤT BẠI tại bước “{cname}” — lý do: {reason}{}", if note.is_empty() { String::new() } else { format!(" ({note})") }), ob).await?;
    let after = db.job_req(jid).await?;
    let mut to = vec![n(job, "created_by").unwrap_or(0), n(job, "assignee_id").unwrap_or(0)];
    to.extend(db.followers(jid).await?);
    let actor = actor_name(db, u, ob).await?;
    notify_job(db, &after, &to, &format!("{actor} đánh dấu phiếu thất bại"), Some(&full), Some(u.id), "workflow.failed").await?;
    queue_event(db, "workflow.failed", &after, Some(u.id), json!({ "step_name": cname, "reason": reason.chars().take(300).collect::<String>() }));
    Ok(())
}

/// Mở lại: thất bại → quản lý / người đánh dấu / người tạo; hoàn thành, đã hủy → quản lý quy trình.
pub async fn can_reopen(db: &mut Db, u: &User, job: &Value) -> R<bool> {
    if st(job, "status") == "active" {
        return Ok(false);
    }
    Ok(can_manage_job(db, u, job).await? || (st(job, "status") == "failed" && (n(job, "failed_by") == Some(u.id) || n(job, "created_by") == Some(u.id))))
}

pub async fn reopen(db: &mut Db, u: &User, job: &Value, chosen: Option<i64>, note: Option<&str>) -> R<()> {
    let status = s(job, "status");
    if status == "active" {
        return Err(bad("Phiếu đang xử lý"));
    }
    if !can_reopen(db, u, job).await? {
        return Err(deny(if status == "failed" { "Chỉ quản lý quy trình, người tạo phiếu hoặc người đánh dấu thất bại được mở lại" } else { "Chỉ quản lý quy trình được mở lại phiếu đã kết thúc" }));
    }
    let jid = n(job, "id").unwrap_or(0);
    let tpl = db.tpl_any(n(job, "template_id").unwrap_or(0)).await?;
    let mut step = db.step(n(job, "current_step_id")).await?.filter(|s| !truthy(s.get("deleted_at")));
    if step.is_none() {
        let steps = db.steps_of(n(&tpl, "id").unwrap_or(0)).await?;
        step = start_step(&tpl, &steps).cloned();
    }
    let step = step.ok_or_else(|| bad("Quy trình không còn bước nào để mở lại phiếu"))?;
    let creator = n(job, "created_by").unwrap_or(0);
    let assignee = match chosen {
        Some(x) if db.active_user(x).await? => x,
        _ => match last_handler(db, jid, n(&step, "id").unwrap_or(0)).await? {
            Some(a) => a,
            None => default_assignee(db, &step, creator).await?.unwrap_or(creator),
        },
    };
    db.exec(
        "UPDATE wf_jobs SET status = 'active', failed_at = NULL, failed_by = NULL, fail_reason = NULL, fail_note = NULL, completed_at = NULL, cancelled_at = NULL, cancel_reason = NULL, reopened_at = ?, updated_at = ?, archived_at = NULL, archived_by = NULL WHERE id = ?",
        &p![now_str(), now_str(), jid],
    )
    .await?;
    let j2 = db.job_req(jid).await?;
    let due = due_for(db, &step, &tpl, &full_data(&j2), Some(jid)).await?;
    start_visit(db, &j2, &step, assignee, due.as_deref(), true).await?;
    let from = job_statuses().get(&status).map(text_of).unwrap_or_default();
    let note = note.filter(|x| !x.is_empty());
    let who = db.name_of(Some(assignee)).await?;
    hist(db, jid, Some(u.id), "reopen", &format!("mở lại phiếu ({from}) tại bước “{}”, giao {who} xử lý{}", st(&step, "name"), note.map(|x| format!(": {x}")).unwrap_or_default()), None).await?;
    let after = db.job_req(jid).await?;
    let me = db.name_of(Some(u.id)).await?;
    if creator != assignee {
        notify_job(db, &after, &[creator], &format!("{me} đã mở lại phiếu"), note, Some(u.id), "workflow.assigned").await?;
    }
    notify_assignee(db, &after, assignee, &format!("{me} đã mở lại phiếu"), note, Some(u.id), "workflow.assigned").await?;
    queue_event(db, "workflow.updated", &after, Some(u.id), json!({ "change": "reopen" }));
    Ok(())
}

pub async fn can_transfer(db: &mut Db, u: &User, job: &Value, tpl: &Value) -> R<bool> {
    Ok(st(job, "status") != "cancelled" && !list(tpl, "forwards").is_empty() && (is_handler(db, u, job) || n(job, "created_by") == Some(u.id) || can_manage(u, tpl)))
}
/// Chuyển tiếp: tạo phiếu ở quy trình đích, sao chép trường cùng mã/tên, liên kết hai chiều.
pub async fn transfer(db: &mut Db, u: &User, job: &Value, tid: i64, title: Option<&str>, note: Option<&str>, chosen: Option<i64>) -> R<(i64, Vec<String>)> {
    let tpl = db.tpl_any(n(job, "template_id").unwrap_or(0)).await?;
    if st(job, "status") == "cancelled" {
        return Err(bad("Phiếu đã hủy, không chuyển tiếp được"));
    }
    if !can_transfer(db, u, job, &tpl).await? {
        return Err(deny("Chỉ người tạo, người đang xử lý hoặc quản lý quy trình được chuyển tiếp phiếu"));
    }
    if !ids_of(&tpl["forwards"]).contains(&tid) {
        return Err(bad("Quy trình này không được cấu hình chuyển tiếp sang quy trình đã chọn"));
    }
    let target = db.tpl(tid).await?.filter(|t| truthy(t.get("is_active"))).ok_or_else(|| bad("Quy trình đích không tồn tại hoặc đã ngừng sử dụng"))?;
    // Trường bảo mật chỉ sao chép khi người chuyển tiếp được xem.
    let (src, _) = visible_data(db, u, job, &tpl).await?;
    let names: HashMap<i64, String> = db.rows("SELECT id, full_name FROM users", &[]).await?.iter().map(|r| (n(r, "id").unwrap_or(0), s(r, "full_name"))).collect();
    let name = |id: i64| names.get(&id).cloned().unwrap_or_else(|| format!("#{id}"));
    let mut data = Map::new();
    let mut copied = vec![];
    let mut files: Vec<(String, Vec<i64>)> = vec![];
    for dst in list(&target, "fields") {
        if st(dst, "type") == "title" {
            continue;
        }
        let Some(sf) = fields::find_source(list(&tpl, "fields"), dst) else { continue };
        let v = src.get(st(sf, "key")).cloned().unwrap_or(Value::Null);
        if st(dst, "type") == "file" && st(sf, "type") == "file" {
            let ids = alive_files(db, &ids_of(&v)).await?;
            if !ids.is_empty() {
                files.push((s(dst, "key"), ids));
                copied.push(s(dst, "label"));
            }
            continue;
        }
        let Some(cv) = fields::copy_value(sf, dst, &v, &name) else { continue };
        // Giá trị không hợp lệ ở quy trình đích thì bỏ qua.
        if let Ok(x) = fields::clean_value(db, dst, &cv, true).await {
            data.insert(s(dst, "key"), x);
            copied.push(s(dst, "label"));
        }
    }
    let code = s(job, "code");
    let cno = st(job, "counter_no");
    let desc = format!(
        "Chuyển tiếp từ phiếu {code}{} — {}{}",
        if cno.is_empty() { String::new() } else { format!(" (số {cno})") },
        st(&tpl, "name"),
        note.map(|x| format!("\n{x}")).unwrap_or_default()
    );
    let title: String = title.map(str::trim).filter(|x| !x.is_empty()).unwrap_or(st(job, "title")).chars().take(500).collect();
    let new_id = create(db, u, &target, NewJob { title: &title, description: Some(&desc), data, urgent: truthy(job.get("urgent")), followers: vec![], assignee_id: chosen, start_step_id: None, owner_id: None, silent: false }).await?;
    if !files.is_empty() {
        let mut d2 = full_data(&db.job_req(new_id).await?);
        for (k, ids) in files {
            let mut dup = vec![];
            for id in ids {
                let nid = db
                    .exec("INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) SELECT original_name, stored_path, mime, size, sha256, uploaded_by, 'workflow_job', ?, ? FROM files WHERE id = ?", &p![new_id, now_str(), id])
                    .await?;
                dup.push(nid);
            }
            d2.insert(k, json!(dup));
        }
        store_data(db, &target, new_id, &mut d2).await?;
    }
    let jid = n(job, "id").unwrap_or(0);
    db.exec("INSERT INTO wf_links (from_job_id, to_job_id, kind, note, created_by, created_at) VALUES (?, ?, 'forward', ?, ?, ?)", &p![jid, new_id, note, u.id, now_str()]).await?;
    let nj = db.job_req(new_id).await?;
    let what = if copied.is_empty() { String::new() } else { format!("; sao chép: {}", copied.join(", ")) };
    hist(db, jid, Some(u.id), "transfer", &format!("chuyển tiếp sang quy trình “{}” → phiếu {}{what}", st(&target, "name"), st(&nj, "code")), None).await?;
    hist(db, new_id, Some(u.id), "transfer", &format!("được chuyển tiếp từ phiếu {code} ({})", st(&tpl, "name")), None).await?;
    db.exec("UPDATE wf_jobs SET updated_at = ? WHERE id = ?", &p![now_str(), jid]).await?;
    Ok((new_id, copied))
}

pub async fn links_of(db: &mut Db, u: &User, jid: i64) -> R<Vec<Value>> {
    let rows = db.rows("SELECT l.*, CASE WHEN l.from_job_id = ? THEN 'to' ELSE 'from' END AS direction FROM wf_links l WHERE l.from_job_id = ? OR l.to_job_id = ? ORDER BY l.id", &p![jid, jid, jid]).await?;
    let mut out = vec![];
    for l in rows {
        let other = if st(&l, "direction") == "to" { n(&l, "to_job_id") } else { n(&l, "from_job_id") };
        let Some(o) = db.row("SELECT j.*, t.name AS template_name FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id WHERE j.id = ? AND j.deleted_at IS NULL", &p![other]).await? else { continue };
        let job = if can_view(db, u, &o).await? {
            json!({ "id": o["id"], "code": o["code"], "counter_no": o["counter_no"], "title": o["title"], "status": o["status"], "template_name": o["template_name"] })
        } else {
            json!({ "id": o["id"], "code": o["code"], "hidden": true, "template_name": o["template_name"] })
        };
        let by = db.name_of(n(&l, "created_by")).await?;
        out.push(json!({ "id": l["id"], "direction": l["direction"], "kind": l["kind"], "note": l["note"], "created_at": l["created_at"], "created_by_name": by, "job": job }));
    }
    Ok(out)
}

/// Tự lưu trữ phiếu đã kết thúc quá `days` ngày của một quy trình.
pub async fn auto_archive(db: &mut Db, uid: Option<i64>, tid: i64, days: i64, ly_do: Option<&str>) -> R<i64> {
    let cutoff = format!("{} {}", add_days(&today_str(), -days), &now_str()[11..]);
    let ids = db.ids("SELECT id FROM wf_jobs WHERE template_id = ? AND deleted_at IS NULL AND archived_at IS NULL AND status IN ('done','failed','cancelled') AND COALESCE(completed_at, failed_at, cancelled_at, updated_at) < ?", &p![tid, cutoff]).await?;
    for id in &ids {
        db.exec("UPDATE wf_jobs SET archived_at = ?, archived_by = ?, archive_reason = ? WHERE id = ?", &p![now_str(), uid, ly_do, id]).await?;
        let vi = match ly_do {
            Some(r) if !r.trim().is_empty() => format!("tự động lưu trữ sau {days} ngày kết thúc — {}", r.trim()),
            _ => format!("tự động lưu trữ sau {days} ngày kết thúc"),
        };
        hist(db, *id, uid, "archive", &vi, None).await?;
    }
    Ok(ids.len() as i64)
}

#[cfg(test)]
mod delegation_tests {
    use super::*;

    #[test]
    fn delegate_cannot_act_on_own_job() {
        let job = json!({"assignee_id": 2, "status": "active", "created_by": 3});
        assert_eq!(delegated_from(&[2], 1, &job), Some(2));
        assert_eq!(delegated_from(&[2], 3, &job), None);
        assert_eq!(delegated_from(&[], 1, &job), None);
    }
}
