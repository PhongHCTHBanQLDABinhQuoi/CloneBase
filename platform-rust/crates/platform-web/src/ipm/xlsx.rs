//! Ghi .xlsx tối thiểu (ZIP không nén, không thêm thư viện) cho báo cáo dự án đầu tư.

use axum::http::header;
use axum::response::{IntoResponse, Response};
use serde_json::Value;

pub(super) struct Sheet {
    pub name: String,
    /// Dòng 0 là tiêu đề.
    pub rows: Vec<Vec<Value>>,
}

fn crc32(d: &[u8]) -> u32 {
    let mut c = !0u32;
    for &b in d {
        c ^= u32::from(b);
        for _ in 0..8 {
            c = (c >> 1) ^ (0xEDB8_8320 & 0u32.wrapping_sub(c & 1));
        }
    }
    !c
}
fn zip_store(files: &[(String, String)]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();
    for (name, body) in files {
        let (crc, len, off) = (crc32(body.as_bytes()), body.len() as u32, out.len() as u32);
        let mut head = Vec::new();
        for v in [20u16, 0x0800, 0, 0, 0x21] {
            head.extend_from_slice(&v.to_le_bytes());
        }
        for v in [crc, len, len] {
            head.extend_from_slice(&v.to_le_bytes());
        }
        head.extend_from_slice(&(name.len() as u16).to_le_bytes());
        head.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&head);
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(body.as_bytes());
        central.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        central.extend_from_slice(&20u16.to_le_bytes());
        central.extend_from_slice(&head);
        central.extend_from_slice(&[0u8; 10]);
        central.extend_from_slice(&off.to_le_bytes());
        central.extend_from_slice(name.as_bytes());
    }
    let (coff, clen, n) = (out.len() as u32, central.len() as u32, files.len() as u16);
    out.extend(central);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&[0u8; 4]);
    out.extend_from_slice(&n.to_le_bytes());
    out.extend_from_slice(&n.to_le_bytes());
    out.extend_from_slice(&clen.to_le_bytes());
    out.extend_from_slice(&coff.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}
fn esc(s: &str) -> String {
    s.chars().filter(|c| *c >= ' ' || matches!(c, '\t' | '\n' | '\r')).collect::<String>()
        .replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
fn col_name(mut i: usize) -> String {
    let mut s = Vec::new();
    loop {
        s.push(b'A' + (i % 26) as u8);
        if i < 26 {
            break;
        }
        i = i / 26 - 1;
    }
    s.reverse();
    String::from_utf8(s).unwrap_or_default()
}
fn build(sheets: &[Sheet]) -> Vec<u8> {
    const NS: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let head = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
    let mut files = vec![];
    let (mut wb, mut rels, mut ct) = (String::new(), String::new(), String::new());
    for (i, sh) in sheets.iter().enumerate() {
        let n = i + 1;
        let name: String = sh.name.chars().filter(|c| !"[]:*?/\\".contains(*c)).take(31).collect();
        wb.push_str(&format!("<sheet name=\"{}\" sheetId=\"{n}\" r:id=\"rId{n}\"/>", esc(&name)));
        rels.push_str(&format!("<Relationship Id=\"rId{n}\" Type=\"{REL}/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"));
        ct.push_str(&format!("<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"));
        let mut x = format!("{head}<worksheet xmlns=\"{NS}\"><sheetData>");
        for (r, row) in sh.rows.iter().enumerate() {
            x.push_str(&format!("<row r=\"{}\">", r + 1));
            for (c, v) in row.iter().enumerate() {
                let at = format!("{}{}", col_name(c), r + 1);
                match v {
                    Value::Null => {}
                    Value::Number(num) => x.push_str(&format!("<c r=\"{at}\"><v>{num}</v></c>")),
                    other => {
                        let t = other.as_str().map(str::to_string).unwrap_or_else(|| other.to_string());
                        if !t.is_empty() {
                            x.push_str(&format!("<c r=\"{at}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>", esc(&t)));
                        }
                    }
                }
            }
            x.push_str("</row>");
        }
        x.push_str("</sheetData></worksheet>");
        files.push((format!("xl/worksheets/sheet{n}.xml"), x));
    }
    files.push(("[Content_Types].xml".into(), format!("{head}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>{ct}</Types>")));
    files.push(("_rels/.rels".into(), format!("{head}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{REL}/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")));
    files.push(("xl/workbook.xml".into(), format!("{head}<workbook xmlns=\"{NS}\" xmlns:r=\"{REL}\"><sheets>{wb}</sheets></workbook>")));
    files.push(("xl/_rels/workbook.xml.rels".into(), format!("{head}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{rels}</Relationships>")));
    zip_store(&files)
}
pub(super) fn download(name: &str, sheets: &[Sheet]) -> Response {
    let enc: String = name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    ([
        (header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".to_string()),
        (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}")),
    ], build(sheets)).into_response()
}
