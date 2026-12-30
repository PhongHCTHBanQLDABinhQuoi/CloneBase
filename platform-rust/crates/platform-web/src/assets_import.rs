//! `POST /api/assets/import` — nhập tài sản hàng loạt từ CSV hoặc Excel (.xlsx). Port nguyên quy tắc kiểm từng dòng của
//! `server/modules/assets/{csv,routes-assets}.js`; phần .xlsx chỉ có ở cổng Rust. Thân yêu cầu:
//! `{ csv | xlsx_b64, dry_run, create_locations, skip_errors }`.

use crate::assets::{parse_date_loose, parse_money, AssetService, ON_BOOK};
use crate::assets_http::{audit, create_asset, need_manage};
use crate::auth::AuthUser;
use crate::docs::unaccent;
use crate::goals::row_json;
use crate::meetings::{guard_csrf, now_str, ok};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::{Extension, Json};
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

/// Cột chuẩn → các tên tiêu đề chấp nhận (đã chuẩn hóa không dấu).
const COLS: &[(&str, &[&str])] = &[
    ("code", &["ma_tai_san", "ma_ts", "ma", "code"]),
    ("name", &["ten_tai_san", "ten_ts", "ten", "name"]),
    ("category", &["loai_tai_san", "loai", "nhom_tai_san", "category"]),
    ("spec", &["quy_cach", "quy_cach_thong_so", "thong_so_ky_thuat", "thong_so", "spec"]),
    ("serial_no", &["so_seri", "so_serial", "seri", "serial"]),
    ("origin_country", &["nuoc_san_xuat", "nuoc_sx", "xuat_xu"]),
    ("manufacture_year", &["nam_san_xuat", "nam_sx"]),
    ("purchase_date", &["ngay_mua", "ngay_mua_sam"]),
    ("in_use_date", &["ngay_dua_vao_su_dung", "ngay_su_dung", "ngay_bat_dau_su_dung"]),
    ("original_cost", &["nguyen_gia", "gia_tri"]),
    ("source", &["nguon_hinh_thanh", "nguon_von", "nguon"]),
    ("quantity", &["so_luong", "sl"]),
    ("unit", &["don_vi_tinh", "dvt"]),
    ("department", &["phong_su_dung", "bo_phan_su_dung", "phong_ban", "phong", "bo_phan"]),
    ("holder", &["nguoi_su_dung", "nguoi_giu", "nguoi_quan_ly"]),
    ("location", &["dia_diem", "vi_tri", "noi_dat"]),
    ("status", &["tinh_trang", "trang_thai"]),
    ("depreciation_rate", &["ty_le_hao_mon", "ty_le"]),
    ("opening_depreciation", &["hao_mon_luy_ke", "luy_ke_hao_mon"]),
    ("opening_year", &["nam_so_du_hao_mon", "nam_so_du", "den_het_nam"]),
    ("voucher_no", &["so_chung_tu", "so_hoa_don", "chung_tu"]),
    ("supplier", &["nha_cung_cap", "don_vi_cung_cap"]),
    ("maintenance_months", &["chu_ky_bao_duong", "chu_ky_bao_duong_thang"]),
    ("note", &["ghi_chu", "note"]),
];
const STATUS_NAMES: &[(&str, &str)] = &[("in_use", "Đang sử dụng"), ("unused", "Chưa sử dụng"), ("broken", "Hỏng"), ("repairing", "Đang sửa chữa"), ("pending_disposal", "Chờ thanh lý")];

fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let src = text.strip_prefix('\u{feff}').unwrap_or(text);
    let first = src.lines().next().unwrap_or("");
    let n = |c: char| first.matches(c).count();
    let delim = if n(';') > n(',') { ';' } else if n('\t') > n(',') { '\t' } else { ',' };
    let (mut rows, mut row, mut cur, mut quoted) = (vec![], Vec::<String>::new(), String::new(), false);
    let mut it = src.chars().peekable();
    let flush = |rows: &mut Vec<Vec<String>>, row: &mut Vec<String>| {
        if row.iter().any(|x| !x.trim().is_empty()) {
            rows.push(row.iter().map(|x| x.trim().to_string()).collect());
        }
        row.clear();
    };
    while let Some(c) = it.next() {
        if quoted {
            if c == '"' && it.peek() == Some(&'"') {
                cur.push('"');
                it.next();
            } else if c == '"' {
                quoted = false;
            } else {
                cur.push(c);
            }
        } else if c == '"' {
            quoted = true;
        } else if c == delim {
            row.push(std::mem::take(&mut cur));
        } else if c == '\n' || c == '\r' {
            if c == '\r' && it.peek() == Some(&'\n') {
                it.next();
            }
            row.push(std::mem::take(&mut cur));
            flush(&mut rows, &mut row);
        } else {
            cur.push(c);
        }
    }
    row.push(cur);
    flush(&mut rows, &mut row);
    rows
}

