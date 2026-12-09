//! tasks — module CÔNG VIỆC, port từ Node `server/modules/tasks/index.js` (dialect SQLite).
//!
//! ĐỢT 1 (lõi, có test): hạn chuẩn hóa, quyền xem/quản lý/làm việc theo 2 lớp (đối tượng: người giao/chủ trì/tạo/
//! tham gia/dự án/phòng/cha/quản lý trực tiếp), người tham gia, lịch sử, **`create`** dùng chung (meetings assign,
//! văn bản, quy trình…), thống kê KPI (`stats_for_user`), gieo quyền.
//! NỢ: routes `/api/tasks/*` (danh sách, chi tiết, sửa, trạng thái start/progress/submit/approve/return/cancel/reopen,
//! gia hạn, checklist, dự án, cột, mốc, báo cáo), ext (nhãn, trường tùy chỉnh, Gantt, nhập/xuất), lặp lại, thông báo, nhắc hạn.

mod http;
pub use http::{code_of, parse_code, routes_with};
use platform_core::{PgPool, User};
use sqlx::Row;

pub const PERM_CREATE: &str = "tasks.create";
pub const PERM_PROJECT_CREATE: &str = "tasks.project.create";
pub const PERM_VIEW_ALL: &str = "tasks.view_all";
pub const PERM_REPORT: &str = "tasks.report";
pub const PERM_CONFIG: &str = "tasks.config";

const NOW: &str = "datetime('now','+7 hours')";

/// Hạn: `YYYY-MM-DD` ⇒ thêm giờ cuối ngày; `YYYY-MM-DD HH:MM[:SS]` (hoặc `T`) ⇒ chuẩn hóa. Trống ⇒ None.
pub fn norm_due(v: Option<&str>, end_time: &str) -> Result<Option<String>, String> {
    let Some(raw) = v else { return Ok(None) };
    let s = raw.trim().replace('T', " ");
    if s.is_empty() {
        return Ok(None);
    }
    let b = s.as_bytes();
    let d = |r: std::ops::Range<usize>| b.get(r).map_or(false, |x| x.iter().all(u8::is_ascii_digit));
    let date_ok = s.len() >= 10 && d(0..4) && b[4] == b'-' && d(5..7) && b[7] == b'-' && d(8..10);
    let err = || "Hạn hoàn thành không hợp lệ".to_string();
    match (date_ok, s.len()) {
        (true, 10) => Ok(Some(format!("{s} {end_time}"))),
        (true, 16) if b[10] == b' ' && d(11..13) && b[13] == b':' && d(14..16) => Ok(Some(format!("{s}:00"))),
        (true, 19) if b[10] == b' ' && d(11..13) && b[13] == b':' && d(14..16) && b[16] == b':' && d(17..19) => Ok(Some(s)),
        _ => Err(err()),
    }
}

#[derive(Clone, sqlx::FromRow)]
pub struct Task {
    pub id: i64,
    pub project_id: Option<i64>,
    pub parent_id: Option<i64>,
    pub title: String,
    pub assigner_id: Option<i64>,
    pub assignee_id: Option<i64>,
    pub created_by: Option<i64>,
    pub department_id: Option<i64>,
    pub status: String,
    pub due_date: Option<String>,
}
const TASK_SELECT: &str = "SELECT id, project_id, parent_id, title, assigner_id, assignee_id, created_by, department_id, status, due_date FROM tasks";

#[derive(Clone, sqlx::FromRow)]
pub struct Project {
    pub id: i64,
    pub department_id: Option<i64>,
    pub owner_id: Option<i64>,
    pub created_by: Option<i64>,
    pub visibility: String,
    pub status: String,
}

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

/// Lỗi nghiệp vụ: (mã HTTP, thông điệp).
pub type TErr = (u16, String);
fn db_e(e: sqlx::Error) -> TErr {
    tracing::error!("tasks: lỗi CSDL: {e}");
    (500, "lỗi truy vấn".into())
}

