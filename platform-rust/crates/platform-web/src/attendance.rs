//! attendance — Chấm công – Phân ca (`/api/attendance/*`), khớp `server/modules/attendance`.
//! Bảng `att_*` (migration 0018). Nền ("Clone Base") sở hữu `main.rs`: thêm `mod attendance;`, gọi
//! `attendance::seed_perms(&db)` + `attendance::seed_data(&db)` lúc khởi động, `.merge(attendance::routes_with(db))` và đăng ký thực thể
//! `registry.register("attendance_correction", Arc::new(attendance::CorrectionEntity(attendance::Svc::new(db))))`.
//!
//! Kiểm quyền 2 lớp: (1) per-request — `User::can(attendance.*)`; (2) per-object — `Svc::can_view_user`,
//! `can_schedule_group`, người duyệt (`approver_id`) của từng đề xuất; admin KHÔNG vượt quyền người duyệt được chỉ định
//! ngoài `decide()` theo Node (admin được duyệt thay).

pub mod engine;
pub mod svc;
mod r_core;
mod r_ext;
mod r_requests;

use async_trait::async_trait;
use axum::{Extension, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use sqlx::SqlitePool;

pub use svc::Svc;

const PERMS: [(&str, &str); 4] = [
    (svc::PERM_MANAGE, "Quản lý chấm công: danh mục ca, thiết lập IP, nhập dữ liệu máy chấm công, chốt và duyệt bảng công tháng (Phòng HCTH)"),
    (svc::PERM_SCHEDULE, "Phân ca làm việc cho nhóm/nhân sự mình phụ trách (VD: lịch trực bảo vệ), duyệt đổi ca"),
    (svc::PERM_VIEW_ALL, "Xem bảng công toàn cơ quan"),
    (svc::PERM_PROXY, "Chấm công hộ cho nhân sự mình phụ trách (ghi rõ lý do)"),
];

// ── Entity per-object ─────────────────────────────────────────────────────────────────────────
/// Thực thể `attendance_correction` (đính kèm/bình luận trên đề xuất chấm công), sao y `entities.register` của Node:
/// xem = người đề xuất, người duyệt hoặc người có phạm vi xem bảng công của người đề xuất; đính kèm = chỉ hai người đầu.
pub struct CorrectionEntity(pub Svc);

impl CorrectionEntity {
    /// (user_id, approver_id) của đề xuất còn hiệu lực.
    async fn parties(&self, id: i64) -> Option<(i64, Option<i64>)> {
        sqlx::query_as("SELECT user_id, approver_id FROM att_corrections WHERE id = ? AND deleted_at IS NULL").bind(id).fetch_optional(&self.0.db).await.ok().flatten()
    }
}

#[async_trait]
impl EntityAccess for CorrectionEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match self.parties(id).await {
            Some((owner, approver)) => owner == user.id || approver == Some(user.id) || self.0.can_view_user(user, owner).await,
            None => false,
        }
    }
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        matches!(self.parties(id).await, Some((owner, approver)) if owner == user.id || approver == Some(user.id))
    }
}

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
    Router::new().merge(r_core::routes()).merge(r_requests::routes()).merge(r_ext::routes()).layer(Extension(Svc::new(db))).layer(axum::middleware::from_fn(peer_ip))
}

/// Địa chỉ máy chấm công như `req.ip` của Node: chỉ tin `X-Forwarded-For`/`X-Real-IP` khi `TRUST_PROXY=true`; ngược lại
/// bỏ header do máy khách tự gửi (chống giả mạo để vượt giới hạn dải IP) và lấy địa chỉ kết nối.
/// Cần `main.rs` phục vụ bằng `into_make_service_with_connect_info::<SocketAddr>()`; thiếu thì IP rỗng (bị chặn nếu có giới hạn IP).
async fn peer_ip(mut req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    if std::env::var("TRUST_PROXY").as_deref() != Ok("true") {
        let peer = req.extensions().get::<axum::extract::ConnectInfo<std::net::SocketAddr>>().map(|c| c.0.ip().to_string());
        let headers = req.headers_mut();
        headers.remove("x-forwarded-for");
        headers.remove("x-real-ip");
        if let Some(v) = peer.and_then(|ip| ip.parse().ok()) {
            headers.insert("x-forwarded-for", v);
        }
    }
    next.run(req).await
}

