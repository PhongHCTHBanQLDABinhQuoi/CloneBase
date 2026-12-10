//! tasks — module CÔNG VIỆC (tương đương Base Wework), PHẦN LÕI. Module thứ 2 port sang Rust,
//! theo đúng KHUÔN MẪU của `news.rs`: migration (0005_tasks.sql) + seed quyền + đăng ký thực thể
//! per-object (task, task_project) + service (bọc 4 tầng kiểm quyền) + routes gắn vào gateway.
//!
//! 4 tầng kiểm quyền:
//!   1) per-request: tasks.create / tasks.project.create / tasks.view_all (forbid_unless).
//!   2) data-scope phòng ban: managed_dept_ids (đã gồm phòng con) trong `visible_where`/can_view.
//!   3) quản lý trực tiếp: direct_report_ids (việc do nhân viên mình chủ trì).
//!   4) per-object: can_view/can_manage/can_work từng công việc; sổ thực thể cho file/comment.
//!
//! Đã port: dự án/nhóm việc, giao việc (chủ trì + phối hợp + theo dõi), việc con, checklist,
//! tiến độ, báo cáo kết quả → duyệt/trả lại (đánh giá chất lượng), gia hạn, lịch sử.
//! CHƯA port (đợt sau): nhãn, trường tùy chỉnh, phụ thuộc, mốc/Gantt, việc lặp, nhân bản nâng
//! cao, bàn giao, xuất Excel, cùng thông báo/scheduler/audit khi có hạ tầng.

use crate::auth::{csrf_ok, err, forbid_unless, AuthUser};
use crate::AppState;
use async_trait::async_trait;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde::Deserialize;
use serde_json::{json, Value};

pub const PERM_CREATE: &str = "tasks.create";
pub const PERM_PROJECT_CREATE: &str = "tasks.project.create";
pub const PERM_VIEW_ALL: &str = "tasks.view_all";
pub const PERM_REPORT: &str = "tasks.report";
pub const PERM_CONFIG: &str = "tasks.config";

const PRIORITIES: &[&str] = &["low", "normal", "high", "urgent"];

