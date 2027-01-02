//! goals — module MỤC TIÊU (OKR), port từ Node `server/modules/goals/service.js` (dialect SQLite).
//!
//! Đã port (lõi, có test): khoảng ngày + tên kỳ, tiến độ KR (số/%/có-không/tự động theo việc),
//! tiến độ mục tiêu (bình quân gia quyền KR + mục tiêu con), lan tiến độ lên mục tiêu cha, hạn check-in,
//! kiểm quyền 2 lớp (theo cấp + per-object: xem/sửa/check-in/đánh giá), kiểm cây (cha hợp lệ, không vòng).
//! Routes HTTP lõi + nhật ký, thông báo, sự kiện A3 (`goal.created|updated|deleted`).
//! Phần ext (khóa kỳ, chia sẻ, đánh giá, bảng điểm, Excel, liên kết việc) ở `goals/ext.rs`.
//! Nhắc check-in định kỳ vẫn do Node phục vụ (chung CSDL).

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
mod copy;
mod ext;
mod metrics; // dòng 594: bộ chỉ số, nhóm chỉ số, KR theo công thức
pub use ext::{GoalCheckinEntity, GoalEntity};

use crate::meetings::{add_days, now_str, today_str};
use platform_core::{PgPool, User};
use sqlx::Row;
use std::collections::HashSet;

pub const PERM_MANAGE: &str = "goals.manage";

pub fn level_rank(l: &str) -> Option<i32> {
    match l {
        "org" => Some(0),
        "dept" => Some(1),
        "personal" => Some(2),
        _ => None,
    }
}
fn level_name(l: &str) -> &'static str {
    match l {
        "org" => "cấp ban",
        "dept" => "cấp phòng",
        _ => "cá nhân",
    }
}
pub fn freq_days(f: &str) -> i64 {
    match f {
        "weekly" => 7,
        "biweekly" => 14,
        "monthly" => 30,
        "none" => 0,
        _ => 7,
    }
}

fn last_day(y: i32, m: u32) -> u32 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => {
            if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 {
                29
            } else {
                28
            }
        }
    }
}

/// Khoảng ngày + tên mặc định của kỳ. Lỗi = thông điệp 400.
pub fn period_range(kind: &str, year: i32, quarter: Option<u32>, month: Option<u32>) -> Result<(String, String, String), String> {
    if !(2000..=2100).contains(&year) {
        return Err("Năm không hợp lệ".into());
    }
    match kind {
        "year" => Ok((format!("{year}-01-01"), format!("{year}-12-31"), format!("Năm {year}"))),
        "quarter" => {
            let q = quarter.filter(|q| (1..=4).contains(q)).ok_or("Quý phải từ 1 đến 4")?;
            let m1 = (q - 1) * 3 + 1;
            let m3 = m1 + 2;
            let roman = ["", "I", "II", "III", "IV"][q as usize];
            Ok((
                format!("{year}-{m1:02}-01"),
                format!("{year}-{m3:02}-{:02}", last_day(year, m3)),
                format!("Quý {roman}/{year}"),
            ))
        }
        "month" => {
            let m = month.filter(|m| (1..=12).contains(m)).ok_or("Tháng phải từ 1 đến 12")?;
            Ok((
                format!("{year}-{m:02}-01"),
                format!("{year}-{m:02}-{:02}", last_day(year, m)),
                format!("Tháng {m:02}/{year}"),
            ))
        }
        _ => Err("Loại kỳ không hợp lệ".into()),
    }
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

/// Tiến độ KR không tự động (số / % / có-không).
pub fn kr_value_progress(kind: &str, start: f64, target: f64, current: f64) -> f64 {
    if kind == "boolean" {
        return if current >= 1.0 { 100.0 } else { 0.0 };
    }
    if target == start {
        return if current >= target { 100.0 } else { 0.0 };
    }
    round1((((current - start) / (target - start)) * 100.0).clamp(0.0, 100.0))
}

/// Bình quân gia quyền (progress, weight); tổng trọng số 0 ⇒ bình quân thường.
pub fn weighted_progress(items: &[(f64, f64)]) -> f64 {
    if items.is_empty() {
        return 0.0;
    }
    let sw: f64 = items.iter().map(|(_, w)| w.max(0.0)).sum();
    if sw == 0.0 {
        return round1(items.iter().map(|(p, _)| p).sum::<f64>() / items.len() as f64);
    }
    round1(items.iter().map(|(p, w)| p * w.max(0.0)).sum::<f64>() / sw)
}

/// Hạn check-in kế tiếp (YYYY-MM-DD) hoặc None nếu không nhắc / không còn hoạt động.
pub fn next_checkin_due(freq: &str, status: &str, last_checkin_at: Option<&str>, created_at: Option<&str>) -> Option<String> {
    let n = freq_days(freq);
    if n == 0 || status != "active" {
        return None;
    }
    let base = last_checkin_at.or(created_at).map(|s| s.chars().take(10).collect::<String>()).unwrap_or_else(today_str);
    Some(add_days(&base, n))
}

#[derive(Clone, sqlx::FromRow)]
pub struct Goal {
    pub id: i64,
    pub period_id: i64,
    pub parent_id: Option<i64>,
    pub level: String,
    pub department_id: Option<i64>,
    pub owner_id: i64,
    pub title: String,
    pub progress_mode: String,
    pub progress: f64,
    pub status: String,
    pub visibility: String,
    pub created_by: Option<i64>,
}
/// Lời lỗi dùng chung cho "mục tiêu cha không tồn tại" VÀ "không được xem mục tiêu cha" (không phân biệt được).
const PARENT_NOT_FOUND: &str = "Không tìm thấy mục tiêu cha";
/// Tiêu đề thay thế của mục tiêu con mà người xem không có quyền xem (mục rút gọn trong chi tiết mục tiêu cha).
const HIDDEN_CHILD_TITLE: &str = "Mục tiêu (không có quyền xem)";
const GOAL_SELECT: &str = "SELECT id, period_id, parent_id, level, department_id, owner_id, title, progress_mode, \
     progress, status, visibility, created_by FROM gl_goals";

#[derive(Clone)]
pub struct GoalService {
    db: PgPool,
}

impl GoalService {
    pub fn new(db: PgPool) -> Self {
        Self { db }
    }
    /// Cho các thực thể per-object thuộc mục tiêu (vd `goal_checkin`) đọc thẳng cơ sở dữ liệu.
    pub fn db(&self) -> &PgPool {
        &self.db
    }

    pub async fn get(&self, id: i64) -> Result<Option<Goal>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!("{GOAL_SELECT} WHERE id = ? AND deleted_at IS NULL")))
            .bind(id)
            .fetch_optional(&self.db)
            .await
    }

    pub async fn is_director(&self, u: &User) -> bool {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.code = 'director'",
        )
        .bind(u.id)
        .fetch_one(&self.db)
        .await
        .unwrap_or(0)
            > 0
    }
    fn can_manage(&self, u: &User) -> bool {
        u.can(PERM_MANAGE)
    }
    pub(crate) async fn dept_of(&self, uid: i64) -> Option<i64> {
        sqlx::query_scalar("SELECT department_id FROM users WHERE id = ?").bind(uid).fetch_optional(&self.db).await.ok().flatten().flatten()
    }
    /// `rbac.manages(user, owner)`: phòng của owner thuộc phạm vi quản lý, hoặc owner là cấp dưới trực tiếp.
    async fn manages(&self, u: &User, owner: i64) -> bool {
        if u.is_admin || u.direct_report_ids.contains(&owner) {
            return true;
        }
        match self.dept_of(owner).await {
            Some(d) => u.managed_dept_ids.contains(&d),
            None => false,
        }
    }

    /// Tầng 1: quyền tạo mục tiêu theo cấp.
    pub async fn can_create(&self, u: &User, level: &str, department_id: Option<i64>, owner_id: i64) -> bool {
        if self.can_manage(u) {
            return true;
        }
        match level {
            "org" => self.is_director(u).await,
            "dept" => self.is_director(u).await || department_id.map_or(false, |d| u.managed_dept_ids.contains(&d)),
            "personal" => owner_id == u.id || self.manages(u, owner_id).await,
            _ => false,
        }
    }
    /// Tầng 2 (per-object): sửa nội dung / KR / xóa.
    pub async fn can_edit(&self, u: &User, g: &Goal) -> bool {
        if self.can_manage(u) || g.owner_id == u.id || g.created_by == Some(u.id) {
            return true;
        }
        match g.level.as_str() {
            "org" => self.is_director(u).await,
            "dept" => self.is_director(u).await || g.department_id.map_or(false, |d| u.managed_dept_ids.contains(&d)),
            _ => self.manages(u, g.owner_id).await,
        }
    }
    pub async fn is_kr_owner(&self, u: &User, goal_id: i64) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM gl_key_results WHERE goal_id = ? AND owner_id = ? AND deleted_at IS NULL")
            .bind(goal_id)
            .bind(u.id)
            .fetch_one(&self.db)
            .await
            .unwrap_or(0)
            > 0
    }
    pub async fn can_checkin(&self, u: &User, g: &Goal) -> bool {
        self.can_edit(u, g).await || self.is_kr_owner(u, g.id).await
    }
    async fn is_viewer(&self, u: &User, goal_id: i64) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM gl_goal_viewers WHERE goal_id = ? AND user_id = ?")
            .bind(goal_id)
            .bind(u.id)
            .fetch_one(&self.db)
            .await
            .unwrap_or(0)
            > 0
    }
    /// Quyền xem theo phạm vi: public / dept / private.
    pub async fn can_view(&self, u: &User, g: &Goal) -> bool {
        if g.visibility == "public" || g.visibility.is_empty() {
            return true;
        }
        if self.can_checkin(u, g).await || self.is_director(u).await {
            return true;
        }
        if g.department_id.map_or(false, |d| u.managed_dept_ids.contains(&d)) || self.manages(u, g.owner_id).await {
            return true;
        }
        if self.is_viewer(u, g.id).await {
            return true;
        }
        if g.visibility == "dept" {
            let dept = match g.department_id {
                Some(d) => Some(d),
                None => self.dept_of(g.owner_id).await,
            };
            return dept.is_some() && u.department_id == dept;
        }
        false
    }
    /// Lãnh đạo đánh giá: không tự đánh giá mục tiêu mình phụ trách.
    pub async fn can_review(&self, u: &User, g: &Goal) -> bool {
        if g.owner_id == u.id {
            return false;
        }
        if self.can_manage(u) || self.is_director(u).await {
            return true;
        }
        match g.level.as_str() {
            "org" => false,
            "dept" => g.department_id.map_or(false, |d| u.managed_dept_ids.contains(&d)),
            _ => self.manages(u, g.owner_id).await,
        }
    }

    pub async fn descendant_ids(&self, goal_id: i64) -> Result<HashSet<i64>, sqlx::Error> {
        let mut out: HashSet<i64> = HashSet::new();
        let mut frontier = vec![goal_id];
        while !frontier.is_empty() {
            let mut qb = sqlx::QueryBuilder::<sqlx::Sqlite>::new("SELECT id FROM gl_goals WHERE deleted_at IS NULL AND parent_id IN (");
            let mut sep = qb.separated(", ");
            for f in &frontier {
                sep.push_bind(*f);
            }
            qb.push(")");
            let rows: Vec<(i64,)> = qb.build_query_as().fetch_all(&self.db).await?;
            frontier = rows.into_iter().map(|r| r.0).filter(|id| *id != goal_id && out.insert(*id)).collect();
        }
        Ok(out)
    }

    /// Kiểm mục tiêu cha hợp lệ. Lỗi: (mã HTTP, thông điệp).
    ///
    /// `viewer = Some(người gọi)` khi `parent_id` do người gọi CHỌN (tạo, đổi cha, nhập Excel): mục tiêu cha
    /// mà người gọi không được xem bị từ chối đúng như "không tồn tại" (cùng mã 404, cùng lời) — không cho
    /// căn chỉnh vào mục tiêu của người khác mà mình không thấy, và không thành máy dò tồn tại/đã hủy.
    /// `viewer = None` chỉ dùng khi kiểm lại mục tiêu cha ĐANG CÓ (giữ nguyên `parent_id`, đổi cấp).
    pub async fn check_parent(&self, viewer: Option<&User>, level: &str, parent_id: Option<i64>, self_id: Option<i64>) -> Result<(), (u16, String)> {
        let Some(pid) = parent_id else { return Ok(()) };
        let db_err = |_: sqlx::Error| (500u16, "lỗi truy vấn".to_string());
        let p = self.get(pid).await.map_err(db_err)?.ok_or((404, PARENT_NOT_FOUND.to_string()))?;
        if let Some(u) = viewer {
            if !self.can_view(u, &p).await {
                return Err((404, PARENT_NOT_FOUND.to_string()));
            }
        }
        if let Some(sid) = self_id {
            if p.id == sid || self.descendant_ids(sid).await.map_err(db_err)?.contains(&p.id) {
                return Err((400, "Không thể căn chỉnh vào chính mục tiêu này hoặc mục tiêu con của nó".into()));
            }
        }
        if level_rank(&p.level).unwrap_or(2) > level_rank(level).unwrap_or(2) {
            return Err((400, format!("Mục tiêu {} không thể căn chỉnh vào mục tiêu {}", level_name(level), level_name(&p.level))));
        }
        if p.status == "cancelled" {
            return Err((400, "Mục tiêu cha đã bị hủy".into()));
        }
        Ok(())
    }

    async fn tasks_ready(&self) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='tasks'")
            .fetch_one(&self.db)
            .await
            .unwrap_or(0)
            > 0
    }
    pub async fn kr_progress(&self, kr_id: i64) -> Result<Option<f64>, sqlx::Error> {
        let Some(r) = sqlx::query("SELECT kind, start_value, target_value, current_value, auto_tasks FROM gl_key_results WHERE id = ? AND deleted_at IS NULL")
            .bind(kr_id)
            .fetch_optional(&self.db)
            .await?
        else {
            return Ok(None);
        };
        if r.get::<i64, _>("auto_tasks") != 0 {
            if !self.tasks_ready().await {
                return Ok(Some(0.0));
            }
            let (total, done): (i64, i64) = sqlx::query_as(
                "SELECT COUNT(*), COALESCE(SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END), 0) FROM gl_kr_tasks k \
                 JOIN tasks t ON t.id = k.task_id WHERE k.kr_id = ? AND t.deleted_at IS NULL AND t.status <> 'cancelled'",
            )
            .bind(kr_id)
            .fetch_one(&self.db)
            .await?;
            return Ok(Some(if total > 0 { round1(done as f64 / total as f64 * 100.0) } else { 0.0 }));
        }
        Ok(Some(kr_value_progress(
            &r.get::<String, _>("kind"),
            r.get::<f64, _>("start_value"),
            r.get::<f64, _>("target_value"),
            r.get::<f64, _>("current_value"),
        )))
    }

    pub async fn goal_progress(&self, g: &Goal) -> Result<f64, sqlx::Error> {
        let mut items: Vec<(f64, f64)> = Vec::new();
        if g.progress_mode != "children" {
            items.extend(
                sqlx::query_as::<_, (f64, f64)>("SELECT progress, weight FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL")
                    .bind(g.id)
                    .fetch_all(&self.db)
                    .await?,
            );
        }
        if g.progress_mode != "kr" {
            items.extend(
                sqlx::query_as::<_, (f64, f64)>(
                    "SELECT progress, weight FROM gl_goals WHERE parent_id = ? AND deleted_at IS NULL AND status <> 'cancelled'",
                )
                .bind(g.id)
                .fetch_all(&self.db)
                .await?,
            );
        }
        Ok(weighted_progress(&items))
    }

    /// Tính lại một mục tiêu rồi lan lên các mục tiêu cha (chống vòng).
    pub async fn recalc_goal(&self, goal_id: i64) -> Result<(), sqlx::Error> {
        // Dòng 594: một con số đổi thì mọi KR công thức dựa vào nó phải đổi TRƯỚC khi tính tiến độ
        // mục tiêu. Đặt ở đây chứ không ở từng chỗ gọi, để không lối vào nào quên — y như cách
        // `fan_out` nằm trong `start_visit` bên Quy trình.
        metrics::recalc_formula_krs(self, goal_id).await?;
        let mut seen: HashSet<i64> = HashSet::new();
        let mut cur = Some(goal_id);
        while let Some(id) = cur {
            if !seen.insert(id) {
                break;
            }
            let Some(g) = self.get(id).await? else { break };
            let p = self.goal_progress(&g).await?;
            if (p - g.progress).abs() > f64::EPSILON {
                sqlx::query("UPDATE gl_goals SET progress = ?, updated_at = ? WHERE id = ?").bind(p).bind(now_str()).bind(g.id).execute(&self.db).await?;
            }
            cur = g.parent_id;
        }
        Ok(())
    }

    /// Lấy lại số cho một KR có nguồn là Bảng dữ liệu. Không trả lỗi ra ngoài: ghi lý do vào
    /// `src_error` để màn hình mục tiêu nói rõ vì sao số đứng im, thay vì im lặng hiển thị số cũ.
    pub async fn refresh_src_kr(&self, kr_id: i64) {
        let Ok(Some(r)) = sqlx::query("SELECT src_table_id, src_field, src_user_id FROM gl_key_results WHERE id = ? AND deleted_at IS NULL")
            .bind(kr_id)
            .fetch_optional(&self.db)
            .await
        else {
            return;
        };
        let (Some(tid), Some(field), Some(uid)) = (
            r.get::<Option<i64>, _>("src_table_id"),
            r.get::<Option<String>, _>("src_field"),
            r.get::<Option<i64>, _>("src_user_id"),
        ) else {
            return;
        };
        let ket = match platform_core::rbac::load_user(&self.db, uid).await {
            Ok(Some(nguoi)) => crate::tables_http::aggregate_for(&self.db, &nguoi, tid, &field).await,
            _ => Err("Người được chỉ định lấy số không còn hoạt động".to_string()),
        };
        let now = now_str();
        match ket {
            Ok(v) => {
                let _ = sqlx::query("UPDATE gl_key_results SET current_value = ?, src_error = NULL, src_at = ?, updated_at = ? WHERE id = ?")
                    .bind(v).bind(&now).bind(&now).bind(kr_id)
                    .execute(&self.db)
                    .await;
            }
            Err(m) => {
                let _ = sqlx::query("UPDATE gl_key_results SET src_error = ?, src_at = ? WHERE id = ?")
                    .bind(m).bind(&now).bind(kr_id)
                    .execute(&self.db)
                    .await;
            }
        }
        let _ = self.recalc_kr(kr_id).await;
    }

    /// Lấy lại số cho mọi KR của một mục tiêu có nguồn là Bảng dữ liệu.
    pub async fn refresh_src_goal(&self, goal_id: i64) {
        let ids: Vec<i64> = sqlx::query_scalar("SELECT id FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL AND src_table_id IS NOT NULL")
            .bind(goal_id)
            .fetch_all(&self.db)
            .await
            .unwrap_or_default();
        for id in ids {
            self.refresh_src_kr(id).await;
        }
    }

    /// Tính lại một KR (giá trị hoặc việc liên kết) rồi lan lên mục tiêu.
    pub async fn recalc_kr(&self, kr_id: i64) -> Result<Option<f64>, sqlx::Error> {
        let Some(p) = self.kr_progress(kr_id).await? else { return Ok(None) };
        let (goal_id, auto): (i64, i64) = sqlx::query_as("SELECT goal_id, auto_tasks FROM gl_key_results WHERE id = ?").bind(kr_id).fetch_one(&self.db).await?;
        if auto != 0 {
            sqlx::query("UPDATE gl_key_results SET progress = ?, current_value = ?, updated_at = ? WHERE id = ?")
                .bind(p)
                .bind(p)
                .bind(now_str())
                .bind(kr_id)
                .execute(&self.db)
                .await?;
        } else {
            sqlx::query("UPDATE gl_key_results SET progress = ?, updated_at = ? WHERE id = ?").bind(p).bind(now_str()).bind(kr_id).execute(&self.db).await?;
        }
        self.recalc_goal(goal_id).await?;
        Ok(Some(p))
    }
}

