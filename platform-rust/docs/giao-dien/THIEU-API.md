# API thiếu hoặc trả lỗi — phát hiện khi dựng giao diện

> Antigravity ghi vào đây thay vì bịa dữ liệu; phiên Claude Nền xử lý phía máy chủ.

| Phân hệ | METHOD đường dẫn | Đã gửi gì (tóm tắt) | Kết quả (mã lỗi, lời báo) | Cần cho chức năng nào |
|---|---|---|---|---|
| onboarding | GET/POST /api/onboarding/items/{iid}/form | - | Rust luôn trả 400 (chờ hrm) | Biểu mẫu cá nhân; chưa nên bật PORTED_MODULES |
| onboarding | PUT /api/onboarding/template-items/{iid}, PUT /items/{iid} | chuỗi rỗng | Giữ giá trị cũ | Xóa mô tả, liên kết, ghi chú |
| onboarding | GET /api/onboarding/meta | - | profile_fields rỗng | Nhãn trường hồ sơ |
| goals | GET /api/goals | - | can_edit không tính cây khóa; can_checkin không tính mục tiêu hủy; thiếu cờ tạo/nhập theo kỳ | Ẩn/hiện nút |
| training | POST /api/training/attempts/{aid}/grade | - | Không ghi graded_by | Tên người chấm |
| training | POST /api/training/attempts/{aid}/submit | thiếu answers | Ghi đè đáp án đã lưu thành rỗng | Nộp bài |
| esign | POST /api/esign | vai trò number | Luôn từ chối | Tạo hồ sơ có bước cấp số |
| esign | POST /api/esign/verify, verify_url | - | Thông báo cũ "chưa đóng dấu"; verify_url trỏ giao diện cũ /#/ | Xác minh |
| admin | POST /api/admin/users | users.manage, không roles.manage | 403 (Node chỉ kiểm khi gửi roles) | hr tạo tài khoản |
| kpi | GET /api/kpi/violations, /annual/{id}, /quarter | - | Thiếu cờ xuất Phụ lục II, actions.recompute, cờ kiến nghị/trả lời theo dòng | Ẩn/hiện nút |
