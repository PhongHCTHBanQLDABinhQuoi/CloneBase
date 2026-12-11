# LỆNH GIAO ANTIGRAVITY — Dựng lớp giao diện (frontend) cho CloneBase

> HCTH giao Antigravity thực hiện. **Backend Rust/Axum GIỮ NGUYÊN** — Antigravity **chỉ** dựng lớp
> trình bày (presentation layer). Đọc kỹ mục "RÀNG BUỘC BẮT BUỘC" trước khi làm.

---

## 0. MỤC TIÊU
Mỗi phân hệ (module) là **một trang riêng, có bố cục riêng** như Base.vn / Lark — không nhồi tất cả
vào một vùng nội dung như bản HTML hiện tại. Phải **đẹp, nhất quán**, có **hệ thiết kế (design system)
dùng chung** cho cả 29 module.

## 1. KIẾN TRÚC (không được đổi khác)
- **Backend = Rust/Axum** (thư mục `platform-rust/`): giữ nguyên toàn bộ API, xác thực, phân quyền 2 lớp,
  SQLite. **KHÔNG** viết lại, **KHÔNG** thêm backend Node/SSR.
- **Frontend = SPA client-side**: **Vue 3 + Vite + vue-router + Pinia**. Build ra thư mục tĩnh `dist/`.
  - **Node CHỈ dùng lúc build** (máy dev/CI). **Production KHÔNG chạy Node** — Rust phục vụ `dist/`
    qua `tower-http ServeDir`, hoặc nhúng bằng `include_dir!`. **Tuyệt đối không Next.js/Nuxt SSR.**
  - Gắn bước build vào `platform-rust/build.ps1` (chạy `npm ci && npm run build` trước `cargo build`).
- **Chạy song song, không phá cái cũ**: phục vụ bản mới ở đường dẫn riêng `/ui`, giữ nguyên
  `/app` (bản HTML hiện tại) cho tới khi HCTH duyệt xong mới chuyển. **KHÔNG xóa/sửa `workspace.html`.**
- Thư mục nguồn frontend đặt tại **`platform-rust/web/`**, build ra **`platform-rust/web/dist/`**.

### Phần Rust-side ĐÃ CHUẨN BỊ SẴN (đội nội bộ làm, Antigravity chỉ cần khớp)
- Rust đã phục vụ `web/dist` tại **`/ui`** (tuyến `nest_service("/ui", ServeDir.fallback(index.html))`
  trong `crates/platform-web/src/main.rs`) — có **SPA fallback** để vue-router history-mode deep-link
  chạy. Đổi đường dẫn bằng env `UI_DIST_DIR` nếu cần. Khi `web/dist` chưa có thì `/ui` trả 404 (không lỗi).
- `build.ps1` đã móc: **`.\build.ps1 build`** tự build frontend (nếu có `web/package.json` + npm) rồi
  build Rust; **`.\build.ps1 ui`** chỉ build frontend. Thiếu npm/web thì bỏ qua, không chặn Rust.
- **Antigravity BẮT BUỘC khớp 2 điểm** để `/ui` chạy đúng:
  1. Vite đặt **`base: '/ui/'`** (trong `vite.config`) để asset nạp đúng `/ui/assets/...`.
  2. vue-router dùng **`createWebHistory('/ui/')`**.
  3. Output build đúng `web/dist/` (mặc định của Vite — giữ nguyên).

## 2. HỆ THIẾT KẾ (DESIGN SYSTEM) — làm TRƯỚC TIÊN
Lấy đúng token hiện có trong `platform-rust/crates/platform-web/src/workspace.html` (phần `:root` của
`<style>`) làm chuẩn, chuyển thành biến CSS / theme Vue:
- **Màu**: nền `#eef2f7`, surface `#fff`, mực `#0f172a`/`#475569`/`#8a98ab`, viền `#e4e9f0`, thương hiệu
  nền `#0b1220`, nhấn `#0369a1` (+ soft `#e0f2fe`), trạng thái ok `#047857` / warn `#b45309` /
  danger `#be123c` / info `#1d4ed8` / purple `#7c3aed` (mỗi màu có bản *-soft).
- **Bo góc**: 7 / 11 / 16 / pill. **Bóng đổ**: 3 mức (sh-1/2/3). **Font**: `Be Vietnam Pro`.
- **Không dùng emoji làm icon** — dùng bộ SVG nét (Lucide-style) như hiện tại.
- Xây **thư viện component dùng lại** cho mọi module: `AppShell` (sidebar + topbar), `SideNav` (có nhóm
  mục), `PageHeader` (tiêu đề + mô tả + nút chính), `SubNav` (tab con gạch chân), `StatTile` (ô số liệu),
  `FilterBar`, `DataTable` (cột, header, hover, zebra, cột số căn phải), `Chip`/`Badge` (theo tone trạng
  thái), `Button` (các biến accent/secondary/ghost/ok/warn/danger/sm), `Card`, `EmptyState`, `Skeleton`,
  `Drawer`/`DetailPanel` (master–detail 2 cột), `Modal`/`Ask` (form hỏi nhanh), `Toast`.
- **Khung trang chuẩn mỗi module**: PageHeader → SubNav (tab con) → StatTile (hàng số liệu) → FilterBar →
  nội dung (DataTable hoặc bố cục 2 cột danh sách–chi tiết).

