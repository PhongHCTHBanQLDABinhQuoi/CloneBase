# Rà soát bản vẽ cũ: Tự động hóa (`automation`)

> **Bản vẽ:** `platform-rust/mockups/automation.html` (**600 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/automation/` (**14 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/automation.md`
> **Đánh giá nhanh:** **Khá đầy đủ** — Đề nghị: **Cập nhật nhẹ / đối chiếu bổ sung**
> **Lưu ý riêng:** Đã có thêm 3 bản vẽ thế hệ mới cho trình dựng luồng: `automation-builder.html`, `automation-runs.html`, `automation-steps.html` (kèm đặc tả `docs/lark/automation-flow-builder.md`).

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `automation.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Liên kết tự động & Bot (Lark Automation) — Mockup bql-platform | — |
| Kích thước | 600 dòng | Tương đối chi tiết |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Có nạp Google Fonts ngoài (nên gỡ để mở ngoại tuyến) | — |
| Tệp nguồn màn thật | ActionEditor.vue, FieldInput.vue, HookPanel.vue, meta.js, RecipientEditor.vue, RecipientList.vue, RuleDrawer.vue, RuleEditor.vue, RulesTab.vue, RunDrawer.vue, RunsList.vue, ScheduleFields.vue, TemplatesTab.vue, TestModal.vue | Tổng cộng **14 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/automation.html`:
- Trình dựng luồng (Khi – Nếu – Thì)
- Kho mẫu có sẵn (4)
- Tiêu đề: Liên kết tự động & Bot

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Tạo luật mới`
- `AND`
- `Bảng dữ liệu`
- `Bước #1`
- `Bước #2`
- `Cảnh báo lỗi:`
- `chain_depth <= 5`
- `Chạy thử (Dry-run)`
- `Chọn sự kiện kích hoạt`
- `Chưa có luật tự động nào được bật`
- `Chuỗi độ sâu`
- `Cộng tác & Tự động`
- `Cuộc họp mới → Gửi thẻ RSVP vào kênh`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/automation/` không xuất hiện trong `automation.html`)*
- `Bỏ qua`
- `Chạy dưới danh nghĩa`
- `Cột ngày của bảng dữ liệu`
- `Đang chạy`
- `Đang tắt`
- `Đối tượng đọc lại`
- `Dữ liệu sự kiện`
- `Hạn công việc`
- `Kết quả`
- `Không đặt hạn`
- `Kích hoạt`
- `Lần gần nhất`
- `Lỗi`
- `Lỗi một phần`
- `Luật`
- `Lý do, lỗi`
- `Bật luật sau khi lưu`
- `Biến dùng trong tiêu đề, nội dung`
- `Bộ lọc:`
- `Bỏ qua chống vòng lặp`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- *(Chưa trích được nhãn thẻ tự động — đối chiếu chi tiết trong `ActionEditor.vue, FieldInput.vue, HookPanel.vue, meta.js, RecipientEditor.vue, RecipientList.vue, RuleDrawer.vue, RuleEditor.vue, RulesTab.vue, RunDrawer.vue, RunsList.vue, ScheduleFields.vue, TemplatesTab.vue, TestModal.vue`)*
- **Độ chênh độ sâu:** giao diện thật hiện gồm **14 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `automation.html` chỉ có **600 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật nhẹ / đối chiếu bổ sung**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.
