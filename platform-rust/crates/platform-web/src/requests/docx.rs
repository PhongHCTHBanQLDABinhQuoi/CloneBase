//! Mẫu in Word (.docx): đọc/ghi ZIP, điền biến `{{…}}`, lặp dòng bảng `{{#ds}}`, chèn ảnh mã QR,
//! dựng tệp mẫu gợi ý. Port từ `server/lib/docx-template.js` + `requests/printkit.js`.
//! Đọc ZIP dùng `inflate` sẵn có của phân hệ tasks; ghi ZIP kiểu "store" (không nén).

use crate::tasks::inflate;
use serde_json::{json, Map, Value};

type Files = Vec<(String, Vec<u8>)>;
const MAX_TOTAL: usize = 40 * 1024 * 1024;

fn crc32(d: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &b in d {
        c ^= u32::from(b);
        for _ in 0..8 {
            c = (c >> 1) ^ (0xEDB8_8320 & (0u32.wrapping_sub(c & 1)));
        }
    }
    !c
}

pub(super) fn read_zip(d: &[u8]) -> Option<Files> {
    let u16_at = |i: usize| d.get(i..i + 2).map(|b| usize::from(u16::from_le_bytes([b[0], b[1]])));
    let u32_at = |i: usize| d.get(i..i + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    let eocd = (0..d.len().saturating_sub(21)).rev().find(|&i| d[i..i + 4] == [0x50, 0x4b, 5, 6])?;
    let (n, mut p) = (u16_at(eocd + 10)?, u32_at(eocd + 16)?);
    let mut out = Files::new();
    let mut total = 0;
    for _ in 0..n.min(500) {
        if u32_at(p)? != 0x0201_4b50 || u16_at(p + 8)? & 1 != 0 {
            return None;
        }
        let (method, clen, nlen, xlen, mlen, local) =
            (u16_at(p + 10)?, u32_at(p + 20)?, u16_at(p + 28)?, u16_at(p + 30)?, u16_at(p + 32)?, u32_at(p + 42)?);
        let name = String::from_utf8_lossy(d.get(p + 46..p + 46 + nlen)?).to_string();
        p += 46 + nlen + xlen + mlen;
        if name.ends_with('/') {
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
        if total > MAX_TOTAL {
            return None;
        }
        out.push((name, body));
    }
    Some(out)
}

pub(super) fn write_zip(files: &Files) -> Vec<u8> {
    let (mut out, mut central) = (Vec::new(), Vec::new());
    for (name, data) in files {
        let offset = out.len() as u32;
        let (crc, len, n) = (crc32(data), data.len() as u32, name.len() as u16);
        // Phần chung của header cục bộ và header trung tâm: version, cờ UTF-8, store, giờ, ngày, crc, cỡ, tên.
        let mut common = Vec::new();
        for v in [20u16, 0x0800, 0, 0, 0x21] {
            common.extend(v.to_le_bytes());
        }
        for v in [crc, len, len] {
            common.extend(v.to_le_bytes());
        }
        common.extend(n.to_le_bytes());
        common.extend(0u16.to_le_bytes());
        out.extend(0x0403_4b50u32.to_le_bytes());
        out.extend(&common);
        out.extend(name.as_bytes());
        out.extend(data);
        central.extend(0x0201_4b50u32.to_le_bytes());
        central.extend(20u16.to_le_bytes());
        central.extend(&common);
        central.extend([0u8; 10]); // comment, disk, thuộc tính
        central.extend(offset.to_le_bytes());
        central.extend(name.as_bytes());
    }
    let (at, size, count) = (out.len() as u32, central.len() as u32, files.len() as u16);
    out.extend(central);
    out.extend(0x0605_4b50u32.to_le_bytes());
    for v in [0u16, 0, count, count] {
        out.extend(v.to_le_bytes());
    }
    out.extend(size.to_le_bytes());
    out.extend(at.to_le_bytes());
    out.extend(0u16.to_le_bytes());
    out
}

pub(super) fn xml_esc(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            c if (c as u32) < 32 && !matches!(c, '\t' | '\n' | '\r') => {}
            c => out.push(c),
        }
    }
    out
}
fn un_esc(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

enum Part {
    Raw(String),
    Text { open: String, text: String },
}

/// Tách XML thành đoạn thô và các `<w:t …>nội dung</w:t>`.
fn split_t(xml: &str) -> Vec<Part> {
    let mut parts = Vec::new();
    let (mut last, mut from) = (0, 0);
    while let Some(i) = xml[from..].find("<w:t").map(|i| i + from) {
        from = i + 4;
        if !matches!(xml.as_bytes().get(i + 4), Some(b'>' | b' ' | b'\t' | b'\r' | b'\n')) {
            continue;
        }
        let Some(gt) = xml[i..].find('>').map(|g| g + i) else { break };
        if xml.as_bytes()[gt - 1] == b'/' {
            continue;
        }
        let Some(end) = xml[gt..].find("</w:t>").map(|e| e + gt) else { break };
        parts.push(Part::Raw(xml[last..i].to_string()));
        parts.push(Part::Text { open: xml[i..=gt].to_string(), text: un_esc(&xml[gt + 1..end]) });
        last = end + 6;
        from = last;
    }
    parts.push(Part::Raw(xml[last..].to_string()));
    parts
}
fn preserve(open: &str) -> String {
    if open.contains("xml:space") {
        open.to_string()
    } else {
        open.replacen("<w:t", "<w:t xml:space=\"preserve\"", 1)
    }
}
/// Mọi `{{` trong chuỗi đã có `}}` đóng (và không kết thúc bằng `{` lẻ).
fn is_closed(s: &str) -> bool {
    let b = s.as_bytes();
    let (mut depth, mut i) = (0i32, 0);
    while i + 1 < b.len() {
        if &b[i..i + 2] == b"{{" {
            depth += 1;
            i += 1;
        } else if &b[i..i + 2] == b"}}" && depth > 0 {
            depth -= 1;
            i += 1;
        }
        i += 1;
    }
    depth == 0 && !s.ends_with('{')
}
/// Ghép các `<w:t>` để mỗi `{{…}}` nằm trọn trong một đoạn.
fn merge_split(xml: &str) -> String {
    let mut parts = split_t(xml);
    let mut holder: Option<usize> = None;
    for i in 0..parts.len() {
        let Part::Text { text, .. } = &mut parts[i] else { continue };
        if let Some(h) = holder {
            let add = std::mem::take(text);
            if let Part::Text { text: ht, .. } = &mut parts[h] {
                ht.push_str(&add);
                if is_closed(ht) {
                    holder = None;
                }
            }
        } else if !is_closed(text) {
            holder = Some(i);
        }
    }
    parts
        .into_iter()
        .map(|p| match p {
            Part::Raw(s) => s,
            Part::Text { open, text } => format!("{}{}</w:t>", preserve(&open), xml_esc(&text)),
        })
        .collect()
}

/// Các thẻ `{{…}}` trong chuỗi: (bắt đầu, kết thúc, ký hiệu '#' '/' hoặc ' ', tên).
fn tags(s: &str) -> Vec<(usize, usize, char, String)> {
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = s[from..].find("{{").map(|i| i + from) {
        let Some(j) = s[i + 2..].find("}}").map(|j| j + i + 2) else { break };
        let inner = &s[i + 2..j];
        if let Some(k) = inner.rfind(['{', '}']) {
            from = i + 2 + k; // có ngoặc lạc bên trong → thử lại từ sau nó
            if inner.as_bytes()[k] == b'}' {
                from += 1;
            }
            continue;
        }
        let t = inner.trim();
        let sigil = t.chars().next().filter(|c| matches!(c, '#' | '/')).unwrap_or(' ');
        let name = t.trim_start_matches(['#', '/']).trim().to_string();
        out.push((i, j + 2, sigil, name));
        from = j + 2;
    }
    out
}

fn lookup<'a>(scopes: &[&'a Map<String, Value>], key: &str) -> Option<&'a Value> {
    scopes.iter().find_map(|sc| {
        let mut parts = key.split('.');
        let mut v = sc.get(parts.next()?)?;
        for k in parts {
            v = v.get(k)?;
        }
        Some(v)
    })
}
fn fmt_value(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::Bool(b)) => if *b { "Có".into() } else { "Không".into() },
        Some(Value::String(s)) => s.clone(),
        Some(x) => x.to_string(),
    }
}
fn replace_vars(xml: &str, scopes: &[&Map<String, Value>]) -> String {
    split_t(xml)
        .into_iter()
        .map(|p| match p {
            Part::Raw(s) => s,
            Part::Text { open, text } => {
                if !text.contains("{{") {
                    return format!("{open}{}</w:t>", xml_esc(&text));
                }
                let mut done = String::new();
                let mut last = 0;
                for (a, b, sigil, name) in tags(&text) {
                    done.push_str(&text[last..a]);
                    if sigil == ' ' {
                        done.push_str(&fmt_value(lookup(scopes, &name)));
                    }
                    last = b;
                }
                done.push_str(&text[last..]);
                let o = preserve(&open);
                done.replace("\r\n", "\n").split('\n').map(|l| format!("{o}{}</w:t>", xml_esc(l))).collect::<Vec<_>>().join("<w:br/>")
            }
        })
        .collect()
}
/// Lặp dòng bảng chứa `{{#ds}}…{{/ds}}`.
fn expand_rows(xml: &str, data: &Map<String, Value>) -> String {
    let mut out = String::new();
    let (mut last, mut from) = (0, 0);
    while let Some(i) = xml[from..].find("<w:tr").map(|i| i + from) {
        from = i + 5;
        if !matches!(xml.as_bytes().get(i + 5), Some(b'>' | b' ')) {
            continue;
        }
        let Some(end) = xml[i..].find("</w:tr>").map(|e| e + i + 7) else { break };
        let row = &xml[i..end];
        from = end;
        let Some((.., name)) = tags(row).into_iter().find(|t| t.2 == '#') else { continue };
        out.push_str(&xml[last..i]);
        last = end;
        let list = lookup(&[data], &name).and_then(Value::as_array).cloned().unwrap_or_default();
        for (n, item) in list.iter().enumerate() {
            let mut scope = Map::new();
            scope.insert("stt".into(), json!(n + 1));
            match item.as_object() {
                Some(o) => scope.extend(o.clone()),
                None => {
                    scope.insert("value".into(), item.clone());
                }
            }
            out.push_str(&replace_vars(row, &[&scope, data]));
        }
    }
    out.push_str(&xml[last..]);
    out
}

