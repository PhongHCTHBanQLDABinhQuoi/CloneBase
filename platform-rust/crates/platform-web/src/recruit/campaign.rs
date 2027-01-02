//! `/api/recruit/*` phần 2: đợt tuyển dụng, vị trí, hội đồng, vòng, ứng viên, phiếu chấm, lịch, kết quả, chuyển người.

use super::plan::{check_department, emit, hrm_positions};
use super::*;
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, Out};
use crate::node_compat::{csv_response, ok};
use crate::tables_svc::{ids_p, placeholders, ps_, unaccent};
use crate::AppState;
use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::HeaderMap;
use axum::Json;
use base64::Engine;
use std::collections::HashMap;

type Svc = Extension<RecruitService>;
type Ids = Path<(String, String)>;

const LOCKED: [&str; 3] = ["announced", "closed", "cancelled"];
const SCORING_OPEN: [&str; 2] = ["open", "in_progress"];
const CAND_LIVE: &str = "SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL";

// ── nạp + quyền per-object ──
async fn campaign_by(svc: &RecruitService, u: &User, id: i64) -> R<(Value, Access)> {
    let missing = || not_found("Không tìm thấy đợt tuyển dụng");
    let c = svc.campaign(id).await.ok_or_else(missing)?;
    let a = svc.access(u, id).await;
    if !a.view {
        return Err(missing());
    }
    Ok((c, a))
}
pub(super) async fn load_campaign(svc: &RecruitService, u: &User, id: &str) -> R<(Value, Access)> {
    campaign_by(svc, u, pid(id)?).await
}
async fn candidate_by(svc: &RecruitService, u: &User, id: i64) -> R<(Value, Value, Access)> {
    let x = svc.candidate(id).await.ok_or_else(|| not_found("Không tìm thấy ứng viên"))?;
    let (c, a) = campaign_by(svc, u, vi(&x, "campaign_id")).await?;
    need_cand(&a)?;
    Ok((x, c, a))
}
async fn load_candidate(svc: &RecruitService, u: &User, id: &str) -> R<(Value, Value, Access)> {
    candidate_by(svc, u, pid(id)?).await
}
fn need_config(a: &Access) -> R<()> {
    if a.config { Ok(()) } else { Err(forbidden("Chỉ người có quyền quản lý tuyển dụng được thực hiện")) }
}
fn need_cand(a: &Access) -> R<()> {
    if a.candidates { Ok(()) } else { Err(forbidden("Chỉ người có quyền tuyển dụng và thành viên hội đồng của đợt được xem hồ sơ ứng viên")) }
}
fn need_manage_cand(a: &Access) -> R<()> {
    if a.manage_candidates { Ok(()) } else { Err(forbidden("Chỉ người có quyền quản lý tuyển dụng được cập nhật hồ sơ ứng viên")) }
}
fn need_secretary(a: &Access, what: &str) -> R<()> {
    if a.secretary { Ok(()) } else { Err(forbidden(&format!("Chỉ thư ký hội đồng hoặc người quản lý tuyển dụng {what}"))) }
}
fn not_locked(c: &Value) -> R<()> {
    let st = vs(c, "status");
    if LOCKED.contains(&st.as_str()) {
        return Err(bad(format!("Đợt tuyển dụng {}, không thay đổi được", lookup(CAMPAIGN_STATUS, &st).to_lowercase())));
    }
    Ok(())
}
fn stage_open(c: &Value) -> R<()> {
    not_locked(c)?;
    if vs(c, "status") == "finalized" {
        return Err(bad("Đợt đã xác định kết quả; mở lại đợt (Đang tổ chức xét chọn) để thay đổi"));
    }
    Ok(())
}
fn without_all(rows: Vec<Value>) -> Vec<Value> {
    rows.into_iter().map(crate::recruit::without_unused).collect()
}
fn body_or_empty(b: Option<Json<Value>>) -> Value {
    b.map_or(json!({}), |b| b.0)
}
async fn pos_label(svc: &RecruitService, id: Option<i64>) -> Option<String> {
    let id = id.filter(|i| *i != 0)?;
    one(&svc.db, "SELECT position_name FROM rc_campaign_positions WHERE id = ?", &[P::I(id)]).await.map(|r| vs(&r, "position_name"))
}

