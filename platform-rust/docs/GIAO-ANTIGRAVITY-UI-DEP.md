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

## 2. THƯ VIỆN COMPONENT (đã chốt)
Dùng **PrimeVue 4 + preset theme "Aura"** làm nền component (nâng/thay bộ tự xây hiện tại):
- Được ngay: **DataTable** mạnh (sắp xếp/lọc/phân trang/đổi cỡ cột — rất hợp mọi module), Dialog/Drawer,
  Menu, Toast, Select/MultiSelect, DatePicker, Tabs, Breadcrumb, Form controls, Skeleton…
- **BẮT BUỘC tùy biến design token của Aura** theo bản sắc trên (primary = teal `#0369a1`,
  surface = slate/navy, bo góc + bóng theo hướng 1) để **KHÔNG bị "generic"** nhìn như demo PrimeVue.
- Thay thế hợp lệ nếu thấy phù hợp hơn: **Naive UI** (nhẹ, đẹp, theme tốt). **KHÔNG trộn nhiều library.**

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
- Bundle: PrimeVue tree-shakeable — chỉ import component dùng tới, giữ dung lượng gọn.

## 5. THỨ TỰ & BÀN GIAO
1. Thiết lập **PrimeVue Aura + token thương hiệu + Light/Dark + app shell + màn login đẹp**.
2. **Re-skin Nghỉ phép + Chấm công** làm MẪU "chất" → **HCTH duyệt trước**.
3. Duyệt xong mới **nhân ra toàn bộ** module.
4. `.\build.ps1 build` ra `web/dist`; **chụp màn hình báo cáo**; ghi tiến độ `docs/song-song/HANG-DOI.md`.

## 6. CHECKLIST TRƯỚC BÀN GIAO (từ k-ui-ux)
- [ ] Không emoji làm icon (dùng SVG Heroicons/Lucide).
- [ ] `cursor:pointer` trên mọi phần tử bấm được.
- [ ] Hover + transition mượt (150–300ms).
- [ ] Light mode: tương phản chữ ≥ 4.5:1 (Dark mode cũng vậy).
- [ ] Focus bàn phím nhìn thấy rõ.
- [ ] Tôn trọng `prefers-reduced-motion`.
- [ ] Responsive 375 / 768 / 1024 / 1440.
- [ ] Trạng thái rỗng / loading / lỗi cho mọi màn hình.
