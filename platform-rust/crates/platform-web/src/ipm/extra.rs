//! Phần bổ sung chỉ có ở cổng Rust: lịch sử thay đổi của dự án/hợp đồng, sửa đánh giá nhà thầu, nhập Excel, gắn phiếu đề
//! xuất đã duyệt vào giải ngân, xuất báo cáo giám sát ra Word.
//!
//! Nhập Excel KHÔNG viết lại quy tắc: mỗi dòng đi qua đúng handler thêm mới, nên quyền và kiểm tra giống hệt nhập tay.

use super::*;
use crate::recruit::{update, Field, T};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::Json;

type Qs = Query<HashMap<String, String>>;

// ── LỊCH SỬ ───────────────────────────────────────────────────────────────────────────────────
/// Hành động thuộc dữ liệu chỉ-tài-chính (vốn, giải ngân, bảo lãnh).
const FINANCE_ACTIONS: &[&str] = &["ipm.capital.", "ipm.disbursement.", "ipm.guarantee."];

async fn history_of(svc: &IpmService, u: &User, entity: &str, id: i64) -> Value {
    let fin = IpmService::can_finance(u);
    let rows = all(&svc.db, "SELECT l.id, l.action, l.summary, l.created_at, u.full_name AS user_name FROM audit_logs l LEFT JOIN users u ON u.id = l.user_id WHERE l.entity = ? AND l.entity_id = ? ORDER BY l.id DESC LIMIT 300", &[s(entity), P::I(id)]).await;
    json!({ "items": rows.into_iter().filter(|r| fin || !FINANCE_ACTIONS.iter().any(|p| vs(r, "action").starts_with(p))).collect::<Vec<_>>() })
}

pub(super) async fn project_history(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    // Câu nhật ký nêu số quyết định, tên gói thầu: chỉ người được cấp trực tiếp quyền phân hệ.
    need(IpmService::can_view_exact(&u), "Bạn không có quyền xem lịch sử dự án")?;
    let id = id_of(&id, "dự án")?;
    svc.get_project(id).await.ok_or_else(|| not_found("Không tìm thấy dự án"))?;
    ok(history_of(&svc, &u, "ipm_project", id).await)
}

pub(super) async fn contract_history(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need(IpmService::can_values(&u), "Bạn không có quyền xem lịch sử hợp đồng")?;
    let id = id_of(&id, "hợp đồng")?;
    svc.get_contract(id).await.ok_or_else(|| not_found("Không tìm thấy hợp đồng"))?;
    ok(history_of(&svc, &u, "ipm_contract", id).await)
}

// ── SỬA ĐÁNH GIÁ NHÀ THẦU ─────────────────────────────────────────────────────────────────────
pub(super) async fn review_update(Extension(svc): Svc, AuthUser(u): AuthUser, Path(vid): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa đánh giá")?;
    let id = id_of(&vid, "đánh giá")?;
    let v = one(&svc.db, "SELECT * FROM ipm_contractor_reviews WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy đánh giá"))?;
    let d = validate(&b, &[
        ("review_date", T::Date, false, "Ngày đánh giá"), ("rating", T::Enum(RATINGS), false, "Kết quả đánh giá"),
        ("score", T::Num(0.0, 100.0), false, "Điểm"), ("content", T::Str(4000), false, "Nội dung đánh giá"),
    ] as &[Field], true)?;
    // Ngày và kết quả không được xóa trắng.
    let cols: Vec<(&'static str, P)> = d.0.into_iter().filter(|(k, v)| !(matches!(v, P::N) && matches!(*k, "review_date" | "rating"))).collect();
    if cols.is_empty() {
        return Err(bad("Không có gì để sửa"));
    }
    update(&svc.db, "ipm_contractor_reviews", id, &cols).await?;
    svc.audit(u.id, "ipm.contractor.review_update", "ipm_contractor", Some(vi(&v, "contractor_id")), "Sửa một đánh giá thực hiện nhà thầu").await;
    ok(json!({ "ok": true }))
}

// ── PHIẾU ĐỀ XUẤT LÀM CĂN CỨ GIẢI NGÂN ────────────────────────────────────────────────────────
const APPROVAL_KEY: &str = "ipm.payment_approval";

