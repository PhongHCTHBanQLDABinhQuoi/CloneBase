# Kế hoạch chuyển nốt đường ghi sang Rust (chạy đơn tiến trình cho cơ quan mới)

> Lập ngày **30/12/2026** (Đợt dài 4 — Việc 1).  
> **Cơ sở đo:** bảng đối chiếu tại [DUONG-DI-CO-QUAN-MOI.md](DUONG-DI-CO-QUAN-MOI.md) §4 (commit `ab789cd`)
> và đọc **chỉ-đọc** mã Node trong `server/` (`server/modules/admin/index.js`, `server/core/routes.js`,
> `server/core/mail.js`, `server/core/files.js`).  
> **Ranh giới:** chỉ ghi tài liệu trong `platform-rust/docs/`; **không sửa** `server/` hay `crates/`;
> **không mở** `auth.js`, `rbac.js`, `security.js`, `apitokens.js`, hay các phân hệ vùng cấm.

---

## 0. Vì sao đây là nút thắt của cơ quan mới

Với một cơ quan mới chạy mô hình **Cách C** (một mã nguồn, mỗi cơ quan một CSDL), toàn bộ luồng dựng
cơ quan từ trắng là **đường GHI cấu hình** (bước 5 SMTP, bước 7 nhận diện đơn vị + logo, bước 8
phòng ban & chức danh). Hiện tại:
- **Đọc (`GET`)** phần lớn đã sang Rust.
- **Ghi (`PUT`/`POST`/`DELETE`)** trên cấu hình đơn vị, SMTP và logo **vẫn quay về `proxy_handler` của
  Node** (hoặc chưa có trong Rust).
- Hệ quả: **chưa thể tắt tiến trình Node** để chạy 1 tiến trình Rust thuần cho cơ quan mới.

*(Riêng `/api/groups` đã xong trọn cả đọc lẫn ghi trong Rust — `DUONG-DI-CO-QUAN-MOI.md` §4.)*

---

## 1. Phân tích từng tuyến (từ mã Node `server/`)

### 1.1 `PUT /api/admin/settings` — **Ưu tiên #1 (cao nhất)**

- **Nguồn Node:** `server/modules/admin/index.js:476–513` (`need('admin.settings.manage')`).
- **Node đang làm gì:**
  1. Chỉ nhận **23 khóa cố định** (`SETTING_KEYS`):
     - `org.*` (9): `org.name`, `org.short_name`, `org.parent`, `org.app_name`, `org.address`, `org.phone`, `org.email`, `org.tax_code`, `org.director_user_id`.
     - `work.*` (5): `work.morning_start`, `work.morning_end`, `work.afternoon_start`, `work.afternoon_end`, `work.saturday`.
     - `backup.*` (3): `backup.auto`, `backup.time`, `backup.keep`.
     - `security.*` (2): `security.require_2fa_roles` (mảng mã vai trò, lọc theo `SELECT code FROM roles`), `security.login_history_days` (số nguyên `30..3650`).
     - `profile.*` (2): `profile.lock_phone`, `profile.lock_birth_date` (ép `bool`).
     - `api.*` (2): `api.rate_per_minute` (số nguyên `10..5000`), `api.log_days` (số nguyên `7..3650`).
  2. Ghi từng khóa có mặt trong body vào bảng `settings` (`key`, `value`, `updated_by`…).
  3. Ghi nhật ký kiểm tra `audit.log(..., 'settings.update', 'settings', null, ..., changed)`.
  4. Trả `{ ok: true }`.
- **Bảng / cột cần:** `settings` (đã có — 246 chỗ đọc/ghi), `roles(code)` (để lọc `security.require_2fa_roles`), và bảng nhật ký `audit_logs` (cùng đường `audit` Rust đang dùng).
- **Vướng / lưu ý khi chuyển:**
  - Nếu **chưa** tắt Node hoàn toàn, phải chú ý Node có bộ nhớ đệm `settings` hay không (tránh lệch giữa Rust ghi & Node đọc).
  - Bắt buộc giữ nguyên whitelist 23 khóa (để không cho `PUT /settings` ghi đè `mail.pass` hay `org.logo_path`!).
- **Công sức:** **Nhỏ** (không đụng tệp, không đụng SMTP, không migration).

