//! Luật TỆP theo từng loại thực thể — bản Rust của `entities.register(...)` trong `server/modules/*/index.js`.
//!
//! Sổ này TỰ DỰNG, KHÔNG phụ thuộc `PORTED_MODULES`: bản Node nạp mọi phân hệ, nên thiếu một loại ở đây là
//! tệp của loại đó rơi sang nhánh "chưa đăng ký" (quản trị `*` xem/xóa được) — lộ hồ sơ. Kiểm thử
//! `phu_du_moi_loai_node_khai` đối chiếu [`TYPES`] với mã Node; thêm loại mới ở Node phải thêm ở đây.
//!
//! `canView`/`canAttach` dùng lại `EntityAccess` của phân hệ khi bản đó khớp Node; chỗ lệch hoặc chưa có
//! thì viết tại đây. `canViewFile`, `canDeleteFile`, `isFileLocked` chỉ có ở đây.
//! Mọi lỗi truy vấn ⇒ từ chối (khóa trình ký: coi như đang khóa).

use platform_core::entity::EntityRegistry;
use platform_core::{PgPool, User};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;

use crate::tables_svc::{one, vi, vs, P};
use crate::{
    admin, assets, assets_audits, assets_http, assets_moves, attendance, booking, chat, citizen, docs, drive, esign, goals, gpmb, hrm, ipm, kpi,
    meetings, news, onboarding, recruit, requests, tables_svc, tasks, timeoff, training, workflow,
};

/// Mọi loại thực thể bản Node đăng ký.
pub(super) const TYPES: &[&str] = &[
    "user",
    "asset", "asset_move", "asset_audit",
    "attendance_correction",
    "booking",
    "chat_conversation", "chat_message",
    "citizen_petition", "citizen_reception", "citizen_template",
    "doc_incoming", "doc_outgoing", "doc_outgoing_signed", "doc_internal", "doc_archive_file",
    "doc_incoming_mat", "doc_outgoing_mat", "doc_outgoing_signed_mat", "doc_template",
    "drive_file",
    "esign_doc", "esign_signature",
    "goal",
    "gpmb_case",
    "hrm_contract", "hrm_profile", "hrm_document", "hrm_change_request", "hrm_decision", "hrm_template",
    "ipm_project", "ipm_legal", "ipm_contract", "ipm_package",
    "kpi_evaluation", "kpi_violation",
    "meeting", "meeting_template", "meeting_minutes",
    "news_kb", "news_lib", "news_post",
    "ob_process", "ob_template_item",
    "rc_candidate", "rc_campaign", "rc_plan",
    "request", "request_print_tpl",
    "tables_record",
    "task", "task_cf", "task_project",
    "timeoff_request", "timeoff_template",
    "tr_lesson", "tr_course", "tr_plan",
    "workflow_job", "workflow_print_tpl", "workflow_template",
];

/// Thông tin tệp cần cho luật xóa / khóa.
pub(super) struct FileRef<'a> {
    pub id: i64,
    pub entity: Option<&'a str>,
    pub entity_id: Option<i64>,
    pub uploaded_by: Option<i64>,
}

pub(super) enum Delete {
    Allow,
    Deny,
    Locked,
}

pub(super) struct Rules {
    pub db: PgPool,
    reg: EntityRegistry,
    meetings: meetings::MeetingService,
    booking: booking::BookingService,
    hrm: hrm::HrmService,
    docs: docs::DocsService,
    news: news::NewsService,
    tasks: tasks::TaskService,
    assets: assets::AssetService,
    gpmb: gpmb::GpmbService,
    training: training::TrainingService,
    recruit: recruit::RecruitService,
}

