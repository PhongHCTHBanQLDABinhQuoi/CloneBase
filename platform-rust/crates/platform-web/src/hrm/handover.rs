//! Bàn giao nhân sự khi thôi việc / điều động: chuyển việc đang mở cho người kế nhiệm và **thu hồi thật**
//! quyền của người bàn giao (vai trò, nhóm, quyền trên từng đối tượng, phiên đăng nhập, mã truy cập API).
//!
//! Nguyên tắc:
//! * Cần quyền `admin.handover.manage`; khóa tài khoản cần thêm `admin.users.manage`.
//! * Chỉ trả SỐ LƯỢNG, không trả tiêu đề việc / văn bản / hồ sơ (người bàn giao không đương nhiên được đọc).
//! * Không cấp vai trò cho người nhận (tránh leo thang quyền) — quản trị viên cấp riêng nếu cần.
//! * Không tự nhận bàn giao về chính mình, không tự thu hồi quyền của chính mình.
use super::*;
use sqlx::Row;

const PERM_HANDOVER: &str = "admin.handover.manage";
const PERM_USERS: &str = "admin.users.manage";

/// Một nhóm việc chuyển được. Trong SQL: `?1` = người bàn giao, `?2` = người nhận.
struct Cat {
    key: &'static str,
    label: &'static str,
    /// Đếm số mục sẽ chuyển.
    count: &'static str,
    /// Đếm số mục KHÔNG chuyển được (rỗng = không có) và lý do.
    skip: &'static str,
    skip_reason: &'static str,
    run: &'static [&'static str],
}

macro_rules! cat {
    ($key:literal, $label:literal, $count:expr, $run:expr) => {
        Cat { key: $key, label: $label, count: $count, skip: "", skip_reason: "", run: $run }
    };
    ($key:literal, $label:literal, $count:expr, $run:expr, $skip:expr, $why:literal) => {
        Cat { key: $key, label: $label, count: $count, skip: $skip, skip_reason: $why, run: $run }
    };
}

macro_rules! open_task {
    () => { "deleted_at IS NULL AND status NOT IN ('done','cancelled')" };
}
macro_rules! req_movable {
    () => {
        "a.user_id = ?1 AND a.status = 'pending' AND EXISTS (SELECT 1 FROM req_requests r WHERE r.id = a.request_id AND r.deleted_at IS NULL AND r.status = 'pending')"
    };
}
macro_rules! req_clash {
    () => {
        "(EXISTS (SELECT 1 FROM req_requests r WHERE r.id = a.request_id AND r.requester_id = ?2) OR EXISTS (SELECT 1 FROM req_approvers b WHERE b.step_id = a.step_id AND b.user_id = ?2))"
    };
}
macro_rules! sign_open {
    () => {
        "s.user_id = ?1 AND s.status IN ('waiting','pending') AND EXISTS (SELECT 1 FROM esign_docs d WHERE d.id = s.doc_id AND d.deleted_at IS NULL AND d.status = 'pending')"
    };
}
macro_rules! sign_clash {
    () => { "(s.role = 'number' OR EXISTS (SELECT 1 FROM esign_signers b WHERE b.doc_id = s.doc_id AND b.user_id = ?2))" };
}

