# D19 · Bàn giao dựng UI thật (Build Handoff: Mockup -> App Shell & Native Routes)

> Tài liệu bắc cầu trực tiếp từ bộ mockup Lane C ([`../../mockups/index.html`](../../mockups/index.html)) sang ứng dụng chạy thật ([`../../crates/platform-web/src/demo.html`](../../crates/platform-web/src/demo.html) tại `/app`) và hệ thống token [`tokens.css`](tokens.css) / [`../../DESIGN.md`](../../DESIGN.md).

## 1. Quy ước hạ tầng chung khi gọi API từ App Shell

Khớp 100% với cấu trúc `api(m, u, b)` trong `demo.html`:

- **Headers bắt buộc mọi request thay đổi trạng thái:**
  ```js
  { "Content-Type": "application/json", "X-Requested-With": "qtdh" }
  ```
- **Cookie phiên:** luôn truyền `credentials: "same-origin"` (HTTP-only session cookie từ backend Rust).
- **Xử lý lỗi chuẩn hóa:** kiểm tra `!r.ok` -> đọc `j.error` để render `.error-banner` (trạng thái `401` chuyển về màn hình đăng nhập; `403` hiển thị thông báo thiếu quyền theo per-object; `409` cô lập lỗi xung đột).
- **Nhúng token:** import trực tiếp [`tokens.css`](tokens.css) và bật Dark Mode bằng `<html data-theme="dark">`.

---

## 2. Ánh xạ 4 khối ưu tiên dựng Native trước

### 2.1. App Shell (Sidebar / Topbar / Nav / Login Wrap / Toast)

| Thành phần giao diện | Selector `demo.html` | Lớp chuẩn `DESIGN.md` §5.1 | API / Hành vi thật |
|---|---|---|---|
| Khung ứng dụng chính | `.app` + `.sidebar` + `.content` | `.app-shell` + `.sidebar` + `.topbar` | Responsive gập `<= 860px` thành dải điều hướng ngang (`min-height: 44px`) |
| Mục menu bên trái | `#nav a[data-view]` | `.nav-item`, `.nav-item.active` | Render từ danh sách `NAV` (`news`, `tasks`, `requests`), các mục chưa port gắn `.dim` |
| Thanh đỉnh & người dùng | `.topbar`, `#who`, `#avatar`, `#logoutBtn` | `.topbar`, `.user-chip`, `.btn.ghost.sm` | Khởi động gọi `GET /api/auth/me`; nút thoát gọi `POST /api/auth/logout` |
| Khung đăng nhập | `#loginWrap` | Xem thêm [`mockups/d5-login-onboarding.html`](../../mockups/d5-login-onboarding.html) & `d15-auth-states.html` | `POST /api/auth/login` (`{ username, password }`) |
| Thông báo nhanh & Icon | `#toast`, `svg(name)` | `P[...]` SVG nét 2px (`currentColor`, 0 emoji) | Tự ẩn sau `2400ms`, tôn trọng `prefers-reduced-motion` |

### 2.2. Bảng tin nội bộ (`news`)

- **Mockup chuẩn đối chiếu:** [`../../mockups/news.html`](../../mockups/news.html) · Đặc tả: [`news.md`](news.md).
- **View trong `demo.html`:** `#view-news` (cột trái: Tạo bài + Tạo chuyên mục; cột phải: `#feed`).
- **Tuyến API thật đã nối & cần giữ đủ trạng thái:**
  - `GET /api/news` — nạp danh sách bài (`pinned`, `type`, `important`, `unread`, `category_name`, `like_count`, `comment_count`).
  - `POST /api/news` — tạo bài mới (`{ type, title, body, important, pinned, category_id? }`).
  - `GET /api/news/:id` — xem nội dung chi tiết bài viết.
  - `POST /api/news/:id/like` / `DELETE /api/news/:id/like` — bật/tắt thích.
  - `POST /api/news/:id/read` (`{ confirm: true }`) — xác nhận đã đọc bài **Quan trọng**.
  - `GET /api/news/categories` & `POST /api/news/categories` — danh mục & tạo chuyên mục (yêu cầu quyền `news.manage`).
  - *Bổ sung nâng cấp từ D1 (`news.html`):* bổ sung tab lọc *Chưa đọc / Quan trọng / Thùng rác*, thao tác sửa (`PUT`) / ghim (`pin`) / xóa mềm – khôi phục (`Trash`), và đầy đủ trạng thái Rỗng (`.d1-empty`), Lỗi (`.d1-error`), Skeleton (`.d1-skel`).

### 2.3. Công việc (`tasks`)

