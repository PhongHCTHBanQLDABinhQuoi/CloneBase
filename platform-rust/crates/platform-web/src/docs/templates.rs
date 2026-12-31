//! Mẫu in Word MẶC ĐỊNH (port `templates.js`) — thể thức NĐ 30/2020/NĐ-CP.

use super::docx::{create_zip, esc};

#[derive(Default, Clone, Copy)]
struct R {
    b: bool,
    i: bool,
    sz: u32,
}
#[derive(Default, Clone, Copy)]
struct O {
    align: &'static str,
    before: u32,
    after: Option<u32>,
    ind: u32,
}
const B: R = R { b: true, i: false, sz: 13 };
const I: R = R { b: false, i: true, sz: 13 };
const N: R = R { b: false, i: false, sz: 13 };
fn sz(r: R, sz: u32) -> R {
    R { sz, ..r }
}
fn o(align: &'static str, before: u32, after: u32) -> O {
    O { align, before, after: Some(after), ind: 0 }
}
fn center(after: u32) -> O {
    o("center", 0, after)
}

fn p(text: &str, o: O, r: R) -> String {
    let flags = format!("{}{}", if r.b { "<w:b/><w:bCs/>" } else { "" }, if r.i { "<w:i/><w:iCs/>" } else { "" });
    let half = r.sz * 2;
    let ind = if o.ind > 0 { format!("<w:ind w:left=\"{}\"/>", o.ind) } else { String::new() };
    let align = match o.align {
        "" => "left",
        "justify" => "both",
        a => a,
    };
    format!(
        "<w:p><w:pPr><w:spacing w:before=\"{}\" w:after=\"{}\" w:line=\"276\" w:lineRule=\"auto\"/>{ind}<w:jc w:val=\"{align}\"/></w:pPr>\
         <w:r><w:rPr>{flags}<w:sz w:val=\"{half}\"/><w:szCs w:val=\"{half}\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
        o.before,
        o.after.unwrap_or(60),
        esc(text)
    )
}
fn cell(content: &str, w: u32, shade: bool, valign: &str) -> String {
    let shd = if shade { "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"EEF2F7\"/>" } else { "" };
    format!("<w:tc><w:tcPr><w:tcW w:w=\"{w}\" w:type=\"dxa\"/>{shd}<w:vAlign w:val=\"{valign}\"/></w:tcPr>{content}</w:tc>")
}
fn c(content: &str, w: u32) -> String {
    cell(content, w, false, "top")
}
fn tr(cells: &str, header: bool) -> String {
    format!("<w:tr>{}{cells}</w:tr>", if header { "<w:trPr><w:tblHeader/></w:trPr>" } else { "" })
}
fn table(rows: &str, widths: &[u32], borders: bool) -> String {
    let val = if borders { "single" } else { "nil" };
    let grid: String = widths.iter().map(|w| format!("<w:gridCol w:w=\"{w}\"/>")).collect();
    let lines: String = ["top", "left", "bottom", "right", "insideH", "insideV"]
        .iter()
        .map(|s| format!("<w:{s} w:val=\"{val}\" w:sz=\"4\" w:space=\"0\" w:color=\"000000\"/>"))
        .collect();
    format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"{}\" w:type=\"dxa\"/><w:tblLayout w:type=\"fixed\"/><w:tblBorders>{lines}</w:tblBorders>\
         <w:tblCellMar><w:left w:w=\"70\" w:type=\"dxa\"/><w:right w:w=\"70\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{rows}</w:tbl>",
        widths.iter().sum::<u32>()
    )
}
fn header() -> String {
    let left = p("{{co_quan_chu_quan}}", center(0), N) + &p("{{co_quan}}", center(0), B) + &p("________", center(0), sz(N, 10));
    let right = p("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", center(0), sz(B, 12))
        + &p("Độc lập - Tự do - Hạnh phúc", center(0), B)
        + &p("________________________", center(40), sz(N, 10))
        + &p("{{dia_danh}}, {{ngay_thang_nam}}", center(0), I);
    table(&tr(&(c(&left, 3800) + &c(&right, 5600)), false), &[3800, 5600], false)
}
fn pack(body: &str, landscape: bool) -> Vec<u8> {
    const HEAD: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>";
    const W: &str = "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"";
    let sect = if landscape {
        "<w:sectPr><w:pgSz w:w=\"16838\" w:h=\"11906\" w:orient=\"landscape\"/><w:pgMar w:top=\"1134\" w:right=\"851\" w:bottom=\"1134\" w:left=\"1134\" w:header=\"567\" w:footer=\"567\" w:gutter=\"0\"/></w:sectPr>"
    } else {
        "<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"851\" w:bottom=\"1134\" w:left=\"1701\" w:header=\"567\" w:footer=\"567\" w:gutter=\"0\"/></w:sectPr>"
    };
    let doc = format!("{HEAD}<w:document {W}><w:body>{body}{sect}</w:body></w:document>");
    let styles = format!(
        "{HEAD}<w:styles {W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:eastAsia=\"Times New Roman\" w:cs=\"Times New Roman\"/><w:sz w:val=\"26\"/><w:szCs w:val=\"26\"/><w:lang w:val=\"vi-VN\" w:eastAsia=\"vi-VN\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"60\" w:line=\"276\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/></w:style></w:styles>"
    );
    let types = format!("{HEAD}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/></Types>");
    let rel = |t: &str, target: &str| {
        format!("{HEAD}<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/{t}\" Target=\"{target}\"/></Relationships>")
    };
    create_zip(&[
        ("[Content_Types].xml".into(), types.into_bytes()),
        ("_rels/.rels".into(), rel("officeDocument", "word/document.xml").into_bytes()),
        ("word/_rels/document.xml.rels".into(), rel("styles", "styles.xml").into_bytes()),
        ("word/document.xml".into(), doc.into_bytes()),
        ("word/styles.xml".into(), styles.into_bytes()),
    ])
}

