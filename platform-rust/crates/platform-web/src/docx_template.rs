//! Điền mẫu Word (.docx) — port nguyên văn `server/lib/docx-template.js` (Node) sang Rust.
//!   render_docx(template, data) -> Vec<u8> (.docx)
//!   docx_text(buf) -> String   (chữ thuần, để KIỂM đối chiếu Node vs Rust)
//!   list_placeholders(template) -> Vec<String>
//!
//! Cú pháp mẫu: {{ten_bien}} (hỗ trợ a.b), {{#ds}}...{{/ds}} lặp dòng bảng.
//! Word tách biến thành nhiều <w:t> (run) → tự ghép lại để mỗi {{..}} nằm trọn 1 <w:t>.
//! Áp cho word/document.xml, header*, footer*, footnotes, endnotes.
//!
//! Kiểm: output zip có thể khác byte Node (nén khác), nhưng docx_text() PHẢI trùng tuyệt đối.

use std::io::{Cursor, Read, Write};

use regex::{Captures, Regex};
use serde_json::Value;
use std::sync::OnceLock;

fn re_t() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    // (<w:t ...>)(noi dung)(</w:t>)  |  <w:t .../> (rong, tu dong)
    R.get_or_init(|| Regex::new(r"(?s)(<w:t(?:\s[^>]*)?>)(.*?)(</w:t>)|<w:t(?:\s[^>]*)?/>").unwrap())
}
fn re_t_simple() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"(?s)(<w:t(?:\s[^>]*)?>)(.*?)(</w:t>)").unwrap())
}
fn re_var() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"\{\{\s*([#/]?)([^{}]*?)\s*\}\}").unwrap())
}
fn re_tr() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"(?s)<w:tr\b[^>]*>.*?</w:tr>").unwrap())
}
fn re_loop_open() -> &'static Regex {
    static R: OnceLock<Regex> = OnceLock::new();
    R.get_or_init(|| Regex::new(r"\{\{\s*#\s*([\w.]+)\s*\}\}").unwrap())
}

fn xml_esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            // Bỏ ký tự điều khiển không hợp lệ trong XML (giống JS).
            '\u{0}'..='\u{8}' | '\u{B}' | '\u{C}' | '\u{E}'..='\u{1F}' => {}
            _ => out.push(c),
        }
    }
    out
}

