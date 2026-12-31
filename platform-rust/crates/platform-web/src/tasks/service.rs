//! Nghiệp vụ + kiểm quyền phân hệ Công việc (port `makeService` + `ext-service.js`).
//! Kiểm quyền 2 lớp: per-request (`cx.require`) và per-object (`can_view`/`can_manage`/…).

use super::cx::{bad, flag, forbidden, ids_of, int, marks, not_found, oi, os, st, truthy, Cx, R};
use super::dates;
use super::{PERM_CREATE, PERM_VIEW_ALL};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet, VecDeque};

pub const STATUS: &[&str] = &["todo", "doing", "review", "done", "cancelled"];
pub const PRIORITIES: &[&str] = &["low", "normal", "high", "urgent"];
pub const DEP_TYPES: &[&str] = &["FS", "SS", "FF", "SF"];
pub const LABEL_TONES: &[&str] = &["blue", "green", "orange", "red", "violet", "cyan", "gray"];
pub const FIELD_TYPES: &[&str] =
    &["text", "textarea", "int", "decimal", "money", "date", "datetime", "select", "multiselect", "checkbox", "user", "file", "heading"];
pub const CHOICE_TYPES: &[&str] = &["select", "multiselect", "checkbox"];

pub fn field_type_text(t: &str) -> &'static str {
    match t {
        "text" => "Văn bản ngắn",
        "textarea" => "Văn bản dài",
        "int" => "Số nguyên",
        "decimal" => "Số thập phân",
        "money" => "Tiền (đồng)",
        "date" => "Ngày",
        "datetime" => "Ngày giờ",
        "select" => "Chọn một",
        "multiselect" => "Chọn nhiều",
        "checkbox" => "Ô đánh dấu",
        "user" => "Người dùng",
        "file" => "Tệp",
        _ => "Tiêu đề nhóm",
    }
}
pub fn status_text(s: &str) -> &'static str {
    match s {
        "todo" => "Chưa thực hiện",
        "doing" => "Đang thực hiện",
        "review" => "Chờ duyệt kết quả",
        "done" => "Hoàn thành",
        "cancelled" => "Đã hủy",
        _ => "",
    }
}
pub fn priority_text(s: &str) -> &'static str {
    match s {
        "low" => "Thấp",
        "normal" => "Bình thường",
        "high" => "Cao",
        "urgent" => "Khẩn",
        _ => "",
    }
}
pub fn is_open(s: &str) -> bool {
    matches!(s, "todo" | "doing" | "review")
}
pub fn is_active_work(s: &str) -> bool {
    matches!(s, "todo" | "doing")
}
fn started(s: &str) -> bool {
    matches!(s, "doing" | "review" | "done")
}

/// Chuẩn hóa hạn: chỉ có ngày → 17:00 cùng ngày. `Null`/rỗng → `None`.
pub fn norm_due(v: &Value) -> R<Option<String>> {
    let s = match v.as_str() {
        None if v.is_null() => return Ok(None),
        Some("") => return Ok(None),
        Some(s) => s.trim().replace('T', " "),
        None => return Err(bad("Hạn hoàn thành không hợp lệ")),
    };
    let full = super::input::norm_date_time(&s).ok_or_else(|| bad("Hạn hoàn thành không hợp lệ"))?;
    Ok(Some(if full.len() == 10 { format!("{full} 17:00:00") } else { full }))
}

/// Giá trị trường tùy chỉnh đã lưu (chuỗi) → giá trị trả về giao diện.
pub fn parse_field_value(f: &Value, s: &str) -> Value {
    match st(f, "type") {
        "int" | "decimal" | "money" => match s.parse::<i64>() {
            Ok(n) => json!(n),
            Err(_) => json!(s.parse::<f64>().unwrap_or(0.0)),
        },
        "checkbox" => json!(s == "1"),
        "user" => json!(s.parse::<i64>().unwrap_or(0)),
        "multiselect" | "file" => serde_json::from_str(s).unwrap_or_else(|_| json!([])),
        _ => json!(s),
    }
}
pub fn str_list(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a| a.iter().map(|x| x.as_str().map(str::to_string).unwrap_or_else(|| x.to_string())).collect())
        .unwrap_or_default()
}

/// Trường đang hiển thị theo điều kiện. `values`: id trường → chuỗi lưu.
pub fn visible_set(fields: &[Value], values: &HashMap<i64, Option<String>>) -> HashSet<i64> {
    fn vis(f: &Value, fields: &[Value], values: &HashMap<i64, Option<String>>, depth: u8) -> bool {
        let Some(pid) = oi(f, "cond_field_id").filter(|x| *x > 0) else { return true };
        let Some(parent) = fields.iter().find(|x| int(x, "id") == pid) else { return true };
        if depth >= 20 {
            return true;
        }
        let pv = values.get(&pid).cloned().flatten();
        let cur: Vec<String> = match st(parent, "type") {
            "multiselect" => pv.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default(),
            "checkbox" => vec![if pv.as_deref() == Some("1") { "1" } else { "0" }.to_string()],
            _ => pv.into_iter().collect(),
        };
        vis(parent, fields, values, depth + 1) && str_list(&f["cond_values"]).iter().any(|c| cur.contains(c))
    }
    fields.iter().filter(|f| vis(f, fields, values, 0)).map(|f| int(f, "id")).collect()
}

