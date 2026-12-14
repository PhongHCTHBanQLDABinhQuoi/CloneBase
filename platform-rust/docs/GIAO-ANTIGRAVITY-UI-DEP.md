# LỆNH GIAO ANTIGRAVITY — Phase 2: Nâng tầm thẩm mỹ giao diện `/ui`

> Phase 1 (Vue SPA tại `/ui`) đã chạy nhưng **giao diện còn thô/trơ**. Phase 2: đưa lên mức
> **đẹp – hiện đại – chuyên nghiệp**, đồng bộ cho cả 29 module. Backend Rust GIỮ NGUYÊN.

---

## 1. HƯỚNG THẨM MỸ (đã chốt)
Phong cách **"Modern product dashboard"** — tinh thần **Linear / Vercel / Stripe / Notion**:
sạch, nhiều khoảng trắng, phân cấp thị giác rõ, **bóng đổ tinh tế** (không bóng nặng), **bo góc mềm**
(8–12px), màu nhấn dùng **tiết chế**, **chuyển động vi mô mượt** (150–250ms). Hỗ trợ **Light + Dark**.
- **Giữ bản sắc:** nền thương hiệu navy `#0f172a`, nhấn teal `#0369a1` (được thêm 1 accent sống động
  cho CTA/trạng thái nếu cần), màu ngữ nghĩa ok/warn/danger/info như `DESIGN.md`.
- **Phông:** **Be Vietnam Pro** (phủ tiếng Việt đầy đủ) — **KHÔNG** đổi sang Fira/Atkinson. Dùng thang
  cỡ chữ rõ ràng (display / h1–h4 / body / caption), hệ khoảng cách 4→32.
- **KHÔNG** gradient tím-hồng kiểu AI, **KHÔNG** emoji làm icon, **KHÔNG** glassmorphism blur nặng
  (chỉ dùng mờ nhẹ cho overlay nếu thật cần — ưu tiên sự nghiêm túc của hệ thống cơ quan).

## 2. THƯ VIỆN COMPONENT (đã CHỐT LẠI — Naive UI)
> ⚠️ **ĐỔI QUYẾT ĐỊNH:** KHÔNG dùng PrimeVue nữa. **PrimeVue đã chuyển sang bản thương mại từ v5 và
> cơ chế license đã len vào lõi `@primeuix/*`** → thiếu license key là hiện watermark đỏ
> "Invalid PrimeUI License" ở mọi trang (đã gặp ở bản phase-2 đầu). Hệ thống cơ quan **không ship** code
> dính watermark vi phạm license, và không phụ thuộc thư viện vừa "đổi luật" free→trả phí.

Dùng **Naive UI** (`naive-ui`) — thư viện component Vue 3, **giấy phép MIT miễn phí vĩnh viễn**, hiện đại,
TypeScript, tree-shakeable, theming mạnh:
- Được ngay: **`NDataTable`** (sắp xếp/lọc/phân trang/cố định cột — tương đương, rất hợp mọi module),
  `NModal`/`NDialog`, `NDrawer`, `NInput` (+ `type="textarea"`), `NSelect`, `NDatePicker`, `NTabs`,
  `NBreadcrumb`, `NSkeleton`, `NMessage`/`NNotification`, `NIcon`.
- **BẮT BUỘC tùy biến theme** qua `NConfigProvider :theme-overrides` theo bản sắc (primary = teal
  `#0369a1`, nền slate/navy, bo góc + bóng theo hướng 1, `fontFamily` = Be Vietnam Pro) để **KHÔNG bị
  "generic"**. Light/Dark: `theme = null` (sáng) ↔ `import { darkTheme } from 'naive-ui'` (tối).
- Icon: **Lucide** (`lucide-vue-next`) hoặc `@vicons/*` bọc trong `NIcon` — vẫn SVG, không emoji.
- **KHÔNG trộn nhiều library.** **GỠ bỏ** `primevue`, `@primeuix/themes`, `@primeuix/styled`,
  `primeicons` khỏi `package.json` + mọi import.

## 2b. CHUYỂN ĐỔI PrimeVue → Naive UI (giữ nguyên cấu trúc đã làm)
Bản phase-2 (nhánh `frontend/vue-ui`, đang ở working tree worktree của Antigravity) đã dựng tốt **design
system + app shell + ~8 component bọc + 2 màn mẫu**. **GIỮ NGUYÊN kiến trúc đó**, chỉ **thay lõi**:

| File | PrimeVue (bỏ) | Naive UI (thay bằng) |
|------|---------------|----------------------|
| `main.js` | `app.use(PrimeVue,{theme:...})`, `ToastService`, import `@primeuix/themes` | Bỏ hết; theme qua `NConfigProvider` ở gốc `App.vue` |
| `theme/bqlAura.js` | `definePreset(Aura,...)` | → `theme/naiveTheme.js`: export object `themeOverrides` (`common:{primaryColor, primaryColorHover, borderRadius, fontFamily, ...}`) |
| `App.vue` (gốc) | — | Bọc `<n-config-provider :theme :theme-overrides><n-message-provider><n-dialog-provider>…</>` |
| `components/ui/BaseButton.vue` | `primevue/button` | `NButton` |
| `components/ui/DataTable.vue` | `primevue/datatable` + `column` | `NDataTable` (cột khai báo qua prop `columns`) |
| `components/ui/BaseModal.vue` | `primevue/dialog` | `NModal` (`preset="card"`) |
| `components/ui/DetailDrawer.vue`, `layout/AppShell.vue` | `primevue/drawer` | `NDrawer` + `NDrawerContent` |
| `components/ui/FilterBar.vue`, các View | `primevue/inputtext` | `NInput` |
| `views/TimeoffView.vue` | `primevue/select`, `textarea` | `NSelect`, `NInput type="textarea"` |
| `components/ui/SkeletonBlock.vue` | `primevue/skeleton` | `NSkeleton` |
| `components/ui/ToastHost.vue` | `primevue/toast` + `usetoast` | `useMessage()`/`useNotification()` (có `NMessageProvider` ở gốc) |
| `stores/theme.js` | class `.app-dark` | đổi biến `theme` sáng/tối cho `NConfigProvider`; vẫn lưu lựa chọn |

Giữ nguyên `styles/tokens.css` + `styles/base.css`; ánh xạ `themeOverrides` của Naive về **cùng bộ token**
đó để màu/bo góc/bóng khớp hướng 1. **Sửa** câu mô tả trong `ModuleShellView.vue` còn nhắc "PrimeVue Aura"
thành "Naive UI".