/// Khai báo quyền `goals.manage`. KHÔNG tự gán cho vai trò nào (khớp `roleDefaults` Node đang để trống:
/// lãnh đạo Ban đã có quyền riêng theo vai trò `director`; ai quản trị phân hệ do quản trị viên gán). Idempotent.
pub async fn seed_perms(db: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'goals', 'Quản lý toàn bộ mục tiêu/kỳ OKR')")
        .bind(PERM_MANAGE)
        .execute(db)
        .await?;
    Ok(())
}

// ── HTTP: kỳ mục tiêu + meta (đợt 1 của routes) ─────────────────────────────────────────────
use crate::auth::AuthUser;
use crate::meetings::{bad, db_err, forbidden, guard_csrf, into_resp, not_found, ok, Out};
use crate::AppState;
use axum::extract::{FromRef, Path, State};
use axum::http::HeaderMap;
use axum::routing::{delete, get, post, put};
use axum::{Extension, Json, Router};
use serde_json::{json, Value};

#[derive(sqlx::FromRow, serde::Serialize)]
struct PeriodRow {
    id: i64,
    name: String,
    kind: String,
    year: i64,
    quarter: Option<i64>,
    month: Option<i64>,
    start_date: String,
    end_date: String,
    status: String,
    note: Option<String>,
    // Node trả `SELECT p.*` ⇒ kèm đủ các cột hạ tầng/khóa cây (giữ nguyên để khớp body).
    tree_locked: Option<i64>,
    locked_by: Option<i64>,
    locked_at: Option<String>,
    created_by: Option<i64>,
    created_at: Option<String>,
    updated_at: Option<String>,
    deleted_at: Option<String>,
    goal_count: i64,
}
const PERIOD_SQL: &str = "SELECT p.*, \
    (SELECT COUNT(*) FROM gl_goals g WHERE g.period_id = p.id AND g.deleted_at IS NULL) AS goal_count \
    FROM gl_periods p WHERE p.deleted_at IS NULL ORDER BY p.start_date DESC, p.kind";

impl GoalService {
    pub async fn periods(&self) -> Result<Vec<PeriodRow>, sqlx::Error> {
        sqlx::query_as(PERIOD_SQL).fetch_all(&self.db).await
    }
    /// Kỳ hiện tại: kỳ đang mở bao hôm nay (ưu tiên quý > năm > tháng), không thì kỳ mở mới nhất, không thì kỳ mới nhất.
    pub async fn current_period_id(&self) -> Result<Option<i64>, sqlx::Error> {
        let td = today_str();
        let open: Vec<(i64, String, String, String)> = sqlx::query_as(
            "SELECT id, kind, start_date, end_date FROM gl_periods WHERE deleted_at IS NULL AND status = 'open' ORDER BY start_date DESC",
        )
        .fetch_all(&self.db)
        .await?;
        let pref = |k: &str| match k {
            "quarter" => 0,
            "year" => 1,
            "month" => 2,
            _ => 9,
        };
        let mut cur: Vec<&(i64, String, String, String)> = open.iter().filter(|p| p.2 <= td && p.3 >= td).collect();
        cur.sort_by_key(|p| pref(&p.1));
        if let Some(p) = cur.first() {
            return Ok(Some(p.0));
        }
        if let Some(p) = open.first() {
            return Ok(Some(p.0));
        }
        sqlx::query_scalar("SELECT id FROM gl_periods WHERE deleted_at IS NULL ORDER BY start_date DESC LIMIT 1").fetch_optional(&self.db).await
    }
    async fn can_manage_periods(&self, u: &User) -> bool {
        self.can_manage(u) || self.is_director(u).await
    }
}

type Svc = Extension<GoalService>;

impl GoalService {
    /// Nhật ký thao tác (khớp `audit.log` Node). Lỗi ghi nhật ký không làm hỏng request.
    async fn audit(&self, uid: i64, action: &str, entity: &str, id: i64, summary: String) {
        if let Err(e) = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(uid).bind(action).bind(entity).bind(id).bind(summary).bind(now_str()).execute(&self.db).await
        {
            tracing::warn!("goals: ghi nhật ký lỗi: {e}");
        }
    }
    /// Thông báo trong ứng dụng (khớp `notify.send` Node): bỏ người thực hiện, bỏ trùng.
    async fn notify(&self, ids: &[i64], kind: &str, title: String, body: Option<String>, goal_id: i64, actor: i64) {
        let uniq: HashSet<i64> = ids.iter().copied().filter(|x| *x > 0 && *x != actor).collect();
        for to in uniq {
            if let Err(e) = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, 'goal', ?, ?, 0, ?, 0)")
                .bind(to).bind(kind).bind(&title).bind(&body).bind(format!("/goals/{goal_id}")).bind(goal_id).bind(actor).bind(now_str()).execute(&self.db).await
            {
                tracing::warn!("goals: ghi thông báo lỗi: {e}");
            }
        }
    }
    async fn name_of(&self, uid: i64) -> String {
        sqlx::query_scalar("SELECT full_name FROM users WHERE id = ?").bind(uid).fetch_optional(&self.db).await.ok().flatten().unwrap_or_default()
    }
    async fn watchers(&self, goal_id: i64) -> Vec<i64> {
        sqlx::query_scalar(
            "SELECT owner_id FROM gl_goals WHERE id = ?1 UNION SELECT created_by FROM gl_goals WHERE id = ?1 AND created_by IS NOT NULL \
             UNION SELECT owner_id FROM gl_key_results WHERE goal_id = ?1 AND deleted_at IS NULL AND owner_id IS NOT NULL",
        )
        .bind(goal_id)
        .fetch_all(&self.db)
        .await
        .unwrap_or_default()
    }
}

/// Phát sự kiện sang Node: payload tối thiểu (không kèm tiêu đề — mục tiêu có thể ở phạm vi hạn chế).
fn emit(st: &AppState, name: &str, goal_id: i64, actor: i64) {
    st.events.emit(name, json!({ "id": goal_id, "type": "goal", "actor_id": actor }));
}

async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let periods = svc.periods().await.map_err(|e| into_resp(db_err(e)))?;
    let cur = svc.current_period_id().await.map_err(|e| into_resp(db_err(e)))?;
    let dir = svc.is_director(&u).await;
    let create_dept: Value = if svc.can_manage(&u) || dir { json!("all") } else { json!(u.managed_dept_ids) };
    ok(json!({
        "periods": periods, "current_period_id": cur,
        "perms": { "manage": svc.can_manage(&u), "manage_periods": svc.can_manage_periods(&u).await, "is_director": dir,
                   "create_org": svc.can_create(&u, "org", None, u.id).await, "create_dept_ids": create_dept },
        "levels": {"org":"Cấp Ban","dept":"Cấp phòng","personal":"Cá nhân"},
        "kinds": {"number":"Số lượng","percent":"Phần trăm","boolean":"Hoàn thành có/không","money":"Số tiền","formula":"Tính theo công thức"},
        "metric_kinds": metrics::KINDS.iter().map(|(k, v)| json!({"key": k, "label": v})).collect::<Vec<_>>(),
        "metric_directions": metrics::DIRECTIONS.iter().map(|(k, v)| json!({"key": k, "label": v})).collect::<Vec<_>>(),
        "confidence": {"on_track":"Đúng hướng","at_risk":"Có rủi ro","off_track":"Chệch hướng"},
        "freq": {"weekly":"Hằng tuần","biweekly":"Hai tuần một lần","monthly":"Hằng tháng","none":"Không nhắc"},
        "statuses": {"active":"Đang thực hiện","done":"Đã hoàn thành","cancelled":"Đã hủy"},
        "progress_modes": {"auto":"Theo KR và mục tiêu con","kr":"Chỉ theo KR","children":"Chỉ theo mục tiêu con"},
    }))
}

async fn periods_list(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(tidy(json!(svc.periods().await.map_err(|e| into_resp(db_err(e)))?)))
}

