# Rà soát bản vẽ cũ: Bảng điều hành (`dashboard`)

> **Bản vẽ:** `platform-rust/mockups/dashboard.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/dashboard/` (**14 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/dashboard.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `dashboard.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Bảng điều hành Lãnh đạo (Dashboard BI) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | boardUtils.js, CompareCard.vue, DashboardBoardEditor.vue, DashboardBoardsView.vue, DashboardBoardView.vue, DashboardCharts.vue, DashboardTabs.vue, DashboardWidgets.vue, DigestModal.vue, MaybeLink.vue, WidgetKpiRank.vue, WidgetProjects.vue, WidgetQuery.vue, WidgetTasks.vue | Tổng cộng **14 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/dashboard.html`:
- Tiêu đề: Bảng điều hành Lãnh đạo (Dashboard BI)
- Tiêu đề: Tổng hợp toàn Ban · Tháng 12/2026

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `Chưa có widget nào được cấu hình`
- `D1 · dashboard`
- `Design System`
- `Tiêu đề / Nội dung chính *`
- `Tổng hợp toàn Ban · Tháng 12/2026`
- `Workplace`
- `Xem chi tiết`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/dashboard/` không xuất hiện trong `dashboard.html`)*
- `Bảng số`
- `Cả rộng`
- `Công việc đang thực hiện`
- `Công việc quá hạn`
- `Cuộc họp tuần này`
- `Đề xuất chờ duyệt`
- `Hoàn thành trong kỳ`
- `Khác`
- `Năm nay`
- `Nửa rộng`
- `Phiếu quy trình đang xử lý`
- `Quý này`
- `Tháng này`
- `Tháng trước`
- `Thanh ngang`
- `Văn bản đến quá hạn`
- `Bảng chưa có widget nào.`
- `Bảng điều hành`
- `Bảng điều hành chung`
- `Bảng tùy chỉnh`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `Bảng của tôi`
- `Được chia sẻ với tôi`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **14 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `dashboard.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
