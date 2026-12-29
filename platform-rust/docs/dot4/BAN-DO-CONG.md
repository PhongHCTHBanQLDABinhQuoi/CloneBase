# Bản đồ cổng hợp đồng — đo ngày 28/12/2026

> Đo bằng `platform-rust/scripts/gate-mod.ps1`, **mỗi bộ một cơ sở dữ liệu riêng**, hai chiều:
> một lượt qua cổng Rust (bật cả 29 phân hệ + 6 nhóm lõi), một lượt đối chiếu thẳng vào Node.
> Không lần chạy nào chạm cổng 8080/8081 hay `data/app.db` thật.

## Phải đọc trước: vì sao đo từng bộ một

Các bộ kiểm **không độc lập với nhau**. Bộ chạy trước sửa vai trò người dùng và làm hỏng phép
chọn người thử của bộ chạy sau trên cùng một CSDL. Bằng chứng đo được hôm nay:

| | chạy 28 bộ liền một mạch | chạy riêng, CSDL sạch |
|---|---|---|
| `hrm` trên Node | chết: "Thiếu người thử vai trò staff5" | **275 đạt / 0 lỗi** |
| `citizen` trên Node | 204 đạt / 2 lỗi | **206 / 0** |
| `docs-esign` trên Node | 291 / 3 | **294 / 0** |
| `kpi-goals` hai bên | 142 / 3 | **145 / 0** |
| `meetings-booking` hai bên | 132 / 2 | **134 / 0** |
| `news-drive-chat` hai bên | 238 / 4 | **242 / 0** |
| `tables-automation` hai bên | 250 / 3 | **253 / 0** |

Nhiễm bẩn ăn mất ca của **cả Node**. Vì vậy **mọi con số từ một lượt chạy gộp nhiều bộ đều không
dùng được** — kể cả con số do chính phiên điều phối chạy ra lúc đầu.

## ⚠️ SỐ LIỆU BÊN RUST PHẢI ĐO LẠI (phát hiện 28/12, sau khi đã ghi bản đồ này)

Lane 6 bắt được một lỗi trong chính `gate-mod.ps1`: script **không đặt `UPLOAD_DIR`** cho tiến
trình Rust. Rust đọc `UPLOAD_DIR` với mặc định `../data/uploads` tính từ thư mục làm việc
`platform-rust`, tức **thư mục `data/` của kho**; còn Node đọc theo `DATA_DIR=$tmp`. Hậu quả:
Rust ghi tệp tải lên một nơi, Node đọc một nơi khác, nên **mọi tuyến còn proxy về Node mà phải
đọc tệp đã tải lên đều hỏng oan**.

- Bằng chứng: sau một lượt `docs-esign`, `$tmp\uploads` có **0** tệp còn `data/uploads` của
  worktree có **15** tệp mới. Triệu chứng ở `docs-esign` là `POST /api/esign/{id}/number` trả
  409 *"Tệp của hồ sơ ký đã bị mất trên máy chủ"* — thông báo của **Node**
  (`server/modules/esign/service.js:236`), không phải lỗi bản port.
- **Đã vá** trong `gate-mod.ps1` (đặt `UPLOAD_DIR` vào `$tmp\uploads`).
- **Cột "Rust" trong hai bảng dưới đây đo TRƯỚC bản vá, nên không tin được.** Cột "Node" không
  đổi (Node vốn đọc đúng `DATA_DIR`). Nhóm A (17 bộ sạch) vẫn tin được vì chúng **đạt** —
  một bộ đạt thì không thể vì lỗi cấu hình mà đạt nhầm.
- Nghi nhất là `requests-workflow`: kết luận "Rust sinh .docx không phải ZIP hợp lệ" rất có thể
  chỉ là Node mở nhầm tệp khác. **Phải đặt `UPLOAD_DIR` rồi đo lại trước khi kết luận.**

Ghi thêm cho đúng sự thật: các lượt đo ngày 28/12 chạy từ kho chính, nên đã ghi **121 tệp thử**
vào `D:\code banqlda\CloneBase\data\uploads` — thư mục dữ liệu thật. Cơ sở dữ liệu
(`data/app.db`) **không** bị chạm. Thư mục đó trước hôm nay không có tệp nào nên không đè mất gì.

