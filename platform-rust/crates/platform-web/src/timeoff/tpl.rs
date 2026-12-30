//! timeoff::tpl — MẪU IN ĐƠN .docx: danh sách biến, mẫu gợi ý, CRUD mẫu, in đơn ra .docx.
//! Port nguyên văn `server/modules/timeoff/ext-routes.js` (phần `/templates*`, `/requests/:id/docx`)
//! + `server/modules/timeoff/docx.js` (VARIABLES, buildData, sampleTemplate).
//!
//! Engine điền mẫu dùng CHUNG `crate::docx_template::{render_docx, list_placeholders}`.
//! Kho tệp: đọc theo bảng `files` (UPLOAD_DIR + stored_path) — khớp `server/core/files.js`.
//! Kiểm quyền 2 lớp: per-request (`timeoff.manage` để tải/sửa/xóa mẫu); in đơn theo per-object `can_view`.

use super::fund::Env;
use super::plan::level_name;
use super::req::need_manage;
use super::util::*;
use super::Svc;
use crate::auth::AuthUser;
use crate::meetings::{bad, forbidden, into_resp, not_found, now_str, ok, Out};
use crate::tb;
use axum::extract::{Path, Query};
use axum::http::header;
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::Extension;
use platform_core::cau_hinh;
use serde_json::{json, Value};
use std::collections::HashMap;

type Q = Query<HashMap<String, String>>;
fn e<T>(r: R<T>) -> Result<T, Response> {
    r.map_err(into_resp)
}
const DOCX_MIME: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

fn guard_csrf(h: &HeaderMap) -> Result<(), Response> {
    crate::meetings::guard_csrf(h)
}

// ── Kho tệp (khớp server/core/files.js: UPLOAD_DIR + stored_path) ───────────────────────────────
fn upload_path(stored: &str) -> Option<std::path::PathBuf> {
    if stored.is_empty() || stored.contains("..") {
        return None;
    }
    let base = std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "../data/uploads".to_string());
    Some(std::path::PathBuf::from(base).join(stored))
}

