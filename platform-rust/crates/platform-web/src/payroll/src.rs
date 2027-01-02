//! Nguồn dữ liệu hệ thống cho cột/hằng số bảng lương + cập nhật dữ liệu nguồn của kỳ (khớp `sources.js`).
//! Module nguồn chưa có bảng/hàm thì KHÔNG lỗi: cột để trống (giữ giá trị nhập tay nếu có) và có cảnh báo.
//! Không ghi số liệu lương vào cảnh báo (chỉ tên người, tên trường thiếu).

use super::cfg;
use super::formula as F;
use super::svc::*;
use super::{bad, R};
use crate::meetings::now_str;
use crate::tables_svc::{all, one, run, vi, vs, P};
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};

const TNVK_CANDIDATES: [&str; 11] = [
    "seniority_over_frame_pct", "over_frame_pct", "over_frame_seniority", "tnvk_pct", "tnvk_percent", "tnvk", "vuot_khung_pct", "tham_nien_vuot_khung", "beyond_frame_pct", "extra_seniority_pct", "seniority_pct",
];
fn tnvk_re(n: &str) -> bool {
    n.contains("vuot_khung") || n.contains("vuotkhung") || n.contains("tnvk") || n.contains("over_frame") || n.contains("overframe") || n.contains("beyond_frame") || n.contains("beyondframe")
}
fn allow_re(n: &str) -> bool {
    n.contains("allowance") || n.contains("phu_cap") || n.contains("phucap") || n.starts_with("pc_") || n.ends_with("_coef") || n.contains("he_so") || n.contains("heso")
}
fn src(c: &F::Col) -> String {
    c.source.clone().unwrap_or_default()
}
fn num(v: Option<&Value>) -> Option<f64> {
    match v {
        Some(Value::Number(n)) => n.as_f64().filter(|x| x.is_finite()),
        Some(Value::String(s)) if !s.is_empty() => s.trim().parse().ok().filter(|x: &f64| x.is_finite()),
        _ => None,
    }
}
fn tnvk_column(cols: &[(String, String)]) -> Option<String> {
    let names: HashSet<&str> = cols.iter().map(|c| c.0.as_str()).collect();
    if let Some(c) = TNVK_CANDIDATES.iter().find(|k| names.contains(*k)) {
        return Some((*c).to_string());
    }
    cols.iter().find(|c| tnvk_re(&c.0)).map(|c| c.0.clone())
}

