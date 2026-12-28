# Rà soát bản vẽ cũ: Ký điện tử nội bộ (`esign`)

> **Bản vẽ:** `platform-rust/mockups/esign.html` (**120 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/esign/` (**15 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/esign.md`
> **Đánh giá nhanh:** **Lạc hậu nặng** — Đề nghị: **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `esign.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Ký điện tử nội bộ (E-Sign) — Mockup bql-platform | — |
| Kích thước | 120 dòng | Khung tóm tắt sơ khai, thiếu nhiều màn con |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | constants.js, EsignBatchModal.vue, EsignBrief.vue, EsignCreateModal.vue, EsignDetail.vue, EsignListTab.vue, EsignNumberModal.vue, EsignRecordView.vue, EsignReportTab.vue, EsignSettingsModal.vue, EsignSignatureModal.vue, EsignSignaturesTab.vue, EsignSignModal.vue, EsignVerifyTab.vue, PdfViewer.vue | Tổng cộng **15 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/esign.html`:
- Tiêu đề: Ký điện tử nội bộ (E-Sign)
- Tiêu đề: To_trinh_ke_hoach_Q4.pdf · Bước 2/2

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo mới`
- `D1 · esign`
- `Design System`
- `Duyệt nhanh`
- `Không có văn bản nào chờ bạn ký`
- `Ký điện tử nội bộ (E-Sign)`
- `Phê duyệt / Xác nhận`
- `Tiêu đề / Nội dung chính *`
- `To_trinh_ke_hoach_Q4.pdf · Bước 2/2`
- `Trả lại`
- `Workplace`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/esign/` không xuất hiện trong `esign.html`)*
- `Cập nhật`
- `Cấp số, ngày ban hành`
- `Chờ ký`
- `Chờ tôi xác nhận`
- `Chữ ký`
- `Chưa đến lượt`
- `Chưa đến lượt tôi`
- `Đã ký`
- `Đã từ chối`
- `Đã vô hiệu`
- `Đã xác nhận`
- `Đề xuất`
- `Đen`
- `Đến lượt`
- `Đến lượt tôi ký`
- `Hạn ký`
- `Biên bản ký (bản in)`
- `Biên bản ký (PDF)`
- `BIÊN BẢN KÝ ĐIỆN TỬ NỘI BỘ`
- `Bỏ lọc`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `constants.js, EsignBatchModal.vue, EsignBrief.vue, EsignCreateModal.vue, EsignDetail.vue, EsignListTab.vue, EsignNumberModal.vue, EsignRecordView.vue, EsignReportTab.vue, EsignSettingsModal.vue, EsignSignatureModal.vue, EsignSignaturesTab.vue, EsignSignModal.vue, EsignVerifyTab.vue, PdfViewer.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **15 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `esign.html` chỉ có **120 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Thay mới hoặc bỏ (chỉ là khung 120 dòng)**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
