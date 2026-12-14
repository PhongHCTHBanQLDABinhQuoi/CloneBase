# Module portal (Cổng nhân viên) — bản Rust

Mã: `crates/platform-web/src/portal.rs` + `portal/tests.rs`; bảng riêng `portal_ical_tokens` (migration 0024).
Test hợp đồng: `tests/contract/portal/`.

## Tuyến
`GET /api/portal` · `GET /api/portal/calendar` · `GET /api/portal/calendar.ics` · `GET|POST|DELETE /api/portal/ical-token`
· công khai `GET /api/public/portal/ical/{token}.ics`.

## Kiểm quyền 2 lớp
- **Per-request:** đăng nhập; tài khoản hết hạn → 401; khách chưa được cấp `portal` → 403 `GUEST_FORBIDDEN`;
  chưa đổi mật khẩu lần đầu → 403 `MUST_CHANGE_PASSWORD`; lệnh ghi cần `X-Requested-With`.
- **Per-object:** mọi truy vấn lọc theo người đăng nhập, tham số `user_id` bị bỏ qua, admin không xem hộ. Tin và sự
  kiện theo đúng phạm vi xem của bảng tin; khách không thấy họp "toàn cơ quan" nếu không được mời, và không bao giờ
  dùng được các phân hệ bị cấm với khách.
- Mã `.ics`: chỉ lưu SHA-256, thu hồi được, giới hạn tần suất, chỉ trả mã một lần.

## Sự kiện
Cổng Node không phát sự kiện nào, nên bản Rust không gọi `events.emit`.

## Còn khác Node
- Không có móc nối `module.portal(ctx, user)`: cổng luôn đọc dự phòng trực tiếp bảng.
- Khối chấm công chỉ có "hôm nay" và số ngày có chấm (Node còn công chuẩn, đi muộn); khối nhân sự chưa có kỳ nâng bậc lương.
- Thẻ thâm niên `summary` trên bảng tổng quan chưa có.

## Việc cho lane Nền (ngoài phạm vi file của module)
1. Cổng Rust **không khởi động được trên CSDL mới do Node tạo**: migration 6, 10, 11, 12 trùng cột.
2. `rbac::load_user` chưa lọc quyền của tài khoản khách và chưa chặn tài khoản hết hạn; middleware chưa chặn
   `must_change_password`. Portal tự kiểm trong file của mình.
3. `/api/auth/login`, `/api/auth/me` của Rust trả shape khác Node.
