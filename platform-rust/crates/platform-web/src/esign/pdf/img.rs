//! Nhúng ảnh PNG/JPEG vào PDF mà KHÔNG cần crate `image`.
//! - JPEG: nhúng nguyên byte với /Filter /DCTDecode.
//! - PNG: inflate IDAT bằng API công khai của lopdf (Stream::decompressed_content) +
//!   đảo filter bằng lopdf::filters::png::decode_frame → mẫu RGB thô + SMask alpha.

use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream};

pub struct Img {
    pub width: u32,
    pub height: u32,
    pub rgb: Vec<u8>,          // mẫu màu (DeviceRGB hoặc DeviceGray)
    pub gray: bool,
    pub alpha: Option<Vec<u8>>, // SMask 8bpc nếu có
    pub jpeg: Option<Vec<u8>>,  // nếu Some → nhúng DCTDecode nguyên byte
    pub jpeg_comp: u8,          // số thành phần màu JPEG (1,3,4)
}

pub fn detect(b: &[u8]) -> Option<&'static str> {
    if b.len() > 8 && b[0] == 0x89 && &b[1..4] == b"PNG" { Some("png") }
    else if b.len() > 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF { Some("jpg") }
    else { None }
}

fn be32(b: &[u8], o: usize) -> u32 {
    ((b[o] as u32) << 24) | ((b[o + 1] as u32) << 16) | ((b[o + 2] as u32) << 8) | b[o + 3] as u32
}

pub fn decode(bytes: &[u8]) -> Result<Img, String> {
    match detect(bytes) {
        Some("jpg") => decode_jpeg(bytes),
        Some("png") => decode_png(bytes),
        _ => Err("Ảnh phải là PNG hoặc JPG".into()),
    }
}

fn decode_jpeg(b: &[u8]) -> Result<Img, String> {
    // Quét marker SOF để lấy w/h/components.
    let mut i = 2;
    while i + 9 < b.len() {
        if b[i] != 0xFF { i += 1; continue; }
        let marker = b[i + 1];
        if marker == 0xD8 || marker == 0xD9 { i += 2; continue; }
        let len = ((b[i + 2] as usize) << 8) | b[i + 3] as usize;
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF15 (trừ DHT=C4, DNL=C8, DAC=CC)
        if (0xC0..=0xCF).contains(&marker) && marker != 0xC4 && marker != 0xC8 && marker != 0xCC {
            let h = ((b[i + 5] as u32) << 8) | b[i + 6] as u32;
            let w = ((b[i + 7] as u32) << 8) | b[i + 8] as u32;
            let comp = b[i + 9];
            return Ok(Img { width: w, height: h, rgb: Vec::new(), gray: comp == 1, alpha: None, jpeg: Some(b.to_vec()), jpeg_comp: comp });
        }
        i += 2 + len;
    }
    Err("JPEG không đọc được kích thước (thiếu SOF)".into())
}

