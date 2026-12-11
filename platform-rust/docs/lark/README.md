# Bộ đặc tả & Mockup UI theo cảm hứng Lark — CloneBase (`platform-rust`)

> Tài liệu thiết kế sản phẩm và giao diện tĩnh cho các phân hệ non-PII của `bql-platform`, tuân thủ ranh giới bảo mật tại [`../song-song/ANTIGRAVITY-thiet-ke.md`](../song-song/ANTIGRAVITY-thiet-ke.md) và hệ thống thiết kế [`../../DESIGN.md`](../../DESIGN.md).

## Danh mục tài liệu & Mockup

> **Cổng duyệt trực quan tất cả 60 mockup:** Mở [`../../mockups/index.html`](../../mockups/index.html) trên trình duyệt để lọc và truy cập mọi phân hệ.

| Phân hệ | Đặc tả chức năng (Markdown) | Mockup giao diện tĩnh (HTML) | Trọng tâm nâng cấp Lark |
|---|---|---|---|
| **Hệ thống Thiết kế** | [00-design-system.md](00-design-system.md) | [00-design-system.html](../../mockups/00-design-system.html) | Tổng hợp 8 token bổ sung cho `:root`, kho thành phần dùng chung và checklist chất lượng UI |
| **Rỗng, Lỗi & Mobile** | [ui-states-responsive.md](ui-states-responsive.md) | [ui-states-responsive.html](../../mockups/ui-states-responsive.html) | 3 mẫu Empty State, Error/409 cô lập, Inline Validation và quy tắc cảm ứng ≤ 768px / 375px |
| **Bảng tin nội bộ (D1)** | [news.md](news.md) | [news.html](../../mockups/news.html) | Đủ 6 trạng thái D1: Kênh, Duyệt bài, Hỏi đáp, Form, Rỗng, Lỗi, Skeleton, Mobile |
| **Công việc (D1)** | [tasks.md](tasks.md) | [tasks.html](../../mockups/tasks.html) | Đủ 6 trạng thái D1: Danh sách, Duyệt hoàn thành/gia hạn, Form, Rỗng, Lỗi, Skeleton, Mobile |
| **Đặt lịch tài nguyên (D1)** | [booking.md](booking.md) | [booking.html](../../mockups/booking.html) | Đủ 6 trạng thái D1: Phòng/Xe/Thiết bị, Chống trùng 409, Duyệt nhanh Mobile |
| **Tài sản công (D1)** | [assets.md](assets.md) | [assets.html](../../mockups/assets.html) | Đủ 6 trạng thái D1: Sổ TSCĐ-CCDC, In tem & Kiểm kê QR di động, Form & Lỗi CSV |
| **Quy trình (D1)** | [workflow.md](workflow.md) | [workflow.html](../../mockups/workflow.html) | Đủ 6 trạng thái D1: Phễu bước, Kéo ngược/Thất bại, Chuyển bước nhanh Mobile |
| **Ủy quyền duyệt (D1)** | [delegation.md](delegation.md) | [delegation.html](../../mockups/delegation.html) | Đủ 6 trạng thái D1: Phạm vi ủy quyền, Chặn bắc cầu, Thu hồi nhanh Mobile |
| **Văn bản NĐ 30 (D1)** | [docs.md](docs.md) | [docs.html](../../mockups/docs.html) | Đủ 6 trạng thái D1: Sổ đến/đi, Độ khẩn, Bút phê, Duyệt cấp số Mobile |
| **Đề xuất – Phê duyệt** | [requests-approval.md](requests-approval.md) | [requests-approval.html](../../mockups/requests-approval.html) | Inbox 4 góc nhìn, Ủy quyền thay mặt, CC theo mốc & điều kiện, Rẽ nhánh AND/OR + Song song, Nhắc hạn SLA + Duyệt nhanh, E-Sign nội bộ |
| **Cuộc họp & Lịch** | [meetings.md](meetings.md) | [meetings.html](../../mockups/meetings.html) | Lưới lịch + Find Time (Free/Busy), Chuỗi họp định kỳ (Carry-over), Live Meeting Mode (Agenda Timer + Biểu quyết + Điểm danh KPI), Xuất `.docx` NĐ 30 |
| **Tin nhắn** | [chat.md](chat.md) | [chat.html](../../mockups/chat.html) | Hội thoại phân nhóm, Ngăn Thread song song, Tab tài nguyên ghim đầu kênh, Thẻ tương tác Duyệt nhanh / RSVP / Tạo việc, Trợ lý buổi sáng |
| **Bảng dữ liệu** | [tables.md](tables.md) | [tables.html](../../mockups/tables.html) | Đa góc nhìn (Grid / Kanban / Gallery / Calendar / Form), Cột Link / Lookup / Rollup, Inline edit, ACL cấp cột & góc nhìn (chỉ non-PII) |
| **Liên kết tự động** | [automation.md](automation.md) | [automation.html](../../mockups/automation.html) | Luồng Khi–Nếu–Thì trực quan, Trigger lịch/webhook, Biến mẫu an toàn, Thẻ Bot Chat, Step Inspector + Retry |
| **Cổng ứng dụng** | [portal-workplace.md](portal-workplace.md) | [portal-workplace.html](../../mockups/portal-workplace.html) | Workplace Launcher phân nhóm, Action Hub, Command Palette, Bento `portal()` cô lập lỗi |
| **Mục tiêu & OKR** | [goals-okr.md](goals-okr.md) | [goals-okr.html](../../mockups/goals-okr.html) | Cây căn chỉnh Ban–Phòng–Cá nhân, Confidence Check-in, Đồng bộ KR từ Tasks/Tables, Quyền xem chi tiết |
| **Docs & Wiki** | [docs-wiki.md](docs-wiki.md) | [docs-wiki.html](../../mockups/docs-wiki.html) | Wiki cây phân cấp, Soạn thảo khối `blocks_json`, Inline comment neo khối, Snapshot & Xác nhận đọc quy chế |
| **Nghỉ phép & Chấm công** | [timeoff-attendance.md](timeoff-attendance.md) | [timeoff-attendance.html](../../mockups/timeoff-attendance.html) | Đồng hồ ca + Quỹ phép, Tính khấu trừ tức thời, Giải trình công trên bảng, Xác nhận 2 chiều & Lịch ẩn lý do |
| **Kho tài liệu & Ký số** | [drive-esign.md](drive-esign.md) | [drive-esign.html](../../mockups/drive-esign.html) | Cây thư mục + Hạn mức + Phiên bản, Gửi trình ký 1 chạm, Đặt khung chữ ký & QR trên PDF, Khóa tệp tuyệt đối |
| **KPI & Điều hành** | [kpi-dashboard.md](kpi-dashboard.md) | [kpi-dashboard.html](../../mockups/kpi-dashboard.html) | Bảng điều hành BI theo Ban/Phòng, Phiếu chấm KPI QĐ 09 gắn bằng chứng tự động, Ma trận 9 ô |
| **Tuyển dụng & Đào tạo** | [onboarding-training-recruit.md](onboarding-training-recruit.md) | [onboarding-training-recruit.html](../../mockups/onboarding-training-recruit.html) | Chấm hội đồng ẩn danh `UV-xxx`, Lộ trình hội nhập `T+1..T+30`, Khóa học + Trắc nghiệm + Chứng nhận |
| **Vỏ UI 5 phân hệ nhạy cảm** | [shell-ui-pii-modules.md](shell-ui-pii-modules.md) | [shell-ui-pii-modules.html](../../mockups/shell-ui-pii-modules.html) | Khung bố cục + nhãn + ô che non-PII cho `hrm`, `payroll`, `citizen`, `gpmb`, `ipm` (không dữ liệu thật) |
| **D2 · Component Gallery** | [d2-component-gallery.md](d2-component-gallery.md) | [d2-component-gallery.html](../../mockups/d2-component-gallery.html) | Đầy đủ biến thể nút, form, bảng, modal, drawer, tooltip, stepper, pagination |
| **D3 · Mẫu Lark nâng cao** | [d3-lark-patterns.md](d3-lark-patterns.md) | [d3-lark-patterns.html](../../mockups/d3-lark-patterns.html) | Gantt phụ thuộc, Bộ lọc AND/OR lồng, Command Palette Ctrl+K |
| **D4 · Dark Mode** | [d4-dark-mode.md](d4-dark-mode.md) | [d4-dark-mode.html](../../mockups/d4-dark-mode.html) | Biến thể token `[data-theme="dark"]` đạt tương phản WCAG AA ≥ 4.5:1 |
| **D5 · Login & Onboarding** | [d5-login-onboarding.md](d5-login-onboarding.md) | [d5-login-onboarding.html](../../mockups/d5-login-onboarding.html) | Vỏ UI đăng nhập, thử thách 2FA và First-run Onboarding (không auth thật) |
| **D6 · Bộ Icon SVG Sprite** | [d6-icons-sprite.md](d6-icons-sprite.md) | [d6-icons-sprite.html](../../mockups/d6-icons-sprite.html) | 25 symbol SVG nét 1.85px kiểu Lucide + bảng ánh xạ 29 phân hệ |
| **D7 · Accessibility Audit** | [AY-accessibility.md](AY-accessibility.md) | [d7-a11y-audit.html](../../mockups/d7-a11y-audit.html) | Rà soát tương phản, `:focus-visible`, `prefers-reduced-motion`, chạm 44px (51/51 đạt) |
| **D8 · Đặc tả Chuyển động** | [d8-motion-spec.md](d8-motion-spec.md) | [d8-motion-spec.html](../../mockups/d8-motion-spec.html) | Token thời lượng 150–240ms, GPU-only `opacity`/`transform`, GSAP preset + reduced-motion |
| **D9 · Biến thể Landing** | [d9-landing-variants.md](d9-landing-variants.md) | [d9-landing-variants.html](../../mockups/d9-landing-variants.html) | 3 hướng Hero + Section cho trang public bổ trợ `landing.html` |
| **Trang đích công khai (`landing.html`)** | [landing-redesign.md](landing-redesign.md) | [landing.html](../../landing.html) | Thiết kế lại toàn diện: Hero Workbench 4 tab, Quy trình 4 chặng, Bộ lọc 29 phân hệ, Sơ đồ Bảo mật 2 lớp |
| **D10 · Mẫu Thông báo/Email** | [d10-notification-templates.md](d10-notification-templates.md) | [d10-notification-templates.html](../../mockups/d10-notification-templates.html) | Mẫu email & thẻ thông báo non-PII (Phê duyệt, Nhắc SLA, Tóm tắt ngày) |
| **D11 · Bố cục In NĐ 30** | [d11-print-layouts.md](d11-print-layouts.md) | [d11-print-layouts.html](../../mockups/d11-print-layouts.html) | Khổ A4 `@media print` cho Thông báo kết luận NĐ 30/2020 & Báo cáo KPI |
| **D12 · Bộ Biểu đồ Data-Viz** | [d12-dataviz.md](d12-dataviz.md) | [d12-dataviz.html](../../mockups/d12-dataviz.html) | Token `--viz-1..5` tiếp cận, biểu đồ đường & phễu SVG thuần |
| **D13 · Mobile App-Shell** | [d13-mobile-shell.md](d13-mobile-shell.md) | [d13-mobile-shell.html](../../mockups/d13-mobile-shell.html) | Bottom-nav ≤ 5 mục, vùng chạm 44px, `env(safe-area-inset-bottom)` |
| **D14 · Minh họa SVG & Tour** | [d14-illustration-tour.md](d14-illustration-tour.md) | [d14-illustration-tour.html](../../mockups/d14-illustration-tour.html) | 4 tranh minh họa SVG non-brand cho Empty-State + Tour 3 bước |
| **D15 · Trạng thái Xác thực UI** | [d15-auth-states.md](d15-auth-states.md) | [d15-auth-states.html](../../mockups/d15-auth-states.html) | Đổi MK lần đầu, khóa mềm 5 lần/15', hết hạn 401, đăng xuất, lỗi CSRF (UI mẫu) |
| **D16 · Trang lỗi hệ thống** | [d16-error-pages.md](d16-error-pages.md) | [d16-error-pages.html](../../mockups/d16-error-pages.html) | 401, 403 Per-Object, 404, 500, 502 "Module đang hoàn thiện", Bảo trì |
| **D17 · Khu Quản trị (Vỏ Non-PII)** | [d17-admin-shell.md](d17-admin-shell.md) | [d17-admin-shell.html](../../mockups/d17-admin-shell.html) | Người dùng giả lập, Ma trận RBAC trực quan, Cây phòng ban, Audit Log Shell |
| **D18 · Thông báo & Hoạt động** | [d18-notifications.md](d18-notifications.md) | [d18-notifications.html](../../mockups/d18-notifications.html) | Notification center, đọc bài News quan trọng, hoạt động cầu A3 & SSE |
| **D19 · Bàn giao dựng Build Handoff** | [D19-build-handoff.md](D19-build-handoff.md) | [demo.html](../../crates/platform-web/src/demo.html) | Ánh xạ App-Shell + `news` + `tasks` + `requests` sang route API & `X-Requested-With: qtdh` |
| **D20 · Command Palette & Phím tắt** | [d20-command-palette.md](d20-command-palette.md) | [d20-command-palette.html](../../mockups/d20-command-palette.html) | Lớp phủ `Ctrl+K` / `/` và Cheat-sheet phím tắt thống nhất |
| **D21 · Xuất Token CSS** | [tokens.css](tokens.css) | [DESIGN.md](../../DESIGN.md) | Xuất nguyên bản toàn bộ `:root` & `[data-theme="dark"]` để nhúng thẳng vào app thật |
| **D22 · Bàn giao Batch 2 (6 module)** | [D22-build-handoff-batch2.md](D22-build-handoff-batch2.md) | — | Ánh xạ route Rust thật cho `assets`, `tables`, `delegation`, `meetings`, `booking`, `goals` |
| **D23 · Đối chiếu UI Thật (/app)** | [D23-ui-parity.md](D23-ui-parity.md) | [d23-workspace-parity.html](../../mockups/d23-workspace-parity.html) | Kiểm tra sai lệch token, gradient/màu tím, thiếu responsive ≤860px & lỗi API của `workspace.html` |
| **D24 · Bàn giao Batch 3** | [D24-build-handoff-batch3.md](D24-build-handoff-batch3.md) | `automation.html` / `workflow.html` | Ánh xạ route dự kiến + thành phần + token cho `automation` & `workflow` (non-PII) |
| **Thông báo SSE & Tìm kiếm** | [notifications-search.md](notifications-search.md) | [notifications-search.html](../../mockups/notifications-search.html) | Thông báo `action: true` xử lý nhanh, trạng thái SSE `/api/events`, tìm kiếm toàn cục non-PII |
| **Cổng duyệt Mockup (QA)** | [AZ-index-qa.md](AZ-index-qa.md) | [index.html](../../mockups/index.html) | Cổng tìm kiếm, lọc nhóm và mở nhanh toàn bộ 60 trang mockup |

