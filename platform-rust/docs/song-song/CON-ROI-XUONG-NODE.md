# CÒN RƠI XUỐNG NODE — đếm thật (hoàn tất WAVE 8.4)

> **Mục tiêu WAVE 8.4:** cổng Rust phục vụ **100% đường nóng**; Node chỉ còn làm worker nền
> (SSE, hàng đợi thư, hẹn giờ, bộ nhớ đệm cấu hình). Tài liệu này **đếm cho ra con số thật**:
> tuyến nào Rust đã phục vụ, tuyến nào còn rơi xuống Node, tuyến nào cố ý giữ ở Node.
>
> **Nguồn đối chiếu:** `server/` (mọi `router.get/post/put/delete`) ↔ tuyến Rust mount trong
> `platform-rust/crates/platform-web/src/` (`main.rs` + các module). Công cụ chuẩn:
> `node platform-rust/scripts/kiem-tuyen-gateway.mjs` (so khớp theo mẫu đường dẫn + phương thức).
> Danh sách tuyến proxy xác thực thêm bằng: các khai báo `any(proxy_handler)` /
> `.put(proxy_handler)` / `.fallback(proxy_handler)` trong mã Rust.
>
> *Lập ngày 25/12/2026 (nhánh `be/not-rust`). Đây là nguồn CHUẨN cho trạng thái native/proxy;
> các bảng `doi-chieu-base-*.md` cũ hơn và lạc hậu — xem Phần E.*

---

## 0. TL;DR — con số thật

| Hạng mục | Số tuyến |
|---|---|
| Tuyến module `/api/<m>/*` cổng Rust **đã phục vụ native** | ~1.430 / ~1.445 (≈ 99%) |
| Tuyến module `kiem-tuyen-gateway.mjs` **gắn cờ** "xuống Node" | **33** |
| &nbsp;&nbsp;↳ trong đó **DƯƠNG TÍNH GIẢ** (Rust đã phục vụ, công cụ đếm nhầm) | **18** |
| &nbsp;&nbsp;↳ **rơi Node thật** ở lớp module | **15** — *tất cả CỐ Ý giữ* |
| Tuyến **lõi/nền tảng** `/api/*` (không thuộc module) còn ở Node | **41** |
| **TỔNG tuyến còn phục vụ bởi Node (thật)** | **56** |
| &nbsp;&nbsp;↳ thuộc nhóm WAVE 8.4 **cố ý chừa** (SSE/thư/hẹn giờ/cache + quyết định đã ghi) | **~25** |
| &nbsp;&nbsp;↳ nhóm **lõi nền tảng** chưa port (đường nóng thật còn lại) | **~31** |

**Kết luận:** đường nóng **cấp module** đã native ~100% — 15 tuyến còn rơi Node ở lớp module
đều là **tuyến cố ý giữ** (SSE, SMTP, hàng đợi thư, worker webhook, bộ nhớ đệm cấu hình, khôi phục
sao lưu, quyết định cấp-số WAVE 8.5). Phần đường nóng **thật sự còn ở Node** nằm ở **lõi nền tảng
dùng chung** (`/api/me/*`, `/api/notifications/*`, `/api/files`, `/api/comments`, `/api/search`,
`/api/directory/*`, `/api/home/summary`, `/api/avatars`) — đây là **hệ con xuyên suốt**, luôn bật
(không có cờ `PORTED_MODULES`), nên là hạng mục WAVE 8.4 **còn lại cần HCTH quyết** (xem Phần F).

> **TRƯỚC và SAU của đợt rà này:** số tuyến rơi-xuống-Node **thật** không đổi (TRƯỚC 56 = SAU 56) —
> vì **không tuyến hot nào ở lớp module còn sót để chuyển**: 15 tuyến đều đã có quyết định giữ Node.
> Đợt này **sửa con số ghi sai** (công cụ báo 33, thực 15 ở module), **sửa chú thích/tài liệu lạc
> hậu**, và **khoanh vùng** phần lõi nền tảng là việc còn lại. Chi tiết "đã làm / cố ý giữ" ở Phần G.

---

## 1. Phần A — Tuyến MODULE còn rơi xuống Node (15 tuyến, đều CỐ Ý)

`kiem-tuyen-gateway.mjs` gắn cờ 33 tuyến. Sau khi loại **18 dương-tính-giả** (Phần D), còn **15
tuyến rơi Node thật**. Tất cả đã có lý do giữ (đa số ghi sẵn trong mã):

