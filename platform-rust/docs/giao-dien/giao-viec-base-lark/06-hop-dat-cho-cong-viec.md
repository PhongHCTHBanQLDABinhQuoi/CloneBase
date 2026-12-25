# GÓI 6 — Cuộc họp, Đặt chỗ, Công việc

**24 mục** (`meetings` 9 · `booking` 9 · `tasks` 6) — trong đó **3 mức Cao**.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/hop-dat-cho`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/hop-dat-cho "D:\code banqlda\CloneBase-blk6" main

## Mức Cao
1. **Tìm giờ trống (lưới rảnh/bận)** — xem song song lịch bận của từng người được mời, kèm ngày nghỉ
   phép của họ. Đây là mục đáng giá nhất gói này: hiện muốn xếp họp phải đi hỏi từng người.
   Cần máy chủ trả lịch bận theo danh sách người, **và chỉ trả mức bận/rảnh, không trả nội dung lịch của
   người khác** — trả tiêu đề cuộc họp của người khác là rò thông tin.
2. **Thẻ cuộc họp trong thông báo** có nút xác nhận tham dự một chạm + tóm tắt giờ, phòng, thành phần.
3. **Duyệt nhanh ngay trong thẻ thông báo** cho phiếu đặt chỗ (Duyệt · Từ chối · Xem).

## Mức Vừa và Thấp
Xem §4 của `meetings.md`, `booking.md`, `tasks.md`. Đáng chú ý: lặp lịch đặt phòng, xung đột phòng,
sinh việc từ kết luận họp, và các chế độ xem của `tasks`.

## Lưu ý
`POST /api/meetings/{id}/guests/send` **cố ý giữ ở Node** để gửi thư (WAVE 8.4). Đụng tới mời họp qua
thư thì đọc ghi chú ở `meetings/ext.rs` trước, **không tự chuyển sang Rust**.