fn period_payload(b: &Value, base: Option<&PeriodRow>) -> Result<(String, i64, Option<i64>, Option<i64>, String, String, String, Option<String>), String> {
    let s = |k: &str| b.get(k).and_then(|v| v.as_str()).map(|x| x.trim().to_string()).filter(|x| !x.is_empty());
    let n = |k: &str| b.get(k).and_then(|v| v.as_i64());
    let kind = s("kind").or(base.map(|p| p.kind.clone())).ok_or("Loại kỳ là bắt buộc")?;
    let year = n("year").or(base.map(|p| p.year)).ok_or("Năm là bắt buộc")?;
    let quarter = n("quarter").or(base.and_then(|p| p.quarter));
    let month = n("month").or(base.and_then(|p| p.month));
    let (rs, re, rn) = period_range(&kind, year as i32, quarter.map(|x| x as u32), month.map(|x| x as u32))?;
    let start = s("start_date").unwrap_or(rs);
    let end = s("end_date").unwrap_or(re);
    if end < start {
        return Err("Ngày kết thúc phải sau ngày bắt đầu".into());
    }
    let name = s("name").unwrap_or(rn);
    let note = s("note");
    Ok((kind.clone(), year, if kind == "quarter" { quarter } else { None }, if kind == "month" { month } else { None }, name, start, end, note))
}

async fn require_period_admin(svc: &GoalService, u: &User) -> Result<(), axum::response::Response> {
    if svc.can_manage_periods(u).await {
        Ok(())
    } else {
        Err(into_resp(forbidden("Chỉ lãnh đạo Ban hoặc người quản trị phân hệ Mục tiêu được quản lý kỳ mục tiêu")))
    }
}

async fn period_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    require_period_admin(&svc, &u).await?;
    let (kind, year, quarter, month, name, start, end, note) = period_payload(&b, None).map_err(|m| into_resp(bad(m)))?;
    let dup: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_periods WHERE deleted_at IS NULL AND kind = ? AND start_date = ? AND end_date = ?")
        .bind(&kind).bind(&start).bind(&end).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if dup > 0 {
        return Err(into_resp(bad(format!("Kỳ \"{name}\" đã có"))));
    }
    let now = now_str();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO gl_periods (name, kind, year, quarter, month, start_date, end_date, status, note, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?) RETURNING id",
    )
    .bind(&name).bind(&kind).bind(year).bind(quarter).bind(month).bind(&start).bind(&end).bind(&note).bind(u.id).bind(&now).bind(&now)
    .fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    svc.audit(u.id, "goal_period.create", "goal_period", id, format!("Tạo kỳ mục tiêu {name}")).await;
    ok(json!({ "id": id }))
}

async fn load_period(svc: &GoalService, pid: i64) -> Result<PeriodRow, axum::response::Response> {
    svc.periods().await.map_err(|e| into_resp(db_err(e)))?.into_iter().find(|p| p.id == pid).ok_or_else(|| into_resp(not_found("Không tìm thấy kỳ mục tiêu")))
}

async fn period_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    require_period_admin(&svc, &u).await?;
    let p = load_period(&svc, pid).await?;
    let (kind, year, quarter, month, name, start, end, note) = period_payload(&b, Some(&p)).map_err(|m| into_resp(bad(m)))?;
    sqlx::query("UPDATE gl_periods SET kind=?, year=?, quarter=?, month=?, name=?, start_date=?, end_date=?, note=?, updated_at=? WHERE id=?")
        .bind(kind).bind(year).bind(quarter).bind(month).bind(&name).bind(start).bind(end).bind(note).bind(now_str()).bind(pid)
        .execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    svc.audit(u.id, "goal_period.update", "goal_period", pid, format!("Sửa kỳ mục tiêu {name}")).await;
    ok(json!({ "ok": true }))
}

async fn period_status(Extension(svc): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    require_period_admin(&svc, &u).await?;
    let p = load_period(&svc, pid).await?;
    let st = b.get("status").and_then(|v| v.as_str()).unwrap_or("");
    if st != "open" && st != "closed" {
        return Err(into_resp(bad("Trạng thái không hợp lệ")));
    }
    sqlx::query("UPDATE gl_periods SET status = ?, updated_at = ? WHERE id = ?").bind(st).bind(now_str()).bind(pid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let verb = if st == "closed" { "Đóng" } else { "Mở lại" };
    svc.audit(u.id, &format!("goal_period.{st}"), "goal_period", pid, format!("{verb} kỳ mục tiêu {}", p.name)).await;
    ok(json!({ "ok": true }))
}

async fn period_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(pid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    require_period_admin(&svc, &u).await?;
    let p = load_period(&svc, pid).await?;
    if p.goal_count > 0 {
        return Err(into_resp(bad(format!("Kỳ còn {} mục tiêu. Hãy đóng kỳ thay vì xóa.", p.goal_count))));
    }
    sqlx::query("UPDATE gl_periods SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(pid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    svc.audit(u.id, "goal_period.delete", "goal_period", pid, format!("Xóa kỳ mục tiêu {}", p.name)).await;
    ok(json!({ "ok": true }))
}

/// Hàng SQLite → JSON (INTEGER/REAL/TEXT/NULL), giữ tên cột như Node.
pub(crate) fn row_json(r: &sqlx::sqlite::SqliteRow) -> Value {
    use sqlx::{Column, TypeInfo, ValueRef};
    let mut m = serde_json::Map::new();
    for (i, c) in r.columns().iter().enumerate() {
        let raw = r.try_get_raw(i).ok();
        let v = match raw {
            Some(rv) if !rv.is_null() => match rv.type_info().name() {
                "INTEGER" | "BOOLEAN" => r.try_get::<i64, _>(i).map(|x| json!(x)).unwrap_or(Value::Null),
                "REAL" => r.try_get::<f64, _>(i).map(|x| json!(x)).unwrap_or(Value::Null),
                _ => r.try_get::<String, _>(i).map(|x| json!(x)).unwrap_or(Value::Null),
            },
            _ => Value::Null,
        };
        m.insert(c.name().to_string(), v);
    }
    Value::Object(m)
}

/// JS không phân biệt 1 và 1.0: đưa số thực nguyên về số nguyên trước khi trả JSON.
pub(crate) fn tidy(v: Value) -> Value {
    match v {
        Value::Number(n) => match n.as_f64() {
            Some(f) if n.is_f64() && f.fract() == 0.0 && f.abs() < 9e15 => json!(f as i64),
            _ => Value::Number(n),
        },
        Value::Array(a) => Value::Array(a.into_iter().map(tidy).collect()),
        Value::Object(m) => Value::Object(m.into_iter().map(|(k, v)| (k, tidy(v))).collect()),
        other => other,
    }
}

const GOAL_SQL: &str = "SELECT g.*, d.name AS department_name, u.full_name AS owner_name, p.name AS period_name, p.status AS period_status, \
    (SELECT COUNT(*) FROM gl_goals c WHERE c.parent_id = g.id AND c.deleted_at IS NULL) AS child_count \
    FROM gl_goals g JOIN gl_periods p ON p.id = g.period_id LEFT JOIN departments d ON d.id = g.department_id LEFT JOIN users u ON u.id = g.owner_id";

impl GoalService {
    async fn period_row(&self, id: i64) -> Result<Option<sqlx::sqlite::SqliteRow>, sqlx::Error> {
        sqlx::query("SELECT * FROM gl_periods WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&self.db).await
    }
    /// Khóa cây mục tiêu theo kỳ (cột `tree_locked` do ext Node thêm; chưa có cột ⇒ không khóa).
    async fn assert_unlocked(&self, period_id: i64) -> Result<(), (u16, String)> {
        let locked: Option<i64> = sqlx::query_scalar("SELECT tree_locked FROM gl_periods WHERE id = ?").bind(period_id).fetch_optional(&self.db).await.ok().flatten();
        if locked.unwrap_or(0) != 0 {
            let name: String = sqlx::query_scalar("SELECT name FROM gl_periods WHERE id = ?").bind(period_id).fetch_one(&self.db).await.unwrap_or_default();
            return Err((400, format!("Cây mục tiêu kỳ {name} đã khóa. Đề nghị lãnh đạo Ban hoặc người quản trị phân hệ mở khóa trước khi thay đổi mục tiêu, kết quả then chốt.")));
        }
        Ok(())
    }
    async fn period_started(&self, id: i64) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM gl_periods WHERE id = ? AND start_date <= ?").bind(id).bind(today_str()).fetch_one(&self.db).await.unwrap_or(0) > 0
    }
    async fn user_active(&self, uid: i64) -> bool {
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL").bind(uid).fetch_one(&self.db).await.unwrap_or(0) > 0
    }
}

#[derive(serde::Deserialize, Default)]
struct ListQ {
    period_id: Option<String>,
    owner_id: Option<i64>,
    department_id: Option<i64>,
    level: Option<String>,
    q: Option<String>,
}

async fn goals_list(Extension(svc): Svc, AuthUser(u): AuthUser, axum::extract::Query(p): axum::extract::Query<ListQ>) -> Out {
    let period_id: Option<i64> = match p.period_id.as_deref() {
        Some("all") => None,
        Some(s) if s.parse::<i64>().map_or(false, |x| x > 0) => s.parse().ok(),
        _ => svc.current_period_id().await.map_err(|e| into_resp(db_err(e)))?,
    };
    let mut qb = sqlx::QueryBuilder::<sqlx::Sqlite>::new(format!("{GOAL_SQL} WHERE g.deleted_at IS NULL AND p.deleted_at IS NULL"));
    match period_id {
        Some(id) => {
            qb.push(" AND g.period_id = ").push_bind(id);
        }
        None => {
            qb.push(" AND p.status = 'open'");
        }
    }
    if let Some(o) = p.owner_id {
        qb.push(" AND g.owner_id = ").push_bind(o);
    }
    if let Some(d) = p.department_id {
        qb.push(" AND g.department_id = ").push_bind(d);
    }
    if let Some(l) = p.level.as_deref().filter(|l| level_rank(l).is_some()) {
        qb.push(" AND g.level = ").push_bind(l.to_string());
    }
    if let Some(t) = p.q.as_deref().filter(|t| !t.is_empty()) {
        let like = format!("%{t}%");
        qb.push(" AND (g.title LIKE ").push_bind(like.clone()).push(" OR g.description LIKE ").push_bind(like).push(")");
    }
    qb.push(" ORDER BY CASE g.level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, g.sort_order, g.id");
    let rows = qb.build().fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let mut out: Vec<Value> = Vec::new();
    for r in &rows {
        let mut g = row_json(r);
        let goal: Goal = sqlx::query_as(sqlx::AssertSqlSafe(format!("{GOAL_SELECT} WHERE id = ?"))).bind(g["id"].as_i64().unwrap_or(0)).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
        if !svc.can_view(&u, &goal).await {
            continue;
        }
        let krs: Vec<Value> = sqlx::query("SELECT id, goal_id, title, kind, start_value, target_value, current_value, unit, weight, owner_id, auto_tasks, progress, confidence, due_date, last_checkin_at, sort_order, code, metric_id, formula FROM gl_key_results WHERE deleted_at IS NULL AND goal_id = ? ORDER BY sort_order, id")
            .bind(goal.id).fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?.iter().map(row_json).collect();
        let can_edit = svc.can_edit(&u, &goal).await;
        let period_open = g["period_status"] == "open";
        let krs: Vec<Value> = krs.into_iter().map(|mut k| {
            let mine = k["owner_id"].as_i64() == Some(u.id);
            k["can_update"] = json!(can_edit || mine);
            k
        }).collect();
        let due = next_checkin_due(&goal_str(&g, "checkin_freq", "weekly"), &goal.status, g["last_checkin_at"].as_str(), g["created_at"].as_str());
        g["can_edit"] = json!(can_edit);
        g["can_checkin"] = json!(svc.can_checkin(&u, &goal).await && (period_open || svc.can_manage(&u)));
        g["next_checkin"] = json!(due);
        let started = svc.period_started(goal.period_id).await;
        g["needs_checkin"] = json!(period_open && started && due.as_deref().map_or(false, |d| d <= today_str().as_str()));
        g["kr_count"] = json!(krs.len());
        g["mine"] = json!(goal.owner_id == u.id || krs.iter().any(|k| k["owner_id"].as_i64() == Some(u.id)));
        g["krs"] = json!(krs);
        out.push(g);
    }
    ok(tidy(json!({ "period_id": period_id, "rows": out })))
}
fn goal_str(g: &Value, k: &str, d: &str) -> String {
    g[k].as_str().unwrap_or(d).to_string()
}

async fn goal_create(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let s = |k: &str| b.get(k).and_then(|v| v.as_str()).map(|x| x.trim().to_string()).filter(|x| !x.is_empty());
    let n = |k: &str| b.get(k).and_then(|v| v.as_i64()).filter(|x| *x > 0);
    let title = s("title").ok_or_else(|| ext::invalid("title", "Tên mục tiêu là bắt buộc"))?;
    if title.chars().count() > 300 {
        return Err(into_resp(bad("Tên mục tiêu tối đa 300 ký tự")));
    }
    let level = s("level").filter(|l| level_rank(l).is_some()).ok_or_else(|| into_resp(bad("Cấp mục tiêu không hợp lệ")))?;
    let period_id = n("period_id").ok_or_else(|| into_resp(bad("Kỳ mục tiêu là bắt buộc")))?;
    let Some(period) = svc.period_row(period_id).await.map_err(|e| into_resp(db_err(e)))? else {
        return Err(into_resp(not_found("Không tìm thấy kỳ mục tiêu")));
    };
    if period.get::<String, _>("status") != "open" && !svc.can_manage(&u) {
        return Err(into_resp(bad("Kỳ mục tiêu đã đóng, không thể thêm mục tiêu")));
    }
    svc.assert_unlocked(period_id).await.map_err(|(_, m)| into_resp(bad(m)))?;
    let owner = n("owner_id").unwrap_or(u.id);
    if !svc.user_active(owner).await {
        return Err(into_resp(bad("Người phụ trách không hợp lệ")));
    }
    let dept: Option<i64> = match level.as_str() {
        "personal" => svc.dept_of(owner).await,
        "dept" => {
            let d = n("department_id").ok_or_else(|| into_resp(bad("Cần chọn phòng cho mục tiêu cấp phòng")))?;
            let ex: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL").bind(d).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
            if ex == 0 {
                return Err(into_resp(not_found("Không tìm thấy phòng")));
            }
            Some(d)
        }
        _ => None,
    };
    if !svc.can_create(&u, &level, dept, owner).await {
        let m = match level.as_str() {
            "org" => "Chỉ lãnh đạo Ban được tạo mục tiêu cấp Ban",
            "dept" => "Chỉ trưởng phòng (người phụ trách phòng) hoặc lãnh đạo Ban được tạo mục tiêu của phòng",
            _ => "Bạn chỉ được tạo mục tiêu cá nhân của mình hoặc của nhân sự do mình quản lý",
        };
        return Err(into_resp(forbidden(m)));
    }
    let parent = n("parent_id");
    svc.check_parent(Some(&u), &level, parent, None).await.map_err(|(c, m)| into_resp((axum::http::StatusCode::from_u16(c).unwrap(), m)))?;
    let pick = |k: &str, allowed: &[&str], d: &str| -> Result<String, axum::response::Response> {
        match s(k) {
            None => Ok(d.to_string()),
            Some(v) if allowed.contains(&v.as_str()) => Ok(v),
            Some(_) => Err(into_resp(bad(format!("Giá trị {k} không hợp lệ")))),
        }
    };
    let mode = pick("progress_mode", &["auto", "kr", "children"], "auto")?;
    let freq = pick("checkin_freq", &["weekly", "biweekly", "monthly", "none"], "weekly")?;
    let vis = pick("visibility", &["public", "dept", "private"], "public")?;
    let weight = b.get("weight").and_then(|v| v.as_f64()).unwrap_or(1.0);
    if !(0.0..=1000.0).contains(&weight) {
        return Err(into_resp(bad("Trọng số phải từ 0 đến 1000")));
    }
    let now = now_str();
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO gl_goals (period_id, parent_id, level, department_id, owner_id, title, description, weight, progress_mode, progress, status, visibility, \
         checkin_freq, sort_order, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(period_id).bind(parent).bind(&level).bind(dept).bind(owner).bind(&title).bind(s("description")).bind(weight).bind(&mode).bind(&vis).bind(&freq)
    .bind(b.get("sort_order").and_then(|v| v.as_i64()).unwrap_or(0)).bind(u.id).bind(&now).bind(&now)
    .fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if let Some(p) = parent {
        svc.recalc_goal(p).await.map_err(|e| into_resp(db_err(e)))?;
    }
    if owner != u.id {
        svc.notify(&[owner], "goal.assigned", format!("{} giao mục tiêu cho bạn: {title}", svc.name_of(u.id).await), Some(period.get::<String, _>("name")), id, u.id).await;
    }
    if let Some(p) = parent {
        if let Some(pg) = svc.get(p).await.map_err(|e| into_resp(db_err(e)))? {
            svc.notify(&[pg.owner_id], "goal.aligned", format!("Mục tiêu mới căn chỉnh vào \"{}\"", pg.title), Some(title.clone()), id, u.id).await;
        }
    }
    svc.audit(u.id, "goal.create", "goal", id, format!("Tạo mục tiêu {}: {title}", level_name(&level))).await;
    emit(&st, "goal.created", id, u.id);
    ok(json!({ "id": id }))
}

async fn goal_delete(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let g = svc.get(id).await.map_err(|e| into_resp(db_err(e)))?.ok_or_else(|| into_resp(not_found("Không tìm thấy mục tiêu")))?;
    if !svc.can_view(&u, &g).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem mục tiêu này")));
    }
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Bạn không có quyền xóa mục tiêu này")));
    }
    svc.assert_unlocked(g.period_id).await.map_err(|(_, m)| into_resp(bad(m)))?;
    let kids: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_goals WHERE parent_id = ? AND deleted_at IS NULL").bind(id).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if kids > 0 {
        return Err(into_resp(bad(format!("Mục tiêu còn {kids} mục tiêu con căn chỉnh vào. Hãy chuyển hoặc gỡ căn chỉnh các mục tiêu con trước."))));
    }
    let now = now_str();
    sqlx::query("UPDATE gl_goals SET deleted_at = ? WHERE id = ?").bind(&now).bind(id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("UPDATE gl_key_results SET deleted_at = ? WHERE goal_id = ? AND deleted_at IS NULL").bind(&now).bind(id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if let Some(p) = g.parent_id {
        svc.recalc_goal(p).await.map_err(|e| into_resp(db_err(e)))?;
    }
    svc.audit(u.id, "goal.delete", "goal", id, format!("Xóa mục tiêu: {}", g.title)).await;
    emit(&st, "goal.deleted", id, u.id);
    ok(json!({ "ok": true }))
}

// ── KR + check-in ────────────────────────────────────────────────────────────────────────────
#[derive(sqlx::FromRow, Clone)]
struct Kr {
    id: i64,
    goal_id: i64,
    title: String,
    kind: String,
    start_value: f64,
    target_value: f64,
    current_value: f64,
    owner_id: Option<i64>,
    auto_tasks: i64,
    src_table_id: Option<i64>,
    progress: f64,
    /// Mức tự tin RIÊNG của KR này (`on_track` / `at_risk` / `off_track`), `None` khi chưa đặt.
    confidence: Option<String>,
    /// Dòng 594: mã để công thức của KR khác gọi tới, chỉ số dùng chung, và công thức của chính nó.
    code: Option<String>,
    metric_id: Option<i64>,
    formula: Option<String>,
}
const KR_SELECT: &str = "SELECT id, goal_id, title, kind, start_value, target_value, current_value, owner_id, auto_tasks, src_table_id, progress, confidence, code, metric_id, formula FROM gl_key_results";

impl GoalService {
    async fn kr(&self, id: i64) -> Result<Option<Kr>, sqlx::Error> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!("{KR_SELECT} WHERE id = ? AND deleted_at IS NULL"))).bind(id).fetch_optional(&self.db).await
    }
    async fn load_kr(&self, u: &User, kid: i64) -> Result<(Kr, Goal), axum::response::Response> {
        let k = self.kr(kid).await.map_err(|e| into_resp(db_err(e)))?.ok_or_else(|| into_resp(not_found("Không tìm thấy kết quả then chốt")))?;
        let g = self.get(k.goal_id).await.map_err(|e| into_resp(db_err(e)))?;
        match g {
            Some(g) if self.can_view(u, &g).await => Ok((k, g)),
            _ => Err(into_resp(forbidden("Bạn không có quyền xem mục tiêu này"))),
        }
    }
    async fn load_goal(&self, u: &User, id: i64) -> Result<Goal, axum::response::Response> {
        let g = self.get(id).await.map_err(|e| into_resp(db_err(e)))?.ok_or_else(|| into_resp(not_found("Không tìm thấy mục tiêu")))?;
        if !self.can_view(u, &g).await {
            return Err(into_resp(forbidden("Bạn không có quyền xem mục tiêu này")));
        }
        Ok(g)
    }
}

