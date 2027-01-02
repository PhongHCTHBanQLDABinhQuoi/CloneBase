//! Dịch vụ dùng chung của Lương (khớp `service.js`): quyền (KHÔNG cộng quyền `*`), định nghĩa bảng lương
//! của kỳ, tính dòng, tổng theo phòng/toàn Ban, đọc số kiểu Việt Nam, đọc dữ liệu dán từ Excel / CSV.

use super::cfg;
use super::formula::{self as F, Bracket, Col, Compiled, Cst};
use super::words;
use super::{bad, notf, R};
use crate::meetings::now_str;
use crate::tables_svc::{all, one, run, unaccent, vi, vs, P};
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{BTreeSet, HashMap, HashSet};

pub const PERM_MANAGE: &str = "payroll.manage";
pub const PERM_APPROVE: &str = "payroll.approve";
pub const PERM_VIEW_ALL: &str = "payroll.view_all";

pub fn status_label(s: &str) -> &'static str {
    match s {
        "draft" => "Nháp",
        "pending" => "Chờ duyệt",
        "approved" => "Đã duyệt",
        "sent" => "Đã gửi phiếu",
        _ => "",
    }
}
pub fn adv_label(s: &str) -> &'static str {
    match s {
        "pending" => "Chờ duyệt",
        "approved" => "Đã duyệt",
        "rejected" => "Không duyệt",
        "cancelled" => "Đã hủy",
        _ => "",
    }
}
pub const GROUPS: [(&str, &str); 5] = [
    ("info", "Thông tin"),
    ("income", "Thu nhập"),
    ("deduction", "Khấu trừ"),
    ("total", "Tổng"),
    ("employer", "Đơn vị đóng (không trừ vào lương)"),
];
pub const ROLES: [(&str, &str); 8] = [
    ("gross", "Tổng thu nhập"),
    ("taxable", "Thu nhập chịu thuế"),
    ("insurance", "Bảo hiểm bắt buộc người lao động đóng"),
    ("family", "Giảm trừ gia cảnh"),
    ("npt", "Số người phụ thuộc"),
    ("assessable", "Thu nhập tính thuế"),
    ("tax", "Thuế TNCN đã khấu trừ"),
    ("net", "Thực lĩnh (số tiền chuyển khoản)"),
];
pub fn roles_json() -> Value {
    Value::Object(ROLES.iter().map(|(k, v)| (k.to_string(), json!(v))).collect())
}
fn role_fallback(role: &str) -> &'static [&'static str] {
    match role {
        "gross" => &["TONG_THU_NHAP"],
        "taxable" => &["TN_CHIU_THUE", "THU_NHAP_CHIU_THUE"],
        "insurance" => &["BH_BAT_BUOC"],
        "family" => &["GIAM_TRU_GC", "GIAM_TRU_GIA_CANH"],
        "npt" => &["SO_NPT"],
        "assessable" => &["TN_TINH_THUE", "THU_NHAP_TINH_THUE"],
        "tax" => &["THUE", "THUE_TNCN"],
        "net" => &["THUC_LINH"],
        _ => &[],
    }
}
const MAX_ABS: f64 = 1e13;

// ───────────────────────── Quyền: kiểm TRỰC TIẾP tập quyền, KHÔNG cộng '*' ─────────────────────────
pub fn has(u: &User, perm: &str) -> bool {
    u.perms.iter().any(|p| p == perm)
}
pub fn can_manage(u: &User) -> bool {
    has(u, PERM_MANAGE)
}
pub fn can_approve(u: &User) -> bool {
    has(u, PERM_APPROVE)
}
pub fn can_view_all(u: &User) -> bool {
    has(u, PERM_VIEW_ALL)
}
pub fn can_read(u: &User) -> bool {
    can_manage(u) || can_approve(u) || can_view_all(u)
}

pub fn norm_name(s: &str) -> String {
    unaccent(s).chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).collect()
}
pub fn month_label(p: &Value) -> String {
    format!("{:02}/{}", vi(p, "month"), vi(p, "year"))
}
pub fn pad2(n: i64) -> String {
    format!("{n:02}")
}
fn trunc_chars(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
pub fn opt_s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(String::from)
}
pub fn pn(o: &Option<String>) -> P {
    o.as_ref().map_or(P::N, |s| P::S(s.clone()))
}
pub fn parse_obj(s: Option<&str>) -> Map<String, Value> {
    match s.and_then(|x| serde_json::from_str::<Value>(x).ok()) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}
fn robj(v: &Value, k: &str) -> Map<String, Value> {
    parse_obj(v.get(k).and_then(|x| x.as_str()))
}

