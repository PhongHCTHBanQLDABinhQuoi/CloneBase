//! drive/xem_truoc — dòng 587: XEM TRƯỚC tệp Word (.docx) và Excel (.xlsx) ngay trong ứng dụng.
//!
//! Trước đây muốn biết trong tệp có gì thì phải tải xuống rồi mở bằng Word/Excel. Không xem được
//! trên điện thoại, và mỗi lần tìm một tệp là một lần tải về máy — tệp của dân nằm rải rác khắp
//! nơi. Ở đây máy chủ tự đọc tệp và dựng HTML để xem ngay.
//!
//! Làm ngay trong máy chủ, KHÔNG gọi dịch vụ ngoài: tệp ở đây có hồ sơ dân, gửi sang LibreOffice
//! Online hay Google Docs Viewer là đưa dữ liệu ra ngoài. Đổi lại thì chỉ dựng được phần chữ và
//! bảng — đủ để đọc và tìm, không phải bản in đúng từng ly.
//!
//! `.docx` / `.xlsx` thực chất là tệp nén chứa XML. Đọc bằng `zip` (đã dùng cho `docx_template`)
//! và một bộ quét XML gọn viết tay — `quick-xml` chưa có trong bản dựng và một bộ quét thẻ đủ
//! dùng cho OOXML chỉ mất vài chục dòng, không đáng thêm một thư viện.

use std::io::Read;

/// Giới hạn: tệp lớn hơn thì bảo người dùng tải xuống, đừng để máy chủ ngồi giải nén 200 MB.
pub(super) const MAX_SIZE: usize = 20 * 1024 * 1024;
/// Chặn "bom nén": tổng số byte đã giải nén.
const MAX_GIAI_NEN: usize = 80 * 1024 * 1024;
const MAX_O: usize = 20_000;
const MAX_DONG: usize = 2_000;
const MAX_CHU: usize = 400_000;

