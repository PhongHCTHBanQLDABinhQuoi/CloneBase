//! docgen — tiện ích SINH/ĐỌC tài liệu nhị phân dùng CHUNG cho mọi phân hệ (WAVE 8.1).
//!
//! Đây là khoảng trống xuyên suốt lớn nhất khi đối chiếu với Base: hầu hết điểm còn phải proxy
//! sang Node là **xuất/nhập Excel**. Gộp về một chỗ để các lane 8.3 (payroll/hrm/gpmb/ipm/tables/
//! assets/citizen/booking/goals…) gọi chung, thay cho mỗi nơi tự xoay xở.
//!
//! - [`xlsx_bytes`] — dựng 1 sheet (hàng tiêu đề in đậm + các dòng) ⇒ bytes .xlsx để trả về client.
//! - [`read_xlsx`] — đọc sheet đầu của file .xlsx ⇒ ma trận chuỗi, phục vụ nhập liệu (preview/commit).
//!
//! Lib: `rust_xlsxwriter` (ghi) + `calamine` (đọc). docx/PDF có nhu cầu hẹp hơn (mẫu in hợp đồng,
//! đóng dấu chữ ký) nên để lane chuyên biệt tự thêm crate phù hợp qua phối hợp với lane Nền.
#![allow(dead_code)] // Người dùng là các lane 8.3; thêm dần theo từng phân hệ.

