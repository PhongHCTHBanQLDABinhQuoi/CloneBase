# Module training (Đào tạo – Bồi dưỡng) — bản Rust

Mã: `crates/platform-web/src/training.rs` (nghiệp vụ, quyền), `training/http.rs` (tuyến `/api/training/*`),
`training/validate.rs` (kiểm dữ liệu đầu vào như Node). Schema `0026_training.sql`, dùng chung `app.db`.

## Quyền
- Per-request: `training.view`, `training.manage`.
- Per-object: thực thể `tr_lesson`, `tr_course`, `tr_plan` (đăng ký trong `main.rs`). Học viên chỉ xem nội dung khóa
  đã ghi danh; người chấm chỉ chấm khóa được phân, không tự chấm; đáp án không gửi xuống trước khi nộp.

## Sự kiện A3
`training.completed` (như Node) và `training.{plan,course,lesson,quiz,question,enrollment}.*`, `training.attempt.graded`,
`training.settings.updated`. Payload chỉ có id, loại, `actor_id` (`training.completed` kèm tên khóa như Node).

## Tác vụ nền
Chạy trong `routes_with`: tự nộp bài hết giờ mỗi 10 phút, nhắc hạn một lần/ngày từ 07:30. Tắt: `DISABLE_JOBS=true`.

## Còn do Node phục vụ
- Xuất `format=xlsx` (gateway chuyển tiếp Node; CSV do Rust).
- Tải tệp `/api/files`, thẻ tổng quan, tìm kiếm, cổng nhân viên, bàn giao người chấm (đọc chung CSDL).
- Khi bật trên gateway mà module vẫn nạp ở Node: tác vụ nhắc hạn chạy ở cả hai nơi; cột `reminded_due` /
  `overdue_notified` tránh gửi trùng khi không chạy đúng cùng lúc.

## Kiểm thử
- `node tests/contract/run.mjs training` (bản Node, chuẩn đối chiếu).
- Qua gateway: chạy bộ test với `--base`; `/api/auth/*` phải đi thẳng Node do khác hình dạng phản hồi
  (xem mục lỗi lõi trong `MODULE-DRIVE.md`).