## A. Đã sạch — Rust khớp Node từng ca (17 bộ, 1 895 ca)

`admin` 94 · `assets` 143 · `automation` 71 · `dashboard` 38 · `delegation` 38 · `drive` 81 ·
`goals` 64 · `kpi` 56 · `kpi-goals` 145 · `meetings` 55 · `meetings-booking` 134 ·
`news-drive-chat` 242 · `onboarding` 42 · `portal` 27 · `tables` 187 · `tables-automation` 253 ·
`tasks` 225

Cộng nhóm lõi `core`: Rust 404 / 0, Node 401 / 0 (Rust hơn 3 ca vì có ca chỉ chạy khi bật cờ).

**Không ai cần đụng vào 17 bộ này** — nhưng xem đính chính ngay dưới đây về chữ "sạch".

### Đính chính: "sạch" ở đây KHÔNG có nghĩa là hình dạng đã khớp Node

Lane 3 chỉ ra, và đúng: lệch hình dạng `GET /api/auth/me` (Rust trả **phẳng**, Node trả **lồng**
`{ user, nav }`) **cũng có ở cả 17 bộ này**. Chúng không chết chỉ vì bộ kiểm tự chịu được cả hai
hình dạng — `core/api-test.mjs:31` có dòng chuẩn hoá, `news-drive-chat` và `tables-automation`
đọc bằng `d.user || d`.

Nên "sạch" ở mục A nghĩa là **bộ kiểm không kén**, không phải **bản port đã khớp Node**. Phiên
điều phối đã kết luận quá rộng ở lần ghi đầu. Giá trị còn lại của mục A vẫn thật: 1 895 ca đó
có chạy và có đạt qua cổng Rust. Nhưng đừng đọc nó thành "17 phân hệ này đã khớp Node".

Cùng nguyên nhân gốc đó cũng có ở `POST /api/auth/login` (lane 5 tìm ra độc lập) và là lý do
chết của ít nhất 6 trong 11 bộ ở mục B. Bản vá chọn **trả tập cha**: giữ nguyên các trường
phẳng, thêm khoá `user` lồng, `nav` ở cấp gốc. Lý do không đổi hẳn sang hình dạng Node: giao
diện của chính kho đọc phẳng (`web/src/stores/auth.js` đặt `user.value = me`, `nav.js:27` đọc
`auth.user?.nav`), kể cả bản đã dựng sẵn trong `web/dist` — dựng lại sẽ đổi băm tên tệp cả gói.

## B. Lệch thật — Node sạch 0 lỗi, Rust hỏng (11 bộ, 1 995 ca)

| Bộ | Node | Rust | Lệch gì |
|---|---|---|---|
| `citizen` | 206 / 0 | chết (mã 1) | chưa rõ, chết sớm |
| `docs-esign` | 294 / 0 | 3 / 4 | chết sớm sau 3 ca |
| `hrm` | 275 / 0 | 1 / 2 | **`A1 HR xem danh sách :: 403`** — Rust chặn vai trò `hr` mà Node cho qua; rồi `r.data.every is not a function` (Rust trả object nơi Node trả mảng) |
| `ipm-gpmb` | 228 / 0 | 2 / 2 | `quyền QLCTXD: manage, values, không finance` → `reading 'finance'` của `undefined`: phản hồi quyền thiếu khối đó |
| `recruit-training` | 249 / 0 | chết (mã 2) | `reading 'id'` của `undefined` tại `api-test.mjs:50` |
| `timeoff-attendance` | 171 / 0 | chết (0xC0000409) | chưa rõ |
| `requests-workflow` | 150 / 0 | chết (mã 1) | Rust sinh .docx **không phải ZIP hợp lệ** → `server/lib/zip.js:87` ném lỗi |
| `payroll` | 150 / 0 | chết (`smoke.js` mã 1) | chưa rõ |
| `requests` | 120 / 0 | 119 / 1 | chỉ hỏng **xuất Excel báo cáo theo nhóm** |
| `training` | 102 / 0 | chết (mã 2) | `reading 'id'` của `undefined` tại `api-test.mjs:48` — cùng dạng với `recruit-training` |
| `attendance` | 50 / 0 | chết (mã 1) | chưa rõ |