impl Rules {
    pub(super) fn new(db: PgPool, upload_dir: PathBuf) -> Self {
        let mut reg = EntityRegistry::new();
        let meetings_svc = meetings::MeetingService::new(db.clone());
        let booking_svc = booking::BookingService::new(db.clone());
        let hrm_svc = hrm::HrmService::new(db.clone());
        let docs_svc = docs::DocsService::new(db.clone());
        let news_svc = news::NewsService::new(db.clone());
        let tasks_svc = tasks::TaskService::new(db.clone());
        let requests_svc = requests::RequestService::new(db.clone());
        let gpmb_svc = gpmb::GpmbService::new(db.clone());
        let training_svc = training::TrainingService::new(db.clone());
        let recruit_svc = recruit::RecruitService::new(db.clone());
        let chat_svc = chat::ChatService::new(db.clone());
        let esign_svc = esign::EsignService::new(db.clone(), upload_dir.clone());
        let kpi_svc = kpi::KpiService::new(db.clone());

        reg.register("user", Arc::new(admin::UserEntity(db.clone())));
        reg.register("attendance_correction", Arc::new(attendance::CorrectionEntity(attendance::Svc::new(db.clone()))));
        reg.register("booking", Arc::new(booking::BookingEntity::new(booking_svc.clone())));
        reg.register("chat_conversation", Arc::new(chat::ChatConversationEntity(chat_svc.clone())));
        reg.register("chat_message", Arc::new(chat::ChatMessageEntity(chat_svc)));
        reg.register("doc_incoming", Arc::new(docs::DocIncomingEntity::new(docs_svc.clone())));
        reg.register("doc_outgoing", Arc::new(docs::DocOutgoingEntity::new(docs_svc.clone())));
        reg.register("doc_internal", Arc::new(docs::internal::DocInternalEntity(docs_svc.clone())));
        reg.register("doc_archive_file", Arc::new(docs::archive::DocArchiveEntity(docs_svc.clone())));
        reg.register("drive_file", Arc::new(drive::DriveEntity::new(drive::DriveService::new(db.clone(), upload_dir))));
        reg.register("esign_doc", Arc::new(esign::EsignDocEntity(esign_svc.clone())));
        reg.register("esign_signature", Arc::new(esign::EsignSigEntity(esign_svc)));
        reg.register("goal", Arc::new(goals::GoalEntity::new(goals::GoalService::new(db.clone()))));
        // Dòng 597 — bình luận gắn vào từng lần check-in; quyền mượn nguyên của mục tiêu cha.
        reg.register("goal_checkin", Arc::new(goals::GoalCheckinEntity::new(goals::GoalService::new(db.clone()))));
        reg.register("hrm_contract", Arc::new(hrm::HrmContractEntity::new(hrm_svc.clone())));
        reg.register("hrm_profile", Arc::new(hrm::HrmProfileEntity::new(hrm_svc.clone())));
        reg.register("kpi_evaluation", Arc::new(kpi::KpiEvaluationEntity(kpi_svc.clone())));
        reg.register("kpi_violation", Arc::new(kpi::KpiViolationEntity(kpi_svc)));
        reg.register("meeting", Arc::new(meetings::MeetingEntity::new(meetings_svc.clone())));
        reg.register("news_post", Arc::new(news::NewsPostEntity::new(news_svc.clone())));
        reg.register("request", Arc::new(requests::RequestEntity::new(requests_svc.clone())));
        reg.register("task", Arc::new(tasks::TaskEntity::new(tasks_svc.clone())));
        reg.register("task_project", Arc::new(tasks::TaskProjectEntity::new(tasks_svc.clone())));
        reg.register("timeoff_request", Arc::new(timeoff::TimeoffEntity::new(db.clone())));
        reg.register("workflow_job", Arc::new(workflow::WorkflowJobEntity(workflow::WorkflowService::new(db.clone()))));
        for (n, e) in citizen::entities(citizen::CitizenService::new(db.clone())) {
            reg.register(n, e);
        }
        for (n, e) in gpmb::entities(gpmb_svc.clone()) {
            reg.register(n, e);
        }
        for (n, e) in ipm::entities(ipm::IpmService::new(db.clone())) {
            reg.register(n, e);
        }
        for (n, e) in onboarding::entities(db.clone()) {
            reg.register(n, e);
        }
        for (n, e) in recruit::entities(recruit_svc.clone()) {
            reg.register(n, e);
        }
        for (n, e) in training::entities(training_svc.clone()) {
            reg.register(n, e);
        }
        Self {
            meetings: meetings_svc,
            booking: booking_svc,
            hrm: hrm_svc,
            docs: docs_svc,
            news: news_svc,
            tasks: tasks_svc,
            assets: assets::AssetService::new(db.clone()),
            gpmb: gpmb_svc,
            training: training_svc,
            recruit: recruit_svc,
            reg,
            db,
        }
    }