/// Trả về tệp đính kèm .docx (filename* UTF-8) — khớp `sendDocx` của Node.
fn send_docx(name: &str, bytes: Vec<u8>) -> Response {
    let encoded: String = name
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    (
        [
            (header::CONTENT_TYPE, DOCX_MIME.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename*=UTF-8''{encoded}")),
            (header::CACHE_CONTROL, "no-store".to_string()),
        ],
        bytes,
    )
        .into_response()
}

// ── Đọc cấu hình org.* (giá trị có thể là chuỗi JSON hoặc chuỗi thô) ─────────────────────────────
async fn setting(db: &sqlx::SqlitePool, key: &str, default: &str) -> String {
    match one(db, "SELECT value FROM settings WHERE key = ?", &tb![key]).await.ok().flatten() {
        Some(r) => {
            let raw = s_of(&r, "value");
            serde_json::from_str::<Value>(&raw).ok().and_then(|x| x.as_str().map(str::to_string)).unwrap_or(raw)
        }
        None => default.to_string(),
    }
}

// ── Danh sách biến mẫu (khớp docx.js VARIABLES) ─────────────────────────────────────────────────
const VARS: &[(&str, &str, &str)] = &[
    ("so_don", "Số đơn trên hệ thống", "125"),
    ("tieu_de", "Tiêu đề đơn (ĐƠN XIN NGHỈ PHÉP / ĐƠN XIN NGHỈ / GIẤY ĐĂNG KÝ ĐI CÔNG TÁC)", "ĐƠN XIN NGHỈ PHÉP"),
    ("ho_ten", "Họ và tên người làm đơn", "Nguyễn Văn A"),
    ("chuc_vu", "Chức vụ / chức danh", "Chuyên viên"),
    ("phong", "Phòng, đơn vị công tác", "Phòng Hành chính - Tổng hợp"),
    ("loai_nghi", "Tên loại nghỉ / vắng mặt", "Nghỉ phép năm"),
    ("loai_nghi_thuong", "Tên loại viết thường (dùng giữa câu)", "nghỉ phép năm"),
    ("ma_loai", "Mã loại", "PN"),
    ("tu_ngay", "Từ ngày (dd/mm/yyyy)", "15/12/2026"),
    ("den_ngay", "Đến ngày (dd/mm/yyyy)", "16/12/2026"),
    ("tu_buoi", "Buổi bắt đầu", "Cả ngày"),
    ("den_buoi", "Buổi kết thúc", "Buổi sáng"),
    ("tu_gio", "Từ giờ (đơn nghỉ theo giờ)", "08:00"),
    ("den_gio", "Đến giờ (đơn nghỉ theo giờ)", "10:00"),
    ("so_gio", "Số giờ nghỉ (đơn nghỉ theo giờ)", "2"),
    ("thoi_gian", "Thời gian nghỉ diễn đạt bằng lời", "từ ngày 15/12/2026 đến hết ngày 16/12/2026 (buổi sáng)"),
    ("so_ngay", "Số ngày làm việc", "1,5"),
    ("ngay_tro_lai", "Ngày trở lại làm việc", "16/12/2026"),
    ("ly_do", "Lý do / nội dung", "Giải quyết việc gia đình"),
    ("dia_diem", "Địa điểm (đi họp, công tác)", "UBND phường"),
    ("nguoi_ban_giao", "Người nhận bàn giao công việc", "Trần Thị B"),
    ("noi_dung_ban_giao", "Nội dung bàn giao", "Hồ sơ dự án X"),
    ("nghi_dot_xuat", "Nghỉ đột xuất (Có / để trống)", "Có"),
    ("nguoi_duyet", "Người duyệt (người đã duyệt hoặc người được giao duyệt)", "Nguyễn Văn A"),
    ("cap_duyet", "Cấp duyệt", "Phụ trách phòng"),
    ("trang_thai", "Trạng thái đơn", "Đã duyệt"),
    ("ket_qua_duyet", "Kết quả duyệt (Đồng ý / Không đồng ý / để trống)", "Đồng ý"),
    ("y_kien_duyet", "Ý kiến người duyệt", "Đồng ý cho nghỉ"),
    ("ngay_duyet", "Ngày duyệt", "12/12/2026"),
    ("ngay_lam_don", "Ngày làm đơn (dd/mm/yyyy)", "10/12/2026"),
    ("ngay_thang_nam", "Ngày làm đơn dạng “ngày … tháng … năm …”", "ngày 10 tháng 12 năm 2026"),
    ("dia_danh", "Địa danh ghi ngày tháng", "Thành phố Hồ Chí Minh"),
    ("co_quan", "Tên cơ quan", "Tên cơ quan (lấy từ thiết lập org.name)"),
    ("co_quan_in_hoa", "Tên cơ quan (in hoa)", ""),
    ("co_quan_chu_quan", "Cơ quan chủ quản", "Cơ quan chủ quản (lấy từ thiết lập org.parent)"),
    ("co_quan_chu_quan_in_hoa", "Cơ quan chủ quản (in hoa)", ""),
    ("phep_nam_tong", "Tổng số ngày phép năm được nghỉ trong năm", "12"),
    ("phep_nam_da_nghi", "Số ngày phép năm đã nghỉ (đã duyệt)", "3"),
    ("phep_nam_con_lai", "Số ngày phép năm còn lại", "9"),
    ("nghi_bu_con_lai", "Số ngày nghỉ bù còn lại", "0,5"),
    ("tru_quy", "Đơn trừ vào quỹ nào", "Phép năm 2026: 1,5 ngày"),
    ("#ds_ngay", "Bảng lặp các ngày nghỉ (đặt trong một dòng bảng; trong dòng dùng {{stt}}, {{ngay}}, {{thu}}, {{buoi}}, {{so_ngay}}; kết thúc bằng {{/ds_ngay}})", ""),
];

const SYNTAX: &str = "Biến viết trong hai dấu ngoặc nhọn, ví dụ {{ho_ten}}. Bảng lặp: đặt {{#ds_ngay}} ở ô đầu và {{/ds_ngay}} ở ô cuối của CÙNG MỘT dòng bảng.";

// ── Định dạng (khớp docx.js) ────────────────────────────────────────────────────────────────────
const WEEKDAYS: [&str; 7] = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
fn part_name(p: &str) -> &'static str {
    match p {
        "am" => "Buổi sáng",
        "pm" => "Buổi chiều",
        "full" => "Cả ngày",
        _ => "",
    }
}
fn part_words(p: &str) -> &'static str {
    match p {
        "am" => " (buổi sáng)",
        "pm" => " (buổi chiều)",
        _ => "",
    }
}
fn date_words(s: &str) -> String {
    let d = &s[..s.len().min(10)];
    if d.len() < 10 { String::new() } else { format!("ngày {} tháng {} năm {}", &d[8..10], &d[5..7], &d[0..4]) }
}
fn range_words(r: &Value) -> String {
    let (fd, td) = (s_of(r, "from_date"), s_of(r, "to_date"));
    let (fp, tp) = (s_of(r, "from_part"), s_of(r, "to_part"));
    if s_of(r, "unit") == "hour" {
        return format!("ngày {}, từ {} đến {}", fmt_d(&fd), s_of(r, "from_time"), s_of(r, "to_time"));
    }
    if fd == td {
        if fp == tp && fp != "full" {
            return format!("{} ngày {}", if fp == "am" { "buổi sáng" } else { "buổi chiều" }, fmt_d(&fd));
        }
        return format!("ngày {}", fmt_d(&fd));
    }
    format!("từ ngày {}{} đến hết ngày {}{}", fmt_d(&fd), part_words(&fp), fmt_d(&td), part_words(&tp))
}

