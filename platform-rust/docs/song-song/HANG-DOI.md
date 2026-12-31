# HÀNG ĐỢI CÔNG VIỆC — CloneBase (tự vận hành nhiều AI song song)

> Đây là **nguồn sự thật** để các AI tự lấy việc tiếp theo **mà không cần hỏi ai**. Mỗi AI làm theo
> **lane (làn)** của mình, xong một việc thì theo **GIAO THỨC XONG VIỆC** (bên dưới) rồi tự lấy việc
> kế tiếp trong lane đó. Cập nhật 15/12/2026.

## CHỐT 31/12/2026, commit `e422cf2` — **34 bộ · 0 lỗi · 4827 + 231 = 5058 phép**

> ✅ **Lần đầu chữ “0 lỗi” này ĐÁNG TIN.** Các mốc trước (`84f6d68` → `2ae9042`) đúng về số,
> nhưng đúng nhờ **bảng từng bộ** và **phép cộng tay**, không nhờ cổng kiểm — vì dòng tổng kết
> khi ấy **có thể in “0 bo co loi” trong khi bộ kiểm vừa báo lỗi** (xem mục dưới).

**Số học khớp cả chuỗi:** 4827 − 4825 = 2, *đúng bằng* hai khẳng định mới của `admin`.
Đối chiếu tổng bắt được loại hỏng mà chữ “0 lỗi” không thấy: nếu một bộ **thôi kiểm** thay vì
**báo lỗi**, tổng tụt xuống mà bảng vẫn xanh.

### Lỗi cổng kiểm: báo “0 lỗi” khi ĐANG CÓ LỖI — ĐÃ VÁ ở `e422cf2`

Do tôi (Claude) gây ra ở `84f6d68`, **ngay trong bản vá chống “phép thử không bao giờ chạy”** —
một lỗi hỏng-im-lặng nằm trong bản vá chống hỏng-im-lặng.

| | Trước | Sau |
|---|---|---|
| Bắt mã thoát | đọc `$LASTEXITCODE` ở cuối, **lấy nhầm mã lệnh liệt kê** (luôn 0) | bắt ngay vào `$maChinh` |
| Cờ `-BoQuaCucBo` | **không chuyển tiếp** xuống lượt trong → vô tác dụng | đã chuyển tiếp |

**Hệ quả cũ:** một bộ **có lỗi** mà **không có bước `local`** được tính là ĐẠT ở dòng tổng kết.

**Cách nghiệm thu — phần đáng chép lại hơn cả bản vá:** chạy bộ đang xanh **không chứng minh
được gì**, vì cả bản hỏng lẫn bản vá đều in “0 bo co loi”. Phải cho cơ chế báo lỗi **một lỗi
thật** để báo. Đã dùng một bộ tạm cố ý hỏng (1 phép đạt, 1 phép sai), đo xong thì **xoá**:

| Phép | Kết quả |
|---|---|
| một bộ lẻ | `LỖI 1 đạt 1 lỗi`, mã thoát **1** |
| **một hỏng + một xanh** (đúng kịch bản đã hỏng) | `XONG 2 bo \| **1** bo co loi`, mã thoát **1** |
| chạy kèm `-BoQuaCucBo` | kiểm luôn nửa lỗi chuyển tiếp cờ |

> Chạy **một bộ lẻ là chưa đủ**: dòng tổng kết chỉ in ở lượt ngoài, nên phép thứ hai mới chạm
> đúng chỗ hỏng. Dừng ở phép đầu thì lại tự nhận là xong.

---

## Rà toàn bộ nhánh 31/12 (cuối đêm): **không còn việc lane nào chưa gộp**

Lần rà trước chỉ xem **10 nhánh trên GitHub** và chỉ đối chiếu **theo tiêu đề commit** — tôi đã tự
ghi đó là cách yếu. Lần này xem **cả nhánh nội bộ**, bằng cách chắc hơn.

| Nhánh | Kết luận | Căn cứ |
|---|---|---|
| `nen/a8-mat-khau-nhan-su`, `nen/duong-ghi-2`, `nen/go-dong-cung-4`, `thiet-ke/lark-con-lai` |
 đã gộp hết | `main..<nhánh>` = **0 commit** |
| `origin/nen/kpi-minh-chung` (lane `c19`) | đã gộp trọn | `git merge-base --is-ancestor` = đúng |
| `module/chat` | thừa | `chat.rs` + `0016_chat.sql` **có trên main**; nhánh tụt **394k dòng** |
| `module/workflow` (có commit ghi *"chua build"*) | thừa | cả **4 tệp** của commit WIP
 (`workflow.rs`, `engine.rs`, `fields.rs`, `kit.rs`) **đều có trên main**; nhánh tụt **351k dòng** |
| `kiem/a2-gop-thu`, `nen/a2-quyen-dung-ung-dung`, `local-only/kq-quyen-c28357f`, `backup/*` |
 thừa | cùng kiểu: nội dung đã trên main, nhánh tụt xa |

> ⚠️ **Giới hạn của lần rà này, nói cho rõ:** tôi đã kiểm (a) tệp sản phẩm **có mặt** trên `main`,
> (b) nhánh tụt lại hàng trăm nghìn dòng, (c) từng tệp của commit WIP đều có trên `main`. Tôi
> **chưa** so từng byte bản của nhánh với bản trên `main`. Nhưng vì nhánh tụt xa đến thế, **gộp
> vào sẽ làm thụt lùi `main`**, nên kết luận "đừng gộp" là chắc dù thiếu phép so byte.

> **Không xoá nhánh nào, không gỡ worktree nào** — việc đó để HCTH quyết.

---

## ~~Việc kế tiếp đã ĐO SẴN: port `/api/home/summary`~~ — **XONG, mục này đã lỗi thời**

> ✅ **ĐO LẠI 31/12 (lần thứ hai trong ngày): việc này ĐÃ LÀM XONG TỪ ĐỢT 3 (w6), không phải
> "chưa ai nhận".** Bằng chứng, tự kiểm được:
>
> - `platform-rust/.../src/core_home.rs` phục vụ `GET /api/home/summary` và điều phối đủ
>   **28 phân hệ**; mỗi phân hệ có `<module>/overview.rs` với `summary()` thật, không phải khung rỗng.
> - Đếm thẻ **hai phía, trong đúng thân hàm `summary`**: Node 84 thẻ / 28 phân hệ, Rust khớp
>   **từng phân hệ một** (`docs` 9/9, `payroll` 6/6, `hrm` 5/5, …).
> - Bộ `core` chạy **qua cổng Rust** với `PORTED_CORE=…,home`: **420 đạt · 0 lỗi**, trong đó
>   `core/search-home-test.mjs` kiểm cả cấu trúc khối, **nhãn thẻ cụ thể**, và **không rò** tên bản
>   ghi riêng tư sang người khác.
>
> ⚠️ **Hai cái bẫy đếm, ghi lại để khỏi vấp lần ba:**
> 1. Đếm `"label":` trong `overview.rs` cho Rust **hụt** ở `meetings` (2 thay vì 4): ba thẻ điều kiện
>    nằm trong **vòng lặp** `for (v, label, tone, icon) in [...]`, nên chỉ có một `"label":` ký tự.
> 2. Đếm `label:` trong Node **hụt** ở `attendance` (3 thay vì 4): thẻ đầu viết rút gọn `{ label, value… }`.
>
> 🔁 **Sai của tôi, nói thẳng:** đoạn "đã ĐO SẴN" bên dưới **mô tả việc cần làm, không phải việc còn
> lại**, và tôi đã bê nguyên nó sang bản bàn giao như một sự thật. Đó là **đúng y cái lỗi** đã ghi
> trong `MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md`: tin một bảng tồn đọng thay vì mở mã ra đo. Giữ lại
> nguyên văn đoạn dưới để thấy nó sai ở đâu.

### (giữ nguyên để đối chiếu) Nội dung cũ của mục này

> 🔁 **ĐO LẠI 31/12 (lần đo trước chưa đủ chính xác):**
>
> **Nhỏ hơn tưởng về một mặt:** `dashboard.rs:1115 my_work()` chỉ dùng mảng **`cards`** của mỗi
> khối, và còn **lọc bỏ** thẻ `kind == "info"`. Nó **KHÔNG dùng** các danh sách bản ghi
> (`soon`, `absent`, `todo`…) — vốn là phần truy vấn nặng nhất của mỗi `summary()`. Nên **không
> cần port các danh sách đó**, chỉ cần các thẻ đếm. Việc này cắt đi khoảng một nửa.
>
> **Lớn hơn tưởng về mặt khác:** **27 phân hệ · 84 thẻ** (không phải "28 hàm" chung chung).
> Nhiều nhất: `docs` 9, `payroll` 6, `hrm` 5; rồi `assets`/`gpmb`/`ipm`/`kpi`/`meetings`/
> `onboarding`/`recruit`/`tasks` mỗi cái 4.
>
> ⚠️ **ĐỪNG đếm thẻ bằng mẫu grep hẹp.** Mẫu `^\s+\{ label:` cho ra **11 phân hệ / 22 thẻ** —
> **hụt gần 4 lần**, vì `payroll`, `assets`, `chat`… dựng thẻ bằng `cards.push({…})` hoặc thụt
> lề khác. Đếm `label:` trong cả khối `summary` mới ra số thật. Cùng loại sai với việc ước số
> phép thử bằng cách đếm dòng `ok(` (ước 167, thật 231).
>
> **Điều kiện tiên quyết: ĐÃ CÓ.** Chỉ `requests`, `timeoff`, `workflow` cần logic ủy quyền
> trong `summary`, và Rust đã có (`requests/util.rs:313 principals_for`). Không có gì chặn.
>
> **Vẫn KHÔNG bắt đầu đêm 31/12:** 84 thẻ đều phải khớp **đúng nhãn, liên kết, tông màu** với
> Node mới giữ được hợp đồng. Làm dở thì thẻ hiện **thiếu việc**, mà thiếu việc trông **y hệt**
> "không có việc" — người dùng sẽ tin là mình rảnh. Đây là việc nhiều phiên, không phải việc
> làm nốt trong đêm.


**Trạng thái:** chưa ai nhận. **Kích thước: đã đo, không phải ước.**

Hiện `dashboard.rs:1115 my_work()` gọi sang Node bằng cookie phiên của người xem. Đây là phụ thuộc
Node đáng kể cuối cùng nằm trên đường người dùng nhìn thấy.

**Đo được:** `server/core/routes.js:512 homeSummary()` duyệt **mọi** phân hệ và gọi `m.summary()`.
Có **28 phân hệ** khai hàm đó: `admin assets attendance automation booking chat citizen delegation
docs drive esign goals gpmb hrm ipm kpi meetings news onboarding payroll portal recruit requests
tables tasks timeoff training workflow`.

Nên port = viết lại 28 hàm đếm bên Rust. Mỗi hàm vài truy vấn, **cơ học nhưng không nhỏ**.
**Đừng làm dở**: thiếu một phân hệ thì thẻ hiện thiếu việc, mà thiếu việc thì trông y hệt "không có
việc" — người dùng sẽ tin là mình rảnh.

**Đã kiểm, KHÔNG cần sửa:** đường hiện tại xử lý lỗi đúng. Khi Node không trả lời, `my_work` trả
`None` và handler đặt `my_work_error`; giao diện (`DashboardBoardView.vue`) có dùng, và có phép thử
hợp đồng (`tests/contract/dashboard/api-test.js`). Tức nó **phân biệt được** "không hỏi được" với
"không có việc" — tôi đã tưởng đây là chỗ hở và định vá, kiểm ra thì cả ba tầng đều đúng.

**Gợi ý chia việc:** làm theo nhóm phân hệ đã port sang Rust trước (`PORTED_MODULES`), mỗi đợt vài
phân hệ, và **ghim phép thử trước khi gộp** như lane động cơ công thức đã làm.

---

## CHỐT 31/12/2026, commit `d52bdac` — **34 bộ · 0 lỗi · 4825 + 231 = 5056 phép**

Đã soát **hết ba nhánh bỏ qua** của `run.mjs`; không còn chỗ nào nuốt phép thử trong im lặng:

| Nhánh bỏ qua | Trạng thái |
|---|---|
| `local` khi có `--base` | Vá — cổng tự chạy lượt riêng (**+231**) |
| Chống-trùng theo đường dẫn | Vá — khoá gồm cả `args` (**+6**) |
| `db` mà thiếu `DB_PATH` | Không nổ — `gate-mod.ps1:187` luôn đặt biến; chốt chặn hợp lệ |
| (ngoài ba nhánh) `chiCongRust` báo ĐẠT 0 phép | Vá — chuyển sang khối cảnh báo |

**Số học khớp cả chuỗi:** 4825 − 4819 = 6, *đúng bằng* phần tăng của `docs-esign` (293→299).
Đối chiếu tổng mới bắt được loại hỏng nguy hiểm nhất: nếu một thay đổi làm bộ nào đó **thôi
kiểm** thay vì **báo lỗi**, tổng tụt xuống mà bảng vẫn xanh. Chữ "0 lỗi" một mình không thấy.

**Cách tìm ra lỗ thứ ba đáng chép lại:** hai lỗ đầu tìm được do *tình cờ* (đọc kỹ đầu ra, nhớ ra
ghi chú cũ). Lỗ thứ ba do *hỏi đúng câu*: "`run.mjs` có mấy nhánh bỏ qua, đã xem hết chưa?" —
tìm theo may mắn thì dừng khi hết may; tìm theo danh sách thì dừng khi **hết danh sách**, và
biết là mình đã hết. "Đã soát hết ba nhánh" khác hẳn "chưa thấy thêm lỗ nào".

---

## Mốc đo ĐẦY ĐỦ đầu tiên — 31/12/2026, commit `aa0cb56`

> ✅ **Đo lại trên `62d3208`** (sau khi thêm cờ `chiCongRust` và ghim `--bo`): **34 bộ · 0 lỗi ·
> 4819 phép lượt cổng** — khớp *chính xác*, không hồi quy. Lượt cục bộ còn **6** thay vì 11
> (hết chạy lặp), và **không bộ nào báo "ĐẠT 0 phép"** nữa.
>
> Lượt quét lại này cần thiết: tôi sửa khung kiểm **ba lần** sau mốc đo trên mà chỉ thử 8/34 bộ.
> Sửa khung kiểm là loại sửa nguy hiểm riêng — nếu nó làm một bộ *thôi kiểm*, cái hỏng không báo gì,
> bảng vẫn xanh. Đúng thứ vừa bỏ cả đêm để bịt ở hai chỗ khác.

**34 bộ ĐẠT · 0 lỗi · 4819 phép (lượt cổng) + 231 phép (lượt cục bộ) = 5050 phép.**

Lần đầu con số bao gồm **cả** các bước `local` — trước nay chúng bị bỏ qua trong mọi lượt quét.
Cổng kiểm nay tự chạy lượt riêng cho chúng, không phải nhớ chạy tay.

| Bộ | Lượt cổng | Lượt cục bộ | Thêm |
|---|---:|---:|---:|
| `core` | 404 | 420 | +16 |
| `hrm` | 275 | 294 | +19 |
| `meetings-booking` | 134 | 143 | +9 |
| `payroll` | 150 | **304** | **+154** |
| `requests-workflow` | 174 | 191 | +17 |
| `tasks` | 225 | 241 | +16 |

> ⚠️ **ĐỪNG cộng hai cột.** Lượt cục bộ **chạy lại cả bộ**, nên cộng vào là đếm trùng — lệnh cộng
> thô của tôi ra **7880**, sai. Số đúng là 4819 + phần **chênh** (231). Hai cách đo độc lập (chạy
> tay từng tệp, và lượt quét toàn bộ) cho cùng con số 231, nên nó đáng tin.

> Tôi từng **ước bằng đọc mã** là ~167: sai, vì đếm dòng gọi `ok(`/`eq(` **đếm hụt** — một dòng
> trong vòng lặp sinh nhiều khẳng định. `payroll` ước 69 mà thật là +154. **Đừng ước số phép thử
> bằng cách đếm dòng gọi; chạy nó.**

---

## Mốc đo mới nhất — 31/12/2026 ~05h, commit `2b6b432`

**34 bộ ĐẠT · 0 lỗi · 4819 phép** (mốc trước: 4749 trên `9247f09`).

Bảy lần gộp trong đêm thêm 70 phép. Phép thử Rust: `platform-web` 467/0, `platform-core` 36/0.

> ⚠️ **Nhị phân đo phải CHÍNH LÀ nhị phân dựng từ commit đang đo.** Lượt này tôi suýt sai:
> commit gộp `f86bcf8` thiếu hai bản vá vì tôi quên `git add` sau `merge --no-commit`, nên
> cổng ĐẠT thật nhưng đạt trên mã **không nằm trong commit vừa đẩy**. `2b6b432` vá lại.
> Cùng gốc với bẫy ngược chiều đầu đêm (chạy cổng trên bản dựng cũ rồi suýt đổ lỗi cho lane A6):
> **thứ được đo và thứ được giao phải là một thứ**, và không có gì tự động bảo đảm điều đó.
> Cách kiểm rẻ nhất: nhìn `git status` sau khi đẩy — còn chữ `M` là còn sót.

---

## ✅ MỐC ĐO MỚI NHẤT: 34 bộ ĐẠT, **4749 phép**, trên `9247f09` (31/12, ~02h)

Đo **sau** ba lần gộp đêm 30→31/12 (A7, gỡ đóng cứng đợt 3, đường ghi cấu hình đợt 1), trên bản
`main` **đã dựng lại**. Số phép tăng 4709 → **4749**, đúng phần ba tuyến đó thêm vào.

**34 bộ, 0 bộ có lỗi, 0 lỗi 5xx âm thầm.**

> Cách đo, làm đúng bốn bước kẻo đo ra số vô nghĩa:
> 1. **Dựng lại trước** — cổng chỉ chạy, không dựng (xem mục bên dưới).
> 2. **Hỏi cổng danh sách bộ**, đừng gõ tay. Nhưng `--list` in cả mô tả, nên phải lọc theo dạng
>    tên: `awk '{print $1}' | grep -E '^[a-z][a-z0-9-]*$'`. Lọc thô cho ra 81 "bộ" — đã sai một lần.
> 3. **Truyền mảng PowerShell thật**, không phải chuỗi có dấu phẩy.
> 4. **Đừng cắt đầu ra lúc phóng lệnh** — lọc tệp kết quả sau.

---

## ✅ MỐC ĐO: toàn bộ 34 bộ kiểm ĐẠT trên `35bb66e` (30/12, 23h)

**34 bộ, 0 bộ có lỗi, 4709 phép.** Đo sau 13 lần gộp trong ngày, trên `main` đã **dựng lại**.

| Bộ | Đạt | Bộ | Đạt | Bộ | Đạt |
|---|---:|---|---:|---|---:|
| core | 404 | admin | 143 | assets | 143 |
| attendance | 50 | automation | 125 | citizen | 206 |
| dashboard | 38 | delegation | 38 | docs-esign | 288 |
| drive | 81 | goals | 64 | hrm | 275 |
| ipm-gpmb | 228 | kpi | 65 | kpi-goals | 145 |
| meetings | 55 | meetings-booking | 134 | news-drive-chat | 266 |
| onboarding | 42 | payroll | 150 | portal | 27 |
| recruit-training | 249 | requests | 129 | requests-workflow | 174 |
| tables | 187 | tables-automation | 253 | tables-quyen | 77 |
| tasks | 225 | timeoff-attendance | 171 | training | 102 |
| apps | 55 | dinh-tuyen | 51 | nhan-khuon | 11 |
| **tao-co-quan** | **58** | | | | |

### ⚠️ Lượt quét đầu báo 3 bộ LỖI — và cả ba là lỗi của người đo

Tôi quét ngay sau khi gộp mà **quên dựng lại**. `gate-mod.ps1` chỉ **chạy**, không **dựng**: nó dùng
binary đang nằm trong `target/debug/` của kho mà `-Repo` trỏ tới. Bộ `tao-co-quan` của tuyến A6 chạy
trên `dinh-tuyen.exe` dựng lúc 21:03, trong khi A6 gộp lúc 22:01 — nên nó gọi lệnh `tao`/`xoa` chưa
tồn tại và báo `unable to open database file`.

Dựng lại rồi quét lại: **0 bộ lỗi**. Không bộ nào hỏng thật.

> Nếu không tra dấu thời gian của binary thì đã có một báo cáo nói tuyến A6 hỏng. **Luôn dựng lại**
> trước một lượt quét toàn bộ; `kiem-lane.ps1` tự dựng nên không dính.

---

## 🏢 WAVE 10 (HCTH chốt 29/12) — CLONEBASE LÀ "CÁI BÀN", BÁN ĐƯỢC CHO CƠ QUAN KHÁC

> HCTH chốt hướng: *"Base là cái bàn để bán cho công ty và các cơ quan, còn sản phẩm hiện tại
> bạn thấy chỉ là sản phẩm cấu hình của từng công ty. Phần mềm clone của chúng ta phải là cái
> bàn đa năng để bán được cho các cơ quan khác."*
>
> **Đổi mốc đối chiếu:** KHÔNG lấy 22 app Ban đang dùng làm đích (đó là cấu hình của một
> khách). Lấy **năng lực của cái bàn** làm đích. Chi tiết: `docs/giao-dien/CAI-BAN-DA-DON-VI.md`.

### ✅ Đã xong 29/12 — gỡ danh tính Ban khỏi mã (đúng dù chọn kiến trúc nào)

| Commit | Việc | Cổng kiểm |
|---|---|---|
| `3db880f` | Nơi ký + ký hiệu cơ quan ra thiết lập `org.place` / `org.doc_symbol` | citizen 206/0 |
| `785843f` | Bỏ tên phòng của Ban khỏi **tên vai trò** mặc định (5 chỗ) | gpmb+ipm 228/0 |
| `5a819ac` | Bỏ tên phòng khỏi **21 chỗ** còn lại; grep ra 0 | 3 bộ, 0 lỗi |
| `37892cc` | `LATE_THRESHOLD` đóng cứng → thiết lập `meetings.late_threshold_minutes` | meetings 2 bộ, 0 lỗi |
| `64af5b2` | **Bộ kiểm** `kiem-danh-tinh-co-quan.mjs` khoá lại thành quả | tự thử: bắt đúng |
| `a2a15c9` | **Lý do lưu trữ nhiệm vụ** (Base có, ta thiếu) | workflow 150/0 |

Không commit nào đổi hành vi bản đang chạy: mặc định giữ nguyên giá trị cũ, dữ liệu gieo dùng
`ON CONFLICT DO NOTHING`, migration chỉ `ADD COLUMN`.

**Chạy bộ kiểm trước mỗi lần gộp:**
```
node platform-rust/scripts/kiem-danh-tinh-co-quan.mjs
```
Mốc hiện tại 45 chỗ / 23 tệp. Dọn bớt thì **hạ mốc trong chính tệp script** (nó tự nhắc).

### ✅ HẾT CHẶN — HCTH ĐÃ CHỐT **CÁCH C** (29/12). Đây là hàng việc Phase A.

> Quyết định: [`QUYET-DINH-DA-DON-VI.md`](../giao-dien/QUYET-DINH-DA-DON-VI.md).
> Định hướng: [`BANG-DOI-CHIEU-CUOI.md`](../giao-dien/BANG-DOI-CHIEU-CUOI.md).
> Thứ tự phase: [`PHAN-TICH-PHASE-TIEP-THEO.md`](../giao-dien/PHAN-TICH-PHASE-TIEP-THEO.md) §4.

**Cách C: một mã nguồn, mỗi cơ quan một CSDL riêng** + một **mặt phẳng điều khiển** nhỏ.
Giá đã đo (`docs/giao-dien/SOAT-MOT-CO-QUAN.md`): cách B đòi sửa **4.848 câu SQL**, 246 chỗ
`settings`, 38 khoá duy nhất — sót một câu là cơ quan này đọc được hồ sơ hộ dân của cơ quan kia.
Cách C: **0 câu phải sửa**, và Y4 *không thể vi phạm* vì dữ liệu cơ quan khác không nằm trong
CSDL đang mở.

> ⛔ **KHÔNG thêm cột `tenant_id`/`org_id` vào bất kỳ bảng nào.** Đó là cách B, đã bị loại.
> Hiện toàn kho: **391 bảng, 0 cột `org_id`** — giữ nguyên con số 0 đó.

| # | Việc | Chạm gì | Trạng thái |
|---|---|---|---|
| ~~**A1**~~ | ~~Sổ đăng ký ứng dụng~~ | — | ✅ **ĐÃ CÓ SẴN, không phải dựng** — ghi chú ngay dưới bảng |
| **A2** | **Quyền dùng ứng dụng theo cơ quan** | Hai bảng: *ai được dùng* và *đọc được dữ liệu nào* — **tách đôi từ đầu**, kèm **cả danh sách cho phép lẫn chặn, chặn thắng cho phép** (học từ app availability của Lark) | Sau A1 |
| **A3** | **`parent_role_id` + phạm vi quản lý** cho API vai trò | API vai trò **đã có**; chỉ thêm hai trường. Vai trò con ⊆ vai trò cha | Sau A1 |
| **A4** | **Mặt phẳng điều khiển** — CSDL danh bạ cơ quan + admin tổng + trang tạo cơ quan | CSDL riêng, **không chạm CSDL nghiệp vụ** | Cần trả lời: admin tổng chỉ QUẢN LÝ hay có ĐỌC dữ liệu? (giả định: chỉ quản lý) |
| **A5** | **Bộ định tuyến theo tên miền** → CSDL nào | Tầng lõi | Sau A4 |
| **A6** | **Quy trình tạo cơ quan mới** — CSDL trống → migration → gieo vai trò/quyền → đặt `org.*` → nhập địa bàn riêng | Gồm cả `gpmb/config.rs` đang treo bên dưới | Sau A5 |