// ───────────────────────── Đọc số ─────────────────────────
/// `Ok(None)` = trống. Lỗi = thông báo.
pub fn parse_number(raw: &Value, kind: &str) -> Result<Option<f64>, String> {
    let mut s: String = match raw {
        Value::Null => return Ok(None),
        Value::Number(n) => {
            let x = n.as_f64().unwrap_or(f64::NAN);
            if !x.is_finite() {
                return Err("Số không hợp lệ".into());
            }
            if x.abs() > MAX_ABS {
                return Err("Số quá lớn".into());
            }
            return Ok(Some(x));
        }
        Value::String(s) => s.trim().to_string(),
        o => o.to_string().trim().to_string(),
    };
    let raw_s = match raw {
        Value::String(x) => x.clone(),
        o => o.to_string(),
    };
    let not_num = || format!("\"{}\" không phải là số", trunc_chars(&raw_s, 40));
    if s.is_empty() {
        return Ok(None);
    }
    if s.chars().all(|c| c == '-' || c == '–') {
        return Ok(Some(0.0));
    }
    let mut neg = false;
    if s.starts_with('(') && s.ends_with(')') && s.chars().count() >= 2 {
        neg = true;
        s = s.chars().skip(1).take(s.chars().count() - 2).collect();
    }
    s = s.chars().filter(|c| !c.is_whitespace() && *c != '\u{a0}' && *c != '\u{202f}' && *c != '\'').collect();
    let low = s.to_lowercase();
    for suf in ["vnđ", "vnd", "đồng", "dong", "đ", "₫"] {
        if low.ends_with(suf) {
            let cut = low.chars().count() - suf.chars().count();
            s = s.chars().take(cut).collect();
            break;
        }
    }
    if s.starts_with('-') || s.starts_with('−') {
        neg = !neg;
        s = s.chars().skip(1).collect();
    } else if s.starts_with('+') {
        s = s.chars().skip(1).collect();
    }
    let mut pct = false;
    if s.ends_with('%') {
        pct = true;
        s.pop();
    }
    if s.is_empty() || !s.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',') || !s.chars().any(|c| c.is_ascii_digit()) {
        return Err(not_num());
    }
    let last_dot = s.rfind('.');
    let last_comma = s.rfind(',');
    let norm: String;
    if let (Some(d), Some(c)) = (last_dot, last_comma) {
        let (dec, th) = if d > c { ('.', ',') } else { (',', '.') };
        let parts: Vec<&str> = s.split(dec).collect();
        if parts.len() > 2 {
            return Err(format!("\"{}\" không phải là số", raw_s));
        }
        let (int_part, frac) = (parts[0], parts[1]);
        let groups: Vec<&str> = int_part.split(th).collect();
        if groups.iter().skip(1).any(|g| g.len() != 3) || frac.contains(th) {
            return Err(format!("\"{}\" sai dấu phân cách hàng nghìn", raw_s));
        }
        norm = format!("{}.{}", groups.concat(), frac);
    } else if last_dot.is_some() || last_comma.is_some() {
        let sep = if last_comma.is_some() { ',' } else { '.' };
        let parts: Vec<&str> = s.split(sep).collect();
        if parts.len() > 2 {
            if parts.iter().skip(1).any(|g| g.len() != 3) || parts[0].is_empty() {
                return Err(format!("\"{}\" sai dấu phân cách hàng nghìn", raw_s));
            }
            norm = parts.concat();
        } else if kind == "money" && parts[1].len() == 3 && (1..=3).contains(&parts[0].len()) && !pct {
            norm = parts.concat();
        } else {
            norm = format!("{}.{}", if parts[0].is_empty() { "0" } else { parts[0] }, parts[1]);
        }
    } else {
        norm = s.clone();
    }
    let mut v: f64 = norm.parse().map_err(|_| format!("\"{}\" không phải là số", raw_s))?;
    if !v.is_finite() {
        return Err(format!("\"{}\" không phải là số", raw_s));
    }
    if pct {
        v /= 100.0;
    }
    if neg {
        v = -v;
    }
    if v.abs() > MAX_ABS {
        return Err("Số quá lớn".into());
    }
    Ok(Some(F::clean(v)))
}

/// Chuẩn hóa giá trị ô theo kiểu cột → Value (số | chuỗi | null) hoặc lỗi.
pub fn parse_cell(col: &Col, raw: &Value) -> Result<Value, String> {
    if col.kind == "text" {
        let s = match raw {
            Value::Null => String::new(),
            Value::String(s) => s.trim().to_string(),
            o => o.to_string().trim().to_string(),
        };
        if s.chars().count() > 500 {
            return Err(format!("Cột {}: tối đa 500 ký tự", col.name));
        }
        return Ok(if s.is_empty() { Value::Null } else { json!(s) });
    }
    match parse_number(raw, &col.kind) {
        Ok(None) => Ok(Value::Null),
        Ok(Some(v)) => Ok(F::num_json(v)),
        Err(e) => Err(format!("Cột {}: {}", col.name, e)),
    }
}

/// Văn bản tách tab / CSV (phẩy hoặc chấm phẩy), hỗ trợ ngoặc kép. Trả (delimiter, [(line, cells)]).
pub fn parse_delimited(text: &str) -> (String, Vec<(usize, Vec<String>)>) {
    let text = text.trim_start_matches('\u{feff}');
    let first = text.split('\n').map(|l| l.trim_end_matches('\r')).find(|l| !l.trim().is_empty()).unwrap_or("");
    let count = |c: char| first.matches(c).count();
    let delim = if count('\t') > 0 {
        '\t'
    } else if count(';') > count(',') {
        ';'
    } else {
        ','
    };
    let chars: Vec<char> = text.chars().collect();
    let mut rows: Vec<(usize, Vec<String>)> = vec![];
    let (mut row, mut field): (Vec<String>, String) = (vec![], String::new());
    let (mut quoted, mut line, mut row_line) = (false, 1usize, 1usize);
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if quoted {
            if c == '"' {
                if chars.get(i + 1) == Some(&'"') {
                    field.push('"');
                    i += 1;
                } else {
                    quoted = false;
                }
            } else {
                if c == '\n' {
                    line += 1;
                }
                field.push(c);
            }
            i += 1;
            continue;
        }
        if c == '"' && field.is_empty() {
            quoted = true;
        } else if c == delim {
            row.push(std::mem::take(&mut field));
        } else if c == '\r' {
        } else if c == '\n' {
            row.push(std::mem::take(&mut field));
            rows.push((row_line, std::mem::take(&mut row)));
            line += 1;
            row_line = line;
        } else {
            field.push(c);
        }
        i += 1;
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push((row_line, row));
    }
    let d = match delim {
        '\t' => "tab",
        ';' => "semicolon",
        _ => "comma",
    };
    (d.to_string(), rows.into_iter().filter(|(_, cells)| cells.iter().any(|x| !x.trim().is_empty())).collect())
}

