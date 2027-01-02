//! drive — module TỆP / TÀI LIỆU (Base Drive), port từ `server/modules/drive/{index,extra,html-sanitize}.js`.
//!
//! DIALECT SQLITE, dùng CHUNG `app.db` với Node (schema `0015_drive.sql` khớp migration Node).
//! Không gian: "Tài liệu của tôi" (my) / "Tài liệu phòng" (dept) / "Tài liệu chung cơ quan" (org) / Được chia sẻ /
//! Thùng rác (tự xóa sau 30 ngày) / Yêu thích / Mới xem gần đây.
//!
//! KIỂM QUYỀN 2 LỚP (sao y Node, KHÔNG nới):
//!  (a) per-request — quyền `drive.org.manage` (Tài liệu chung cơ quan), `drive.quota.manage` (hạn mức);
//!  (b) per-object — mức 0..4 (không / xem / thêm / sửa / quản lý) = max(quyền gốc theo không gian, chia sẻ trên
//!      chính mục và MỌI thư mục cha). Thực thể `drive_file` đăng ký vào sổ entity (`DriveEntity`): tệp vật lý
//!      `/api/files/:id` được kiểm theo `can_view_file` (lớp lõi KHÔNG tự cho admin qua — thực thể tự quyết).
//!      Giữ ĐÚNG Node: `base_level` trả MANAGE cho admin hệ thống (quản trị vận hành Tài liệu) — nếu HCTH muốn siết
//!      để admin KHÔNG đọc "Tài liệu của tôi" của người khác thì đổi duy nhất nhánh `u.is_admin` ở `base_level`.
//!      Tệp trong thùng rác chỉ người có quyền sửa mới xem.
//!
//! Đã port: spaces/list/tree/targets/search/stats, thư mục (CRUD), tệp (CRUD + phiên bản + khôi phục phiên bản),
//! di chuyển, thùng rác/khôi phục/xóa vĩnh viễn, chia sẻ (người/phòng; xem/sửa), hạn mức dung lượng, yêu thích,
//! gần đây, sao chép (cả cây), khóa mềm, tài liệu soạn thảo (làm sạch HTML, tự lưu, phiên bản, khôi phục),
//! sửa trực tiếp .txt/.md/.csv, tự dọn thùng rác (`purge_expired`).
//! Xuất .docx (`GET /docs/{id}/export`), lịch `drive.purge_trash` 02:40 (chạy từ `routes_with`), sự kiện A3 `drive.*`.
//! NỢ: tải tệp lên `/api/files` (lõi), thông báo realtime ngoài bảng `notifications`.

pub(crate) mod overview; // w6: tìm kiếm + tổng quan
use crate::auth::{csrf_ok, err, AuthUser};
use crate::booking::{hours_between, shift_min};
use crate::meetings::{now_str, today_str, add_days};
use crate::tables_svc::{all, count, ids_p, insert_id, one, placeholders, pi, ps_, run, unaccent, vi, vs, P, R};
use async_trait::async_trait;
use axum::extract::{Extension, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use platform_core::entity::EntityAccess;
use platform_core::User;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

pub const PERM_ORG: &str = "drive.org.manage";
pub const PERM_QUOTA: &str = "drive.quota.manage";
pub const NONE: i32 = 0;
pub const VIEW: i32 = 1;
pub const ADD: i32 = 2;
pub const EDIT: i32 = 3;
pub const MANAGE: i32 = 4;
const TRASH_DAYS: i64 = 30;
const SPACES: [&str; 3] = ["my", "dept", "org"];
const MB: i64 = 1024 * 1024;
const DOC_MAX: usize = 2 * 1024 * 1024;
const TEXT_MAX: usize = 2 * 1024 * 1024;
const RECENT_KEEP: i64 = 200;
const COPY_MAX_ITEMS: i64 = 2000;
const ORG_SEED: [(&str, &str); 3] = [
    ("Quy chế, quy định nội bộ", "Quy chế làm việc, quy chế chi tiêu nội bộ, quy chế dân chủ, nội quy cơ quan và các quy định nội bộ khác"),
    ("Biểu mẫu", "Mẫu văn bản, biểu mẫu hành chính dùng chung của Ban"),
    ("Văn bản pháp luật", "Luật, nghị định, thông tư, văn bản hướng dẫn liên quan đến đầu tư xây dựng, bồi thường, tài chính…"),
];

// ── Lỗi ──────────────────────────────────────────────────────────────────────────────────────
fn e_bad(m: &str) -> Response {
    err(StatusCode::BAD_REQUEST, m)
}
fn e_forb(m: &str) -> Response {
    err(StatusCode::FORBIDDEN, m)
}
fn e_nf(m: &str) -> Response {
    err(StatusCode::NOT_FOUND, m)
}
fn e_conf(m: &str) -> Response {
    err(StatusCode::CONFLICT, m)
}
fn e_big(m: &str) -> Response {
    err(StatusCode::PAYLOAD_TOO_LARGE, m)
}
fn de(e: sqlx::Error) -> Response {
    tracing::error!("drive: lỗi CSDL: {e}");
    err(StatusCode::INTERNAL_SERVER_ERROR, "lỗi truy vấn")
}
fn bad<T>(m: &str) -> R<T> {
    Err(e_bad(m))
}
/// Lỗi thiếu trường bắt buộc: kèm `details` theo trường (khớp `validate` của Node).
fn bad_field<T>(field: &str, m: &str) -> R<T> {
    Err((StatusCode::BAD_REQUEST, Json(json!({ "error": m, "details": { field: m } }))).into_response())
}
fn forb<T>(m: &str) -> R<T> {
    Err(e_forb(m))
}
fn nf<T>(m: &str) -> R<T> {
    Err(e_nf(m))
}
type Out = Result<Response, Response>;
fn js(v: Value) -> Out {
    Ok(Json(v).into_response())
}
fn csrf(h: &HeaderMap) -> R<()> {
    if csrf_ok(h) { Ok(()) } else { Err(err(StatusCode::FORBIDDEN, "thiếu header X-Requested-With")) }
}

// ── Tiện ích JSON ────────────────────────────────────────────────────────────────────────────
fn oi(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(|x| x.as_i64())
}
fn os(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(|x| x.as_str()).map(String::from)
}
fn truthy(v: &Value, k: &str) -> bool {
    match v.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64() == Some(1),
        Some(Value::String(s)) => matches!(s.as_str(), "1" | "true" | "on"),
        _ => false,
    }
}
fn to_int(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n.as_i64().or_else(|| n.as_f64().filter(|f| f.fract() == 0.0).map(|f| f as i64)),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}
fn has(v: &Value, k: &str) -> bool {
    v.get(k).map_or(false, |x| !x.is_null())
}
/// Chuỗi từ body: `Ok(None)` = không gửi; kiểm độ dài (ký tự). `trim=false` giữ nguyên (nội dung soạn thảo).
fn body_str(b: &Value, k: &str, max: usize, label: &str, trim: bool) -> R<Option<String>> {
    match b.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => {
            let s = if trim { s.trim().to_string() } else { s.clone() };
            if s.chars().count() > max {
                return bad(&format!("{label} tối đa {max} ký tự"));
            }
            Ok(Some(s))
        }
        Some(o) => Ok(Some(o.to_string())),
    }
}
fn type_label(t: &str) -> &'static str {
    if t == "folder" { "thư mục" } else { "tệp" }
}
/// Lời lỗi chung khi không đủ quyền với mục được gửi theo id — KHÔNG kèm tên tệp / thư mục (giống hệt bản Node).
const NO_RIGHT: &str = "Bạn không có quyền với mục đã chọn";
/// Xóa vĩnh viễn: quản trị, chủ không gian cá nhân, hoặc người tạo CÒN quyền sửa hiện tại trên mục.
fn purge_allowed(is_admin: bool, my_owner: bool, creator: bool, level: i32) -> bool {
    is_admin || my_owner || (creator && level >= EDIT)
}
/// Người tạo / người xóa chỉ còn thao tác thùng rác (thấy, khôi phục) khi quyền HIỆN TẠI đủ mức sửa.
fn trash_actor_ok(level: i32) -> bool {
    level >= EDIT
}
fn ext_of(name: &str) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 => name[i..].to_lowercase(),
        _ => String::new(),
    }
}
fn text_mime(ext: &str) -> Option<&'static str> {
    match ext {
        ".txt" => Some("text/plain"),
        ".md" => Some("text/markdown"),
        ".csv" => Some("text/csv"),
        _ => None,
    }
}
fn fmt_size(b: i64) -> String {
    let mut x = b.max(0) as f64;
    let u = ["B", "KB", "MB", "GB", "TB"];
    let mut i = 0;
    while x >= 1024.0 && i < 4 {
        x /= 1024.0;
        i += 1;
    }
    if i == 0 { format!("{} {}", x as i64, u[i]) } else { format!("{:.1} {}", x, u[i]).replace('.', ",") }
}
fn trunc(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
fn in_clause(n: usize) -> String {
    placeholders(n)
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// LÀM SẠCH HTML (danh sách trắng) — port `html-sanitize.js`, không dùng thư viện ngoài.
// ══════════════════════════════════════════════════════════════════════════════════════════════
pub mod html {
    use std::collections::HashMap;

    const MAX_INPUT: usize = 3 * 1024 * 1024;

    fn allowed_attrs(tag: &str) -> Option<&'static [&'static str]> {
        Some(match tag {
            // Dòng 583: thẻ cấp khối mang thêm `data-k` — MÃ KHỐI, để bình luận và mục lục bám
            // vào nội dung chứ không bám vào vị trí. Giá trị bị kiểm chặt ở dưới.
            "p" | "h1" | "h2" | "h3" | "h4" | "ul" | "ol" | "blockquote" | "pre" | "table" => &["data-k"],
            // `span` mang `data-mention` (mã người được nhắc), `div` mang `data-embed`
            // (thẻ nhúng dẫn sang một thực thể khác) — cũng kiểm chặt ở dưới.
            "span" => &["data-mention"],
            "div" => &["data-k", "data-embed"],
            "br" | "b" | "strong" | "i" | "em" | "u" | "s" | "strike" | "sub" | "sup" | "li" | "code" | "hr" | "thead" | "tbody" | "tr" => &[],
            "th" | "td" => &["colspan", "rowspan"],
            "a" => &["href", "title"],
            _ => return None,
        })
    }
    /// Dòng 583 — các loại thực thể được nhúng thẻ. Chỉ những thứ trong ứng dụng này: nhúng một
    /// đường dẫn ngoài thì đã có thẻ `<a>`, không cần thẻ nhúng.
    pub const EMBED_KINDS: [&str; 5] = ["drive_file", "drive_doc", "task", "request", "goal"];
    fn is_void(t: &str) -> bool {
        t == "br" || t == "hr"
    }
    const DROP: [&str; 23] = [
        "script", "style", "iframe", "object", "embed", "noscript", "template", "textarea", "select", "option", "svg", "math", "head", "title",
        "xml", "frame", "frameset", "applet", "canvas", "audio", "video", "button", "form",
    ];

    pub enum Tok {
        Text(String),
        Open { tag: String, attrs: HashMap<String, String>, },
        Close(String),
    }

    fn named(e: &str) -> Option<&'static str> {
        Some(match e.to_ascii_lowercase().as_str() {
            "amp" => "&", "lt" => "<", "gt" => ">", "quot" => "\"", "apos" => "'", "nbsp" => " ", "ndash" => "–", "mdash" => "—",
            "hellip" => "…", "laquo" => "«", "raquo" => "»", "copy" => "©", "reg" => "®", "deg" => "°", "middot" => "·", "bull" => "•",
            _ => return None,
        })
    }
    /// Độ dài thực thể HTML bắt đầu tại `s[i]` ('&'), kể cả ';' tùy chọn khi giải mã; `None` nếu không phải thực thể.
    fn entity_len(s: &[char], i: usize, need_semi: bool) -> Option<usize> {
        let mut j = i + 1;
        let start = j;
        if s.get(j) == Some(&'#') {
            j += 1;
            let hex = matches!(s.get(j), Some('x') | Some('X'));
            if hex {
                j += 1;
            }
            let ds = j;
            while j < s.len() && (if hex { s[j].is_ascii_hexdigit() } else { s[j].is_ascii_digit() }) {
                j += 1;
            }
            let n = j - ds;
            if n == 0 || n > if hex { 6 } else { 7 } {
                return None;
            }
        } else {
            if !s.get(j).map_or(false, |c| c.is_ascii_alphabetic()) {
                return None;
            }
            while j < s.len() && s[j].is_ascii_alphanumeric() {
                j += 1;
            }
            let n = j - start;
            if !(2..=32).contains(&n) {
                return None;
            }
        }
        if s.get(j) == Some(&';') {
            Some(j + 1 - i)
        } else if need_semi {
            None
        } else {
            Some(j - i)
        }
    }
    pub fn decode_entities(input: &str) -> String {
        let s: Vec<char> = input.chars().collect();
        let mut out = String::new();
        let mut i = 0;
        while i < s.len() {
            if s[i] == '&' {
                if let Some(l) = entity_len(&s, i, false) {
                    let body: String = s[i + 1..i + l].iter().collect::<String>().trim_end_matches(';').to_string();
                    let rep = if let Some(num) = body.strip_prefix('#') {
                        let code = if let Some(h) = num.strip_prefix(['x', 'X']) { u32::from_str_radix(h, 16).ok() } else { num.parse::<u32>().ok() };
                        Some(code.and_then(char::from_u32).map(|c| c.to_string()).unwrap_or_default())
                    } else {
                        named(&body).map(String::from)
                    };
                    match rep {
                        Some(r) => out.push_str(&r),
                        None => out.extend(&s[i..i + l]),
                    }
                    i += l;
                    continue;
                }
            }
            out.push(s[i]);
            i += 1;
        }
        out
    }
    fn esc_text(t: &str) -> String {
        let s: Vec<char> = t.chars().collect();
        let mut out = String::new();
        for (i, c) in s.iter().enumerate() {
            match c {
                '&' => {
                    if entity_len(&s, i, true).is_some() { out.push('&') } else { out.push_str("&amp;") }
                }
                '<' => out.push_str("&lt;"),
                '>' => out.push_str("&gt;"),
                c => out.push(*c),
            }
        }
        out
    }
    pub fn esc_attr(t: &str) -> String {
        t.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;")
    }
    fn strip_ctl(s: &str) -> String {
        s.chars().filter(|c| { let n = *c as u32; !(n <= 8 || n == 0x0b || n == 0x0c || (0x0e..=0x1f).contains(&n) || n == 0x7f) }).collect()
    }
    pub fn safe_href(v: &str) -> Option<String> {
        let s: String = decode_entities(v).chars().filter(|c| { let n = *c as u32; !(n <= 0x20 || (0x7f..=0x9f).contains(&n)) }).collect();
        if s.is_empty() || s.chars().count() > 2000 {
            return None;
        }
        let l = s.to_ascii_lowercase();
        if l.starts_with("http://") || l.starts_with("https://") || l.starts_with("mailto:") || l.starts_with("tel:") {
            return Some(s);
        }
        if (s.starts_with('/') && !s.starts_with("//")) || s.starts_with('#') {
            return Some(s);
        }
        None
    }

    /// Phân tích một thẻ tại `h[i]` = '<'. Trả (đóng?, tên thẻ, thuộc tính, vị trí sau '>') hoặc None nếu không hợp lệ.
    fn parse_tag(h: &[char], i: usize) -> Option<(bool, String, HashMap<String, String>, usize)> {
        let mut j = i + 1;
        let closing = h.get(j) == Some(&'/');
        if closing {
            j += 1;
        }
        if !h.get(j).map_or(false, |c| c.is_ascii_alphabetic()) {
            return None;
        }
        let ns = j;
        while j < h.len() && (h[j].is_ascii_alphanumeric() || h[j] == '-') {
            j += 1;
        }
        let name: String = h[ns..j].iter().collect::<String>().to_ascii_lowercase();
        let mut attrs = HashMap::new();
        loop {
            while j < h.len() && h[j].is_whitespace() {
                j += 1;
            }
            match h.get(j) {
                None => return None,
                Some('>') => return Some((closing, name, attrs, j + 1)),
                Some('/') => {
                    j += 1;
                    continue;
                }
                _ => {}
            }
            let as_ = j;
            while j < h.len() && !h[j].is_whitespace() && !matches!(h[j], '"' | '\'' | '>' | '/' | '=') {
                j += 1;
            }
            if j == as_ {
                return None; // ký tự lạ (vd dấu nháy/bằng) → không phải thẻ hợp lệ
            }
            let an: String = h[as_..j].iter().collect::<String>().to_ascii_lowercase();
            let mut k = j;
            while k < h.len() && h[k].is_whitespace() {
                k += 1;
            }
            let mut val = String::new();
            if h.get(k) == Some(&'=') {
                k += 1;
                while k < h.len() && h[k].is_whitespace() {
                    k += 1;
                }
                match h.get(k) {
                    Some(q @ ('"' | '\'')) => {
                        let q = *q;
                        let vs = k + 1;
                        let mut e = vs;
                        while e < h.len() && h[e] != q {
                            e += 1;
                        }
                        if e >= h.len() {
                            return None;
                        }
                        val = h[vs..e].iter().collect();
                        k = e + 1;
                    }
                    Some(_) => {
                        let vs = k;
                        while k < h.len() && !h[k].is_whitespace() && !matches!(h[k], '"' | '\'' | '=' | '<' | '>' | '`') {
                            k += 1;
                        }
                        val = h[vs..k].iter().collect();
                    }
                    None => return None,
                }
                j = k;
            }
            attrs.entry(an).or_insert(val);
        }
    }

    pub fn tokenize(input: &str) -> Vec<Tok> {
        let cut: String = input.chars().take(MAX_INPUT).collect();
        let html: Vec<char> = strip_ctl(&cut).chars().collect();
        let lower: Vec<char> = html.iter().map(|c| c.to_ascii_lowercase()).collect();
        let mut out = vec![];
        let mut text = String::new();
        let mut i = 0;
        let n = html.len();
        let find = |pat: &str, from: usize| -> Option<usize> {
            let p: Vec<char> = pat.chars().collect();
            (from..n.saturating_sub(p.len() - 1)).find(|&k| lower[k..k + p.len()] == p[..])
        };
        while i < n {
            if html[i] != '<' {
                text.push(html[i]);
                i += 1;
                continue;
            }
            if lower[i..].starts_with(&['<', '!', '-', '-']) {
                i = find("-->", i + 4).map_or(n, |e| e + 3);
                continue;
            }
            if matches!(html.get(i + 1), Some('!') | Some('?')) {
                i = (i..n).find(|&k| html[k] == '>').map_or(n, |e| e + 1);
                continue;
            }
            let Some((closing, name, attrs, next)) = parse_tag(&html, i) else {
                text.push('<');
                i += 1;
                continue;
            };
            i = next;
            if !text.is_empty() {
                out.push(Tok::Text(std::mem::take(&mut text)));
            }
            if closing {
                out.push(Tok::Close(name));
                continue;
            }
            if DROP.contains(&name.as_str()) {
                // bỏ cả nội dung đến thẻ đóng tương ứng
                let pat = format!("</{name}");
                i = match find(&pat, i) {
                    Some(c) => (c..n).find(|&k| html[k] == '>').map_or(n, |e| e + 1),
                    None => n,
                };
                continue;
            }
            out.push(Tok::Open { tag: name, attrs });
        }
        if !text.is_empty() {
            out.push(Tok::Text(text));
        }
        out
    }

    /// Làm sạch HTML theo danh sách trắng.
    pub fn sanitize(input: &str) -> String {
        let mut stack: Vec<String> = vec![];
        let mut out = String::new();
        for t in tokenize(input) {
            match t {
                Tok::Text(s) => out.push_str(&esc_text(&s)),
                Tok::Open { tag, attrs } => {
                    let Some(allow) = allowed_attrs(&tag) else { continue };
                    let tag = if tag == "strike" { "s".to_string() } else { tag };
                    let mut a = String::new();
                    let mut href_ext = false;
                    for name in allow {
                        let Some(v) = attrs.get(*name) else { continue };
                        let v = match *name {
                            "href" => match safe_href(v) {
                                Some(h) => {
                                    let l = h.to_ascii_lowercase();
                                    href_ext = l.starts_with("http:") || l.starts_with("https:") || l.starts_with("mailto:") || l.starts_with("tel:");
                                    h
                                }
                                None => continue,
                            },
                            "colspan" | "rowspan" => match v.trim().parse::<i64>() {
                                Ok(k) if (1..=50).contains(&k) => k.to_string(),
                                _ => continue,
                            },
                            // Dòng 583: mã khối do MÁY CHỦ sinh — chữ thường và số, tối đa 16 ký
                            // tự. Người gửi đặt mã lạ thì bỏ, lần lưu này máy chủ cấp mã mới.
                            "data-k" => {
                                let k = v.trim().to_string();
                                if k.is_empty() || k.len() > 16 || !k.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()) {
                                    continue;
                                }
                                k
                            }
                            // Nhắc @: chỉ là MÃ người dùng. Người đó có tồn tại và có quyền xem tài
                            // liệu hay không thì `doc_content` kiểm, vì ở đây chưa có CSDL.
                            "data-mention" => match v.trim().parse::<i64>() {
                                Ok(k) if k > 0 => k.to_string(),
                                _ => continue,
                            },
                            // Thẻ nhúng: "<loại>:<mã>". Loại phải nằm trong danh sách, mã là số.
                            "data-embed" => {
                                let x = v.trim().to_string();
                                let hop_le = x
                                    .split_once(':')
                                    .is_some_and(|(k, i)| EMBED_KINDS.contains(&k) && i.parse::<i64>().is_ok_and(|n| n > 0));
                                if !hop_le {
                                    continue;
                                }
                                x
                            }
                            _ => decode_entities(v).chars().take(300).collect(),
                        };
                        a.push_str(&format!(" {name}=\"{}\"", esc_attr(&v)));
                    }
                    if tag == "a" && href_ext {
                        a.push_str(" target=\"_blank\" rel=\"noopener noreferrer\"");
                    }
                    out.push_str(&format!("<{tag}{a}>"));
                    if !is_void(&tag) {
                        stack.push(tag);
                    }
                }
                Tok::Close(tag) => {
                    if allowed_attrs(&tag).is_none() {
                        continue;
                    }
                    let tag = if tag == "strike" { "s".to_string() } else { tag };
                    if is_void(&tag) {
                        continue;
                    }
                    let Some(idx) = stack.iter().rposition(|t| *t == tag) else { continue };
                    while stack.len() > idx {
                        out.push_str(&format!("</{}>", stack.pop().unwrap_or_default()));
                    }
                }
            }
        }
        while let Some(t) = stack.pop() {
            out.push_str(&format!("</{t}>"));
        }
        out
    }

    /// Trích chữ thuần từ HTML.
    pub fn to_text(input: &str) -> String {
        const BLOCK: [&str; 14] = ["p", "div", "h1", "h2", "h3", "h4", "li", "tr", "blockquote", "pre", "table", "ul", "ol", "hr"];
        let mut out = String::new();
        for t in tokenize(input) {
            match t {
                Tok::Text(s) => out.push_str(&decode_entities(&s)),
                Tok::Open { tag, .. } if tag == "br" => out.push('\n'),
                Tok::Close(tag) if BLOCK.contains(&tag.as_str()) => out.push('\n'),
                Tok::Close(tag) if tag == "td" || tag == "th" => out.push('\t'),
                _ => {}
            }
        }
        let mut s = out.replace('\u{a0}', " ");
        while s.contains(" \n") || s.contains("\t\n") {
            s = s.replace(" \n", "\n").replace("\t\n", "\n");
        }
        while s.contains("\n\n\n") {
            s = s.replace("\n\n\n", "\n\n");
        }
        s.trim().to_string()
    }
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// XUẤT WORD (.docx) — port `docx-export.js`; gói ZIP tự dựng (kiểu lưu "store", không cần thư viện).
// ══════════════════════════════════════════════════════════════════════════════════════════════
pub mod docx {
    use super::html::{decode_entities, tokenize, Tok};

    const FONT: &str = "Times New Roman";
    const BASE_SZ: u32 = 26; // nửa điểm (13pt)

    #[derive(Clone, Default)]
    struct Fmt {
        b: bool,
        i: bool,
        u: bool,
        strike: bool,
        mono: bool,
        th: bool,
        sz: Option<u32>,
        color: Option<&'static str>,
        vert: Option<&'static str>,
        href: String,
    }
    struct Cell {
        blocks: Vec<String>,
        span: usize,
    }
    #[derive(Default)]
    struct Table {
        rows: Vec<Vec<Cell>>,
        in_row: bool,
        in_cell: bool,
    }
    struct Para {
        ppr: String,
        runs: String,
        kind: &'static str,
    }
    #[derive(Default)]
    struct Builder {
        body: Vec<String>,
        fmt: Vec<Fmt>,
        lists: Vec<(bool, u32)>, // (đánh số?, số hiện tại)
        tables: Vec<Table>,
        para: Option<Para>,
    }

