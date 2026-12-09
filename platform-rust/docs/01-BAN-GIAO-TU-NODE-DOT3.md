# Bàn giao từ bản Node (đợt 3) sang bản Rust — 09/12/2026

> **Quyết định (HCTH, 09/12/2026):** dồn sức sang bản Rust. Bản Node (`server/`, `public/`)
> **dừng thêm chức năng**, chỉ sửa lỗi để chạy song song cho đến khi Rust thay thế hết.
> Tài liệu này ghi những gì bản Rust cần biết từ đợt 3 của bản Node, và hai lỗi cấu trúc phát
> hiện khi rà cổng Rust ở commit `9a96e4d`.

## 1. Bản Node đã có thêm gì sau khi tài liệu 00 được viết

Tài liệu `00-PHASE1-NEN-TANG.md` dựng theo bản đánh giá **trước** đợt 3. Đợt 3 (commit `d4cfadf`,
08/12/2026) thêm **7 phân hệ mới** (Tuyển dụng `recruit`, Đào tạo – Bồi dưỡng `training`, Dự án
đầu tư `ipm`, Bồi thường – GPMB `gpmb`, Tiếp công dân – Đơn thư `citizen`, Bảng dữ liệu `tables`,
Liên kết tự động `automation`) và bổ sung chức năng cho hầu hết phân hệ cũ — tổng **29 phân hệ**.
Danh sách chức năng theo từng nhóm: `docs/08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md` §3. Quy ước, hợp
đồng giữa các phân hệ (sự kiện, dịch vụ, khóa tệp, tuyến công khai): `docs/03-QUY-UOC-PHAT-TRIEN.md` §2.4.

Những điểm của lõi Node đợt 3 mà lõi Rust phải có tương đương:

| Điểm | Bản Node | Ghi chú cho Rust |
|---|---|---|
| Tuyến công khai | module xuất `publicRoutes` → `/api/public/<id>`, không cần đăng nhập, POST vẫn cần `X-Requested-With: qtdh`, có giới hạn tần suất | dùng cho biểu mẫu công khai (`tables`), tra cứu đơn (`citizen`) |
| Khóa tệp | entity def có `isFileLocked(f)`; tệp đang trình ký **không ai xóa được, kể cả quản trị** (`server/core/files.js`) | đưa vào trait entity-registry |
| Xuất Excel | `sendCsv` trả `.xlsx` thật khi `?format=xlsx` (`server/lib/xlsx.js`) | mọi nút "Xuất" trên giao diện gọi kiểu này |
| Mẫu Word | `server/lib/docx-template.js`: `{{bien}}`, lặp dòng bảng `{{#ds}}…{{/ds}}`, gộp biến bị Word tách run | dùng ở hrm, requests, docs, timeoff, citizen |
| Sự kiện | `ctx.events.emit` **sau commit**, payload tối thiểu; `automation` nghe mọi sự kiện | danh sách sự kiện chuẩn: `ctx.events.STANDARD` |
| Dữ liệu nhạy cảm | quản trị hệ thống **không** tự xem CCCD, tài khoản ngân hàng, giấy tờ nhân sự, lương, số tiền dự án, thông tin công dân | giữ nguyên hoặc chặt hơn |

## 2. Bộ kiểm thử đối chiếu API — `tests/contract/`

Các phép kiểm API hộp đen do 13 nhóm đợt 3 viết (gồm cả trường hợp bị từ chối quyền, dữ liệu
sai) được gom vào `tests/contract/` — **14 bộ, 3.070 phép kiểm, đạt 100 % với bản Node** (chạy
ngày 09/12/2026, mỗi bộ một máy chủ Node mới trên dữ liệu trống). Mục đích là làm đúng yêu cầu §7
của tài liệu 00: chạy với Node làm tham chiếu, rồi chạy lại **qua cổng Rust** — phân hệ nào chưa
đạt 100 % qua cổng thì chưa được coi là chuyển xong.

```
node tests/contract/run.mjs                      # Node, mọi phân hệ
node tests/contract/run.mjs --base http://127.0.0.1:9000 tasks news   # qua cổng Rust
```

Chi tiết (biến môi trường mật khẩu, bước nào cần đọc SQLite, bước nào chỉ chạy với Node,
`CONTRACT_STRICT=1`): `tests/contract/README.md`.

## 3. Hai lỗi cấu trúc ở cổng Rust hiện tại (commit `9a96e4d`)