const CATS: &[Cat] = &[
    cat!("tasks", "Công việc đang mở (người thực hiện)",
        concat!("SELECT COUNT(*) FROM tasks WHERE assignee_id = ?1 AND ", open_task!()),
        &[concat!("UPDATE tasks SET assignee_id = ?2 WHERE assignee_id = ?1 AND ", open_task!())]),
    cat!("tasks_assigned", "Công việc đang mở đã giao cho người khác (người giao)",
        concat!("SELECT COUNT(*) FROM tasks WHERE assigner_id = ?1 AND ", open_task!()),
        &[concat!("UPDATE tasks SET assigner_id = ?2 WHERE assigner_id = ?1 AND ", open_task!())]),
    cat!("projects", "Dự án công việc đang làm chủ",
        "SELECT COUNT(*) FROM task_projects WHERE owner_id = ?1 AND deleted_at IS NULL",
        &[
            "INSERT OR REPLACE INTO task_project_members (project_id, user_id, role) SELECT p.id, ?2, COALESCE((SELECT m.role FROM task_project_members m WHERE m.project_id = p.id AND m.user_id = ?1), 'manager') FROM task_projects p WHERE p.owner_id = ?1 AND p.deleted_at IS NULL",
            "UPDATE task_projects SET owner_id = ?2 WHERE owner_id = ?1 AND deleted_at IS NULL",
        ]),
    cat!("drive", "Tệp và thư mục riêng (\"Tài liệu của tôi\")",
        "SELECT (SELECT COUNT(*) FROM drive_files WHERE space = 'my' AND owner_id = ?1 AND deleted_at IS NULL) + (SELECT COUNT(*) FROM drive_folders WHERE space = 'my' AND owner_id = ?1 AND deleted_at IS NULL)",
        // Phần gom vào thư mục "Bàn giao từ …" chạy trong `move_drive` (cần id thư mục mới).
        &[]),
    cat!("tables", "Bảng dữ liệu đang làm chủ",
        "SELECT COUNT(*) FROM tbl_tables WHERE owner_id = ?1 AND deleted_at IS NULL",
        &["UPDATE tbl_tables SET owner_id = ?2 WHERE owner_id = ?1 AND deleted_at IS NULL"]),
    cat!("docs_incoming", "Văn bản đến đang xử lý",
        "SELECT COUNT(DISTINCT i.id) FROM doc_incoming i LEFT JOIN doc_incoming_assignees x ON x.doc_id = i.id AND x.user_id = ?1 AND x.role IN ('main','collab','handler') WHERE i.deleted_at IS NULL AND i.status = 'processing' AND i.secrecy = 'normal' AND (i.main_user_id = ?1 OR x.id IS NOT NULL)",
        &[
            "UPDATE doc_incoming_assignees AS x SET user_id = ?2 WHERE x.user_id = ?1 AND x.role IN ('main','collab','handler') AND EXISTS (SELECT 1 FROM doc_incoming i WHERE i.id = x.doc_id AND i.deleted_at IS NULL AND i.status = 'processing' AND i.secrecy = 'normal') AND NOT EXISTS (SELECT 1 FROM doc_incoming_assignees y WHERE y.doc_id = x.doc_id AND y.user_id = ?2 AND y.role = x.role)",
            "UPDATE doc_incoming SET main_user_id = ?2 WHERE main_user_id = ?1 AND deleted_at IS NULL AND status = 'processing' AND secrecy = 'normal'",
        ],
        "SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND secrecy <> 'normal' AND status = 'processing' AND main_user_id = ?1",
        "văn bản mật: phân công lại tại phân hệ Văn bản"),
    cat!("docs_drafts", "Dự thảo văn bản đang soạn",
        "SELECT (SELECT COUNT(*) FROM doc_outgoing WHERE drafter_id = ?1 AND deleted_at IS NULL AND secrecy = 'normal' AND status IN ('draft','returned','reviewing','signing')) + (SELECT COUNT(*) FROM doc_internal WHERE drafter_id = ?1 AND deleted_at IS NULL AND status IN ('draft','returned','pending'))",
        &[
            "UPDATE doc_outgoing SET drafter_id = ?2 WHERE drafter_id = ?1 AND deleted_at IS NULL AND secrecy = 'normal' AND status IN ('draft','returned','reviewing','signing')",
            "UPDATE doc_internal SET drafter_id = ?2 WHERE drafter_id = ?1 AND deleted_at IS NULL AND status IN ('draft','returned','pending')",
        ],
        "SELECT (SELECT COUNT(*) FROM doc_outgoing WHERE deleted_at IS NULL AND status IN ('draft','returned','reviewing','signing') AND (reviewer_id = ?1 OR signer_id = ?1 OR (drafter_id = ?1 AND secrecy <> 'normal'))) + (SELECT COUNT(*) FROM doc_incoming WHERE deleted_at IS NULL AND status = 'pending_direction' AND leader_id = ?1)",
        "lượt duyệt/ký/chỉ đạo hoặc văn bản mật: theo thẩm quyền, chuyển tại phân hệ Văn bản"),
    cat!("workflow", "Lượt công việc quy trình đang giữ",
        "SELECT COUNT(*) FROM wf_jobs WHERE assignee_id = ?1 AND status = 'active' AND deleted_at IS NULL",
        &[
            "UPDATE wf_visits SET assignee_id = ?2 WHERE assignee_id = ?1 AND ended_at IS NULL AND job_id IN (SELECT id FROM wf_jobs WHERE status = 'active' AND deleted_at IS NULL)",
            "UPDATE wf_jobs SET assignee_id = ?2 WHERE assignee_id = ?1 AND status = 'active' AND deleted_at IS NULL",
        ]),
    cat!("workflow_steps", "Bước mẫu quy trình chỉ định đích danh",
        "SELECT COUNT(*) FROM wf_steps WHERE assignee_user_id = ?1 AND deleted_at IS NULL",
        &["UPDATE wf_steps SET assignee_user_id = ?2 WHERE assignee_user_id = ?1 AND deleted_at IS NULL"]),
    cat!("requests", "Đề xuất đang chờ duyệt",
        concat!("SELECT COUNT(*) FROM req_approvers a WHERE ", req_movable!(), " AND NOT ", req_clash!()),
        &[concat!("UPDATE req_approvers AS a SET user_id = ?2, replaced_from = ?1, sla_reminded_at = NULL WHERE ", req_movable!(), " AND NOT ", req_clash!())],
        concat!("SELECT COUNT(*) FROM req_approvers a WHERE ", req_movable!(), " AND ", req_clash!()),
        "người nhận là người đề xuất hoặc đã có tên trong bước duyệt"),
    cat!("esign", "Lượt ký đang chờ",
        concat!("SELECT COUNT(*) FROM esign_signers s WHERE ", sign_open!(), " AND NOT ", sign_clash!()),
        &[concat!("UPDATE esign_signers AS s SET user_id = ?2, delegated_from = ?1, reminded_at = NULL, sla_reminded_at = NULL WHERE ", sign_open!(), " AND NOT ", sign_clash!())],
        concat!("SELECT COUNT(*) FROM esign_signers s WHERE ", sign_open!(), " AND ", sign_clash!()),
        "người nhận đã có tên trong hồ sơ ký, hoặc lượt cấp số của văn thư"),
    cat!("timeoff", "Đơn nghỉ phép đang chờ duyệt",
        "SELECT COUNT(*) FROM to_requests WHERE approver_id = ?1 AND status = 'pending' AND user_id <> ?2",
        &["UPDATE to_requests SET approver_id = ?2 WHERE approver_id = ?1 AND status = 'pending' AND user_id <> ?2"],
        "SELECT COUNT(*) FROM to_requests WHERE approver_id = ?1 AND status = 'pending' AND user_id = ?2",
        "đơn của chính người nhận"),
    cat!("attendance", "Đề xuất chấm công, làm thêm, đổi ca đang chờ duyệt",
        "SELECT (SELECT COUNT(*) FROM att_corrections WHERE approver_id = ?1 AND status = 'pending' AND user_id <> ?2) + (SELECT COUNT(*) FROM att_overtime WHERE approver_id = ?1 AND status = 'pending' AND user_id <> ?2) + (SELECT COUNT(*) FROM att_swaps WHERE approver_id = ?1 AND status = 'pending' AND requester_id <> ?2)",
        &[
            "UPDATE att_corrections SET approver_id = ?2 WHERE approver_id = ?1 AND status = 'pending' AND user_id <> ?2",
            "UPDATE att_overtime SET approver_id = ?2 WHERE approver_id = ?1 AND status = 'pending' AND user_id <> ?2",
            "UPDATE att_swaps SET approver_id = ?2 WHERE approver_id = ?1 AND status = 'pending' AND requester_id <> ?2",
        ]),
    cat!("onboarding", "Đầu mục hội nhập / nghỉ việc đang phụ trách",
        "SELECT COUNT(*) FROM ob_items i JOIN ob_processes p ON p.id = i.process_id WHERE i.owner_id = ?1 AND i.status IN ('open','pending') AND p.status <> 'cancelled' AND p.deleted_at IS NULL",
        &["UPDATE ob_items SET owner_id = ?2 WHERE owner_id = ?1 AND status IN ('open','pending') AND process_id IN (SELECT id FROM ob_processes WHERE status <> 'cancelled' AND deleted_at IS NULL)"]),
    cat!("cases", "Hồ sơ bồi thường, đơn công dân, dự án đang phụ trách",
        "SELECT (SELECT COUNT(*) FROM gpmb_cases WHERE officer_id = ?1 AND status = 'open' AND deleted_at IS NULL) + (SELECT COUNT(*) FROM ct_petitions WHERE handler_id = ?1 AND status IN ('new','processing','suspended') AND deleted_at IS NULL) + (SELECT COUNT(*) FROM ipm_projects WHERE officer_id = ?1 AND status = 'active' AND deleted_at IS NULL)",
        &[
            "UPDATE gpmb_cases SET officer_id = ?2 WHERE officer_id = ?1 AND status = 'open' AND deleted_at IS NULL",
            "UPDATE ct_petitions SET handler_id = ?2 WHERE handler_id = ?1 AND status IN ('new','processing','suspended') AND deleted_at IS NULL",
            "UPDATE ipm_projects SET officer_id = ?2 WHERE officer_id = ?1 AND status = 'active' AND deleted_at IS NULL",
        ]),
    cat!("management", "Vai trò quản lý: trưởng/phó phòng, phụ trách khối, quản lý trực tiếp, quản lý tài nguyên đặt chỗ",
        "SELECT (SELECT COUNT(*) FROM departments WHERE deleted_at IS NULL AND head_user_id = ?1) + (SELECT COUNT(*) FROM departments WHERE deleted_at IS NULL AND deputy_user_id = ?1) + (SELECT COUNT(*) FROM departments WHERE deleted_at IS NULL AND leader_user_id = ?1) + (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND manager_id = ?1) + (SELECT COUNT(*) FROM bk_resources WHERE deleted_at IS NULL AND manager_id = ?1)",
        &[
            "UPDATE departments SET head_user_id = ?2 WHERE head_user_id = ?1 AND deleted_at IS NULL",
            "UPDATE departments SET deputy_user_id = ?2 WHERE deputy_user_id = ?1 AND deleted_at IS NULL",
            "UPDATE departments SET leader_user_id = ?2 WHERE leader_user_id = ?1 AND deleted_at IS NULL",
            "UPDATE users SET manager_id = CASE WHEN id = ?2 THEN NULL ELSE ?2 END WHERE manager_id = ?1 AND deleted_at IS NULL",
            "UPDATE bk_resources SET manager_id = ?2 WHERE manager_id = ?1 AND deleted_at IS NULL",
        ]),
    // Bốn nhóm dưới đây thêm 02/01/2027: bản Node bàn giao chúng, bản Rust thì không. Sót một nhóm
    // nghĩa là cán bộ đã chuyển công tác mà việc vẫn trỏ về họ — luật tự động vẫn chạy dưới danh
    // nghĩa người đã đi (nguy hiểm nhất: luật chạy với QUYỀN của người đó), hội đồng tuyển dụng
    // thiếu người, cuộc họp không có chủ trì, bài kiểm tra không ai chấm.
    cat!("automation", "Luật tự động hóa chạy dưới danh nghĩa mình",
        "SELECT COUNT(*) FROM auto_rules WHERE run_as = ?1 AND deleted_at IS NULL",
        &["UPDATE auto_rules SET run_as = ?2 WHERE run_as = ?1 AND deleted_at IS NULL"]),
    cat!("recruit_council", "Ghế trong hội đồng tuyển dụng đang mở",
        "SELECT COUNT(*) FROM rc_council c JOIN rc_campaigns k ON k.id = c.campaign_id \
         WHERE c.user_id = ?1 AND k.deleted_at IS NULL AND k.status NOT IN ('done', 'cancelled')",
        // Người nhận đã có ghế trong cùng hội đồng thì chỉ bỏ ghế cũ, không chèn trùng (khóa chính
        // là (campaign_id, user_id) nên chèn trùng sẽ hỏng cả lượt bàn giao).
        &["DELETE FROM rc_council WHERE user_id = ?1 AND campaign_id IN (SELECT campaign_id FROM rc_council WHERE user_id = ?2)",
          "UPDATE OR IGNORE rc_council SET user_id = ?2 WHERE user_id = ?1 AND campaign_id IN \
           (SELECT id FROM rc_campaigns WHERE deleted_at IS NULL AND status NOT IN ('done', 'cancelled'))"]),
    cat!("meetings_chair", "Chủ trì, thư ký cuộc họp và lịch họp định kỳ chưa kết thúc",
        "SELECT (SELECT COUNT(*) FROM mt_meetings WHERE deleted_at IS NULL AND status NOT IN ('done', 'cancelled') AND (chair_id = ?1 OR secretary_id = ?1)) \
              + (SELECT COUNT(*) FROM mt_series WHERE deleted_at IS NULL AND status NOT IN ('ended', 'cancelled') AND (chair_id = ?1 OR secretary_id = ?1))",
        &["UPDATE mt_meetings SET chair_id = ?2 WHERE chair_id = ?1 AND deleted_at IS NULL AND status NOT IN ('done', 'cancelled')",
          "UPDATE mt_meetings SET secretary_id = ?2 WHERE secretary_id = ?1 AND deleted_at IS NULL AND status NOT IN ('done', 'cancelled')",
          "UPDATE mt_series SET chair_id = ?2 WHERE chair_id = ?1 AND deleted_at IS NULL AND status NOT IN ('ended', 'cancelled')",
          "UPDATE mt_series SET secretary_id = ?2 WHERE secretary_id = ?1 AND deleted_at IS NULL AND status NOT IN ('ended', 'cancelled')"]),
    cat!("training_grader", "Quyền chấm bài của khóa đào tạo đang mở",
        "SELECT COUNT(*) FROM tr_course_graders g JOIN tr_courses c ON c.id = g.course_id \
         WHERE g.user_id = ?1 AND c.deleted_at IS NULL AND c.status NOT IN ('done', 'archived', 'cancelled')",
        &["DELETE FROM tr_course_graders WHERE user_id = ?1 AND course_id IN (SELECT course_id FROM tr_course_graders WHERE user_id = ?2)",
          "UPDATE OR IGNORE tr_course_graders SET user_id = ?2 WHERE user_id = ?1 AND course_id IN \
           (SELECT id FROM tr_courses WHERE deleted_at IS NULL AND status NOT IN ('done', 'archived', 'cancelled'))"]),
];

