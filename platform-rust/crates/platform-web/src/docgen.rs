//! docgen — tiện ích SINH/ĐỌC tài liệu nhị phân dùng CHUNG cho mọi phân hệ (WAVE 8.1).
//!
//! Đây là khoảng trống xuyên suốt lớn nhất khi đối chiếu với Base: hầu hết điểm còn phải proxy
//! sang Node là **xuất/nhập Excel**. Gộp về một chỗ để các lane 8.3 (payroll/hrm/gpmb/ipm/tables/
//! assets/citizen/booking/goals…) gọi chung, thay cho mỗi nơi tự xoay xở.
//!
//! - [`xlsx_bytes`] — dựng 1 sheet (hàng tiêu đề in đậm + các dòng) ⇒ bytes .xlsx để trả về client.
//! - [`read_xlsx`] — đọc sheet đầu của file .xlsx ⇒ ma trận chuỗi, phục vụ nhập liệu (preview/commit).
//!
//! Lib: `rust_xlsxwriter` (ghi) + `calamine` (đọc). docx/PDF có nhu cầu hẹp hơn (mẫu in hợp đồng,
//! đóng dấu chữ ký) nên để lane chuyên biệt tự thêm crate phù hợp qua phối hợp với lane Nền.
#![allow(dead_code)] // Người dùng là các lane 8.3; thêm dần theo từng phân hệ.

use std::io::Cursor;

/// Dựng một workbook .xlsx 1 sheet: hàng 0 là tiêu đề (in đậm), các hàng sau là dữ liệu.
/// Mọi ô ghi dạng chuỗi (giữ nguyên số 0 ở đầu mã hồ sơ/CMND — tránh Excel tự ép kiểu số).
pub fn xlsx_bytes(
    sheet: &str,
    headers: &[&str],
    rows: &[Vec<String>],
) -> anyhow::Result<Vec<u8>> {
    use rust_xlsxwriter::{Format, Workbook};
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    // Tên sheet có giới hạn ký tự/ký tự cấm của Excel — nếu lỗi thì để tên mặc định.
    let _ = ws.set_name(sheet);
    let bold = Format::new().set_bold();
    for (c, h) in headers.iter().enumerate() {
        ws.write_with_format(0, c as u16, *h, &bold)?;
    }
    for (r, row) in rows.iter().enumerate() {
        for (c, val) in row.iter().enumerate() {
            ws.write_string((r + 1) as u32, c as u16, val)?;
        }
    }
    Ok(wb.save_to_buffer()?)
}

/// Đọc sheet ĐẦU TIÊN của file .xlsx thành ma trận chuỗi (gồm cả hàng tiêu đề).
/// Ô số nguyên không kèm `.0`; ô rỗng ⇒ chuỗi rỗng. Dùng cho luồng nhập Excel (preview/commit).
pub fn read_xlsx(bytes: &[u8]) -> anyhow::Result<Vec<Vec<String>>> {
    use calamine::{Data, Reader, Xlsx};
    let mut wb: Xlsx<_> = calamine::open_workbook_from_rs(Cursor::new(bytes.to_vec()))?;
    let range = wb
        .worksheet_range_at(0)
        .ok_or_else(|| anyhow::anyhow!("file .xlsx không có sheet nào"))??;
    let out = range
        .rows()
        .map(|row| {
            row.iter()
                .map(|cell| match cell {
                    Data::Empty => String::new(),
                    Data::String(s) => s.clone(),
                    Data::Float(f) if f.fract() == 0.0 => (*f as i64).to_string(),
                    Data::Int(i) => i.to_string(),
                    Data::Bool(b) => b.to_string(),
                    other => other.to_string(),
                })
                .collect()
        })
        .collect();
    Ok(out)
}