fn decode_png(b: &[u8]) -> Result<Img, String> {
    if b.len() < 8 { return Err("PNG hỏng".into()); }
    let mut pos = 8;
    let (mut w, mut h, mut bitdepth, mut colortype, mut interlace) = (0u32, 0u32, 0u8, 0u8, 0u8);
    let mut idat: Vec<u8> = Vec::new();
    let mut palette: Vec<u8> = Vec::new();
    let mut trns: Vec<u8> = Vec::new();
    let mut seen_ihdr = false;
    while pos + 8 <= b.len() {
        let len = be32(b, pos) as usize;
        let typ = &b[pos + 4..pos + 8];
        let data_o = pos + 8;
        if data_o + len + 4 > b.len() { break; }
        let data = &b[data_o..data_o + len];
        match typ {
            b"IHDR" => {
                w = be32(data, 0); h = be32(data, 4);
                bitdepth = data[8]; colortype = data[9]; interlace = data[12];
                seen_ihdr = true;
            }
            b"PLTE" => palette = data.to_vec(),
            b"tRNS" => trns = data.to_vec(),
            b"IDAT" => idat.extend_from_slice(data),
            b"IEND" => break,
            _ => {}
        }
        pos = data_o + len + 4;
    }
    if !seen_ihdr { return Err("PNG thiếu IHDR".into()); }
    if interlace != 0 { return Err("PNG interlaced (Adam7) chưa hỗ trợ".into()); }
    if bitdepth != 8 { return Err(format!("PNG bitdepth {} chưa hỗ trợ (chỉ 8-bit)", bitdepth)); }

    // inflate IDAT qua API công khai của lopdf
    let tmp = Stream::new(dictionary! { "Filter" => "FlateDecode" }, idat);
    let raw = tmp.decompressed_content().map_err(|e| format!("inflate IDAT lỗi: {e}"))?;

    let channels: usize = match colortype { 0 => 1, 2 => 3, 3 => 1, 4 => 2, 6 => 4, _ => return Err(format!("PNG colortype {} chưa hỗ trợ", colortype)) };
    let bpp = channels; // 8-bit
    let samples = lopdf::filters::png::decode_frame(&raw, bpp, w as usize)
        .map_err(|e| format!("đảo filter PNG lỗi: {e}"))?;
    let n = (w as usize) * (h as usize);

    let (rgb, gray, alpha): (Vec<u8>, bool, Option<Vec<u8>>) = match colortype {
        0 => (samples, true, None), // gray
        2 => (samples, false, None), // rgb
        4 => { // gray + alpha
            let mut g = Vec::with_capacity(n); let mut a = Vec::with_capacity(n);
            for i in 0..n { g.push(samples[i * 2]); a.push(samples[i * 2 + 1]); }
            (g, true, Some(a))
        }
        6 => { // rgba
            let mut c = Vec::with_capacity(n * 3); let mut a = Vec::with_capacity(n);
            for i in 0..n { c.extend_from_slice(&samples[i * 4..i * 4 + 3]); a.push(samples[i * 4 + 3]); }
            (c, false, Some(a))
        }
        3 => { // palette → RGB; tRNS → alpha
            let mut c = Vec::with_capacity(n * 3);
            let mut a = Vec::with_capacity(n);
            let mut any_alpha = false;
            for i in 0..n {
                let idx = samples[i] as usize;
                let po = idx * 3;
                if po + 3 <= palette.len() { c.extend_from_slice(&palette[po..po + 3]); } else { c.extend_from_slice(&[0, 0, 0]); }
                let al = if idx < trns.len() { any_alpha = true; trns[idx] } else { 255 };
                a.push(al);
            }
            (c, false, if any_alpha { Some(a) } else { None })
        }
        _ => unreachable!(),
    };
    Ok(Img { width: w, height: h, rgb, gray, alpha, jpeg: None, jpeg_comp: 0 })
}

/// Thêm ảnh vào tài liệu, trả về ObjectId của image XObject (để add_xobject vào trang).
pub fn add_image(doc: &mut Document, img: &Img) -> Result<ObjectId, String> {
    if let Some(jpeg) = &img.jpeg {
        let cs = match img.jpeg_comp { 1 => "DeviceGray", 4 => "DeviceCMYK", _ => "DeviceRGB" };
        let mut dict = dictionary! {
            "Type" => "XObject", "Subtype" => "Image",
            "Width" => img.width as i64, "Height" => img.height as i64,
            "ColorSpace" => cs, "BitsPerComponent" => 8i64,
            "Filter" => "DCTDecode",
        };
        dict.set("Length", jpeg.len() as i64);
        let mut st = Stream::new(dict, jpeg.clone());
        st.allows_compression = false;
        return Ok(doc.add_object(Object::Stream(st)));
    }
    // SMask trước (nếu có alpha)
    let smask_id = if let Some(a) = &img.alpha {
        let mut sd = dictionary! {
            "Type" => "XObject", "Subtype" => "Image",
            "Width" => img.width as i64, "Height" => img.height as i64,
            "ColorSpace" => "DeviceGray", "BitsPerComponent" => 8i64,
        };
        let mut s = Stream::new(Dictionary::new(), a.clone());
        s.compress().ok();
        if s.is_compressed() { sd.set("Filter", "FlateDecode"); }
        sd.set("Length", s.content.len() as i64);
        let st = Stream::new(sd, s.content);
        Some(doc.add_object(Object::Stream(st)))
    } else { None };

    let cs = if img.gray { "DeviceGray" } else { "DeviceRGB" };
    let mut dict = dictionary! {
        "Type" => "XObject", "Subtype" => "Image",
        "Width" => img.width as i64, "Height" => img.height as i64,
        "ColorSpace" => cs, "BitsPerComponent" => 8i64,
    };
    let mut s = Stream::new(Dictionary::new(), img.rgb.clone());
    s.compress().ok();
    if s.is_compressed() { dict.set("Filter", "FlateDecode"); }
    dict.set("Length", s.content.len() as i64);
    if let Some(sid) = smask_id { dict.set("SMask", Object::Reference(sid)); }
    let st = Stream::new(dict, s.content);
    Ok(doc.add_object(Object::Stream(st)))
}