/// Số việc còn mở chưa chuyển của người **đang có quy trình nghỉ việc**; 0 nếu không có quy trình đó.
/// Dùng để chặn khóa tài khoản trước khi bàn giao. Chỉ trả số lượng.
pub(crate) async fn offboard_pending(db: &sqlx::SqlitePool, uid: i64) -> Result<i64, sqlx::Error> {
    let leaving: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ob_processes WHERE employee_id = ? AND kind = 'offboard' AND status = 'active' AND deleted_at IS NULL")
        .bind(uid).fetch_one(db).await?;
    if leaving == 0 {
        return Ok(0);
    }
    let mut total = 0;
    for c in CATS {
        total += sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(c.count.to_string())).bind(uid).bind(0_i64).fetch_one(db).await?;
    }
    Ok(total)
}

/// Quyền trên từng đối tượng sẽ gỡ khi `revoke.memberships`. `?1` = người bàn giao.
const MEMBERSHIPS: &[(&str, &str, &str)] = &[
    ("Thành viên dự án công việc", "SELECT COUNT(*) FROM task_project_members WHERE user_id = ?1", "DELETE FROM task_project_members WHERE user_id = ?1"),
    ("Tệp, thư mục được chia sẻ riêng", "SELECT COUNT(*) FROM drive_shares WHERE target_type = 'user' AND target_id = ?1", "DELETE FROM drive_shares WHERE target_type = 'user' AND target_id = ?1"),
    ("Thành viên bảng dữ liệu", "SELECT COUNT(*) FROM tbl_members WHERE kind = 'user' AND ref_id = ?1", "DELETE FROM tbl_members WHERE kind = 'user' AND ref_id = ?1"),
    ("Thành viên kênh bảng tin", "SELECT COUNT(*) FROM news_channel_members WHERE user_id = ?1", "DELETE FROM news_channel_members WHERE user_id = ?1"),
    ("Người theo dõi hồ sơ ký", "SELECT COUNT(*) FROM esign_watchers WHERE user_id = ?1", "DELETE FROM esign_watchers WHERE user_id = ?1"),
    ("Người theo dõi đề xuất", "SELECT COUNT(*) FROM req_followers WHERE user_id = ?1", "DELETE FROM req_followers WHERE user_id = ?1"),
];

