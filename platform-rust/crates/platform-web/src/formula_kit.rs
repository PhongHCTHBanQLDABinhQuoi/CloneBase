//! Động cơ công thức dùng chung cho Đề xuất (`requests`) và Quy trình (`workflow`).
//!
//! Chuẩn là `server/modules/requests/fieldkit.js`, mà bên Node hai phân hệ cũng dùng chung. Phần HTML,
//! trường bảng và điều kiện theo trường vẫn nằm ở `requests/fields.rs` và `workflow/kit.rs`.
//! Công thức của `tables` và `payroll` khác ngữ nghĩa nên **không** đi qua đây
//! (xem `docs/giao-dien/BON-DONG-CO-CONG-THUC.md`).

use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// Kiểu trường được phép tham chiếu trong công thức.
pub(crate) const NUMERIC: &[&str] = &["number", "money", "int", "float", "currency", "formula"];

fn st<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
fn columns(f: &Value) -> impl Iterator<Item = &Value> {
    f.get("columns").and_then(Value::as_array).into_iter().flatten()
}
fn numeric_columns(f: &Value) -> impl Iterator<Item = &Value> {
    columns(f).filter(|c| matches!(st(c, "type"), "number" | "money"))
}

// ── Số học khớp JavaScript ───────────────────────────────────────────────────
/// Số JSON: nguyên thì ghi dạng nguyên (khớp `JSON.stringify` của Node).
pub(crate) fn num(f: f64) -> Value {
    if f.fract() == 0.0 && f.abs() < 9e15 {
        json!(f as i64)
    } else {
        json!(f)
    }
}
/// `Math.round`: phần nửa làm tròn về phía +∞ (`f64::round` làm tròn ra xa số 0).
pub(crate) fn js_round(x: f64) -> f64 {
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
/// Giá trị ô → số; không đọc được thì 0.
pub(crate) fn as_num(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()).unwrap_or(0.0),
        Some(Value::Bool(b)) => f64::from(u8::from(*b)),
        _ => 0.0,
    }
}

