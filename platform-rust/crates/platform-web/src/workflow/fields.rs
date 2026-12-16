//! Biểu mẫu trường động của mẫu quy trình (port `server/modules/workflow/fields.js`).

use super::kit::{self, list, num, st, text_of, truthy};
use super::{bad, int, Db, R};
use crate::tables_svc::unaccent;
use serde_json::{json, Map, Value};
use std::collections::HashSet;

pub const NO_INPUT: &[&str] = &["title", "formula"];
const RESERVED: &[&str] = &["title", "description", "followers", "file_ids", "urgent"];

pub fn field_types() -> Value {
    json!({
        "text": "Văn bản ngắn", "textarea": "Đoạn văn bản", "richtext": "Văn bản có định dạng",
        "int": "Số nguyên", "float": "Số thập phân", "number": "Số", "currency": "Tiền tệ (đồng)", "money": "Số tiền (đồng)",
        "date": "Ngày", "datetime": "Ngày giờ", "select": "Chọn một", "select_multi": "Chọn nhiều", "checkbox": "Ô đánh dấu (có/không)",
        "user": "Chọn một người", "users": "Chọn nhiều người", "file": "Tệp đính kèm", "title": "Tiêu đề nhóm (không nhập)",
        "table": "Bảng (nhiều dòng)", "formula": "Công thức (tự tính)", "table_ref": "Từ bảng dữ liệu"
    })
}
pub fn norm_label(s: &str) -> String {
    let t: String = unaccent(s).to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' }).collect();
    t.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
fn ids(v: Option<&Value>) -> Vec<i64> {
    let mut seen = HashSet::new();
    v.and_then(Value::as_array).into_iter().flatten().filter_map(int).filter(|n| *n > 0 && seen.insert(*n)).collect()
}

/// Chuẩn hóa định nghĩa trường do người quản trị thiết kế.
pub fn norm_fields(raw: &Value, step_keys: &HashSet<String>) -> R<Vec<Value>> {
    let parsed: Value = match raw {
        Value::Null => return Ok(vec![]),
        Value::String(s) => serde_json::from_str(s).map_err(|_| bad("Biểu mẫu không hợp lệ"))?,
        o => o.clone(),
    };
    let arr = parsed.as_array().ok_or_else(|| bad("Biểu mẫu không hợp lệ"))?;
    if arr.len() > 250 {
        return Err(bad("Biểu mẫu tối đa 250 trường"));
    }
    let mut keys = HashSet::new();
    let mut out = vec![];
    for (i, f) in arr.iter().enumerate() {
        let label = cut(st(f, "label").trim(), 200);
        if label.is_empty() {
            return Err(bad(format!("Trường thứ {} chưa có tên", i + 1)));
        }
        let key = st(f, "key").trim().to_lowercase();
        if key.len() > 40 || !key.starts_with(|c: char| c.is_ascii_lowercase()) || !key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') {
            return Err(bad(format!("Mã trường của \"{label}\" không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)")));
        }
        if RESERVED.contains(&key.as_str()) {
            return Err(bad(format!("Mã trường \"{key}\" trùng tên dành riêng của hệ thống")));
        }
        if !keys.insert(key.clone()) {
            return Err(bad(format!("Mã trường \"{key}\" bị trùng")));
        }
        let ty = if field_types().get(st(f, "type")).is_some() { st(f, "type") } else { "text" };
        let stage = st(f, "stage_key").trim().to_string();
        if !stage.is_empty() && !step_keys.contains(&stage) {
            return Err(bad(format!("Trường \"{label}\" gắn với bước không còn tồn tại")));
        }
        let io = if stage.is_empty() { "" } else if st(f, "io") == "input" { "input" } else { "output" };
        let mut o = json!({ "key": key, "label": label, "type": ty, "required": !NO_INPUT.contains(&ty) && truthy(f.get("required")), "stage_key": stage, "io": io });
        if truthy(f.get("help")) {
            o["help"] = json!(cut(text_of(&f["help"]).trim(), 300));
        }
        match ty {
            "select" | "select_multi" => {
                let opts = kit::options_of(f.get("options"), &['\n']);
                if opts.is_empty() {
                    return Err(bad(format!("Trường \"{label}\" cần ít nhất một lựa chọn")));
                }
                o["options"] = json!(opts);
            }
            "table" => {
                o["columns"] = json!(kit::norm_columns(f.get("columns"), &label).map_err(bad)?);
                if let Some(mr) = f.get("max_rows").and_then(int).filter(|x| *x > 0) {
                    o["max_rows"] = json!(mr.min(500));
                }
            }
            "formula" => {
                let fx = cut(st(f, "formula").trim(), 500);
                if fx.is_empty() {
                    return Err(bad(format!("Trường công thức \"{label}\" chưa có công thức")));
                }
                o["formula"] = json!(fx);
                let money = st(f, "format") == "money";
                o["format"] = json!(if money { "money" } else { "number" });
                if let Some(d) = f.get("decimals").and_then(int).filter(|d| !money && (0..=6).contains(d)) {
                    o["decimals"] = json!(d);
                }
            }
            "table_ref" => {
                let tid = cut(text_of(&f.get("table_id").cloned().unwrap_or(Value::Null)).trim(), 60);
                if tid.is_empty() {
                    return Err(bad(format!("Trường \"{label}\" cần chọn bảng dữ liệu nguồn")));
                }
                o["table_id"] = json!(tid);
                if truthy(f.get("table_name")) {
                    o["table_name"] = json!(cut(&text_of(&f["table_name"]), 200));
                }
            }
            _ => {}
        }
        // Bảo mật trường: chỉ người chỉ định hoặc người xử lý các bước chỉ định được xem / sửa.
        if let Some(sec) = f.get("secure").filter(|s| s.is_object() && ty != "title" && ty != "file") {
            let users: Vec<i64> = ids(sec.get("users")).into_iter().take(100).collect();
            let mut seen = HashSet::new();
            let steps: Vec<String> = list(sec, "steps").iter().map(text_of).filter(|k| step_keys.contains(k) && seen.insert(k.clone())).collect();
            if !users.is_empty() || !steps.is_empty() {
                o["secure"] = json!({ "users": users, "steps": steps });
            }
        }
        out.push(o);
    }
    kit::check_formulas(&out).map_err(bad)?;
    Ok(out)
}

