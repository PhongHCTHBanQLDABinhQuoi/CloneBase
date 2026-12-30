//! `/api/ipm/*` — dự án, quyết định (chủ trương, phê duyệt, điều chỉnh), hồ sơ pháp lý, tiến độ.

use super::*;
use crate::recruit::{begin, commit, conflict, exec, insert, tx_insert, update, Field, T};
use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::Json;

type Qs = Query<HashMap<String, String>>;
const MONEY: T = T::Int(0, 1_000_000_000_000_000);

pub(super) fn valid(t: Table, k: &str) -> bool {
    t.iter().any(|(c, _)| *c == k)
}
fn name_or(t: Table, k: &str) -> String {
    let n = lookup_name(t, k);
    if n.is_empty() { k.to_string() } else { n.to_string() }
}

const PROJECT_SCHEMA: &[Field] = &[
    ("code", T::Str(40), true, "Mã dự án"), ("name", T::Str(500), true, "Tên dự án"), ("group_code", T::Str(30), false, "Nhóm dự án"),
    ("work_type", T::Str(30), false, "Loại công trình"), ("work_level", T::Str(30), false, "Cấp công trình"), ("location", T::Str(500), false, "Địa điểm"),
    ("scale", T::Str(3000), false, "Quy mô"), ("investor", T::Str(300), false, "Chủ đầu tư"), ("decision_level", T::Str(30), false, "Cấp quyết định đầu tư"),
    ("start_year", T::Int(2000, 2100), false, "Năm bắt đầu"), ("end_year", T::Int(2000, 2100), false, "Năm hoàn thành"),
    ("phase", T::Enum(PHASES), false, "Giai đoạn"), ("status", T::Enum(STATUSES), false, "Trạng thái"),
    ("department_id", T::Int(i64::MIN, i64::MAX), false, "Phòng phụ trách"), ("officer_id", T::Int(i64::MIN, i64::MAX), false, "Cán bộ phụ trách"),
    ("task_project_id", T::Int(i64::MIN, i64::MAX), false, "Dự án bên Công việc"), ("description", T::Str(4000), false, "Ghi chú"),
];

/// Chuẩn hóa nguồn vốn (mảng → JSON, tối đa 20 mã khác nhau) và kiểm tham chiếu.
async fn clean_project(svc: &IpmService, body: &Value, d: &mut Data) -> R<()> {
    if let Some(v) = body.get("funding_sources") {
        let list: Vec<String> = match v {
            Value::Null => vec![],
            Value::Array(a) => a.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).filter(|x| !x.is_empty()).collect(),
            _ => return Err(bad("Nguồn vốn phải là danh sách")),
        };
        let mut uniq: Vec<String> = Vec::new();
        for x in list {
            if !uniq.contains(&x) {
                uniq.push(x);
            }
        }
        uniq.truncate(20);
        d.set("funding_sources", s(json!(uniq).to_string()));
    }
    if let (Some(a), Some(b)) = (d.i("start_year"), d.i("end_year")) {
        if b < a {
            return Err(bad("Năm hoàn thành phải từ năm bắt đầu trở đi"));
        }
    }
    if let Some(o) = d.i("officer_id").filter(|x| *x != 0) {
        if count(&svc.db, "SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(o)]).await == 0 {
            return Err(bad("Cán bộ phụ trách không tồn tại"));
        }
    }
    if let Some(o) = d.i("department_id").filter(|x| *x != 0) {
        if count(&svc.db, "SELECT COUNT(*) FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(o)]).await == 0 {
            return Err(bad("Phòng phụ trách không tồn tại"));
        }
    }
    if let Some(o) = d.i("task_project_id").filter(|x| *x != 0) {
        if count(&svc.db, "SELECT COUNT(*) FROM task_projects WHERE id = ? AND deleted_at IS NULL", &[P::I(o)]).await == 0 {
            return Err(bad("Dự án bên Công việc không tồn tại"));
        }
    }
    Ok(())
}
async fn code_taken(svc: &IpmService, code: &str, except: i64) -> bool {
    let want = code.trim().to_lowercase();
    all(&svc.db, "SELECT code FROM ipm_projects WHERE deleted_at IS NULL AND id <> ?", &[P::I(except)]).await.iter().any(|x| vs(x, "code").trim().to_lowercase() == want)
}
async fn project_or_404(svc: &IpmService, id: i64) -> R<Value> {
    svc.get_project(id).await.ok_or_else(|| not_found("Không tìm thấy dự án"))
}

