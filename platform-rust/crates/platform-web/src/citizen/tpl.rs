//! citizen::tpl — VĂN BẢN TIẾP CÔNG DÂN .docx + QUẢN LÝ MẪU.
//! Port nguyên văn `server/modules/citizen/routes.js` (phần VĂN BẢN MẪU + `/petitions/:id/docdata|docx/:kind`)
//! và `server/modules/citizen/docs.js` (VARS, buildVars, defaultDocx — thể thức NĐ 30/2020/NĐ-CP).
//!
//! Engine dùng CHUNG: `crate::docx_template::render_docx` (điền mẫu) + `crate::requests::docx::placeholders` (trích biến).
//! KHÔNG viết lại engine, KHÔNG so byte .docx (zip Node ≠ Rust).
//!
//! ⚠️ PII: mỗi route kiểm quyền 2 lớp + per-object (`can_view_petition`, `can_work_petition`/`can_receive`).
//!   Văn bản/JSON KHÔNG BAO GIỜ chứa số CCCD (docs.js không xuất `id_number`); khi người xem không được
//!   xem danh tính (`identity_visible == false`) thì họ tên/địa chỉ/đại diện bị thay bằng SECRET — GIỐNG
//!   HỆT cách bản xem đơn che (`mask_person`, `petition.rs`). Lịch sử/nhật ký chỉ ghi SỐ VÀO SỔ.

use super::*;
use super::petition::num_of;
use axum::body::Bytes;
use axum::extract::{Path, Query};
use axum::http::header;
use axum::http::HeaderMap;
use std::collections::HashMap;
use std::path::PathBuf;

type Q = Query<HashMap<String, String>>;
const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// ───────────────────────────── danh sách biến (khớp docs.js VARS) ─────────────────────────────
const VARS: &[(&str, &str)] = &[
    ("co_quan_chu_quan", "Cơ quan chủ quản (chữ in hoa)"),
    ("ten_co_quan", "Tên cơ quan ban hành (chữ in hoa)"),
    ("ten_co_quan_thuong", "Tên cơ quan ban hành (chữ thường)"),
    ("dia_chi_co_quan", "Địa chỉ cơ quan"),
    ("dien_thoai_co_quan", "Số điện thoại cơ quan"),
    ("so_van_ban", "Số, ký hiệu văn bản (nhập khi in)"),
    ("dia_danh_ngay", "Địa danh, ngày tháng năm ban hành, VD: <địa danh>, ngày 08 tháng 12 năm 2026"),
    ("ngay", "Ngày ban hành (2 chữ số)"),
    ("thang", "Tháng ban hành (2 chữ số)"),
    ("nam", "Năm ban hành"),
    ("ma_don", "Số vào sổ đơn thư, VD: DT-2026-0012"),
    ("ma_tra_cuu", "Mã tra cứu tình trạng giải quyết đơn (khi Ban bật chức năng tra cứu)"),
    ("ngay_nhan_don", "Ngày nhận đơn (dd/mm/yyyy)"),
    ("nguon_don", "Nguồn tiếp nhận đơn"),
    ("co_quan_chuyen_den", "Cơ quan, tổ chức chuyển đơn đến (nếu có)"),
    ("so_van_ban_chuyen_den", "Số, ngày văn bản chuyển đơn đến (nếu có)"),
    ("nguoi_dung_don", "Họ tên người đứng đơn (nhiều người: nối bằng dấu phẩy)"),
    ("dia_chi_nguoi_dung_don", "Địa chỉ người đứng đơn thứ nhất"),
    ("so_dien_thoai", "Số điện thoại người đứng đơn thứ nhất"),
    ("so_nguoi", "Số người đứng đơn"),
    ("nguoi_dai_dien", "Người đại diện (đơn nhiều người)"),
    ("loai_don", "Phân loại đơn, VD: Khiếu nại"),
    ("loai_don_thuong", "Phân loại đơn (chữ thường), VD: khiếu nại"),
    ("noi_dung", "Tóm tắt nội dung đơn"),
    ("linh_vuc", "Lĩnh vực"),
    ("du_an", "Dự án liên quan"),
    ("co_quan_tham_quyen", "Cơ quan, người có thẩm quyền giải quyết (hướng dẫn, chuyển đơn)"),
    ("ly_do", "Lý do (không thụ lý, trả đơn, lưu đơn…)"),
    ("ngay_thu_ly", "Ngày thụ lý"),
    ("han_giai_quyet", "Hạn giải quyết (dd/mm/yyyy)"),
    ("thoi_han_giai_quyet", "Thời hạn giải quyết, VD: 30 ngày kể từ ngày thụ lý"),
    ("can_cu", "Căn cứ pháp lý về thời hạn theo cấu hình"),
    ("nguoi_xu_ly", "Người được giao xử lý"),
    ("chuc_vu_nguoi_ky", "Chức vụ người ký (chữ in hoa)"),
    ("nguoi_ky", "Họ tên người ký"),
    ("ds_nguoi_dung_don", "Bảng lặp người đứng đơn: đặt {{#ds_nguoi_dung_don}}…{{/ds_nguoi_dung_don}} trong một dòng bảng; trường: stt, ho_ten, dia_chi, so_dien_thoai"),
];

fn upper(s: &str) -> String {
    s.to_uppercase()
}

// ───────────────────────────── tiện ích kho tệp, cấu hình ─────────────────────────────
fn upload_dir() -> PathBuf {
    PathBuf::from(std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string()))
}

/// `ctx.files.absPath(f)` của Node: đọc buffer tệp theo `files.stored_path`.
async fn read_file_buf(db: &SqlitePool, file_id: i64) -> Option<Vec<u8>> {
    let f = one(db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &[P::I(file_id)]).await?;
    let stored = s(&f, "stored_path");
    if stored.is_empty() || stored.contains("..") {
        return None;
    }
    tokio::fs::read(upload_dir().join(&stored)).await.ok()
}

/// `ctx.settings.get(key, def)` — giá trị `settings` (JSON) hoặc `def` nếu KHÔNG có khóa.
async fn setting(db: &SqlitePool, key: &str, def: &str) -> String {
    match one(db, "SELECT value FROM settings WHERE key = ?", &[p_s(key)]).await {
        Some(r) => match serde_json::from_str::<Value>(&s(&r, "value")) {
            Ok(Value::String(x)) => x,
            Ok(Value::Null) => String::new(),
            Ok(o) => o.to_string(),
            Err(_) => s(&r, "value"),
        },
        None => def.to_string(),
    }
}