// ───────────────────────── Định nghĩa ─────────────────────────
pub fn col_from_value(v: &Value) -> Col {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).map(String::from);
    let truthy = |k: &str| match v.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0) != 0.0,
        Some(Value::String(s)) => !s.is_empty() && s != "0",
        _ => false,
    };
    Col {
        code: s("code").unwrap_or_default(),
        name: s("name").unwrap_or_default(),
        kind: s("kind").unwrap_or_default(),
        grp: s("grp").unwrap_or_default(),
        formula: s("formula").filter(|x| !x.is_empty()),
        source: s("source").filter(|x| !x.is_empty()),
        role: s("role").filter(|x| !x.is_empty()),
        show_on_slip: if truthy("show_on_slip") { 1 } else { 0 },
        note: s("note").filter(|x| !x.is_empty()),
    }
}
pub fn col_to_json(c: &Col) -> Value {
    json!({ "code": c.code, "name": c.name, "kind": c.kind, "grp": c.grp, "formula": c.formula, "source": c.source, "role": c.role, "show_on_slip": c.show_on_slip, "note": c.note })
}
pub fn cst_from_value(v: &Value) -> Cst {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).map(String::from);
    let value = match v.get("value") {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(t)) => t.trim().parse().unwrap_or(0.0),
        _ => 0.0,
    };
    Cst { code: s("code").unwrap_or_default(), name: s("name").unwrap_or_default(), value, source: s("source").filter(|x| !x.is_empty()), note: s("note").filter(|x| !x.is_empty()) }
}
pub fn cst_to_json(c: &Cst) -> Value {
    json!({ "code": c.code, "name": c.name, "value": F::num_json(c.value), "source": c.source, "note": c.note })
}

#[derive(Clone, Debug, Default)]
pub struct Def {
    pub columns: Vec<Col>,
    pub constants: Vec<Cst>,
    pub tax: Option<Value>,
    pub cfg_date: Option<String>,
}
impl Def {
    pub fn to_json(&self) -> Value {
        json!({
            "columns": self.columns.iter().map(col_to_json).collect::<Vec<_>>(),
            "constants": self.constants.iter().map(cst_to_json).collect::<Vec<_>>(),
            "tax": self.tax, "cfg_date": self.cfg_date,
        })
    }
    pub fn col(&self, code: &str) -> Option<&Col> {
        self.columns.iter().find(|c| c.code == code)
    }
    pub fn has_sources(&self) -> bool {
        self.columns.iter().any(|c| c.source.is_some()) || self.constants.iter().any(|c| c.source.is_some())
    }
    pub fn tax_brackets(&self) -> Option<Vec<Bracket>> {
        self.tax.as_ref().and_then(|t| t.get("brackets")).filter(|b| b.is_array()).map(F::brackets_from)
    }
}
pub fn def_of(p: &Value) -> Def {
    let d: Value = p.get("def_json").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str(s).ok()).unwrap_or(json!({}));
    Def {
        columns: d["columns"].as_array().map(|a| a.iter().map(col_from_value).collect()).unwrap_or_default(),
        constants: d["constants"].as_array().map(|a| a.iter().map(cst_from_value).collect()).unwrap_or_default(),
        tax: d.get("tax").filter(|t| t["brackets"].is_array()).cloned(),
        cfg_date: d["cfg_date"].as_str().map(String::from),
    }
}
pub fn compile_def(def: &Def) -> Compiled {
    F::compile(&def.columns, &def.constants, &norm_name)
}
pub fn period_date(p: &Value) -> String {
    format!("{}-{:02}-01", vi(p, "year"), vi(p, "month"))
}
/// Biểu thuế của kỳ (kỳ cũ chưa chụp thì lấy theo cấu hình tại tháng của kỳ).
pub async fn env_of(db: &SqlitePool, p: &Value, def: &Def) -> Option<Vec<Bracket>> {
    if let Some(b) = def.tax_brackets() {
        return Some(b);
    }
    cfg::resolve(db, &period_date(p)).await.tax.map(|t| F::brackets_from(&t["brackets"]))
}