> ✅ **A1 ĐÃ XONG SẴN — kiểm 29/12 TRƯỚC KHI DỰNG**, đúng quy tắc *"đọc mã trước khi ghi vào
> danh sách thiếu"*.
>
> | Thứ A1 cần | Đã có ở đâu |
> |---|---|
> | Mã + tên từng phân hệ | `admin.rs:44` `pub(crate) const MODULES: &[(&str, &str)]` — **29 mục** |
> | Phơi ra cho giao diện | `admin/platform.rs:111` — trả JSON kèm `icon`, `guest_allowed`, `handover` |
> | **Nhóm quyền của từng phân hệ** | Bảng `permissions` **đã có cột `module`** (`0001_node_core.sql:20`), và `seed_perms` của mỗi phân hệ ghi thật vào đó (ví dụ `attendance.rs:59` ghi `module = 'attendance'`) |
>
> **Việc thật còn lại của A1 là 0. Bắt đầu thẳng từ A2.**
>
> Đây là lần thứ **bảy** trong hai ngày một thứ đang chạy suýt bị ghi thành thứ phải dựng — nhưng
> lần này **bắt được trước khi viết dòng mã nào**, và chính dòng cảnh báo bên dưới là thứ ngăn lại.

> ⚠️ **A2 cần biết trước:** `users.allowed_modules` đã tồn tại nhưng **chỉ dùng cho tài khoản
> khách** (`account.rs:974` → `rbac::guest_allowed_modules`), và **không có chốt chặn nào ở tầng
> tuyến** cho người dùng thường. Với **cách C**, *"cơ quan này được dùng ứng dụng nào"* là **một
> khoá trong `settings` của chính CSDL đó**, không phải cột trên bảng. **Để trống = bật tất cả**
> ⇒ hành vi không đổi, cổng đối chiếu vẫn xanh.

**Vì sao A đứng trước tất cả:** không có A thì không bán được cho cơ quan thứ hai, bất kể dày bao
nhiêu tính năng. Phase C (bù độ sâu tính năng) **đã bị hạ xuống cuối** — xem biển chỉ hướng ở đầu
[`PHASE-10-KE-HOACH.md`](../giao-dien/PHASE-10-KE-HOACH.md).

## ✅ ĐỢT 1 ĐÃ XONG VÀ ĐÃ GỘP (30/12) — 4 tuyến

Cả bốn đều đã kiểm chứng độc lập (dựng lại từ đúng commit, `-Repo` trỏ vào worktree của nó, không
phải kho chính) rồi mới gộp.

| Tuyến | Kết quả | Số đo đã kiểm lại |
|---|---|---|
| **A2** quyền dùng ứng dụng theo cơ quan | ✅ gộp | `apps` 29/0 (bộ mới) · `core` 404/0 · `automation` 107/0 · `tables-automation` 253/0 |
| **Động cơ công thức** | ✅ gộp | `requests` 120→**129/0** · `requests-workflow` 165→**174/0** (+9 mỗi bộ) |
| **Webhook** (danh sách máy chủ + TLS) | ✅ gộp | `automation` 107→**125/0** (+18) · vá **cả bản Node** nên không sinh lệch |
| **B3** quyền dòng/cột cho `tables` | ✅ gộp | `tables` 187/0 · `tables-automation` 253/0 · `tables-quyen` **77/0** (bộ mới) |

**Ba điều học được, đã sửa vào bản giao việc chung:**

1. `gate-mod.ps1` mặc định `-Repo` là **kho chính** ⇒ chạy từ worktree mà quên cờ thì **đo mã chưa
   sửa**, và cổng vẫn xanh. Cả ba lane đều báo chỗ này.
2. Phải dựng bằng **`build.ps1`**, không `cargo build` thẳng — worktree mới sẽ gãy ở `dlltool.exe`.
3. **Cổng Rust xanh không thay được bản Node đối chứng.** Một phép thử của phiên điều phối lọt qua
   `ac46f23` vì chỉ chạy bản Rust; `-NodeControl` bắt được. Nay `automation` Rust 125/0, Node 108/0.

> **Một báo cáo bị bác bỏ, đúng cách:** lane công thức kiểm lại và kết luận **`avg()` chia 0 KHÔNG
> xảy ra được** — điều phiên đo Service báo trước đó là **sai**. Nó kiểm trước rồi mới quyết không
> vá, thay vì vá mù theo báo cáo.

---

## 🧮 ĐừNG GÕ TAY DANH SÁCH BỘ KIỂM — hỏi cổng

Số bộ kiểm **đổi theo từng tuyến được gộp**. Ngày 30/12 nó đi từ 31 → 32 (`nhan-khuon`) → **33**
(`dinh-tuyen`). Trong cùng một ngày đã có ba con số khác nhau được nói ra, và cả ba đều từng đúng.

Một lượt quét gõ tay danh sách sẽ **bỏ sót bộ mới mà vẫn báo "tất cả ĐẠT"** — tự tin giả, thứ nguy hiểm hơn
một bộ báo đỏ. Lấy danh sách từ chính cổng:

```powershell
node tests\contract\run.mjs --list
```

Mỗi thư mục có `suite.json` là một bộ; `tests/contract/lib/` không phải bộ.

> Đã kiểm lại lượt quét chiều 30/12: truyền 27 tên, nở ra **32 bộ** — đủ tất cả trừ `dinh-tuyen`,
> bộ lúc đó chưa tồn tại. Nên lần đó không bỏ sót gì. Nhưng đó là may, không phải do cách làm đúng.

---

## ⚠️ ĐIỂM MÙ CỦA CỔNG KIỂM — đọc trước khi tin một con số xanh

`tests/contract/run.mjs:190`: bước có cờ `step.local` bị **bỏ qua** khi truyền `--base`. Cổng
**luôn** truyền `--base`. Nên **7 bộ** có tệp thử chưa bao giờ chạy qua cổng:

| Bộ | Cổng đếm | Tự dựng máy chủ đếm | Chênh |
|---|---|---|---|
| `payroll` | 150 | **304** | **+154** — hơn một nửa chưa từng chạy |
| `core` | 404 | 420 | +16 |
| `hrm` | 275 | 294 | +19 |
| `requests-workflow` | 174 | 204 | +30 |
| `tasks` | 225 | 241 | +16 |
| `docs-esign` | 288 | 294 | +6 |
| `meetings-booking` | 134 | 143 | +9 |

Chạy chúng: `node tests/contract/run.mjs <bộ>` **không** `--base`, đặt `DATA_DIR` vào thư mục tạm.
Đã chạy ngày 30/12: **1895 đạt / 5 lỗi**.

**Năm lỗi ấy KHÔNG phải lỗi.** Chúng ở `api-test.mjs:600–633`, thử bước quy trình
`config: { mode: 'parallel' }` và trường `holders`. Đã tra mã: bản Node **không có cả hai thứ đó** —
`grep holders server/modules/workflow/*.js` ra **rỗng**, và `parallel` duy nhất trong Node là enum
`sign_order` ở `extras.js:444`, không liên quan. Nên đây là **tính năng chỉ bản Rust có** (chỗ thứ
sáu Rust đi trước Node), và phép thử ấy **đương nhiên** đỏ khi chạy với Node. Bản Rust qua hết.

> ⚠️ **Đừng "sửa Rust cho khớp Node" ở chỗ này.** Cũng đừng sửa Node để chạy theo — Node đang được
> thay dần. Việc đúng là làm cho cờ *"chỉ cổng Rust"* thành thật: hiện nó **chỉ là chữ trong tiêu đề**
> `suite.json` (xem `tests/contract/apps/suite.json`), `run.mjs` **không hề đọc**. Cần thêm cờ cho
> bước/bộ và cho `gate-mod.ps1` báo cho `run.mjs` biết lượt này là bản đối chứng.
> **Chưa làm vì `gate-mod.ps1` là đường kiểm chung của mọi lane — đợi các lane đợt 2 gộp xong.**
Lưu ý thêm: `core` ghi nhật ký **lỗi 500** ở `POST /api/files` và `PUT /api/me/profile` dù phép thử
vẫn đạt — chưa ai truy.

---

## ✅ ĐỢT 2 (30/12) — bốn lane đã xong, hai đã gộp

| Tuyến | Trạng thái | Số đã kiểm lại (độc lập, `-Repo` trỏ worktree) |
|---|---|---|
| **A4** đường ghi cấu hình phân hệ theo cơ quan | ✅ **gộp** `fa945db` | `apps` **55/0** (29+26) · `core` 404/0 · `admin` 94/0 |
| **A3** vai trò cha + phạm vi quản lý | ✅ **gộp** `f2f739b` | `admin` **143/0** (94+49) · `core` 404/0 (Node 401/0) · `apps` 55/0 |
| **B1+B2** nhân khuôn cấu hình | ✅ **đã về đích** `c0177b2` | lane báo: `nhan-khuon` 11/0 · `citizen` 206/0 · `kpi` 56/0 · `kpi-goals` 145/0 · `meetings` 55/0 |
| Gộp hai bản động cơ công thức | ✅ **đã về đích** `5c95b00` | `main` đã có `formula_kit.rs`; nhánh `nen/gop-dong-co-cong-thuc` **thừa** (xem ghi chú dưới bảng) |
| Thiết kế (Antigravity) | ✅ gộp nhiều lượt | 5 mockup + 4 tài liệu đo |

> **Hàng đợi từng nói sai về chính mình — 31/12 ~05h.** Dòng "Gộp hai bản động cơ công thức" ghi
> *chờ kiểm*, nên tôi định đo rồi gộp. Kiểm ra `main` **đã có** `formula_kit.rs` và đã có commit cùng
> nội dung (`5c95b00`): việc này về đích qua nhánh khác từ trước. Nhánh `nen/gop-dong-co-cong-thuc`
> còn **lạc hậu 239 tệp** so với `main`, gộp vào không thêm gì.
>
> Bài học: **một dòng trạng thái cũ sai nguy hiểm hơn một dòng trống** — nó sai khiến người sau làm
> lại việc đã xong, hoặc tệ hơn, gộp một nhánh lạc hậu. Trước khi làm theo dòng "chờ kiểm" nào,
> kiểm `main` đã có thứ đó chưa: `git cat-file -e main:<tệp>` và `git log --grep` theo tiêu đề commit.
>
### 10 nhánh còn trên GitHub đều THỪA — rà ngày 31/12 ~05h

Sau khi phát hiện hai dòng trạng thái cũ sai, tôi rà **cả mười** nhánh chưa gộp:
`kb-cong-duyet`, `tables-quyen-dong-cot`, `a2-quyen-dung-ung-dung`, `a3-vai-tro-phan-cap`,
`a4-duong-ghi-cau-hinh`, `a5-dinh-tuyen-ten-mien`, `dong-co-cong-thuc`, `gop-dong-co-cong-thuc`,
`nhan-khuon-cau-hinh`, `webhook-allowlist-tls`.

**Mọi commit chưa gộp của cả mười nhánh đều có tiêu đề nằm trên `main`.** Việc của chúng đã về đích
qua SHA khác (rebase/commit lại). Các nhánh còn lạc hậu 94–122 tệp so với `main`.

> ⚠️ **Giới hạn của phép kiểm này:** tôi đối chiếu bằng **tiêu đề commit**, không phải so từng byte.
> Một lane có thể sửa nội dung mà giữ nguyên tiêu đề. Nếu nghi một phần việc cụ thể bị sót, kiểm
> thẳng tệp đó: `git diff main origin/<nhánh> -- <đường dẫn tệp>`. Đừng suy từ bảng này ra
> "chắc chắn không sót gì".

**Chưa xoá nhánh nào** — xoá nhánh từ xa là việc không đảo ngược, để HCTH quyết.

> **Vì sao rà:** dòng *chờ kiểm* của động cơ công thức và dòng *đang kiểm* của B1+B2 đều đã cũ.
> Hai dòng sai liên tiếp là **mẫu hình**, không phải ngẫu nhiên — nên tôi rà hết thay vì sửa hai dòng.

> Tôi cũng suýt bỏ qua theo chiều ngược lại: đã tự nhủ "10 nhánh cũ chắc đã có quyết định giữ" mà
> **chưa đọc** — một giả định y như 5 lần suýt sai khác trong đêm. Đọc mới biết dòng này nói *chờ kiểm*.

**Hai lỗi bộ kiểm đã vá** (`c5cb489`, lane A3 phát hiện nhưng không sở hữu tệp):
bộ `apps` làm **sập libuv** khi chạy đối chứng trên Node — nay ra `0/0 ĐẠT`; và
`notifications.mjs` **chập chờn** vì đo trước khi thông báo kịp ghi — nay `mention()` chờ.

---

## 🏃 ĐỢT 3 ĐANG CHẠY (30/12) — ĐỪNG LÀM TRÙNG

| Tuyến | Nhánh | Worktree | Cổng |
|---|---|---|---|
| **A5** tên miền nào → CSDL nào | `nen/a5-dinh-tuyen-ten-mien` | `wt\a5-ten-mien` | 7601/7602 |
| Cổng duyệt bài tri thức (`news_kb`) | `module/kb-cong-duyet` | `wt\kb-duyet` | 7671/7672 |
| Thiết kế: đo nốt Base + `bitable` của Lark | `thiet-ke/lark-con-lai` | `wt\thiet-ke` | — |

> **A6 (tạo cơ quan mới) phụ thuộc A5** — đừng bắt đầu khi A5 chưa gộp.
> Bản giao việc: `D:\code banqlda\giao-viec-terminal\11-A6-TAO-CO-QUAN-MOI.md`.

### Hai phát hiện đổi hẳn bản giao việc, đọc trước khi nhận A5/A6

1. **A5 có ba cách, không phải hai.** `st.pg` dùng **599 lần** trong 28 tệp, **569 handler** nhận
   `State(st)` ⇒ cách "một pool chọn theo yêu cầu" đòi sửa 599 chỗ, quên một chỗ là **rò sang cơ
   quan khác**. Nhưng router dựng nội tuyến ở `main.rs:410–577` rồi `.with_state(state)`: tách khối
   đó thành hàm là được **mỗi cơ quan một Router riêng trong cùng tiến trình**, handler **không sửa
   dòng nào**. Đo rồi mới chốt.
2. **A6 vướng con gà–quả trứng:** cơ quan vừa tạo **chưa có SMTP** nên không gửi nổi liên kết đặt
   mật khẩu cho chính admin đầu tiên của nó. Lane thiết kế phát hiện khi dựng mockup. Ba đường xử
   lý đã ghi trong bản giao việc A6.


## ✅ DỌN 14 LỖI CONTRACT "CÓ SẴN" VỀ 0 (25/12, nhánh `fix/loi-co-san`)
> **Mốc mới:** `node tests/contract/run.mjs -j 2` — **29 bộ: 4289 đạt / 0 lỗi** (trước: 4273/14). Mốc trở lại
> "0 hỏng" để lỗi thứ 15 không còn lọt. Mốc Rust GIỮ nguyên (`cargo test` không đổi — không sửa tệp `.rs` nào).
> 14 ca đã xử (phân loại a/b/c theo nhiệm vụ 19):
> - **admin "tên sao lưu lạ: 400" (a — lỗi Node):** `safeName` ở `server/core/backup.js` nhận "khac" là tên hợp
>   lệ rồi báo 404; Rust `valid_backup_name` đã đúng (bắt buộc tiền tố `backup-`). Siết Node cho khớp: tên không
>   bắt đầu bằng `backup-` → 400 (khác với tên đúng dạng nhưng không tồn tại → 404).
> - **assets `GET /api/assets/moves` 500 (a — lỗi Node):** `visibleWhere` ghép WHERE thiếu một `)` (SQLite báo
>   "near ORDER: syntax error") nên tuyến đổ 500 với MỌI người không phải admin → 2 ca "Biến động của tôi" /
>   "theo quyền xem". Bỏ dấu `(` thừa ở đầu (nhóm ngoài đã do `(${where})` tạo). assets chỉ có ở Node (proxy),
>   không đụng Rust.
> - **timeoff-attendance 11 ca nghỉ theo giờ (b — ca/kỳ vọng sai):** `isWk` của bộ test chỉ loại cuối tuần, LỆCH
>   với `calendar.isWorkingDay` của máy chủ (loại cả ngày lễ). Chạy sát ngày lễ (25/12 → `nextWork` lần 5 rơi
>   đúng 01/01 Tết Dương lịch đã seed) nên chọn nhầm ngày lễ, máy chủ TỪ CHỐI nghỉ theo giờ ngày đó → 11 ca (gồm
>   2 ca in .docx phụ thuộc đơn `H1`). Sửa: nạp `/api/admin/holidays` vào tập `HOLIDAYS`, `isWk` loại luôn ngày lễ
>   cho KHỚP máy chủ. Không đổi hành vi máy chủ — Node và Rust đều đúng, đều từ chối nghỉ theo giờ vào ngày lễ.
> - **2 lỗ của bản Node (mục 3 — SIẾT, sửa ở cả Node lẫn Rust cho khớp):**
>   - *hr đổi được email tài khoản quản trị* (đường leo thang quyền — ưu tiên cao nhất): Rust `user_update` đã
>     chặn sẵn (hằng `GUARDED`); siết Node PUT `/api/admin/users/:id` — người không phải quản trị hệ thống không
>     được đổi `username/email/expires_at/account_type` của tài khoản quản trị → 403. Nay hai bên cùng trả 403.
>   - *khai báo hàng loạt nhận ngày không có thật*: `/holidays/bulk` của Node nhận `2040-02-30` (JS cuộn sang
>     01/03 rồi ghi vào CSDL); Rust `valid_date` đã đúng. Thêm kiểm khứ hồi `ymd(parseD(date)) === date` cho Node
>     (giống `/holidays/copy`) → loại ngày giả thành 1 lỗi. Hai bên cùng loại đúng ngày giả.
>   - Hai ca `knownIssue` tương ứng đã chuyển thành phép kiểm thường (bug hết, đúng gợi ý in ra của khung test).
> - **Ngoại lệ CÓ CHỦ Ý giữ nguyên:** `knownIssue('đăng nhập không được ghi vào login_history')` — Node đã ghi
>   nhưng cổng Rust (`auth.rs`, lane Nền) chưa ghi; để nguyên `knownIssue` để chạy `CONTRACT_STRICT=1` xuyên cổng
>   Rust vẫn báo đúng. Việc này của **lane Nền**, không thuộc phạm vi nhiệm vụ 19.

