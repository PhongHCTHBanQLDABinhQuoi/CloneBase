//! Engine PDF dùng chung cho esign/docs/workflow (port `server/modules/esign/pdf.js`
//! + `docs/watermark.js`), chạy trên `lopdf` 0.36 — KHÔNG crate ngoài.
//!
//! Vì base-14 của PDF không có tiếng Việt, ta NHÚNG font TrueType Unicode đầy đủ:
//! Type0 / CIDFontType2, Encoding Identity-H, CIDToGIDMap Identity, kèm ToUnicode CMap
//! (để trích xuất/đọc lại đúng chữ) và mảng W (bề rộng từng glyph). Parser TTF tối thiểu
//! (bảng head/hhea/hmtx/maxp/cmap f4+f12) nằm ở `ttf`. Ảnh: JPEG nhúng DCTDecode nguyên
//! byte; PNG giải nén bằng API công khai của lopdf (`Stream::decompressed_content`) +
//! `lopdf::filters::png::decode_frame`, dựng XObject FlateDecode + SMask alpha.
#![allow(clippy::too_many_arguments)]

use lopdf::content::{Content, Operation};
use lopdf::{dictionary, Dictionary, Document, Object, ObjectId, Stream, StringFormat};

pub mod ttf;
pub mod img;
pub mod cert; // chứng nhận đào tạo (phân hệ Đào tạo)
pub mod slip;

const PW: f64 = 595.28; // A4 dọc (pt)
const PH: f64 = 841.89;

// ─────────────────────────────────── Màu (giống pdf.js) ───────────────────────────────────
pub const INK: [f64; 3] = [0.05, 0.18, 0.55]; // xanh đậm
pub const DARK: [f64; 3] = [0.1, 0.12, 0.16];
pub const GRAY: [f64; 3] = [0.4, 0.43, 0.48];
pub const LINE: [f64; 3] = [0.72, 0.75, 0.8];
pub const FILL_HDR: [f64; 3] = [0.93, 0.95, 0.98];
pub const RED: [f64; 3] = [0.6, 0.1, 0.1];

// ───────────────────────────────── Chuẩn hóa chuỗi ─────────────────────────────────
/// NFC + gộp khoảng trắng điều khiển (cho chế độ Unicode).
pub fn nfc(s: &str) -> String {
    // lopdf không có NFC; font times.ttf có đủ glyph precomposed tiếng Việt nên ta chỉ
    // thay ký tự xuống dòng/tab bằng dấu cách. (Chuỗi từ CSDL đã ở NFC.)
    s.chars().map(|c| if c == '\r' || c == '\n' || c == '\t' { ' ' } else { c }).collect()
}
/// Bỏ dấu + về ASCII an toàn (cho chế độ không có font Unicode) — khớp toAscii() của JS.
pub fn to_ascii(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        let r = match c {
            'đ' => "d", 'Đ' => "D",
            '–' | '—' => "-",
            '“' | '”' => "\"", '‘' | '’' => "'",
            _ => { out.push_str(&strip_one(c)); continue; }
        };
        out.push_str(r);
    }
    out
}
fn strip_one(c: char) -> String {
    // Bỏ dấu phụ Việt bằng bảng tra gọn (precomposed Latin + tổ hợp Việt mở rộng).
    const MAP: &[(&str, char)] = &[
        ("aàáảãạăằắẳẵặâầấẩẫậ", 'a'), ("AÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬ", 'A'),
        ("eèéẻẽẹêềếểễệ", 'e'), ("EÈÉẺẼẸÊỀẾỂỄỆ", 'E'),
        ("iìíỉĩị", 'i'), ("IÌÍỈĨỊ", 'I'),
        ("oòóỏõọôồốổỗộơờớởỡợ", 'o'), ("OÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢ", 'O'),
        ("uùúủũụưừứửữự", 'u'), ("UÙÚỦŨỤƯỪỨỬỮỰ", 'U'),
        ("yỳýỷỹỵ", 'y'), ("YỲÝỶỸỴ", 'Y'),
    ];
    for (set, base) in MAP {
        if set.contains(c) { return base.to_string(); }
    }
    if c.is_ascii() { c.to_string() } else if (c as u32) < 0x100 { c.to_string() } else { "?".to_string() }
}

// ─────────────────────────────────── Font (một face TTF) ───────────────────────────────────
pub struct Face {
    f: ttf::Font,
    used: std::collections::BTreeMap<u16, char>,
}
impl Face {
    pub fn load(bytes: Vec<u8>) -> Result<Face, String> {
        Ok(Face { f: ttf::Font::parse(bytes)?, used: Default::default() })
    }
    /// Shape chuỗi (đã nfc) → bytes 2/glyph big-endian cho hex-string Tj (Identity-H).
    fn shape(&mut self, s: &str) -> Vec<u8> {
        let mut out = Vec::with_capacity(s.chars().count() * 2);
        for c in s.chars() {
            let g = self.f.gid_of(c);
            self.used.entry(g).or_insert(c);
            out.push((g >> 8) as u8);
            out.push((g & 0xFF) as u8);
        }
        out
    }
    /// Bề rộng chuỗi (pt) ở cỡ `size`.
    pub fn width(&self, s: &str, size: f64) -> f64 {
        s.chars().map(|c| self.f.width1000(self.f.gid_of(c)) as f64 / 1000.0 * size).sum()
    }
    fn s1000(&self, v: i16) -> i64 { (v as i64 * 1000) / self.f.units_per_em.max(1) as i64 }

    fn embed(&self, doc: &mut Document) -> ObjectId {
        let len1 = self.f.data.len() as i64;
        let mut ff = Stream::new(Dictionary::new(), self.f.data.clone());
        ff.compress().ok();
        let mut fdict = ff.dict.clone();
        if ff.is_compressed() { fdict.set("Filter", "FlateDecode"); }
        fdict.set("Length1", len1);
        fdict.set("Length", ff.content.len() as i64);
        let ff_id = doc.add_object(Object::Stream(Stream::new(fdict, ff.content)));

        let fd = dictionary! {
            "Type" => "FontDescriptor", "FontName" => Object::Name(b"CloneFont".to_vec()),
            "Flags" => 32i64,
            "FontBBox" => Object::Array(vec![self.s1000(self.f.bbox[0]).into(), self.s1000(self.f.bbox[1]).into(), self.s1000(self.f.bbox[2]).into(), self.s1000(self.f.bbox[3]).into()]),
            "ItalicAngle" => Object::Real(self.f.italic_angle as f32),
            "Ascent" => self.s1000(self.f.ascent), "Descent" => self.s1000(self.f.descent),
            "CapHeight" => self.s1000(self.f.cap_height), "StemV" => 80i64,
            "FontFile2" => Object::Reference(ff_id),
        };
        let fd_id = doc.add_object(fd);

        let mut warr: Vec<Object> = Vec::new();
        for &g in self.used.keys() {
            if g == 0 { continue; }
            warr.push((g as i64).into());
            warr.push(Object::Array(vec![(self.f.width1000(g) as i64).into()]));
        }
        let cid = dictionary! {
            "Type" => "Font", "Subtype" => "CIDFontType2", "BaseFont" => Object::Name(b"CloneFont".to_vec()),
            "CIDSystemInfo" => dictionary! { "Registry" => Object::string_literal("Adobe"), "Ordering" => Object::string_literal("Identity"), "Supplement" => 0i64 },
            "FontDescriptor" => Object::Reference(fd_id), "CIDToGIDMap" => Object::Name(b"Identity".to_vec()),
            "DW" => 1000i64, "W" => Object::Array(warr),
        };
        let cid_id = doc.add_object(cid);

        let mut bf = String::new();
        let mut n = 0;
        for (&g, &ch) in &self.used {
            if g == 0 { continue; }
            let mut b = [0u16; 2];
            let enc = ch.encode_utf16(&mut b);
            let hex: String = enc.iter().map(|u| format!("{:04X}", u)).collect();
            bf.push_str(&format!("<{:04X}> <{}>\n", g, hex));
            n += 1;
        }
        let cmap = format!("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n{n} beginbfchar\n{bf}endbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend");
        let mut tu = Stream::new(Dictionary::new(), cmap.into_bytes());
        tu.compress().ok();
        let mut tud = tu.dict.clone();
        if tu.is_compressed() { tud.set("Filter", "FlateDecode"); }
        tud.set("Length", tu.content.len() as i64);
        let tu_id = doc.add_object(Object::Stream(Stream::new(tud, tu.content)));

        doc.add_object(dictionary! {
            "Type" => "Font", "Subtype" => "Type0", "BaseFont" => Object::Name(b"CloneFont".to_vec()),
            "Encoding" => Object::Name(b"Identity-H".to_vec()),
            "DescendantFonts" => Object::Array(vec![Object::Reference(cid_id)]),
            "ToUnicode" => Object::Reference(tu_id),
        })
    }
}

