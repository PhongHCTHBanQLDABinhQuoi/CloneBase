# Booking (Đặt lịch tài nguyên) — ghi chú tích hợp
Nhánh `module/booking` (dựng trên `module/meetings`: dùng chung helper `pub(crate)` của `meetings.rs`; **merge meetings trước**).
File: `crates/platform-web/src/booking.rs`. Không tạo bảng/migration (đọc/ghi `bk_*` + `mt_rooms`/`mt_meetings` của Node).
## Khi nối main.rs (lane Nền)
`mod booking;` → `BookingService::new(pool)`, `booking::seed_perms(&pool)`, `registry.register("booking", Arc::new(BookingEntity::new(svc.clone())))`, `.merge(booking::routes_with(svc))` — chỉ khi `booking` trong PORTED_MODULES.
## Đã port
meta, tài nguyên (CRUD, nhật ký xe), settings duyệt phòng, calendar tuần (gồm cuộc họp), conflicts (khoảng đệm + cuộc họp), danh sách/counts, đăng ký (số chỗ, quy định giờ/tháng, tự duyệt), chi tiết, sửa, duyệt/từ chối/hủy, trả xe + nhiên liệu, sửa nhật ký, báo cáo tháng (JSON/CSV). 6 test xanh.
## NỢ (chưa bật cổng khi còn thiếu — §3.1)
đặt lặp lại/nhiều tài nguyên (batch), CRUD quy định (`/rules`), đổi tài nguyên, nhận xe (pickup), bàn giao, nhắc (scheduler), thông báo/audit/đính kèm tệp, `report?detail=1`, xlsx.
Meetings: thêm `bookingService.conflicts` hai chiều vào `room_conflict` khi booking nối cổng.