impl IpmService {
    pub(crate) async fn payment_approval_required(&self) -> bool {
        self.setting(APPROVAL_KEY).await.is_some_and(|v| v["required"] == json!(true))
    }

    /// Phiếu phải đã duyệt và người ghi giải ngân xem được. Một phiếu chỉ làm căn cứ cho một lần giải ngân còn hiệu lực.
    pub(crate) async fn check_payment_request(&self, u: &User, rid: i64) -> R<()> {
        let r = one(&self.db, "SELECT id, status FROM req_requests WHERE id = ? AND deleted_at IS NULL", &[P::I(rid)]).await;
        let entity = crate::requests::RequestEntity::new(crate::requests::RequestService::new(self.db.clone()));
        let Some(r) = r else { return Err(bad("Phiếu đề xuất không tồn tại")) };
        if !entity.can_view(u, rid).await {
            return Err(bad("Phiếu đề xuất không tồn tại"));
        }
        if vs(&r, "status") != "approved" {
            return Err(bad("Phiếu đề xuất chưa được duyệt"));
        }
        if count(&self.db, "SELECT COUNT(*) FROM ipm_disbursement_requests x JOIN ipm_disbursements d ON d.id = x.disbursement_id AND d.deleted_at IS NULL WHERE x.request_id = ?", &[P::I(rid)]).await > 0 {
            return Err(bad("Phiếu đề xuất này đã dùng cho một lần giải ngân khác"));
        }
        Ok(())
    }
}

pub(super) async fn approval_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need(IpmService::can_values(&u), "Bạn không có quyền xem cấu hình giải ngân")?;
    ok(json!({ "required": svc.payment_approval_required().await, "can_edit": IpmService::can_finance(&u) }))
}

pub(super) async fn approval_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_finance(&u), "Chỉ Phòng Kế hoạch – Tài chính được đổi quy định này")?;
    let required = b["required"] == json!(true);
    svc.set_setting(APPROVAL_KEY, &json!({ "required": required }), u.id).await?;
    svc.audit(u.id, "ipm.settings.payment_approval", "ipm", None, if required { "Bắt buộc phiếu đề xuất đã duyệt khi giải ngân" } else { "Bỏ bắt buộc phiếu đề xuất khi giải ngân" }).await;
    ok(json!({ "ok": true }))
}

/// Phiếu đã duyệt mà người gọi xem được, chưa dùng cho giải ngân nào.
pub(super) async fn payment_requests(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need(IpmService::can_finance(&u), "Bạn không có quyền ghi giải ngân")?;
    let rows = all(&svc.db, "SELECT id, code, title FROM req_requests r WHERE deleted_at IS NULL AND status = 'approved' AND NOT EXISTS (SELECT 1 FROM ipm_disbursement_requests x JOIN ipm_disbursements d ON d.id = x.disbursement_id AND d.deleted_at IS NULL WHERE x.request_id = r.id) ORDER BY id DESC LIMIT 500", &[]).await;
    let entity = crate::requests::RequestEntity::new(crate::requests::RequestService::new(svc.db.clone()));
    let mut items = vec![];
    for r in rows {
        if entity.can_view(&u, vi(&r, "id")).await {
            items.push(r);
            if items.len() == 100 {
                break;
            }
        }
    }
    ok(json!({ "items": items }))
}

