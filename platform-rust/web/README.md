# CloneBase / QTDH Platform Web UI (`/ui`)

Tầng giao diện **Vue 3 + Vite + Pinia + Vue Router** phục vụ song song tại `/ui` theo đúng định hướng trong `platform-rust/docs/GIAO-ANTIGRAVITY-FRONTEND.md`, giữ nguyên Rust/Axum làm backend duy nhất và không đụng tới `/app` (`workspace.html`).

## 1. Phạm vi triển khai (Phase 1 + Phase 2 Bước 1–2)

- **Hệ thống giao diện (Naive UI · MIT + Design Tokens)**:
  - `src/theme/naiveTheme.js`: tùy biến `themeOverrides` của **Naive UI** (giấy phép MIT miễn phí vĩnh viễn) theo bản sắc Ban QLDA (`#0f172a` navy + `#0369a1` teal), phông **Be Vietnam Pro**, hỗ trợ **Light + Dark mode** qua `NConfigProvider` + `src/stores/theme.js` (`localStorage`).
  - `src/styles/tokens.css`, `src/styles/base.css`: thang cỡ chữ rõ ràng, viền hairline, bóng tinh tế, `focus-visible`, tôn trọng `prefers-reduced-motion`.
- **Thư viện Component dùng chung (`src/components/`)**:
  - Layout: `AppShell.vue`, `SideNav.vue` (nhóm điều hướng `Cốt lõi`, `Nhân sự`, `Văn phòng`; tự thu thành Naive `NDrawer` ở màn nhỏ `< 1024px`, nút chuyển Sáng/Tối ở Topbar).
  - UI Primitives (bọc Naive UI tree-shakeable + SVG `lucide-vue-next` trong `NIcon`, không emoji): `AppIcon.vue`, `BaseButton.vue` (`NButton`), `BaseCard.vue`, `BaseModal.vue` (`NModal` preset card), `DataTable.vue` (`NDataTable` + sort/phân trang/cuộn ngang), `DetailDrawer.vue` (`NDrawer`), `EmptyState.vue`, `FilterBar.vue` (`NInput`), `PageHeader.vue`, `SkeletonBlock.vue` (`NSkeleton`), `StatTile.vue`, `StatusChip.vue`, `SubNav.vue`, `ToastHost.vue` (`useMessage`).
- **API & State (`src/api/client.js`, `src/stores/auth.js`, `src/stores/toast.js`)**:
  - Gọi trực tiếp `fetch` tới Rust backend (`/api/*`) với `credentials: 'include'` và header chống CSRF `X-Requested-With: qtdh`.
  - Hiển thị nút hành động theo quyền `perm.*` từ backend (không hardcode logic phân quyền).
  - Hỗ trợ tham số `?preview=sample` (dữ liệu mẫu phi PII) để reviewer kiểm tra giao diện offline khi chưa bật backend Rust.
- **Đủ 29 phân hệ trên `/ui` (Phase 1 + Phase 2 Bước 1–3)**:
  - **2 module mẫu**: `TimeoffView.vue` (`/api/timeoff/*`), `AttendanceView.vue` (`/api/attendance/*`).
  - **21 module chuyên sâu kết nối backend Rust sống**: `NewsView.vue`, `TasksView.vue`, `RequestsView.vue`, `DocsView.vue`, `ChatView.vue`, `HrmView.vue` (siết gating trường nhạy cảm theo cờ `perm`), `DriveView.vue`, `KpiView.vue`, `DashboardView.vue`, `PortalView.vue`, `EsignView.vue`, `OnboardingView.vue`, `TrainingView.vue`, `WorkflowView.vue`, `AutomationView.vue`, `MeetingsView.vue`, `BookingView.vue`, `GoalsView.vue`, `AssetsView.vue`, `TablesView.vue`, `DelegationView.vue`.
  - **6 phân hệ vỏ giao diện phi-PII sạch (chờ backend / gating PII)**: `RecruitView.vue`, `PayrollView.vue`, `CitizenView.vue`, `GpmbView.vue`, `IpmView.vue`, `AdminView.vue` (đều đã đăng ký route thật trong `src/router/index.js`).

## 2. Lệnh phát triển & build

Trên Windows PowerShell (nếu policy chặn `npm.ps1`, dùng `npm.cmd`):

```powershell
cd platform-rust\web
npm.cmd install
npm.cmd run dev       # Dev server tại http://localhost:5173/ui/ (proxy /api -> 127.0.0.1:8080)
npm.cmd run build     # Build tĩnh vào platform-rust/web/dist/
npm.cmd run preview -- --port 4174 --host 127.0.0.1
```

## 3. Tích hợp với Rust backend (`/ui` · đã wire ở commit `a3e9017`)

> **Lưu ý:** Lane Frontend chỉ commit mã nguồn `platform-rust/web/` trên nhánh `frontend/vue-ui` (thư mục `node_modules/` và `dist/` được ignore trong `.gitignore`).

Backend Rust (`platform-rust/crates/platform-web/src/main.rs`) và `platform-rust/build.ps1` đã cấu hình sẵn:
- **Build**: chạy `.\build.ps1 ui` (hoặc `.\build.ps1 build` để build cả Vue + Rust), sinh file tĩnh tại `platform-rust/web/dist/`.
- **Serve `/ui`**: `nest_service("/ui", ServeDir(web/dist).fallback(index.html))` chạy song song `/app` (`workspace.html` giữ nguyên). Có thể đổi thư mục qua biến môi trường `UI_DIST_DIR`.
- **Khớp cấu hình SPA**: `vite.config.js` đặt `base: '/ui/'` (`outDir: 'dist'`) và `src/router/index.js` dùng `createWebHistory('/ui/')`.