### Hai nhóm nguyên nhân đã nhìn ra

1. **Lệch phân quyền** (`hrm`, `ipm-gpmb`) — nhóm nghiêm trọng nhất. `hrm` là Rust **chặt hơn**
   Node (403 nơi Node cho qua). Phải kiểm cả chiều ngược lại: nếu có chỗ nào Rust **lỏng hơn**
   Node thì đó là lỗ hổng, không phải "lệch nhỏ".
2. **Sinh xlsx/docx** (`requests` xuất Excel, `requests-workflow` docx không phải ZIP) — khớp với
   phát hiện của gói w3 ở đợt 3 (xlsx của `meetings`/`delegation`/`booking`/`tasks`). Đây là một
   lỗ hổng **có hệ thống**, không phải vài ca lẻ.

## C. Lỗi của chính kịch bản kiểm, cả hai bên (không phải việc của bản port)

- `docs-esign/test-events.mjs` chết với `0xC0000409` (STATUS_STACK_BUFFER_OVERRUN) **trên cả
  Node**. Cùng họ với `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)` của libuv thấy
  trong các lượt chạy gộp. Lỗi của kịch bản trên Windows.
- `tests/contract/ipm-gpmb/test-api.mjs` đăng nhập admin không có mật khẩu dự phòng, nên chỉ
  chạy được khi nó là bộ đầu tiên (`lib/env.cjs:81` đổi mật khẩu admin sang `QTDH_TEST_PW` ngay
  lần đăng nhập đầu). **Đã vá** ngày 28/12.

## D. Con số tổng, nói thẳng

**1 895 ca Rust đã khớp Node. 1 995 ca thuộc 11 bộ thì chưa qua được.** Tức khoảng **một nửa**
bề mặt hợp đồng vẫn chưa đạt.

Các báo cáo đợt trước không sai — chúng đo từng phân hệ riêng lẻ, trước khi có cổng. Nhưng
**chưa ai từng chạy các bộ kiểm này qua cổng Rust**, nên bức tranh "đã port xong 29 phân hệ"
rộng hơn thực tế khá nhiều. Đây là lần đo đầu tiên qua cổng.

## E. Ghi nhận thêm: Rust chậm hơn Node trên cùng bộ kiểm

| Bộ | Node | Rust |
|---|---|---|
| `kpi-goals` | 3,4 s | 16,8 s |
| `meetings-booking` | 3,5 s | 17,9 s |
| `news-drive-chat` | 14,5 s | 25,7 s |
| `tables-automation` | 27,5 s | 37,9 s |

Chưa kết luận được: bản Rust đang là **bản gỡ lỗi** (`target/debug`) và phần chưa port còn đi
vòng qua proxy sang Node. Nhưng gói w6 ở đợt 3 có để ngỏ "chưa so sánh hiệu năng" — đây là số
đầu tiên, và nó đủ lớn để đáng đo lại bằng bản phát hành.

## Đính chính 2: `kiem-tuyen-gateway.mjs` sạch KHÔNG có nghĩa hai bên cùng tập tuyến

Lane 1 chỉ ra, và phiên điều phối đã đọc nhầm đúng chỗ này: con số `ipm 63/63` và `gpmb 22/22`
của `kiem-tuyen-gateway.mjs` **không** nói hai bản cùng một tập tuyến. Bộ đó chỉ tìm tuyến bị
nuốt nhầm và tuyến trả 405; tuyến **chỉ có ở bản Rust** thì nó cố ý bỏ qua. Hai cột bằng nhau
là trùng hợp, không phải bằng chứng.

Bằng chứng ngược: lane 1 tìm thêm **10 tuyến chỉ có ở bản Rust** bên ipm/gpmb, đọc mã không
thấy, phải so với danh sách tuyến THẬT của Node mới lộ ra (quyền từng tuyến đã kiểm và đạt).

## Bề mặt CSRF: con số thật đầu tiên

Lane 1 quét toàn bộ tuyến ghi của ba phân hệ mình: **hrm 76, ipm 47, gpmb 17 = 140, đủ cả 140
đều kiểm CSRF** — kể cả 21 tuyến sinh bằng `macro_rules!` mà máy không đọc được thân hàm, phải
mở tay từng cái (tất cả uỷ quyền cho `sub_*`/`cat_*`, mỗi hàm gọi `guard_csrf` ở câu lệnh đầu).

