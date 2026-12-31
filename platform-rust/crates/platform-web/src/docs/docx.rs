//! Điền mẫu Word (.docx) — port `server/lib/docx-template.js` + `zip.js`, không thêm crate.
//! `{{bien}}` thay giá trị; dòng bảng chứa `{{#ds}}…{{/ds}}` lặp theo mảng `ds`.

use serde_json::{json, Value};

// ── ZIP ──────────────────────────────────────────────────────────────────────────────────────
const MAX_PART: usize = 20 * 1024 * 1024;

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for b in data {
        c ^= u32::from(*b);
        for _ in 0..8 {
            c = (c >> 1) ^ (0xedb8_8320 & (c & 1).wrapping_neg());
        }
    }
    !c
}

/// Ghi ZIP kiểu "store" (không nén) — Word mở bình thường.
pub(super) fn create_zip(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let (mut out, mut central) = (Vec::new(), Vec::new());
    let w16 = |v: &mut Vec<u8>, x: u16| v.extend_from_slice(&x.to_le_bytes());
    let w32 = |v: &mut Vec<u8>, x: u32| v.extend_from_slice(&x.to_le_bytes());
    for (name, data) in entries {
        let offset = out.len() as u32;
        let (crc, len) = (crc32(data), data.len() as u32);
        w32(&mut out, 0x0403_4b50);
        for x in [20, 0x0800, 0, 0, 0x21] {
            w16(&mut out, x);
        }
        for x in [crc, len, len] {
            w32(&mut out, x);
        }
        w16(&mut out, name.len() as u16);
        w16(&mut out, 0);
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(data);
        w32(&mut central, 0x0201_4b50);
        for x in [20, 20, 0x0800, 0, 0, 0x21] {
            w16(&mut central, x);
        }
        for x in [crc, len, len] {
            w32(&mut central, x);
        }
        for x in [name.len() as u16, 0, 0, 0, 0] {
            w16(&mut central, x);
        }
        w32(&mut central, 0);
        w32(&mut central, offset);
        central.extend_from_slice(name.as_bytes());
    }
    let (start, size, n) = (out.len() as u32, central.len() as u32, entries.len() as u16);
    out.extend(central);
    w32(&mut out, 0x0605_4b50);
    for x in [0, 0, n, n] {
        w16(&mut out, x);
    }
    w32(&mut out, size);
    w32(&mut out, start);
    w16(&mut out, 0);
    out
}