/// Che các ký tự có nghĩa trong HTML. Nội dung tệp là dữ liệu người dùng nạp lên: không bao giờ
/// nối thẳng vào HTML.
pub(super) fn che(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

/// Một thẻ hoặc một đoạn chữ trong XML.
enum The<'a> {
    /// (tên thẻ, phần thuộc tính thô, có phải thẻ tự đóng không)
    Mo(&'a str, &'a str, bool),
    Dong(&'a str),
    Chu(&'a str),
}

/// Quét XML thành chuỗi thẻ / chữ. Đủ cho OOXML: không xử lý DTD, không thực thể ngoài, nên cũng
/// không dính lỗ hổng thực thể ngoài (XXE) — thứ mà một bộ phân tích XML đầy đủ phải tự tắt.
fn quet(xml: &str) -> Vec<The<'_>> {
    let b = xml.as_bytes();
    let mut out = vec![];
    let mut i = 0usize;
    while i < b.len() {
        if b[i] == b'<' {
            let Some(j) = xml[i..].find('>').map(|x| x + i) else { break };
            let trong = &xml[i + 1..j];
            if trong.starts_with('?') || trong.starts_with('!') {
                i = j + 1;
                continue;
            }
            if let Some(ten) = trong.strip_prefix('/') {
                out.push(The::Dong(ten.trim()));
            } else {
                let tu_dong = trong.ends_with('/');
                let than = trong.strip_suffix('/').unwrap_or(trong);
                let (ten, thuoc) = match than.find(|c: char| c.is_whitespace()) {
                    Some(k) => (&than[..k], &than[k..]),
                    None => (than, ""),
                };
                out.push(The::Mo(ten, thuoc, tu_dong));
            }
            i = j + 1;
        } else {
            let j = xml[i..].find('<').map(|x| x + i).unwrap_or(b.len());
            if j > i {
                out.push(The::Chu(&xml[i..j]));
            }
            i = j;
        }
    }
    out
}

/// Giải thực thể XML trong phần chữ.
fn go_thuc_the(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut it = s.char_indices();
    while let Some((i, c)) = it.next() {
        if c != '&' {
            out.push(c);
            continue;
        }
        let Some(k) = s[i..].find(';').filter(|x| *x <= 10) else {
            out.push('&');
            continue;
        };
        let ten = &s[i + 1..i + k];
        let thay = match ten {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            t => t
                .strip_prefix("#x")
                .and_then(|h| u32::from_str_radix(h, 16).ok())
                .or_else(|| t.strip_prefix('#').and_then(|d| d.parse::<u32>().ok()))
                .and_then(char::from_u32),
        };
        match thay {
            Some(c) => {
                out.push(c);
                for _ in 0..k {
                    it.next();
                }
            }
            None => out.push('&'),
        }
    }
    out
}

fn thuoc_tinh(thuoc: &str, ten: &str) -> Option<String> {
    let mot = format!("{ten}=\"");
    let i = thuoc.find(&mot)? + mot.len();
    let j = thuoc[i..].find('"')? + i;
    Some(go_thuc_the(&thuoc[i..j]))
}

fn doc_phan(ar: &mut zip::ZipArchive<std::io::Cursor<Vec<u8>>>, ten: &str, da_doc: &mut usize) -> Option<String> {
    let mut f = ar.by_name(ten).ok()?;
    if f.size() as usize > MAX_GIAI_NEN || *da_doc + f.size() as usize > MAX_GIAI_NEN {
        return None;
    }
    let mut s = String::new();
    f.read_to_string(&mut s).ok()?;
    *da_doc += s.len();
    Some(s)
}

// ── Word ───────────────────────────────────────────────────────────────────────

/// Dựng HTML từ `word/document.xml`: đoạn văn, đề mục, in đậm / nghiêng, danh sách và bảng.
/// Không dựng: ảnh, hộp chữ, chân trang, kiểu chữ riêng — những thứ chỉ ảnh hưởng hình thức.
pub(super) fn docx_sang_html(buf: Vec<u8>) -> Result<(String, usize), String> {
    let mut ar = zip::ZipArchive::new(std::io::Cursor::new(buf)).map_err(|_| "Tệp .docx hỏng hoặc không phải tệp Word".to_string())?;
    let mut da_doc = 0usize;
    let xml = doc_phan(&mut ar, "word/document.xml", &mut da_doc).ok_or("Không đọc được nội dung tệp Word")?;
    let mut html = String::new();
    let mut dem_doan = 0usize;
    // Trạng thái của đoạn đang dựng.
    let (mut trong_doan, mut doan, mut kieu, mut la_ds) = (false, String::new(), String::new(), false);
    let (mut dam, mut nghieng, mut lay_chu) = (false, false, false);
    let mut trong_bang = false;
    let mut ds_dang_mo = false;
    for t in quet(&xml) {
        match t {
            The::Mo("w:tbl", _, _) => {
                if ds_dang_mo {
                    html.push_str("</ul>");
                    ds_dang_mo = false;
                }
                trong_bang = true;
                html.push_str("<table class=\"xt-bang\">");
            }
            The::Dong("w:tbl") => {
                trong_bang = false;
                html.push_str("</table>");
            }
            The::Mo("w:tr", _, _) if trong_bang => html.push_str("<tr>"),
            The::Dong("w:tr") if trong_bang => html.push_str("</tr>"),
            The::Mo("w:tc", _, _) if trong_bang => html.push_str("<td>"),
            The::Dong("w:tc") if trong_bang => html.push_str("</td>"),
            The::Mo("w:p", _, tu_dong) => {
                trong_doan = true;
                doan.clear();
                kieu.clear();
                la_ds = false;
                if tu_dong {
                    trong_doan = false;
                }
            }
            The::Mo("w:pStyle", a, _) => {
                if let Some(v) = thuoc_tinh(a, "w:val") {
                    kieu = v;
                }
            }
            The::Mo("w:numPr", _, _) => la_ds = true,
            The::Mo("w:b", a, _) => dam = thuoc_tinh(a, "w:val").map(|v| v != "0" && v != "false").unwrap_or(true),
            The::Dong("w:rPr") => {}
            The::Mo("w:i", a, _) => nghieng = thuoc_tinh(a, "w:val").map(|v| v != "0" && v != "false").unwrap_or(true),
            The::Mo("w:t", _, _) => lay_chu = true,
            The::Dong("w:t") => lay_chu = false,
            The::Mo("w:br", _, _) | The::Mo("w:cr", _, _) => doan.push_str("<br>"),
            The::Mo("w:tab", _, _) => doan.push_str("&nbsp;&nbsp;&nbsp;&nbsp;"),
            The::Dong("w:r") => {
                dam = false;
                nghieng = false;
            }
            The::Chu(c) if lay_chu && trong_doan => {
                let mut x = che(&go_thuc_the(c));
                if nghieng {
                    x = format!("<em>{x}</em>");
                }
                if dam {
                    x = format!("<strong>{x}</strong>");
                }
                doan.push_str(&x);
            }
            The::Dong("w:p") if trong_doan => {
                trong_doan = false;
                dem_doan += 1;
                if dem_doan > MAX_DONG || html.len() > MAX_CHU {
                    html.push_str("<p class=\"xt-cat\">… tệp còn nữa, hãy tải xuống để xem đầy đủ.</p>");
                    break;
                }
                let muc = kieu.strip_prefix("Heading").and_then(|n| n.parse::<u8>().ok()).filter(|n| (1..=6).contains(n));
                if la_ds && !trong_bang {
                    if !ds_dang_mo {
                        html.push_str("<ul class=\"xt-ds\">");
                        ds_dang_mo = true;
                    }
                    html.push_str(&format!("<li>{doan}</li>"));
                    continue;
                }
                if ds_dang_mo {
                    html.push_str("</ul>");
                    ds_dang_mo = false;
                }
                match muc {
                    Some(n) => html.push_str(&format!("<h{n}>{doan}</h{n}>")),
                    None if doan.trim().is_empty() && !trong_bang => html.push_str("<p class=\"xt-trong\"></p>"),
                    None => html.push_str(&format!("<p>{doan}</p>")),
                }
            }
            _ => {}
        }
    }
    if ds_dang_mo {
        html.push_str("</ul>");
    }
    Ok((html, dem_doan))
}

// ── Excel ──────────────────────────────────────────────────────────────────────

/// Cột dạng chữ ("B", "AA") sang số thứ tự bắt đầu từ 0.
fn cot_cua(r: &str) -> usize {
    let mut n = 0usize;
    for c in r.chars().take_while(|c| c.is_ascii_alphabetic()) {
        n = n * 26 + (c.to_ascii_uppercase() as usize - 'A' as usize + 1);
    }
    n.saturating_sub(1)
}

/// Dựng HTML từ các trang tính: mỗi trang một bảng. Công thức hiển thị **kết quả đã lưu trong
/// tệp**, không tính lại — tính lại cần cả bộ hàm Excel, và con số trong tệp là con số người lập
/// tệp đã thấy.
pub(super) fn xlsx_sang_html(buf: Vec<u8>) -> Result<(String, usize), String> {
    let mut ar = zip::ZipArchive::new(std::io::Cursor::new(buf)).map_err(|_| "Tệp .xlsx hỏng hoặc không phải tệp Excel".to_string())?;
    let mut da_doc = 0usize;
    // Chuỗi dùng chung.
    let mut chuoi: Vec<String> = vec![];
    if let Some(xml) = doc_phan(&mut ar, "xl/sharedStrings.xml", &mut da_doc) {
        let (mut trong_si, mut lay, mut cur) = (false, false, String::new());
        for t in quet(&xml) {
            match t {
                The::Mo("si", _, _) => {
                    trong_si = true;
                    cur.clear();
                }
                The::Mo("t", _, _) if trong_si => lay = true,
                The::Dong("t") => lay = false,
                The::Chu(c) if lay => cur.push_str(&go_thuc_the(c)),
                The::Dong("si") => {
                    trong_si = false;
                    chuoi.push(std::mem::take(&mut cur));
                }
                _ => {}
            }
        }
    }
    // Tên các trang tính theo đúng thứ tự trong sổ.
    let mut ten_trang: Vec<String> = vec![];
    if let Some(xml) = doc_phan(&mut ar, "xl/workbook.xml", &mut da_doc) {
        for t in quet(&xml) {
            if let The::Mo("sheet", a, _) = t {
                ten_trang.push(thuoc_tinh(a, "name").unwrap_or_default());
            }
        }
    }
    let ten_tep: Vec<String> = ar.file_names().filter(|n| n.starts_with("xl/worksheets/sheet") && n.ends_with(".xml")).map(str::to_string).collect();
    let mut ten_tep = ten_tep;
    // sheet2.xml phải đứng sau sheet10.xml thì sai — xếp theo SỐ, không theo chữ.
    ten_tep.sort_by_key(|n| n.trim_start_matches("xl/worksheets/sheet").trim_end_matches(".xml").parse::<u32>().unwrap_or(u32::MAX));
    if ten_tep.is_empty() {
        return Err("Tệp Excel không có trang tính nào đọc được".into());
    }
    let mut html = String::new();
    let mut tong_o = 0usize;
    let mut cat = false;
    for (idx, tep) in ten_tep.iter().enumerate() {
        let Some(xml) = doc_phan(&mut ar, tep, &mut da_doc) else { continue };
        let ten = ten_trang.get(idx).filter(|x| !x.is_empty()).cloned().unwrap_or_else(|| format!("Trang {}", idx + 1));
        html.push_str(&format!("<h3 class=\"xt-trang\">{}</h3><table class=\"xt-bang\">", che(&ten)));
        let (mut kieu, mut lay, mut o, mut cot, mut cot_sau, mut dong_mo) = (String::new(), false, String::new(), 0usize, 0usize, false);
        let mut dem_dong = 0usize;
        for t in quet(&xml) {
            match t {
                The::Mo("row", _, _) => {
                    dem_dong += 1;
                    if dem_dong > MAX_DONG || tong_o > MAX_O {
                        cat = true;
                        break;
                    }
                    html.push_str("<tr>");
                    dong_mo = true;
                    cot_sau = 0;
                }
                The::Dong("row") if dong_mo => {
                    html.push_str("</tr>");
                    dong_mo = false;
                }
                The::Mo("c", a, tu_dong) => {
                    kieu = thuoc_tinh(a, "t").unwrap_or_default();
                    cot = thuoc_tinh(a, "r").map(|r| cot_cua(&r)).unwrap_or(cot_sau);
                    o.clear();
                    if tu_dong && dong_mo {
                        // Ô rỗng vẫn phải giữ chỗ, nếu không cả dòng lệch cột.
                        while cot_sau < cot {
                            html.push_str("<td></td>");
                            cot_sau += 1;
                        }
                        html.push_str("<td></td>");
                        cot_sau += 1;
                    }
                }
                The::Mo("v", _, _) | The::Mo("t", _, _) => lay = true,
                The::Dong("v") | The::Dong("t") => lay = false,
                The::Chu(c) if lay => o.push_str(&go_thuc_the(c)),
                The::Dong("c") if dong_mo => {
                    while cot_sau < cot {
                        html.push_str("<td></td>");
                        cot_sau += 1;
                    }
                    let gia_tri = if kieu == "s" {
                        o.trim().parse::<usize>().ok().and_then(|i| chuoi.get(i).cloned()).unwrap_or_default()
                    } else if kieu == "b" {
                        if o.trim() == "1" { "ĐÚNG".into() } else { "SAI".into() }
                    } else {
                        o.clone()
                    };
                    let so = kieu.is_empty() || kieu == "n";
                    html.push_str(&format!("<td{}>{}</td>", if so { " class=\"xt-so\"" } else { "" }, che(gia_tri.trim())));
                    cot_sau += 1;
                    tong_o += 1;
                }
                _ => {}
            }
        }
        if dong_mo {
            html.push_str("</tr>");
        }
        html.push_str("</table>");
        if cat {
            html.push_str("<p class=\"xt-cat\">… tệp còn nữa, hãy tải xuống để xem đầy đủ.</p>");
            break;
        }
    }
    Ok((html, tong_o))
}