fn ise() -> Response {
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
/// Mã công việc hiển thị, khớp ext.codeOf bên Node (CV-000123).
fn code_of(id: i64) -> String {
    format!("CV-{id:06}")
}

/// Chuẩn hóa hạn hoàn thành: chỉ ngày → 17:00 cùng ngày (hết giờ làm). Trả chuỗi để bind .
fn norm_due(v: &str) -> Option<String> {
    let s = v.trim().replace('T', " ");
    if s.is_empty() {
        return None;
    }
    let out = match s.len() {
        10 => format!("{s} 17:00:00"), // YYYY-MM-DD
        16 => format!("{s}:00"),       // YYYY-MM-DD HH:MM
        _ => s,
    };
    Some(out)
}

// ── Bản ghi ─────────────────────────────────────────────────────────────────────────────────
/// Công việc — đủ cột để quyết quyền + hiển thị chi tiết. Thời điểm lấy dạng TEXT (tránh phụ
/// thuộc feature `time` của sqlx cho TIMESTAMPTZ).
#[derive(sqlx::FromRow, Clone)]
pub struct TaskRow {
    pub id: i64,
    pub project_id: Option<i64>,
    pub section_id: Option<i64>,
    pub parent_id: Option<i64>,
    pub title: String,
    pub description: Option<String>,
    pub expected_output: Option<String>,
    pub assigner_id: Option<i64>,
    pub assignee_id: Option<i64>,
    pub department_id: Option<i64>,
    pub priority: String,
    pub status: String,
    pub progress: i32,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub submitted_at: Option<String>,
    pub completed_at: Option<String>,
    pub result: Option<String>,
    pub quality: Option<String>,
    pub quality_note: Option<String>,
    pub require_approval: bool,
    pub is_urgent: bool,
    pub is_important: bool,
    pub created_by: Option<i64>,
}

/// Danh sách cột của `tasks` (dates → to_char/). Dùng cho get() và detail.
fn task_cols() -> String {
    format!(
        "id, project_id, section_id, parent_id, title, description, expected_output, \
         assigner_id, assignee_id, department_id, priority, status, progress, \
         start_date AS start_date, \
         due_date AS due_date, \
         submitted_at AS submitted_at, \
         completed_at AS completed_at, \
         result, quality, quality_note, require_approval, is_urgent, is_important, created_by"
    )
}

#[derive(sqlx::FromRow, Clone)]
pub struct ProjectRow {
    pub id: i64,
    pub name: String,
    pub code: Option<String>,
    pub description: Option<String>,
    pub department_id: Option<i64>,
    pub owner_id: Option<i64>,
    pub visibility: String,
    pub status: String,
    pub color: Option<String>,
    pub created_by: Option<i64>,
}
const PROJECT_COLS: &str =
    "id, name, code, description, department_id, owner_id, visibility, status, color, created_by";

// ── Service: gom logic + 4 tầng kiểm quyền ───────────────────────────────────────────────────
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

impl TaskService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }

    /// Tạo công việc dùng chung (gọi từ các phân hệ khác). Trả id việc mới.
    /// Lỗi: `(mã HTTP, thông điệp)` — 403 thiếu quyền, 400 sai dữ liệu, 500 lỗi CSDL.
    pub async fn create(&self, user: &User, d: NewTask) -> Result<i64, (u16, String)> {
        if !user.can(PERM_CREATE) {
            return Err((403, "không có quyền tạo công việc".into()));
        }
        if d.title.trim().is_empty() {
            return Err((400, "thiếu tên công việc".into()));
        }
        let title: String = d.title.chars().take(500).collect();
        let priority = d.priority.unwrap_or_else(|| "normal".into());
        let require_approval = d.require_approval.unwrap_or(true);
        let due = d.due_date.as_deref().and_then(norm_due);
        let dept = self.dept_of(d.assignee_id).await;
        let mapdb = |_e: sqlx::Error| (500u16, "lỗi truy vấn".to_string());
        let mut tx = self.pg.begin().await.map_err(mapdb)?;
        let (id,): (i64,) = sqlx::query_as(
            "INSERT INTO tasks (project_id, section_id, parent_id, title, description, expected_output, \
                assigner_id, assignee_id, department_id, priority, status, progress, \
                start_date, due_date, original_due_date, require_approval, source_type, source_id, created_by) \
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'todo', 0, \
                COALESCE(?11, date('now','localtime')), ?12, ?12, ?13, ?14, ?15, ?7) \
             RETURNING id",
        )
        .bind(d.project_id)
        .bind(d.section_id)
        .bind(d.parent_id)
        .bind(&title)
        .bind(d.description.as_deref())
        .bind(d.expected_output.as_deref())
        .bind(user.id)
        .bind(d.assignee_id)
        .bind(dept)
        .bind(&priority)
        .bind(d.start_date.as_deref())
        .bind(due.as_deref())
        .bind(require_approval)
        .bind(d.source_type.as_deref())
        .bind(d.source_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(mapdb)?;
        let collabs: std::collections::HashSet<i64> = d
            .collaborators
            .iter()
            .copied()
            .filter(|x| *x > 0 && *x != d.assignee_id)
            .collect();
        for uid in collabs {
            let _ = sqlx::query(
                "INSERT INTO task_participants (task_id, user_id, role) VALUES (?1, ?2, 'collaborator') ON CONFLICT DO NOTHING",
            )
            .bind(id)
            .bind(uid)
            .execute(&mut *tx)
            .await;
        }
        for uid in d
            .followers
            .iter()
            .copied()
            .filter(|x| *x > 0)
            .collect::<std::collections::HashSet<_>>()
        {
            let _ = sqlx::query(
                "INSERT INTO task_participants (task_id, user_id, role) VALUES (?1, ?2, 'follower') ON CONFLICT DO NOTHING",
            )
            .bind(id)
            .bind(uid)
            .execute(&mut *tx)
            .await;
        }
        for (i, c) in d.checklist.iter().filter(|c| !c.trim().is_empty()).enumerate() {
            let content: String = c.chars().take(500).collect();
            let _ = sqlx::query(
                "INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?1, ?2, ?3)",
            )
            .bind(id)
            .bind(&content)
            .bind(i as i32)
            .execute(&mut *tx)
            .await;
        }
        let _ = sqlx::query(
            "INSERT INTO task_history (task_id, user_id, action, text) VALUES (?1, ?2, 'create', 'tạo công việc')",
        )
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await;
        tx.commit().await.map_err(mapdb)?;
        Ok(id)
    }

    pub async fn get(&self, id: i64) -> Result<Option<TaskRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM tasks WHERE id = ?1 AND deleted_at IS NULL",
            task_cols()
        )))
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }

    pub async fn get_project(&self, id: i64) -> Result<Option<ProjectRow>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {PROJECT_COLS} FROM task_projects WHERE id = ?1 AND deleted_at IS NULL"
        )))
        .bind(id)
        .fetch_optional(&self.pg)
        .await
    }

    async fn project_role(&self, pid: i64, uid: i64) -> Option<String> {
        sqlx::query_scalar(
            "SELECT role FROM task_project_members WHERE project_id = ?1 AND user_id = ?2",
        )
        .bind(pid)
        .bind(uid)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
    }

    pub async fn participant_ids(&self, task_id: i64, role: &str) -> Vec<i64> {
        sqlx::query_scalar("SELECT user_id FROM task_participants WHERE task_id = ?1 AND role = ?2")
            .bind(task_id)
            .bind(role)
            .fetch_all(&self.pg)
            .await
            .unwrap_or_default()
    }

    async fn is_participant(&self, task_id: i64, uid: i64) -> bool {
        sqlx::query_scalar::<_, i64>(
            "SELECT user_id FROM task_participants WHERE task_id = ?1 AND user_id = ?2 LIMIT 1",
        )
        .bind(task_id)
        .bind(uid)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
        .is_some()
    }

    pub async fn is_collaborator(&self, user: &User, t: &TaskRow) -> bool {
        sqlx::query_scalar::<_, i64>(
            "SELECT user_id FROM task_participants WHERE task_id = ?1 AND user_id = ?2 \
             AND role = 'collaborator' LIMIT 1",
        )
        .bind(t.id)
        .bind(user.id)
        .fetch_optional(&self.pg)
        .await
        .ok()
        .flatten()
        .is_some()
    }

    // ── DỰ ÁN ──
    pub async fn can_view_project(&self, user: &User, p: &ProjectRow) -> bool {
        if user.can(PERM_VIEW_ALL) {
            return true;
        }
        if p.visibility == "public"
            || p.owner_id == Some(user.id)
            || p.created_by == Some(user.id)
        {
            return true;
        }
        if self.project_role(p.id, user.id).await.is_some() {
            return true;
        }
        if let Some(d) = p.department_id {
            if user.managed_dept_ids.contains(&d) {
                return true;
            }
        }
        p.visibility == "department" && p.department_id == user.department_id
    }

    pub async fn can_manage_project(&self, user: &User, p: &ProjectRow) -> bool {
        user.is_admin
            || p.owner_id == Some(user.id)
            || p.created_by == Some(user.id)
            || self.project_role(p.id, user.id).await.as_deref() == Some("manager")
    }

    // ── CÔNG VIỆC ──
    /// Per-object (tầng 2–4): ai được XEM công việc này.
    pub async fn can_view(&self, user: &User, t: &TaskRow) -> bool {
        if user.can(PERM_VIEW_ALL) {
            return true;
        }
        let me = Some(user.id);
        if t.assigner_id == me || t.assignee_id == me || t.created_by == me {
            return true;
        }
        if self.is_participant(t.id, user.id).await {
            return true;
        }
        if let Some(pid) = t.project_id {
            if let Ok(Some(p)) = self.get_project(pid).await {
                if self.can_view_project(user, &p).await {
                    return true;
                }
            }
        }
        if let Some(d) = t.department_id {
            if user.managed_dept_ids.contains(&d) {
                return true;
            }
        }
        if let Some(pp) = t.parent_id {
            if let Ok(Some(parent)) = self.get(pp).await {
                if parent.assignee_id == me || parent.assigner_id == me {
                    return true;
                }
            }
        }
        // Quản lý trực tiếp: assignee là nhân viên của tôi.
        if let Some(a) = t.assignee_id {
            if user.direct_report_ids.contains(&a) {
                return true;
            }
        }
        false
    }

    /// Quyền quản lý công việc: sửa, đổi người chủ trì, duyệt kết quả, xóa.
    pub async fn can_manage(&self, user: &User, t: &TaskRow) -> bool {
        let me = Some(user.id);
        if user.is_admin || t.assigner_id == me || t.created_by == me {
            return true;
        }
        if let Some(pid) = t.project_id {
            if let Ok(Some(p)) = self.get_project(pid).await {
                if self.can_manage_project(user, &p).await {
                    return true;
                }
            }
        }
        if let Some(pp) = t.parent_id {
            if let Ok(Some(parent)) = self.get(pp).await {
                if parent.assignee_id == me {
                    return true;
                }
            }
        }
        false
    }

    /// Người chủ trì hoặc người quản lý việc.
    pub async fn can_work(&self, user: &User, t: &TaskRow) -> bool {
        t.assignee_id == Some(user.id) || self.can_manage(user, t).await
    }

    pub async fn watchers(&self, id: i64) -> Vec<i64> {
        let Ok(Some(t)) = self.get(id).await else {
            return vec![];
        };
        let mut ids: Vec<i64> = vec![];
        if let Some(a) = t.assigner_id {
            ids.push(a);
        }
        if let Some(a) = t.assignee_id {
            ids.push(a);
        }
        ids.extend(
            sqlx::query_scalar::<_, i64>("SELECT user_id FROM task_participants WHERE task_id = ?1")
                .bind(id)
                .fetch_all(&self.pg)
                .await
                .unwrap_or_default(),
        );
        ids
    }

    async fn hist(&self, task_id: i64, user_id: i64, action: &str, text: &str) {
        let _ = sqlx::query(
            "INSERT INTO task_history (task_id, user_id, action, text) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(task_id)
        .bind(user_id)
        .bind(action)
        .bind(text)
        .execute(&self.pg)
        .await;
    }

    async fn dept_of(&self, uid: i64) -> Option<i64> {
        sqlx::query_scalar("SELECT department_id FROM users WHERE id = ?1")
            .bind(uid)
            .fetch_optional(&self.pg)
            .await
            .ok()
            .flatten()
            .flatten()
    }

    async fn set_participants(&self, task_id: i64, role: &str, ids: &[i64]) {
        let _ = sqlx::query("DELETE FROM task_participants WHERE task_id = ?1 AND role = ?2")
            .bind(task_id)
            .bind(role)
            .execute(&self.pg)
            .await;
        for uid in ids.iter().copied().filter(|x| *x > 0).collect::<std::collections::HashSet<_>>() {
            let _ = sqlx::query(
                "INSERT INTO task_participants (task_id, user_id, role) VALUES (?1, ?2, ?3) \
                 ON CONFLICT DO NOTHING",
            )
            .bind(task_id)
            .bind(uid)
            .bind(role)
            .execute(&self.pg)
            .await;
        }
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
        match self.svc.get(id).await.ok().flatten() {
            Some(t) => self.svc.can_view(user, &t).await,
            None => false,
        }
    }
    // Thảo luận công việc: ai xem được thì trao đổi được.
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    // Đính kèm: người chủ trì / quản lý việc.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.svc.get(id).await.ok().flatten() {
            Some(t) => self.svc.can_work(user, &t).await,
            None => false,
        }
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
        match self.svc.get_project(id).await.ok().flatten() {
            Some(p) => self.svc.can_view_project(user, &p).await,
            None => false,
        }
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        self.can_view(user, id).await
    }
    // Tài liệu dự án: thành viên/quản lý khi dự án đang thực hiện.
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        match self.svc.get_project(id).await.ok().flatten() {
            Some(p) => {
                p.status == "active"
                    && (self.svc.can_manage_project(user, &p).await
                        || self.svc.project_role(p.id, user.id).await.is_some())
            }
            None => false,
        }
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
// axum 0.8: segment tĩnh ("projects", "counts", "extensions", "checklist") ưu tiên hơn {id},
// nên không xung đột với /api/tasks/{id}.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/tasks", get(list).post(create))
        .route("/api/tasks/counts", get(counts))
        .route("/api/tasks/projects", get(list_projects).post(create_project))
        .route("/api/tasks/projects/{id}", get(project_detail))
        .route("/api/tasks/projects/{id}/status", post(project_status))
        .route("/api/tasks/projects/{id}/sections", post(add_section))
        .route("/api/tasks/extensions/{eid}/decide", post(decide_extension))
        .route("/api/tasks/checklist/{cid}", put(update_checklist))
        .route("/api/tasks/{id}", get(detail).put(update).delete(delete_task))
        .route("/api/tasks/{id}/start", post(start))
        .route("/api/tasks/{id}/progress", post(progress))
        .route("/api/tasks/{id}/submit", post(submit))
        .route("/api/tasks/{id}/approve", post(approve))
        .route("/api/tasks/{id}/return", post(return_task))
        .route("/api/tasks/{id}/cancel", post(cancel))
        .route("/api/tasks/{id}/reopen", post(reopen))
        .route("/api/tasks/{id}/checklist", post(add_checklist))
        .route("/api/tasks/{id}/extensions", post(request_extension))
}

