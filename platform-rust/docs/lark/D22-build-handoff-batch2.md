# D22 · Bàn giao dựng Batch 2: 6 Phân hệ Đã Gộp (`assets`, `tables`, `delegation`, `meetings`, `booking`, `goals`)

> Tài liệu ánh xạ từ mockup (`mockups/<m>.html`) sang danh sách route thực tế trong `crates/platform-web/src/*.rs` (của 6 phân hệ non-PII đã hợp nhất trên `main` ở `b38c798` + migration `335378e`), kèm thành phần chuẩn (`DESIGN.md` §5.1) và token (`tokens.css`). Không chứa code backend hay dữ liệu PII.

## Quy ước chung mọi phân hệ

- Nhúng [`tokens.css`](tokens.css) (sáng + `[data-theme="dark"]`).
- Mọi lời gọi thay đổi dữ liệu gửi kèm header `Content-Type: application/json`, `X-Requested-With: qtdh`, `credentials: 'same-origin'`.
- Đảm bảo đủ 6 trạng thái D1 cho mỗi view trong `workspace.html`: `main` (danh sách + lọc + chi tiết drawer), `form` (modal/drawer), `empty`, `error` (đặc biệt `409 Conflict` / `403`), `loading` (`.skel`), `mobile` (`<= 768px`, chạm `>= 44px`).

---

## 1. Tài sản công (`assets`)

- **Mockup & Đặc tả:** [`../../mockups/assets.html`](../../mockups/assets.html) · [`assets.md`](assets.md)
- **Migration & Bảng:** `0007_assets.sql` (`13` bảng `ast_*`, role `asset_manager`).
- **Tuyến HTTP thật (`assets_http.rs`, `assets_moves.rs`, `assets_audits.rs`, `assets_reports.rs`):**
  - *Danh mục & Kho:* `GET /api/assets/meta`, `GET|POST /api/assets/categories`, `PUT|DELETE /api/assets/categories/{cid}`, `GET|POST /api/assets/locations`, `PUT|DELETE /api/assets/locations/{lid}`, `GET|POST /api/assets/sources`, `PUT|DELETE /api/assets/sources/{sid}`, `GET /api/assets/settings` (`PUT` đang proxy).
  - *Sổ tài sản & QR:* `GET|POST /api/assets`, `GET /api/assets/lookup`, `GET /api/assets/mine`, `GET /api/assets/labels`, `GET|PUT|DELETE /api/assets/{id}`, `POST /api/assets/{id}/status`, `GET /api/assets/{id}/qr`, `GET /api/assets/{id}/depreciation` (`/api/assets/import` đang proxy).
  - *Điều chuyển / Bàn giao:* `GET|POST /api/assets/moves`, `GET|PUT /api/assets/moves/{mid}`, `POST /api/assets/moves/{mid}/{confirm,reject,cancel,complete}`.
  - *Kiểm kê QR di động:* `GET|POST /api/assets/audits`, `GET|PUT|DELETE /api/assets/audits/{aid}`, `POST /api/assets/audits/{aid}/scan`, `POST /api/assets/audits/{aid}/surplus`, `PUT|DELETE /api/assets/audits/{aid}/items/{iid}`, `POST /api/assets/audits/{aid}/{close,reopen}`.
  - *Báo cáo & Khấu hao:* `GET /api/assets/reports/{summary,fixed-register,tools,movements}`, `GET /api/assets/depreciation`, `GET /api/assets/depreciation/runs`, `DELETE /api/assets/depreciation/runs/{year}`, `POST /api/assets/depreciation/close`.
- **Thành phần & Lưu ý UX:** `.table-wrap` cho sổ TSCĐ-CCDC, `.qr-box` in tem QR từ `/qr` & `/labels`, scanner mobile `>= 44px` cho `/audits/{aid}/scan`.

---

## 2. Bảng dữ liệu đa chiều (`tables`)

- **Mockup & Đặc tả:** [`../../mockups/tables.html`](../../mockups/tables.html) · [`tables.md`](tables.md)
- **Migration & Bảng:** `0008_tables.sql` (`7` bảng `tbl_*`).
- **Tuyến HTTP thật (`tables_http.rs`):**
  - *Cấu trúc Bảng & Thành viên:* `GET /api/tables/meta`, `GET /api/tables/settings`, `GET|POST /api/tables`, `GET|PUT|DELETE /api/tables/{id}`, `GET|PUT /api/tables/{id}/members`.
  - *Cột & Công thức:* `POST /api/tables/{id}/columns`, `POST /api/tables/{id}/columns/reorder`, `PUT|DELETE /api/tables/{id}/columns/{cid}`, `POST /api/tables/{id}/formula/check`, `GET /api/tables/{id}/options`.
  - *Bản ghi & Thùng rác:* `GET|POST /api/tables/{id}/records`, `POST /api/tables/{id}/records/bulk-delete`, `GET|PUT|DELETE /api/tables/{id}/records/{rid}`, `POST /api/tables/{id}/records/{rid}/restore`, `DELETE /api/tables/{id}/records/{rid}/purge`, `POST /api/tables/{id}/trash/empty`, `POST /api/tables/{id}/import` (`import/parse` và `export` đang proxy).
  - *Góc nhìn & Biểu mẫu công:* `GET|POST /api/tables/{id}/views`, `PUT|DELETE /api/tables/{id}/views/{vid}`, `GET|POST /api/tables/{id}/forms`, `PUT|DELETE /api/tables/{id}/forms/{fid}`, `POST /api/tables/{id}/forms/{fid}/token`.