### 1.2 `PUT /api/admin/mail` — **Ưu tiên #2**

- **Nguồn Node:** `server/modules/admin/index.js:582–608` + `server/core/mail.js:20–64` (`need('admin.settings.manage')`).
- **Node đang làm gì:**
  1. Kiểm tra schema: `host` (`^[A-Za-z0-9.:-]+$`, ≤ 200), `port` (`1..65535`), `secure` (`tls | starttls | none`), `user` (≤ 200), `pass` (≤ 500, không `trim`), `clear_pass` (`bool`), `from_addr` (≤ 200, khớp regex email), `from_name` (≤ 120), `app_url` (≤ 300, phải bắt đầu `http://` hoặc `https://`, cắt dấu `/` cuối).
  2. Quy tắc bắt buộc: nếu `host` có giá trị thì phải có `from_addr` hoặc `user` là địa chỉ email hợp lệ.
  3. Tự suy `app_url = "${protocol}://${host}"` nếu `host` có, `cur.app_url` rỗng và client không gửi `app_url`.
  4. Lưu vào 8 khóa `settings`: `mail.host`, `mail.port`, `mail.secure`, `mail.user`, `mail.pass`, `mail.from_addr`, `mail.from_name`, `mail.app_url`. Quy tắc mật khẩu: rỗng/vắng mặt = giữ nguyên; `clear_pass = true` = xóa; **không bao giờ** trả `pass` ra JSON (chỉ `pass_set: bool`) và **không ghi `pass` vào `audit_logs`** (chỉ ghi `pass_changed: true`).
  5. Trả `{ ...getConfig(), configured, stats }` (khớp hệt `GET /api/admin/mail` đã ở Rust).
- **Bảng / cột cần:** `settings`, `email_queue` (đọc `stats`), `audit_logs`. Không cần migration mới.
- **Vướng / lưu ý:** cần thống nhất **giá trị `transport` (`file` vs `smtp`)** qua biến môi trường `MAIL_TRANSPORT=file` để khớp bộ kiểm tự động. Lưu ý: chuyển `PUT /api/admin/mail` giúp ghi cấu hình bằng Rust thuần, nhưng muốn gửi thật không cần Node thì phải chuyển kèm bộ xử lý nền `core.mail_queue` (bảng `email_queue`).
- **Công sức:** **Nhỏ** (riêng route `PUT /api/admin/mail`).

### 1.3 `POST /api/admin/logo` + `DELETE /api/admin/logo` + `GET /api/meta/logo` — **Ưu tiên #3**

- **Nguồn Node:** `server/modules/admin/index.js:555–575`, `server/core/routes.js:75–79`, `server/core/files.js:160–194` (`need('admin.settings.manage')` cho `POST`/`DELETE`; **`GET /api/meta/logo` công khai** vì trang đăng nhập hiển thị trước khi đăng nhập).
- **Node đang làm gì:**
  1. `POST`: nhận `multipart/form-data` trường `file`, tối đa **1 MB** (`1024 * 1024` bytes, 1 tệp); **kiểm chữ ký byte ảnh (sniff)** chỉ cho JPG / PNG / WebP; lưu vào `uploads/branding/logo-<timestamp>-<random>.<ext>`; cập nhật 2 khóa `settings`: `org.logo_path`, `org.logo_updated_at`; **xóa tệp logo cũ** sau khi ghi thành công; ghi `audit.log` (`settings.logo`); trả `{ logoUrl: "/api/meta/logo?v=..." }`.
  2. `DELETE`: đặt `org.logo_path = null`, cập nhật `org.logo_updated_at`, xóa tệp cũ, ghi `audit.log` (`settings.logo_reset`), trả `{ logoUrl: null }`.
  3. `GET /api/meta/logo`: đọc `org.logo_path`, trả ảnh kèm header `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: public, max-age=86400`; rỗng/mất tệp → `404`.
- **Bảng / cột cần:** `settings` (`org.logo_path`, `org.logo_updated_at`), thư mục `uploads/branding/` (đã có `config.uploadDir`), `audit_logs`.
- **Vướng / lưu ý:**
  - Với **A5 đã merge (`4d3d53a`, Cách A — mỗi cơ quan một tiến trình riêng)**, bộ định tuyến `dinh-tuyen` đã tự tách `<thư-mục>/uploads` theo từng cơ quan; tuy vậy handler Rust vẫn nên đọc `UPLOAD_DIR` từ cấu hình tiến trình để giữ an toàn tuyệt đối.
  - Phải giữ nguyên header `nosniff` + `CSP sandbox` và kiểm byte ảnh thật (không tin đuôi tệp hay `Content-Type` từ trình duyệt).
