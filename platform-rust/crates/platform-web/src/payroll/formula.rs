//! Bộ phân tích & tính công thức cột lương (khớp `formula.js`). Tự viết, không eval.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::{BTreeSet, HashMap, HashSet};

const MAX_LEN: usize = 500;
const MAX_TOKENS: usize = 300;
const MAX_DEPTH: usize = 40;

pub const KINDS: [&str; 4] = ["number", "money", "text", "coef"];
pub const GROUPS: [&str; 5] = ["info", "income", "deduction", "employer", "total"];
const RESERVED: [&str; 13] = ["ROUND", "ROUNDUP", "ROUNDDOWN", "MIN", "MAX", "ABS", "LAMTRON", "LAMTRONLEN", "LAMTRONXUONG", "IF", "AND", "OR", "NOT"];

/// Cột của định nghĩa bảng lương (ảnh chụp trong `def_json`).
#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct Col {
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub grp: String,
    #[serde(default)]
    pub formula: Option<String>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub show_on_slip: i64,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct Cst {
    #[serde(default)]
    pub code: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub value: f64,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Clone, Debug)]
pub enum Ast {
    Num(f64),
    Ref(String),
    Neg(Box<Ast>),
    Bin(char, Box<Ast>, Box<Ast>),
    Cmp(&'static str, Box<Ast>, Box<Ast>),
    Fn(&'static str, Vec<Ast>),
}

#[derive(Clone, Debug)]
enum Tok {
    Num(f64, usize),
    Id(String, usize),
    Op(&'static str, usize),
}

pub fn clean(x: f64) -> f64 {
    if x.is_finite() {
        format!("{:.14e}", x).parse().unwrap_or(x)
    } else {
        x
    }
}

fn fn_spec(name: &str) -> Option<(&'static str, usize, usize)> {
    Some(match name {
        "ROUND" => ("ROUND", 1, 2),
        "ROUNDUP" => ("ROUNDUP", 1, 2),
        "ROUNDDOWN" => ("ROUNDDOWN", 1, 2),
        "MIN" => ("MIN", 1, 30),
        "MAX" => ("MAX", 1, 30),
        "SUM" => ("SUM", 1, 30),
        "ABS" => ("ABS", 1, 1),
        "IF" => ("IF", 2, 3),
        "AND" => ("AND", 1, 30),
        "OR" => ("OR", 1, 30),
        "NOT" => ("NOT", 1, 1),
        "THUE_TNCN" => ("THUE_TNCN", 1, 1),
        _ => return None,
    })
}
fn alias(n: &str) -> &str {
    match n {
        "LAMTRON" => "ROUND",
        "LAMTRONLEN" => "ROUNDUP",
        "LAMTRONXUONG" => "ROUNDDOWN",
        "NEU" => "IF",
        "VA" => "AND",
        "HOAC" => "OR",
        "KHONG" => "NOT",
        "TONG" => "SUM",
        o => o,
    }
}

fn tokenize(src: &str) -> Result<Vec<Tok>, String> {
    let s: Vec<char> = src.chars().collect();
    if s.len() > MAX_LEN {
        return Err(format!("Công thức quá dài (tối đa {MAX_LEN} ký tự)"));
    }
    let mut out = vec![];
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        if matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{a0}') {
            i += 1;
            continue;
        }
        if c.is_ascii_digit() || c == '.' {
            let mut j = i;
            while j < s.len() && (s[j].is_ascii_digit() || s[j] == '.') {
                j += 1;
            }
            let txt: String = s[i..j].iter().collect();
            let dots = txt.matches('.').count();
            let ok = dots <= 1 && txt != "." && !txt.is_empty();
            if !ok {
                return Err(format!("Số không hợp lệ \"{txt}\" ở vị trí {}", i + 1));
            }
            let mut v: f64 = txt.parse().map_err(|_| format!("Số không hợp lệ \"{txt}\" ở vị trí {}", i + 1))?;
            if j < s.len() && s[j] == '%' {
                v /= 100.0;
                j += 1;
            }
            out.push(Tok::Num(v, i));
            i = j;
            continue;
        }
        if c.is_ascii_alphabetic() || c == '_' {
            let mut j = i;
            while j < s.len() && (s[j].is_ascii_alphanumeric() || s[j] == '_') {
                j += 1;
            }
            out.push(Tok::Id(s[i..j].iter().collect::<String>().to_uppercase(), i));
            i = j;
            continue;
        }
        if i + 1 < s.len() {
            let two: String = s[i..i + 2].iter().collect();
            let op = match two.as_str() {
                "<=" => Some("<="),
                ">=" => Some(">="),
                "<>" | "!=" => Some("<>"),
                "==" => Some("="),
                _ => None,
            };
            if let Some(op) = op {
                out.push(Tok::Op(op, i));
                i += 2;
                continue;
            }
        }
        let op = match c {
            '+' => "+",
            '-' | '−' | '–' => "-",
            '*' | '×' => "*",
            '/' | '÷' => "/",
            '(' => "(",
            ')' => ")",
            ',' | ';' => ",",
            '=' => "=",
            '<' => "<",
            '>' => ">",
            '≤' => "<=",
            '≥' => ">=",
            '≠' => "<>",
            _ => return Err(format!("Ký tự không hợp lệ \"{c}\" ở vị trí {}", i + 1)),
        };
        out.push(Tok::Op(op, i));
        i += 1;
    }
    if out.len() > MAX_TOKENS {
        return Err("Công thức quá phức tạp".into());
    }
    Ok(out)
}

struct Parser {
    toks: Vec<Tok>,
    p: usize,
    depth: usize,
}

fn tok_text(t: &Tok) -> String {
    match t {
        Tok::Num(v, _) => format!("{v}"),
        Tok::Id(s, _) => s.clone(),
        Tok::Op(s, _) => s.to_string(),
    }
}
fn tok_pos(t: &Tok) -> usize {
    match t {
        Tok::Num(_, p) | Tok::Id(_, p) | Tok::Op(_, p) => *p,
    }
}

impl Parser {
    fn is_op(&self, v: &str) -> bool {
        matches!(self.toks.get(self.p), Some(Tok::Op(o, _)) if *o == v)
    }
    fn cmp_op(&self) -> Option<&'static str> {
        match self.toks.get(self.p) {
            Some(Tok::Op(o, _)) if ["=", "<>", "<", ">", "<=", ">="].contains(o) => Some(*o),
            _ => None,
        }
    }
    fn where_(&self) -> String {
        self.toks.get(self.p).map_or("ở cuối công thức".to_string(), |t| format!("ở vị trí {}", tok_pos(t) + 1))
    }
    fn enter(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err("Công thức lồng quá sâu".into());
        }
        Ok(())
    }
    fn expr(&mut self) -> Result<Ast, String> {
        self.enter()?;
        let mut a = self.additive()?;
        while let Some(op) = self.cmp_op() {
            self.p += 1;
            let b = self.additive()?;
            a = Ast::Cmp(op, Box::new(a), Box::new(b));
        }
        self.depth -= 1;
        Ok(a)
    }
    fn additive(&mut self) -> Result<Ast, String> {
        let mut a = self.term()?;
        while self.is_op("+") || self.is_op("-") {
            let op = if self.is_op("+") { '+' } else { '-' };
            self.p += 1;
            let b = self.term()?;
            a = Ast::Bin(op, Box::new(a), Box::new(b));
        }
        Ok(a)
    }
    fn term(&mut self) -> Result<Ast, String> {
        let mut a = self.unary()?;
        while self.is_op("*") || self.is_op("/") {
            let op = if self.is_op("*") { '*' } else { '/' };
            self.p += 1;
            let b = self.unary()?;
            a = Ast::Bin(op, Box::new(a), Box::new(b));
        }
        Ok(a)
    }
    fn unary(&mut self) -> Result<Ast, String> {
        if self.is_op("-") || self.is_op("+") {
            let neg = self.is_op("-");
            self.p += 1;
            self.enter()?;
            let a = self.unary()?;
            self.depth -= 1;
            return Ok(if neg { Ast::Neg(Box::new(a)) } else { a });
        }
        self.primary()
    }
    fn primary(&mut self) -> Result<Ast, String> {
        let Some(t) = self.toks.get(self.p).cloned() else { return Err("Công thức chưa kết thúc (thiếu số hạng ở cuối)".into()) };
        match t {
            Tok::Num(v, _) => {
                self.p += 1;
                Ok(Ast::Num(v))
            }
            Tok::Id(name, _) => {
                self.p += 1;
                if self.is_op("(") {
                    let al = alias(&name).to_string();
                    let Some((fname, min, max)) = fn_spec(&al) else { return Err(format!("Hàm không được hỗ trợ: {name}")) };
                    self.p += 1;
                    let mut args = vec![];
                    if !self.is_op(")") {
                        args.push(self.expr()?);
                        while self.is_op(",") {
                            self.p += 1;
                            args.push(self.expr()?);
                        }
                    }
                    if !self.is_op(")") {
                        return Err(format!("Thiếu dấu \")\" của hàm {name} {}", self.where_()));
                    }
                    self.p += 1;
                    if args.len() < min || args.len() > max {
                        let need = if min == max { format!("{min}") } else { format!("{min} đến {max}") };
                        return Err(format!("Hàm {name} cần {need} đối số"));
                    }
                    return Ok(Ast::Fn(fname, args));
                }
                if RESERVED.contains(&name.as_str()) {
                    return Err(format!("{name} là tên hàm, cần có ngoặc: {name}(…)"));
                }
                Ok(Ast::Ref(name))
            }
            Tok::Op("(", _) => {
                self.p += 1;
                let a = self.expr()?;
                if !self.is_op(")") {
                    return Err(format!("Thiếu dấu \")\" {}", self.where_()));
                }
                self.p += 1;
                Ok(a)
            }
            t => Err(format!("Không mong đợi \"{}\" {}", tok_text(&t), self.where_())),
        }
    }
}

