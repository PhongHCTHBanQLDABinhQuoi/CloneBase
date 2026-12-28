# Kết quả lane 6 đợt 4 — bộ `docs-esign` (Văn thư NĐ 30/2020 + Ký điện tử)

Worktree `D:\code banqlda\CloneBase-g6`, nhánh `gate/docs-esign`, cổng riêng **8421/8422**.
Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật.

```
cd platform-rust
.\build.ps1 build -p platform-web -j 2
.\scripts\gate-mod.ps1 -Suites docs-esign -NodePort 8421 -RustPort 8422 -Repo "D:\code banqlda\CloneBase-g6"
.\scripts\gate-mod.ps1 -Suites docs-esign -NodePort 8421 -RustPort 8422 -Repo "D:\code banqlda\CloneBase-g6" -NodeControl
```

## 1. Số thật — cả hai lần chạy

| Lượt | Cổng | `test-events setup` | `test-docs` | `test-esign` | `test-events check` | **Cộng** |
|---|---|---|---|---|---|---|
| Đối chiếu Node (`-NodeControl`) | 8421 | 1 / 0 | 189 / 0 | 98 / 0 | 6 / 0 | **294 / 0** |
| Qua cổng Rust — **trước** khi vá | 8422 | 1 / 0 | chết (0/0) | chết (0/0) | 2 / 4 | **3 / 4** |
| Qua cổng Rust — **sau** khi vá | 8422 | 1 / 0 | 189 / 0 | 98 / 0 | 6 / 0 | **294 / 0** |
| Qua cổng Rust — **nhắc lại sau khi rebase lên `main`** | 8422 | 1 / 0 | 189 / 0 | 98 / 0 | 6 / 0 | **294 / 0**, mã thoát **0** |

**Đạt mục tiêu: `docs-esign` 294 / 0 qua cổng Rust, khớp Node từng bước, từng ca.**
Lượt "trước khi vá" tái lập đúng con số 3 / 4 của `BAN-DO-CONG.md`.

Lượt cuối (sau khi rebase lên `main`) chạy **sạch hoàn toàn: `ĐẠT`, mã thoát 0** — không dính
cái chết libuv nói ở mục 4. Tức là lượt 16:40 và lượt 16:49 cho **cùng 294 / 0**, chỉ khác ở chỗ
lượt trước bị mã thoát rác.

Nhật ký gốc còn giữ:
- Node: `%TEMP%\qtdh-contract-logs\2026-12-28T16-21-05-817Z\docs-esign.log`
- Rust trước khi vá: `…\2026-12-28T16-24-23-432Z\docs-esign.log`
- Rust sau khi vá: `…\2026-12-28T16-40-59-779Z\docs-esign.log`
- Rust sau khi rebase: `…\2026-12-28T16-49-14-991Z\docs-esign.log`

## 2. Vì sao Rust chết sau đúng 3 ca — nói bằng lời

Ba ca "đạt" ban đầu **không phải** của `test-docs`: chúng là 1 ca của `test-events setup`
cộng 2 ca của `test-events check`. Cả `test-docs` lẫn `test-esign` đều **chết giữa chừng nên
báo về 0 đạt / 0 lỗi** — runner chỉ tính điểm khi tệp kiểm chạy tới `summary()`. Nghĩa là con số
"3 / 4" che mất gần 290 ca **chưa từng được chạy**, chứ không phải 290 ca hỏng.

Có **năm** nguyên nhân gốc, xếp theo sức tàn phá. Mỗi cái che khuất cái sau, nên phải vá rồi chạy
lại bốn vòng mới lộ hết.

### (1) Bẫy môi trường: `UPLOAD_DIR` — hai bên đọc hai thư mục tệp khác nhau

