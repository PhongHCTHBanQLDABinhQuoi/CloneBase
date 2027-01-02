//! payroll — Lương (`/api/payroll/*`), khớp `server/modules/payroll`. WAVE 7, PII NẶNG NHẤT.
//!
//! BẢO MẬT (lệnh thường trực): quyền `payroll.*` kiểm TRỰC TIẾP trên tập quyền của người dùng — tài khoản quản trị
//! `*` KHÔNG tự xem được số liệu lương, phải được cấp quyền tường minh. Người thường CHỈ xem phiếu của chính mình
//! (kỳ đã gửi phiếu). Không đưa số liệu lương vào thông báo, nhật ký (audit), tìm kiếm. Tệp xuất `.xlsx` (quyết
//! toán thuế, chuyển khoản) do Node dựng sau khi Rust đã kiểm quyền 2 lớp.
//! Bảng `pr_*` (migration 0032). Thẻ tổng quan/cổng/tìm kiếm vẫn ở Node.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
pub mod cfg;
pub mod formula;
mod r_extra;
// Dòng 617 — mẫu in phiếu lương bằng tệp Word tự thiết kế
mod mau_in;
mod r_main;
mod reauth;
pub mod src;
pub mod svc;
pub mod taxs;
pub mod words;

use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, now_str};
use crate::tables_svc::{all, vi};
use async_trait::async_trait;
use axum::extract::{Extension, Request};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{from_fn, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::BTreeSet;

#[derive(Clone)]
pub(crate) struct PrDb(pub SqlitePool);
pub(crate) type Db = Extension<PrDb>;
pub(crate) type R<T> = Result<T, Response>;
pub(crate) type Out = Result<Response, Response>;

pub(crate) fn fail(code: StatusCode, msg: impl Into<String>) -> Response {
    (code, Json(json!({ "error": msg.into() }))).into_response()
}
pub(crate) fn bad(m: impl Into<String>) -> Response {
    fail(StatusCode::BAD_REQUEST, m)
}
pub(crate) fn bad_with(m: impl Into<String>, details: Value) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": m.into(), "details": details }))).into_response()
}
pub(crate) fn notf(m: impl Into<String>) -> Response {
    fail(StatusCode::NOT_FOUND, m)
}
pub(crate) fn forb(m: impl Into<String>) -> Response {
    fail(StatusCode::FORBIDDEN, m)
}
pub(crate) fn conflict(m: impl Into<String>) -> Response {
    fail(StatusCode::CONFLICT, m)
}
pub(crate) fn ok(v: Value) -> Out {
    Ok(Json(v).into_response())
}

/// Lớp per-request ở backend: cần một trong các quyền (KHÔNG tính `*`).
pub(crate) fn need(u: &User, perms: &[&str]) -> R<()> {
    if perms.iter().any(|p| svc::has(u, p)) {
        Ok(())
    } else {
        Err(forb("Bạn không có quyền truy cập dữ liệu lương"))
    }
}
/// Ghi: cần header CSRF.
pub(crate) fn write_guard(h: &HeaderMap) -> R<()> {
    guard_csrf(h)
}
pub(crate) fn id_of(s: &str) -> R<i64> {
    if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) {
        s.parse().map_err(|_| notf("Không tìm thấy"))
    } else {
        Err(notf("Không tìm thấy"))
    }
}
/// Thân JSON lỏng lẻo: rỗng/sai ⇒ `{}` (như `req.body` mặc định của Node).
pub(crate) fn body_of(b: &[u8]) -> Value {
    serde_json::from_slice::<Value>(b).ok().filter(|v| v.is_object()).unwrap_or_else(|| json!({}))
}

