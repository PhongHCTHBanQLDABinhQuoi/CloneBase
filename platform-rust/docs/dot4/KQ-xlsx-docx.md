# Đợt 4 — lane `xlsx/docx`: kết quả và nguyên nhân gốc

Nhánh `gate/xlsx-docx`, worktree riêng của lane, cặp cổng **8413/8414**.
Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật.

## 1. Số thật — bộ kiểm được giao

Mỗi lượt là **một lần gọi `gate-mod.ps1` riêng, CSDL tạm mới**. `-Suites requests` chạy cả hai bộ
`requests` và `requests-workflow` trong cùng một lượt (runner gom chúng), nên con số dưới đây so
được trực tiếp với bản đồ cổng ngày 28/12.

| Bộ | Node (đối chiếu, `-NodeControl`) | Rust TRƯỚC khi vá | Rust SAU khi vá |
|---|---|---|---|
| `requests` | **120 đạt / 0 lỗi** | 119 / 1 | **120 / 0** |
| `requests-workflow` | **150 đạt / 0 lỗi** | chết (mã 1) | **150 / 0** |

Lượt Rust sau khi vá chạy lại hai lần (sau mỗi đợt sửa), cả hai lần đều 120/0 và 150/0.

## 2. Nguyên nhân gốc — nói rõ bằng lời

### 2.1 Tệp .docx "không phải ZIP hợp lệ": **bộ ghi ZIP của Rust KHÔNG sai**

Giả thuyết ban đầu (Rust sinh ZIP hỏng) là **sai**. Bộ ghi ZIP của Rust
(`requests/docx.rs::write_zip`) dựng đúng chuẩn: header cục bộ 30 byte, header trung tâm 46 byte,
EOCD 22 byte, cờ UTF-8 0x0800, lưu kiểu `store`. Bằng chứng: trong chính bộ `requests`, ca
*"in đề xuất ra .docx có ảnh QR"* đọc được tệp Rust sinh bằng `server/lib/zip.js` và tìm thấy
`word/media/ma-qr-7f3a.png`.

Cái mà `readZip` của Node ném `Tệp không đúng định dạng ZIP` **không phải tệp .docx**, mà là một
**phản hồi JSON báo lỗi**. Chuỗi sự việc thật:

1. `server/config.js:28` tính kho tệp tải lên là `<DATA_DIR>/uploads`.
2. Rust (19 chỗ) lại đọc `std::env::var("UPLOAD_DIR").unwrap_or("../data/uploads")` và **không hề
   đọc `DATA_DIR`**. `gate-mod.ps1` chỉ đặt `DATA_DIR=$tmp`.
3. Vì vậy khi chạy qua cổng: Rust ghi tệp vào `<kho>/data/uploads`, còn Node đọc ở `$tmp/uploads`
   — **hai thư mục khác nhau**, trong khi CSDL thì dùng chung.
4. `POST /api/workflow/templates/{id}/print-templates` **vẫn proxy sang Node** (`workflow.rs:299`,
   vì Node kiểm nội dung tệp .docx tải lên). Node không thấy tệp → trả 400
   *"Tệp mẫu đã bị mất trên máy chủ"* → `r.data.id` rỗng → `wpt` là `undefined` →
   `GET /workflow/jobs/{id}/print/undefined` trả JSON lỗi →
   `docxText` → `readZip` ném *"Tệp không đúng định dạng ZIP"* tại `api-test.mjs:507`.

**Tác dụng phụ đáng báo động cho mọi lane:** vì Rust bỏ qua `DATA_DIR`, mọi lượt chạy gate từ
trước tới nay **ghi tệp thử vào `data/uploads` THẬT của kho chính**, dù script tuyên bố không chạm
dữ liệu thật. Đã kiểm chứng: trong lúc các lane chạy gate tối 28/12, `data/uploads` của kho chính
có tệp mới 11, 19 và 1009 byte ghi lúc 22:27–22:28. Không ghi đè tệp cũ (đường dẫn lưu là ngẫu
nhiên), nhưng vẫn là ghi vào kho thật.

**Vá:** đầu `main()`, nếu `UPLOAD_DIR` chưa đặt mà có `DATA_DIR` thì suy ra
`UPLOAD_DIR = <DATA_DIR>/uploads`; đường dẫn tương đối tính từ **gốc kho** đúng như Node
(`path.resolve(ROOT, DATA_DIR)`), vì tiến trình Rust chạy trong `platform-rust/`. Một chỗ, cả 19
nơi đọc `UPLOAD_DIR` đi theo.