/// Dữ liệu khởi tạo giống `seed(ctx)` của Node: ca mẫu, thiết lập mặc định, nhóm "Tổ Bảo vệ" (nếu có nhân sự `support_kind = 'guard'`).
/// Idempotent — gọi lúc khởi động được nhiều lần.
pub async fn seed_data(db: &SqlitePool) -> Result<(), sqlx::Error> {
    use crate::tables_svc::now_ts;
    let t = now_ts();
    // (code, name, start, end, break_start, break_end, work_units, color, is_default, note)
    type Seed = (&'static str, &'static str, &'static str, &'static str, Option<&'static str>, Option<&'static str>, f64, &'static str, i64, &'static str);
    let shifts: [Seed; 6] = [
        ("HC", "Ca hành chính", "07:30", "17:00", Some("11:30"), Some("13:00"), 1.0, "blue", 1, "Thứ Hai – Thứ Sáu: sáng 07:30–11:30, chiều 13:00–17:00 (Nội quy cơ quan – QĐ 14/QĐ-BQLDA-HCTH, Điều 3). Ca mặc định cho mọi người vào ngày làm việc."),
        ("HCS", "Ca hành chính sáng", "07:30", "11:30", None, None, 0.5, "cyan", 0, "Nửa ngày buổi sáng."),
        ("HCC", "Ca hành chính chiều", "13:00", "17:00", None, None, 0.5, "cyan", 0, "Nửa ngày buổi chiều."),
        ("BVN", "Ca bảo vệ ngày", "06:00", "18:00", None, None, 1.0, "green", 0, "Trực bảo vệ ban ngày 12 giờ. Số công của ca do Phòng HCTH xác nhận."),
        ("BVD", "Ca bảo vệ đêm", "18:00", "06:00", None, None, 1.0, "violet", 0, "Trực bảo vệ ban đêm 12 giờ, kết thúc 06:00 hôm sau. Số công của ca do Phòng HCTH xác nhận."),
        ("BV24", "Ca bảo vệ 24 giờ", "06:00", "06:00", None, None, 2.0, "orange", 0, "Trực 24/24 giờ, giao ca 06:00 hôm sau. Số công của ca do Phòng HCTH xác nhận."),
    ];
    for (i, s) in shifts.iter().enumerate() {
        let exists: Option<i64> = sqlx::query_scalar("SELECT 1 FROM att_shifts WHERE code = ? AND deleted_at IS NULL").bind(s.0).fetch_optional(db).await?;
        if exists.is_some() {
            continue;
        }
        sqlx::query("INSERT INTO att_shifts (code, name, start_time, end_time, break_start, break_end, break_minutes, late_grace, early_grace, work_units, color, is_default, active, sort_order, note, created_at, updated_at) \
            VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, 1, ?, ?, ?, ?)")
            .bind(s.0).bind(s.1).bind(s.2).bind(s.3).bind(s.4).bind(s.5).bind(s.6).bind(s.7).bind(s.8).bind(i as i64).bind(s.9).bind(&t).bind(&t)
            .execute(db).await?;
    }
    for (k, v) in svc::setting_defaults() {
        sqlx::query("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").bind(k).bind(v.to_string()).execute(db).await?;
    }
    let guards: Vec<i64> = sqlx::query_scalar("SELECT id FROM users WHERE support_kind = 'guard' AND status = 'active' AND deleted_at IS NULL ORDER BY sort_order, full_name").fetch_all(db).await?;
    let has_group: Option<i64> = sqlx::query_scalar("SELECT 1 FROM att_groups WHERE deleted_at IS NULL AND name LIKE 'Tổ Bảo vệ%'").fetch_optional(db).await?;
    if !guards.is_empty() && has_group.is_none() {
        let svc = Svc::new(db.clone());
        let mgr = match svc.direct_manager_of(guards[0]).await {
            Some(m) => Some(m),
            None => svc.dept_head_of(guards[0]).await,
        };
        let gid: i64 = sqlx::query_scalar("INSERT INTO att_groups (name, manager_id, schedule_only, description, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?) RETURNING id")
            .bind("Tổ Bảo vệ (lịch trực 24/24)").bind(mgr)
            .bind("Lịch làm việc Bảo vệ: phân ca ngày/đêm/24 giờ. Thành viên chỉ có ca ở những ngày được phân.")
            .bind(&t).bind(&t).fetch_one(db).await?;
        for (i, uid) in guards.iter().enumerate() {
            sqlx::query("INSERT OR IGNORE INTO att_group_members (group_id, user_id, sort_order) VALUES (?, ?, ?)").bind(gid).bind(uid).bind(i as i64).execute(db).await?;
        }
    }
    Ok(())
}

