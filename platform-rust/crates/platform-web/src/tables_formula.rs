//! tables — bộ tính CÔNG THỨC an toàn (không eval). Khớp `server/modules/tables/formula.js`.

use std::collections::HashSet;

const MAX_LEN: usize = 1000;
const MAX_TOKENS: usize = 400;
const MAX_DEPTH: usize = 40;
const FUNC_NAMES: &[&str] = &["SUM", "AVG", "MIN", "MAX", "ROUND", "ABS", "CEIL", "FLOOR", "IF", "AND", "OR", "NOT"];

fn arity(name: &str) -> (usize, usize) {
    match name {
        "SUM" | "AVG" | "MIN" | "MAX" => (1, 50),
        "ROUND" => (1, 2),
        "ABS" | "CEIL" | "FLOOR" | "NOT" => (1, 1),
        "IF" => (3, 3),
        "AND" | "OR" => (1, 20),
        _ => (0, 0),
    }
}
fn alias(n: &str) -> &str {
    match n {
        "AVERAGE" | "TRUNGBINH" => "AVG",
        "TONG" => "SUM",
        "NEU" => "IF",
        "CEILING" => "CEIL",
        o => o,
    }
}

/// Số theo kiểu `String(n)` của JS (nguyên → không có ".0").
pub(crate) fn js_num(n: f64) -> String {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 1e21 {
        format!("{}", n as i128)
    } else {
        format!("{n}")
    }
}
/// `Math.round` của JS (làm tròn nửa lên).
pub(crate) fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

