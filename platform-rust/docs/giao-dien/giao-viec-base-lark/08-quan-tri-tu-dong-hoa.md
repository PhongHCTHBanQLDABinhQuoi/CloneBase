# GÓI 8 — Quản trị hệ thống và Tự động hóa

**21 mục** (`admin` 14 · `automation` 7) — trong đó **5 mức Cao**.
Đọc `00-LUAT-CHUNG.md` trước. Nhánh: `blk/quan-tri`.

    git -C "D:\code banqlda\CloneBase" worktree add -b blk/quan-tri "D:\code banqlda\CloneBase-blk8" main

## Vì sao gói này quan trọng hơn vẻ ngoài
`admin` là chỗ **khóa người dùng ra khỏi hệ thống** khi thiếu màn hình. Đã từng xảy ra: máy chủ bắt bật
xác thực hai lớp nhưng **không có màn hình để bật**, thành 403 toàn hệ thống.

## Mức Cao
1. **Màn bắt buộc bật xác thực hai lớp** — đã có API, chỉ thiếu giao diện.
2. **Quên mật khẩu / đặt lại bằng email** — *kiểm trước: đã có `ResetPasswordView.vue` và tuyến
   `/reset-password`; nếu đã xong thì rà lại cho chắc rồi cập nhật tài liệu, đừng làm lại.*
3. **Giao diện nhóm người dùng** (tổ công tác, ban chỉ đạo, hội đồng) + vai trò thừa kế theo nhóm.
   Đã có API, chỉ thiếu giao diện.
4. **Tự sửa hồ sơ cá nhân** + quyền công khai/riêng tư từng trường + nhận thông báo qua thư.
5. **Kích hoạt theo lịch** cho Tự động hóa (mỗi sáng thứ Hai, cuối tháng) và **nhắc trước hạn N ngày**
   trên cột ngày. Cần máy chủ chạy nền.

## Ranh giới — gói này nguy hiểm nhất nếu làm ẩu
- Mọi màn hình quản trị đều phải **kiểm quyền ở máy chủ**, không phải chỉ ẩn nút.
- **Admin `*` không vượt quyền** thực thể đã đăng ký — đây là lệnh thường trực, không nới.
- Vai trò thừa kế theo nhóm là **đường leo thang quyền** nếu làm sai: thêm người vào nhóm mà không kiểm
  thì họ nhận hết quyền của nhóm. Phải có ca kiểm thử cho chuyện này.
- Tự động hóa chạy nền dưới quyền của ai? **Phải rõ ràng** — chạy dưới quyền người tạo quy tắc, và quy
  tắc không được làm thay những việc chính người đó không có quyền làm.
- Hai lỗi bản Node đã ghi nhận, **sửa luôn trong gói này**: nhân sự đổi được email tài khoản quản trị
  (đổi email rồi đặt lại mật khẩu qua thư là chiếm tài khoản), và khai báo hàng loạt nhận ngày không
  có thật.