Điều đó thu hẹp hẳn giả thuyết "sót rải rác khắp nơi": ba phân hệ nặng nhất đã kín. Nguyên nhân
gốc vẫn là kiến trúc (Node đặt một lớp chung ở `/api`, Rust kiểm theo từng handler), nhưng mức
nghiêm trọng thấp hơn phiên điều phối ước lượng ban đầu.

## Bẫy lịch: ca kiểm hỏng vào cuối mỗi tháng

`timeoff-attendance` đo ra 170/1 trên cây đã gộp, trông y hệt thụt lùi do gộp. Chạy `-NodeControl`
thì **Node hỏng đúng cùng ca**. Ca "tối đa 1 đơn mỗi tháng" lấy mốc thứ hai là `nextWork(D2, 2)`
cố định; vào những ngày cuối tháng mốc đó rơi sang tháng sau nên quy tắc không kích hoạt.

Tệp `tests/contract/timeoff-attendance/test-api.mjs` **đã biết** vấn đề vắt tháng — dòng 234 né nó
cho ca chấm công bằng cách **bỏ qua ca**. Đã vá ca nghỉ phép bằng cách **dời ngày** thay vì bỏ qua,
để ca vẫn thật sự được kiểm. Ai đo sát cuối tháng mà thấy lệch 1 ca thì xem đây trước.

## Đối chiếu trường trả về: đọc đúng con số

Lane 1 dựng Node và Rust trên **cùng một CSDL tạm**, đăng nhập cùng tài khoản vào cả hai, rồi so
từng phản hồi. Đó là cách đo mạnh hơn mọi thứ đọc mã sinh ra được. Nhưng phải đọc đúng cột:

| Phân hệ gieo | Vai | Lượt gọi | **So được thật** | Lộ thêm trường | **Lộ dữ liệu đã che** |
|---|---|---|---|---|---|
| `payroll` | 8 | 704 | **36** | 0 | **0** |
| `citizen` | 9 | 747 | **61** | 0 | **0** |

**"So được thật" = số lượt CẢ HAI bên cùng trả 200**, tức thực sự đối chiếu được nội dung. Lane 1
tự thêm cột này sau khi nhận ra lỗ hổng trong cách báo số trước đó của chính mình: nếu hai bên
cùng 403 thì "0 lệch" chẳng chứng minh gì. Con số **2.872** từng được trích là **lượt gọi**, không
phải lượt so được — đừng trích nó như bằng chứng về độ phủ.

Chỗ đã phủ thì phủ đúng chỗ đau: phiếu lương từng người (`/periods/{id}/slips/{user_id}`,
`/slips/{id}`), đơn thư và buổi tiếp công dân (`/petitions/{id}`, `/receptions/{id}`).

Chỗ **chưa** phủ, ghi rõ để không ai đọc thành "đã phủ hết":
- Tuyến trả **tệp nhị phân** cố ý bỏ (`/slips/{pid}/pdf`, `/periods/{id}/print`,
  `/periods/{id}/bank-file`, `/petitions/{id}/docx/{kind}`, `/citizen/files/{fid}`,
  `/templates/{tid}/download`) — so "dòng đầu" của nhị phân là vô nghĩa, muốn phủ phải trích
  văn bản rồi so.
- Thiếu id mẫu nên bỏ: `/payroll/inquiries/{iid}`, `/citizen/templates/{tid}`,
  `/citizen/deliveries/{did}`, `/citizen/petitions/{id}/docdata/{kind}`.
- **Trang công khai `/api/public/citizen*`** là HTML/JS nên không vào bộ đo này — tức bộ đối
  chiếu trường **không phủ đúng tuyến mà lane 5 tìm ra lỗ CSRF**. Hai bộ bù nhau, không thay nhau.

Bẫy đã vá trong bộ đo: `/api/payroll/slips/{pid}` thì `{pid}` là id **KỲ LƯƠNG**, không phải id
dòng lương (`payroll/r_main.rs:950`). Ai đi tìm "id phiếu lương" sẽ bỏ sót tuyến này.

## Vùng mù: bước 2 của xác thực hai lớp

