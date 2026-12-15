//! `/api/gpmb/*` — handler. Khớp `server/modules/gpmb/routes.js`. Mọi quyền qua `Access` (kiểm ĐÚNG mã quyền, admin `*` không
//! tự có). Nhật ký chỉ ghi MÃ hồ sơ; sự kiện chỉ mang mã hồ sơ; thông báo không kèm tên/CCCD/điện thoại.

use super::*;
use crate::auth::AuthUser;
use crate::meetings::{guard_csrf, ok, Out};
use crate::recruit::{begin, commit, tx_exec, tx_insert, validate, Data, Field, T};
use crate::AppState;
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;

type Svc = Extension<GpmbService>;
type Qs = Query<HashMap<String, String>>;

const MONEY: T = T::Int(0, 1_000_000_000_000_000);
const AREA: T = T::Num(0.0, 1e9);

fn need(ok: bool, msg: &str) -> R<()> {
    if ok { Ok(()) } else { Err(forbidden(msg)) }
}
fn id_of(s: &str, label: &str) -> R<i64> {
    s.parse::<i64>().ok().filter(|n| *n >= 1).ok_or_else(|| not_found(&format!("Không tìm thấy {label}")))
}
fn view_guard(a: &Access) -> R<()> {
    need(a.can_view(), "Bạn không có quyền xem hồ sơ bồi thường, GPMB")
}
async fn case_or_404(svc: &GpmbService, id: i64) -> R<Value> {
    svc.get_case(id).await.ok_or_else(|| not_found("Không tìm thấy hồ sơ"))
}
/// Sự kiện nội bộ: chỉ id + mã hồ sơ + hành động (không PII).
fn emit_updated(st: &AppState, c: &Value, action: &str, actor: i64) {
    st.events.emit("gpmb.case.updated", json!({ "id": vi(c, "id"), "type": "gpmb.case", "title": vs(c, "code"), "code": vs(c, "code"), "action": action, "actor_id": actor }));
}
async fn log_case(svc: &GpmbService, uid: i64, action: &str, c: &Value, what: &str, fields: Option<Vec<String>>) {
    svc.audit(uid, &format!("gpmb.{action}"), "gpmb_case", Some(vi(c, "id")), &format!("{what} hồ sơ {}", vs(c, "code")), fields.map(|f| json!({ "fields": f }))).await;
}
fn truthy_body(b: &Value, k: &str) -> bool {
    b.get(k).is_some_and(truthy)
}
fn vn_num(n: i64) -> String {
    let s = n.abs().to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    if n < 0 { format!("-{out}") } else { out }
}
fn int_q(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|v| v.trim().parse::<i64>().ok()).filter(|n| *n != 0)
}
async fn touch(svc: &GpmbService, id: i64) {
    let _ = exec(&svc.db, "UPDATE gpmb_cases SET updated_at = ? WHERE id = ?", &[P::S(now_str()), P::I(id)]).await;
}
/// Ghi tuần tự khi kiểm tra rồi ghi (tránh hai yêu cầu song song cùng lọt qua giới hạn chi trả / trùng mã).
static WRITE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

// ── META ──────────────────────────────────────────────────────────────────────────────────────
pub(super) async fn meta(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let opts = svc.options().await;
    let has_ipm = svc.has_ipm().await;
    ok(json!({
        "perms": { "view": a.can_view(), "manage": a.manage_any(), "finance": a.has(PERM_FINANCE), "settings": a.can_settings(), "teams": a.mine, "restricted": opts.get("restrict_team").map_or(true, truthy) && !a.mine.is_empty() },
        "teams": svc.teams(&opts).await, "catalogs": svc.cats().await.all(), "options": opts,
        "projects": if has_ipm { svc.projects().await } else { vec![] },
        "kinds": map_of(CASE_KINDS), "statuses": map_of(CASE_STATUS), "recover_kinds": map_of(RECOVER_KINDS), "milestones": map_of(MILESTONES),
        "has_workflow": count(&svc.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'wf_jobs'", &[]).await > 0,
        "has_ipm": has_ipm, "today": today_str(),
    }))
}

// ── dữ liệu vào ───────────────────────────────────────────────────────────────────────────────
const CASE_SCHEMA: &[Field] = &[
    ("project_id", T::Int(-1_000_000_000_000, 1_000_000_000_000), true, "Dự án"),
    ("code", T::Str(40), false, "Mã hồ sơ"),
    ("kind", T::Enum(CASE_KINDS), false, "Loại đối tượng"),
    ("house_no", T::Str(50), false, "Số nhà"),
    ("street", T::Str(200), false, "Tên đường"),
    ("quarter", T::Str(50), false, "Khu phố"),
    ("ward", T::Str(50), false, "Phường"),
    ("map_sheet", T::Str(20), false, "Số tờ"),
    ("parcel_no", T::Str(20), false, "Số thửa"),
    ("land_type", T::Str(50), false, "Loại đất"),
    ("parcel_area", AREA, false, "Diện tích thửa"),
    ("recover_kind", T::Enum(RECOVER_KINDS), false, "Hình thức thu hồi"),
    ("recover_area", AREA, false, "Diện tích thu hồi"),
    ("legal_status", T::Str(50), false, "Tình trạng pháp lý"),
    ("assets_note", T::Str(2000), false, "Mô tả tài sản"),
    ("team_dept_id", T::Int(-1_000_000_000_000, 1_000_000_000_000), false, "Tổ phụ trách"),
    ("officer_id", T::Int(-1_000_000_000_000, 1_000_000_000_000), false, "Cán bộ phụ trách"),
    ("status", T::Enum(CASE_STATUS), false, "Trạng thái"),
    ("issue_type", T::Str(30), false, "Loại vướng mắc"),
    ("issue_note", T::Str(3000), false, "Nội dung vướng mắc"),
    ("note", T::Str(3000), false, "Ghi chú"),
    ("tdc_form", T::Str(30), false, "Hình thức tái định cư"),
    ("tdc_wish1", T::Str(300), false, "Nguyện vọng 1"),
    ("tdc_wish2", T::Str(300), false, "Nguyện vọng 2"),
    ("tdc_wish3", T::Str(300), false, "Nguyện vọng 3"),
    ("tdc_status", T::Str(30), false, "Trạng thái tái định cư"),
    ("tdc_decision_no", T::Str(100), false, "Số QĐ bố trí tái định cư"),
    ("tdc_decision_date", T::Date, false, "Ngày QĐ bố trí tái định cư"),
    ("tdc_handover_date", T::Date, false, "Ngày bàn giao tái định cư"),
    ("tdc_note", T::Str(2000), false, "Ghi chú tái định cư"),
    ("handover_status", T::Str(30), false, "Trạng thái bàn giao mặt bằng"),
    ("handover_date", T::Date, false, "Ngày bàn giao mặt bằng"),
    ("handover_record_no", T::Str(100), false, "Số biên bản bàn giao"),
    ("handover_area", AREA, false, "Diện tích đã bàn giao"),
    ("handover_note", T::Str(2000), false, "Ghi chú bàn giao"),
    ("enforce", T::Bool, false, ""),
    ("enforce_decision_no", T::Str(100), false, "Số QĐ cưỡng chế"),
    ("enforce_decision_date", T::Date, false, "Ngày QĐ cưỡng chế"),
    ("enforce_date", T::Date, false, "Ngày thực hiện cưỡng chế"),
    ("enforce_note", T::Str(2000), false, "Ghi chú cưỡng chế"),
];

/// `assets`: None = vắng; Some(json) = mảng mã đã khử trùng, tối đa 30.
fn assets_field(body: &Value) -> R<Option<String>> {
    match body.get("assets") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some("[]".into())),
        Some(Value::Array(a)) => {
            let mut seen: Vec<String> = vec![];
            for x in a {
                let t = match x {
                    Value::String(s) => s.clone(),
                    Value::Null => continue,
                    other => other.to_string(),
                };
                if !t.is_empty() && !seen.contains(&t) {
                    seen.push(t);
                }
            }
            seen.truncate(30);
            Ok(Some(json!(seen).to_string()))
        }
        Some(_) => Err(bad("Tài sản trên đất phải là danh sách")),
    }
}

