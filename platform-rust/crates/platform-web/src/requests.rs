//! Module **ĐỀ XUẤT – PHÊ DUYỆT** (Base Request) — bản Rust ngang bề mặt API `server/modules/requests`.
//!
//! 4 tầng phân quyền: per-request (`requests.types.manage` / `view_all` / `invalidate`), phạm vi phòng,
//! vai trò luồng (người đề xuất / duyệt / theo dõi / được ủy quyền), per-object `request`.
//!
//! Toàn bộ tuyến đã native. Lịch SLA / nhắc hạn, bàn giao, thẻ tổng quan, tìm kiếm, tệp và bình luận
//! vẫn do Node chạy.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::AppState;
use async_trait::async_trait;
use axum::extract::DefaultBodyLimit;
use axum::routing::{delete, get, post, put};
use axum::Router;
use platform_core::entity::EntityAccess;
use platform_core::{PgPool, User};
use serde_json::Value;

mod fields;
pub(crate) mod docx;
pub(crate) mod flow; // `workflow` dùng chung STEP_MODES, không đặt bộ tên thứ hai
mod extra;
pub(crate) use extra::spawn_jobs;

/// Trình ký tệp của đề xuất: chỉ người đề xuất hoặc người duyệt — xem được (theo dõi, quản trị) chưa đủ.
pub(crate) async fn may_esign(db: &sqlx::SqlitePool, rid: i64, uid: i64) -> bool {
    flow::get_req(db, rid).await.is_some_and(|x| x["requester_id"].as_i64() == Some(uid)) || flow::is_approver_any(db, rid, uid).await
}
/// Nhãn đề xuất (mã + tiêu đề) nếu người dùng được xem chính nó — cho nhật ký ủy quyền.
pub(crate) async fn title_if_visible(db: &sqlx::SqlitePool, user: &User, id: i64) -> Option<String> {
    let r = flow::get_req(db, id).await?;
    if !flow::can_view(db, user, &r).await {
        return None;
    }
    Some(format!("{} {}", r["code"].as_str().unwrap_or(""), r["title"].as_str().unwrap_or("")).trim().to_string())
}
mod http_ext;
mod http_list;
mod http_req;
mod http_types;
mod util;
/// Dùng lại cho phân hệ khác (Tiền lương): cộng giờ LÀM VIỆC, trừ ngày lễ / nửa ngày /
/// ngày làm bù. Chỉ mở đúng hàm này, không mở cả `util`, để hạn cả hệ thống tính một kiểu.
pub(crate) use util::add_working_hours;
#[cfg(test)]
pub(crate) mod util_test_hooks {
    pub(crate) use super::util::{delegates_for, principals_for};
}

pub const PERM_TYPES: &str = "requests.types.manage";
pub const PERM_VIEW_ALL: &str = "requests.view_all";
pub const PERM_INVALIDATE: &str = "requests.invalidate";

#[derive(Clone)]
pub struct RequestService {
    pub pg: PgPool,
}

impl RequestService {
    pub fn new(pg: PgPool) -> Self {
        Self { pg }
    }
    /// Dùng cả ở Bảng điều hành (dashboard) để lọc theo quyền xem.
    pub async fn get(&self, id: i64) -> Result<Option<Value>, sqlx::Error> {
        Ok(flow::get_req(&self.pg, id).await)
    }
    pub async fn can_view(&self, user: &User, r: &Value) -> bool {
        flow::can_view(&self.pg, user, r).await
    }
    pub async fn watchers(&self, rid: i64) -> Vec<i64> {
        flow::watchers(&self.pg, rid).await
    }
}

// ── Thực thể per-object ("request") ──────────────────────────────────────────
pub struct RequestEntity {
    svc: RequestService,
}
impl RequestEntity {
    pub fn new(svc: RequestService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for RequestEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        match flow::get_req(&self.svc.pg, id).await {
            Some(r) => flow::can_view(&self.svc.pg, user, &r).await,
            None => false,
        }
    }
    // Đính kèm: người đề xuất khi nháp/trả lại/đang chờ, hoặc người duyệt (kể cả theo ủy quyền).
    async fn can_attach(&self, user: &User, id: i64) -> bool {
        let db = &self.svc.pg;
        let Some(r) = flow::get_req(db, id).await else { return false };
        if !flow::can_view(db, user, &r).await {
            return false;
        }
        if user.is_admin {
            return true;
        }
        if util::vi(&r, "requester_id") == user.id {
            return matches!(util::vs(&r, "status").as_str(), "draft" | "returned" | "pending");
        }
        flow::is_approver_any(db, id, user.id).await || flow::actor_row(db, &r, user.id).await.is_some()
    }
}