fn phieu_giai_quyet() -> Vec<u8> {
    let ind = |align: &'static str| O { align, ind: 360, ..O::default() };
    let sign = |title: &str, name: &str| p(title, o("right", 120, 600), I) + &p(name, o("right", 0, 120), B);
    let body = [
        header(),
        p("PHIẾU GIẢI QUYẾT VĂN BẢN ĐẾN", o("center", 360, 60), sz(B, 14)),
        p("{{loai_van_ban}} số {{so_ky_hieu}} ngày {{ngay_van_ban}} của {{co_quan_ban_hanh}}", center(0), N),
        p("V/v {{trich_yeu}}", center(0), I),
        p("(Số đến: {{so_den}} — Ngày đến: {{ngay_den}}{{do_khan_mat}})", center(240), sz(N, 12)),
        p("1. Ý kiến của lãnh đạo cơ quan, tổ chức:", O::default(), B),
        p("{{y_kien_chi_dao}}", ind("justify"), N),
        p("- Giao đơn vị, cá nhân chủ trì: {{chu_tri}}", ind(""), N),
        p("- Giao các đơn vị, cá nhân tham gia phối hợp: {{phoi_hop}}", ind(""), N),
        p("- Thời hạn giải quyết: {{han_xu_ly}}", ind(""), N),
        p("- Ngày tháng cho ý kiến: {{ngay_chi_dao}}", ind(""), N),
        sign("Lãnh đạo cơ quan", "{{lanh_dao}}"),
        p("2. Ý kiến của lãnh đạo đơn vị:", O::default(), B),
        p("{{y_kien_phong}}", ind("justify"), N),
        p("- Giao cho cá nhân: {{ca_nhan_giai_quyet}}", ind(""), N),
        p("- Ngày tháng cho ý kiến: {{ngay_y_kien_phong}}", ind(""), N),
        sign("Lãnh đạo đơn vị", "{{lanh_dao_phong}}"),
        p("3. Ý kiến đề xuất của người giải quyết:", O::default(), B),
        p("{{de_xuat}}", ind("justify"), N),
        p("- Ngày tháng đề xuất ý kiến: {{ngay_de_xuat}}", ind(""), N),
        sign("Người giải quyết", "{{nguoi_giai_quyet}}"),
        // Ô mã QR tra cứu: máy chủ thay `{{ma_qr}}` bằng ẢNH QR dẫn tới chính văn bản này; mẫu nào
        // bỏ ô này đi thì bản in vẫn chạy, chỉ là không có QR (xem `docs::docx::render_with_qr`).
        p("Mã QR tra cứu: {{ma_qr}}", ind(""), sz(I, 10)),
    ]
    .concat();
    pack(&body, false)
}