fn require_csrf(headers: &HeaderMap) -> Result<(), Response> {
    if csrf_ok(headers) {
        Ok(())
    } else {
        Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With: qtdh"))
    }
}

/// Nạp công việc + kiểm quyền xem (dùng chung cho các handler thao tác trên 1 việc).
async fn load_task(st: &AppState, user: &User, id: i64) -> Result<TaskRow, Response> {
    let Some(t) = st.tasks.get(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy công việc"));
    };
    if !st.tasks.can_view(user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem công việc này"));
    }
    Ok(t)
}

// ── DANH SÁCH ───────────────────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow)]
struct ListRow {
    id: i64,
    project_id: Option<i64>,
    parent_id: Option<i64>,
    title: String,
    status: String,
    priority: String,
    progress: i32,
    assignee_id: Option<i64>,
    assigner_id: Option<i64>,
    department_id: Option<i64>,
    assignee_name: Option<String>,
    assigner_name: Option<String>,
    project_name: Option<String>,
    department_name: Option<String>,
    start_date: Option<String>,
    due_date: Option<String>,
    is_urgent: bool,
    is_important: bool,
    overdue: bool,
    sub_count: i64,
    sub_done: i64,
    check_count: i64,
    check_done: i64,
    comment_count: i64,
}

fn list_select() -> String {
    format!(
        "SELECT t.id, t.project_id, t.parent_id, t.title, t.status, t.priority, t.progress, \
            t.assignee_id, t.assigner_id, t.department_id, \
            a.full_name AS assignee_name, g.full_name AS assigner_name, \
            p.name AS project_name, d.name AS department_name, \
            t.start_date AS start_date, t.due_date AS due_date, \
            t.is_urgent, t.is_important, \
            (t.due_date IS NOT NULL AND t.status IN ('todo','doing') AND t.due_date < datetime('now','localtime')) AS overdue, \
            (SELECT count(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL) AS sub_count, \
            (SELECT count(*) FROM tasks s WHERE s.parent_id = t.id AND s.deleted_at IS NULL AND s.status = 'done') AS sub_done, \
            (SELECT count(*) FROM task_checklist c WHERE c.task_id = t.id) AS check_count, \
            (SELECT count(*) FROM task_checklist c WHERE c.task_id = t.id AND c.done) AS check_done, \
            (SELECT count(*) FROM comments c WHERE c.entity = 'task' AND c.entity_id = t.id AND c.deleted_at IS NULL) AS comment_count \
         FROM tasks t \
         LEFT JOIN users a ON a.id = t.assignee_id LEFT JOIN users g ON g.id = t.assigner_id \
         LEFT JOIN task_projects p ON p.id = t.project_id LEFT JOIN departments d ON d.id = t.department_id"
    )
}

fn list_row_json(r: ListRow) -> Value {
    json!({
        "id": r.id, "code": code_of(r.id), "project_id": r.project_id, "parent_id": r.parent_id,
        "title": r.title, "status": r.status, "priority": r.priority, "progress": r.progress,
        "assignee_id": r.assignee_id, "assigner_id": r.assigner_id, "department_id": r.department_id,
        "assignee_name": r.assignee_name, "assigner_name": r.assigner_name,
        "project_name": r.project_name, "department_name": r.department_name,
        "start_date": r.start_date, "due_date": r.due_date,
        "is_urgent": r.is_urgent, "is_important": r.is_important, "overdue": r.overdue,
        "sub_count": r.sub_count, "sub_done": r.sub_done,
        "check_count": r.check_count, "check_done": r.check_done, "comment_count": r.comment_count,
    })
}

/// Danh sách id → "(1,2,3)" cho IN; rỗng → "(-1)" (không khớp ai). Chỉ nhận i64 ⇒ an toàn ghép SQL.
fn in_list(ids: &[i64]) -> String {
    if ids.is_empty() {
        "(-1)".to_string()
    } else {
        format!("({})", ids.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(","))
    }
}

/// Mệnh đề phạm vi hiển thị (tầng 2–4) — inline số nguyên từ phiên đã xác thực (user.id, phòng ban,
/// direct_report_ids, managed_dept_ids). Toàn i64 nên ghép thẳng an toàn (giống cách list() inline uid).
/// Admin/tasks.view_all ⇒ TRUE.
fn visible_where(user: &User) -> String {
    if user.can(PERM_VIEW_ALL) {
        return "TRUE".into();
    }
    let uid = user.id;
    let dept = user.department_id.unwrap_or(-1);
    let reports = in_list(&user.direct_report_ids);
    let depts = in_list(&user.managed_dept_ids);
    format!(
        "(t.assigner_id = {uid} OR t.assignee_id = {uid} OR t.created_by = {uid} \
          OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = {uid}) \
          OR (t.project_id IS NOT NULL AND ( \
                EXISTS (SELECT 1 FROM task_project_members m WHERE m.project_id = t.project_id AND m.user_id = {uid}) \
             OR EXISTS (SELECT 1 FROM task_projects pp WHERE pp.id = t.project_id \
                        AND (pp.visibility = 'public' OR pp.owner_id = {uid} OR pp.created_by = {uid} \
                             OR (pp.visibility = 'department' AND pp.department_id = {dept}))))) \
          OR t.assignee_id IN {reports} \
          OR t.department_id IN {depts} \
          OR t.project_id IN (SELECT px.id FROM task_projects px WHERE px.department_id IN {depts}))"
    )
}

#[derive(Deserialize)]
struct ListQ {
    #[serde(default)]
    scope: Option<String>,
    #[serde(default)]
    status: Option<String>,
    #[serde(default)]
    overdue: Option<String>,
    #[serde(default)]
    project_id: Option<i64>,
    #[serde(default)]
    assignee_id: Option<i64>,
}