impl Cx {
    pub fn code_of(&self, id: i64) -> String {
        format!("{}-{id:06}", self.prefix)
    }
    /// "CV-000123", "cv123", "#123" → id.
    pub fn parse_code(&self, q: &str) -> Option<i64> {
        let q = q.trim();
        let digits = |s: &str| (!s.is_empty() && s.len() <= 9 && s.bytes().all(|b| b.is_ascii_digit())).then(|| s.parse().ok()).flatten();
        if let Some(rest) = q.strip_prefix('#') {
            return digits(rest.trim_start());
        }
        let n = q.len().checked_sub(q.trim_start_matches(|c: char| c.is_ascii_alphabetic()).len())?;
        let (head, rest) = q.split_at(n);
        if head.is_empty() || !head.eq_ignore_ascii_case(&self.prefix) {
            return None;
        }
        let rest = rest.trim_start();
        let rest = rest.strip_prefix('-').unwrap_or(rest).trim_start();
        digits(rest)
    }

    // ── đọc cơ bản ──────────────────────────────────────────────────────────
    pub async fn task(&mut self, id: i64) -> R<Value> {
        self.one("SELECT * FROM tasks WHERE id = ? AND deleted_at IS NULL", json!([id])).await
    }
    pub async fn project(&mut self, id: i64) -> R<Value> {
        self.one("SELECT * FROM task_projects WHERE id = ? AND deleted_at IS NULL", json!([id])).await
    }
    pub async fn project_role(&mut self, pid: i64, uid: i64) -> R<Option<String>> {
        Ok(self.value("SELECT role FROM task_project_members WHERE project_id = ? AND user_id = ?", json!([pid, uid])).await?.as_str().map(str::to_string))
    }
    pub async fn participants(&mut self, task: i64, role: &str) -> R<Vec<i64>> {
        self.int_col("SELECT user_id FROM task_participants WHERE task_id = ? AND role = ?", json!([task, role])).await
    }
    pub async fn dept_of(&mut self, uid: i64) -> R<Value> {
        self.value("SELECT department_id FROM users WHERE id = ?", json!([uid])).await
    }
    pub async fn name_of(&mut self, uid: i64) -> R<String> {
        Ok(self.value("SELECT full_name FROM users WHERE id = ?", json!([uid])).await?.as_str().unwrap_or("").to_string())
    }
    pub async fn watchers(&mut self, id: i64) -> R<Vec<i64>> {
        let t = self.task(id).await?;
        if t.is_null() {
            return Ok(vec![]);
        }
        let mut v = vec![int(&t, "assigner_id"), int(&t, "assignee_id")];
        v.extend(self.int_col("SELECT user_id FROM task_participants WHERE task_id = ?", json!([id])).await?);
        Ok(v)
    }
    pub async fn hist(&mut self, task: i64, action: &str, text: &str) -> R<()> {
        let a = json!([task, self.user.id, action, text, self.now]);
        self.run("INSERT INTO task_history (task_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)", a).await?;
        Ok(())
    }
    pub async fn proj_hist(&mut self, project: i64, action: &str, text: &str) -> R<()> {
        let text: String = text.chars().take(1000).collect();
        let a = json!([project, self.user.id, action, text, self.now]);
        self.run("INSERT INTO task_project_history (project_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)", a).await?;
        Ok(())
    }
    pub async fn set_participants(&mut self, task: i64, role: &str, ids: &[i64]) -> R<()> {
        self.run("DELETE FROM task_participants WHERE task_id = ? AND role = ?", json!([task, role])).await?;
        for uid in ids.iter().copied().filter(|x| *x > 0).collect::<HashSet<_>>() {
            self.run("INSERT OR IGNORE INTO task_participants (task_id, user_id, role) VALUES (?, ?, ?)", json!([task, uid, role])).await?;
        }
        Ok(())
    }

