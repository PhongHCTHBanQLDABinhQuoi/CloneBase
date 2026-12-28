//! Đợt 3 (w6) — phần dùng chung của hai tuyến lõi `GET /api/search` và `GET /api/home/summary`.
//!
//! Bản Node gom từ các module theo thứ tự `order`; ở đây mỗi phân hệ có tệp con `<phân hệ>/overview.rs`
//! (con của module ⇒ dùng lại được đúng luật quyền riêng tư của phân hệ, không chép lại).

use platform_core::{rbac, User};
use serde_json::Value;
use sqlx::SqlitePool;

/// (mã, tên, biểu tượng) theo đúng thứ tự nạp module của Node (`order`, rồi tên thư mục).
pub(crate) const MODULES: &[(&str, &str, &str)] = &[
    ("admin", "Quản trị hệ thống", "settings"),
    ("portal", "Cổng nhân viên", "user"),
    ("chat", "Tin nhắn", "message"),
    ("dashboard", "Bảng điều hành", "pie-chart"),
    ("news", "Bảng tin", "rss"),
    ("tasks", "Công việc", "check-square"),
    ("goals", "Mục tiêu", "target"),
    ("docs", "Văn bản – Văn thư", "file-text"),
    ("requests", "Đề xuất – Phê duyệt", "send"),
    ("workflow", "Quy trình", "workflow"),
    ("esign", "Ký điện tử", "edit"),
    ("timeoff", "Nghỉ phép – Công tác", "umbrella"),
    ("attendance", "Chấm công – Phân ca", "clock"),
    ("meetings", "Lịch họp – Lịch công tác", "calendar"),
    ("booking", "Đặt lịch tài nguyên", "key"),
    ("delegation", "Ủy quyền", "user-check"),
    ("ipm", "Dự án đầu tư", "layers"),
    ("citizen", "Tiếp công dân – Đơn thư", "users"),
    ("gpmb", "Bồi thường – GPMB", "map-pin"),
    ("drive", "Tài liệu", "folder"),
    ("tables", "Bảng dữ liệu", "database"),
    ("assets", "Tài sản công", "archive"),
    ("kpi", "Đánh giá xếp loại", "award"),
    ("hrm", "Hồ sơ nhân sự", "user-check"),
    ("onboarding", "Hội nhập – nghỉ việc", "clipboard"),
    ("payroll", "Lương", "briefcase"),
    ("recruit", "Tuyển dụng", "user-check"),
    ("training", "Đào tạo – Bồi dưỡng", "book"),
    ("automation", "Liên kết tự động", "git-merge"),
];

/// Tài khoản khách: danh sách phân hệ được dùng (`moduleAllowed` của Node); `None` với người còn lại.
pub(crate) async fn guest_modules(db: &SqlitePool, uid: i64) -> Option<Vec<String>> {
    let row: Option<(Option<String>, Option<String>)> =
        sqlx::query_as("SELECT account_type, allowed_modules FROM users WHERE id = ?")
            .bind(uid)
            .fetch_optional(db)
            .await
            .ok()
            .flatten();
    match row {
        Some((Some(kind), raw)) if kind == "guest" => Some(rbac::guest_allowed_modules(raw.as_deref())),
        _ => None,
    }
}

pub(crate) fn allowed(guest: &Option<Vec<String>>, module: &str) -> bool {
    guest.as_ref().is_none_or(|g| g.iter().any(|m| m == module))
}

/// Phạm vi người mà tài khoản khách được thấy (`rbac.guestScopeIds` của Node).
pub(crate) async fn guest_scope_ids(db: &SqlitePool, u: &User) -> Vec<i64> {
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT ?1 \
         UNION SELECT manager_id FROM users WHERE id = ?1 AND manager_id IS NOT NULL \
         UNION SELECT m2.user_id FROM user_group_members m JOIN user_groups g ON g.id = m.group_id AND g.deleted_at IS NULL \
                 JOIN user_group_members m2 ON m2.group_id = m.group_id WHERE m.user_id = ?1 \
         UNION SELECT id FROM users WHERE department_id = ?2 AND deleted_at IS NULL",
    )
    .bind(u.id)
    .bind(u.department_id)
    .fetch_all(db)
    .await
    .unwrap_or_default();
    ids
}

/// Kết quả một khối tổng quan: thêm `module`/`name`/`icon` vào đối tượng phân hệ trả về.
pub(crate) fn block(module: (&str, &str, &str), body: Value) -> Value {
    let mut o = serde_json::Map::new();
    o.insert("module".into(), module.0.into());
    o.insert("name".into(), module.1.into());
    o.insert("icon".into(), module.2.into());
    if let Value::Object(b) = body {
        o.extend(b);
    }
    Value::Object(o)
}
