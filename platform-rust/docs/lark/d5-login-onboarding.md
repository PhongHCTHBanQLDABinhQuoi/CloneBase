# D5 — Vỏ Giao diện Đăng nhập & Khởi tạo Lần đầu (UI Shell Non-Auth)

> **Ranh giới bảo mật:** Tài liệu và mockup [`../../mockups/d5-login-onboarding.html`](../../mockups/d5-login-onboarding.html) **CHỈ mô tả giao diện tĩnh** — không chứa mã xác thực, không token, không mật khẩu mặc định, không logic tạo/kiểm tra phiên hay 2FA TOTP backend.

## Các màn hình UI cần có
1. **Trang đăng nhập chuẩn Swiss:** Logo cơ quan, tên hệ thống, hai trường có nhãn `<label>` rõ ràng (`Tên đăng nhập`, `Mật khẩu`), nút ẩn/hiện mật khẩu, thông báo lỗi đăng nhập sai trung tính (không tiết lộ tài khoản tồn tại hay không).
2. **Bước thử thách 2FA (UI nhập mã 6 số / mã dự phòng):** Chỉ là khung giao diện nhập 6 chữ số + liên kết chọn mã dự phòng khi bắt buộc.
3. **First-run Onboarding (3 bước giới thiệu nhẹ):** Chọn ứng dụng ghim lên Workplace, bật nhóm thông báo mong muốn, và xem hướng dẫn nhanh trước khi vào `/me`.
