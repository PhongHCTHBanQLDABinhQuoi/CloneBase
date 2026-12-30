# Bộ test hợp đồng API (tests/contract)

## Mục đích

Đây là **lưới an toàn khi chuyển phân hệ từ Node sang Rust** (platform-rust, kiểu strangler-fig): theo
`platform-rust/docs/00-PHASE1-NEN-TANG.md` §7, trước khi chuyển một phân hệ phải có bộ test hợp đồng chạy
đối chiếu API. Các bộ test ở đây là test **hộp đen qua HTTP** (gọi `BASE/api/...` với cookie phiên và header
`X-Requested-With: qtdh` cho lệnh ghi), được gom từ các script kiểm thử viết trong đợt 3 rồi chuẩn hóa:

- địa chỉ máy chủ lấy từ biến `BASE`;
- **không có mật khẩu dạng chữ** trong tệp: mật khẩu lấy từ `QTDH_ADMIN_PW`, `QTDH_DEFAULT_PW`, `QTDH_TEST_PW`;
- **không có tên đăng nhập, họ tên nhân sự thật**: người thử được chọn động qua `/api/admin/users` +
  `/api/directory/departments` theo vai trò/phòng/chức trách (`lib/env.cjs` → `personas()`), hoặc là tài khoản
  kiểm thử do test tự tạo qua API (tên giả, dữ liệu cá nhân giả: số điện thoại `0900000…`, email `@example.test`,
  CCCD `0790000000…`).

Chạy cùng một bộ test vào bản Node (chuẩn) và vào cổng Rust: phân hệ nào đã chuyển mà bộ test vẫn đạt thì hành vi
API được giữ nguyên.

## Cấu trúc

```
tests/contract/
  run.mjs              runner (Node 24, không cần thư viện ngoài)
  lib/env.cjs          môi trường chung: BASE, mật khẩu, DB_PATH, personas(), report(), knownIssue()
  <phân hệ>/suite.json danh sách bước (tệp test) theo thứ tự chạy
  <phân hệ>/*.js|mjs   các tệp test (mỗi nhóm giữ client riêng của mình)
```

`suite.json`: `{ "title", "modules": [mã module…], "steps": [{ "file", "args"?, "db"?, "local"?, "timeout"? }] }`

- `"db": true` — bước đọc/ghi trực tiếp SQLite (`node:sqlite`), chỉ chạy khi biết `DB_PATH`.
- `"local": true` — bước nạp mã `server/` của bản Node trong tiến trình (kiểm sự kiện nội bộ, hook bàn giao,
  hàm thuần…); chỉ có nghĩa với bản Node nên **bị bỏ qua ở chế độ `--base`**.

Mỗi tệp test in dòng cuối `@@CONTRACT {"pass":N,"fail":M,"known":[…]}` để runner tổng hợp và thoát mã ≠ 0 khi có lỗi.

## Cách chạy

### Với bản Node (mặc định — tự khởi động máy chủ)

```
node tests/contract/run.mjs                 # tất cả phân hệ
node tests/contract/run.mjs tasks           # một phân hệ (tên thư mục hoặc mã module, vd. news, esign, kpi)
node tests/contract/run.mjs tasks news -j 3 # vài phân hệ, chạy song song 3 máy chủ
node tests/contract/run.mjs --list          # liệt kê phân hệ
```

Với mỗi phân hệ, runner:

1. tạo thư mục dữ liệu tạm **trống** (`%TEMP%/qtdh-contract-<phân hệ>-…`) và chọn một cổng trống trong
   khoảng 8300–8399 (`--port-from/--port-to` để đổi; không dùng 8080);
2. sinh ngẫu nhiên 3 mật khẩu rồi khởi động `node server/index.js` với
   `PORT, HOST=127.0.0.1, DATA_DIR, DISABLE_JOBS=true, MAIL_TRANSPORT=file, STRICT_MODULES=1, SEED_DEMO=true,
   ADMIN_PASSWORD, DEFAULT_PASSWORD`;
3. chờ `GET /api/meta` trả 200, chạy lần lượt các bước với `BASE, QTDH_ADMIN_PW, QTDH_DEFAULT_PW, QTDH_TEST_PW,
   DATA_DIR, DB_PATH=<DATA_DIR>/app.db`;