pub const XLSX_MIME: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/// Trả một tệp để tải về (tên tệp mã hóa theo RFC 5987).
pub fn attachment(mime: &str, name: &str, bytes: Vec<u8>) -> axum::response::Response {
    use axum::http::header;
    use axum::response::IntoResponse;
    let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    (
        [
            (header::CONTENT_TYPE, mime.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}")),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        bytes,
    )
        .into_response()
}

use std::io::Cursor;

/// Dựng một workbook .xlsx 1 sheet: hàng 0 là tiêu đề (in đậm), các hàng sau là dữ liệu.
/// Mọi ô ghi dạng chuỗi (giữ nguyên số 0 ở đầu mã hồ sơ/CMND — tránh Excel tự ép kiểu số).
pub fn xlsx_bytes(
    sheet: &str,
    headers: &[&str],
    rows: &[Vec<String>],
) -> anyhow::Result<Vec<u8>> {
    use rust_xlsxwriter::{Format, Workbook};
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    // Tên sheet có giới hạn ký tự/ký tự cấm của Excel — nếu lỗi thì để tên mặc định.
    let _ = ws.set_name(sheet);
    let bold = Format::new().set_bold();
    for (c, h) in headers.iter().enumerate() {
        ws.write_with_format(0, c as u16, *h, &bold)?;
    }
    for (r, row) in rows.iter().enumerate() {
        for (c, val) in row.iter().enumerate() {
            ws.write_string((r + 1) as u32, c as u16, val)?;
        }
    }
    Ok(wb.save_to_buffer()?)
}

/// Đọc sheet ĐẦU TIÊN của file .xlsx thành ma trận chuỗi (gồm cả hàng tiêu đề).
/// Ô số nguyên không kèm `.0`; ô rỗng ⇒ chuỗi rỗng. Dùng cho luồng nhập Excel (preview/commit).
pub fn read_xlsx(bytes: &[u8]) -> anyhow::Result<Vec<Vec<String>>> {
    use calamine::{Data, Reader, Xlsx};
    let mut wb: Xlsx<_> = calamine::open_workbook_from_rs(Cursor::new(bytes.to_vec()))?;
    let range = wb
        .worksheet_range_at(0)
        .ok_or_else(|| anyhow::anyhow!("file .xlsx không có sheet nào"))??;
    let out = range
        .rows()
        .map(|row| {
            row.iter()
                .map(|cell| match cell {
                    Data::Empty => String::new(),
                    Data::String(s) => s.clone(),
                    Data::Float(f) if f.fract() == 0.0 => (*f as i64).to_string(),
                    Data::Int(i) => i.to_string(),
                    Data::Bool(b) => b.to_string(),
                    other => other.to_string(),
                })
                .collect()
        })
        .collect();
    Ok(out)
}

/// Như [`read_xlsx`] nhưng ô kiểu ngày trả `yyyy-mm-dd` (thay vì số sê-ri của Excel) — cho các luồng nhập có cột ngày.
pub fn read_xlsx_dated(bytes: &[u8]) -> anyhow::Result<Vec<Vec<String>>> {
    use calamine::{Data, Reader, Xlsx};
    let mut wb: Xlsx<_> = calamine::open_workbook_from_rs(Cursor::new(bytes.to_vec()))?;
    let range = wb.worksheet_range_at(0).ok_or_else(|| anyhow::anyhow!("file .xlsx không có sheet nào"))??;
    Ok(range
        .rows()
        .map(|row| {
            row.iter()
                .map(|cell| match cell {
                    Data::Empty => String::new(),
                    Data::String(s) => s.trim().to_string(),
                    Data::Float(f) if f.fract() == 0.0 => (*f as i64).to_string(),
                    Data::Int(i) => i.to_string(),
                    Data::Bool(b) => b.to_string(),
                    Data::DateTime(d) => {
                        let (y, m, day, ..) = d.to_ymd_hms_milli();
                        format!("{y:04}-{m:02}-{day:02}")
                    }
                    other => other.to_string(),
                })
                .collect::<Vec<_>>()
        })
        .filter(|r| r.iter().any(|c| !c.is_empty()))
        .collect())
}

/// Giải base64 (chấp nhận cả dạng `data:...;base64,`) của tệp tải lên.
pub fn decode_b64(raw: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    let raw = raw.split_once(',').map_or(raw, |x| x.1);
    base64::engine::general_purpose::STANDARD.decode(raw.trim()).ok()
}

/// Dựng .docx khổ ngang gồm tiêu đề, vài dòng ghi chú và một bảng (hàng đầu in đậm).
pub fn docx_table(title: &str, notes: &[String], headers: &[String], rows: &[Vec<String>]) -> anyhow::Result<Vec<u8>> {
    use std::io::Write;
    fn esc(s: &str) -> String {
        s.chars().filter(|c| !c.is_control() || matches!(c, '\t' | '\n')).collect::<String>().replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }
    fn para(text: &str, bold: bool, size: u32, center: bool) -> String {
        let b = if bold { "<w:b/>" } else { "" };
        let jc = if center { "<w:pPr><w:jc w:val=\"center\"/></w:pPr>" } else { "" };
        let runs = text.split('\n').map(|l| format!("<w:t xml:space=\"preserve\">{}</w:t>", esc(l))).collect::<Vec<_>>().join("<w:br/>");
        format!("<w:p>{jc}<w:r><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:cs=\"Times New Roman\"/>{b}<w:sz w:val=\"{size}\"/></w:rPr>{runs}</w:r></w:p>")
    }
    let row = |cells: &[String], head: bool| {
        let tr = if head { "<w:trPr><w:tblHeader/></w:trPr>" } else { "" };
        format!("<w:tr>{tr}{}</w:tr>", cells.iter().map(|c| format!("<w:tc><w:tcPr><w:tcW w:w=\"0\" w:type=\"auto\"/></w:tcPr>{}</w:tc>", para(c, head, 18, head))).collect::<String>())
    };
    let border = |n: &str| format!("<w:{n} w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/>");
    let borders: String = ["top", "left", "bottom", "right", "insideH", "insideV"].iter().map(|n| border(n)).collect();
    let mut body = para(title, true, 28, true);
    for n in notes {
        body.push_str(&para(n, false, 22, true));
    }
    body.push_str(&format!("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr>"));
    body.push_str(&row(headers, true));
    for r in rows {
        body.push_str(&row(r, false));
    }
    body.push_str("</w:tbl><w:p/><w:sectPr><w:pgSz w:w=\"16838\" w:h=\"11906\" w:orient=\"landscape\"/><w:pgMar w:top=\"850\" w:right=\"567\" w:bottom=\"850\" w:left=\"1134\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/></w:sectPr>");
    let decl = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
    let files = [
        ("[Content_Types].xml", format!("{decl}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>")),
        ("_rels/.rels", format!("{decl}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>")),
        ("word/document.xml", format!("{decl}<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}</w:body></w:document>")),
    ];
    let mut zw = zip::ZipWriter::new(Cursor::new(Vec::<u8>::new()));
    let opts: zip::write::FileOptions<'_, ()> = zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in files {
        zw.start_file(name, opts)?;
        zw.write_all(data.as_bytes())?;
    }
    Ok(zw.finish()?.into_inner())
}

pub const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
