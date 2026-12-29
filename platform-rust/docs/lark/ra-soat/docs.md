# Rà soát bản vẽ cũ: Văn bản – Văn thư (`docs`)

> **Bản vẽ:** `platform-rust/mockups/docs.html` (**181 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/docs/` (**36 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/docs.md`
> **Đánh giá nhanh:** **Đã dựng lại 28/12 (Đợt 5 Gói 2)** — Đã gỡ CDN ngoài, khớp đủ các thẻ chính và trạng thái D1 của màn thật.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `docs.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Văn bản – Văn thư NĐ 30/2020 (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 181 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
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


---

## 4. Cập nhật Đợt 5 (28/12/2026)
- Đã dựng lại `platform-rust/mockups/docs.html` dựa trên `*View.vue` thật, kèm chú thích HTML liệt kê tệp `.vue` đã đọc.
- Đã gỡ bỏ hoàn toàn CDN Google Fonts, dùng ngăn phông tự lưu theo `DESIGN.md`.
- Còn giản lược ở mức bản vẽ: một số modal/biểu mẫu chi tiết lồng sâu và xuất báo cáo động vẫn minh họa bằng nút mô phỏng (toast) thay vì tải dữ liệu thật.

## 5. Làm sâu Đợt 6 (29/12/2026)
- Dựng đầy đủ cả 8 thẻ của `DocsView.vue`/`DocsShell.vue`: `Văn bản đến`, `Văn bản đi`, `Văn bản nội bộ` (kèm cây lọc sổ/loại/năm), `Kho lưu trữ` (kèm `Hồ sơ` / `Phiếu mượn`), `Sổ văn bản` (4 sổ NĐ 30), `Thống kê` (4 thẻ số liệu, biểu đồ thanh ngang, bảng quá hạn), `Cấp số` (xin giữ số & duyệt), `Thiết lập` (5 thẻ con).
- Mỗi bảng có đúng tên cột nguồn thật và ≥ 5 dòng dữ liệu giả vô hại `(mẫu)`; có câu rỗng riêng từng thẻ; 3 drawer chi tiết + 5 modal (`Vào sổ VB đến`, `Soạn dự thảo văn bản đi`, `Gửi yêu cầu giữ số`, `Cấu hình ký hiệu & dãy số`, `Mục lục văn bản A4`).
- Đảm bảo 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