Mọi module Rust lấy thư mục tệp từ biến `UPLOAD_DIR`, **mặc định `../data/uploads`** — tức
`data/uploads` của chính kho mã (`core_files.rs:52`, `docs/print.rs:35`, `main.rs:253,270`). Node
lấy từ `DATA_DIR`, mà `gate-mod.ps1` đặt bằng thư mục tạm. Script đặt `DATA_DIR` cho Node và
`DATABASE_URL` cho Rust nhưng **không đặt `UPLOAD_DIR`**: hai bên dùng chung `app.db` mà **khác
gốc tệp**. Đo được: sau một lượt chạy, `$tmp\uploads` có **0 tệp**, `CloneBase-g6\data\uploads`
có **15 tệp** mới.

Hệ quả: tuyến nào **còn proxy về Node mà phải đọc tệp đã tải lên** đều hỏng oan. Ở bộ này là
`POST /api/esign/{id}/number` trả 409 *"Tệp của hồ sơ ký đã bị mất trên máy chủ"* — thông báo đó
là **của Node** (`server/modules/esign/service.js:236`), không phải lỗi bản port.

**Đã vá** — `platform-rust/scripts/gate-mod.ps1`: đặt `$env:UPLOAD_DIR = (Join-Path $tmp 'uploads')`
cạnh `DATABASE_URL`, và thêm `Env:UPLOAD_DIR` vào danh sách `Remove-Item` ở khối Node. Đây là vá
**bộ dựng môi trường đo**, không phải vá bộ kiểm: nó làm cho phép đo có nghĩa, chứ không làm cho
ca kiểm đạt. Lane 6 đã nhắn phiên điều phối ngay khi phát hiện, và **bản vá đã nằm sẵn trên
`main`** (commit `37e76c0` "Va UPLOAD_DIR trong gate-mod.ps1 - moi so lieu ben Rust phai do lai"),
nên nhánh này **không mang theo bản sao nào của tệp đó** — tránh xung đột khi gộp.

> Lane 2 (`gate/xlsx-docx`) tìm ra **cùng chỗ này, độc lập**, và vá ở `main.rs` (suy `UPLOAD_DIR`
> từ `DATA_DIR`). Hai bản vá ở hai tệp khác nhau, ghép lại vẫn đúng, nên giữ cả hai.
> **Số liệu Rust của cả 11 bộ lệch đo trước bản vá này đều phải đo lại**; phần Node không đổi.
>
> Ghi chú về dữ liệu thật: ở worktree `CloneBase-g6` thì `data/` là thư mục trống mới
> (`data/` nằm trong `.gitignore`, worktree mới không có `app.db`), nên lượt đo của lane 6 chỉ bỏ
> 15 tệp rác vào `CloneBase-g6\data\uploads` của chính nó. Nhưng các lượt gate chạy **từ kho
> chính** `D:\code banqlda\CloneBase` thì đã ghi tệp thử vào `data\uploads` **thật** (phiên điều
> phối đếm được 121 tệp). CSDL thật không bị chạm.

### (2) `POST /api/docs/outgoing/{id}/issue` — gắn bản đã ký SAU phép đếm bắt buộc

Node (`routes-outgoing.js:448-449`) gắn `file_ids` vào thực thể `doc_outgoing_signed` **rồi mới**
đếm, ngay trong một giao dịch. Rust (`docs/outgoing.rs`) đếm trước, gắn sau — và còn gắn sau khi
đã `commit`. Vì vậy **lần phát hành đầu tiên của bất kỳ văn bản đi nào cũng bị từ chối** với
*"Bắt buộc tải lên bản văn bản đã ký (bản scan/bản ký số) trước khi phát hành"*, dù văn thư có
tải đúng bản đã ký.

Đây là ca lệch **nặng nhất về nghiệp vụ**: không phát hành được văn bản đi nào qua cổng Rust.
Nó kéo theo cả một chuỗi: không có ngày ban hành → sổ đăng ký đi thiếu dòng → không gửi được
thư điện tử ("Chỉ gửi văn bản đã phát hành") → hàng đợi thư rỗng → `test-docs` chết ở
`test-docs.mjs:399`.

