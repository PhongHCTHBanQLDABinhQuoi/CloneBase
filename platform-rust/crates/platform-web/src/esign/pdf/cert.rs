//! Giấy chứng nhận đào tạo dạng PDF (A4 ngang), dùng chung bộ nhúng phông tiếng Việt của engine PDF.
use super::*;

pub struct Certificate {
    pub org_parent: String,
    pub org_name: String,
    pub title: String,
    pub subtitle: String,
    /// Nội dung đã thay biến, mỗi dòng cách nhau bằng `\n`.
    pub body: String,
    pub number: String,
    /// Ví dụ "Bình Quới, ngày 28 tháng 12 năm 2026".
    pub place_date: String,
    pub signer_title: String,
    pub signer_name: String,
}

pub fn build(c: &Certificate, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let (w, h) = (PH, PW); // A4 ngang
    let mut nd = NewDoc::start();
    let page = nd.add_page(w, h);
    let mut cv = Canvas::default();
    rect(&mut cv.ops, 24.0, 24.0, w - 48.0, h - 48.0, None, Some((INK, 2.0)));
    rect(&mut cv.ops, 30.0, 30.0, w - 60.0, h - 60.0, None, Some((LINE, 0.7)));

    // Một khối chữ canh giữa trong khoảng [x, x + width]; trả tung độ sau khối.
    let mut block = |cv: &mut Canvas, fonts: &mut Fonts, text: &str, weight: Weight, size: f64, color: [f64; 3], x: f64, width: f64, mut y: f64| {
        for line in wrap(fonts, weight, text, size, width) {
            let tw = width_of(fonts, weight, &line, size);
            draw_text(cv, fonts, weight, &line, x + (width - tw) / 2.0, y - size, size, color);
            y -= size * 1.45;
        }
        y
    };

    let (mx, mw) = (70.0, w - 140.0);
    let mut y = h - 50.0;
    y = block(&mut cv, fonts, &c.org_parent.to_uppercase(), Weight::Reg, 11.0, DARK, mx, mw, y);
    y = block(&mut cv, fonts, &c.org_name.to_uppercase(), Weight::Bold, 12.0, DARK, mx, mw, y);
    y = block(&mut cv, fonts, &c.title, Weight::Bold, 30.0, INK, mx, mw, y - 22.0);
    y = block(&mut cv, fonts, &c.subtitle, Weight::Ital, 13.0, GRAY, mx, mw, y);
    y -= 16.0;
    for para in c.body.lines() {
        y = block(&mut cv, fonts, para, Weight::Reg, 14.0, DARK, mx, mw, y);
    }
    // Khối ký ở nửa phải, không đè lên nội dung dài.
    let sign_y = (y - 14.0).min(170.0);
    let (sx, sw) = (w / 2.0 + 40.0, w / 2.0 - 100.0);
    let mut sy = block(&mut cv, fonts, &c.place_date, Weight::Ital, 11.5, DARK, sx, sw, sign_y);
    sy = block(&mut cv, fonts, &c.signer_title, Weight::Bold, 12.0, DARK, sx, sw, sy);
    block(&mut cv, fonts, &c.signer_name, Weight::Bold, 12.0, DARK, sx, sw, (sy - 52.0).max(62.0));
    block(&mut cv, fonts, &format!("Số: {}", c.number), Weight::Reg, 11.0, GRAY, 60.0, 220.0, 70.0);

    flush_page(&mut nd.doc, page, cv, fonts)?;
    nd.finish(&c.title)
}
