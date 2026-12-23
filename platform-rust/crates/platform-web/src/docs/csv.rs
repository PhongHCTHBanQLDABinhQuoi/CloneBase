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

/// Mã hóa tên tệp cho `filename*=UTF-8''…` (như `encodeURIComponent` của Node).
fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Xuất CSV với giá trị đã tính sẵn (khớp `sendCsv` Node dùng cột `value: fn`): tiêu đề + các dòng
/// chuỗi, chống chèn công thức, BOM + CRLF, `Content-Disposition: filename*=UTF-8''<tên đã mã hóa>`.
pub(super) fn send_rows(filename: &str, header: &[&str], rows: Vec<Vec<String>>) -> Res {
    let mut lines = vec![header.iter().map(|h| cell(h.to_string())).collect::<Vec<_>>().join(",")];
    for r in rows {
        lines.push(r.into_iter().map(cell).collect::<Vec<_>>().join(","));
    }
    let body = format!("\u{feff}{}", lines.join("\r\n"));
    Ok((
        [
            (header::CONTENT_TYPE, "text/csv; charset=utf-8".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", enc(filename))),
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