`grep -rln "login/2fa" tests/contract/` ra **0 tệp**. Cả 28 bộ hợp đồng **không đi qua bước 2**.
Cùng loại với bẫy `kiem-tuyen-gateway.mjs` ở trên: công cụ không phủ chỗ đó, chứ không phải chỗ
đó sạch.

Và một chú thích **sai** từng đứng trong mã lõi: `auth.rs:324` ghi "bước 2 do **Node** kiểm mã và
mở phiên". Thực tế **chính bản Rust** phục vụ — `account.rs:37` đăng ký tuyến, `account.rs:263`
làm trọn, và `main.rs:410` gộp `account::routes()` **không kèm cờ nào**, không nằm sau
`PORTED_CORE`. Hễ cổng Rust đứng trước thì bước 2 là của Rust, bất kể `PORTED_MODULES`. Ai rà bảo
mật mà tin dòng đó sẽ bỏ qua đúng tuyến cần soi. Đã sửa.

### Đính chính: "trả đúng hình dạng Node" là nói quá

Phiên điều phối vá bước 2 (`0eaffa2`) rồi ghi trong thông điệp commit là "tra dung hinh dang Node".
Lane 1 **đo** lại và con số bác lại câu đó:

| | Node | Rust sau vá |
|---|---|---|
| Số đường khoá phản hồi bước 2 | **43** | **15** |
| Rust thiếu so với Node | — | **36** |
| Rust có mà Node không có | — | 8 |
| **Node che mà Rust trả giá trị** | — | **0** |

Bản vá đóng **đúng một lớp**: khoá `user` lồng và `must_change_password` (đo được là có ở cả hai
bên). Còn thiếu cả khối `nav` (7 đường) và 29 trường `publicUser`.

Nên đọc đúng là: **khoảng cách `publicUser` là lệch CHUNG của cả ba tuyến xác thực** —
`login`, `me`, `login/2fa`. Đếm từ mã nguồn (lane 3 đếm, phiên điều phối đếm lại): `publicUser`
(`server/core/routes.js:41-54`) có **35** trường; khối `profile` của `me` có **15**; bước 2 sau `0eaffa2`
có **7**. `is_admin` là trường **duy nhất** bản Rust có mà `publicUser` không có, nên `me` giao 14 và
**thiếu 21**, bước 2 giao 6 và **thiếu 29**; 29 + `nav` (1 khoá + 6 khoá con) = **36 đường khoá**, khớp
đúng phép đo của lane 1. Phải vá một thể
cho cả ba, không phải vá lẻ từng tuyến. Chiều lệch an toàn (0 trường Node che mà Rust lộ), nên
đây là **chưa khớp hợp đồng**, không phải lỗ hổng.

Cách đo của lane 1 đáng dùng lại: `buoc2-do.mjs` dựng Node và Rust trên **cùng một CSDL tạm**,
cùng người thử, **cùng bí mật 2 lớp sinh bằng chính `server/core/security.js` của dự án** — không
tự viết lại TOTP. Nhưng nó **không phải cổng gate**: không ai chạy nó tự động.

### Bài học về tiêu chuẩn, không phải về mã

Lane 1 và lane 3 ban đầu cùng dừng ở "hai giao diện không đọc thân phản hồi bước 2 nên không
hỏng". Lane 1 tự nhận đó là lý lẽ **"hiện tại không ai đọc"**, không phải **"hợp đồng đúng"** — và
với một tuyến **xác thực** thì tiêu chuẩn phải là cái sau. Phiên điều phối thì ngược lại: vá đúng,
nhưng mô tả quá tay. Hai lỗi trái chiều, cùng một gốc là lẫn lộn giữa "không hỏng" và "đã khớp".

### Cách tự dựng lại con số 36 mà không cần chạy phép đo

Ba đường độc lập ra cùng kết quả, nên con số này kiểm được bằng giấy bút:

```
Node  43 đường khoá = user (1) + 35 trường trong đó + nav (1) + 6 khoá con
Rust  15 đường khoá = 7 trường phẳng + user (1) + 7 trường trong đó
giao nhau 7  ⇒  Rust thiếu 36, Rust thừa 8
```