/// `rbac.directorId()` của Node: `settings['org.director_user_id']`, mặc định người có vai trò `director` đầu tiên.
async fn director_id(db: &SqlitePool) -> Option<i64> {
    if let Some(r) = one(db, "SELECT value FROM settings WHERE key = 'org.director_user_id'", &[]).await {
        let raw = s(&r, "value");
        if let Some(id) = serde_json::from_str::<Value>(&raw).ok().and_then(|v| v.as_i64()).filter(|x| *x != 0) {
            return Some(id);
        }
    }
    one(
        db,
        "SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id \
         WHERE r.code = 'director' AND u.status = 'active' ORDER BY u.id LIMIT 1",
        &[],
    )
    .await
    .map(|r| vi(&r, "user_id"))
}

/// Mẫu .docx mới nhất chưa xóa cho loại `code`.
async fn tpl_row(db: &SqlitePool, code: &str) -> Option<Value> {
    one(db, "SELECT * FROM ct_templates WHERE code = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1", &[p_s(code)]).await
}

/// Tệp đính kèm .docx (filename* UTF-8) — khớp cách Node đặt header.
fn send_docx(name: &str, bytes: Vec<u8>) -> Response {
    let encoded: String = name
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    (
        [
            (header::CONTENT_TYPE, DOCX_MIME.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{encoded}")),
        ],
        bytes,
    )
        .into_response()
}

// ───────────────────────────── tùy chọn in (docOpts) ─────────────────────────────
struct DocOpts {
    doc_no: String,
    doc_date: Option<String>,
    to_org: String,
    reason: String,
    signer_title: String,
    signer_name: String,
}
fn doc_opts(q: &HashMap<String, String>) -> DocOpts {
    let g = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    DocOpts {
        doc_no: cut(g("doc_no"), 100),
        doc_date: if is_ymd(g("doc_date")) { Some(g("doc_date").to_string()) } else { None },
        to_org: cut(g("to_org"), 300),
        reason: cut(g("reason"), 2000),
        signer_title: cut(g("signer_title"), 100),
        signer_name: cut(g("signer_name"), 100),
    }
}

// ───────────────────────────── dữ liệu điền mẫu (khớp docs.js buildVars) ─────────────────────────────
/// `p`: đơn (ĐÃ kiểm quyền xem). `people`: người đứng đơn RAW (chưa che) — hàm này tự che theo `identity_visible`.
/// KHÔNG xuất số CCCD trong bất kỳ trường hợp nào.
async fn build_vars(db: &SqlitePool, u: &User, p: &Value, people: &[Value], kind: &str, opts: &DocOpts) -> Value {
    let c = cfg(db).await;
    let cal = Cal::load(db).await;
    let d = cut(opts.doc_date.as_deref().unwrap_or(&today()), 10);
    let visible = identity_visible(u, p);
    let names: Vec<String> = if visible { people.iter().filter_map(|x| so(x, "full_name")).collect() } else { vec![SECRET.to_string()] };
    let first = people.first().cloned().unwrap_or_else(|| json!({}));
    let t = type_cfg(&c, p);
    let signer_id = director_id(db).await;
    let org_name = setting(db, "org.name", platform_core::cau_hinh::TEN_CO_QUAN_MAC_DINH).await;
    let reps: Vec<String> = people.iter().filter(|x| truthy(x, "is_representative")).map(|x| s(x, "full_name")).collect();

    // số, ký hiệu văn bản
    // Ký hiệu cơ quan: cấu hình Tiếp công dân → thiết lập `org.doc_symbol` → mặc định của Ban.
    // Cơ quan khác chỉ cần đặt `org.doc_symbol`, không phải sửa mã.
    let doc_symbol = {
        let ds = s(&c, "doc_symbol");
        if ds.is_empty() { setting(db, "org.doc_symbol", "BQLDA").await } else { ds }
    };
    let so_van_ban = if opts.doc_no.is_empty() {
        format!("     /{}-{}", if kind == "accept" || kind == "reject" { "TB" } else { "PC" }, doc_symbol)
    } else {
        opts.doc_no.clone()
    };
    // Nơi ký văn bản: `cfg()` đã xếp cấu hình Tiếp công dân → `org.place` → mặc định.
    let place = s(&c, "place");
    let (ngay, thang, nam) = if d.len() >= 10 { (d[8..10].to_string(), d[5..7].to_string(), d[0..4].to_string()) } else { (String::new(), String::new(), String::new()) };

    // số, ngày văn bản chuyển đơn đến
    let svbcd = {
        let mut parts: Vec<String> = vec![];
        if let Some(n) = so(p, "source_doc_no") { parts.push(n); }
        if let Some(dt) = so(p, "source_doc_date") { parts.push(format!("ngày {}", fmt_vn(&dt))); }
        parts.join(" ")
    };

    let loai_don = if s(p, "category") == "khieu_nai" && num_of(p, "complaint_round") == 2 {
        "Khiếu nại lần hai".to_string()
    } else {
        lab(&CATEGORY, &s(p, "category"))
    };

    // ngày thụ lý / hạn giải quyết
    let ngay_thu_ly_src = so(p, "accepted_date").unwrap_or_else(|| if kind == "accept" { d.clone() } else { String::new() });
    let accepted_for_resolve = so(p, "accepted_date").unwrap_or_else(|| d.clone());
    let han_src = so(p, "resolve_due").or_else(|| if kind == "accept" { resolve_due(&cal, &c, p, &accepted_for_resolve, None) } else { None }).unwrap_or_default();

    let (resolve_days, complex_days, resolve_unit) = (num_of(&t, "resolve_days"), num_of(&t, "complex_days"), s(&t, "resolve_unit"));
    let thoi_han = if complex_days != 0 {
        format!("{} {} kể từ ngày thụ lý; vụ việc phức tạp không quá {} {}", resolve_days, unit_label(&resolve_unit), complex_days, unit_label(&resolve_unit))
    } else {
        format!("{} {} kể từ ngày thụ lý", resolve_days, unit_label(&resolve_unit))
    };

    let signer_title = { let st = if opts.signer_title.is_empty() { s(&c, "signer_title") } else { opts.signer_title.clone() }; if st.is_empty() { "GIÁM ĐỐC".to_string() } else { st } };
    let nguoi_ky = {
        if !opts.signer_name.is_empty() {
            opts.signer_name.clone()
        } else {
            let cn = s(&c, "signer_name");
            if cn.is_empty() { user_name(db, signer_id).await } else { cn }
        }
    };

    let ds_src: Vec<Value> = if visible { people.to_vec() } else { vec![json!({ "full_name": SECRET })] };
    let ds_nguoi_dung_don: Vec<Value> = ds_src
        .iter()
        .enumerate()
        .map(|(i, x)| {
            json!({
                "stt": i + 1,
                "ho_ten": s(x, "full_name"),
                "dia_chi": if visible { s(x, "address") } else { String::new() },
                "so_dien_thoai": if visible { s(x, "phone") } else { String::new() },
            })
        })
        .collect();

    let categories: Vec<String> = jv(p, "categories", json!([]))
        .as_array()
        .map(|a| a.iter().filter_map(|c| c.as_str()).map(|k| lab(&CATEGORY, k)).filter(|x| !x.is_empty()).collect())
        .unwrap_or_default();

    let so_nguoi = {
        let gs = num_of(p, "group_size");
        if gs > 0 { gs } else if !people.is_empty() { people.len() as i64 } else { 1 }
    };
    let round = { let r = num_of(p, "complaint_round"); if r == 0 { 1 } else { r } };

    // Dựng bằng Map (tránh `json!` quá lớn vượt recursion_limit của crate).
    let mut m = Map::new();
    set(&mut m, "co_quan_chu_quan", upper(&setting(db, "org.parent", platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await));
    set(&mut m, "ten_co_quan", upper(&org_name));
    set(&mut m, "ten_co_quan_thuong", org_name);
    set(&mut m, "dia_chi_co_quan", setting(db, "org.address", "").await);
    set(&mut m, "dien_thoai_co_quan", setting(db, "org.phone", "").await);
    set(&mut m, "so_van_ban", so_van_ban);
    set(&mut m, "ngay", ngay.clone());
    set(&mut m, "thang", thang.clone());
    set(&mut m, "nam", nam.clone());
    set(&mut m, "dia_danh_ngay", format!("{}, ngày {} tháng {} năm {}", place, ngay, thang, nam));
    set(&mut m, "ma_don", s(p, "code"));
    set(&mut m, "ma_tra_cuu", if truthy(&c, "public_lookup") { s(p, "lookup_code") } else { String::new() });
    set(&mut m, "ngay_nhan_don", fmt_vn(&s(p, "received_date")));
    set(&mut m, "nguon_don", lab(&SOURCE, &s(p, "source")));
    set(&mut m, "co_quan_chuyen_den", s(p, "source_org"));
    set(&mut m, "so_van_ban_chuyen_den", svbcd);
    set(&mut m, "nguoi_dung_don", names.join(", "));
    set(&mut m, "dia_chi_nguoi_dung_don", if visible { s(&first, "address") } else { SECRET.to_string() });
    set(&mut m, "so_dien_thoai", if visible { s(&first, "phone") } else { String::new() });
    set(&mut m, "so_nguoi", so_nguoi.to_string());
    set(&mut m, "nguoi_dai_dien", if visible { reps.join(", ") } else if reps.is_empty() { String::new() } else { SECRET.to_string() });
    set(&mut m, "loai_don", loai_don);
    set(&mut m, "loai_don_thuong", type_label_of(p));
    set(&mut m, "noi_dung", s(p, "summary"));
    set(&mut m, "linh_vuc", s(p, "field"));
    set(&mut m, "du_an", s(p, "project_name"));
    set(&mut m, "co_quan_tham_quyen", if !opts.to_org.is_empty() { opts.to_org.clone() } else { so(p, "close_to_org").or_else(|| so(p, "authority_org")).unwrap_or_default() });
    set(&mut m, "ly_do", if !opts.reason.is_empty() { opts.reason.clone() } else { s(p, "close_reason") });
    set(&mut m, "ngay_thu_ly", fmt_vn(&ngay_thu_ly_src));
    set(&mut m, "han_giai_quyet", fmt_vn(&han_src));
    set(&mut m, "thoi_han_giai_quyet", thoi_han);
    set(&mut m, "can_cu", s(&t, "basis"));
    set(&mut m, "nguoi_xu_ly", user_name(db, io(p, "handler_id")).await);
    set(&mut m, "chuc_vu_nguoi_ky", upper(&signer_title));
    set(&mut m, "nguoi_ky", nguoi_ky);
    set(&mut m, "ds_nguoi_dung_don", Value::Array(ds_nguoi_dung_don));
    set(&mut m, "_multi", truthy(p, "is_multi"));
    set(&mut m, "_categories", Value::Array(categories.into_iter().map(Value::String).collect()));
    set(&mut m, "_secret", !visible);
    set(&mut m, "_kind", kind.to_string());
    set(&mut m, "_category", s(p, "category"));
    set(&mut m, "_round", round);
    Value::Object(m)
}

// ───────────────────────────── mẫu .docx gốc (NĐ 30/2020/NĐ-CP) — khớp docs.js ─────────────────────────────
fn xe(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
#[derive(Clone, Copy)]
struct RunOpt {
    b: bool,
    i: bool,
    sz: i64,
    u: bool,
}
impl Default for RunOpt {
    fn default() -> Self {
        RunOpt { b: false, i: false, sz: 28, u: false }
    }
}
fn run_xml(text: &str, o: RunOpt) -> String {
    format!(
        "<w:r><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:cs=\"Times New Roman\"/>{}{}{}<w:sz w:val=\"{}\"/><w:szCs w:val=\"{}\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r>",
        if o.b { "<w:b/>" } else { "" },
        if o.i { "<w:i/>" } else { "" },
        if o.u { "<w:u w:val=\"single\"/>" } else { "" },
        o.sz,
        o.sz,
        xe(text)
    )
}
#[derive(Clone, Copy)]
struct ParaOpt {
    align: &'static str,
    indent: bool,
    after: i64,
    before: i64,
}
impl Default for ParaOpt {
    fn default() -> Self {
        ParaOpt { align: "both", indent: false, after: 60, before: 0 }
    }
}
/// Một đoạn với các run (mỗi run tự cho opt riêng).
fn para_runs(runs: &[(&str, RunOpt)], o: ParaOpt) -> String {
    let body: String = runs.iter().map(|(t, ro)| run_xml(t, *ro)).collect();
    format!(
        "<w:p><w:pPr><w:spacing w:before=\"{}\" w:after=\"{}\" w:line=\"300\" w:lineRule=\"auto\"/>{}<w:jc w:val=\"{}\"/></w:pPr>{}</w:p>",
        o.before,
        o.after,
        if o.indent { "<w:ind w:firstLine=\"567\"/>" } else { "" },
        o.align,
        body
    )
}
/// Đoạn 1 run mặc định (sz 28).
fn para_text(text: &str, o: ParaOpt) -> String {
    para_runs(&[(text, RunOpt::default())], o)
}
fn cell(content: &str, width: i64) -> String {
    format!("<w:tc><w:tcPr><w:tcW w:w=\"{width}\" w:type=\"dxa\"/></w:tcPr>{content}</w:tc>")
}
fn table2(left: &str, right: &str, w1: i64, w2: i64) -> String {
    format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"{tot}\" w:type=\"dxa\"/><w:tblLayout w:type=\"fixed\"/><w:tblBorders><w:top w:val=\"nil\"/><w:left w:val=\"nil\"/><w:bottom w:val=\"nil\"/><w:right w:val=\"nil\"/><w:insideH w:val=\"nil\"/><w:insideV w:val=\"nil\"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w=\"{w1}\"/><w:gridCol w:w=\"{w2}\"/></w:tblGrid><w:tr>{lc}{rc}</w:tr></w:tbl>",
        tot = w1 + w2,
        lc = cell(left, w1),
        rc = cell(right, w2),
    )
}

struct Body {
    title: &'static str,
    sub: Option<&'static str>,
    to: &'static str,
    lines: Vec<String>,
    recipients: Vec<&'static str>,
}
fn body_of(kind: &str) -> Option<Body> {
    // P: đoạn thụt đầu dòng (indent), sz mặc định 28.
    let p = |t: &str| para_text(t, ParaOpt { indent: true, ..Default::default() });
    match kind {
        "guide" => Some(Body {
            title: "PHIẾU HƯỚNG DẪN",
            sub: None,
            to: "Ông (bà) {{nguoi_dung_don}}",
            lines: vec![
                p("Địa chỉ: {{dia_chi_nguoi_dung_don}}."),
                p("Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) (số vào sổ {{ma_don}}), nội dung: {{noi_dung}}."),
                p("Sau khi xem xét nội dung đơn, căn cứ quy định của pháp luật, nội dung đơn không thuộc thẩm quyền giải quyết của {{ten_co_quan_thuong}}. Đề nghị ông (bà) gửi đơn đến {{co_quan_tham_quyen}} để được xem xét, giải quyết theo quy định của pháp luật."),
                p("Trường hợp đơn có nhiều nội dung khác nhau, đề nghị ông (bà) tách riêng từng nội dung và gửi đến cơ quan, tổ chức, đơn vị, cá nhân có thẩm quyền giải quyết."),
            ],
            recipients: vec!["Như trên;", "Lưu: VT, HCTH."],
        }),
        "forward" => Some(Body {
            title: "PHIẾU CHUYỂN ĐƠN",
            sub: None,
            to: "{{co_quan_tham_quyen}}",
            lines: vec![
                p("Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) {{nguoi_dung_don}}, địa chỉ: {{dia_chi_nguoi_dung_don}} ({{nguon_don}}; {{co_quan_chuyen_den}} {{so_van_ban_chuyen_den}})."),
                p("Nội dung đơn: {{noi_dung}}."),
                p("Căn cứ quy định của pháp luật, {{ten_co_quan_thuong}} chuyển đơn đến {{co_quan_tham_quyen}} để xem xét, giải quyết theo thẩm quyền và thông báo kết quả cho người gửi đơn theo quy định."),
                p("Kèm theo: đơn và tài liệu có liên quan (nếu có)."),
            ],
            recipients: vec!["Như trên;", "Người gửi đơn (để biết);", "Lưu: VT, HCTH."],
        }),
        "accept" => Some(Body {
            title: "THÔNG BÁO",
            sub: Some("Về việc thụ lý giải quyết đơn {{loai_don_thuong}}"),
            to: "Ông (bà) {{nguoi_dung_don}}",
            lines: vec![
                p("Địa chỉ: {{dia_chi_nguoi_dung_don}}."),
                p("Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) (số vào sổ {{ma_don}}), nội dung: {{noi_dung}}."),
                p("Xét thấy đơn đủ điều kiện thụ lý và thuộc thẩm quyền giải quyết, {{ten_co_quan_thuong}} thông báo đã thụ lý giải quyết đơn kể từ ngày {{ngay_thu_ly}}. Thời hạn giải quyết: {{thoi_han_giai_quyet}} (dự kiến đến ngày {{han_giai_quyet}})."),
                p("Mã tra cứu tình trạng giải quyết đơn: {{ma_tra_cuu}}."),
                p("{{ten_co_quan_thuong}} thông báo để ông (bà) biết."),
            ],
            recipients: vec!["Như trên;", "Cơ quan, đơn vị chuyển đơn (nếu có);", "Lưu: VT, HCTH."],
        }),
        "reject" => Some(Body {
            title: "THÔNG BÁO",
            sub: Some("Về việc không thụ lý giải quyết đơn {{loai_don_thuong}}"),
            to: "Ông (bà) {{nguoi_dung_don}}",
            lines: vec![
                p("Địa chỉ: {{dia_chi_nguoi_dung_don}}."),
                p("Ngày {{ngay_nhan_don}}, {{ten_co_quan_thuong}} nhận được đơn {{loai_don_thuong}} của ông (bà) (số vào sổ {{ma_don}}), nội dung: {{noi_dung}}."),
                p("Qua xem xét, đơn của ông (bà) không đủ điều kiện thụ lý giải quyết với lý do: {{ly_do}}."),
                p("Căn cứ quy định của pháp luật, {{ten_co_quan_thuong}} thông báo không thụ lý giải quyết đơn của ông (bà)."),
            ],
            recipients: vec!["Như trên;", "Cơ quan, đơn vị chuyển đơn (nếu có);", "Lưu: VT, HCTH."],
        }),
        _ => None,
    }
}

/// Tạo .docx mẫu gốc có biến {{...}} cho loại văn bản (None nếu loại không có mẫu gốc).
fn default_docx(kind: &str) -> Option<Vec<u8>> {
    let b = body_of(kind)?;
    let ctr = ParaOpt { align: "center", after: 0, ..Default::default() };
    let left = para_runs(&[("{{co_quan_chu_quan}}", RunOpt { sz: 26, ..Default::default() })], ctr)
        + &para_runs(&[("{{ten_co_quan}}", RunOpt { b: true, sz: 26, ..Default::default() })], ctr)
        + &para_runs(&[("_________", RunOpt { sz: 26, ..Default::default() })], ParaOpt { align: "center", after: 60, ..Default::default() })
        + &para_runs(&[("Số: {{so_van_ban}}", RunOpt { sz: 26, ..Default::default() })], ctr);
    let right = para_runs(&[("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", RunOpt { b: true, sz: 26, ..Default::default() })], ctr)
        + &para_runs(&[("Độc lập - Tự do - Hạnh phúc", RunOpt { b: true, sz: 28, ..Default::default() })], ctr)
        + &para_runs(&[("_______________________", RunOpt { sz: 26, ..Default::default() })], ParaOpt { align: "center", after: 60, ..Default::default() })
        + &para_runs(&[("{{dia_danh_ngay}}", RunOpt { i: true, sz: 28, ..Default::default() })], ctr);
    let sign = para_runs(&[("{{chuc_vu_nguoi_ky}}", RunOpt { b: true, sz: 28, ..Default::default() })], ParaOpt { align: "center", after: 1400, ..Default::default() })
        + &para_runs(&[("{{nguoi_ky}}", RunOpt { b: true, sz: 28, ..Default::default() })], ctr);
    let recv = para_runs(&[("Nơi nhận:", RunOpt { b: true, i: true, sz: 24, ..Default::default() })], ParaOpt { align: "left", after: 0, ..Default::default() })
        + &b.recipients.iter().map(|x| para_runs(&[(&format!("- {x}"), RunOpt { sz: 22, ..Default::default() })], ParaOpt { align: "left", after: 0, ..Default::default() })).collect::<String>();
    let mut body = String::new();
    body.push_str(&table2(&left, &right, 3800, 5600));
    body.push_str(&para_runs(&[(b.title, RunOpt { b: true, sz: 28, ..Default::default() })], ParaOpt { align: "center", before: 360, after: 0, ..Default::default() }));
    if let Some(sub) = b.sub {
        body.push_str(&para_runs(&[(sub, RunOpt { b: true, sz: 28, ..Default::default() })], ctr));
    }
    body.push_str(&para_runs(&[("_________", RunOpt { sz: 28, ..Default::default() })], ParaOpt { align: "center", after: 240, ..Default::default() }));
    body.push_str(&para_runs(&[("Kính gửi: ", RunOpt { sz: 28, ..Default::default() }), (b.to, RunOpt { sz: 28, ..Default::default() })], ParaOpt { align: "center", after: 240, ..Default::default() }));
    for l in &b.lines {
        body.push_str(l);
    }
    body.push_str(&para_text("", ParaOpt { after: 120, ..Default::default() }));
    body.push_str(&table2(&recv, &sign, 4300, 5100));

    let doc = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"851\" w:bottom=\"1134\" w:left=\"1701\" w:header=\"567\" w:footer=\"567\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"
    );
    Some(build_zip(&[
        ("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>".to_string()),
        ("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>".to_string()),
        ("word/document.xml", doc),
    ]))
}

fn build_zip(entries: &[(&str, String)]) -> Vec<u8> {
    use std::io::Write;
    let mut zw = zip::ZipWriter::new(std::io::Cursor::new(Vec::<u8>::new()));
    let opts: zip::write::FileOptions<'_, ()> = zip::write::FileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in entries {
        zw.start_file(*name, opts).ok();
        zw.write_all(data.as_bytes()).ok();
    }
    zw.finish().map(|c| c.into_inner()).unwrap_or_default()
}

