# D23 · Đối chiếu UI Sản phẩm thật (`workspace.html`) ↔ Hệ thống Thiết kế & Mockups

> Kết quả rà soát đối chiếu trực tiếp [`../../crates/platform-web/src/workspace.html`](../../crates/platform-web/src/workspace.html) (594 dòng, phục vụ ở `/app`) với [`../../DESIGN.md`](../../DESIGN.md), [`tokens.css`](tokens.css), [`00-design-system.md`](00-design-system.md) và các mockup chuẩn `news.html`, `tasks.html`, `requests.html`. **Lưu ý:** Lane C chỉ xuất tài liệu và mockup đề xuất ([`../../mockups/d23-workspace-parity.html`](../../mockups/d23-workspace-parity.html)), KHÔNG sửa trực tiếp `workspace.html`.

---

## 1. Sai lệch Token & Phong cách (`DESIGN.md` §1–§2.1)

| Hạng mục | Hiện trạng trong `workspace.html` | Chuẩn `DESIGN.md` / `tokens.css` | Mức độ |
|---|---|---|---|
| **Biến màu nền & viền** | `--bg:#eef2f7`, `--surface-2:#f6f8fb`, `--border:#e4e9f0`, `--ink-faint:#8a98ab`, `--brand:#0b1220`, `--danger:#be123c` | `--bg:#f1f5f9`, `--surface-2:#f8fafc`, `--border:#e2e8f0`, `--ink-faint:#94a3b8`, `--brand:#0f172a`, `--danger:#b91c1c` | Trung bình |
| **Bo góc** | `--r-sm:7px; --r:11px; --r-lg:16px` | `--r-sm:6px; --r:10px; --r-lg:14px` | Nhỏ |
| **Màu tím & gradient cấm** | Có `--purple:#7c3aed`, `.chip.purple`, màu `#c026d3`/`#4f46e5` trong `AV`, gradient trên `.logo`, `.bar>i`, `.login-art` | `DESIGN.md` §1.3: **KHÔNG** gradient, **KHÔNG** màu tím kiểu AI | **Cao** |
| **Mã hex rời ngoài `:root`** | `#cfd8e3`, `#c3cedb`, `#aeb9ca`, `#7e8ba0`, `#0e2038`, `#6b7a93`, `#0ea5e9`, `#059669`, `#10b981` | Mọi màu dùng biến CSS (`--accent`, `--ok`, `--brand-ink-soft`…) | Trung bình |
| **Dark Mode `[data-theme="dark"]`** | **Chưa có** khối `[data-theme="dark"]` và nút chuyển Sáng/Tối | Hỗ trợ đầy đủ qua `tokens.css` + WCAG AA ≥ 4.5:1 | **Cao** |
| **Thang khoảng cách & focus** | Thiếu `--s1..--s8`, `--focus-ring`, `--accent-hover`, `--danger-hover` | Đã chuẩn hóa sẵn trong `tokens.css` | Trung bình |

---

## 2. Lỗi Responsive Mobile, Khả dụng (A11y) & Điều hướng

1. **CRITICAL — Thanh bên 244px KHÔNG gập trên di động (`<= 860px` / `<= 768px`):**
   - `workspace.html` bỏ sót quy tắc `@media(max-width:860px)` gập `.app` thành `flex-direction: column` và `.sidebar` thành thanh ngang (khác với `demo.html` và `DESIGN.md` §5), làm màn hình `375px` bị thanh bên `244px` chiếm hơn nửa chiều ngang.
2. **Thiếu `:focus-visible` trên phần tử bấm & thẻ đóng vai trò nút bằng `<div>`:**
   - Chỉ `input, textarea, select:focus` có vòng focus; `.btn`, `.tabs button`, `.seg button`, `.iconbtn`, `.nav a` thiếu `:focus-visible`.
   - Các khối `.row` (`openTask`/`openReq`), `.tk`, `.usr` (`logout`), `.compose .fake`, `.catrow` dùng thẻ `<div>` gắn `onclick` không có `tabindex="0"` / `role="button"` / xử lý phím `Enter`, không thao tác được bằng bàn phím.
3. **Vùng chạm cảm ứng dưới 44px trên di động:**
   - `.iconbtn` (`38x38px`), `.btn.sm` (`padding: 6px 12px`), `.tabs button` cần nâng lên `min-height: 44px; min-width: 44px` dưới `@media(max-width:768px)`.