fn norm_key(s: &str) -> String {
    let mut out = String::new();
    for c in unaccent(s).chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('_') {
            out.push('_');
        }
    }
    out.trim_matches('_').to_string()
}

/// Tiêu đề → cột chuẩn theo vị trí; kèm danh sách tiêu đề không nhận ra.
fn map_headers(header: &[String]) -> (Vec<Option<&'static str>>, Vec<String>) {
    let mut used: HashSet<&str> = HashSet::new();
    let map: Vec<Option<&'static str>> = header
        .iter()
        .map(|h| {
            let k = norm_key(h);
            let found = COLS
                .iter()
                .find(|(f, a)| !used.contains(f) && a.contains(&k.as_str()))
                .or_else(|| COLS.iter().find(|(f, a)| !used.contains(f) && a.iter().any(|a| a.len() > 2 && k.starts_with(&format!("{a}_")))))
                .map(|(f, _)| *f);
            if let Some(f) = found {
                used.insert(f);
            }
            found
        })
        .collect();
    let unknown = header.iter().zip(&map).filter(|(h, m)| m.is_none() && !h.is_empty()).map(|(h, _)| h.clone()).collect();
    (map, unknown)
}

fn field<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
/// Khớp danh mục theo mã trước, tên sau (không phân biệt dấu, hoa thường).
fn match_lookup<'a>(list: &'a [Value], value: &str) -> Option<&'a Value> {
    let v = unaccent(value.trim());
    if v.is_empty() {
        return None;
    }
    ["code", "name"].iter().find_map(|k| list.iter().find(|x| !field(x, k).is_empty() && unaccent(field(x, k)) == v))
}
/// Số nguyên như `toInt` của Node: chuỗi số không có phần lẻ.
fn to_int(s: &str) -> Option<i64> {
    s.trim().parse::<f64>().ok().filter(|n| n.is_finite() && n.fract() == 0.0).map(|n| n as i64)
}

fn fail(code: StatusCode, msg: impl Into<String>, details: Option<Value>) -> Response {
    let mut body = json!({ "error": msg.into() });
    if let Some(d) = details {
        body["details"] = d;
    }
    (code, Json(body)).into_response()
}
fn bad_req(msg: impl Into<String>) -> Response {
    fail(StatusCode::BAD_REQUEST, msg, None)
}

/// Số dòng dữ liệu tối đa một lần nhập.
const MAX_ROWS: usize = 5000;