fn phieu_trinh() -> Vec<u8> {
    let row = |k: &str, v: &str| tr(&(c(&p(k, o("", 0, 0), B), 2700) + &c(&p(v, o("", 0, 0), N), 6700)), false);
    let rows: String = [
        ("Loại văn bản", "{{loai_van_ban}}"),
        ("Số, ký hiệu (dự kiến)", "{{so_ky_hieu}}"),
        ("Đơn vị soạn thảo", "{{don_vi_soan}}"),
        ("Người soạn thảo", "{{nguoi_soan}}"),
        ("Người ký nháy", "{{nguoi_ky_nhay}}"),
        ("Người ký", "{{nguoi_ky}} ({{hinh_thuc_ky}})"),
        ("Độ khẩn, độ mật", "{{do_khan}}, {{do_mat}}"),
        ("Nơi nhận", "{{noi_nhan}}"),
        ("Số bản phát hành", "{{so_ban}}"),
        ("Trả lời văn bản đến", "{{tra_loi_van_ban}}"),
        ("Tài liệu kèm theo", "{{tai_lieu_kem}}"),
    ]
    .iter()
    .map(|(k, v)| row(k, v))
    .collect();
    let boxed = |title: &str, note: &str, name: &str| c(&(p(title, center(0), sz(B, 12)) + &p(note, o("center", 60, 600), I) + &p(name, o("center", 0, 60), B)), 4700);
    let sign = boxed("Ý KIẾN CỦA LÃNH ĐẠO PHÒNG", "{{y_kien_ky_nhay}}", "{{nguoi_ky_nhay}}") + &boxed("Ý KIẾN CỦA LÃNH ĐẠO BAN", "{{y_kien_ky}}", "{{nguoi_ky}}");
    let body = [
        header(),
        p("PHIẾU TRÌNH", o("center", 360, 0), sz(B, 14)),
        p("Về việc: {{trich_yeu}}", center(240), B),
        p("Kính gửi: {{kinh_gui}}", center(200), N),
        table(&rows, &[2700, 6700], true),
        p("Nội dung trình, đề xuất:", o("", 200, 60), B),
        p("{{noi_dung_trinh}}", o("justify", 0, 200), N),
        table(&tr(&sign, false), &[4700, 4700], true),
        p("NGƯỜI TRÌNH", o("right", 240, 600), B),
        p("{{nguoi_soan}}", o("right", 0, 60), B),
        // Ô mã QR tra cứu — xem chú thích ở `phieu_giai_quyet`.
        p("Mã QR tra cứu: {{ma_qr}}", o("", 200, 0), sz(I, 10)),
    ]
    .concat();
    pack(&body, false)
}

fn so_dang_ky(title: &str, cols: &[(&str, u32, &str)]) -> Vec<u8> {
    let widths: Vec<u32> = cols.iter().map(|x| x.1).collect();
    let head: String = cols.iter().map(|(l, w, _)| cell(&p(l, center(0), sz(B, 11)), *w, true, "center")).collect();
    let nums: String = cols.iter().enumerate().map(|(i, (_, w, _))| c(&p(&format!("({})", i + 1), center(0), sz(I, 10)), *w)).collect();
    let row: String = cols
        .iter()
        .enumerate()
        .map(|(i, (_, w, k))| {
            let text = format!("{}{{{{{k}}}}}{}", if i == 0 { "{{#ds}}" } else { "" }, if i + 1 == cols.len() { "{{/ds}}" } else { "" });
            c(&p(&text, o("", 0, 0), sz(N, 11)), *w)
        })
        .collect();
    let body = [
        p("{{co_quan_chu_quan}}", center(0), sz(N, 12)),
        p("{{co_quan}}", center(120), sz(B, 12)),
        p(title, center(0), sz(B, 15)),
        p("{{ten_so}}", center(0), N),
        p("Từ ngày {{tu_ngay}} đến ngày {{den_ngay}}", center(200), I),
        table(&(tr(&head, true) + &tr(&nums, true) + &tr(&row, false)), &widths, true),
        p("Tổng số: {{tong_so}} văn bản. Sổ in ngày {{ngay_in}}.", o("", 120, 60), sz(I, 11)),
    ]
    .concat();
    pack(&body, true)
}