/// Kiểu đo của một kết quả then chốt. `formula` (dòng 594) tính giá trị từ các KR khác cùng mục
/// tiêu; `money` là số tiền, tính tiến độ y như `number`.
pub(crate) const KR_KINDS: [&str; 5] = ["number", "percent", "boolean", "money", "formula"];

/// Chuẩn hóa giá trị KR theo kiểu chỉ số: (start, target, unit, current).
fn normalize_kr(b: &Value, kind: &str, base: Option<&Kr>) -> Result<(f64, f64, Option<String>, Option<f64>), String> {
    let f = |k: &str| b.get(k).and_then(|v| v.as_f64());
    if kind == "boolean" {
        let cur = f("current_value").map(|c| if c >= 1.0 { 1.0 } else { 0.0 });
        return Ok((0.0, 1.0, None, cur));
    }
    let start = f("start_value").or(base.map(|k| k.start_value)).unwrap_or(0.0);
    let target = f("target_value").or(base.map(|k| k.target_value)).or(if kind == "percent" { Some(100.0) } else { None }).ok_or("Giá trị đích là bắt buộc")?;
    if target == start {
        return Err("Giá trị đích phải khác giá trị đầu".into());
    }
    let unit = match b.get("unit").and_then(|v| v.as_str()) {
        Some(u) if !u.is_empty() => Some(u.to_string()),
        Some(_) => if kind == "percent" { Some("%".into()) } else { None },
        None => if base.is_none() && kind == "percent" { Some("%".into()) } else { None },
    };
    let cur = f("current_value").or(if base.is_none() { Some(start) } else { None });
    Ok((start, target, unit, cur))
}

/// Đọc cấu hình "lấy số từ Bảng dữ liệu" trong thân yêu cầu.
/// `Ok(None)` = không nhắc tới; `Ok(Some(None))` = yêu cầu gỡ nguồn; `Ok(Some(Some(..)))` = đặt nguồn.
#[allow(clippy::type_complexity)]
fn read_src(b: &Value) -> Result<Option<Option<(i64, String)>>, String> {
    if b.get("src_table_id").is_none() && b.get("src_field").is_none() {
        return Ok(None);
    }
    let tid = b.get("src_table_id").and_then(Value::as_i64);
    let field = b.get("src_field").and_then(Value::as_str).map(str::trim).unwrap_or("");
    // Gỡ nguồn: gửi src_table_id = null (hoặc 0).
    if tid.unwrap_or(0) <= 0 && field.is_empty() {
        return Ok(Some(None));
    }
    let Some(tid) = tid.filter(|x| *x > 0) else {
        return Err("Thiếu bảng dữ liệu để lấy số".into());
    };
    if field.is_empty() {
        return Err("Thiếu ô tổng hợp để lấy số (ví dụ: đếm dòng, hoặc tổng của một cột)".into());
    }
    let hop_le = field == "count"
        || field
            .split_once(':')
            .is_some_and(|(c, a)| c.strip_prefix('c').is_some_and(|x| x.parse::<i64>().is_ok()) && ["count", "sum", "avg", "min", "max"].contains(&a));
    if !hop_le {
        return Err("Ô tổng hợp phải là “count” hoặc dạng “c<mã cột>:<sum|avg|min|max|count>”".into());
    }
    Ok(Some(Some((tid, field.to_string()))))
}

async fn kr_create(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let g = svc.load_goal(&u, id).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Bạn không có quyền thêm kết quả then chốt cho mục tiêu này")));
    }
    svc.assert_unlocked(g.period_id).await.map_err(|(_, m)| into_resp(bad(m)))?;
    let title = b.get("title").and_then(|v| v.as_str()).map(str::trim).filter(|t| !t.is_empty()).ok_or_else(|| into_resp(bad("Tên kết quả then chốt là bắt buộc")))?.to_string();
    let auto = b.get("auto_tasks").and_then(|v| v.as_bool()).unwrap_or(false);
    let mut kind = b.get("kind").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let co_cs = b.get("metric_id").and_then(Value::as_i64).unwrap_or(0) > 0;
    if !KR_KINDS.contains(&kind.as_str()) && !auto && !(kind.is_empty() && co_cs) {
        return Err(into_resp(bad("Kiểu chỉ số không hợp lệ")));
    }
    let mut b2 = b.clone();
    if auto {
        kind = "percent".into();
        b2 = json!({"start_value":0,"target_value":100,"unit":"%","current_value":0});
    }
    let owner = b.get("owner_id").and_then(|v| v.as_i64()).filter(|x| *x > 0).unwrap_or(g.owner_id);
    if !svc.user_active(owner).await {
        return Err(into_resp(bad("Người phụ trách KR không hợp lệ")));
    }
    // Dòng 594: trỏ vào một chỉ số của bộ chỉ số dùng chung thì thừa hưởng kiểu và đơn vị của nó.
    let cs = metrics::read_metric_ref(&svc, &b).await?.flatten();
    if let Some(m) = &cs {
        if auto {
            return Err(into_resp(bad("Kết quả then chốt theo việc liên kết không gắn được chỉ số")));
        }
        if kind != "formula" {
            kind = metrics::st_of(m, "kind");
        }
        if b.get("unit").is_none() {
            b2["unit"] = m["unit"].clone();
        }
    }
    let ma = metrics::read_kr_code(&svc, id, None, &b, None).await?;
    let ct = b.get("formula").and_then(Value::as_str).map(str::trim).unwrap_or("").to_string();
    if kind == "formula" {
        if auto {
            return Err(into_resp(bad("Một kết quả then chốt chỉ lấy số từ MỘT nguồn: hoặc theo việc liên kết, hoặc theo công thức")));
        }
        metrics::check_kr_formula(&svc, id, None, &ma, &title, &ct).await?;
    } else if !ct.is_empty() {
        return Err(into_resp(bad("Chỉ kết quả then chốt kiểu “Tính theo công thức” mới nhận công thức")));
    }
    let (start, target, unit, cur) = normalize_kr(&b2, &kind, None).map_err(|m| into_resp(bad(m)))?;
    let src = read_src(&b).map_err(|m| into_resp(bad(m)))?.flatten();
    if src.is_some() && kind == "formula" {
        return Err(into_resp(bad("Một kết quả then chốt chỉ lấy số từ MỘT nguồn: hoặc theo Bảng dữ liệu, hoặc theo công thức")));
    }
    if let Some((tid, field)) = &src {
        if auto {
            return Err(into_resp(bad("Một kết quả then chốt chỉ lấy số từ MỘT nguồn: hoặc theo việc liên kết, hoặc theo Bảng dữ liệu")));
        }
        // Kiểm NGAY lúc lưu, bằng chính quyền của người đang đặt cấu hình.
        crate::tables_http::aggregate_for(&svc.db, &u, *tid, field).await.map_err(|m| into_resp(bad(m)))?;
    }
    let max: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(sort_order), 0) FROM gl_key_results WHERE goal_id = ?").bind(id).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let now = now_str();
    let kid: i64 = sqlx::query_scalar(
        "INSERT INTO gl_key_results (goal_id, title, kind, start_value, target_value, current_value, unit, weight, owner_id, auto_tasks, progress, due_date, sort_order, created_by, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(id).bind(&title).bind(&kind).bind(start).bind(target).bind(cur.unwrap_or(start)).bind(unit).bind(b.get("weight").and_then(|v| v.as_f64()).unwrap_or(1.0))
    .bind(owner).bind(auto as i64).bind(b.get("due_date").and_then(|v| v.as_str()).filter(|d| !d.is_empty()).map(|d| d.to_string()))
    .bind(b.get("sort_order").and_then(|v| v.as_i64()).unwrap_or(max + 1)).bind(u.id).bind(&now).bind(&now)
    .fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("UPDATE gl_key_results SET code = ?, metric_id = ?, formula = ? WHERE id = ?")
        .bind(&ma)
        .bind(cs.as_ref().and_then(|m| m["id"].as_i64()))
        .bind(if ct.is_empty() { None } else { Some(ct.as_str()) })
        .bind(kid)
        .execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if let Some((tid, field)) = &src {
        sqlx::query("UPDATE gl_key_results SET src_table_id = ?, src_field = ?, src_user_id = ? WHERE id = ?")
            .bind(tid).bind(field).bind(u.id).bind(kid)
            .execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
        svc.refresh_src_kr(kid).await;
    }
    svc.recalc_kr(kid).await.map_err(|e| into_resp(db_err(e)))?;
    if owner != u.id {
        svc.notify(&[owner], "goal.kr", format!("Bạn phụ trách kết quả then chốt: {title}"), Some(format!("Mục tiêu: {}", g.title)), id, u.id).await;
    }
    svc.audit(u.id, "goal_kr.create", "goal", id, format!("Thêm KR \"{title}\" cho mục tiêu {}", g.title)).await;
    emit(&st, "goal.updated", id, u.id);
    ok(json!({ "id": kid }))
}

