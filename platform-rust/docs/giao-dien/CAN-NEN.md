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