const Q_ROLES: &str = "SELECT r.id, r.name, EXISTS (SELECT 1 FROM role_permissions p WHERE p.role_id = r.id AND p.perm_code = '*') AS is_admin FROM user_roles u JOIN roles r ON r.id = u.role_id WHERE u.user_id = ? ORDER BY r.name";
const Q_GROUPS: &str = "SELECT g.id, g.name FROM user_group_members m JOIN user_groups g ON g.id = m.group_id WHERE m.user_id = ? AND g.deleted_at IS NULL ORDER BY g.name";

impl HrmService {
    async fn n(&self, sql: &str, from: i64, to: i64) -> R<i64> {
        sqlx::query_scalar(sqlx::AssertSqlSafe(sql.to_string())).bind(from).bind(to).fetch_one(&self.db).await.map_err(db_err)
    }

    /// Người bàn giao + người nhận hợp lệ cho `actor`.
    async fn handover_pair(&self, actor: &User, from: i64, to: Option<i64>) -> R<(Value, Option<Value>)> {
        if !actor.can(PERM_HANDOVER) {
            return Err(forbidden("Cần quyền bàn giao công việc (admin.handover.manage)"));
        }
        if from == actor.id {
            return Err(forbidden("Không tự bàn giao và thu hồi quyền của chính mình — nhờ người khác có quyền thực hiện"));
        }
        let f = self.user_row(from).await?.ok_or_else(|| not_found("Không tìm thấy nhân sự"))?;
        let from_admin = self.rows(Q_ROLES, &[json!(from)]).await?.iter().any(|r| vi(r, "is_admin") == Some(1));
        if from_admin && !actor.is_admin {
            return Err(forbidden("Người này là quản trị hệ thống — chỉ quản trị hệ thống được bàn giao"));
        }
        let Some(to) = to.filter(|t| *t > 0) else { return Ok((f, None)) };
        if to == from {
            return Err(bad("Người nhận phải khác người bàn giao"));
        }
        if to == actor.id {
            return Err(forbidden("Không tự nhận bàn giao về chính mình — nhờ người khác có quyền thực hiện"));
        }
        let t = self
            .row("SELECT id, full_name FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active' AND COALESCE(account_type, 'staff') = 'staff'", &[json!(to)])
            .await?
            .ok_or_else(|| bad("Người nhận bàn giao phải là cán bộ đang hoạt động"))?;
        Ok((f, Some(t)))
    }