struct Huff {
    count: [u16; 16],
    symbol: Vec<u16>,
}
fn huff(lengths: &[u8]) -> Huff {
    let mut count = [0u16; 16];
    for l in lengths {
        count[*l as usize] += 1;
    }
    count[0] = 0;
    let mut offs = [0u16; 16];
    for i in 1..16 {
        offs[i] = offs[i - 1] + count[i - 1];
    }
    let mut symbol = vec![0u16; lengths.len()];
    for (s, l) in lengths.iter().enumerate() {
        if *l > 0 {
            symbol[offs[*l as usize] as usize] = s as u16;
            offs[*l as usize] += 1;
        }
    }
    Huff { count, symbol }
}
struct Bits<'a> {
    data: &'a [u8],
    pos: usize,
}
impl Bits<'_> {
    fn take(&mut self, n: u32) -> Option<u32> {
        let mut v = 0;
        for i in 0..n {
            let byte = *self.data.get(self.pos / 8)?;
            v |= u32::from((byte >> (self.pos % 8)) & 1) << i;
            self.pos += 1;
        }
        Some(v)
    }
    fn decode(&mut self, h: &Huff) -> Option<u16> {
        let (mut code, mut first, mut index) = (0i32, 0i32, 0i32);
        for len in 1..16 {
            code |= self.take(1)? as i32;
            let count = i32::from(h.count[len]);
            if code - first < count {
                return h.symbol.get((index + code - first) as usize).copied();
            }
            index += count;
            first = (first + count) << 1;
            code <<= 1;
        }
        None
    }
}
/// Giải nén DEFLATE (RFC 1951). Lỗi/quá lớn → None.
fn inflate(data: &[u8]) -> Option<Vec<u8>> {
    const LBASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    const LEXT: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const DBASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    const DEXT: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    const ORDER: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    let mut b = Bits { data, pos: 0 };
    let mut out = Vec::new();
    loop {
        let last = b.take(1)?;
        let kind = b.take(2)?;
        if kind == 0 {
            b.pos = b.pos.div_ceil(8) * 8;
            let len = b.take(16)? as usize;
            b.take(16)?;
            let start = b.pos / 8;
            out.extend_from_slice(data.get(start..start + len)?);
            b.pos += len * 8;
        } else {
            let (lit, dist) = if kind == 1 {
                let mut l = [8u8; 288];
                l[144..256].fill(9);
                l[256..280].fill(7);
                (huff(&l), huff(&[5u8; 30]))
            } else if kind == 2 {
                let nlit = b.take(5)? as usize + 257;
                let ndist = b.take(5)? as usize + 1;
                let ncode = b.take(4)? as usize + 4;
                let mut cl = [0u8; 19];
                for i in ORDER.iter().take(ncode) {
                    cl[*i] = b.take(3)? as u8;
                }
                let ch = huff(&cl);
                let mut lens = Vec::with_capacity(nlit + ndist);
                while lens.len() < nlit + ndist {
                    let s = b.decode(&ch)?;
                    let (v, n) = match s {
                        0..=15 => (s as u8, 1),
                        16 => (*lens.last()?, 3 + b.take(2)?),
                        17 => (0, 3 + b.take(3)?),
                        _ => (0, 11 + b.take(7)?),
                    };
                    lens.extend(std::iter::repeat_n(v, n as usize));
                }
                if lens.len() != nlit + ndist {
                    return None;
                }
                (huff(&lens[..nlit]), huff(&lens[nlit..]))
            } else {
                return None;
            };
            loop {
                let s = b.decode(&lit)? as usize;
                if s < 256 {
                    out.push(s as u8);
                } else if s == 256 {
                    break;
                } else {
                    let i = s - 257;
                    let len = *LBASE.get(i)? as usize + b.take(u32::from(LEXT[i]))? as usize;
                    let d = b.decode(&dist)? as usize;
                    let back = *DBASE.get(d)? as usize + b.take(u32::from(DEXT[d]))? as usize;
                    let from = out.len().checked_sub(back)?;
                    for k in 0..len {
                        out.push(out[from + k]);
                    }
                }
                if out.len() > MAX_PART {
                    return None;
                }
            }
        }
        if out.len() > MAX_PART {
            return None;
        }
        if last == 1 {
            return Some(out);
        }
    }
}

fn read_zip(buf: &[u8]) -> Option<Vec<(String, Vec<u8>)>> {
    let r16 = |p: usize| Some(u16::from_le_bytes(buf.get(p..p + 2)?.try_into().ok()?) as usize);
    let r32 = |p: usize| Some(u32::from_le_bytes(buf.get(p..p + 4)?.try_into().ok()?) as usize);
    let last = buf.len().checked_sub(22)?;
    let eocd = (last.saturating_sub(0xffff)..=last).rev().find(|i| r32(*i) == Some(0x0605_4b50))?;
    let count = r16(eocd + 10)?;
    if count > 500 {
        return None;
    }
    let mut p = r32(eocd + 16)?;
    let (mut out, mut total) = (vec![], 0usize);
    for _ in 0..count {
        if r32(p)? != 0x0201_4b50 || r16(p + 8)? & 1 != 0 {
            return None;
        }
        let (method, csize, name_len, local) = (r16(p + 10)?, r32(p + 20)?, r16(p + 28)?, r32(p + 42)?);
        let name = String::from_utf8_lossy(buf.get(p + 46..p + 46 + name_len)?).into_owned();
        p += 46 + name_len + r16(p + 30)? + r16(p + 32)?;
        let start = local + 30 + r16(local + 26)? + r16(local + 28)?;
        let data = buf.get(start..start.checked_add(csize)?)?;
        if name.ends_with('/') {
            continue;
        }
        let data = match method {
            0 => data.to_vec(),
            8 => inflate(data)?,
            _ => return None,
        };
        total += data.len();
        if total > 3 * MAX_PART {
            return None;
        }
        out.push((name, data));
    }
    Some(out)
}

