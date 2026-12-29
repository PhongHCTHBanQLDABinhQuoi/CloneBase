# Rà soát bản vẽ cũ: Đề xuất – Tờ trình (`requests`)

> **Bản vẽ:** `platform-rust/mockups/requests.html` (**198 dòng**, cập nhật lần cuối **2026-12-10**)
> **Giao diện thật:** `platform-rust/web/src/views/requests/` (**16 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/requests.md`
> **Đánh giá nhanh:** **Đã dựng lại 28/12 (Đợt 5 Gói 2)** — Đã gỡ CDN ngoài, khớp đủ các thẻ chính và trạng thái D1 của màn thật.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `requests.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Đề xuất & Phê duyệt (D1 1-1) — Mockup bql-platform | — |
| Kích thước | 198 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | ConditionTreeEditor.vue, ConditionValue.vue, DynamicFieldDisplay.vue, DynamicFormFields.vue, RequestActionModals.vue, RequestDetailSide.vue, RequestDetailView.vue, RequestFormModal.vue, RequestPrintSheet.vue, RequestReportView.vue, requestsShared.js, RequestSteps.vue, RequestTypeEditorView.vue, RequestTypePickerModal.vue, RequestTypesView.vue, ... (+1 tệp) | Tổng cộng **16 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/requests.html`:
- Tiêu đề: Đề xuất & Phê duyệt (Lark Flow)
- Tiêu đề: Tạo đề xuất mới

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo đề xuất`
- `Bước 1 · Khởi tạo & Gửi duyệt`
- `Bước 2 · Trưởng phòng HC-TH duyệt`
- `Bước 3 · Lãnh đạo Ban ký số`
- `Chi tiết luồng duyệt · ĐX-2026-0184`
- `Chờ bước 2`
- `Có ủy quyền thay mặt`
- `Cổng thông tin`
- `D1 · requests`
- `đang nằm trong luồng trình ký.`
- `Đề nghị cấp văn phòng phẩm quý IV`
- `Đề nghị thanh toán tạm ứng`
- `Đề xuất – Phê duyệt`
- `Đề xuất & Phê duyệt (Lark Flow)`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/requests/` không xuất hiện trong `requests.html`)*
- `Bằng (=)`
- `Bảng nhiều dòng`
- `Biểu mẫu`
- `Bộ đếm`
- `Bỏ qua`
- `Bổ sung người duyệt`
- `Chờ`
- `Chọn`
- `Chọn một người`
- `Chọn nhiều người`
- `Chữ`
- `Chưa đến lượt`
- `Chuyển sang loại khác`
- `Chuyển tiếp duyệt thay`
- `Có chứa`
- `Công thức`
- `+ Tạo việc`
- `+ Thêm`
- `+ Thêm cột`
- `+ Thêm điều kiện`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `Chuyển tiếp duyệt thay`
- `Bổ sung người duyệt`
- `Giao hẳn bước`
- `Gắn nhãn`
- `Chuyển sang loại khác`
- `Tạo đề xuất tương tự`
- `Sao chép liên kết`
- `Hủy đề xuất`
- `Vô hiệu hóa`
- `Xóa đề xuất nháp`
- `Đang chờ`
- `Đã duyệt`
- `Từ chối`
- `Trả lại`
- `Đã hủy`
- `Đã vô hiệu`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **16 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `requests.html` chỉ có **198 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.


---

## 4. Cập nhật Đợt 5 (28/12/2026)
- Đã dựng lại `platform-rust/mockups/requests.html` dựa trên `*View.vue` thật, kèm chú thích HTML liệt kê tệp `.vue` đã đọc.
- Đã gỡ bỏ hoàn toàn CDN Google Fonts, dùng ngăn phông tự lưu theo `DESIGN.md`.
- Còn giản lược ở mức bản vẽ: một số modal/biểu mẫu chi tiết lồng sâu và xuất báo cáo động vẫn minh họa bằng nút mô phỏng (toast) thay vì tải dữ liệu thật.

## 5. Làm sâu Đợt 6 (29/12/2026)
- Dựng đủ 9 phạm vi của `RequestsView.vue` + màn `Loại đề xuất` (5 dòng mẫu) + màn `Thống kê` (4 KPI) + nút `Duyệt hàng loạt`, `Excel`, `Excel nhóm`.
- Có câu rỗng riêng từng màn; 1 drawer (`Chi tiết đề xuất` với bước duyệt) + 2 modal (`Tạo đề xuất mới`, `Duyệt hàng loạt`).
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
