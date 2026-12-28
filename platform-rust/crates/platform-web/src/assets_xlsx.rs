//! Báo cáo tài sản ra Excel (`?as=xlsx` hoặc `?format=xlsx`) tại cổng Rust. Dùng lại đúng dữ liệu JSON của báo cáo (cùng
//! phạm vi quyền), cột khớp bản CSV của `server/modules/assets/routes-reports.js`. CSV vẫn do Node xuất.

use crate::assets_http::KIND;
use crate::assets_moves::lbl;
use rust_xlsxwriter::{Format, Workbook, XlsxError};
use serde_json::{json, Value};
use std::collections::HashMap;

pub(crate) fn wanted(q: &HashMap<String, String>) -> bool {
    ["as", "format"].iter().any(|k| q.get(*k).is_some_and(|v| v == "xlsx"))
}

type Cols = Vec<(String, &'static str)>;
fn cols(list: &[(&str, &'static str)]) -> Cols {
    list.iter().map(|(l, k)| (l.to_string(), *k)).collect()
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn arr(v: &Value) -> Vec<Value> {
    v.as_array().cloned().unwrap_or_default()
}
/// Dòng tổng: `label` đặt vào khóa `key`, các số lấy từ `totals`.
fn total_row(totals: &Value, key: &str, label: &str) -> Value {
    let mut t = totals.clone();
    if !t.is_object() {
        t = json!({});
    }
    t[key] = json!(label);
    t
}

/// (tên tệp, tiêu đề cột, các dòng) của một báo cáo.
fn layout(report: &str, d: &Value, part: &str) -> (String, Cols, Vec<Value>) {
    let year = d["year"].as_i64().unwrap_or(0);
    match report {
        "summary" => {
            let part = ["by_category", "by_kind", "by_source", "by_status", "by_department", "by_location"].into_iter().find(|p| *p == part).unwrap_or("by_category");
            let c = vec![
                ("Nhóm".into(), "label"), ("Số tài sản".into(), "count"), ("Số lượng".into(), "quantity"), ("Nguyên giá (đồng)".into(), "original_cost"),
                (format!("Hao mòn lũy kế 31/12/{year} (đồng)"), "accumulated"), (format!("Giá trị còn lại 31/12/{year} (đồng)"), "remaining"),
            ];
            let mut rows = arr(&d[part]);
            rows.push(total_row(&d["totals"], "label", "TỔNG CỘNG (tài sản còn trên sổ)"));
            (format!("tong-hop-tai-san-{part}-{year}"), c, rows)
        }
        "fixed-register" => {
            let mut c = cols(&[("STT", "stt"), ("Mã tài sản", "code"), ("Tên tài sản", "name"), ("Loại", "category_name"), ("Nước sản xuất", "origin_country"), ("Năm sản xuất", "manufacture_year"), ("Ngày đưa vào sử dụng", "in_use_date"), ("Số chứng từ", "voucher_no"), ("Nguyên giá (đồng)", "original_cost"), ("Tỷ lệ hao mòn (%/năm)", "rate")]);
            c.push((format!("Hao mòn lũy kế đầu năm {year} (đồng)"), "accumulated_begin"));
            c.push((format!("Hao mòn năm {year} (đồng)"), "amount_year"));
            c.extend(cols(&[("Hao mòn lũy kế cuối năm (đồng)", "accumulated"), ("Giá trị còn lại (đồng)", "remaining"), ("Nguồn hình thành", "source_name"), ("Phòng sử dụng", "department_name"), ("Tình trạng", "status_label"), ("Ngày ghi giảm", "decrease_date"), ("Lý do ghi giảm", "decrease_reason")]));
            let mut rows = arr(&d["items"]);
            rows.push(total_row(&d["totals"], "name", "TỔNG CỘNG"));
            (format!("so-tai-san-co-dinh-{year}"), c, rows)
        }
        "tools" => {
            let c = cols(&[("Phòng sử dụng", "department_name"), ("Mã", "code"), ("Tên công cụ, dụng cụ", "name"), ("Quy cách", "spec"), ("Đơn vị tính", "unit"), ("Số lượng", "quantity"), ("Đơn giá (đồng)", "unit_price"), ("Thành tiền (đồng)", "original_cost"), ("Ngày đưa vào sử dụng", "in_use_date"), ("Người sử dụng", "holder_name"), ("Địa điểm", "location_name"), ("Tình trạng", "status_label"), ("Ghi chú", "note")]);
            let mut rows = vec![];
            for g in arr(&d["groups"]) {
                for mut a in arr(&g["items"]) {
                    a["department_name"] = g["department_name"].clone();
                    rows.push(a);
                }
            }
            rows.push(json!({ "name": "TỔNG CỘNG", "quantity": d["totals"]["quantity"], "original_cost": d["totals"]["value"] }));
            ("so-cong-cu-dung-cu".into(), c, rows)
        }
        "movements" => {
            let c = cols(&[("Tăng/Giảm", "mv"), ("Ngày", "date"), ("Mã tài sản", "code"), ("Tên tài sản", "name"), ("Loại", "category_name"), ("Phân loại", "kind_text"), ("Số lượng", "quantity"), ("Nguyên giá (đồng)", "original_cost"), ("Hao mòn lũy kế khi giảm (đồng)", "dec_accumulated"), ("Giá trị còn lại khi giảm (đồng)", "dec_remaining"), ("Giá trị thu hồi (đồng)", "dec_recovery"), ("Phòng sử dụng", "department_name"), ("Lý do", "reason")]);
            let mut rows = vec![];
            for mut a in arr(&d["increases"]) {
                a["mv"] = json!("Tăng");
                a["date"] = a["increase_date"].clone();
                let src = if text(&a, "source_name").is_empty() { "chưa rõ nguồn" } else { text(&a, "source_name") };
                a["reason"] = json!(format!("Ghi tăng ({src})"));
                a["kind_text"] = json!(lbl(KIND, text(&a, "kind")));
                rows.push(a);
            }
            for mut a in arr(&d["decreases"]) {
                a["mv"] = json!("Giảm");
                a["date"] = a["decrease_date"].clone();
                a["reason"] = a["decrease_reason"].clone();
                a["kind_text"] = json!(lbl(KIND, text(&a, "kind")));
                a["dec_accumulated"] = a["accumulated"].clone();
                a["dec_remaining"] = a["remaining"].clone();
                a["dec_recovery"] = a["recovery_value"].clone();
                rows.push(a);
            }
            (format!("tang-giam-tai-san-{}-{}", text(d, "from"), text(d, "to")), c, rows)
        }
        _ => {
            let mut c = cols(&[("Mã tài sản", "code"), ("Tên tài sản", "name"), ("Loại", "category_name"), ("Ngày đưa vào sử dụng", "in_use_date"), ("Nguyên giá (đồng)", "original_cost"), ("Tỷ lệ (%/năm)", "rate"), ("Lũy kế đầu năm (đồng)", "accumulated_begin")]);
            c.push((format!("Hao mòn năm {year} (đồng)"), "amount"));
            c.extend(cols(&[("Lũy kế cuối năm (đồng)", "accumulated"), ("Giá trị còn lại (đồng)", "remaining"), ("Đã chốt", "closed_text"), ("Phòng sử dụng", "department_name")]));
            let mut rows: Vec<Value> = arr(&d["items"]).into_iter().map(|mut x| {
                x["closed_text"] = json!(if x["closed"] == true { "Có" } else { "" });
                x
            }).collect();
            rows.push(total_row(&d["totals"], "name", "TỔNG CỘNG"));
            (format!("bang-hao-mon-{year}"), c, rows)
        }
    }
}

fn build(cols: &Cols, rows: &[Value]) -> Result<Vec<u8>, XlsxError> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    let bold = Format::new().set_bold();
    for (i, (label, _)) in cols.iter().enumerate() {
        ws.write_with_format(0, i as u16, label.as_str(), &bold)?;
    }
    for (r, row) in rows.iter().enumerate() {
        for (i, (_, key)) in cols.iter().enumerate() {
            let (rr, cc) = ((r + 1) as u32, i as u16);
            match &row[*key] {
                // Ghi số là số, chữ là chữ: chữ bắt đầu bằng "=" không bị Excel tính thành công thức.
                Value::Number(n) => {
                    ws.write_number(rr, cc, n.as_f64().unwrap_or(0.0))?;
                }
                Value::String(s) if !s.is_empty() => {
                    ws.write_string(rr, cc, s)?;
                }
                _ => {}
            }
        }
    }
    wb.save_to_buffer()
}

pub(crate) fn workbook(report: &str, data: &Value, part: &str) -> Option<(String, Vec<u8>)> {
    let (name, cols, rows) = layout(report, data, part);
    build(&cols, &rows).ok().map(|b| (format!("{name}.xlsx"), b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_cong_cu_gop_nhom_va_co_dong_tong() {
        let d = json!({ "groups": [{ "department_name": "P1", "items": [{ "code": "C1", "quantity": 2 }] }], "totals": { "quantity": 2, "value": 10 } });
        let (_, _, rows) = layout("tools", &d, "");
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["department_name"], "P1");
        assert_eq!(rows[1]["original_cost"], 10);
        assert!(workbook("tools", &d, "").is_some());
    }
}