- **Công sức:** **Nhỏ–Vừa** (cần xử lý `multipart` + sniff magic bytes JPG/PNG/WebP + serve ảnh tĩnh có header an toàn).

### 1.4 `POST /api/admin/mail/test` — **Ưu tiên #4 (làm sau khi có mailer Rust)**

- **Nguồn Node:** `server/modules/admin/index.js:609–626` + `server/core/mail.js:67–95`.
- **Node đang làm gì:**
  1. Lấy địa chỉ nhận từ `body.to` hoặc mặc định `req.user.email`, kiểm regex email.
  2. Giới hạn tốc độ: **10 lần / 15 phút / user** (`auth.limiter.hit('mail-test:user:<id>', ...)`). Quá ngưỡng trả `429`.
  3. Dựng mẫu thư HTML/text (`mail.layout`), tiêu đề `[<org.short_name>] Thư thử cấu hình email`.
  4. Gửi đồng bộ ngay qua `nodemailer` (TLS 465 / STARTTLS 587 / `none`, timeout 15s/10s/30s) hoặc ghi tệp `.eml` vào `<DATA_DIR>/mail-out/` nếu `MAIL_TRANSPORT=file`.
  5. Ghi `audit.log` (`settings.mail_test`), trả `{ ok: true, transport }`; nếu lỗi ném `400` cắt ngắn thông điệp 300 ký tự.
- **Bảng / cột cần:** `settings` (đọc cấu hình `mail.*`, `org.short_name`), `audit_logs`. Không cần bảng mới.
- **Vướng:** đòi hỏi tích hợp crate SMTP Rust (ví dụ `lettre` hỗ trợ TLS/STARTTLS/plain + chế độ ghi tệp `.eml` kiểm thử) + bộ đếm rate-limit trong bộ nhớ cho user.
- **Công sức:** **Vừa**.

### 1.5 `/api/directory/departments` và `/api/directory/positions` (`.fallback(proxy_handler)`) — **Phát hiện quan trọng!**

- **Nguồn Node:** `server/core/routes.js:348–361` (chỉ có **`GET`**!) và `server/modules/admin/index.js:375–425` (**toàn bộ `POST`/`PUT`/`DELETE` nằm ở `/api/admin/departments` và `/api/admin/positions`**, không nằm ở `/api/directory/*`!).
- **Ý nghĩa:** `.fallback(proxy_handler)` trên `/api/directory/departments` và `/api/directory/positions` trong Rust (`core_directory.rs:30–31`) **không phải** đang gánh đường ghi thật nào từ phía Node — vì Node cũng **không định nghĩa** đường ghi dưới `/api/directory/*`.
- **Chi tiết đường ghi thật (để đối chiếu khi kiểm `/api/admin/departments|positions`):**
  - `departments` (`POST/PUT/DELETE /api/admin/departments`): bảng `departments(name, code, parent_id, kind: board|department|team, head_user_id, deputy_user_id, leader_user_id, description, phone, sort_order, created_at, updated_at, deleted_at)`. Ràng buộc: `PUT` chặn vòng lặp `parent_id` bằng `withDescendants([id])`; `DELETE` chặn khi còn nhân sự `active` hoặc còn đơn vị con (`deleted_at IS NULL`).
  - `positions` (`POST/PUT/DELETE /api/admin/positions`): bảng `positions(name, code, level 1..9, job_group: leader|professional|support, description, sort_order, created_at, deleted_at)`. Ràng buộc: `DELETE` chặn khi còn user dùng `position_id` (`deleted_at IS NULL`).
- **Hành động đề xuất:** kiểm lại bộ định tuyến Rust của `/api/admin/departments` và `/api/admin/positions` (chưa nằm trong bảng §4 `DUONG-DI-CO-QUAN-MOI.md`), rồi **gỡ `.fallback(proxy_handler)`** ở `/api/directory/*` (trả `405 Method Not Allowed`).