    pub(super) async fn handover_preview(&self, actor: &User, from: i64, to: Option<i64>) -> R<Value> {
        let (f, t) = self.handover_pair(actor, from, to).await?;
        let to = t.as_ref().and_then(|t| vi(t, "id")).unwrap_or(0);
        let mut categories = Vec::new();
        for c in CATS {
            let count = self.n(c.count, from, to).await?;
            let skipped = if c.skip.is_empty() { 0 } else { self.n(c.skip, from, to).await? };
            if count > 0 || skipped > 0 {
                categories.push(json!({ "key": c.key, "label": c.label, "count": count, "skipped": skipped, "skip_reason": c.skip_reason }));
            }
        }
        let mut memberships = Vec::new();
        for (label, count, _) in MEMBERSHIPS {
            let n = self.n(count, from, 0).await?;
            if n > 0 {
                memberships.push(json!({ "label": label, "count": n }));
            }
        }
        let roles = self.rows(Q_ROLES, &[json!(from)]).await?;
        let held: Vec<i64> = match to {
            0 => vec![],
            _ => self.rows(Q_ROLES, &[json!(to)]).await?.iter().filter_map(|r| vi(r, "id")).collect(),
        };
        let roles: Vec<Value> = roles
            .iter()
            .map(|r| json!({ "id": r["id"], "name": r["name"], "successor_has": vi(r, "id").is_some_and(|i| held.contains(&i)) }))
            .collect();
        Ok(json!({
            "from": { "id": from, "full_name": f["full_name"], "status": f["status"], "department_name": f["department_name"] },
            "to": t,
            "categories": categories,
            "access": {
                "roles": roles,
                "groups": self.rows(Q_GROUPS, &[json!(from)]).await?,
                "memberships": memberships,
                "sessions": self.n("SELECT COUNT(*) FROM sessions WHERE user_id = ?1", from, 0).await?,
                "tokens": self.n("SELECT COUNT(*) FROM api_tokens WHERE user_id = ?1 AND revoked_at IS NULL", from, 0).await?,
                "delegations": self.n("SELECT COUNT(*) FROM dl_delegations WHERE (principal_id = ?1 OR delegate_id = ?1) AND status = 'active' AND deleted_at IS NULL", from, 0).await?,
            },
            // Tài sản đang giữ phải bàn giao bằng biên bản ở phân hệ Tài sản (người nhận xác nhận).
            "assets_held": self.n("SELECT COUNT(*) FROM ast_assets WHERE holder_id = ?1 AND deleted_at IS NULL", from, 0).await?,
            "can_disable": actor.can(PERM_USERS),
        }))
    }