// ───────────────────────────── multipart (POST /templates) ─────────────────────────────
struct UploadPart {
    filename: String,
    data: Vec<u8>,
}
fn find_sub(hay: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from > hay.len() {
        return None;
    }
    hay[from..].windows(needle.len()).position(|w| w == needle).map(|p| p + from)
}
fn boundary_of(ct: &str) -> Option<String> {
    let lower = ct.to_ascii_lowercase();
    if !lower.starts_with("multipart/form-data") {
        return None;
    }
    let pos = lower.find("boundary=")? + "boundary=".len();
    let raw = ct[pos..].trim();
    let raw = raw.split(';').next().unwrap_or(raw).trim().trim_matches('"');
    (!raw.is_empty()).then(|| raw.to_string())
}
fn attr(line: &str, key: &str) -> Option<String> {
    let pat = format!("{key}=\"");
    let start = line.find(&pat)? + pat.len();
    let rest = &line[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}
/// Phân tích body multipart → (trường text, phần tệp `name="file"`).
fn parse_multipart(body: &[u8], boundary: &str) -> (HashMap<String, String>, Option<UploadPart>) {
    let delim = format!("--{boundary}");
    let d = delim.as_bytes();
    let mut positions = vec![];
    let mut i = 0;
    while let Some(p) = find_sub(body, d, i) {
        positions.push(p);
        i = p + d.len();
    }
    let mut fields = HashMap::new();
    let mut file = None;
    for w in positions.windows(2) {
        let (a, b) = (w[0], w[1]);
        let mut p = a + d.len();
        if body.get(p..p + 2) == Some(b"--") {
            break;
        }
        if body.get(p..p + 2) == Some(b"\r\n") {
            p += 2;
        }
        let mut seg = &body[p..b];
        if seg.ends_with(b"\r\n") {
            seg = &seg[..seg.len() - 2];
        }
        let Some(hdr_end) = find_sub(seg, b"\r\n\r\n", 0) else { continue };
        let headers = String::from_utf8_lossy(&seg[..hdr_end]);
        let content = &seg[hdr_end + 4..];
        let (mut name, mut filename) = (None, None);
        for line in headers.split("\r\n") {
            let l = line.trim();
            if l.to_ascii_lowercase().starts_with("content-disposition:") {
                name = attr(l, "name");
                filename = attr(l, "filename");
            }
        }
        match (name.as_deref(), filename) {
            (Some("file"), Some(fname)) if !fname.is_empty() => file = Some(UploadPart { filename: fname, data: content.to_vec() }),
            (Some(n), None) => {
                fields.insert(n.to_string(), String::from_utf8_lossy(content).to_string());
            }
            _ => {}
        }
    }
    (fields, file)
}

// ───────────────────────────── handlers: VĂN BẢN MẪU ─────────────────────────────
/// GET /templates — danh sách mẫu + biến trích được + biến lạ (không thuộc VARS). Bất kỳ ai đăng nhập.
pub(super) async fn templates_list(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser) -> Out {
    let known: HashSet<&str> = VARS.iter().map(|v| v.0).collect();
    let extra: HashSet<&str> = ["stt", "ho_ten", "dia_chi", "so_dien_thoai"].into_iter().collect();
    let rows = all(
        &db,
        "SELECT t.*, f.original_name, f.size, u.full_name AS updated_by_name FROM ct_templates t LEFT JOIN files f ON f.id = t.file_id \
         LEFT JOIN users u ON u.id = t.created_by WHERE t.deleted_at IS NULL ORDER BY t.code",
        &[],
    )
    .await;
    let mut items = vec![];
    for t in rows {
        let vars = match read_file_buf(&db, vi(&t, "file_id")).await {
            Some(buf) => crate::requests::docx::placeholders(&buf).unwrap_or_default(),
            None => vec![],
        };
        let mut unknown: Vec<String> = vec![];
        for v in &vars {
            let base = v.trim_start_matches(['#', '/']).split('.').next().unwrap_or("");
            if !known.contains(base) && !extra.contains(base) && !unknown.iter().any(|x| x == base) {
                unknown.push(base.to_string());
            }
        }
        let mut o = t.as_object().cloned().unwrap_or_default();
        o.insert("vars".into(), json!(vars));
        o.insert("unknown".into(), json!(unknown));
        items.push(Value::Object(o));
    }
    ok(json!({ "kinds": *TEMPLATE_KIND, "can_manage": super::rest::cfg_admin(&u), "items": items }))
}

/// GET /templates/vars — danh sách biến cho trang quản trị.
pub(super) async fn templates_vars(Extension(CitizenService { db }): Svc, AuthUser(_u): AuthUser) -> Out {
    ok(json!(variables(&db).await))
}

/// Danh sách biến; ví dụ của cơ quan chủ quản lấy theo thiết lập.
async fn variables(db: &SqlitePool) -> Vec<Value> {
    let parent = upper(&setting(db, "org.parent", platform_core::cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await);
    VARS.iter()
        .map(|(k, l)| {
            let l = if *k == "co_quan_chu_quan" { format!("{l}, VD: {parent}") } else { l.to_string() };
            json!({ "key": k, "label": l })
        })
        .collect()
}

/// GET /templates/default/{kind} — tải mẫu gốc có biến.
pub(super) async fn template_default(AuthUser(_u): AuthUser, Path(kind): Path<String>) -> Out {
    match default_docx(&kind) {
        Some(buf) => Ok(send_docx(&format!("mau-goc-{kind}.docx"), buf)),
        None => Err(not_found("Không có mẫu gốc cho loại văn bản này")),
    }
}

/// POST /templates — tải mẫu .docx (multipart). Chỉ người quản lý công tác tiếp công dân.
pub(super) async fn template_create(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, h: HeaderMap, body: Bytes) -> Out {
    guard_csrf(&h)?;
    need(super::rest::cfg_admin(&u), "Chỉ người quản lý công tác tiếp công dân được tải mẫu văn bản")?;
    let ct = h.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let boundary = boundary_of(ct).ok_or_else(|| bad("Yêu cầu tải mẫu không hợp lệ (thiếu multipart/form-data)"))?;
    let (fields, file) = parse_multipart(&body, &boundary);
    let code = fields.get("code").cloned().unwrap_or_default();
    if !has_key(&TEMPLATE_KIND, &code) {
        return Err(bad("Loại văn bản không hợp lệ"));
    }
    let Some(part) = file else { return Err(bad("Chọn tệp mẫu .docx")) };
    if !part.filename.to_lowercase().ends_with(".docx") {
        return Err(bad("Mẫu văn bản phải là tệp Word .docx"));
    }
    let vars = crate::requests::docx::placeholders(&part.data).map_err(|_| bad("Tệp .docx không đọc được"))?;

    // ghi đĩa (khớp core/files.js register)
    let dir_rel = { let t = today(); format!("{}/{}", &t[0..4], &t[5..7]) };
    let dir = upload_dir().join(&dir_rel);
    if std::fs::create_dir_all(&dir).is_err() {
        return Err(fail(StatusCode::INTERNAL_SERVER_ERROR, "Không ghi được tệp lên máy chủ"));
    }
    let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let mut rnd = [0u8; 8];
    let _ = getrandom::fill(&mut rnd);
    let fname = format!("{ts}-{}", rnd.iter().map(|b| format!("{b:02x}")).collect::<String>());
    let rel = format!("{dir_rel}/{fname}");
    if std::fs::write(dir.join(&fname), &part.data).is_err() {
        return Err(fail(StatusCode::INTERNAL_SERVER_ERROR, "Không ghi được tệp lên máy chủ"));
    }
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(&part.data);
    let sha = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect::<String>();
    let fid = insert_id(
        &db,
        "INSERT INTO files (original_name, stored_path, mime, size, sha256, uploaded_by, entity, entity_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        &[
            P::S(cut(&part.filename, 255)),
            p_s(&rel),
            p_s(DOCX_MIME),
            P::I(part.data.len() as i64),
            p_s(&sha),
            P::I(u.id),
            p_s("citizen_template"),
            P::N,
            P::S(now()),
        ],
    )
    .await?;

    let t = now();
    let name = {
        let n = fields.get("name").map(|x| x.as_str()).unwrap_or("");
        let n = if n.is_empty() { lab(&TEMPLATE_KIND, &code) } else { n.to_string() };
        cut(&n, 300)
    };
    // soft-delete mẫu cũ cùng loại, chèn mẫu mới
    run(&db, "UPDATE ct_templates SET deleted_at = ? WHERE code = ? AND deleted_at IS NULL", &[p_s(&t), p_s(&code)]).await?;
    let tid = insert_id(
        &db,
        "INSERT INTO ct_templates (code, name, file_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        &[p_s(&code), P::S(name), P::I(fid), P::I(u.id), p_s(&t), p_s(&t)],
    )
    .await?;
    run(&db, "UPDATE files SET entity = 'citizen_template', entity_id = ? WHERE id = ?", &[P::I(tid), P::I(fid)]).await?;
    audit(&db, u.id, "citizen.template.upload", "citizen_template", Some(tid), &format!("Tải mẫu văn bản: {}", lab(&TEMPLATE_KIND, &code))).await;
    ok(json!({ "id": tid, "vars": vars }))
}

/// GET /templates/{tid}/download — tải mẫu đã lưu.
pub(super) async fn template_download(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(tid): Path<String>) -> Out {
    need(super::rest::cfg_admin(&u) || can_see_all(&u) || can_handle(&u), NO_PERM)?;
    let id = super::schedules::id_of(&tid)?;
    let t = one(&db, "SELECT * FROM ct_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy mẫu"))?;
    let buf = read_file_buf(&db, vi(&t, "file_id")).await.ok_or_else(|| not_found("Tệp mẫu đã bị mất"))?;
    Ok(send_docx(&format!("mau-{}.docx", s(&t, "code")), buf))
}