### 3.1. Chuyển một phần phân hệ làm hỏng các tuyến Node còn lại

Cổng gắn tuyến Rust theo đường dẫn tuyệt đối và để mọi tuyến khác rơi xuống `fallback` → Node.
Nhưng axum chọn tuyến theo **mẫu**, nên khi một phân hệ mới chuyển một phần:

- **Nuốt nhầm:** Rust có `/api/tasks/{id}` ⇒ `GET /api/tasks/labels`, `/api/tasks/config`,
  `POST /api/tasks/bulk`… (Node có) khớp mẫu `{id}` và vào handler Rust thay vì xuống Node.
- **405:** đường dẫn khớp tuyến Rust nhưng phương thức chưa khai báo ⇒ axum trả **405**, không
  gọi `fallback`. Ví dụ Rust chỉ có `GET /api/news/{id}` ⇒ **sửa bài (PUT) và xóa bài (DELETE)
  hỏng**; tương tự sửa/xóa dự án, sửa/xóa loại đề xuất.

Kết quả rà bằng `node platform-rust/scripts/kiem-tuyen-gateway.mjs`:

| Phân hệ | Tuyến Node | Rust xử lý | Bị nuốt nhầm | 405 | Xuống Node đúng |
|---|---:|---:|---:|---:|---:|
| news | 89 | 6 | 18 | 2 | 63 |
| tasks | 89 | 22 | 17 | 3 | 47 |
| requests | 55 | 14 | 12 | 2 | 27 |
| **Tổng** | 233 | 42 | **47** | **7** | 137 |

→ Nếu đặt cổng Rust trước giao diện hiện tại, **54 tuyến** của ba phân hệ này hỏng. Danh sách
đầy đủ ở Phụ lục A.

**Đề xuất sửa (chọn một, khuyến nghị cách 1):**
1. **Bật theo phân hệ, cả cụm:** giữ code Rust của phân hệ nhưng chỉ gắn tuyến khi phân hệ có
   trong biến cấu hình (ví dụ `PORTED_MODULES=news,tasks`); chỉ thêm tên vào danh sách khi đã
   chuyển **đủ mọi tuyến** và `tests/contract/<phân hệ>` đạt 100 % qua cổng. Trước đó toàn bộ
   `/api/<phân hệ>/*` vẫn proxy sang Node.
2. **Vá tạm:** thêm `method_not_allowed_fallback(proxy)` và cho handler có tham số `{id}` tự chuyển
   sang proxy khi tham số không phải số. Cách này vá được 405 và phần lớn nuốt nhầm nhưng dễ sót,
   và vẫn vướng lỗi 3.2.

Cổng kiểm: `kiem-tuyen-gateway.mjs` trả mã thoát 1 khi còn tuyến hỏng — nên chạy trong CI.

### 3.2. Dữ liệu tách đôi: Rust ghi PostgreSQL, Node ghi SQLite

Theo §10 đã chốt **PostgreSQL ngay từ đầu**, còn Node vẫn dùng SQLite. `platform-migrate` hiện
chỉ nhập **người dùng, vai trò, phòng ban, chức danh** (id mới do PG sinh); **chưa nhập** dữ liệu
bảng tin, công việc, đề xuất. Hệ quả khi bật cổng:

- Công việc / bài viết / đề xuất **đã có** (trong SQLite) không hiện ở danh sách do Rust trả.
- Bản ghi tạo qua Rust (PG) không thấy được ở các tuyến cùng phân hệ còn do Node xử lý (ví dụ
  `GET /api/tasks/{id}` ở Rust nhưng `POST /api/tasks/{id}/deps` ở Node).
- Các phân hệ Node khác vẫn tạo hoặc đọc thẳng bảng công việc trong SQLite — rà ngày 09/12/2026
  có **13 phân hệ**: assets, automation, chat, citizen, docs, goals, ipm, kpi, meetings,
  onboarding, recruit, requests, workflow. Ví dụ: văn bản đến → giao việc, đơn
  thư → giao việc, đề xuất → tạo việc, họp → việc sau họp, KPI đọc việc để chấm điểm.
- id người dùng ở PG khác id ở SQLite ⇒ mọi tham chiếu `user_id` giữa hai bên lệch nhau.

> **ĐÃ CHỐT (HCTH, 09/12/2026): phương án (a)** — xem §3.3.

