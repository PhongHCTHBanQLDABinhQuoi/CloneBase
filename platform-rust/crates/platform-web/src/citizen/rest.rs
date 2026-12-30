//! meta, tổng quan, dự án, xem trước hạn, cấu hình, tác vụ nhắc hạn, chuyển tiếp sang Node cho tệp/mẫu .docx/xuất bảng tính.

use super::petition::{list_item, num_of, DUE_SQL};
use super::schedules::schedule_out;
use super::*;
use axum::extract::{Query, State};
use axum::http::HeaderMap;

/// Chuyển nguyên yêu cầu sang Node (tệp đính kèm, mẫu .docx, xuất CSV/xlsx). Node tự kiểm quyền trên cùng phiên;
/// lớp `gate` của Rust đã chặn khách/hết hạn/chưa đổi mật khẩu trước khi tới đây.
pub(super) async fn proxy_any(State(st): State<crate::AppState>, req: Request) -> Response {
    crate::proxy::proxy_handler(State(st), req).await
}
/// Phương thức không có trong Node → 404 (tránh 405 do `{id}`).
pub(super) async fn nf() -> Response {
    not_found("Không tìm thấy")
}
pub(super) fn cfg_admin(u: &User) -> bool {
    can_manage(u) || u.can(MANAGE)
}

pub(super) async fn meta(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser) -> Out {
    let c = cfg(&db).await;
    let wf = one(&db, "SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='wf_templates'", &[]).await.is_some()
        && one(&db, "SELECT 1 AS x FROM wf_templates WHERE code IN ('DKN','DKNB') AND deleted_at IS NULL AND is_active = 1", &[]).await.is_some();
    ok(json!({
        "perms": perms_of(&u),
        "labels": {
            "category": *CATEGORY, "reception_category": *RECEPTION_CATEGORY, "source": *SOURCE, "petitioner_kind": *PETITIONER_KIND,
            "reception_kind": *RECEPTION_KIND, "schedule_status": *SCHEDULE_STATUS, "reception_result": *RECEPTION_RESULT, "refuse_reason": *REFUSE_REASON,
            "status": *STATUS, "result": *RESULT, "result_for": *RESULT_FOR, "delivery_method": *DELIVERY_METHOD, "delivery_status": *DELIVERY_STATUS,
            "doc_kind": *DOC_KIND, "followup_kind": *FOLLOWUP_KIND, "template_kind": *TEMPLATE_KIND, "file_reason": *FILE_REASON, "action": *ACTION_LABEL,
        },
        "open_status": OPEN_STATUS, "conditions": *CONDITIONS, "not_accept_reasons": *NOT_ACCEPT_REASON,
        "authorities": c["authorities"], "fields": c["fields"], "types": c["types"], "remind_days": c["remind_days"],
        "public_lookup": truthy(&c, "public_lookup"), "lookup_url": "/api/public/citizen/",
        "has_projects": !project_sources(&db).await.is_empty(), "has_tasks": true, "has_workflow": wf, "create_task_default": truthy(&c, "create_task_default"),
        "today": today(),
    }))
}

pub(super) async fn overview(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser) -> Out {
    let d = today();
    let (c, cal) = (cfg(&db).await, Cal::load(&db).await);
    let soon = cal.add_working(&d, num_of(&c, "remind_days"));
    let (vw, vp) = if can_see_all(&u) { ("1=1".to_string(), vec![]) } else { ("(p.handler_id = ? OR p.created_by = ?)".to_string(), vec![P::I(u.id), P::I(u.id)]) };
    let cnt = |extra: String, extra_p: Vec<P>| {
        let db = db.clone();
        let (vw, vp) = (vw.clone(), vp.clone());
        async move {
            let mut ps = vp;
            ps.extend(extra_p);
            crate::tables_svc::count(&db, &format!("SELECT COUNT(*) FROM ct_petitions p WHERE p.deleted_at IS NULL AND {vw} AND {extra}"), &ps).await
        }
    };
    let mut counts = json!({});
    if can_see_all(&u) || can_handle(&u) {
        counts = json!({
            "new": cnt("p.status = 'new'".into(), vec![]).await, "processing": cnt("p.status = 'processing'".into(), vec![]).await, "suspended": cnt("p.status = 'suspended'".into(), vec![]).await,
            "overdue": cnt(format!("{DUE_SQL} < ?"), vec![p_s(&d)]).await,
            "soon": cnt(format!("{DUE_SQL} >= ? AND {DUE_SQL} <= ?"), vec![p_s(&d), p_s(&soon)]).await,
            "mine_open": cnt("p.handler_id = ? AND p.status IN ('new','processing','suspended')".into(), vec![P::I(u.id)]).await,
        });
        if can_see_all(&u) {
            let first = format!("{}-01", &d[..7]);
            counts["receptions_month"] = json!(crate::tables_svc::count(&db, "SELECT COUNT(*) FROM ct_receptions WHERE deleted_at IS NULL AND received_at >= ?", &[p_s(&first)]).await);
            counts["received_month"] = json!(crate::tables_svc::count(&db, "SELECT COUNT(*) FROM ct_petitions WHERE deleted_at IS NULL AND received_date >= ?", &[p_s(&first)]).await);
        }
    }
    let mine_rows = all(
        &db,
        &format!("SELECT p.* FROM ct_petitions p WHERE p.deleted_at IS NULL AND p.handler_id = ? AND p.status IN ('new','processing','suspended') ORDER BY COALESCE({DUE_SQL}, '9999') LIMIT 20"),
        &[P::I(u.id)],
    )
    .await;
    let mut mine = vec![];
    for p in &mine_rows {
        mine.push(list_item(&db, &cal, &c, &u, p).await);
    }
    let sch_rows = all(&db, "SELECT * FROM ct_schedules WHERE deleted_at IS NULL AND status <> 'cancelled' AND date >= ? ORDER BY date, start_time LIMIT 8", &[p_s(&d)]).await;
    let mut schedules = vec![];
    for s_ in sch_rows {
        schedules.push(schedule_out(&db, s_).await);
    }
    ok(json!({ "perms": perms_of(&u), "counts": counts, "mine": mine, "schedules": schedules }))
}