/// Bổ sung thuộc tính mặc định cho định nghĩa trường lưu từ phiên bản cũ.
pub fn with_defaults(mut f: Value) -> Value {
    let stage = text_of(f.get("stage_key").unwrap_or(&Value::Null));
    let req = !NO_INPUT.contains(&st(&f, "type")) && truthy(f.get("required"));
    let io = if stage.is_empty() { "" } else if st(&f, "io") == "input" { "input" } else { "output" };
    if let Some(m) = f.as_object_mut() {
        m.insert("required".into(), json!(req));
        m.insert("io".into(), json!(io));
        m.insert("stage_key".into(), json!(stage));
    }
    f
}

pub fn empty_of(f: &Value) -> Value {
    match st(f, "type") {
        "checkbox" => json!(false),
        "users" | "select_multi" | "file" | "table" => json!([]),
        _ => Value::Null,
    }
}
pub fn is_empty(f: &Value, v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::String(s) => s.is_empty(),
        Value::Array(a) => a.is_empty(),
        _ => st(f, "type") == "checkbox" && !truthy(Some(v)),
    }
}

async fn user_exists(db: &mut Db, id: i64) -> R<bool> {
    Ok(db.int("SELECT COUNT(*) FROM users WHERE id = ? AND deleted_at IS NULL", &[json!(id)]).await? > 0)
}
fn datetime_of(s: &str) -> Option<String> {
    let (d, t) = match s.split_once(['T', ' ']) {
        Some((d, t)) => (d, Some(t)),
        None => (s, None),
    };
    let d = kit::date_of(d)?;
    match t {
        None => Some(d),
        Some(t) => {
            let p: Vec<u32> = t.split(':').take(3).map(|x| x.get(..2).unwrap_or(x).parse().unwrap_or(99)).collect();
            (p.len() >= 2 && p[0] < 24 && p[1] < 60).then(|| format!("{d} {:02}:{:02}:{:02}", p[0], p[1], p.get(2).copied().unwrap_or(0).min(59)))
        }
    }
}