**21 và 29 là hai số khác nhau, cùng một gốc `publicUser`** — ai trích nhầm thì sai cả hai chiều:

| Tuyến | Rust trả | Trùng `publicUser` | **Thiếu** |
|---|---|---|---|
| `/api/auth/me` | 15 | 14 | **21** |
| `/api/auth/login/2fa` | 7 | 6 | **29** (+ `nav` 7 = 36 đường khoá) |

`is_admin` là trường **duy nhất** bản Rust có mà `publicUser` không có — đó là lý do 15 trường chỉ
trùng 14, và 7 trường chỉ trùng 6.

### ⚠️ Bẫy đếm: đừng đếm trường bằng regex trên object literal của JS

Phiên điều phối từng ghi "Node trả ~36". Lane 1 truy ra **vì sao** con số đó dễ ra, và nó là bẫy
của phương pháp chứ không phải bất cẩn — đã kiểm lại và đúng y:

```
regex LỎNG  "[a-zA-Z_][a-zA-Z_0-9]*\s*:"   → 36   ← bắt nhầm `true`
regex CHẶT  "[a-zA-Z_][a-zA-Z_0-9]*:"       → 35   ← đúng
```

Thủ phạm là ba toán tử ba ngôi trong khối đó, ví dụ
`hide_birth_date: u.hide_birth_date === undefined ? true : !!u.hide_birth_date` — chữ `true` đứng
trước dấu hai chấm của toán tử ba ngôi nên regex lỏng đếm nó thành một trường. Bẫy này lặp lại ở
**bất cứ** object literal JS nào có `? x : y`. Đếm trường kiểu này phải đếm tay hoặc phân tích cú
pháp thật, đừng tin regex.

## `PUT /api/requests/{id}/labels` — đo 11 loại đầu vào, và ba kết luận sai bị bác

Phiên điều phối nghi báo cáo lane 2 sai chiều nên chặn lại trước khi gộp. Lane 2 **đo thật** —
cặp Node+Rust riêng cổng, CSDL riêng, 11 loại đầu vào, đo **cả trước lẫn sau** khi vá (tạm đổi
`set_labels` về `uniq_ints`, dựng lại, đo, rồi khôi phục):

| `label_ids` | Node | Rust CŨ (`uniq_ints`) | Rust ĐÃ VÁ |
|---|---|---|---|
| `[hợp lệ]` | 200 → gắn | 200 → gắn | 200 → gắn |
| `[nhãn nhóm khác]` | 400 | 400 | 400 |
| `[null]` | **400** | **200 → không gắn gì** | **400** |
| `[0]` · `[-1]` · `['']` | **400** | **200** | **400** |
| `[true]` | 200 → **gắn nhãn 1** | 200 → **không gắn gì** | 200 → gắn nhãn 1 |
| `[hợp lệ, 'x']` | 200 → gắn | 200 → gắn | 200 → gắn |
| `['5']` chuỗi số | 200 → **gắn** | 200 → **gắn** | 200 → **gắn** |
| `[99999999]` | 400 | 400 | 400 |
| `[]` | 200 → xoá hết | 200 → xoá hết | 200 → xoá hết |

**Ba kết luận bị số đo bác:**

1. **Phiên điều phối đoán cơ chế đúng nhưng kết luận sai.** 400 của Node đúng là đến từ
   `ok.length !== [...new Set(ids)].length` chứ không từ kiểm kiểu — nhưng `Number(null) === 0`
   nên Node **đếm `0` vào `ids`** rồi rớt chính phép kiểm đó ⇒ 400; còn `uniq_ints` lọc sạch `0`
   nên `ids` rỗng ⇒ 200. **Chiều lệch trong báo cáo lane 2 là ĐÚNG**: Rust lỏng hơn.
2. **Phiên điều phối đoán sai chỗ "cùng 200 nhưng khác kết quả".** Đoán ở `['5']` — sai, cả hai
   bên đều gắn nhãn, vì `requests/util.rs:64 to_int` có nhánh `Value::String(s) => s.trim().parse()`.
   Loại lệch đó **có thật** nhưng nằm ở `[true]`: Node `Number(true) === 1` nên gắn nhãn 1, Rust cũ
   vứt. Nỗi lo "bản vá tạo 400 mới" **không có cơ sở**: bản vá khớp Node 11/11 ca, vì `label_ids_of`
   **mô phỏng `Number()` của JS** chứ không từ chối phần tử sai kiểu.
