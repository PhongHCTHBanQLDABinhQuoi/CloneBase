//! rbac — nạp người dùng + quyền (tầng kiểm quyền **per-request**).
//!
//! Port từ `server/core/rbac.js`. Quyền của user = hợp của tất cả permission thuộc
//! các role user được gán: users → user_roles → role_permissions → permissions.
//! Nếu trong tập quyền có `"*"` ⇒ `is_admin = true` (toàn quyền).
//!
//! Tầng kiểm quyền **per-object** (entity-registry / query-scoping: `canView`/`inScope`
//! theo phòng ban, chủ sở hữu…) là tầng thứ hai, thêm cùng từng module nghiệp vụ.

use crate::{scope, Perm, User};
use crate::PgPool;

/// Nạp `User` đã xác thực theo `user_id`. Trả `None` nếu không có / đã xoá / không `status='active'`.
/// Gộp quyền qua các role được gán; nạp thêm phạm vi quản lý (per-object data-scope) để lọc dữ liệu
/// theo phòng ban / quản lý trực tiếp. Neo theo cột Node: `status`, `deleted_at`, `is_manager` INTEGER.
pub async fn load_user(pool: &PgPool, user_id: i64) -> Result<Option<User>, sqlx::Error> {
    let urow: Option<(i64, String, Option<i64>, i64, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT id, username, department_id, is_manager, account_type, allowed_modules \
         FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    let Some((id, username, department_id, is_manager_i, account_type, allowed_raw)) = urow else {
        return Ok(None);
    };
    let is_manager = is_manager_i != 0;

    // Quyền = hợp quyền của vai trò GÁN TRỰC TIẾP (user_roles) + vai trò THỪA HƯỞNG qua nhóm
    // người dùng (user_group_*). Vai trò admin KHÔNG bao giờ thừa hưởng qua nhóm (`r.code <> 'admin'`)
    // và quyền `*` cũng không (kể cả vai trò tùy chỉnh mang `*`) ⇒ là thành viên nhóm không thể lên admin.
    // Chặt hơn Node: nhóm chưa tới ngày hoạt động hoặc đã hết thời hạn thì không còn cấp quyền.
    let perm_rows: Vec<(String,)> = sqlx::query_as(
        "SELECT rp.perm_code FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id WHERE ur.user_id = ? \
         UNION \
         SELECT rp.perm_code \
           FROM user_group_members m \
           JOIN user_groups g       ON g.id = m.group_id AND g.deleted_at IS NULL \
           JOIN user_group_roles gr ON gr.group_id = m.group_id \
           JOIN roles r             ON r.id = gr.role_id \
           JOIN role_permissions rp ON rp.role_id = r.id \
          WHERE m.user_id = ? AND r.code <> 'admin' AND rp.perm_code <> '*' \
            AND (g.start_date IS NULL OR g.start_date = '' OR substr(g.start_date,1,10) <= date('now','localtime')) \
            AND (g.end_date IS NULL OR g.end_date = '' OR substr(g.end_date,1,10) >= date('now','localtime'))",
    )
    .bind(id)
    .bind(id)
    .fetch_all(pool)
    .await?;

    let mut perms: Vec<Perm> = perm_rows.into_iter().map(|r| r.0).collect();
    // Tài khoản khách (tư vấn, nhà thầu): chỉ giữ quyền thuộc phân hệ được phép, KHÔNG BAO GIỜ có `*` — khớp
    // `rbac.js::loadUser`. Trước WAVE 8.7 bản Rust bỏ qua bước này nên khách mang nguyên quyền của vai trò.
    if account_type.as_deref() == Some("guest") {
        let allowed = guest_allowed_modules(allowed_raw.as_deref());
        let mods: Vec<(String, Option<String>)> = sqlx::query_as("SELECT code, module FROM permissions")
            .fetch_all(pool)
            .await
            .unwrap_or_default();
        perms.retain(|p| guest_keeps_perm(p, &allowed, &mods));
    }
    let is_admin = perms.iter().any(|p| p == "*");

    // Phạm vi quản lý per-object: phòng mình quản lý (+ phòng con) và cấp dưới trực tiếp.
    let managed_dept_ids = scope::managed_dept_ids(pool, id, is_manager, department_id).await?;
    let direct_report_ids = scope::direct_report_ids(pool, id).await?;

    Ok(Some(User {
        id,
        username,
        perms,
        is_admin,
        department_id,
        is_manager,
        managed_dept_ids,
        direct_report_ids,
    }))
}

/// Phân hệ tài khoản khách KHÔNG BAO GIỜ được dùng, kể cả khi lỡ cấu hình (khớp `GUEST_BLOCKED_MODULES` của Node).
pub const GUEST_BLOCKED_MODULES: &[&str] =
    &["admin", "hrm", "payroll", "kpi", "dashboard", "attendance", "onboarding", "delegation", "recruit", "training", "automation"];

/// Đọc `users.allowed_modules` (mảng JSON) → danh sách phân hệ khách được dùng, đã bỏ các phân hệ bị cấm.
pub fn guest_allowed_modules(raw: Option<&str>) -> Vec<String> {
    let list: Vec<serde_json::Value> = raw.and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    list.into_iter()
        .filter_map(|v| match v {
            serde_json::Value::String(s) => Some(s),
            serde_json::Value::Number(n) => Some(n.to_string()),
            _ => None,
        })
        .filter(|m| !GUEST_BLOCKED_MODULES.contains(&m.as_str()))
        .collect()
}

/// Khách có giữ quyền `perm` không: phân hệ của quyền (cột `permissions.module`, thiếu thì lấy tiền tố trước dấu
/// chấm) phải nằm trong danh sách được phép; `*` luôn bị bỏ.
pub fn guest_keeps_perm(perm: &str, allowed: &[String], perm_modules: &[(String, Option<String>)]) -> bool {
    if perm == "*" {
        return false;
    }
    let module = perm_modules
        .iter()
        .find(|(code, _)| code == perm)
        .and_then(|(_, m)| m.clone())
        .filter(|m| !m.is_empty())
        .unwrap_or_else(|| perm.split('.').next().unwrap_or("").to_string());
    allowed.iter().any(|a| *a == module)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guest_modules_drop_blocked_and_garbage() {
        assert_eq!(guest_allowed_modules(Some(r#"["news","hrm","tasks","admin"]"#)), vec!["news", "tasks"]);
        assert!(guest_allowed_modules(Some("khong-phai-json")).is_empty());
        assert!(guest_allowed_modules(None).is_empty());
    }

    #[test]
    fn guest_never_keeps_star_or_foreign_module_perms() {
        let allowed = vec!["news".to_string(), "tasks".to_string()];
        let mods = vec![("news.view".to_string(), Some("news".to_string())), ("x.special".to_string(), Some("tasks".to_string()))];
        assert!(!guest_keeps_perm("*", &allowed, &mods));
        assert!(guest_keeps_perm("news.view", &allowed, &mods));
        assert!(guest_keeps_perm("x.special", &allowed, &mods), "theo cột module, không theo tiền tố");
        assert!(guest_keeps_perm("tasks.manage", &allowed, &mods), "không có trong bảng ⇒ theo tiền tố");
        assert!(!guest_keeps_perm("hrm.view_all", &allowed, &mods));
    }
}