| # | Tuyến | Nhóm giữ-Node | Vì sao giữ (đã ghi trong mã) |
|---|---|---|---|
| 1 | `GET /api/chat/presence` | **SSE** | Node giữ tập người đang online qua kết nối SSE (`notify.isOnline`); Rust không biết ai đang mở SSE. `chat.rs` ghi "/presence để Node trả". |
| 2 | `POST /api/meetings/{id}/guests/send` | **SMTP/hàng đợi thư** | Gửi giấy mời qua thư (`mail.isConfigured()` + đẩy hàng đợi). `meetings/ext.rs:946` "CỐ Ý ĐỂ NODE". |
| 3 | `POST /api/esign/{id}/number` | **Quyết định WAVE 8.5 GAP-E3** | Cấp số công văn CHÍNH THỨC; `docs::outgoing::do_number` lệch hành vi Node (status cho phép + idempotent) mà không sửa được trong phạm vi esign → giữ Node đúng hơn ship cấp-số sai. `esign.rs:1468` ghi đủ. |
| 4 | `PUT /api/admin/settings` | **Bộ nhớ đệm cấu hình** | Node giữ cache bảng `settings`; ghi từ Rust làm lệch cache. `admin.rs:553`. |
| 5 | `GET /api/admin/departments` *(list)* | cache cấu hình | `admin.rs:545` chỉ POST native; GET → fallback proxy (danh mục đọc qua cache Node). |
| 6 | `GET /api/admin/positions` *(list)* | cache cấu hình | `admin.rs:547` tương tự. |
| 7 | `PUT /api/admin/mail` | **SMTP** | Ghi cấu hình SMTP; tiến trình gửi (TLS) ở Node. `admin/platform.rs:33`. |
| 8 | `POST /api/admin/mail/test` | **SMTP** | Gửi thư thử — Node mail. `admin/platform.rs:34`. |
| 9 | `POST /api/admin/webhooks/process` | **Worker webhook** | Tiến trình gửi webhook (HTTP ra ngoài + hàng đợi) ở Node. `admin/platform.rs:27`. |
| 10 | `POST /api/admin/webhooks/deliveries/{id}/resend` | Worker webhook | `admin/platform.rs:28`. |
| 11 | `POST /api/admin/webhooks/{id}/test` | Worker webhook | `admin/platform.rs:31`. |
| 12 | `POST /api/admin/backups/{name}/restore` | **Bảo trì CSDL** | Khôi phục phải đóng/mở CSDL SQLite đang dùng chung — Node sở hữu. `admin/platform.rs:39`. |
| 13 | `GET/POST/DELETE /api/admin/logo` | cache cấu hình | Ghi biểu trưng vào `settings` (cache Node). Rơi qua `/api/admin/{*rest}` (`admin.rs:569`). |
| 14 | `POST /api/admin/handover*` (+ `/preview`, `GET /hooks`) | Móc nối Node | Bàn giao công việc — móc nối nằm trong từng module Node. Qua `{*rest}`. |
| 15 | `GET /api/admin/api-docs` | Sổ tuyến Node | Đọc danh sách endpoint từ router Node. Qua `{*rest}`. |

> **Phụ (cùng nhóm cache cấu hình, gắn cờ "Một phần" chứ không phải 33):**
> `PUT /api/assets/settings`, `PUT /api/esign/settings`, `PUT /api/tables/settings` — đều GHI cấu hình
> → giữ Node tránh lệch cache. `POST /api/assets/import` (nhập xlsx) và
> `POST /api/workflow/templates/{id}/print-templates` (đọc .docx tải lên) giữ Node vì **cần thư viện
> đọc xlsx/docx chưa có ở Rust** — không phải đường-nóng-người-bấm điển hình.

**Không có tuyến module đường-nóng nào còn sót để chuyển về Rust.** 15 tuyến trên đều đã có quyết định.

---

## 2. Phần B — Tuyến LÕI / NỀN TẢNG `/api/*` còn ở Node (41 tuyến)

`kiem-tuyen-gateway.mjs` **chỉ quét `server/modules/`** → bỏ sót các tuyến lõi khai ở
`server/core/routes.js` (mount thẳng `/api/*`, không theo `/api/<module>/`). Rust mới chỉ port
4 tuyến auth (`login`, `logout`, `me`, `change-password`); **41 tuyến lõi còn lại rơi proxy → Node.**