async fn kr_update(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(kid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (k, g) = svc.load_kr(&u, kid).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Bạn không có quyền sửa kết quả then chốt này")));
    }
    svc.assert_unlocked(g.period_id).await.map_err(|(_, m)| into_resp(bad(m)))?;
    let mut b = b;
    if let Value::Object(m) = &mut b {
        m.remove("current_value"); // giá trị hiện tại chỉ cập nhật qua check-in
    }
    let auto = b.get("auto_tasks").and_then(|v| v.as_bool()).unwrap_or(k.auto_tasks != 0);
    // Dòng 594: công thức và việc liên kết là HAI nguồn số, không gộp — `auto` mà đè lên KR công
    // thức thì số cũ biến mất không dấu vết, nên chặn thẳng thay vì lặng lẽ đổi sang phần trăm.
    if auto && k.formula.as_deref().is_some_and(|x| !x.is_empty()) && b.get("formula").and_then(Value::as_str).map(str::trim) != Some("") {
        return Err(into_resp(bad("Một kết quả then chốt chỉ lấy số từ MỘT nguồn: hoặc theo việc liên kết, hoặc theo công thức")));
    }
    let mut kind = b.get("kind").and_then(|v| v.as_str()).unwrap_or(&k.kind).to_string();
    if !KR_KINDS.contains(&kind.as_str()) {
        return Err(into_resp(bad("Kiểu chỉ số không hợp lệ")));
    }
    if auto {
        kind = "percent".into();
        b = json!({"title": b.get("title"), "weight": b.get("weight"), "owner_id": b.get("owner_id"), "due_date": b.get("due_date"), "sort_order": b.get("sort_order"), "auto_tasks": true, "start_value":0, "target_value":100, "unit":"%"});
    }
    if let Some(t) = b.get("title").and_then(|v| v.as_str()) {
        if t.trim().is_empty() {
            return Err(into_resp(bad("Tên kết quả then chốt là bắt buộc")));
        }
    }
    let mut qb = sqlx::QueryBuilder::<sqlx::Sqlite>::new("UPDATE gl_key_results SET updated_at = ");
    qb.push_bind(now_str());
    if let Some(t) = b.get("title").and_then(|v| v.as_str()) {
        qb.push(", title = ").push_bind(t.trim().to_string());
    }
    if let Some(w) = b.get("weight").and_then(|v| v.as_f64()) {
        qb.push(", weight = ").push_bind(w);
    }
    if let Some(d) = b.get("due_date") {
        qb.push(", due_date = ").push_bind(d.as_str().filter(|x| !x.is_empty()).map(|x| x.to_string()));
    }
    if let Some(so) = b.get("sort_order").and_then(|v| v.as_i64()) {
        qb.push(", sort_order = ").push_bind(so);
    }
    if b.get("auto_tasks").is_some() {
        qb.push(", auto_tasks = ").push_bind(auto as i64);
    }
    let mut new_owner = None;
    if let Some(o) = b.get("owner_id").and_then(|v| v.as_i64()) {
        if Some(o) != k.owner_id {
            if o <= 0 || !svc.user_active(o).await {
                return Err(into_resp(bad("Người phụ trách KR không hợp lệ")));
            }
            qb.push(", owner_id = ").push_bind(o);
            new_owner = Some(o);
        }
    }
    let touches = ["kind", "start_value", "target_value", "unit"].iter().any(|f| b.get(*f).is_some());
    if touches {
        let b2 = if kind == "boolean" && k.kind != "boolean" { let mut x = b.clone(); x["current_value"] = json!(0); x } else { b.clone() };
        let (start, target, unit, cur) = normalize_kr(&b2, &kind, Some(&k)).map_err(|m| into_resp(bad(m)))?;
        qb.push(", kind = ").push_bind(kind.clone()).push(", start_value = ").push_bind(start).push(", target_value = ").push_bind(target).push(", unit = ").push_bind(unit);
        if let Some(c) = cur {
            qb.push(", current_value = ").push_bind(c);
        }
    }
    // Dòng 594: chỉ số, mã và công thức.
    let cs = metrics::read_metric_ref(&svc, &b).await?;
    if let Some(Some(m)) = &cs {
        if auto {
            return Err(into_resp(bad("Kết quả then chốt theo việc liên kết không gắn được chỉ số")));
        }
        qb.push(", metric_id = ").push_bind(m["id"].as_i64());
        if b.get("kind").is_none() && b.get("unit").is_none() && kind != "formula" {
            qb.push(", kind = ").push_bind(metrics::st_of(m, "kind")).push(", unit = ").push_bind(m["unit"].as_str().map(str::to_string));
        }
    } else if matches!(cs, Some(None)) {
        qb.push(", metric_id = NULL");
    }
    if b.get("code").is_some() {
        let ma = metrics::read_kr_code(&svc, g.id, Some(kid), &b, k.code.as_deref()).await?;
        qb.push(", code = ").push_bind(ma);
    }
    let ma_ht = match b.get("code").and_then(Value::as_str).map(str::trim).filter(|x| !x.is_empty()) {
        Some(x) => metrics::norm_code(x).unwrap_or_default(),
        None => k.code.clone().unwrap_or_default(),
    };
    match (kind.as_str(), b.get("formula").and_then(Value::as_str).map(str::trim)) {
        ("formula", ct) => {
            let ct = ct.map(str::to_string).or_else(|| k.formula.clone()).unwrap_or_default();
            metrics::check_kr_formula(&svc, g.id, Some(kid), &ma_ht, b.get("title").and_then(Value::as_str).unwrap_or(&k.title), &ct).await?;
            qb.push(", formula = ").push_bind(ct);
        }
        (_, Some(ct)) if !ct.is_empty() => return Err(into_resp(bad("Chỉ kết quả then chốt kiểu “Tính theo công thức” mới nhận công thức"))),
        _ => {
            if k.kind == "formula" && kind != "formula" {
                qb.push(", formula = NULL");
            }
        }
    }
    let src = read_src(&b).map_err(|m| into_resp(bad(m)))?;
    if matches!(src, Some(Some(_))) && kind == "formula" {
        return Err(into_resp(bad("Một kết quả then chốt chỉ lấy số từ MỘT nguồn: hoặc theo Bảng dữ liệu, hoặc theo công thức")));
    }
    match &src {
        Some(Some((tid, field))) => {
            if auto {
                return Err(into_resp(bad("Một kết quả then chốt chỉ lấy số từ MỘT nguồn: hoặc theo việc liên kết, hoặc theo Bảng dữ liệu")));
            }
            crate::tables_http::aggregate_for(&svc.db, &u, *tid, field).await.map_err(|m| into_resp(bad(m)))?;
            qb.push(", src_table_id = ").push_bind(*tid).push(", src_field = ").push_bind(field.clone()).push(", src_user_id = ").push_bind(u.id);
        }
        Some(None) => {
            qb.push(", src_table_id = NULL, src_field = NULL, src_user_id = NULL, src_error = NULL, src_at = NULL");
        }
        None => {}
    }
    qb.push(" WHERE id = ").push_bind(kid);
    qb.build().execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if matches!(src, Some(Some(_))) {
        svc.refresh_src_kr(kid).await;
    }
    svc.recalc_kr(kid).await.map_err(|e| into_resp(db_err(e)))?;
    if let Some(o) = new_owner {
        let t = b.get("title").and_then(|v| v.as_str()).unwrap_or(&k.title);
        svc.notify(&[o], "goal.kr", format!("Bạn phụ trách kết quả then chốt: {t}"), Some(format!("Mục tiêu: {}", g.title)), g.id, u.id).await;
    }
    svc.audit(u.id, "goal_kr.update", "goal", g.id, format!("Sửa KR \"{}\"", k.title)).await;
    emit(&st, "goal.updated", g.id, u.id);
    ok(json!({ "ok": true }))
}

async fn kr_delete(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(kid): Path<i64>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (k, g) = svc.load_kr(&u, kid).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Bạn không có quyền xóa kết quả then chốt này")));
    }
    svc.assert_unlocked(g.period_id).await.map_err(|(_, m)| into_resp(bad(m)))?;
    sqlx::query("UPDATE gl_key_results SET deleted_at = ? WHERE id = ?").bind(now_str()).bind(kid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    svc.recalc_goal(g.id).await.map_err(|e| into_resp(db_err(e)))?;
    svc.audit(u.id, "goal_kr.delete", "goal", g.id, format!("Xóa KR \"{}\" của mục tiêu {}", k.title, g.title)).await;
    emit(&st, "goal.updated", g.id, u.id);
    ok(json!({ "ok": true }))
}

