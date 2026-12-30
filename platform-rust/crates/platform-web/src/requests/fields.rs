//! Biểu mẫu trường động: port `fields.js` + phần công thức / điều kiện / HTML / bảng của `fieldkit.js`.

use super::util::*;
use crate::tables_svc::P;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};

pub(crate) const FIELD_TYPES: [(&str, &str); 15] = [
    ("text", "Văn bản ngắn"),
    ("textarea", "Đoạn văn bản"),
    ("richtext", "Văn bản có định dạng"),
    ("number", "Số"),
    ("money", "Số tiền (đồng, kèm bằng chữ)"),
    ("formula", "Công thức (tự tính)"),
    ("date", "Ngày"),
    ("datetime", "Ngày giờ"),
    ("select", "Danh sách chọn"),
    ("checkbox", "Ô đánh dấu (có/không)"),
    ("user", "Chọn một người"),
    ("users", "Chọn nhiều người"),
    ("table", "Bảng (nhiều dòng)"),
    ("files", "Nhiều tệp đính kèm"),
    ("table_ref", "Từ bảng dữ liệu"),
];
pub(crate) const OPS: [(&str, &str); 7] = [
    (">", "lớn hơn"),
    (">=", "từ"),
    ("<", "nhỏ hơn"),
    ("<=", "không quá"),
    ("=", "bằng"),
    ("!=", "khác"),
    ("contains", "có chứa"),
];
pub(crate) const COND_TYPES: [&str; 5] = ["number", "money", "select", "checkbox", "formula"];
pub(crate) const COL_TYPES: [(&str, &str); 5] =
    [("text", "Chữ"), ("number", "Số"), ("money", "Số tiền (đồng)"), ("date", "Ngày"), ("select", "Danh sách chọn")];

fn is_field_type(t: &str) -> bool {
    t == "title" || FIELD_TYPES.iter().any(|(k, _)| *k == t)
}
fn op_text(op: &str) -> String {
    OPS.iter().find(|(k, _)| *k == op).map_or(op.to_string(), |(_, v)| v.to_string())
}
pub(crate) fn no_input(t: &str) -> bool {
    t == "title" || t == "formula"
}
fn numeric(t: &str) -> bool {
    matches!(t, "number" | "money" | "int" | "float" | "currency" | "formula")
}
fn money_field(f: &Value) -> bool {
    matches!(vs(f, "type").as_str(), "money" | "currency") || (vs(f, "type") == "formula" && vs(f, "format") == "money")
}

fn key_ok(k: &str, max: usize) -> bool {
    !k.is_empty()
        && k.len() <= max
        && k.starts_with(|c: char| c.is_ascii_lowercase())
        && k.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}
pub(crate) fn step_ref_ok(k: &str) -> bool {
    !k.is_empty() && k.len() <= 40 && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

// ── số kiểu Việt Nam ─────────────────────────────────────────────────────────
fn strip_units(s: &str) -> String {
    let mut t = s.to_lowercase();
    for u in ["đồng", "đ", "vnd", "m2", "m²"] {
        t = t.replace(u, "");
    }
    t.chars().filter(|c| !c.is_whitespace()).collect()
}
pub(crate) fn parse_vi_number(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(n);
    }
    let mut s = strip_units(v.as_str()?);
    if s.is_empty() {
        return None;
    }
    let dot = s.matches('.').count();
    let comma = s.matches(',').count();
    if dot > 0 && comma > 0 {
        s = if s.rfind(',') > s.rfind('.') { s.replace('.', "").replace(',', ".") } else { s.replace(',', "") };
    } else if comma > 0 {
        s = if comma > 1 { s.replace(',', "") } else { s.replace(',', ".") };
    } else if dot > 0 {
        let thousands = s
            .split_once('.')
            .is_some_and(|(a, b)| b.len() == 3 && !a.trim_start_matches('-').is_empty() && a.trim_start_matches('-').len() <= 3);
        if dot > 1 || thousands {
            s = s.replace('.', "");
        }
    }
    s.parse::<f64>().ok().filter(|f| f.is_finite())
}
fn parse_money(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(js_round(n));
    }
    let mut s = strip_units(v.as_str()?);
    // Bỏ phần lẻ 1–2 chữ số ở cuối.
    if let Some(i) = s.rfind([',', '.']) {
        let tail = &s[i + 1..];
        if (1..=2).contains(&tail.len()) && tail.chars().all(|c| c.is_ascii_digit()) {
            s.truncate(i);
        }
    }
    let d: String = s.chars().filter(|c| c.is_ascii_digit() || *c == '-').collect();
    d.parse::<f64>().ok()
}
fn num(f: f64) -> Value {
    if f.fract() == 0.0 && f.abs() < 9e15 {
        json!(f as i64)
    } else {
        json!(f)
    }
}
/// Định dạng số kiểu vi-VN.
pub(crate) fn fmt_num(n: f64, decimals: usize) -> String {
    let s = format!("{:.*}", decimals, n.abs());
    let (int, frac) = s.split_once('.').unwrap_or((&s, ""));
    let mut g = String::new();
    for (i, c) in int.chars().enumerate() {
        if i > 0 && (int.len() - i) % 3 == 0 {
            g.push('.');
        }
        g.push(c);
    }
    let frac = frac.trim_end_matches('0');
    format!("{}{g}{}", if n < 0.0 { "-" } else { "" }, if frac.is_empty() { String::new() } else { format!(",{frac}") })
}
fn fmt_money(v: &Value) -> String {
    format!("{} đồng", fmt_num(v.as_f64().unwrap_or(0.0), 3))
}

// ── Số học khớp JavaScript (`fieldkit.js` là chuẩn) ──────────────────────────
/// `Math.round`: phần nửa làm tròn về phía +∞ (`f64::round` làm tròn ra xa số 0).
fn js_round(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}
/// `Math.min` / `Math.max`: có một `NaN` thì ra `NaN` (`f64::min` bỏ qua `NaN`).
fn js_fold(v: &[f64], start: f64, pick: fn(f64, f64) -> f64) -> f64 {
    v.iter().fold(start, |a, &b| if a.is_nan() || b.is_nan() { f64::NAN } else { pick(a, b) })
}
/// `a ** b`: số mũ `NaN`, hoặc `(±1) ** ±∞`, ra `NaN` (`powf` ra 1).
fn js_pow(a: f64, b: f64) -> f64 {
    if b.is_nan() || (b.is_infinite() && a.abs() == 1.0) { f64::NAN } else { a.powf(b) }
}