pub(super) async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem danh mục dự án")?;
    let mut w = vec!["p.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(x) = q.get("phase").filter(|x| valid(PHASES, x)) {
        w.push("p.phase = ?".into());
        ps.push(s(x.as_str()));
    }
    match q.get("status").map(String::as_str) {
        Some("open") => w.push("p.status IN ('active','paused')".into()),
        Some(x) if valid(STATUSES, x) => {
            w.push("p.status = ?".into());
            ps.push(s(x));
        }
        _ => {}
    }
    if let Some(x) = q.get("group").filter(|x| !x.is_empty()) {
        w.push("p.group_code = ?".into());
        ps.push(s(x.as_str()));
    }
    if let Some(x) = q.get("source").filter(|x| !x.is_empty()) {
        w.push("p.funding_sources LIKE ?".into());
        ps.push(s(format!("%\"{}\"%", x.replace(['%', '_', '"'], ""))));
    }
    if let Some(x) = q_int(&q, "officer") {
        w.push("p.officer_id = ?".into());
        ps.push(P::I(x));
    }
    if q.get("mine").map(String::as_str) == Some("1") {
        w.push("p.officer_id = ?".into());
        ps.push(P::I(u.id));
    }
    if let Some(x) = q.get("q").filter(|x| !x.is_empty()) {
        w.push("(p.code LIKE ? OR p.name LIKE ? OR p.location LIKE ?)".into());
        for _ in 0..3 {
            ps.push(s(format!("%{x}%")));
        }
    }
    let rows = all(&svc.db, &format!("SELECT p.* FROM ipm_projects p WHERE {} ORDER BY p.code", w.join(" AND ")), &ps).await;
    let dm = svc.decisions_map(&id_list(&rows, "id")).await;
    let cat = svc.cat().await;
    let mut out = Vec::new();
    for p in &rows {
        out.push(svc.decorate_project(p, &u, dm.get(&vi(p, "id")).map(Vec::as_slice).unwrap_or(&[]), &cat).await);
    }
    if IpmService::can_finance(&u) {
        let year = q_int(&q, "year").unwrap_or_else(|| today()[..4].parse().unwrap_or(2026));
        let o = svc.options().await;
        let cap = svc.capital_summary(&o, &cat, year, None, None, None).await;
        for p in out.iter_mut() {
            let pid = vi(p, "id");
            let (plan, disb) = cap.iter().filter(|x| x.project_id == pid).fold((0, 0), |a, x| (a.0 + x.plan, a.1 + x.disbursed));
            if let Some(m) = p.as_object_mut() {
                m.insert("year_plan".into(), json!(plan));
                m.insert("year_disbursed".into(), json!(disb));
                IpmService::late_flag(&o, year, plan, disb).put(m);
            }
        }
    }
    ok(Value::Array(out))
}

/// Chủ đầu tư ghi vào dự án mới khi người tạo bỏ trống: tên cơ quan đang cài.
async fn chu_dau_tu_mac_dinh(db: &sqlx::SqlitePool) -> String {
    platform_core::cau_hinh::chuoi(db, "org.name").await.unwrap_or_else(|| platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH.into())
}