// ── NHẬP EXCEL ────────────────────────────────────────────────────────────────────────────────
struct Col {
    key: &'static str,
    label: &'static str,
    sample: &'static str,
}
const fn c(key: &'static str, label: &'static str, sample: &'static str) -> Col {
    Col { key, label, sample }
}
fn cols_of(kind: &str) -> Option<&'static [Col]> {
    const PROJECTS: &[Col] = &[
        c("code", "Mã dự án", "DA-01"), c("name", "Tên dự án", "Tên dự án mẫu — xóa trước khi nhập"), c("location", "Địa điểm", ""), c("scale", "Quy mô", ""),
        c("start_year", "Năm bắt đầu", "2026"), c("end_year", "Năm hoàn thành", "2027"), c("description", "Ghi chú", ""),
    ];
    const CONTRACTS: &[Col] = &[
        c("project_code", "Mã dự án", "DA-01"), c("contractor", "Mã số thuế hoặc tên nhà thầu", "Nhà thầu đã có trong danh sách"), c("number", "Số hợp đồng", "01/HĐ"),
        c("sign_date", "Ngày ký", "15/01/2026"), c("name", "Tên, nội dung hợp đồng", ""), c("value", "Giá trị hợp đồng", "100000000"),
        c("start_date", "Ngày bắt đầu", ""), c("end_date", "Ngày kết thúc", ""), c("note", "Ghi chú", ""),
    ];
    const PLANS: &[Col] = &[
        c("project_code", "Mã dự án", "DA-01"), c("year", "Năm kế hoạch", "2026"), c("funding_source", "Nguồn vốn (mã hoặc tên)", ""),
        c("kind", "Loại kế hoạch (Giao đầu năm/Điều chỉnh/Bổ sung)", ""), c("amount", "Số vốn", "100000000"), c("decision_no", "Số quyết định", ""),
        c("decision_date", "Ngày quyết định", ""), c("note", "Ghi chú", ""),
    ];
    match kind {
        "projects" => Some(PROJECTS),
        "contracts" => Some(CONTRACTS),
        "plans" => Some(PLANS),
        _ => None,
    }
}
fn may_import(u: &User, kind: &str) -> bool {
    match kind {
        "projects" => IpmService::can_manage(u),
        "contracts" => IpmService::can_procure(u),
        "plans" => IpmService::can_finance(u),
        _ => false,
    }
}
fn norm(s: &str) -> String {
    crate::docs::unaccent(s).split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(super) async fn import_template(AuthUser(u): AuthUser, Path(kind): Path<String>) -> Result<Response, Response> {
    let cols = cols_of(&kind).ok_or_else(|| not_found("Không có mẫu nhập này"))?;
    need(may_import(&u, &kind), "Bạn không có quyền nhập loại dữ liệu này")?;
    let headers: Vec<&str> = cols.iter().map(|c| c.label).collect();
    let sample: Vec<String> = cols.iter().map(|c| c.sample.to_string()).collect();
    let buf = crate::docgen::xlsx_bytes("Nhap", &headers, &[sample]).map_err(|_| bad("Không dựng được tệp mẫu"))?;
    Ok(crate::docgen::attachment(crate::docgen::XLSX_MIME, &format!("mau-nhap-{kind}.xlsx"), buf))
}

const MAX_IMPORT: usize = 500;

/// Đổi một dòng chữ thành thân yêu cầu thêm mới. Trả lỗi đọc được của dòng.
async fn row_body(svc: &IpmService, kind: &str, raw: &HashMap<&str, String>, cat: &Cat) -> Result<Map<String, Value>, String> {
    let mut o = Map::new();
    let get = |k: &str| raw.get(k).map(String::as_str).unwrap_or("").trim();
    for (k, v) in raw {
        let v = v.trim();
        if v.is_empty() || matches!(*k, "project_code" | "contractor" | "funding_source" | "kind") {
            continue;
        }
        let value = if k.ends_with("_date") {
            json!(crate::assets::parse_date_loose(v).ok().flatten().ok_or_else(|| format!("ngày không hợp lệ “{v}”"))?)
        } else if matches!(*k, "value" | "amount") {
            json!(crate::assets::parse_money(v).ok().flatten().ok_or_else(|| format!("số tiền không hợp lệ “{v}”"))?)
        } else {
            json!(v)
        };
        o.insert(k.to_string(), value);
    }
    if kind != "projects" {
        let code = get("project_code");
        let p = one(&svc.db, "SELECT id FROM ipm_projects WHERE lower(code) = lower(?) AND deleted_at IS NULL", &[s(code)]).await;
        o.insert("project_id".into(), json!(vi(&p.ok_or_else(|| format!("không tìm thấy dự án “{code}”"))?, "id")));
    }
    if kind == "contracts" {
        let want = get("contractor");
        let all_k = all(&svc.db, "SELECT id, name, tax_code FROM ipm_contractors WHERE deleted_at IS NULL", &[]).await;
        let hit: Vec<&Value> = all_k.iter().filter(|k| !want.is_empty() && (vs(k, "tax_code") == want || norm(&vs(k, "name")) == norm(want))).collect();
        match hit.as_slice() {
            [k] => {
                o.insert("contractor_id".into(), json!(vi(k, "id")));
            }
            [] => return Err(format!("không tìm thấy nhà thầu “{want}”")),
            _ => return Err(format!("có nhiều nhà thầu khớp “{want}” — dùng mã số thuế")),
        }
    }
    if kind == "plans" {
        let src = get("funding_source");
        let code = cat.get("funding_sources").iter().find(|x| norm(&vs(x, "code")) == norm(src) || norm(&vs(x, "name")) == norm(src)).map(|x| vs(x, "code"));
        o.insert("funding_source".into(), json!(code.ok_or_else(|| format!("không tìm thấy nguồn vốn “{src}”"))?));
        let k = get("kind");
        let kind_code = if k.is_empty() {
            PLAN_KINDS.first().map(|x| x.0)
        } else {
            PLAN_KINDS.iter().find(|x| x.0 == k || norm(x.1) == norm(k)).map(|x| x.0)
        };
        o.insert("kind".into(), json!(kind_code.ok_or_else(|| format!("loại kế hoạch không hợp lệ “{k}”"))?));
    }
    Ok(o)
}

async fn error_text(r: Response) -> String {
    axum::body::to_bytes(r.into_body(), 64 * 1024)
        .await
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v["error"].as_str().map(String::from))
        .unwrap_or_else(|| "không ghi được".into())
}

