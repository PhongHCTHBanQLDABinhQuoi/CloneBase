# Nghỉ phép – Công tác (timeoff): tình trạng bản Rust (14/12/2026)

## Phạm vi
- Xử lý tại Rust: loại nghỉ, cấu hình, đơn (xem trước/tạo/tạo hộ/hàng loạt/sửa/duyệt/từ chối/hủy), lịch, quỹ phép,
  nghỉ bù, báo cáo (JSON/CSV), nhật ký biến động, gắn tệp đính kèm, sự kiện `timeoff.approved`.
- Chuyển tiếp Node (cần kho tệp/docx/xlsx): `/templates*`, `/requests/{id}/docx`, mọi `?format=xlsx`.
- Vẫn do tiến trình Node chạy trên cùng `app.db`: tác vụ nền, hook bàn giao, thẻ tổng quan/tìm kiếm.
  Tắt Node thì các phần này ngừng.

## Kiểm thử
- `cargo test timeoff`: 6 đạt. `kiem-tuyen-gateway.mjs timeoff`: 0 nuốt nhầm, 0 405.
- `tests/contract` (bộ `timeoff-attendance`): 171/171 qua cổng Rust (chỉ bật `timeoff`; chấm công proxy Node), với
  hai can thiệp chỉ dùng khi thử trên DB tạm: (1) áp migration Rust bỏ qua cột trùng; (2) `/api/auth/*` đi thẳng Node.

## Việc của lane Nền (chặn chạy thật qua cổng)
1. Cổng không khởi động được trên DB do Node tạo: migration 0006 báo `duplicate column name: dep_mode`
   (0010 cũng trùng cột).
2. `POST /api/auth/login` của Rust trả khác Node (không có đối tượng `user`).
3. `main.rs` chưa gọi `timeoff::seed_types` (hiện nhờ Node gieo).
4. Sự kiện cần `INTERNAL_EVENT_SECRET` đặt giống nhau ở hai bên.

## Còn khác Node
- Nhập quỹ phép từ Excel: nhận dòng tiêu đề đơn giản hơn (chưa bỏ dấu).
