//! `/api/ipm/*` — kế hoạch lựa chọn nhà thầu (gói thầu), nhà thầu, hợp đồng (phụ lục, bảo lãnh, nghiệm thu, bảo hành).
//! Dữ liệu thương mại: giá gói thầu, giá trúng thầu, giá trị hợp đồng chỉ hiện với người được cấp manage/finance.

use super::*;
use crate::recruit::{conflict, exec, insert, update, validate, Field, T};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::Json;
use super::projects::valid;

type Qs = Query<HashMap<String, String>>;
const MONEY: T = T::Int(0, 1_000_000_000_000_000);
const ANY_INT: T = T::Int(i64::MIN, i64::MAX);

fn name_or(t: Table, k: &str) -> String {
    let n = lookup_name(t, k);
    if n.is_empty() { k.to_string() } else { n.to_string() }
}
fn drop_money(u: &User, d: &mut Data, keys: &[&str]) {
    if !IpmService::can_values(u) {
        omit(d, keys);
    }
}
async fn project_or_400(svc: &IpmService, id: i64) -> R<Value> {
    svc.get_project(id).await.ok_or_else(|| bad("Dự án không tồn tại"))
}

// ── GÓI THẦU ──────────────────────────────────────────────────────────────────────────────────
const PKG_SCHEMA: &[Field] = &[
    ("project_id", ANY_INT, true, "Dự án"), ("name", T::Str(500), true, "Tên gói thầu"), ("field", T::Str(30), false, "Lĩnh vực"), ("price", MONEY, false, "Giá gói thầu"),
    ("funding_source", T::Str(30), false, "Nguồn vốn"), ("selection_method", T::Str(30), false, "Hình thức lựa chọn nhà thầu"),
    ("procurement_mode", T::Str(30), false, "Phương thức lựa chọn nhà thầu"), ("online", T::Bool, false, ""), ("org_time", T::Str(120), false, "Thời gian tổ chức lựa chọn nhà thầu"),
    ("contract_type", T::Str(30), false, "Loại hợp đồng"), ("duration", T::Str(120), false, "Thời gian thực hiện hợp đồng"),
    ("plan_decision_no", T::Str(100), false, "Số QĐ phê duyệt KHLCNT"), ("plan_decision_date", T::Date, false, "Ngày QĐ phê duyệt KHLCNT"),
    ("status", T::Enum(PACKAGE_STATUS), false, "Trạng thái"), ("note", T::Str(2000), false, "Ghi chú"),
];
async fn decorate_pkg(svc: &IpmService, cat: &Cat, u: &User, g: &Value) -> Value {
    let mut o = objm(g);
    let k = match g["contractor_id"].as_i64() {
        Some(i) => one(&svc.db, "SELECT name FROM ipm_contractors WHERE id = ?", &[P::I(i)]).await,
        None => None,
    };
    let p = one(&svc.db, "SELECT code, name FROM ipm_projects WHERE id = ?", &[P::I(vi(g, "project_id"))]).await;
    o.insert("contractor_name".into(), k.map_or(Value::Null, |x| x["name"].clone()));
    o.insert("project_code".into(), json!(p.as_ref().map(|x| vs(x, "code")).unwrap_or_default()));
    o.insert("project_name".into(), json!(p.as_ref().map(|x| vs(x, "name")).unwrap_or_default()));
    o.insert("field_name".into(), json!(cat.name_v("package_fields", &g["field"])));
    o.insert("source_name".into(), json!(cat.name_v("funding_sources", &g["funding_source"])));
    o.insert("method_name".into(), json!(cat.name_v("selection_methods", &g["selection_method"])));
    o.insert("mode_name".into(), json!(cat.name_v("procurement_modes", &g["procurement_mode"])));
    o.insert("contract_type_name".into(), json!(cat.name_v("contract_types", &g["contract_type"])));
    o.insert("status_name".into(), json!(name_or(PACKAGE_STATUS, &vs(g, "status"))));
    o.insert("contract_count".into(), json!(count(&svc.db, "SELECT COUNT(*) FROM ipm_contracts WHERE package_id = ? AND deleted_at IS NULL", &[P::I(vi(g, "id"))]).await));
    IpmService::strip_values(Value::Object(o), u)
}
pub(super) async fn package_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem gói thầu")?;
    let mut w = vec!["g.deleted_at IS NULL".to_string(), "p.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(x) = q_int(&q, "project_id") {
        w.push("g.project_id = ?".into());
        ps.push(P::I(x));
    }
    if let Some(x) = q.get("status").filter(|x| valid(PACKAGE_STATUS, x)) {
        w.push("g.status = ?".into());
        ps.push(s(x.as_str()));
    }
    if let Some(x) = q.get("field").filter(|x| !x.is_empty()) {
        w.push("g.field = ?".into());
        ps.push(s(x.as_str()));
    }
    if let Some(x) = q.get("q").filter(|x| !x.is_empty()) {
        w.push("(g.name LIKE ? OR g.plan_decision_no LIKE ? OR p.code LIKE ?)".into());
        for _ in 0..3 {
            ps.push(s(format!("%{x}%")));
        }
    }
    let rows = all(&svc.db, &format!("SELECT g.* FROM ipm_packages g JOIN ipm_projects p ON p.id = g.project_id WHERE {} ORDER BY p.code, g.sort_order, g.id", w.join(" AND ")), &ps).await;
    let cat = svc.cat().await;
    let mut out = Vec::new();
    for g in &rows {
        out.push(decorate_pkg(&svc, &cat, &u, g).await);
    }
    ok(Value::Array(out))
}
pub(super) async fn package_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền cập nhật kế hoạch lựa chọn nhà thầu")?;
    let mut d = validate(&b, PKG_SCHEMA, false)?;
    drop_money(&u, &mut d, &["price"]);
    let p = project_or_400(&svc, d.i("project_id").unwrap_or(0)).await?;
    let name = d.s("name").unwrap_or_default();
    let mut cols = with_defaults(vec![("status", s("planned"))], d);
    cols.extend([("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_packages", &cols).await?;
    svc.audit(u.id, "ipm.package.create", "ipm_project", Some(vi(&p, "id")), &format!("Thêm gói thầu “{name}” (dự án {})", vs(&p, "code"))).await;
    ok(json!({ "id": id }))
}
async fn pkg_or_404(svc: &IpmService, id: &str) -> R<Value> {
    svc.get_package(id_of(id, "gói thầu")?).await.ok_or_else(|| not_found("Không tìm thấy gói thầu"))
}
pub(super) async fn package_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(gid): Path<String>) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem gói thầu")?;
    let g = pkg_or_404(&svc, &gid).await?;
    let cat = svc.cat().await;
    ok(decorate_pkg(&svc, &cat, &u, &g).await)
}
pub(super) async fn package_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(gid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền cập nhật gói thầu")?;
    let g = pkg_or_404(&svc, &gid).await?;
    let mut d = validate(&b, PKG_SCHEMA, true)?;
    drop_money(&u, &mut d, &["price"]);
    if let Some(np) = d.i("project_id").filter(|x| *x != vi(&g, "project_id")) {
        project_or_400(&svc, np).await?;
        if count(&svc.db, "SELECT COUNT(*) FROM ipm_contracts WHERE package_id = ? AND deleted_at IS NULL", &[P::I(vi(&g, "id"))]).await > 0 {
            return Err(bad("Gói thầu đã có hợp đồng — không chuyển sang dự án khác được"));
        }
    }
    let name = d.s("name").unwrap_or_else(|| vs(&g, "name"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_packages", vi(&g, "id"), &cols).await?;
    svc.audit(u.id, "ipm.package.update", "ipm_project", Some(vi(&g, "project_id")), &format!("Cập nhật gói thầu “{name}”")).await;
    ok(json!({ "ok": true }))
}
/// Kết quả lựa chọn nhà thầu: nhà thầu trúng, giá trúng thầu, quyết định phê duyệt kết quả.
pub(super) async fn package_result(Extension(svc): Svc, AuthUser(u): AuthUser, Path(gid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền cập nhật kết quả lựa chọn nhà thầu")?;
    let g = pkg_or_404(&svc, &gid).await?;
    let mut d = validate(&b, &[
        ("contractor_id", ANY_INT, true, "Nhà thầu trúng thầu"), ("award_price", MONEY, false, "Giá trúng thầu"),
        ("award_decision_no", T::Str(100), true, "Số quyết định phê duyệt kết quả"), ("award_decision_date", T::Date, true, "Ngày quyết định"),
    ], false)?;
    drop_money(&u, &mut d, &["award_price"]);
    if count(&svc.db, "SELECT COUNT(*) FROM ipm_contractors WHERE id = ? AND deleted_at IS NULL", &[P::I(d.i("contractor_id").unwrap_or(0))]).await == 0 {
        return Err(bad("Nhà thầu không tồn tại"));
    }
    let no = d.s("award_decision_no").unwrap_or_default();
    let mut cols = with_defaults(vec![], d);
    cols.extend([("status", s("awarded")), ("updated_at", t())]);
    update(&svc.db, "ipm_packages", vi(&g, "id"), &cols).await?;
    svc.audit(u.id, "ipm.package.result", "ipm_project", Some(vi(&g, "project_id")), &format!("Kết quả lựa chọn nhà thầu gói “{}”: QĐ {no}", vs(&g, "name"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn package_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(gid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền xóa gói thầu")?;
    let g = pkg_or_404(&svc, &gid).await?;
    if count(&svc.db, "SELECT COUNT(*) FROM ipm_contracts WHERE package_id = ? AND deleted_at IS NULL", &[P::I(vi(&g, "id"))]).await > 0 {
        return Err(bad("Gói thầu đã có hợp đồng — không xóa được"));
    }
    exec(&svc.db, "UPDATE ipm_packages SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&g, "id"))]).await?;
    svc.audit(u.id, "ipm.package.delete", "ipm_project", Some(vi(&g, "project_id")), &format!("Xóa gói thầu “{}”", vs(&g, "name"))).await;
    ok(json!({ "ok": true }))
}

// ── NHÀ THẦU ──────────────────────────────────────────────────────────────────────────────────
const K_SCHEMA: &[Field] = &[
    ("name", T::Str(300), true, "Tên nhà thầu"), ("tax_code", T::Str(20), false, "Mã số thuế"), ("address", T::Str(500), false, "Địa chỉ"),
    ("representative", T::Str(200), false, "Người đại diện"), ("rep_title", T::Str(200), false, "Chức vụ người đại diện"), ("phone", T::Str(40), false, "Điện thoại"),
    ("email", T::Str(150), false, "Thư điện tử"), ("note", T::Str(2000), false, "Ghi chú"),
];
/// `^[0-9][0-9-]{8,19}$`
fn tax_ok(x: &str) -> bool {
    let c: Vec<char> = x.chars().collect();
    (9..=20).contains(&c.len()) && c[0].is_ascii_digit() && c.iter().all(|ch| ch.is_ascii_digit() || *ch == '-')
}
/// `^[^\s@]+@[^\s@]+\.[^\s@]+$`
fn email_ok(x: &str) -> bool {
    if x.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((l, r)) = x.split_once('@') else { return false };
    let rc: Vec<char> = r.chars().collect();
    !l.is_empty() && !r.contains('@') && rc.len() >= 3 && rc.iter().enumerate().any(|(i, ch)| *ch == '.' && i >= 1 && i + 2 <= rc.len())
}
fn check_contractor(d: &Data) -> R<()> {
    if let Some(x) = d.s("tax_code").filter(|x| !x.is_empty()) {
        if !tax_ok(&x) {
            return Err(bad("Mã số thuế không đúng định dạng"));
        }
    }
    if let Some(x) = d.s("email").filter(|x| !x.is_empty()) {
        if !email_ok(&x) {
            return Err(bad("Thư điện tử không đúng định dạng"));
        }
    }
    Ok(())
}
async fn tax_taken(svc: &IpmService, tax: &str, except: i64) -> bool {
    !tax.is_empty() && count(&svc.db, "SELECT COUNT(*) FROM ipm_contractors WHERE deleted_at IS NULL AND tax_code = ? AND id <> ?", &[s(tax), P::I(except)]).await > 0
}
pub(super) async fn contractor_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem danh mục nhà thầu")?;
    let mut w = vec!["k.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(x) = q.get("q").filter(|x| !x.is_empty()) {
        w.push("(k.name LIKE ? OR k.tax_code LIKE ? OR k.representative LIKE ?)".into());
        for _ in 0..3 {
            ps.push(s(format!("%{x}%")));
        }
    }
    let rows = all(&svc.db, &format!("SELECT k.*, (SELECT COUNT(*) FROM ipm_contracts c WHERE c.contractor_id = k.id AND c.deleted_at IS NULL) AS contract_count, \
        (SELECT COUNT(*) FROM ipm_contractor_reviews v WHERE v.contractor_id = k.id AND v.deleted_at IS NULL) AS review_count, \
        (SELECT v.rating FROM ipm_contractor_reviews v WHERE v.contractor_id = k.id AND v.deleted_at IS NULL ORDER BY v.review_date DESC, v.id DESC LIMIT 1) AS last_rating \
        FROM ipm_contractors k WHERE {} ORDER BY k.name", w.join(" AND ")), &ps).await;
    ok(Value::Array(rows.into_iter().map(|mut k| {
        let lr = vs(&k, "last_rating");
        k["last_rating_name"] = if lr.is_empty() || lookup_name(RATINGS, &lr).is_empty() { Value::Null } else { json!(lookup_name(RATINGS, &lr)) };
        k
    }).collect()))
}
pub(super) async fn contractor_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền cập nhật danh mục nhà thầu")?;
    let d = validate(&b, K_SCHEMA, false)?;
    check_contractor(&d)?;
    let tax = d.s("tax_code").unwrap_or_default();
    if tax_taken(&svc, &tax, 0).await {
        return Err(conflict(&format!("Mã số thuế {tax} đã có trong danh mục")));
    }
    let name = d.s("name").unwrap_or_default();
    let mut cols = with_defaults(vec![], d);
    set_col(&mut cols, "tax_code", if tax.is_empty() { P::N } else { s(tax) });
    cols.extend([("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_contractors", &cols).await?;
    svc.audit(u.id, "ipm.contractor.create", "ipm_contractor", Some(id), &format!("Thêm nhà thầu {name}")).await;
    ok(json!({ "id": id }))
}
async fn k_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "nhà thầu")?;
    one(&svc.db, "SELECT * FROM ipm_contractors WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy nhà thầu"))
}
fn rating_named(mut v: Value) -> Value {
    let r = vs(&v, "rating");
    v["rating_name"] = json!(name_or(RATINGS, &r));
    v
}
pub(super) async fn contractor_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kid): Path<String>) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem nhà thầu")?;
    let k = k_or_404(&svc, &kid).await?;
    let kid = vi(&k, "id");
    let cat = svc.cat().await;
    let contracts = all(&svc.db, "SELECT * FROM ipm_contracts WHERE contractor_id = ? AND deleted_at IS NULL ORDER BY sign_date DESC", &[P::I(kid)]).await;
    let fig = svc.contract_figures(&id_list(&contracts, "id")).await;
    let reviews: Vec<Value> = all(&svc.db, "SELECT v.*, u.full_name AS reviewer_name, c.number AS contract_number, p.code AS project_code FROM ipm_contractor_reviews v \
        LEFT JOIN users u ON u.id = v.reviewer_id LEFT JOIN ipm_contracts c ON c.id = v.contract_id LEFT JOIN ipm_projects p ON p.id = v.project_id \
        WHERE v.contractor_id = ? AND v.deleted_at IS NULL ORDER BY v.review_date DESC, v.id DESC", &[P::I(kid)]).await.into_iter().map(rating_named).collect();
    let packages: Vec<Value> = all(&svc.db, "SELECT g.id, g.name, g.award_decision_no, g.award_decision_date, g.award_price, p.code AS project_code FROM ipm_packages g \
        JOIN ipm_projects p ON p.id = g.project_id WHERE g.contractor_id = ? AND g.deleted_at IS NULL ORDER BY g.award_decision_date DESC", &[P::I(kid)]).await
        .into_iter().map(|g| IpmService::strip_values(g, &u)).collect();
    let mut cs = Vec::new();
    for c in &contracts {
        cs.push(svc.decorate_contract(c, &u, fig.get(&vi(c, "id")), &cat).await);
    }
    let mut out = objm(&k);
    out.insert("contracts".into(), Value::Array(cs));
    out.insert("reviews".into(), Value::Array(reviews));
    out.insert("packages".into(), Value::Array(packages));
    out.insert("perms".into(), IpmService::perms_of(&u));
    ok(Value::Object(out))
}
pub(super) async fn contractor_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền cập nhật nhà thầu")?;
    let k = k_or_404(&svc, &kid).await?;
    let mut d = validate(&b, K_SCHEMA, true)?;
    check_contractor(&d)?;
    if let Some(tax) = d.s("tax_code").filter(|x| !x.is_empty()) {
        if tax_taken(&svc, &tax, vi(&k, "id")).await {
            return Err(conflict(&format!("Mã số thuế {tax} đã có trong danh mục")));
        }
    }
    if d.s("tax_code").is_some_and(|x| x.is_empty()) {
        d.set("tax_code", P::N);
    }
    let name = d.s("name").unwrap_or_else(|| vs(&k, "name"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_contractors", vi(&k, "id"), &cols).await?;
    svc.audit(u.id, "ipm.contractor.update", "ipm_contractor", Some(vi(&k, "id")), &format!("Cập nhật nhà thầu {name}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn contractor_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền xóa nhà thầu")?;
    let k = k_or_404(&svc, &kid).await?;
    let id = vi(&k, "id");
    let used = count(&svc.db, "SELECT COUNT(*) FROM ipm_contracts WHERE contractor_id = ? AND deleted_at IS NULL", &[P::I(id)]).await
        + count(&svc.db, "SELECT COUNT(*) FROM ipm_packages WHERE contractor_id = ? AND deleted_at IS NULL", &[P::I(id)]).await;
    if used > 0 {
        return Err(bad("Nhà thầu đã có hợp đồng hoặc kết quả trúng thầu — không xóa được"));
    }
    exec(&svc.db, "UPDATE ipm_contractors SET deleted_at = ? WHERE id = ?", &[t(), P::I(id)]).await?;
    svc.audit(u.id, "ipm.contractor.delete", "ipm_contractor", Some(id), &format!("Xóa nhà thầu {}", vs(&k, "name"))).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn review_create(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền đánh giá nhà thầu")?;
    let k = k_or_404(&svc, &kid).await?;
    let d = validate(&b, &[
        ("contract_id", ANY_INT, false, "Hợp đồng"), ("review_date", T::Date, true, "Ngày đánh giá"), ("rating", T::Enum(RATINGS), true, "Kết quả đánh giá"),
        ("score", T::Num(0.0, 100.0), false, "Điểm"), ("content", T::Str(4000), false, "Nội dung đánh giá"),
    ], false)?;
    let mut project_id = P::N;
    if let Some(cid) = d.i("contract_id").filter(|x| *x != 0) {
        match svc.get_contract(cid).await {
            Some(c) if vi(&c, "contractor_id") == vi(&k, "id") => project_id = pi(c["project_id"].as_i64()),
            _ => return Err(bad("Hợp đồng không thuộc nhà thầu này")),
        }
    }
    let rating = d.s("rating").unwrap_or_default();
    let mut cols = with_defaults(vec![], d);
    cols.extend([("contractor_id", P::I(vi(&k, "id"))), ("project_id", project_id), ("reviewer_id", P::I(u.id)), ("created_by", P::I(u.id)), ("created_at", t())]);
    let id = insert(&svc.db, "ipm_contractor_reviews", &cols).await?;
    svc.audit(u.id, "ipm.contractor.review", "ipm_contractor", Some(vi(&k, "id")), &format!("Đánh giá thực hiện nhà thầu {}: {}", vs(&k, "name"), lookup_name(RATINGS, &rating))).await;
    ok(json!({ "id": id }))
}
/// Node chỉ có DELETE ở đường dẫn này; GET trả 404 như khi tuyến không tồn tại.
pub(super) async fn review_gone() -> Out {
    Err(not_found("Không tìm thấy"))
}
pub(super) async fn review_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(vid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền xóa đánh giá")?;
    let id = id_of(&vid, "đánh giá")?;
    let v = one(&svc.db, "SELECT * FROM ipm_contractor_reviews WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy đánh giá"))?;
    exec(&svc.db, "UPDATE ipm_contractor_reviews SET deleted_at = ? WHERE id = ?", &[t(), P::I(id)]).await?;
    svc.audit(u.id, "ipm.contractor.review_delete", "ipm_contractor", Some(vi(&v, "contractor_id")), "Xóa một đánh giá thực hiện nhà thầu").await;
    ok(json!({ "ok": true }))
}

// ── HỢP ĐỒNG ──────────────────────────────────────────────────────────────────────────────────
const C_SCHEMA: &[Field] = &[
    ("project_id", ANY_INT, true, "Dự án"), ("package_id", ANY_INT, false, "Gói thầu"), ("contractor_id", ANY_INT, true, "Nhà thầu"), ("number", T::Str(100), true, "Số hợp đồng"),
    ("sign_date", T::Date, true, "Ngày ký"), ("name", T::Str(500), false, "Tên, nội dung hợp đồng"), ("value", MONEY, false, "Giá trị hợp đồng"),
    ("contract_type", T::Str(30), false, "Loại hợp đồng"), ("start_date", T::Date, false, "Ngày bắt đầu thực hiện"), ("end_date", T::Date, false, "Ngày kết thúc thực hiện"),
    ("status", T::Enum(CONTRACT_STATUS), false, "Trạng thái"), ("acceptance_date", T::Date, false, "Ngày nghiệm thu hoàn thành"),
    ("acceptance_no", T::Str(100), false, "Số biên bản nghiệm thu"), ("acceptance_note", T::Str(2000), false, "Ghi chú nghiệm thu"),
    ("warranty_months", T::Int(0, 240), false, "Thời gian bảo hành (tháng)"), ("warranty_end", T::Date, false, "Ngày hết hạn bảo hành"),
    ("warranty_note", T::Str(2000), false, "Ghi chú bảo hành"), ("settlement_value", MONEY, false, "Giá trị quyết toán"), ("note", T::Str(3000), false, "Ghi chú"),
];
async fn number_taken(svc: &IpmService, pid: i64, number: &str, except: i64) -> bool {
    let want = number.trim().to_lowercase();
    all(&svc.db, "SELECT number FROM ipm_contracts WHERE deleted_at IS NULL AND project_id = ? AND id <> ?", &[P::I(pid), P::I(except)]).await.iter().any(|x| vs(x, "number").trim().to_lowercase() == want)
}
/// Giá trị mới trong `d` (nếu có, kể cả null) hoặc giá trị hiện tại.
fn pick_s(d: &Data, cur: &Value, k: &str) -> Option<String> {
    match d.get(k) {
        Some(P::S(x)) => Some(x.clone()),
        Some(_) => None,
        None => cur[k].as_str().map(String::from),
    }
}
async fn check_contract_refs(svc: &IpmService, d: &mut Data, cur: &Value) -> R<()> {
    let pid = d.i("project_id").unwrap_or_else(|| vi(cur, "project_id"));
    if let Some(p) = d.i("project_id") {
        project_or_400(svc, p).await?;
    }
    let pkg = match d.get("package_id") {
        Some(P::I(x)) => Some(*x),
        Some(_) => None,
        None => cur["package_id"].as_i64(),
    };
    if let Some(pk) = pkg.filter(|x| *x != 0) {
        let g = one(&svc.db, "SELECT project_id FROM ipm_packages WHERE id = ? AND deleted_at IS NULL", &[P::I(pk)]).await.ok_or_else(|| bad("Gói thầu không tồn tại"))?;
        if vi(&g, "project_id") != pid {
            return Err(bad("Gói thầu không thuộc dự án đã chọn"));
        }
    }
    if let Some(k) = d.i("contractor_id") {
        if count(&svc.db, "SELECT COUNT(*) FROM ipm_contractors WHERE id = ? AND deleted_at IS NULL", &[P::I(k)]).await == 0 {
            return Err(bad("Nhà thầu không tồn tại"));
        }
    }
    if let (Some(a), Some(e)) = (pick_s(d, cur, "start_date"), pick_s(d, cur, "end_date")) {
        if e < a {
            return Err(bad("Ngày kết thúc phải sau ngày bắt đầu"));
        }
    }
    let acc = pick_s(d, cur, "acceptance_date");
    let wm = match d.get("warranty_months") {
        Some(P::I(x)) => Some(*x),
        Some(_) => None,
        None => cur["warranty_months"].as_i64(),
    };
    if let (Some(acc), Some(wm)) = (acc.filter(|x| !x.is_empty()), wm.filter(|x| *x != 0)) {
        if d.get("warranty_end").is_none() && (d.get("acceptance_date").is_some() || d.get("warranty_months").is_some()) {
            d.set("warranty_end", s(add_months(&acc, wm)));
        }
    }
    Ok(())
}
async fn cat_and_figs(svc: &IpmService, rows: &[Value]) -> (Cat, HashMap<i64, Fig>) {
    (svc.cat().await, svc.contract_figures(&id_list(rows, "id")).await)
}
pub(super) async fn contract_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem hợp đồng")?;
    let mut w = vec!["c.deleted_at IS NULL".to_string(), "p.deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    for (qk, col) in [("project_id", "c.project_id"), ("contractor_id", "c.contractor_id"), ("package_id", "c.package_id")] {
        if let Some(x) = q_int(&q, qk) {
            w.push(format!("{col} = ?"));
            ps.push(P::I(x));
        }
    }
    if let Some(x) = q.get("status").filter(|x| valid(CONTRACT_STATUS, x)) {
        w.push("c.status = ?".into());
        ps.push(s(x.as_str()));
    }
    if q.get("warranty").map(String::as_str) == Some("1") {
        w.push("c.acceptance_date IS NOT NULL AND c.warranty_end >= ?".into());
        ps.push(s(today()));
    }
    if let Some(x) = q.get("q").filter(|x| !x.is_empty()) {
        w.push("(c.number LIKE ? OR c.name LIKE ? OR k.name LIKE ? OR p.code LIKE ?)".into());
        for _ in 0..4 {
            ps.push(s(format!("%{x}%")));
        }
    }
    let rows = all(&svc.db, &format!("SELECT c.* FROM ipm_contracts c JOIN ipm_projects p ON p.id = c.project_id LEFT JOIN ipm_contractors k ON k.id = c.contractor_id \
        WHERE {} ORDER BY c.sign_date DESC, c.id DESC", w.join(" AND ")), &ps).await;
    let (cat, fig) = cat_and_figs(&svc, &rows).await;
    let mut out = Vec::new();
    for c in &rows {
        out.push(svc.decorate_contract(c, &u, fig.get(&vi(c, "id")), &cat).await);
    }
    ok(Value::Array(out))
}
pub(super) async fn contract_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền thêm hợp đồng")?;
    let mut d = validate(&b, C_SCHEMA, false)?;
    drop_money(&u, &mut d, &["value", "settlement_value"]);
    check_contract_refs(&svc, &mut d, &Value::Null).await?;
    let (pid, number) = (d.i("project_id").unwrap_or(0), d.s("number").unwrap_or_default());
    if number_taken(&svc, pid, &number, 0).await {
        return Err(conflict(&format!("Số hợp đồng {number} đã có trong dự án")));
    }
    let (package_id, contractor_id) = (d.i("package_id").filter(|x| *x != 0), d.i("contractor_id").unwrap_or(0));
    let mut cols = with_defaults(vec![("status", s("active"))], d);
    cols.extend([("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_contracts", &cols).await?;
    if let Some(pk) = package_id {
        exec(&svc.db, "UPDATE ipm_packages SET status = 'awarded', contractor_id = COALESCE(contractor_id, ?), updated_at = ? WHERE id = ?", &[P::I(contractor_id), t(), P::I(pk)]).await?;
    }
    svc.audit(u.id, "ipm.contract.create", "ipm_contract", Some(id), &format!("Thêm hợp đồng số {number}")).await;
    ok(json!({ "id": id }))
}
async fn c_or_404(svc: &IpmService, id: &str) -> R<Value> {
    svc.get_contract(id_of(id, "hợp đồng")?).await.ok_or_else(|| not_found("Không tìm thấy hợp đồng"))
}
pub(super) async fn contract_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<String>) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem hợp đồng")?;
    let c = c_or_404(&svc, &cid).await?;
    let id = vi(&c, "id");
    let cat = svc.cat().await;
    let fig = svc.contract_figures(&[id]).await;
    let mut out = objm(&svc.decorate_contract(&c, &u, fig.get(&id), &cat).await);
    let amendments: Vec<Value> = all(&svc.db, "SELECT * FROM ipm_contract_amendments WHERE contract_id = ? AND deleted_at IS NULL ORDER BY COALESCE(sign_date, '9999'), id", &[P::I(id)]).await
        .into_iter().map(|a| IpmService::strip_values(a, &u)).collect();
    out.insert("amendments".into(), Value::Array(amendments));
    if IpmService::can_finance(&u) {
        let td = today();
        let gs: Vec<Value> = all(&svc.db, "SELECT * FROM ipm_guarantees WHERE contract_id = ? AND deleted_at IS NULL ORDER BY expiry_date", &[P::I(id)]).await.into_iter().map(|mut g| {
            let (k, st, exp) = (vs(&g, "kind"), vs(&g, "status"), vs(&g, "expiry_date"));
            g["kind_name"] = json!(name_or(GUARANTEE_KINDS, &k));
            g["status_name"] = json!(name_or(GUARANTEE_STATUS, &st));
            g["days_left"] = if exp.is_empty() { Value::Null } else { json!(day_diff(&exp, &td)) };
            g
        }).collect();
        let mut ds = Vec::new();
        for mut d in all(&svc.db, "SELECT * FROM ipm_disbursements WHERE contract_id = ? AND deleted_at IS NULL ORDER BY pay_date, id", &[P::I(id)]).await {
            d["kind_name"] = json!(lookup_name(DISB_KINDS, &vs(&d, "kind")));
            d["source_name"] = json!(cat.name_v("funding_sources", &d["funding_source"]));
            ds.push(d);
        }
        out.insert("guarantees".into(), Value::Array(gs));
        out.insert("disbursements".into(), Value::Array(ds));
    }
    let reviews: Vec<Value> = all(&svc.db, "SELECT v.*, u.full_name AS reviewer_name FROM ipm_contractor_reviews v LEFT JOIN users u ON u.id = v.reviewer_id \
        WHERE v.contract_id = ? AND v.deleted_at IS NULL ORDER BY v.review_date DESC", &[P::I(id)]).await.into_iter().map(rating_named).collect();
    out.insert("reviews".into(), Value::Array(reviews));
    out.insert("perms".into(), IpmService::perms_of(&u));
    ok(Value::Object(out))
}
pub(super) async fn contract_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa hợp đồng")?;
    let c = c_or_404(&svc, &cid).await?;
    let id = vi(&c, "id");
    let mut d = validate(&b, C_SCHEMA, true)?;
    drop_money(&u, &mut d, &["value", "settlement_value"]);
    if let Some(np) = d.i("project_id").filter(|x| *x != vi(&c, "project_id")) {
        let _ = np;
        if count(&svc.db, "SELECT COUNT(*) FROM ipm_disbursements WHERE contract_id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0 {
            return Err(bad("Hợp đồng đã có giải ngân — không chuyển sang dự án khác được"));
        }
    }
    check_contract_refs(&svc, &mut d, &c).await?;
    if let Some(n) = d.s("number").filter(|x| !x.is_empty()) {
        if number_taken(&svc, d.i("project_id").unwrap_or_else(|| vi(&c, "project_id")), &n, id).await {
            return Err(conflict(&format!("Số hợp đồng {n} đã có trong dự án")));
        }
    }
    let number = d.s("number").unwrap_or_else(|| vs(&c, "number"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_contracts", id, &cols).await?;
    svc.audit(u.id, "ipm.contract.update", "ipm_contract", Some(id), &format!("Cập nhật hợp đồng số {number}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn contract_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền xóa hợp đồng")?;
    let c = c_or_404(&svc, &cid).await?;
    let id = vi(&c, "id");
    if count(&svc.db, "SELECT COUNT(*) FROM ipm_disbursements WHERE contract_id = ? AND deleted_at IS NULL", &[P::I(id)]).await > 0 {
        return Err(bad("Hợp đồng đã có tạm ứng, thanh toán — không xóa được"));
    }
    exec(&svc.db, "UPDATE ipm_contracts SET deleted_at = ? WHERE id = ?", &[t(), P::I(id)]).await?;
    svc.audit(u.id, "ipm.contract.delete", "ipm_contract", Some(id), &format!("Xóa hợp đồng số {}", vs(&c, "number"))).await;
    ok(json!({ "ok": true }))
}

// ── PHỤ LỤC ───────────────────────────────────────────────────────────────────────────────────
const AM_SCHEMA: &[Field] = &[
    ("number", T::Str(100), true, "Số phụ lục"), ("sign_date", T::Date, false, "Ngày ký"), ("content", T::Str(3000), false, "Nội dung điều chỉnh"),
    ("value_change", T::Int(-1_000_000_000_000_000, 1_000_000_000_000_000), false, "Giá trị tăng (+) / giảm (-)"), ("new_end_date", T::Date, false, "Thời hạn thực hiện mới"),
];
pub(super) async fn amendment_create(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền cập nhật phụ lục hợp đồng")?;
    let c = c_or_404(&svc, &cid).await?;
    let mut d = validate(&b, AM_SCHEMA, false)?;
    drop_money(&u, &mut d, &["value_change"]);
    let number = d.s("number").unwrap_or_default();
    let mut cols = with_defaults(vec![("value_change", P::I(0))], d);
    cols.extend([("contract_id", P::I(vi(&c, "id"))), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_contract_amendments", &cols).await?;
    svc.audit(u.id, "ipm.amendment.create", "ipm_contract", Some(vi(&c, "id")), &format!("Thêm phụ lục {number} hợp đồng số {}", vs(&c, "number"))).await;
    ok(json!({ "id": id }))
}
async fn am_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "phụ lục")?;
    one(&svc.db, "SELECT * FROM ipm_contract_amendments WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy phụ lục"))
}
pub(super) async fn amendment_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa phụ lục")?;
    let a = am_or_404(&svc, &aid).await?;
    let mut d = validate(&b, AM_SCHEMA, true)?;
    drop_money(&u, &mut d, &["value_change"]);
    let number = d.s("number").unwrap_or_else(|| vs(&a, "number"));
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    update(&svc.db, "ipm_contract_amendments", vi(&a, "id"), &cols).await?;
    svc.audit(u.id, "ipm.amendment.update", "ipm_contract", Some(vi(&a, "contract_id")), &format!("Sửa phụ lục {number}")).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn amendment_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(aid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền xóa phụ lục")?;
    let a = am_or_404(&svc, &aid).await?;
    exec(&svc.db, "UPDATE ipm_contract_amendments SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&a, "id"))]).await?;
    svc.audit(u.id, "ipm.amendment.delete", "ipm_contract", Some(vi(&a, "contract_id")), &format!("Xóa phụ lục {}", vs(&a, "number"))).await;
    ok(json!({ "ok": true }))
}

// ── BẢO LÃNH (số liệu tài chính: chỉ ipm.finance) ─────────────────────────────────────────────
const G_SCHEMA: &[Field] = &[
    ("kind", T::Enum(GUARANTEE_KINDS), true, "Loại bảo lãnh"), ("bank", T::Str(200), true, "Ngân hàng, tổ chức bảo lãnh"), ("number", T::Str(100), false, "Số thư bảo lãnh"),
    ("value", MONEY, false, "Giá trị bảo lãnh"), ("issue_date", T::Date, false, "Ngày phát hành"), ("expiry_date", T::Date, true, "Hiệu lực đến ngày"),
    ("status", T::Enum(GUARANTEE_STATUS), false, "Trạng thái"), ("note", T::Str(2000), false, "Ghi chú"),
];
pub(super) async fn guarantee_create(Extension(svc): Svc, AuthUser(u): AuthUser, Path(cid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_finance(&u), "Chỉ Phòng Kế hoạch – Tài chính (quyền ipm.finance) được cập nhật bảo lãnh")?;
    let c = c_or_404(&svc, &cid).await?;
    let d = validate(&b, G_SCHEMA, false)?;
    let (issue, exp) = (d.s("issue_date"), d.s("expiry_date").unwrap_or_default());
    if issue.as_ref().is_some_and(|i| !i.is_empty() && exp < *i) {
        return Err(bad("Ngày hết hiệu lực phải sau ngày phát hành"));
    }
    let kind = d.s("kind").unwrap_or_default();
    let mut cols = with_defaults(vec![("status", s("active"))], d);
    cols.extend([("contract_id", P::I(vi(&c, "id"))), ("created_by", P::I(u.id)), ("created_at", t()), ("updated_at", t())]);
    let id = insert(&svc.db, "ipm_guarantees", &cols).await?;
    svc.audit(u.id, "ipm.guarantee.create", "ipm_contract", Some(vi(&c, "id")), &format!("Thêm {} hợp đồng số {}, hiệu lực đến {exp}", lookup_name(GUARANTEE_KINDS, &kind).to_lowercase(), vs(&c, "number"))).await;
    ok(json!({ "id": id }))
}
async fn g_or_404(svc: &IpmService, id: &str) -> R<Value> {
    let id = id_of(id, "bảo lãnh")?;
    one(&svc.db, "SELECT * FROM ipm_guarantees WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy bảo lãnh"))
}
pub(super) async fn guarantee_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(bid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_finance(&u), "Chỉ Phòng Kế hoạch – Tài chính được cập nhật bảo lãnh")?;
    let g = g_or_404(&svc, &bid).await?;
    let d = validate(&b, G_SCHEMA, true)?;
    let (issue, exp) = (pick_s(&d, &g, "issue_date"), pick_s(&d, &g, "expiry_date"));
    if let (Some(i), Some(e)) = (issue.filter(|x| !x.is_empty()), exp.filter(|x| !x.is_empty())) {
        if e < i {
            return Err(bad("Ngày hết hiệu lực phải sau ngày phát hành"));
        }
    }
    let new_exp = d.s("expiry_date").filter(|x| *x != vs(&g, "expiry_date"));
    let status = d.s("status");
    let mut cols = with_defaults(vec![], d);
    cols.push(("updated_at", t()));
    if new_exp.is_some() {
        cols.push(("reminded_stage", P::N));
    }
    update(&svc.db, "ipm_guarantees", vi(&g, "id"), &cols).await?;
    let mut msg = String::from("Cập nhật bảo lãnh");
    if let Some(e) = &new_exp {
        msg += &format!(", hiệu lực đến {e}");
    }
    if let Some(st) = &status {
        msg += &format!(", {}", lookup_name(GUARANTEE_STATUS, st));
    }
    svc.audit(u.id, "ipm.guarantee.update", "ipm_contract", Some(vi(&g, "contract_id")), &msg).await;
    ok(json!({ "ok": true }))
}
pub(super) async fn guarantee_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(bid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_finance(&u), "Chỉ Phòng Kế hoạch – Tài chính được xóa bảo lãnh")?;
    let g = g_or_404(&svc, &bid).await?;
    exec(&svc.db, "UPDATE ipm_guarantees SET deleted_at = ? WHERE id = ?", &[t(), P::I(vi(&g, "id"))]).await?;
    svc.audit(u.id, "ipm.guarantee.delete", "ipm_contract", Some(vi(&g, "contract_id")), "Xóa một bảo lãnh").await;
    ok(json!({ "ok": true }))
}
/// Bảo lãnh còn hiệu lực sắp hết hạn trong N ngày (mặc định theo mốc nhắc lớn nhất).
pub(super) async fn guarantee_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_finance(&u), "Chỉ người có quyền tài chính dự án được xem bảo lãnh")?;
    let o = svc.options().await;
    let days = q_int(&q, "days").unwrap_or_else(|| o.max_guarantee_days().max(30)).min(3650);
    let td = today();
    let lim = add_days(&td, days);
    let all_g = q.get("all").map(String::as_str) == Some("1");
    let sql = format!("SELECT g.*, c.number AS contract_number, c.project_id, p.code AS project_code, p.name AS project_name, k.name AS contractor_name FROM ipm_guarantees g \
        JOIN ipm_contracts c ON c.id = g.contract_id AND c.deleted_at IS NULL JOIN ipm_projects p ON p.id = c.project_id AND p.deleted_at IS NULL \
        LEFT JOIN ipm_contractors k ON k.id = c.contractor_id WHERE g.deleted_at IS NULL AND g.status = 'active' {} ORDER BY g.expiry_date", if all_g { "" } else { "AND g.expiry_date <= ?" });
    let ps: Vec<P> = if all_g { vec![] } else { vec![s(lim)] };
    let rows = all(&svc.db, &sql, &ps).await;
    ok(Value::Array(rows.into_iter().map(|mut g| {
        let (k, exp) = (vs(&g, "kind"), vs(&g, "expiry_date"));
        g["kind_name"] = json!(name_or(GUARANTEE_KINDS, &k));
        g["days_left"] = json!(day_diff(&exp, &td));
        g
    }).collect()))
}