**Đã vá** — `docs/outgoing.rs`: chuyển `attach_files` lên trước phép đếm, bỏ lần gắn sau `commit`.

### (3) `search_text` thiếu `extraSearch` — tìm hụt theo tên nhãn và trường tùy chỉnh

Node dựng `search_text` từ `[… , extra(kind, d)]`, với `extraSearch` = **giá trị các trường tùy
chỉnh + tên nhãn** (`service-ext.js:267`). Cả ba hàm `refresh_search` của Rust (đến / đi / nội bộ)
đều **bỏ hẳn phần này**, nên `?q=van ban quy pham` không tìm ra văn bản mang nhãn
"Văn bản quy phạm". Bản nội bộ còn thiếu thêm **tên sổ**.

Node cũng dựng lại `search_text` **mỗi khi đổi nhãn hoặc đổi trường tùy chỉnh**
(`routes-ext.js:130,191`); Rust không làm.

**Đã vá** — thêm `docs::ext::extra_search` và `docs::ext::refresh`; gọi trong cả ba
`refresh_search` và trong `tags_of_set`, `custom_set`.

### (4) Xuất Excel danh sách văn bản đến thiếu cột trường tùy chỉnh

Node nối thêm **một cột cho mỗi trường tùy chỉnh đang bật** của sổ đến, ngay sau cột "Nhãn", và
để trống ô với văn bản mật (`routes-incoming.js:113`). Rust dừng ở cột "Nhãn".

**Đã vá** — `docs/incoming.rs`: dựng tiêu đề động, nối giá trị theo mã trường, văn bản mật để trống.

### (5) `Content-Disposition` không bọc tên tệp — mọi biên bản ký đều trả 500

`GET /api/esign/{id}/record.pdf` đặt thẳng tên tệp vào tiêu đề:
`attachment; filename*=UTF-8''bien-ban-ky-{code}.pdf`. Mã hồ sơ ký **luôn** bắt đầu bằng `KĐT`
(ví dụ `KĐT-2026-0001`) — có ký tự ngoài ASCII, nên axum từ chối tiêu đề và trả **500 với thân
`text/plain` 28 byte: `failed to parse header value`**. Node bọc bằng `encodeURIComponent`
(`esign/index.js:608`).

Đây là ca **không đọc được từ nhật ký**: `tracing::error!` không hề chạy (lỗi xảy ra sau khi dựng
PDF xong), và nhật ký `stdout` của tiến trình Rust bị mất vì `gate-mod.ps1` kết thúc bằng
`Stop-Process -Force`. Phải dựng một lượt thăm dò riêng, gọi thẳng tuyến đó và in nguyên thân
phản hồi mới thấy.

**Đã vá** — `esign/ext.rs`: thêm `pct_encode` (đúng tập ký tự của `encodeURIComponent`), dùng cho
cả `download()` lẫn `record_pdf`.

**Vá kèm, cùng một lỗi, chưa có ca kiểm**: `docs/secure.rs:196`
(`GET /api/docs/secure/file/{id}/original`) cũng đặt thẳng `original_name` vào tiêu đề — tệp mật
có tên tiếng Việt sẽ trả 500 y như trên. Bộ kiểm chỉ dùng tên tệp ASCII nên không bắt được.
Đã bọc bằng `docs::csv::enc`.

## 3. Danh sách ca lệch — đã vá hay cố ý để lệch

Mọi ca lệch đều **đã vá**; không ca nào cố ý để lệch.

