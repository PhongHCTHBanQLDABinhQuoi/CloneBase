//! Kiểm dữ liệu đầu vào theo đúng ngữ nghĩa `validate()` của Node (`server/core/http.js`):
//! chỉ trả các trường có trong lược đồ, `partial` bỏ trường vắng mặt, chuỗi được cắt khoảng trắng, số/bool ép kiểu.

use crate::meetings::{bad, into_resp};
use crate::tables_svc::P;
use axum::response::Response;
use serde_json::{json, Value};

#[derive(Clone, Copy)]
pub enum K {
    /// (độ dài tối đa, 0 = không giới hạn; có cắt khoảng trắng)
    Str(usize, bool),
    Int(i64, i64),
    Num(f64, f64),
    Bool,
    Date,
    Enum(&'static [(&'static str, &'static str)]),
    IntList,
    List,
}
#[derive(Clone, Copy)]
pub struct Rule {
    pub key: &'static str,
    pub kind: K,
    pub required: bool,
    pub label: &'static str,
}
pub const fn opt(key: &'static str, kind: K, label: &'static str) -> Rule {
    Rule { key, kind, required: false, label }
}
pub const fn req(key: &'static str, kind: K, label: &'static str) -> Rule {
    Rule { key, kind, required: true, label }
}

/// Kết quả: các trường đã chuẩn hóa, giữ thứ tự lược đồ.
pub struct Data(pub Vec<(&'static str, Value)>);
impl Data {
    pub fn get(&self, k: &str) -> Option<&Value> {
        self.0.iter().find(|(n, _)| *n == k).map(|(_, v)| v)
    }
    pub fn has(&self, k: &str) -> bool {
        self.get(k).is_some()
    }
    pub fn s(&self, k: &str) -> Option<&str> {
        self.get(k).and_then(Value::as_str)
    }
    pub fn i(&self, k: &str) -> Option<i64> {
        self.get(k).and_then(Value::as_i64)
    }
    pub fn ints(&self, k: &str) -> Vec<i64> {
        self.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default()
    }
    /// Cột để ghi CSDL (bỏ các khóa trong `skip`).
    pub fn cols(&self, skip: &[&str]) -> Vec<(&'static str, P)> {
        self.0.iter().filter(|(k, _)| !skip.contains(k)).map(|(k, v)| (*k, to_p(v))).collect()
    }
}
pub fn to_p(v: &Value) -> P {
    match v {
        Value::Null => P::N,
        Value::Bool(b) => P::I(*b as i64),
        Value::Number(n) => n.as_i64().map_or_else(|| P::R(n.as_f64().unwrap_or(0.0)), P::I),
        Value::String(s) => P::S(s.clone()),
        other => P::S(other.to_string()),
    }
}
pub fn num(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64(),
        Value::String(s) => s.trim().parse().ok(),
        Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        _ => None,
    }
    .filter(|x: &f64| x.is_finite())
}

fn check(r: &Rule, v: &Value) -> Result<Value, String> {
    let l = if r.label.is_empty() { r.key } else { r.label };
    let range = |n: f64, min: f64, max: f64| {
        if n < min {
            Err(format!("{l} tối thiểu {min}"))
        } else if n > max {
            Err(format!("{l} tối đa {max}"))
        } else {
            Ok(())
        }
    };
    Ok(match r.kind {
        K::Str(max, trim) => {
            let mut s = match v {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            if trim {
                s = s.trim().to_string();
            }
            if r.required && s.is_empty() {
                return Err(format!("{l} là bắt buộc"));
            }
            if max > 0 && s.chars().count() > max {
                return Err(format!("{l} tối đa {max} ký tự"));
            }
            json!(s)
        }
        K::Int(min, max) => {
            let n = num(v).filter(|n| n.fract() == 0.0).ok_or_else(|| format!("{l} phải là số nguyên"))?;
            range(n, min as f64, max as f64)?;
            json!(n as i64)
        }
        K::Num(min, max) => {
            let n = num(v).ok_or_else(|| format!("{l} phải là số"))?;
            range(n, min, max)?;
            json!(n)
        }
        K::Bool => json!(i64::from(matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on")))),
        K::Date => {
            let s: String = v.as_str().unwrap_or("").chars().take(10).collect();
            if !super::valid_date(&s) {
                return Err(format!("{l} không phải ngày hợp lệ"));
            }
            json!(s)
        }
        K::Enum(t) => {
            let s = v.as_str().filter(|s| t.iter().any(|(k, _)| k == s)).ok_or_else(|| format!("{l} không hợp lệ"))?;
            json!(s)
        }
        K::IntList => {
            let a = v.as_array().ok_or_else(|| format!("{l} phải là danh sách"))?;
            json!(a.iter().filter_map(num).filter(|n| n.fract() == 0.0).map(|n| n as i64).collect::<Vec<_>>())
        }
        K::List => {
            v.as_array().ok_or_else(|| format!("{l} phải là danh sách"))?;
            v.clone()
        }
    })
}

pub fn parse(body: &Value, rules: &[Rule], partial: bool) -> Result<Data, String> {
    let mut out = vec![];
    for r in rules {
        let label = if r.label.is_empty() { r.key } else { r.label };
        let Some(mut v) = body.get(r.key).cloned() else {
            if !partial && r.required {
                return Err(format!("{label} là bắt buộc"));
            }
            continue;
        };
        if v.as_str() == Some("") && !matches!(r.kind, K::Str(..)) {
            v = Value::Null;
        }
        if v.is_null() {
            if r.required {
                return Err(format!("{label} là bắt buộc"));
            }
            out.push((r.key, Value::Null));
            continue;
        }
        out.push((r.key, check(r, &v)?));
    }
    Ok(Data(out))
}

/// Như [`parse`] nhưng trả lỗi 400 sẵn dùng cho handler.
pub fn validate(body: &Value, rules: &[Rule], partial: bool) -> Result<Data, Response> {
    parse(body, rules, partial).map_err(|first| {
        let details: serde_json::Map<String, Value> =
            rules.iter().filter_map(|r| parse(body, std::slice::from_ref(r), partial).err().map(|m| (r.key.to_string(), Value::String(m)))).collect();
        if details.is_empty() {
            return into_resp(bad(first));
        }
        axum::response::IntoResponse::into_response((axum::http::StatusCode::BAD_REQUEST, axum::Json(json!({ "error": first, "details": details }))))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coerces_like_node() {
        let rules = [req("title", K::Str(5, true), "Tên"), opt("n", K::Int(0, 60), "Số"), opt("b", K::Bool, "")];
        let d = parse(&json!({ "title": "  ab ", "n": "7", "b": "true", "extra": 1 }), &rules, false).unwrap();
        assert_eq!(d.s("title"), Some("ab"));
        assert_eq!(d.i("n"), Some(7));
        assert_eq!(d.i("b"), Some(1));
        assert!(!d.has("extra"));
        assert!(parse(&json!({}), &rules, false).is_err());
        assert!(parse(&json!({}), &rules, true).is_ok());
        assert!(parse(&json!({ "title": "a", "n": 99 }), &rules, false).is_err());
        assert!(parse(&json!({ "title": "  " }), &rules, false).is_err());
    }
}
