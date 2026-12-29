# Rà soát bản vẽ cũ: Quản lý Tài sản (`assets`)

> **Bản vẽ:** `platform-rust/mockups/assets.html` (**173 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/assets/` (**20 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/assets.md`
> **Đánh giá nhanh:** **Đã dựng lại 28/12 (Đợt 5 Gói 2)** — Đã gỡ CDN ngoài, khớp đủ các thẻ chính và trạng thái D1 của màn thật.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `assets.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Quản lý Tài sản công (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 173 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | AssetDrawer.vue, AssetFormModal.vue, AssetListTab.vue, AssetPicker.vue, assetsShared.js, AstTable.vue, AuditDetail.vue, AuditPrint.vue, AuditsTab.vue, CatalogTab.vue, FieldsModal.vue, ImportTab.vue, MineTab.vue, MoveConfirm.vue, MoveDrawer.vue, ... (+5 tệp) | Tổng cộng **20 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/assets.html`:
- Tiêu đề: Sổ Tài sản công & Kiểm kê QR

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Ghi tăng tài sản`
- `Chờ bảo trì`
- `Chưa có tài sản nào thuộc bộ lọc`
- `D1 Full States`
- `Đang sử dụng`
- `Đặt lịch tài nguyên`
- `Điều chuyển`
- `Ghi tăng tài sản mới`
- `Kiểm kê QR di động · 375px`
- `Lưu tài sản`
- `Mã TS`
- `Máy in khổ A3 dùng chung`
- `Máy trạm đo đạc hiện trường`
- `Nhập từ CSV`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/assets/` không xuất hiện trong `assets.html`)*
- `% nguyên giá`
- `%/năm`
- `Ảnh tài sản (1 ảnh)`
- `Ảnh và chứng từ`
- `Báo`
- `Bảo dưỡng (tháng)`
- `Bảo dưỡng định kỳ`
- `Bảo dưỡng gần nhất`
- `Biên bản`
- `Biến động`
- `Chênh lệch`
- `Chi phí`
- `Chi phí thực tế`
- `Chu kỳ bảo dưỡng (tháng)`
- `Còn lại`
- `Đã bảo dưỡng`
- `Ai được làm gì`
- `Báo hỏng / mất`
- `Báo hỏng / mất tôi đã gửi`
- `Bắt buộc nhập`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `AssetDrawer.vue, AssetFormModal.vue, AssetListTab.vue, AssetPicker.vue, assetsShared.js, AstTable.vue, AuditDetail.vue, AuditPrint.vue, AuditsTab.vue, CatalogTab.vue, FieldsModal.vue, ImportTab.vue, MineTab.vue, MoveConfirm.vue, MoveDrawer.vue, ... (+5 tệp)`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **20 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `assets.html` chỉ có **173 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.


---

## 4. Cập nhật Đợt 5 (28/12/2026)
- Đã dựng lại `platform-rust/mockups/assets.html` dựa trên `*View.vue` thật, kèm chú thích HTML liệt kê tệp `.vue` đã đọc.
- Đã gỡ bỏ hoàn toàn CDN Google Fonts, dùng ngăn phông tự lưu theo `DESIGN.md`.
- Còn giản lược ở mức bản vẽ: một số modal/biểu mẫu chi tiết lồng sâu và xuất báo cáo động vẫn minh họa bằng nút mô phỏng (toast) thay vì tải dữ liệu thật.

## 5. Làm sâu Đợt 6 (29/12/2026)
- Dựng đầy đủ cả 8 thẻ của `AssetsView.vue`: `Của tôi` (khối chờ nhận bàn giao + 4 KPI + bảng), `Sổ tài sản` (4 KPI + bảng 5 dòng mẫu + In tem QR), `Biến động`, `Kiểm kê` (tiến độ kiểm kê), `Báo cáo` (5 thẻ con + bảng nhóm), `Nhập Excel/CSV`, `Danh mục` (Loại tài sản / Địa điểm / Nguồn), `Cấu hình` (kèm trường tùy biến).
- Có câu rỗng riêng từng thẻ; 1 drawer (`Chi tiết tài sản` + SVG QR minh họa `/assets/code/{mã}`) + 4 modal (`Ghi tăng / Sửa tài sản`, `Lập biên bản tài sản`, `Tạo đợt kiểm kê`, `In tem QR`).
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