    pub(super) async fn handover_execute(&self, actor: &User, from: i64, body: &Value) -> R<Value> {
        let to = body.get("to_user_id").and_then(Value::as_i64);
        let (f, t) = self.handover_pair(actor, from, to).await?;
        let keys: Vec<String> = body.get("categories").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
        if let Some(bad_key) = keys.iter().find(|k| !CATS.iter().any(|c| c.key == k.as_str())) {
            return Err(bad(format!("Nhóm việc không hợp lệ: {bad_key}")));
        }
        if !keys.is_empty() && t.is_none() {
            return Err(bad("Chọn người nhận bàn giao"));
        }
        let rv = body.get("revoke").cloned().unwrap_or_else(|| json!({}));
        let flag = |k: &str| rv.get(k).and_then(Value::as_bool).unwrap_or(false);
        let ids = |k: &str| -> Vec<i64> { rv.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default() };
        let (role_ids, group_ids) = (ids("roles"), ids("groups"));
        let disable = body.get("disable_account").and_then(Value::as_bool).unwrap_or(false);
        if disable && !actor.can(PERM_USERS) {
            return Err(forbidden("Khóa tài khoản cần quyền quản lý người dùng (admin.users.manage)"));
        }
        if keys.is_empty() && role_ids.is_empty() && group_ids.is_empty() && !flag("memberships") && !flag("sessions") && !flag("tokens") && !flag("delegations") && !disable {
            return Err(bad("Chưa chọn việc cần chuyển hoặc quyền cần thu hồi"));
        }
        let to_id = t.as_ref().and_then(|t| vi(t, "id")).unwrap_or(0);
        let now = now_str();
        let mut tx = self.db.begin().await.map_err(db_err)?;
        let mut moved = Vec::new();
        let mut total = 0i64;
        for c in CATS.iter().filter(|c| keys.iter().any(|k| k == c.key)) {
            let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(c.count.to_string())).bind(from).bind(to_id).fetch_one(&mut *tx).await.map_err(db_err)?;
            if n == 0 {
                continue;
            }
            if c.key == "drive" {
                move_drive(&mut tx, from, to_id, &vs_of(&f, "full_name"), actor.id, &now).await?;
            }
            for sql in c.run {
                sqlx::query(sqlx::AssertSqlSafe(sql.to_string())).bind(from).bind(to_id).execute(&mut *tx).await.map_err(db_err)?;
            }
            total += n;
            moved.push(json!({ "key": c.key, "label": c.label, "count": n }));
        }

        let mut revoked = Vec::new();
        let mut note = |label: &str, n: u64| {
            if n > 0 {
                revoked.push(json!({ "label": label, "count": n }));
            }
        };
        for rid in &role_ids {
            let n = sqlx::query("DELETE FROM user_roles WHERE user_id = ? AND role_id = ?").bind(from).bind(rid).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
            note("Vai trò", n);
        }
        for gid in &group_ids {
            let n = sqlx::query("DELETE FROM user_group_members WHERE user_id = ? AND group_id = ?").bind(from).bind(gid).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
            note("Nhóm người dùng", n);
        }
        if flag("memberships") {
            for (label, _, del) in MEMBERSHIPS {
                let n = sqlx::query(sqlx::AssertSqlSafe(del.to_string())).bind(from).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
                note(label, n);
            }
        }
        if flag("delegations") {
            let n = sqlx::query("UPDATE dl_delegations SET status = 'cancelled', cancelled_at = ?1, cancelled_by = ?2, cancel_reason = 'Bàn giao nhân sự', updated_at = ?1 WHERE (principal_id = ?3 OR delegate_id = ?3) AND status = 'active' AND deleted_at IS NULL")
                .bind(&now).bind(actor.id).bind(from).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
            note("Ủy quyền đang hiệu lực", n);
        }
        if disable {
            let n = sqlx::query("UPDATE users SET status = 'disabled', updated_at = ? WHERE id = ? AND status <> 'disabled'").bind(&now).bind(from).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
            note("Khóa tài khoản", n);
        }
        if flag("tokens") || disable {
            let n = sqlx::query("UPDATE api_tokens SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL").bind(&now).bind(actor.id).bind(from).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
            note("Mã truy cập API", n);
        }
        // Đổi vai trò/nhóm/quyền đối tượng thì phiên cũ cũng bị ngắt, để quyền mới có hiệu lực ngay.
        if flag("sessions") || disable {
            let n = sqlx::query("DELETE FROM sessions WHERE user_id = ?").bind(from).execute(&mut *tx).await.map_err(db_err)?.rows_affected();
            note("Phiên đăng nhập", n);
        }