## 3. ĐỊNH TUYẾN (ROUTING)
Mỗi module một đường dẫn riêng (`/ui/timeoff`, `/ui/drive`, `/ui/kpi`…): bookmark / F5 / nút lùi–tới đều
chạy. Sidebar chia nhóm: **Cốt lõi** (Bảng tin, Công việc, Đề xuất, Bảng điều hành) · **Nhân sự** (Hồ sơ,
Nghỉ phép, Chấm công, Hội nhập, Đào tạo, KPI) · **Văn phòng** (Văn thư, Tệp, Tin nhắn, Quy trình, Tự động
hóa, Cổng thông tin).

## 4. GỌI API (KHÔNG tự tạo dữ liệu, KHÔNG tự tạo backend)
- Dùng `fetch` tới API Rust sẵn có, `credentials: 'include'`, gửi kèm header CSRF **y như** cách
  `workspace.html` hiện tại đang làm (xem hàm `api()` trong file đó để sao đúng cơ chế cookie + CSRF).
- Base path mỗi module (đọc chi tiết route trong `platform-rust/crates/platform-web/src/<module>.rs`):
  `news, tasks, requests` · `hrm` · `docs` · `drive` (`/api/drive/*`) · `chat` · `timeoff` ·
  `attendance` · `automation` · `workflow` · `kpi` · `dashboard` · `portal` · `onboarding` ·
  `training`. Module nào backend Rust **chưa có route** (ví dụ lương/dân/gpmb/ipm chưa port) thì **dựng
  giao diện trước**, nối API sau khi backend sẵn sàng.
- **Ẩn/hiện nút thao tác CHỈ dựa trên cờ quyền do backend trả về** (ví dụ `perm.decide`, `perm.cancel`
  của Nghỉ phép). **KHÔNG tự suy diễn quyền ở client.** Backend là nơi duy nhất quyết định quyền.

## 5. ⛔ RÀNG BUỘC BẮT BUỘC (vẫn giữ dù DB đang trống)
HCTH xác nhận hệ thống **MỚI xây, DB hiện CHƯA có bất kỳ dữ liệu PII thật nào**, nên Antigravity **được
làm ĐẦY ĐỦ tất cả 29 module** (kể cả `hrm` hồ sơ nhân sự, lương/`payroll`, dân/`citizen`, `gpmb`, `ipm`) —
dựng giao diện hoàn chỉnh và nối API thật. Các lằn ranh kỹ thuật sau **vẫn giữ nguyên** (bảo vệ hệ thống,
không liên quan tới việc DB trống):
1. **KHÔNG** đọc-để-gửi-ra-ngoài hay commit: `.env`, thư mục `data/`, token, secret, mật khẩu, khóa API.
   (`.env` chứa khóa phiên/JWT/token — lộ là nguy hiểm **dù DB trống**.)
2. **KHÔNG làm yếu / viết lại** cơ chế xác thực & phân quyền 2 lớp ở backend Rust. Frontend **chỉ gọi** API;
   backend là nơi duy nhất quyết định quyền; UI ẩn/hiện nút theo cờ `perm` backend trả về, không tự quyết.
3. **Dữ liệu demo**: nếu cần dữ liệu để dựng/kiểm giao diện, chỉ dùng **dữ liệu mẫu rõ ràng là giả lập**
   (không phải thông tin người dân/nhân sự có thật), **không trộn lẫn** vào dữ liệu vận hành; khi bắt đầu
   có dữ liệu thật thì **gỡ sạch** dữ liệu mẫu.
4. **KHÔNG** sao chép mã nguồn / thương hiệu / logo của Base.vn hay Lark. Giao diện tự thiết kế theo
   design system ở trên.
5. **Git**: `git pull/rebase` trước khi sửa; làm trên **nhánh riêng** (ví dụ `frontend/vue-ui`); commit +
   push nhánh; **KHÔNG tự merge vào `main`**; **KHÔNG** commit `.env`, `data/`, hay bất cứ secret nào.

## 6. BÀN GIAO & THỨ TỰ
1. Dựng **AppShell + design system + thư viện component** trước (nền chung).
2. Làm **MẪU 1–2 module** để HCTH duyệt "chất": **Nghỉ phép** (`timeoff`) và **Chấm công**
   (`attendance`) — đủ bố cục: PageHeader + SubNav + StatTile + FilterBar + DataTable + panel chi tiết +
   nút thao tác theo quyền backend.
3. HCTH duyệt xong mới **nhân ra đầy đủ** các module còn lại (gồm cả hrm, lương, dân, gpmb, ipm).
4. Mỗi lần xong một mảng: build thử (`npm run build` → Rust serve `dist`), chụp màn hình bản non-PII
   báo cáo; ghi chú tiến độ vào `platform-rust/docs/song-song/HANG-DOI.md`.

## 7. TIÊU CHÍ "XONG" MỖI MODULE
- Trang riêng, routing chạy, dùng đúng component dùng chung (không CSS rời rạc mỗi trang mỗi kiểu).
- Nối đúng API thật, có trạng thái tải / rỗng / lỗi.
- Nút thao tác hiện đúng theo cờ quyền backend; không tự quyết quyền ở client.
- Responsive (co về 1 cột ở màn hẹp); không lỗi console.
