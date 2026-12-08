//! rbac — nạp người dùng + quyền (tầng kiểm quyền **per-request**).
//!
//! Port từ `server/core/rbac.js`. Quyền của user = hợp của tất cả permission thuộc
//! các role user được gán: users → user_roles → role_permissions → permissions.
//! Nếu trong tập quyền có `"*"` ⇒ `is_admin = true` (toàn quyền).
//!
//! Tầng kiểm quyền **per-object** (entity-registry / query-scoping: `canView`/`inScope`
//! theo phòng ban, chủ sở hữu…) là tầng thứ hai, thêm cùng từng module nghiệp vụ.

use crate::{scope, Perm, User};
use sqlx::PgPool;

/// Nạp `User` đã xác thực theo `user_id`. Trả `None` nếu không có hoặc đã bị khoá
/// (`is_active = false`). Gộp quyền qua các role được gán; nạp thêm phạm vi quản lý
/// (per-object data-scope) để lọc dữ liệu theo phòng ban / quản lý trực tiếp.
pub async fn load_user(pool: &PgPool, user_id: i64) -> Result<Option<User>, sqlx::Error> {
    let urow: Option<(i64, String, Option<i64>, bool)> = sqlx::query_as(
        "SELECT id, username, department_id, is_manager \
         FROM users WHERE id = $1 AND is_active = TRUE",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    let Some((id, username, department_id, is_manager)) = urow else {
        return Ok(None);
    };

    let perm_rows: Vec<(String,)> = sqlx::query_as(
        "SELECT DISTINCT p.code \
         FROM user_roles ur \
         JOIN role_permissions rp ON rp.role_id = ur.role_id \
         JOIN permissions p        ON p.id = rp.permission_id \
         WHERE ur.user_id = $1",
    )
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
