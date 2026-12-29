//! Sổ đăng ký ứng dụng — "cơ quan này được dùng những ứng dụng nào" khoá theo đây.
//!
//! HCTH chốt 29/12/2026: admin tổng phân cấp mỗi cơ quan một admin, và quyết cơ quan đó
//! được dùng ứng dụng nào (yêu cầu Y3). Chưa có danh sách "ứng dụng là cái gì" thì không
//! có gì để bật/tắt — nên đây là bước đầu tiên.
//! Xem `docs/giao-dien/QUYET-DINH-DA-DON-VI.md`.
//!
//! Mã ứng dụng TRÙNG cột `permissions.module`. Không đặt bộ mã thứ hai: quyền đã nhóm theo
//! `module` từ `0001_node_core.sql:20`, cứ dùng lại.

use axum::extract::State;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use platform_core::PgPool;
use serde_json::{json, Value};

use crate::auth::{err, AuthUser};
use crate::AppState;

/// `(mã, tên tiếng Việt, cơ quan có được tắt không)`.
///
/// `false` = phân hệ nền, tắt là hỏng hệ thống. Mã trùng `permissions.module`.
pub const APPS: &[(&str, &str, bool)] = &[
    ("core", "Lõi hệ thống", false),
    ("admin", "Quản trị hệ thống", false),
    ("dashboard", "Bảng điều khiển", false),
    ("delegation", "Uỷ quyền", false),
    ("assets", "Tài sản", true),
    ("attendance", "Chấm công", true),
    ("automation", "Tự động hoá", true),
    ("booking", "Đặt phòng, đặt xe", true),
    ("chat", "Tin nhắn", true),
    ("citizen", "Tiếp công dân", true),
    ("docs", "Văn bản", true),
    ("drive", "Kho tệp", true),
    ("esign", "Ký số", true),
    ("goals", "Mục tiêu", true),
    ("gpmb", "Bồi thường, giải phóng mặt bằng", true),
    ("hrm", "Nhân sự", true),
    ("ipm", "Quản lý dự án đầu tư", true),
    ("kpi", "Đánh giá KPI", true),
    ("meetings", "Cuộc họp", true),
    ("news", "Bản tin nội bộ", true),
    ("onboarding", "Tiếp nhận nhân sự mới", true),
    ("payroll", "Tiền lương", true),
    ("recruit", "Tuyển dụng", true),
    ("requests", "Đề xuất", true),
    // `tables` là chỗ loại trường `table_ref` (tra cứu) trỏ tới. Tắt Bảng dữ liệu mà quy
    // trình đang có trường tra cứu thì trường đó mất nguồn — bước 2 phải kiểm ràng buộc này.
    ("tables", "Bảng dữ liệu", true),
    ("tasks", "Công việc", true),
    ("timeoff", "Nghỉ phép", true),
    ("training", "Đào tạo", true),
    ("workflow", "Quy trình", true),
];

/// Ứng dụng này có trong sổ và cơ quan được phép tắt không.
pub fn can_disable(code: &str) -> bool {
    APPS.iter().any(|(c, _, t)| *c == code && *t)
}

async fn dem_quyen(db: &PgPool) -> Result<Vec<(String, i64)>, sqlx::Error> {
    sqlx::query_as("SELECT module, COUNT(*) FROM permissions WHERE module IS NOT NULL AND module <> '' GROUP BY module")
        .fetch_all(db)
        .await
}

/// Danh sách ứng dụng, kèm số quyền mỗi ứng dụng đang có trong CSDL.
///
/// `chua_dang_ky` phơi ra phân hệ nào đã gieo quyền mà CHƯA có trong `APPS`. Ai thêm phân
/// hệ mới mà quên đăng ký thì nó hiện ở đây, thay vì âm thầm không bật/tắt được.
async fn list(State(st): State<AppState>, AuthUser(u): AuthUser) -> Response {
    if !u.can("admin.users.view") {
        return err(StatusCode::FORBIDDEN, "Bạn không có quyền xem danh sách ứng dụng");
    }
    let rows = match dem_quyen(&st.pg).await {
        Ok(r) => r,
        Err(e) => {
            tracing::error!("apps list: {e}");
            return err(StatusCode::INTERNAL_SERVER_ERROR, "Không đọc được danh sách ứng dụng");
        }
    };
    let dem = |m: &str| rows.iter().find(|(k, _)| k == m).map_or(0, |(_, n)| *n);

    let apps: Vec<Value> = APPS
        .iter()
        .map(|(c, ten, tat)| json!({ "code": c, "name": ten, "can_disable": tat, "perms": dem(c) }))
        .collect();
    // `t` là dữ liệu dựng sẵn của phép thử trong `role_impact.rs`, không phải phân hệ thật.
    let chua: Vec<&str> = rows
        .iter()
        .map(|(m, _)| m.as_str())
        .filter(|m| *m != "t" && !APPS.iter().any(|(c, _, _)| c == m))
        .collect();

    Json(json!({ "apps": apps, "chua_dang_ky": chua })).into_response()
}

pub fn routes() -> Router<AppState> {
    Router::new().route("/api/admin/apps", get(list))
}