// ── Mẫu ──────────────────────────────────────────────────────────────────────────────────────
pub(super) fn esc(s: &str) -> String {
    s.chars()
        .filter(|c| !matches!(*c, '\u{0}'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}'))
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn unesc(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// Vị trí `(đầu thẻ mở, cuối thẻ mở, đầu thẻ đóng)` của từng `<w:t …>…</w:t>`.
fn text_nodes(xml: &str) -> Vec<(usize, usize, usize)> {
    let mut out = vec![];
    let mut at = 0;
    while let Some(i) = xml[at..].find("<w:t").map(|i| i + at) {
        let next = xml.as_bytes().get(i + 4).copied();
        let Some(end) = xml[i..].find('>').map(|j| i + j + 1) else { break };
        at = end;
        if !matches!(next, Some(b'>' | b' ')) || xml[..end].ends_with("/>") {
            continue;
        }
        let Some(close) = xml[end..].find("</w:t>").map(|j| end + j) else { break };
        out.push((i, end, close));
        at = close + 6;
    }
    out
}
fn preserve(open: &str) -> String {
    if open.contains("xml:space") {
        open.to_string()
    } else {
        open.replacen("<w:t", "<w:t xml:space=\"preserve\"", 1)
    }
}
fn closed(s: &str) -> bool {
    let b = s.as_bytes();
    let (mut depth, mut i) = (0, 0);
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
/// Ghép các `<w:t>` để mỗi `{{…}}` nằm trọn trong một đoạn (Word hay tách run).
fn merge_split(xml: &str) -> String {
    let nodes = text_nodes(xml);
    let mut texts: Vec<String> = nodes.iter().map(|(_, a, b)| unesc(&xml[*a..*b])).collect();
    let mut holder: Option<usize> = None;
    for i in 0..texts.len() {
        if let Some(h) = holder {
            let t = std::mem::take(&mut texts[i]);
            texts[h].push_str(&t);
            if closed(&texts[h]) {
                holder = None;
            }
        } else if !closed(&texts[i]) {
            holder = Some(i);
        }
    }
    let (mut out, mut last) = (String::new(), 0);
    for ((open, a, b), text) in nodes.iter().zip(&texts) {
        out.push_str(&xml[last..*open]);
        out.push_str(&preserve(&xml[*open..*a]));
        out.push_str(&esc(text));
        last = *b;
    }
    out.push_str(&xml[last..]);
    out
}

/// Các thẻ `{{…}}` trong chuỗi: (đầu, cuối, ký hiệu `#`/`/`, khóa).
fn tags(s: &str) -> Vec<(usize, usize, char, String)> {
    let mut out = vec![];
    let mut at = 0;
    while let Some(i) = s[at..].find("{{").map(|i| i + at) {
        let Some(j) = s[i + 2..].find("}}").map(|j| i + 2 + j) else { break };
        let inner = &s[i + 2..j];
        if inner.contains(['{', '}']) {
            at = i + 1;
            continue;
        }
        let inner = inner.trim();
        let sigil = inner.chars().next().filter(|c| matches!(c, '#' | '/')).unwrap_or(' ');
        let key = inner.trim_start_matches(['#', '/']).trim().to_string();
        out.push((i, j + 2, sigil, key));
        at = j + 2;
    }
    out
}
fn lookup<'a>(scopes: &[&'a Value], key: &str) -> Option<&'a Value> {
    scopes.iter().find_map(|s| key.split('.').try_fold(*s, |v, k| v.get(k)))
}
fn fmt_value(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::Bool(b)) => (if *b { "Có" } else { "Không" }).into(),
        Some(Value::String(s)) => s.clone(),
        Some(x) => x.to_string(),
    }
}
fn replace_vars(xml: &str, scopes: &[&Value]) -> String {
    let (mut out, mut last) = (String::new(), 0);
    for (open, a, b) in text_nodes(xml) {
        if !xml[a..b].contains("{{") {
            continue;
        }
        let src = unesc(&xml[a..b]);
        let (mut text, mut from) = (String::new(), 0);
        for (i, j, sigil, key) in tags(&src) {
            text.push_str(&src[from..i]);
            if sigil == ' ' {
                text.push_str(&fmt_value(lookup(scopes, &key)));
            }
            from = j;
        }
        text.push_str(&src[from..]);
        let o = preserve(&xml[open..a]);
        let lines: Vec<String> = text.replace("\r\n", "\n").split('\n').map(|l| format!("{o}{}</w:t>", esc(l))).collect();
        out.push_str(&xml[last..open]);
        out.push_str(&lines.join("<w:br/>"));
        last = b + 6;
    }
    out.push_str(&xml[last..]);
    out
}
fn expand_rows(xml: &str, data: &Value) -> String {
    let (mut out, mut at) = (String::new(), 0);
    while let Some(i) = xml[at..].find("<w:tr").map(|i| i + at) {
        let is_row = matches!(xml.as_bytes().get(i + 5), Some(b'>' | b' '));
        let Some(end) = xml[i..].find("</w:tr>").map(|j| i + j + 7).filter(|_| is_row) else {
            out.push_str(&xml[at..i + 5]);
            at = i + 5;
            continue;
        };
        out.push_str(&xml[at..i]);
        let row = &xml[i..end];
        match tags(row).into_iter().find(|t| t.2 == '#') {
            None => out.push_str(row),
            Some((_, _, _, key)) => {
                for (n, item) in lookup(&[data], &key).and_then(Value::as_array).into_iter().flatten().enumerate() {
                    let mut scope = if item.is_object() { item.clone() } else { json!({ "value": item }) };
                    if scope.get("stt").is_none() {
                        scope["stt"] = json!(n + 1);
                    }
                    out.push_str(&replace_vars(row, &[&scope, data]));
                }
            }
        }
        at = end;
    }
    out.push_str(&xml[at..]);
    out
}
fn is_part(name: &str) -> bool {
    let Some(n) = name.strip_prefix("word/").and_then(|n| n.strip_suffix(".xml")) else { return false };
    let num = |p: &str| n.strip_prefix(p).is_some_and(|r| r.chars().all(|c| c.is_ascii_digit()));
    matches!(n, "document" | "footnotes" | "endnotes") || num("header") || num("footer")
}
fn open(template: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let files = read_zip(template).ok_or("Tệp không đúng định dạng ZIP")?;
    if !files.iter().any(|f| f.0 == "word/document.xml") {
        return Err("Tệp mẫu không phải tài liệu Word (.docx)".into());
    }
    Ok(files)
}