#[derive(Clone)]
pub struct TaskService {
    pub(crate) db: PgPool,
}

impl TaskService {
    pub fn new(db: PgPool) -> Self {
        Self { db }
    }
    pub async fn get(&self, id: i64) -> Result<Option<Task>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!("{TASK_SELECT} WHERE id = ? AND deleted_at IS NULL"))).bind(id).fetch_optional(&self.db).await
    }
    pub async fn get_project(&self, id: i64) -> Result<Option<Project>, sqlx::Error> {
        sqlx::query_as("SELECT id, department_id, owner_id, created_by, visibility, status FROM task_projects WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&self.db).await
    }
    pub async fn project_role(&self, pid: i64, uid: i64) -> Option<String> {
        sqlx::query_scalar("SELECT role FROM task_project_members WHERE project_id = ? AND user_id = ?").bind(pid).bind(uid).fetch_optional(&self.db).await.ok().flatten()
    }
    pub async fn participant_ids(&self, task_id: i64, role: &str) -> Vec<i64> {
        sqlx::query_scalar("SELECT user_id FROM task_participants WHERE task_id = ? AND role = ?").bind(task_id).bind(role).fetch_all(&self.db).await.unwrap_or_default()
    }

    pub async fn can_view_project(&self, u: &User, p: &Project) -> bool {
        if u.can(PERM_VIEW_ALL) || p.visibility == "public" || p.owner_id == Some(u.id) || p.created_by == Some(u.id) {
            return true;
        }
        if self.project_role(p.id, u.id).await.is_some() {
            return true;
        }
        if p.department_id.map_or(false, |d| u.managed_dept_ids.contains(&d)) {
            return true;
        }
        p.visibility == "department" && p.department_id.is_some() && p.department_id == u.department_id
    }
    pub async fn can_manage_project(&self, u: &User, p: &Project) -> bool {
        u.is_admin || p.owner_id == Some(u.id) || p.created_by == Some(u.id) || self.project_role(p.id, u.id).await.as_deref() == Some("manager")
    }
    /// Tầng 2 (per-object): xem công việc.
    pub async fn can_view(&self, u: &User, t: &Task) -> bool {
        if u.can(PERM_VIEW_ALL) || [t.assigner_id, t.assignee_id, t.created_by].contains(&Some(u.id)) {
            return true;
        }
        let part: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM task_participants WHERE task_id = ? AND user_id = ?").bind(t.id).bind(u.id).fetch_one(&self.db).await.unwrap_or(0);
        if part > 0 {
            return true;
        }
        if let Some(pid) = t.project_id {
            if let Ok(Some(p)) = self.get_project(pid).await {
                if self.can_view_project(u, &p).await {
                    return true;
                }
            }
        }
        if t.department_id.map_or(false, |d| u.managed_dept_ids.contains(&d)) {
            return true;
        }
        if let Some(pid) = t.parent_id {
            if let Ok(Some(par)) = self.get(pid).await {
                if par.assignee_id == Some(u.id) || par.assigner_id == Some(u.id) {
                    return true;
                }
            }
        }
        // Quản lý trực tiếp xem việc nhân viên của mình chủ trì
        if let Some(a) = t.assignee_id {
            let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE id = ? AND manager_id = ?").bind(a).bind(u.id).fetch_one(&self.db).await.unwrap_or(0);
            return n > 0;
        }
        false
    }
    /// Sửa nội dung, đổi chủ trì, duyệt kết quả, xóa.
    pub async fn can_manage(&self, u: &User, t: &Task) -> bool {
        if u.is_admin || t.assigner_id == Some(u.id) || t.created_by == Some(u.id) {
            return true;
        }
        if let Some(pid) = t.project_id {
            if let Ok(Some(p)) = self.get_project(pid).await {
                if self.can_manage_project(u, &p).await {
                    return true;
                }
            }
        }
        if let Some(pid) = t.parent_id {
            if let Ok(Some(par)) = self.get(pid).await {
                return par.assignee_id == Some(u.id);
            }
        }
        false
    }
    pub async fn can_work(&self, u: &User, t: &Task) -> bool {
        t.assignee_id == Some(u.id) || self.can_manage(u, t).await
    }
    pub async fn is_collaborator(&self, u: &User, t: &Task) -> bool {
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM task_participants WHERE task_id = ? AND user_id = ? AND role = 'collaborator'").bind(t.id).bind(u.id).fetch_one(&self.db).await.unwrap_or(0);
        n > 0
    }
    pub async fn hist(&self, task_id: i64, user_id: i64, action: &str, text: &str) {
        let _ = sqlx::query(sqlx::AssertSqlSafe(format!("INSERT INTO task_history (task_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, {NOW})"))).bind(task_id).bind(user_id).bind(action).bind(text).execute(&self.db).await;
    }
    pub async fn set_participants(&self, task_id: i64, role: &str, ids: &[i64]) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM task_participants WHERE task_id = ? AND role = ?").bind(task_id).bind(role).execute(&self.db).await?;
        let mut seen: Vec<i64> = Vec::new();
        for id in ids.iter().filter(|x| **x > 0) {
            if !seen.contains(id) {
                seen.push(*id);
                sqlx::query("INSERT OR IGNORE INTO task_participants (task_id, user_id, role) VALUES (?, ?, ?)").bind(task_id).bind(id).bind(role).execute(&self.db).await?;
            }
        }
        Ok(())
    }
    async fn name_of(&self, uid: i64) -> String {
        sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?").bind(uid).fetch_optional(&self.db).await.ok().flatten().unwrap_or_default()
    }

    /// Tạo công việc — dùng chung cho API và các module khác (văn bản đến, cuộc họp, quy trình…).
    /// Chưa gồm: nhãn, trường tùy chỉnh, tệp đính kèm, thông báo (nợ ext/hạ tầng).
    pub async fn create(&self, u: &User, mut d: NewTask) -> Result<i64, TErr> {
        if d.title.trim().is_empty() {
            return Err((400, "Tên công việc là bắt buộc".into()));
        }
        if d.assignee_id <= 0 {
            return Err((400, "Cần chọn người chủ trì thực hiện".into()));
        }
        if let Some(pid) = d.parent_id {
            let par = self.get(pid).await.map_err(db_e)?.ok_or((404, "Không tìm thấy công việc cha".to_string()))?;
            if !self.can_work(u, &par).await {
                return Err((403, "Bạn không có quyền tạo công việc con".into()));
            }
            if d.project_id.is_none() {
                d.project_id = par.project_id;
            }
        }
        if let Some(pid) = d.project_id {
            let p = self.get_project(pid).await.map_err(db_e)?.ok_or((404, "Không tìm thấy dự án".to_string()))?;
            if !self.can_view_project(u, &p).await {
                return Err((403, "Bạn không thuộc dự án này".into()));
            }
            if p.status != "active" {
                return Err((400, "Dự án đã đóng, không thể thêm công việc".into()));
            }
        }
        let due = norm_due(d.due_date.as_deref(), "17:00:00").map_err(|m| (400, m))?;
        let dept: Option<i64> = sqlx::query_scalar("SELECT department_id FROM users WHERE id = ?").bind(d.assignee_id).fetch_optional(&self.db).await.map_err(db_e)?.flatten();
        let start = d.start_date.clone().unwrap_or_else(crate::meetings::today_str);
        let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "INSERT INTO tasks (project_id, section_id, parent_id, title, description, expected_output, assigner_id, assignee_id, department_id, priority, status, progress, \
             start_date, due_date, original_due_date, require_approval, source_type, source_id, created_by, created_at, updated_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'todo', 0, ?, ?, ?, ?, ?, ?, ?, {NOW}, {NOW}) RETURNING id"
        )))
        .bind(d.project_id).bind(d.section_id).bind(d.parent_id).bind(d.title.trim()).bind(&d.description).bind(&d.expected_output)
        .bind(u.id).bind(d.assignee_id).bind(dept).bind(d.priority.as_deref().unwrap_or("normal")).bind(start).bind(&due).bind(&due)
        .bind(d.require_approval.unwrap_or(true) as i64).bind(&d.source_type).bind(d.source_id).bind(u.id)
        .fetch_one(&self.db).await.map_err(db_e)?;
        let collab: Vec<i64> = d.collaborators.iter().copied().filter(|x| *x != d.assignee_id).collect();
        self.set_participants(id, "collaborator", &collab).await.map_err(db_e)?;
        self.set_participants(id, "follower", &d.followers).await.map_err(db_e)?;
        for (i, c) in d.checklist.iter().filter(|c| !c.trim().is_empty()).enumerate() {
            let c: String = c.chars().take(500).collect();
            sqlx::query("INSERT INTO task_checklist (task_id, content, sort_order) VALUES (?, ?, ?)").bind(id).bind(c).bind(i as i64).execute(&self.db).await.map_err(db_e)?;
        }
        let who = self.name_of(d.assignee_id).await;
        self.hist(id, u.id, "create", &format!("giao việc cho {who}")).await;
        Ok(id)
    }

    /// Thống kê công việc của một người trong kỳ (module KPI dùng).
    pub async fn stats_for_user(&self, uid: i64, from: &str, to: &str) -> Result<serde_json::Value, sqlx::Error> {
        let rows = sqlx::query(
            "SELECT status, due_date, submitted_at, completed_at, quality FROM tasks WHERE deleted_at IS NULL AND assignee_id = ? AND status <> 'cancelled' \
             AND parent_id IS NULL AND due_date IS NOT NULL AND substr(due_date, 1, 10) BETWEEN ? AND ?",
        ).bind(uid).bind(from).bind(to).fetch_all(&self.db).await?;
        let now = crate::meetings::now_str();
        let (mut completed, mut on_time, mut q_ok, mut q_rated, mut early, mut overdue) = (0i64, 0i64, 0i64, 0i64, 0i64, 0i64);
        for r in &rows {
            let status: String = r.get("status");
            let due: String = r.get("due_date");
            let done_at: Option<String> = r.get::<Option<String>, _>("submitted_at").or_else(|| r.get("completed_at"));
            if status == "done" {
                completed += 1;
                if done_at.as_deref().map_or(false, |d| d <= due.as_str()) {
                    on_time += 1;
                }
                if done_at.as_deref().map_or(false, |d| d.get(..10) < due.get(..10)) {
                    early += 1;
                }
                if let Some(q) = r.get::<Option<String>, _>("quality").filter(|q| !q.is_empty()) {
                    q_rated += 1;
                    if q == "dat" {
                        q_ok += 1;
                    }
                }
            } else if due < now {
                overdue += 1;
            }
        }
        let total = rows.len() as i64;
        let pct = |a: i64, b: i64| if b > 0 { serde_json::json!(((a as f64 / b as f64) * 10000.0).round() / 100.0) } else { serde_json::Value::Null };
        Ok(serde_json::json!({
            "total": total, "completed": completed, "onTime": on_time, "early": early, "overdueOpen": overdue, "qualityOk": q_ok, "qualityRated": q_rated,
            "completionRate": pct(completed, total), "onTimeRate": pct(on_time, total),
            "qualityRate": pct(q_ok, if q_rated > 0 { q_rated } else { completed }), "earlyRate": pct(early, total),
        }))
    }
}

