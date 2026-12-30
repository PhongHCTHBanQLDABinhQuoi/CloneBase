# Bộ thiết kế dùng chung cho `mockups/`

> Tự chứa 100%, **KHÔNG nạp phông từ Google**, không gọi tài nguyên mạng. Mọi tệp mockup trong
> `mockups/*.html` nhúng trực tiếp `./chung/tokens.css`.

## 1. Cách dùng cho mockup mới

Thêm dòng này vào `<head>` trước thẻ `<style>` riêng của màn hình:

```html
<link rel="stylesheet" href="./chung/tokens.css" />
```

Không khai báo lại `:root` hay `[data-theme="dark"]` trong từng tệp HTML.

## 2. Các nhóm biến (design tokens)

| Nhóm | Biến chính | Mục đích |
|---|---|---|
| Nền & mực | `--bg`, `--surface`, `--surface-2`, `--ink`, `--ink-soft`, `--ink-faint`, `--border`, `--border-strong` | Bề mặt phẳng, chữ độ tương phản cao, viền sắc nét |
| Thanh bên tối | `--brand`, `--brand-ink`, `--brand-ink-soft`, `--brand-border`, `--brand-hover`, `--brand-active`, `--backdrop` | Khung điều hướng trái và lớp phủ ngăn kéo |
| Nhấn & focus | `--accent`, `--accent-hover`, `--accent-ink`, `--accent-soft`, `--focus-ring` | Nút chính, mục đang chọn, vòng focus bàn phím |
| Ngữ nghĩa | `--ok`/`-soft`, `--warn`/`-soft`, `--danger`/`-hover`/`-soft`, `--info`/`-soft` | Trạng thái bật/đạt, ghi đè/cảnh báo, chặn/xung đột, thông tin |
| Khoảng cách | `--s1` (4px) → `--s8` (32px) | Mật độ bảng điều khiển nhất quán |
| Bo góc & bóng | `--r-sm` (6px), `--r` (10px), `--r-lg` (14px), `--r-pill` (999px), `--sh-1`, `--sh-2` | Hình khối tối giản kiểu Swiss |
| Phông chữ | `--font` (hệ thống: `"Be Vietnam Pro", "Segoe UI", system-ui, Roboto, sans-serif`), `--mono` | Không tải phông ngoài; đọc rõ tiếng Việt |

## 3. Chế độ sáng / tối

Đặt thuộc tính `data-theme="dark"` trên `<html>` để chuyển toàn bộ bảng màu sang chế độ tối.

## 4. Thành phần quy ước trong các mockup

- **Khung ứng dụng:** `.app-shell` (lưới `248px minmax(0, 1fr)`, thu gọn 1 cột ở `<= 860px`), `.sidebar`, `.topbar`, `.content`.
- **Thẻ & nút:** `.card`, `.btn`, `.btn-primary`, `.btn-ghost`, `.badge` (`.ok`, `.warn`, `.danger`, `.info`, `.accent`, `.neutral`).
- **Dải thông báo quy tắc:** `.rule-banner` (xanh nhấn) hoặc `.assumption-banner` (hổ phách) — luôn đặt ở đầu nội dung khi cần nêu rõ giả định hoặc nguyên tắc ưu tiên.
- **Bảng dài:** luôn bọc trong `.table-wrap` (`overflow-x: auto`) để không gây cuộn ngang toàn trang ở 375px.
- **Khối mã xem trước JSON:** `.code-box` dùng `--mono`.

## 5. Ràng buộc chung của mọi mockup

1. **Không** nạp phông từ Google, **không** gọi API thật, **không** nhúng ảnh/tài nguyên ngoài.
2. **Không** dùng dữ liệu thật, tên thật, hay tên cơ quan thật (chỉ dùng *Cơ quan Thử Nghiệm A/B/C*, *Nguyễn Văn A*, `*.example.vn`).
3. **Không** vẽ màn hình xác thực, đăng nhập, mật khẩu, 2FA, hay phân quyền cấp người dùng (trừ các nút gửi liên kết đặt mật khẩu qua email được yêu cầu rõ).