| Nhóm lõi | Tuyến (Node) | Số | Đường nóng? | Vướng khi port |
|---|---|---|---|---|
| **SSE** | `GET /api/events` | 1 | — | **CHỪA WAVE 8.4** (Node giữ kết nối SSE) |
| **Meta/cache** | `GET /api/meta`, `GET /api/meta/logo` | 2 | Có (mỗi lần tải trang) | Đọc **bộ nhớ đệm cấu hình** (CHỪA WAVE 8.4) |
| **Thông báo** | `GET /api/notifications` (+`/count`,`/modules`), `POST /{id}/read`,`/read-all`,`/read-filtered` | 6 | **Rất nóng** (poll) | ✅ **6/6 đã native** (đợt 3 w7), sau cờ `PORTED_CORE=notifications`, mặc định tắt. Đẩy/SSE vẫn ở Node. Xem `dot3/KQ-w7.md` |
| **Tệp dùng chung** | `GET /api/files`, `GET /api/files/{id}`, `POST /api/files`, `DELETE /api/files/{id}` | 4 | **Rất nóng** | **Đã port (đợt 3, w4)**, chờ bật `PORTED_CORE=files`; mặc định vẫn ở Node. Xem `dot3/KQ-w4.md` |
| **Bình luận** | `GET/POST /api/comments`, `PUT/DELETE /api/comments/{id}` | 4 | Nóng (xuyên module) | ✅ **4/4 đã native** sau cờ `PORTED_CORE=comments` (mặc định tắt); loại thực thể sổ Rust chưa có vẫn chuyển Node — xem `dot3/KQ-w3.md` |
| **Hồ sơ cá nhân** | `/api/me/*` (login-history, notify-prefs GET/PUT, privacy, security, sessions, 2FA setup/enable/disable/backup-codes, avatar POST/DELETE, sessions revoke, profile PUT) | 15 | Nóng | 2FA/phiên gắn hạ tầng auth; profile/prefs thì khả thi. **Đợt 3 (w5): cả 15 tuyến đã native ở Rust từ gói 08, không qua cờ**; 6 tuyến privacy/profile/security/login-history/notify-prefs đã đối chiếu lại với Node (`dot3/KQ-w5.md`) |
| **Danh bạ** | `GET /api/directory/users`, `/departments`, `/positions` | 3 | Nóng (bộ chọn người) | Chỉ-đọc, tự chứa — **khả thi, rủi ro thấp** |
| **Tìm kiếm** | `GET /api/search` | 1 | Nóng | **Đã native (w6)**, sau cờ `PORTED_CORE=search` — 1/1 tuyến |
| **Trang chủ** | `GET /api/home/summary` | 1 | Nóng | **Đã native (w6)**, sau cờ `PORTED_CORE=home` — 1/1 tuyến. **31/12:** Bảng điều hành cũng thôi gọi vòng sang Node — `dashboard::my_work` dùng thẳng `core_home::blocks()` khi cờ `home` bật |
| **Ảnh đại diện** | `GET /api/avatars/{id}` | 1 | Nóng (ảnh) | Chỉ-đọc, khả thi |
| **Auth phụ** | `POST /api/auth/forgot`, `/login/2fa`, `/reset` | 3 | Nóng (đăng nhập) | Gắn hạ tầng auth/2FA + gửi thư |

> **Lưu ý quan trọng:** các tuyến lõi này **luôn bật** (không có cờ `PORTED_MODULES`). Thêm một
> tuyến lõi ở Rust mà lệch Node dù một chi tiết → **gãy đường nóng trực tiếp trên hệ thống thật**,
> không có công tắc tắt. Vì vậy chúng là một **hệ con xuyên suốt** phải port + kiểm có kiểm soát
> (xem Phần F), không phải "chuyển lẻ từng tuyến".

---

## 3. Phần C — DANH SÁCH "GIỮ Ở NODE" (chốt để lần sau không ai chuyển nhầm)

Theo chủ trương WAVE 8.4 "Node làm worker nền", **cố ý giữ ở Node** các tuyến/khối sau:

1. **SSE:** `GET /api/events` — Node giữ mọi kết nối thời gian thực.
2. **Hàng đợi thư / SMTP:**
   - `POST /api/meetings/{id}/guests/send` (gửi giấy mời)
   - `POST /api/admin/mail/test`, `PUT /api/admin/mail` (cấu hình + gửi thử SMTP)
   - mọi điểm "gửi thư" khác (vd gửi kết luận họp `email_guests`, công bố tuyển dụng) đi qua cầu
     sự kiện Rust→Node rồi Node gửi.
3. **Hẹn giờ (scheduler):** nhắc hạn ký/đến hạn SLA, nhắc hợp đồng, auto-archive… chạy ở Node.
4. **Bộ nhớ đệm cấu hình (`settings`):** **GHI** cấu hình giữ ở Node để không lệch cache —
   `PUT /api/admin/settings`, `/api/admin/logo`, `PUT /api/{assets,esign,tables}/settings`,
   `GET /api/meta`, `GET /api/meta/logo`, danh mục `GET /api/admin/{departments,positions}`.