Các hướng đã cân nhắc:
- **(a)** Giai đoạn chuyển tiếp Rust dùng **chung SQLite** với Node (phương án (a) tài liệu 00 §2
  từng khuyến nghị), cắt sang PG khi đã chuyển đủ. Đơn giản nhất, giữ đúng tinh thần strangler-fig.
- **(b)** Chuyển **theo cụm** có dữ liệu liên quan, mỗi lần chuyển: nhập dữ liệu cụm sang PG, và
  sửa các phân hệ Node còn lại để gọi **API** của cụm đó thay vì ghi thẳng bảng. Tốn công sửa Node.
- **(c)** Chuyển một lần toàn bộ khi Rust đủ 29 phân hệ (bỏ strangler-fig). Rủi ro cao nhất.

### 3.3. Phương án đã chốt: Rust dùng chung SQLite với Node trong giai đoạn chuyển tiếp

Thay cho dòng "dùng PostgreSQL ngay từ đầu" ở tài liệu 00 §10. Hệ quả cụ thể:

1. **Một CSDL duy nhất** là tệp SQLite của Node (`<DATA_DIR>/app.db`). Cổng Rust mở cùng tệp đó
   bằng `sqlx` (tính năng `sqlite`; `libsqlite3-sys` bản `bundled` biên dịch được bằng gcc
   MinGW mà `build.ps1` đã đưa vào PATH). Chế độ WAL, `busy_timeout` ≥ 5 giây, giao dịch ngắn —
   SQLite chỉ cho một bên ghi tại một thời điểm.
2. **Lược đồ (schema) do Node sở hữu** cho đến mốc cắt: bảng vẫn tạo/đổi bằng migration của Node;
   Rust đọc ghi đúng các bảng, cột, quy ước hiện có — id số nguyên của Node, thời gian dạng chuỗi
   như Node ghi, JSON lưu dạng TEXT, xóa mềm `deleted_at`. Bảng mới chỉ Rust dùng đặt tiền tố
   `rs_` để không đụng migration Node.
3. **Bỏ dữ liệu đã nhập vào PostgreSQL** (người dùng, vai trò, phòng ban có id mới). Rust dùng thẳng
   bảng `users`, `roles`, `departments`, `sessions`… của Node ⇒ không còn lệch id.
4. **Hoãn đến mốc cắt** các nâng cấp làm Node không đọc được dữ liệu chung: băm lại mật khẩu sang
   Argon2id (Node chỉ kiểm được scrypt — nếu phải quay về Node, người đã đăng nhập qua Rust sẽ
   không đăng nhập được) và mã hóa khóa TOTP khi lưu. Giữ nguyên định dạng của Node đến lúc cắt.
5. **Sự kiện chéo:** bản ghi do Rust tạo không tự kích hoạt bộ nghe sự kiện trong tiến trình Node
   (thông báo, Liên kết tự động, KPI…). Trước khi bật phân hệ đầu tiên cần một cầu nối — ví dụ Node
   mở tuyến nội bộ chỉ nhận từ 127.0.0.1 để Rust đẩy sự kiện sang `ctx.events.emit`. Đây là sửa
   nhỏ ở lõi Node, được phép trong chế độ bảo trì.
6. **Mốc cắt sang PostgreSQL:** khi đủ 29 phân hệ chạy trong Rust và `tests/contract/` đạt 100 %
   qua cổng. Lúc đó `platform-migrate` nhập toàn bộ SQLite → PG một lần, rồi mới bật Argon2id,
   mã hóa TOTP, PII mã hóa at-rest.
7. Redis, Docker, PostgreSQL **chưa cần** trong giai đoạn chuyển tiếp.

## 4. Đề xuất thứ tự làm tiếp

1. Đổi lớp CSDL của Rust sang SQLite chung (§3.3), làm cầu nối sự kiện, và sửa 3.1 theo cách 1
   trước khi chuyển thêm phân hệ.
2. Với ba phân hệ đã chuyển một phần (news, tasks, requests): bổ sung đủ tuyến theo bảng ở Phụ lục
   A, chạy `tests/contract/` qua cổng đến khi đạt hết, rồi mới bật.
3. Tiếp tục theo lộ trình §8 của tài liệu 00, mỗi phân hệ: chạy `tests/contract/<pk>` với Node →
   viết Rust → chạy lại qua cổng → `kiem-tuyen-gateway.mjs` sạch → bật.