fn un_esc(s: &str) -> String {
    s.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

/// true nếu mọi '{{' đã có '}}' đóng (và không kết thúc bằng '{' lẻ).
fn is_closed(s: &str) -> bool {
    let b: Vec<char> = s.chars().collect();
    let mut depth = 0i32;
    let mut i = 0;
    while i < b.len() {
        if b[i] == '{' && i + 1 < b.len() && b[i + 1] == '{' {
            depth += 1;
            i += 2;
        } else if b[i] == '}' && i + 1 < b.len() && b[i + 1] == '}' && depth > 0 {
            depth -= 1;
            i += 2;
        } else {
            i += 1;
        }
    }
    if depth > 0 {
        return false;
    }
    !s.ends_with('{')
}

enum Part {
    Raw(String),
    T { open: String, text: String, close: String },
}

/// Ghép các <w:t> để mỗi {{...}} nằm trọn trong một <w:t>.
fn merge_split_placeholders(xml: &str) -> String {
    let re = re_t();
    let mut parts: Vec<Part> = Vec::new();
    let mut last = 0usize;
    for m in re.captures_iter(xml) {
        let whole = m.get(0).unwrap();
        parts.push(Part::Raw(xml[last..whole.start()].to_string()));
        if let (Some(o), Some(t), Some(c)) = (m.get(1), m.get(2), m.get(3)) {
            parts.push(Part::T {
                open: o.as_str().to_string(),
                text: un_esc(t.as_str()),
                close: c.as_str().to_string(),
            });
        } else {
            // <w:t/> rỗng tự đóng -> giữ nguyên
            parts.push(Part::Raw(whole.as_str().to_string()));
        }
        last = whole.end();
    }
    parts.push(Part::Raw(xml[last..].to_string()));

    // Gộp text của các <w:t> cho tới khi một biến đóng.
    let mut holder: Option<usize> = None;
    for idx in 0..parts.len() {
        // chỉ xử lý Part::T
        let is_t = matches!(parts[idx], Part::T { .. });
        if !is_t {
            continue;
        }
        if let Some(h) = holder {
            // dồn text idx vào holder h, làm rỗng idx
            let moved = if let Part::T { text, .. } = &mut parts[idx] {
                std::mem::take(text)
            } else {
                String::new()
            };
            let closed = if let Part::T { text, .. } = &mut parts[h] {
                text.push_str(&moved);
                is_closed(text)
            } else {
                true
            };
            if closed {
                holder = None;
            }
        } else {
            let open_holder = if let Part::T { text, .. } = &parts[idx] {
                !is_closed(text)
            } else {
                false
            };
            if open_holder {
                holder = Some(idx);
            }
        }
    }

    let mut out = String::with_capacity(xml.len());
    for p in &parts {
        match p {
            Part::Raw(s) => out.push_str(s),
            Part::T { open, text, close } => {
                let o = if open.contains("xml:space") {
                    open.clone()
                } else {
                    open.replacen("<w:t", "<w:t xml:space=\"preserve\"", 1)
                };
                out.push_str(&o);
                out.push_str(&xml_esc(text));
                out.push_str(close);
            }
        }
    }
    out
}

/// Tra `key` (hỗ trợ a.b) qua danh sách scope, trả giá trị đầu tiên tìm thấy.
fn lookup<'a>(scopes: &[&'a Value], key: &str) -> Option<&'a Value> {
    let path: Vec<&str> = key.trim().split('.').collect();
    for sc in scopes {
        let mut v: &Value = sc;
        let mut ok = true;
        for k in &path {
            match v {
                Value::Object(map) => {
                    if let Some(nv) = map.get(*k) {
                        v = nv;
                    } else {
                        ok = false;
                        break;
                    }
                }
                _ => {
                    ok = false;
                    break;
                }
            }
        }
        if ok {
            return Some(v);
        }
    }
    None
}

fn fmt_value(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::Bool(b)) => {
            if *b {
                "Có".to_string()
            } else {
                "Không".to_string()
            }
        }
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(other) => {
            // mảng/đối tượng hiếm khi xuất hiện trong mẫu; nối phần tử bằng dấu phẩy như JS String()
            match other {
                Value::Array(a) => a
                    .iter()
                    .map(|x| fmt_value(Some(x)))
                    .collect::<Vec<_>>()
                    .join(","),
                _ => other.to_string(),
            }
        }
    }
}

/// Thay {{biến}} trong các <w:t> (đã ghép). Xuống dòng -> <w:br/>.
fn replace_vars(xml: &str, scopes: &[&Value]) -> String {
    re_t_simple()
        .replace_all(xml, |caps: &Captures| {
            let open = &caps[1];
            let inner = &caps[2];
            let close = &caps[3];
            if !inner.contains("{{") {
                return caps[0].to_string();
            }
            let un = un_esc(inner);
            let text = re_var().replace_all(&un, |c: &Captures| {
                let sigil = &c[1];
                if !sigil.is_empty() {
                    String::new()
                } else {
                    fmt_value(lookup(scopes, &c[2]))
                }
            });
            let o = if open.contains("xml:space") {
                open.to_string()
            } else {
                open.replacen("<w:t", "<w:t xml:space=\"preserve\"", 1)
            };
            text.split('\n')
                .map(|ln| {
                    let ln = ln.strip_suffix('\r').unwrap_or(ln);
                    format!("{}{}{}", o, xml_esc(ln), close)
                })
                .collect::<Vec<_>>()
                .join("<w:br/>")
        })
        .into_owned()
}

