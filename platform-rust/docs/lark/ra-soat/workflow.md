# Rà soát bản vẽ cũ: Quy trình (`workflow`)

> **Bản vẽ:** `platform-rust/mockups/workflow.html` (**166 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/workflow/` (**24 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/workflow.md`
> **Đánh giá nhanh:** **Đã dựng lại 28/12 (Đợt 5 Gói 2)** — Đã gỡ CDN ngoài, khớp đủ các thẻ chính và trạng thái D1 của màn thật.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `workflow.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Quy trình nghiệp vụ (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 166 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | WfActionModal.vue, WfBoardTab.vue, WfCondEditor.vue, WfDataFields.vue, WfFieldEditor.vue, wfFormula.js, WfHandlersTab.vue, WfImportModal.vue, WfJobDrawer.vue, WfJobExtraModals.vue, WfJobFormModal.vue, WfJobsTab.vue, WfPrintModal.vue, WfPrintPreview.vue, WfReportTab.vue, ... (+9 tệp) | Tổng cộng **24 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/workflow.html`:
- Tiêu đề: Quy trình nghiệp vụ (Workflow)

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo phiếu quy trình`
- `Bước 1 · Xong`
- `Bước 2 · Hiện tại`
- `Bước 2/4 · Hạn SLA còn 4h`
- `Bước 3`
- `Bước 4`
- `Chưa thể chuyển bước:`
- `Chuyển tiếp bước`
- `D1 Full States`
- `Đánh dấu thất bại`
- `Điều hành quy trình`
- `Đính kèm ngay`
- `Kéo ngược`
- `Kéo ngược bước (Rollback)`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/workflow/` không xuất hiện trong `workflow.html`)*
- `Biểu mẫu`
- `Bỏ qua cột này`
- `Bước`
- `Bước hiện tại`
- `Các bước`
- `Chờ tôi`
- `Chờ tôi xử lý`
- `Chưa đến`
- `Có nhãn`
- `Công thức`
- `Của nhân viên tôi`
- `Đã hủy`
- `Đã qua — chỉ đọc`
- `Đã xử lý`
- `Đang chạy`
- `Đang theo dõi`
- `+ Thêm trường`
- `+ Tiêu đề nhóm`
- `Bạn có quyền xử lý phiếu này.`
- `bạn xử lý thay`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `NGƯỜI TẠO PHIẾU`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **24 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `workflow.html` chỉ có **166 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.


---

## 4. Cập nhật Đợt 5 (28/12/2026)
- Đã dựng lại `platform-rust/mockups/workflow.html` dựa trên `*View.vue` thật, kèm chú thích HTML liệt kê tệp `.vue` đã đọc.
- Đã gỡ bỏ hoàn toàn CDN Google Fonts, dùng ngăn phông tự lưu theo `DESIGN.md`.
- Còn giản lược ở mức bản vẽ: một số modal/biểu mẫu chi tiết lồng sâu và xuất báo cáo động vẫn minh họa bằng nút mô phỏng (toast) thay vì tải dữ liệu thật.

## 5. Làm sâu Đợt 6 (29/12/2026)
- Dựng đầy đủ cả 5 thẻ của `WorkflowView.vue`: `Phiếu` (5 KPI, phạm vi, bảng + hàng loạt), `Bảng theo bước` (Kanban 5 cột), `Quy trình` (bảng mẫu + drawer), `Báo cáo quy trình` (6 KPI, bảng theo bước + thanh chậm, lý do thất bại), `Người xử lý` (4 KPI, bảng 11 cột).
- Mỗi bảng ≥ 5 dòng mẫu (trừ `Báo cáo theo bước` có 4 bước đúng quy trình mẫu); câu rỗng riêng từng thẻ; 2 drawer (`Chi tiết phiếu`, `Chi tiết quy trình`) + 3 modal (`Khởi tạo phiếu`, `Chuyển bước hàng loạt`, `Phiếu xử lý công việc A4`).
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
