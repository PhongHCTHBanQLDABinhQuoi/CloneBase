//! Đọc/ghi .xlsx tối thiểu (không thêm thư viện): ghi ZIP không nén; đọc được cả mục nén deflate,
//! có trần kích thước/số ô chống tệp bom.

use axum::http::header;
use axum::response::{IntoResponse, Response};
use serde_json::Value;

pub struct Sheet {
    pub name: String,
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
    s.chars()
        .filter(|c| *c >= ' ' || matches!(c, '\t' | '\n' | '\r'))
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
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

pub fn build(sheets: &[Sheet]) -> Vec<u8> {
    const NS: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let head = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
    let mut files = vec![];
    let (mut wb, mut rels, mut ct) = (String::new(), String::new(), String::new());
    for (i, s) in sheets.iter().enumerate() {
        let n = i + 1;
        let name: String = s.name.chars().filter(|c| !"[]:*?/\\".contains(*c)).take(31).collect();
        wb.push_str(&format!("<sheet name=\"{}\" sheetId=\"{n}\" r:id=\"rId{n}\"/>", esc(&name)));
        rels.push_str(&format!("<Relationship Id=\"rId{n}\" Type=\"{REL}/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"));
        ct.push_str(&format!("<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"));
        let mut x = format!("{head}<worksheet xmlns=\"{NS}\"><sheetData>");
        for (r, row) in s.rows.iter().enumerate() {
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

fn attachment(name: &str, ctype: &str, body: Vec<u8>) -> Response {
    let enc: String = name
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    ([(header::CONTENT_TYPE, ctype.to_string()), (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{enc}"))], body).into_response()
}
pub fn download(name: &str, sheets: &[Sheet]) -> Response {
    attachment(name, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", build(sheets))
}
/// Xuất bảng (dòng 0 là tiêu đề): .xlsx hoặc CSV (BOM) có chống chèn công thức.
pub fn table(name: &str, rows: Vec<Vec<Value>>, as_xlsx: bool) -> Response {
    if as_xlsx {
        return download(&format!("{name}.xlsx"), &[Sheet { name: name.to_string(), rows }]);
    }
    let cell = |v: &Value| {
        let mut s = match v {
            Value::Null => String::new(),
            Value::String(s) => s.clone(),
            other => other.to_string(),
        };
        if s.starts_with(['=', '+', '-', '@', '\t', '\r']) && s.replace(',', ".").parse::<f64>().is_err() {
            s.insert(0, '\'');
        }
        if s.contains(['"', ',', '\n', '\r', ';']) {
            s = format!("\"{}\"", s.replace('"', "\"\""));
        }
        s
    };
    let text = rows.iter().map(|r| r.iter().map(cell).collect::<Vec<_>>().join(",")).collect::<Vec<_>>().join("\r\n");
    attachment(&format!("{name}.csv"), "text/csv; charset=utf-8", format!("\u{feff}{text}").into_bytes())
}

// ── ĐỌC ─────────────────────────────────────────────────────────────────────
const MAX_ENTRY: usize = 30 * 1024 * 1024;

struct Bits<'a> {
    d: &'a [u8],
    pos: usize,
}
impl Bits<'_> {
    fn get(&mut self, n: u32) -> Option<u32> {
        let mut v = 0;
        for i in 0..n {
            let byte = *self.d.get(self.pos >> 3)?;
            v |= u32::from((byte >> (self.pos & 7)) & 1) << i;
            self.pos += 1;
        }
        Some(v)
    }
}
struct Huff {
    count: [u16; 16],
    symbol: Vec<u16>,
}
impl Huff {
    fn new(lengths: &[u8]) -> Huff {
        let mut count = [0u16; 16];
        for &l in lengths {
            count[usize::from(l & 15)] += 1;
        }
        count[0] = 0;
        let mut offs = [0u16; 16];
        for i in 1..15 {
            offs[i + 1] = offs[i].wrapping_add(count[i]);
        }
        let mut symbol = vec![0u16; lengths.len()];
        for (s, &l) in lengths.iter().enumerate() {
            if l != 0 {
                if let Some(slot) = symbol.get_mut(usize::from(offs[usize::from(l & 15)])) {
                    *slot = s as u16;
                }
                offs[usize::from(l & 15)] += 1;
            }
        }
        Huff { count, symbol }
    }
    fn decode(&self, b: &mut Bits) -> Option<u16> {
        let (mut code, mut first, mut index) = (0u32, 0u32, 0u32);
        for len in 1..16 {
            code |= b.get(1)?;
            let count = u32::from(self.count[len]);
            if code >= first && code - first < count {
                return self.symbol.get((index + code - first) as usize).copied();
            }
            index += count;
            first = (first + count) << 1;
            code <<= 1;
        }
        None
    }
}
/// Giải nén DEFLATE thô (RFC 1951).
pub(crate) fn inflate(data: &[u8]) -> Option<Vec<u8>> {
    const LEN_BASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    const LEN_EXTRA: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const DIST_BASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    const DIST_EXTRA: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    let mut b = Bits { d: data, pos: 0 };
    let mut out: Vec<u8> = Vec::new();
    loop {
        let last = b.get(1)?;
        match b.get(2)? {
            0 => {
                b.pos = (b.pos + 7) & !7;
                let len = b.get(16)? as usize;
                b.get(16)?;
                let at = b.pos >> 3;
                out.extend_from_slice(data.get(at..at + len)?);
                b.pos += len * 8;
            }
            t @ (1 | 2) => {
                let (lit, dist) = if t == 1 {
                    let mut l = [8u8; 288];
                    l[144..256].fill(9);
                    l[256..280].fill(7);
                    (Huff::new(&l), Huff::new(&[5u8; 30]))
                } else {
                    let (nl, nd, nc) = (b.get(5)? as usize + 257, b.get(5)? as usize + 1, b.get(4)? as usize + 4);
                    let order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
                    let mut cl = [0u8; 19];
                    for &i in order.iter().take(nc) {
                        cl[i] = b.get(3)? as u8;
                    }
                    let ch = Huff::new(&cl);
                    let mut lens: Vec<u8> = Vec::with_capacity(nl + nd);
                    while lens.len() < nl + nd {
                        let s = ch.decode(&mut b)?;
                        let (v, n) = match s {
                            0..=15 => (s as u8, 1),
                            16 => (*lens.last()?, 3 + b.get(2)?),
                            17 => (0, 3 + b.get(3)?),
                            _ => (0, 11 + b.get(7)?),
                        };
                        lens.extend(std::iter::repeat_n(v, n as usize));
                    }
                    if lens.len() != nl + nd {
                        return None;
                    }
                    (Huff::new(&lens[..nl]), Huff::new(&lens[nl..]))
                };
                loop {
                    let s = usize::from(lit.decode(&mut b)?);
                    if s < 256 {
                        out.push(s as u8);
                    } else if s == 256 {
                        break;
                    } else {
                        let i = s - 257;
                        let len = usize::from(*LEN_BASE.get(i)?) + b.get(u32::from(LEN_EXTRA[i]))? as usize;
                        let d = usize::from(dist.decode(&mut b)?);
                        let back = usize::from(*DIST_BASE.get(d)?) + b.get(u32::from(DIST_EXTRA[d]))? as usize;
                        let start = out.len().checked_sub(back)?;
                        for k in 0..len {
                            out.push(out[start + k]);
                        }
                    }
                    if out.len() > MAX_ENTRY {
                        return None;
                    }
                }
            }
            _ => return None,
        }
        if out.len() > MAX_ENTRY {
            return None;
        }
        if last == 1 {
            return Some(out);
        }
    }
}
fn unzip(d: &[u8]) -> Option<std::collections::HashMap<String, String>> {
    let u16_at = |i: usize| d.get(i..i + 2).map(|b| usize::from(u16::from_le_bytes([b[0], b[1]])));
    let u32_at = |i: usize| d.get(i..i + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let eocd = (0..d.len().saturating_sub(21)).rev().find(|&i| d[i..i + 4] == [0x50, 0x4b, 5, 6])?;
    let (n, mut p) = (u16_at(eocd + 10)?, u32_at(eocd + 16)?);
    let mut out = std::collections::HashMap::new();
    let mut total = 0;
    for _ in 0..n.min(200) {
        let (method, clen, nlen, xlen, mlen, local) =
            (u16_at(p + 10)?, u32_at(p + 20)?, u16_at(p + 28)?, u16_at(p + 30)?, u16_at(p + 32)?, u32_at(p + 42)?);
        let name = String::from_utf8_lossy(d.get(p + 46..p + 46 + nlen)?).to_string();
        p += 46 + nlen + xlen + mlen;
        if !name.ends_with(".xml") {
            continue;
        }
        let start = local + 30 + u16_at(local + 26)? + u16_at(local + 28)?;
        let raw = d.get(start..start.checked_add(clen)?)?;
        let body = match method {
            0 => raw.to_vec(),
            8 => inflate(raw)?,
            _ => return None,
        };
        total += body.len();
        if total > 2 * MAX_ENTRY {
            return None;
        }
        out.insert(name, String::from_utf8_lossy(&body).to_string());
    }
    Some(out)
}
fn unesc(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let Some(j) = rest.find(';') else { break };
        let ent = &rest[1..j];
        let ch = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ => ent
                .strip_prefix("#x")
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| ent.strip_prefix('#').and_then(|n| n.parse().ok()))
                .and_then(char::from_u32),
        };
        match ch {
            Some(c) => out.push(c),
            None => out.push_str(&rest[..=j]),
        }
        rest = &rest[j + 1..];
    }
    out.push_str(rest);
    out
}
/// Các phần tử `<tag ...>thân</tag>`: (thuộc tính, thân).
fn elements<'a>(xml: &'a str, tag: &str) -> Vec<(&'a str, &'a str)> {
    let (open, close) = (format!("<{tag}"), format!("</{tag}>"));
    let mut out = vec![];
    let mut rest = xml;
    while let Some(i) = rest.find(&open) {
        rest = &rest[i + open.len()..];
        if !rest.starts_with([' ', '>', '/']) {
            continue;
        }
        let Some(j) = rest.find('>') else { break };
        let attrs = &rest[..j];
        rest = &rest[j + 1..];
        if let Some(a) = attrs.strip_suffix('/') {
            out.push((a, ""));
            continue;
        }
        let Some(k) = rest.find(&close) else { break };
        out.push((attrs, &rest[..k]));
        rest = &rest[k + close.len()..];
    }
    out
}
fn attr<'a>(attrs: &'a str, name: &str) -> Option<&'a str> {
    let key = format!(" {name}=\"");
    let s = &attrs[attrs.find(&key)? + key.len()..];
    s.get(..s.find('"')?)
}
fn texts(body: &str) -> String {
    elements(body, "t").iter().map(|(_, t)| unesc(t)).collect()
}
/// Đọc mọi trang tính thành ma trận chuỗi (tối đa 5.000 dòng, 200 cột, 200.000 ô).
pub fn read(data: &[u8]) -> Option<Vec<Vec<Vec<String>>>> {
    let files = unzip(data)?;
    let shared: Vec<String> = files.get("xl/sharedStrings.xml").map(|x| elements(x, "si").iter().map(|(_, b)| texts(b)).collect()).unwrap_or_default();
    let mut names: Vec<&String> = files.keys().filter(|k| k.starts_with("xl/worksheets/")).collect();
    names.sort_by_key(|k| (k.len(), (*k).clone()));
    let mut sheets = vec![];
    let mut cells = 0usize;
    for name in names {
        let mut rows: Vec<Vec<String>> = vec![];
        for (ra, row) in elements(&files[name], "row") {
            let at = attr(ra, "r").and_then(|r| r.parse::<usize>().ok()).unwrap_or(rows.len() + 1);
            while rows.len() + 1 < at.min(5000) {
                rows.push(vec![]);
            }
            let mut line: Vec<String> = vec![];
            for (ca, c) in elements(row, "c") {
                let col = attr(ca, "r")
                    .map(|r| r.bytes().take_while(u8::is_ascii_uppercase).fold(0usize, |a, b| a.saturating_mul(26).saturating_add(usize::from(b - b'A') + 1)))
                    .filter(|n| *n > 0)
                    .map_or(line.len(), |n| n - 1);
                if col >= 200 {
                    continue;
                }
                let v = elements(c, "v").first().map(|(_, v)| unesc(v)).unwrap_or_default();
                let v = match attr(ca, "t") {
                    Some("s") => v.parse::<usize>().ok().and_then(|i| shared.get(i).cloned()).unwrap_or_default(),
                    Some("inlineStr") => texts(c),
                    _ => v,
                };
                if line.len() <= col {
                    line.resize(col + 1, String::new());
                }
                line[col] = v;
            }
            cells += line.len();
            if cells > 200_000 || rows.len() >= 5000 {
                return None;
            }
            rows.push(line);
        }
        sheets.push(rows);
    }
    Some(sheets)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn round_trip() {
        let s = Sheet { name: "A".into(), rows: vec![vec![json!("Tên <&>"), Value::Null, json!(5)]] };
        let got = read(&build(&[s])).unwrap();
        assert_eq!(got[0][0], vec!["Tên <&>".to_string(), String::new(), "5".to_string()]);
    }
}
