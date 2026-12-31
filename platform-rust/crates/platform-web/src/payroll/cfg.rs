//! Cấu hình tham số lương – bảo hiểm – thuế (có lịch sử theo ngày áp dụng) + mẫu dựng sẵn.
//! Khớp `config.js` và `presets.js`. Cấu hình lưu ở bảng `settings` khóa `payroll.config`.

use super::formula::{check_brackets, Col, Cst};
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;

const M: f64 = 1_000_000.0;
const KEY: &str = "payroll.config";

/// (key, tên, kind, unit, [(from, value, basis)])
pub struct Item {
    pub key: &'static str,
    pub name: &'static str,
    pub kind: &'static str,
    pub unit: Option<&'static str>,
    pub versions: &'static [(&'static str, f64, &'static str)],
}

pub const ITEMS: &[Item] = &[
    Item { key: "luong_co_so", name: "Mức lương cơ sở", kind: "money", unit: Some("đồng/tháng"), versions: &[
        ("2024-07-01", 2340000.0, "Nghị định 73/2024/NĐ-CP ngày 30/6/2024"),
        ("2026-07-01", 2530000.0, "Nghị định 161/2026/NĐ-CP ngày 15/5/2026 (thay thế Nghị định 73/2024/NĐ-CP), hiệu lực 01/7/2026"),
    ] },
    Item { key: "luong_toi_thieu_vung", name: "Lương tối thiểu vùng I (tháng)", kind: "money", unit: Some("đồng/tháng"), versions: &[
        ("2024-07-01", 4960000.0, "Nghị định 74/2024/NĐ-CP ngày 30/6/2024"),
        ("2026-01-01", 5310000.0, "Nghị định 293/2025/NĐ-CP ngày 10/11/2025, vùng I"),
    ] },
    Item { key: "giam_tru_ban_than", name: "Giảm trừ gia cảnh cho bản thân người nộp thuế", kind: "money", unit: Some("đồng/tháng"), versions: &[
        ("2020-07-01", 11.0 * M, "Nghị quyết 954/2020/UBTVQH14"),
        ("2026-01-01", 15.5 * M, "Nghị quyết 110/2025/UBTVQH15 ngày 17/10/2025, áp dụng từ kỳ tính thuế năm 2026; Luật Thuế TNCN số 109/2025/QH15"),
    ] },
    Item { key: "giam_tru_npt", name: "Giảm trừ gia cảnh cho mỗi người phụ thuộc", kind: "money", unit: Some("đồng/tháng"), versions: &[
        ("2020-07-01", 4.4 * M, "Nghị quyết 954/2020/UBTVQH14"),
        ("2026-01-01", 6.2 * M, "Nghị quyết 110/2025/UBTVQH15 ngày 17/10/2025, áp dụng từ kỳ tính thuế năm 2026; Luật Thuế TNCN số 109/2025/QH15"),
    ] },
    Item { key: "bhxh_nld", name: "Tỷ lệ BHXH người lao động đóng", kind: "rate", unit: None, versions: &[("2025-07-01", 0.08, "Luật Bảo hiểm xã hội số 41/2024/QH15 (quỹ hưu trí và tử tuất 8%)")] },
    Item { key: "bhyt_nld", name: "Tỷ lệ BHYT người lao động đóng", kind: "rate", unit: None, versions: &[("2015-01-01", 0.015, "Luật Bảo hiểm y tế; Nghị định 146/2018/NĐ-CP (1/3 của mức 4,5%)")] },
    Item { key: "bhtn_nld", name: "Tỷ lệ BHTN người lao động đóng", kind: "rate", unit: None, versions: &[("2026-01-01", 0.01, "Luật Việc làm số 74/2025/QH15 (tối đa 1% tiền lương tháng)")] },
    Item { key: "bhxh_dv", name: "Tỷ lệ BHXH đơn vị đóng", kind: "rate", unit: None, versions: &[("2025-07-01", 0.175, "Luật BHXH số 41/2024/QH15: hưu trí, tử tuất 14% + ốm đau, thai sản 3%; Nghị định 58/2020/NĐ-CP: tai nạn lao động, bệnh nghề nghiệp 0,5%")] },
    Item { key: "bhyt_dv", name: "Tỷ lệ BHYT đơn vị đóng", kind: "rate", unit: None, versions: &[("2015-01-01", 0.03, "Luật Bảo hiểm y tế; Nghị định 146/2018/NĐ-CP (2/3 của mức 4,5%)")] },
    Item { key: "bhtn_dv", name: "Tỷ lệ BHTN đơn vị đóng", kind: "rate", unit: None, versions: &[("2026-01-01", 0.01, "Luật Việc làm số 74/2025/QH15 (tối đa 1% quỹ tiền lương tháng)")] },
    Item { key: "kpcd_dv", name: "Tỷ lệ kinh phí công đoàn đơn vị đóng", kind: "rate", unit: None, versions: &[("2025-07-01", 0.02, "Luật Công đoàn số 50/2024/QH15 (2% quỹ tiền lương làm căn cứ đóng BHXH)")] },
    Item { key: "tran_bh_he_so", name: "Trần tiền lương đóng BHXH, BHYT (số lần lương cơ sở)", kind: "number", unit: Some("lần"), versions: &[("2025-07-01", 20.0, "Luật BHXH số 41/2024/QH15: tối đa 20 lần mức tham chiếu (bằng mức lương cơ sở); Luật BHYT: tối đa 20 lần lương cơ sở")] },
    Item { key: "tran_bhtn_he_so", name: "Trần tiền lương đóng BHTN (số lần lương cơ sở với người hưởng lương do Nhà nước quy định)", kind: "number", unit: Some("lần"), versions: &[("2026-01-01", 20.0, "Luật Việc làm số 74/2025/QH15. Người hưởng lương theo chế độ do đơn vị quyết định: tối đa 20 lần lương tối thiểu vùng")] },
    Item { key: "mien_thue_qtt", name: "Số thuế phải nộp thêm sau quyết toán được miễn (từ mức này trở xuống)", kind: "money", unit: Some("đồng"), versions: &[("2021-01-01", 50000.0, "Nghị định 126/2020/NĐ-CP (cá nhân có số thuế phải nộp sau quyết toán từ 50.000 đồng trở xuống được miễn); cần xác nhận lại theo văn bản hướng dẫn Luật Thuế TNCN 2025")] },
];

