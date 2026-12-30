//! Bộ công cụ trường dữ liệu (port `server/modules/requests/fieldkit.js` — phần Quy trình dùng):
//! công thức an toàn (không eval), làm sạch HTML danh sách trắng, trường bảng, điều kiện AND/OR.

use crate::formula_kit::{self, eval_condition_expr, formula_refs, js_round, parse_formula, NUMERIC};
pub(crate) use crate::formula_kit::{check_formulas, compute_formulas, num};
use crate::tables_svc::unaccent;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

pub fn text_of(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}
fn cut(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
pub fn list<'a>(v: &'a Value, k: &str) -> &'a [Value] {
    v.get(k).and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[])
}
pub fn st<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

// ── Số kiểu Việt Nam ─────────────────────────────────────────────────────────
/// "1.234,5" → 1234.5; "12,5" → 12.5; "1.500" → 1500; "1.5" → 1.5.
pub fn vi_number(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(n);
    }
    let mut s: String = text_of(v).to_lowercase().replace("đồng", "").replace("vnd", "").replace("m2", "").replace("m²", "").replace('đ', "");
    s.retain(|c| !c.is_whitespace());
    if s.is_empty() {
        return None;
    }
    let dots = s.matches('.').count();
    let commas = s.matches(',').count();
    if dots > 0 && commas > 0 {
        s = if s.rfind(',') > s.rfind('.') { s.replace('.', "").replace(',', ".") } else { s.replace(',', "") };
    } else if commas > 0 {
        s = if commas > 1 { s.replace(',', "") } else { s.replace(',', ".") };
    } else if dots > 0 {
        let p: Vec<&str> = s.trim_start_matches('-').split('.').collect();
        if dots > 1 || (p[0].len() <= 3 && !p[0].is_empty() && p[1].len() == 3) {
            s = s.replace('.', "");
        }
    }
    s.parse::<f64>().ok().filter(|n| n.is_finite())
}
/// Số tiền: bỏ đơn vị, phần thập phân 1–2 chữ số và dấu ngăn nghìn.
pub fn money(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(js_round(n));
    }
    let mut s: String = text_of(v).to_lowercase().replace("đồng", "").replace("vnd", "").replace('đ', "");
    s.retain(|c| !c.is_whitespace());
    let b = s.as_bytes();
    for k in [3usize, 2] {
        if b.len() > k && matches!(b[b.len() - k], b',' | b'.') && b[b.len() - k + 1..].iter().all(u8::is_ascii_digit) {
            s.truncate(b.len() - k);
            break;
        }
    }
    s.retain(|c| c.is_ascii_digit() || c == '-');
    s.parse::<f64>().ok()
}
/// Định dạng `vi-VN` (ngăn nghìn bằng ".", thập phân ",").
pub fn fmt_num(n: f64, decimals: usize) -> String {
    let s = format!("{:.*}", decimals, n.abs());
    let (int, frac) = s.split_once('.').unwrap_or((&s, ""));
    let mut out = String::new();
    for (i, c) in int.chars().enumerate() {
        if i > 0 && (int.len() - i) % 3 == 0 {
            out.push('.');
        }
        out.push(c);
    }
    let frac = frac.trim_end_matches('0');
    if !frac.is_empty() {
        out.push(',');
        out.push_str(frac);
    }
    if n < 0.0 && out != "0" {
        out.insert(0, '-');
    }
    out
}

fn is_money(f: &Value) -> bool {
    matches!(st(f, "type"), "money" | "currency") || (st(f, "type") == "formula" && st(f, "format") == "money")
}

// ── HTML có định dạng: danh sách trắng ───────────────────────────────────────
const ALLOWED: &[&str] = &["p", "br", "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "ul", "ol", "li", "h2", "h3", "h4",
    "blockquote", "a", "table", "thead", "tbody", "tr", "td", "th", "div", "span", "hr", "pre", "code"];