pub(super) fn render(template: &[u8], data: &Value) -> Result<Vec<u8>, String> {
    let mut files = open(template)?;
    for (name, buf) in &mut files {
        if is_part(name) {
            let xml = merge_split(&String::from_utf8_lossy(buf));
            *buf = replace_vars(&expand_rows(&xml, data), &[data]).into_bytes();
        }
    }
    files.sort_by_key(|f| f.0 != "[Content_Types].xml");
    Ok(create_zip(&files))
}

/// Mã đánh dấu chỗ đặt ảnh QR; sau khi điền mẫu xong mới thay bằng ảnh thật.
const QR_MARK: &str = "QRCODEMARK7F3A";

/// Điền mẫu rồi **chèn ảnh mã QR** vào đúng ô `{{ma_qr}}`. Mẫu không có ô đó, hoặc không dựng được
/// ảnh, thì in mã tra cứu bằng chữ — bản in không bao giờ mất thông tin tra cứu.
///
/// Cùng cách làm với `requests::docx::render_with_qr` (phân hệ Đề xuất và Quy trình đã chạy), nhưng
/// đi qua bộ điền mẫu RIÊNG của phân hệ Văn bản nên không đổi hành vi của hai phân hệ kia. Ảnh và thẻ
/// `w:drawing` thì dùng lại y nguyên của `requests::docx` để hai bản in trông giống nhau.
pub(super) fn render_with_qr(template: &[u8], data: &Value, qr_text: &str, lookup_text: &str) -> Result<Vec<u8>, String> {
    let want = !qr_text.is_empty() && placeholders(template)?.iter().any(|k| k == "ma_qr");
    let png = if want { crate::requests::docx::qr_png(qr_text) } else { None };
    let mut d = data.clone();
    if let Value::Object(m) = &mut d {
        m.insert("ma_qr".into(), Value::String(if png.is_some() { QR_MARK.into() } else { lookup_text.to_string() }));
    }
    let mut files = open(template)?;
    for (name, buf) in &mut files {
        if is_part(name) {
            let xml = merge_split(&String::from_utf8_lossy(buf));
            *buf = replace_vars(&expand_rows(&xml, &d), &[&d]).into_bytes();
        }
    }
    if let Some(png) = png {
        insert_qr(&mut files, png);
    }
    files.sort_by_key(|f| f.0 != "[Content_Types].xml");
    Ok(create_zip(&files))
}