struct Owner {
    full_name: String,
    role: Option<String>,
    id_number: Option<String>,
    phone: Option<String>,
    address: Option<String>,
}
fn owner_str(o: &Value, k: &str, label: &str, max: usize, required: bool, pat: Option<fn(&str) -> bool>) -> Result<Option<String>, String> {
    let Some(v) = o.get(k).filter(|v| !v.is_null()) else {
        return if required { Err(format!("{label} là bắt buộc")) } else { Ok(None) };
    };
    let t = match v {
        Value::String(s) => s.trim().to_string(),
        other => other.to_string(),
    };
    if required && t.is_empty() {
        return Err(format!("{label} là bắt buộc"));
    }
    if t.chars().count() > max {
        return Err(format!("{label} tối đa {max} ký tự"));
    }
    if let Some(p) = pat {
        if !t.is_empty() && !p(&t) {
            return Err(format!("{label} không đúng định dạng"));
        }
    }
    Ok(Some(t))
}
fn id_ok(s: &str) -> bool {
    (6..=20).contains(&s.chars().count()) && s.chars().all(|c| c.is_ascii_alphanumeric())
}
fn phone_ok(s: &str) -> bool {
    (6..=20).contains(&s.chars().count()) && s.chars().all(|c| c.is_ascii_digit() || "+ .()-".contains(c))
}
fn clean_owners(v: &Value) -> R<Vec<Owner>> {
    let Value::Array(list) = v else { return Err(bad("Danh sách chủ sử dụng không hợp lệ")) };
    if list.len() > 30 {
        return Err(bad("Tối đa 30 người sử dụng đất trên một hồ sơ"));
    }
    let mut out = vec![];
    for (i, o) in list.iter().enumerate() {
        let one = || -> Result<Owner, String> {
            let blank = |x: Option<String>| x.filter(|s| !s.is_empty());
            Ok(Owner {
                full_name: owner_str(o, "full_name", "Họ tên, tên tổ chức", 200, true, None)?.unwrap_or_default(),
                role: blank(owner_str(o, "role", "Vai trò", 30, false, None)?),
                id_number: blank(owner_str(o, "id_number", "Số CCCD, giấy tờ", 20, false, Some(id_ok))?),
                phone: blank(owner_str(o, "phone", "Số điện thoại", 20, false, Some(phone_ok))?),
                address: blank(owner_str(o, "address", "Địa chỉ liên hệ", 300, false, None)?),
            })
        };
        out.push(one().map_err(|m| bad(format!("Người thứ {}: {m}", i + 1)))?);
    }
    Ok(out)
}
async fn save_owners(tx: &mut sqlx::SqliteConnection, case_id: i64, owners: &[Owner]) -> R<()> {
    tx_exec(tx, "DELETE FROM gpmb_owners WHERE case_id = ?", &[P::I(case_id)]).await?;
    for (i, o) in owners.iter().enumerate() {
        let opt = |x: &Option<String>| x.as_ref().map_or(P::N, |s| P::S(s.clone()));
        tx_insert(
            tx,
            "gpmb_owners",
            &[
                ("case_id", P::I(case_id)), ("full_name", P::S(o.full_name.clone())), ("role", P::S(o.role.clone().unwrap_or_else(|| "owner".into()))),
                ("id_number", opt(&o.id_number)), ("phone", opt(&o.phone)), ("address", opt(&o.address)), ("sort_order", P::I(i as i64)),
            ],
        )
        .await?;
    }
    Ok(())
}

/// Kiểm tra nghiệp vụ của dữ liệu hồ sơ (dự án, Tổ, cán bộ, diện tích, trùng mã). `cur` = hồ sơ hiện tại khi sửa.
async fn check_case(svc: &GpmbService, data: &Data, cur: Option<&Value>) -> R<()> {
    let has_ipm = svc.has_ipm().await;
    if let Some(pid) = data.i("project_id") {
        if has_ipm && !svc.project_exists(pid).await {
            return Err(bad("Dự án không tồn tại"));
        }
    }
    if let Some(t) = data.i("team_dept_id").filter(|t| *t != 0) {
        if count(&svc.db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(t)]).await == 0 {
            return Err(bad("Tổ phụ trách không tồn tại"));
        }
    }
    if let Some(o) = data.i("officer_id").filter(|o| *o != 0) {
        if count(&svc.db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(o)]).await == 0 {
            return Err(bad("Cán bộ phụ trách không tồn tại"));
        }
    }
    let curf = |k: &str| cur.and_then(|c| c.get(k)).and_then(Value::as_f64);
    let ra = data.f("recover_area").or_else(|| if data.get("recover_area").is_some() { None } else { curf("recover_area") });
    let pa = data.f("parcel_area").or_else(|| if data.get("parcel_area").is_some() { None } else { curf("parcel_area") });
    if let (Some(ra), Some(pa)) = (ra, pa) {
        if ra != 0.0 && pa != 0.0 && ra > pa + 0.0001 {
            return Err(bad("Diện tích thu hồi không được lớn hơn diện tích thửa"));
        }
    }
    if let Some(code) = data.s("code").filter(|c| !c.is_empty()) {
        let pid = data.i("project_id").or_else(|| cur.map(|c| vi(c, "project_id"))).unwrap_or(0);
        let me = cur.map_or(0, |c| vi(c, "id"));
        let rows = all(&svc.db, "SELECT code FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ? AND id <> ?", &[P::I(pid), P::I(me)]).await;
        if rows.iter().any(|x| vs(x, "code").trim().to_lowercase() == code.trim().to_lowercase()) {
            return Err(conflict(&format!("Mã hồ sơ {code} đã có trong dự án")));
        }
    }
    Ok(())
}

/// Hồ sơ khác cùng dự án trùng tờ/thửa.
async fn dup_parcel(svc: &GpmbService, pid: i64, sheet: &str, parcel: &str, except: i64) -> Vec<String> {
    if sheet.is_empty() || parcel.is_empty() {
        return vec![];
    }
    all(
        &svc.db,
        "SELECT id, code FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ? AND lower(trim(map_sheet)) = lower(trim(?)) AND lower(trim(parcel_no)) = lower(trim(?)) AND id <> ?",
        &[P::I(pid), P::S(sheet.into()), P::S(parcel.into()), P::I(except)],
    )
    .await
    .iter()
    .map(|d| vs(d, "code"))
    .collect()
}
fn dup_error(msg: String, codes: Vec<String>) -> axum::response::Response {
    (StatusCode::CONFLICT, Json(json!({ "error": msg, "details": { "code": "DUP_PARCEL", "cases": codes } }))).into_response()
}
async fn next_code(svc: &GpmbService, pid: i64) -> String {
    let p = svc.project(pid).await;
    let prefix = format!("{}-", p.as_ref().map(|p| vs(p, "code")).filter(|c| !c.is_empty()).unwrap_or_else(|| "HS".into()));
    let rows = all(&svc.db, "SELECT code FROM gpmb_cases WHERE project_id = ? AND code LIKE ?", &[P::I(pid), P::S(format!("{prefix}%"))]).await;
    let max = rows.iter().filter_map(|x| leading_int(vs(x, "code").get(prefix.len()..).unwrap_or(""))).max().unwrap_or(0).max(0);
    format!("{prefix}{:04}", max + 1)
}

