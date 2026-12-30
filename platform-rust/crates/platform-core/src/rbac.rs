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
use std::collections::{HashMap, HashSet};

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

    // Vai trò đang có hiệu lực: GÁN TRỰC TIẾP (user_roles) + THỪA HƯỞNG qua nhóm người dùng (user_group_*).
    // Vai trò admin KHÔNG bao giờ thừa hưởng qua nhóm (`r.code <> 'admin'`) và quyền `*` cũng không (kể cả
    // vai trò tùy chỉnh mang `*`) ⇒ là thành viên nhóm không thể lên admin.
    // Chặt hơn Node: nhóm chưa tới ngày hoạt động hoặc đã hết thời hạn thì không còn cấp quyền.
    let grants: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT ur.role_id, 0 FROM user_roles ur WHERE ur.user_id = ? \
         UNION \
         SELECT r.id, 1 \
           FROM user_group_members m \
           JOIN user_groups g       ON g.id = m.group_id AND g.deleted_at IS NULL \
           JOIN user_group_roles gr ON gr.group_id = m.group_id \
           JOIN roles r             ON r.id = gr.role_id \
          WHERE m.user_id = ? AND r.code <> 'admin' \
            AND (g.start_date IS NULL OR g.start_date = '' OR substr(g.start_date,1,10) <= date('now','localtime')) \
            AND (g.end_date IS NULL OR g.end_date = '' OR substr(g.end_date,1,10) >= date('now','localtime'))",
    )
    .bind(id)
    .bind(id)
    .fetch_all(pool)
    .await?;
    let perm_rows = role_perms(pool, &grants).await?;

    let mut perms: Vec<Perm> = perm_rows.into_iter().collect();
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
    let mut managed_dept_ids = scope::managed_dept_ids(pool, id, is_manager, department_id).await?;
    let mut direct_report_ids = scope::direct_report_ids(pool, id).await?;
    // Phạm vi quản lý khai trên vai trò: chỉ CỘNG THÊM vào phạm vi theo sơ đồ tổ chức. Khách không được cộng.
    if account_type.as_deref() != Some("guest") {
        add_role_scopes(pool, &grants, id, department_id, &mut managed_dept_ids, &mut direct_report_ids).await?;
    }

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

/// Số cấp tối đa của một chuỗi vai trò cha – con (tính cả vai trò gốc).
pub const MAX_ROLE_DEPTH: usize = 10;

/// Chuỗi tổ tiên của `role` (gần nhất trước). `Err` khi có vòng lặp, quá sâu, hoặc cha không còn tồn tại.
/// `parents`: mọi vai trò đang có → vai trò cha của nó.
pub fn role_ancestors(role: i64, parents: &HashMap<i64, Option<i64>>) -> Result<Vec<i64>, RoleTreeError> {
    let mut chain = Vec::new();
    let mut cur = parents.get(&role).copied().flatten();
    while let Some(p) = cur {
        if p == role || chain.contains(&p) {
            return Err(RoleTreeError::Cycle);
        }
        if !parents.contains_key(&p) {
            return Err(RoleTreeError::MissingParent);
        }
        chain.push(p);
        if chain.len() >= MAX_ROLE_DEPTH {
            return Err(RoleTreeError::TooDeep);
        }
        cur = parents[&p];
    }
    Ok(chain)
}

#[derive(Debug, PartialEq, Eq)]
pub enum RoleTreeError {
    Cycle,
    TooDeep,
    MissingParent,
}

/// Quyền có trong `child` mà `parent` không có (`*` ở cha bao trùm mọi quyền).
pub fn excess_perms(child: &HashSet<Perm>, parent: &HashSet<Perm>) -> Vec<Perm> {
    if parent.contains("*") {
        return Vec::new();
    }
    let mut v: Vec<Perm> = child.difference(parent).cloned().collect();
    v.sort();
    v
}

