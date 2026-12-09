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
    let urow: Option<(i64, String, Option<i64>, i64)> = sqlx::query_as(
        "SELECT id, username, department_id, is_manager \
         FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    let Some((id, username, department_id, is_manager_i)) = urow else {
        return Ok(None);
    };
    let is_manager = is_manager_i != 0;

    // Quyền = hợp quyền của vai trò GÁN TRỰC TIẾP (user_roles) + vai trò THỪA HƯỞNG qua nhóm
    // người dùng (user_group_*). Vai trò admin KHÔNG bao giờ thừa hưởng qua nhóm (`r.code <> 'admin'`)
    // ⇒ là thành viên nhóm không thể lên admin. Khớp `rbac.js::loadUser`.
    let perm_rows: Vec<(String,)> = sqlx::query_as(
        "WITH role_ids AS ( \
             SELECT role_id FROM user_roles WHERE user_id = ? \
             UNION \
             SELECT gr.role_id \
               FROM user_group_members m \
               JOIN user_groups g      ON g.id = m.group_id AND g.deleted_at IS NULL \
               JOIN user_group_roles gr ON gr.group_id = m.group_id \
               JOIN roles r             ON r.id = gr.role_id \
              WHERE m.user_id = ? AND r.code <> 'admin' \
         ) \
         SELECT DISTINCT rp.perm_code \
           FROM role_ids ri \
           JOIN role_permissions rp ON rp.role_id = ri.role_id",
    )
    .bind(id)
    .bind(id)
    .fetch_all(pool)
    .await?;

    let perms: Vec<Perm> = perm_rows.into_iter().map(|r| r.0).collect();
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
