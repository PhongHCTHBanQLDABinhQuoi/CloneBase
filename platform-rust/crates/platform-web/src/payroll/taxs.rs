//! Quyết toán thuế TNCN năm (bảng hỗ trợ) và "Thu nhập năm của tôi" (khớp `tax.js`).
//! Số liệu lấy từ các kỳ lương trong năm đã duyệt/đã gửi phiếu theo VAI TRÒ cột. ĐÂY CHỈ LÀ BẢNG HỖ TRỢ.

use super::cfg;
use super::formula as F;
use super::svc::*;
use super::R;
use crate::meetings::now_str;
use crate::tables_svc::{all, one, run, unaccent, vi, vs, P};
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{BTreeMap, BTreeSet, HashMap};

fn r0(x: f64) -> f64 {
    if x.is_finite() { (x + 0.5).floor() } else { 0.0 }
}
fn add(a: f64, b: Option<f64>) -> f64 {
    F::clean(a + b.unwrap_or(0.0))
}
fn last_day(y: i64, m: i64) -> i64 {
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    match m {
        2 => if leap { 29 } else { 28 },
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

pub async fn year_periods(db: &SqlitePool, year: i64, only_sent: bool) -> Vec<Value> {
    let st = if only_sent { "'sent'" } else { "'approved','sent'" };
    all(db, &format!("SELECT * FROM pr_periods WHERE deleted_at IS NULL AND year = ? AND status IN ({st}) ORDER BY month, id"), &[P::I(year)]).await
}

/// Số tháng-người phụ thuộc trong năm theo bảng hrm_dependents (None nếu chưa có bảng).
async fn dependent_months(db: &SqlitePool, year: i64, uids: &[i64]) -> Option<HashMap<i64, (i64, i64)>> {
    if !table_exists(db, "hrm_dependents").await {
        return None;
    }
    let cols: std::collections::HashSet<String> = table_cols(db, "hrm_dependents").await.into_iter().map(|c| c.0).collect();
    if !cols.contains("user_id") {
        return None;
    }
    let sel = format!(
        "user_id, {}, {}",
        if cols.contains("from_date") { "from_date" } else { "NULL AS from_date" },
        if cols.contains("to_date") { "to_date" } else { "NULL AS to_date" }
    );
    let mut wh = vec!["user_id IN (__IDS__)".to_string()];
    if cols.contains("deleted_at") {
        wh.push("deleted_at IS NULL".into());
    }
    if cols.contains("is_tax_dependent") {
        wh.push("COALESCE(is_tax_dependent, 0) = 1".into());
    }
    let mut out: HashMap<i64, (i64, i64)> = HashMap::new();
    let ids: Vec<i64> = uids.iter().copied().collect::<BTreeSet<_>>().into_iter().collect();
    for chunk in ids.chunks(400) {
        let sql = format!("SELECT {sel} FROM hrm_dependents WHERE {}", wh.join(" AND ").replace("__IDS__", &vec!["?"; chunk.len()].join(",")));
        for d in all(db, &sql, &chunk.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await {
            let (from, to) = (vs(&d, "from_date"), vs(&d, "to_date"));
            let mut months = 0;
            for m in 1..=12 {
                let s = format!("{year}-{m:02}-01");
                let e = format!("{year}-{m:02}-{:02}", last_day(year, m));
                if (from.is_empty() || from <= e) && (to.is_empty() || to >= s) {
                    months += 1;
                }
            }
            let cur = out.entry(vi(&d, "user_id")).or_insert((0, 0));
            cur.0 += months;
            if months > 0 {
                cur.1 += 1;
            }
        }
    }
    Some(out)
}

struct Person {
    user_id: i64,
    username: Value,
    full_name: String,
    department_name: Value,
    periods: i64,
    months: BTreeSet<i64>,
    gross: f64,
    taxable: f64,
    insurance: f64,
    withheld: f64,
    net: f64,
    detail: Vec<Value>,
}

/// Tổng hợp quyết toán năm theo người. `user_id`: chỉ một người ("Thu nhập năm của tôi").
pub async fn settlement(db: &SqlitePool, year: i64, user_id: Option<i64>, only_sent: bool) -> Value {
    let periods = year_periods(db, year, only_sent).await;
    let mut warnings: Vec<String> = vec![];
    let mut people: BTreeMap<usize, Person> = BTreeMap::new();
    let mut idx: HashMap<i64, usize> = HashMap::new();
    let mut npt_by_month: HashMap<i64, HashMap<i64, f64>> = HashMap::new();
    for p in &periods {
        let def = def_of(p);
        let roles = ["gross", "taxable", "insurance", "tax", "npt", "net", "family"];
        let codes: HashMap<&str, Option<String>> = roles.iter().map(|r| (*r, role_code(&def, r))).collect();
        if codes["taxable"].is_none() && !only_sent {
            warnings.push(format!("Kỳ \"{}\" không có cột vai trò \"Thu nhập chịu thuế\" nên không cộng vào thu nhập chịu thuế", vs(p, "name")));
        }
        let rows = match user_id {
            Some(u) => all(db, "SELECT * FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(vi(p, "id")), P::I(u)]).await,
            None => all(db, "SELECT * FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(vi(p, "id"))]).await,
        };
        let monthly = kind_of(p) == "monthly";
        for raw in rows {
            let row = row_out(&raw);
            let n = idx.len();
            let k = *idx.entry(row.user_id).or_insert(n);
            let a = people.entry(k).or_insert_with(|| Person {
                user_id: row.user_id, username: row.username.clone(), full_name: row.full_name.clone(), department_name: row.department_name.clone(),
                periods: 0, months: BTreeSet::new(), gross: 0.0, taxable: 0.0, insurance: 0.0, withheld: 0.0, net: 0.0, detail: vec![],
            });
            a.periods += 1;
            if monthly {
                a.months.insert(vi(p, "month"));
            }
            let v = |role: &str| codes[role].as_deref().and_then(|c| value_num(&def, &row, c));
            let (gross, taxable, insurance, tax, net, npt) = (v("gross"), v("taxable"), v("insurance"), v("tax"), v("net"), v("npt"));
            let nz = |x: Option<f64>| x.map_or(Value::Null, F::num_json);
            a.detail.push(json!({
                "period_id": p["id"], "name": p["name"], "month": p["month"], "kind": kind_of(p), "status": p["status"],
                "gross": nz(gross), "taxable": nz(taxable), "insurance": nz(insurance), "tax": nz(tax), "net": nz(net), "npt": nz(npt),
            }));
            a.gross = add(a.gross, gross);
            a.taxable = add(a.taxable, taxable);
            a.insurance = add(a.insurance, insurance);
            a.withheld = add(a.withheld, tax);
            a.net = add(a.net, net);
            if let (Some(n), true) = (npt, monthly) {
                let e = npt_by_month.entry(row.user_id).or_default().entry(vi(p, "month")).or_insert(0.0);
                if n > *e {
                    *e = n;
                }
            }
        }
    }
    let res = cfg::resolve(db, &format!("{year}-12-31")).await;
    let gt_self = res.value("giam_tru_ban_than").unwrap_or(0.0);
    let gt_npt = res.value("giam_tru_npt").unwrap_or(0.0);
    let brackets = res.tax.as_ref().map(|t| cfg::annual_brackets(&t["brackets"]));
    let exempt_max = res.value("mien_thue_qtt").unwrap_or(0.0);
    let uids: Vec<i64> = idx.keys().copied().collect();
    let dep = dependent_months(db, year, &uids).await;
    let auth: HashMap<i64, Value> = all(db, "SELECT user_id, authorized, authorized_by, authorized_at, self_registered FROM pr_tax_settlements WHERE year = ?", &[P::I(year)]).await.into_iter().map(|x| (vi(&x, "user_id"), x)).collect();
    let mut out: Vec<(String, Map<String, Value>)> = vec![];
    for a in people.values() {
        let (mut npt_months, mut npt_count) = (0i64, 0i64);
        if let Some(d) = &dep {
            if let Some((m, c)) = d.get(&a.user_id) {
                npt_months = *m;
                npt_count = *c;
            }
        } else if let Some(mm) = npt_by_month.get(&a.user_id) {
            npt_months = mm.values().sum::<f64>() as i64;
            npt_count = mm.values().cloned().fold(0.0, f64::max) as i64;
        }
        let family = gt_self * 12.0 + gt_npt * npt_months as f64;
        let assessable = r0(a.taxable - a.insurance - family).max(0.0);
        let due = brackets.as_ref().map_or(0.0, |b| r0(F::progressive_tax(assessable, b)));
        let diff = r0(due - a.withheld);
        let au = auth.get(&a.user_id);
        let flag = |k: &str| au.map_or(false, |x| vi(x, k) != 0);
        let mut m = Map::new();
        let ni = |x: f64| F::num_json(x);
        m.insert("user_id".into(), json!(a.user_id));
        m.insert("username".into(), a.username.clone());
        m.insert("full_name".into(), json!(a.full_name));
        m.insert("department_name".into(), a.department_name.clone());
        m.insert("periods".into(), json!(a.periods));
        m.insert("months".into(), json!(a.months.len()));
        m.insert("gross".into(), ni(r0(a.gross)));
        m.insert("net".into(), ni(r0(a.net)));
        m.insert("taxable".into(), ni(r0(a.taxable)));
        m.insert("npt_count".into(), json!(npt_count));
        m.insert("npt_months".into(), json!(npt_months));
        m.insert("family".into(), ni(r0(family)));
        m.insert("insurance".into(), ni(r0(a.insurance)));
        m.insert("assessable".into(), ni(assessable));
        m.insert("tax_due".into(), ni(due));
        m.insert("withheld".into(), ni(r0(a.withheld)));
        m.insert("payable".into(), ni(if diff > 0.0 { diff } else { 0.0 }));
        m.insert("refund".into(), ni(if diff < 0.0 { -diff } else { 0.0 }));
        m.insert("exempt_small".into(), json!(diff > 0.0 && diff <= exempt_max));
        m.insert("authorized".into(), json!(flag("authorized")));
        m.insert("self_registered".into(), json!(flag("self_registered")));
        m.insert("detail".into(), json!(a.detail));
        out.push((unaccent(&a.full_name), m));
    }
    out.sort_by(|x, y| x.0.cmp(&y.0).then_with(|| vs(&Value::Object(x.1.clone()), "full_name").cmp(&vs(&Value::Object(y.1.clone()), "full_name"))));
    let rows: Vec<Value> = out.into_iter().map(|x| Value::Object(x.1)).collect();
    let sum = |k: &str| rows.iter().map(|x| x[k].as_f64().unwrap_or(0.0)).sum::<f64>();
    let mut totals = Map::new();
    totals.insert("count".into(), json!(rows.len()));
    for k in ["gross", "taxable", "family", "insurance", "assessable", "tax_due", "withheld", "payable", "refund", "npt_count"] {
        totals.insert(k.into(), F::num_json(sum(k)));
    }
    totals.insert("authorized".into(), json!(rows.iter().filter(|x| x["authorized"] == true).count()));
    let mut seen = std::collections::HashSet::new();
    let warnings: Vec<String> = warnings.into_iter().filter(|w| seen.insert(w.clone())).collect();
    json!({
        "year": year,
        "periods": periods.iter().map(|p| json!({ "id": p["id"], "name": p["name"], "month": p["month"], "status": p["status"], "kind": kind_of(p) })).collect::<Vec<_>>(),
        "rows": rows, "totals": totals, "warnings": warnings,
        "tax": res.tax.as_ref().map(|t| json!({ "from": t["from"], "basis": t["basis"], "brackets": t["brackets"] })),
        "gt": { "self": F::num_json(gt_self), "npt": F::num_json(gt_npt), "self_basis": res.basis["giam_tru_ban_than"], "npt_basis": res.basis["giam_tru_npt"] },
        "exempt_max": F::num_json(exempt_max), "dependents_source": if dep.is_some() { "hrm" } else { "periods" },
    })
}

/// Ghi nhận ủy quyền quyết toán của một người trong năm.
pub async fn set_authorization(db: &SqlitePool, year: i64, user_id: i64, authorized: bool, by: i64, selfreg: bool) -> R<()> {
    let t = now_str();
    let a = if authorized { 1 } else { 0 };
    let s = if selfreg { 1 } else { 0 };
    if let Some(ex) = one(db, "SELECT id FROM pr_tax_settlements WHERE year = ? AND user_id = ?", &[P::I(year), P::I(user_id)]).await {
        run(db, "UPDATE pr_tax_settlements SET authorized = ?, authorized_by = ?, authorized_at = ?, self_registered = ?, updated_at = ? WHERE id = ?", &[P::I(a), P::I(by), P::S(t.clone()), P::I(s), P::S(t), P::I(vi(&ex, "id"))]).await?;
    } else {
        run(
            db,
            "INSERT INTO pr_tax_settlements (year, user_id, authorized, authorized_by, authorized_at, self_registered, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            &[P::I(year), P::I(user_id), P::I(a), P::I(by), P::S(t.clone()), P::I(s), P::I(by), P::S(t.clone()), P::S(t)],
        )
        .await?;
    }
    Ok(())
}