fn address_of(c: &Value, cats: &Cats) -> String {
    let ward = vs(c, "ward");
    [vs(c, "house_no"), vs(c, "street"), cats.name_of("quarters", &vs(c, "quarter")), if ward.is_empty() { String::new() } else { format!("phường {}", cats.name_of("wards", &ward)) }]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(", ")
}
async fn names_map(svc: &GpmbService, sql: &str, ids: &HashSet<i64>) -> HashMap<i64, String> {
    let mut m = HashMap::new();
    let ids: Vec<i64> = ids.iter().copied().filter(|i| *i != 0).collect();
    for part in ids.chunks(500) {
        let ps: Vec<P> = part.iter().map(|i| P::I(*i)).collect();
        for r in all(&svc.db, &format!("{sql} ({})", placeholders(part.len())), &ps).await {
            m.insert(vi(&r, "id"), vs(&r, "n"));
        }
    }
    m
}

// ── DANH SÁCH ─────────────────────────────────────────────────────────────────────────────────
pub(super) async fn list_cases(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let mut w: Vec<String> = vec!["c.deleted_at IS NULL".into()];
    let mut ps: Vec<P> = vec![];
    if let Some(p) = int_q(&q, "project_id") {
        w.push("c.project_id = ?".into());
        ps.push(P::I(p));
    }
    match q.get("team").map(String::as_str).unwrap_or("") {
        "mine" => {
            if !a.mine.is_empty() {
                w.push(format!("c.team_dept_id IN ({})", placeholders(a.mine.len())));
                ps.extend(a.mine.iter().map(|i| P::I(*i)));
            }
        }
        "none" => w.push("c.team_dept_id IS NULL".into()),
        t => {
            if let Some(t) = t.trim().parse::<i64>().ok().filter(|n| *n != 0) {
                w.push("c.team_dept_id = ?".into());
                ps.push(P::I(t));
            }
        }
    }
    if let Some(st) = q.get("status").filter(|s| !lookup(CASE_STATUS, s).is_empty()) {
        w.push("c.status = ?".into());
        ps.push(P::S(st.clone()));
    }
    if q.get("officer").map(String::as_str) == Some("me") {
        w.push("c.officer_id = ?".into());
        ps.push(P::I(u.id));
    }
    if let Some(s) = q.get("q").map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let like = format!("%{s}%");
        // Tìm theo họ tên chủ sử dụng chỉ dành cho cán bộ bồi thường (gpmb.manage): người chỉ xem không dò được tên.
        let by_owner = if a.manage_any() { " OR EXISTS (SELECT 1 FROM gpmb_owners o WHERE o.case_id = c.id AND o.full_name LIKE ?)" } else { "" };
        w.push(format!("(c.code LIKE ? OR c.street LIKE ? OR c.house_no LIKE ? OR (c.map_sheet || '/' || c.parcel_no) LIKE ?{by_owner})"));
        ps.extend((0..4).map(|_| P::S(like.clone())));
        if a.manage_any() {
            ps.push(P::S(like));
        }
    }
    let cases = all(&svc.db, &format!("SELECT c.* FROM gpmb_cases c WHERE {} ORDER BY c.project_id, c.code", w.join(" AND ")), &ps).await;
    let ids: Vec<i64> = cases.iter().map(|c| vi(c, "id")).collect();
    let (sm, pm) = (svc.step_map(&ids).await, svc.paid_map(&ids).await);
    let (cats, opts) = (svc.cats().await, svc.options().await);
    let list = cats.get("steps");
    let empty = HashMap::new();
    let mut rows: Vec<(Value, Value, i64)> = cases
        .into_iter()
        .map(|c| {
            let id = vi(&c, "id");
            let paid = pm.get(&id).copied().unwrap_or(0);
            let pr = progress_of(&c, sm.get(&id).unwrap_or(&empty), &list, paid);
            (c, pr, paid)
        })
        .collect();
    if let Some(m) = q.get("milestone") {
        let k = m.trim_start_matches('!');
        if !lookup(MILESTONES, k).is_empty() {
            let neg = m.starts_with('!');
            rows.retain(|(_, pr, _)| pr["milestones"].get(k).is_some_and(|v| !v.is_null()) != neg);
        }
    }
    if let Some(s) = q.get("step").filter(|s| !s.is_empty()) {
        rows.retain(|(_, pr, _)| if s == "_none" { pr["last_step"].is_null() } else { pr["last_step"].get("code").and_then(Value::as_str) == Some(s.as_str()) });
    }
    if q.get("overdue").map(String::as_str) == Some("1") {
        rows.retain(|(c, _, paid)| payment_overdue(c, *paid, &opts));
    }
    let size = int_q(&q, "size").unwrap_or(50).clamp(10, 500) as usize;
    let page = int_q(&q, "page").unwrap_or(1).max(1) as usize;
    let total = rows.len();
    let slice: Vec<&(Value, Value, i64)> = rows.iter().skip((page - 1) * size).take(size).collect();
    let slice_ids: Vec<i64> = slice.iter().map(|(c, _, _)| vi(c, "id")).collect();
    let om = svc.owners_of(&slice_ids).await;
    let pcodes = svc.project_codes(&slice.iter().map(|(c, _, _)| vi(c, "project_id")).collect()).await;
    let tnames = names_map(&svc, "SELECT id, name AS n FROM departments WHERE id IN", &slice.iter().map(|(c, _, _)| vi(c, "team_dept_id")).collect()).await;
    let unames = names_map(&svc, "SELECT id, full_name AS n FROM users WHERE id IN", &slice.iter().map(|(c, _, _)| vi(c, "officer_id")).collect()).await;
    let items: Vec<Value> = slice
        .iter()
        .map(|(c, pr, paid)| {
            let id = vi(c, "id");
            let (edit, pii) = (a.can_edit(c), a.can_pii(c));
            let blocked = vs(c, "status") == "blocked";
            let status_name = match lookup(CASE_STATUS, &vs(c, "status")) { "" => vs(c, "status"), n => n.to_string() };
            // stripSensitive: họ tên chủ sử dụng + địa chỉ chỉ trả cho cán bộ trong phạm vi Tổ.
            let owners_text = if pii { om.get(&id).map(|o| o.iter().map(|x| vs(x, "full_name")).collect::<Vec<_>>().join("; ")).unwrap_or_default() } else { String::new() };
            json!({
                "id": id, "code": vs(c, "code"), "project_id": vi(c, "project_id"), "project_code": pcodes.get(&vi(c, "project_id")).cloned().unwrap_or_default(),
                "kind": c["kind"], "kind_name": lookup(CASE_KINDS, &vs(c, "kind")),
                "owners_text": owners_text, "address": (if pii { address_of(c, &cats) } else { String::new() }),
                "map_sheet": c["map_sheet"], "parcel_no": c["parcel_no"], "land_type_name": cats.name_of("land_types", &vs(c, "land_type")),
                "recover_kind": c["recover_kind"], "recover_area": c["recover_area"],
                "team_dept_id": c["team_dept_id"], "team_name": tnames.get(&vi(c, "team_dept_id")).cloned().unwrap_or_default(),
                "officer_id": c["officer_id"], "officer_name": unames.get(&vi(c, "officer_id")).cloned().unwrap_or_default(),
                "status": c["status"], "status_name": status_name,
                "issue_type_name": (if blocked { cats.name_of("issue_types", &vs(c, "issue_type")) } else { String::new() }),
                "last_step": pr["last_step"], "next_step": pr["next_step"], "pct": pr["pct"], "milestones": pr["milestones"],
                "overdue_payment": payment_overdue(c, *paid, &opts), "can_edit": edit, "pii_hidden": !pii,
            })
        })
        .collect();
    ok(json!({ "total": total, "page": page, "size": size, "items": items }))
}

