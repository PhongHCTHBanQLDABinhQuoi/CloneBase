//! Bộ công cụ trường dữ liệu (port `server/modules/requests/fieldkit.js` — phần Quy trình dùng):
//! công thức an toàn (không eval), làm sạch HTML danh sách trắng, trường bảng, điều kiện AND/OR.

use crate::tables_svc::unaccent;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

/// Số JSON: nguyên thì ghi dạng nguyên (khớp `JSON.stringify` của Node).
pub fn num(f: f64) -> Value {
    if f.fract() == 0.0 && f.abs() < 9e15 {
        json!(f as i64)
    } else {
        json!(f)
    }
}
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

// ── Công thức: + - * / % ^, so sánh, ROUND MIN MAX ABS SUM COUNT CEIL FLOOR IF AVG ──
#[derive(Clone, PartialEq, Debug)]
enum Tok {
    Num(f64),
    Id(String),
    Op(&'static str),
    Open,
    Close,
    Comma,
}
#[derive(Debug)]
pub enum Node {
    Num(f64),
    Ref(String, Option<String>),
    Neg(Box<Node>),
    Bin(&'static str, Box<Node>, Box<Node>),
    Fn(String, Vec<Node>),
}
fn fn_arity(n: &str) -> Option<(usize, usize)> {
    Some(match n {
        "round" => (1, 2),
        "min" | "max" | "sum" | "avg" => (1, 30),
        "abs" | "count" | "ceil" | "floor" => (1, 1),
        "if" => (3, 3),
        _ => return None,
    })
}
fn tokenize(src: &str) -> Result<Vec<Tok>, String> {
    let c: Vec<char> = src.chars().collect();
    if c.len() > 500 {
        return Err("Công thức tối đa 500 ký tự".into());
    }
    let mut out = vec![];
    let mut i = 0;
    let ident = |ch: char| ch.is_ascii_alphanumeric() || ch == '_';
    while i < c.len() {
        let ch = c[i];
        if ch.is_whitespace() {
            i += 1;
        } else if ch.is_ascii_digit() || ch == '.' {
            let mut j = i;
            let mut dot = false;
            while j < c.len() && (c[j].is_ascii_digit() || (c[j] == '.' && !dot && c.get(j + 1).is_some_and(char::is_ascii_digit))) {
                dot |= c[j] == '.';
                j += 1;
            }
            let s: String = c[i..j].iter().collect();
            out.push(Tok::Num(s.parse().map_err(|_| format!("Số không hợp lệ tại vị trí {}", i + 1))?));
            i = j;
        } else if ch.is_ascii_alphabetic() || ch == '_' {
            let mut j = i;
            while j < c.len() && ident(c[j]) {
                j += 1;
            }
            if c.get(j) == Some(&'.') && c.get(j + 1).is_some_and(|x| x.is_ascii_alphabetic() || *x == '_') {
                j += 1;
                while j < c.len() && ident(c[j]) {
                    j += 1;
                }
            }
            out.push(Tok::Id(c[i..j].iter().collect::<String>().to_lowercase()));
            i = j;
        } else {
            let two: String = c[i..(i + 2).min(c.len())].iter().collect();
            let op2 = match two.as_str() {
                ">=" => Some(">="),
                "<=" => Some("<="),
                "!=" | "<>" => Some("!="),
                "==" => Some("="),
                _ => None,
            };
            if let Some(o) = op2 {
                out.push(Tok::Op(o));
                i += 2;
                continue;
            }
            out.push(match ch {
                '(' => Tok::Open,
                ')' => Tok::Close,
                ',' => Tok::Comma,
                '+' => Tok::Op("+"),
                '-' => Tok::Op("-"),
                '*' => Tok::Op("*"),
                '/' => Tok::Op("/"),
                '%' => Tok::Op("%"),
                '^' => Tok::Op("^"),
                '<' => Tok::Op("<"),
                '>' => Tok::Op(">"),
                '=' => Tok::Op("="),
                _ => return Err(format!("Ký tự không hợp lệ “{ch}” trong công thức")),
            });
            i += 1;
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
    fn op(&self) -> Option<&'static str> {
        match self.t.get(self.p) {
            Some(Tok::Op(o)) => Some(*o),
            _ => None,
        }
    }
    fn guard(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > 60 {
            return Err("Công thức lồng nhau quá sâu".into());
        }
        Ok(())
    }
    fn expect(&mut self, t: Tok, s: &str) -> Result<(), String> {
        if self.t.get(self.p) != Some(&t) {
            return Err(format!("Thiếu “{s}” trong công thức"));
        }
        self.p += 1;
        Ok(())
    }
    fn level(&mut self, ops: &[&str], next: fn(&mut Self) -> Result<Node, String>, repeat: bool) -> Result<Node, String> {
        let mut a = next(self)?;
        while let Some(o) = self.op().filter(|o| ops.contains(o)) {
            self.p += 1;
            a = Node::Bin(o, Box::new(a), Box::new(next(self)?));
            if !repeat {
                break;
            }
        }
        Ok(a)
    }
    fn cmp(&mut self) -> Result<Node, String> {
        self.level(&[">", ">=", "<", "<=", "=", "!="], Self::add, false)
    }
    fn add(&mut self) -> Result<Node, String> {
        self.level(&["+", "-"], Self::mul, true)
    }
    fn mul(&mut self) -> Result<Node, String> {
        self.level(&["*", "/", "%"], Self::unary, true)
    }
    fn unary(&mut self) -> Result<Node, String> {
        self.guard()?;
        let r = match self.op() {
            Some(o @ ("-" | "+")) => {
                self.p += 1;
                let a = self.unary()?;
                if o == "-" {
                    Node::Neg(Box::new(a))
                } else {
                    a
                }
            }
            _ => {
                let a = self.primary()?;
                if self.op() == Some("^") {
                    self.p += 1;
                    Node::Bin("^", Box::new(a), Box::new(self.unary()?))
                } else {
                    a
                }
            }
        };
        self.depth -= 1;
        Ok(r)
    }
    fn primary(&mut self) -> Result<Node, String> {
        let k = self.t.get(self.p).cloned().ok_or("Công thức chưa hoàn chỉnh")?;
        self.p += 1;
        Ok(match k {
            Tok::Num(n) => Node::Num(n),
            Tok::Open => {
                self.guard()?;
                let e = self.cmp()?;
                self.expect(Tok::Close, ")")?;
                self.depth -= 1;
                e
            }
            Tok::Id(id) => {
                if self.t.get(self.p) == Some(&Tok::Open) {
                    let (min, max) = fn_arity(&id).ok_or_else(|| format!("Hàm “{}” không được hỗ trợ", id.to_uppercase()))?;
                    self.p += 1;
                    self.guard()?;
                    let mut args = vec![];
                    if self.t.get(self.p) != Some(&Tok::Close) {
                        args.push(self.cmp()?);
                        while self.t.get(self.p) == Some(&Tok::Comma) {
                            self.p += 1;
                            args.push(self.cmp()?);
                        }
                    }
                    self.expect(Tok::Close, ")")?;
                    self.depth -= 1;
                    if args.len() < min || args.len() > max {
                        let want = if min == max { min.to_string() } else { format!("{min}–{max}") };
                        return Err(format!("Hàm {} cần {want} tham số", id.to_uppercase()));
                    }
                    Node::Fn(id, args)
                } else {
                    match id.split_once('.') {
                        Some((k, c)) => Node::Ref(k.into(), Some(c.into())),
                        None => Node::Ref(id, None),
                    }
                }
            }
            _ => return Err("Công thức không hợp lệ".into()),
        })
    }
}
pub fn parse_formula(src: &str) -> Result<Node, String> {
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
fn refs(n: &Node, out: &mut Vec<(String, Option<String>)>) {
    match n {
        Node::Num(_) => {}
        Node::Ref(k, c) => out.push((k.clone(), c.clone())),
        Node::Neg(a) => refs(a, out),
        Node::Bin(_, a, b) => {
            refs(a, out);
            refs(b, out);
        }
        Node::Fn(_, a) => a.iter().for_each(|x| refs(x, out)),
    }
}
struct Env<'a> {
    byk: HashMap<&'a str, &'a Value>,
    data: &'a Map<String, Value>,
}
impl Env<'_> {
    fn lookup(&self, k: &str, c: Option<&str>) -> f64 {
        let v = self.data.get(k).cloned().unwrap_or(Value::Null);
        if let Some(f) = self.byk.get(k).filter(|f| st(f, "type") == "table") {
            let t = table_totals(f, &v);
            return match c {
                Some(c) => t.get(c).copied().unwrap_or(0.0),
                None => t.values().sum(),
            };
        }
        let n = match &v {
            Value::Bool(b) => Some(f64::from(u8::from(*b))),
            Value::String(s) => s.trim().parse().ok(),
            v => v.as_f64(),
        };
        n.filter(|x: &f64| x.is_finite()).unwrap_or(0.0)
    }
    fn eval(&self, n: &Node) -> f64 {
        match n {
            Node::Num(v) => *v,
            Node::Ref(k, c) => self.lookup(k, c.as_deref()),
            Node::Neg(a) => -self.eval(a),
            Node::Bin(op, a, b) => {
                let (a, b) = (self.eval(a), self.eval(b));
                let t = |x: bool| if x { 1.0 } else { 0.0 };
                match *op {
                    "+" => a + b,
                    "-" => a - b,
                    "*" => a * b,
                    "/" => if b == 0.0 { f64::NAN } else { a / b },
                    "%" => if b == 0.0 { f64::NAN } else { a % b },
                    "^" => js_pow(a, b),
                    ">" => t(a > b),
                    ">=" => t(a >= b),
                    "<" => t(a < b),
                    "<=" => t(a <= b),
                    "=" => t(a == b),
                    "!=" => t(a != b),
                    _ => f64::NAN,
                }
            }
            Node::Fn(name, args) => {
                if name == "if" {
                    let c = self.eval(&args[0]);
                    return self.eval(&args[if c != 0.0 && !c.is_nan() { 1 } else { 2 }]);
                }
                if name == "count" {
                    return match &args[0] {
                        Node::Ref(k, _) => self.data.get(k).and_then(Value::as_array).map(|a| a.len() as f64).unwrap_or(0.0),
                        _ => 0.0,
                    };
                }
                let v: Vec<f64> = args.iter().map(|a| self.eval(a)).collect();
                match name.as_str() {
                    "round" => {
                        let m = 10f64.powi(v.get(1).copied().unwrap_or(0.0).round().clamp(0.0, 10.0) as i32);
                        js_round(v[0] * m) / m
                    }
                    "min" => js_fold(&v, f64::INFINITY, f64::min),
                    "max" => js_fold(&v, f64::NEG_INFINITY, f64::max),
                    "abs" => v[0].abs(),
                    "sum" => v.iter().sum(),
                    "avg" => v.iter().sum::<f64>() / v.len() as f64,
                    "ceil" => v[0].ceil(),
                    "floor" => v[0].floor(),
                    _ => f64::NAN,
                }
            }
        }
    }
    fn value(&self, n: &Node) -> Option<f64> {
        let v = self.eval(n);
        v.is_finite().then(|| js_round(v * 1e6) / 1e6)
    }
}
fn env<'a>(fields: &'a [Value], data: &'a Map<String, Value>) -> Env<'a> {
    Env { byk: fields.iter().map(|f| (st(f, "key"), f)).collect(), data }
}

/// Tính mọi trường công thức (lặp theo phụ thuộc) và ghi vào `data`.
pub fn compute_formulas(fields: &[Value], data: &mut Map<String, Value>) {
    let fx: Vec<&Value> = fields.iter().filter(|f| st(f, "type") == "formula").collect();
    for _ in 0..fx.len() {
        let mut changed = false;
        for f in &fx {
            let v = parse_formula(st(f, "formula")).ok().and_then(|t| env(fields, data).value(&t));
            let out = match v {
                None => Value::Null,
                Some(x) if st(f, "format") == "money" => num(js_round(x)),
                Some(x) => match f.get("decimals").and_then(Value::as_i64) {
                    Some(d) => {
                        let m = 10f64.powi(d as i32);
                        num(js_round(x * m) / m)
                    }
                    None => num(x),
                },
            };
            let key = st(f, "key");
            if data.get(key) != Some(&out) {
                data.insert(key.into(), out);
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
}

pub const NUMERIC: &[&str] = &["number", "money", "int", "float", "currency", "formula"];
fn is_money(f: &Value) -> bool {
    matches!(st(f, "type"), "money" | "currency") || (st(f, "type") == "formula" && st(f, "format") == "money")
}

/// Kiểm tra công thức khi thiết kế: tham chiếu hợp lệ, không vòng lặp.
pub fn check_formulas(fields: &[Value]) -> Result<(), String> {
    let byk: HashMap<&str, &Value> = fields.iter().map(|f| (st(f, "key"), f)).collect();
    let mut deps: HashMap<String, Vec<String>> = HashMap::new();
    for f in fields.iter().filter(|f| st(f, "type") == "formula") {
        let label = st(f, "label");
        let tree = parse_formula(st(f, "formula")).map_err(|e| format!("Công thức của trường “{label}”: {e}"))?;
        let mut r = vec![];
        refs(&tree, &mut r);
        for (k, c) in &r {
            let g = byk.get(k.as_str()).ok_or_else(|| format!("Công thức của trường “{label}” tham chiếu mã “{k}” không có trong biểu mẫu"))?;
            if st(g, "type") == "table" {
                if let Some(c) = c {
                    if !list(g, "columns").iter().any(|x| st(x, "key") == c && matches!(st(x, "type"), "number" | "money")) {
                        return Err(format!("Công thức của trường “{label}”: bảng “{}” không có cột số “{c}”", st(g, "label")));
                    }
                }
            } else if !NUMERIC.contains(&st(g, "type")) {
                return Err(format!("Công thức của trường “{label}”: “{}” không phải trường số / số tiền", st(g, "label")));
            }
            if k == st(f, "key") {
                return Err(format!("Công thức của trường “{label}” không được tham chiếu chính nó"));
            }
        }
        deps.insert(st(f, "key").into(), r.into_iter().map(|x| x.0).filter(|k| byk.get(k.as_str()).is_some_and(|g| st(g, "type") == "formula")).collect());
    }
    fn visit(k: &str, deps: &HashMap<String, Vec<String>>, seen: &mut HashMap<String, bool>) -> Result<(), String> {
        match seen.get(k) {
            Some(true) => return Ok(()),
            Some(false) => return Err("Các công thức tham chiếu vòng tròn".into()),
            None => {}
        }
        seen.insert(k.into(), false);
        for d in deps.get(k).into_iter().flatten() {
            visit(d, deps, seen)?;
        }
        seen.insert(k.into(), true);
        Ok(())
    }
    let mut seen = HashMap::new();
    for k in deps.keys() {
        visit(k, &deps, &mut seen)?;
    }
    Ok(())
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
    list(f, "columns")
        .iter()
        .filter(|c| matches!(st(c, "type"), "number" | "money"))
        .map(|c| {
            let k = st(c, "key");
            let sum: f64 = rows.as_array().into_iter().flatten().filter_map(|r| r.get(k).and_then(Value::as_f64)).sum();
            (k.to_string(), js_round(sum * 1e6) / 1e6)
        })
        .collect()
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
                refs(&t, &mut r);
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
                let v = parse_formula(st(it, "expr")).ok().and_then(|t| env(fields, data).value(&t)).unwrap_or(0.0);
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
        env(&[], &d).value(&parse_formula(src).unwrap())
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
    /// Điều kiện công thức tham chiếu ô đánh dấu: rẽ bước phải giống Node.
    #[test]
    fn checkbox_in_condition_expr() {
        let fields = vec![json!({"key":"gap","type":"checkbox"})];
        let data = json!({"gap": true}).as_object().cloned().unwrap();
        let tree = json!({"groups":[{"items":[{"kind":"expr","expr":"gap","op":"=","value":1}]}]});
        assert!(eval_cond_tree(&tree, &fields, &data, &[]));
    }
    // Ghim hành vi công thức TRƯỚC khi gộp với `requests/fields.rs`.
    #[test]
    fn pin_parser() {
        for e in ["1.", "a.", "a.b.c"] {
            assert!(parse_formula(e).is_err(), "{e}");
        }
        assert_eq!(parse_formula("abs(1,2)").unwrap_err(), "Hàm ABS cần 1 tham số");
        assert_eq!(parse_formula("()").unwrap_err(), "Công thức không hợp lệ");
    }
    #[test]
    fn pin_lookup_and_totals() {
        let table = json!({"key":"b","type":"table","columns":[{"key":"tt","type":"money"}]});
        let rows = json!([{"tt":"7"},{"tt":true},{"tt":2}]);
        assert_eq!(table_totals(&table, &rows)["tt"], 2.0);
        // Mã không khai: cả giá trị lẫn điều kiện đều đọc dữ liệu.
        assert_eq!(eval("z + 1", json!({"z": 5})), Some(6.0));
    }
}
