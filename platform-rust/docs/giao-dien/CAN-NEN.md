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

---

# Trạng thái xử lý (phiên Nền)

Mọi mục ghi ở trên đã được xử lý, chia làm hai đợt:

- **Đợt 1 — commit `d054e0a`:** redirect deep-link trong `router/index.js` cho hrm, recruit, attendance,
  gpmb, citizen, ipm, tables, assets, automation, booking, chat, meetings, workflow, goals, esign,
  onboarding, training, kpi; `ToastHost` nhận thêm tone `success`/`error`; bỏ `AppShell` bọc lồng trong
  các view; sửa cờ quyền `canAdmin` của `SideNav.vue`.
- **Đợt 2 — commit `93d6b81`:** 4 mục còn lại dưới đây.

| # | Mục | Trạng thái | Cách xử lý |
|---|---|---|---|
| 1 | `utils/format.js` `sanitizeHtml` bỏ tiêu đề/bảng/liên kết; Drive phải tự viết bộ lọc riêng | **ĐÃ XONG** (`93d6b81`) | Đưa danh sách trắng đầy đủ (h1–h4, table/thead/tbody/tr/th/td, a, blockquote/pre/code/hr/span/s/sub/sup) vào `utils/format.js`, khớp danh sách trắng của backend `drive.rs`; chặn `script`/`style`/`iframe`/`svg`/`form`…, bỏ mọi thuộc tính ngoài danh sách (kể cả `on*`), loại `href`/`src` không hợp `SAFE_HREF` (`javascript:`, `data:`), luôn thêm `rel="noopener noreferrer"` cho `a` (và `target="_blank"` cho liên kết ngoài). `views/drive/docHtml.js` bỏ bản sao, gọi lại hàm chung (giữ nguyên tên `sanitizeDocHtml`, `SAFE_HREF`, `escapeHtml`, `printDoc`). |
| 2 | Chat chưa có huy hiệu tin nhắn chưa đọc | **ĐÃ XONG** (`93d6b81`) | `AppShell.vue` gọi `GET /api/chat/unread` (trả `{ unread, conversations }`), đổ vào `badges.chat`; `SideNav.vue` hiện số trên mục "Tin nhắn" (>99 hiện `99+`). Làm mới 60 giây/lần, khi quay lại tab và khi có sự kiện SSE `module=chat`; chặn gọi dồn (<15 giây); dừng hẳn khi tab bị ẩn, khi chưa đăng nhập/xem mẫu, khi đăng xuất hoặc rời khung. |
| 3 | `config/modulesRegistry.js` còn dữ liệu mẫu của admin | **ĐÃ XONG** (`93d6b81`) | Bỏ hẳn `sampleRows` của phân hệ `admin` (tài khoản `admin_sample` và dòng "dịch vụ" bịa). `ModuleWorkspaceView` nay hiện trạng thái "chờ backend hoàn thiện tuyến API" khi phân hệ `plannedApi` không có dữ liệu mẫu, thay vì bảng rỗng. Rà cả tệp: 31 dòng mẫu, 6 dòng chưa gắn nhãn (payroll/meetings/booking/goals/assets/automation) đã thêm "(mẫu)"; `sampleRows` chỉ chạy khi mở `?preview=sample`. |
| 4 | Ký số xem trước PDF nạp `/vendor/pdfjs` nên hỏng ở `npm run dev` | **ĐÃ XONG** (`93d6b81`) | Thêm `'/vendor'` vào `server.proxy` của `web/vite.config.js`, cùng đích với `/api` (`VITE_API_TARGET`, mặc định `http://127.0.0.1:8180`). Không đổi `base`, `build` hay đích mặc định. |

Ghi chú còn treo (không thuộc 4 mục trên):

- Tab "Trạng thái dịch vụ" của phân hệ Quản trị trỏ `GET /health` — máy chủ trả một đối tượng, không
  phải danh sách, nên bảng hiện trạng thái rỗng. Cần backend bổ sung tuyến trả danh sách dịch vụ.
- `ModuleWorkspaceView` vẫn còn liên kết `Kiểm tra bản /app` trong dải báo "chờ API" (giao diện cũ).