/// DELETE /templates/{tid} — xóa mẫu (soft). Chỉ người quản lý.
pub(super) async fn template_delete(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path(tid): Path<String>, h: HeaderMap) -> Out {
    guard_csrf(&h)?;
    need(super::rest::cfg_admin(&u), "Chỉ người quản lý công tác tiếp công dân được xóa mẫu văn bản")?;
    let id = super::schedules::id_of(&tid)?;
    let t = one(&db, "SELECT * FROM ct_templates WHERE id = ? AND deleted_at IS NULL", &[P::I(id)]).await.ok_or_else(|| not_found("Không tìm thấy mẫu"))?;
    run(&db, "UPDATE ct_templates SET deleted_at = ? WHERE id = ?", &[p_s(&now()), P::I(id)]).await?;
    let kind_label = { let l = lab(&TEMPLATE_KIND, &s(&t, "code")); if l.is_empty() { s(&t, "code") } else { l } };
    audit(&db, u.id, "citizen.template.delete", "citizen_template", Some(id), &format!("Xóa mẫu văn bản: {kind_label}")).await;
    ok(json!({ "ok": true }))
}

// ───────────────────────────── handlers: VĂN BẢN TỪ ĐƠN ─────────────────────────────
/// Kiểm quyền lập văn bản cho đơn: xem được + (xử lý được HOẶC tiếp nhận) + loại hợp lệ.
async fn doc_petition(db: &SqlitePool, u: &User, id: &str, kind: &str) -> R<Value> {
    let id = super::schedules::id_of(id)?;
    let p = get_petition(db, id).await.ok_or_else(|| not_found("Không tìm thấy đơn"))?;
    need(can_view_petition(u, &p), "Bạn không có quyền xem đơn này")?;
    need(can_work_petition(u, &p) || can_receive(u), "Bạn không có quyền lập văn bản cho đơn này")?;
    if !has_key(&TEMPLATE_KIND, kind) {
        return Err(not_found("Loại văn bản không hợp lệ"));
    }
    Ok(p)
}

