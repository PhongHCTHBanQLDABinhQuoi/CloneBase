# Rà soát bản vẽ cũ: Công việc – Dự án (`tasks`)

> **Bản vẽ:** `platform-rust/mockups/tasks.html` (**221 dòng**, cập nhật lần cuối **2026-12-09**)
> **Giao diện thật:** `platform-rust/web/src/views/tasks/` (**18 tệp** .vue/.js)
> **Sổ tay đối chiếu:** `platform-rust/docs/so-tay/tasks.md`
> **Đánh giá nhanh:** **Đã dựng lại 28/12 (Đợt 5 Gói 2)** — Đã gỡ CDN ngoài, khớp đủ các thẻ chính và trạng thái D1 của màn thật.

---

## 1. Thông tin kỹ thuật bản vẽ

| Tiêu chí | Bản vẽ `tasks.html` | Nhận xét |
|---|---|---|
| Tiêu đề HTML | Công việc & Dự án (D1 Full States) — Mockup bql-platform | — |
| Kích thước | 221 dòng | Mỏng, mới phủ màn chính |
| Chế độ Sáng/Tối | Có (`data-theme="dark"`) | — |
| Trạng thái D1 (tải/rỗng/lỗi) | Có mô phỏng cơ bản | — |
| Phụ thuộc ngoài (CDN) | Đã gỡ sạch CDN ngoài (28/12) | — |
| Tệp nguồn màn thật | TaskBulkBar.vue, TaskCalendarView.vue, TaskConfigModal.vue, TaskDetailView.vue, TaskFormModal.vue, TaskGanttView.vue, TaskImportView.vue, TaskKanbanBoard.vue, TaskListTable.vue, TaskProjectDetailView.vue, TaskProjectDocsTab.vue, TaskProjectFieldsPanel.vue, TaskProjectsView.vue, TaskRecurringView.vue, TaskReportView.vue, ... (+3 tệp) | Tổng cộng **18 tệp** |

---

## 2. Bản vẽ đang thể hiện gì

Các thẻ và tiêu đề trích trực tiếp từ `mockups/tasks.html`:
- Tiêu đề: Công việc & Dự án
- Tiêu đề: Kiểm tra khối lượng gói thầu số 02

---

## 3. Khác biệt chính

### 3.1. Bản vẽ có nhưng màn thật không còn dùng đúng chữ đó
*(Cần kiểm tra xem là nhãn giả lập/tóm tắt cũ hay tính năng đã đổi tên)*
- `+ Giao việc mới`
- `Bảng · Kanban · Gantt · Eisenhower`
- `Bảng tin`
- `Cập nhật tiến độ giải ngân tuần 50`
- `Chờ duyệt hoàn thành`
- `Chủ trì: Võ Minh Tuấn · Tiến độ 100%`
- `Chưa có công việc nào khớp bộ lọc`
- `Công việc & Dự án`
- `Công việc & Sản phẩm đầu ra`
- `D1 Full States`
- `Đặng Thu Hà`
- `Đề xuất`
- `FS từ #408`
- `Giao công việc mới`

### 3.2. Màn thật có nhưng bản vẽ thiếu / chưa thể hiện
*(Các thẻ, nút hoặc nhãn trích từ `web/src/views/tasks/` không xuất hiện trong `tasks.html`)*
- `— Bỏ khỏi dự án —`
- `% kế hoạch`
- `% KH`
- `% thực tế`
- `% TT`
- `Báo cáo tiến độ`
- `Bật`
- `Bắt đầu`
- `Bắt đầu thực hiện`
- `Bỏ chế độ xem (về mặc định)`
- `Bỏ nhãn`
- `Cảnh báo`
- `Cảnh báo khi vi phạm`
- `Cấu hình`
- `Chặn lưu khi vi phạm`
- `Chỉ thành viên`
- `+ Mốc dự án`
- `+ Nhóm việc`
- `+ Thêm việc trước`
- `+ Việc con`

### 3.3. Chỗ hai bên khác nhau về cấu trúc / độ phủ
- **Thẻ chính trên màn thật (`*View.vue`):**
- `Đạt`
- `Không đạt`
- `Đã duyệt`
- `Từ chối`
- `Chờ duyệt`
- `Sửa công việc`
- `Nhãn & cờ`
- `Đề nghị gia hạn`
- `Trả lại làm lại`
- `Mở lại việc`
- `Nhân bản việc`
- `Sao chép liên kết`
- `Hủy công việc`
- `Xóa công việc`
- `Chưa đạt`
- `Đã đạt`
- **Độ chênh độ sâu:** giao diện thật hiện gồm **18 tệp** thành phần (tách bảng, biểu mẫu, ngăn chi tiết, báo cáo/in ấn...), trong khi bản vẽ `tasks.html` chỉ có **221 dòng** HTML tĩnh.
- **Khuyến nghị xử lý (chưa sửa trong đợt này):** **Cập nhật lớn**. Nếu giữ lại để trình diễn ngoại tuyến, cần gỡ `@import` Google Fonts.


---

## 4. Cập nhật Đợt 5 (28/12/2026)
- Đã dựng lại `platform-rust/mockups/tasks.html` dựa trên `*View.vue` thật, kèm chú thích HTML liệt kê tệp `.vue` đã đọc.
- Đã gỡ bỏ hoàn toàn CDN Google Fonts, dùng ngăn phông tự lưu theo `DESIGN.md`.
- Còn giản lược ở mức bản vẽ: một số modal/biểu mẫu chi tiết lồng sâu và xuất báo cáo động vẫn minh họa bằng nút mô phỏng (toast) thay vì tải dữ liệu thật.

## 5. Làm sâu Đợt 6 (29/12/2026)
- Dựng đủ 7 phạm vi của `TasksView.vue` + 4 góc nhìn (`Danh sách`, `Kanban`, `Gantt`, `Lịch`) + màn `Thống kê` (4 KPI + Ma trận ưu tiên 4 ô).
- Có câu rỗng riêng từng góc nhìn; 1 drawer (`Chi tiết công việc`) + 1 modal (`Giao công việc mới`).
- 0 CDN ngoài, 0 emoji, Sáng/Tối, vùng chạm ≥ 44×44 px. Chưa kiểm thử trực quan trên trình duyệt.