/// Bộ font phục vụ render: thường/đậm/nghiêng. Nếu không có font Unicode → `unicode=false`
/// và chuỗi sẽ in KHÔNG DẤU bằng base-14 Times-Roman.
pub struct Fonts {
    pub regular: Option<Face>,
    pub bold: Option<Face>,
    pub italic: Option<Face>,
    pub unicode: bool,
    pub warning: Option<String>,
}
impl Fonts {
    /// Giải font từ đường dẫn (regular bắt buộc). Đậm = thêm "bd", nghiêng = thêm "i".
    pub fn resolve(regular_path: &str) -> Fonts {
        let p = regular_path.trim();
        let def = "C:\\Windows\\Fonts\\times.ttf";
        let path = if p.is_empty() { def } else { p };
        match std::fs::read(path).ok().and_then(|b| Face::load(b).ok()) {
            Some(reg) => {
                let dir = std::path::Path::new(path);
                let stem = dir.file_stem().and_then(|s| s.to_str()).unwrap_or("times");
                let parent = dir.parent().map(|x| x.to_path_buf()).unwrap_or_default();
                let load = |suffix: &str| -> Option<Face> {
                    let fp = parent.join(format!("{stem}{suffix}.ttf"));
                    std::fs::read(&fp).ok().and_then(|b| Face::load(b).ok())
                };
                let bold = load("bd");
                let italic = load("i");
                Fonts { regular: Some(reg), bold, italic, unicode: true, warning: None }
            }
            None => Fonts { regular: None, bold: None, italic: None, unicode: false,
                warning: Some(format!("Không tìm thấy phông tiếng Việt tại \"{path}\" — chữ trên PDF sẽ in KHÔNG DẤU. Quản trị hệ thống cần cấu hình đường dẫn phông (esign.font_path).")) },
        }
    }
}

// ───────────────────────────── Builder nội dung một trang ─────────────────────────────
/// Gom các operation vẽ cho một trang, biết face/ảnh/gstate nào đã dùng.
#[derive(Default)]
struct Canvas {
    ops: Vec<Operation>,
    use_reg: bool,
    use_bold: bool,
    use_ital: bool,
    gstates: Vec<(String, f64)>, // (tên, alpha)
    images: Vec<(String, ObjectId)>,
}
impl Canvas {
    fn face_name(&mut self, which: Weight) -> &'static str {
        match which { Weight::Reg => { self.use_reg = true; "F0" } Weight::Bold => { self.use_bold = true; "F1" } Weight::Ital => { self.use_ital = true; "F2" } }
    }
    fn gs(&mut self, alpha: f64) -> String {
        let name = format!("GS{}", (alpha * 100.0).round() as i64);
        if !self.gstates.iter().any(|(n, _)| n == &name) { self.gstates.push((name.clone(), alpha)); }
        name
    }
}
#[derive(Clone, Copy)]
enum Weight { Reg, Bold, Ital }

fn hexs(b: Vec<u8>) -> Object { Object::String(b, StringFormat::Hexadecimal) }
fn r(x: f64) -> Object { Object::Real(x as f32) }
fn col(ops: &mut Vec<Operation>, c: [f64; 3]) { ops.push(Operation::new("rg", vec![r(c[0]), r(c[1]), r(c[2])])); }

/// Vẽ một dòng chữ ngang tại (x, baseline) — gốc trái.
fn draw_text(cv: &mut Canvas, fonts: &mut Fonts, w: Weight, s: &str, x: f64, baseline: f64, size: f64, c: [f64; 3]) {
    let name = cv.face_name(w);
    let bytes = shape_with(fonts, w, s);
    cv.ops.push(Operation::new("BT", vec![]));
    col(&mut cv.ops, c);
    cv.ops.push(Operation::new("Tf", vec![Object::Name(name.as_bytes().to_vec()), r(size)]));
    cv.ops.push(Operation::new("Td", vec![r(x), r(baseline)]));
    cv.ops.push(Operation::new("Tj", vec![hexs(bytes)]));
    cv.ops.push(Operation::new("ET", vec![]));
}
/// Vẽ chữ có ma trận xoay (a b c d) tại gốc (x,y), có thể mờ.
fn draw_text_rot(cv: &mut Canvas, fonts: &mut Fonts, w: Weight, s: &str, m: [f64; 4], x: f64, y: f64, size: f64, c: [f64; 3], alpha: Option<f64>) {
    let name = cv.face_name(w);
    let bytes = shape_with(fonts, w, s);
    let gs = alpha.map(|a| cv.gs(a));
    cv.ops.push(Operation::new("q", vec![]));
    if let Some(g) = &gs { cv.ops.push(Operation::new("gs", vec![Object::Name(g.as_bytes().to_vec())])); }
    cv.ops.push(Operation::new("BT", vec![]));
    col(&mut cv.ops, c);
    cv.ops.push(Operation::new("Tf", vec![Object::Name(name.as_bytes().to_vec()), r(size)]));
    cv.ops.push(Operation::new("Tm", vec![r(m[0]), r(m[1]), r(m[2]), r(m[3]), r(x), r(y)]));
    cv.ops.push(Operation::new("Tj", vec![hexs(bytes)]));
    cv.ops.push(Operation::new("ET", vec![]));
    cv.ops.push(Operation::new("Q", vec![]));
}
fn shape_with(fonts: &mut Fonts, w: Weight, s: &str) -> Vec<u8> {
    let s = nfc(s);
    let face = match w { Weight::Bold => fonts.bold.as_mut().or(fonts.regular.as_mut()), Weight::Ital => fonts.italic.as_mut().or(fonts.regular.as_mut()), Weight::Reg => fonts.regular.as_mut() };
    match face { Some(f) => f.shape(&s), None => Vec::new() }
}
fn width_of(fonts: &Fonts, w: Weight, s: &str, size: f64) -> f64 {
    let s = nfc(s);
    let face = match w { Weight::Bold => fonts.bold.as_ref().or(fonts.regular.as_ref()), Weight::Ital => fonts.italic.as_ref().or(fonts.regular.as_ref()), Weight::Reg => fonts.regular.as_ref() };
    match face { Some(f) => f.width(&s, size), None => s.chars().count() as f64 * size * 0.5 }
}

/// Rectangle (viền và/hoặc nền).
fn rect(ops: &mut Vec<Operation>, x: f64, y: f64, w: f64, h: f64, fill: Option<[f64; 3]>, border: Option<([f64; 3], f64)>) {
    ops.push(Operation::new("q", vec![]));
    if let Some(f) = fill { ops.push(Operation::new("rg", vec![r(f[0]), r(f[1]), r(f[2])])); }
    if let Some((b, lw)) = border {
        ops.push(Operation::new("RG", vec![r(b[0]), r(b[1]), r(b[2])]));
        ops.push(Operation::new("w", vec![r(lw)]));
    }
    ops.push(Operation::new("re", vec![r(x), r(y), r(w), r(h)]));
    match (fill.is_some(), border.is_some()) {
        (true, true) => ops.push(Operation::new("B", vec![])),
        (true, false) => ops.push(Operation::new("f", vec![])),
        (false, true) => ops.push(Operation::new("S", vec![])),
        _ => ops.push(Operation::new("n", vec![])),
    }
    ops.push(Operation::new("Q", vec![]));
}

/// Ngắt dòng theo bề rộng (port wrapText): tách theo '\n', theo từ, từ dài thì cắt ký tự.
fn wrap(fonts: &Fonts, w: Weight, text: &str, size: f64, maxw: f64) -> Vec<String> {
    let mut out = Vec::new();
    for para in text.split('\n') {
        let words: Vec<&str> = para.split_whitespace().collect();
        let mut line = String::new();
        for &word in &words {
            let mut wd = word.to_string();
            let cand = if line.is_empty() { wd.clone() } else { format!("{line} {wd}") };
            if width_of(fonts, w, &cand, size) <= maxw { line = cand; continue; }
            if !line.is_empty() { out.push(std::mem::take(&mut line)); }
            while width_of(fonts, w, &wd, size) > maxw && wd.chars().count() > 1 {
                let mut n = wd.chars().count() - 1;
                while n > 1 && width_of(fonts, w, &wd.chars().take(n).collect::<String>(), size) > maxw { n -= 1; }
                let head: String = wd.chars().take(n).collect();
                out.push(head);
                wd = wd.chars().skip(n).collect();
            }
            line = wd;
        }
        out.push(line);
    }
    out
}

// ───────────────────────────── Ghép resources + lưu ─────────────────────────────
fn add_font_res(doc: &mut Document, page_id: ObjectId, name: &str, font_id: ObjectId) {
    // Resources có thể là inline hoặc Reference, Font có thể là Reference → xử lý đủ.
    let res_obj = match doc.get_or_create_resources(page_id) { Ok(o) => o, Err(_) => return };
    let res_id = match res_obj { Object::Reference(id) => Some(*id), _ => None };
    if let Some(rid) = res_id {
        set_font_in_dict_obj(doc, rid, name, font_id);
    } else if let Ok(d) = res_obj.as_dict_mut() {
        if !d.has(b"Font") { d.set("Font", Dictionary::new()); }
        if let Ok(Object::Reference(fid)) = d.get(b"Font") { let fid = *fid; set_font_ref(doc, fid, name, font_id); }
        else if let Ok(fd) = d.get_mut(b"Font").and_then(Object::as_dict_mut) { fd.set(name, Object::Reference(font_id)); }
    }
}
fn set_font_in_dict_obj(doc: &mut Document, res_id: ObjectId, name: &str, font_id: ObjectId) {
    if let Ok(d) = doc.get_object_mut(res_id).and_then(Object::as_dict_mut) {
        if !d.has(b"Font") { d.set("Font", Dictionary::new()); }
        if let Ok(Object::Reference(fid)) = d.get(b"Font") { let fid = *fid; set_font_ref(doc, fid, name, font_id); }
        else if let Ok(fd) = d.get_mut(b"Font").and_then(Object::as_dict_mut) { fd.set(name, Object::Reference(font_id)); }
    }
}
fn set_font_ref(doc: &mut Document, dict_id: ObjectId, name: &str, font_id: ObjectId) {
    if let Ok(d) = doc.get_object_mut(dict_id).and_then(Object::as_dict_mut) { d.set(name, Object::Reference(font_id)); }
}