// ── CHI TIẾT ──────────────────────────────────────────────────────────────────────────────────
pub(super) async fn get_case(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    let cid = vi(&c, "id");
    let (pii, money_ok) = (a.can_pii(&c), a.can_money(&c));
    let cats = svc.cats().await;
    let opts = svc.options().await;
    let owners: Vec<Value> = all(&svc.db, "SELECT * FROM gpmb_owners WHERE case_id = ? ORDER BY sort_order, id", &[P::I(cid)])
        .await
        .into_iter()
        .enumerate()
        .map(|(i, o)| {
            let mut x = json!({ "id": o["id"], "role": o["role"], "role_name": cats.name_of("owner_roles", &vs(&o, "role")) });
            if pii {
                x["full_name"] = o["full_name"].clone();
                x["id_number"] = o["id_number"].clone();
                x["phone"] = o["phone"].clone();
                x["address"] = o["address"].clone();
            } else {
                // stripSensitive: không tên, không CCCD/điện thoại/địa chỉ; chỉ cho biết có hay không.
                x["full_name"] = json!(format!("Chủ sử dụng {}", i + 1));
                x["has_id_number"] = json!(!vs(&o, "id_number").is_empty());
                x["has_phone"] = json!(!vs(&o, "phone").is_empty());
            }
            x
        })
        .collect();
    let (mut done, mut notes) = (HashMap::new(), HashMap::new());
    for s in all(&svc.db, "SELECT * FROM gpmb_case_steps WHERE case_id = ?", &[P::I(cid)]).await {
        if !vs(&s, "done_date").is_empty() {
            done.insert(vs(&s, "step_key"), vs(&s, "done_date"));
        }
        if !vs(&s, "note").is_empty() {
            notes.insert(vs(&s, "step_key"), vs(&s, "note"));
        }
    }
    let payments = if money_ok {
        Some(all(&svc.db, "SELECT p.*, u.full_name AS created_by_name FROM gpmb_payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.case_id = ? AND p.deleted_at IS NULL ORDER BY p.pay_date, p.id", &[P::I(cid)]).await)
    } else {
        None
    };
    let paid = match &payments {
        Some(p) => p.iter().map(|x| vi(x, "amount")).sum(),
        None => svc.paid_map(&[cid]).await.get(&cid).copied().unwrap_or(0),
    };
    let steps = cats.get("steps");
    let pr = progress_of(&c, &done, &steps, paid);
    let mut out = c.clone();
    out["assets"] = serde_json::from_str::<Value>(&vs(&c, "assets")).ok().filter(Value::is_array).unwrap_or_else(|| json!([]));
    out["project"] = svc.project(vi(&c, "project_id")).await.unwrap_or(Value::Null);
    out["address"] = json!(if pii { address_of(&c, &cats) } else { String::new() });
    if !pii {
        out["house_no"] = Value::Null;
        out["street"] = Value::Null;
    }
    let name_or = |t: Table, k: &str| -> Value { let n = lookup(t, k); json!(if n.is_empty() { k.to_string() } else { n.to_string() }) };
    out["kind_name"] = json!(lookup(CASE_KINDS, &vs(&c, "kind")));
    out["status_name"] = name_or(CASE_STATUS, &vs(&c, "status"));
    for (f, key, col) in [
        ("land_type_name", "land_types", "land_type"), ("legal_status_name", "legal_statuses", "legal_status"), ("quarter_name", "quarters", "quarter"),
        ("ward_name", "wards", "ward"), ("tdc_form_name", "tdc_forms", "tdc_form"), ("tdc_status_name", "tdc_statuses", "tdc_status"),
        ("handover_status_name", "handover_statuses", "handover_status"), ("issue_type_name", "issue_types", "issue_type"),
    ] {
        out[f] = json!(cats.name_of(key, &vs(&c, col)));
    }
    out["team_name"] = json!(svc.team_name(c["team_dept_id"].as_i64()).await);
    out["officer_name"] = json!(svc.user_name(c["officer_id"].as_i64()).await);
    out["created_by_name"] = json!(svc.user_name(c["created_by"].as_i64()).await);
    out["owners"] = json!(owners);
    out["steps"] = json!(steps.iter().map(|s| {
        let k = vs(s, "code");
        let mut o = s.clone();
        o["done_date"] = done.get(&k).map_or(Value::Null, |d| json!(d));
        o["note"] = notes.get(&k).map_or(Value::Null, |d| json!(d));
        o
    }).collect::<Vec<_>>());
    out["progress"] = pr;
    out["overdue_payment"] = json!(payment_overdue(&c, paid, &opts));
    out["perms"] = json!({ "edit": a.can_edit(&c), "pii": pii, "money": money_ok, "pay": a.can_pay(&c) });
    if money_ok {
        let plan = plan_total(&c);
        out["plan_total"] = json!(plan);
        out["payments"] = json!(payments.unwrap_or_default());
        out["paid_total"] = json!(paid);
        out["remaining"] = json!(plan - paid);
    } else {
        for k in ["comp_land", "comp_assets", "comp_support", "comp_bonus"] {
            out[k] = Value::Null;
        }
        out["money_hidden"] = json!(true);
    }
    if !pii {
        out["owners_pii_hidden"] = json!(true);
    }
    // Liên kết phiếu quy trình bồi thường.
    if let Some(jid) = c["workflow_job_id"].as_i64().filter(|j| *j != 0) {
        out["workflow"] = match one(&svc.db, "SELECT * FROM wf_jobs WHERE id = ?", &[P::I(jid)]).await {
            Some(j) => {
                let can = crate::workflow::WorkflowService::new(svc.db.clone()).can_view(&u, &j).await;
                let step = match j["current_step_id"].as_i64().filter(|s| *s != 0) {
                    Some(s) => one(&svc.db, "SELECT name FROM wf_steps WHERE id = ?", &[P::I(s)]).await.map(|r| json!(vs(&r, "name"))),
                    None => None,
                };
                json!({ "id": j["id"], "code": j["code"], "counter_no": j["counter_no"], "status": j["status"], "step_name": step.unwrap_or(Value::Null), "can_view": can, "title": if can { j["title"].clone() } else { Value::Null } })
            }
            None => json!({ "id": jid, "missing": true }),
        };
    }
    out["file_count"] = json!(count(&svc.db, "SELECT COUNT(*) FROM files WHERE entity = 'gpmb_case' AND entity_id = ? AND deleted_at IS NULL", &[P::I(cid)]).await);
    ok(out)
}

// ── THÊM / SỬA / XÓA ──────────────────────────────────────────────────────────────────────────
async fn notify_assigned(svc: &GpmbService, c: &Value, officer: i64, actor: i64) {
    let p = svc.project(vi(c, "project_id")).await;
    let title = format!("Bạn được giao phụ trách hồ sơ bồi thường {}{}", vs(c, "code"), p.map(|p| format!(" (dự án {})", vs(&p, "code"))).unwrap_or_default());
    svc.notify(officer, "gpmb.assigned", &title, &format!("/gpmb/cases/{}", vi(c, "id")), "gpmb_case", vi(c, "id"), actor).await;
}

