//! Phần chỉ có ở bản Rust: duyệt quyết định trước khi áp dụng, gửi hợp đồng / quyết định qua thư,
//! gợi ý mã nhân viên, vi phạm nội quy, đổi email xác nhận hai bước.
use super::*;
use sha2::{Digest, Sha256};

type Qs = Query<HashMap<String, String>>;
type Svc = Extension<HrmService>;

pub(super) const APPROVAL_KEY: &str = "hrm.decision_approval";

pub(super) fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/hrm/decision-approval", get(approval_get).put(approval_put))
        .route("/api/hrm/approvals", get(approvals))
        .route("/api/hrm/decisions/{rid}/submit", post(submit))
        .route("/api/hrm/decisions/{rid}/approve", post(approve))
        .route("/api/hrm/decisions/{rid}/reject", post(reject))
        .route("/api/hrm/decisions/{rid}/send", post(send_decision))
        .route("/api/hrm/contracts/{rid}/send", post(send_contract))
        .route("/api/hrm/employee-code/next", get(next_code))
        .route("/api/hrm/violation-rules", get(rules_list).post(rules_create))
        .route("/api/hrm/violation-rules/{rid}", axum::routing::delete(rules_delete))
        .route("/api/hrm/people/{uid}/violations", get(violations_list).post(violations_create))
        .route("/api/hrm/violations/{rid}", axum::routing::delete(violations_delete))
        .route("/api/hrm/people/{uid}/email-change", get(email_pending).post(email_request))
        .route("/api/hrm/people/{uid}/email-change/confirm", post(email_confirm))
}

fn bad_r(m: impl Into<String>) -> Response {
    into_resp(bad(m))
}
fn forbid(m: &str) -> Response {
    into_resp(forbidden(m))
}
fn need_sensitive(u: &User) -> Result<(), Response> {
    if HrmService::has_sensitive(u) { Ok(()) } else { Err(forbid("Chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự được thực hiện")) }
}
fn text(b: &Value, k: &str, max: usize) -> String {
    b.get(k).and_then(Value::as_str).unwrap_or("").trim().chars().take(max).collect()
}

impl HrmService {
    /// Cấu hình duyệt quyết định: (bật, người duyệt mặc định, số ngày hạn duyệt).
    pub(super) async fn approval_cfg(&self) -> (bool, Option<i64>, i64) {
        let v = self.setting(APPROVAL_KEY).await.unwrap_or_else(|| json!({}));
        (v["enabled"] == json!(true), v["approver_id"].as_i64().filter(|x| *x > 0), v["sla_days"].as_i64().filter(|d| (1..=60).contains(d)).unwrap_or(3))
    }
    /// Nhắc người duyệt một lần khi quá hạn duyệt.
    pub(super) async fn remind_overdue_approvals(&self, today: &str) -> R<usize> {
        let rows = self.rows("SELECT id, approver_id, decision_no FROM hrm_decisions WHERE status = 'submitted' AND deleted_at IS NULL AND approval_reminded_at IS NULL AND approval_due < ?", &[json!(today)]).await?;
        for r in &rows {
            let id = vi(r, "id").unwrap_or(0);
            self.notify(&[vi(r, "approver_id").unwrap_or(0)], "hrm.decision.overdue", "Quyết định nhân sự quá hạn duyệt", &vs(r, "decision_no"), "/hrm?tab=decisions&approval=1", Some("hrm_decision"), Some(id), None).await;
            self.exec("UPDATE hrm_decisions SET approval_reminded_at = ? WHERE id = ?", &[json!(now_str()), json!(id)]).await?;
        }
        Ok(rows.len())
    }
    /// Xếp thư vào hàng đợi (tiến trình Node gửi). Thư và tệp ghi trong một giao dịch để không gửi thiếu tệp.
    pub(crate) async fn queue_mail(&self, to: &str, uid: i64, kind: &str, subject: &str, body: &str, files: &[(String, Vec<u8>)]) -> R<()> {
        let mut tx = self.db.begin().await.map_err(db_err)?;
        let id = sqlx::query("INSERT INTO email_queue (to_addr, user_id, kind, priority, subject, body_text, body_html, status, attempts, created_at) VALUES (?, ?, ?, 0, ?, ?, NULL, 'pending', 0, ?)")
            .bind(to).bind(uid).bind(kind).bind(subject).bind(body).bind(now_str())
            .execute(&mut *tx).await.map_err(db_err)?.last_insert_rowid();
        for (name, content) in files {
            sqlx::query("INSERT INTO email_attachments (mail_id, name, content) VALUES (?, ?, ?)")
                .bind(id).bind(name).bind(content.as_slice()).execute(&mut *tx).await.map_err(db_err)?;
        }
        tx.commit().await.map_err(db_err)
    }
}