fn is_part(name: &str) -> bool {
    let Some(n) = name.strip_prefix("word/").and_then(|n| n.strip_suffix(".xml")) else { return false };
    let numbered = |p: &str| n.strip_prefix(p).is_some_and(|r| r.chars().all(|c| c.is_ascii_digit()));
    n == "document" || n == "footnotes" || n == "endnotes" || numbered("header") || numbered("footer")
}

const BAD_DOCX: &str = "Tệp không phải tài liệu Word (.docx) hợp lệ";

fn open(buf: &[u8]) -> Result<Files, &'static str> {
    read_zip(buf).filter(|f| f.iter().any(|(n, _)| n == "word/document.xml")).ok_or(BAD_DOCX)
}

/// Danh sách biến trong mẫu (vòng lặp có tiền tố `#`).
pub(crate) fn placeholders(buf: &[u8]) -> Result<Vec<String>, &'static str> {
    let mut keys: Vec<String> = Vec::new();
    for (name, data) in open(buf)? {
        if !is_part(&name) {
            continue;
        }
        let text: Vec<String> = split_t(&merge_split(&String::from_utf8_lossy(&data)))
            .into_iter()
            .filter_map(|p| match p {
                Part::Text { text, .. } => Some(text),
                Part::Raw(_) => None,
            })
            .collect();
        for (.., sigil, name) in tags(&text.join("\n")) {
            if sigil == '/' {
                continue;
            }
            let k = if sigil == '#' { format!("#{name}") } else { name };
            if !keys.contains(&k) {
                keys.push(k);
            }
        }
    }
    Ok(keys)
}

