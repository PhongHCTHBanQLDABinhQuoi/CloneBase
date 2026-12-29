//! Sổ đăng ký ứng dụng — "cơ quan này được dùng những ứng dụng nào" khoá theo đây.
//!
//! HCTH chốt 29/12/2026: admin tổng phân cấp mỗi cơ quan một admin, và quyết cơ quan đó
//! được dùng ứng dụng nào (yêu cầu Y3). Chưa có danh sách "ứng dụng là cái gì" thì không
//! có gì để bật/tắt — nên đây là bước đầu tiên.
//! Xem `docs/giao-dien/QUYET-DINH-DA-DON-VI.md`.
//!
//! Mã ứng dụng TRÙNG cột `permissions.module`. Không đặt bộ mã thứ hai: quyền đã nhóm theo
//! `module` từ `0001_node_core.sql:20`, cứ dùng lại.
//!
//! ## Quyền DÙNG ứng dụng theo cơ quan
//!
//! Mỗi cơ quan một CSDL (cách C), nên cấu hình là hai khoá `settings` trong chính CSDL đó,
//! giá trị là mảng JSON các mã ứng dụng:
//!
//!   * `org.apps_use_allow` — danh sách được dùng. Trống ⇒ không giới hạn.
//!   * `org.apps_use_block` — danh sách bị chặn. **Chặn thắng cho phép.**
//!
//! Cả hai trống ⇒ bật tất cả, không đổi hành vi nào. Ứng dụng nền (`can_disable = false`) luôn bật.
//! Khoá có giá trị nhưng không đọc được thành mảng chuỗi ⇒ **đóng**: tắt mọi ứng dụng tắt được.
//!
//! Hai khoá này chỉ nói *ai được DÙNG* ứng dụng. *Ứng dụng ĐỌC được dữ liệu nào* là khái niệm
//! khác, chưa dựng, và không được gộp vào đây (vd quy trình vẫn tra cứu được Bảng dữ liệu).
//!
//! Không tuyến nào của quản trị cơ quan ghi được hai khoá này (`PUT /api/admin/settings` của Node
//! chỉ nhận danh sách khoá cố định): quyền quyết thuộc admin tổng (Y3).

use std::collections::HashSet;

use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::middleware::Next;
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
    ("portal", "Cổng nhân viên", true),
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

const KHOA_CHO_PHEP: &str = "org.apps_use_allow";
const KHOA_CHAN: &str = "org.apps_use_block";

/// Giá trị một khoá: `Ok(rỗng)` = không cấu hình; `Err` = có giá trị nhưng hỏng.
fn doc_danh_sach(raw: Option<&str>) -> Result<Vec<String>, ()> {
    match raw.map(str::trim) {
        None | Some("") | Some("null") => Ok(Vec::new()),
        Some(s) => serde_json::from_str::<Vec<String>>(s).map_err(|_| ()),
    }
}

/// Tập ứng dụng đang TẮT, tính từ giá trị thô của hai khoá cấu hình.
fn tinh_tat(cho_phep: Option<&str>, chan: Option<&str>) -> HashSet<&'static str> {
    let (cp, ch) = (doc_danh_sach(cho_phep), doc_danh_sach(chan));
    let hong = cp.is_err() || ch.is_err();
    if hong {
        tracing::error!("cấu hình {KHOA_CHO_PHEP}/{KHOA_CHAN} hỏng — tắt mọi ứng dụng tắt được");
    }
    let (cp, ch) = (cp.unwrap_or_default(), ch.unwrap_or_default());
    APPS.iter()
        .filter(|(ma, _, tat_duoc)| {
            *tat_duoc && (hong || ch.iter().any(|x| x == ma) || (!cp.is_empty() && !cp.iter().any(|x| x == ma)))
        })
        .map(|(ma, _, _)| *ma)
        .collect()
}

/// Tập ứng dụng cơ quan này đang tắt. Đọc thẳng mỗi lần (mặt phẳng điều khiển có thể đổi bất cứ lúc nào).
pub(crate) async fn dang_tat(db: &PgPool) -> HashSet<&'static str> {
    let doc: Result<(Option<String>, Option<String>), sqlx::Error> = sqlx::query_as(
        "SELECT (SELECT value FROM settings WHERE key = ?), (SELECT value FROM settings WHERE key = ?)",
    )
    .bind(KHOA_CHO_PHEP)
    .bind(KHOA_CHAN)
    .fetch_one(db)
    .await;
    match doc {
        Ok((cp, ch)) => tinh_tat(cp.as_deref(), ch.as_deref()),
        Err(e) => {
            tracing::error!("đọc cấu hình ứng dụng: {e}");
            APPS.iter().filter(|a| a.2).map(|a| a.0).collect()
        }
    }
}

