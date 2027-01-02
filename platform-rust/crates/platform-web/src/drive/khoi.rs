//! drive/khoi — dòng 583: SOẠN THẢO THEO KHỐI, NHẮC @ và NHÚNG THẺ.
//!
//! Một tài liệu soạn trong hệ thống vẫn lưu là HTML, nhưng mỗi thẻ cấp khối (đoạn, đề mục, danh
//! sách, trích dẫn, khối mã, bảng) mang thêm `data-k` — MÃ KHỐI do máy chủ cấp và giữ nguyên qua
//! mọi lần lưu. Nhờ đó bình luận gắn đoạn (dòng 584) bám được vào chính khối đó, chứ không bám
//! vào "đoạn thứ ba" — chèn một đoạn ở trên là số thứ tự lệch hết.
//!
//! Mã khối do MÁY CHỦ cấp, không tin mã người gửi lên: trùng mã thì hai bình luận của hai đoạn
//! khác nhau sẽ dính vào nhau. Bộ làm sạch HTML đã bỏ mọi `data-k` sai dạng; ở đây bỏ tiếp mã
//! trùng và cấp mã mới cho khối chưa có.

use super::html::{tokenize, Tok};
use std::collections::HashSet;

/// Thẻ được coi là một KHỐI của tài liệu.
pub(super) const KHOI: [&str; 10] = ["p", "h1", "h2", "h3", "h4", "ul", "ol", "blockquote", "pre", "table"];
const MAX_KHOI: usize = 2_000;
/// Chữ giữ lại cho mỗi khối trong chỉ mục — đủ để hiện mục lục và tìm, không phải bản lưu.
const MAX_CHU: usize = 300;

pub(super) struct Khoi {
    pub key: String,
    pub kind: String,
    pub text: String,
}

fn ma_moi(da_co: &HashSet<String>, dem: &mut usize) -> String {
    loop {
        *dem += 1;
        // Mã ngắn, đọc được, không mang nghĩa gì: "b1", "b2"… Lần lưu sau giữ nguyên mã cũ nên
        // chỉ khối MỚI mới nhận mã mới, không phải đánh số lại từ đầu.
        let k = format!("b{dem}");
        if !da_co.contains(&k) {
            return k;
        }
    }
}

/// Cấp mã cho các khối chưa có `data-k`, bỏ mã trùng, và trả về HTML mới cùng danh sách khối.
///
/// Làm trên HTML **đã làm sạch** — tin rằng thẻ và thuộc tính đã qua danh sách trắng, nên ở đây chỉ
/// còn lo mã khối.
pub(super) fn gan_ma(html: &str) -> (String, Vec<Khoi>) {
    let mut da_co: HashSet<String> = HashSet::new();
    let mut dem = 0usize;
    let mut out = String::with_capacity(html.len() + 64);
    let mut khois: Vec<Khoi> = vec![];
    // Khối đang mở: (tên thẻ, chỉ số trong `khois`). Khối lồng trong khối (đoạn trong ô bảng)
    // không tính thành khối riêng — một ô bảng không phải một đoạn của tài liệu.
    let mut dang: Option<(String, usize)> = None;
    let mut sau = 0usize;
    for t in tokenize(html) {
        match t {
            Tok::Open { tag, attrs } => {
                let la_khoi = KHOI.contains(&tag.as_str()) && dang.is_none();
                let mut a = String::new();
                if la_khoi {
                    let cu = attrs.get("data-k").map(|x| x.trim().to_string()).filter(|x| !x.is_empty() && !da_co.contains(x));
                    let key = cu.unwrap_or_else(|| ma_moi(&da_co, &mut dem));
                    da_co.insert(key.clone());
                    if khois.len() < MAX_KHOI {
                        khois.push(Khoi { key: key.clone(), kind: tag.clone(), text: String::new() });
                        dang = Some((tag.clone(), khois.len() - 1));
                        sau = 0;
                    }
                    a.push_str(&format!(" data-k=\"{key}\""));
                }
                for (k, v) in attrs.iter() {
                    if la_khoi && k == "data-k" {
                        continue;
                    }
                    a.push_str(&format!(" {k}=\"{}\"", super::html::esc_attr(v)));
                }
                if let Some((_, i)) = dang {
                    if tag == "br" {
                        khois[i].text.push(' ');
                    }
                }
                out.push_str(&format!("<{tag}{a}>"));
                if KHOI.contains(&tag.as_str()) && dang.as_ref().is_some_and(|(x, _)| *x == tag) {
                    sau += 1;
                }
            }
            Tok::Close(tag) => {
                out.push_str(&format!("</{tag}>"));
                if let Some((mo, _)) = &dang {
                    if *mo == tag {
                        sau = sau.saturating_sub(1);
                        if sau == 0 {
                            dang = None;
                        }
                    }
                }
            }
            Tok::Text(x) => {
                out.push_str(&x);
                if let Some((_, i)) = dang {
                    if khois[i].text.chars().count() < MAX_CHU {
                        khois[i].text.push_str(&super::html::decode_entities(&x));
                    }
                }
            }
        }
    }
    for k in khois.iter_mut() {
        k.text = k.text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_CHU).collect();
    }
    (out, khois)
}