fn render(files: &Files, data: &Map<String, Value>) -> Files {
    let mut out: Files = files
        .iter()
        .map(|(n, d)| {
            if is_part(n) {
                let xml = expand_rows(&merge_split(&String::from_utf8_lossy(d)), data);
                (n.clone(), replace_vars(&xml, &[data]).into_bytes())
            } else {
                (n.clone(), d.clone())
            }
        })
        .collect();
    out.sort_by_key(|(n, _)| n != "[Content_Types].xml");
    out
}

// ── mã QR ────────────────────────────────────────────────────────────────────
const QR_MARK: &str = "QRCODEMARK7F3A";

/// Ảnh PNG xám 8 bit của mã QR (luồng zlib dạng "stored").
/// Dùng chung: phân hệ Văn bản (`docs::docx`) chèn QR vào bản in bằng đúng ảnh này.
pub(crate) fn qr_png(text: &str) -> Option<Vec<u8>> {
    let code = qrcode::QrCode::new(text.as_bytes()).ok()?;
    let w = code.width();
    let colors = code.to_colors();
    let (scale, margin) = (8usize, 1usize);
    let side = (w + 2 * margin) * scale;
    let mut raw = Vec::with_capacity(side * (side + 1));
    for y in 0..side {
        raw.push(0);
        for x in 0..side {
            let (mx, my) = ((x / scale).wrapping_sub(margin), (y / scale).wrapping_sub(margin));
            let dark = mx < w && my < w && colors[my * w + mx] == qrcode::Color::Dark;
            raw.push(if dark { 0 } else { 255 });
        }
    }
    let mut z = vec![0x78, 0x01];
    let n = raw.chunks(0xFFFF).count();
    for (i, c) in raw.chunks(0xFFFF).enumerate() {
        z.push(u8::from(i + 1 == n));
        z.extend((c.len() as u16).to_le_bytes());
        z.extend((!(c.len() as u16)).to_le_bytes());
        z.extend(c);
    }
    let (mut a, mut b) = (1u32, 0u32);
    for &x in &raw {
        a = (a + u32::from(x)) % 65521;
        b = (b + a) % 65521;
    }
    z.extend(((b << 16) | a).to_be_bytes());
    let mut png = vec![0x89, b'P', b'N', b'G', 13, 10, 26, 10];
    let mut chunk = |kind: &[u8; 4], data: &[u8]| {
        png.extend((data.len() as u32).to_be_bytes());
        let mut body = kind.to_vec();
        body.extend(data);
        png.extend(&body);
        png.extend(crc32(&body).to_be_bytes());
    };
    let mut ihdr = Vec::new();
    ihdr.extend((side as u32).to_be_bytes());
    ihdr.extend((side as u32).to_be_bytes());
    ihdr.extend([8, 0, 0, 0, 0]);
    chunk(b"IHDR", &ihdr);
    chunk(b"IDAT", &z);
    chunk(b"IEND", &[]);
    Some(png)
}