/// Vòng quét mỗi giờ nhắc quyết định quá hạn duyệt.
pub(super) fn start_scheduler(svc: HrmService) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") {
        return;
    }
    tokio::spawn(async move {
        let mut every = tokio::time::interval(std::time::Duration::from_secs(3600));
        loop {
            every.tick().await;
            if svc.remind_overdue_approvals(&today_str()).await.is_err() {
                tracing::error!("hrm: không nhắc được quyết định quá hạn duyệt");
            }
        }
    });
}

// ── Duyệt quyết định ─────────────────────────────────────────────────────────────────────────
async fn approval_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    let (enabled, approver_id, sla_days) = svc.approval_cfg().await;
    ok(json!({ "enabled": enabled, "approver_id": approver_id, "sla_days": sla_days }))
}
async fn approval_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    // Đổi quy trình duyệt là việc nhạy cảm: đúng quyền `hrm.manage`, không nhận quyền `*`.
    need_sensitive(&u)?;
    let v = json!({ "enabled": b["enabled"] == json!(true), "approver_id": b["approver_id"].as_i64(), "sla_days": b["sla_days"].as_i64().unwrap_or(3).clamp(1, 60) });
    e(svc.exec("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", &[json!(APPROVAL_KEY), json!(v.to_string())]).await)?;
    svc.audit(Some(u.id), "hrm.decision.approval.settings", "settings", None, &format!("Duyệt quyết định nhân sự: {}", if v["enabled"] == json!(true) { "bật" } else { "tắt" }), Some(v)).await;
    ok(json!({ "ok": true }))
}
/// Quyết định đang chờ chính người xem duyệt (người duyệt không cần quyền nhân sự).
async fn approvals(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let raw = e(svc.rows("SELECT x.*, u.full_name AS user_name, d.name AS department_name, s.full_name AS submitted_by_name FROM hrm_decisions x JOIN users u ON u.id = x.user_id \
        LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users s ON s.id = x.submitted_by WHERE x.status = 'submitted' AND x.approver_id = ? AND x.deleted_at IS NULL ORDER BY x.approval_due, x.id", &[json!(u.id)]).await)?;
    let mut rows = vec![];
    for d in raw {
        rows.push(e(svc.present_decision(d).await)?);
    }
    ok(json!(rows))
}
async fn submit(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let dec = decision_of(&svc, &rid).await?;
    if vs(&dec, "status") != "draft" {
        return Err(bad_r("Chỉ trình được quyết định đang chờ trình"));
    }
    let (_, default, sla) = svc.approval_cfg().await;
    let approver = b["approver_id"].as_i64().filter(|x| *x > 0).or(default).ok_or_else(|| bad_r("Chọn người duyệt"))?;
    if approver == u.id || Some(approver) == vi(&dec, "user_id") {
        return Err(bad_r("Người duyệt phải khác người trình và không phải người được quyết định"));
    }
    if e(svc.row("SELECT id FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[json!(approver)]).await)?.is_none() {
        return Err(bad_r("Người duyệt không hợp lệ"));
    }
    let (id, t, due) = (vi(&dec, "id").unwrap_or(0), now_str(), add_days(&today_str(), sla));
    if e(svc.exec("UPDATE hrm_decisions SET status = 'submitted', approver_id = ?, submitted_at = ?, submitted_by = ?, approval_due = ?, approved_at = NULL, approval_note = NULL, approval_reminded_at = NULL, updated_at = ? WHERE id = ? AND status = 'draft'",
        &[json!(approver), json!(t), json!(u.id), json!(due), json!(t), json!(id)]).await)? == 0 {
        return Err(bad_r("Quyết định vừa được thay đổi, tải lại trang"));
    }
    svc.notify(&[approver], "hrm.decision.pending", "Quyết định nhân sự chờ bạn duyệt", &format!("Hạn duyệt {}", fmt_d_vn(&due)), "/hrm?tab=decisions&approval=1", Some("hrm_decision"), Some(id), Some(u.id)).await;
    svc.audit(Some(u.id), "hrm.decision.submit", "hrm_decision", Some(id), &format!("Trình duyệt quyết định #{id}"), None).await;
    ok(json!({ "ok": true, "approval_due": due }))
}
/// Quyết định đang chờ đúng người xem duyệt. Quyền `*` không duyệt thay được.
async fn own_approval(svc: &HrmService, u: &User, rid: &str) -> Result<Value, Response> {
    let dec = decision_of(svc, rid).await?;
    if vi(&dec, "approver_id") != Some(u.id) {
        return Err(forbid("Chỉ người được trình mới duyệt được quyết định này"));
    }
    if vs(&dec, "status") != "submitted" {
        return Err(bad_r("Quyết định không còn chờ duyệt"));
    }
    Ok(dec)
}
async fn approve(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let dec = own_approval(&svc, &u, &rid).await?;
    let (id, t, note) = (vi(&dec, "id").unwrap_or(0), now_str(), text(&b, "note", 1000));
    if e(svc.exec("UPDATE hrm_decisions SET status = 'pending', approved_at = ?, approval_note = ?, updated_at = ? WHERE id = ? AND status = 'submitted'", &[json!(t), json!(note), json!(t), json!(id)]).await)? == 0 {
        return Err(bad_r("Quyết định không còn chờ duyệt"));
    }
    svc.audit(Some(u.id), "hrm.decision.approve", "hrm_decision", Some(id), &format!("Duyệt quyết định #{id}"), None).await;
    let mut log = Value::Null;
    if vs(&dec, "effective_date") <= today_str() {
        let fresh = e(svc.get_decision(id).await)?.ok_or_else(|| bad_r("Không tìm thấy quyết định"))?;
        log = json!(e(svc.apply_decision(&st.events, &fresh, Some(u.id)).await)?);
    }
    svc.notify(&[vi(&dec, "submitted_by").unwrap_or(0)], "hrm.decision", "Quyết định nhân sự đã được duyệt", &vs(&dec, "decision_no"), &format!("/hrm?tab=decisions&dec={id}"), Some("hrm_decision"), Some(id), Some(u.id)).await;
    ok(json!({ "ok": true, "applied": !log.is_null(), "log": log }))
}
async fn reject(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let dec = own_approval(&svc, &u, &rid).await?;
    let note = text(&b, "note", 1000);
    if note.is_empty() {
        return Err(bad_r("Ghi lý do không duyệt"));
    }
    let id = vi(&dec, "id").unwrap_or(0);
    e(svc.exec("UPDATE hrm_decisions SET status = 'draft', approval_note = ?, updated_at = ? WHERE id = ? AND status = 'submitted'", &[json!(note), json!(now_str()), json!(id)]).await)?;
    svc.notify(&[vi(&dec, "submitted_by").unwrap_or(0)], "hrm.decision", "Quyết định nhân sự không được duyệt", &note, &format!("/hrm?tab=decisions&dec={id}"), Some("hrm_decision"), Some(id), Some(u.id)).await;
    svc.audit(Some(u.id), "hrm.decision.reject", "hrm_decision", Some(id), &format!("Không duyệt quyết định #{id}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Gửi hợp đồng / quyết định qua thư ───────────────────────────────────────────────────────
/// Thân thư chỉ báo có văn bản và nơi xem, không ghi lương hay hệ số. `attach` (người gửi tự chọn) gửi kèm
/// các tệp đã đính vào văn bản tới đúng địa chỉ thư trong hồ sơ của nhân sự; cần đúng quyền `hrm.manage`.
#[allow(clippy::too_many_arguments)]
async fn send_notice(svc: &HrmService, u: &User, uid: i64, entity: &str, id: i64, what: &str, tab: &str, attach: bool) -> Out {
    if attach {
        need_sensitive(u)?;
    }
    let p = e(svc.user_row(uid).await)?.ok_or_else(|| bad_r("Không tìm thấy nhân sự"))?;
    let to = vs(&p, "email");
    if !to.contains('@') {
        return Err(bad_r("Nhân sự chưa có địa chỉ thư điện tử trong hồ sơ"));
    }
    let body = format!("Kính gửi {},\n\n{what} của bạn đã có trên hệ thống Quản trị – Điều hành. Đăng nhập, mở “Hồ sơ nhân sự” → hồ sơ của bạn để xem.\n\nPhòng Hành chính - Tổng hợp.", vs(&p, "full_name"));
    let files = if attach { e(svc.entity_files(entity, id, MAIL_FILES_MAX).await)? } else { vec![] };
    if attach && files.is_empty() {
        return Err(bad_r("Văn bản chưa có tệp đính kèm để gửi"));
    }
    e(svc.queue_mail(&to, uid, "hrm.document", &format!("{what} của bạn"), &body, &files).await)?;
    svc.notify(&[uid], "hrm.document", &format!("{what} của bạn"), "Mở hồ sơ để xem", &format!("/hrm?uid={uid}&ptab={tab}"), Some(entity), Some(id), Some(u.id)).await;
    svc.audit(Some(u.id), "hrm.document.send", entity, Some(id), &format!("Gửi {} qua thư ({} tệp đính kèm)", what.to_lowercase(), files.len()), None).await;
    ok(json!({ "ok": true, "files": files.len() }))
}
/// Tổng dung lượng tệp đính kèm một thư.
const MAIL_FILES_MAX: usize = 10 * 1024 * 1024;
fn wants_attach(b: &Option<Json<Value>>) -> bool {
    b.as_ref().is_some_and(|Json(v)| v["attach"] == json!(true))
}
async fn send_contract(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let id = id_param(&rid)?;
    let c = e(svc.row("SELECT user_id FROM hrm_contracts WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy hợp đồng")))?;
    send_notice(&svc, &u, vi(&c, "user_id").unwrap_or(0), "hrm_contract", id, "Hợp đồng lao động", "contracts", wants_attach(&b)).await
}
async fn send_decision(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>, b: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let dec = decision_of(&svc, &rid).await?;
    if !["pending", "applied"].contains(&vs(&dec, "status").as_str()) {
        return Err(bad_r("Chỉ gửi được quyết định đã ban hành"));
    }
    send_notice(&svc, &u, vi(&dec, "user_id").unwrap_or(0), "hrm_decision", vi(&dec, "id").unwrap_or(0), "Quyết định nhân sự", "decisions", wants_attach(&b)).await
}

// ── Gợi ý mã nhân viên ───────────────────────────────────────────────────────────────────────
/// Tiền tố dùng nhiều nhất + số lớn nhất của tiền tố đó, giữ độ rộng chữ số.
fn suggest_code(codes: &[String]) -> String {
    let mut by_prefix: HashMap<String, (usize, u64, usize)> = HashMap::new();
    for c in codes {
        let c = c.trim();
        let prefix = c.trim_end_matches(|x: char| x.is_ascii_digit());
        let digits = &c[prefix.len()..];
        let Ok(n) = digits.parse::<u64>() else { continue };
        let e = by_prefix.entry(prefix.to_string()).or_insert((0, 0, 0));
        e.0 += 1;
        if n >= e.1 {
            (e.1, e.2) = (n, digits.len());
        }
    }
    match by_prefix.into_iter().max_by(|a, b| (a.1 .0, a.1 .1, &a.0).cmp(&(b.1 .0, b.1 .1, &b.0))) {
        Some((p, (_, max, width))) => format!("{p}{:0width$}", max + 1),
        None => "NV001".into(),
    }
}
async fn next_code(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    // Tính cả tài khoản đã xóa để không cấp lại mã cũ.
    let codes: Vec<String> = e(svc.rows("SELECT employee_code FROM users WHERE employee_code IS NOT NULL AND employee_code <> ''", &[]).await)?.iter().map(|r| vs(r, "employee_code")).collect();
    ok(json!({ "code": suggest_code(&codes) }))
}

// ── Vi phạm nội quy lao động ────────────────────────────────────────────────────────────────
async fn rules_list(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(json!(e(svc.rows("SELECT id, group_name, name, description FROM hrm_violation_rules WHERE deleted_at IS NULL ORDER BY group_name, name", &[]).await)?))
}
async fn rules_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let (group, name) = (text(&b, "group_name", 200), text(&b, "name", 300));
    if group.is_empty() || name.is_empty() {
        return Err(bad_r("Nhập nhóm quy định và nội dung quy định"));
    }
    let id = e(svc.insert_row("hrm_violation_rules", &[("group_name", json!(group)), ("name", json!(name)), ("description", json!(text(&b, "description", 2000))), ("created_at", json!(now_str()))]).await)?;
    ok(json!({ "id": id }))
}
async fn rules_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    e(svc.exec("UPDATE hrm_violation_rules SET deleted_at = ? WHERE id = ?", &[json!(now_str()), json!(id_param(&rid)?)]).await)?;
    ok(json!({ "ok": true }))
}
/// Chỉ chính chủ và người có đúng quyền `hrm.manage`.
async fn violations_list(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>) -> Out {
    let uid = id_param(&uid)?;
    if !HrmService::can_view_sensitive(&u, uid) {
        return Err(forbid("Chỉ chính chủ và cán bộ quản lý hồ sơ xem được"));
    }
    ok(json!({
        "rows": e(svc.rows("SELECT v.id, v.occurred_on, v.record_no, v.description, v.handling, r.group_name, r.name AS rule_name, c.full_name AS created_by_name FROM hrm_violations v \
            JOIN hrm_violation_rules r ON r.id = v.rule_id LEFT JOIN users c ON c.id = v.created_by WHERE v.user_id = ? AND v.deleted_at IS NULL ORDER BY v.occurred_on DESC, v.id DESC", &[json!(uid)]).await)?,
        "can_manage": HrmService::has_sensitive(&u),
    }))
}
async fn violations_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let uid = id_param(&uid)?;
    e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    let rule = b["rule_id"].as_i64().unwrap_or(0);
    if e(svc.row("SELECT id FROM hrm_violation_rules WHERE id = ? AND deleted_at IS NULL", &[json!(rule)]).await)?.is_none() {
        return Err(bad_r("Chọn quy định bị vi phạm"));
    }
    let on = text(&b, "occurred_on", 10);
    if time::Date::parse(&on, time::macros::format_description!("[year]-[month]-[day]")).is_err() {
        return Err(bad_r("Ngày vi phạm không hợp lệ"));
    }
    let t = now_str();
    let id = e(svc.insert_row("hrm_violations", &[
        ("user_id", json!(uid)), ("rule_id", json!(rule)), ("occurred_on", json!(on)), ("record_no", json!(text(&b, "record_no", 100))),
        ("description", json!(text(&b, "description", 3000))), ("handling", json!(text(&b, "handling", 1000))), ("created_by", json!(u.id)), ("created_at", json!(t)), ("updated_at", json!(t)),
    ]).await)?;
    svc.audit(Some(u.id), "hrm.violation.create", "hrm_violation", Some(id), &format!("Lập biên bản vi phạm #{id}"), None).await;
    ok(json!({ "id": id }))
}
async fn violations_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(rid): Path<String>) -> Out {
    guard_csrf(&h)?;
    need_sensitive(&u)?;
    let id = id_param(&rid)?;
    if e(svc.exec("UPDATE hrm_violations SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL", &[json!(now_str()), json!(id)]).await)? == 0 {
        return Err(into_resp(not_found("Không tìm thấy biên bản")));
    }
    svc.audit(Some(u.id), "hrm.violation.delete", "hrm_violation", Some(id), &format!("Xóa biên bản vi phạm #{id}"), None).await;
    ok(json!({ "ok": true }))
}