/// `POST /api/ipm/import/{kind}` `{file_b64, dry_run}`. Xem thử chỉ kiểm tệp và tra mã; ghi thật đi qua handler thêm mới,
/// dòng nào bị từ chối được liệt kê kèm lý do.
pub(super) async fn import(Extension(svc): Svc, AuthUser(u): AuthUser, Path(kind): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    let cols = cols_of(&kind).ok_or_else(|| not_found("Không có mẫu nhập này"))?;
    need(may_import(&u, &kind), "Bạn không có quyền nhập loại dữ liệu này")?;
    let table = crate::docgen::decode_b64(b["file_b64"].as_str().unwrap_or(""))
        .and_then(|x| crate::docgen::read_xlsx_dated(&x).ok())
        .ok_or_else(|| bad("Không đọc được tệp Excel (.xlsx)"))?;
    if table.len() < 2 {
        return Err(bad("Tệp cần có dòng tiêu đề và ít nhất một dòng dữ liệu"));
    }
    if table.len() > MAX_IMPORT + 1 {
        return Err(bad(format!("Mỗi lần nhập tối đa {MAX_IMPORT} dòng")));
    }
    let keys: Vec<Option<&str>> = table[0].iter().map(|head| cols.iter().find(|c| norm(c.label) == norm(head)).map(|c| c.key)).collect();
    if let Some(missing) = cols.iter().take(2).find(|c| !keys.contains(&Some(c.key))) {
        return Err(bad(format!("Thiếu cột “{}” (xem tệp mẫu)", missing.label)));
    }
    let dry = b["dry_run"] == json!(true);
    let cat = svc.cat().await;
    let (mut ok_rows, mut errors) = (vec![], vec![]);
    let mut seen_codes = std::collections::HashSet::new();
    for (i, cells) in table.iter().enumerate().skip(1) {
        let line = i + 1;
        let raw: HashMap<&str, String> = keys.iter().enumerate().filter_map(|(j, k)| k.map(|k| (k, cells.get(j).cloned().unwrap_or_default()))).collect();
        match row_body(&svc, &kind, &raw, &cat).await {
            Ok(body) if dry => {
                // Báo trước mã dự án trùng (trong hệ thống hoặc ngay trong tệp).
                let code = body.get("code").and_then(Value::as_str).unwrap_or("").to_string();
                let dup = kind == "projects"
                    && !code.is_empty()
                    && (!seen_codes.insert(code.to_lowercase())
                        || one(&svc.db, "SELECT id FROM ipm_projects WHERE lower(code) = lower(?) AND deleted_at IS NULL", &[s(&code)]).await.is_some());
                if dup {
                    errors.push(json!({ "line": line, "message": format!("Mã dự án {code} đã tồn tại hoặc lặp trong tệp") }));
                } else {
                    ok_rows.push(json!({ "line": line, "data": body }));
                }
            }
            Ok(body) => {
                let (body, hh) = (Json(Value::Object(body)), h.clone());
                let res = match kind.as_str() {
                    "projects" => super::projects::create(Extension(svc.clone()), AuthUser(u.clone()), hh, body).await,
                    "contracts" => super::procure::contract_create(Extension(svc.clone()), AuthUser(u.clone()), hh, body).await,
                    _ => super::finance::plan_create(Extension(svc.clone()), AuthUser(u.clone()), hh, body).await,
                };
                match res {
                    Ok(_) => ok_rows.push(json!({ "line": line })),
                    Err(r) => errors.push(json!({ "line": line, "message": error_text(r).await })),
                }
            }
            Err(m) => errors.push(json!({ "line": line, "message": m })),
        }
    }
    if !dry {
        svc.audit(u.id, "ipm.import", "ipm", None, &format!("Nhập Excel {kind}: {} dòng, {} lỗi", ok_rows.len(), errors.len())).await;
    }
    ok(json!({ "dry_run": dry, "ok": ok_rows.len(), "rows": ok_rows.into_iter().take(30).collect::<Vec<_>>(), "errors": errors }))
}

