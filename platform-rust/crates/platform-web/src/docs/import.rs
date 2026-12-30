//! Nhập văn bản hàng loạt từ Excel (port `routes-import.js`): mẫu → xem trước → ghi.

use super::db::{self, p, P};
use super::meta::{SECRECY, URGENCY};
use super::{bad, deny, ise, missing, now_str, reply, require_csrf, today_str, unaccent, DocsService, Res, TYPES};
use super::{PERM_IN_MANAGE, PERM_OUT_ISSUE};
use crate::auth::AuthUser;
use crate::AppState;
use axum::extract::{Query, State};
use axum::http::HeaderMap;
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use platform_core::User;
use serde_json::{json, Value};
use std::collections::HashMap;

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/docs/import/template.xlsx", get(template))
        .route("/api/docs/import/preview", post(preview))
        .route("/api/docs/import/commit", post(commit))
}

type Svc = State<DocsService>;
const MAX_ROWS: usize = 3000;
type Col = (&'static str, &'static str, &'static [&'static str]);
const COLS_IN: &[Col] = &[
    ("number", "Số đến", &["so den"]),
    ("received_date", "Ngày đến", &["ngay den"]),
    ("symbol", "Số, ký hiệu", &["so ky hieu", "so va ky hieu", "ky hieu"]),
    ("doc_date", "Ngày văn bản", &["ngay van ban", "ngay thang van ban"]),
    ("issuer", "Cơ quan ban hành", &["co quan ban hanh", "tac gia", "noi gui", "co quan gui"]),
    ("type", "Loại văn bản", &["loai van ban", "ten loai", "loai"]),
    ("summary", "Trích yếu", &["trich yeu", "trich yeu noi dung", "noi dung"]),
    ("urgency", "Độ khẩn", &["do khan"]),
    ("secrecy", "Độ mật", &["do mat"]),
    ("pages", "Số trang", &["so trang"]),
    ("due_date", "Hạn xử lý", &["han xu ly", "han giai quyet"]),
    ("state", "Tình trạng", &["tinh trang", "trang thai"]),
    ("note", "Ghi chú", &["ghi chu"]),
];
const COLS_OUT: &[Col] = &[
    ("symbol", "Số, ký hiệu", &["so ky hieu", "so va ky hieu", "ky hieu"]),
    ("issued_date", "Ngày ban hành", &["ngay ban hanh", "ngay van ban", "ngay thang van ban"]),
    ("type", "Loại văn bản", &["loai van ban", "ten loai", "loai"]),
    ("summary", "Trích yếu", &["trich yeu", "trich yeu noi dung", "noi dung"]),
    ("dept", "Phòng soạn thảo", &["phong soan thao", "don vi soan thao", "don vi"]),
    ("signer", "Người ký", &["nguoi ky"]),
    ("recipients", "Nơi nhận", &["noi nhan", "noi nhan van ban"]),
    ("copies", "Số bản", &["so ban", "so luong ban"]),
    ("urgency", "Độ khẩn", &["do khan"]),
    ("secrecy", "Độ mật", &["do mat"]),
    ("note", "Ghi chú", &["ghi chu"]),
];
fn cols(kind_in: bool) -> &'static [Col] {
    if kind_in {
        COLS_IN
    } else {
        COLS_OUT
    }
}

fn norm(s: &str) -> String {
    unaccent(s).split(|c: char| !c.is_ascii_alphanumeric()).filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ")
}

fn ymd(y: i64, m: i64, d: i64) -> Option<String> {
    let month = time::Month::try_from(u8::try_from(m).ok()?).ok()?;
    time::Date::from_calendar_date(i32::try_from(y).ok()?, month, u8::try_from(d).ok()?).ok()?;
    Some(format!("{y:04}-{m:02}-{d:02}"))
}
/// Ô ngày: số Excel, `yyyy-mm-dd` hoặc `dd/mm/yyyy`. `Ok(None)` = ô trống, `Err` = sai.
fn parse_date(v: &str) -> Result<Option<String>, ()> {
    let s = v.trim();
    if s.is_empty() {
        return Ok(None);
    }
    if let Ok(n) = s.parse::<f64>() {
        if n > 20000.0 && n < 80000.0 {
            let base = time::Date::from_calendar_date(1899, time::Month::December, 30).map_err(|_| ())?;
            let d = base.checked_add(time::Duration::days(n.floor() as i64)).ok_or(())?;
            return Ok(Some(format!("{:04}-{:02}-{:02}", d.year(), d.month() as u8, d.day())));
        }
        return Err(());
    }
    let head = s.split([' ', 'T']).next().unwrap_or(s);
    let parts: Vec<&str> = head.split(['-', '/', '.']).collect();
    let n: Vec<i64> = parts.iter().filter_map(|x| x.parse().ok()).collect();
    if parts.len() != 3 || n.len() != 3 {
        return Err(());
    }
    let out = if parts[0].len() == 4 { ymd(n[0], n[1], n[2]) } else if parts[2].len() == 4 { ymd(n[2], n[1], n[0]) } else { None };
    out.map(Some).ok_or(())
}

