//! platform-core — nền tảng dùng chung cho bql-platform.
//!
//! Chứa các hợp đồng (contract) cốt lõi được port từ `server/core/` của bản Node
//! (CloneBase): config, db, cache, auth, rbac, entity-registry, audit, notify, files,
//! mail, scheduler, webhooks, api-tokens. Xem `docs/00-PHASE1-NEN-TANG.md`.
//!
//! Hiện có: config + db (PostgreSQL/sqlx) + cache (Redis). Các service còn lại thêm dần.

pub mod auth;
pub mod bootstrap;
pub mod cache;
pub mod cau_hinh;
pub mod co_quan_moi;
pub mod config;
pub mod db;
pub mod entity;
pub mod files;
pub mod migrate;
pub mod rbac;
pub mod scope;
pub mod security;
pub mod seed;

// Re-export các kiểu hạ tầng để binary (platform-web) dùng qua `platform_core::`
// mà không phải khai báo trực tiếp sqlx/redis — giữ platform-core là nơi sở hữu hạ tầng.
pub use redis::aio::MultiplexedConnection as RedisConn;
/// Pool CSDL dùng chung. Giai đoạn chuyển tiếp = **SQLite** (chung tệp app.db với Node); tên `PgPool`
/// giữ tạm để ít phải sửa chữ ký khắp nơi, sẽ đổi tên ở bước dọn dẹp (docs/02-CHUYEN-SQLITE.md).
pub type PgPool = sqlx::SqlitePool;

/// Chuỗi quyền, ví dụ `"tasks.view_all"`. admin giữ wildcard `"*"`.
pub type Perm = String;

/// Người dùng đã xác thực, kèm phạm vi dữ liệu (data-scope) theo phòng ban.
#[derive(Debug, Clone)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub perms: Vec<Perm>,
    /// admin có quyền `"*"`.
    pub is_admin: bool,
    /// Phòng ban của người dùng (nếu có).
    pub department_id: Option<i64>,
    /// Là người quản lý (trưởng/phó phòng…).
    pub is_manager: bool,
    /// Id các phòng người này quản lý (gồm phòng con) — xem [`scope::managed_dept_ids`].
    pub managed_dept_ids: Vec<i64>,
    /// Id nhân sự do người này là quản lý trực tiếp.
    pub direct_report_ids: Vec<i64>,
}

impl User {
    /// Kiểm quyền **per-request** (tầng thứ nhất). admin (`"*"`) có mọi quyền.
    pub fn can(&self, perm: &str) -> bool {
        self.is_admin || self.perms.iter().any(|p| p == perm)
    }

    /// Kiểm **per-object** (tầng thứ hai): người này có quản lý `other` không?
    /// admin luôn đúng; đúng nếu phòng của `other` nằm trong phạm vi quản lý, hoặc `other` khai
    /// báo quản lý trực tiếp là người này. Khớp `manages` của `rbac.js`.
    pub fn manages(&self, other_department_id: Option<i64>, other_manager_id: Option<i64>) -> bool {
        if self.is_admin {
            return true;
        }
        if let Some(d) = other_department_id {
            if self.managed_dept_ids.contains(&d) {
                return true;
            }
        }
        other_manager_id == Some(self.id)
    }
}

/// Hợp đồng một module nghiệp vụ.
///
/// Ánh xạ từ contract ở `server/core/modules.js` của bản Node, nhưng đăng ký
/// **compile-time** (không auto-require động) để an toàn hơn.
pub trait Module: Send + Sync {
    /// Định danh module, ví dụ `"kpi"` → routes gắn tại `/api/kpi`.
    fn id(&self) -> &str;
    /// Danh sách quyền module này khai báo.
    fn permissions(&self) -> &[Perm];
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(id: i64, perms: Vec<Perm>, is_admin: bool) -> User {
        User {
            id,
            username: format!("u{id}"),
            perms,
            is_admin,
            department_id: None,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }

    #[test]
    fn admin_has_all_perms() {
        assert!(mk(1, vec![], true).can("tasks.view_all"));
    }

    #[test]
    fn user_only_has_granted_perms() {
        let u = mk(2, vec!["docs.view".into()], false);
        assert!(u.can("docs.view"));
        assert!(!u.can("docs.delete"));
    }

    #[test]
    fn manages_by_dept_or_direct_report() {
        let mut m = mk(10, vec![], false);
        m.managed_dept_ids = vec![3, 4];
        // Quản lý người thuộc phòng 4.
        assert!(m.manages(Some(4), None));
        // Không quản lý người phòng 9.
        assert!(!m.manages(Some(9), None));
        // Quản lý trực tiếp (manager_id = 10) dù khác phòng.
        assert!(m.manages(Some(9), Some(10)));
        // admin quản lý tất cả.
        assert!(mk(1, vec![], true).manages(Some(999), None));
    }
}