## 🔐 WAVE 8.7 (Nền, 24/12) — RÀ + VÁ RÒ DỮ LIỆU CÁ NHÂN / PHÂN QUYỀN TOÀN HỆ THỐNG
> HCTH giao "làm sao cho tối ưu nhất" + "chia 8 agent chạy song song". Sau khi 8.6 lộ lỗi rò PII ở citizen, Nền
> rà **toàn bộ 29 phân hệ** theo mẫu lỗi đó thay vì port thêm. 8 agent RÀ (chỉ đọc, thử thật trên hệ thống thử
> bằng 4–7 tài khoản vai trò khác nhau) → agent VÁ mỗi phân hệ một nhánh, tệp không trùng, sửa **cả Node lẫn
> Rust** → Nền build/test/tái kiểm tập trung. Đợt 1 đã push `main` (`674b001`, 72 tệp) và live chạy bản này.
>
> **ĐỢT 1 — đã vá và tái kiểm**
> - **Cổng (gốc chung, nặng nhất):** biến thể đường dẫn `/API/…`, dấu `/` cuối, `//`, `./`, `%2e`, `%2f` không
>   khớp tuyến Rust ⇒ rơi `fallback` xuống Node; Express mặc định không phân biệt hoa thường ⇒ chạy handler Node
>   cũ, **vượt mọi bản vá phía Rust**. Nay `proxy.rs::is_api_path_variant` trả 404, Node bật
>   `case sensitive routing` + `Router({caseSensitive, strict})`. Ngoại lệ có chủ ý: `/api/public/<m>/` (trang
>   tra cứu công khai) giữ dấu `/` cuối. `/_internal` chặn không phân biệt hoa thường.
> - **Đăng nhập qua Rust** (`auth.rs`): tài khoản bật 2FA từng được mở phiên ngay sau mật khẩu → nay trả
>   `{twofa_required, challenge}` (ghi `login_challenges`), bước 2 do Node `/api/auth/login/2fa` xử lý. Thêm
>   `account_state` + `gate_decision`: tài khoản khách chỉ vào phân hệ được cấp + lõi, mật khẩu tạm → 403
>   `MUST_CHANGE_PASSWORD`, vai trò bắt buộc 2FA → 403 `MUST_SETUP_2FA`, tài khoản hết hạn → vô hiệu hóa + hủy
>   phiên, tài khoản dịch vụ không đăng nhập bằng mật khẩu; ghi `login_history` + audit `auth.login[_failed]`.
>   Cổng chỉ áp cho tuyến Rust sở hữu (`MatchedPath`); tuyến rơi xuống Node thì Node tự áp. `rbac::load_user`
>   lọc quyền của khách. Node `verifyPassword` đọc được băm `$argon2id$` của Rust (có vectơ đối chiếu hai chiều).
>   `/ui`: màn đăng nhập có bước mã 6 số / mã dự phòng và bước đổi mật khẩu lần đầu.
> - **Lõi tệp/bình luận (Node):** `canViewFile` theo thực thể (bản quét đơn tố cáo không còn tải được bởi người
>   không xem được danh tính); `canDeleteFile` của thực thể quyết định **trước** quyền `*` (admin không còn xóa
>   được tệp đang trình ký, tệp kênh riêng, tệp bảng riêng…); nhật ký không ghi tên tệp; người theo dõi bình luận
>   lọc theo quyền xem.
> - **citizen** (6 lỗ): gỡ cờ bí mật cần quyền xem danh tính; tệp / liên kết đơn trùng / lượt tiếp của đơn tố cáo
>   che theo danh tính; so khớp CCCD chỉ cho người tiếp nhận; tìm kiếm chuyển sang `POST …/search` (hết PII trên URL).
> - **gpmb** (5): danh sách cột cho phép (`CASE_OPEN_COLS`/`CASE_MONEY_COLS`) thay "sao hàng rồi che"; Node che
>   như Rust; tìm theo tên chủ sử dụng chỉ trong phạm vi Tổ được xem.
> - **recruit** (2): thành viên hội đồng nhận 21 trường cho phép; điểm vòng ẩn tới khi công bố kết quả.
> - **hrm / portal / news / admin** (8): thẻ nhân sự tôn trọng cờ ẩn; quyết định chỉ kèm 5 trường người nhận;
>   yêu cầu đổi thông tin người phụ thuộc/giấy tờ che với người không có quyền; `admin/users` chỉ trả trường bảo
>   mật cho `admin.users.manage`.
> - **ipm** (6): thực thể hợp đồng/gói thầu của Node khớp Rust (admin `*` không tự xem số tiền); nhắc bảo lãnh
>   chỉ gửi người có `ipm.finance`.
> - **goals / kpi**: không gắn hay dò được mục tiêu cha không xem được, chủ mục tiêu cha gỡ được mục con; KPI che
>   nhóm < 5 người, xác nhận vi phạm phải khớp người, `form-of` theo phạm vi.
> - **payroll, attendance, timeoff, onboarding, training**: rà không thấy lỗ đọc chéo.
>
> **Kiểm đợt 1:** `cargo test` 23 + 249 đạt · GATE Node↔Rust 18 phân hệ đạt (chat 84/85 = nhiễu màu kênh đã
> biết) · `kiem-tuyen-gateway.mjs` sạch · contract Node 29 bộ: 4182 đạt / 11 lỗi **có sẵn ở HEAD** (admin "tên
> sao lưu lạ", assets `GET /api/assets/moves` 500 trên Node, 8 ca nghỉ bù) · script tái kiểm 42/42 trên cả hai
> cổng + 47/47 cho lõi xác thực · quét 631 đường dẫn 0×5xx · bấm thử trình duyệt màn đăng nhập `/ui`.
>
> **Quyết định Nền tự chọn (HCTH xem lại nếu cần):** khu phố/phường của hồ sơ GPMB vẫn công khai nội bộ; hội
> đồng tuyển dụng giữ ngày sinh/giới tính, mất ghi chú nội bộ; `/api/citizen/projects` trả rỗng cho người ngoài;
> ngưỡng nhóm nhỏ KPI = 5; chủ mục tiêu cha gỡ được mọi mục con trực tiếp; tên tệp không còn trong nhật ký.
>
> **CHỜ HCTH QUYẾT (Nền không tự làm):**
> 1. Admin `*` có nên thỏa `view_all` ở docs / requests / drive / tasks / meetings / chat không (hiện có — trái
>    tinh thần "admin không vượt thực thể"; `tables` đã chặt và là mẫu đúng). Đổi sẽ ảnh hưởng nhiều phép kiểm.
> 2. `INTERNAL_EVENT_SECRET` trong `platform-rust/.env` là chuỗi dễ đoán → nên thay bằng ≥ 32 byte ngẫu nhiên.
> 3. Nhật ký cũ (`audit_logs.data`) còn PII hồ sơ nhân sự; có dọn không.
> 4. Tệp của thực thể `user` (ảnh/giấy tờ hồ sơ) đang mở cho mọi người đăng nhập, kể cả khách.
> 5. Tên loại nghỉ (ốm, thai sản) hiện toàn cơ quan; người nhận bàn giao thấy trọn đơn nghỉ.
> 6. Cán bộ xử lý đính tệp vào đơn tố cáo bí mật rồi không xem lại được tệp đó (hệ quả của việc che danh tính).
> 7. Nút "gỡ mục tiêu con" chưa có trên giao diện (API đã có: `PUT /api/goals/{id}` `detach_children`).
> 8. 11 lỗi contract có sẵn trên bản Node (không do 8.7): assets `moves`, nghỉ bù, tên sao lưu.
>
> **BÀI HỌC:** (1) mọi bản vá quyền phải thử cả biến thể đường dẫn và gọi thẳng Node; (2) Node còn phục vụ tuyến
> nào thì phải chặt như Rust ở tuyến đó; (3) trả danh sách trường cho phép; (4) rà đủ kênh vòng: tệp, xuất file,
> thông báo, nhật ký, tìm kiếm, liên kết, lời lỗi, `warnings[]`, lịch sử; (5) chạy live từ bản sao exe
> (`target\live\`) để build không bị khóa; (6) phân biệt lỗi có sẵn bằng worktree `HEAD` tạm.

### 🔐 WAVE 8.7 — ĐỢT 2 (24/12 chiều): QUYỀN THEO BẢN GHI ở docs / esign / requests / drive / chat / meetings / tasks / tables + lõi

> Rà riêng "quyền theo từng bản ghi" (admin `*`, quyền sót, kênh vòng) trên 8 phân hệ + lõi bình luận/tệp, rồi vá ở
> **cả Node lẫn Rust**. `tables` là mẫu đúng (so khớp đúng chuỗi `tables.manage_all`, `*` không thỏa).
>
> - **esign** — ES-1 (CAO): hồ sơ ký có nguồn là văn bản đến/đi **mật** thì `esign.view_all`/`*` không áp dụng; chỉ
>   người trình, người ký, người theo dõi xem (chi tiết, biên bản, tệp, bình luận, danh sách, đếm, `by-source`, tìm
>   kiếm). ES-2: admin không còn sửa người theo dõi / nhắc ký / tạo hồ sơ thay thế cho hồ sơ người khác (thu hồi +
>   "hoàn tất lại" giữ, có nhật ký). ES-3: xác minh theo mã — người không được xem chỉ thấy mã + trạng thái. Nhật
>   ký esign không còn tiêu đề hồ sơ.
> - **docs** — DOC-1 hồ sơ lưu trữ che trích yếu/ký hiệu văn bản không được xem; DOC-2 `reply_to`/`reply_outgoing`
>   chỉ còn `{id, can_view:false}`; DOC-3 gợi ý cơ quan theo văn bản được xem; DOC-4 admin không ký nháy/trả lại
>   thay; DOC-5 phiếu giữ số **mật**: `*` không xem/duyệt/hủy/dùng, danh sách che trích yếu; **khóa xóa** văn bản đi/
>   đến đang là nguồn hồ sơ ký chờ ký + tệp nguồn (kể cả admin); chỉ đạo văn bản mật: mô tả việc + thông báo dùng
>   dòng trung tính. **Bổ sung khi kiểm xuyên cổng:** bản Rust bỏ qua `file_ids` lúc vào sổ/tạo dự thảo ⇒ bản quét
>   văn bản mật nằm lại dạng "tệp chưa gắn" (người tải + admin mở được bản gốc qua `/api/files`). Đã port
>   `attach_files` (incoming/outgoing create, sign, issue, internal create/update) + chuyển `*_mat` ngay.
> - **requests / workflow** — R-1 thao tác hàng loạt không lộ mã/tiêu đề phiếu không xem được; R-2 liên kết tới
>   đích bị ẩn trả `code:null`; R-3 (lõi) tác giả bình luận mất quyền xem thì không sửa được nữa.
> - **drive** — D-1 lời lỗi không chứa tên mục; D-2 quyền thùng rác (xem/khôi phục/xóa hẳn) theo quyền **hiện tại**.
> - **chat** — C1 (CAO): `chat.manage_all`/`*` không tự thêm mình/người khác vào kênh riêng tư, không đổi
>   `auto_scope`, không quản lý webhook của kênh mình không ở trong.
> - **meetings** — cảnh báo trùng lịch/phòng che tiêu đề + id cuộc họp không được xem ("Lịch khác"/"Đã có lịch");
>   lịch sử + `conclusion_notice` không lộ kết luận khi chưa được xem; `/stats` che tiêu đề.
> - **tasks** — T-2 mẫu dự án theo quyền dự án nguồn (404); T-3 bulk không lộ tiêu đề; T-4 CSV không lộ trường tùy
>   biến; T-5 `section_id` phải thuộc dự án của việc; T-6 việc lặp không gắn/không lộ tên dự án không xem được.
> - **tables** — B-2 nhật ký chỉ còn loại thao tác + id; B-3 nhãn liên kết bị che trong lịch sử/ô tìm/xuất/tìm kiếm
>   toàn cục khi mất quyền bảng nguồn; B-4 biểu mẫu công khai (Rust) có giới hạn tệp/trường như Node.
> - **lõi** — admin `*` chỉ xóa bình luận ở thực thể mình xem được; nhật ký bình luận chỉ ghi `#id`.
>
> **Kiểm đợt 2:** `cargo test` 23 + 285 đạt · GATE Node↔Rust **18/18** (chat 89/89, esign 39/39, docs 64/64, requests
> 34/34) · contract Node 29 bộ **4276 đạt / 11 lỗi có sẵn** (như đợt 1; +94 phép kiểm mới) · contract **xuyên cổng
> Rust** (`--base`, CSDL trống, script `platform-rust/scripts/gate-contract.mjs`): drive 81/0, meetings 55/0,
> meetings-booking 134/0, tasks 225/0, tables-automation 253/0, news-drive-chat 240/2, requests 116/1,
> requests-workflow 143/7, core 13/7 — **mọi lỗi còn lại trùng khít với lượt đối chứng trên mã trước đợt 2** ·
> script tái kiểm đợt 2: 71/71 trên cả cổng Rust và Node; đợt 1 vẫn 42/42 + 47/47 · quét 633 đường dẫn 0×5xx ·
> `kiem-tuyen-gateway.mjs` sạch.
>
> **Quyết định Nền tự chọn đợt 2:** ES-1 chỉ siết quyền XEM (không chặn tạo hồ sơ ký từ văn bản mật); admin giữ
> "thu hồi" hồ sơ ký thường làm lối thoát có nhật ký, nhưng không thu hồi được hồ sơ nguồn mật; kênh chat "riêng
> tư" gồm cả kênh theo phòng/vai trò; thùng rác drive cần quyền "sửa" hiện tại; phiếu giữ số mật vẫn hiện dòng
> (số, người yêu cầu) để đối chiếu sổ; thông báo chỉ đạo văn bản mật trung tính với mọi người nhận.
>
> **CHỜ HCTH QUYẾT (bổ sung):**
> 9. `canDirect`: admin vẫn cho ý kiến chỉ đạo thay lãnh đạo (cùng kiểu DOC-4).
> 10. Nhật ký `audit.log` của docs (tạo/sửa văn bản mật) còn trích yếu/ký hiệu; lịch sử hồ sơ lưu trữ còn nhãn.
> 11. `/api/automation/sample` lấy bản ghi thật mới nhất làm dữ liệu mẫu (người có `automation.manage` thấy tiêu
>     đề văn bản/đơn nghỉ); `publicApi.getRecord` của tables trả nhãn liên kết không kiểm quyền cho module khác.
> 12. Webhook chat cũ do người ngoài kênh tạo trước đợt vá: rà bảng `chat_webhooks`.
> 13. Chuỗi họp lặp vẫn trả `conflict_meeting_id/start/end`; biên bản họp (`minutes`) ai xem được.
> 14. Phiếu giữ số mật cần ít nhất một người có ĐÚNG quyền `docs.outgoing.issue`/`docs.internal.issue` (không
>     phải `*`) thì mới duyệt được — kiểm lại phân quyền văn thư trên CSDL thật.
>
> **LỆCH CHỨC NĂNG Rust↔Node CÒN LẠI (không phải rò dữ liệu, có từ trước 8.7 — việc kế cho lane Module):**
> - **docs (Rust):** chưa kiểm giá trị trường tùy chỉnh ngoài danh sách, lọc theo nhãn/trường tùy chỉnh, tìm toàn
>   văn theo nhãn, xuất Excel, `secret_until` mặc định +10/20/30 năm + `secret_marks`, gợi ý số kế tiếp; `amend`
>   chưa gắn `file_ids`. Vì vậy bộ `docs-esign` xuyên cổng dừng sớm (trên Node đạt 294/0).
> - **esign (Rust):** bước "Cấp số, ngày ban hành" (đóng số vào PDF) chưa port.
> - **requests-workflow / news-drive-chat / core xuyên cổng:** xuất Excel báo cáo theo nhóm, vài quyền "quản lý quy
>   trình", tìm trong nội dung tệp Word/PDF, `/api/groups` cho người quản lý nhóm, xuất `.xlsx` (`as=xlsx`).
> - **Đăng nhập cổng Rust trả dạng phẳng** (`{id, username, perms…}`), Node trả `{user, nav}` — thư viện kiểm thử
>   của tasks / tables-automation / docs-esign đã sửa để nhận cả hai; các bộ khác còn đọc `data.user`.
>
> **BÀI HỌC ĐỢT 2:** (7) GATE rust-anything chạy trên CSDL trống nên gần như không chạm nhánh quyền — phải chạy thêm
> **contract `--base` xuyên cổng** trên CSDL trống (mỗi phân hệ một thư mục dữ liệu) và **đối chứng với mã HEAD**
> để tách lỗi có sẵn; (8) "CHƯA port" ghi trong chú thích đầu tệp có thể là lỗ bảo mật (tệp không gắn = không ai
> kiểm quyền) — rà lại các chú thích đó; (9) nhật ký hệ thống là kênh vòng: chỉ ghi loại thao tác + id.

## 🔧 WAVE 8.6 (Nền, 24/12) — HỆ THỐNG THẬT CHẠY ĐƯỢC: CSDL "Rust-first" + CSP + UI 5 phân hệ vỏ
> HCTH giao "làm gì tối ưu nhất cứ làm". Thay vì port thêm, Nền **dựng lại hệ thống live rồi kiểm từ đầu
> đến cuối** — lộ ra 4 lỗi mà GATE không thấy. Đã sửa + push `main` (`37dd0ae`, gồm merge UI `339b8e3`);
> tiếp đó nối UI thật 5 phân hệ + vá rò PII citizen (`f513540`).
>
> **PHÁT HIỆN GỐC — `data/app.db` là CSDL "Rust-first":** Node mới áp đúng migration lõi đầu tiên (+ news),
> phần còn lại do cổng Rust dựng. Hệ quả: (a) **Node worker KHÔNG khởi động được** (`duplicate column name:
> manager_id`) ⇒ từ 8.4 thực tế chưa từng có worker nền (SSE/mail/scheduler) trên CSDL thật; (b) thiếu 11 bảng
> lõi + `notifications.action` (≈30 phân hệ chèn thông báo có cột này) + 8 cột khác ⇒ nhiều tuyến native 500;
> (c) CSDL trống hoàn toàn còn thiếu thêm `settings/audit_logs/notifications/files` ⇒ cổng Rust không tự
> khởi động nổi. **GATE không bắt được vì CSDL kiểm thử luôn do Node dựng trước.**
> - `0035_node_core_parity.sql`: bù **15 bảng lõi + 9 cột + 28 chỉ mục**, DDL sao y lược đồ Node, idempotent,
>   không dữ liệu. Sinh bằng cách so `sqlite_master` của CSDL thuần-Rust với CSDL Node-first → **0 bảng/cột lệch**.
> - `server/core/db.js`: `migrate()` chịu lỗi "duplicate column / already exists" (áp từng câu lệnh, cùng cơ
>   chế với runner Rust) ⇒ Node worker khởi động được trên CSDL dùng chung.
> - `admin.rs`: chèn `users/departments/positions` kèm mặc định của Node (`hide_birth_date=1`, `sort_order`)
>   — trên CSDL Rust-first DEFAULT của cột khác Node (ngày sinh sẽ thành công khai).
>
> **CSP theo tuyến (sửa hồi quy 8.3):** CSP chặt toàn cục đã chặn mọi script nội tuyến ⇒ trang `/` (giới
> thiệu) trắng hiệu ứng và **`/app` (workspace.html) không đăng nhập được**; `/ui` mất phông Google. Nay
> `csp_for(path)`: `/`, `/app`, `/app-demo` cho script nội tuyến + jsDelivr; `/ui` cho Google Fonts; API và
> mọi thứ khác **giữ CSP chặt**. (Nên tự lưu phông + thư viện về máy chủ để bỏ hẳn CDN — việc tùy chọn.)
>
> **`peer_ip` toàn cục** (follow-up 8.5): lớp middleware ở `main.rs` — bỏ `x-forwarded-for`/`x-real-ip` giả
> mạo khi `TRUST_PROXY != true`, ghi IP kết nối thật cho audit/rate-limit MỌI phân hệ (trước chỉ attendance).
>
> **Lệch nhỏ GATE đã sửa:** attendance `work_units` (REAL) in `1` như Node thay vì `1.0`; lời 401 dùng nguyên
> văn Node ("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại"; riêng `/api/auth/me`: "Chưa đăng nhập").
>
> **KIỂM (24/12):** `cargo test` platform-web **199 passed / 0 failed** (1 ignored) · platform-core 20/0 ·
> **GATE 18 phân hệ đều 100%**: attendance 61 · assets 2 · esign 37 · docs 64 · citizen 19 · portal 4 ·
> tables 62 · meetings 30 · requests 33 · workflow 11 · tasks 4 · chat 85 · hrm 14 · timeoff 3 · kpi 6 ·
> gpmb 7 · goals 47 · booking 89 (chat thỉnh thoảng 84/85 do trùng giây `last_message_at` — chạy lại đạt).
> Quét **626 đường dẫn GET có xác thực qua cổng: 0 lỗi 5xx** (bản sao CSDL thật + Node worker; và CSDL trống
> chỉ-Rust). Duyệt `/ui` đủ 29 trang: 0 lỗi JS.
>
> **UI THẬT cho 5 phân hệ còn là "vỏ"** (5 worker song song, mỗi worker 1 trang, gộp `main` `f513540`):
> `RecruitView` · `PayrollView` · `CitizenView` · `GpmbView` · `IpmView` trước đây gọi endpoint KHÔNG tồn tại
> (`/api/recruit/jobs`, `/api/payroll/runs`, `/api/citizen/tickets`, `/api/gpmb/projects`…) nên luôn hiện băng
> "Chờ backend". Nay nối API thật: danh sách + lọc, ngăn chi tiết, biểu mẫu tạo/sửa, thao tác nghiệp vụ theo cờ
> quyền backend trả, giữ `?preview=sample`. Mỗi trang đã gọi thật từng endpoint (kể cả POST/PUT/DELETE) vào hệ
> thống thử. Router: bỏ phụ đề "Vỏ … (phi-PII)"; thêm chuyển hướng cho liên kết trong thông báo backend
> (`/payroll/periods/:id`, `/payroll/slips/:id`, `/recruit/scoring`). Duyệt `/ui` đủ **29 trang: 90 lượt gọi
> API, 0 lỗi 4xx/5xx, 0 lỗi JS, 0 trang vỏ.** Phần v1 CHƯA phủ (nhập Excel, tệp đính kèm, sửa cấu hình, kế hoạch
> /nhu cầu tuyển dụng, thắc mắc phiếu lương, phụ lục hợp đồng…) → backlog Frontend.
>
> **🔒 VÁ RÒ PII citizen (`e978d78`, có ở CẢ Node lẫn Rust — worker UI phát hiện):** `GET /api/citizen/petitions/
> {id}` trả nguyên hàng `ct_petitioners` nên kèm 2 cột tra cứu nội bộ `name_norm` (tên không dấu) + `id_norm`
> (ĐỦ số CCCD) ⇒ người chỉ được xem CCCD dạng che vẫn nhận đủ số; đơn tố cáo giữ bí mật vẫn lộ tên. Nay
> `mask_person`/`maskPerson` LUÔN bỏ 2 cột. Kèm: khôi phục CCCD khi người sửa chỉ thấy dạng che — khớp theo
> CHÍNH DẠNG CHE thay vì thứ tự dòng (xóa/đảo dòng không còn gán số người này cho người khác). 2 unit test mới;
> `cargo test` **201/0**; GATE citizen 19/19; gọi lại API trên hệ thống thử: không còn 2 cột ở cả 2 cổng.
> Còn mở (chưa sửa, cần chủ module quyết): `GET /petitions?q=` nhận họ tên/CCCD trên query string (có thể vào
> log truy cập) — UI mới cố ý KHÔNG dùng `q`; nên thêm tìm kiếm qua POST.
>
> **HỆ THỐNG LIVE đã dựng lại (24/12 08:28):** sao lưu `data/app.db.bak-wave86-20261224-082742` → cổng Rust
> `127.0.0.1:8080` (áp migration 35) → Node worker `127.0.0.1:8081` (`HOST=127.0.0.1`, cùng
> `INTERNAL_EVENT_SECRET`; lần đầu áp 84 migration Node — 22 cái ở chế độ chịu lỗi — + gieo mặc định của các
> phân hệ: cấu hình, danh mục, mẫu quy trình, kênh chat hệ thống…). KHÔNG tạo người dùng (vẫn chỉ `admin`),
> KHÔNG có SMTP ⇒ không thư nào ra ngoài. Smoke: `/health` ok · API 401 đúng lời Node · `/`, `/app`, `/ui` 200 ·
> proxy sang Node chạy · trang đăng nhập `/ui` hiển thị. Chưa đăng nhập thử trên live (không dùng mật khẩu thật).
>
> **Ghi nhận, chưa sửa:** ipm `PUT` với `null` cho cột NOT NULL trả 500 (Node cũng 500 — không phải hồi quy; UI
> không gửi `null`); `config/modulesRegistry.js` còn mục cũ của 5 phân hệ (không còn route nào dùng);
> `MODULE-GPMB.md` ghi import/xlsx "chuyển Node" trong khi `gpmb.rs` đã native.
>
> ⚠️ **BÀI HỌC:** (1) GATE Node-first KHÔNG chứng minh hệ thống chạy trên CSDL thật — sau mỗi đợt có migration
> phải **khởi động cổng trên CSDL TRỐNG** + trên **bản sao `data/app.db`** rồi quét. (2) Chạy hệ thống thử từ
> **bản sao exe** (không phải `target\debug\platform-web.exe`) để không khóa `cargo build/test`. (3) Đổi header
> bảo mật toàn cục phải mở trình duyệt kiểm `/`, `/app`, `/ui` — test HTTP không thấy script bị chặn.
> (4) Sửa nội dung một migration ĐÃ áp ở đâu đó ⇒ cổng từ chối khởi động ("migration N was previously applied
> but has been modified") — chỉ được sửa khi chưa CSDL thật nào áp; nếu đã áp thì thêm migration mới.
> (5) Hàm "che" PII mà clone nguyên hàng CSDL rồi che vài trường là mẫu NGUY HIỂM (cột mới/cột phụ tự lọt) —
> dựng đầu ra theo danh sách trường cho phép. Nên rà `gpmb_owners`, `hrm` theo cùng tiêu chí.

## ✨ WAVE 8.5 (HCTH chốt 24/12) — HOÀN THIỆN TÍNH NĂNG vs Base (XONG)
> Khảo sát lại (24/12) sau 8.2-8.4: route parity gần đủ; gap thật = handler còn stub/thiếu-logic.
> **goals/booking/requests ĐÃ ĐỦ** (gap chỉ OOS/boundary; booking comment "còn proxy" là stale — routes_rest
> đã merge ở main.rs). Đã làm + merge+push `main` (`6dcafb0`), GATE pass:
> - **esign E1 `stamp_signature`**: bản PDF đã ký giờ HIỆN ảnh chữ ký + dòng xác nhận (trước chỉ đổi metadata,
>   `stamped:false`). **E2 `append_certificate` + QR** (crate `qrcodegen`): trang xác nhận cuối + QR trỏ
>   verifyUrl (kiểm cv2 giải mã đúng). Engine `esign/pdf.rs`. GATE esign 37/37; kiểm cấu trúc PyMuPDF (PDF
>   không diff byte vì lopdf≠pdf-lib).
> - **docs D1**: tạo công việc liên kết khi chỉ đạo/xử lý văn bản đến (`TaskService`, task thật + sub-task +
>   % tiến độ). Mở `docs::numbers` pub(crate) (`number_outgoing`/`reserve_number`/`get_reservation`). GATE docs 64/64.
> - **meetings M1**: `template_create` native (đọc file_id + trích placeholder qua `requests::docx::placeholders`).
>   GATE meetings 30/30; 4 ca khớp byte Node.
> - **citizen GAP 1+2** (merge `364ad77`): sinh văn bản tiếp dân .docx (`/petitions/{id}/docx|docdata/{kind}`)
>   + quản lý mẫu .docx (`/templates/*`) native (file mới `citizen/tpl.rs`, dùng `docx_template::render_docx`).
>   ⚠️ PII: giữ `can_view_petition` + **CCCD KHÔNG BAO GIỜ xuất** (chặt hơn mask bản xem) + che danh tính theo
>   `identity_visible`. GATE citizen 19/19 + unit 4/4 (test dữ liệu giả xác nhận không lộ CCCD).
> - **docx::sample** (fix `2a6dedc`): tham-số `title` — workflow in đúng "PHIẾU XỬ LÝ CÔNG VIỆC THEO QUY TRÌNH"
>   (khớp Node); requests giữ "PHIẾU ĐỀ XUẤT". (Phần đậm info/loop Rust vốn đã khớp Node — quan sát cũ nhầm.)
>
> **KIỂM TOÀN DIỆN (chốt 24/12, push `9b5c8f0`):** `cargo test -p platform-web --bin platform-web` = **192 passed /
> 0 failed** (1 ignored = cron cần env). GATE: esign 37/37 · docs 64/64 · meetings 30/30 · citizen 19/19 ·
> requests 33/33 · workflow 11/11. ⚠️ BÀI HỌC: lần gộp E1/E2 đầu chỉ chạy GATE (HTTP GET) nên 5 test lifecycle
> ký + 2 test docs (test SAI) lọt lên main → đã sửa (esign: PDF thật+appearance chữ-only; docs: byte input +
> doDirect camelCase). **TỪ NAY: chạy `cargo test` đầy đủ TRƯỚC khi push mỗi mẻ gộp, không chỉ GATE.**
>
> **GIỮ Node (có chủ đích, KHÔNG phải lỗi):** (1) esign `/number` — Rust `docs::number_outgoing` lệch Node (chặn
> status chỉ `signed` thay vì `signing/signed/reviewing`; không idempotent; per-object chặt hơn) + GATE /number
> không dựng được (harness replay Node-down → proxy 502). Muốn port native: Nền nới `docs` cấp-số (3 trạng thái
> + idempotent) rồi mới làm, KHÔNG ship đánh số công văn mù. (2) **admin `/handover`** (bàn giao công việc đa
> module) — rủi ro CAO (đổi phụ trách bản ghi thật, khó đảo ngược) + khó GATE → **CHỜ HCTH quyết** port hay giữ.
>
> **Follow-up tùy chọn còn lại (an toàn, chưa làm):** `peer_ip` toàn cục (audit IP mọi module; hiện chỉ
> attendance). Divergence nhỏ: `TaskService::create` kiểm `tasks.create` mà Node không kiểm ở service nội bộ
> (vô hại vì mọi role đều có quyền; chủ module tasks cân nhắc). `crate qrcodegen` + `lopdf` đã ở Cargo.toml.

## 🏁 WAVE 8.4 (HCTH chốt 23/12) — "BỎ SẠCH NODE" → Node thành WORKER NỀN (XONG)
> **Quyết định kiến trúc (HCTH chọn option 1):** KHÔNG port scheduler/mail/SSE sang Rust. **Rust phục vụ 100%
> route HTTP (hot-path); Node co lại thành worker nền** giữ: SSE `/api/events` + presence (map online RAM),
> hàng đợi mail (`email_queue` + lettre/nodemailer), **scheduler ~30 tác vụ nền** (SLA, cộng dồn phép, nhắc
> hết hạn HĐ, quyết định HRM, dọn rác, digest...), và **cache settings** (`createSettings` cache RAM vĩnh viễn).
>
> **Đã port native + GATE pass (8.4C+D, đã merge+push `main`):** DOCX (hrm/timeoff/meetings/workflow-print,
> engine `docx_template.rs` + `requests::docx` pub(crate)), PDF (esign record.pdf + docs/secure, engine
> `esign/pdf.rs` lopdf — tự nhúng font Unicode times.ttf, KHÔNG cần crate mới), xlsx import (kpi/gpmb) +
> report (gpmb), public forms (tables), citizen public/files, **attendance 28 route** (corrections/overtime/
> timesheet), esign 4×PUT, assets import/template. Fix Nền: `main.rs` serve kèm `ConnectInfo` (IP audit/peer_ip).
>
> **Ranh giới CỐ Ý ĐỂ NODE (đúng ý đồ — curl Node-down = 502):** `/api/events`, `/api/chat/presence`,
> nhóm ghi-settings (`esign/settings`, config PUT, `tables/settings`, `assets/settings`, admin `logo`),
> admin `api-docs`/`mail/test`/`webhooks/*`/`backups/:name/restore`/`handover*`, `meetings/:id/guests/send` (SMTP).
>
> **Follow-up hoãn (portable sau, có lý do):** esign `POST /:id/number` (cần tách docs number-service +
> seed reservation để GATE — đánh số công văn chính thức, không ship mù), `assets POST /import` (importer
> 5000 dòng tx nguyên tử — refactor `create_asset` nhận tx), `docx::sample` tham-số tiêu đề/đậm (cosmetic),
> `peer_ip` toàn cục cho mọi module (hiện chỉ attendance có; esign/docs audit IP nên thêm).

## 🌊 WAVE 8.2 (HCTH chốt 16/12) — HOÀN THIỆN 3 MODULE THẤP NHẤT vs Base/Node
> HCTH chốt "làm full tới khi 29 module đủ như Base + Lark". Khảo sát tính năng xong
> (`DOI-CHIEU-TINH-NANG-BASE.md`): trung bình Rust ≈ 81% so với Node. **Đợt 8.1 (Nền) XONG & LIVE**:
> hạ tầng Excel (`crate::docgen` — `xlsx_bytes`/`read_xlsx`), runner migrate chịu lỗi cột trùng,
> `0033_holidays.sql` (part/kind), auth giữ phẳng + full_name/title. **Đợt 8.2** = 3 module thấp nhất,
> mỗi module 1 lane, **bổ sung tính năng cho đạt ~100% so với Node** (không sao chép tính năng Base OOS).
> **Launcher:** `platform-rust/scripts/chay-wave8.ps1` (3 cửa, giãn cách 45s).
>
> | Phiên | Việc 8.2 (lấp khoảng trống) | Worktree | Nhánh | Node | Khảo sát |
> |---|---|---|---|---|---|
> | **news** (~25%) | Thêm: kênh, bình chọn, sự kiện, kiểm duyệt, trang công ty/CEO letter, Q&A+điểm/bảng xếp hạng, **KB tri thức** (news_kb), phân quyền, báo cáo/xuất | clonebase-news | module/news-full | `server/modules/news/` | `doi-chieu-base-C-office.md` §news |
> | **workflow** (~35%) | Thêm: sửa nhiệm vụ (jobs PUT), checklist, link Request/Wework, eSign, lưu trữ/auto-archive, tags & followers, mẫu in, nhập Excel (`docgen::read_xlsx`), báo cáo/thống kê | clonebase-workflow | module/workflow-full | `server/modules/workflow/` | `doi-chieu-base-B-work.md` §workflow |
> | **admin** (~45%) | Thêm: email SMTP, backup, API token/webhook, service account, bàn giao, usage, logo; roles update/delete, departments/positions (sửa/xóa) | clonebase-admin | module/admin-full | `server/modules/admin/` | `doi-chieu-base-D-nentang.md` §admin |
>
> **⛔ BUILD AN TOÀN GATEWAY LIVE (bắt buộc — bài học WAVE 7):** Nền đang chạy gateway live cổng **8080**
> dùng `target/debug` **chung**. **TUYỆT ĐỐI KHÔNG** `Get-Process -Name platform-web | Stop-Process`
> (sẽ giết gateway live của Nền). Thay vào đó build + test trên **target & cổng RIÊNG**:
> `$env:CARGO_TARGET_DIR="D:\code banqlda\clonebase-<m>\target-<m>"; .\build.ps1 build -p platform-web`
> rồi chạy thử `$env:BIND_ADDR="127.0.0.1:809x"; $env:DATABASE_URL="sqlite:...BẢN SAO..."; $env:NODE_UPSTREAM=""`.
> KHÔNG ghi test lên `data/app.db` thật.
>
> **Phạm vi file:** news/workflow/admin **đã** trong `PORTED_MODULES` (đã BẬT). Thêm route native **trong
> `routes_with()` của chính module** (+ migration mới nếu cần bảng, bump `migrate.rs`). Dùng `crate::docgen`
> cho xuất/nhập Excel. **KHÔNG** sửa `main.rs`/`.env`/`PORTED_MODULES`; nếu phải gỡ route proxy ở `main.rs`
> hoặc cần crate mới (docx/pdf) → ghi vào HANG-DOI + báo **Nền** (phiên Clone Base), Nền làm.
> **admin — giữ RBAC:** admin `*` KHÔNG vượt quyền thực thể đã đăng ký; kiểm quyền 2 lớp; KHÔNG commit
> secret/token/mật khẩu (SMTP lưu ở `settings`, không hardcode). Rebase `origin/main` trước (đã có 8.1).
>
> **GATE để Nền gộp:** `tests/contract/<m>` qua cổng + `kiem-tuyen-gateway.mjs <m>` sạch (hoặc giảm rõ số route
> còn proxy). Đạt → ghi `✅ GATE <m>-full đạt` + báo Nền. Chạy liên tục tới hết usage; vướng → `[~ treo: lý do]`.

## 🎨 LANE C (Antigravity) — Frontend WAVE 8 (HCTH giao thêm 16/12)
> Backend 8.2 vừa thêm nhiều endpoint native (news/workflow/admin) nhưng UI Vue chưa theo kịp. Brief đầy đủ:
> **`platform-rust/docs/GIAO-ANTIGRAVITY-WAVE8-FE.md`**. Nhánh `frontend/vue-ui`, Naive UI (MIT), theo
> `DESIGN.md` + AppShell; gọi API thật ở `/ui`; ẩn/hiện theo `perm`. **KHÔNG** chạm `crates/**`/`.env`/`data/`/
> secret/auth-rbac/migration; KHÔNG tự merge `main` (Nền review + merge). HCTH xác nhận **CHƯA có dữ liệu thật**.
>
> | Ưu tiên | Trang (`web/src/views/*View.vue`) | Bám tính năng backend |
> |---|---|---|
> | 1 | NewsView ✅ | kênh/poll/sự kiện/kiểm duyệt/CEO letter/Q&A+điểm/**KB wiki+thư viện** |
> | 1 | WorkflowView ✅ | sửa nhiệm vụ/checklist/link/eSign/lưu trữ/tags+followers/báo cáo |
> | 1 | AdminView ✅ | SMTP/backup/API token+log/webhook/service account/handover/usage/logo + phòng ban |
> | 2 | booking, goals, requests, docs, meetings | lấp theo `DOI-CHIEU-TINH-NANG-BASE.md` rồi vét ≥90% |
>
> Xong mỗi trang: commit `frontend/vue-ui`, ghi `✅ FE <module>` ở đây, báo Nền review+merge.
> - ✅ FE news, ✅ FE workflow, ✅ FE admin (16/12, nhánh `frontend/vue-ui`): đã dựng UI bám API native WAVE 8.2, build `.\build.ps1 ui` + `verify-ui.mjs` 30/30 routes sạch (`WATERMARK_CHECK_COUNT=0`, `CONSOLE_ERRORS: 0`, `RESPONSIVE_OVERFLOWS: 0`, `CONTRAST_ISSUES: 0`). **Nền ĐÃ GỘP vào `main` 24/12 (WAVE 8.6).** Tiếp theo Ưu tiên 2 (`booking`, `goals`, `requests`, `docs`, `meetings`).
>
> **WAVE 8.3 (18/12):** bám các module backend đang hoàn thiện (booking/esign/goals/requests/docs/chat/tables).
> **MeetingsView** làm trước — backend meetings 8.3 đã GỘP vào `main`: dùng endpoint mới
> `/api/meetings/series` (xem/tạo/tạm dừng/tiếp/kết thúc), `/series/preview`, `/series/generate`, `/stats`,
> `/{id}/print-data?doc=minutes|notice`, `/week`, `/rooms/schedule`. So giao diện với bản Node ở `/ui` live.

## 🌊 WAVE 8.3 (HCTH chốt 16/12) — 8 LANE + GATE RUST-ANYTHING
> HCTH chốt: rust-anything (đã cài, `tasks` chứng minh **4/4 cases passed**) ổn định → giao 8 terminal
> **kèm dùng rust-anything** làm GATE. Launcher: `platform-rust/scripts/chay-wave83.ps1` (8 cửa, giãn 60s).
> Nền đã vá sẵn: **header bảo mật gateway** (CSP/X-Frame-Options/… + Cache-Control) + **harness**
> `platform-rust/scripts/ra/` (`ra-check.sh <m>`, `README.md`, `inputs/tasks.jsonl` mẫu).
>
> | Lane | Module | ~% Node | Nhánh | Thiếu chính |
> |---|---|---|---|---|
> | 1 | booking | ~55 | module/booking-83 | rules, duyệt, lịch lặp, batch, trùng lịch |
> | 2 | esign | ~100 ✅GATE 42/42 | module/esign-83 | (còn: đóng dấu PDF — cần crate, xem Cần Nền) |
> | 3 | goals | ~60 | module/goals-83 | OKR check-in, scoreboard, viewers, cây mục tiêu |
> | 4 | requests | ~75 | module/requests-83 | SLA, ủy quyền, điều kiện bước, mẫu in, CSV |
> | 5 | docs | ~75 | module/docs-83 | sổ công văn đến/đi ND30, trình ký, phát hành |
> | 6 | meetings | ~80 | module/meetings-83 | series lặp, biên bản, thống kê, phòng họp |
> | 7 | chat | ~85 | module/chat-83 | thread/@mention, tin→việc, file, reactions |
> | 8 | tables | ~85 | module/tables-83 | view kanban/lịch/gallery, công thức, link |
>
> **GATE (bắt buộc) mỗi lane:** (1) viết `platform-rust/scripts/ra/inputs/<m>.jsonl` (request chính, Cookie
> `qtdh_sid=__TOKEN__`); (2) build vào `target-<m>` rồi chạy bằng **PowerShell** (KHÔNG bash):
> `$env:RA_EXE='...target-<m>\debug\platform-web.exe'; powershell -File platform-rust\scripts\ra\ra-check.ps1 <m>`;
> (3) sửa `<m>.rs` tới **N/N cases passed** (diff body/status
> = lỗ hổng parity). **KÈM** `kiem-tuyen-gateway.mjs <m>` sạch. Đạt → ghi `✅ GATE <m>-83 đạt (rust-anything N/N)`
> + push `module/<m>-83` + báo Nền. Build an toàn (target+cổng riêng, KHÔNG giết `platform-web` live 8080).

### ✅ GATE meetings-83 đạt (rust-anything 29/29) — nhánh `module/meetings-83`, CHỜ NỀN sửa `main.rs`
- **Nền bắt buộc:** thay 3 dòng proxy `/api/meetings/{series,stats,templates}` bằng `.merge(meetings::root_routes(meetings_svc.clone()))`
  (đoạn mã + kết quả kiểm: `platform-rust/docs/MODULE-MEETINGS.md`). Số 29/29 đo khi đã áp đoạn này; chưa áp: 14/29 trong harness.
- `ra-check.ps1` thiếu `-Encoding UTF8` (mã hoá tiếng Việt hai lần) — Nền sửa.
- [~ treo: cần crate zip/SMTP] tải mẫu .docx, xuất Word, gửi thư khách mời.

### ✅ GATE tables-83 đạt (rust-anything 58/58) — nhánh `module/tables-83`
- Build `target-tables` sạch (chỉ warning); `ra-check.ps1 tables` **58/58 every case matches**; `kiem-tuyen-gateway.mjs tables` sạch (0 tuyến hỏng, 37/39 native, 2 xuống Node).
- `inputs/tables.jsonl` (58 request): meta/settings, CRUD bảng+cột+bản ghi, **formula field**, **link field**, lọc+sắp xếp, **view kanban/grid lưu lại (shared)**, import rows (dry-run + thật), members/phân quyền, thùng rác (xóa/khôi phục/purge), export CSV, các ca lỗi.
- `tables_http.rs`/`tables_svc.rs`/`tables_formula.rs` đã có từ WIP — GATE qua KHÔNG cần sửa thêm. Có `public/js/modules/tables.js` + `m-tables.css` (giao diện) từ nhánh song song.
- Giữ ở Node (2 tuyến proxy): `PUT /settings` (Node cache `settings`, cần multipart — phối hợp Nền) + biểu mẫu công khai.

### ✅ GATE esign-83 đạt (23/12, nhánh `module/esign-83`) — rust-anything **42/42 cases passed**
- Đã viết + QUA GATE: vị trí ký, ký tuần tự/song song + kích hoạt lượt kế, SLA giờ làm việc + nhắc/quá hạn, nhắc ký, từ chối (bắt buộc lý do), thu hồi/vô hiệu, hoàn tất, bằng chứng/nhật ký ký, biên bản JSON, ký hàng loạt, mẫu hiển thị chữ ký (chung + cá nhân), báo cáo (JSON+CSV), người theo dõi, xác minh SHA-256, khóa khi sai mật khẩu; chi tiết/danh sách/counts/meta/source-files theo đúng hình dạng Node. `scripts/ra/inputs/esign.jsonl` (42 request).
- GATE chạy bằng PowerShell trên binary `target-esign\debug\platform-web.exe`: `rust\app-cases\replay-report.md` = **Passed 42/42, "Every case matches"**. (Seed cũ hết hạn phiên 12h → đã xóa `scripts/ra/seed` để re-seed sạch; cả 2 lần đầu lệch chỉ ở body 401 vì token hết hạn — không phải lỗi esign.)
- `kiem-tuyen-gateway.mjs esign` báo 4 PUT (watchers/appearance-me/settings/signatures-:sid) = 405 vì nó kiểm **cổng live :8080 (binary main cũ, chưa deploy nhánh)**; 4 tuyến này ĐÃ đăng ký PUT trong `routes_with` và ĐÃ qua GATE (case 17/23/25-28/42). Sẽ hết 405 sau khi Nền gộp + deploy. (KHÔNG giết platform-web live.)
- **⛔ Cần Nền (cần THÊM CRATE, esign KHÔNG tự thêm vào Cargo.toml):** (1) **crate PDF** (zip/lopdf/… ) để đóng dấu chữ ký lên nội dung PDF + trang xác nhận cuối + QR; mở lại route `POST /{id}/number` (văn thư điền số — `P.stampText`) và `GET /{id}/record.pdf` (`P.buildRecord`). Hiện `sign_inner` ghi nhận phiên bản + bằng chứng nhưng GIỮ NGUYÊN nội dung tệp (nợ kỹ thuật đã ghi trong body trả về); vai trò `number` bị chặn ngay ở bước tạo hồ sơ cho tới khi có crate. (2) bàn giao người ký (`handover`) do module admin điều phối.

### ✅ GATE goals-83 đạt (rust-anything 47/47) — nhánh `module/goals-83`, CHỜ NỀN sửa `main.rs`
- Hoàn tất: `goals.rs` + `goals/ext.rs` (cấu hình bảng điểm, khóa cây, chia sẻ, đánh giá, bảng điểm,
  xuất/nhập Excel, liên kết việc, thực thể `goal`); input `scripts/ra/inputs/goals.jsonl` (47 request).
- Build vào `target-goals` qua khóa semaphore OK; `ra-check.ps1 goals` = **47/47**; `kiem-tuyen-gateway.mjs goals` sạch (27/27 native, 0 rơi 502/405).
- Vá parity cuối: `/periods` + `meta.periods` trả đủ cột (`SELECT p.*`); lỗi tạo mục tiêu thiếu tên kèm `details:{title}`.
- **Nền (`main.rs`), làm cùng lúc khi build thử và khi gộp:** trong khối `is_ported("goals")` thay 4 dòng proxy
  `/api/goals/{scoreboard,export,import,import/template}` bằng
  `.merge(goals::file_routes::<AppState>(goals_svc))` (dòng `routes_with` đổi thành `goals_svc.clone()`);
  đăng ký thực thể: `registry.register("goal", std::sync::Arc::new(goals::GoalEntity::new(goals_svc.clone())));`.

### ✅ GATE requests-83 đạt (rust-anything 33/33) — nhánh `module/requests-83`
- `requests/http_ext.rs` + `docx.rs` + `base_types.json` + `http_list.rs`: native 55 tuyến (SLA giờ, ủy quyền duyệt, nhãn, mẫu in Word, bộ đếm phiếu, counts/report/report-sla, liên kết liên module, CSV table-parse). `inputs/requests.jsonl` (33 request).
- `ra-check.ps1 requests` = **33/33** (kiểm độc lập); `kiem-tuyen-gateway.mjs requests` sạch (55/55 native, 0×405, 0 xuống Node).
- Nền mở `pub(crate)` cho `tables_http::options_get` + `tasks::inflate` (re-export, `tasks/xlsx.rs`) để http_ext dùng lại — đã áp trên bản main (GIỮ nguyên tables +203, không revert).
- **Bug harness chung (Nền vá sau):** `ra-check.ps1` đọc inputs theo ANSI + rust-anything re-encode body khi ghi TOML → mojibake kép ở case echo tiếng Việt non-ASCII. Né bằng input ASCII; cần đọc inputs UTF-8.

### ✅ GATE chat-83 đạt (rust-anything 85/85) — nhánh `module/chat-83`
- Native: luồng/@nhắc, tin→việc/đề xuất, tệp/chuyển tiếp, cảm xúc, tìm, ghim, bình chọn; `chat.rs` (enum CErr) + `chat/extra.rs` (validate `{error,details:{field}}` + thông điệp bình chọn). `inputs/chat.jsonl` (85 request, escape `\\u`).
- `ra-check.ps1 chat` = **85/85** (kiểm độc lập); `kiem-tuyen-gateway.mjs chat` sạch (45/47 native, 2 xuống Node = presence + public hook SSE do Node giữ, đúng thiết kế).
- Xác nhận bug harness mojibake: inputs phải escape **2 gạch** `\\uXXXX` (giữ ASCII) như meetings; 1 gạch gây mojibake kép khi replay.

### ✅ GATE docs-83 đạt (rust-anything 59/59) — nhánh `module/docs-83`
- Văn thư ND30 native: sổ công văn đến/đi/nội bộ, trình ký, phát hành, số, kho lưu, tìm/counts/options/registers, CSV sổ (17 cột, filename UTF-8), ngày làm việc holiday-aware (bảng `holidays` + `work.saturday`). `docs/{incoming,ext,archive,meta,send,csv}.rs`; `inputs/docs.jsonl` (59 request). RBAC 2 lớp giữ nguyên.
- `ra-check.ps1 docs` = **59/59** (kiểm độc lập); `kiem-tuyen-gateway.mjs docs` sạch (122/126 native, 4 xuống Node).
- Còn treo (ngoài GATE): 3 tuyến `/api/docs/secure/*` (dấu chìm PDF văn bản mật) cần crate PDF — vẫn proxy Node (watermark không tất định).
- Bài học: 401 hàng loạt / "no such column" là seed hỏng do đua ghi WAL khi máy tải nặng → re-seed (`seed-db.ps1`), KHÔNG phải lỗi code.

### ✅ GATE workflow-full đạt (16/12, nhánh `module/workflow-full`) — ĐÃ GỘP
- Contract `requests-workflow` qua cổng Rust **150/150**; 41/44 tuyến native, 0 tuyến 405. Cảnh báo "nuốt nhầm"
  `jobs/:id/${name}` là báo giả (Rust xử lý qua `{action}`).
- **Nền còn làm (8.1 bổ sung):** (1) ✅ runner migrate đã có `strip_comments` (lấy bản admin — thay patch workflow);
  (2) `/api/auth/me` trả `department_id`; (3) crate zip/docx nếu muốn đưa 3 thao tác mẫu in khỏi Node.
- Chi tiết: `platform-rust/docs/MODULE-WORKFLOW.md`.

### ✅ GATE admin-full đạt (16/12/2026, nhánh `module/admin-full`) — ĐÃ GỘP
- `tests/contract/admin` 92/92 qua cổng Rust; `kiem-tuyen-gateway.mjs admin`: Node 67 / Rust 56 / xuống Node 11,
  nuốt nhầm 0, 405 0. Nhánh sửa file lõi `migrate.rs` (`strip_comments` — đã lấy làm chuẩn).
- **Nền còn làm (8.1 bổ sung):** `auth.rs` ghi `login_history` khi đăng nhập (admin + attendance cần).
- [~ treo: Node giữ bộ nhớ đệm `settings` vĩnh viễn] PUT settings, PUT mail, POST/DELETE logo vẫn ở Node.
- [~ treo: cần crate SMTP/TLS, Nền duyệt] mail/test, webhooks test/resend/process.
- [~ treo: móc nối nằm trong module Node] handover preview/thực hiện/hooks; api-docs (đọc router Node).
- [~ treo: phải đóng/mở CSDL đang dùng chung] phục hồi sao lưu.

### ✅ GATE news-full (16/12, nhánh `module/news-full`) — ĐÃ GỘP (đạt trừ 1 mục)
**GATE news-full:**
`kiem-tuyen-gateway.mjs news`: Node 89 / Rust 89, nuốt nhầm 0, 405 0, còn proxy 0. `tests/contract/news`
qua cổng Rust **229/231**; cùng bộ trên Node gốc 230/231 (lỗi chung: tìm trong tệp PDF). Migration
`0034_news_full.sql` áp thử đạt trên bản sao app.db (đang ở mức 33). Unit test news 6/6.
- `[~ treo: cần crate mới — Nền]` trích chữ Word/PDF/PowerPoint cho Thư viện (`news/kb.rs::index`, hiện chỉ
  .xlsx). Đây là lỗi duy nhất Rust kém Node (.docx: thêm `zip` vào platform-web là đủ; PDF cần crate trích chữ).
- **Nền lưu ý khi gộp:** (1) sửa `platform-core/src/migrate.rs::apply_tolerant` — chú thích SQL chứa `;` làm
  khởi động hỏng trên DB do Node tạo mới (0006); (2) `tests/contract/news-drive-chat/client.js` nhận cả hồ sơ
  phẳng của Rust; (3) `tests/contract/lib/env.cjs` vẫn đọc `user.must_change_password` (Node bọc `user`, Rust
  trả phẳng) nên lần chạy này đã tắt cờ đó trong CSDL tạm trước khi test.

## 🌊 WAVE 7 (HCTH chốt 15/12) — 4 MODULE PII CUỐI CÙNG → ĐÓNG 29/29
> **HCTH đã DUYỆT RÕ RÀNG** mở WAVE 7 cho 4 phân hệ PII cuối. Đây là nhóm **nhạy cảm nhất** — ràng buộc
> ngặt theo LỆNH THƯỜNG TRỰC. Sau wave này clone đạt **29/29 phân hệ native**.
> **Launcher 1 lệnh:** `platform-rust/scripts/chay-wave7.ps1` mở **4 cửa**, giãn cách 45s (cả 4 đều build
> nặng — tránh nổ RAM; nếu máy chậm, lane tự chờ lane khác build xong rồi mới build).
>
> | Phiên | Việc WAVE 7 | Worktree | Nhánh | Migration | Nguồn Node |
> |---|---|---|---|---|---|
> | **citizen** (Tiếp công dân / đơn thư) | Port 5 bước. PII = người khiếu nại (CCCD/địa chỉ/SĐT). Per-object: `ct_petition`, `ct_reception`. 8 bảng `ct_*` (schedules/receptions/petitions/petitioners/deliveries/followups/templates/history) | clonebase-citizen | module/citizen | `0029_citizen.sql` | `server/modules/citizen/` (48 route, 7 tệp) |
> | **gpmb** (Giải phóng mặt bằng) | Port 5 bước. PII = chủ sử dụng đất (tên/CCCD/thửa đất) + **số tiền bồi thường**. Per-object: `gpmb_case`. 4 bảng (cases/owners/case_steps/payments) | clonebase-gpmb | module/gpmb | `0030_gpmb.sql` | `server/modules/gpmb/` (22 route, 4 tệp) |
> | **ipm** (Quản lý dự án đầu tư) | Port 5 bước. Nhạy cảm = hợp đồng/nhà thầu/giải ngân/kế hoạch vốn (thương mại). Per-object: `ipm_project`, `ipm_contract`, `ipm_package`. 14 bảng `ipm_*` | clonebase-ipm | module/ipm | `0031_ipm.sql` | `server/modules/ipm/` (63 route, 7 tệp) |
> | **payroll** (Lương) | Port 5 bước. **PII nặng nhất** = lương/thuế/tạm ứng/phiếu lương từng người. Per-object: `pr_period`, `pr_row` (phiếu lương). 11 bảng `pr_*` | clonebase-payroll | module/payroll | `0032_payroll.sql` | `server/modules/payroll/` (57 route, 10 tệp) |
>
> **⛔ RÀNG BUỘC PII BẮT BUỘC (mọi lane — lệnh thường trực #1 #2 #4):**
> 1. **KHÔNG** commit PII thật / dump DB / mật khẩu lên **Git/Google/NotebookLM**. Test **CHỈ** dùng dữ liệu
>    tổng hợp (tự sinh). Mã nguồn (migration schema + handler) không chứa PII nên đẩy Git bình thường.
> 2. Kiểm quyền **2 lớp** (per-request + per-object) **nghiêm, KHÔNG nới**; **admin `*` KHÔNG tự có** quyền
>    của 4 module này — phải cấp quyền tường minh. Gating trường nhạy cảm (CCCD/địa chỉ/số tiền/lương/thuế):
>    chỉ người có đúng quyền module mới xem/sửa; danh sách công khai phải lược bỏ (stripSensitive).
> 3. **KHÔNG** cho **Antigravity** chạm 4 module này (gửi dữ liệu về Google). Vỏ UI non-PII cho
>    payroll/citizen/gpmb/ipm **đã có sẵn** (`web/` + `mockups/`) — chỉ nối API khi backend live, Nền/HCTH làm.
> 4. Tệp/hồ sơ đang trình ký (nếu có) **khóa xóa kể cả admin**.
>
> **GATE để Nền bật:** `tests/contract/<m>` 100% qua cổng + `kiem-tuyen-gateway.mjs <m>` sạch. Đạt rồi → ghi
> `✅ GATE <m> đạt` vào mục này + báo Nền; **Nền** mới gộp + thêm `<m>` vào `PORTED_MODULES`. CHỈ sửa
> `<m>.rs` (+ `<NNNN>_<m>.sql` + bump `migrate.rs`). **KHÔNG** đụng `main.rs`/`.env`/`PORTED_MODULES`.
> Rebase `origin/main` trước. Theo GIAO THỨC XONG VIỆC. Vướng 1 mục → `[~ treo: lý do]` sang mục kế, chạy
> tới hết usage limit.
>
> **✅ GATE citizen đạt (15/12/2026, nhánh `module/citizen`):** `tests/contract/citizen` 206/206 qua cổng Rust + `kiem-tuyen-gateway.mjs citizen` sạch (Node 48 / Rust 44 + 4 Node, nuốt nhầm 0, 405 0). Chi tiết + đoạn gắn `main.rs` cho Nền: `platform-rust/docs/MODULE-CITIZEN.md`. **Nền** gộp + thêm `citizen` vào `PORTED_MODULES`. [~ chuyển Node: tệp đính kèm, mẫu .docx, xuất xlsx/csv, PUT config, tra cứu công khai, tạo phiếu quy trình.]
>
> **Lane C (Antigravity) WAVE 7: KHÔNG giao việc mới** — tuyệt đối không chạm 4 backend PII. Nếu còn rảnh
> chỉ được polish frontend non-PII của 25 module đã live (nhánh `frontend/vue-ui`), KHÔNG đụng dữ liệu thật.
>
> ✅ **GATE gpmb đạt (15/12, nhánh `module/gpmb`)** — port 5 bước, `0030_gpmb.sql` (test-apply trên bản sao + DB rỗng, bump
> `migrate.rs`). `tests/contract/ipm-gpmb` **227/227 qua cổng** (gpmb bật, ipm còn Node); `kiem-tuyen-gateway.mjs gpmb` sạch
> (Rust 18 tuyến, 4 tuyến .xlsx/wf-jobs → Node, 0 nuốt nhầm/405); `cargo test gpmb` 10/10. Admin `*` KHÔNG tự có quyền (có test);
> stripSensitive CHẶT HƠN Node (người chỉ `gpmb.view` không thấy họ tên/địa chỉ chủ sử dụng) — xem `docs/MODULE-GPMB.md`.
> **→ Nền:** gộp nhánh, thêm `mod gpmb` + `seed_perms` + `entities` + `routes_with` vào `main.rs` (đoạn mã mẫu ở MODULE-GPMB.md),
> thêm `gpmb` vào `PORTED_MODULES`, rồi cấp quyền `gpmb.*` tường minh cho đúng người. Điều kiện test: bỏ cột trùng trên DB tạm +
> `/api/auth/*` → Node (lỗi lõi Nền, như các lane trước).
>
> **Nợ lõi để sau (harden-B nêu, không chặn live):** migrate.rs bỏ qua cột trùng trên DB-test; auth login/me
> trả `{user:{…}}`; workflow checklist cho requests-workflow; esign đóng dấu PDF. Xử ở wave dọn nợ sau PII.

## 🌊 WAVE 3 (HCTH chốt 14/12) — GIAO 7 TERMINAL BACKEND IDLE + KÍCH HOẠT FRONTEND STEP 3
> ✅ **ĐÃ GỘP HẾT 7 NHÁNH vào `main` (14/12, commit `39cf00c`).** build EXIT 0 (chỉ warning dead-code);
> boot-test trên BẢN SAO app.db: migration **0027_esign áp sạch**, **18 phân hệ mount** (gồm `esign`),
> auth chặn 401 cho `/api/esign` + `/api/docs/incoming`. Đã gộp: docs(H3+lưu trữ+nội bộ+CSV) · drive(parity
> +docx+contract) · hrm-h3(9 tệp con, giữ gating 3 tầng) · chat(parity 231/231+cầu sự kiện) · attendance
> (parity+CSV) · timeoff(parity) · **esign 0027 (module mới, khóa xóa tệp trình ký)**. esign thêm crate
> `base64`/`sha2` (MIT). ⚠️ chat có thêm listener cầu sự kiện ở Node `server/modules/chat/index.js`
> (không đụng auth/rbac). ⚠️ `.env` gitignore ⇒ bật `esign` trong `PORTED_MODULES` là cấu hình deploy từng máy.
>
> HCTH 14/12: *"tiếp tục giao việc… giao cho 7 terminal đang có luôn."* Nền ("Clone Base") đã nhắn trực tiếp
> 7 phiên Lane B đang idle, mỗi phiên 1 việc backend RIÊNG FILE (không va chạm). Mục tiêu: đưa backend từng
> module lên **CHUẨN HOÀN THIỆN** (đủ endpoint ngang Node + `tests/contract/<m>` + `events.emit` cầu A3).
> Mỗi phiên theo GIAO THỨC XONG VIỆC, nhánh/worktree riêng; KHÔNG đụng `main.rs`/`.env`/`PORTED_MODULES`/
> `workspace.html` (Nền gộp + mount + bật). **(Tin nhắn giao có thể bị giữ chờ HCTH duyệt ở từng terminal
> do khác chế độ quyền — bảng dưới là NGUỒN SỰ THẬT để tự lấy việc.)**
>
> | Phiên (terminal) | Việc giao 14/12 | Worktree | Nhánh | File sở hữu |
> |---|---|---|---|---|
> | Docs backend [9dabc2] | docs H3 TREO (nội bộ/lưu trữ/mật/nhãn/giữ số/mẫu in/Excel) + contract test + events | clonebase-docs | module/docs | docs.rs |
> | drive backend [9d6bf4] | drive full parity vs Node + contract test + events | clonebase-drive | module/drive | drive.rs (+migration mới nếu cần) |
> | HRM backend [de962e] | HRM H3 (9 tệp con) — giữ gating 3 tầng PII | clonebase-hrm (nhánh MỚI) | module/hrm-h3 | hrm.rs (+migration ≥0028) |
> | chat backend [3d94d6] | chat full parity vs Node + contract test + events | clonebase-chat | module/chat | chat.rs (+migration mới nếu cần) |
> | attendance backend [4cc1cf] | attendance full parity + contract test + events | clonebase-attendance | module/attendance | attendance.rs |
> | timeoff backend [a55664] | timeoff full parity + contract test + events | clonebase-timeoff | module/timeoff | timeoff.rs |
> | timeoff backend #2 [be1b6c] | **esign (Ký số) MỚI** — 5 bước, khóa xóa tệp trình ký | clonebase-esign | module/esign | 0027_esign.sql + esign.rs |
>
> **[x] drive backend (14/12, nhánh `module/drive`):** xuất .docx + lịch dọn thùng rác + sự kiện A3 + `tests/contract/drive`;
> qua gateway đạt 71/71 và 231/231. **Nền cần xem 2 lỗi lõi** (migration trùng cột trên DB Node mới; shape
> `/api/auth/*` khác Node) trong `platform-rust/docs/MODULE-DRIVE.md`.
>
> **Số migration:** esign = **0027** (KHÔNG dùng lại 0019 đã chừa trống); HRM H3 bảng mới bắt đầu **0028**;
> kế đó recruit 0029, admin 0030. PII nặng (payroll/citizen/gpmb/ipm) vẫn CUỐI, chỉ khi HCTH chốt.
> **⛔ esign:** tệp đang trình ký KHÓA XÓA kể cả admin (lệnh thường trực #2). **⛔ HRM:** không PII thật lên
> Git, gating CCCD/BHXH/lương chỉ `hrm.manage`, admin `*` KHÔNG tự có, `/people` phải `stripSensitive`.
>
> - [x] **chat (14/12)** — ngang Node, gate 231/231 qua cổng Rust, nhánh `module/chat`. **Nền đọc `chat-wave3.md` trước khi bật**
  (lệch `/api/auth/*`, `AuthUser` chưa chặn khách/đổi mật khẩu, migration đụng cột trên CSDL trống).

### → LANE C (Antigravity) — KÍCH HOẠT FRONTEND PHASE 2 STEP 3 (nhân bản 29 module)
> HCTH đã DUYỆT mẫu Naive UI (timeoff + attendance) → Antigravity dựng NỐT các view Vue còn lại trong
> `platform-rust/web/` nhánh `frontend/vue-ui`, theo đúng khuôn 2 module mẫu. Chi tiết brief:
> `platform-rust/docs/GIAO-ANTIGRAVITY-UI-DEP.md` **§7 (STEP 3)**.

> **attendance — WAVE 3 (14/12), nhánh `module/attendance`: ⚠️ CHƯA ĐỦ GATE, CHƯA GỘP.**
> Đã làm: xuất CSV (làm thêm, bảng công), sự kiện `attendance.timesheet.approved`, `CorrectionEntity`,
> `tests/contract/attendance` (47/0 qua cổng ở bản build TRƯỚC 2 sửa dưới).
> **Sửa CHƯA BUILD/CHƯA TEST** (máy hết RAM): đồng bộ quỹ nghỉ bù sang timeoff (`sync_comp`); bỏ tin
> `X-Forwarded-For` của máy khách khi `TRUST_PROXY` khác `true` (test giả mạo IP mới thêm cũng chưa chạy).
> **Lane Nền cần làm CÙNG LÚC khi gộp:** (1) `axum::serve(listener, app.into_make_service_with_connect_info::<std::net::SocketAddr>())`
> — thiếu thì IP chấm công rỗng, giới hạn dải IP sẽ CHẶN mọi người; (2) `registry.register("attendance_correction",
> Arc::new(attendance::CorrectionEntity(attendance::Svc::new(attendance_db.clone()))))`.
> **Ngoài phạm vi attendance, thấy khi test:** `/api/auth/login` của Rust không trả `user` như Node (bộ test hợp đồng
> dừng ở bước đăng nhập); cổng Rust không khởi động được trên DB mới do Node tạo (migration 6: `duplicate column dep_mode`).

## 🌊 WAVE 4 (HCTH chốt 14/12) — HOÀN THIỆN 7 MODULE WAVE-2 + recruit; Antigravity Step 4
> HCTH: *"giao việc tiếp cho các terminal và antigravity… 1 lệnh all chạy 7-8 terminal tự làm."*
> ✅ **ĐÃ GỘP WAVE 4 (Nền, 14/12, main `2819be7`):** 7 nhánh đạt gộp xong —
> automation/kpi/dashboard/portal/onboarding/training (bồi parity+contract+events) + **recruit** (module
> MỚI 0028, Nền mount: `/api/recruit/*`). Build EXIT 0; boot-test bản sao + **live app.db thật** (backup
> `data/app.db.bak-wave4-20261214-141042`): migration 0028 áp sạch, recruit/kpi/workflow/esign… đều 401.
> **Sửa thêm (Nền):** workflow trả **500 trên MỌI tuyến** do `routes()` thiếu `.layer(Extension(svc))`
> → đổi `routes_with(svc)` + layer → nay 401 đúng (module workflow sống lại). Nhánh `module/workflow` cũ
> (3 ngày, migration 0021) ĐÃ LỖI THỜI — bỏ, vì workflow đã nằm trong main từ đợt trước.
> Frontend Step 4 (`frontend/vue-ui` `8f66a14`) đang phục vụ live qua UI_DIST_DIR — **chưa merge main**.
> ✅ STEP 3 frontend XONG (Antigravity, nhánh `frontend/vue-ui` `802ecb3`): đủ 29/29 view Naive UI, build sạch,
> dist không watermark, view PII dùng dữ liệu mẫu + perm gating. Chưa merge main — chờ HCTH chốt.
>
> **Launcher 1 lệnh:** `platform-rust/scripts/chay-wave4.ps1` mở 8 cửa sổ PowerShell, mỗi phiên tự lấy đúng
> dòng dưới. Mục tiêu backend: mỗi module lên **CHUẨN HOÀN THIỆN** = đủ endpoint ngang Node
> (`server/modules/<m>/`) + `tests/contract/<m>` + `events.emit` ở create/update/delete. Mỗi phiên theo GIAO
> THỨC XONG VIỆC, nhánh/worktree riêng; CHỈ sửa `<m>.rs` (+ migration SỐ MỚI nếu thêm bảng, bump `migrate.rs`,
> ép LF, test-apply bản sao app.db); KHÔNG đụng `main.rs`/`.env`/`PORTED_MODULES`/`workspace.html` (Nền gộp).
> Rebase `origin/main` trước khi làm.
>
> | Phiên | Việc WAVE 4 | Worktree | Nhánh |
> |---|---|---|---|
> | automation | full parity + contract + events | clonebase-automation | module/automation |
> | workflow | full parity + **sửa GET /api/workflow/jobs 500→401** (fail-closed) + contract + events | clonebase-workflow | module/workflow |
> | kpi | full parity + contract + events | clonebase-kpi | module/kpi |
> | dashboard | full parity + contract + events | clonebase-dashboard | module/dashboard |
> | portal | full parity + contract + events | clonebase-portal | module/portal |
> | onboarding | full parity + contract + events | clonebase-onboarding | module/onboarding |
> | training | full parity + contract + events | clonebase-training | module/training |
> | **recruit (MỚI)** | port 5 bước từ Node `server/modules/recruit/`: `0028_recruit.sql` + `recruit.rs` | clonebase-recruit (launcher tự tạo) | module/recruit |
>
> **[x] automation (14/12, nhánh `module/automation`):** chạy tay đủ hành động (trừ `workflow`, webhook HTTPS) + sự kiện +
> `tests/contract/automation` 71/0 qua cổng. **Nền đọc `../MODULE-AUTOMATION.md` trước khi bật.**
> [~ treo: `workflow.rs` chưa mở hàm chuyển bước; `reqwest` chưa bật TLS]
>
> **Số migration:** recruit = **0028** (0027=esign; 0019 chừa trống vĩnh viễn). admin = 0029 (đợt sau).
> PII nặng (payroll/citizen/gpmb/ipm) vẫn CUỐI, CHỈ khi HCTH chốt.
>
> `[~ treo: tables — CHƯA đạt GATE]` Build bị hệ thống dừng vì thiếu RAM (14/12). Nhánh `module/tables` đã thêm
> events + `tests/contract/tables` (CHƯA build, CHƯA chạy test). Tiếp tục: build `platform-web`, rồi từ gốc kho:
> `node platform-rust/scripts/gate-tables.mjs <gốc kho> <thư mục node_modules> tables`.
>
> - [x] **kpi (14/12, nhánh `module/kpi`)** — ngang Node 76/77 tuyến + events; contract `kpi` 56/0, `kpi-goals` 136/0, cổng sạch. Chờ Nền gộp; chi tiết `docs/modules/kpi.md`.
>
> ### → LANE C (Antigravity) — PHASE 2 STEP 4 (hoàn thiện 29 view)
> Nối API thật cho module backend đã live (bỏ dữ liệu mẫu khi có thật), đồng bộ skeleton/empty/error/retry,
> responsive 375/768/1024/1440, dark mode, a11y cho cả 29 view. Nhánh `frontend/vue-ui`, build `.\build.ps1 ui`
> sạch watermark/console → push → báo HCTH. (Nền đã gửi brief qua agm.)

## 🌊 WAVE 6 (HCTH chốt 15/12) — ADMIN (module cuối non-PII) + RÈN WAVE 5
> ## ✅ WAVE 6 XONG (Nền gộp 15/12, main sắp cập nhật)
> - **admin** — port thật (admin.rs 1812 dòng + contract). Nền **mount** (mod admin + seed_perms + register "user" per-object + routes_with) và **BẬT** `PORTED_MODULES`. Boot-test `/api/admin/users` 401.
> - **tasks-parity** — ✅ UI `TasksView.vue` đọc mảng; backend Rust vốn đã trả mảng. Gộp.
> - **harden-a** — ✅ GATE meetings/assets/booking sạch (không phải sửa mã).
> - **harden-b** — tables/delegation/goals sạch; requests fail ở ký điện tử (lỗi Argon2 phía Node).
> - **🔧 LỖI AUTH (A) ĐÃ VÁ:** `/api/requests/{id}/sign-approve` trước **proxy sang Node**; Node `verifyPassword` chỉ đọc `scrypt$` → từ chối mật khẩu đúng sau khi cổng Rust nâng hash sang Argon2id.
>   Nền **native hóa** sign-approve (tách `esign::sign_doc` dùng lại + `flow::approve`; thêm `AppState.esign`), xác thực mật khẩu bằng `platform_core::auth::verify_password` (đọc CẢ scrypt lẫn Argon2id). Boot-test sign-approve **401 (native, hết 502 proxy)**. Build EXIT 0.
>   *Nợ đã biết:* esign sign native chưa đóng dấu PDF (nợ sẵn có của esign, không phải regression mới — cùng hành vi với ký esign trực tiếp đang live).
> **Còn (file lõi, harden-B nêu, chưa chặn live):** migrate.rs bỏ qua cột trùng trên DB-test; auth login/me trả `{user:{…}}`; workflow checklist cho requests-workflow. Để WAVE sau.
> **⛔ 4 module PII (`citizen,gpmb,ipm,payroll`) vẫn chưa giao — chờ HCTH chuẩn.**

## 🌊 WAVE 6 (HCTH chốt 15/12) — ADMIN (module cuối non-PII) + RÈN WAVE 5 [brief gốc]
> **Bối cảnh:** 24/29 phân hệ đã native. Còn 5: `admin` (non-PII) + `citizen,gpmb,ipm,payroll` (PII nặng — **để SAU CÙNG, chờ HCTH chuẩn, KHÔNG tự giao**).
> WAVE 6 làm nốt `admin` + rèn chắc 6 module vừa bật (chạy đủ contract qua cổng + kiem-tuyen, chưa ai chạy đủ bộ).
> **Launcher 1 lệnh:** `platform-rust/scripts/chay-wave6.ps1` mở **4 cửa** (chỉ 2 cửa build nặng → không nổ RAM như WAVE 5 chạy 8 cửa song song).
>
> | Phiên | Việc WAVE 6 | Worktree | Nhánh |
> |---|---|---|---|
> | admin | Port `server/modules/admin` (user/phòng ban/vai trò/quyền + cấu hình nền) sang Rust: migration (đánh số **0029** nếu thêm bảng) → service kiểm quyền 2 lớp → đăng ký thực thể per-object → `seed_perms` → routes **merge**. **admin KHÔNG vượt quyền thực thể đã đăng ký.** GATE: `tests/contract/admin` 100% qua cổng + `kiem-tuyen-gateway.mjs admin` sạch | clonebase-admin | module/admin |
> | tasks-parity | Sửa `/api/tasks` và `/api/tasks/projects` trả **MẢNG** như Node (hiện trả object) + cập nhật UI `web/` đọc theo + chạy `tests/contract/tasks` qua cổng | clonebase-tasksparity | module/tasks-parity |
> | harden-A | Chạy `tests/contract/{meetings,assets,booking}` qua cổng (binary main đã build) + `kiem-tuyen-gateway.mjs` cho 3 module đó; lỗi nào thì sửa file module rồi báo Nền | clonebase-hardenA | module/harden-a |
> | harden-B | Chạy `tests/contract/{tables,delegation,goals,requests}` qua cổng + `kiem-tuyen-gateway.mjs` cho 4 module đó; lỗi nào sửa rồi báo Nền | clonebase-hardenB | module/harden-b |
>
> **[~ treo: chờ Nền] admin (15/12, nhánh `module/admin`):** đã port phần lõi (33 tuyến, 34 tuyến còn chuyển Node);
> `kiem-tuyen` sạch; bộ mới `tests/contract/admin` đạt và `core` 158/158 khi **tách tuyến** (chưa phải "qua cổng" trọn vẹn). **GATE admin CHƯA đạt**
> do (1) migration 0006 lỗi trên CSDL Node, (2) `/api/auth/login` Rust khác Node. Chi tiết + đoạn gắn `main.rs`:
> `platform-rust/docs/MODULE-ADMIN.md`.

> **GATE để Nền gộp:** `tests/contract/<m>` 100% qua cổng **và** `kiem-tuyen-gateway.mjs` sạch. Đạt rồi → ghi `✅ GATE <m>` + báo Nền; **Nền** mới bật `PORTED_MODULES`/gộp. KHÔNG tự sửa `main.rs/.env/PORTED_MODULES`.
> **⛔ 4 module PII (`citizen,gpmb,ipm,payroll`): chưa giao.** Khi HCTH chuẩn mới mở WAVE 7 — port backend tại chỗ (SQLite), kiểm quyền 2 lớp + khóa per-object nghiêm, **KHÔNG** đưa PII lên Git, **KHÔNG** cho Antigravity chạm.
> **Antigravity Step 6:** rà QA 6 màn module vừa có API thật (meetings/goals/assets/tables/booking/delegation) + requests/tasks; **KHÔNG** đụng `admin` (auth/rbac) và 4 module PII.

> ✅ **GATE tasks-parity đạt (15/12, nhánh `module/tasks-parity`)** — `tests/contract/tasks` 217/217 qua cổng (bước
> `inproc-test.js` chỉ Node, bị bỏ qua); `kiem-tuyen-gateway.mjs tasks` 89/89 sạch. `/api/tasks`, `/api/tasks/projects`
> đã trả MẢNG sẵn trong main; đợt này sửa `web/src/views/TasksView.vue` đọc mảng (trước đó danh sách dự án rỗng).
> **Điều kiện khi chạy (CSDL tạm):** đánh dấu migration 6/10/11/12 đã áp (lỗi trùng cột); `/api/auth/*` đi thẳng Node.
> **→ Nền còn phải xử lý:** (1) `/api/auth/login` của cổng trả dạng phẳng, Node trả `{user:{…}}` ⇒ client test/UI đọc
> `.user` bị lệch (chạy bộ test trực tiếp qua cổng dừng ở 403); (2) `workspace.html` còn đọc `j.tasks`/`j.projects`,
> `demo.html` cũng vậy ⇒ danh sách rỗng; (3) form "Giao việc mới" của `TasksView.vue` không gửi `assignee_id` (API bắt buộc).

## 🌊 WAVE 5 (HCTH chốt 14/12) — BẬT 6 MODULE DORMANT + parity requests/tasks; Antigravity Step 5
> ## ✅ WAVE 5 XONG (Nền gộp 14/12, main `49403ed`)
> HCTH chạy launcher: 7/8 cửa push nhánh, phần lớn là **WIP chưa build** (máy thiếu RAM khi 8 cửa `cargo build` song song);
> `booking` không push (đã có sẵn code+mount trong main). Nền gộp nối tiếp (build 1 lần = không nổ RAM) và BẬT đủ **6 module**:
> - **goals, requests** — tự đạt GATE (contract + events), gộp đợt 1 → main `6f9b65f`.
> - **meetings, assets, tables, delegation, tasks** — WIP, Nền build chung → lộ 18 lỗi `u.full_name` (struct `User` chỉ có `username`),
>   đã sửa `u.full_name→u.username` trong meetings. Build **EXIT 0**.
> - **booking** — code sẵn trong main, bật kèm.
> Boot-test bản sao DB: cả 6 + goals/requests/tasks đều **401** (auth OK, không 500), `/ui` 200, không migration mới.
> → `.env PORTED_MODULES` nay có: …esign,recruit,**goals,meetings,assets,tables,delegation,booking** (tasks/requests đã có từ trước).
> **Còn nợ (chưa chặn gate build nhưng nên làm):** chạy đủ bộ `tests/contract/{meetings,assets,tables,delegation,tasks}` qua cổng
> + `kiem-tuyen-gateway.mjs` cho từng module; parity `tasks` đổi `/api/tasks`,`/api/tasks/projects` sang trả MẢNG như Node (UI cần đọc theo).
> Nhánh `module/*` đã gộp hết vào main — có thể xoá (origin còn: main + 5 nhánh module đã gộp + frontend/vue-ui).

> **[~ treo: máy thiếu bộ nhớ] meetings WAVE 5 (14/12), nhánh `module/meetings` — CHƯA đạt GATE, Nền CHƯA bật:**
> đã thêm `events.emit` (meeting.created/updated/deleted), thông báo trong app, chuyển "lần này và các lần sau" sang Node
> (trước trả 501), bộ `tests/contract/meetings`. Trên Node: meetings 34/34, meetings-booking 143/143. **Mã Rust mới CHƯA
> biên dịch** (build bị dừng vì thiếu RAM). CÒN: build + `cargo test meetings` → chạy 2 bộ qua cổng → `kiem-tuyen-gateway.mjs meetings`.

> HCTH: *"xoá nhánh thừa xong bắt đầu giao việc tiếp."* Đã xoá hết nhánh gộp/thừa — origin chỉ còn `main`.
> **Launcher 1 lệnh:** `platform-rust/scripts/chay-wave5.ps1` mở 8 cửa sổ PowerShell tự lấy việc dưới.
>
> **Bối cảnh:** 6 module **đã viết + mount** trong `main.rs` nhưng CHƯA có tên trong `PORTED_MODULES` nên
> gateway vẫn **proxy sang Node** (chưa phục vụ Rust): `meetings, goals, assets, tables, booking, delegation`.
> Việc của WAVE 5 là **đưa chúng qua GATE** để Nền bật. Thêm 2 module sớm còn nhiều route proxy cần parity.
>
> | Phiên | Việc WAVE 5 | Worktree | Nhánh |
> |---|---|---|---|
> | meetings | contract `tests/contract/meetings` 100% qua cổng + `kiem-tuyen-gateway.mjs` sạch + `events.emit` → đạt GATE | clonebase-meetings | module/meetings |
> | goals | như trên (OKR) | clonebase-goals | module/goals |
> | assets | như trên (Tài sản công) | clonebase-assets | module/assets |
> | tables | như trên (Bảng dữ liệu) | clonebase-tables | module/tables |
> | booking | như trên (Đặt lịch tài nguyên) | clonebase-booking | module/booking |
> | delegation | như trên (Uỷ quyền) | clonebase-delegation | module/delegation |
> | requests | **full parity** vs Node `server/modules/requests` (còn nhiều route proxy) + contract + events | clonebase-requests | module/requests |
> | tasks | **full parity + đợt sau** (nhãn/trường tùy chỉnh/SLA) + contract + events | clonebase-tasks | module/tasks |
>
> **[~ treo: máy thiếu bộ nhớ] tasks (14/12), nhánh `module/tasks`:** đã viết bản port Rust đủ tuyến Node (`tasks.rs` + `tasks/`), **CHƯA build, CHƯA test, CHƯA đạt GATE**. Còn: build → `tests/contract/tasks` qua cổng → `kiem-tuyen-gateway.mjs tasks`. Nền lưu ý: `/api/tasks` và `/api/tasks/projects` đổi sang trả MẢNG như Node (UI đang đọc `.tasks`/`.projects` cần sửa theo).
>
> **GATE để Nền bật:** `tests/contract/<m>` 100% qua cổng **và** `kiem-tuyen-gateway.mjs` sạch cho `<m>`.
> Đạt rồi → ghi `✅ GATE <m>` vào mục này + báo Nền; **Nền** mới thêm `<m>` vào `PORTED_MODULES`.
> CHỈ sửa `<m>.rs` (+ migration SỐ MỚI từ **0029** nếu thật sự thêm bảng). KHÔNG đụng
> `main.rs`/`.env`/`PORTED_MODULES`/`workspace.html`. Rebase `origin/main` trước. Theo GIAO THỨC XONG VIỆC.
> PII nặng (payroll/citizen/gpmb/ipm) vẫn CUỐI, CHỈ khi HCTH chốt.
>
> ✅ **GATE goals đạt (14/12, nhánh `module/goals`)** — qua cổng: `tests/contract/goals` 64/64 + `kpi-goals` 145/145;
> `kiem-tuyen-gateway.mjs goals` sạch; phát `goal.created|updated|deleted`; thêm nhật ký + thông báo như Node; bỏ việc
> `seed_perms` tự cấp `goals.manage` cho director/hr (Node không cấp). **→ Nền:** gộp nhánh rồi thêm `goals` vào `PORTED_MODULES`.
> ⚠️ Lỗi lõi còn mở: cổng không lên trên CSDL mới do Node tạo (migration 6/10/11/12 trùng cột); khi test đã đánh dấu
> đã áp trên CSDL tạm. Nếu CSDL triển khai từng được Node tạo cột `gl_*` mà Rust chưa áp 0012 thì sẽ gặp lỗi này.
>
> ### → LANE C (Antigravity) — PHASE 2 STEP 5
> Nối API thật cho 6 view sắp bật (meetings/goals/assets/tables/booking/delegation) + requests/tasks; bỏ dữ
> liệu mẫu khi có thật. Nhánh `frontend/vue-ui` (đã merge main làm UI chính; tạo nhánh mới từ main). Build
> `.\build.ps1 ui` sạch → push → báo HCTH. (Nền đã gửi brief qua agm.)

## 🔴 ƯU TIÊN SỐ 1 (HCTH chốt 11/12 chiều) — HỒ SƠ NHÂN SỰ (HRM)
> HCTH: *"cái quan trọng nhất là phải làm từ cái nhân sự."* ⇒ HRM được **nâng lên ưu tiên cao nhất** của
> Lane B (vượt trên automation/workflow/timeoff…). Nền đã sẵn authz 2 lớp + per-object, nên đủ điều kiện
> port HRM (điều kiện "chỉ khi Nền sẵn authz kỹ" ở cuối danh sách Lane B coi như ĐÃ ĐẠT).
>
> **Chia việc HRM:**
> - **Lane B (claude terminal)** — port BACKEND HRM sang Rust: migration schema `hrm_*` → service kiểm quyền
>   3 tầng → routes `crates/platform-web/src/hrm.rs`. Để migration + `hrm.rs` trong **worktree/nhánh riêng
>   `module/hrm`**; Nền gộp + thêm `hrm` vào `PORTED_MODULES`. Chi tiết brief gửi qua tin nhắn phiên.
> - **Lane Nền (phiên này)** — dựng UI HRM thật trong `workspace.html` (Nền sở hữu), wiring `/api/hrm/*`,
>   sẵn chờ backend Lane B. Sau đó gộp + bật module.
> - ⛔ **Antigravity TUYỆT ĐỐI KHÔNG đụng HRM** (PII — lệnh thường trực #4). Chỉ dùng lại vỏ non-PII
>   `mockups/hrm.html` đã có; việc mới của Antigravity ở mục Lane C bên dưới (D22–D24, non-PII).
>
> **Ranh giới bảo mật HRM (bắt buộc mọi lane):** KHÔNG commit PII thật / dump DB / mật khẩu lên Git;
> test chỉ dùng dữ liệu tổng hợp. Giữ **gating trường nhạy cảm** (CCCD/BHXH/lương/tài khoản): chỉ người có
> ĐÚNG quyền `hrm.manage` xem/sửa — **admin `*` KHÔNG tự có**. Scope theo phòng (`canViewProfile`): người
> thường chỉ xem hồ sơ của chính mình; trưởng phòng xem phòng mình phụ trách.
>
> **📋 BRIEF CHI TIẾT HRM CHO LANE B (nguồn sự thật — tự lấy, không chờ tin nhắn):**
> - CHUẨN BỊ: `git fetch origin`; dùng WORKTREE RIÊNG để không va checkout Nền + có target/ riêng:
>   `git worktree add ../clonebase-hrm -b module/hrm origin/main` rồi `cd ../clonebase-hrm`.
> - NGUỒN NODE `server/modules/hrm/`: đọc `migrations.js` (DDL), `service.js` (FIELDS/USER_FIELDS/SENSITIVE/
>   STAFF_TYPES/WORK_STATUS + hàm quyền), `routes.js` (bề mặt API), 9 tệp con positions/customfields/
>   documents/dependents/changes/decisions/templates/catalogs/movement.
> - **H1 — Migration `platform-core/migrations/0013_hrm.sql`:** port TOÀN BỘ bảng `hrm_*` (dialect SQLite,
>   ÉP LF, test-apply trên BẢN SAO app.db bằng `node -e "...DatabaseSync('copy.db').exec(sql)"` trước khi
>   commit; KHÔNG sửa migration đã áp — thêm số mới; BUMP comment `platform-core/src/migrate.rs`). Bảng:
>   hrm_profiles, hrm_contracts, hrm_contract_types, hrm_work_history, hrm_salary_history, hrm_rewards,
>   hrm_trainings, hrm_dependents, hrm_documents, hrm_doc_types, hrm_change_requests, hrm_decisions,
>   hrm_custom_fields, hrm_custom_values, hrm_job_positions, hrm_leave_reasons, hrm_templates (+ bảng khác).
> - **H2 — Service + routes LÕI `crates/platform-web/src/hrm.rs`** theo KHUÔN MẪU 5 BƯỚC (BAT-DAU-CHO-AI §5):
>   service kiểm quyền → đăng ký per-object (hrm_contract/hrm_profile/hrm_document/hrm_change_request/
>   hrm_decision/hrm_template) → seed_perms `hrm.manage`+`hrm.viewall` → routes MERGE (không nest), route
>   tĩnh TRƯỚC `{id}`, đủ PUT/DELETE. Endpoint lõi: `GET /people`, `GET|PUT /people/:uid`, CRUD thẻ con
>   (contracts/work/salary/rewards/trainings), `GET /reports`, `GET /export` (CSV), `GET|PUT /settings`,
>   `POST /reminders/run`.
> - **H3 (sau):** 9 tệp con + nhập Excel. Vướng → `[~ treo: lý do]`, sang mục kế.
> - KIỂM QUYỀN 3 TẦNG sao y Node, KHÔNG nới: (a) per-request; (b) per-object scope phòng (`canViewProfile`);
>   (c) gating trường nhạy cảm (CCCD/BHXH/mã số thuế/số tài khoản/lương) chỉ `hrm.manage` (`hasSensitive`),
>   **admin/`*` KHÔNG tự có**; danh sách `/people` phải `stripSensitive`.
> - SỞ HỮU TỆP: CHỈ `0013_hrm.sql` + `hrm.rs` + bump `migrate.rs`. KHÔNG đụng main.rs/.env/workspace.html/
>   demo.html/tasks.rs/requests.rs/news.rs (Nền). Mount `main.rs` + thêm `hrm` vào `PORTED_MODULES` là của Nền.
> - XONG: build `.\build.ps1` XANH (PowerShell, KHÔNG Bash|tail) → commit → rebase+push `module/hrm` →
>   `[x]/[~]` mục HRM → NHẮN NỀN (phiên "Clone Base") gộp. Nếu `tests/contract/hrm` chưa chạy được thì
>   tối thiểu prepare()-check toàn bộ SQL + boot sạch + `kiem-tuyen-gateway.mjs` sạch, ghi phần treo.
>
> **🚦 CHẠY SONG SONG (HCTH giao 11/12 chiều) — mỗi phiên 1 module, WORKTREE + NHÁNH + SỐ MIGRATION RIÊNG (dùng ĐÚNG số, đừng tự chọn để khỏi đụng):**
>
> | Module | Phiên | Worktree | Nhánh | Migration |
> |---|---|---|---|---|
> | hrm (Hồ sơ nhân sự) ✅ **ĐÃ GỘP** | hrm-backend | `D:\code banqlda\clonebase-hrm` | `module/hrm` | `0013_hrm.sql` (merge `dea570d`) |
> | docs (Văn thư NĐ30) | port-docs | `D:\code banqlda\clonebase-docs` | `module/docs` | `0014_docs.sql` |
> | drive (Tệp) | port-drive | `D:\code banqlda\clonebase-drive` | `module/drive` | `0015_drive.sql` |
> | chat (Tin nhắn) | terminal | `D:\code banqlda\clonebase-chat` | `module/chat` | `0016_chat.sql` |
> | timeoff (Nghỉ phép) | terminal | `D:\code banqlda\clonebase-timeoff` | `module/timeoff` | `0017_timeoff.sql` |
> | attendance (Chấm công) | terminal | `D:\code banqlda\clonebase-attendance` | `module/attendance` | `0018_attendance.sql` |
> **attendance — ĐÃ ĐẨY NHÁNH (11/12), CHỜ NỀN GỘP:** `0018_attendance.sql` + `crates/platform-web/src/attendance/`
> (engine.rs, svc.rs, r_core.rs 28 route, r_requests.rs 27 route, r_ext.rs 24 route, `seed_perms`+`seed_data`) —
> đủ endpoint khớp `server/modules/attendance` (routes.js + ext-routes.js), kiểm quyền 2 lớp, khóa bảng công/khóa
> phân ca giữ nguyên. `cargo check` sạch + tự dựng Router kiểm không trùng route (test tạm, đã xóa khỏi code).
> CHƯA chạy được `tests/contract/timeoff-attendance` vì `main.rs`/`PORTED_MODULES` do Nền sở hữu — cần Nền thêm
> `mod attendance;`, gọi `attendance::seed_perms(&db)` + `attendance::seed_data(&db)` lúc khởi động,
> `.merge(attendance::routes_with(db))`, rồi mới chạy gate. TODO còn ghi trong code: `syncComp` sang module
> timeoff (TODO(timeoff) — chưa cộng/thu hồi quỹ nghỉ bù từ làm thêm giờ), event bus
> `attendance.timesheet.approved` (TODO(events) — module Lương chưa nhận), xuất CSV/XLSX một số endpoint
> (`overtime`, `timesheet`, `timesheet/print`) tạm chuyển proxy sang Node.
> | esign (Ký số) | terminal | `D:\code banqlda\clonebase-esign` | `module/esign` | `0019_esign.sql` |
>
> **Chạy trên TERMINAL MÁY (tài khoản AI khác), KHÔNG mở phiên từ app Nền** (tránh ăn token phiên Nền).
> Mỗi terminal CHỈ tạo `<NNNN>_<m>.sql` + `<m>.rs` + bump comment `migrate.rs`; Nền ("Clone Base") sở hữu
> `main.rs`/`.env`/`PORTED_MODULES` → gộp + mount + bật khi terminal đạt gate và nhắn. ⛔ clonebase-d2 / phiên
> schema KHÔNG lấy các module đã giao ở bảng trên. Số migration kế tiếp còn trống bắt đầu từ `0020`
> (automation/workflow/…).
>
> **🆕 docs H3 (14/12, nhánh `module/docs`)** `[~]`: xong nội bộ, lưu trữ, giữ số, liên kết/nhãn/trường tùy chỉnh,
> sổ đăng ký/thống kê, contract test (16 đạt), events. **Vá 2 lỗi của bản H1+H2 đã gộp vào main:** văn bản MẬT
> lộ cho view_all/văn thư; truy vấn cột `users.is_active` không tồn tại (không trình/ký được). ⇒ **Nền gộp sớm.**
> Không cần đổi `main.rs`; khi bật nên đăng ký thêm per-object: `doc_internal`→`docs::internal::DocInternalEntity`,
> `doc_archive_file`→`docs::archive::DocArchiveEntity` (cần để đính tệp cho văn bản nội bộ/hồ sơ).
> **[~] TREO:** dấu chìm tệp mật (cần thư viện PDF), gửi thư (hành động gửi ra ngoài), mẫu in, nhập Excel (cần
> thêm dependency ở Cargo.toml — Nền), xlsx (CSV đã có), công việc liên kết, thông báo. Chi tiết: `docs/modules/docs.md`.
>
> **✅ docs (port-docs) — H1+H2 lõi XONG, đã push nhánh `module/docs` (commit `55dc646`):**
> `0014_docs.sql` (26 bảng doc_*, test-apply 2 lần trên SQLite :memory: — idempotent, không lỗi) +
> `crates/platform-web/src/docs.rs` (DocsService; `/api/docs/incoming` + `/api/docs/outgoing`: vào sổ
> → trình lãnh đạo chỉ đạo → phân công xử lý → hoàn thành; dự thảo → ký nháy → ký → cấp số giao dịch
> (không trùng số/ký hiệu trong năm, Điều 15 NĐ30) → phát hành; kiểm quyền per-request + per-object
> `DocIncomingEntity`/`DocOutgoingEntity` + `seed_perms`). Build-check: tạm wire `main.rs` cục bộ để
> `cargo check` xanh (full route mount, không injection warning) rồi **revert main.rs** — CHỈ 3 tệp
> `0014_docs.sql`/`docs.rs`/bump `migrate.rs` được commit, main.rs/.env không đụng.
> **[~] TREO sang đợt sau** (bảng đã có sẵn trong `0014_docs.sql`, không cần migration mới): văn bản
> nội bộ (`doc_internal*`), kho lưu trữ hồ sơ (`doc_archive_*`), văn bản mật (dấu chìm/tải bản gốc),
> nhãn/trường tùy chỉnh/tìm kiếm nâng cao, giữ số, gửi email, mẫu in, nhập Excel, CSV, UI thật.
> → **NHẮN NỀN**: gộp nhánh `module/docs`, thêm `docs` vào `PORTED_MODULES`, wire `main.rs` thật
> (mod docs; AppState.docs; registry.register "doc_incoming"/"doc_outgoing"; `docs::seed_perms`;
> `app.merge(docs::routes())`) theo đúng mẫu `requests`/`news` đã có.

## ✅ CẬP NHẬT 11/12 (Nền "Clone Base") — GỘP HRM + QUY TẮC THỨ TỰ MIGRATION
> **GỘP HRM:** `module/hrm` đã merge vào `main` (commit `dea570d`): `main.rs` mount `/api/hrm/*`, đăng ký
> per-object `hrm_contract`/`hrm_profile`, `PORTED_MODULES += hrm`. Boot-test trên BẢN SAO `app.db` cổng 8099:
> migration **0013 áp sạch**, mount OK, `/health`=200. UI HRM đã sẵn trong `workspace.html`. ⇒ `module/hrm`
> KHÓA, các lane KHÔNG đụng nữa.
>
> **⚠️ QUY TẮC THỨ TỰ MIGRATION (sqlx áp TĂNG DẦN và TỪ CHỐI số nhỏ hơn số đã áp vào DB):** Nền chỉ gộp
> migration vào `app.db` thật theo **ĐÚNG THỨ TỰ SỐ, LIỀN MẠCH**. Đã áp tới **0013**. ⇒ gộp kế tiếp phải là
> **0014 (docs)** → 0015 (drive) → 0016 (chat) → … Nếu nhánh số cao xong trước nhánh số thấp, Nền **GIỮ** nhánh
> đó và **CHỜ** nhánh số thấp xong rồi gộp một lượt theo thứ tự. Terminal cứ làm xong phần mình + push; việc xếp thứ tự ÁP là của Nền.
>
> **✅ CẬP NHẬT 11/12 (chiều) — ĐÃ GỘP ĐỢT 2 (commit `93a3a6a`):** Nền gộp **11 module** vào `main` một lượt:
> `drive 0015` · `chat 0016` · `timeoff 0017` · `attendance 0018` · `automation 0020` · `workflow 0021` ·
> `kpi 0022` · `dashboard 0023` · `portal 0024` · `onboarding 0025` · `training 0026`. (drive lấy từ code CHƯA
> commit trong worktree `clonebase-drive`.) Build EXIT 0; boot-test trên bản sao app.db: 11 migration áp sạch,
> **17/17 phân hệ mount**, auth chặn 401; gateway thật đã BẬT 17 phân hệ trên app.db. (Trước đó: `hrm` dea570d, `docs` 77945f9.)
> **⚠️ esign (0019) CHƯA viết dòng nào** (worktree `clonebase-esign` trống) ⇒ **0019 chừa trống vĩnh viễn**; khi xong đánh số **0027** (KHÔNG dùng lại 0019).
> **Theo dõi (sửa sau, KHÔNG chặn):** `GET /api/workflow/jobs` khi CHƯA đăng nhập trả **500** thay vì 401 — lane workflow sửa mã trạng thái (fail-closed 401).
>
> **Số migration module kế (0015–0026 ĐÃ GỘP, chừa 0019):** esign **0027** (đánh số mới, KHÔNG dùng lại 0019) ·
> recruit 0028 · admin 0029. ⛔ Module PII (payroll/lương, citizen/dân, gpmb, ipm) để CUỐI (0030+) và CHỈ khi HCTH chốt.

## 🎨 WAVE 9 — LÀM LẠI GIAO DIỆN `/ui` (24–25/12)

**Vì sao:** máy chủ đã đủ 29 phân hệ nhưng `/ui` chỉ là khung — ở các phân hệ dùng hằng ngày mới phủ
15–40% thao tác của giao diện cũ (`public/js/modules/<m>.js`). HCTH mở ra thấy "thiếu rất nhiều so với
Base/Lark". Thêm nữa CSDL thật `data/app.db` chưa có dữ liệu nghiệp vụ nên màn nào cũng hiện số 0.

**Đã làm**
- `platform-rust/docs/giao-dien/<m>.md` — 15 bảng đối chiếu: mỗi dòng = một thao tác + tuyến API +
  trạng thái `/ui` (Có / Một phần / Thiếu) + ghi chú cho người dựng. Nguồn: giao diện cũ Node.
- `platform-rust/docs/GIAO-ANTIGRAVITY-LAM-LAI-GIAO-DIEN.md` — lệnh giao: phạm vi, 7 lằn ranh bảo mật,
  môi trường, thứ tự 7 đợt, tiêu chí "xong".
- **BẢN CHẠY MẪU** `platform-rust/scripts/ban-mau.mjs`: cổng Rust **8180** + Node nền 8181, thư mục
  `data-demo/` (git-ignored), 16 tài khoản tên giả "… Mẫu", mật khẩu ngẫu nhiên ở `data-demo/ban-mau.json`.
  **Mọi việc dựng/kiểm giao diện chạy trên 8180 — KHÔNG đụng 8080/8081 (hệ thống thật).**
  `web/vite.config.js` đã mặc định proxy `/api` sang 8180.
- 4 lane FE (`fe/sync-1..4` → `fe/integrate` → `frontend/vue-ui`, PR #1) đã **làm lại cả 29 phân hệ**:
  415 tệp Vue, +57.864 dòng. Nhánh `frontend/vue-ui` đi trước `main` 41 commit, hợp nhất khô **sạch**.
- Nền (`d054e0a`): deep-link thông báo cho 18 phân hệ, tone toast, bỏ `AppShell` lồng ở 23 view,
  cờ quyền admin ở SideNav.

**Đang chạy (25/12)**
| Việc | Nhánh / nơi làm | Nội dung |
|---|---|---|
| Nạp dữ liệu mẫu | `platform-rust/scripts/ban-mau-nap.mjs` + `data-demo/` | sinh dữ liệu nghiệp vụ giả cho 29 phân hệ trên bản mẫu |
| Tệp dùng chung | `frontend/vue-ui` | `sanitizeHtml` đủ thẻ, huy hiệu tin chưa đọc, bỏ dữ liệu mẫu ở `modulesRegistry`, proxy `/vendor` |
| Vá máy chủ theo `THIEU-API.md` | `fix/be-ui-gaps` | meetings `agenda`, assets `perm.close`, drive `favorite`, chat `roles`/cờ webhook, `GET /api/hrm/meta`, giới hạn 5 MB nhập gpmb, cờ per-object ipm |

**Còn lại**
- Hợp nhất `frontend/vue-ui` → `main` sau khi kiểm trên bản mẫu có dữ liệu.
- 14 phân hệ chưa có bảng đối chiếu (`admin, assets, booking, citizen, dashboard, docs?, drive, hrm,
  kpi, meetings, onboarding, portal, tables, training, workflow`) — chỉ cần khi rà lại độ phủ.
- `/vendor/pdfjs` vẫn do Node phát (Rust proxy) — chấp nhận theo WAVE 8.4, ghi để nhớ.

## 🌊 WAVE 2 (HCTH giao 11/12 tối) — ✅ ĐÃ GỘP HẾT 7 MODULE (commit `93a3a6a`)
> **✅ 7 module wave-2 (automation/workflow/kpi/dashboard/portal/onboarding/training) ĐÃ GỘP vào `main` + BẬT.** Bảng dưới giữ để tham chiếu worktree/nhánh.
> terminal nào xong module hiện tại thì **tự lấy** 1 dòng dưới đây
> (worktree + nhánh + số migration ĐÃ TẠO SẴN). Mỗi terminal CHỈ tạo `<NNNN>_<m>.sql` + `<m>.rs` + bump
> `migrate.rs`; KHÔNG đụng `main.rs`/`.env`/`workspace.html` (Nền sở hữu). Xong → build xanh → push nhánh →
> NHẮN NỀN ("Clone Base") gộp. Khuôn mẫu 5 bước + bẫy: `BAT-DAU-CHO-AI.md` §5. Kiểm quyền 2 lớp sao y Node.
>
> | Module | Worktree | Nhánh | Migration | Nguồn Node |
> |---|---|---|---|---|
> | automation (Tự động hóa) | `D:\code banqlda\clonebase-automation` | `module/automation` | `0020_automation.sql` | `server/modules/automation/` |
> | workflow (Quy trình) | `D:\code banqlda\clonebase-workflow` | `module/workflow` | `0021_workflow.sql` | `server/modules/workflow/` |
> | kpi (KPI/Đánh giá) | `D:\code banqlda\clonebase-kpi` | `module/kpi` | `0022_kpi.sql` | `server/modules/kpi/` |
> | dashboard (Bảng điều khiển) | `D:\code banqlda\clonebase-dashboard` | `module/dashboard` | `0023_dashboard.sql` | `server/modules/dashboard/` |
> | portal (Cổng thông tin) | `D:\code banqlda\clonebase-portal` | `module/portal` | `0024_portal.sql` | `server/modules/portal/` |
> | onboarding (Hội nhập) | `D:\code banqlda\clonebase-onboarding` | `module/onboarding` | `0025_onboarding.sql` | `server/modules/onboarding/` |
> | training (Đào tạo) | `D:\code banqlda\clonebase-training` | `module/training` | `0026_training.sql` | `server/modules/training/` |
>
> Dự phòng khi còn rảnh: recruit (`0027`), admin (`0028`). PII vẫn để cuối.
> **Thứ tự ÁP:** Nền gộp theo số LIỀN MẠCH; wave-2 (0020+) CHỈ gộp SAU khi 0015–0019 đã vào `main`.

> **[~ treo: máy thiếu bộ nhớ] portal WAVE 4 (14/12):** nhánh `module/portal` — đã vá parity/kiểm quyền, thêm `tests/contract/portal`; test Rust 5/5, bộ hợp đồng 27/27 trên Node. **CÒN:** chạy lại bộ hợp đồng qua cổng Rust bằng binary mới + `kiem-tuyen-gateway.mjs`. Cổng Node không phát sự kiện nên không có `events.emit`. Việc cho Nền: xem `platform-rust/docs/MODULE-PORTAL.md`.
> **✅ portal (Lane B, 11/12) — backend Rust xong, CHỜ NỀN MOUNT:** nhánh `module/portal` — `0024_portal.sql` (bảng `portal_ical_tokens`)
> + `portal.rs` (+ `portal/tests.rs`, 3 test đạt). **Nền cần:** `mod portal;` + `portal::seed_perms(&db)` (rỗng, cổng không có quyền riêng)
> + `.merge(portal::routes_with(db.clone()))` (gồm cả `/api/public/portal/ical/{token}` — cần mở public, không qua auth cổng gateway). Chưa thêm `portal` vào PORTED_MODULES.
> **Nợ:** móc nối `module.portal(ctx,user)` của module khác (cổng đọc dự phòng trực tiếp bảng), URL tuyệt đối trong .ics, thẻ `summary` thâm niên, tài khoản khách chỉ lọc theo `allowed_modules`.

## 🔗 TÍCH HỢP CỔNG — trạng thái 10/12 + CHIA VIỆC
Chạy thử tích hợp toàn cảnh trên `app.db` thật (HCTH yêu cầu "ghép module đã làm cho coi"):
- ✅ **Gateway Rust `:8080` sống** — landing `/` + trang login `/app` render đúng; `/health`=200.
- ✅ **Đăng nhập + Bảng tin (news) chạy NATIVE Rust** — `/api/news` yêu cầu phiên (401 khi chưa đăng nhập),
  mount theo `PORTED_MODULES=news`. Đây là module đầu chạy thuần Rust end-to-end trên db dùng chung.
- ⛔ **Strangler proxy sang Node ĐANG KẸT** — chạy `PORT=8081 node server/index.js` thất bại:
  migration lõi Node `ADD COLUMN manager_id` **trùng cột** (migration Rust `0001_node_core` đã thêm vào
  `app.db`). Đây là việc **đối soát schema Node↔Rust trên DB THẬT + mã lõi Node** → KHÔNG tự sửa dưới sức
  ép (lệnh thường trực). ⇒ tasks/requests (và 27 module còn lại qua proxy) **chưa coi được** cho tới khi
  chọn 1 trong 2 hướng dưới.
- ⚠️ **Công việc (tasks) + Đề xuất (requests) mới chạy NATIVE phần LÕI** — đã chuyển dialect SQLite, thêm
  `0004_tasks.sql` + `0005_requests.sql`, wiring `main.rs`, bật `PORTED_MODULES=news,tasks,requests`.
  Gateway boot sạch, route mount, SQL `prepare()` hợp lệ. Commit `121e6a4` + `0a2c82c`.
  **ĐÍNH CHÍNH (10/12):** đây CHƯA phải "hoàn thiện" — mới ~20% endpoint: tasks 19/89, requests 12/55.
  Giao diện `/app` vẫn là `demo.html` (trang bấm thử API), KHÔNG phải UI sản phẩm. Xem CHUẨN MỚI dưới.

## 🎯 CHUẨN MỚI (HCTH chốt 10/12) — ÁP CHO MỌI LANE
> "Làm Rust HOÀN THIỆN. Module nào hoàn thiện thì mới báo hoàn thiện, xong bắt đầu nối UI vào — KHÔNG để demo."

Một module chỉ được gọi **HOÀN THIỆN** khi đủ CẢ 3:
1. **Đủ endpoint ngang Node** (đếm `grep -oE "r\.(get|post|put|delete)\('..'" server/modules/<m>/*.js`).
   Hiện trạng: tasks **19/89**, requests **12/55**, news (kiểm lại). KHÔNG báo xong khi còn thiếu.
2. **Kiểm thử đạt**: contract test / `prepare()` toàn bộ endpoint trên `app.db` thật, giữ **kiểm quyền 2 lớp**
   + khóa xóa tệp trình ký (lệnh thường trực #2).
3. **UI thật nối vào** (từ `mockups/` → wiring API, thay trang demo). Không còn `demo.html` cho module đó.

- **tasks — tiến độ:** [x] B1 schema đầy đủ (0006_tasks_full.sql, 22 bảng, push `c93587e`). [~] B2 service+70 route
  còn thiếu (recurring, templates, views, fields, labels, deps, milestones, gantt, import/export, report, docs
  dự án, bulk, clone/move/flags). [ ] B3 contract test. [ ] B4 UI thật. ⇒ **Lane Nền đang làm, các lane khác
  KHÔNG đụng tasks.**

**CHIA VIỆC (10/12):**
- **Lane Nền (phiên này)** — đang đưa **tasks lên HOÀN THIỆN** theo CHUẨN MỚI (schema đủ xong `c93587e`;
  tiếp: service+route, rồi UI). Mật khẩu admin đã được HCTH đặt lại (dev) để đăng nhập `/app` kiểm tra — KHÔNG ghi mật khẩu vào Git.
- **Lane Module (clonebase-d2)** — **KHÔNG đụng** `tasks.rs`/`requests.rs`/`main.rs` (Nền đang làm); cứ chạy
  tiếp meetings → booking → goals → … như brief.
- **Lane Thiết kế (Antigravity)** — D1–D14 xong (51/51 mockup); áp quy tắc sinh việc / hỗ trợ mockup module mới.
- **QUYẾT ĐỊNH HCTH:** muốn coi NGAY toàn bộ 29 module qua proxy Node thì phải **đối soát migration Node↔Rust**
  trên `app.db` (đụng lõi Node + db thật) — cần HCTH đồng ý; hoặc đi đường **native từng module** (an toàn hơn,
  chậm hơn) như Nền đang làm.

## 🆕 GIAO 11/12 — Nền đã GỘP 6 module của porter lên main + chia việc kế
Nền đã hợp nhất nhánh `module/meetings` (+46 commit) vào `main` (commit `b38c798`): 14 file module
(meetings/goals/assets/assets_http/assets_moves/assets_audits/assets_reports/tables_formula/
tables_http/tables_svc/booking/delegation + 2 bộ contract test) + deps (`qrcode`,`getrandom`) + wiring
`main.rs` (mount theo cờ `PORTED_MODULES`). Build XANH, gateway boot sạch. GIỮ bản tasks/requests của Nền
(đầy đủ hơn porter). **Vướng còn lại:** `app.db` CHƯA có bảng của 6 module (`ast_*`,`tbl_*`,`dl_*`,`mt_*`,
`bk_*`,`goal_*`) ⇒ gọi API báo `no such table`. Vì vậy `PORTED_MODULES` tạm giữ `news,tasks,requests`.

### → LANE B (Module) — việc kế: ĐƯA 6 MODULE CHẠY NATIVE (ưu tiên theo gate đã đạt)
1. `git fetch && git rebase origin/main` (lấy `b38c798` — code 6 module đã trên main).
2. Mỗi module theo thứ tự **assets → tables → delegation → meetings → booking → goals**: viết migration
   schema Rust `platform-core/migrations/000N_<module>.sql` port đúng DDL từ `server/modules/<module>/*.js`
   (dialect SQLite — Node dùng node:sqlite nên gần như copy nguyên), ép **LF**, test-apply trên BẢN SAO
   `app.db` bằng `node -e "new DatabaseSync('copy.db').exec(sql)"` TRƯỚC khi commit; **KHÔNG** sửa migration
   đã áp (checksum sqlx) — luôn thêm số mới; nhớ **bump comment trong `migrate.rs`** để buộc nhúng lại.
   Số bảng tham chiếu: assets ~13, tables ~7, delegation ~1, meetings ~15, booking ~5, goals ~8.
3. Chạy `tests/contract/<module>` + `kiem-tuyen-gateway.mjs` trên `app.db` thật → **100% qua cổng**.
4. Đạt gate → migration `.sql` để trong nhánh mình; `migrate.rs` bump + thêm tên vào `PORTED_MODULES` để
   **Nền gộp** (Nền sở hữu `.env`/`main.rs`/core — tránh va file lõi). Ghi `[x]` + commit vào backlog.
> ⛔ **KHÔNG đụng** `workspace.html`/`demo.html`/`tasks.rs`/`requests.rs`/`news.rs` (Nền đang dựng UI thật).
> Treo mục nào vướng → `[~ treo: lý do]`, sang mục kế. Chạy tới hết usage limit.

### → LANE C (Thiết kế/Antigravity) — D22: BÀN GIAO DỰNG cho 6 module mới
- [x] **D22 (XONG)** — Như D19 nhưng cho **assets · tables · delegation · meetings · booking · goals**: ánh xạ mockup
  (`mockups/<m>.html`) → route thật (`crates/platform-web/src/<m>*.rs`) + component +
  token + đủ states, ghi `docs/lark/D22-build-handoff-batch2.md`. Vẫn CHỈ `docs/lark/*.md` + `mockups/*.html`,
  non-PII, tự merge.

### → LANE C (Antigravity) — GIAO THÊM 11/12: D23–D24 (sau D22, vẫn non-PII, docs/lark + mockups, tự merge)
- [x] **D23 — Đối chiếu UI THẬT ↔ mockup/design-system.** Nền đã dựng app sản phẩm thật tại `/app`
  (`crates/platform-web/src/workspace.html`: app-shell + news + tasks + requests, sắp thêm HRM). Đã đối chiếu
  với `DESIGN.md` / `tokens.css` + `00-design-system.md` + `mockups/*.html`:
  xuất `docs/lark/D23-ui-parity.md` liệt kê lệch token/gradient/màu tím/mobile ≤860px/bắt lỗi `!r.ok`,
  kèm mockup đề xuất `mockups/d23-workspace-parity.html`. KHÔNG sửa `workspace.html`.
- [x] **D24 — Bàn giao dựng cho batch kế (non-PII).** Như D19/D22 nhưng cho **automation · workflow** (2 module
  Lane B sắp port): ánh xạ `mockups/automation.html`/`workflow.html` → route dự kiến + component + token + đủ
  states → `docs/lark/D24-build-handoff-batch3.md`. ⛔ KHÔNG làm cho hrm/payroll/citizen/gpmb/ipm (PII).
> Hết D24 → áp QUY TẮC SINH VIỆC. KHÔNG dừng tới hết usage limit.

## GIAO THỨC XONG VIỆC (DONE) — làm đúng thứ tự, KHÔNG chờ người
Mỗi khi hoàn thành một mục trong lane của bạn:
1. **Kiểm thử đạt** mục đó (build OK; nếu là module: `tests/contract/<m>` chạy — xem gate bên dưới).
2. **Commit** (danh tính repo-local đã cấu hình) + ghi rõ việc đã làm.
3. **Đồng bộ:** `git fetch && git rebase origin/main` nhánh của bạn, rồi **push nhánh**.
4. **Ghi tri thức (KHO CHÍNH = git + Obsidian).** Tạo/cập nhật 1 file `.md` non-PII tóm tắt kiến trúc/
   nghiệp vụ việc vừa làm (đặt trong `platform-rust/docs/` hoặc vault Obsidian). **NotebookLM nay chỉ
   BEST-EFFORT, KHÔNG bắt buộc:** notebook đã đầy **50 nguồn** (trần mỗi notebook) nên đẩy lẻ trả lỗi 400;
   `day-notebooklm.ps1` đã sửa để **chỉ cảnh báo rồi tiếp tục** (không làm khựng vòng lặp). Tri thức được
   **gom tự động mỗi ngày** về 1 file tổng `platform-rust/docs/TRI-THUC-TONG-HOP.md` bằng
   `scripts\tong-hop-tri-thuc.ps1` (Task Scheduler 23:30, gom từ Obsidian + docs). ⇒ **TUYỆT ĐỐI không
   dừng vì NotebookLM.** (Dọn/gộp 50 nguồn để bật lại NotebookLM: việc thủ công của HCTH trên web.)
5. **Cập nhật backlog:** đánh dấu `[x]` mục vừa xong **trong lane của bạn**, ghi commit; đánh dấu
   `[~] (đang làm — <tên AI>)` cho mục kế tiếp bạn vừa nhận. **Chỉ sửa mục trong lane của mình.**
6. **Hợp nhất khi đạt gate** (xem từng lane) rồi **tự lấy mục kế tiếp** và làm tiếp — lặp lại.
   🔁 **CHẠY LIÊN TỤC TỚI HẾT LIMIT:** làm hết mục này sang mục khác, KHÔNG đợi người giao, cho đến khi
   (a) hết mục trong lane → mở rộng theo **quy tắc sinh việc** cuối lane (hoặc tự sinh mục mới cùng khuôn
   mẫu); (b) chạm **ranh giới bảo mật / hành động không đảo ngược** → ghi chú, để người quyết; hoặc
   (c) **hết hạn mức dùng (usage limit)** của chính phiên. **NotebookLM đầy/lỗi, hoặc 1 mục vướng, KHÔNG
   phải lý do dừng** — ghi `[~ treo: lý do]` rồi **sang mục kế**. Không bịa, không đoán.

**Quy tắc chống va chạm:** mỗi lane một nhánh + worktree riêng; chỉ AI chính (lane Nền) sửa file lõi
dùng chung (`main.rs`, `proxy.rs`, `auth.rs`, core, `Cargo.toml`, `DESIGN.md`, `demo.html`). Lane khác
cần đổi file chung → để trong nhánh mình + ghi vào backlog cho lane Nền gộp.

---

## LANE A — NỀN (AI chính, nhánh `nen/sqlite-cong`)
Gate hợp nhất: build OK + không phá route lõi. Sở hữu file lõi dùng chung.
- [x] Gating `PORTED_MODULES` ở gateway (commit `7204e3f`, đã vào main `cbeb08e`).
- [x] Chiến lược chuyển SQLite (neo theo lược đồ Node) — `platform-rust/docs/02-CHUYEN-SQLITE.md`.
- [x] **A1** — Plumbing SQLite (Cargo `sqlite` + `db.rs` SqlitePool WAL/busy_timeout + `lib.rs` alias +
      tạm tắt module) — **core biên dịch OK**, commit `17865a9` (nhánh `nen/sqlite-cong`).
- [x] **A2** — Core SQL theo lược đồ Node (seed/bootstrap/auth/rbac/scope + migration `0001_node_core`,
      phiên khớp `sessions.id`=sha256(token), giờ địa phương). **ĐÃ KIỂM THẬT:** gateway chạy trên
      `app.db`, đăng nhập admin (`perms:["*"]`), `/api/auth/me` + `/_platform/users` OK. Commit `c231575`
      **đã vào main**. (Redis thành tùy chọn; `platform-migrate` PG nghỉ hưu.)
      ✅ **MỞ KHÓA LANE B:** rebase `origin/main`, `.\build.ps1 run -p platform-web` (cổng 8080 chạy trên
      `../data/app.db`), rồi test module qua cổng + merge theo mẻ.
- [x] **A3** — Cầu nối sự kiện Rust→Node. `events.rs` (fire-and-forget POST `/_internal/events` + secret),
      tuyến Node `server/core/internal-events.js` (chỉ loopback + `INTERNAL_EVENT_SECRET`, timingSafeEqual
      → `ctx.events.emit`), proxy **chặn `/_internal/*`** (404). **ĐÃ KIỂM:** 2 unit test Rust + 7 test Node
      đạt; gateway boot OK + `/_internal`→404, route thường→502. Commit `d2de326` **đã vào main**.
      ⚠️ **Kèm vá lỗi chặn boot:** `0001_node_core.sql` bị autocrlf→CRLF làm lệch checksum sqlx ("migration 1
      has been modified") — đã đưa LF + thêm `.gitattributes` (*.sql=LF). **Gateway lại boot được trên app.db.**
- ➡️ **NỀN TẠM CHUYỂN SANG LANDING PAGE** (HCTH giao 09/12): dựng landing page public 3D cao cấp (xem mục
      cuối Lane A). Các việc Nền còn lại (A4 + fold DESIGN) **giao Lane B** — xem dưới.
- [x] **A4 — news + tasks + requests XONG NATIVE (Nền 10/12)** — `news` (`75c2467`, `0002_news.sql`),
      `tasks` (`121e6a4`, `0004_tasks.sql`), `requests` (`0a2c82c`, `0005_requests.sql`): đều mirror schema
      Node → SQLite, dialect chuyển (`$n`→`?n`, `to_char`/`::cast` bỏ, `now()`→`datetime`, `string_agg`→
      `group_concat`, `= ANY`→`IN` inline, `seed_perms` khớp `role_permissions(role_id,perm_code)`), wiring
      `main.rs`, bật `PORTED_MODULES=news,tasks,requests`. Gateway boot sạch + prepare-check SQL hợp lệ.
      **DÙNG 3 module này LÀM MẪU** để port tiếp. → **Terminal/Lane B**: port phần còn lại (meetings →
      booking → …); **KHÔNG đụng** tasks/requests/news nữa. Trước khi sửa `main.rs`/migration phải
      **rebase `origin/main`** (lấy 3 commit trên). Bẫy đã gặp: `build.ps1` qua Bash + `| tail` nuốt mã lỗi
      (binary không cập nhật) → build bằng PowerShell; `role_permissions` dùng `perm_code` KHÔNG phải
      `permission_id`; `permissions` cần cột `module,name`.
- [x] **Fold DESIGN.md (Nền — XONG 09/12)** — đã gom token/thành phần Antigravity từ
      `docs/lark/00-design-system.md` vào `DESIGN.md`: thêm §2.1 Dark Mode (`[data-theme="dark"]`),
      §5.1 Danh mục thành phần (`.timeline`, `.parallel-branches`, `.delegation-banner`, app-shell,
      flow-canvas, bitable, kanban, wiki, kpi, slot-mask…), 9 token (`--brand-ink`, `--focus-ring`,
      `--accent-hover`…) và `.table-wrap` vào checklist. DESIGN.md giữ nguyên 100% token gốc.
- [x] **Landing page public (Nền — XONG 09/12)** — trang chủ `/` kiểu công ty công nghệ: hero 3D Three.js
      (skyline neon + bloom + phản chiếu), GSAP reveal + đếm số, Lenis cuộn mượt, thẻ nghiêng 3D + nút nam châm,
      marquee 29 phân hệ; guard no-js + `prefers-reduced-motion`; theo DESIGN.md (navy/sky, Be Vietnam Pro,
      Lucide). `platform-rust/landing.html` phục vụ ở `/` (demo cũ dời `/app`). Commit `3daa77f` (bản sịn) +
      `a3313a6` (sửa giựt cuộn: gỡ xung đột `scroll-behavior`↔Lenis + bỏ will-change/mix-blend thừa).
      **Nâng cấp thêm 09/12 (Nền, append-only, không đè Antigravity):** `9dfc96c` nav scroll-spy + scroll-padding;
      `0486012` favicon SVG + theme-color/OG/Twitter meta + phím tắt `/`·`Ctrl+K` + nút lên-đầu-trang;
      `a94f412` count-up KPI 94.2% + seam sáng↔tối mục Bảo mật + sửa a11y h1; `ed0e32e` JSON-LD + audit mobile 375px (đạt).

## LANE B — MODULE (Claude terminal, nhánh `module/<tên>` — mỗi module 1 nhánh)
> 🚦 **VIẾT TRƯỚC — KHÔNG DỪNG CHỜ NỀN.** Lane B không chờ A2. Với mỗi module: đọc schema Node ở
> `server/modules/<module>/`, viết service **dialect SQLite** (`?` thay `$n`, mảng→`IN (?,…)`, lấy i64),
> `cargo build -p platform-web` **sạch** là XONG phần viết → commit + push nhánh `module/<tên>` →
> NotebookLM → **sang module kế ngay**. Việc chạy `tests/contract/<m>` qua cổng + merge vào main gom theo
> **mẻ** NGAY SAU khi Nền báo A2 xong. Nhờ vậy lúc nền sẵn sàng đã có sẵn nhiều module để test+merge loạt.
> Gate merge (khi tới mẻ): `tests/contract/<module>` **100% qua cổng** + `kiem-tuyen-gateway.mjs` sạch.
> 🔁 **KHÔNG DỪNG:** nếu 1 module vướng (schema phức tạp/đụng nền chưa sẵn) → ghi `[~ treo: lý do]` và
> **sang module kế ngay**. Hết danh sách → quay lại mục treo, rồi mở rộng phần "đợt sau" của từng module
> đã port (nhãn/trường tùy chỉnh/phụ thuộc/SLA/thông báo…). Chạy tới hết usage limit.

Thứ tự viết (non-PII trước, PII-nặng CUỐI) — làm liên tục từ trên xuống:
- [x] **meetings** (Cuộc họp) — schema native XONG (`0010_meetings.sql`, 15 bảng mt_*).
- [x] **booking** (Đặt phòng/tài nguyên) — schema native XONG (`0011_booking.sql`, 5 bảng bk_*).
- [x] **goals** (Mục tiêu/OKR) — schema native XONG (`0012_goals.sql`, 8 bảng gl_* — tiền tố THẬT gl_).
- [x] **assets** (Tài sản) — schema native XONG (`0007_assets.sql`, 13 bảng ast_* + role asset_manager).
- [x] **tables** (Bảng dữ liệu nhiều chiều — kiểu Lark Base) — schema native XONG (`0008_tables.sql`, 7 bảng tbl_*).
- [ ] **automation** (Liên kết tự động/bot)
- [ ] **workflow** (Quy trình)
- [x] **delegation** (Ủy quyền) — schema native XONG (`0009_delegation.sql`, 1 bảng dl_delegations).
  > 🆕 GIAO 11/12 (Lane B): 6 migration trên đã port DDL từ `server/modules/*`, test-apply OK trên bản sao
  > app.db, áp tuần tự không xung đột (49 bảng), build platform-web XANH, gateway bật đủ 6 module boot sạch
  > → app.db thật đã có 49 bảng (sqlx ghi migration 7-12), **hết "no such table"** (401 auth, route native).
  > `kiem-tuyen-gateway` sạch (0 nuốt nhầm, 0 405). Push nhánh **`module/schema-native`** (`335378e`).
  > **CHỜ NỀN GỘP:** merge 6 file `.sql` + bump `migrate.rs` + thêm `assets,tables,delegation,meetings,booking,goals`
  > vào `PORTED_MODULES` của `.env`/main. `tests/contract/<m>` qua cổng CHƯA chạy (cần Node tham chiếu + phiên
  > đăng nhập + handler route là của Nền).
- [ ] **timeoff** (Nghỉ phép) · **attendance** (Chấm công)
- [ ] **drive** (Tệp) · **esign** (Ký số) · **chat** (Tin nhắn)
- [ ] **kpi** · **dashboard** · **portal** · **onboarding** · **training** · **recruit** · **docs** (Văn thư NĐ30)
- [~] **hrm** (Hồ sơ nhân sự) — 🔴 **ƯU TIÊN SỐ 1**. Lane B ĐÃ XONG H1+H2 trên nhánh `module/hrm`
  (push `df4975d`): migration `0013_hrm.sql` (20 bảng `hrm_*`) + `crates/platform-web/src/hrm.rs`
  (kiểm quyền 3 tầng, `GET /people`, `GET|PUT /people/{uid}`, thẻ con contracts/work/salary/rewards/
  trainings, `reports`, `export` CSV, `settings`, `reminders/run`; thực thể `hrm_contract`/`hrm_profile`).
  Build + 4 unit test XANH; `kiem-tuyen-gateway.mjs hrm --all` 0 nuốt nhầm/405. H3 (positions/
  custom-fields/documents/dependents/changes/decisions/leaves/templates/catalogs/movement/edit-policy/
  import Excel) CHƯA port — rơi Node qua proxy. **CẦN NỀN**: mount `mod hrm;` + `hrm::routes_with(...)`
  + `hrm::seed_perms` + đăng ký `EntityRegistry` (`hrm_contract`, `hrm_profile`) trong `main.rs`, thêm
  `hrm` vào `PORTED_MODULES` kèm proxy tĩnh cho các tuyến H3 (giống `booking`/`goals`), rồi dựng UI.
  - [x] **H3** (nhánh `module/hrm-h3`, 14/12): thêm `hrm/h3.rs` + `hrm/h4.rs`; contract `hrm` qua cổng 275/275,
    `kiem-tuyen-gateway.mjs hrm` sạch. Còn ở Node: templates .docx, import Excel, xlsx. **Chờ Nền gộp.**
    ⚠️ Nền xem `platform-rust/docs/HRM-H3.md` mục "Việc cần lane Nền" (~~login cổng bỏ qua 2FA~~ — ĐÃ VÁ 29/12/2026, xem HRM-H3.md; gateway không boot trên DB Node mới).
- [ ] *(CUỐI, PII-nặng, sau HRM)* **payroll** · **citizen** · **gpmb** · **ipm**

## LANE C — THIẾT KẾ (Antigravity, nhánh `thiet-ke/lark`)
Chỉ tạo `platform-rust/docs/lark/*.md` + `platform-rust/mockups/*.html` (file riêng). Gate hợp nhất:
chỉ chạm 2 thư mục đó → được tự merge vào main. **KHÔNG** chạm code/auth/PII (xem ANTIGRAVITY-thiet-ke.md).
- [x] requests-approval, meetings, chat, tables (đặc tả + mockup) — đã vào main `ed99379`.
- [x] **automation** (bot/luồng tự động kiểu Lark) — đặc tả + mockup
- [x] **portal / workplace** (cổng ứng dụng kiểu Lark) — đặc tả + mockup
- [x] **goals / OKR** (kiểu Lark OKR) — đặc tả + mockup
- [x] **docs / wiki** (soạn thảo cộng tác + wiki cây kiểu Lark Docs) — đặc tả + mockup
- [x] **timeoff + attendance** (nghỉ phép + chấm công kiểu Lark Attendance) — đặc tả + mockup
- [x] **drive + esign** (tệp + ký số) — đặc tả + mockup
> 🚦 **CÒN VIỆC — KHÔNG DỪNG. Làm tiếp hàng đợi dưới (thiết kế gần như vô tận, cứ xuống từng mục):**
- [x] **kpi + dashboard** (theo dõi OKR + bảng điều khiển kiểu Lark) — đặc tả + mockup
- [x] **onboarding + training + recruit** (nhập môn / đào tạo / tuyển dụng kiểu Lark) — đặc tả + mockup
- [x] **00-design-system.md** — GOM mọi token/thành phần dùng lại từ toàn bộ mockup thành 1 hệ thống
      thiết kế chung (màu, chữ, nút, thẻ, `.timeline`, `.parallel-branches`…) để Nền fold vào DESIGN.md.
- [x] **Trạng thái rỗng / lỗi / mobile** cho các mockup đã có (empty-state, error, bố cục ≤768px).
- [x] **Vỏ UI non-PII cho module dân/nhân sự** (hrm · payroll · citizen · gpmb · ipm) — CHỈ bố cục +
      nhãn + ô giả lập **KHÔNG dữ liệu thật, KHÔNG PII** (tuân thủ lệnh thường trực Antigravity). (hoàn tất đợt 1 Lane C — Antigravity)

### 🚦 LANE C — HÀNG ĐỢI MỞ RỘNG (SÂU, GẦN VÔ TẬN — làm liên tục tới hết limit)
Vẫn CHỈ `platform-rust/docs/lark/*.md` + `platform-rust/mockups/*.html`, non-PII, tự merge. Đi từ trên
xuống; mỗi mục xong → DONE protocol → mục kế. Hết thì áp **quy tắc sinh việc** ở cuối. Dùng kỹ năng
`k-ui-ux` + DESIGN.md (app shell, token, icon Lucide, KHÔNG emoji).

**D1 — Bộ màn hình ĐẦY ĐỦ cho TỪNG module.** Mỗi module 1 mockup đủ trạng thái: danh sách + bộ lọc/sắp
xếp · chi tiết · form tạo/sửa · rỗng · lỗi · loading skeleton · mobile ≤768px · (nếu có duyệt) thẻ duyệt
nhanh mobile kiểu Lark. Thứ tự:
- [x] news · [x] tasks · [x] requests · [x] meetings · [x] booking · [x] goals · [x] assets · [x] tables
- [x] automation · [x] workflow · [x] delegation · [x] timeoff · [x] attendance · [x] drive · [x] esign
- [x] chat · [x] kpi · [x] dashboard · [x] portal · [x] onboarding · [x] training · [x] recruit · [x] docs
- [x] *(vỏ non-PII, KHÔNG dữ liệu thật)* hrm · payroll · citizen · gpmb · ipm

- [x] **D2 — Thư viện thành phần (component gallery).** 1 mockup liệt kê MỌI biến thể: nút (chính/phụ/ghost/ok/
warn/danger/disabled/loading) · input/select/textarea/checkbox/radio/switch · bảng (sort, phân trang, chọn
hàng) · chip/badge · tabs · modal · drawer · tooltip · toast · breadcrumb · stepper · pagination · avatar ·
progress. Ghi token dùng cho mỗi cái (để Nền fold vào DESIGN.md). (`d2-component-gallery`)

- [x] **D3 — Mẫu Lark nâng cao** (nguồn cảm hứng Lark, KHÔNG sao chép thương hiệu): thẻ duyệt mobile + nút duyệt
nhanh trong thông báo · @mention + thread chat · kanban/lịch/gallery view cho tables · Gantt/timeline cho
tasks · bộ lọc nâng cao (điều kiện lồng) · command palette (lệnh nhanh). (`d3-lark-patterns`)

- [x] **D4 — Dark mode** cho design-system + áp cho toàn bộ 42 mockup (biến thể `[data-theme="dark"]` + nút Sáng/Tối, kiểm tương phản ≥4.5:1). (`d4-dark-mode`)

- [x] **D5 — Trang đăng nhập + first-run onboarding** (CHỈ UI, không auth thật, không dữ liệu). (`d5-login-onboarding`)

- [x] **D6 — Icon set kiểu Lucide** chuẩn hóa cho mọi module (1 file sprite SVG + bảng tên icon→module). (`d6-icons-sprite`)

- [x] **D7 — Rà soát khả dụng (accessibility)**: duyệt lại mọi mockup, ghi chú & sửa contrast/focus-ring/aria/
touch 44px theo k-ui-ux; xuất `docs/lark/AY-accessibility.md`. (42/42 mockup đạt chuẩn; đã tách đủ vỏ non-PII 1-1 `hrm/payroll/citizen/gpmb/ipm.html` và hoàn thiện bản fold trong `00-design-system.md`)

**QUY TẮC SINH VIỆC (khi hết D1–D7):** còn module nào chưa đủ bộ màn hình D1 → làm tiếp; rồi bổ sung biến
thể/trạng thái còn thiếu. Thiết kế là vô hạn — **KHÔNG dừng trừ khi hết usage limit.**

---

## 🆕 BACKLOG MỞ RỘNG (giao thêm 09/12 — để không lane nào đứng chờ)

### LANE C — D8→D14 (Antigravity đã xong D1–D7; đây là hàng đợi MỚI; vẫn CHỈ `docs/lark/*.md` + `mockups/*.html`, non-PII, tự merge)
- [x] **D8 — Đặc tả chuyển động (motion spec)**: micro-interaction, transition vào/ra, skeleton loading, thời lượng toast, chuyển trang; kèm 1 mockup demo. Dùng GSAP preset trong k-ui-ux. (`d8-motion-spec`)
- [x] **D9 — Biến thể landing/marketing**: 2–3 hướng hero + khối section thay thế cho trang public (bổ trợ `landing.html` của Nền) — đặc tả + mockup, KHÔNG sao chép thương hiệu. (`d9-landing-variants`)
- [x] **D10 — Mẫu thông báo & email** (in-app + email HTML, non-PII): yêu cầu duyệt, nhắc hạn, bản tổng hợp ngày — mockup + token. (`d10-notification-templates`)
- [x] **D11 — Bố cục in / báo cáo**: bản in văn thư NĐ30, báo cáo KPI, biên bản họp — mockup + CSS `@media print`. (`d11-print-layouts`)
- [x] **D12 — Bộ biểu đồ (data-viz)**: chọn loại biểu đồ cho từng dashboard, token màu biểu đồ, bảng màu tiếp cận — đặc tả + gallery mockup. (`d12-dataviz`)
- [x] **D13 — App-shell di động**: bottom-nav ≤5, điều hướng mobile, safe-area, cử chỉ — đặc tả + mockup. (`d13-mobile-shell`)
- [x] **D14 — Minh hoạ empty-state & tour onboarding** (SVG non-brand) — mockup. (`d14-illustration-tour` · tổng cộng 51/51 mockup đạt kiểm tra A11y & DESIGN.md)

### 🆕 LANE C — D15→D21 (GIAO 10/12, Nền điều phối — gắn với hệ thống THẬT; vẫn CHỈ `docs/lark/*.md` + `mockups/*.html`, non-PII, tự merge)
> Ưu tiên theo thứ tự: **D19 + D21 trước** (bắc cầu mockup → app thật, Nền đang dựng app-shell native) rồi D15→D18, D20.
- [x] **D19 — Bàn giao dựng (BUILD HANDOFF)** `docs/lark/D19-build-handoff.md`: ánh xạ từng mockup → **route thật** + component + token + đủ states, để Nền/porter dựng app-shell thật từ mockup. **Làm trước cho: app-shell (sidebar/topbar/nav) + news + tasks + requests** (3 module sắp chạy native), khớp `demo.html` hiện có. Ghi rõ API nào gọi (vd `/api/news`, `/api/tasks?scope=`, CSRF header `X-Requested-With: qtdh`).
- [x] **D21 — Xuất token → CSS** `docs/lark/tokens.css`: biến CSS cho MỌI token (sáng + `[data-theme="dark"]`) để Nền nhúng thẳng vào app thật, khớp §2–§2.1 DESIGN.md (không thêm token mới nếu DESIGN.md chưa có — chỉ xuất lại).
- [x] **D15 — Màn hình trạng thái XÁC THỰC thật** (khớp backend `auth.rs`): đổi mật khẩu bắt buộc lần đầu (`must_change_password`), tài khoản khóa mềm (sai 5 lần → khóa 15'), phiên hết hạn, đăng xuất, lỗi CSRF — mockup + đủ states. (`d15-auth-states`)
- [x] **D16 — Trang lỗi hệ thống**: 401 (chưa đăng nhập) · 403 (không đủ quyền) · 404 · 500 · **502 "module đang hoàn thiện"** (khớp strangler proxy khi module chưa port) · trang bảo trì — minh hoạ non-brand. (`d16-error-pages`)
- [x] **D17 — Khu Quản trị (vỏ non-PII)**: quản lý người dùng, **ma trận vai trò–quyền (RBAC trực quan)**, cây phòng ban, nhật ký hoạt động (audit) — CHỈ bố cục + ô giả lập, **KHÔNG dữ liệu thật / KHÔNG PII**. (`d17-admin-shell`)
- [x] **D18 — Trung tâm thông báo + dòng hoạt động**: notification center, activity feed, badge đếm chưa đọc, đánh dấu đã đọc — khớp news "quan trọng/đã đọc" + cầu sự kiện A3. (`d18-notifications`)
- [x] **D20 — Command palette + cheat-sheet phím tắt**: overlay lệnh nhanh + bảng phím tắt (khớp `/`·`Ctrl+K` đã có ở landing/app). (`d20-command-palette`)
> Hết D21 → áp QUY TẮC SINH VIỆC. **KHÔNG dừng tới hết usage limit.** Mỗi mục xong: DONE protocol (commit → rebase+push nhánh `thiet-ke/lark` → cập nhật `[x]` ở đây) → mục kế.

### 🆕 FRONTEND VUE 3 (`/ui` · nhánh `frontend/vue-ui` · theo `GIAO-ANTIGRAVITY-FRONTEND.md`)
- [x] **Phase 1 — Thiết kế hệ thống + 16 component dùng chung + 2 module hoàn chỉnh (`timeoff`, `attendance`)**:
  - Đóng gói tại `platform-rust/web/` (Vue 3 + Vite + Pinia + Vue Router, `base: '/ui/'`, CSS tokens kế thừa từ `workspace.html`, 0 emoji, SVG thuần).
  - Gắn endpoint thật `/api/timeoff/*` và `/api/attendance/*` (`credentials: 'include'`, `X-Requested-With: qtdh`, ẩn/hiện theo cờ `perm.*`) + chế độ `?preview=sample` phi-PII cho HCTH duyệt trước khi ghép backend.
  - Tài liệu kiến trúc & chạy dev/build ghi trong `platform-rust/web/README.md` (khớp tuyến `/ui` và `build.ps1` đã chuẩn bị ở `a3e9017`).
  - Push nhánh **`frontend/vue-ui`** (KHÔNG tự merge vào `main` — chờ HCTH duyệt & merge).
- [x] **Phase 2 (Bước 1–2 — theo `GIAO-ANTIGRAVITY-UI-DEP.md`)**: Nâng tầm thẩm mỹ **Naive UI (MIT) + Light/Dark + Be Vietnam Pro + AppShell Mobile Drawer + LoginView mới + Re-skin mẫu `timeoff` & `attendance`**:
  - Gỡ bỏ `primevue` / `@primeuix/*` (tránh license/watermark), chuyển sang **Naive UI** (`naive-ui`) + `lucide-vue-next` thuần MIT, tùy biến `src/theme/naiveTheme.js` qua `NConfigProvider` (`#0f172a` navy + `#0369a1` teal, hairline borders, subtle elevation, Light + Dark mode lưu `localStorage`, tôn trọng `prefers-reduced-motion`).
  - Re-skin `AppShell`/`SideNav` (hamburger `NDrawer` trên `< 1024px`), `LoginView` (split architectural stage, 0 emoji), 14 UI primitives bọc Naive UI tree-shakeable (`NButton`, `NDataTable`, `NModal`, `NDrawer`, `NInput`, `NSelect`, `NSkeleton`, `NMessageProvider`), cùng 2 module mẫu `timeoff` & `attendance` (đủ skeleton/empty/error/retry, timeline drawer, filter/sort, responsive 375/768/1024/1440).
  - Kiểm chứng trình duyệt cả Light & Dark, 0 lỗi JS console, **0 watermark/cảnh báo license**, bundle chia chunk gọn. Push nhánh **`frontend/vue-ui`** — **chờ HCTH duyệt mẫu trước khi nhân ra toàn bộ 29 module**.
- [x] **Phase 2 (Bước 3 — nhân bản đủ 29 phân hệ trên Naive UI · MIT)** (theo `docs/GIAO-ANTIGRAVITY-UI-DEP.md` §7 — mọi phân hệ đều có `<Module>View.vue` riêng đăng ký trực tiếp trong `web/src/router/index.js`, bỏ `shellModules`):
  - **14 module backend native ưu tiên**: [x] `news` (`NewsView`) · [x] `tasks` (`TasksView`) · [x] `requests` (`RequestsView`) · [x] `docs` (`DocsView`) · [x] `chat` (`ChatView`) · [x] `drive` (`DriveView`) · [x] `dashboard` (`DashboardView`) · [x] `kpi` (`KpiView`) · [x] `hrm` (`HrmView`, siết gating trường nhạy cảm theo `perm`) · [x] `portal` (`PortalView`) · [x] `onboarding` (`OnboardingView`) · [x] `training` (`TrainingView`) · [x] `automation` (`AutomationView`) · [x] `workflow` (`WorkflowView`).
  - **15 module còn lại (đã phủ đủ 29/29 `<Module>View.vue` riêng)**: [x] `timeoff` (`TimeoffView`) · [x] `attendance` (`AttendanceView`) · [x] `esign` (`EsignView`, nối `/api/esign/*` WAVE 3) · [x] `meetings` (`MeetingsView`) · [x] `booking` (`BookingView`) · [x] `goals` (`GoalsView`) · [x] `assets` (`AssetsView`) · [x] `tables` (`TablesView`) · [x] `delegation` (`DelegationView`) · [x] `recruit` (`RecruitView`) · [x] `payroll` (`PayrollView`, vỏ phi-PII) · [x] `citizen` (`CitizenView`, vỏ phi-PII) · [x] `gpmb` (`GpmbView`, vỏ phi-PII) · [x] `ipm` (`IpmView`, vỏ phi-PII) · [x] `admin` (`AdminView`, nối `/api/_platform/users` + `/health`).
  - Build `.\build.ps1 ui` ra `web/dist` sạch (0 watermark, 0 lỗi console, responsive 375/768/1024/1440 đạt). Push nhánh **`frontend/vue-ui`** (KHÔNG tự merge `main`) — **chờ HCTH duyệt & merge.**
- [x] **Phase 2 (Bước 4 — hoàn thiện 29 view & nối API thật WAVE 4)** (theo `docs/song-song/HANG-DOI.md` WAVE 4 § LANE C):
  - Rà soát & nối đúng hợp đồng API + cờ quyền `perm`/`can` từ backend cho 17 phân hệ live (`news` `body`/`pinned`/`can_edit`, `tasks` `perm.work/approve/manage`, `requests` `perm.act/edit/cancel`, `docs` `do_direct`/`return_back`, `drive` `folders`+`files`/`can_add`/`can.*`, `dashboard` bỏ số liệu giả lập cứng, `kpi` `meta.perms.manage` + tạo kỳ tháng, `hrm` `perm.sensitive`/`hr_sensitive`, `chat`, `timeoff`, `attendance`, `esign`, `automation`, `workflow`, `portal`, `onboarding`, `training`).
  - Đồng bộ `skeleton / empty / error + retry` trên cả 29 view; nâng độ tương phản Light/Dark (Light `h1=16.5`, `.faint=7.56`; Dark `h1=18.57`, `.faint=6.96`), thêm focus ring 2px + điều hướng bàn phím `Enter`/`Space` trên `DataTable`.
  - Build `.\build.ps1 ui` sạch (`DIST_LICENSE_HITS=0`), kiểm chứng trình duyệt đủ 30/30 route (29 module + `/login`) qua Light/Dark & `375/768/1024/1440` (`0` lỗi console, `0` watermark, `0` tràn ngang). Push nhánh **`frontend/vue-ui`** (KHÔNG tự merge `main`) — **chờ HCTH duyệt.**
- [x] **Phase 2 (Bước 5 — nối API thật 6 module dormant + parity `requests`/`tasks` WAVE 5)** (theo `docs/song-song/HANG-DOI.md` WAVE 5 § LANE C):
  - **6 module sắp bật native**: `meetings` (`/api/meetings/meta`, `kind` bắt buộc, `respond` gửi `{ response: 'accept'|'decline', note }`, `cancel` kèm `{ reason }`, đếm `counts.invites` & tab `invites`), `goals` (`/api/goals/meta`, gating `create_org`/`create_dept_ids`, gọi chi tiết `/api/goals/{id}`, check-in đúng `{ confidence, values, note }`), `assets` (`/api/assets/meta` + `perm.manage`, bắt buộc `category_id`, xác nhận/từ chối nhận bàn giao `/api/assets/moves/{mid}/confirm|reject`), `tables` (`/api/tables/meta` + `perms.create`, đọc `r.data` với khóa `c{id}`, thêm bản ghi mới gated bởi `perm.edit`), `booking` (`/api/booking/meta`, đọc đúng `detail.can` thay cho `detail.perm`, nhập lý do bắt buộc khi `reject`/`cancel`), `delegation` (`/api/delegation/meta`, gộp `{ given, received }` từ `/api/delegation/current`, chuẩn hóa `state`/`can_cancel`).
  - **Parity `requests` & `tasks`**: `requests` (sửa tab/đếm `scope=follow` + tab `draft`, form động theo `fields`, hiển thị luồng duyệt `steps` + theo dõi, bắt buộc nhập `{ note }` khi `return`/`reject`), `tasks` (chọn `assignee_id` bắt buộc + `priority` khi tạo, lọc `status=review` ở tab Chờ duyệt, payload đúng `{ result }` khi `submit`, `{ quality, note }` khi `approve`, `{ note }` khi `return`/`cancel`, khớp `counts.team`).
  - Build `.\build.ps1 ui` sạch (`WATERMARK_CHECK_CLEAN=0`), kiểm chứng trình duyệt đủ 30/30 route qua Light/Dark & `375/768/1024/1440` (`CONSOLE_ERRORS=0`, `LICENSE_WATERMARKS=0`, `RESPONSIVE_OVERFLOWS=0`, `CONTRAST_ISSUES=0`). Push nhánh **`frontend/vue-ui`** (KHÔNG tự merge `main`) — **chờ HCTH duyệt & Nền gộp.**
- [x] **Phase 2 (Bước 6 — rà QA, bổ sung đủ tạo/sửa/xóa & xử lý 401/lỗi WAVE 6)** (theo `docs/song-song/HANG-DOI.md` WAVE 6 § Antigravity Step 6; **KHÔNG** đụng `admin` và 4 module PII `citizen`/`gpmb`/`payroll`/`ipm`):
  - Chuẩn hóa xử lý `401` trong `web/src/api/client.js` (thông báo phiên hết hạn rõ ràng tiếng Việt + gọi `onUnauthorized()`).
  - Bổ sung CRUD tạo/sửa/xóa & rà đúng endpoint `/api/<m>/*`: `meetings` (`PUT`/`DELETE /api/meetings/{id}` gated theo `perm.edit`/`perm.remove`), `booking` (`PUT /api/booking/bookings/{id}` theo `can.edit`, `POST`/`PUT`/`DELETE /api/booking/resources` theo `perms.manage`), `goals` (`PUT`/`DELETE /api/goals/{id}` theo `can_edit`), `assets` (`PUT`/`DELETE /api/assets/{id}` theo `perm.manage`), `tables` (`PUT`/`DELETE /api/tables/{id}` theo `perm.manage`, `PUT`/`DELETE /api/tables/{id}/records/{rid}` theo `perm.edit`), `delegation` (`GET /api/delegation/{id}` + modal nhập lý do thu hồi `/cancel`), `requests` (sửa `DELETE /api/requests/{id}/follow`, thêm `PUT`/`DELETE /api/requests/{id}` nháp/trả lại), `tasks` (`PUT`/`DELETE /api/tasks/{id}` theo `perm.manage`, đọc linh hoạt mảng/object).
  - Build `.\build.ps1 ui` sạch (`WATERMARK_CHECK_CLEAN=0`), kiểm chứng trình duyệt 30/30 route qua Light/Dark & `375/768/1024/1440` (`CONSOLE_ERRORS=0`, `LICENSE_WATERMARKS=0`, `RESPONSIVE_OVERFLOWS=0`, `CONTRAST_ISSUES=0`). Push nhánh **`frontend/vue-ui`**.

### LANE B — mở rộng (sau/song song danh sách module)
- [ ] Mỗi module đã merge: **phát sự kiện qua cầu A3** (`events.emit`) tại create/update/delete để Node automation nhận.
- [ ] Viết `tests/contract/<module>` còn thiếu + `kiem-tuyen-gateway.mjs` sạch trước khi thêm vào `PORTED_MODULES`.
- [ ] "Đợt sau" mỗi module: nhãn/trường tùy chỉnh, phụ thuộc, SLA, bộ lọc nâng cao (theo mẫu Lark D3).
> KHÔNG dừng: hết việc trên → quay lại mục `[~ treo]`, rồi sinh việc theo khuôn mẫu. Chạy tới hết usage limit.
### ✅ GATE ipm đạt (Lane B ipm, nhánh `module/ipm`, 15/12)
- `kiem-tuyen-gateway.mjs ipm`: Node 63 tuyến | Rust xử lý 63 | nuốt nhầm 0 | 405 0. `tests/contract/ipm-gpmb`: **227/227** qua cổng Rust (`PORTED_MODULES=ipm`).
- Migration `0031_ipm.sql` (14 bảng `ipm_*`, test-apply trên bản sao app.db OK, idempotent). Đã bump comment `migrate.rs`.
- **Nền cần làm (KHÔNG commit trong nhánh này):** `main.rs` — `mod ipm;`, `let ipm_svc = ipm::IpmService::new(pg.clone());`, trong khối seed:
  `if cfg.is_ported("ipm") { ipm::seed_perms(&pg).await?; for (n,e) in ipm::entities(ipm_svc.clone()) { registry.register(n,e); } }`, và
  `if cfg.is_ported("ipm") { app = app.merge(ipm::routes_with(ipm_svc)); }`; rồi thêm `ipm` vào `PORTED_MODULES`.
- **Quyền chặt hơn Node:** ghi / tài chính / xem số tiền cần quyền cấp TRỰC TIẾP (admin `*` không tự có). Admin vẫn ĐỌC được phần không có tiền (contract yêu cầu).
- `gpmb` chưa có bản Rust: thống kê `out.gpmb` lấy bằng SQL từ bảng `gpmb_*` (khóa bước mặc định s02/s12/s15/s18/s20, không PII/số tiền). Scheduler/summary/search/handover vẫn ở Node.
- Môi trường gate: ổ D: đầy (hơn 30 thư mục `target`) → build với `CARGO_TARGET_DIR=C:\bql-target\ipm`. DB tạm: Node tạo trước, đánh dấu migration Rust 6/10/11/12 đã áp, `must_change_password=0` (như lane chat).

## ✅ GATE payroll đạt (Lane B, WAVE 7 — nhánh `module/payroll`)
> **GATE payroll đạt:** `tests/contract/payroll` qua cổng Rust = **150 đạt / 0 lỗi** (smoke 6 + api 144, dữ liệu seed tổng hợp, DB trống) · `kiem-tuyen-gateway.mjs payroll` = Node 56 tuyến, Rust xử lý 56, nuốt nhầm 0, 405 0, xuống Node 0 · 3 unit test Rust (formula, words) qua. `unit.js`/`sources-unit.js` là test của mã Node (runner tự khởi động) — không áp dụng cho Rust.
> **Nền cần làm (Lane B KHÔNG sửa `main.rs`):** (1) `mod payroll;` (2) trong khối seed: `if cfg.is_ported("payroll") { payroll::seed_perms(&pg).await?; registry.register("pr_period", Arc::new(payroll::PeriodEntity(pg.clone()))); registry.register("pr_row", Arc::new(payroll::RowEntity(pg.clone()))); }` (3) mount: `if cfg.is_ported("payroll") { app = app.merge(payroll::routes_with(pg.clone())); }` (4) thêm `payroll` vào `PORTED_MODULES`. Migration `0032_payroll.sql` (11 bảng `pr_*`; 0029–0031 giữ chỗ cho citizen/gpmb/ipm).
> **PII:** quyền kiểm TRỰC TIẾP trên `user.perms` (`payroll.manage|approve|view_all`) — admin `*` KHÔNG tự xem lương; phiếu của tôi chỉ chính chủ + kỳ đã `sent`; thông báo/nhật ký không chứa số tiền; đường dẫn không số → 404. Test chỉ dùng dữ liệu tự sinh.
> **Ghi chú/nợ:** (a) `tax/settlement/export`, `bank-file` và `?format=xlsx` của export: Rust kiểm quyền rồi **proxy sang Node** (dựng .xlsx) — chưa native. (b) hrmService FIELDS chưa có bên Rust → nhãn nguồn `hrm.*` rơi về tên cột. (c) Ghi nhiều bước không bọc transaction (helper `tables_svc` dùng pool). (d) `usersWithPerm` chỉ đọc `user_roles` (Node còn lấy cả vai trò theo nhóm). (e) **Rủi ro thứ tự migration:** `0032` dựng schema cuối (đã gộp 001+002 của Node); DB do Rust tạo trước thì `ALTER ADD COLUMN` của Node 002 sẽ trùng cột — cùng nhóm với nợ lõi "migrate.rs trùng cột". (f) Khi chạy gate đã dùng cầu cục bộ `/api/auth/*`→Node vì `auth::login` Rust chưa trả `{user:{…}}` (nợ lõi của Nền) và gỡ 39 cột trùng trên DB tạm.

### [~ treo: máy thiếu RAM, chưa build được] booking-83 (nhánh `module/booking-83`)
- Đã viết trong `booking.rs`: quy định, batch/đặt lặp, nhóm, đổi tài nguyên, nhận xe, xuất CSV/XLSX, thông báo, audit, nhắc lịch.
- **CHƯA biên dịch xong, CHƯA test, CHƯA chạy GATE** — không gộp.
- Input GATE: `platform-rust/scripts/ra/inputs/booking.jsonl`.
- **Việc của Nền (sau khi GATE đạt):** trong `main.rs`, thay 2 dòng `.route(... proxy)` của booking
  (`/api/booking/rules`, `/api/booking/bookings/batch`) bằng `.merge(booking::routes_rest(booking_svc))`
  (và `routes_with(booking_svc.clone())`).