        let results = json!({ "moved": moved, "revoked": revoked });
        let text = body.get("note").and_then(Value::as_str).map(|s| s.trim().chars().take(1000).collect::<String>()).filter(|s| !s.is_empty());
        let log_id = sqlx::query("INSERT INTO handover_logs (from_user_id, to_user_id, actor_id, results, total, disabled_account, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(from).bind(to_id).bind(actor.id).bind(results.to_string()).bind(total).bind(disable as i64).bind(text).bind(&now)
            .execute(&mut *tx).await.map_err(db_err)?.last_insert_rowid();
        if to_id > 0 && total > 0 {
            sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, 'admin.handover', ?, ?, '/hrm', 'handover', ?, ?, 0, ?, 1)")
                .bind(to_id)
                .bind(format!("Bạn nhận bàn giao {total} mục công việc của {}", vs_of(&f, "full_name")))
                .bind(moved.iter().map(|m| format!("{}: {}", m["label"].as_str().unwrap_or(""), m["count"])).collect::<Vec<_>>().join("; "))
                .bind(log_id).bind(actor.id).bind(&now)
                .execute(&mut *tx).await.map_err(db_err)?;
        }
        tx.commit().await.map_err(db_err)?;
        Ok(json!({ "ok": true, "id": log_id, "total": total, "moved": results["moved"], "revoked": results["revoked"] }))
    }
}

fn vs_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").to_string()
}

/// Gom toàn bộ tệp/thư mục riêng vào một thư mục "Bàn giao từ …" trong không gian của người nhận.
async fn move_drive(tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>, from: i64, to: i64, name: &str, actor: i64, now: &str) -> R<()> {
    let root = sqlx::query("INSERT INTO drive_folders (space, owner_id, parent_id, name, created_by, created_at, updated_at) VALUES ('my', ?, NULL, ?, ?, ?, ?) RETURNING id")
        .bind(to).bind(format!("Bàn giao từ {name} ({})", &now[..10])).bind(actor).bind(now).bind(now)
        .fetch_one(&mut **tx).await.map_err(db_err)?
        .get::<i64, _>(0);
    for sql in [
        "UPDATE drive_folders SET parent_id = ?3 WHERE space = 'my' AND owner_id = ?1 AND parent_id IS NULL",
        "UPDATE drive_files SET folder_id = ?3 WHERE space = 'my' AND owner_id = ?1 AND folder_id IS NULL",
        "UPDATE drive_folders SET owner_id = ?2 WHERE space = 'my' AND owner_id = ?1",
        "UPDATE drive_files SET owner_id = ?2, lock_user_id = NULL, lock_expires_at = NULL WHERE space = 'my' AND owner_id = ?1",
    ] {
        sqlx::query(sql).bind(from).bind(to).bind(root).execute(&mut **tx).await.map_err(db_err)?;
    }
    Ok(())
}

// ── Tuyến ────────────────────────────────────────────────────────────────────────────────────
pub(super) async fn preview(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, Path(uid): Path<String>, Query(q): Query<HashMap<String, String>>) -> Out {
    let uid = id_param(&uid)?;
    let to = q.get("to").and_then(|x| x.parse().ok());
    ok(e(svc.handover_preview(&u, uid, to).await)?)
}

