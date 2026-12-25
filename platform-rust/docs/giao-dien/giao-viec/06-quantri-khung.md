# NHIỆM VỤ 6 — Quản trị + Khung ứng dụng (20 việc)

Kho `D:\code banqlda\CloneBase`. Giao diện Vue 3 ở `platform-rust/web`. Máy chủ Rust/Axum: CHỈ ĐỌC.

    git -C "D:\code banqlda\CloneBase" worktree add -b fe/quantri "D:\code banqlda\CloneBase-quantri" main

Danh sách việc: `platform-rust/docs/giao-dien/admin.md`, nhóm O "Khung ứng dụng" (28 dòng) và các nhóm khác.

## Nặng nhất — hai chỗ làm người dùng KẸT HẲN
1. **Không có Quên mật khẩu / Đặt lại qua email.** Bản cũ mở từ liên kết `#/reset-password?token=…`.
   Quên mật khẩu hiện phải nhờ quản trị, không có đường tự phục hồi.
2. **Không có màn bắt buộc bật 2FA.** Tài khoản bị đặt cờ `must_setup_2fa` sẽ nhận 403 ở TOÀN HỆ THỐNG
   mà không có màn hình nào để bật 2FA — kẹt cứng, không tự thoát được.

Còn lại: hồ sơ cá nhân mới xem được chứ chưa sửa (điện thoại, email, ngày sinh, màu ảnh đại diện);
mất hẳn thẻ "Nhóm người dùng".

## Bạn KHÔNG sở hữu
- Bộ lọc của trang Quản trị đưa lên địa chỉ — **Nhiệm vụ 2 làm**, đừng đụng.
- `src/router/index.js` do Nhiệm vụ 2 sở hữu. Bạn cần thêm tuyến mới (`/reset-password`, màn bật 2FA):
  **chỉ THÊM mục tuyến mới vào cuối danh sách**, không sắp xếp lại, không đổi guard sẵn có.
  Trước khi push phải `git fetch && git rebase origin/fe/dia-chi` nếu nhánh đó đã có, rồi dựng lại.

## Luật bắt buộc
- CHỈ sửa `platform-rust/web/**`. KHÔNG chạm `crates/**`, `server/**`, `public/**`, `.env`, `data/`.
- **Đây là vùng xác thực — cẩn trọng nhất:**
  - Quyền và trạng thái 2FA do MÁY CHỦ quyết. Giao diện chỉ hiển thị theo cờ máy chủ trả;
    tuyệt đối không tự bỏ qua bước nào, không tự coi ai là đã xác thực.
  - Mã đặt lại mật khẩu và mã 2FA chỉ được gửi thẳng lên máy chủ. KHÔNG ghi ra `console`,
    KHÔNG lưu vào `localStorage`/`sessionStorage`, không đưa vào query string.
  - Tham số `token` trên địa chỉ là dữ liệu KHÔNG tin được: dùng xong phải dọn khỏi thanh địa chỉ.
  - Không thêm nhánh nào kiểu "là admin thì cho qua".
- Kiểm trước xem máy chủ ĐÃ CÓ tuyến nào cho hai việc trên chưa (`crates/platform-web/src/auth*.rs`,
  `server/core/routes.js`). **Nếu chưa có thì ĐỪNG bịa** — ghi vào `docs/giao-dien/THIEU-API.md`
  và báo cáo lại; việc đó thuộc Nhiệm vụ 9 (máy chủ).
- Không thêm phụ thuộc.

## Thử
Bản mẫu ở `http://127.0.0.1:8180`, tài khoản `data-demo/TAI-KHOAN-MAU.txt`.
**TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081.** Tự tạo tài khoản thử trên bản mẫu để thử luồng kẹt 2FA;
đừng đụng tài khoản `admin` của bản mẫu.

## Xong thì
`npm run build` sạch, commit tiếng Việt không dấu, `git push -u origin fe/quantri`, KHÔNG merge `main`.
