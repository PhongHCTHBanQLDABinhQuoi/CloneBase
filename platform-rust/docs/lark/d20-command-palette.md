# D20 · Đặc tả Command Palette & Bảng Phím tắt (`d20-command-palette`)

> Lớp phủ điều hướng lệnh nhanh (`Ctrl+K` hoặc `/`) và bảng tham chiếu phím tắt thống nhất giữa trang công khai [`../../landing.html`](../../landing.html) và ứng dụng nội bộ `/app`. Mockup: [`../../mockups/d20-command-palette.html`](../../mockups/d20-command-palette.html).

## 1. Tổ hợp phím chuẩn hóa

| Phím tắt | Phạm vi | Hành động |
|---|---|---|
| `Ctrl + K` / `/` | Toàn cục (trừ khi đang gõ input) | Mở Command Palette tìm phân hệ, tác vụ nhanh, tài liệu non-PII |
| `↑` / `↓` + `Enter` | Trong Command Palette | Di chuyển tiêu điểm lựa chọn và thực thi lệnh |
| `Esc` | Overlay / Modal / Drawer | Đóng Command Palette hoặc hộp thoại phím tắt, trả focus về phần tử trước |
| `g` rồi `n` / `t` / `r` | Trong App Shell | Chuyển nhanh tới Bảng tin (`news`), Công việc (`tasks`), Đề xuất (`requests`) |
| `?` | Toàn cục | Mở bảng Cheat-sheet phím tắt (D20) |
