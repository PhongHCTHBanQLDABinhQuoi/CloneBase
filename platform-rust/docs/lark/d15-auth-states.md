# D15 · Đặc tả UI Màn hình Trạng thái Xác thực (`d15-auth-states`)

> Tài liệu mô tả thuần giao diện UI (KHÔNG chứa logic auth backend, KHÔNG đọc `auth.rs` hay thông tin đăng nhập thật), tuân thủ [`tokens.css`](tokens.css) và [`../../DESIGN.md`](../../DESIGN.md). Mockup tương tác: [`../../mockups/d15-auth-states.html`](../../mockups/d15-auth-states.html).

## 1. Các trạng thái bắt buộc

1. **Đổi mật khẩu bắt buộc lần đầu (`must_change_password`):**
   - Xuất hiện ngay sau khi đăng nhập thành công lần đầu hoặc sau khi được quản trị đặt lại mật khẩu tạm.
   - Gồm 3 trường: *Mật khẩu hiện tại*, *Mật khẩu mới* (hiển thị thanh kiểm tra độ mạnh tối thiểu theo quy định), *Nhập lại mật khẩu mới*. Báo lỗi inline ngay dưới trường (`.field-error`).
2. **Tài khoản bị khóa mềm (sai 5 lần -> khóa 15 phút):**
   - Thẻ cảnh báo màu `--warn` / `--danger` (không tiết lộ tài khoản tồn tại hay không ở form đăng nhập chung nếu chưa khóa, hoặc hiển thị bộ đếm thời gian chờ còn lại khi áp dụng khóa mềm).
   - Cung cấp nút *"Thử lại khi hết thời gian chờ"* (vô hiệu hóa tới khi đếm xong) và hướng dẫn liên hệ bộ phận hỗ trợ nội bộ.
3. **Phiên làm việc hết hạn (`401 Session Expired`):**
   - Lớp phủ modal thông báo phiên hết hạn khi người dùng đang thao tác dở, cho phép mở đăng nhập lại mà giữ nguyên đường dẫn/tab đang làm việc.
4. **Đăng xuất an toàn (`Logout`):**
   - Xác nhận thoát phiên và màn hình sau khi thoát hoàn tất kèm nút đăng nhập lại.
5. **Lỗi bảo vệ CSRF (`X-Requested-With: qtdh`):**
   - Cảnh báo khi thiếu header bảo vệ hoặc tab đã cũ phiên, cung cấp nút tải lại trang làm mới ngữ cảnh.

## 2. Quy chuẩn UI & Khả dụng

- Vùng bấm và ô nhập tối thiểu `44px` trên di động (`<= 768px`), có nhãn `<label>` rõ ràng, nút bật/tắt ẩn hiện mật khẩu kèm `aria-label`, hỗ trợ Dark Mode `[data-theme="dark"]` và zero emoji.