// ── Phân tích: + - * / % ^, so sánh, ROUND MIN MAX ABS SUM COUNT CEIL FLOOR IF AVG ──
#[derive(Debug)]
pub(crate) enum Node {
    Num(f64),
    Ref(String, Option<String>),
    Neg(Box<Node>),
    Bin(&'static str, Box<Node>, Box<Node>),
    Fn(String, Vec<Node>),
}
#[derive(Clone, PartialEq)]
enum Tok {
    Num(f64),
    Id(String),
    Op(&'static str),
}
/// Số tham số tối thiểu, tối đa của hàm.
fn arity(n: &str) -> Option<(usize, usize)> {
    Some(match n {
        "round" => (1, 2),
        "min" | "max" | "sum" | "avg" => (1, 30),
        "abs" | "count" | "ceil" | "floor" => (1, 1),
        "if" => (3, 3),
        _ => return None,
    })
}
/// Hai ký tự xét trước một ký tự; dấu ngoặc và dấu phẩy cũng là `Op`.
const OPERATORS: [(&str, &str); 17] = [
    (">=", ">="), ("<=", "<="), ("!=", "!="), ("<>", "!="), ("==", "="),
    ("+", "+"), ("-", "-"), ("*", "*"), ("/", "/"), ("%", "%"), ("^", "^"),
    ("(", "("), (")", ")"), (",", ","), ("<", "<"), (">", ">"), ("=", "="),
];
fn tokenize(src: &str) -> Result<Vec<Tok>, String> {
    let c: Vec<char> = src.chars().collect();
    if c.len() > 500 {
        return Err("Công thức tối đa 500 ký tự".into());
    }
    let mut out = vec![];
    let mut i = 0;
    let ident = |ch: char| ch.is_ascii_alphanumeric() || ch == '_';
    let digit_at = |k: usize| c.get(k).is_some_and(char::is_ascii_digit);
    while i < c.len() {
        let ch = c[i];
        if ch.is_whitespace() {
            i += 1;
        } else if ch.is_ascii_digit() || ch == '.' {
            // `\d+(\.\d+)?|\.\d+`
            let mut j = i;
            let mut dot = false;
            while digit_at(j) || (c.get(j) == Some(&'.') && !dot && digit_at(j + 1)) {
                dot |= c[j] == '.';
                j += 1;
            }
            let s: String = c[i..j].iter().collect();
            out.push(Tok::Num(s.parse().map_err(|_| format!("Số không hợp lệ tại vị trí {}", i + 1))?));
            i = j;
        } else if ch.is_ascii_alphabetic() || ch == '_' {
            // Mã trường, hoặc `bang.cot` (chỉ một dấu chấm).
            let mut j = i;
            while c.get(j).is_some_and(|x| ident(*x)) {
                j += 1;
            }
            if c.get(j) == Some(&'.') && c.get(j + 1).is_some_and(|x| x.is_ascii_alphabetic() || *x == '_') {
                j += 1;
                while c.get(j).is_some_and(|x| ident(*x)) {
                    j += 1;
                }
            }
            out.push(Tok::Id(c[i..j].iter().collect::<String>().to_lowercase()));
            i = j;
        } else {
            let found = OPERATORS.iter().find(|(text, _)| text.chars().enumerate().all(|(k, x)| c.get(i + k) == Some(&x)));
            let Some((text, op)) = found else { return Err(format!("Ký tự không hợp lệ “{ch}” trong công thức")) };
            out.push(Tok::Op(op));
            i += text.len();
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
    fn eat(&mut self, o: &str) -> bool {
        let hit = self.op() == Some(o);
        if hit {
            self.p += 1;
        }
        hit
    }
    fn guard(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > 60 {
            return Err("Công thức lồng nhau quá sâu".into());
        }
        Ok(())
    }
    fn expect(&mut self, o: &str) -> Result<(), String> {
        if self.eat(o) { Ok(()) } else { Err(format!("Thiếu “{o}” trong công thức")) }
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
        let r = if self.eat("-") {
            Node::Neg(Box::new(self.unary()?))
        } else if self.eat("+") {
            self.unary()?
        } else {
            let a = self.primary()?;
            if self.eat("^") { Node::Bin("^", Box::new(a), Box::new(self.unary()?)) } else { a }
        };
        self.depth -= 1;
        Ok(r)
    }
    fn primary(&mut self) -> Result<Node, String> {
        let k = self.t.get(self.p).cloned().ok_or("Công thức chưa hoàn chỉnh")?;
        self.p += 1;
        match k {
            Tok::Num(n) => Ok(Node::Num(n)),
            Tok::Op("(") => {
                self.guard()?;
                let e = self.cmp()?;
                self.expect(")")?;
                self.depth -= 1;
                Ok(e)
            }
            Tok::Op(o) => Err(format!("Không mong đợi “{o}” trong công thức")),
            Tok::Id(id) if self.op() == Some("(") => self.call(id),
            Tok::Id(id) => Ok(match id.split_once('.') {
                Some((k, c)) => Node::Ref(k.into(), Some(c.into())),
                None => Node::Ref(id, None),
            }),
        }
    }
    fn call(&mut self, id: String) -> Result<Node, String> {
        let name = id.to_uppercase();
        let (min, max) = arity(&id).ok_or_else(|| format!("Hàm “{name}” không được hỗ trợ"))?;
        self.p += 1;
        self.guard()?;
        let mut args = vec![];
        if self.op() != Some(")") {
            args.push(self.cmp()?);
            while self.eat(",") {
                args.push(self.cmp()?);
            }
        }
        self.expect(")")?;
        self.depth -= 1;
        if args.len() < min || args.len() > max {
            let want = if min == max { min.to_string() } else { format!("{min}–{max}") };
            return Err(format!("Hàm {name} cần {want} tham số"));
        }
        Ok(Node::Fn(id, args))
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
        Node::Num(_) => {}
        Node::Ref(k, c) => out.push((k.clone(), c.clone())),
        Node::Neg(a) => formula_refs(a, out),
        Node::Bin(_, a, b) => {
            formula_refs(a, out);
            formula_refs(b, out);
        }
        Node::Fn(_, a) => a.iter().for_each(|x| formula_refs(x, out)),
    }
}

// ── Tính ─────────────────────────────────────────────────────────────────────
/// Tổng các cột số / tiền của một trường bảng.
pub(crate) fn table_totals(f: &Value, rows: Option<&Value>) -> HashMap<String, f64> {
    let rows = rows.and_then(Value::as_array);
    numeric_columns(f)
        .map(|c| {
            let k = st(c, "key");
            let sum: f64 = rows.into_iter().flatten().map(|r| as_num(r.get(k))).sum();
            (k.to_string(), js_round(sum * 1e6) / 1e6)
        })
        .collect()
}
struct Env<'a> {
    fields: &'a [Value],
    data: &'a Map<String, Value>,
    /// Mã không khai trong biểu mẫu có đọc dữ liệu không. Node đọc khác nhau ở hai chỗ:
    /// `computeFormulas` coi là 0, còn điều kiện công thức (`evalCondTree`) đọc thẳng dữ liệu.
    read_undeclared: bool,
}
impl Env<'_> {
    fn lookup(&self, k: &str, c: Option<&str>) -> f64 {
        match self.fields.iter().rev().find(|f| st(f, "key") == k) {
            Some(f) if st(f, "type") == "table" => {
                let t = table_totals(f, self.data.get(k));
                let total = |k: &str| t.get(k).copied().unwrap_or(0.0);
                match c {
                    Some(c) => total(c),
                    // Cộng theo thứ tự cột: thứ tự duyệt `HashMap` làm số lẻ đổi giữa các lần tính.
                    None => numeric_columns(f).fold(0.0, |a, col| a + total(st(col, "key"))),
                }
            }
            None if !self.read_undeclared => 0.0,
            _ => as_num(self.data.get(k)),
        }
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
            Node::Fn(name, args) => self.call(name, args),
        }
    }
    fn call(&self, name: &str, args: &[Node]) -> f64 {
        if name == "if" {
            let c = self.eval(&args[0]);
            return self.eval(&args[if c != 0.0 && !c.is_nan() { 1 } else { 2 }]);
        }
        if name == "count" {
            return match &args[0] {
                Node::Ref(k, _) => self.data.get(k).and_then(Value::as_array).map_or(0.0, |a| a.len() as f64),
                _ => 0.0,
            };
        }
        let v: Vec<f64> = args.iter().map(|a| self.eval(a)).collect();
        match name {
            "round" => {
                let m = 10f64.powi(v.get(1).copied().unwrap_or(0.0).round().clamp(0.0, 10.0) as i32);
                js_round(v[0] * m) / m
            }
            "min" => js_fold(&v, f64::INFINITY, f64::min),
            "max" => js_fold(&v, f64::NEG_INFINITY, f64::max),
            "abs" => v[0].abs(),
            "sum" => v.iter().sum(),
            // Phân tích đã chặn `avg()` không tham số.
            "avg" => v.iter().sum::<f64>() / v.len() as f64,
            "ceil" => v[0].ceil(),
            "floor" => v[0].floor(),
            _ => f64::NAN,
        }
    }
    /// Giá trị cuối: làm tròn 6 chữ số lẻ; không hữu hạn thì không có giá trị.
    fn value(&self, n: &Node) -> Option<f64> {
        let v = self.eval(n);
        v.is_finite().then(|| js_round(v * 1e6) / 1e6)
    }
}

/// Giá trị công thức của một **điều kiện**. `None` khi công thức sai hoặc kết quả không hữu hạn.
pub(crate) fn eval_condition_expr(src: &str, fields: &[Value], data: &Map<String, Value>) -> Option<f64> {
    let tree = parse_formula(src).ok()?;
    Env { fields, data, read_undeclared: true }.value(&tree)
}

/// Tính mọi trường công thức (lặp theo phụ thuộc) và ghi vào `data`.
pub(crate) fn compute_formulas(fields: &[Value], data: &mut Map<String, Value>) {
    let list: Vec<&Value> = fields.iter().filter(|f| st(f, "type") == "formula").collect();
    for _ in 0..list.len() {
        let mut changed = false;
        for f in &list {
            let v = parse_formula(st(f, "formula")).ok().and_then(|t| Env { fields, data, read_undeclared: false }.value(&t));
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

// ── Kiểm khi thiết kế ────────────────────────────────────────────────────────
/// Tham chiếu phải là trường số / tiền / công thức / cột số của bảng; không vòng lặp.
pub(crate) fn check_formulas(fields: &[Value]) -> Result<(), String> {
    let byk: HashMap<&str, &Value> = fields.iter().map(|f| (st(f, "key"), f)).collect();
    let mut deps: HashMap<String, Vec<String>> = HashMap::new();
    for f in fields.iter().filter(|f| st(f, "type") == "formula") {
        let label = st(f, "label");
        let tree = parse_formula(st(f, "formula")).map_err(|e| format!("Công thức của trường “{label}”: {e}"))?;
        let mut refs = vec![];
        formula_refs(&tree, &mut refs);
        for (k, c) in &refs {
            let g = byk.get(k.as_str()).ok_or_else(|| format!("Công thức của trường “{label}” tham chiếu mã “{k}” không có trong biểu mẫu"))?;
            if st(g, "type") == "table" {
                if let Some(c) = c {
                    if !numeric_columns(g).any(|x| st(x, "key") == c) {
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
        let on_formula = |k: &String| byk.get(k.as_str()).is_some_and(|g| st(g, "type") == "formula");
        deps.insert(st(f, "key").into(), refs.into_iter().map(|x| x.0).filter(on_formula).collect());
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

/// Kỳ vọng đo từ `fieldkit.js` (Node là chuẩn) trên cùng đầu vào.
#[cfg(test)]
mod tests {
    use super::*;

    fn obj(v: Value) -> Map<String, Value> {
        v.as_object().cloned().unwrap()
    }
    /// Trường công thức `r` trên biểu mẫu chỉ có trường số `x`.
    fn run(formula: &str, x: Value, extra: Value) -> Value {
        let mut f = json!({"key":"r","type":"formula","formula":formula});
        for (k, v) in extra.as_object().into_iter().flatten() {
            f[k.as_str()] = v.clone();
        }
        let fields = vec![json!({"key":"x","type":"number"}), f];
        let mut d = obj(json!({"x": x}));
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
    fn parser_matches_node() {
        for (src, want) in [
            ("1.", "Số không hợp lệ tại vị trí 2"),
            ("a.", "Số không hợp lệ tại vị trí 2"),
            ("a.b.c", "Số không hợp lệ tại vị trí 4"),
            ("()", "Không mong đợi “)” trong công thức"),
            ("abs(1,2)", "Hàm ABS cần 1 tham số"),
            ("round()", "Hàm ROUND cần 1–2 tham số"),
            ("foo(1)", "Hàm “FOO” không được hỗ trợ"),
            ("(1", "Thiếu “)” trong công thức"),
            ("x;y", "Ký tự không hợp lệ “;” trong công thức"),
            ("1 +", "Công thức chưa hoàn chỉnh"),
        ] {
            assert_eq!(parse_formula(src).err().as_deref(), Some(want), "{src}");
        }
        for e in [".5 + 1.5", "A.TT <> 2", "x == -+2 ^ 3", "if(x >= 1, x <= 2, x != 3)"] {
            assert!(parse_formula(e).is_ok(), "{e}");
        }
        assert!(parse_formula(&"(".repeat(61)).is_err());
        assert!(parse_formula(&"1".repeat(501)).is_err());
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
    #[test]
    fn table_totals_and_undeclared_keys() {
        let table = json!({"key":"b","type":"table","columns":[{"key":"tt","type":"money"},{"key":"sl","type":"number"},{"key":"ten","type":"text"}]});
        let data = obj(json!({"b":[{"tt":"7","sl":0.1,"ten":"9"},{"tt":true,"sl":" 0.2 "},{"tt":2}],"z":5}));
        let t = table_totals(&table, data.get("b"));
        assert_eq!((t["tt"], t["sl"], t.len()), (10.0, 0.3, 2));
        let fields = [table];
        let cond = |e: &str| eval_condition_expr(e, &fields, &data);
        assert_eq!(cond("b"), Some(10.3));
        assert_eq!(cond("b.ten"), Some(0.0));
        assert_eq!(cond("count(b)"), Some(3.0));
        // Điều kiện đọc mã không khai; trường công thức thì coi là 0 (hai hàm `lookup` của Node).
        assert_eq!(cond("z"), Some(5.0));
        let fields = vec![json!({"key":"r","type":"formula","formula":"z + 1"})];
        let mut d = data.clone();
        compute_formulas(&fields, &mut d);
        assert_eq!(d["r"], json!(1));
    }
    #[test]
    fn design_check_rejects_bad_references() {
        let fields = |formula: &str| {
            vec![
                json!({"key":"b","type":"table","label":"Bảng","columns":[{"key":"ten","type":"text"}]}),
                json!({"key":"s","type":"text","label":"Chữ"}),
                json!({"key":"r","type":"formula","label":"R","formula":formula}),
            ]
        };
        for (src, want) in [
            ("k", "Công thức của trường “R” tham chiếu mã “k” không có trong biểu mẫu"),
            ("s", "Công thức của trường “R”: “Chữ” không phải trường số / số tiền"),
            ("b.ten", "Công thức của trường “R”: bảng “Bảng” không có cột số “ten”"),
            ("r + 1", "Công thức của trường “R” không được tham chiếu chính nó"),
        ] {
            assert_eq!(check_formulas(&fields(src)).unwrap_err(), want, "{src}");
        }
        let loop_ = [json!({"key":"a","type":"formula","formula":"b"}), json!({"key":"b","type":"formula","formula":"a"})];
        assert_eq!(check_formulas(&loop_).unwrap_err(), "Các công thức tham chiếu vòng tròn");
    }
}
