//! Tuyến bổ sung của Lương (đợt 3): danh mục nguồn, cấu hình tham số, quyết toán thuế TNCN năm, "Thu nhập năm của tôi",
//! lấy dữ liệu nguồn, kỳ tổng hợp, in bảng lương / phiếu hàng loạt, theo dõi xác nhận phiếu, tệp chuyển khoản.
//! Mọi tuyến kiểm quyền `payroll.*` TRỰC TIẾP trên tập quyền (admin `*` không tự xem). Không đưa số tiền vào thông báo/nhật ký.

use super::formula as F;
use super::svc::*;
use super::{audit, bad, body_of, conflict, id_of, name_of, notf, notify, ok, users_exact, v_bool, v_num, write_guard, Db, Out, R};
use super::{cfg, src, taxs};
use crate::auth::AuthUser;
use crate::meetings::{now_str, today_str};
use crate::tables_svc::{all, days_from_civil, one, run, unaccent, vi, vs, P};
use axum::body::Bytes;
use axum::extract::{Extension, Path, Query, Request, State};
use axum::http::HeaderMap;
use axum_extra::extract::CookieJar;
use serde_json::{json, Value};
use sqlx::SqlitePool;
use std::collections::HashMap;

type Q = Query<HashMap<String, String>>;

fn need_manage(u: &platform_core::User) -> R<()> {
    super::need(u, &[PERM_MANAGE])
}
fn need_read(u: &platform_core::User) -> R<()> {
    super::need(u, &[PERM_MANAGE, PERM_APPROVE, PERM_VIEW_ALL])
}
fn year_of(q: &HashMap<String, String>) -> R<i64> {
    let cur: i64 = today_str()[..4].parse().unwrap_or(2026);
    let y = match q.get("year").map(|s| s.trim()) {
        None | Some("") => cur,
        Some(s) => s.parse::<i64>().unwrap_or(0),
    };
    if !(2000..=2100).contains(&y) {
        return Err(bad("Năm không hợp lệ"));
    }
    Ok(y)
}

// ═══════════════════════════ DANH MỤC NGUỒN, MẪU DỰNG SẴN ═══════════════════════════
pub async fn sources(Extension(db): Db, AuthUser(u): AuthUser) -> Out {
    need_manage(&u)?;
    let presets: Vec<Value> = cfg::presets().iter().map(|p| json!({ "key": p.key, "name": p.name, "description": p.description, "columns": p.columns.len(), "constants": p.constants.len() })).collect();
    ok(json!({ "groups": src::catalog(&db.0).await, "roles": roles_json(), "presets": presets }))
}

// ═══════════════════════════ CẤU HÌNH THAM SỐ ═══════════════════════════
pub async fn config_get(Extension(db): Db, AuthUser(u): AuthUser) -> Out {
    need_read(&u)?;
    let c = cfg::load(&db.0).await;
    let items: Vec<Value> = cfg::ITEMS.iter().map(|it| json!({ "key": it.key, "name": it.name, "kind": it.kind, "unit": it.unit, "versions": c["items"][it.key] })).collect();
    let by = name_of(&db.0, c["updated_by"].as_i64()).await;
    ok(json!({
        "items": items, "tax": c["tax"], "signers": c["signers"], "customized": c["customized"], "updated_at": c["updated_at"], "updated_by_name": by,
        "current": cfg::resolve_with(&c, &today_str()).to_json(), "can_edit": can_manage(&u),
    }))
}
pub async fn config_put(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let saved = cfg::save(&db.0, &body_of(&body), u.id, &now_str()).await.map_err(bad)?;
    audit(&db.0, u.id, "payroll.config.update", "payroll_config", None, "Cập nhật tham số lương, bảo hiểm, thuế TNCN", Some(json!({ "items": saved["items"].as_object().map_or(0, |o| o.len()), "tax_versions": saved["tax"].as_array().map_or(0, |a| a.len()) }))).await;
    ok(json!({ "ok": true }))
}
pub async fn config_reset(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    cfg::reset(&db.0, u.id, &now_str()).await;
    audit(&db.0, u.id, "payroll.config.reset", "payroll_config", None, "Khôi phục tham số lương, bảo hiểm, thuế TNCN về mặc định", None).await;
    ok(json!({ "ok": true }))
}