/// Thay dấu `QR_MARK` trong các `<w:t>` bằng ảnh QR, rồi khai báo ảnh ở `_rels` và `[Content_Types]`.
/// Giữ NGUYÊN phần chữ hai bên dấu (không escape lại) vì đó đã là XML đã escape sẵn.
fn insert_qr(files: &mut Vec<(String, Vec<u8>)>, png: Vec<u8>) {
    const RID: &str = "rIdMaQr7f3a";
    const MEDIA: &str = "word/media/ma-qr-7f3a.png";
    let mut used: Vec<String> = vec![];
    let mut nid = 7301usize;
    for (name, buf) in files.iter_mut() {
        if !is_part(name) {
            continue;
        }
        let xml = String::from_utf8_lossy(buf).to_string();
        if !xml.contains(QR_MARK) {
            continue;
        }
        let mut out = xml.clone();
        // Duyệt NGƯỢC để các vị trí cắt phía trước không bị lệch sau mỗi lần thay.
        for (a, b, c) in text_nodes(&xml).into_iter().rev() {
            let body = &xml[b..c];
            if !body.contains(QR_MARK) {
                continue;
            }
            let o = preserve(&xml[a..b]);
            let segs: Vec<&str> = body.split(QR_MARK).collect();
            let mut rep = format!("{o}{}</w:t>", segs[0]);
            for s in &segs[1..] {
                rep.push_str(&format!("</w:r><w:r>{}</w:r><w:r>{o}{s}</w:t>", crate::requests::docx::drawing(RID, nid)));
                nid += 1;
            }
            out.replace_range(a..c + 6, &rep);
        }
        *buf = out.into_bytes();
        used.push(name.clone());
    }
    if used.is_empty() {
        return;
    }
    files.push((MEDIA.into(), png));
    let rel = format!("<Relationship Id=\"{RID}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/ma-qr-7f3a.png\"/></Relationships>");
    for name in used {
        let rel_name = format!("{}.rels", name.replacen("word/", "word/_rels/", 1));
        let at = files.iter().position(|(n, _)| *n == rel_name).unwrap_or_else(|| {
            files.push((rel_name.clone(), b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"></Relationships>".to_vec()));
            files.len() - 1
        });
        let mut xml = String::from_utf8_lossy(&files[at].1).to_string();
        if !xml.contains(&format!("Id=\"{RID}\"")) {
            xml = if xml.contains("</Relationships>") {
                xml.replace("</Relationships>", &rel)
            } else {
                // Gốc tự đóng `<Relationships …/>`.
                xml.trim_end().strip_suffix("/>").map_or(xml.clone(), |h| format!("{h}>{rel}"))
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

pub(super) fn placeholders(template: &[u8]) -> Result<Vec<String>, String> {
    let mut keys: Vec<String> = vec![];
    for (name, buf) in open(template)? {
        if !is_part(&name) {
            continue;
        }
        let xml = merge_split(&String::from_utf8_lossy(&buf));
        let text = text_nodes(&xml).iter().map(|(_, a, b)| unesc(&xml[*a..*b])).collect::<Vec<_>>().join("\n");
        for (_, _, sigil, key) in tags(&text) {
            let k = if sigil == '#' { format!("#{key}") } else { key };
            if sigil != '/' && !keys.contains(&k) {
                keys.push(k);
            }
        }
    }
    Ok(keys)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inflate_fixed_block() {
        // deflate("hello hello") — khối Huffman cố định có tham chiếu lùi (dist 6, len 5).
        assert_eq!(inflate(&[0xcb, 0x48, 0xcd, 0xc9, 0xc9, 0x57, 0xc8, 0x00, 0x91, 0x00]).unwrap(), b"hello hello");
    }
    #[test]
    fn render_merges_split_runs_and_loops_rows() {
        let doc = "<w:body><w:t>{{a</w:t><w:t>}}</w:t><w:tbl><w:tr><w:tc><w:t>{{#ds}}{{stt}}.{{n}}{{/ds}}</w:t></w:tc></w:tr></w:tbl></w:body>";
        let zip = create_zip(&[("word/document.xml".into(), doc.as_bytes().to_vec())]);
        let out = read_zip(&render(&zip, &json!({ "a": "<x>", "ds": [{ "n": "m" }, { "n": "k" }] })).unwrap()).unwrap();
        let xml = String::from_utf8_lossy(&out[0].1).into_owned();
        assert!(xml.contains("&lt;x&gt;") && xml.contains("1.m") && xml.contains("2.k") && !xml.contains("{{"));
    }
}