> **Mockup tách riêng 1-1 theo ID module (đều hỗ trợ Dark Mode):** Ngoài các bản ghép trên, thư mục `platform-rust/mockups/` đã có sẵn tệp riêng đủ 6 trạng thái D1 cho từng module: `requests.html`, `goals.html`, `portal.html`, `timeoff.html`, `attendance.html`, `drive.html`, `esign.html`, `kpi.html`, `dashboard.html`, `onboarding.html`, `training.html`, `recruit.html`, và 5 vỏ non-PII tách riêng `hrm.html`, `payroll.html`, `citizen.html`, `gpmb.html`, `ipm.html` (chỉ bố cục + nhãn + ô che, không dữ liệu thật). Đặc tả tương ứng: [requests.md](requests.md), [goals.md](goals.md), [portal.md](portal.md).

## Quy ước chung trong bộ mockup

- **App shell thống nhất:** Thanh bên trái nền `--brand` (`#0f172a`), màu nhấn `--accent` (`#0369a1`), nền `--bg` (`#f1f5f9`), thẻ `--surface` (`#ffffff`), viền `--border` (`#e2e8f0`).
- **Typography & Icon:** Phông `Be Vietnam Pro` (fallback `Segoe UI`, `system-ui`), `ui-monospace` cho mã phiếu/số tiền/mã hiệu. Toàn bộ icon dùng SVG nét (`stroke-width: 1.75–2`, `currentColor`), không dùng emoji, không gradient.
- **Tương tác thử nghiệm:** Mỗi tệp HTML chạy độc lập khi mở trực tiếp bằng trình duyệt (chuyển tab, lọc danh sách, chuyển góc nhìn, xem ngăn chi tiết / drawer / modal mẫu) bằng JS nội bộ thuần, không gọi mạng ngoài (trừ `@import` Google Fonts có fallback hệ thống).
- **Đề xuất mở rộng `DESIGN.md`:** Toàn bộ biến CSS hoặc thành phần mới phát sinh khi dựng mockup (ví dụ: `--nav-item-active`, `--split-pane`, `.timeline-step`, `.kanban-col`, `.thread-panel`, `.freebusy-grid`) đều được ghi chú thành mục **"Đề xuất bổ sung cho DESIGN.md"** ở cuối từng tệp HTML để AI chính xem xét gộp vào `platform-rust/DESIGN.md`.
