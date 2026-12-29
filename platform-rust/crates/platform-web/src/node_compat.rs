//! Khớp hình thức đầu ra của bản Node cho các phân hệ gói 3 (tuyển dụng, đào tạo, hội nhập).
use crate::meetings::Out;
use axum::http::header;
use axum::response::{IntoResponse, Response};
use serde_json::Value;

/// Như `JSON.stringify`: số thực tròn in không có phần thập phân (cột REAL 70.0 → 70).
fn js_numbers(v: &mut Value) {
    match v {
        Value::Number(n) if n.is_f64() => {
            if let Some(f) = n.as_f64().filter(|f| f.fract() == 0.0 && f.abs() < 9e15) {
                *v = Value::from(f as i64);
            }
        }
        Value::Array(a) => a.iter_mut().for_each(js_numbers),
        Value::Object(o) => o.values_mut().for_each(js_numbers),
        _ => {}
    }
}

/// `ok` của cổng Rust, số viết theo kiểu Node.
pub(crate) fn ok(mut v: Value) -> Out {
    js_numbers(&mut v);
    crate::meetings::ok(v)
}

/// CSV như `sendCsv` của Node: BOM, CRLF giữa các dòng (không xuống dòng cuối), chống chèn công thức,
/// tên tệp `filename*=UTF-8''…`.
pub(crate) fn csv_response(filename: &str, head: &[&str], rows: Vec<Vec<String>>) -> Response {
    let line = |r: Vec<String>| r.into_iter().map(crate::docs::csv_cell).collect::<Vec<_>>().join(",");
    let mut lines = vec![line(head.iter().map(|h| h.to_string()).collect())];
    lines.extend(rows.into_iter().map(line));
    (
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", crate::docs::enc_filename(filename))),
        ],
        format!("\u{feff}{}", lines.join("\r\n")),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::js_numbers;
    use serde_json::json;

    #[test]
    fn so_thuc_tron_thanh_so_nguyen() {
        let mut v = json!({ "a": 70.0, "b": [1.5, { "c": 100.0 }], "d": 3 });
        js_numbers(&mut v);
        assert_eq!(v.to_string(), json!({ "a": 70, "b": [1.5, { "c": 100 }], "d": 3 }).to_string());
    }
}