    fn xml_esc(s: &str) -> String {
        let mut o = String::with_capacity(s.len());
        for c in s.chars() {
            match c {
                '&' => o.push_str("&amp;"),
                '<' => o.push_str("&lt;"),
                '>' => o.push_str("&gt;"),
                '"' => o.push_str("&quot;"),
                '\t' | '\n' | '\r' => o.push(c),
                '\u{fffe}' | '\u{ffff}' => {}
                c if (c as u32) < 0x20 => {}
                c => o.push(c),
            }
        }
        o
    }
    fn run_xml(text: &str, f: &Fmt) -> String {
        let font = if f.mono { "Courier New" } else { FONT };
        let mut r = format!(r#"<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:cs="{font}" w:eastAsia="{font}"/>"#);
        if f.b { r.push_str("<w:b/><w:bCs/>"); }
        if f.i { r.push_str("<w:i/><w:iCs/>"); }
        if f.strike { r.push_str("<w:strike/>"); }
        if let Some(c) = f.color { r.push_str(&format!(r#"<w:color w:val="{c}"/>"#)); }
        let sz = f.sz.unwrap_or(BASE_SZ);
        r.push_str(&format!(r#"<w:sz w:val="{sz}"/><w:szCs w:val="{sz}"/>"#));
        if f.u { r.push_str(r#"<w:u w:val="single"/>"#); }
        if let Some(v) = f.vert { r.push_str(&format!(r#"<w:vertAlign w:val="{v}"/>"#)); }
        format!(r#"<w:r><w:rPr>{r}</w:rPr><w:t xml:space="preserve">{}</w:t></w:r>"#, xml_esc(text))
    }
    const BR_RUN: &str = "<w:r><w:br/></w:r>";

    fn kind_of(tag: &str) -> &'static str {
        match tag {
            "h1" => "h1",
            "h2" => "h2",
            "h3" => "h3",
            "h4" => "h4",
            "li" => "li",
            "blockquote" => "blockquote",
            "pre" => "pre",
            _ => "",
        }
    }

    impl Builder {
        fn cur_fmt(&self) -> Fmt {
            let mut f = Fmt::default();
            for x in &self.fmt {
                f.b |= x.b;
                f.i |= x.i;
                f.u |= x.u;
                f.strike |= x.strike;
                f.mono |= x.mono;
                f.color = x.color.or(f.color);
                f.vert = x.vert.or(f.vert);
            }
            let kind = self.para.as_ref().map_or("", |p| p.kind);
            let head = match kind {
                "h1" => Some((32, false)),
                "h2" => Some((28, false)),
                "h3" => Some((26, false)),
                "h4" => Some((26, true)),
                _ => None,
            };
            if let Some((sz, italic)) = head {
                f.sz = Some(sz);
                f.b = true;
                f.i |= italic;
            }
            f.mono |= kind == "pre";
            f
        }
        fn push_block(&mut self, x: String) {
            if let Some(t) = self.tables.last_mut() {
                if t.in_cell {
                    if let Some(c) = t.rows.last_mut().and_then(|r| r.last_mut()) {
                        c.blocks.push(x);
                        return;
                    }
                }
            }
            self.body.push(x);
        }
        fn start_para(&mut self, kind: &'static str, prefix: &str) {
            self.end_para();
            let mut ppr = String::from(if kind.starts_with('h') {
                r#"<w:keepNext/><w:spacing w:before="200" w:after="100"/>"#
            } else {
                r#"<w:spacing w:before="0" w:after="120" w:line="288" w:lineRule="auto"/>"#
            });
            if kind == "li" {
                let lv = self.lists.len().saturating_sub(1);
                ppr.push_str(&format!(r#"<w:ind w:left="{}" w:hanging="340"/>"#, 567 + lv * 425));
            }
            if kind == "blockquote" {
                ppr.push_str(r#"<w:ind w:left="567"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="9AA5B1"/></w:pBdr>"#);
            }
            if let Some(n) = kind.strip_prefix('h').and_then(|n| n.parse::<u32>().ok()) {
                ppr.push_str(&format!(r#"<w:outlineLvl w:val="{}"/>"#, n - 1));
            }
            self.para = Some(Para { ppr, runs: String::new(), kind });
            if !prefix.is_empty() {
                let r = run_xml(prefix, &self.cur_fmt());
                self.add(&r);
            }
        }
        fn end_para(&mut self) {
            if let Some(p) = self.para.take() {
                self.push_block(format!("<w:p><w:pPr>{}</w:pPr>{}</w:p>", p.ppr, p.runs));
            }
        }
        fn ensure_para(&mut self) {
            if self.para.is_none() {
                self.start_para(if self.lists.is_empty() { "" } else { "li" }, "");
            }
        }
        fn add(&mut self, run: &str) {
            if let Some(p) = self.para.as_mut() {
                p.runs.push_str(run);
            }
        }
        fn text(&mut self, raw: &str) {
            let mut text = decode_entities(raw);
            let pre = self.para.as_ref().is_some_and(|p| p.kind == "pre");
            if !pre {
                let mut o = String::with_capacity(text.len());
                let mut ws = false;
                for c in text.chars() {
                    if matches!(c, '\r' | '\n' | '\t' | ' ') {
                        if !ws { o.push(' '); }
                        ws = true;
                    } else {
                        o.push(c);
                        ws = false;
                    }
                }
                text = o;
            }
            if self.para.is_none() && text.trim().is_empty() {
                return;
            }
            self.ensure_para();
            let f = self.cur_fmt();
            if pre {
                for (i, line) in text.split('\n').enumerate() {
                    if i > 0 { self.add(BR_RUN); }
                    if !line.is_empty() { self.add(&run_xml(line, &f)); }
                }
            } else if !text.is_empty() {
                self.add(&run_xml(&text, &f));
            }
        }
        fn end_table(&mut self) {
            let Some(t) = self.tables.pop() else { return };
            let cols = t.rows.iter().map(|r| r.iter().map(|c| c.span).sum::<usize>()).max().unwrap_or(1).max(1);
            let w = 9355 / cols;
            let grid: String = (0..cols).map(|_| format!(r#"<w:gridCol w:w="{w}"/>"#)).collect();
            let borders: String = ["top", "left", "bottom", "right", "insideH", "insideV"]
                .iter()
                .map(|k| format!(r#"<w:{k} w:val="single" w:sz="4" w:space="0" w:color="808080"/>"#))
                .collect();
            let rows: String = t
                .rows
                .iter()
                .map(|r| {
                    let cells: String = r
                        .iter()
                        .map(|c| {
                            let span = if c.span > 1 { format!(r#"<w:gridSpan w:val="{}"/>"#, c.span) } else { String::new() };
                            let inner = if c.blocks.is_empty() { "<w:p/>".to_string() } else { c.blocks.concat() };
                            format!(r#"<w:tc><w:tcPr><w:tcW w:w="{}" w:type="dxa"/>{span}</w:tcPr>{inner}</w:tc>"#, w * c.span)
                        })
                        .collect();
                    format!("<w:tr>{cells}</w:tr>")
                })
                .collect();
            self.push_block(format!(
                r#"<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>{borders}</w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{rows}</w:tbl>"#
            ));
            self.push_block(r#"<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>"#.to_string());
        }
        fn tag(&mut self, tag: &str, open: Option<&std::collections::HashMap<String, String>>) {
            let is_open = open.is_some();
            let inline = match tag {
                "b" | "strong" => Some(Fmt { b: true, ..Default::default() }),
                "i" | "em" => Some(Fmt { i: true, ..Default::default() }),
                "u" => Some(Fmt { u: true, ..Default::default() }),
                "s" | "strike" => Some(Fmt { strike: true, ..Default::default() }),
                "sub" => Some(Fmt { vert: Some("subscript"), ..Default::default() }),
                "sup" => Some(Fmt { vert: Some("superscript"), ..Default::default() }),
                "code" => Some(Fmt { mono: true, ..Default::default() }),
                "span" => Some(Fmt::default()),
                _ => None,
            };
            if let Some(f) = inline {
                if is_open { self.fmt.push(f); } else { self.fmt.pop(); }
                return;
            }
            match tag {
                "a" => {
                    if let Some(a) = open {
                        let href = a.get("href").map(|h| decode_entities(h)).unwrap_or_default();
                        self.fmt.push(Fmt { u: true, color: Some("1F4E79"), href, ..Default::default() });
                    } else if let Some(f) = self.fmt.pop() {
                        let l = f.href.to_ascii_lowercase();
                        if l.starts_with("http:") || l.starts_with("https:") {
                            self.ensure_para();
                            let note = Fmt { sz: Some(22), color: Some("5B6B7B"), ..Default::default() };
                            self.add(&run_xml(&format!(" ({})", f.href), &note));
                        }
                    }
                }
                "br" => {
                    self.ensure_para();
                    self.add(BR_RUN);
                }
                "p" | "div" => {
                    if is_open { self.start_para(if self.lists.is_empty() { "" } else { "li" }, ""); } else { self.end_para(); }
                }
                "h1" | "h2" | "h3" | "h4" | "blockquote" | "pre" => {
                    if is_open { self.start_para(kind_of(tag), ""); } else { self.end_para(); }
                }
                "hr" => {
                    self.end_para();
                    self.push_block(r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="9AA5B1"/></w:pBdr></w:pPr></w:p>"#.to_string());
                }
                "ul" | "ol" => {
                    self.end_para();
                    if is_open { self.lists.push((tag == "ol", 0)); } else { self.lists.pop(); }
                }
                "li" => {
                    if !is_open {
                        self.end_para();
                        return;
                    }
                    let depth = self.lists.len();
                    let prefix = match self.lists.last_mut() {
                        Some(l) => {
                            l.1 += 1;
                            if l.0 { format!("{}. ", l.1) } else if depth > 1 { "– ".to_string() } else { "• ".to_string() }
                        }
                        None => "• ".to_string(),
                    };
                    self.start_para("li", &prefix);
                }
                "table" => {
                    self.end_para();
                    if is_open { self.tables.push(Table::default()); } else { self.end_table(); }
                }
                "tr" => {
                    if self.tables.is_empty() { return; }
                    self.end_para();
                    if let Some(t) = self.tables.last_mut() {
                        t.in_row = is_open;
                        if is_open { t.rows.push(vec![]); }
                    }
                }
                "td" | "th" => {
                    if self.tables.is_empty() { return; }
                    self.end_para();
                    if let Some(a) = open {
                        let span = a.get("colspan").and_then(|v| v.trim().parse::<usize>().ok()).unwrap_or(1).clamp(1, 50);
                        if let Some(t) = self.tables.last_mut() {
                            if !t.in_row {
                                t.rows.push(vec![]);
                                t.in_row = true;
                            }
                            if let Some(r) = t.rows.last_mut() { r.push(Cell { blocks: vec![], span }); }
                            t.in_cell = true;
                        }
                        if tag == "th" { self.fmt.push(Fmt { b: true, th: true, ..Default::default() }); }
                    } else {
                        if tag == "th" && self.fmt.last().is_some_and(|f| f.th) { self.fmt.pop(); }
                        if let Some(t) = self.tables.last_mut() { t.in_cell = false; }
                    }
                }
                _ => {}
            }
        }
    }

    /// Chuyển HTML đã làm sạch thành phần thân `word/document.xml`.
    pub fn html_to_body(input: &str) -> String {
        let mut b = Builder::default();
        for t in tokenize(input) {
            match t {
                Tok::Text(s) => b.text(&s),
                Tok::Open { tag, attrs } => b.tag(&tag, Some(&attrs)),
                Tok::Close(tag) => b.tag(&tag, None),
            }
        }
        b.end_para();
        b.body.concat()
    }

    fn crc32(data: &[u8]) -> u32 {
        let mut c = 0xFFFF_FFFFu32;
        for &byte in data {
            c ^= byte as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 };
            }
        }
        !c
    }
    fn zip_store(entries: &[(&str, &[u8])]) -> Vec<u8> {
        fn u16le(v: &mut Vec<u8>, x: u16) { v.extend_from_slice(&x.to_le_bytes()); }
        fn u32le(v: &mut Vec<u8>, x: u32) { v.extend_from_slice(&x.to_le_bytes()); }
        const DATE: u16 = 0x21; // 1980-01-01
        let mut out = vec![];
        let mut central = vec![];
        for (name, data) in entries {
            let (crc, len, offset) = (crc32(data), data.len() as u32, out.len() as u32);
            u32le(&mut out, 0x0403_4b50);
            for x in [20, 0x0800, 0, 0, DATE] { u16le(&mut out, x); }
            for x in [crc, len, len] { u32le(&mut out, x); }
            u16le(&mut out, name.len() as u16);
            u16le(&mut out, 0);
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(data);

            u32le(&mut central, 0x0201_4b50);
            for x in [20, 20, 0x0800, 0, 0, DATE] { u16le(&mut central, x); }
            for x in [crc, len, len] { u32le(&mut central, x); }
            for x in [name.len() as u16, 0, 0, 0, 0] { u16le(&mut central, x); }
            u32le(&mut central, 0);
            u32le(&mut central, offset);
            central.extend_from_slice(name.as_bytes());
        }
        let (start, size, n) = (out.len() as u32, central.len() as u32, entries.len() as u16);
        out.extend_from_slice(&central);
        u32le(&mut out, 0x0605_4b50);
        for x in [0, 0, n, n] { u16le(&mut out, x); }
        u32le(&mut out, size);
        u32le(&mut out, start);
        u16le(&mut out, 0);
        out
    }

    /// Tên tệp tải xuống, mã hóa phần trăm như `encodeURIComponent`.
    pub fn file_name(name: &str) -> String {
        let mut clean = String::new();
        let mut bad = false;
        for c in name.chars() {
            if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                if !bad { clean.push('-'); }
                bad = true;
            } else {
                clean.push(c);
                bad = false;
            }
        }
        let mut clean: String = clean.chars().take(150).collect();
        if clean.is_empty() { clean = "tai-lieu".into(); }
        clean.push_str(".docx");
        clean
            .bytes()
            .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
            .collect()
    }

    /// Dựng gói .docx (A4, lề theo Nghị định 30/2020/NĐ-CP, Times New Roman 13).
    pub fn build(input: &str, title: &str) -> Vec<u8> {
        let title_xml = if title.is_empty() {
            String::new()
        } else {
            let f = Fmt { b: true, sz: Some(28), ..Default::default() };
            format!(r#"<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="240"/></w:pPr>{}</w:p>"#, run_xml(title, &f))
        };
        let mut body = html_to_body(input);
        if body.is_empty() { body = "<w:p/>".into(); }
        let doc = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>{title_xml}{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body>
</w:document>"#
        );
        const TYPES: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>"#;
        const RELS: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
        zip_store(&[("[Content_Types].xml", TYPES.as_bytes()), ("_rels/.rels", RELS.as_bytes()), ("word/document.xml", doc.as_bytes())])
    }
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// SERVICE — quyền per-object, truy vấn cây thư mục
// ══════════════════════════════════════════════════════════════════════════════════════════════
const FOLDER_SQL: &str = "SELECT d.*, cu.full_name AS created_by_name, du.full_name AS deleted_by_name, \
      (SELECT COUNT(*) FROM drive_folders c WHERE c.parent_id = d.id AND c.deleted_at IS NULL) \
        + (SELECT COUNT(*) FROM drive_files x WHERE x.folder_id = d.id AND x.deleted_at IS NULL) AS item_count, \
      EXISTS (SELECT 1 FROM drive_shares s WHERE s.item_type = 'folder' AND s.item_id = d.id) AS shared \
    FROM drive_folders d LEFT JOIN users cu ON cu.id = d.created_by LEFT JOIN users du ON du.id = d.deleted_by";
const FILE_SQL: &str = "SELECT f.*, cu.full_name AS created_by_name, uu.full_name AS updated_by_name, du.full_name AS deleted_by_name, \
      EXISTS (SELECT 1 FROM drive_shares s WHERE s.item_type = 'file' AND s.item_id = f.id) AS shared \
    FROM drive_files f LEFT JOIN users cu ON cu.id = f.created_by LEFT JOIN users uu ON uu.id = f.updated_by LEFT JOIN users du ON du.id = f.deleted_by";

#[derive(Clone)]
pub struct DriveService {
    pub(crate) db: SqlitePool,
    upload_dir: PathBuf,
}

/// Ngữ cảnh một yêu cầu: người dùng + chuỗi phòng + bảng chia sẻ (tính một lần).
pub struct Cx<'a> {
    pub u: &'a User,
    pub depts: Vec<i64>,
    pub sm: HashMap<String, i32>,
}
pub struct Acc {
    pub level: i32,
    pub trashed: bool,
    pub chain: Vec<Value>,
}
/// Vị trí đích (thư mục hoặc gốc không gian).
#[derive(Clone)]
pub struct Cont {
    pub space: String,
    pub owner_id: Option<i64>,
    pub department_id: Option<i64>,
    pub folder_id: Option<i64>,
    pub level: i32,
    pub folder: Option<Value>,
}
impl Cont {
    /// Vị trí chứa trực tiếp mục `it` (để kiểm tên trùng khi đổi tên).
    fn parent_of(typ: &str, it: &Value) -> Cont {
        Cont {
            space: vs(it, "space"),
            owner_id: oi(it, "owner_id"),
            department_id: oi(it, "department_id"),
            folder_id: oi(it, if typ == "folder" { "parent_id" } else { "folder_id" }),
            level: NONE,
            folder: None,
        }
    }
}

impl DriveService {
    pub fn new(db: SqlitePool, upload_dir: PathBuf) -> Self {
        Self { db, upload_dir }
    }

    pub async fn get_folder(&self, id: i64) -> Option<Value> {
        if id <= 0 { return None; }
        one(&self.db, "SELECT * FROM drive_folders WHERE id = ?", &[P::I(id)]).await
    }
    pub async fn get_file(&self, id: i64) -> Option<Value> {
        if id <= 0 { return None; }
        one(&self.db, "SELECT * FROM drive_files WHERE id = ?", &[P::I(id)]).await
    }
    pub async fn get_item(&self, typ: &str, id: i64) -> Option<Value> {
        match typ {
            "folder" => self.get_folder(id).await,
            "file" => self.get_file(id).await,
            _ => None,
        }
    }
    pub async fn name_of(&self, uid: Option<i64>) -> String {
        match uid {
            Some(u) => one(&self.db, "SELECT full_name FROM users WHERE id = ?", &[P::I(u)]).await.map(|r| vs(&r, "full_name")).unwrap_or_default(),
            None => String::new(),
        }
    }
    pub async fn dept_name(&self, id: Option<i64>) -> String {
        match id {
            Some(d) => one(&self.db, "SELECT name FROM departments WHERE id = ?", &[P::I(d)]).await.map(|r| vs(&r, "name")).unwrap_or_default(),
            None => String::new(),
        }
    }
    /// Chuỗi thư mục từ `folder_id` lên gốc (gồm chính nó).
    pub async fn folder_chain(&self, folder_id: Option<i64>) -> Vec<Value> {
        let mut out = vec![];
        let mut seen = HashSet::new();
        let mut id = folder_id;
        while let Some(i) = id {
            if !seen.insert(i) || out.len() >= 64 { break; }
            let Some(f) = self.get_folder(i).await else { break };
            id = oi(&f, "parent_id");
            out.push(f);
        }
        out
    }
    /// Phòng của người dùng và các phòng cấp trên.
    async fn user_dept_chain(&self, u: &User) -> Vec<i64> {
        let mut out = vec![];
        let mut id = u.department_id;
        while let Some(d) = id {
            if out.contains(&d) { break; }
            out.push(d);
            id = one(&self.db, "SELECT parent_id FROM departments WHERE id = ?", &[P::I(d)]).await.and_then(|r| oi(&r, "parent_id"));
        }
        out
    }
    pub async fn cx<'a>(&self, u: &'a User) -> Cx<'a> {
        let depts = self.user_dept_chain(u).await;
        let mut ps = vec![P::I(u.id)];
        let mut sql = "SELECT item_type, item_id, permission FROM drive_shares WHERE (target_type = 'user' AND target_id = ?)".to_string();
        if !depts.is_empty() {
            sql.push_str(&format!(" OR (target_type = 'dept' AND target_id IN ({}))", in_clause(depts.len())));
            ps.extend(ids_p(&depts));
        }
        let mut sm: HashMap<String, i32> = HashMap::new();
        for r in all(&self.db, &sql, &ps).await {
            let k = format!("{}:{}", vs(&r, "item_type"), vi(&r, "item_id"));
            let lv = if vs(&r, "permission") == "edit" { EDIT } else { VIEW };
            let e = sm.entry(k).or_insert(0);
            if *e < lv { *e = lv; }
        }
        Cx { u, depts, sm }
    }
    pub async fn accessible_depts(&self, cx: &Cx<'_>) -> Vec<Value> {
        let rows = all(&self.db, "SELECT id, name FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name", &[]).await;
        if cx.u.is_admin { return rows; }
        let ids: HashSet<i64> = cx.depts.iter().chain(cx.u.managed_dept_ids.iter()).copied().collect();
        rows.into_iter().filter(|d| ids.contains(&vi(d, "id"))).collect()
    }

    /// Quyền gốc theo không gian (chưa tính chia sẻ).
    pub fn base_level(&self, cx: &Cx<'_>, it: &Value) -> i32 {
        let u = cx.u;
        if u.is_admin { return MANAGE; }
        match vs(it, "space").as_str() {
            "my" => if oi(it, "owner_id") == Some(u.id) { MANAGE } else { NONE },
            "dept" => {
                let d = oi(it, "department_id");
                match d {
                    Some(d) if u.managed_dept_ids.contains(&d) => MANAGE,
                    Some(d) if cx.depts.contains(&d) => if oi(it, "created_by") == Some(u.id) { MANAGE } else { ADD },
                    _ => NONE,
                }
            }
            "org" => if u.can(PERM_ORG) { MANAGE } else { VIEW },
            _ => NONE,
        }
    }
    pub fn space_level(&self, cx: &Cx<'_>, space: &str, owner: Option<i64>, dept: Option<i64>) -> i32 {
        self.base_level(cx, &json!({"space": space, "owner_id": owner, "department_id": dept, "created_by": null}))
    }
    fn share_level_from(cx: &Cx<'_>, file_id: Option<i64>, folder_ids: &[i64]) -> i32 {
        let mut lv = NONE;
        if let Some(f) = file_id { lv = lv.max(*cx.sm.get(&format!("file:{f}")).unwrap_or(&0)); }
        for id in folder_ids { lv = lv.max(*cx.sm.get(&format!("folder:{id}")).unwrap_or(&0)); }
        lv
    }
    /// Quyền thực tế = max(quyền gốc, chia sẻ trên chính mục và mọi thư mục cha).
    pub async fn access(&self, cx: &Cx<'_>, typ: &str, it: &Value) -> Acc {
        let chain = self.folder_chain(if typ == "folder" { oi(it, "id") } else { oi(it, "folder_id") }).await;
        let trashed = has(it, "deleted_at") || chain.iter().any(|f| has(f, "deleted_at"));
        let ids: Vec<i64> = chain.iter().map(|f| vi(f, "id")).collect();
        let level = self.base_level(cx, it).max(Self::share_level_from(cx, if typ == "file" { oi(it, "id") } else { None }, &ids));
        Acc { level, trashed, chain }
    }
    /// Quyền xem tệp (entity `drive_file`) theo `access`; tệp trong thùng rác cần quyền sửa.
    pub async fn can_view_file(&self, u: &User, id: i64) -> bool {
        let Some(f) = self.get_file(id).await else { return false };
        let cx = self.cx(u).await;
        let a = self.access(&cx, "file", &f).await;
        if a.trashed { a.level >= EDIT } else { a.level >= VIEW }
    }
    // Thùng rác: mọi thao tác kiểm lại quyền HIỆN TẠI (`level` = `access(..).level`: quyền gốc + chia sẻ trên chính mục
    // và thư mục cha). Chỉ riêng việc "từng tạo / từng xóa" (created_by / deleted_by) KHÔNG đủ khi đã bị gỡ chia sẻ
    // hoặc rời phòng.
    fn can_purge(u: &User, it: &Value, level: i32) -> bool {
        purge_allowed(u.is_admin, vs(it, "space") == "my" && oi(it, "owner_id") == Some(u.id), oi(it, "created_by") == Some(u.id), level)
    }
    async fn can_see_in_trash(&self, cx: &Cx<'_>, typ: &str, it: &Value) -> bool {
        // Quản trị, chủ không gian cá nhân, phụ trách phòng, quản lý tài liệu cơ quan, người tạo còn thuộc phòng.
        if self.base_level(cx, it) >= MANAGE { return true; }
        if oi(it, "deleted_by") != Some(cx.u.id) && oi(it, "created_by") != Some(cx.u.id) { return false; }
        trash_actor_ok(self.access(cx, typ, it).await.level) // người tạo / người xóa: phải còn quyền sửa
    }
    async fn can_restore(&self, cx: &Cx<'_>, typ: &str, it: &Value) -> bool {
        trash_actor_ok(self.access(cx, typ, it).await.level)
    }

    /// Bổ sung `type/level/can/shared` vào một dòng danh sách.
    pub fn out(&self, cx: &Cx<'_>, typ: &str, mut row: Value, level: i32) -> Value {
        let purge = Self::can_purge(cx.u, &row, level);
        if let Some(o) = row.as_object_mut() {
            o.insert("type".into(), json!(typ));
            o.insert("level".into(), json!(level));
            let sh = o.get("shared").and_then(|x| x.as_i64()).unwrap_or(0) != 0;
            o.insert("shared".into(), json!(sh));
            if typ == "file" && !o.get("kind").map_or(false, |k| k.as_str().map_or(false, |s| !s.is_empty())) {
                o.insert("kind".into(), json!("file"));
            }
            o.insert("can".into(), json!({"view": level >= VIEW, "add": typ == "folder" && level >= ADD, "edit": level >= EDIT, "manage": level >= MANAGE, "purge": purge}));
        }
        row
    }

    fn container_where(c: &Cont, col: &str, a: &str) -> (String, Vec<P>) {
        if let Some(f) = c.folder_id { return (format!("{a}.{col} = ?"), vec![P::I(f)]); }
        match c.space.as_str() {
            "my" => (format!("{a}.{col} IS NULL AND {a}.space = 'my' AND {a}.owner_id = ?"), vec![pi(c.owner_id)]),
            "dept" => (format!("{a}.{col} IS NULL AND {a}.space = 'dept' AND {a}.department_id = ?"), vec![pi(c.department_id)]),
            _ => (format!("{a}.{col} IS NULL AND {a}.space = 'org'"), vec![]),
        }
    }
    pub async fn list_children(&self, cx: &Cx<'_>, c: &Cont, inherited: i32) -> (Vec<Value>, Vec<Value>) {
        let (fw, fp) = Self::container_where(c, "parent_id", "d");
        let (iw, ip) = Self::container_where(c, "folder_id", "f");
        let mut folders = vec![];
        for d in all(&self.db, &format!("{FOLDER_SQL} WHERE d.deleted_at IS NULL AND {fw} ORDER BY d.name COLLATE NOCASE"), &fp).await {
            let lv = self.base_level(cx, &d).max(inherited).max(Self::share_level_from(cx, None, &[vi(&d, "id")]));
            if lv >= VIEW { folders.push(self.out(cx, "folder", d, lv)); }
        }
        let mut files = vec![];
        for f in all(&self.db, &format!("{FILE_SQL} WHERE f.deleted_at IS NULL AND {iw} ORDER BY f.name COLLATE NOCASE"), &ip).await {
            let lv = self.base_level(cx, &f).max(inherited).max(Self::share_level_from(cx, Some(vi(&f, "id")), &[]));
            if lv >= VIEW { files.push(self.out(cx, "file", f, lv)); }
        }
        (folders, files)
    }

    /// Tên không trùng trong cùng vị trí: "Báo cáo.docx" → "Báo cáo (2).docx".
    pub async fn unique_name(&self, c: &Cont, name: &str, typ: &str, exclude: Option<i64>) -> String {
        let (aw, mut ap) = Self::container_where(c, "parent_id", "d");
        let (bw, bp) = Self::container_where(c, "folder_id", "f");
        let mut names: HashSet<String> = HashSet::new();
        for x in all(&self.db, &format!("SELECT d.id, d.name FROM drive_folders d WHERE d.deleted_at IS NULL AND {aw}"), &ap).await {
            if !(typ == "folder" && Some(vi(&x, "id")) == exclude) { names.insert(vs(&x, "name").to_lowercase()); }
        }
        ap = bp;
        for x in all(&self.db, &format!("SELECT f.id, f.name FROM drive_files f WHERE f.deleted_at IS NULL AND {bw}"), &ap).await {
            if !(typ == "file" && Some(vi(&x, "id")) == exclude) { names.insert(vs(&x, "name").to_lowercase()); }
        }
        if !names.contains(&name.to_lowercase()) { return name.to_string(); }
        let dot = name.rfind('.');
        let has_ext = typ == "file" && dot.map_or(false, |d| d > 0 && name.len() - d <= 10);
        let (base, ext) = if has_ext { name.split_at(dot.unwrap_or(0)) } else { (name, "") };
        for i in 2..10000 {
            let n = format!("{base} ({i}){ext}");
            if !names.contains(&n.to_lowercase()) { return n; }
        }
        format!("{base} ({}){ext}", now_str())
    }
    pub fn clean_name(name: &str) -> R<String> {
        let s: String = name.chars().filter(|c| { let n = *c as u32; !(n <= 0x1f || n == 0x7f) }).map(|c| if c == '\\' || c == '/' { '-' } else { c }).collect();
        let s = trunc(s.split_whitespace().collect::<Vec<_>>().join(" ").trim(), 255);
        if s.is_empty() { return bad("Tên không được để trống"); }
        Ok(s)
    }
    pub async fn descendant_folder_ids(&self, root: i64) -> Vec<i64> {
        let mut ids = vec![root];
        let mut i = 0;
        while i < ids.len() && ids.len() < 100000 {
            for r in all(&self.db, "SELECT id FROM drive_folders WHERE parent_id = ?", &[P::I(ids[i])]).await {
                let id = vi(&r, "id");
                if !ids.contains(&id) { ids.push(id); }
            }
            i += 1;
        }
        ids
    }
    /// Chuyển thư mục sang không gian khác: cập nhật cả cây con.
    pub async fn set_space_deep(&self, folder_id: i64, c: &Cont) -> R<()> {
        let ids = self.descendant_folder_ids(folder_id).await;
        let mut ps = vec![P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id)];
        ps.extend(ids_p(&ids));
        let inn = in_clause(ids.len());
        run(&self.db, &format!("UPDATE drive_folders SET space = ?, owner_id = ?, department_id = ? WHERE id IN ({inn})"), &ps).await.map_err(|e| e)?;
        run(&self.db, &format!("UPDATE drive_files SET space = ?, owner_id = ?, department_id = ? WHERE folder_id IN ({inn})"), &ps).await?;
        Ok(())
    }

    /// Xác định vị trí đích (thêm/di chuyển) và kiểm tra quyền thêm.
    pub async fn resolve_container(&self, cx: &Cx<'_>, folder_id: Option<i64>, space: Option<&str>, dept_in: Option<i64>) -> R<Cont> {
        if let Some(fid) = folder_id {
            let Some(f) = self.get_folder(fid).await else { return nf("Không tìm thấy thư mục đích") };
            let a = self.access(cx, "folder", &f).await;
            if a.level < VIEW { return forb("Bạn không có quyền truy cập thư mục này"); }
            if a.trashed { return bad("Thư mục đích đang ở thùng rác"); }
            if a.level < ADD { return forb("Bạn không có quyền thêm tài liệu vào thư mục này"); }
            return Ok(Cont { space: vs(&f, "space"), owner_id: oi(&f, "owner_id"), department_id: oi(&f, "department_id"), folder_id: Some(fid), level: a.level, folder: Some(f) });
        }
        let space = space.unwrap_or("my");
        if !SPACES.contains(&space) { return bad("Không gian lưu trữ không hợp lệ"); }
        let dept = if space == "dept" { dept_in.filter(|d| *d > 0).or(cx.u.department_id) } else { None };
        if space == "dept" {
            let Some(d) = dept else { return bad("Bạn chưa thuộc phòng ban nào") };
            if one(&self.db, "SELECT 1 AS x FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(d)]).await.is_none() { return bad("Phòng không tồn tại"); }
        }
        let owner = if space == "my" { Some(cx.u.id) } else { None };
        let level = self.space_level(cx, space, owner, dept);
        if level < ADD {
            return forb(if space == "org" { "Chỉ người được giao quản lý Tài liệu chung cơ quan mới được thêm tài liệu" } else { "Bạn không có quyền thêm tài liệu vào không gian này" });
        }
        Ok(Cont { space: space.into(), owner_id: owner, department_id: dept, folder_id: None, level, folder: None })
    }

    pub async fn space_name(&self, cx: &Cx<'_>, it: &Value) -> String {
        match vs(it, "space").as_str() {
            "my" => if oi(it, "owner_id") == Some(cx.u.id) { "Tài liệu của tôi".into() } else { format!("Tài liệu của {}", self.name_of(oi(it, "owner_id")).await) },
            "dept" => format!("Tài liệu phòng: {}", self.dept_name(oi(it, "department_id")).await),
            _ => "Tài liệu chung cơ quan".into(),
        }
    }
    /// Đường dẫn hiển thị (không lộ tên thư mục người dùng không được xem).
    pub async fn location(&self, cx: &Cx<'_>, typ: &str, it: &Value) -> String {
        let mut chain = self.folder_chain(oi(it, if typ == "folder" { "parent_id" } else { "folder_id" })).await;
        chain.reverse();
        if self.space_level(cx, &vs(it, "space"), oi(it, "owner_id"), oi(it, "department_id")) >= VIEW {
            let mut parts = vec![self.space_name(cx, it).await];
            parts.extend(chain.iter().map(|f| vs(f, "name")));
            return parts.join(" / ");
        }
        let mut idx = None;
        for (i, f) in chain.iter().enumerate() {
            if self.access(cx, "folder", f).await.level >= VIEW { idx = Some(i); break; }
        }
        let mut parts = vec!["Được chia sẻ với tôi".to_string()];
        if let Some(i) = idx { parts.extend(chain[i..].iter().map(|f| vs(f, "name"))); }
        parts.join(" / ")
    }
    pub async fn link_of(&self, cx: &Cx<'_>, typ: &str, it: &Value) -> String {
        let id = vi(it, "id");
        if typ == "folder" { return format!("/drive?folder={id}"); }
        if let Some(fid) = oi(it, "folder_id") {
            if let Some(f) = self.get_folder(fid).await {
                let fa = self.access(cx, "folder", &f).await;
                if fa.level >= VIEW && !fa.trashed { return format!("/drive?folder={fid}&file={id}"); }
            }
        } else if self.space_level(cx, &vs(it, "space"), oi(it, "owner_id"), oi(it, "department_id")) >= VIEW {
            let sp = vs(it, "space");
            let d = if sp == "dept" { format!("&dept={}", oi(it, "department_id").unwrap_or(0)) } else { String::new() };
            return format!("/drive?space={sp}{d}&file={id}");
        }
        format!("/drive?space=shared&file={id}")
    }

    pub async fn shared_items(&self, cx: &Cx<'_>) -> (Vec<Value>, Vec<Value>) {
        let mut ps = vec![P::I(cx.u.id)];
        let mut sql = "SELECT s.*, u.full_name AS shared_by_name FROM drive_shares s LEFT JOIN users u ON u.id = s.created_by WHERE (s.target_type = 'user' AND s.target_id = ?)".to_string();
        if !cx.depts.is_empty() {
            sql.push_str(&format!(" OR (s.target_type = 'dept' AND s.target_id IN ({}))", in_clause(cx.depts.len())));
            ps.extend(ids_p(&cx.depts));
        }
        sql.push_str(" ORDER BY s.created_at DESC, s.id DESC");
        let (mut folders, mut files) = (vec![], vec![]);
        let mut seen = HashSet::new();
        for s in all(&self.db, &sql, &ps).await {
            let typ = vs(&s, "item_type");
            let key = format!("{typ}:{}", vi(&s, "item_id"));
            if !seen.insert(key) { continue; }
            let sqlx_ = if typ == "folder" { format!("{FOLDER_SQL} WHERE d.id = ?") } else { format!("{FILE_SQL} WHERE f.id = ?") };
            let Some(it) = one(&self.db, &sqlx_, &[P::I(vi(&s, "item_id"))]).await else { continue };
            if (vs(&it, "space") == "my" && oi(&it, "owner_id") == Some(cx.u.id)) || oi(&it, "created_by") == Some(cx.u.id) { continue; }
            let a = self.access(cx, &typ, &it).await;
            if a.trashed || a.level < VIEW { continue; }
            let mut o = self.out(cx, &typ, it, a.level);
            if let Some(m) = o.as_object_mut() {
                m.insert("shared_by_name".into(), s.get("shared_by_name").cloned().unwrap_or(Value::Null));
                m.insert("shared_at".into(), s.get("created_at").cloned().unwrap_or(Value::Null));
                m.insert("share_permission".into(), s.get("permission").cloned().unwrap_or(Value::Null));
                m.insert("share_target".into(), s.get("target_type").cloned().unwrap_or(Value::Null));
            }
            if typ == "folder" { folders.push(o) } else { files.push(o) }
        }
        (folders, files)
    }

    pub async fn trash_items(&self, cx: &Cx<'_>) -> (Vec<Value>, Vec<Value>) {
        let now = now_str();
        let mut res = (vec![], vec![]);
        for (typ, sql) in [("folder", format!("{FOLDER_SQL} WHERE d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC")), ("file", format!("{FILE_SQL} WHERE f.deleted_at IS NOT NULL ORDER BY f.deleted_at DESC"))] {
            for it in all(&self.db, &sql, &[]).await {
                if !self.can_see_in_trash(cx, typ, &it).await { continue; }
                let lv = self.access(cx, typ, &it).await.level;
                let days = (hours_between(&vs(&it, "deleted_at"), &now) / 24.0).floor() as i64;
                let loc = self.location(cx, typ, &it).await;
                let can_restore = self.can_restore(cx, typ, &it).await;
                let mut o = self.out(cx, typ, it, lv);
                if let Some(m) = o.as_object_mut() {
                    m.insert("days_left".into(), json!((TRASH_DAYS - days).max(0)));
                    m.insert("location".into(), json!(loc));
                    if let Some(c) = m.get_mut("can").and_then(|c| c.as_object_mut()) { c.insert("restore".into(), json!(can_restore)); }
                }
                if typ == "folder" { res.0.push(o) } else { res.1.push(o) }
            }
        }
        res
    }

    pub async fn search(&self, cx: &Cx<'_>, q: &str, limit: usize) -> Vec<Value> {
        let nq = unaccent(q.trim());
        if nq.is_empty() { return vec![]; }
        let mut res = vec![];
        for d in all(&self.db, &format!("{FOLDER_SQL} WHERE d.deleted_at IS NULL ORDER BY d.updated_at DESC"), &[]).await {
            if !unaccent(&vs(&d, "name")).contains(&nq) { continue; }
            let a = self.access(cx, "folder", &d).await;
            if a.trashed || a.level < VIEW { continue; }
            let loc = self.location(cx, "folder", &d).await;
            let mut o = self.out(cx, "folder", d, a.level);
            if let Some(m) = o.as_object_mut() { m.insert("location".into(), json!(loc)); }
            res.push(o);
            if res.len() >= limit { return res; }
        }
        for f in all(&self.db, &format!("{FILE_SQL} WHERE f.deleted_at IS NULL ORDER BY f.updated_at DESC"), &[]).await {
            if !unaccent(&format!("{} {}", vs(&f, "name"), vs(&f, "description"))).contains(&nq) { continue; }
            let a = self.access(cx, "file", &f).await;
            if a.trashed || a.level < VIEW { continue; }
            let loc = self.location(cx, "file", &f).await;
            let mut o = self.out(cx, "file", f, a.level);
            if let Some(m) = o.as_object_mut() { m.insert("location".into(), json!(loc)); }
            res.push(o);
            if res.len() >= limit { break; }
        }
        res
    }

    /// Các vị trí được thêm/di chuyển tài liệu tới (hộp thoại "Di chuyển").
    pub async fn targets(&self, cx: &Cx<'_>) -> Vec<Value> {
        let mut list: Vec<Value> = vec![];
        let mut seen: HashSet<i64> = HashSet::new();
        let push_folder = |list: &mut Vec<Value>, seen: &mut HashSet<i64>, f: &Value, path: String| {
            let id = vi(f, "id");
            if !seen.insert(id) { return; }
            list.push(json!({"key": format!("f{id}"), "label": path, "space": f.get("space"), "dept_id": f.get("department_id"), "folder_id": id}));
        };
        let mut spaces: Vec<(&str, Option<i64>, Option<i64>, String)> = vec![("my", Some(cx.u.id), None, "Tài liệu của tôi".into())];
        for d in self.accessible_depts(cx).await { spaces.push(("dept", None, Some(vi(&d, "id")), format!("Tài liệu phòng: {}", vs(&d, "name")))); }
        spaces.push(("org", None, None, "Tài liệu chung cơ quan".into()));
        for (space, owner, dept, label) in spaces {
            if self.space_level(cx, space, owner, dept) >= ADD {
                let key = format!("{space}{}", dept.map(|d| format!(":{d}")).unwrap_or_default());
                list.push(json!({"key": key, "label": label, "space": space, "dept_id": dept, "folder_id": null}));
            }
            let (cond, ps): (&str, Vec<P>) = match space { "my" => ("owner_id = ?", vec![pi(owner)]), "dept" => ("department_id = ?", vec![pi(dept)]), _ => ("1 = 1", vec![]) };
            let mut full = vec![P::S(space.into())];
            full.extend(ps);
            let rows = all(&self.db, &format!("SELECT * FROM drive_folders WHERE deleted_at IS NULL AND space = ? AND {cond} ORDER BY name COLLATE NOCASE"), &full).await;
            let map: HashMap<i64, &Value> = rows.iter().map(|f| (vi(f, "id"), f)).collect();
            for f in &rows {
                // đường dẫn từ gốc; tổ tiên đã bị xóa → không hiển thị
                let mut names = vec![];
                let mut cur: Option<&Value> = Some(f);
                let mut guard = 0;
                let mut complete = false;
                while let Some(c) = cur {
                    guard += 1;
                    if guard > 64 { break; }
                    names.insert(0, vs(c, "name"));
                    match oi(c, "parent_id") { None => { complete = true; break; } Some(p) => cur = map.get(&p).copied() }
                }
                if !complete { continue; }
                let ids: Vec<i64> = self.folder_chain(Some(vi(f, "id"))).await.iter().map(|x| vi(x, "id")).collect();
                let flv = self.base_level(cx, f).max(Self::share_level_from(cx, None, &ids));
                if flv >= ADD { push_folder(&mut list, &mut seen, f, format!("{label} / {}", names.join(" / "))); }
            }
        }
        // Thư mục được chia sẻ quyền chỉnh sửa (và thư mục con)
        let mut shared: Vec<(&String, &i32)> = cx.sm.iter().filter(|(k, v)| **v >= ADD && k.starts_with("folder:")).collect();
        shared.sort();
        for (k, _) in shared {
            let Ok(id) = k[7..].parse::<i64>() else { continue };
            let Some(root) = self.get_folder(id).await else { continue };
            if self.access(cx, "folder", &root).await.trashed { continue; }
            let mut stack = vec![(root.clone(), format!("Được chia sẻ: {}", vs(&root, "name")))];
            while let Some((f, path)) = stack.pop() {
                push_folder(&mut list, &mut seen, &f, path.clone());
                for c in all(&self.db, "SELECT * FROM drive_folders WHERE parent_id = ? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE", &[P::I(vi(&f, "id"))]).await.into_iter().rev() {
                    let p = format!("{path} / {}", vs(&c, "name"));
                    stack.push((c, p));
                }
            }
        }
        list
    }

    // ── Xóa vĩnh viễn ──────────────────────────────────────────────────────────────────────
    /// Xóa vĩnh viễn danh sách mục (kèm cây con, mọi phiên bản, tệp trên đĩa). Trả số tệp vật lý đã xóa.
    pub async fn purge(&self, items: &[(String, i64)], user_id: Option<i64>) -> R<i64> {
        let mut unlink: Vec<Value> = vec![];
        let mut tx = self.db.begin().await.map_err(de)?;
        for (typ, id) in items {
            let file_ids: Vec<i64> = if typ == "folder" {
                let ids = self.descendant_folder_ids(*id).await;
                let inn = in_clause(ids.len());
                let fids: Vec<i64> = all(&self.db, &format!("SELECT id FROM drive_files WHERE folder_id IN ({inn})"), &ids_p(&ids)).await.iter().map(|r| vi(r, "id")).collect();
                for sql in [
                    format!("DELETE FROM drive_shares WHERE item_type = 'folder' AND item_id IN ({inn})"),
                    format!("DELETE FROM drive_favorites WHERE item_type = 'folder' AND item_id IN ({inn})"),
                    format!("DELETE FROM drive_recent WHERE item_type = 'folder' AND item_id IN ({inn})"),
                    format!("DELETE FROM drive_folders WHERE id IN ({inn})"),
                ] {
                    let mut q = sqlx::query(sqlx::AssertSqlSafe(sql));
                    for i in &ids { q = q.bind(*i); }
                    q.execute(&mut *tx).await.map_err(de)?;
                }
                fids
            } else {
                vec![*id]
            };
            for fid in file_ids {
                let mut vids: Vec<i64> = all(&self.db, "SELECT file_id FROM drive_versions WHERE drive_file_id = ?", &[P::I(fid)]).await.iter().map(|r| vi(r, "file_id")).collect();
                if let Some(df) = self.get_file(fid).await { if let Some(c) = oi(&df, "current_file_id") { if !vids.contains(&c) { vids.push(c); } } }
                for pid in vids {
                    if let Some(f) = one(&self.db, "SELECT * FROM files WHERE id = ?", &[P::I(pid)]).await {
                        if !has(&f, "deleted_at") {
                            sqlx::query("UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?").bind(now_str()).bind(user_id).bind(pid).execute(&mut *tx).await.map_err(de)?;
                            unlink.push(f);
                        }
                    }
                }
                for sql in [
                    "DELETE FROM drive_versions WHERE drive_file_id = ?",
                    "DELETE FROM drive_docs WHERE drive_file_id = ?",
                    "DELETE FROM drive_doc_versions WHERE drive_file_id = ?",
                    "DELETE FROM drive_favorites WHERE item_type = 'file' AND item_id = ?",
                    "DELETE FROM drive_recent WHERE item_type = 'file' AND item_id = ?",
                    "DELETE FROM drive_shares WHERE item_type = 'file' AND item_id = ?",
                    "DELETE FROM drive_files WHERE id = ?",
                ] {
                    sqlx::query(sql).bind(fid).execute(&mut *tx).await.map_err(de)?;
                }
            }
        }
        tx.commit().await.map_err(de)?;
        let mut n = 0;
        for f in &unlink {
            if let Some(p) = self.abs_path(f) {
                if std::fs::remove_file(p).is_ok() { n += 1; }
            }
        }
        Ok(unlink.len().max(n) as i64)
    }
    /// Đường dẫn tuyệt đối của tệp lõi; chặn thoát khỏi thư mục tải lên.
    fn abs_path(&self, f: &Value) -> Option<PathBuf> {
        let rel = vs(f, "stored_path");
        if rel.is_empty() || rel.contains("..") || rel.starts_with('/') || rel.starts_with('\\') || rel.contains(':') { return None; }
        Some(self.upload_dir.join(rel))
    }
    /// Tự xóa vĩnh viễn mục ở thùng rác quá 30 ngày (Nền gọi hằng ngày, ~02:40).
    pub async fn purge_expired(&self) -> R<usize> {
        let cutoff = format!("{} 00:00:00", add_days(&today_str(), -TRASH_DAYS));
        let mut items: Vec<(String, i64)> = vec![];
        for r in all(&self.db, "SELECT id FROM drive_folders WHERE deleted_at IS NOT NULL AND deleted_at < ?", &[P::S(cutoff.clone())]).await { items.push(("folder".into(), vi(&r, "id"))); }
        for r in all(&self.db, "SELECT id FROM drive_files WHERE deleted_at IS NOT NULL AND deleted_at < ?", &[P::S(cutoff)]).await { items.push(("file".into(), vi(&r, "id"))); }
        if items.is_empty() { return Ok(0); }
        let n = self.purge(&items, None).await?;
        self.audit(None, "drive.auto_purge", "drive", None, &format!("Tự động xóa vĩnh viễn {} mục quá {TRASH_DAYS} ngày trong thùng rác ({n} tệp)", items.len()), None).await;
        Ok(items.len())
    }

    // ── Thống kê dung lượng ────────────────────────────────────────────────────────────────
    pub async fn stats(&self, cx: &Cx<'_>) -> Value {
        let rows = all(&self.db, "SELECT df.id, df.space, df.owner_id, df.department_id, df.deleted_at, df.size, \
              (SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.deleted_at IS NULL AND f.id IN (SELECT v.file_id FROM drive_versions v WHERE v.drive_file_id = df.id)) \
              + (CASE WHEN df.kind = 'doc' THEN df.size + (SELECT COALESCE(SUM(dv.size), 0) FROM drive_doc_versions dv WHERE dv.drive_file_id = df.id) ELSE 0 END) AS all_size \
            FROM drive_files df", &[]).await;
        let bucket = |filter: &dyn Fn(&Value) -> bool| -> Map<String, Value> {
            let (mut files, mut size, mut all_size, mut tf, mut ts) = (0i64, 0i64, 0i64, 0i64, 0i64);
            for r in rows.iter().filter(|r| filter(r)) {
                if has(r, "deleted_at") { tf += 1; ts += vi(r, "all_size"); } else { files += 1; size += vi(r, "size"); all_size += vi(r, "all_size"); }
            }
            let mut m = Map::new();
            m.insert("files".into(), json!(files)); m.insert("size".into(), json!(size)); m.insert("all_size".into(), json!(all_size));
            m.insert("trash_files".into(), json!(tf)); m.insert("trash_size".into(), json!(ts));
            m
        };
        let with = |key: Option<String>, label: String, mut b: Map<String, Value>| -> Value {
            if let Some(k) = key { b.insert("key".into(), json!(k)); }
            b.insert("label".into(), json!(label));
            Value::Object(b)
        };
        let uid = cx.u.id;
        let mut items = vec![with(Some("my".into()), "Tài liệu của tôi".into(), bucket(&|r| vs(r, "space") == "my" && oi(r, "owner_id") == Some(uid)))];
        for d in self.accessible_depts(cx).await {
            let did = vi(&d, "id");
            items.push(with(Some(format!("dept:{did}")), format!("Tài liệu phòng: {}", vs(&d, "name")), bucket(&|r| vs(r, "space") == "dept" && oi(r, "department_id") == Some(did))));
        }
        items.push(with(Some("org".into()), "Tài liệu chung cơ quan".into(), bucket(&|r| vs(r, "space") == "org")));
        let mut res = json!({"items": items});
        if cx.u.is_admin {
            res["personal_total"] = with(None, "Tài liệu cá nhân (mọi người dùng)".into(), bucket(&|r| vs(r, "space") == "my"));
            res["total"] = with(None, "Toàn hệ thống".into(), bucket(&|_| true));
        }
        res
    }

    // ── Nhật ký + thông báo (best-effort) ──────────────────────────────────────────────────
    pub async fn audit(&self, uid: Option<i64>, action: &str, entity: &str, entity_id: Option<i64>, summary: &str, data: Option<Value>) {
        let _ = sqlx::query("INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(uid).bind(action).bind(entity).bind(entity_id).bind(trunc(summary, 500))
            .bind(data.map(|d| d.to_string())).bind(now_str()).execute(&self.db).await;
    }
    #[allow(clippy::too_many_arguments)]
    /// Dòng 583 — người này có còn làm việc không. Nhắc một tài khoản đã nghỉ thì thông báo rơi
    /// vào khoảng không.
    pub async fn user_active(&self, uid: i64) -> bool {
        count(&self.db, "SELECT COUNT(*) FROM users WHERE id = ? AND status = 'active' AND deleted_at IS NULL", &[P::I(uid)]).await > 0
    }
    /// Dòng 583 — người được nhắc có THẬT SỰ xem được tài liệu này không.
    ///
    /// Nhắc tên KHÔNG phải cách chia sẻ: nếu báo cho người chưa có quyền thì một cái @ là lộ tên
    /// tài liệu cho người ngoài. Dựng đúng bối cảnh quyền của chính người đó rồi hỏi lại.
    pub async fn user_can_view_doc(&self, uid: i64, doc_id: i64) -> bool {
        let Ok(Some(nguoi)) = platform_core::rbac::load_user(&self.db, uid).await else { return false };
        let Some(it) = self.get_file(doc_id).await else { return false };
        let cx = self.cx(&nguoi).await;
        let a = self.access(&cx, "file", &it).await;
        a.level >= VIEW && !a.trashed
    }
    /// Dòng 583 — tên của một thẻ nhúng, CHỈ khi người đang hỏi có quyền xem nó.
    ///
    /// `(tên, xem được)`. Không xem được thì tên rỗng — màn hình hiện “không có quyền xem” chứ
    /// không hiện tên, vì chính cái tên đã là thông tin.
    pub async fn giai_nghia_nhung(&self, cx: &Cx<'_>, kind: &str, id: i64) -> (String, bool) {
        match kind {
            "drive_file" | "drive_doc" => {
                let Some(it) = self.get_file(id).await else { return (String::new(), false) };
                let a = self.access(cx, "file", &it).await;
                if a.level < VIEW || a.trashed {
                    return (String::new(), false);
                }
                (vs(&it, "name"), true)
            }
            // Các phân hệ khác: chỉ đọc tên khi người hỏi nằm trong danh sách được xem của chính
            // bản ghi đó. Làm bằng truy vấn riêng từng bảng thay vì gọi chéo sang phân hệ, để
            // không phải dựng cả bối cảnh quyền của phân hệ kia trong một lần đọc tên.
            "task" => self.ten_neu_duoc("SELECT title AS ten FROM tasks WHERE id = ? AND deleted_at IS NULL", "SELECT COUNT(*) FROM tasks t WHERE t.id = ?1 AND (t.assignee_id = ?2 OR t.created_by = ?2 OR EXISTS (SELECT 1 FROM task_watchers w WHERE w.task_id = t.id AND w.user_id = ?2))", id, cx.u.id).await,
            "request" => self.ten_neu_duoc("SELECT title AS ten FROM requests WHERE id = ? AND deleted_at IS NULL", "SELECT COUNT(*) FROM requests r WHERE r.id = ?1 AND (r.requester_id = ?2 OR EXISTS (SELECT 1 FROM req_approvers a JOIN req_steps s ON s.id = a.step_id WHERE s.request_id = r.id AND a.user_id = ?2) OR EXISTS (SELECT 1 FROM req_followers f WHERE f.request_id = r.id AND f.user_id = ?2))", id, cx.u.id).await,
            "goal" => self.ten_neu_duoc("SELECT title AS ten FROM gl_goals WHERE id = ? AND deleted_at IS NULL", "SELECT COUNT(*) FROM gl_goals g WHERE g.id = ?1 AND (g.visibility <> 'private' OR g.owner_id = ?2 OR g.created_by = ?2 OR EXISTS (SELECT 1 FROM gl_goal_viewers v WHERE v.goal_id = g.id AND v.user_id = ?2))", id, cx.u.id).await,
            _ => (String::new(), false),
        }
    }
    async fn ten_neu_duoc(&self, sql_ten: &str, sql_quyen: &str, id: i64, uid: i64) -> (String, bool) {
        if count(&self.db, sql_quyen, &[P::I(id), P::I(uid)]).await == 0 {
            return (String::new(), false);
        }
        match one(&self.db, sql_ten, &[P::I(id)]).await {
            Some(r) => (vs(&r, "ten"), true),
            None => (String::new(), false),
        }
    }
    pub async fn notify(&self, ids: &[i64], typ: &str, title: &str, body: Option<&str>, link: &str, entity: Option<&str>, entity_id: Option<i64>, actor: i64) {
        let mut seen: Vec<i64> = vec![];
        for id in ids.iter().copied().filter(|i| *i != 0 && *i != actor) {
            if seen.contains(&id) { continue; }
            seen.push(id);
            let _ = sqlx::query("INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)")
                .bind(id).bind(typ).bind(trunc(title, 300)).bind(body.map(|b| trunc(b, 1000))).bind(link).bind(entity).bind(entity_id).bind(actor).bind(now_str())
                .execute(&self.db).await;
        }
    }
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// EXTRA — hạn mức, gần đây/yêu thích, khóa mềm, tài liệu soạn thảo, sao chép, tệp văn bản
// ══════════════════════════════════════════════════════════════════════════════════════════════
enum Op {
    Folder { name: String, desc: Option<String>, parent: Option<usize> },
    File { name: String, src: Value, parent: Option<usize>, doc_html: Option<String>, phys: Option<Phys> },
}
struct Phys {
    original_name: String,
    stored_path: String,
    mime: Option<String>,
    size: i64,
    sha256: Option<String>,
}

impl DriveService {
    // ── Cấu hình (bảng settings: value là JSON) ───────────────────────────────────────────
    async fn setting_f64(&self, key: &str, def: f64) -> f64 {
        match one(&self.db, "SELECT value FROM settings WHERE key = ?", &[P::S(key.into())]).await {
            Some(r) => os(&r, "value").and_then(|s| s.trim().trim_matches('"').parse::<f64>().ok()).filter(|v| v.is_finite()).unwrap_or(def),
            None => def,
        }
    }
    async fn set_setting(&self, key: &str, v: i64, uid: i64) -> R<()> {
        run(&self.db, "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) \
                       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
            &[P::S(key.into()), P::S(v.to_string()), P::S(now_str()), P::I(uid)]).await?;
        Ok(())
    }

    // ── Hạn mức dung lượng ──────────────────────────────────────────────────────────────────
    pub async fn default_mb(&self, scope: &str) -> i64 {
        let def = if scope == "user" { 2048.0 } else { 20480.0 };
        let v = self.setting_f64(&format!("drive.quota.{scope}_mb"), def).await;
        if v >= 0.0 { v as i64 } else { def as i64 }
    }
    pub async fn quota_mb(&self, scope: &str, id: i64) -> i64 {
        match one(&self.db, "SELECT quota_mb FROM drive_quotas WHERE scope = ? AND target_id = ?", &[P::S(scope.into()), P::I(id)]).await {
            Some(r) if oi(&r, "quota_mb").is_some() => oi(&r, "quota_mb").unwrap_or(0),
            _ => self.default_mb(scope).await,
        }
    }
    /// Dung lượng đã dùng (byte), gồm mọi phiên bản và mục trong thùng rác (chưa xóa vĩnh viễn).
    pub async fn used_bytes(&self, scope: &str, id: i64) -> i64 {
        let c = if scope == "user" { "df.space = 'my' AND df.owner_id = ?" } else { "df.space = 'dept' AND df.department_id = ?" };
        let p = [P::I(id)];
        let files = count(&self.db, &format!("SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.deleted_at IS NULL AND f.id IN (SELECT v.file_id FROM drive_versions v JOIN drive_files df ON df.id = v.drive_file_id WHERE {c})"), &p).await;
        let docs = count(&self.db, &format!("SELECT COALESCE(SUM(df.size), 0) FROM drive_files df WHERE df.kind = 'doc' AND {c}"), &p).await;
        let dv = count(&self.db, &format!("SELECT COALESCE(SUM(dv.size), 0) FROM drive_doc_versions dv JOIN drive_files df ON df.id = dv.drive_file_id WHERE {c}"), &p).await;
        files + docs + dv
    }
    pub async fn quota_info(&self, scope: &str, id: i64) -> Value {
        let q = self.quota_mb(scope, id).await;
        let used = self.used_bytes(scope, id).await;
        let pct = if q > 0 { ((used as f64 / (q * MB) as f64) * 1000.0).round() / 10.0 } else { 0.0 };
        let pct = pct.min(100.0);
        // Số tròn in không có phần thập phân (khớp JSON của Node).
        let pct = if pct.fract() == 0.0 { json!(pct as i64) } else { json!(pct) };
        json!({"scope": scope, "id": id, "quota_mb": q, "quota_bytes": if q > 0 { q * MB } else { 0 }, "used": used, "unlimited": q == 0, "pct": pct})
    }
    /// 413 nếu thêm `add` byte vào vị trí `c` làm vượt hạn mức. Không gian chung cơ quan không giới hạn.
    pub async fn check_quota(&self, c: &Cont, add: i64) -> R<()> {
        let (scope, id) = match c.space.as_str() {
            "my" => ("user", c.owner_id),
            "dept" => ("dept", c.department_id),
            _ => return Ok(()),
        };
        let Some(id) = id else { return Ok(()) };
        if add <= 0 { return Ok(()); }
        let q = self.quota_mb(scope, id).await;
        if q == 0 { return Ok(()); }
        let used = self.used_bytes(scope, id).await;
        if used + add > q * MB {
            let whr = if scope == "user" { format!("Tài liệu của {}", self.name_of(Some(id)).await) } else { format!("Tài liệu phòng {}", self.dept_name(Some(id)).await) };
            return Err(e_big(&format!(
                "Vượt hạn mức dung lượng của {whr}: đã dùng {} trên {}, cần thêm {}. Hãy dọn bớt tài liệu (kể cả thùng rác) hoặc đề nghị quản trị nâng hạn mức.",
                fmt_size(used), fmt_size(q * MB), fmt_size(add)
            )));
        }
        Ok(())
    }
    /// Dung lượng của một mục (thư mục: cả cây; tệp: mọi phiên bản).
    pub async fn item_bytes(&self, typ: &str, id: i64) -> i64 {
        let file_ids: Vec<i64> = if typ == "folder" {
            let ids = self.descendant_folder_ids(id).await;
            all(&self.db, &format!("SELECT id FROM drive_files WHERE folder_id IN ({})", in_clause(ids.len())), &ids_p(&ids)).await.iter().map(|r| vi(r, "id")).collect()
        } else {
            vec![id]
        };
        if file_ids.is_empty() { return 0; }
        let inn = in_clause(file_ids.len());
        let p = ids_p(&file_ids);
        count(&self.db, &format!("SELECT COALESCE(SUM(f.size), 0) FROM files f WHERE f.deleted_at IS NULL AND f.id IN (SELECT file_id FROM drive_versions WHERE drive_file_id IN ({inn}))"), &p).await
            + count(&self.db, &format!("SELECT COALESCE(SUM(size), 0) FROM drive_files WHERE kind = 'doc' AND id IN ({inn})"), &p).await
            + count(&self.db, &format!("SELECT COALESCE(SUM(size), 0) FROM drive_doc_versions WHERE drive_file_id IN ({inn})"), &p).await
    }

    // ── Gần đây, yêu thích ──────────────────────────────────────────────────────────────────
    pub async fn touch_recent(&self, uid: i64, typ: &str, id: i64) {
        let _ = run(&self.db, "INSERT INTO drive_recent (user_id, item_type, item_id, viewed_at) VALUES (?, ?, ?, ?) \
                               ON CONFLICT(user_id, item_type, item_id) DO UPDATE SET viewed_at = excluded.viewed_at",
            &[P::I(uid), P::S(typ.into()), P::I(id), P::S(now_str())]).await;
        if count(&self.db, "SELECT COUNT(*) FROM drive_recent WHERE user_id = ?", &[P::I(uid)]).await > RECENT_KEEP + 20 {
            let _ = run(&self.db, "DELETE FROM drive_recent WHERE user_id = ? AND rowid NOT IN (SELECT rowid FROM drive_recent WHERE user_id = ? ORDER BY viewed_at DESC LIMIT ?)",
                &[P::I(uid), P::I(uid), P::I(RECENT_KEEP)]).await;
        }
    }
    pub async fn fav_set(&self, uid: i64) -> HashSet<String> {
        all(&self.db, "SELECT item_type, item_id FROM drive_favorites WHERE user_id = ?", &[P::I(uid)]).await.iter().map(|r| format!("{}:{}", vs(r, "item_type"), vi(r, "item_id"))).collect()
    }
    pub async fn mark_fav(&self, uid: i64, folders: &mut [Value], files: &mut [Value]) {
        let s = self.fav_set(uid).await;
        for it in folders.iter_mut().chain(files.iter_mut()) {
            let k = format!("{}:{}", vs(it, "type"), vi(it, "id"));
            if let Some(m) = it.as_object_mut() { m.insert("favorite".into(), json!(s.contains(&k))); }
        }
    }
    async fn items_from(&self, cx: &Cx<'_>, rows: Vec<Value>, extra_key: &str) -> (Vec<Value>, Vec<Value>) {
        let (mut folders, mut files) = (vec![], vec![]);
        for r in rows {
            let typ = vs(&r, "item_type");
            let sql = if typ == "folder" { format!("{FOLDER_SQL} WHERE d.id = ?") } else { format!("{FILE_SQL} WHERE f.id = ?") };
            let Some(it) = one(&self.db, &sql, &[P::I(vi(&r, "item_id"))]).await else { continue };
            let a = self.access(cx, &typ, &it).await;
            if a.trashed || a.level < VIEW { continue; }
            let loc = self.location(cx, &typ, &it).await;
            let link = self.link_of(cx, &typ, &it).await;
            let mut o = self.out(cx, &typ, it, a.level);
            if let Some(m) = o.as_object_mut() {
                m.insert("location".into(), json!(loc));
                m.insert("link".into(), json!(link));
                m.insert(extra_key.into(), r.get("at").cloned().unwrap_or(Value::Null));
            }
            if typ == "folder" { folders.push(o) } else { files.push(o) }
        }
        (folders, files)
    }
    pub async fn favorites(&self, cx: &Cx<'_>) -> (Vec<Value>, Vec<Value>) {
        let rows = all(&self.db, "SELECT item_type, item_id, created_at AS at FROM drive_favorites WHERE user_id = ? ORDER BY created_at DESC LIMIT 500", &[P::I(cx.u.id)]).await;
        let (mut a, mut b) = self.items_from(cx, rows, "favorited_at").await;
        self.mark_fav(cx.u.id, &mut a, &mut b).await;
        (a, b)
    }
    pub async fn recent(&self, cx: &Cx<'_>) -> (Vec<Value>, Vec<Value>) {
        let rows = all(&self.db, "SELECT item_type, item_id, viewed_at AS at FROM drive_recent WHERE user_id = ? ORDER BY viewed_at DESC LIMIT 80", &[P::I(cx.u.id)]).await;
        let (mut a, mut b) = self.items_from(cx, rows, "viewed_at").await;
        a.truncate(50);
        b.truncate(50);
        self.mark_fav(cx.u.id, &mut a, &mut b).await;
        (a, b)
    }

    // ── Khóa mềm khi sửa ────────────────────────────────────────────────────────────────────
    pub async fn lock_minutes(&self) -> i64 {
        (self.setting_f64("drive.lock_minutes", 3.0).await as i64).clamp(1, 60)
    }
    /// Khóa còn hiệu lực của tệp (None nếu không có / đã hết hạn).
    pub async fn lock_state(&self, f: &Value, uid: i64) -> Option<Value> {
        let lu = oi(f, "lock_user_id")?;
        let exp = os(f, "lock_expires_at")?;
        if exp <= now_str() { return None; }
        Some(json!({"user_id": lu, "user_name": self.name_of(Some(lu)).await, "expires_at": exp, "mine": lu == uid}))
    }
    /// Có người khác đang giữ khóa → (thông điệp, khóa).
    pub async fn lock_conflict(&self, file_id: i64, uid: i64) -> Option<(String, Value)> {
        let cur = self.get_file(file_id).await?;
        let st = self.lock_state(&cur, uid).await?;
        if st["mine"].as_bool() == Some(true) { return None; }
        let exp = vs(&st, "expires_at");
        Some((format!("{} đang sửa tài liệu này (khóa tự hết hạn lúc {} nếu không còn thao tác). Bạn đang xem ở chế độ chỉ đọc.", vs(&st, "user_name"), exp.get(11..16).unwrap_or("")), st))
    }
    pub async fn acquire_lock(&self, u: &User, file_id: i64) -> R<Value> {
        if let Some((m, _)) = self.lock_conflict(file_id, u.id).await { return Err(e_conf(&m)); }
        let exp = shift_min(&now_str(), self.lock_minutes().await);
        run(&self.db, "UPDATE drive_files SET lock_user_id = ?, lock_expires_at = ? WHERE id = ?", &[P::I(u.id), P::S(exp.clone()), P::I(file_id)]).await?;
        Ok(json!({"user_id": u.id, "user_name": self.name_of(Some(u.id)).await, "expires_at": exp, "mine": true}))
    }
    pub async fn release_lock(&self, uid: i64, file_id: i64) {
        let _ = run(&self.db, "UPDATE drive_files SET lock_user_id = NULL, lock_expires_at = NULL WHERE id = ? AND lock_user_id = ?", &[P::I(file_id), P::I(uid)]).await;
    }

    // ── Tài liệu soạn thảo ──────────────────────────────────────────────────────────────────
    pub async fn get_doc(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM drive_docs WHERE drive_file_id = ?", &[P::I(id)]).await
    }
    async fn last_doc_version(&self, id: i64) -> Option<Value> {
        one(&self.db, "SELECT * FROM drive_doc_versions WHERE drive_file_id = ? ORDER BY version DESC, id DESC LIMIT 1", &[P::I(id)]).await
    }
    /// Chụp phiên bản từ nội dung hiện tại (bỏ qua nếu trùng bản gần nhất, trừ khi `force`).
    pub async fn snapshot(&self, file_id: i64, uid: i64, note: Option<&str>, force: bool) -> R<Option<i64>> {
        let Some(d) = self.get_doc(file_id).await else { return Ok(None) };
        let last = self.last_doc_version(file_id).await;
        if let Some(l) = &last { if vs(l, "html") == vs(&d, "html") && !force { return Ok(Some(vi(l, "version"))); } }
        let v = last.map_or(0, |l| vi(&l, "version")) + 1;
        let html = vs(&d, "html");
        run(&self.db, "INSERT INTO drive_doc_versions (drive_file_id, version, html, size, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &[P::I(file_id), P::I(v), P::S(html.clone()), P::I(html.len() as i64), ps_(note), P::I(uid), P::S(now_str())]).await?;
        run(&self.db, "UPDATE drive_files SET version = ? WHERE id = ?", &[P::I(v), P::I(file_id)]).await?;
        Ok(Some(v))
    }
    pub async fn create_doc(&self, u: &User, c: &Cont, name: &str, html_in: &str, description: Option<&str>) -> R<(i64, String)> {
        let clean = html::sanitize(html_in);
        if clean.len() > DOC_MAX { return bad("Nội dung tài liệu vượt quá 2 MB"); }
        self.check_quota(c, clean.len() as i64 * 2).await?;
        let t = now_str();
        let title = self.unique_name(c, &Self::clean_name(name)?, "folder", None).await; // không thêm đuôi tệp
        let id = insert_id(&self.db, "INSERT INTO drive_files (space, owner_id, department_id, folder_id, name, description, current_file_id, version, mime, size, kind, created_by, created_at, updated_by, updated_at) \
                                      VALUES (?, ?, ?, ?, ?, ?, NULL, 1, 'text/html', ?, 'doc', ?, ?, ?, ?)",
            &[P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), pi(c.folder_id), P::S(title.clone()), ps_(description.filter(|d| !d.is_empty())), P::I(clean.len() as i64), P::I(u.id), P::S(t.clone()), P::I(u.id), P::S(t.clone())]).await?;
        run(&self.db, "INSERT INTO drive_docs (drive_file_id, html, rev, saved_by, saved_at) VALUES (?, ?, 1, ?, ?)", &[P::I(id), P::S(clean.clone()), P::I(u.id), P::S(t.clone())]).await?;
        run(&self.db, "INSERT INTO drive_doc_versions (drive_file_id, version, html, size, note, created_by, created_at) VALUES (?, 1, ?, ?, 'Tạo tài liệu', ?, ?)",
            &[P::I(id), P::S(clean.clone()), P::I(clean.len() as i64), P::I(u.id), P::S(t)]).await?;
        Ok((id, title))
    }

    // ── Ghi tệp vật lý ──────────────────────────────────────────────────────────────────────
    /// Đường dẫn lưu mới: `uploads/YYYY/MM/<ms>-<16 hex>`. Trả (tuyệt đối, tương đối).
    fn new_stored_path(&self) -> R<(PathBuf, String)> {
        let now = now_str();
        let (y, m) = (now.get(0..4).unwrap_or("0000").to_string(), now.get(5..7).unwrap_or("00").to_string());
        let dir = self.upload_dir.join(&y).join(&m);
        std::fs::create_dir_all(&dir).map_err(|e| { tracing::error!("drive: tạo thư mục lưu: {e}"); err(StatusCode::INTERNAL_SERVER_ERROR, "không ghi được tệp") })?;
        let mut b = [0u8; 8];
        let _ = getrandom::fill(&mut b);
        let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
        let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let name = format!("{ms}-{hex}");
        Ok((dir.join(&name), format!("{y}/{m}/{name}")))
    }
    fn io_err(e: std::io::Error) -> Response {
        tracing::error!("drive: lỗi tệp: {e}");
        err(StatusCode::INTERNAL_SERVER_ERROR, "không ghi được tệp")
    }
    async fn insert_file_row(&self, uid: i64, p: &Phys) -> R<i64> {
        insert_id(&self.db, "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?)",
            &[P::S(trunc(&p.original_name, 255)), P::S(p.stored_path.clone()), P::S(p.mime.clone().unwrap_or_else(|| "application/octet-stream".into())), P::I(p.size), ps_(p.sha256.as_deref()), P::I(uid), P::S(now_str())]).await
    }

    // ── Sao chép (cả cây) ───────────────────────────────────────────────────────────────────
    /// Sao chép danh sách mục vào `c`. Trả (số thư mục, số tệp, byte).
    pub async fn copy_items(&self, cx: &Cx<'_>, items: &[(String, i64)], c: &Cont) -> R<(i64, i64, i64)> {
        let uid = cx.u.id;
        let (mut total, mut cnt) = (0i64, 0i64);
        let mut plan: Vec<(String, Value)> = vec![];
        for (typ, id) in items {
            let Some(it) = self.get_item(typ, *id).await else { return nf(&format!("Không tìm thấy {}", type_label(typ))) };
            let a = self.access(cx, typ, &it).await;
            if a.level < VIEW { return forb(NO_RIGHT); } // không kèm tên mục
            if a.trashed { return bad(&format!("\"{}\" đang ở thùng rác", vs(&it, "name"))); }
            if typ == "folder" {
                let ids = self.descendant_folder_ids(*id).await;
                if let Some(t) = c.folder_id { if ids.contains(&t) { return bad(&format!("Không thể sao chép thư mục \"{}\" vào chính nó hoặc thư mục con của nó", vs(&it, "name"))); } }
                let live: Vec<i64> = all(&self.db, &format!("SELECT id FROM drive_folders WHERE id IN ({}) AND deleted_at IS NULL", in_clause(ids.len())), &ids_p(&ids)).await.iter().map(|r| vi(r, "id")).collect();
                cnt += live.len() as i64;
                if !live.is_empty() {
                    for f in all(&self.db, &format!("SELECT id, kind, size, current_file_id FROM drive_files WHERE deleted_at IS NULL AND folder_id IN ({})", in_clause(live.len())), &ids_p(&live)).await {
                        cnt += 1;
                        total += if vs(&f, "kind") == "doc" { vi(&f, "size") * 2 } else { count(&self.db, "SELECT size FROM files WHERE id = ?", &[pi(oi(&f, "current_file_id"))]).await };
                    }
                }
            } else {
                cnt += 1;
                total += if vs(&it, "kind") == "doc" { vi(&it, "size") * 2 } else { count(&self.db, "SELECT size FROM files WHERE id = ?", &[pi(oi(&it, "current_file_id"))]).await };
            }
            plan.push((typ.clone(), it));
        }
        if cnt > COPY_MAX_ITEMS { return bad(&format!("Mỗi lần sao chép tối đa {COPY_MAX_ITEMS} mục (đang chọn {cnt} mục)")); }
        self.check_quota(c, total).await?;

        let mut ops: Vec<Op> = vec![];
        let mut created: Vec<PathBuf> = vec![];
        let mut taken: HashSet<String> = HashSet::new();
        let built = self.build_copy_ops(uid, &plan, c, &mut ops, &mut created, &mut taken).await;
        let cleanup = |created: &Vec<PathBuf>| { for p in created { let _ = std::fs::remove_file(p); } };
        if let Err(e) = built { cleanup(&created); return Err(e); }
        match self.exec_copy_ops(uid, &ops, c).await {
            Ok((nf_, nfi)) => Ok((nf_, nfi, total)),
            Err(e) => { cleanup(&created); Err(e) }
        }
    }
    async fn build_copy_ops(&self, uid: i64, plan: &[(String, Value)], c: &Cont, ops: &mut Vec<Op>, created: &mut Vec<PathBuf>, taken: &mut HashSet<String>) -> R<()> {
        // Tên cấp trên cùng: không trùng mục sẵn có cũng như các mục cùng đợt.
        for (typ, it) in plan {
            let base_typ = if typ == "file" && vs(it, "kind") == "doc" { "folder" } else { typ.as_str() };
            let mut name = self.unique_name(c, &vs(it, "name"), base_typ, None).await;
            let mut i = 2;
            while taken.contains(&name.to_lowercase()) {
                let dot = vs(it, "name").rfind('.').filter(|d| *d > 0 && base_typ == "file");
                let n = vs(it, "name");
                name = match dot { Some(d) => format!("{} ({i}){}", &n[..d], &n[d..]), None => format!("{n} ({i})") };
                i += 1;
            }
            taken.insert(name.to_lowercase());
            if typ == "folder" {
                self.add_folder_ops(uid, it, name, None, ops, created).await?;
            } else {
                self.add_file_op(uid, it, name, None, ops, created).await?;
            }
        }
        Ok(())
    }
    async fn add_file_op(&self, uid: i64, src: &Value, name: String, parent: Option<usize>, ops: &mut Vec<Op>, created: &mut Vec<PathBuf>) -> R<()> {
        let (mut doc_html, mut phys) = (None, None);
        if vs(src, "kind") == "doc" {
            doc_html = Some(self.get_doc(vi(src, "id")).await.map(|d| vs(&d, "html")).unwrap_or_default());
        } else {
            let Some(f) = one(&self.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[pi(oi(src, "current_file_id"))]).await else { return bad("Tệp nguồn không còn trên máy chủ") };
            let Some(from) = self.abs_path(&f) else { return bad("Tệp nguồn không hợp lệ") };
            if !from.exists() { return bad(&format!("Tệp \"{}\" đã bị mất trên máy chủ", vs(&f, "original_name"))); }
            let (to, rel) = self.new_stored_path()?;
            std::fs::copy(&from, &to).map_err(Self::io_err)?;
            created.push(to);
            phys = Some(Phys { original_name: vs(&f, "original_name"), stored_path: rel, mime: os(&f, "mime"), size: vi(&f, "size"), sha256: os(&f, "sha256") });
        }
        let _ = uid;
        ops.push(Op::File { name, src: src.clone(), parent, doc_html, phys });
        Ok(())
    }
    async fn add_folder_ops(&self, uid: i64, src: &Value, name: String, parent: Option<usize>, ops: &mut Vec<Op>, created: &mut Vec<PathBuf>) -> R<()> {
        let my = ops.len();
        ops.push(Op::Folder { name, desc: os(src, "description"), parent });
        let sid = vi(src, "id");
        for f in all(&self.db, "SELECT * FROM drive_files WHERE folder_id = ? AND deleted_at IS NULL ORDER BY name", &[P::I(sid)]).await {
            let n = vs(&f, "name");
            self.add_file_op(uid, &f, n, Some(my), ops, created).await?;
        }
        for d in all(&self.db, "SELECT * FROM drive_folders WHERE parent_id = ? AND deleted_at IS NULL ORDER BY name", &[P::I(sid)]).await {
            let n = vs(&d, "name");
            Box::pin(self.add_folder_ops(uid, &d, n, Some(my), ops, created)).await?;
        }
        Ok(())
    }
    async fn exec_copy_ops(&self, uid: i64, ops: &[Op], c: &Cont) -> R<(i64, i64)> {
        let t = now_str();
        let mut tx = self.db.begin().await.map_err(de)?;
        let mut folder_ids: HashMap<usize, i64> = HashMap::new();
        let (mut nfo, mut nfi) = (0i64, 0i64);
        for (i, op) in ops.iter().enumerate() {
            match op {
                Op::Folder { name, desc, parent } => {
                    let pid = match parent { Some(p) => folder_ids.get(p).copied(), None => c.folder_id };
                    let id: i64 = sqlx::query_scalar("INSERT INTO drive_folders (space, owner_id, department_id, parent_id, name, description, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
                        .bind(&c.space).bind(c.owner_id).bind(c.department_id).bind(pid).bind(name).bind(desc.as_deref()).bind(uid).bind(&t).bind(uid).bind(&t)
                        .fetch_one(&mut *tx).await.map_err(de)?;
                    folder_ids.insert(i, id);
                    nfo += 1;
                }
                Op::File { name, src, parent, doc_html, phys } => {
                    let fid = match parent { Some(p) => folder_ids.get(p).copied(), None => c.folder_id };
                    let kind = if doc_html.is_some() { "doc" } else { "file" };
                    let (size, mime) = match (phys, doc_html) {
                        (Some(p), _) => (p.size, p.mime.clone()),
                        (_, Some(h)) => (h.len() as i64, os(src, "mime")),
                        _ => (vi(src, "size"), os(src, "mime")),
                    };
                    let new_file_id: Option<i64> = match phys {
                        Some(p) => Some(sqlx::query_scalar("INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?) RETURNING id")
                            .bind(trunc(&p.original_name, 255)).bind(&p.stored_path).bind(p.mime.clone().unwrap_or_else(|| "application/octet-stream".into())).bind(p.size).bind(p.sha256.as_deref()).bind(uid).bind(&t)
                            .fetch_one(&mut *tx).await.map_err(de)?),
                        None => None,
                    };
                    let id: i64 = sqlx::query_scalar("INSERT INTO drive_files (space, owner_id, department_id, folder_id, name, description, current_file_id, version, mime, size, kind, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?) RETURNING id")
                        .bind(&c.space).bind(c.owner_id).bind(c.department_id).bind(fid).bind(name).bind(os(src, "description")).bind(new_file_id).bind(mime.clone()).bind(size).bind(kind).bind(uid).bind(&t).bind(uid).bind(&t)
                        .fetch_one(&mut *tx).await.map_err(de)?;
                    let note = format!("Sao chép từ \"{}\"", vs(src, "name"));
                    if let (Some(h), None) = (doc_html, phys) {
                        sqlx::query("INSERT INTO drive_docs (drive_file_id, html, rev, saved_by, saved_at) VALUES (?, ?, 1, ?, ?)").bind(id).bind(h).bind(uid).bind(&t).execute(&mut *tx).await.map_err(de)?;
                        sqlx::query("INSERT INTO drive_doc_versions (drive_file_id, version, html, size, note, created_by, created_at) VALUES (?, 1, ?, ?, ?, ?, ?)").bind(id).bind(h).bind(h.len() as i64).bind(&note).bind(uid).bind(&t).execute(&mut *tx).await.map_err(de)?;
                    }
                    if let (Some(p), Some(nf_id)) = (phys, new_file_id) {
                        sqlx::query("INSERT INTO drive_versions (drive_file_id, version, file_id, name, size, mime, note, created_by, created_at) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)")
                            .bind(id).bind(nf_id).bind(&p.original_name).bind(p.size).bind(p.mime.as_deref()).bind(&note).bind(uid).bind(&t).execute(&mut *tx).await.map_err(de)?;
                        sqlx::query("UPDATE files SET entity = 'drive_file', entity_id = ? WHERE id = ?").bind(id).bind(nf_id).execute(&mut *tx).await.map_err(de)?;
                    }
                    nfi += 1;
                }
            }
        }
        tx.commit().await.map_err(de)?;
        Ok((nfo, nfi))
    }

    // ── Sửa trực tiếp tệp văn bản ───────────────────────────────────────────────────────────
    pub fn text_info(it: &Value) -> R<&'static str> {
        let mime = if vs(it, "kind") == "doc" { None } else { text_mime(&ext_of(&vs(it, "name"))) };
        let Some(m) = mime else { return bad("Chỉ sửa trực tiếp được tệp .txt, .md, .csv") };
        if vi(it, "size") as usize > TEXT_MAX { return bad("Tệp lớn hơn 2 MB, hãy tải xuống để sửa"); }
        Ok(m)
    }
    pub fn read_text_file(&self, f: &Value) -> R<Vec<u8>> {
        let Some(p) = self.abs_path(f) else { return nf("Tệp đã bị mất trên máy chủ") };
        std::fs::read(p).or_else(|_| nf("Tệp đã bị mất trên máy chủ"))
    }
    /// Ghi một phiên bản văn bản mới cho tệp (mỗi lần lưu là một phiên bản).
    pub async fn write_text_version(&self, u: &User, it: &Value, buf: &[u8], mime: &str, note: &str) -> R<i64> {
        let (abs, rel) = self.new_stored_path()?;
        std::fs::write(&abs, buf).map_err(Self::io_err)?;
        let res: R<i64> = async {
            let t = now_str();
            let fid = self.insert_file_row(u.id, &Phys { original_name: vs(it, "name"), stored_path: rel, mime: Some(mime.into()), size: buf.len() as i64, sha256: None }).await?;
            let id = vi(it, "id");
            let nv = count(&self.db, "SELECT COALESCE(MAX(version), 0) FROM drive_versions WHERE drive_file_id = ?", &[P::I(id)]).await + 1;
            run(&self.db, "INSERT INTO drive_versions (drive_file_id, version, file_id, name, size, mime, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                &[P::I(id), P::I(nv), P::I(fid), P::S(vs(it, "name")), P::I(buf.len() as i64), P::S(mime.into()), P::S(note.into()), P::I(u.id), P::S(t.clone())]).await?;
            run(&self.db, "UPDATE drive_files SET current_file_id = ?, version = ?, size = ?, mime = ?, updated_by = ?, updated_at = ? WHERE id = ?",
                &[P::I(fid), P::I(nv), P::I(buf.len() as i64), P::S(mime.into()), P::I(u.id), P::S(t), P::I(id)]).await?;
            run(&self.db, "UPDATE files SET entity = 'drive_file', entity_id = ? WHERE id = ?", &[P::I(id), P::I(fid)]).await?;
            Ok(nv)
        }.await;
        if res.is_err() { let _ = std::fs::remove_file(&abs); }
        res
    }
}

// ── Entity per-object + quyền + dữ liệu mẫu ────────────────────────────────────────────────────
/// Thực thể `drive_file`: tệp vật lý `/api/files/{id}` kiểm theo quyền Tài liệu. canComment/canAttach = false
/// (tệp chỉ được gắn qua API của module để ghi phiên bản).
pub struct DriveEntity {
    svc: DriveService,
}
impl DriveEntity {
    pub fn new(svc: DriveService) -> Self {
        Self { svc }
    }
}
#[async_trait]
impl EntityAccess for DriveEntity {
    async fn can_view(&self, user: &User, id: i64) -> bool {
        self.svc.can_view_file(user, id).await
    }
    async fn can_comment(&self, _user: &User, _id: i64) -> bool {
        false
    }
    async fn can_attach(&self, _user: &User, _id: i64) -> bool {
        false
    }
}

/// Gieo quyền + vai trò mặc định (director/hr/clerk có `drive.org.manage`) + 3 thư mục gốc "chung cơ quan". Idempotent.
pub async fn seed_perms(db: &SqlitePool) -> Result<(), sqlx::Error> {
    for (code, name) in [
        (PERM_ORG, "Quản lý Tài liệu chung cơ quan (thêm, sửa, xóa, chia sẻ)"),
        (PERM_QUOTA, "Quản lý hạn mức dung lượng Tài liệu (mặc định, từng người, từng phòng)"),
    ] {
        sqlx::query("INSERT OR IGNORE INTO permissions (code, module, name) VALUES (?, 'drive', ?)").bind(code).bind(name).execute(db).await?;
    }
    for role in ["director", "hr", "clerk"] {
        sqlx::query("INSERT OR IGNORE INTO role_permissions (role_id, perm_code) SELECT id, ? FROM roles WHERE code = ?").bind(PERM_ORG).bind(role).execute(db).await?;
    }
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM drive_folders WHERE space = 'org'").fetch_one(db).await?;
    if n == 0 {
        let admin: Option<i64> = sqlx::query_scalar("SELECT id FROM users WHERE username = 'admin'").fetch_optional(db).await?;
        let t = now_str();
        for (name, desc) in ORG_SEED {
            sqlx::query("INSERT INTO drive_folders (space, owner_id, department_id, parent_id, name, description, created_by, created_at, updated_by, updated_at) VALUES ('org', NULL, NULL, NULL, ?, ?, ?, ?, ?, ?)")
                .bind(name).bind(desc).bind(admin).bind(&t).bind(admin).bind(&t).execute(db).await?;
        }
    }
    Ok(())
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// ROUTES — /api/drive/*  (đăng ký MERGE, không nest; route tĩnh khai báo trước `{id}`)
// ══════════════════════════════════════════════════════════════════════════════════════════════
mod export;
mod khoi; // dòng 583: soạn thảo theo khối, nhắc @, nhúng thẻ
mod xem_truoc; // dòng 587: xem trước Word / Excel ngay trong ứng dụng

type Svc = Extension<DriveService>;
type Q = Query<HashMap<String, String>>;

pub fn routes() -> Router<crate::AppState> {
    Router::new()
        .route("/api/drive/spaces", get(spaces))
        .route("/api/drive/list", get(list))
        .route("/api/drive/tree", get(tree))
        .route("/api/drive/targets", get(targets))
        .route("/api/drive/search", get(search))
        .route("/api/drive/export", get(export::export_list))
        .route("/api/drive/zip", get(export::zip_items))
        .route("/api/drive/stats", get(stats))
        .route("/api/drive/folders", post(folder_create))
        .route("/api/drive/folders/path", post(folder_path))
        .route("/api/drive/folders/{id}", get(folder_get).put(folder_update))
        .route("/api/drive/files", post(files_create))
        .route("/api/drive/files/{id}", get(file_get).put(file_update))
        .route("/api/drive/files/{id}/versions", post(version_create))
        .route("/api/drive/files/{id}/versions/{vid}/restore", post(version_restore))
        .route("/api/drive/files/{id}/lock", post(lock_post))
        .route("/api/drive/files/{id}/send-to-esign", post(send_to_esign))
        .route("/api/drive/files/{id}/unlock", post(unlock_post))
        .route("/api/drive/files/{id}/text", get(text_get).put(text_put))
        // Dòng 587: xem trước .docx / .xlsx (máy chủ tự dựng HTML, không gửi tệp ra dịch vụ ngoài).
        .route("/api/drive/files/{id}/preview", get(preview_get))
        .route("/api/drive/move", post(move_items))
        .route("/api/drive/trash", post(trash_items))
        .route("/api/drive/restore", post(restore_items))
        .route("/api/drive/purge", post(purge_items))
        .route("/api/drive/shares", get(shares_get).post(shares_post))
        .route("/api/drive/shares/{sid}", put(share_put).delete(share_delete))
        .route("/api/drive/quota", get(quota_me))
        .route("/api/drive/quotas", get(quotas_get).put(quotas_put))
        .route("/api/drive/quotas/defaults", put(quotas_defaults))
        .route("/api/drive/favorites", post(favorites_post))
        .route("/api/drive/copy", post(copy_post))
        .route("/api/drive/docs", post(doc_create))
        .route("/api/drive/docs/{id}", get(doc_get))
        .route("/api/drive/docs/{id}/content", put(doc_content))
        .route("/api/drive/docs/{id}/versions", get(doc_versions).post(doc_version_create))
        .route("/api/drive/docs/{id}/versions/{vid}", get(doc_version_get))
        .route("/api/drive/docs/{id}/versions/{vid}/restore", post(doc_version_restore))
        .route("/api/drive/docs/{id}/text", get(doc_text))
        // Dòng 583: chỉ mục khối (mục lục), người được nhắc và các thẻ nhúng đã giải nghĩa.
        .route("/api/drive/docs/{id}/blocks", get(doc_blocks))
        .route("/api/drive/docs/{id}/export", get(doc_export))
}
/// Số giây từ `now` ("YYYY-MM-DD HH:MM:SS", giờ địa phương) đến 02:40 kế tiếp.
fn secs_to_purge(now: &str) -> u64 {
    let n = |r: std::ops::Range<usize>| now.get(r).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let cur = n(11..13) * 3600 + n(14..16) * 60 + n(17..19);
    let target = 2 * 3600 + 40 * 60;
    (target - cur - 1).rem_euclid(86_400) as u64 + 1
}
/// Lịch `drive.purge_trash` (như Node: hằng ngày 02:40). Tắt bằng `DISABLE_JOBS=true`.
fn spawn_purge_job(svc: DriveService) {
    if std::env::var("DISABLE_JOBS").is_ok_and(|v| v == "true" || v == "1") { return; }
    let Ok(rt) = tokio::runtime::Handle::try_current() else { return };
    rt.spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(secs_to_purge(&now_str()))).await;
            match svc.purge_expired().await {
                Ok(n) => tracing::info!("drive.purge_trash: xóa vĩnh viễn {n} tệp quá hạn thùng rác"),
                Err(_) => tracing::warn!("drive.purge_trash: thất bại"),
            }
        }
    });
}
pub fn routes_with(svc: DriveService) -> Router<crate::AppState> {
    spawn_purge_job(svc.clone());
    routes().layer(Extension(svc))
}

/// Phát sự kiện A3 sang Node SAU khi đã ghi CSDL. Payload tối thiểu: id + loại + người thực hiện (không tên tệp/nội dung).
fn emit(st: &crate::AppState, name: &str, actor: i64, typ: &str, mut data: Value) {
    data["type"] = json!(typ);
    data["actor_id"] = json!(actor);
    st.events.emit(name, data);
}
fn items_json(items: &[(String, i64)]) -> Vec<Value> {
    items.iter().map(|(t, i)| json!({"type": t, "id": i})).collect()
}
fn parse_items(b: &Value, max: usize) -> R<Vec<(String, i64)>> {
    let Some(list) = b.get("items").and_then(|x| x.as_array()).filter(|a| !a.is_empty()) else { return bad("Chưa chọn tài liệu") };
    if list.len() > max { return bad(&format!("Chọn tối đa {max} mục mỗi lần")); }
    let items: Vec<(String, i64)> = list.iter().filter_map(|x| {
        let t = x.get("type").and_then(|t| t.as_str()).filter(|t| *t == "folder" || *t == "file")?;
        Some((t.to_string(), to_int(x.get("id")).filter(|i| *i > 0)?))
    }).collect();
    if items.is_empty() { return bad("Danh sách tài liệu không hợp lệ"); }
    Ok(items)
}
/// Nạp mục + kiểm quyền (404/403/400).
async fn load_item(svc: &DriveService, cx: &Cx<'_>, typ: &str, id: i64, min: i32, allow_trashed: bool) -> R<(Value, Acc)> {
    let Some(it) = svc.get_item(typ, id).await else { return nf(&format!("Không tìm thấy {}", type_label(typ))) };
    let a = svc.access(cx, typ, &it).await;
    if a.level < VIEW { return forb(&format!("Bạn không có quyền truy cập {} này", type_label(typ))); }
    if a.trashed && !allow_trashed { return bad(&format!("{} đang ở thùng rác", if typ == "folder" { "Thư mục" } else { "Tệp" })); }
    if a.level < min {
        return forb(&format!("Bạn không có quyền {} {} \"{}\"", if min >= MANAGE { "quản lý" } else { "chỉnh sửa" }, type_label(typ), vs(&it, "name")));
    }
    Ok((it, a))
}
/// Tệp lõi hợp lệ để dùng: do chính người dùng tải lên, chưa gắn vào đâu.
async fn fresh_file(svc: &DriveService, uid: i64, fid: i64) -> R<Value> {
    match one(&svc.db, "SELECT * FROM files WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &[P::I(fid), P::I(uid)]).await {
        Some(f) => Ok(f),
        None => bad(&format!("Tệp #{fid} không hợp lệ hoặc đã được sử dụng")),
    }
}
/// Tệp soạn thảo/văn bản: tồn tại, xem được, không ở thùng rác, đủ mức.
async fn load_file(svc: &DriveService, cx: &Cx<'_>, id: i64, min: i32) -> R<(Value, Acc)> {
    let Some(it) = svc.get_file(id).await else { return nf("Không tìm thấy tệp") };
    let a = svc.access(cx, "file", &it).await;
    if a.level < VIEW { return forb("Bạn không có quyền truy cập tệp này"); }
    if a.trashed { return bad("Tệp đang ở thùng rác"); }
    if a.level < min { return forb(&format!("Bạn không có quyền chỉnh sửa \"{}\"", vs(&it, "name"))); }
    Ok((it, a))
}
async fn load_doc(svc: &DriveService, cx: &Cx<'_>, id: i64, min: i32) -> R<(Value, Acc)> {
    let x = load_file(svc, cx, id, min).await?;
    if vs(&x.0, "kind") != "doc" { return bad("Mục này không phải tài liệu soạn thảo"); }
    Ok(x)
}
fn sorted(mut v: Vec<Value>) -> Vec<Value> {
    v.sort_by(|a, b| {
        let (x, y) = (vs(a, "name").to_lowercase(), vs(b, "name").to_lowercase());
        x.cmp(&y)
    });
    v
}

// ── Không gian, danh sách, cây ────────────────────────────────────────────────────────────────
async fn spaces(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let cx = svc.cx(&u).await;
    let depts: Vec<Value> = svc.accessible_depts(&cx).await.into_iter().map(|d| {
        let id = vi(&d, "id");
        json!({"id": id, "name": d.get("name"), "level": svc.space_level(&cx, "dept", None, Some(id)), "mine": Some(id) == u.department_id})
    }).collect();
    js(json!({"depts": depts, "default_dept": u.department_id, "org_manage": u.can(PERM_ORG)}))
}

async fn list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let cx = svc.cx(&u).await;
    let folder_id = q.get("folder").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0);
    if let Some(fid) = folder_id {
        let Some(f) = svc.get_folder(fid).await else { return nf("Không tìm thấy thư mục") };
        let a = svc.access(&cx, "folder", &f).await;
        if a.level < VIEW { return forb("Bạn không có quyền xem thư mục này"); }
        if a.trashed { return nf("Thư mục đã bị xóa (đang ở thùng rác)"); }
        let ids: Vec<i64> = a.chain.iter().map(|x| vi(x, "id")).collect();
        let inherited = DriveService::share_level_from(&cx, None, &ids);
        let c = Cont { space: vs(&f, "space"), owner_id: oi(&f, "owner_id"), department_id: oi(&f, "department_id"), folder_id: Some(fid), level: a.level, folder: None };
        let (mut folders, mut files) = svc.list_children(&cx, &c, inherited).await;
        svc.mark_fav(u.id, &mut folders, &mut files).await;
        crate::drive_sign::mark(&mut files, &crate::drive_sign::locked_files(&svc.db).await);
        svc.touch_recent(u.id, "folder", fid).await;
        let root_lv = svc.space_level(&cx, &vs(&f, "space"), oi(&f, "owner_id"), oi(&f, "department_id"));
        let mut crumbs: Vec<Value> = a.chain.iter().rev().cloned().collect();
        let mut tab = vs(&f, "space");
        if root_lv < VIEW {
            // Vào qua chia sẻ: chỉ hiển thị từ thư mục cao nhất người dùng được xem
            tab = "shared".into();
            let mut idx = 0;
            for (i, x) in crumbs.iter().enumerate() { if svc.access(&cx, "folder", x).await.level >= VIEW { idx = i; break; } }
            crumbs = crumbs.split_off(idx);
        }
        let fav = svc.fav_set(u.id).await.contains(&format!("folder:{fid}"));
        let mut fo = svc.out(&cx, "folder", f.clone(), a.level);
        fo["favorite"] = json!(fav);
        return js(json!({
            "tab": tab, "space": vs(&f, "space"), "dept_id": f.get("department_id"), "dept_name": svc.dept_name(oi(&f, "department_id")).await,
            "space_name": svc.space_name(&cx, &f).await, "folder": fo,
            "crumbs": crumbs.iter().map(|x| json!({"id": vi(x, "id"), "name": vs(x, "name")})).collect::<Vec<_>>(),
            "level": a.level, "can_add": a.level >= ADD, "folders": folders, "files": files,
        }));
    }
    let space = q.get("space").map(|s| s.as_str()).filter(|s| ["my", "dept", "org", "shared", "trash", "favorites", "recent"].contains(s)).unwrap_or("my");
    let base = |level: i32, can_add: bool, folders: Vec<Value>, files: Vec<Value>| json!({"tab": space, "space": space, "crumbs": [], "level": level, "can_add": can_add, "folders": folders, "files": files});
    match space {
        "shared" => { let (mut a, mut b) = svc.shared_items(&cx).await; svc.mark_fav(u.id, &mut a, &mut b).await; crate::drive_sign::mark(&mut b, &crate::drive_sign::locked_files(&svc.db).await); return js(base(VIEW, false, a, b)); }
        "favorites" => { let (a, mut b) = svc.favorites(&cx).await; crate::drive_sign::mark(&mut b, &crate::drive_sign::locked_files(&svc.db).await); return js(base(VIEW, false, a, b)); }
        "recent" => { let (a, mut b) = svc.recent(&cx).await; crate::drive_sign::mark(&mut b, &crate::drive_sign::locked_files(&svc.db).await); return js(base(VIEW, false, a, b)); }
        "trash" => { let (a, b) = svc.trash_items(&cx).await; let mut r = base(NONE, false, a, b); r["trash_days"] = json!(TRASH_DAYS); return js(r); }
        _ => {}
    }
    let dept = if space == "dept" { q.get("dept").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0).or(u.department_id) } else { None };
    if space == "dept" && dept.is_none() { return bad("Bạn chưa thuộc phòng ban nào"); }
    let owner = if space == "my" { Some(u.id) } else { None };
    let level = svc.space_level(&cx, space, owner, dept);
    if level < VIEW { return forb("Bạn không có quyền xem tài liệu của phòng này"); }
    let c = Cont { space: space.into(), owner_id: owner, department_id: dept, folder_id: None, level, folder: None };
    let (mut folders, mut files) = svc.list_children(&cx, &c, NONE).await;
    svc.mark_fav(u.id, &mut folders, &mut files).await;
    crate::drive_sign::mark(&mut files, &crate::drive_sign::locked_files(&svc.db).await);
    let mut r = base(level, level >= ADD, folders, files);
    r["dept_id"] = json!(dept);
    r["dept_name"] = json!(svc.dept_name(dept).await);
    r["folder"] = Value::Null;
    js(r)
}

async fn tree(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let cx = svc.cx(&u).await;
    let space = q.get("space").map(|s| s.as_str()).filter(|s| SPACES.contains(s)).unwrap_or("my");
    let dept = if space == "dept" { q.get("dept").and_then(|x| x.parse::<i64>().ok()).filter(|x| *x > 0).or(u.department_id) } else { None };
    let owner = if space == "my" { Some(u.id) } else { None };
    if svc.space_level(&cx, space, owner, dept) < VIEW { return forb("Bạn không có quyền xem không gian này"); }
    let (cond, mut ps): (&str, Vec<P>) = match space { "my" => ("owner_id = ?", vec![pi(owner)]), "dept" => ("department_id = ?", vec![pi(dept)]), _ => ("1 = 1", vec![]) };
    ps.insert(0, P::S(space.into()));
    js(json!(all(&svc.db, &format!("SELECT id, parent_id, name FROM drive_folders WHERE deleted_at IS NULL AND space = ? AND {cond} ORDER BY name COLLATE NOCASE"), &ps).await))
}
async fn targets(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let cx = svc.cx(&u).await;
    js(json!(svc.targets(&cx).await))
}
async fn search(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let term = q.get("q").map(|s| s.trim().to_string()).unwrap_or_default();
    if term.is_empty() { return js(json!([])); }
    let cx = svc.cx(&u).await;
    let mut res = svc.search(&cx, &term, 200).await;
    // `favorite`: giao diện cần bỏ/đánh dấu yêu thích ngay trên kết quả tìm. Chỉ là cờ của CHÍNH
    // người gọi (bảng drive_favorites lọc theo user_id) — không lộ yêu thích của người khác.
    let fav = svc.fav_set(u.id).await;
    for it in res.iter_mut() {
        let link = svc.link_of(&cx, &vs(it, "type"), it).await;
        let k = format!("{}:{}", vs(it, "type"), vi(it, "id"));
        it["link"] = json!(link);
        it["favorite"] = json!(fav.contains(&k));
    }
    crate::drive_sign::mark(&mut res, &crate::drive_sign::locked_files(&svc.db).await);
    js(json!(res))
}
async fn stats(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let cx = svc.cx(&u).await;
    js(svc.stats(&cx).await)
}

// ── Thư mục ──────────────────────────────────────────────────────────────────────────────────
async fn folder_create(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let Some(name) = body_str(&b, "name", 255, "Tên thư mục", true)?.filter(|n| !n.is_empty()) else { return bad_field("name", "Tên thư mục là bắt buộc") };
    let desc = body_str(&b, "description", 2000, "Mô tả", true)?;
    let space = b.get("space").and_then(|x| x.as_str());
    if let Some(s) = space { if !SPACES.contains(&s) { return bad("Không gian lưu trữ không hợp lệ"); } }
    let cx = svc.cx(&u).await;
    let c = svc.resolve_container(&cx, to_int(b.get("parent_id")).filter(|x| *x > 0), Some(space.unwrap_or("my")), to_int(b.get("dept_id"))).await?;
    let name = svc.unique_name(&c, &DriveService::clean_name(&name)?, "folder", None).await;
    let t = now_str();
    let id = insert_id(&svc.db, "INSERT INTO drive_folders (space, owner_id, department_id, parent_id, name, description, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), pi(c.folder_id), P::S(name.clone()), ps_(desc.as_deref().filter(|d| !d.is_empty())), P::I(u.id), P::S(t.clone()), P::I(u.id), P::S(t)]).await?;
    let loc = match svc.get_folder(id).await { Some(f) => svc.location(&cx, "folder", &f).await, None => String::new() };
    svc.audit(Some(u.id), "drive.folder.create", "drive_folder", Some(id), &format!("Tạo thư mục \"{name}\" ({loc})"), None).await;
    emit(&st, "drive.folder.created", u.id, "drive.folder", json!({"id": id}));
    js(json!({"id": id, "name": name}))
}
/// Số cấp tối đa của một đường dẫn tải lên — chặn đường dẫn dị dạng, không phải giới hạn nghiệp vụ.
const MAX_PATH_DEPTH: usize = 10;

/// Tạo (hoặc **dùng lại**) chuỗi thư mục theo đường dẫn tương đối — phục vụ **tải lên cả thư mục**.
/// Trình duyệt gửi `webkitRelativePath` dạng `BaoCao/2026/quy1`; giao diện gọi tuyến này MỘT lần cho
/// mỗi đường dẫn rồi tải từng tệp vào `id` trả về bằng `POST /api/drive/files` sẵn có.
///
/// Khác `folder_create` ở đúng một điểm quan trọng: **dùng lại** thư mục trùng tên thay vì đổi thành
/// "A (2)" — nếu không, mỗi tệp trong cùng một thư mục sẽ sinh ra một cây mới. Quyền do
/// `resolve_container` kiểm (phải có quyền THÊM ở gốc); các cấp con nằm trong chính cây đó.
/// Tuyến RIÊNG của bản Rust (Node không có) nên không đổi JSON của tuyến cũ.
async fn folder_path(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let raw = b.get("path").and_then(|x| x.as_str()).unwrap_or("");
    let segs: Vec<&str> = raw.split(['/', '\\']).map(str::trim).filter(|x| !x.is_empty()).collect();
    if segs.is_empty() {
        return bad_field("path", "Đường dẫn thư mục là bắt buộc");
    }
    if segs.len() > MAX_PATH_DEPTH {
        return bad_field("path", "Đường dẫn quá sâu (tối đa 10 cấp)");
    }
    if segs.iter().any(|x| *x == "." || *x == "..") {
        return bad_field("path", "Đường dẫn không hợp lệ");
    }
    let space = b.get("space").and_then(|x| x.as_str());
    if let Some(sp) = space {
        if !SPACES.contains(&sp) {
            return bad("Không gian lưu trữ không hợp lệ");
        }
    }
    let cx = svc.cx(&u).await;
    let mut c = svc
        .resolve_container(&cx, to_int(b.get("parent_id")).filter(|x| *x > 0), Some(space.unwrap_or("my")), to_int(b.get("dept_id")))
        .await?;
    let (mut created, mut names): (Vec<String>, Vec<String>) = (vec![], vec![]);
    for seg in segs {
        let name = DriveService::clean_name(seg)?;
        let (w, mut q) = DriveService::container_where(&c, "parent_id", "d");
        q.push(P::S(name.clone()));
        let found = one(&svc.db, &format!("SELECT d.id FROM drive_folders d WHERE d.deleted_at IS NULL AND {w} AND d.name = ? COLLATE NOCASE"), &q).await;
        let id = match found {
            Some(f) => vi(&f, "id"),
            None => {
                let t = now_str();
                let id = insert_id(&svc.db, "INSERT INTO drive_folders (space, owner_id, department_id, parent_id, name, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    &[P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), pi(c.folder_id), P::S(name.clone()), P::I(u.id), P::S(t.clone()), P::I(u.id), P::S(t)]).await?;
                created.push(name.clone());
                emit(&st, "drive.folder.created", u.id, "drive.folder", json!({"id": id}));
                id
            }
        };
        names.push(name);
        c = Cont { space: c.space.clone(), owner_id: c.owner_id, department_id: c.department_id, folder_id: Some(id), level: c.level, folder: None };
    }
    let id = c.folder_id.unwrap_or(0);
    if !created.is_empty() {
        let loc = match svc.get_folder(id).await {
            Some(f) => svc.location(&cx, "folder", &f).await,
            None => String::new(),
        };
        svc.audit(Some(u.id), "drive.folder.create", "drive_folder", Some(id), &format!("Tải lên cả thư mục: tạo \"{}\" ({loc})", created.join("/")), None).await;
    }
    js(json!({"id": id, "path": names.join("/"), "created": created}))
}
async fn folder_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    let (it, a) = load_item(&svc, &cx, "folder", id, VIEW, true).await?;
    let row = one(&svc.db, &format!("{FOLDER_SQL} WHERE d.id = ?"), &[P::I(id)]).await.unwrap_or(Value::Null);
    let mut o = svc.out(&cx, "folder", row, a.level);
    o["trashed"] = json!(a.trashed);
    // `favorite` (cờ của chính người gọi) + `updated_by_name` — trang chi tiết thư mục cần, và tệp
    // (`file_get`, FILE_SQL) vốn đã trả cả hai. Chỉ lấy tên người sửa gần nhất của chính thư mục này.
    o["favorite"] = json!(svc.fav_set(u.id).await.contains(&format!("folder:{id}")));
    o["updated_by_name"] = json!(svc.name_of(it.get("updated_by").and_then(|v| v.as_i64())).await);
    o["location"] = json!(svc.location(&cx, "folder", &it).await);
    js(o)
}
async fn folder_update(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_item(&svc, &cx, "folder", id, EDIT, false).await?;
    let name = body_str(&b, "name", 255, "Tên thư mục", true)?;
    let desc = body_str(&b, "description", 2000, "Mô tả", true)?;
    let t = now_str();
    let mut new_name = None;
    if let Some(n) = name {
        let n = DriveService::clean_name(&n)?;
        if svc.unique_name(&Cont::parent_of("folder", &it), &n, "folder", Some(id)).await != n { return Err(e_conf("Đã có thư mục hoặc tệp cùng tên tại vị trí này")); }
        new_name = Some(n);
    }
    let mut sets = vec!["updated_by = ?", "updated_at = ?"];
    let mut ps = vec![P::I(u.id), P::S(t)];
    if let Some(n) = &new_name { sets.push("name = ?"); ps.push(P::S(n.clone())); }
    if let Some(d) = &desc { sets.push("description = ?"); ps.push(ps_(Some(d.as_str()).filter(|x| !x.is_empty()))); }
    ps.push(P::I(id));
    run(&svc.db, &format!("UPDATE drive_folders SET {} WHERE id = ?", sets.join(", ")), &ps).await?;
    let sum = match &new_name { Some(n) if *n != vs(&it, "name") => format!("Đổi tên thư mục \"{}\" → \"{n}\"", vs(&it, "name")), _ => format!("Cập nhật thư mục \"{}\"", vs(&it, "name")) };
    svc.audit(Some(u.id), "drive.folder.update", "drive_folder", Some(id), &sum, Some(b)).await;
    emit(&st, "drive.folder.updated", u.id, "drive.folder", json!({"id": id}));
    js(json!({"ok": true}))
}

// ── Tệp ──────────────────────────────────────────────────────────────────────────────────────
async fn files_create(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let Some(arr) = b.get("file_ids").and_then(|x| x.as_array()) else { return bad_field("file_ids", "Tệp tải lên là bắt buộc") };
    let fids: Vec<i64> = arr.iter().filter_map(|x| to_int(Some(x))).collect();
    if fids.len() != arr.len() { return bad("Tệp tải lên phải là danh sách số nguyên"); }
    if fids.is_empty() { return bad("Chưa chọn tệp tải lên"); }
    if fids.len() > 100 { return bad("Tải lên tối đa 100 tệp mỗi lần"); }
    let desc = body_str(&b, "description", 2000, "Mô tả", true)?.filter(|d| !d.is_empty());
    let space = b.get("space").and_then(|x| x.as_str());
    if let Some(s) = space { if !SPACES.contains(&s) { return bad("Không gian lưu trữ không hợp lệ"); } }
    let cx = svc.cx(&u).await;
    let c = svc.resolve_container(&cx, to_int(b.get("folder_id")).filter(|x| *x > 0), Some(space.unwrap_or("my")), to_int(b.get("dept_id"))).await?;
    let mut uniq: Vec<i64> = vec![];
    for f in &fids { if uniq.contains(f) { return bad(&format!("Tệp #{f} không hợp lệ hoặc đã được sử dụng")); } uniq.push(*f); }
    let mut files = vec![];
    for f in &fids { files.push(fresh_file(&svc, u.id, *f).await?); }
    let add: i64 = files.iter().map(|f| vi(f, "size")).sum();
    svc.check_quota(&c, add).await?;
    let t = now_str();
    let mut created = vec![];
    for f in &files {
        let name = svc.unique_name(&c, &DriveService::clean_name(&vs(f, "original_name"))?, "file", None).await;
        let id = insert_id(&svc.db, "INSERT INTO drive_files (space, owner_id, department_id, folder_id, name, description, current_file_id, version, mime, size, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)",
            &[P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), pi(c.folder_id), P::S(name.clone()), ps_(desc.as_deref()), P::I(vi(f, "id")), pi_s(os(f, "mime")), P::I(vi(f, "size")), P::I(u.id), P::S(t.clone()), P::I(u.id), P::S(t.clone())]).await?;
        run(&svc.db, "INSERT INTO drive_versions (drive_file_id, version, file_id, name, size, mime, note, created_by, created_at) VALUES (?, 1, ?, ?, ?, ?, NULL, ?, ?)",
            &[P::I(id), P::I(vi(f, "id")), P::S(vs(f, "original_name")), P::I(vi(f, "size")), pi_s(os(f, "mime")), P::I(u.id), P::S(t.clone())]).await?;
        run(&svc.db, "UPDATE files SET entity = 'drive_file', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL", &[P::I(id), P::I(vi(f, "id")), P::I(u.id)]).await?;
        created.push((id, name, vi(f, "size")));
    }
    let whr = match &c.folder { Some(f) => format!("{} / {}", svc.location(&cx, "folder", f).await, vs(f, "name")), None => svc.space_name(&cx, &json!({"space": c.space, "owner_id": c.owner_id, "department_id": c.department_id})).await };
    svc.audit(Some(u.id), "drive.file.upload", "drive_file", if created.len() == 1 { Some(created[0].0) } else { None },
        &format!("Tải lên {} tệp vào \"{whr}\": {}", created.len(), created.iter().map(|x| x.1.clone()).collect::<Vec<_>>().join(", ")), Some(json!({"ids": created.iter().map(|x| x.0).collect::<Vec<_>>()}))).await;
    // Tải vào thư mục của người khác (được chia sẻ quyền chỉnh sửa) → báo người tạo thư mục
    if let Some(f) = &c.folder {
        if let Some(cb) = oi(f, "created_by").filter(|cb| *cb != u.id) {
            svc.notify(&[cb], "drive.upload", &format!("{} đã tải lên {} tệp vào thư mục \"{}\"", user_name(&svc, u.id).await, created.len(), vs(f, "name")),
                Some(&created.iter().map(|x| x.1.clone()).collect::<Vec<_>>().join(", ")), &format!("/drive?folder={}", vi(f, "id")), None, None, u.id).await;
        }
    }
    emit(&st, "drive.file.created", u.id, "drive.file", json!({"id": created.first().map(|x| x.0), "ids": created.iter().map(|x| x.0).collect::<Vec<_>>()}));
    js(json!({"items": created.iter().map(|x| json!({"id": x.0, "name": x.1, "size": x.2})).collect::<Vec<_>>()}))
}
fn pi_s(v: Option<String>) -> P {
    v.map_or(P::N, P::S)
}
async fn user_name(svc: &DriveService, id: i64) -> String {
    svc.name_of(Some(id)).await
}

async fn file_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    let (it, a) = load_item(&svc, &cx, "file", id, VIEW, true).await?;
    if a.trashed && a.level < EDIT { return forb("Tệp đang ở thùng rác"); }
    let row = one(&svc.db, &format!("{FILE_SQL} WHERE f.id = ?"), &[P::I(id)]).await.unwrap_or(Value::Null);
    let versions = if vs(&it, "kind") == "doc" {
        all(&svc.db, "SELECT v.id, v.version, v.size, v.note, v.created_by, v.created_at, u.full_name AS created_by_name, 1 AS is_doc FROM drive_doc_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.drive_file_id = ? ORDER BY v.version DESC, v.id DESC", &[P::I(id)]).await
    } else {
        all(&svc.db, "SELECT v.*, u.full_name AS created_by_name FROM drive_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.drive_file_id = ? ORDER BY v.version DESC, v.id DESC", &[P::I(id)]).await
    };
    if !a.trashed { svc.touch_recent(u.id, "file", id).await; }
    let fav = svc.fav_set(u.id).await.contains(&format!("file:{id}"));
    let text_ed = vs(&it, "kind") != "doc" && text_mime(&ext_of(&vs(&it, "name"))).is_some() && vi(&it, "size") <= 2 * MB;
    let mut o = svc.out(&cx, "file", row, a.level);
    o["trashed"] = json!(a.trashed);
    o["versions"] = json!(versions);
    o["favorite"] = json!(fav);
    o["lock"] = svc.lock_state(&it, u.id).await.unwrap_or(Value::Null);
    o["text_editable"] = json!(text_ed);
    o["location"] = json!(svc.location(&cx, "file", &it).await);
    o["folder_link"] = json!(svc.link_of(&cx, "file", &it).await);
    if crate::drive_sign::locked_files(&svc.db).await.contains(&id) {
        o["sign_locked"] = json!(true);
    }
    let signing = crate::drive_sign::related(&svc.db, id, u.id).await;
    if !signing.is_empty() {
        o["esign"] = json!(signing);
    }
    js(o)
}
async fn file_update(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_item(&svc, &cx, "file", id, EDIT, false).await?;
    let name = body_str(&b, "name", 255, "Tên tệp", true)?;
    let desc = body_str(&b, "description", 2000, "Mô tả", true)?;
    let mut new_name = None;
    if let Some(n) = name {
        let n = DriveService::clean_name(&n)?;
        if svc.unique_name(&Cont::parent_of("file", &it), &n, "file", Some(id)).await != n { return Err(e_conf("Đã có thư mục hoặc tệp cùng tên tại vị trí này")); }
        new_name = Some(n);
    }
    let mut sets = vec!["updated_by = ?", "updated_at = ?"];
    let mut ps = vec![P::I(u.id), P::S(now_str())];
    if let Some(n) = &new_name { sets.push("name = ?"); ps.push(P::S(n.clone())); }
    if let Some(d) = &desc { sets.push("description = ?"); ps.push(ps_(Some(d.as_str()).filter(|x| !x.is_empty()))); }
    ps.push(P::I(id));
    run(&svc.db, &format!("UPDATE drive_files SET {} WHERE id = ?", sets.join(", ")), &ps).await?;
    let sum = match &new_name { Some(n) if *n != vs(&it, "name") => format!("Đổi tên tệp \"{}\" → \"{n}\"", vs(&it, "name")), _ => format!("Cập nhật mô tả tệp \"{}\"", vs(&it, "name")) };
    svc.audit(Some(u.id), "drive.file.update", "drive_file", Some(id), &sum, Some(b)).await;
    emit(&st, "drive.file.updated", u.id, "drive.file", json!({"id": id}));
    js(json!({"ok": true}))
}

async fn refuse_signing(svc: &DriveService, id: i64) -> R<()> {
    if crate::drive_sign::locked_files(&svc.db).await.contains(&id) {
        return forb("Tệp đã khóa để trình ký, không sửa hay thay phiên bản được");
    }
    Ok(())
}
async fn version_create(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_item(&svc, &cx, "file", id, EDIT, false).await?;
    refuse_signing(&svc, id).await?;
    let Some(fid) = to_int(b.get("file_id")).filter(|x| *x > 0) else { return bad("Tệp phiên bản mới là bắt buộc") };
    let note = body_str(&b, "note", 1000, "Ghi chú", true)?.filter(|n| !n.is_empty());
    if vs(&it, "kind") == "doc" { return bad("Tài liệu soạn thảo không nhận tệp tải lên làm phiên bản — hãy mở trình soạn thảo"); }
    if let Some(l) = svc.lock_state(&it, u.id).await {
        if l["mine"].as_bool() != Some(true) {
            return Err(e_conf(&format!("{} đang sửa tệp này, hãy thử lại sau {}", vs(&l, "user_name"), vs(&l, "expires_at").get(11..16).unwrap_or(""))));
        }
    }
    let f = fresh_file(&svc, u.id, fid).await?;
    svc.check_quota(&Cont::parent_of("file", &it), vi(&f, "size")).await?;
    let t = now_str();
    let v = count(&svc.db, "SELECT COALESCE(MAX(version), 0) FROM drive_versions WHERE drive_file_id = ?", &[P::I(id)]).await + 1;
    run(&svc.db, "INSERT INTO drive_versions (drive_file_id, version, file_id, name, size, mime, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(id), P::I(v), P::I(fid), P::S(vs(&f, "original_name")), P::I(vi(&f, "size")), pi_s(os(&f, "mime")), ps_(note.as_deref()), P::I(u.id), P::S(t.clone())]).await?;
    run(&svc.db, "UPDATE drive_files SET current_file_id = ?, version = ?, size = ?, mime = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        &[P::I(fid), P::I(v), P::I(vi(&f, "size")), pi_s(os(&f, "mime")), P::I(u.id), P::S(t), P::I(id)]).await?;
    run(&svc.db, "UPDATE files SET entity = 'drive_file', entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL", &[P::I(id), P::I(fid), P::I(u.id)]).await?;
    if let Some(cb) = oi(&it, "created_by").filter(|cb| *cb != u.id) {
        let link = match oi(&it, "folder_id") { Some(f) => format!("/drive?folder={f}&file={id}"), None => format!("/drive?file={id}") };
        svc.notify(&[cb], "drive.version", &format!("{} đã cập nhật phiên bản {v} của tệp \"{}\"", user_name(&svc, u.id).await, vs(&it, "name")), note.as_deref(), &link, Some("drive_file"), Some(id), u.id).await;
    }
    svc.audit(Some(u.id), "drive.file.version", "drive_file", Some(id), &format!("Tải phiên bản {v} cho tệp \"{}\"", vs(&it, "name")), Some(json!({"note": note}))).await;
    emit(&st, "drive.file.version", u.id, "drive.file", json!({"id": id, "version": v}));
    js(json!({"ok": true, "version": v}))
}
async fn version_restore(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path((id, vid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_item(&svc, &cx, "file", id, EDIT, false).await?;
    refuse_signing(&svc, id).await?;
    let Some(v) = one(&svc.db, "SELECT * FROM drive_versions WHERE id = ? AND drive_file_id = ?", &[P::I(vid), P::I(id)]).await else { return nf("Không tìm thấy phiên bản") };
    if oi(&v, "file_id") == oi(&it, "current_file_id") { return bad("Đây đang là phiên bản hiện hành"); }
    let Some(f) = one(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[pi(oi(&v, "file_id"))]).await else { return bad("Tệp của phiên bản này không còn trên máy chủ") };
    let t = now_str();
    let nv = count(&svc.db, "SELECT COALESCE(MAX(version), 0) FROM drive_versions WHERE drive_file_id = ?", &[P::I(id)]).await + 1;
    run(&svc.db, "INSERT INTO drive_versions (drive_file_id, version, file_id, name, size, mime, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[P::I(id), P::I(nv), P::I(vi(&f, "id")), P::S(vs(&v, "name")), P::I(vi(&f, "size")), pi_s(os(&f, "mime")), P::S(format!("Khôi phục từ phiên bản {}", vi(&v, "version"))), P::I(u.id), P::S(t.clone())]).await?;
    run(&svc.db, "UPDATE drive_files SET current_file_id = ?, version = ?, size = ?, mime = ?, updated_by = ?, updated_at = ? WHERE id = ?",
        &[P::I(vi(&f, "id")), P::I(nv), P::I(vi(&f, "size")), pi_s(os(&f, "mime")), P::I(u.id), P::S(t), P::I(id)]).await?;
    svc.audit(Some(u.id), "drive.file.version_restore", "drive_file", Some(id), &format!("Khôi phục phiên bản {} của tệp \"{}\" (thành phiên bản {nv})", vi(&v, "version"), vs(&it, "name")), None).await;
    emit(&st, "drive.file.version", u.id, "drive.file", json!({"id": id, "version": nv}));
    js(json!({"ok": true, "version": nv}))
}

// ── Di chuyển, thùng rác ──────────────────────────────────────────────────────────────────────
async fn move_items(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let items = parse_items(&b, 500)?;
    let c = svc.resolve_container(&cx, to_int(b.get("folder_id")).filter(|x| *x > 0), b.get("space").and_then(|x| x.as_str()), to_int(b.get("dept_id"))).await?;
    // Pha 1: kiểm tra tất cả trước khi ghi
    let mut plan: Vec<(String, Value, bool)> = vec![];
    for (typ, id) in &items {
        let (it, a) = load_item(&svc, &cx, typ, *id, EDIT, false).await?;
        let cross = vs(&it, "space") != c.space || oi(&it, "owner_id") != c.owner_id || oi(&it, "department_id") != c.department_id;
        if cross && a.level < MANAGE { return forb(&format!("Chỉ chủ sở hữu / người quản lý được chuyển \"{}\" sang không gian khác", vs(&it, "name"))); }
        if cross { svc.check_quota(&c, svc.item_bytes(typ, *id).await).await?; }
        let parent_col = if typ == "folder" { "parent_id" } else { "folder_id" };
        if !cross && oi(&it, parent_col) == c.folder_id { continue; }
        if typ == "folder" {
            if let Some(t) = c.folder_id { if svc.descendant_folder_ids(*id).await.contains(&t) { return bad(&format!("Không thể di chuyển thư mục \"{}\" vào chính nó hoặc thư mục con của nó", vs(&it, "name"))); } }
        }
        plan.push((typ.clone(), it, cross));
    }
    // Pha 2: áp dụng
    let t = now_str();
    let mut moved = vec![];
    for (typ, it, cross) in plan {
        let id = vi(&it, "id");
        let name = svc.unique_name(&c, &vs(&it, "name"), &typ, Some(id)).await;
        let (table, col) = if typ == "folder" { ("drive_folders", "parent_id") } else { ("drive_files", "folder_id") };
        run(&svc.db, &format!("UPDATE {table} SET {col} = ?, name = ?, space = ?, owner_id = ?, department_id = ?, updated_by = ?, updated_at = ? WHERE id = ?"),
            &[pi(c.folder_id), P::S(name), P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), P::I(u.id), P::S(t.clone()), P::I(id)]).await?;
        if cross && typ == "folder" { svc.set_space_deep(id, &c).await?; }
        moved.push(format!("{} \"{}\"", type_label(&typ), vs(&it, "name")));
    }
    let dest = match &c.folder { Some(f) => format!("{} / {}", svc.location(&cx, "folder", f).await, vs(f, "name")), None => svc.space_name(&cx, &json!({"space": c.space, "owner_id": c.owner_id, "department_id": c.department_id})).await };
    if !moved.is_empty() {
        svc.audit(Some(u.id), "drive.move", "drive", None, &format!("Di chuyển {} tới \"{dest}\"", moved.join(", ")), Some(json!({"dest": dest}))).await;
    }
    emit(&st, "drive.item.moved", u.id, "drive.item", json!({"items": items_json(&items)}));
    js(json!({"ok": true, "moved": moved.len()}))
}

async fn trash_items(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let items = parse_items(&b, 500)?;
    let mut plan = vec![];
    for (typ, id) in &items { plan.push((typ.clone(), load_item(&svc, &cx, typ, *id, EDIT, false).await?.0)); }
    // Kiểm TẤT CẢ trước khi ghi: tệp đang trình ký (kể cả nằm sâu trong thư mục) khóa xóa với mọi người.
    let locked = crate::drive_sign::locked_files(&svc.db).await;
    if !locked.is_empty() {
        for (typ, it) in &plan {
            let id = vi(it, "id");
            if typ == "file" {
                if locked.contains(&id) { return forb(&format!("Tệp \"{}\" đã khóa để trình ký, không xóa được", vs(it, "name"))); }
                continue;
            }
            let mut folders = svc.descendant_folder_ids(id).await;
            folders.push(id);
            let inside = all(&svc.db, &format!("SELECT id FROM drive_files WHERE deleted_at IS NULL AND folder_id IN ({})", placeholders(folders.len())), &ids_p(&folders)).await;
            if inside.iter().any(|f| locked.contains(&vi(f, "id"))) { return forb(&format!("Thư mục \"{}\" có tệp đã khóa để trình ký, không xóa được", vs(it, "name"))); }
        }
    }
    let t = now_str();
    let mut names = vec![];
    for (typ, it) in plan {
        let table = if typ == "folder" { "drive_folders" } else { "drive_files" };
        run(&svc.db, &format!("UPDATE {table} SET deleted_at = ?, deleted_by = ? WHERE id = ?"), &[P::S(t.clone()), P::I(u.id), P::I(vi(&it, "id"))]).await?;
        names.push(format!("{} \"{}\"", type_label(&typ), vs(&it, "name")));
    }
    svc.audit(Some(u.id), "drive.trash", "drive", None, &format!("Chuyển vào thùng rác: {}", names.join(", ")), None).await;
    emit(&st, "drive.item.trashed", u.id, "drive.item", json!({"items": items_json(&items)}));
    js(json!({"ok": true, "count": names.len()}))
}
async fn restore_items(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let items = parse_items(&b, 500)?;
    let mut plan = vec![];
    for (typ, id) in &items {
        let Some(it) = svc.get_item(typ, *id).await.filter(|i| has(i, "deleted_at")) else { return nf(&format!("Không tìm thấy {} trong thùng rác", type_label(typ))) };
        if !svc.can_restore(&cx, typ, &it).await { return forb(NO_RIGHT); } // không kèm tên mục
        plan.push((typ.clone(), it));
    }
    let t = now_str();
    let mut names = vec![];
    for (typ, it) in plan {
        let col = if typ == "folder" { "parent_id" } else { "folder_id" };
        let mut parent = oi(&it, col);
        if let Some(p) = parent {
            match svc.get_folder(p).await {
                Some(pf) if !svc.access(&cx, "folder", &pf).await.trashed => {}
                _ => parent = None, // thư mục cha không còn → khôi phục về gốc không gian
            }
        }
        let c = Cont { space: vs(&it, "space"), owner_id: oi(&it, "owner_id"), department_id: oi(&it, "department_id"), folder_id: parent, level: NONE, folder: None };
        let name = svc.unique_name(&c, &vs(&it, "name"), &typ, Some(vi(&it, "id"))).await;
        let table = if typ == "folder" { "drive_folders" } else { "drive_files" };
        run(&svc.db, &format!("UPDATE {table} SET deleted_at = NULL, deleted_by = NULL, {col} = ?, name = ?, updated_by = ?, updated_at = ? WHERE id = ?"),
            &[pi(parent), P::S(name), P::I(u.id), P::S(t.clone()), P::I(vi(&it, "id"))]).await?;
        names.push(format!("{} \"{}\"", type_label(&typ), vs(&it, "name")));
    }
    svc.audit(Some(u.id), "drive.restore", "drive", None, &format!("Khôi phục từ thùng rác: {}", names.join(", ")), None).await;
    emit(&st, "drive.item.restored", u.id, "drive.item", json!({"items": items_json(&items)}));
    js(json!({"ok": true, "count": names.len()}))
}
async fn purge_items(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let items: Vec<(String, i64)> = if b.get("all") == Some(&Value::Bool(true)) {
        let (f, fl) = svc.trash_items(&cx).await;
        f.iter().chain(fl.iter()).filter(|x| x["can"]["purge"].as_bool() == Some(true)).map(|x| (vs(x, "type"), vi(x, "id"))).collect()
    } else {
        let items = parse_items(&b, 500)?;
        for (typ, id) in &items {
            let Some(it) = svc.get_item(typ, *id).await else { return nf(&format!("Không tìm thấy {}", type_label(typ))) };
            // Kiểm quyền TRƯỚC (theo quyền hiện tại), lời lỗi không kèm tên mục; tên chỉ xuất hiện với người được xóa vĩnh viễn.
            if !DriveService::can_purge(&u, &it, svc.access(&cx, typ, &it).await.level) { return forb(NO_RIGHT); }
            if !has(&it, "deleted_at") { return bad(&format!("\"{}\" chưa ở thùng rác — hãy xóa vào thùng rác trước", vs(&it, "name"))); }
        }
        items
    };
    if items.is_empty() { return js(json!({"ok": true, "count": 0})); }
    let mut names = vec![];
    for (typ, id) in &items { if let Some(it) = svc.get_item(typ, *id).await { names.push(format!("{} \"{}\"", type_label(typ), vs(&it, "name"))); } }
    let n = svc.purge(&items, Some(u.id)).await?;
    svc.audit(Some(u.id), "drive.purge", "drive", None, &format!("Xóa vĩnh viễn: {} ({n} tệp trên máy chủ)", names.join(", ")), None).await;
    emit(&st, "drive.item.purged", u.id, "drive.item", json!({"items": items_json(&items)}));
    js(json!({"ok": true, "count": items.len(), "files": n}))
}

// ── Chia sẻ ──────────────────────────────────────────────────────────────────────────────────
async fn target_name(svc: &DriveService, s: &Value) -> String {
    if vs(s, "target_type") == "user" { svc.name_of(oi(s, "target_id")).await } else { svc.dept_name(oi(s, "target_id")).await }
}
async fn with_descendants(svc: &DriveService, ids: &[i64]) -> Vec<i64> {
    let mut out: Vec<i64> = ids.to_vec();
    let mut i = 0;
    while i < out.len() {
        for r in all(&svc.db, "SELECT id FROM departments WHERE parent_id = ? AND deleted_at IS NULL", &[P::I(out[i])]).await {
            let id = vi(&r, "id");
            if !out.contains(&id) { out.push(id); }
        }
        i += 1;
    }
    out
}
const SHARE_SQL: &str = "SELECT s.*, u.full_name AS created_by_name FROM drive_shares s LEFT JOIN users u ON u.id = s.created_by";

async fn shares_get(Extension(svc): Svc, AuthUser(u): AuthUser, Query(q): Q) -> Out {
    let cx = svc.cx(&u).await;
    let typ = if q.get("item_type").map(|s| s.as_str()) == Some("folder") { "folder" } else { "file" };
    let item_id = q.get("item_id").and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let (it, a) = load_item(&svc, &cx, typ, item_id, MANAGE, false).await?;
    let mut direct = vec![];
    for mut s in all(&svc.db, &format!("{SHARE_SQL} WHERE s.item_type = ? AND s.item_id = ? ORDER BY s.target_type DESC, s.id"), &[P::S(typ.into()), P::I(item_id)]).await {
        s["target_name"] = json!(target_name(&svc, &s).await);
        direct.push(s);
    }
    let ancestors: Vec<&Value> = if typ == "folder" { a.chain.iter().skip(1).collect() } else { a.chain.iter().collect() };
    let mut inherited = vec![];
    for f in ancestors {
        for mut s in all(&svc.db, &format!("{SHARE_SQL} WHERE s.item_type = 'folder' AND s.item_id = ? ORDER BY s.id"), &[P::I(vi(f, "id"))]).await {
            s["target_name"] = json!(target_name(&svc, &s).await);
            s["from_folder_id"] = json!(vi(f, "id"));
            s["from_folder_name"] = f.get("name").cloned().unwrap_or(Value::Null);
            inherited.push(s);
        }
    }
    js(json!({"item": {"type": typ, "id": item_id, "name": it.get("name"), "space": it.get("space"), "owner_id": it.get("owner_id"), "department_id": it.get("department_id")}, "direct": direct, "inherited": inherited}))
}
fn id_list(b: &Value, k: &str) -> R<Vec<i64>> {
    match b.get(k) {
        None | Some(Value::Null) => Ok(vec![]),
        Some(Value::Array(a)) => {
            let v: Vec<i64> = a.iter().filter_map(|x| to_int(Some(x))).collect();
            if v.len() != a.len() { return bad(&format!("{k} phải là danh sách số nguyên")); }
            Ok(v)
        }
        _ => bad(&format!("{k} phải là danh sách")),
    }
}
async fn shares_post(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let Some(typ) = b.get("item_type").and_then(|x| x.as_str()).filter(|t| *t == "folder" || *t == "file") else { return bad("Loại mục không hợp lệ") };
    let Some(item_id) = to_int(b.get("item_id")).filter(|x| *x > 0) else { return bad("Mục chia sẻ là bắt buộc") };
    let Some(perm) = b.get("permission").and_then(|x| x.as_str()).filter(|p| *p == "view" || *p == "edit") else { return bad("Quyền không hợp lệ") };
    let cx = svc.cx(&u).await;
    let (it, _) = load_item(&svc, &cx, typ, item_id, MANAGE, false).await?;
    let mut user_ids: Vec<i64> = vec![];
    for id in id_list(&b, "user_ids")? { if id != u.id && !(vs(&it, "space") == "my" && oi(&it, "owner_id") == Some(id)) && !user_ids.contains(&id) { user_ids.push(id); } }
    let mut dept_ids: Vec<i64> = vec![];
    for id in id_list(&b, "dept_ids")? { if !dept_ids.contains(&id) { dept_ids.push(id); } }
    if user_ids.is_empty() && dept_ids.is_empty() { return bad("Chọn người dùng hoặc phòng ban để chia sẻ"); }
    let ok_users: Vec<i64> = if user_ids.is_empty() { vec![] } else {
        all(&svc.db, &format!("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND id IN ({})", in_clause(user_ids.len())), &ids_p(&user_ids)).await.iter().map(|x| vi(x, "id")).collect()
    };
    let ok_depts: Vec<i64> = if dept_ids.is_empty() { vec![] } else {
        all(&svc.db, &format!("SELECT id FROM departments WHERE deleted_at IS NULL AND id IN ({})", in_clause(dept_ids.len())), &ids_p(&dept_ids)).await.iter().map(|x| vi(x, "id")).collect()
    };
    if ok_users.len() != user_ids.len() || ok_depts.len() != dept_ids.len() { return bad("Người dùng hoặc phòng ban không hợp lệ"); }
    let t = now_str();
    for (tt, ids) in [("user", &ok_users), ("dept", &ok_depts)] {
        for id in ids.iter() {
            run(&svc.db, "INSERT INTO drive_shares (item_type, item_id, target_type, target_id, permission, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) \
                          ON CONFLICT(item_type, item_id, target_type, target_id) DO UPDATE SET permission = excluded.permission, updated_at = excluded.updated_at",
                &[P::S(typ.into()), P::I(item_id), P::S(tt.into()), P::I(*id), P::S(perm.into()), P::I(u.id), P::S(t.clone()), P::S(t.clone())]).await?;
        }
    }
    let mut recipients = ok_users.clone();
    if !ok_depts.is_empty() {
        let ds = with_descendants(&svc, &ok_depts).await;
        recipients.extend(all(&svc.db, &format!("SELECT id FROM users WHERE deleted_at IS NULL AND status = 'active' AND department_id IN ({})", in_clause(ds.len())), &ids_p(&ds)).await.iter().map(|x| vi(x, "id")));
    }
    let perm_label = if perm == "edit" { "Chỉnh sửa" } else { "Xem" };
    let (link, ent, ent_id) = if typ == "folder" { (format!("/drive?folder={item_id}"), None, None) } else { (format!("/drive?space=shared&file={item_id}"), Some("drive_file"), Some(item_id)) };
    svc.notify(&recipients, "drive.share", &format!("{} đã chia sẻ {} với bạn: {}", user_name(&svc, u.id).await, type_label(typ), vs(&it, "name")), Some(&format!("Quyền: {perm_label}")), &link, ent, ent_id, u.id).await;
    let mut who = vec![];
    for id in &ok_users { who.push(svc.name_of(Some(*id)).await); }
    for id in &ok_depts { who.push(svc.dept_name(Some(*id)).await); }
    svc.audit(Some(u.id), "drive.share", if typ == "folder" { "drive_folder" } else { "drive_file" }, Some(item_id),
        &format!("Chia sẻ {} \"{}\" (quyền {perm_label}) cho: {}", type_label(typ), vs(&it, "name"), who.join(", ")), Some(json!({"user_ids": ok_users, "dept_ids": ok_depts, "permission": perm}))).await;
    emit(&st, "drive.share.created", u.id, "drive.share", json!({"id": item_id, "item_type": typ, "permission": perm, "user_ids": ok_users, "dept_ids": ok_depts}));
    js(json!({"ok": true, "count": ok_users.len() + ok_depts.len()}))
}
async fn load_share(svc: &DriveService, cx: &Cx<'_>, sid: i64) -> R<(Value, Value)> {
    let Some(s) = one(&svc.db, "SELECT * FROM drive_shares WHERE id = ?", &[P::I(sid)]).await else { return nf("Không tìm thấy lượt chia sẻ") };
    let (it, _) = load_item(svc, cx, &vs(&s, "item_type"), vi(&s, "item_id"), MANAGE, true).await?;
    Ok((s, it))
}
async fn share_put(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(sid): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (s, it) = load_share(&svc, &cx, sid).await?;
    let Some(perm) = b.get("permission").and_then(|x| x.as_str()).filter(|p| *p == "view" || *p == "edit") else { return bad("Quyền không hợp lệ") };
    run(&svc.db, "UPDATE drive_shares SET permission = ?, updated_at = ? WHERE id = ?", &[P::S(perm.into()), P::S(now_str()), P::I(sid)]).await?;
    svc.audit(Some(u.id), "drive.share.update", if vs(&s, "item_type") == "folder" { "drive_folder" } else { "drive_file" }, oi(&it, "id"),
        &format!("Đổi quyền chia sẻ \"{}\" cho {}: {}", vs(&it, "name"), target_name(&svc, &s).await, if perm == "edit" { "Chỉnh sửa" } else { "Xem" }), None).await;
    emit(&st, "drive.share.updated", u.id, "drive.share", json!({"id": sid, "permission": perm}));
    js(json!({"ok": true}))
}
async fn share_delete(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(sid): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (s, it) = load_share(&svc, &cx, sid).await?;
    run(&svc.db, "DELETE FROM drive_shares WHERE id = ?", &[P::I(sid)]).await?;
    svc.audit(Some(u.id), "drive.unshare", if vs(&s, "item_type") == "folder" { "drive_folder" } else { "drive_file" }, oi(&it, "id"),
        &format!("Ngừng chia sẻ \"{}\" với {}", vs(&it, "name"), target_name(&svc, &s).await), None).await;
    emit(&st, "drive.share.removed", u.id, "drive.share", json!({"id": sid}));
    js(json!({"ok": true}))
}

// ── Hạn mức ──────────────────────────────────────────────────────────────────────────────────
async fn quota_me(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    let cx = svc.cx(&u).await;
    let mut depts = vec![];
    for d in svc.accessible_depts(&cx).await {
        let id = vi(&d, "id");
        let mut q = svc.quota_info("dept", id).await;
        q["name"] = d.get("name").cloned().unwrap_or(Value::Null);
        q["mine"] = json!(Some(id) == u.department_id);
        depts.push(q);
    }
    js(json!({"user": svc.quota_info("user", u.id).await, "depts": depts, "can_manage": u.can(PERM_QUOTA)}))
}
async fn quotas_get(Extension(svc): Svc, AuthUser(u): AuthUser) -> Out {
    if !u.can(PERM_QUOTA) { return forb("Bạn không có quyền quản lý hạn mức dung lượng"); }
    let custom: HashSet<String> = all(&svc.db, "SELECT scope, target_id FROM drive_quotas WHERE quota_mb IS NOT NULL", &[]).await.iter().map(|x| format!("{}:{}", vs(x, "scope"), vi(x, "target_id"))).collect();
    let mut users = vec![];
    for mut r in all(&svc.db, "SELECT u.id, u.full_name, u.username, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.deleted_at IS NULL AND u.status = 'active' ORDER BY d.sort_order, u.sort_order, u.full_name", &[]).await {
        let id = vi(&r, "id");
        if let (Some(m), Value::Object(q)) = (r.as_object_mut(), svc.quota_info("user", id).await) { m.extend(q); }
        r["custom"] = json!(custom.contains(&format!("user:{id}")));
        users.push(r);
    }
    let mut depts = vec![];
    for mut r in all(&svc.db, "SELECT id, name FROM departments WHERE deleted_at IS NULL ORDER BY sort_order, name", &[]).await {
        let id = vi(&r, "id");
        if let (Some(m), Value::Object(q)) = (r.as_object_mut(), svc.quota_info("dept", id).await) { m.extend(q); }
        r["custom"] = json!(custom.contains(&format!("dept:{id}")));
        depts.push(r);
    }
    js(json!({"defaults": {"user_mb": svc.default_mb("user").await, "dept_mb": svc.default_mb("dept").await}, "users": users, "depts": depts}))
}
async fn quotas_defaults(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    if !u.can(PERM_QUOTA) { return forb("Bạn không có quyền quản lý hạn mức dung lượng"); }
    let Some(um) = to_int(b.get("user_mb")).filter(|v| (0..=10 * 1024 * 1024).contains(v)) else { return bad("Hạn mức mặc định mỗi người (MB) không hợp lệ") };
    let Some(dm) = to_int(b.get("dept_mb")).filter(|v| (0..=100 * 1024 * 1024).contains(v)) else { return bad("Hạn mức mặc định mỗi phòng (MB) không hợp lệ") };
    svc.set_setting("drive.quota.user_mb", um, u.id).await?;
    svc.set_setting("drive.quota.dept_mb", dm, u.id).await?;
    svc.audit(Some(u.id), "drive.quota.defaults", "drive", None, &format!("Đặt hạn mức mặc định: mỗi người {um} MB, mỗi phòng {dm} MB"), Some(json!({"user_mb": um, "dept_mb": dm}))).await;
    js(json!({"ok": true}))
}
async fn quotas_put(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    if !u.can(PERM_QUOTA) { return forb("Bạn không có quyền quản lý hạn mức dung lượng"); }
    let Some(scope) = b.get("scope").and_then(|x| x.as_str()).filter(|s| *s == "user" || *s == "dept") else { return bad("Phạm vi không hợp lệ") };
    let Some(tid) = to_int(b.get("target_id")).filter(|x| *x > 0) else { return bad("Người dùng / phòng là bắt buộc") };
    let q = match b.get("quota_mb") {
        None | Some(Value::Null) => None,
        v => match to_int(v).filter(|x| (0..=100 * 1024 * 1024).contains(x)) { Some(x) => Some(x), None => return bad("Hạn mức (MB) không hợp lệ") },
    };
    let exists = if scope == "user" { one(&svc.db, "SELECT full_name AS name FROM users WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await } else { one(&svc.db, "SELECT name FROM departments WHERE id = ? AND deleted_at IS NULL", &[P::I(tid)]).await };
    let Some(ex) = exists else { return bad(if scope == "user" { "Người dùng không tồn tại" } else { "Phòng không tồn tại" }) };
    match q {
        None => { run(&svc.db, "DELETE FROM drive_quotas WHERE scope = ? AND target_id = ?", &[P::S(scope.into()), P::I(tid)]).await?; }
        Some(v) => { run(&svc.db, "INSERT INTO drive_quotas (scope, target_id, quota_mb, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(scope, target_id) DO UPDATE SET quota_mb = excluded.quota_mb, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
            &[P::S(scope.into()), P::I(tid), P::I(v), P::I(u.id), P::S(now_str())]).await?; }
    }
    svc.audit(Some(u.id), "drive.quota.set", "drive", None, &format!("Hạn mức {} {}: {}", if scope == "user" { "người dùng" } else { "phòng" }, vs(&ex, "name"), q.map_or("theo mặc định".to_string(), |v| format!("{v} MB"))), Some(b.clone())).await;
    js(svc.quota_info(scope, tid).await)
}

// ── Yêu thích, sao chép, khóa ─────────────────────────────────────────────────────────────────
async fn favorites_post(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let Some(typ) = b.get("item_type").and_then(|x| x.as_str()).filter(|t| *t == "folder" || *t == "file") else { return bad("Loại mục không hợp lệ") };
    let Some(id) = to_int(b.get("item_id")).filter(|x| *x > 0) else { return bad("Mục là bắt buộc") };
    let cx = svc.cx(&u).await;
    let Some(it) = svc.get_item(typ, id).await else { return nf("Không tìm thấy tài liệu") };
    if svc.access(&cx, typ, &it).await.level < VIEW { return forb("Bạn không có quyền xem tài liệu này"); }
    let had = one(&svc.db, "SELECT 1 AS x FROM drive_favorites WHERE user_id = ? AND item_type = ? AND item_id = ?", &[P::I(u.id), P::S(typ.into()), P::I(id)]).await.is_some();
    let want = if b.get("favorite").map_or(true, |v| v.is_null()) { !had } else { truthy(&b, "favorite") };
    if want && !had { run(&svc.db, "INSERT INTO drive_favorites (user_id, item_type, item_id, created_at) VALUES (?, ?, ?, ?)", &[P::I(u.id), P::S(typ.into()), P::I(id), P::S(now_str())]).await?; }
    if !want && had { run(&svc.db, "DELETE FROM drive_favorites WHERE user_id = ? AND item_type = ? AND item_id = ?", &[P::I(u.id), P::S(typ.into()), P::I(id)]).await?; }
    js(json!({"favorite": want}))
}
async fn copy_post(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let items = parse_items(&b, 200)?;
    let c = svc.resolve_container(&cx, to_int(b.get("folder_id")).filter(|x| *x > 0), b.get("space").and_then(|x| x.as_str()), to_int(b.get("dept_id"))).await?;
    let mut names = vec![];
    for (typ, id) in &items { if let Some(it) = svc.get_item(typ, *id).await { names.push(format!("{} \"{}\"", type_label(typ), vs(&it, "name"))); } }
    let (nfo, nfi, bytes) = svc.copy_items(&cx, &items, &c).await?;
    let dest = match &c.folder { Some(f) => format!("{} / {}", svc.location(&cx, "folder", f).await, vs(f, "name")), None => svc.space_name(&cx, &json!({"space": c.space, "owner_id": c.owner_id, "department_id": c.department_id})).await };
    svc.audit(Some(u.id), "drive.copy", "drive", None, &format!("Sao chép {} tới \"{dest}\" ({nfo} thư mục, {nfi} tệp)", names.join(", ")), Some(json!({"dest": dest}))).await;
    emit(&st, "drive.item.copied", u.id, "drive.item", json!({"items": items_json(&items), "folders": nfo, "files": nfi}));
    js(json!({"ok": true, "folders": nfo, "files": nfi, "bytes": bytes}))
}
/// Đưa một tệp PDF trong Tài liệu sang Ký điện tử: chép thành tệp mới CHƯA gắn thực thể của chính người gọi, rồi
/// dùng `file_id` đó tạo hồ sơ (`POST /api/esign`). Bản chép độc lập nên xóa/sửa tệp gốc không ảnh hưởng hồ sơ ký.
async fn send_to_esign(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    if !u.can("esign.use") { return forb("Bạn không có quyền dùng Ký điện tử"); }
    let cx = svc.cx(&u).await;
    let (it, access) = load_file(&svc, &cx, id, VIEW).await?;
    let Some(f) = one(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[pi(oi(&it, "current_file_id"))]).await else { return bad("Chỉ trình ký tệp PDF") };
    if vs(&f, "mime") != "application/pdf" && !vs(&f, "original_name").to_lowercase().ends_with(".pdf") {
        return bad("Chỉ trình ký tệp PDF");
    }
    let Some(from) = svc.abs_path(&f) else { return bad("Tệp nguồn không hợp lệ") };
    let (to, rel) = svc.new_stored_path()?;
    std::fs::copy(&from, &to).map_err(DriveService::io_err)?;
    let phys = Phys { original_name: vs(&f, "original_name"), stored_path: rel, mime: os(&f, "mime"), size: vi(&f, "size"), sha256: os(&f, "sha256") };
    let file_id = svc.insert_file_row(u.id, &phys).await?;
    crate::drive_sign::record(&svc.db, id, file_id, u.id, access.level >= EDIT, &now_str()).await?;
    svc.audit(Some(u.id), "drive.esign.send", "drive_file", Some(id), &format!("Chép tệp \"{}\" sang Ký điện tử", vs(&it, "name")), None).await;
    js(json!({ "file_id": file_id, "name": phys.original_name, "size": phys.size }))
}
async fn lock_post(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    load_file(&svc, &cx, id, EDIT).await?;
    if let Some((m, lock)) = svc.lock_conflict(id, u.id).await {
        return Ok((StatusCode::CONFLICT, Json(json!({"error": m, "lock": lock}))).into_response());
    }
    js(json!({"lock": svc.acquire_lock(&u, id).await?}))
}
async fn unlock_post(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let Some(it) = svc.get_file(id).await else { return nf("Không tìm thấy tệp") };
    let was_mine = oi(&it, "lock_user_id") == Some(u.id);
    svc.release_lock(u.id, id).await;
    let mut version = None;
    // Kết thúc phiên sửa: chụp phiên bản nếu nội dung đã thay đổi
    if was_mine && vs(&it, "kind") == "doc" { version = svc.snapshot(id, u.id, Some("Kết thúc phiên soạn thảo"), false).await?; }
    js(json!({"ok": true, "version": version}))
}

// ── Tài liệu soạn thảo ────────────────────────────────────────────────────────────────────────
async fn doc_create(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let Some(name) = body_str(&b, "name", 255, "Tên tài liệu", true)?.filter(|n| !n.is_empty()) else { return bad("Tên tài liệu là bắt buộc") };
    let desc = body_str(&b, "description", 2000, "Mô tả", true)?;
    let html_in = body_str(&b, "html", DOC_MAX * 3 / 2, "Nội dung", false)?.unwrap_or_default();
    let space = b.get("space").and_then(|x| x.as_str());
    if let Some(s) = space { if !SPACES.contains(&s) { return bad("Không gian lưu trữ không hợp lệ"); } }
    let cx = svc.cx(&u).await;
    let c = svc.resolve_container(&cx, to_int(b.get("folder_id")).filter(|x| *x > 0), Some(space.unwrap_or("my")), to_int(b.get("dept_id"))).await?;
    let (id, title) = svc.create_doc(&u, &c, &name, &html_in, desc.as_deref()).await?;
    let whr = match &c.folder { Some(f) => vs(f, "name"), None => svc.space_name(&cx, &json!({"space": c.space, "owner_id": c.owner_id, "department_id": c.department_id})).await };
    svc.audit(Some(u.id), "drive.doc.create", "drive_file", Some(id), &format!("Tạo tài liệu soạn thảo \"{title}\" ({whr})"), None).await;
    emit(&st, "drive.file.created", u.id, "drive.doc", json!({"id": id}));
    js(json!({"id": id, "name": title}))
}
async fn doc_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    let (it, a) = load_doc(&svc, &cx, id, VIEW).await?;
    let d = svc.get_doc(id).await.unwrap_or_else(|| json!({"html": "", "rev": 0}));
    svc.touch_recent(u.id, "file", id).await;
    let row = one(&svc.db, &format!("{FILE_SQL} WHERE f.id = ?"), &[P::I(id)]).await.unwrap_or(Value::Null);
    let mut o = svc.out(&cx, "file", row, a.level);
    o["html"] = d.get("html").cloned().unwrap_or(json!(""));
    o["rev"] = d.get("rev").cloned().unwrap_or(json!(0));
    o["saved_at"] = d.get("saved_at").cloned().unwrap_or(Value::Null);
    o["saved_by_name"] = match oi(&d, "saved_by") { Some(s) => json!(svc.name_of(Some(s)).await), None => Value::Null };
    o["lock"] = svc.lock_state(&it, u.id).await.unwrap_or(Value::Null);
    o["location"] = json!(svc.location(&cx, "file", &it).await);
    o["folder_link"] = json!(svc.link_of(&cx, "file", &it).await);
    o["lock_minutes"] = json!(svc.lock_minutes().await);
    o["favorite"] = json!(svc.fav_set(u.id).await.contains(&format!("file:{id}")));
    js(o)
}
async fn doc_content(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_doc(&svc, &cx, id, EDIT).await?;
    let html_in = body_str(&b, "html", DOC_MAX * 3 / 2, "Nội dung", false)?.unwrap_or_default();
    let rev = to_int(b.get("rev"));
    let release = truthy(&b, "release");
    let lock = svc.acquire_lock(&u, id).await?;
    let d = svc.get_doc(id).await.unwrap_or_else(|| json!({"html": "", "rev": 0}));
    if let Some(r) = rev.filter(|r| *r != 0) {
        if r != vi(&d, "rev") && oi(&d, "saved_by") != Some(u.id) {
            return Err(e_conf(&format!("Tài liệu đã được {} cập nhật lúc {}. Hãy tải lại để xem bản mới nhất.", svc.name_of(oi(&d, "saved_by")).await, vs(&d, "saved_at").get(11..16).unwrap_or(""))));
        }
    }
    let clean = html::sanitize(&html_in);
    // Dòng 583: máy chủ cấp mã cho khối chưa có mã và bỏ mã trùng. Làm SAU khi làm sạch, vì bộ làm
    // sạch mới là nơi quyết định thẻ nào còn lại.
    let (clean, khois) = khoi::gan_ma(&clean);
    let size = clean.len() as i64;
    if clean.len() > DOC_MAX { return bad("Nội dung tài liệu vượt quá 2 MB"); }
    let growth = size - vi(&it, "size");
    if growth > 0 { svc.check_quota(&Cont::parent_of("file", &it), growth).await?; }
    let t = now_str();
    run(&svc.db, "UPDATE drive_docs SET html = ?, rev = rev + 1, saved_by = ?, saved_at = ? WHERE drive_file_id = ?", &[P::S(clean.clone()), P::I(u.id), P::S(t.clone()), P::I(id)]).await?;
    run(&svc.db, "UPDATE drive_files SET size = ?, updated_by = ?, updated_at = ? WHERE id = ?", &[P::I(size), P::I(u.id), P::S(t.clone()), P::I(id)]).await?;
    // Tự tạo phiên bản: lần lưu đầu của người khác hoặc cách phiên bản trước trên 10 phút
    let last = svc.last_doc_version(id).await;
    let stale = match &last { None => true, Some(l) => oi(l, "created_by") != Some(u.id) || hours_between(&vs(l, "created_at"), &t) * 60.0 > 10.0 };
    let mut version = if stale { svc.snapshot(id, u.id, Some("Tự lưu"), false).await? } else { None };
    // Rời trình soạn: lưu nốt rồi mở khóa, chụp phiên bản kết thúc phiên
    if release {
        svc.release_lock(u.id, id).await;
        if let Some(v) = svc.snapshot(id, u.id, Some("Kết thúc phiên soạn thảo"), false).await? { version = Some(v); }
    }
    // Dòng 583: dựng lại chỉ mục khối. Chỉ mục là bản TRA, nội dung thật vẫn ở `drive_docs.html`,
    // nên dựng lại từ đầu mỗi lần lưu là đúng và rẻ hơn là dò từng khối đổi.
    run(&svc.db, "DELETE FROM drive_doc_blocks WHERE drive_file_id = ?", &[P::I(id)]).await?;
    for (i, k) in khois.iter().enumerate() {
        run(&svc.db, "INSERT INTO drive_doc_blocks (drive_file_id, block_key, sort_order, type, text, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            &[P::I(id), P::S(k.key.clone()), P::I(i as i64), P::S(k.kind.clone()), P::S(k.text.clone()), P::S(t.clone())]).await?;
    }
    // Nhắc @: chỉ báo cho người MỚI được nhắc, và chỉ khi họ THẬT SỰ xem được tài liệu này — nhắc
    // tên không phải là cách chia sẻ, nếu không thì một cái @ là lộ cả tài liệu.
    let nhac = khoi::nguoi_duoc_nhac(&clean);
    let mut bao: Vec<i64> = vec![];
    for uid in nhac {
        if uid == u.id || !svc.user_active(uid).await {
            continue;
        }
        let da = count(&svc.db, "SELECT COUNT(*) FROM drive_doc_mentions WHERE drive_file_id = ? AND user_id = ?", &[P::I(id), P::I(uid)]).await;
        if da > 0 {
            continue;
        }
        if !svc.user_can_view_doc(uid, id).await {
            continue;
        }
        let kk = khois.iter().find(|k| clean.contains(&format!("data-k=\"{}\"", k.key)) && k.text.contains('@')).map(|k| k.key.clone());
        run(&svc.db, "INSERT INTO drive_doc_mentions (drive_file_id, user_id, block_key, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
            &[P::I(id), P::I(uid), ps_(kk.as_deref()), P::I(u.id), P::S(t.clone())]).await?;
        bao.push(uid);
    }
    if !bao.is_empty() {
        svc.notify(&bao, "drive.mention", &format!("Bạn được nhắc trong tài liệu “{}”", vs(&it, "name")), None,
            &format!("/drive/docs/{id}"), Some("drive_file"), Some(id), u.id).await;
    }
    let after = svc.get_doc(id).await.unwrap_or(Value::Null);
    let mut r = json!({"rev": after.get("rev"), "saved_at": after.get("saved_at"), "size": size, "version": version,
        "lock": if release { Value::Null } else { lock }, "blocks": khois.len(), "mentioned": bao});
    if clean != html_in { r["sanitized"] = json!(clean); }
    js(r)
}
async fn doc_version_create(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_doc(&svc, &cx, id, EDIT).await?;
    let note = body_str(&b, "note", 500, "Ghi chú", true)?.filter(|n| !n.is_empty());
    let version = svc.snapshot(id, u.id, Some(note.as_deref().unwrap_or("Lưu phiên bản")), true).await?;
    svc.audit(Some(u.id), "drive.doc.version", "drive_file", Some(id), &format!("Lưu phiên bản {} của tài liệu \"{}\"", version.unwrap_or(0), vs(&it, "name")), Some(json!({"note": note}))).await;
    emit(&st, "drive.file.version", u.id, "drive.doc", json!({"id": id, "version": version}));
    js(json!({"ok": true, "version": version}))
}
async fn doc_versions(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    load_doc(&svc, &cx, id, VIEW).await?;
    js(json!(all(&svc.db, "SELECT v.id, v.version, v.size, v.note, v.created_by, v.created_at, u.full_name AS created_by_name FROM drive_doc_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.drive_file_id = ? ORDER BY v.version DESC, v.id DESC", &[P::I(id)]).await))
}
async fn doc_version_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path((id, vid)): Path<(i64, i64)>) -> Out {
    let cx = svc.cx(&u).await;
    load_doc(&svc, &cx, id, VIEW).await?;
    let Some(v) = one(&svc.db, "SELECT * FROM drive_doc_versions WHERE id = ? AND drive_file_id = ?", &[P::I(vid), P::I(id)]).await else { return nf("Không tìm thấy phiên bản") };
    js(json!({"id": vi(&v, "id"), "version": vi(&v, "version"), "html": html::sanitize(&vs(&v, "html")), "note": v.get("note"), "created_at": v.get("created_at"), "created_by_name": svc.name_of(oi(&v, "created_by")).await}))
}
async fn doc_version_restore(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path((id, vid)): Path<(i64, i64)>, h: HeaderMap) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_doc(&svc, &cx, id, EDIT).await?;
    let Some(v) = one(&svc.db, "SELECT * FROM drive_doc_versions WHERE id = ? AND drive_file_id = ?", &[P::I(vid), P::I(id)]).await else { return nf("Không tìm thấy phiên bản") };
    svc.acquire_lock(&u, id).await?;
    let clean = html::sanitize(&vs(&v, "html"));
    let size = clean.len() as i64;
    let growth = size * 2 - vi(&it, "size");
    if growth > 0 { svc.check_quota(&Cont::parent_of("file", &it), growth).await?; }
    let t = now_str();
    run(&svc.db, "UPDATE drive_docs SET html = ?, rev = rev + 1, saved_by = ?, saved_at = ? WHERE drive_file_id = ?", &[P::S(clean), P::I(u.id), P::S(t.clone()), P::I(id)]).await?;
    run(&svc.db, "UPDATE drive_files SET size = ?, updated_by = ?, updated_at = ? WHERE id = ?", &[P::I(size), P::I(u.id), P::S(t), P::I(id)]).await?;
    let version = svc.snapshot(id, u.id, Some(&format!("Khôi phục từ phiên bản {}", vi(&v, "version"))), true).await?;
    svc.audit(Some(u.id), "drive.doc.restore", "drive_file", Some(id), &format!("Khôi phục phiên bản {} của tài liệu \"{}\" (thành phiên bản {})", vi(&v, "version"), vs(&it, "name"), version.unwrap_or(0)), None).await;
    emit(&st, "drive.file.version", u.id, "drive.doc", json!({"id": id, "version": version}));
    js(json!({"ok": true, "version": version}))
}
async fn doc_export(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(q): Query<HashMap<String, String>>) -> Out {
    let cx = svc.cx(&u).await;
    let (it, _) = load_doc(&svc, &cx, id, VIEW).await?;
    let d = svc.get_doc(id).await.unwrap_or_else(|| json!({"html": ""}));
    let name = vs(&it, "name");
    let title = if q.get("title").is_some_and(|t| t == "1") { name.as_str() } else { "" };
    let buf = docx::build(&html::sanitize(&vs(&d, "html")), title);
    svc.audit(Some(u.id), "drive.doc.export", "drive_file", Some(id), &format!("Xuất Word tài liệu \"{name}\""), None).await;
    Ok((
        [
            (axum::http::header::CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.wordprocessingml.document".to_string()),
            (axum::http::header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{}", docx::file_name(&name))),
        ],
        buf,
    )
        .into_response())
}
async fn doc_text(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    load_doc(&svc, &cx, id, VIEW).await?;
    let d = svc.get_doc(id).await.unwrap_or_else(|| json!({"html": ""}));
    js(json!({"text": html::to_text(&vs(&d, "html"))}))
}

/// Dòng 583 — CHỈ MỤC KHỐI của một tài liệu: mục lục, người được nhắc, và các thẻ nhúng đã giải
/// nghĩa thành tên.
///
/// Thẻ nhúng giải nghĩa **theo quyền của chính người đang hỏi**: nhúng một đề xuất mà người xem
/// không có quyền xem thì chỉ trả về “không xem được”, không lộ tên. Nhúng là cách DẪN, không phải
/// cách chia sẻ.
async fn doc_blocks(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    load_doc(&svc, &cx, id, VIEW).await?;
    let blocks: Vec<Value> = all(&svc.db, "SELECT block_key, sort_order, type, text FROM drive_doc_blocks WHERE drive_file_id = ? ORDER BY sort_order", &[P::I(id)])
        .await
        .iter()
        .map(|r| json!({ "key": vs(r, "block_key"), "order": vi(r, "sort_order"), "type": vs(r, "type"), "text": vs(r, "text") }))
        .collect();
    let nhac: Vec<Value> = all(
        &svc.db,
        "SELECT m.user_id, u.full_name, m.block_key, m.created_at FROM drive_doc_mentions m JOIN users u ON u.id = m.user_id \
         WHERE m.drive_file_id = ? ORDER BY m.id",
        &[P::I(id)],
    )
    .await
    .iter()
    .map(|r| json!({ "user_id": vi(r, "user_id"), "name": vs(r, "full_name"), "block_key": r.get("block_key"), "at": vs(r, "created_at") }))
    .collect();
    let d = svc.get_doc(id).await.unwrap_or_else(|| json!({"html": ""}));
    let mut nhung: Vec<Value> = vec![];
    for (kind, tid) in khoi::cac_nhung(&vs(&d, "html")) {
        let (ten, xem) = svc.giai_nghia_nhung(&cx, &kind, tid).await;
        nhung.push(json!({ "kind": kind, "id": tid, "title": ten, "can_view": xem }));
    }
    js(json!({ "id": id, "blocks": blocks, "mentions": nhac, "embeds": nhung }))
}

// ── Sửa trực tiếp .txt / .md / .csv ───────────────────────────────────────────────────────────
async fn text_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    let (it, a) = load_file(&svc, &cx, id, VIEW).await?;
    DriveService::text_info(&it)?;
    let Some(f) = one(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[pi(oi(&it, "current_file_id"))]).await else { return nf("Tệp không còn trên máy chủ") };
    let buf = svc.read_text_file(&f)?;
    let bom = buf.len() >= 3 && buf[0] == 0xef && buf[1] == 0xbb && buf[2] == 0xbf;
    svc.touch_recent(u.id, "file", id).await;
    js(json!({
        "id": id, "name": it.get("name"), "version": it.get("version"), "text": String::from_utf8_lossy(&buf[if bom { 3 } else { 0 }..]), "bom": bom,
        "can_edit": a.level >= EDIT, "lock": svc.lock_state(&it, u.id).await, "lock_minutes": svc.lock_minutes().await, "updated_at": it.get("updated_at"),
    }))
}
/// Dòng 587 — XEM TRƯỚC Word / Excel. Trả HTML đã che ký tự, để màn hình dựng thẳng.
///
/// Quyền: y như xem tệp (`VIEW`) — xem trước không nới thêm gì. Không ghi phiên bản, không đổi
/// tệp; chỉ đọc. Có ghi vào "gần đây" như `text_get`, vì đây cũng là một lần người dùng mở tệp.
async fn preview_get(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>) -> Out {
    let cx = svc.cx(&u).await;
    let (it, a) = load_file(&svc, &cx, id, VIEW).await?;
    let ext = ext_of(&vs(&it, "name"));
    // `ext_of` trả kèm dấu chấm (".docx"), không phải "docx".
    if !matches!(ext.as_str(), ".docx" | ".xlsx") {
        return bad("Chỉ xem trước được tệp .docx và .xlsx");
    }
    if vi(&it, "size") as usize > xem_truoc::MAX_SIZE {
        return bad("Tệp lớn hơn 20 MB, hãy tải xuống để xem");
    }
    let Some(f) = one(&svc.db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[pi(oi(&it, "current_file_id"))]).await else {
        return nf("Tệp không còn nội dung");
    };
    let buf = svc.read_text_file(&f)?;
    let (html, dem) = match ext.as_str() {
        ".docx" => xem_truoc::docx_sang_html(buf),
        _ => xem_truoc::xlsx_sang_html(buf),
    }
    .map_err(|m| e_bad(&m))?;
    svc.touch_recent(u.id, "file", id).await;
    js(json!({
        "id": id, "name": it.get("name"), "kind": if ext == ".docx" { "word" } else { "excel" },
        "html": html, "blocks": dem, "version": it.get("version"), "can_edit": a.level >= EDIT,
        "note": "Bản xem trước chỉ dựng phần chữ và bảng — tải xuống để xem đúng bản in.",
    }))
}
async fn text_put(Extension(svc): Svc, AuthUser(u): AuthUser, State(st): State<crate::AppState>, Path(id): Path<i64>, h: HeaderMap, Json(b): Json<Value>) -> Out {
    csrf(&h)?;
    let cx = svc.cx(&u).await;
    let (it, _) = load_file(&svc, &cx, id, EDIT).await?;
    refuse_signing(&svc, id).await?;
    let mime = DriveService::text_info(&it)?;
    let text = body_str(&b, "text", TEXT_MAX, "Nội dung", false)?.unwrap_or_default();
    let note = body_str(&b, "note", 1000, "Ghi chú", true)?.filter(|n| !n.is_empty());
    if let Some(v) = to_int(b.get("version")).filter(|v| *v != 0) {
        if v != vi(&it, "version") { return Err(e_conf("Tệp đã có phiên bản mới hơn. Hãy tải lại trước khi lưu.")); }
    }
    svc.acquire_lock(&u, id).await?;
    let text = text.replace('\0', "");
    let mut buf: Vec<u8> = vec![];
    if truthy(&b, "bom") { buf.extend_from_slice(&[0xef, 0xbb, 0xbf]); }
    buf.extend_from_slice(text.as_bytes());
    if buf.len() > TEXT_MAX { return bad("Nội dung vượt quá 2 MB"); }
    svc.check_quota(&Cont::parent_of("file", &it), buf.len() as i64).await?;
    let version = svc.write_text_version(&u, &it, &buf, mime, note.as_deref().unwrap_or("Sửa trực tiếp")).await?;
    svc.audit(Some(u.id), "drive.file.edit_text", "drive_file", Some(id), &format!("Sửa trực tiếp tệp \"{}\" (phiên bản {version})", vs(&it, "name")), Some(json!({"note": note}))).await;
    emit(&st, "drive.file.version", u.id, "drive.file", json!({"id": id, "version": version}));
    js(json!({"ok": true, "version": version}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static N: AtomicUsize = AtomicUsize::new(0);

    fn user(id: i64, dept: Option<i64>, admin: bool, perms: &[&str]) -> User {
        User {
            id,
            username: format!("u{id}"),
            perms: if admin { vec!["*".into()] } else { perms.iter().map(|s| s.to_string()).collect() },
            is_admin: admin,
            department_id: dept,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }
    async fn mk() -> (DriveService, PathBuf) {
        let n = N.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("drive_test_{}_{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(4)
            .connect_with(sqlx::sqlite::SqliteConnectOptions::new().filename(dir.join("t.db")).create_if_missing(true).journal_mode(sqlx::sqlite::SqliteJournalMode::Wal))
            .await
            .unwrap();
        for ddl in [
            "CREATE TABLE users (id INTEGER PRIMARY KEY, full_name TEXT, username TEXT, status TEXT DEFAULT 'active', department_id INTEGER, sort_order INTEGER DEFAULT 0, deleted_at TEXT)",
            "CREATE TABLE departments (id INTEGER PRIMARY KEY, name TEXT, parent_id INTEGER, sort_order INTEGER DEFAULT 0, deleted_at TEXT)",
            "CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, original_name TEXT NOT NULL, stored_path TEXT NOT NULL, mime TEXT, size INTEGER, sha256 TEXT, uploaded_by INTEGER, entity TEXT, entity_id INTEGER, created_at TEXT, deleted_at TEXT, deleted_by INTEGER)",
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by INTEGER)",
            "CREATE TABLE audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, action TEXT, entity TEXT, entity_id INTEGER, summary TEXT, data TEXT, ip TEXT, created_at TEXT)",
            "INSERT INTO departments (id, name, parent_id) VALUES (1, 'Phòng A', NULL), (2, 'Phòng A1', 1), (3, 'Phòng B', NULL)",
            "INSERT INTO users (id, full_name, username, department_id) VALUES (1, 'Chủ', 'chu', 1), (2, 'Khác', 'khac', 3), (3, 'Cùng phòng', 'cungphong', 1), (9, 'Admin', 'admin', NULL)",
        ] {
            sqlx::query(ddl).execute(&db).await.unwrap();
        }
        sqlx::raw_sql(include_str!("../../platform-core/migrations/0015_drive.sql")).execute(&db).await.unwrap();
        (DriveService::new(db, dir.clone()), dir)
    }
    async fn my_container(svc: &DriveService, u: &User) -> Cont {
        let cx = svc.cx(u).await;
        svc.resolve_container(&cx, None, Some("my"), None).await.ok().unwrap()
    }
    async fn add_file(svc: &DriveService, u: &User, c: &Cont, name: &str, bytes: &[u8]) -> i64 {
        let (abs, rel) = svc.new_stored_path().ok().unwrap();
        std::fs::write(&abs, bytes).unwrap();
        let fid = svc.insert_file_row(u.id, &Phys { original_name: name.into(), stored_path: rel, mime: Some("text/plain".into()), size: bytes.len() as i64, sha256: None }).await.ok().unwrap();
        let id = insert_id(&svc.db, "INSERT INTO drive_files (space, owner_id, department_id, folder_id, name, current_file_id, version, mime, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 'text/plain', ?, ?, ?)",
            &[P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), pi(c.folder_id), P::S(name.into()), P::I(fid), P::I(bytes.len() as i64), P::I(u.id), P::S(now_str())]).await.ok().unwrap();
        run(&svc.db, "INSERT INTO drive_versions (drive_file_id, version, file_id, name, size, created_by, created_at) VALUES (?, 1, ?, ?, ?, ?, ?)", &[P::I(id), P::I(fid), P::S(name.into()), P::I(bytes.len() as i64), P::I(u.id), P::S(now_str())]).await.ok().unwrap();
        run(&svc.db, "UPDATE files SET entity = 'drive_file', entity_id = ? WHERE id = ?", &[P::I(id), P::I(fid)]).await.ok().unwrap();
        id
    }
    async fn add_folder(svc: &DriveService, u: &User, c: &Cont, name: &str) -> i64 {
        insert_id(&svc.db, "INSERT INTO drive_folders (space, owner_id, department_id, parent_id, name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            &[P::S(c.space.clone()), pi(c.owner_id), pi(c.department_id), pi(c.folder_id), P::S(name.into()), P::I(u.id), P::S(now_str())]).await.ok().unwrap()
    }

    /// D-2 (logic thuần): "từng tạo" không đủ để xóa vĩnh viễn khi quyền hiện tại dưới mức sửa.
    #[test]
    fn trash_rights_follow_current_level() {
        for lv in [NONE, VIEW, ADD] {
            assert!(!purge_allowed(false, false, true, lv));
            assert!(!trash_actor_ok(lv));
        }
        for lv in [EDIT, MANAGE] {
            assert!(purge_allowed(false, false, true, lv));
            assert!(trash_actor_ok(lv));
            assert!(!purge_allowed(false, false, false, lv)); // không phải người tạo / chủ / quản trị
        }
        assert!(purge_allowed(true, false, false, NONE));
        assert!(purge_allowed(false, true, false, NONE));
        assert!(!NO_RIGHT.contains('"'));
    }

    /// D-2: người được chia sẻ từng tạo + xóa tệp; sau khi bị gỡ chia sẻ thì không còn thấy thùng rác,
    /// không khôi phục / xóa vĩnh viễn được; chủ không gian vẫn làm được.
    #[tokio::test]
    async fn trash_rights_revoked_with_share() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let guest = user(2, Some(3), false, &[]);
        let c = my_container(&svc, &owner).await;
        let folder = add_folder(&svc, &owner, &c, "Chung").await;
        let inner = Cont { folder_id: Some(folder), ..c.clone() };
        let fid = add_file(&svc, &guest, &inner, "khach-tao.txt", b"x").await; // created_by = khách, chủ không gian = 1
        run(&svc.db, "UPDATE drive_files SET deleted_at = ?, deleted_by = 2 WHERE id = ?", &[P::S(now_str()), P::I(fid)]).await.ok().unwrap();
        run(&svc.db, "INSERT INTO drive_shares (item_type, item_id, target_type, target_id, permission) VALUES ('folder', ?, 'user', 2, 'edit')", &[P::I(folder)]).await.ok().unwrap();
        let it = svc.get_file(fid).await.unwrap();

        // Còn chia sẻ quyền sửa: thấy, khôi phục, xóa vĩnh viễn được.
        let cg = svc.cx(&guest).await;
        let (_, files) = svc.trash_items(&cg).await;
        assert_eq!(files.len(), 1);
        assert_eq!(files[0]["can"]["restore"], true);
        assert_eq!(files[0]["can"]["purge"], true);
        assert!(svc.can_restore(&cg, "file", &it).await);

        // Hạ xuống chỉ xem: mất cả ba.
        run(&svc.db, "UPDATE drive_shares SET permission = 'view'", &[]).await.ok().unwrap();
        let cg = svc.cx(&guest).await;
        assert!(svc.trash_items(&cg).await.1.is_empty());
        assert!(!svc.can_restore(&cg, "file", &it).await);
        assert!(!DriveService::can_purge(&guest, &it, svc.access(&cg, "file", &it).await.level));

        // Gỡ chia sẻ: mất cả ba.
        run(&svc.db, "DELETE FROM drive_shares", &[]).await.ok().unwrap();
        let cg = svc.cx(&guest).await;
        assert!(svc.trash_items(&cg).await.1.is_empty());
        assert!(!svc.can_restore(&cg, "file", &it).await);
        assert!(!DriveService::can_purge(&guest, &it, svc.access(&cg, "file", &it).await.level));

        // Chủ không gian vẫn thấy, khôi phục, xóa vĩnh viễn được dù không phải người tạo / người xóa.
        let co = svc.cx(&owner).await;
        let (_, files) = svc.trash_items(&co).await;
        assert_eq!(files.len(), 1);
        assert_eq!(files[0]["can"]["restore"], true);
        assert_eq!(files[0]["can"]["purge"], true);
        // Người ngoài sao chép mục không xem được: lời lỗi chung, không kèm tên.
        let dest = my_container(&svc, &guest).await;
        let e = svc.copy_items(&cg, &[("folder".into(), folder)], &dest).await.err().unwrap();
        assert_eq!(e.status(), StatusCode::FORBIDDEN);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn docx_package_and_body() {
        let b = docx::html_to_body("<h1>Mục</h1><ol><li>một</li><li>hai</li></ol><table><tr><th colspan=\"2\">A &amp; B</th></tr></table><p><a href=\"https://a.vn\">link</a></p>");
        assert!(b.contains(r#"<w:outlineLvl w:val="0"/>"#) && b.contains(">2. <") && b.contains(r#"<w:gridSpan w:val="2"/>"#) && b.contains("A &amp; B") && b.contains(" (https://a.vn)"), "{b}");
        let z = docx::build("<p>x</p>", "Tiêu đề");
        assert!(z.starts_with(b"PK\x03\x04") && z.windows(17).any(|w| w == b"word/document.xml"));
        assert_eq!(docx::file_name("a/b:c"), "a-b-c.docx");
        assert_eq!(secs_to_purge("2026-12-14 02:39:59"), 1);
        assert_eq!(secs_to_purge("2026-12-14 02:40:00"), 86_400);
    }

    #[test]
    fn sanitize_strips_dangerous_markup() {
        let s = html::sanitize(r#"<p onclick="x()">Xin <b>chào</b><script>alert(1)</script><a href="javascript:alert(1)">bad</a> <a href="https://a.vn/x?a=1&b=2">ok</a><img src=x onerror=y></p><iframe src=z></iframe>"#);
        assert!(!s.contains("script") && !s.contains("onclick") && !s.contains("javascript") && !s.contains("<img") && !s.contains("iframe"), "{s}");
        assert!(s.contains("<p>Xin <b>chào</b>"), "{s}");
        assert!(s.contains(r#"href="https://a.vn/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer""#), "{s}");
        assert_eq!(html::sanitize("<p>chưa đóng <b>đậm"), "<p>chưa đóng <b>đậm</b></p>");
        assert_eq!(html::sanitize("a < b & c"), "a &lt; b &amp; c");
        assert_eq!(html::to_text("<p>Một</p><p>Hai<br>ba</p>"), "Một\nHai\nba");
    }

    #[tokio::test]
    async fn per_object_levels_and_share_inheritance() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let other = user(2, Some(3), false, &[]);
        let mate = user(3, Some(1), false, &[]);
        let c = my_container(&svc, &owner).await;
        let folder = add_folder(&svc, &owner, &c, "Hồ sơ").await;
        let inner = Cont { folder_id: Some(folder), ..c.clone() };
        let file = add_file(&svc, &owner, &inner, "a.txt", b"xin chao").await;
        // người khác: không thấy; cùng phòng cũng không thấy "Tài liệu của tôi"
        assert!(!svc.can_view_file(&other, file).await);
        assert!(!svc.can_view_file(&mate, file).await);
        assert!(svc.can_view_file(&owner, file).await);
        // chia sẻ THƯ MỤC cha (xem) → tệp bên trong xem được nhưng không sửa
        run(&svc.db, "INSERT INTO drive_shares (item_type, item_id, target_type, target_id, permission) VALUES ('folder', ?, 'user', 2, 'view')", &[P::I(folder)]).await.ok().unwrap();
        let cx = svc.cx(&other).await;
        let f = svc.get_file(file).await.unwrap();
        let a = svc.access(&cx, "file", &f).await;
        assert_eq!(a.level, VIEW);
        assert!(svc.can_view_file(&other, file).await);
        // chia sẻ cho phòng → thành viên phòng (và phòng con) thấy
        run(&svc.db, "INSERT INTO drive_shares (item_type, item_id, target_type, target_id, permission) VALUES ('file', ?, 'dept', 1, 'edit')", &[P::I(file)]).await.ok().unwrap();
        assert!(svc.can_view_file(&mate, file).await);
        let cx3 = svc.cx(&mate).await;
        assert_eq!(svc.access(&cx3, "file", &f).await.level, EDIT);
        // thùng rác: chỉ người có quyền sửa xem được tệp
        run(&svc.db, "UPDATE drive_files SET deleted_at = ? WHERE id = ?", &[P::S(now_str()), P::I(file)]).await.ok().unwrap();
        assert!(!svc.can_view_file(&other, file).await);
        assert!(svc.can_view_file(&mate, file).await);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn org_space_and_dept_space_levels() {
        let (svc, dir) = mk().await;
        seed_perms(&svc.db).await.ok(); // bảng permissions chưa có trong DB thử → bỏ qua lỗi
        let plain = user(2, Some(3), false, &[]);
        let clerk = user(3, Some(1), false, &[PERM_ORG]);
        let admin = user(9, None, true, &[]);
        let org = serde_json::json!({"space": "org"});
        let (cp, cc, ca) = (svc.cx(&plain).await, svc.cx(&clerk).await, svc.cx(&admin).await);
        assert_eq!(svc.base_level(&cp, &org), VIEW);
        assert_eq!(svc.base_level(&cc, &org), MANAGE);
        assert_eq!(svc.base_level(&ca, &org), MANAGE);
        // phòng: thành viên (kể cả phòng cha của phòng con) = ADD; người ngoài phòng = NONE
        let dept = serde_json::json!({"space": "dept", "department_id": 1, "created_by": 5});
        assert_eq!(svc.base_level(&cc, &dept), ADD);
        assert_eq!(svc.base_level(&cp, &dept), NONE);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn unique_name_and_clean_name() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let c = my_container(&svc, &owner).await;
        add_file(&svc, &owner, &c, "Báo cáo.docx", b"1").await;
        add_folder(&svc, &owner, &c, "Báo cáo (2).docx").await;
        assert_eq!(svc.unique_name(&c, "báo cáo.DOCX", "file", None).await, "báo cáo (3).DOCX");
        assert_eq!(svc.unique_name(&c, "Mới.txt", "file", None).await, "Mới.txt");
        assert_eq!(DriveService::clean_name("  a/b\\c \n d ").ok().unwrap(), "a-b-c d");
        assert!(DriveService::clean_name(" \u{1} ").is_err());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn quota_blocks_over_limit_and_unlimited_org() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let c = my_container(&svc, &owner).await;
        run(&svc.db, "INSERT INTO drive_quotas (scope, target_id, quota_mb) VALUES ('user', 1, 1)", &[]).await.ok().unwrap();
        add_file(&svc, &owner, &c, "x.bin", &vec![0u8; 600 * 1024]).await;
        assert!(svc.check_quota(&c, 100 * 1024).await.is_ok());
        let e = svc.check_quota(&c, 500 * 1024).await.err().unwrap();
        assert_eq!(e.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let org = Cont { space: "org".into(), owner_id: None, department_id: None, folder_id: None, level: MANAGE, folder: None };
        assert!(svc.check_quota(&org, 10_i64 * 1024 * 1024 * 1024).await.is_ok());
        assert_eq!(svc.default_mb("user").await, 2048);
        let info = svc.quota_info("user", 1).await;
        assert_eq!(info["quota_mb"], 1);
        assert!(info["used"].as_i64().unwrap() >= 600 * 1024);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn copy_tree_clones_files_and_purge_deletes_disk() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let c = my_container(&svc, &owner).await;
        let folder = add_folder(&svc, &owner, &c, "Gốc").await;
        let inner = Cont { folder_id: Some(folder), ..c.clone() };
        add_file(&svc, &owner, &inner, "n.txt", b"noi dung").await;
        let sub = add_folder(&svc, &owner, &inner, "Con").await;
        add_file(&svc, &owner, &Cont { folder_id: Some(sub), ..c.clone() }, "m.txt", b"mm").await;
        let cx = svc.cx(&owner).await;
        let (nfo, nfi, _) = svc.copy_items(&cx, &[("folder".into(), folder)], &c).await.ok().unwrap();
        assert_eq!((nfo, nfi), (2, 2));
        let names: Vec<String> = all(&svc.db, "SELECT name FROM drive_folders WHERE parent_id IS NULL ORDER BY id", &[]).await.iter().map(|r| vs(r, "name")).collect();
        assert_eq!(names, vec!["Gốc".to_string(), "Gốc (2)".to_string()]);
        // tệp vật lý được nhân bản (đường dẫn khác) và gắn thực thể drive_file
        let paths: Vec<String> = all(&svc.db, "SELECT stored_path FROM files", &[]).await.iter().map(|r| vs(r, "stored_path")).collect();
        assert_eq!(paths.len(), 4);
        assert_eq!(paths.iter().collect::<HashSet<_>>().len(), 4);
        assert_eq!(count(&svc.db, "SELECT COUNT(*) FROM files WHERE entity = 'drive_file' AND entity_id IS NOT NULL", &[]).await, 4);
        // sao chép vào chính nó bị chặn
        let into_self = Cont { folder_id: Some(sub), ..c.clone() };
        assert!(svc.copy_items(&cx, &[("folder".into(), folder)], &into_self).await.is_err());
        // xóa vĩnh viễn cây gốc: dọn DB + tệp trên đĩa
        let n = svc.purge(&[("folder".into(), folder)], Some(1)).await.ok().unwrap();
        assert_eq!(n, 2);
        assert_eq!(count(&svc.db, "SELECT COUNT(*) FROM drive_files", &[]).await, 2); // còn 2 tệp của bản sao
        assert_eq!(count(&svc.db, "SELECT COUNT(*) FROM drive_versions", &[]).await, 2);
        assert_eq!(count(&svc.db, "SELECT COUNT(*) FROM files WHERE deleted_at IS NULL", &[]).await, 2);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn lock_and_doc_snapshots() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let c = my_container(&svc, &owner).await;
        let (id, _) = svc.create_doc(&owner, &c, "Biên bản", "<p>một</p><script>x</script>", None).await.ok().unwrap();
        let d = svc.get_doc(id).await.unwrap();
        assert_eq!(vs(&d, "html"), "<p>một</p>");
        assert_eq!(svc.snapshot(id, 1, Some("trùng"), false).await.ok().unwrap(), Some(1)); // trùng → không tạo mới
        run(&svc.db, "UPDATE drive_docs SET html = '<p>hai</p>' WHERE drive_file_id = ?", &[P::I(id)]).await.ok().unwrap();
        assert_eq!(svc.snapshot(id, 1, None, false).await.ok().unwrap(), Some(2));
        // khóa mềm: người khác bị chặn, chủ khóa thì qua
        let lock = svc.acquire_lock(&owner, id).await.ok().unwrap();
        assert_eq!(lock["mine"], true);
        assert!(svc.lock_conflict(id, 2).await.is_some());
        assert!(svc.lock_conflict(id, 1).await.is_none());
        assert_eq!(svc.acquire_lock(&user(2, Some(3), false, &[]), id).await.err().unwrap().status(), StatusCode::CONFLICT);
        svc.release_lock(1, id).await;
        assert!(svc.lock_conflict(id, 2).await.is_none());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn move_cycle_and_search_respect_access() {
        let (svc, dir) = mk().await;
        let owner = user(1, Some(1), false, &[]);
        let other = user(2, Some(3), false, &[]);
        let c = my_container(&svc, &owner).await;
        let a = add_folder(&svc, &owner, &c, "Báo cáo tháng").await;
        let b = add_folder(&svc, &owner, &Cont { folder_id: Some(a), ..c.clone() }, "Con").await;
        assert!(svc.descendant_folder_ids(a).await.contains(&b));
        let (cxo, cxx) = (svc.cx(&owner).await, svc.cx(&other).await);
        assert_eq!(svc.search(&cxo, "bao cao", 10).await.len(), 1); // tìm không dấu
        assert_eq!(svc.search(&cxx, "bao cao", 10).await.len(), 0); // người khác không thấy
        // đường dẫn hiển thị không lộ tên thư mục cho người không có quyền
        let folder_b = svc.get_folder(b).await.unwrap();
        assert_eq!(svc.location(&cxo, "folder", &folder_b).await, "Tài liệu của tôi / Báo cáo tháng");
        let _ = std::fs::remove_dir_all(dir);
    }
}