/// GET /api/tasks — danh sách công việc theo phạm vi (data-scope) + bộ lọc.
async fn list(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Query(q): Query<ListQ>,
) -> Result<Response, Response> {
    let mut clauses = vec!["t.deleted_at IS NULL".to_string(), visible_where(&user)];
    let uid = user.id;
    match q.scope.as_deref() {
        Some("mine") => clauses.push(format!("t.assignee_id = {uid}")),
        Some("assigned") => clauses.push(format!("t.assigner_id = {uid}")),
        Some("involved") => clauses.push(format!(
            "(t.assignee_id = {uid} OR t.assigner_id = {uid} \
             OR EXISTS (SELECT 1 FROM task_participants p WHERE p.task_id = t.id AND p.user_id = {uid}))"
        )),
        Some("team") => clauses.push(format!(
            "t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = {uid} AND ux.id <> {uid})"
        )),
        _ => {}
    }
    // Mặc định (không lọc dự án): chỉ việc cấp cao nhất (ẩn việc con).
    if q.project_id.is_none() {
        clauses.push("t.parent_id IS NULL".into());
    }
    match q.status.as_deref() {
        Some("open") => clauses.push("t.status IN ('todo','doing','review')".into()),
        Some(s) if !s.is_empty() => clauses.push(format!("t.status = '{}'", sql_enum(s))),
        _ => {}
    }
    if q.overdue.as_deref() == Some("1") {
        clauses.push("t.status IN ('todo','doing') AND t.due_date < datetime('now','localtime')".into());
    }
    if let Some(pid) = q.project_id {
        clauses.push(format!("t.project_id = {pid}"));
    }
    if let Some(aid) = q.assignee_id {
        clauses.push(format!("t.assignee_id = {aid}"));
    }
    let where_sql = clauses.join(" AND ");
    let order = "CASE t.status WHEN 'review' THEN 0 WHEN 'doing' THEN 1 WHEN 'todo' THEN 2 \
                 WHEN 'done' THEN 3 ELSE 4 END, COALESCE(t.due_date, '9999-12-31'), t.id DESC";
    // An toàn: chỉ hằng số + số nguyên đã lọc (uid/pid/aid là i64, status qua sql_enum) được ghép;
    // mọi giá trị động khác đi qua bind (?1..?4).
    let sql = format!("{} WHERE {where_sql} ORDER BY {order} LIMIT 500", list_select());
    // visible_where + scope đã inline toàn bộ (số nguyên từ phiên) ⇒ không còn tham số bind.
    let rows: Vec<ListRow> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .fetch_all(&st.pg)
        .await
        .map_err(|_| ise())?;
    Ok(Json(json!({ "tasks": rows.into_iter().map(list_row_json).collect::<Vec<_>>() })).into_response())
}

/// Chỉ giữ ký tự an toàn cho giá trị enum ghép thẳng vào SQL (status/priority).
fn sql_enum(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').collect()
}

/// GET /api/tasks/counts — số việc đang mở theo từng phạm vi (cho badge menu).
async fn counts(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Response, Response> {
    let uid = user.id;
    let scopes = [
        ("mine", format!("t.assignee_id = {uid}")),
        ("assigned", format!("t.assigner_id = {uid}")),
        (
            "team",
            format!("t.assignee_id IN (SELECT ux.id FROM users ux WHERE ux.manager_id = {uid} AND ux.id <> {uid})"),
        ),
    ];
    let mut out = serde_json::Map::new();
    for (name, scope_sql) in scopes {
        let sql = format!(
            "SELECT count(*) FROM tasks t WHERE t.deleted_at IS NULL AND {} AND {} \
             AND t.status IN ('todo','doing','review') AND t.parent_id IS NULL",
            visible_where(&user),
            scope_sql
        );
        let n: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .fetch_one(&st.pg)
            .await
            .map_err(|_| ise())?;
        out.insert(name.into(), json!(n));
    }
    Ok(Json(Value::Object(out)).into_response())
}

// ── TẠO ─────────────────────────────────────────────────────────────────────────────────────
#[derive(Deserialize)]
struct CreateReq {
    title: String,
    assignee_id: i64,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    expected_output: Option<String>,
    #[serde(default)]
    priority: Option<String>,
    #[serde(default)]
    start_date: Option<String>,
    #[serde(default)]
    due_date: Option<String>,
    #[serde(default)]
    project_id: Option<i64>,
    #[serde(default)]
    section_id: Option<i64>,
    #[serde(default)]
    parent_id: Option<i64>,
    #[serde(default)]
    collaborators: Vec<i64>,
    #[serde(default)]
    followers: Vec<i64>,
    #[serde(default = "yes")]
    require_approval: bool,
    #[serde(default)]
    is_urgent: bool,
    #[serde(default)]
    is_important: bool,
    #[serde(default)]
    checklist: Vec<String>,
}
fn yes() -> bool {
    true
}

/// POST /api/tasks — giao việc (cần quyền tasks.create). Kiểm cha/dự án + đặt người tham gia.
async fn create(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(mut b): Json<CreateReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    forbid_unless(&user, PERM_CREATE)?;
    let title = b.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 500 {
        return Err(err(StatusCode::BAD_REQUEST, "tên công việc bắt buộc, tối đa 500 ký tự"));
    }
    if b.assignee_id <= 0 {
        return Err(err(StatusCode::BAD_REQUEST, "cần chọn người chủ trì thực hiện"));
    }
    let priority = match b.priority.as_deref() {
        Some(p) if PRIORITIES.contains(&p) => p,
        _ => "normal",
    }
    .to_string();

    // Công việc cha → kế thừa dự án; cần quyền làm việc trên cha.
    if let Some(pp) = b.parent_id {
        let Some(parent) = st.tasks.get(pp).await.map_err(|_| ise())? else {
            return Err(err(StatusCode::NOT_FOUND, "không tìm thấy công việc cha"));
        };
        if !st.tasks.can_work(&user, &parent).await {
            return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền tạo công việc con"));
        }
        if b.project_id.is_none() {
            b.project_id = parent.project_id;
        }
    }
    // Dự án → phải xem được và đang mở.
    if let Some(pid) = b.project_id {
        let Some(p) = st.tasks.get_project(pid).await.map_err(|_| ise())? else {
            return Err(err(StatusCode::NOT_FOUND, "không tìm thấy dự án"));
        };
        if !st.tasks.can_view_project(&user, &p).await {
            return Err(err(StatusCode::FORBIDDEN, "bạn không thuộc dự án này"));
        }
        if p.status != "active" {
            return Err(err(StatusCode::BAD_REQUEST, "dự án đã đóng, không thể thêm công việc"));
        }
    }
    let due = b.due_date.as_deref().and_then(norm_due);
    let dept = st.tasks.dept_of(b.assignee_id).await;

    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO tasks (project_id, section_id, parent_id, title, description, expected_output, \
            assigner_id, assignee_id, department_id, priority, status, progress, \
            start_date, due_date, original_due_date, require_approval, is_urgent, is_important, created_by) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'todo', 0, \
            COALESCE(?11, date('now','localtime')), ?12, ?12, ?13, ?14, ?15, ?7) \
         RETURNING id",
    )
    .bind(b.project_id)
    .bind(b.section_id)
    .bind(b.parent_id)
    .bind(&title)
    .bind(b.description.as_deref())
    .bind(b.expected_output.as_deref())
    .bind(user.id)
    .bind(b.assignee_id)
    .bind(dept)
    .bind(&priority)
    .bind(b.start_date.as_deref())
    .bind(due.as_deref())
    .bind(b.require_approval)
    .bind(b.is_urgent)
    .bind(b.is_important)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ise())?;

    // Người phối hợp (loại trùng người chủ trì) + người theo dõi.
    let collabs: Vec<i64> = b.collaborators.iter().copied().filter(|x| *x != b.assignee_id).collect();
    for uid in collabs.iter().copied().filter(|x| *x > 0).collect::<std::collections::HashSet<_>>() {
        let _ = sqlx::query(
            "INSERT INTO task_participants (task_id, user_id, role) VALUES (?1, ?2, 'collaborator') ON CONFLICT DO NOTHING",
        )
        .bind(id)
        .bind(uid)
        .execute(&mut *tx)
        .await;
    }
    for uid in b.followers.iter().copied().filter(|x| *x > 0).collect::<std::collections::HashSet<_>>() {
        let _ = sqlx::query(
            "INSERT INTO task_participants (task_id, user_id, role) VALUES (?1, ?2, 'follower') ON CONFLICT DO NOTHING",
        )
        .bind(id)
        .bind(uid)
        .execute(&mut *tx)
        .await;
    }
    for (i, c) in b.checklist.iter().filter(|c| !c.trim().is_empty()).enumerate() {
        let content: String = c.chars().take(500).collect();
        let _ = sqlx::query(
            "INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?1, ?2, ?3)",
        )
        .bind(id)
        .bind(&content)
        .bind(i as i32)
        .execute(&mut *tx)
        .await;
    }
    tx.commit().await.map_err(|_| ise())?;
    st.tasks.hist(id, user.id, "create", "giao việc").await;
    Ok(Json(json!({ "id": id, "code": code_of(id) })).into_response())
}