pub(super) async fn create_case(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    need(a.manage_any(), "Chỉ cán bộ bồi thường (quyền gpmb.manage) được thêm hồ sơ")?;
    let mut data = validate(&b, CASE_SCHEMA, false)?;
    let assets = assets_field(&b)?;
    check_case(&svc, &data, None).await?;
    let owners = clean_owners(b.get("owners").unwrap_or(&json!([])))?;
    if owners.is_empty() {
        return Err(bad("Cần nhập ít nhất một chủ sử dụng"));
    }
    // Cán bộ thuộc đúng một Tổ: hồ sơ mặc định thuộc Tổ mình.
    if data.i("team_dept_id").unwrap_or(0) == 0 && a.mine.len() == 1 {
        data.set("team_dept_id", P::I(a.mine[0]));
    }
    let pid = data.i("project_id").unwrap_or(0);
    let _g = WRITE_LOCK.lock().await;
    let dups = dup_parcel(&svc, pid, &data.s("map_sheet").unwrap_or_default(), &data.s("parcel_no").unwrap_or_default(), 0).await;
    if !dups.is_empty() && !truthy_body(&b, "allow_duplicate_parcel") {
        return Err(dup_error(format!("Tờ {}, thửa {} đã có trong hồ sơ {} của dự án", data.s("map_sheet").unwrap_or_default(), data.s("parcel_no").unwrap_or_default(), dups.join(", ")), dups));
    }
    if data.s("code").unwrap_or_default().is_empty() {
        data.set("code", P::S(next_code(&svc, pid).await));
    }
    let t = now_str();
    let mut cols: Vec<(&'static str, P)> = vec![("kind", P::S("household".into())), ("status", P::S("open".into())), ("assets", P::S("[]".into())), ("enforce", P::I(0))];
    for (k, v) in data.0 {
        if matches!(v, P::N) && ["kind", "status", "enforce"].contains(&k) {
            continue; // cột NOT NULL: giữ mặc định
        }
        cols.retain(|(c, _)| *c != k);
        cols.push((k, v));
    }
    if let Some(j) = assets {
        cols.retain(|(c, _)| *c != "assets");
        cols.push(("assets", P::S(j)));
    }
    cols.extend([("created_by", P::I(u.id)), ("created_at", P::S(t.clone())), ("updated_at", P::S(t))]);
    let mut tx = begin(&svc.db).await?;
    let id = tx_insert(&mut tx, "gpmb_cases", &cols).await?;
    save_owners(&mut tx, id, &owners).await?;
    commit(tx).await?;
    let c = svc.get_case(id).await.unwrap_or(Value::Null);
    log_case(&svc, u.id, "case.create", &c, "Thêm", None).await;
    emit_updated(&st, &c, "created", u.id);
    if let Some(o) = c["officer_id"].as_i64().filter(|o| *o != 0 && *o != u.id) {
        notify_assigned(&svc, &c, o, u.id).await;
    }
    ok(json!({ "id": id, "code": vs(&c, "code") }))
}

pub(super) async fn update_case(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền cập nhật hồ sơ này (ngoài phạm vi Tổ phụ trách hoặc chưa được cấp quyền)")?;
    let mut data = validate(&b, CASE_SCHEMA, true)?;
    let assets = assets_field(&b)?;
    check_case(&svc, &data, Some(&c)).await?;
    if let Some(p) = data.i("project_id") {
        if p != vi(&c, "project_id") && !a.can_settings() {
            return Err(forbidden("Chỉ cán bộ bồi thường được chuyển hồ sơ sang dự án khác"));
        }
    }
    if data.s("status").as_deref() == Some("blocked") && data.s("issue_type").unwrap_or_default().is_empty() && vs(&c, "issue_type").is_empty() {
        data.set("issue_type", P::S("KHAC".into()));
    }
    let owners = match b.get("owners") {
        Some(v) => {
            let o = clean_owners(v)?;
            if o.is_empty() {
                return Err(bad("Cần ít nhất một chủ sử dụng"));
            }
            Some(o)
        }
        None => None,
    };
    let _g = WRITE_LOCK.lock().await;
    let moved = ["map_sheet", "parcel_no", "project_id"].iter().any(|k| data.get(k).is_some());
    if moved && !truthy_body(&b, "allow_duplicate_parcel") {
        let sheet = data.s("map_sheet").unwrap_or_else(|| if data.get("map_sheet").is_some() { String::new() } else { vs(&c, "map_sheet") });
        let parcel = data.s("parcel_no").unwrap_or_else(|| if data.get("parcel_no").is_some() { String::new() } else { vs(&c, "parcel_no") });
        let dups = dup_parcel(&svc, data.i("project_id").unwrap_or(vi(&c, "project_id")), &sheet, &parcel, vi(&c, "id")).await;
        if !dups.is_empty() {
            return Err(dup_error(format!("Tờ {sheet}, thửa {parcel} đã có trong hồ sơ {}", dups.join(", ")), dups));
        }
    }
    if data.s("code").is_some_and(|c| c.is_empty()) {
        data.0.retain(|(k, _)| *k != "code");
    }
    if data.s("handover_date").is_some() && data.get("handover_status").is_none() && vs(&c, "handover_status").is_empty() {
        data.set("handover_status", P::S("TB".into()));
    }
    let mut fields: Vec<String> = data.0.iter().map(|(k, _)| k.to_string()).collect();
    let mut cols: Vec<(&'static str, P)> = data.0;
    if let Some(j) = assets {
        cols.retain(|(k, _)| *k != "assets");
        cols.push(("assets", P::S(j)));
        fields.push("assets".into());
    }
    cols.retain(|(k, v)| !(matches!(v, P::N) && ["kind", "status", "enforce", "project_id", "assets"].contains(k)));
    cols.push(("updated_at", P::S(now_str())));
    let cid = vi(&c, "id");
    let mut tx = begin(&svc.db).await?;
    let sets = cols.iter().map(|(k, _)| format!("{k} = ?")).collect::<Vec<_>>().join(", ");
    let mut ps: Vec<P> = cols.iter().map(|(_, v)| v.clone()).collect();
    ps.push(P::I(cid));
    tx_exec(&mut tx, &format!("UPDATE gpmb_cases SET {sets} WHERE id = ?"), &ps).await?;
    if let Some(o) = &owners {
        save_owners(&mut tx, cid, o).await?;
        fields.push("owners".into());
    }
    commit(tx).await?;
    let after = svc.get_case(cid).await.unwrap_or(Value::Null);
    log_case(&svc, u.id, "case.update", &after, "Cập nhật", Some(fields)).await;
    emit_updated(&st, &after, "updated", u.id);
    if let Some(o) = after["officer_id"].as_i64().filter(|o| *o != 0 && *o != u.id && Some(*o) != c["officer_id"].as_i64()) {
        notify_assigned(&svc, &after, o, u.id).await;
    }
    ok(json!({ "ok": true }))
}

pub(super) async fn delete_case(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền xóa hồ sơ này")?;
    if count(&svc.db, "SELECT COUNT(*) FROM gpmb_payments WHERE case_id = ? AND deleted_at IS NULL", &[P::I(vi(&c, "id"))]).await > 0 {
        return Err(bad("Hồ sơ đã có chi trả — không xóa được. Chuyển trạng thái sang “Dừng, bảo lưu” nếu cần."));
    }
    let t = now_str();
    exec(&svc.db, "UPDATE gpmb_cases SET deleted_at = ?, updated_at = ? WHERE id = ?", &[P::S(t.clone()), P::S(t), P::I(vi(&c, "id"))]).await?;
    log_case(&svc, u.id, "case.delete", &c, "Xóa", None).await;
    emit_updated(&st, &c, "deleted", u.id);
    ok(json!({ "ok": true }))
}

// ── TIẾN TRÌNH, PHƯƠNG ÁN, CHI TRẢ ────────────────────────────────────────────────────────────
pub(super) async fn put_step(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path((id, key)): Path<(String, String)>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền cập nhật tiến trình hồ sơ này")?;
    let Some(step) = svc.cats().await.get("steps").into_iter().find(|s| vs(s, "code") == key) else { return Err(not_found("Bước không có trong danh mục")) };
    let d = validate(&b, &[("done_date", T::Date, false, "Ngày hoàn thành"), ("note", T::Str(2000), false, "Ghi chú")], false)?;
    let done = d.s("done_date").filter(|s| !s.is_empty());
    if done.as_deref().is_some_and(|x| x > today_str().as_str()) {
        return Err(bad("Ngày hoàn thành không được sau ngày hôm nay"));
    }
    let cid = vi(&c, "id");
    let note = d.s("note").filter(|s| !s.is_empty());
    exec(
        &svc.db,
        "INSERT INTO gpmb_case_steps (case_id, step_key, done_date, note, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(case_id, step_key) DO UPDATE SET done_date = excluded.done_date, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
        &[P::I(cid), P::S(key), done.clone().map_or(P::N, P::S), note.map_or(P::N, P::S), P::I(u.id), P::S(now_str())],
    )
    .await?;
    touch(&svc, cid).await;
    let no = vs(&step, "no");
    log_case(&svc, u.id, "case.step", &c, &format!("{} bước “{}{}”,", if done.is_some() { "Hoàn thành" } else { "Bỏ hoàn thành" }, if no.is_empty() { String::new() } else { format!("{no} ") }, vs(&step, "name")), None).await;
    emit_updated(&st, &c, "step", u.id);
    ok(json!({ "ok": true }))
}

pub(super) async fn put_plan(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền cập nhật phương án của hồ sơ này")?;
    let d = validate(
        &b,
        &[
            ("comp_land", MONEY, false, "Bồi thường về đất"), ("comp_assets", MONEY, false, "Bồi thường tài sản"), ("comp_support", MONEY, false, "Hỗ trợ"),
            ("comp_bonus", MONEY, false, "Thưởng tiến độ"), ("plan_decision_no", T::Str(100), false, "Số quyết định phê duyệt phương án"),
            ("plan_decision_date", T::Date, false, "Ngày quyết định phê duyệt"), ("plan_note", T::Str(2000), false, "Ghi chú phương án"),
        ],
        true,
    )?;
    if d.s("plan_decision_date").is_some_and(|x| x > today_str()) {
        return Err(bad("Ngày quyết định không được sau ngày hôm nay"));
    }
    let fields: Vec<String> = d.0.iter().map(|(k, _)| k.to_string()).collect();
    let mut cols = d.0;
    cols.push(("updated_at", P::S(now_str())));
    crate::recruit::update(&svc.db, "gpmb_cases", vi(&c, "id"), &cols).await?;
    log_case(&svc, u.id, "case.plan", &c, "Cập nhật phương án bồi thường", Some(fields)).await;
    emit_updated(&st, &c, "plan", u.id);
    ok(json!({ "ok": true }))
}

pub(super) async fn add_payment(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_pay(&c), "Bạn không có quyền ghi nhận chi trả")?;
    let d = validate(
        &b,
        &[
            ("pay_date", T::Date, true, "Ngày chi trả"), ("amount", T::Int(1, 1_000_000_000_000_000), true, "Số tiền"),
            ("voucher_no", T::Str(100), false, "Số chứng từ"), ("content", T::Str(1000), false, "Nội dung"),
        ],
        false,
    )?;
    let (pay_date, amount) = (d.s("pay_date").unwrap_or_default(), d.i("amount").unwrap_or(0));
    if pay_date > today_str() {
        return Err(bad("Ngày chi trả không được sau ngày hôm nay"));
    }
    let cid = vi(&c, "id");
    let _g = WRITE_LOCK.lock().await;
    let plan = plan_total(&c);
    let paid = svc.paid_map(&[cid]).await.get(&cid).copied().unwrap_or(0);
    if plan > 0 && paid + amount > plan {
        return Err(bad(format!("Tổng chi trả vượt giá trị phương án được duyệt (còn lại {} đồng)", vn_num(plan - paid))));
    }
    let opt = |k: &str| d.s(k).filter(|s| !s.is_empty()).map_or(P::N, P::S);
    let pid = tx_insert_pool(
        &svc.db,
        "gpmb_payments",
        &[("case_id", P::I(cid)), ("pay_date", P::S(pay_date)), ("amount", P::I(amount)), ("voucher_no", opt("voucher_no")), ("content", opt("content")), ("created_by", P::I(u.id)), ("created_at", P::S(now_str()))],
    )
    .await?;
    touch(&svc, cid).await;
    log_case(&svc, u.id, "case.payment", &c, "Ghi nhận chi trả", None).await;
    emit_updated(&st, &c, "payment", u.id);
    ok(json!({ "id": pid }))
}
async fn tx_insert_pool(db: &SqlitePool, table: &str, cols: &[(&str, P)]) -> R<i64> {
    crate::recruit::insert(db, table, cols).await
}

pub(super) async fn delete_payment(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(pid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let pid = id_of(&pid, "lần chi trả")?;
    let Some(p) = one(&svc.db, "SELECT * FROM gpmb_payments WHERE id = ? AND deleted_at IS NULL", &[P::I(pid)]).await else { return Err(not_found("Không tìm thấy lần chi trả")) };
    let c = case_or_404(&svc, vi(&p, "case_id")).await?;
    need(a.can_pay(&c), "Bạn không có quyền xóa chi trả")?;
    exec(&svc.db, "UPDATE gpmb_payments SET deleted_at = ? WHERE id = ?", &[P::S(now_str()), P::I(pid)]).await?;
    log_case(&svc, u.id, "case.payment_delete", &c, "Xóa một lần chi trả của", None).await;
    emit_updated(&st, &c, "payment", u.id);
    ok(json!({ "ok": true }))
}

// ── PHIẾU QUY TRÌNH, TỆP HỒ SƠ ────────────────────────────────────────────────────────────────
pub(super) async fn put_workflow(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền cập nhật hồ sơ này")?;
    let d = validate(&b, &[("job_id", T::Int(-1_000_000_000_000, 1_000_000_000_000), false, "Phiếu quy trình")], false)?;
    let job_id = d.i("job_id").filter(|j| *j != 0);
    if let Some(j) = job_id {
        let Some(job) = one(&svc.db, "SELECT * FROM wf_jobs WHERE id = ? AND deleted_at IS NULL", &[P::I(j)]).await else { return Err(bad("Phiếu quy trình không tồn tại")) };
        if !crate::workflow::WorkflowService::new(svc.db.clone()).can_view(&u, &job).await {
            return Err(forbidden("Bạn không xem được phiếu quy trình này"));
        }
    }
    exec(&svc.db, "UPDATE gpmb_cases SET workflow_job_id = ?, updated_at = ? WHERE id = ?", &[job_id.map_or(P::N, P::I), P::S(now_str()), P::I(vi(&c, "id"))]).await?;
    log_case(&svc, u.id, "case.workflow", &c, if job_id.is_some() { "Liên kết phiếu quy trình với" } else { "Bỏ liên kết phiếu quy trình của" }, None).await;
    emit_updated(&st, &c, "workflow", u.id);
    ok(json!({ "ok": true }))
}

pub(super) async fn attach_files(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền đính kèm tệp vào hồ sơ này")?;
    let ids: Vec<i64> = b
        .get("file_ids")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok()))).filter(|n| *n > 0).take(50).collect())
        .unwrap_or_default();
    if ids.is_empty() {
        return Err(bad("Chưa chọn tệp"));
    }
    let mut ps = vec![P::S("gpmb_case".into()), P::I(vi(&c, "id")), P::I(u.id)];
    ps.extend(ids.iter().map(|i| P::I(*i)));
    let n = exec(
        &svc.db,
        &format!("UPDATE files SET entity = ?, entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id IN ({})", placeholders(ids.len())),
        &ps,
    )
    .await?;
    log_case(&svc, u.id, "case.files", &c, &format!("Đính kèm {n} tệp vào"), None).await;
    ok(json!({ "attached": n }))
}