pub(super) async fn execute(Extension(svc): Extension<HrmService>, AuthUser(u): AuthUser, h: HeaderMap, Path(uid): Path<String>, Json(body): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let uid = id_param(&uid)?;
    let out = e(svc.handover_execute(&u, uid, &body).await)?;
    svc.audit(Some(u.id), "handover.execute", "user", Some(uid), &format!("Bàn giao nhân sự: chuyển {} mục, thu hồi {} loại quyền", out["total"], out["revoked"].as_array().map_or(0, Vec::len)), None).await;
    ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: admin, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    async fn setup() -> HrmService {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        for sql in [
            "INSERT INTO users (id, username, full_name, status) VALUES (1,'qt','Quản trị mẫu','active'),(2,'a','Người A mẫu','active'),(3,'b','Người B mẫu','active'),(4,'c','Người C mẫu','active')",
            "INSERT INTO roles (id, code, name) VALUES (90,'bg_admin','Quản trị mẫu'),(91,'bg_staff','Chuyên viên mẫu')",
            "INSERT INTO role_permissions (role_id, perm_code) VALUES (90,'*')",
            "INSERT INTO user_roles (user_id, role_id) VALUES (2,91)",
            "INSERT INTO tasks (id, title, assignee_id, assigner_id, status) VALUES (1,'mở',2,4,'doing'),(2,'xong',2,4,'done')",
            "INSERT INTO departments (id, name, head_user_id) VALUES (50,'Phòng mẫu',2)",
            "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES ('s1',2,'2026-01-01','2099-01-01')",
            "INSERT INTO task_project_members (project_id, user_id, role) VALUES (7,2,'member')",
            "INSERT INTO req_requests (id, type_id, title, requester_id, status) VALUES (1,1,'của B',3,'pending'),(2,1,'của C',4,'pending')",
            "INSERT INTO req_approvers (step_id, request_id, user_id, status) VALUES (1,1,2,'pending'),(2,2,2,'pending')",
            "INSERT INTO drive_folders (id, space, owner_id, name) VALUES (5,'my',2,'Riêng')",
            "INSERT INTO drive_files (id, space, owner_id, folder_id, name) VALUES (6,'my',2,NULL,'a.txt')",
        ] {
            sqlx::query("PRAGMA foreign_keys = OFF").execute(&db).await.unwrap();
            sqlx::query(sql).execute(&db).await.unwrap();
        }
        HrmService::new(db)
    }

    #[tokio::test]
    async fn dem_viec_mo_chi_khi_dang_nghi_viec_va_thu_kem_tep() {
        let svc = setup().await;
        assert_eq!(offboard_pending(&svc.db, 2).await.unwrap(), 0, "không có quy trình nghỉ việc thì không chặn");
        sqlx::query("INSERT INTO ob_processes (id, kind, template_name, employee_id, start_date, status) VALUES (1, 'offboard', 'Nghỉ việc', 2, '2026-12-01', 'active')").execute(&svc.db).await.unwrap();
        assert!(offboard_pending(&svc.db, 2).await.unwrap() > 0);
        svc.queue_mail("a@example.invalid", 2, "hrm.document", "Thử", "Nội dung", &[("hd.pdf".into(), b"%PDF".to_vec())]).await.unwrap();
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM email_attachments a JOIN email_queue q ON q.id = a.mail_id").fetch_one(&svc.db).await.unwrap();
        assert_eq!(n, 1);
    }

    #[tokio::test]
    async fn moi_cau_sql_chay_duoc_tren_luoc_do() {
        let svc = setup().await;
        for c in CATS {
            svc.n(c.count, 2, 3).await.unwrap_or_else(|_| panic!("đếm {}", c.key));
            if !c.skip.is_empty() {
                svc.n(c.skip, 2, 3).await.unwrap_or_else(|_| panic!("bỏ qua {}", c.key));
            }
        }
        let hr = user(1, &[PERM_HANDOVER, PERM_USERS], false);
        let keys: Vec<&str> = CATS.iter().map(|c| c.key).collect();
        svc.handover_execute(&hr, 2, &json!({ "to_user_id": 3, "categories": keys, "revoke": { "memberships": true, "delegations": true, "tokens": true } })).await.unwrap();
    }

    #[tokio::test]
    async fn chuyen_viec_va_thu_hoi_that() {
        let svc = setup().await;
        let hr = user(1, &[PERM_HANDOVER, PERM_USERS], false);
        let p = svc.handover_preview(&hr, 2, Some(3)).await.unwrap();
        let cat = |k: &str| p["categories"].as_array().unwrap().iter().find(|c| c["key"] == json!(k)).cloned().unwrap_or(Value::Null);
        assert_eq!(cat("tasks")["count"], json!(1));
        // Đề xuất do chính người nhận lập không chuyển cho họ tự duyệt.
        assert_eq!(cat("requests")["count"], json!(1));
        assert_eq!(cat("requests")["skipped"], json!(1));
        assert!(!p.to_string().contains("của C"), "chỉ trả số lượng, không trả tiêu đề");
        svc.handover_execute(&hr, 2, &json!({ "to_user_id": 3, "categories": ["tasks","requests","management","drive"], "revoke": { "roles": [91], "memberships": true }, "disable_account": true })).await.unwrap();
        let q = |sql: &'static str| { let svc = svc.clone(); async move { svc.n(sql, 2, 3).await.unwrap() } };
        assert_eq!(q("SELECT assignee_id FROM tasks WHERE id = 1").await, 3);
        assert_eq!(q("SELECT assignee_id FROM tasks WHERE id = 2").await, 2, "việc đã xong giữ nguyên người làm");
        assert_eq!(q("SELECT head_user_id FROM departments WHERE id = 50").await, 3);
        assert_eq!(q("SELECT user_id FROM req_approvers WHERE request_id = 2").await, 3);
        assert_eq!(q("SELECT user_id FROM req_approvers WHERE request_id = 1").await, 2);
        assert_eq!(q("SELECT COUNT(*) FROM user_roles WHERE user_id = ?1").await, 0);
        assert_eq!(q("SELECT COUNT(*) FROM sessions WHERE user_id = ?1").await, 0);
        assert_eq!(q("SELECT COUNT(*) FROM task_project_members WHERE user_id = ?1").await, 0);
        assert_eq!(q("SELECT COUNT(*) FROM users WHERE id = ?1 AND status = 'disabled'").await, 1);
        assert_eq!(q("SELECT owner_id FROM drive_files WHERE id = 6").await, 3);
        assert_eq!(q("SELECT COUNT(*) FROM drive_files f JOIN drive_folders d ON d.id = f.folder_id WHERE f.id = 6 AND d.owner_id = ?2").await, 1);
    }

    #[tokio::test]
    async fn chan_tu_nhan_tu_thu_hoi_va_vuot_quyen() {
        let svc = setup().await;
        let hr = user(1, &[PERM_HANDOVER], false);
        assert!(svc.handover_preview(&user(4, &[PERM_MANAGE], false), 2, Some(3)).await.is_err(), "thiếu quyền bàn giao");
        assert!(svc.handover_preview(&hr, 1, Some(3)).await.is_err(), "tự thu hồi quyền của mình");
        assert!(svc.handover_preview(&hr, 2, Some(1)).await.is_err(), "tự nhận bàn giao");
        assert!(svc.handover_preview(&hr, 2, Some(2)).await.is_err());
        assert!(svc.handover_execute(&hr, 2, &json!({ "disable_account": true })).await.is_err(), "khóa tài khoản cần quyền quản lý người dùng");
        svc.exec("INSERT INTO user_roles (user_id, role_id) VALUES (4, 90)", &[]).await.unwrap();
        assert!(svc.handover_preview(&hr, 4, Some(3)).await.is_err(), "người không phải quản trị không được động vào quản trị hệ thống");
    }
}
