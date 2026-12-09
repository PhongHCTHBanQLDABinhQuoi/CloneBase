//! seed — gieo dữ liệu hệ thống bắt buộc (idempotent).
//!
//! Chạy sau migration mỗi lần khởi động (xem platform-web/main.rs). Tạo 6 vai trò
//! hệ thống + quyền `"*"` và gán cho `admin`. Dùng `ON CONFLICT DO NOTHING` nên chạy
//! lại nhiều lần vẫn an toàn. KHÔNG tạo user admin ở đây — việc tạo admin đầu tiên
//! (sinh mật khẩu ngẫu nhiên, ghi file một lần) làm ở bước tiếp theo, giống Node.

use crate::PgPool;

/// Vai trò hệ thống, khớp bản Node (`server/core/rbac.js`): admin/director/manager/hr/clerk/staff.
const SYSTEM_ROLES: &[(&str, &str)] = &[
    ("admin", "Quản trị hệ thống"),
    ("director", "Giám đốc / Phó Giám đốc"),
    ("manager", "Trưởng/Phó phòng"),
    ("hr", "Nhân sự"),
    ("clerk", "Văn thư"),
    ("staff", "Nhân viên"),
];

/// Gieo 6 vai trò hệ thống + quyền `"*"`, gán `"*"` cho `admin`. Idempotent.
///
/// Neo theo lược đồ Node (SQLite): `roles(code,name,is_system)`, `permissions(code PK,module,name)`,
/// `role_permissions(role_id, perm_code)` — KHÔNG có bảng nối qua `permissions.id`. `is_system`/cờ là
/// INTEGER 0/1. Ở giai đoạn chuyển tiếp Node thường đã gieo sẵn ⇒ các câu này phần lớn no-op.
pub async fn seed_system_roles(pool: &PgPool) -> Result<(), sqlx::Error> {
    for (code, name) in SYSTEM_ROLES {
        sqlx::query(
            "INSERT INTO roles (code, name, is_system, created_at) \
             VALUES (?, ?, 1, datetime('now','localtime')) \
             ON CONFLICT(code) DO NOTHING",
        )
        .bind(code)
        .bind(name)
        .execute(pool)
        .await?;
    }

    sqlx::query(
        "INSERT INTO permissions (code, module, name, description) \
         VALUES ('*', 'core', 'Toàn quyền', 'Toàn quyền (wildcard)') \
         ON CONFLICT(code) DO NOTHING",
    )
    .execute(pool)
    .await?;

    // Gán '*' cho admin qua `perm_code` (khớp Node). PK(role_id, perm_code) ⇒ chạy lại an toàn.
    sqlx::query(
        "INSERT INTO role_permissions (role_id, perm_code) \
         SELECT r.id, '*' FROM roles r WHERE r.code = 'admin' \
         ON CONFLICT DO NOTHING",
    )
    .execute(pool)
    .await?;

    Ok(())
}