/// Lặp dòng bảng chứa {{#ds}}...{{/ds}}.
fn expand_row_loops(xml: &str, scopes: &[&Value]) -> String {
    re_tr()
        .replace_all(xml, |caps: &Captures| {
            let row = &caps[0];
            let name = match re_loop_open().captures(row) {
                Some(c) => c[1].to_string(),
                None => return row.to_string(),
            };
            let list = lookup(scopes, &name);
            let arr = match list {
                Some(Value::Array(a)) if !a.is_empty() => a,
                _ => return String::new(),
            };
            let mut out = String::new();
            for (i, item) in arr.iter().enumerate() {
                // scope phần tử: { stt: i+1, ...item }
                let mut obj = serde_json::Map::new();
                obj.insert("stt".to_string(), Value::from(i as i64 + 1));
                if let Value::Object(m) = item {
                    for (k, v) in m {
                        obj.insert(k.clone(), v.clone());
                    }
                } else {
                    obj.insert("value".to_string(), item.clone());
                }
                let item_scope = Value::Object(obj);
                let mut sc: Vec<&Value> = Vec::with_capacity(scopes.len() + 1);
                sc.push(&item_scope);
                sc.extend_from_slice(scopes);
                out.push_str(&replace_vars(row, &sc));
            }
            out
        })
        .into_owned()
}

fn is_template_part(name: &str) -> bool {
    static R: OnceLock<Regex> = OnceLock::new();
    let re = R.get_or_init(|| {
        Regex::new(r"^word/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$").unwrap()
    });
    re.is_match(name)
}

fn read_zip(buf: &[u8]) -> anyhow::Result<Vec<(String, Vec<u8>)>> {
    let mut ar = zip::ZipArchive::new(Cursor::new(buf))?;
    let mut out = Vec::with_capacity(ar.len());
    for i in 0..ar.len() {
        let mut f = ar.by_index(i)?;
        if f.is_dir() {
            continue;
        }
        let name = f.name().to_string();
        let mut data = Vec::with_capacity(f.size() as usize);
        f.read_to_end(&mut data)?;
        out.push((name, data));
    }
    Ok(out)
}

fn write_zip(files: Vec<(String, Vec<u8>)>) -> anyhow::Result<Vec<u8>> {
    let mut zw = zip::ZipWriter::new(Cursor::new(Vec::<u8>::new()));
    let opts: zip::write::FileOptions<'_, ()> =
        zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in files {
        zw.start_file(name, opts)?;
        zw.write_all(&data)?;
    }
    let cur = zw.finish()?;
    Ok(cur.into_inner())
}

/// Điền mẫu .docx với `data` (JSON). Trả về bytes .docx mới.
pub(crate) fn render_docx(template: &[u8], data: &Value) -> anyhow::Result<Vec<u8>> {
    let files = read_zip(template)?;
    if !files.iter().any(|(n, _)| n == "word/document.xml") {
        anyhow::bail!("Tệp mẫu không phải tài liệu Word (.docx)");
    }
    let scopes: Vec<&Value> = vec![data];
    let mut out: Vec<(String, Vec<u8>)> = Vec::with_capacity(files.len());
    for (name, buf) in files {
        if is_template_part(&name) {
            let src = String::from_utf8_lossy(&buf);
            let mut xml = merge_split_placeholders(&src);
            xml = expand_row_loops(&xml, &scopes);
            xml = replace_vars(&xml, &scopes);
            out.push((name, xml.into_bytes()));
        } else {
            out.push((name, buf));
        }
    }
    // [Content_Types].xml nên đứng đầu gói
    out.sort_by(|a, b| {
        if a.0 == "[Content_Types].xml" {
            std::cmp::Ordering::Less
        } else if b.0 == "[Content_Types].xml" {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Equal
        }
    });
    write_zip(out)
}

/// Liệt kê placeholder trong mẫu (gồm '#ds' cho vòng lặp).
#[allow(dead_code)]
pub(crate) fn list_placeholders(template: &[u8]) -> anyhow::Result<Vec<String>> {
    let files = read_zip(template)?;
    let mut keys: Vec<String> = Vec::new();
    for (name, buf) in files {
        if !is_template_part(&name) {
            continue;
        }
        let src = String::from_utf8_lossy(&buf);
        let xml = merge_split_placeholders(&src);
        let text: String = re_t_simple()
            .captures_iter(&xml)
            .map(|c| un_esc(&c[1 + 1])) // group 2 = nội dung
            .collect::<Vec<_>>()
            .join("\n");
        for c in re_var().captures_iter(&text) {
            if &c[1] == "/" {
                continue;
            }
            let key = format!("{}{}", if &c[1] == "#" { "#" } else { "" }, c[2].trim());
            if !keys.contains(&key) {
                keys.push(key);
            }
        }
    }
    Ok(keys)
}