pub(crate) fn drawing(rid: &str, id: usize) -> String {
    let emu = 936_000; // 2,6 cm
    format!(
        "<w:drawing><wp:inline xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">\
         <wp:extent cx=\"{emu}\" cy=\"{emu}\"/><wp:docPr id=\"{id}\" name=\"Ma QR {id}\"/>\
         <a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">\
         <pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"0\" name=\"ma-qr.png\"/><pic:cNvPicPr/></pic:nvPicPr>\
         <pic:blipFill><a:blip xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>\
         <pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{emu}\" cy=\"{emu}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>\
         </a:graphicData></a:graphic></wp:inline></w:drawing>"
    )
}

/// Thay dấu `QR_MARK` trong các `<w:t>` bằng ảnh QR.
fn insert_qr(files: &mut Files, png: Vec<u8>) {
    let rid = "rIdMaQr7f3a";
    let mut used = Vec::new();
    let mut id = 7301;
    for (name, data) in files.iter_mut() {
        let text = String::from_utf8_lossy(data).to_string();
        if !is_part(name) || !text.contains(QR_MARK) {
            continue;
        }
        let xml: String = split_t(&text)
            .into_iter()
            .map(|p| match p {
                Part::Raw(s) => s,
                Part::Text { open, text } => {
                    let o = preserve(&open);
                    let segs: Vec<String> = text.split(QR_MARK).map(|s| format!("{o}{}</w:t>", xml_esc(s))).collect();
                    let mut out = segs[0].clone();
                    for s in &segs[1..] {
                        out.push_str(&format!("</w:r><w:r>{}</w:r><w:r>{s}", drawing(rid, id)));
                        id += 1;
                    }
                    out
                }
            })
            .collect();
        *data = xml.into_bytes();
        used.push(name.clone());
    }
    if used.is_empty() {
        return;
    }
    files.push(("word/media/ma-qr-7f3a.png".into(), png));
    let rel = format!("<Relationship Id=\"{rid}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/ma-qr-7f3a.png\"/></Relationships>");
    for name in used {
        let rel_name = format!("{}.rels", name.replacen("word/", "word/_rels/", 1));
        let empty = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"></Relationships>";
        let at = files.iter().position(|(n, _)| *n == rel_name).unwrap_or_else(|| {
            files.push((rel_name.clone(), empty.as_bytes().to_vec()));
            files.len() - 1
        });
        let mut xml = String::from_utf8_lossy(&files[at].1).to_string();
        if !xml.contains(&format!("Id=\"{rid}\"")) {
            xml = match xml.contains("</Relationships>") {
                true => xml.replace("</Relationships>", &rel),
                // Gốc tự đóng `<Relationships …/>`.
                false => xml.trim_end().strip_suffix("/>").map_or(xml.clone(), |h| format!("{h}>{rel}")),
            };
            files[at].1 = xml.into_bytes();
        }
    }
    if let Some((_, ct)) = files.iter_mut().find(|(n, _)| n == "[Content_Types].xml") {
        let xml = String::from_utf8_lossy(ct).to_string();
        if !xml.to_lowercase().contains("extension=\"png\"") {
            *ct = xml.replace("</Types>", "<Default Extension=\"png\" ContentType=\"image/png\"/></Types>").into_bytes();
        }
    }
}

