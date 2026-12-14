# Tin nhắn (chat) — Wave 3: ngang bản Node (14/12/2026)

## Kiến trúc
- `crates/platform-web/src/chat.rs`: hội thoại, tin nhắn, kiểm quyền, chặn trạng thái tài khoản.
- `crates/platform-web/src/chat/extra.rs`: tệp, chuyển tiếp, bình chọn, liên kết, giao việc, webhook, Trợ lý
  điều hành, chuông, nhật ký.
- Thời gian thực + chuông: Rust ghi CSDL rồi phát sự kiện `chat.bridge` (cầu A3); Node nghe và đẩy SSE.
- `GET /api/chat/presence` và lịch nền (đồng bộ thành viên, bản tin sáng) vẫn do Node chạy.

## Quyền
- Chỉ thành viên đọc/gửi; `chat.manage_all` và admin hệ thống KHÔNG đọc được nội dung.
- Route chat chặn thêm: khách không được cấp `chat`, tài khoản hết hạn, chưa đổi mật khẩu, chưa bật 2FA bắt buộc.
- Webhook công khai: token trong đường dẫn (CSDL chỉ giữ băm), header `X-Requested-With`, giới hạn tần suất.

## Kết quả kiểm (14/12)
- `cargo test chat`: 10/10.
- `tests/contract/news-drive-chat` qua cổng Rust (chỉ bật `chat`): 231/231; mốc Node thuần: 231/231.
- `kiem-tuyen-gateway.mjs chat`: 0 nuốt nhầm, 0 lỗi 405.

**Gate chạy có hai thao tác hỗ trợ** (script tạm, không nằm trong repo):
1. `/api/auth/*` đi thẳng Node, không qua Rust (xem mục 1 bên dưới).
2. CSDL tạm do Node tạo; migration 6, 10, 11, 12 được đánh dấu đã áp.

## Việc cho Nền (trước khi thêm `chat` vào `PORTED_MODULES`)
1. `/api/auth/login` và `/api/auth/me` của Rust trả người dùng ở cấp ngoài cùng; Node trả `{user: …}`. Bộ test
   hợp đồng không đăng nhập được qua Rust. Cần kiểm lại giao diện.
2. `AuthUser` chung chưa chặn khách / chưa đổi mật khẩu / 2FA / hết hạn — ảnh hưởng **mọi phân hệ đã bật**.
   Chat đã tự chặn; nên đưa lên middleware chung.
3. CSDL trống: Node trước → Rust lỗi `duplicate column dep_mode` (0006); Rust trước → Node lỗi
   `duplicate column manager_id`.
4. Duyệt commit sửa `server/modules/chat/index.js` (listener `chat.bridge`). Cần `INTERNAL_EVENT_SECRET` giống
   nhau ở hai tiến trình, nếu không sẽ mất thời gian thực.

## Còn lệch so với Node
- Trợ lý điều hành (gửi thử / chạy tay) đếm đề xuất chưa tính người được ủy quyền.
- `online` trong danh sách thành viên luôn `false` (giao diện dùng `/presence` của Node).
- `POST /api/chat/conversations/{id}/typing` và giới hạn webhook lưu trong bộ nhớ từng tiến trình.