#[derive(Clone, Debug)]
enum Tk {
    Num(f64),
    Ref(String),
    Id(String),
    Op(String),
    LP,
    RP,
    Comma,
}
#[derive(Clone, Debug)]
struct Token {
    t: Tk,
    pos: usize,
}
impl Token {
    fn show(&self) -> String {
        match &self.t {
            Tk::Num(n) => js_num(*n),
            Tk::Ref(s) | Tk::Id(s) | Tk::Op(s) => s.clone(),
            Tk::LP => "(".into(),
            Tk::RP => ")".into(),
            Tk::Comma => ",".into(),
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) enum Ast {
    Num(f64),
    Ref(i64),
    Neg(Box<Ast>),
    Bin(String, Box<Ast>, Box<Ast>),
    Fn(String, Vec<Ast>),
}

fn tokenize(src: &str) -> Result<Vec<Token>, String> {
    let s: Vec<char> = src.chars().collect();
    if s.len() > MAX_LEN {
        return Err(format!("Công thức tối đa {MAX_LEN} ký tự"));
    }
    let mut out = vec![];
    let mut i = 0;
    while i < s.len() {
        let c = s[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c.is_ascii_digit() || c == '.' {
            // ^(\d+(\.\d+)?|\.\d+)
            let mut j = i;
            let mut ok = false;
            if c == '.' {
                if i + 1 < s.len() && s[i + 1].is_ascii_digit() {
                    j = i + 1;
                    while j < s.len() && s[j].is_ascii_digit() {
                        j += 1;
                    }
                    ok = true;
                }
            } else {
                while j < s.len() && s[j].is_ascii_digit() {
                    j += 1;
                }
                if j + 1 < s.len() && s[j] == '.' && s[j + 1].is_ascii_digit() {
                    j += 1;
                    while j < s.len() && s[j].is_ascii_digit() {
                        j += 1;
                    }
                }
                ok = true;
            }
            if !ok {
                return Err(format!("Số không hợp lệ tại vị trí {}", i + 1));
            }
            let txt: String = s[i..j].iter().collect();
            out.push(Token { t: Tk::Num(txt.parse().unwrap_or(0.0)), pos: i });
            i = j;
            continue;
        }
        if c == '{' {
            let Some(rel) = s[i + 1..].iter().position(|x| *x == '}') else {
                return Err(format!("Thiếu dấu \"}}\" đóng tên cột (vị trí {})", i + 1));
            };
            let j = i + 1 + rel;
            let name: String = s[i + 1..j].iter().collect::<String>().trim().to_string();
            if name.is_empty() {
                return Err(format!("Tên cột trống tại vị trí {}", i + 1));
            }
            if name.contains('{') {
                return Err(format!("Tên cột không được chứa dấu \"{{\" (vị trí {})", i + 1));
            }
            out.push(Token { t: Tk::Ref(name), pos: i });
            i = j + 1;
            continue;
        }
        if c.is_ascii_alphabetic() || c == '_' {
            let mut j = i;
            while j < s.len() && (s[j].is_ascii_alphanumeric() || s[j] == '_') {
                j += 1;
            }
            let id: String = s[i..j].iter().collect::<String>().to_uppercase();
            out.push(Token { t: Tk::Id(id), pos: i });
            i = j;
            continue;
        }
        if i + 1 < s.len() {
            let two: String = s[i..i + 2].iter().collect();
            if ["<=", ">=", "<>", "!="].contains(&two.as_str()) {
                out.push(Token { t: Tk::Op(if two == "!=" { "<>".into() } else { two }), pos: i });
                i += 2;
                continue;
            }
        }
        if "+-*/%()<>=,;".contains(c) {
            let t = match c {
                ';' | ',' => Tk::Comma,
                '(' => Tk::LP,
                ')' => Tk::RP,
                o => Tk::Op(o.to_string()),
            };
            out.push(Token { t, pos: i });
            i += 1;
            continue;
        }
        return Err(format!("Ký tự không hợp lệ \"{c}\" tại vị trí {}", i + 1));
    }
    if out.len() > MAX_TOKENS {
        return Err("Công thức quá dài".into());
    }
    Ok(out)
}

struct Parser<'a> {
    toks: Vec<Token>,
    p: usize,
    refs: Vec<i64>,
    resolve: &'a dyn Fn(&str) -> Result<i64, String>,
}
impl Parser<'_> {
    fn at(&self) -> String {
        match self.toks.get(self.p) {
            Some(t) => format!("vị trí {}", t.pos + 1),
            None => "cuối công thức".into(),
        }
    }
    fn peek_op(&self, ops: &[&str]) -> Option<String> {
        match self.toks.get(self.p) {
            Some(Token { t: Tk::Op(o), .. }) if ops.contains(&o.as_str()) => Some(o.clone()),
            _ => None,
        }
    }
    fn primary(&mut self, depth: usize) -> Result<Ast, String> {
        if depth > MAX_DEPTH {
            return Err("Công thức lồng quá sâu".into());
        }
        let Some(tk) = self.toks.get(self.p).cloned() else {
            return Err("Công thức chưa hoàn chỉnh".into());
        };
        match &tk.t {
            Tk::Num(n) => {
                self.p += 1;
                Ok(Ast::Num(*n))
            }
            Tk::Ref(name) => {
                self.p += 1;
                let id = (self.resolve)(name)?;
                if !self.refs.contains(&id) {
                    self.refs.push(id);
                }
                Ok(Ast::Ref(id))
            }
            Tk::LP => {
                self.p += 1;
                let e = self.cmp(depth + 1)?;
                self.expect_rp()?;
                Ok(e)
            }
            Tk::Op(o) if o == "-" || o == "+" => {
                self.p += 1;
                let a = self.primary(depth + 1)?;
                Ok(if o == "-" { Ast::Neg(Box::new(a)) } else { a })
            }
            Tk::Id(id) => {
                let name = alias(id).to_string();
                if !FUNC_NAMES.contains(&name.as_str()) {
                    return Err(format!("Hàm \"{id}\" không được hỗ trợ (dùng: {})", FUNC_NAMES.join(", ")));
                }
                self.p += 1;
                match self.toks.get(self.p) {
                    Some(Token { t: Tk::LP, .. }) => self.p += 1,
                    _ => return Err(format!("Thiếu \"(\" tại {}", self.at())),
                }
                let mut args = vec![];
                if !matches!(self.toks.get(self.p), Some(Token { t: Tk::RP, .. })) {
                    args.push(self.cmp(depth + 1)?);
                    while matches!(self.toks.get(self.p), Some(Token { t: Tk::Comma, .. })) {
                        self.p += 1;
                        args.push(self.cmp(depth + 1)?);
                    }
                }
                self.expect_rp()?;
                let (min, max) = arity(&name);
                if args.len() < min || args.len() > max {
                    let need = if min == max { min.to_string() } else { format!("{min} đến {max}") };
                    return Err(format!("Hàm {name} cần {need} đối số"));
                }
                Ok(Ast::Fn(name, args))
            }
            _ => Err(format!("Không hiểu \"{}\" tại vị trí {}", tk.show(), tk.pos + 1)),
        }
    }
    fn expect_rp(&mut self) -> Result<(), String> {
        match self.toks.get(self.p) {
            Some(Token { t: Tk::RP, .. }) => {
                self.p += 1;
                Ok(())
            }
            _ => Err(format!("Thiếu \")\" tại {}", self.at())),
        }
    }
    fn mul(&mut self, d: usize) -> Result<Ast, String> {
        let mut a = self.primary(d)?;
        while let Some(op) = self.peek_op(&["*", "/", "%"]) {
            self.p += 1;
            let b = self.primary(d)?;
            a = Ast::Bin(op, Box::new(a), Box::new(b));
        }
        Ok(a)
    }
    fn add(&mut self, d: usize) -> Result<Ast, String> {
        let mut a = self.mul(d)?;
        while let Some(op) = self.peek_op(&["+", "-"]) {
            self.p += 1;
            let b = self.mul(d)?;
            a = Ast::Bin(op, Box::new(a), Box::new(b));
        }
        Ok(a)
    }
    fn cmp(&mut self, d: usize) -> Result<Ast, String> {
        let mut a = self.add(d)?;
        while let Some(op) = self.peek_op(&["=", "<>", "<", ">", "<=", ">="]) {
            self.p += 1;
            let b = self.add(d)?;
            a = Ast::Bin(op, Box::new(a), Box::new(b));
        }
        Ok(a)
    }
}

/// Trả về (cây, danh sách cột tham chiếu theo thứ tự xuất hiện).
pub(crate) fn parse(src: &str, resolve: &dyn Fn(&str) -> Result<i64, String>) -> Result<(Ast, Vec<i64>), String> {
    let toks = tokenize(src)?;
    if toks.is_empty() {
        return Err("Công thức trống".into());
    }
    let mut p = Parser { toks, p: 0, refs: vec![], resolve };
    let ast = p.cmp(0)?;
    if p.p < p.toks.len() {
        let t = &p.toks[p.p];
        return Err(format!("Thừa \"{}\" tại vị trí {}", t.show(), t.pos + 1));
    }
    Ok((ast, p.refs))
}

struct Ev<'a> {
    get: &'a dyn Fn(i64) -> Option<f64>,
    any_value: bool,
    saw_ref: bool,
}
fn nz(v: Option<f64>) -> f64 {
    match v {
        Some(x) if !x.is_nan() => x,
        _ => 0.0,
    }
}
impl Ev<'_> {
    fn ev(&mut self, n: &Ast) -> Result<Option<f64>, ()> {
        Ok(match n {
            Ast::Num(v) => Some(*v),
            Ast::Ref(id) => {
                self.saw_ref = true;
                match (self.get)(*id) {
                    Some(v) if v.is_finite() => {
                        self.any_value = true;
                        Some(v)
                    }
                    _ => None,
                }
            }
            Ast::Neg(a) => self.ev(a)?.map(|x| -x),
            Ast::Bin(op, a, b) => {
                let x = nz(self.ev(a)?);
                let y = nz(self.ev(b)?);
                let t = |c: bool| Some(if c { 1.0 } else { 0.0 });
                match op.as_str() {
                    "+" => Some(x + y),
                    "-" => Some(x - y),
                    "*" => Some(x * y),
                    "/" => {
                        if y == 0.0 {
                            return Err(());
                        }
                        Some(x / y)
                    }
                    "%" => {
                        if y == 0.0 {
                            return Err(());
                        }
                        Some(x % y)
                    }
                    "=" => t(x == y),
                    "<>" => t(x != y),
                    "<" => t(x < y),
                    ">" => t(x > y),
                    "<=" => t(x <= y),
                    ">=" => t(x >= y),
                    _ => return Err(()),
                }
            }
            Ast::Fn(name, args) => {
                if name == "IF" {
                    let c = nz(self.ev(&args[0])?);
                    return if c != 0.0 { self.ev(&args[1]) } else { self.ev(&args[2]) };
                }
                let mut vals = vec![];
                for a in args {
                    vals.push(self.ev(a)?);
                }
                let nums: Vec<f64> = vals.iter().flatten().copied().collect();
                match name.as_str() {
                    "SUM" => Some(nums.iter().sum()),
                    "AVG" => {
                        if nums.is_empty() {
                            None
                        } else {
                            Some(nums.iter().sum::<f64>() / nums.len() as f64)
                        }
                    }
                    "MIN" => nums.iter().copied().reduce(f64::min),
                    "MAX" => nums.iter().copied().reduce(f64::max),
                    "ROUND" => {
                        let d = nz(vals.get(1).copied().flatten()).trunc().clamp(0.0, 10.0);
                        let f = 10f64.powi(d as i32);
                        Some(js_round(nz(vals[0]) * f) / f)
                    }
                    "ABS" => Some(nz(vals[0]).abs()),
                    "CEIL" => Some(nz(vals[0]).ceil()),
                    "FLOOR" => Some(nz(vals[0]).floor()),
                    "AND" => Some(if vals.iter().all(|v| nz(*v) != 0.0) { 1.0 } else { 0.0 }),
                    "OR" => Some(if vals.iter().any(|v| nz(*v) != 0.0) { 1.0 } else { 0.0 }),
                    "NOT" => Some(if nz(vals[0]) == 0.0 { 1.0 } else { 0.0 }),
                    _ => return Err(()),
                }
            }
        })
    }
}