/// Làm sạch một giá trị theo kiểu trường; lỗi 400 nếu không hợp lệ.
pub async fn clean_value(db: &mut Db, f: &Value, v: &Value, draft: bool) -> R<Value> {
    let ty = st(f, "type");
    let label = st(f, "label");
    let v = match v {
        Value::String(s) if ty != "richtext" => Value::String(s.trim().to_string()),
        o => o.clone(),
    };
    if is_empty(f, &v) {
        return Ok(empty_of(f));
    }
    let big = |n: f64| if n.abs() > 1e15 { Err(bad(format!("{label} quá lớn"))) } else { Ok(num(n)) };
    let as_list = |v: &Value| -> Vec<Value> { v.as_array().cloned().unwrap_or_else(|| vec![v.clone()]) };
    let s = text_of(&v);
    Ok(match ty {
        "int" => {
            let n = kit::vi_number(&v).filter(|n| n.fract() == 0.0).ok_or_else(|| bad(format!("{label} phải là số nguyên")))?;
            big(n)?
        }
        "float" | "number" => big(kit::vi_number(&v).ok_or_else(|| bad(format!("{label} phải là số")))?)?,
        "money" | "currency" => {
            let n = match v.as_f64() {
                Some(x) => Some(x.round()),
                None => s.chars().filter(|c| c.is_ascii_digit() || *c == '-').collect::<String>().parse::<f64>().ok(),
            };
            big(n.filter(|n| *n >= 0.0).ok_or_else(|| bad(format!("{label} phải là số tiền hợp lệ")))?)?
        }
        "date" => json!(kit::date_of(&cut(&s, 10)).filter(|_| s.get(4..5) == Some("-")).ok_or_else(|| bad(format!("{label} không phải ngày hợp lệ")))?),
        "datetime" => json!(datetime_of(&s).ok_or_else(|| bad(format!("{label} không phải ngày giờ hợp lệ")))?),
        "select" => {
            if !list(f, "options").iter().any(|o| o.as_str() == Some(&s)) {
                return Err(bad(format!("{label}: lựa chọn “{s}” không hợp lệ")));
            }
            json!(s)
        }
        "select_multi" => {
            let arr: Vec<String> = as_list(&v).iter().map(|x| text_of(x).trim().to_string()).filter(|x| !x.is_empty()).collect();
            let opts: Vec<String> = list(f, "options").iter().map(text_of).collect();
            if let Some(b) = arr.iter().find(|x| !opts.contains(x)) {
                return Err(bad(format!("{label}: lựa chọn “{b}” không hợp lệ")));
            }
            json!(opts.into_iter().filter(|o| arr.contains(o)).collect::<Vec<_>>())
        }
        "checkbox" => json!(true),
        "user" => {
            let id = int(&v).unwrap_or(0);
            if !user_exists(db, id).await? {
                return Err(bad(format!("{label}: người dùng không tồn tại")));
            }
            json!(id)
        }
        "users" => {
            let mut out: Vec<i64> = vec![];
            for id in as_list(&v).iter().filter_map(int) {
                if out.len() < 100 && !out.contains(&id) && user_exists(db, id).await? {
                    out.push(id);
                }
            }
            json!(out)
        }
        "file" => json!(ids(Some(&Value::Array(as_list(&v)))).into_iter().take(50).collect::<Vec<_>>()),
        "textarea" => {
            if s.chars().count() > 20_000 {
                return Err(bad(format!("{label} quá dài (tối đa 20.000 ký tự)")));
            }
            json!(s)
        }
        "richtext" => {
            let h = kit::sanitize_html(&s);
            if h.chars().count() > 100_000 {
                return Err(bad(format!("{label} quá dài (tối đa 100.000 ký tự)")));
            }
            if kit::html_to_text(&h).is_empty() { Value::Null } else { json!(h) }
        }
        "table" => kit::clean_table(f, &v, draft).map_err(bad)?,
        "table_ref" => {
            let (id, lbl) = if v.is_object() { (text_of(&v["id"]), text_of(&v["label"])) } else { (s.clone(), String::new()) };
            if id.is_empty() { Value::Null } else { json!({ "id": cut(&id, 100), "label": cut(&lbl, 500) }) }
        }
        "title" | "formula" => Value::Null,
        _ => {
            if s.chars().count() > 1000 {
                return Err(bad(format!("{label} tối đa 1.000 ký tự")));
            }
            json!(s)
        }
    })
}

