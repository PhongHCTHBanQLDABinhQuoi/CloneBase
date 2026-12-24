# Lane Frontend 2 (nhánh `fe/sync-2`) — Đồng bộ UI với Backend (CloneBase)

Bạn là phiên **Lane Frontend 2**, chạy TỰ ĐỘNG không người giám sát. Xưng "HCTH", trả lời tiếng Việt.
**Tự chạy liên tục**: làm hết danh sách module của bạn, KHÔNG hỏi ai, KHÔNG chờ duyệt.

## MODULE CỦA BẠN (chỉ làm đúng các module này — DÂN/DỰ ÁN + tiện ích)
1. `citizen` — Tiếp công dân / Đơn thư  ⚠️PII
2. `gpmb` — Giải phóng mặt bằng  ⚠️PII + số tiền bồi thường
3. `ipm` — Dự án đầu tư  ⚠️nhạy cảm (hợp đồng/nhà thầu/giải ngân)
4. `assets` — Tài sản
5. `tables` — Bảng dữ liệu
6. `delegation` — Ủy quyền

> ⚠️ `citizen/gpmb/ipm` là PII/nhạy cảm nặng — che PII là bắt buộc (xem mục "Che PII"). KHÔNG đưa PII thật lên Git.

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
7. `git add -A && git commit -m "feat(web/<m>): ..."` → `git push -u origin fe/sync-2`.

## Che PII (WAVE 8.7) — BẮT BUỘC
Backend đã che theo từng bản ghi. Ở FE: **KHÔNG giả định trường tồn tại**. Nhiều trường có thể vắng mặt,
hoặc trả `can_view:false`, `code:null`, CCCD/địa chỉ/SĐT/số tiền dạng che. Hiển thị AN TOÀN khi bị che
(ví dụ "••••" hoặc "Không có quyền xem"), không làm vỡ trang. KHÔNG tự gọi thêm API để lấy trường bị che.

## RÀNG BUỘC
- CHỈ sửa `web/src/views/<Module>View.vue` + `web/src/views/<m>/*` + tạo mới `web/src/api/<m>.js` (nếu cần).
- **TUYỆT ĐỐI KHÔNG** sửa file dùng chung: `web/src/router/index.js`, `web/src/components/**`, `web/src/api/client.js`,
  `web/src/utils/**`, `web/src/stores/**`, `App.vue`, `main.js`, `vite.config.js`, `styles/**`.
  Cần đổi 1 trong số đó → ghi `platform-rust/docs/giao-dien/CAN-NEN.md` + ĐỂ NGUYÊN.
- KHÔNG đụng module ngoài danh sách. Backend Rust GIỮ NGUYÊN: KHÔNG sửa `crates/**`, `.env`, `data/`.
- KHÔNG đưa PII/secret/token lên Git. DB đang trống → dữ liệu dựng giao diện chỉ dùng mẫu rõ ràng là giả, gỡ sạch sau.
- Bạn đang ở nhánh riêng `fe/sync-2`. commit + push nhánh này sau mỗi module. **KHÔNG** tự merge vào `main`/`frontend/vue-ui`.
- Vướng 1 module → ghi `[~ treo: lý do]` vào mục TIẾN ĐỘ dưới, bỏ qua, làm module kế. Chạy tới hết danh sách hoặc hết usage.

## Trước khi bắt đầu
Chạy 1 lần trong `platform-rust/web`: `npm ci` (nếu chưa có node_modules). Dùng PowerShell.

## TIẾN ĐỘ (tự ghi sau mỗi module)
Cả 6 module: `npm run build` xanh, đã commit + push. **Chưa chạy thử trên trình duyệt với backend thật.**
- [x] `citizen` — 7d523c1
- [x] `gpmb` — ee5de19
- [x] `ipm` — 7929eb7
- [x] `assets` — 655b35d
- [x] `tables` — dd6cf7d
- [x] `delegation` — e0a916b
- Việc còn lại cho lane Nền/Backend: `platform-rust/docs/giao-dien/CAN-NEN.md`, `THIEU-API.md`.
