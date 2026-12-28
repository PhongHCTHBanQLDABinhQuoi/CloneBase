//! Giấy tờ nhân sự, quyết định nhân sự, tạm nghỉ, báo cáo biến động. Sao y
//! `server/modules/hrm/{documents,decisions,movement}.js`. Tác vụ hằng ngày (07:00/07:50) vẫn do Node chạy.
use super::*;
use crate::events::Events;

type St = State<crate::AppState>;
type Qs = Query<HashMap<String, String>>;

fn bad_r(m: impl Into<String>) -> Response {
    into_resp(bad(m))
}
fn need_sensitive(u: &User) -> Result<(), Response> {
    if HrmService::has_sensitive(u) { Ok(()) } else { Err(into_resp(forbidden("Chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự được thực hiện"))) }
}
fn to_i64(v: &Value) -> Option<i64> {
    v.as_i64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}
fn file_ids(body: &Value) -> Vec<i64> {
    body.get("file_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(to_i64).collect()).unwrap_or_default()
}
fn q_id(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|x| x.parse::<i64>().ok()).filter(|n| *n > 0)
}
fn wants_xlsx(q: &HashMap<String, String>) -> bool {
    q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx")
}
fn as_map(data: &[(&'static str, Value)]) -> Map<String, Value> {
    data.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
}
fn marks(n: usize) -> String {
    vec!["?"; n].join(",")
}

impl HrmService {
    /// Gắn tệp người dùng vừa tải lên (chưa gắn) vào thực thể.
    pub(super) async fn attach_own(&self, user_id: i64, ids: &[i64], entity: &str, entity_id: i64) -> R<()> {
        for fid in ids.iter().take(300) {
            self.exec("UPDATE files SET entity = ?, entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &[json!(entity), json!(entity_id), json!(fid), json!(user_id)]).await?;
        }
        Ok(())
    }
    async fn files_of(&self, entity: &str, id: i64) -> R<Vec<Value>> {
        self.rows(
            "SELECT f.id, f.original_name, f.mime, f.size, f.created_at, f.uploaded_by, u.full_name AS uploaded_by_name FROM files f \
             LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.entity = ? AND f.entity_id = ? AND f.deleted_at IS NULL ORDER BY f.id",
            &[json!(entity), json!(id)],
        )
        .await
    }
    async fn exists(&self, sql: &str, binds: &[Value]) -> R<bool> {
        Ok(self.row(sql, binds).await?.is_some())
    }
    async fn direct_manager_of(&self, uid: i64) -> Option<i64> {
        let m: Option<i64> = sqlx::query_scalar(
            "SELECT m.id FROM users u JOIN users m ON m.id = u.manager_id WHERE u.id = ? AND m.id <> u.id AND m.status = 'active' AND m.deleted_at IS NULL",
        )
        .bind(uid).fetch_optional(&self.db).await.ok().flatten();
        match m {
            Some(x) => Some(x),
            None => self.dept_head_of(uid).await,
        }
    }

    // ── Giấy tờ ─────────────────────────────────────────────────────────────────────────────
    async fn doc_type(&self, id: i64) -> R<Option<Value>> {
        self.row("SELECT * FROM hrm_doc_types WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await
    }
    pub(crate) async fn get_document(&self, id: i64) -> R<Option<Value>> {
        self.row("SELECT * FROM hrm_documents WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await
    }
    /// Đúng `hrm.manage`, hoặc chính chủ với giấy tờ không bị ẩn (theo giấy tờ hoặc theo loại).
    pub(crate) async fn can_view_document(&self, u: &User, doc: &Value) -> R<bool> {
        if Self::has_sensitive(u) {
            return Ok(true);
        }
        if vi(doc, "user_id") != Some(u.id) || vi(doc, "hidden_from_self").unwrap_or(0) != 0 {
            return Ok(false);
        }
        let t = self.doc_type(vi(doc, "type_id").unwrap_or(0)).await?;
        Ok(!t.is_some_and(|t| vi(&t, "hidden_from_self").unwrap_or(0) != 0))
    }
    /// Thêm / sửa / xóa giấy tờ (đã qua kiểm quyền). `request_id`: chuyển tệp của đề xuất sang giấy tờ.
    pub(super) async fn apply_document(&self, actor: i64, uid: i64, action: &str, target: Option<i64>, payload: &Value, request_id: Option<i64>, files: &[i64]) -> R<i64> {
        let id = match action {
            "create" => {
                let mut data = doc_values(validate(payload, &doc_rules(true), false).map_err(bad)?);
                let t = self.doc_type(data_i64(&data, "type_id")).await?;
                check_doc(&Value::Object(as_map(&data)), t.as_ref())?;
                let now = now_str();
                data.extend([("user_id", json!(uid)), ("created_by", json!(actor)), ("created_at", json!(now)), ("updated_at", json!(now))]);
                self.insert_row("hrm_documents", &data).await?
            }
            _ => {
                let row = self.row("SELECT * FROM hrm_documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL", &[json!(target), json!(uid)]).await?
                    .ok_or_else(|| not_found("Không tìm thấy giấy tờ (có thể đã bị xóa)"))?;
                let id = vi(&row, "id").unwrap_or(0);
                if action == "delete" {
                    self.update_row("hrm_documents", id, &[("deleted_at", json!(now_str()))]).await?;
                    return Ok(id);
                }
                let data = doc_values(validate(payload, &doc_rules(true), true).map_err(bad)?);
                let mut merged = row.as_object().cloned().unwrap_or_default();
                merged.extend(as_map(&data));
                let t = self.doc_type(merged.get("type_id").and_then(Value::as_i64).unwrap_or(0)).await?;
                check_doc(&Value::Object(merged), t.as_ref())?;
                self.update_row("hrm_documents", id, &data).await?;
                id
            }
        };
        if let Some(rid) = request_id {
            self.exec("UPDATE files SET entity = 'hrm_document', entity_id = ? WHERE entity = 'hrm_change_request' AND entity_id = ? AND deleted_at IS NULL", &[json!(id), json!(rid)]).await?;
        }
        self.attach_own(actor, files, "hrm_document", id).await?;
        Ok(id)
    }
    async fn create_document_request(&self, actor: &User, uid: i64, action: &str, target: Option<i64>, payload: &Value, note: Option<String>, files: &[i64]) -> R<i64> {
        let subject = self.user_row(uid).await?.ok_or_else(|| not_found("Không tìm thấy nhân sự"))?;
        let before = match target {
            Some(id) => self.row("SELECT * FROM hrm_documents WHERE id = ?", &[json!(id)]).await?,
            None => None,
        };
        let type_id = payload.get("type_id").and_then(Value::as_i64).or_else(|| before.as_ref().and_then(|b| vi(b, "type_id")));
        let tname = match type_id {
            Some(t) => self.row("SELECT name FROM hrm_doc_types WHERE id = ?", &[json!(t)]).await?.map(|x| vs(&x, "name")).unwrap_or_default(),
            None => String::new(),
        };
        let summary: String = format!("{} giấy tờ: {tname}", if action == "create" { "Thêm mới" } else { "Cập nhật" }).trim().chars().take(500).collect();
        let assigned = self.setting("hrm.change_reviewer_id").await.and_then(|v| v.as_i64());
        let t = now_str();
        let id = self.insert_row("hrm_change_requests", &[
            ("user_id", json!(uid)), ("kind", json!("document")), ("action", json!(action)), ("target_id", json!(target)),
            ("payload", json!(payload.to_string())), ("before_data", json!(before.map(|b| b.to_string()))), ("summary", json!(summary)),
            ("note", json!(note.map(|n| n.chars().take(2000).collect::<String>()))), ("status", json!("pending")), ("assigned_to", json!(assigned)),
            ("created_by", json!(actor.id)), ("created_at", json!(t)), ("updated_at", json!(t)),
        ]).await?;
        self.attach_own(actor.id, files, "hrm_change_request", id).await?;
        self.audit(Some(actor.id), "hrm.change.create", "hrm_change_request", Some(id), &format!("Gửi đề xuất cập nhật thông tin ({}): {summary}", vs(&subject, "full_name")), None).await;
        let reviewers = match assigned { Some(a) => vec![a], None => self.hr_ids().await };
        self.notify(&reviewers, "hrm.change_request", &format!("Đề xuất cập nhật thông tin nhân sự: {}", vs(&subject, "full_name")), &summary, &format!("/hrm/changes/{id}"), Some("hrm_change_request"), Some(id), Some(actor.id)).await;
        Ok(id)
    }
    /// Nhắc giấy tờ sắp hết hạn / đã hết hạn (không gửi trùng; thông báo KHÔNG kèm số hiệu).
    pub(super) async fn run_doc_reminders(&self) -> R<i64> {
        let td = today_str();
        let rows = self.rows(
            "SELECT d.id, d.user_id, d.expiry_date, d.hidden_from_self, t.name AS type_name, t.remind_days, t.notify_hr, t.notify_self, t.notify_manager, \
             t.hidden_from_self AS type_hidden, u.full_name FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id JOIN users u ON u.id = d.user_id \
             WHERE d.deleted_at IS NULL AND t.deleted_at IS NULL AND t.active = 1 AND t.has_expiry = 1 AND d.expiry_date IS NOT NULL \
             AND u.deleted_at IS NULL AND u.status = 'active'",
            &[],
        ).await?;
        let hr = self.hr_ids().await;
        let mut sent = 0;
        let flag = |d: &Value, k: &str| vi(d, k).unwrap_or(0) != 0;
        for d in rows {
            let left = days_between(&td, &vs(&d, "expiry_date"));
            let expiring = left >= 0 && left <= vi(&d, "remind_days").unwrap_or(0);
            if !(expiring || (-30..0).contains(&left)) {
                continue;
            }
            let (id, uid) = (vi(&d, "id").unwrap_or(0), vi(&d, "user_id").unwrap_or(0));
            let kind = if expiring { "doc" } else { "doc_expired" };
            if self.exec("INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES (?, ?, ?, ?, ?)", &[json!(kind), json!(id), d["expiry_date"].clone(), json!(uid), json!(now_str())]).await? == 0 {
                continue;
            }
            let mut to = vec![];
            if flag(&d, "notify_hr") {
                to.extend(hr.iter().copied());
            }
            if flag(&d, "notify_self") && !flag(&d, "hidden_from_self") && !flag(&d, "type_hidden") {
                to.push(uid);
            }
            if flag(&d, "notify_manager") {
                to.extend(self.direct_manager_of(uid).await);
            }
            if to.is_empty() {
                continue;
            }
            to.sort_unstable();
            to.dedup();
            let date = fmt_d_vn(&vs(&d, "expiry_date"));
            for r in to {
                let own = r == uid;
                let head = match (expiring, own) {
                    (true, true) => "Giấy tờ của bạn sắp hết hạn".to_string(),
                    (true, false) => format!("Giấy tờ sắp hết hạn: {}", vs(&d, "full_name")),
                    (false, true) => "Giấy tờ của bạn đã hết hạn".to_string(),
                    (false, false) => format!("Giấy tờ đã hết hạn: {}", vs(&d, "full_name")),
                };
                let body = if expiring { format!("Hết hạn ngày {date} (còn {left} ngày). Đề nghị làm thủ tục cấp mới, gia hạn và cập nhật hồ sơ.") } else { format!("Đã hết hạn ngày {date}. Đề nghị cập nhật giấy tờ mới.") };
                let link = if own { format!("/hrm/{uid}?tab=files") } else { format!("/hrm/documents?status={}", if expiring { "expiring" } else { "expired" }) };
                self.notify(&[r], "hrm.document_expiring", &format!("{head}: {}", vs(&d, "type_name")), &body, &link, Some("hrm_document"), Some(id), None).await;
            }
            sent += 1;
        }
        Ok(sent)
    }

    // ── Tạm nghỉ ────────────────────────────────────────────────────────────────────────────
    /// Kỳ tạm nghỉ đến ngày bắt đầu → Đang nghỉ.
    async fn refresh_leaves(&self) -> R<i64> {
        let rows = self.rows("SELECT id, user_id FROM hrm_leaves WHERE status = 'scheduled' AND deleted_at IS NULL AND start_date <= ?", &[json!(today_str())]).await?;
        for l in &rows {
            let uid = vi(l, "user_id").unwrap_or(0);
            self.update_row("hrm_leaves", vi(l, "id").unwrap_or(0), &[("status", json!("on_leave"))]).await?;
            self.set_on_leave(uid).await?;
        }
        Ok(rows.len() as i64)
    }
    async fn set_on_leave(&self, uid: i64) -> R<()> {
        self.ensure_profile(uid).await?;
        self.exec("UPDATE hrm_profiles SET work_status = 'leave', updated_at = ? WHERE user_id = ? AND COALESCE(work_status, 'working') = 'working'", &[json!(now_str()), json!(uid)]).await?;
        Ok(())
    }
    /// Về “Đang làm việc” nếu không còn kỳ nghỉ nào khác đang diễn ra.
    async fn back_to_work(&self, uid: i64, except: i64, by: i64) -> R<()> {
        if !self.exists("SELECT 1 AS x FROM hrm_leaves WHERE user_id = ? AND id <> ? AND status = 'on_leave' AND deleted_at IS NULL", &[json!(uid), json!(except)]).await? {
            self.exec("UPDATE hrm_profiles SET work_status = 'working', updated_by = ?, updated_at = ? WHERE user_id = ? AND work_status = 'leave'", &[json!(by), json!(now_str()), json!(uid)]).await?;
        }
        Ok(())
    }
    pub(super) async fn run_leave_reminders(&self) -> R<i64> {
        let days = self.setting_i64("hrm.leave_return_remind_days", 7).await;
        let td = today_str();
        let rows = self.rows(
            "SELECT l.id, l.user_id, l.kind, l.expected_end, u.full_name FROM hrm_leaves l JOIN users u ON u.id = l.user_id \
             WHERE l.status = 'on_leave' AND l.deleted_at IS NULL AND l.expected_end IS NOT NULL AND l.expected_end >= ? AND l.expected_end <= ?",
            &[json!(td), json!(add_days(&td, days))],
        ).await?;
        let mut sent = 0;
        for l in rows {
            let (id, uid) = (vi(&l, "id").unwrap_or(0), vi(&l, "user_id").unwrap_or(0));
            if self.exec("INSERT OR IGNORE INTO hrm_reminders (kind, ref_id, due_date, user_id, sent_at) VALUES ('leave_return', ?, ?, ?, ?)", &[json!(id), l["expected_end"].clone(), json!(uid), json!(now_str())]).await? == 0 {
                continue;
            }
            let mut to = self.hr_ids().await;
            to.extend(self.direct_manager_of(uid).await);
            to.retain(|x| *x != uid);
            let kind = label_of(LEAVE_KINDS, &vs(&l, "kind"));
            let body = format!("{} dự kiến kết thúc ngày {}. Chuẩn bị bố trí công việc khi trở lại.", if kind.is_empty() { "Tạm nghỉ".to_string() } else { kind }, fmt_d_vn(&vs(&l, "expected_end")));
            self.notify(&to, "hrm.leave_return", &format!("Sắp hết thời gian tạm nghỉ: {}", vs(&l, "full_name")), &body, "/hrm/leaves", None, None, None).await;
            sent += 1;
        }
        Ok(sent)
    }

    // ── Quyết định ──────────────────────────────────────────────────────────────────────────
    /// Chỉ giữ trường của loại quyết định và kiểm hợp lệ.
    async fn normalize_decision(&self, d: &Value) -> R<Value> {
        let kind = vs(d, "kind");
        let k = dec_kind(&kind).ok_or_else(|| bad("Loại quyết định không hợp lệ"))?;
        let raw = d.get("changes").cloned().unwrap_or(json!({}));
        let rules: Vec<Rule> = change_rules().into_iter().filter(|x| k.fields.contains(&x.key)).filter(|x| raw.get(x.key).is_some_and(|v| !v.is_null() && v.as_str() != Some(""))).collect();
        let ch = Value::Object(as_map(&validate(&raw, &rules, true).map_err(bad)?));
        let has = |key: &str| ch.get(key).is_some();
        for (key, sql, msg) in [
            ("department_id", "SELECT 1 AS x FROM departments WHERE id = ? AND deleted_at IS NULL", "Phòng không tồn tại"),
            ("position_id", "SELECT 1 AS x FROM positions WHERE id = ? AND deleted_at IS NULL", "Chức danh không tồn tại"),
            ("job_position_id", "SELECT 1 AS x FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL AND active = 1", "Vị trí việc làm không tồn tại hoặc đã vô hiệu hóa"),
            ("leave_reason_id", "SELECT 1 AS x FROM hrm_leave_reasons WHERE id = ? AND deleted_at IS NULL", "Lý do nghỉ việc không tồn tại"),
        ] {
            if has(key) && !self.exists(sql, &[ch[key].clone()]).await? {
                return Err(bad(msg));
            }
        }
        if k.salary == Sal::Step && !has("salary_coef") && !has("salary_step") && vs(&ch, "rank_title").is_empty() && kind != "tuyen_dung" {
            return Err(bad("Cần nhập bậc hoặc hệ số lương mới"));
        }
        if k.salary == Sal::Tnvk && !has("seniority_pct") {
            return Err(bad("Cần nhập % phụ cấp thâm niên vượt khung"));
        }
        if k.reward.is_some() && vs(&ch, "reward_form").is_empty() {
            return Err(bad("Cần nhập hình thức khen thưởng / kỷ luật"));
        }
        if matches!(kind.as_str(), "bo_nhiem" | "dieu_dong") && ch.as_object().is_none_or(Map::is_empty) {
            return Err(bad("Cần nhập ít nhất một nội dung thay đổi (phòng, chức vụ, chức danh, vị trí việc làm)"));
        }
        let (eff, end) = (vs(d, "effective_date"), vs(d, "end_date"));
        if k.leave.is_some() && end.is_empty() {
            return Err(bad("Cần nhập ngày dự kiến trở lại làm việc (“Đến ngày”)"));
        }
        if !end.is_empty() && end < eff {
            return Err(bad("“Đến ngày” phải sau ngày hiệu lực"));
        }
        Ok(ch)
    }
    pub(crate) async fn get_decision(&self, id: i64) -> R<Option<Value>> {
        self.row("SELECT * FROM hrm_decisions WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await
    }
    /// Áp dụng quyết định vào hồ sơ trong một giao dịch. Thông báo, nhật ký, sự kiện KHÔNG kèm hệ số lương.
    pub(super) async fn apply_decision(&self, ev: &Events, dec: &Value, actor: Option<i64>) -> R<Vec<String>> {
        let kind = vs(dec, "kind");
        let k = dec_kind(&kind).ok_or_else(|| bad("Loại quyết định không hợp lệ"))?;
        let ch = parse_json(dec["changes"].as_str(), json!({}));
        let (id, uid, eff) = (vi(dec, "id").unwrap_or(0), vi(dec, "user_id").unwrap_or(0), vs(dec, "effective_date"));
        let u = self.user_row(uid).await?.ok_or_else(|| not_found("Không tìm thấy nhân sự của quyết định"))?;
        self.ensure_profile(uid).await?;
        let cur = self.profile_row(uid).await?;
        let jp_name = match ch.get("job_position_id").and_then(Value::as_i64) {
            Some(j) => self.job_position(j).await?.map(|x| vs(&x, "name")),
            None => None,
        };
        let dept_id = ch.get("department_id").and_then(Value::as_i64).or_else(|| vi(&u, "department_id"));
        let dept_name = match dept_id {
            Some(d) => self.row("SELECT name FROM departments WHERE id = ?", &[json!(d)]).await?.map(|x| vs(&x, "name")),
            None => None,
        };
        let org = match self.setting("org.short_name").await.and_then(|v| v.as_str().map(String::from)).filter(|s| !s.is_empty()) {
            Some(s) => Some(s),
            None => self.setting("org.name").await.and_then(|v| v.as_str().map(String::from)).filter(|s| !s.is_empty()),
        };
        let chosen_pos = match ch.get("position_id").and_then(Value::as_i64) {
            Some(p) => self.row("SELECT name FROM positions WHERE id = ?", &[json!(p)]).await?.map(|x| vs(&x, "name")),
            None => None,
        };
        let reason_default = match k.terminate {
            Some(t) if ch.get("leave_reason_id").is_none() => self
                .row("SELECT id FROM hrm_leave_reasons WHERE code = ? AND deleted_at IS NULL", &[json!(if t == "retired" { "NGHIHUU" } else { "NGUYENVONG" })])
                .await?
                .map(|x| x["id"].clone()),
            _ => None,
        };

        let t = now_str();
        let by = json!(actor);
        let dec_no = dec["decision_no"].clone();
        let mut log: Vec<String> = vec![];
        let mut prof: Vec<(&'static str, Value)> = vec![];
        let mut usr: Vec<(&'static str, Value)> = vec![];
        let has = |key: &str| ch.get(key).filter(|v| !v.is_null()).cloned();
        for key in ["department_id", "title", "position_id"] {
            if let Some(v) = has(key) {
                usr.push((key, v));
            }
        }
        if let Some(v) = has("job_position_id") {
            prof.push(("job_position_id", v));
            prof.push(("job_position", jp_name.clone().map_or_else(|| cur["job_position"].clone(), |n| json!(n))));
        }
        for key in ["staff_type", "position_allowance"] {
            if let Some(v) = has(key) {
                prof.push((key, v));
            }
        }
        if k.hire {
            if vs(&cur, "recruited_at").is_empty() {
                prof.push(("recruited_at", json!(eff)));
            }
            if vs(&u, "joined_at").is_empty() {
                usr.push(("joined_at", json!(eff)));
            }
            if !vs(&cur, "work_status").is_empty() && vs(&cur, "work_status") != "working" {
                prof.extend([("work_status", json!("working")), ("left_at", Value::Null), ("leave_reason_id", Value::Null)]);
            }
        }

        let mut tx = self.db.begin().await.map_err(db_err)?;
        macro_rules! run {
            ($sql:expr, $binds:expr) => {{
                let mut q = sqlx::query(sqlx::AssertSqlSafe($sql));
                for b in &$binds {
                    q = bind_one(q, b);
                }
                q.execute(&mut *tx).await.map_err(db_err)?.rows_affected()
            }};
        }
        macro_rules! insert {
            ($table:expr, $data:expr) => {{
                let data: Vec<(&str, Value)> = $data;
                let sql = format!("INSERT INTO {} ({}) VALUES ({})", $table, data.iter().map(|x| x.0).collect::<Vec<_>>().join(", "), marks(data.len()));
                let binds: Vec<Value> = data.into_iter().map(|x| x.1).collect();
                run!(sql, binds);
            }};
        }
        // Giành quyết định trước để hai lượt áp dụng song song không ghi trùng
        if run!("UPDATE hrm_decisions SET status = 'applied' WHERE id = ? AND status = 'pending' AND deleted_at IS NULL".to_string(), [json!(id)]) == 0 {
            return Err(bad("Quyết định đã được áp dụng hoặc đã hủy"));
        }
        let meta = |mut v: Vec<(&'static str, Value)>| {
            v.extend([("user_id", json!(uid)), ("decision_id", json!(id)), ("created_by", by.clone()), ("created_at", json!(t)), ("updated_at", json!(t))]);
            v
        };
        if k.work || k.terminate.is_some() {
            let close_to = if k.terminate.is_some() { eff.clone() } else { add_days(&eff, -1) };
            if run!("UPDATE hrm_work_history SET to_date = ?, updated_at = ? WHERE user_id = ? AND to_date IS NULL AND deleted_at IS NULL AND from_date <= ?".to_string(), [json!(close_to), json!(t), json!(uid), json!(close_to)]) > 0 {
                log.push("kết thúc quá trình công tác trước đó".into());
            }
        }
        if k.work {
            let pos_name = has("title").and_then(|v| v.as_str().map(String::from)).or_else(|| chosen_pos.clone()).or_else(|| Some(vs(&u, "title")).filter(|s| !s.is_empty())).unwrap_or_else(|| vs(&u, "position_name"));
            let jp_part = jp_name.as_ref().filter(|j| **j != pos_name).map(|j| format!("vị trí {j}"));
            let unit: Vec<String> = [dept_name.clone(), org.clone()].into_iter().flatten().filter(|s| !s.is_empty()).collect();
            let position: Vec<String> = [Some(pos_name), jp_part].into_iter().flatten().filter(|s| !s.is_empty()).collect();
            insert!("hrm_work_history", meta(vec![
                ("from_date", json!(eff)), ("unit", json!(if unit.is_empty() { "Cơ quan".to_string() } else { unit.join(", ") })),
                ("position", if position.is_empty() { Value::Null } else { json!(position.join(", ")) }),
                ("decision_no", dec_no.clone()), ("note", json!(format!("{} theo quyết định", k.label))),
            ]));
            log.push("ghi quá trình công tác".into());
        }
        let pick = |key: &str| has(key).unwrap_or_else(|| cur[key].clone());
        if k.salary == Sal::Step && (has("salary_coef").is_some() || has("salary_step").is_some() || has("rank_title").is_some()) {
            insert!("hrm_salary_history", meta(vec![
                ("effective_date", json!(eff)), ("rank_title", pick("rank_title")), ("rank_code", pick("rank_code")), ("step", pick("salary_step")),
                ("coef", pick("salary_coef")), ("decision_no", dec_no.clone()), ("note", json!(k.label)), ("kind", json!(kind)),
            ]));
            log.push("ghi diễn biến lương".into());
        }
        if k.salary == Sal::Tnvk {
            let pct = ch["seniority_pct"].clone();
            insert!("hrm_salary_history", meta(vec![
                ("effective_date", json!(eff)), ("rank_title", cur["rank_title"].clone()), ("rank_code", cur["rank_code"].clone()), ("step", cur["salary_step"].clone()),
                ("coef", cur["salary_coef"].clone()), ("seniority_pct", pct.clone()), ("decision_no", dec_no.clone()), ("note", json!(format!("{} {pct}%", k.label))), ("kind", json!("tnvk")),
            ]));
            log.push("ghi diễn biến lương (thâm niên vượt khung)".into());
        }
        if let Some(reward) = k.reward {
            let or = |a: Option<Value>, b: &Value| a.filter(|v| v.as_str() != Some("")).unwrap_or_else(|| b.clone());
            insert!("hrm_rewards", meta(vec![
                ("kind", json!(reward)), ("date", or(Some(dec["signed_date"].clone()).filter(|v| !v.is_null()), &json!(eff))), ("decision_no", dec_no.clone()),
                ("form", ch["reward_form"].clone()), ("reason", or(has("reward_reason"), &dec["content"])), ("level", or(has("reward_level"), &dec["signer"])),
            ]));
            let delay = ch.get("raise_delay_months").and_then(Value::as_i64).unwrap_or(0);
            if reward == "discipline" && delay != 0 {
                prof.push(("raise_delay_months", json!(vi(&cur, "raise_delay_months").unwrap_or(0) + delay)));
            }
            log.push(if reward == "reward" { "ghi khen thưởng".into() } else { "ghi kỷ luật".into() });
        }
        if let Some(status) = k.terminate {
            prof.extend([("work_status", json!(status)), ("left_at", json!(eff)), ("leave_reason_id", has("leave_reason_id").or(reason_default).unwrap_or(Value::Null))]);
            log.push(if status == "retired" { "chuyển tình trạng: nghỉ hưu".into() } else { "chuyển tình trạng: thôi việc".into() });
        }
        if let Some(fixed) = k.leave {
            let lk = if fixed.is_empty() { has("leave_kind").and_then(|v| v.as_str().map(String::from)).unwrap_or_else(|| "khong_luong".into()) } else { fixed.to_string() };
            let on = eff <= today_str();
            insert!("hrm_leaves", meta(vec![
                ("kind", json!(lk)), ("start_date", json!(eff)), ("expected_end", dec["end_date"].clone()), ("status", json!(if on { "on_leave" } else { "scheduled" })), ("note", dec["content"].clone()),
            ]));
            if on {
                prof.push(("work_status", json!("leave")));
            }
            log.push(format!("tạo kỳ {}", label_of(LEAVE_KINDS, &lk).to_lowercase()));
        }
        for (table, key, data, extra) in [("hrm_profiles", "user_id", &prof, true), ("users", "id", &usr, false)] {
            if data.is_empty() {
                continue;
            }
            let mut sets: Vec<String> = data.iter().map(|(c, _)| format!("{c} = ?")).collect();
            let mut binds: Vec<Value> = data.iter().map(|(_, v)| v.clone()).collect();
            if extra {
                sets.push("updated_by = ?".into());
                binds.push(by.clone());
            }
            sets.push("updated_at = ?".into());
            binds.extend([json!(t), json!(uid)]);
            run!(format!("UPDATE {table} SET {} WHERE {key} = ?", sets.join(", ")), binds);
        }
        if !usr.is_empty() {
            log.push("cập nhật phòng, chức vụ, chức danh".into());
        }
        if !prof.is_empty() {
            log.push("cập nhật hồ sơ".into());
        }
        let mut seen = std::collections::HashSet::new();
        log.retain(|x| seen.insert(x.clone()));
        run!("UPDATE hrm_decisions SET applied_at = ?, applied_by = ?, apply_log = ?, updated_at = ? WHERE id = ?".to_string(), [json!(t), by.clone(), json!(log.join("; ")), json!(t), json!(id)]);
        tx.commit().await.map_err(db_err)?;

        if k.salary != Sal::No {
            self.sync_salary(uid, actor.unwrap_or(0)).await?;
        }
        let no = vs(dec, "decision_no");
        self.notify(
            &[uid], "hrm.decision", &format!("Quyết định {} có hiệu lực từ {}", k.label.to_lowercase(), fmt_d_vn(&eff)),
            &format!("{}Hồ sơ nhân sự của bạn đã được cập nhật theo quyết định.", if no.is_empty() { String::new() } else { format!("Số {no}. ") }),
            &format!("/hrm/{uid}?tab=decisions"), Some("hrm_decision"), Some(id), actor,
        )
        .await;
        ev.emit("hrm.decision.applied", json!({ "id": id, "type": "hrm.decision", "title": k.label, "kind": kind, "user_id": uid, "effective_date": eff, "actor_id": actor }));
        Ok(log)
    }
    pub(super) async fn present_decision(&self, mut d: Value) -> R<Value> {
        // Cột duyệt chưa dùng thì không trả ra.
        if let Some(o) = d.as_object_mut() {
            for k in ["approver_id", "submitted_at", "submitted_by", "approval_due", "approved_at", "approval_note", "approval_reminded_at"] {
                if o.get(k).is_some_and(Value::is_null) {
                    o.remove(k);
                }
            }
        }
        let ch = parse_json(d["changes"].as_str(), json!({}));
        let mut names = Map::new();
        for (key, out, sql) in [
            ("department_id", "department", "SELECT name FROM departments WHERE id = ?"),
            ("position_id", "position", "SELECT name FROM positions WHERE id = ?"),
            ("job_position_id", "job_position", "SELECT name FROM hrm_job_positions WHERE id = ? AND deleted_at IS NULL"),
            ("leave_reason_id", "leave_reason", "SELECT name FROM hrm_leave_reasons WHERE id = ?"),
        ] {
            if let Some(v) = ch.get(key).filter(|v| !v.is_null()) {
                if let Some(x) = self.row(sql, std::slice::from_ref(v)).await? {
                    names.insert(out.into(), x["name"].clone());
                }
            }
        }
        let kind = vs(&d, "kind");
        d["kind_label"] = json!(dec_kind(&kind).map_or(kind.as_str(), |k| k.label));
        d["status_label"] = json!(label_of(DEC_STATUS, &vs(&d, "status")));
        d["due"] = json!(vs(&d, "status") == "pending" && vs(&d, "effective_date") <= today_str());
        d["changes"] = ch;
        d["names"] = Value::Object(names);
        Ok(d)
    }
}

// ── Loại giấy tờ + giấy tờ ───────────────────────────────────────────────────────────────────
fn type_rules(req: bool) -> Vec<Rule> {
    vec![
        r("code", "Mã loại", Ty::S(30), req), r("name", "Tên loại giấy tờ", Ty::S(200), req), r("has_expiry", "Có thời hạn", Ty::Int(0, 1), false),
        r("remind_days", "Số ngày nhắc trước", Ty::Int(0, 730), false), r("notify_hr", "Nhắc HR", Ty::Int(0, 1), false), r("notify_self", "Nhắc chính chủ", Ty::Int(0, 1), false),
        r("notify_manager", "Nhắc quản lý", Ty::Int(0, 1), false), r("hidden_from_self", "Ẩn với chính nhân viên", Ty::Int(0, 1), false),
        r("note", "Ghi chú", Ty::S(1000), false), r("sort_order", "Thứ tự", Ty::Int(0, 9999), false), r("active", "Đang dùng", Ty::Int(0, 1), false),
    ]
}
fn doc_rules(req: bool) -> Vec<Rule> {
    vec![
        r("type_id", "Loại giấy tờ", Ty::Int(1, NOLIM), req), r("doc_no", "Số hiệu", Ty::S(100), false), r("issue_date", "Ngày cấp", Ty::Date, false),
        r("issue_place", "Nơi cấp", Ty::S(300), false), r("expiry_date", "Ngày hết hạn", Ty::Date, false), r("note", "Ghi chú", Ty::S(2000), false),
        r("hidden_from_self", "Ẩn với chính nhân viên", Ty::Int(0, 1), false),
    ]
}
fn doc_values(mut data: Vec<(&'static str, Value)>) -> Vec<(&'static str, Value)> {
    data.retain(|(k, v)| !(v.is_null() && matches!(*k, "hidden_from_self" | "type_id")));
    data
}
fn data_i64(data: &[(&'static str, Value)], k: &str) -> i64 {
    data.iter().find(|(n, _)| *n == k).and_then(|(_, v)| v.as_i64()).unwrap_or(0)
}
fn check_doc(d: &Value, t: Option<&Value>) -> R<()> {
    let Some(t) = t else { return Err(bad("Loại giấy tờ không tồn tại")) };
    let (issue, exp) = (vs(d, "issue_date"), vs(d, "expiry_date"));
    if !exp.is_empty() && !issue.is_empty() && exp < issue {
        return Err(bad("Ngày hết hạn phải sau ngày cấp"));
    }
    if vi(t, "has_expiry").unwrap_or(0) != 0 && exp.is_empty() {
        return Err(bad(format!("{} là loại có thời hạn: cần nhập ngày hết hạn", vs(t, "name"))));
    }
    Ok(())
}
fn type_values(data: Vec<(&'static str, Value)>) -> Vec<(&'static str, Value)> {
    data.into_iter()
        .filter(|(k, v)| !(v.is_null() && *k != "note"))
        .map(|(k, v)| if k == "code" { (k, json!(v.as_str().unwrap_or("").to_uppercase())) } else { (k, v) })
        .collect()
}
async fn check_type_code(svc: &HrmService, data: &[(&'static str, Value)], except: i64) -> Result<(), Response> {
    let Some(code) = data.iter().find(|(k, _)| *k == "code").and_then(|(_, v)| v.as_str()) else { return Ok(()) };
    if code.is_empty() || !code.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-')) {
        return Err(bad_r("Mã loại chỉ gồm chữ không dấu, số và . -"));
    }
    if e(svc.exists("SELECT 1 AS x FROM hrm_doc_types WHERE code = ? AND id <> ? AND deleted_at IS NULL", &[json!(code), json!(except)]).await)? {
        return Err(bad_r(format!("Mã loại giấy tờ {code} đã tồn tại")));
    }
    Ok(())
}
pub(super) async fn type_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let all = q.get("all").map(String::as_str) == Some("1") && HrmService::can_manage(&u);
    ok(json!(e(svc.rows(
        &format!("SELECT t.*, (SELECT COUNT(*) FROM hrm_documents d WHERE d.type_id = t.id AND d.deleted_at IS NULL) AS doc_count FROM hrm_doc_types t WHERE t.deleted_at IS NULL {} ORDER BY t.sort_order, t.id", if all { "" } else { "AND t.active = 1" }),
        &[],
    ).await)?))
}
pub(super) async fn type_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let mut data = type_values(validate(&body, &type_rules(true), false).map_err(bad_r)?);
    check_type_code(&svc, &data, 0).await?;
    let name = data.iter().find(|(k, _)| *k == "name").and_then(|(_, v)| v.as_str()).unwrap_or("").to_string();
    if !data.iter().any(|(k, _)| *k == "remind_days") {
        data.push(("remind_days", json!(0)));
    }
    let t = now_str();
    data.extend([("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t))]);
    let id = e(svc.insert_row("hrm_doc_types", &data).await)?;
    svc.audit(Some(u.id), "hrm.doc_type.create", "hrm_doc_type", Some(id), &format!("Thêm loại giấy tờ: {name}"), None).await;
    ok(json!({ "id": id }))
}
pub(super) async fn type_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let id = id_param(&rid)?;
    let t = e(svc.doc_type(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy loại giấy tờ")))?;
    let data = type_values(validate(&body, &type_rules(true), true).map_err(bad_r)?);
    check_type_code(&svc, &data, id).await?;
    e(svc.update_row("hrm_doc_types", id, &data).await)?;
    svc.audit(Some(u.id), "hrm.doc_type.update", "hrm_doc_type", Some(id), &format!("Sửa loại giấy tờ: {}", vs(&t, "name")), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn type_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let id = id_param(&rid)?;
    let t = e(svc.doc_type(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy loại giấy tờ")))?;
    let used = e(svc.count("SELECT COUNT(*) FROM hrm_documents WHERE type_id = ? AND deleted_at IS NULL", &[json!(id)]).await)?;
    if used > 0 {
        return Err(bad_r(format!("Loại giấy tờ đang có {used} giấy tờ: hãy ngừng sử dụng thay vì xóa")));
    }
    e(svc.update_row("hrm_doc_types", id, &[("deleted_at", json!(now_str()))]).await)?;
    svc.audit(Some(u.id), "hrm.doc_type.delete", "hrm_doc_type", Some(id), &format!("Xóa loại giấy tờ: {}", vs(&t, "name")), None).await;
    ok(json!({ "ok": true }))
}

const DOC_SELECT: &str = "SELECT d.*, t.code AS type_code, t.name AS type_name, t.has_expiry, t.remind_days, t.hidden_from_self AS type_hidden, \
    (SELECT COUNT(*) FROM files f WHERE f.entity = 'hrm_document' AND f.entity_id = d.id AND f.deleted_at IS NULL) AS file_count";
fn decorate_doc(d: &mut Value) {
    let exp = vs(d, "expiry_date");
    let left = (!exp.is_empty()).then(|| days_between(&today_str(), &exp));
    let status = match left {
        None => "noexpiry",
        Some(l) if l < 0 => "expired",
        Some(l) if l <= vi(d, "remind_days").unwrap_or(0) => "expiring",
        _ => "valid",
    };
    d["days_left"] = json!(left);
    d["status"] = json!(status);
}
pub(super) async fn doc_of_person(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let hr = HrmService::has_sensitive(&u);
    if !hr && uid != u.id {
        return Err(into_resp(forbidden("Chỉ chính chủ và cán bộ tổ chức – nhân sự xem được giấy tờ")));
    }
    let mut rows = e(svc.rows(&format!("{DOC_SELECT} FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id WHERE d.user_id = ? AND d.deleted_at IS NULL ORDER BY t.sort_order, d.issue_date DESC, d.id DESC"), &[json!(uid)]).await)?;
    rows.retain(|d| hr || (vi(d, "hidden_from_self").unwrap_or(0) == 0 && vi(d, "type_hidden").unwrap_or(0) == 0));
    rows.iter_mut().for_each(decorate_doc);
    let pending = e(svc.rows("SELECT id, action, target_id, summary, created_at FROM hrm_change_requests WHERE user_id = ? AND kind = 'document' AND status = 'pending' AND deleted_at IS NULL ORDER BY id", &[json!(uid)]).await)?;
    ok(json!({ "rows": rows, "pending": pending, "can": { "manage": hr, "request": uid == u.id && !hr } }))
}
fn note_of(body: &Value) -> Option<String> {
    body.get("request_note").and_then(Value::as_str).filter(|s| !s.is_empty()).map(String::from)
}
pub(super) async fn doc_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    let owner = e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let hr = HrmService::has_sensitive(&u);
    if !hr && uid != u.id {
        return Err(into_resp(forbidden("Bạn chỉ được bổ sung giấy tờ của chính mình")));
    }
    let mut data = doc_values(validate(&body, &doc_rules(true), false).map_err(bad_r)?);
    let t = e(svc.doc_type(data_i64(&data, "type_id")).await)?.filter(|t| vi(t, "active").unwrap_or(0) != 0).ok_or_else(|| bad_r("Loại giấy tờ không tồn tại hoặc đã ngừng sử dụng"))?;
    e(check_doc(&Value::Object(as_map(&data)), Some(&t)))?;
    let files = file_ids(&body);
    if hr {
        let id = e(svc.apply_document(u.id, uid, "create", None, &Value::Object(as_map(&data)), None, &files).await)?;
        svc.audit(Some(u.id), "hrm.document.create", "user", Some(uid), &format!("Thêm giấy tờ cho {}: {}", vs(&owner, "full_name"), vs(&t, "name")), None).await;
        return ok(json!({ "id": id, "request_id": null }));
    }
    data.retain(|(k, _)| *k != "hidden_from_self");
    let req = e(svc.create_document_request(&u, uid, "create", None, &Value::Object(as_map(&data)), note_of(&body), &files).await)?;
    ok(json!({ "id": null, "request_id": req }))
}
async fn load_doc(svc: &HrmService, u: &User, rid: &str) -> Result<Value, Response> {
    let id = id_param(rid)?;
    let missing = || into_resp(not_found("Không tìm thấy giấy tờ"));
    let d = e(svc.get_document(id).await)?.ok_or_else(missing)?;
    if !e(svc.can_view_document(u, &d).await)? {
        return Err(missing());
    }
    Ok(d)
}
pub(super) async fn doc_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    let d = load_doc(&svc, &u, &rid).await?;
    let id = vi(&d, "id").unwrap_or(0);
    let mut row = e(svc.row(&format!("{DOC_SELECT} FROM hrm_documents d JOIN hrm_doc_types t ON t.id = d.type_id WHERE d.id = ?"), &[json!(id)]).await)?.unwrap_or(d);
    decorate_doc(&mut row);
    row["files"] = json!(e(svc.files_of("hrm_document", id).await)?);
    row["can"] = json!({ "manage": HrmService::has_sensitive(&u) });
    ok(row)
}
pub(super) async fn doc_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let doc = load_doc(&svc, &u, &rid).await?;
    let (id, uid) = (vi(&doc, "id").unwrap_or(0), vi(&doc, "user_id").unwrap_or(0));
    let mut data = doc_values(validate(&body, &doc_rules(true), true).map_err(bad_r)?);
    let files = file_ids(&body);
    if HrmService::has_sensitive(&u) {
        e(svc.apply_document(u.id, uid, "update", Some(id), &Value::Object(as_map(&data)), None, &files).await)?;
        svc.audit(Some(u.id), "hrm.document.update", "user", Some(uid), &format!("Sửa giấy tờ #{id}"), None).await;
        return ok(json!({ "ok": true, "request_id": null }));
    }
    if uid != u.id {
        return Err(into_resp(forbidden("Bạn chỉ được đề nghị sửa giấy tờ của chính mình")));
    }
    data.retain(|(k, _)| *k != "hidden_from_self");
    let req = e(svc.create_document_request(&u, uid, "update", Some(id), &Value::Object(as_map(&data)), note_of(&body), &files).await)?;
    ok(json!({ "ok": true, "request_id": req }))
}
pub(super) async fn doc_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let doc = load_doc(&svc, &u, &rid).await?;
    let (id, uid) = (vi(&doc, "id").unwrap_or(0), vi(&doc, "user_id").unwrap_or(0));
    e(svc.apply_document(u.id, uid, "delete", Some(id), &json!({}), None, &[]).await)?;
    svc.audit(Some(u.id), "hrm.document.delete", "user", Some(uid), &format!("Xóa giấy tờ #{id}"), None).await;
    ok(json!({ "ok": true }))
}
async fn list_docs(svc: &HrmService, q: &HashMap<String, String>) -> R<Vec<Value>> {
    let mut wh: Vec<String> = vec!["d.deleted_at IS NULL".into(), "u.deleted_at IS NULL".into(), "t.deleted_at IS NULL".into()];
    let mut b: Vec<Value> = vec![];
    if q.get("include_inactive").map(String::as_str) != Some("1") {
        wh.push("u.status = 'active'".into());
    }
    for (k, col) in [("type_id", "d.type_id"), ("user_id", "d.user_id")] {
        if let Some(n) = q_id(q, k) {
            wh.push(format!("{col} = ?"));
            b.push(json!(n));
        }
    }
    if let Some(d) = q_id(q, "department_id") {
        let tree = platform_core::scope::dept_tree(&svc.db).await.map_err(db_err)?;
        let ids: Vec<i64> = platform_core::scope::with_descendants(&[d], &tree).into_iter().collect();
        wh.push(format!("u.department_id IN ({})", marks(ids.len())));
        b.extend(ids.iter().map(|i| json!(i)));
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        wh.push("(u.full_name LIKE ? OR t.name LIKE ? OR u.username LIKE ?)".into());
        b.extend((0..3).map(|_| json!(format!("%{s}%"))));
    }
    let mut rows = svc.rows(
        &format!(
            "{DOC_SELECT}, u.full_name, u.username, u.employee_code, dp.name AS department_name FROM hrm_documents d JOIN users u ON u.id = d.user_id \
             LEFT JOIN departments dp ON dp.id = u.department_id JOIN hrm_doc_types t ON t.id = d.type_id WHERE {} \
             ORDER BY CASE WHEN d.expiry_date IS NULL THEN 1 ELSE 0 END, d.expiry_date, u.full_name",
            wh.join(" AND ")
        ),
        &b,
    ).await?;
    rows.iter_mut().for_each(decorate_doc);
    if let Some(days) = q_id(q, "days") {
        rows.retain(|d| d["days_left"].as_i64().is_some_and(|l| l >= 0 && l <= days));
    }
    if let Some(s) = q.get("status").filter(|s| matches!(s.as_str(), "expiring" | "expired" | "valid" | "noexpiry")) {
        rows.retain(|d| d["status"].as_str() == Some(s));
    }
    Ok(rows)
}
pub(super) async fn doc_list(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if let Err(r) = need_sensitive(&u) {
        return r;
    }
    if wants_xlsx(&q) {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match doc_list_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn doc_list_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let rows = e(list_docs(&svc, &q).await)?;
    if q.get("format").map(String::as_str) == Some("csv") {
        svc.audit(Some(u.id), "hrm.document.export", "hrm_document", None, &format!("Xuất danh sách giấy tờ nhân sự ({} dòng)", rows.len()), None).await;
        let out = rows
            .iter()
            .enumerate()
            .map(|(i, x)| {
                let code = Some(vs(x, "employee_code")).filter(|s| !s.is_empty()).unwrap_or_else(|| vs(x, "username"));
                let status = match vs(x, "status").as_str() { "expiring" => "Sắp hết hạn", "expired" => "Đã hết hạn", "valid" => "Còn hạn", _ => "Không thời hạn" };
                [(i + 1).to_string(), code, vs(x, "full_name"), vs(x, "department_name"), vs(x, "type_name"), vs(x, "doc_no"), fmt_d_vn(&vs(x, "issue_date")), vs(x, "issue_place"),
                 fmt_d_vn(&vs(x, "expiry_date")), x["days_left"].as_i64().map(|n| n.to_string()).unwrap_or_default(), status.to_string(), vi(x, "file_count").unwrap_or(0).to_string(), vs(x, "note")]
                    .into_iter().map(csv_safe).collect()
            })
            .collect();
        return Ok(csv_response(&format!("giay-to-nhan-su-{}.csv", today_str()), &["STT", "Mã nhân sự", "Họ và tên", "Phòng", "Loại giấy tờ", "Số hiệu", "Ngày cấp", "Nơi cấp", "Ngày hết hạn", "Còn (ngày)", "Tình trạng", "Số tệp", "Ghi chú"], out));
    }
    let mut base = q.clone();
    base.remove("status");
    base.remove("days");
    let mut counts = json!({ "expiring": 0, "expired": 0, "valid": 0, "noexpiry": 0 });
    for d in e(list_docs(&svc, &base).await)? {
        let s = vs(&d, "status");
        counts[&s] = json!(counts[&s].as_i64().unwrap_or(0) + 1);
    }
    let page = q_id(&q, "page").unwrap_or(1);
    let size = q_id(&q, "size").unwrap_or(50).min(500);
    let total = rows.len();
    let skip = usize::try_from((page - 1).saturating_mul(size)).unwrap_or(usize::MAX);
    let rows: Vec<Value> = rows.into_iter().skip(skip).take(size as usize).collect();
    ok(json!({ "rows": rows, "total": total, "page": page, "size": size, "counts": counts }))
}
/// Tải lên nhiều tệp tên dạng “mãNV_mãLoại[_…].đuôi”; `dry_run` chỉ nhận diện.
pub(super) async fn doc_bulk(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let ids = file_ids(&body);
    if ids.is_empty() {
        return Err(bad_r("Chưa chọn tệp"));
    }
    if ids.len() > 300 {
        return Err(bad_r("Tối đa 300 tệp mỗi lần"));
    }
    let mut binds: Vec<Value> = ids.iter().map(|i| json!(i)).collect();
    binds.push(json!(u.id));
    let files = e(svc.rows(&format!("SELECT id, original_name FROM files WHERE id IN ({}) AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", marks(ids.len())), &binds).await)?;
    let types: HashMap<String, Value> = e(svc.rows("SELECT * FROM hrm_doc_types WHERE deleted_at IS NULL AND active = 1", &[]).await)?.into_iter().map(|t| (vs(&t, "code").to_uppercase(), t)).collect();
    let mut users: HashMap<String, Value> = HashMap::new();
    for x in e(svc.rows("SELECT id, username, employee_code, full_name FROM users WHERE deleted_at IS NULL", &[]).await)? {
        users.insert(vs(&x, "username").to_uppercase(), x.clone());
        if !vs(&x, "employee_code").is_empty() {
            users.insert(vs(&x, "employee_code").to_uppercase(), x);
        }
    }
    let mut items: Vec<Value> = files
        .iter()
        .map(|f| {
            let name = vs(f, "original_name");
            let base = std::path::Path::new(&name).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
            let parts: Vec<&str> = base.split('_').map(str::trim).filter(|s| !s.is_empty()).collect();
            let who = parts.first().and_then(|p| users.get(&p.to_uppercase()));
            let ty = parts.get(1).and_then(|p| types.get(&p.to_uppercase()));
            let error = if parts.len() < 2 {
                Some("Tên tệp chưa đúng dạng mãNV_mãLoại".to_string())
            } else if who.is_none() {
                Some(format!("Không tìm thấy nhân sự mã {}", parts[0]))
            } else if ty.is_none() {
                Some(format!("Không có loại giấy tờ mã {}", parts[1]))
            } else {
                None
            };
            json!({ "file_id": f["id"], "file_name": name, "user_id": who.map(|x| x["id"].clone()), "user_name": who.map(|x| x["full_name"].clone()),
                    "type_id": ty.map(|x| x["id"].clone()), "type_name": ty.map(|x| x["name"].clone()), "has_expiry": ty.is_some_and(|x| vi(x, "has_expiry").unwrap_or(0) != 0), "error": error })
        })
        .collect();
    for id in &ids {
        if !files.iter().any(|f| vi(f, "id") == Some(*id)) {
            items.push(json!({ "file_id": id, "file_name": format!("#{id}"), "error": "Tệp không hợp lệ hoặc đã được gắn" }));
        }
    }
    let good: Vec<Value> = items.iter().filter(|x| x["error"].is_null()).cloned().collect();
    let failed = items.len() - good.len();
    if matches!(body.get("dry_run"), Some(Value::Bool(true))) || body.get("dry_run").and_then(to_i64) == Some(1) {
        return ok(json!({ "items": items, "matched": good.len(), "failed": failed }));
    }
    let mut groups: Vec<((i64, i64), Vec<&Value>)> = vec![];
    for it in &good {
        let key = (vi(it, "user_id").unwrap_or(0), vi(it, "type_id").unwrap_or(0));
        match groups.iter_mut().find(|g| g.0 == key) {
            Some(g) => g.1.push(it),
            None => groups.push((key, vec![it])),
        }
    }
    let mut created = vec![];
    for ((uid, type_id), list) in groups {
        let t = now_str();
        let id = e(svc.insert_row("hrm_documents", &[
            ("user_id", json!(uid)), ("type_id", json!(type_id)), ("note", json!("Tải lên hàng loạt: bổ sung số hiệu, ngày cấp, ngày hết hạn")),
            ("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t)),
        ]).await)?;
        let fids: Vec<i64> = list.iter().filter_map(|x| vi(x, "file_id")).collect();
        e(svc.attach_own(u.id, &fids, "hrm_document", id).await)?;
        created.push(json!({ "id": id, "user_id": uid, "user_name": list[0]["user_name"], "type_name": list[0]["type_name"], "files": list.len(), "needs_expiry": list[0]["has_expiry"] }));
    }
    svc.audit(Some(u.id), "hrm.document.bulk", "hrm_document", None, &format!("Tải lên hàng loạt giấy tờ: {} giấy tờ từ {} tệp", created.len(), good.len()), None).await;
    ok(json!({ "items": items, "created": created, "matched": good.len(), "failed": failed }))
}
pub(super) async fn doc_reminders_run(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let sent = e(svc.run_doc_reminders().await)?;
    svc.audit(Some(u.id), "hrm.document.remind", "settings", None, &format!("Chạy nhắc giấy tờ: {sent} giấy tờ"), None).await;
    ok(json!({ "sent": sent }))
}

// ── Quyết định ───────────────────────────────────────────────────────────────────────────────
#[derive(Clone, Copy, PartialEq)]
enum Sal {
    No,
    Step,
    Tnvk,
}
#[derive(Clone, Copy)]
struct Dk {
    key: &'static str,
    label: &'static str,
    fields: &'static [&'static str],
    work: bool,
    salary: Sal,
    hire: bool,
    reward: Option<&'static str>,
    terminate: Option<&'static str>,
    /// `Some("")` = hình thức theo `leave_kind`; `Some(k)` = cố định.
    leave: Option<&'static str>,
}
const DK: Dk = Dk { key: "", label: "", fields: &[], work: false, salary: Sal::No, hire: false, reward: None, terminate: None, leave: None };
const PAY: &[&str] = &["rank_title", "rank_code", "salary_step", "salary_coef"];
const REW: &[&str] = &["reward_form", "reward_level", "reward_reason"];
const DECISION_KINDS: &[Dk] = &[
    Dk { key: "tuyen_dung", label: "Tuyển dụng, tiếp nhận", fields: &["department_id", "title", "position_id", "job_position_id", "staff_type", "rank_title", "rank_code", "salary_step", "salary_coef"], work: true, salary: Sal::Step, hire: true, ..DK },
    Dk { key: "bo_nhiem", label: "Bổ nhiệm", fields: &["department_id", "title", "position_id", "job_position_id", "position_allowance"], work: true, ..DK },
    Dk { key: "dieu_dong", label: "Điều động, luân chuyển", fields: &["department_id", "title", "position_id", "job_position_id"], work: true, ..DK },
    Dk { key: "nang_luong", label: "Nâng bậc lương thường xuyên", fields: PAY, salary: Sal::Step, ..DK },
    Dk { key: "nang_luong_truoc_han", label: "Nâng bậc lương trước thời hạn", fields: PAY, salary: Sal::Step, ..DK },
    Dk { key: "tnvk", label: "Phụ cấp thâm niên vượt khung", fields: &["seniority_pct"], salary: Sal::Tnvk, ..DK },
    Dk { key: "khen_thuong", label: "Khen thưởng", fields: REW, reward: Some("reward"), ..DK },
    Dk { key: "ky_luat", label: "Kỷ luật", fields: &["reward_form", "reward_level", "reward_reason", "raise_delay_months"], reward: Some("discipline"), ..DK },
    Dk { key: "thoi_viec", label: "Thôi việc", fields: &["leave_reason_id"], terminate: Some("resigned"), ..DK },
    Dk { key: "nghi_huu", label: "Nghỉ hưu", fields: &["leave_reason_id"], terminate: Some("retired"), ..DK },
    Dk { key: "tam_hoan", label: "Tạm hoãn, nghỉ không lương", fields: &["leave_kind"], leave: Some(""), ..DK },
    Dk { key: "thai_san", label: "Nghỉ thai sản", leave: Some("thai_san"), ..DK },
];
const DEC_KEYS: &[&str] = &["tuyen_dung", "bo_nhiem", "dieu_dong", "nang_luong", "nang_luong_truoc_han", "tnvk", "khen_thuong", "ky_luat", "thoi_viec", "nghi_huu", "tam_hoan", "thai_san"];
const DEC_STATUS: &[(&str, &str)] = &[("draft", "Chờ trình"), ("submitted", "Chờ duyệt"), ("pending", "Chờ hiệu lực"), ("applied", "Đã áp dụng"), ("cancelled", "Đã hủy")];
const LEAVE_KINDS: &[(&str, &str)] = &[("thai_san", "Nghỉ thai sản"), ("om_dai", "Nghỉ ốm dài ngày"), ("khong_luong", "Nghỉ không lương"), ("tam_hoan", "Tạm hoãn hợp đồng"), ("khac", "Tạm nghỉ khác")];
const LEAVE_KEYS: &[&str] = &["thai_san", "om_dai", "khong_luong", "tam_hoan", "khac"];
const LEAVE_STATUS: &[(&str, &str)] = &[("scheduled", "Sắp nghỉ"), ("on_leave", "Đang nghỉ"), ("returned", "Đã trở lại làm việc"), ("cancelled", "Đã hủy")];
fn dec_kind(k: &str) -> Option<Dk> {
    DECISION_KINDS.iter().find(|x| x.key == k).copied()
}
fn obj(list: &[(&str, &str)]) -> Value {
    Value::Object(list.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
fn change_rules() -> Vec<Rule> {
    vec![
        r("department_id", "Phòng", Ty::Int(1, NOLIM), false), r("title", "Chức vụ", Ty::S(200), false), r("position_id", "Chức danh", Ty::Int(1, NOLIM), false),
        r("job_position_id", "Vị trí việc làm", Ty::Int(1, NOLIM), false), r("staff_type", "Loại nhân sự", Ty::Enum(ST_KEYS), false),
        r("rank_title", "Chức danh nghề nghiệp / ngạch", Ty::S(200), false), r("rank_code", "Mã ngạch", Ty::S(30), false), r("salary_step", "Bậc", Ty::Int(0, 30), false),
        r("salary_coef", "Hệ số lương", Ty::Num(0.0, 20.0), false), r("position_allowance", "Phụ cấp chức vụ", Ty::Num(0.0, 5.0), false),
        r("seniority_pct", "% thâm niên vượt khung", Ty::Num(0.0, 100.0), false), r("reward_form", "Hình thức", Ty::S(300), false), r("reward_level", "Cấp quyết định", Ty::S(200), false),
        r("reward_reason", "Thành tích / lý do", Ty::S(2000), false), r("raise_delay_months", "Kéo dài thời hạn nâng lương (tháng)", Ty::Int(0, 60), false),
        r("leave_reason_id", "Lý do nghỉ việc", Ty::Int(1, NOLIM), false), r("leave_kind", "Hình thức tạm nghỉ", Ty::Enum(LEAVE_KEYS), false),
    ]
}
fn dec_rules() -> Vec<Rule> {
    vec![
        r("user_id", "Nhân sự", Ty::Int(1, NOLIM), true), r("kind", "Loại quyết định", Ty::Enum(DEC_KEYS), true), r("decision_no", "Số quyết định", Ty::S(100), false),
        r("signed_date", "Ngày ký", Ty::Date, false), r("effective_date", "Ngày hiệu lực", Ty::Date, true), r("end_date", "Đến ngày", Ty::Date, false),
        r("signer", "Người ký", Ty::S(200), false), r("content", "Nội dung", Ty::S(5000), false),
    ]
}
/// Kiểm body quyết định → (các cột, đối tượng gộp kèm `changes`).
fn dec_input(body: &Value) -> Result<(Vec<(&'static str, Value)>, Value), Response> {
    let data = validate(body, &dec_rules(), false).map_err(bad_r)?;
    let data: Vec<(&'static str, Value)> = data.into_iter().map(|(k, v)| if v.as_str() == Some("") { (k, Value::Null) } else { (k, v) }).collect();
    let changes = match body.get("changes") {
        None | Some(Value::Null) => json!({}),
        Some(v @ Value::Object(_)) => v.clone(),
        Some(_) => return Err(bad_r("Nội dung thay đổi không hợp lệ")),
    };
    let mut merged = as_map(&data);
    merged.insert("changes".into(), changes);
    Ok((data, Value::Object(merged)))
}
fn dec_meta() -> Value {
    let kinds: Map<String, Value> = DECISION_KINDS.iter().map(|k| (k.key.to_string(), json!({ "label": k.label, "fields": k.fields, "needs_end": k.leave.is_some() }))).collect();
    json!({ "kinds": kinds, "status": obj(DEC_STATUS), "leave_kinds": obj(LEAVE_KINDS), "leave_status": obj(LEAVE_STATUS) })
}
pub(super) async fn dec_meta_get(AuthUser(_u): AuthUser) -> Out {
    ok(dec_meta())
}
/// Phạm vi danh sách: toàn cơ quan / phòng phụ trách + của mình / chỉ của mình.
fn scope_where(u: &User) -> (Vec<String>, Vec<Value>) {
    let mut wh: Vec<String> = vec!["x.deleted_at IS NULL".into(), "u.deleted_at IS NULL".into()];
    let mut b = vec![];
    if let Some(ids) = HrmService::scope_dept_ids(u) {
        if ids.is_empty() {
            wh.push("x.user_id = ?".into());
        } else {
            wh.push(format!("(u.department_id IN ({}) OR x.user_id = ?)", marks(ids.len())));
            b.extend(ids.iter().map(|i| json!(i)));
        }
        b.push(json!(u.id));
    }
    (wh, b)
}
pub(super) async fn dec_list(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if wants_xlsx(&q) {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match dec_list_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn dec_list_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let (mut wh, mut b) = scope_where(&u);
    let (w0, b0) = (wh.join(" AND "), b.clone());
    for (key, ok_value) in [("status", q.get("status").is_some_and(|v| !label_of(DEC_STATUS, v).is_empty())), ("kind", q.get("kind").is_some_and(|v| dec_kind(v).is_some()))] {
        if ok_value {
            wh.push(format!("x.{key} = ?"));
            b.push(json!(q[key]));
        }
    }
    if let Some(n) = q_id(&q, "user_id") {
        wh.push("x.user_id = ?".into());
        b.push(json!(n));
    }
    for (k, op) in [("from", ">="), ("to", "<=")] {
        if let Some(d) = q.get(k).filter(|s| !s.is_empty()) {
            wh.push(format!("x.effective_date {op} ?"));
            b.push(json!(d.chars().take(10).collect::<String>()));
        }
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        wh.push("(u.full_name LIKE ? OR x.decision_no LIKE ?)".into());
        b.extend([json!(format!("%{s}%")), json!(format!("%{s}%"))]);
    }
    let raw = e(svc.rows(
        &format!(
            "SELECT x.*, u.full_name AS user_name, d.name AS department_name FROM hrm_decisions x JOIN users u ON u.id = x.user_id LEFT JOIN departments d ON d.id = u.department_id \
             WHERE {} ORDER BY CASE x.status WHEN 'pending' THEN 0 ELSE 1 END, CASE x.status WHEN 'pending' THEN x.effective_date END, x.effective_date DESC, x.id DESC LIMIT 1000",
            wh.join(" AND ")
        ),
        &b,
    ).await)?;
    let mut rows = vec![];
    for d in raw {
        rows.push(e(svc.present_decision(d).await)?);
    }
    if q.get("format").map(String::as_str) == Some("csv") {
        let out = rows
            .iter()
            .map(|x| {
                [vs(x, "user_name"), vs(x, "department_name"), vs(x, "kind_label"), vs(x, "decision_no"), fmt_d_vn(&vs(x, "signed_date")), fmt_d_vn(&vs(x, "effective_date")), fmt_d_vn(&vs(x, "end_date")),
                 vs(x, "signer"), vs(x, "status_label"), vs(x, "apply_log"), vs(x, "content")]
                    .into_iter().map(csv_safe).collect()
            })
            .collect();
        return Ok(csv_response(&format!("quyet-dinh-nhan-su-{}.csv", today_str()), &["Nhân sự", "Phòng", "Loại quyết định", "Số quyết định", "Ngày ký", "Ngày hiệu lực", "Đến ngày", "Người ký", "Trạng thái", "Kết quả áp dụng", "Nội dung"], out));
    }
    let mut counts = json!({ "pending": 0, "applied": 0, "cancelled": 0 });
    for c in e(svc.rows(&format!("SELECT x.status, COUNT(*) AS n FROM hrm_decisions x JOIN users u ON u.id = x.user_id WHERE {w0} GROUP BY x.status"), &b0).await)? {
        counts[vs(&c, "status")] = c["n"].clone();
    }
    let mut out = dec_meta();
    out["rows"] = json!(rows);
    out["counts"] = counts;
    out["can_manage"] = json!(HrmService::can_manage(&u));
    ok(out)
}
pub(super) async fn dec_of_person(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    load_user(&svc, &u, uid).await?;
    let mut rows = vec![];
    for d in e(svc.rows("SELECT * FROM hrm_decisions WHERE user_id = ? AND deleted_at IS NULL ORDER BY effective_date DESC, id DESC", &[json!(uid)]).await)? {
        rows.push(e(svc.present_decision(d).await)?);
    }
    ok(json!(rows))
}
pub(super) async fn decision_of(svc: &HrmService, rid: &str) -> Result<Value, Response> {
    let id = id_param(rid)?;
    e(svc.get_decision(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy quyết định")))
}
/// Thẻ nhân sự trong chi tiết quyết định: chỉ tập trường tối thiểu — KHÔNG trả nguyên hàng người dùng
/// (điện thoại, thư, ngày sinh, tên đăng nhập, quản lý trực tiếp…).
fn decision_user(user: &Value) -> Value {
    let mut o = Map::new();
    for k in ["id", "full_name", "department_id", "department_name", "title"] {
        o.insert(k.into(), user.get(k).cloned().unwrap_or(Value::Null));
    }
    Value::Object(o)
}
pub(super) async fn dec_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(rid): Path<String>) -> Out {
    let d = decision_of(&svc, &rid).await?;
    let (id, uid) = (vi(&d, "id").unwrap_or(0), vi(&d, "user_id").unwrap_or(0));
    let user = e(svc.user_row(uid).await)?.filter(|x| HrmService::can_view_profile(&u, x)).ok_or_else(|| into_resp(not_found("Không tìm thấy quyết định")))?;
    let mut out = e(svc.present_decision(d).await)?;
    out["user"] = decision_user(&user);
    out["files"] = json!(e(svc.files_of("hrm_decision", id).await)?);
    out["can_manage"] = json!(HrmService::can_manage(&u));
    ok(out)
}
pub(super) async fn dec_create(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let (mut data, merged) = dec_input(&body)?;
    let uid = vi(&merged, "user_id").unwrap_or(0);
    let owner = e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let ch = e(svc.normalize_decision(&merged).await)?;
    let t = now_str();
    // Bật duyệt quyết định thì lập mới ở "Chờ trình"; chỉ "Chờ hiệu lực" (đã duyệt) mới được áp dụng.
    let needs_approval = svc.approval_cfg().await.0;
    data.extend([("changes", json!(ch.to_string())), ("status", json!(if needs_approval { "draft" } else { "pending" })), ("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t))]);
    let id = e(svc.insert_row("hrm_decisions", &data).await)?;
    e(svc.attach_own(u.id, &file_ids(&body), "hrm_decision", id).await)?;
    let (no, eff) = (vs(&merged, "decision_no"), vs(&merged, "effective_date"));
    let label = dec_kind(&vs(&merged, "kind")).map_or("", |k| k.label);
    svc.audit(Some(u.id), "hrm.decision.create", "hrm_decision", Some(id), &format!("Lập quyết định {} cho {}{}, hiệu lực {}", label.to_lowercase(), vs(&owner, "full_name"), if no.is_empty() { String::new() } else { format!(" (số {no})") }, fmt_d_vn(&eff)), None).await;
    let mut log = Value::Null;
    if !needs_approval && eff <= today_str() && body.get("apply_now") != Some(&json!(false)) {
        let dec = e(svc.get_decision(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy quyết định")))?;
        log = json!(e(svc.apply_decision(&st.events, &dec, Some(u.id)).await)?);
    }
    ok(json!({ "id": id, "applied": !log.is_null(), "log": log, "needs_approval": needs_approval }))
}
pub(super) async fn dec_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let dec = decision_of(&svc, &rid).await?;
    if !["draft", "pending"].contains(&vs(&dec, "status").as_str()) {
        return Err(bad_r("Chỉ sửa được quyết định chưa có hiệu lực và không đang chờ duyệt"));
    }
    let mut merged = dec.as_object().cloned().unwrap_or_default();
    merged.insert("changes".into(), parse_json(dec["changes"].as_str(), json!({})));
    for (k, v) in body.as_object().cloned().unwrap_or_default() {
        if k != "user_id" && !(k == "kind" && v.as_str().is_none_or(str::is_empty)) {
            merged.insert(k, v);
        }
    }
    let (mut data, merged) = dec_input(&Value::Object(merged))?;
    let ch = e(svc.normalize_decision(&merged).await)?;
    data.retain(|(k, _)| *k != "user_id");
    data.push(("changes", json!(ch.to_string())));
    let id = vi(&dec, "id").unwrap_or(0);
    e(svc.update_row("hrm_decisions", id, &data).await)?;
    // Sửa nội dung sau khi duyệt thì phải trình lại.
    if svc.approval_cfg().await.0 {
        e(svc.exec("UPDATE hrm_decisions SET status = 'draft', approved_at = NULL WHERE id = ? AND status = 'pending'", &[json!(id)]).await)?;
    }
    svc.audit(Some(u.id), "hrm.decision.update", "hrm_decision", Some(id), &format!("Sửa quyết định #{id}"), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn dec_apply(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let dec = decision_of(&svc, &rid).await?;
    if vs(&dec, "status") != "pending" {
        return Err(bad_r("Quyết định đã được áp dụng hoặc đã hủy"));
    }
    let eff = vs(&dec, "effective_date");
    if eff > today_str() {
        return Err(bad_r(format!("Quyết định có hiệu lực từ {}: hệ thống tự áp dụng lúc 07:00 ngày hiệu lực", fmt_d_vn(&eff))));
    }
    let log = e(svc.apply_decision(&st.events, &dec, Some(u.id)).await)?;
    let id = vi(&dec, "id").unwrap_or(0);
    svc.audit(Some(u.id), "hrm.decision.apply", "hrm_decision", Some(id), &format!("Áp dụng quyết định #{id}: {}", log.join("; ")), None).await;
    ok(json!({ "ok": true, "log": log }))
}
pub(super) async fn dec_cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let dec = decision_of(&svc, &rid).await?;
    let refuse = "Chỉ hủy được quyết định chưa có hiệu lực. Quyết định đã áp dụng: lập quyết định khác để điều chỉnh.";
    if !["draft", "submitted", "pending"].contains(&vs(&dec, "status").as_str()) {
        return Err(bad_r(refuse));
    }
    let reason = body.get("reason").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty() && s.chars().count() <= 2000).ok_or_else(|| bad_r("Lý do hủy là bắt buộc (tối đa 2000 ký tự)"))?;
    let id = vi(&dec, "id").unwrap_or(0);
    let t = now_str();
    if e(svc.exec("UPDATE hrm_decisions SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ? AND status IN ('draft','submitted','pending')", &[json!(t), json!(reason), json!(t), json!(id)]).await)? == 0 {
        return Err(bad_r(refuse));
    }
    svc.audit(Some(u.id), "hrm.decision.cancel", "hrm_decision", Some(id), &format!("Hủy quyết định #{id}: {reason}"), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn dec_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let dec = decision_of(&svc, &rid).await?;
    let id = vi(&dec, "id").unwrap_or(0);
    if e(svc.exec("UPDATE hrm_decisions SET deleted_at = ?, updated_at = ? WHERE id = ? AND status <> 'applied'", &[json!(now_str()), json!(now_str()), json!(id)]).await)? == 0 {
        return Err(bad_r("Quyết định đã áp dụng không xóa được"));
    }
    svc.audit(Some(u.id), "hrm.decision.delete", "hrm_decision", Some(id), &format!("Xóa quyết định #{id}"), None).await;
    ok(json!({ "ok": true }))
}
/// Chạy ngay việc áp dụng quyết định đến hạn (bình thường Node chạy tự động 07:00).
pub(super) async fn dec_run(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let due = e(svc.rows("SELECT * FROM hrm_decisions WHERE status = 'pending' AND deleted_at IS NULL AND effective_date <= ? ORDER BY effective_date, id", &[json!(today_str())]).await)?;
    let (mut applied, mut errors) = (0, vec![]);
    for d in due {
        match svc.apply_decision(&st.events, &d, None).await {
            Ok(_) => applied += 1,
            Err((_, m)) => errors.push(json!({ "id": d["id"], "error": m })),
        }
    }
    let started = e(svc.refresh_leaves().await)?;
    if applied > 0 {
        let hr = svc.hr_ids().await;
        svc.notify(&hr, "hrm.decision", &format!("Đã tự cập nhật hồ sơ theo {applied} quyết định nhân sự có hiệu lực"), "", "/hrm/decisions?status=applied", None, None, None).await;
    }
    svc.audit(Some(u.id), "hrm.decision.run", "settings", None, &format!("Chạy áp dụng quyết định đến hạn: {applied} quyết định"), None).await;
    ok(json!({ "applied": applied, "errors": errors, "leaves_started": started }))
}

// ── Tạm nghỉ ─────────────────────────────────────────────────────────────────────────────────
fn leave_rules(req: bool) -> Vec<Rule> {
    vec![
        r("kind", "Hình thức tạm nghỉ", Ty::Enum(LEAVE_KEYS), req), r("start_date", "Ngày bắt đầu", Ty::Date, req),
        r("expected_end", "Ngày dự kiến trở lại", Ty::Date, req), r("note", "Ghi chú", Ty::S(2000), false),
    ]
}
fn present_leave(l: &mut Value) {
    let td = today_str();
    let end = vs(l, "expected_end");
    l["kind_label"] = json!(label_of(LEAVE_KINDS, &vs(l, "kind")));
    l["status_label"] = json!(label_of(LEAVE_STATUS, &vs(l, "status")));
    l["overdue"] = json!(vs(l, "status") == "on_leave" && !end.is_empty() && end < td);
    l["days_left"] = json!((!end.is_empty()).then(|| days_between(&td, &end)));
}
pub(super) async fn leave_list(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if wants_xlsx(&q) {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match leave_list_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn leave_list_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    e(svc.refresh_leaves().await)?;
    let (mut wh, mut b) = scope_where(&u);
    match q.get("status") {
        Some(s) if !label_of(LEAVE_STATUS, s).is_empty() => {
            wh.push("x.status = ?".into());
            b.push(json!(s));
        }
        Some(s) if s == "all" => {}
        _ => wh.push("x.status IN ('scheduled','on_leave')".into()),
    }
    if let Some(k) = q.get("kind").filter(|k| !label_of(LEAVE_KINDS, k).is_empty()) {
        wh.push("x.kind = ?".into());
        b.push(json!(k));
    }
    if let Some(n) = q_id(&q, "user_id") {
        wh.push("x.user_id = ?".into());
        b.push(json!(n));
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        wh.push("u.full_name LIKE ?".into());
        b.push(json!(format!("%{s}%")));
    }
    let mut rows = e(svc.rows(
        &format!(
            "SELECT x.*, u.full_name AS user_name, d.name AS department_name, dc.decision_no FROM hrm_leaves x JOIN users u ON u.id = x.user_id \
             LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN hrm_decisions dc ON dc.id = x.decision_id WHERE {} \
             ORDER BY CASE x.status WHEN 'on_leave' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, x.expected_end, x.id DESC LIMIT 1000",
            wh.join(" AND ")
        ),
        &b,
    ).await)?;
    rows.iter_mut().for_each(present_leave);
    if q.get("format").map(String::as_str) == Some("csv") {
        let out = rows
            .iter()
            .map(|x| {
                [vs(x, "user_name"), vs(x, "department_name"), vs(x, "kind_label"), fmt_d_vn(&vs(x, "start_date")), fmt_d_vn(&vs(x, "expected_end")), fmt_d_vn(&vs(x, "actual_end")), vs(x, "status_label"), vs(x, "decision_no"), vs(x, "note")]
                    .into_iter().map(csv_safe).collect()
            })
            .collect();
        return Ok(csv_response(&format!("tam-nghi-{}.csv", today_str()), &["Nhân sự", "Phòng", "Hình thức", "Từ ngày", "Dự kiến trở lại", "Ngày trở lại", "Trạng thái", "Quyết định", "Ghi chú"], out));
    }
    ok(json!({ "rows": rows, "can_manage": HrmService::can_manage(&u), "kinds": obj(LEAVE_KINDS), "status": obj(LEAVE_STATUS) }))
}
pub(super) async fn leave_of_person(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    load_user(&svc, &u, uid).await?;
    e(svc.refresh_leaves().await)?;
    let mut rows = e(svc.rows("SELECT * FROM hrm_leaves WHERE user_id = ? AND deleted_at IS NULL ORDER BY start_date DESC, id DESC", &[json!(uid)]).await)?;
    rows.iter_mut().for_each(present_leave);
    ok(json!(rows))
}
pub(super) async fn leave_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let uid = id_param(&uid)?;
    let owner = load_user(&svc, &u, uid).await?;
    let mut data = validate(&body, &leave_rules(true), false).map_err(bad_r)?;
    let m = Value::Object(as_map(&data));
    let (start, end, kind) = (vs(&m, "start_date"), vs(&m, "expected_end"), vs(&m, "kind"));
    if end < start {
        return Err(bad_r("Ngày dự kiến trở lại phải sau ngày bắt đầu"));
    }
    if e(svc.exists("SELECT 1 AS x FROM hrm_leaves WHERE user_id = ? AND deleted_at IS NULL AND status IN ('scheduled','on_leave') AND start_date <= ? AND COALESCE(expected_end, '9999-12-31') >= ?", &[json!(uid), json!(end), json!(start)]).await)? {
        return Err(bad_r("Nhân sự đã có kỳ tạm nghỉ trùng thời gian"));
    }
    let on = start <= today_str();
    let t = now_str();
    data.extend([("user_id", json!(uid)), ("status", json!(if on { "on_leave" } else { "scheduled" })), ("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t))]);
    let id = e(svc.insert_row("hrm_leaves", &data).await)?;
    if on {
        e(svc.set_on_leave(uid).await)?;
    }
    svc.audit(Some(u.id), "hrm.leave.create", "user", Some(uid), &format!("Ghi nhận {} cho {} từ {} đến {}", label_of(LEAVE_KINDS, &kind).to_lowercase(), vs(&owner, "full_name"), fmt_d_vn(&start), fmt_d_vn(&end)), None).await;
    ok(json!({ "id": id }))
}
async fn load_leave(svc: &HrmService, u: &User, rid: &str) -> Result<Value, Response> {
    let id = id_param(rid)?;
    let missing = || into_resp(not_found("Không tìm thấy kỳ tạm nghỉ"));
    let l = e(svc.row("SELECT * FROM hrm_leaves WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(missing)?;
    e(svc.user_row(vi(&l, "user_id").unwrap_or(0)).await)?.filter(|x| HrmService::can_view_profile(u, x)).ok_or_else(missing)?;
    Ok(l)
}
pub(super) async fn leave_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let l = load_leave(&svc, &u, &rid).await?;
    if !matches!(vs(&l, "status").as_str(), "scheduled" | "on_leave") {
        return Err(bad_r("Kỳ tạm nghỉ đã kết thúc"));
    }
    let data = validate(&body, &leave_rules(true), true).map_err(bad_r)?;
    let mut merged = l.as_object().cloned().unwrap_or_default();
    merged.extend(as_map(&data));
    let m = Value::Object(merged);
    if !vs(&m, "expected_end").is_empty() && vs(&m, "expected_end") < vs(&m, "start_date") {
        return Err(bad_r("Ngày dự kiến trở lại phải sau ngày bắt đầu"));
    }
    let id = vi(&l, "id").unwrap_or(0);
    e(svc.update_row("hrm_leaves", id, &data).await)?;
    svc.audit(Some(u.id), "hrm.leave.update", "user", vi(&l, "user_id"), &format!("Sửa kỳ tạm nghỉ #{id}"), None).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn leave_return(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let l = load_leave(&svc, &u, &rid).await?;
    if !matches!(vs(&l, "status").as_str(), "scheduled" | "on_leave") {
        return Err(bad_r("Kỳ tạm nghỉ không còn hiệu lực"));
    }
    let data = validate(&body, &[r("return_date", "Ngày trở lại làm việc", Ty::Date, true), r("note", "Ghi chú", Ty::S(2000), false)], false).map_err(bad_r)?;
    let m = Value::Object(as_map(&data));
    let date = vs(&m, "return_date");
    if date < vs(&l, "start_date") {
        return Err(bad_r("Ngày trở lại phải sau ngày bắt đầu tạm nghỉ"));
    }
    let (id, uid) = (vi(&l, "id").unwrap_or(0), vi(&l, "user_id").unwrap_or(0));
    e(svc.update_row("hrm_leaves", id, &[("status", json!("returned")), ("actual_end", json!(date)), ("return_note", m.get("note").cloned().unwrap_or(Value::Null))]).await)?;
    e(svc.back_to_work(uid, id, u.id).await)?;
    let name = e(svc.user_row(uid).await)?.map(|x| vs(&x, "full_name")).unwrap_or_default();
    let line = format!("{name} trở lại làm việc từ {}", fmt_d_vn(&date));
    svc.audit(Some(u.id), "hrm.leave.return", "user", Some(uid), &line, None).await;
    let mut to = svc.hr_ids().await;
    to.extend(svc.direct_manager_of(uid).await);
    to.retain(|x| *x != uid);
    svc.notify(&to, "hrm.leave_return", &line, "", &format!("/hrm/{uid}"), None, None, Some(u.id)).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn leave_cancel(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let l = load_leave(&svc, &u, &rid).await?;
    if matches!(vs(&l, "status").as_str(), "returned" | "cancelled") {
        return Err(bad_r("Kỳ tạm nghỉ đã kết thúc"));
    }
    let (id, uid) = (vi(&l, "id").unwrap_or(0), vi(&l, "user_id").unwrap_or(0));
    e(svc.update_row("hrm_leaves", id, &[("status", json!("cancelled"))]).await)?;
    e(svc.back_to_work(uid, id, u.id).await)?;
    svc.audit(Some(u.id), "hrm.leave.cancel", "user", Some(uid), &format!("Hủy kỳ tạm nghỉ #{id}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Báo cáo biến động nhân sự ────────────────────────────────────────────────────────────────
type Def = (&'static str, i64, i64);
const SENIORITY: &[Def] = &[("Dưới 1 năm", 0, 1), ("Từ 1 đến dưới 3 năm", 1, 3), ("Từ 3 đến dưới 5 năm", 3, 5), ("Từ 5 đến dưới 10 năm", 5, 10), ("Từ 10 đến dưới 20 năm", 10, 20), ("Từ 20 năm trở lên", 20, 999)];
const AGES: &[Def] = &[("Dưới 30 tuổi", 0, 30), ("Từ 30 đến 39 tuổi", 30, 40), ("Từ 40 đến 49 tuổi", 40, 50), ("Từ 50 đến 59 tuổi", 50, 60), ("Từ 60 tuổi trở lên", 60, 999)];
fn years_between(from: &str, to: &str) -> Option<i64> {
    let y = |s: &str| s.get(..4)?.parse::<i64>().ok();
    let mut n = y(to)? - y(from)?;
    if to.get(5..10)? < from.get(5..10)? {
        n -= 1;
    }
    Some(n)
}
fn bucket(list: &[&Value], defs: &[Def], f: impl Fn(&Value) -> Option<i64>) -> Vec<Value> {
    let mut counts = vec![0i64; defs.len()];
    let mut unknown = 0;
    for x in list {
        match f(x).and_then(|v| defs.iter().position(|(_, lo, hi)| v >= *lo && v < *hi)) {
            Some(i) => counts[i] += 1,
            None => unknown += 1,
        }
    }
    let mut out: Vec<Value> = defs.iter().zip(counts).map(|((label, _, _), value)| json!({ "label": label, "value": value })).collect();
    if unknown > 0 {
        out.push(json!({ "label": "Chưa cập nhật", "value": unknown }));
    }
    out
}
pub(super) async fn movement(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs, req: axum::extract::Request) -> Response {
    if wants_xlsx(&q) {
        return crate::proxy::proxy_handler(State(st), req).await;
    }
    match movement_local(svc, u, q).await {
        Ok(r) | Err(r) => r,
    }
}
async fn movement_local(svc: HrmService, u: User, q: HashMap<String, String>) -> Out {
    let dept_ids = report_scope(&svc, &u, &q).await?;
    let td = today_str();
    let this_year: i64 = td[..4].parse().unwrap_or(2000);
    let year = q_id(&q, "year").unwrap_or(this_year).clamp(2000, 2100);
    let mut binds = vec![];
    let dw = HrmService::dept_filter("u.department_id", &dept_ids, &mut binds);
    let people = e(svc.rows(
        &format!(
            "SELECT u.id, u.full_name, u.status, u.birth_date, COALESCE(u.joined_at, p.recruited_at) AS start_date, p.left_at, p.leave_reason_id, p.education_level \
             FROM users u LEFT JOIN hrm_profiles p ON p.user_id = u.id WHERE u.deleted_at IS NULL AND u.username <> 'admin' {dw}"
        ),
        &binds,
    ).await)?;
    let reasons: HashMap<i64, String> = e(svc.rows("SELECT id, name FROM hrm_leave_reasons", &[]).await)?.into_iter().filter_map(|x| Some((vi(&x, "id")?, vs(&x, "name")))).collect();
    let reason_of = |x: &Value| vi(x, "leave_reason_id").and_then(|i| reasons.get(&i).cloned()).unwrap_or_else(|| "Chưa xác định lý do".into());
    let day = |x: &Value, k: &str| x[k].as_str().map(|s| s.chars().take(10).collect::<String>()).filter(|s| !s.is_empty());
    let active_at = |x: &Value, d: &str| {
        let left = day(x, "left_at");
        !(vs(x, "status") != "active" && left.is_none()) && day(x, "start_date").is_none_or(|s| s.as_str() <= d) && left.is_none_or(|l| l.as_str() > d)
    };
    let headcount = |d: &str| people.iter().filter(|x| active_at(x, d)).count() as i64;
    let in_range = |x: &Value, k: &str, a: &str, b: &str| day(x, k).is_some_and(|v| v.as_str() >= a && v.as_str() <= b);
    let turnover = |left: i64, open: i64, close: i64| {
        let avg = (open + close) as f64 / 2.0;
        if avg > 0.0 { (left as f64 / avg * 10000.0).round() / 100.0 } else { 0.0 }
    };
    let last_month: i64 = match year.cmp(&this_year) {
        std::cmp::Ordering::Less => 12,
        std::cmp::Ordering::Greater => 0,
        std::cmp::Ordering::Equal => td[5..7].parse().unwrap_or(12),
    };
    let tally_map = |list: Vec<String>| {
        let mut m: Vec<(String, i64)> = vec![];
        for k in list {
            match m.iter_mut().find(|x| x.0 == k) {
                Some(x) => x.1 += 1,
                None => m.push((k, 1)),
            }
        }
        m
    };
    let pairs = |mut m: Vec<(String, i64)>| {
        m.sort_by(|a, b| b.1.cmp(&a.1));
        m.into_iter().map(|(label, value)| json!({ "label": label, "value": value })).collect::<Vec<_>>()
    };
    let mut months = vec![];
    let (mut joined_total, mut left_total, mut first_open) = (0, 0, 0);
    for m in 1..=12i64 {
        let start = format!("{year}-{m:02}-01");
        let end = add_days(&add_months(&start, 1).unwrap_or_default(), -1);
        let joined: Vec<&Value> = people.iter().filter(|x| in_range(x, "start_date", &start, &end)).collect();
        let left: Vec<&Value> = people.iter().filter(|x| in_range(x, "left_at", &start, &end)).collect();
        let (open, close) = (headcount(&add_days(&start, -1)), headcount(&end));
        if m == 1 {
            first_open = open;
        }
        joined_total += joined.len() as i64;
        left_total += left.len() as i64;
        let by_reason: Map<String, Value> = tally_map(left.iter().map(|x| reason_of(x)).collect()).into_iter().map(|(k, v)| (k, json!(v))).collect();
        months.push(json!({
            "month": m, "label": format!("Tháng {m}/{year}"), "future": m > last_month, "open": open, "joined": joined.len(), "left": left.len(), "close": close,
            "turnover": turnover(left.len() as i64, open, close), "by_reason": by_reason,
            "joined_names": joined.iter().map(|x| x["full_name"].clone()).collect::<Vec<_>>(), "left_names": left.iter().map(|x| x["full_name"].clone()).collect::<Vec<_>>(),
        }));
    }
    let as_of = if year < this_year { format!("{year}-12-31") } else { td.clone() };
    let current: Vec<&Value> = people.iter().filter(|x| active_at(x, &as_of)).collect();
    let year_end = format!("{year}-12-31");
    let close = headcount(if year_end < td { &year_end } else { &td });
    let y = year.to_string();
    let year_left: Vec<String> = people.iter().filter(|x| day(x, "left_at").is_some_and(|l| l.starts_with(&y))).map(reason_of).collect();
    let education: Vec<String> = current.iter().map(|x| Some(vs(x, "education_level")).filter(|s| !s.is_empty()).unwrap_or_else(|| "Chưa cập nhật".into())).collect();
    ok(json!({
        "year": year, "as_of": as_of, "months": months,
        "totals": { "open": first_open, "joined": joined_total, "left": left_total, "close": close, "turnover": turnover(left_total, first_open, close) },
        "by_reason": pairs(tally_map(year_left)),
        "by_seniority": bucket(&current, SENIORITY, |x| years_between(&day(x, "start_date")?, &as_of)),
        "by_age": bucket(&current, AGES, |x| years_between(&day(x, "birth_date")?, &as_of)),
        "by_education": pairs(tally_map(education)),
        "headcount": current.len(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    #[test]
    fn chi_tiet_quyet_dinh_chi_tra_truong_toi_thieu_cua_nhan_su() {
        let row = json!({ "id": 4, "username": "nsc", "full_name": "NS C", "email": "c@example.test", "phone": "0900000004", "birth_date": "1990-01-01",
                          "manager_id": 2, "department_id": 1, "department_name": "Phòng A", "title": "Chuyên viên", "employee_code": "NV004" });
        let c = decision_user(&row);
        assert_eq!(c, json!({ "id": 4, "full_name": "NS C", "department_id": 1, "department_name": "Phòng A", "title": "Chuyên viên" }));
        for k in ["phone", "email", "birth_date", "manager_id", "username"] {
            assert!(c.get(k).is_none(), "{k}");
        }
    }

    #[tokio::test]
    async fn giay_to_admin_khong_vuot_quyen_va_giay_to_an() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE hrm_doc_types (id INTEGER PRIMARY KEY, hidden_from_self INTEGER, deleted_at TEXT)").execute(&db).await.unwrap();
        sqlx::query("INSERT INTO hrm_doc_types VALUES (1, 0, NULL), (2, 1, NULL)").execute(&db).await.unwrap();
        let svc = HrmService::new(db);
        let (admin, hr, owner) = (user(1, &["*"], true), user(2, &[PERM_MANAGE], false), user(3, &[], false));
        let open = json!({ "user_id": 3, "type_id": 1, "hidden_from_self": 0 });
        let hidden = json!({ "user_id": 3, "type_id": 1, "hidden_from_self": 1 });
        let hidden_type = json!({ "user_id": 3, "type_id": 2, "hidden_from_self": 0 });
        assert!(!svc.can_view_document(&admin, &open).await.unwrap(), "admin * không xem được giấy tờ người khác");
        assert!(svc.can_view_document(&owner, &open).await.unwrap());
        for d in [&hidden, &hidden_type] {
            assert!(!svc.can_view_document(&owner, d).await.unwrap(), "chính chủ không xem giấy tờ ẩn");
            assert!(svc.can_view_document(&hr, d).await.unwrap());
        }
    }
}