// ═══════════════════════════ QUYẾT TOÁN THUẾ TNCN NĂM ═══════════════════════════
pub async fn tax_settlement(Extension(db): Db, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    need_read(&u)?;
    let year = year_of(&q)?;
    let mut data = taxs::settlement(&db.0, year, None, false).await;
    audit(&db.0, u.id, "payroll.tax.view", "pr_tax", Some(year), &format!("Xem bảng tổng hợp quyết toán thuế TNCN năm {year}"), None).await;
    data["can_edit"] = json!(can_manage(&u));
    ok(data)
}
pub async fn tax_authorize(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let b = body_of(&body);
    let year = v_num(&b, "year", "Năm", true, Some(2000.0), Some(2100.0), true)?.unwrap() as i64;
    let uid = v_num(&b, "user_id", "Người", true, None, None, true)?.unwrap() as i64;
    let authorized = v_bool(&b, "authorized", true, "authorized")?.unwrap_or(false);
    if one(&db.0, "SELECT 1 AS x FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(uid)]).await.is_none() {
        return Err(notf("Không tìm thấy người này"));
    }
    taxs::set_authorization(&db.0, year, uid, authorized, u.id, false).await?;
    audit(&db.0, u.id, "payroll.tax.authorize", "pr_tax", Some(year), &format!("{} ủy quyền quyết toán thuế TNCN năm {year}: {}", if authorized { "Đánh dấu" } else { "Bỏ đánh dấu" }, name_of(&db.0, Some(uid)).await), None).await;
    ok(json!({ "ok": true }))
}
/// Tệp `.xlsx` bảng hỗ trợ 05-1/BK-QTT-TNCN do Node dựng; Rust đã kiểm quyền (chỉ `payroll.manage`) trước khi chuyển.
pub async fn tax_export(State(st): State<crate::AppState>, AuthUser(u): AuthUser, Query(q): Q, req: Request) -> Out {
    need_manage(&u)?;
    year_of(&q)?;
    Ok(crate::proxy::proxy_handler(State(st), req).await)
}

// ═══════════════════════════ THU NHẬP NĂM CỦA TÔI ═══════════════════════════
pub async fn my_income(Extension(db): Db, AuthUser(u): AuthUser, jar: CookieJar, Query(q): Q) -> Out {
    super::reauth::require(&db.0, u.id, &jar).await?;
    let year = year_of(&q)?;
    let data = taxs::settlement(&db.0, year, Some(u.id), true).await;
    let me = data["rows"].as_array().and_then(|a| a.first()).cloned();
    let years: Vec<Value> = all(
        &db.0,
        "SELECT DISTINCT p.year FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL WHERE p.deleted_at IS NULL AND p.status = 'sent' ORDER BY p.year DESC",
        &[P::I(u.id)],
    )
    .await
    .into_iter()
    .map(|x| x["year"].clone())
    .collect();
    let au = one(&db.0, "SELECT authorized, self_registered, authorized_at FROM pr_tax_settlements WHERE year = ? AND user_id = ?", &[P::I(year), P::I(u.id)]).await;
    let (row, detail) = match me {
        Some(mut m) => {
            let d = m["detail"].take();
            (m, d)
        }
        None => (Value::Null, json!([])),
    };
    ok(json!({
        "year": year, "years": years, "row": if row.is_null() { Value::Null } else { let mut r = row; r.as_object_mut().map(|o| o.remove("detail")); r }, "detail": detail,
        "gt": data["gt"], "tax": data["tax"].as_object().map(|t| json!({ "from": t["from"], "basis": t["basis"] })), "exempt_max": data["exempt_max"],
        "authorization": match au { Some(a) => json!({ "authorized": vi(&a, "authorized") != 0, "self_registered": vi(&a, "self_registered") != 0, "at": a["authorized_at"] }), None => json!({ "authorized": false }) },
    }))
}
pub async fn my_tax_auth(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    write_guard(&h)?;
    let b = body_of(&body);
    let year = v_num(&b, "year", "Năm", true, Some(2000.0), Some(2100.0), true)?.unwrap() as i64;
    let authorized = v_bool(&b, "authorized", true, "authorized")?.unwrap_or(false);
    let has = one(&db.0, "SELECT 1 AS x FROM pr_periods p JOIN pr_rows r ON r.period_id = p.id AND r.user_id = ? AND r.deleted_at IS NULL WHERE p.deleted_at IS NULL AND p.year = ? AND p.status IN ('approved','sent') LIMIT 1", &[P::I(u.id), P::I(year)]).await;
    if has.is_none() {
        return Err(bad(format!("Bạn chưa có thu nhập năm {year} tại đơn vị nên không đăng ký ủy quyền quyết toán được")));
    }
    taxs::set_authorization(&db.0, year, u.id, authorized, u.id, true).await?;
    audit(&db.0, u.id, "payroll.tax.authorize_self", "pr_tax", Some(year), &format!("{} ủy quyền quyết toán thuế TNCN năm {year}", if authorized { "Đăng ký" } else { "Hủy đăng ký" }), None).await;
    if authorized {
        let mgr = users_exact(&db.0, PERM_MANAGE).await;
        notify(&db.0, &mgr, "payroll.tax", &format!("{} đăng ký ủy quyền quyết toán thuế TNCN năm {year}", name_of(&db.0, Some(u.id)).await), Some("Đề nghị nhận giấy ủy quyền (mẫu 08/UQ-QTT-TNCN) và kiểm tra điều kiện ủy quyền"), &format!("/payroll?tab=tax&year={year}"), "pr_tax", year, u.id).await;
    }
    ok(json!({ "ok": true }))
}