// ── ĐỢT TUYỂN DỤNG ──
const CAMP: &[Field] = &[
    ("title", T::Str(300), true, "Tên đợt"), ("code", T::Str(40), false, "Số hiệu"), ("year", T::Int(2000, 2100), true, "Năm"), ("plan_id", T::Int(0, i64::MAX), false, "Kế hoạch"),
    ("method", T::Enum(METHODS), true, "Hình thức"), ("conditions", T::Str(10000), false, "Điều kiện, tiêu chuẩn"), ("description", T::Str(10000), false, ""),
    ("notice_date", T::Date, false, "Ngày thông báo"), ("apply_from", T::Date, false, "Nhận hồ sơ từ ngày"), ("apply_to", T::Date, false, "Nhận hồ sơ đến ngày"),
    ("apply_place", T::Str(500), false, ""), ("contact", T::Str(500), false, ""), ("legal_basis", T::Str(3000), false, ""),
];
fn check_dates(from: &str, to: &str) -> R<()> {
    if !from.is_empty() && !to.is_empty() && to < from {
        return Err(bad("Ngày kết thúc nhận hồ sơ phải sau ngày bắt đầu"));
    }
    Ok(())
}
async fn insert_rounds(tx: &mut SqliteConnection, cid: i64, list: &[Value]) -> R<()> {
    for (i, r) in list.iter().enumerate() {
        let rid = tx_insert(tx, "rc_rounds", &[
            ("campaign_id", P::I(cid)), ("seq", P::I(i as i64 + 1)), ("name", jp(&r["name"])), ("kind", jp(&r["kind"])), ("scoring", jp(&r["scoring"])),
            ("max_score", jp(&r["max_score"])), ("pass_score", jp(&r["pass_score"])), ("is_final", P::I((vi(r, "is_final") != 0) as i64)), ("description", jp(&r["description"])),
            ("created_at", t()), ("updated_at", t()),
        ]).await?;
        for (j, c) in r["criteria"].as_array().into_iter().flatten().enumerate() {
            tx_insert(tx, "rc_criteria", &[("round_id", P::I(rid)), ("name", jp(&c["name"])), ("max_score", jp(&c["max_score"])), ("description", jp(&c["description"])), ("sort_order", P::I(j as i64)), ("created_at", t())]).await?;
        }
    }
    Ok(())
}
pub(super) async fn list_campaigns(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Out {
    let mut cond = vec!["k.deleted_at IS NULL".to_string()];
    let mut ps = vec![P::I(u.id)];
    if !svc.can_view(&u).await {
        let ids = svc.council_campaign_ids(u.id).await;
        if ids.is_empty() {
            return ok(json!([]));
        }
        cond.push(format!("k.id IN ({})", placeholders(ids.len())));
        ps.extend(ids_p(&ids));
    }
    if let Some(y) = q.get("year").and_then(|y| y.parse::<i64>().ok()).filter(|y| *y != 0) {
        cond.push("k.year = ?".into());
        ps.push(P::I(y));
    }
    if let Some(x) = q.get("status").filter(|x| keys(CAMPAIGN_STATUS).contains(&x.as_str())) {
        cond.push("k.status = ?".into());
        ps.push(s(x.clone()));
    }
    if let Some(x) = q.get("q").filter(|x| !x.is_empty()) {
        cond.push("(k.title LIKE ? OR k.code LIKE ?)".into());
        ps.extend([s(format!("%{x}%")), s(format!("%{x}%"))]);
    }
    ok(json!(without_all(all(&svc.db, &format!("SELECT k.*, p.title AS plan_title, (SELECT COUNT(*) FROM rc_campaign_positions x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL) AS position_count, (SELECT COALESCE(SUM(quota),0) FROM rc_campaign_positions x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL) AS quota, (SELECT COUNT(*) FROM rc_candidates x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL) AS candidate_count, (SELECT COUNT(*) FROM rc_candidates x WHERE x.campaign_id = k.id AND x.deleted_at IS NULL AND x.result = 'passed') AS passed_count, (SELECT role FROM rc_council c WHERE c.campaign_id = k.id AND c.user_id = ?) AS my_role FROM rc_campaigns k LEFT JOIN rc_plans p ON p.id = k.plan_id WHERE {} ORDER BY k.year DESC, k.id DESC LIMIT 500", cond.join(" AND ")), &ps).await)))
}
pub(super) async fn create_campaign(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    if !svc.can_admin(&u) {
        return Err(forbidden("Chỉ người có quyền quản lý tuyển dụng được lập đợt tuyển dụng"));
    }
    let mut d = validate(&b, CAMP, false)?;
    check_dates(&d.s("apply_from").unwrap_or_default(), &d.s("apply_to").unwrap_or_default())?;
    let plan = d.i("plan_id").filter(|p| *p != 0);
    if let Some(p) = plan {
        let p = svc.plan(p).await.ok_or_else(|| bad("Kế hoạch không tồn tại"))?;
        if vs(&p, "status") != "approved" {
            return Err(bad("Chỉ lập đợt tuyển dụng từ kế hoạch đã được duyệt"));
        }
    }
    let item_ids = int_list(b.get("plan_item_ids"));
    let items = match plan {
        Some(p) if !item_ids.is_empty() => {
            let mut ps = vec![P::I(p)];
            ps.extend(ids_p(&item_ids));
            all(&svc.db, &format!("SELECT * FROM rc_plan_items WHERE plan_id = ? AND deleted_at IS NULL AND id IN ({})", placeholders(item_ids.len())), &ps).await
        }
        _ => vec![],
    };
    let (title, method, year, code) = (d.s("title").unwrap_or_default(), d.s("method").unwrap_or_default(), d.i("year").unwrap_or(0), d.s("code").unwrap_or_default());
    if d.s("legal_basis").unwrap_or_default().is_empty() {
        d.set("legal_basis", s(LEGAL_BASIS));
    }
    for (k, v) in [("status", s("draft")), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let rounds = if b.get("default_rounds").and_then(Value::as_bool) == Some(false) { vec![] } else { default_rounds(&method, &svc.cfg().await) };
    let mut tx = begin(&svc.db).await?;
    let id = tx_insert(&mut tx, "rc_campaigns", &d.0).await?;
    if code.is_empty() {
        tx_update(&mut tx, "rc_campaigns", id, &[("code", s(format!("TD-{year}-{id:03}")))]).await?;
    }
    for (i, it) in items.iter().enumerate() {
        tx_insert(&mut tx, "rc_campaign_positions", &[
            ("campaign_id", P::I(id)), ("position_ref", jp(&it["position_ref"])), ("position_name", jp(&it["position_name"])), ("department_id", jp(&it["department_id"])),
            ("quota", jp(&it["quantity"])), ("requirements", jp(&it["requirements"])), ("plan_item_id", jp(&it["id"])), ("request_id", jp(&it["request_id"])),
            ("sort_order", P::I(i as i64)), ("created_at", t()), ("updated_at", t()),
        ]).await?;
    }
    insert_rounds(&mut tx, id, &rounds).await?;
    commit(tx).await?;
    svc.hist(Some(id), None, u.id, "create", &format!("lập đợt tuyển dụng “{title}”")).await;
    svc.audit(u.id, "recruit.campaign.create", "rc_campaign", Some(id), &format!("Lập đợt tuyển dụng: {title}")).await;
    emit(&st, "recruit.campaign.created", "rc_campaign", id, u.id);
    ok(json!({ "id": id }))
}
pub(super) async fn get_campaign(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    let id = vi(&c, "id");
    let mut rounds = svc.rounds(id).await;
    for r in &mut rounds {
        r["criteria"] = json!(svc.criteria(vi(r, "id")).await);
    }
    let counts = if a.candidates { all(&svc.db, "SELECT status, round_seq, result, COUNT(*) AS n FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL GROUP BY status, round_seq, result", &[P::I(id)]).await } else { vec![] };
    let cfg = svc.cfg().await;
    let mut warnings = Vec::new();
    if let (Some(from), Some(to)) = (parse_date(&vs(&c, "apply_from")), parse_date(&vs(&c, "apply_to"))) {
        let days = (to - from).whole_days() + 1;
        let min = vi(&cfg, "apply_min_days");
        if min != 0 && days < min {
            warnings.push(format!("Thời hạn nhận phiếu đăng ký dự tuyển {days} ngày, ngắn hơn mức tối thiểu cấu hình {min} ngày"));
        }
    }
    let council = svc.council(id).await;
    if !council.iter().any(|m| vs(m, "role") == "chair") {
        warnings.push("Hội đồng chưa có Chủ tịch".into());
    }
    if !council.iter().any(|m| vs(m, "role") == "secretary") {
        warnings.push("Hội đồng chưa có thư ký".into());
    }
    if rounds.is_empty() {
        warnings.push("Chưa cấu hình vòng xét chọn".into());
    }
    for r in rounds.iter().filter(|r| vs(r, "scoring") == "sheet") {
        let crit = r["criteria"].as_array().cloned().unwrap_or_default();
        let sum: f64 = crit.iter().map(|x| vf(x, "max_score")).sum();
        if crit.is_empty() {
            warnings.push(format!("{}: chưa có tiêu chí chấm", vs(r, "name")));
        } else if (sum - vf(r, "max_score")).abs() > 0.001 {
            warnings.push(format!("{}: tổng điểm tiêu chí {} khác thang điểm {}", vs(r, "name"), num(sum), num(vf(r, "max_score"))));
        }
    }
    let final_id = svc.final_round(id).await.map(|r| vi(&r, "id"));
    let plan_title = match vo(&c, "plan_id") {
        Some(p) => svc.plan(p).await.map(|p| vs(&p, "title")),
        None => None,
    };
    let mut out = c.clone();
    out["method_label"] = json!(lookup(METHODS, &vs(&c, "method")));
    out["status_label"] = json!(lookup(CAMPAIGN_STATUS, &vs(&c, "status")));
    out["plan_title"] = json!(plan_title);
    out["created_by_name"] = json!(svc.name_of(vo(&c, "created_by")).await);
    out["finalized_by_name"] = json!(svc.name_of(vo(&c, "finalized_by")).await);
    out["announced_by_name"] = json!(svc.name_of(vo(&c, "announced_by")).await);
    out["positions"] = json!(svc.positions_of(id).await);
    if let Some(a) = super::approval::state(&svc, &u, &c).await {
        out["approval"] = a;
    }
    out["council"] = json!(council);
    out["rounds"] = json!(rounds);
    out["final_round_id"] = json!(final_id);
    out["counts"] = json!(counts);
    out["warnings"] = json!(warnings);
    out["access"] = a.json();
    out["my_role"] = json!(a.role);
    out["history"] = json!(all(&svc.db, "SELECT h.*, u.full_name AS user_name FROM rc_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.campaign_id = ? AND h.candidate_id IS NULL ORDER BY h.id DESC LIMIT 100", &[P::I(id)]).await);
    ok(out)
}
pub(super) async fn update_campaign(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_config(&a)?;
    not_locked(&c)?;
    let id = vi(&c, "id");
    let mut d = validate(&b, CAMP, true)?;
    if d.s("title").as_deref() == Some("") {
        return Err(bad("Tên đợt là bắt buộc"));
    }
    let after = |k: &str| if d.get(k).is_some() { d.s(k).unwrap_or_default() } else { vs(&c, k) };
    check_dates(&after("apply_from"), &after("apply_to"))?;
    if d.s("method").is_some_and(|m| m != vs(&c, "method")) && count(&svc.db, CAND_LIVE, &[P::I(id)]).await > 0 {
        return Err(bad("Đợt đã có ứng viên, không đổi được hình thức tuyển dụng"));
    }
    if let Some(p) = d.i("plan_id").filter(|p| *p != 0 && Some(*p) != vo(&c, "plan_id")) {
        if !svc.plan(p).await.is_some_and(|p| vs(&p, "status") == "approved") {
            return Err(bad("Chỉ gắn kế hoạch đã được duyệt"));
        }
    }
    d.set("updated_at", t());
    update(&svc.db, "rc_campaigns", id, &d.0).await?;
    if let Some(anon) = b.get("anonymous_scoring").and_then(Value::as_bool) {
        exec(&svc.db, "UPDATE rc_campaigns SET anonymous_scoring = ? WHERE id = ?", &[P::I(anon as i64), P::I(id)]).await?;
    }
    svc.audit(u.id, "recruit.campaign.update", "rc_campaign", Some(id), &format!("Sửa đợt tuyển dụng: {}", vs(&c, "title"))).await;
    emit(&st, "recruit.campaign.updated", "rc_campaign", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_campaign(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_config(&a)?;
    let id = vi(&c, "id");
    if vs(&c, "status") != "draft" {
        return Err(bad("Chỉ xóa được đợt đang chuẩn bị; đợt đã triển khai thì dùng “Hủy đợt”"));
    }
    if count(&svc.db, CAND_LIVE, &[P::I(id)]).await > 0 {
        return Err(bad("Đợt đã có ứng viên, không xóa được"));
    }
    update(&svc.db, "rc_campaigns", id, &[("deleted_at", t())]).await?;
    svc.audit(u.id, "recruit.campaign.delete", "rc_campaign", Some(id), &format!("Xóa đợt tuyển dụng: {}", vs(&c, "title"))).await;
    emit(&st, "recruit.campaign.deleted", "rc_campaign", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn set_status(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_config(&a)?;
    let d = validate(&b, &[("status", T::OneOf(&["open", "in_progress", "draft", "closed", "cancelled"]), true, "Trạng thái"), ("reason", T::Str(2000), false, "")], false)?;
    let (id, cur, to) = (vi(&c, "id"), vs(&c, "status"), d.s("status").unwrap_or_default());
    let reason = d.s("reason").unwrap_or_default();
    let allowed: &[&str] = match to.as_str() {
        "open" => &["draft", "in_progress"],
        "in_progress" => &["open", "finalized"],
        "draft" => &["open"],
        "closed" => &["announced"],
        _ => &["draft", "open", "in_progress", "finalized"],
    };
    if !allowed.contains(&cur.as_str()) {
        return Err(bad(format!("Không chuyển được từ “{}” sang “{}”", lookup(CAMPAIGN_STATUS, &cur), lookup(CAMPAIGN_STATUS, &to))));
    }
    if to == "cancelled" && reason.is_empty() {
        return Err(bad("Nhập lý do hủy đợt"));
    }
    if to == "open" && cur == "draft" {
        if svc.positions_of(id).await.is_empty() {
            return Err(bad("Đợt chưa có vị trí tuyển dụng"));
        }
        if svc.rounds(id).await.is_empty() {
            return Err(bad("Đợt chưa có vòng xét chọn"));
        }
    }
    let mut upd = vec![("status", s(to.clone())), ("updated_at", t())];
    if to == "cancelled" {
        upd.extend([("cancelled_at", t()), ("cancel_reason", s(reason.clone()))]);
    }
    if to == "closed" {
        upd.push(("closed_at", t()));
    }
    let mut tx = begin(&svc.db).await?;
    if cur == "finalized" && to == "in_progress" {
        tx_exec(&mut tx, "UPDATE rc_candidates SET result = NULL, rank_no = NULL, total_score = NULL, final_score = NULL, priority_points = NULL, result_note = NULL WHERE campaign_id = ?", &[P::I(id)]).await?;
        upd.extend([("finalized_at", P::N), ("finalized_by", P::N)]);
    }
    tx_update(&mut tx, "rc_campaigns", id, &upd).await?;
    commit(tx).await?;
    if cur == "finalized" && to == "in_progress" {
        super::approval::clear(&svc, id).await?;
    }
    let extra = if reason.is_empty() { String::new() } else { format!(" ({reason})") };
    svc.hist(Some(id), None, u.id, "status", &format!("chuyển trạng thái: {}{extra}", lookup(CAMPAIGN_STATUS, &to))).await;
    svc.audit(u.id, "recruit.campaign.status", "rc_campaign", Some(id), &format!("Đợt {}: {}", vs(&c, "title"), lookup(CAMPAIGN_STATUS, &to))).await;
    emit(&st, "recruit.campaign.updated", "rc_campaign", id, u.id);
    ok(json!({ "ok": true }))
}

// ── VỊ TRÍ, CHỈ TIÊU ──
const POS: &[Field] = &[
    ("position_ref", T::Int(0, i64::MAX), false, ""), ("position_name", T::Str(300), false, "Vị trí việc làm"), ("department_id", T::Int(0, i64::MAX), false, ""),
    ("quota", T::Int(1, 500), true, "Chỉ tiêu"), ("requirements", T::Str(5000), false, ""), ("sort_order", T::Int(-100000, 100000), false, ""),
];
async fn check_pos(svc: &RecruitService, d: &mut Data, partial: bool) -> R<()> {
    if let Some(r) = d.i("position_ref").filter(|r| *r != 0) {
        let p = hrm_positions(svc).await.and_then(|l| l.into_iter().find(|x| vi(x, "id") == r)).ok_or_else(|| bad("Vị trí việc làm không có trong danh mục"))?;
        if d.s("position_name").unwrap_or_default().is_empty() {
            d.set("position_name", s(vs(&p, "name")));
        }
    }
    check_department(svc, d.i("department_id")).await?;
    if (!partial && d.s("position_name").unwrap_or_default().is_empty()) || d.s("position_name").as_deref() == Some("") || matches!(d.get("position_name"), Some(P::N)) {
        return Err(bad("Vị trí việc làm là bắt buộc"));
    }
    Ok(())
}
async fn load_pos(svc: &RecruitService, cid: i64, id: &str) -> R<Value> {
    one(&svc.db, "SELECT * FROM rc_campaign_positions WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL", &[P::I(pid(id)?), P::I(cid)]).await.ok_or_else(|| not_found("Không tìm thấy vị trí"))
}
async fn config_campaign(svc: &RecruitService, u: &User, id: &str) -> R<(Value, i64)> {
    let (c, a) = load_campaign(svc, u, id).await?;
    need_config(&a)?;
    not_locked(&c)?;
    let id = vi(&c, "id");
    Ok((c, id))
}
pub(super) async fn add_position(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let mut d = validate(&b, POS, false)?;
    check_pos(&svc, &mut d, false).await?;
    let (name, quota) = (d.s("position_name").unwrap_or_default(), d.i("quota").unwrap_or(1));
    for (k, v) in [("campaign_id", P::I(cid)), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let new = insert(&svc.db, "rc_campaign_positions", &d.0).await?;
    svc.audit(u.id, "recruit.position", "rc_campaign", Some(cid), &format!("Thêm vị trí {name} (chỉ tiêu {quota})")).await;
    ok(json!({ "id": new }))
}
pub(super) async fn update_position(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, p)): Ids, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let pos = load_pos(&svc, cid, &p).await?;
    let mut d = validate(&b, POS, true)?;
    check_pos(&svc, &mut d, true).await?;
    d.set("updated_at", t());
    update(&svc.db, "rc_campaign_positions", vi(&pos, "id"), &d.0).await?;
    svc.audit(u.id, "recruit.position", "rc_campaign", Some(cid), &format!("Sửa vị trí {}", vs(&pos, "position_name"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_position(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, p)): Ids, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let pos = load_pos(&svc, cid, &p).await?;
    if count(&svc.db, "SELECT COUNT(*) FROM rc_candidates WHERE cpos_id = ? AND deleted_at IS NULL", &[P::I(vi(&pos, "id"))]).await > 0 {
        return Err(bad("Vị trí đã có ứng viên đăng ký, không xóa được"));
    }
    update(&svc.db, "rc_campaign_positions", vi(&pos, "id"), &[("deleted_at", t())]).await?;
    svc.audit(u.id, "recruit.position", "rc_campaign", Some(cid), &format!("Xóa vị trí {}", vs(&pos, "position_name"))).await;
    ok(json!({ "ok": true }))
}

// ── HỘI ĐỒNG ──
pub(super) async fn set_council(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, cid) = config_campaign(&svc, &u, &id).await?;
    let list = b["members"].as_array().ok_or_else(|| bad("Danh sách thành viên không hợp lệ"))?;
    let mut members: Vec<(i64, String, Option<String>)> = Vec::new();
    for m in list {
        let v = validate(m, &[("user_id", T::Int(1, i64::MAX), true, "Thành viên"), ("role", T::Enum(COUNCIL_ROLES), true, "Vai trò"), ("note", T::Str(300), false, "")], false)?;
        let uid = v.i("user_id").unwrap_or(0);
        if members.iter().any(|x| x.0 == uid) {
            return Err(bad("Một người chỉ giữ một vai trò trong hội đồng"));
        }
        if count(&svc.db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(uid)]).await == 0 {
            return Err(bad("Thành viên hội đồng không hợp lệ"));
        }
        members.push((uid, v.s("role").unwrap_or_default(), v.s("note").filter(|x| !x.is_empty())));
    }
    if members.iter().filter(|m| m.1 == "chair").count() > 1 {
        return Err(bad("Hội đồng chỉ có một Chủ tịch"));
    }
    let before: HashSet<i64> = svc.council(cid).await.iter().map(|m| vi(m, "user_id")).collect();
    let ids: Vec<i64> = members.iter().map(|m| m.0).collect();
    let mut tx = begin(&svc.db).await?;
    tx_exec(&mut tx, "DELETE FROM rc_council WHERE campaign_id = ?", &[P::I(cid)]).await?;
    for (uid, role, note) in &members {
        tx_exec(&mut tx, "INSERT INTO rc_council (campaign_id, user_id, role, note, created_at) VALUES (?, ?, ?, ?, ?)", &[P::I(cid), P::I(*uid), s(role.clone()), ps_(note.as_deref()), t()]).await?;
    }
    // Người không còn trong hội đồng thì không còn là người chấm theo lịch.
    let extra = if ids.is_empty() { String::new() } else { format!("AND user_id NOT IN ({})", placeholders(ids.len())) };
    let mut ps = vec![P::I(cid)];
    ps.extend(ids_p(&ids));
    tx_exec(&mut tx, &format!("DELETE FROM rc_schedule_graders WHERE schedule_id IN (SELECT id FROM rc_schedules WHERE campaign_id = ?) {extra}"), &ps).await?;
    commit(tx).await?;
    let added: Vec<i64> = ids.iter().copied().filter(|i| !before.contains(i)).collect();
    svc.notify(&added, "recruit.council", &format!("Bạn được phân công vào hội đồng tuyển dụng: {}", vs(&c, "title")), None, &format!("/recruit/campaigns/{cid}"), "rc_campaign", cid, u.id, false).await;
    svc.hist(Some(cid), None, u.id, "council", &format!("cập nhật hội đồng: {} thành viên", members.len())).await;
    svc.audit(u.id, "recruit.council", "rc_campaign", Some(cid), &format!("Cập nhật hội đồng tuyển dụng {}: {} thành viên", vs(&c, "title"), members.len())).await;
    emit(&st, "recruit.campaign.updated", "rc_campaign", cid, u.id);
    ok(json!({ "ok": true }))
}

// ── VÒNG VÀ TIÊU CHÍ ──
const ROUND: &[Field] = &[
    ("name", T::Str(300), true, "Tên vòng"), ("kind", T::Enum(ROUND_KINDS), true, "Nội dung"), ("scoring", T::Enum(SCORING), true, "Cách đánh giá"),
    ("max_score", T::Num(1.0, 1000.0), false, "Thang điểm"), ("pass_score", T::Num(0.0, 1000.0), false, "Điểm đạt"), ("is_final", T::Bool, false, ""), ("description", T::Str(3000), false, ""),
];
async fn has_results(svc: &RecruitService, rid: i64) -> bool {
    count(&svc.db, "SELECT COUNT(*) FROM (SELECT 1 FROM rc_round_results WHERE round_id = ? UNION ALL SELECT 1 FROM rc_scores WHERE round_id = ? AND status = 'submitted')", &[P::I(rid), P::I(rid)]).await > 0
}
async fn load_round(svc: &RecruitService, cid: i64, rid: i64) -> R<Value> {
    svc.round(rid).await.filter(|r| vi(r, "campaign_id") == cid).ok_or_else(|| not_found("Không tìm thấy vòng"))
}
pub(super) async fn add_round(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let mut d = validate(&b, ROUND, false)?;
    let seq = count(&svc.db, "SELECT COALESCE(MAX(seq),0) FROM rc_rounds WHERE campaign_id = ? AND deleted_at IS NULL", &[P::I(cid)]).await + 1;
    let name = d.s("name").unwrap_or_default();
    let is_final = d.i("is_final").unwrap_or(0);
    let max = d.f("max_score").unwrap_or(100.0);
    let pass = d.f("pass_score").unwrap_or(50.0);
    for (k, v) in [("max_score", P::R(max)), ("pass_score", P::R(pass)), ("is_final", P::I(is_final)), ("campaign_id", P::I(cid)), ("seq", P::I(seq)), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let mut tx = begin(&svc.db).await?;
    if is_final != 0 {
        tx_exec(&mut tx, "UPDATE rc_rounds SET is_final = 0 WHERE campaign_id = ?", &[P::I(cid)]).await?;
    }
    let rid = tx_insert(&mut tx, "rc_rounds", &d.0).await?;
    commit(tx).await?;
    svc.audit(u.id, "recruit.round", "rc_campaign", Some(cid), &format!("Thêm {name}")).await;
    ok(json!({ "id": rid }))
}
pub(super) async fn default_round_set(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (c, cid) = config_campaign(&svc, &u, &id).await?;
    let rs = svc.rounds(cid).await;
    for r in &rs {
        if has_results(&svc, vi(r, "id")).await {
            return Err(bad("Đã có kết quả chấm, không thay bộ vòng mặc định được"));
        }
    }
    let list = default_rounds(&vs(&c, "method"), &svc.cfg().await);
    let mut tx = begin(&svc.db).await?;
    for r in &rs {
        tx_update(&mut tx, "rc_rounds", vi(r, "id"), &[("deleted_at", t())]).await?;
    }
    insert_rounds(&mut tx, cid, &list).await?;
    tx_exec(&mut tx, "UPDATE rc_candidates SET round_seq = 1 WHERE campaign_id = ? AND round_seq > 2", &[P::I(cid)]).await?;
    commit(tx).await?;
    svc.audit(u.id, "recruit.round", "rc_campaign", Some(cid), "Áp dụng bộ vòng mặc định theo hình thức tuyển dụng").await;
    ok(json!({ "ok": true }))
}
pub(super) async fn update_round(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    let rid = vi(&rd, "id");
    let mut d = validate(&b, ROUND, true)?;
    if d.s("name").as_deref() == Some("") {
        return Err(bad("Tên vòng là bắt buộc"));
    }
    if d.s("scoring").is_some_and(|x| x != vs(&rd, "scoring")) && has_results(&svc, rid).await {
        return Err(bad("Vòng đã có kết quả, không đổi cách đánh giá được"));
    }
    d.set("updated_at", t());
    let mut tx = begin(&svc.db).await?;
    if d.i("is_final") == Some(1) {
        tx_exec(&mut tx, "UPDATE rc_rounds SET is_final = 0 WHERE campaign_id = ?", &[P::I(cid)]).await?;
    }
    tx_update(&mut tx, "rc_rounds", rid, &d.0).await?;
    commit(tx).await?;
    svc.audit(u.id, "recruit.round", "rc_campaign", Some(cid), &format!("Sửa {}", vs(&rd, "name"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_round(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    let (rid, seq) = (vi(&rd, "id"), vi(&rd, "seq"));
    if has_results(&svc, rid).await {
        return Err(bad("Vòng đã có kết quả chấm, không xóa được"));
    }
    if count(&svc.db, "SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND round_seq >= ? AND round_seq > 1", &[P::I(cid), P::I(seq)]).await > 0 {
        return Err(bad("Có ứng viên đang ở vòng này hoặc vòng sau, không xóa được"));
    }
    let rest: Vec<Value> = svc.rounds(cid).await.into_iter().filter(|x| vi(x, "id") != rid).collect();
    let mut tx = begin(&svc.db).await?;
    tx_update(&mut tx, "rc_rounds", rid, &[("deleted_at", t())]).await?;
    tx_exec(&mut tx, "UPDATE rc_schedules SET round_id = NULL WHERE round_id = ?", &[P::I(rid)]).await?;
    for (i, x) in rest.iter().enumerate() {
        tx_update(&mut tx, "rc_rounds", vi(x, "id"), &[("seq", P::I(i as i64 + 1))]).await?;
    }
    commit(tx).await?;
    svc.audit(u.id, "recruit.round", "rc_campaign", Some(cid), &format!("Xóa {}", vs(&rd, "name"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn set_criteria(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (_, cid) = config_campaign(&svc, &u, &id).await?;
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    if !vs(&rd, "locked_at").is_empty() {
        return Err(bad("Vòng đã chốt điểm, không sửa tiêu chí"));
    }
    let rid = vi(&rd, "id");
    let list = b["criteria"].as_array().ok_or_else(|| bad("Danh sách tiêu chí không hợp lệ"))?;
    if count(&svc.db, "SELECT COUNT(*) FROM rc_scores WHERE round_id = ? AND status = 'submitted'", &[P::I(rid)]).await > 0 {
        return Err(bad("Đã có phiếu chấm nộp theo tiêu chí hiện tại, không sửa tiêu chí được"));
    }
    let mut items = Vec::new();
    for x in list {
        items.push(validate(x, &[("id", T::Int(0, i64::MAX), false, ""), ("name", T::Str(300), true, "Tên tiêu chí"), ("max_score", T::Num(0.5, 1000.0), true, "Điểm tối đa"), ("description", T::Str(1000), false, "")], false)?);
    }
    let sum: f64 = items.iter().filter_map(|x| x.f("max_score")).sum();
    if !items.is_empty() && (sum - vf(&rd, "max_score")).abs() > 0.001 {
        return Err(bad(format!("Tổng điểm tối đa các tiêu chí ({}) phải bằng thang điểm của vòng ({})", num(sum), num(vf(&rd, "max_score")))));
    }
    let existing: Vec<i64> = svc.criteria(rid).await.iter().map(|x| vi(x, "id")).collect();
    let mut keep = HashSet::new();
    let mut tx = begin(&svc.db).await?;
    for (i, x) in items.iter().enumerate() {
        let cols = [("name", s(x.s("name").unwrap_or_default())), ("max_score", P::R(x.f("max_score").unwrap_or(0.0))), ("description", ps_(x.s("description").filter(|d| !d.is_empty()).as_deref())), ("sort_order", P::I(i as i64))];
        match x.i("id").filter(|i| existing.contains(i)) {
            Some(old) => {
                tx_update(&mut tx, "rc_criteria", old, &cols).await?;
                keep.insert(old);
            }
            None => {
                let mut c = cols.to_vec();
                c.extend([("round_id", P::I(rid)), ("created_at", t())]);
                tx_insert(&mut tx, "rc_criteria", &c).await?;
            }
        }
    }
    for old in existing.into_iter().filter(|i| !keep.contains(i)) {
        tx_update(&mut tx, "rc_criteria", old, &[("deleted_at", t())]).await?;
    }
    commit(tx).await?;
    svc.audit(u.id, "recruit.criteria", "rc_campaign", Some(cid), &format!("Cập nhật {} tiêu chí chấm {}", items.len(), vs(&rd, "name"))).await;
    ok(json!({ "ok": true }))
}

// ── ỨNG VIÊN ──
/// Trường hồ sơ trả cho người KHÔNG có `recruit.manage` (thành viên hội đồng): danh sách CHO PHÉP, dựng đối tượng mới
/// nên cột thêm sau vào `rc_candidates` không tự lọt. Chủ ý: GIỮ `birth_date`, `gender` (nhân thân cơ bản hội đồng cần
/// khi xét tuyển); BỎ thông tin liên hệ, ghi chú tự do (`note`, `reject_note`, `result_note`), `consent*`, `source` và
/// mọi khoá nội bộ (`created_by`, `rejected_by/at`, `hired_user_id`, `transferred_*`, `onboarding_id`, `anonymized_at`…).
/// Phải khớp `MEMBER_CAND_FIELDS` ở `server/modules/recruit/routes-campaign.js`.
const MEMBER_CAND_FIELDS: &[&str] = &[
    "id", "campaign_id", "cpos_id", "position_name", "full_name", "birth_date", "gender", "education_level", "major", "school",
    "priority_code", "priority_label", "priority_points", "round_seq", "status", "reject_reason", "rejected_round",
    "result", "rank_no", "final_score", "total_score",
];
/// Hồ sơ theo quyền: người quản lý nhận nguyên bản; người khác chỉ nhận các trường trong `MEMBER_CAND_FIELDS`.
fn candidate_for(full: Value, manage: bool) -> Value {
    if manage {
        return full;
    }
    Value::Object(MEMBER_CAND_FIELDS.iter().map(|k| ((*k).to_string(), full.get(*k).cloned().unwrap_or(Value::Null))).collect())
}
/// Mốc công bố điểm tổng hợp cho hội đồng: đợt đã xác định kết quả (`finalize` ghi `final_score`/`total_score`/`rank_no`
/// vào hồ sơ và khoá chấm phiếu — `SCORING_OPEN` chỉ gồm `open`, `in_progress`). Mở lại đợt (`finalized` → `in_progress`)
/// thì chấm phiếu mở lại nên điểm vòng lại được che.
const RESULTS_PUBLISHED: [&str; 3] = ["finalized", "announced", "closed"];
fn results_published(c: &Value) -> bool {
    RESULTS_PUBLISHED.contains(&vs(c, "status").as_str())
}
/// Kết quả vòng theo quyền. Người không được xem toàn bộ phiếu (`!all_sheets`, uỷ viên thường) phải chấm ĐỘC LẬP:
/// chỉ nhận `passed` + khoá ghép; `score` chỉ có sau mốc công bố; `sheets`, `note`, `decided_by`, `decided_at` luôn null.
fn round_result_for(r: Value, all_sheets: bool, published: bool) -> Value {
    if all_sheets {
        return r;
    }
    json!({
        "candidate_id": r["candidate_id"], "round_id": r["round_id"], "passed": r["passed"],
        "score": if published { r["score"].clone() } else { Value::Null },
        "sheets": null, "note": null, "decided_by": null, "decided_at": null,
    })
}
async fn candidate_view(svc: &RecruitService, x: &Value, a: &Access, prios: &[Value]) -> Value {
    let mut out = x.clone();
    out["position_name"] = json!(pos_label(svc, vo(x, "cpos_id")).await);
    out["reject_reason"] = match vo(x, "reject_reason_id") {
        Some(r) => one(&svc.db, "SELECT name FROM rc_reject_reasons WHERE id = ?", &[P::I(r)]).await.map_or(Value::Null, |r| r["name"].clone()),
        None => Value::Null,
    };
    let code = vs(x, "priority_code");
    out["priority_label"] = prios.iter().find(|p| vs(p, "code") == code).map_or(Value::Null, |p| p["label"].clone());
    candidate_for(out, a.manage_candidates)
}
pub(super) async fn list_candidates(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_cand(&a)?;
    let cid = P::I(vi(&c, "id"));
    let rows = all(&svc.db, "SELECT * FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY full_name, id", &[cid.clone()]).await;
    let results = all(&svc.db, "SELECT rr.* FROM rc_round_results rr JOIN rc_candidates x ON x.id = rr.candidate_id WHERE x.campaign_id = ?", &[cid.clone()]).await;
    let mine = all(&svc.db, "SELECT s.candidate_id, s.round_id, s.status, s.total FROM rc_scores s JOIN rc_candidates x ON x.id = s.candidate_id WHERE x.campaign_id = ? AND s.grader_id = ?", &[cid.clone(), P::I(u.id)]).await;
    let sheet_counts = all(&svc.db, "SELECT s.candidate_id, s.round_id, COUNT(*) AS n FROM rc_scores s JOIN rc_candidates x ON x.id = s.candidate_id WHERE x.campaign_id = ? AND s.status = 'submitted' GROUP BY s.candidate_id, s.round_id", &[cid.clone()]).await;
    let files = all(&svc.db, "SELECT entity_id, COUNT(*) AS n FROM files WHERE entity = 'rc_candidate' AND deleted_at IS NULL AND entity_id IN (SELECT id FROM rc_candidates WHERE campaign_id = ?) GROUP BY entity_id", &[cid]).await;
    let prios = svc.priorities().await;
    let published = results_published(&c);
    let mut items = Vec::new();
    for x in &rows {
        let id = vi(x, "id");
        let of = |l: &[Value]| l.iter().filter(|r| vi(r, "candidate_id") == id).cloned().collect::<Vec<_>>();
        let dups = if a.manage_candidates && vs(x, "anonymized_at").is_empty() { svc.duplicates_of(x).await.len() } else { 0 };
        let mut v = candidate_view(&svc, x, &a, &prios).await;
        v["results"] = json!(of(&results).into_iter().map(|r| round_result_for(r, a.all_sheets, published)).collect::<Vec<_>>());
        v["my_sheets"] = json!(of(&mine));
        // Số phiếu đã nộp: uỷ viên thường không nhận (cùng với điểm tổng hợp, đủ để suy ra điểm người khác).
        v["sheet_counts"] = json!(if a.all_sheets { of(&sheet_counts) } else { vec![] });
        v["file_count"] = json!(files.iter().find(|f| vi(f, "entity_id") == id).map_or(0, |f| vi(f, "n")));
        v["duplicates"] = json!(dups);
        items.push(v);
    }
    let rounds: Vec<Value> = svc.rounds(vi(&c, "id")).await.iter().map(|r| json!({ "id": r["id"], "seq": r["seq"], "name": r["name"], "scoring": r["scoring"], "max_score": r["max_score"], "pass_score": r["pass_score"], "is_final": r["is_final"] })).collect();
    ok(svc.masked(&u, vi(&c, "id"), json!({ "rounds": rounds, "positions": svc.positions_of(vi(&c, "id")).await, "items": items })).await)
}
const CAND: &[Field] = &[
    ("cpos_id", T::Int(1, i64::MAX), true, "Vị trí dự tuyển"), ("full_name", T::Str(120), true, "Họ và tên"), ("birth_date", T::Date, false, "Ngày sinh"),
    ("gender", T::OneOf(GENDERS), false, "Giới tính"), ("phone", T::Str(30), false, "Điện thoại"), ("email", T::Str(120), false, "Email"), ("address", T::Str(300), false, ""),
    ("education_level", T::Str(200), false, ""), ("major", T::Str(200), false, ""), ("school", T::Str(300), false, ""), ("priority_code", T::Str(20), false, ""),
    ("note", T::Str(3000), false, ""), ("consent", T::Bool, false, ""),
];
fn valid_birth(d: &str) -> bool {
    parse_date(d).is_some_and(|x| x.year() >= 1940) && d <= crate::meetings::today_str().as_str()
}
async fn check_cand(svc: &RecruitService, cid: i64, d: &mut Data) -> R<()> {
    for (_, v) in d.0.iter_mut() {
        if matches!(v, P::S(x) if x.is_empty()) {
            *v = P::N;
        }
    }
    if matches!(d.get("full_name"), Some(P::N)) {
        return Err(bad("Họ và tên là bắt buộc"));
    }
    if d.get("cpos_id").is_some() && count(&svc.db, "SELECT COUNT(*) FROM rc_campaign_positions WHERE id = ? AND campaign_id = ? AND deleted_at IS NULL", &[P::I(d.i("cpos_id").unwrap_or(0)), P::I(cid)]).await == 0 {
        return Err(bad("Vị trí dự tuyển không thuộc đợt này"));
    }
    if let Some(e) = d.s("email") {
        let e = e.to_lowercase();
        if !email_ok(&e) {
            return Err(bad("Email không hợp lệ"));
        }
        d.set("email", s(e));
    }
    if d.s("birth_date").is_some_and(|x| !valid_birth(&x)) {
        return Err(bad("Ngày sinh không hợp lệ"));
    }
    if let Some(code) = d.s("priority_code") {
        if !svc.priorities().await.iter().any(|p| vs(p, "code") == code) {
            return Err(bad("Đối tượng ưu tiên không hợp lệ"));
        }
    }
    Ok(())
}
async fn attach_files(svc: &RecruitService, uid: i64, ids: &[i64], cand: i64) -> R<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let mut ps = vec![P::I(cand), P::I(uid)];
    ps.extend(ids_p(ids));
    exec(&svc.db, &format!("UPDATE files SET entity = 'rc_candidate', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN ({})", placeholders(ids.len())), &ps).await.map(|_| ())
}
pub(super) async fn create_candidate(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    not_locked(&c)?;
    if vs(&c, "status") == "finalized" {
        return Err(bad("Đợt đã xác định kết quả, không thêm ứng viên"));
    }
    let cid = vi(&c, "id");
    let mut d = validate(&b, CAND, false)?;
    check_cand(&svc, cid, &mut d).await?;
    let text = |k: &str| d.s(k).unwrap_or_default();
    let dups = svc.find_duplicates(cid, &text("full_name"), &text("birth_date"), &text("phone"), &text("email"), 0).await;
    let force = !matches!(b.get("force"), None | Some(Value::Null) | Some(Value::Bool(false)));
    let same: Vec<String> = dups.iter().filter(|x| x["same_campaign"] == true).map(|x| {
        let why = x["reasons"].as_array().map(|r| r.iter().filter_map(|v| v.as_str()).collect::<Vec<_>>().join(", ")).unwrap_or_default();
        format!("{} ({why})", vs(x, "full_name"))
    }).collect();
    if !same.is_empty() && !force {
        return Err(conflict(&format!("Có thể trùng hồ sơ đã có trong đợt: {}", same.join("; "))));
    }
    let consent_at = if d.i("consent") == Some(1) { t() } else { P::N };
    for (k, v) in [("consent", P::I(d.i("consent").unwrap_or(0))), ("campaign_id", P::I(cid)), ("consent_at", consent_at), ("round_seq", P::I(1)), ("status", s("active")), ("source", s("manual")), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())] {
        d.set(k, v);
    }
    let new = insert(&svc.db, "rc_candidates", &d.0).await?;
    attach_files(&svc, u.id, &int_list(b.get("file_ids")), new).await?;
    svc.hist(Some(cid), Some(new), u.id, "create", "tiếp nhận hồ sơ dự tuyển").await;
    let code = vs(&c, "code");
    svc.audit(u.id, "recruit.candidate.create", "rc_candidate", Some(new), &format!("Tiếp nhận hồ sơ ứng viên #{new} (đợt {})", if code.is_empty() { cid.to_string() } else { code })).await;
    emit(&st, "recruit.candidate.created", "rc_candidate", new, u.id);
    ok(json!({ "id": new, "duplicates": dups }))
}

// ── NHẬP TỆP ──
const IMPORT_COLS: &[(&str, &str, &[&str])] = &[
    ("full_name", "Họ và tên", &["ho va ten", "ho ten", "ten ung vien"]), ("birth_date", "Ngày sinh", &["ngay sinh"]), ("gender", "Giới tính", &["gioi tinh"]),
    ("phone", "Điện thoại", &["dien thoai", "so dien thoai", "sdt"]), ("email", "Email", &["email", "thu dien tu"]), ("address", "Địa chỉ liên hệ", &["dia chi", "dia chi lien he"]),
    ("education_level", "Trình độ", &["trinh do", "trinh do chuyen mon"]), ("major", "Chuyên ngành", &["chuyen nganh"]), ("school", "Cơ sở đào tạo", &["co so dao tao", "truong", "truong dao tao"]),
    ("position", "Vị trí dự tuyển", &["vi tri du tuyen", "vi tri"]), ("priority", "Đối tượng ưu tiên", &["doi tuong uu tien", "uu tien"]),
    ("consent", "Đồng ý xử lý dữ liệu cá nhân", &["dong y xu ly du lieu ca nhan", "dong y"]), ("note", "Ghi chú", &["ghi chu"]),
];
/// Địa chỉ của ứng viên minh hoạ (người không có thật).
fn dia_chi_mau(dia_danh: &str) -> String {
    let thanh_pho = if dia_danh == platform_core::cau_hinh::DIA_DANH_MAC_DINH { ", TP.HCM" } else { "" };
    format!("Phường {dia_danh}{thanh_pho}")
}

pub(super) async fn import_template(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    let pos = svc.positions_of(vi(&c, "id")).await.first().map(|p| vs(p, "position_name")).unwrap_or_default();
    let codes = svc.priorities().await.iter().map(|p| format!("{} (+{})", vs(p, "code"), num(vf(p, "points")))).collect::<Vec<_>>().join(", ");
    let head: Vec<String> = IMPORT_COLS.iter().map(|(k, l, _)| if *k == "full_name" { format!("{l} (*)") } else { l.to_string() }).collect();
    let head: Vec<&str> = head.iter().map(String::as_str).collect();
    // Dòng minh họa dùng dữ liệu rõ ràng là mẫu (không phải người thật).
    let dia_chi = dia_chi_mau(&platform_core::cau_hinh::dia_danh(&svc.db, None).await);
    let row = ["Nguyễn Văn A", "15/08/1998", "Nam", "0901234567", "nguyenvana@example.com", dia_chi.as_str(), "Đại học", "Kỹ thuật xây dựng", "Trường Đại học Kiến trúc TP.HCM"];
    let mut row: Vec<String> = row.iter().map(|x| x.to_string()).collect();
    row.extend([pos, String::new(), "Có".into(), format!("Mã đối tượng ưu tiên: {codes}")]);
    Ok(csv_response("mau-nhap-ung-vien.csv", &head, vec![row]))
}
fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let text = text.trim_start_matches('\u{feff}');
    let first = text.lines().next().unwrap_or("");
    let delim = if first.matches(';').count() > first.matches(',').count() { ';' } else { ',' };
    let (mut rows, mut row, mut cur, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut chars = text.chars().peekable();
    let push_row = |rows: &mut Vec<Vec<String>>, row: &mut Vec<String>| {
        if row.iter().any(|x: &String| !x.trim().is_empty()) {
            rows.push(std::mem::take(row));
        }
        row.clear();
    };
    while let Some(ch) = chars.next() {
        if quoted {
            if ch != '"' {
                cur.push(ch);
            } else if chars.peek() == Some(&'"') {
                cur.push('"');
                chars.next();
            } else {
                quoted = false;
            }
        } else if ch == '"' {
            quoted = true;
        } else if ch == delim {
            row.push(std::mem::take(&mut cur));
        } else if ch == '\n' || ch == '\r' {
            if ch == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            row.push(std::mem::take(&mut cur));
            push_row(&mut rows, &mut row);
        } else {
            cur.push(ch);
        }
    }
    row.push(cur);
    push_row(&mut rows, &mut row);
    rows
}
/// `Ok(None)` = để trống; `Err` = không đọc được.
fn parse_date_loose(v: &str) -> Result<Option<String>, ()> {
    let v = v.trim();
    if v.is_empty() {
        return Ok(None);
    }
    if let Ok(n) = v.parse::<f64>() {
        if n > 1000.0 && n < 100000.0 {
            let base = parse_date("1899-12-30").ok_or(())?;
            let d = base + time::Duration::days(n as i64);
            return Ok(Some(format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())));
        }
    }
    let head = v.split([' ', 'T']).next().unwrap_or("");
    let parts: Vec<&str> = head.split(['/', '.', '-']).collect();
    let n: Vec<u32> = parts.iter().filter_map(|x| x.parse().ok()).collect();
    if n.len() != 3 || parts.len() != 3 {
        return Err(());
    }
    let (y, m, d) = if parts[0].len() == 4 { (n[0], n[1], n[2]) } else if parts[2].len() == 4 { (n[2], n[1], n[0]) } else { return Err(()) };
    Ok(Some(format!("{y:04}-{m:02}-{d:02}")))
}
struct ImportRow {
    line: usize,
    data: Data,
    errors: Vec<String>,
    dups: Vec<Value>,
}
async fn parse_import(svc: &RecruitService, cid: i64, table: &[Vec<String>]) -> R<(Vec<ImportRow>, Vec<String>)> {
    if table.is_empty() {
        return Err(bad("Tệp không có dữ liệu"));
    }
    let norm = |x: &str| unaccent(x).replace(['*', '(', ')'], "").split_whitespace().collect::<Vec<_>>().join(" ");
    let map: Vec<Option<&str>> = table[0].iter().map(|head| {
        let head = norm(head);
        IMPORT_COLS.iter().find(|(_, l, al)| unaccent(l) == head || al.contains(&head.as_str())).map(|c| c.0)
    }).collect();
    if !map.contains(&Some("full_name")) {
        return Err(bad("Thiếu cột “Họ và tên” (xem tệp mẫu)"));
    }
    let positions = svc.positions_of(cid).await;
    let prios = svc.priorities().await;
    let codes = prios.iter().map(|p| vs(p, "code")).collect::<Vec<_>>().join(", ");
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for (i, cells) in table.iter().enumerate().skip(1) {
        let raw: HashMap<&str, String> = map.iter().enumerate().filter_map(|(j, k)| k.map(|k| (k, cells.get(j).map(|x| x.trim().to_string()).unwrap_or_default()))).collect();
        if raw.values().all(String::is_empty) {
            continue;
        }
        let get = |k: &str| raw.get(k).cloned().unwrap_or_default();
        let cut = |x: String, n: usize| x.chars().take(n).collect::<String>();
        let mut d = Data(vec![("campaign_id", P::I(cid))]);
        let mut errors = Vec::new();
        let name = cut(get("full_name").split_whitespace().collect::<Vec<_>>().join(" "), 120);
        if name.is_empty() {
            errors.push("thiếu họ và tên".to_string());
        }
        d.set("full_name", s(name.clone()));
        let birth = get("birth_date");
        let mut birth_ymd = String::new();
        match parse_date_loose(&birth) {
            Ok(Some(x)) if valid_birth(&x) => {
                birth_ymd = x.clone();
                d.set("birth_date", s(x));
            }
            Ok(None) => {}
            _ => errors.push(format!("ngày sinh không hợp lệ \"{birth}\"")),
        }
        let gender = get("gender");
        if !gender.is_empty() {
            let g = unaccent(&gender);
            if g.starts_with("nu") {
                d.set("gender", s("Nữ"));
            } else if g.starts_with("nam") {
                d.set("gender", s("Nam"));
            } else {
                errors.push(format!("giới tính không hợp lệ \"{gender}\""));
            }
        }
        let email = get("email");
        let mut mail = String::new();
        if !email.is_empty() {
            if email_ok(&email) {
                mail = cut(email.to_lowercase(), 120);
                d.set("email", s(mail.clone()));
            } else {
                errors.push(format!("email không hợp lệ \"{email}\""));
            }
        }
        let phone = cut(get("phone"), 30);
        if !phone.is_empty() {
            d.set("phone", s(phone.clone()));
        }
        for (k, n) in [("address", 300), ("education_level", 300), ("major", 300), ("school", 300), ("note", 2000)] {
            let x = cut(get(k), n);
            if !x.is_empty() {
                d.set(k, s(x));
            }
        }
        let position = get("position");
        if !position.is_empty() {
            match positions.iter().find(|p| unaccent(&vs(p, "position_name")) == unaccent(&position)) {
                Some(p) => d.set("cpos_id", P::I(vi(p, "id"))),
                None => errors.push(format!("không có vị trí \"{position}\" trong đợt")),
            }
        } else if positions.len() == 1 {
            d.set("cpos_id", P::I(vi(&positions[0], "id")));
        } else {
            errors.push("thiếu vị trí dự tuyển".to_string());
        }
        let prio = get("priority");
        if !prio.is_empty() {
            match prios.iter().find(|p| vs(p, "code").to_lowercase() == prio.to_lowercase() || unaccent(&vs(p, "label")).starts_with(&unaccent(&prio))) {
                Some(p) => d.set("priority_code", s(vs(p, "code"))),
                None => errors.push(format!("không xác định được đối tượng ưu tiên \"{prio}\" (dùng mã {codes})")),
            }
        }
        d.set("consent", P::I(["co", "x", "1", "dong y", "yes"].contains(&unaccent(&get("consent")).as_str()) as i64));
        if !seen.insert(format!("{}|{birth_ymd}|{mail}", unaccent(&name))) {
            errors.push("trùng dòng khác trong tệp".to_string());
        }
        let dups = if name.is_empty() { vec![] } else { svc.find_duplicates(cid, &name, &birth_ymd, &phone, &mail, 0).await };
        out.push(ImportRow { line: i + 1, data: d, errors, dups });
    }
    let unknown = table[0].iter().enumerate().filter(|(j, x)| !x.trim().is_empty() && map[*j].is_none()).map(|(_, x)| x.clone()).collect();
    Ok((out, unknown))
}
/// Nhận cả `.csv` và `.xlsx`, đều xử lý tại đây (02/01/2027: thôi chuyển `.xlsx` sang Node — bộ đọc
/// Excel đã có sẵn ở `docgen::read_xlsx_dated`, dùng bản đọc giữ NGÀY vì phiếu ứng viên có cột ngày
/// sinh; để Excel lọt xuống Node thì ngày trả về là số sê-ri của Excel, không phải ngày tháng).
pub(super) async fn import(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, req: Request) -> Out {
    guard_csrf(req.headers())?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    not_locked(&c)?;
    if vs(&c, "status") == "finalized" {
        return Err(bad("Đợt đã xác định kết quả, không nhập thêm ứng viên"));
    }
    let (_parts, body) = req.into_parts();
    let bytes = axum::body::to_bytes(body, 6 * 1024 * 1024).await.map_err(|_| bad("Tệp quá lớn (tối đa 3 MB)"))?;
    let b: Value = serde_json::from_slice(&bytes).map_err(|_| bad("Dữ liệu tệp không hợp lệ"))?;
    let name = b["filename"].as_str().unwrap_or("").to_lowercase();
    let la_excel = name.ends_with(".xlsx");
    if !la_excel && !name.ends_with(".csv") && !name.ends_with(".txt") {
        return Err(bad("Chỉ nhận tệp Excel .xlsx hoặc .csv"));
    }
    let buf = base64::engine::general_purpose::STANDARD.decode(b["data"].as_str().unwrap_or("").trim()).map_err(|_| bad("Dữ liệu tệp không hợp lệ"))?;
    if buf.is_empty() {
        return Err(bad("Tệp trống"));
    }
    if buf.len() > 3 * 1024 * 1024 {
        return Err(bad("Tệp quá lớn (tối đa 3 MB)"));
    }
    let table = if la_excel {
        // Tệp Excel hỏng hay khóa bằng mật khẩu thì báo rõ, đừng để người dùng thấy lỗi 500.
        crate::docgen::read_xlsx_dated(&buf).map_err(|_| bad("Không đọc được tệp Excel. Hãy lưu lại dạng .xlsx (không đặt mật khẩu) rồi thử lại."))?
    } else {
        parse_csv(&String::from_utf8_lossy(&buf))
    };
    if table.len() > 2001 {
        return Err(bad("Mỗi lần nhập tối đa 2.000 dòng"));
    }
    let cid = vi(&c, "id");
    let (rows, unknown) = parse_import(&svc, cid, &table).await?;
    let skip_dup = b["skip_duplicates"] != Value::Bool(false);
    let skip = |r: &ImportRow| !r.errors.is_empty() || (skip_dup && r.dups.iter().any(|d| d["same_campaign"] == true));
    let mut summary = json!({
        "total": rows.len(), "valid": rows.iter().filter(|r| r.errors.is_empty()).count(), "errors": rows.iter().filter(|r| !r.errors.is_empty()).count(),
        "duplicates": rows.iter().filter(|r| !r.dups.is_empty()).count(), "unknown_headers": unknown,
    });
    if b["dry_run"] == Value::Bool(true) {
        let mut out = Vec::new();
        for r in &rows {
            let dups: Vec<Value> = r.dups.iter().map(|d| json!({ "campaign_title": d["campaign_title"], "full_name": d["full_name"], "same_campaign": d["same_campaign"], "reasons": d["reasons"] })).collect();
            out.push(json!({ "line": r.line, "full_name": r.data.s("full_name"), "position": pos_label(&svc, r.data.i("cpos_id")).await, "errors": r.errors, "duplicates": dups, "skip": skip(r) }));
        }
        summary["rows"] = json!(out);
        return ok(summary);
    }
    let mut ids = Vec::new();
    let mut tx = begin(&svc.db).await?;
    for r in rows.iter().filter(|r| !skip(r)) {
        let mut cols = r.data.0.clone();
        let consent_at = if r.data.i("consent") == Some(1) { t() } else { P::N };
        cols.extend([("consent_at", consent_at), ("round_seq", P::I(1)), ("status", s("active")), ("source", s("import")), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
        ids.push(tx_insert(&mut tx, "rc_candidates", &cols).await?);
    }
    commit(tx).await?;
    for id in &ids {
        svc.hist(Some(cid), Some(*id), u.id, "import", "nhập hồ sơ từ tệp").await;
    }
    let code = vs(&c, "code");
    svc.audit(u.id, "recruit.candidate.import", "rc_campaign", Some(cid), &format!("Nhập {} hồ sơ ứng viên từ tệp (đợt {})", ids.len(), if code.is_empty() { cid.to_string() } else { code })).await;
    if !ids.is_empty() {
        emit(&st, "recruit.campaign.updated", "rc_campaign", cid, u.id);
    }
    summary["imported"] = json!(ids.len());
    summary["skipped"] = json!(rows.len() - ids.len());
    ok(summary)
}

pub(super) async fn get_candidate(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    let id = vi(&x, "id");
    let mut ps = vec![P::I(id)];
    let mine = if a.all_sheets {
        ""
    } else {
        ps.push(P::I(u.id));
        "AND s.grader_id = ?"
    };
    let mut sheets = all(&svc.db, &format!("SELECT s.*, u.full_name AS grader_name FROM rc_scores s LEFT JOIN users u ON u.id = s.grader_id WHERE s.candidate_id = ? {mine} ORDER BY s.round_id, u.full_name"), &ps).await;
    for sh in &mut sheets {
        sh["items"] = serde_json::from_str(&vs(sh, "items")).unwrap_or(json!({}));
    }
    let published = results_published(&c);
    let mut rounds = svc.rounds(vi(&c, "id")).await;
    for r in &mut rounds {
        let rid = vi(r, "id");
        r["criteria"] = if vs(r, "scoring") == "sheet" { json!(svc.criteria(rid).await) } else { json!([]) };
        r["result"] = json!(svc.result_of(id, rid).await.map(|res| round_result_for(res, a.all_sheets, published)));
    }
    let prios = svc.priorities().await;
    let mut out = candidate_view(&svc, &x, &a, &prios).await;
    out["campaign"] = json!({ "id": c["id"], "title": c["title"], "code": c["code"], "status": c["status"], "method": c["method"] });
    out["access"] = a.json();
    out["rounds"] = json!(rounds);
    out["sheets"] = json!(sheets);
    out["duplicates"] = json!(if a.manage_candidates && vs(&x, "anonymized_at").is_empty() { svc.duplicates_of(&x).await } else { vec![] });
    // Lịch sử: người không quản lý chỉ nhận các cột hiển thị; uỷ viên thường không thấy dòng "nhập kết quả vòng"
    // (nội dung có điểm) trước mốc công bố.
    let hist_cols = if a.manage_candidates { "h.*" } else { "h.id, h.created_at, h.action, h.text" };
    let hist_hide = if !a.all_sheets && !published { "AND h.action <> 'result'" } else { "" };
    out["history"] = json!(all(&svc.db, &format!("SELECT {hist_cols}, u.full_name AS user_name FROM rc_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.candidate_id = ? {hist_hide} ORDER BY h.id DESC LIMIT 100"), &[P::I(id)]).await);
    out["hired_user"] = match vo(&x, "hired_user_id").filter(|_| a.manage_candidates) {
        Some(h) => json!(one(&svc.db, "SELECT id, username, full_name FROM users WHERE id = ?", &[P::I(h)]).await),
        None => Value::Null,
    };
    ok(svc.masked(&u, vi(&c, "id"), out).await)
}
pub(super) async fn update_candidate(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    not_locked(&c)?;
    if !vs(&x, "anonymized_at").is_empty() {
        return Err(bad("Hồ sơ đã ẩn danh"));
    }
    let (id, cid) = (vi(&x, "id"), vi(&c, "id"));
    let mut d = validate(&b, CAND, true)?;
    check_cand(&svc, cid, &mut d).await?;
    if matches!(d.get("cpos_id"), Some(P::N)) {
        return Err(bad("Vị trí dự tuyển là bắt buộc"));
    }
    if d.i("consent") == Some(1) && vi(&x, "consent") == 0 {
        d.set("consent_at", t());
    }
    if d.get("priority_code").is_some() && vs(&c, "status") == "finalized" {
        return Err(bad("Đợt đã xác định kết quả; mở lại đợt trước khi đổi đối tượng ưu tiên"));
    }
    let fields = d.0.iter().map(|(k, _)| *k).collect::<Vec<_>>().join(", ");
    d.set("updated_at", t());
    update(&svc.db, "rc_candidates", id, &d.0).await?;
    attach_files(&svc, u.id, &int_list(b.get("file_ids")), id).await?;
    svc.hist(Some(cid), Some(id), u.id, "update", "cập nhật hồ sơ").await;
    svc.audit(u.id, "recruit.candidate.update", "rc_candidate", Some(id), &format!("Cập nhật hồ sơ ứng viên #{id} (trường: {fields})")).await;
    emit(&st, "recruit.candidate.updated", "rc_candidate", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_candidate(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    not_locked(&c)?;
    if vs(&c, "status") == "finalized" {
        return Err(bad("Đợt đã xác định kết quả, không xóa hồ sơ được"));
    }
    let id = vi(&x, "id");
    update(&svc.db, "rc_candidates", id, &[("deleted_at", t())]).await?;
    svc.hist(vo(&c, "id"), Some(id), u.id, "delete", "xóa hồ sơ (nhập nhầm)").await;
    svc.audit(u.id, "recruit.candidate.delete", "rc_candidate", Some(id), &format!("Xóa hồ sơ ứng viên #{id}")).await;
    emit(&st, "recruit.candidate.deleted", "rc_candidate", id, u.id);
    ok(json!({ "ok": true }))
}
async fn stage_candidate(svc: &RecruitService, u: &User, id: &str) -> R<(Value, i64, i64)> {
    let (x, c, a) = load_candidate(svc, u, id).await?;
    need_manage_cand(&a)?;
    stage_open(&c)?;
    let (id, cid) = (vi(&x, "id"), vi(&c, "id"));
    Ok((x, id, cid))
}
pub(super) async fn move_candidate(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, id, cid) = stage_candidate(&svc, &u, &id).await?;
    let d = validate(&b, &[("round_seq", T::Int(1, i64::MAX), true, "Vòng")], false)?;
    let seq = d.i("round_seq").unwrap_or(1);
    let rd = svc.rounds(cid).await.into_iter().find(|r| vi(r, "seq") == seq).ok_or_else(|| bad("Vòng không tồn tại"))?;
    if vs(&x, "status") != "active" {
        return Err(bad("Ứng viên đã bị loại; khôi phục trước khi chuyển vòng"));
    }
    update(&svc.db, "rc_candidates", id, &[("round_seq", P::I(seq)), ("updated_at", t())]).await?;
    svc.hist(Some(cid), Some(id), u.id, "move", &format!("chuyển sang {}", vs(&rd, "name"))).await;
    svc.audit(u.id, "recruit.candidate.move", "rc_candidate", Some(id), &format!("Chuyển ứng viên #{id} sang {}", vs(&rd, "name"))).await;
    emit(&st, "recruit.candidate.updated", "rc_candidate", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn reject_candidate(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, id, cid) = stage_candidate(&svc, &u, &id).await?;
    let d = validate(&b, &[("reason_id", T::Int(1, i64::MAX), true, "Lý do loại"), ("note", T::Str(2000), false, "")], false)?;
    let reason = one(&svc.db, "SELECT * FROM rc_reject_reasons WHERE id = ? AND deleted_at IS NULL", &[P::I(d.i("reason_id").unwrap_or(0))]).await.ok_or_else(|| bad("Lý do loại không có trong danh mục"))?;
    if vs(&x, "status") == "rejected" {
        return Err(bad("Ứng viên đã bị loại"));
    }
    update(&svc.db, "rc_candidates", id, &[("status", s("rejected")), ("reject_reason_id", P::I(vi(&reason, "id"))), ("reject_note", ps_(d.s("note").filter(|n| !n.is_empty()).as_deref())), ("rejected_round", P::I(vi(&x, "round_seq"))), ("rejected_at", t()), ("rejected_by", P::I(u.id)), ("updated_at", t())]).await?;
    svc.hist(Some(cid), Some(id), u.id, "reject", &format!("loại hồ sơ: {}", vs(&reason, "name"))).await;
    svc.audit(u.id, "recruit.candidate.reject", "rc_candidate", Some(id), &format!("Loại ứng viên #{id}: {}", vs(&reason, "name"))).await;
    emit(&st, "recruit.candidate.updated", "rc_candidate", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn restore_candidate(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let (x, id, cid) = stage_candidate(&svc, &u, &id).await?;
    if vs(&x, "status") != "rejected" {
        return Err(bad("Ứng viên không ở trạng thái bị loại"));
    }
    let seq = vo(&body_or_empty(body), "round_seq").filter(|n| *n != 0).or_else(|| vo(&x, "rejected_round")).unwrap_or_else(|| vi(&x, "round_seq"));
    if !svc.rounds(cid).await.iter().any(|r| vi(r, "seq") == seq) {
        return Err(bad("Vòng không tồn tại"));
    }
    update(&svc.db, "rc_candidates", id, &[("status", s("active")), ("round_seq", P::I(seq)), ("reject_reason_id", P::N), ("reject_note", P::N), ("rejected_round", P::N), ("rejected_at", P::N), ("rejected_by", P::N), ("updated_at", t())]).await?;
    svc.hist(Some(cid), Some(id), u.id, "restore", "khôi phục hồ sơ").await;
    svc.audit(u.id, "recruit.candidate.restore", "rc_candidate", Some(id), &format!("Khôi phục ứng viên #{id}")).await;
    emit(&st, "recruit.candidate.updated", "rc_candidate", id, u.id);
    ok(json!({ "ok": true }))
}

// ── KẾT QUẢ VÒNG, PHIẾU CHẤM ──
pub(super) async fn round_result(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    stage_open(&c)?;
    need_secretary(&a, "nhập kết quả vòng")?;
    let (id, cid) = (vi(&x, "id"), vi(&c, "id"));
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    let scoring = vs(&rd, "scoring");
    if scoring == "sheet" {
        return Err(bad("Vòng này chấm bằng phiếu của hội đồng; dùng “Tổng hợp điểm”"));
    }
    if vs(&x, "status") != "active" || vi(&x, "round_seq") < vi(&rd, "seq") {
        return Err(bad("Ứng viên chưa đến vòng này"));
    }
    let max = vf(&rd, "max_score");
    let d = validate(&b, &[("score", T::Num(0.0, max), false, "Điểm"), ("passed", T::Bool, false, ""), ("note", T::Str(1000), false, "")], false)?;
    let direct = scoring == "direct";
    let (score, passed) = if direct {
        let sc = d.f("score").ok_or_else(|| bad("Nhập điểm"))?;
        (sc, (sc >= vf(&rd, "pass_score")) as i64)
    } else {
        let p = d.i("passed").ok_or_else(|| bad("Chọn đạt hoặc không đạt"))?;
        (if p != 0 { max } else { 0.0 }, p)
    };
    exec(&svc.db, "INSERT INTO rc_round_results (candidate_id, round_id, score, passed, note, decided_by, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(candidate_id, round_id) DO UPDATE SET score = excluded.score, passed = excluded.passed, note = excluded.note, decided_by = excluded.decided_by, decided_at = excluded.decided_at",
        &[P::I(id), P::I(vi(&rd, "id")), P::R(score), P::I(passed), ps_(d.s("note").filter(|n| !n.is_empty()).as_deref()), P::I(u.id), t()]).await?;
    let shown = if direct { format!("{} điểm, ", num(score)) } else { String::new() };
    svc.hist(Some(cid), Some(id), u.id, "result", &format!("{}: {shown}{}", vs(&rd, "name"), if passed != 0 { "đạt" } else { "không đạt" })).await;
    svc.audit(u.id, "recruit.round.result", "rc_candidate", Some(id), &format!("Nhập kết quả {} cho ứng viên #{id}", vs(&rd, "name"))).await;
    ok(json!({ "ok": true, "passed": passed }))
}
async fn my_sheet(svc: &RecruitService, cand: i64, rid: i64, grader: i64) -> Option<Value> {
    one(&svc.db, "SELECT * FROM rc_scores WHERE candidate_id = ? AND round_id = ? AND grader_id = ?", &[P::I(cand), P::I(rid), P::I(grader)]).await
}
pub(super) async fn get_sheet(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids) -> Out {
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    let rd = load_round(&svc, vi(&c, "id"), pid(&r)?).await?;
    if vs(&rd, "scoring") != "sheet" {
        return Err(bad("Vòng này không chấm bằng phiếu"));
    }
    let sheet = my_sheet(&svc, vi(&x, "id"), vi(&rd, "id"), u.id).await;
    let can = a.score && vs(&rd, "locked_at").is_empty() && SCORING_OPEN.contains(&vs(&c, "status").as_str()) && vs(&x, "status") == "active" && vi(&x, "round_seq") >= vi(&rd, "seq") && sheet.as_ref().is_none_or(|s| vs(s, "status") != "submitted");
    let sheet = sheet.map(|mut sh| {
        sh["items"] = serde_json::from_str(&vs(&sh, "items")).unwrap_or(json!({}));
        sh
    });
    ok(svc.masked(&u, vi(&c, "id"), json!({
        "candidate": { "id": x["id"], "full_name": x["full_name"], "position_name": pos_label(&svc, vo(&x, "cpos_id")).await, "round_seq": x["round_seq"], "status": x["status"] },
        "criteria": svc.criteria(vi(&rd, "id")).await, "round": rd, "sheet": sheet, "can_score": can,
    })).await)
}
pub(super) async fn put_sheet(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    if !a.score {
        return Err(forbidden("Chỉ thành viên hội đồng của đợt được chấm điểm"));
    }
    if !SCORING_OPEN.contains(&vs(&c, "status").as_str()) {
        return Err(bad("Đợt tuyển dụng không ở giai đoạn chấm điểm"));
    }
    let (id, cid) = (vi(&x, "id"), vi(&c, "id"));
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    let rid = vi(&rd, "id");
    if vs(&rd, "scoring") != "sheet" {
        return Err(bad("Vòng này không chấm bằng phiếu"));
    }
    if !vs(&rd, "locked_at").is_empty() {
        return Err(bad("Vòng đã chốt điểm, không chấm hoặc sửa phiếu được nữa"));
    }
    if vs(&x, "status") != "active" || vi(&x, "round_seq") < vi(&rd, "seq") {
        return Err(bad("Ứng viên không ở vòng này"));
    }
    let crit = svc.criteria(rid).await;
    if crit.is_empty() {
        return Err(bad("Vòng chưa có tiêu chí chấm"));
    }
    let cur = my_sheet(&svc, id, rid, u.id).await;
    if cur.as_ref().is_some_and(|s| vs(s, "status") == "submitted") {
        return Err(bad("Phiếu chấm đã nộp; đề nghị thư ký hội đồng trả lại nếu cần sửa"));
    }
    let mut items = Map::new();
    let mut total = 0.0;
    for cr in &crit {
        let key = vi(cr, "id").to_string();
        let raw = &b["items"][&key];
        if raw.is_null() || raw == "" {
            continue;
        }
        let max = vf(cr, "max_score");
        let v = raw.as_f64().or_else(|| raw.as_str().and_then(|s| s.trim().parse().ok())).filter(|v: &f64| v.is_finite() && *v >= 0.0 && *v <= max)
            .ok_or_else(|| bad(format!("Điểm tiêu chí “{}” phải từ 0 đến {}", vs(cr, "name"), num(max))))?;
        let v = round2(v);
        total += v;
        items.insert(key, json!(v));
    }
    let submit = !matches!(b.get("submit"), None | Some(Value::Null) | Some(Value::Bool(false)));
    if submit && items.len() < crit.len() {
        return Err(bad("Chấm đủ tất cả tiêu chí trước khi nộp phiếu"));
    }
    let total = round2(total);
    let comment = b["comment"].as_str().filter(|x| !x.is_empty()).map(|x| x.chars().take(2000).collect::<String>());
    let status = if submit { "submitted" } else { "draft" };
    exec(&svc.db, "INSERT INTO rc_scores (candidate_id, round_id, grader_id, items, total, comment, status, submitted_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(candidate_id, round_id, grader_id) DO UPDATE SET items = excluded.items, total = excluded.total, comment = excluded.comment, status = excluded.status, submitted_at = excluded.submitted_at, updated_at = excluded.updated_at WHERE rc_scores.status <> 'submitted'",
        &[P::I(id), P::I(rid), P::I(u.id), s(Value::Object(items).to_string()), P::R(total), ps_(comment.as_deref()), s(status), if submit { t() } else { P::N }, t(), t()]).await?;
    if submit {
        svc.hist(Some(cid), Some(id), u.id, "score", &format!("nộp phiếu chấm {}", vs(&rd, "name"))).await;
        svc.audit(u.id, "recruit.score.submit", "rc_candidate", Some(id), &format!("Nộp phiếu chấm {} cho ứng viên #{id}", vs(&rd, "name"))).await;
    }
    ok(json!({ "ok": true, "total": total, "status": status }))
}
pub(super) async fn reopen_score(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let sh = one(&svc.db, "SELECT * FROM rc_scores WHERE id = ?", &[P::I(pid(&id)?)]).await.ok_or_else(|| not_found("Không tìm thấy phiếu chấm"))?;
    let (x, c, a) = candidate_by(&svc, &u, vi(&sh, "candidate_id")).await?;
    need_secretary(&a, "trả lại phiếu chấm")?;
    if !SCORING_OPEN.contains(&vs(&c, "status").as_str()) {
        return Err(bad("Đợt tuyển dụng không ở giai đoạn chấm điểm"));
    }
    let (cid, cand) = (vi(&c, "id"), vi(&x, "id"));
    if count(&svc.db, "SELECT 1 FROM rc_rounds WHERE id = ? AND locked_at IS NOT NULL", &[P::I(vi(&sh, "round_id"))]).await > 0 {
        return Err(bad("Vòng đã chốt điểm, không trả lại phiếu được"));
    }
    update(&svc.db, "rc_scores", vi(&sh, "id"), &[("status", s("draft")), ("submitted_at", P::N), ("updated_at", t())]).await?;
    svc.notify(&[vi(&sh, "grader_id")], "recruit.score", &format!("Phiếu chấm được trả lại để chấm lại, đợt {}", vs(&c, "title")), None, "/recruit/scoring", "rc_campaign", cid, u.id, false).await;
    svc.hist(Some(cid), Some(cand), u.id, "reopen", "trả lại phiếu chấm để sửa").await;
    svc.audit(u.id, "recruit.score.reopen", "rc_candidate", Some(cand), &format!("Trả lại phiếu chấm #{}", vi(&sh, "id"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn round_scores(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids) -> Out {
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    let cid = vi(&c, "id");
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    // Đã chốt vòng thì xếp hạng công bố cho cả hội đồng.
    if !(a.all_sheets || (a.score && !vs(&rd, "locked_at").is_empty())) {
        return Err(forbidden("Chỉ Chủ tịch, Phó Chủ tịch, thư ký hội đồng và người quản lý tuyển dụng xem bảng tổng hợp phiếu chấm khi vòng chưa chốt"));
    }
    let (rid, seq) = (vi(&rd, "id"), vi(&rd, "seq"));
    let cands = all(&svc.db, "SELECT id, full_name, cpos_id, status, round_seq FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND round_seq >= ? AND (status = 'active' OR rejected_round >= ?) ORDER BY full_name", &[P::I(cid), P::I(seq), P::I(seq)]).await;
    let sheets = all(&svc.db, "SELECT s.id, s.candidate_id, s.grader_id, s.total, s.status, s.submitted_at, u.full_name AS grader_name FROM rc_scores s LEFT JOIN users u ON u.id = s.grader_id WHERE s.round_id = ? ORDER BY u.full_name", &[P::I(rid)]).await;
    let mut graders: Vec<Value> = Vec::new();
    for s in &sheets {
        if !graders.iter().any(|g| g["id"] == s["grader_id"]) {
            graders.push(json!({ "id": s["grader_id"], "full_name": s["grader_name"] }));
        }
    }
    let mut rows = Vec::new();
    for mut x in cands {
        let id = vi(&x, "id");
        x["position_name"] = json!(pos_label(&svc, vo(&x, "cpos_id")).await);
        x["sheets"] = json!(sheets.iter().filter(|s| vi(s, "candidate_id") == id).collect::<Vec<_>>());
        x["result"] = json!(svc.result_of(id, rid).await);
        rows.push(x);
    }
    ok(svc.masked(&u, cid, json!({ "round": rd, "graders": graders, "rows": rows })).await)
}
/// Chủ tịch hoặc thư ký chốt điểm một vòng chấm phiếu: khóa phiếu, mở xếp hạng cho hội đồng, bỏ ẩn danh.
pub(super) async fn lock_round(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    if !(a.secretary || a.role.as_deref() == Some("chair")) {
        return Err(forbidden("Chỉ Chủ tịch, thư ký hội đồng hoặc người quản lý tuyển dụng được chốt vòng"));
    }
    stage_open(&c)?;
    let cid = vi(&c, "id");
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    let rid = vi(&rd, "id");
    if vs(&rd, "scoring") != "sheet" {
        return Err(bad("Vòng này không chấm bằng phiếu"));
    }
    if count(&svc.db, "SELECT 1 FROM rc_scores WHERE round_id = ? AND status = 'submitted'", &[P::I(rid)]).await == 0 {
        return Err(bad("Chưa có phiếu chấm nào được nộp"));
    }
    if count(&svc.db, "SELECT 1 FROM rc_scores WHERE round_id = ? AND status = 'draft'", &[P::I(rid)]).await > 0 {
        return Err(bad("Còn phiếu đang chấm dở; người chấm cần nộp trước khi chốt"));
    }
    if exec(&svc.db, "UPDATE rc_rounds SET locked_at = ?, locked_by = ? WHERE id = ? AND locked_at IS NULL", &[t(), P::I(u.id), P::I(rid)]).await? == 0 {
        return Err(bad("Vòng đã chốt"));
    }
    svc.hist(Some(cid), None, u.id, "lock", &format!("chốt điểm {}", vs(&rd, "name"))).await;
    svc.audit(u.id, "recruit.round.lock", "rc_campaign", Some(cid), &format!("Chốt điểm {} của đợt {}", vs(&rd, "name"), vs(&c, "title"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn aggregate(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_secretary(&a, "tổng hợp điểm")?;
    stage_open(&c)?;
    let cid = vi(&c, "id");
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    if vs(&rd, "scoring") != "sheet" {
        return Err(bad("Vòng này không chấm bằng phiếu"));
    }
    let n = svc.aggregate_round(&rd, u.id).await?;
    let msg = format!("Tổng hợp điểm {}: {n} ứng viên", vs(&rd, "name"));
    svc.hist(Some(cid), None, u.id, "aggregate", &msg).await;
    svc.audit(u.id, "recruit.round.aggregate", "rc_campaign", Some(cid), &msg).await;
    ok(json!({ "updated": n }))
}
pub(super) async fn advance(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, r)): Ids, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    stage_open(&c)?;
    let cid = vi(&c, "id");
    let rd = load_round(&svc, cid, pid(&r)?).await?;
    svc.aggregate_round(&rd, u.id).await?;
    let out = svc.advance_round(&rd, u.id).await?;
    if vs(&c, "status") == "open" {
        update(&svc.db, "rc_campaigns", cid, &[("status", s("in_progress")), ("updated_at", t())]).await?;
    }
    svc.audit(u.id, "recruit.round.advance", "rc_campaign", Some(cid), &format!("Chốt {}: chuyển vòng {}, loại {}, chưa có kết quả {}", vs(&rd, "name"), vi(&out, "advanced"), vi(&out, "rejected"), vi(&out, "pending"))).await;
    emit(&st, "recruit.campaign.updated", "rc_campaign", cid, u.id);
    ok(out)
}

// ── LỊCH KIỂM TRA, PHỎNG VẤN ──
async fn sched_detail(svc: &RecruitService, sc: &Value) -> Value {
    let id = P::I(vi(sc, "id"));
    let mut out = sc.clone();
    out["round_name"] = match vo(sc, "round_id") {
        Some(r) => svc.round(r).await.map_or(Value::Null, |r| r["name"].clone()),
        None => Value::Null,
    };
    out["graders"] = json!(all(&svc.db, "SELECT g.user_id, u.full_name FROM rc_schedule_graders g JOIN users u ON u.id = g.user_id WHERE g.schedule_id = ? ORDER BY u.full_name", &[id.clone()]).await);
    out["candidates"] = json!(all(&svc.db, "SELECT sc.candidate_id, sc.slot_at, sc.invite_status, sc.invited_at, x.full_name, x.email IS NOT NULL AS has_email, x.status, x.round_seq FROM rc_schedule_candidates sc JOIN rc_candidates x ON x.id = sc.candidate_id AND x.deleted_at IS NULL WHERE sc.schedule_id = ? ORDER BY COALESCE(sc.slot_at, ''), x.full_name", &[id]).await);
    out
}
pub(super) async fn list_schedules(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_cand(&a)?;
    let mut out = Vec::new();
    for sc in all(&svc.db, "SELECT * FROM rc_schedules WHERE campaign_id = ? AND deleted_at IS NULL ORDER BY start_at, id", &[P::I(vi(&c, "id"))]).await {
        out.push(sched_detail(&svc, &sc).await);
    }
    ok(svc.masked(&u, vi(&c, "id"), json!(out)).await)
}
const SCHED: &[Field] = &[
    ("round_id", T::Int(0, i64::MAX), false, "Vòng"), ("title", T::Str(300), true, "Nội dung"), ("start_at", T::DateTime, true, "Bắt đầu"),
    ("end_at", T::DateTime, false, "Kết thúc"), ("location", T::Str(300), false, "Địa điểm"), ("note", T::Str(2000), false, ""),
];
fn list_of(b: &Value, k: &str) -> Option<Vec<i64>> {
    b.get(k).filter(|x| x.is_array()).map(|x| int_list(Some(x)))
}
/// Kiểm rồi ghi lịch + người chấm + danh sách ứng viên trong một giao dịch.
async fn save_schedule(svc: &RecruitService, cid: i64, id: Option<i64>, d: &Data, start: &str, end: &str, graders: Option<Vec<i64>>, cands: Option<Vec<i64>>) -> R<i64> {
    if !end.is_empty() && !start.is_empty() && end <= start {
        return Err(bad("Giờ kết thúc phải sau giờ bắt đầu"));
    }
    if let Some(r) = d.i("round_id").filter(|r| *r != 0) {
        load_round(svc, cid, r).await?;
    }
    let council: HashSet<i64> = svc.council(cid).await.iter().map(|m| vi(m, "user_id")).collect();
    if graders.as_ref().is_some_and(|g| g.iter().any(|x| !council.contains(x))) {
        return Err(bad("Người chấm phải là thành viên hội đồng của đợt"));
    }
    if let Some(cs) = &cands {
        let valid: HashSet<i64> = all(&svc.db, "SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL", &[P::I(cid)]).await.iter().map(|x| vi(x, "id")).collect();
        if cs.iter().any(|x| !valid.contains(x)) {
            return Err(bad("Ứng viên không thuộc đợt này"));
        }
    }
    let mut cols = d.0.clone();
    cols.push(("updated_at", t()));
    let mut tx = begin(&svc.db).await?;
    let id = match id {
        Some(id) => {
            tx_update(&mut tx, "rc_schedules", id, &cols).await?;
            id
        }
        None => {
            cols.extend([("campaign_id", P::I(cid)), ("created_at", t())]);
            tx_insert(&mut tx, "rc_schedules", &cols).await?
        }
    };
    if let Some(g) = graders {
        tx_exec(&mut tx, "DELETE FROM rc_schedule_graders WHERE schedule_id = ?", &[P::I(id)]).await?;
        for u in g {
            tx_exec(&mut tx, "INSERT OR IGNORE INTO rc_schedule_graders (schedule_id, user_id) VALUES (?, ?)", &[P::I(id), P::I(u)]).await?;
        }
    }
    if let Some(cs) = cands {
        let extra = if cs.is_empty() { String::new() } else { format!("AND candidate_id NOT IN ({})", placeholders(cs.len())) };
        let mut ps = vec![P::I(id)];
        ps.extend(ids_p(&cs));
        tx_exec(&mut tx, &format!("DELETE FROM rc_schedule_candidates WHERE schedule_id = ? {extra}"), &ps).await?;
        for x in cs {
            tx_exec(&mut tx, "INSERT OR IGNORE INTO rc_schedule_candidates (schedule_id, candidate_id) VALUES (?, ?)", &[P::I(id), P::I(x)]).await?;
        }
    }
    commit(tx).await?;
    Ok(id)
}
pub(super) async fn create_schedule(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_secretary(&a, "lập lịch")?;
    not_locked(&c)?;
    let cid = vi(&c, "id");
    let d = validate(&b, SCHED, false)?;
    let mut cands = list_of(&b, "candidate_ids");
    if let (true, Some(r)) = (b["all_in_round"] == Value::Bool(true), d.i("round_id").filter(|r| *r != 0)) {
        let rd = load_round(&svc, cid, r).await?;
        cands = Some(all(&svc.db, "SELECT id FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND status = 'active' AND round_seq = ?", &[P::I(cid), P::I(vi(&rd, "seq"))]).await.iter().map(|x| vi(x, "id")).collect());
    }
    let (title, start, end) = (d.s("title").unwrap_or_default(), d.s("start_at").unwrap_or_default(), d.s("end_at").unwrap_or_default());
    let mut d = d;
    d.set("created_by", P::I(u.id));
    let new = save_schedule(&svc, cid, None, &d, &start, &end, list_of(&b, "grader_ids"), cands).await?;
    svc.hist(Some(cid), None, u.id, "schedule", &format!("lập lịch: {title}, {}", fmt_dtv(&start))).await;
    svc.audit(u.id, "recruit.schedule.create", "rc_campaign", Some(cid), &format!("Lập lịch {title}")).await;
    emit(&st, "recruit.schedule.created", "rc_schedule", new, u.id);
    ok(json!({ "id": new }))
}
async fn load_sched(svc: &RecruitService, u: &User, id: &str) -> R<(Value, Value, Access)> {
    let sc = one(&svc.db, "SELECT * FROM rc_schedules WHERE id = ? AND deleted_at IS NULL", &[P::I(pid(id)?)]).await.ok_or_else(|| not_found("Không tìm thấy lịch"))?;
    let (c, a) = campaign_by(svc, u, vi(&sc, "campaign_id")).await?;
    need_cand(&a)?;
    Ok((sc, c, a))
}
pub(super) async fn get_schedule(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (sc, c, _) = load_sched(&svc, &u, &id).await?;
    ok(svc.masked(&u, vi(&c, "id"), sched_detail(&svc, &sc).await).await)
}
pub(super) async fn update_schedule(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (sc, c, a) = load_sched(&svc, &u, &id).await?;
    need_secretary(&a, "sửa lịch")?;
    not_locked(&c)?;
    let (sid, cid) = (vi(&sc, "id"), vi(&c, "id"));
    let d = validate(&b, SCHED, true)?;
    if d.s("title").as_deref() == Some("") || matches!(d.get("start_at"), Some(P::N)) {
        return Err(bad("Nội dung và thời gian bắt đầu là bắt buộc"));
    }
    let mut slots = Vec::new();
    for sl in b["slots"].as_array().into_iter().flatten() {
        slots.push(validate(sl, &[("candidate_id", T::Int(1, i64::MAX), true, ""), ("slot_at", T::DateTime, false, "")], false)?);
    }
    let start = d.s("start_at").unwrap_or_else(|| vs(&sc, "start_at"));
    let end = if d.get("end_at").is_some() { d.s("end_at").unwrap_or_default() } else { vs(&sc, "end_at") };
    save_schedule(&svc, cid, Some(sid), &d, &start, &end, list_of(&b, "grader_ids"), list_of(&b, "candidate_ids")).await?;
    for v in slots {
        exec(&svc.db, "UPDATE rc_schedule_candidates SET slot_at = ? WHERE schedule_id = ? AND candidate_id = ?", &[ps_(v.s("slot_at").as_deref()), P::I(sid), P::I(v.i("candidate_id").unwrap_or(0))]).await?;
    }
    svc.audit(u.id, "recruit.schedule.update", "rc_campaign", Some(cid), &format!("Sửa lịch {}", vs(&sc, "title"))).await;
    emit(&st, "recruit.schedule.updated", "rc_schedule", sid, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn delete_schedule(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (sc, c, a) = load_sched(&svc, &u, &id).await?;
    need_secretary(&a, "xóa lịch")?;
    let sid = vi(&sc, "id");
    update(&svc.db, "rc_schedules", sid, &[("deleted_at", t())]).await?;
    svc.audit(u.id, "recruit.schedule.delete", "rc_campaign", vo(&c, "id"), &format!("Xóa lịch {}", vs(&sc, "title"))).await;
    emit(&st, "recruit.schedule.deleted", "rc_schedule", sid, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn notify_council(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let (sc, c, a) = load_sched(&svc, &u, &id).await?;
    need_secretary(&a, "gửi thông báo")?;
    let (sid, cid) = (vi(&sc, "id"), vi(&c, "id"));
    let det = sched_detail(&svc, &sc).await;
    let all_council = body_or_empty(body)["all_council"] == Value::Bool(true);
    let list = if all_council { svc.council(cid).await } else { det["graders"].as_array().cloned().unwrap_or_default() };
    let ids: Vec<i64> = list.iter().map(|m| vi(m, "user_id")).collect();
    if ids.is_empty() {
        return Err(bad("Lịch chưa có người chấm; chọn người chấm hoặc gửi cho toàn bộ hội đồng"));
    }
    let what = Some(vs(&det, "round_name")).filter(|x| !x.is_empty()).unwrap_or_else(|| vs(&sc, "title"));
    let loc = vs(&sc, "location");
    let title = format!("Lịch {what}: {}{}", fmt_dtv(&vs(&sc, "start_at")), if loc.is_empty() { String::new() } else { format!(", {loc}") });
    let body = format!("{}. {} ứng viên. {}", vs(&c, "title"), det["candidates"].as_array().map_or(0, Vec::len), vs(&sc, "note"));
    let n = svc.notify(&ids, "recruit.schedule", &title, Some(body.trim()), &format!("/recruit/campaigns/{cid}?tab=schedule"), "rc_campaign", cid, u.id, true).await;
    update(&svc.db, "rc_schedules", sid, &[("council_notified_at", t())]).await?;
    svc.audit(u.id, "recruit.schedule.notify", "rc_campaign", Some(cid), &format!("Thông báo lịch {} cho {n} thành viên hội đồng", vs(&sc, "title"))).await;
    ok(json!({ "sent": n }))
}
pub(super) async fn invite(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let (sc, c, a) = load_sched(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    not_locked(&c)?;
    if !svc.mail_configured().await {
        return Err(bad("Chưa cấu hình máy chủ thư (SMTP). Quản trị hệ thống cấu hình tại Quản trị, mục Thư điện tử."));
    }
    let (sid, cid) = (vi(&sc, "id"), vi(&c, "id"));
    let det = sched_detail(&svc, &sc).await;
    let only = list_of(&body_or_empty(body), "candidate_ids");
    let what = Some(vs(&det, "round_name")).filter(|x| !x.is_empty()).unwrap_or_else(|| vs(&sc, "title"));
    let (mut sent, mut skipped) = (0, 0);
    for row in det["candidates"].as_array().into_iter().flatten() {
        let cand = vi(row, "candidate_id");
        if only.as_ref().is_some_and(|o| !o.contains(&cand)) {
            continue;
        }
        let Some(x) = svc.candidate(cand).await else { continue };
        let when = Some(vs(row, "slot_at")).filter(|x| !x.is_empty()).unwrap_or_else(|| vs(&sc, "start_at"));
        let done = svc.mail_candidate("invite", &c, &x, &[("vong", what.clone()), ("thoi_gian", fmt_dtv(&when)), ("dia_diem", vs(&sc, "location"))]).await;
        exec(&svc.db, "UPDATE rc_schedule_candidates SET invite_status = ?, invited_at = ? WHERE schedule_id = ? AND candidate_id = ?", &[s(if done { "sent" } else { "skipped" }), if done { t() } else { P::N }, P::I(sid), P::I(cand)]).await?;
        if done {
            sent += 1;
        } else {
            skipped += 1;
        }
    }
    update(&svc.db, "rc_schedules", sid, &[("invited_at", t())]).await?;
    svc.hist(Some(cid), None, u.id, "invite", &format!("gửi thư mời {what}: {sent} thư")).await;
    svc.audit(u.id, "recruit.schedule.invite", "rc_campaign", Some(cid), &format!("Gửi {sent} thư mời ({skipped} hồ sơ không có email) cho lịch {}", vs(&sc, "title"))).await;
    ok(json!({ "sent": sent, "skipped": skipped }))
}
pub(super) async fn my_scoring(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let done = all(&svc.db, "SELECT s.id, s.candidate_id, s.round_id, s.total, s.status, s.submitted_at, s.updated_at, x.full_name, r.name AS round_name, k.id AS campaign_id, k.title AS campaign_title FROM rc_scores s JOIN rc_candidates x ON x.id = s.candidate_id JOIN rc_rounds r ON r.id = s.round_id JOIN rc_campaigns k ON k.id = x.campaign_id WHERE s.grader_id = ? AND k.deleted_at IS NULL AND EXISTS (SELECT 1 FROM rc_council c WHERE c.campaign_id = k.id AND c.user_id = s.grader_id) ORDER BY s.updated_at DESC LIMIT 300", &[P::I(u.id)]).await;
    let mut out = json!({ "pending": svc.pending_sheets(u.id, 200).await, "sheets": done });
    for key in ["pending", "sheets"] {
        for row in out[key].as_array_mut().into_iter().flatten() {
            let cid = vi(row, "campaign_id");
            if let Some(names) = svc.hidden_names(&u, cid).await {
                crate::recruit::mask_names(row, &names);
            }
        }
    }
    ok(out)
}

// ── XÁC ĐỊNH TRÚNG TUYỂN, THÔNG BÁO KẾT QUẢ ──
pub(super) async fn finalize(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    if !["open", "in_progress", "finalized"].contains(&vs(&c, "status").as_str()) {
        return Err(bad("Đợt không ở giai đoạn xác định kết quả"));
    }
    let summary = svc.finalize(&c, u.id).await?;
    let cid = vi(&c, "id");
    super::approval::clear(&svc, cid).await?;
    svc.audit(u.id, "recruit.finalize", "rc_campaign", Some(cid), &format!("Xác định kết quả đợt {}", vs(&c, "title"))).await;
    emit(&st, "recruit.campaign.updated", "rc_campaign", cid, u.id);
    ok(json!({ "summary": summary }))
}
pub(super) async fn result(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_cand(&a)?;
    let cid = vi(&c, "id");
    let rounds = svc.rounds(cid).await;
    let prios = svc.priorities().await;
    let published = results_published(&c);
    let mut positions = svc.positions_of(cid).await;
    for p in &mut positions {
        let list = all(&svc.db, "SELECT * FROM rc_candidates WHERE campaign_id = ? AND cpos_id = ? AND deleted_at IS NULL ORDER BY CASE WHEN rank_no IS NULL THEN 1 ELSE 0 END, rank_no, CASE result WHEN 'passed' THEN 0 WHEN 'tie' THEN 1 ELSE 2 END, full_name", &[P::I(cid), P::I(vi(p, "id"))]).await;
        let mut out = Vec::new();
        for x in list {
            let mut v = candidate_view(&svc, &x, &a, &prios).await;
            let mut rr = Vec::new();
            for r in &rounds {
                let mut o = svc.result_of(vi(&x, "id"), vi(r, "id")).await.map_or_else(|| json!({}), |res| round_result_for(res, a.all_sheets, published));
                o["round_id"] = r["id"].clone();
                rr.push(o);
            }
            v["round_results"] = json!(rr);
            out.push(v);
        }
        p["candidates"] = json!(out);
    }
    let use_priority = vs(&c, "method") != "hdld" || svc.cfg().await["priority_for_hdld"] == Value::Bool(true);
    let mut camp = c.clone();
    camp["method_label"] = json!(lookup(METHODS, &vs(&c, "method")));
    camp["status_label"] = json!(lookup(CAMPAIGN_STATUS, &vs(&c, "status")));
    ok(svc.masked(&u, cid, json!({ "campaign": camp, "final_round": svc.final_round(cid).await, "rounds": rounds, "positions": positions, "council": svc.council(cid).await, "access": a.json(), "use_priority": use_priority, "priorities": prios })).await)
}
pub(super) async fn decide(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    if vs(&c, "status") != "finalized" {
        return Err(bad("Chỉ quyết định khi đợt ở trạng thái đã xác định kết quả"));
    }
    if vs(&x, "result") != "tie" {
        return Err(bad("Chỉ áp dụng cho ứng viên đồng điểm"));
    }
    let d = validate(&b, &[("result", T::OneOf(&["passed", "not_passed"]), true, "Kết quả"), ("note", T::Str(1000), true, "Căn cứ quyết định")], false)?;
    let (id, res) = (vi(&x, "id"), d.s("result").unwrap_or_default());
    update(&svc.db, "rc_candidates", id, &[("result", s(res.clone())), ("result_note", s(format!("Người đứng đầu quyết định: {}", d.s("note").unwrap_or_default()))), ("updated_at", t())]).await?;
    super::approval::clear(&svc, vi(&c, "id")).await?;
    svc.hist(vo(&c, "id"), Some(id), u.id, "decide", &format!("quyết định {} (đồng điểm)", lookup(RESULT, &res).to_lowercase())).await;
    svc.audit(u.id, "recruit.decide", "rc_candidate", Some(id), &format!("Quyết định kết quả ứng viên đồng điểm #{id}: {}", lookup(RESULT, &res))).await;
    emit(&st, "recruit.candidate.updated", "rc_candidate", id, u.id);
    ok(json!({ "ok": true }))
}
pub(super) async fn announce(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, body: Option<Json<Value>>) -> Out {
    guard_csrf(&h)?;
    let (c, a) = load_campaign(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    if vs(&c, "status") != "finalized" {
        return Err(bad("Xác định kết quả trước khi thông báo"));
    }
    let cid = vi(&c, "id");
    let ties = count(&svc.db, "SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND result = 'tie'", &[P::I(cid)]).await;
    if ties > 0 {
        return Err(bad(format!("Còn {ties} ứng viên đồng điểm chưa được người đứng đầu quyết định")));
    }
    super::approval::require(&svc, cid).await?;
    let d = validate(&body_or_empty(body), &[("send_email", T::Bool, false, ""), ("result_decision_no", T::Str(100), false, "Số quyết định công nhận kết quả")], false)?;
    let send = d.i("send_email") == Some(1);
    if send && !svc.mail_configured().await {
        return Err(bad("Chưa cấu hình máy chủ thư (SMTP); bỏ chọn gửi email hoặc cấu hình trước"));
    }
    let no = d.s("result_decision_no").filter(|x| !x.is_empty()).unwrap_or_else(|| vs(&c, "result_decision_no"));
    // Đổi trạng thái có điều kiện TRƯỚC khi gửi thư: bấm hai lần không gửi trùng.
    let n = exec(&svc.db, "UPDATE rc_campaigns SET status = 'announced', announced_at = ?, announced_by = ?, result_decision_no = ?, updated_at = ? WHERE id = ? AND status = 'finalized'",
        &[t(), P::I(u.id), if no.is_empty() { P::N } else { s(no) }, t(), P::I(cid)]).await?;
    if n == 0 {
        return Err(bad("Xác định kết quả trước khi thông báo"));
    }
    let mut mailed = 0;
    if send {
        for x in all(&svc.db, "SELECT * FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND anonymized_at IS NULL AND (result IS NOT NULL OR status = 'rejected')", &[P::I(cid)]).await {
            let kind = if vs(&x, "result") == "passed" { "result_pass" } else { "result_fail" };
            mailed += svc.mail_candidate(kind, &c, &x, &[]).await as i64;
        }
    }
    let passed = count(&svc.db, "SELECT COUNT(*) FROM rc_candidates WHERE campaign_id = ? AND deleted_at IS NULL AND result = 'passed'", &[P::I(cid)]).await;
    let mut to: Vec<i64> = svc.council(cid).await.iter().map(|m| vi(m, "user_id")).collect();
    to.extend(svc.managers().await);
    svc.notify(&to, "recruit.result", &format!("Đã thông báo kết quả {}: {passed} người trúng tuyển", vs(&c, "title")), None, &format!("/recruit/campaigns/{cid}?tab=result"), "rc_campaign", cid, u.id, false).await;
    st.events.emit("recruit.result.announced", json!({ "id": cid, "type": "rc_campaign", "title": c["title"], "actor_id": u.id, "passed": passed }));
    svc.hist(Some(cid), None, u.id, "announce", &format!("thông báo kết quả{}", if mailed > 0 { format!(", gửi {mailed} email") } else { String::new() })).await;
    svc.audit(u.id, "recruit.announce", "rc_campaign", Some(cid), &format!("Thông báo kết quả đợt {}: {passed} trúng tuyển, {mailed} email", vs(&c, "title"))).await;
    ok(json!({ "ok": true, "mailed": mailed, "passed": passed }))
}

// ── CHUYỂN NGƯỜI TRÚNG TUYỂN ──
async fn templates_list(svc: &RecruitService) -> Vec<Value> {
    if !svc.table_exists("ob_templates").await {
        return vec![];
    }
    all(&svc.db, "SELECT id, name FROM ob_templates WHERE kind = 'onboard' AND active = 1 AND deleted_at IS NULL ORDER BY name", &[]).await
}
pub(super) async fn onboarding_templates(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    if !svc.can_view(&u).await {
        return Err(forbidden("Bạn không có quyền xem thông tin tuyển dụng"));
    }
    ok(json!(templates_list(&svc).await))
}
async fn suggest_username(svc: &RecruitService, full: &str) -> String {
    let clean: String = unaccent(full).chars().filter(|c| c.is_ascii_lowercase() || c.is_whitespace()).collect();
    let mut parts: Vec<&str> = clean.split_whitespace().collect();
    let base = match parts.pop() {
        Some(given) => format!("{given}{}", parts.iter().filter_map(|p| p.chars().next()).collect::<String>()).chars().take(40).collect::<String>(),
        None => "nhanvien".to_string(),
    };
    let mut name = base.clone();
    let mut i = 1;
    while count(&svc.db, "SELECT COUNT(*) FROM users WHERE lower(username) = lower(?)", &[s(name.clone())]).await > 0 {
        i += 1;
        name = format!("{base}{i}");
    }
    name
}
pub(super) async fn transfer_info(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    let pos = match vo(&x, "cpos_id") {
        Some(p) => one(&svc.db, "SELECT * FROM rc_campaign_positions WHERE id = ?", &[P::I(p)]).await,
        None => None,
    };
    ok(json!({
        "suggested_username": suggest_username(&svc, &vs(&x, "full_name")).await,
        "department_id": pos.as_ref().map_or(Value::Null, |p| p["department_id"].clone()), "title": pos.as_ref().map_or(Value::Null, |p| p["position_name"].clone()),
        "staff_type": if vs(&c, "method") == "hdld" { "hdld" } else { "vien_chuc" }, "templates": templates_list(&svc).await,
        "default_template_id": crate::onboarding::default_template_id(&svc.db, "onboard").await,
        "has_hrm": svc.table_exists("hrm_profiles").await, "can_create_account": u.can("admin.users.manage"),
        "existing": all(&svc.db, "SELECT id, username, full_name FROM users WHERE deleted_at IS NULL AND ((email IS NOT NULL AND lower(email) = lower(?)) OR full_name = ?) LIMIT 5", &[s(vs(&x, "email")), s(vs(&x, "full_name"))]).await,
    }))
}
fn temp_password() -> R<String> {
    let mut b = [0u8; 5];
    getrandom::fill(&mut b).map_err(|_| bad("Không sinh được mật khẩu tạm"))?;
    Ok(format!("Bq@{:02x}{:02x}{:02x}{}", b[0], b[1], b[2], 10 + (u16::from_le_bytes([b[3], b[4]]) % 90)))
}
/// Sau khi chuyển, khởi tạo quy trình hội nhập: `onboarding_template_id` > 0 dùng mẫu đó, `0` = không,
/// không gửi = mẫu hội nhập mặc định ở cấu hình Hội nhập (nếu có và người làm có quyền quản lý hội nhập).
pub(super) async fn transfer(State(st): State<AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, req: Request) -> Out {
    guard_csrf(req.headers())?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    let (parts, body) = req.into_parts();
    let bytes = axum::body::to_bytes(body, 64 * 1024).await.map_err(|_| bad("Dữ liệu không hợp lệ"))?;
    let b: Value = serde_json::from_slice(&bytes).map_err(|_| bad("Dữ liệu không hợp lệ"))?;
    if !["announced", "closed"].contains(&vs(&c, "status").as_str()) {
        return Err(bad("Chỉ chuyển người trúng tuyển sau khi đã thông báo kết quả"));
    }
    if vs(&x, "result") != "passed" {
        return Err(bad("Ứng viên không trúng tuyển"));
    }
    let done = || bad("Ứng viên đã được chuyển thành nhân sự");
    if vo(&x, "hired_user_id").is_some_and(|h| h != 0) {
        return Err(done());
    }
    let d = validate(&b, &[
        ("existing_user_id", T::Int(0, i64::MAX), false, ""), ("username", T::Str(50), false, "Tên đăng nhập"), ("department_id", T::Int(0, i64::MAX), false, "Phòng"),
        ("title", T::Str(200), false, "Chức vụ, vị trí"), ("joined_at", T::Date, true, "Ngày vào làm"), ("staff_type", T::OneOf(&["vien_chuc", "hdld", "hd111"]), false, "Loại nhân sự"),
        ("create_profile", T::Bool, false, ""), ("onboarding_template_id", T::Int(0, i64::MAX), false, ""),
    ], false)?;
    let pos = match vo(&x, "cpos_id") {
        Some(p) => one(&svc.db, "SELECT * FROM rc_campaign_positions WHERE id = ?", &[P::I(p)]).await,
        None => None,
    }
    .unwrap_or_else(|| json!({}));
    let existing = d.i("existing_user_id").filter(|i| *i != 0);
    let username = d.s("username").unwrap_or_default();
    match existing {
        None => {
            if !u.can("admin.users.manage") {
                return Err(forbidden("Tạo tài khoản cần thêm quyền quản lý tài khoản (admin.users.manage)"));
            }
            if username.is_empty() {
                return Err(bad("Nhập tên đăng nhập"));
            }
            if !(3..=50).contains(&username.len()) || !username.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)) {
                return Err(bad("Tên đăng nhập không đúng định dạng"));
            }
            if count(&svc.db, "SELECT COUNT(*) FROM users WHERE lower(username) = lower(?)", &[s(username.clone())]).await > 0 {
                return Err(conflict("Tên đăng nhập đã tồn tại"));
            }
        }
        Some(uid) => {
            if count(&svc.db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(uid)]).await == 0 {
                return Err(bad("Tài khoản liên kết không tồn tại"));
            }
        }
    }
    let dept = d.i("department_id").filter(|x| *x != 0);
    check_department(&svc, dept).await?;
    let title = d.s("title").filter(|x| !x.is_empty()).or_else(|| Some(vs(&pos, "position_name")).filter(|x| !x.is_empty()));
    let joined = d.s("joined_at").unwrap_or_default();
    let (id, cid) = (vi(&x, "id"), vi(&c, "id"));
    let hrm_cols: HashSet<String> = all(&svc.db, "SELECT name FROM pragma_table_info('hrm_profiles')", &[]).await.iter().map(|r| vs(r, "name")).collect();
    let password = if existing.is_none() { Some(temp_password()?) } else { None };
    let hash = match &password {
        Some(p) => Some(platform_core::auth::hash_password(p).map_err(|_| bad("Không tạo được mật khẩu"))?),
        None => None,
    };

    let mut tx = begin(&svc.db).await?;
    // Giữ chỗ trước (ghi đầu tiên của giao dịch) để hai yêu cầu đồng thời không tạo hai tài khoản.
    if tx_exec(&mut tx, "UPDATE rc_candidates SET transferred_at = ?, transferred_by = ?, updated_at = ? WHERE id = ? AND hired_user_id IS NULL", &[t(), P::I(u.id), t(), P::I(id)]).await? == 0 {
        return Err(done());
    }
    let uid = match existing {
        Some(uid) => uid,
        None => {
            let uid = tx_insert(&mut tx, "users", &[
                ("username", s(username.clone())), ("full_name", s(vs(&x, "full_name"))), ("email", jp(&x["email"])), ("phone", jp(&x["phone"])), ("gender", jp(&x["gender"])), ("birth_date", jp(&x["birth_date"])),
                ("department_id", pi(dept.or_else(|| vo(&pos, "department_id")))), ("title", ps_(title.as_deref())), ("joined_at", s(joined.clone())), ("job_group", s("professional")),
                ("password_hash", s(hash.unwrap_or_default())), ("status", s("active")), ("must_change_password", P::I(1)), ("created_at", t()), ("updated_at", t()),
            ]).await?;
            tx_exec(&mut tx, "INSERT OR IGNORE INTO user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE code = 'staff'", &[P::I(uid)]).await?;
            uid
        }
    };
    let mut profile = Value::Null;
    if d.i("create_profile") != Some(0) && !hrm_cols.is_empty() {
        let staff_type = d.s("staff_type").filter(|x| !x.is_empty()).unwrap_or_else(|| if vs(&c, "method") == "hdld" { "hdld".into() } else { "vien_chuc".into() });
        let no = vs(&c, "result_decision_no");
        let note = format!("Trúng tuyển {}{}", vs(&c, "title"), if no.is_empty() { String::new() } else { format!(" (Quyết định {no})") });
        let data = [
            ("education_level", jp(&x["education_level"])), ("major", jp(&x["major"])), ("job_position", ps_(Some(vs(&pos, "position_name")).filter(|x| !x.is_empty()).or_else(|| d.s("title")).as_deref())),
            ("job_position_id", jp(&pos["position_ref"])), ("recruited_at", s(joined.clone())), ("staff_type", s(staff_type)), ("note", s(note)),
        ];
        let mut cols: Vec<(&str, P)> = data.into_iter().filter(|(k, v)| hrm_cols.contains(*k) && !matches!(v, P::N) && !matches!(v, P::S(x) if x.is_empty())).collect();
        tx_exec(&mut tx, "INSERT OR IGNORE INTO hrm_profiles (user_id, created_at, updated_at) VALUES (?, ?, ?)", &[P::I(uid), t(), t()]).await?;
        if !cols.is_empty() {
            cols.extend([("updated_by", P::I(u.id)), ("updated_at", t())]);
            let sets = cols.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", ");
            let mut ps: Vec<P> = cols.into_iter().map(|(_, v)| v).collect();
            ps.push(P::I(uid));
            tx_exec(&mut tx, &format!("UPDATE hrm_profiles SET {sets} WHERE user_id = ?"), &ps).await?;
        }
        profile = json!("hrm_profiles");
    }
    tx_update(&mut tx, "rc_candidates", id, &[("hired_user_id", P::I(uid))]).await?;
    commit(tx).await?;

    st.events.emit("recruit.hired", json!({ "id": id, "type": "rc_candidate", "actor_id": u.id, "user_id": uid }));
    let created = password.as_ref().map(|_| username.clone());
    let mut what = String::from("chuyển thành nhân sự");
    if let Some(n) = &created {
        what.push_str(&format!(", tạo tài khoản {n}"));
    }
    if !profile.is_null() {
        what.push_str(", lập hồ sơ nhân sự");
    }
    svc.hist(Some(cid), Some(id), u.id, "transfer", &what).await;
    let account = created.as_ref().map_or_else(|| format!("liên kết tài khoản #{uid}"), |n| format!("tạo tài khoản {n}"));
    svc.audit(u.id, "recruit.transfer", "rc_candidate", Some(id), &format!("Chuyển người trúng tuyển #{id} thành nhân sự ({account})")).await;
    let (onboarding_id, onboarding_note) = crate::onboarding::start_for_hire(&st, &u, uid, d.i("onboarding_template_id"), &joined).await;
    if let Some(ob) = onboarding_id {
        let _ = exec(&svc.db, "UPDATE rc_candidates SET onboarding_id = ? WHERE id = ?", &[P::I(ob), P::I(id)]).await;
    }
    ok(json!({ "user_id": uid, "username": created, "password": password, "profile": profile, "onboarding_id": onboarding_id, "onboarding_note": onboarding_note }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dia_chi_mau_theo_dia_danh() {
        assert_eq!(dia_chi_mau(platform_core::cau_hinh::DIA_DANH_MAC_DINH), "Phường Bình Quới, TP.HCM");
        assert_eq!(dia_chi_mau("Địa Danh Thử"), "Phường Địa Danh Thử");
    }

    fn cand_full() -> Value {
        // Dùng chuỗi JSON (không dùng `json!`): đối tượng nhiều khoá làm macro vượt giới hạn đệ quy.
        serde_json::from_str(
            r#"{
            "id": 15, "campaign_id": 12, "cpos_id": 3, "full_name": "Ứng viên thử", "birth_date": "1998-08-15", "gender": "Nam",
            "phone": "0900000000", "email": "uv@example.test", "address": "địa chỉ thử", "education_level": "Đại học", "major": "Xây dựng", "school": "Trường thử",
            "priority_code": "UT3", "note": "ghi chú nội bộ", "consent": 1, "consent_at": "2026-12-01 08:00:00", "source": "import", "round_seq": 1, "status": "rejected",
            "reject_reason_id": 2, "reject_note": "GHI-CHU-LY-DO-LOAI", "rejected_round": 1, "rejected_at": "2026-12-02 09:00:00", "rejected_by": 1,
            "final_score": 73.0, "priority_points": 2.5, "total_score": 75.5, "rank_no": 1, "result": "passed", "result_note": "GHI-CHU-KET-QUA",
            "hired_user_id": 9, "transferred_at": "2026-12-20 08:00:00", "transferred_by": 1, "onboarding_id": 4, "anonymized_at": null,
            "created_by": 1, "created_at": "2026-12-01 08:00:00", "updated_at": "2026-12-02 09:00:00", "deleted_at": null,
            "cot_them_sau": "không được tự lọt",
            "position_name": "Chuyên viên", "reject_reason": "Kết quả vòng không đạt yêu cầu", "priority_label": "Ưu tiên thử"
            }"#,
        )
        .unwrap()
    }

    /// R1: uỷ viên thường chỉ nhận đúng danh sách cho phép — không ghi chú tự do, không liên hệ, không khoá nội bộ, không cột thêm sau.
    #[test]
    fn member_candidate_is_allow_listed() {
        let v = candidate_for(cand_full(), false);
        let m = v.as_object().unwrap();
        let mut keys: Vec<&str> = m.keys().map(String::as_str).collect();
        let mut want = MEMBER_CAND_FIELDS.to_vec();
        keys.sort_unstable();
        want.sort_unstable();
        assert_eq!(keys, want);
        for k in [
            "phone", "email", "address", "note", "reject_note", "result_note", "consent", "consent_at", "source", "reject_reason_id", "created_by", "created_at",
            "updated_at", "rejected_by", "rejected_at", "hired_user_id", "transferred_at", "transferred_by", "onboarding_id", "anonymized_at", "deleted_at", "cot_them_sau",
        ] {
            assert!(!m.contains_key(k), "uỷ viên thường không được nhận `{k}`");
        }
        let text = v.to_string();
        assert!(!text.contains("GHI-CHU-LY-DO-LOAI") && !text.contains("GHI-CHU-KET-QUA"));
        // Chủ ý giữ nhân thân cơ bản + nhãn giao diện cần.
        assert_eq!(v["birth_date"], "1998-08-15");
        assert_eq!(v["gender"], "Nam");
        assert_eq!(v["position_name"], "Chuyên viên");
        assert_eq!(v["reject_reason"], "Kết quả vòng không đạt yêu cầu");
        assert_eq!(v["priority_label"], "Ưu tiên thử");
        assert_eq!(v["total_score"], 75.5);
    }

    /// Trường trong danh sách mà hàng không có → null (khoá luôn đủ, giao diện không vỡ).
    #[test]
    fn member_candidate_missing_field_is_null() {
        let v = candidate_for(json!({ "id": 1, "full_name": "A" }), false);
        assert_eq!(v.as_object().unwrap().len(), MEMBER_CAND_FIELDS.len());
        assert!(v["rank_no"].is_null());
    }

    /// Người có `recruit.manage` nhận nguyên bản, không đổi.
    #[test]
    fn manager_candidate_unchanged() {
        assert_eq!(candidate_for(cand_full(), true), cand_full());
    }

    fn rr() -> Value {
        json!({ "candidate_id": 15, "round_id": 40, "score": 73.0, "passed": 1, "sheets": 1, "note": "GHI-CHU-KET-QUA-VONG", "decided_by": 1, "decided_at": "2026-12-10 10:00:00" })
    }

    /// R2: trước mốc công bố uỷ viên thường không có điểm, số phiếu, ghi chú, người/giờ quyết định — chỉ `passed` + khoá ghép.
    #[test]
    fn member_round_result_hidden_until_published() {
        let v = round_result_for(rr(), false, false);
        assert_eq!(v, json!({ "candidate_id": 15, "round_id": 40, "passed": 1, "score": null, "sheets": null, "note": null, "decided_by": null, "decided_at": null }));
        assert!(!v.to_string().contains("73"));
    }

    /// Sau mốc công bố: có `score`; `sheets`, `note`, `decided_by`, `decided_at` vẫn null với uỷ viên.
    #[test]
    fn member_round_result_score_after_published() {
        let v = round_result_for(rr(), false, true);
        assert_eq!(v, json!({ "candidate_id": 15, "round_id": 40, "passed": 1, "score": 73.0, "sheets": null, "note": null, "decided_by": null, "decided_at": null }));
    }

    /// Người xem được toàn bộ phiếu (quản lý, chủ tịch, phó chủ tịch, thư ký) nhận nguyên hàng ở mọi trạng thái.
    #[test]
    fn all_sheets_round_result_unchanged() {
        assert_eq!(round_result_for(rr(), true, false), rr());
        assert_eq!(round_result_for(rr(), true, true), rr());
    }

    /// Mốc công bố = đợt đã xác định kết quả trở đi; đang chấm / nháp / huỷ thì chưa.
    #[test]
    fn published_only_from_finalized() {
        for st in ["finalized", "announced", "closed"] {
            assert!(results_published(&json!({ "status": st })), "{st}");
        }
        for st in ["draft", "open", "in_progress", "cancelled", ""] {
            assert!(!results_published(&json!({ "status": st })), "{st}");
        }
    }
}

// ══ Kho ứng viên tiềm năng (dòng 622) ════════════════════════════════════════
// Giữ lại hồ sơ đạt yêu cầu nhưng chưa trúng tuyển đợt này, để đợt sau mời lại.
// Quyền: xem kho = quyền xem hồ sơ ứng viên của ÍT NHẤT MỘT đợt mà người đó được vào;
// cụ thể hơn, mỗi hồ sơ trong kho chỉ hiện với ai được xem hồ sơ của chính đợt gốc.

/// Đánh dấu / bỏ đánh dấu một hồ sơ là nguồn tiềm năng.
pub(super) async fn pool_mark(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let (x, c, a) = load_candidate(&svc, &u, &id).await?;
    need_manage_cand(&a)?;
    let cid = vi(&c, "id");
    let id = vi(&x, "id");
    // Không gửi `pool` thì mặc định là ĐƯA VÀO kho.
    let vao = b.get("pool").map_or(true, |v| v.as_bool().unwrap_or(v.as_i64() != Some(0)));
    let note = b.get("note").and_then(Value::as_str).map(str::trim).filter(|n| !n.is_empty()).map(|n| n.chars().take(500).collect::<String>());
    if vao {
        // Chỉ giữ nguồn khi ứng viên đã có ĐỒNG Ý cho lưu hồ sơ — đây là dữ liệu cá nhân.
        if vi(&x, "consent") != 1 {
            return Err(bad("Chỉ đưa vào kho nguồn khi ứng viên đã đồng ý cho lưu hồ sơ"));
        }
        if vo(&x, "hired_user_id").is_some() {
            return Err(bad("Ứng viên đã được tiếp nhận làm nhân sự, không cần giữ ở kho nguồn"));
        }
        update(
            &svc.db,
            "rc_candidates",
            id,
            &[("pool", P::I(1)), ("pool_note", note.clone().map_or(P::N, s)), ("pool_at", t()), ("pool_by", P::I(u.id)), ("updated_at", t())],
        )
        .await?;
        svc.hist(Some(cid), Some(id), u.id, "pool", "đưa vào kho ứng viên tiềm năng").await;
    } else {
        update(&svc.db, "rc_candidates", id, &[("pool", P::I(0)), ("pool_note", P::N), ("pool_at", P::N), ("pool_by", P::N), ("updated_at", t())]).await?;
        svc.hist(Some(cid), Some(id), u.id, "pool", "bỏ khỏi kho ứng viên tiềm năng").await;
    }
    svc.audit(u.id, "recruit.candidate.pool", "rc_candidate", Some(id), if vao { "Đưa ứng viên vào kho nguồn" } else { "Bỏ ứng viên khỏi kho nguồn" }).await;
    ok(json!({ "ok": true, "pool": vao }))
}

/// Danh sách hồ sơ trong kho nguồn — chỉ những hồ sơ thuộc đợt mà người xem được phép xem.
pub(super) async fn pool_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Query<std::collections::HashMap<String, String>>) -> Out {
    let tim = q.get("q").map(|x| x.trim().to_lowercase()).filter(|x| !x.is_empty());
    let rows = all(
        &svc.db,
        "SELECT c.id, c.campaign_id, c.full_name, c.birth_date, c.gender, c.education_level, c.major, c.school, c.result, c.total_score, \
                c.pool_note, c.pool_at, c.cpos_id, cp.title AS campaign_name, cp.code AS campaign_code, u.full_name AS pool_by_name \
         FROM rc_candidates c LEFT JOIN rc_campaigns cp ON cp.id = c.campaign_id LEFT JOIN users u ON u.id = c.pool_by \
         WHERE c.pool = 1 AND c.deleted_at IS NULL ORDER BY c.pool_at DESC, c.id DESC LIMIT 500",
        &[],
    )
    .await;
    let mut out = vec![];
    let mut cache: std::collections::HashMap<i64, bool> = std::collections::HashMap::new();
    for r in rows {
        if let Some(k) = &tim {
            let hay = format!("{} {} {}", vs(&r, "full_name"), vs(&r, "major"), vs(&r, "school")).to_lowercase();
            if !hay.contains(k) {
                continue;
            }
        }
        let camp = vi(&r, "campaign_id");
        let duoc = match cache.get(&camp) {
            Some(v) => *v,
            None => {
                let v = campaign_by(&svc, &u, camp).await.is_ok();
                cache.insert(camp, v);
                v
            }
        };
        if duoc {
            out.push(r);
        }
    }
    ok(json!({ "items": out }))
}

/// Chép hồ sơ từ kho nguồn sang một đợt đang mở.
pub(super) async fn pool_import(
    State(st): State<AppState>,
    Extension(svc): Svc,
    AuthUser(u): AuthUser,
    Path(id): Path<String>,
    h: HeaderMap,
    Json(b): Json<Value>,
) -> Out {
    guard_csrf(&h)?;
    let (c, a) = campaign_by(&svc, &u, pid(&id)?).await?;
    need_manage_cand(&a)?;
    not_locked(&c)?;
    if vs(&c, "status") == "finalized" {
        return Err(bad("Đợt đã xác định kết quả, không thêm ứng viên"));
    }
    let cid = vi(&c, "id");
    let ids = int_list(b.get("candidate_ids"));
    if ids.is_empty() {
        return Err(bad("Chưa chọn hồ sơ nào trong kho nguồn"));
    }
    if ids.len() > 100 {
        return Err(bad("Mỗi lần chép tối đa 100 hồ sơ"));
    }
    let cpos = vo(&b, "cpos_id").filter(|x| *x > 0);
    if let Some(p) = cpos {
        if one(&svc.db, "SELECT id FROM rc_campaign_positions WHERE id = ? AND campaign_id = ?", &[P::I(p), P::I(cid)]).await.is_none() {
            return Err(bad("Vị trí dự tuyển không thuộc đợt này"));
        }
    }
    let mut them = vec![];
    let mut bo_qua = vec![];
    for src in ids {
        let Some(x) = svc.candidate(src).await else {
            bo_qua.push(json!({ "id": src, "reason": "Không tìm thấy hồ sơ" }));
            continue;
        };
        if vi(&x, "pool") != 1 {
            bo_qua.push(json!({ "id": src, "reason": "Hồ sơ không nằm trong kho nguồn" }));
            continue;
        }
        // Lớp 2: phải được xem hồ sơ của ĐỢT GỐC thì mới chép được sang đợt mình quản lý.
        if campaign_by(&svc, &u, vi(&x, "campaign_id")).await.is_err() {
            bo_qua.push(json!({ "id": src, "name": vs(&x, "full_name"), "reason": "Bạn không được xem hồ sơ của đợt gốc" }));
            continue;
        }
        if vi(&x, "campaign_id") == cid {
            bo_qua.push(json!({ "id": src, "name": vs(&x, "full_name"), "reason": "Hồ sơ vốn đã thuộc đợt này" }));
            continue;
        }
        let trung = svc
            .find_duplicates(cid, &vs(&x, "full_name"), &vs(&x, "birth_date"), &vs(&x, "phone"), &vs(&x, "email"), 0)
            .await;
        if trung.iter().any(|d| d["same_campaign"] == true) {
            bo_qua.push(json!({ "id": src, "name": vs(&x, "full_name"), "reason": "Đợt này đã có hồ sơ trùng" }));
            continue;
        }
        let g = |k: &str| -> String { vs(&x, k) };
        let (bd, gd, ph, em, ad, ed, mj, sc, pc, nt, ca) =
            (g("birth_date"), g("gender"), g("phone"), g("email"), g("address"), g("education_level"), g("major"), g("school"), g("priority_code"), g("note"), g("consent_at"));
        let o = |v: &str| -> P { ps_(Some(v).filter(|x| !x.is_empty())) };
        let ten = vs(&x, "full_name");
        let cols: Vec<(&str, P)> = vec![
            ("campaign_id", P::I(cid)),
            ("cpos_id", cpos.map_or(P::N, P::I)),
            ("full_name", s(ten.clone())),
            ("birth_date", o(&bd)),
            ("gender", o(&gd)),
            ("phone", o(&ph)),
            ("email", o(&em)),
            ("address", o(&ad)),
            ("education_level", o(&ed)),
            ("major", o(&mj)),
            ("school", o(&sc)),
            ("priority_code", o(&pc)),
            ("note", o(&nt)),
            // Đồng ý lưu hồ sơ đã có từ đợt trước (điều kiện để vào kho), giữ nguyên mốc thời gian gốc.
            ("consent", P::I(1)),
            ("consent_at", o(&ca)),
            ("source", s("pool")),
            ("from_candidate_id", P::I(src)),
            ("round_seq", P::I(1)),
            ("status", s("active")),
            ("created_by", P::I(u.id)),
            ("created_at", t()),
            ("updated_at", t()),
        ];
        let new = insert(&svc.db, "rc_candidates", &cols).await?;
        svc.hist(Some(cid), Some(new), u.id, "create", &format!("chép từ kho ứng viên tiềm năng (hồ sơ gốc #{src})")).await;
        svc.audit(u.id, "recruit.candidate.from_pool", "rc_candidate", Some(new), &format!("Chép hồ sơ #{src} từ kho nguồn sang đợt {}", vs(&c, "code"))).await;
        emit(&st, "recruit.candidate.created", "rc_candidate", new, u.id);
        them.push(json!({ "id": new, "from": src, "name": vs(&x, "full_name") }));
    }
    ok(json!({ "added": them, "skipped": bo_qua }))
}