/// Gieo 5 quyền + vai trò mặc định (theo `roleDefaults` Node). Idempotent.
pub async fn seed_perms(db: &PgPool) -> Result<(), sqlx::Error> {
    for (c, n) in [
        (PERM_CREATE, "Giao việc / tạo công việc"),
        (PERM_PROJECT_CREATE, "Tạo dự án / nhóm công việc"),
        (PERM_VIEW_ALL, "Xem toàn bộ công việc của cơ quan"),
        (PERM_REPORT, "Xem báo cáo thống kê công việc toàn cơ quan"),
        (PERM_CONFIG, "Cấu hình phân hệ công việc (mã công việc, nhãn dùng chung, bắt buộc hạn và mô tả)"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'tasks', ?)").bind(c).bind(n).execute(db).await?;
    }
    let grants: [(&str, &[&str]); 5] = [
        ("director", &[PERM_CREATE, PERM_PROJECT_CREATE, PERM_VIEW_ALL, PERM_REPORT]),
        ("manager", &[PERM_CREATE, PERM_PROJECT_CREATE]),
        ("hr", &[PERM_CREATE]),
        ("clerk", &[PERM_CREATE]),
        ("staff", &[PERM_CREATE]),
    ];
    for (role, perms) in grants {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT r.id, ? FROM roles r WHERE r.code = ?").bind(*p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn due_norm() {
        assert_eq!(norm_due(Some("2026-12-09"), "17:00:00"), Ok(Some("2026-12-09 17:00:00".into())));
        assert_eq!(norm_due(Some("2026-12-09T08:30"), "17:00:00"), Ok(Some("2026-12-09 08:30:00".into())));
        assert_eq!(norm_due(Some("2026-12-09 08:30:15"), "17:00:00"), Ok(Some("2026-12-09 08:30:15".into())));
        assert_eq!(norm_due(Some(""), "17:00:00"), Ok(None));
        assert_eq!(norm_due(None, "17:00:00"), Ok(None));
        assert!(norm_due(Some("09/12/2026"), "17:00:00").is_err());
    }

    async fn mem() -> PgPool {
        let p = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for ddl in [
            "CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT, department_id INTEGER, manager_id INTEGER)",
            "CREATE TABLE task_projects (id INTEGER PRIMARY KEY, department_id INTEGER, owner_id INTEGER, created_by INTEGER, visibility TEXT DEFAULT 'members', status TEXT DEFAULT 'active', deleted_at TEXT)",
            "CREATE TABLE task_project_members (project_id INTEGER, user_id INTEGER, role TEXT DEFAULT 'member')",
            "CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, section_id INTEGER, parent_id INTEGER, title TEXT, description TEXT, expected_output TEXT, assigner_id INTEGER, assignee_id INTEGER, department_id INTEGER, priority TEXT, status TEXT, progress INTEGER, start_date TEXT, due_date TEXT, original_due_date TEXT, submitted_at TEXT, completed_at TEXT, quality TEXT, require_approval INTEGER, source_type TEXT, source_id INTEGER, created_by INTEGER, created_at TEXT, updated_at TEXT, deleted_at TEXT)",
            "CREATE TABLE task_participants (task_id INTEGER, user_id INTEGER, role TEXT, PRIMARY KEY (task_id, user_id, role))",
            "CREATE TABLE task_checklist (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, content TEXT, sort_order INTEGER)",
            "CREATE TABLE task_history (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, user_id INTEGER, action TEXT, text TEXT, created_at TEXT)",
            "INSERT INTO users VALUES (1,'A',10,NULL),(2,'B',10,1),(3,'C',20,NULL)",
        ] {
            sqlx::query(ddl).execute(&p).await.unwrap();
        }
        p
    }
    fn user(id: i64, perms: &[&str], admin: bool) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: admin, department_id: Some(10), is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    #[tokio::test]
    async fn create_and_permissions() {
        let db = mem().await;
        let svc = TaskService::new(db.clone());
        let boss = user(1, &[PERM_CREATE], false);
        let id = svc.create(&boss, NewTask { title: " Soạn báo cáo ".into(), assignee_id: 2, due_date: Some("2026-12-31".into()), collaborators: vec![2, 3], followers: vec![3], checklist: vec!["a".into(), " ".into(), "b".into()], ..Default::default() }).await.unwrap();
        let t = svc.get(id).await.unwrap().unwrap();
        assert_eq!((t.title.as_str(), t.status.as_str(), t.due_date.as_deref()), ("Soạn báo cáo", "todo", Some("2026-12-31 17:00:00")));
        assert_eq!(t.department_id, Some(10));
        // người chủ trì không nằm trong cộng tác viên
        assert_eq!(svc.participant_ids(id, "collaborator").await, vec![3]);
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM task_checklist WHERE task_id = ?").bind(id).fetch_one(&db).await.unwrap();
        assert_eq!(n, 2);
        // quyền
        let assignee = user(2, &[], false);
        let other = user(3, &[], false);
        let stranger = User { department_id: Some(99), ..user(9, &[], false) };
        assert!(svc.can_view(&boss, &t).await && svc.can_manage(&boss, &t).await);
        assert!(svc.can_view(&assignee, &t).await && !svc.can_manage(&assignee, &t).await && svc.can_work(&assignee, &t).await);
        assert!(svc.can_view(&other, &t).await, "cộng tác viên xem được");
        assert!(!svc.can_view(&stranger, &t).await);
        assert!(svc.can_view(&User { perms: vec![PERM_VIEW_ALL.into()], ..stranger.clone() }, &t).await);
        // phòng quản lý
        assert!(svc.can_view(&User { managed_dept_ids: vec![10], ..stranger.clone() }, &t).await);
        // lỗi
        assert_eq!(svc.create(&boss, NewTask { title: "".into(), assignee_id: 2, ..Default::default() }).await.unwrap_err().0, 400);
        assert_eq!(svc.create(&boss, NewTask { title: "x".into(), assignee_id: 0, ..Default::default() }).await.unwrap_err().0, 400);
        assert_eq!(svc.create(&boss, NewTask { title: "x".into(), assignee_id: 2, due_date: Some("abc".into()), ..Default::default() }).await.unwrap_err().0, 400);
        // việc con: người ngoài không tạo được; chủ trì cha tạo được và kế thừa dự án
        assert_eq!(svc.create(&stranger, NewTask { title: "con".into(), assignee_id: 2, parent_id: Some(id), ..Default::default() }).await.unwrap_err().0, 403);
        let child = svc.create(&assignee, NewTask { title: "con".into(), assignee_id: 3, parent_id: Some(id), ..Default::default() }).await.unwrap();
        let c = svc.get(child).await.unwrap().unwrap();
        assert!(svc.can_view(&assignee, &c).await && svc.can_manage(&assignee, &c).await, "chủ trì cha quản lý việc con");
    }

    #[tokio::test]
    async fn project_rules_and_manager_chain() {
        let db = mem().await;
        sqlx::query("INSERT INTO task_projects (id, department_id, owner_id, created_by, visibility, status) VALUES (1, 10, 1, 1, 'department', 'active'), (2, 10, 1, 1, 'members', 'closed')").execute(&db).await.unwrap();
        let svc = TaskService::new(db);
        let boss = user(1, &[PERM_CREATE], false);
        // dự án đóng
        assert_eq!(svc.create(&boss, NewTask { title: "x".into(), assignee_id: 2, project_id: Some(2), ..Default::default() }).await.unwrap_err().0, 400);
        // người cùng phòng thấy dự án 'department'; người phòng khác thì không
        let colleague = user(5, &[], false);
        let outsider = User { department_id: Some(20), ..user(6, &[], false) };
        assert_eq!(svc.create(&outsider, NewTask { title: "x".into(), assignee_id: 2, project_id: Some(1), ..Default::default() }).await.unwrap_err().0, 403);
        let id = svc.create(&colleague, NewTask { title: "việc dự án".into(), assignee_id: 2, project_id: Some(1), ..Default::default() }).await.unwrap();
        let t = svc.get(id).await.unwrap().unwrap();
        // quản lý trực tiếp của người chủ trì (users.manager_id) xem được
        assert!(svc.can_view(&boss, &t).await);
        assert!(!svc.can_manage(&outsider, &t).await);
        assert!(svc.can_manage(&boss, &t).await, "owner dự án quản lý việc của dự án");
    }
}