/// Điền mẫu, chèn QR (không tạo được ảnh → in mã tra cứu).
pub(crate) fn render_with_qr(tpl: &[u8], data: &Map<String, Value>, qr_text: &str, lookup_text: &str) -> Result<Vec<u8>, &'static str> {
    let files = open(tpl)?;
    let want = !qr_text.is_empty() && placeholders(tpl)?.iter().any(|k| k == "ma_qr");
    let png = if want { qr_png(qr_text) } else { None };
    let mut d = data.clone();
    d.insert("ma_qr".into(), json!(if png.is_some() { QR_MARK } else { lookup_text }));
    let mut out = render(&files, &d);
    if let Some(png) = png {
        insert_qr(&mut out, png);
    }
    Ok(write_zip(&out))
}

// ── tệp mẫu gợi ý ────────────────────────────────────────────────────────────
fn para(text: &str, bold: bool, center: bool, size: u32, italic: bool) -> String {
    format!(
        "<w:p><w:pPr>{}<w:spacing w:after=\"80\"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:cs=\"Times New Roman\"/>{}{}<w:sz w:val=\"{size}\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
        if center { "<w:jc w:val=\"center\"/>" } else { "" },
        if bold { "<w:b/>" } else { "" },
        if italic { "<w:i/>" } else { "" },
        xml_esc(text)
    )
}
const BORDER: &str = "<w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/><w:left w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/><w:right w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/><w:insideV w:val=\"single\" w:sz=\"4\" w:color=\"000000\"/></w:tblBorders>";
/// `rows`: mỗi ô là (chữ, đậm).
fn table(rows: &[Vec<(String, bool)>], widths: &[u32], border: bool) -> String {
    let grid: String = widths.iter().map(|w| format!("<w:gridCol w:w=\"{w}\"/>")).collect();
    let body: String = rows
        .iter()
        .map(|r| {
            let cells: String = r.iter().zip(widths).map(|((t, b), w)| format!("<w:tc><w:tcPr><w:tcW w:w=\"{w}\" w:type=\"dxa\"/></w:tcPr>{}</w:tc>", para(t, *b, false, 24, false))).collect();
            format!("<w:tr>{cells}</w:tr>")
        })
        .collect();
    format!("<w:tbl><w:tblPr><w:tblW w:w=\"9300\" w:type=\"dxa\"/>{}</w:tblPr><w:tblGrid>{grid}</w:tblGrid>{body}</w:tbl>", if border { BORDER } else { "" })
}

pub(crate) struct Loop {
    pub title: String,
    pub name: String,
    /// (nhãn, mã cột)
    pub columns: Vec<(String, String)>,
    /// (mã cột, biến tổng)
    pub totals: Vec<(String, String)>,
}