pub(super) async fn delete_file(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, fid)): Path<(String, String)>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let c = case_or_404(&svc, id_of(&id, "hồ sơ")?).await?;
    need(a.can_edit(&c), "Bạn không có quyền xóa tệp của hồ sơ này")?;
    let fid = id_of(&fid, "tệp")?;
    let Some(f) = one(&svc.db, "SELECT id FROM files WHERE id = ? AND entity = 'gpmb_case' AND entity_id = ? AND deleted_at IS NULL", &[P::I(fid), P::I(vi(&c, "id"))]).await else { return Err(not_found("Không tìm thấy tệp")) };
    // Tệp đang trình ký (khóa) không xóa được — kể cả quản trị.
    for tbl in ["req_locked_files", "wf_locked_files"] {
        let exists = count(&svc.db, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?", &[P::S(tbl.into())]).await > 0;
        if exists && count(&svc.db, &format!("SELECT COUNT(*) FROM {tbl} WHERE file_id = ?"), &[P::I(vi(&f, "id"))]).await > 0 {
            return Err(forbidden("Tệp đã khóa để trình ký, không xóa được"));
        }
    }
    exec(&svc.db, "UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?", &[P::S(now_str()), P::I(u.id), P::I(vi(&f, "id"))]).await?;
    log_case(&svc, u.id, "case.file_delete", &c, "Xóa một tệp của", None).await;
    ok(json!({ "ok": true }))
}