## Phụ lục A — Tuyến hỏng khi đi qua cổng Rust (commit `9a96e4d`)

Chạy lại bất cứ lúc nào: `node platform-rust/scripts/kiem-tuyen-gateway.mjs` (thêm `--all` để
liệt kê cả tuyến đã đúng).

**news** — nuốt nhầm:
- `GET /api/news/channels` ← `/api/news/{id}`
- `GET /api/news/counts` ← `/api/news/{id}`
- `GET /api/news/kb` ← `/api/news/{id}`
- `GET /api/news/leaderboard` ← `/api/news/{id}`
- `GET /api/news/library` ← `/api/news/{id}`
- `GET /api/news/pages` ← `/api/news/{id}`
- `GET /api/news/prefs` ← `/api/news/{id}`
- `GET /api/news/report` ← `/api/news/{id}`
- `GET /api/news/roles` ← `/api/news/{id}`
- `GET /api/news/settings` ← `/api/news/{id}`
- `GET /api/news/sidebar` ← `/api/news/{id}`
- `GET /api/news/trash` ← `/api/news/{id}`
- `POST /api/news/channels` ← `/api/news/{id}`
- `POST /api/news/kb` ← `/api/news/{id}`
- `POST /api/news/library` ← `/api/news/{id}`
- `POST /api/news/read-all` ← `/api/news/{id}`
- `PUT /api/news/prefs` ← `/api/news/{id}`
- `PUT /api/news/settings` ← `/api/news/{id}`

**news** — 405:
- `DELETE /api/news/:id` (Rust /api/news/{id} chỉ có get)
- `PUT /api/news/:id` (Rust /api/news/{id} chỉ có get)

**tasks** — nuốt nhầm:
- `GET /api/tasks/config` ← `/api/tasks/{id}`
- `GET /api/tasks/deps` ← `/api/tasks/{id}`
- `GET /api/tasks/hours-report` ← `/api/tasks/{id}`
- `GET /api/tasks/labels` ← `/api/tasks/{id}`
- `GET /api/tasks/matrix` ← `/api/tasks/{id}`
- `GET /api/tasks/milestones` ← `/api/tasks/{id}`
- `GET /api/tasks/recurring` ← `/api/tasks/{id}`
- `GET /api/tasks/report` ← `/api/tasks/{id}`
- `GET /api/tasks/team` ← `/api/tasks/{id}`
- `GET /api/tasks/templates` ← `/api/tasks/{id}`
- `GET /api/tasks/views` ← `/api/tasks/{id}`
- `POST /api/tasks/bulk` ← `/api/tasks/{id}`
- `POST /api/tasks/import` ← `/api/tasks/{id}`
- `POST /api/tasks/labels` ← `/api/tasks/{id}`
- `POST /api/tasks/recurring` ← `/api/tasks/{id}`
- `POST /api/tasks/views` ← `/api/tasks/{id}`
- `PUT /api/tasks/config` ← `/api/tasks/{id}`

**tasks** — 405:
- `DELETE /api/tasks/checklist/:cid` (Rust /api/tasks/checklist/{cid} chỉ có put)
- `DELETE /api/tasks/projects/:id` (Rust /api/tasks/projects/{id} chỉ có get)
- `PUT /api/tasks/projects/:id` (Rust /api/tasks/projects/{id} chỉ có get)

**requests** — nuốt nhầm:
- `GET /api/requests/export-group` ← `/api/requests/{id}`
- `GET /api/requests/labels` ← `/api/requests/{id}`
- `GET /api/requests/link-search` ← `/api/requests/{id}`
- `GET /api/requests/meta` ← `/api/requests/{id}`
- `GET /api/requests/report` ← `/api/requests/{id}`
- `GET /api/requests/table-options` ← `/api/requests/{id}`
- `POST /api/requests/bulk-approve` ← `/api/requests/{id}`
- `POST /api/requests/flow-preview` ← `/api/requests/{id}`
- `POST /api/requests/labels` ← `/api/requests/{id}`
- `POST /api/requests/replace-approver` ← `/api/requests/{id}`
- `POST /api/requests/table-parse` ← `/api/requests/{id}`
- `POST /api/requests/types/load-base` ← `/api/requests/types/{tid}`

**requests** — 405:
- `DELETE /api/requests/types/:tid` (Rust /api/requests/types/{tid} chỉ có get)
- `PUT /api/requests/types/:tid` (Rust /api/requests/types/{tid} chỉ có get)