pub async fn catalog(db: &SqlitePool) -> Value {
    let cols = table_cols(db, "hrm_profiles").await;
    let names: HashSet<&str> = cols.iter().map(|c| c.0.as_str()).collect();
    let mut hrm: Vec<Value> = vec![];
    hrm.push(json!({ "key": "hrm.salary_coef", "label": "Hệ số lương", "kind": "coef", "available": names.contains("salary_coef") }));
    hrm.push(json!({ "key": "hrm.position_allowance", "label": "Hệ số phụ cấp chức vụ", "kind": "coef", "available": names.contains("position_allowance") }));
    let tn = tnvk_column(&cols);
    hrm.push(json!({ "key": "hrm.tnvk", "label": "Phần trăm thâm niên vượt khung (%)", "kind": "number", "available": tn.is_some(),
        "note": match &tn { Some(t) => format!("Trường hồ sơ: {t}"), None => "Hồ sơ nhân sự chưa có trường này; cột để nhập tay cho đến khi được bổ sung".to_string() } }));
    hrm.push(json!({ "key": "hrm.salary_step", "label": "Bậc lương", "kind": "number", "available": names.contains("salary_step") }));
    // Chính sách thuế TNCN riêng từng nhân sự (dòng 615). Khai tường minh để có nhãn tiếng Việt
    // đúng nghĩa, vì phần quét tự động chỉ nhận cột phụ cấp / hệ số.
    hrm.push(json!({ "key": "hrm.tax_policy", "label": "Chính sách thuế TNCN của người này (0 biểu lũy tiến, 1 khoán theo tỷ lệ, 2 không khấu trừ)",
        "kind": "number", "available": names.contains("tax_policy") }));
    hrm.push(json!({ "key": "hrm.tax_rate", "label": "Tỷ lệ khấu trừ thuế khoán riêng của người này (%)", "kind": "number",
        "available": names.contains("tax_rate"), "note": "Bỏ trống thì bảng lương lấy tỷ lệ khoán mặc định" }));
    let mut skip: HashSet<String> = ["salary_coef", "position_allowance", "salary_step", "tax_policy", "tax_rate"].iter().map(|s| s.to_string()).collect();
    if let Some(t) = &tn {
        skip.insert(t.clone());
    }
    for (n, ty) in &cols {
        if skip.contains(n) || !["REAL", "INT", "NUM", "DOUBLE", "FLOAT"].iter().any(|k| ty.contains(k)) {
            continue;
        }
        if !allow_re(n) || n.contains("months") || n.contains("step") || n.contains("date") {
            continue;
        }
        hrm.push(json!({ "key": format!("hrm.{n}"), "label": n, "kind": "number", "available": true }));
    }
    let dep_ok = table_exists(db, "hrm_dependents").await;
    hrm.push(json!({ "key": "hrm.dependents", "label": "Số người phụ thuộc đang được giảm trừ trong kỳ", "kind": "number", "available": dep_ok,
        "note": if dep_ok { Value::Null } else { json!("Chưa có bảng người phụ thuộc trong Hồ sơ nhân sự") } }));
    if cols.is_empty() {
        for h in hrm.iter_mut() {
            if h["key"] != "hrm.dependents" {
                h["available"] = json!(false);
            }
        }
    }
    let att: Vec<Value> = ATT_FIELDS.iter().map(|(k, l)| json!({ "key": k, "label": l, "kind": "number", "available": true, "note": "Chỉ lấy khi bảng công tháng đã duyệt" })).collect();
    let cfg_items: Vec<Value> = cfg::ITEMS.iter().map(|it| json!({ "key": format!("cfg.{}", it.key), "label": it.name, "kind": if it.kind == "money" { "money" } else { "number" }, "available": true })).collect();
    json!([
        { "key": "hrm", "label": "Hồ sơ nhân sự", "items": hrm },
        { "key": "att", "label": "Chấm công", "items": att },
        { "key": "adv", "label": "Ứng lương", "items": [{ "key": "adv.total", "label": "Tổng tiền ứng lương đã duyệt cần trừ trong kỳ", "kind": "money", "available": true }] },
        { "key": "cfg", "label": "Tham số cấu hình (lương cơ sở, giảm trừ, bảo hiểm)", "items": cfg_items },
        { "key": "sum", "label": "Kỳ tổng hợp", "items": [
            { "key": "sum:", "label": "Cộng một cột của các kỳ nguồn (nhập mã cột)", "kind": "money", "available": true, "pattern": true },
            { "key": "src.months", "label": "Số kỳ nguồn có tên người này", "kind": "number", "available": true },
        ] },
    ])
}

pub async fn label_of(db: &SqlitePool, source: &str) -> String {
    if source.is_empty() {
        return String::new();
    }
    if let Some(r) = source.strip_prefix("sum:") {
        return format!("Cộng cột {r} của các kỳ nguồn");
    }
    for g in catalog(db).await.as_array().cloned().unwrap_or_default() {
        if let Some(it) = g["items"].as_array().and_then(|a| a.iter().find(|x| x["key"] == source)) {
            return format!("{}: {}", vs(&g, "label"), vs(it, "label"));
        }
    }
    if let Some(r) = source.strip_prefix("hrm.") {
        return format!("Hồ sơ nhân sự: trường {r}");
    }
    source.to_string()
}

pub struct Collected {
    pub values: HashMap<i64, Map<String, Value>>,
    pub row_warn: HashMap<i64, Map<String, Value>>,
    pub whole_missing: HashSet<String>,
    pub warnings: Vec<String>,
    pub constants: HashMap<String, f64>,
    pub tax: Option<Value>,
    pub cfg_date: String,
    pub used: Value,
    pub adv_claim: Option<Vec<i64>>,
}

