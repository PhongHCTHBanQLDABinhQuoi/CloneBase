# API thiếu hoặc trả lỗi — phát hiện khi dựng giao diện

> Antigravity ghi vào đây thay vì bịa dữ liệu; phiên Claude Nền xử lý phía máy chủ.

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|
| hrm | GET /api/hrm/meta (chưa có) | — | Không có tuyến trả cờ quyền cấp phân hệ; FE đang mượn `can_manage` của GET /decisions và `can_review` của GET /changes | Hiện/ẩn thẻ Danh mục, Giấy tờ, nút quản lý vị trí |