// ── BÁO CÁO TIẾN ĐỘ ───────────────────────────────────────────────────────────────────────────
fn pct(a: f64, b: f64) -> f64 {
    if b != 0.0 { (a / b * 1000.0).round() / 10.0 } else { 0.0 }
}
fn decorate_report(x: &Value, money: bool, issue_names: &HashMap<String, String>) -> Value {
    let mut o = x.clone();
    let f = |k: &str| x.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    o["area_pct"] = json!(pct(f("area_handed"), f("area_total")));
    o["handed_pct"] = json!(pct(f("handed"), f("total")));
    o["issues_text"] = json!(x["by_issue"].as_object().map(|m| m.iter().map(|(k, n)| format!("{}: {}", issue_names.get(k).unwrap_or(k), n)).collect::<Vec<_>>().join("; ")).unwrap_or_default());
    if !money {
        if let Some(m) = o.as_object_mut() {
            m.remove("plan_total");
            m.remove("paid_amount");
        }
    }
    o
}

pub(super) async fn report(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<AppState>, Query(q): Qs, req: axum::extract::Request) -> Out {
    // Xuất Excel dựng ở Node (có bộ dựng workbook; Node tự kiểm quyền như cũ).
    if q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx") {
        let a = svc.access(&u).await;
        view_guard(&a)?;
        return Ok(crate::proxy::proxy_handler(State(st), req).await);
    }
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let money = a.report_money();
    let pid = int_q(&q, "project_id");
    let project_ids: Vec<i64> = match pid {
        Some(p) => vec![p],
        None => all(&svc.db, "SELECT DISTINCT project_id FROM gpmb_cases WHERE deleted_at IS NULL ORDER BY project_id", &[]).await.iter().map(|x| vi(x, "project_id")).collect(),
    };
    let cats = svc.cats().await;
    let issue_names: HashMap<String, String> = cats.get("issue_types").iter().map(|x| (vs(x, "code"), vs(x, "name"))).collect();
    let mut rows = vec![];
    for id in &project_ids {
        let p = svc.project(*id).await;
        let mut s = svc.stats("c.project_id = ?", &[P::I(*id)]).await;
        s["project_id"] = json!(id);
        s["project"] = json!(p.map(|p| format!("{}: {}", vs(&p, "code"), vs(&p, "name"))).unwrap_or_else(|| format!("Dự án #{id}")));
        rows.push(decorate_report(&s, money, &issue_names));
    }
    let mut team_rows = vec![];
    if let Some(pid) = pid {
        for r in all(&svc.db, "SELECT DISTINCT team_dept_id FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ?", &[P::I(pid)]).await {
            let tid = r["team_dept_id"].as_i64().filter(|t| *t != 0);
            let mut s = match tid {
                Some(t) => svc.stats("c.project_id = ? AND c.team_dept_id = ?", &[P::I(pid), P::I(t)]).await,
                None => svc.stats("c.project_id = ? AND c.team_dept_id IS NULL", &[P::I(pid)]).await,
            };
            s["team_id"] = tid.map_or(Value::Null, |t| json!(t));
            s["team"] = json!(if tid.is_some() { svc.team_name(tid).await } else { "Chưa phân Tổ".to_string() });
            team_rows.push(decorate_report(&s, money, &issue_names));
        }
    }
    let mut total = Map::new();
    let sum_keys = ["total", "counted", "listed", "approved", "paid", "handed", "blocked", "area_total", "area_handed", "recovered_decision", "overdue_payment"];
    for k in sum_keys.iter().chain(if money { ["plan_total", "paid_amount"].iter() } else { [].iter() }) {
        let n: f64 = rows.iter().map(|x| x.get(*k).and_then(Value::as_f64).unwrap_or(0.0)).sum();
        total.insert(k.to_string(), if k.starts_with("area") { json!(round1(n)) } else { json!(n as i64) });
    }
    let (at, ah) = (total["area_total"].as_f64().unwrap_or(0.0), total["area_handed"].as_f64().unwrap_or(0.0));
    total.insert("area_pct".into(), json!(pct(ah, at)));
    let mut cols: Vec<(&str, &str, bool)> = vec![
        ("project", "Dự án", false), ("total", "Tổng hồ sơ", true), ("counted", "Đã kiểm đếm", true), ("listed", "Đã niêm yết dự thảo", true),
        ("approved", "Đã phê duyệt phương án", true), ("paid", "Đã chi trả (hồ sơ)", true),
    ];
    if money {
        cols.extend([("plan_total", "Giá trị phương án được duyệt (đồng)", true), ("paid_amount", "Số tiền đã chi trả (đồng)", true)]);
    }
    cols.extend([
        ("recovered_decision", "Đã có QĐ thu hồi đất", true), ("handed", "Đã bàn giao mặt bằng (hồ sơ)", true), ("area_handed", "Diện tích đã bàn giao (m²)", true),
        ("area_total", "Tổng diện tích thu hồi (m²)", true), ("area_pct", "Tỷ lệ diện tích đã bàn giao (%)", true), ("blocked", "Hồ sơ vướng mắc", true),
        ("issues_text", "Phân loại vướng mắc", false), ("overdue_payment", "Quá hạn chi trả", true),
    ]);
    let columns: Vec<Value> = cols.iter().map(|(k, l, num)| if *num { json!({ "key": k, "label": l, "type": "number" }) } else { json!({ "key": k, "label": l }) }).collect();
    ok(json!({ "rows": rows, "teams": team_rows, "total": Value::Object(total), "money": money, "columns": columns, "generated_at": now_str() }))
}

// ── CẤU HÌNH ──────────────────────────────────────────────────────────────────────────────────
pub(super) async fn get_settings(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let cats = svc.cats().await;
    let opts = svc.options().await;
    let described: Vec<Value> = CATS
        .iter()
        .map(|d| json!({ "key": d.key, "label": d.label, "basis": d.basis, "stepList": d.step_list, "items": cats.get(d.key), "customized": cats.customized(d.key) }))
        .collect();
    ok(json!({
        "catalogs": described, "options": opts, "options_basis": config::options_basis(), "milestones": map_of(MILESTONES), "teams": svc.teams(&opts).await,
        "departments": all(&svc.db, "SELECT id, code, name, parent_id FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, id", &[]).await,
        "can_edit": a.can_settings(),
    }))
}

