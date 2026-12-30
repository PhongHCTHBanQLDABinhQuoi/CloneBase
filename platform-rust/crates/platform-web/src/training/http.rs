//! HTTP routes của module training (`/api/training/*`). Port `server/modules/training/routes.js`.
//! Sự kiện A3 phát SAU khi ghi CSDL, payload tối thiểu (id), không nội dung/đáp án/tên người.

use super::validate::{num, opt, req, to_p, validate, Data, Rule, K};
use super::{
    const_defaults, exec, fmt_d, insert, keys, lookup, map_of, update, vf, vi, vo, vso, Access, EntityKind, Progress, TrainingEntity, TrainingService, COURSE_KINDS,
    COURSE_STATUS, ENR_STATUS, ITEM_KINDS, ITEM_STATUS, LESSON_KINDS, PERM_MANAGE, Q_TYPES,
};
use crate::auth::AuthUser;
use crate::meetings::{bad, conflict, forbidden, guard_csrf, into_resp, not_found, now_str, ok_count, today_str, Out};
use crate::node_compat::{csv_response, ok};
use crate::tables_svc::{all, count, one, placeholders, vs, P};
use axum::extract::{Extension, Path, Query, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::User;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;

#[path = "extra.rs"]
mod extra;

type Svc = Extension<TrainingService>;
type St = State<crate::AppState>;

fn emit(st: &crate::AppState, name: &str, actor: i64, typ: &str, mut data: Value) {
    data["type"] = json!(typ);
    data["actor_id"] = json!(actor);
    st.events.emit(name, data);
}
/// Phát các `training.completed` phát sinh trong lúc tính lại tiến độ.
fn flush(st: &crate::AppState, svc: &TrainingService) {
    for p in svc.take_completed() {
        st.events.emit("training.completed", p);
    }
}
/// Tệp bảng theo `format`: `xlsx` sinh bằng Rust, còn lại CSV. `name` không kèm đuôi.
fn table_file(q: &HashMap<String, String>, name: &str, header: &[&str], body: Vec<Vec<String>>) -> axum::response::Response {
    if !["format", "as"].iter().any(|k| q.get(*k).map(String::as_str) == Some("xlsx")) {
        return csv_response(&format!("{name}.csv"), header, body);
    }
    match crate::docgen::xlsx_bytes("Đào tạo", header, &body) {
        Ok(bytes) => (
            [(axum::http::header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string()), (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}.xlsx\""))],
            bytes,
        )
            .into_response(),
        Err(_) => into_resp(bad("Không tạo được tệp Excel")),
    }
}
fn wants_file(q: &HashMap<String, String>) -> bool {
    q.contains_key("format") || q.contains_key("as")
}
/// Tác vụ nền như Node: tự nộp bài hết giờ mỗi 10 phút, nhắc hạn một lần/ngày từ 07:30. Tắt bằng `DISABLE_JOBS=true`.
fn spawn_jobs(svc: TrainingService) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") {
        return;
    }
    let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
    rt.spawn(async move {
        let mut reminded = String::new();
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(600)).await;
            svc.expire_all().await;
            let now = now_str();
            if &now[11..16] >= "07:30" && reminded != now[..10] {
                reminded = now[..10].to_string();
                let n = svc.run_reminders().await;
                tracing::info!("training.remind: gửi {n} nhắc hạn");
            }
        }
    });
}

const PLAN_RULES: &[Rule] = &[req("year", K::Int(2000, 2100), "Năm"), req("title", K::Str(300, true), "Tên kế hoạch"), opt("note", K::Str(5000, true), "Ghi chú")];
const ITEM_RULES: &[Rule] = &[
    req("name", K::Str(300, true), "Tên khóa, lớp"), req("kind", K::Enum(ITEM_KINDS), "Hình thức"), opt("target", K::Str(1000, true), "Đối tượng"),
    opt("participants", K::Int(0, 10000), "Số người dự kiến"), opt("start_date", K::Date, "Từ ngày"), opt("end_date", K::Date, "Đến ngày"),
    opt("time_text", K::Str(100, true), "Thời gian"), opt("organizer", K::Str(300, true), "Đơn vị tổ chức"), opt("budget", K::Num(0.0, 1e12), "Kinh phí dự kiến"),
    opt("funding_source", K::Str(300, true), "Nguồn kinh phí"), opt("actual_cost", K::Num(0.0, 1e12), "Kinh phí thực hiện"), opt("status", K::Enum(ITEM_STATUS), "Trạng thái"),
    opt("note", K::Str(2000, true), "Ghi chú"), opt("sort_order", K::Int(-1_000_000, 1_000_000), "Thứ tự"),
];
const COURSE_RULES: &[Rule] = &[
    req("title", K::Str(300, true), "Tên khóa học"), opt("code", K::Str(40, true), "Mã"), opt("description", K::Str(10000, true), "Mô tả"),
    opt("category", K::Str(200, true), "Nhóm"), opt("kind", K::Enum(COURSE_KINDS), "Loại"), opt("self_enroll", K::Bool, "Tự ghi danh"),
    opt("default_due_days", K::Int(1, 730), "Hạn hoàn thành"), opt("hours", K::Num(0.0, 2000.0), "Số giờ"), opt("certificate", K::Bool, "Cấp chứng nhận"),
    opt("ack_text", K::Str(2000, true), "Lời xác nhận"), opt("status", K::Enum(COURSE_STATUS), "Trạng thái"),
];
const LESSON_RULES: &[Rule] = &[
    req("title", K::Str(300, true), "Tên bài học"), req("kind", K::Enum(LESSON_KINDS), "Loại bài học"), opt("body", K::Str(100000, false), "Nội dung"),
    opt("url", K::Str(1000, true), "Liên kết"), opt("duration_min", K::Int(0, 1440), "Thời lượng"), opt("required", K::Bool, "Bắt buộc"),
    opt("sort_order", K::Int(-1_000_000, 1_000_000), "Thứ tự"), opt("file_ids", K::IntList, "Tệp"), opt("remove_file", K::Bool, "Bỏ tệp"),
];
const QUIZ_RULES: &[Rule] = &[
    req("title", K::Str(300, true), "Tên bài kiểm tra"), opt("description", K::Str(3000, true), "Mô tả"), opt("time_limit_min", K::Int(0, 600), "Thời gian làm bài"),
    opt("max_attempts", K::Int(0, 100), "Số lần làm"), opt("pass_percent", K::Num(0.0, 100.0), "Điểm đạt"), opt("shuffle_questions", K::Bool, "Trộn câu"),
    opt("shuffle_options", K::Bool, "Trộn đáp án"), opt("draw_count", K::Int(0, 500), "Số câu rút"), opt("required", K::Bool, "Bắt buộc"),
    opt("show_answers", K::Bool, "Hiện đáp án"), opt("sort_order", K::Int(-1_000_000, 1_000_000), "Thứ tự"),
];
const TF: &[(&str, &str)] = &[("true", "Đúng"), ("false", "Sai")];
const QUESTION_RULES: &[Rule] = &[
    req("type", K::Enum(Q_TYPES), "Loại câu hỏi"), req("text", K::Str(5000, true), "Nội dung câu hỏi"), opt("options", K::List, "Phương án"),
    opt("points", K::Num(0.25, 100.0), "Điểm"), opt("explanation", K::Str(3000, true), "Giải thích"), opt("answer_hint", K::Str(3000, true), "Gợi ý chấm"),
    opt("sort_order", K::Int(-1_000_000, 1_000_000), "Thứ tự"), opt("active", K::Bool, "Đang dùng"), opt("correct_tf", K::Enum(TF), "Đáp án"),
];
const CFG_RULES: &[Rule] = &[
    opt("remind_days", K::Int(0, 60), "Số ngày nhắc trước hạn"), opt("default_due_days", K::Int(1, 730), "Hạn hoàn thành mặc định"),
    opt("default_pass_percent", K::Num(0.0, 100.0), "Điểm đạt mặc định"), opt("notify_manager_overdue", K::Bool, ""), opt("hrm_sync", K::Bool, ""),
    opt("cert_prefix", K::Str(10, true), "Tiền tố số chứng nhận"),
];
const CERT_RULES: &[Rule] = &[
    req("title", K::Str(120, true), "Tiêu đề"), opt("subtitle", K::Str(300, true), ""), req("body", K::Str(3000, false), "Nội dung"),
    opt("signer_title", K::Str(120, true), ""), opt("signer_name", K::Str(120, true), ""), opt("place", K::Str(120, true), ""),
];
const ENROLL_MODES: &[(&str, &str)] = &[("department", ""), ("position", ""), ("users", ""), ("all", "")];

pub fn routes_with(svc: TrainingService) -> Router<crate::AppState> {
    spawn_jobs(svc.clone());
    Router::new()
        .merge(extra::routes())
        .route("/api/training/meta", get(meta))
        .route("/api/training/counts", get(counts))
        .route("/api/training/settings", get(get_settings).put(put_settings))
        .route("/api/training/plans", get(list_plans).post(create_plan))
        .route("/api/training/plans/{id}", get(get_plan).put(update_plan).delete(delete_plan))
        .route("/api/training/plans/{id}/items", post(add_item))
        .route("/api/training/plans/{id}/items/{iid}", put(update_item).delete(delete_item))
        .route("/api/training/plans/{id}/items/{iid}/course", post(item_to_course))
        .route("/api/training/plans/{id}/submit", post(submit_plan))
        .route("/api/training/plans/{id}/approve", post(approve_plan))
        .route("/api/training/plans/{id}/reject", post(reject_plan))
        .route("/api/training/plans/{id}/export", get(export_plan))
        .route("/api/training/courses", get(list_courses).post(create_course))
        .route("/api/training/courses/{id}", get(get_course).put(update_course).delete(delete_course))
        .route("/api/training/courses/{id}/graders", put(set_graders))
        .route("/api/training/courses/{id}/lessons", post(add_lesson))
        .route("/api/training/courses/{id}/lessons/reorder", post(reorder_lessons))
        .route("/api/training/lessons/{lid}", put(update_lesson).delete(delete_lesson))
        .route("/api/training/courses/{id}/quizzes", post(add_quiz))
        .route("/api/training/quizzes/{qzid}", put(update_quiz).delete(delete_quiz))
        .route("/api/training/quizzes/{qzid}/questions", get(list_questions).post(add_question))
        .route("/api/training/questions/{qid}", put(update_question).delete(delete_question))
        .route("/api/training/courses/{id}/enrollments", get(list_enrollments))
        .route("/api/training/courses/{id}/enroll", post(do_enroll))
        .route("/api/training/courses/{id}/self-enroll", post(self_enroll))
        .route("/api/training/courses/{id}/remind", post(remind_course))
        .route("/api/training/enrollments/{eid}", put(update_enrollment).delete(cancel_enrollment))
        .route("/api/training/enrollments/{eid}/hrm-sync", post(hrm_sync))
        .route("/api/training/enrollments/{eid}/certificate", get(certificate))
        .route("/api/training/enrollments/{eid}/certificate.pdf", get(certificate_pdf))
        .route("/api/training/enrollments/{eid}/certificate/send", post(certificate_send))
        .route("/api/training/enrollments/{eid}/certificate/file", post(certificate_file))
        .route("/api/training/my", get(my_courses))
        .route("/api/training/learn/{id}", get(learn))
        .route("/api/training/learn/{id}/lessons/{lid}/done", post(lesson_done))
        .route("/api/training/learn/{id}/ack", post(ack))
        .route("/api/training/quizzes/{qzid}/start", post(start_attempt))
        .route("/api/training/attempts/{aid}", get(get_attempt))
        .route("/api/training/attempts/{aid}/answers", put(save_answers))
        .route("/api/training/attempts/{aid}/submit", post(submit))
        .route("/api/training/grading", get(grading_list))
        .route("/api/training/attempts/{aid}/grade", post(grade))
        .route("/api/training/reports", get(reports))
        .layer(Extension(svc))
}

fn need_manage(u: &User) -> Result<(), axum::response::Response> {
    if !u.can(PERM_MANAGE) {
        return Err(into_resp(forbidden("Chỉ người có quyền quản lý đào tạo được thực hiện")));
    }
    Ok(())
}
fn pid(p: &str) -> Result<i64, axum::response::Response> {
    p.parse().map_err(|_| into_resp(not_found("Không tìm thấy")))
}