### 2.2 `?format=xlsx` / `?as=xlsx`: Rust trả CSV nơi Node trả bảng tính

Node đặt phép đổi này ở **một chỗ duy nhất**: `sendCsv()` trong `server/core/http.js`
(`if (q.format === 'xlsx' || q.as === 'xlsx')` → `buildXlsx`). Vì **mọi** tuyến xuất của Node đều
gọi `sendCsv`, nên mọi tuyến xuất đều hỗ trợ xlsx.

Rust đã có lớp tương đương `docs::csv::as_xlsx`, nhưng chỉ **gắn lẻ** cho `booking`, `delegation`
và `docs`. Hơn hai chục tuyến xuất khác (hrm, timeoff, payroll, recruit, kpi, esign, requests,
meetings, tasks, assets, tables…) dùng chung helper `meetings::csv_response` và trả thẳng
`text/csv`. Đó là lý do ca duy nhất hỏng của `requests` — *"xuất Excel báo cáo theo nhóm"*
(`/requests/report/sla?format=xlsx&by=group`) — chỉ kiểm `content-type` có chữ `spreadsheet`.

**Vá:** gắn `as_xlsx` **một lần ở router gốc** trong `main.rs` (lớp trong cùng, thấy phản hồi gốc
của handler). Tuyến đã tự sinh .xlsx và tuyến rơi xuống Node đi qua nguyên vẹn vì lớp chỉ đổi khi
`Content-Type` bắt đầu bằng `text/csv`. Đồng thời siết thêm điều kiện **`Content-Disposition:
attachment`**, để nội dung tệp .csv người dùng LƯU trên Drive (tuyến đọc/sửa tệp văn bản trả
`text/csv` không kèm `attachment`) không bị biến thành bảng tính — Node cũng không đổi.

### 2.3 `GET /api/auth/me` và `POST /api/auth/login` thiếu hẳn khối `user`

Đây là nguyên nhân gốc **lớn nhất** tìm được, và nó nằm ở lõi chứ không ở xlsx/docx.

Node trả `{ user: publicUser(u), nav }` (`server/core/routes.js:162`). Bản Rust cố ý trả các trường
**đặt phẳng** cho giao diện Vue mới, và trong khi làm vậy đã **bỏ mất gần hết hồ sơ**:
không có `department_id`, `department_name`, `position_id/name`, `is_manager`, `job_group`,
`roles`, `roleNames`, `managedDeptIds`, `manager_id`, `directReportIds`, `last_login_at`,
`avatar_url`, `hide_*`, `twofa_*`, `birth_date`, `account_type`, `guest_org`. `POST /auth/login`
còn thiếu cả `nav`.

Hậu quả đã đo được:
- **Giao diện cũ hỏng**: `public/js/app.js:452` làm `store.me = me.user` → `undefined`. Giao diện
  này là bản đang chạy thật; qua cổng Rust nó không khởi động được.
- **Bộ kiểm `requests-workflow`**: `const deptHCTH = staff.me.user ? staff.me.user.department_id : staff.me.department_id`
  nhận `undefined` → quy trình thử nghiệm được tạo với `department_id` **rỗng** → trưởng phòng
  (`mgr`) không còn là "quản lý quy trình" (`canManage` của Node xét
  `managedDeptIds.includes(t.department_id)`) → hỏng dây chuyền 5 ca: sửa trường bước trước,
  dữ liệu sau kéo ngược, báo cáo phễu, đánh dấu thất bại, thống kê lý do thất bại, tự lưu trữ.
- **Các bộ khác chết ngay ở bước đăng nhập**: `training/api-test.mjs:48` và
  `recruit-training/api-test.mjs:50` làm `(await c.get('/api/auth/me')).data.user.id`;
  `timeoff-attendance/tlib.mjs:38` làm `r.data.user.must_change_password` trên phản hồi `login`.
  Đúng chỗ bản đồ cổng ghi là `reading 'id' của undefined` và `0xC0000409`.

**Vá:** THÊM `user` (dùng lại `account::public_user`, vốn đã khớp `publicUser` của Node) vào cả
`/auth/me` lẫn `/auth/login`, thêm `nav` vào `/auth/login`; **giữ nguyên** mọi trường phẳng để
giao diện Vue mới (`platform-rust/web/src/stores/auth.js`) không bị ảnh hưởng. Chỉ thêm khóa.

