//! tasks — phân hệ CÔNG VIỆC (tương đương Base Wework), ngang bản Node `server/modules/tasks`.
//!
//! Kiểm quyền 2 lớp: per-request (`tasks.*`) + per-object (dự án, công việc; phạm vi phòng, quản lý
//! trực tiếp). Mỗi request chạy trong một giao dịch (`cx::Cx`), sự kiện phát sau COMMIT.
//! Nhắc hạn, cảnh báo quá hạn, lịch việc lặp và bàn giao vẫn do tiến trình Node chạy trên CSDL chung.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod core;
mod cx;
mod dates;
mod ext;
mod input;
mod project;
mod recurring;
mod score;
mod service;
mod xlsx;
pub(crate) use xlsx::inflate;

use crate::AppState;
use async_trait::async_trait;
use axum::Router;
use cx::Cx;
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde_json::json;

pub const PERM_CREATE: &str = "tasks.create";
pub const PERM_PROJECT_CREATE: &str = "tasks.project.create";
pub const PERM_VIEW_ALL: &str = "tasks.view_all";
pub const PERM_REPORT: &str = "tasks.report";
pub const PERM_CONFIG: &str = "tasks.config";

/// Dữ liệu tạo công việc dùng chung — để các phân hệ khác (meetings, assets, văn bản, quy trình…)
/// tự sinh việc qua [`TaskService::create`]. Mọi trường tùy chọn có mặc định hợp lý.
#[derive(Default, Clone)]
pub struct NewTask {
    pub title: String,
    pub assignee_id: i64,
    pub description: Option<String>,
    pub expected_output: Option<String>,
    pub project_id: Option<i64>,
    pub section_id: Option<i64>,
    pub parent_id: Option<i64>,
    pub priority: Option<String>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub require_approval: Option<bool>,
    pub source_type: Option<String>,
    pub source_id: Option<i64>,
    pub collaborators: Vec<i64>,
    pub followers: Vec<i64>,
    pub checklist: Vec<String>,
}

#[derive(Clone)]
pub struct TaskService {
    pg: PgPool,
}

#[derive(Clone, Copy)]
enum Check {
    View,
    Work,
    ViewProject,
    AttachProject,
    ManageProject,
}

/// Bản sao đủ trường để đưa vào giao dịch riêng (`User` không `Clone`).
fn copy_user(u: &User) -> User {
    User {
        id: u.id,
        username: u.username.clone(),
        perms: u.perms.clone(),
        is_admin: u.is_admin,
        department_id: u.department_id,
        is_manager: u.is_manager,
        managed_dept_ids: u.managed_dept_ids.clone(),
        direct_report_ids: u.direct_report_ids.clone(),
    }
}

impl TaskService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    /// Tạo công việc dùng chung (gọi từ các phân hệ khác). Trả id việc mới.
    /// Lỗi: `(mã HTTP, thông điệp)` — 403 thiếu quyền, 400 sai dữ liệu, 500 lỗi CSDL.
    pub async fn create(&self, user: &User, d: NewTask) -> Result<i64, (u16, String)> {
        let map = |e: cx::E| (e.0.as_u16(), e.1);
        if !user.can(PERM_CREATE) {
            return Err((403, "không có quyền tạo công việc".into()));
        }
        let data = json!({
            "title": d.title.trim(), "assignee_id": d.assignee_id, "description": d.description, "expected_output": d.expected_output,
            "project_id": d.project_id, "section_id": d.section_id, "parent_id": d.parent_id, "priority": d.priority,
            "start_date": d.start_date, "due_date": d.due_date, "require_approval": d.require_approval.unwrap_or(true),
            "source_type": d.source_type, "source_id": d.source_id, "collaborators": d.collaborators, "followers": d.followers,
        });
        let mut cx = Cx::detached(&self.pg, copy_user(user), true).await.map_err(map)?;
        let id = cx.create_task(&data, &d.checklist, &[], true, false).await.map_err(map)?;
        cx.commit().await.map_err(map)?;
        Ok(id)
    }

    /// Quản lý MỘT dự án (tồn tại) — dùng cho luật xóa tệp của `/api/files` (core_files).
    pub(crate) async fn manages_project(&self, user: &User, pid: i64) -> bool {
        self.check(user, Check::ManageProject, pid).await
    }

    /// Kiểm quyền per-object cho sổ đăng ký thực thể (tệp, bình luận). Lỗi CSDL ⇒ từ chối.
    async fn check(&self, user: &User, what: Check, id: i64) -> bool {
        let run = async {
            let mut cx = Cx::detached(&self.pg, copy_user(user), false).await?;
            let ok = match what {
                Check::View => {
                    let t = cx.task(id).await?;
                    cx.can_view(&t).await?
                }
                Check::Work => {
                    let t = cx.task(id).await?;
                    cx.can_work(&t).await?
                }
                Check::ViewProject => {
                    let p = cx.project(id).await?;
                    cx.can_view_project(&p).await?
                }
                Check::ManageProject => {
                    let p = cx.project(id).await?;
                    cx.can_manage_project(&p).await?
                }
                Check::AttachProject => {
                    let p = cx.project(id).await?;
                    cx::st(&p, "status") == "active" && cx.is_project_member(&p).await?
                }
            };
            Ok::<bool, cx::E>(ok)
        };
        run.await.unwrap_or(false)
    }
}