pub fn item_by_key(k: &str) -> Option<&'static Item> {
    ITEMS.iter().find(|i| i.key == k)
}

fn tax_default() -> Value {
    json!([
        { "from": "2009-01-01", "basis": "Luật Thuế TNCN số 04/2007/QH12, sửa đổi bởi Luật số 26/2012/QH13 (biểu 7 bậc)", "brackets": [
            { "to": 5.0*M, "rate": 0.05 }, { "to": 10.0*M, "rate": 0.10 }, { "to": 18.0*M, "rate": 0.15 }, { "to": 32.0*M, "rate": 0.20 },
            { "to": 52.0*M, "rate": 0.25 }, { "to": 80.0*M, "rate": 0.30 }, { "to": null, "rate": 0.35 } ] },
        { "from": "2026-01-01", "basis": "Luật Thuế TNCN số 109/2025/QH15 ngày 10/12/2025 (biểu 5 bậc; hiệu lực 01/7/2026, riêng thu nhập từ tiền lương, tiền công của cá nhân cư trú áp dụng từ kỳ tính thuế năm 2026)", "brackets": [
            { "to": 10.0*M, "rate": 0.05 }, { "to": 30.0*M, "rate": 0.10 }, { "to": 60.0*M, "rate": 0.20 }, { "to": 100.0*M, "rate": 0.30 }, { "to": null, "rate": 0.35 } ] },
    ])
}

fn default_signers() -> Value {
    json!({ "preparer_title": "Người lập", "accountant_title": "Kế toán", "head_title": "Thủ trưởng đơn vị", "accountant_name": "", "head_name": "" })
}

fn num_js(v: f64) -> Value {
    super::formula::num_json(v)
}

/// Căn cứ hiển thị. Cơ quan mặc định ghi thêm địa bàn áp dụng lương tối thiểu vùng.
fn can_cu(key: &str, from: &str, basis: &str, dia_danh: &str) -> String {
    let mac_dinh = platform_core::cau_hinh::DIA_DANH_MAC_DINH;
    if key == "luong_toi_thieu_vung" && from == "2026-01-01" && dia_danh == mac_dinh {
        return format!("{basis} (phường {mac_dinh}, TP.HCM)");
    }
    basis.to_string()
}

fn default_items(dia_danh: &str) -> Map<String, Value> {
    ITEMS
        .iter()
        .map(|it| (it.key.to_string(), Value::Array(it.versions.iter().map(|(f, v, b)| json!({ "from": f, "value": num_js(*v), "basis": can_cu(it.key, f, b, dia_danh) })).collect())))
        .collect()
}