### 2.4 `label_ids` bỏ qua phần tử sai kiểu trong im lặng (Rust LỎNG hơn Node)

`PUT /api/requests/{id}/labels` của Rust dùng `uniq_ints`, vốn **bỏ mọi số không dương**. Node
`validate(..., { type: 'array', of: 'int' })` làm `v.map(Number).filter(Number.isInteger)`, nên
`null` thành **0** và VẪN được giữ, rồi phép kiểm "nhãn có thuộc nhóm không" trả **400**.
Đã vá riêng cho tuyến này (`label_ids_of`, mô phỏng đúng `Number()` của JS), không đụng
`uniq_ints` vì hơn 40 chỗ khác đang dùng.

**Đo thật từng loại đầu vào** (cặp Node+Rust riêng, cổng 8415/8416, CSDL riêng; một đề xuất
`approved`, một nhãn `group_name = ''`, một nhãn nhóm khác):

| `label_ids` | Node | Rust CŨ (`uniq_ints`) | Rust ĐÃ VÁ |
|---|---|---|---|
| `[hợp lệ]` | 200 → gắn | 200 → gắn | 200 → gắn |
| `[nhãn nhóm khác]` (số nguyên thật) | 400 | 400 | 400 |
| `[null]` | **400** | **200 → không gắn gì** | **400** |
| `[0]` | **400** | **200** | **400** |
| `[-1]` | **400** | **200** | **400** |
| `[""]` | **400** | **200** | **400** |
| `[true]` | 200 → **gắn nhãn 1** | 200 → **không gắn gì** | 200 → gắn nhãn 1 |
| `[hợp lệ, "x"]` | 200 → gắn | 200 → gắn | 200 → gắn |
| `["<hợp lệ>"]` (chuỗi số) | 200 → gắn | 200 → gắn | 200 → gắn |
| `[99999999]` | 400 | 400 | 400 |
| `[]` | 200 → xoá hết | 200 → xoá hết | 200 → xoá hết |

Chiều lệch: Rust cũ lỏng hơn Node ở **bốn** loại đầu vào (`null`, `0`, `-1`, `""`) — 200 nơi Node
400 — và khác kết quả ở `[true]`. Chuỗi số (`"5"`) KHÔNG lệch: `requests/util.rs:64 to_int` có
nhánh `Value::String(s) => s.trim().parse().ok()`. Bản vá khớp Node **11/11 ca**, không tạo lệch
mới theo chiều nào.

**Nhưng bản vá này KHÔNG phải thứ làm bộ kiểm xanh.** Ca `không gắn nhãn của nhóm khác`
(`tests/contract/requests/api-test.mjs:213`) gửi một số nguyên thật ⇒ 400 ở cả ba cột. Chạy lại
`requests-workflow` với bản ĐÃ vá auth nhưng CHƯA vá nhãn: **150 đạt / 0 lỗi**. Vậy §2.3 (khối
`user`) mới là thứ làm ca đó xanh; §2.4 là vá *khớp hợp đồng với Node*, không đổi con số nào của
bộ kiểm. Gỡ phần này ra vẫn đạt cổng — giữ hay gỡ là quyết định của người hợp nhất.

## 3. Lan toả — đo thật, không suy đoán

Sau khi vá gốc, chạy lại từng bộ (mỗi bộ một lượt, CSDL riêng) qua cổng Rust:

| Bộ | Node (bản đồ 28/12) | Rust TRƯỚC | Rust SAU |
|---|---|---|---|
| `requests` | 120 / 0 | 119 / 1 | **120 / 0** |
| `requests-workflow` | 150 / 0 | chết (mã 1) | **150 / 0** |
| `training` | 102 / 0 | chết (mã 2) | **102 / 0** |
| `recruit-training` | 249 / 0 | chết (mã 2) | **249 / 0** |
| `timeoff-attendance` | 171 / 0 | chết (0xC0000409) | **171 / 0** |
| `attendance` | 50 / 0 | chết (mã 1) | **50 / 0** |
| `payroll` | 150 / 0 | chết (`smoke.js` mã 1) | **150 / 0** |
| `hrm` | 275 / 0 | 1 / 2 | **275 / 0** |
| `ipm-gpmb` | 228 / 0 | 2 / 2 | **228 / 0** |
| `citizen` | 206 / 0 | chết (mã 1) | 205 / 1 |
| `docs-esign` | 294 / 0 | 3 / 4 | 4 / 3 + chết `test-events.mjs` |
| `tasks` (nhóm A, kiểm hồi quy) | 225 / 0 | 225 / 0 | **225 / 0** |

