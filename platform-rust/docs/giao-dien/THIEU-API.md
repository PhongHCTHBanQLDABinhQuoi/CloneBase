# API thiếu hoặc trả lỗi — phát hiện khi dựng giao diện

> Antigravity ghi vào đây thay vì bịa dữ liệu; phiên Claude Nền xử lý phía máy chủ.

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|
| automation | `POST /api/automation/rules/{id}/test` (execute), `POST /api/automation/runs/{runId}/retry` | hành động `workflow`, webhook `https://` | 400, bản Rust chưa chạy được | Chạy thật, chạy lại |
| drive | `GET /api/drive/search` | từ khóa | không trả `favorite` | Bỏ yêu thích từ kết quả tìm |
| drive | `GET /api/drive/folders/{id}` | — | không trả `favorite`, `updated_by_name` | Chi tiết thư mục |
| drive, chat | `POST /api/files`, `GET /api/files/{id}`, `GET /api/chat/presence` | — | chưa port, phụ thuộc Node qua proxy | Tải tệp, trạng thái trực tuyến |
| chat | `GET /api/chat/assistant` | — | không trả `roles` | Cấu hình trợ lý |
| chat | `GET /api/chat/conversations/{id}` | — | không có cờ quyền webhook | Ẩn/hiện webhook |
| chat | `GET /api/auth/me` | — | không trả phòng đang quản lý, phân hệ được dùng | Kênh theo phòng, nút lập đề xuất |
| meetings | `POST /api/meetings/{id}/guests/send` | — | chỉ có ở Node | Gửi giấy mời |
| meetings | `GET /api/meetings/meta`, `GET /api/meetings/{id}` | — | `mail_configured` luôn `false`; `templates` luôn `[]` | Gửi thư, chọn mẫu |
| meetings | `GET /api/meetings/{id}` | — | `agenda` (chuỗi) bị mảng mục chương trình ghi đè | Nội dung dự kiến |
| workflow | `GET /api/workflow/jobs`, `GET /api/workflow/jobs/{id}` | — | thiếu cờ thao tác hàng loạt, mở khóa tệp | Ẩn/hiện nút |
| workflow | `POST /api/workflow/templates/{id}/print-templates` | — | còn proxy sang Node | Thêm mẫu in |