---

## 2. Thứ tự chuyển đề xuất

| Thứ tự | Tuyến | Lý do xếp vị trí | Công sức |
|---:|---|---|---|
| **1** | `PUT /api/admin/settings` | Mở khóa bước 7 (nhận diện cơ quan, `org.*`, giờ làm việc, sao lưu), rủi ro thấp nhất, 0 phụ thuộc ngoài | **Nhỏ** |
| **2** | `PUT /api/admin/mail` | Mở khóa bước 5 (lưu SMTP vào `settings` bằng Rust), chia sẻ chung hạ tầng `settings` + `audit` với #1 | **Nhỏ** |
| **3** | `POST/DELETE /api/admin/logo` + `GET /api/meta/logo` | Đóng nốt phần nhận diện thương hiệu bước 7 (với A5 Cách A mỗi cơ quan đã tách `<thư-mục>/uploads`) | **Nhỏ–Vừa** |
| **4** | *(Rà soát & gỡ)* `.fallback(proxy_handler)` trên `/api/directory/*` + kiểm `/api/admin/departments|positions` | Cắt proxy thừa mà không phải viết lại handler; xác nhận đường ghi bước 8 đã native hoàn toàn | **Nhỏ** |
| **5** | `POST /api/admin/mail/test` *(kèm quyết định worker `email_queue`)* | Chỉ nên làm cùng lúc với việc chuyển bộ gửi thư nền (`core.mail_queue`) sang Rust để tránh 2 động cơ SMTP | **Vừa** |

---

## 3. Các tuyến **KHÔNG nên** chuyển ngay (và vì sao)

*(Bổ sung rõ dạng bảng ở Đợt dài 5 — Việc 6 theo đúng yêu cầu đề bài.)*

| Tuyến | Quyết định | Lý do cụ thể |
|---|---|---|
| **`POST/PUT/DELETE /api/directory/departments`** | **KHÔNG chuyển** (chỉ gỡ `.fallback(proxy_handler)`) | Node **không có** handler ghi ở đường dẫn này (`server/core/routes.js:348–358` chỉ khai `GET`). Ghi thật nằm ở `/api/admin/departments`. |
| **`POST/PUT/DELETE /api/directory/positions`** | **KHÔNG chuyển** (chỉ gỡ `.fallback(proxy_handler)`) | Node **không có** handler ghi ở đường dẫn này (`server/core/routes.js:359–361` chỉ khai `GET`). Ghi thật nằm ở `/api/admin/positions`. |
| **`POST /api/admin/mail/test`** | **Chưa nên chuyển lẻ** | Đang dùng `nodemailer` (TLS/STARTTLS/plain + `MAIL_TRANSPORT=file` xuất `.eml`) và `auth.limiter` (10/15 phút/user). Chuyển lẻ trước khi chuyển bộ gửi nền `core.mail_queue` buộc duy trì **hai động cơ SMTP song song**, rất dễ lệch cấu hình. |
| **Gộp chung `mail.pass` / `security.require_2fa_roles` vào `PUT /settings` không lọc** | **KHÔNG làm** | Phải giữ chặt whitelist 23 khóa `SETTING_KEYS` tách rời 8 khóa `mail.*`; `mail.pass` tuyệt đối không trả JSON và không ghi vào `audit_logs`. |
| **Các tuyến đăng nhập/phiên/2FA/phân quyền (`auth*`, `rbac*`)** | **Ngoài phạm vi kế hoạch này** | Không nằm trong nhóm đường ghi cấu hình Bước 5/7/8 và cần giữ ranh giới bảo mật riêng biệt. |

---

## 4. Giới hạn của kế hoạch này

- Đã đọc **chỉ-đọc** `server/modules/admin/index.js`, `server/core/routes.js`, `server/core/mail.js`, `server/core/files.js`; **không đọc** `auth.js`, `rbac.js`, `security.js`, `apitokens.js`, `crates/` (trừ các số liệu đã có ở `DUONG-DI-CO-QUAN-MOI.md` §4).
- Trạng thái hiện tại của `/api/admin/departments` và `/api/admin/positions` phía Rust **cần lane Backend kiểm nhanh** vì bảng §4 `DUONG-DI-CO-QUAN-MOI.md` chưa liệt kê hai đường dẫn này.