/// Phạm vi kiểm tra dữ liệu: `only` lọc trường, `draft` = không bắt buộc, `partial` = chỉ khóa có trong input.
pub struct Scope<'a> {
    pub only: &'a (dyn Fn(&Value) -> bool + Send + Sync),
    pub draft: &'a (dyn Fn(&Value) -> bool + Send + Sync),
    pub partial: bool,
}

pub async fn validate_data(db: &mut Db, fields: &[Value], input: &Value, sc: Scope<'_>) -> R<Map<String, Value>> {
    let parsed: Value = match input {
        Value::String(s) => serde_json::from_str(s).unwrap_or(json!({})),
        o => o.clone(),
    };
    let input = parsed.as_object().cloned().unwrap_or_default();
    let mut out = Map::new();
    for f in fields {
        let (ty, key) = (st(f, "type"), st(f, "key"));
        if NO_INPUT.contains(&ty) || !(sc.only)(f) || (sc.partial && !input.contains_key(key)) {
            continue;
        }
        let skip = (sc.draft)(f);
        let v = clean_value(db, f, input.get(key).unwrap_or(&Value::Null), skip).await?;
        if is_empty(f, &v) && truthy(f.get("required")) && !skip {
            let l = st(f, "label");
            return Err(bad(match ty {
                "checkbox" => format!("Cần xác nhận: {l}"),
                "file" => format!("{l}: cần đính kèm ít nhất 1 tệp"),
                "table" => format!("{l}: cần nhập ít nhất 1 dòng"),
                _ => format!("{l} là bắt buộc"),
            }));
        }
        out.insert(key.into(), v);
    }
    Ok(out)
}

/// Trường bắt buộc đang trống. `alive` = id tệp còn tồn tại.
pub fn missing_required<'a>(fields: &'a [Value], data: &Map<String, Value>, alive: &HashSet<i64>, only: impl Fn(&Value) -> bool) -> Vec<&'a Value> {
    fields
        .iter()
        .filter(|f| {
            if NO_INPUT.contains(&st(f, "type")) || !truthy(f.get("required")) || !only(f) {
                return false;
            }
            let mut v = data.get(st(f, "key")).cloned().unwrap_or(Value::Null);
            if st(f, "type") == "file" {
                v = json!(ids(Some(&v)).into_iter().filter(|i| alive.contains(i)).collect::<Vec<_>>());
            }
            is_empty(f, &v)
        })
        .collect()
}