/// Nhãn hoặc mã → mã; trống → mặc định; không nhận ra → None.
fn match_enum(list: &[(&'static str, &str)], v: &str) -> Option<&'static str> {
    if v.trim().is_empty() {
        return Some("normal");
    }
    let n = norm(v);
    list.iter().find(|(k, label)| norm(label) == n || *k == v.trim()).map(|x| x.0)
}
fn match_type(v: &str, kind_in: bool) -> Option<&'static str> {
    if v.trim().is_empty() {
        return kind_in.then_some("CV");
    }
    let n = norm(v);
    TYPES
        .iter()
        .find(|t| norm(t.1) == n || norm(t.0) == n || (!t.2.is_empty() && norm(t.2) == n))
        .filter(|t| kind_in || !t.4)
        .map(|t| t.0)
}

struct Row {
    row: usize,
    data: Value,
    errors: Vec<String>,
    warnings: Vec<String>,
    duplicate: bool,
}
impl Row {
    fn json(&self) -> Value {
        json!({ "row": self.row, "data": self.data, "errors": self.errors, "warnings": self.warnings, "duplicate": self.duplicate })
    }
}

fn can_kind(u: &User, kind_in: bool) -> bool {
    u.can(if kind_in { PERM_IN_MANAGE } else { PERM_OUT_ISSUE })
}

async fn template(State(svc): State<super::DocsService>, AuthUser(_u): AuthUser, Query(q): Query<HashMap<String, String>>) -> Res {
    let tl = svc.ma_phong_tl().await;
    let kind_in = q.get("kind").map(String::as_str) != Some("out");
    let y = today_str()[..4].to_string();
    let list = cols(kind_in);
    let sample: Vec<String> = if kind_in {
        vec![String::new(), format!("{y}-01-05"), "125/UBND-VP".into(), format!("{y}-01-03"), "Ủy ban nhân dân phường".into(), "Công văn".into(),
            "V/v triển khai kế hoạch năm".into(), "Thường".into(), "Thường".into(), "2".into(), String::new(), "Lưu".into(), "Dòng mẫu — xóa trước khi nhập".into()]
    } else {
        vec![format!("01/QĐ-ABC-{tl}"), format!("{y}-01-05"), "Quyết định".into(), "Về việc ban hành quy chế …".into(), tl.clone(), String::new(),
            "- Như Điều 3;\n- Lưu: VT.".into(), "5".into(), "Thường".into(), "Thường".into(), "Dòng mẫu — xóa trước khi nhập".into()]
    };
    let names = TYPES.iter().filter(|t| kind_in || !t.4).map(|t| t.1).collect::<Vec<_>>().join(", ");
    let join = |l: &[(&str, &str)]| l.iter().map(|x| x.1).collect::<Vec<_>>().join(", ");
    let guide = [
        "Mỗi dòng một văn bản; giữ nguyên dòng tiêu đề. Ngày ghi dạng dd/mm/yyyy hoặc kiểu ngày của Excel.".to_string(),
        if kind_in { "Số đến để trống: hệ thống cấp tiếp theo trong năm của ngày đến. Có số đến: kiểm trùng với sổ.".into() } else { "Số lấy từ phần đầu của ký hiệu (VD 12/QĐ-BQLDA → số 12). Ký hiệu không được trùng trong năm.".into() },
        format!("Loại văn bản: {names}."),
        format!("Độ khẩn: {}. Độ mật: {}.", join(URGENCY), join(SECRECY)),
        if kind_in { "Tình trạng: Lưu (mặc định), Đã xử lý, Chờ xử lý.".into() } else { "Phòng soạn thảo: mã phòng (VD HCTH) hoặc tên phòng. Người ký: họ tên đầy đủ (không bắt buộc).".into() },
    ];
    let build = || -> Result<Vec<u8>, rust_xlsxwriter::XlsxError> {
        use rust_xlsxwriter::{Format, Workbook};
        let bold = Format::new().set_bold();
        let mut wb = Workbook::new();
        let ws = wb.add_worksheet();
        ws.set_name(if kind_in { "Van ban den" } else { "Van ban di" })?;
        for (i, (c, value)) in list.iter().zip(&sample).enumerate() {
            let i = i as u16;
            ws.set_column_width(i, if matches!(c.0, "summary" | "recipients" | "issuer") { 50 } else { 18 })?;
            ws.write_with_format(0, i, c.1, &bold)?;
            ws.write_string(1, i, value)?;
        }
        let ws = wb.add_worksheet();
        ws.set_name("Huong dan")?;
        ws.set_column_width(0, 120)?;
        ws.write_with_format(0, 0, "Hướng dẫn", &bold)?;
        for (i, line) in guide.iter().enumerate() {
            ws.write_string(i as u32 + 1, 0, line)?;
        }
        wb.save_to_buffer()
    };
    let bytes = build().map_err(|_| bad("Không tạo được tệp mẫu"))?;
    let name = format!("mau-nhap-van-ban-{}.xlsx", if kind_in { "den" } else { "di" });
    Ok(super::print::attachment(&name, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes))
}

async fn read_rows(svc: &DocsService, u: &User, b: &Value) -> Result<(i64, String, Vec<Vec<String>>), Response> {
    let id = b.get("file_id").and_then(Value::as_i64).ok_or_else(|| bad("Thiếu tệp Excel"))?;
    let f = svc
        .one("SELECT * FROM files WHERE id = ? AND deleted_at IS NULL", &p![id])
        .await
        .map_err(ise)?
        .filter(|f| db::id_of(f, "uploaded_by") == Some(u.id) && db::s(f, "entity").is_empty())
        .ok_or_else(|| missing("Không tìm thấy tệp Excel đã tải lên"))?;
    let name = db::s(&f, "original_name");
    if !name.to_lowercase().ends_with(".xlsx") {
        return Err(bad("Chỉ nhận tệp Excel .xlsx"));
    }
    let unreadable = || bad("Không đọc được tệp Excel (.xlsx)");
    let path = super::print::upload_path(&db::s(&f, "stored_path")).ok_or_else(unreadable)?;
    let bytes = tokio::fs::read(path).await.map_err(|_| unreadable())?;
    let rows = crate::docgen::read_xlsx(&bytes).map_err(|_| unreadable())?;
    if rows.len() < 2 {
        return Err(bad("Tệp không có dữ liệu (cần dòng tiêu đề và ít nhất một dòng văn bản)"));
    }
    Ok((id, name, rows))
}

/// Phân tích & kiểm từng dòng.
async fn analyse(svc: &DocsService, kind_in: bool, sheet: &[Vec<String>]) -> Result<Vec<Row>, Response> {
    let list = cols(kind_in);
    let mut idx: HashMap<&str, usize> = HashMap::new();
    for (i, h) in sheet[0].iter().enumerate() {
        let n = norm(h);
        for (key, label, alias) in list {
            if !idx.contains_key(key) && (n == norm(label) || alias.contains(&n.as_str())) {
                idx.insert(key, i);
            }
        }
    }
    let need: &[&str] = if kind_in { &["received_date", "issuer", "summary"] } else { &["symbol", "issued_date", "summary"] };
    let miss: Vec<&str> = need.iter().filter(|k| !idx.contains_key(*k)).filter_map(|k| list.iter().find(|c| c.0 == *k)).map(|c| c.1).collect();
    if !miss.is_empty() {
        return Err(bad(format!("Thiếu cột bắt buộc: {}", miss.join(", "))));
    }
    let body: Vec<&Vec<String>> = sheet.iter().skip(1).filter(|r| r.iter().any(|c| !c.trim().is_empty())).collect();
    if body.len() > MAX_ROWS {
        return Err(bad(format!("Tối đa {MAX_ROWS} dòng mỗi lần nhập")));
    }
    let numbers = super::numbers::config(svc).await;
    let depts = svc.all("SELECT id, code, name FROM departments WHERE deleted_at IS NULL", &[]).await.map_err(ise)?;
    let users = svc.all("SELECT id, full_name FROM users WHERE deleted_at IS NULL", &[]).await.map_err(ise)?;
    let today = today_str();
    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut next_in: HashMap<i64, i64> = HashMap::new();
    let mut out = vec![];
    for (i, cells) in body.iter().enumerate() {
        let line = i + 2;
        let get = |k: &str| idx.get(k).and_then(|j| cells.get(*j)).map(|s| s.trim().to_string()).unwrap_or_default();
        let opt = |k: &str, max: usize| Some(get(k).chars().take(max).collect::<String>()).filter(|s| !s.is_empty());
        let (mut errors, mut warnings, mut duplicate): (Vec<String>, Vec<String>, bool) = (vec![], vec![], false);
        let mut d = json!({ "summary": opt("summary", 3000), "note": opt("note", 3000) });
        if d["summary"].is_null() {
            errors.push("Thiếu trích yếu".into());
        }
        for (k, map, label) in [("urgency", URGENCY, "Độ khẩn"), ("secrecy", SECRECY, "Độ mật")] {
            d[k] = json!(match_enum(map, &get(k)).unwrap_or_else(|| {
                errors.push(format!("{label} không hợp lệ"));
                "normal"
            }));
        }
        match match_type(&get("type"), kind_in) {
            Some(t) => d["type_code"] = json!(t),
            None if kind_in => {
                warnings.push("Không nhận ra loại văn bản — ghi là Văn bản khác".into());
                d["type_code"] = json!("KHAC");
            }
            None => errors.push("Loại văn bản không hợp lệ".into()),
        }
        // Ngày bắt buộc (đến / ban hành) — trả về năm.
        let main_key = if kind_in { "received_date" } else { "issued_date" };
        let main_label = if kind_in { "Ngày đến" } else { "Ngày ban hành" };
        let mut year: Option<i64> = None;
        match parse_date(&get(main_key)) {
            Ok(Some(v)) => {
                if v > today {
                    errors.push(format!("{main_label} sau ngày hôm nay"));
                }
                year = v[..4].parse().ok();
                d[main_key] = json!(v);
            }
            _ => errors.push(format!("{main_label} không hợp lệ")),
        }
        d["year"] = json!(year);
        if kind_in {
            for (k, label) in [("doc_date", "Ngày văn bản"), ("due_date", "Hạn xử lý")] {
                d[k] = match parse_date(&get(k)) {
                    Ok(v) => json!(v),
                    Err(()) => {
                        errors.push(format!("{label} không hợp lệ"));
                        Value::Null
                    }
                };
            }
            if let (Some(a), Some(b)) = (d["doc_date"].as_str(), d["received_date"].as_str()) {
                if a > b {
                    warnings.push("Ngày văn bản sau ngày đến".into());
                }
            }
            d["symbol"] = json!(opt("symbol", 120));
            d["issuer"] = json!(opt("issuer", 300));
            if d["issuer"].is_null() {
                errors.push("Thiếu cơ quan ban hành".into());
            }
            let pages = get("pages");
            d["pages"] = Value::Null;
            if !pages.is_empty() {
                match pages.parse::<i64>() {
                    Ok(n) if n >= 0 => d["pages"] = json!(n),
                    _ => errors.push("Số trang không hợp lệ".into()),
                }
            }
            let state = norm(&get("state"));
            d["status"] = json!(match state.as_str() {
                "" | "luu" | "de biet" => "archived",
                "da xu ly" | "hoan thanh" => "done",
                "cho xu ly" | "dang xu ly" | "da vao so" => "registered",
                _ => {
                    warnings.push("Không nhận ra tình trạng — ghi là Lưu".into());
                    "archived"
                }
            });
            let raw = get("number");
            if !raw.is_empty() {
                match raw.split('/').next().and_then(|x| x.trim().parse::<i64>().ok()).filter(|n| *n >= 1) {
                    None => errors.push("Số đến không hợp lệ".into()),
                    Some(n) => {
                        d["number"] = json!(n);
                        if let Some(y) = year {
                            if svc.exists("SELECT 1 FROM doc_incoming WHERE year = ? AND number = ?", &p![y, n]).await {
                                duplicate = true;
                                errors.push(format!("Trùng số đến {n}/{y} đã có trong sổ"));
                            }
                        }
                        let k = format!("n:{year:?}:{n}");
                        if let Some(prev) = seen.get(&k) {
                            duplicate = true;
                            errors.push(format!("Trùng số đến với dòng {prev} trong tệp"));
                        } else {
                            seen.insert(k, line);
                        }
                    }
                }
            } else if let Some(y) = year {
                let n = match next_in.get(&y) {
                    Some(n) => *n,
                    None => svc.num("SELECT MAX(number) FROM doc_incoming WHERE year = ?", &p![y]).await.map_err(ise)? + 1,
                };
                d["number"] = Value::Null;
                d["auto_number"] = json!(n);
                next_in.insert(y, n + 1);
            }
            let (symbol, issuer, date) = (db::s(&d, "symbol"), db::s(&d, "issuer"), db::s(&d, "doc_date"));
            if !symbol.is_empty() && !issuer.is_empty() {
                // Cảnh báo trùng không nêu số của văn bản mật.
                let ex = svc
                    .one(
                        "SELECT number, year FROM doc_incoming WHERE deleted_at IS NULL AND symbol = ? AND issuer = ? AND COALESCE(doc_date, '') = ?",
                        &p![symbol.clone(), issuer.clone(), date.clone()],
                    )
                    .await
                    .map_err(ise)?;
                if let Some(x) = ex {
                    duplicate = true;
                    warnings.push(format!("Có thể trùng văn bản đến số {}/{} (cùng số ký hiệu, cơ quan, ngày)", db::i(&x, "number"), db::i(&x, "year")));
                }
                let k = format!("s:{}:{}:{date}", norm(&symbol), norm(&issuer));
                if let Some(prev) = seen.get(&k) {
                    duplicate = true;
                    warnings.push(format!("Trùng văn bản ở dòng {prev} trong tệp"));
                } else {
                    seen.insert(k, line);
                }
            }
        } else {
            d["symbol"] = json!(opt("symbol", 120));
            let symbol = db::s(&d, "symbol");
            if symbol.is_empty() {
                errors.push("Thiếu số, ký hiệu".into());
            }
            let number = symbol
                .split_once('/')
                .map(|x| x.0.trim())
                .filter(|x| !x.is_empty() && x.len() <= 6 && x.chars().all(|c| c.is_ascii_digit()))
                .and_then(|x| x.parse::<i64>().ok());
            if !symbol.is_empty() && number.is_none() {
                errors.push("Ký hiệu phải bắt đầu bằng số (VD 12/QĐ-ABC)".into());
            }
            d["number"] = json!(number);
            let series = match d["type_code"].as_str() {
                Some(t) => super::numbers::series_for(&numbers, &db::s(&d, "secrecy"), t),
                None => "CHUNG".into(),
            };
            d["series"] = json!(series);
            let dept = get("dept");
            d["dept_id"] = Value::Null;
            if !dept.is_empty() {
                let n = norm(&dept);
                let hit = depts
                    .iter()
                    .find(|x| !db::s(x, "code").is_empty() && norm(&db::s(x, "code")) == n)
                    .or_else(|| depts.iter().find(|x| norm(&db::s(x, "name")) == n))
                    .or_else(|| depts.iter().find(|x| norm(&db::s(x, "name")).contains(&n)));
                match hit {
                    Some(x) => d["dept_id"] = x["id"].clone(),
                    None => warnings.push(format!("Không tìm thấy phòng “{dept}” — để trống")),
                }
            }
            let signer = get("signer");
            d["signer_id"] = Value::Null;
            if !signer.is_empty() {
                match users.iter().find(|x| norm(&db::s(x, "full_name")) == norm(&signer)) {
                    Some(x) => d["signer_id"] = x["id"].clone(),
                    None => {
                        warnings.push(format!("Không tìm thấy người ký “{signer}” — ghi vào ghi chú"));
                        let note = [db::s(&d, "note"), format!("Người ký: {signer}")];
                        d["note"] = json!(note.iter().filter(|s| !s.is_empty()).cloned().collect::<Vec<_>>().join("; "));
                    }
                }
            }
            d["recipients"] = json!(opt("recipients", 5000));
            let copies = get("copies");
            d["copies"] = Value::Null;
            if !copies.is_empty() {
                match copies.parse::<i64>() {
                    Ok(n) if n >= 1 => d["copies"] = json!(n),
                    _ => errors.push("Số bản không hợp lệ".into()),
                }
            }
            if let Some(y) = year.filter(|_| !symbol.is_empty()) {
                if svc.exists("SELECT 1 FROM doc_outgoing WHERE year = ? AND symbol = ?", &p![y, symbol.clone()]).await
                    || svc.exists("SELECT 1 FROM doc_internal WHERE year = ? AND symbol = ?", &p![y, symbol.clone()]).await
                {
                    duplicate = true;
                    errors.push(format!("Trùng ký hiệu {symbol} năm {y} đã có"));
                } else if let Some(n) = number {
                    if svc.exists("SELECT 1 FROM doc_outgoing WHERE year = ? AND series = ? AND number = ?", &p![y, series.clone(), n]).await {
                        duplicate = true;
                        errors.push(format!("Số {n} năm {y} đã cấp cho văn bản khác (cùng dãy số)"));
                    }
                }
                let k = format!("o:{y}:{}", norm(&symbol));
                if let Some(prev) = seen.get(&k) {
                    duplicate = true;
                    errors.push(format!("Trùng ký hiệu với dòng {prev} trong tệp"));
                } else {
                    seen.insert(k, line);
                }
                if let Some(n) = number {
                    let k = format!("on:{y}:{series}:{n}");
                    match seen.get(&k) {
                        Some(prev) if *prev != line => {
                            duplicate = true;
                            errors.push(format!("Trùng số với dòng {prev} trong tệp"));
                        }
                        _ => {
                            seen.insert(k, line);
                        }
                    }
                }
            }
        }
        out.push(Row { row: line, data: d, errors, warnings, duplicate });
    }
    Ok(out)
}

fn kind_of(b: &Value) -> Result<bool, Response> {
    match b.get("kind").and_then(Value::as_str) {
        Some("in") => Ok(true),
        Some("out") => Ok(false),
        _ => Err(bad("Loại dữ liệu nhập không hợp lệ")),
    }
}

async fn preview(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let kind_in = kind_of(&b)?;
    if !can_kind(&u, kind_in) {
        return Err(deny(if kind_in { "Chỉ văn thư vào sổ văn bản đến được nhập" } else { "Chỉ văn thư cấp số văn bản đi được nhập" }));
    }
    let (_, name, sheet) = read_rows(&svc, &u, &b).await?;
    let rows = analyse(&svc, kind_in, &sheet).await?;
    reply(json!({
        "sheet": name, "total": rows.len(), "ok": rows.iter().filter(|x| x.errors.is_empty()).count(),
        "errors": rows.iter().filter(|x| !x.errors.is_empty()).count(), "duplicates": rows.iter().filter(|x| x.duplicate).count(),
        "rows": rows.iter().map(Row::json).collect::<Vec<_>>(),
    }))
}

async fn commit(State(svc): Svc, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Res {
    require_csrf(&h)?;
    let kind_in = kind_of(&b)?;
    if !can_kind(&u, kind_in) {
        return Err(deny("Bạn không có quyền nhập văn bản"));
    }
    let (file_id, file_name, sheet) = read_rows(&svc, &u, &b).await?;
    let rows = analyse(&svc, kind_in, &sheet).await?;
    let mut rnd = [0u8; 3];
    getrandom::fill(&mut rnd).map_err(|_| bad("Không sinh được mã lô"))?;
    let t = now_str();
    let batch = format!("{}-{:02x}{:02x}{:02x}", &t[..10], rnd[0], rnd[1], rnd[2]);
    let skip_dup = b.get("skip_warnings").and_then(Value::as_bool) != Some(false);
    let (mut skipped, mut ids) = (0usize, vec![]);
    let mut tx = svc.begin().await?;
    for x in &rows {
        if !x.errors.is_empty() || (x.duplicate && skip_dup) {
            skipped += 1;
            continue;
        }
        let d = &x.data;
        let year = db::i(d, "year");
        let pick = |keys: &[&'static str]| -> Vec<(&'static str, P)> { keys.iter().map(|k| (*k, P::from(&d[*k]))).collect() };
        let common = [("import_batch", P::from(&batch)), ("created_by", P::I(u.id)), ("created_at", P::from(&t)), ("updated_at", P::from(&t))];
        if kind_in {
            let number = match db::id_of(d, "number") {
                Some(n) => n,
                None => db::num(&mut tx, "SELECT MAX(number) FROM doc_incoming WHERE year = ?", &p![year]).await.map_err(ise)? + 1,
            };
            if db::one(&mut tx, "SELECT 1 AS x FROM doc_incoming WHERE year = ? AND number = ?", &p![year, number]).await.map_err(ise)?.is_some() {
                skipped += 1;
                continue;
            }
            let status = db::s(d, "status");
            let mut set = pick(&["received_date", "symbol", "doc_date", "issuer", "type_code", "summary", "urgency", "secrecy", "pages", "due_date", "note"]);
            set.extend([
                ("year", P::I(year)),
                ("number", P::I(number)),
                ("status", P::from(&status)),
                ("archived_note", P::from((status == "archived").then_some("Nhập từ dữ liệu cũ (Excel)"))),
                ("completed_at", P::from((status == "done").then(|| t.clone()))),
                ("result", P::from((status == "done").then_some("Đã xử lý (dữ liệu chuyển đổi)"))),
            ]);
            set.extend(common);
            let id = db::insert(&mut tx, "doc_incoming", set).await.map_err(ise)?;
            super::hist_on(&mut tx, "in", id, u.id, "import", &format!("nhập từ Excel (lô {batch}, dòng {}) — số đến {number}/{year}", x.row)).await.map_err(ise)?;
            ids.push(id);
        } else {
            let mut set = pick(&["type_code", "summary", "dept_id", "signer_id", "recipients", "copies", "urgency", "secrecy", "note", "series", "number", "symbol", "issued_date"]);
            set.extend([
                ("drafter_id", P::I(u.id)),
                ("sign_mode", P::from("gd")),
                ("status", P::from("issued")),
                ("year", P::I(year)),
                ("numbered_by", P::I(u.id)),
                ("numbered_at", P::from(&t)),
                ("issued_at", P::from(&t)),
                ("issued_by", P::I(u.id)),
            ]);
            set.extend(common);
            let id = db::insert(&mut tx, "doc_outgoing", set).await.map_err(ise)?;
            db::exec(
                &mut tx,
                "INSERT INTO doc_number_seq (year, series, last_number, updated_at) VALUES (?, ?, ?, ?) \
                 ON CONFLICT(year, series) DO UPDATE SET last_number = MAX(last_number, excluded.last_number), updated_at = excluded.updated_at",
                &p![year, db::s(d, "series"), db::i(d, "number"), t.clone()],
            )
            .await
            .map_err(ise)?;
            super::hist_on(&mut tx, "out", id, u.id, "import", &format!("nhập từ Excel (lô {batch}, dòng {}) — {}", x.row, db::s(d, "symbol"))).await.map_err(ise)?;
            ids.push(id);
        }
    }
    db::exec(&mut tx, "UPDATE files SET deleted_at = ? WHERE id = ?", &p![t.clone(), file_id]).await.map_err(ise)?;
    tx.commit().await.map_err(ise)?;
    for id in &ids {
        if kind_in {
            super::incoming::refresh_search(&svc, *id).await;
        } else {
            super::outgoing::refresh_search(&svc, *id).await;
        }
    }
    let (action, entity, what) = if kind_in { ("doc_incoming.import", "doc_incoming", "đến") } else { ("doc_outgoing.import", "doc_outgoing", "đi") };
    svc.audit(u.id, action, entity, 0, &format!("Nhập {} văn bản {what} từ Excel (lô {batch}, tệp {file_name}), bỏ qua {skipped} dòng", ids.len())).await;
    reply(json!({ "ok": true, "created": ids.len(), "skipped": skipped, "batch": batch, "ids": ids.iter().take(50).collect::<Vec<_>>() }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_enums() {
        assert_eq!(parse_date("5/1/2026"), Ok(Some("2026-01-05".into())));
        assert_eq!(parse_date("46027"), Ok(Some("2026-01-05".into())));
        assert_eq!(parse_date("31/02/2026"), Err(()));
        assert_eq!(match_enum(SECRECY, "Tối mật"), Some("secret"));
        assert_eq!(match_type("Nghị định", false), None);
    }
}
