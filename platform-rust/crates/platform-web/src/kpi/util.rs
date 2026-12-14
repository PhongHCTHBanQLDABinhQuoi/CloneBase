//! Tiện ích dùng chung của module kpi: thông báo chuông, nhật ký, người nhận theo quyền, cấu hình, xuất CSV/XLSX,
//! kiểm tra dữ liệu vào và trả kết quả kèm sự kiện cầu A3.

use super::*;
use crate::AppState;
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::response::Response;

/// Thân JSON tùy chọn (POST không thân ⇒ đối tượng rỗng).
pub(super) fn body(b: Option<Json<Value>>) -> Value {
    b.map(|x| x.0).unwrap_or_else(|| json!({}))
}

/// Trả JSON; thành công thì phát sự kiện `name` (payload tối thiểu: id + người thao tác).
pub(super) fn done(st: &AppState, name: &str, kind: &str, id: i64, actor: i64, r: R<Value>) -> Out {
    if let Ok(v) = &r {
        let id = if id > 0 { id } else { v.get("id").or_else(|| v.get("period_id")).and_then(|x| x.as_i64()).unwrap_or(0) };
        st.events.emit(name, json!({"id": id, "type": kind, "actor_id": actor}));
    }
    j(r)
}

impl KpiService {
    pub(super) async fn notify(&self, ids: &[i64], kind: &str, title: &str, body: &str, link: &str, entity: Option<(&str, i64)>, actor: i64) {
        let mut seen = HashSet::new();
        for &uid in ids {
            if uid <= 0 || uid == actor || !seen.insert(uid) {
                continue;
            }
            let _ = self
                .exec(
                    "INSERT INTO notifications (user_id, type, title, body, link, entity, entity_id, actor_id, is_read, created_at, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)",
                    &a![uid, kind, title, body, link, entity.map(|e| e.0.to_string()), entity.map(|e| e.1), actor, now_str()],
                )
                .await;
        }
    }
    pub(super) async fn audit(&self, uid: i64, action: &str, entity: &str, id: i64, summary: &str) {
        let _ = self
            .exec(
                "INSERT INTO audit_logs (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                &a![uid, action, entity, if id > 0 { Some(id) } else { None }, summary, now_str()],
            )
            .await;
    }
    /// Người có quyền (không tính tài khoản quản trị kỹ thuật `admin`).
    pub(super) async fn perm_users(&self, perm: &str) -> Vec<i64> {
        self.all(
            "SELECT DISTINCT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN role_permissions rp ON rp.role_id = ur.role_id \
             WHERE rp.perm_code = ? AND u.status = 'active' AND u.deleted_at IS NULL AND lower(u.username) <> 'admin' ORDER BY u.id",
            &a![perm],
        )
        .await
        .unwrap_or_default()
        .iter()
        .map(|r| vi(r, "id"))
        .collect()
    }
    /// Gắn tệp đã tải lên (chỉ tệp của chính người gọi, chưa gắn nơi khác).
    pub(super) async fn attach_files(&self, uid: i64, body: &Value, entity: &str, id: i64) {
        for f in body.get("file_ids").and_then(|v| v.as_array()).cloned().unwrap_or_default().iter().filter_map(|v| v.as_i64()) {
            let _ = self.exec("UPDATE files SET entity = ?, entity_id = ? WHERE id = ? AND uploaded_by = ? AND entity IS NULL AND deleted_at IS NULL", &a![entity, id, f, uid]).await;
        }
    }
    pub(super) async fn dept_name(&self, id: i64) -> Option<String> {
        self.one("SELECT name FROM departments WHERE id = ?", &a![id]).await.ok().flatten().map(|v| vs(&v, "name").to_string())
    }
}

