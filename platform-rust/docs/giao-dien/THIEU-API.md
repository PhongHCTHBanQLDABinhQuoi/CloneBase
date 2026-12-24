# API thiếu hoặc trả lỗi — phát hiện khi dựng giao diện

> Antigravity ghi vào đây thay vì bịa dữ liệu; phiên Claude Nền xử lý phía máy chủ.

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|

## delegation (Ủy quyền)

| METHOD đường dẫn | Hiện trạng | Cần cho chức năng nào |
|---|---|---|
| GET /api/delegation?format=csv\|xlsx | Rust chưa tự xuất, chuyển tiếp sang Node | Nút Excel/CSV (tắt Node thì lỗi) |
| (nền) `delegation.start_notice` và thẻ tổng quan | Vẫn chỉ chạy ở Node | Nhắc người nhận khi ủy quyền đặt trước bắt đầu hiệu lực |

## gpmb
- `POST /api/gpmb/import/preview` và `/commit`: không đặt `DefaultBodyLimit` → mặc định axum 2 MB (đọc mã, chưa gọi thử); bản Node nhận 5 MB. Giao diện tạm giới hạn tệp .xlsx 1,4 MB.