// ── CHI TIẾT ────────────────────────────────────────────────────────────────────────────────
/// GET /api/tasks/{id} — chi tiết công việc + checklist + người tham gia + gia hạn + lịch sử +
/// việc con + cờ quyền (perm.manage/work/approve).
async fn detail(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    let t = load_task(&st, &user, id).await?;

    let assignee_name: Option<String> = name_of(&st.pg, t.assignee_id).await;
    let assigner_name: Option<String> = name_of(&st.pg, t.assigner_id).await;
    let project_name: Option<String> = match t.project_id {
        Some(pid) => sqlx::query_scalar("SELECT name FROM task_projects WHERE id = ?1")
            .bind(pid)
            .fetch_optional(&st.pg)
            .await
            .ok()
            .flatten(),
        None => None,
    };
    let collaborators = st.tasks.participant_ids(t.id, "collaborator").await;
    let followers = st.tasks.participant_ids(t.id, "follower").await;

    let checklist: Vec<(i64, String, bool, Option<i64>)> = sqlx::query_as(
        "SELECT id, content, done, done_by FROM task_checklist WHERE task_id = ?1 ORDER BY sort_order, id",
    )
    .bind(t.id)
    .fetch_all(&st.pg)
    .await
    .unwrap_or_default();

    let extensions: Vec<(i64, Option<i64>, Option<String>, Option<String>, Option<String>, String, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT id, requested_by, old_due AS old_due, \
                new_due AS new_due, reason, status, note \
             FROM task_extensions WHERE task_id = ?1 ORDER BY id DESC"
        )))
        .bind(t.id)
        .fetch_all(&st.pg)
        .await
        .unwrap_or_default();

    let history: Vec<(Option<String>, Option<String>, Option<String>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT u.full_name AS user_name, h.action, h.text, h.created_at AS created_at \
             FROM task_history h LEFT JOIN users u ON u.id = h.user_id \
             WHERE h.task_id = ?1 ORDER BY h.id DESC"
        )))
        .bind(t.id)
        .fetch_all(&st.pg)
        .await
        .unwrap_or_default();

    let subtasks: Vec<ListRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{} WHERE t.parent_id = ?1 AND t.deleted_at IS NULL ORDER BY t.id",
        list_select()
    )))
    .bind(t.id)
    .fetch_all(&st.pg)
    .await
    .unwrap_or_default();

    let can_manage = st.tasks.can_manage(&user, &t).await;
    let can_work = st.tasks.can_work(&user, &t).await;
    let can_approve = can_manage && (t.assigner_id != t.assignee_id || user.is_admin);

    Ok(Json(json!({
        "id": t.id, "code": code_of(t.id), "project_id": t.project_id, "project_name": project_name,
        "section_id": t.section_id, "parent_id": t.parent_id,
        "title": t.title, "description": t.description, "expected_output": t.expected_output,
        "assigner_id": t.assigner_id, "assigner_name": assigner_name,
        "assignee_id": t.assignee_id, "assignee_name": assignee_name,
        "department_id": t.department_id, "priority": t.priority, "status": t.status, "progress": t.progress,
        "start_date": t.start_date, "due_date": t.due_date,
        "submitted_at": t.submitted_at, "completed_at": t.completed_at,
        "result": t.result, "quality": t.quality, "quality_note": t.quality_note,
        "require_approval": t.require_approval, "is_urgent": t.is_urgent, "is_important": t.is_important,
        "collaborators": collaborators, "followers": followers,
        "checklist": checklist.into_iter().map(|(id, content, done, done_by)|
            json!({ "id": id, "content": content, "done": done, "done_by": done_by })).collect::<Vec<_>>(),
        "extensions": extensions.into_iter().map(|(id, rb, old_due, new_due, reason, status, note)|
            json!({ "id": id, "requested_by": rb, "old_due": old_due, "new_due": new_due,
                    "reason": reason, "status": status, "note": note })).collect::<Vec<_>>(),
        "history": history.into_iter().map(|(un, action, text, at)|
            json!({ "user_name": un, "action": action, "text": text, "created_at": at })).collect::<Vec<_>>(),
        "subtasks": subtasks.into_iter().map(list_row_json).collect::<Vec<_>>(),
        "perm": { "manage": can_manage, "work": can_work, "approve": can_approve },
    }))
    .into_response())
}

async fn name_of(pg: &PgPool, uid: Option<i64>) -> Option<String> {
    match uid {
        Some(u) => sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?1")
            .bind(u)
            .fetch_optional(pg)
            .await
            .ok()
            .flatten(),
        None => None,
    }
}

// ── SỬA / XÓA ───────────────────────────────────────────────────────────────────────────────
#[derive(Deserialize)]
struct UpdateReq {
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    expected_output: Option<String>,
    #[serde(default)]
    priority: Option<String>,
    #[serde(default)]
    start_date: Option<String>,
    #[serde(default)]
    due_date: Option<String>,
    #[serde(default, rename = "due_date_set")]
    _due_date_set: Option<bool>,
    #[serde(default)]
    section_id: Option<i64>,
    #[serde(default)]
    is_urgent: Option<bool>,
    #[serde(default)]
    is_important: Option<bool>,
    #[serde(default)]
    assignee_id: Option<i64>,
    #[serde(default)]
    collaborators: Option<Vec<i64>>,
    #[serde(default)]
    followers: Option<Vec<i64>>,
}

