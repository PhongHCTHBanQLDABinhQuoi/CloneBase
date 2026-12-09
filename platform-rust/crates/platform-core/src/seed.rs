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
pub async fn seed_system_roles(pool: &PgPool) -> Result<(), sqlx::Error> {
    for (code, name) in SYSTEM_ROLES {
        sqlx::query(
            "INSERT INTO roles (code, name, is_system) VALUES ($1, $2, TRUE) \
             ON CONFLICT (code) DO NOTHING",
        )
        .bind(code)
        .bind(name)
        .execute(pool)
        .await?;
    }

    sqlx::query(
        "INSERT INTO permissions (code, description) VALUES ('*', 'Toàn quyền (wildcard)') \
         ON CONFLICT (code) DO NOTHING",
    )
    .execute(pool)
    .await?;

    // Gán '*' cho admin (chọn id qua code để không phụ thuộc thứ tự sinh khoá).
    sqlx::query(
        "INSERT INTO role_permissions (role_id, permission_id) \
         SELECT r.id, p.id FROM roles r, permissions p \
         WHERE r.code = 'admin' AND p.code = '*' \
         ON CONFLICT DO NOTHING",
    )
    .execute(pool)
    .await?;

    Ok(())
}