fn rand_code() -> String {
    let mut b = [0u8; 6];
    let _ = getrandom::fill(&mut b);
    let chars: String = b.iter().map(|x| char::from_digit((*x % 36) as u32, 36).unwrap_or('0')).collect();
    format!("s{chars}")
}

pub(super) async fn put_catalog(Extension(svc): Svc, AuthUser(u): AuthUser, Path(key): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    need(a.can_settings(), "Bạn không có quyền sửa danh mục")?;
    let Some(def) = CATS.iter().find(|d| d.key == key) else { return Err(not_found("Không có danh mục này")) };
    let items = b.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    if items.is_empty() {
        return Err(bad("Danh mục phải có ít nhất một mục"));
    }
    if items.len() > 200 {
        return Err(bad("Danh mục tối đa 200 mục"));
    }
    let take = |it: &Value, k: &str, n: usize| -> String { it.get(k).map(|v| match v { Value::String(s) => s.trim().to_string(), Value::Null => String::new(), o => o.to_string() }).unwrap_or_default().chars().take(n).collect::<String>().trim().to_string() };
    let mut seen: HashSet<String> = HashSet::new();
    let mut clean: Vec<Value> = vec![];
    for (i, it) in items.iter().enumerate() {
        let mut code = take(it, "code", 30);
        let name = take(it, "name", 300);
        if name.is_empty() {
            return Err(bad(format!("Dòng {}: cần nhập tên", i + 1)));
        }
        if code.is_empty() {
            if !def.step_list {
                return Err(bad(format!("Dòng {}: cần nhập mã", i + 1)));
            }
            loop {
                code = rand_code();
                if !seen.contains(&code) {
                    break;
                }
            }
        }
        if !seen.insert(code.to_lowercase()) {
            return Err(bad(format!("Mã “{code}” bị trùng")));
        }
        let mut o = json!({ "code": code, "name": name });
        let note = take(it, "note", 500);
        if !note.is_empty() {
            o["note"] = json!(note);
        }
        if def.step_list {
            o["no"] = json!(take(it, "no", 10));
            let ms = take(it, "milestone", 100);
            if !ms.is_empty() && lookup(MILESTONES, &ms).is_empty() {
                return Err(bad(format!("Dòng {}: mốc báo cáo không hợp lệ", i + 1)));
            }
            if !ms.is_empty() {
                o["milestone"] = json!(ms);
            }
        }
        clean.push(o);
    }
    if def.step_list {
        let ms: Vec<String> = clean.iter().map(|x| vs(x, "milestone")).filter(|m| !m.is_empty()).collect();
        if ms.iter().collect::<HashSet<_>>().len() != ms.len() {
            return Err(bad("Mỗi mốc báo cáo chỉ gắn với một bước"));
        }
    }
    svc.set_setting(&format!("gpmb.catalog.{key}"), &Value::Array(clean.clone()), u.id).await?;
    svc.audit(u.id, "gpmb.settings.catalog", "gpmb", None, &format!("Cập nhật danh mục “{}” ({} mục)", def.label, clean.len()), None).await;
    ok(json!({ "ok": true, "items": clean }))
}

pub(super) async fn reset_catalog(Extension(svc): Svc, AuthUser(u): AuthUser, Path(key): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    need(a.can_settings(), "Bạn không có quyền sửa danh mục")?;
    let Some(def) = CATS.iter().find(|d| d.key == key) else { return Err(not_found("Không có danh mục này")) };
    svc.set_setting(&format!("gpmb.catalog.{key}"), &Value::Null, u.id).await?;
    svc.audit(u.id, "gpmb.settings.catalog_reset", "gpmb", None, &format!("Khôi phục mặc định danh mục “{}”", def.label), None).await;
    ok(json!({ "ok": true }))
}

/// `Number(v)` của JS cho số nguyên: số, hoặc chuỗi số; null/"" → 0.
fn js_int(v: &Value) -> Option<i64> {
    match v {
        Value::Null => Some(0),
        Value::Bool(b) => Some(*b as i64),
        Value::Number(n) => n.as_f64().filter(|x| x.fract() == 0.0).map(|x| x as i64),
        Value::String(s) if s.trim().is_empty() => Some(0),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|x| x.fract() == 0.0).map(|x| x as i64),
        _ => None,
    }
}

pub(super) async fn put_options(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    need(a.can_settings(), "Bạn không có quyền sửa tham số")?;
    let mut out = svc.options().await;
    if let Some(v) = b.get("restrict_team") {
        out["restrict_team"] = json!(truthy(v));
    }
    if let Some(v) = b.get("team_dept_ids") {
        let arr = v.as_array().cloned().unwrap_or_default();
        if v.is_null() || (v.is_array() && arr.is_empty()) {
            out["team_dept_ids"] = Value::Null;
        } else {
            let mut ids: Vec<i64> = vec![];
            for x in &arr {
                if let Some(n) = js_int(x).filter(|n| *n > 0) {
                    if count(&svc.db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(n)]).await == 0 {
                        return Err(bad("Tổ phụ trách không tồn tại"));
                    }
                    if !ids.contains(&n) {
                        ids.push(n);
                    }
                }
            }
            out["team_dept_ids"] = json!(ids);
        }
    }
    for (k, max) in [("payment_days", 365), ("listing_days", 365), ("notice_days_agri", 730), ("notice_days_nonagri", 730)] {
        let Some(v) = b.get(k) else { continue };
        match js_int(v).filter(|n| (0..=max).contains(n)) {
            Some(n) => out[k] = json!(n),
            None => return Err(bad(format!("Giá trị “{k}” phải là số nguyên 0–{max}"))),
        }
    }
    svc.set_setting("gpmb.options", &out, u.id).await?;
    svc.audit(u.id, "gpmb.settings.options", "gpmb", None, "Cập nhật tham số module Bồi thường – GPMB", Some(out.clone())).await;
    ok(json!({ "ok": true, "options": out }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn owners_validation() {
        let o = clean_owners(&json!([{ "full_name": "A B", "id_number": "079000000001", "phone": "0900000001" }])).unwrap();
        assert_eq!(o.len(), 1);
        assert_eq!(o[0].role, None);
        // CCCD quá ngắn → lỗi; thiếu họ tên → lỗi; không phải mảng → lỗi
        assert!(clean_owners(&json!([{ "full_name": "A", "id_number": "12" }])).is_err());
        assert!(clean_owners(&json!([{ "id_number": "123456" }])).is_err());
        assert!(clean_owners(&json!("x")).is_err());
        assert!(clean_owners(&json!(vec![json!({ "full_name": "A" }); 31])).is_err());
    }

    #[test]
    fn vn_number_grouping() {
        assert_eq!(vn_num(1_500_000_000), "1.500.000.000");
        assert_eq!(vn_num(0), "0");
        assert_eq!(vn_num(999), "999");
        assert_eq!(vn_num(-1234), "-1.234");
    }

    #[test]
    fn assets_dedup_and_limit() {
        assert_eq!(assets_field(&json!({ "assets": ["A", "A", "B", ""] })).unwrap().unwrap(), r#"["A","B"]"#);
        assert_eq!(assets_field(&json!({})).unwrap(), None);
        assert!(assets_field(&json!({ "assets": "x" })).is_err());
    }

    #[test]
    fn js_int_like_number() {
        assert_eq!(js_int(&json!(5)), Some(5));
        assert_eq!(js_int(&json!("7")), Some(7));
        assert_eq!(js_int(&json!(1.5)), None);
        assert_eq!(js_int(&json!(null)), Some(0));
    }
}