// ── Seed quyền + roleDefaults ────────────────────────────────────────────────
pub async fn seed_perms(pg: &PgPool) -> Result<(), sqlx::Error> {
    let perms = [
        (PERM_TYPES, "Quản lý loại đề xuất (biểu mẫu, luồng duyệt), thay thế người duyệt hàng loạt"),
        (PERM_VIEW_ALL, "Xem toàn bộ đề xuất của cơ quan"),
        (PERM_INVALIDATE, "Vô hiệu hóa đề xuất đã duyệt"),
    ];
    for (code, desc) in perms {
        sqlx::query("INSERT INTO permissions (code, module, name, description) VALUES (?1, 'requests', ?2, ?3) ON CONFLICT (code) DO NOTHING")
            .bind(code)
            .bind(desc)
            .bind(desc)
            .execute(pg)
            .await?;
    }
    // roleDefaults (Node): director = tất cả; hr = quản lý loại.
    let grants: [(&str, &[&str]); 2] = [("director", &[PERM_TYPES, PERM_VIEW_ALL, PERM_INVALIDATE]), ("hr", &[PERM_TYPES])];
    for (role_code, codes) in grants {
        for code in codes {
            sqlx::query("INSERT INTO role_permissions (role_id, perm_code) SELECT r.id, ?1 FROM roles r WHERE r.code = ?2 ON CONFLICT DO NOTHING")
                .bind(code)
                .bind(role_code)
                .execute(pg)
                .await?;
        }
    }
    Ok(())
}

// ── Routes ───────────────────────────────────────────────────────────────────
pub fn routes() -> Router<AppState> {
    use http_ext as x;
    use http_list as l;
    use http_req as q;
    use http_types as t;
    Router::new()
        .route("/api/requests", get(l::list).post(q::create))
        .route("/api/requests/counts", get(l::counts))
        .route("/api/requests/report", get(l::report))
        .route("/api/requests/report/sla", get(l::report_sla))
        .route("/api/requests/types", get(t::list_types).post(t::create_type))
        .route("/api/requests/types/{tid}", get(t::type_detail).put(t::update_type).delete(t::delete_type))
        .route("/api/requests/sla/check", post(t::sla_check))
        .route("/api/requests/replace-approver", post(t::replace))
        .route("/api/requests/replace-approver/preview", get(t::replace_preview))
        .route("/api/requests/labels", get(t::labels).post(t::create_label))
        .route("/api/requests/labels/{lid}", put(t::update_label).delete(t::delete_label))
        .route("/api/requests/bulk-approve", post(q::bulk_approve))
        .route("/api/requests/link-search", get(q::link_search))
        .route("/api/requests/{id}", get(q::detail).put(q::update).delete(q::delete))
        .route("/api/requests/{id}/submit", post(q::submit))
        .route("/api/requests/{id}/approve", post(q::approve))
        .route("/api/requests/{id}/remind", post(extra::remind))
        .route("/api/requests/{id}/consult", post(extra::consult))
        .route("/api/requests/{id}/consult/{cid}", post(extra::answer_consult))
        .route("/api/requests/{id}/insert-step", post(extra::insert_step))
        .route("/api/requests/{id}/reject", post(q::reject))
        .route("/api/requests/{id}/return", post(q::give_back))
        .route("/api/requests/{id}/forward", post(q::forward))
        .route("/api/requests/{id}/transfer-step", post(q::transfer_step))
        .route("/api/requests/{id}/add-approvers", post(q::add_approvers))
        .route("/api/requests/{id}/invalidate", post(q::invalidate))
        .route("/api/requests/{id}/cancel", post(q::cancel))
        .route("/api/requests/{id}/star", post(q::star))
        .route("/api/requests/{id}/followers", put(q::set_followers))
        .route("/api/requests/{id}/follow", post(q::follow).delete(q::unfollow))
        .route("/api/requests/{id}/links", get(q::links).post(q::create_link))
        .route("/api/requests/{id}/links/{lid}", delete(q::delete_link))
        .route("/api/requests/{id}/convert-preview", get(q::convert_preview))
        .route("/api/requests/{id}/convert", post(q::convert))
        .route("/api/requests/{id}/labels", put(q::set_labels))
        .route("/api/requests/{id}/files/{fid}/lock", post(q::lock_file))
        .route("/api/requests/meta", get(x::meta))
        .route("/api/requests/flow-preview", post(x::flow_preview))
        .route("/api/requests/types/load-base", post(x::load_base))
        .route("/api/requests/types/{tid}/print-templates", get(x::print_templates).post(x::create_print))
        .route("/api/requests/types/{tid}/print-templates/sample", get(x::print_sample))
        .route("/api/requests/print-templates/{pid}", put(x::update_print).delete(x::delete_print))
        .route("/api/requests/export-group", get(x::export_group))
        // Tệp bảng gửi dạng base64 trong JSON (tối đa 4,5 triệu ký tự).
        .route("/api/requests/table-parse", post(x::table_parse).layer(DefaultBodyLimit::max(6 * 1024 * 1024)))
        .route("/api/requests/table-options", get(x::table_options))
        .route("/api/requests/{id}/print/{pid}", get(x::print))
        .route("/api/requests/{id}/esign", post(x::esign))
        .route("/api/requests/{id}/sign-approve", post(q::sign_approve))
        .route("/api/requests/{id}/tasks", post(x::create_task))
}