/// Dữ liệu điền mẫu từ một đơn `x` (đã kèm user_name, department_name, approver_name, handover_name, decided_by_name).
async fn build_data(env: &Env, x: &Value) -> Value {
    let db = &env.db;
    let uid = i_of(x, "user_id").unwrap_or(0);
    let urow = one(db, "SELECT u.title, p.name AS position_name FROM users u LEFT JOIN positions p ON p.id = u.position_id WHERE u.id = ?", &tb![uid]).await.ok().flatten().unwrap_or(Value::Null);
    let rid = i_of(x, "id").unwrap_or(0);
    let days = rows(db, "SELECT date, part, portion, from_time, to_time, hours FROM to_request_days WHERE request_id = ? ORDER BY date", &tb![rid]).await.unwrap_or_default();
    let business = s_of(x, "kind") == "business";
    let org = setting(db, "org.name", cau_hinh::TEN_CO_QUAN_MAC_DINH).await;
    let parent = setting(db, "org.parent", cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await;
    let allocs = env.allocations_of(rid).await;
    let fund_mode = s_of(x, "fund_mode");
    let year: i64 = s_of(x, "from_date").get(..4).and_then(|s| s.parse().ok()).unwrap_or(0);
    let bal = if fund_mode == "pool" || truthy(x, "deduct_annual") { Some(env.balance(uid, year, 0, false).await) } else { None };
    let comp = if fund_mode == "comp" { Some(env.comp_balance(uid, 0).await) } else { None };

    let type_name = s_of(x, "type_name");
    let unit_hour = s_of(x, "unit") == "hour";
    let status = s_of(x, "status");
    let user_name = opt_s(x, "user_name").unwrap_or_else(|| String::new());
    let chuc_vu = opt_s(&urow, "title").or_else(|| opt_s(&urow, "position_name")).unwrap_or_default();

    let nguoi_duyet = if status == "pending" {
        opt_s(x, "approver_name").unwrap_or_default()
    } else {
        opt_s(x, "decided_by_name").or_else(|| opt_s(x, "approver_name")).unwrap_or_default()
    };
    let decided_at = s_of(x, "decided_at");
    let ngay_duyet = if decided_at.is_empty() { String::new() } else { fmt_d(&decided_at) };

    let ds_ngay: Vec<Value> = days
        .iter()
        .map(|d| {
            let date = s_of(d, "date");
            let thu = parse_d(&date).map(|dt| WEEKDAYS[dt.weekday().number_days_from_sunday() as usize]).unwrap_or("");
            let ft = s_of(d, "from_time");
            let buoi = if !ft.is_empty() { format!("{} đến {}", ft, s_of(d, "to_time")) } else { part_name(&s_of(d, "part")).to_string() };
            json!({"ngay": fmt_d(&date), "thu": thu, "buoi": buoi, "so_ngay": fmt_n(f_of(d, "portion"))})
        })
        .collect();

    let mut m = serde_json::Map::new();
    let mut put = |k: &str, v: Value| {
        m.insert(k.to_string(), v);
    };
    put("so_don", json!(rid));
    put("tieu_de", json!(if business { "GIẤY ĐĂNG KÝ ĐI CÔNG TÁC" } else if s_of(x, "type_code") == "PN" { "ĐƠN XIN NGHỈ PHÉP" } else { "ĐƠN XIN NGHỈ" }));
    put("ho_ten", json!(if user_name.is_empty() { env.name_of(Some(uid)).await } else { user_name }));
    put("chuc_vu", json!(chuc_vu));
    put("phong", json!(opt_s(x, "department_name").unwrap_or_default()));
    put("loai_nghi", json!(type_name.clone()));
    put("loai_nghi_thuong", json!(type_name.to_lowercase()));
    put("ma_loai", json!(s_of(x, "type_code")));
    put("tu_ngay", json!(fmt_d(&s_of(x, "from_date"))));
    put("den_ngay", json!(fmt_d(&s_of(x, "to_date"))));
    put("tu_buoi", json!(if unit_hour { String::new() } else { part_name(&s_of(x, "from_part")).to_string() }));
    put("den_buoi", json!(if unit_hour { String::new() } else { part_name(&s_of(x, "to_part")).to_string() }));
    put("tu_gio", json!(s_of(x, "from_time")));
    put("den_gio", json!(s_of(x, "to_time")));
    put("so_gio", json!(if unit_hour { fmt_n(f_of(x, "hours")) } else { String::new() }));
    put("thoi_gian", json!(range_words(x)));
    put("so_ngay", json!(fmt_n(f_of(x, "days"))));
    put("ngay_tro_lai", json!(fmt_d(&s_of(x, "return_date"))));
    put("ly_do", json!(s_of(x, "reason")));
    put("dia_diem", json!(s_of(x, "location")));
    put("nguoi_ban_giao", json!(opt_s(x, "handover_name").unwrap_or_default()));
    put("noi_dung_ban_giao", json!(s_of(x, "handover_note")));
    put("nghi_dot_xuat", json!(if truthy(x, "is_urgent") { "Có" } else { "" }));
    put("nguoi_duyet", json!(nguoi_duyet));
    put("cap_duyet", json!(level_name(&s_of(x, "approver_level"))));
    put("trang_thai", json!(lbl(&STATUS, &status)));
    put("ket_qua_duyet", json!(if status == "approved" { "Đồng ý" } else if status == "rejected" { "Không đồng ý" } else { "" }));
    put("y_kien_duyet", json!(s_of(x, "decision_note")));
    put("ngay_duyet", json!(ngay_duyet));
    put("ngay_lam_don", json!(fmt_d(&s_of(x, "created_at"))));
    put("ngay_thang_nam", json!(date_words(&s_of(x, "created_at"))));
    put("dia_danh", json!("Thành phố Hồ Chí Minh"));
    put("co_quan", json!(org.clone()));
    put("co_quan_in_hoa", json!(org.to_uppercase()));
    put("co_quan_chu_quan", json!(parent.clone()));
    put("co_quan_chu_quan_in_hoa", json!(parent.to_uppercase()));
    put("phep_nam_tong", json!(bal.as_ref().map(|b| fmt_n(f_of(b, "total"))).unwrap_or_default()));
    put("phep_nam_da_nghi", json!(bal.as_ref().map(|b| fmt_n(f_of(b, "used"))).unwrap_or_default()));
    put("phep_nam_con_lai", json!(bal.as_ref().map(|b| fmt_n(f_of(b, "remaining"))).unwrap_or_default()));
    put("nghi_bu_con_lai", json!(comp.as_ref().map(|c| fmt_n(f_of(c, "available"))).unwrap_or_default()));
    put("tru_quy", json!(Env::allocation_text(&allocs)));
    put("ds_ngay", Value::Array(ds_ngay));
    Value::Object(m)
}

// ── Mẫu .docx gợi ý (khớp docx.js sampleTemplate) ───────────────────────────────────────────────
fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
struct RunOpt {
    b: bool,
    i: bool,
    sz: i64,
}
impl Default for RunOpt {
    fn default() -> Self {
        RunOpt { b: false, i: false, sz: 26 }
    }
}
fn run(text: &str, o: RunOpt) -> String {
    format!(
        "<w:r><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\" w:cs=\"Times New Roman\"/>{}{}<w:sz w:val=\"{}\"/><w:szCs w:val=\"{}\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r>",
        if o.b { "<w:b/>" } else { "" },
        if o.i { "<w:i/>" } else { "" },
        o.sz,
        o.sz,
        esc(text)
    )
}
struct ParaOpt {
    align: &'static str,
    ind: i64,
    before: i64,
    after: i64,
}
impl Default for ParaOpt {
    fn default() -> Self {
        ParaOpt { align: "both", ind: 0, before: 0, after: 60 }
    }
}
fn para(body: &str, o: ParaOpt) -> String {
    format!(
        "<w:p><w:pPr><w:spacing w:before=\"{}\" w:after=\"{}\" w:line=\"300\" w:lineRule=\"auto\"/>{}<w:jc w:val=\"{}\"/></w:pPr>{}</w:p>",
        o.before,
        o.after,
        if o.ind != 0 { format!("<w:ind w:firstLine=\"{}\"/>", o.ind) } else { String::new() },
        o.align,
        body
    )
}
fn cell(content: &str, w: i64, borders: bool) -> String {
    let b = if borders {
        "<w:tcBorders><w:top w:val=\"single\" w:sz=\"4\"/><w:left w:val=\"single\" w:sz=\"4\"/><w:bottom w:val=\"single\" w:sz=\"4\"/><w:right w:val=\"single\" w:sz=\"4\"/></w:tcBorders>"
    } else {
        ""
    };
    format!("<w:tc><w:tcPr><w:tcW w:w=\"{w}\" w:type=\"dxa\"/>{b}</w:tcPr>{content}</w:tc>")
}
fn trow(cells: &[String]) -> String {
    format!("<w:tr>{}</w:tr>", cells.concat())
}
fn table(trs: &[String], widths: &[i64]) -> String {
    let total: i64 = widths.iter().sum();
    let grid: String = widths.iter().map(|w| format!("<w:gridCol w:w=\"{w}\"/>")).collect();
    format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"{total}\" w:type=\"dxa\"/><w:tblLayout w:type=\"fixed\"/></w:tblPr><w:tblGrid>{grid}</w:tblGrid>{}</w:tbl>",
        trs.concat()
    )
}