// ── BÁO CÁO GIÁM SÁT RA WORD ──────────────────────────────────────────────────────────────────
pub(super) async fn monitoring_docx(svc_ext: Svc, AuthUser(u): AuthUser, Query(mut q): Qs) -> Result<Response, Response> {
    let svc = svc_ext.0.clone();
    q.remove("format");
    let res = super::reports::report_monitoring(svc_ext, AuthUser(u.clone()), Query(q)).await?;
    let data: Value = axum::body::to_bytes(res.into_response().into_body(), 32 * 1024 * 1024)
        .await
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or_else(|| bad("Không dựng được báo cáo"))?;
    let cols = data["columns"].as_array().cloned().unwrap_or_default();
    let headers: Vec<String> = cols.iter().map(|c| vs(c, "label")).collect();
    let rows: Vec<Vec<String>> = data["rows"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|r| cols.iter().map(|c| cell_text(&r[vs(c, "key").as_str()])).collect())
        .collect();
    let year = data["year"].as_i64().unwrap_or(0);
    let h1 = data["period"] == "H1";
    let title = format!("BÁO CÁO GIÁM SÁT, ĐÁNH GIÁ ĐẦU TƯ {} NĂM {year}", if h1 { "6 THÁNG ĐẦU" } else { "CẢ" });
    let notes = vec![format!("Kỳ báo cáo từ ngày {} đến ngày {}", vn_date(&vs(&data, "from")), vn_date(&vs(&data, "to")))];
    let buf = crate::docgen::docx_table(&title, &notes, &headers, &rows).map_err(|_| bad("Không dựng được tệp Word"))?;
    svc.audit(u.id, "ipm.report.export", "ipm", None, &format!("Xuất Word báo cáo giám sát, đánh giá đầu tư năm {year}")).await;
    Ok(crate::docgen::attachment(crate::docgen::DOCX_MIME, &format!("giam-sat-danh-gia-dau-tu-{year}.docx"), buf))
}

fn cell_text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(x) => x.clone(),
        Value::Number(n) if n.is_i64() => vn_num(n.as_i64().unwrap_or(0)),
        Value::Number(n) => n.to_string().replace('.', ","),
        other => other.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn docx_bang_mo_lai_duoc() {
        let b = crate::docgen::docx_table("Tiêu đề <A>", &[], &["Cột & một".into()], &[vec!["x\ny".into()]]).unwrap();
        let text = crate::docx_template::docx_text(&b).unwrap();
        assert!(text.contains("Tiêu đề") && text.contains("Cột"), "{text}");
    }

    #[test]
    fn quyen_nhap_theo_loai() {
        let u = |p: &str| User { id: 1, username: "u".into(), perms: vec![p.into()], is_admin: p == "*", department_id: None, is_manager: false, managed_dept_ids: vec![], direct_report_ids: vec![] };
        assert!(may_import(&u(PERM_MANAGE), "projects") && !may_import(&u(PERM_FINANCE), "projects"));
        assert!(may_import(&u(PERM_FINANCE), "plans") && !may_import(&u(PERM_MANAGE), "plans"));
        for k in ["projects", "contracts", "plans"] {
            assert!(!may_import(&u("*"), k), "{k}");
        }
    }
}
