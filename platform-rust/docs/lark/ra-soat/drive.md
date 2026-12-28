# Rà soát bản vẽ cũ: Kho tệp & Tài liệu (`drive`)

> **Bản vẽ:** `platform-rust/mockups/drive.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/drive/` (**14 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/drive.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `drive.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Kho tài liệu dùng chung (Drive) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | docHtml.js, DriveDocEditor.vue, DriveFileDrawer.vue, DriveMoveModal.vue, DriveNameModal.vue, DriveQuotaBar.vue, DriveQuotaModal.vue, DriveShareModal.vue, DriveStatsModal.vue, DriveTextEditor.vue, DriveTree.vue, driveUtils.js, DriveVersionModal.vue, useSoftLock.js | Tổng cộng **14 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/drive.html`:
- Tiêu đề: Kho tài liệu dùng chung (Drive)
- Tiêu đề: Hồ sơ Ban QLDA · 4.2 / 10 GB

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `D1 · drive`
- `Design System`
- `Hồ sơ Ban QLDA · 4.2 / 10 GB`
- `Kho tài liệu dùng chung (Drive)`
- `Thư mục này chưa có tệp nào`
- `Tiêu đề / Nội dung chính *`
- `Workplace`
- `Xem chi tiết`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/drive/` không xuất hiện trong `drive.html`)*
- `• Danh sách`
- `Chỉ nội dung`
- `Chỉ xem`
- `Chỉnh sửa`
- `Đã dùng`
- `Hạn mức`
- `Hoàn tác`
- `Kẻ ngang`
- `Kèm tên tài liệu làm tiêu đề`
- `Không có quyền`
- `Làm lại`
- `Quản lý`
- `Theo người`
- `Theo phòng`
- `Xem, thêm mới`
- `Xóa định dạng`
- `Bạn đang giữ khóa sửa`
- `Bản hiện hành`
- `Bảng`
- `Bỏ liên kết`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `docHtml.js, DriveDocEditor.vue, DriveFileDrawer.vue, DriveMoveModal.vue, DriveNameModal.vue, DriveQuotaBar.vue, DriveQuotaModal.vue, DriveShareModal.vue, DriveStatsModal.vue, DriveTextEditor.vue, DriveTree.vue, driveUtils.js, DriveVersionModal.vue, useSoftLock.js`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **14 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `drive.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