    pub(super) fn known(t: &str) -> bool {
        TYPES.contains(&t)
    }

    async fn row(&self, sql: &str, id: i64) -> Option<Value> {
        one(&self.db, sql, &[P::I(id)]).await
    }

    async fn exists(&self, sql: &str, id: i64) -> bool {
        self.row(sql, id).await.is_some()
    }

    async fn doc_in(&self, id: i64) -> Option<Value> {
        self.docs.get_in(id).await.ok().flatten()
    }
    async fn doc_out(&self, id: i64) -> Option<Value> {
        self.docs.get_out(id).await.ok().flatten()
    }
    async fn doc_int(&self, id: i64) -> Option<Value> {
        self.row("SELECT * FROM doc_internal WHERE id = ? AND deleted_at IS NULL", id).await
    }
    async fn archive_file(&self, id: i64) -> Option<Value> {
        self.row("SELECT * FROM doc_archive_files WHERE id = ? AND deleted_at IS NULL", id).await
    }
    async fn kb(&self, id: i64) -> Option<Value> {
        self.row("SELECT author_id, status FROM news_kb_articles WHERE id = ? AND deleted_at IS NULL", id).await
    }
    fn kb_manager(&self, u: &User) -> bool {
        news::extra::is_kb_manager(&self.news, u)
    }
    fn kb_edit(&self, u: &User, a: &Value) -> bool {
        vi(a, "author_id") == u.id || self.kb_manager(u)
    }

    /// Thêm / xoá tệp là đổi nội dung: bài đã đăng thì chỉ người quản lý, khỏi lách bước duyệt.
    fn kb_files(&self, u: &User, a: &Value) -> bool {
        self.kb_manager(u) || (vi(a, "author_id") == u.id && vs(a, "status") != "published")
    }