| Ca kiểm | Nguyên nhân | Xử lý |
|---|---|---|
| Văn thư cấp số mới theo sổ, điền vào PDF, hồ sơ hoàn thành | (1) | đã vá |
| Hồ sơ lưu số, ngày ban hành, bản cuối | (1) | đã vá |
| Phát hành giữ nguyên số đã giữ | (2) | đã vá |
| Ngày ban hành được ghi khi phát hành | (2) | đã vá |
| Sổ đăng ký đi có văn bản và dòng "số giữ trước, chưa có văn bản" | (2) | đã vá |
| Phát hành quy chế cũ / quy chế mới | (2) | đã vá |
| Ban hành văn bản mới → văn bản cũ hết hiệu lực từ ngày văn bản mới có hiệu lực | (2) | đã vá |
| Văn bản mới "chưa có hiệu lực" | (2) | đã vá |
| Chưa cấu hình SMTP → 400 | (2) | đã vá |
| Gửi tới 2 nơi nhận (gộp email trùng) | (2) | đã vá |
| Nhật ký gửi của văn bản (không lộ mã băm) | (2) | đã vá |
| Thư được xếp hàng đợi có liên kết tải | (2) | đã vá |
| Tìm toàn văn gồm cả tên nhãn (không dấu) | (3) | đã vá |
| Xuất Excel có cột nhãn và trường tùy chỉnh | (4) | đã vá |
| Tải biên bản PDF | (5) | đã vá |
| Mở lại bằng pdf-lib: đủ trang, có dấu hiệu tệp dấu chìm | (6) dưới đây | đã vá |
| Gợi ý số kế tiếp và ký hiệu | (7) dưới đây | đã vá |
| Yêu cầu giữ số chuyển "Đã dùng" | (7) dưới đây | đã vá |

Hai nguyên nhân nhỏ hơn, phát hiện trong cùng đợt:

**(6) Bản có dấu chìm thiếu `/Producer`.** `watermark.js:123` đặt
`Producer = 'He thong Quan tri - Dieu hanh: dau chim van ban mat'` để nhận ra tệp có dấu chìm.
Nhánh "PDF có sẵn" của Rust không đặt `Info` nào, nhánh "ảnh → PDF" đặt sai chuỗi.
**Đã vá** — `esign/pdf.rs`: thêm `WM_PRODUCER` + `set_producer()`, dùng cho cả hai nhánh.

**(7) `GET /api/docs/numbers/{id}` thiếu `suggest` và `used`.** Node thêm `suggest`
(số, ký hiệu gợi ý) khi phiếu đang chờ mà người xem được quyết, và `used` (nhãn ngắn của văn bản
đã dùng số) khi phiếu đã dùng (`routes-numbers.js:105-112`). Rust chỉ trả `decorate(...)`.
Chính chỗ này làm `test-docs` chết ở dòng 232 (`r.data.suggest.number` của `undefined`).
**Đã vá** — `docs/numbers.rs`: thêm `suggest_for()` + `used` vào `detail`.

## 4. Phần là lỗi của kịch bản kiểm trên Windows — KHÔNG sửa kịch bản

`test-events.mjs` (bước `setup`) **kết thúc tiến trình bằng mã `3221226505` =
`0xC0000409` (STATUS_STACK_BUFFER_OVERRUN)**, kèm dòng:

```
Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c, line 94
```

Bằng chứng đây là lỗi kịch bản, không phải lỗi bản port:

1. **Nó xảy ra SAU khi kết quả đã in xong.** Nhật ký cho thấy thứ tự: `webhook 200 {...}` →
   `@@CONTRACT {"pass":1,"fail":0}` → rồi mới `Assertion failed`. Điểm của bước đó đã được ghi
   đầy đủ và đúng; chỉ mã thoát là rác.
2. **Nó chập chờn.** Trong năm lượt đo hôm nay: lượt đối chiếu Node **không** chết; bên Rust chết
   ở ba lượt (16:24, 16:34, 16:40) và **không chết** ở lượt 16:49 — cùng một bản dựng, cùng một
   bộ kiểm, cùng một máy, chỉ khác lần chạy. `BAN-DO-CONG.md` mục C ghi nhận nó chết **trên cả
   Node**. Không có cách nào quy nó về bản port.