const DROP_CONTENT: &[&str] = &["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "textarea", "select", "title", "head", "xml", "frameset", "frame", "applet", "base", "link", "meta"];

fn decode_entities(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.char_indices().take(12).find(|(_, c)| *c == ';').map(|x| x.0);
        let name = end.map(|e| rest[1..e].to_ascii_lowercase());
        let ch = name.as_deref().and_then(|n| match n {
            "colon" => Some(':'),
            "tab" => Some('\t'),
            "newline" => Some('\n'),
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "nbsp" => Some(' '),
            _ => n.strip_prefix("#x").and_then(|h| u32::from_str_radix(h, 16).ok()).or_else(|| n.strip_prefix('#').and_then(|d| d.parse().ok())).and_then(char::from_u32),
        });
        match (ch, end) {
            (Some(c), Some(e)) => {
                out.push(c);
                rest = &rest[e + 1..];
            }
            _ => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}
fn safe_href(v: &str) -> Option<String> {
    let s: String = decode_entities(v).chars().filter(|c| !(*c <= ' ' || ('\u{7f}'..='\u{9f}').contains(c))).collect();
    let l = s.to_ascii_lowercase();
    let anchor = s.strip_prefix('#').is_some_and(|r| r.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'));
    let rel = s.starts_with('/') && !s.starts_with("//") && !s.starts_with("/\\");
    (l.starts_with("http:") || l.starts_with("https:") || l.starts_with("mailto:") || anchor || rel).then(|| s.replace('"', "%22"))
}
fn esc_attr(s: &str) -> String {
    s.replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
/// Đọc một thẻ bắt đầu từ `<`. Trả (đóng?, tên, thuộc tính, tự đóng?, số ký tự đã ăn).
#[allow(clippy::type_complexity)]
fn read_tag(c: &[char]) -> Option<(bool, String, Vec<(String, String)>, bool, usize)> {
    let mut i = 1;
    let closing = c.get(i) == Some(&'/');
    if closing {
        i += 1;
    }
    if !c.get(i)?.is_ascii_alphabetic() {
        return None;
    }
    let mut name = String::new();
    while c.get(i).is_some_and(char::is_ascii_alphanumeric) {
        name.push(c[i].to_ascii_lowercase());
        i += 1;
    }
    let mut attrs = vec![];
    loop {
        let ws = i;
        while c.get(i).is_some_and(|x| x.is_whitespace()) {
            i += 1;
        }
        match c.get(i)? {
            '>' => return Some((closing, name, attrs, false, i + 1)),
            '/' if c.get(i + 1) == Some(&'>') => return Some((closing, name, attrs, true, i + 2)),
            _ if i == ws => return None,
            _ => {}
        }
        let mut an = String::new();
        while c.get(i).is_some_and(|x| !(x.is_whitespace() || matches!(x, '>' | '"' | '\'' | '=' | '/'))) {
            an.push(c[i].to_ascii_lowercase());
            i += 1;
        }
        if an.is_empty() || i > 2000 {
            return None;
        }
        let mut j = i;
        while c.get(j).is_some_and(|x| x.is_whitespace()) {
            j += 1;
        }
        let mut val = String::new();
        if c.get(j) == Some(&'=') {
            j += 1;
            while c.get(j).is_some_and(|x| x.is_whitespace()) {
                j += 1;
            }
            match c.get(j)? {
                q @ ('"' | '\'') => {
                    let q = *q;
                    j += 1;
                    while c.get(j)? != &q {
                        val.push(c[j]);
                        j += 1;
                    }
                    j += 1;
                }
                _ => {
                    while c.get(j).is_some_and(|x| !(x.is_whitespace() || matches!(x, '>' | '"' | '\''))) {
                        val.push(c[j]);
                        j += 1;
                    }
                }
            }
            i = j;
        }
        attrs.push((an, val));
    }
}
/// Chỉ giữ thẻ / thuộc tính trong danh sách trắng; nội dung script/style bị bỏ hẳn.
pub fn sanitize_html(input: &str) -> String {
    let c: Vec<char> = input.chars().take(200_000).collect();
    let mut out = String::new();
    let mut stack: Vec<String> = vec![];
    let mut i = 0;
    let find = |from: usize, pat: &str| -> Option<usize> {
        let p: Vec<char> = pat.chars().collect();
        (from..c.len().saturating_sub(p.len() - 1)).find(|&k| (0..p.len()).all(|j| c[k + j].to_ascii_lowercase() == p[j]))
    };
    while i < c.len() {
        match c[i] {
            '<' => {
                if c[i..].starts_with(&['<', '!', '-', '-']) {
                    i = find(i + 4, "-->").map(|e| e + 3).unwrap_or(c.len());
                    continue;
                }
                if matches!(c.get(i + 1), Some('!' | '?')) {
                    i = find(i, ">").map(|e| e + 1).unwrap_or(c.len());
                    continue;
                }
                let Some((closing, tag, attrs_in, selfc, used)) = read_tag(&c[i..(i + 2000).min(c.len())]) else {
                    out.push_str("&lt;");
                    i += 1;
                    continue;
                };
                i += used;
                if DROP_CONTENT.contains(&tag.as_str()) {
                    if !closing && !selfc {
                        i = find(i, &format!("</{tag}")).and_then(|k| find(k, ">")).map(|e| e + 1).unwrap_or(c.len());
                    }
                    continue;
                }
                if !ALLOWED.contains(&tag.as_str()) {
                    continue;
                }
                if closing {
                    if let Some(k) = stack.iter().rposition(|t| *t == tag) {
                        while stack.len() > k {
                            out.push_str(&format!("</{}>", stack.pop().unwrap_or_default()));
                        }
                    }
                    continue;
                }
                let mut attrs = String::new();
                for (name, val) in &attrs_in {
                    let digits = |max: usize| !val.is_empty() && val.len() <= max && val.chars().all(|x| x.is_ascii_digit());
                    if tag == "a" && name == "href" {
                        if let Some(h) = safe_href(val) {
                            attrs.push_str(&format!(" href=\"{}\"", esc_attr(&h)));
                        }
                    } else if ((tag == "td" || tag == "th") && (name == "colspan" || name == "rowspan") && digits(2)) || (tag == "ol" && name == "start" && digits(4)) {
                        attrs.push_str(&format!(" {name}=\"{val}\""));
                    }
                }
                if tag == "a" {
                    attrs.push_str(" rel=\"noopener noreferrer\" target=\"_blank\"");
                }
                if tag == "br" || tag == "hr" {
                    out.push_str(&format!("<{tag}>"));
                    continue;
                }
                if stack.len() > 100 {
                    continue;
                }
                out.push_str(&format!("<{tag}{attrs}>"));
                stack.push(tag);
                continue;
            }
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '&' => {
                let end = (i + 1..(i + 33).min(c.len())).find(|&k| c[k] == ';');
                let valid = end.is_some_and(|e| {
                    let b: String = c[i + 1..e].iter().collect();
                    !b.is_empty() && b.trim_start_matches('#').chars().all(|x| x.is_ascii_alphanumeric())
                });
                out.push_str(if valid { "&" } else { "&amp;" });
            }
            x => out.push(x),
        }
        i += 1;
        if out.len() > 400_000 {
            break;
        }
    }
    while let Some(t) = stack.pop() {
        out.push_str(&format!("</{t}>"));
    }
    out.trim().to_string()
}
/// Chữ thuần từ HTML.
pub fn html_to_text(html: &str) -> String {
    let mut out = String::new();
    let mut tag: Option<String> = None;
    for ch in html.chars() {
        match (&mut tag, ch) {
            (None, '<') => tag = Some(String::new()),
            (None, c) => out.push(c),
            (Some(t), '>') => {
                let t = t.to_ascii_lowercase();
                let name = t.split(|c: char| c.is_whitespace() || c == '/').find(|x| !x.is_empty()).unwrap_or("");
                if name == "br" || (t.starts_with('/') && matches!(name, "p" | "div" | "li" | "tr" | "blockquote" | "pre" | "h2" | "h3" | "h4")) {
                    out.push('\n');
                } else if name == "li" {
                    out.push_str("- ");
                } else if t.starts_with('/') && matches!(name, "td" | "th") {
                    out.push('\t');
                }
                tag = None;
            }
            (Some(t), c) => t.push(c),
        }
    }
    decode_entities(&out).trim().to_string()
}

// ── Trường bảng ──────────────────────────────────────────────────────────────
pub fn col_types() -> Value {
    json!({ "text": "Chữ", "number": "Số", "money": "Số tiền (đồng)", "date": "Ngày", "select": "Danh sách chọn" })
}
pub fn options_of(v: Option<&Value>, seps: &[char]) -> Vec<String> {
    let raw: Vec<String> = match v {
        Some(Value::Array(a)) => a.iter().map(text_of).collect(),
        other => other.map(text_of).unwrap_or_default().split(|c| seps.contains(&c)).map(String::from).collect(),
    };
    let mut seen = HashSet::new();
    raw.iter().map(|s| s.trim().to_string()).filter(|s| !s.is_empty() && seen.insert(s.clone())).take(100).collect()
}
fn valid_key(k: &str, max: usize) -> bool {
    k.len() <= max && k.starts_with(|c: char| c.is_ascii_lowercase()) && k.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}
pub fn norm_columns(v: Option<&Value>, label: &str) -> Result<Vec<Value>, String> {
    let a = v.and_then(Value::as_array).filter(|a| !a.is_empty()).ok_or_else(|| format!("Trường bảng “{label}” cần ít nhất một cột"))?;
    if a.len() > 20 {
        return Err(format!("Trường bảng “{label}” tối đa 20 cột"));
    }
    let mut keys = HashSet::new();
    let mut out = vec![];
    for (i, c) in a.iter().enumerate() {
        let lbl = cut(st(c, "label").trim(), 100);
        if lbl.is_empty() {
            return Err(format!("Bảng “{label}”: cột thứ {} chưa có tên", i + 1));
        }
        let mut key = st(c, "key").trim().to_lowercase();
        if !valid_key(&key, 30) {
            let slug: String = unaccent(&lbl).to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
            key = cut(&slug.split('_').filter(|x| !x.is_empty()).collect::<Vec<_>>().join("_"), 30);
            if key.is_empty() {
                key = format!("cot_{}", i + 1);
            }
            if key.starts_with(|c: char| c.is_ascii_digit()) {
                key = cut(&format!("c_{key}"), 30);
            }
        }
        if key == "stt" {
            key = "stt_1".into();
        }
        while keys.contains(&key) {
            key = format!("{}_{}", cut(&key, 26), i + 1);
        }
        keys.insert(key.clone());
        let ty = if col_types().get(st(c, "type")).is_some() { st(c, "type") } else { "text" };
        let mut o = json!({ "key": key, "label": lbl, "type": ty, "required": truthy(c.get("required")) });
        if ty == "number" || ty == "money" {
            o["total"] = json!(c.get("total").is_none_or(|t| truthy(Some(t))));
        }
        if ty == "select" {
            let opts = options_of(c.get("options"), &['\n', ';']);
            if opts.is_empty() {
                return Err(format!("Bảng “{label}”, cột “{lbl}” cần ít nhất một lựa chọn"));
            }
            o["options"] = json!(opts);
        }
        out.push(o);
    }
    Ok(out)
}
pub fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(s)) => !s.is_empty() && s != "0" && s != "false",
        Some(_) => true,
    }
}
/// `yyyy-mm-dd` hợp lệ từ "yyyy-mm-dd…" hoặc "dd/mm/yyyy".
pub fn date_of(s: &str) -> Option<String> {
    let p: Vec<&str> = s.split(['/', '.', '-']).collect();
    let (y, m, d) = if p.len() >= 3 && p[0].len() == 4 {
        (p[0], p[1], p[2].get(..2).unwrap_or(p[2]))
    } else if p.len() == 3 && p[2].len() == 4 {
        (p[2], p[1], p[0])
    } else {
        return None;
    };
    let (y, m, d): (i32, u8, u8) = (y.parse().ok()?, m.parse().ok()?, d.trim().parse().ok()?);
    time::Date::from_calendar_date(y, time::Month::try_from(m).ok()?, d).ok()?;
    Some(format!("{y:04}-{m:02}-{d:02}"))
}
fn clean_cell(col: &Value, v: &Value, at: &str) -> Result<Value, String> {
    let s = text_of(v).trim().to_string();
    if s.is_empty() {
        return Ok(Value::Null);
    }
    let l = st(col, "label");
    let big = |n: f64| if n.abs() > 1e15 { Err(format!("{at}: “{l}” quá lớn")) } else { Ok(num(n)) };
    match st(col, "type") {
        "number" => big(vi_number(v).ok_or_else(|| format!("{at}: “{l}” phải là số"))?),
        "money" => big(money(v).ok_or_else(|| format!("{at}: “{l}” phải là số tiền"))?),
        "date" => date_of(&s).map(Value::String).ok_or_else(|| format!("{at}: “{l}” không phải ngày hợp lệ (dd/mm/yyyy)")),
        "select" => {
            let opts = list(col, "options");
            opts.iter()
                .find(|o| o.as_str() == Some(&s))
                .or_else(|| opts.iter().find(|o| unaccent(&text_of(o)).to_lowercase() == unaccent(&s).to_lowercase()))
                .cloned()
                .ok_or_else(|| format!("{at}: “{l}” — lựa chọn “{s}” không hợp lệ"))
        }
        _ if s.chars().count() > 2000 => Err(format!("{at}: “{l}” tối đa 2.000 ký tự")),
        _ => Ok(json!(s)),
    }
}
/// Làm sạch giá trị trường bảng → mảng dòng {mã cột: giá trị} (bỏ dòng trống).
pub fn clean_table(f: &Value, v: &Value, draft: bool) -> Result<Value, String> {
    let parsed: Value = match v {
        Value::String(s) => serde_json::from_str(s).unwrap_or(json!([])),
        o => o.clone(),
    };
    let max = f.get("max_rows").and_then(Value::as_i64).filter(|x| *x > 0).unwrap_or(200).min(500) as usize;
    let cols = list(f, "columns");
    let label = st(f, "label");
    let mut rows = vec![];
    for raw in parsed.as_array().into_iter().flatten().filter(|r| r.is_object() || r.is_array()) {
        let mut row = Map::new();
        let at = format!("{label}, dòng {}", rows.len() + 1);
        for (i, c) in cols.iter().enumerate() {
            let cell = raw.as_array().and_then(|a| a.get(i)).or_else(|| raw.get(st(c, "key"))).cloned().unwrap_or(Value::Null);
            row.insert(st(c, "key").into(), clean_cell(c, &cell, &at)?);
        }
        if row.values().all(Value::is_null) {
            continue;
        }
        if !draft {
            if let Some(c) = cols.iter().find(|c| truthy(c.get("required")) && row.get(st(c, "key")).is_none_or(Value::is_null)) {
                return Err(format!("{at}: cột “{}” là bắt buộc", st(c, "label")));
            }
        }
        rows.push(Value::Object(row));
        if rows.len() > max {
            return Err(format!("{label}: tối đa {max} dòng"));
        }
    }
    Ok(Value::Array(rows))
}
pub fn table_totals(f: &Value, rows: &Value) -> HashMap<String, f64> {
    formula_kit::table_totals(f, Some(rows))
}

// ── Điều kiện AND/OR theo nhóm ───────────────────────────────────────────────
pub fn ops() -> Value {
    json!({ ">": "lớn hơn", ">=": "từ", "<": "nhỏ hơn", "<=": "không quá", "=": "bằng", "!=": "khác", "contains": "có chứa" })
}
fn op_label(o: &str) -> String {
    ops().get(o).and_then(Value::as_str).unwrap_or(o).to_string()
}
/// Chuẩn hóa cây điều kiện của bước (loại: field | expr | tag). `None` = không có điều kiện.
pub fn norm_cond_tree(tree: Option<&Value>, fields: &[Value], at: &str) -> Result<Option<Value>, String> {
    let Some(tree) = tree.filter(|t| t.is_object()) else { return Ok(None) };
    let groups = list(tree, "groups");
    if groups.len() > 10 {
        return Err(format!("{at}: tối đa 10 nhóm điều kiện"));
    }
    let any = |v: &Value| if st(v, "match") == "any" { "any" } else { "all" };
    let has = |k: &str| fields.iter().any(|f| st(f, "key") == k);
    let mut out = vec![];
    for g in groups {
        let mut items = vec![];
        for it in list(g, "items").iter().take(20) {
            let kind = match st(it, "kind") {
                "" if !st(it, "expr").is_empty() => "expr",
                "" => "field",
                k => k,
            };
            let value = it.get("value").cloned().unwrap_or(Value::Null);
            if kind == "tag" {
                let v = cut(text_of(&value).trim(), 40);
                if v.is_empty() {
                    return Err(format!("{at}: điều kiện theo nhãn cần nhập nhãn"));
                }
                items.push(json!({ "kind": "tag", "op": if st(it, "op") == "not_has" { "not_has" } else { "has" }, "value": v }));
                continue;
            }
            if kind != "field" && kind != "expr" {
                return Err(format!("{at}: loại điều kiện không hợp lệ"));
            }
            let mut op = st(it, "op").to_string();
            if ops().get(&op).is_none() {
                return Err(format!("{at}: phép so sánh không hợp lệ"));
            }
            if kind == "expr" {
                let t = parse_formula(st(it, "expr")).map_err(|e| format!("{at}: công thức điều kiện — {e}"))?;
                let mut r = vec![];
                formula_refs(&t, &mut r);
                if let Some((k, _)) = r.iter().find(|(k, _)| !has(k)) {
                    return Err(format!("{at}: công thức điều kiện — mã “{k}” không có trong biểu mẫu"));
                }
                let n = vi_number(&value).ok_or_else(|| format!("{at}: giá trị so sánh của công thức phải là số"))?;
                if op == "contains" {
                    op = "=".into();
                }
                items.push(json!({ "kind": "expr", "expr": cut(st(it, "expr"), 500), "op": op, "value": num(n) }));
                continue;
            }
            let key = st(it, "field");
            let f = fields.iter().find(|f| st(f, "key") == key).ok_or_else(|| format!("{at}: trường “{key}” không có trong biểu mẫu"))?;
            let (ty, label) = (st(f, "type"), st(f, "label"));
            let value = if NUMERIC.contains(&ty) {
                let n = if is_money(f) { money(&value) } else { vi_number(&value) }.ok_or_else(|| format!("{at}: giá trị so sánh với “{label}” phải là số"))?;
                if op == "contains" {
                    return Err(format!("{at}: “có chứa” chỉ dùng cho trường chữ"));
                }
                num(n)
            } else if ty == "checkbox" {
                if op != "=" && op != "!=" {
                    return Err(format!("{at}: “{label}” chỉ so sánh bằng / khác"));
                }
                json!(truthy(Some(&value)))
            } else if ["select", "select_multi", "text", "textarea", "table_ref", "user", "date"].contains(&ty) {
                let v = cut(text_of(&value).trim(), 200);
                if ty == "select" && op != "contains" && !list(f, "options").iter().any(|o| o.as_str() == Some(&v)) {
                    return Err(format!("{at}: giá trị “{v}” không có trong danh sách chọn của “{label}”"));
                }
                if [">", ">=", "<", "<="].contains(&op.as_str()) && ty != "date" {
                    return Err(format!("{at}: “{label}” chỉ so sánh bằng / khác / có chứa"));
                }
                json!(v)
            } else {
                return Err(format!("{at}: không đặt điều kiện được theo trường “{label}” (kiểu {ty})"));
            };
            items.push(json!({ "kind": "field", "field": key, "op": op, "value": value }));
        }
        if !items.is_empty() {
            out.push(json!({ "match": any(g), "items": items }));
        }
    }
    Ok((!out.is_empty()).then(|| json!({ "match": any(tree), "groups": out })))
}
fn cmp<T: PartialOrd>(a: T, op: &str, b: T) -> bool {
    match op {
        ">" => a > b,
        ">=" => a >= b,
        "<" => a < b,
        "<=" => a <= b,
        "=" => a == b,
        "!=" => a != b,
        _ => false,
    }
}
fn fold(s: &str) -> String {
    unaccent(s).to_lowercase()
}
pub fn eval_cond_tree(tree: &Value, fields: &[Value], data: &Map<String, Value>, tags: &[String]) -> bool {
    let groups = list(tree, "groups");
    if groups.is_empty() {
        return true;
    }
    let item = |it: &Value| -> bool {
        let op = st(it, "op");
        let want = it.get("value").cloned().unwrap_or(Value::Null);
        match st(it, "kind") {
            "tag" => {
                let has = tags.iter().any(|t| fold(t) == fold(&text_of(&want)));
                if op == "not_has" { !has } else { has }
            }
            "expr" => {
                let v = eval_condition_expr(st(it, "expr"), fields, data).unwrap_or(0.0);
                cmp(v, op, want.as_f64().unwrap_or(0.0))
            }
            _ => {
                let key = st(it, "field");
                let Some(f) = fields.iter().find(|f| st(f, "key") == key) else { return true };
                let ty = st(f, "type");
                let v = data.get(key).cloned().unwrap_or(Value::Null);
                if NUMERIC.contains(&ty) {
                    return cmp(v.as_f64().unwrap_or(0.0), op, want.as_f64().unwrap_or(0.0));
                }
                if ty == "checkbox" {
                    let eq = truthy(Some(&v)) == truthy(Some(&want));
                    return if op == "=" { eq } else { !eq };
                }
                let w = fold(&text_of(&want));
                if let Some(a) = v.as_array() {
                    let has = a.iter().any(|x| fold(&text_of(x)) == w);
                    return match op {
                        "!=" => !has,
                        "=" | "contains" => has,
                        _ => false,
                    };
                }
                let a = if ty == "table_ref" { st(&v, "label").to_string() } else { text_of(&v) };
                if op == "contains" {
                    return fold(&a).contains(&w);
                }
                if ty == "date" && [">", ">=", "<", "<="].contains(&op) {
                    return !a.is_empty() && cmp(a, op, text_of(&want));
                }
                if op == "=" { fold(&a) == w } else { fold(&a) != w }
            }
        }
    };
    let group = |g: &Value| if st(g, "match") == "any" { list(g, "items").iter().any(item) } else { list(g, "items").iter().all(item) };
    if st(tree, "match") == "any" { groups.iter().any(group) } else { groups.iter().all(group) }
}
pub fn cond_text(tree: &Value, fields: &[Value]) -> String {
    let groups = list(tree, "groups");
    let item = |it: &Value| -> String {
        let want = it.get("value").cloned().unwrap_or(Value::Null);
        let op = op_label(st(it, "op"));
        match st(it, "kind") {
            "tag" => format!("{} nhãn “{}”", if st(it, "op") == "not_has" { "không có" } else { "có" }, text_of(&want)),
            "expr" => format!("{} {op} {}", st(it, "expr"), fmt_num(want.as_f64().unwrap_or(0.0), 2)),
            _ => {
                let Some(f) = fields.iter().find(|f| st(f, "key") == st(it, "field")) else { return String::new() };
                let v = if is_money(f) {
                    format!("{} đồng", fmt_num(want.as_f64().unwrap_or(0.0), 0))
                } else if NUMERIC.contains(&st(f, "type")) {
                    fmt_num(want.as_f64().unwrap_or(0.0), 4)
                } else if st(f, "type") == "checkbox" {
                    if truthy(Some(&want)) { "Có".into() } else { "Không".into() }
                } else {
                    format!("“{}”", text_of(&want))
                };
                format!("{} {op} {v}", st(f, "label"))
            }
        }
    };
    let parts: Vec<String> = groups
        .iter()
        .map(|g| {
            let t: Vec<String> = list(g, "items").iter().map(item).filter(|x| !x.is_empty()).collect();
            let j = t.join(if st(g, "match") == "any" { " hoặc " } else { " và " });
            if groups.len() > 1 && t.len() > 1 { format!("({j})") } else { j }
        })
        .collect();
    parts.join(if st(tree, "match") == "any" { " hoặc " } else { " và " })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn eval(src: &str, data: Value) -> Option<f64> {
        let d = data.as_object().cloned().unwrap_or_default();
        eval_condition_expr(src, &[], &d)
    }

    #[test]
    fn formulas() {
        assert_eq!(eval("round(gia_tri * 0.08, 0)", json!({ "gia_tri": 20_000_000 })), Some(1_600_000.0));
        assert_eq!(eval("if(a > 2, 10, 20) + 2^3", json!({ "a": 3 })), Some(18.0));
        assert_eq!(eval("1 / 0", json!({})), None);
        assert!(parse_formula("system(1)").is_err());
        assert!(parse_formula(&"(".repeat(200)).is_err());
    }

    #[test]
    fn html_whitelist() {
        assert_eq!(sanitize_html("<b>đậm</b><img src=x onerror=1>"), "<b>đậm</b>");
        assert_eq!(sanitize_html("<script>alert(1)</script><p onclick=x>a</p>"), "<p>a</p>");
        assert!(!sanitize_html("<a href=\"java&#115;cript:alert(1)\">x</a>").contains("href"));
        assert!(!sanitize_html("<a href='//evil.example'>x</a>").contains("href"));
        assert_eq!(sanitize_html("1 < 2 & 3"), "1 &lt; 2 &amp; 3");
    }

    #[test]
    fn vietnamese_numbers() {
        assert_eq!(vi_number(&json!("1.234,5")), Some(1234.5));
        assert_eq!(vi_number(&json!("1.500")), Some(1500.0));
        assert_eq!(money(&json!("1.234.567,00 đồng")), Some(1_234_567.0));
        assert_eq!(fmt_num(1234567.5, 2), "1.234.567,5");
        assert_eq!(date_of("31/02/2026"), None);
    }
    /// Điều kiện công thức tham chiếu ô đánh dấu: rẽ bước phải giống Node.
    #[test]
    fn checkbox_in_condition_expr() {
        let fields = vec![json!({"key":"gap","type":"checkbox"})];
        let data = json!({"gap": true}).as_object().cloned().unwrap();
        let tree = json!({"groups":[{"items":[{"kind":"expr","expr":"gap","op":"=","value":1}]}]});
        assert!(eval_cond_tree(&tree, &fields, &data, &[]));
    }
    /// Hai chỗ `workflow` đổi có chủ ý khi gộp động cơ công thức (theo Node).
    #[test]
    fn changed_by_merge() {
        assert_eq!(parse_formula("()").unwrap_err(), "Không mong đợi “)” trong công thức");
        // Ô bảng là chuỗi số / đúng-sai được cộng vào tổng.
        let table = json!({"key":"b","type":"table","columns":[{"key":"tt","type":"money"}]});
        let rows = json!([{"tt":"7"},{"tt":true},{"tt":2}]);
        assert_eq!(table_totals(&table, &rows)["tt"], 10.0);
        // Mã không khai: trường công thức coi là 0, điều kiện vẫn đọc dữ liệu.
        let fields = vec![json!({"key":"r","type":"formula","formula":"z + 1"})];
        let mut d = json!({"z": 5}).as_object().cloned().unwrap();
        compute_formulas(&fields, &mut d);
        assert_eq!(d["r"], json!(1));
        assert_eq!(eval("z + 1", json!({"z": 5})), Some(6.0));
    }
}