// ── công thức ────────────────────────────────────────────────────────────────
#[derive(Debug, Clone)]
pub(crate) enum Node {
    Num(f64),
    Ref(String, Option<String>),
    Neg(Box<Node>),
    Pos(Box<Node>),
    Bin(String, Box<Node>, Box<Node>),
    Fn(String, Vec<Node>),
}
#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Num(f64),
    Id(String),
    Op(String),
}
fn tokenize(s: &str) -> Result<Vec<Tok>, String> {
    let c: Vec<char> = s.chars().collect();
    if c.len() > 500 {
        return Err("Công thức tối đa 500 ký tự".into());
    }
    let mut out = Vec::new();
    let mut i = 0;
    while i < c.len() {
        let ch = c[i];
        if ch.is_whitespace() {
            i += 1;
        } else if ch.is_ascii_digit() || ch == '.' {
            let st = i;
            while i < c.len() && (c[i].is_ascii_digit() || c[i] == '.') {
                i += 1;
            }
            let t: String = c[st..i].iter().collect();
            out.push(Tok::Num(t.parse().map_err(|_| format!("Số không hợp lệ tại vị trí {}", st + 1))?));
        } else if ch.is_ascii_alphabetic() || ch == '_' {
            let st = i;
            while i < c.len() && (c[i].is_ascii_alphanumeric() || c[i] == '_' || c[i] == '.') {
                i += 1;
            }
            out.push(Tok::Id(c[st..i].iter().collect::<String>().to_lowercase()));
        } else {
            let two: String = c[i..(i + 2).min(c.len())].iter().collect();
            if [">=", "<=", "!=", "<>", "=="].contains(&two.as_str()) {
                let v = match two.as_str() {
                    "<>" => "!=",
                    "==" => "=",
                    x => x,
                };
                out.push(Tok::Op(v.into()));
                i += 2;
            } else if "+-*/%^()<>=,".contains(ch) {
                out.push(Tok::Op(ch.to_string()));
                i += 1;
            } else {
                return Err(format!("Ký tự không hợp lệ “{ch}” trong công thức"));
            }
        }
    }
    if out.len() > 300 {
        return Err("Công thức quá dài".into());
    }
    Ok(out)
}
struct Parser {
    t: Vec<Tok>,
    p: usize,
    depth: u32,
}
impl Parser {
    fn peek_op(&self, ops: &[&str]) -> Option<String> {
        match self.t.get(self.p) {
            Some(Tok::Op(o)) if ops.contains(&o.as_str()) => Some(o.clone()),
            _ => None,
        }
    }
    fn deeper(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > 60 {
            Err("Công thức lồng nhau quá sâu".into())
        } else {
            Ok(())
        }
    }
    fn expect(&mut self, o: &str) -> Result<(), String> {
        if self.peek_op(&[o]).is_some() {
            self.p += 1;
            Ok(())
        } else {
            Err(format!("Thiếu “{o}” trong công thức"))
        }
    }
    fn cmp(&mut self) -> Result<Node, String> {
        let a = self.add()?;
        if let Some(o) = self.peek_op(&[">", ">=", "<", "<=", "=", "!="]) {
            self.p += 1;
            return Ok(Node::Bin(o, Box::new(a), Box::new(self.add()?)));
        }
        Ok(a)
    }
    fn add(&mut self) -> Result<Node, String> {
        let mut a = self.mul()?;
        while let Some(o) = self.peek_op(&["+", "-"]) {
            self.p += 1;
            a = Node::Bin(o, Box::new(a), Box::new(self.mul()?));
        }
        Ok(a)
    }
    fn mul(&mut self) -> Result<Node, String> {
        let mut a = self.unary()?;
        while let Some(o) = self.peek_op(&["*", "/", "%"]) {
            self.p += 1;
            a = Node::Bin(o, Box::new(a), Box::new(self.unary()?));
        }
        Ok(a)
    }
    fn unary(&mut self) -> Result<Node, String> {
        self.deeper()?;
        let r = if let Some(o) = self.peek_op(&["+", "-"]) {
            self.p += 1;
            let a = Box::new(self.unary()?);
            if o == "-" {
                Node::Neg(a)
            } else {
                Node::Pos(a)
            }
        } else {
            let a = self.primary()?;
            if self.peek_op(&["^"]).is_some() {
                self.p += 1;
                Node::Bin("^".into(), Box::new(a), Box::new(self.unary()?))
            } else {
                a
            }
        };
        self.depth -= 1;
        Ok(r)
    }
    fn primary(&mut self) -> Result<Node, String> {
        let Some(k) = self.t.get(self.p).cloned() else { return Err("Công thức chưa hoàn chỉnh".into()) };
        self.p += 1;
        match k {
            Tok::Num(n) => Ok(Node::Num(n)),
            Tok::Op(o) if o == "(" => {
                self.deeper()?;
                let e = self.cmp()?;
                self.expect(")")?;
                self.depth -= 1;
                Ok(e)
            }
            Tok::Id(id) => {
                if self.peek_op(&["("]).is_some() {
                    let (min, max) = match id.as_str() {
                        "round" => (1, 2),
                        "min" | "max" | "sum" | "avg" => (1, 30),
                        "abs" | "count" | "ceil" | "floor" => (1, 1),
                        "if" => (3, 3),
                        _ => return Err(format!("Hàm “{}” không được hỗ trợ", id.to_uppercase())),
                    };
                    self.p += 1;
                    self.deeper()?;
                    let mut args = Vec::new();
                    if self.peek_op(&[")"]).is_none() {
                        args.push(self.cmp()?);
                        while self.peek_op(&[","]).is_some() {
                            self.p += 1;
                            args.push(self.cmp()?);
                        }
                    }
                    self.expect(")")?;
                    self.depth -= 1;
                    if args.len() < min || args.len() > max {
                        return Err(format!("Hàm {} sai số tham số", id.to_uppercase()));
                    }
                    return Ok(Node::Fn(id, args));
                }
                let mut it = id.split('.');
                let key = it.next().unwrap_or("").to_string();
                Ok(Node::Ref(key, it.next().map(String::from)))
            }
            Tok::Op(o) => Err(format!("Không mong đợi “{o}” trong công thức")),
        }
    }
}
pub(crate) fn parse_formula(src: &str) -> Result<Node, String> {
    let t = tokenize(src)?;
    if t.is_empty() {
        return Err("Công thức trống".into());
    }
    let mut p = Parser { t, p: 0, depth: 0 };
    let tree = p.cmp()?;
    if p.p < p.t.len() {
        return Err("Công thức thừa ký hiệu".into());
    }
    Ok(tree)
}
pub(crate) fn formula_refs(n: &Node, out: &mut Vec<(String, Option<String>)>) {
    match n {
        Node::Ref(k, c) => out.push((k.clone(), c.clone())),
        Node::Neg(a) | Node::Pos(a) => formula_refs(a, out),
        Node::Bin(_, a, b) => {
            formula_refs(a, out);
            formula_refs(b, out);
        }
        Node::Fn(_, args) => args.iter().for_each(|x| formula_refs(x, out)),
        Node::Num(_) => {}
    }
}
fn eval(n: &Node, fields: &[Value], data: &Map<String, Value>) -> f64 {
    match n {
        Node::Num(v) => *v,
        Node::Ref(k, c) => lookup(fields, data, k, c.as_deref()),
        Node::Neg(a) => -eval(a, fields, data),
        Node::Pos(a) => eval(a, fields, data),
        Node::Bin(op, a, b) => {
            let (a, b) = (eval(a, fields, data), eval(b, fields, data));
            let f = |x: bool| if x { 1.0 } else { 0.0 };
            match op.as_str() {
                "+" => a + b,
                "-" => a - b,
                "*" => a * b,
                "/" => {
                    if b == 0.0 {
                        f64::NAN
                    } else {
                        a / b
                    }
                }
                "%" => {
                    if b == 0.0 {
                        f64::NAN
                    } else {
                        a % b
                    }
                }
                "^" => js_pow(a, b),
                ">" => f(a > b),
                ">=" => f(a >= b),
                "<" => f(a < b),
                "<=" => f(a <= b),
                "=" => f(a == b),
                "!=" => f(a != b),
                _ => f64::NAN,
            }
        }
        Node::Fn(name, args) => {
            if name == "if" {
                let c = eval(&args[0], fields, data);
                return eval(&args[if c != 0.0 && !c.is_nan() { 1 } else { 2 }], fields, data);
            }
            if name == "count" {
                return match &args[0] {
                    Node::Ref(k, _) => data.get(k).and_then(Value::as_array).map_or(0.0, |a| a.len() as f64),
                    _ => 0.0,
                };
            }
            let v: Vec<f64> = args.iter().map(|x| eval(x, fields, data)).collect();
            match name.as_str() {
                "round" => {
                    let m = 10f64.powi(v.get(1).map_or(0, |d| (d.round() as i32).clamp(0, 10)));
                    js_round(v[0] * m) / m
                }
                "min" => js_fold(&v, f64::INFINITY, f64::min),
                "max" => js_fold(&v, f64::NEG_INFINITY, f64::max),
                "abs" => v[0].abs(),
                "sum" => v.iter().sum(),
                "avg" => v.iter().sum::<f64>() / v.len().max(1) as f64,
                "ceil" => v[0].ceil(),
                "floor" => v[0].floor(),
                _ => f64::NAN,
            }
        }
    }
}
fn as_num(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()).unwrap_or(0.0),
        Some(Value::Bool(b)) => (*b as i32) as f64,
        _ => 0.0,
    }
}
pub(crate) fn table_totals(f: &Value, rows: Option<&Value>) -> HashMap<String, f64> {
    let mut out = HashMap::new();
    for c in f["columns"].as_array().into_iter().flatten() {
        if !matches!(vs(c, "type").as_str(), "number" | "money") {
            continue;
        }
        let k = vs(c, "key");
        let t: f64 = rows.and_then(Value::as_array).map_or(0.0, |a| a.iter().map(|r| as_num(r.get(&k))).sum());
        out.insert(k, js_round(t * 1e6) / 1e6);
    }
    out
}
fn lookup(fields: &[Value], data: &Map<String, Value>, k: &str, c: Option<&str>) -> f64 {
    let Some(f) = fields.iter().find(|f| vs(f, "key") == k) else { return 0.0 };
    if vs(f, "type") == "table" {
        let t = table_totals(f, data.get(k));
        return match c {
            Some(c) => t.get(c).copied().unwrap_or(0.0),
            None => t.values().sum(),
        };
    }
    as_num(data.get(k))
}
fn eval_formula(n: &Node, fields: &[Value], data: &Map<String, Value>) -> Option<f64> {
    let v = eval(n, fields, data);
    v.is_finite().then(|| js_round(v * 1e6) / 1e6)
}
pub(crate) fn compute_formulas(fields: &[Value], data: &mut Map<String, Value>) {
    let list: Vec<&Value> = fields.iter().filter(|f| vs(f, "type") == "formula").collect();
    for _ in 0..list.len() {
        let mut changed = false;
        for f in &list {
            let mut v = parse_formula(&vs(f, "formula")).ok().and_then(|t| eval_formula(&t, fields, data));
            if let Some(x) = v {
                if vs(f, "format") == "money" {
                    v = Some(js_round(x));
                } else if let Some(d) = f["decimals"].as_i64() {
                    let m = 10f64.powi(d as i32);
                    v = Some(js_round(x * m) / m);
                }
            }
            let nv = v.map_or(Value::Null, num);
            let k = vs(f, "key");
            if data.get(&k) != Some(&nv) {
                data.insert(k, nv);
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
}
fn check_formulas(fields: &[Value]) -> R<()> {
    let by = |k: &str| fields.iter().find(|f| vs(f, "key") == k);
    let mut deps: HashMap<String, Vec<String>> = HashMap::new();
    for f in fields.iter().filter(|f| vs(f, "type") == "formula") {
        let label = vs(f, "label");
        let tree = parse_formula(&vs(f, "formula")).map_err(|e| bad(format!("Công thức của trường “{label}”: {e}")))?;
        let mut refs = Vec::new();
        formula_refs(&tree, &mut refs);
        for (k, c) in &refs {
            let Some(g) = by(k) else { return Err(bad(format!("Công thức của trường “{label}” tham chiếu mã “{k}” không có trong biểu mẫu"))) };
            if vs(g, "type") == "table" {
                if let Some(c) = c {
                    let ok = g["columns"].as_array().is_some_and(|a| a.iter().any(|x| &vs(x, "key") == c && matches!(vs(x, "type").as_str(), "number" | "money")));
                    if !ok {
                        return Err(bad(format!("Công thức của trường “{label}”: bảng không có cột số “{c}”")));
                    }
                }
            } else if !numeric(&vs(g, "type")) {
                return Err(bad(format!("Công thức của trường “{label}”: “{}” không phải trường số / số tiền", vs(g, "label"))));
            }
            if *k == vs(f, "key") {
                return Err(bad(format!("Công thức của trường “{label}” không được tham chiếu chính nó")));
            }
        }
        deps.insert(vs(f, "key"), refs.into_iter().map(|(k, _)| k).filter(|k| by(k).is_some_and(|g| vs(g, "type") == "formula")).collect());
    }
    fn visit(k: &str, deps: &HashMap<String, Vec<String>>, st: &mut HashMap<String, u8>) -> bool {
        match st.get(k) {
            Some(2) => return true,
            Some(1) => return false,
            _ => {}
        }
        st.insert(k.into(), 1);
        for d in deps.get(k).into_iter().flatten() {
            if !visit(d, deps, st) {
                return false;
            }
        }
        st.insert(k.into(), 2);
        true
    }
    let mut st = HashMap::new();
    for k in deps.keys() {
        if !visit(k, &deps, &mut st) {
            return Err(bad("Các công thức tham chiếu vòng tròn"));
        }
    }
    Ok(())
}

// ── HTML có định dạng: danh sách trắng ───────────────────────────────────────
const ALLOWED: [&str; 29] = [
    "p", "br", "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "ul", "ol", "li", "h2", "h3", "h4", "blockquote", "a", "table",
    "thead", "tbody", "tr", "td", "th", "div", "span", "hr", "pre",
];
const DROP_CONTENT: [&str; 17] = [
    "script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "textarea", "select", "title", "head", "xml",
    "frameset", "applet", "frame",
];
const DROP_VOID: [&str; 3] = ["base", "link", "meta"];

struct Tag {
    closing: bool,
    name: String,
    attrs: Vec<(String, String)>,
    self_close: bool,
    len: usize,
}
fn read_tag(c: &[char]) -> Option<Tag> {
    let mut i = 1;
    let closing = c.get(i) == Some(&'/');
    if closing {
        i += 1;
    }
    if !c.get(i)?.is_ascii_alphabetic() {
        return None;
    }
    let mut name = String::new();
    while i < c.len() && c[i].is_ascii_alphanumeric() {
        name.push(c[i].to_ascii_lowercase());
        i += 1;
    }
    let mut attrs = Vec::new();
    let mut self_close = false;
    loop {
        let ws = c.get(i).is_some_and(|x| x.is_whitespace());
        while c.get(i).is_some_and(|x| x.is_whitespace()) {
            i += 1;
        }
        match c.get(i)? {
            '>' => break,
            '/' if c.get(i + 1) == Some(&'>') => {
                self_close = true;
                i += 1;
                break;
            }
            _ if !ws => return None,
            _ => {}
        }
        let mut an = String::new();
        while i < c.len() && !c[i].is_whitespace() && !"\"'>=/".contains(c[i]) {
            an.push(c[i].to_ascii_lowercase());
            i += 1;
        }
        if an.is_empty() {
            return None;
        }
        let mut j = i;
        while c.get(j).is_some_and(|x| x.is_whitespace()) {
            j += 1;
        }
        let mut av = String::new();
        if c.get(j) == Some(&'=') {
            i = j + 1;
            while c.get(i).is_some_and(|x| x.is_whitespace()) {
                i += 1;
            }
            let q = *c.get(i)?;
            if q == '"' || q == '\'' {
                i += 1;
                while *c.get(i)? != q {
                    av.push(c[i]);
                    i += 1;
                }
                i += 1;
            } else {
                while i < c.len() && !c[i].is_whitespace() && !"\"'>".contains(c[i]) {
                    av.push(c[i]);
                    i += 1;
                }
            }
        }
        attrs.push((an, av));
    }
    Some(Tag { closing, name, attrs, self_close, len: i + 1 })
}
/// Độ dài thực thể `&...;` hợp lệ ở đầu `c` (0 nếu không phải).
fn entity_len(c: &[char]) -> usize {
    let s: String = c.iter().take(40).collect();
    let Some(end) = s.find(';') else { return 0 };
    let body = &s[1..end];
    let ok = if let Some(n) = body.strip_prefix("#x").or_else(|| body.strip_prefix("#X")) {
        (1..=6).contains(&n.len()) && n.chars().all(|c| c.is_ascii_hexdigit())
    } else if let Some(n) = body.strip_prefix('#') {
        (1..=7).contains(&n.len()) && n.chars().all(|c| c.is_ascii_digit())
    } else {
        (2..=31).contains(&body.len()) && body.starts_with(|c: char| c.is_ascii_alphabetic()) && body.chars().all(|c| c.is_ascii_alphanumeric())
    };
    if ok {
        body.len() + 2
    } else {
        0
    }
}
fn decode_entities(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '&' && c.get(i + 1) == Some(&'#') {
            let hex = matches!(c.get(i + 2), Some('x' | 'X'));
            let mut j = i + if hex { 3 } else { 2 };
            let st = j;
            while j < c.len() && (if hex { c[j].is_ascii_hexdigit() } else { c[j].is_ascii_digit() }) {
                j += 1;
            }
            if j > st {
                let t: String = c[st..j].iter().collect();
                let n = u32::from_str_radix(&t, if hex { 16 } else { 10 }).unwrap_or(0x10ffff);
                out.push(char::from_u32(n.min(0x10ffff)).unwrap_or('\u{fffd}'));
                i = if c.get(j) == Some(&';') { j + 1 } else { j };
                continue;
            }
        }
        out.push(c[i]);
        i += 1;
    }
    out.replace("&colon;", ":").replace("&tab;", "\t").replace("&newline;", "\n").replace("&amp;", "&")
}
fn safe_href(v: &str) -> Option<String> {
    let s: String = decode_entities(v).chars().filter(|c| *c > ' ' && !('\u{7f}'..='\u{9f}').contains(c)).collect();
    let l = s.to_ascii_lowercase();
    let anchor = l.strip_prefix('#').is_some_and(|r| r.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'));
    let local = s.starts_with('/') && !s.starts_with("//") && !s.starts_with("/\\");
    (l.starts_with("http:") || l.starts_with("https:") || l.starts_with("mailto:") || anchor || local).then(|| s.replace('"', "%22"))
}
fn esc_attr(s: &str) -> String {
    s.replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
pub(crate) fn sanitize_html(input: &str) -> String {
    let c: Vec<char> = input.chars().take(200_000).collect();
    let mut out = String::new();
    let mut stack: Vec<String> = Vec::new();
    let mut i = 0;
    let find = |from: usize, pat: &str| {
        let p: Vec<char> = pat.chars().collect();
        (from..c.len()).find(|&k| k + p.len() <= c.len() && c[k..k + p.len()].iter().zip(&p).all(|(a, b)| a.eq_ignore_ascii_case(b)))
    };
    while i < c.len() && out.len() <= 200_000 {
        let ch = c[i];
        if ch == '<' {
            if c[i..].starts_with(&['<', '!', '-', '-']) {
                i = find(i + 4, "-->").map_or(c.len(), |e| e + 3);
                continue;
            }
            if matches!(c.get(i + 1), Some('!' | '?')) {
                i = find(i, ">").map_or(c.len(), |e| e + 1);
                continue;
            }
            let Some(t) = read_tag(&c[i..c.len().min(i + 2000)]) else {
                out.push_str("&lt;");
                i += 1;
                continue;
            };
            i += t.len;
            let name = t.name.as_str();
            if DROP_CONTENT.contains(&name) {
                if !t.closing && !t.self_close {
                    i = match find(i, &format!("</{name}")) {
                        Some(s) => find(s, ">").map_or(c.len(), |e| e + 1),
                        None => c.len(),
                    };
                }
                continue;
            }
            if DROP_VOID.contains(&name) || !(ALLOWED.contains(&name) || name == "code") {
                continue;
            }
            if t.closing {
                if let Some(k) = stack.iter().rposition(|x| x == name) {
                    while stack.len() > k {
                        out.push_str(&format!("</{}>", stack.pop().unwrap_or_default()));
                    }
                }
                continue;
            }
            let mut attrs = String::new();
            let digits = |v: &str, max: usize| !v.is_empty() && v.len() <= max && v.chars().all(|c| c.is_ascii_digit());
            for (an, av) in &t.attrs {
                if name == "a" && an == "href" {
                    if let Some(h) = safe_href(av) {
                        attrs.push_str(&format!(" href=\"{}\"", esc_attr(&h)));
                    }
                }
                if (name == "td" || name == "th") && (an == "colspan" || an == "rowspan") && digits(av, 2) {
                    attrs.push_str(&format!(" {an}=\"{av}\""));
                }
                if name == "ol" && an == "start" && digits(av, 4) {
                    attrs.push_str(&format!(" start=\"{av}\""));
                }
            }
            if name == "a" {
                attrs.push_str(" rel=\"noopener noreferrer\" target=\"_blank\"");
            }
            if name == "br" || name == "hr" {
                out.push_str(&format!("<{name}>"));
                continue;
            }
            if stack.len() > 100 {
                continue;
            }
            out.push_str(&format!("<{name}{attrs}>"));
            stack.push(name.to_string());
            continue;
        }
        match ch {
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '&' => {
                let n = entity_len(&c[i..]);
                if n > 0 {
                    out.extend(&c[i..i + n]);
                    i += n;
                    continue;
                }
                out.push_str("&amp;");
            }
            x => out.push(x),
        }
        i += 1;
    }
    while let Some(t) = stack.pop() {
        out.push_str(&format!("</{t}>"));
    }
    out.trim().to_string()
}
pub(crate) fn html_to_text(html: &str) -> String {
    let c: Vec<char> = html.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '<' {
            if let Some(e) = (i..c.len()).find(|&k| c[k] == '>') {
                let t: String = c[i + 1..e].iter().collect::<String>().to_lowercase();
                let name: String = t.trim_start_matches('/').chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
                if name == "br" || (t.starts_with('/') && ["p", "div", "li", "h1", "h2", "h3", "h4", "tr", "blockquote", "pre"].contains(&name.as_str())) {
                    out.push('\n');
                } else if t.starts_with('/') && (name == "td" || name == "th") {
                    out.push('\t');
                } else if name == "li" {
                    out.push_str("- ");
                }
                i = e + 1;
                continue;
            }
        }
        out.push(c[i]);
        i += 1;
    }
    let mut t = decode_entities(&out).replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"");
    while t.contains(" \n") || t.contains("\t\n") {
        t = t.replace(" \n", "\n").replace("\t\n", "\n");
    }
    while t.contains("\n\n\n") {
        t = t.replace("\n\n\n", "\n\n");
    }
    t.trim().to_string()
}

// ── bảng ─────────────────────────────────────────────────────────────────────
pub(crate) fn norm_columns(list: &Value, label: &str) -> R<Vec<Value>> {
    let Some(a) = list.as_array().filter(|a| !a.is_empty()) else { return Err(bad(format!("Trường bảng “{label}” cần ít nhất một cột"))) };
    if a.len() > 20 {
        return Err(bad(format!("Trường bảng “{label}” tối đa 20 cột")));
    }
    let mut keys = HashSet::new();
    let mut out = Vec::new();
    for (i, c) in a.iter().enumerate() {
        let lbl = cut(vs(c, "label").trim(), 100);
        if lbl.is_empty() {
            return Err(bad(format!("Bảng “{label}”: cột thứ {} chưa có tên", i + 1)));
        }
        let mut key = vs(c, "key").trim().to_lowercase();
        if !key_ok(&key, 30) {
            let mut k = String::new();
            for ch in unaccent(&lbl).chars() {
                if ch.is_ascii_alphanumeric() {
                    k.push(ch);
                } else if !k.is_empty() && !k.ends_with('_') {
                    k.push('_');
                }
            }
            key = cut(k.trim_end_matches('_'), 30);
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
        let mut ty = vs(c, "type");
        if !COL_TYPES.iter().any(|(k, _)| *k == ty) {
            ty = "text".into();
        }
        let mut o = json!({ "key": key, "label": lbl, "type": ty, "required": truthy(&c["required"]) });
        if ty == "number" || ty == "money" {
            o["total"] = json!(c.get("total").map_or(true, truthy));
        }
        if ty == "select" {
            let raw: Vec<String> = match c["options"].as_array() {
                Some(a) => a.iter().map(as_str).collect(),
                None => vs(c, "options").split(['\n', ';']).map(String::from).collect(),
            };
            let opts = uniq_trim(raw);
            if opts.is_empty() {
                return Err(bad(format!("Bảng “{label}”, cột “{lbl}” cần ít nhất một lựa chọn")));
            }
            o["options"] = json!(opts);
        }
        out.push(o);
    }
    Ok(out)
}
fn uniq_trim(raw: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    raw.iter().map(|x| x.trim().to_string()).filter(|x| !x.is_empty() && seen.insert(x.clone())).take(100).collect()
}
fn date_vn(s: &str) -> Option<String> {
    let b = s.as_bytes();
    if b.len() >= 10 && b[4] == b'-' && b[7] == b'-' && s.get(..10)?.chars().filter(char::is_ascii_digit).count() == 8 {
        return Some(s[..10].to_string());
    }
    let p: Vec<&str> = s.split(['/', '.', '-']).collect();
    if p.len() == 3 && p[2].len() == 4 && p[0].len() <= 2 && p[1].len() <= 2 && p.iter().all(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit())) {
        return Some(format!("{}-{:0>2}-{:0>2}", p[2], p[1], p[0]));
    }
    None
}
fn clean_cell(col: &Value, v: &Value, wh: &str) -> R<Value> {
    let v = match v {
        Value::String(s) => json!(s.trim()),
        x => x.clone(),
    };
    if v.is_null() || v.as_str() == Some("") {
        return Ok(Value::Null);
    }
    let label = vs(col, "label");
    let ty = vs(col, "type");
    match ty.as_str() {
        "number" | "money" => {
            let n = if ty == "number" { parse_vi_number(&v) } else { parse_money(&v) };
            let n = n.ok_or_else(|| bad(format!("{wh}: “{label}” phải là số{}", if ty == "money" { " tiền" } else { "" })))?;
            if n.abs() > 1e15 {
                return Err(bad(format!("{wh}: “{label}” quá lớn")));
            }
            Ok(num(n))
        }
        "date" => date_vn(&as_str(&v)).map(|d| json!(d)).ok_or_else(|| bad(format!("{wh}: “{label}” không phải ngày hợp lệ (dd/mm/yyyy)"))),
        "select" => {
            let s = as_str(&v);
            let opts: Vec<String> = col["options"].as_array().into_iter().flatten().map(as_str).collect();
            opts.iter()
                .find(|x| **x == s)
                .or_else(|| opts.iter().find(|x| unaccent(x) == unaccent(&s)))
                .map(|x| json!(x))
                .ok_or_else(|| bad(format!("{wh}: “{label}” — lựa chọn “{s}” không hợp lệ")))
        }
        _ => {
            let s = as_str(&v);
            if s.chars().count() > 2000 {
                return Err(bad(format!("{wh}: “{label}” tối đa 2.000 ký tự")));
            }
            Ok(json!(s))
        }
    }
}
pub(crate) fn clean_table(f: &Value, v: &Value, draft: bool) -> R<Value> {
    let v = parse_json(v);
    let max = f["max_rows"].as_u64().unwrap_or(200).min(500) as usize;
    let cols = f["columns"].as_array().cloned().unwrap_or_default();
    let label = vs(f, "label");
    let mut rows = Vec::new();
    for raw in v.as_array().into_iter().flatten() {
        if !raw.is_object() && !raw.is_array() {
            continue;
        }
        let mut row = Map::new();
        let mut any = false;
        for (i, c) in cols.iter().enumerate() {
            let k = vs(c, "key");
            let src = match raw.as_array() {
                Some(a) => a.get(i),
                None => raw.get(&k),
            };
            let cell = clean_cell(c, src.unwrap_or(&Value::Null), &format!("{label}, dòng {}", rows.len() + 1))?;
            any |= !cell.is_null();
            row.insert(k, cell);
        }
        if !any {
            continue;
        }
        if !draft {
            if let Some(c) = cols.iter().find(|c| truthy(&c["required"]) && row.get(&vs(c, "key")).is_none_or(Value::is_null)) {
                return Err(bad(format!("{label}, dòng {}: cột “{}” là bắt buộc", rows.len() + 1, vs(c, "label"))));
            }
        }
        rows.push(Value::Object(row));
        if rows.len() > max {
            return Err(bad(format!("{label}: tối đa {max} dòng")));
        }
    }
    Ok(Value::Array(rows))
}

// ── định nghĩa trường ────────────────────────────────────────────────────────
pub(crate) fn norm_fields(list: &Value) -> R<Vec<Value>> {
    let list = match list {
        Value::Null => return Ok(vec![]),
        Value::String(s) => serde_json::from_str::<Value>(s).map_err(|_| bad("Biểu mẫu không hợp lệ"))?,
        x => x.clone(),
    };
    let Some(a) = list.as_array() else { return Err(bad("Biểu mẫu không hợp lệ")) };
    if a.len() > 80 {
        return Err(bad("Biểu mẫu tối đa 80 trường"));
    }
    let mut keys = HashSet::new();
    let mut titles = 0;
    let mut out = Vec::new();
    for (i, f) in a.iter().enumerate() {
        let label = cut(vs(f, "label").trim(), 200);
        if label.is_empty() {
            return Err(bad(format!("Trường thứ {} chưa có tên", i + 1)));
        }
        let mut ty = vs(f, "type");
        if !is_field_type(&ty) {
            ty = "text".into();
        }
        let mut key = vs(f, "key").trim().to_lowercase();
        if ty == "title" && key.is_empty() {
            titles += 1;
            key = format!("tieu_de_nhom_{titles}");
        }
        if !key_ok(&key, 40) {
            return Err(bad(format!("Mã trường của \"{label}\" không hợp lệ (chữ thường không dấu, số, gạch dưới; bắt đầu bằng chữ)")));
        }
        if ["title", "followers", "file_ids", "urgent"].contains(&key.as_str()) {
            return Err(bad(format!("Mã trường \"{key}\" trùng tên dành riêng của hệ thống")));
        }
        if !keys.insert(key.clone()) {
            return Err(bad(format!("Mã trường \"{key}\" bị trùng")));
        }
        let mut o = json!({ "key": key, "label": label, "type": ty, "required": !no_input(&ty) && truthy(&f["required"]) });
        if truthy(&f["help"]) {
            o["help"] = json!(cut(vs(f, "help").trim(), 300));
        }
        match ty.as_str() {
            "select" => {
                let raw: Vec<String> = match f["options"].as_array() {
                    Some(a) => a.iter().map(as_str).collect(),
                    None => vs(f, "options").split('\n').map(String::from).collect(),
                };
                let opts = uniq_trim(raw);
                if opts.is_empty() {
                    return Err(bad(format!("Trường \"{label}\" cần ít nhất một lựa chọn")));
                }
                o["options"] = json!(opts);
            }
            "table" => {
                o["columns"] = json!(norm_columns(&f["columns"], &label)?);
                if let Some(m) = to_int(&f["max_rows"]).filter(|m| *m > 0) {
                    o["max_rows"] = json!(m.min(500));
                }
            }
            "formula" => {
                let src = cut(vs(f, "formula").trim(), 500);
                if src.is_empty() {
                    return Err(bad(format!("Trường công thức \"{label}\" chưa có công thức")));
                }
                o["formula"] = json!(src);
                let fmt = if vs(f, "format") == "money" { "money" } else { "number" };
                o["format"] = json!(fmt);
                if let Some(d) = to_int(&f["decimals"]).filter(|d| (0..=6).contains(d)) {
                    if fmt == "number" {
                        o["decimals"] = json!(d);
                    }
                }
            }
            "table_ref" => {
                let tid = cut(as_str(&f["table_id"]).trim(), 60);
                if tid.is_empty() {
                    return Err(bad(format!("Trường \"{label}\" cần chọn bảng dữ liệu nguồn")));
                }
                o["table_id"] = json!(tid);
                if truthy(&f["table_name"]) {
                    o["table_name"] = json!(cut(&vs(f, "table_name"), 200));
                }
            }
            _ => {}
        }
        if truthy(&f["approver_step"]) && ty != "title" {
            let s = as_str(&f["approver_step"]).trim().to_string();
            if !step_ref_ok(&s) {
                return Err(bad(format!("Trường \"{label}\": bước duyệt chỉ định không hợp lệ")));
            }
            o["approver_step"] = json!(s);
        }
        out.push(o);
    }
    check_formulas(&out)?;
    Ok(out)
}

// ── dữ liệu nhập ─────────────────────────────────────────────────────────────
pub(crate) struct DataOpts<'a> {
    pub draft: bool,
    /// Người tải tệp + đề xuất (để kiểm tệp của trường "nhiều tệp"); None = không kiểm.
    pub check: Option<(i64, Option<i64>)>,
    /// Chỉ xử lý các trường thỏa; mặc định bỏ trường dành cho người duyệt.
    pub only: Option<&'a HashSet<String>>,
    pub base: Option<&'a Map<String, Value>>,
}
impl Default for DataOpts<'_> {
    fn default() -> Self {
        Self { draft: false, check: None, only: None, base: None }
    }
}
fn norm_datetime(s: &str) -> Option<String> {
    let d = s.get(..10).filter(|d| date_vn(d).as_deref() == Some(d))?;
    let rest = &s[10..];
    if rest.is_empty() {
        return Some(d.to_string());
    }
    let t = rest.trim_start_matches([' ', 'T']).get(..5)?;
    let secs = rest.get(7..9).filter(|_| rest.get(6..7) == Some(":")).unwrap_or("00");
    (t.as_bytes()[2] == b':').then(|| format!("{d} {t}:{secs}"))
}
pub(crate) fn empty_value(v: &Value) -> bool {
    v.is_null() || v.as_str() == Some("") || v.as_array().is_some_and(Vec::is_empty)
}
pub(crate) async fn clean_value(db: &SqlitePool, f: &Value, v: &Value, o: &DataOpts<'_>) -> R<Value> {
    let ty = vs(f, "type");
    let label = vs(f, "label");
    let v = match v {
        Value::String(s) if ty != "richtext" => json!(s.trim()),
        x => x.clone(),
    };
    if empty_value(&v) || (ty == "checkbox" && !truthy(&v)) {
        return Ok(match ty.as_str() {
            "checkbox" => json!(false),
            "users" | "files" | "table" => json!([]),
            _ => Value::Null,
        });
    }
    Ok(match ty.as_str() {
        "number" => {
            let n = parse_vi_number(&v).ok_or_else(|| bad(format!("{label} phải là số")))?;
            if n.abs() > 1e15 {
                return Err(bad(format!("{label} quá lớn")));
            }
            num(n)
        }
        "money" => {
            let n = match v.as_f64() {
                Some(n) => Some(js_round(n)),
                None => as_str(&v).chars().filter(|c| c.is_ascii_digit() || *c == '-').collect::<String>().parse().ok(),
            };
            let n = n.filter(|n| *n >= 0.0).ok_or_else(|| bad(format!("{label} phải là số tiền hợp lệ")))?;
            if n > 1e15 {
                return Err(bad(format!("{label} quá lớn")));
            }
            num(n)
        }
        "date" => {
            let s = cut(&as_str(&v), 10);
            if date_vn(&s).as_deref() != Some(s.as_str()) {
                return Err(bad(format!("{label} không phải ngày hợp lệ")));
            }
            json!(s)
        }
        "datetime" => json!(norm_datetime(&as_str(&v)).ok_or_else(|| bad(format!("{label} không phải ngày giờ hợp lệ")))?),
        "select" => {
            let s = as_str(&v);
            if !f["options"].as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(&s))) {
                return Err(bad(format!("{label}: lựa chọn không hợp lệ")));
            }
            json!(s)
        }
        "checkbox" => json!(true),
        "user" => match to_int(&v) {
            Some(id) if user_exists(db, id).await => json!(id),
            _ => return Err(bad(format!("{label}: người dùng không tồn tại"))),
        },
        "users" => {
            let mut l = filter_users(db, &uniq_ints(&v)).await;
            l.truncate(100);
            json!(l)
        }
        "files" => {
            let mut l = uniq_ints(&v);
            l.truncate(50);
            if let Some((uid, rid)) = o.check {
                for id in &l {
                    let x = one(db, "SELECT entity, entity_id, uploaded_by, deleted_at FROM files WHERE id = ?", &[P::I(*id)]).await;
                    let ok = x.is_some_and(|x| {
                        x["deleted_at"].is_null()
                            && ((vs(&x, "entity") == "request" && rid.is_some() && x["entity_id"].as_i64() == rid)
                                || (vs(&x, "entity").is_empty() && vi(&x, "uploaded_by") == uid))
                    });
                    if !ok {
                        return Err(bad(format!("{label}: tệp #{id} không hợp lệ (không tồn tại hoặc không do bạn tải lên)")));
                    }
                }
            }
            json!(l)
        }
        "table" => clean_table(f, &v, o.draft)?,
        "table_ref" => {
            let (id, lbl) = match v.as_object() {
                Some(m) => (m.get("id").map(as_str).unwrap_or_default(), m.get("label").map(as_str).unwrap_or_default()),
                None => (as_str(&v), String::new()),
            };
            if id.is_empty() {
                Value::Null
            } else {
                json!({ "id": cut(&id, 100), "label": cut(&lbl, 500) })
            }
        }
        "richtext" => {
            let s = sanitize_html(&as_str(&v));
            if s.chars().count() > 100_000 {
                return Err(bad(format!("{label} quá dài")));
            }
            if html_to_text(&s).is_empty() {
                Value::Null
            } else {
                json!(s)
            }
        }
        other => {
            let s = as_str(&v);
            let max = if other == "textarea" { 20_000 } else { 1000 };
            if s.chars().count() > max {
                return Err(bad(format!("{label} tối đa {max} ký tự")));
            }
            json!(s)
        }
    })
}
pub(crate) async fn validate_data(db: &SqlitePool, fields: &[Value], input: &Value, o: DataOpts<'_>) -> R<Map<String, Value>> {
    let input = parse_json(input);
    let input = input.as_object().cloned().unwrap_or_default();
    let selected = |f: &Value| match o.only {
        Some(s) => s.contains(&vs(f, "key")),
        None => !truthy(&f["approver_step"]),
    };
    let mut out = Map::new();
    if let Some(base) = o.base {
        for f in fields.iter().filter(|f| !no_input(&vs(f, "type")) && !selected(f)) {
            let k = vs(f, "key");
            if let Some(v) = base.get(&k) {
                out.insert(k, v.clone());
            }
        }
    }
    for f in fields {
        let ty = vs(f, "type");
        if no_input(&ty) || !selected(f) {
            continue;
        }
        let k = vs(f, "key");
        let v = clean_value(db, f, input.get(&k).unwrap_or(&Value::Null), &o).await?;
        let empty = v.is_null() || v == json!(false) || v.as_array().is_some_and(Vec::is_empty);
        if empty && truthy(&f["required"]) && !o.draft {
            let l = vs(f, "label");
            return Err(bad(match ty.as_str() {
                "checkbox" => format!("Cần xác nhận: {l}"),
                "files" => format!("{l}: cần đính kèm ít nhất 1 tệp"),
                "table" => format!("{l}: cần nhập ít nhất 1 dòng"),
                _ => format!("{l} là bắt buộc"),
            }));
        }
        out.insert(k, v);
    }
    compute_formulas(fields, &mut out);
    Ok(out)
}

