# ĐỢT 3 — PORT LÕI NỀN TẢNG SANG RUST (luật chung cho cả 6 phiên)

> Đọc tệp này TRƯỚC, rồi đọc đúng một tệp nhiệm vụ của bạn (`w2`…`w7`). Không làm việc của phiên khác.

## 1. Vì sao có đợt này

Sau đợt 2, **đường nóng cấp module đã native ~100%** (`CON-THIEU.md`: 0 thiếu / 0 một phần / 29 phân hệ).
Phần còn rơi xuống Node thật sự nằm ở **lõi nền tảng dùng chung** — xem
`platform-rust/docs/song-song/CON-ROI-XUONG-NODE.md` **Phần B và Phần F**: khoảng **31 tuyến**
`/api/me/*`, `/api/notifications/*`, `/api/files`, `/api/comments`, `/api/search`, `/api/directory/*`,
`/api/home/summary`, `/api/avatars`.

Lý do trước đây chưa dám port (ghi ở Phần F): **tuyến lõi LUÔN bật cho mọi người dùng, không có cờ
`PORTED_MODULES` để tắt** → thêm một tuyến lõi ở Rust mà lệch Node dù một chi tiết là **gãy đường nóng
trực tiếp trên hệ thật, không có công tắc**.

**Cái chặn đó đã được gỡ (commit `b63f4f7`):** `Config` có thêm `ported_core` đọc từ biến môi trường
**`PORTED_CORE`** và hàm `is_core_ported(&str)`. Mỗi nhóm tuyến lõi **chỉ mount khi được liệt kê**;
mặc định RỖNG ⇒ hành vi không đổi (proxy sang Node như trước), và **tắt lại được ngay** nếu lệch.

## 2. Chia nhóm (tên nhóm dùng trong `PORTED_CORE`)

| Phiên | Nhánh | Nhóm `PORTED_CORE` | Tuyến |
|---|---|---|---|
| w2 | `core/w2` | `directory`, `avatars` | 3 tuyến danh bạ + ảnh đại diện (+ `GET /api/hrm/meta`) |
| w3 | `core/w3` | `comments` | 4 tuyến bình luận dùng chung |
| w4 | `core/w4` | `files` | 4 tuyến tệp dùng chung |
| w5 | `core/w5` | `me` | 6 tuyến hồ sơ cá nhân (KHÔNG đụng 2FA/phiên/ảnh) |
| w6 | `core/w6` | `search`, `home` | tìm kiếm toàn cục + tổng hợp trang chủ |
| w7 | `core/w7` | `notifications` | 6 tuyến thông báo (đẩy SSE vẫn ở Node) |

**KHÔNG port (chừa theo WAVE 8.4):** `GET /api/events` (SSE), `GET /api/meta`, `GET /api/meta/logo`
(bộ nhớ đệm cấu hình), `/api/me/{2fa*, sessions*, avatar}` và `/api/auth/{forgot, login/2fa, reset}`
(gắn hạ tầng auth — để đợt sau, phối hợp lane Nền).

## 3. ⛔ Lệnh thường trực (CLAUDE.md — không được vi phạm, kể cả khi chạy tự động)

1. **KHÔNG** đưa PII người dân / token / secret / mật khẩu lên Git / Google / NotebookLM.
2. Kiểm quyền **2 lớp** ở backend (per-request + per-object); **admin KHÔNG vượt quyền** thực thể đã
   đăng ký; tệp đang trình ký khóa xóa **kể cả admin**.
3. **git pull/rebase trước khi sửa; commit + push sau.** Không sao chép mã/thương hiệu; không dữ liệu giả.

Thêm cho đợt này:

4. **TUYỆT ĐỐI KHÔNG gọi cổng 8080 / 8081.** Đó là hệ thống thật đang chạy trên CSDL thật `data/app.db`.
   Phiên của bạn dựng máy chủ riêng trên cổng khác, trên **bản sao** CSDL seed của `ra-check.ps1`.
5. **KHÔNG ghi vào `data/`** (CSDL thật) dưới bất kỳ hình thức nào. Chỉ `data-demo/` hoặc thư mục seed.
6. **KHÔNG tự merge vào `main`.** Làm xong thì đẩy nhánh của bạn và báo — phiên điều phối gộp.
7. **KHÔNG sửa `platform-rust/crates/platform-core/src/config.rs`** (đã có sẵn `is_core_ported`), và
   trong `main.rs` **chỉ thêm đúng khối `if cfg.is_core_ported("<nhóm>") { … }` của bạn** — không sắp
   xếp lại, không đụng khối của nhóm khác (tránh xung đột khi gộp 6 nhánh).

## 4. Khuôn làm một nhóm tuyến lõi (bắt buộc theo thứ tự)

