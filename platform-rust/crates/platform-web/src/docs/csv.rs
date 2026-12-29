//! Xuất CSV (UTF-8 có BOM) — khớp `sendCsv` của Node, gồm chống chèn công thức khi mở bằng Excel.
//! `format=xlsx`: cùng dữ liệu, được lớp `as_xlsx` chuyển từ CSV sang bảng tính.

use super::{db, fmt_d, Res};
use axum::http::header;
use axum::response::IntoResponse;
use serde_json::Value;
use std::collections::HashMap;

pub(super) fn wanted(q: &HashMap<String, String>) -> bool {
    matches!(q.get("format").map(String::as_str), Some("csv") | Some("xlsx"))
}

pub(crate) fn cell(s: String) -> String {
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
/// `encodeURIComponent` cho tên tệp trong `Content-Disposition` (RFC 5987).
/// `pub(crate)`: gói 3 tái dùng qua `docs::enc_filename` cho thư điện tử kèm tệp.
pub(crate) fn enc(s: &str) -> String {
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

/// Đọc lại CSV do chính mô-đun này sinh (dấu phẩy, ngoặc kép nhân đôi, CRLF).
fn parse(text: &str) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut cur, mut quoted) = (vec![], vec![], String::new(), false);
    let mut chars = text.trim_start_matches('\u{feff}').chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                chars.next();
                cur.push('"');
            }
            '"' => quoted = !quoted,
            ',' if !quoted => row.push(std::mem::take(&mut cur)),
            '\r' if !quoted && chars.peek() == Some(&'\n') => {}
            '\n' if !quoted => {
                row.push(std::mem::take(&mut cur));
                rows.push(std::mem::take(&mut row));
            }
            c => cur.push(c),
        }
    }
    row.push(cur);
    rows.push(row);
    rows
}

fn workbook(rows: &[Vec<String>]) -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
    let mut wb = rust_xlsxwriter::Workbook::new();
    let ws = wb.add_worksheet();
    let head = rust_xlsxwriter::Format::new().set_bold().set_text_wrap().set_border(rust_xlsxwriter::FormatBorder::Thin);
    let body = rust_xlsxwriter::Format::new().set_text_wrap().set_align(rust_xlsxwriter::FormatAlign::Top).set_border(rust_xlsxwriter::FormatBorder::Thin);
    for (r, row) in rows.iter().enumerate() {
        for (c, v) in row.iter().enumerate() {
            // Ô ghi dạng chữ nên không chạy công thức: bỏ dấu nháy chống chèn công thức của CSV.
            let v = v.strip_prefix('\'').filter(|x| x.starts_with(['=', '+', '-', '@'])).unwrap_or(v);
            ws.write_string_with_format(r as u32, c as u16, v, if r == 0 { &head } else { &body })?;
        }
    }
    for c in 0..rows.first().map_or(0, Vec::len) {
        ws.set_column_width(c as u16, 18)?;
    }
    ws.set_freeze_panes(1, 0)?;
    wb.save_to_buffer()
}