// ── Đăng ký thực thể per-object (file/comment) ───────────────────────────────────────────────
pub struct TaskEntity {
    svc: TaskService,
}
impl TaskEntity {
    pub fn new(svc: TaskService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for TaskEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        self.svc.check(user, Check::View, id).await
    }
    // Thảo luận công việc: ai xem được thì trao đổi được.
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    // Đính kèm: người chủ trì / quản lý việc.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        self.svc.check(user, Check::Work, id).await
    }
}

pub struct TaskProjectEntity {
    svc: TaskService,
}
impl TaskProjectEntity {
    pub fn new(svc: TaskService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for TaskProjectEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        self.svc.check(user, Check::ViewProject, id).await
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    // Tài liệu dự án: thành viên/quản lý khi dự án đang thực hiện.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        self.svc.check(user, Check::AttachProject, id).await
    }
}

// ── Seed quyền + roleDefaults ────────────────────────────────────────────────────────────────
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let perms = [
        (PERM_CREATE, "Giao việc / tạo công việc"),
        (PERM_PROJECT_CREATE, "Tạo dự án / nhóm công việc"),
        (PERM_VIEW_ALL, "Xem toàn bộ công việc của cơ quan"),
        (PERM_REPORT, "Xem báo cáo thống kê công việc toàn cơ quan"),
        (PERM_CONFIG, "Cấu hình phân hệ công việc"),
    ];
    for (code, desc) in perms {
        sqlx::query(
            "INSERT INTO permissions (code, module, name, description) VALUES (?1, 'tasks', ?2, ?3) \
             ON CONFLICT (code) DO NOTHING",
        )
        .bind(code)
        .bind(desc)
        .bind(desc)
        .execute(pg)
        .await?;
    }
    // roleDefaults (Node): director = tất cả trừ config; manager = create+project.create;
    // hr/clerk/staff = create.
    let grants: [(&str, &[&str]); 5] = [
        ("director", &[PERM_CREATE, PERM_PROJECT_CREATE, PERM_VIEW_ALL, PERM_REPORT]),
        ("manager", &[PERM_CREATE, PERM_PROJECT_CREATE]),
        ("hr", &[PERM_CREATE]),
        ("clerk", &[PERM_CREATE]),
        ("staff", &[PERM_CREATE]),
    ];
    for (role_code, codes) in grants {
        for code in codes {
            sqlx::query(
                "INSERT INTO role_permissions (role_id, perm_code) \
                 SELECT r.id, ?1 FROM roles r WHERE r.code = ?2 ON CONFLICT DO NOTHING",
            )
            .bind(code)
            .bind(role_code)
            .execute(pg)
            .await?;
        }
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────
// axum 0.8: đoạn tĩnh ưu tiên hơn {id} nên không xung đột với /api/tasks/{id}.
pub fn routes() -> Router<AppState> {
    core::routes()
        .merge(ext::routes())
        .merge(project::routes())
        .merge(recurring::routes())
        .merge(score::routes())
        // Handler chỉ đọc `format`; giao diện lõi cũ gửi `format=csv&as=xlsx` (xem `docs::csv::as_xlsx`).
        .layer(axum::middleware::from_fn(crate::docs::csv::as_xlsx))
}
