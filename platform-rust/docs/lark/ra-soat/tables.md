# Rà soát bản vẽ cũ: Bảng dữ liệu (`tables`)

> **Bản vẽ:** `platform-rust/mockups/tables.html` (**684 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/tables/` (**19 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/tables.md`
> **Đánh giá nhanh:** **Khá đầy đủ** — Đề nghị: **Cập nhật nhẹ / đối chiếu bổ sung**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `tables.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Bảng dữ liệu đa chiều (Lark Base) — Mockup bql-platform | — |
| Kích thước | 684 dòng | Tương đối chi tiết |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | CellInput.vue, CellValue.vue, ColumnModal.vue, ColumnsTab.vue, FilterSortPanel.vue, FormModal.vue, FormsTab.vue, helpers.js, ImportModal.vue, InlineGrid.vue, LinkPicker.vue, MembersTab.vue, RecordDrawer.vue, RecordsTab.vue, SettingsModal.vue, ... (+4 tệp) | Tổng cộng **19 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/tables.html`:
- Tiêu đề: Bảng dữ liệu: Danh mục Gói thầu & Hợp đồng

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Thêm dòng`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/tables/` không xuất hiện trong `tables.html`)*
- `Bản ghi`
- `Biểu mẫu công khai`
- `Chưa chọn`
- `Cột`
- `Dữ liệu`
- `Excel (.xlsx)`
- `Giảm dần`
- `Lịch`
- `Lưới`
- `Người`
- `Phân quyền`
- `Phòng`
- `Tăng dần`
- `Thỏa một trong`
- `Thỏa tất cả`
- `Thư viện`
- `+ Thêm`
- `Ẩn mặc định`
- `Áp dụng`
- `Bản ghi đang ở thùng rác.`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `CellInput.vue, CellValue.vue, ColumnModal.vue, ColumnsTab.vue, FilterSortPanel.vue, FormModal.vue, FormsTab.vue, helpers.js, ImportModal.vue, InlineGrid.vue, LinkPicker.vue, MembersTab.vue, RecordDrawer.vue, RecordsTab.vue, SettingsModal.vue, ... (+4 tệp)`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **19 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `tables.html` chỉ có **684 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật nhẹ / đối chiếu bổ sung**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