/// PUT /api/tasks/{id} — sửa nội dung công việc (chỉ người quản lý việc). Phần lõi: các trường
/// cơ bản + đổi người chủ trì + người tham gia. (Chuyển dự án, phụ thuộc, cảnh báo ngày: đợt sau.)
async fn update(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<UpdateReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc / quản lý dự án được sửa"));
    }
    let mut sets: Vec<String> = vec!["updated_at = datetime('now','localtime')".into()];
    // Các trường text/enum/bool: ghép SET với giá trị đã làm sạch (bind phức tạp do số cột động,
    // nên dùng literal an toàn: text qua escape, enum qua sql_enum, bool literal).
    if let Some(v) = b.title.as_ref() {
        let v = v.trim();
        if v.is_empty() || v.chars().count() > 500 {
            return Err(err(StatusCode::BAD_REQUEST, "tên công việc bắt buộc, tối đa 500 ký tự"));
        }
        sets.push(format!("title = {}", sql_str(v)));
    }
    if let Some(v) = b.description.as_ref() {
        sets.push(format!("description = {}", sql_str(v)));
    }
    if let Some(v) = b.expected_output.as_ref() {
        sets.push(format!("expected_output = {}", sql_str(v)));
    }
    if let Some(v) = b.priority.as_ref() {
        if PRIORITIES.contains(&v.as_str()) {
            sets.push(format!("priority = '{}'", sql_enum(v)));
        }
    }
    if let Some(v) = b.start_date.as_ref() {
        sets.push(format!("start_date = {}", sql_str(v)));
    }
    if let Some(v) = b.due_date.as_ref() {
        match norm_due(v) {
            Some(d) => sets.push(format!("due_date = {}, reminded_at = NULL", sql_str(&d))),
            None => sets.push("due_date = NULL".into()),
        }
    }
    if let Some(v) = b.section_id {
        sets.push(format!("section_id = {v}"));
    }
    if let Some(v) = b.is_urgent {
        sets.push(format!("is_urgent = {v}"));
    }
    if let Some(v) = b.is_important {
        sets.push(format!("is_important = {v}"));
    }
    // Đổi người chủ trì → cập nhật phòng theo người mới.
    if let Some(a) = b.assignee_id {
        if a > 0 && Some(a) != t.assignee_id {
            let dept = st.tasks.dept_of(a).await;
            sets.push(format!("assignee_id = {a}"));
            match dept {
                Some(d) => sets.push(format!("department_id = {d}")),
                None => sets.push("department_id = NULL".into()),
            }
        }
    }
    let set_sql = sets.join(", ");
    sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE tasks SET {set_sql} WHERE id = ?1")))
        .bind(t.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    if let Some(ids) = b.collaborators.as_ref() {
        let filtered: Vec<i64> = ids.iter().copied().filter(|x| Some(*x) != b.assignee_id.or(t.assignee_id)).collect();
        st.tasks.set_participants(t.id, "collaborator", &filtered).await;
    }
    if let Some(ids) = b.followers.as_ref() {
        st.tasks.set_participants(t.id, "follower", ids).await;
    }
    st.tasks.hist(t.id, user.id, "update", "cập nhật công việc").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// Escape chuỗi thành literal SQL an toàn ('' cho dấu nháy đơn). Dùng cho các cột text của UPDATE
/// khi số cột thay đổi động (không tiện bind theo vị trí).
fn sql_str(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// DELETE /api/tasks/{id} — xóa mềm công việc + việc con (chỉ người quản lý việc).
async fn delete_task(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc được xóa"));
    }
    sqlx::query("UPDATE tasks SET deleted_at = datetime('now','localtime') WHERE id = ?1 OR parent_id = ?1")
        .bind(t.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.tasks.hist(t.id, user.id, "delete", "xóa công việc").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── CHUYỂN TRẠNG THÁI ───────────────────────────────────────────────────────────────────────
/// POST /api/tasks/{id}/start — bắt đầu thực hiện (todo → doing).
async fn start(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_work(&user, &t).await && !st.tasks.is_collaborator(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không tham gia công việc này"));
    }
    if t.status != "todo" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc không ở trạng thái chưa thực hiện"));
    }
    sqlx::query("UPDATE tasks SET status = 'doing', updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(t.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.tasks.hist(t.id, user.id, "start", "bắt đầu thực hiện").await;
    Ok(Json(json!({ "ok": true, "status": "doing" })).into_response())
}

#[derive(Deserialize)]
struct ProgressReq {
    progress: i32,
    #[serde(default)]
    note: Option<String>,
}
/// POST /api/tasks/{id}/progress — cập nhật % tiến độ (todo tự chuyển doing).
async fn progress(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<ProgressReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_work(&user, &t).await && !st.tasks.is_collaborator(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không tham gia công việc này"));
    }
    if t.status == "done" || t.status == "cancelled" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc đã kết thúc"));
    }
    let p = b.progress.clamp(0, 100);
    sqlx::query(
        "UPDATE tasks SET progress = ?2, status = CASE WHEN status = 'todo' THEN 'doing' ELSE status END, \
         updated_at = datetime('now','localtime') WHERE id = ?1",
    )
    .bind(t.id)
    .bind(p)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    let note = b.note.as_deref().filter(|s| !s.trim().is_empty());
    st.tasks
        .hist(t.id, user.id, "progress", &format!("cập nhật tiến độ lên {p}%{}", note.map(|n| format!(": {n}")).unwrap_or_default()))
        .await;
    Ok(Json(json!({ "ok": true, "progress": p })).into_response())
}

#[derive(Deserialize)]
struct SubmitReq {
    result: String,
    #[serde(default)]
    force: bool,
}
/// POST /api/tasks/{id}/submit — báo cáo kết quả. Tự duyệt nếu không cần duyệt hoặc người giao =
/// người chủ trì; ngược lại chuyển 'review' chờ người giao duyệt.
async fn submit(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<SubmitReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_work(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người chủ trì được báo cáo kết quả"));
    }
    if t.status != "todo" && t.status != "doing" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc không ở trạng thái đang thực hiện"));
    }
    let open: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM tasks WHERE parent_id = ?1 AND deleted_at IS NULL AND status IN ('todo','doing','review')",
    )
    .bind(t.id)
    .fetch_one(&st.pg)
    .await
    .unwrap_or(0);
    if open > 0 && !b.force {
        return Err(err(StatusCode::BAD_REQUEST, &format!("còn {open} công việc con chưa hoàn thành")));
    }
    let result = b.result.trim();
    if result.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "báo cáo kết quả bắt buộc"));
    }
    let self_approve = !t.require_approval || t.assigner_id == t.assignee_id;
    sqlx::query(
        "UPDATE tasks SET result = ?2, submitted_at = datetime('now','localtime'), progress = 100, \
            status = CASE WHEN ?3 THEN 'done' ELSE 'review' END, \
            completed_at = CASE WHEN ?3 THEN datetime('now','localtime') ELSE NULL END, updated_at = datetime('now','localtime') \
         WHERE id = ?1",
    )
    .bind(t.id)
    .bind(result)
    .bind(self_approve)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    st.tasks
        .hist(t.id, user.id, "submit", if self_approve { "báo cáo kết quả và hoàn thành" } else { "báo cáo kết quả, trình duyệt" })
        .await;
    Ok(Json(json!({ "ok": true, "status": if self_approve { "done" } else { "review" } })).into_response())
}

#[derive(Deserialize)]
struct ApproveReq {
    quality: String,
    #[serde(default)]
    note: Option<String>,
}
/// POST /api/tasks/{id}/approve — người giao duyệt kết quả (đánh giá chất lượng dat/khong_dat).
async fn approve(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<ApproveReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc được duyệt kết quả"));
    }
    if t.status != "review" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc không ở trạng thái chờ duyệt"));
    }
    if b.quality != "dat" && b.quality != "khong_dat" {
        return Err(err(StatusCode::BAD_REQUEST, "đánh giá chất lượng không hợp lệ"));
    }
    sqlx::query(
        "UPDATE tasks SET status = 'done', completed_at = datetime('now','localtime'), quality = ?2, quality_note = ?3, \
            approved_by = ?4, approved_at = datetime('now','localtime'), updated_at = datetime('now','localtime') WHERE id = ?1",
    )
    .bind(t.id)
    .bind(&b.quality)
    .bind(b.note.as_deref())
    .bind(user.id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    st.tasks
        .hist(t.id, user.id, "approve", &format!("duyệt hoàn thành, chất lượng: {}", if b.quality == "dat" { "Đạt" } else { "Không đạt" }))
        .await;
    Ok(Json(json!({ "ok": true })).into_response())
}

#[derive(Deserialize)]
struct NoteReq {
    note: String,
}
/// POST /api/tasks/{id}/return — trả lại kết quả, yêu cầu làm lại (review/done → doing).
async fn return_task(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<NoteReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc được trả lại"));
    }
    if t.status != "review" && t.status != "done" {
        return Err(err(StatusCode::BAD_REQUEST, "chỉ trả lại công việc đã báo cáo kết quả"));
    }
    let note = b.note.trim();
    if note.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "lý do trả lại bắt buộc"));
    }
    sqlx::query(
        "UPDATE tasks SET status = 'doing', completed_at = NULL, submitted_at = NULL, quality = NULL, \
            progress = MIN(progress, 90), updated_at = datetime('now','localtime') WHERE id = ?1",
    )
    .bind(t.id)
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    st.tasks.hist(t.id, user.id, "return", &format!("trả lại: {note}")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// POST /api/tasks/{id}/cancel — hủy công việc (chỉ người quản lý việc).
async fn cancel(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<NoteReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc được hủy"));
    }
    if t.status == "cancelled" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc đã hủy"));
    }
    let reason = b.note.trim();
    sqlx::query("UPDATE tasks SET status = 'cancelled', updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(t.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.tasks.hist(t.id, user.id, "cancel", &format!("hủy công việc: {reason}")).await;
    Ok(Json(json!({ "ok": true })).into_response())
}