1. **Đọc bản Node là chuẩn.** `server/core/routes.js` (số dòng ghi trong tệp nhiệm vụ của bạn) +
   các hàm nó gọi trong `server/core/{services,files,rbac,db}.js`. Ghi lại **từng trường trả về, kiểu
   dữ liệu, thứ tự sắp xếp, phân trang, mã lỗi, thông điệp lỗi**. Đây là hợp đồng.
2. **Dịch sang Rust** trong một tệp/mô-đun riêng của nhóm (ví dụ `crates/platform-web/src/core_directory.rs`),
   trả **đúng** cấu trúc JSON đó. Không "cải tiến", không đổi tên trường, không đổi thứ tự — lệch là gãy
   giao diện đang chạy.
3. **Kiểm quyền 2 lớp.** per-request (đăng nhập + quyền phân hệ) và per-object qua `EntityRegistry`
   (Rust đã có sổ thực thể). Gặp chỗ Node khai `() => false` (vd `citizen`, `chat`) thì Rust phải
   **cũng** từ chối — kể cả quản trị `*`.
4. **Mount sau cờ:** trong `main.rs`, `if cfg.is_core_ported("<nhóm>") { app = app.merge(core_x::routes()); tracing::info!(…); }`.
   **Không** thêm tên nhóm vào `.env` của repo; cờ chỉ bật khi chạy thử và khi HCTH quyết bật thật.
5. **Qua cổng rồi mới báo xong** (mục 5 dưới đây).

## 5. GATE — không có cổng xanh thì không được báo xong

**a) Đối chiếu Node ↔ Rust bằng `rust-anything`:**

Viết tệp request của **riêng nhóm bạn** — `platform-rust/scripts/ra/inputs/<tên nhóm>.jsonl`, ví dụ
`core-directory.jsonl` (ĐỪNG sửa `account.jsonl` dùng chung: 6 phiên sửa một tệp là xung đột chắc chắn).
Mỗi dòng một request JSON, cookie viết `qtdh_sid=__TOKEN__`. Phủ: **đủ mọi tuyến của nhóm**, mỗi tuyến ít
nhất: (i) chưa đăng nhập → 401, (ii) đăng nhập thường, (iii) tham số biên (phân trang, lọc, id không tồn
tại → 404), (iv) với tuyến ghi: thiếu trường → 400, (v) người không đủ quyền → 403.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File platform-rust\scripts\ra\ra-check.ps1 <tên nhóm>
```

**Chạy bằng PowerShell, KHÔNG bằng bash** — Git-bash bóp méo đường dẫn đối số làm `rust-anything` đặt
thư mục server sai (`os error 183`).

**b) Bộ hợp đồng:** `tests/contract/core` phải **100% qua** khi chạy vào cổng Rust của bạn (có bật nhóm),
và vẫn qua khi chạy vào Node. Thiếu ca cho nhóm bạn thì **viết thêm ca** vào `tests/contract/core`
(không có mật khẩu/tên thật trong tệp — xem `tests/contract/README.md`).

**c) Dựng + kiểm thử Rust:**

```powershell
powershell -ExecutionPolicy Bypass -File .\build.ps1 test
```
(chạy trong `platform-rust`; phải 0 fail)

**Chỉ khi (a)+(b)+(c) xanh** mới ghi tên nhóm vào tài liệu như "đã sẵn sàng bật" — và vẫn **không**
bật mặc định trong mã.

## 6. Ghi chép bắt buộc khi xong

- Cập nhật `platform-rust/docs/song-song/CON-ROI-XUONG-NODE.md`: đánh dấu nhóm của bạn ở Phần B,
  ghi số tuyến đã native. **Chỉ sửa dòng của nhóm bạn.**
- Viết `platform-rust/docs/song-song/dot3/KQ-<phiên>.md`: đã port tuyến nào, lệch gì so với Node và vì sao,
  kết quả GATE (dán số liệu thật), việc cố ý chưa làm, câu hỏi cần HCTH quyết.
- Nếu phát hiện tuyến Node có **lỗi thật** (như `format=xlsx` của delegation trả JSON đội tên .xlsx):
  **ghi vào `THIEU-API.md`, đừng âm thầm "sửa cho đúng"** — đổi hành vi là quyết định của HCTH.

## 7. Dừng và ghi chú (không tự vượt) khi

- Hết việc trong gói của bạn — **dừng, báo, đừng tự tìm việc ngoài gói**;
- Gặp ranh giới bảo mật (PII/secret/auth ngoài phạm vi gói);
- Một hành động không đảo ngược / ngoài phạm vi: xóa dữ liệu thật, đổi cấu hình hệ thống, gửi thư ra
  ngoài, triển khai production ngoài `git push`. Ghi lại, để HCTH quyết — KHÔNG tự làm.