    // ── quyền per-object ────────────────────────────────────────────────────
    pub async fn can_view_project(&mut self, p: &Value) -> R<bool> {
        if p.is_null() {
            return Ok(false);
        }
        let me = Some(self.user.id);
        if self.user.can(PERM_VIEW_ALL) || st(p, "visibility") == "public" || oi(p, "owner_id") == me || oi(p, "created_by") == me {
            return Ok(true);
        }
        if self.project_role(int(p, "id"), self.user.id).await?.is_some() {
            return Ok(true);
        }
        let dept = oi(p, "department_id");
        if dept.is_some_and(|d| self.user.managed_dept_ids.contains(&d)) {
            return Ok(true);
        }
        Ok(st(p, "visibility") == "department" && dept.is_some() && dept == self.user.department_id)
    }
    pub async fn can_manage_project(&mut self, p: &Value) -> R<bool> {
        if p.is_null() {
            return Ok(false);
        }
        let me = Some(self.user.id);
        Ok(self.user.is_admin
            || oi(p, "owner_id") == me
            || oi(p, "created_by") == me
            || self.project_role(int(p, "id"), self.user.id).await?.as_deref() == Some("manager"))
    }
    pub async fn is_project_member(&mut self, p: &Value) -> R<bool> {
        Ok(self.can_manage_project(p).await? || self.project_role(int(p, "id"), self.user.id).await?.is_some())
    }
    pub async fn can_view(&mut self, t: &Value) -> R<bool> {
        if t.is_null() {
            return Ok(false);
        }
        let me = self.user.id;
        if self.user.can(PERM_VIEW_ALL) || ["assigner_id", "assignee_id", "created_by"].iter().any(|k| oi(t, k) == Some(me)) {
            return Ok(true);
        }
        if self.exists("SELECT 1 FROM task_participants WHERE task_id = ? AND user_id = ?", json!([int(t, "id"), me])).await? {
            return Ok(true);
        }
        if let Some(pid) = oi(t, "project_id") {
            let p = self.project(pid).await?;
            if self.can_view_project(&p).await? {
                return Ok(true);
            }
        }
        if oi(t, "department_id").is_some_and(|d| self.user.managed_dept_ids.contains(&d)) {
            return Ok(true);
        }
        if let Some(pp) = oi(t, "parent_id") {
            let parent = self.task(pp).await?;
            if oi(&parent, "assignee_id") == Some(me) || oi(&parent, "assigner_id") == Some(me) {
                return Ok(true);
            }
        }
        match oi(t, "assignee_id") {
            Some(a) => self.exists("SELECT 1 FROM users WHERE id = ? AND manager_id = ?", json!([a, me])).await,
            None => Ok(false),
        }
    }
    /// Sửa nội dung, đổi người chủ trì, duyệt kết quả, xóa.
    pub async fn can_manage(&mut self, t: &Value) -> R<bool> {
        if t.is_null() {
            return Ok(false);
        }
        let me = Some(self.user.id);
        if self.user.is_admin || oi(t, "assigner_id") == me || oi(t, "created_by") == me {
            return Ok(true);
        }
        if let Some(pid) = oi(t, "project_id") {
            let p = self.project(pid).await?;
            if self.can_manage_project(&p).await? {
                return Ok(true);
            }
        }
        if let Some(pp) = oi(t, "parent_id") {
            let parent = self.task(pp).await?;
            if oi(&parent, "assignee_id") == me {
                return Ok(true);
            }
        }
        Ok(false)
    }
    pub async fn can_work(&mut self, t: &Value) -> R<bool> {
        Ok(!t.is_null() && (oi(t, "assignee_id") == Some(self.user.id) || self.can_manage(t).await?))
    }
    pub async fn is_collaborator(&mut self, t: &Value) -> R<bool> {
        let a = json!([int(t, "id"), self.user.id]);
        self.exists("SELECT 1 FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'", a).await
    }
    pub async fn can_take_part(&mut self, t: &Value) -> R<bool> {
        Ok(self.can_work(t).await? || self.is_collaborator(t).await?)
    }
    /// Đã hoàn thành trong dự án bật "khóa kết quả" → chỉ quản lý dự án được đổi.
    pub async fn locked_for(&mut self, t: &Value) -> R<bool> {
        if st(t, "status") != "done" {
            return Ok(false);
        }
        let Some(pid) = oi(t, "project_id") else { return Ok(false) };
        let p = self.project(pid).await?;
        Ok(flag(&p, "lock_result") && !self.can_manage_project(&p).await?)
    }
    /// Công việc + kiểm quyền xem (404 nếu không có, 403 nếu không được xem).
    pub async fn load_task(&mut self, id: i64) -> R<Value> {
        let t = self.task(id).await?;
        if t.is_null() {
            return Err(not_found("Không tìm thấy công việc"));
        }
        if !self.can_view(&t).await? {
            return Err(forbidden("Bạn không có quyền xem công việc này"));
        }
        Ok(t)
    }
    /// Phạm vi hiển thị (bí danh `t`). Chỉ ghép số nguyên lấy từ phiên đã xác thực.
    pub fn visible_where(&self) -> String {
        if self.user.can(PERM_VIEW_ALL) {
            return "1=1".into();
        }
        let uid = self.user.id;
        let dept = self.user.department_id.unwrap_or(-1);
        let mut w = format!(
            "(t.assigner_id = {uid} OR t.assignee_id = {uid} OR t.created_by = {uid} \
             OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = {uid}) \
             OR (t.project_id IS NOT NULL AND (EXISTS (SELECT 1 FROM task_project_members m WHERE m.project_id = t.project_id AND m.user_id = {uid}) \
                  OR EXISTS (SELECT 1 FROM task_projects pp WHERE pp.id = t.project_id AND (pp.visibility = 'public' OR pp.owner_id = {uid} OR pp.created_by = {uid} \
                             OR (pp.visibility = 'department' AND pp.department_id = {dept}))))) \
             OR t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = {uid})"
        );
        if !self.user.managed_dept_ids.is_empty() {
            let d = self.user.managed_dept_ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
            w.push_str(&format!(" OR t.department_id IN ({d}) OR t.project_id IN (SELECT px.id FROM task_projects px WHERE px.department_id IN ({d}))"));
        }
        w.push(')');
        w
    }