// ═══════════════════════════ KỲ LƯƠNG: NGUỒN DỮ LIỆU ═══════════════════════════
pub async fn period_sync(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "draft" {
        return Err(bad("Chỉ cập nhật dữ liệu nguồn khi kỳ lương còn nháp"));
    }
    let r2 = src::sync_period(&db.0, &p, &u, &name_of(&db.0, Some(u.id)).await).await?;
    let tail = if r2.missing_rows > 0 { format!(", {} dòng thiếu dữ liệu", r2.missing_rows) } else { String::new() };
    log(&db.0, id, u.id, "sync", &format!("cập nhật dữ liệu nguồn cho {} người{tail}", r2.rows)).await;
    audit(&db.0, u.id, "payroll.period.sync", "pr_period", Some(id), &format!("Cập nhật dữ liệu nguồn: {}", vs(&p, "name")), Some(json!({ "rows": r2.rows, "missing_rows": r2.missing_rows, "warnings": r2.warnings.len() }))).await;
    ok(r2.to_json())
}
pub async fn period_sources(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "draft" {
        return Err(bad("Chỉ sửa kỳ nguồn khi kỳ lương còn nháp"));
    }
    if kind_of(&p) != "summary" {
        return Err(bad("Chỉ kỳ tổng hợp mới có kỳ nguồn"));
    }
    let b = body_of(&body);
    if !b["source_ids"].is_array() {
        return Err(bad(if b.get("source_ids").is_none() || b["source_ids"].is_null() { "Kỳ nguồn là bắt buộc" } else { "Kỳ nguồn phải là danh sách" }));
    }
    let add_people = v_bool(&b, "add_people", false, "add_people")?.unwrap_or(false);
    let mut list: Vec<i64> = vec![];
    for x in b["source_ids"].as_array().unwrap() {
        let n = x.as_i64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok()));
        if let Some(n) = n {
            if !list.contains(&n) {
                list.push(n);
            }
        }
    }
    if list.is_empty() {
        return Err(bad("Cần chọn ít nhất một kỳ nguồn đã duyệt"));
    }
    if list.len() > 60 {
        return Err(bad("Tối đa 60 kỳ nguồn"));
    }
    for sid in &list {
        if *sid == id {
            return Err(bad("Không chọn chính kỳ này làm kỳ nguồn"));
        }
        let sp = one(&db.0, "SELECT id, name, status FROM pr_periods WHERE id = ? AND deleted_at IS NULL", &[P::I(*sid)]).await.ok_or_else(|| notf(format!("Không tìm thấy kỳ nguồn #{sid}")))?;
        if !["approved", "sent"].contains(&vs(&sp, "status").as_str()) {
            return Err(bad(format!("Kỳ nguồn \"{}\" chưa được duyệt", vs(&sp, "name"))));
        }
    }
    run(&db.0, "UPDATE pr_periods SET sources_json = ?, updated_at = ? WHERE id = ?", &[P::S(json!(list).to_string()), P::S(now_str()), P::I(id)]).await?;
    let mut added = 0;
    if add_people {
        let def = def_of(&p);
        let sql = format!("SELECT DISTINCT user_id FROM pr_rows WHERE deleted_at IS NULL AND period_id IN ({})", vec!["?"; list.len()].join(","));
        let uids: Vec<i64> = all(&db.0, &sql, &list.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await.iter().map(|x| vi(x, "user_id")).collect();
        let tax = env_of(&db.0, &p, &def).await;
        added = add_rows(&db.0, &p, &uids, &compile_def(&def), tax.as_deref()).await?;
    }
    let tail = if added > 0 { format!(", thêm {added} người") } else { String::new() };
    log(&db.0, id, u.id, "sources", &format!("chọn {} kỳ nguồn{tail}", list.len())).await;
    audit(&db.0, u.id, "payroll.period.sources", "pr_period", Some(id), &format!("Sửa kỳ nguồn của kỳ tổng hợp: {}", vs(&p, "name")), Some(json!({ "sources": list, "added": added }))).await;
    let p2 = load_period(&db.0, id).await?;
    let r2 = src::sync_period(&db.0, &p2, &u, &name_of(&db.0, Some(u.id)).await).await?;
    ok(json!({ "ok": true, "added": added, "sync": r2.to_json() }))
}

