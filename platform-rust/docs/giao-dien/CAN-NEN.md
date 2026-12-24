# Việc cần phiên Nền sửa ở tệp dùng chung (Lane FE 3 ghi)

| Tệp | Hiện tượng | Đề xuất |
|---|---|---|
| `router/index.js` | Liên kết thông báo `/automation/runs/{id}`, `/automation/rules/{id}` không có route | Chuyển hướng sang `/automation?run=:id`, `/automation?rule=:id` |
| `router/index.js` | Liên kết `/booking/{id}` không có route | Chuyển hướng sang `/booking?id=:id` (view đã đọc `?id=`) |
| `components/shared/AttachmentsPanel.vue` | `toast.push` dùng tone `success`/`error`; `ToastHost` chỉ nhận `ok`/`danger` | Đổi tên tone |
| `views/{Home,Notifications,Profile,Requests,Tasks,Timeoff}View.vue`, `views/{docs,requests,tasks}/*` | Bọc `<AppShell>` trong khi `App.vue` đã bọc: nhiều khả năng hiện hai thanh bên (mới rà mã) | Bỏ `<AppShell>` trong view |
| `router/index.js` | Thiếu route `/chat/:id`, `/meetings/:id`, `/meetings/series/:sid`, `/workflow/jobs/:id` (liên kết thông báo rơi về trang chủ) | `/chat/:id(\d+)` trỏ `ChatView`; `/chat/msg/:mid` → `/chat?msg=`; `/chat/admin` → `/chat?tab=admin`; `/meetings/:id` → `?id=`; `series/:sid` → `?series=`; `/workflow/jobs/:id` → `?job=` |
| `components/shared/CommentsPanel.vue` | Cùng lỗi tone `success`/`error` như `AttachmentsPanel` | Đổi sang `ok`/`danger` |
| `components/layout/{AppShell,SideNav}.vue` | Chat chưa có huy hiệu chưa đọc, nút chat nổi | Huy hiệu từ `GET /api/chat/unread` |
| `utils/format.js` `sanitizeHtml` | Bỏ tiêu đề, bảng, liên kết; Drive phải dùng `views/drive/docHtml.js` | Đưa bộ lọc đầy đủ vào utils dùng chung |