4. tắt máy chủ, xóa dữ liệu tạm (`--keep` để giữ lại), in bảng tổng hợp đạt/lỗi theo phân hệ.

Nhật ký từng phân hệ (đầu ra test, nhật ký máy chủ, ánh xạ người thử) nằm ở `%TEMP%/qtdh-contract-logs/<thời điểm>/`.
`--verbose` in toàn bộ đầu ra test ra màn hình. Cột ghi chú của bảng tổng hợp liệt kê các endpoint mà máy chủ Node ghi
lỗi 500 trong lúc chạy (để soi, không tính là lỗi hợp đồng).

**Máy chủ dữ liệu trống tạo tài khoản thế nào** (server/modules/admin/seed.js, server/config.js):

- Tài khoản `admin`: mật khẩu lấy từ biến `ADMIN_PASSWORD` (hoặc `adminPassword` trong config.json); nếu không đặt,
  admin được tạo chưa có mật khẩu dùng được (đặt bằng `node server/lien-ket-admin.js <địa chỉ>`, không ghi tệp nào).
- Nhân sự: nếu không có `<DATA_DIR>/import/nhan-su-tu-base.csv`, seed tạo **bộ nhân sự tối thiểu** (Ban Giám đốc,
  phòng HCTH, phụ trách kế toán…) với mật khẩu `DEFAULT_PASSWORD` (mặc định trong config.js).
- **Mọi tài khoản, kể cả admin, đều bị bắt đổi mật khẩu ở lần đăng nhập đầu** (`must_change_password = 1`;
  API khác trả 403 `MUST_CHANGE_PASSWORD`). Các client test tự gọi `/api/auth/change-password` sang `QTDH_TEST_PW`
  và lần đăng nhập sau thử lần lượt mật khẩu ban đầu rồi `QTDH_TEST_PW`.
- Đăng nhập sai 5 lần liên tiếp khóa tài khoản 15 phút; client chỉ thử sai tối đa một lần rồi đăng nhập đúng
  (bộ đếm được đặt lại khi đăng nhập thành công).

### Với máy chủ có sẵn (vd. cổng Rust)

```
set QTDH_ADMIN_PW=...      (PowerShell: $env:QTDH_ADMIN_PW='...')
set QTDH_DEFAULT_PW=...
set QTDH_TEST_PW=...
node tests/contract/run.mjs --base http://127.0.0.1:9000 tasks news
node tests/contract/run.mjs --base http://127.0.0.1:9000 --db D:\du-lieu-thu\app.db payroll   # kèm bước SQLite
```

- `QTDH_ADMIN_PW`, `QTDH_DEFAULT_PW` phải khớp `ADMIN_PASSWORD`, `DEFAULT_PASSWORD` đã dùng khi khởi động máy chủ
  Node phía sau cổng Rust trên thư mục dữ liệu trống; `QTDH_TEST_PW` là mật khẩu mới tùy chọn (≥ 8 ký tự, có chữ và số).
- Bước `"db": true` chỉ chạy khi có `--db <app.db>` (hoặc biến `DB_PATH`); bước `"local": true` luôn bị bỏ qua.
- Đặt `CONTRACT_STRICT=1` để các "lỗi đã biết" của bản Node (nếu có, xem `knownIssue()`) tính là lỗi.

### Yêu cầu dữ liệu sạch

Các bộ test **ghi dữ liệu** (tạo người dùng, đổi mật khẩu, lập kỳ lương, tạo văn bản…) và giả định trạng thái ban đầu
là **dữ liệu seed của thư mục dữ liệu trống**:

- bộ nhân sự tối thiểu (không có tệp `import/nhan-su-tu-base.csv`): cần đủ Giám đốc (phụ trách BGD), phụ trách
  phòng HCTH, phụ trách KHTC, văn thư, ít nhất 2 nhân sự vai trò hr, 5 nhân viên HCTH, 2 bảo vệ;
- dữ liệu mẫu của module (`SEED_DEMO=true`: bài tin cũ, hội thoại, cuộc họp mẫu, tài nguyên đặt lịch id 1–4…);
- mỗi phân hệ nên chạy trên **một thư mục dữ liệu mới**. Ở chế độ `--base` các phân hệ dùng chung một máy chủ:
  hãy khởi động lại trên dữ liệu trống trước mỗi lần chạy, và nếu chạy nhiều phân hệ một lần mà gặp xung đột dữ liệu
  (vd. hai phân hệ cùng tạo tài khoản `kt.thu`, cùng lập kỳ lương một tháng) thì chạy từng phân hệ trên dữ liệu mới.
