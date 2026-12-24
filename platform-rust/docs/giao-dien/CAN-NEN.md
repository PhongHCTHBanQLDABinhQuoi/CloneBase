# Việc cần phiên Nền sửa ở tệp dùng chung (Lane FE 3 ghi)

| Tệp | Hiện tượng | Đề xuất |
|---|---|---|
| `router/index.js` | Liên kết thông báo `/automation/runs/{id}`, `/automation/rules/{id}` không có route | Chuyển hướng sang `/automation?run=:id`, `/automation?rule=:id` |
| `router/index.js` | Liên kết `/booking/{id}` không có route | Chuyển hướng sang `/booking?id=:id` (view đã đọc `?id=`) |
| `components/shared/AttachmentsPanel.vue` | `toast.push` dùng tone `success`/`error`; `ToastHost` chỉ nhận `ok`/`danger` | Đổi tên tone |
| `views/{Home,Notifications,Profile,Requests,Tasks,Timeoff}View.vue`, `views/{docs,requests,tasks}/*` | Bọc `<AppShell>` trong khi `App.vue` đã bọc: nhiều khả năng hiện hai thanh bên (mới rà mã) | Bỏ `<AppShell>` trong view |
