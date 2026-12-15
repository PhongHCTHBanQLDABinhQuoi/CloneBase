//! `/api/ipm/*` — báo cáo (danh mục, giải ngân theo nguồn, giám sát – đánh giá đầu tư theo kỳ; xuất Excel `?format=xlsx`)
//! và cấu hình (danh mục, tham số nhắc/giải ngân, cột báo cáo giám sát).

use super::*;
use crate::recruit::{validate, Field, T};
use axum::extract::{Path, Query};
use axum::http::HeaderMap;
use axum::Json;
use super::projects::valid;
use super::xlsx::{download, Sheet};

type Qs = Query<HashMap<String, String>>;

struct Col {
    label: String,
    key: &'static str,
    ty: Option<&'static str>,
}
fn col(label: impl Into<String>, key: &'static str, ty: Option<&'static str>) -> Col {
    Col { label: label.into(), key, ty }
}
fn cols_json(cols: &[Col]) -> Value {
    Value::Array(cols.iter().map(|c| {
        let mut o = json!({ "key": c.key, "label": c.label });
        if let Some(t) = c.ty {
            o["type"] = json!(t);
        }
        o
    }).collect())
}
fn sheet_rows(cols: &[Col], rows: &[Map<String, Value>]) -> Vec<Vec<Value>> {
    let mut out = vec![cols.iter().map(|c| json!(c.label)).collect::<Vec<_>>()];
    for r in rows {
        out.push(cols.iter().map(|c| r.get(c.key).cloned().unwrap_or(Value::Null)).collect());
    }
    out
}
fn unit_of(q: &HashMap<String, String>) -> i64 {
    if q.get("unit").map(String::as_str) == Some("1000000") { 1_000_000 } else { 1 }
}
fn unit_label(unit: i64) -> &'static str {
    if unit == 1 { "đồng" } else { "triệu đồng" }
}
fn money(v: &Value, unit: i64) -> Value {
    match num_of(v) {
        None => Value::Null,
        Some(n) if unit == 1 => if n.fract() == 0.0 { json!(n as i64) } else { json!(n) },
        Some(n) => json!((n / unit as f64 * 1000.0).round() / 1000.0),
    }
}
fn money_i(v: i64, unit: i64) -> Value {
    money(&json!(v), unit)
}
fn dur(x: &Value) -> String {
    [vi(x, "start_year"), vi(x, "end_year")].iter().filter(|y| **y != 0).map(|y| y.to_string()).collect::<Vec<_>>().join("–")
}