- **Không bao giờ chạy vào máy chủ dùng thử (cổng 8080, data-demo) hay dữ liệu thật** — test đổi mật khẩu tài khoản
  và tạo/xóa dữ liệu.

## Danh sách phân hệ

Số phép kiểm là kết quả lần chạy kiểm chứng (Node 24, chế độ tự khởi động máy chủ, tất cả phân hệ).

| Thư mục | Module | Tệp (thứ tự chạy) | Số phép kiểm | Phụ thuộc SQLite / chỉ bản Node |
|---|---|---|---:|---|
| core | core, admin, dashboard, platform | `api-test.mjs` (158), `inproc-test.js` (19) | 177 | `inproc-test.js`: chỉ Node |
| citizen | citizen | `api-test.mjs` (206) | 206 | một khối tùy chọn cần SQLite (xem dưới) |
| docs-esign | docs, esign | `test-events.mjs setup` (1), `test-docs.mjs` (182), `test-esign.mjs` (74), `test-events.mjs check` (6) | 263 | `test-events.mjs setup`: SQLite; `test-events.mjs check`: SQLite; test-docs, test-esign có một khối tùy chọn cần SQLite |
| hrm | hrm, onboarding | `test-api.mjs` (275), `inproc.mjs` (19) | 294 | `inproc.mjs`: SQLite, chỉ Node |
| ipm-gpmb | ipm, gpmb | `test-api.mjs` (227) | 227 | không |
| kpi-goals | kpi, goals | `smoke.mjs` (9), `kpi-goals-api.mjs` (136) | 145 | `kpi-goals-api.mjs`: SQLite |
| meetings-booking | meetings, booking | `smoke.mjs` (8), `meetings-booking-api.mjs` (126), `handover.cjs` (9) | 143 | `handover.cjs`: SQLite, chỉ Node |
| news-drive-chat | news, drive, chat | `compat.js` (9), `api-test.js` (222) | 231 | không |
| payroll | payroll | `unit.js` (141), `smoke.js` (6), `api.js` (144), `sources-unit.js` (13) | 304 | `unit.js`: chỉ Node; `api.js`: SQLite; `sources-unit.js`: SQLite, chỉ Node |
| recruit-training | recruit, training | `api-test.mjs` (249) | 249 | không |
| requests-workflow | requests, workflow | `api-test.mjs` (150), `inproc-test.js` (30) | 180 | `inproc-test.js`: SQLite, chỉ Node |
| tables-automation | tables, automation | `test-tables.js` (181), `test-automation.js` (66) | 247 | một khối tùy chọn cần SQLite (xem dưới) |
| tasks | tasks | `api-test.js` (217), `inproc-test.js` (16) | 233 | `inproc-test.js`: SQLite, chỉ Node |
| timeoff-attendance | timeoff, attendance | `test-api.mjs` (171) | 171 | không |

**Tổng: 3070 phép kiểm.**

Ghi chú phụ thuộc SQLite (cần `DB_PATH`):

- `payroll/api.js` ghi thẳng hồ sơ lương (hệ số, người phụ thuộc) vào CSDL để chuẩn bị dữ liệu;
  `payroll/sources-unit.js` chạy trên bản sao CSDL (VACUUM INTO) trong thư mục tạm.
- `kpi-goals/kpi-goals-api.mjs` ghi thẳng phiếu đánh giá tháng đã duyệt (01–06/2026) và một vi phạm kỷ luật.
- `docs-esign/test-events.mjs` (setup/check) đọc bảng `webhook_deliveries`. Ngoài ra `test-docs.mjs` (tải tệp qua liên
  kết gửi email: đọc `email_queue`) và `test-esign.mjs` (lùi hạn lượt ký để thử quá hạn SLA) có **một khối** chỉ chạy
  khi có `DB_PATH`; không có thì khối đó được thay bằng phép kiểm qua API.