5. **Worker webhook:** `POST /api/admin/webhooks/{process, {id}/test, deliveries/{id}/resend}`.
6. **Hiện-diện (presence) thời gian thực:** `GET /api/chat/presence` (bắt nguồn từ SSE).
7. **Bảo trì CSDL:** `POST /api/admin/backups/{name}/restore` (đóng/mở CSDL dùng chung).
8. **Bàn giao + tài liệu API:** `/api/admin/handover*`, `GET /api/admin/api-docs` (móc nối/sổ Node).
9. **Cấp số công văn CHÍNH THỨC:** `POST /api/esign/{id}/number` (quyết định WAVE 8.5 GAP-E3 — giữ
   Node cho đến khi `docs` nới khớp hành vi Node, tránh ship cấp-số sai; rủi ro cao).

> Các mục 1–5 là **đúng khuôn WAVE 8.4**. Mục 6–9 là quyết định bổ sung đã ghi rõ trong mã nguồn.

---

## 4. Phần D — CÁC DƯƠNG TÍNH GIẢ của `kiem-tuyen-gateway.mjs` (18 tuyến — Rust ĐÃ phục vụ)

Công cụ đọc mã bằng biểu thức chính quy nên **đếm nhầm** 2 kiểu. Ghi lại để lần sau không gắn cờ lại:

**(a) Route Node đăng ký động bằng biến mẫu (`${...}`)** — Rust khai bằng TÊN CỤ THỂ:
- **hrm (8):** `GET/POST /people/{uid}/${key}`, `PUT/DELETE /${key}/{rid}`, `GET/POST/PUT/DELETE
  /${base}...` → Node lặp qua `SUBS = {contracts, work, salary, rewards, trainings}` và
  `crud('contract-types'|'leave-reasons')`. Rust **đã có đủ** `/api/hrm/people/{uid}/{contracts|
  work|salary|rewards|trainings}`, `/api/hrm/{contracts|work|salary|rewards|trainings}/{rid}`,
  `/api/hrm/{contract-types|leave-reasons}(/{rid})`.
- **workflow (1):** `POST /jobs/{id}/${name}` → `name ∈ {forward, back, reassign, complete, cancel,
  fail, reopen, transfer}`. Rust **đã có đủ** 8 tuyến này.

**(b) Route Node CÔNG KHAI mount ở `/api/public/<m>/*`** (không phải `/api/<m>/*`) — công cụ gán
nhầm vào `/api/<m>/`. Rust **đã khai ở đúng `/api/public/*`**:
- **chat (1):** `POST /api/public/chat/hook/{hid}/{token}` — `chat/extra.rs:992`.
- **citizen (3):** `GET /api/public/citizen(/)`, `GET /api/public/citizen/tra-cuu.js`,
  `POST /api/public/citizen/lookup` — `citizen/public.rs:238`.
- **docs (1):** `GET /api/public/docs/d/{token}`.
- **portal (1):** `GET /api/public/portal/ical/{token}`.
- **tables (2):** `GET/POST /api/public/tables/forms/{token}` — `tables_http.rs:55` (WAVE 8.4 Phase C).

**(c) Route Node dùng tham số `:kind` gộp, Rust tách thành tên cụ thể:**
- **citizen (1):** `POST /api/citizen/{kind}/{xid}/files` → Rust tách
  `POST /api/citizen/receptions/{rid}/files` + `POST /api/citizen/petitions/{id}/files`
  (`citizen/files.rs`). Đã phục vụ native.

→ **Tổng dương-tính-giả: 8 + 1 + (1+3+1+1+2) + 1 = 18.**

---

## 5. Phần E — Tài liệu/chú thích nói SAI "Proxy-Node" (đã/cần sửa)

`doi-chieu-base-*.md` viết từ các WAVE trước, nay lạc hậu vì module đã port đầy. Nguồn CHUẨN là
tài liệu này + `kiem-tuyen-gateway.mjs`. Trạng thái proxy THẬT (toàn hệ) chỉ còn ở:
`admin` (các mục ở Phần A/C), `assets/esign/tables` (ghi settings; assets import),
`workflow` (**chỉ** `POST .../print-templates`), `esign` (`/{id}/number`), `meetings` (`guests/send`),
`chat` (`presence`) — **ngoài ra là native**.

Đã sửa trong đợt này (đúng phạm vi NV-20):
- `doi-chieu-base-B-work.md` — **workflow**: bỏ các dòng "Proxy" lạc hậu (jobs PUT, lookup/bulk,
  seed-base, checklist, tasks/link-request, esign/sign-forward, archive/status) — thực tế **native**,
  chỉ còn `print-templates` proxy.
