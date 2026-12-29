# Rà soát bản vẽ cũ: Cổng thông tin cá nhân (`portal`)

> **Bản vẽ:** `platform-rust/mockups/portal.html` (**153 dòng**, cập nhật lần cuối **2026-12-10**)
> **Giao diện thật:** `platform-rust/web/src/views/portal/` (**5 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/portal.md`
> **Đánh giá nhanh:** **Đã cập nhật 28/12 (Đợt 5 Gói 3)** — Đã chốt giữ duy nhất `portal.html` và gỡ `portal-workplace.html` (trùng lặp, còn gắn chữ *Lark Workplace* và CDN).
> **Lưu ý riêng:** Ngoài `portal.html` còn có `portal-workplace.html`; cần thống nhất giữ 1 bản chính.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `portal.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Cổng thông tin Workplace (D1 1-1) — Mockup bql-platform | — |
| Kích thước | 153 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | PortalAppsTab.vue, PortalCalendarTab.vue, PortalIcalModal.vue, PortalOverviewTab.vue, PortalQuickLinks.vue | Tổng cộng **5 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/portal.html`:
- Tiêu đề: Cổng thông tin hợp nhất (Workplace)
- Tiêu đề: Tùy chỉnh lối tắt Cổng thông tin

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `Áp dụng bộ lối tắt mặc định`
- `Chấm điểm tháng`
- `Chưa ghim lối tắt phân hệ cá nhân`
- `Cô lập lỗi Widget:`
- `Cổng thông tin`
- `Cổng thông tin hợp nhất (Workplace)`
- `Công việc`
- `Ctrl + K Tìm toàn cục`
- `Cuộc họp`
- `D1 · portal`
- `Đề xuất`
- `Đề xuất (3)`
- `Design System`
- `Kanban & Tiến độ`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/portal/` không xuất hiện trong `portal.html`)*
- `Chưa cập nhật`
- `Chưa có lối tắt nào.`
- `Chức danh`
- `Đang ẩn:`
- `Điện thoại`
- `Đọc gần nhất`
- `Đường dẫn nội bộ`
- `Gọi`
- `Gửi thư`
- `Hồ sơ nhân sự`
- `Hôm nay`
- `Lối tắt của cơ quan`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `PortalAppsTab.vue, PortalCalendarTab.vue, PortalIcalModal.vue, PortalOverviewTab.vue, PortalQuickLinks.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **5 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `portal.html` chỉ có **153 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật vừa**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.

## 4. Làm sâu Đợt 6 (29/12/2026)
- Dựng đủ 3 thẻ của `PortalView.vue` (`Tổng quan cá nhân`, `Kho ứng dụng`, `Lịch của tôi`), 4 KPI, modal `Đồng bộ lịch .ics` (liên kết mẫu, không token thật).
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