/// Mã những người được nhắc @ trong tài liệu, không trùng, theo thứ tự xuất hiện.
pub(super) fn nguoi_duoc_nhac(html: &str) -> Vec<i64> {
    let mut out: Vec<i64> = vec![];
    for t in tokenize(html) {
        if let Tok::Open { tag, attrs } = t {
            if tag != "span" {
                continue;
            }
            if let Some(id) = attrs.get("data-mention").and_then(|x| x.trim().parse::<i64>().ok()).filter(|x| *x > 0) {
                if !out.contains(&id) && out.len() < 200 {
                    out.push(id);
                }
            }
        }
    }
    out
}

/// Các thẻ nhúng trong tài liệu: (loại, mã), không trùng, theo thứ tự xuất hiện.
pub(super) fn cac_nhung(html: &str) -> Vec<(String, i64)> {
    let mut out: Vec<(String, i64)> = vec![];
    for t in tokenize(html) {
        if let Tok::Open { tag, attrs } = t {
            if tag != "div" {
                continue;
            }
            let Some(v) = attrs.get("data-embed") else { continue };
            let Some((k, i)) = v.trim().split_once(':') else { continue };
            let Ok(id) = i.parse::<i64>() else { continue };
            let item = (k.to_string(), id);
            if id > 0 && !out.contains(&item) && out.len() < 200 {
                out.push(item);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cap_ma_giu_ma_cu_va_bo_ma_trung() {
        // Khối đã có mã thì GIỮ; khối chưa có thì cấp mới; mã trùng thì khối sau nhận mã khác.
        let (h, k) = gan_ma("<p data-k=\"b7\">Một</p><p>Hai</p><p data-k=\"b7\">Ba</p>");
        assert_eq!(k.iter().map(|x| x.key.as_str()).collect::<Vec<_>>(), ["b7", "b1", "b2"]);
        assert!(h.contains("data-k=\"b7\">Một"));
        assert_eq!(k[2].text, "Ba");
    }

    #[test]
    fn doan_trong_o_bang_khong_thanh_khoi_rieng() {
        let (_, k) = gan_ma("<table><tr><td><p>Trong ô</p></td></tr></table><p>Ngoài</p>");
        assert_eq!(k.len(), 2);
        assert_eq!(k[0].kind, "table");
        assert_eq!(k[0].text, "Trong ô");
    }

    #[test]
    fn nhac_va_nhung_khong_trung() {
        let h = "<p>Nhờ <span data-mention=\"5\">A</span> và <span data-mention=\"7\">B</span>, lại <span data-mention=\"5\">A</span></p>\
                 <div data-embed=\"task:3\"></div><div data-embed=\"task:3\"></div><div data-embed=\"request:9\"></div>";
        assert_eq!(nguoi_duoc_nhac(h), vec![5, 7]);
        assert_eq!(cac_nhung(h), vec![("task".to_string(), 3), ("request".to_string(), 9)]);
    }
}