## 3. YÊU CẦU CHẤT LƯỢNG (bắt buộc)
- Icon **SVG nét** (Lucide/Heroicons) — không emoji.
- Mọi phần tử bấm được: `cursor:pointer` + hover + focus rõ; transition 150–300ms.
- Trạng thái **rỗng / đang tải (skeleton) / lỗi** được thiết kế đẹp cho MỌI bảng và trang.
- Tương phản văn bản ≥ **4.5:1**; focus bàn phím nhìn thấy; tôn trọng `prefers-reduced-motion`.
- Responsive **375 / 768 / 1024 / 1440**; co về 1 cột ở màn hẹp.
- **Light + Dark mode** (nút chuyển), lưu lựa chọn người dùng.
- **Màn đăng nhập làm lại cho "chất"**: thẻ login có **thương hiệu** (logo + tên cơ quan "Ban QLDA ĐTXD
  phường Bình Quới"), nền tinh tế (gradient/pattern rất nhẹ hoặc split-panel), KHÔNG để trơ như hiện tại.
- Mỗi module nhất quán: **PageHeader + SubNav + StatTile + FilterBar + DataTable/master-detail**, dùng
  chung component — không mỗi trang một kiểu.

## 4. PHẠM VI & RÀNG BUỘC (giữ nguyên như phase 1)
- **Chỉ sửa** `platform-rust/web/*`. **KHÔNG** chạm `.env` / `data/` / auth-rbac / `main.rs` / `workspace.html`.
- Làm trên nhánh **`frontend/vue-ui`** (hoặc nhánh mới `frontend/ui-polish`); commit + push; **KHÔNG tự
  merge `main`** (đội nội bộ merge sau khi duyệt).
- **GIỮ NGUYÊN** để Rust phục vụ `/ui`: Vite `base:'/ui/'`, vue-router `createWebHistory('/ui/')`,
  output `web/dist/`.
- Full **29 module** được làm (DB chưa có PII). Dữ liệu demo chỉ dùng **mẫu giả lập rõ ràng**, không trộn
  vào dữ liệu vận hành; UI ẩn/hiện nút theo cờ `perm` backend trả về, không tự quyết quyền.
- Bundle: Naive UI tree-shakeable — chỉ import component dùng tới, giữ dung lượng gọn.
- **CHỈ dùng gói MIT.** Tuyệt đối không gói đòi license/hiện watermark. Sau build, grep `dist` + chạy thử
  phải **sạch** cảnh báo kiểu `license`/`Invalid ... License` trong console.

## 5. THỨ TỰ & BÀN GIAO
1. **Thay lõi PrimeVue → Naive UI** theo bảng §2b (gỡ `primevue`/`@primeuix`, thêm `naive-ui`), dựng
   lại theme token thương hiệu + Light/Dark + app shell + màn login đẹp.
2. **Re-skin Nghỉ phép + Chấm công** làm MẪU "chất" → **HCTH duyệt trước**.
3. Duyệt xong mới **nhân ra toàn bộ** module.
4. `.\build.ps1 build` ra `web/dist`; **xác nhận hết watermark + console sạch**; **chụp màn hình báo cáo**;
   ghi tiến độ `docs/song-song/HANG-DOI.md`.

## 6. CHECKLIST TRƯỚC BÀN GIAO (từ k-ui-ux)
- [ ] **Hết watermark "Invalid ... License"** + console KHÔNG còn cảnh báo license (chỉ gói MIT).
- [ ] Không emoji làm icon (dùng SVG Lucide/@vicons).
- [ ] `cursor:pointer` trên mọi phần tử bấm được.
- [ ] Hover + transition mượt (150–300ms).
- [ ] Light mode: tương phản chữ ≥ 4.5:1 (Dark mode cũng vậy).
- [ ] Focus bàn phím nhìn thấy rõ.
- [ ] Tôn trọng `prefers-reduced-motion`.
- [ ] Responsive 375 / 768 / 1024 / 1440.
- [ ] Trạng thái rỗng / loading / lỗi cho mọi màn hình.

---

## 7. STEP 3 — NHÂN BẢN TOÀN HỆ THỐNG (KÍCH HOẠT 14/12 — HCTH đã duyệt mẫu Naive UI)
> HCTH đã duyệt 2 màn mẫu (Nghỉ phép + Chấm công) trên nền Naive UI → dựng NỐT các view Vue còn lại,
> **theo đúng khuôn 2 module mẫu**, trong `platform-rust/web/` nhánh `frontend/vue-ui`.

**Cách làm mỗi module** (thay `ModuleShellView` placeholder bằng view thật):
1. Tạo `web/src/views/<Module>View.vue` theo khuôn `TimeoffView.vue`/`AttendanceView.vue`:
   PageHeader + SubNav + StatTile (nếu có) + FilterBar + **NDataTable** (sort/lọc/phân trang) +
   **DetailDrawer** (NDrawer) + form tạo/sửa (NModal/NDrawer) + đủ **skeleton / empty / error + retry** +
   responsive 375/768/1024/1440.
2. Gọi API thật `/api/<module>/*` với `credentials:'include'` + header `X-Requested-With: qtdh` (dùng
   `api/client.js` sẵn có). **Ẩn/hiện nút theo cờ `perm.*` backend trả về** — KHÔNG tự quyết quyền.
3. Đăng ký route thật trong `web/src/router/index.js`: bỏ module đó khỏi `shellModules`, thêm entry
   `component: <Module>View` (giữ `meta.title/subtitle/icon`).
4. Chế độ `?preview=sample` phi-PII cho HCTH xem trước khi backend sẵn; **gỡ sạch dữ liệu mẫu khi nối dữ liệu thật**.

**Thứ tự ưu tiên** (module đã có backend native mount — nối API thật được ngay): `news` · `tasks` ·
`requests` · `docs` · `chat` · `drive` · `dashboard` · `kpi` · `portal` · `hrm` · `onboarding` ·
`training` · `automation` · `workflow`. (Các module backend đang được 7 terminal hoàn thiện song song —
xem `HANG-DOI.md` WAVE 3; view Vue có thể dựng trước với `?preview=sample`, nối API khi backend xong.)
> ⚠️ **HRM frontend:** DB CHƯA có PII nên dựng được, NHƯNG tuyệt đối chỉ dùng **dữ liệu mẫu giả lập rõ ràng**,
> ẩn trường nhạy cảm theo cờ `perm`, KHÔNG nhúng/hiển thị dữ liệu người thật.

**Bàn giao:** `.\build.ps1 ui` (hoặc `build`) ra `web/dist` sạch (0 watermark, console sạch license) →
chụp màn hình vài module → commit + push `frontend/vue-ui` (KHÔNG tự merge main) → ghi `[x]` từng module
ở HANG-DOI §FRONTEND VUE Step 3 → báo HCTH duyệt & merge theo mẻ.