/// Tính giá trị; lỗi (chia 0…) hoặc không hữu hạn ⇒ `None`.
pub(crate) fn evaluate(ast: &Ast, get: &dyn Fn(i64) -> Option<f64>) -> Option<f64> {
    let mut e = Ev { get, any_value: false, saw_ref: false };
    let r = e.ev(ast).ok()?;
    if e.saw_ref && !e.any_value {
        return None;
    }
    let r = r?;
    if !r.is_finite() {
        return None;
    }
    Some(js_round(r * 1e10) / 1e10)
}

/// `{#12}` → `{Tên cột}`.
pub(crate) fn to_display(expr: &str, name_of: &dyn Fn(i64) -> Option<String>) -> String {
    let c: Vec<char> = expr.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '{' && i + 2 < c.len() && c[i + 1] == '#' {
            let mut j = i + 2;
            while j < c.len() && c[j].is_ascii_digit() {
                j += 1;
            }
            if j > i + 2 && j < c.len() && c[j] == '}' {
                let id: i64 = c[i + 2..j].iter().collect::<String>().parse().unwrap_or(0);
                out.push('{');
                out.push_str(&name_of(id).unwrap_or_else(|| format!("#{id}")));
                out.push('}');
                i = j + 1;
                continue;
            }
        }
        out.push(c[i]);
        i += 1;
    }
    out
}

