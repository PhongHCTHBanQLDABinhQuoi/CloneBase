//! Xuất CSV (UTF-8 có BOM) — khớp `sendCsv` của Node, gồm chống chèn công thức khi mở bằng Excel.
//! CHƯA port xlsx.

use super::{db, fmt_d, Res};
use axum::http::header;
use axum::response::IntoResponse;
use serde_json::Value;
use std::collections::HashMap;

pub(super) fn wanted(q: &HashMap<String, String>) -> bool {
    q.get("format").map(String::as_str) == Some("csv")
}

fn cell(s: String) -> String {
    let number = s.strip_prefix('-').unwrap_or(&s);
    let is_number = !number.is_empty() && number.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',');
    let s = if s.starts_with(['=', '+', '-', '@', '\t', '\r']) && !is_number { format!("'{s}") } else { s };
    if s.contains(['"', ',', '\n', '\r', ';']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}

/// `cols` = (tiêu đề, khóa). Khóa kết thúc bằng `_date` được đổi sang dd/mm/yyyy.
/// Trích yếu văn bản mật KHÔNG bao giờ đưa vào tệp xuất.
pub(super) fn send(filename: &str, cols: &[(&str, &str)], rows: &[Value]) -> Res {
    let mut lines = vec![cols.iter().map(|c| cell(c.0.to_string())).collect::<Vec<_>>().join(",")];
    for r in rows {
        let secret = !matches!(db::s(r, "secrecy").as_str(), "" | "normal");
        let line: Vec<String> = cols
            .iter()
            .map(|(_, k)| {
                let v = db::s(r, k);
                let v = if secret && *k == "summary" {
                    "(Văn bản mật)".to_string()
                } else if k.ends_with("_date") && !v.is_empty() {
                    fmt_d(&v)
                } else {
                    v
                };
                cell(v)
            })
            .collect();
        lines.push(line.join(","));
    }
    let body = format!("\u{feff}{}", lines.join("\r\n"));
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{filename}\"")),
        ],
        body,
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::cell;

    #[test]
    fn chong_chen_cong_thuc() {
        assert_eq!(cell("=1+1".into()), "'=1+1");
        assert_eq!(cell("-12,5".into()), "\"-12,5\"");
        assert_eq!(cell("a,\"b\"".into()), "\"a,\"\"b\"\"\"");
    }
}