// ── Đổi email xác nhận hai bước ──────────────────────────────────────────────────────────────
fn code_hash(uid: i64, code: &str) -> String {
    Sha256::digest(format!("{uid}:{code}").as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}
fn need_self_or_hr(u: &User, uid: i64) -> Result<(), Response> {
    if HrmService::can_view_sensitive(u, uid) { Ok(()) } else { Err(forbid("Chỉ chính chủ và cán bộ quản lý hồ sơ được đổi email")) }
}
impl HrmService {
    /// Tạo mã xác nhận và gửi tới địa chỉ mới. Trả mã (chỉ dùng trong kiểm thử).
    async fn start_email_change(&self, by: i64, uid: i64, email: &str) -> R<String> {
        let email = email.trim().to_lowercase();
        let ok_shape = email.len() <= 200 && !email.contains(char::is_whitespace) && email.split_once('@').is_some_and(|(a, d)| !a.is_empty() && d.contains('.'));
        if !ok_shape {
            return Err(bad("Địa chỉ thư điện tử không hợp lệ"));
        }
        if self.row("SELECT id FROM users WHERE lower(email) = ? AND id <> ? AND deleted_at IS NULL", &[json!(email), json!(uid)]).await?.is_some() {
            return Err(conflict("Địa chỉ này đang được tài khoản khác dùng"));
        }
        let mut b = [0u8; 4];
        getrandom::fill(&mut b).map_err(|_| bad("Không sinh được mã xác nhận"))?;
        let code = format!("{:06}", u32::from_le_bytes(b) % 1_000_000);
        let expires = self.row("SELECT datetime(?, '+30 minutes') AS t", &[json!(now_str())]).await?.map(|r| vs(&r, "t")).unwrap_or_default();
        self.exec("INSERT OR REPLACE INTO hrm_email_changes (user_id, new_email, code_hash, expires_at, attempts, requested_by, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)",
            &[json!(uid), json!(email), json!(code_hash(uid, &code)), json!(expires), json!(by), json!(now_str())]).await?;
        self.queue_mail(&email, uid, "hrm.email_change", "Mã xác nhận đổi thư điện tử", &format!("Mã xác nhận: {code}\n\nMã có hiệu lực 30 phút. Nếu bạn không yêu cầu đổi địa chỉ thư, hãy bỏ qua thư này."), &[]).await?;
        Ok(code)
    }
    async fn finish_email_change(&self, uid: i64, code: &str) -> R<String> {
        let r = self.row("SELECT * FROM hrm_email_changes WHERE user_id = ?", &[json!(uid)]).await?.ok_or_else(|| not_found("Không có yêu cầu đổi email đang chờ"))?;
        if vs(&r, "expires_at") < now_str() || vi(&r, "attempts").unwrap_or(0) >= 5 {
            self.exec("DELETE FROM hrm_email_changes WHERE user_id = ?", &[json!(uid)]).await?;
            return Err(bad("Mã đã hết hạn hoặc nhập sai quá 5 lần, hãy yêu cầu mã mới"));
        }
        if code_hash(uid, code.trim()) != vs(&r, "code_hash") {
            self.exec("UPDATE hrm_email_changes SET attempts = attempts + 1 WHERE user_id = ?", &[json!(uid)]).await?;
            return Err(bad("Mã xác nhận không đúng"));
        }
        let email = vs(&r, "new_email");
        self.exec("UPDATE users SET email = ?, updated_at = ? WHERE id = ?", &[json!(email), json!(now_str()), json!(uid)]).await?;
        self.exec("DELETE FROM hrm_email_changes WHERE user_id = ?", &[json!(uid)]).await?;
        Ok(email)
    }
}
async fn email_pending(Extension(svc): Svc, AuthUser(u): AuthUser, Path(uid): Path<String>, Query(_q): Qs) -> Out {
    let uid = id_param(&uid)?;
    need_self_or_hr(&u, uid)?;
    ok(json!({ "pending": e(svc.row("SELECT new_email, expires_at FROM hrm_email_changes WHERE user_id = ? AND expires_at > ?", &[json!(uid), json!(now_str())]).await)? }))
}
async fn email_request(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    need_self_or_hr(&u, uid)?;
    e(svc.user_row(uid).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy nhân sự")))?;
    e(svc.start_email_change(u.id, uid, &text(&b, "email", 201)).await)?;
    svc.audit(Some(u.id), "hrm.email.request", "user", Some(uid), "Yêu cầu đổi thư điện tử (chờ xác nhận)", None).await;
    ok(json!({ "ok": true }))
}
async fn email_confirm(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    need_self_or_hr(&u, uid)?;
    let email = e(svc.finish_email_change(uid, &text(&b, "code", 12)).await)?;
    svc.audit(Some(u.id), "hrm.email.change", "user", Some(uid), "Đổi thư điện tử sau khi xác nhận", None).await;
    svc.notify(&[uid], "hrm.email", "Địa chỉ thư điện tử của bạn đã được đổi", "Nếu không phải bạn yêu cầu, hãy báo Phòng Hành chính - Tổng hợp.", &format!("/hrm?uid={uid}"), None, None, Some(u.id)).await;
    ok(json!({ "ok": true, "email": email }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goi_y_ma_nhan_vien() {
        let c = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(suggest_code(&c(&[])), "NV001");
        assert_eq!(suggest_code(&c(&["BQL007", "BQL012", "TAM1", "khac"])), "BQL013");
        assert_eq!(suggest_code(&c(&["9", "10"])), "11");
    }

    async fn setup() -> HrmService {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        sqlx::query("INSERT INTO users (id, username, full_name, status, email) VALUES (1,'a','A mẫu','active','a@vidu.local'), (2,'b','B mẫu','active','b@vidu.local')").execute(&db).await.unwrap();
        HrmService::new(db)
    }

    #[tokio::test]
    async fn doi_email_phai_dung_ma() {
        let svc = setup().await;
        assert!(svc.start_email_change(1, 1, "b@vidu.local").await.is_err(), "trùng người khác");
        assert!(svc.start_email_change(1, 1, "khong-phai-email").await.is_err());
        let code = svc.start_email_change(1, 1, "moi@vidu.local").await.unwrap();
        let wrong = if code == "000000" { "111111" } else { "000000" };
        assert!(svc.finish_email_change(1, wrong).await.is_err());
        assert_eq!(vs(&svc.user_row(1).await.unwrap().unwrap(), "email"), "a@vidu.local", "chưa xác nhận thì giữ địa chỉ cũ");
        assert_eq!(svc.finish_email_change(1, &code).await.unwrap(), "moi@vidu.local");
        assert!(svc.finish_email_change(1, &code).await.is_err(), "mã dùng một lần");
        let code = svc.start_email_change(1, 1, "khac@vidu.local").await.unwrap();
        for _ in 0..5 {
            let _ = svc.finish_email_change(1, "x").await;
        }
        assert!(svc.finish_email_change(1, &code).await.is_err(), "sai quá 5 lần thì hủy mã");
    }

    #[tokio::test]
    async fn nhac_qua_han_duyet_mot_lan() {
        let svc = setup().await;
        assert!(!svc.approval_cfg().await.0, "mặc định không bắt duyệt");
        sqlx::query("INSERT INTO hrm_decisions (user_id, kind, effective_date, changes, status, approver_id, approval_due, created_at, updated_at) VALUES (1,'khac','2027-01-01','{}','submitted',2,'2026-01-01','x','x')").execute(&svc.db).await.unwrap();
        assert_eq!(svc.remind_overdue_approvals("2026-01-02").await.unwrap(), 1);
        assert_eq!(svc.remind_overdue_approvals("2026-01-03").await.unwrap(), 0);
    }
}
