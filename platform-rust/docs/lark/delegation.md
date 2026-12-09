# Đặc tả D1: Ủy quyền phê duyệt (`delegation`)

> **Phân hệ:** `delegation` (Ủy quyền tạm thời khi vắng mặt) · **Đích triển khai:** `platform-rust` (`mod-delegation`)  
> **Đối chiếu:** Ủy quyền duyệt theo phạm vi (`requests` | `timeoff` | `workflow`), khoảng thời gian hiệu lực `from_at` – `to_at`, **không chuyển tiếp bắc cầu**, lịch sử ghi nhận rõ "thay mặt" (`actor_id` + `principal_id`), thu hồi sớm bất cứ lúc nào.  
> **Ranh giới bảo mật:** Kiểm tra chính chủ (`user_id == principal_id`) hoặc quyền quản trị được phép ở backend; chặn vòng tròn hoặc tự ủy quyền cho chính mình.

## Đường dẫn API chính & Trạng thái D1
- `GET/POST /api/delegation`, `PUT/DELETE /api/delegation/:id`, `POST /api/delegation/:id/revoke`, `GET /api/delegation/active`.
- Trạng thái D1: Danh sách ủy quyền đang hiệu lực & được ủy quyền cho tôi; Chi tiết + nhật ký các thao tác đã thực hiện thay mặt; Form tạo ủy quyền mới (chọn scope + khoảng ngày); Trạng thái rỗng; Lỗi xung đột/bắc cầu; Loading skeleton; Thẻ xác nhận/thu hồi trên mobile ≤ 768px.