3. **Nguyên nhân nằm ở libuv, không ở HTTP.** `Assertion failed: !(handle->flags &
   UV_HANDLE_CLOSING)` trong `src\win\async.c` là lỗi đóng handle hai lần của chính libuv trên
   Windows, phát sinh khi `process.exit()` chạy lúc `node:sqlite` (`DatabaseSync`) còn handle mở.
   Nó không phụ thuộc máy chủ trả gì.

**Hệ quả cần biết khi đọc bảng kết quả:** runner tính `crashed = !parsed || (code !== 0 && fail === 0)`.
Khi bước này dính, nó có `parsed = true`, `fail = 0`, `code ≠ 0` → bị đánh dấu `crashed`. Vì vậy
**dòng tổng có thể hiện chữ "LỖI" ngay cả khi đã 294 đạt / 0 lỗi** (đúng như lượt 16:40). Đừng đọc
chữ "LỖI" đó là còn ca lệch: cột Đạt/Lỗi mới là số thật. Lượt 16:49 không dính nên hiện `ĐẠT`.

**KHÔNG sửa kịch bản** — ghi lại đúng như đã thấy, theo yêu cầu của lane.

## 5. Lệnh thường trực số 2: tệp đang trình ký khóa xóa kể cả admin

**Bản Rust giữ đúng ràng buộc này.** Đã kiểm bằng mã:

- `core_files/rules.rs`, hàm `delete()`: gọi `self.locked(t, f.id)` **trước mọi phép kiểm quyền**,
  trả `Delete::Locked` → `core_files.rs:503` trả 403 *"Tệp đã khóa để trình ký, không xóa được"*.
  Đúng thứ tự của Node (`core/files.js:131` kiểm `isFileLocked` trước nhánh `user.perms.has('*')`).
- `rules.rs::locked()` cho các thực thể `doc_incoming`, `doc_outgoing`, `doc_outgoing_signed`
  và ba thực thể `*_mat` tương ứng: `SELECT COUNT(*) FROM esign_docs WHERE source_file_id = ?
  AND status = 'pending' AND deleted_at IS NULL` — khớp `fileSigningLocked` của
  `docs/service.js:367`.
- Khi không đọc được bảng khóa, `locked()` trả `true` (**fail-closed**) — nghiêng về khóa, đúng
  hướng an toàn.

Ca kiểm hợp đồng cho đúng ràng buộc này nằm ở bộ **`core`**, không ở bộ này:
`tests/contract/core/files-test.mjs:188` — *"BẮT BUỘC: quản trị không xóa được tệp đang trình ký"*.
`BAN-DO-CONG.md` ghi nhóm `core` qua cổng Rust **404 đạt / 0 lỗi**, nên ràng buộc này **đã được đo
là đúng qua cổng**, không chỉ đúng trên giấy.

## 6. Tệp đã sửa

Trong phạm vi lane (`docs.rs`, `docs/`, `esign.rs`, `esign/`, `docgen.rs`, `docx_template.rs`):

| Tệp | Sửa gì |
|---|---|
| `crates/platform-web/src/docs/outgoing.rs` | gắn bản đã ký trước phép đếm khi phát hành; thêm `extra_search` vào chỉ mục tìm; mở `refresh_search` cho `ext` |
| `crates/platform-web/src/docs/incoming.rs` | thêm `extra_search` vào chỉ mục tìm; nối cột trường tùy chỉnh vào bản xuất Excel |
| `crates/platform-web/src/docs/internal.rs` | thêm **tên sổ** và `extra_search` vào chỉ mục tìm; mở `refresh_search` cho `ext` |
| `crates/platform-web/src/docs/ext.rs` | thêm `extra_search()` và `refresh()`; gọi `refresh` sau khi đổi nhãn / trường tùy chỉnh; mở `doc_ref` cho `numbers` |
| `crates/platform-web/src/docs/numbers.rs` | `GET /numbers/{id}` thêm `suggest` (qua `suggest_for()`) và `used` |
| `crates/platform-web/src/docs/csv.rs` | mở `enc()` (bọc tên tệp) cho cả module `docs` |
| `crates/platform-web/src/docs/secure.rs` | bọc `original_name` trong `Content-Disposition` |
| `crates/platform-web/src/esign/ext.rs` | thêm `pct_encode()`; bọc tên tệp ở `download()` và `record_pdf` |
| `crates/platform-web/src/esign/pdf.rs` | `WM_PRODUCER` + `set_producer()`; `finish_as()` cho nhánh ảnh |