// ── validate kiểu `core/http.js` (lỗi đầu tiên theo thứ tự trường) ─────────────────────────────
pub(crate) fn v_str(b: &Value, key: &str, label: &str, required: bool, max: usize) -> R<Option<String>> {
    match b.get(key) {
        None => {
            if required { Err(bad(format!("{label} là bắt buộc"))) } else { Ok(None) }
        }
        Some(Value::Null) => {
            if required { Err(bad(format!("{label} là bắt buộc"))) } else { Ok(None) }
        }
        Some(v) => {
            let s = match v {
                Value::String(s) => s.trim().to_string(),
                o => o.to_string().trim().to_string(),
            };
            if required && s.is_empty() {
                return Err(bad(format!("{label} là bắt buộc")));
            }
            if max > 0 && s.chars().count() > max {
                return Err(bad(format!("{label} tối đa {max} ký tự")));
            }
            Ok(Some(s))
        }
    }
}
pub(crate) fn v_num(b: &Value, key: &str, label: &str, required: bool, min: Option<f64>, max: Option<f64>, int: bool) -> R<Option<f64>> {
    let v = match b.get(key) {
        None | Some(Value::Null) => return if required { Err(bad(format!("{label} là bắt buộc"))) } else { Ok(None) },
        Some(Value::String(s)) if s.is_empty() => return if required { Err(bad(format!("{label} là bắt buộc"))) } else { Ok(None) },
        Some(v) => v,
    };
    let n = match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => s.trim().parse::<f64>().unwrap_or(f64::NAN),
        Value::Bool(b) => if *b { 1.0 } else { 0.0 },
        _ => f64::NAN,
    };
    if int && !(n.is_finite() && n.fract() == 0.0) {
        return Err(bad(format!("{label} phải là số nguyên")));
    }
    if !int && !n.is_finite() {
        return Err(bad(format!("{label} phải là số")));
    }
    if let Some(m) = min {
        if n < m {
            return Err(bad(format!("{label} tối thiểu {}", formula::num_json(m))));
        }
    }
    if let Some(m) = max {
        if n > m {
            return Err(bad(format!("{label} tối đa {}", formula::num_json(m))));
        }
    }
    Ok(Some(n))
}
pub(crate) fn v_bool(b: &Value, key: &str, required: bool, label: &str) -> R<Option<bool>> {
    match b.get(key) {
        None | Some(Value::Null) => if required { Err(bad(format!("{label} là bắt buộc"))) } else { Ok(None) },
        Some(Value::String(s)) if s.is_empty() => if required { Err(bad(format!("{label} là bắt buộc"))) } else { Ok(None) },
        Some(v) => Ok(Some(matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v, Value::String(s) if s == "1" || s == "true" || s == "on"))),
    }
}
pub(crate) fn date_ok(s: &str) -> bool {
    cfg::is_date(s)
}

// ── nhật ký + thông báo (ghi thẳng bảng lõi; KHÔNG chứa số liệu lương) ─────────────────────────
pub(crate) async fn audit(db: &SqlitePool, uid: i64, action: &str, entity: &str, entity_id: Option<i64>, summary: &str, data: Option<Value>) {
    let s: String = summary.chars().take(500).collect();
    let d = data.map(|x| x.to_string().chars().take(20000).collect::<String>());
    let _ = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)")
        .bind(uid).bind(action).bind(entity).bind(entity_id).bind(s).bind(d).bind(now_str())
        .execute(db)
        .await;
}
#[allow(clippy::too_many_arguments)]
pub(crate) async fn notify(db: &SqlitePool, ids: &[i64], typ: &str, title: &str, body: Option<&str>, link: &str, entity: &str, entity_id: i64, actor: i64) -> usize {
    let uniq: BTreeSet<i64> = ids.iter().copied().filter(|x| *x > 0 && *x != actor).collect();
    let mut n = 0;
    for uid in uniq {
        let r = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)")
            .bind(uid).bind(typ).bind(title).bind(body).bind(link).bind(entity).bind(entity_id).bind(actor).bind(now_str())
            .execute(db)
            .await;
        if r.is_ok() {
            n += 1;
        }
    }
    n
}
/// Người có ĐÚNG quyền `perm` qua vai trò (không gồm `*`), đang hoạt động, không phải khách.
pub(crate) async fn users_exact(db: &SqlitePool, perm: &str) -> Vec<i64> {
    all(
        db,
        "SELECT DISTINCT ur.user_id FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id JOIN users u ON u.id = ur.user_id \
         WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND COALESCE(u.account_type, 'staff') <> 'guest'",
        &[crate::tables_svc::P::S(perm.to_string())],
    )
    .await
    .iter()
    .map(|r| vi(r, "user_id"))
    .collect()
}
pub(crate) async fn name_of(db: &SqlitePool, uid: Option<i64>) -> String {
    match uid {
        Some(u) if u != 0 => crate::tables_svc::one(db, "SELECT full_name FROM users WHERE id = ?", &[crate::tables_svc::P::I(u)]).await.map_or(String::new(), |r| crate::tables_svc::vs(&r, "full_name")),
        _ => String::new(),
    }
}