fn last_day(y: i64, m: i64) -> i64 {
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    match m {
        2 => if leap { 29 } else { 28 },
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}
fn dedupe(v: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    v.into_iter().filter(|x| seen.insert(x.clone())).collect()
}
fn ph(n: usize) -> String {
    vec!["?"; n].join(",")
}

pub async fn collect(db: &SqlitePool, p: &Value, def: &Def, rows: &[Value]) -> Collected {
    let (year, month) = (vi(p, "year"), vi(p, "month"));
    let ym = format!("{year}-{}", pad2(month));
    let start = format!("{ym}-01");
    let end = format!("{ym}-{}", pad2(last_day(year, month)));
    let mut uids: Vec<i64> = vec![];
    for r in rows {
        let u = vi(r, "user_id");
        if !uids.contains(&u) {
            uids.push(u);
        }
    }
    let mut warnings: Vec<String> = vec![];
    let mut values: HashMap<i64, Map<String, Value>> = uids.iter().map(|u| (*u, Map::new())).collect();
    let mut row_warn: HashMap<i64, Map<String, Value>> = uids.iter().map(|u| (*u, Map::new())).collect();
    let mut whole_missing: HashSet<String> = HashSet::new();
    let mut used = json!({ "hrm": false, "att": false, "adv": false, "cfg": false, "sum": false });
    let res = cfg::resolve(db, &start).await;
    let sys_cols: Vec<&F::Col> = def.columns.iter().filter(|c| c.source.is_some()).collect();

    // Hằng số liên kết cấu hình
    let mut constants = HashMap::new();
    for c in &def.constants {
        let Some(k) = c.source.as_deref().and_then(|s| s.strip_prefix("cfg.")) else { continue };
        used["cfg"] = json!(true);
        match res.value(k) {
            None => warnings.push(format!("Tham số \"{}\" chưa có mức áp dụng cho tháng {}/{}; giữ giá trị cũ", c.name, pad2(month), year)),
            Some(v) => {
                constants.insert(c.code.clone(), v);
            }
        }
    }

    // ---- Hồ sơ nhân sự
    let hrm_cols: Vec<&&F::Col> = sys_cols.iter().filter(|c| src(c).starts_with("hrm.") && src(c) != "hrm.dependents").collect();
    if !hrm_cols.is_empty() {
        used["hrm"] = json!(true);
        let cols = table_cols(db, "hrm_profiles").await;
        let names: HashSet<&str> = cols.iter().map(|c| c.0.as_str()).collect();
        if cols.is_empty() {
            warnings.push("Chưa có dữ liệu Hồ sơ nhân sự (bảng hồ sơ chưa tồn tại); các cột lấy từ hồ sơ để nhập tay".into());
            hrm_cols.iter().for_each(|c| {
                whole_missing.insert(c.code.clone());
            });
        } else {
            let tn = tnvk_column(&cols);
            let mut map: Vec<(String, String)> = vec![];
            for c in &hrm_cols {
                let s = src(c);
                let field = if s == "hrm.tnvk" { tn.clone() } else { Some(s[4..].to_string()) };
                match field {
                    Some(f) if names.contains(f.as_str()) => map.push((c.code.clone(), f)),
                    _ => {
                        warnings.push(format!("Hồ sơ nhân sự chưa có trường cho cột \"{}\"; cột này để nhập tay", c.name));
                        whole_missing.insert(c.code.clone());
                    }
                }
            }
            let mut fields: Vec<String> = vec![];
            for (_, f) in &map {
                if !fields.contains(f) {
                    fields.push(f.clone());
                }
            }
            if !fields.is_empty() && !uids.is_empty() {
                let mut prof: HashMap<i64, Value> = HashMap::new();
                for chunk in uids.chunks(400) {
                    // Tên cột lấy từ PRAGMA (không từ người dùng); giá trị dùng tham số ?
                    let sql = format!("SELECT user_id, {} FROM hrm_profiles WHERE user_id IN ({})", fields.iter().map(|f| format!("\"{f}\"")).collect::<Vec<_>>().join(", "), ph(chunk.len()));
                    for r in all(db, &sql, &chunk.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await {
                        prof.insert(vi(&r, "user_id"), r);
                    }
                }
                for uid in &uids {
                    let pr = prof.get(uid);
                    for (code, field) in &map {
                        let v = pr.and_then(|r| num(r.get(field.as_str())));
                        if let Some(v) = v {
                            values.get_mut(uid).unwrap().insert(code.clone(), F::num_json(v));
                            continue;
                        }
                        if field == "salary_coef" {
                            values.get_mut(uid).unwrap().insert(code.clone(), Value::Null);
                            row_warn.get_mut(uid).unwrap().insert(code.clone(), json!(if pr.is_some() { "Hồ sơ chưa có hệ số lương" } else { "Chưa có hồ sơ nhân sự" }));
                        } else if pr.is_some() {
                            values.get_mut(uid).unwrap().insert(code.clone(), json!(0));
                        }
                    }
                }
            }
        }
    }

    // ---- Người phụ thuộc
    let dep_cols: Vec<&&F::Col> = sys_cols.iter().filter(|c| src(c) == "hrm.dependents").collect();
    if !dep_cols.is_empty() {
        used["hrm"] = json!(true);
        let cols: HashSet<String> = table_cols(db, "hrm_dependents").await.into_iter().map(|c| c.0).collect();
        if cols.is_empty() || !cols.contains("user_id") {
            warnings.push("Hồ sơ nhân sự chưa có danh sách người phụ thuộc; cột số người phụ thuộc để nhập tay".into());
            dep_cols.iter().for_each(|c| {
                whole_missing.insert(c.code.clone());
            });
        } else {
            let mut wh = vec!["user_id IN (__IDS__)".to_string()];
            let mut ps: Vec<P> = vec![];
            if cols.contains("deleted_at") {
                wh.push("deleted_at IS NULL".into());
            }
            if cols.contains("is_tax_dependent") {
                wh.push("COALESCE(is_tax_dependent, 0) = 1".into());
            }
            if cols.contains("from_date") {
                wh.push("(from_date IS NULL OR from_date = '' OR from_date <= ?)".into());
                ps.push(P::S(end.clone()));
            }
            if cols.contains("to_date") {
                wh.push("(to_date IS NULL OR to_date = '' OR to_date >= ?)".into());
                ps.push(P::S(start.clone()));
            }
            let mut counts: HashMap<i64, i64> = HashMap::new();
            for chunk in uids.chunks(400) {
                let sql = format!("SELECT user_id, COUNT(*) AS n FROM hrm_dependents WHERE {} GROUP BY user_id", wh.join(" AND ").replace("__IDS__", &ph(chunk.len())));
                let mut params: Vec<P> = chunk.iter().map(|x| P::I(*x)).collect();
                params.extend(ps.clone());
                for r in all(db, &sql, &params).await {
                    counts.insert(vi(&r, "user_id"), vi(&r, "n"));
                }
            }
            for uid in &uids {
                for c in &dep_cols {
                    values.get_mut(uid).unwrap().insert(c.code.clone(), json!(counts.get(uid).copied().unwrap_or(0)));
                }
            }
        }
    }

    // ---- Chấm công (chỉ bảng công tháng đã duyệt)
    let att_cols: Vec<&&F::Col> = sys_cols.iter().filter(|c| src(c).starts_with("att.")).collect();
    if !att_cols.is_empty() {
        used["att"] = json!(true);
        let sum = crate::attendance::svc::Svc::new(db.clone()).month_summary(Some(&ym)).await;
        let status = vs(&sum, "status");
        let mut give_up = |msg: String, wm: &mut HashSet<String>| {
            warnings.push(msg);
            att_cols.iter().for_each(|c| {
                wm.insert(c.code.clone());
            });
        };
        if status != "approved" {
            let tail = if status.is_empty() { String::new() } else { format!(" (trạng thái: {})", status.chars().take(30).collect::<String>()) };
            give_up(format!("Bảng chấm công tháng {}/{} chưa được duyệt{}; chưa lấy dữ liệu chấm công", pad2(month), year, tail), &mut whole_missing);
        } else if !sum["rows"].is_array() {
            give_up(format!("Dữ liệu chấm công tháng {}/{} không đúng định dạng", pad2(month), year), &mut whole_missing);
        } else {
            let by_user: HashMap<i64, &Value> = sum["rows"].as_array().unwrap().iter().map(|r| (r["user_id"].as_i64().unwrap_or(0), r)).collect();
            for uid in &uids {
                let r = by_user.get(uid);
                for c in &att_cols {
                    match r {
                        None => {
                            values.get_mut(uid).unwrap().insert(c.code.clone(), Value::Null);
                            row_warn.get_mut(uid).unwrap().insert(c.code.clone(), json!("Không có trong bảng chấm công tháng"));
                        }
                        Some(r) => {
                            let v = att_value(&src(c), r).unwrap_or(0.0);
                            values.get_mut(uid).unwrap().insert(c.code.clone(), F::num_json(v));
                        }
                    }
                }
            }
        }
    }

    // ---- Ứng lương
    let adv_cols: Vec<&&F::Col> = sys_cols.iter().filter(|c| src(c) == "adv.total").collect();
    let mut adv_claim: Option<Vec<i64>> = None;
    if !adv_cols.is_empty() {
        used["adv"] = json!(true);
        let eligible: Vec<Value> = all(
            db,
            "SELECT a.id, a.user_id, a.amount FROM pr_advances a WHERE a.deleted_at IS NULL AND a.status = 'approved' AND (a.deduct_ym IS NULL OR a.deduct_ym <= ?) \
             AND (a.deducted_period_id IS NULL OR a.deducted_period_id = ? OR NOT EXISTS (SELECT 1 FROM pr_periods x WHERE x.id = a.deducted_period_id AND x.deleted_at IS NULL))",
            &[P::S(ym.clone()), P::I(vi(p, "id"))],
        )
        .await
        .into_iter()
        .filter(|a| values.contains_key(&vi(a, "user_id")))
        .collect();
        let mut totals: HashMap<i64, f64> = HashMap::new();
        for a in &eligible {
            *totals.entry(vi(a, "user_id")).or_insert(0.0) += a["amount"].as_f64().unwrap_or(0.0);
        }
        for uid in &uids {
            for c in &adv_cols {
                values.get_mut(uid).unwrap().insert(c.code.clone(), F::num_json(totals.get(uid).copied().unwrap_or(0.0)));
            }
        }
        adv_claim = Some(eligible.iter().map(|a| vi(a, "id")).collect());
    }

    // ---- Tham số cấu hình dùng làm cột
    for c in sys_cols.iter().filter(|x| src(x).starts_with("cfg.")) {
        used["cfg"] = json!(true);
        match res.value(&src(c)[4..]) {
            None => {
                warnings.push(format!("Tham số cho cột \"{}\" chưa có mức áp dụng", c.name));
                whole_missing.insert(c.code.clone());
            }
            Some(v) => {
                for uid in &uids {
                    values.get_mut(uid).unwrap().insert(c.code.clone(), F::num_json(v));
                }
            }
        }
    }

    // ---- Kỳ tổng hợp
    let sum_cols: Vec<&&F::Col> = sys_cols.iter().filter(|c| src(c).starts_with("sum:") || src(c) == "src.months").collect();
    if !sum_cols.is_empty() {
        used["sum"] = json!(true);
        let ids = source_ids(p);
        if ids.is_empty() {
            warnings.push("Kỳ tổng hợp chưa chọn kỳ nguồn".into());
            sum_cols.iter().for_each(|c| {
                whole_missing.insert(c.code.clone());
            });
        }
        let mut acc: HashMap<i64, (i64, HashMap<String, f64>)> = uids.iter().map(|u| (*u, (0, HashMap::new()))).collect();
        for sid in &ids {
            let Some(sp) = one(db, "SELECT * FROM pr_periods WHERE id = ? AND deleted_at IS NULL", &[P::I(*sid)]).await else {
                warnings.push(format!("Kỳ nguồn #{sid} không còn tồn tại"));
                continue;
            };
            if !["approved", "sent"].contains(&vs(&sp, "status").as_str()) {
                warnings.push(format!("Kỳ nguồn \"{}\" chưa được duyệt nên không được cộng", vs(&sp, "name")));
                continue;
            }
            let sdef = def_of(&sp);
            for c in sum_cols.iter().filter(|x| src(x).starts_with("sum:")) {
                let code = &src(c)[4..];
                if sdef.col(code).is_none() {
                    warnings.push(format!("Kỳ nguồn \"{}\" không có cột {}", vs(&sp, "name"), code));
                }
            }
            for r in all(db, "SELECT user_id, data, calc FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(vi(&sp, "id"))]).await {
                let Some(a) = acc.get_mut(&vi(&r, "user_id")) else { continue };
                a.0 += 1;
                let (data, calc) = (parse_obj(r["data"].as_str()), parse_obj(r["calc"].as_str()));
                for c in sum_cols.iter().filter(|x| src(x).starts_with("sum:")) {
                    let code = src(c)[4..].to_string();
                    let Some(sc) = sdef.col(&code) else { continue };
                    let v = num(if sc.formula.is_some() { calc.get(&code) } else { data.get(&code) });
                    if let Some(v) = v {
                        let cur = a.1.get(&code).copied().unwrap_or(0.0);
                        a.1.insert(code, F::clean(cur + v));
                    }
                }
            }
        }
        if !ids.is_empty() {
            for uid in &uids {
                let a = &acc[uid];
                for c in &sum_cols {
                    let s = src(c);
                    let v = if s == "src.months" { a.0 as f64 } else { a.1.get(&s[4..]).copied().unwrap_or(0.0) };
                    values.get_mut(uid).unwrap().insert(c.code.clone(), F::num_json(v));
                    if a.0 == 0 {
                        row_warn.get_mut(uid).unwrap().insert(c.code.clone(), json!("Không có trong kỳ nguồn nào"));
                    }
                }
            }
        }
    }
    Collected { values, row_warn, whole_missing, warnings: dedupe(warnings), constants, tax: res.tax, cfg_date: start, used, adv_claim }
}

pub struct SyncResult {
    pub rows: usize,
    pub missing_rows: usize,
    pub warnings: Vec<String>,
}
impl SyncResult {
    pub fn to_json(&self) -> Value {
        json!({ "rows": self.rows, "missing_rows": self.missing_rows, "warnings": self.warnings })
    }
}

/// CẬP NHẬT DỮ LIỆU NGUỒN cho kỳ (chỉ khi nháp): hằng số liên kết cấu hình, biểu thuế, cột hệ thống; tính lại toàn bộ.
pub async fn sync_period(db: &SqlitePool, p: &Value, actor: &platform_core::User, actor_name: &str) -> R<SyncResult> {
    let mut def = def_of(p);
    let pid = vi(p, "id");
    let rows = all(db, "SELECT id, user_id, full_name, data FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(pid)]).await;
    let r = collect(db, p, &def, &rows).await;
    for c in def.constants.iter_mut() {
        if let Some(v) = r.constants.get(&c.code) {
            c.value = *v;
        }
    }
    if r.tax.is_some() {
        def.tax = r.tax.clone();
    }
    def.cfg_date = Some(r.cfg_date.clone());
    let compiled = compile_def(&def);
    if !compiled.ok {
        return Err(bad(compiled.errors[0].message.clone()));
    }
    let tax = def.tax_brackets();
    let t = now_str();
    let cur = one(db, "SELECT status FROM pr_periods WHERE id = ? AND deleted_at IS NULL", &[P::I(pid)]).await;
    if cur.map_or(true, |c| vs(&c, "status") != "draft") {
        return Err(bad("Kỳ lương không còn ở trạng thái nháp"));
    }
    let mut missing_rows = 0;
    for row in &rows {
        let mut data = parse_obj(row["data"].as_str());
        let uid = vi(row, "user_id");
        let empty_map = Map::new();
        let vals = r.values.get(&uid).unwrap_or(&empty_map);
        let rw = r.row_warn.get(&uid).unwrap_or(&empty_map);
        let mut warnings = Map::new();
        for c in def.columns.iter().filter(|c| c.source.is_some()) {
            if let Some(v) = vals.get(&c.code).filter(|v| !v.is_null()) {
                data.insert(c.code.clone(), v.clone());
            }
            let empty = match data.get(&c.code) {
                None | Some(Value::Null) => true,
                Some(Value::String(s)) => s.is_empty(),
                _ => false,
            };
            if empty {
                if let Some(w) = rw.get(&c.code) {
                    warnings.insert(c.code.clone(), w.clone());
                } else if !r.whole_missing.contains(&c.code) && vals.contains_key(&c.code) {
                    warnings.insert(c.code.clone(), json!(format!("Thiếu dữ liệu: {}", c.name)));
                }
            }
        }
        if !warnings.is_empty() {
            missing_rows += 1;
        }
        let (calc, errors) = F::compute_row(&compiled, &data, tax.as_deref());
        run(
            db,
            "UPDATE pr_rows SET data = ?, calc = ?, errors = ?, warnings = ?, updated_at = ? WHERE id = ?",
            &[
                P::S(Value::Object(data).to_string()), P::S(Value::Object(calc).to_string()),
                if errors.is_empty() { P::N } else { P::S(Value::Object(errors).to_string()) },
                if warnings.is_empty() { P::N } else { P::S(Value::Object(warnings).to_string()) }, P::S(t.clone()), P::I(vi(row, "id")),
            ],
        )
        .await?;
    }
    // Gắn các khoản ứng lương vào kỳ này để không trừ hai lần
    if let Some(claim) = &r.adv_claim {
        run(db, "UPDATE pr_advances SET deducted_period_id = NULL WHERE deducted_period_id = ?", &[P::I(pid)]).await?;
        for id in claim {
            run(db, "UPDATE pr_advances SET deducted_period_id = ? WHERE id = ?", &[P::I(pid), P::I(*id)]).await?;
        }
    }
    let sync = json!({ "at": t, "by": actor.id, "by_name": actor_name, "warnings": r.warnings, "missing_rows": missing_rows, "used": r.used });
    run(db, "UPDATE pr_periods SET def_json = ?, sync_json = ?, updated_at = ? WHERE id = ?", &[P::S(def.to_json().to_string()), P::S(sync.to_string()), P::S(t), P::I(pid)]).await?;
    Ok(SyncResult { rows: rows.len(), missing_rows, warnings: r.warnings })
}

// ── Chiều NGƯỢC: từ bảng lương đẩy về hồ sơ nhân sự (dòng 527) ─────────────────────────────────
//
// Trước đây liên kết chỉ một chiều: hồ sơ → bảng lương. Khi quyết định nâng lương đã áp vào bảng
// lương mà chưa ai sửa hồ sơ, hai nơi lệch nhau âm thầm và kỳ sau lại lấy về số cũ.
//
// Chiều ngược này KHÔNG ghi thẳng vào hồ sơ. Nó dựng **đề xuất cập nhật hồ sơ**
// (`hrm_change_requests`, `source = 'payroll'`) để bên nhân sự duyệt bằng đúng màn hình sẵn có —
// người làm lương không vượt quyền sửa hồ sơ, và mọi thay đổi vẫn có người chịu trách nhiệm.

/// Một chỗ lệch giữa ô trong bảng lương và trường trong hồ sơ nhân sự.
pub struct Lech {
    pub user_id: i64,
    pub full_name: String,
    pub code: String,
    pub col_name: String,
    pub field: String,
    pub cu: Value,
    pub moi: Value,
}

impl Lech {
    pub fn to_json(&self) -> Value {
        json!({
            "user_id": self.user_id, "full_name": self.full_name, "code": self.code,
            "col_name": self.col_name, "field": self.field, "hrm": self.cu, "payroll": self.moi,
        })
    }
}

/// So cùng một con số ở hai nơi: hồ sơ lưu kiểu số hoặc chuỗi tùy trường, nên so theo GIÁ TRỊ SỐ
/// khi cả hai đọc ra được số, còn lại mới so chuỗi. Không thì 2.34 và "2.34" bị coi là lệch.
fn bang_nhau(a: &Value, b: &Value) -> bool {
    let so = |v: &Value| -> Option<f64> {
        match v {
            Value::Number(n) => n.as_f64(),
            Value::String(s) => s.trim().replace(',', ".").parse::<f64>().ok(),
            _ => None,
        }
    };
    match (so(a), so(b)) {
        (Some(x), Some(y)) => (x - y).abs() < 1e-9,
        _ => {
            let chuoi = |v: &Value| match v {
                Value::Null => String::new(),
                Value::String(s) => s.trim().to_string(),
                v => v.to_string(),
            };
            chuoi(a) == chuoi(b)
        }
    }
}

/// Dò các chỗ lệch giữa một kỳ lương và hồ sơ nhân sự.
///
/// Chỉ xét cột lấy nguồn `hrm.*` (trừ `hrm.dependents` — người phụ thuộc là bảng riêng, có luồng
/// duyệt riêng của nhân sự), và chỉ xét trường mà hồ sơ THẬT SỰ có cột.
pub async fn do_lech(db: &SqlitePool, p: &Value) -> R<Vec<Lech>> {
    let def = def_of(p);
    let pid = vi(p, "id");
    let cols = table_cols(db, "hrm_profiles").await;
    if cols.is_empty() {
        return Ok(vec![]);
    }
    let names: HashSet<&str> = cols.iter().map(|c| c.0.as_str()).collect();
    let tn = tnvk_column(&cols);
    // (mã cột, tên cột, trường hồ sơ)
    let mut map: Vec<(String, String, String)> = vec![];
    for c in def.columns.iter() {
        let s = src(c);
        if !s.starts_with("hrm.") || s == "hrm.dependents" {
            continue;
        }
        let field = if s == "hrm.tnvk" { tn.clone() } else { Some(s[4..].to_string()) };
        if let Some(f) = field.filter(|f| names.contains(f.as_str())) {
            map.push((c.code.clone(), c.name.clone(), f));
        }
    }
    if map.is_empty() {
        return Ok(vec![]);
    }
    let mut fields: Vec<String> = vec![];
    for (_, _, f) in &map {
        if !fields.contains(f) {
            fields.push(f.clone());
        }
    }
    let rows = all(db, "SELECT id, user_id, full_name, data FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL ORDER BY id", &[P::I(pid)]).await;
    let mut out = vec![];
    for row in &rows {
        let uid = vi(row, "user_id");
        if uid <= 0 {
            continue;
        }
        let data = parse_obj(row["data"].as_str());
        let sql = format!(
            "SELECT {} FROM hrm_profiles WHERE user_id = ?",
            fields.iter().map(|f| format!("\"{f}\"")).collect::<Vec<_>>().join(", ")
        );
        let Some(hs) = one(db, &sql, &[P::I(uid)]).await else { continue };
        for (code, col_name, field) in &map {
            // Ô chưa nhập thì không coi là "bảng lương sửa", tránh xóa trắng hồ sơ.
            let moi = match data.get(code) {
                None | Some(Value::Null) => continue,
                Some(Value::String(s)) if s.trim().is_empty() => continue,
                Some(v) => v.clone(),
            };
            let cu = hs.get(field).cloned().unwrap_or(Value::Null);
            if bang_nhau(&cu, &moi) {
                continue;
            }
            out.push(Lech {
                user_id: uid,
                full_name: vs(row, "full_name"),
                code: code.clone(),
                col_name: col_name.clone(),
                field: field.clone(),
                cu,
                moi,
            });
        }
    }
    Ok(out)
}
