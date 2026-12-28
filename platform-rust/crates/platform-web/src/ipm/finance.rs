//! `/api/ipm/*` — tài chính dự án (chỉ người được cấp TRỰC TIẾP `ipm.finance`): kế hoạch vốn năm theo dự án và nguồn,
//! giải ngân từng lần (tạm ứng, thanh toán, thu hồi tạm ứng, chi khác), tỷ lệ theo tháng, cảnh báo chậm giải ngân.

use super::*;
use crate::recruit::{exec, insert, update, Field, T};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::Json;
use super::projects::valid;

type Qs = Query<HashMap<String, String>>;
const ANY_INT: T = T::Int(i64::MIN, i64::MAX);
const BIG: i64 = 1_000_000_000_000_000;

fn fin(u: &User) -> R<()> {
    need(IpmService::can_finance(u), "Chỉ người có quyền tài chính dự án (ipm.finance) được xem, cập nhật vốn và giải ngân")
}
fn name_or(t: Table, k: &str) -> String {
    let n = lookup_name(t, k);
    if n.is_empty() { k.to_string() } else { n.to_string() }
}

// ── KẾ HOẠCH VỐN ──────────────────────────────────────────────────────────────────────────────
const PLAN_SCHEMA: &[Field] = &[
    ("project_id", ANY_INT, true, "Dự án"), ("year", T::Int(2000, 2100), true, "Năm kế hoạch"), ("funding_source", T::Str(30), true, "Nguồn vốn"),
    ("kind", T::Enum(PLAN_KINDS), true, "Loại kế hoạch"), ("amount", T::Int(-BIG, BIG), true, "Số vốn"), ("decision_no", T::Str(100), false, "Số quyết định giao vốn"),
    ("decision_date", T::Date, false, "Ngày quyết định"), ("note", T::Str(2000), false, "Ghi chú"),
];
async fn check_plan(svc: &IpmService, m: &Map<String, Value>) -> R<()> {
    if let Some(pid) = m.get("project_id").and_then(|x| x.as_i64()).filter(|x| *x != 0) {
        if svc.get_project(pid).await.is_none() {
            return Err(bad("Dự án không tồn tại"));
        }
    }
    let kind = m.get("kind").and_then(|x| x.as_str()).unwrap_or("");
    if !kind.is_empty() && kind != "adjust" && m.get("amount").and_then(|x| x.as_i64()).is_some_and(|a| a < 0) {
        return Err(bad("Số vốn giao đầu năm, bổ sung phải lớn hơn hoặc bằng 0 (dùng “Điều chỉnh” để giảm vốn)"));
    }
    Ok(())
}
pub(super) async fn plan_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    fin(&u)?;
    let mut w = vec!["c.deleted_at IS NULL".to_string(), "p.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(x) = q_int(&q, "project_id") {
        w.push("c.project_id = ?".into());
        ps.push(P::I(x));
    }
    if q.get("year").is_some_and(|y| !y.is_empty()) {
        w.push("c.year = ?".into());
        ps.push(P::I(year_q(&q)));
    }
    if let Some(x) = q.get("source").filter(|x| !x.is_empty()) {
        w.push("c.funding_source = ?".into());
        ps.push(s(x.as_str()));
    }
    let rows = all(&svc.db, &format!("SELECT c.*, p.code AS project_code, p.name AS project_name FROM ipm_capital_plans c JOIN ipm_projects p ON p.id = c.project_id \
        WHERE {} ORDER BY c.year DESC, p.code, c.funding_source, COALESCE(c.decision_date, '0000'), c.id", w.join(" AND ")), &ps).await;
    let cat = svc.cat().await;
    ok(Value::Array(rows.into_iter().map(|mut x| {
        x["kind_name"] = json!(name_or(PLAN_KINDS, &vs(&x, "kind")));
        x["source_name"] = json!(cat.name_v("funding_sources", &x["funding_source"]));
        x
    }).collect()))
}
pub(super) async fn plan_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    fin(&u)?;
    let d = validate(&b, PLAN_SCHEMA, false)?;
    check_plan(&svc, &data_obj(&d)).await?;
    let (pid, year, kind) = (d.i("project_id").unwrap_or(0), d.i("year").unwrap_or(0), d.s("kind").unwrap_or_default());
    let mut cols = with_defaults(vec![], d);
    cols.extend([("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_capital_plans", &cols).await?;
    let code = svc.get_project(pid).await.map(|p| vs(&p, "code")).unwrap_or_default();
    svc.audit(u.id, "ipm.capital.create", "ipm_project", Some(pid), &format!("Kế hoạch vốn năm {year} ({}) dự án {code}", lookup_name(PLAN_KINDS, &kind).to_lowercase())).await;
    ok(json!({ "id": id }))
}
async fn plan_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "kế hoạch vốn")?;
    one(&svc.db, "SELECT * FROM ipm_capital_plans WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy kế hoạch vốn"))
}
pub(super) async fn plan_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    fin(&u)?;
    let x = plan_or_404(&svc, &kid).await?;
    let d = validate(&b, PLAN_SCHEMA, true)?;
    let mut merged = objm(&x);
    merged.extend(data_obj(&d));
    check_plan(&svc, &merged).await?;
    let year = d.i("year").unwrap_or_else(|| vi(&x, "year"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_capital_plans", vi(&x, "id"), &cols).await?;
    svc.audit(u.id, "ipm.capital.update", "ipm_project", Some(vi(&x, "project_id")), &format!("Sửa kế hoạch vốn năm {year}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn plan_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    fin(&u)?;
    let x = plan_or_404(&svc, &kid).await?;
    exec(&svc.db, "UPDATE ipm_capital_plans SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&x, "id"))]).await?;
    svc.audit(u.id, "ipm.capital.delete", "ipm_project", Some(vi(&x, "project_id")), &format!("Xóa kế hoạch vốn năm {}", vi(&x, "year"))).await;
    ok(json!({ "ok": true }))
}
/// Tổng hợp kế hoạch vốn và giải ngân năm theo dự án × nguồn + biểu đồ theo tháng.
pub(super) async fn summary(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    fin(&u)?;
    let year = year_q(&q);
    let project_id = q_int(&q, "project_id");
    let source = q.get("source").filter(|x| !x.is_empty()).cloned();
    let o = svc.options().await;
    let cat = svc.cat().await;
    let rows = svc.capital_summary(&o, &cat, year, project_id, source.as_deref(), None).await;
    // gộp theo nguồn (giữ thứ tự xuất hiện)
    let mut by: Vec<(String, Option<String>, String, [i64; 5])> = Vec::new();
    for r in &rows {
        let k = r.source.clone().unwrap_or_default();
        let i = match by.iter().position(|x| x.0 == k) {
            Some(i) => i,
            None => { by.push((k, r.source.clone(), r.source_name.clone(), [0; 5])); by.len() - 1 }
        };
        for (j, v) in [r.initial, r.adjust, r.supplement, r.plan, r.disbursed].into_iter().enumerate() {
            by[i].3[j] += v;
        }
    }
    let sources: Vec<Value> = by.iter().map(|(_, src, name, a)| {
        let mut m = Map::new();
        m.insert("funding_source".into(), json!(src));
        m.insert("source_name".into(), json!(name));
        for (k, v) in ["initial", "adjust", "supplement", "plan", "disbursed"].iter().zip(a) {
            m.insert((*k).into(), json!(v));
        }
        IpmService::late_flag(&o, year, a[3], a[4]).put(&mut m);
        Value::Object(m)
    }).collect();
    let (plan, disb) = (rows.iter().map(|r| r.plan).sum::<i64>(), rows.iter().map(|r| r.disbursed).sum::<i64>());
    let mut total = Map::new();
    total.insert("plan".into(), json!(plan));
    total.insert("disbursed".into(), json!(disb));
    IpmService::late_flag(&o, year, plan, disb).put(&mut total);
    ok(json!({
        "year": year, "rows": rows.iter().map(CapRow::json).collect::<Vec<_>>(), "sources": sources, "total": total,
        "chart": svc.monthly(&o, year, project_id, source.as_deref()).await, "targets": o.raw["disburse_targets"],
    }))
}

// ── GIẢI NGÂN ─────────────────────────────────────────────────────────────────────────────────
const D_SCHEMA: &[Field] = &[
    ("project_id", ANY_INT, true, "Dự án"), ("contract_id", ANY_INT, false, "Hợp đồng"), ("kind", T::Enum(DISB_KINDS), true, "Loại giải ngân"),
    ("pay_date", T::Date, true, "Ngày giải ngân"), ("plan_year", T::Int(2000, 2100), false, "Thuộc kế hoạch vốn năm"), ("amount", T::Int(1, BIG), true, "Số tiền giải ngân"),
    ("advance_recovered", T::Int(0, BIG), false, "Thu hồi tạm ứng"), ("funding_source", T::Str(30), false, "Nguồn vốn"), ("voucher_no", T::Str(100), false, "Số chứng từ"),
    ("content", T::Str(1000), false, "Nội dung"),
];
fn mi(m: &Map<String, Value>, k: &str) -> i64 {
    m.get(k).and_then(|x| x.as_i64()).unwrap_or(0)
}
/// Kiểm tra nghiệp vụ một lần giải ngân; có thể bổ sung `plan_year`, `funding_source` vào `m`.
async fn check_disb(svc: &IpmService, m: &mut Map<String, Value>, cur: Option<&Value>) -> R<()> {
    let p = svc.get_project(mi(m, "project_id")).await.ok_or_else(|| bad("Dự án không tồn tại"))?;
    let kind = m.get("kind").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let contract_id = m.get("contract_id").and_then(|x| x.as_i64()).filter(|x| *x != 0);
    if matches!(kind.as_str(), "advance" | "payment") && contract_id.is_none() {
        return Err(bad("Tạm ứng, thanh toán phải gắn với một hợp đồng"));
    }
    if kind == "advance" && mi(m, "advance_recovered") != 0 {
        return Err(bad("Lần tạm ứng không có thu hồi tạm ứng"));
    }
    if let Some(cid) = contract_id {
        let c = svc.get_contract(cid).await.ok_or_else(|| bad("Hợp đồng không tồn tại"))?;
        if vi(&c, "project_id") != vi(&p, "id") {
            return Err(bad("Hợp đồng không thuộc dự án đã chọn"));
        }
        let fig = svc.contract_figures(&[cid]).await.remove(&cid).unwrap_or_default();
        let same = cur.is_some_and(|x| vi(x, "contract_id") == cid);
        let cur_amt = if same { cur.map_or(0, |x| vi(x, "amount")) } else { 0 };
        let cur_rec = if same { cur.map_or(0, |x| vi(x, "advance_recovered")) } else { 0 };
        let cur_adv = if same && cur.is_some_and(|x| vs(x, "kind") == "advance") { cur_amt } else { 0 };
        let amount = mi(m, "amount");
        if fig.current_value > 0 && fig.disbursed - cur_amt + amount > fig.current_value {
            return Err(bad(format!("Tổng giải ngân vượt giá trị hợp đồng (còn lại {} đồng)", vn_num(fig.current_value - fig.disbursed + cur_amt))));
        }
        let outstanding = (fig.advance - cur_adv) - (fig.recovered - cur_rec);
        if mi(m, "advance_recovered") > outstanding {
            return Err(bad(format!("Thu hồi tạm ứng vượt số dư tạm ứng chưa thu hồi ({} đồng)", vn_num(outstanding))));
        }
    }
    if mi(m, "plan_year") == 0 {
        let y: i64 = m.get("pay_date").and_then(|x| x.as_str()).and_then(|x| x.get(..4)).and_then(|x| x.parse().ok()).unwrap_or(0);
        m.insert("plan_year".into(), json!(y));
    }
    if m.get("funding_source").and_then(|x| x.as_str()).is_none_or(str::is_empty) {
        let srcs = parse_list(&vs(&p, "funding_sources"));
        if srcs.len() == 1 {
            m.insert("funding_source".into(), json!(srcs[0]));
        }
    }
    Ok(())
}
pub(super) async fn disb_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    fin(&u)?;
    let mut w = vec!["d.deleted_at IS NULL".to_string(), "p.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(x) = q_int(&q, "project_id") {
        w.push("d.project_id = ?".into());
        ps.push(P::I(x));
    }
    if let Some(x) = q_int(&q, "contract_id") {
        w.push("d.contract_id = ?".into());
        ps.push(P::I(x));
    }
    if q.get("year").is_some_and(|y| !y.is_empty()) {
        w.push("d.plan_year = ?".into());
        ps.push(P::I(year_q(&q)));
    }
    if let Some(x) = q.get("source").filter(|x| !x.is_empty()) {
        w.push("d.funding_source = ?".into());
        ps.push(s(x.as_str()));
    }
    if let Some(x) = q.get("kind").filter(|x| valid(DISB_KINDS, x)) {
        w.push("d.kind = ?".into());
        ps.push(s(x.as_str()));
    }
    let rows = all(&svc.db, &format!("SELECT d.*, p.code AS project_code, p.name AS project_name, c.number AS contract_number FROM ipm_disbursements d \
        JOIN ipm_projects p ON p.id = d.project_id LEFT JOIN ipm_contracts c ON c.id = d.contract_id WHERE {} ORDER BY d.pay_date DESC, d.id DESC LIMIT 2000", w.join(" AND ")), &ps).await;
    // Phiếu căn cứ (chỉ thêm khóa khi có, để hình dạng JSON cũ giữ nguyên).
    let links = all(&svc.db, "SELECT x.disbursement_id, r.id AS request_id, r.code FROM ipm_disbursement_requests x JOIN req_requests r ON r.id = x.request_id", &[]).await;
    let cat = svc.cat().await;
    ok(Value::Array(rows.into_iter().map(|mut d| {
        if let Some(l) = links.iter().find(|l| vi(l, "disbursement_id") == vi(&d, "id")) {
            d["request_id"] = l["request_id"].clone();
            d["request_code"] = l["code"].clone();
        }
        d["kind_name"] = json!(lookup_name(DISB_KINDS, &vs(&d, "kind")));
        d["source_name"] = json!(cat.name_v("funding_sources", &d["funding_source"]));
        d
    }).collect()))
}
pub(super) async fn disb_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    fin(&u)?;
    let mut d = validate(&b, D_SCHEMA, false)?;
    let mut m = data_obj(&d);
    check_disb(&svc, &mut m, None).await?;
    let request_id = b.get("request_id").and_then(|v| v.as_i64()).filter(|x| *x > 0);
    match request_id {
        Some(rid) => svc.check_payment_request(&u, rid).await?,
        None if svc.payment_approval_required().await => return Err(bad("Cần chọn phiếu đề xuất thanh toán đã được duyệt")),
        None => {}
    }
    d.set("plan_year", json_p(&m["plan_year"]));
    if let Some(fs) = m.get("funding_source").filter(|v| !v.is_null()) {
        d.set("funding_source", json_p(fs));
    }
    let (pid, kind, date, voucher) = (d.i("project_id").unwrap_or(0), d.s("kind").unwrap_or_default(), d.s("pay_date").unwrap_or_default(), d.s("voucher_no"));
    let mut cols = with_defaults(vec![("advance_recovered", P::I(0))], d);
    cols.extend([("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_disbursements", &cols).await?;
    if let Some(rid) = request_id {
        insert(&svc.db, "ipm_disbursement_requests", &[("disbursement_id", P::I(id)), ("request_id", P::I(rid)), ("created_by", P::I(u.id)), ("created_at", t())]).await?;
    }
    let code = svc.get_project(pid).await.map(|p| vs(&p, "code")).unwrap_or_default();
    let v = voucher.filter(|x| !x.is_empty()).map(|x| format!(", chứng từ {x}")).unwrap_or_default();
    svc.audit(u.id, "ipm.disbursement.create", "ipm_project", Some(pid), &format!("{} ngày {date} (dự án {code}{v})", lookup_name(DISB_KINDS, &kind))).await;
    ok(json!({ "id": id }))
}
async fn d_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "lần giải ngân")?;
    one(&svc.db, "SELECT * FROM ipm_disbursements WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy lần giải ngân"))
}
pub(super) async fn disb_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(did): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    fin(&u)?;
    let d0 = d_or_404(&svc, &did).await?;
    let d = validate(&b, D_SCHEMA, true)?;
    let mut merged = objm(&d0);
    merged.extend(data_obj(&d));
    check_disb(&svc, &mut merged, Some(&d0)).await?;
    let pay_date = merged.get("pay_date").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let plan_year = mi(&merged, "plan_year");
    let mut cols = with_defaults(vec![], d);
    if !cols.iter().any(|c| c.0 == "plan_year") && cols.iter().any(|c| c.0 == "pay_date") {
        cols.push(("plan_year", P::I(plan_year)));
    }
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_disbursements", vi(&d0, "id"), &cols).await?;
    svc.audit(u.id, "ipm.disbursement.update", "ipm_project", Some(vi(&d0, "project_id")), &format!("Sửa lần giải ngân ngày {pay_date}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn disb_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(did): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    fin(&u)?;
    let d0 = d_or_404(&svc, &did).await?;
    if vs(&d0, "kind") == "advance" {
        if let Some(cid) = d0["contract_id"].as_i64().filter(|x| *x != 0) {
            if let Some(fig) = svc.contract_figures(&[cid]).await.get(&cid) {
                if fig.recovered > fig.advance - vi(&d0, "amount") {
                    return Err(bad("Đã thu hồi một phần tạm ứng này — xóa các lần thu hồi trước"));
                }
            }
        }
    }
    exec(&svc.db, "UPDATE ipm_disbursements SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&d0, "id"))]).await?;
    svc.audit(u.id, "ipm.disbursement.delete", "ipm_project", Some(vi(&d0, "project_id")), &format!("Xóa lần giải ngân ngày {}", vs(&d0, "pay_date"))).await;
    ok(json!({ "ok": true }))
}
