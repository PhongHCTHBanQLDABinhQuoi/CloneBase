//! Làm sạch HTML theo DANH SÁCH TRẮNG (khớp `drive/html-sanitize.js`). Đầu ra được DỰNG LẠI từ đầu:
//! chữ luôn thoát lại, chỉ giữ thẻ/thuộc tính cho phép, bỏ cả nội dung của script/style/iframe…

const ALLOWED: &[&str] = &[
    "p", "br", "b", "strong", "i", "em", "u", "s", "sub", "sup", "h1", "h2", "h3", "h4", "ul", "ol", "li", "blockquote",
    "pre", "code", "hr", "div", "span", "table", "thead", "tbody", "tr", "th", "td", "a",
];
const DROP_CONTENT: &[&str] = &[
    "script", "style", "iframe", "object", "embed", "noscript", "template", "textarea", "select", "option", "svg", "math",
    "head", "title", "xml", "frame", "frameset", "applet", "canvas", "audio", "video", "button", "form",
];

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let end = rest[1..].find(|c: char| !(c.is_ascii_alphanumeric() || c == '#')).map_or(rest.len(), |x| x + 1);
        let name = &rest[1..end];
        let ch = if let Some(h) = name.strip_prefix("#x").or_else(|| name.strip_prefix("#X")) {
            u32::from_str_radix(h, 16).ok().and_then(char::from_u32)
        } else if let Some(d) = name.strip_prefix('#') {
            d.parse::<u32>().ok().and_then(char::from_u32)
        } else {
            match name {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                "colon" => Some(':'),
                _ => None,
            }
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &rest[end..];
                rest = rest.strip_prefix(';').unwrap_or(rest);
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Liên kết an toàn: http(s), mailto, tel, nội bộ "/…" hoặc "#…".
fn safe_href(v: &str) -> Option<String> {
    let s: String = decode_entities(v).chars().filter(|c| !c.is_control() && *c != ' ').collect();
    let low = s.to_ascii_lowercase();
    let ok = ["http://", "https://", "mailto:", "tel:"].iter().any(|p| low.starts_with(p))
        || s.starts_with('#')
        || (s.starts_with('/') && !s.starts_with("//") && !s.starts_with("/\\"));
    (ok && s.len() <= 2000).then_some(s)
}

/// Đọc thuộc tính của thẻ: (tên thường, giá trị thô).
fn attrs(s: &str) -> Vec<(String, String)> {
    let c: Vec<char> = s.chars().collect();
    let (mut i, mut out) = (0, vec![]);
    while i < c.len() {
        while i < c.len() && (c[i].is_whitespace() || c[i] == '/') {
            i += 1;
        }
        let start = i;
        while i < c.len() && !c[i].is_whitespace() && c[i] != '=' && c[i] != '/' {
            i += 1;
        }
        let name: String = c[start..i].iter().collect::<String>().to_ascii_lowercase();
        while i < c.len() && c[i].is_whitespace() {
            i += 1;
        }
        let mut val = String::new();
        if i < c.len() && c[i] == '=' {
            i += 1;
            while i < c.len() && c[i].is_whitespace() {
                i += 1;
            }
            if i < c.len() && (c[i] == '"' || c[i] == '\'') {
                let q = c[i];
                i += 1;
                while i < c.len() && c[i] != q {
                    val.push(c[i]);
                    i += 1;
                }
                i += 1;
            } else {
                while i < c.len() && !c[i].is_whitespace() {
                    val.push(c[i]);
                    i += 1;
                }
            }
        }
        if !name.is_empty() {
            out.push((name, val));
        }
    }
    out
}

/// Vị trí `>` đóng thẻ, bỏ qua `>` nằm trong dấu nháy.
fn tag_end(s: &str) -> Option<usize> {
    let mut quote = None;
    let mut prev_eq = false;
    for (i, c) in s.char_indices() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => {}
            None if c == '>' => return Some(i),
            None if prev_eq && (c == '"' || c == '\'') => quote = Some(c),
            None => {}
        }
        if !c.is_whitespace() {
            prev_eq = c == '=';
        }
    }
    None
}