fn sample_template() -> Vec<u8> {
    const I: i64 = 567; // thụt đầu dòng 1 cm
    let head = table(
        &[trow(&[
            cell(
                &(para(&run("{{co_quan_chu_quan_in_hoa}}", RunOpt { sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() })
                    + &para(&run("{{co_quan_in_hoa}}", RunOpt { b: true, sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() })),
                4200,
                false,
            ),
            cell(
                &(para(&run("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM", RunOpt { b: true, sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() })
                    + &para(&run("Độc lập - Tự do - Hạnh phúc", RunOpt { b: true, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() })),
                5300,
                false,
            ),
        ])],
        &[4200, 5300],
    );
    let hdr_cells: Vec<String> = ["STT", "Ngày", "Thứ", "Thời gian", "Số ngày"]
        .iter()
        .enumerate()
        .map(|(i, t)| {
            let w = [800, 2000, 1700, 3200, 1500][i];
            cell(&para(&run(t, RunOpt { b: true, sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }), w, true)
        })
        .collect();
    let days = table(
        &[
            trow(&hdr_cells),
            trow(&[
                cell(&para(&run("{{#ds_ngay}}{{stt}}", RunOpt { sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }), 800, true),
                cell(&para(&run("{{ngay}}", RunOpt { sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }), 2000, true),
                cell(&para(&run("{{thu}}", RunOpt { sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }), 1700, true),
                cell(&para(&run("{{buoi}}", RunOpt { sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }), 3200, true),
                cell(&para(&run("{{so_ngay}}{{/ds_ngay}}", RunOpt { sz: 24, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }), 1500, true),
            ]),
        ],
        &[800, 2000, 1700, 3200, 1500],
    );
    let sign = table(
        &[trow(&[
            cell(
                &(para(&run("NGƯỜI DUYỆT", RunOpt { b: true, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() })
                    + &para(&run("(Ký, ghi rõ họ tên)", RunOpt { i: true, ..Default::default() }), ParaOpt { align: "center", after: 900, ..Default::default() })
                    + &para(&run("{{nguoi_duyet}}", RunOpt { b: true, ..Default::default() }), ParaOpt { align: "center", ..Default::default() })),
                4750,
                false,
            ),
            cell(
                &(para(&run("NGƯỜI LÀM ĐƠN", RunOpt { b: true, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() })
                    + &para(&run("(Ký, ghi rõ họ tên)", RunOpt { i: true, ..Default::default() }), ParaOpt { align: "center", after: 900, ..Default::default() })
                    + &para(&run("{{ho_ten}}", RunOpt { b: true, ..Default::default() }), ParaOpt { align: "center", ..Default::default() })),
                4750,
                false,
            ),
        ])],
        &[4750, 4750],
    );
    let r = |t: &str| run(t, RunOpt::default());
    let body = [
        head,
        para(&run("{{dia_danh}}, {{ngay_thang_nam}}", RunOpt { i: true, ..Default::default() }), ParaOpt { align: "right", before: 200, after: 240, ..Default::default() }),
        para(&run("{{tieu_de}}", RunOpt { b: true, sz: 28, ..Default::default() }), ParaOpt { align: "center", after: 0, ..Default::default() }),
        para(&r("({{loai_nghi}})"), ParaOpt { align: "center", after: 240, ..Default::default() }),
        para(&r("Kính gửi: Giám đốc {{co_quan}};"), ParaOpt { align: "left", ind: 1700, ..Default::default() }),
        para(&r("{{cap_duyet}} ({{nguoi_duyet}});"), ParaOpt { align: "left", ind: 2550, ..Default::default() }),
        para(&r("Phòng Hành chính - Tổng hợp."), ParaOpt { align: "left", ind: 2550, after: 200, ..Default::default() }),
        para(&(r("Tôi tên là: ") + &run("{{ho_ten}}", RunOpt { b: true, ..Default::default() })), ParaOpt { ind: I, ..Default::default() }),
        para(&r("Chức vụ: {{chuc_vu}}"), ParaOpt { ind: I, ..Default::default() }),
        para(&r("Đơn vị công tác: {{phong}}"), ParaOpt { ind: I, ..Default::default() }),
        para(
            &(r("Nay tôi làm đơn này kính đề nghị cho tôi được {{loai_nghi_thuong}} {{thoi_gian}}, tổng cộng ") + &run("{{so_ngay}}", RunOpt { b: true, ..Default::default() }) + &r(" ngày làm việc; ngày trở lại làm việc: {{ngay_tro_lai}}.")),
            ParaOpt { ind: I, ..Default::default() },
        ),
        para(&r("Lý do: {{ly_do}}"), ParaOpt { ind: I, ..Default::default() }),
        para(&r("Người nhận bàn giao công việc: {{nguoi_ban_giao}}. Nội dung bàn giao: {{noi_dung_ban_giao}}"), ParaOpt { ind: I, ..Default::default() }),
        para(&r("Số ngày phép năm: được nghỉ {{phep_nam_tong}} ngày, đã nghỉ {{phep_nam_da_nghi}} ngày, còn lại {{phep_nam_con_lai}} ngày. Đơn này trừ: {{tru_quy}}."), ParaOpt { ind: I, ..Default::default() }),
        para(&r("Chi tiết các ngày nghỉ:"), ParaOpt { ind: I, after: 60, ..Default::default() }),
        days,
        para(&r("Tôi xin cam kết thực hiện đúng nội quy, quy chế của cơ quan và chịu trách nhiệm về nội dung đơn này."), ParaOpt { ind: I, before: 120, ..Default::default() }),
        para(&r("Ý kiến của người duyệt: {{ket_qua_duyet}} {{y_kien_duyet}}"), ParaOpt { ind: I, after: 200, ..Default::default() }),
        sign,
    ]
    .concat();
    let doc = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"1134\" w:bottom=\"1134\" w:left=\"1701\" w:header=\"709\" w:footer=\"709\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"
    );
    build_zip(&[
        ("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>".to_string()),
        ("_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>".to_string()),
        ("word/_rels/document.xml.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"></Relationships>".to_string()),
        ("word/document.xml", doc),
    ])
}

/// Đóng gói zip tối thiểu (STORED) cho .docx mẫu.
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

// ── Chuẩn hóa mã loại áp dụng cho mẫu ───────────────────────────────────────────────────────────
async fn clean_codes(db: &sqlx::SqlitePool, list: &Value) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    if let Some(arr) = list.as_array() {
        for c in arr {
            let code = c.as_str().map(str::to_string).unwrap_or_else(|| c.to_string()).to_uppercase();
            if out.contains(&code) {
                continue;
            }
            if exists(db, "SELECT 1 FROM to_types WHERE code = ?", &tb![&code]).await.unwrap_or(false) {
                out.push(code);
            }
        }
    }
    out
}

fn tpl_out(t: &Value, file: Option<Value>, created_by_name: String) -> Value {
    let mut m = t.as_object().cloned().unwrap_or_default();
    let codes: Value = serde_json::from_str(&s_of(t, "type_codes")).unwrap_or_else(|_| json!([]));
    let ph: Value = serde_json::from_str(&s_of(t, "placeholders")).unwrap_or_else(|_| json!([]));
    m.insert("type_codes".into(), codes);
    m.insert("placeholders".into(), ph);
    m.insert("file".into(), file.unwrap_or(Value::Null));
    m.insert("created_by_name".into(), json!(created_by_name));
    Value::Object(m)
}

/// Đọc + kiểm tệp .docx vừa tải lên (chưa gắn, của chính người tải). Trả (file_row, keys, unknown).
async fn load_upload(db: &sqlx::SqlitePool, u: &platform_core::User, file_id: i64) -> Result<(Value, Vec<String>, Vec<String>), Response> {
    let f = e(one(db, "SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &tb![file_id]).await)?
        .ok_or_else(|| into_resp(bad("Không tìm thấy tệp mẫu đã tải lên")))?;
    let entity = opt_s(&f, "entity");
    if i_of(&f, "uploaded_by") != Some(u.id) || entity.as_deref().map_or(false, |en| en != "timeoff_template") {
        return Err(into_resp(forbidden("Tệp mẫu không hợp lệ (chỉ dùng tệp do bạn vừa tải lên)")));
    }
    if !s_of(&f, "original_name").to_lowercase().ends_with(".docx") {
        return Err(into_resp(bad("Mẫu phải là tệp Word .docx (không dùng .doc)")));
    }
    let path = upload_path(&s_of(&f, "stored_path")).ok_or_else(|| into_resp(bad("Không đọc được tệp mẫu trên máy chủ")))?;
    let buf = tokio::fs::read(&path).await.map_err(|_| into_resp(bad("Không đọc được tệp mẫu trên máy chủ")))?;
    let keys = crate::docx_template::list_placeholders(&buf).map_err(|_| into_resp(bad("Tệp không phải tài liệu Word (.docx) hợp lệ")))?;
    let known: std::collections::HashSet<String> = VARS
        .iter()
        .map(|v| v.0.trim_start_matches('#').to_string())
        .chain(["stt", "ngay", "thu", "buoi", "so_ngay"].iter().map(|s| s.to_string()))
        .collect();
    let unknown: Vec<String> = keys.iter().filter(|k| !known.contains(k.trim_start_matches('#'))).cloned().collect();
    Ok((f, keys, unknown))
}

async fn attach_file(db: &sqlx::SqlitePool, uid: i64, file_id: i64, entity_id: i64) {
    let _ = exec(
        db,
        "UPDATE files SET entity = 'timeoff_template', entity_id = ? WHERE uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL AND id = ?",
        &tb![entity_id, uid, file_id],
    )
    .await;
}

// ── Handlers ────────────────────────────────────────────────────────────────────────────────────
pub async fn templates_list(Extension(svc): Svc, AuthUser(u): AuthUser, Query(qs): Q) -> Out {
    let db = &svc.0;
    let env = Env::load(db).await;
    let all = qs.get("all").map(String::as_str) == Some("1") && env.can_manage(&u);
    let sql = format!(
        "SELECT * FROM to_templates WHERE deleted_at IS NULL {} ORDER BY is_default DESC, name",
        if all { "" } else { "AND active = 1" }
    );
    let list = e(rows(db, &sql, &[]).await)?;
    let mut out = Vec::with_capacity(list.len());
    for t in &list {
        let file = e(one(db, "SELECT id, original_name, size, created_at FROM files WHERE id = ?", &tb![i_of(t, "file_id")]).await)?;
        let cb = env.name_of(i_of(t, "created_by")).await;
        out.push(tpl_out(t, file, cb));
    }
    ok(Value::Array(out))
}

/// Danh sách biến kèm ví dụ; ví dụ mang tên cơ quan thì lấy theo thiết lập.
pub(super) async fn variables(db: &sqlx::SqlitePool) -> Vec<Value> {
    let org = setting(db, "org.name", cau_hinh::TEN_CO_QUAN_MAC_DINH).await.to_uppercase();
    let parent = setting(db, "org.parent", cau_hinh::CO_QUAN_CHU_QUAN_MAC_DINH).await.to_uppercase();
    let noi_den = cau_hinh::chu_quan_ngan_rieng(db).await;
    VARS.iter()
        .map(|(k, l, ex)| {
            let ex = match *k {
                "co_quan_in_hoa" => org.as_str(),
                "co_quan_chu_quan_in_hoa" => parent.as_str(),
                "dia_diem" => noi_den.as_deref().unwrap_or(ex),
                _ => ex,
            };
            json!({"key": k, "label": l, "example": ex})
        })
        .collect()
}

pub async fn template_variables(Extension(svc): Svc, AuthUser(_u): AuthUser) -> Out {
    let vars = variables(&svc.0).await;
    ok(json!({"variables": vars, "syntax": SYNTAX}))
}

pub async fn template_sample(AuthUser(_u): AuthUser) -> Out {
    Ok(send_docx("mau-don-nghi-phep.docx", sample_template()))
}

pub async fn template_create(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let db = &svc.0;
    let env = Env::load(db).await;
    need_manage(&env, &u)?;
    let name = opt_s(&b, "name").ok_or_else(|| into_resp(bad("Tên mẫu là bắt buộc")))?;
    if name.chars().count() > 200 {
        return Err(into_resp(bad("Tên mẫu tối đa 200 ký tự")));
    }
    let file_id = i_of(&b, "file_id").ok_or_else(|| into_resp(bad("Tệp mẫu .docx là bắt buộc")))?;
    let (f, keys, unknown) = load_upload(db, &u, file_id).await?;
    if keys.is_empty() {
        return Err(into_resp(bad("Tệp mẫu chưa có biến nào (VD: {{ho_ten}}, {{tu_ngay}}). Xem danh sách biến tại trang Mẫu in đơn.")));
    }
    let codes = clean_codes(db, b.get("type_codes").unwrap_or(&Value::Null)).await;
    let is_default = truthy(&b, "is_default");
    let active = if b.get("active").map(|v| v == &json!(0) || v == &json!(false)).unwrap_or(false) { 0i64 } else { 1 };
    let fid = i_of(&f, "id").unwrap_or(file_id);
    if is_default {
        e(exec(db, "UPDATE to_templates SET is_default = 0", &[]).await)?;
    }
    let desc = opt_s(&b, "description");
    let tid = e(insert(
        db,
        "to_templates",
        vec![
            ("name", name.clone().into()),
            ("description", desc.into()),
            ("type_codes", serde_json::to_string(&codes).unwrap_or_else(|_| "[]".into()).into()),
            ("file_id", fid.into()),
            ("placeholders", serde_json::to_string(&keys).unwrap_or_else(|_| "[]".into()).into()),
            ("is_default", (if is_default { 1i64 } else { 0 }).into()),
            ("active", active.into()),
            ("created_by", u.id.into()),
            ("created_at", now_str().into()),
            ("updated_at", now_str().into()),
        ],
    )
    .await)?;
    attach_file(db, u.id, fid, tid).await;
    audit(db, u.id, "timeoff.template_create", "timeoff_template", Some(tid), &format!("Thêm mẫu in đơn “{name}” ({} biến)", keys.len())).await;
    ok(json!({"id": tid, "placeholders": keys, "unknown": unknown}))
}

pub async fn template_update(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>, axum::Json(b): axum::Json<Value>) -> Out {
    guard_csrf(&h)?;
    let db = &svc.0;
    let env = Env::load(db).await;
    need_manage(&env, &u)?;
    let t = e(one(db, "SELECT * FROM to_templates WHERE id = ? AND deleted_at IS NULL", &tb![tid]).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu")))?;
    let mut cols: Vec<(&'static str, B)> = vec![("updated_at", now_str().into())];
    if let Some(n) = opt_s(&b, "name") {
        if n.chars().count() > 200 {
            return Err(into_resp(bad("Tên mẫu tối đa 200 ký tự")));
        }
        cols.push(("name", n.into()));
    }
    if b.get("description").is_some() {
        cols.push(("description", opt_s(&b, "description").into()));
    }
    if b.get("type_codes").is_some() {
        let codes = clean_codes(db, &b["type_codes"]).await;
        cols.push(("type_codes", serde_json::to_string(&codes).unwrap_or_else(|_| "[]".into()).into()));
    }
    if b.get("active").is_some() {
        cols.push(("active", (if truthy(&b, "active") { 1i64 } else { 0 }).into()));
    }
    let set_default = b.get("is_default").is_some() && truthy(&b, "is_default");
    if b.get("is_default").is_some() {
        cols.push(("is_default", (if truthy(&b, "is_default") { 1i64 } else { 0 }).into()));
    }
    let old_file = i_of(&t, "file_id");
    let mut unknown: Vec<String> = vec![];
    let new_file_id = i_of(&b, "file_id").filter(|&fid| Some(fid) != old_file);
    let mut uploaded: Option<i64> = None;
    if let Some(fid) = new_file_id {
        let (f, keys, unk) = load_upload(db, &u, fid).await?;
        unknown = unk;
        let realfid = i_of(&f, "id").unwrap_or(fid);
        cols.push(("file_id", realfid.into()));
        cols.push(("placeholders", serde_json::to_string(&keys).unwrap_or_else(|_| "[]".into()).into()));
        uploaded = Some(realfid);
    }
    if set_default {
        e(exec(db, "UPDATE to_templates SET is_default = 0 WHERE id <> ?", &tb![tid]).await)?;
    }
    e(update_by_id(db, "to_templates", tid, cols).await)?;
    if let Some(realfid) = uploaded {
        attach_file(db, u.id, realfid, tid).await;
        if let Some(of) = old_file {
            e(exec(db, "UPDATE files SET deleted_at = ?, deleted_by = ? WHERE id = ?", &tb![now_str(), u.id, of]).await)?;
        }
    }
    let name = opt_s(&b, "name").unwrap_or_else(|| s_of(&t, "name"));
    audit(db, u.id, "timeoff.template_update", "timeoff_template", Some(tid), &format!("Sửa mẫu in đơn “{name}”{}", if uploaded.is_some() { " (thay tệp mẫu)" } else { "" })).await;
    ok(json!({"ok": true, "unknown": unknown}))
}

pub async fn template_delete(Extension(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Path(tid): Path<i64>) -> Out {
    guard_csrf(&h)?;
    let db = &svc.0;
    let env = Env::load(db).await;
    need_manage(&env, &u)?;
    let t = e(one(db, "SELECT * FROM to_templates WHERE id = ? AND deleted_at IS NULL", &tb![tid]).await)?
        .ok_or_else(|| into_resp(not_found("Không tìm thấy mẫu")))?;
    e(exec(db, "UPDATE to_templates SET deleted_at = ?, updated_at = ?, is_default = 0 WHERE id = ?", &tb![now_str(), now_str(), tid]).await)?;
    audit(db, u.id, "timeoff.template_delete", "timeoff_template", Some(tid), &format!("Xóa mẫu in đơn “{}”", s_of(&t, "name"))).await;
    ok(json!({"ok": true}))
}

/// In đơn ra .docx theo mẫu (template_id chọn mẫu; không chọn → mẫu theo loại / mặc định; không có → mẫu gợi ý).
pub async fn request_docx(Extension(svc): Svc, AuthUser(u): AuthUser, Path(id): Path<i64>, Query(qs): Q) -> Out {
    let db = &svc.0;
    let env = Env::load(db).await;
    let x0 = e(env.get_req(id).await)?.ok_or_else(|| into_resp(not_found("Không tìm thấy đơn")))?;
    if !env.can_view(&u, &x0).await {
        return Err(into_resp(forbidden("Bạn không có quyền xem đơn này")));
    }
    let x = e(one(
        db,
        "SELECT r.*, u.full_name AS user_name, d.name AS department_name, a.full_name AS approver_name, h.full_name AS handover_name, \
         CASE WHEN r.decided_on_behalf_of IS NOT NULL THEN dc.full_name || ' (thay mặt ' || COALESCE(dob.full_name, '') || ')' ELSE dc.full_name END AS decided_by_name \
         FROM to_requests r JOIN users u ON u.id = r.user_id LEFT JOIN departments d ON d.id = r.department_id LEFT JOIN users a ON a.id = r.approver_id \
         LEFT JOIN users h ON h.id = r.handover_user_id LEFT JOIN users dc ON dc.id = r.decided_by LEFT JOIN users dob ON dob.id = r.decided_on_behalf_of \
         WHERE r.id = ?",
        &tb![id],
    )
    .await)?
    .ok_or_else(|| into_resp(not_found("Không tìm thấy đơn")))?;

    // Chọn mẫu: template_id → theo loại → mặc định (không gắn loại) → mẫu gợi ý.
    let tid = qs.get("template_id").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
    let tpl = if tid > 0 {
        let t = e(one(db, "SELECT * FROM to_templates WHERE id = ? AND deleted_at IS NULL", &tb![tid]).await)?;
        match t {
            Some(t) if truthy(&t, "active") => Some(t),
            _ => return Err(into_resp(not_found("Không tìm thấy mẫu in đơn"))),
        }
    } else {
        let list = e(rows(db, "SELECT * FROM to_templates WHERE deleted_at IS NULL AND active = 1 ORDER BY is_default DESC, id", &[]).await)?;
        let type_code = s_of(&x, "type_code");
        let by_type = list.iter().find(|t| {
            serde_json::from_str::<Vec<String>>(&s_of(t, "type_codes")).unwrap_or_default().iter().any(|c| *c == type_code)
        });
        let by_default = list.iter().find(|t| {
            truthy(t, "is_default") && serde_json::from_str::<Vec<String>>(&s_of(t, "type_codes")).unwrap_or_default().is_empty()
        });
        by_type.or(by_default).cloned()
    };

    let phong = platform_core::cau_hinh::phong_hc(db).await;
    let buf = if let Some(t) = &tpl {
        let f = e(one(db, "SELECT * FROM files WHERE id = ?", &tb![i_of(t, "file_id")]).await)?;
        let path = f.as_ref().and_then(|f| upload_path(&s_of(f, "stored_path")));
        match path {
            Some(p) => tokio::fs::read(&p).await.map_err(|_| into_resp(bad(&format!("Không đọc được tệp mẫu; {phong} cần tải lại mẫu"))))?,
            None => return Err(into_resp(bad(&format!("Không đọc được tệp mẫu; {phong} cần tải lại mẫu")))),
        }
    } else {
        sample_template()
    };

    let data = build_data(&env, &x).await;
    let out = crate::docx_template::render_docx(&buf, &data).map_err(|err| into_resp(bad(format!("Không điền được mẫu: {err}"))))?;
    let user_name = s_of(&x, "user_name");
    let slug: String = user_name
        .chars()
        .map(|c| if c.is_alphanumeric() { c.to_lowercase().next().unwrap_or(c) } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    Ok(send_docx(&format!("don-{id}-{slug}.docx"), out))
}