/// Hợp quyền của các vai trò được cấp. Vai trò có cha chỉ còn những quyền mà MỌI vai trò tổ tiên cũng có:
/// API đã từ chối khi gán sai, nhưng seed lúc khởi động và Node vẫn ghi thẳng bảng `role_permissions`.
/// Cây hỏng (vòng, quá sâu, mất cha) ⇒ vai trò đó không cấp quyền nào.
async fn role_perms(pool: &PgPool, grants: &[(i64, i64)]) -> Result<HashSet<Perm>, sqlx::Error> {
    let parents: HashMap<i64, Option<i64>> =
        sqlx::query_as::<_, (i64, Option<i64>)>("SELECT id, parent_role_id FROM roles").fetch_all(pool).await?.into_iter().collect();
    let mut cache: HashMap<i64, HashSet<Perm>> = HashMap::new();
    let mut out = HashSet::new();
    for &(role, via_group) in grants {
        let chain = role_ancestors(role, &parents);
        let ids = std::iter::once(role).chain(chain.iter().flatten().copied());
        for r in ids {
            if !cache.contains_key(&r) {
                let p: Vec<String> = sqlx::query_scalar("SELECT perm_code FROM role_permissions WHERE role_id = ?").bind(r).fetch_all(pool).await?;
                cache.insert(r, p.into_iter().collect());
            }
        }
        let Ok(chain) = chain else { continue };
        for p in &cache[&role] {
            if via_group != 0 && p == "*" {
                continue;
            }
            if chain.iter().all(|a| cache[a].contains("*") || cache[a].contains(p)) {
                out.insert(p.clone());
            }
        }
    }
    Ok(out)
}

/// Cộng phạm vi quản lý khai trên vai trò: phòng (gồm phòng con) và từng người.
async fn add_role_scopes(
    pool: &PgPool,
    grants: &[(i64, i64)],
    user_id: i64,
    department_id: Option<i64>,
    depts: &mut Vec<i64>,
    people: &mut Vec<i64>,
) -> Result<(), sqlx::Error> {
    let mut roots = Vec::new();
    for &(role, _) in grants {
        let rows: Vec<(String, i64)> = sqlx::query_as(
            "SELECT kind, target_id FROM role_manage_scopes s WHERE role_id = ? \
             AND (kind <> 'user' OR EXISTS (SELECT 1 FROM users u WHERE u.id = s.target_id AND u.deleted_at IS NULL))",
        )
        .bind(role)
        .fetch_all(pool)
        .await?;
        for (kind, target) in rows {
            match kind.as_str() {
                "own_department" => roots.extend(department_id),
                "department" => roots.push(target),
                "user" if target != user_id && !people.contains(&target) => people.push(target),
                _ => {}
            }
        }
    }
    if !roots.is_empty() {
        let tree = scope::dept_tree(pool).await?;
        roots.retain(|r| tree.iter().any(|d| d.id == *r));
        for d in scope::with_descendants(&roots, &tree) {
            if !depts.contains(&d) {
                depts.push(d);
            }
        }
    }
    Ok(())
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
    fn role_chain_rejects_cycles_depth_and_dangling_parent() {
        let tree = |pairs: &[(i64, Option<i64>)]| pairs.iter().copied().collect::<HashMap<_, _>>();
        assert_eq!(role_ancestors(3, &tree(&[(1, None), (2, Some(1)), (3, Some(2))])), Ok(vec![2, 1]));
        assert_eq!(role_ancestors(1, &tree(&[(1, Some(1))])), Err(RoleTreeError::Cycle));
        assert_eq!(role_ancestors(1, &tree(&[(1, Some(2)), (2, Some(3)), (3, Some(1))])), Err(RoleTreeError::Cycle));
        assert_eq!(role_ancestors(1, &tree(&[(1, Some(9))])), Err(RoleTreeError::MissingParent));
        let long: HashMap<i64, Option<i64>> = (1..=11).map(|i| (i, (i > 1).then(|| i - 1))).collect();
        assert!(role_ancestors(MAX_ROLE_DEPTH as i64, &long).is_ok(), "đúng 10 cấp");
        assert_eq!(role_ancestors(11, &long), Err(RoleTreeError::TooDeep));
    }

    #[test]
    fn excess_is_what_parent_lacks() {
        let set = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<HashSet<_>>();
        assert_eq!(excess_perms(&set(&["a", "b"]), &set(&["a"])), vec!["b"]);
        assert!(excess_perms(&set(&["a", "b"]), &set(&["*"])).is_empty());
        assert_eq!(excess_perms(&set(&["*"]), &set(&["a"])), vec!["*"]);
    }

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