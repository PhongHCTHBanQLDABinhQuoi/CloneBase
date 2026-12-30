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

// ── LƯỢC BỎ THEO QUYỀN (stripSensitive) — hàm thuần, có test ───────────────────────────────────
/// Cột của `gpmb_cases` mà người KHÔNG được xem PII của hồ sơ (chỉ `gpmb.view`, chỉ `gpmb.finance`, hoặc cán bộ ngoài
/// phạm vi Tổ) vẫn được đọc ở trang chi tiết. DANH SÁCH CHO PHÉP: cột không có ở đây (và không thuộc
/// `CASE_MONEY_COLS`) trả `null` — nên cột thêm sau này mặc định bị che cho tới khi có người chủ động đưa vào.
/// Cố ý KHÔNG có: `house_no`, `street` (địa chỉ) và mọi ô ghi chú tự do — `note`, `assets_note`, `issue_note`,
/// `handover_note`, `enforce_note`, `tdc_note`, `tdc_wish1..3` — nơi cán bộ hay gõ tên, CCCD, điện thoại người dân.
pub(super) const CASE_OPEN_COLS: &[&str] = &[
    "id", "project_id", "code", "kind",
    // QUYẾT ĐỊNH CÓ CHỦ Ý: khu phố/phường là đơn vị hành chính (không định danh được hộ dân) → vẫn trả; số nhà, tên đường thì che.
    "quarter", "ward",
    "map_sheet", "parcel_no", "land_type", "parcel_area", "recover_kind", "recover_area", "legal_status", "assets",
    "team_dept_id", "officer_id", "workflow_job_id", "status", "issue_type",
    "plan_decision_no", "plan_decision_date",
    "tdc_form", "tdc_status", "tdc_decision_no", "tdc_decision_date", "tdc_handover_date",
    "handover_status", "handover_date", "handover_record_no", "handover_area",
    "enforce", "enforce_decision_no", "enforce_decision_date", "enforce_date",
    "created_by", "created_at", "updated_at", "deleted_at",
];
/// Cột tiền của hồ sơ: chỉ trả khi `can_money`. `plan_note` (ghi chú phương án) hay chứa số tiền nên đi cùng nhóm này.
pub(super) const CASE_MONEY_COLS: &[&str] = &["comp_land", "comp_assets", "comp_support", "comp_bonus", "plan_note"];

/// Hàng `gpmb_cases` theo quyền của người xem. Đủ quyền (`pii` + `money`) → sao NGUYÊN hàng (đầu ra không đổi).
/// Thiếu `pii` → chỉ giữ giá trị các cột cho phép, cột khác thành `null` (giữ khoá để giao diện không vỡ).
/// Thiếu `money` → các cột tiền thành `null`.
pub(super) fn case_for_viewer(c: &Value, pii: bool, money: bool) -> Value {
    let mut out = if pii {
        c.clone()
    } else {
        let open = |k: &str| CASE_OPEN_COLS.contains(&k) || CASE_MONEY_COLS.contains(&k);
        Value::Object(c.as_object().map(|m| m.iter().map(|(k, v)| (k.clone(), if open(k.as_str()) { v.clone() } else { Value::Null })).collect()).unwrap_or_default())
    };
    if !money {
        for k in CASE_MONEY_COLS {
            out[*k] = Value::Null;
        }
    }
    out
}

/// Một chủ sử dụng theo quyền: thiếu `pii` → không tên, không CCCD/điện thoại/địa chỉ; chỉ nhãn thứ tự + cờ có/không.
pub(super) fn owner_for_viewer(o: &Value, idx: usize, pii: bool, role_name: &str) -> Value {
    let mut x = json!({ "id": o["id"], "role": o["role"], "role_name": role_name });
    if pii {
        for k in ["full_name", "id_number", "phone", "address"] {
            x[k] = o[k].clone();
        }
    } else {
        x["full_name"] = json!(format!("Chủ sử dụng {}", idx + 1));
        x["has_id_number"] = json!(!vs(o, "id_number").is_empty());
        x["has_phone"] = json!(!vs(o, "phone").is_empty());
    }
    x
}

/// Các bước tiến trình của hồ sơ: ngày hoàn thành ai xem được hồ sơ cũng thấy; GHI CHÚ từng bước (ô tự do) chỉ khi `pii`.
pub(super) fn steps_for_viewer(steps: &[Value], done: &HashMap<String, String>, notes: &HashMap<String, String>, pii: bool) -> Vec<Value> {
    steps
        .iter()
        .map(|s| {
            let k = vs(s, "code");
            let mut o = s.clone();
            o["done_date"] = done.get(&k).map_or(Value::Null, |d| json!(d));
            o["note"] = notes.get(&k).filter(|_| pii).map_or(Value::Null, |d| json!(d));
            o
        })
        .collect()
}

/// Điều kiện tìm theo ô `q` của danh sách + tham số. Ô tìm KHÔNG được thành máy dò trường đã che:
///  - ai xem được danh sách cũng tìm theo MÃ hồ sơ và TỜ/THỬA (hai trường vốn hiển thị cho mọi người xem);
///  - vế tìm theo tên đường, số nhà, họ tên chủ sử dụng CHỈ áp cho hồ sơ mà người gọi được xem PII
///    (`Access::pii_scope_sql` = `gpmb.manage` trong phạm vi Tổ). Người đủ quyền trên mọi hồ sơ → kết quả như trước.
fn search_clause(a: &Access, q: &str) -> (String, Vec<P>) {
    let like = || P::S(format!("%{q}%"));
    let mut sql = String::from("(c.code LIKE ? OR (c.map_sheet || '/' || c.parcel_no) LIKE ?");
    let mut ps = vec![like(), like()];
    if let Some((scope, scope_ps)) = a.pii_scope_sql("c") {
        sql.push_str(&format!(" OR ({scope} AND (c.street LIKE ? OR c.house_no LIKE ? OR EXISTS (SELECT 1 FROM gpmb_owners o WHERE o.case_id = c.id AND o.full_name LIKE ?)))"));
        ps.extend(scope_ps);
        ps.extend([like(), like(), like()]);
    }
    sql.push(')');
    (sql, ps)
}