/// Nhúng các face đã dùng, thêm vào resources của trang + ExtGState + XObject, rồi đẩy content.
fn flush_page(doc: &mut Document, page_id: ObjectId, cv: Canvas, fonts: &mut Fonts) -> Result<(), String> {
    // Font ids tạo một lần cho mỗi face — nhưng flush theo trang, nên nhúng tại đây.
    if cv.use_reg { if let Some(f) = &fonts.regular { let id = f.embed(doc); add_font_res(doc, page_id, "F0", id); } }
    if cv.use_bold { if let Some(f) = fonts.bold.as_ref().or(fonts.regular.as_ref()) { let id = f.embed(doc); add_font_res(doc, page_id, "F1", id); } }
    if cv.use_ital { if let Some(f) = fonts.italic.as_ref().or(fonts.regular.as_ref()) { let id = f.embed(doc); add_font_res(doc, page_id, "F2", id); } }
    for (name, alpha) in &cv.gstates {
        let gs = doc.add_object(dictionary! { "Type" => "ExtGState", "ca" => r(*alpha), "CA" => r(*alpha) });
        doc.add_graphics_state(page_id, name.as_str(), gs).map_err(|e| e.to_string())?;
    }
    for (name, id) in &cv.images {
        doc.add_xobject(page_id, name.as_str(), *id).map_err(|e| e.to_string())?;
    }
    doc.add_to_page_content(page_id, Content { operations: cv.ops }).map_err(|e| e.to_string())?;
    Ok(())
}

fn save_bytes(doc: &mut Document) -> Result<Vec<u8>, String> {
    let mut buf: Vec<u8> = Vec::new();
    doc.save_to(&mut buf).map_err(|e| format!("lưu PDF lỗi: {e}"))?;
    Ok(buf)
}

// ───────────────────────────── Tạo document mới ─────────────────────────────
struct NewDoc { doc: Document, pages_id: ObjectId, kids: Vec<Object>, }
impl NewDoc {
    fn start() -> NewDoc {
        let mut doc = Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        NewDoc { doc, pages_id, kids: Vec::new() }
    }
    fn add_page(&mut self, w: f64, h: f64) -> ObjectId {
        let page_id = self.doc.add_object(dictionary! {
            "Type" => "Page", "Parent" => self.pages_id,
            "MediaBox" => Object::Array(vec![0.into(), 0.into(), r(w), r(h)]),
            "Resources" => Dictionary::new(),
        });
        self.kids.push(Object::Reference(page_id));
        page_id
    }
    fn finish(self, title: &str) -> Result<Vec<u8>, String> {
        self.finish_as(title, "He thong Quan tri - Dieu hanh (CloneBase)")
    }
    fn finish_as(mut self, title: &str, producer: &str) -> Result<Vec<u8>, String> {
        let count = self.kids.len() as i64;
        let pages = dictionary! { "Type" => "Pages", "Kids" => Object::Array(self.kids), "Count" => count };
        self.doc.objects.insert(self.pages_id, Object::Dictionary(pages));
        let info_id = self.doc.add_object(dictionary! {
            "Title" => Object::String(title.as_bytes().to_vec(), StringFormat::Literal),
            "Producer" => Object::string_literal(producer),
        });
        let catalog_id = self.doc.add_object(dictionary! { "Type" => "Catalog", "Pages" => self.pages_id });
        self.doc.trailer.set("Root", catalog_id);
        self.doc.trailer.set("Info", info_id);
        save_bytes(&mut self.doc)
    }
}

// ═══════════════════════════════ KIỂM TRA / ĐỌC PDF ═══════════════════════════════
/// Số trang + chặn tệp mã hóa (port inspectPdf). Trả số trang hoặc lỗi tiếng Việt.
pub fn inspect(bytes: &[u8]) -> Result<usize, String> {
    if !bytes.get(..5).map(|h| h.starts_with(b"%PDF-")).unwrap_or(false) {
        // một số tệp có BOM/khoảng trắng đầu — tìm trong 1KB đầu
        let head = &bytes[..bytes.len().min(1024)];
        if !head.windows(5).any(|w| w == b"%PDF-") { return Err("Tệp không phải định dạng PDF".into()); }
    }
    let doc = Document::load_mem(bytes).map_err(|e| {
        if format!("{e}").to_lowercase().contains("encrypt") { "Tệp PDF đã được mã hóa/đặt mật khẩu — không thể ký. Hãy gỡ mật khẩu rồi tải lại.".to_string() }
        else { "Không đọc được tệp PDF (tệp hỏng hoặc không đúng chuẩn)".to_string() }
    })?;
    if doc.trailer.get(b"Encrypt").is_ok() {
        return Err("Tệp PDF đã được mã hóa/đặt mật khẩu — không thể ký. Hãy gỡ mật khẩu rồi tải lại.".into());
    }
    let n = doc.get_pages().len();
    if n == 0 { return Err("Tệp PDF không có trang nào".into()); }
    Ok(n)
}

// ───────────────────────────── Hình học trang (CropBox + Rotate) ─────────────────────────────
struct Geom { cx: f64, cy: f64, w: f64, h: f64, rot: i64 }
fn box_of(doc: &Document, page_id: ObjectId, key: &[u8]) -> Option<[f64; 4]> {
    // tra trên trang rồi ngược lên Parent
    let mut cur = page_id;
    for _ in 0..16 {
        let d = doc.get_object(cur).ok().and_then(|o| o.as_dict().ok())?;
        if let Ok(Object::Array(a)) = d.get(key) {
            if a.len() == 4 {
                let f = |o: &Object| o.as_float().map(|x| x as f64).ok();
                return Some([f(&a[0])?, f(&a[1])?, f(&a[2])?, f(&a[3])?]);
            }
        }
        match d.get(b"Parent").and_then(Object::as_reference) { Ok(p) => cur = p, Err(_) => break }
    }
    None
}
fn rotate_of(doc: &Document, page_id: ObjectId) -> i64 {
    let mut cur = page_id;
    for _ in 0..16 {
        let Some(d) = doc.get_object(cur).ok().and_then(|o| o.as_dict().ok()) else { break };
        if let Ok(v) = d.get(b"Rotate").and_then(Object::as_i64) { return ((v % 360) + 360) % 360; }
        match d.get(b"Parent").and_then(Object::as_reference) { Ok(p) => cur = p, Err(_) => break }
    }
    0
}
fn geom(doc: &Document, page_id: ObjectId) -> Geom {
    let b = box_of(doc, page_id, b"CropBox").or_else(|| box_of(doc, page_id, b"MediaBox")).unwrap_or([0.0, 0.0, PW, PH]);
    let (cx, cy, w, h) = (b[0], b[1], b[2] - b[0], b[3] - b[1]);
    Geom { cx, cy, w, h, rot: rotate_of(doc, page_id) }
}
impl Geom {
    /// W,H theo trang HIỂN THỊ (đổi chiều nếu xoay 90/270).
    fn disp(&self) -> (f64, f64) { if self.rot % 180 != 0 { (self.h, self.w) } else { (self.w, self.h) } }
    /// (u,v) pt theo trang hiển thị (gốc trên-trái, v xuống) → (x,y) không gian người dùng.
    fn map(&self, u: f64, v: f64) -> (f64, f64) {
        match self.rot {
            90 => (self.cx + v, self.cy + u),
            180 => (self.cx + self.w - u, self.cy + v),
            270 => (self.cx + self.w - v, self.cy + self.h - u),
            _ => (self.cx + u, self.cy + self.h - v),
        }
    }
    /// Ma trận xoay text cho /Rotate.
    fn mat(&self) -> [f64; 4] {
        match self.rot { 90 => [0.0, 1.0, -1.0, 0.0], 180 => [-1.0, 0.0, 0.0, -1.0], 270 => [0.0, -1.0, 1.0, 0.0], _ => [1.0, 0.0, 0.0, 1.0] }
    }
}

// ═══════════════════════════════ 1) BIÊN BẢN KÝ (buildRecord) ═══════════════════════════════
use serde_json::Value;
fn vs<'a>(v: &'a Value, k: &str) -> &'a str { v.get(k).and_then(Value::as_str).unwrap_or("") }