pub(super) async fn create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Chỉ Phòng Quản lý công trình xây dựng (quyền ipm.manage) được thêm dự án")?;
    let mut d = validate(&b, PROJECT_SCHEMA, false)?;
    clean_project(&svc, &b, &mut d).await?;
    let code = d.s("code").unwrap_or_default();
    if code_taken(&svc, &code, 0).await {
        return Err(conflict(&format!("Mã dự án {code} đã tồn tại")));
    }
    let name = d.s("name").unwrap_or_default();
    let officer = d.i("officer_id").filter(|x| *x != 0);
    let investor = chu_dau_tu_mac_dinh(&svc.db).await;
    let mut cols = with_defaults(vec![
        ("investor", s(&investor)), ("phase", s("prepare")), ("status", s("active")), ("funding_sources", s("[]")),
    ], d);
    cols.extend([("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_projects", &cols).await?;
    svc.audit(u.id, "ipm.project.create", "ipm_project", Some(id), &format!("Thêm dự án {code}: {name}")).await;
    if let Some(o) = officer.filter(|o| *o != u.id) {
        svc.notify(&[o], "ipm.assigned", &format!("Bạn được giao phụ trách dự án {code}: {name}"), None, &format!("/ipm/projects/{id}"), "ipm_project", id, Some(u.id)).await;
    }
    ok(json!({ "id": id }))
}

/// Liên kết sang dự án bên Công việc trong chi tiết dự án ipm. Tên/trạng thái chỉ trả khi người xem qua được kiểm quyền
/// per-object của phân hệ Công việc (thực thể `task_project` — đúng luật của `GET /api/tasks/projects/{id}`); không thì chỉ
/// `{ id }` (dự án Công việc riêng tư không lộ tên). Dự án Công việc đã xóa → `null`. Khớp `routes-projects.js` của Node.
fn task_project_out(row: Option<Value>, can_view: bool) -> Value {
    match row {
        None => Value::Null,
        Some(r) if can_view => json!({ "id": r["id"], "name": r["name"], "status": r["status"] }),
        Some(r) => json!({ "id": r["id"] }),
    }
}

pub(super) async fn detail(State(st): State<crate::AppState>, Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem dự án")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let pid = vi(&p, "id");
    let cat = svc.cat().await;
    let decs = svc.decisions_of(pid).await;
    let mut out = svc.decorate_project(&p, &u, &decs, &cat).await;
    let ds: Vec<Value> = decs.iter().map(|d| {
        let mut x = d.clone();
        x["kind_name"] = json!(name_or(DECISION_KINDS, &vs(d, "kind")));
        IpmService::strip_values(x, &u)
    }).collect();
    let td = today();
    let n = |sql: &'static str, extra: Option<P>| {
        let svc = svc.clone();
        async move {
            let mut ps = vec![P::I(pid)];
            ps.extend(extra);
            count(&svc.db, sql, &ps).await
        }
    };
    let counts = json!({
        "legal": n("SELECT COUNT(*) FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL AND status <> 'na'", None).await,
        "legal_done": n("SELECT COUNT(*) FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL AND status = 'done'", None).await,
        "legal_overdue": n("SELECT COUNT(*) FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL AND status IN ('todo','doing') AND due_date < ?", Some(s(&td))).await,
        "packages": n("SELECT COUNT(*) FROM ipm_packages WHERE project_id = ? AND deleted_at IS NULL", None).await,
        "contracts": n("SELECT COUNT(*) FROM ipm_contracts WHERE project_id = ? AND deleted_at IS NULL", None).await,
        "milestones": n("SELECT COUNT(*) FROM ipm_milestones WHERE project_id = ? AND deleted_at IS NULL", None).await,
    });
    let task_project = match p["task_project_id"].as_i64() {
        Some(tp) => {
            let row = one(&svc.db, "SELECT id, name, status FROM task_projects WHERE id = ? AND deleted_at IS NULL", &[P::I(tp)]).await;
            let can_see = row.is_some() && st.entities.can_view(&u, "task_project", tp).await;
            task_project_out(row, can_see)
        }
        None => Value::Null,
    };
    let finance = if IpmService::can_finance(&u) {
        let year = q_int(&q, "year").unwrap_or_else(|| td[..4].parse().unwrap_or(2026));
        let o = svc.options().await;
        let mut f = objm(&svc.monthly(&o, year, Some(pid), None).await);
        f.remove("months");
        f.insert("year".into(), json!(year));
        f.insert("cumulative".into(), json!(svc.disb_cumulative(pid, "9999-12-31").await));
        Some(Value::Object(f))
    } else {
        None
    };
    let gpmb = svc.gpmb_stats(pid).await;
    // Cờ quyền PER-OBJECT của chính bản ghi này (thực thể `ipm_project`): giao diện cần biết có được
    // mở tab "Trao đổi & tệp" hay không. Hỏi THẲNG tầng kiểm quyền đang chặn `/api/files` và
    // `/api/comments` (không chép lại luật) → cờ luôn đúng bằng quyền thật; quản trị `*` không vượt.
    let mut perms = IpmService::perms_of(&u);
    if let Some(pm) = perms.as_object_mut() {
        pm.insert("files".into(), json!(st.entities.can_view(&u, "ipm_project", pid).await));
        pm.insert("comment".into(), json!(st.entities.can_comment(&u, "ipm_project", pid).await));
        pm.insert("attach".into(), json!(st.entities.can_attach(&u, "ipm_project", pid).await));
    }
    if let Some(m) = out.as_object_mut() {
        m.insert("decisions".into(), Value::Array(ds));
        m.insert("counts".into(), counts);
        if p["task_project_id"].as_i64().is_some() {
            m.insert("task_project".into(), task_project);
        }
        if let Some(f) = finance {
            m.insert("finance".into(), f);
        }
        if !gpmb.is_null() {
            m.insert("gpmb".into(), gpmb);
        }
        m.insert("perms".into(), perms);
    }
    ok(out)
}