// ── 1. TỔNG HỢP DANH MỤC DỰ ÁN ────────────────────────────────────────────────────────────────
pub(super) async fn report_catalog(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem báo cáo dự án")?;
    let unit = unit_of(&q);
    let mut w = vec!["deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    if let Some(x) = q.get("phase").filter(|x| valid(PHASES, x)) {
        w.push("phase = ?".into());
        ps.push(s(x.as_str()));
    }
    match q.get("status").map(String::as_str) {
        Some("open") => w.push("status IN ('active','paused')".into()),
        Some(x) if valid(STATUSES, x) => {
            w.push("status = ?".into());
            ps.push(s(x));
        }
        _ => {}
    }
    if let Some(x) = q.get("group").filter(|x| !x.is_empty()) {
        w.push("group_code = ?".into());
        ps.push(s(x.as_str()));
    }
    let rows = all(&svc.db, &format!("SELECT * FROM ipm_projects WHERE {} ORDER BY code", w.join(" AND ")), &ps).await;
    let dm = svc.decisions_map(&id_list(&rows, "id")).await;
    let cat = svc.cat().await;
    let mut data: Vec<Map<String, Value>> = Vec::new();
    for (i, p) in rows.iter().enumerate() {
        let x = svc.decorate_project(p, &u, dm.get(&vi(p, "id")).map(Vec::as_slice).unwrap_or(&[]), &cat).await;
        let policy = if vs(&x, "policy_no").is_empty() { String::new() } else { format!("{}, {}", vs(&x, "policy_no"), vn_date(&vs(&x, "policy_date"))) };
        let adj = vi(&x, "adjust_count");
        let decision = if vs(&x, "decision_no").is_empty() { String::new() } else {
            format!("{}, {}{}", vs(&x, "decision_no"), vn_date(&vs(&x, "decision_date")), if adj > 0 { format!(" (điều chỉnh {adj} lần)") } else { String::new() })
        };
        let mut r = Map::new();
        for (k, v) in [
            ("stt", json!(i + 1)), ("id", x["id"].clone()), ("code", x["code"].clone()), ("name", x["name"].clone()), ("group", x["group_name"].clone()),
            ("work_type", x["work_type_name"].clone()), ("work_level", x["work_level_name"].clone()), ("location", x["location"].clone()), ("scale", x["scale"].clone()),
            ("investor", x["investor"].clone()), ("decision_level", x["decision_level_name"].clone()), ("policy", json!(policy)), ("decision", json!(decision)),
            ("total", money(&x["total"], unit)), ("sources", x["sources_text"].clone()), ("duration", json!(dur(&x))), ("phase", x["phase_name"].clone()),
            ("status", x["status_name"].clone()), ("progress", x["progress_pct"].clone()), ("department", x["department_name"].clone()), ("officer", x["officer_name"].clone()),
        ] {
            r.insert(k.into(), v);
        }
        data.push(r);
    }
    let mut cols = vec![
        col("STT", "stt", Some("number")), col("Mã dự án", "code", Some("text")), col("Tên dự án", "name", None), col("Nhóm", "group", None),
        col("Loại công trình", "work_type", None), col("Cấp công trình", "work_level", None), col("Địa điểm", "location", None), col("Quy mô", "scale", None),
        col("Chủ đầu tư", "investor", None), col("Cấp quyết định đầu tư", "decision_level", None), col("QĐ chủ trương đầu tư", "policy", None),
        col("QĐ phê duyệt, điều chỉnh dự án", "decision", None),
    ];
    if IpmService::can_values(&u) {
        cols.push(col(format!("Tổng mức đầu tư ({})", unit_label(unit)), "total", Some("number")));
    }
    cols.extend([
        col("Nguồn vốn", "sources", None), col("Thời gian thực hiện", "duration", None), col("Giai đoạn", "phase", None), col("Trạng thái", "status", None),
        col("Khối lượng hoàn thành (%)", "progress", Some("number")), col("Phòng phụ trách", "department", None), col("Cán bộ phụ trách", "officer", None),
    ]);
    if q.get("format").map(String::as_str) == Some("xlsx") {
        svc.audit(u.id, "ipm.report.export", "ipm", None, &format!("Xuất báo cáo tổng hợp danh mục dự án ({} dự án)", data.len())).await;
        return Ok(download("tong-hop-danh-muc-du-an.xlsx", &[Sheet { name: "Danh mục dự án".into(), rows: sheet_rows(&cols, &data) }]));
    }
    ok(json!({ "columns": cols_json(&cols), "rows": data, "unit": unit, "generated_at": now_str() }))
}