/// GET /petitions/{id}/docdata/{kind} — JSON dữ liệu điền (CCCD KHÔNG xuất; danh tính che theo quyền).
pub(super) async fn docdata(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path((id, kind)): Path<(String, String)>, Query(q): Q) -> Out {
    let p = doc_petition(&db, &u, &id, &kind).await?;
    let people = petitioners_of(&db, vi(&p, "id")).await;
    let vars = build_vars(&db, &u, &p, &people, &kind, &doc_opts(&q)).await;
    let has_docx = tpl_row(&db, &kind).await.is_some();
    ok(json!({ "vars": vars, "has_docx": has_docx }))
}

/// GET /petitions/{id}/docx/{kind} — tệp .docx đã điền từ mẫu đã tải lên.
pub(super) async fn docx(Extension(CitizenService { db }): Svc, AuthUser(u): AuthUser, Path((id, kind)): Path<(String, String)>, Query(q): Q) -> Out {
    let p = doc_petition(&db, &u, &id, &kind).await?;
    let t = tpl_row(&db, &kind).await.ok_or_else(|| not_found("Chưa có mẫu .docx cho loại văn bản này, dùng mẫu in mặc định"))?;
    let buf = read_file_buf(&db, vi(&t, "file_id")).await.ok_or_else(|| not_found("Tệp mẫu đã bị mất"))?;
    let people = petitioners_of(&db, vi(&p, "id")).await;
    let vars = build_vars(&db, &u, &p, &people, &kind, &doc_opts(&q)).await;
    let out = crate::docx_template::render_docx(&buf, &vars).map_err(|e| bad(format!("Không điền được mẫu: {e}")))?;
    let kind_label = lab(&TEMPLATE_KIND, &kind);
    let short = kind_label.split(" (").next().unwrap_or(&kind_label).to_lowercase();
    hist(&db, "petition", vi(&p, "id"), Some(u.id), "document", &format!("lập {short} từ mẫu Word")).await;
    audit(&db, u.id, "citizen.document", "citizen_petition", Some(vi(&p, "id")), &format!("Đơn {}: lập văn bản {kind}", s(&p, "code"))).await;
    Ok(send_docx(&format!("{kind}-{}.docx", s(&p, "code")), out))
}