4. **Nhãn `<label>` chưa gắn `for="..."`:**
   - Ở `loginWrap`, `composePost`, `newTask`, `newReq`, các `<label>` chưa gắn thuộc tính `for` liên kết tới `id` trường nhập tương ứng.

---

## 3. Trạng thái UI thiếu & Độ phủ Nghiệp vụ so với Mockups (`news` / `tasks` / `requests`)

| Phân hệ / Khu vực | Đã có trong `workspace.html` | Còn thiếu so với Mockup & Spec | File tham chiếu đề xuất |
|---|---|---|---|
| **Xử lý lỗi API (`!r.ok`)** | `doLogin`, `submitPost`, `tAct` báo toast khi lỗi | `loadFeed()`, `loadTasks()`, `loadReqs()`, `openPost()`, `openTask()`, `openReq()` gọi thẳng `.json()` không kiểm `r.ok` -> thiếu `.error-banner` nội tuyến kèm nút *Thử lại* khi gặp `403` / `500` / `502` | `d16-error-pages.html`, `ui-states-responsive.html` |
| **Đăng xuất & Phiên** | `logout()` dùng `confirm('Đăng xuất khỏi hệ thống?')` của trình duyệt | Cần hộp thoại modal đồng bộ (D15) + xử lý trạng thái `must_change_password` / phiên hết hạn `401` | `d15-auth-states.html` |
| **Thông báo & Tìm kiếm** | Chuông ở topbar mới hiện `toast('Trung tâm thông báo đang hoàn thiện')` | Nối panel D18 (chưa đọc, xác nhận đọc News, sự kiện A3) + Command Palette `Ctrl+K`/`/` (D20) | `d18-notifications.html`, `d20-command-palette.html` |
| **Bảng tin (`news`)** | Đăng bài, lọc tìm kiếm, thích, xác nhận đã đọc, tạo chuyên mục | Thiếu tab lọc (*Tất cả / Chưa đọc / Quan trọng / Thùng rác*) và nút *Sửa / Ghim / Xóa mềm / Khôi phục* (backend `cd90b34`, `14c3513` đã có), cũng như sửa/xóa chuyên mục | `news.html`, `news.md` |
| **Công việc (`tasks`)** | Tab scope, List + Board 4 cột, Drawer chi tiết, Checklist, Lịch sử | Thiếu nhãn cột Hủy / Lọc theo dự án / Hạn quá hạn trên Board và cảnh báo lỗi tải khi `GET /api/tasks` trả `!= 200` | `tasks.html`, `tasks.md` |
| **Đề xuất (`requests`)** | Tab scope, Stepper bước duyệt, Ý kiến gần nhất, Biểu mẫu động | Thiếu `.delegation-banner` (khi xử lý thay mặt qua `/api/delegation/current`), nhãn hạn SLA, nhánh song song AND/OR, khóa xóa tệp trình ký | `requests.html`, `requests-approval.html` |

---

## 4. Gợi ý 3 bản vá ưu tiên cho Lane Nền trên `workspace.html`

1. **Nhúng khối `:root` + `[data-theme="dark"]` từ [`tokens.css`](tokens.css)**, bỏ `--purple`/gradient và gộp toàn bộ mã màu rời về biến chuẩn `DESIGN.md`.
2. **Bổ sung `@media(max-width:860px)`** gập `.app` → cột dọc, `.sidebar` → dải cuộn ngang và đẩy vùng chạm `.btn, .iconbtn, .tabs button` lên `44px` dưới `<= 768px`, đồng thời thêm `:focus-visible`.
3. **Bọc mọi lệnh `fetch` qua hàm `safeJson(r)`**: nếu `!r.ok`, hiển thị `.error-banner` nội tuyến kèm mã lỗi (`403`/`500`/`502`) + nút *Thử lại* ngay trong `#feed`, `#tasklist`, `#reqlist`, thay thế `confirm()` ở `logout()` bằng modal có sẵn `ask()`.

Xem giao diện đề xuất chỉnh hoàn chỉnh tại: [`../../mockups/d23-workspace-parity.html`](../../mockups/d23-workspace-parity.html).