// ── Chuyển tiếp ──────────────────────────────────────────────────────────────
fn group(t: &str) -> &str {
    match t {
        "text" | "textarea" | "richtext" => "text",
        "int" | "float" | "number" | "currency" | "money" | "formula" => "num",
        o => o,
    }
}
/// Trường nguồn tương ứng trường đích: cùng mã, nếu không có thì cùng tên.
pub fn find_source<'a>(src: &'a [Value], dst: &Value) -> Option<&'a Value> {
    let usable = |f: &&Value| st(f, "type") != "title";
    src.iter()
        .filter(usable)
        .find(|f| st(f, "key") == st(dst, "key"))
        .or_else(|| src.iter().filter(usable).find(|f| norm_label(st(f, "label")) == norm_label(st(dst, "label"))))
}
/// Giá trị thô sao chép sang trường đích (None = không sao chép được). `name` = tra tên người.
pub fn copy_value(src: &Value, dst: &Value, v: &Value, name: &dyn Fn(i64) -> String) -> Option<Value> {
    let (s, d) = (st(src, "type"), st(dst, "type"));
    if is_empty(src, v) || matches!(d, "title" | "file" | "formula") || s == "file" {
        return None;
    }
    let (gs, gd) = (group(s), group(d));
    let as_list = || v.as_array().cloned().unwrap_or_else(|| vec![v.clone()]);
    if gd == "text" {
        let out = match (gs, s) {
            ("text", "richtext") if d == "richtext" => text_of(v),
            ("text", "richtext") => kit::html_to_text(&text_of(v)),
            ("text", _) => text_of(v),
            ("num", _) => {
                let n = v.as_f64()?;
                if matches!(s, "money" | "currency") { format!("{} đồng", kit::fmt_num(n, 0)) } else { kit::fmt_num(n, 4) }
            }
            (_, "user") => name(int(v)?),
            (_, "users") => as_list().iter().filter_map(int).map(name).collect::<Vec<_>>().join(", "),
            (_, "select" | "date" | "datetime") => text_of(v),
            (_, "select_multi") => as_list().iter().map(text_of).collect::<Vec<_>>().join("; "),
            (_, "table_ref") => st(v, "label").to_string(),
            _ => return None,
        };
        let out = if d == "richtext" && s != "richtext" {
            out.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('\n', "<br>")
        } else {
            cut(&out, if d == "text" { 1000 } else { 20_000 })
        };
        return (!out.is_empty()).then(|| json!(out));
    }
    if gd == "num" {
        let n = match gs {
            "num" => v.as_f64()?,
            "text" => kit::vi_number(v)?,
            _ => return None,
        };
        return Some(num(if matches!(d, "int" | "money" | "currency") { n.round() } else { n }));
    }
    let opts: Vec<String> = list(dst, "options").iter().map(text_of).collect();
    match d {
        "select" => {
            let w = norm_label(&text_of(as_list().first()?));
            opts.into_iter().find(|o| norm_label(o) == w).map(Value::String)
        }
        "select_multi" => {
            let w: Vec<String> = as_list().iter().map(|x| norm_label(&text_of(x))).collect();
            let out: Vec<String> = opts.into_iter().filter(|o| w.contains(&norm_label(o))).collect();
            (!out.is_empty()).then(|| json!(out))
        }
        "date" => matches!(s, "date" | "datetime").then(|| json!(cut(&text_of(v), 10))),
        "datetime" => match s {
            "datetime" => Some(v.clone()),
            "date" => Some(json!(format!("{} 00:00:00", text_of(v)))),
            _ => None,
        },
        "checkbox" => (s == "checkbox").then(|| json!(truthy(Some(v)))),
        "user" => match s {
            "user" => Some(v.clone()),
            "users" => as_list().first().cloned(),
            _ => None,
        },
        "users" => matches!(s, "users" | "user").then(|| json!(as_list())),
        "table" if s == "table" => {
            let rows: Vec<Value> = v
                .as_array()?
                .iter()
                .map(|r| {
                    let mut o = Map::new();
                    for dc in list(dst, "columns") {
                        let sc = list(src, "columns").iter().find(|c| st(c, "key") == st(dc, "key")).or_else(|| list(src, "columns").iter().find(|c| norm_label(st(c, "label")) == norm_label(st(dc, "label"))));
                        o.insert(st(dc, "key").into(), sc.and_then(|c| r.get(st(c, "key"))).cloned().unwrap_or(Value::Null));
                    }
                    Value::Object(o)
                })
                .collect();
            (!rows.is_empty()).then(|| Value::Array(rows))
        }
        "table_ref" => (s == "table_ref" && src.get("table_id") == dst.get("table_id")).then(|| v.clone()),
        _ => None,
    }
}