// ── Kiểm tra dữ liệu vào ──
pub(super) fn opt_int(b: &Value, k: &str) -> Option<i64> {
    b.get(k).and_then(|v| v.as_i64().or_else(|| v.as_str().and_then(|s| s.trim().parse().ok())))
}
pub(super) fn q_int(q: &HashMap<String, String>, k: &str) -> Option<i64> {
    q.get(k).and_then(|v| v.parse::<i64>().ok()).filter(|v| *v != 0)
}
/// Số trong [lo, hi]; None khi không gửi/null/rỗng.
pub(super) fn opt_num(b: &Value, k: &str, lo: f64, hi: f64, label: &str) -> R<Option<f64>> {
    match b.get(k) {
        None | Some(Value::Null) => Ok(None),
        Some(v) if v.as_str() == Some("") => Ok(None),
        Some(v) => v
            .as_f64()
            .or_else(|| v.as_str().and_then(|s| s.replace(',', ".").parse().ok()))
            .filter(|n: &f64| *n >= lo && *n <= hi)
            .map(Some)
            .ok_or_else(|| bad(format!("{label} phải từ {} đến {}", fmt_num(lo), fmt_num(hi)))),
    }
}
/// Chuỗi đã cắt khoảng trắng, giới hạn độ dài.
pub(super) fn opt_text(b: &Value, k: &str, max: usize, label: &str) -> R<Option<String>> {
    match txt(b, k) {
        Some(s) if s.chars().count() > max => Err(bad(format!("{label} tối đa {max} ký tự"))),
        x => Ok(x),
    }
}
pub(super) fn req_text(b: &Value, k: &str, max: usize, label: &str) -> R<String> {
    opt_text(b, k, max, label)?.filter(|s| !s.is_empty()).ok_or_else(|| bad(format!("{label} là bắt buộc")))
}
pub(super) fn year_quarter(year: Option<i64>, quarter: Option<i64>) -> R<(i64, i64)> {
    let t = today_str();
    let year = year.unwrap_or_else(|| t[..4].parse().unwrap_or(2026));
    let quarter = quarter.unwrap_or_else(|| quarter_of_month(t[5..7].parse().unwrap_or(1)));
    if !(1..=4).contains(&quarter) || !(2020..=2100).contains(&year) {
        return Err(bad("Quý/năm không hợp lệ"));
    }
    Ok((year, quarter))
}
pub(super) fn opt_date(b: &Value, k: &str, label: &str) -> R<Option<String>> {
    match txt(b, k).filter(|s| !s.is_empty()) {
        Some(d) if !valid_date(&d) => Err(bad(format!("{label} không hợp lệ"))),
        x => Ok(x),
    }
}

// ── Xuất tệp ──
fn attachment(filename: &str, mime: &str, data: Vec<u8>) -> Response {
    let safe: String = filename.chars().map(|c| if c.is_ascii_alphanumeric() || "-_.".contains(c) { c } else { '-' }).collect();
    ([(CONTENT_TYPE, mime.to_string()), (CONTENT_DISPOSITION, format!("attachment; filename=\"{safe}\""))], data).into_response()
}
fn cell_text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Bool(b) => if *b { "Có".into() } else { String::new() },
        other => other.to_string(),
    }
}
/// CSV UTF-8 BOM; ô bắt đầu bằng = + - @ được thêm nháy đơn để Excel không chạy công thức.
pub(super) fn csv(filename: &str, head: &[&str], rows: &[Vec<Value>]) -> Response {
    let esc = |v: &Value| {
        let mut s = cell_text(v);
        if v.is_string() && s.starts_with(['=', '+', '-', '@']) {
            s.insert(0, '\'');
        }
        if s.contains([',', '"', '\n', ';']) { format!("\"{}\"", s.replace('"', "\"\"")) } else { s }
    };
    let mut out = String::from("\u{feff}");
    out.push_str(&head.iter().map(|h| esc(&json!(h))).collect::<Vec<_>>().join(","));
    for r in rows {
        out.push_str("\r\n");
        out.push_str(&r.iter().map(&esc).collect::<Vec<_>>().join(","));
    }
    attachment(filename, "text/csv; charset=utf-8", out.into_bytes())
}

/// CSV mặc định; `?format=xlsx` (hoặc `?as=xlsx`) ⇒ Excel — khớp `sendCsv` của Node.
pub(super) fn table(q: &HashMap<String, String>, filename: &str, head: &[&str], rows: Vec<Vec<Value>>) -> Response {
    if q.get("format").or_else(|| q.get("as")).map(String::as_str) != Some("xlsx") {
        return csv(filename, head, &rows);
    }
    let base = filename.trim_end_matches(".csv");
    xlsx(&format!("{base}.xlsx"), &[Sheet { name: base.into(), head: head.iter().map(|h| h.to_string()).collect(), rows }])
}

