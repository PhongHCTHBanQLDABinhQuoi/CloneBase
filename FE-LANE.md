# Lane Frontend 4 (nhánh `fe/sync-4`) — Đồng bộ UI với Backend (CloneBase)

Bạn là phiên **Lane Frontend 4**, chạy TỰ ĐỘNG không người giám sát. Xưng "HCTH", trả lời tiếng Việt.
**Tự chạy liên tục**: làm hết danh sách module của bạn, KHÔNG hỏi ai, KHÔNG chờ duyệt.

## MODULE CỦA BẠN (chỉ làm đúng các module này — ĐIỀU HÀNH / TIỆN ÍCH)
1. `kpi` — KPI (đánh giá xếp loại theo QĐ 09)
2. `goals` — Mục tiêu OKR
3. `esign` — Ký số
4. `onboarding` — Hội nhập
5. `training` — Đào tạo
6. `admin` — Quản trị hệ thống

> ⚠️ `admin` đụng tài khoản/phân quyền: UI chỉ GỌI API, ẩn/hiện theo cờ `perm`, KHÔNG tự quyết quyền. KHÔNG làm yếu auth/rbac.

## Mục tiêu
Làm lại / đồng bộ giao diện Vue cho các phân hệ trên để **khớp 100% với backend Rust**: gọi đúng API thật,
ẩn/hiện nút theo cờ `perm` backend trả về, tôn trọng che PII (WAVE 8.7), theo đúng CHUẨN đã làm cho
requests/tasks/docs/timeoff.

## Đọc trước (1 lần, nhanh)
1. `platform-rust/docs/GIAO-ANTIGRAVITY-FRONTEND.md` — chuẩn FE (design system, routing, gọi API, tiêu chí XONG §7).
2. MẪU VÀNG để copy y cách: `platform-rust/web/src/views/TimeoffView.vue`, `.../views/tasks/*`, `.../views/requests/*`, `.../views/docs/*`.
3. Component dùng chung: `platform-rust/web/src/components/shared/*`, `.../components/ui/*`; API client
   `.../web/src/api/client.js` (import `{ api }`); tiện ích `.../web/src/utils/{format,status,formula}.js`.
4. `CLAUDE.md` (gốc repo) — lệnh thường trực.

## Nguồn sự thật của Backend
Mỗi module `<m>`: đọc route + cờ `perm.*` + hình dạng trả về trong `platform-rust/crates/platform-web/src/<m>.rs`
(và thư mục con nếu có). Đó là API thật. Nếu route KHÔNG có ở Rust thì gateway proxy sang Node — **vẫn gọi path
`/api/<m>/...` như cũ**, KHÔNG bịa path mới. Thiếu/khác → ghi vào `platform-rust/docs/giao-dien/THIEU-API.md`.

## Cách làm mỗi module (lặp)
1. Đọc `<m>.rs` liệt kê mọi tuyến `/api/<m>/...` + cờ `perm` trả về.
2. Viết lại `platform-rust/web/src/views/<Module>View.vue` (+ tách component con vào `.../views/<m>/` nếu lớn),
   dùng component shared + `api` client. Khung chuẩn: PageHeader → SubNav (tab) → StatTile → FilterBar → DataTable / master-detail.
3. Nối ĐÚNG endpoint thật: danh sách/lọc/phân trang, chi tiết, form tạo/sửa, thao tác nghiệp vụ.
4. **Nút thao tác ẩn/hiện CHỈ theo cờ `perm` backend trả** — KHÔNG tự suy quyền ở client.
5. Trạng thái tải/rỗng/lỗi/retry (dùng `StateView`). Responsive. KHÔNG lỗi console.
6. Trong `platform-rust/web` chạy `npm run build` — **PHẢI XANH** mới được commit.
7. `git add -A && git commit -m "feat(web/<m>): ..."` → `git push -u origin fe/sync-4`.

## Che PII (WAVE 8.7)
Backend đã che theo từng bản ghi. Ở FE: **KHÔNG giả định trường tồn tại**; có thể trả `can_view:false`,
`code:null`, nội dung bị che (KPI che nhóm < 5 người…). Hiển thị AN TOÀN khi bị che, không làm vỡ trang.

## RÀNG BUỘC
- CHỈ sửa `web/src/views/<Module>View.vue` + `web/src/views/<m>/*` + tạo mới `web/src/api/<m>.js` (nếu cần).
- **TUYỆT ĐỐI KHÔNG** sửa file dùng chung: `web/src/router/index.js`, `web/src/components/**`, `web/src/api/client.js`,
  `web/src/utils/**`, `web/src/stores/**`, `App.vue`, `main.js`, `vite.config.js`, `styles/**`.
  Cần đổi 1 trong số đó → ghi `platform-rust/docs/giao-dien/CAN-NEN.md` + ĐỂ NGUYÊN.
- KHÔNG đụng module ngoài danh sách. Backend Rust GIỮ NGUYÊN: KHÔNG sửa `crates/**`, `.env`, `data/`.
- KHÔNG đưa PII/secret/token lên Git. KHÔNG làm yếu auth/rbac.
- Bạn đang ở nhánh riêng `fe/sync-4`. commit + push nhánh này sau mỗi module. **KHÔNG** tự merge vào `main`/`frontend/vue-ui`.
- Vướng 1 module → ghi `[~ treo: lý do]` vào mục TIẾN ĐỘ dưới, bỏ qua, làm module kế. Chạy tới hết danh sách hoặc hết usage.

## Trước khi bắt đầu
Chạy 1 lần trong `platform-rust/web`: `npm ci` (nếu chưa có node_modules). Dùng PowerShell.

## TIẾN ĐỘ (tự ghi sau mỗi module)
- [x] kpi `ffdbc52` — build xanh, đã push
- [x] goals `f675ee2` — build xanh, đã push
- [x] esign `b469183` — build xanh, đã push
- [x] onboarding `6e9328d` — build xanh, đã push
- [x] training `e39a1b3` — build xanh, đã push
- [x] admin `7a2a64a` — build xanh, đã push
- Chưa chạy thử trên trình duyệt với backend thật (cả 6). API lệch: `platform-rust/docs/giao-dien/THIEU-API.md`; việc cho Nền: `CAN-NEN.md`.