// ── CSV ──────────────────────────────────────────────────────────────────────
/// Đọc CSV, tự nhận dấu phân cách `,` `;` hoặc tab. Trả (tiêu đề, dòng, dấu phân cách).
pub fn parse_csv(text: &str) -> (Vec<String>, Vec<Vec<String>>, char) {
    let s = text.trim_start_matches('\u{feff}');
    let first = s.lines().next().unwrap_or("");
    let mut delim = ',';
    let mut best = 0;
    for d in [',', ';', '\t'] {
        let mut q = false;
        let n = first.chars().filter(|&c| {
            if c == '"' {
                q = !q;
            }
            !q && c == d
        }).count();
        if n > best {
            best = n;
            delim = d;
        }
    }
    let mut rows: Vec<Vec<String>> = vec![];
    let (mut row, mut cur, mut q) = (vec![], String::new(), false);
    let mut it = s.chars().peekable();
    let mut push_row = |row: &mut Vec<String>| {
        if row.iter().any(|x: &String| !x.trim().is_empty()) {
            rows.push(std::mem::take(row));
        }
        row.clear();
    };
    while let Some(c) = it.next() {
        if q {
            if c == '"' && it.peek() == Some(&'"') {
                cur.push('"');
                it.next();
            } else if c == '"' {
                q = false;
            } else {
                cur.push(c);
            }
        } else if c == '"' && cur.is_empty() {
            q = true;
        } else if c == delim {
            row.push(std::mem::take(&mut cur));
        } else if c == '\n' || c == '\r' {
            if c == '\r' && it.peek() == Some(&'\n') {
                it.next();
            }
            row.push(std::mem::take(&mut cur));
            push_row(&mut row);
        } else {
            cur.push(c);
        }
    }
    row.push(cur);
    push_row(&mut row);
    if rows.is_empty() {
        return (vec![], vec![], delim);
    }
    let headers: Vec<String> = rows.remove(0).iter().map(|h| h.trim().to_string()).collect();
    let rows = rows.iter().map(|r| (0..headers.len()).map(|i| r.get(i).map(|x| x.trim().to_string()).unwrap_or_default()).collect()).collect();
    (headers, rows, delim)
}

/// Chuỗi trong ô CSV → giá trị thô cho `clean_value`.
pub fn parse_import(f: &Value, s: &str, lookup: &dyn Fn(&str) -> Option<i64>) -> R<Value> {
    let l = st(f, "label");
    let opt = |x: &str| -> R<String> {
        let n = norm_label(x);
        list(f, "options").iter().map(text_of).find(|o| norm_label(o) == n).ok_or_else(|| bad(format!("{l}: “{x}” không có trong danh sách chọn")))
    };
    let parts = || s.split([';', '|', '\n']).map(str::trim).filter(|x| !x.is_empty());
    let user = |x: &str| lookup(x).ok_or_else(|| bad(format!("{l}: không tìm thấy người dùng “{x}”")));
    Ok(match st(f, "type") {
        "select" => json!(opt(s)?),
        "select_multi" => json!(parts().map(opt).collect::<R<Vec<_>>>()?),
        t @ ("int" | "float" | "number") => {
            let n = kit::vi_number(&json!(s)).ok_or_else(|| bad(format!("{l}: “{s}” không phải số")))?;
            if t == "int" && n.fract() != 0.0 {
                return Err(bad(format!("{l}: “{s}” không phải số nguyên")));
            }
            num(n)
        }
        "currency" | "money" => num(kit::money(&json!(s)).ok_or_else(|| bad(format!("{l}: “{s}” không phải số tiền")))?.abs()),
        "date" => json!(kit::date_of(s).ok_or_else(|| bad(format!("{l}: “{s}” không phải ngày (dd/mm/yyyy)")))?),
        "datetime" => {
            let (d, t) = s.split_once([' ', 'T']).unwrap_or((s, "00:00"));
            let d = kit::date_of(d).ok_or_else(|| bad(format!("{l}: “{s}” không phải ngày giờ")))?;
            json!(datetime_of(&format!("{d} {t}")).ok_or_else(|| bad(format!("{l}: “{s}” không phải ngày giờ")))?)
        }
        "checkbox" => json!(["x", "có", "co", "1", "true", "yes", "y", "đúng", "dung", "đã", "da"].contains(&s.to_lowercase().as_str())),
        "user" => json!(user(s)?),
        "users" => json!(parts().map(user).collect::<R<Vec<_>>>()?),
        "file" | "title" | "table" | "formula" | "table_ref" => return Err(bad(format!("{l}: không nhập được từ CSV"))),
        "richtext" => json!(s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('\n', "<br>")),
        _ => json!(s),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_quotes_and_delimiter() {
        let (h, r, d) = parse_csv("\u{feff}a;b\r\n\"x;\"\"y\"\"\";2\r\n;\r\n");
        assert_eq!((h, d), (vec!["a".to_string(), "b".to_string()], ';'));
        assert_eq!(r, vec![vec!["x;\"y\"".to_string(), "2".to_string()]]);
    }
}