// ── điều kiện đơn ────────────────────────────────────────────────────────────
pub(crate) fn norm_condition(cond: &Value, fields: &[Value], step: &str) -> R<Option<Value>> {
    if !truthy(&cond["field"]) {
        return Ok(None);
    }
    let f = fields
        .iter()
        .find(|f| vs(f, "key") == vs(cond, "field") && COND_TYPES.contains(&vs(f, "type").as_str()))
        .ok_or_else(|| bad(format!("Điều kiện của bước \"{step}\" phải dựa trên trường số, số tiền, công thức, danh sách chọn hoặc ô đánh dấu")))?;
    let op = vs(cond, "op");
    if !OPS.iter().any(|(k, _)| *k == op) || op == "contains" {
        return Err(bad(format!("Toán tử điều kiện của bước \"{step}\" không hợp lệ")));
    }
    let raw = &cond["value"];
    let ty = vs(f, "type");
    let value = if matches!(ty.as_str(), "number" | "money" | "formula") {
        let s = as_str(raw).trim().to_string();
        let n = if money_field(f) {
            s.chars().filter(|c| c.is_ascii_digit() || *c == '-').collect::<String>().parse::<f64>().ok()
        } else {
            s.replace(',', ".").parse::<f64>().ok()
        };
        num(n.ok_or_else(|| bad(format!("Giá trị điều kiện của bước \"{step}\" phải là số")))?)
    } else {
        if op != "=" && op != "!=" {
            return Err(bad(format!("Điều kiện theo trường \"{}\" chỉ dùng phép so sánh bằng / khác", vs(f, "label"))));
        }
        if ty == "select" {
            let s = as_str(raw);
            if !f["options"].as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(&s))) {
                return Err(bad(format!("Giá trị điều kiện của bước \"{step}\" không có trong danh sách chọn")));
            }
            json!(s)
        } else {
            json!(as_bool(raw))
        }
    };
    Ok(Some(json!({ "field": vs(f, "key"), "op": op, "value": value })))
}
fn cmp_f(a: f64, op: &str, b: f64) -> bool {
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
pub(crate) fn eval_condition(cond: &Value, fields: &[Value], data: &Map<String, Value>) -> bool {
    let key = vs(cond, "field");
    let Some(f) = fields.iter().find(|f| vs(f, "key") == key) else { return true };
    let op = vs(cond, "op");
    let v = data.get(&key);
    let ty = vs(f, "type");
    if matches!(ty.as_str(), "number" | "money" | "formula") {
        return cmp_f(as_num(v), &op, as_num(Some(&cond["value"])));
    }
    let (a, b) = if ty == "checkbox" {
        (truthy(v.unwrap_or(&Value::Null)).to_string(), truthy(&cond["value"]).to_string())
    } else {
        (v.map(as_str).unwrap_or_default(), as_str(&cond["value"]))
    };
    match op.as_str() {
        "=" => a == b,
        "!=" => a != b,
        _ => true,
    }
}
pub(crate) fn cond_text(cond: &Value, fields: &[Value]) -> String {
    let Some(f) = fields.iter().find(|f| vs(f, "key") == vs(cond, "field")) else { return String::new() };
    let v = &cond["value"];
    let val = if money_field(f) {
        fmt_money(v)
    } else if matches!(vs(f, "type").as_str(), "number" | "formula") {
        fmt_num(v.as_f64().unwrap_or(0.0), 3)
    } else if vs(f, "type") == "checkbox" {
        if truthy(v) { "Có".into() } else { "Không".into() }
    } else {
        as_str(v)
    };
    format!("{} {} {val}", vs(f, "label"), op_text(&vs(cond, "op")))
}

// ── điều kiện nhóm AND/OR ────────────────────────────────────────────────────
pub(crate) async fn norm_cond_tree(db: &SqlitePool, tree: &Value, fields: &[Value], wh: &str) -> R<Option<Value>> {
    if !tree.is_object() {
        return Ok(None);
    }
    let groups = tree["groups"].as_array().cloned().unwrap_or_default();
    if groups.len() > 10 {
        return Err(bad(format!("{wh}: tối đa 10 nhóm điều kiện")));
    }
    let m = |v: &Value| if vs(v, "match") == "any" { "any" } else { "all" };
    let mut out = Vec::new();
    for g in &groups {
        let mut items = Vec::new();
        for it in g["items"].as_array().into_iter().flatten().take(20) {
            let kind = if truthy(&it["kind"]) { vs(it, "kind") } else if truthy(&it["expr"]) { "expr".into() } else { "field".into() };
            if !["field", "expr", "dept"].contains(&kind.as_str()) {
                return Err(bad(format!("{wh}: loại điều kiện không hợp lệ")));
            }
            if kind == "dept" {
                let mut l = Vec::new();
                for id in uniq_ints(&it["ids"]) {
                    if dept_exists(db, id).await {
                        l.push(id);
                    }
                }
                if l.is_empty() {
                    return Err(bad(format!("{wh}: điều kiện theo phòng/tổ cần chọn ít nhất một phòng/tổ")));
                }
                items.push(json!({ "kind": kind, "op": if vs(it, "op") == "not_in" { "not_in" } else { "in" }, "ids": l }));
                continue;
            }
            let op = vs(it, "op");
            if !OPS.iter().any(|(k, _)| *k == op) {
                return Err(bad(format!("{wh}: phép so sánh không hợp lệ")));
            }
            if kind == "expr" {
                let src = vs(it, "expr");
                let t = parse_formula(&src).map_err(|e| bad(format!("{wh}: công thức điều kiện — {e}")))?;
                let mut refs = Vec::new();
                formula_refs(&t, &mut refs);
                if let Some((k, _)) = refs.iter().find(|(k, _)| !fields.iter().any(|f| &vs(f, "key") == k)) {
                    return Err(bad(format!("{wh}: công thức điều kiện — mã “{k}” không có trong biểu mẫu")));
                }
                let n = parse_vi_number(&it["value"]).ok_or_else(|| bad(format!("{wh}: giá trị so sánh của công thức phải là số")))?;
                let op = if op == "contains" { "=".to_string() } else { op };
                items.push(json!({ "kind": kind, "expr": cut(&src, 500), "op": op, "value": num(n) }));
                continue;
            }
            let f = fields
                .iter()
                .find(|f| vs(f, "key") == vs(it, "field"))
                .ok_or_else(|| bad(format!("{wh}: trường “{}” không có trong biểu mẫu", vs(it, "field"))))?;
            let ty = vs(f, "type");
            let label = vs(f, "label");
            let value = if numeric(&ty) {
                let n = if money_field(f) { parse_money(&it["value"]) } else { parse_vi_number(&it["value"]) };
                let n = n.ok_or_else(|| bad(format!("{wh}: giá trị so sánh với “{label}” phải là số")))?;
                if op == "contains" {
                    return Err(bad(format!("{wh}: “có chứa” chỉ dùng cho trường chữ")));
                }
                num(n)
            } else if ty == "checkbox" {
                if op != "=" && op != "!=" {
                    return Err(bad(format!("{wh}: “{label}” chỉ so sánh bằng / khác")));
                }
                json!(as_bool(&it["value"]))
            } else if ["select", "select_multi", "text", "textarea", "table_ref", "user", "date"].contains(&ty.as_str()) {
                let s = cut(as_str(&it["value"]).trim(), 200);
                if ty == "select" && op != "contains" && !f["options"].as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(&s))) {
                    return Err(bad(format!("{wh}: giá trị “{s}” không có trong danh sách chọn của “{label}”")));
                }
                if [">", ">=", "<", "<="].contains(&op.as_str()) && ty != "date" {
                    return Err(bad(format!("{wh}: “{label}” chỉ so sánh bằng / khác / có chứa")));
                }
                json!(s)
            } else {
                return Err(bad(format!("{wh}: không đặt điều kiện được theo trường “{label}” (kiểu {ty})")));
            };
            items.push(json!({ "kind": "field", "field": vs(f, "key"), "op": op, "value": value }));
        }
        if !items.is_empty() {
            out.push(json!({ "match": m(g), "items": items }));
        }
    }
    Ok((!out.is_empty()).then(|| json!({ "match": m(tree), "groups": out })))
}
/// `dept_in(ids)` → người đề xuất thuộc các phòng này (gồm phòng con)?
pub(crate) async fn eval_cond_tree(db: &SqlitePool, tree: &Value, fields: &[Value], data: &Map<String, Value>, req_dept: Option<i64>) -> bool {
    let Some(groups) = tree["groups"].as_array().filter(|g| !g.is_empty()) else { return true };
    let mut results = Vec::new();
    for g in groups {
        let mut r = Vec::new();
        for it in g["items"].as_array().into_iter().flatten() {
            r.push(match vs(it, "kind").as_str() {
                "dept" => {
                    let set = with_desc(db, &uniq_ints(&it["ids"])).await;
                    let inside = req_dept.is_some_and(|d| set.contains(&d));
                    if vs(it, "op") == "not_in" { !inside } else { inside }
                }
                "expr" => {
                    let v = parse_formula(&vs(it, "expr")).ok().and_then(|t| eval_formula(&t, fields, data));
                    cmp_f(v.unwrap_or(0.0), &vs(it, "op"), as_num(Some(&it["value"])))
                }
                "field" => eval_item(it, fields, data),
                _ => false,
            });
        }
        results.push(if vs(g, "match") == "any" { r.iter().any(|x| *x) } else { r.iter().all(|x| *x) });
    }
    if vs(tree, "match") == "any" {
        results.iter().any(|x| *x)
    } else {
        results.iter().all(|x| *x)
    }
}
fn eval_item(it: &Value, fields: &[Value], data: &Map<String, Value>) -> bool {
    let key = vs(it, "field");
    let Some(f) = fields.iter().find(|f| vs(f, "key") == key) else { return true };
    let op = vs(it, "op");
    let v = data.get(&key).cloned().unwrap_or(Value::Null);
    let ty = vs(f, "type");
    if numeric(&ty) {
        return cmp_f(as_num(Some(&v)), &op, as_num(Some(&it["value"])));
    }
    if ty == "checkbox" {
        return (truthy(&v) == truthy(&it["value"])) == (op == "=");
    }
    let want = as_str(&it["value"]);
    if let Some(a) = v.as_array() {
        let has = a.iter().any(|x| unaccent(&as_str(x)) == unaccent(&want));
        return match op.as_str() {
            "!=" => !has,
            "=" | "contains" => has,
            _ => false,
        };
    }
    let a = if ty == "table_ref" { vs(&v, "label") } else { as_str(&v) };
    match op.as_str() {
        "contains" => unaccent(&a).contains(&unaccent(&want)),
        ">" | ">=" | "<" | "<=" if ty == "date" => !a.is_empty() && cmp_f(a.cmp(&want) as i32 as f64, &op, 0.0),
        "=" => unaccent(&a) == unaccent(&want),
        _ => unaccent(&a) != unaccent(&want),
    }
}
pub(crate) async fn cond_tree_text(db: &SqlitePool, tree: &Value, fields: &[Value]) -> String {
    let Some(groups) = tree["groups"].as_array() else { return String::new() };
    let mut gs = Vec::new();
    for x in groups {
        let mut items = Vec::new();
        for it in x["items"].as_array().into_iter().flatten() {
            let t = match vs(it, "kind").as_str() {
                "dept" => {
                    let mut n = Vec::new();
                    for id in uniq_ints(&it["ids"]) {
                        n.push(dept_name(db, id).await);
                    }
                    format!("người lập {} {}", if vs(it, "op") == "not_in" { "không thuộc" } else { "thuộc" }, n.join(", "))
                }
                "expr" => format!("{} {} {}", vs(it, "expr"), op_text(&vs(it, "op")), fmt_num(as_num(Some(&it["value"])), 3)),
                _ => match fields.iter().find(|f| vs(f, "key") == vs(it, "field")) {
                    Some(f) => {
                        let v = &it["value"];
                        let val = if money_field(f) {
                            fmt_money(v)
                        } else if numeric(&vs(f, "type")) {
                            fmt_num(v.as_f64().unwrap_or(0.0), 4)
                        } else if vs(f, "type") == "checkbox" {
                            if truthy(v) { "Có".into() } else { "Không".into() }
                        } else {
                            format!("“{}”", as_str(v))
                        };
                        format!("{} {} {val}", vs(f, "label"), op_text(&vs(it, "op")))
                    }
                    None => String::new(),
                },
            };
            if !t.is_empty() {
                items.push(t);
            }
        }
        let t = items.join(if vs(x, "match") == "any" { " hoặc " } else { " và " });
        gs.push(if groups.len() > 1 && items.len() > 1 { format!("({t})") } else { t });
    }
    gs.join(if vs(tree, "match") == "any" { " hoặc " } else { " và " })
}

