//! attendance — Chấm công – Phân ca (`/api/attendance/*`), khớp `server/modules/attendance`.
//! Bảng `att_*` (migration 0018). Nền ("Clone Base") sở hữu `main.rs`: thêm `mod attendance;`, gọi
//! `attendance::seed_perms(&db)` + `attendance::seed_data(&db)` lúc khởi động và `.merge(attendance::routes_with(db))`.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `User::can(attendance.*)`; (2) per-object — `Svc::can_view_user`,
//! `can_schedule_group`, người duyệt (`approver_id`) của từng đề xuất; admin KHÔNG vượt quyền người duyệt được chỉ định
//! ngoài `decide()` theo Node (admin được duyệt thay).

pub mod engine;
pub mod svc;
mod r_core;
mod r_ext;
mod r_requests;

use axum::{Extension, Router};
use sqlx::SqlitePool;

pub use svc::Svc;

const PERMS: [(&str, &str); 4] = [
    (svc::PERM_MANAGE, "Quản lý chấm công: danh mục ca, thiết lập IP, nhập dữ liệu máy chấm công, chốt và duyệt bảng công tháng (Phòng HCTH)"),
    (svc::PERM_SCHEDULE, "Phân ca làm việc cho nhóm/nhân sự mình phụ trách (VD: lịch trực bảo vệ), duyệt đổi ca"),
    (svc::PERM_VIEW_ALL, "Xem bảng công toàn cơ quan"),
    (svc::PERM_PROXY, "Chấm công hộ cho nhân sự mình phụ trách (ghi rõ lý do)"),
];

/// Quyền + gán mặc định theo vai trò (`roleDefaults` của Node).
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    for (code, name) in PERMS {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'attendance', ?)").bind(code).bind(name).execute(db).await?;
    }
    let defaults: [(&str, &[&str]); 3] = [
        ("director", &[svc::PERM_VIEW_ALL]),
        ("hr", &[svc::PERM_MANAGE, svc::PERM_SCHEDULE, svc::PERM_PROXY]),
        ("manager", &[svc::PERM_SCHEDULE, svc::PERM_PROXY]),
    ];
    for (role, perms) in defaults {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(*p).bind(role).execute(db).await?;
        }
    }
    Ok(())
}

/// Gộp route (merge, không nest). Tĩnh trước `{id}` trong từng nhóm; mỗi file tự khai đủ phương thức.
pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    Router::new().merge(r_core::routes()).merge(r_requests::routes()).merge(r_ext::routes()).layer(Extension(Svc::new(db)))
}
