# Rà soát bản vẽ cũ: Văn bản – Văn thư (`docs`)

> **Bản vẽ:** `platform-rust/mockups/docs.html` (**181 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/docs/` (**36 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/docs.md`
> **Đánh giá nhanh:** **Lạc hậu vừa–nặng** — Đề nghị: **Cập nhật lớn**

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `docs.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Văn bản – Văn thư NĐ 30/2020 (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 181 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | archiveForm.js, ArchiveForm.vue, ColumnPicker.vue, CustomFieldInputs.vue, DocAdvancedSearch.vue, DocArchiveCard.vue, DocBooksModal.vue, DocFieldsPanel.vue, DocLinksCard.vue, DocLoansPanel.vue, DocsArchiveDetail.vue, DocsArchiveIndexPrint.vue, DocsArchiveTab.vue, docsFields.js, DocsImportView.vue, ... (+21 tệp) | Tổng cộng **36 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/docs.html`:
- Tiêu đề: Văn bản đến / đi & Lưu trữ (NĐ 30/2020)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Vào sổ văn bản`
- `Chờ bút phê`
- `D1 Full States`
- `Đã cấp số`
- `Drive & E-Sign`
- `Dự thảo Tờ trình số 19/TTr-BQLDA`
- `Duyệt cấp số`
- `Duyệt cấp số văn bản đi · 375px`
- `Hạn chế truy cập (403):`
- `Hành chính – Văn thư`
- `Hỏa tốc`
- `In phiếu xử lý`
- `Lưu bút phê & Giao việc`
- `Nội dung bút phê`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/docs/` không xuất hiện trong `docs.html`)*
- `Bãi bỏ`
- `Bảo quản`
- `Cấp số`
- `Chỉ đạo`
- `Chờ ban hành`
- `Chờ cấp số, phát hành`
- `Chờ duyệt`
- `Chờ ký`
- `Chờ tôi chỉ đạo/xử lý`
- `Chờ tôi xử lý`
- `Chủ trì`
- `Chủ trì xử lý`
- `Chưa ban hành`
- `Chưa đọc`
- `Chưa phát hành`
- `Chưa xác nhận`
- `+ Liên kết`
- `+ Thêm văn bản`
- `Bản đã ký số (nếu có)`
- `Bản gốc`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `Văn bản đến`
- `Văn bản đi đã phát hành`
- `Dòng`
- `Lỗi, cảnh báo`
- `Trùng`
- `Tất cả`
- `Hợp lệ`
- `Lỗi`
- `Nghi trùng`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **36 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `docs.html` chỉ có **181 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