pub fn parse(src: &str) -> Result<Ast, String> {
    let toks = tokenize(src)?;
    if toks.is_empty() {
        return Err("Công thức trống".into());
    }
    let mut p = Parser { toks, p: 0, depth: 0 };
    let ast = p.expr()?;
    if p.p < p.toks.len() {
        return Err(format!("Thừa \"{}\" {}", tok_text(&p.toks[p.p]), p.where_()));
    }
    Ok(ast)
}

pub fn refs(ast: &Ast, out: &mut BTreeSet<String>) {
    match ast {
        Ast::Ref(c) => {
            out.insert(c.clone());
        }
        Ast::Neg(a) => refs(a, out),
        Ast::Bin(_, a, b) | Ast::Cmp(_, a, b) => {
            refs(a, out);
            refs(b, out);
        }
        Ast::Fn(_, args) => args.iter().for_each(|x| refs(x, out)),
        Ast::Num(_) => {}
    }
}

#[allow(dead_code)]
pub fn uses_fn(ast: &Ast, name: &str) -> bool {
    match ast {
        Ast::Fn(n, args) => *n == name || args.iter().any(|x| uses_fn(x, name)),
        Ast::Neg(a) => uses_fn(a, name),
        Ast::Bin(_, a, b) | Ast::Cmp(_, a, b) => uses_fn(a, name) || uses_fn(b, name),
        _ => false,
    }
}