// ── quyền ──────────────────────────────────────────────────────────────────────────────────────
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    // Quyền (KHÔNG cấp cho admin `*` ngầm — svc::has đọc thẳng tập quyền).
    for (code, name) in [
        (svc::PERM_MANAGE, "Lập bảng lương (mẫu, kỳ lương, nhập dữ liệu, gửi phiếu, trả lời thắc mắc)"),
        (svc::PERM_APPROVE, "Duyệt bảng lương và đề xuất ứng lương"),
        (svc::PERM_VIEW_ALL, "Xem toàn bộ bảng lương của Ban"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'payroll', ?)").bind(code).bind(name).execute(db).await?;
    }
    // roleDefaults: director → duyệt + xem toàn bộ; hr → lập + xem toàn bộ.
    for (role, perms) in [("director", [svc::PERM_APPROVE, svc::PERM_VIEW_ALL]), ("hr", [svc::PERM_MANAGE, svc::PERM_VIEW_ALL])] {
        for p in perms {
            sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(p).bind(role).execute(db).await?;
        }
    }
    // Mẫu dựng sẵn (không có số liệu của người thật): chỉ thêm khi chưa có mẫu cùng tên.
    let have = |name: &str| {
        let name = name.to_string();
        let db = db.clone();
        async move { sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM pr_templates WHERE name = ? AND deleted_at IS NULL").bind(name).fetch_one(&db).await.unwrap_or(1) > 0 }
    };
    let vc = cfg::vien_chuc();
    // Mẫu này lấy từ quy chế chi tiêu nội bộ của riêng Ban: cơ quan đặt tên khác thì không gieo.
    let co_quan_khac = platform_core::cau_hinh::da_doi(db, "org.name", platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH).await.is_some();
    if !co_quan_khac && !have(vc.name).await {
        cfg::insert_preset(db, &vc, None, None, None, &now_str()).await?;
    }
    Ok(())
}

// ── thực thể per-object: `pr_period`, `pr_row` (phiếu lương) ───────────────────────────────────
/// `pr_period`: chỉ người được đọc bảng lương toàn Ban (lập/duyệt/xem toàn bộ) — admin `*` KHÔNG tự có.
pub struct PeriodEntity(pub SqlitePool);
#[async_trait]
impl EntityAccess for PeriodEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        svc::can_read(user) && svc::get_period(&self.0, id).await.is_some()
    }
    async fn can_comment(&self, user: &User, id: i64) -> bool {
        svc::can_manage(user) && self.can_view(user, id).await
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}
/// `pr_row` (phiếu lương một người): chính chủ (khi kỳ ĐÃ GỬI phiếu) hoặc người được đọc bảng lương.
pub struct RowEntity(pub SqlitePool);
#[async_trait]
impl EntityAccess for RowEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        let Some(r) = crate::tables_svc::one(
            &self.0,
            "SELECT r.user_id, p.status FROM pr_rows r JOIN pr_periods p ON p.id = r.period_id WHERE r.id = ? AND r.deleted_at IS NULL AND p.deleted_at IS NULL",
            &[crate::tables_svc::P::I(id)],
        )
        .await
        else {
            return false;
        };
        (vi(&r, "user_id") == user.id && crate::tables_svc::vs(&r, "status") == "sent") || svc::can_read(user)
    }
    async fn can_comment(&self, _user: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}

/// Lớp per-request chung của cổng Node: hết hạn (401), khách (403), chưa đổi mật khẩu (403).
async fn gate(Extension(PrDb(db)): Db, req: Request, next: Next) -> Response {
    if let Some(uid) = req.extensions().get::<User>().map(|u| u.id) {
        let row = sqlx::query_as::<_, (Option<String>, Option<String>, Option<i64>)>("SELECT expires_at, account_type, must_change_password FROM users WHERE id = ?").bind(uid).fetch_optional(&db).await;
        let Ok(Some((expires, kind, must_change))) = row else { return fail(StatusCode::UNAUTHORIZED, "chưa đăng nhập") };
        let deny = |msg: &str, code: &str| (StatusCode::FORBIDDEN, Json(json!({ "error": msg, "details": { "code": code } }))).into_response();
        if expires.as_deref().and_then(|e| e.get(..10)).is_some_and(|d| Some(d) < now_str().get(..10)) {
            return fail(StatusCode::UNAUTHORIZED, "Tài khoản đã hết hạn");
        }
        if kind.as_deref() == Some("guest") {
            return deny("Tài khoản khách không được dùng chức năng này", "GUEST_FORBIDDEN");
        }
        if must_change.unwrap_or(0) != 0 {
            return deny("Bạn cần đổi mật khẩu trước khi sử dụng hệ thống", "MUST_CHANGE_PASSWORD");
        }
    }
    next.run(req).await
}

