//! Trích chữ từ tệp Thư viện (.docx, .pptx, .pdf, .xlsx) để tìm theo nội dung.
//! Tệp do người dùng tải lên nên giới hạn kích thước giải nén; lỗi đọc = không lập chỉ mục.
//! `.doc`/`.ppt` kiểu cũ (nhị phân) chưa đọc được.

use std::io::Read;

const MAX_PART: u64 = 20 * 1024 * 1024;
const MAX_PDF: usize = 30 * 1024 * 1024;
const MAX_PAGES: u32 = 500;

/// Chữ trong một phần XML của Office: bỏ thẻ, đoạn văn thành khoảng trắng.
fn xml_text(xml: &str) -> String {
    let mut out = String::with_capacity(xml.len() / 4);
    let mut rest = xml;
    while let Some(lt) = rest.find('<') {
        out.push_str(&rest[..lt]);
        let Some(gt) = rest[lt..].find('>') else { break };
        let tag = &rest[lt + 1..lt + gt];
        // Hết đoạn / xuống dòng / tab: tách từ. Các thẻ khác cắt giữa một từ thì nối liền.
        if matches!(tag, "/w:p" | "/a:p" | "w:tab/" | "w:br/" | "a:br/") || tag.starts_with("w:br ") {
            out.push(' ');
        }
        rest = &rest[lt + gt + 1..];
    }
    out.push_str(rest);
    out.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

fn office_text(bytes: &[u8], wanted: impl Fn(&str) -> bool) -> Option<String> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).ok()?;
    let mut names: Vec<String> = zip.file_names().filter(|n| wanted(n)).map(String::from).collect();
    names.sort();
    let mut out = String::new();
    let mut budget = MAX_PART;
    for name in names {
        let Ok(part) = zip.by_name(&name) else { continue };
        let mut xml = String::new();
        if part.take(budget).read_to_string(&mut xml).is_err() {
            continue;
        }
        budget = budget.saturating_sub(xml.len() as u64);
        out.push_str(&xml_text(&xml));
        out.push(' ');
        if budget == 0 {
            break;
        }
    }
    Some(out)
}

pub(super) fn extract(ext: &str, bytes: &[u8]) -> Option<String> {
    let text = match ext {
        "xlsx" => crate::docgen::read_xlsx(bytes).ok()?.into_iter().flatten().filter(|c| !c.is_empty()).collect::<Vec<_>>().join(" "),
        "docx" => office_text(bytes, |n| n == "word/document.xml" || (n.starts_with("word/header") || n.starts_with("word/footnotes")) && n.ends_with(".xml"))?,
        "pptx" => office_text(bytes, |n| n.starts_with("ppt/slides/slide") && n.ends_with(".xml"))?,
        "pdf" if bytes.len() <= MAX_PDF => {
            let doc = lopdf::Document::load_mem(bytes).ok()?;
            let pages: Vec<u32> = doc.get_pages().keys().copied().take(MAX_PAGES as usize).collect();
            // Trang lỗi phông chữ thì bỏ qua trang đó, không bỏ cả tệp.
            pages.iter().filter_map(|p| doc.extract_text(&[*p]).ok()).collect::<Vec<_>>().join(" ")
        }
        _ => return None,
    };
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn office(entry: &str, xml: &str) -> Vec<u8> {
        let mut zw = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        zw.start_file(entry, zip::write::SimpleFileOptions::default()).unwrap();
        zw.write_all(xml.as_bytes()).unwrap();
        zw.finish().unwrap().into_inner()
    }

    #[test]
    fn doc_chu_word_va_trinh_chieu() {
        let w = office("word/document.xml", "<w:document><w:p><w:r><w:t>Quy </w:t></w:r><w:r><w:t>chế làm v</w:t></w:r><w:r><w:t>iệc</w:t></w:r></w:p><w:p><w:r><w:t>A &amp; B</w:t></w:r></w:p></w:document>");
        assert_eq!(extract("docx", &w).as_deref(), Some("Quy chế làm việc A & B"));
        let p = office("ppt/slides/slide1.xml", "<p:sld><a:p><a:r><a:t>Kế hoạch</a:t></a:r></a:p></p:sld>");
        assert_eq!(extract("pptx", &p).as_deref(), Some("Kế hoạch"));
    }

    #[test]
    fn tep_hong_hoac_kieu_khac_thi_bo_qua() {
        assert_eq!(extract("docx", b"khong phai zip"), None);
        assert_eq!(extract("pdf", b"khong phai pdf"), None);
        assert_eq!(extract("doc", b"x"), None);
    }
}
