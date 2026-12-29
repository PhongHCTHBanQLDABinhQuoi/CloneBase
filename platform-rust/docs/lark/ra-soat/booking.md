# Rà soát bản vẽ cũ: Đặt phòng & xe (`booking`)

> **Bản vẽ:** `platform-rust/mockups/booking.html` (**185 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/booking/` (**9 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/booking.md`
> **Đánh giá nhanh:** **Đã cập nhật & gỡ CDN 28/12 (Đợt 5 Gói 3)**.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `booking.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Đặt lịch tài nguyên (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 185 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | BookingActionModal.vue, BookingDetailDrawer.vue, BookingFormModal.vue, BookingListTab.vue, BookingReportTab.vue, BookingResourceFormModal.vue, BookingResourcesTab.vue, bookingShared.js, BookingWeekTab.vue | Tổng cộng **9 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/booking.html`:
- Tiêu đề: Đặt lịch Phòng, Xe công & Thiết bị

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Đặt lịch mới`
- `+ Đặt lịch tài nguyên`
- `Chi tiết lượt đặt · Xe công 7 chỗ`
- `Chọn tài nguyên *`
- `Chưa có lượt đặt nào trong tuần`
- `Cuộc họp ĐTC Q4`
- `D1 Full States`
- `Đặt lịch Phòng, Xe công & Thiết bị`
- `Đặt lịch tài nguyên`
- `Đặt phòng họp / Xe công / Thiết bị`
- `Đổi sang Phòng B`
- `Duyệt đặt xe nhanh · 375px`
- `Duyệt lịch đặt`
- `Duyệt xe`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/booking/` không xuất hiện trong `booking.html`)*
- `Chờ duyệt, đã duyệt`
- `Chờ tôi duyệt`
- `Của tôi`
- `Đã hoàn thành`
- `Đã hủy`
- `Duyệt`
- `Ghi chú`
- `Hằng ngày`
- `Hằng tuần`
- `Km cuối`
- `Km đầu`
- `Lái xe, số km`
- `Loại`
- `Lý do hủy`
- `Lý do từ chối`
- `Mọi thời điểm`
- `Bắt đầu *`
- `Biển số`
- `Bỏ qua ngày nghỉ lễ`
- `Chi phí nhiên liệu (đồng)`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `BookingActionModal.vue, BookingDetailDrawer.vue, BookingFormModal.vue, BookingListTab.vue, BookingReportTab.vue, BookingResourceFormModal.vue, BookingResourcesTab.vue, bookingShared.js, BookingWeekTab.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **9 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `booking.html` chỉ có **185 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật vừa**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.

## 4. Làm sâu Đợt 6 (29/12/2026)
- Dựng đủ 4 thẻ của `BookingView.vue` (`Lịch tuần`, `Danh sách`, `Tài nguyên`, `Báo cáo sử dụng`), 2 KPI, modal `Đặt lịch tài nguyên`.
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