// ═══════════════════════════ IN BẢNG LƯƠNG, PHIẾU HÀNG LOẠT ═══════════════════════════
pub async fn period_print(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need_read(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let def = def_of(&p);
    let rows = period_rows(&db.0, id).await;
    let tot = totals(&def, &rows);
    let c = cfg::load(&db.0).await;
    let net = role_code(&def, "net");
    let gross = role_code(&def, "gross");
    audit(&db.0, u.id, "payroll.period.print", "pr_period", Some(id), &format!("In bảng lương: {}", vs(&p, "name")), None).await;
    let director = match setting(&db.0, "org.director_user_id").await {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    };
    let words_of = |code: &Option<String>| code.as_ref().and_then(|k| tot["all"]["sums"].get(k)).and_then(|v| v.as_f64()).map(super::words::so_tien_bang_chu);
    let mut signers = c["signers"].clone();
    signers["preparer_name"] = json!(name_of(&db.0, p.get("submitted_by").and_then(|x| x.as_i64()).or_else(|| p.get("created_by").and_then(|x| x.as_i64()))).await);
    let head = c["signers"]["head_name"].as_str().filter(|s| !s.is_empty()).map(String::from);
    signers["head_name"] = json!(match head { Some(h) => h, None => name_of(&db.0, director).await });
    ok(json!({
        "period": { "id": p["id"], "name": p["name"], "month": p["month"], "year": p["year"], "status": p["status"], "kind": kind_of(&p), "approved_at": p["approved_at"], "created_at": p["created_at"] },
        "org": org(&db.0).await,
        "columns": def.columns.iter().map(|c| json!({ "code": c.code, "name": c.name, "kind": c.kind, "grp": c.grp, "show_on_slip": c.show_on_slip, "formula": c.formula.is_some() })).collect::<Vec<_>>(),
        "rows": rows.iter().map(|x| json!({
            "user_id": x.user_id, "full_name": x.full_name, "title": x.title, "department_id": x.department_id, "department_name": x.department_name,
            "v": def.columns.iter().map(|c| (c.code.clone(), value_of(&def, x, &c.code))).collect::<serde_json::Map<String, Value>>(), "has_error": !x.errors.is_empty(),
        })).collect::<Vec<_>>(),
        "totals": tot, "roles": { "net": net, "gross": gross }, "words": { "net": words_of(&net), "gross": words_of(&gross) }, "signers": signers,
    }))
}
pub async fn slips_all(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q) -> Out {
    need_read(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let rows = period_rows(&db.0, id).await;
    let only: Vec<i64> = q.get("user_ids").map(|s| s.split(',').filter_map(|x| x.trim().parse::<i64>().ok()).filter(|x| *x != 0).collect()).unwrap_or_default();
    let list: Vec<&Row> = if only.is_empty() { rows.iter().collect() } else { rows.iter().filter(|x| only.contains(&x.user_id)).collect() };
    audit(&db.0, u.id, "payroll.slip.print_all", "pr_period", Some(id), &format!("In phiếu lương hàng loạt: {}", vs(&p, "name")), Some(json!({ "count": list.len() }))).await;
    let mut slips = vec![];
    for r in list {
        slips.push(slip_for(&db.0, &p, r).await);
    }
    ok(json!({ "period": { "id": p["id"], "name": p["name"], "month": p["month"], "year": p["year"], "status": p["status"] }, "slips": slips }))
}

// ═══════════════════════════ XÁC NHẬN PHIẾU LƯƠNG ═══════════════════════════
pub async fn acks(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need_read(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let rows = all(
        &db.0,
        "SELECT r.user_id, r.full_name, r.username, r.department_name, v.viewed_at, v.confirmed_at, v.confirm_note, \
         (SELECT status FROM pr_inquiries i WHERE i.period_id = r.period_id AND i.user_id = r.user_id AND i.deleted_at IS NULL) AS inquiry_status \
         FROM pr_rows r LEFT JOIN pr_slip_views v ON v.period_id = r.period_id AND v.user_id = r.user_id WHERE r.period_id = ? AND r.deleted_at IS NULL ORDER BY r.department_name, r.full_name",
        &[P::I(id)],
    )
    .await;
    let total = rows.len();
    let viewed = rows.iter().filter(|x| opt_s(x, "viewed_at").is_some()).count();
    let confirmed = rows.iter().filter(|x| opt_s(x, "confirmed_at").is_some()).count();
    let last = one(&db.0, "SELECT created_at FROM pr_logs WHERE period_id = ? AND action = 'remind' ORDER BY id DESC LIMIT 1", &[P::I(id)]).await;
    let rate = if total > 0 { ((confirmed * 1000) as f64 / total as f64).round() / 10.0 } else { 0.0 };
    ok(json!({ "status": p["status"], "sent_at": p["sent_at"], "total": total, "viewed": viewed, "confirmed": confirmed, "rate": F::num_json(rate), "rows": rows, "last_remind_at": last.map(|l| l["created_at"].clone()) }))
}
fn secs_of(s: &str) -> Option<i64> {
    let n = |a: usize, b: usize| s.get(a..b).and_then(|x| x.parse::<i64>().ok());
    Some(days_from_civil(n(0, 4)?, n(5, 7)?, n(8, 10)?) * 86400 + n(11, 13)? * 3600 + n(14, 16)? * 60 + n(17, 19).unwrap_or(0))
}
pub async fn remind(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "sent" {
        return Err(bad("Chỉ nhắc xác nhận khi phiếu lương đã được gửi"));
    }
    if let Some(last) = one(&db.0, "SELECT created_at FROM pr_logs WHERE period_id = ? AND action = 'remind' ORDER BY id DESC LIMIT 1", &[P::I(id)]).await {
        if let (Some(a), Some(b)) = (secs_of(&vs(&last, "created_at")), secs_of(&now_str())) {
            if b - a < 30 * 60 {
                return Err(conflict("Vừa nhắc xác nhận gần đây, vui lòng thử lại sau 30 phút"));
            }
        }
    }
    let ids: Vec<i64> = all(&db.0, "SELECT r.user_id FROM pr_rows r LEFT JOIN pr_slip_views v ON v.period_id = r.period_id AND v.user_id = r.user_id WHERE r.period_id = ? AND r.deleted_at IS NULL AND v.confirmed_at IS NULL", &[P::I(id)]).await.iter().map(|x| vi(x, "user_id")).collect();
    if ids.is_empty() {
        return Err(bad("Mọi người đã xác nhận phiếu lương"));
    }
    let n = notify(&db.0, &ids, "payroll.slip", "Nhắc xác nhận phiếu lương", Some(&format!("Phiếu lương tháng {} của bạn chưa được xác nhận. Mở liên kết để xem và xác nhận đã nhận phiếu.", month_label(&p))), &format!("/payroll/slips/{id}"), "pr_period", id, u.id).await;
    log(&db.0, id, u.id, "remind", &format!("nhắc {} người xác nhận phiếu lương", ids.len())).await;
    audit(&db.0, u.id, "payroll.period.remind", "pr_period", Some(id), &format!("Nhắc xác nhận phiếu lương: {}", vs(&p, "name")), Some(json!({ "recipients": ids.len() }))).await;
    ok(json!({ "ok": true, "recipients": n }))
}

// ═══════════════════════════ TỆP CHUYỂN KHOẢN NGÂN HÀNG (chỉ payroll.manage) ═══════════════════════════
fn strip_marks(s: &str) -> String {
    s.chars()
        .map(|c| {
            let l = unaccent(&c.to_string());
            if c.is_uppercase() { l.to_uppercase() } else { l }
        })
        .collect()
}
struct BankOut {
    rows: Vec<(String, String, String, i64, String)>, // full_name, account, bank, amount, content
    missing: Vec<Value>,
    skipped: usize,
}
async fn bank_rows(db: &SqlitePool, p: &Value, content: Option<&String>, plain: bool, include_zero: bool) -> R<BankOut> {
    let def = def_of(p);
    let net = role_code(&def, "net").ok_or_else(|| bad("Mẫu bảng lương chưa có cột vai trò \"Thực lĩnh\" để lấy số tiền chuyển khoản"))?;
    let rows = period_rows(db, vi(p, "id")).await;
    let banks = bank_accounts(db, &rows.iter().map(|x| x.user_id).collect::<Vec<_>>()).await;
    let tpl = content.map(|c| c.trim().to_string()).filter(|c| !c.is_empty()).unwrap_or_else(|| format!("Thanh toan luong thang {} - {{ho_ten}}", month_label(p)));
    let (mut out, mut missing, mut skipped) = (vec![], vec![], 0);
    for x in &rows {
        let amount = value_of(&def, x, &net).as_f64().unwrap_or(0.0).round() as i64;
        if amount <= 0 && !include_zero {
            skipped += 1;
            continue;
        }
        let (acc, bank) = banks.get(&x.user_id).cloned().unwrap_or_default();
        if acc.is_empty() {
            missing.push(json!({ "user_id": x.user_id, "full_name": x.full_name }));
        }
        let name = if plain { strip_marks(&x.full_name).to_uppercase() } else { x.full_name.clone() };
        let uname = x.username.as_str().unwrap_or("");
        let mut text = tpl.replace("{ho_ten}", &name).replace("{thang}", &month_label(p)).replace("{ten_dang_nhap}", uname);
        if plain {
            text = strip_marks(&text).chars().filter(|c| (' '..='~').contains(c)).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
        }
        out.push((name, acc, bank, amount, text.chars().take(210).collect()));
    }
    Ok(BankOut { rows: out, missing, skipped })
}
pub async fn bank_check(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q) -> Out {
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if !["approved", "sent"].contains(&vs(&p, "status").as_str()) {
        return Err(bad("Chỉ lập tệp chuyển khoản khi bảng lương đã được duyệt"));
    }
    let b = bank_rows(&db.0, &p, q.get("content"), q.get("plain").map_or(true, |x| x != "0"), q.get("include_zero").is_some_and(|x| x == "1")).await?;
    ok(json!({ "count": b.rows.len(), "skipped": b.skipped, "missing": b.missing, "sample_content": b.rows.first().map(|r| r.4.clone()).unwrap_or_default(), "total": b.rows.iter().map(|r| r.3).sum::<i64>() }))
}
/// Tệp `.xlsx` chuyển khoản do Node dựng (đồng thời ghi nhật ký); Rust kiểm quyền + trạng thái + dữ liệu trước khi chuyển.
pub async fn bank_file(Extension(db): Db, State(st): State<crate::AppState>, AuthUser(u): AuthUser, Path(id): Path<String>, Query(q): Q, req: Request) -> Out {
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if !["approved", "sent"].contains(&vs(&p, "status").as_str()) {
        return Err(bad("Chỉ lập tệp chuyển khoản khi bảng lương đã được duyệt"));
    }
    let b = bank_rows(&db.0, &p, q.get("content"), q.get("plain").map_or(true, |x| x != "0"), q.get("include_zero").is_some_and(|x| x == "1")).await?;
    if b.rows.is_empty() {
        return Err(bad("Không có người nào có số tiền thực lĩnh lớn hơn 0"));
    }
    Ok(crate::proxy::proxy_handler(State(st), req).await)
}

// ── Đẩy số liệu ngược về hồ sơ nhân sự (dòng 527) ──────────────────────────────────────────────

/// `GET /api/payroll/periods/{id}/sync-back` — xem trước các chỗ lệch, KHÔNG ghi gì.
pub async fn sync_back_preview(Extension(db): Db, AuthUser(u): AuthUser, Path(id): Path<String>) -> Out {
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    let lech = src::do_lech(&db.0, &p).await?;
    ok(json!({
        "period_id": id,
        "count": lech.len(),
        "items": lech.iter().map(src::Lech::to_json).collect::<Vec<_>>(),
    }))
}

/// `POST /api/payroll/periods/{id}/sync-back` — dựng đề xuất cập nhật hồ sơ cho bên nhân sự duyệt.
///
/// Không ghi thẳng vào hồ sơ: người làm lương không có quyền sửa hồ sơ nhân sự. Mỗi người một đề
/// xuất (gộp mọi trường lệch của người đó), gắn `source = 'payroll'` + `source_id` = kỳ lương để
/// bên nhân sự biết đề xuất từ đâu ra.
///
/// Chỉ cho chạy khi kỳ lương đã **duyệt xong**: số liệu chưa duyệt thì chưa đáng tin để sửa hồ sơ.
pub async fn sync_back_apply(Extension(db): Db, AuthUser(u): AuthUser, h: HeaderMap, Path(id): Path<String>, body: Bytes) -> Out {
    write_guard(&h)?;
    need_manage(&u)?;
    let id = id_of(&id)?;
    let p = load_period(&db.0, id).await?;
    if vs(&p, "status") != "approved" {
        return Err(bad("Chỉ đẩy về hồ sơ khi bảng lương đã được duyệt"));
    }
    let b = body_of(&body);
    // Không truyền gì thì đẩy tất cả; truyền `user_ids` thì chỉ đẩy của những người đó.
    let chon: Option<Vec<i64>> = b.get("user_ids").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect());
    if let Some(ds) = &chon {
        if ds.is_empty() {
            return Err(bad("Chưa chọn nhân sự nào để đẩy về hồ sơ"));
        }
        if ds.len() > 500 {
            return Err(bad("Mỗi lần chỉ đẩy tối đa 500 nhân sự"));
        }
    }
    let lech = src::do_lech(&db.0, &p).await?;
    let lech: Vec<&src::Lech> = lech.iter().filter(|x| chon.as_ref().map_or(true, |ds| ds.contains(&x.user_id))).collect();
    if lech.is_empty() {
        return Err(bad("Bảng lương và hồ sơ nhân sự không có chỗ nào lệch"));
    }
    // Gộp theo người: mỗi người MỘT đề xuất, để bên nhân sự duyệt một lần là xong.
    let mut theo_nguoi: Vec<(i64, Vec<&src::Lech>)> = vec![];
    for x in &lech {
        match theo_nguoi.iter_mut().find(|(uid, _)| *uid == x.user_id) {
            Some((_, v)) => v.push(x),
            None => theo_nguoi.push((x.user_id, vec![x])),
        }
    }
    let svc = crate::hrm::HrmService::new(db.0.clone());
    let ky = vs(&p, "name");
    let mut tao = vec![];
    let mut bo_qua = vec![];
    for (uid, ds) in &theo_nguoi {
        let mut payload = serde_json::Map::new();
        for x in ds {
            payload.insert(x.field.clone(), x.moi.clone());
        }
        let ghi_chu = format!(
            "Đẩy từ bảng lương \"{ky}\": {}",
            ds.iter().map(|x| format!("{} = {}", x.col_name, x.moi)).collect::<Vec<_>>().join("; ")
        );
        match svc
            .create_profile_request(&u, *uid, &Value::Object(payload), Some(ghi_chu), Some(("payroll", id)))
            .await
        {
            Ok((cr, _)) => tao.push(json!({ "user_id": uid, "request_id": cr, "fields": ds.len() })),
            // Một người hỏng (trường hồ sơ không nhận giá trị đó) thì không chặn cả danh sách.
            Err((_, m)) => bo_qua.push(json!({ "user_id": uid, "error": m })),
        }
    }
    if tao.is_empty() {
        return Err(bad("Không dựng được đề xuất nào; xem lại dữ liệu các ô lệch"));
    }
    log(&db.0, id, u.id, "sync_back", &format!("đẩy {} nhân sự về hồ sơ (đề xuất chờ nhân sự duyệt)", tao.len())).await;
    audit(&db.0, u.id, "payroll.period.sync_back", "pr_period", Some(id), &format!("Đẩy số liệu bảng lương về hồ sơ nhân sự: {ky}"), None).await;
    ok(json!({ "ok": true, "created": tao.len(), "requests": tao, "skipped": bo_qua }))
}