- `citizen/api-test.mjs`: phần cuối quét CSDL (audit_logs, notifications, tasks, wf_jobs, mail_queue) để chắc không lộ
  dữ liệu công dân — chỉ chạy khi có `DB_PATH`.
- `tables-automation/test-tables.js`: phép thử giới hạn 40.000 dòng chèn thẳng dữ liệu vào SQLite — chỉ chạy khi có `DB_PATH`.
- Các bước `"local": true` (`core/inproc-test.js`, `tasks/inproc-test.js`, `requests-workflow/inproc-test.js`,
  `hrm/inproc.mjs`, `meetings-booking/handover.cjs`, `payroll/unit.js`, `payroll/sources-unit.js`) nạp mã `server/`
  của bản Node trong tiến trình, trên **bản sao** CSDL hoặc thư mục dữ liệu tạm riêng, không đụng máy chủ đang chạy.
  Chúng kiểm phần nội bộ (sự kiện, hook bàn giao, tác vụ nền, hàm công thức) nên không áp dụng cho cổng Rust.

## Các script đã bỏ và lý do

| Nguồn (đợt 3) | Lý do |
|---|---|
| `core/smoke-copy.js` | Bản sao `scripts/smoke-test.js` (đã có trong dự án, tự khởi động máy chủ riêng). |
| `requests-workflow/demo-test.mjs`, `tasks/demo-test.js`, `kpi-meetings/tests/t-demo.mjs`, `demo-login.mjs`, `payroll/tests/demo-check.js` | Chỉ chạy trên bản sao dữ liệu dùng thử (data-demo), phụ thuộc dữ liệu và tài khoản thật. |
| `recruit-training/phase2.mjs` (+ `backdate.cjs`) | Giữa bước chuẩn bị và kiểm phải dừng máy chủ, lùi thời gian trong CSDL rồi khởi động lại; runner không hỗ trợ khởi động lại giữa phân hệ. Phần bị thiếu: tự nộp bài khi hết giờ, ẩn danh hồ sơ khi hết hạn lưu, quyết định đồng điểm, hook bàn giao tuyển dụng. |
| `recruit-training/recruit.mjs`, `training.mjs` | Bản sao mã giao diện (public/js/modules), không phải test. |
| `news-drive-chat/tools/smoke.js`, `san-test.js`, `docx-test.js`, `pdftest.mjs` | Chỉ in kết quả, không có phép kiểm (pdftest còn cần phông chữ Windows). |
| `hrm/test-api.mjs` — phép kiểm "Máy chủ không ghi lỗi 500" | Đọc nhật ký máy chủ do chính test khởi động; nay runner sở hữu máy chủ và liệt kê lỗi 500 ở cột ghi chú. |
| `*/ui-*.mjs`, `ui-check.mjs`, `*-check.mjs`, `chk*`, `dbg*`, `probe`, `peek*`, `quick*`, `patch-*`, `splice-*`, `fix*`, `fe-block*`, `*-part*`, `apply-*`, `*.py`, `*.sh` | Test giao diện bằng Chrome, script gỡ lỗi, script vá mã — ngoài phạm vi test hợp đồng API. |

Các test chạy trong tiến trình (`inproc-test.js` của core, tasks, requests-workflow; `t-handover.cjs` của kpi-meetings)
đều **được giữ** vì đã sửa để chạy độc lập trên bản sao `DB_PATH` (hoặc thư mục dữ liệu tạm riêng).

## Viết thêm test

```js
// ESM
import E from '../lib/env.cjs';
const U = await E.personas();            // { director, mgr, mgrKt, clerk, hr, hr2…, staff…staff5, guard…, depts: { HCTH: id, … } }
// đăng nhập: U.staff.username + E.env.DEFAULT_PW (lần đầu đổi sang E.env.TEST_PW)
// …
process.exit(E.report(pass, fail));
```

- Không ghi mật khẩu, tên đăng nhập/họ tên nhân sự thật, số CCCD/điện thoại/email thật vào tệp test.
- Đường dẫn mã nguồn: `E.repoPath('server/lib/xlsx.js')`, thư viện trong node_modules: `E.repoRequire('pdf-lib')`.
- Lỗi thật của bản Node chưa sửa: `E.knownIssue(điều_kiện_đúng, 'mô tả')` — ghi nhận, không tính lỗi (trừ khi `CONTRACT_STRICT=1`).