// ───────────────────────── Mẫu bảng lương ─────────────────────────
pub async fn get_template(db: &SqlitePool, id: i64) -> Option<Value> {
    one(db, "SELECT * FROM pr_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await
}
pub async fn template_columns(db: &SqlitePool, tid: i64) -> Vec<Value> {
    all(db, "SELECT * FROM pr_columns WHERE template_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(tid)]).await
}
pub async fn template_constants(db: &SqlitePool, tid: i64) -> Vec<Value> {
    all(db, "SELECT * FROM pr_constants WHERE template_id = ? AND deleted_at IS NULL ORDER BY sort_order, id", &[P::I(tid)]).await
}
pub async fn snapshot_template(db: &SqlitePool, tid: i64) -> Def {
    Def {
        columns: template_columns(db, tid).await.iter().map(col_from_value).collect(),
        constants: template_constants(db, tid).await.iter().map(cst_from_value).collect(),
        tax: None,
        cfg_date: None,
    }
}

pub fn valid_source(source: &str, for_constant: bool) -> bool {
    if source.is_empty() {
        return true;
    }
    let ok_shape = {
        let id = |s: &str, min: usize, max: usize, up: bool| {
            s.len() >= min
                && s.len() <= max
                && s.chars().next().is_some_and(|c| if up { c.is_ascii_uppercase() || c == '_' } else { c.is_ascii_lowercase() })
                && s.chars().all(|c| if up { c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_' } else { c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' })
        };
        if let Some(r) = source.strip_prefix("hrm.") {
            id(r, 1, 41, false)
        } else if let Some(r) = source.strip_prefix("att.") {
            r.len() >= 2 && r.len() <= 30 && r.chars().all(|c| c.is_ascii_lowercase() || c == '_')
        } else if source == "adv.total" || source == "src.months" {
            true
        } else if let Some(r) = source.strip_prefix("cfg.") {
            r.len() >= 2 && r.len() <= 40 && r.chars().all(|c| c.is_ascii_lowercase() || c == '_')
        } else if let Some(r) = source.strip_prefix("sum:") {
            id(r, 1, 30, true)
        } else {
            false
        }
    };
    if !ok_shape {
        return false;
    }
    if for_constant {
        return source.strip_prefix("cfg.").is_some_and(|k| cfg::item_by_key(k).is_some());
    }
    if let Some(k) = source.strip_prefix("cfg.") {
        return cfg::item_by_key(k).is_some();
    }
    if source.starts_with("att.") {
        return ATT_FIELDS.iter().any(|(k, _)| *k == source);
    }
    true
}

pub const ATT_FIELDS: [(&str, &str); 17] = [
    ("att.standard_days", "Ngày công chuẩn của tháng"),
    ("att.work_days", "Ngày công thực tế"),
    // Dòng 616: nguồn theo LỊCH CA và LÀM VIỆC THEO GIỜ — người hưởng lương theo giờ không tính
    // được bằng ngày công, phải lấy thẳng số giờ.
    ("att.standard_hours", "Giờ công chuẩn của tháng (theo lịch ca)"),
    ("att.work_hours", "Giờ công thực tế"),
    ("att.paid_leave_hours", "Giờ nghỉ có hưởng lương"),
    ("att.paid_leave_days", "Ngày nghỉ có hưởng lương"),
    ("att.unpaid_leave_days", "Ngày nghỉ không hưởng lương"),
    ("att.ot_normal", "Giờ làm thêm ngày thường"),
    ("att.ot_weekend", "Giờ làm thêm ngày nghỉ hằng tuần"),
    ("att.ot_holiday", "Giờ làm thêm ngày lễ, tết"),
    ("att.ot_night", "Giờ làm thêm ban đêm"),
    ("att.ot_weighted", "Giờ làm thêm quy đổi (đã nhân hệ số)"),
    ("att.late_count", "Số lần đi muộn"),
    ("att.late_minutes", "Số phút đi muộn"),
    ("att.ot_comp_hours", "Giờ làm thêm đổi nghỉ bù"),
    ("att.business_days", "Ngày đi công tác"),
    ("att.absent_days", "Số ngày nghỉ không phép"),
];
pub fn att_value(key: &str, r: &Value) -> Option<f64> {
    let g = |v: &Value| -> Option<f64> {
        match v {
            Value::Number(n) => n.as_f64(),
            Value::String(s) if !s.is_empty() => s.parse().ok(),
            _ => None,
        }
    };
    match key {
        "att.standard_days" => g(&r["standard_days"]),
        "att.work_days" => g(&r["work_days"]),
        "att.paid_leave_days" => g(&r["paid_leave_days"]),
        "att.unpaid_leave_days" => g(&r["unpaid_leave_days"]),
        "att.ot_normal" => g(&r["ot_hours"]["normal"]),
        "att.ot_weekend" => g(&r["ot_hours"]["weekend"]),
        "att.ot_holiday" => g(&r["ot_hours"]["holiday"]),
        "att.ot_night" => g(&r["ot_hours"]["night"]),
        "att.ot_weighted" => g(&r["ot_hours_weighted"]),
        "att.late_count" => g(&r["late_count"]),
        "att.late_minutes" => g(&r["late_minutes"]),
        "att.standard_hours" => g(&r["standard_hours"]),
        "att.work_hours" => g(&r["work_hours"]),
        "att.paid_leave_hours" => g(&r["paid_leave_hours"]),
        "att.ot_comp_hours" => g(&r["ot_comp_hours"]),
        "att.business_days" => g(&r["business_days"]),
        "att.absent_days" => g(&r["absent_days"]),
        _ => None,
    }
}

/// Kiểm tra bổ sung ngoài công thức: nguồn dữ liệu, vai trò.
pub fn check_extras(def: &Def) -> Vec<F::CompileErr> {
    let mut errors = vec![];
    let mut roles: HashMap<String, String> = HashMap::new();
    let mut e = |code: &str, field: &str, message: String| errors.push(F::CompileErr { code: code.into(), field: field.into(), message });
    for c in &def.columns {
        if let Some(src) = &c.source {
            if !valid_source(src, false) {
                e(&c.code, "source", format!("Cột {}: nguồn dữ liệu \"{}\" không hợp lệ", c.code, src));
            } else if c.kind == "text" {
                e(&c.code, "source", format!("Cột văn bản {} không lấy dữ liệu hệ thống được", c.code));
            }
            if src.strip_prefix("sum:").is_some_and(|x| x == c.code) {
                e(&c.code, "source", format!("Cột {}: mã cột cần cộng là mã cột của kỳ nguồn", c.code));
            }
        }
        if let Some(role) = &c.role {
            if !ROLES.iter().any(|(k, _)| k == role) {
                e(&c.code, "role", format!("Cột {}: vai trò không hợp lệ", c.code));
            } else if let Some(o) = roles.get(role) {
                let label = ROLES.iter().find(|(k, _)| k == role).map_or("", |(_, v)| *v);
                e(&c.code, "role", format!("Vai trò \"{}\" đã gán cho cột {}", label, o));
            } else {
                roles.insert(role.clone(), c.code.clone());
            }
            if c.kind == "text" {
                e(&c.code, "role", format!("Cột văn bản {} không gán vai trò được", c.code));
            }
        }
    }
    for c in &def.constants {
        if let Some(src) = &c.source {
            if !valid_source(src, true) {
                e(&c.code, "source", format!("Hằng số {}: liên kết cấu hình không hợp lệ", c.code));
            }
        }
    }
    errors
}

/// Hằng số liên kết cấu hình lấy giá trị theo ngày; đồng thời chụp biểu thuế.
pub async fn apply_config_constants(db: &SqlitePool, def: &mut Def, date: &str) {
    let res = cfg::resolve(db, date).await;
    for c in def.constants.iter_mut() {
        if let Some(k) = c.source.as_deref().and_then(|s| s.strip_prefix("cfg.")) {
            if let Some(v) = res.value(k) {
                c.value = v;
            }
        }
    }
    def.tax = res.tax;
    def.cfg_date = Some(date.to_string());
}

// ───────────────────────── Kỳ lương ─────────────────────────
pub async fn get_period(db: &SqlitePool, id: i64) -> Option<Value> {
    one(db, "SELECT p.*, t.name AS template_name FROM pr_periods p LEFT JOIN pr_templates t ON t.id = p.template_id WHERE p.id = ? AND p.deleted_at IS NULL", &[P::I(id)]).await
}
pub async fn load_period(db: &SqlitePool, id: i64) -> R<Value> {
    get_period(db, id).await.ok_or_else(|| notf("Không tìm thấy kỳ lương"))
}
pub fn kind_of(p: &Value) -> String {
    opt_s(p, "kind").unwrap_or_else(|| "monthly".into())
}

#[derive(Clone, Debug)]
pub struct Row {
    pub id: i64,
    pub user_id: i64,
    pub username: Value,
    pub full_name: String,
    pub title: Value,
    pub department_id: Value,
    pub department_name: Value,
    pub data: Map<String, Value>,
    pub calc: Map<String, Value>,
    pub errors: Map<String, Value>,
    pub warnings: Map<String, Value>,
}
impl Row {
    pub fn to_json(&self) -> Value {
        json!({
            "id": self.id, "user_id": self.user_id, "username": self.username, "full_name": self.full_name, "title": self.title,
            "department_id": self.department_id, "department_name": self.department_name,
            "data": self.data, "calc": self.calc, "errors": self.errors, "warnings": self.warnings,
        })
    }
}
pub fn row_out(r: &Value) -> Row {
    Row {
        id: vi(r, "id"),
        user_id: vi(r, "user_id"),
        username: r.get("username").cloned().unwrap_or(Value::Null),
        full_name: vs(r, "full_name"),
        title: r.get("title").cloned().unwrap_or(Value::Null),
        department_id: r.get("department_id").cloned().unwrap_or(Value::Null),
        department_name: r.get("department_name").cloned().unwrap_or(Value::Null),
        data: robj(r, "data"),
        calc: robj(r, "calc"),
        errors: robj(r, "errors"),
        warnings: robj(r, "warnings"),
    }
}
pub async fn period_rows(db: &SqlitePool, pid: i64) -> Vec<Row> {
    all(
        db,
        "SELECT r.* FROM pr_rows r LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN users u ON u.id = r.user_id \
         WHERE r.period_id = ? AND r.deleted_at IS NULL \
         ORDER BY COALESCE(d.sort_order, 9999), COALESCE(r.department_name, 'zzz'), COALESCE(r.department_id, 0), COALESCE(u.sort_order, 100), r.full_name",
        &[P::I(pid)],
    )
    .await
    .iter()
    .map(row_out)
    .collect()
}
pub fn value_of(def: &Def, row: &Row, code: &str) -> Value {
    let Some(col) = def.col(code) else { return Value::Null };
    let v = if col.formula.is_some() { row.calc.get(code) } else { row.data.get(code) };
    v.cloned().unwrap_or(Value::Null)
}
pub fn value_num(def: &Def, row: &Row, code: &str) -> Option<f64> {
    value_of(def, row, code).as_f64()
}
/// Mã cột giữ vai trò `role` (hoặc mã quen thuộc với mẫu cũ).
pub fn role_code(def: &Def, role: &str) -> Option<String> {
    if let Some(c) = def.columns.iter().find(|x| x.role.as_deref() == Some(role)) {
        return Some(c.code.clone());
    }
    for code in role_fallback(role) {
        if def.columns.iter().any(|y| y.code == *code && y.kind != "text") && !def.columns.iter().any(|z| z.role.as_deref() == Some(role)) {
            return Some((*code).to_string());
        }
    }
    None
}

pub async fn recompute_row(db: &SqlitePool, compiled: &Compiled, row_id: i64, data: &Map<String, Value>, tax: Option<&[Bracket]>) -> R<(Map<String, Value>, Map<String, Value>)> {
    let (calc, errors) = F::compute_row(compiled, data, tax);
    run(
        db,
        "UPDATE pr_rows SET data = ?, calc = ?, errors = ?, updated_at = ? WHERE id = ?",
        &[P::S(Value::Object(data.clone()).to_string()), P::S(Value::Object(calc.clone()).to_string()), if errors.is_empty() { P::N } else { P::S(Value::Object(errors.clone()).to_string()) }, P::S(now_str()), P::I(row_id)],
    )
    .await?;
    Ok((calc, errors))
}
pub async fn recompute_all(db: &SqlitePool, p: &Value) -> R<()> {
    let def = def_of(p);
    let compiled = compile_def(&def);
    if !compiled.ok {
        return Err(bad(compiled.errors[0].message.clone()));
    }
    let tax = env_of(db, p, &def).await;
    for r in all(db, "SELECT id, data FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(vi(p, "id"))]).await {
        recompute_row(db, &compiled, vi(&r, "id"), &robj(&r, "data"), tax.as_deref()).await?;
    }
    Ok(())
}

pub fn totals(def: &Def, rows: &[Row]) -> Value {
    let codes: Vec<&str> = def.columns.iter().filter(|c| c.kind == "money" || c.kind == "number").map(|c| c.code.as_str()).collect();
    let mut order: Vec<i64> = vec![];
    let mut depts: HashMap<i64, (Value, Value, i64, Map<String, Value>)> = HashMap::new();
    let (mut all_count, mut all_sums) = (0i64, Map::<String, Value>::new());
    let add = |m: &mut Map<String, Value>, code: &str, v: f64| {
        let cur = m.get(code).and_then(|x| x.as_f64()).unwrap_or(0.0);
        m.insert(code.to_string(), F::num_json(F::clean(cur + v)));
    };
    for r in rows {
        let key = r.department_id.as_i64().unwrap_or(0);
        if !depts.contains_key(&key) {
            order.push(key);
            let name = r.department_name.as_str().filter(|s| !s.is_empty()).map_or(json!("Chưa xếp phòng"), |s| json!(s));
            let id = if key == 0 { Value::Null } else { json!(key) };
            depts.insert(key, (id, name, 0, Map::new()));
        }
        let d = depts.get_mut(&key).unwrap();
        d.2 += 1;
        all_count += 1;
        for code in &codes {
            if let Some(v) = value_num(def, r, code) {
                add(&mut d.3, code, v);
                add(&mut all_sums, code, v);
            }
        }
    }
    let departments: Vec<Value> = order.iter().map(|k| { let d = &depts[k]; json!({ "department_id": d.0, "department_name": d.1, "count": d.2, "sums": d.3 }) }).collect();
    json!({ "departments": departments, "all": { "count": all_count, "sums": all_sums } })
}

pub async fn add_rows(db: &SqlitePool, p: &Value, user_ids: &[i64], compiled: &Compiled, tax: Option<&[Bracket]>) -> R<i64> {
    let pid = vi(p, "id");
    let mut added = 0;
    let t = now_str();
    let mut seen = HashSet::new();
    for uid in user_ids.iter().copied().filter(|x| *x != 0) {
        if !seen.insert(uid) {
            continue;
        }
        if one(db, "SELECT 1 AS x FROM pr_rows WHERE period_id = ? AND user_id = ? AND deleted_at IS NULL", &[P::I(pid), P::I(uid)]).await.is_some() {
            continue;
        }
        let Some(u) = one(
            db,
            "SELECT u.id, u.username, u.full_name, u.title, u.department_id, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.id = ? AND u.deleted_at IS NULL",
            &[P::I(uid)],
        )
        .await
        else {
            continue;
        };
        let (calc, errors) = F::compute_row(compiled, &Map::new(), tax);
        run(
            db,
            "INSERT INTO pr_rows (period_id, user_id, username, full_name, title, department_id, department_name, data, calc, errors, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)",
            &[
                P::I(pid), P::I(vi(&u, "id")), pn(&opt_s(&u, "username")), pn(&opt_s(&u, "full_name")), pn(&opt_s(&u, "title")),
                u.get("department_id").and_then(|x| x.as_i64()).map_or(P::N, P::I), pn(&opt_s(&u, "department_name")),
                P::S(Value::Object(calc).to_string()), if errors.is_empty() { P::N } else { P::S(Value::Object(errors).to_string()) }, P::S(t.clone()), P::S(t.clone()),
            ],
        )
        .await?;
        added += 1;
    }
    Ok(added)
}
pub async fn active_staff_ids(db: &SqlitePool) -> Vec<i64> {
    all(db, "SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND lower(username) <> 'admin' ORDER BY sort_order, full_name", &[]).await.iter().map(|r| vi(r, "id")).collect()
}
pub async fn log(db: &SqlitePool, pid: i64, uid: i64, action: &str, text: &str) {
    let _ = run(db, "INSERT INTO pr_logs (period_id, user_id, action, text, created_at) VALUES (?, ?, ?, ?, ?)", &[P::I(pid), P::I(uid), P::S(action.into()), P::S(trunc_chars(text, 1000)), P::S(now_str())]).await;
}
pub fn sync_info(p: &Value) -> Value {
    let s = robj(p, "sync_json");
    if s.contains_key("at") && !s["at"].is_null() { Value::Object(s) } else { Value::Null }
}
pub fn source_ids(p: &Value) -> Vec<i64> {
    p.get("sources_json").and_then(|x| x.as_str()).and_then(|s| serde_json::from_str::<Vec<Value>>(s).ok()).map(|a| a.iter().filter_map(|x| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok()))).filter(|x| *x != 0).collect()).unwrap_or_default()
}