pub(super) async fn update_project(svc: &IpmService, u: &User, id: &str, b: &Value) -> Out {
    need(IpmService::can_manage(u), "Bạn không có quyền sửa dự án")?;
    let p = project_or_404(svc, id_of(id, "dự án")?).await?;
    let mut d = validate(b, PROJECT_SCHEMA, true)?;
    clean_project(svc, b, &mut d).await?;
    if let Some(c) = d.s("code") {
        if code_taken(svc, &c, vi(&p, "id")).await {
            return Err(conflict(&format!("Mã dự án {c} đã tồn tại")));
        }
    }
    if d.get("start_year").is_none() {
        if let (Some(e), Some(sy)) = (d.i("end_year"), p["start_year"].as_i64().filter(|x| *x != 0)) {
            if e < sy {
                return Err(bad("Năm hoàn thành phải từ năm bắt đầu trở đi"));
            }
        }
    }
    let new_officer = d.i("officer_id").filter(|o| *o != 0);
    let (code, name) = (d.s("code").unwrap_or_else(|| vs(&p, "code")), d.s("name").unwrap_or_else(|| vs(&p, "name")));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    let fields: Vec<&str> = cols.iter().map(|c| c.0).filter(|k| *k != "updated_at").collect();
    let msg = format!("Cập nhật dự án {code} ({})", fields.join(", "));
    update(&svc.db, "ipm_projects", vi(&p, "id"), &cols).await?;
    svc.audit(u.id, "ipm.project.update", "ipm_project", Some(vi(&p, "id")), &msg).await;
    if let Some(o) = new_officer.filter(|o| Some(*o) != p["officer_id"].as_i64() && *o != u.id) {
        svc.notify(&[o], "ipm.assigned", &format!("Bạn được giao phụ trách dự án {code}: {name}"), None, &format!("/ipm/projects/{}", vi(&p, "id")), "ipm_project", vi(&p, "id"), Some(u.id)).await;
    }
    ok(json!({ "ok": true }))
}
pub(super) async fn project_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    update_project(&svc, &u, &id, &b).await
}