/// POST /api/tasks/{id}/reopen — mở lại việc đã hoàn thành/đã hủy (→ doing).
async fn reopen(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc được mở lại"));
    }
    if t.status != "done" && t.status != "cancelled" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc đang mở"));
    }
    sqlx::query("UPDATE tasks SET status = 'doing', completed_at = NULL, updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(t.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    st.tasks.hist(t.id, user.id, "reopen", "mở lại công việc").await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── GIA HẠN ─────────────────────────────────────────────────────────────────────────────────
#[derive(Deserialize)]
struct ExtReq {
    new_due: String,
    reason: String,
}
/// POST /api/tasks/{id}/extensions — người chủ trì đề nghị gia hạn (tự duyệt nếu tự giao việc).
async fn request_extension(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<ExtReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if t.assignee_id != Some(user.id) {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người chủ trì được đề nghị gia hạn"));
    }
    if t.status != "todo" && t.status != "doing" {
        return Err(err(StatusCode::BAD_REQUEST, "công việc không còn đang thực hiện"));
    }
    let exists: i64 = sqlx::query_scalar(
        "SELECT id FROM task_extensions WHERE task_id = ?1 AND status = 'pending' LIMIT 1",
    )
    .bind(t.id)
    .fetch_optional(&st.pg)
    .await
    .ok()
    .flatten()
    .unwrap_or(0);
    if exists > 0 {
        return Err(err(StatusCode::BAD_REQUEST, "đã có đề nghị gia hạn đang chờ duyệt"));
    }
    let Some(nd) = norm_due(&b.new_due) else {
        return Err(err(StatusCode::BAD_REQUEST, "hạn mới không hợp lệ"));
    };
    let reason = b.reason.trim();
    if reason.is_empty() {
        return Err(err(StatusCode::BAD_REQUEST, "lý do gia hạn bắt buộc"));
    }
    // Tự duyệt khi người giao chính là người chủ trì.
    let self_decide = t.assigner_id == t.assignee_id;
    let (eid,): (i64,) = sqlx::query_as(
        "INSERT INTO task_extensions (task_id, requested_by, old_due, new_due, reason, status, decided_by, decided_at) \
         VALUES (?1, ?2, (SELECT due_date FROM tasks WHERE id = ?1), ?3, ?4, \
            CASE WHEN ?5 THEN 'approved' ELSE 'pending' END, \
            CASE WHEN ?5 THEN ?2 ELSE NULL END, CASE WHEN ?5 THEN datetime('now','localtime') ELSE NULL END) RETURNING id",
    )
    .bind(t.id)
    .bind(user.id)
    .bind(&nd)
    .bind(reason)
    .bind(self_decide)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    if self_decide {
        sqlx::query("UPDATE tasks SET due_date = ?2, reminded_at = NULL, updated_at = datetime('now','localtime') WHERE id = ?1")
            .bind(t.id)
            .bind(&nd)
            .execute(&st.pg)
            .await
            .map_err(|_| ise())?;
    }
    st.tasks.hist(t.id, user.id, "extension", &format!("đề nghị gia hạn: {reason}")).await;
    Ok(Json(json!({ "id": eid, "status": if self_decide { "approved" } else { "pending" } })).into_response())
}

#[derive(Deserialize)]
struct DecideReq {
    approve: bool,
    #[serde(default)]
    note: Option<String>,
}
/// POST /api/tasks/extensions/{eid}/decide — người giao duyệt/từ chối đề nghị gia hạn.
async fn decide_extension(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(eid): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<DecideReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let row: Option<(i64, String, Option<String>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT task_id, status, new_due AS new_due FROM task_extensions WHERE id = ?1"
    )))
    .bind(eid)
    .fetch_optional(&st.pg)
    .await
    .map_err(|_| ise())?;
    let Some((task_id, status, new_due)) = row else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy đề nghị gia hạn"));
    };
    let t = load_task(&st, &user, task_id).await?;
    if !st.tasks.can_manage(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ người giao việc được duyệt gia hạn"));
    }
    if status != "pending" {
        return Err(err(StatusCode::BAD_REQUEST, "đề nghị đã được xử lý"));
    }
    sqlx::query(
        "UPDATE task_extensions SET status = CASE WHEN ?2 THEN 'approved' ELSE 'rejected' END, \
            decided_by = ?3, decided_at = datetime('now','localtime'), note = ?4 WHERE id = ?1",
    )
    .bind(eid)
    .bind(b.approve)
    .bind(user.id)
    .bind(b.note.as_deref())
    .execute(&st.pg)
    .await
    .map_err(|_| ise())?;
    if b.approve {
        if let Some(nd) = new_due {
            sqlx::query(
                "UPDATE tasks SET due_date = ?2, reminded_at = NULL, overdue_notified_at = NULL, \
                 updated_at = datetime('now','localtime') WHERE id = ?1",
            )
            .bind(task_id)
            .bind(&nd)
            .execute(&st.pg)
            .await
            .map_err(|_| ise())?;
        }
    }
    st.tasks
        .hist(task_id, user.id, "extension.decide", if b.approve { "đồng ý gia hạn" } else { "không đồng ý gia hạn" })
        .await;
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── CHECKLIST ───────────────────────────────────────────────────────────────────────────────
#[derive(Deserialize)]
struct ChecklistAddReq {
    content: String,
}
/// POST /api/tasks/{id}/checklist — thêm mục checklist.
async fn add_checklist(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<ChecklistAddReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let t = load_task(&st, &user, id).await?;
    if !st.tasks.can_work(&user, &t).await && !st.tasks.is_collaborator(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không tham gia công việc này"));
    }
    let content = b.content.trim();
    if content.is_empty() || content.chars().count() > 500 {
        return Err(err(StatusCode::BAD_REQUEST, "nội dung mục bắt buộc, tối đa 500 ký tự"));
    }
    let (cid,): (i64,) = sqlx::query_as(
        "INSERT INTO task_checklist (task_id, content, sort_order) \
         VALUES (?1, ?2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM task_checklist WHERE task_id = ?1)) RETURNING id",
    )
    .bind(t.id)
    .bind(content)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "id": cid })).into_response())
}

#[derive(Deserialize)]
struct ChecklistUpdReq {
    #[serde(default)]
    done: Option<bool>,
    #[serde(default)]
    content: Option<String>,
}
/// PUT /api/tasks/checklist/{cid} — đánh dấu xong / sửa nội dung mục; tự tính % tiến độ theo checklist.
async fn update_checklist(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(cid): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<ChecklistUpdReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let task_id: Option<i64> = sqlx::query_scalar("SELECT task_id FROM task_checklist WHERE id = ?1")
        .bind(cid)
        .fetch_optional(&st.pg)
        .await
        .map_err(|_| ise())?;
    let Some(task_id) = task_id else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy mục checklist"));
    };
    let t = load_task(&st, &user, task_id).await?;
    if !st.tasks.can_work(&user, &t).await && !st.tasks.is_collaborator(&user, &t).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không tham gia công việc này"));
    }
    if let Some(done) = b.done {
        sqlx::query(
            "UPDATE task_checklist SET done = ?2, done_by = CASE WHEN ?2 THEN ?3 ELSE NULL END, \
             done_at = CASE WHEN ?2 THEN datetime('now','localtime') ELSE NULL END WHERE id = ?1",
        )
        .bind(cid)
        .bind(done)
        .bind(user.id)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    }
    if let Some(c) = b.content.as_ref() {
        let c: String = c.chars().take(500).collect();
        sqlx::query("UPDATE task_checklist SET content = ?2 WHERE id = ?1")
            .bind(cid)
            .bind(&c)
            .execute(&st.pg)
            .await
            .map_err(|_| ise())?;
    }
    // Tự tính % tiến độ theo checklist khi việc đang mở.
    if b.done.is_some() && (t.status == "todo" || t.status == "doing") {
        let (tot, dn): (i64, i64) = sqlx::query_as(
            "SELECT count(*), COALESCE(SUM(CASE WHEN done<>0 THEN 1 ELSE 0 END),0) FROM task_checklist WHERE task_id = ?1",
        )
        .bind(task_id)
        .fetch_one(&st.pg)
        .await
        .unwrap_or((0, 0));
        if tot > 0 {
            let pct = ((dn as f64 / tot as f64) * 100.0).round() as i32;
            let _ = sqlx::query(
                "UPDATE tasks SET progress = ?2, status = CASE WHEN status = 'todo' AND ?2 > 0 THEN 'doing' ELSE status END, \
                 updated_at = datetime('now','localtime') WHERE id = ?1",
            )
            .bind(task_id)
            .bind(pct)
            .execute(&st.pg)
            .await;
        }
    }
    Ok(Json(json!({ "ok": true })).into_response())
}