    /// Vai trò trong bảng của một bản ghi (`recTable` của Node: bản ghi không lọc xóa mềm, bảng thì có).
    /// Bản ghi nằm ngoài luật xem dòng của người này thì coi như không có vai trò.
    async fn table_role(&self, u: &User, record_id: i64) -> Option<&'static str> {
        let r = self.row("SELECT table_id FROM tbl_records WHERE id = ?", record_id).await?;
        let t = tables_svc::get_table(&self.db, vi(&r, "table_id")).await?;
        let role = tables_svc::role_of(&self.db, u, &t).await?;
        let scope = tables_svc::rows::scope(&self.db, u, vi(&t, "id"), role, "r").await;
        tables_svc::rows::record_in(&self.db, record_id, &scope).await.then_some(role)
    }

    /// Tệp của bản ghi bảng nằm trong cột mà vai trò này không thấy thì không tải, không liệt kê.
    pub(super) async fn column_allows(&self, u: &User, t: &str, id: i64, file_id: i64) -> bool {
        t != "tables_record" || tables_svc::file_access(&self.db, u, id, file_id).await.0
    }

    async fn meeting_manage(&self, u: &User, id: i64) -> bool {
        matches!(self.meetings.get(id).await, Ok(Some(m)) if self.meetings.can_manage(u, &m))
    }

    /// `canView` của Node. Loại lạ ⇒ false.
    pub(super) async fn view(&self, u: &User, t: &str, id: i64) -> bool {
        match t {
            "asset" => match assets_moves::get_asset(&self.assets, id).await {
                Some(a) => assets_http::can_view_asset(&self.assets, u, &a).await,
                None => false,
            },
            "asset_move" => match self.row("SELECT * FROM ast_moves WHERE id = ? AND deleted_at IS NULL", id).await {
                Some(m) => assets_moves::can_view_move(&self.assets, u, &m).await,
                None => false,
            },
            "asset_audit" => match self.row("SELECT * FROM ast_audits WHERE id = ? AND deleted_at IS NULL", id).await {
                Some(a) => assets_audits::audit_role(&self.assets, u, &a).await.is_some(),
                None => false,
            },
            "meeting_minutes" => self.reg.can_view(u, "meeting", id).await,
            // Node khai `canView: () => true` — kể cả id không tồn tại.
            "user" | "meeting_template" | "timeoff_template" => true,
            // Node dùng `rbac.can` cho quyền quản lý ⇒ quản trị `*` xem được mẫu (chỉ mẫu, không phải đơn thư).
            "citizen_template" => u.can("citizen.manage") || self.reg.can_view(u, t, id).await,
            "hrm_document" => match self.hrm.get_document(id).await.ok().flatten() {
                Some(d) => self.hrm.can_view_document(u, &d).await.unwrap_or(false),
                None => false,
            },
            "hrm_change_request" => self.hrm.get_change_request(id).await.ok().flatten().is_some_and(|c| hrm::HrmService::can_view_change_request(u, &c)),
            "hrm_decision" => {
                let Some(d) = self.hrm.get_decision(id).await.ok().flatten() else { return false };
                let uid = vi(&d, "user_id");
                if uid == u.id || hrm::HrmService::can_view_all(u) {
                    return true;
                }
                self.hrm.user_row(uid).await.ok().flatten().is_some_and(|o| hrm::HrmService::can_view_profile(u, &o))
            }
            "hrm_template" => hrm::HrmService::can_manage(u),
            "news_kb" => self.kb(id).await.is_some_and(|a| vs(&a, "status") == "published" || self.kb_edit(u, &a)),
            "news_lib" => self.exists("SELECT id FROM news_library WHERE id = ? AND deleted_at IS NULL", id).await,
            "task_cf" => self.reg.can_view(u, "task", id).await,
            "tables_record" => self.table_role(u, id).await.is_some(),
            "request_print_tpl" => self.exists("SELECT id FROM req_print_templates WHERE id = ? AND deleted_at IS NULL", id).await,
            "workflow_print_tpl" => self.exists("SELECT id FROM wf_print_templates WHERE id = ? AND deleted_at IS NULL", id).await,
            "workflow_template" => self.exists("SELECT id FROM wf_templates WHERE id = ? AND deleted_at IS NULL", id).await,
            "doc_outgoing_signed" => self.docs.can_view_out(u, id).await,
            "doc_incoming_mat" | "doc_outgoing_mat" | "doc_outgoing_signed_mat" => false,
            "doc_template" => ["admin.settings.manage", docs::PERM_IN_MANAGE, docs::PERM_OUT_ISSUE, docs::PERM_INT_ISSUE].iter().any(|p| u.can(p)),
            _ => self.reg.can_view(u, t, id).await,
        }
    }

    /// `canViewFile` của Node: mở/tải/liệt kê TỆP. Đơn thư, lượt tiếp đòi thêm quyền xem danh tính.
    pub(super) async fn view_file(&self, u: &User, t: &str, id: i64) -> bool {
        match t {
            "citizen_petition" => citizen::get_petition(&self.db, id)
                .await
                .is_some_and(|p| citizen::can_view_petition(u, &p) && citizen::identity_visible(u, &p)),
            "citizen_reception" => match citizen::get_reception(&self.db, id).await {
                Some(x) if citizen::can_view_reception(u, &x) => citizen::identity_visible(u, &citizen::reception_vis_rec(&self.db, u, &x).await),
                _ => false,
            },
            _ => self.view(u, t, id).await,
        }
    }

    /// `canAttach` của Node.
    pub(super) async fn attach(&self, u: &User, t: &str, id: i64) -> bool {
        let secret = |d: &Value| !matches!(vs(d, "secrecy").as_str(), "" | "normal");
        let is = |d: &Value, col: &str| vi(d, col) == u.id;
        let st = |d: &Value, list: &[&str]| list.contains(&vs(d, "status").as_str());
        match t {
            "task" => self.reg.can_view(u, "task", id).await,
            "task_cf" => self.reg.can_attach(u, "task", id).await,
            "doc_incoming" | "doc_incoming_mat" => match self.doc_in(id).await {
                Some(d) => secret(&d) == (t == "doc_incoming_mat") && self.docs.can_view_in(u, id).await && (u.can(docs::PERM_IN_MANAGE) || is(&d, "created_by")),
                None => false,
            },
            "doc_outgoing" | "doc_outgoing_mat" => match self.doc_out(id).await {
                Some(d) => {
                    secret(&d) == (t == "doc_outgoing_mat")
                        && self.docs.can_view_out(u, id).await
                        && (docs::DocsService::is_drafter(u, &d) && st(&d, &["draft", "returned"]) || is(&d, "reviewer_id") || is(&d, "signer_id"))
                }
                None => false,
            },
            "doc_outgoing_signed" | "doc_outgoing_signed_mat" => match self.doc_out(id).await {
                Some(d) => {
                    secret(&d) == (t == "doc_outgoing_signed_mat")
                        && self.docs.can_view_out(u, id).await
                        && (st(&d, &["signing", "signed"]) && is(&d, "signer_id") || st(&d, &["signed", "issued"]) && u.can(docs::PERM_OUT_ISSUE))
                }
                None => false,
            },
            "doc_archive_file" => self.archive_file(id).await.is_some_and(|f| archive_edit(u, &f)),
            "doc_template" | "meeting_template" => false,
            "asset" => u.can(assets::PERM_MANAGE),
            "asset_move" => self
                .row("SELECT * FROM ast_moves WHERE id = ? AND deleted_at IS NULL", id)
                .await
                .is_some_and(|m| u.can(assets::PERM_MANAGE) || is(&m, "created_by") || is(&m, "to_user_id")),
            "asset_audit" => match self.row("SELECT * FROM ast_audits WHERE id = ? AND deleted_at IS NULL", id).await {
                Some(a) => matches!(assets_audits::audit_role(&self.assets, u, &a).await, Some("manage" | "team")),
                None => false,
            },
            "meeting_minutes" => self.meeting_manage(u, id).await,
            "hrm_document" => self.hrm.get_document(id).await.ok().flatten().is_some() && hrm::HrmService::has_sensitive(u),
            "hrm_change_request" => self.hrm.get_change_request(id).await.ok().flatten().is_some_and(|c| {
                hrm::HrmService::has_sensitive(u) || vs(&c, "status") == "pending" && (is(&c, "user_id") || is(&c, "created_by"))
            }),
            "hrm_decision" => self.hrm.get_decision(id).await.ok().flatten().is_some() && hrm::HrmService::can_manage(u),
            "hrm_template" => hrm::HrmService::can_manage(u),
            "news_kb" => self.kb(id).await.is_some_and(|a| self.kb_files(u, &a)),
            "news_lib" => self.kb_manager(u),
            "user" | "timeoff_template" => true,
            "tables_record" => matches!(self.table_role(u, id).await, Some("manager" | "editor")),
            "request_print_tpl" => u.can(requests::PERM_TYPES),
            "workflow_print_tpl" | "workflow_template" => u.can(workflow::PERM_TEMPLATES),
            _ => self.reg.can_attach(u, t, id).await,
        }
    }

    /// `canDeleteFile` của Node. `None` = loại KHÔNG khai luật (⇒ quản trị hoặc người tải).
    /// Loại có trong [`TYPES`] mà không liệt kê ở đây ⇒ từ chối.
    async fn delete_rule(&self, u: &User, t: &str, id: i64, f: &FileRef<'_>) -> Option<bool> {
        let mine = f.uploaded_by == Some(u.id);
        let is = |d: &Value, col: &str| vi(d, col) == u.id;
        let st = |d: &Value, list: &[&str]| list.contains(&vs(d, "status").as_str());
        let ok = match t {
            // Node KHÔNG khai canDeleteFile cho các loại này.
            "user" | "asset_move" | "asset_audit" | "attendance_correction" | "goal" | "kpi_evaluation" | "kpi_violation" | "task"
            | "tr_course" | "tr_plan" | "rc_plan" | "workflow_template" | "chat_conversation" => return None,
            // Node khai `() => false`.
            "chat_message" | "citizen_petition" | "citizen_reception" | "citizen_template" | "drive_file" | "esign_doc" | "esign_signature"
            | "doc_template" => false,
            "asset" => u.can(assets::PERM_MANAGE),
            "booking" => match self.booking.get(id).await {
                Ok(Some(b)) => {
                    let res = self.booking.get_resource(&b.resource_kind, b.resource_id).await.ok().flatten();
                    res.is_some_and(|r| u.can(booking::PERM_MANAGE) || r.manager_id == Some(u.id))
                }
                _ => false,
            },
            "doc_incoming" | "doc_incoming_mat" => u.can(docs::PERM_IN_MANAGE) && self.doc_in(id).await.is_some(),
            "doc_outgoing" | "doc_outgoing_mat" => self
                .doc_out(id)
                .await
                .is_some_and(|d| docs::DocsService::is_drafter(u, &d) && st(&d, &["draft", "returned"])),
            "doc_outgoing_signed" | "doc_outgoing_signed_mat" => {
                self.doc_out(id).await.is_some_and(|d| !st(&d, &["issued"]) && u.can(docs::PERM_OUT_ISSUE))
            }
            "doc_internal" => self
                .doc_int(id)
                .await
                .is_some_and(|d| !st(&d, &["issued"]) && (docs::DocsService::is_drafter(u, &d) || u.can(docs::PERM_INT_ISSUE))),
            "doc_archive_file" => self.archive_file(id).await.is_some_and(|a| archive_edit(u, &a)),
            "gpmb_case" => match self.gpmb.get_case(id).await {
                Some(c) => self.gpmb.access(u).await.can_edit(&c),
                None => false,
            },
            "hrm_contract" | "hrm_decision" | "hrm_template" => hrm::HrmService::can_manage(u),
            "hrm_profile" | "hrm_document" => hrm::HrmService::has_sensitive(u),
            "hrm_change_request" => self.hrm.get_change_request(id).await.ok().flatten().is_some_and(|c| {
                hrm::HrmService::has_sensitive(u) || vs(&c, "status") == "pending" && is(&c, "created_by")
            }),
            "ipm_project" => ipm::IpmService::can_manage(u) || mine,
            "ipm_legal" => ipm::IpmService::can_manage(u),
            "ipm_contract" | "ipm_package" => ipm::IpmService::can_values(u),
            "meeting" | "meeting_minutes" => self.meeting_manage(u, id).await,
            "meeting_template" => u.can(meetings::PERM_TEMPLATES),
            "news_kb" => self.kb(id).await.is_some_and(|a| self.kb_files(u, &a)),
            "news_lib" => self.kb_manager(u),
            "news_post" => match self.news.get(id).await {
                Ok(Some(p)) => self.news.can_edit(u, &p).await.unwrap_or(false),
                _ => false,
            },
            "ob_process" => onboarding::get_process(&self.db, id).await.is_some_and(|p| onboarding::can_manage_process(u, &p)),
            "ob_template_item" => u.can("onboarding.manage"),
            "rc_candidate" => self.recruit.has_manage(u),
            "rc_campaign" => self.recruit.can_admin(u),
            "request" => {
                !self.locked("request", f.id).await
                    && self
                        .row("SELECT * FROM req_requests WHERE id = ? AND deleted_at IS NULL", id)
                        .await
                        .is_some_and(|r| is(&r, "requester_id") && mine && st(&r, &["draft", "returned"]))
            }
            "request_print_tpl" => u.can(requests::PERM_TYPES),
            "tables_record" => matches!(self.table_role(u, id).await, Some("manager" | "editor")) && tables_svc::file_access(&self.db, u, id, f.id).await.1,
            "task_cf" => self.reg.can_attach(u, "task", id).await,
            "task_project" => {
                self.exists("SELECT id FROM task_projects WHERE id = ? AND deleted_at IS NULL", id).await
                    && (mine || self.tasks.manages_project(u, id).await)
            }
            "timeoff_request" | "timeoff_template" => u.can(timeoff::fund::PERM_MANAGE),
            "tr_lesson" => self.training.can_manage(u),
            "workflow_job" => {
                !self.locked("workflow_job", f.id).await
                    && match self.row("SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", id).await {
                        Some(j) => {
                            mine || u.is_admin
                                || self
                                    .row("SELECT department_id, managers FROM wf_templates WHERE id = ?", vi(&j, "template_id"))
                                    .await
                                    .is_some_and(|tpl| workflow::engine::can_manage(u, &tpl))
                        }
                        None => false,
                    }
            }
            "workflow_print_tpl" => u.can(workflow::PERM_TEMPLATES),
            _ => false,
        };
        Some(ok)
    }

    /// `isFileLocked` của Node: tệp đang trình ký. Không đọc được bảng khóa ⇒ coi là đang khóa.
    pub(super) async fn locked(&self, t: &str, file_id: i64) -> bool {
        let sql = match t {
            "doc_incoming" | "doc_outgoing" | "doc_outgoing_signed" | "doc_incoming_mat" | "doc_outgoing_mat" | "doc_outgoing_signed_mat" => {
                match sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'esign_docs'")
                    .fetch_one(&self.db)
                    .await
                {
                    Ok(0) => return false, // chưa có phân hệ Ký điện tử ⇒ chưa có hồ sơ ký nào
                    Ok(_) => "SELECT COUNT(*) FROM esign_docs WHERE source_file_id = ? AND status = 'pending' AND deleted_at IS NULL",
                    Err(_) => return true,
                }
            }
            "request" => "SELECT COUNT(*) FROM req_locked_files WHERE file_id = ?",
            "workflow_job" => "SELECT COUNT(*) FROM wf_locked_files WHERE file_id = ?",
            _ => return false,
        };
        sqlx::query_scalar::<_, i64>(sql).bind(file_id).fetch_one(&self.db).await.map_or(true, |n| n > 0)
    }

    /// Quyết quyền xóa — MỘT hàm dùng chung cho `DELETE` và cờ `can_delete` (`softDelete` của Node).
    /// Khóa trình ký xét TRƯỚC mọi quyền; loại có khai luật thì quản trị `*` không vượt.
    pub(super) async fn delete(&self, u: &User, f: &FileRef<'_>) -> Delete {
        let def = f.entity.filter(|t| *t != "comment" && Self::known(t));
        let rule = match def {
            Some(t) => {
                if self.locked(t, f.id).await {
                    return Delete::Locked;
                }
                self.delete_rule(u, t, f.entity_id.unwrap_or(0), f).await
            }
            None => None,
        };
        if rule.unwrap_or(u.is_admin || f.uploaded_by == Some(u.id)) {
            Delete::Allow
        } else {
            Delete::Deny
        }
    }
}

/// `canEditFile` của Node (hồ sơ lưu trữ).
fn archive_edit(u: &User, f: &Value) -> bool {
    let status = vs(f, "status");
    u.can(docs::PERM_ARCHIVE) && status != "submitted" || status == "open" && (vi(f, "owner_id") == u.id || vi(f, "created_by") == u.id)
}

#[cfg(test)]
mod tests {
    use super::TYPES;

    /// Mọi loại bản Node đăng ký phải có trong [`TYPES`] — thiếu là tệp của loại đó mất luật riêng.
    #[test]
    fn phu_du_moi_loai_node_khai() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../server/modules");
        let re = regex::Regex::new(r"(?:entities\.register|\breg)\(\s*'([a-z_]+)'").unwrap();
        let mut node = std::collections::BTreeSet::new();
        for m in std::fs::read_dir(dir).expect("không đọc được server/modules") {
            let file = m.unwrap().path().join("index.js");
            let Ok(src) = std::fs::read_to_string(file) else { continue };
            node.extend(re.captures_iter(&src).map(|c| c[1].to_string()));
        }
        let rust: std::collections::BTreeSet<String> = TYPES.iter().map(|s| s.to_string()).collect();
        assert_eq!(node, rust);
    }
}