/// `{Tên cột}` → `{#id}`; trả (biểu thức nội bộ, các cột tham chiếu).
pub(crate) fn to_internal(src: &str, resolve: &dyn Fn(&str) -> Result<i64, String>) -> Result<(String, Vec<i64>), String> {
    let (_, refs) = parse(src, resolve)?;
    let c: Vec<char> = src.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        if c[i] == '{' {
            if let Some(rel) = c[i + 1..].iter().position(|x| *x == '}') {
                let inner: String = c[i + 1..i + 1 + rel].iter().collect();
                if !inner.contains('{') {
                    out.push_str(&format!("{{#{}}}", resolve(inner.trim())?));
                    i += rel + 2;
                    continue;
                }
            }
        }
        out.push(c[i]);
        i += 1;
    }
    Ok((out, refs))
}

/// Biên dịch biểu thức nội bộ `{#id}`.
pub(crate) fn compile_internal(expr: &str) -> Result<(Ast, Vec<i64>), String> {
    parse(expr, &|name: &str| {
        let n = name.strip_prefix('#').filter(|d| !d.is_empty() && d.chars().all(|c| c.is_ascii_digit()));
        match n {
            Some(d) => d.parse::<i64>().map_err(|_| format!("Tham chiếu cột không hợp lệ: {name}")),
            None => Err(format!("Tham chiếu cột không hợp lệ: {name}")),
        }
    })
}

pub(crate) fn dedup_refs(v: &[i64]) -> Vec<i64> {
    let mut seen = HashSet::new();
    v.iter().copied().filter(|x| seen.insert(*x)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn calc(src: &str, vals: &[(i64, f64)]) -> Option<f64> {
        let (ast, _) = parse(src, &|n: &str| n.trim_start_matches('#').parse::<i64>().map_err(|_| "x".to_string())).unwrap();
        evaluate(&ast, &|id| vals.iter().find(|(i, _)| *i == id).map(|(_, v)| *v))
    }
    #[test]
    fn basic() {
        assert_eq!(calc("{#1} * {#2} + 1", &[(1, 3.0), (2, 4.0)]), Some(13.0));
        assert_eq!(calc("IF({#1} > 2, 10, 20)", &[(1, 3.0)]), Some(10.0));
        assert_eq!(calc("{#1} / 0", &[(1, 3.0)]), None);
        assert_eq!(calc("{#1} + {#2}", &[]), None);
        assert_eq!(calc("ROUND(2.567, 2)", &[]), Some(2.57));
    }
}