pub async fn setting(db: &SqlitePool, key: &str) -> Option<Value> {
    let s: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(db).await.ok().flatten();
    s.map(|x| serde_json::from_str::<Value>(&x).unwrap_or(Value::String(x)))
}
pub async fn org(db: &SqlitePool) -> Value {
    let g = |v: Option<Value>, d: &str| v.and_then(|x| x.as_str().map(String::from)).filter(|s| !s.is_empty()).unwrap_or_else(|| d.to_string());
    json!({
        "name": g(setting(db, "org.name").await, platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH),
        "parent": g(setting(db, "org.parent").await, platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH),
    })
}

/// Phiếu lương của một người: chỉ các cột "hiện trên phiếu". Không chứa dữ liệu của người khác.
pub async fn slip_for(db: &SqlitePool, p: &Value, row: &Row) -> Value {
    let def = def_of(p);
    let groups: Vec<Value> = GROUPS
        .iter()
        .map(|(g, label)| {
            let items: Vec<Value> = def
                .columns
                .iter()
                .filter(|c| c.grp == *g && c.show_on_slip != 0)
                .map(|c| json!({ "code": c.code, "name": c.name, "kind": c.kind, "value": value_of(&def, row, &c.code), "error": row.errors.get(&c.code).cloned().unwrap_or(Value::Null) }))
                .collect();
            json!({ "grp": g, "label": label, "items": items })
        })
        .filter(|g| g["items"].as_array().is_some_and(|a| !a.is_empty()))
        .collect();
    let net_code = role_code(&def, "net");
    let net_val = net_code.as_deref().and_then(|c| value_num(&def, row, c));
    let net = match (net_code, net_val) {
        (Some(c), Some(v)) => json!({ "code": c, "name": def.col(&c).map(|x| x.name.clone()), "value": F::num_json(v), "words": words::so_tien_bang_chu(v) }),
        _ => Value::Null,
    };
    json!({
        "period": { "id": p["id"], "name": p["name"], "month": p["month"], "year": p["year"], "status": p["status"], "sent_at": p["sent_at"], "kind": kind_of(p) },
        "person": { "user_id": row.user_id, "username": row.username, "full_name": row.full_name, "title": row.title, "department_name": row.department_name },
        "groups": groups, "net": net, "org": org(db).await,
    })
}