pub(super) struct Sheet {
    pub name: String,
    pub head: Vec<String>,
    pub rows: Vec<Vec<Value>>,
}
fn xml(s: &str) -> String {
    s.chars()
        .filter(|c| matches!(c, '\t' | '\n' | '\r') || *c >= ' ')
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 };
        }
    }
    !c
}
/// ZIP không nén (đủ cho .xlsx, không cần thêm thư viện).
fn zip_store(files: &[(String, String)]) -> Vec<u8> {
    let (mut out, mut dir) = (Vec::new(), Vec::new());
    for (name, content) in files {
        let (data, offset) = (content.as_bytes(), out.len() as u32);
        let mut common = Vec::new();
        common.extend_from_slice(&[20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0]); // bản 2.0, cờ UTF-8, không nén, ngày 1980-01-01
        common.extend_from_slice(&crc32(data).to_le_bytes());
        common.extend_from_slice(&(data.len() as u32).to_le_bytes());
        common.extend_from_slice(&(data.len() as u32).to_le_bytes());
        common.extend_from_slice(&(name.len() as u16).to_le_bytes());
        common.extend_from_slice(&[0, 0]);
        out.extend_from_slice(b"PK\x03\x04");
        out.extend_from_slice(&common);
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(data);
        dir.extend_from_slice(b"PK\x01\x02\x14\x00");
        dir.extend_from_slice(&common);
        dir.extend_from_slice(&[0; 10]);
        dir.extend_from_slice(&offset.to_le_bytes());
        dir.extend_from_slice(name.as_bytes());
    }
    let (start, size, n) = (out.len() as u32, dir.len() as u32, files.len() as u16);
    out.extend_from_slice(&dir);
    out.extend_from_slice(b"PK\x05\x06\0\0\0\0");
    out.extend_from_slice(&n.to_le_bytes());
    out.extend_from_slice(&n.to_le_bytes());
    out.extend_from_slice(&size.to_le_bytes());
    out.extend_from_slice(&start.to_le_bytes());
    out.extend_from_slice(&[0, 0]);
    out
}
fn col_name(mut i: usize) -> String {
    let mut s = Vec::new();
    loop {
        s.push(b'A' + (i % 26) as u8);
        if i < 26 {
            break;
        }
        i = i / 26 - 1;
    }
    s.reverse();
    String::from_utf8_lossy(&s).into_owned()
}
pub(super) fn xlsx(filename: &str, sheets: &[Sheet]) -> Response {
    const NS: &str = "http://schemas.openxmlformats.org";
    let (mut files, mut types, mut list, mut rels) = (vec![], String::new(), String::new(), String::new());
    for (i, sh) in sheets.iter().enumerate() {
        let n = i + 1;
        let head: Vec<Value> = sh.head.iter().map(|h| json!(h)).collect();
        let mut data = String::new();
        for (r, row) in std::iter::once(&head).chain(sh.rows.iter()).enumerate() {
            data.push_str(&format!("<row r=\"{}\">", r + 1));
            for (c, v) in row.iter().enumerate() {
                let at = format!("{}{}", col_name(c), r + 1);
                match v {
                    Value::Number(x) => data.push_str(&format!("<c r=\"{at}\"><v>{x}</v></c>")),
                    Value::Null => {}
                    other => data.push_str(&format!("<c r=\"{at}\" t=\"inlineStr\"><is><t xml:space=\"preserve\">{}</t></is></c>", xml(&cell_text(other)))),
                }
            }
            data.push_str("</row>");
        }
        files.push((format!("xl/worksheets/sheet{n}.xml"), format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><worksheet xmlns=\"{NS}/spreadsheetml/2006/main\"><sheetData>{data}</sheetData></worksheet>")));
        types.push_str(&format!("<Override PartName=\"/xl/worksheets/sheet{n}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"));
        let title: String = sh.name.chars().filter(|c| !"[]:*?/\\".contains(*c)).take(31).collect();
        list.push_str(&format!("<sheet name=\"{}\" sheetId=\"{n}\" r:id=\"rId{n}\"/>", xml(&title)));
        rels.push_str(&format!("<Relationship Id=\"rId{n}\" Type=\"{NS}/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet{n}.xml\"/>"));
    }
    files.push(("[Content_Types].xml".into(), format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"{NS}/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>{types}</Types>")));
    files.push(("_rels/.rels".into(), format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"{NS}/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"{NS}/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>")));
    files.push(("xl/workbook.xml".into(), format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><workbook xmlns=\"{NS}/spreadsheetml/2006/main\" xmlns:r=\"{NS}/officeDocument/2006/relationships\"><sheets>{list}</sheets></workbook>")));
    files.push(("xl/_rels/workbook.xml.rels".into(), format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"{NS}/package/2006/relationships\">{rels}</Relationships>")));
    attachment(filename, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", zip_store(&files))
}