pub fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}

/// Cấu hình đang lưu (hoặc mặc định), luôn đủ khóa. `customized` cho biết đã lưu riêng chưa.
pub async fn load(db: &SqlitePool) -> Value {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(KEY).fetch_optional(db).await.ok().flatten();
    let mut saved: Option<Value> = raw.and_then(|s| serde_json::from_str(&s).ok());
    if let Some(Value::String(s)) = &saved {
        saved = serde_json::from_str(s).ok();
    }
    let mut items = default_items(&platform_core::cau_hinh::dia_danh(db, None).await);
    let mut cfg = json!({ "items": null, "tax": tax_default(), "signers": default_signers(), "customized": false });
    if let Some(Value::Object(s)) = &saved {
        for k in ITEMS.iter().map(|i| i.key) {
            if let Some(a) = s.get("items").and_then(|x| x.get(k)).filter(|a| a.is_array()) {
                items.insert(k.to_string(), a.clone());
            }
        }
        if let Some(t) = s.get("tax").and_then(|t| t.as_array()).filter(|t| !t.is_empty()) {
            cfg["tax"] = json!(t);
        }
        if let (Some(sg), Some(base)) = (s.get("signers").and_then(|x| x.as_object()), cfg["signers"].as_object_mut()) {
            for (k, v) in sg {
                base.insert(k.clone(), v.clone());
            }
        }
        cfg["updated_at"] = s.get("updated_at").cloned().unwrap_or(Value::Null);
        cfg["updated_by"] = s.get("updated_by").cloned().unwrap_or(Value::Null);
        cfg["customized"] = json!(true);
    }
    cfg["items"] = Value::Object(items);
    cfg
}

/// Bản có ngày áp dụng gần nhất ≤ `date`.
pub fn pick_version<'a>(versions: &'a Value, date: &str) -> Option<&'a Value> {
    versions
        .as_array()?
        .iter()
        .filter(|v| v["from"].as_str().is_some_and(|f| is_date(f) && f <= date))
        .max_by(|a, b| a["from"].as_str().cmp(&b["from"].as_str()))
}

pub struct Resolved {
    pub date: String,
    pub values: std::collections::BTreeMap<String, Option<f64>>,
    pub basis: Value,
    pub tax: Option<Value>, // { from, basis, brackets }
}

impl Resolved {
    pub fn value(&self, k: &str) -> Option<f64> {
        self.values.get(k).copied().flatten()
    }
    pub fn to_json(&self) -> Value {
        let vals: Map<String, Value> = self.values.iter().map(|(k, v)| (k.clone(), v.map_or(Value::Null, num_js))).collect();
        json!({ "date": self.date, "values": vals, "basis": self.basis, "tax": self.tax })
    }
}

pub async fn resolve(db: &SqlitePool, date: &str) -> Resolved {
    resolve_with(&load(db).await, date)
}

pub fn resolve_with(cfg: &Value, date: &str) -> Resolved {
    let mut values = std::collections::BTreeMap::new();
    let mut basis = Map::new();
    for it in ITEMS {
        match pick_version(&cfg["items"][it.key], date) {
            Some(v) => {
                values.insert(it.key.to_string(), v["value"].as_f64().or_else(|| v["value"].as_str().and_then(|s| s.parse().ok())));
                basis.insert(it.key.to_string(), json!({ "from": v["from"], "basis": v["basis"].as_str().unwrap_or(""), "note": v["note"].as_str().unwrap_or("") }));
            }
            None => {
                values.insert(it.key.to_string(), None);
                basis.insert(it.key.to_string(), Value::Null);
            }
        }
    }
    let tax = pick_version(&cfg["tax"], date).map(|t| json!({ "from": t["from"], "basis": t["basis"].as_str().unwrap_or(""), "brackets": t["brackets"] }));
    Resolved { date: date.to_string(), values, basis: Value::Object(basis), tax }
}

fn s_trim(v: &Value, max: usize) -> String {
    let s = match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        o => o.to_string(),
    };
    s.trim().chars().take(max).collect()
}

fn val_num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) if !s.trim().is_empty() => s.trim().parse().ok().filter(|x: &f64| x.is_finite()),
        _ => None,
    }
}