pub(super) async fn remove(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền xóa dự án")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let pid = vi(&p, "id");
    let used = count(&svc.db, "SELECT COUNT(*) FROM ipm_contracts WHERE project_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await
        + count(&svc.db, "SELECT COUNT(*) FROM ipm_disbursements WHERE project_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await
        + count(&svc.db, "SELECT COUNT(*) FROM ipm_capital_plans WHERE project_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await;
    if used > 0 {
        return Err(bad("Dự án đã có hợp đồng, kế hoạch vốn hoặc giải ngân — không xóa được. Chuyển trạng thái sang “Dừng thực hiện” nếu cần."));
    }
    if svc.gpmb_total(pid).await > 0 {
        return Err(bad("Dự án đang có hồ sơ bồi thường, GPMB — không xóa được."));
    }
    exec(&svc.db, "UPDATE ipm_projects SET deleted_at = ?, updated_at = ? WHERE id = ?", &[t(), t(), P::I(pid)]).await?;
    svc.audit(u.id, "ipm.project.delete", "ipm_project", Some(pid), &format!("Xóa dự án {}", vs(&p, "code"))).await;
    ok(json!({ "ok": true }))
}

// ── QUYẾT ĐỊNH ────────────────────────────────────────────────────────────────────────────────
fn decision_schema() -> Vec<Field> {
    let mut v: Vec<Field> = vec![
        ("kind", T::Enum(DECISION_KINDS), true, "Loại quyết định"), ("number", T::Str(100), true, "Số quyết định"),
        ("date", T::Date, true, "Ngày quyết định"), ("authority", T::Str(200), false, "Cơ quan ban hành"), ("total", MONEY, false, "Tổng mức đầu tư"),
    ];
    for (k, _) in COST_FIELDS.iter() {
        v.push((*k, MONEY, false, "Chi phí"));
    }
    v.push(("content", T::Str(3000), false, "Nội dung"));
    v
}
fn clean_decision(u: &User, d: &mut Data) {
    if !IpmService::can_values(u) {
        let mut keys: Vec<&str> = vec!["total"];
        keys.extend(COST_FIELDS.iter().map(|c| c.0));
        omit(d, &keys);
    }
    let parts: Vec<i64> = COST_FIELDS.iter().filter_map(|(k, _)| d.i(k)).collect();
    if !parts.is_empty() && matches!(d.get("total"), None | Some(P::N)) {
        d.set("total", P::I(parts.iter().sum()));
    }
}
pub(super) async fn decision_create(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật quyết định của dự án")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let mut d = validate(&b, &decision_schema(), false)?;
    clean_decision(&u, &mut d);
    let (kind, number) = (d.s("kind").unwrap_or_default(), d.s("number").unwrap_or_default());
    if kind == "adjust" && count(&svc.db, "SELECT COUNT(*) FROM ipm_decisions WHERE project_id = ? AND kind = 'approve' AND deleted_at IS NULL", &[P::I(vi(&p, "id"))]).await == 0 {
        return Err(bad("Cần nhập quyết định phê duyệt dự án trước khi nhập quyết định điều chỉnh"));
    }
    let mut cols = with_defaults(vec![], d);
    cols.extend([("project_id", P::I(vi(&p, "id"))), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let did = insert(&svc.db, "ipm_decisions", &cols).await?;
    exec(&svc.db, "UPDATE ipm_projects SET updated_at = ? WHERE id = ?", &[t(), P::I(vi(&p, "id"))]).await?;
    svc.audit(u.id, "ipm.decision.create", "ipm_project", Some(vi(&p, "id")), &format!("{} số {number} (dự án {})", lookup_name(DECISION_KINDS, &kind), vs(&p, "code"))).await;
    ok(json!({ "id": did }))
}
async fn decision_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "quyết định")?;
    one(&svc.db, "SELECT * FROM ipm_decisions WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy quyết định"))
}
pub(super) async fn decision_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(did): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền sửa quyết định")?;
    let d0 = decision_or_404(&svc, &did).await?;
    let mut d = validate(&b, &decision_schema(), true)?;
    clean_decision(&u, &mut d);
    let number = d.s("number").unwrap_or_else(|| vs(&d0, "number"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_decisions", vi(&d0, "id"), &cols).await?;
    svc.audit(u.id, "ipm.decision.update", "ipm_project", Some(vi(&d0, "project_id")), &format!("Sửa quyết định số {number}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn decision_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(did): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền xóa quyết định")?;
    let d0 = decision_or_404(&svc, &did).await?;
    exec(&svc.db, "UPDATE ipm_decisions SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&d0, "id"))]).await?;
    svc.audit(u.id, "ipm.decision.delete", "ipm_project", Some(vi(&d0, "project_id")), &format!("Xóa quyết định số {}", vs(&d0, "number"))).await;
    ok(json!({ "ok": true }))
}

// ── HỒ SƠ PHÁP LÝ ─────────────────────────────────────────────────────────────────────────────
const LEGAL_SCHEMA: &[Field] = &[
    ("phase", T::Enum(PHASES), true, "Giai đoạn"), ("name", T::Str(500), true, "Tên thủ tục, hồ sơ"), ("basis", T::Str(500), false, "Căn cứ"),
    ("status", T::Enum(LEGAL_STATUS), false, "Trạng thái"), ("doc_no", T::Str(100), false, "Số văn bản"), ("doc_date", T::Date, false, "Ngày văn bản"),
    ("issuer", T::Str(200), false, "Cơ quan ban hành"), ("due_date", T::Date, false, "Hạn hoàn thành"), ("note", T::Str(2000), false, "Ghi chú"),
    ("sort_order", T::Int(0, 100000), false, ""),
];
fn phase_order(p: &str) -> i64 {
    match p { "prepare" => 1, "execute" => 2, _ => 3 }
}
pub(super) async fn legal_list(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem hồ sơ pháp lý")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let rows = all(&svc.db, "SELECT l.*, (SELECT COUNT(*) FROM files f WHERE f.entity = 'ipm_legal' AND f.entity_id = l.id AND f.deleted_at IS NULL) AS file_count \
        FROM ipm_legal_items l WHERE l.project_id = ? AND l.deleted_at IS NULL ORDER BY l.sort_order, l.id", &[P::I(vi(&p, "id"))]).await;
    let td = today();
    let mut out: Vec<Value> = rows.into_iter().map(|mut l| {
        let st = vs(&l, "status");
        let overdue = matches!(st.as_str(), "todo" | "doing") && !vs(&l, "due_date").is_empty() && vs(&l, "due_date") < td;
        l["phase_name"] = json!(lookup_name(PHASES, &vs(&l, "phase")));
        l["status_name"] = json!(name_or(LEGAL_STATUS, &st));
        l["overdue"] = json!(overdue);
        l
    }).collect();
    out.sort_by_key(|l| (phase_order(&vs(l, "phase")), vi(l, "sort_order"), vi(l, "id")));
    ok(Value::Array(out))
}
pub(super) async fn legal_create(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật hồ sơ pháp lý")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let d = validate(&b, LEGAL_SCHEMA, false)?;
    let name = d.s("name").unwrap_or_default();
    let sort = match d.i("sort_order") {
        Some(x) => x,
        None => count(&svc.db, "SELECT MAX(sort_order) FROM ipm_legal_items WHERE project_id = ?", &[P::I(vi(&p, "id"))]).await + 10,
    };
    let mut cols = with_defaults(vec![("status", s("todo"))], d);
    set_col(&mut cols, "sort_order", P::I(sort));
    cols.extend([("project_id", P::I(vi(&p, "id"))), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let lid = insert(&svc.db, "ipm_legal_items", &cols).await?;
    svc.audit(u.id, "ipm.legal.create", "ipm_project", Some(vi(&p, "id")), &format!("Thêm hồ sơ pháp lý “{name}” (dự án {})", vs(&p, "code"))).await;
    ok(json!({ "id": lid }))
}
/// Nạp danh mục thủ tục mẫu (bỏ qua thủ tục đã có cùng tên).
pub(super) async fn legal_template(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật hồ sơ pháp lý")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let pid = vi(&p, "id");
    let phase = b.get("phase").and_then(|x| x.as_str()).filter(|x| valid(PHASES, x)).map(String::from);
    let existing: Vec<String> = all(&svc.db, "SELECT name FROM ipm_legal_items WHERE project_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await.iter().map(|x| vs(x, "name").to_lowercase()).collect();
    let items: Vec<Value> = svc.cat_items("legal_steps").await.into_iter()
        .filter(|x| valid(PHASES, &vs(x, "phase")) && phase.as_ref().is_none_or(|ph| &vs(x, "phase") == ph) && !existing.contains(&vs(x, "name").to_lowercase()))
        .collect();
    let mut sort = count(&svc.db, "SELECT MAX(sort_order) FROM ipm_legal_items WHERE project_id = ?", &[P::I(pid)]).await;
    let mut tx = begin(&svc.db).await?;
    for it in &items {
        sort += 10;
        let note = it["note"].as_str().filter(|x| !x.is_empty()).map_or(P::N, s);
        tx_insert(&mut tx, "ipm_legal_items", &[("project_id", P::I(pid)), ("phase", s(vs(it, "phase"))), ("name", s(vs(it, "name"))), ("basis", note), ("status", s("todo")),
            ("sort_order", P::I(sort)), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]).await?;
    }
    commit(tx).await?;
    svc.audit(u.id, "ipm.legal.template", "ipm_project", Some(pid), &format!("Nạp {} thủ tục mẫu (dự án {})", items.len(), vs(&p, "code"))).await;
    ok(json!({ "added": items.len() }))
}
async fn legal_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "hồ sơ pháp lý")?;
    one(&svc.db, "SELECT * FROM ipm_legal_items WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy hồ sơ pháp lý"))
}
pub(super) async fn legal_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật hồ sơ pháp lý")?;
    let l = legal_or_404(&svc, &lid).await?;
    let d = validate(&b, LEGAL_SCHEMA, true)?;
    let (name, status) = (d.s("name").unwrap_or_else(|| vs(&l, "name")), d.s("status"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_legal_items", vi(&l, "id"), &cols).await?;
    let tail = status.map(|st| format!(": {}", lookup_name(LEGAL_STATUS, &st))).unwrap_or_default();
    svc.audit(u.id, "ipm.legal.update", "ipm_project", Some(vi(&l, "project_id")), &format!("Cập nhật hồ sơ pháp lý “{name}”{tail}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn legal_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(lid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền xóa hồ sơ pháp lý")?;
    let l = legal_or_404(&svc, &lid).await?;
    exec(&svc.db, "UPDATE ipm_legal_items SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&l, "id"))]).await?;
    svc.audit(u.id, "ipm.legal.delete", "ipm_project", Some(vi(&l, "project_id")), &format!("Xóa hồ sơ pháp lý “{}”", vs(&l, "name"))).await;
    ok(json!({ "ok": true }))
}

// ── TIẾN ĐỘ ───────────────────────────────────────────────────────────────────────────────────
const MS_SCHEMA: &[Field] = &[
    ("name", T::Str(300), true, "Tên mốc"), ("kind", T::Enum(MILESTONE_KINDS), false, "Loại mốc"), ("planned_date", T::Date, false, "Ngày kế hoạch"),
    ("actual_date", T::Date, false, "Ngày thực tế"), ("percent", T::Num(0.0, 100.0), false, "Khối lượng hoàn thành (%)"), ("note", T::Str(2000), false, "Ghi chú"),
    ("sort_order", T::Int(0, 100000), false, ""),
];
pub(super) async fn progress_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem tiến độ")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let pid = vi(&p, "id");
    let td = today();
    let ms = all(&svc.db, "SELECT * FROM ipm_milestones WHERE project_id = ? AND deleted_at IS NULL ORDER BY COALESCE(planned_date, actual_date, '9999'), sort_order, id", &[P::I(pid)]).await;
    let milestones: Vec<Value> = ms.into_iter().map(|mut m| {
        let (planned, actual) = (vs(&m, "planned_date"), vs(&m, "actual_date"));
        let late = !planned.is_empty() && if !actual.is_empty() { actual > planned } else { planned < td };
        let delay = if late { day_diff(if actual.is_empty() { &td } else { &actual }, &planned) } else { 0 };
        m["kind_name"] = json!(name_or(MILESTONE_KINDS, &vs(&m, "kind")));
        m["late"] = json!(late);
        m["delay_days"] = json!(delay);
        m
    }).collect();
    let log = all(&svc.db, "SELECT g.*, u.full_name AS user_name FROM ipm_progress_log g LEFT JOIN users u ON u.id = g.created_by WHERE g.project_id = ? ORDER BY g.log_date DESC, g.id DESC LIMIT 100", &[P::I(pid)]).await;
    ok(json!({ "progress_pct": p["progress_pct"], "progress_date": p["progress_date"], "milestones": milestones, "log": log }))
}
pub(super) async fn milestone_create(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật tiến độ")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let d = validate(&b, MS_SCHEMA, false)?;
    let name = d.s("name").unwrap_or_default();
    let mut cols = with_defaults(vec![("kind", s("other"))], d);
    cols.extend([("project_id", P::I(vi(&p, "id"))), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let mid = insert(&svc.db, "ipm_milestones", &cols).await?;
    svc.audit(u.id, "ipm.milestone.create", "ipm_project", Some(vi(&p, "id")), &format!("Thêm mốc tiến độ “{name}” (dự án {})", vs(&p, "code"))).await;
    ok(json!({ "id": mid }))
}
async fn ms_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "mốc tiến độ")?;
    one(&svc.db, "SELECT * FROM ipm_milestones WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy mốc tiến độ"))
}
pub(super) async fn milestone_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật tiến độ")?;
    let m = ms_or_404(&svc, &mid).await?;
    let d = validate(&b, MS_SCHEMA, true)?;
    let name = d.s("name").unwrap_or_else(|| vs(&m, "name"));
    let date_changed = d.get("planned_date").is_some() && d.s("planned_date").unwrap_or_default() != vs(&m, "planned_date");
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    if date_changed {
        cols.push(("reminded_at", P::N));
    }
    update(&svc.db, "ipm_milestones", vi(&m, "id"), &cols).await?;
    svc.audit(u.id, "ipm.milestone.update", "ipm_project", Some(vi(&m, "project_id")), &format!("Cập nhật mốc tiến độ “{name}”")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn milestone_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(mid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền xóa mốc tiến độ")?;
    let m = ms_or_404(&svc, &mid).await?;
    exec(&svc.db, "UPDATE ipm_milestones SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&m, "id"))]).await?;
    svc.audit(u.id, "ipm.milestone.delete", "ipm_project", Some(vi(&m, "project_id")), &format!("Xóa mốc tiến độ “{}”", vs(&m, "name"))).await;
    ok(json!({ "ok": true }))
}
/// Cập nhật % khối lượng hoàn thành của dự án (ghi nhật ký tiến độ).
pub(super) async fn progress_post(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật tiến độ")?;
    let p = project_or_404(&svc, id_of(&id, "dự án")?).await?;
    let pid = vi(&p, "id");
    let d = validate(&b, &[("log_date", T::Date, true, "Ngày cập nhật"), ("percent", T::Num(0.0, 100.0), true, "Khối lượng hoàn thành (%)"), ("note", T::Str(2000), false, "Ghi chú")], false)?;
    if d.s("log_date").unwrap_or_default() > today() {
        return Err(bad("Ngày cập nhật không được sau ngày hôm nay"));
    }
    let pct = d.f("percent").unwrap_or(0.0);
    let mut cols = with_defaults(vec![], d);
    cols.extend([("project_id", P::I(pid)), ("created_by", P::I(u.id)), ("created_at", t())]);
    insert(&svc.db, "ipm_progress_log", &cols).await?;
    if let Some(latest) = one(&svc.db, "SELECT log_date, percent FROM ipm_progress_log WHERE project_id = ? ORDER BY log_date DESC, id DESC LIMIT 1", &[P::I(pid)]).await {
        exec(&svc.db, "UPDATE ipm_projects SET progress_pct = ?, progress_date = ?, updated_at = ? WHERE id = ?", &[P::R(vf(&latest, "percent")), s(vs(&latest, "log_date")), t(), P::I(pid)]).await?;
    }
    svc.audit(u.id, "ipm.progress", "ipm_project", Some(pid), &format!("Cập nhật khối lượng hoàn thành {pct}% (dự án {})", vs(&p, "code"))).await;
    ok(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Người không xem được dự án Công việc (riêng tư) chỉ nhận `{ id }` — không lộ tên, trạng thái.
    #[test]
    fn task_project_hides_name_and_status_without_view_right() {
        let row = || Some(json!({ "id": 1, "name": "Dự án riêng tư", "status": "active" }));
        assert_eq!(task_project_out(row(), true), json!({ "id": 1, "name": "Dự án riêng tư", "status": "active" }));
        let hidden = task_project_out(row(), false);
        assert_eq!(hidden, json!({ "id": 1 }));
        assert!(hidden.get("name").is_none() && hidden.get("status").is_none());
    }

    /// Dự án Công việc đã xóa (không còn bản ghi) → `null`, bất kể quyền.
    #[test]
    fn task_project_missing_row_is_null() {
        assert_eq!(task_project_out(None, true), Value::Null);
        assert_eq!(task_project_out(None, false), Value::Null);
    }
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[tokio::test]
    async fn chu_dau_tu_theo_ten_co_quan() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)").execute(&db).await.unwrap();
        assert_eq!(chu_dau_tu_mac_dinh(&db).await, platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH);
        sqlx::query("INSERT INTO settings VALUES ('org.name', '\"Cơ quan Thử\"')").execute(&db).await.unwrap();
        assert_eq!(chu_dau_tu_mac_dinh(&db).await, "Cơ quan Thử");
    }
}