pub fn sanitize(input: &str) -> String {
    let html: String = input
        .chars()
        .filter(|c| !c.is_control() || matches!(c, '\n' | '\r' | '\t'))
        .take(3 * 1024 * 1024)
        .collect();
    let lower = html.to_ascii_lowercase(); // cùng độ dài byte với `html`
    let mut out = String::new();
    let mut open: Vec<String> = vec![];
    let mut pos = 0;
    let text = |out: &mut String, t: &str| out.push_str(&escape(&decode_entities(t)));
    while pos < html.len() {
        let Some(rel) = html[pos..].find('<') else {
            text(&mut out, &html[pos..]);
            break;
        };
        text(&mut out, &html[pos..pos + rel]);
        pos += rel;
        let rest = &html[pos..];
        if rest.starts_with("<!--") {
            pos = rest.find("-->").map_or(html.len(), |e| pos + e + 3);
            continue;
        }
        if rest.starts_with("<!") || rest.starts_with("<?") {
            pos = rest.find('>').map_or(html.len(), |e| pos + e + 1);
            continue;
        }
        let closing = rest.starts_with("</");
        let skip = if closing { 2 } else { 1 };
        let after = &rest[skip..];
        let name_len = after.find(|c: char| !(c.is_ascii_alphanumeric() || c == '-')).unwrap_or(after.len());
        let (Some(end), true) = (tag_end(rest), after.starts_with(|c: char| c.is_ascii_alphabetic())) else {
            out.push_str("&lt;");
            pos += 1;
            continue;
        };
        let mut tag = after[..name_len].to_ascii_lowercase();
        if tag == "strike" {
            tag = "s".into();
        }
        let raw_attrs = &rest[skip + name_len..end];
        pos += end + 1;
        if closing {
            if let Some(at) = open.iter().rposition(|t| *t == tag) {
                for t in open.drain(at..).rev() {
                    out.push_str(&format!("</{t}>"));
                }
            }
            continue;
        }
        if DROP_CONTENT.contains(&tag.as_str()) {
            let needle = format!("</{tag}");
            pos = lower[pos..].find(&needle).map_or(html.len(), |e| {
                let from = pos + e;
                lower[from..].find('>').map_or(html.len(), |g| from + g + 1)
            });
            continue;
        }
        if !ALLOWED.contains(&tag.as_str()) {
            continue;
        }
        let mut kept = String::new();
        for (k, v) in attrs(raw_attrs) {
            match (tag.as_str(), k.as_str()) {
                ("a", "href") => {
                    if let Some(h) = safe_href(&v) {
                        kept.push_str(&format!(" href=\"{}\"", escape(&h)));
                        if !h.starts_with('#') && !h.starts_with('/') {
                            kept.push_str(" target=\"_blank\" rel=\"noopener noreferrer\"");
                        }
                    }
                }
                ("a", "title") => kept.push_str(&format!(" title=\"{}\"", escape(&decode_entities(&v)))),
                ("td" | "th", "colspan" | "rowspan") => {
                    if let Ok(n) = v.trim().parse::<u32>() {
                        kept.push_str(&format!(" {k}=\"{}\"", n.min(1000)));
                    }
                }
                _ => {}
            }
        }
        out.push_str(&format!("<{tag}{kept}>"));
        if tag != "br" && tag != "hr" {
            open.push(tag);
        }
    }
    for t in open.into_iter().rev() {
        out.push_str(&format!("</{t}>"));
    }
    out
}

/// Trích chữ thuần (cho tìm kiếm / đoạn trích).
pub fn to_text(html: &str) -> String {
    let clean = sanitize(html);
    let mut out = String::new();
    let mut in_tag = false;
    for c in clean.chars() {
        match c {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    decode_entities(&out).split_whitespace().collect::<Vec<_>>().join(" ")
}
