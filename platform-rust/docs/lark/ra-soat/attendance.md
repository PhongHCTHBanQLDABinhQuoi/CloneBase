# Rà soát bản vẽ cũ: Chấm công & Phân ca (`attendance`)

> **Bản vẽ:** `platform-rust/mockups/attendance.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/attendance/` (**11 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/attendance.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `attendance.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Chấm công & Phân ca (Attendance) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | ConfigTab.vue, FormModal.vue, MyTab.vue, print.js, PunchesTab.vue, RequestDrawer.vue, RequestsTab.vue, ScheduleTab.vue, shared.js, TimesheetTab.vue, TodayTab.vue | Tổng cộng **11 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/attendance.html`:
- Tiêu đề: Chấm công & Phân ca (Attendance)
- Tiêu đề: Bảng công tháng 12/2026 · Ca hành chính

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `Chấm công & Phân ca (Attendance)`
- `Chưa có dữ liệu chấm công tuần này`
- `D1 · attendance`
- `Design System`
- `Duyệt nhanh`
- `Lưu`
- `Phê duyệt / Xác nhận`
- `Tiêu đề / Nội dung chính *`
- `Workplace`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/attendance/` không xuất hiện trong `attendance.html`)*
- `Áp dụng cho`
- `Áp dụng toàn cơ quan`
- `Bán kính (m)`
- `Ca làm việc`
- `Cách chấm công`
- `Cách kiểm tra`
- `Cách kiểm tra chấm công`
- `Cấp duyệt bảng công`
- `Chế độ`
- `Chờ tôi duyệt`
- `Chưa khai`
- `Chưa xác nhận`
- `Có ý kiến`
- `Công`
- `Công chuẩn`
- `Công thực`
- `Bảng`
- `Bảng công tháng này đã chốt.`
- `Bỏ thay đổi`
- `Ca mở`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `ConfigTab.vue, FormModal.vue, MyTab.vue, print.js, PunchesTab.vue, RequestDrawer.vue, RequestsTab.vue, ScheduleTab.vue, shared.js, TimesheetTab.vue, TodayTab.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **11 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `attendance.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