/// Ghi một lượt check-in. `confidences` là mức tự tin RIÊNG của từng KR (khóa = id KR dạng chuỗi);
/// để trống thì chỉ còn mức tự tin chung của mục tiêu như trước. Một KR có thể đổi mức tự tin mà
/// KHÔNG đổi giá trị — vẫn được ghi một dòng trong `gl_checkin_values` để lần sau xem lại được.
async fn do_checkin(svc: &GoalService, u: &User, g: &Goal, confidence: &str, note: Option<String>, values: &serde_json::Map<String, Value>, confidences: &serde_json::Map<String, Value>) -> Result<Value, axum::response::Response> {
    if !svc.can_checkin(u, g).await {
        return Err(into_resp(forbidden("Chỉ người phụ trách mục tiêu hoặc người phụ trách KR được check-in")));
    }
    let open: Option<String> = sqlx::query_scalar("SELECT status FROM gl_periods WHERE id = ?").bind(g.period_id).fetch_optional(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    if open.as_deref() != Some("open") && !svc.can_manage(u) {
        return Err(into_resp(bad("Kỳ mục tiêu đã đóng, không thể check-in")));
    }
    if g.status == "cancelled" {
        return Err(into_resp(bad("Mục tiêu đã hủy")));
    }
    let edit_all = svc.can_edit(u, g).await;
    let krs: Vec<Kr> = sqlx::query_as(sqlx::AssertSqlSafe(format!("{KR_SELECT} WHERE goal_id = ? AND deleted_at IS NULL"))).bind(g.id).fetch_all(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let mut changes: Vec<(Kr, f64)> = Vec::new();
    for (raw_id, raw) in values {
        let kid: i64 = raw_id.parse().unwrap_or(0);
        let k = krs.iter().find(|k| k.id == kid).ok_or_else(|| into_resp(bad("Kết quả then chốt không thuộc mục tiêu này")))?;
        if !edit_all && k.owner_id != Some(u.id) {
            return Err(into_resp(forbidden(&format!("Bạn không phụ trách kết quả then chốt \"{}\"", k.title))));
        }
        if k.auto_tasks != 0 || k.src_table_id.is_some() || raw.is_null() || raw.as_str() == Some("") {
            continue;
        }
        let v = if k.kind == "boolean" {
            if matches!(raw, Value::Bool(true)) || raw.as_i64() == Some(1) || matches!(raw.as_str(), Some("1") | Some("true")) { 1.0 } else { 0.0 }
        } else {
            raw.as_f64().or_else(|| raw.as_str().and_then(|s| s.trim().parse().ok())).filter(|x: &f64| x.is_finite())
                .ok_or_else(|| into_resp(bad(format!("Giá trị của \"{}\" phải là số", k.title))))?
        };
        if v != k.current_value {
            changes.push((k.clone(), v));
        }
    }
    // Mức tự tin riêng từng KR: kiểm quyền và giá trị y như với con số.
    let mut kr_conf: Vec<(Kr, String)> = Vec::new();
    for (raw_id, raw) in confidences {
        let kid: i64 = raw_id.parse().unwrap_or(0);
        let k = krs.iter().find(|k| k.id == kid).ok_or_else(|| into_resp(bad("Kết quả then chốt không thuộc mục tiêu này")))?;
        if !edit_all && k.owner_id != Some(u.id) {
            return Err(into_resp(forbidden(&format!("Bạn không phụ trách kết quả then chốt \"{}\"", k.title))));
        }
        match raw.as_str() {
            Some(c) if CONFIDENCE.contains(&c) => kr_conf.push((k.clone(), c.to_string())),
            None if raw.is_null() => {}
            _ => return Err(into_resp(bad(format!("Mức tự tin của \"{}\" không hợp lệ", k.title)))),
        }
    }
    let note_short: Option<String> = note.as_deref().map(|n| n.chars().take(150).collect());
    let t = now_str();
    let proxy = g.owner_id != u.id && !svc.is_kr_owner(u, g.id).await;
    let before: f64 = sqlx::query_scalar("SELECT progress FROM gl_goals WHERE id = ?").bind(g.id).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let cid: i64 = sqlx::query_scalar(
        "INSERT INTO gl_checkins (goal_id, user_id, confidence, note, progress_before, created_at, on_behalf_of) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(g.id).bind(u.id).bind(confidence).bind(note).bind(before).bind(&t).bind(if proxy { Some(g.owner_id) } else { None })
    .fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    for (k, v) in &changes {
        sqlx::query("UPDATE gl_key_results SET current_value = ?, last_checkin_at = ?, updated_at = ? WHERE id = ?").bind(v).bind(&t).bind(&t).bind(k.id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
        let p = svc.kr_progress(k.id).await.map_err(|e| into_resp(db_err(e)))?.unwrap_or(0.0);
        sqlx::query("UPDATE gl_key_results SET progress = ? WHERE id = ?").bind(p).bind(k.id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
        let c = kr_conf.iter().find(|(x, _)| x.id == k.id).map(|(_, c)| c.clone());
        sqlx::query("INSERT INTO gl_checkin_values (checkin_id, kr_id, value_before, value_after, progress_before, progress_after, confidence) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(cid).bind(k.id).bind(k.current_value).bind(v).bind(k.progress).bind(p).bind(c).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    }
    // KR chỉ đổi mức tự tin, con số giữ nguyên: vẫn ghi một dòng để sau xem lại được.
    for (k, c) in &kr_conf {
        if !changes.iter().any(|(x, _)| x.id == k.id) {
            sqlx::query("INSERT INTO gl_checkin_values (checkin_id, kr_id, value_before, value_after, progress_before, progress_after, confidence) VALUES (?, ?, ?, ?, ?, ?, ?)")
                .bind(cid).bind(k.id).bind(k.current_value).bind(k.current_value).bind(k.progress).bind(k.progress).bind(c).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
        }
    }
    for (k, c) in &kr_conf {
        sqlx::query("UPDATE gl_key_results SET confidence = ?, updated_at = ? WHERE id = ?").bind(c).bind(&t).bind(k.id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    }
    svc.recalc_goal(g.id).await.map_err(|e| into_resp(db_err(e)))?;
    let after: f64 = sqlx::query_scalar("SELECT progress FROM gl_goals WHERE id = ?").bind(g.id).fetch_one(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("UPDATE gl_checkins SET progress_after = ? WHERE id = ?").bind(after).bind(cid).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    sqlx::query("UPDATE gl_goals SET confidence = ?, last_checkin_at = ?, updated_at = ? WHERE id = ?").bind(confidence).bind(&t).bind(&t).bind(g.id).execute(&svc.db).await.map_err(|e| into_resp(db_err(e)))?;
    let verb = if proxy { "check-in hộ" } else { "check-in" };
    let label = match confidence {
        "on_track" => "Đúng hướng",
        "at_risk" => "Có rủi ro",
        _ => "Chệch hướng",
    };
    let body = match &note_short {
        Some(n) => format!("Tiến độ {after}%, mức tự tin: {label}. {n}"),
        None => format!("Tiến độ {after}%, mức tự tin: {label}"),
    };
    let watchers = svc.watchers(g.id).await;
    svc.notify(&watchers, "goal.checkin", format!("{} {verb} mục tiêu: {}", svc.name_of(u.id).await, g.title), Some(body), g.id, u.id).await;
    if confidence == "off_track" {
        if let Some(pid) = g.parent_id {
            if let Some(p) = svc.get(pid).await.map_err(|e| into_resp(db_err(e)))? {
                svc.notify(&[p.owner_id], "goal.off_track", format!("Mục tiêu con chệch hướng: {}", g.title), Some(format!("Căn chỉnh vào \"{}\"", p.title)), g.id, u.id).await;
            }
        }
    }
    let action = if proxy { "goal.checkin_proxy" } else { "goal.checkin" };
    svc.audit(u.id, action, "goal", g.id, format!("{} mục tiêu {}: {after}%, {label}", if proxy { "Check-in hộ" } else { "Check-in" }, g.title)).await;
    Ok(tidy(json!({ "id": cid, "progress": after, "proxy": proxy })))
}

/// Ba mức tự tin, dùng cho cả mục tiêu lẫn từng kết quả then chốt.
const CONFIDENCE: [&str; 3] = ["on_track", "at_risk", "off_track"];

/// Ghi một lượt check-in cho MỘT kết quả then chốt từ bên ngoài màn hình Mục tiêu —
/// hiện dùng cho hành động `goal_checkin` của Tự động hóa (luật chạy dưới quyền người lưu luật,
/// nên quyền check-in vẫn được kiểm y như khi người đó tự bấm).
///
/// `value` là con số đã thay biến xong (`None` = chỉ đổi mức tự tin, giữ nguyên con số).
/// Trả về `(tiến độ mục tiêu sau khi ghi, tên KR)`.
pub(crate) async fn checkin_kr_from_automation(
    db: &PgPool,
    u: &User,
    kr_id: i64,
    value: Option<f64>,
    confidence: &str,
    note: Option<String>,
) -> Result<(f64, String), String> {
    let svc = GoalService::new(db.clone());
    let k = svc.kr(kr_id).await.map_err(|e| e.to_string())?.ok_or("Không tìm thấy kết quả then chốt")?;
    let g = svc.get(k.goal_id).await.map_err(|e| e.to_string())?.ok_or("Không tìm thấy mục tiêu của kết quả then chốt")?;
    if !svc.can_checkin(u, &g).await {
        return Err(format!("{} không có quyền check-in mục tiêu \"{}\"", svc.name_of(u.id).await, g.title));
    }
    if k.auto_tasks != 0 {
        return Err(format!("Kết quả then chốt \"{}\" đang tự tính theo công việc gắn kèm, không nhận giá trị từ ngoài", k.title));
    }
    if k.src_table_id.is_some() {
        return Err(format!("Kết quả then chốt \"{}\" đang tự lấy số từ Bảng dữ liệu, không nhận giá trị từ ngoài", k.title));
    }
    let mut values = serde_json::Map::new();
    if let Some(v) = value {
        values.insert(k.id.to_string(), json!(v));
    }
    let mut confs = serde_json::Map::new();
    confs.insert(k.id.to_string(), Value::String(confidence.to_string()));
    let out = do_checkin(&svc, u, &g, confidence, note, &values, &confs)
        .await
        .map_err(|_| format!("Không ghi được check-in cho \"{}\"", k.title))?;
    Ok((out.get("progress").and_then(Value::as_f64).unwrap_or(0.0), k.title))
}

fn parse_confidence(b: &Value) -> Result<String, axum::response::Response> {
    match b.get("confidence").and_then(|v| v.as_str()) {
        Some(c) if CONFIDENCE.contains(&c) => Ok(c.to_string()),
        _ => Err(into_resp(bad("Mức tự tin không hợp lệ"))),
    }
}

async fn goal_checkin(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let g = svc.load_goal(&u, id).await?;
    let conf = parse_confidence(&b)?;
    let values = match b.get("values") {
        None | Some(Value::Null) => serde_json::Map::new(),
        Some(Value::Object(m)) => m.clone(),
        _ => return Err(into_resp(bad("Giá trị check-in không hợp lệ"))),
    };
    let note = b.get("note").and_then(|v| v.as_str()).map(|s| s.to_string()).filter(|s| !s.is_empty());
    let confidences = match b.get("confidences") {
        None | Some(Value::Null) => serde_json::Map::new(),
        Some(Value::Object(m)) => m.clone(),
        _ => return Err(into_resp(bad("Mức tự tin từng kết quả then chốt không hợp lệ"))),
    };
    let out = do_checkin(&svc, &u, &g, &conf, note, &values, &confidences).await?;
    emit(&st, "goal.updated", g.id, u.id);
    ok(out)
}

async fn kr_checkin(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(kid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (k, g) = svc.load_kr(&u, kid).await?;
    let conf = parse_confidence(&b)?;
    let mut m = serde_json::Map::new();
    m.insert(k.id.to_string(), b.get("value").cloned().unwrap_or(Value::Null));
    let note = b.get("note").and_then(|v| v.as_str()).map(|s| s.to_string()).filter(|s| !s.is_empty());
    // Lượt check-in cho MỘT kết quả then chốt: mức tự tin ghi cho chính KR đó, không chỉ cho mục tiêu.
    let mut mc = serde_json::Map::new();
    mc.insert(k.id.to_string(), Value::String(conf.clone()));
    let out = do_checkin(&svc, &u, &g, &conf, note, &m, &mc).await?;
    emit(&st, "goal.updated", g.id, u.id);
    ok(out)
}

// ── Chi tiết + sửa mục tiêu ──────────────────────────────────────────────────────────────────
impl GoalService {
    async fn ancestors(&self, goal_id: i64) -> Result<Vec<Goal>, sqlx::Error> {
        let mut out: Vec<Goal> = Vec::new();
        let mut seen: HashSet<i64> = HashSet::from([goal_id]);
        let mut cur = self.get(goal_id).await?;
        while let Some(g) = cur {
            let Some(pid) = g.parent_id else { break };
            if !seen.insert(pid) {
                break;
            }
            let Some(p) = self.get(pid).await? else { break };
            out.insert(0, p.clone());
            cur = Some(p);
        }
        Ok(out)
    }
    async fn rows_json(&self, sql: &str, binds: &[i64]) -> Result<Vec<Value>, sqlx::Error> {
        let mut q = sqlx::query(sqlx::AssertSqlSafe(sql.to_string()));
        for b in binds {
            q = q.bind(*b);
        }
        Ok(q.fetch_all(&self.db).await?.iter().map(row_json).collect())
    }
}

async fn goal_detail(Extension(svc): Svc, State(app): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let g0 = svc.load_goal(&u, id).await?;
    let dbe = |e| into_resp(db_err(e));
    // KR tự động theo công việc: tính lại ngay khi xem
    let autos: Vec<i64> = sqlx::query_scalar("SELECT id FROM gl_key_results WHERE goal_id = ? AND deleted_at IS NULL AND auto_tasks = 1").bind(id).fetch_all(&svc.db).await.map_err(dbe)?;
    for k in autos {
        svc.recalc_kr(k).await.map_err(dbe)?;
    }
    // KR lấy số từ Bảng dữ liệu: lấy lại số ngay khi xem (tính theo quyền của người được chỉ định).
    svc.refresh_src_goal(id).await;
    svc.recalc_goal(id).await.map_err(dbe)?;
    let row = sqlx::query(sqlx::AssertSqlSafe(format!("{GOAL_SQL} WHERE g.id = ?"))).bind(id).fetch_one(&svc.db).await.map_err(dbe)?;
    let mut g = row_json(&row);
    let goal = svc.get(id).await.map_err(dbe)?.unwrap_or(g0);
    let can_edit = svc.can_edit(&u, &goal).await;
    let period = svc.period_row(goal.period_id).await.map_err(dbe)?.map(|r| row_json(&r));
    let period_open = period.as_ref().map_or(false, |p| p["status"] == "open");
    let locked = period.as_ref().map_or(false, |p| p["tree_locked"].as_i64().unwrap_or(0) != 0);
    let due = next_checkin_due(&goal_str(&g, "checkin_freq", "weekly"), &goal.status, g["last_checkin_at"].as_str(), g["created_at"].as_str());
    let can_checkin = svc.can_checkin(&u, &goal).await && (period_open || svc.can_manage(&u));
    g["can_edit"] = json!(can_edit);
    g["can_checkin"] = json!(can_checkin);
    g["next_checkin"] = json!(due);
    g["needs_checkin"] = json!(period_open && svc.period_started(goal.period_id).await && due.as_deref().map_or(false, |d| d <= today_str().as_str()));
    g["period"] = json!(period);
    g["creator_name"] = json!(sqlx::query_scalar::<_, String>("SELECT full_name FROM users WHERE id = ?").bind(goal.created_by).fetch_optional(&svc.db).await.map_err(dbe)?.unwrap_or_default());
    let mut anc: Vec<Value> = Vec::new();
    for a in svc.ancestors(id).await.map_err(dbe)? {
        if svc.can_view(&u, &a).await {
            anc.push(json!({"id": a.id, "title": a.title, "level": a.level, "progress": a.progress}));
        }
    }
    g["ancestors"] = json!(anc);
    // KR + công việc liên kết (tiêu đề chỉ lộ khi là người được giao/tạo — chưa có kiểm quyền Công việc đầy đủ)
    let mut krs = svc.rows_json("SELECT k.id, k.goal_id, k.title, k.kind, k.start_value, k.target_value, k.current_value, k.unit, k.weight, k.owner_id, k.auto_tasks, k.src_table_id, k.src_field, k.src_error, k.src_at, k.progress, k.confidence, k.due_date, k.last_checkin_at, k.sort_order, k.code, k.metric_id, k.formula, m.code AS metric_code, m.name AS metric_name, m.direction AS metric_direction, ow.full_name AS owner_name FROM gl_key_results k LEFT JOIN users ow ON ow.id = k.owner_id LEFT JOIN gl_metrics m ON m.id = k.metric_id WHERE k.goal_id = ? AND k.deleted_at IS NULL ORDER BY k.sort_order, k.id", &[id]).await.map_err(dbe)?;
    let tasks_ready = svc.tasks_ready().await;
    let now = now_str();
    for k in krs.iter_mut() {
        let kid = k["id"].as_i64().unwrap_or(0);
        k["can_update"] = json!(can_edit || k["owner_id"].as_i64() == Some(u.id));
        let mut tl: Vec<Value> = Vec::new();
        let (mut total, mut done) = (0i64, 0i64);
        if tasks_ready {
            let rows = sqlx::query("SELECT t.id, t.title, t.status, t.assignee_id, t.due_date, t.progress, t.created_by FROM gl_kr_tasks l JOIN tasks t ON t.id = l.task_id WHERE l.kr_id = ? AND t.deleted_at IS NULL ORDER BY t.due_date IS NULL, t.due_date, t.id")
                .bind(kid).fetch_all(&svc.db).await.map_err(dbe)?;
            for r in &rows {
                let t = row_json(r);
                let st = t["status"].as_str().unwrap_or("");
                if st != "cancelled" {
                    total += 1;
                    if st == "done" {
                        done += 1;
                    }
                }
                let visible = app.entities.can_view(&u, "task", t["id"].as_i64().unwrap_or(0)).await;
                let overdue = matches!(st, "todo" | "doing") && t["due_date"].as_str().map_or(false, |d| d < now.as_str());
                tl.push(json!({"id": t["id"], "title": if visible { t["title"].clone() } else { json!("Công việc (không có quyền xem)") }, "status": st,
                    "assignee_id": t["assignee_id"], "due_date": t["due_date"], "progress": t["progress"], "can_view": visible, "overdue": overdue}));
            }
        }
        k["tasks"] = json!(tl);
        k["task_total"] = json!(total);
        k["task_done"] = json!(done);
    }
    g["krs"] = json!(krs);
    let kids = svc.rows_json(&format!("{GOAL_SQL} WHERE g.parent_id = ? AND g.deleted_at IS NULL ORDER BY CASE g.level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END, g.id"), &[id]).await.map_err(dbe)?;
    let mut children: Vec<Value> = Vec::new();
    for c in kids {
        if let Some(cg) = svc.get(c["id"].as_i64().unwrap_or(0)).await.map_err(dbe)? {
            if svc.can_view(&u, &cg).await {
                children.push(json!({"id": c["id"], "title": c["title"], "level": c["level"], "owner_id": c["owner_id"], "owner_name": c["owner_name"],
                    "department_name": c["department_name"], "progress": c["progress"], "confidence": c["confidence"], "status": c["status"], "weight": c["weight"], "period_name": c["period_name"]}));
            } else if can_edit {
                // Con mà người sửa được mục tiêu cha KHÔNG được xem: vẫn cho thấy nó tồn tại (để gỡ căn chỉnh qua
                // `PUT /api/goals/{cha} {detach_children}`), không lộ tiêu đề/nội dung/tiến độ.
                children.push(hidden_child(&c));
            }
        }
    }
    g["children"] = json!(children);
    let mut cks = svc.rows_json("SELECT c.*, us.full_name AS user_name, ob.full_name AS on_behalf_name FROM gl_checkins c LEFT JOIN users us ON us.id = c.user_id LEFT JOIN users ob ON ob.id = c.on_behalf_of WHERE c.goal_id = ? AND c.deleted_at IS NULL ORDER BY c.id DESC LIMIT 100", &[id]).await.map_err(dbe)?;
    for c in cks.iter_mut() {
        let cid = c["id"].as_i64().unwrap_or(0);
        // Dòng 597 — số bình luận gắn vào chính lần check-in này, để màn hình biết có gì để mở ra
        // mà không phải hỏi thêm một lượt cho từng dòng.
        c["comment_count"] = json!(
            sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM comments WHERE entity = 'goal_checkin' AND entity_id = ? AND deleted_at IS NULL")
                .bind(cid)
                .fetch_one(&svc.db)
                .await
                .unwrap_or(0)
        );
        c["values"] = json!(svc.rows_json("SELECT v.*, k.title AS kr_title, k.unit, k.kind FROM gl_checkin_values v JOIN gl_key_results k ON k.id = v.kr_id WHERE v.checkin_id = ?", &[cid]).await.map_err(dbe)?);
    }
    g["checkins"] = json!(cks);
    g["review"] = sqlx::query("SELECT r.*, us.full_name AS reviewer_name FROM gl_goal_reviews r LEFT JOIN users us ON us.id = r.reviewer_id WHERE r.goal_id = ?")
        .bind(id).fetch_optional(&svc.db).await.ok().flatten().map(|r| row_json(&r)).unwrap_or(Value::Null);
    g["viewers"] = json!(sqlx::query_scalar::<_, i64>("SELECT user_id FROM gl_goal_viewers WHERE goal_id = ? ORDER BY user_id").bind(id).fetch_all(&svc.db).await.unwrap_or_default());
    g["tree_locked"] = json!(locked);
    // Dòng 593 — liên kết chéo (nhiều–nhiều). Tiến độ KHÔNG lan theo đây, chỉ lan theo cây.
    g["links"] = json!(ext::links_of(&svc, &u, id).await);
    let child_count = g["child_count"].as_i64().unwrap_or(0);
    g["perm"] = json!({
        "edit": can_edit && !locked, "checkin": can_checkin, "delete": can_edit && child_count == 0 && !locked, "manage": svc.can_manage(&u),
        "add_child": !locked && goal.status != "cancelled" && period_open, "create_task": u.can("tasks.create"),
        "review": svc.can_review(&u, &goal).await, "proxy_checkin": can_checkin && goal.owner_id != u.id && !svc.is_kr_owner(&u, id).await, "share": can_edit,
    });
    ok(tidy(g))
}

async fn goal_update(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let dbe = |e| into_resp(db_err(e));
    let g = svc.load_goal(&u, id).await?;
    if !svc.can_edit(&u, &g).await {
        return Err(into_resp(forbidden("Bạn không có quyền sửa mục tiêu này")));
    }
    svc.assert_unlocked(g.period_id).await.map_err(|(_, m)| into_resp(bad(m)))?;
    let detach_ids = detach_list(&b)?;
    let s = |k: &str| b.get(k).and_then(|v| v.as_str()).map(|x| x.trim().to_string());
    let has = |k: &str| b.get(k).is_some();
    let mut qb = sqlx::QueryBuilder::<sqlx::Sqlite>::new("UPDATE gl_goals SET updated_at = ");
    qb.push_bind(now_str());
    if has("title") {
        let t = s("title").unwrap_or_default();
        if t.is_empty() {
            return Err(into_resp(bad("Tên mục tiêu là bắt buộc")));
        }
        qb.push(", title = ").push_bind(t);
    }
    if has("description") {
        qb.push(", description = ").push_bind(s("description").filter(|x| !x.is_empty()));
    }
    if let Some(w) = b.get("weight").and_then(|v| v.as_f64()) {
        if !(0.0..=1000.0).contains(&w) {
            return Err(into_resp(bad("Trọng số phải từ 0 đến 1000")));
        }
        qb.push(", weight = ").push_bind(w);
    }
    for (k, allowed) in [("progress_mode", &["auto", "kr", "children"][..]), ("checkin_freq", &["weekly", "biweekly", "monthly", "none"][..]),
                         ("visibility", &["public", "dept", "private"][..]), ("status", &["active", "done", "cancelled"][..])] {
        if has(k) {
            let v = s(k).unwrap_or_default();
            if !allowed.contains(&v.as_str()) {
                return Err(into_resp(bad(format!("Giá trị {k} không hợp lệ"))));
            }
            qb.push(format!(", {k} = ")).push_bind(v);
        }
    }
    if let Some(so) = b.get("sort_order").and_then(|v| v.as_i64()) {
        qb.push(", sort_order = ").push_bind(so);
    }
    // Đổi cấp / phòng / người phụ trách → kiểm lại quyền tạo theo cấu hình mới
    let level = s("level").unwrap_or_else(|| g.level.clone());
    if level_rank(&level).is_none() {
        return Err(into_resp(bad("Cấp mục tiêu không hợp lệ")));
    }
    let owner = b.get("owner_id").and_then(|v| v.as_i64()).filter(|x| *x > 0).unwrap_or(g.owner_id);
    let dept_in = if has("department_id") { b.get("department_id").and_then(|v| v.as_i64()) } else { g.department_id };
    if level != g.level || owner != g.owner_id || (level == "dept" && dept_in != g.department_id) {
        if !svc.user_active(owner).await {
            return Err(into_resp(bad("Người phụ trách không hợp lệ")));
        }
        let dept = match level.as_str() {
            "personal" => svc.dept_of(owner).await,
            "dept" => Some(dept_in.ok_or_else(|| into_resp(bad("Cần chọn phòng cho mục tiêu cấp phòng")))?),
            _ => None,
        };
        if !svc.can_create(&u, &level, dept, owner).await {
            return Err(into_resp(forbidden("Bạn không có quyền đặt cấp/phòng/người phụ trách này")));
        }
        let min_child: Option<String> = sqlx::query_scalar("SELECT level FROM gl_goals WHERE parent_id = ? AND deleted_at IS NULL ORDER BY CASE level WHEN 'org' THEN 0 WHEN 'dept' THEN 1 ELSE 2 END LIMIT 1")
            .bind(id).fetch_optional(&svc.db).await.map_err(dbe)?;
        if let Some(c) = min_child {
            if level_rank(&c).unwrap_or(2) < level_rank(&level).unwrap_or(2) {
                return Err(into_resp(bad(format!("Mục tiêu có mục tiêu con {}, không thể chuyển xuống {}", level_name(&c), level_name(&level)))));
            }
        }
        qb.push(", level = ").push_bind(level.clone()).push(", owner_id = ").push_bind(owner).push(", department_id = ").push_bind(dept);
    }
    if let Some(pid) = b.get("period_id").and_then(|v| v.as_i64()).filter(|p| *p != g.period_id) {
        let Some(p) = svc.period_row(pid).await.map_err(dbe)? else { return Err(into_resp(not_found("Không tìm thấy kỳ mục tiêu"))) };
        if p.get::<String, _>("status") != "open" && !svc.can_manage(&u) {
            return Err(into_resp(bad("Kỳ mục tiêu đã đóng")));
        }
        svc.assert_unlocked(pid).await.map_err(|(_, m)| into_resp(bad(m)))?;
        qb.push(", period_id = ").push_bind(pid);
    }
    let old_parent = g.parent_id;
    let mut parent_changed = false;
    if has("parent_id") {
        let np = b.get("parent_id").and_then(|v| v.as_i64()).filter(|x| *x > 0);
        if np != g.parent_id {
            svc.check_parent(Some(&u), &level, np, Some(id)).await.map_err(|(c, m)| into_resp((axum::http::StatusCode::from_u16(c).unwrap(), m)))?;
            qb.push(", parent_id = ").push_bind(np);
            parent_changed = true;
        }
    } else if level != g.level && g.parent_id.is_some() {
        // Cha đang có, không đổi: không kiểm lại quyền xem (dữ liệu đã có không bị hỏng), chỉ kiểm cấp/vòng/hủy.
        svc.check_parent(None, &level, g.parent_id, Some(id)).await.map_err(|(c, m)| into_resp((axum::http::StatusCode::from_u16(c).unwrap(), m)))?;
    }
    // Gỡ căn chỉnh mục tiêu con: quyền xét trên mục tiêu CHA (người gọi đã qua `can_edit` ở trên), nên chủ mục
    // tiêu cha gỡ được cả con mà mình không xem/không sửa được (con ẩn kéo tiến độ, chặn xóa mục tiêu cha).
    let detach = match svc.direct_children(id, &detach_ids).await.map_err(dbe)? {
        Some(k) => k,
        None => return Err(into_resp(bad("Mục tiêu con cần gỡ không hợp lệ (không căn chỉnh trực tiếp vào mục tiêu này)"))),
    };
    qb.push(" WHERE id = ").push_bind(id);
    qb.build().execute(&svc.db).await.map_err(dbe)?;
    svc.detach_children(id, &detach).await.map_err(dbe)?;
    svc.recalc_goal(id).await.map_err(dbe)?;
    if parent_changed {
        if let Some(op) = old_parent {
            svc.recalc_goal(op).await.map_err(dbe)?;
        }
    }
    if owner != g.owner_id {
        let t = s("title").unwrap_or_else(|| g.title.clone());
        svc.notify(&[owner], "goal.assigned", format!("{} giao mục tiêu cho bạn: {t}", svc.name_of(u.id).await), None, id, u.id).await;
    }
    let action = match s("status") {
        Some(v) if v != g.status => format!("goal.{v}"),
        _ => "goal.update".to_string(),
    };
    svc.audit(u.id, &action, "goal", id, format!("Cập nhật mục tiêu: {}", g.title)).await;
    if !detach.is_empty() {
        let actor = svc.name_of(u.id).await;
        for c in &detach {
            // Không kèm tiêu đề mục tiêu cha (chủ mục tiêu con có thể không được xem mục tiêu cha) lẫn tiêu đề con trong nhật ký.
            svc.notify(&[c.owner_id], "goal.unaligned", format!("{actor} đã gỡ căn chỉnh một mục tiêu của bạn khỏi mục tiêu cha"), Some(c.title.clone()), c.id, u.id).await;
            svc.audit(u.id, "goal.detach_child", "goal", id, format!("Gỡ căn chỉnh mục tiêu con #{} khỏi mục tiêu: {}", c.id, g.title)).await;
            emit(&st, "goal.updated", c.id, u.id);
        }
    }
    emit(&st, "goal.updated", id, u.id);
    ok(json!({ "ok": true }))
}

/// Mục rút gọn của mục tiêu con bị ẩn với người xem — chỉ trả cho người sửa được mục tiêu cha.
/// Chỉ gồm thứ thuộc về QUAN HỆ căn chỉnh (ai căn chỉnh vào, trọng số kéo tiến độ cha, kỳ), không có nội dung.
fn hidden_child(c: &Value) -> Value {
    json!({"id": c["id"], "title": HIDDEN_CHILD_TITLE, "hidden": true, "owner_name": c["owner_name"], "weight": c["weight"], "period_name": c["period_name"]})
}

/// Danh sách id mục tiêu con cần gỡ căn chỉnh trong `PUT /api/goals/{id}` (khoá `detach_children`).
/// Khớp `validate({type:'array', of:'int'})` của Node rồi bỏ trùng, bỏ số ≤ 0, tối đa 200.
fn detach_list(b: &Value) -> Result<Vec<i64>, axum::response::Response> {
    match b.get("detach_children") {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(a)) => {
            let mut seen = HashSet::new();
            Ok(a.iter().filter_map(|v| ext::number_of(v).filter(|x| x.fract() == 0.0).map(|x| x as i64)).filter(|x| *x > 0 && seen.insert(*x)).take(200).collect())
        }
        Some(Value::String(s)) if s.is_empty() => Ok(Vec::new()),
        _ => Err(ext::invalid("detach_children", "Mục tiêu con cần gỡ phải là danh sách")),
    }
}

impl GoalService {
    /// Các mục tiêu con (chưa xóa) đang căn chỉnh TRỰC TIẾP vào `parent_id` trong số `ids`; `None` nếu có id
    /// không phải con trực tiếp (không tồn tại, đã xóa, hay thuộc mục tiêu khác — không phân biệt).
    async fn direct_children(&self, parent_id: i64, ids: &[i64]) -> Result<Option<Vec<Goal>>, sqlx::Error> {
        let mut out = Vec::with_capacity(ids.len());
        for cid in ids {
            match self.get(*cid).await? {
                Some(c) if c.parent_id == Some(parent_id) => out.push(c),
                _ => return Ok(None),
            }
        }
        Ok(Some(out))
    }
    /// Gỡ căn chỉnh: đặt `parent_id` của các mục tiêu con về NULL (chỉ khi còn đang trỏ vào `parent_id`).
    /// Nơi gọi tự tính lại tiến độ mục tiêu cha.
    async fn detach_children(&self, parent_id: i64, kids: &[Goal]) -> Result<(), sqlx::Error> {
        for c in kids {
            sqlx::query("UPDATE gl_goals SET parent_id = NULL, updated_at = ? WHERE id = ? AND parent_id = ?")
                .bind(now_str()).bind(c.id).bind(parent_id).execute(&self.db).await?;
        }
        Ok(())
    }
}

/// Bốn đường dẫn mà `main.rs` đang khai proxy tĩnh: Nền thay 4 dòng proxy bằng `.merge(goals::file_routes(svc))`.
pub fn file_routes<S: Clone + Send + Sync + 'static>(svc: GoalService) -> Router<S>
where
    AppState: FromRef<S>,
{
    Router::new()
        .route("/api/goals/scoreboard", get(ext::scoreboard))
        .route("/api/goals/export", get(ext::export))
        .route("/api/goals/import", post(ext::import))
        .route("/api/goals/import/template", get(ext::import_template))
        .layer(Extension(svc))
}

/// Tuyến goals (trừ `file_routes`).
pub fn routes_with<S: Clone + Send + Sync + 'static>(svc: GoalService) -> Router<S>
where
    AppState: FromRef<S>,
{
    Router::new()
        .route("/api/goals/meta", get(meta))
        .route("/api/goals/ext/config", get(ext::config_get).put(ext::config_put))
        .route("/api/goals/periods/{pid}/lock", post(ext::period_lock))
        .route("/api/goals/{id}/viewers", put(ext::viewers_put))
        .route("/api/goals/{id}/links", get(ext::links_get).post(ext::link_add))
        .route("/api/goals/{id}/links/{target}", delete(ext::link_del))
        .route("/api/goals/{id}/review", put(ext::review_put))
        .route("/api/goals/krs/{kid}/tasks", post(ext::task_link))
        .route("/api/goals/krs/{kid}/tasks/{tid}", delete(ext::task_unlink))
        .route("/api/goals/periods", get(periods_list).post(period_create))
        .route("/api/goals/periods/{pid}", put(period_update).delete(period_delete))
        .route("/api/goals/periods/{pid}/status", post(period_status))
        .route("/api/goals/periods/{pid}/copy", post(copy::copy_from))
        .route("/api/goals", get(goals_list).post(goal_create))
        .route("/api/goals/{id}", get(goal_detail).put(goal_update).delete(goal_delete))
        .route("/api/goals/{id}/krs", post(kr_create))
        .route("/api/goals/{id}/checkins", post(goal_checkin))
        .route("/api/goals/krs/{kid}", put(kr_update).delete(kr_delete))
        .route("/api/goals/krs/{kid}/checkins", post(kr_checkin))
        // Dòng 594: bộ chỉ số dùng chung + nhóm chỉ số.
        .route("/api/goals/metric-groups", get(metrics::groups_list).post(metrics::group_create))
        .route("/api/goals/metric-groups/{id}", put(metrics::group_update).delete(metrics::group_delete))
        .route("/api/goals/metrics", get(metrics::metrics_list).post(metrics::metric_create))
        .route("/api/goals/metrics/{id}", put(metrics::metric_update).delete(metrics::metric_delete))
        .layer(Extension(svc))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(period_range("quarter", 2026, Some(2), None).unwrap(), ("2026-04-01".into(), "2026-06-30".into(), "Quý II/2026".into()));
        assert_eq!(period_range("month", 2024, None, Some(2)).unwrap().1, "2024-02-29");
        assert_eq!(period_range("year", 2026, None, None).unwrap().2, "Năm 2026");
        assert!(period_range("quarter", 2026, Some(5), None).is_err());
        assert!(period_range("year", 1999, None, None).is_err());
        assert!(period_range("week", 2026, None, None).is_err());
    }

    #[test]
    fn kr_progress_rules() {
        assert_eq!(kr_value_progress("number", 0.0, 200.0, 50.0), 25.0);
        assert_eq!(kr_value_progress("number", 100.0, 0.0, 40.0), 60.0); // chỉ tiêu giảm
        assert_eq!(kr_value_progress("number", 0.0, 10.0, 99.0), 100.0);
        assert_eq!(kr_value_progress("number", 5.0, 5.0, 5.0), 100.0);
        assert_eq!(kr_value_progress("number", 5.0, 5.0, 4.0), 0.0);
        assert_eq!(kr_value_progress("boolean", 0.0, 1.0, 1.0), 100.0);
        assert_eq!(kr_value_progress("percent", 0.0, 100.0, 33.33), 33.3);
    }

    #[test]
    fn weighted() {
        assert_eq!(weighted_progress(&[]), 0.0);
        assert_eq!(weighted_progress(&[(100.0, 1.0), (0.0, 3.0)]), 25.0);
        assert_eq!(weighted_progress(&[(100.0, 0.0), (50.0, 0.0)]), 75.0);
    }

    #[test]
    fn due() {
        assert_eq!(next_checkin_due("weekly", "active", Some("2026-12-01 09:00:00"), None).unwrap(), "2026-12-08");
        assert!(next_checkin_due("none", "active", None, None).is_none());
        assert!(next_checkin_due("weekly", "done", None, None).is_none());
    }

    #[tokio::test]
    async fn router_builds_without_conflict() {
        let db = mem().await;
        let _r: axum::Router<crate::AppState> = routes_with(GoalService::new(db));
    }

    async fn mem() -> PgPool {
        let p = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for ddl in [
            "CREATE TABLE gl_goals (id INTEGER PRIMARY KEY AUTOINCREMENT, period_id INTEGER, parent_id INTEGER, level TEXT DEFAULT 'personal', department_id INTEGER, owner_id INTEGER, title TEXT, description TEXT, weight REAL DEFAULT 1, progress_mode TEXT DEFAULT 'auto', progress REAL DEFAULT 0, status TEXT DEFAULT 'active', visibility TEXT DEFAULT 'public', created_by INTEGER, updated_at TEXT, deleted_at TEXT)",
            "CREATE TABLE gl_key_results (id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER, kind TEXT DEFAULT 'number', start_value REAL DEFAULT 0, target_value REAL DEFAULT 100, current_value REAL DEFAULT 0, weight REAL DEFAULT 1, auto_tasks INTEGER DEFAULT 0, progress REAL DEFAULT 0, owner_id INTEGER, updated_at TEXT, deleted_at TEXT)",
            "CREATE TABLE gl_kr_tasks (kr_id INTEGER, task_id INTEGER)",
            "CREATE TABLE gl_goal_viewers (goal_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_by INTEGER, created_at TEXT, PRIMARY KEY (goal_id, user_id))",
        ] {
            sqlx::query(ddl).execute(&p).await.unwrap();
        }
        p
    }

    #[tokio::test]
    async fn rollup_to_parent() {
        let db = mem().await;
        sqlx::query("INSERT INTO gl_goals (id, period_id, owner_id, level) VALUES (1,1,1,'org'), (2,1,1,'dept')").execute(&db).await.unwrap();
        sqlx::query("UPDATE gl_goals SET parent_id = 1 WHERE id = 2").execute(&db).await.unwrap();
        sqlx::query("INSERT INTO gl_key_results (id, goal_id, target_value, current_value) VALUES (10, 2, 200, 100)").execute(&db).await.unwrap();
        let svc = GoalService::new(db.clone());
        assert_eq!(svc.recalc_kr(10).await.unwrap(), Some(50.0));
        let g1 = svc.get(1).await.unwrap().unwrap();
        let g2 = svc.get(2).await.unwrap().unwrap();
        assert_eq!(g2.progress, 50.0);
        assert_eq!(g1.progress, 50.0); // lan lên cha
        // chặn vòng: 1 không thể căn chỉnh vào 2 (con của 1)
        assert!(svc.check_parent(None, "org", Some(2), Some(1)).await.is_err());
        // cấp cha không được thấp hơn cấp con
        assert!(svc.check_parent(None, "org", Some(2), None).await.is_err());
        assert!(svc.check_parent(None, "dept", Some(1), None).await.is_ok());
    }

    fn user(id: i64, perms: &[&str]) -> User {
        User { id, username: format!("u{id}"), perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] }
    }

    /// G1: không căn chỉnh được vào mục tiêu cha mà mình không được xem; lỗi y hệt "không tồn tại".
    #[tokio::test]
    async fn parent_must_be_viewable() {
        let db = mem().await;
        // 1: riêng tư của người 1; 2: công khai của người 1; 3: riêng tư của người 1, đã hủy
        sqlx::query("INSERT INTO gl_goals (id, period_id, owner_id, created_by, level, visibility, status) VALUES \
             (1,1,1,1,'personal','private','active'), (2,1,1,1,'personal','public','active'), (3,1,1,1,'personal','private','cancelled')")
            .execute(&db).await.unwrap();
        let svc = GoalService::new(db.clone());
        let (owner, other, admin) = (user(1, &[]), user(2, &[]), user(9, &[PERM_MANAGE]));
        let missing = svc.check_parent(Some(&other), "personal", Some(999), None).await.unwrap_err();
        assert_eq!(missing, (404, "Không tìm thấy mục tiêu cha".to_string()));
        // riêng tư của người khác → y hệt không tồn tại (kể cả khi đã hủy: không lộ 400 "đã bị hủy")
        assert_eq!(svc.check_parent(Some(&other), "personal", Some(1), None).await.unwrap_err(), missing);
        assert_eq!(svc.check_parent(Some(&other), "personal", Some(3), None).await.unwrap_err(), missing);
        // cũng không lộ qua nhánh kiểm vòng / kiểm cấp khi sửa
        sqlx::query("INSERT INTO gl_goals (id, period_id, owner_id, created_by, level, visibility) VALUES (4,1,2,2,'org','private')").execute(&db).await.unwrap();
        assert_eq!(svc.check_parent(Some(&other), "org", Some(1), Some(4)).await.unwrap_err(), missing);
        // chủ mục tiêu, người có goals.manage, mục tiêu công khai: như cũ
        assert!(svc.check_parent(Some(&owner), "personal", Some(1), None).await.is_ok());
        assert!(svc.check_parent(Some(&admin), "personal", Some(1), None).await.is_ok());
        assert!(svc.check_parent(Some(&other), "personal", Some(2), None).await.is_ok());
        assert_eq!(svc.check_parent(Some(&owner), "personal", Some(3), None).await.unwrap_err().0, 400); // đã hủy
        // được chia sẻ riêng thì căn chỉnh được
        sqlx::query("INSERT INTO gl_goal_viewers (goal_id, user_id) VALUES (1, 2)").execute(&db).await.unwrap();
        assert!(svc.check_parent(Some(&other), "personal", Some(1), None).await.is_ok());
        // viewer = None (cha đang có, giữ nguyên): không kiểm quyền xem
        sqlx::query("DELETE FROM gl_goal_viewers").execute(&db).await.unwrap();
        assert!(svc.check_parent(None, "personal", Some(1), Some(4)).await.is_ok());
    }

    /// Lớp phòng thứ hai: con ẩn đã bị cài kéo tiến độ cha; người sửa được cha gỡ nó ra thì tiến độ trở lại.
    #[tokio::test]
    async fn detach_hidden_child_restores_parent() {
        let db = mem().await;
        sqlx::query("INSERT INTO gl_goals (id, period_id, owner_id, created_by, level, visibility, weight, parent_id) VALUES \
             (1,1,1,1,'personal','private',1,NULL), (2,1,2,2,'personal','private',1000,1), (3,1,2,2,'personal','private',1,NULL)")
            .execute(&db).await.unwrap();
        sqlx::query("INSERT INTO gl_key_results (id, goal_id, target_value, current_value, progress) VALUES (10, 1, 100, 80, 80)").execute(&db).await.unwrap();
        let svc = GoalService::new(db.clone());
        svc.recalc_goal(1).await.unwrap();
        assert_eq!(svc.get(1).await.unwrap().unwrap().progress, 0.1); // (80×1 + 0×1000) / 1001
        // id không phải con trực tiếp (mục tiêu khác, không tồn tại, chính nó) → từ chối cả lô, không phân biệt
        assert!(svc.direct_children(1, &[2, 3]).await.unwrap().is_none());
        assert!(svc.direct_children(1, &[999]).await.unwrap().is_none());
        assert!(svc.direct_children(1, &[1]).await.unwrap().is_none());
        let kids = svc.direct_children(1, &[2]).await.unwrap().unwrap();
        assert_eq!(kids.len(), 1);
        svc.detach_children(1, &kids).await.unwrap();
        svc.recalc_goal(1).await.unwrap();
        assert_eq!(svc.get(2).await.unwrap().unwrap().parent_id, None);
        assert_eq!(svc.get(1).await.unwrap().unwrap().progress, 80.0);
        let left: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM gl_goals WHERE parent_id = 1 AND deleted_at IS NULL").fetch_one(&db).await.unwrap();
        assert_eq!(left, 0); // hết chặn xóa
        assert!(svc.direct_children(1, &[2]).await.unwrap().is_none()); // gỡ rồi thì không còn là con
    }

    #[test]
    fn hidden_child_has_no_content() {
        let c: Value = serde_json::from_str(r#"{"id":7,"title":"Bí mật","description":"x","level":"personal","owner_id":2,"owner_name":"B","department_name":"P","progress":42,"confidence":"on_track","status":"active","weight":1000,"period_name":"Quý IV/2026"}"#).unwrap();
        let h = hidden_child(&c);
        let keys: Vec<&str> = h.as_object().unwrap().keys().map(String::as_str).collect();
        let mut sorted = keys.clone();
        sorted.sort();
        assert_eq!(sorted, ["hidden", "id", "owner_name", "period_name", "title", "weight"]);
        assert_eq!(h["id"], 7);
        assert_eq!(h["hidden"], true);
        assert_eq!(h["title"], "Mục tiêu (không có quyền xem)");
        assert_eq!(h["owner_name"], "B");
        assert!(!h.to_string().contains("Bí mật"));
    }

    #[test]
    fn detach_list_rules() {
        let p = |s: &str| detach_list(&serde_json::from_str::<Value>(s).unwrap());
        assert_eq!(p(r#"{}"#).unwrap(), Vec::<i64>::new());
        assert_eq!(p(r#"{"detach_children":null}"#).unwrap(), Vec::<i64>::new());
        assert_eq!(p(r#"{"detach_children":[3,"4",3,0,-1,2.5,"x",null]}"#).unwrap(), vec![3, 4]);
        assert!(p(r#"{"detach_children":5}"#).is_err());
        assert!(p(r#"{"detach_children":{"a":1}}"#).is_err());
    }
}