/// Dựng biên bản ký PDF (port buildRecord). `info` là JSON giống `ext::record` trả về.
pub fn build_record(info: &Value, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let m = 42.0;
    let cw = PW - 2.0 * m;
    let mut nd = NewDoc::start();
    let mut page = nd.add_page(PW, PH);
    let mut cv = Canvas::default();
    let mut y = PH - m;

    // Bộ đệm theo trang: khi hết chỗ, flush trang hiện tại và mở trang mới.
    macro_rules! ensure {
        ($h:expr) => {{
            if y - $h < m + 16.0 {
                let done = std::mem::take(&mut cv);
                flush_page(&mut nd.doc, page, done, fonts)?;
                page = nd.add_page(PW, PH);
                y = PH - m;
            }
        }};
    }

    // text block (gói wrap)
    macro_rules! text {
        ($s:expr, $size:expr, $w:expr, $color:expr, $center:expr, $x:expr, $maxw:expr, $gap:expr) => {{
            for ln in wrap(fonts, $w, $s, $size, $maxw) {
                ensure!($size * $gap);
                let tw = width_of(fonts, $w, &ln, $size);
                let x = if $center { $x + ($maxw - tw) / 2.0 } else { $x };
                draw_text(&mut cv, fonts, $w, &ln, x, y - $size, $size, $color);
                y -= $size * $gap;
            }
        }};
    }

    text!(&vs(info, "orgParent").to_uppercase(), 9.5, Weight::Reg, GRAY, false, m, cw, 1.3);
    text!(&vs(info, "orgName").to_uppercase(), 10.0, Weight::Bold, DARK, false, m, cw, 1.3);
    y -= 8.0;
    text!("BIÊN BẢN KÝ ĐIỆN TỬ NỘI BỘ", 15.0, Weight::Bold, DARK, true, m, cw, 1.3);
    text!(&format!("Mã hồ sơ: {}. Trạng thái: {}", vs(info, "code"), vs(info, "status")), 10.0, Weight::Reg, GRAY, true, m, cw, 1.3);
    y -= 8.0;
    let kv = |cv: &mut Canvas, fonts: &mut Fonts, y: &mut f64, page: &mut ObjectId, nd: &mut NewDoc, k: &str, v: &str| -> Result<(), String> {
        let s = format!("{k}: {}", if v.is_empty() { "—" } else { v });
        for ln in wrap(fonts, Weight::Reg, &s, 9.5, cw) {
            if *y - 9.5 * 1.3 < m + 16.0 {
                let done = std::mem::take(cv);
                flush_page(&mut nd.doc, *page, done, fonts)?;
                *page = nd.add_page(PW, PH);
                *y = PH - m;
            }
            draw_text(cv, fonts, Weight::Reg, &ln, m, *y - 9.5, 9.5, DARK);
            *y -= 9.5 * 1.3;
        }
        Ok(())
    };
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Tài liệu", vs(info, "title"))?;
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Người trình ký", vs(info, "creator"))?;
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Thời điểm trình", vs(info, "createdAt"))?;
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Thời điểm hoàn thành", vs(info, "completedAt"))?;
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Thứ tự ký", vs(info, "signOrder"))?;
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Nơi ký", vs(info, "source"))?;
    if let Some(x) = info.get("replaces").and_then(Value::as_str) { kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Thay thế cho hồ sơ", x)?; }
    if let Some(x) = info.get("replacedBy").and_then(Value::as_str) { kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Được thay thế bởi hồ sơ", x)?; }
    kv(&mut cv, fonts, &mut y, &mut page, &mut nd, "Đường dẫn xác minh", vs(info, "verifyUrl"))?;
    y -= 6.0;

    text!("1. CÁC BƯỚC KÝ, XÁC NHẬN", 10.5, Weight::Bold, DARK, false, m, cw, 1.3);
    // Bảng bước ký
    let steps = info.get("steps").and_then(Value::as_array).cloned().unwrap_or_default();
    let cols1: [(&str, f64); 8] = [("STT", 24.0), ("Người thực hiện", 112.0), ("Vai trò", 52.0), ("Đến lượt lúc", 68.0), ("Thực hiện lúc", 68.0), ("Thời gian xử lý", 56.0), ("Địa chỉ IP", 62.0), ("Kết quả", cw - 24.0 - 112.0 - 52.0 - 68.0 - 68.0 - 56.0 - 62.0)];
    let step_rows: Vec<Vec<String>> = steps.iter().enumerate().map(|(i, s)| vec![
        (i + 1).to_string(),
        format!("{}{}", vs(s, "name"), { let t = vs(s, "title"); if t.is_empty() { String::new() } else { format!(" – {t}") } }),
        vs(s, "role").to_string(), opt_or(s, "activated"), opt_or(s, "acted"), opt_or(s, "duration"), opt_or(s, "ip"),
        format!("{}{}", vs(s, "result"), { let n = vs(s, "note"); if n.is_empty() { String::new() } else { format!(". {n}") } }),
    ]).collect();
    draw_table(&mut nd, &mut page, &mut cv, fonts, &mut y, m, &cols1, &step_rows, 8.0)?;
    y -= 10.0;

    text!("2. MÃ BĂM SHA-256 CÁC PHIÊN BẢN", 10.5, Weight::Bold, DARK, false, m, cw, 1.3);
    for v in info.get("versions").and_then(Value::as_array).cloned().unwrap_or_default() {
        text!(&format!("{}:", vs(&v, "label")), 8.5, Weight::Reg, DARK, false, m, cw, 1.3);
        text!(vs(&v, "sha256"), 8.5, Weight::Reg, GRAY, false, m + 14.0, cw - 14.0, 1.3);
    }
    y -= 8.0;

    text!("3. NHẬT KÝ THAO TÁC", 10.5, Weight::Bold, DARK, false, m, cw, 1.3);
    let cols2: [(&str, f64); 4] = [("Thời điểm", 92.0), ("Người thực hiện", 110.0), ("Nội dung", cw - 92.0 - 110.0 - 80.0), ("Địa chỉ IP", 80.0)];
    let ev_rows: Vec<Vec<String>> = info.get("events").and_then(Value::as_array).cloned().unwrap_or_default().iter().map(|e| vec![
        vs(e, "time").to_string(), { let u = vs(e, "user"); if u.is_empty() { "Hệ thống".into() } else { u.to_string() } }, vs(e, "text").to_string(), opt_or(e, "ip"),
    ]).collect();
    draw_table(&mut nd, &mut page, &mut cv, fonts, &mut y, m, &cols2, &ev_rows, 8.0)?;
    y -= 10.0;

    text!(vs(info, "disclaimer"), 8.5, Weight::Reg, GRAY, false, m, cw, 1.3);
    y -= 6.0;
    let gen = format!("Biên bản do hệ thống lập tự động lúc {}{}.", vs(info, "generatedAt"), { let g = vs(info, "generatedBy"); if g.is_empty() { String::new() } else { format!(", theo yêu cầu của {g}") } });
    text!(&gen, 8.0, Weight::Reg, GRAY, false, m, cw, 1.3);

    flush_page(&mut nd.doc, page, cv, fonts)?;
    nd.finish(&format!("Bien ban ky {}", vs(info, "code")))
}
fn opt_or(v: &Value, k: &str) -> String { let s = vs(v, k); if s.is_empty() { "—".into() } else { s.to_string() } }

/// Vẽ bảng có viền ô, tự xuống trang. cols = (nhãn, bề rộng pt).
fn draw_table(nd: &mut NewDoc, page: &mut ObjectId, cv: &mut Canvas, fonts: &mut Fonts, y: &mut f64, m: f64, cols: &[(&str, f64)], rows: &[Vec<String>], size: f64) -> Result<(), String> {
    let cw: f64 = cols.iter().map(|c| c.1).sum();
    let pad = 3.0;
    let lh = size * 1.25;
    let draw_row = |nd: &mut NewDoc, page: &mut ObjectId, cv: &mut Canvas, fonts: &mut Fonts, y: &mut f64, cells: &[String], bold: bool, fill: Option<[f64; 3]>| -> Result<(), String> {
        let w = if bold { Weight::Bold } else { Weight::Reg };
        let wrapped: Vec<Vec<String>> = cols.iter().enumerate().map(|(i, c)| wrap(fonts, w, cells.get(i).map(|x| x.as_str()).unwrap_or(""), size, c.1 - 2.0 * pad)).collect();
        let h = wrapped.iter().map(|x| x.len()).max().unwrap_or(1) as f64 * lh + 2.0 * pad;
        if *y - h < m + 16.0 {
            let done = std::mem::take(cv);
            flush_page(&mut nd.doc, *page, done, fonts)?;
            *page = nd.add_page(PW, PH);
            *y = PH - m;
        }
        if let Some(f) = fill { rect(&mut cv.ops, m, *y - h, cw, h, Some(f), None); }
        let mut x = m;
        for (i, c) in cols.iter().enumerate() {
            for (j, ln) in wrapped[i].iter().enumerate() {
                draw_text(cv, fonts, w, ln, x + pad, *y - pad - size - j as f64 * lh + 1.5, size, DARK);
            }
            rect(&mut cv.ops, x, *y - h, c.1, h, None, Some((LINE, 0.6)));
            x += c.1;
        }
        *y -= h;
        Ok(())
    };
    let header: Vec<String> = cols.iter().map(|c| c.0.to_string()).collect();
    draw_row(nd, page, cv, fonts, y, &header, true, Some(FILL_HDR))?;
    for row in rows { draw_row(nd, page, cv, fonts, y, row, false, None)?; }
    Ok(())
}

// ═══════════════════════════════ 2) ĐIỀN SỐ / NGÀY (stampText) ═══════════════════════════════
pub struct StampItem { pub page: i64, pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub text: String, pub italic: bool, pub center: bool }

/// Điền chữ vào ô đã đặt trên PDF có sẵn (port stampText). Vị trí tương đối 0..1 theo trang hiển thị.
pub fn stamp_text(pdf: &[u8], items: &[StampItem], fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let mut doc = Document::load_mem(pdf).map_err(|e| format!("đọc PDF lỗi: {e}"))?;
    let pages: Vec<(u32, ObjectId)> = doc.get_pages().into_iter().collect();
    let mut by_page: std::collections::BTreeMap<u32, Canvas> = Default::default();
    for it in items {
        if it.text.is_empty() { continue; }
        let pno = it.page as u32;
        let Some(&(_, page_id)) = pages.iter().find(|(n, _)| *n == pno) else { continue };
        let g = geom(&doc, page_id);
        let (wd, hd) = g.disp();
        let (bx, by, bw, bh) = (it.x * wd, it.y * hd, it.w * wd, it.h * hd);
        let w = if it.italic { Weight::Ital } else { Weight::Reg };
        let mut size = (bh * 0.75).clamp(6.0, 13.0);
        while size > 6.0 && width_of(fonts, w, &it.text, size) > bw { size -= 0.5; }
        let tw = width_of(fonts, w, &it.text, size);
        let tx = if it.center { bx + (bw - tw).max(0.0) / 2.0 } else { bx + 1.0 };
        let baseline = by + (bh + size * 0.7) / 2.0;
        let (x, yv) = g.map(tx, baseline);
        let cv = by_page.entry(pno).or_default();
        if g.rot == 0 { draw_text(cv, fonts, w, &it.text, x, yv, size, DARK); }
        else { draw_text_rot(cv, fonts, w, &it.text, g.mat(), x, yv, size, DARK, None); }
    }
    for (pno, cv) in by_page {
        if let Some(&(_, page_id)) = pages.iter().find(|(n, _)| *n == pno) { flush_page(&mut doc, page_id, cv, fonts)?; }
    }
    save_bytes(&mut doc)
}

/// Vẽ ảnh đã nhúng (img_id) với gốc trái-dưới (theo khung HIỂN THỊ) tại (x,y) user-space,
/// kích thước iw×ih, xoay theo /Rotate. cm = [iw·cos, iw·sin, −ih·sin, ih·cos, x, y]
/// (giống pdf-lib drawImage xoay quanh góc trái-dưới).
fn draw_image_rot(cv: &mut Canvas, name: &str, img_id: ObjectId, iw: f64, ih: f64, x: f64, y: f64, rot: i64) {
    let (ca, sa) = match rot { 90 => (0.0, 1.0), 180 => (-1.0, 0.0), 270 => (0.0, -1.0), _ => (1.0, 0.0) };
    cv.images.push((name.to_string(), img_id));
    cv.ops.push(Operation::new("q", vec![]));
    cv.ops.push(Operation::new("cm", vec![r(iw * ca), r(iw * sa), r(-ih * sa), r(ih * ca), r(x), r(y)]));
    cv.ops.push(Operation::new("Do", vec![Object::Name(name.as_bytes().to_vec())]));
    cv.ops.push(Operation::new("Q", vec![]));
}

// ═══════════════════════════════ 1b) ĐÓNG CHỮ KÝ (stampSignature) ═══════════════════════════════
/// Đóng ảnh chữ ký (PNG/JPG) + dòng xác nhận vào PDF có sẵn theo `placements` (tương đối 0..1
/// theo trang HIỂN THỊ). Port `pdf.js stampSignature`. `color` = "blue" | "black". Mỗi lượt gọi đè
/// thêm chữ ký của một người; vị trí/khung tính theo CropBox + /Rotate như `stamp_text`.
pub fn stamp_signature(pdf: &[u8], placements: &[Value], image: Option<&[u8]>, text: &str, color: &str, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let mut doc = Document::load_mem(pdf).map_err(|e| format!("đọc PDF lỗi: {e}"))?;
    let pages: Vec<(u32, ObjectId)> = doc.get_pages().into_iter().collect();
    let ink = if color == "black" { DARK } else { INK };
    // Nhúng ảnh một lần (XObject dùng chung cho mọi trang có vị trí).
    let img_meta = match image { Some(b) => Some(img::decode(b)?), None => None };
    let img_id = match &img_meta { Some(m) => Some(img::add_image(&mut doc, m)?), None => None };
    let (iw0, ih0) = img_meta.as_ref().map(|m| (m.width as f64, m.height as f64)).unwrap_or((1.0, 1.0));

    let mut by_page: std::collections::BTreeMap<u32, Canvas> = Default::default();
    let mut img_n = 0usize;
    for p in placements {
        let pno = p.get("page").and_then(Value::as_i64).unwrap_or(0);
        if pno < 1 { continue; }
        let Some(&(_, page_id)) = pages.iter().find(|(n, _)| *n == pno as u32) else { continue };
        let g = geom(&doc, page_id);
        let (wd, hd) = g.disp();
        let gv = |k: &str| p.get(k).and_then(Value::as_f64).unwrap_or(0.0);
        let (bx, by, bw, bh) = (gv("x") * wd, gv("y") * hd, gv("w") * wd, gv("h") * hd);
        let fs = if img_id.is_some() { (bh * 0.13).clamp(5.0, 8.5) } else { (bh * 0.22).clamp(5.0, 10.0) };
        let line_h = fs * 1.2;
        let lines = if text.is_empty() { Vec::new() } else { wrap(fonts, Weight::Reg, text, fs, bw) };
        let text_h = lines.len() as f64 * line_h;
        let cv = by_page.entry(pno as u32).or_default();
        let mut img_area_h = 0.0;
        if let Some(id) = img_id {
            img_area_h = if lines.is_empty() { bh } else { (bh - text_h - 1.0).max(bh * 0.4) };
            let scale = (bw / iw0).min(img_area_h / ih0);
            let (iw, ih) = (iw0 * scale, ih0 * scale);
            let ix = bx + (bw - iw) / 2.0;
            let iy_top = by + (img_area_h - ih) / 2.0;
            let (ax, ay) = g.map(ix, iy_top + ih); // góc trái-dưới (v xuống → cạnh dưới = iy_top+ih)
            img_n += 1;
            draw_image_rot(cv, &format!("ImSig{img_n}"), id, iw, ih, ax, ay, g.rot);
        }
        let top = if img_id.is_some() { by + img_area_h + 1.0 } else { by + ((bh - text_h) / 2.0).max(0.0) };
        for (i, ln) in lines.iter().enumerate() {
            let tw = width_of(fonts, Weight::Reg, ln, fs);
            let tx = bx + ((bw - tw) / 2.0).max(0.0);
            let baseline = top + i as f64 * line_h + fs * 0.95;
            let (x, yv) = g.map(tx, baseline);
            if g.rot == 0 { draw_text(cv, fonts, Weight::Reg, ln, x, yv, fs, ink); }
            else { draw_text_rot(cv, fonts, Weight::Reg, ln, g.mat(), x, yv, fs, ink, None); }
        }
    }
    for (pno, cv) in by_page {
        if let Some(&(_, page_id)) = pages.iter().find(|(n, _)| *n == pno) { flush_page(&mut doc, page_id, cv, fonts)?; }
    }
    save_bytes(&mut doc)
}

/// Vẽ mã QR vào một khung người trình đặt sẵn trên trang (tọa độ tương đối như `stamp_signature`).
pub fn stamp_qr(pdf: &[u8], b: &Value, url: &str, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let mut doc = Document::load_mem(pdf).map_err(|e| format!("đọc PDF lỗi: {e}"))?;
    let pno = b.get("page").and_then(Value::as_i64).unwrap_or(0);
    let page_id = doc.get_pages().into_iter().find(|(n, _)| i64::from(*n) == pno).map(|(_, id)| id).ok_or("trang không tồn tại")?;
    let g = geom(&doc, page_id);
    let (wd, hd) = g.disp();
    let gv = |k: &str| b.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let (bx, by) = (gv("x") * wd, gv("y") * hd);
    let size = (gv("w") * wd).min(gv("h") * hd);
    let (ax, ay) = g.map(bx, by + size);
    let (cx, cy) = g.map(bx + size, by);
    let mut cv = Canvas::default();
    draw_qr(&mut cv, url, ax.min(cx), ay.min(cy), size)?;
    flush_page(&mut doc, page_id, cv, fonts)?;
    save_bytes(&mut doc)
}

// ═══════════════════════════════ 2b) TRANG XÁC NHẬN + QR (appendCertificate) ═══════════════════════════════
/// Gốc cây trang (Pages) của tài liệu đã có.
fn pages_root(doc: &Document) -> Result<ObjectId, String> {
    let root = doc.trailer.get(b"Root").and_then(Object::as_reference).map_err(|e| format!("PDF thiếu Root: {e}"))?;
    let d = doc.get_object(root).and_then(Object::as_dict).map_err(|e| format!("PDF Root lỗi: {e}"))?;
    d.get(b"Pages").and_then(Object::as_reference).map_err(|e| format!("PDF thiếu cây trang: {e}"))
}
/// Thêm một trang trắng A4 vào tài liệu (chưa gắn vào Kids — gắn ở cuối append_certificate).
fn append_page(doc: &mut Document, parent: ObjectId) -> ObjectId {
    doc.add_object(dictionary! {
        "Type" => "Page", "Parent" => parent,
        "MediaBox" => Object::Array(vec![0.into(), 0.into(), r(PW), r(PH)]),
        "Resources" => Dictionary::new(),
    })
}
/// Vẽ mã QR (crate `qrcodegen`) thành lưới ô vuông đen (vector rect) vào góc đã cho.
/// (x, y_bottom) = góc trái-dưới ô QR; `size` = cạnh (pt). Có nền trắng + viền im lặng 1 ô.
fn draw_qr(cv: &mut Canvas, url: &str, x: f64, y_bottom: f64, size: f64) -> Result<(), String> {
    use qrcodegen::{QrCode, QrCodeEcc};
    let qr = QrCode::encode_text(url, QrCodeEcc::Medium).map_err(|e| format!("tạo QR lỗi: {e}"))?;
    let n = qr.size(); // số ô mỗi cạnh
    let border: i32 = 1; // viền im lặng (giống margin:1 của Node)
    let total = (n + 2 * border) as f64;
    let m = size / total; // cạnh một ô (pt)
    rect(&mut cv.ops, x, y_bottom, size, size, Some([1.0, 1.0, 1.0]), None); // nền trắng
    for yy in 0..n {
        for xx in 0..n {
            if qr.get_module(xx, yy) {
                let px = x + (border + xx) as f64 * m;
                let py = y_bottom + size - (border + yy + 1) as f64 * m; // QR gốc trên-trái → đảo trục y
                rect(&mut cv.ops, px, py, m, m, Some([0.0, 0.0, 0.0]), None);
            }
        }
    }
    Ok(())
}
/// Vẽ bảng có viền ô, tự xuống trang — cho tài liệu ĐANG APPEND (port drawRow của appendCertificate, pad=4).
fn draw_table_app(doc: &mut Document, parent: ObjectId, new_pages: &mut Vec<ObjectId>, page: &mut ObjectId, cv: &mut Canvas, fonts: &mut Fonts, y: &mut f64, m: f64, cols: &[(&str, f64)], rows: &[Vec<String>], size: f64) -> Result<(), String> {
    let cw: f64 = cols.iter().map(|c| c.1).sum();
    let pad = 4.0;
    let lh = size * 1.25;
    let mut draw_row = |doc: &mut Document, page: &mut ObjectId, cv: &mut Canvas, fonts: &mut Fonts, y: &mut f64, cells: &[String], bold: bool, fill: Option<[f64; 3]>| -> Result<(), String> {
        let w = if bold { Weight::Bold } else { Weight::Reg };
        let wrapped: Vec<Vec<String>> = cols.iter().enumerate().map(|(i, c)| wrap(fonts, w, cells.get(i).map(|x| x.as_str()).unwrap_or(""), size, c.1 - 2.0 * pad)).collect();
        let h = wrapped.iter().map(|x| x.len()).max().unwrap_or(1) as f64 * lh + 2.0 * pad;
        if *y - h < m + 20.0 {
            let done = std::mem::take(cv);
            flush_page(doc, *page, done, fonts)?;
            *page = append_page(doc, parent);
            new_pages.push(*page);
            *y = PH - m;
        }
        if let Some(f) = fill { rect(&mut cv.ops, m, *y - h, cw, h, Some(f), None); }
        let mut x = m;
        for (i, c) in cols.iter().enumerate() {
            for (j, ln) in wrapped[i].iter().enumerate() {
                draw_text(cv, fonts, w, ln, x + pad, *y - pad - size - j as f64 * lh + 1.5, size, DARK);
            }
            rect(&mut cv.ops, x, *y - h, c.1, h, None, Some((LINE, 0.6)));
            x += c.1;
        }
        *y -= h;
        Ok(())
    };
    let header: Vec<String> = cols.iter().map(|c| c.0.to_string()).collect();
    draw_row(doc, page, cv, fonts, y, &header, true, Some(FILL_HDR))?;
    for row in rows { draw_row(doc, page, cv, fonts, y, row, false, None)?; }
    Ok(())
}

/// Thêm TRANG XÁC NHẬN cuối (người ký / thời điểm / IP / SHA-256 từng phiên bản + mã QR xác minh)
/// vào bản PDF đã ký. Port `pdf.js appendCertificate`. `info` giống dữ liệu `complete` của Node.
pub fn append_certificate(pdf: &[u8], info: &Value, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let mut doc = Document::load_mem(pdf).map_err(|e| format!("đọc PDF lỗi: {e}"))?;
    let parent = pages_root(&doc)?;
    let m = 48.0_f64;
    let cw = PW - 2.0 * m;
    let mut new_pages: Vec<ObjectId> = Vec::new();
    let mut page = append_page(&mut doc, parent);
    new_pages.push(page);
    let mut cv = Canvas::default();
    let mut y = PH - m;

    macro_rules! ensure {
        ($h:expr) => {{
            if y - $h < m + 20.0 {
                let done = std::mem::take(&mut cv);
                flush_page(&mut doc, page, done, fonts)?;
                page = append_page(&mut doc, parent);
                new_pages.push(page);
                y = PH - m;
            }
        }};
    }
    macro_rules! text {
        ($s:expr, $size:expr, $w:expr, $color:expr, $center:expr, $x:expr, $maxw:expr, $gap:expr) => {{
            for ln in wrap(fonts, $w, $s, $size, $maxw) {
                ensure!($size * $gap);
                let tw = width_of(fonts, $w, &ln, $size);
                let xx = if $center { $x + ($maxw - tw) / 2.0 } else { $x };
                draw_text(&mut cv, fonts, $w, &ln, xx, y - $size, $size, $color);
                y -= $size * $gap;
            }
        }};
    }

    // Tiêu đề cơ quan
    text!(&vs(info, "orgParent").to_uppercase(), 9.5, Weight::Reg, GRAY, false, m, cw, 1.3);
    text!(&vs(info, "orgName").to_uppercase(), 10.0, Weight::Bold, DARK, false, m, cw, 1.3);
    y -= 10.0;
    text!("TRANG XÁC NHẬN KÝ ĐIỆN TỬ NỘI BỘ", 15.0, Weight::Bold, DARK, true, m, cw, 1.3);
    text!(&format!("Mã hồ sơ ký: {}", vs(info, "code")), 10.0, Weight::Reg, GRAY, true, m, cw, 1.3);
    y -= 8.0;

    // Thông tin chung (trái) + mã QR (phải)
    let qr_size = 104.0;
    let top_info = y;
    let _ = draw_qr(&mut cv, vs(info, "verifyUrl"), PW - m - qr_size, top_info - qr_size, qr_size);
    for (i, ln) in wrap(fonts, Weight::Reg, "Quét mã để xác minh trong hệ thống", 7.5, qr_size + 10.0).iter().enumerate() {
        let tw = width_of(fonts, Weight::Reg, ln, 7.5);
        draw_text(&mut cv, fonts, Weight::Reg, ln, PW - m - qr_size + (qr_size - tw) / 2.0, top_info - qr_size - 10.0 - i as f64 * 9.0, 7.5, GRAY);
    }
    let info_w = cw - qr_size - 16.0;
    let kw = 118.0;
    macro_rules! kv {
        ($k:expr, $v:expr) => {{
            let val = { let s = $v; if s.is_empty() { "—".to_string() } else { s.to_string() } };
            for (i, ln) in wrap(fonts, Weight::Reg, &val, 10.0, info_w - kw).iter().enumerate() {
                ensure!(10.0 * 1.35);
                if i == 0 { draw_text(&mut cv, fonts, Weight::Bold, $k, m, y - 10.0, 10.0, DARK); }
                draw_text(&mut cv, fonts, Weight::Reg, ln, m + kw, y - 10.0, 10.0, DARK);
                y -= 10.0 * 1.35;
            }
        }};
    }
    kv!("Tài liệu:", vs(info, "title"));
    kv!("Người trình ký:", vs(info, "creator"));
    kv!("Thời điểm trình:", vs(info, "createdAt"));
    kv!("Thời điểm hoàn thành:", vs(info, "completedAt"));
    kv!("Thứ tự ký:", vs(info, "signOrder"));
    {
        let pc = info.get("pageCount").and_then(Value::as_i64).unwrap_or(0);
        kv!("Số trang tài liệu:", &format!("{pc} trang (chưa tính trang xác nhận này)"));
    }
    { let src = vs(info, "source"); if !src.is_empty() { kv!("Nơi ký:", src); } }
    y = y.min(top_info - qr_size - 26.0);
    y -= 6.0;

    // Bảng người ký
    text!("DANH SÁCH NGƯỜI KÝ / XÁC NHẬN", 10.5, Weight::Bold, DARK, false, m, cw, 1.3);
    y -= 2.0;
    let cols: [(&str, f64); 6] = [("STT", 26.0), ("Họ tên – Chức danh", 158.0), ("Vai trò", 52.0), ("Thời điểm", 78.0), ("Địa chỉ IP", 92.0), ("Kết quả", cw - 26.0 - 158.0 - 52.0 - 78.0 - 92.0)];
    let signers = info.get("signers").and_then(Value::as_array).cloned().unwrap_or_default();
    let rows: Vec<Vec<String>> = signers.iter().enumerate().map(|(i, s)| {
        let name = vs(s, "name");
        let title = vs(s, "title");
        let nt = if title.is_empty() { name.to_string() } else { format!("{name} – {title}") };
        let note = vs(s, "note");
        let result = format!("{}{}", vs(s, "result"), if note.is_empty() { String::new() } else { format!(". Ý kiến: {note}") });
        vec![(i + 1).to_string(), nt, vs(s, "role").to_string(), opt_or(s, "time"), opt_or(s, "ip"), result]
    }).collect();
    draw_table_app(&mut doc, parent, &mut new_pages, &mut page, &mut cv, fonts, &mut y, m, &cols, &rows, 8.5)?;
    y -= 12.0;

    // Mã băm các phiên bản
    text!("MÃ BĂM SHA-256 CÁC PHIÊN BẢN TÀI LIỆU", 10.5, Weight::Bold, DARK, false, m, cw, 1.3);
    for v in info.get("versions").and_then(Value::as_array).cloned().unwrap_or_default() {
        text!(&format!("{}:", vs(&v, "label")), 8.5, Weight::Reg, DARK, false, m, cw, 1.3);
        text!(vs(&v, "sha256"), 8.5, Weight::Reg, GRAY, false, m + 14.0, cw - 14.0, 1.3);
    }
    text!("Bản cuối cùng (gồm trang xác nhận này) được tính mã băm sau khi tạo và lưu trong hệ thống để đối chiếu.", 8.5, Weight::Reg, GRAY, false, m, cw, 1.3);
    y -= 8.0;

    // Xác minh + lưu ý pháp lý
    text!("XÁC MINH", 10.5, Weight::Bold, DARK, false, m, cw, 1.3);
    text!(&format!("Đường dẫn xác minh: {}", vs(info, "verifyUrl")), 8.5, Weight::Reg, DARK, false, m, cw, 1.3);
    text!(&format!("Mã xác minh: {}", vs(info, "token")), 8.5, Weight::Reg, DARK, false, m, cw, 1.3);
    text!("Cách xác minh: đăng nhập hệ thống → Ký điện tử → Xác minh, tải tệp PDF lên để so mã băm SHA-256 với bản cuối đã lưu.", 8.5, Weight::Reg, DARK, false, m, cw, 1.3);
    y -= 8.0;
    text!("LƯU Ý PHÁP LÝ", 10.5, Weight::Bold, RED, false, m, cw, 1.3);
    text!(vs(info, "disclaimer"), 9.0, Weight::Reg, DARK, false, m, cw, 1.35);
    if info.get("fontWarning").and_then(Value::as_bool).unwrap_or(false) {
        y -= 4.0;
        text!("(Phông tiếng Việt chưa được cấu hình trên máy chủ: nội dung trang này in không dấu.)", 8.0, Weight::Reg, GRAY, false, m, cw, 1.3);
    }
    y -= 10.0;
    text!(&format!("Trang xác nhận được hệ thống tạo tự động lúc {}.", vs(info, "generatedAt")), 8.0, Weight::Reg, GRAY, false, m, cw, 1.3);

    flush_page(&mut doc, page, cv, fonts)?;

    // Gắn các trang mới vào cây trang (Kids + Count của gốc Pages).
    let pd = doc.get_object_mut(parent).and_then(Object::as_dict_mut).map_err(|e| format!("Pages lỗi: {e}"))?;
    let add_n = new_pages.len() as i64;
    let old_count = pd.get(b"Count").and_then(Object::as_i64).unwrap_or(0);
    match pd.get_mut(b"Kids").and_then(Object::as_array_mut) {
        Ok(arr) => { for id in &new_pages { arr.push(Object::Reference(*id)); } }
        Err(_) => return Err("Cây trang PDF không hợp lệ (thiếu Kids)".into()),
    }
    pd.set("Count", old_count + add_n);
    save_bytes(&mut doc)
}

// ═══════════════════════════════ 3) DẤU CHÌM (watermarkPdf) ═══════════════════════════════
pub struct WmInfo { pub name: String, pub username: String, pub time: String, pub ip: String, pub label: String }

/// Đóng dấu chìm lên từng trang (port watermark.js). Nhận PDF, hoặc ảnh JPG/PNG (→ 1 trang).
pub fn watermark(bytes: &[u8], info: &WmInfo, fonts: &mut Fonts) -> Result<Vec<u8>, String> {
    let is_pdf = bytes.get(..bytes.len().min(1024)).map(|h| h.windows(5).any(|w| w == b"%PDF-")).unwrap_or(false);
    let mut doc;
    let pages: Vec<ObjectId>;
    if is_pdf {
        doc = Document::load_mem(bytes).map_err(|e| {
            if format!("{e}").to_lowercase().contains("encrypt") { "Tệp PDF đã đặt mật khẩu/mã hóa — không đóng được dấu chìm".to_string() }
            else { "Không đọc được tệp PDF để đóng dấu chìm".to_string() }
        })?;
        if doc.trailer.get(b"Encrypt").is_ok() { return Err("Tệp PDF đã đặt mật khẩu/mã hóa — không đóng được dấu chìm".into()); }
        pages = doc.get_pages().into_values().collect();
    } else if img::detect(bytes).is_some() {
        let image = img::decode(bytes)?;
        let landscape = image.width > image.height;
        let (pw, ph) = if landscape { (PH, PW) } else { (PW, PH) };
        let mut nd = NewDoc::start();
        let page = nd.add_page(pw, ph);
        let img_id = img::add_image(&mut nd.doc, &image)?;
        let s = ((pw - 36.0) / image.width as f64).min((ph - 36.0) / image.height as f64);
        let (iw, ih) = (image.width as f64 * s, image.height as f64 * s);
        let mut cv = Canvas::default();
        cv.images.push(("Im1".into(), img_id));
        cv.ops.push(Operation::new("q", vec![]));
        cv.ops.push(Operation::new("cm", vec![r(iw), r(0.0), r(0.0), r(ih), r((pw - iw) / 2.0), r((ph - ih) / 2.0)]));
        cv.ops.push(Operation::new("Do", vec![Object::Name(b"Im1".to_vec())]));
        cv.ops.push(Operation::new("Q", vec![]));
        // dấu chìm trên trang ảnh
        wm_page(&mut cv, fonts, info, 0.0, 0.0, pw, ph);
        flush_page(&mut nd.doc, page, cv, fonts)?;
        return nd.finish_as("Ban xem co dau chim", WM_PRODUCER);
    } else {
        return Err("Chỉ đóng dấu chìm được tệp PDF hoặc ảnh JPG/PNG".into());
    }
    for page_id in pages {
        let g = geom(&doc, page_id);
        let mut cv = Canvas::default();
        wm_page(&mut cv, fonts, info, g.cx, g.cy, g.w, g.h);
        flush_page(&mut doc, page_id, cv, fonts)?;
    }
    set_producer(&mut doc, WM_PRODUCER);
    save_bytes(&mut doc)
}

/// `watermark.js` gắn `Producer` để nhận ra bản có dấu chìm — giữ NGUYÊN VĂN chuỗi của Node,
/// vì bộ kiểm (và người dùng mở bằng pdf-lib) nhận dạng tệp theo chuỗi này.
const WM_PRODUCER: &str = "He thong Quan tri - Dieu hanh: dau chim van ban mat";

/// Đặt `/Producer` vào từ điển `Info` của PDF có sẵn, tạo mới `Info` nếu tệp chưa có.
fn set_producer(doc: &mut Document, producer: &str) {
    let val = Object::string_literal(producer);
    match doc.trailer.get(b"Info").and_then(Object::as_reference) {
        Ok(id) => {
            if let Ok(d) = doc.get_object_mut(id).and_then(Object::as_dict_mut) {
                d.set("Producer", val);
                return;
            }
            let info_id = doc.add_object(dictionary! { "Producer" => Object::string_literal(producer) });
            doc.trailer.set("Info", info_id);
        }
        Err(_) => {
            let info_id = doc.add_object(dictionary! { "Producer" => val });
            doc.trailer.set("Info", info_id);
        }
    }
}
fn wm_page(cv: &mut Canvas, fonts: &mut Fonts, info: &WmInfo, bx: f64, by: f64, w: f64, h: f64) {
    let line1 = format!("{} ({})", info.name, info.username);
    let line2 = format!("{}, IP {}", info.time, if info.ip.is_empty() { "không xác định".into() } else { info.ip.clone() });
    let label = if info.label.is_empty() { "Văn bản mật".to_string() } else { info.label.clone() };
    let foot = format!("{}: bản xem có dấu chìm cấp cho {} ({}) lúc {}, IP {}. Không sao chụp, phát tán khi chưa được phép (Luật Bảo vệ bí mật nhà nước 2018).",
        label, info.name, info.username, info.time, if info.ip.is_empty() { "không xác định".into() } else { info.ip.clone() });
    let gray = [0.45, 0.47, 0.52];
    let red = [0.7, 0.1, 0.1];
    let size = (w.min(h) / 20.0).clamp(11.0, 30.0);
    let ang = (h).atan2(w); // rad
    let (ca, sa) = (ang.cos(), ang.sin());
    for k in [0.22f64, 0.5, 0.78] {
        let cx = bx + w * k;
        let cy = by + h * k;
        let lines = [(label.as_str(), 0usize), (line1.as_str(), 1), (line2.as_str(), 2)];
        for (ln, i) in lines {
            let fs0 = if i == 0 { size * 0.85 } else { size };
            let tw = width_of(fonts, Weight::Reg, ln, fs0);
            let off = (i as f64 - 1.0) * size * 1.25;
            let x = cx - (tw / 2.0) * ca + off * sa;
            let y = cy - (tw / 2.0) * sa - off * ca;
            let c = if i == 0 { red } else { gray };
            draw_text_rot(cv, fonts, Weight::Reg, ln, [ca, sa, -sa, ca], x, y, fs0, c, Some(0.16));
        }
    }
    // chân trang
    let fsz = 6.5;
    let maxw = w - 24.0;
    let mut text = foot;
    while text.chars().count() > 10 && width_of(fonts, Weight::Reg, &text, fsz) > maxw {
        let n = text.chars().count().saturating_sub(12);
        text = format!("{}…", text.chars().take(n).collect::<String>());
    }
    draw_text_rot(cv, fonts, Weight::Reg, &text, [1.0, 0.0, 0.0, 1.0], bx + 12.0, by + 8.0, fsz, red, Some(0.75));
}

#[cfg(test)]
mod spike_tests {
    use super::*;
    use serde_json::json;

    // Chạy: PDF_SPIKE_OUT=C:/.../scratchpad cargo test -p platform-web pdf::spike -- --nocapture
    // Rồi kiểm từng tệp bằng pymupdf/pdftotext (chữ tiếng Việt, số trang, ảnh).
    fn outdir() -> Option<std::path::PathBuf> { std::env::var("PDF_SPIKE_OUT").ok().map(std::path::PathBuf::from) }

    fn sample_info() -> Value {
        json!({
            "orgParent": "Ủy ban nhân dân phường Bình Quới", "orgName": "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới",
            "code": "ES-2026-000123", "title": "Tờ trình phê duyệt dự toán gói thầu số 3 – Dự án đường Bình Quới", "status": "Hoàn thành",
            "creator": "Nguyễn Thị Thu Thủy – Chuyên viên", "createdAt": "09:30:15 20/12/2026", "completedAt": "16:45:02 22/12/2026",
            "signOrder": "Tuần tự", "source": "Quy trình #45 – Phê duyệt dự toán", "verifyUrl": "http://localhost:8080/#/esign/verify?code=abc123def456",
            "steps": [
                {"name":"Lê Văn Hùng","title":"Trưởng phòng","role":"Ký nháy","activated":"09:31 20/12/2026","acted":"10:02 20/12/2026","duration":"31 phút làm việc","ip":"10.0.0.5","result":"Đã ký nháy","note":"Nhất trí","sla_due":"","late":false},
                {"name":"Trần Thị Mỹ Dung","title":"Phó Giám đốc","role":"Ký","activated":"10:05 20/12/2026","acted":"15:20 22/12/2026","duration":"8 giờ làm việc","ip":"10.0.0.9","result":"Đã ký","note":"","sla_due":"","late":true}
            ],
            "versions": [
                {"label":"Phiên bản 1 – bản gốc (09:30 20/12/2026)","sha256":"3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c"},
                {"label":"Phiên bản 2 – bản cuối có trang xác nhận (16:45 22/12/2026)","sha256":"aa11bb22cc33dd44ee55ff6677889900aabbccddeeff00112233445566778899"}
            ],
            "events": [
                {"time":"09:30 20/12/2026","user":"Nguyễn Thị Thu Thủy","text":"Trình ký điện tử","ip":"10.0.0.2"},
                {"time":"16:45 22/12/2026","user":"Hệ thống","text":"Hoàn thành ký, tạo bản cuối","ip":""}
            ],
            "disclaimer": "Đây là chữ ký điện tử NỘI BỘ, xác thực bằng mật khẩu, ảnh chữ ký, dấu thời gian máy chủ và mã băm SHA-256; chỉ có giá trị trong nội bộ cơ quan.",
            "generatedAt": "21:00 23/12/2026", "generatedBy": "Nguyễn Thị Thu Thủy"
        })
    }

    #[test]
    fn spike_render_all() {
        let Some(dir) = outdir() else { return };
        std::fs::create_dir_all(&dir).ok();
        let mut fonts = Fonts::resolve("");
        assert!(fonts.unicode, "cần times.ttf để kiểm Unicode");
        // 1) biên bản ký
        let rec = build_record(&sample_info(), &mut fonts).expect("build_record");
        std::fs::write(dir.join("rec.pdf"), &rec).unwrap();
        assert!(inspect(&rec).unwrap() >= 1);
        // 2) điền số/ngày lên chính bản ghi (dùng rec làm PDF có sẵn)
        let mut fonts2 = Fonts::resolve("");
        let items = vec![
            StampItem { page: 1, x: 0.07, y: 0.118, w: 0.34, h: 0.026, text: "Số: 123/BQLDA-HCTH".into(), italic: false, center: false },
            StampItem { page: 1, x: 0.47, y: 0.118, w: 0.47, h: 0.026, text: "Bình Quới, ngày 23 tháng 12 năm 2026".into(), italic: true, center: true },
        ];
        let numbered = stamp_text(&rec, &items, &mut fonts2).expect("stamp_text");
        std::fs::write(dir.join("numbered.pdf"), &numbered).unwrap();
        // 3) dấu chìm
        let mut fonts3 = Fonts::resolve("");
        let wm = watermark(&rec, &WmInfo { name: "Nguyễn Thị Thu Thủy".into(), username: "thuy.ntt".into(), time: "21:05:30 23/12/2026".into(), ip: "10.0.0.2".into(), label: "Văn bản mật".into() }, &mut fonts3).expect("watermark");
        std::fs::write(dir.join("wm.pdf"), &wm).unwrap();
        eprintln!("WROTE {} / rec.pdf, numbered.pdf, wm.pdf", dir.display());
    }

    fn cert_sample() -> Value {
        json!({
            "orgParent": "Ủy ban nhân dân phường Bình Quới", "orgName": "Ban Quản lý dự án đầu tư xây dựng phường Bình Quới",
            "code": "ES-2026-000123", "title": "Tờ trình phê duyệt dự toán gói thầu số 3 – Dự án đường Bình Quới",
            "creator": "Nguyễn Thị Thu Thủy – Chuyên viên", "createdAt": "09:30 20/12/2026", "completedAt": "16:45 22/12/2026",
            "signOrder": "Tuần tự (lần lượt theo thứ tự)", "pageCount": 3, "source": "Quy trình #45 – Phê duyệt dự toán",
            "verifyUrl": "http://localhost:8080/#/esign/verify?code=abc123DEF456ghi789",
            "token": "abc123DEF456ghi789",
            "signers": [
                {"name":"Lê Văn Hùng","title":"Trưởng phòng","role":"Ký nháy","time":"10:02 20/12/2026","ip":"10.0.0.5","result":"Đã ký","note":"Nhất trí"},
                {"name":"Trần Thị Mỹ Dung","title":"Phó Giám đốc","role":"Ký","time":"15:20 22/12/2026","ip":"10.0.0.9","result":"Đã ký","note":""}
            ],
            "versions": [
                {"label":"Phiên bản 1 – bản gốc (trình ký lúc 09:30 20/12/2026)","sha256":"3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c"},
                {"label":"Phiên bản 2 – sau khi Trần Thị Mỹ Dung ký lúc 15:20 22/12/2026","sha256":"aa11bb22cc33dd44ee55ff6677889900aabbccddeeff00112233445566778899"}
            ],
            "disclaimer": "Đây là chữ ký điện tử NỘI BỘ, xác thực bằng mật khẩu, ảnh chữ ký, dấu thời gian máy chủ và mã băm SHA-256; chỉ có giá trị trong nội bộ cơ quan.",
            "generatedAt": "16:45 22/12/2026", "fontWarning": false
        })
    }

    // Chạy: PDF_SPIKE_OUT=C:/.../out [PDF_SIG_PNG=C:/.../sig.png] cargo test -p platform-web pdf::spike_sign_cert -- --nocapture
    // Rồi kiểm bằng PyMuPDF: signed.pdf có ảnh chữ ký (get_images) + chữ "Đã ký"; final.pdf có thêm trang
    // cuối chứa danh sách người ký + QR giải mã ra đúng verifyUrl.
    #[test]
    fn spike_sign_cert() {
        let Some(dir) = outdir() else { return };
        std::fs::create_dir_all(&dir).ok();
        // PDF nền (có sẵn chữ tiếng Việt, 1+ trang)
        let mut fb = Fonts::resolve("");
        assert!(fb.unicode, "cần times.ttf để kiểm Unicode");
        let base = build_record(&sample_info(), &mut fb).expect("build_record");
        let base_pages = inspect(&base).expect("inspect base");

        // Đóng chữ ký (ảnh tùy chọn qua PDF_SIG_PNG) + dòng xác nhận lên trang 1
        let image = std::env::var("PDF_SIG_PNG").ok().and_then(|p| std::fs::read(p).ok());
        let placements = vec![json!({"page": 1, "x": 0.08, "y": 0.74, "w": 0.32, "h": 0.1})];
        let text = "Đã ký: Nguyễn Thị Thu Thủy – Chuyên viên – 16:45 22/12/2026";
        let mut fs = Fonts::resolve("");
        let signed = stamp_signature(&base, &placements, image.as_deref(), text, "blue", &mut fs).expect("stamp_signature");
        std::fs::write(dir.join("signed.pdf"), &signed).unwrap();
        assert_eq!(inspect(&signed).unwrap(), base_pages, "đóng chữ ký không được đổi số trang");

        // Thêm trang xác nhận + QR
        let mut fc = Fonts::resolve("");
        let final_pdf = append_certificate(&signed, &cert_sample(), &mut fc).expect("append_certificate");
        std::fs::write(dir.join("final.pdf"), &final_pdf).unwrap();
        assert!(inspect(&final_pdf).unwrap() > base_pages, "trang xác nhận phải tăng số trang");
        eprintln!("WROTE {} / signed.pdf ({} trang), final.pdf ({} trang){}",
            dir.display(), base_pages, inspect(&final_pdf).unwrap(),
            if image.is_some() { " [có ảnh chữ ký]" } else { " [chỉ chữ, đặt PDF_SIG_PNG để có ảnh]" });
    }
}
