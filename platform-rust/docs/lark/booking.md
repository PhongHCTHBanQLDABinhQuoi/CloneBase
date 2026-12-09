# Đặc tả D1: Đặt lịch tài nguyên (`booking`)

> **Phân hệ:** `booking` (Đặt phòng họp, xe công, thiết bị) · **Đích triển khai:** `platform-rust` (`mod-booking`)  
> **Đối chiếu:** Chặn trùng hai chiều với Lịch họp (`meetings`), đặt lặp hằng tuần, đặt nhiều tài nguyên, quy định thời gian đệm, tự duyệt nếu người đặt là quản lý tài nguyên, nhập số km/nhiên liệu sau chuyến xe, báo cáo tháng.  
> **Trạng thái D1:** Danh sách lịch đặt theo tài nguyên + bộ lọc loại/trạng thái; Chi tiết lượt đặt + đổi tài nguyên/nhận-trả; Form tạo/sửa; Trạng thái rỗng; Lỗi trùng khung giờ (`409 Conflict`); Loading skeleton; Thẻ duyệt đặt xe/phòng nhanh trên mobile ≤ 768px.

## Điểm cảm hứng Lark & API cốt lõi
- Lưới thời gian ngang theo từng tài nguyên (*Phòng họp A*, *Phòng họp B*, *Xe công 7 chỗ*, *Máy chiếu hội trường*).
- Đường dẫn chính: `GET/POST /api/booking`, `GET/PUT/DELETE /api/booking/:id`, `POST /api/booking/:id/approve|reject|return-trip`, `GET /api/booking/resources`, `GET /api/booking/availability`.