pub fn routes_with(db: SqlitePool) -> Router<crate::AppState> {
    use r_extra as x;
    use r_main as m;
    // Đường dẫn tĩnh khai TRƯỚC `{id}`; mỗi `{id}` đủ GET/PUT/DELETE như Node (tránh 405 nuốt route).
    Router::new()
        .route("/api/payroll/sources", get(x::sources))
        .route("/api/payroll/config", get(x::config_get).put(x::config_put))
        .route("/api/payroll/config/reset", post(x::config_reset))
        .route("/api/payroll/tax/settlement", get(x::tax_settlement))
        .route("/api/payroll/tax/settlement/authorize", put(x::tax_authorize))
        .route("/api/payroll/tax/settlement/export", get(x::tax_export))
        .route("/api/payroll/my/income", get(x::my_income))
        .route("/api/payroll/my/tax-authorization", post(x::my_tax_auth))
        .route("/api/payroll/templates", get(m::templates_list).post(m::template_create))
        .route("/api/payroll/templates/validate", post(m::template_validate))
        .route("/api/payroll/templates/{id}", get(m::template_get).put(m::template_put).delete(m::template_delete))
        .route("/api/payroll/periods", get(m::periods_list).post(m::period_create))
        .route("/api/payroll/periods/{id}", get(m::period_get).put(m::period_put).delete(m::period_delete))
        .route("/api/payroll/periods/{id}/refresh", post(m::period_refresh))
        // Dòng 527: chiều ngược lương → hồ sơ nhân sự (dựng đề xuất để nhân sự duyệt, không ghi thẳng)
        .route("/api/payroll/periods/{id}/sync-back", get(x::sync_back_preview).post(x::sync_back_apply))
        .route("/api/payroll/periods/{id}/constants", put(m::period_constants))
        // GET không có thật: trả đúng 404 như bản gốc, không để axum trả 405.
        .route("/api/payroll/periods/{id}/rows", post(m::rows_add).get(|| async { notf("API không tồn tại") }))
        .route("/api/payroll/periods/{id}/rows/{row_id}", put(m::row_put).delete(m::row_delete))
        .route("/api/payroll/periods/{id}/import/preview", post(m::import_preview))
        .route("/api/payroll/periods/{id}/import", post(m::import_do))
        .route("/api/payroll/periods/{id}/export", get(m::period_export))
        .route("/api/payroll/periods/{id}/submit", post(m::period_submit))
        .route("/api/payroll/periods/{id}/withdraw", post(m::period_withdraw))
        .route("/api/payroll/periods/{id}/approve", post(m::period_approve))
        .route("/api/payroll/periods/{id}/return", post(m::period_return))
        .route("/api/payroll/periods/{id}/send", post(m::period_send))
        .route("/api/payroll/periods/{id}/reopen", post(m::period_reopen))
        .route("/api/payroll/periods/{id}/slips/{user_id}", get(m::slip_other))
        .route("/api/payroll/periods/{id}/sync", post(x::period_sync))
        .route("/api/payroll/periods/{id}/sources", put(x::period_sources))
        .route("/api/payroll/periods/{id}/print", get(x::period_print))
        .route("/api/payroll/periods/{id}/slips-all", get(x::slips_all))
        .route("/api/payroll/periods/{id}/acks", get(x::acks))
        .route("/api/payroll/periods/{id}/remind", post(x::remind))
        .route("/api/payroll/periods/{id}/bank-check", get(x::bank_check))
        .route("/api/payroll/periods/{id}/bank-file", get(x::bank_file))
        .route("/api/payroll/reauth", get(reauth::status).post(reauth::confirm).put(reauth::setting_put))
        .route("/api/payroll/slips", get(m::slips_list))
        .route("/api/payroll/slips/{pid}/pdf", get(m::slip_pdf))
        .route("/api/payroll/slips/{pid}", get(m::slip_mine))
        .route("/api/payroll/slips/{pid}/confirm", post(m::slip_confirm))
        .route("/api/payroll/slips/{pid}/inquiry", post(m::slip_inquiry))
        .route("/api/payroll/inquiries", get(m::inquiries_list))
        .route("/api/payroll/inquiries/{iid}", get(m::inquiry_get))
        .route("/api/payroll/inquiries/{iid}/messages", post(m::inquiry_msg))
        .route("/api/payroll/inquiries/{iid}/close", post(m::inquiry_close))
        .route("/api/payroll/advances", get(m::advances_list).post(m::advance_create))
        .route("/api/payroll/advances/{aid}/cancel", post(m::advance_cancel))
        .route("/api/payroll/advances/{aid}/decide", post(m::advance_decide))
        .route("/api/payroll/advances/{aid}/deduct", put(m::advance_deduct))
        // Dòng 617 — mẫu in phiếu lương bằng tệp Word tự thiết kế
        .merge(mau_in::routes())
        .route_layer(from_fn(gate))
        .layer(Extension(PrDb(db)))
}

#[allow(dead_code)]
fn _use(_: AuthUser) {}