// ── 2. TÌNH HÌNH GIẢI NGÂN THEO NGUỒN ─────────────────────────────────────────────────────────
pub(super) async fn report_disbursement(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_finance(&u), "Chỉ người có quyền tài chính dự án được xem báo cáo giải ngân")?;
    let unit = unit_of(&q);
    let year = year_q(&q);
    let td = today();
    let cur_year: i64 = td[..4].parse().unwrap_or(0);
    let month = q_int(&q, "month").unwrap_or(if year == cur_year { td[5..7].parse().unwrap_or(12) } else { 12 }).clamp(1, 12);
    let last = time::Month::try_from(month as u8).map(|m| m.length(year as i32)).unwrap_or(31);
    let up_to = if month == 12 { "9999-12-31".to_string() } else { format!("{year}-{month:02}-{last:02}") };
    let o = svc.options().await;
    let cat = svc.cat().await;
    let rows = svc.capital_summary(&o, &cat, year, None, None, Some(&up_to)).await;
    // theo nguồn
    let mut by: Vec<(String, String, [i64; 5], i64)> = Vec::new();
    for x in &rows {
        let k = x.source.clone().unwrap_or_default();
        let i = match by.iter().position(|b| b.0 == k) {
            Some(i) => i,
            None => { by.push((k, x.source_name.clone(), [0; 5], 0)); by.len() - 1 }
        };
        for (j, v) in [x.initial, x.adjust, x.supplement, x.plan, x.disbursed].into_iter().enumerate() {
            by[i].2[j] += v;
        }
        by[i].3 += 1;
    }
    let target = o.target_at(month);
    let mut tot = [0i64; 6];
    let mut sources: Vec<Value> = Vec::new();
    let mut src_rows: Vec<Map<String, Value>> = Vec::new();
    for (i, (_, name, a, n)) in by.iter().enumerate() {
        let remain = a[3] - a[4];
        let rate = pct1(a[4] as f64, a[3] as f64);
        for (j, v) in [a[0], a[1], a[2], a[3], a[4], remain].into_iter().enumerate() {
            tot[j] += v;
        }
        let o_json = json!({ "stt": i + 1, "source": name, "initial": a[0], "adjust": a[1], "supplement": a[2], "plan": a[3], "disbursed": a[4], "projects": n, "rate": rate, "remain": remain });
        src_rows.push(objm(&json!({ "stt": i + 1, "source": name, "projects": n, "initial": money_i(a[0], unit), "adjust": money_i(a[1], unit), "supplement": money_i(a[2], unit),
            "plan": money_i(a[3], unit), "disbursed": money_i(a[4], unit), "rate": rate, "remain": money_i(remain, unit) })));
        sources.push(o_json);
    }
    let total = json!({ "initial": tot[0], "adjust": tot[1], "supplement": tot[2], "plan": tot[3], "disbursed": tot[4], "remain": tot[5], "rate": pct1(tot[4] as f64, tot[3] as f64) });
    let detail: Vec<Value> = rows.iter().enumerate().map(|(i, x)| json!({
        "stt": i + 1, "code": x.code, "name": x.name, "source": x.source_name, "initial": x.initial, "adjust": x.adjust, "supplement": x.supplement,
        "plan": x.plan, "disbursed": x.disbursed, "rate": pct1(x.disbursed as f64, x.plan as f64), "late": if x.flag.late { "Chậm giải ngân" } else { "" },
    })).collect();
    if q.get("format").map(String::as_str) == Some("xlsx") {
        svc.audit(u.id, "ipm.report.export", "ipm", None, &format!("Xuất báo cáo giải ngân năm {year} đến tháng {month}")).await;
        let scols = [
            col("STT", "stt", Some("number")), col("Nguồn vốn", "source", None), col("Số dự án", "projects", Some("number")), col("KH giao đầu năm", "initial", Some("number")),
            col("Điều chỉnh", "adjust", Some("number")), col("Bổ sung", "supplement", Some("number")), col("Tổng kế hoạch", "plan", Some("number")),
            col(format!("Giải ngân đến cuối tháng {month}/{year}"), "disbursed", Some("number")), col("Tỷ lệ (%)", "rate", Some("number")), col("Còn lại chưa giải ngân", "remain", Some("number")),
        ];
        let mut srows = src_rows.clone();
        srows.push(objm(&json!({ "stt": "", "source": "Tổng cộng", "projects": "", "initial": money_i(tot[0], unit), "adjust": money_i(tot[1], unit), "supplement": money_i(tot[2], unit),
            "plan": money_i(tot[3], unit), "disbursed": money_i(tot[4], unit), "rate": pct1(tot[4] as f64, tot[3] as f64), "remain": money_i(tot[5], unit) })));
        let dcols = [
            col("STT", "stt", Some("number")), col("Mã dự án", "code", Some("text")), col("Tên dự án", "name", None), col("Nguồn vốn", "source", None),
            col("KH giao đầu năm", "initial", Some("number")), col("Điều chỉnh", "adjust", Some("number")), col("Bổ sung", "supplement", Some("number")),
            col("Tổng kế hoạch", "plan", Some("number")), col("Đã giải ngân", "disbursed", Some("number")), col("Tỷ lệ (%)", "rate", Some("number")), col("Cảnh báo", "late", None),
        ];
        let drows: Vec<Map<String, Value>> = detail.iter().map(|d| {
            let mut m = objm(d);
            for k in ["initial", "adjust", "supplement", "plan", "disbursed"] {
                let v = m[k].clone();
                m.insert(k.into(), money(&v, unit));
            }
            m
        }).collect();
        return Ok(download(&format!("giai-ngan-theo-nguon-{year}-t{month}.xlsx"), &[
            Sheet { name: "Theo nguồn vốn".into(), rows: sheet_rows(&scols, &srows) },
            Sheet { name: "Chi tiết dự án".into(), rows: sheet_rows(&dcols, &drows) },
        ]));
    }
    ok(json!({ "year": year, "month": month, "target": target, "unit": unit, "sources": sources, "total": total, "detail": detail, "generated_at": now_str() }))
}

