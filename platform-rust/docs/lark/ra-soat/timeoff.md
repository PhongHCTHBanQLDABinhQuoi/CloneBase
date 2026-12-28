# Rà soát bản vẽ cũ: Nghỉ phép – Công tác (`timeoff`)

> **Bản vẽ:** `platform-rust/mockups/timeoff.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/timeoff/` (**12 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/timeoff.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `timeoff.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Nghỉ phép & Công tác (Timeoff) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | TimeoffBalancesTab.vue, TimeoffCalendarTab.vue, TimeoffCompCard.vue, TimeoffDetailDrawer.vue, TimeoffFormModal.vue, TimeoffImportModal.vue, TimeoffLedgerTab.vue, TimeoffOverviewTab.vue, TimeoffPrintPreview.vue, TimeoffReportTab.vue, TimeoffTemplatesTab.vue, TimeoffTypesTab.vue | Tổng cộng **12 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/timeoff.html`:
- Tiêu đề: Nghỉ phép & Công tác (Timeoff)
- Tiêu đề: Đơn nghỉ phép năm (1.0 ngày)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `Chưa có đơn nghỉ phép nào`
- `D1 · timeoff`
- `Design System`
- `Đơn nghỉ phép năm (1.0 ngày)`
- `Duyệt nhanh`
- `Nghỉ phép & Công tác (Timeoff)`
- `Phê duyệt / Xác nhận`
- `Tiêu đề / Nội dung chính *`
- `Trả lại`
- `Workplace`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/timeoff/` không xuất hiện trong `timeoff.html`)*
- `± Ngày`
- `Ấn định phép năm`
- `Áp dụng cho`
- `Báo cáo biến động`
- `Buổi chiều`
- `Buổi sáng`
- `Cả ngày`
- `Cảnh báo`
- `Cấp đủ đầu năm`
- `Chặn`
- `Chờ`
- `Cơ bản`
- `Còn lại`
- `Cộng dồn hằng tháng`
- `Công tác`
- `Cộng thêm`
- `Áp dụng cho loại (trống = mọi loại)`
- `Bàn giao`
- `Bảng quỹ phép toàn cơ quan / phòng`
- `Biến`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `NGƯỜI DUYỆT`
- `NGƯỜI LÀM ĐƠN`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **12 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `timeoff.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