// ── hiển thị + chuyển kiểu ───────────────────────────────────────────────────
pub(crate) fn date_text(s: &str) -> String {
    if s.len() < 10 {
        return String::new();
    }
    let t = s.get(11..16).map(|t| format!(" {t}")).unwrap_or_default();
    format!("{}/{}/{}{t}", s.get(8..10).unwrap_or(""), s.get(5..7).unwrap_or(""), s.get(0..4).unwrap_or(""))
}
/// Giá trị dạng chữ (CSV).
pub(crate) async fn format_value(db: &SqlitePool, f: &Value, v: &Value) -> String {
    if vs(f, "type") == "title" || empty_value(v) {
        return String::new();
    }
    match vs(f, "type").as_str() {
        "money" => fmt_money(v),
        "number" => fmt_num(v.as_f64().unwrap_or(0.0), 3),
        "formula" if vs(f, "format") == "money" => fmt_money(v),
        "formula" => fmt_num(v.as_f64().unwrap_or(0.0), f["decimals"].as_u64().unwrap_or(4) as usize),
        "date" | "datetime" => date_text(&as_str(v)),
        "checkbox" => if truthy(v) { "Có".into() } else { "Không".into() },
        "user" => name_of(db, to_int(v).unwrap_or(0)).await,
        "users" => names(db, &uniq_ints(v)).await,
        "files" => {
            let mut n = Vec::new();
            for id in uniq_ints(v) {
                if let Some(r) = one(db, "SELECT original_name FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await {
                    n.push(vs(&r, "original_name"));
                }
            }
            n.join("; ")
        }
        "table_ref" => vs(v, "label"),
        "richtext" => html_to_text(&as_str(v)),
        "table" => format!("{} dòng", v.as_array().map_or(0, Vec::len)),
        _ => as_str(v),
    }
}
/// Chuyển giá trị giữa hai kiểu trường; None nếu không chuyển được.
pub(crate) async fn convert_value(db: &SqlitePool, src: &Value, dst: &Value, v: &Value) -> Option<Value> {
    let st = vs(src, "type");
    let dt = vs(dst, "type");
    if empty_value(v) || no_input(&dt) {
        return None;
    }
    let group = |t: &str| if ["text", "textarea", "richtext"].contains(&t) { "text" } else if numeric(t) { "num" } else { "" };
    let (gs, gd) = (group(&st), group(&dt));
    let limit = if dt == "text" { 1000 } else { 20000 };
    if dt == "richtext" {
        if gs != "text" {
            return None;
        }
        return Some(if st == "richtext" { v.clone() } else { json!(as_str(v).replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('\n', "<br>")) });
    }
    if gd == "text" {
        let s = if st == "richtext" {
            html_to_text(&as_str(v))
        } else if gs == "text" {
            as_str(v)
        } else if st == "user" || st == "users" {
            names(db, &uniq_ints(v)).await
        } else if st == "table_ref" {
            vs(v, "label")
        } else if gs == "num" {
            if matches!(st.as_str(), "money" | "currency") { fmt_money(v) } else { fmt_num(v.as_f64().unwrap_or(0.0), 4) }
        } else if ["select", "date", "datetime"].contains(&st.as_str()) {
            as_str(v)
        } else {
            return None;
        };
        return (!s.is_empty()).then(|| json!(cut(&s, limit)));
    }
    if gd == "num" {
        return (gs == "num" || gs == "text").then(|| parse_vi_number(v)).flatten().map(num);
    }
    let opts = || dst["options"].as_array().cloned().unwrap_or_default();
    match dt.as_str() {
        "select" => {
            let s = v.as_array().and_then(|a| a.first()).map(as_str).unwrap_or_else(|| as_str(v));
            opts().into_iter().find(|o| unaccent(&as_str(o)) == unaccent(&s))
        }
        "date" => ["date", "datetime"].contains(&st.as_str()).then(|| json!(cut(&as_str(v), 10))),
        "datetime" => match st.as_str() {
            "datetime" => Some(v.clone()),
            "date" => Some(json!(format!("{} 00:00:00", as_str(v)))),
            _ => None,
        },
        "checkbox" => (st == "checkbox").then(|| json!(truthy(v))),
        "user" => match st.as_str() {
            "user" => Some(v.clone()),
            "users" => v.as_array().and_then(|a| a.first().cloned()),
            _ => None,
        },
        "users" => match st.as_str() {
            "users" => Some(v.clone()),
            "user" => Some(json!([v])),
            _ => None,
        },
        "table" if st == "table" => {
            let find = |dc: &Value| {
                let cols = src["columns"].as_array()?;
                cols.iter().find(|c| vs(c, "key") == vs(dc, "key")).or_else(|| cols.iter().find(|c| unaccent(&vs(c, "label")) == unaccent(&vs(dc, "label")))).map(|c| vs(c, "key"))
            };
            let rows: Vec<Value> = v
                .as_array()?
                .iter()
                .map(|r| {
                    Value::Object(
                        dst["columns"].as_array().into_iter().flatten().map(|dc| (vs(dc, "key"), find(dc).map_or(Value::Null, |k| r[&k].clone()))).collect(),
                    )
                })
                .collect();
            (!rows.is_empty()).then(|| json!(rows))
        }
        "table_ref" => (st == "table_ref" && src["table_id"] == dst["table_id"]).then(|| v.clone()),
        "files" => (st == "files").then(|| v.clone()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn formula_and_numbers() {
        let fields = vec![
            json!({"key":"a","type":"table","columns":[{"key":"tt","type":"money"}]}),
            json!({"key":"b","type":"money"}),
            json!({"key":"s","type":"formula","formula":"a.tt + b","format":"money"}),
        ];
        let mut d = json!({"a":[{"tt":5},{"tt":10}],"b":3}).as_object().cloned().unwrap();
        compute_formulas(&fields, &mut d);
        assert_eq!(d["s"], json!(18));
        assert_eq!(parse_vi_number(&json!("1.500")), Some(1500.0));
        assert_eq!(parse_vi_number(&json!("12,5")), Some(12.5));
        assert!(parse_formula("abs(").is_err());
    }
    #[test]
    fn sanitizer_removes_scripts() {
        let s = sanitize_html("<p onclick=\"x()\">Đề <b>mua</b><script>alert(1)</script><a href=\"javascript:alert(1)\">x</a></p>");
        assert!(!s.contains("script") && !s.contains("onclick") && !s.contains("javascript"), "{s}");
        assert!(s.contains("<b>mua</b>"));
        assert_eq!(sanitize_html("<a href=\"/x\">y</a>"), "<a href=\"/x\" rel=\"noopener noreferrer\" target=\"_blank\">y</a>");
    }
    /// Kết quả đo từ `fieldkit.js` (Node là chuẩn) trên cùng đầu vào.
    fn run(formula: &str, x: Value, extra: Value) -> Value {
        let mut f = json!({"key":"r","type":"formula","formula":formula});
        for (k, v) in extra.as_object().into_iter().flatten() {
            f[k.as_str()] = v.clone();
        }
        let fields = vec![json!({"key":"x","type":"number"}), f];
        let mut d = json!({"x": x}).as_object().cloned().unwrap();
        compute_formulas(&fields, &mut d);
        d["r"].clone()
    }
    /// Gọi hàm không tham số bị chặn ngay khi phân tích, nên `avg` không bao giờ chia cho 0.
    #[test]
    fn empty_call_is_rejected() {
        for e in ["avg()", "sum()", "min()", "max()", "abs()", "round()"] {
            assert!(parse_formula(e).is_err(), "{e}");
        }
    }
    #[test]
    fn rounds_half_up_like_node() {
        assert_eq!(run("round(0-2.5)", json!(0), json!({})), json!(-2));
        assert_eq!(run("round(x, 2)", json!(-0.125), json!({})), json!(-0.12));
        assert_eq!(run("round(x)", json!(2.5), json!({})), json!(3));
        assert_eq!(run("x", json!(-2.5), json!({"format":"money"})), json!(-2));
        assert_eq!(run("x", json!(-15), json!({"decimals":-1})), json!(-10));
        assert_eq!(run("x", json!(-0.0000025), json!({})), json!(-0.000002));
        // `Math.round(0.49999999999999994)` = 0, còn `floor(x + 0.5)` ra 1.
        assert_eq!(js_round(0.49999999999999994), 0.0);
    }
    #[test]
    fn not_a_number_propagates_like_node() {
        for e in ["min(1/0, 5)", "max(1/0, 5)", "min(5, 1/0)", "1 ^ (1/0)", "1 ^ (0/0)"] {
            assert_eq!(run(e, json!(0), json!({})), Value::Null, "{e}");
        }
        assert_eq!(run("min(3, 5) + max(3, 5) + 2 ^ 3", json!(0), json!({})), json!(16));
    }
    #[test]
    fn coerces_values_like_node() {
        assert_eq!(run("x + 1", json!(true), json!({})), json!(2));
        assert_eq!(run("x + 1", json!(" 12 "), json!({})), json!(13));
        assert_eq!(run("x + 1", json!("abc"), json!({})), json!(1));
    }
    // Ghim hành vi công thức TRƯỚC khi gộp với `workflow/kit.rs`.
    #[test]
    fn pin_parser() {
        for e in ["1.", "a.", "a.b.c"] {
            assert!(parse_formula(e).is_ok(), "{e}");
        }
        assert_eq!(parse_formula("abs(1,2)").unwrap_err(), "Hàm ABS sai số tham số");
        assert_eq!(parse_formula("()").unwrap_err(), "Không mong đợi “)” trong công thức");
    }
    #[test]
    fn pin_lookup_and_totals() {
        let table = json!({"key":"b","type":"table","columns":[{"key":"tt","type":"money"}]});
        let rows = json!([{"tt":"7"},{"tt":true},{"tt":2}]);
        assert_eq!(table_totals(&table, Some(&rows))["tt"], 10.0);
        // Mã không khai: cả giá trị lẫn điều kiện đều coi là 0.
        let d = json!({"z": 5}).as_object().cloned().unwrap();
        assert_eq!(eval_formula(&parse_formula("z + 1").unwrap(), &[], &d), Some(1.0));
    }
}