// ── 3. GIÁM SÁT, ĐÁNH GIÁ ĐẦU TƯ THEO KỲ ──────────────────────────────────────────────────────
pub(super) async fn report_monitoring(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Qs) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem báo cáo giám sát, đánh giá đầu tư")?;
    let unit = unit_of(&q);
    let year = year_q(&q);
    let h1 = q.get("period").map(String::as_str) == Some("H1");
    let period = if h1 { "H1" } else { "Y" };
    let (from, to) = if h1 { (format!("{year}-01-01"), format!("{year}-06-30")) } else { (format!("{year}-01-01"), format!("{year}-12-31")) };
    let period_key = format!("{year}-{period}");
    let (fin, vals) = (IpmService::can_finance(&u), IpmService::can_values(&u));
    let cols: Vec<_> = svc.monitor_columns().await.into_iter().filter(|c| (!c.3 || fin) && (!c.2 || c.3 || vals)).collect();
    let mut w = vec!["deleted_at IS NULL".to_string()];
    let mut ps: Vec<P> = vec![];
    match q.get("status").map(String::as_str) {
        None | Some("open") => w.push("status <> 'cancelled'".into()),
        Some(x) if valid(STATUSES, x) => {
            w.push("status = ?".into());
            ps.push(s(x));
        }
        _ => {}
    }
    let projects = all(&svc.db, &format!("SELECT * FROM ipm_projects WHERE {} ORDER BY code", w.join(" AND ")), &ps).await;
    let dm = svc.decisions_map(&id_list(&projects, "id")).await;
    let cat = svc.cat().await;
    let notes = all(&svc.db, "SELECT * FROM ipm_period_notes WHERE period_key = ?", &[s(&period_key)]).await;
    let pct = |a: i64, b: i64| if b != 0 { json!((a as f64 / b as f64 * 1000.0).round() / 10.0) } else { Value::Null };
    let mut data: Vec<Map<String, Value>> = Vec::new();
    for (i, p) in projects.iter().enumerate() {
        let pid = vi(p, "id");
        let x = svc.decorate_project(p, &u, dm.get(&pid).map(Vec::as_slice).unwrap_or(&[]), &cat).await;
        let n = notes.iter().find(|n| vi(n, "project_id") == pid).cloned().unwrap_or(Value::Null);
        let decision = if vs(&x, "decision_no").is_empty() { String::new() } else { format!("{}, {}", vs(&x, "decision_no"), vn_date(&vs(&x, "decision_date"))) };
        let mut r = Map::new();
        for (k, v) in [
            ("stt", json!(i + 1)), ("id", json!(pid)), ("code", x["code"].clone()), ("name", x["name"].clone()), ("group", x["group_name"].clone()), ("investor", x["investor"].clone()),
            ("location", x["location"].clone()), ("duration", json!(dur(&x))), ("decision", json!(decision)), ("total", money(&x["total"], unit)), ("sources", x["sources_text"].clone()),
            ("progress", x["progress_pct"].clone()), ("phase", x["phase_name"].clone()), ("status", x["status_name"].clone()),
            ("issues", json!(vs(&n, "issues"))), ("proposals", json!(vs(&n, "proposals"))), ("officer", x["officer_name"].clone()),
        ] {
            r.insert(k.into(), v);
        }
        if fin {
            let plan = sum_i(&svc.plans_of(year, Some(pid), None).await, "a");
            let upto = if h1 { to.as_str() } else { "9999-12-31" };
            let disb_period = sum_i(&svc.disb_of(year, Some(pid), None, Some(upto), Some(&from)).await, "a");
            let cum_to = if h1 { to.clone() } else { format!("{year}-12-31") };
            for (k, v) in [
                ("capital_prior", money_i(svc.capital_prior(pid, year).await, unit)), ("capital_year", money_i(plan, unit)), ("disb_period", money_i(disb_period, unit)),
                ("disb_year", money_i(disb_period, unit)), ("disb_rate", pct(disb_period, plan)), ("disb_cum", money_i(svc.disb_cumulative(pid, &cum_to).await, unit)),
            ] {
                r.insert(k.into(), v);
            }
        }
        data.push(r);
    }
    let mut xcols = vec![col("STT", "stt", Some("number"))];
    for c in &cols {
        let label = if c.2 { format!("{} ({})", c.1, unit_label(unit)) } else { c.1.clone() };
        let ty = if c.2 || c.4 { Some("number") } else if c.0 == "code" { Some("text") } else { None };
        xcols.push(col(label, c.0, ty));
    }
    if q.get("format").map(String::as_str) == Some("xlsx") {
        svc.audit(u.id, "ipm.report.export", "ipm", None, &format!("Xuất báo cáo giám sát, đánh giá đầu tư kỳ {} {year}", if h1 { "6 tháng" } else { "năm" })).await;
        return Ok(download(&format!("giam-sat-danh-gia-dau-tu-{}-{year}.xlsx", if h1 { "6-thang" } else { "nam" }), &[Sheet { name: "Giám sát đánh giá".into(), rows: sheet_rows(&xcols, &data) }]));
    }
    ok(json!({ "year": year, "period": period, "period_key": period_key, "from": from, "to": to, "unit": unit, "columns": cols_json(&xcols), "rows": data,
        "can_edit_notes": IpmService::can_manage(&u), "generated_at": now_str() }))
}
/// Ghi khó khăn, vướng mắc và kiến nghị của dự án trong kỳ báo cáo.
pub(super) async fn report_notes(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_manage(&u), "Bạn không có quyền cập nhật nội dung báo cáo")?;
    let d = validate(&b, &[
        ("project_id", T::Int(i64::MIN, i64::MAX), true, "Dự án"), ("period_key", T::Str(10), true, "Kỳ báo cáo"),
        ("issues", T::Str(4000), false, "Khó khăn, vướng mắc"), ("proposals", T::Str(4000), false, "Đề xuất, kiến nghị"),
    ] as &[Field], false)?;
    let key = d.s("period_key").unwrap_or_default();
    let okk = key.is_ascii() && key.len() >= 6 && key[..4].chars().all(|c| c.is_ascii_digit()) && &key[4..5] == "-" && matches!(&key[5..], "H1" | "Y");
    if !okk {
        return Err(bad("Kỳ báo cáo không đúng định dạng"));
    }
    let p = svc.get_project(d.i("project_id").unwrap_or(0)).await.ok_or_else(|| bad("Dự án không tồn tại"))?;
    let opt = |k: &str| d.s(k).filter(|x| !x.is_empty()).map_or(P::N, s);
    crate::recruit::exec(&svc.db, "INSERT INTO ipm_period_notes (project_id, period_key, issues, proposals, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?) \
        ON CONFLICT(project_id, period_key) DO UPDATE SET issues = excluded.issues, proposals = excluded.proposals, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
        &[P::I(vi(&p, "id")), s(&key), opt("issues"), opt("proposals"), P::I(u.id), t()]).await?;
    svc.audit(u.id, "ipm.report.notes", "ipm_project", Some(vi(&p, "id")), &format!("Cập nhật vướng mắc, kiến nghị kỳ {key} (dự án {})", vs(&p, "code"))).await;
    ok(json!({ "ok": true }))
}