// ── META, CẤU HÌNH ───────────────────────────────────────────────────────────────────────────
async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let (cfg_def, cert_def, legal, vars) = const_defaults();
    let _ = (cfg_def, cert_def, vars);
    ok(json!({
        "perms": {
            "manage": svc.can_manage(&u), "leader": svc.is_leader(&u).await || u.is_admin,
            "grader": !svc.grader_course_ids(u.id).await.is_empty() || svc.can_manage(&u), "manager": !u.managed_dept_ids.is_empty(),
        },
        "plan_status": map_of(super::PLAN_STATUS), "item_kinds": map_of(ITEM_KINDS), "item_status": map_of(ITEM_STATUS),
        "course_kinds": map_of(COURSE_KINDS), "course_status": map_of(COURSE_STATUS), "lesson_kinds": map_of(LESSON_KINDS),
        "q_types": map_of(Q_TYPES), "enr_status": map_of(ENR_STATUS), "cfg": svc.cfg().await, "legal_basis": legal,
        "has_hrm": svc.table_exists("hrm_trainings").await, "today": today_str(),
    }))
}
async fn counts(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let gids = if svc.can_manage(&u) { None } else { Some(svc.grader_course_ids(u.id).await) };
    let grading = match &gids {
        Some(g) if g.is_empty() => 0,
        Some(g) => one(&svc.db, &format!("SELECT COUNT(*) AS n FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE a.status = 'pending_grading' AND q.course_id IN ({})", placeholders(g.len())), &g.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await.map_or(0, |r| vi(&r, "n")),
        None => one(&svc.db, "SELECT COUNT(*) AS n FROM tr_attempts a WHERE a.status = 'pending_grading'", &[]).await.map_or(0, |r| vi(&r, "n")),
    };
    let todo = one(&svc.db, "SELECT COUNT(*) AS n FROM tr_enrollments e JOIN tr_courses k ON k.id = e.course_id AND k.deleted_at IS NULL AND k.status = 'published' WHERE e.user_id = ? AND e.status = 'active'", &[P::I(u.id)]).await.map_or(0, |r| vi(&r, "n"));
    let plans = if svc.is_leader(&u).await || u.is_admin { one(&svc.db, "SELECT COUNT(*) AS n FROM tr_plans WHERE deleted_at IS NULL AND status = 'submitted'", &[]).await.map_or(0, |r| vi(&r, "n")) } else { 0 };
    ok(json!({ "todo": todo, "grading": grading, "plans": plans }))
}
async fn get_settings(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    let (cfg_def, _, legal, vars) = const_defaults();
    let cert_def = svc.default_cert_co_quan().await;
    ok(json!({ "cfg": svc.cfg().await, "certificate": svc.cert_template().await, "defaults": { "cfg": cfg_def, "certificate": cert_def }, "vars": vars, "legal_basis": legal }))
}
async fn put_settings(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    // Kiểm cả hai phần trước khi ghi.
    let cfg = match b.get("cfg").filter(|c| c.is_object()) {
        Some(c) => Some(validate(c, CFG_RULES, true)?),
        None => None,
    };
    let cert = match b.get("certificate").filter(|c| c.is_object()) {
        Some(c) => Some(validate(c, CERT_RULES, false)?),
        None => None,
    };
    if let Some(c) = cfg {
        if c.s("cert_prefix").is_some_and(|p| !p.chars().all(|x| x.is_ascii_alphanumeric() || x == '-')) {
            return Err(into_resp(bad("Tiền tố số chứng nhận không đúng định dạng")));
        }
        let mut cur = svc.cfg().await;
        for (k, v) in c.0 {
            cur[k] = if ["notify_manager_overdue", "hrm_sync"].contains(&k) && !v.is_null() { json!(v == json!(1)) } else { v };
        }
        svc.set_setting("training.config", &cur, u.id).await.map_err(into_resp)?;
    }
    if let Some(c) = cert {
        let m: serde_json::Map<String, Value> = c.0.into_iter().map(|(k, v)| (k.to_string(), v)).collect();
        svc.set_setting("training.certificate", &Value::Object(m), u.id).await.map_err(into_resp)?;
    }
    svc.audit(u.id, "training.settings", "training", None, "Cập nhật cấu hình đào tạo – bồi dưỡng").await;
    emit(&st, "training.settings.updated", u.id, "training", json!({}));
    ok(json!({ "ok": true }))
}

// ── KẾ HOẠCH ─────────────────────────────────────────────────────────────────────────────────
async fn can_see_plans_guard(svc: &TrainingService, u: &User) -> Result<(), axum::response::Response> {
    if !svc.can_see_plans(u).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem kế hoạch đào tạo")));
    }
    Ok(())
}
async fn load_plan(svc: &TrainingService, id: i64) -> Result<Value, axum::response::Response> {
    one(&svc.db, "SELECT * FROM tr_plans WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| into_resp(not_found("Không tìm thấy kế hoạch")))
}
async fn plan_items(svc: &TrainingService, pid: i64) -> Vec<Value> {
    all(&svc.db, "SELECT i.*, c.title AS course_title, c.status AS course_status FROM tr_plan_items i LEFT JOIN tr_courses c ON c.id = i.course_id AND c.deleted_at IS NULL WHERE i.plan_id = ? AND i.deleted_at IS NULL ORDER BY i.sort_order, i.start_date, i.id", &[P::I(pid)]).await
}
async fn list_plans(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    can_see_plans_guard(&svc, &u).await?;
    let y: Option<i64> = q.get("year").and_then(|s| s.parse().ok());
    let rows = match y {
        Some(y) => all(&svc.db, "SELECT p.*, u.full_name AS created_by_name, (SELECT COUNT(*) FROM tr_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS item_count, (SELECT COALESCE(SUM(budget),0) FROM tr_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL AND i.status <> 'cancelled') AS total_budget FROM tr_plans p LEFT JOIN users u ON u.id = p.created_by WHERE p.deleted_at IS NULL AND p.year = ? ORDER BY p.year DESC, p.id DESC", &[P::I(y)]).await,
        None => all(&svc.db, "SELECT p.*, u.full_name AS created_by_name, (SELECT COUNT(*) FROM tr_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL) AS item_count, (SELECT COALESCE(SUM(budget),0) FROM tr_plan_items i WHERE i.plan_id = p.id AND i.deleted_at IS NULL AND i.status <> 'cancelled') AS total_budget FROM tr_plans p LEFT JOIN users u ON u.id = p.created_by WHERE p.deleted_at IS NULL ORDER BY p.year DESC, p.id DESC", &[]).await,
    };
    ok(json!(rows))
}
fn str_field(b: &Value, k: &str) -> Option<String> {
    b.get(k).and_then(|v| v.as_str()).map(String::from)
}
async fn create_plan(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let d = validate(&b, PLAN_RULES, false)?;
    let t = now_str();
    let mut cols = d.cols(&[]);
    cols.extend([("status", P::S("draft".into())), ("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]);
    let id = insert(&svc.db, "tr_plans", &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.plan.create", "tr_plan", Some(id), &format!("Lập kế hoạch đào tạo, bồi dưỡng: {}", d.s("title").unwrap_or(""))).await;
    emit(&st, "training.plan.created", u.id, "tr_plan", json!({ "id": id }));
    ok(json!({ "id": id }))
}
async fn get_plan(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    can_see_plans_guard(&svc, &u).await?;
    let p = load_plan(&svc, pid(&id)?).await?;
    let extra = json!({
        "created_by_name": svc.name_of(vo(&p, "created_by")).await, "submitted_by_name": svc.name_of(vo(&p, "submitted_by")).await, "decided_by_name": svc.name_of(vo(&p, "decided_by")).await,
        "items": plan_items(&svc, vi(&p, "id")).await,
        "can_edit": svc.can_manage(&u) && ["draft", "rejected"].contains(&vs(&p, "status").as_str()), "can_update_items": svc.can_manage(&u),
        "can_decide": vs(&p, "status") == "submitted" && (svc.is_leader(&u).await || u.is_admin),
    });
    ok(merge(p, extra))
}
async fn editable_plan(svc: &TrainingService, u: &User, id: i64) -> Result<Value, axum::response::Response> {
    need_manage(u)?;
    let p = load_plan(svc, id).await?;
    if !["draft", "rejected"].contains(&vs(&p, "status").as_str()) {
        return Err(into_resp(bad("Kế hoạch đã trình hoặc đã duyệt, không sửa được")));
    }
    Ok(p)
}
async fn update_plan(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, pid(&id)?).await?;
    let mut cols = validate(&b, PLAN_RULES, true)?.cols(&[]);
    cols.push(("updated_at", P::S(now_str())));
    update(&svc.db, "tr_plans", vi(&p, "id"), &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.plan.update", "tr_plan", Some(vi(&p, "id")), &format!("Sửa kế hoạch đào tạo: {}", vs(&p, "title"))).await;
    emit(&st, "training.plan.updated", u.id, "tr_plan", json!({ "id": vi(&p, "id") }));
    ok(json!({ "ok": true }))
}
async fn delete_plan(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, pid(&id)?).await?;
    update(&svc.db, "tr_plans", vi(&p, "id"), &[("deleted_at", P::S(now_str()))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.plan.delete", "tr_plan", Some(vi(&p, "id")), &format!("Xóa kế hoạch đào tạo: {}", vs(&p, "title"))).await;
    emit(&st, "training.plan.deleted", u.id, "tr_plan", json!({ "id": vi(&p, "id") }));
    ok(json!({ "ok": true }))
}
fn check_item(start: Option<&str>, end: Option<&str>) -> Result<(), axum::response::Response> {
    match (start.filter(|s| !s.is_empty()), end.filter(|s| !s.is_empty())) {
        (Some(s), Some(e)) if e < s => Err(into_resp(bad("“Đến ngày” phải sau “Từ ngày”"))),
        _ => Ok(()),
    }
}
async fn add_item(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, pid(&id)?).await?;
    let d = validate(&b, ITEM_RULES, false)?;
    check_item(d.s("start_date"), d.s("end_date"))?;
    let t = now_str();
    let mut cols = d.cols(&["status"]);
    cols.extend([("status", P::S(d.s("status").unwrap_or("planned").into())), ("plan_id", P::I(vi(&p, "id"))), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]);
    let id = insert(&svc.db, "tr_plan_items", &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.plan.item", "tr_plan", Some(vi(&p, "id")), &format!("Thêm khóa {} vào kế hoạch {}", d.s("name").unwrap_or(""), vs(&p, "title"))).await;
    emit(&st, "training.plan.updated", u.id, "tr_plan", json!({ "id": vi(&p, "id"), "item_id": id }));
    ok(json!({ "id": id }))
}
async fn load_item(svc: &TrainingService, pid: i64, iid: i64) -> Result<Value, axum::response::Response> {
    one(&svc.db, "SELECT * FROM tr_plan_items WHERE id = ? AND plan_id = ? AND deleted_at IS NULL", &[P::I(iid), P::I(pid)]).await.ok_or_else(|| into_resp(not_found("Không tìm thấy dòng kế hoạch")))
}
async fn update_item(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(String, String)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let p = load_plan(&svc, pid(&id)?).await?;
    let it = load_item(&svc, vi(&p, "id"), pid(&iid)?).await?;
    let mut d = validate(&b, ITEM_RULES, true)?;
    // Kế hoạch đã trình/duyệt: chỉ cập nhật tình hình thực hiện.
    if !["draft", "rejected"].contains(&vs(&p, "status").as_str()) {
        d.0.retain(|(k, _)| ["status", "actual_cost", "note"].contains(k));
    }
    let start = if d.has("start_date") { d.s("start_date").map(String::from) } else { vso(&it, "start_date") };
    let end = if d.has("end_date") { d.s("end_date").map(String::from) } else { vso(&it, "end_date") };
    check_item(start.as_deref(), end.as_deref())?;
    let mut cols = d.cols(&[]);
    cols.push(("updated_at", P::S(now_str())));
    update(&svc.db, "tr_plan_items", vi(&it, "id"), &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.plan.item", "tr_plan", Some(vi(&p, "id")), &format!("Cập nhật khóa {} trong kế hoạch {}", vs(&it, "name"), vs(&p, "title"))).await;
    emit(&st, "training.plan.updated", u.id, "tr_plan", json!({ "id": vi(&p, "id"), "item_id": vi(&it, "id") }));
    ok(json!({ "ok": true }))
}
async fn delete_item(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(String, String)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, pid(&id)?).await?;
    let it = load_item(&svc, vi(&p, "id"), pid(&iid)?).await?;
    update(&svc.db, "tr_plan_items", vi(&it, "id"), &[("deleted_at", P::S(now_str()))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.plan.item", "tr_plan", Some(vi(&p, "id")), &format!("Bỏ khóa {} khỏi kế hoạch {}", vs(&it, "name"), vs(&p, "title"))).await;
    emit(&st, "training.plan.updated", u.id, "tr_plan", json!({ "id": vi(&p, "id"), "item_id": vi(&it, "id") }));
    ok(json!({ "ok": true }))
}
async fn item_to_course(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, iid)): Path<(String, String)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let p = load_plan(&svc, pid(&id)?).await?;
    let it = load_item(&svc, vi(&p, "id"), pid(&iid)?).await?;
    if svc.get_course(vi(&it, "course_id")).await.is_some() {
        return Err(into_resp(bad("Dòng kế hoạch đã có khóa học nội bộ")));
    }
    let t = now_str();
    let name = vs(&it, "name");
    let target = vso(&it, "target");
    let cid = insert(&svc.db, "tr_courses", &[
        ("title", P::S(name.clone())), ("description", crate::tables_svc::ps_(target.map(|x| format!("Đối tượng: {x}")).as_deref())), ("kind", P::S("course".into())), ("status", P::S("draft".into())),
        ("plan_item_id", P::I(vi(&it, "id"))), ("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t.clone())),
    ]).await.map_err(into_resp)?;
    update(&svc.db, "tr_courses", cid, &[("code", P::S(format!("KH-{cid:04}")))]).await.map_err(into_resp)?;
    update(&svc.db, "tr_plan_items", vi(&it, "id"), &[("course_id", P::I(cid)), ("updated_at", P::S(t))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.course.create", "tr_course", Some(cid), &format!("Tạo khóa học nội bộ từ kế hoạch: {name}")).await;
    emit(&st, "training.course.created", u.id, "tr_course", json!({ "id": cid }));
    ok(json!({ "course_id": cid }))
}
async fn submit_plan(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let p = editable_plan(&svc, &u, pid(&id)?).await?;
    if plan_items(&svc, vi(&p, "id")).await.is_empty() {
        return Err(into_resp(bad("Kế hoạch chưa có khóa, lớp nào")));
    }
    update(&svc.db, "tr_plans", vi(&p, "id"), &[("status", P::S("submitted".into())), ("submitted_at", P::S(now_str())), ("submitted_by", P::I(u.id)), ("decision_note", P::N), ("updated_at", P::S(now_str()))]).await.map_err(into_resp)?;
    let to = svc.director_ids().await;
    svc.notify(&to, "training.plan", &format!("Trình duyệt kế hoạch đào tạo, bồi dưỡng năm {}: {}", vi(&p, "year"), vs(&p, "title")), None, &format!("/training/plans/{}", vi(&p, "id")), "tr_plan", vi(&p, "id"), Some(u.id)).await;
    svc.audit(u.id, "training.plan.submit", "tr_plan", Some(vi(&p, "id")), &format!("Trình duyệt kế hoạch đào tạo {}", vs(&p, "title"))).await;
    emit(&st, "training.plan.submitted", u.id, "tr_plan", json!({ "id": vi(&p, "id") }));
    ok(json!({ "ok": true }))
}
async fn decide_plan(st: &crate::AppState, svc: &TrainingService, u: &User, id: i64, note: Option<&str>, approve: bool) -> Out {
    let p = load_plan(svc, id).await?;
    if !(svc.is_leader(u).await || u.is_admin) {
        return Err(into_resp(forbidden("Chỉ lãnh đạo Ban được duyệt kế hoạch đào tạo")));
    }
    if vs(&p, "status") != "submitted" {
        return Err(into_resp(bad("Kế hoạch không ở trạng thái chờ duyệt")));
    }
    if !approve && note.map(str::trim).unwrap_or("").is_empty() {
        return Err(into_resp(bad("Nhập lý do không duyệt")));
    }
    update(&svc.db, "tr_plans", id, &[("status", P::S(if approve { "approved" } else { "rejected" }.into())), ("decided_by", P::I(u.id)), ("decided_at", P::S(now_str())), ("decision_note", crate::tables_svc::ps_(note)), ("updated_at", P::S(now_str()))]).await.map_err(into_resp)?;
    let mut to = vec![];
    to.extend(vo(&p, "created_by"));
    to.extend(vo(&p, "submitted_by"));
    svc.notify(&to, "training.plan", &format!("{} kế hoạch đào tạo: {}", if approve { "Đã duyệt" } else { "Không duyệt" }, vs(&p, "title")), note, &format!("/training/plans/{id}"), "tr_plan", id, Some(u.id)).await;
    svc.audit(u.id, if approve { "training.plan.approve" } else { "training.plan.reject" }, "tr_plan", Some(id), &format!("{} kế hoạch đào tạo {}", if approve { "Duyệt" } else { "Không duyệt" }, vs(&p, "title"))).await;
    emit(st, if approve { "training.plan.approved" } else { "training.plan.rejected" }, u.id, "tr_plan", json!({ "id": id }));
    ok(json!({ "ok": true }))
}
async fn approve_plan(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide_plan(&st, &svc, &u, pid(&id)?, body.and_then(|b| str_field(&b, "note")).as_deref(), true).await
}
async fn reject_plan(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    decide_plan(&st, &svc, &u, pid(&id)?, body.and_then(|b| str_field(&b, "note")).as_deref(), false).await
}
async fn export_plan(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>) -> axum::response::Response {
    match async {
        can_see_plans_guard(&svc, &u).await?;
        let p = load_plan(&svc, pid(&id)?).await?;
        let rows = plan_items(&svc, vi(&p, "id")).await;
        let header = ["STT", "Khóa, lớp", "Hình thức", "Đối tượng", "Số người", "Từ ngày", "Đến ngày", "Thời gian", "Đơn vị tổ chức", "Kinh phí dự kiến (đồng)", "Nguồn kinh phí", "Kinh phí thực hiện (đồng)", "Trạng thái", "Ghi chú"];
        let body: Vec<Vec<String>> = rows.iter().enumerate().map(|(i, x)| vec![
            (i + 1).to_string(), vs(x, "name"), lookup(ITEM_KINDS, &vs(x, "kind")).unwrap_or("").into(), vs(x, "target"), vo(x, "participants").map_or(String::new(), |n| n.to_string()),
            vs(x, "start_date"), vs(x, "end_date"), vs(x, "time_text"), vs(x, "organizer"), x["budget"].as_f64().map_or(String::new(), |n| n.to_string()), vs(x, "funding_source"), x["actual_cost"].as_f64().map_or(String::new(), |n| n.to_string()),
            lookup(ITEM_STATUS, &vs(x, "status")).unwrap_or("").into(), vs(x, "note"),
        ]).collect();
        Ok::<_, axum::response::Response>(table_file(&q, &format!("ke-hoach-dao-tao-{}", vi(&p, "year")), &header, body))
    }.await {
        Ok(r) => r,
        Err(r) => r,
    }
}

// ── KHÓA HỌC (quản lý) ───────────────────────────────────────────────────────────────────────
async fn load_course(svc: &TrainingService, id: i64) -> Result<Value, axum::response::Response> {
    svc.get_course(id).await.ok_or_else(|| into_resp(not_found("Không tìm thấy khóa học")))
}
async fn need_staff(svc: &TrainingService, u: &User, cid: i64) -> Result<(), axum::response::Response> {
    if !svc.can_grade(u, cid).await {
        return Err(into_resp(forbidden("Chỉ người quản lý đào tạo và người chấm của khóa được xem")));
    }
    Ok(())
}
async fn list_courses(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let mut where_: Vec<String> = vec!["c.deleted_at IS NULL".into()];
    let mut ps: Vec<P> = vec![];
    if !svc.can_manage(&u) {
        let gids = svc.grader_course_ids(u.id).await;
        where_.push(format!("({}(c.status = 'published' AND (c.self_enroll = 1 OR EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = c.id AND e.user_id = ? AND e.status <> 'cancelled'))))", if gids.is_empty() { String::new() } else { format!("c.id IN ({}) OR ", placeholders(gids.len())) }));
        ps.extend(gids.iter().map(|x| P::I(*x)));
        ps.push(P::I(u.id));
    }
    if let Some(s) = q.get("status").filter(|s| keys(COURSE_STATUS).contains(&s.as_str())) {
        where_.push("c.status = ?".into());
        ps.push(P::S(s.clone()));
    }
    if let Some(s) = q.get("kind").filter(|s| keys(COURSE_KINDS).contains(&s.as_str())) {
        where_.push("c.kind = ?".into());
        ps.push(P::S(s.clone()));
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        where_.push("(c.title LIKE ? OR c.code LIKE ? OR c.category LIKE ?)".into());
        for _ in 0..3 {
            ps.push(P::S(format!("%{s}%")));
        }
    }
    let where_sql = where_.join(" AND ");
    // Đếm tổng số khóa NHÌN THẤY (sau khi đã lọc theo quyền trong WHERE) để báo giao diện khi bị cắt trần 500.
    let total = count(&svc.db, &format!("SELECT COUNT(*) FROM tr_courses c WHERE {where_sql}"), &ps).await;
    ps.push(P::S(today_str()));
    let sql = format!(
        "SELECT c.*, (SELECT COUNT(*) FROM tr_lessons l WHERE l.course_id = c.id AND l.deleted_at IS NULL) AS lesson_count, (SELECT COUNT(*) FROM tr_quizzes q WHERE q.course_id = c.id AND q.deleted_at IS NULL) AS quiz_count, (SELECT COUNT(*) FROM tr_enrollments e WHERE e.course_id = c.id AND e.status <> 'cancelled') AS enrolled, (SELECT COUNT(*) FROM tr_enrollments e WHERE e.course_id = c.id AND e.status = 'completed') AS completed, (SELECT COUNT(*) FROM tr_enrollments e WHERE e.course_id = c.id AND e.status = 'active' AND e.due_date < ?) AS overdue FROM tr_courses c WHERE {where_sql} ORDER BY CASE c.status WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, c.id DESC LIMIT 500"
    );
    // today() dùng tham số cuối trong Node nhưng cần đứng đầu các tham số chính trong SELECT con; đặt ngay sau mệnh đề WHERE để khớp placeholder.
    let mut ps2 = vec![ps.pop().unwrap()];
    ps2.extend(ps);
    let rows = all(&svc.db, &sql, &ps2).await;
    let truncated = rows.len() as i64 >= 500 && total > rows.len() as i64;
    ok_count(json!(rows), total, truncated)
}
async fn create_course(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let d = validate(&b, &COURSE_RULES[..COURSE_RULES.len() - 1], false)?;
    let kind = d.s("kind").unwrap_or("course").to_string();
    let t = now_str();
    let mut cols = d.cols(&["kind", "self_enroll", "certificate"]);
    cols.extend([
        ("kind", P::S(kind.clone())), ("status", P::S("draft".into())), ("self_enroll", P::I(d.i("self_enroll").unwrap_or(0))), ("certificate", P::I(d.i("certificate").unwrap_or(0))),
        ("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]);
    let cid = insert(&svc.db, "tr_courses", &cols).await.map_err(into_resp)?;
    if d.s("code").unwrap_or("").is_empty() {
        update(&svc.db, "tr_courses", cid, &[("code", P::S(format!("{}-{cid:04}", if kind == "policy" { "QC" } else { "KH" })))]).await.map_err(into_resp)?;
    }
    svc.audit(u.id, "training.course.create", "tr_course", Some(cid), &format!("Tạo {}: {}", if kind == "policy" { "tài liệu cần xác nhận" } else { "khóa học" }, d.s("title").unwrap_or(""))).await;
    emit(&st, "training.course.created", u.id, "tr_course", json!({ "id": cid }));
    ok(json!({ "id": cid }))
}
async fn get_course(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let c = load_course(&svc, pid(&id)?).await?;
    need_staff(&svc, &u, vi(&c, "id")).await?;
    let mut qz = svc.quizzes(vi(&c, "id")).await;
    for q in &mut qz {
        let n = one(&svc.db, "SELECT COUNT(*) AS n FROM tr_questions WHERE quiz_id = ? AND deleted_at IS NULL AND active = 1", &[P::I(vi(q, "id"))]).await.map_or(0, |r| vi(&r, "n"));
        if let Value::Object(m) = q {
            m.insert("question_count".into(), json!(n));
        }
    }
    let mut ls = svc.lessons(vi(&c, "id")).await;
    for l in &mut ls {
        let file = match vo(l, "file_id") {
            Some(fid) => one(&svc.db, "SELECT id, original_name, mime, size FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(fid)]).await,
            None => None,
        };
        if let Value::Object(m) = l {
            m.insert("file".into(), file.unwrap_or(Value::Null));
        }
    }
    let graders = all(&svc.db, "SELECT g.user_id, u.full_name FROM tr_course_graders g JOIN users u ON u.id = g.user_id WHERE g.course_id = ? ORDER BY u.full_name", &[P::I(vi(&c, "id"))]).await;
    let stats = one(&svc.db, "SELECT COUNT(*) AS enrolled, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed, SUM(CASE WHEN status = 'active' AND due_date < ? THEN 1 ELSE 0 END) AS overdue FROM tr_enrollments WHERE course_id = ? AND status <> 'cancelled'", &[P::S(today_str()), P::I(vi(&c, "id"))]).await;
    let plan_item = match vo(&c, "plan_item_id") {
        Some(piid) => one(&svc.db, "SELECT i.id, i.name, i.plan_id, p.title AS plan_title FROM tr_plan_items i JOIN tr_plans p ON p.id = i.plan_id WHERE i.id = ?", &[P::I(piid)]).await,
        None => None,
    };
    ok(merge(c, json!({ "lessons": ls, "quizzes": qz, "can_manage": svc.can_manage(&u), "graders": graders, "stats": stats, "plan_item": plan_item })))
}
async fn update_course(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let mut d = validate(&b, COURSE_RULES, true)?;
    // Cột NOT NULL: bỏ qua giá trị null.
    d.0.retain(|(k, v)| !(v.is_null() && ["kind", "status", "self_enroll", "certificate"].contains(k)));
    let cid = vi(&c, "id");
    if d.s("kind").is_some_and(|k| k != vs(&c, "kind"))
        && one(&svc.db, "SELECT COUNT(*) AS n FROM tr_enrollments WHERE course_id = ? AND status <> 'cancelled'", &[P::I(cid)]).await.map_or(0, |r| vi(&r, "n")) > 0
    {
        return Err(into_resp(bad("Khóa đã có học viên, không đổi loại được")));
    }
    let status = d.s("status").map(String::from);
    let mut cols = d.cols(&[]);
    cols.push(("updated_at", P::S(now_str())));
    if status.as_deref() == Some("published") && vs(&c, "status") != "published" {
        let has_content = !svc.lessons(cid).await.is_empty() || !svc.quizzes(cid).await.is_empty();
        let kind = d.s("kind").map_or_else(|| vs(&c, "kind"), String::from);
        if !has_content && kind != "policy" {
            return Err(into_resp(bad("Khóa học chưa có bài học hoặc bài kiểm tra")));
        }
        for q in svc.quizzes(cid).await {
            if svc.questions(vi(&q, "id"), true).await.is_empty() {
                return Err(into_resp(bad(format!("Bài kiểm tra “{}” chưa có câu hỏi", vs(&q, "title")))));
            }
        }
        cols.push(("published_at", P::S(now_str())));
    }
    update(&svc.db, "tr_courses", cid, &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.course.update", "tr_course", Some(cid), &format!("Cập nhật khóa học {}{}", vs(&c, "title"), status.and_then(|s| lookup(COURSE_STATUS, &s)).map(|s| format!(": {s}")).unwrap_or_default())).await;
    emit(&st, "training.course.updated", u.id, "tr_course", json!({ "id": cid }));
    ok(json!({ "ok": true }))
}
async fn delete_course(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    if one(&svc.db, "SELECT COUNT(*) AS n FROM tr_enrollments WHERE course_id = ? AND status <> 'cancelled'", &[P::I(vi(&c, "id"))]).await.map_or(0, |r| vi(&r, "n")) > 0 {
        return Err(into_resp(bad("Khóa học đã có học viên; chuyển sang “Đã lưu trữ” thay vì xóa")));
    }
    update(&svc.db, "tr_courses", vi(&c, "id"), &[("deleted_at", P::S(now_str()))]).await.map_err(into_resp)?;
    exec(&svc.db, "UPDATE tr_plan_items SET course_id = NULL WHERE course_id = ?", &[P::I(vi(&c, "id"))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.course.delete", "tr_course", Some(vi(&c, "id")), &format!("Xóa khóa học {}", vs(&c, "title"))).await;
    emit(&st, "training.course.deleted", u.id, "tr_course", json!({ "id": vi(&c, "id") }));
    ok(json!({ "ok": true }))
}
async fn set_graders(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let ids: Vec<i64> = validate(&b, &[req("user_ids", K::IntList, "Người chấm")], false)?.ints("user_ids");
    exec(&svc.db, "DELETE FROM tr_course_graders WHERE course_id = ?", &[P::I(vi(&c, "id"))]).await.map_err(into_resp)?;
    let mut seen = std::collections::HashSet::new();
    for uid in ids {
        if !seen.insert(uid) {
            continue;
        }
        if one(&svc.db, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL AND status = 'active'", &[P::I(uid)]).await.is_some() {
            let _ = exec(&svc.db, "INSERT INTO tr_course_graders (course_id, user_id) VALUES (?, ?)", &[P::I(vi(&c, "id")), P::I(uid)]).await;
        }
    }
    svc.audit(u.id, "training.course.graders", "tr_course", Some(vi(&c, "id")), &format!("Cập nhật người chấm tự luận khóa {}", vs(&c, "title"))).await;
    emit(&st, "training.course.updated", u.id, "tr_course", json!({ "id": vi(&c, "id") }));
    ok(json!({ "ok": true }))
}

// ── Bài học ──────────────────────────────────────────────────────────────────────────────────
fn check_lesson(kind: &str, url: Option<&str>, body: Option<&str>, new_url: Option<&str>) -> Result<(), axum::response::Response> {
    if let Some(u) = new_url.filter(|u| !u.is_empty()) {
        let low = u.to_ascii_lowercase();
        let rest = low.strip_prefix("http://").or_else(|| low.strip_prefix("https://"));
        if rest.is_none_or(str::is_empty) || u.chars().any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '"')) {
            return Err(into_resp(bad("Liên kết phải bắt đầu bằng http:// hoặc https://")));
        }
    }
    if kind == "link" && url.unwrap_or("").is_empty() {
        return Err(into_resp(bad("Nhập liên kết")));
    }
    if kind == "text" && body.unwrap_or("").is_empty() {
        return Err(into_resp(bad("Nhập nội dung bài học")));
    }
    Ok(())
}
/// Chỉ gắn được tệp do chính người thao tác tải lên và chưa gắn vào đâu.
async fn attachable(svc: &TrainingService, uid: i64, ids: &[i64]) -> Result<Vec<i64>, axum::response::Response> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let mut ps = vec![P::I(uid)];
    ps.extend(ids.iter().take(50).map(|x| P::I(*x)));
    let sql = format!("SELECT id FROM files WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN ({}) ORDER BY id", placeholders(ps.len() - 1));
    let found: Vec<i64> = all(&svc.db, &sql, &ps).await.iter().map(|r| vi(r, "id")).collect();
    if found.is_empty() {
        return Err(into_resp(bad("Tệp không hợp lệ hoặc đã được dùng")));
    }
    Ok(found)
}
async fn attach_lesson(svc: &TrainingService, uid: i64, lid: i64, ids: &[i64]) -> Result<(), axum::response::Response> {
    for f in ids {
        exec(&svc.db, "UPDATE files SET entity = 'tr_lesson', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &[P::I(lid), P::I(*f), P::I(uid)]).await.map_err(into_resp)?;
    }
    if let Some(last) = ids.last() {
        update(&svc.db, "tr_lessons", lid, &[("file_id", P::I(*last))]).await.map_err(into_resp)?;
    }
    Ok(())
}
async fn drop_file(svc: &TrainingService, uid: i64, fid: i64) -> Result<(), axum::response::Response> {
    exec(&svc.db, "UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?", &[P::S(now_str()), P::I(uid), P::I(fid)]).await.map(|_| ()).map_err(into_resp)
}
async fn reorder_lessons(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let ids: Vec<Option<i64>> = b.get("ids").and_then(Value::as_array).map(|a| a.iter().map(|x| num(x).map(|n| n as i64)).collect()).unwrap_or_default();
    for (i, lid) in ids.into_iter().enumerate().take(1000) {
        let Some(lid) = lid else { continue };
        exec(&svc.db, "UPDATE tr_lessons SET sort_order = ? WHERE id = ? AND course_id = ?", &[P::I(i as i64 + 1), P::I(lid), P::I(vi(&c, "id"))]).await.map_err(into_resp)?;
    }
    emit(&st, "training.course.updated", u.id, "tr_course", json!({ "id": vi(&c, "id") }));
    ok(json!({ "ok": true }))
}
async fn add_lesson(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let d = validate(&b, LESSON_RULES, false)?;
    let kind = d.s("kind").unwrap_or("").to_string();
    check_lesson(&kind, d.s("url"), d.s("body"), d.s("url"))?;
    let files = attachable(&svc, u.id, &d.ints("file_ids")).await?;
    if ["file", "video"].contains(&kind.as_str()) && files.is_empty() && d.s("url").unwrap_or("").is_empty() {
        return Err(into_resp(bad("Chọn tệp hoặc nhập liên kết cho bài học")));
    }
    let sort = match d.i("sort_order") {
        Some(s) => s,
        None => one(&svc.db, "SELECT COALESCE(MAX(sort_order),0) AS m FROM tr_lessons WHERE course_id = ? AND deleted_at IS NULL", &[P::I(vi(&c, "id"))]).await.map_or(1, |r| vi(&r, "m") + 1),
    };
    let t = now_str();
    let mut cols = d.cols(&["file_ids", "remove_file", "sort_order", "required"]);
    cols.extend([("sort_order", P::I(sort)), ("required", P::I(if d.i("required") == Some(0) { 0 } else { 1 })), ("course_id", P::I(vi(&c, "id"))), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]);
    let lid = insert(&svc.db, "tr_lessons", &cols).await.map_err(into_resp)?;
    attach_lesson(&svc, u.id, lid, &files).await?;
    svc.audit(u.id, "training.lesson.create", "tr_course", Some(vi(&c, "id")), &format!("Thêm bài học {} vào khóa {}", d.s("title").unwrap_or(""), vs(&c, "title"))).await;
    emit(&st, "training.lesson.created", u.id, "tr_lesson", json!({ "id": lid, "course_id": vi(&c, "id") }));
    ok(json!({ "id": lid }))
}
async fn load_lesson(svc: &TrainingService, lid: i64) -> Result<Value, axum::response::Response> {
    one(&svc.db, "SELECT * FROM tr_lessons WHERE id = ? AND deleted_at IS NULL", &[P::I(lid)]).await.ok_or_else(|| into_resp(not_found("Không tìm thấy bài học")))
}
async fn update_lesson(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let l = load_lesson(&svc, pid(&lid)?).await?;
    let mut d = validate(&b, LESSON_RULES, true)?;
    d.0.retain(|(k, v)| !(v.is_null() && ["kind", "required", "sort_order"].contains(k)));
    let kind = d.s("kind").map_or_else(|| vs(&l, "kind"), String::from);
    let body = if d.has("body") { d.s("body").map(String::from) } else { vso(&l, "body") };
    let url = d.s("url").map(String::from).filter(|s| !s.is_empty()).or_else(|| vso(&l, "url"));
    check_lesson(&kind, url.as_deref(), body.as_deref(), d.s("url"))?;
    let files = attachable(&svc, u.id, &d.ints("file_ids")).await?;
    let id = vi(&l, "id");
    let mut cols = d.cols(&["file_ids", "remove_file"]);
    cols.push(("updated_at", P::S(now_str())));
    update(&svc.db, "tr_lessons", id, &cols).await.map_err(into_resp)?;
    let old = vo(&l, "file_id").filter(|f| *f != 0);
    if let (Some(f), true) = (old, d.i("remove_file") == Some(1)) {
        drop_file(&svc, u.id, f).await?;
        update(&svc.db, "tr_lessons", id, &[("file_id", P::N)]).await.map_err(into_resp)?;
    }
    if !files.is_empty() {
        attach_lesson(&svc, u.id, id, &files).await?;
        if let Some(f) = old {
            drop_file(&svc, u.id, f).await?;
        }
    }
    svc.audit(u.id, "training.lesson.update", "tr_course", Some(vi(&l, "course_id")), &format!("Sửa bài học {}", vs(&l, "title"))).await;
    emit(&st, "training.lesson.updated", u.id, "tr_lesson", json!({ "id": id, "course_id": vi(&l, "course_id") }));
    ok(json!({ "ok": true }))
}
async fn delete_lesson(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let l = load_lesson(&svc, pid(&lid)?).await?;
    update(&svc.db, "tr_lessons", vi(&l, "id"), &[("deleted_at", P::S(now_str()))]).await.map_err(into_resp)?;
    for e in all(&svc.db, "SELECT id FROM tr_enrollments WHERE course_id = ? AND status = 'active'", &[P::I(vi(&l, "course_id"))]).await {
        svc.recompute(vi(&e, "id")).await;
    }
    svc.audit(u.id, "training.lesson.delete", "tr_course", Some(vi(&l, "course_id")), &format!("Xóa bài học {}", vs(&l, "title"))).await;
    flush(&st, &svc);
    emit(&st, "training.lesson.deleted", u.id, "tr_lesson", json!({ "id": vi(&l, "id"), "course_id": vi(&l, "course_id") }));
    ok(json!({ "ok": true }))
}

// ── Bài kiểm tra, ngân hàng câu hỏi ──────────────────────────────────────────────────────────
async fn add_quiz(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let d = validate(&b, QUIZ_RULES, false)?;
    let pass = match d.get("pass_percent").and_then(Value::as_f64) {
        Some(p) => p,
        None => vf(&svc.cfg().await, "default_pass_percent"),
    };
    let flag = |k: &str| P::I(if d.i(k) == Some(0) { 0 } else { 1 });
    let t = now_str();
    let mut cols = d.cols(&["pass_percent", "shuffle_questions", "shuffle_options", "required", "show_answers", "sort_order"]);
    cols.extend([
        ("pass_percent", P::R(pass)), ("shuffle_questions", flag("shuffle_questions")), ("shuffle_options", flag("shuffle_options")), ("required", flag("required")), ("show_answers", flag("show_answers")),
        ("sort_order", P::I(d.i("sort_order").unwrap_or(0))), ("course_id", P::I(vi(&c, "id"))), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]);
    let qid = insert(&svc.db, "tr_quizzes", &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.quiz.create", "tr_course", Some(vi(&c, "id")), &format!("Thêm bài kiểm tra {} vào khóa {}", d.s("title").unwrap_or(""), vs(&c, "title"))).await;
    emit(&st, "training.quiz.created", u.id, "tr_quiz", json!({ "id": qid, "course_id": vi(&c, "id") }));
    ok(json!({ "id": qid }))
}
async fn load_quiz(svc: &TrainingService, qzid: i64) -> Result<Value, axum::response::Response> {
    svc.get_quiz(qzid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy bài kiểm tra")))
}
async fn update_quiz(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qzid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let q = load_quiz(&svc, pid(&qzid)?).await?;
    let mut d = validate(&b, QUIZ_RULES, true)?;
    d.0.retain(|(k, v)| !(v.is_null() && ["pass_percent", "shuffle_questions", "shuffle_options", "required", "show_answers", "sort_order"].contains(k)));
    let mut cols = d.cols(&[]);
    cols.push(("updated_at", P::S(now_str())));
    update(&svc.db, "tr_quizzes", vi(&q, "id"), &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.quiz.update", "tr_course", Some(vi(&q, "course_id")), &format!("Sửa bài kiểm tra {}", vs(&q, "title"))).await;
    emit(&st, "training.quiz.updated", u.id, "tr_quiz", json!({ "id": vi(&q, "id"), "course_id": vi(&q, "course_id") }));
    ok(json!({ "ok": true }))
}
async fn delete_quiz(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qzid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let q = load_quiz(&svc, pid(&qzid)?).await?;
    update(&svc.db, "tr_quizzes", vi(&q, "id"), &[("deleted_at", P::S(now_str()))]).await.map_err(into_resp)?;
    for e in all(&svc.db, "SELECT id FROM tr_enrollments WHERE course_id = ? AND status = 'active'", &[P::I(vi(&q, "course_id"))]).await {
        svc.recompute(vi(&e, "id")).await;
    }
    svc.audit(u.id, "training.quiz.delete", "tr_course", Some(vi(&q, "course_id")), &format!("Xóa bài kiểm tra {}", vs(&q, "title"))).await;
    flush(&st, &svc);
    emit(&st, "training.quiz.deleted", u.id, "tr_quiz", json!({ "id": vi(&q, "id"), "course_id": vi(&q, "course_id") }));
    ok(json!({ "ok": true }))
}
async fn list_questions(Extension(svc): Svc, AuthUser(u): AuthUser, Path(qzid): Path<String>) -> Out {
    let q = load_quiz(&svc, pid(&qzid)?).await?;
    if !svc.can_grade(&u, vi(&q, "course_id")).await {
        return Err(into_resp(forbidden("Chỉ người quản lý đào tạo và người chấm của khóa xem ngân hàng câu hỏi")));
    }
    let items: Vec<Value> = svc.questions(vi(&q, "id"), false).await.into_iter().map(|x| {
        let mut m = x;
        if let Value::Object(o) = &mut m {
            let opts = TrainingService::options_of(&Value::Object(o.clone()));
            let correct = o.get("correct").and_then(Value::as_str).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!([]));
            o.insert("options".into(), json!(opts));
            o.insert("correct".into(), correct);
        }
        m
    }).collect();
    ok(json!({ "quiz": q, "items": items }))
}
fn q_option(id: Option<&str>, text: &str, correct: bool) -> Value {
    let id = id.filter(|i| i.len() <= 12 && i.chars().all(|c| c.is_ascii_alphanumeric())).map(String::from).unwrap_or_else(|| {
        let mut b = [0u8; 3];
        let _ = getrandom::fill(&mut b);
        hex::encode(b)
    });
    json!({ "id": id, "text": text.trim().chars().take(1000).collect::<String>(), "correct": correct })
}
mod hex {
    pub fn encode(b: [u8; 3]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }
}
/// Trả (options, correct) dạng chuỗi JSON để ghi CSDL.
fn build_question(d: &Data, cur: Option<&Value>) -> Result<(Option<String>, Option<String>), axum::response::Response> {
    let ty = d.s("type").map(String::from).or_else(|| cur.map(|c| vs(c, "type"))).unwrap_or_default();
    let cur_raw = |k: &str| cur.and_then(|c| vso(c, k));
    if ty == "truefalse" {
        let v = d.s("correct_tf").map(String::from)
            .or_else(|| cur_raw("correct").and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok()).and_then(|a| a.first().cloned()))
            .filter(|x| x == "true" || x == "false")
            .ok_or_else(|| into_resp(bad("Chọn đáp án Đúng hoặc Sai")))?;
        return Ok((None, Some(json!([v]).to_string())));
    }
    if ty == "short" {
        return Ok((None, None));
    }
    if d.has("options") || cur.is_none_or(|c| vs(c, "type") != ty) {
        let raw: Vec<Value> = d.get("options").and_then(Value::as_array).map(|a| a.iter().filter_map(|o| {
            let text = o.get("text").and_then(Value::as_str).unwrap_or("").trim();
            (!text.is_empty()).then(|| q_option(o.get("id").and_then(Value::as_str).filter(|i| !i.is_empty()), text, o.get("correct").is_some_and(|c| c == &json!(true) || c == &json!(1))))
        }).collect()).unwrap_or_default();
        if raw.len() < 2 {
            return Err(into_resp(bad("Câu hỏi trắc nghiệm cần ít nhất 2 phương án")));
        }
        if raw.len() > 10 {
            return Err(into_resp(bad("Tối đa 10 phương án")));
        }
        let correct: Vec<&Value> = raw.iter().filter(|o| o["correct"] == json!(true)).collect();
        if ty == "single" && correct.len() != 1 {
            return Err(into_resp(bad("Câu một đáp án phải có đúng 1 phương án đúng")));
        }
        if ty == "multi" && correct.is_empty() {
            return Err(into_resp(bad("Câu nhiều đáp án phải có ít nhất 1 phương án đúng")));
        }
        let opts: Vec<Value> = raw.iter().map(|o| json!({ "id": o["id"], "text": o["text"] })).collect();
        let corr: Vec<Value> = correct.iter().map(|o| o["id"].clone()).collect();
        return Ok((Some(json!(opts).to_string()), Some(json!(corr).to_string())));
    }
    Ok((cur_raw("options"), cur_raw("correct")))
}
async fn add_question(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qzid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let q = load_quiz(&svc, pid(&qzid)?).await?;
    let d = validate(&b, QUESTION_RULES, false)?;
    let (opts, corr) = build_question(&d, None)?;
    let sort = match d.i("sort_order") {
        Some(s) => s,
        None => one(&svc.db, "SELECT COALESCE(MAX(sort_order),0) AS m FROM tr_questions WHERE quiz_id = ?", &[P::I(vi(&q, "id"))]).await.map_or(1, |r| vi(&r, "m") + 1),
    };
    let t = now_str();
    let mut cols = d.cols(&["options", "correct_tf", "points", "sort_order", "active"]);
    cols.extend([
        ("options", crate::tables_svc::ps_(opts.as_deref())), ("correct", crate::tables_svc::ps_(corr.as_deref())),
        ("points", P::R(d.get("points").and_then(Value::as_f64).unwrap_or(1.0))), ("sort_order", P::I(sort)), ("active", P::I(if d.i("active") == Some(0) { 0 } else { 1 })),
        ("quiz_id", P::I(vi(&q, "id"))), ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]);
    let qid = insert(&svc.db, "tr_questions", &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.question.create", "tr_course", Some(vi(&q, "course_id")), &format!("Thêm câu hỏi vào bài kiểm tra {}", vs(&q, "title"))).await;
    emit(&st, "training.question.created", u.id, "tr_question", json!({ "id": qid, "course_id": vi(&q, "course_id") }));
    ok(json!({ "id": qid }))
}
async fn load_question(svc: &TrainingService, qid: i64) -> Result<Value, axum::response::Response> {
    one(&svc.db, "SELECT * FROM tr_questions WHERE id = ? AND deleted_at IS NULL", &[P::I(qid)]).await.ok_or_else(|| into_resp(not_found("Không tìm thấy câu hỏi")))
}
async fn update_question(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let x = load_question(&svc, pid(&qid)?).await?;
    let mut d = validate(&b, QUESTION_RULES, true)?;
    d.0.retain(|(k, v)| !(v.is_null() && ["type", "text", "points", "sort_order", "active"].contains(k)));
    let (opts, corr) = build_question(&d, Some(&x))?;
    let mut cols: Vec<(&str, P)> = d.0.iter().filter(|(k, _)| !["options", "correct_tf"].contains(k)).map(|(k, v)| (*k, to_p(v))).collect();
    cols.extend([("options", crate::tables_svc::ps_(opts.as_deref())), ("correct", crate::tables_svc::ps_(corr.as_deref())), ("updated_at", P::S(now_str()))]);
    update(&svc.db, "tr_questions", vi(&x, "id"), &cols).await.map_err(into_resp)?;
    svc.audit(u.id, "training.question.update", "tr_question", Some(vi(&x, "id")), "Sửa câu hỏi bài kiểm tra").await;
    emit(&st, "training.question.updated", u.id, "tr_question", json!({ "id": vi(&x, "id") }));
    ok(json!({ "ok": true }))
}
async fn delete_question(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let x = load_question(&svc, pid(&qid)?).await?;
    update(&svc.db, "tr_questions", vi(&x, "id"), &[("deleted_at", P::S(now_str()))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.question.delete", "tr_question", Some(vi(&x, "id")), "Xóa câu hỏi bài kiểm tra").await;
    emit(&st, "training.question.deleted", u.id, "tr_question", json!({ "id": vi(&x, "id") }));
    ok(json!({ "ok": true }))
}

// ── Ghi danh, tiến độ học viên ───────────────────────────────────────────────────────────────
async fn list_enrollments(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>) -> axum::response::Response {
    match async {
        let c = load_course(&svc, pid(&id)?).await?;
        need_staff(&svc, &u, vi(&c, "id")).await?;
        let all_ = q.get("all").map(String::as_str) == Some("1");
        let sql = format!("SELECT e.*, u.full_name, u.username, u.title AS user_title, d.name AS department_name, eb.full_name AS enrolled_by_name FROM tr_enrollments e JOIN users u ON u.id = e.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users eb ON eb.id = e.enrolled_by WHERE e.course_id = ? {} ORDER BY d.sort_order, u.full_name", if all_ { "" } else { "AND e.status <> 'cancelled'" });
        let td = today_str();
        let rows: Vec<Value> = all(&svc.db, &sql, &[P::I(vi(&c, "id"))]).await.into_iter().map(|mut e| {
            let overdue = vs(&e, "status") == "active" && vso(&e, "due_date").is_some_and(|d| d < td);
            if let Value::Object(m) = &mut e {
                m.insert("overdue".into(), json!(overdue as i64));
            }
            e
        }).collect();
        if wants_file(&q) {
            let header = ["Họ và tên", "Phòng", "Ngày ghi danh", "Hạn hoàn thành", "Tiến độ (%)", "Điểm cao nhất (%)", "Trạng thái", "Ngày hoàn thành", "Xác nhận đã đọc", "Số chứng nhận"];
            let body: Vec<Vec<String>> = rows.iter().map(|e| vec![
                vs(e, "full_name"), vs(e, "department_name"), fmt_d(&vs(e, "enrolled_at")), fmt_d(&vs(e, "due_date")), vi(e, "progress_pct").to_string(),
                e.get("best_percent").and_then(|v| v.as_f64()).map_or(String::new(), |v| v.to_string()),
                if vi(e, "overdue") != 0 { "Quá hạn".into() } else { lookup(ENR_STATUS, &vs(e, "status")).unwrap_or("").into() },
                fmt_d(&vs(e, "completed_at")), fmt_d(&vs(e, "ack_at")), vs(e, "certificate_no"),
            ]).collect();
            return Ok::<_, axum::response::Response>(table_file(&q, &format!("hoc-vien-{}", if vs(&c, "code").is_empty() { vi(&c, "id").to_string() } else { vs(&c, "code") }), &header, body));
        }
        Ok(into_resp_ok(json!(rows)))
    }.await {
        Ok(r) => r,
        Err(r) => r,
    }
}
fn into_resp_ok(v: Value) -> axum::response::Response {
    use axum::response::IntoResponse;
    (axum::http::StatusCode::OK, Json(v)).into_response()
}
async fn do_enroll(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    if vs(&c, "status") == "archived" {
        return Err(into_resp(bad("Khóa học đã lưu trữ")));
    }
    let d = validate(&b, &[req("mode", K::Enum(ENROLL_MODES), "Cách ghi danh"), opt("ids", K::IntList, "Danh sách"), opt("due_date", K::Date, "Hạn hoàn thành")], false)?;
    let mode = d.s("mode").unwrap_or("").to_string();
    let ids = d.ints("ids");
    let due = d.s("due_date").map(String::from);
    if due.as_ref().is_some_and(|d| *d < today_str()) {
        return Err(into_resp(bad("Hạn hoàn thành phải từ hôm nay trở đi")));
    }
    let uids = svc.users_for(&mode, &ids).await;
    if uids.is_empty() {
        return Err(into_resp(bad("Không có nhân sự nào phù hợp để ghi danh")));
    }
    let (added, reactivated, existing, enrolled_ids) = svc.enroll(&c, &uids, u.id, &mode, due.as_deref()).await;
    if !enrolled_ids.is_empty() && vs(&c, "status") == "published" {
        svc.notify(&enrolled_ids, "training.enroll", &format!("Bạn được ghi danh {}: {}", if vs(&c, "kind") == "policy" { "đọc và xác nhận" } else { "khóa học" }, vs(&c, "title")), due.as_deref().map(fmt_d).as_deref(), &format!("/training/learn/{}", vi(&c, "id")), "tr_course", vi(&c, "id"), Some(u.id)).await;
    }
    svc.audit(u.id, "training.enroll", "tr_course", Some(vi(&c, "id")), &format!("Ghi danh khóa {}: thêm {added}, ghi danh lại {reactivated}, đã có {existing}", vs(&c, "title"))).await;
    flush(&st, &svc);
    emit(&st, "training.enrollment.created", u.id, "tr_course", json!({ "id": vi(&c, "id"), "added": added + reactivated }));
    ok(json!({ "added": added, "reactivated": reactivated, "existing": existing }))
}
async fn self_enroll(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let c = load_course(&svc, pid(&id)?).await?;
    if vs(&c, "status") != "published" || vi(&c, "self_enroll") == 0 {
        return Err(into_resp(forbidden("Khóa học không mở tự ghi danh")));
    }
    let (added, reactivated, existing, _) = svc.enroll(&c, &[u.id], u.id, "self", None).await;
    svc.audit(u.id, "training.self_enroll", "tr_course", Some(vi(&c, "id")), &format!("Tự ghi danh khóa {}", vs(&c, "title"))).await;
    flush(&st, &svc);
    emit(&st, "training.enrollment.created", u.id, "tr_course", json!({ "id": vi(&c, "id"), "added": added + reactivated }));
    ok(json!({ "added": added, "reactivated": reactivated, "existing": existing }))
}
async fn remind_course(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let c = load_course(&svc, pid(&id)?).await?;
    if vs(&c, "status") != "published" {
        return Err(into_resp(bad("Khóa học chưa mở")));
    }
    let ids: Vec<i64> = all(&svc.db, "SELECT user_id FROM tr_enrollments WHERE course_id = ? AND status = 'active'", &[P::I(vi(&c, "id"))]).await.iter().map(|r| vi(r, "user_id")).collect();
    let n = svc.notify(&ids, "training.remind", &format!("Nhắc hoàn thành {}: {}", if vs(&c, "kind") == "policy" { "đọc và xác nhận" } else { "khóa học" }, vs(&c, "title")), None, &format!("/training/learn/{}", vi(&c, "id")), "tr_course", vi(&c, "id"), Some(u.id)).await;
    svc.audit(u.id, "training.remind", "tr_course", Some(vi(&c, "id")), &format!("Nhắc {n} học viên chưa hoàn thành khóa {}", vs(&c, "title"))).await;
    ok(json!({ "sent": n }))
}
async fn load_enr(svc: &TrainingService, eid: i64) -> Result<Value, axum::response::Response> {
    one(&svc.db, "SELECT * FROM tr_enrollments WHERE id = ?", &[P::I(eid)]).await.ok_or_else(|| into_resp(not_found("Không tìm thấy ghi danh")))
}
async fn update_enrollment(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(eid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let e = load_enr(&svc, pid(&eid)?).await?;
    let d = validate(&b, &[opt("due_date", K::Date, "Hạn hoàn thành")], false)?;
    update(&svc.db, "tr_enrollments", vi(&e, "id"), &[("due_date", crate::tables_svc::ps_(d.s("due_date"))), ("reminded_due", P::N), ("overdue_notified", P::N), ("updated_at", P::S(now_str()))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.enrollment.update", "tr_course", Some(vi(&e, "course_id")), &format!("Đổi hạn hoàn thành của học viên #{}", vi(&e, "user_id"))).await;
    emit(&st, "training.enrollment.updated", u.id, "tr_enrollment", json!({ "id": vi(&e, "id"), "course_id": vi(&e, "course_id") }));
    ok(json!({ "ok": true }))
}
async fn cancel_enrollment(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(eid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let e = load_enr(&svc, pid(&eid)?).await?;
    if vs(&e, "status") == "completed" {
        return Err(into_resp(bad("Học viên đã hoàn thành, không hủy ghi danh")));
    }
    update(&svc.db, "tr_enrollments", vi(&e, "id"), &[("status", P::S("cancelled".into())), ("cancelled_at", P::S(now_str())), ("cancelled_by", P::I(u.id)), ("updated_at", P::S(now_str()))]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.enrollment.cancel", "tr_course", Some(vi(&e, "course_id")), &format!("Hủy ghi danh học viên #{}", vi(&e, "user_id"))).await;
    emit(&st, "training.enrollment.cancelled", u.id, "tr_enrollment", json!({ "id": vi(&e, "id"), "course_id": vi(&e, "course_id") }));
    ok(json!({ "ok": true }))
}
async fn hrm_sync(Extension(svc): Svc, AuthUser(u): AuthUser, Path(eid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need_manage(&u)?;
    let e = load_enr(&svc, pid(&eid)?).await?;
    if vs(&e, "status") != "completed" {
        return Err(into_resp(bad("Học viên chưa hoàn thành khóa")));
    }
    if vo(&e, "hrm_record_id").is_some_and(|x| x != 0) {
        return Err(into_resp(bad("Kết quả đã được ghi vào hồ sơ")));
    }
    let id = svc.sync_hrm(&e, Some(u.id)).await.ok_or_else(|| into_resp(bad("Không ghi được vào hồ sơ đào tạo (module Hồ sơ chưa sẵn sàng hoặc đã tắt đồng bộ)")))?;
    svc.audit(u.id, "training.hrm_sync", "tr_course", Some(vi(&e, "course_id")), &format!("Ghi kết quả đào tạo vào hồ sơ nhân sự #{}", vi(&e, "user_id"))).await;
    ok(json!({ "hrm_record_id": id }))
}

// ── HỌC VIÊN ─────────────────────────────────────────────────────────────────────────────────
async fn my_courses(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let td = today_str();
    let rows: Vec<Value> = all(&svc.db, "SELECT e.*, c.title, c.code, c.kind, c.hours, c.certificate, c.description, c.category FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id AND c.deleted_at IS NULL AND c.status <> 'draft' WHERE e.user_id = ? AND e.status <> 'cancelled' ORDER BY CASE e.status WHEN 'active' THEN 0 ELSE 1 END, COALESCE(e.due_date, '9999'), e.id DESC", &[P::I(u.id)]).await.into_iter().map(|mut e| {
        let overdue = vs(&e, "status") == "active" && vso(&e, "due_date").is_some_and(|d| d < td);
        if let Value::Object(m) = &mut e {
            m.insert("overdue".into(), json!(overdue as i64));
        }
        e
    }).collect();
    let catalog = all(&svc.db, "SELECT c.id, c.title, c.code, c.kind, c.hours, c.description, c.category, c.default_due_days FROM tr_courses c WHERE c.deleted_at IS NULL AND c.status = 'published' AND c.self_enroll = 1 AND NOT EXISTS (SELECT 1 FROM tr_enrollments e WHERE e.course_id = c.id AND e.user_id = ? AND e.status <> 'cancelled') ORDER BY c.title", &[P::I(u.id)]).await;
    ok(json!({ "items": rows, "catalog": catalog }))
}
async fn learn(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let c = load_course(&svc, pid(&id)?).await?;
    let acc: Access = svc.learner_access(&u, vi(&c, "id")).await;
    if vs(&c, "status") == "draft" && !acc.staff {
        return Err(into_resp(not_found("Không tìm thấy khóa học")));
    }
    if !acc.enrolled && !acc.staff && !(vs(&c, "status") == "published" && vi(&c, "self_enroll") != 0) {
        return Err(into_resp(forbidden("Bạn chưa được ghi danh khóa học này")));
    }
    let mut e = acc.enrollment.filter(|x| vs(x, "status") != "cancelled");
    if let Some(ev) = &e {
        for a in all(&svc.db, "SELECT a.* FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id WHERE q.course_id = ? AND a.user_id = ? AND a.status = 'in_progress'", &[P::I(vi(&c, "id")), P::I(u.id)]).await {
            svc.expire_if_needed(a).await;
        }
        e = svc.recompute(vi(ev, "id")).await;
    }
    let done: std::collections::HashSet<i64> = match &e {
        Some(ev) => all(&svc.db, "SELECT lesson_id FROM tr_lesson_done WHERE enrollment_id = ?", &[P::I(vi(ev, "id"))]).await.iter().map(|r| vi(r, "lesson_id")).collect(),
        None => Default::default(),
    };
    let show = acc.content;
    let prog: Option<Progress> = match &e {
        Some(ev) => Some(svc.progress_of(ev).await),
        None => None,
    };
    let can_ack = e.is_some() && vs(&c, "kind") == "policy" && e.as_ref().is_some_and(|ev| ev.get("ack_at").is_none_or(|a| a.is_null())) && prog.as_ref().is_some_and(|p| p.before_ack) && vs(&c, "status") == "published";
    let mut lessons = vec![];
    for l in svc.lessons(vi(&c, "id")).await {
        let file = if show {
            match vo(&l, "file_id") {
                Some(fid) => one(&svc.db, "SELECT id, original_name, mime, size FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(fid)]).await,
                None => None,
            }
        } else {
            None
        };
        lessons.push(json!({ "id": l["id"], "title": l["title"], "kind": l["kind"], "required": l["required"], "duration_min": l["duration_min"], "done": done.contains(&vi(&l, "id")), "body": if show { l.get("body").cloned() } else { None }, "url": if show { l.get("url").cloned() } else { None }, "file": file }));
    }
    let mut quizzes = vec![];
    for q in svc.quizzes(vi(&c, "id")).await {
        let atts = all(&svc.db, "SELECT id, attempt_no, status, percent, passed, submitted_at, started_at, deadline_at FROM tr_attempts WHERE quiz_id = ? AND user_id = ? ORDER BY id", &[P::I(vi(&q, "id")), P::I(u.id)]).await;
        let used = atts.len() as i64;
        let qn = svc.questions(vi(&q, "id"), true).await.len() as i64;
        let count = if vi(&q, "draw_count") > 0 { vi(&q, "draw_count").min(qn) } else { qn };
        quizzes.push(json!({
            "id": q["id"], "title": q["title"], "description": q["description"], "time_limit_min": q["time_limit_min"], "max_attempts": q["max_attempts"], "pass_percent": q["pass_percent"], "required": q["required"],
            "question_count": count, "attempts": atts, "passed": atts.iter().any(|a| vo(a, "passed") == Some(1)), "in_progress": atts.iter().find(|a| vs(a, "status") == "in_progress").map(|a| vi(a, "id")),
            "attempts_left": if vi(&q, "max_attempts") > 0 { Some((vi(&q, "max_attempts") - used).max(0)) } else { None },
        }));
    }
    flush(&st, &svc);
    ok(json!({
        "course": { "id": c["id"], "code": c["code"], "title": c["title"], "description": c["description"], "category": c["category"], "kind": c["kind"], "hours": c["hours"], "certificate": c["certificate"], "ack_text": c["ack_text"], "status": c["status"], "self_enroll": c["self_enroll"] },
        "enrollment": e, "enrolled": acc.enrolled, "staff": acc.staff, "can_ack": can_ack, "lessons": lessons, "quizzes": quizzes,
    }))
}
async fn my_enrollment(svc: &TrainingService, u: &User, c: &Value) -> Result<Value, axum::response::Response> {
    let e = svc.enrollment_of(vi(c, "id"), u.id).await.filter(|e| vs(e, "status") != "cancelled").ok_or_else(|| into_resp(forbidden("Bạn chưa được ghi danh khóa học này")))?;
    if vs(c, "status") != "published" && vs(&e, "status") != "completed" {
        return Err(into_resp(bad("Khóa học chưa mở hoặc đã lưu trữ")));
    }
    Ok(e)
}
async fn lesson_done(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, lid)): Path<(String, String)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let c = load_course(&svc, pid(&id)?).await?;
    let e = my_enrollment(&svc, &u, &c).await?;
    let l = one(&svc.db, "SELECT * FROM tr_lessons WHERE id = ? AND course_id = ? AND deleted_at IS NULL", &[P::I(pid(&lid)?), P::I(vi(&c, "id"))]).await.ok_or_else(|| into_resp(not_found("Không tìm thấy bài học")))?;
    exec(&svc.db, "INSERT OR IGNORE INTO tr_lesson_done (enrollment_id, lesson_id, done_at) VALUES (?, ?, ?)", &[P::I(vi(&e, "id")), P::I(vi(&l, "id")), P::S(now_str())]).await.map_err(into_resp)?;
    let fresh = svc.recompute(vi(&e, "id")).await.unwrap_or(e);
    flush(&st, &svc);
    ok(json!({ "progress_pct": fresh["progress_pct"], "status": fresh["status"] }))
}
async fn ack(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let c = load_course(&svc, pid(&id)?).await?;
    if vs(&c, "kind") != "policy" {
        return Err(into_resp(bad("Khóa học không yêu cầu xác nhận đã đọc")));
    }
    let e = my_enrollment(&svc, &u, &c).await?;
    if e.get("ack_at").is_some_and(|a| !a.is_null()) {
        return Err(into_resp(bad("Bạn đã xác nhận")));
    }
    let p = svc.progress_of(&e).await;
    if !p.before_ack {
        return Err(into_resp(bad("Đọc hết tài liệu bắt buộc và đạt câu hỏi kiểm tra trước khi xác nhận")));
    }
    update(&svc.db, "tr_enrollments", vi(&e, "id"), &[("ack_at", P::S(now_str())), ("updated_at", P::S(now_str()))]).await.map_err(into_resp)?;
    let fresh = svc.recompute(vi(&e, "id")).await.unwrap_or(e);
    svc.audit(u.id, "training.ack", "tr_course", Some(vi(&c, "id")), &format!("Xác nhận đã đọc: {}", vs(&c, "title"))).await;
    flush(&st, &svc);
    ok(json!({ "progress_pct": fresh["progress_pct"], "status": fresh["status"] }))
}

// ── Làm bài kiểm tra ─────────────────────────────────────────────────────────────────────────
async fn start_attempt(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(qzid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let q = load_quiz(&svc, pid(&qzid)?).await?;
    let c = svc.get_course(vi(&q, "course_id")).await.ok_or_else(|| into_resp(not_found("Không tìm thấy khóa học")))?;
    let e = my_enrollment(&svc, &u, &c).await?;
    if vs(&c, "status") != "published" {
        return Err(into_resp(bad("Khóa học chưa mở hoặc đã lưu trữ")));
    }
    if let Some(open) = one(&svc.db, "SELECT * FROM tr_attempts WHERE quiz_id = ? AND user_id = ? AND status = 'in_progress' ORDER BY id DESC LIMIT 1", &[P::I(vi(&q, "id")), P::I(u.id)]).await {
        let exp = svc.expire_if_needed(open).await;
        if vs(&exp, "status") == "in_progress" {
            return ok(json!({ "id": exp["id"], "resumed": true }));
        }
    }
    let used = one(&svc.db, "SELECT COUNT(*) AS n FROM tr_attempts WHERE quiz_id = ? AND user_id = ?", &[P::I(vi(&q, "id")), P::I(u.id)]).await.map_or(0, |r| vi(&r, "n"));
    if vi(&q, "max_attempts") > 0 && used >= vi(&q, "max_attempts") {
        return Err(into_resp(bad(format!("Bạn đã dùng hết {} lượt làm bài", vi(&q, "max_attempts")))));
    }
    let drawn = svc.draw_questions(&q).await.map_err(into_resp)?;
    let started = crate::meetings::local_now();
    let deadline = if vi(&q, "time_limit_min") > 0 { Some(crate::meetings::fmt_dt(started + time::Duration::minutes(vi(&q, "time_limit_min")))) } else { None };
    let t = now_str();
    let id = insert(&svc.db, "tr_attempts", &[
        ("quiz_id", P::I(vi(&q, "id"))), ("user_id", P::I(u.id)), ("enrollment_id", P::I(vi(&e, "id"))), ("attempt_no", P::I(used + 1)), ("started_at", P::S(crate::meetings::fmt_dt(started))),
        ("deadline_at", crate::tables_svc::ps_(deadline.as_deref())), ("status", P::S("in_progress".into())), ("questions", P::S(json!(drawn).to_string())), ("answers", P::S("{}".into())),
        ("created_at", P::S(t.clone())), ("updated_at", P::S(t)),
    ]).await.map_err(into_resp)?;
    svc.audit(u.id, "training.attempt.start", "tr_course", Some(vi(&c, "id")), &format!("Bắt đầu làm bài {} (lần {})", vs(&q, "title"), used + 1)).await;
    flush(&st, &svc);
    ok(json!({ "id": id }))
}
async fn load_attempt(svc: &TrainingService, aid: i64) -> Result<Value, axum::response::Response> {
    svc.get_attempt(aid).await.ok_or_else(|| into_resp(not_found("Không tìm thấy bài làm")))
}
async fn get_attempt(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<String>) -> Out {
    let mut a = load_attempt(&svc, pid(&aid)?).await?;
    let q = svc.get_quiz(vi(&a, "quiz_id")).await.or(one(&svc.db, "SELECT * FROM tr_quizzes WHERE id = ?", &[P::I(vi(&a, "quiz_id"))]).await).unwrap_or(json!({}));
    let staff = svc.can_grade(&u, vi(&q, "course_id")).await;
    if vi(&a, "user_id") != u.id && !staff {
        return Err(into_resp(not_found("Không tìm thấy bài làm")));
    }
    if vi(&a, "user_id") == u.id {
        a = svc.expire_if_needed(a).await;
    }
    let drawn = a.get("questions").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!([]));
    let answers = a.get("answers").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!({}));
    let course = svc.get_course(vi(&q, "course_id")).await.unwrap_or(json!({}));
    let base = json!({
        "id": a["id"], "quiz": { "id": q["id"], "title": q["title"], "description": q["description"], "time_limit_min": q["time_limit_min"], "pass_percent": q["pass_percent"], "course_id": q["course_id"], "course_title": course["title"] },
        "attempt_no": a["attempt_no"], "status": a["status"], "started_at": a["started_at"], "deadline_at": a["deadline_at"], "submitted_at": a["submitted_at"], "server_now": now_str(),
        "user_name": if vi(&a, "user_id") != u.id { svc.name_of(vo(&a, "user_id")).await } else { None },
    });
    if vs(&a, "status") == "in_progress" {
        if vi(&a, "user_id") != u.id {
            return ok(merge(base, json!({ "questions": [], "answers": {} })));
        }
        let mut qs = vec![];
        for d in drawn.as_array().cloned().unwrap_or_default() {
            if let Some(x) = one(&svc.db, "SELECT * FROM tr_questions WHERE id = ?", &[P::I(vi(&d, "id"))]).await {
                let opt_order: Vec<String> = d.get("opt").and_then(|o| o.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
                qs.push(TrainingService::public_question(&x, &opt_order));
            }
        }
        return ok(merge(base, json!({ "questions": qs, "answers": answers })));
    }
    let reveal = vi(&q, "show_answers") != 0 || staff;
    let manual = a.get("manual_scores").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!({}));
    let mut qs = vec![];
    for d in drawn.as_array().cloned().unwrap_or_default() {
        if let Some(x) = one(&svc.db, "SELECT * FROM tr_questions WHERE id = ?", &[P::I(vi(&d, "id"))]).await {
            let opt_order: Vec<String> = d.get("opt").and_then(|o| o.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
            let pub_ = TrainingService::public_question(&x, &opt_order);
            let key = vi(&x, "id").to_string();
            let ty = vs(&x, "type");
            let ans = if ty == "short" { answers.get(&key).cloned().unwrap_or(json!("")) } else { TrainingService::norm_answer(&x, answers.get(&key)) };
            let pts: Value = if ty == "short" { manual.get(&key).cloned().unwrap_or(Value::Null) } else { TrainingService::auto_score(&x, &ans).map_or(Value::Null, |v| json!(v)) };
            qs.push(merge(pub_, json!({
                "answer": ans, "earned": pts, "correct": if reveal && ty != "short" { x.get("correct").and_then(|c| c.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!([])) } else { Value::Null },
                "explanation": if reveal { x.get("explanation").cloned().unwrap_or(Value::Null) } else { Value::Null }, "answer_hint": if staff { x.get("answer_hint").cloned().unwrap_or(Value::Null) } else { Value::Null },
            })));
        }
    }
    flush(&st, &svc);
    ok(merge(base, json!({ "questions": qs, "points": a["points"], "max_points": a["max_points"], "percent": a["percent"], "passed": a["passed"], "grade_note": a["grade_note"], "graded_at": a["graded_at"], "revealed": reveal })))
}
fn merge(mut a: Value, b: Value) -> Value {
    if let (Value::Object(a), Value::Object(b)) = (&mut a, b) {
        a.extend(b);
    }
    a
}
async fn save_answers(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let mut a = load_attempt(&svc, pid(&aid)?).await?;
    if vi(&a, "user_id") != u.id {
        return Err(into_resp(not_found("Không tìm thấy bài làm")));
    }
    a = svc.expire_if_needed(a).await;
    if vs(&a, "status") != "in_progress" {
        return Err(into_resp(bad("Bài làm đã nộp hoặc hết thời gian")));
    }
    let drawn = a.get("questions").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!([])).as_array().cloned().unwrap_or_default();
    let in_ans = b.get("answers").cloned().unwrap_or(json!({}));
    let mut answers = a.get("answers").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!({}));
    for d in drawn {
        let key = vi(&d, "id").to_string();
        if let Some(v) = in_ans.get(&key) {
            if let Some(x) = one(&svc.db, "SELECT * FROM tr_questions WHERE id = ?", &[P::I(vi(&d, "id"))]).await {
                if let Value::Object(m) = &mut answers {
                    m.insert(key, TrainingService::norm_answer(&x, Some(v)));
                }
            }
        }
    }
    update(&svc.db, "tr_attempts", vi(&a, "id"), &[("answers", P::S(answers.to_string())), ("updated_at", P::S(now_str()))]).await.map_err(into_resp)?;
    flush(&st, &svc);
    ok(json!({ "ok": true, "saved_at": now_str() }))
}
async fn submit(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let mut a = load_attempt(&svc, pid(&aid)?).await?;
    if vi(&a, "user_id") != u.id {
        return Err(into_resp(not_found("Không tìm thấy bài làm")));
    }
    a = svc.expire_if_needed(a).await;
    if vs(&a, "status") != "in_progress" {
        return ok(json!({ "status": a["status"], "percent": a["percent"], "passed": a["passed"], "late": true }));
    }
    let answers = body.and_then(|b| b.get("answers").cloned()).unwrap_or(json!({}));
    let done = svc.submit_attempt(&a, Some(&answers), false).await.map_err(into_resp)?;
    let q = svc.get_quiz(vi(&a, "quiz_id")).await;
    svc.audit(u.id, "training.attempt.submit", "tr_course", q.as_ref().map(|q| vi(q, "course_id")), &format!("Nộp bài {} (lần {})", q.as_ref().map(|q| vs(q, "title")).unwrap_or_default(), vi(&a, "attempt_no"))).await;
    flush(&st, &svc);
    ok(json!({ "status": done["status"], "percent": done["percent"], "passed": done["passed"] }))
}

// ── Chấm tự luận ─────────────────────────────────────────────────────────────────────────────
async fn grading_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let gids = if svc.can_manage(&u) { None } else { Some(svc.grader_course_ids(u.id).await) };
    if let Some(g) = &gids {
        if g.is_empty() {
            return ok(json!([]));
        }
    }
    let status = if q.get("status").map(String::as_str) == Some("graded") { "graded" } else { "pending_grading" };
    let mut sql = "SELECT a.id, a.status, a.submitted_at, a.attempt_no, a.percent, a.passed, a.graded_at, q.title AS quiz_title, c.id AS course_id, c.title AS course_title, u.full_name AS user_name, d.name AS department_name, g.full_name AS graded_by_name FROM tr_attempts a JOIN tr_quizzes q ON q.id = a.quiz_id JOIN tr_courses c ON c.id = q.course_id JOIN users u ON u.id = a.user_id LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users g ON g.id = a.graded_by WHERE a.status = ?".to_string();
    let mut ps = vec![P::S(status.into())];
    if status == "graded" {
        sql.push_str(" AND EXISTS (SELECT 1 FROM tr_questions x WHERE x.quiz_id = q.id AND x.type = 'short')");
    }
    if let Some(g) = &gids {
        sql.push_str(&format!(" AND c.id IN ({})", placeholders(g.len())));
        ps.extend(g.iter().map(|x| P::I(*x)));
    }
    // Đếm tổng (sau khi đã lọc theo quyền: gids/course) TRƯỚC khi gắn ORDER BY/LIMIT, để báo khi cắt trần 300.
    let total = count(&svc.db, &format!("SELECT COUNT(*) FROM ({sql}) x"), &ps).await;
    sql.push_str(&format!(" ORDER BY a.submitted_at {} LIMIT 300", if status == "graded" { "DESC" } else { "ASC" }));
    let rows = all(&svc.db, &sql, &ps).await;
    let truncated = rows.len() as i64 >= 300 && total > rows.len() as i64;
    ok_count(json!(rows), total, truncated)
}
async fn grade(State(st): St, Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = load_attempt(&svc, pid(&aid)?).await?;
    let q = svc.get_quiz(vi(&a, "quiz_id")).await.or(one(&svc.db, "SELECT * FROM tr_quizzes WHERE id = ?", &[P::I(vi(&a, "quiz_id"))]).await).ok_or_else(|| into_resp(not_found("Không tìm thấy bài kiểm tra")))?;
    if !svc.can_grade(&u, vi(&q, "course_id")).await {
        return Err(into_resp(forbidden("Bạn không phải người chấm của khóa học này")));
    }
    if vi(&a, "user_id") == u.id {
        return Err(into_resp(forbidden("Không tự chấm bài của chính mình")));
    }
    if !["pending_grading", "graded"].contains(&vs(&a, "status").as_str()) {
        return Err(into_resp(bad("Bài làm chưa nộp")));
    }
    let scores = b.get("scores").cloned().unwrap_or(json!({}));
    let drawn = a.get("questions").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!([])).as_array().cloned().unwrap_or_default();
    let mut manual = a.get("manual_scores").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!({}));
    for d in drawn {
        if let Some(x) = one(&svc.db, "SELECT * FROM tr_questions WHERE id = ?", &[P::I(vi(&d, "id"))]).await {
            let key = vi(&x, "id").to_string();
            if vs(&x, "type") != "short" {
                continue;
            }
            let Some(raw) = scores.get(&key).filter(|v| !v.is_null() && v.as_str() != Some("")) else { continue };
            let v = num(raw).unwrap_or(f64::NAN);
            if !v.is_finite() || v < 0.0 || v > vf(&x, "points") {
                return Err(into_resp(bad(format!("Điểm câu tự luận phải từ 0 đến {}", vf(&x, "points")))));
            }
            if let Value::Object(m) = &mut manual {
                m.insert(key, json!((v * 100.0).round() / 100.0));
            }
        }
    }
    let note: Option<String> = str_field(&b, "note").map(|n| n.chars().take(2000).collect());
    let answers = a.get("answers").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Value>(s).ok()).unwrap_or(json!({}));
    let g = svc.grade_attempt(&a, &q, &answers, &manual).await;
    svc.save_grade(vi(&a, "id"), &g, &[("manual_scores", P::S(manual.to_string())), ("grade_note", crate::tables_svc::ps_(note.as_deref()))]).await.map_err(into_resp)?;
    if let Some(eid) = vo(&a, "enrollment_id") {
        svc.recompute(eid).await;
    }
    if vs(&g, "status") == "graded" {
        svc.notify(&[vi(&a, "user_id")], "training.graded", &format!("Đã có kết quả bài kiểm tra: {}", vs(&q, "title")), Some(&format!("Điểm {}%, {}", g["percent"], if vo(&g, "passed") == Some(1) { "đạt" } else { "chưa đạt" })), &format!("/training/attempts/{}", vi(&a, "id")), "tr_course", vi(&q, "course_id"), Some(u.id)).await;
    }
    svc.audit(u.id, "training.attempt.grade", "tr_course", Some(vi(&q, "course_id")), &format!("Chấm tự luận bài {} của học viên #{}", vs(&q, "title"), vi(&a, "user_id"))).await;
    flush(&st, &svc);
    emit(&st, "training.attempt.graded", u.id, "tr_attempt", json!({ "id": vi(&a, "id"), "course_id": vi(&q, "course_id") }));
    ok(json!({ "status": g["status"], "percent": g["percent"], "passed": g["passed"] }))
}

// ── Chứng nhận ───────────────────────────────────────────────────────────────────────────────
/// Lượt học mà người xem được lấy chứng nhận (chính chủ hoặc người quản lý đào tạo).
async fn cert_enrollment(svc: &TrainingService, u: &User, eid: &str) -> Result<Value, axum::response::Response> {
    let e = load_enr(svc, pid(eid)?).await?;
    if vi(&e, "user_id") != u.id && !svc.can_manage(u) {
        return Err(into_resp(not_found("Không tìm thấy chứng nhận")));
    }
    Ok(e)
}
async fn certificate(Extension(svc): Svc, AuthUser(u): AuthUser, Path(eid): Path<String>) -> Out {
    let e = cert_enrollment(&svc, &u, &eid).await?;
    ok(certificate_data(&svc, &e).await?)
}
/// Thay `{{biến}}` trong mẫu; bỏ ngoặc rỗng khi khóa không khai số giờ.
fn fill(tpl: &str, data: &Value) -> String {
    let mut out = tpl.to_string();
    if let Some(m) = data.as_object() {
        for (k, v) in m {
            out = out.replace(&format!("{{{{{k}}}}}"), v.as_str().unwrap_or(""));
        }
    }
    out.replace(" ( giờ)", "")
}
/// "2026-12-28 …" → "ngày 28 tháng 12 năm 2026".
fn long_date(s: &str) -> String {
    match (s.get(0..4), s.get(5..7), s.get(8..10)) {
        (Some(y), Some(m), Some(d)) => format!("ngày {d} tháng {m} năm {y}"),
        _ => String::new(),
    }
}
async fn render_certificate(svc: &TrainingService, e: &Value) -> Result<(String, Vec<u8>), axum::response::Response> {
    let v = certificate_data(svc, e).await?;
    let (t, d) = (&v["template"], &v["data"]);
    let st = |k: &str| t[k].as_str().unwrap_or("").to_string();
    let place = st("place");
    let date = long_date(&vs(e, "completed_at"));
    let number = vs(e, "certificate_no");
    let doc = crate::esign::pdf::cert::Certificate {
        org_parent: v["org"]["parent"].as_str().unwrap_or("").into(),
        org_name: v["org"]["name"].as_str().unwrap_or("").into(),
        title: fill(&st("title"), d),
        subtitle: fill(&st("subtitle"), d),
        body: fill(&st("body"), d),
        number: number.clone(),
        place_date: if place.is_empty() { date } else { format!("{place}, {date}") },
        signer_title: st("signer_title"),
        signer_name: st("signer_name"),
    };
    let font = svc.setting("esign.font_path").await.and_then(|v| v.as_str().map(String::from)).unwrap_or_default();
    let mut fonts = crate::esign::pdf::Fonts::resolve(&font);
    // Không phát hành chứng nhận in không dấu: sai họ tên trên văn bản lưu hồ sơ.
    if !fonts.unicode {
        return Err(into_resp(bad("Máy chủ chưa có phông tiếng Việt để kết xuất PDF. Quản trị hệ thống cần cấu hình đường dẫn phông (esign.font_path).")));
    }
    let bytes = crate::esign::pdf::cert::build(&doc, &mut fonts).map_err(|err| into_resp(bad(format!("Không dựng được PDF: {err}"))))?;
    let safe: String = number.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' }).collect();
    Ok((format!("chung-nhan-{safe}.pdf"), bytes))
}
async fn certificate_pdf(Extension(svc): Svc, AuthUser(u): AuthUser, Path(eid): Path<String>) -> Out {
    let e = cert_enrollment(&svc, &u, &eid).await?;
    let (name, bytes) = render_certificate(&svc, &e).await?;
    Ok((
        [(axum::http::header::CONTENT_TYPE, "application/pdf".to_string()), (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")), (axum::http::header::CACHE_CONTROL, "no-store".to_string())],
        bytes,
    )
        .into_response())
}
/// Gửi PDF chứng nhận tới địa chỉ thư của chính học viên. Người được xem chứng nhận mới gửi được.
async fn certificate_send(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(eid): Path<String>) -> Out {
    guard_csrf(&h)?;
    let e = cert_enrollment(&svc, &u, &eid).await?;
    let uid = vi(&e, "user_id");
    let to = one(&svc.db, "SELECT email FROM users WHERE id = ?", &[P::I(uid)]).await.map(|r| vs(&r, "email")).unwrap_or_default();
    if !to.contains('@') {
        return Err(into_resp(bad("Học viên chưa có địa chỉ thư điện tử")));
    }
    let (name, bytes) = render_certificate(&svc, &e).await?;
    crate::hrm::HrmService::new(svc.db.clone())
        .queue_mail(&to, uid, "training.certificate", "Chứng nhận hoàn thành khóa học", "Chứng nhận hoàn thành khóa học của bạn được gửi kèm thư này.", &[(name, bytes)])
        .await
        .map_err(into_resp)?;
    ok(json!({ "ok": true }))
}
/// Lưu PDF vào tệp của hồ sơ nhân sự. Cần đúng quyền `hrm.manage` (hồ sơ là dữ liệu nhạy cảm).
async fn certificate_file(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(eid): Path<String>) -> Out {
    guard_csrf(&h)?;
    if !crate::hrm::HrmService::has_sensitive(&u) {
        return Err(into_resp(forbidden("Chỉ cán bộ được cấp quyền quản lý hồ sơ nhân sự được lưu vào hồ sơ")));
    }
    let e = load_enr(&svc, pid(&eid)?).await?;
    let (name, bytes) = render_certificate(&svc, &e).await?;
    let uid = vi(&e, "user_id");
    if count(&svc.db, "SELECT COUNT(*) FROM files WHERE entity = 'hrm_profile' AND entity_id = ? AND original_name = ? AND deleted_at IS NULL", &[P::I(uid), P::S(name.clone())]).await > 0 {
        return Err(into_resp(conflict("Chứng nhận này đã có trong hồ sơ")));
    }
    let id = crate::hrm::HrmService::new(svc.db.clone())
        .store_generated(u.id, &bytes, &name, "application/pdf", "hrm_profile", uid)
        .await
        .map_err(into_resp)?;
    ok(json!({ "file_id": id, "name": name }))
}
async fn certificate_data(svc: &TrainingService, e: &Value) -> Result<Value, axum::response::Response> {
    let c = svc.get_course(vi(&e, "course_id")).await.or(one(&svc.db, "SELECT * FROM tr_courses WHERE id = ?", &[P::I(vi(&e, "course_id"))]).await).ok_or_else(|| into_resp(not_found("Không tìm thấy khóa học")))?;
    if vs(&e, "status") != "completed" || vi(&c, "certificate") == 0 || vso(&e, "certificate_no").is_none() {
        return Err(into_resp(bad("Chưa có chứng nhận hoàn thành cho khóa học này")));
    }
    let uinfo = one(&svc.db, "SELECT u.full_name, u.title, d.name AS department_name, p.name AS position_name FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?", &[P::I(vi(&e, "user_id"))]).await.unwrap_or(json!({}));
    let mut tpl = svc.cert_template().await;
    if vs(&tpl, "signer_name").is_empty() {
        if let Value::Object(m) = &mut tpl {
            m.insert("signer_name".into(), json!(svc.name_of(svc.director_id().await).await.unwrap_or_default()));
        }
    }
    let org = svc.org_name().await;
    let hours = vf(&c, "hours");
    let best = e.get("best_percent").and_then(|v| v.as_f64());
    Ok(json!({
        "template": tpl,
        "data": {
            "ho_ten": uinfo["full_name"], "chuc_danh": if vs(&uinfo, "title").is_empty() { uinfo["position_name"].clone() } else { uinfo["title"].clone() }, "phong": uinfo["department_name"],
            "khoa_hoc": c["title"], "so_gio": if hours > 0.0 { hours.to_string().replace('.', ",") } else { String::new() },
            "ket_qua": best.map_or("Hoàn thành".to_string(), |b| format!("{}%, đạt", b.to_string().replace('.', ","))),
            "ngay_hoan_thanh": fmt_d(&vs(&e, "completed_at")), "so_chung_nhan": e["certificate_no"], "co_quan": org,
        },
        "org": { "name": svc.org_name().await, "parent": svc.setting("org.parent").await.unwrap_or(json!(platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH)) },
        "completed_at": e["completed_at"], "certificate_no": e["certificate_no"],
    }))
}

// ── BÁO CÁO ──────────────────────────────────────────────────────────────────────────────────
async fn scope_of(svc: &TrainingService, u: &User, dept_id: Option<i64>) -> Result<Option<Vec<i64>>, axum::response::Response> {
    if svc.can_manage(u) {
        return Ok(match dept_id { Some(d) => Some(svc.with_descendants(&[d]).await), None => None });
    }
    let mine = &u.managed_dept_ids;
    if mine.is_empty() {
        return Ok(Some(vec![-1])); // dấu hiệu "self" xử lý riêng ở caller
    }
    if let Some(d) = dept_id {
        if !mine.contains(&d) {
            return Err(into_resp(forbidden("Bạn chỉ xem báo cáo của phòng mình phụ trách")));
        }
        return Ok(Some(vec![d]));
    }
    Ok(Some(mine.clone()))
}
async fn reports(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> axum::response::Response {
    match reports_inner(svc, u, q).await {
        Ok(r) => r,
        Err(r) => r,
    }
}
async fn reports_inner(svc: TrainingService, u: User, q: HashMap<String, String>) -> Result<axum::response::Response, axum::response::Response> {
    let by = q.get("by").map(String::as_str).filter(|b| ["person", "department", "course", "detail", "ack"].contains(b)).unwrap_or("course");
    let year: Option<i64> = q.get("year").and_then(|s| s.parse().ok());
    let dept_id: Option<i64> = q.get("department_id").and_then(|s| s.parse().ok());
    let is_self = !svc.can_manage(&u) && u.managed_dept_ids.is_empty();
    let sc = if is_self { None } else { scope_of(&svc, &u, dept_id).await? };
    let mut where_ = vec!["e.status <> 'cancelled'".to_string(), "c.deleted_at IS NULL".to_string(), "uu.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(y) = year {
        where_.push("substr(e.enrolled_at, 1, 4) = ?".into());
        ps.push(P::S(y.to_string()));
    }
    if is_self {
        where_.push("e.user_id = ?".into());
        ps.push(P::I(u.id));
    } else if let Some(s) = &sc {
        where_.push(format!("uu.department_id IN ({})", placeholders(s.len())));
        ps.extend(s.iter().map(|x| P::I(*x)));
    }
    if let Some(cid) = q.get("course_id").and_then(|s| s.parse::<i64>().ok()) {
        where_.push("c.id = ?".into());
        ps.push(P::I(cid));
    }
    let td = today_str();
    let base = format!("FROM tr_enrollments e JOIN tr_courses c ON c.id = e.course_id JOIN users uu ON uu.id = e.user_id LEFT JOIN departments d ON d.id = uu.department_id WHERE {}", where_.join(" AND "));
    let agg = format!("COUNT(*) AS enrolled, SUM(CASE WHEN e.status = 'completed' THEN 1 ELSE 0 END) AS completed, SUM(CASE WHEN e.status = 'active' THEN 1 ELSE 0 END) AS in_progress, SUM(CASE WHEN e.status = 'active' AND e.due_date < '{td}' THEN 1 ELSE 0 END) AS overdue, ROUND(AVG(e.best_percent), 1) AS avg_score, SUM(CASE WHEN e.status = 'completed' THEN COALESCE(c.hours, 0) ELSE 0 END) AS hours");
    let (mut rows, mut header): (Vec<Value>, Vec<&str>);
    if by == "course" {
        rows = all(&svc.db, &format!("SELECT c.id, c.code, c.title, c.kind, c.hours AS course_hours, {agg} {base} GROUP BY c.id ORDER BY c.title"), &ps).await;
        header = vec!["Mã khóa", "Khóa học", "Loại", "Số giờ"];
    } else if by == "department" {
        rows = all(&svc.db, &format!("SELECT d.id, COALESCE(d.name, '(Chưa xếp phòng)') AS name, COUNT(DISTINCT e.user_id) AS people, {agg} {base} GROUP BY d.id ORDER BY d.sort_order, d.name"), &ps).await;
        header = vec!["Phòng", "Số người tham gia"];
    } else if by == "ack" {
        // Xác nhận đã đọc quy chế theo phòng: phòng còn nhiều người chưa xác nhận xếp trước.
        rows = all(&svc.db, &format!("SELECT c.id AS course_id, c.title, d.id AS department_id, COALESCE(d.name, '(Chưa xếp phòng)') AS name, COUNT(*) AS enrolled, SUM(CASE WHEN e.ack_at IS NOT NULL THEN 1 ELSE 0 END) AS acked, SUM(CASE WHEN e.ack_at IS NULL THEN 1 ELSE 0 END) AS not_acked {base} AND c.kind = 'policy' GROUP BY c.id, d.id ORDER BY c.title, not_acked DESC, d.sort_order"), &ps).await;
        header = vec!["Quy chế, tài liệu", "Phòng", "Được giao", "Đã xác nhận", "Chưa xác nhận", "Tỷ lệ xác nhận (%)"];
    } else if by == "person" {
        rows = all(&svc.db, &format!("SELECT uu.id, uu.full_name, d.name AS department_name, {agg} {base} GROUP BY uu.id ORDER BY d.sort_order, uu.full_name"), &ps).await;
        header = vec!["Họ và tên", "Phòng"];
    } else {
        rows = all(&svc.db, &format!("SELECT e.id, uu.full_name, d.name AS department_name, c.title, c.kind, c.hours, e.enrolled_at, e.due_date, e.status, e.progress_pct, e.best_percent, e.completed_at, e.ack_at, e.certificate_no, CASE WHEN e.status = 'active' AND e.due_date < '{td}' THEN 1 ELSE 0 END AS overdue {base} ORDER BY d.sort_order, uu.full_name, c.title LIMIT 5000"), &ps).await;
        header = vec!["Họ và tên", "Phòng", "Khóa học", "Số giờ", "Ngày ghi danh", "Hạn hoàn thành", "Tiến độ (%)", "Điểm cao nhất (%)", "Trạng thái", "Ngày hoàn thành", "Xác nhận đã đọc", "Số chứng nhận"];
    }
    if by == "ack" {
        for x in &mut rows {
            let rate = (vi(x, "acked") as f64 / vi(x, "enrolled").max(1) as f64 * 1000.0).round() / 10.0;
            x["rate"] = json!(rate);
        }
    } else if by != "detail" {
        for x in &mut rows {
            let enrolled = vi(x, "enrolled");
            let rate = if enrolled > 0 { Some((vi(x, "completed") as f64 / enrolled as f64 * 1000.0).round() / 10.0) } else { None };
            if let Value::Object(m) = x {
                m.insert("rate".into(), rate.map_or(Value::Null, |r| json!(r)));
            }
        }
        header.extend(["Số lượt ghi danh", "Hoàn thành", "Đang học", "Quá hạn", "Tỷ lệ hoàn thành (%)", "Điểm trung bình (%)", "Số giờ đã hoàn thành"]);
    }
    if wants_file(&q) {
        let body: Vec<Vec<String>> = rows.iter().map(|x| csv_row(by, x)).collect();
        return Ok(table_file(&q, &format!("bao-cao-dao-tao-{by}{}", year.map(|y| format!("-{y}")).unwrap_or_default()), &header, body));
    }
    // Chỉ chế độ "detail" bị chặn cứng (LIMIT 5000); đếm tổng SAU khi đã lọc quyền để báo giao diện khi bị cắt.
    let total = if by == "detail" && rows.len() as i64 >= 5000 {
        count(&svc.db, &format!("SELECT COUNT(*) {base}"), &ps).await
    } else {
        rows.len() as i64
    };
    let truncated = by == "detail" && total > 5000;
    ok_count(json!({ "by": by, "rows": rows, "scope": if is_self { "self" } else if sc.is_some() { "departments" } else { "all" } }), total, truncated)
}
fn csv_row(by: &str, x: &Value) -> Vec<String> {
    if by == "ack" {
        return vec![vs(x, "title"), vs(x, "name"), vi(x, "enrolled").to_string(), vi(x, "acked").to_string(), vi(x, "not_acked").to_string(), vf(x, "rate").to_string()];
    }
    let overdue_str = |x: &Value| if by != "detail" { String::new() } else if vi(x, "overdue") != 0 { "Quá hạn".into() } else { lookup(ENR_STATUS, &vs(x, "status")).unwrap_or("").into() };
    let mut row: Vec<String> = match by {
        "course" => vec![vs(x, "code"), vs(x, "title"), lookup(COURSE_KINDS, &vs(x, "kind")).unwrap_or("").into(), vf(x, "course_hours").to_string()],
        "department" => vec![vs(x, "name"), vi(x, "people").to_string()],
        "person" => vec![vs(x, "full_name"), vs(x, "department_name")],
        _ => vec![vs(x, "full_name"), vs(x, "department_name"), vs(x, "title"), vf(x, "hours").to_string(), fmt_d(&vs(x, "enrolled_at")), fmt_d(&vs(x, "due_date")), vi(x, "progress_pct").to_string(), x.get("best_percent").and_then(|v| v.as_f64()).map_or(String::new(), |v| v.to_string()), overdue_str(x), fmt_d(&vs(x, "completed_at")), fmt_d(&vs(x, "ack_at")), vs(x, "certificate_no")],
    };
    if by != "detail" {
        row.extend([
            vi(x, "enrolled").to_string(), vi(x, "completed").to_string(), vi(x, "in_progress").to_string(), vi(x, "overdue").to_string(),
            x.get("rate").and_then(|v| v.as_f64()).map_or(String::new(), |v| v.to_string()), x.get("avg_score").and_then(|v| v.as_f64()).map_or(String::new(), |v| v.to_string()), vf(x, "hours").to_string(),
        ]);
    }
    row
}

// ── đăng ký thực thể (gọi từ main.rs của lane Nền) ──────────────────────────────────────────
pub fn entities(svc: TrainingService) -> Vec<(&'static str, Arc<TrainingEntity>)> {
    vec![
        ("tr_lesson", Arc::new(TrainingEntity::new(svc.clone(), EntityKind::Lesson))),
        ("tr_course", Arc::new(TrainingEntity::new(svc.clone(), EntityKind::Course))),
        ("tr_plan", Arc::new(TrainingEntity::new(svc, EntityKind::Plan))),
    ]
}