pub(crate) async fn import(Extension(svc): Extension<AssetService>, AuthUser(u): AuthUser, h: HeaderMap, Json(b): Json<Value>) -> Result<Response, Response> {
    guard_csrf(&h)?;
    need_manage(&svc, &u).await?;
    let flag = |k: &str| b.get(k).is_some_and(crate::gpmb::truthy);
    let (dry_run, create_locations, skip_errors) = (flag("dry_run"), flag("create_locations"), flag("skip_errors"));
    let xlsx = b.get("xlsx_b64").and_then(Value::as_str).filter(|x| !x.is_empty());
    let (table, source) = match xlsx {
        Some(raw) => {
            let rows = crate::docgen::decode_b64(raw)
                .and_then(|bytes| crate::docgen::read_xlsx_dated(&bytes).ok())
                .ok_or_else(|| bad_req("Không đọc được tệp Excel (.xlsx)"))?;
            (rows, "Excel")
        }
        None => {
            let csv = field(&b, "csv");
            if csv.trim().is_empty() {
                return Err(bad_req("Tệp CSV trống"));
            }
            (parse_csv(csv), "CSV")
        }
    };
    if table.len() < 2 {
        return Err(bad_req(format!("Tệp {source} cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu")));
    }
    if table.len() > MAX_ROWS + 1 {
        return Err(bad_req("Mỗi lần nhập tối đa 5.000 dòng"));
    }
    let (map, unknown) = map_headers(&table[0]);
    if !map.contains(&Some("name")) || !map.contains(&Some("category")) {
        return Err(bad_req("Thiếu cột bắt buộc \"Tên tài sản\" và/hoặc \"Loại tài sản\" (xem tệp mẫu)"));
    }
    let load = |sql: &'static str| {
        let db = svc.db.clone();
        async move { sqlx::query(sql).fetch_all(&db).await.unwrap_or_default().iter().map(row_json).collect::<Vec<Value>>() }
    };
    let cats = load("SELECT * FROM ast_categories WHERE deleted_at IS NULL").await;
    let srcs = load("SELECT * FROM ast_sources WHERE deleted_at IS NULL").await;
    let depts = load("SELECT id, code, name FROM departments WHERE deleted_at IS NULL").await;
    let locs = load("SELECT id, code, name FROM ast_locations WHERE deleted_at IS NULL").await;
    let users = load("SELECT id, username, full_name, department_id FROM users WHERE deleted_at IS NULL").await;
    let statuses: Vec<Value> = STATUS_NAMES.iter().filter(|(c, _)| ON_BOOK.contains(c)).map(|(c, n)| json!({ "code": c, "name": n })).collect();
    let taken: HashSet<String> = sqlx::query_scalar::<_, String>("SELECT upper(code) FROM ast_assets WHERE deleted_at IS NULL AND code IS NOT NULL")
        .fetch_all(&svc.db)
        .await
        .unwrap_or_default()
        .into_iter()
        .collect();

    let mut seen_codes: HashSet<String> = HashSet::new();
    // Địa điểm sẽ tạo mới: khóa không dấu → tên, giữ thứ tự gặp.
    let mut new_locs: Vec<(String, String)> = vec![];
    let mut rows: Vec<(usize, Map<String, Value>, Option<String>)> = vec![];
    let mut errors: Vec<Value> = vec![];
    for (idx, cells) in table.iter().enumerate().skip(1) {
        let line = idx + 1;
        let raw: HashMap<&str, String> = map.iter().enumerate().filter_map(|(i, f)| f.map(|f| (f, cells.get(i).map(|c| c.trim().to_string()).unwrap_or_default()))).collect();
        let get = |k: &str| raw.get(k).map(String::as_str).unwrap_or("");
        let mut errs: Vec<String> = vec![];
        let mut d = Map::new();
        let mut new_location = None;
        d.insert("name".into(), json!(get("name")));
        if get("name").is_empty() {
            errs.push("thiếu tên tài sản".into());
        }
        match match_lookup(&cats, get("category")) {
            Some(c) => {
                d.insert("category_id".into(), c["id"].clone());
            }
            None => errs.push(format!("không tìm thấy loại tài sản \"{}\"", get("category"))),
        }
        let code = get("code");
        if !code.is_empty() {
            let up = code.to_uppercase();
            if !code.chars().all(|c| c.is_ascii_alphanumeric() || "_.-/".contains(c)) {
                errs.push(format!("mã \"{code}\" chỉ được gồm chữ không dấu, số, - _ . /"));
            } else if seen_codes.contains(&up) {
                errs.push(format!("mã {code} bị trùng trong tệp"));
            } else if taken.contains(&up) {
                errs.push(format!("mã {code} đã có trên sổ"));
            }
            d.insert("code".into(), json!(code));
            seen_codes.insert(up);
        }
        for k in ["spec", "serial_no", "origin_country", "unit", "voucher_no", "supplier", "note"] {
            if !get(k).is_empty() {
                d.insert(k.into(), json!(get(k).chars().take(2000).collect::<String>()));
            }
        }
        for k in ["purchase_date", "in_use_date"] {
            match parse_date_loose(get(k)) {
                Ok(Some(v)) => {
                    d.insert(k.into(), json!(v));
                }
                Ok(None) => {}
                Err(()) => errs.push(format!("ngày không hợp lệ \"{}\" (dùng dd/mm/yyyy hoặc yyyy-mm-dd)", get(k))),
            }
        }
        // (cột, nhỏ nhất, lớn nhất, thông báo)
        for (k, min, max, msg) in [
            ("manufacture_year", 1900, 2100, "năm sản xuất không hợp lệ"),
            ("opening_year", 1900, 2100, "năm số dư hao mòn không hợp lệ"),
            ("maintenance_months", 0, 120, "chu kỳ bảo dưỡng không hợp lệ"),
        ] {
            if get(k).is_empty() {
                continue;
            }
            match to_int(get(k)).filter(|v| (min..=max).contains(v)) {
                Some(v) => {
                    d.insert(k.into(), json!(v));
                }
                None => errs.push(msg.into()),
            }
        }
        if !get("original_cost").is_empty() {
            match parse_money(get("original_cost")) {
                Ok(Some(v)) if v >= 0 => {
                    d.insert("original_cost".into(), json!(v));
                }
                _ => errs.push(format!("nguyên giá không hợp lệ \"{}\"", get("original_cost"))),
            }
        }
        if !get("quantity").is_empty() {
            match to_int(&get("quantity").replace(['.', ','], "")).filter(|v| *v >= 1) {
                Some(v) => {
                    d.insert("quantity".into(), json!(v));
                }
                None => errs.push("số lượng không hợp lệ".into()),
            }
        }
        if !get("depreciation_rate").is_empty() {
            match get("depreciation_rate").replace('%', "").replace(',', ".").trim().parse::<f64>().ok().filter(|v| (0.0..=100.0).contains(v)) {
                Some(v) => {
                    d.insert("depreciation_rate".into(), json!(v));
                }
                None => errs.push("tỷ lệ hao mòn không hợp lệ".into()),
            }
        }
        if !get("opening_depreciation").is_empty() {
            match parse_money(get("opening_depreciation")) {
                Ok(Some(v)) if v >= 0 => {
                    d.insert("opening_depreciation".into(), json!(v));
                }
                _ => errs.push("hao mòn lũy kế không hợp lệ".into()),
            }
        }
        let n = |d: &Map<String, Value>, k: &str| d.get(k).and_then(Value::as_i64);
        if let (Some(o), Some(c)) = (n(&d, "opening_depreciation"), n(&d, "original_cost")) {
            if o != 0 && o > c {
                errs.push("hao mòn lũy kế lớn hơn nguyên giá".into());
            }
        }
        if let (Some(a), Some(p)) = (d.get("in_use_date").and_then(Value::as_str), d.get("purchase_date").and_then(Value::as_str)) {
            if a < p {
                errs.push("ngày đưa vào sử dụng trước ngày mua".into());
            }
        }
        if !get("source").is_empty() {
            match match_lookup(&srcs, get("source")) {
                Some(x) => {
                    d.insert("source_id".into(), x["id"].clone());
                }
                None => errs.push(format!("không tìm thấy nguồn hình thành \"{}\"", get("source"))),
            }
        }
        if !get("department").is_empty() {
            match match_lookup(&depts, get("department")) {
                Some(x) => {
                    d.insert("department_id".into(), x["id"].clone());
                }
                None => errs.push(format!("không tìm thấy phòng \"{}\"", get("department"))),
            }
        }
        let holder = get("holder");
        if !holder.is_empty() {
            let mut found = users.iter().find(|x| field(x, "username").to_lowercase() == holder.to_lowercase());
            let mut ambiguous = false;
            if found.is_none() {
                let same: Vec<&Value> = users.iter().filter(|x| unaccent(field(x, "full_name")) == unaccent(holder)).collect();
                if same.len() > 1 {
                    errs.push(format!("có {} người tên \"{holder}\" — dùng tên đăng nhập", same.len()));
                    ambiguous = true;
                } else {
                    found = same.first().copied();
                }
            }
            match found {
                Some(x) => {
                    d.insert("holder_id".into(), x["id"].clone());
                    if n(&d, "department_id").is_none() {
                        d.insert("department_id".into(), x["department_id"].clone());
                    }
                }
                None if !ambiguous => errs.push(format!("không tìm thấy người sử dụng \"{holder}\"")),
                None => {}
            }
        }
        let location = get("location");
        if !location.is_empty() {
            if let Some(x) = match_lookup(&locs, location) {
                d.insert("location_id".into(), x["id"].clone());
            } else if create_locations {
                let key = unaccent(location);
                if !new_locs.iter().any(|(k, _)| *k == key) {
                    new_locs.push((key, location.to_string()));
                }
                new_location = Some(location.to_string());
            } else {
                errs.push(format!("không tìm thấy địa điểm \"{location}\" (chọn \"Tự tạo địa điểm\" hoặc thêm vào danh mục)"));
            }
        }
        if !get("status").is_empty() {
            match match_lookup(&statuses, get("status")) {
                Some(x) => {
                    d.insert("status".into(), x["code"].clone());
                }
                None => errs.push(format!("tình trạng \"{}\" không hợp lệ (chỉ nhận tài sản còn trên sổ)", get("status"))),
            }
        }
        if errs.is_empty() {
            rows.push((line, d, new_location));
        } else {
            errors.push(json!({ "line": line, "name": get("name"), "message": errs.join("; ") }));
        }
    }

    let name_in = |list: &[Value], id: Option<&Value>, key: &str| list.iter().find(|x| Some(&x["id"]) == id).map(|x| field(x, key).to_string()).unwrap_or_default();
    let preview: Vec<Value> = rows
        .iter()
        .take(30)
        .map(|(line, d, loc)| {
            let mut o = d.clone();
            o.insert("line".into(), json!(line));
            o.insert("category_name".into(), json!(name_in(&cats, d.get("category_id"), "name")));
            o.insert("department_name".into(), json!(name_in(&depts, d.get("department_id"), "name")));
            o.insert("holder_name".into(), json!(name_in(&users, d.get("holder_id"), "full_name")));
            o.insert("location_name".into(), json!(loc.clone().unwrap_or_else(|| name_in(&locs, d.get("location_id"), "name"))));
            Value::Object(o)
        })
        .collect();
    let mut summary = json!({
        "total": table.len() - 1, "valid": rows.len(), "invalid": errors.len(), "errors": errors.iter().take(200).collect::<Vec<_>>(),
        "unknown_columns": unknown, "new_locations": new_locs.iter().map(|x| x.1.clone()).collect::<Vec<_>>(), "preview": preview,
    });
    if dry_run {
        summary["dry_run"] = json!(true);
        return ok(summary);
    }
    if !errors.is_empty() && !skip_errors {
        return Err(fail(StatusCode::BAD_REQUEST, format!("Có {} dòng lỗi — sửa tệp hoặc chọn \"Bỏ qua dòng lỗi\"", errors.len()), Some(summary)));
    }
    let mut loc_ids: HashMap<String, i64> = HashMap::new();
    for (key, name) in &new_locs {
        let now = now_str();
        let id = sqlx::query("INSERT INTO ast_locations (name, active, created_by, created_at, updated_at) VALUES (?, 1, ?, ?, ?)")
            .bind(name)
            .bind(u.id)
            .bind(&now)
            .bind(&now)
            .execute(&svc.db)
            .await
            .map_err(|_| bad_req("Không tạo được địa điểm"))?
            .last_insert_rowid();
        loc_ids.insert(key.clone(), id);
    }
    // Ghi từng tài sản; dòng nào máy chủ từ chối (hiếm, đã kiểm trước) được báo lại thay vì làm mất cả lô.
    let mut created: Vec<i64> = vec![];
    let mut failed: Vec<Value> = vec![];
    for (line, mut d, loc) in rows {
        if let Some(l) = loc {
            d.insert("location_id".into(), json!(loc_ids.get(&unaccent(&l))));
        }
        let name = d.get("name").and_then(Value::as_str).unwrap_or("").to_string();
        match create_asset(&svc, &u, d, vec![], true).await {
            Ok(id) => created.push(id),
            Err(r) => {
                let msg = axum::body::to_bytes(r.into_body(), 64 * 1024).await.ok().and_then(|x| serde_json::from_slice::<Value>(&x).ok()).and_then(|v| v["error"].as_str().map(String::from));
                failed.push(json!({ "line": line, "name": name, "message": msg.unwrap_or_else(|| "không ghi được".into()) }));
            }
        }
    }
    let skipped = if errors.is_empty() { String::new() } else { format!(" (bỏ qua {} dòng lỗi)", errors.len()) };
    audit(&svc, u.id, "asset.import", "asset", None, &format!("Nhập {} tài sản từ {source}{skipped}", created.len()), Some(&json!({ "count": created.len(), "new_locations": summary["new_locations"] }))).await;
    summary["imported"] = json!(created.len());
    summary["ids"] = json!(created);
    if !failed.is_empty() {
        summary["failed"] = json!(failed);
    }
    ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_nhan_dau_cham_phay_va_ngoac_kep() {
        let t = parse_csv("\u{feff}Tên tài sản;Loại tài sản\r\n\"Bàn; ghế\";\"noi \"\"A\"\"\"\r\n;\r\n");
        assert_eq!(t, vec![vec!["Tên tài sản", "Loại tài sản"], vec!["Bàn; ghế", "noi \"A\""]]);
    }

    #[test]
    fn tieu_de_co_dau_va_hau_to() {
        let h: Vec<String> = ["Tên tài sản", "Loại tài sản", "Nguyên giá (đồng)", "Cột lạ"].iter().map(|s| s.to_string()).collect();
        let (map, unknown) = map_headers(&h);
        assert_eq!(map, vec![Some("name"), Some("category"), Some("original_cost"), None]);
        assert_eq!(unknown, vec!["Cột lạ".to_string()]);
    }

    #[test]
    fn doc_duoc_xlsx_do_chinh_he_thong_dung() {
        let bytes = crate::docgen::xlsx_bytes("x", &["Tên tài sản", "Loại tài sản"], &[vec!["Ghế".into(), "CCDC".into()]]).unwrap();
        assert_eq!(crate::docgen::read_xlsx_dated(&bytes).unwrap()[1], vec!["Ghế", "CCDC"]);
    }
}
