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
pub mod config;
pub mod db;
pub mod migrate;
pub mod rbac;
pub mod seed;

// Re-export các kiểu hạ tầng để binary (platform-web) dùng qua `platform_core::`
// mà không phải khai báo trực tiếp sqlx/redis — giữ platform-core là nơi sở hữu hạ tầng.
pub use redis::aio::MultiplexedConnection as RedisConn;
pub use sqlx::PgPool;

/// Chuỗi quyền, ví dụ `"tasks.view_all"`. admin giữ wildcard `"*"`.
pub type Perm = String;

/// Người dùng đã xác thực (rút gọn — sẽ mở rộng với phòng ban, nhóm, data-scope).
#[derive(Debug, Clone)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub perms: Vec<Perm>,
    /// admin có quyền `"*"`.
    pub is_admin: bool,
}

impl User {
    /// Kiểm quyền **per-request**. admin (`"*"`) có mọi quyền.
    ///
    /// Đây là tầng kiểm quyền thứ nhất; kiểm **per-object** (entity-registry /
    /// query-scoping) là tầng thứ hai, thêm ở bước Core.
    pub fn can(&self, perm: &str) -> bool {
        self.is_admin || self.perms.iter().any(|p| p == perm)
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

    #[test]
    fn admin_has_all_perms() {
        let admin = User { id: 1, username: "admin".into(), perms: vec![], is_admin: true };
        assert!(admin.can("tasks.view_all"));
    }

    #[test]
    fn user_only_has_granted_perms() {
        let u = User {
            id: 2,
            username: "clerk".into(),
            perms: vec!["docs.view".into()],
            is_admin: false,
        };
        assert!(u.can("docs.view"));
        assert!(!u.can("docs.delete"));
    }
}