/// Đọc chữ thuần của .docx (xem nhanh / KIỂM đối chiếu).
pub(crate) fn docx_text(buf: &[u8]) -> anyhow::Result<String> {
    let files = read_zip(buf)?;
    let xml = files
        .iter()
        .find(|(n, _)| n == "word/document.xml")
        .map(|(_, d)| String::from_utf8_lossy(d).into_owned())
        .unwrap_or_default();
    static TAG: OnceLock<Regex> = OnceLock::new();
    let tag = TAG.get_or_init(|| Regex::new(r"(?s)<[^>]+>").unwrap());
    let s = xml
        .replace("</w:p>", "\n")
        .replace("<w:tab/>", "\t")
        .replace("<w:br/>", "\n");
    let s = tag.replace_all(&s, "");
    static NL: OnceLock<Regex> = OnceLock::new();
    let nl = NL.get_or_init(|| Regex::new(r"\n{3,}").unwrap());
    let s = nl.replace_all(&s, "\n\n");
    let joined: Vec<String> = s.split('\n').map(un_esc).collect();
    Ok(joined.join("\n").trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn merge_then_replace_simple() {
        // <w:t> bị tách làm đôi: "{{ho_" + "ten}}"
        let xml = r#"<w:p><w:r><w:t>Xin chào {{ho_</w:t></w:r><w:r><w:t>ten}}!</w:t></w:r></w:p>"#;
        let merged = merge_split_placeholders(xml);
        let data = json!({"ho_ten": "Nguyễn Văn A"});
        let scopes: Vec<&Value> = vec![&data];
        let filled = replace_vars(&merged, &scopes);
        assert!(filled.contains("Nguyễn Văn A"), "got: {filled}");
        assert!(!filled.contains("{{"), "còn placeholder: {filled}");
    }

    #[test]
    fn newline_becomes_br() {
        let xml = r#"<w:p><w:r><w:t>{{dc}}</w:t></w:r></w:p>"#;
        let data = json!({"dc": "Dòng 1\nDòng 2"});
        let scopes: Vec<&Value> = vec![&data];
        let filled = replace_vars(&merge_split_placeholders(xml), &scopes);
        assert!(filled.contains("<w:br/>"), "thiếu <w:br/>: {filled}");
        assert!(filled.contains("Dòng 1") && filled.contains("Dòng 2"));
    }

    #[test]
    fn row_loop_expands() {
        let row = r#"<w:tr><w:tc><w:p><w:r><w:t>{{#ds}}{{stt}}</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>{{ten}}{{/ds}}</w:t></w:r></w:p></w:tc></w:tr>"#;
        let data = json!({"ds": [{"ten": "An"}, {"ten": "Bình"}]});
        let scopes: Vec<&Value> = vec![&data];
        let out = expand_row_loops(&merge_split_placeholders(row), &scopes);
        // hai dòng: An (stt 1) + Bình (stt 2)
        assert_eq!(out.matches("<w:tr>").count(), 2, "got: {out}");
        assert!(out.contains("An") && out.contains("Bình"));
        assert!(out.contains('1') && out.contains('2'));
    }

    #[test]
    fn empty_list_removes_row() {
        let row = r#"<w:tr><w:tc><w:p><w:r><w:t>{{#ds}}{{ten}}{{/ds}}</w:t></w:r></w:p></w:tc></w:tr>"#;
        let data = json!({"ds": []});
        let scopes: Vec<&Value> = vec![&data];
        let out = expand_row_loops(&merge_split_placeholders(row), &scopes);
        assert_eq!(out, "", "dòng rỗng phải bị bỏ: {out}");
    }

    #[test]
    fn dotted_path_lookup() {
        let xml = r#"<w:p><w:r><w:t>{{nv.ten}}</w:t></w:r></w:p>"#;
        let data = json!({"nv": {"ten": "Cường"}});
        let scopes: Vec<&Value> = vec![&data];
        let filled = replace_vars(&merge_split_placeholders(xml), &scopes);
        assert!(filled.contains("Cường"));
    }
}