- `doi-chieu-base-C-office.md` — **meetings** (series/stats/templates đã native), **booking**
  (rules/batch/group/change-resource/pickup đã native — 100% native), **tables** (public forms đã
  native; export/import native; chỉ settings-ghi proxy).
- `doi-chieu-base-D-nentang.md` — **admin** (usage, api-token/webhook CRUD, service-account, holidays,
  roles/dept/pos sửa-xóa… đã native; chỉ còn nhóm ở Phần A/C).
- Chú thích mã: `booking.rs` (hàm `routes_rest` đã được merge thật — gỡ `#[allow(dead_code)]` + sửa
  chú thích "còn gắn proxy").

**Còn lạc hậu (ngoài phạm vi NV-20, ghi để HCTH biết — dùng tài liệu này làm chuẩn):**
`doi-chieu-base-B-work.md` (requests: load-base/print/esign/tasks… thực ra **native** — checker
55/55), `news` (thực ra 89/89 native), `doi-chieu-base-A-hr.md` (hrm/payroll/timeoff: nhiều mục
docx/xlsx đã native), `doi-chieu-base-D-nentang.md` (esign 58% — nay appearance/me, record,
record.pdf, batch-sign đã native; chỉ còn `/number` + chất lượng đóng dấu PDF),
`doi-chieu-base-E-rieng.md` (citizen: tệp đính kèm, tra-cứu công khai… đã native).

---

## 6. Phần F — Khuyến nghị cho phần đường nóng còn lại (CẦN HCTH QUYẾT)

Phần đường nóng **thật sự** còn ở Node là **lõi nền tảng** (Phần B). Đề xuất lộ trình an toàn:

1. **Port trước, rủi ro thấp, chỉ-đọc, tự chứa:** `GET /api/directory/*` (3), `GET /api/avatars/{id}`,
   `GET /api/search`, `GET /api/home/summary`. Làm theo khuôn 5 bước, có **bộ hợp đồng
   `tests/contract/core`** để kiểm khớp Node TRƯỚC khi mount (các tuyến lõi luôn bật — bắt buộc
   100% qua cổng).
2. **Kế đến:** `/api/comments/*` (dùng `EntityRegistry` sẵn có), `/api/files/*`,
   `/api/me/{profile, notify-prefs, privacy, security, login-history}`.
3. **Gắn hạ tầng (làm sau, phối hợp lane Nền):** `/api/notifications/*` (gắn SSE),
   `/api/me/{2fa*, sessions*, avatar}` (gắn auth/phiên), `/api/auth/{forgot, login/2fa, reset}`.
4. **KHÔNG port:** `/api/events` (SSE), `/api/meta*` (cache cấu hình) — thuộc nhóm CHỪA WAVE 8.4.

> **Vì sao đợt này CHƯA tự port phần lõi:** các tuyến lõi **luôn bật, không có cờ `PORTED_MODULES`**;
> phiên worktree không-giám-sát này **không gọi được cổng 8080/8081 (hệ thống thật)** và việc dựng +
> chạy + kiểm hợp đồng cổng Rust trên máy yếu (6 agent build song song) không đủ tin cậy để bảo đảm
> khớp Node từng chi tiết. Theo lệnh thường trực (dừng + ghi chú khi hành động khó đảo ngược / có thể
> gãy lõi dùng chung mà không kiểm được), **khoanh vùng và để HCTH quyết** thay vì mạo hiểm port mù.

---

## 7. Phần G — "Đã làm / Cố ý giữ" của đợt NV-20

- **ĐÃ LÀM:** đếm thật (bảng ở §0), bóc tách 18 dương-tính-giả (Phần D), chốt danh sách giữ-Node
  (Phần C), sửa chú thích mã `booking.rs`, sửa các bảng `doi-chieu-base-*.md` cho 5 module nêu trong
  nhiệm vụ (Phần E), lập tài liệu chuẩn này.
- **CỐ Ý GIỮ Ở NODE (không chuyển):** 15 tuyến module (Phần A) + nhóm cache/SMTP/SSE/webhook/scheduler
  + `/api/events` + `/api/meta*`.
- **CHƯA CHUYỂN (để HCTH quyết, kèm lộ trình Phần F):** ~31 tuyến lõi nền tảng đường-nóng
  (`/api/me/*`, `/api/notifications/*`, `/api/files`, `/api/comments`, `/api/search`,
  `/api/directory/*`, `/api/home/summary`, `/api/avatars`, auth phụ).