3. **Báo cáo lane 2 quy công sai cho chính phát hiện này.** Lane 2 tự đo và tự bác: chạy
   `requests-workflow` với bản **đã vá auth, chưa vá nhãn** ra **150/0**. Thứ làm bộ kiểm xanh là
   nguyên nhân gốc **số 3** (khối `user`), không phải số 4 — ca `api-test.mjs:213` gửi `[otherLabel]`
   mà `otherLabel` trước đó là `undefined` nên `JSON.stringify([undefined])` ra `[null]`. Bản vá
   nhãn vẫn là một lệch có thật, nhưng **gỡ nó ra thì cổng vẫn 150/0**.

## Bẫy liên-lane: hai bản vá đúng, ghép lại thành hỏng (29/12, khi gộp lane xlsx/docx)

Hai lane sửa hai nửa của cùng một đường dữ liệu, mỗi bên đo riêng đều xanh, ghép vào nhau thì vỡ
giao diện quản trị. Không bộ kiểm hợp đồng nào bắt được.

| Nửa | Lane | Việc |
|---|---|---|
| Máy chủ | xlsx/docx (`gate/xlsx-docx`) | Khoá `user` của `/api/auth/me` + `/api/auth/login` đổi từ **bản sao khối phẳng** (15 trường, **có `is_admin`**) sang **`publicUser` thật** của Node (35 trường, **không có `is_admin`**) |
| Giao diện | training (`gate/training`) | Thêm `flatUser()` (`web/src/stores/auth.js:11`) **mở khoá `user` ra** làm người dùng hiện tại |

Ghép lại: `auth.user.is_admin` thành `undefined`. Hậu quả với **chính tài khoản quản trị**:
`nav.js:32` không hiện nhóm menu quản trị, `AppShell.vue:187` in "Cán bộ" thay vì "Quản trị hệ
thống", `BackupsTab.vue:69` / `UsersTab.vue:122` / `UserDrawer.vue:67` khoá thẻ, `UserFormModal.vue:85`
chặn gán vai trò `admin`, `AttachmentsPanel.vue:135` và `CommentsPanel.vue:176` mất quyền xoá.

**Vì sao cổng xanh:** `publicUser` của Node (`server/core/routes.js:41`) thật sự không có `is_admin`
— giao diện cũ của Node suy quyền quản trị từ `perms` chứa `*`. Nên bản của lane xlsx/docx **khớp
Node đúng hơn bản cũ**, và mọi bộ kiểm đều xanh: không bộ nào đọc `is_admin` từ `me.user`. Lỗi chỉ
hiện ở giao diện Vue của chính kho này, thứ cổng hợp đồng không đo.

**Vá:** `auth.rs::pub_user_for_ui` — `publicUser` + đúng một trường thừa `is_admin`. Trường thừa an
toàn: không bộ kiểm nào đòi phản hồi không có trường lạ, và `is_admin` vốn đã nằm ở gốc phản hồi.

**Bài học cho người gộp:** hai nhánh **không đụng độ tệp** vẫn có thể đụng độ **hợp đồng**. Khi một
lane đổi *hình dạng* phản hồi và một lane khác đổi *cách đọc* phản hồi đó, gate xanh của cả hai
không nói lên gì. Phải tự truy: ai đọc khoá này, và sau khi gộp họ còn đọc được không.

### Phép đo mới: `do-khoa-user.ps1` — đóng đúng điểm mù này

Bộ kiểm hợp đồng không thấy được khoá `user`, nên bản vá trên cũng không thể chứng minh bằng cách
chạy lại bộ kiểm. Vì vậy có thêm `platform-rust/scripts/do-khoa-user.ps1` +
`do-khoa-user.mjs`: dựng Node và cổng Rust trên **cùng một CSDL tạm**, đăng nhập **cùng một tài
khoản, cùng một mật khẩu**, rồi liệt kê đường khoá Node có mà Rust thiếu (và ngược lại), cho cả
`login` lẫn `me`, cộng một danh sách cứng các trường **giao diện Vue đọc thẳng**.