- **Thành phần & Lưu ý UX:** `.view-switcher` (Grid / Kanban / Calendar / Gallery / Form), `table.bitable` bọc `.table-wrap`, `.col-type-tag`, `.cell-edit`, kiểm thử công thức realtime qua `POST .../formula/check`.

---

## 3. Ủy quyền duyệt (`delegation`)

- **Mockup & Đặc tả:** [`../../mockups/delegation.html`](../../mockups/delegation.html) · [`delegation.md`](delegation.md)
- **Migration & Bảng:** `0009_delegation.sql` (`1` bảng `dl_delegations`).
- **Tuyến HTTP thật (`delegation.rs`):**
  - `GET /api/delegation/meta` — danh sách phạm vi phân hệ & quyền có thể ủy quyền.
  - `GET|POST /api/delegation` — danh sách ủy quyền + khởi tạo ủy quyền có thời hạn & phạm vi.
  - `GET /api/delegation/current` — các ủy quyền đang hiệu lực (dùng để hiển thị `.delegation-banner` trên `requests`/`tasks`/`workspace.html`).
  - `GET /api/delegation/{id}` & `POST /api/delegation/{id}/cancel` — xem chi tiết & thu hồi ủy quyền ngay lập tức.
- **Thành phần & Lưu ý UX:** `.delegation-banner` (`--accent-soft` + viền trái `4px var(--accent)`), cảnh báo `409 Conflict` khi cố ủy quyền bắc cầu.

---

## 4. Cuộc họp & Lịch (`meetings`)

- **Mockup & Đặc tả:** [`../../mockups/meetings.html`](../../mockups/meetings.html) · [`meetings.md`](meetings.md)
- **Migration & Bảng:** `0010_meetings.sql` (`15` bảng `mt_*`).
- **Tuyến HTTP thật (`meetings.rs`):**
  - *Tổng quan & Lịch tuần:* `GET /api/meetings/meta`, `GET /api/meetings/counts`, `GET /api/meetings/week`.
  - *Phòng họp & Kiểm tra trùng:* `GET|POST /api/meetings/rooms`, `GET /api/meetings/rooms/schedule`, `PUT|DELETE /api/meetings/rooms/{rid}`, `POST /api/meetings/check` (Free/Busy).
  - *Điều hành cuộc họp:* `GET|POST /api/meetings`, `GET|PUT|DELETE /api/meetings/{id}`, `POST /api/meetings/{id}/{cancel,respond}`, `PUT /api/meetings/{id}/attendance`, `PUT /api/meetings/{id}/minutes`.
  - *Kết luận & Giao việc:* `POST /api/meetings/{id}/conclusions`, `PUT|DELETE /api/meetings/conclusions/{cid}`, `POST /api/meetings/conclusions/{cid}/assign`.
- **Thành phần & Lưu ý UX:** `.week-grid`, `.day-col`, `.mtg-block` (`.live` / `.pending`), `.fb-table` + `.slot-free|busy|leave|picked` (ẩn tiêu đề họp mật khi kiểm lịch bận), nút chuyển kết luận -> công việc.

---

## 5. Đặt lịch Phòng, Xe & Thiết bị (`booking`)

- **Mockup & Đặc tả:** [`../../mockups/booking.html`](../../mockups/booking.html) · [`booking.md`](booking.md)
- **Migration & Bảng:** `0011_booking.sql` (`5` bảng `bk_*`).
- **Tuyến HTTP thật (`booking.rs`):**
  - *Tài nguyên & Cấu hình:* `GET /api/booking/meta`, `GET|POST /api/booking/resources`, `PUT|DELETE /api/booking/resources/{rid}`, `GET /api/booking/resources/{rid}/log`, `PUT /api/booking/settings`.
  - *Lịch & Xung đột:* `GET /api/booking/calendar`, `GET /api/booking/conflicts`, `GET /api/booking/counts`, `GET /api/booking/report`.
  - *Phiếu đặt & Phê duyệt:* `GET|POST /api/booking/bookings`, `GET|PUT /api/booking/bookings/{id}`, `POST /api/booking/bookings/{id}/{approve,reject,cancel,return}`, `PUT /api/booking/bookings/{id}/log`.
- **Thành phần & Lưu ý UX:** Bắt buộc kiểm tra `GET /api/booking/conflicts` trước khi gửi form và hiển thị `.error-banner` rõ khi backend trả `409 Conflict` trùng lịch.

---

## 6. Mục tiêu & OKR (`goals`)

- **Mockup & Đặc tả:** [`../../mockups/goals.html`](../../mockups/goals.html) & [`../../mockups/goals-okr.html`](../../mockups/goals-okr.html) · [`goals.md`](goals.md), [`goals-okr.md`](goals-okr.md)
- **Migration & Bảng:** `0012_goals.sql` (`8` bảng `gl_*`).
- **Tuyến HTTP thật (`goals.rs`):**
  - *Chu kỳ OKR:* `GET /api/goals/meta`, `GET|POST /api/goals/periods`, `PUT|DELETE /api/goals/periods/{pid}`, `POST /api/goals/periods/{pid}/status`.
  - *Mục tiêu & Key Results:* `GET|POST /api/goals`, `GET|PUT|DELETE /api/goals/{id}`, `POST /api/goals/{id}/krs`, `PUT|DELETE /api/goals/krs/{kid}`.
  - *Check-in tiến độ:* `POST /api/goals/{id}/checkins`, `POST /api/goals/krs/{kid}/checkins`.
- **Thành phần & Lưu ý UX:** `.align-tree`, `.align-children`, thanh tiến độ `6px` (`--accent`, đạt 100% đổi `--ok`), badge trạng thái Check-in (`on_track` -> `--ok`, `at_risk` -> `--warn`, `off_track` -> `--danger`).