// ───────────────────────── Bảng tham chiếu (hồ sơ nhân sự, chuyển khoản, MST) ─────────────────────────
pub async fn table_cols(db: &SqlitePool, name: &str) -> Vec<(String, String)> {
    if one(db, "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", &[P::S(name.into())]).await.is_none() {
        return vec![];
    }
    // Tên bảng là hằng số trong mã, không lấy từ người dùng.
    all(db, &format!("PRAGMA table_info({name})"), &[]).await.iter().map(|c| (vs(c, "name"), vs(c, "type").to_uppercase())).collect()
}
pub async fn table_exists(db: &SqlitePool, name: &str) -> bool {
    one(db, "SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", &[P::S(name.into())]).await.is_some()
}
fn in_list(n: usize) -> String {
    vec!["?"; n].join(",")
}
pub async fn bank_accounts(db: &SqlitePool, ids: &[i64]) -> HashMap<i64, (String, String)> {
    let mut out = HashMap::new();
    let ids: Vec<i64> = ids.iter().copied().filter(|x| *x != 0).collect::<BTreeSet<_>>().into_iter().collect();
    for chunk in ids.chunks(400) {
        let sql = format!("SELECT user_id, bank_account, bank_name FROM hrm_profiles WHERE user_id IN ({})", in_list(chunk.len()));
        for r in all(db, &sql, &chunk.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await {
            out.insert(vi(&r, "user_id"), (vs(&r, "bank_account").trim().to_string(), vs(&r, "bank_name").trim().to_string()));
        }
    }
    out
}
#[allow(dead_code)]
pub async fn tax_ids(db: &SqlitePool, ids: &[i64]) -> HashMap<i64, (String, String)> {
    let mut out = HashMap::new();
    let cols: HashSet<String> = table_cols(db, "hrm_profiles").await.into_iter().map(|c| c.0).collect();
    let ids: Vec<i64> = ids.iter().copied().filter(|x| *x != 0).collect::<BTreeSet<_>>().into_iter().collect();
    if ids.is_empty() || !cols.contains("tax_code") {
        return out;
    }
    let id_col = if cols.contains("id_number") { ", id_number" } else { "" };
    for chunk in ids.chunks(400) {
        let sql = format!("SELECT user_id, tax_code{id_col} FROM hrm_profiles WHERE user_id IN ({})", in_list(chunk.len()));
        for r in all(db, &sql, &chunk.iter().map(|x| P::I(*x)).collect::<Vec<_>>()).await {
            out.insert(vi(&r, "user_id"), (vs(&r, "tax_code").trim().to_string(), vs(&r, "id_number").trim().to_string()));
        }
    }
    out
}

// ───────────────────────── Nhập dữ liệu dán từ Excel / CSV ─────────────────────────
pub struct ImportRow {
    pub line: usize,
    pub username: String,
    pub user_id: Option<i64>,
    pub full_name: Option<String>,
    pub in_period: bool,
    pub values: Map<String, Value>,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}
pub struct Analysis {
    pub delimiter: String,
    pub headers: Vec<Value>,
    pub rows: Vec<ImportRow>,
    pub columns: Vec<String>,
}
impl Analysis {
    pub fn valid(&self) -> usize {
        self.rows.iter().filter(|r| r.errors.is_empty()).count()
    }
    pub fn invalid(&self) -> usize {
        self.rows.len() - self.valid()
    }
    pub fn to_json(&self) -> Value {
        let valid: Vec<&ImportRow> = self.rows.iter().filter(|r| r.errors.is_empty()).collect();
        json!({
            "delimiter": self.delimiter, "headers": self.headers,
            "rows": self.rows.iter().map(|r| json!({
                "line": r.line, "username": r.username, "user_id": r.user_id, "full_name": r.full_name, "in_period": r.in_period,
                "values": r.values, "errors": r.errors, "warnings": r.warnings,
            })).collect::<Vec<_>>(),
            "columns": self.columns, "valid": valid.len(), "invalid": self.rows.len() - valid.len(),
            "new_people": valid.iter().filter(|r| !r.in_period).count(),
        })
    }
}

pub async fn analyze_import(db: &SqlitePool, p: &Value, text: &Value) -> R<Analysis> {
    let text = text.as_str().unwrap_or("");
    if text.trim().is_empty() {
        return Err(bad("Chưa có dữ liệu để nhập"));
    }
    if text.len() > 3 * 1024 * 1024 {
        return Err(bad("Dữ liệu quá lớn (tối đa 3 MB)"));
    }
    let def = def_of(p);
    let (delimiter, rows) = parse_delimited(text);
    if rows.len() < 2 {
        return Err(bad("Cần ít nhất 2 dòng: dòng tiêu đề và một dòng dữ liệu"));
    }
    if rows.len() > 3001 {
        return Err(bad("Tối đa 3.000 dòng mỗi lần nhập"));
    }
    let mut by_key: HashMap<String, &Col> = HashMap::new();
    for c in &def.columns {
        by_key.insert(norm_name(&c.code), c);
        by_key.insert(norm_name(&c.name), c);
    }
    const ID_H: [&str; 8] = ["tendangnhap", "taikhoan", "username", "user", "tendn", "login", "matk", "tentaikhoan"];
    const NAME_H: [&str; 5] = ["hovaten", "hoten", "fullname", "hotennhanvien", "hovatennhanvien"];
    const IGN_H: [&str; 8] = ["stt", "tt", "sott", "phong", "phongban", "donvi", "chucdanh", "chucvu"];
    let head = &rows[0].1;
    // (status, code, name)
    let mut hs: Vec<(String, Option<String>, Option<String>)> = head
        .iter()
        .map(|h| {
            let n = norm_name(h);
            if n.is_empty() {
                return ("ignored".into(), None, None);
            }
            if ID_H.contains(&n.as_str()) {
                return ("username".into(), None, None);
            }
            if NAME_H.contains(&n.as_str()) {
                return ("fullname".into(), None, None);
            }
            if let Some(c) = by_key.get(&n) {
                return (if c.formula.is_some() { "formula" } else { "column" }.into(), Some(c.code.clone()), Some(c.name.clone()));
            }
            if IGN_H.contains(&n.as_str()) {
                return ("ignored".into(), None, None);
            }
            ("unknown".into(), None, None)
        })
        .collect();
    let id_idx = hs.iter().position(|h| h.0 == "username").ok_or_else(|| bad("Dòng tiêu đề phải có cột \"Tên đăng nhập\" để khớp người"))?;
    let name_idx = hs.iter().position(|h| h.0 == "fullname");
    let mut seen_codes = HashSet::new();
    for h in hs.iter_mut() {
        if h.0 != "column" {
            continue;
        }
        if !seen_codes.insert(h.1.clone().unwrap_or_default()) {
            h.0 = "duplicate".into();
        }
    }
    let mapped: Vec<usize> = hs.iter().enumerate().filter(|(_, h)| h.0 == "column").map(|(i, _)| i).collect();
    if mapped.is_empty() {
        return Err(bad("Không nhận diện được cột dữ liệu nào. Tiêu đề cột phải trùng mã hoặc tên cột của mẫu bảng lương."));
    }
    let headers: Vec<Value> = hs
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let mut o = json!({ "index": i, "text": head[i], "status": h.0 });
            if let Some(c) = &h.1 {
                o["code"] = json!(c);
                o["name"] = json!(h.2);
            }
            o
        })
        .collect();
    let users: HashMap<String, Value> = all(db, "SELECT id, username, full_name, status FROM users WHERE deleted_at IS NULL", &[]).await.into_iter().map(|u| (vs(&u, "username").to_lowercase(), u)).collect();
    let in_period: HashSet<i64> = all(db, "SELECT user_id FROM pr_rows WHERE period_id = ? AND deleted_at IS NULL", &[P::I(vi(p, "id"))]).await.iter().map(|r| vi(r, "user_id")).collect();
    let mut seen_users: HashMap<i64, usize> = HashMap::new();
    let mut out = vec![];
    for (line, cells) in rows.iter().skip(1) {
        let (mut errors, mut warnings) = (vec![], vec![]);
        let cell = |i: usize| cells.get(i).map(String::as_str).unwrap_or("");
        let username = cell(id_idx).trim().to_string();
        let u = if username.is_empty() { None } else { users.get(&username.to_lowercase()) };
        if username.is_empty() {
            errors.push("Thiếu tên đăng nhập".to_string());
        } else if u.is_none() {
            errors.push(format!("Không có tài khoản \"{}\"", trunc_chars(&username, 50)));
        } else if vs(u.unwrap(), "status") != "active" {
            errors.push("Tài khoản đã ngừng hoạt động".to_string());
        }
        if let Some(u) = u {
            let uid = vi(u, "id");
            if let Some(l) = seen_users.get(&uid) {
                errors.push(format!("Trùng người với dòng {l}"));
            } else {
                seen_users.insert(uid, *line);
            }
            if let Some(ni) = name_idx {
                let given = cell(ni).trim();
                if !given.is_empty() && norm_name(given) != norm_name(&vs(u, "full_name")) {
                    warnings.push(format!("Họ tên \"{}\" khác hồ sơ \"{}\"", trunc_chars(given, 60), vs(u, "full_name")));
                }
            }
        }
        let mut values = Map::new();
        for &i in &mapped {
            let code = hs[i].1.clone().unwrap_or_default();
            let Some(col) = def.col(&code) else { continue };
            let raw = cells.get(i).map_or(Value::Null, |s| json!(s));
            match parse_cell(col, &raw) {
                Ok(v) => {
                    values.insert(code, v);
                }
                Err(e) => errors.push(e),
            }
        }
        if cells.len() > head.len() && cells[head.len()..].iter().any(|x| !x.trim().is_empty()) {
            warnings.push("Dòng có nhiều ô hơn dòng tiêu đề, phần thừa bị bỏ qua".into());
        }
        out.push(ImportRow {
            line: *line, username, user_id: u.map(|x| vi(x, "id")), full_name: u.map(|x| vs(x, "full_name")),
            in_period: u.is_some_and(|x| in_period.contains(&vi(x, "id"))), values, errors, warnings,
        });
    }
    let columns = mapped.iter().filter_map(|&i| hs[i].1.clone()).collect();
    Ok(Analysis { delimiter, headers, rows: out, columns })
}