/// Kiểm tra & chuẩn hóa cấu hình gửi lên. Lỗi → thông báo (400).
pub fn normalize(body: &Value) -> Result<Value, String> {
    let mut items = Map::new();
    for it in ITEMS {
        let vs = body["items"][it.key].as_array().cloned().unwrap_or_default();
        if vs.is_empty() {
            return Err(format!("{}: cần ít nhất một mức", it.name));
        }
        if vs.len() > 30 {
            return Err(format!("{}: tối đa 30 mức", it.name));
        }
        let mut seen = std::collections::HashSet::new();
        let mut out: Vec<Value> = vec![];
        for v in &vs {
            let from: String = s_trim(&v["from"], 10);
            let from: String = v["from"].as_str().map_or(from, |s| s.chars().take(10).collect());
            if !is_date(&from) {
                return Err(format!("{}: ngày áp dụng không hợp lệ", it.name));
            }
            if !seen.insert(from.clone()) {
                return Err(format!("{}: trùng ngày áp dụng {from}", it.name));
            }
            let Some(value) = val_num(&v["value"]) else { return Err(format!("{}: giá trị phải là số", it.name)) };
            if value < 0.0 {
                return Err(format!("{}: giá trị không được âm", it.name));
            }
            if it.kind == "rate" && value > 1.0 {
                return Err(format!("{}: tỷ lệ nhập dạng thập phân (8% = 0,08)", it.name));
            }
            out.push(json!({ "from": from, "value": num_js(value), "basis": s_trim(&v["basis"], 500), "note": s_trim(&v["note"], 500) }));
        }
        out.sort_by(|a, b| a["from"].as_str().cmp(&b["from"].as_str()));
        items.insert(it.key.to_string(), Value::Array(out));
    }
    let tax = body["tax"].as_array().cloned().unwrap_or_default();
    if tax.is_empty() {
        return Err("Biểu thuế TNCN cần ít nhất một phiên bản".into());
    }
    if tax.len() > 20 {
        return Err("Biểu thuế TNCN tối đa 20 phiên bản".into());
    }
    let mut seen_t = std::collections::HashSet::new();
    let mut tout: Vec<Value> = vec![];
    for t in &tax {
        let from: String = t["from"].as_str().unwrap_or("").chars().take(10).collect();
        if !is_date(&from) {
            return Err("Biểu thuế: ngày áp dụng không hợp lệ".into());
        }
        if !seen_t.insert(from.clone()) {
            return Err(format!("Biểu thuế: trùng ngày áp dụng {from}"));
        }
        let arr = t["brackets"].as_array().cloned().unwrap_or_default();
        let n = arr.len();
        let brackets: Vec<Value> = arr
            .iter()
            .enumerate()
            .map(|(i, b)| {
                let to_empty = matches!(&b["to"], Value::Null) || matches!(&b["to"], Value::String(s) if s.is_empty());
                json!({
                    "to": if i + 1 == n || to_empty { Value::Null } else { val_num(&b["to"]).map_or(Value::Null, num_js) },
                    "rate": match &b["rate"] { Value::Null => Value::Null, Value::String(s) if s.is_empty() => Value::Null, o => val_num(o).map_or(Value::Null, |r| json!(r)) },
                })
            })
            .collect();
        if let Some(e) = check_brackets(&Value::Array(brackets.clone())) {
            return Err(format!("Biểu thuế áp dụng từ {from}: {e}"));
        }
        tout.push(json!({ "from": from, "brackets": brackets, "basis": s_trim(&t["basis"], 500), "note": s_trim(&t["note"], 500) }));
    }
    tout.sort_by(|a, b| a["from"].as_str().cmp(&b["from"].as_str()));
    let s = &body["signers"];
    let or = |v: String, d: &str| if v.is_empty() { d.to_string() } else { v };
    let signers = json!({
        "preparer_title": or(s_trim(&s["preparer_title"], 120), "Người lập"),
        "accountant_title": or(s_trim(&s["accountant_title"], 120), "Kế toán"),
        "head_title": or(s_trim(&s["head_title"], 120), "Thủ trưởng đơn vị"),
        "accountant_name": s_trim(&s["accountant_name"], 120),
        "head_name": s_trim(&s["head_name"], 120),
    });
    Ok(json!({ "items": items, "tax": tout, "signers": signers }))
}

