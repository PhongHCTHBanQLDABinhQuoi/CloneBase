//! Kiểm tra dữ liệu vào — bản tương đương `validate()` của Node (`server/core/http.js`).

use super::cx::{bad, ids_of, E};
use serde_json::{Map, Value};

#[derive(Clone, Copy)]
pub enum K {
    Str,
    Int,
    Num,
    Bool,
    Date,
    DateTime,
    Enum(&'static [&'static str]),
    Ints,
    Arr,
    Json,
}

#[derive(Clone, Copy)]
pub struct F {
    pub key: &'static str,
    pub kind: K,
    pub required: bool,
    pub max: i64,
    pub min: i64,
    pub label: &'static str,
}
pub const fn f(key: &'static str, kind: K, label: &'static str) -> F {
    F { key, kind, required: false, max: i64::MAX, min: i64::MIN, label }
}
impl F {
    pub const fn req(mut self) -> F {
        self.required = true;
        self
    }
    pub const fn max(mut self, m: i64) -> F {
        self.max = m;
        self
    }
    pub const fn range(mut self, a: i64, b: i64) -> F {
        self.min = a;
        self.max = b;
        self
    }
}

/// Chuẩn hóa `YYYY-MM-DD[ HH:MM[:SS]]`; `None` khi sai định dạng hoặc ngày không tồn tại.
pub fn norm_date_time(s: &str) -> Option<String> {
    let s = s.trim().replace('T', " ");
    super::dates::parse(s.get(..10)?)?;
    let t = s.get(10..)?;
    let ok_time = |t: &str| {
        t.split(':').enumerate().all(|(i, p)| p.len() == 2 && p.parse::<u8>().is_ok_and(|n| n < if i == 0 { 24 } else { 60 }))
    };
    match t.len() {
        0 => Some(s),
        6 if t.starts_with(' ') && ok_time(&t[1..]) => Some(format!("{s}:00")),
        9 if t.starts_with(' ') && ok_time(&t[1..]) => Some(s),
        _ => None,
    }
}

fn convert(r: &F, v: &Value) -> Result<Value, String> {
    let l = r.label;
    let text = |v: &Value| match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let number = |v: &Value| {
        v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok())).or_else(|| v.as_bool().map(|b| f64::from(u8::from(b))))
    };
    let ranged = |n: f64| {
        if r.min != i64::MIN && n < r.min as f64 {
            Err(format!("{l} tối thiểu {}", r.min))
        } else if r.max != i64::MAX && n > r.max as f64 {
            Err(format!("{l} tối đa {}", r.max))
        } else {
            Ok(())
        }
    };
    Ok(match r.kind {
        K::Str => {
            let s = text(v).trim().to_string();
            if r.required && s.is_empty() {
                return Err(format!("{l} là bắt buộc"));
            }
            if r.max != i64::MAX && s.chars().count() as i64 > r.max {
                return Err(format!("{l} tối đa {} ký tự", r.max));
            }
            Value::from(s)
        }
        K::Int => {
            let n = number(v).filter(|n| n.fract() == 0.0).ok_or(format!("{l} phải là số nguyên"))?;
            ranged(n)?;
            Value::from(n as i64)
        }
        K::Num => {
            let n = number(v).filter(|n| n.is_finite()).ok_or(format!("{l} phải là số"))?;
            ranged(n)?;
            Value::from(n)
        }
        K::Bool => Value::from(i64::from(
            matches!(v, Value::Bool(true)) || v.as_i64() == Some(1) || matches!(v.as_str(), Some("1" | "true" | "on")),
        )),
        K::Date => {
            let s: String = text(v).chars().take(10).collect();
            super::dates::parse(&s).ok_or(format!("{l} không phải ngày hợp lệ"))?;
            Value::from(s)
        }
        K::DateTime => Value::from(norm_date_time(&text(v)).ok_or(format!("Ngày giờ không hợp lệ: {}", text(v)))?),
        K::Enum(list) => Value::from(v.as_str().filter(|s| list.contains(s)).ok_or(format!("{l} không hợp lệ"))?),
        K::Ints => {
            v.as_array().ok_or(format!("{l} phải là danh sách"))?;
            Value::from(ids_of(v))
        }
        K::Arr => Value::Array(v.as_array().ok_or(format!("{l} phải là danh sách"))?.clone()),
        K::Json => match v {
            Value::String(s) => serde_json::from_str(s).map_err(|_| format!("{l} không hợp lệ"))?,
            other => other.clone(),
        },
    })
}

/// `partial` = chỉ kiểm các trường có gửi (PUT).
pub fn validate(body: &Value, schema: &[F], partial: bool) -> Result<Map<String, Value>, E> {
    let mut out = Map::new();
    for r in schema {
        let Some(mut v) = body.get(r.key) else {
            if !partial && r.required {
                return Err(bad(format!("{} là bắt buộc", r.label)));
            }
            continue;
        };
        if v.as_str() == Some("") && !matches!(r.kind, K::Str) {
            v = &Value::Null;
        }
        if v.is_null() {
            if r.required {
                return Err(bad(format!("{} là bắt buộc", r.label)));
            }
            out.insert(r.key.into(), Value::Null);
            continue;
        }
        out.insert(r.key.into(), convert(r, v).map_err(bad)?);
    }
    Ok(out)
}