pub(crate) fn sample(org_parent: &str, org_name: &str, title: &str, subtitle: &str, rows: &[(String, String)], loops: &[Loop], note: &str) -> Vec<u8> {
    let cell = |s: &str, b: bool| (s.to_string(), b);
    let mut body = table(
        &[
            vec![cell(&org_parent.to_uppercase(), false), cell("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", true)],
            vec![cell(&org_name.to_uppercase(), true), cell("Độc lập - Tự do - Hạnh phúc", true)],
        ],
        &[4300, 5000],
        false,
    );
    body.push_str(&para(title, true, true, 30, false));
    body.push_str(&para(subtitle, false, true, 26, false));
    body.push_str(&table(&rows.iter().map(|(a, b)| vec![cell(a, false), cell(b, false)]).collect::<Vec<_>>(), &[3300, 6000], true));
    for lp in loops {
        body.push_str(&para(&lp.title, true, false, 26, false));
        let mut widths = vec![700];
        widths.extend(lp.columns.iter().map(|_| 8600 / lp.columns.len().max(1) as u32));
        let mut head = vec![cell("STT", true)];
        head.extend(lp.columns.iter().map(|(l, _)| cell(l, true)));
        let mut row = vec![(format!("{{{{#{}}}}}{{{{stt}}}}", lp.name), false)];
        for (i, (_, k)) in lp.columns.iter().enumerate() {
            let close = if i + 1 == lp.columns.len() { format!("{{{{/{}}}}}", lp.name) } else { String::new() };
            row.push((format!("{{{{{k}}}}}{close}"), false));
        }
        let mut all = vec![head, row];
        if !lp.totals.is_empty() {
            let mut t = vec![cell("Tổng cộng", true)];
            t.extend(lp.columns.iter().map(|(_, k)| cell(lp.totals.iter().find(|x| &x.0 == k).map_or("", |x| x.1.as_str()), false)));
            all.push(t);
        }
        body.push_str(&table(&all, &widths, true));
    }
    body.push_str(&para(note, false, false, 22, true));
    let head = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
    let doc = format!(
        "{head}<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"851\" w:bottom=\"1134\" w:left=\"1701\" w:header=\"709\" w:footer=\"709\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"
    );
    let rels = |inner: &str| format!("{head}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{inner}</Relationships>").into_bytes();
    write_zip(&vec![
        ("[Content_Types].xml".into(), format!("{head}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>").into_bytes()),
        ("_rels/.rels".into(), rels("<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>")),
        ("word/_rels/document.xml.rels".into(), rels("")),
        ("word/document.xml".into(), doc.into_bytes()),
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fill_sample_with_loop_and_qr() {
        let lp = Loop { title: "DS".into(), name: "ds".into(), columns: vec![("Tên".into(), "ten".into())], totals: vec![] };
        let tpl = sample("a", "b", "PHIẾU ĐỀ XUẤT", "c", &[("Tiêu đề".into(), "{{tieu_de}}".into()), ("QR".into(), "{{ma_qr}}".into())], &[lp], "ghi chú");
        let keys = placeholders(&tpl).unwrap();
        assert!(keys.contains(&"tieu_de".to_string()) && keys.contains(&"#ds".to_string()));
        let data = json!({ "tieu_de": "Mua <giấy>", "ds": [{ "ten": "Một" }, { "ten": "Hai" }] });
        let out = render_with_qr(&tpl, data.as_object().unwrap(), "https://x.vn/1", "ĐX-1").unwrap();
        let files = read_zip(&out).unwrap();
        let doc = String::from_utf8_lossy(&files.iter().find(|f| f.0 == "word/document.xml").unwrap().1).to_string();
        assert!(doc.contains("Mua &lt;giấy&gt;") && doc.contains("Một") && doc.contains("Hai") && !doc.contains("{{"));
        assert!(doc.contains("<w:drawing>") && files.iter().any(|f| f.0.ends_with(".png")));
    }

    #[test]
    fn placeholder_split_across_runs() {
        let x = "<w:p><w:r><w:t>{{ho</w:t></w:r><w:r><w:t>_ten}}</w:t></w:r></w:p>";
        let data = json!({ "ho_ten": "An" });
        assert!(replace_vars(&merge_split(x), &[data.as_object().unwrap()]).contains(">An</w:t>"));
    }
}