pub fn round_to(x: f64, n: f64, mode: &str) -> f64 {
    let digits = n.trunc().clamp(-12.0, 10.0);
    let f = 10f64.powf(digits);
    let sign = if x < 0.0 { -1.0 } else { 1.0 };
    let ax = clean(x.abs() * f);
    let r = match mode {
        "up" => ax.ceil(),
        "down" => ax.floor(),
        _ => (ax + 0.5).floor(),
    };
    clean(sign * r / f)
}

/// Bậc thuế: `to` None = không giới hạn.
#[derive(Clone, Debug)]
pub struct Bracket {
    pub to: Option<f64>,
    pub rate: f64,
}

pub fn brackets_from(v: &Value) -> Vec<Bracket> {
    v.as_array()
        .map(|a| {
            a.iter()
                .map(|b| Bracket {
                    to: match &b["to"] {
                        Value::Null => None,
                        Value::String(s) if s.is_empty() => None,
                        Value::String(s) => s.parse().ok(),
                        o => o.as_f64(),
                    },
                    rate: match &b["rate"] {
                        Value::String(s) => s.parse().unwrap_or(0.0),
                        o => o.as_f64().unwrap_or(0.0),
                    },
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn progressive_tax(income: f64, brackets: &[Bracket]) -> f64 {
    if !income.is_finite() || income <= 0.0 {
        return 0.0;
    }
    let (mut tax, mut lower) = (0.0, 0.0);
    for b in brackets {
        let upper = b.to.unwrap_or(f64::INFINITY);
        if income <= lower {
            break;
        }
        tax += (income.min(upper) - lower) * b.rate;
        lower = upper;
        if upper == f64::INFINITY {
            break;
        }
    }
    clean(tax)
}

/// Kiểm tra biểu thuế (mảng JSON). Trả lỗi hoặc None.
pub fn check_brackets(v: &Value) -> Option<String> {
    let Some(a) = v.as_array().filter(|a| !a.is_empty()) else { return Some("Biểu thuế cần ít nhất một bậc".into()) };
    if a.len() > 20 {
        return Some("Biểu thuế tối đa 20 bậc".into());
    }
    let mut prev = 0.0;
    for (i, b) in a.iter().enumerate() {
        let last = i == a.len() - 1;
        let rate = match &b["rate"] {
            Value::Null => None,
            Value::String(s) if s.is_empty() => None,
            Value::String(s) => s.parse::<f64>().ok(),
            o => o.as_f64(),
        };
        match rate {
            Some(r) if r.is_finite() && (0.0..=1.0).contains(&r) => {}
            _ => return Some(format!("Bậc {}: thuế suất phải từ 0% đến 100%", i + 1)),
        }
        let to_null = matches!(&b["to"], Value::Null) || matches!(&b["to"], Value::String(s) if s.is_empty());
        if last {
            if !to_null {
                return Some("Bậc cuối cùng không có ngưỡng trên (phần vượt)".into());
            }
        } else {
            let to = if to_null {
                None
            } else {
                match &b["to"] {
                    Value::String(s) => s.parse::<f64>().ok(),
                    o => o.as_f64(),
                }
            };
            match to {
                None => return Some(format!("Bậc {}: cần ngưỡng trên", i + 1)),
                Some(t) if t <= prev => return Some(format!("Bậc {}: ngưỡng trên phải lớn hơn bậc trước", i + 1)),
                Some(t) => prev = t,
            }
        }
    }
    None
}

fn truthy(v: f64) -> bool {
    v != 0.0
}

pub fn evaluate(ast: &Ast, get: &dyn Fn(&str) -> Result<f64, String>, tax: Option<&[Bracket]>) -> Result<f64, String> {
    match ast {
        Ast::Num(v) => Ok(*v),
        Ast::Ref(c) => get(c),
        Ast::Neg(a) => Ok(-evaluate(a, get, tax)?),
        Ast::Bin(op, a, b) => {
            let (a, b) = (evaluate(a, get, tax)?, evaluate(b, get, tax)?);
            let r = match op {
                '+' => a + b,
                '-' => a - b,
                '*' => a * b,
                _ => {
                    if b == 0.0 {
                        return Err("Chia cho 0".into());
                    }
                    a / b
                }
            };
            if !r.is_finite() {
                return Err("Kết quả vượt giới hạn".into());
            }
            Ok(clean(r))
        }
        Ast::Cmp(op, a, b) => {
            let (a, b) = (clean(evaluate(a, get, tax)?), clean(evaluate(b, get, tax)?));
            let r = match *op {
                "=" => a == b,
                "<>" => a != b,
                "<" => a < b,
                ">" => a > b,
                "<=" => a <= b,
                _ => a >= b,
            };
            Ok(if r { 1.0 } else { 0.0 })
        }
        Ast::Fn(name, args) => {
            let ev = |x: &Ast| evaluate(x, get, tax);
            match *name {
                "IF" => {
                    return if truthy(ev(&args[0])?) { ev(&args[1]) } else if let Some(x) = args.get(2) { ev(x) } else { Ok(0.0) };
                }
                "AND" => {
                    for x in args {
                        if !truthy(ev(x)?) {
                            return Ok(0.0);
                        }
                    }
                    return Ok(1.0);
                }
                "OR" => {
                    for x in args {
                        if truthy(ev(x)?) {
                            return Ok(1.0);
                        }
                    }
                    return Ok(0.0);
                }
                "NOT" => return Ok(if truthy(ev(&args[0])?) { 0.0 } else { 1.0 }),
                _ => {}
            }
            let v: Vec<f64> = args.iter().map(ev).collect::<Result<_, _>>()?;
            Ok(match *name {
                "ROUND" => round_to(v[0], v.get(1).copied().unwrap_or(0.0), "half"),
                "ROUNDUP" => round_to(v[0], v.get(1).copied().unwrap_or(0.0), "up"),
                "ROUNDDOWN" => round_to(v[0], v.get(1).copied().unwrap_or(0.0), "down"),
                "MIN" => v.iter().cloned().fold(f64::INFINITY, f64::min),
                "MAX" => v.iter().cloned().fold(f64::NEG_INFINITY, f64::max),
                "SUM" => clean(v.iter().sum()),
                "ABS" => v[0].abs(),
                "THUE_TNCN" => match tax {
                    Some(t) if !t.is_empty() => progressive_tax(v[0], t),
                    _ => return Err("Chưa cấu hình biểu thuế TNCN".into()),
                },
                n => return Err(format!("Hàm không hỗ trợ {n}")),
            })
        }
    }
}

fn code_ok(c: &str) -> bool {
    let b = c.as_bytes();
    !b.is_empty() && b.len() <= 30 && (b[0].is_ascii_uppercase() || b[0] == b'_') && b.iter().all(|x| x.is_ascii_uppercase() || x.is_ascii_digit() || *x == b'_')
}

#[derive(Debug, Clone)]
pub struct CompileErr {
    pub code: String,
    pub field: String,
    pub message: String,
}
impl CompileErr {
    pub fn to_json(&self) -> Value {
        json!({ "code": self.code, "field": self.field, "message": self.message })
    }
}

pub struct Compiled {
    pub ok: bool,
    pub errors: Vec<CompileErr>,
    pub order: Vec<String>,
    pub cyclic: Vec<String>,
    pub asts: HashMap<String, Ast>,
    pub consts: HashMap<String, f64>,
}

/// Kiểm tra & biên dịch (khớp `compile`). `norm_name` chuẩn hóa tên cột để bắt trùng.
pub fn compile(columns: &[Col], constants: &[Cst], norm_name: &dyn Fn(&str) -> String) -> Compiled {
    let mut errors: Vec<CompileErr> = vec![];
    let mut add = |code: &str, msg: String, field: &str| errors.push(CompileErr { code: code.into(), field: field.into(), message: msg });
    let mut asts: HashMap<String, Ast> = HashMap::new();
    let mut col_by: Vec<(String, &Col)> = vec![];
    let mut consts: HashMap<String, f64> = HashMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut seen_names: HashMap<String, String> = HashMap::new();
    for c in constants {
        let code = c.code.trim().to_uppercase();
        if !code_ok(&code) {
            add(&code, format!("Mã hằng số \"{}\" không hợp lệ (chữ không dấu, số, gạch dưới; bắt đầu bằng chữ; tối đa 30 ký tự)", c.code), "code");
            continue;
        }
        if RESERVED.contains(&code.as_str()) {
            add(&code, format!("Mã \"{code}\" trùng tên hàm"), "code");
            continue;
        }
        if seen.contains(&code) {
            add(&code, format!("Mã \"{code}\" bị trùng"), "code");
            continue;
        }
        if !c.value.is_finite() {
            add(&code, format!("Hằng số {code} phải có giá trị số"), "value");
        }
        seen.insert(code.clone());
        consts.insert(code, c.value);
    }
    for c in columns {
        let code = c.code.trim().to_uppercase();
        if !code_ok(&code) {
            add(&code, format!("Mã cột \"{}\" không hợp lệ (chữ không dấu, số, gạch dưới; bắt đầu bằng chữ; tối đa 30 ký tự)", c.code), "code");
            continue;
        }
        if RESERVED.contains(&code.as_str()) {
            add(&code, format!("Mã \"{code}\" trùng tên hàm"), "code");
            continue;
        }
        if seen.contains(&code) {
            add(&code, format!("Mã \"{code}\" bị trùng"), "code");
            continue;
        }
        if c.name.trim().is_empty() {
            add(&code, format!("Cột {code} chưa có tên"), "name");
        }
        let n = norm_name(&c.name);
        if !n.is_empty() {
            if let Some(o) = seen_names.get(&n) {
                add(&code, format!("Tên cột \"{}\" bị trùng với cột {o}", c.name), "name");
            } else {
                seen_names.insert(n, code.clone());
            }
        }
        if !KINDS.contains(&c.kind.as_str()) {
            add(&code, format!("Kiểu dữ liệu của cột {code} không hợp lệ"), "kind");
        }
        if !GROUPS.contains(&c.grp.as_str()) {
            add(&code, format!("Nhóm của cột {code} không hợp lệ"), "grp");
        }
        seen.insert(code.clone());
        col_by.push((code, c));
    }
    let col_codes: HashSet<&str> = col_by.iter().map(|(c, _)| c.as_str()).collect();
    let mut deps: HashMap<String, Vec<String>> = HashMap::new();
    for (code, c) in &col_by {
        let f = c.formula.as_deref().unwrap_or("").trim().to_string();
        if f.is_empty() {
            continue;
        }
        if c.source.as_deref().is_some_and(|s| !s.is_empty()) {
            add(code, format!("Cột {code} lấy dữ liệu hệ thống nên không có công thức"), "formula");
            continue;
        }
        if c.kind == "text" {
            add(code, format!("Cột văn bản {code} không thể có công thức"), "formula");
            continue;
        }
        let res = (|| -> Result<(Ast, Vec<String>), String> {
            let ast = parse(&f)?;
            let mut used = BTreeSet::new();
            refs(&ast, &mut used);
            for r in &used {
                if !seen.contains(r) {
                    return Err(format!("Không có cột hoặc hằng số mã \"{r}\""));
                }
                if col_by.iter().any(|(k, cc)| k == r && cc.kind == "text") {
                    return Err(format!("Không dùng được cột văn bản \"{r}\" trong công thức"));
                }
            }
            let d = used.iter().filter(|r| col_codes.contains(r.as_str())).cloned().collect();
            Ok((ast, d))
        })();
        match res {
            Ok((ast, d)) => {
                asts.insert(code.clone(), ast);
                deps.insert(code.clone(), d);
            }
            Err(e) => add(code, format!("Công thức cột {code}: {e}"), "formula"),
        }
    }
    // Sắp thứ tự tính + phát hiện vòng lặp (DFS 3 màu), duyệt theo thứ tự khai báo cột.
    let mut order: Vec<String> = vec![];
    let mut state: HashMap<String, u8> = HashMap::new();
    let mut cycles: BTreeSet<String> = BTreeSet::new();
    let mut cycle_errs: Vec<(String, String)> = vec![];
    #[allow(clippy::too_many_arguments)]
    fn visit(code: &str, stack: &mut Vec<String>, state: &mut HashMap<String, u8>, deps: &HashMap<String, Vec<String>>, asts: &HashMap<String, Ast>, order: &mut Vec<String>, cycles: &mut BTreeSet<String>, errs: &mut Vec<(String, String)>) {
        match state.get(code) {
            Some(2) => return,
            Some(1) => {
                let at = stack.iter().position(|x| x == code).unwrap_or(0);
                let mut lp: Vec<String> = stack[at..].to_vec();
                lp.push(code.to_string());
                let mut uniq: Vec<String> = lp.iter().cloned().collect::<BTreeSet<_>>().into_iter().collect();
                uniq.sort();
                let key = uniq.join(",");
                if cycles.insert(key) {
                    errs.push((code.to_string(), format!("Vòng lặp tham chiếu giữa các cột: {}", lp.join(" > "))));
                }
                return;
            }
            _ => {}
        }
        state.insert(code.to_string(), 1);
        stack.push(code.to_string());
        if let Some(ds) = deps.get(code) {
            for d in ds {
                if asts.contains_key(d) || deps.contains_key(d) {
                    visit(d, stack, state, deps, asts, order, cycles, errs);
                }
            }
        }
        stack.pop();
        state.insert(code.to_string(), 2);
        order.push(code.to_string());
    }
    for (code, _) in &col_by {
        if asts.contains_key(code) {
            visit(code, &mut vec![], &mut state, &deps, &asts, &mut order, &mut cycles, &mut cycle_errs);
        }
    }
    for (c, m) in cycle_errs {
        add(&c, m, "formula");
    }
    let cyclic: HashSet<String> = cycles.iter().flat_map(|k| k.split(',').map(String::from)).collect();
    let ok = errors.is_empty();
    Compiled { ok, errors, order: order.into_iter().filter(|c| !cyclic.contains(c)).collect(), cyclic: cyclic.into_iter().collect(), asts, consts }
}

/// Tính một dòng: trả `(calc, errors)`; calc[mã] = số | null.
pub fn compute_row(compiled: &Compiled, input: &Map<String, Value>, tax: Option<&[Bracket]>) -> (Map<String, Value>, Map<String, Value>) {
    let mut calc: HashMap<String, Option<f64>> = HashMap::new();
    let mut errors: Map<String, Value> = Map::new();
    let mut failed: HashSet<String> = HashSet::new();
    for code in &compiled.cyclic {
        failed.insert(code.clone());
        calc.insert(code.clone(), None);
        errors.insert(code.clone(), json!("Vòng lặp tham chiếu"));
    }
    for code in &compiled.order {
        let res = {
            let get = |c: &str| -> Result<f64, String> {
                if let Some(v) = compiled.consts.get(c) {
                    return Ok(if v.is_finite() { *v } else { 0.0 });
                }
                if compiled.asts.contains_key(c) {
                    if failed.contains(c) {
                        return Err(format!("cột {c} bị lỗi"));
                    }
                    return match calc.get(c) {
                        Some(Some(v)) => Ok(*v),
                        _ => Err(format!("cột {c} bị lỗi")),
                    };
                }
                Ok(num_of(input.get(c)))
            };
            evaluate(&compiled.asts[code], &get, tax).and_then(|v| if v.is_finite() { Ok(clean(v)) } else { Err("Kết quả không hợp lệ".to_string()) })
        };
        match res {
            Ok(v) => {
                calc.insert(code.clone(), Some(v));
            }
            Err(e) => {
                failed.insert(code.clone());
                calc.insert(code.clone(), None);
                errors.insert(code.clone(), json!(if e.starts_with("cột ") { format!("Không tính được do {e}") } else { e }));
            }
        }
    }
    let calc_json: Map<String, Value> = calc.into_iter().map(|(k, v)| (k, v.map_or(Value::Null, num_json))).collect();
    (calc_json, errors)
}

/// Giá trị ô → số (trống/không phải số → 0).
pub fn num_of(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) if !s.trim().is_empty() => s.trim().parse::<f64>().ok().filter(|x| x.is_finite()).unwrap_or(0.0),
        _ => 0.0,
    }
}

pub fn num_json(v: f64) -> Value {
    if v.is_finite() && v.fract() == 0.0 && v.abs() < 9e15 {
        json!(v as i64)
    } else {
        json!(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn col(code: &str, kind: &str, grp: &str, f: Option<&str>) -> Col {
        Col { code: code.into(), name: code.to_lowercase(), kind: kind.into(), grp: grp.into(), formula: f.map(String::from), show_on_slip: 1, ..Default::default() }
    }
    #[test]
    fn calc_basic() {
        let cols = vec![col("A", "money", "income", None), col("B", "money", "income", Some("ROUND(A * K / 3, 0)")), col("C", "money", "total", Some("IF(B > 100, B - 100, 0)"))];
        let cs = vec![Cst { code: "K".into(), name: "k".into(), value: 2.0, ..Default::default() }];
        let c = compile(&cols, &cs, &|s| s.to_string());
        assert!(c.ok, "{:?}", c.errors);
        let mut inp = Map::new();
        inp.insert("A".into(), json!(600));
        let (calc, err) = compute_row(&c, &inp, None);
        assert!(err.is_empty());
        assert_eq!(calc["B"], json!(400));
        assert_eq!(calc["C"], json!(300));
    }
    #[test]
    fn cycle_and_tax() {
        let cols = vec![col("A", "money", "income", Some("B + 1")), col("B", "money", "income", Some("A + 1"))];
        let c = compile(&cols, &[], &|s| s.to_string());
        assert!(!c.ok);
        let b = vec![Bracket { to: Some(5_000_000.0), rate: 0.05 }, Bracket { to: None, rate: 0.1 }];
        assert_eq!(progressive_tax(6_000_000.0, &b), 350_000.0);
        assert!(parse("1 +").is_err());
    }
}