pub async fn save(db: &SqlitePool, body: &Value, uid: i64, now: &str) -> Result<Value, String> {
    let mut cfg = normalize(body)?;
    cfg["updated_at"] = json!(now);
    cfg["updated_by"] = json!(uid);
    sqlx::query("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
        .bind(KEY)
        .bind(cfg.to_string())
        .bind(now)
        .bind(uid)
        .execute(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(cfg)
}

pub async fn reset(db: &SqlitePool, uid: i64, now: &str) {
    let _ = sqlx::query("INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, 'null', ?, ?) ON CONFLICT(key) DO UPDATE SET value = 'null', updated_at = excluded.updated_at, updated_by = excluded.updated_by")
        .bind(KEY)
        .bind(now)
        .bind(uid)
        .execute(db)
        .await;
}

/// Biểu thuế năm = ngưỡng tháng × 12.
pub fn annual_brackets(brackets: &Value) -> Vec<super::formula::Bracket> {
    super::formula::brackets_from(brackets).into_iter().map(|b| super::formula::Bracket { to: b.to.map(|t| t * 12.0), rate: b.rate }).collect()
}

// ───────────────────────────────── Mẫu dựng sẵn ─────────────────────────────────
pub struct Preset {
    pub key: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub columns: Vec<Col>,
    pub constants: Vec<Cst>,
}

#[allow(clippy::too_many_arguments)]
fn c(code: &str, name: &str, kind: &str, grp: &str, formula: Option<&str>, source: Option<&str>, role: Option<&str>, show: i64, note: Option<&str>) -> Col {
    Col { code: code.into(), name: name.into(), kind: kind.into(), grp: grp.into(), formula: formula.map(String::from), source: source.map(String::from), role: role.map(String::from), show_on_slip: show, note: note.map(String::from) }
}
fn k(code: &str, name: &str, value: f64, source: Option<&str>, note: Option<&str>) -> Cst {
    Cst { code: code.into(), name: name.into(), value, source: source.map(String::from), note: note.map(String::from) }
}

pub fn vien_chuc() -> Preset {
    const KD: &str = "NGAY_KHONG_LUONG >= NGAY_KHONG_DONG_BH";
    let bh = |r: &str| format!("IF({KD}, 0, ROUND(LUONG_DONG_BH * {r}, 0))");
    Preset {
        key: "vien_chuc",
        name: "Bảng lương viên chức (hệ số × lương cơ sở)",
        description: "Lương theo hệ số ngạch, bậc × lương cơ sở; phụ cấp chức vụ, thâm niên vượt khung, phụ cấp khác theo hệ số; trừ bảo hiểm bắt buộc (trần 20 lần lương cơ sở; không đóng khi nghỉ không lương từ 14 ngày làm việc), tạm ứng, thuế TNCN theo biểu lũy tiến; phần đơn vị đóng. Căn cứ: NĐ 204/2004/NĐ-CP (sửa đổi bởi NĐ 07/2026/NĐ-CP), Quy chế chi tiêu nội bộ 2026 của Ban (QĐ 01/QĐ-BQLDA), Luật BHXH 2024, Luật Thuế TNCN 2025. Kiểm tra lại trước khi dùng.",
        constants: vec![
            k("LCS", "Mức lương cơ sở", 2340000.0, Some("cfg.luong_co_so"), Some("Lấy theo cấu hình hệ thống tại tháng của kỳ lương")),
            k("GT_BAN_THAN", "Giảm trừ bản thân", 15500000.0, Some("cfg.giam_tru_ban_than"), Some("Lấy theo cấu hình hệ thống")),
            k("GT_NPT", "Giảm trừ mỗi người phụ thuộc", 6200000.0, Some("cfg.giam_tru_npt"), Some("Lấy theo cấu hình hệ thống")),
            k("TL_BHXH", "Tỷ lệ BHXH người lao động", 0.08, Some("cfg.bhxh_nld"), None),
            k("TL_BHYT", "Tỷ lệ BHYT người lao động", 0.015, Some("cfg.bhyt_nld"), None),
            k("TL_BHTN", "Tỷ lệ BHTN người lao động", 0.01, Some("cfg.bhtn_nld"), None),
            k("TL_BHXH_DV", "Tỷ lệ BHXH đơn vị", 0.175, Some("cfg.bhxh_dv"), None),
            k("TL_BHYT_DV", "Tỷ lệ BHYT đơn vị", 0.03, Some("cfg.bhyt_dv"), None),
            k("TL_BHTN_DV", "Tỷ lệ BHTN đơn vị", 0.01, Some("cfg.bhtn_dv"), None),
            k("TL_KPCD_DV", "Tỷ lệ kinh phí công đoàn đơn vị", 0.02, Some("cfg.kpcd_dv"), None),
            k("HS_TRAN_BH", "Trần lương đóng bảo hiểm (số lần lương cơ sở)", 20.0, Some("cfg.tran_bh_he_so"), None),
            k("AN_TRUA", "Phụ cấp ăn trưa khoán", 730000.0, None, Some("Quy chế chi tiêu nội bộ 2026, mục 4.3.6 (không tính đóng bảo hiểm, không tính thuế TNCN trong mức quy định)")),
            k("NGAY_KHONG_DONG_BH", "Số ngày nghỉ không lương trong tháng thì không đóng bảo hiểm", 14.0, None, Some("Không làm việc và không hưởng lương từ 14 ngày làm việc trở lên trong tháng thì không đóng BHXH, BHYT, BHTN tháng đó")),
            k("TL_THUE_KHOAN", "Tỷ lệ khấu trừ thuế khoán mặc định (%)", 10.0, None, Some("Dùng cho người có chính sách thuế “khấu trừ khoán” mà không đặt tỷ lệ riêng — VD hợp đồng dưới 3 tháng khấu trừ 10% (Điều 25 Thông tư 111/2013/TT-BTC)")),
        ],
        columns: vec![
            c("HSL", "Hệ số lương", "coef", "info", None, Some("hrm.salary_coef"), None, 1, None),
            c("HS_PCCV", "Hệ số phụ cấp chức vụ", "coef", "info", None, Some("hrm.position_allowance"), None, 1, None),
            c("TNVK_PT", "Thâm niên vượt khung (%)", "number", "info", None, Some("hrm.tnvk"), None, 1, None),
            c("HS_PC_KHAC", "Hệ số phụ cấp khác", "coef", "info", None, None, None, 1, Some("Trách nhiệm kế toán, độc hại ngành lưu trữ, hướng dẫn tập sự… theo QCCTNB (nhập tay)")),
            c("NGAY_CHUAN", "Ngày công chuẩn", "number", "info", None, Some("att.standard_days"), None, 1, None),
            c("NGAY_KHONG_LUONG", "Ngày nghỉ không lương", "number", "info", None, Some("att.unpaid_leave_days"), None, 1, None),
            c("SO_NPT", "Số người phụ thuộc", "number", "info", None, Some("hrm.dependents"), Some("npt"), 1, None),
            c("CS_THUE", "Chính sách thuế TNCN", "number", "info", None, Some("hrm.tax_policy"), None, 0, Some("0 = biểu lũy tiến (mặc định) | 1 = khấu trừ khoán theo tỷ lệ | 2 = không khấu trừ, tự quyết toán. Lấy từ hồ sơ nhân sự, sửa tay được cho riêng kỳ này")),
            c("TL_THUE_RIENG", "Tỷ lệ khấu trừ khoán riêng (%)", "number", "info", None, Some("hrm.tax_rate"), None, 0, Some("Bỏ trống (hoặc 0) thì lấy tỷ lệ khoán mặc định của bảng lương")),
            c("LUONG_NGACH", "Lương ngạch, bậc", "money", "income", Some("ROUND(HSL * LCS, 0)"), None, None, 1, None),
            c("PC_CHUC_VU", "Phụ cấp chức vụ", "money", "income", Some("ROUND(HS_PCCV * LCS, 0)"), None, None, 1, None),
            c("PC_TNVK", "Phụ cấp thâm niên vượt khung", "money", "income", Some("ROUND((HSL + HS_PCCV) * TNVK_PT / 100 * LCS, 0)"), None, None, 1, None),
            c("PC_KHAC", "Phụ cấp khác", "money", "income", Some("ROUND(HS_PC_KHAC * LCS, 0)"), None, None, 1, None),
            c("TIEN_AN_TRUA", "Phụ cấp ăn trưa", "money", "income", Some("AN_TRUA"), None, None, 1, None),
            c("THU_NHAP_KHAC", "Thu nhập khác", "money", "income", None, None, None, 1, Some("Khoản chịu thuế khác (nhập tay)")),
            c("TRU_NGHI_KHONG_LUONG", "Trừ ngày nghỉ không lương", "money", "income", Some("IF(NGAY_CHUAN > 0, -ROUND((LUONG_NGACH + PC_CHUC_VU + PC_TNVK + PC_KHAC) * NGAY_KHONG_LUONG / NGAY_CHUAN, 0), 0)"), None, None, 1, None),
            c("TONG_THU_NHAP", "Tổng thu nhập", "money", "total", Some("LUONG_NGACH + PC_CHUC_VU + PC_TNVK + PC_KHAC + TIEN_AN_TRUA + THU_NHAP_KHAC + TRU_NGHI_KHONG_LUONG"), None, Some("gross"), 1, None),
            c("LUONG_DONG_BH", "Tiền lương đóng bảo hiểm", "money", "info", Some("MIN(LUONG_NGACH + PC_CHUC_VU + PC_TNVK, HS_TRAN_BH * LCS)"), None, None, 0, None),
            c("BHXH", "Bảo hiểm xã hội (8%)", "money", "deduction", Some(&bh("TL_BHXH")), None, None, 1, None),
            c("BHYT", "Bảo hiểm y tế (1,5%)", "money", "deduction", Some(&bh("TL_BHYT")), None, None, 1, None),
            c("BHTN", "Bảo hiểm thất nghiệp (1%)", "money", "deduction", Some(&bh("TL_BHTN")), None, None, 1, None),
            c("TAM_UNG", "Tạm ứng lương", "money", "deduction", None, Some("adv.total"), None, 1, None),
            c("KT_KHAC", "Khấu trừ khác", "money", "deduction", None, None, None, 1, None),
            c("BH_BAT_BUOC", "Cộng bảo hiểm bắt buộc", "money", "info", Some("BHXH + BHYT + BHTN"), None, Some("insurance"), 0, None),
            c("TN_CHIU_THUE", "Thu nhập chịu thuế", "money", "info", Some("MAX(0, TONG_THU_NHAP - TIEN_AN_TRUA)"), None, Some("taxable"), 1, None),
            c("GIAM_TRU_GC", "Giảm trừ gia cảnh", "money", "info", Some("GT_BAN_THAN + SO_NPT * GT_NPT"), None, Some("family"), 1, None),
            c("TN_TINH_THUE", "Thu nhập tính thuế", "money", "info", Some("MAX(0, TN_CHIU_THUE - BH_BAT_BUOC - GIAM_TRU_GC)"), None, Some("assessable"), 1, None),
            c("THUE", "Thuế TNCN khấu trừ", "money", "deduction",
              Some("IF(CS_THUE = 1, ROUND(TN_CHIU_THUE * IF(TL_THUE_RIENG > 0, TL_THUE_RIENG, TL_THUE_KHOAN) / 100, 0), IF(CS_THUE = 2, 0, ROUND(THUE_TNCN(TN_TINH_THUE), 0)))"),
              None, Some("tax"), 1,
              Some("Theo chính sách thuế của từng người: khoán thì tính trên thu nhập chịu thuế theo tỷ lệ; không khấu trừ thì bằng 0; còn lại theo biểu lũy tiến")),
            c("TONG_KHAU_TRU", "Tổng khấu trừ", "money", "total", Some("BHXH + BHYT + BHTN + THUE + TAM_UNG + KT_KHAC"), None, None, 1, None),
            c("THUC_LINH", "Thực lĩnh", "money", "total", Some("TONG_THU_NHAP - TONG_KHAU_TRU"), None, Some("net"), 1, None),
            c("BHXH_DV", "BHXH đơn vị đóng", "money", "employer", Some(&bh("TL_BHXH_DV")), None, None, 0, None),
            c("BHYT_DV", "BHYT đơn vị đóng", "money", "employer", Some(&bh("TL_BHYT_DV")), None, None, 0, None),
            c("BHTN_DV", "BHTN đơn vị đóng", "money", "employer", Some(&bh("TL_BHTN_DV")), None, None, 0, None),
            c("KPCD_DV", "Kinh phí công đoàn", "money", "employer", Some(&bh("TL_KPCD_DV")), None, None, 0, None),
            c("GHI_CHU", "Ghi chú", "text", "info", None, None, None, 1, None),
        ],
    }
}

pub fn tong_hop() -> Preset {
    Preset {
        key: "tong_hop",
        name: "Bảng tổng hợp nhiều kỳ (lương tháng 13, thu nhập tăng thêm)",
        description: "Dùng cho kỳ lương loại \"Tổng hợp\": cộng cột Tổng thu nhập của các kỳ nguồn đã duyệt, tính bình quân tháng, mức chi theo tỷ lệ nhập tay. Thuế TNCN của khoản chi thêm nhập tay (khấu trừ cùng kỳ chi trả). Công thức tham khảo, sửa theo quyết định chi của Giám đốc.",
        constants: vec![k("SO_THANG_NAM", "Số tháng của năm", 12.0, None, None)],
        columns: vec![
            c("SO_KY", "Số kỳ có tên", "number", "info", None, Some("src.months"), None, 1, None),
            c("TONG_TN_KY_NGUON", "Tổng thu nhập các kỳ nguồn", "money", "info", None, Some("sum:TONG_THU_NHAP"), None, 1, None),
            c("BINH_QUAN", "Thu nhập bình quân tháng", "money", "info", Some("IF(SO_KY > 0, ROUND(TONG_TN_KY_NGUON / SO_KY, 0), 0)"), None, None, 1, None),
            c("TY_LE_CHI", "Tỷ lệ chi (%)", "number", "info", None, None, None, 1, Some("Nhập tay, ví dụ 100")),
            c("MUC_CHI", "Mức chi", "money", "income", Some("ROUND(BINH_QUAN * SO_KY / SO_THANG_NAM * TY_LE_CHI / 100, 0)"), None, Some("gross"), 1, None),
            c("TN_CHIU_THUE", "Thu nhập chịu thuế", "money", "info", Some("MUC_CHI"), None, Some("taxable"), 0, None),
            c("THUE", "Thuế TNCN khấu trừ", "money", "deduction", None, None, Some("tax"), 1, Some("Nhập tay theo số khấu trừ thực tế")),
            c("THUC_LINH", "Thực lĩnh", "money", "total", Some("MUC_CHI - THUE"), None, Some("net"), 1, None),
            c("GHI_CHU", "Ghi chú", "text", "info", None, None, None, 1, None),
        ],
    }
}

pub fn presets() -> Vec<Preset> {
    vec![vien_chuc(), tong_hop()]
}
pub fn preset_by_key(key: &str) -> Option<Preset> {
    presets().into_iter().find(|p| p.key == key)
}

/// Ghi mẫu dựng sẵn vào CSDL; trả id mẫu.
pub async fn insert_preset(db: &SqlitePool, p: &Preset, name: Option<&str>, description: Option<Option<&str>>, uid: Option<i64>, t: &str) -> Result<i64, sqlx::Error> {
    let desc = match description {
        Some(d) => d.map(String::from),
        None => Some(p.description.to_string()),
    };
    let tid: i64 = sqlx::query_scalar("INSERT INTO pr_templates (name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
        .bind(name.unwrap_or(p.name))
        .bind(desc)
        .bind(uid)
        .bind(t)
        .bind(t)
        .fetch_one(db)
        .await?;
    for (i, c) in p.columns.iter().enumerate() {
        sqlx::query("INSERT INTO pr_columns (template_id, code, name, kind, grp, formula, source, role, show_on_slip, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(tid).bind(&c.code).bind(&c.name).bind(&c.kind).bind(&c.grp).bind(&c.formula).bind(&c.source).bind(&c.role)
            .bind(if c.show_on_slip != 0 { 1 } else { 0 }).bind(&c.note).bind(i as i64).bind(t).bind(t)
            .execute(db).await?;
    }
    for (i, c) in p.constants.iter().enumerate() {
        sqlx::query("INSERT INTO pr_constants (template_id, code, name, value, source, note, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(tid).bind(&c.code).bind(&c.name).bind(c.value).bind(&c.source).bind(&c.note).bind(i as i64).bind(t).bind(t)
            .execute(db).await?;
    }
    Ok(tid)
}

#[cfg(test)]
mod co_quan_tests {
    use super::*;

    #[test]
    fn can_cu_luong_vung_theo_dia_danh_so_khong_doi() {
        let goc = default_items(platform_core::cau_hinh::DIA_DANH_MAC_DINH);
        let khac = default_items("Địa Danh Thử");
        let v = |m: &Map<String, Value>| m["luong_toi_thieu_vung"][1].clone();
        assert_eq!(v(&goc)["basis"], "Nghị định 293/2025/NĐ-CP ngày 10/11/2025, vùng I (phường Bình Quới, TP.HCM)");
        assert_eq!(v(&khac)["basis"], "Nghị định 293/2025/NĐ-CP ngày 10/11/2025, vùng I");
        assert_eq!(v(&goc)["value"], v(&khac)["value"]);
    }
}