**Không sửa tệp lõi dùng chung nào** (`main.rs`, `rbac.rs`, `scope.rs` nguyên vẹn) — không có
nguy cơ xung đột với 5 lane còn lại ở nhóm tệp đó.

Ngoài mã phân hệ, lane 6 có đề xuất **một** sửa đổi ở bộ dựng môi trường đo
(`platform-rust/scripts/gate-mod.ps1`, đặt `UPLOAD_DIR` cho tiến trình Rust — bẫy số (1)). Phiên
điều phối đã đưa thẳng lên `main` (`37e76c0`), nên **nhánh `gate/docs-esign` không chứa thay đổi
nào ở tệp đó**: không có nguy cơ xung đột với lane khác (lane 3 cũng vừa sửa cùng tệp ở `cc8197a`).

## 7. Build, test

- `.\build.ps1 build -p platform-web -j 2` — **xanh** (0 lỗi; cảnh báo có sẵn từ trước, không thêm mới).
- `.\build.ps1 test -j 2` — **xanh**: 26 đạt + 417 đạt, **0 hỏng**, 1 bỏ qua.

## 8. Không thêm gì vào `PORTED_MODULES`

Đúng yêu cầu: không chạm `PORTED_MODULES`. Script đo đã bật sẵn cả 29 phân hệ.

## 9. Còn để ngỏ

- **`POST /api/esign/{id}/number` vẫn là tuyến proxy sang Node** — cố ý, theo quyết định WAVE 8.5
  GAP-E3 ghi ngay trong `esign.rs` (trước dòng khai tuyến). Lý do: `docs::outgoing::do_number` của
  Rust bắt buộc trạng thái `signed`, còn Node nhận cả `signing`/`reviewing`; và
  `docs::numbers::number_outgoing` báo lỗi khi đã có số trong khi Node trả lại số cũ. Sửa cho khớp
  phải nới phần `docs`, là việc của lane Nền. **Bộ kiểm đạt vì cổng Rust đứng trước và rơi xuống
  Node đúng cách — đây là trạng thái strangler-fig hợp lệ, không phải ca lệch bị giấu.** Nhưng
  nếu sau này gỡ proxy thì hai khác biệt trên sẽ lộ ra; nên ghi vào việc của lane Nền.
- **Chưa đo lại sau khi gộp với 5 lane còn lại.** Các lane khác cũng sửa `main.rs`, nên số liệu
  294 / 0 này chỉ chắc chắn trên nhánh `gate/docs-esign` như hiện tại.
- **Hiệu năng**: Node 13,7 giây; Rust 34,1 giây ở lượt 16:34 và 58,3 giây ở lượt 16:40 — tức
  khoảng 2,5–4,3 lần, và **chênh lệch giữa hai lượt Rust đủ lớn để thấy con số này còn phụ thuộc
  tải máy** (6 lane cùng dịch mã song song). Khớp hướng ghi nhận ở mục E của `BAN-DO-CONG.md`.
  Bản đang đo là `target/debug` và phần chưa port còn đi vòng qua proxy — **chưa kết luận được gì**;
  muốn có số dùng được thì phải đo bằng bản phát hành, lúc máy rảnh.