**9 trong 11 bộ lệch của bản đồ cổng nay sạch hoàn toàn** — tổng **1 495 ca** trước đây không qua
được nay khớp Node từng ca. `tasks` không hồi quy.

Hai bộ còn lại, cho lane phụ trách:
- `citizen` — còn **đúng 1 ca**: *"Thiếu header chống CSRF bị chặn"*. Rust không chặn chỗ Node chặn.
  Đây là **Rust lỏng hơn Node**, nên là lỗ hổng, không phải lệch nhỏ.
- `docs-esign` — nay chạy sâu hơn hẳn (trước chết sau 3 ca). Dừng ở `test-docs.mjs:232`:
  `r.data.suggest.number` là `undefined` — tuyến gợi ý số văn bản kế tiếp thiếu khối `suggest`.
  Ngoài ra `test-events.mjs` vẫn chết `0xC0000409` — lỗi kịch bản trên Windows, **trên cả Node**
  (mục C của bản đồ cổng), không phải việc của bản port.

## 4. File lõi dùng chung đã sửa — BÁO ĐỂ LANE NỀN BIẾT KHI GỘP

Đã giữ ở mức tối thiểu, chỉ THÊM, không đổi hành vi cũ:

| File | Thay đổi |
|---|---|
| `crates/platform-web/src/main.rs` | (a) đầu `main()`: suy `UPLOAD_DIR` từ `DATA_DIR`; (b) router gốc: `.layer(docs::csv::as_xlsx)` |
| `crates/platform-web/src/auth.rs` | thêm `user` vào `/auth/me`; thêm `user` + `nav` vào `/auth/login` |
| `crates/platform-web/src/account.rs` | `public_user` từ `async fn` thành `pub(crate) async fn` (1 dòng) |
| `crates/platform-web/src/docs/csv.rs` | lớp `as_xlsx` chỉ đổi phản hồi có `Content-Disposition: attachment` |
| `crates/platform-web/src/requests/http_req.rs` | `label_ids_of` cho `PUT /requests/{id}/labels` (không đụng `uniq_ints`) |

`main.rs` là chỗ 6 lane cùng chạm — hai thay đổi trên nằm ở hai vị trí tách biệt (dòng đầu `main()`
và khối `.layer(...)` cuối), nên gộp thủ công dễ.

## 5. Việc chưa làm, để người quyết

1. **Đã ghi tệp thử vào kho thật.** `data/uploads` của kho chính có tệp do các lượt
   chạy gate sinh ra. Bản vá chặn việc này về sau, nhưng **HCTH không tự xóa** tệp đã có — xóa dữ
   liệu trong kho thật là việc phải người quyết. Đề nghị: đối chiếu bảng `files` rồi dọn những
   `stored_path` không có bản ghi nào trỏ tới.
2. **`POST /api/workflow/templates/{id}/print-templates` vẫn proxy sang Node.** Giờ nó chạy đúng vì
   hai bên dùng chung kho tệp, nhưng phần kiểm nội dung .docx tải lên vẫn là của Node. Nếu muốn bỏ
   hẳn Node khỏi luồng này thì phải port `PK.checkTemplate`. HCTH **không** tự đổi, vì để tuyến
   rơi xuống Node hay port hẳn là quyết định về phạm vi.
3. **Hình dạng `/api/auth/me` còn hai kiểu.** Nay trả cả `user` lẫn các trường phẳng để hai giao
   diện cùng sống. Nên chọn một kiểu và sửa giao diện Vue theo, nhưng đó là việc của lane Nền +
   lane Thiết kế.
4. **Tuyến xuất nhiều sheet vẫn phải port từng cái.** Lớp `as_xlsx` chỉ dựng được **một** sheet từ
   CSV. Các tuyến Node dùng `buildXlsx` nhiều sheet (hrm B11 đòi 2 sheet, hrm K6 đòi 5 sheet, news,
   goals, gpmb, ipm, meetings, tasks…) đã đạt vì phía Rust tự sinh sẵn; chỗ nào chưa có thì vẫn
   phải port riêng.