pub(super) async fn projects(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    // Danh mục dự án chỉ phục vụ người làm việc với sổ (xem/tiếp nhận/xử lý). Người ngoài phân hệ nhận danh sách
    // rỗng (200, để biểu mẫu không báo lỗi) — trước đây ai đăng nhập cũng lấy được mã + tên mọi dự án đầu tư.
    if !(can_see_all(&u) || can_handle(&u)) {
        return ok(json!({ "available": false, "items": [] }));
    }
    let src = project_sources(&db).await;
    let items = if src.is_empty() { vec![] } else { project_options(&db, &cut(q.get("q").map_or("", String::as_str), 100), 50).await };
    ok(json!({ "available": !src.is_empty(), "items": items }))
}

pub(super) async fn deadline_preview(Extension(CitizenService { db }): Svc, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let g = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let category = if has_key(&CATEGORY, g("category")) { g("category") } else { "kien_nghi" };
    let round = g("round").trim().parse::<i64>().ok().filter(|r| *r != 0).unwrap_or(1);
    let from = if is_ymd(g("from")) { g("from").to_string() } else { today() };
    let p = json!({ "category": category, "complaint_round": round, "received_date": from });
    let (c, cal) = (cfg(&db).await, Cal::load(&db).await);
    let t = type_cfg(&c, &p);
    let accepted = if is_ymd(g("accepted")) { Some(g("accepted")) } else { None };
    ok(json!({
        "type": type_key(&p), "label": t["label"], "initial_due": initial_due(&cal, &c, &p, None), "initial_days": t["initial_days"], "initial_unit": t["initial_unit"],
        "resolve_due": accepted.and_then(|a| resolve_due(&cal, &c, &p, a, None)), "resolve_days": t["resolve_days"], "resolve_unit": t["resolve_unit"], "basis": t["basis"],
    }))
}

pub(super) async fn get_config(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser) -> Out {
    need(cfg_admin(&u) || can_see_all(&u) || can_handle(&u), NO_PERM)?;
    let mut defaults = default_config();
    theo_cap_tren(&db, &mut defaults).await;
    ok(json!({ "config": cfg(&db).await, "defaults": defaults, "can_edit": cfg_admin(&u) }))
}

// PUT /config: chuyển Node — Node giữ bộ nhớ đệm settings của tra cứu công khai và tác vụ nhắc hạn (ghi từ Rust sẽ làm đệm Node lệch).

/// Nhắc trước hạn, cảnh báo quá hạn (mỗi hạn chỉ báo một lần). Thông báo chỉ có số vào sổ, loại đơn, hạn.
pub(super) async fn run_deadlines(db: &SqlitePool) -> Value {
    let d = today();
    let (c, cal) = (cfg(db).await, Cal::load(db).await);
    let soon = cal.add_working(&d, num_of(&c, "remind_days"));
    let (officers, managers) = (users_with_perm(db, RECEIVE).await, users_with_perm(db, MANAGE).await);
    let (mut reminded, mut overdue) = (0, 0);
    for p in all(db, "SELECT * FROM ct_petitions WHERE deleted_at IS NULL AND status IN ('new','processing')", &[]).await {
        let Some(due) = current_due(&p) else { continue };
        let phase = if s(&p, "status") == "new" { "xử lý ban đầu" } else { "giải quyết" };
        let handler = io(&p, "handler_id");
        if due < d {
            if so(&p, "overdue_notified_due").as_deref() == Some(due.as_str()) {
                continue;
            }
            let n = run(db, "UPDATE ct_petitions SET overdue_notified_due = ? WHERE id = ? AND COALESCE(overdue_notified_due, '') <> ?", &[p_s(&due), P::I(vi(&p, "id")), p_s(&due)]).await.unwrap_or(0);
            if n == 0 {
                continue;
            }
            let mut to: Vec<i64> = handler.map_or_else(|| officers.clone(), |h| vec![h]);
            to.extend(managers.iter());
            notify_petition(db, &to, &p, &format!("{} đã quá hạn {phase}", safe_title(&p)), Some(&format!("Hạn {phase}: {}", fmt_vn(&due))), None, "citizen.overdue", true).await;
            overdue += 1;
        } else if due <= soon {
            if so(&p, "reminded_due").as_deref() == Some(due.as_str()) {
                continue;
            }
            let n = run(db, "UPDATE ct_petitions SET reminded_due = ? WHERE id = ? AND COALESCE(reminded_due, '') <> ?", &[p_s(&due), P::I(vi(&p, "id")), p_s(&due)]).await.unwrap_or(0);
            if n == 0 {
                continue;
            }
            let to: Vec<i64> = handler.map_or_else(|| officers.clone(), |h| vec![h]);
            notify_petition(db, &to, &p, &format!("{} sắp đến hạn {phase}", safe_title(&p)), Some(&format!("Hạn {phase}: {}", fmt_vn(&due))), None, "citizen.deadline", false).await;
            reminded += 1;
        }
    }
    json!({ "reminded": reminded, "overdue": overdue, "date": d })
}
pub(super) async fn job_deadlines(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(cfg_admin(&u), "Chỉ người quản lý công tác tiếp công dân được chạy tác vụ")?;
    ok(run_deadlines(&db).await)
}