// ── CẤU HÌNH ──────────────────────────────────────────────────────────────────────────────────
pub(super) async fn settings_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    need(IpmService::can_view(&u), "Bạn không có quyền xem cấu hình")?;
    let mut catalogs = Vec::new();
    for (k, label, basis, phased) in CATALOGS {
        catalogs.push(json!({ "key": k, "label": label, "basis": basis, "phased": phased, "items": svc.cat_items(k).await, "customized": svc.cat_customized(k).await }));
    }
    let cfg = svc.setting("ipm.report.monitor_columns").await;
    let selected: Vec<&str> = svc.monitor_columns().await.iter().map(|c| c.0).collect();
    ok(json!({
        "catalogs": catalogs, "options": svc.options().await.raw, "options_basis": options_basis(),
        "monitor": { "all": monitor_all_json(), "selected": selected, "labels": cfg.as_ref().map(|c| c["labels"].clone()).filter(|l| l.is_object()).unwrap_or(json!({})) },
        "can_edit": IpmService::can_procure(&u),
    }))
}
fn take(v: &Value, k: &str, max: usize) -> String {
    match v.get(k) {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(x)) => x.trim().chars().take(max).collect(),
        Some(o) => o.to_string().trim().chars().take(max).collect(),
    }
}
pub(super) async fn catalog_put(Extension(svc): Svc, AuthUser(u): AuthUser, Path(key): Path<String>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa danh mục")?;
    let def = CATALOGS.iter().find(|c| c.0 == key).ok_or_else(|| not_found("Không có danh mục này"))?;
    let items = b.get("items").and_then(|x| x.as_array()).filter(|a| !a.is_empty()).ok_or_else(|| bad("Danh mục phải có ít nhất một mục"))?;
    if items.len() > 300 {
        return Err(bad("Danh mục tối đa 300 mục"));
    }
    let mut seen: Vec<String> = Vec::new();
    let mut clean = Vec::new();
    for (i, it) in items.iter().enumerate() {
        let (code, name) = (take(it, "code", 30), take(it, "name", 300));
        if code.is_empty() || name.is_empty() {
            return Err(bad(format!("Dòng {}: cần nhập đủ mã và tên", i + 1)));
        }
        if seen.contains(&code.to_lowercase()) {
            return Err(bad(format!("Mã “{code}” bị trùng")));
        }
        seen.push(code.to_lowercase());
        let mut o = json!({ "code": code, "name": name });
        let note = take(it, "note", 500);
        if !note.is_empty() {
            o["note"] = json!(note);
        }
        if def.3 {
            let ph = it.get("phase").and_then(|x| x.as_str()).filter(|x| valid(PHASES, x)).ok_or_else(|| bad(format!("Dòng {}: giai đoạn không hợp lệ", i + 1)))?;
            o["phase"] = json!(ph);
        }
        clean.push(o);
    }
    svc.set_setting(&format!("ipm.catalog.{key}"), &Value::Array(clean.clone()), u.id).await?;
    svc.audit(u.id, "ipm.settings.catalog", "ipm", None, &format!("Cập nhật danh mục “{}” ({} mục)", def.1, clean.len())).await;
    ok(json!({ "ok": true, "items": clean }))
}
pub(super) async fn catalog_delete(Extension(svc): Svc, AuthUser(u): AuthUser, Path(key): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa danh mục")?;
    let def = CATALOGS.iter().find(|c| c.0 == key).ok_or_else(|| not_found("Không có danh mục này"))?;
    svc.set_setting(&format!("ipm.catalog.{key}"), &Value::Null, u.id).await?;
    svc.audit(u.id, "ipm.settings.catalog_reset", "ipm", None, &format!("Khôi phục mặc định danh mục “{}”", def.1)).await;
    ok(json!({ "ok": true }))
}
fn as_num(v: &Value) -> Option<f64> {
    if v.is_null() { Some(0.0) } else { num_of(v) }
}
pub(super) async fn options_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa tham số")?;
    let mut out = svc.options().await.raw;
    if let Some(v) = b.get("guarantee_remind_days") {
        let mut arr: Vec<i64> = v.as_array().map(|a| a.iter().filter_map(as_num).filter(|n| n.fract() == 0.0 && (1.0..=365.0).contains(n)).map(|n| n as i64).collect()).unwrap_or_default();
        if arr.is_empty() || arr.len() > 5 {
            return Err(bad("Số ngày nhắc bảo lãnh: từ 1 đến 5 mốc, mỗi mốc 1–365 ngày"));
        }
        arr.sort_by(|a, b| b.cmp(a));
        arr.dedup();
        out["guarantee_remind_days"] = json!(arr);
    }
    if let Some(v) = b.get("disburse_targets") {
        let arr: Vec<Option<f64>> = v.as_array().map(|a| a.iter().map(as_num).collect()).unwrap_or_default();
        if arr.len() != 12 || arr.iter().any(|n| n.is_none_or(|x| !(0.0..=100.0).contains(&x))) {
            return Err(bad("Chỉ tiêu giải ngân: đủ 12 tháng, mỗi tháng 0–100%"));
        }
        let arr: Vec<f64> = arr.into_iter().flatten().collect();
        for i in 1..12 {
            if arr[i] < arr[i - 1] {
                return Err(bad(format!("Chỉ tiêu lũy kế tháng {} không được thấp hơn tháng {}", i + 1, i)));
            }
        }
        out["disburse_targets"] = json!(arr.iter().map(|x| if x.fract() == 0.0 { json!(*x as i64) } else { json!(x) }).collect::<Vec<_>>());
    }
    if let Some(v) = b.get("disburse_tolerance") {
        let n = as_num(v).filter(|n| (0.0..=50.0).contains(n)).ok_or_else(|| bad("Biên độ cảnh báo: 0–50 điểm %"))?;
        out["disburse_tolerance"] = if n.fract() == 0.0 { json!(n as i64) } else { json!(n) };
    }
    if let Some(v) = b.get("milestone_remind_days") {
        let n = as_num(v).filter(|n| n.fract() == 0.0 && (0.0..=60.0).contains(n)).ok_or_else(|| bad("Số ngày nhắc mốc tiến độ: 0–60"))?;
        out["milestone_remind_days"] = json!(n as i64);
    }
    svc.set_setting("ipm.options", &out, u.id).await?;
    svc.audit(u.id, "ipm.settings.options", "ipm", None, "Cập nhật tham số module Dự án đầu tư").await;
    ok(json!({ "ok": true, "options": out }))
}
pub(super) async fn monitor_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    guard_csrf(&h)?;
    need(IpmService::can_procure(&u), "Bạn không có quyền sửa mẫu báo cáo")?;
    let is_valid = |k: &str| MONITOR_COLUMNS.iter().any(|c| c.0 == k);
    let mut keys: Vec<String> = Vec::new();
    for k in b.get("keys").and_then(|x| x.as_array()).map(|a| a.iter().map(|x| x.as_str().map(String::from).unwrap_or_else(|| x.to_string())).collect::<Vec<_>>()).unwrap_or_default() {
        if is_valid(&k) && !keys.contains(&k) {
            keys.push(k);
        }
    }
    if keys.is_empty() {
        return Err(bad("Chọn ít nhất một cột"));
    }
    let mut labels = Map::new();
    if let Some(o) = b.get("labels").and_then(|x| x.as_object()) {
        for (k, v) in o {
            let l: String = v.as_str().unwrap_or("").trim().chars().take(200).collect();
            if is_valid(k) && !l.is_empty() {
                labels.insert(k.clone(), json!(l));
            }
        }
    }
    svc.set_setting("ipm.report.monitor_columns", &json!({ "keys": keys, "labels": labels }), u.id).await?;
    svc.audit(u.id, "ipm.settings.monitor", "ipm", None, &format!("Cập nhật mẫu báo cáo giám sát, đánh giá đầu tư ({} cột)", keys.len())).await;
    ok(json!({ "ok": true }))
}