Đo ngày 29/12 sau khi gộp và vá (`-NodePort 8493 -RustPort 8494`):

| Chỗ | Node | Rust | Thiếu bên Rust | Thừa bên Rust |
|---|---|---|---|---|
| `login` → khoá `user` | 35 | 36 | **0** | `is_admin` |
| `me` → khoá `user` | 35 | 36 | **0** | `is_admin` |
| `login` → gốc phản hồi | 36 | 44 | **0** | 8 trường phẳng (cố ý, cho giao diện Vue) |
| `me` → gốc phản hồi | 36 | 52 | **0** | 16 trường phẳng (cố ý) |
| trường giao diện cần | — | — | **0/6** | — |

**Điều này bác một câu tôi vừa viết ở đoạn trên.** Tôi đã ghi "`publicUser` của Node có
`must_setup_2fa`, bản Rust không" — suy từ một lần `grep` thô trên hàm `public_user`, không phải từ
phép đo. Phép đo nói **0 đường khoá thiếu**, tức bản Rust có đủ, `must_setup_2fa` bao gồm. Câu đó
sai và đã gỡ. Chú thích trong `web/src/stores/auth.js:41` ("cổng Rust chưa trả cờ `must_setup_2fa`")
cũng đã cũ — giao diện vẫn hỏi `/api/me/security` nên không hỏng, nhưng vòng hỏi thêm đó nay thừa.

**Về con số "36 đường khoá thiếu" của đợt 4:** nay là **0** cho `login` và `me`. Không phải nhờ đếm
lại mà nhờ khoá `user` dùng `publicUser` thật. **Bước 2 của 2FA (`/api/auth/login/2fa`) VẪN CHƯA
đo** — `grep -rln "login/2fa" tests/contract/` vẫn ra 0 tệp, và `do-khoa-user.mjs` cũng chưa chạm
bước đó. Đó là điểm mù còn lại, không được kể vào con số 0 ở trên.

## Đo lại toàn bộ sau khi gộp đợt 4 (29/12, cây `fc6a920`)

Mọi số của đợt 4 đều lấy **trước** lần gộp cuối, mà lần gộp đổi đúng hình dạng `login` + `me` — thứ
mọi bộ kiểm đều đi qua ở bước chuẩn bị. Nên số cũ không còn giá trị cho đến khi đo lại. Mỗi bộ một
lượt chạy, CSDL tạm riêng, cặp cổng riêng:

| Lượt chạy | Đạt | Lỗi |
|---|---|---|
| `core` | 404 | 0 |
| `admin` | 498 | 0 |
| `hrm` | 275 | 0 |
| `citizen` | 206 | 0 |
| `ipm-gpmb` | 228 | 0 |
| `payroll` | 150 | 0 |
| `training` + `recruit-training` | 351 | 0 |
| `attendance` + `timeoff-attendance` | 221 | 0 |
| `requests` + `requests-workflow` | **270** | **0** |
| `docs-esign` | 294 | 0 |
| **Cộng** | **2 897** | **0** |

`docs-esign` thoát 1 nhưng **0 ca lỗi**: `test-events.mjs` chết với mã `3221226505`
(`STATUS_STACK_BUFFER_OVERRUN`, họ lỗi khẳng định của libuv) — lỗi chập chờn của Node đã ghi nhận từ
trước, không phải lỗi bản port.

Hai điều đáng ghi:
- Không bộ nào lệch sau khi khoá `user` đổi hình dạng. Đó là kết quả **đo**, không phải suy luận —
  và chính vì bộ kiểm không nhạy với khoá đó mà hồi quy `is_admin` mới lọt được.
- `attendance` + `timeoff-attendance` 221/0 đo **đúng ngày 29/12**, tức D2 = 30/12 — ngày mà ca "vượt
  số đơn tối đa mỗi tháng" từng hỏng ở cả Node lẫn Rust. Bản vá lịch (`ef93aaf`) đứng vững ngay trong
  điều kiện đã làm nó lộ ra.

**Chưa đo lại trong lượt này:** các bộ ngoài phạm vi đợt 4 (`news-drive-chat`, `tables-automation`,
`meetings`, `assets`…). Chúng không nằm trong danh sách trên và không được kể vào con số 2 897.