- **Mockup chuẩn đối chiếu:** [`../../mockups/tasks.html`](../../mockups/tasks.html) · Đặc tả: [`tasks.md`](tasks.md).
- **View trong `demo.html`:** `#view-tasks` (giao việc, tạo dự án, lọc `scope`, danh sách tiến độ `.bar`, chi tiết `#td-<id>` kèm checklist & history).
- **Tuyến API thật đã nối:**
  - `GET /api/tasks?scope=...` — lọc phạm vi công việc (`mine`, `assigned`, `all`...).
  - `POST /api/tasks` — giao việc (`{ title, assignee_id, priority, is_important, due_date?, project_id?, checklist? }`, cần quyền `tasks.create`).
  - `GET /api/tasks/:id` — lấy chi tiết + `perm` (`work`, `approve`, `manage`) + `checklist[]` + `history[]`.
  - Chuyển trạng thái theo `perm`: `POST /api/tasks/:id/{start,progress,submit,approve,return,reopen,cancel}`.
  - `PUT /api/tasks/checklist/:cid` (`{ done }`) — tích hoàn thành từng bước checklist.
  - `GET /api/tasks/projects` & `POST /api/tasks/projects` — danh sách & tạo dự án nhanh.
  - `GET /api/_platform/users` — nạp danh sách người chủ trì (nếu trả `403`, fallback về chỉ mục `[ME]`).
- **Map trạng thái sang chip `DESIGN.md` §5:** `todo`, `doing`, `review`, `done`, `cancelled`, cộng chip `danger` khi `overdue === true`.

### 2.4. Đề xuất – Phê duyệt (`requests`)

- **Mockup chuẩn đối chiếu:** [`../../mockups/requests.html`](../../mockups/requests.html) (D1 1-1) & [`../../mockups/requests-approval.html`](../../mockups/requests-approval.html) (Lark nâng cao) · Đặc tả: [`requests.md`](requests.md), [`requests-approval.md`](requests-approval.md).
- **View trong `demo.html`:** `#view-requests` (`#rScope`: `mine | todo | follow | draft`, `#rFields` biểu mẫu động từ `REQTYPES`, chi tiết `#rd-<id>` hiển thị từng `step` và lịch sử).
- **Tuyến API thật đã nối:**
  - `GET /api/requests?scope=...` (`mine`, `todo`, `follow`, `draft`).
  - `GET /api/requests/types` & `POST /api/requests/types/seed-sample` (cần quyền `requests.types.manage`).
  - `POST /api/requests` (`{ type_id, title, data }`) -> lưu nháp; gọi tiếp `POST /api/requests/:id/submit` nếu gửi duyệt ngay.
  - `GET /api/requests/:id` — trả `fields[]`, `data{}`, `steps[]` (`waiting|pending|approved|rejected|returned|skipped|cancelled`), `perm` (`edit|act|cancel`), `history[]`.
  - `POST /api/requests/:id/{approve,return,reject,cancel}` (`{ note }`).
- **Điểm nâng cấp Lark cần giữ khi port UI:** banner hiển thị khi đang xử lý thay mặt (`delegation`), đường dẫn rẽ nhánh song song AND/OR (`.parallel-branches`), đồng hồ SLA trên bước `pending`, và nút duyệt nhanh mobile `>= 44px`.

---

## 3. Bảng ánh xạ tổng thể các phân hệ tiếp theo (Lane B -> App Shell)

| Nhóm | Phân hệ (`id`) | Mockup chuẩn D1 | Đặc tả API & luồng | Ghi chú bảo mật / trạng thái |
|---|---|---|---|---|
| **Điều hành** | `meetings`, `booking`, `goals`, `kpi`, `dashboard`, `portal` | `meetings.html`, `booking.html`, `goals.html`, `kpi.html`, `dashboard.html`, `portal.html` | `meetings.md`, `booking.md`, `goals.md`, `kpi-dashboard.md`, `portal.md` | Non-PII; `booking` xử lý `409 Conflict` trùng giờ |
| **Hành chính** | `docs`, `drive`, `esign`, `workflow`, `delegation`, `assets`, `tables`, `automation`, `chat` | `<id>.html` tương ứng trong `mockups/` | `<id>.md` tương ứng trong `docs/lark/` | `esign` / `requests` khóa xóa tệp trình ký; `delegation` chặn ủy quyền bắc cầu |
| **Nhân sự chuẩn** | `timeoff`, `attendance`, `onboarding`, `training`, `recruit` | `timeoff.html`, `attendance.html`, `onboarding.html`, `training.html`, `recruit.html` | `timeoff-attendance.md`, `onboarding-training-recruit.md` | `recruit` ẩn danh hội đồng chấm; `timeoff` ẩn lý do riêng trên lịch chung |
| **Vỏ PII cô lập** | `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` | `<id>.html` + `shell-ui-pii-modules.html` | `shell-ui-pii-modules.md` | Chỉ vỏ UI mẫu; **KHÔNG** đưa PII vào tìm kiếm chung/thông báo |
| **Hạ tầng UX** | Auth States, Error Pages, Admin Shell, Notifications, Shortcuts | `d15`..`d18`, `d20` trong `mockups/` | `d15`..`d20` trong `docs/lark/` | Tái dùng `tokens.css`, kiểm tra đủ 6 trạng thái + Dark Mode |
