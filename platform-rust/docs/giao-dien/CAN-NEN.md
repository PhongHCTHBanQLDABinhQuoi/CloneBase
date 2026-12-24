# Việc cần phiên Nền xử lý ở tệp dùng chung

| Phân hệ | Tệp | Cần đổi | Lý do |
|---|---|---|---|
| hrm | web/src/router/index.js | Thêm redirect `/hrm/:id(\\d+)` → `/hrm?uid=:id`, `/hrm/changes/:id` → `/hrm?tab=changes&change=:id`, `/hrm/decisions` → `/hrm?tab=decisions` | Link trong thông báo của backend đang rơi về /home |
| (timeoff và các view tự bọc) | web/src/App.vue hoặc view | `App.vue` đã bọc `AppShell`; view nào bọc thêm lần nữa sẽ lặp khung (cần kiểm trên trình duyệt) | AppShell không tự chống lồng |

## recruit
- router: thông báo backend trỏ tới `/recruit/campaigns/{id}[?tab=]`, `/recruit/plans/{id}`, `/recruit/requests[?scope=pending]` nhưng router chưa có (rơi về /home). Cần redirect sang `/recruit?tab=...` (hiện chỉ có `/recruit/scoring`).

## attendance
- router: thông báo backend trỏ tới `/attendance/requests?type=&open=`, `/attendance/schedule?group_id=&month=`, `/attendance/timesheet?month=&tab=confirm` nhưng router chỉ có `/attendance` (rơi về /home). Cần redirect 3 đường dẫn này về `/attendance` giữ nguyên query (trang đã đọc sẵn `type/open/group_id/month/tab`).
- ToastHost chỉ nhận tone `ok/danger/warn`; `AttachmentsPanel` (và một số view) đẩy `success/error` nên hiện dạng thông tin thường. Cần cho ToastHost nhận thêm 2 tên này.

## gpmb
- `web/src/router/index.js`: thêm tuyến `/gpmb/cases/:id` → `GpmbView` (thông báo "được giao phụ trách hồ sơ" của backend trỏ tới đường này; GpmbView đã đọc `route.params.id`).

## citizen
- `web/src/router/index.js`: thêm tuyến `/citizen/petitions/:id` và `/citizen/schedule` (thông báo của backend trỏ tới các đường này; hiện chỉ có `/citizen`).

## ipm (lane FE2)
- `web/src/router/index.js`: thông báo của backend trỏ `/ipm/projects/{id}` (kèm `?tab=progress`) và `/ipm/contracts/{id}` nhưng router chỉ có `/ipm` → rơi về `/home`. Cần thêm redirect sang `/ipm?project={id}` và `/ipm?contract={id}` (IpmView đã đọc hai tham số này).

## tables (lane FE2)
- `web/src/router/index.js`: thông báo/tự động hóa của backend trỏ `/tables/{id}?record={rid}` nhưng router chỉ có `/tables` → cần redirect `/tables/:id` sang `/tables?table={id}&record={rid}` (TablesView đã đọc hai tham số này).

## assets (lane FE2)

- `router/index.js`: đổi `path: '/assets'` thành `'/assets/:pathMatch(.*)*'` để liên kết thông báo `/assets/{id}`, `/assets/moves/{id}`, `/assets/audits/{id}`, `/assets/reports?...` mở đúng (AssetsView đã xử lý sẵn).
- Mã QR trỏ `/#/assets/code/<mã>` (kiểu hash của giao diện cũ), router `/ui` (history) chưa nhận; cần chuyển hướng sang `/ui/assets` và tra mã qua `GET /api/assets/lookup`.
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
# Việc cần phiên Nền sửa ở tệp dùng chung (ghi từ Lane FE 4)

1. `web/src/router/index.js`: liên kết trong thông báo backend đang rơi về `/home`. Thêm redirect (giữ query) trước tuyến bắt-tất-cả:
   - `/goals/:id` → `/goals?id=`
   - `/esign/:id` → `/esign?id=`
   - `/onboarding/:id` → `/onboarding?id=` (kiểu cũ: `/onboarding/templates[/:id]` → `?tab=templates[&id=]`)
   - `/training/plans/:id` → `?tab=plans&id=`; `/training/learn/:id` → `?learn=`; `/training/attempts/:id` → `?attempt=`; `/training/grading/:id` → `?tab=grading&attempt=`
   - `/kpi/evaluations/:id` → `?tab=eval&id=`; `/kpi/periods/:id` → `?tab=periods&id=`; `/kpi/peer/:id` → `?tab=peer&id=`; `/kpi/violations` → `?tab=violations`; `/kpi/quarter` → `?tab=quarter`; `/kpi/annual[/:id]` → `?tab=annual[&id=]`; `/kpi/products/:id` → `?tab=products&id=`
2. `AttachmentsPanel`, `CommentsPanel`, `NotificationsView` dùng tone `success`/`error`; `ToastHost` chỉ nhận `ok`/`danger`/`warn`.
3. `TasksView`, `RequestsView`, `TimeoffView` bọc `AppShell` hai lần (App.vue đã bọc).
4. `components/layout/SideNav.vue`: `canAdmin` kiểm `admin.view`/`admin.manage` (không tồn tại) nên hr/director/manager không thấy mục Quản trị.
5. `config/modulesRegistry.js`: còn dữ liệu mẫu của admin.
6. Ký số xem trước PDF nạp `/vendor/pdfjs` do Node phát: cần Rust tự phục vụ và proxy `/vendor` trong `vite.config.js`.