// ── DỰ ÁN ───────────────────────────────────────────────────────────────────────────────────
/// GET /api/tasks/projects — dự án người dùng xem được, kèm số liệu tổng hợp.
async fn list_projects(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Response, Response> {
    let rows: Vec<ProjectRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {PROJECT_COLS} FROM task_projects WHERE deleted_at IS NULL ORDER BY status, id DESC"
    )))
    .fetch_all(&st.pg)
    .await
    .map_err(|_| ise())?;
    let mut out = vec![];
    for p in rows {
        if !st.tasks.can_view_project(&user, &p).await {
            continue;
        }
        let task_count: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM tasks WHERE project_id = ?1 AND deleted_at IS NULL AND parent_id IS NULL",
        )
        .bind(p.id)
        .fetch_one(&st.pg)
        .await
        .unwrap_or(0);
        let done_count: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM tasks WHERE project_id = ?1 AND deleted_at IS NULL AND parent_id IS NULL AND status = 'done'",
        )
        .bind(p.id)
        .fetch_one(&st.pg)
        .await
        .unwrap_or(0);
        let can_manage = st.tasks.can_manage_project(&user, &p).await;
        out.push(json!({
            "id": p.id, "name": p.name, "code": p.code, "description": p.description,
            "department_id": p.department_id, "owner_id": p.owner_id, "visibility": p.visibility,
            "status": p.status, "color": p.color,
            "task_count": task_count, "done_count": done_count, "can_manage": can_manage,
        }));
    }
    Ok(Json(json!({ "projects": out })).into_response())
}

#[derive(Deserialize)]
struct ProjectReq {
    name: String,
    #[serde(default)]
    code: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    department_id: Option<i64>,
    #[serde(default)]
    owner_id: Option<i64>,
    #[serde(default)]
    visibility: Option<String>,
    #[serde(default)]
    color: Option<String>,
    #[serde(default)]
    members: Vec<i64>,
    #[serde(default)]
    managers: Vec<i64>,
    #[serde(default)]
    sections: Option<Vec<String>>,
}
/// POST /api/tasks/projects — tạo dự án (cần quyền tasks.project.create).
async fn create_project(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    headers: HeaderMap,
    Json(b): Json<ProjectReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    forbid_unless(&user, PERM_PROJECT_CREATE)?;
    let name = b.name.trim();
    if name.is_empty() || name.chars().count() > 200 {
        return Err(err(StatusCode::BAD_REQUEST, "tên dự án bắt buộc, tối đa 200 ký tự"));
    }
    let visibility = match b.visibility.as_deref() {
        Some(v @ ("members" | "department" | "public")) => v,
        _ => "members",
    };
    let owner = b.owner_id.filter(|x| *x > 0).unwrap_or(user.id);

    let mut tx = st.pg.begin().await.map_err(|_| ise())?;
    let (pid,): (i64,) = sqlx::query_as(
        "INSERT INTO task_projects (name, code, description, department_id, owner_id, visibility, status, color, created_by) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'active', ?7, ?8) RETURNING id",
    )
    .bind(name)
    .bind(b.code.as_deref())
    .bind(b.description.as_deref())
    .bind(b.department_id)
    .bind(owner)
    .bind(visibility)
    .bind(b.color.as_deref())
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|_| ise())?;

    // Thành viên + quản lý (owner luôn là quản lý).
    let managers: std::collections::HashSet<i64> =
        b.managers.iter().copied().chain(std::iter::once(owner)).filter(|x| *x > 0).collect();
    let members: std::collections::HashSet<i64> =
        b.members.iter().copied().chain(managers.iter().copied()).filter(|x| *x > 0).collect();
    for uid in members {
        let role = if managers.contains(&uid) { "manager" } else { "member" };
        let _ = sqlx::query(
            "INSERT INTO task_project_members (project_id, user_id, role) VALUES (?1, ?2, ?3) ON CONFLICT DO NOTHING",
        )
        .bind(pid)
        .bind(uid)
        .bind(role)
        .execute(&mut *tx)
        .await;
    }
    let sections = b.sections.unwrap_or_else(|| {
        vec!["Cần làm".into(), "Đang làm".into(), "Hoàn thành".into()]
    });
    for (i, s) in sections.iter().enumerate() {
        let _ = sqlx::query("INSERT INTO task_sections (project_id, name, sort_order) VALUES (?1, ?2, ?3)")
            .bind(pid)
            .bind(s)
            .bind(i as i32)
            .execute(&mut *tx)
            .await;
    }
    tx.commit().await.map_err(|_| ise())?;
    Ok(Json(json!({ "id": pid })).into_response())
}

/// GET /api/tasks/projects/{id} — chi tiết dự án + thành viên + nhóm việc.
async fn project_detail(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
) -> Result<Response, Response> {
    let Some(p) = st.tasks.get_project(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy dự án"));
    };
    if !st.tasks.can_view_project(&user, &p).await {
        return Err(err(StatusCode::FORBIDDEN, "bạn không có quyền xem dự án này"));
    }
    let members: Vec<(i64, String, Option<String>)> = sqlx::query_as(
        "SELECT m.user_id, m.role, u.full_name FROM task_project_members m \
         JOIN users u ON u.id = m.user_id WHERE m.project_id = ?1 ORDER BY m.role, u.full_name",
    )
    .bind(p.id)
    .fetch_all(&st.pg)
    .await
    .unwrap_or_default();
    let sections: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, name FROM task_sections WHERE project_id = ?1 ORDER BY sort_order, id")
            .bind(p.id)
            .fetch_all(&st.pg)
            .await
            .unwrap_or_default();
    let can_manage = st.tasks.can_manage_project(&user, &p).await;
    Ok(Json(json!({
        "id": p.id, "name": p.name, "code": p.code, "description": p.description,
        "department_id": p.department_id, "owner_id": p.owner_id, "visibility": p.visibility,
        "status": p.status, "color": p.color, "can_manage": can_manage,
        "members": members.into_iter().map(|(uid, role, name)|
            json!({ "user_id": uid, "role": role, "full_name": name })).collect::<Vec<_>>(),
        "sections": sections.into_iter().map(|(sid, name)| json!({ "id": sid, "name": name })).collect::<Vec<_>>(),
    }))
    .into_response())
}

#[derive(Deserialize)]
struct StatusReq {
    status: String,
}
/// POST /api/tasks/projects/{id}/status — đóng/mở lại dự án (chỉ quản lý dự án).
async fn project_status(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<StatusReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let Some(p) = st.tasks.get_project(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy dự án"));
    };
    if !st.tasks.can_manage_project(&user, &p).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ quản lý dự án được đổi trạng thái"));
    }
    let status = if b.status == "closed" { "closed" } else { "active" };
    sqlx::query("UPDATE task_projects SET status = ?2, updated_at = datetime('now','localtime') WHERE id = ?1")
        .bind(p.id)
        .bind(status)
        .execute(&st.pg)
        .await
        .map_err(|_| ise())?;
    Ok(Json(json!({ "ok": true, "status": status })).into_response())
}

#[derive(Deserialize)]
struct SectionReq {
    name: String,
}
/// POST /api/tasks/projects/{id}/sections — thêm nhóm việc (chỉ quản lý dự án).
async fn add_section(
    State(st): State<AppState>,
    AuthUser(user): AuthUser,
    Path(id): Path<i64>,
    headers: HeaderMap,
    Json(b): Json<SectionReq>,
) -> Result<Response, Response> {
    require_csrf(&headers)?;
    let Some(p) = st.tasks.get_project(id).await.map_err(|_| ise())? else {
        return Err(err(StatusCode::NOT_FOUND, "không tìm thấy dự án"));
    };
    if !st.tasks.can_manage_project(&user, &p).await {
        return Err(err(StatusCode::FORBIDDEN, "chỉ quản lý dự án được thêm nhóm việc"));
    }
    let name = b.name.trim();
    if name.is_empty() || name.chars().count() > 120 {
        return Err(err(StatusCode::BAD_REQUEST, "tên nhóm việc bắt buộc, tối đa 120 ký tự"));
    }
    let (sid,): (i64,) = sqlx::query_as(
        "INSERT INTO task_sections (project_id, name, sort_order) \
         VALUES (?1, ?2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM task_sections WHERE project_id = ?1)) RETURNING id",
    )
    .bind(p.id)
    .bind(name)
    .fetch_one(&st.pg)
    .await
    .map_err(|_| ise())?;
    Ok(Json(json!({ "id": sid })).into_response())
}