/// Đường dẫn thuộc ứng dụng TẮT ĐƯỢC nào: `/api/<mã>/…` và `/api/public/<mã>/…`.
/// So không phân biệt hoa thường: Node đã khớp tuyến chặt, đây chỉ là lớp phòng thêm.
fn app_cua_duong_dan(path: &str) -> Option<String> {
    let mut doan = path.split('/').skip(1);
    if !doan.next()?.eq_ignore_ascii_case("api") {
        return None;
    }
    let mut ma = doan.next()?.to_ascii_lowercase();
    if ma == "public" {
        ma = doan.next()?.to_ascii_lowercase();
    }
    can_disable(&ma).then_some(ma)
}

/// Chốt tầng tuyến: phủ cả tuyến Rust lẫn tuyến chuyển tiếp sang Node, cả đăng nhập, mã API lẫn
/// trang công khai. Quyết theo CƠ QUAN nên không phụ thuộc người dùng — quản trị cũng bị chặn.
pub async fn enforce(State(st): State<AppState>, req: Request, next: Next) -> Response {
    if let Some(ma) = app_cua_duong_dan(req.uri().path()) {
        if dang_tat(&st.pg).await.contains(ma.as_str()) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({ "error": "Cơ quan chưa được dùng ứng dụng này", "details": { "code": "APP_DISABLED" } })),
            )
                .into_response();
        }
    }
    next.run(req).await
}

/// Bỏ khỏi menu (`nav`) những ứng dụng đang tắt. Chỉ là hiển thị; chốt thật là [`enforce`].
pub(crate) async fn an_menu(db: &PgPool, mut nav: Vec<Value>) -> Vec<Value> {
    let tat = dang_tat(db).await;
    nav.retain(|n| n["module"].as_str().is_none_or(|m| !tat.contains(m)));
    nav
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
    let tat_ca = dang_tat(&st.pg).await;
    let dem = |m: &str| rows.iter().find(|(k, _)| k == m).map_or(0, |(_, n)| *n);

    let apps: Vec<Value> = APPS
        .iter()
        .map(|(c, ten, tat)| json!({ "code": c, "name": ten, "can_disable": tat, "enabled": !tat_ca.contains(c), "perms": dem(c) }))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn de_trong_la_bat_tat_ca() {
        for v in [None, Some(""), Some("null"), Some("[]")] {
            assert!(tinh_tat(v, v).is_empty(), "{v:?}");
        }
    }

    #[test]
    fn chan_thang_cho_phep_va_ung_dung_nen_luon_bat() {
        let t = tinh_tat(Some(r#"["tasks","news"]"#), Some(r#"["news","admin","core"]"#));
        assert!(!t.contains("tasks") && t.contains("news") && t.contains("hrm"));
        assert!(!t.contains("admin") && !t.contains("core") && !t.contains("delegation"));
    }

    #[test]
    fn cau_hinh_hong_thi_dong() {
        for hong in ["khong-phai-json", r#""tasks""#, "[1]"] {
            let t = tinh_tat(None, Some(hong));
            assert!(t.contains("tasks") && t.contains("hrm") && !t.contains("admin"), "{hong}");
        }
    }

    #[test]
    fn duong_dan_ve_ma_ung_dung() {
        for (p, ma) in [("/api/tasks", "tasks"), ("/api/tasks/5/x", "tasks"), ("/api/public/citizen/lookup", "citizen"), ("/api/public/Citizen/lookup", "citizen")] {
            assert_eq!(app_cua_duong_dan(p).as_deref(), Some(ma), "{p}");
        }
        for p in ["/api/admin/apps", "/api/auth/me", "/api/files/1", "/api/public/invite/accept", "/api/tasksx", "/ui/tasks", "/api"] {
            assert_eq!(app_cua_duong_dan(p), None, "{p}");
        }
    }

    #[test]
    fn so_dang_ky_du_moi_phan_he() {
        for (ma, _) in crate::admin::MODULES {
            assert!(APPS.iter().any(|a| a.0 == *ma), "thiếu {ma} trong APPS");
        }
    }
}