#[cfg(test)]
mod tests {
    use super::*;
    use platform_core::User;

    fn user(id: i64, perms: &[&str]) -> User {
        User {
            id,
            username: format!("u{id}"),
            perms: perms.iter().map(|s| s.to_string()).collect(),
            is_admin: false,
            department_id: None,
            is_manager: false,
            managed_dept_ids: vec![],
            direct_report_ids: vec![],
        }
    }

    // Mẫu .docx nhỏ (non-PII) có đủ biến + bảng lặp — để trích biến & render.
    fn tiny_template() -> Vec<u8> {
        let doc = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>\
<w:p><w:r><w:t>Kính gửi: {{nguoi_dung_don}}</w:t></w:r></w:p>\
<w:p><w:r><w:t>Địa chỉ: {{dia_chi_nguoi_dung_don}}; SĐT: {{so_dien_thoai}}</w:t></w:r></w:p>\
<w:p><w:r><w:t>Loại đơn: {{loai_don}} — Người ký: {{nguoi_ky}}</w:t></w:r></w:p>\
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>{{#ds_nguoi_dung_don}}{{stt}}</w:t></w:r></w:p></w:tc>\
<w:tc><w:p><w:r><w:t>{{ho_ten}}{{/ds_nguoi_dung_don}}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>\
</w:body></w:document>";
        build_zip(&[
            ("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>".to_string()),
            ("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>".to_string()),
            ("word/document.xml", doc.to_string()),
        ])
    }

    // đơn + người đứng đơn giả (KHÔNG PII thật)
    fn fake_petition(confidential: bool) -> Value {
        json!({ "id": 1, "code": "DT-2026-0001", "category": "khieu_nai", "complaint_round": 1, "received_date": "2026-01-05",
                "source": "direct", "summary": "Nội dung thử", "confidential": i64::from(confidential), "created_by": 99, "handler_id": 0 })
    }
    fn fake_people() -> Vec<Value> {
        vec![
            json!({ "full_name": "Nguyễn Văn Thử", "id_number": "079000009999", "address": "Số 1 Đường Thử", "phone": "0900000000", "is_representative": 1 }),
            json!({ "full_name": "Trần Thị Thử", "id_number": "079000008888", "address": "Số 2 Đường Thử", "phone": "0911111111", "is_representative": 0 }),
        ]
    }

    #[test]
    fn default_templates_have_expected_placeholders() {
        for kind in ["guide", "forward", "accept", "reject"] {
            let buf = default_docx(kind).expect("có mẫu gốc");
            let keys = crate::requests::docx::placeholders(&buf).expect("đọc được .docx");
            assert!(keys.iter().any(|k| k == "nguoi_dung_don"), "{kind} thiếu nguoi_dung_don");
            assert!(keys.iter().any(|k| k == "ten_co_quan"), "{kind} thiếu ten_co_quan");
            // mọi biến đều thuộc VARS (không có biến lạ)
            let known: HashSet<&str> = VARS.iter().map(|v| v.0).collect();
            for k in &keys {
                let base = k.trim_start_matches(['#', '/']).split('.').next().unwrap_or("");
                assert!(known.contains(base), "{kind}: biến lạ {base}");
            }
        }
        assert!(default_docx("other").is_none());
    }

    #[tokio::test]
    async fn render_fills_all_placeholders_no_cccd() {
        // Không chạm DB: build_vars cần DB -> dựng vars thủ công giống build_vars (đủ cho kiểm render).
        let vars = json!({
            "nguoi_dung_don": "Nguyễn Văn Thử, Trần Thị Thử",
            "dia_chi_nguoi_dung_don": "Số 1 Đường Thử",
            "so_dien_thoai": "0900000000",
            "loai_don": "Khiếu nại",
            "nguoi_ky": "Giám đốc Thử",
            "ds_nguoi_dung_don": [
                { "stt": 1, "ho_ten": "Nguyễn Văn Thử" },
                { "stt": 2, "ho_ten": "Trần Thị Thử" }
            ]
        });
        let tpl = tiny_template();
        let out = crate::docx_template::render_docx(&tpl, &vars).expect("render ok");
        let text = crate::docx_template::docx_text(&out).expect("đọc chữ");
        assert!(!text.contains("{{"), "còn placeholder chưa điền: {text}");
        assert!(text.contains("Nguyễn Văn Thử"));
        assert!(text.contains("Trần Thị Thử"));
        // KHÔNG có số CCCD trong văn bản
        assert!(!text.contains("079000009999") && !text.contains("079000008888"), "CCCD bị lộ: {text}");
    }

    #[test]
    fn placeholders_extract_matches_names() {
        let keys = crate::requests::docx::placeholders(&tiny_template()).expect("ok");
        assert!(keys.contains(&"nguoi_dung_don".to_string()));
        assert!(keys.contains(&"#ds_nguoi_dung_don".to_string()));
        // biến lạ phát hiện đúng: stt/ho_ten là biến trong vòng lặp (coi là đã biết qua extra)
        let known: HashSet<&str> = VARS.iter().map(|v| v.0).collect();
        let extra: HashSet<&str> = ["stt", "ho_ten", "dia_chi", "so_dien_thoai"].into_iter().collect();
        for k in &keys {
            let base = k.trim_start_matches(['#', '/']).split('.').next().unwrap_or("");
            assert!(known.contains(base) || extra.contains(base), "biến lạ ngoài dự kiến: {base}");
        }
    }

    #[test]
    fn visibility_logic_masks_identity() {
        // người tạo đơn thấy danh tính; người khác (đơn mật) không thấy
        let creator = user(99, &[super::super::consts::VIEW]);
        let other = user(5, &[super::super::consts::VIEW]);
        let p = fake_petition(true);
        assert!(identity_visible(&creator, &p));
        assert!(!identity_visible(&other, &p));
        // người có quyền tiếp nhận nhưng không phải tạo -> đơn mật vẫn che (chỉ denunciation/creator mới thấy)
        let officer = user(7, &[super::super::consts::RECEIVE]);
        assert!(!identity_visible(&officer, &p));
        let secret = user(8, &[super::super::consts::SECRET_PERM]);
        assert!(identity_visible(&secret, &p));
    }
}