// ── DANH SÁCH ─────────────────────────────────────────────────────────────────────────────────
/// Hồ sơ khớp bộ lọc của danh sách kèm tiến độ và tổng đã chi — dùng chung cho danh sách và xuất Excel.
pub(super) async fn filtered(svc: &GpmbService, a: &Access, uid: i64, q: &HashMap<String, String>) -> Vec<(Value, Value, i64)> {
    let mut w: Vec<String> = vec!["c.deleted_at IS NULL".into()];
    let mut ps: Vec<P> = vec![];
    if let Some(p) = int_q(q, "project_id") {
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
        ps.push(P::I(uid));
    }
    if let Some(s) = q.get("q").map(|s| s.trim()).filter(|s| !s.is_empty()) {
        let (sql, qps) = search_clause(a, s);
        w.push(sql);
        ps.extend(qps);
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
    rows
}

pub(super) async fn list_cases(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let (cats, opts) = (svc.cats().await, svc.options().await);
    let rows = filtered(&svc, &a, u.id, &q).await;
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
        .iter()
        .enumerate()
        // stripSensitive: thiếu quyền → không tên, không CCCD/điện thoại/địa chỉ; chỉ cho biết có hay không.
        .map(|(i, o)| owner_for_viewer(o, i, pii, &cats.name_of("owner_roles", &vs(o, "role"))))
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
    // stripSensitive: KHÔNG sao nguyên hàng CSDL cho người thiếu quyền — xem `case_for_viewer` (danh sách cột cho phép:
    // số nhà, tên đường và mọi ô ghi chú tự do thành `null`; cột tiền + `plan_note` theo `money_ok`).
    let mut out = case_for_viewer(&c, pii, money_ok);
    out["assets"] = serde_json::from_str::<Value>(&vs(&c, "assets")).ok().filter(Value::is_array).unwrap_or_else(|| json!([]));
    out["project"] = svc.project(vi(&c, "project_id")).await.unwrap_or(Value::Null);
    out["address"] = json!(if pii { address_of(&c, &cats) } else { String::new() });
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
    out["steps"] = json!(steps_for_viewer(&steps, &done, &notes, pii));
    let alerts = super::extra::deadlines(&c, &pr["milestones"], &steps, paid, &opts, &today_str());
    if !alerts.is_empty() {
        out["deadlines"] = json!(alerts);
    }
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
        // Các cột tiền (`comp_*`, `plan_note`) đã thành `null` trong `case_for_viewer`.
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

pub(super) async fn report(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    // Xuất Excel đã port native (docgen/rust_xlsxwriter) — bỏ proxy Node.
    let want_xlsx = q.get("format").map(String::as_str) == Some("xlsx") || q.get("as").map(String::as_str) == Some("xlsx");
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
    if want_xlsx {
        svc.audit(u.id, "gpmb.report.export", "gpmb", None, &format!("Xuất báo cáo tiến độ GPMB ({} dự án)", rows.len()), None).await;
        // Như Node: lọc 1 dự án và có Tổ → 2 sheet (dự án + Tổ); còn lại 1 sheet (đường sendCsv, tên sheet lấy từ tên tệp).
        let sheets: Vec<(&str, Vec<(&str, &str, bool)>, &[Value])> = if pid.is_some() && !team_rows.is_empty() {
            let mut tcols: Vec<(&str, &str, bool)> = vec![("team", "Tổ phụ trách", false)];
            tcols.extend_from_slice(&cols[1..]);
            vec![("Theo dự án", cols.clone(), rows.as_slice()), ("Theo Tổ phụ trách", tcols, team_rows.as_slice())]
        } else {
            vec![("bao-cao-tien-do-gpmb.xlsx", cols.clone(), rows.as_slice())]
        };
        let buf = report_xlsx(&sheets).map_err(|_| bad("Không tạo được tệp Excel"))?;
        return Ok(attachment(XLSX_MIME, "bao-cao-tien-do-gpmb.xlsx", buf));
    }
    let columns: Vec<Value> = cols.iter().map(|(k, l, num)| if *num { json!({ "key": k, "label": l, "type": "number" }) } else { json!({ "key": k, "label": l }) }).collect();
    ok(json!({ "rows": rows, "teams": team_rows, "total": Value::Object(total), "money": money, "columns": columns, "generated_at": now_str() }))
}

/// Dựng workbook báo cáo (rust_xlsxwriter): tiêu đề in đậm; cột số ghi dạng số, còn lại ghi chuỗi; ô rỗng bỏ qua (như Node `cellXml`).
fn report_xlsx(sheets: &[(&str, Vec<(&str, &str, bool)>, &[Value])]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut wb = rust_xlsxwriter::Workbook::new();
    let bold = rust_xlsxwriter::Format::new().set_bold();
    for (name, cols, rows) in sheets {
        let ws = wb.add_worksheet();
        let _ = ws.set_name(*name);
        for (c, (_, label, _)) in cols.iter().enumerate() {
            ws.write_with_format(0, c as u16, *label, &bold)?;
        }
        for (r, row) in rows.iter().enumerate() {
            for (c, (key, _, is_num)) in cols.iter().enumerate() {
                let (rr, cc) = ((r + 1) as u32, c as u16);
                let v = row.get(*key).unwrap_or(&Value::Null);
                if *is_num {
                    if let Some(num) = v.as_f64() {
                        ws.write_number(rr, cc, num)?;
                    }
                } else if let Some(s) = v.as_str() {
                    if !s.is_empty() {
                        ws.write_string(rr, cc, s)?;
                    }
                }
            }
        }
    }
    wb.save_to_buffer()
}

// ── CẤU HÌNH ──────────────────────────────────────────────────────────────────────────────────
pub(super) async fn get_settings(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let cats = svc.cats().await;
    let opts = svc.options().await;
    let dia_danh = platform_core::cau_hinh::dia_danh(&svc.db, None).await;
    let described: Vec<Value> = CATS
        .iter()
        .map(|d| json!({ "key": d.key, "label": d.label, "basis": config::can_cu(d, &dia_danh), "stepList": d.step_list, "items": cats.get(d.key), "customized": cats.customized(d.key) }))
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

    /// Hàng hồ sơ có "chuỗi mồi" ở mọi ô nhạy cảm — không chuỗi nào được lọt ra với người thiếu quyền.
    fn bait_case() -> Value {
        // Chuỗi JSON (không dùng `json!`: gần 60 khoá vượt giới hạn đệ quy của macro).
        serde_json::from_str(
            r#"{
            "id": 15, "project_id": 1, "code": "DA-0015", "kind": "household",
            "house_no": "99X", "street": "Đường Mồi", "quarter": "KP17", "ward": "BQ",
            "map_sheet": "5", "parcel_no": "10", "land_type": "ODT", "parcel_area": 120.0, "recover_kind": "partial", "recover_area": 45.5,
            "legal_status": "GCN", "assets": "[\"NHA\"]", "assets_note": "Nhà của Hộ mẫu X",
            "team_dept_id": 11, "officer_id": 7, "workflow_job_id": null, "status": "blocked", "issue_type": "GIA",
            "issue_note": "Hộ mẫu X chưa đồng ý, gọi 0900009001", "note": "CCCD MAU999001",
            "comp_land": 100000000, "comp_assets": 30456000, "comp_support": 0, "comp_bonus": 0,
            "plan_decision_no": "01/QĐ", "plan_decision_date": "2026-12-01", "plan_note": "Tổng 130.456.000 đồng",
            "tdc_form": "CH", "tdc_wish1": "Hộ mẫu X xin căn 1", "tdc_wish2": "0900009001", "tdc_wish3": "MAU999001", "tdc_status": "XET",
            "tdc_decision_no": null, "tdc_decision_date": null, "tdc_handover_date": null, "tdc_note": "liên hệ Hộ mẫu X",
            "handover_status": "MP", "handover_date": "2026-12-15", "handover_record_no": "BB-01", "handover_area": 40.0, "handover_note": "Hộ mẫu X đã ký",
            "enforce": 1, "enforce_decision_no": "1/QĐ-CC", "enforce_decision_date": null, "enforce_date": null, "enforce_note": "cưỡng chế Hộ mẫu X",
            "created_by": 7, "created_at": "2026-11-01 08:00:00", "updated_at": "2026-12-20 09:30:00", "deleted_at": null,
            "cot_them_sau_nay": "Hộ mẫu X"
            }"#,
        )
        .unwrap()
    }
    const BAITS: [&str; 6] = ["Hộ mẫu X", "MAU999001", "0900009001", "130.456.000", "99X", "Đường Mồi"];

    #[test]
    fn case_full_rights_unchanged() {
        // Đủ quyền (cán bộ trong phạm vi Tổ): sao NGUYÊN hàng — đầu ra không đổi so với trước khi vá.
        let c = bait_case();
        assert_eq!(case_for_viewer(&c, true, true), c);
    }

    #[test]
    fn case_view_only_has_no_free_text() {
        let c = bait_case();
        let out = case_for_viewer(&c, false, false);
        let text = out.to_string();
        for b in BAITS {
            assert!(!text.contains(b), "lọt chuỗi mồi {b}: {text}");
        }
        // Giữ đủ khoá (giao diện không vỡ), ô bị che là null.
        let (src, got) = (c.as_object().unwrap(), out.as_object().unwrap());
        assert_eq!(src.keys().collect::<Vec<_>>(), got.keys().collect::<Vec<_>>());
        for k in ["house_no", "street", "note", "assets_note", "issue_note", "handover_note", "enforce_note", "tdc_note", "tdc_wish1", "tdc_wish2", "tdc_wish3", "plan_note", "comp_land", "comp_assets", "comp_support", "comp_bonus", "cot_them_sau_nay"] {
            assert!(out[k].is_null(), "{k} phải là null");
        }
        // Trường công khai giữ nguyên giá trị (khu phố/phường là quyết định có chủ ý).
        for k in CASE_OPEN_COLS {
            assert_eq!(out[*k], c[*k], "{k}");
        }
    }

    #[test]
    fn case_finance_only_sees_money_not_notes() {
        // Chỉ `gpmb.finance`: thấy tiền + ghi chú phương án, KHÔNG thấy địa chỉ và ghi chú tự do.
        let c = bait_case();
        let out = case_for_viewer(&c, false, true);
        assert_eq!(out["comp_assets"], 30_456_000);
        assert_eq!(out["plan_note"], "Tổng 130.456.000 đồng");
        let text = out.to_string();
        for b in ["Hộ mẫu X", "MAU999001", "0900009001", "99X", "Đường Mồi"] {
            assert!(!text.contains(b), "lọt chuỗi mồi {b}");
        }
        // `pii` mà thiếu `money` (hiện không xảy ra, phòng khi luật đổi): ghi chú phương án vẫn bị che.
        let out = case_for_viewer(&c, true, false);
        assert!(out["plan_note"].is_null() && out["comp_land"].is_null());
        assert_eq!(out["note"], "CCCD MAU999001");
    }

    #[test]
    fn open_and_money_cols_exclude_sensitive() {
        for k in ["house_no", "street", "note", "assets_note", "issue_note", "handover_note", "enforce_note", "tdc_note", "tdc_wish1", "tdc_wish2", "tdc_wish3", "plan_note", "comp_land"] {
            assert!(!CASE_OPEN_COLS.contains(&k), "{k} không được nằm trong danh sách cho phép");
        }
        assert!(CASE_OPEN_COLS.iter().all(|k| !CASE_MONEY_COLS.contains(k)));
    }

    #[test]
    fn owners_by_right() {
        let o = json!({ "id": 3, "case_id": 15, "full_name": "Hộ mẫu X", "role": "owner", "id_number": "MAU999001", "phone": "0900009001", "address": "99X Đường Mồi", "sort_order": 0 });
        let full = owner_for_viewer(&o, 0, true, "Chủ sử dụng");
        assert_eq!(full, json!({ "id": 3, "role": "owner", "role_name": "Chủ sử dụng", "full_name": "Hộ mẫu X", "id_number": "MAU999001", "phone": "0900009001", "address": "99X Đường Mồi" }));
        let hid = owner_for_viewer(&o, 1, false, "Chủ sử dụng");
        assert_eq!(hid, json!({ "id": 3, "role": "owner", "role_name": "Chủ sử dụng", "full_name": "Chủ sử dụng 2", "has_id_number": true, "has_phone": true }));
        let none = owner_for_viewer(&json!({ "id": 4, "full_name": "Hộ mẫu X", "role": null, "id_number": null, "phone": "" }), 0, false, "");
        assert_eq!((none["has_id_number"].clone(), none["has_phone"].clone()), (json!(false), json!(false)));
    }

    #[test]
    fn step_notes_by_right() {
        let steps = vec![json!({ "code": "s01", "no": "1", "name": "A", "note": "mô tả danh mục" }), json!({ "code": "s02", "no": "2", "name": "B" })];
        let done: HashMap<String, String> = [("s01".to_string(), "2026-11-02".to_string())].into();
        let notes: HashMap<String, String> = [("s01".to_string(), "đã gặp Hộ mẫu X, 0900009001".to_string())].into();
        let full = steps_for_viewer(&steps, &done, &notes, true);
        assert_eq!(full[0]["note"], "đã gặp Hộ mẫu X, 0900009001");
        assert_eq!(full[0]["done_date"], "2026-11-02");
        assert!(full[1]["note"].is_null() && full[1]["done_date"].is_null());
        let hid = steps_for_viewer(&steps, &done, &notes, false);
        // Ngày hoàn thành vẫn thấy (tiến độ công khai), ghi chú thì không.
        assert_eq!(hid[0]["done_date"], "2026-11-02");
        assert!(hid.iter().all(|s| s["note"].is_null()));
        assert!(!json!(hid).to_string().contains("Hộ mẫu X"));
    }

    #[test]
    fn search_never_probes_hidden_fields() {
        let acc = |perms: &[&str], mine: Vec<i64>, restrict: bool| Access { uid: 7, perms: perms.iter().map(|s| s.to_string()).collect(), is_admin: false, restrict, mine, managed: vec![] };
        // Chỉ xem / chỉ tài chính: chỉ mã hồ sơ + tờ/thửa — không đụng số nhà, tên đường, họ tên.
        for a in [acc(&[PERM_VIEW], vec![], true), acc(&[PERM_VIEW, PERM_FINANCE], vec![11], true)] {
            let (sql, ps) = search_clause(&a, "99X");
            assert_eq!(sql, "(c.code LIKE ? OR (c.map_sheet || '/' || c.parcel_no) LIKE ?)");
            assert_eq!(ps.len(), 2);
            assert!(!sql.contains("street") && !sql.contains("house_no") && !sql.contains("full_name"));
        }
        // Cán bộ không bị giới hạn Tổ: tìm đủ 5 vế như trước.
        let (sql, ps) = search_clause(&acc(&[PERM_VIEW, PERM_MANAGE], vec![], true), "x");
        assert!(sql.contains("(1 = 1 AND (c.street LIKE ? OR c.house_no LIKE ? OR EXISTS (SELECT 1 FROM gpmb_owners o WHERE o.case_id = c.id AND o.full_name LIKE ?))"), "{sql}");
        assert_eq!(ps.len(), 5);
        // Cán bộ bị giới hạn theo Tổ: vế tên/đường/số nhà bị buộc trong phạm vi Tổ (2 tham số người dùng + 1 Tổ).
        let (sql, ps) = search_clause(&acc(&[PERM_VIEW, PERM_MANAGE], vec![11], true), "x");
        assert!(sql.contains("c.team_dept_id IN (?)) AND (c.street LIKE ?"), "{sql}");
        assert_eq!(ps.len(), 2 + 3 + 3);
        assert_eq!(sql.matches('?').count(), ps.len());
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

// ══════════════════════════════════════════════════════════════════════════════════════════════
// NHẬP DANH SÁCH HỒ SƠ TỪ EXCEL + LIÊN KẾT PHIẾU QUY TRÌNH — sao y `routes.js` (`import/*`, `wf-jobs`).
// Bộ đọc .xlsx bằng calamine (lane Nền `docgen`); kiểm quyền 2 lớp như Node, nhật ký chỉ ghi số lượng.
// ══════════════════════════════════════════════════════════════════════════════════════════════

/// (khóa cột, nhãn hiển thị, các tên gọi thay thế đã chuẩn hóa). Khớp `IMPORT_COLS` của Node.
const IMPORT_COLS: &[(&str, &str, &[&str])] = &[
    ("code", "Mã hồ sơ", &["ma ho so", "ma hs"]),
    ("kind", "Loại đối tượng (hộ, tổ chức)", &["loai doi tuong", "loai ho so", "doi tuong"]),
    ("owners", "Chủ sử dụng (nhiều người cách nhau dấu ;)", &["chu su dung", "ho ten", "ten chu su dung", "nguoi su dung", "ten to chuc"]),
    ("id_numbers", "Số CCCD (cùng thứ tự, cách nhau dấu ;)", &["so cccd", "cccd", "cmnd", "can cuoc", "so dinh danh"]),
    ("phones", "Điện thoại (cách nhau dấu ;)", &["dien thoai", "so dien thoai", "sdt"]),
    ("house_no", "Số nhà", &["so nha"]),
    ("street", "Tên đường", &["ten duong", "duong"]),
    ("quarter", "Khu phố", &["khu pho"]),
    ("ward", "Phường", &["phuong"]),
    ("map_sheet", "Số tờ", &["so to", "to ban do", "to"]),
    ("parcel_no", "Số thửa", &["so thua", "thua dat", "thua"]),
    ("land_type", "Loại đất", &["loai dat"]),
    ("parcel_area", "Diện tích thửa (m²)", &["dien tich thua", "dt thua"]),
    ("recover_area", "Diện tích thu hồi (m²)", &["dien tich thu hoi", "dt thu hoi"]),
    ("recover_kind", "Thu hồi (toàn phần, một phần)", &["thu hoi", "hinh thuc thu hoi", "toan phan mot phan"]),
    ("legal_status", "Pháp lý", &["tinh trang phap ly", "phap ly"]),
    ("assets", "Tài sản trên đất (cách nhau dấu ;)", &["tai san tren dat", "tai san"]),
    ("team", "Tổ phụ trách", &["to phu trach", "to boi thuong", "to bt"]),
    ("note", "Ghi chú", &["ghi chu"]),
];

/// `norm` của Node cho nhập Excel: bỏ dấu, hạ chữ, mọi ký tự ngoài [a-z0-9] → một dấu cách, cắt rìa.
fn gnorm(s: &str) -> String {
    let mut out = String::new();
    let mut gap = false;
    for c in crate::tables_svc::unaccent(s).chars() {
        if c.is_ascii_digit() || c.is_ascii_lowercase() {
            out.push(c);
            gap = false;
        } else if !gap {
            out.push(' ');
            gap = true;
        }
    }
    out.trim().to_string()
}
/// Tách danh sách theo `;`/xuống dòng, cắt rìa, bỏ phần rỗng (như `splitList`).
fn split_list(v: &str) -> Vec<String> {
    v.split([';', '\n']).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()
}
enum Num {
    Empty,
    Nan,
    V(f64),
}
/// `parseNum` của Node: bỏ khoảng trắng/m², quy đổi dấu phẩy thập phân.
fn parse_num(s: &str) -> Num {
    if s.is_empty() {
        return Num::Empty;
    }
    let mut t: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    for p in ["m2", "m²", "M2", "M²"] {
        t = t.replace(p, "");
    }
    if t.contains(',') && t.contains('.') {
        t = t.replace('.', "").replace(',', ".");
    } else if t.contains(',') {
        t = t.replace(',', ".");
    }
    match t.parse::<f64>() {
        Ok(n) if n.is_finite() => Num::V(n),
        _ => Num::Nan,
    }
}
/// Số JSON như `JSON.stringify` của JS: số nguyên không kèm `.0` (10 chứ không phải 10.0).
fn num_json(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9.007e15 {
        json!(x as i64)
    } else {
        json!(x)
    }
}
/// Giá trị dương để so sánh (như toán tử `&&` của JS: 0/NaN/null là falsy).
fn pos(n: &Num) -> Option<f64> {
    match n {
        Num::V(x) if *x != 0.0 => Some(*x),
        _ => None,
    }
}
fn match_catalog(cats: &Cats, key: &str, v: &str) -> Option<String> {
    if v.is_empty() {
        return None;
    }
    let n = gnorm(v);
    let list = cats.get(key);
    let found = list
        .iter()
        .find(|x| gnorm(&vs(x, "code")) == n || gnorm(&vs(x, "name")) == n)
        .or_else(|| list.iter().find(|x| gnorm(&vs(x, "name")).contains(&n) || n.contains(&gnorm(&vs(x, "name")))));
    found.map(|x| vs(x, "code"))
}
fn match_team(teams: &[Value], v: &str) -> Option<i64> {
    if v.is_empty() {
        return None;
    }
    let n = gnorm(v);
    if let Some(t) = teams
        .iter()
        .find(|x| gnorm(&vs(x, "code")) == n || gnorm(&vs(x, "name")) == n)
        .or_else(|| teams.iter().find(|x| gnorm(&vs(x, "name")).contains(&n)))
    {
        return Some(vi(t, "id"));
    }
    let dg: String = n.chars().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect();
    if !dg.is_empty() {
        if let Some(t2) = teams.iter().find(|x| vs(x, "code").ends_with(&dg)) {
            return Some(vi(t2, "id"));
        }
    }
    None
}
/// Dò dòng tiêu đề → map khóa cột → chỉ số cột. Khớp `mapHeader`.
fn map_header(cells: &[String]) -> HashMap<&'static str, usize> {
    let mut pairs: Vec<(&'static str, String)> = vec![];
    for (key, label, aliases) in IMPORT_COLS {
        pairs.push((key, gnorm(label)));
        for a in *aliases {
            pairs.push((key, (*a).to_string()));
        }
    }
    pairs.sort_by(|a, b| b.1.chars().count().cmp(&a.1.chars().count()));
    let mut used: HashSet<&'static str> = HashSet::new();
    let mut map = HashMap::new();
    for (idx, h) in cells.iter().enumerate() {
        let n = gnorm(h);
        if n.is_empty() {
            continue;
        }
        for (key, a) in &pairs {
            if used.contains(key) {
                continue;
            }
            if &n == a || (a.chars().count() >= 5 && n.starts_with(a.as_str())) {
                map.insert(*key, idx);
                used.insert(*key);
                break;
            }
        }
    }
    map
}
/// Đọc sheet ĐẦU của .xlsx → (tên sheet, ma trận chuỗi) giữ đúng vị trí cột (bù cột trống đầu).
fn read_first_sheet(bytes: &[u8]) -> Option<(String, Vec<Vec<String>>)> {
    use calamine::{Data, Reader, Xlsx};
    let mut wb: Xlsx<_> = calamine::open_workbook_from_rs(std::io::Cursor::new(bytes.to_vec())).ok()?;
    let name = wb.sheet_names().first().cloned()?;
    let range = wb.worksheet_range(&name).ok()?;
    let lead = range.start().map_or(0, |(_, c)| c as usize);
    let rows: Vec<Vec<String>> = range
        .rows()
        .map(|row| {
            let mut cells = vec![String::new(); lead];
            cells.extend(row.iter().map(|c| match c {
                Data::Empty => String::new(),
                Data::String(s) => s.clone(),
                Data::Bool(b) => if *b { "1".into() } else { "0".into() },
                Data::DateTime(d) => d.as_f64().to_string(),
                other => other.to_string(),
            }));
            cells
        })
        .collect();
    Some((name, rows))
}
/// Chuỗi đã cắt rìa, hoặc None khi rỗng (như `v(x)` của Node).
fn trimmed(o: Option<&String>) -> Option<String> {
    o.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

/// Đọc + chuẩn hóa + kiểm từng dòng. Khớp `parseImport`.
async fn parse_import(svc: &GpmbService, pid: i64, b64: &str) -> R<Value> {
    if b64.is_empty() {
        return Err(bad("Chưa chọn tệp Excel"));
    }
    use base64::Engine;
    let raw = b64.splitn(2, ',').last().unwrap_or(b64); // bỏ tiền tố data:...;base64,
    let buf = base64::engine::general_purpose::STANDARD.decode(raw.trim()).map_err(|_| bad("Tệp không hợp lệ"))?;
    if buf.len() < 100 {
        return Err(bad("Tệp rỗng hoặc không hợp lệ"));
    }
    let (sheet_name, rows) = read_first_sheet(&buf).ok_or_else(|| bad("Không đọc được tệp Excel (.xlsx). Hãy lưu tệp dưới dạng Excel Workbook (.xlsx)."))?;
    if rows.is_empty() {
        return Err(bad("Tệp không có dữ liệu"));
    }
    let mut header_idx: i64 = -1;
    let mut map: HashMap<&'static str, usize> = HashMap::new();
    for i in 0..rows.len().min(15) {
        let m = map_header(&rows[i]);
        if m.len() > map.len() {
            map = m;
            header_idx = i as i64;
        }
    }
    if header_idx < 0 || !map.contains_key("map_sheet") || !map.contains_key("parcel_no") || !map.contains_key("owners") {
        return Err(bad("Không nhận ra dòng tiêu đề. Tệp cần có ít nhất các cột: Chủ sử dụng, Số tờ, Số thửa (tải tệp mẫu để xem)."));
    }
    let header_idx = header_idx as usize;
    let headers = &rows[header_idx];
    let cats = svc.cats().await;
    let teams = svc.teams(&svc.options().await).await;
    let ward_re = regex::Regex::new(r"(?i)^ph(ư|u)ờ?ng\s*").unwrap();

    // trùng tờ/thửa trong dự án + mã đã tồn tại
    let mut existing: HashMap<String, String> = HashMap::new();
    let mut existing_codes: HashSet<String> = HashSet::new();
    for x in all(&svc.db, "SELECT code, map_sheet, parcel_no FROM gpmb_cases WHERE deleted_at IS NULL AND project_id = ?", &[P::I(pid)]).await {
        let (ms, pn) = (vs(&x, "map_sheet"), vs(&x, "parcel_no"));
        if !ms.is_empty() && !pn.is_empty() {
            existing.insert(format!("{}|{}", gnorm(&ms), gnorm(&pn)), vs(&x, "code"));
        }
        existing_codes.insert(vs(&x, "code").to_lowercase());
    }
    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut seen_codes: HashSet<String> = HashSet::new();
    let mut out: Vec<Value> = vec![];
    let mut i = header_idx + 1;
    while i < rows.len() && out.len() < 3000 {
        let cells = &rows[i];
        let get = |k: &str| -> Option<String> { map.get(k).and_then(|idx| cells.get(*idx)).cloned() };
        if !cells.iter().any(|v| !v.trim().is_empty()) {
            i += 1;
            continue;
        }
        let line = i + 1;
        let mut errors: Vec<String> = vec![];
        let mut warnings: Vec<String> = vec![];
        let names = split_list(&get("owners").unwrap_or_default());
        let ids = split_list(&get("id_numbers").unwrap_or_default());
        let phones = split_list(&get("phones").unwrap_or_default());
        if names.is_empty() {
            errors.push("Thiếu chủ sử dụng".into());
        }
        let mut owners: Vec<Value> = vec![];
        for (k, nm) in names.iter().enumerate() {
            let id_number = ids.get(k).map(|s| s.chars().filter(|c| !c.is_whitespace()).collect::<String>()).filter(|s| !s.is_empty());
            let mut phone = phones.get(k).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            if let Some(idn) = &id_number {
                let ok = (6..=20).contains(&idn.chars().count()) && idn.chars().all(|c| c.is_ascii_alphanumeric());
                if !ok {
                    errors.push(format!("Số CCCD người thứ {} không hợp lệ", k + 1));
                }
            }
            if let Some(ph) = &phone {
                let ok = (6..=20).contains(&ph.chars().count()) && ph.chars().all(|c| c.is_ascii_digit() || "+ .()-".contains(c));
                if !ok {
                    warnings.push(format!("Điện thoại người thứ {} không hợp lệ, bỏ qua", k + 1));
                    phone = None;
                }
            }
            owners.push(json!({
                "full_name": cut(nm, 200), "role": if k == 0 { "owner" } else { "co_owner" },
                "id_number": id_number, "phone": phone,
            }));
        }
        let sheet_no = get("map_sheet").map(|s| s.trim().to_string()).unwrap_or_default();
        let parcel_no = get("parcel_no").map(|s| s.trim().to_string()).unwrap_or_default();
        if sheet_no.is_empty() || parcel_no.is_empty() {
            errors.push("Thiếu số tờ hoặc số thửa".into());
        }
        let pa = parse_num(&get("parcel_area").unwrap_or_default());
        let ra = parse_num(&get("recover_area").unwrap_or_default());
        if matches!(pa, Num::Nan) {
            errors.push("Diện tích thửa không phải số".into());
        }
        if matches!(ra, Num::Nan) {
            errors.push("Diện tích thu hồi không phải số".into());
        }
        if let (Some(p), Some(r)) = (pos(&pa), pos(&ra)) {
            if r > p {
                errors.push("Diện tích thu hồi lớn hơn diện tích thửa".into());
            }
        }
        let rk = gnorm(&get("recover_kind").unwrap_or_default());
        let recover_kind: Option<&str> = if !rk.is_empty() {
            if rk.contains("toan") {
                Some("full")
            } else if rk.contains("mot") {
                Some("partial")
            } else {
                None
            }
        } else if let (Some(p), Some(r)) = (pos(&pa), pos(&ra)) {
            Some(if (p - r).abs() < 0.001 { "full" } else { "partial" })
        } else {
            None
        };
        let kind = if gnorm(&get("kind").unwrap_or_default()).contains("to chuc") { "organization" } else { "household" };
        let land_raw = get("land_type").unwrap_or_default();
        let land = match_catalog(&cats, "land_types", &land_raw);
        if !land_raw.is_empty() && land.is_none() {
            warnings.push(format!("Loại đất “{}” chưa có trong danh mục, giữ nguyên", cut(&land_raw, 40)));
        }
        let legal_raw = get("legal_status").unwrap_or_default();
        let legal = match_catalog(&cats, "legal_statuses", &legal_raw);
        if !legal_raw.is_empty() && legal.is_none() {
            warnings.push("Tình trạng pháp lý chưa có trong danh mục, giữ nguyên".into());
        }
        let mut assets: Vec<String> = vec![];
        let mut assets_unknown: Vec<String> = vec![];
        for a in split_list(&get("assets").unwrap_or_default()) {
            match match_catalog(&cats, "asset_types", &a) {
                Some(code) => assets.push(code),
                None => assets_unknown.push(a),
            }
        }
        let team_raw = get("team").unwrap_or_default();
        let team = match_team(&teams, &team_raw);
        if !team_raw.is_empty() && team.is_none() {
            warnings.push(format!("Không nhận ra Tổ phụ trách “{}”", cut(&team_raw, 30)));
        }
        let quarter_raw = get("quarter").unwrap_or_default();
        let quarter = match_catalog(&cats, "quarters", &quarter_raw).or_else(|| {
            let t = quarter_raw.trim();
            if t.is_empty() { None } else { Some(cut(t, 50)) }
        });
        let ward_raw = get("ward").unwrap_or_default();
        let ward = match_catalog(&cats, "wards", &ward_raw).or_else(|| {
            if ward_raw.is_empty() {
                None
            } else {
                let stripped = ward_re.replace(&ward_raw, "");
                let t = stripped.trim();
                if t.is_empty() { None } else { Some(cut(t, 50)) }
            }
        });
        let code = {
            let c = cut(get("code").unwrap_or_default().trim(), 40);
            if c.is_empty() { None } else { Some(c) }
        };
        if let Some(c) = &code {
            let lc = c.to_lowercase();
            if existing_codes.contains(&lc) || seen_codes.contains(&lc) {
                errors.push(format!("Mã hồ sơ {c} đã tồn tại"));
            }
            seen_codes.insert(lc);
        }
        let mut duplicate: Option<&str> = None;
        let mut dup_with: Option<String> = None;
        if !sheet_no.is_empty() && !parcel_no.is_empty() {
            let k = format!("{}|{}", gnorm(&sheet_no), gnorm(&parcel_no));
            if let Some(code0) = existing.get(&k) {
                duplicate = Some("db");
                dup_with = Some(code0.clone());
            } else if let Some(ln) = seen.get(&k) {
                duplicate = Some("file");
                dup_with = Some(format!("dòng {ln}"));
            }
            seen.entry(k).or_insert(i + 1);
        }
        let land_type = land.or_else(|| {
            let t = land_raw.trim();
            if t.is_empty() { None } else { Some(cut(t, 50)) }
        });
        let legal_status = legal.or_else(|| {
            let t = legal_raw.trim();
            if t.is_empty() { None } else { Some(cut(t, 50)) }
        });
        let parcel_area = match pa {
            Num::V(x) => num_json(x),
            _ => Value::Null,
        };
        let recover_area = match ra {
            Num::V(x) => num_json(x),
            _ => Value::Null,
        };
        out.push(json!({
            "row": i + 1, "errors": errors, "warnings": warnings,
            "duplicate": duplicate, "dup_with": dup_with,
            "data": {
                "code": code, "kind": kind, "owners": owners,
                "house_no": trimmed(get("house_no").as_ref()), "street": trimmed(get("street").as_ref()),
                "quarter": quarter, "ward": ward,
                "map_sheet": if sheet_no.is_empty() { Value::Null } else { json!(sheet_no) },
                "parcel_no": if parcel_no.is_empty() { Value::Null } else { json!(parcel_no) },
                "land_type": land_type, "parcel_area": parcel_area, "recover_area": recover_area,
                "recover_kind": recover_kind, "legal_status": legal_status,
                "assets": assets, "assets_note": if assets_unknown.is_empty() { Value::Null } else { json!(assets_unknown.join("; ")) },
                "team_dept_id": team, "note": trimmed(get("note").as_ref()),
            },
        }));
        let _ = line;
        i += 1;
    }
    let mapped: Vec<Value> = IMPORT_COLS
        .iter()
        .filter(|(k, _, _)| map.contains_key(*k))
        .map(|(k, label, _)| json!({ "key": k, "label": label, "column": headers.get(map[*k]).cloned().unwrap_or_default() }))
        .collect();
    let missing: Vec<Value> = IMPORT_COLS.iter().filter(|(k, _, _)| !map.contains_key(*k)).map(|(_, label, _)| json!(label)).collect();
    Ok(json!({ "header_row": header_idx + 1, "sheet": sheet_name, "mapped": mapped, "missing": missing, "rows": out }))
}

/// Kiểm quyền nhập + dự án hợp lệ (như `importGuard`). Trả về id dự án.
async fn import_guard(svc: &GpmbService, a: &Access, b: &Value) -> R<i64> {
    need(a.manage_any(), "Chỉ cán bộ bồi thường (quyền gpmb.manage) được nhập hồ sơ")?;
    let pid = js_int(b.get("project_id").unwrap_or(&Value::Null)).unwrap_or(0);
    if pid == 0 || (svc.has_ipm().await && !svc.project_exists(pid).await) {
        return Err(bad("Chọn dự án hợp lệ"));
    }
    Ok(pid)
}

const XLSX_MIME: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
fn attachment(mime: &str, name: &str, bytes: Vec<u8>) -> axum::response::Response {
    use axum::http::header;
    use axum::response::IntoResponse;
    let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    (
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}")),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    )
        .into_response()
}

pub(super) async fn import_template(Extension(svc): Svc, AuthUser(u): AuthUser) -> axum::response::Response {
    let a = svc.access(&u).await;
    if !a.can_view() {
        return forbidden("Bạn không có quyền xem hồ sơ bồi thường, GPMB");
    }
    let headers: Vec<&str> = IMPORT_COLS.iter().map(|(_, l, _)| *l).collect();
    let sample = [
        "", "Hộ gia đình", "Nguyễn Văn A; Trần Thị B", "", "", "12/3", "Bình Quới", "Khu phố 17", "Bình Quới", "5", "123", "Đất ở", "120.5", "45.2", "Một phần",
        "Có giấy chứng nhận quyền sử dụng đất", "Nhà ở; Cây trồng", "Tổ 1", "Dòng mẫu — xóa trước khi nhập",
    ];
    let row: Vec<String> = sample.iter().map(|s| (*s).to_string()).collect();
    match crate::docgen::xlsx_bytes("Danh sách hồ sơ", &headers, &[row]) {
        Ok(buf) => attachment(XLSX_MIME, "mau-nhap-ho-so-gpmb.xlsx", buf),
        Err(_) => bad("Không dựng được tệp mẫu"),
    }
}

pub(super) async fn import_preview(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let pid = import_guard(&svc, &a, &b).await?;
    let mut out = parse_import(&svc, pid, b.get("file_b64").and_then(Value::as_str).unwrap_or("")).await?;
    let rows = out["rows"].as_array().cloned().unwrap_or_default();
    let total = rows.len();
    let error = rows.iter().filter(|x| !x["errors"].as_array().map(|e| e.is_empty()).unwrap_or(true)).count();
    let duplicate = rows
        .iter()
        .filter(|x| x["errors"].as_array().map(|e| e.is_empty()).unwrap_or(false) && !x["duplicate"].is_null())
        .count();
    out["counts"] = json!({ "total": total, "error": error, "duplicate": duplicate, "ok": total - error - duplicate });
    ok(out)
}

pub(super) async fn import_commit(Extension(svc): Svc, State(st): State<AppState>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let a = svc.access(&u).await;
    let pid = import_guard(&svc, &a, &b).await?;
    let include_dup = truthy_body(&b, "include_duplicates");
    let out = parse_import(&svc, pid, b.get("file_b64").and_then(Value::as_str).unwrap_or("")).await?;
    let rows = out["rows"].as_array().cloned().unwrap_or_default();
    let (mut created, mut skipped) = (0i64, 0i64);
    let t = now_str();
    let mut new_cases: Vec<Value> = vec![];
    let _g = WRITE_LOCK.lock().await;
    // Mã tự sinh tính TRƯỚC khi mở giao dịch (không gọi pool trong transaction → tránh khóa SQLite).
    // `maxn` theo dõi số lớn nhất của họ mã theo tiền tố dự án, cập nhật theo cả mã tự sinh lẫn mã nhập
    // có cùng tiền tố — khớp việc `nextCode` của Node truy vấn lại mỗi lần (thấy các dòng vừa chèn).
    let project = svc.project(pid).await;
    let prefix = format!("{}-", project.as_ref().map(|p| vs(p, "code")).filter(|c| !c.is_empty()).unwrap_or_else(|| "HS".into()));
    let mut maxn = all(&svc.db, "SELECT code FROM gpmb_cases WHERE project_id = ? AND code LIKE ?", &[P::I(pid), P::S(format!("{prefix}%"))])
        .await
        .iter()
        .filter_map(|x| leading_int(vs(x, "code").get(prefix.len()..).unwrap_or("")))
        .max()
        .unwrap_or(0)
        .max(0);
    let mut tx = begin(&svc.db).await?;
    for x in &rows {
        let has_err = !x["errors"].as_array().map(|e| e.is_empty()).unwrap_or(true);
        let dup = !x["duplicate"].is_null();
        if has_err || (dup && !include_dup) {
            skipped += 1;
            continue;
        }
        let d = &x["data"];
        let code = match d["code"].as_str().filter(|s| !s.is_empty()) {
            Some(c) => {
                if let Some(suf) = c.strip_prefix(&prefix).and_then(leading_int) {
                    maxn = maxn.max(suf);
                }
                c.to_string()
            }
            None => {
                maxn += 1;
                format!("{prefix}{maxn:04}")
            }
        };
        let team_id = d["team_dept_id"].as_i64().or(if a.mine.len() == 1 { Some(a.mine[0]) } else { None });
        let assets = d["assets"].as_array().cloned().unwrap_or_default();
        let owners: Vec<Owner> = d["owners"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .iter()
            .map(|o| Owner {
                full_name: vs(o, "full_name"),
                role: o["role"].as_str().map(String::from),
                id_number: o["id_number"].as_str().map(String::from),
                phone: o["phone"].as_str().map(String::from),
                address: None,
            })
            .collect();
        let sopt = |k: &str| d[k].as_str().map_or(P::N, |s| P::S(s.to_string()));
        let nopt = |k: &str| d[k].as_f64().map_or(P::N, P::R);
        let cols: Vec<(&'static str, P)> = vec![
            ("project_id", P::I(pid)),
            ("code", P::S(code.clone())),
            ("kind", P::S(vs(d, "kind"))),
            ("house_no", sopt("house_no")),
            ("street", sopt("street")),
            ("quarter", sopt("quarter")),
            ("ward", sopt("ward")),
            ("map_sheet", sopt("map_sheet")),
            ("parcel_no", sopt("parcel_no")),
            ("land_type", sopt("land_type")),
            ("parcel_area", nopt("parcel_area")),
            ("recover_area", nopt("recover_area")),
            ("recover_kind", sopt("recover_kind")),
            ("legal_status", sopt("legal_status")),
            ("assets", P::S(Value::Array(assets).to_string())),
            ("assets_note", sopt("assets_note")),
            ("team_dept_id", team_id.map_or(P::N, P::I)),
            ("note", sopt("note")),
            ("status", P::S("open".into())),
            ("enforce", P::I(0)),
            ("created_by", P::I(u.id)),
            ("created_at", P::S(t.clone())),
            ("updated_at", P::S(t.clone())),
        ];
        let id = tx_insert(&mut tx, "gpmb_cases", &cols).await?;
        save_owners(&mut tx, id, &owners).await?;
        new_cases.push(json!({ "id": id, "code": code }));
        created += 1;
    }
    commit(tx).await?;
    svc.audit(u.id, "gpmb.import", "gpmb", None, &format!("Nhập {created} hồ sơ từ Excel (bỏ qua {skipped} dòng)"), Some(json!({ "project_id": pid }))).await;
    for c in &new_cases {
        emit_updated(&st, c, "created", u.id);
    }
    ok(json!({ "created": created, "skipped": skipped }))
}

/// Liệt kê phiếu quy trình bồi thường (route dữ liệu thuần). Lọc theo quyền xem của module Quy trình.
pub(super) async fn wf_jobs(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    let a = svc.access(&u).await;
    view_guard(&a)?;
    let ws = crate::workflow::WorkflowService::new(svc.db.clone());
    let mut wh = vec!["j.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if q.get("all").map(String::as_str) != Some("1") {
        wh.push("(t.name LIKE '%bồi thường%' OR t.name LIKE '%Bồi thường%' OR t.code IN ('BTBQ','BTM2'))".into());
    }
    if let Some(s) = q.get("q").filter(|s| !s.is_empty()) {
        wh.push("(j.code LIKE ? OR j.counter_no LIKE ? OR j.title LIKE ?)".into());
        let like = format!("%{s}%");
        ps.extend([P::S(like.clone()), P::S(like.clone()), P::S(like)]);
    }
    let sql = format!(
        "SELECT j.id, j.code, j.counter_no, j.title, j.status, j.current_step_id, j.template_id, t.name AS template_name \
         FROM wf_jobs j JOIN wf_templates t ON t.id = j.template_id WHERE {} ORDER BY j.id DESC",
        wh.join(" AND ")
    );
    let candidates = all(&svc.db, &sql, &ps).await;
    // Phiếu đã liên kết với hồ sơ (map job_id → mã hồ sơ).
    let mut linked: HashMap<i64, String> = HashMap::new();
    for x in all(&svc.db, "SELECT workflow_job_id, code FROM gpmb_cases WHERE deleted_at IS NULL AND workflow_job_id IS NOT NULL", &[]).await {
        if let Some(jid) = x["workflow_job_id"].as_i64() {
            linked.insert(jid, vs(&x, "code"));
        }
    }
    let mut outv: Vec<Value> = vec![];
    for j in &candidates {
        if outv.len() >= 40 {
            break;
        }
        // Lọc đúng theo `visibleWhere` của Node: dùng kiểm quyền xem phiếu của module Quy trình.
        if !ws.can_view(&u, j).await {
            continue;
        }
        let step_name = match j["current_step_id"].as_i64() {
            Some(sid) => one(&svc.db, "SELECT name FROM wf_steps WHERE id = ?", &[P::I(sid)]).await.map(|s| vs(&s, "name")),
            None => None,
        };
        let jid = vi(j, "id");
        outv.push(json!({
            "id": jid, "code": j["code"], "counter_no": j["counter_no"], "title": j["title"], "status": j["status"],
            "template_name": j["template_name"], "step_name": step_name, "linked_case": linked.get(&jid),
        }));
    }
    ok(json!(outv))
}