/// `?format=xlsx` **hoặc** `?as=xlsx` trên các tuyến xuất: đổi phản hồi CSV thành tệp .xlsx.
/// Quyền và nhật ký giữ nguyên vì tuyến gốc vẫn chạy.
///
/// Khớp `server/core/http.js` của Node: `if (q.format === 'xlsx' || q.as === 'xlsx')`. Giao diện lõi
/// cũ (`public/js/core/ui.js`) **giữ** `format=csv` và gắn thêm `as=xlsx`, vì nhiều tuyến chỉ xuất khi
/// `format=csv`; giao diện Vue mới gửi thẳng `format=xlsx`. Phải nhận cả hai mới đúng Node.
///
/// Chỉ đổi khi phản hồi thật sự là `text/csv`, nên tuyến nào đã tự sinh .xlsx sẽ đi qua nguyên vẹn
/// (không chuyển hai lần).
///
/// Phép so nằm ở [`wants_xlsx`] để có kiểm thử riêng.
pub(crate) async fn as_xlsx(req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let want = wants_xlsx(req.uri().query());
    let res = next.run(req).await;
    let is_csv = res.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("text/csv"));
    // Chỉ đổi tệp XUẤT (mọi tuyến xuất đều đặt `Content-Disposition: attachment`, như `sendCsv` của
    // Node). Nhờ vậy nội dung .csv do người dùng LƯU trên ổ (Drive đọc/sửa tệp văn bản trả
    // `text/csv` không kèm `attachment`) không bị biến thành bảng tính — Node cũng không đổi.
    let is_export = res.headers().get(header::CONTENT_DISPOSITION).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("attachment"));
    if !want || !is_csv || !is_export {
        return res;
    }
    let (mut parts, body) = res.into_parts();
    let failed = || (axum::http::StatusCode::INTERNAL_SERVER_ERROR, "Không tạo được tệp Excel").into_response();
    let Ok(bytes) = axum::body::to_bytes(body, 50 * 1024 * 1024).await else { return failed() };
    let Ok(out) = workbook(&parse(&String::from_utf8_lossy(&bytes))) else { return failed() };
    let name = parts.headers.get(header::CONTENT_DISPOSITION).and_then(|v| v.to_str().ok()).map(|v| v.replace(".csv", ".xlsx"));
    if let Some(Ok(v)) = name.map(|n| n.parse()) {
        parts.headers.insert(header::CONTENT_DISPOSITION, v);
    }
    parts.headers.remove(header::CONTENT_LENGTH);
    parts.headers.insert(header::CONTENT_TYPE, axum::http::HeaderValue::from_static("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
    axum::response::Response::from_parts(parts, axum::body::Body::from(out))
}

/// Khách có xin bảng tính không: `format=xlsx` hoặc `as=xlsx`, so khớp nguyên vẹn từng cặp khoá=giá trị.
fn wants_xlsx(query: Option<&str>) -> bool {
    query.is_some_and(|q| q.split('&').any(|p| p == "format=xlsx" || p == "as=xlsx"))
}

#[cfg(test)]
mod tests {
    use super::{cell, parse, wants_xlsx, workbook};

    #[test]
    fn nhan_ca_format_xlsx_lan_as_xlsx() {
        // Giao diện Vue mới gửi thẳng format=xlsx.
        assert!(wants_xlsx(Some("format=xlsx")));
        // Giao diện lõi cũ GIỮ format=csv và gắn thêm as=xlsx (public/js/core/ui.js).
        assert!(wants_xlsx(Some("format=csv&as=xlsx")));
        assert!(wants_xlsx(Some("scope=mine&format=csv&as=xlsx")));
        assert!(wants_xlsx(Some("as=xlsx&month=2026-12")));
    }

    #[test]
    fn khong_nhan_nham() {
        assert!(!wants_xlsx(None));
        assert!(!wants_xlsx(Some("")));
        assert!(!wants_xlsx(Some("format=csv")));
        // Không khớp một phần: tránh bắt nhầm khoá/giá trị khác.
        assert!(!wants_xlsx(Some("as=xlsxx")));
        assert!(!wants_xlsx(Some("format=xlsx2")));
        assert!(!wants_xlsx(Some("has=xlsx")));
        assert!(!wants_xlsx(Some("name=format=xlsx")));
    }

    #[test]
    fn doc_lai_csv_va_tao_bang_tinh() {
        let line = [cell("a,\"b\"".into()), cell("dòng 1\ndòng 2".into()), cell("=1+1".into())].join(",");
        let rows = parse(&format!("\u{feff}A,B,C\r\n{line}"));
        assert_eq!(rows, vec![vec!["A", "B", "C"], vec!["a,\"b\"", "dòng 1\ndòng 2", "'=1+1"]]);
        assert!(workbook(&rows).unwrap().starts_with(b"PK"));
    }

    #[test]
    fn chong_chen_cong_thuc() {
        assert_eq!(cell("=1+1".into()), "'=1+1");
        assert_eq!(cell("-12,5".into()), "\"-12,5\"");
        assert_eq!(cell("a,\"b\"".into()), "\"a,\"\"b\"\"\"");
    }
}
