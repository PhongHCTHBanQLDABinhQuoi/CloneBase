# Rà soát bản vẽ cũ: Hội nhập – nghỉ việc (`onboarding`)

> **Bản vẽ:** `platform-rust/mockups/onboarding.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/onboarding/` (**12 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/onboarding.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `onboarding.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Hội nhập & Bàn giao (Onboarding) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | ItemEditModal.vue, onboardingShared.js, PersonChip.vue, ProcessDetail.vue, ProcessList.vue, SelfFormModal.vue, SettingsModal.vue, StartModal.vue, TemplateDetail.vue, TemplateFormModal.vue, TemplateItemModal.vue, TemplateList.vue | Tổng cộng **12 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/onboarding.html`:
- Tiêu đề: Hội nhập & Bàn giao (Onboarding)
- Tiêu đề: Đợt #OB-2026-08 · Tiến độ 67% (4/6 việc)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `D1 · onboarding`
- `Design System`
- `Hội nhập & Bàn giao (Onboarding)`
- `Tiêu đề / Nội dung chính *`
- `Workplace`
- `Xem chi tiết`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/onboarding/` không xuất hiện trong `onboarding.html`)*
- `Bắt đầu`
- `Của tôi`
- `Đã dùng`
- `Đang chờ`
- `Đầu mục`
- `Đầu mục tôi phụ trách`
- `Ghi chú`
- `Hạn dự kiến`
- `Hội nhập và nghỉ việc`
- `Kết quả, ghi chú`
- `Loại`
- `Lý do`
- `Lý do hủy`
- `Mẫu quy trình`
- `Mọi loại`
- `Mọi trạng thái`
- `Bỏ qua`
- `bởi`
- `Cấu hình`
- `Chính người mới`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `ItemEditModal.vue, onboardingShared.js, PersonChip.vue, ProcessDetail.vue, ProcessList.vue, SelfFormModal.vue, SettingsModal.vue, StartModal.vue, TemplateDetail.vue, TemplateFormModal.vue, TemplateItemModal.vue, TemplateList.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **12 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `onboarding.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
