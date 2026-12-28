//! Phiếu lương một người dạng PDF (khổ A4), dựng từ đúng dữ liệu mà màn hình phiếu lương nhận.
//! Người gọi chịu trách nhiệm kiểm quyền; ở đây chỉ trình bày.

use super::*;

const M: f64 = 48.0;

fn line(nd: &mut NewDoc, page: &mut ObjectId, cv: &mut Canvas, fonts: &mut Fonts, y: &mut f64, w: Weight, s: &str, size: f64, color: [f64; 3], center: bool) -> Result<(), String> {
    let cw = PW - 2.0 * M;
    for ln in wrap(fonts, w, s, size, cw) {
        if *y - size * 1.45 < M {
            let done = std::mem::take(cv);
            flush_page(&mut nd.doc, *page, done, fonts)?;
            *page = nd.add_page(PW, PH);
            *y = PH - M;
        }
        *y -= size * 1.45;
        let x = if center { M + (cw - width_of(fonts, w, &ln, size)) / 2.0 } else { M };
        draw_text(cv, fonts, w, &ln, x, *y, size, color);
    }
    Ok(())
}

/// `slip`: `{period, person, groups:[{label, items:[{name,text}]}], net:{name,text,words}, org:{parent,name}}`.
/// Số tiền đã được định dạng sẵn thành chuỗi (`text`) ở phía gọi.
pub fn build_slip(slip: &Value, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let cw = PW - 2.0 * M;
    let mut nd = NewDoc::start();
    let mut page = nd.add_page(PW, PH);
    let mut cv = Canvas::default();
    let mut y = PH - M;
    macro_rules! text {
        ($w:expr, $s:expr, $size:expr, $c:expr, $center:expr) => {
            line(&mut nd, &mut page, &mut cv, fonts, &mut y, $w, $s, $size, $c, $center)?
        };
    }
    for k in ["parent", "name"] {
        let s = vs(&slip["org"], k);
        if !s.is_empty() {
            text!(Weight::Bold, s, 10.0, DARK, false);
        }
    }
    y -= 8.0;
    text!(Weight::Bold, "PHIẾU LƯƠNG", 15.0, INK, true);
    text!(Weight::Ital, vs(&slip["period"], "name"), 11.0, DARK, true);
    y -= 8.0;
    let p = &slip["person"];
    text!(Weight::Bold, vs(p, "full_name"), 12.0, DARK, false);
    let sub: Vec<&str> = [vs(p, "title"), vs(p, "department_name")].into_iter().filter(|s| !s.is_empty()).collect();
    if !sub.is_empty() {
        text!(Weight::Reg, &sub.join(" · "), 10.0, GRAY, false);
    }
    y -= 6.0;
    let cols: [(&str, f64); 2] = [("Khoản mục", cw * 0.66), ("Giá trị", cw * 0.34)];
    for g in slip["groups"].as_array().into_iter().flatten() {
        let rows: Vec<Vec<String>> = g["items"].as_array().into_iter().flatten().map(|i| vec![vs(i, "name").to_string(), vs(i, "text").to_string()]).collect();
        if rows.is_empty() {
            continue;
        }
        y -= 4.0;
        text!(Weight::Bold, vs(g, "label"), 10.5, DARK, false);
        y -= 4.0;
        draw_table(&mut nd, &mut page, &mut cv, fonts, &mut y, M, &cols, &rows, 9.5)?;
    }
    let net = &slip["net"];
    if net.is_object() {
        y -= 8.0;
        let label = if vs(net, "name").is_empty() { "Thực lĩnh" } else { vs(net, "name") };
        text!(Weight::Bold, &format!("{label}: {} đồng", vs(net, "text")), 12.5, INK, false);
        if !vs(net, "words").is_empty() {
            text!(Weight::Ital, &format!("Bằng chữ: {}", vs(net, "words")), 10.0, DARK, false);
        }
    }
    y -= 12.0;
    text!(Weight::Ital, "Thông tin tiền lương là thông tin riêng tư của từng người. Đề nghị không chuyển tiếp, sao chụp hoặc chia sẻ phiếu này.", 8.5, GRAY, false);
    flush_page(&mut nd.doc, page, cv, fonts)?;
    nd.doc.compress(); // phông nhúng nguyên tệp: không nén thì mỗi phiếu nặng vài MB
    nd.finish("Phieu luong")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn dung_duoc_phieu_nhieu_trang() {
        let items: Vec<Value> = (0..80).map(|i| json!({"name": format!("Khoản mục {i}"), "text": "1.000.000"})).collect();
        let slip = json!({"period": {"name": "Bảng lương thử"}, "person": {"full_name": "Người Mẫu"}, "org": {"name": "Đơn vị mẫu"},
            "groups": [{"label": "Thu nhập", "items": items}], "net": {"name": "Thực lĩnh", "text": "80.000.000", "words": "Tám mươi triệu đồng"}});
        let mut fonts = Fonts::resolve("");
        let pdf = build_slip(&slip, &mut fonts).expect("dựng được");
        assert!(pdf.starts_with(b"%PDF"));
        assert!(inspect(&pdf).expect("đọc lại được") >= 2);
    }
}
