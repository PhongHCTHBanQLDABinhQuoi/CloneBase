//! Phê duyệt kết quả trúng tuyển trước khi công bố. Tùy chọn, mặc định tắt; khi bật, chỉ người đứng đầu
//! (vai trò `director` hoặc người được cấu hình là giám đốc) phê duyệt được, quyền `*` không duyệt thay.
use super::campaign::load_campaign;
use super::*;
use crate::auth::AuthUser;
use axum::extract::{Json, Path};
use axum::http::HeaderMap;
use crate::meetings::{guard_csrf, now_str, Out};
use crate::node_compat::ok;

const KEY: &str = "recruit.director_approval";

pub(super) async fn enabled(svc: &RecruitService) -> bool {
    svc.setting(KEY).await == Some(Value::Bool(true))
}

/// Trạng thái phê duyệt của một đợt cho người xem; `None` khi tính năng tắt.
pub(super) async fn state(svc: &RecruitService, u: &User, c: &Value) -> Option<Value> {
    if !enabled(svc).await {
        return None;
    }
    let r = one(&svc.db, "SELECT approved_at, approved_by FROM rc_campaigns WHERE id = ?", &[P::I(vi(c, "id"))]).await.unwrap_or_default();
    let approved = !vs(&r, "approved_at").is_empty();
    let pending = vs(c, "status") == "finalized" && !approved;
    let can_approve = pending && svc.is_leader(u).await;
    // Người duyệt phải thấy đang duyệt ai: chỉ họ tên, vị trí, điểm — không thông tin liên hệ, không mở hồ sơ.
    let proposed = if can_approve {
        all(&svc.db, "SELECT x.id, x.full_name, p.position_name, x.total_score FROM rc_candidates x LEFT JOIN rc_campaign_positions p ON p.id = x.cpos_id WHERE x.campaign_id = ? AND x.deleted_at IS NULL AND x.result = 'passed' ORDER BY p.position_name, x.rank_no, x.full_name", &[P::I(vi(c, "id"))]).await
    } else {
        Vec::new()
    };
    Some(json!({
        "proposed": proposed,
        "approved_at": r["approved_at"],
        "approved_by_name": svc.name_of(r["approved_by"].as_i64()).await,
        "pending": pending,
        "can_approve": can_approve,
    }))
}

/// Kết quả đổi (xác định lại, mở lại xét chọn, quyết định đồng điểm) thì phải phê duyệt lại.
pub(super) async fn clear(svc: &RecruitService, cid: i64) -> R<()> {
    sqlx::query("UPDATE rc_campaigns SET approved_at = NULL, approved_by = NULL WHERE id = ?").bind(cid).execute(&svc.db).await.map_err(db_err)?;
    Ok(())
}

/// Chặn công bố khi tính năng bật mà chưa được phê duyệt.
pub(super) async fn require(svc: &RecruitService, cid: i64) -> R<()> {
    if enabled(svc).await && count(&svc.db, "SELECT COUNT(*) FROM rc_campaigns WHERE id = ? AND approved_at IS NOT NULL", &[P::I(cid)]).await == 0 {
        return Err(bad("Kết quả đang chờ giám đốc phê duyệt, chưa thông báo được"));
    }
    Ok(())
}

pub(super) async fn get_setting(Extension(svc): Extension<RecruitService>, AuthUser(u): AuthUser) -> Out {
    super::plan::need_admin(&svc, &u)?;
    ok(json!({ "enabled": enabled(&svc).await, "can_change": svc.has_manage(&u) }))
}

pub(super) async fn put_setting(Extension(svc): Extension<RecruitService>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !svc.has_manage(&u) {
        return Err(forbidden("Chỉ người được cấp đúng quyền quản lý tuyển dụng đổi được quy trình phê duyệt"));
    }
    let on = b["enabled"] == Value::Bool(true);
    svc.set_setting(KEY, &json!(on), u.id).await?;
    svc.audit(u.id, "recruit.approval.config", "setting", None, if on { "Bật phê duyệt kết quả trúng tuyển" } else { "Tắt phê duyệt kết quả trúng tuyển" }).await;
    ok(json!({ "enabled": on }))
}

pub(super) async fn approve(Extension(svc): Extension<RecruitService>, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    guard_csrf(&h)?;
    if !svc.is_leader(&u).await {
        return Err(forbidden("Chỉ người đứng đầu được phê duyệt kết quả trúng tuyển"));
    }
    let (c, _) = load_campaign(&svc, &u, &id).await?;
    if !enabled(&svc).await {
        return Err(bad("Chưa bật phê duyệt kết quả"));
    }
    let cid = vi(&c, "id");
    if count(&svc.db, "SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND result = 'tie'", &[P::I(cid)]).await > 0 {
        return Err(bad("Quyết định các trường hợp đồng điểm trước khi phê duyệt"));
    }
    let n = sqlx::query("UPDATE rc_campaigns SET approved_at = ?, approved_by = ? WHERE id = ? AND status = 'finalized' AND approved_at IS NULL")
        .bind(now_str()).bind(u.id).bind(cid).execute(&svc.db).await.map_err(db_err)?.rows_affected();
    if n == 0 {
        return Err(bad("Đợt không ở trạng thái chờ phê duyệt"));
    }
    svc.hist(Some(cid), None, u.id, "approve", "phê duyệt kết quả trúng tuyển").await;
    svc.audit(u.id, "recruit.result.approve", "rc_campaign", Some(cid), &format!("Phê duyệt kết quả đợt {}", vs(&c, "title"))).await;
    ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn bat_phe_duyet_thi_chan_cong_bo_va_quyen_sao_khong_duyet_thay() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        platform_core::migrate::run(&db).await.unwrap();
        sqlx::query("INSERT INTO rc_campaigns (id, title, year, status) VALUES (1, 'đợt thử', 2026, 'finalized')").execute(&db).await.unwrap();
        let svc = RecruitService::new(db);
        assert!(require(&svc, 1).await.is_ok(), "mặc định tắt thì không chặn");
        svc.set_setting(KEY, &json!(true), 1).await.unwrap();
        assert!(require(&svc, 1).await.is_err());
        let admin = User { id: 1, username: "qt".into(), perms: ["*".to_string()].into_iter().collect(), is_admin: true, department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] };
        assert!(!svc.is_leader(&admin).await);
        sqlx::query("UPDATE rc_campaigns SET approved_at = '2026-12-28 10:00:00' WHERE id = 1").execute(&svc.db).await.unwrap();
        assert!(require(&svc, 1).await.is_ok());
        clear(&svc, 1).await.unwrap();
        assert!(require(&svc, 1).await.is_err(), "kết quả đổi thì phải phê duyệt lại");
    }
}