    // ── cấu hình ────────────────────────────────────────────────────────────
    pub async fn config(&mut self) -> R<Value> {
        let num = |v: Value| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok()));
        let hours = num(self.setting("tasks.hours_per_day").await?).filter(|h| *h > 0.0).unwrap_or(8.0);
        let spi = num(self.setting("tasks.spi_warn").await?).filter(|s| *s > 0.0 && *s <= 1.0).unwrap_or(0.9);
        let due = truthy(&self.setting("tasks.require_due").await?);
        let desc = truthy(&self.setting("tasks.require_description").await?);
        let hours = if hours.fract() == 0.0 { json!(hours as i64) } else { json!(hours) };
        // Thang điểm chấm chất lượng: 0 = tắt (chỉ Đạt / Không đạt như trước).
        let scale = num(self.setting("tasks.quality_scale").await?).filter(|x| *x >= 2.0 && *x <= 100.0).unwrap_or(0.0) as i64;
        let pass = num(self.setting("tasks.quality_pass").await?).unwrap_or(0.0) as i64;
        let pass = if scale > 0 { pass.clamp(0, scale) } else { 0 };
        Ok(json!({ "code_prefix": self.prefix, "require_due": due, "require_description": desc, "hours_per_day": hours, "spi_warn": spi,
            "quality_scale": scale, "quality_pass": pass }))
    }
    /// Bắt buộc hạn / mô tả theo cấu hình chung và theo dự án.
    pub async fn check_required(&mut self, due: bool, description: &str, project: Option<i64>) -> R<()> {
        let cfg = self.config().await?;
        let p = match project {
            Some(id) => self.project(id).await?,
            None => Value::Null,
        };
        if (flag(&cfg, "require_due") || flag(&p, "require_due")) && !due {
            return Err(bad("Cần nhập hạn hoàn thành (theo quy định của dự án/cơ quan)"));
        }
        if (flag(&cfg, "require_description") || flag(&p, "require_description")) && description.trim().is_empty() {
            return Err(bad("Cần nhập mô tả, yêu cầu công việc (theo quy định của dự án/cơ quan)"));
        }
        Ok(())
    }

    // ── nhãn ────────────────────────────────────────────────────────────────
    pub async fn labels(&mut self) -> R<Vec<Value>> {
        self.all("SELECT id, name, tone, description, created_by FROM task_labels WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE", json!([])).await
    }
    pub async fn label_ids_of(&mut self, task: i64) -> R<Vec<i64>> {
        self.int_col("SELECT label_id FROM task_label_links WHERE task_id = ? ORDER BY label_id", json!([task])).await
    }
    pub async fn set_labels(&mut self, task: i64, ids: &[i64]) -> R<Vec<i64>> {
        let valid: HashSet<i64> = self.int_col("SELECT id FROM task_labels WHERE deleted_at IS NULL", json!([])).await?.into_iter().collect();
        let mut want: Vec<i64> = vec![];
        for id in ids {
            if valid.contains(id) && !want.contains(id) {
                want.push(*id);
            }
        }
        self.run("DELETE FROM task_label_links WHERE task_id = ?", json!([task])).await?;
        for id in &want {
            self.run("INSERT OR IGNORE INTO task_label_links (task_id, label_id) VALUES (?, ?)", json!([task, id])).await?;
        }
        Ok(want)
    }

    // ── trường tùy chỉnh ────────────────────────────────────────────────────
    fn field_row(mut f: Value) -> Value {
        for k in ["options", "cond_values"] {
            let v: Value = f[k].as_str().and_then(|s| serde_json::from_str(s).ok()).unwrap_or_else(|| json!([]));
            f[k] = v;
        }
        for k in ["required", "show_in_list"] {
            let v = flag(&f, k);
            f[k] = json!(v);
        }
        f
    }
    pub async fn field(&mut self, id: i64) -> R<Value> {
        let f = self.one("SELECT * FROM task_fields WHERE id = ? AND deleted_at IS NULL", json!([id])).await?;
        Ok(if f.is_null() { f } else { Self::field_row(f) })
    }
    pub async fn fields_of(&mut self, project: i64) -> R<Vec<Value>> {
        let rows = self.all("SELECT * FROM task_fields WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", json!([project])).await?;
        Ok(rows.into_iter().map(Self::field_row).collect())
    }
    /// Chuẩn hóa giá trị một trường; rỗng → `None` (xóa).
    pub async fn norm_field_value(&mut self, f: &Value, v: &Value) -> R<Option<String>> {
        let kind = st(f, "type");
        if kind == "heading" || v.is_null() || v.as_str() == Some("") || v.as_array().is_some_and(Vec::is_empty) {
            return Ok(None);
        }
        let fail = |m: String| bad(format!("Trường \"{}\": {m}", st(f, "name")));
        let text = v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string());
        let compact: String = text.chars().filter(|c| !c.is_whitespace()).collect();
        let options = str_list(&f["options"]);
        Ok(match kind {
            "text" | "textarea" => {
                let s = text.trim().to_string();
                let max = if kind == "text" { 500 } else { 20000 };
                if s.chars().count() > max {
                    return Err(fail(if kind == "text" { "tối đa 500 ký tự".into() } else { "quá dài".into() }));
                }
                (!s.is_empty()).then_some(s)
            }
            "int" => Some(compact.parse::<i64>().map_err(|_| fail("phải là số nguyên".into()))?.to_string()),
            "decimal" | "money" => {
                // Dấu phẩy cuối là dấu thập phân.
                let norm = match compact.rsplit_once(',') {
                    Some((a, b)) if !b.is_empty() && b.bytes().all(|x| x.is_ascii_digit()) => format!("{a}.{b}"),
                    _ => compact,
                };
                let n = norm.parse::<f64>().ok().filter(|n| n.is_finite()).ok_or_else(|| fail("phải là số".into()))?;
                if kind == "money" {
                    if n.abs() > 1e15 {
                        return Err(fail("giá trị quá lớn".into()));
                    }
                    Some(((n * 100.0).round() / 100.0).to_string())
                } else {
                    Some(n.to_string())
                }
            }
            "date" => {
                let s: String = text.chars().take(10).collect();
                dates::parse(&s).ok_or_else(|| fail("ngày không hợp lệ".into()))?;
                Some(s)
            }
            "datetime" => {
                let s = super::input::norm_date_time(&text).ok_or_else(|| fail("ngày giờ không hợp lệ".into()))?;
                Some(if s.len() == 10 { format!("{s} 00:00:00") } else { s })
            }
            "select" => {
                if !options.contains(&text) {
                    return Err(fail(format!("giá trị \"{text}\" không có trong danh sách")));
                }
                Some(text)
            }
            "multiselect" => {
                let arr: Vec<String> = match v.as_array() {
                    Some(_) => str_list(v),
                    None => text.split([';', ',', '\n']).map(str::to_string).collect(),
                };
                let arr: Vec<String> = arr.iter().map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect();
                if let Some(x) = arr.iter().find(|x| !options.contains(x)) {
                    return Err(fail(format!("giá trị \"{x}\" không có trong danh sách")));
                }
                let keep: Vec<&String> = options.iter().filter(|o| arr.contains(o)).collect();
                (!keep.is_empty()).then(|| json!(keep).to_string())
            }
            "checkbox" => Some(if matches!(v, Value::Bool(true)) || matches!(text.as_str(), "1" | "true" | "on") { "1" } else { "0" }.to_string()),
            "user" => {
                let id = compact.parse::<i64>().map_err(|_| fail("người dùng không hợp lệ".into()))?;
                if !self.exists("SELECT 1 FROM users WHERE id = ? AND deleted_at IS NULL", json!([id])).await? {
                    return Err(fail("người dùng không hợp lệ".into()));
                }
                Some(id.to_string())
            }
            "file" => {
                let mut ids = if v.is_array() { ids_of(v) } else { ids_of(&json!([v])) };
                ids.sort_unstable();
                ids.dedup();
                (!ids.is_empty()).then(|| json!(ids).to_string())
            }
            _ => None,
        })
    }
    /// Kiểm giá trị trước khi ghi: (trường, giá trị theo id, tên trường bắt buộc còn trống).
    #[allow(clippy::type_complexity)]
    pub async fn prepare_field_values(
        &mut self,
        project: i64,
        input: &Value,
        base: HashMap<i64, Option<String>>,
    ) -> R<(Vec<Value>, HashMap<i64, Option<String>>, Vec<String>)> {
        let fields = self.fields_of(project).await?;
        let mut values = base;
        for f in &fields {
            if st(f, "type") == "heading" {
                continue;
            }
            if let Some(v) = input.get(int(f, "id").to_string()) {
                let n = self.norm_field_value(f, v).await?;
                values.insert(int(f, "id"), n);
            }
        }
        let vis = visible_set(&fields, &values);
        let missing = fields
            .iter()
            .filter(|f| {
                flag(f, "required") && st(f, "type") != "heading" && vis.contains(&int(f, "id")) && values.get(&int(f, "id")).cloned().flatten().is_none()
            })
            .map(|f| st(f, "name").to_string())
            .collect();
        for f in &fields {
            if !vis.contains(&int(f, "id")) {
                values.insert(int(f, "id"), None);
            }
        }
        Ok((fields, values, missing))
    }
    pub async fn stored_values(&mut self, task: i64) -> R<HashMap<i64, Option<String>>> {
        let rows = self.all("SELECT field_id, value FROM task_field_values WHERE task_id = ?", json!([task])).await?;
        Ok(rows.iter().map(|r| (int(r, "field_id"), r["value"].as_str().map(str::to_string))).collect())
    }
    pub async fn put_field_value(&mut self, task: i64, field: i64, v: &str) -> R<()> {
        let a = json!([task, field, v, self.now]);
        self.run(
            "INSERT INTO task_field_values (task_id, field_id, value, updated_at) VALUES (?, ?, ?, ?) \
             ON CONFLICT(task_id, field_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            a,
        )
        .await?;
        Ok(())
    }
    /// Gắn tệp do CHÍNH người thao tác vừa tải lên (chưa gắn vào đâu).
    pub async fn attach_files(&mut self, ids: &[i64], entity: &str, entity_id: i64) -> R<u64> {
        if ids.is_empty() {
            return Ok(0);
        }
        let mut a = vec![json!(entity), json!(entity_id), json!(self.user.id)];
        a.extend(ids.iter().map(|x| json!(x)));
        let sql = format!(
            "UPDATE files SET entity = ?, entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN ({})",
            marks(ids.len())
        );
        Ok(self.run(&sql, Value::Array(a)).await?.1)
    }
    /// Ghi giá trị trường tùy chỉnh; trả tên các trường thay đổi.
    pub async fn save_field_values(&mut self, task: &Value, input: &Value, enforce: bool) -> R<Vec<String>> {
        let Some(pid) = oi(task, "project_id") else { return Ok(vec![]) };
        let tid = int(task, "id");
        let before = self.stored_values(tid).await?;
        let (fields, values, missing) = self.prepare_field_values(pid, input, before.clone()).await?;
        if enforce && !missing.is_empty() {
            return Err(bad(format!("Chưa nhập trường bắt buộc: {}", missing.join(", "))));
        }
        let mut changed = vec![];
        for f in &fields {
            if st(f, "type") == "heading" {
                continue;
            }
            let fid = int(f, "id");
            let mut v = values.get(&fid).cloned().flatten();
            if st(f, "type") == "file" {
                if let Some(s) = v.clone() {
                    let ids: Vec<i64> = serde_json::from_str(&s).unwrap_or_default();
                    self.attach_files(&ids, "task_cf", tid).await?;
                    let mut ok = vec![];
                    for id in ids {
                        if self.exists("SELECT 1 FROM files WHERE id = ? AND entity = 'task_cf' AND entity_id = ? AND deleted_at IS NULL", json!([id, tid])).await? {
                            ok.push(id);
                        }
                    }
                    v = (!ok.is_empty()).then(|| json!(ok).to_string());
                }
            }
            if v == before.get(&fid).cloned().flatten() {
                continue;
            }
            match &v {
                None => {
                    self.run("DELETE FROM task_field_values WHERE task_id = ? AND field_id = ?", json!([tid, fid])).await?;
                }
                Some(s) => self.put_field_value(tid, fid, s).await?,
            }
            changed.push(st(f, "name").to_string());
        }
        Ok(changed)
    }
    /// id công việc → { id trường: giá trị }.
    pub async fn values_for(&mut self, tasks: &[i64], fields: &[Value]) -> R<HashMap<i64, Map<String, Value>>> {
        let mut out: HashMap<i64, Map<String, Value>> = HashMap::new();
        for chunk in tasks.chunks(400) {
            let sql = format!("SELECT task_id, field_id, value FROM task_field_values WHERE task_id IN ({})", marks(chunk.len()));
            for r in self.all(&sql, json!(chunk)).await? {
                let Some(f) = fields.iter().find(|f| int(f, "id") == int(&r, "field_id")) else { continue };
                if let Some(s) = r["value"].as_str() {
                    out.entry(int(&r, "task_id")).or_default().insert(int(f, "id").to_string(), parse_field_value(f, s));
                }
            }
        }
        Ok(out)
    }
    pub async fn clear_field_values(&mut self, task: i64) -> R<()> {
        self.run("DELETE FROM task_field_values WHERE task_id = ?", json!([task])).await?;
        Ok(())
    }

    // ── phụ thuộc ───────────────────────────────────────────────────────────
    async fn dep_rows(&mut self, cond: &str, args: Value) -> R<Vec<Value>> {
        let sql = format!(
            "SELECT d.*, a.title AS predecessor_title, a.status AS predecessor_status, a.start_date AS predecessor_start, a.due_date AS predecessor_due, \
                    b.title AS successor_title, b.status AS successor_status, b.start_date AS successor_start, b.due_date AS successor_due \
             FROM task_dependencies d JOIN tasks a ON a.id = d.predecessor_id AND a.deleted_at IS NULL \
             JOIN tasks b ON b.id = d.successor_id AND b.deleted_at IS NULL WHERE {cond} ORDER BY d.id"
        );
        let mut rows = self.all(&sql, args).await?;
        for d in &mut rows {
            let (p, s) = (self.code_of(int(d, "predecessor_id")), self.code_of(int(d, "successor_id")));
            d["predecessor_code"] = json!(p);
            d["successor_code"] = json!(s);
        }
        Ok(rows)
    }
    pub async fn predecessors(&mut self, task: i64) -> R<Vec<Value>> {
        self.dep_rows("d.successor_id = ?", json!([task])).await
    }
    pub async fn successors(&mut self, task: i64) -> R<Vec<Value>> {
        self.dep_rows("d.predecessor_id = ?", json!([task])).await
    }
    pub async fn deps_for_ids(&mut self, ids: &[i64]) -> R<Vec<Value>> {
        if ids.is_empty() {
            return Ok(vec![]);
        }
        let list = ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
        self.dep_rows(&format!("d.successor_id IN ({list}) AND d.predecessor_id IN ({list})"), json!([])).await
    }
    pub async fn would_cycle(&mut self, pred: i64, succ: i64) -> R<bool> {
        if pred == succ {
            return Ok(true);
        }
        let mut seen = HashSet::from([succ]);
        let mut queue = VecDeque::from([succ]);
        while let Some(cur) = queue.pop_front() {
            for n in self.int_col("SELECT successor_id FROM task_dependencies WHERE predecessor_id = ?", json!([cur])).await? {
                if n == pred {
                    return Ok(true);
                }
                if seen.insert(n) {
                    queue.push_back(n);
                }
            }
            if seen.len() > 5000 {
                return Ok(true);
            }
        }
        Ok(false)
    }
    /// Kiểm thứ tự khi bắt đầu/hoàn thành. Dự án `block` → 400; `warn` → trả cảnh báo và ghi lịch sử.
    pub async fn enforce_order(&mut self, t: &Value, finish: bool) -> R<Vec<String>> {
        let Some(pid) = oi(t, "project_id") else { return Ok(vec![]) };
        let mut msgs: Vec<String> = vec![];
        for d in self.predecessors(int(t, "id")).await? {
            let ps = st(&d, "predecessor_status");
            if ps == "cancelled" {
                continue;
            }
            let name = format!("{} \"{}\"", st(&d, "predecessor_code"), st(&d, "predecessor_title"));
            let kind = st(&d, "type");
            let not_done = (kind == "FS" && ps != "done") || (finish && kind == "FF" && ps != "done");
            let not_started = (kind == "SS" && !started(ps)) || (finish && kind == "SF" && !started(ps));
            for m in [not_done.then(|| format!("{name} chưa hoàn thành")), not_started.then(|| format!("{name} chưa bắt đầu"))].into_iter().flatten() {
                if !msgs.contains(&m) {
                    msgs.push(m);
                }
            }
        }
        if msgs.is_empty() {
            return Ok(vec![]);
        }
        let p = self.project(pid).await?;
        let verb = if finish { "hoàn thành" } else { "bắt đầu" };
        if st(&p, "dep_mode") == "block" {
            return Err(bad(format!("Chưa thể {verb} công việc theo thứ tự phụ thuộc: {}", msgs.join("; "))));
        }
        self.hist(int(t, "id"), "dep.warn", &format!("{verb} khi chưa đúng thứ tự phụ thuộc: {}", msgs.join("; "))).await?;
        Ok(msgs.iter().map(|m| format!("Lưu ý thứ tự phụ thuộc: {m}")).collect())
    }
    /// Ngày sớm nhất việc sau phải tuân: (là ngày bắt đầu?, ngày).
    fn constraint(d: &Value, pred: &Value) -> Option<(bool, String)> {
        let lag = int(d, "lag_days");
        let day = |k: &str| os(pred, k).and_then(|s| s.get(..10)).map(str::to_string);
        let (start_field, base) = match st(d, "type") {
            "FS" => (true, day("due_date")),
            "SS" => (true, day("start_date")),
            "FF" => (false, day("due_date")),
            "SF" => (false, day("start_date")),
            _ => return None,
        };
        base.map(|b| (start_field, dates::shift(&b, lag)))
    }
    pub async fn date_violations(&mut self, t: &Value) -> R<Vec<String>> {
        let mut out = vec![];
        for d in self.predecessors(int(t, "id")).await? {
            let pred = self.task(int(&d, "predecessor_id")).await?;
            let Some((is_start, date)) = Self::constraint(&d, &pred) else { continue };
            let cur = st(t, if is_start { "start_date" } else { "due_date" }).get(..10).unwrap_or("");
            if !cur.is_empty() && cur < date.as_str() {
                let what = if is_start { "Ngày bắt đầu" } else { "Hạn hoàn thành" };
                out.push(format!("{what} sớm hơn {} theo phụ thuộc với {}", dates::vn(&date), st(&d, "predecessor_code")));
            }
        }
        Ok(out)
    }
    /// Tự dời ngày các việc sau (dự án bật `dep_auto_shift`), giữ nguyên thời lượng.
    pub async fn auto_shift(&mut self, task: i64) -> R<Vec<Value>> {
        let t0 = self.task(task).await?;
        let Some(pid) = oi(&t0, "project_id") else { return Ok(vec![]) };
        if !flag(&self.project(pid).await?, "dep_auto_shift") {
            return Ok(vec![]);
        }
        let mut shifted = vec![];
        let mut queue = VecDeque::from([task]);
        let mut guard = 0;
        while let Some(id) = queue.pop_front() {
            guard += 1;
            if guard > 2000 {
                break;
            }
            let pred = self.task(id).await?;
            if pred.is_null() {
                continue;
            }
            for d in self.all("SELECT * FROM task_dependencies WHERE predecessor_id = ?", json!([id])).await? {
                let succ = self.task(int(&d, "successor_id")).await?;
                if succ.is_null() || matches!(st(&succ, "status"), "done" | "cancelled") {
                    continue;
                }
                let Some((is_start, date)) = Self::constraint(&d, &pred) else { continue };
                let due = st(&succ, "due_date").get(..10).unwrap_or("");
                let cur = if is_start { os(&succ, "start_date").and_then(|s| s.get(..10)).unwrap_or(due) } else { due };
                if cur.is_empty() || cur >= date.as_str() {
                    continue;
                }
                let days = dates::diff(cur, &date);
                let mut upd = json!({ "updated_at": self.now });
                if let Some(s) = os(&succ, "start_date") {
                    upd["start_date"] = json!(dates::shift(s, days));
                }
                if let Some(s) = os(&succ, "due_date") {
                    upd["due_date"] = json!(dates::shift(s, days));
                    upd["reminded_at"] = Value::Null;
                }
                let sid = int(&succ, "id");
                self.update("tasks", sid, upd).await?;
                let text = format!("tự dời {days} ngày theo công việc trước {}", self.code_of(id));
                self.hist(sid, "auto_shift", &text).await?;
                shifted.push(json!({ "id": sid, "code": self.code_of(sid), "title": succ["title"], "days": days }));
                queue.push_back(sid);
            }
        }
        Ok(shifted)
    }

    // ── sự kiện liên phân hệ ────────────────────────────────────────────────
    /// Tối thiểu: không chứa mô tả, kết quả.
    fn event_payload(&self, t: &Value) -> Value {
        let mut p = json!({ "type": "task", "code": self.code_of(int(t, "id")), "actor_id": self.user.id });
        for k in ["id", "title", "status", "assignee_id", "assigner_id", "project_id", "parent_id", "source_type", "source_id", "due_date", "completed_at"] {
            p[k] = t[k].clone();
        }
        p
    }
    pub async fn emit_task(&mut self, name: &str, id: i64) -> R<()> {
        let t = self.task(id).await?;
        if !t.is_null() {
            let p = self.event_payload(&t);
            self.emit(name, p);
        }
        Ok(())
    }
    /// `task.status` đúng khuôn Node: `{task, from, to, user}`.
    pub async fn emit_status(&mut self, id: i64, from: &str) -> R<()> {
        let t = self.one("SELECT * FROM tasks WHERE id = ?", json!([id])).await?;
        let to = st(&t, "status").to_string();
        let p = json!({ "task": self.event_payload(&t), "from": from, "to": to, "user": { "id": self.user.id, "full_name": self.name } });
        self.emit("task.status", p);
        Ok(())
    }

    // ── tạo công việc ───────────────────────────────────────────────────────
    /// Dùng chung cho API, nhân bản, nhập Excel, mẫu dự án, việc lặp. `data` theo khuôn API.
    /// Người gọi đã kiểm quyền per-request.
    pub async fn create_task(&mut self, data: &Value, checklist: &[String], file_ids: &[i64], silent: bool, enforce: bool) -> R<i64> {
        let title = st(data, "title").to_string();
        if title.trim().is_empty() {
            return Err(bad("Tên công việc là bắt buộc"));
        }
        let assignee = oi(data, "assignee_id").filter(|x| *x > 0).ok_or_else(|| bad("Cần chọn người chủ trì thực hiện"))?;
        let parent = oi(data, "parent_id").filter(|x| *x > 0);
        let mut project = oi(data, "project_id").filter(|x| *x > 0);
        if let Some(pp) = parent {
            let p = self.task(pp).await?;
            if p.is_null() {
                return Err(not_found("Không tìm thấy công việc cha"));
            }
            if !self.can_work(&p).await? {
                return Err(forbidden("Bạn không có quyền tạo công việc con"));
            }
            project = project.or_else(|| oi(&p, "project_id"));
        }
        if let Some(pid) = project {
            let p = self.project(pid).await?;
            if p.is_null() {
                return Err(not_found("Không tìm thấy dự án"));
            }
            if !self.can_view_project(&p).await? {
                return Err(forbidden("Bạn không thuộc dự án này"));
            }
            if st(&p, "status") != "active" {
                return Err(bad("Dự án đã đóng, không thể thêm công việc"));
            }
        }
        // Nhóm việc phải thuộc đúng dự án của công việc (nhận nhóm việc của dự án khác sẽ lộ tên nhóm việc đó).
        let section = oi(data, "section_id").filter(|x| *x != 0);
        if section.is_some() && !self.exists("SELECT 1 FROM task_sections WHERE id = ? AND project_id = ?", json!([section, project.unwrap_or(-1)])).await? {
            return Err(bad("Nhóm việc không thuộc dự án của công việc"));
        }
        let due = norm_due(&data["due_date"])?;
        let dept = self.dept_of(assignee).await?;
        let now = self.now.clone();
        let priority = os(data, "priority").filter(|p| PRIORITIES.contains(p)).unwrap_or("normal").to_string();
        let start = os(data, "start_date").map(str::to_string).unwrap_or_else(|| self.today());
        let approval = i64::from(data["require_approval"] != json!(0) && data["require_approval"] != json!(false));
        let id = self
            .insert(
                "tasks",
                json!({
                    "project_id": project, "section_id": oi(data, "section_id"), "parent_id": parent,
                    "title": title.chars().take(500).collect::<String>(), "description": os(data, "description"),
                    "expected_output": os(data, "expected_output"), "assigner_id": self.user.id, "assignee_id": assignee,
                    "department_id": dept, "priority": priority, "status": "todo", "progress": 0, "start_date": start,
                    "due_date": due, "original_due_date": due, "require_approval": approval,
                    "source_type": os(data, "source_type"), "source_id": oi(data, "source_id"),
                    "estimated_hours": data["estimated_hours"].as_f64(),
                    "is_urgent": i64::from(flag(data, "is_urgent")), "is_important": i64::from(flag(data, "is_important")),
                    "created_by": self.user.id, "created_at": now, "updated_at": now,
                }),
            )
            .await?;
        let collabs: Vec<i64> = ids_of(&data["collaborators"]).into_iter().filter(|x| *x != assignee).collect();
        let followers = ids_of(&data["followers"]);
        self.set_participants(id, "collaborator", &collabs).await?;
        self.set_participants(id, "follower", &followers).await?;
        for (i, c) in checklist.iter().filter(|c| !c.trim().is_empty()).take(500).enumerate() {
            let content: String = c.chars().take(500).collect();
            self.run("INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?, ?, ?)", json!([id, content, i])).await?;
        }
        self.attach_files(file_ids, "task", id).await?;
        let labels = ids_of(&data["labels"]);
        if !labels.is_empty() {
            self.set_labels(id, &labels).await?;
        }
        if project.is_some() && (data["fields"].is_object() || enforce) {
            let t = self.task(id).await?;
            self.save_field_values(&t, &data["fields"], enforce).await?;
        }
        self.emit_task("task.created", id).await?;
        let who = self.name_of(assignee).await?;
        self.hist(id, "create", &format!("giao việc cho {who}")).await?;
        if !silent {
            let link = format!("/tasks/{id}");
            let body = due.as_deref().map(|d| format!("Hạn hoàn thành: {}", dates::vn_time(d)));
            let head = format!("{} giao việc cho bạn: {title}", self.name);
            self.notify(&[assignee], "task.assigned", &head, body.as_deref(), &link, Some(("task", id))).await?;
            let others: Vec<i64> = collabs.into_iter().chain(followers).collect();
            self.notify(&others, "task.participant", &format!("Bạn được thêm vào công việc: {title}"), None, &link, Some(("task", id))).await?;
        }
        Ok(id)
    }
    pub fn require_create(&self) -> R<()> {
        self.require(PERM_CREATE)
    }
}