/// Danh mục mẫu: (khóa, tên, phạm vi, biến) — hiển thị cho văn thư khi tự soạn mẫu.
pub(super) fn catalog() -> Vec<(&'static str, &'static str, &'static str, Vec<&'static str>)> {
    let book = |list: &'static str| vec!["co_quan_chu_quan", "co_quan", "ten_so", "tu_ngay", "den_ngay", "tong_so", "ngay_in", list];
    vec![
        ("phieu_giai_quyet", "Phiếu giải quyết văn bản đến", "Văn bản đến", vec!["co_quan_chu_quan", "co_quan", "dia_danh", "ngay_thang_nam", "loai_van_ban", "so_ky_hieu", "ngay_van_ban", "co_quan_ban_hanh", "trich_yeu", "so_den", "ngay_den", "do_khan_mat",
            "y_kien_chi_dao", "chu_tri", "phoi_hop", "han_xu_ly", "ngay_chi_dao", "lanh_dao", "y_kien_phong", "ca_nhan_giai_quyet", "ngay_y_kien_phong", "lanh_dao_phong", "de_xuat", "ngay_de_xuat", "nguoi_giai_quyet", "ket_qua", "ma_qr"]),
        ("phieu_trinh", "Phiếu trình ký văn bản đi", "Văn bản đi", vec!["co_quan_chu_quan", "co_quan", "dia_danh", "ngay_thang_nam", "kinh_gui", "trich_yeu", "loai_van_ban", "so_ky_hieu", "don_vi_soan", "nguoi_soan", "nguoi_ky_nhay", "nguoi_ky", "hinh_thuc_ky",
            "do_khan", "do_mat", "noi_nhan", "so_ban", "tra_loi_van_ban", "tai_lieu_kem", "noi_dung_trinh", "y_kien_ky_nhay", "y_kien_ky", "ma_qr"]),
        ("so_den", "Sổ đăng ký văn bản đến", "Sổ văn bản", book("#ds: stt, ngay_den, so_den, tac_gia, so_ky_hieu, ngay_van_ban, trich_yeu, noi_nhan, ngay_chuyen, ky_nhan, ghi_chu")),
        ("so_di", "Sổ đăng ký văn bản đi", "Sổ văn bản", book("#ds: stt, so_ky_hieu, ngay_van_ban, trich_yeu, nguoi_ky, noi_nhan, ban_luu, so_ban, ngay_chuyen, ky_nhan, ghi_chu")),
        ("so_noi_bo", "Sổ đăng ký văn bản nội bộ", "Sổ văn bản", book("#ds: stt, so_ky_hieu, ngay_van_ban, trich_yeu, nguoi_ky, noi_nhan, ban_luu, ngay_chuyen, ky_nhan, ghi_chu")),
    ]
}

pub(super) fn build(key: &str) -> Vec<u8> {
    match key {
        "phieu_giai_quyet" => phieu_giai_quyet(),
        "phieu_trinh" => phieu_trinh(),
        "so_den" => so_dang_ky("SỔ ĐĂNG KÝ VĂN BẢN ĐẾN", &[("Ngày đến", 1100, "ngay_den"), ("Số đến", 800, "so_den"), ("Tác giả", 1900, "tac_gia"), ("Số, ký hiệu văn bản", 1500, "so_ky_hieu"), ("Ngày tháng văn bản", 1100, "ngay_van_ban"), ("Tên loại và trích yếu nội dung văn bản", 3700, "trich_yeu"), ("Đơn vị hoặc người nhận", 2300, "noi_nhan"), ("Ngày chuyển", 1000, "ngay_chuyen"), ("Ký nhận", 800, "ky_nhan"), ("Ghi chú", 1300, "ghi_chu")]),
        "so_di" => so_dang_ky("SỔ ĐĂNG KÝ VĂN BẢN ĐI", &[("Số, ký hiệu văn bản", 1600, "so_ky_hieu"), ("Ngày tháng văn bản", 1100, "ngay_van_ban"), ("Tên loại và trích yếu nội dung văn bản", 3700, "trich_yeu"), ("Người ký", 1700, "nguoi_ky"), ("Nơi nhận văn bản", 2400, "noi_nhan"), ("Đơn vị, người nhận bản lưu", 1300, "ban_luu"), ("Số lượng bản", 800, "so_ban"), ("Ngày chuyển", 1000, "ngay_chuyen"), ("Ký nhận", 800, "ky_nhan"), ("Ghi chú", 1100, "ghi_chu")]),
        _ => so_dang_ky("SỔ ĐĂNG KÝ VĂN BẢN NỘI BỘ", &[("Số, ký hiệu văn bản", 1600, "so_ky_hieu"), ("Ngày tháng văn bản", 1100, "ngay_van_ban"), ("Tên loại và trích yếu nội dung văn bản", 3900, "trich_yeu"), ("Người ký", 1700, "nguoi_ky"), ("Nơi nhận văn bản", 2600, "noi_nhan"), ("Đơn vị, người nhận bản lưu", 1300, "ban_luu"), ("Ngày chuyển", 1000, "ngay_chuyen"), ("Ký nhận", 900, "ky_nhan"), ("Ghi chú", 1400, "ghi_chu")]),
    }
}
