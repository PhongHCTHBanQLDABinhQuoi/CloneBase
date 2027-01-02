# Tổng hợp khoảng cách Base / Lark (gom từ §4 của 28 tệp `docs/giao-dien/*.md`)

> Tạo tự động từ mục **§4** của tất cả tệp đối chiếu phân hệ trong `platform-rust/docs/giao-dien/`.
> Tài liệu này chỉ dùng để xếp thứ tự ưu tiên nghiệp vụ — **KHÔNG** sao chép mã, thương hiệu hay giao diện của sản phẩm bên ngoài.

> ## Trạng thái sau hai lần đo (31/12/2026)
>
> **Mọi dòng ưu tiên Cao từng ghi "Cần máy chủ" đã được giải:** 10 dòng là **bảng ghi sai** (năng lực
> có sẵn, đã dẫn đúng tệp:dòng vào từng dòng), 1 dòng (`kpi` lọc minh chứng theo tiêu chí) **đã vá
> hôm nay**. Không còn dòng Cao nào mang trạng thái "Cần máy chủ".
>
> ⚠️ **Hai giới hạn, nói trước để không ai đọc quá lời:**
> 1. ~~**Mới đo mức ưu tiên Cao.**~~ **ĐÃ ĐO NỐT CẢ 135 dòng Vừa / Thấp** — kết quả ở
>    [`DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md): **61 dòng ghi SAI · 19 là việc giao diện · 16 đúng
>    một nửa · 3 đã vá ngay trong đêm 31/12** (586 tải lên cả thư mục, 582 mã QR bản in, 542 thư
>    nhắc việc). 🔴 **Danh mục này SAI NHIỀU HƠN ĐÚNG**.
>
>    ✅ **ĐÃ SOÁT LẠI HẾT 134 DÒNG (31/12)** — không còn dòng nào chưa mở mã ra đọc. Kết quả cuối:
>    **69 dòng ghi SAI · 20 việc giao diện · 19 đúng một nửa · 26 thiếu thật**. Trừ 585 + 589 (chờ
>    **hợp đồng** với tổ chức chứng thực chữ ký số) và 575 (HCTH nói không cần) thì **việc viết mã**
>    **còn lại là 23 dòng — 17%**.
>
>    ✅ **ĐÃ ĐO LẠI CẢ 26 DÒNG ❌ CỦA DANH MỤC NÀY (02/01/2027) — HẾT VIỆC MÃ.**
>    Mở mã ra đọc từng dòng, không suy từ tên tuyến: **17 dòng ĐÃ CÓ TỪ TRƯỚC** (chỉ chưa ai sửa
>    bảng — nhật ký 403, xem trước tác động phân quyền, KR lấy số từ Bảng dữ liệu, bộ chỉ số, mức tự
>    tin từng KR, đổi điểm lấy quà, kho ứng viên, chấm điểm công việc, luồng duyệt nghỉ nhiều kiểu,
>    trường tùy chỉnh theo loại nghỉ, phép thâm niên, chính sách thuế riêng, đồng bộ hệ số lương với
>    hồ sơ nhân sự, bản sao theo mốc, rẽ nhánh dạng cây ở cả `requests` và `workflow`, xem trước
>    Word/Excel); **9 dòng KHÔNG PHẢI VIỆC MÃ**: 2 dòng chờ **hợp đồng** với tổ chức chứng thực chữ
>    ký số, 2 dòng là tính năng **Lark Docs** gán nhầm vào phân hệ **văn thư** (sản phẩm khác), 3
>    dòng **lịch ca / làm theo giờ** (viên chức hưởng lương hệ số, không làm theo giờ), 1 dòng ứng
>    dụng di động chấm công (HCTH nói không cần), 1 dòng SSO với hệ thống định danh thành phố (việc
>    liên cơ quan, cần máy chủ định danh và thỏa thuận kỹ thuật).
>
>    ⛔ **Danh mục này cũng mắc đúng lỗi của cột "Cần máy chủ"**: nó ghi lại *điều người đối chiếu
>    thấy lúc đó*, không phải *điều còn thiếu bây giờ*. **Đừng dùng nó để giao việc.**
>    và mở mã ra kiểm trước khi nhận; **đừng suy** trạng thái một dòng từ tỉ lệ chung.
>
>    Thêm một dòng mức **Cao** bị sót: dòng 443 (`hrm` "Bàn giao nhân sự") **không** mang chữ "Cần
>    máy chủ" nên lọt khỏi bộ lọc của lượt soát mức Cao, và tôi đã chấp nhận nó là ghi trung thực
>    mà không mở mã. Thực tế Rust **đã port và làm nhiều hơn Node** — đã sửa tại dòng đó.
> 2. **Đừng gắn kết quả này vào con số "28".** Danh mục chi tiết ở cuối tệp và mục "28 mục CÒN PHẢI
>    LÀM THẬT" là **hai bảng khác nhau**; mục 28 **không chứa** `delegation`, `automation`,
>    `requests`, `kpi`, `training`.

### Kết quả soát trọn **11 mục "Cần máy chủ"** — 31/12/2026

Tìm **tuyến thật / lịch chạy thật** (không phải grep tên tính năng), ở **cả Node lẫn Rust**:

| # | Mục | Chứng cứ | Kết luận |
|---|---|---|---|
| 1 | `delegation` nhật ký thay mặt | `/api/delegation/{id}/actions` + kiểm quyền 2 lớp + phép
 thử chỉ-ghi-thêm | ✅ **bảng sai** |
| 2 | `onboarding` nhắc 07:30 | `scheduler.daily('onboarding.probation','07…` + Rust
 `start_scheduler` | ✅ **bảng sai** |
| 3 | `automation` kích hoạt theo lịch | cả một tệp `automation/schedule.rs` | ✅ **bảng sai** |
| 4 | `tables` thanh tổng hợp cuối bảng | `/api/tables/{id}/summary` → `C::summarize` |
 ✅ **bảng sai** |
| 5 | `meetings` lưới rảnh/bận | `/api/meetings/availability`, và `meetings/goi6.rs:83` nhận
 `user_ids` → **đúng là xem song song nhiều người** | ✅ **bảng sai** |
| 6 | `requests` nhắc duyệt thủ công | `/api/requests/{id}/remind` | ✅ **bảng sai** |
| 7 | `training` PDF chứng nhận | Node `routes.js:711` trả `res.json({…})` — nhưng **Rust CÓ ĐỦ**:
 `training/http.rs:1404` `certificate.pdf`, `:1414` gửi kèm thư, `:1430` lưu vào hồ sơ nhân sự;
 `render_certificate` dựng PDF thật qua `esign::pdf::cert::build`, **từ chối xuất** khi máy chủ
 thiếu phông Unicode (không phát hành chứng nhận in không dấu) | ✅ **bảng sai** — xem ô đính chính dưới |
| 8 | `drive` huy hiệu "Khóa trình ký" | `drive_sign.rs:25` gắn cờ lên **các dòng tệp**,
 `drive.rs:2415` gắn trong **ngăn chi tiết** — đúng **cả hai chỗ** bảng đòi | ✅ **bảng sai** |
| 9 | `kpi` bằng chứng từ dòng tiêu chí | Trước 31/12: `/api/kpi/evaluations/{id}/evidence` có nhưng
 **không lọc theo tiêu chí**. **Đã vá 31/12**: thêm `?criterion=<khóa>`, nguồn của từng tiêu chí lấy
 đúng theo luật của `suggestions` (`kpi/evidence.rs::crit_source`) | ✅ **ĐÃ XONG** (trước đó: bảng đúng một phần) |
| 10–11 | `tables` cột Lookup / Rollup | `tables_calc.rs`: sắp xếp (`:295 sort_expr`), **đủ AVG /
 COUNT / MAX / MIN / SUM**; `tables_svc.rs:220` gắn `calc` cho **từng cột**, giải *"theo người đọc"*;
 có `/api/tables/{id}/export` | ✅ **bảng sai** — Rollup *"chưa có ở máy chủ lẫn giao diện"* là **sai hẳn**;
 Lookup *"không sắp xếp"* cũng sai |

> 🔁 **ĐÍNH CHÍNH 31/12 (lần đo thứ hai) — mục 7 tôi kết luận SAI, và sai vì đúng cái tôi tự dặn.**
>
> Tôi ghi *"BẢNG ĐÚNG — máy chủ thực sự chưa kết xuất PDF"* sau khi chỉ mở `server/modules/training/routes.js`.
> **Rust có đủ cả ba** từ trước: tải PDF (`training/http.rs:1404`), gửi kèm thư (`:1414`), lưu vào hồ sơ
> nhân sự (`:1430`), dựng PDF thật bằng `esign::pdf::cert::build`. Quy tắc tôi đã viết ra trong
> `MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md` là *"tìm ở **cả Node lẫn Rust**"* — và tôi chỉ tìm một phía.
>
> **Vì sao không ai bắt được sớm hơn:** bộ hợp đồng **chưa hề phủ** ba tuyến đó. Mã có, nhưng không
> có phép kiểm nào chạm tới, nên tài liệu nói ngược cũng không gãy gate. Đã thêm **6 phép** vào
> `tests/contract/training/api-test.mjs` (đòi đúng `%PDF-` ở đầu tệp, chặn người khác, lưu hồ sơ phải
> có `hrm.manage`): Rust **108 đạt · 0 lỗi**, Node **102 đạt · 0 lỗi** (tự bỏ qua vì chưa có tuyến).

**TỔNG CUỐI, sau hai lần đo: 10 mục bảng ghi SAI, 1 mục trước đây bảng đúng một phần (`kpi`) nay
**ĐÃ VÁ**. Không còn mục nào bảng ghi đúng mà hệ thống còn thiếu.**

Hai bài học, ghi thẳng:
1. **"Gần chắc" thì đừng làm tròn.** Lần đo đầu, hai mục "gần chắc là sai" tách về hai phía — nếu làm
   tròn cả hai thành "bảng sai" thì được 10/11, **đẹp hơn và sai**. Lần này đo kỹ mới ra 10/11 thật.
2. **Đo một phía là chưa đo.** Mục 7 ra kết quả ngược hẳn khi mở thêm phía Rust.
3. **Mã không có phép kiểm thì không tính là có.** Cả hai lần sai đều ở những tuyến gate chưa phủ.

Một chi tiết đáng ghi: `tables_calc::resolve` gắn cột tính toán **theo người đọc**, nên cột Tra cứu
**không làm rò giá trị** của bản ghi mà người đó không được xem — đúng tinh thần kiểm quyền hai lớp.
Đây là chỗ dễ làm sai nhất khi dựng Lookup, mà ở đây đã làm đúng.

**Tổng: 6 mục bảng ghi sai hẳn, 3 mục gần chắc là sai, 2 mục chưa kết luận.** *(con số lúc soát giữa chừng)* Tức cột *"Cần máy chủ"*
sai **ít nhất một nửa**, nhiều khả năng hơn. Khi trả lời HCTH *"còn bao nhiêu %"*, **đừng cộng 11 mục
này vào phần việc máy chủ còn phải làm.**

> **Nhưng đừng đổi thái cực.** Tuyến có **không bằng** tính năng đủ. Mục `kpi` là ví dụ sống: tuyến
> `evidence` **có thật**, nhưng ở **sai độ chi tiết** so với thứ bảng đòi (cả kỳ đánh giá, không phải từng
> dòng tiêu chí). Nếu chỉ đếm tuyến thì mục này đã bị tính nhầm là xong. **Mỗi mục phải kiểm đúng
> năng lực bảng nói là thiếu**, không phải chỉ kiểm có tuyến hay không.

---

## ⚠️ Rà lại 31/12/2026: khoảng một nửa số mục *"Cần máy chủ"* **đã có phần máy chủ**

> **Đính chính đầu tiên là cho chính tôi.** Bản ghi đầu của mục này (commit `b113479`) đặt tiêu đề
> *"bảng này nói quá mức thiếu, phải soát lại cả 28 mục"* — **rộng hơn bằng chứng tôi có**. Lúc viết câu đó tôi
> mới xác minh dứt khoát **một** mục. Tệ hơn: bảng này **có cột riêng** nói phần máy chủ đã có hay chưa, và
> **12/27** mục ưu tiên Cao ghi thẳng *"Đã có API (chỉ UI)"* — tức bảng **không hề nói quá** ở những
> mục ấy. Tôi đã trách bảng vì một lỗi nó không mắc. Một cảnh báo nói quá cũng gây hại: nó đẩy người ta
> đi soát lại 28 mục trong khi chỉ **11** mục đáng soát.

**Phạm vi đúng:** trong **27 mục ưu tiên Cao** — 12 ghi *"Đã có API (chỉ UI)"* (**tự nhất quán, không
cần soát**), 3 đã ghi **Xong**, 1 chờ port Rust, và **11 ghi *"Cần máy chủ"*** — chỉ 11 mục này mới
khẳng định máy chủ **chưa có**, nên chỉ chúng mới sai được.

Soát 11 mục đó ngày 31/12:

| Mục | Đo lại |
|---|---|
| `delegation` nhật ký "xử lý thay mặt" | ✅ **ĐÃ XONG HẴN** — bảng `dl_action_log` + trigger từ 3
 phân hệ (`0121_goi02_delegation.sql`), tuyến `/api/delegation/{id}/actions` (`delegation.rs:71`),
 handler kiểm quyền **hai lớp**, phép thử khẳng định nhật ký **chỉ ghi thêm**. |
| `onboarding` nhắc hết thử việc 07:30 | ✅ **ĐÃ XONG, CẢ HAI BÊN** —
 `onboarding/index.js:148` có `ctx.scheduler.daily('onboarding.probation', '07…`, và Rust có
 `onboarding.rs:777 start_scheduler`. |
| `automation` kích hoạt theo lịch | ✅ có hẳn `automation/schedule.rs`: *"hằng ngày / hằng tuần /
 hằng tháng (kể cả cuối tháng)"* và `schedule.date_reminder`. |
| `tables` thanh tổng hợp cuối bảng | ✅ có tuyến `/api/tables/{id}/summary` (`tables_http.rs:68,975`)
 gọi `C::summarize`. |
| `drive` huy hiệu "Khóa trình ký" | ⚠️ `drive.rs:2415` đã trả `sign_lock`. **Nhiều khả năng xong.** |
| `tables` cột Lookup / Rollup | ⚠️ `tables_calc.rs:13` nhận cả `"lookup"` và `"rollup"`. **CHƯA kết
 luận được** — bảng nói cụ thể là *không lọc, không sắp xếp, không xuất Excel riêng*, tôi **chưa khiểm**. |
| `kpi`, `meetings`, `requests`, `training` | ❓ **chưa kết luận** — grep chỉ chạm **chú thích đầu tệp
 mô tả phân hệ**, không chạm mã thực thi. Cần mở từng tuyến để xác nhận. |

**Tạm kết:** ít nhất **4/11** mục *"Cần máy chủ"* thực ra **đã có phần máy chủ** (2 mục chắc chắn, 2 mục
gần chắc). Khoảng cách thật **nhỏ hơn** bảng ghi, nhưng **chỉ ở 11 mục này**, không phải toàn bảng.

> ⚠️ **Hai chiều sai đều có giá:** *"có dấu vết trong mã"* **không bằng** *"dùng được từ giao diện"*.
> Tôi suýt báo bốn mục là xong dựa trên một mẫu grep toàn kho mà phần lớn là **dương tính giả**
> (`"rollup"` khớp `goals.rs`, `"footer"` khớp `citizen/tpl.rs`). Báo quá mức xong còn **tệ hơn**
> nói quá mức thiếu: nói thiếu thì tốn công soát lại, nói xong thì HCTH tin là có rồi cho tới lúc
> cần dùng mới biết không có.

**Cách soát đúng** (grep tên tính năng **không ăn thua** — nó chạm chú thích đầu tệp): mở đúng phân hệ,
tìm **tuyến thật hoặc lịch chạy thật**, loại bỏ dòng chú thích, và kiểm **đúng năng lực** mà bảng nói là
thiếu. Tìm ở **cả Node lẫn Rust**: câu hỏi của HCTH là về sản phẩm người dùng thấy, nên tính năng nằm
bên Node **vẫn là có**.

HCTH hỏi nhiều nhất là *"còn bao nhiêu % nữa"*. Bảng này là nguồn trả lời, nên nếu nó nói quá thì
mọi câu trả lời đều sai theo. Đêm 31/12 soát thử vài mục **Cao** và thấy:

| Mục | Bảng ghi | Đo lại 31/12 |
|---|---|---|
| `delegation` nhật ký "xử lý thay mặt" | *"Máy chủ chưa có tuyến trả danh sách này"* |
 ✅ **ĐÃ XONG HẲN** — bảng `dl_action_log` + trigger từ 3 phân hệ (`0121_goi02_delegation.sql`),
 tuyến `/api/delegation/{id}/actions` (`delegation.rs:71`), handler kiểm quyền **hai lớp**, và
 phép thử khẳng định nhật ký **chỉ ghi thêm** (UPDATE/DELETE phải thất bại). **Bảng đã lạc hậu.** |
| `automation` kích hoạt theo lịch + nhắc trước | *"Cần máy chủ"* | ⚠️ có
 `automation/schedule.rs` — *"hằng ngày / hằng tuần / hằng tháng (kể cả cuối tháng)"* và
 `schedule.date_reminder`. **Nhiều khả năng đã xong**, cần xác nhận nốt phần "nhắc trước". |
| `tables` thanh tổng hợp cuối bảng | *"Máy chủ chưa có tuyến trả số tổng hợp"* | ⚠️ có tuyến
 `/api/tables/{id}/summary` (`tables_http.rs:68,975`) gọi `C::summarize`. **Nhiều khả năng đã xong.** |
| `tables` cột Lookup / Rollup | *"Chưa có ở máy chủ lẫn giao diện"* (Rollup) | ⚠️ `tables_calc.rs:13`
 đã nhận cả `"lookup"` và `"rollup"`. **CHƯA kết luận được** — bảng nói cụ thể là *không lọc,
 không sắp xếp, không xuất Excel riêng*, và điều đó tôi **chưa kiểm**. |

> ⚠️ **Đừng sửa quá tay.** "Có dấu vết trong mã" **không bằng** "tính năng dùng được từ giao diện".
> Tôi đã suýt báo cả bốn mục là xong, dựa trên một mẫu grep toàn kho mà phần lớn là **dương tính
> giả** (`"rollup"` khớp `goals.rs`, `"footer"` khớp `citizen/tpl.rs`). Báo quá mức xong còn **tệ
> hơn** bảng nói quá mức thiếu: nói thiếu thì tốn công soát lại, nói xong thì HCTH tin là có rồi
> cho tới lúc cần dùng mới biết không có.

**Việc cần làm:** soát nốt **7 mục** còn chưa kết luận trong 11 mục *"Cần máy chủ"*
(`kpi`, `meetings`, `requests`, `training`, `drive`, và hai cột `tables`). **Không cần** soát 12
mục *"Đã có API (chỉ UI)"* — chúng tự nhất quán. Chỉ sau đó **cột *"Cần máy chủ"* của danh mục chi tiết** mới
đáng tin.

> ⛔ **Đừng gắn kết quả này vào con số "28".** Danh sách *"28 mục CÒN PHẢI LÀM THẬT"* (mục riêng,
> ở trên) và **danh mục chi tiết 215 dòng** (xếp Cao/Vừa/Thấp, ở dưới) là **HAI thứ khác nhau**.
> 11 mục vừa soát lấy từ **danh mục chi tiết**, và danh sách 28 **không chứa** `delegation`,
> `automation`, `requests`, `kpi`, `training`. Nên kết quả này **không nói gì** về con số 28.
> Tôi đã gắn nhầm ở `b113479`–`153c06e` và tự sửa ở đây.

---

## ĐẾM LẠI TOÀN BỘ — 29/12/2026 (phiên điều phối)

> Đếm bằng máy trên §4 của 26 tệp phân hệ, rồi **đối chiếu chéo với các bảng gói bên dưới**.
> Lý do phải đếm lại: cột chấm trong tệp phân hệ và bảng gói **không khớp nhau**, và cả hai đều
> do chính phiên làm việc đó tự chấm. Đã bắt được hai kiểu sai thật:
> - **Sai theo hướng bi quan:** `requests` ghi thẻ duyệt trong tin nhắn "chưa làm", nhưng
>   `views/chat/CardMessage.vue` có nút Duyệt từ `12b1a32` (25/12 22:09) — BA NGÀY TRƯỚC lượt
>   chấm `d3225fb` (28/12 11:49). Phiên chấm kết luận thay cho phân hệ chat mà không mở mã.
> - **Tệp phân hệ lạc hậu so với bảng gói:** 5 mục dưới đây.

### Con số sau khi đối chiếu chéo

| Loại | Số mục | Tỷ lệ |
|---|---:|---:|
| Xong | 100 | **56%** |
| Một phần | 28 | 16% |
| **Còn phải làm thật** | **28** | **16%** |
| Bỏ qua có chủ đích (kèm lý do) | 16 | 9% |
| Chờ HCTH quyết | 6 | 3% |
| **Cộng** | **178** | |

"Bỏ qua có chủ đích" KHÔNG phải việc tồn: là quyết định, phần lớn vì cơ quan không dùng (trang
tuyển dụng công khai, chấm hồ sơ bằng AI, nhắn tin ứng viên qua kênh ngoài), riêng "kho ứng viên
tiềm năng" bị bỏ vì **trái hướng lưu giữ tối thiểu dữ liệu**.

Ở mức ưu tiên **Cao: 21/21 đạt** (xem `requests.md` §4, mục cuối đã chấm lại 29/12).

### 5 mục tệp phân hệ ghi "chưa làm" mà bảng gói ghi Xong

| Phân hệ | Mục | Bảng gói |
|---|---|---|
| admin | Giới hạn truy cập theo dải IP | Xong (gói 8 · A11) — đã thấy chạy thật ở màn Chấm công |
| automation | Nhận webhook từ ngoài | Xong (gói 8 · T6) |
| recruit | Khóa vòng rồi mới công bố xếp hạng | Xong (gói 3) |
| recruit | Cột "Đề xuất trúng tuyển – chờ giám đốc duyệt" | Xong (gói 3) |
| training | Nhận xét/đánh giá khóa học sau khi hoàn thành | Xong (gói 3) |

### 28 mục CÒN PHẢI LÀM THẬT (không chỗ nào phủ nhận)

Dồn vào 6 phân hệ: `payroll` 5 · `goals` 5 · `docs` 4 · `timeoff` 4 · `attendance` 2 · `tables` 2;
còn lại mỗi phân hệ 1 (`admin` SSO, `drive` xem trước Word/Excel, `esign` cấp số trong luồng ký,
`ipm` tìm kiếm toàn cục, `onboarding` móc tìm kiếm chung, ~~`tasks` bấm huy hiệu đổi trạng thái~~ *(đính chính 30/12: dòng 94 ngay dưới đã ghi **Xong**)*).

Dụng cụ đếm: `scripts/dem-khoang-cach.py` chưa đưa vào kho; cách đếm mô tả đủ ở trên để dựng lại.

---
## Trạng thái gói 5 (tables 10 · drive 9 · docs 8 · news 8), cập nhật 28/12/2026 10:03

Chi tiết từng mục kèm ghi chú ở cột "Chấm lại" của §4 trong `tables.md`, `drive.md`, `docs.md`, `news.md`.

| Phân hệ | Đã làm | Đã có từ trước | Một phần | Chưa làm (lý do) |
|---|---:|---:|---|---|
| `tables` | 9 | 0 | — | Chế độ xem chỉ đọc chia sẻ được (mở quyền đọc cho người ngoài bảng: chờ HCTH quyết) |
| `drive` | 6 | 1 (xem trước PDF) | Khung chữ ký / mã QR (khung đã có ở `esign`, QR chưa) | Xem trước Word/Excel (cần thêm thư viện) |
| `docs` | 4 | 0 | — | QR trên bản in · soạn thảo theo khối · bình luận theo đoạn · chữ ký số CA |
| `news` | 6 | 0 | Tắt thông báo theo bài (chưa đóng/mở cả kênh) | Đổi điểm thành quà (chờ HCTH quyết) |

Ngoài 35 mục: cờ `can_delete` cho `GET /api/files`, `GET /api/comments` (`THIEU-API.md` mục 1) **chưa làm** — hai tuyến
do Node phục vụ, luật xóa theo từng thực thể đăng ký trong Node; chuyển sang Rust là việc của lane Nền.

Tuyến chỉ có ở Rust thì không có ca đối chiếu Node.
## Trạng thái gói 6 + gói 1 (phiên w6, 28 mục), chấm 28/12/2026 11:10

Xong 20 · Một phần 5 · Chưa làm 3. Tuyến chỉ có ở Rust thì bộ đối chiếu chỉ so ca chặn người chưa đăng nhập.

| Phân hệ | Mục | Trạng thái | Ghi chú |
|---|---|---|---|
| meetings | Tìm giờ trống | Xong | Lưới giờ trống trong biểu mẫu họp, chỉ trả khung bận/nghỉ; tài khoản khách bị từ chối. Đã bấm thử khung bận; khung nghỉ phép mới có kiểm thử hàm |
| meetings | Thẻ họp trong thông báo | Xong | Nút đã có từ trước nhưng không hiện với lời mời mới (loại `meeting` không khớp `meeting.`); đã sửa, thêm thành phần, một chạm, "Có thể dự" |
| meetings | Xuất .ics | Xong | `GET /api/meetings/{id}/ics`, trùng UID với lịch đăng ký ở Cổng, có SEQUENCE và trạng thái hủy |
| meetings | Điều hành họp trực tiếp | Một phần | Tab "Đang họp": bắt đầu/kết thúc, chuyển mục có đồng hồ, ghi chú. Biểu quyết mở bằng nút chuyển thẻ, chưa chia cột cạnh mục |
| meetings | Việc tồn kỳ trước | Xong | Khối "Rà soát kỳ trước" trong thẻ Biên bản & kết luận, lọc theo quyền xem từng kỳ |
| meetings | Trạng thái đang họp / kết thúc | Xong | Trạng thái đang họp / đã kết thúc lưu ở bảng riêng |
| meetings | Có thể dự / dự trực tuyến | Xong | "Có thể tham dự" và "Xin dự trực tuyến" |
| meetings | Đường dẫn họp trực tuyến | Xong | Đường dẫn họp trực tuyến (chỉ http/https, người quản lý cuộc họp sửa) |
| meetings | Lịch hợp nhất | Một phần | Lịch ở Cổng có Tháng / Tuần / Ngày, gộp họp, nghỉ phép, đặt chỗ của chính mình; lịch mọi phòng vẫn xem ở thẻ Phòng họp |
| booking | Nhóm tài nguyên | Một phần | Nhóm tài nguyên, người quản lý nhóm duyệt được. Tệp và trao đổi (Node phục vụ) chưa mở cho người quản lý nhóm — xem THIEU-API.md |
| booking | Trường tùy chỉnh | Xong | Trường khai thêm theo loại tài nguyên, bắt buộc hoặc không |
| booking | Hạn duyệt (SLA) | Xong | Hạn duyệt theo giờ, nhắc ở 3/4 hạn, quá hạn báo người quản lý đặt chỗ. Nhắc/leo thang mới kiểm bằng kiểm thử, chưa chờ chạy thật |
| booking | Người theo dõi tài nguyên | Xong | Ô "Theo dõi tài nguyên này"; việc gửi thông báo cho người theo dõi chưa bấm xem |
| booking | Xuất Excel danh sách | Xong | Nút Xuất Excel theo đúng bộ lọc đang chọn |
| booking | Tạo công việc từ lượt đặt | Xong | Giao việc chuẩn bị ngay trong lượt đặt |
| booking | Lưới theo giờ | Xong | Chế độ "Theo giờ"; bấm ô trống để đặt |
| booking | Duyệt nhanh trong thông báo | Xong | Đã có sẵn (nút "Xử lý nhanh"); đã bấm duyệt thử ở 375px |
| booking | Màn trùng lịch có gợi ý | Xong | Khung trùng lịch ngay trong biểu mẫu, gợi ý giờ khác và tài nguyên còn trống |
| tasks | Chấm điểm công việc | Xong | Chấm điểm 0–10 kèm nhận xét, người chủ trì không tự chấm việc người khác giao |
| tasks | Đồng bộ lịch Google | Một phần | Một chiều qua đường dẫn đăng ký `.ics` ở Cổng (đã có sẵn). Đồng bộ hai chiều cần máy khách HTTPS, chưa làm |
| tasks | Thư nhắc việc theo mẫu | Một phần | Không chép mẫu thư của Base. Đã có nhắc trong hệ thống và thư theo tùy chọn của bản Node; thông báo do tuyến Rust tạo không gửi thư |
| tasks | Đổi trạng thái trên dòng | Xong | Huy hiệu trạng thái bấm được: đổi thẳng Chưa làm ↔ Đang làm, báo cáo/duyệt thì mở chi tiết |
| tasks | Ngăn xem nhanh | Xong | Bấm dòng mở ngăn xem nhanh, có "Mở trang đầy đủ" |
| tasks | Nhập nhanh một dòng | Xong | Ô nhập nhanh trên danh sách, giao cho chính mình |
| portal | Ghi chú, tài liệu cá nhân kiểu Xspace | **Chưa làm** | Ngoài phạm vi `portal` |
| dashboard | Xuất Excel / PDF | Xong | Mã đã có; nay đã bấm thử |
| dashboard | Nhúng nguồn ngoài | **Chưa làm** | Chủ ý, tránh đưa dữ liệu ra ngoài |
| chat | Gọi thoại, gọi video | **Chưa làm** | Ngoài phạm vi |

## Trạng thái gói 8 (admin 14 · automation 7), cập nhật 25/12/2026

"Xong" = đủ 6 điều kiện của `giao-viec-base-lark/00-LUAT-CHUNG.md`. Tuyến chỉ có ở Rust thì không có ca đối chiếu Node.

Kiểm ngày 28/12/2026 11:20: Rust 26 + 350 đạt (1 bỏ qua), `npm run build` sạch, chạy thử API 48/48 trên bản mẫu. Đối chiếu Node (`ra-check`): hrm 14/14; onboarding 30/33, recruit 45/52, training 37/46 — các ca hỏng trùng từng ca với bản dựng không có sửa của gói 3 (lỗi sẵn có, chưa sửa). Hợp đồng qua cổng: onboarding 42/0; bộ hrm 1 đạt 2 lỗi, bộ training và recruit-training dừng giữa chừng — bản nền cũng y hệt. `gate-contract.mjs` dùng cổng cố định 8391/8392 và cần `PORTED_MODULES` trong tệp môi trường, nhiều worktree chạy cùng lúc sẽ đụng nhau.
"Một phần" = còn thiếu điều nêu ở cột ghi chú.

| # | Mục | Trạng thái | Ghi chú |
|---|---|---|---|
| A1 | Màn bắt buộc bật xác thực hai lớp | Xong | Màn đã có sẵn; chuyển tuyến máy chủ sang Rust |
| A2 | Quên / đặt lại mật khẩu | Xong | Màn đã có sẵn; chuyển tuyến máy chủ sang Rust. Thư do tiến trình Node gửi |
| A3 | Nhóm người dùng và vai trò thừa hưởng | Xong | Có ca kiểm leo thang quyền; nhóm hết hạn không cấp quyền |
| A4 | Tự sửa hồ sơ, riêng tư, thông báo qua thư | Xong | Màn đã có sẵn; chuyển tuyến máy chủ sang Rust |
| A5 | Đăng nhập một lần (SSO) | **Chưa làm** | Bản Rust chưa có ứng dụng khách HTTPS và gói này không được thêm phụ thuộc; chưa có thông tin hệ thống định danh |
| A6 | Chính sách mật khẩu cấu hình được | Xong | |
| A7 | Nhật ký thao tác nhạy cảm 200/403 | Xong | Chỉ ghi yêu cầu đi qua cổng Rust |
| A8 | Ctrl+K và phím tắt | Xong | |
| A9 | Chỉ báo kết nối, xử lý nhanh trên thẻ thông báo | Một phần | Đã có sẵn trên giao diện; luồng sự kiện vẫn do Node phát, chờ HCTH quyết hướng bỏ Node. |
| A10 | Cây phòng ban kéo thả, gộp / tách | Xong | Thêm "Tách đơn vị này": đơn vị mới, chuyển người và đơn vị trực thuộc đã chọn. |
| A11 | Giới hạn truy cập theo dải IP | Xong | Sau proxy phải bật `TRUST_PROXY`; không chặn truy cập thẳng vào cổng Node |
| A12 | Lọc "cần xác nhận đã đọc" và nút xác nhận | Xong | |
| A13 | Xem trước tác động phân quyền | Xong | |
| A14 | Liên kết mời khách có hạn | Xong | |
| T1 | Kích hoạt theo lịch, nhắc trước hạn | Xong | |
| T2 | Kịch bản liên ứng dụng dựng sẵn | Xong | Đã bấm cả 11 mẫu tới trình sửa; 8 mẫu lưu ngay, 3 mẫu đòi chọn người, kênh hoặc địa chỉ webhook rồi mới lưu. |
| T3 | Dựng luồng dạng khối, dùng kết quả bước trước | Xong | Đã chạy thật luật theo lịch: bước 2 nhận đúng số, liên kết, thông báo của bước 1. Chỉ luật do Rust thực thi. |
| T4 | Thẻ tương tác vào kênh tin nhắn | Xong | Chỉ luật do Rust thực thi mới gửi dạng thẻ; nút "Mở phiếu" chỉ hiện khi sự kiện có đối tượng |
| T5 | Thêm sự kiện nguồn | Một phần | Đã bấm thử "đặt phòng mới", công việc quá hạn có ca đơn vị; đề xuất quá hạn, đơn nghỉ mới, cấp tài sản chưa chạy thử |
| T6 | Nhận webhook từ ngoài | Xong | |
| T7 | Nhật ký từng bước, chạy lại từng bước | Xong | |

Thẻ tương tác của phân hệ `chat` (duyệt đề xuất, xác nhận dự họp ngay trong tin) **chưa làm**; mới có thẻ xác nhận từ Tự động hóa.

## Trạng thái gói 3 (hrm 9 · onboarding 9 · recruit 9 · training 7), cập nhật 28/12/2026 13:43

34 mục: 24 xong · 1 một phần · 9 chưa làm. Tuyến chỉ có ở Rust thì không có ca đối chiếu Node.

Kiểm ngày 28/12/2026 13:43: Rust 26 + 402 đạt (1 bỏ qua), `npm run build` sạch, `ra-check` hrm 14/14, onboarding 33/33, recruit 52/52, training 46/46; hợp đồng qua cổng Rust hrm 275/0, onboarding 42/0, training 102/0, recruit-training 249/0, admin 94/0; đã bấm thử các phần bổ sung trên bản mẫu ở 375px. Bốn mục khảo sát Base HRM mới ghi ở `hrm.md` §4 (chưa nằm trong 34 mục) chưa khảo sát, chưa làm.

| Phân hệ | Mục | Trạng thái |
|---|---|---|
| `hrm` | **Bàn giao nhân sự** khi thôi việc / điều động: danh sách việc, tệp, quyền cần chuyển sang người kế nhiệm | Xong |
| `hrm` | **Gửi hợp đồng / quyết định qua thư điện tử** và **trình ký số** ngay từ hồ sơ | Xong: gửi thư kèm tệp của văn bản; trình ký từ tệp PDF đã đính kèm |
| `hrm` | **Chính sách bảo hiểm, phúc lợi** gán theo nhân sự | Chưa làm: ngoài phạm vi giai đoạn này (ghi ngay trong dòng) |
| `hrm` | **Duyệt quyết định theo luồng + SLA** (hiện chỉ lập rồi áp dụng) | Xong: một cấp duyệt, hạn duyệt và nhắc quá hạn; mặc định tắt |
| `hrm` | **Gợi ý mã nhân viên** khi tạo hồ sơ mới | Xong |
| `hrm` | **Quản lý vi phạm nội quy lao động** (nhóm quy định, lập biên bản vi phạm) | Xong |
| `hrm` | **Thành tựu – cống hiến** (đề cử, trao thưởng) | Chưa làm: ngoài phạm vi |
| `hrm` | **Ứng dụng di động** xem hồ sơ, giấy tờ | Chưa làm: ngoài phạm vi |
| `hrm` | **Luồng riêng đổi email nhân sự** (xác nhận hai bước) | Xong: có luồng mã xác nhận; màn sửa hồ sơ cũ vẫn sửa thẳng được |
| `onboarding` | **Lịch chạy nhắc hết thử việc hằng ngày (07:30)** | Xong |
| `onboarding` | Đồng bộ đầu mục theo **sự kiện** trạng thái công việc (thay vì đối soát khi mở trang) | Xong: đối soát chạy mỗi phút, không phải bộ nghe sự kiện |
| `onboarding` | **Nhập Excel hàng loạt** hồ sơ hội nhập (khởi tạo nhiều quy trình một lần) | Xong |
| `onboarding` | **Nhóm đầu mục theo mốc ngày công (T+1, T+3, T+7, T+30)** và theo phòng phối hợp | Xong: gom theo mốc ngày hoặc phòng phối hợp |
| `onboarding` | **Bàn giao khi nghỉ việc**: quét các công việc, đề xuất còn mở của người nghỉ và buộc chuyển người trước khi khóa tài khoản | Xong: chặn khóa khi còn việc mở, có xác nhận vẫn khóa |
| `onboarding` | Trừ **ngày lễ** khi tính hạn đầu mục | Xong |
| `onboarding` | Liên thông **Tuyển dụng → Hội nhập** tự khởi tạo quy trình cho người trúng tuyển | Xong |
| `onboarding` | Nối **Đào tạo**: xác nhận đã đọc quy chế / bài kiểm tra tính vào hoàn tất hội nhập | Xong |
| `onboarding` | Gắn móc **tìm kiếm chung, tóm tắt trang chủ, Cổng nhân viên** cho quy trình | Chưa làm: màn trang chủ / cổng nhân viên thuộc phiên w6 |
| `recruit` | Chấm ẩn danh theo mã ứng viên (che họ tên với người chấm cho tới khi khóa vòng) | Xong: khi đang ẩn danh, người chấm cũng không mở được tệp hồ sơ |
| `recruit` | Khóa vòng bởi chủ tịch/thư ký rồi mới công bố bảng xếp hạng vòng | Xong: chốt rồi không mở lại |
| `recruit` | Cột "Đề xuất trúng tuyển – chờ giám đốc phê duyệt" trong bảng theo vòng | Xong: tùy chọn, mặc định tắt |
| `recruit` | Trình soạn mẫu thư tự động theo sự kiện (tự gửi khi đổi vòng, nhắc lịch…) | Chưa làm: tự gửi thư cho ứng viên theo sự kiện cần HCTH quyết |
| `recruit` | Kho ứng viên tiềm năng dùng lại giữa các đợt | Chưa làm: trái hướng lưu giữ tối thiểu dữ liệu, chờ HCTH quyết |
| `recruit` | Trang tuyển dụng công khai, nhận hồ sơ trực tuyến, đăng tin lên trang việc làm | Chưa làm: bỏ qua có chủ đích |
| `recruit` | Đọc tự động hồ sơ, chấm hồ sơ bằng AI | Chưa làm: bỏ qua có chủ đích |
| `recruit` | Nhắn tin ứng viên qua kênh nhắn tin ngoài, giới thiệu nội bộ, danh sách hạn chế | Chưa làm: bỏ qua có chủ đích |
| `recruit` | Bộ kịch bản liên ứng dụng dựng sẵn (tuyển dụng → hội nhập → đề xuất → giao việc) | Một phần: chuỗi trúng tuyển → hội nhập → giao việc → khóa bắt buộc chạy tự động; kịch bản cấu hình trong Tự động hóa thuộc phiên w7 |
| `training` | Kết xuất **PDF chứng nhận** từ máy chủ (tệp lưu được, gửi kèm thư) thay vì chỉ in từ trình duyệt | Xong: tải, lưu vào hồ sơ, gửi thư kèm PDF |
| `training` | Xuất Excel **bằng Rust** (hiện mọi `format=xlsx` đều chuyển tiếp sang Node) | Xong |
| `training` | **Lộ trình học bắt buộc theo vị trí việc làm** — tự gán bộ khóa cho người mới khi hội nhập xong | Xong: ghi danh khi quy trình hội nhập hoàn thành |
| `training` | **Huy hiệu/chứng nhận hiển thị trên hồ sơ cá nhân** (Certificate Badge) | Xong |
| `training` | Thống kê **tỷ lệ xác nhận quy chế theo phòng** thành báo cáo riêng | Xong |
| `training` | Nhập Excel hàng loạt câu hỏi vào ngân hàng | Xong |
| `training` | Nhận xét/đánh giá khóa học của học viên sau khi hoàn thành | Xong |
> Chấm lại 28/12/2026 11:02 (đợt 2, phiên w7): 25 mục `ipm`, `gpmb`, `assets` = 21 Xong, 1 Một phần, 3 Không làm; A10, T2, T3 Xong, A9 Một phần. Số đếm dưới đây là của lần lập bảng đầu.
## Trạng thái gói 2 (requests 9 · workflow 10 · esign 7 · delegation 6), cập nhật 28/12/2026 11:50

"Xong" = đủ 6 điều kiện của `giao-viec-base-lark/00-LUAT-CHUNG.md` (hoặc đã có sẵn). Xong 15 · Một phần 14 · Chưa làm 3.
Kiểm thử Rust 26 + 348 đạt, 1 bỏ qua. Cổng đối chiếu Node↔Rust: delegation 20/20, requests 37/37, workflow 12/12, esign 43/43
(tuyến chỉ có ở Rust mới có ca chặn khi chưa đăng nhập). Bộ hợp đồng qua cổng còn ca lỗi **giống hệt bản dựng trước gói 2**.

| # | Mục | Trạng thái | Ghi chú |
|---|---|---|---|
| R1 | `requests`: Duyệt nhanh ngay trong thông báo / thẻ tin nhắn , tóm tắt 3–5 trường chính | Một phần | Trong thông báo đã có sẵn; thẻ duyệt trong tin nhắn chưa làm (phân hệ chat thuộc phiên khác) |
| R2 | `requests`: Nhắc duyệt thủ công từ người lập / người theo dõi | Xong | Giới hạn 4 giờ mỗi người, 3 lượt/ngày mỗi phiếu |
| R3 | `requests`: Nhắc sắp đến hạn và leo thang lên cấp trên khi quá hạn lâu | Một phần | Có tác vụ 15 phút và kiểm thử; chưa bấm thử trên bản mẫu |
| R4 | `requests`: SLA tính theo lịch làm việc cơ quan có ngày lễ nửa ngày, ngày làm bù | Xong | Đã có sẵn (ngày lễ, nửa ngày, làm bù), thêm kiểm thử |
| R5 | `requests`: Xin ý kiến ngoài luồng ; chèn người duyệt trước / sau mình | Một phần | Đã bấm thử cả xin ý kiến và chèn bước; thiếu kiểm thử đơn vị riêng |
| R6 | `requests`: Người nhận bản sao theo mốc: khi gửi / khi tới bước X / khi duyệt xong; ghi nhận đã xem | Một phần | Chọn mốc trong trình sửa loại, hiện người đã xem; chưa bấm thử cấu hình mốc, thiếu kiểm thử |
| R7 | `requests`: Trình dựng luồng dạng cây rẽ nhánh Nếu / Ngược lại, khối song song lồng nhau | **Chưa làm** | Phải đổi mô hình luồng duyệt, chờ HCTH quyết |
| R8 | `requests`: Bước ký điện tử nằm trong luồng | Một phần | Bước bắt buộc ký và tự khóa tệp; chưa tự tạo hồ sơ ký, chưa hiện tiến độ trên dòng thời gian; chưa bấm thử ở đề xuất, thiếu kiểm thử |
| R9 | `requests`: Hộp thư hợp nhất 4 góc nhìn kèm cờ "duyệt thay ai", trạng thái SLA trong một lời gọi | Xong | Đã có sẵn (cờ duyệt thay, hạn trên danh sách) |
| W1 | `workflow`: Chuyển bước nhanh ngay trong thông báo / trên điện thoại | Xong | Đã có sẵn trong thông báo (không bấm thử lại) |
| W2 | `workflow`: Nhắc sắp đến hạn và leo thang lên quản lý quy trình khi quá hạn lâu | Một phần | Có tác vụ và kiểm thử; chưa bấm thử trên bản mẫu |
| W3 | `workflow`: Gửi email theo sự kiện bước thật sự chạy | Một phần | Xếp vào hàng đợi thư, tiến trình Node gửi khi có SMTP; chưa thử gửi thật; kiểm thử mới phủ phần điền biến |
| W4 | `workflow`: Luồng rẽ nhánh dạng cây | **Chưa làm** | Phải đổi mô hình bước, chờ HCTH quyết |
| W5 | `workflow`: Bước ký điện tử nằm trong luồng | Một phần | Đã bấm thử: chưa ký thì không chuyển bước được; chưa tự tạo hồ sơ ký, chưa hiện tiến độ; thiếu kiểm thử |
| W6 | `workflow`: Gắn quy trình với Bảng dữ liệu và Tự động hóa | Một phần | Liên kết mở luật soạn sẵn đã bấm thử; chưa lưu và chạy thử luật, chưa thử ghi ngược vào bảng |
| W7 | `workflow`: SLA theo lịch làm việc cơ quan có ngày lễ nửa ngày, ngày làm bù | Một phần | Hạn rơi vào ngày nghỉ buổi chiều tính đến 11:30; chưa bấm thử, thiếu kiểm thử |
| W8 | `workflow`: In mã QR tra cứu phiếu trên bản in | Một phần | Đã bấm thử trên bản in; thiếu kiểm thử đơn vị |
| W9 | `workflow`: In phiếu khổ A4 | Xong | Đã có sẵn; đã xem bản in |
| W10 | `workflow`: Kéo thả Kanban | Xong | Đã có sẵn; thử bằng sự kiện kéo thả giả lập |
| E1 | `esign`: Ký số bằng chứng thư CA thật | Xong | Mục "chưa cấu hình" đã hiện mờ; ký bằng CA thật ngoài phạm vi |
| E2 | `esign`: Gửi trình ký một chạm từ tệp trong kho Tài liệu | Xong | Máy chủ đã có sẵn tuyến chép tệp; thêm bộ chọn trong hộp trình ký |
| E3 | `esign`: Đặt khung mã QR xác minh và khung "ngày ký" ở vị trí tùy chọn trên trang | Xong | Chưa dùng cùng bước cấp số (bước đó do Node hoàn tất) |
| E4 | `esign`: Lưu vị trí chữ ký ở trạng thái nháp rồi mới gửi trình | Xong | Bản nháp riêng của người soạn, chưa gửi cho ai |
| E5 | `esign`: Lọc hộp chờ ký theo loại lượt | Xong |  |
| E6 | `esign`: Bàn giao lượt ký cho người được ủy quyền | Xong | Chỉ cho người đang được ủy quyền và tự xem được mục nguồn |
| E7 | `esign`: Cấp số trong luồng ký xử lý ngay trên Rust | **Chưa làm** | Cố ý để ở Node (ghi chú trong esign.rs) |
| D1 | `delegation`: Nhật ký các việc người nhận đã xử lý thay mặt trong thời gian ủy quyền, xem ngay tại chi tiết ủy quyền | Xong | Nhật ký chỉ ghi thêm, chặn sửa/xóa ở cơ sở dữ liệu |
| D2 | `delegation`: Sửa ủy quyền đang chạy mà không phải hủy rồi tạo lại | Xong |  |
| D3 | `delegation`: Ủy quyền theo loại việc hẹp hơn thay vì cả phân hệ | Một phần | Kiểm thử đạt; chưa bấm chọn loại trên giao diện |
| D4 | `delegation`: Tự đề nghị tạo ủy quyền khi đơn nghỉ phép/công tác được duyệt | Một phần | Đã bấm thử thấy gợi ý; thiếu kiểm thử |
| D5 | `delegation`: Thẻ xác nhận / thu hồi gọn trên điện thoại | Xong | Đã xem ở 375px |
| D6 | `delegation`: Xuất Excel `.xlsx` thật | Một phần | Đã thử tải tệp .xlsx; thiếu kiểm thử |
## Trạng thái gói 04 (payroll, goals, attendance, timeoff, kpi: 41 mục), cập nhật 28/12/2026 10:16

Xong 16 · Một phần 2 · Chưa làm 17 · Không làm, ngoài phạm vi 6. Chi tiết và lý do từng mục ở §4 của từng tệp.

| Phân hệ | Xong | Một phần | Chưa làm | Không làm |
|---|---|---|---|---|
| KPI | 4 | 1 | 0 | 1 |
| Mục tiêu | 4 | 1 | 5 | 0 |
| Chấm công | 2 | 0 | 2 | 3 |
| Nghỉ phép | 2 | 0 | 4 | 1 |
| Tiền lương | 4 | 0 | 6 | 1 |

## Tóm tắt số lượng

- **Tổng số phân hệ có mục §4:** 28
- **Tổng số mục:** 217
  - **Cao:** 29
  - **Vừa:** 99
  - **Thấp:** 89

### Phân bổ theo phân hệ

| Phân hệ | Tổng | Cao | Vừa | Thấp |
|---|---:|---:|---:|---:|
| `admin` | 14 | 4 | 6 | 4 |
| `assets` | 8 | 1 | 5 | 2 |
| `attendance` | 7 | 0 | 3 | 4 |
| `automation` | 7 | 1 | 4 | 2 |
| `booking` | 9 | 1 | 6 | 2 |
| `chat` | 1 | 0 | 0 | 1 |
| `dashboard` | 2 | 0 | 1 | 1 |
| `delegation` | 6 | 1 | 3 | 2 |
| `docs` | 8 | 0 | 4 | 4 |
| `drive` | 9 | 3 | 3 | 3 |
| `esign` | 7 | 0 | 3 | 4 |
| `goals` | 10 | 0 | 5 | 5 |
| `gpmb` | 8 | 1 | 4 | 3 |
| `hrm` | 9 | 1 | 3 | 5 |
| `ipm` | 9 | 1 | 5 | 3 |
| `kpi` | 6 | 1 | 3 | 2 |
| `meetings` | 9 | 2 | 3 | 4 |
| `news` | 8 | 0 | 2 | 6 |
| `onboarding` | 10 | 2 | 6 | 2 |
| `payroll` | 11 | 0 | 5 | 6 |
| `portal` | 1 | 0 | 0 | 1 |
| `recruit` | 9 | 0 | 3 | 6 |
| `requests` | 9 | 2 | 4 | 3 |
| `tables` | 10 | 4 | 4 | 2 |
| `tasks` | 6 | 0 | 3 | 3 |
| `timeoff` | 7 | 0 | 3 | 4 |
| `training` | 7 | 1 | 3 | 3 |
| `workflow` | 10 | 3 | 5 | 2 |

## Danh mục chi tiết (xếp theo mức cần: Cao → Vừa → Thấp)

| Mức | Phân hệ | Chức năng | Nguồn tham chiếu | Công sức (ước) | Tình trạng API máy chủ | Ghi chú |
|---|---|---|---|---|---|---|
| **Cao** | `admin` | **Màn bắt buộc bật xác thực hai lớp** | Lark `d15` | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ đã chặn theo `must_setup_2fa`; giao diện mới chưa có lối thoát. |
| **Cao** | `automation` | Kích hoạt **theo lịch** (mỗi sáng thứ Hai, cuối tháng) và **nhắc trước hạn N ngày** trên cột ngày của bảng dữ liệu / công việc | Lark Automation | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: `automation/schedule.rs` có lịch chạy hằng ngày / hằng tuần / hằng tháng (kể cả cuối tháng) và `schedule.date_reminder` nhắc trước hạn. — Máy chủ chỉ có kích hoạt theo sự kiện. Nhắc hạn (gói thầu, hợp đồng, nghiệm thu) là nhu cầu thường xuyên của Ban. |
| **Cao** | `delegation` | Nhật ký các việc người nhận **đã xử lý thay mặt** trong thời gian ủy quyền, xem ngay tại chi tiết ủy quyền | Lark (đặc tả D1) | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: có bảng `dl_action_log` + trigger (`0121_goi02_delegation.sql`) và tuyến `GET /api/delegation/{id}/actions` (`delegation.rs:71`), kiểm quyền 2 tầng, phép kiểm buộc chỉ-ghi-thêm (`delegation.rs:753-757`). — Máy chủ chưa có tuyến trả danh sách này; lịch sử "thay mặt" hiện chỉ nằm trong từng phiếu đề xuất/nghỉ phép/quy trình. Cần cho việc kiểm tra, giải trình sau khi đi công tác về. |
| **Cao** | `drive` | **Xem trước PDF ngay trong ngăn chi tiết** (không tải về, không mở tab mới) | Lark Drive | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ đã có `GET /api/files/{id}?inline=1`; nhánh `fe/con-sot` đã bổ sung khung xem PDF nội tuyến. |
| ~~Cao~~ (đã làm máy chủ) | `drive` | **"Gửi trình ký" ngay từ tệp PDF trong Drive**, tự bật khóa xóa tệp nguồn | Lark Drive & Sign | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Xác nhận 31/12: `POST /api/drive/files/{id}/send-to-esign` có ở **cả hai bản** (Rust `drive.rs:2073`, Node `drive/extra.js:400`). — Máy chủ đã có (nhánh `fix/may-chu-dot2`) — xem bảng phân hệ. |
| **Cao** | `drive` | **Huy hiệu "Khóa trình ký"** trên dòng tệp và trong ngăn chi tiết | Lark Drive | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: `drive_sign.rs:25,30` gắn cờ `sign_locked` lên **các dòng tệp**, `drive.rs:2415` gắn trong **ngăn chi tiết** — đúng cả hai chỗ. — Lõi đã chặn xóa/ghi đè tệp đang trình ký kể cả quản trị, nhưng danh sách Drive chưa trả cờ đó nên người dùng chỉ biết khi thao tác bị từ chối. |
| **Cao** | `gpmb` | Cảnh báo hạn niêm yết dự thảo và hạn thông báo thu hồi đất | Không có ở Base/Lark — suy từ tham số của chính phân hệ | Vừa | **Xong** (28/12/2026 11:02) | Nút "Cảnh báo hạn" và dải cảnh báo trong hồ sơ. |
| ~~**Cao**~~ **XONG 31/12** | `kpi` | Mở danh sách bằng chứng ngay từ dòng tiêu chí (danh sách việc đúng hạn / trễ hạn, lượt điểm danh họp) | Lark "Evidence-linked Review" | Vừa | **Đã vá** | `/api/kpi/evaluations/{id}/evidence?criterion=<khóa>`: nguồn từng tiêu chí theo đúng luật của `suggestions` (`kpi/evidence.rs::crit_source`) — không tự động ⇒ sổ vi phạm (lọc theo `criterion_key`) kèm điểm danh họp; `sang_tao` ⇒ sáng kiến; tự động khác ⇒ danh sách việc. Vẫn che tên theo quyền người xem. Khóa lạ ⇒ 400. |
| **Cao** | `meetings` | **Tìm giờ trống (lưới rảnh/bận)**: xem song song lịch bận của từng người được mời, ngày nghỉ phép và lịch phòng trên một trục thời gian khi đang chọn giờ | Lark Calendar | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: tuyến đó có thật (`meetings/goi6.rs:9`), nhận `user_ids` nên xem song song nhiều người. — Hiện chỉ báo trùng **sau khi** đã chọn giờ (`/check`). Cần tuyến `GET /api/meetings/availability` — chỉ trả `start_at, end_at, status: busy\ |
| ~~Cao~~ (đã làm máy chủ) | `onboarding` | **Biểu mẫu khai báo thông tin cá nhân của người mới → đề xuất cập nhật Hồ sơ nhân sự** | Base Onboard (thư mời hội nhập) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ đã chạy ở Rust (nhánh `fix/may-chu-dot2`) — xem bảng phân hệ. |
| **Cao** | `onboarding` | **Lịch chạy nhắc hết thử việc hằng ngày (07:30)** | Base Onboard (nhắc tự động) | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: Rust có bộ lập lịch — `onboarding.rs:765 scheduler_tick`, `:777 start_scheduler` (Node: `onboarding/index.js:148` `scheduler.daily('onboarding.probation','07…')`). — Rust có tuyến `/probation/run` nhưng không có bộ lập lịch; hiện phải bấm tay. Giao diện đã có nút, nhưng không thay được việc chạy tự động. |
| **Cao** | `requests` | **Nhắc duyệt thủ công** từ người lập / người theo dõi (có giới hạn tần suất) | Lark Approval | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: `POST /api/requests/{id}/remind` có thật (`requests.rs:161`). — Hiện chỉ có nhắc tự động khi quá hạn và nút "Kiểm tra quá hạn" của quản trị. |
| **Cao** | `tables` | **Cột Tra cứu (Lookup) thành cột thật** — kéo giá trị một cột của bảng đích thành cột riêng, lọc và xuất được | Lark Base | Lớn | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: `tables_calc.rs:13,78` xử lý cột `lookup` như cột thật, sắp xếp được (`:295 sort_expr`), `tables_svc.rs:220` gắn `calc` cho từng cột và giải theo người đọc; có `/api/tables/{id}/export`. — Hiện chỉ hiện kèm trong chú giải của ô Liên kết (`options.lookup_cols`), không lọc, không sắp xếp, không xuất Excel riêng. |
| **Cao** | `tables` | **Cột Tổng hợp (Rollup)** — đếm/tổng/trung bình/nhỏ nhất/lớn nhất theo các bản ghi liên kết | Lark Base | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI HẲN: `tables_calc.rs:143,173` có `rollup` với đủ AVG / COUNT / MAX / MIN / SUM. — Ví dụ: tổng giá trị hợp đồng của một nhà thầu. Chưa có ở máy chủ lẫn giao diện. |
| **Cao** | `tables` | **Thanh tổng hợp cuối bảng** (Đếm, Tổng, Trung bình cho cột số/tiền), lưu theo chế độ xem | Lark Base | Vừa | **ĐÃ CÓ** (đo 31/12) | ⚠️ Ghi chú cũ SAI: `GET /api/tables/{id}/summary` có thật (`tables_http.rs:68`) → `C::summarize`. — Việc đối chiếu số liệu hiện phải xuất Excel rồi tự tính. Máy chủ chưa có tuyến trả số tổng hợp. |
| ~~**Cao**~~ **XONG** | `training` | Kết xuất **PDF chứng nhận** từ máy chủ (tệp lưu được, gửi kèm thư) thay vì chỉ in từ trình duyệt | Chuẩn Node (đối chiếu ghi "Proxy-Node") | Vừa | **ĐÃ CÓ Ở RUST** | **Đo lại 31/12: ghi chú cũ SAI.** Rust có đủ `certificate.pdf` (`training/http.rs:1404`), gửi thư (`:1414`), lưu hồ sơ nhân sự (`:1430`); PDF dựng bằng `esign::pdf::cert::build`. Đã thêm 6 phép kiểm hợp đồng (Rust 108/0). |
| **Cao** | `workflow` | **In phiếu khổ A4 không cần mẫu Word** | Base Workflow (in phiếu) | Nhỏ (UI) | Đã có API (chỉ UI) | Đã làm ở nhánh `fe/in-an` (`WfPrintPreview.vue`). |
| **Cao** | `assets` | Nhập tài sản từ **Excel** (.xlsx) thay vì chỉ CSV | Base Asset | Vừa | **Xong** (28/12/2026 11:02) | Rust tự đọc .xlsx/CSV và phát tệp mẫu Excel. |
| **Cao** | `hrm` | **Bàn giao nhân sự** khi thôi việc / điều động: danh sách việc, tệp, quyền cần chuyển sang người kế nhiệm | Base HRM | Vừa | **ĐÃ CÓ Ở RUST** (đo 31/12) | ⚠️ Ghi chú cũ SAI HẲN: Rust **đã port và làm nhiều hơn Node** — `GET/POST /api/hrm/handover/{uid}` (`hrm.rs:1701` → `hrm/handover.rs`): chuyển việc đang mở cho người kế nhiệm **và thu hồi thật** vai trò, nhóm, quyền trên từng đối tượng, phiên đăng nhập, mã truy cập API; chỉ trả SỐ LƯỢNG (không lộ tiêu đề); không tự nhận bàn giao về mình. Node cũng có đủ (`POST /handover/preview`, `POST /handover`). — Tài liệu ghi "Proxy-Node", nhưng thực tế **không có tuyến Rust nào** cho việc này và giao diện cũ cũng không có màn hình — coi như chưa có cả hai lớp. Đây là việc thường xuyên của một Ban QLDA khi luân chuyển cán bộ. |
| **Cao** | `ipm` | Lịch nhắc tự động hằng ngày (bảo lãnh, mốc tiến độ) chạy ở máy chủ Rust | Nghiệp vụ (ghi chú đầu `ipm.rs`) | Vừa | **Xong** (28/12/2026 11:02) | Cổng Rust tự chạy 07:40 (bảo lãnh, mốc tiến độ). |
| **Cao** | `admin` | **Giao diện nhóm người dùng** (tổ công tác, ban chỉ đạo, hội đồng) + vai trò thừa hưởng theo nhóm | Base Account (nhóm) | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ **đã có đủ** (`/api/groups/*` bên Node); chỉ thiếu giao diện — xem mục I. Cơ quan nhỏ lập tổ công tác liên tục. |
| **Cao** | `admin` | **Quên mật khẩu / đặt lại bằng email** trên giao diện mới | Base Account · Lark `d15` | Nhỏ (UI) | ✅ | ĐÃ CÓ (sửa lại 02/01/2027 — tôi ghi nhầm là "không làm"): SSO qua OpenID Connect đã làm xong, `GET /api/auth/sso/providers`; bộ kiểm `tests/contract/core/sso-test.mjs` dựng một nhà cung cấp OIDC GIẢ chạy ngay trên máy để kiểm trọn vòng. Chỉ còn chờ thành phố mở điểm đấu nối — phần mã đã sẵn sàng. |
| **Cao** | `admin` | **Tự sửa hồ sơ cá nhân + quyền công khai/riêng tư + nhận thông báo qua email** | Base Account | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ đã có `/api/me/profile`, `/api/me/privacy`, `/api/me/notify-prefs`, `/api/me/avatar`. |
| **Cao** | `booking` | **Duyệt nhanh ngay trong thẻ thông báo / trên điện thoại** (Duyệt · Từ chối · Xem) | Lark | Nhỏ (UI) | Đã có API (chỉ UI) | Lãnh đạo hay duyệt xe trên điện thoại. Tuyến duyệt hiện có dùng được, chỉ thiếu giao diện. |
| **Cao** | `meetings` | **Thẻ cuộc họp trong thông báo** có nút xác nhận tham dự một chạm + tóm tắt giờ, địa điểm, chủ trì | Lark Calendar | Nhỏ (UI) | Đã có API (chỉ UI) | Lãnh đạo xác nhận trên điện thoại. Dùng lại `POST /{id}/respond`, chưa cần tuyến mới. |
| **Cao** | `requests` | **Duyệt nhanh ngay trong thông báo / thẻ tin nhắn** (Duyệt · Từ chối · Xem), tóm tắt 3–5 trường chính | Lark Approval | Nhỏ (UI) | Đã có API (chỉ UI) | Lãnh đạo hay duyệt trên điện thoại. Máy chủ chưa có tuyến duyệt nhanh riêng; có thể tạm dùng tuyến duyệt hiện có từ bảng thông báo. |
| **Cao** | `tables` | Nhắc **không thu thập CCCD / số tài khoản / thông tin người dân** ngay khi tạo bảng và tạo biểu mẫu công khai | Lark (ràng buộc bảo mật §6) | Nhỏ (UI) | Đã có API (chỉ UI) | Chưa có ở cả hai giao diện; là ranh giới bảo mật đã chốt của dự án — nên hiện thành dải nhắc cố định. |
| **Cao** | `workflow` | **Kéo thả Kanban theo bước** (bản cũ đã có, giao diện mới bỏ mất) | Base Workflow | Nhỏ (UI) | Đã có API (chỉ UI) | Không phải thiếu ở máy chủ — chỉ là giao diện; xếp đầu danh sách việc phải làm lại. |
| **Cao** | `workflow` | **Chuyển bước nhanh ngay trong thông báo / trên điện thoại** (Chuyển bước · Trả về · Xem, kèm 3–5 trường chính) | Lark (thẻ tác vụ) | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ chưa có tuyến rút gọn; tạm dùng `forward`/`back` hiện có từ bảng thông báo. |
| **Vừa** | `assets` | Xuất Excel (.xlsx) cho sổ TSCĐ, sổ CCDC, báo cáo tổng hợp (ngoài CSV) | Chuẩn Base + thói quen Phòng KH-TC | Vừa | **Xong** (28/12/2026 11:02) | Nút "Excel" trong Báo cáo; Rust tự dựng tệp. |
| **Vừa** | `esign` | Bàn giao lượt ký cho người được ủy quyền | Base Sign | Vừa | Cần kiểm tra API | Giao diện cũ có hiển thị "Nhận bàn giao từ …" nhưng mã Rust của esign chưa trả trường này (cần kiểm với phân hệ ủy quyền). |
| **Vừa** | `gpmb` | Nhắc hạn tự động (thông báo/thư khi quá hạn chi trả) | Không có ở Base/Lark | Vừa | **Xong** (28/12/2026 11:02) | Thông báo trong hệ thống 07:50 hằng ngày; không gửi thư. |
| **Vừa** | `news` | Bình luận nhiều tầng (trả lời lồng nhau) | Lark | Vừa | Cần kiểm tra API | Bình luận dùng bảng chung, cần kiểm mức hỗ trợ trả lời lồng. |
| **Vừa** | `requests` | SLA tính theo **lịch làm việc cơ quan** có ngày lễ nửa ngày, ngày làm bù | Lark Approval | Vừa | Cần kiểm tra API | Hiện tính theo giờ làm việc; cần kiểm lại mức hỗ trợ ngày lễ (cần kiểm). |
| **Vừa** | `workflow` | **SLA theo lịch làm việc cơ quan** có ngày lễ nửa ngày, ngày làm bù | Lark Approval | Vừa | Cần kiểm tra API | Hiện tính theo ngày làm việc; cần kiểm lại mức hỗ trợ ngày lễ **(cần kiểm)**. |
| **Vừa** | `admin` | Đăng nhập **một lần (SSO)** / liên kết tài khoản với hệ thống định danh của thành phố | Base Account | Lớn | ⛔ | **KHÔNG LÀM Ở ĐÂY** (đo 02/01/2027): cần hệ thống định danh của thành phố cấp điểm đấu nối (máy chủ định danh, chứng thư, thỏa thuận kỹ thuật) — việc liên cơ quan, không phải việc mã của kho này. Đã có xác thực hai lớp + khóa phiên thay thế. |
| **Vừa** | `admin` | **Chính sách mật khẩu cấu hình được** (độ dài, hạn đổi định kỳ, cấm dùng lại mật khẩu cũ) | Base Account · Lark `d15` | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 474. |
| **Vừa** | `admin` | **Nhật ký thao tác nhạy cảm có kết quả 200/403** và bộ lọc riêng cho hành động nhạy cảm | Lark `d17` | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `security_log.rs` — lớp trung gian ghi MỌI 403 cùng 2xx ở khu vực nhạy cảm (bảng `security_log`, khác `audit_logs`), có tuyến `GET /api/admin/security-log` và tab riêng `SecurityLogTab.vue`. |
| **Vừa** | `admin` | **Command Palette `Ctrl+K`** + bảng phím tắt (`g n`, `g t`, `g r`, `?`) | Lark `d20` | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Tìm kiếm toàn cục đã có; thiếu lớp phủ lệnh nhanh và điều hướng bằng bàn phím. |
| **Vừa** | `admin` | **Chỉ báo trạng thái kết nối SSE** (*Đã kết nối / Đang kết nối lại*) và **xử lý nhanh ngay trên thẻ thông báo** | Lark `d18`, `notifications-search` | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có chuông + danh sách; bấm là mở trang chi tiết. |
| **Vừa** | `assets` | Lịch bảo dưỡng định kỳ có nhắc việc tự động, không chỉ cột "hạn kế tiếp" | Base Asset (bảo dưỡng) | Vừa | **Xong** (28/12/2026 11:02) | Thông báo nhắc 07:45 hằng ngày. |
| **Vừa** | `assets` | Đề xuất mua sắm tài sản gắn thẳng vào tài sản hình thành sau đó | Base Asset + Base Request | Vừa | **Xong** (28/12/2026 11:02) | Chọn đề xuất đã duyệt khi ghi tăng để điền số chứng từ (không lập liên kết cấu trúc). |
| **Vừa** | `attendance` | Kết nối trực tiếp máy chấm công (đẩy dữ liệu tự động) | Base Checkin | Vừa | **CÓ MỘT PHẦN** | ⚠️ Soát lại 31/12: đúng một nửa; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 480. |
| **Vừa** | `automation` | Bộ **kịch bản liên ứng dụng dựng sẵn** phong phú (tuyển dụng → tiếp nhận, nhân sự → đề xuất, v.v.) | Base (nhóm bài tích hợp API/Webhook) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện có 6 mẫu; máy chủ là bộ máy luật tổng quát nên chỉ cần bổ sung mẫu. |
| **Vừa** | `automation` | Trình dựng luồng **trực quan dạng khối** nối dọc, bước sau dùng được kết quả bước trước làm biến | Lark Automation | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Phần bố cục khối làm được ngay ở giao diện; phần "biến đầu ra của bước trước" cần máy chủ hỗ trợ. |
| **Vừa** | `automation` | Hành động gửi **thẻ tương tác** vào kênh tin nhắn (có nút mở phiếu / xác nhận) | Lark Bot | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ gửi tin văn bản. |
| **Vừa** | `automation` | Thêm sự kiện nguồn: đơn nghỉ **mới tạo**, công việc **sắp/quá hạn**, đề xuất **quá hạn duyệt**, tài sản, đặt phòng… | Base / Lark | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Danh mục hiện có 19 sự kiện; chưa có sự kiện "quá hạn". |
| **Vừa** | `booking` | **Nhóm tài nguyên** và phân quyền theo nhóm (vd "Xe công", "Thiết bị hội trường") thay vì từng tài nguyên một | Base Booking | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện mỗi tài nguyên có một người quản lý riêng (`manager_id`), ngoài ra là quyền quản lý chung. Cơ quan nhỏ còn chịu được, nhưng nhiều thiết bị thì khai báo mệt. |
| **Vừa** | `booking` | **Trường tùy chỉnh theo mục đích sử dụng** (ví dụ số quyết định công tác, tên đoàn khách) | Base Booking | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 486. |
| **Vừa** | `booking` | **Thời hạn (SLA) cho người duyệt lượt đặt** + nhắc trước hạn, leo thang | Base Booking | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ mới có nhắc tự động khi lượt đang chờ và khi quá hạn trả, chưa có hạn xử lý theo bước. |
| **Vừa** | `booking` | **Xuất Excel danh sách đơn đăng ký** (không phải báo cáo tháng) | Base Booking | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 488. |
| **Vừa** | `booking` | **Lưới thời gian ngang theo giờ** trong ngày cho từng tài nguyên (không chỉ theo ngày) | Lark (`docs/lark/booking.md`) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện mỗi ô là một ngày, xếp chồng các lượt; lịch dày thì khó nhìn ra khoảng trống. |
| **Vừa** | `booking` | Trạng thái **409 Conflict** hiển thị thành màn lỗi riêng có gợi ý đổi giờ / đổi tài nguyên | Lark (đặc tả D1) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — `/ui` hiện chỉ hiện thông báo nổi với nguyên văn thông điệp máy chủ. |
| **Vừa** | `dashboard` | **Xuất bảng điều hành** ra Excel/PDF để đính kèm báo cáo giao ban | Chuẩn Base (các app đều xuất được) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Đã có mã và tuyến xuất; còn thiếu bước bấm thử nút Excel, In/PDF trên giao diện. |
| **Vừa** | `delegation` | Sửa ủy quyền đang chạy (gia hạn thời gian, đổi phạm vi) mà không phải hủy rồi tạo lại | Lark (đặc tả ghi PUT) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có tạo và hủy. Gia hạn thêm vài ngày là tình huống hay gặp. |
| **Vừa** | `delegation` | Ủy quyền theo **loại việc hẹp hơn** (vd chỉ một nhóm đề xuất, một quy trình cụ thể) thay vì cả phân hệ | Base (ủy quyền duyệt trong ứng dụng đề xuất) | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: có phép kiểm `narrowed_delegation_only_covers_listed_request_types` (`delegation.rs:772`). — Hiện phạm vi chỉ có 3 mức phân hệ. |
| **Vừa** | `delegation` | Tự đề nghị tạo ủy quyền khi đơn nghỉ phép/công tác được duyệt | Lark (phê duyệt khi vắng mặt) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Có thể làm ở giao diện: sau khi đơn nghỉ được duyệt, gợi ý mở `/delegation?new=1` với thời gian điền sẵn. |
| **Vừa** | `docs` | Xuất danh sách/sổ ra Excel (.xlsx) thật | Base Office | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Rust mới xuất CSV (`docs/csv.rs` ghi "CHƯA port xlsx"); danh sách yêu cầu giữ số chưa có nhánh xuất. |
| **Vừa** | `docs` | Kho tri thức dạng cây (không gian, trang con, mục lục tự động) | Base Knowledge / Lark Wiki | Lớn | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 496. |
| **Vừa** | `docs` | Xác nhận đã đọc cho trang quy chế trong kho tri thức | Lark Wiki | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 497. |
| **Vừa** | `drive` | Khối **Hồ sơ ký điện tử liên quan** trong ngăn chi tiết (mã hồ sơ, trạng thái, người ký, biên bản hoàn tất) | Lark Drive & Sign | Vừa | **ĐÃ CÓ** (đo lại 31/12) | ✅ Soát lại 31/12: `drive_sign::related` đã làm sẵn, gọi trong ngăn chi tiết tệp (`drive.rs:2519`), nối qua `drive_sign_links` do máy chủ ghi. — Cần một tuyến tra hồ sơ ký theo `file_id`. |
| **Vừa** | `drive` | **Đặt khung chữ ký / mã QR trực tiếp trên trang PDF** | Lark Sign | Vừa | **VIỆC GIAO DIỆN** | 🖥️ Soát lại 31/12: phần máy chủ đã đủ; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 499. |
| **Vừa** | `drive` | **Kéo thả mục vào thư mục trên cây** để di chuyển | Lark Drive | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện phải qua hộp thoại Di chuyển (bản cũ cũng vậy). |
| **Vừa** | `esign` | Gửi trình ký một chạm từ tệp trong kho Tài liệu | Lark Drive + Sign | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ chỉ nhận nguồn từ đề xuất, quy trình, văn bản đi/đến; tệp Drive chưa là nguồn hợp lệ. Tạm thời: tải tệp về rồi tải lên trình ký. |
| **Vừa** | `goals` | Sơ đồ căn chỉnh dạng bản đồ (nút – đường nối, xem ngang/dọc) | Lark OKR (docs/lark/goals-okr.md) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Dữ liệu `parent_id` đã đủ để vẽ; chưa có tuyến `alignment-tree` riêng (không bắt buộc). |
| **Vừa** | `goals` | KR lấy số từ cột tổng hợp của Bảng dữ liệu | Lark OKR | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): cột `gl_key_results.src_table_id` / `src_field` + `tables_http::aggregate_for`; có phép kiểm đối chiếu ở `tests/contract/goals/goals-api.mjs:97`. |
| **Vừa** | `goals` | Sao chép khung mục tiêu từ kỳ trước | Lark OKR (docs/lark/goals.md) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ chưa có; tạm dùng Xuất Excel kỳ trước → Nhập Excel kỳ mới. |
| **Vừa** | `gpmb` | Xuất danh sách hồ sơ ra Excel | Không có ở Base/Lark | Vừa | **Xong** (28/12/2026 11:02) | Nút "Xuất danh sách", lược cột theo quyền. |
| **Vừa** | `gpmb` | Xem lịch sử thay đổi của một hồ sơ | Không có ở Base/Lark | Vừa | **Xong** (28/12/2026 11:02) | Thẻ "Lịch sử" trong hồ sơ. |
| **Vừa** | `gpmb` | Thao tác hàng loạt (phân Tổ/cán bộ, ghi nhận một bước cho nhiều hồ sơ) | Không có ở Base/Lark | Vừa | **Xong** (28/12/2026 11:02) | Chọn nhiều hồ sơ: phân Tổ, cán bộ, ghi một bước. |
| **Vừa** | `hrm` | **Gửi hợp đồng / quyết định qua thư điện tử** và **trình ký số** ngay từ hồ sơ | Base HRM (hợp đồng) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ tạo và tải tệp .docx. Phân hệ `esign` đã có — cần nối "Tạo văn bản → trình ký". |
| **Vừa** | `hrm` | **Duyệt quyết định theo luồng + SLA** (hiện chỉ lập rồi áp dụng) | Base HRM | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: đã có `POST /api/hrm/decisions/{rid}/submit` + `/approve` (`hrm/extra.rs:15,16`); SLA là cột `approval_due` + nhắc qua `approval_reminded_at` (`:50`). — Quyết định nhân sự thực tế phải qua Giám đốc ký; hiện hệ thống coi như đã ký sẵn. Có thể nối sang phân hệ `workflow`. |
| **Vừa** | `ipm` | Tìm kiếm toàn cục, ô tổng hợp trang chủ, bàn giao dự án khi cán bộ nghỉ việc | Nghiệp vụ (hook của Node, tài liệu nhóm E) | Vừa | **Một phần** (28/12/2026 11:02) | Đã tìm được dự án ở ô tìm kiếm chung. Ô tổng hợp trang chủ và bàn giao khi nghỉ việc vẫn do lõi Node làm. |
| **Vừa** | `ipm` | Tệp đính kèm cho gói thầu (hồ sơ mời thầu, QĐ phê duyệt kết quả) | Nghiệp vụ | Vừa | **Xong** (28/12/2026 11:02) | Đã có sẵn trước đợt này; chỉ chấm lại. |
| **Vừa** | `ipm` | Nhập hàng loạt từ Excel (dự án, hợp đồng, kế hoạch vốn) | Lark (bảng nhập liệu) | Vừa | **Xong** (28/12/2026 11:02) | Nút "Nhập Excel": tệp mẫu, xem thử, ghi. |
| **Vừa** | `ipm` | Xem nhật ký thay đổi ngay trong chi tiết dự án, hợp đồng | Lark (lịch sử bản ghi) | Vừa | **Xong** (28/12/2026 11:02) | Mục "Lịch sử thay đổi" trong chi tiết dự án, hợp đồng. |
| **Vừa** | `ipm` | Trình duyệt/ký hồ sơ thanh toán trước khi ghi nhận giải ngân | Nghiệp vụ | Vừa | **Xong** (28/12/2026 11:02) | Tùy chọn bắt buộc gắn phiếu đề xuất đã duyệt khi ghi giải ngân (mặc định tắt). Không thêm ký số riêng. |
| **Vừa** | `kpi` | Bảng điều hành lãnh đạo tùy biến: lưới thẻ chỉ số (việc đúng hạn, duyệt đúng hạn, tiến độ mục tiêu quý) + ghim bộ lọc Kỳ / Phòng | Lark BI Dashboard (đặc tả `kpi-dashboard.md`) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ chưa có tuyến nào: đặc tả đề nghị `/api/dashboard/overview` và `/api/dashboard/layouts`, chưa tồn tại trong mã. Chỉ được lấy số liệu tổng hợp non-PII, trưởng phòng chỉ thấy phòng mình. |
| **Vừa** | `kpi` | Lấy lại số liệu gợi ý mới nhất khi phiếu còn nháp (nút "tính lại gợi ý") | Lark (đặc tả đề nghị `/refresh-evidence`) | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện gợi ý tính khi tải phiếu; chưa có tuyến riêng. Người dùng không biết số liệu chụp lúc nào. |
| **Vừa** | `kpi` | Ảnh chụp bằng chứng tại thời điểm chốt kỳ (lưu lại số liệu công việc / họp để giải trình về sau) | Lark (bảng `rs_kpi_calibration`) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện kết quả quý và năm có lưu `snapshot`, nhưng phiếu tháng không lưu ảnh chụp số liệu nguồn. Sau khi dữ liệu Công việc thay đổi thì không dựng lại được căn cứ cũ. |
| **Vừa** | `meetings` | **Xuất lịch `.ics`** để đồng bộ vào lịch cá nhân / Outlook (và cập nhật khi đổi giờ, hủy) | Lark Calendar | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cần `GET /api/meetings/{id}/ics` + lưu `ical_uid`, `ical_seq`. |
| **Vừa** | `meetings` | **Chế độ điều hành họp trực tiếp**: màn hình chia cột — mục chương trình đang chạy có đồng hồ đếm thời lượng, mở nhanh phiếu biểu quyết ngay cạnh mục đang thảo luận, ghi chú riêng song song biên bản chung | Lark Meetings | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cần trạng thái `live_state`, `active_agenda_id`, `agenda_started_at` và tuyến `POST /{id}/live/agenda/{aid}`. Trước mắt giao diện có thể làm nhẹ: một tab “Đang họp” gom Chương trình + Điểm danh nhanh + Biên bản. |
| **Vừa** | `meetings` | **Việc tồn từ kỳ trước** của chuỗi họp: tự kéo kết luận / công việc chưa hoàn thành của kỳ trước lên mục “Rà soát kỳ trước” của kỳ này | Lark Calendar (recurring) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Rất hợp với giao ban tuần. Cần `GET /api/meetings/{id}/carry-over` lọc theo `series_id`. |
| **Vừa** | `news` | Trích chữ tệp Word/PDF/PowerPoint trong Thư viện để tìm toàn văn | (ghi chú WAVE 8.2 trong tài liệu đối chiếu) | Lớn | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Bản Rust còn thiếu phần trích chữ; tìm theo nội dung tệp có thể chưa ra kết quả. |
| **Vừa** | `onboarding` | Đồng bộ đầu mục theo **sự kiện** trạng thái công việc (thay vì đối soát khi mở trang) | Base (liên thông Onboard ↔ Wework) | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Rust chưa có bộ nghe sự kiện nội bộ; `reconcile()` khi mở quy trình đã che gần hết nhu cầu, nhưng danh sách quy trình (`/processes`) **không** đối soát nên % tiến độ ở bảng có thể cũ hơn chi tiết. |
| **Vừa** | `onboarding` | **Nhập Excel hàng loạt** hồ sơ hội nhập (khởi tạo nhiều quy trình một lần) | Base Onboard | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cả Node lẫn Rust đều mới "một phần". Với một Ban QLDA nhỏ (tiếp nhận lẻ tẻ) thì mức cần không cao. |
| **Vừa** | `onboarding` | **Bàn giao khi nghỉ việc**: quét các công việc, đề xuất còn mở của người nghỉ và buộc chuyển người trước khi khóa tài khoản | Lark (`handover`) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ là một đầu mục mẫu chữ ("Lập danh mục và bàn giao công việc") — không có màn hình liệt kê việc còn mở. Đây là rủi ro thật khi người nghỉ việc. |
| **Vừa** | `onboarding` | Trừ **ngày lễ** khi tính hạn đầu mục | Base / Lark (`calendar.addWorkingDays`) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — `due_date()` của Rust mới trừ thứ Bảy/Chủ nhật. Cần lịch nghỉ lễ do lane Nền sở hữu. Trước mắt giao diện phải ghi chú đúng ("trừ thứ Bảy, Chủ nhật"), đừng hứa trừ lễ. |
| **Vừa** | `onboarding` | Liên thông **Tuyển dụng → Hội nhập** tự khởi tạo quy trình cho người trúng tuyển | Base (E-hiring → Onboard) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cấu hình "Mẫu hội nhập mặc định" đã có ở `/settings`, nhưng chưa thấy nơi nào gọi tự động. |
| **Vừa** | `payroll` | Lương thành phần, chính sách lương, chu kỳ lương đồng bộ hai chiều với hồ sơ nhân sự | Base HRM ↔ Payroll | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `payroll/src.rs` lấy `hrm.salary_coef`, `hrm.position_allowance`, `hrm.salary_step`, `hrm.tnvk`… từ hồ sơ nhân sự; cột bảng lương khai nguồn trong `payroll/cfg.rs`. |
| **Vừa** | `payroll` | Phiếu lương xuất thẳng PDF | Base Payroll | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện in qua trình duyệt rồi lưu PDF; tài liệu tổng hợp ghi cần thư viện PDF. |
| **Vừa** | `payroll` | Xác thực lại trước khi mở phiếu lương của tôi | Lark (shell-ui-pii-modules) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ dựa vào phiên đăng nhập. |
| **Vừa** | `payroll` | Che mặc định trường nhạy cảm, bấm mới hiện | Lark (shell-ui-pii-modules) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ không có cờ che theo trường: hoặc trả đủ, hoặc từ chối. Nếu làm thì chỉ là che hiển thị ở giao diện, không thay cho kiểm quyền. |
| **Vừa** | `payroll` | Bố cục riêng cho màn hình hẹp ≤ 768px | Lark (mockup payroll) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Người lao động thường xem phiếu trên điện thoại. |
| **Vừa** | `recruit` | Chấm ẩn danh theo mã ứng viên (che họ tên với người chấm cho tới khi khóa vòng) | Lark (đặc tả + mockup) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ hiện chỉ che điểm và phiếu của người khác (`round_result_for`), vẫn trả `full_name` cho hội đồng. Cần đổi ở máy chủ trước, giao diện không tự che được |
| **Vừa** | `recruit` | Khóa vòng bởi chủ tịch/thư ký rồi mới công bố bảng xếp hạng vòng | Lark (đặc tả đề xuất bảng khóa vòng và tuyến khóa) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Chưa có tuyến khóa vòng; mốc công bố hiện là trạng thái đợt `finalized`. Tuyến `/pipeline`, `/rounds/{rid}/score`, `/rounds/{rid}/lock` trong đặc tả Lark **không tồn tại** — đừng gọi |
| **Vừa** | `recruit` | Bộ kịch bản liên ứng dụng dựng sẵn (tuyển dụng → hội nhập → đề xuất → giao việc) | Base (nhiều app) | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có một nối: chuyển người trúng tuyển kèm khởi tạo hội nhập |
| **Vừa** | `requests` | Nhắc **sắp đến hạn** (trước khi quá SLA) và **leo thang** lên cấp trên khi quá hạn lâu | Lark Approval | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện mới đánh dấu và nhắc khi đã quá hạn. |
| **Vừa** | `requests` | **Xin ý kiến** ngoài luồng (người được hỏi chỉ góp ý, không quyết định); chèn người duyệt **trước / sau** mình | Lark Approval | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện có chuyển tiếp, bổ sung người cùng bước, giao hẳn bước — chưa có "xin ý kiến" và chèn trước/sau. |
| **Vừa** | `requests` | **Bước ký điện tử nằm trong luồng** (tự đẩy tệp sang ký, tự khóa tệp, hiện tiến độ ký trong dòng thời gian) | Lark Approval | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện ký điện tử là khối riêng thao tác tay + "Ký và chấp thuận". |
| **Vừa** | `tables` | **Cố định cột bên trái (freeze)** và kéo đổi độ rộng cột ngay trên lưới | Lark Base | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — `/ui` đã lưu `width` trong định nghĩa cột; còn thiếu thao tác kéo và việc lưu độ rộng theo từng chế độ xem. |
| **Vừa** | `tables` | **Nhóm dòng trong Lưới** (group by) có tiêu đề nhóm gập được và số đếm | Lark Base | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ Kanban chia làn được; Lưới chưa nhóm. |
| **Vừa** | `tables` | **Quyền cấp cột** — ẩn hoặc khóa sửa một số cột với vai trò Xem / Biên tập (ví dụ cột giá dự toán) | Lark Base | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Đặc tả có bảng `rs_table_column_acl`; máy chủ hiện chỉ phân quyền cấp bảng. Hiện phải tách thành hai bảng mới che được số liệu nhạy cảm. |
| **Vừa** | `tables` | **Chế độ xem chỉ đọc chia sẻ được** (chia sẻ một góc nhìn thay vì cả bảng) | Lark Base | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện `config.audience` chỉ ẩn chế độ xem khỏi danh sách, không thu hẹp quyền dữ liệu. |
| **Vừa** | `tasks` | Thư nhắc việc theo mẫu gốc của Base | Base Wework | Vừa | **ĐÃ XONG** (vá 31/12) | ✅ Vá 31/12 **tận gốc**: lần theo dòng này lòi ra lỗi nặng hơn — thông báo do bản Rust ghi thẳng vào bảng KHÔNG ra email dù người dùng đã bật. Thêm tác vụ nền `core.notify_mail` quét bảng `notifications` (xem hộp 🔴 trong DO-LAI-VUA-THAP.md). — Nhắc hạn/quá hạn đã có qua thông báo trong hệ thống (tiến trình nền Node). |
| **Vừa** | `tasks` | Ngăn kéo chi tiết trượt từ phải, giữ nguyên danh sách phía sau | Lark Tasks | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — `/ui` đã có ngăn kéo nhưng nội dung quá mỏng; nên giữ kiểu này cho xem nhanh, kèm nút "mở trang đầy đủ". |
| **Vừa** | `timeoff` | Luồng duyệt nhiều kiểu (cố định nhiều bước / linh động / có điều kiện) | Base Timeoff | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): bảng `to_type_steps` + tuyến `/api/timeoff/types/{tid}/steps`, mỗi loại nghỉ có luồng duyệt riêng. |
| **Vừa** | `timeoff` | Duyệt hàng loạt nhiều đơn một lần | Base Timeoff | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ chỉ có tạo hàng loạt (`/requests/bulk`), chưa có duyệt hàng loạt; giao diện có thể gọi lần lượt từng đơn. |
| **Vừa** | `training` | Xuất Excel **bằng Rust** (hiện mọi `format=xlsx` đều chuyển tiếp sang Node) | Chuẩn Node | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: `training/http.rs:41 table_file` sinh xlsx bằng `rust_xlsxwriter` cho CẢ BA nút xuất (kế hoạch `:441`, học viên `:926`, báo cáo `:1559`). Đã khóa bằng phép kiểm hợp đồng (112 đạt ở Rust, 106 ở Node). — Khi tắt Node thì ba nút xuất Excel (kế hoạch, học viên, báo cáo) sẽ hỏng; CSV vẫn chạy. |
| **Vừa** | `training` | **Lộ trình học bắt buộc theo vị trí việc làm** — tự gán bộ khóa cho người mới khi hội nhập xong | Lark (chuỗi Tuyển dụng → Hội nhập → Đào tạo, đặc tả mục 3) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ đã phát sự kiện `training.completed` và `onboarding` có sự kiện việc hoàn tất; còn thiếu phần nối hai đầu và bảng cấu hình "vị trí ↔ bộ khóa bắt buộc". |
| **Vừa** | `training` | Thống kê **tỷ lệ xác nhận quy chế theo phòng** thành báo cáo riêng | Lark (Training Hub) | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: `GET /api/training/reports?by=ack` (`training/http.rs:1531-1534`), phòng còn nhiều người chưa xác nhận xếp trước. — Báo cáo hiện có `ack_at` trong bảng chi tiết nhưng không có cách xem nhanh "phòng nào còn bao nhiêu người chưa xác nhận quy chế X" — đây là số liệu hay bị hỏi khi ban hành quy chế mới. |
| **Vừa** | `workflow` | **Nhắc sắp đến hạn** (trước khi quá hạn bước) và **leo thang** lên quản lý quy trình khi quá hạn lâu | Lark Approval / Base Workflow | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ nhắc khi **đã** quá hạn (08:05 ngày làm việc, mỗi phiếu một lần/ngày). |
| **Vừa** | `workflow` | **Gửi email theo sự kiện bước** thật sự chạy | Base Workflow | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cấu hình đã lưu đủ (sự kiện, bước, người nhận, tiêu đề, nội dung, biến), nhưng Rust **không gửi thư** (`meta.mailConfigured = false`). Giao diện phải nói rõ. |
| **Vừa** | `workflow` | **Bước ký điện tử nằm trong luồng** (tự đẩy tệp sang ký, tự khóa tệp, hiện tiến độ ký trên dòng thời gian) | Lark Approval | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện ký điện tử là khối riêng thao tác tay + “Ký và chuyển bước”. |
| **Vừa** | `esign` | Cấp số trong luồng ký xử lý ngay trên Rust | Base Sign | Vừa | Còn phụ thuộc Node / cần port Rust | Đang chuyển tiếp sang Node; phụ thuộc Node còn chạy. |
| **Vừa** | `admin` | **Cây phòng ban dạng cây** (kéo thả sắp xếp, gộp/tách đơn vị) | Lark `d17` · Base Account | Nhỏ (UI) | Đã có API (chỉ UI) | Hiện là bảng phẳng; máy chủ đã có `parent_id` và `sort_order`. |
| **Vừa** | `assets` | Quét mã bằng **máy ảnh điện thoại** (không cần máy quét rời) | Lark (đặc tả D1 — kiểm kê trên mobile ≤ 768px) | Nhỏ (UI) | **Xong** (28/12/2026 11:02) | Nút "Quét bằng máy ảnh" trong đợt kiểm kê. Chưa thử trên điện thoại thật; trình duyệt không hỗ trợ thì báo gõ mã. |
| **Vừa** | `attendance` | Nút "giải trình / bổ sung công" ngay trên từng dòng ngày bất thường của bảng công | Lark Attendance | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ đã đủ (đề xuất chấm công); chỉ là cách bố trí giao diện — nên làm khi dựng lịch tháng. **Đã làm 26/12/2026** (bấm ngày → hộp chi tiết → tạo đề xuất đúng ngày; chưa có nút ngay trên ô). |
| **Vừa** | `attendance` | Thẻ chấm công + số dư quỹ phép gộp một màn cá nhân | Lark Attendance & Timeoff | Nhỏ (UI) | Đã có API (chỉ UI) | Chỉ cần giao diện, ghép `/attendance/my` với `/timeoff/balances`. |
| **Vừa** | `docs` | Thẻ duyệt nhanh trên điện thoại (bút phê, duyệt cấp số ≤ 768px) | Lark (đặc tả D1) | Nhỏ (UI) | Đã có API (chỉ UI) | Thuần giao diện; máy chủ đã đủ. Lãnh đạo hay dùng điện thoại. |
| **Vừa** | `goals` | Đường cong tiến độ qua các lần check-in | Lark OKR | Nhỏ (UI) | Đã có API (chỉ UI) | Có thể vẽ từ `checkins[].progress_after` — chỉ thiếu giao diện. |
| **Vừa** | `goals` | Danh sách "quá 7 ngày chưa check-in" của tôi / phòng tôi | Lark OKR | Nhỏ (UI) | Đã có API (chỉ UI) | Đã có cờ `needs_checkin` trên từng mục tiêu; chỉ cần bộ lọc ở giao diện. |
| **Vừa** | `onboarding` | **Nhóm đầu mục theo mốc ngày công (T+1, T+3, T+7, T+30)** và theo phòng phối hợp | Lark (Onboarding Checklist Timeline) | Nhỏ (UI) | Đã có API (chỉ UI) | Thuần giao diện: dữ liệu đã đủ (`due_days`, `due_date`), chỉ cần gom nhóm theo mốc thay vì liệt kê phẳng. Giúp người mới thấy "tuần đầu làm gì". |
| **Vừa** | `tasks` | Bấm huy hiệu trạng thái ngay trên dòng danh sách để đổi nhanh | Lark Tasks (docs/lark/tasks.md) | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ đã có `/start`, `/move`; chỉ thiếu giao diện. |
| **Vừa** | `timeoff` | Trung tâm cá nhân gộp chấm công + số dư các quỹ phép + biến động trên một màn | Lark Attendance & Timeoff | Nhỏ (UI) | Đã có API (chỉ UI) | Dữ liệu đã đủ ở API (`/timeoff/balances`, `/timeoff/ledger`, `/attendance/my`); chỉ cần giao diện. |
| **Vừa** | `workflow` | **Gắn quy trình với Bảng dữ liệu và Tự động hóa** (sinh phiếu tự động từ sự kiện, ghi ngược kết quả vào bảng) | Base Workflow + API-Webhook | Nhỏ (UI) | Đã có API (chỉ UI) | Máy chủ đã có catalog sự kiện `workflow.created/stage/done/failed` trong phân hệ Tự động hóa; giao diện Quy trình chưa có chỗ xem/cấu hình. |
| **Vừa** | `assets` | Linh kiện, vật tư tiêu hao kèm tồn kho (nhập – xuất – tồn, cấp phát vật tư) | Base Asset | — | **Không làm** (28/12/2026 11:02) | Ngoài phạm vi đã chốt. |
| **Vừa** | `hrm` | **Chính sách bảo hiểm, phúc lợi** gán theo nhân sự | Base HRM | — | Ngoài phạm vi | Chưa clone (ngoài phạm vi giai đoạn này). Với cơ quan nhà nước nhỏ, BHXH đã theo lương nên mức cần không cao. |
| **Thấp** | `delegation` | Xuất Excel (ngoài CSV) | Chuẩn Node | Vừa | Cần kiểm tra API | Rust chuyển tiếp mọi `format` sang Node; bản Node chỉ thấy nhánh `csv` (cần kiểm `xlsx`). |
| **Thấp** | `news` | Mở/đóng kênh, tắt thông báo riêng cho một bình chọn | Base Inside | Vừa | Cần kiểm tra API | Tài liệu đối chiếu ghi Base có; tuyến hiện tại không có thao tác này (cần kiểm). |
| **Thấp** | `payroll` | Hạn xử lý (SLA) cho người duyệt bảng lương | Base Payroll | Vừa | Cần kiểm tra API | Tài liệu đối chiếu ghi "Có" nhưng không thấy trong mã Rust của phân hệ (cần kiểm). |
| **Thấp** | `admin` | **Giới hạn truy cập theo dải IP** hoặc theo mạng cơ quan | Base Account | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Chưa có. |
| **Thấp** | `admin` | **Lọc thông báo "Quan trọng – cần xác nhận đã đọc"** và nút xác nhận đọc ngay trong thông báo | Lark `d18` | Vừa | ✅ | ĐÃ CÓ (sửa lại 02/01/2027 — tôi ghi nhầm là "không áp dụng"): bình luận có `anchor` + `anchor_text` (trích đoạn) + `resolved_at`; trả lời bám đúng đoạn của bình luận gốc. Xem `tests/contract/core/comments-test.mjs:99`, khối đó còn tự canh điều kiện dò để không bị bỏ qua âm thầm. |
| **Thấp** | `admin` | **Xem trước tác động trước khi lưu phân quyền** (vai trò này sẽ mất/được thêm quyền gì, ảnh hưởng bao nhiêu người) | Lark `d17` | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `adminApi.roleImpact` — trước khi lưu, `RoleMatrix.vue:76` hiện "thêm N, bớt M quyền (X người được thêm, Y người mất)" rồi mới hỏi xác nhận. |
| **Thấp** | `admin` | Sổ **mời / tự đăng ký tài khoản khách** qua liên kết có hạn | Base Account | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện quản trị phải tạo tay từng tài khoản khách. |
| **Thấp** | `assets` | Hành động tùy chỉnh trên tài sản (tự định nghĩa thêm nghiệp vụ ngoài 6 loại) | Base Asset | Vừa | **Không làm** (28/12/2026 11:02) | Chưa cần: 6 nghiệp vụ hiện có đủ dùng. |
| **Thấp** | `assets` | Trường dữ liệu tùy biến cho tài sản | Base Asset | Vừa | **Xong** (28/12/2026 11:02) | Đã có sẵn trước đợt này; chỉ chấm lại. |
| **Thấp** | `attendance` | Ứng dụng di động chấm công riêng | Base Checkin | Vừa | ⛔ | **KHÔNG CẦN LÀM** — HCTH đã quyết (xem `DO-LAI-VUA-THAP.md` dòng 575). Chấm công đã làm được trên trình duyệt điện thoại. |
| **Thấp** | `attendance` | Làm việc theo giờ (ca theo giờ, lương theo giờ, công thức riêng) | Base Hourly | Vừa | ⛔ | **KHÔNG CẦN LÀM** (đo 02/01/2027): viên chức hưởng lương theo hệ số và ngạch bậc, không làm theo giờ. Đây là tính năng cho doanh nghiệp thuê nhân công theo ca. |
| **Thấp** | `attendance` | Tạo và đồng bộ ngày nghỉ lễ ngay trong phân hệ chấm công | Base Schedule / Timesheet | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Ngày lễ quản lý ở Quản trị hệ thống, dùng chung. |
| **Thấp** | `automation` | **Nhận webhook từ ngoài** làm nguồn kích hoạt (có mã xác thực, giới hạn tần suất) | Lark Automation | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 578. |
| **Thấp** | `automation` | Nhật ký theo **từng bước** có thời lượng riêng, chạy lại riêng từng bước | Lark Automation | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện đã có kết quả từng hành động và chạy lại các hành động lỗi của cả lần chạy — đủ dùng. |
| **Thấp** | `booking` | **Người theo dõi tài nguyên** (nhận thông báo mọi lượt đặt của tài nguyên đó) | Base Booking | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện mới có người đi cùng, lái xe và người quản lý nhận thông báo. |
| **Thấp** | `booking` | **Tạo công việc từ lượt đặt** (giao việc chuẩn bị xe, thiết bị) | Base Booking (Wework) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Chưa có cả ở máy chủ. |
| **Thấp** | `docs` | Mã QR trên bản in văn bản | Base Office (in theo mẫu + QR) | Vừa | **ĐÃ XONG** (vá 31/12) | ✅ Vá 31/12: `docs::docx::render_with_qr` chèn ảnh QR vào ô `{{ma_qr}}`; mẫu mặc định phiếu giải quyết + phiếu trình đã có ô đó, sổ đăng ký cố ý không có. — `print.rs` sinh .docx theo mẫu, không thấy phần QR. |
| **Thấp** | `docs` | Soạn thảo theo khối, nhúng thẻ công việc/đề xuất/bảng, nhắc @ | Lark Docs | Vừa | ⛔ | **KHÔNG LÀM — quyết 02/01/2027, có lý do kỹ thuật.** Phân hệ `docs` của ta là **Văn thư – lưu trữ** (công văn đến/đi/nội bộ, sổ đăng ký, hồ sơ lưu), không phải trình soạn thảo cộng tác; văn bản hành chính soạn bằng Word rồi đính kèm. Phần ĐÁNG giá của dòng này là **nhúng thẻ sống** (trong bài kho tri thức hiện tên + trạng thái hiện tại của công việc/đề xuất/phiếu) — đã cân nhắc và **không làm**: muốn đúng thì phải gọi chéo hàm kiểm quyền của 4 phân hệ để quyết có lộ tiêu đề hay không, sai một chỗ là **rò tiêu đề phiếu mật** cho người không được xem; lợi ích chỉ là đỡ một cú bấm. Bài kho tri thức đã chèn được liên kết thường — bấm vào thì chính phân hệ đó kiểm quyền, an toàn hơn hẳn. |
| **Thấp** | `docs` | Bình luận gắn vào từng đoạn + trạng thái đã giải quyết | Lark Docs | Vừa | ⛔ | **KHÔNG ÁP DỤNG** (đo 02/01/2027): như dòng trên — văn thư không phải trình soạn thảo cộng tác. Công văn ĐÃ CÓ bình luận (theo văn bản) qua `CommentsPanel`. |
| **Thấp** | `docs` | Ký số bằng chứng thư CA thật trên văn bản phát hành | Base Sign | Vừa | ⛔ | **VIỆC HỢP ĐỒNG, KHÔNG PHẢI VIỆC MÃ** (đo 02/01/2027): cần mua chứng thư số của tổ chức chứng thực (CA). Mã đã chừa sẵn chỗ: `providers` khai `ca` với `configured: false`. |
| **Thấp** | `drive` | **Tải lên cả thư mục** (giữ nguyên cấu trúc) và tải nhiều tệp về dạng nén | Lark Drive | Vừa | **ĐÃ XONG** (vá 31/12) | ✅ Vá 31/12: `POST /api/drive/folders/path` (tạo hoặc dùng lại từng cấp theo `webkitRelativePath`); tải về dạng nén vốn đã có (`/api/drive/zip`). — [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cần tuyến mới ở máy chủ. |
| **Thấp** | `drive` | Xem trước **Word / Excel** trong ứng dụng | Lark Drive | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `GET /api/drive/files/{id}/preview` — máy chủ tự dựng HTML từ .docx/.xlsx, không gửi tệp ra dịch vụ ngoài. |
| **Thấp** | `drive` | **Xuất danh sách tài liệu ra Excel** (kiểm kê theo không gian) | — (không có ở Base/Lark, nhu cầu nội bộ) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có hộp Thống kê dung lượng. |
| **Thấp** | `esign` | Ký số bằng chứng thư CA thật (nhà cung cấp dịch vụ chứng thực) | Base Sign | Vừa | ⛔ | **VIỆC HỢP ĐỒNG, KHÔNG PHẢI VIỆC MÃ** (đo 02/01/2027): như dòng 598 — cần chứng thư số của CA. |
| **Thấp** | `esign` | Đặt khung mã QR xác minh và khung "ngày ký" ở vị trí tùy chọn trên trang | Lark Sign | Vừa | **CÓ MỘT PHẦN** | ⚠️ Soát lại 31/12: đúng một nửa; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 590. |
| **Thấp** | `esign` | Lưu vị trí chữ ký ở trạng thái nháp rồi mới gửi trình | Lark Sign | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 591. |
| **Thấp** | `esign` | Lọc hộp chờ ký theo loại lượt (ký nháy / ký / xác nhận) | Lark Sign | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ có `my_role` trên từng dòng → có thể lọc phía giao diện. |
| **Thấp** | `goals` | Liên kết chéo giữa các mục tiêu (ngoài quan hệ cha–con) | Base Goal | Vừa | **CÓ MỘT PHẦN** | ⚠️ Soát lại 31/12: đúng một nửa; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 593. |
| **Thấp** | `goals` | Bộ chỉ số (metric), nhóm chỉ số và công thức tính | Base Goal | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `goals/metrics.rs` — bộ chỉ số, nhóm chỉ số, KR theo công thức (`recalc_formula_krs`). |
| **Thấp** | `goals` | Check-in tự động từ nguồn ngoài qua webhook | Base Goal | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `goals::checkin_kr_from_automation` — Tự động hóa chấm KR, và Tự động hóa nhận được webhook vào. |
| **Thấp** | `goals` | Mức tự tin riêng cho từng KR | Lark OKR | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `goals.rs:960` mức tự tin RIÊNG của từng KR (`on_track` / `at_risk` / `off_track`). |
| **Thấp** | `goals` | Bình luận / ghi nhận ngay dưới từng lần check-in | Lark OKR | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện bình luận ở cấp mục tiêu. |
| **Thấp** | `gpmb` | In/soạn văn bản từ hồ sơ (biên bản, giấy xác nhận, thông báo) | Không có ở Base/Lark | Vừa | **Xong** (28/12/2026 11:02) | Nút "Soạn từ mẫu Word": điền dữ liệu hồ sơ vào mẫu .docx người dùng tải lên. |
| **Thấp** | `hrm` | **Gợi ý mã nhân viên** khi tạo hồ sơ mới | Base HRM | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: `hrm/extra.rs:225 suggest_code` trả `{"code": …}` (`:247`), có phép kiểm đơn vị (`:388-390`). — Mã hiện nhập tay, dễ trùng. |
| **Thấp** | `hrm` | **Quản lý vi phạm nội quy lao động** (nhóm quy định, lập biên bản vi phạm) | Base HRM | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Phần kỷ luật đang nằm ở thẻ Khen thưởng–Kỷ luật và ở sổ vi phạm của phân hệ `kpi`. |
| **Thấp** | `hrm` | **Luồng riêng đổi email nhân sự** (xác nhận hai bước) | Base HRM | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện sửa thẳng qua hồ sơ. |
| **Thấp** | `ipm` | Sửa một đánh giá nhà thầu | Nghiệp vụ | Vừa | **Xong** (28/12/2026 11:02) | Nút "Sửa" trong chi tiết hợp đồng. |
| **Thấp** | `ipm` | Xuất báo cáo ra Word/PDF theo mẫu biểu cấp trên | Nghiệp vụ | Vừa | **Xong** (28/12/2026 11:02) | Xuất Word cho báo cáo giám sát đầu tư; PDF dùng chức năng in của trình duyệt. |
| **Thấp** | `meetings` | **Trạng thái cuộc họp “đang họp / đã kết thúc”** (hiện chỉ có `scheduled` và `cancelled`) | Lark Meetings | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Giao diện đang suy “đã diễn ra” từ `end_at < hiện tại`. Đủ dùng cho cơ quan nhỏ. |
| **Thấp** | `meetings` | **Phản hồi “Có thể tham dự” (`tentative`)** và “xin dự trực tuyến” | Lark Calendar | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có `pending / accept / decline`. |
| **Thấp** | `meetings` | **Họp trực tuyến / kết hợp**: đường dẫn phòng họp trực tuyến trên thẻ cuộc họp | Lark Meetings | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Cần cột `meeting_mode`, `online_link`. |
| **Thấp** | `meetings` | Lịch hợp nhất ngày / tuần / tháng (gộp cuộc họp của tôi + lịch phòng + ngày nghỉ) | Lark Calendar | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Giao diện ghép được từ `/week` + `/rooms/schedule` hiện có. |
| **Thấp** | `news` | Thả cảm xúc nhiều loại trên bài (ngoài "thích") | Lark (thiết kế `docs/lark/news.md`) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có thích. |
| **Thấp** | `news` | Sắp xếp bảng tin theo "nhiều tương tác" | Lark | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ chỉ xếp ghim → mới nhất. |
| **Thấp** | `news` | Đổi điểm thành quà / hai loại điểm | Base Inside | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `0905_news_rewards.sql` + `/api/news/rewards`; hai loại điểm (`earn` / `spend`) ở `news/extra.rs:70`; có phép kiểm ở `news-drive-chat/api-test.js:264`. |
| **Thấp** | `news` | Trang "Chào đón" thành viên mới | Base Inside | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện có 4 trang cố định; có khối "Thành viên mới" thay thế một phần. |
| **Thấp** | `news` | Duyệt tài liệu tri thức theo thư mục | Base Knowledge | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Kho tri thức hiện là danh sách phẳng theo chuyên mục. |
| **Thấp** | `onboarding` | Nối **Đào tạo**: xác nhận đã đọc quy chế / bài kiểm tra tính vào hoàn tất hội nhập | Lark (Learning) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện `read_ack` là bước xác nhận duy nhất, không gắn với khóa học hay chứng nhận. |
| **Thấp** | `onboarding` | Gắn móc **tìm kiếm chung, tóm tắt trang chủ, Cổng nhân viên** cho quy trình | Chuẩn Node | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Ghi trong `MODULE-ONBOARDING.md` là chưa port. |
| **Thấp** | `payroll` | Chính sách thuế riêng gán cho từng nhân sự | Base HRM / PIT | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `hrm.tax_policy` (0 biểu lũy tiến / 1 khoán theo tỷ lệ / 2 không khấu trừ) + `hrm.tax_rate` riêng từng người. |
| **Thấp** | `payroll` | Nguồn dữ liệu từ lịch ca / làm theo giờ | Base Schedule, Hourly | Vừa | ⛔ | **KHÔNG CẦN LÀM** (đo 02/01/2027): như dòng 589 — không có lịch ca / làm theo giờ. Bảng lương ĐÃ lấy dữ liệu từ bảng chấm công tháng (`payroll/src.rs:282`). |
| **Thấp** | `payroll` | Mẫu in bảng lương / phiếu lương bằng tệp Word, Excel tự thiết kế | Base Payroll | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện in bằng trang trình duyệt với bố cục cố định. |
| **Thấp** | `payroll` | Bước "Kiểm tra công thức" là một trạng thái riêng trong luồng | Lark (mockup payroll) | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện máy chủ chặn trình duyệt khi còn ô tính lỗi; luồng vẫn 4 trạng thái. |
| **Thấp** | `portal` | Ghi chú cá nhân, tài liệu cá nhân, lịch/nhắn tin/bảng điều khiển riêng của Xspace | Base Xspace | Vừa | **CÓ MỘT PHẦN** | ⚠️ Soát lại 31/12: đúng một nửa; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 619. |
| **Thấp** | `recruit` | Cột "Đề xuất trúng tuyển – chờ giám đốc phê duyệt" trong bảng theo vòng | Lark (mockup) | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: cả một tệp `recruit/approval.rs` (khóa `recruit.director_approval`); chỉ vai trò `director` duyệt, quyền `*` không duyệt thay. — Hiện kết quả do người quản lý xác định, lãnh đạo chỉ quyết định trường hợp đồng điểm |
| **Thấp** | `recruit` | Trình soạn mẫu thư tự động theo sự kiện (tự gửi khi đổi vòng, nhắc lịch…) | Base E-Hiring | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 621. |
| **Thấp** | `recruit` | Kho ứng viên tiềm năng dùng lại giữa các đợt | Base E-Hiring | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `/api/recruit/pool`, `/api/recruit/candidates/{cid}/pool`, `/api/recruit/campaigns/{id}/candidates/from-pool`. |
| **Thấp** | `requests` | Người nhận bản sao (đồng kính gửi) **theo mốc**: khi gửi / khi tới bước X / khi duyệt xong; ghi nhận đã xem | Lark Approval | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `requests/flow.rs:780 add_milestone_followers` chạy ở mốc `step:<tên>` và `approved`; `req_followers.seen_at` ghi nhận đã xem. |
| **Thấp** | `requests` | Trình dựng luồng dạng **cây rẽ nhánh** Nếu / Ngược lại, khối song song lồng nhau | Lark Approval | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `requests/flow.rs:800` — rẽ nhánh dạng cây, xét nhánh theo thứ tự, bước bị bỏ đánh dấu "không đi nhánh này"; đích luôn đứng sau nên không chạy vòng. |
| **Thấp** | `requests` | Hộp thư hợp nhất 4 góc nhìn kèm cờ "duyệt thay ai", trạng thái SLA trong một lời gọi | Lark Approval | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Giao diện tự ghép được từ các `scope` hiện có. |
| **Thấp** | `tables` | **Trường có điều kiện trên biểu mẫu công khai** (hiện trường B khi trường A có giá trị X) | Lark Base | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Biểu mẫu hiện là danh sách trường phẳng. |
| **Thấp** | `tables` | **Lịch theo tuần / theo khoảng (ngày bắt đầu – kết thúc)** và kéo thả đổi ngày trên Lịch | Lark Base | Vừa | **CÓ MỘT PHẦN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Hiện chỉ có lưới tháng theo một cột ngày, không kéo thả. |
| **Thấp** | `tasks` | Chấm điểm/đánh giá công việc tách riêng trước khi hoàn thành (thang điểm) | Base Wework | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `tasks/score.rs` — `/api/tasks/{id}/score`, chấm điểm tách riêng trước khi hoàn thành. |
| **Thấp** | `tasks` | Đồng bộ lịch Google | Base Wework | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 629. |
| **Thấp** | `tasks` | Nhập nhanh một dòng (gõ tên việc + Enter) ngay trên danh sách | Lark Tasks | Vừa | **Việc GIAO DIỆN** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Máy chủ đủ (POST /api/tasks với mặc định). |
| **Thấp** | `timeoff` | Nhóm đề xuất nghỉ với trường tùy chỉnh riêng, nhân bản nhóm | Base Timeoff | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `/api/timeoff/types/{tid}/fields` — mỗi loại nghỉ có trường tùy chỉnh riêng. |
| **Thấp** | `timeoff` | Chạy phép thâm niên theo nhiều phương pháp | Base Timeoff | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `timeoff/bal.rs:219` — cách tính phép thâm niên chọn được, tham số `seniority_step_years`. |
| **Thấp** | `timeoff` | Lịch vắng mặt phòng nối với lịch họp bận/rảnh | Lark | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Chưa có liên thông với phân hệ họp. |
| **Thấp** | `training` | Nhập Excel hàng loạt câu hỏi vào ngân hàng | Chuẩn Base Test | Vừa | **ĐÃ CÓ** (đo 31/12) | ✅ Ghi chú cũ SAI: `POST /api/training/quizzes/{qzid}/import` (`training/extra.rs:10`). — Hiện nhập từng câu. Bộ câu hỏi pháp luật đấu thầu, NĐ 30/2020 thường có sẵn dạng bảng. |
| **Thấp** | `training` | Nhận xét/đánh giá khóa học của học viên sau khi hoàn thành | Base Test (khảo sát) / Lark | Vừa | **ĐÃ CÓ** | ✅ Soát lại 31/12: việc đã làm xong từ trước; chi tiết ở `DO-LAI-VUA-THAP.md` dòng 635. |
| **Thấp** | `workflow` | **Luồng rẽ nhánh dạng cây** (Nếu / Ngược lại, khối song song, nhiều bước chạy cùng lúc) | Lark (trình dựng luồng) | Vừa | ✅ | ĐÃ CÓ (đo 02/01/2027): `config.jumps` + `workflow/engine.rs:888 auto_jump` (Nếu → nhảy bước, xét theo thứ tự = Nếu/Ngược lại) và bước song song `mode=parallel|any` với nhiều lượt `wf_visits`. |
| **Thấp** | `workflow` | **In mã QR tra cứu phiếu** trên bản in | Base Workflow (in QR) | Vừa | **ĐÃ CÓ** (đo 31/12) | [đo 31/12 — chứng cứ ở `DO-LAI-VUA-THAP.md`](DO-LAI-VUA-THAP.md) — Khớp với dự án QR hồ sơ của Ban; chưa có cả ở máy chủ lẫn giao diện. |
| **Thấp** | `delegation` | Thẻ xác nhận / thu hồi gọn trên điện thoại | Lark (đặc tả D1) | Nhỏ (UI) | Đã có API (chỉ UI) | Thuần giao diện. |
| **Thấp** | `gpmb` | Lọc danh sách theo bước hoàn thành gần nhất | Máy chủ đã có (`step=`), giao diện chưa dùng | Nhỏ (UI) | **Xong** (28/12/2026 11:02) | Đã có sẵn trên giao diện trước đợt này; chỉ chấm lại. |
| **Thấp** | `ipm` | Biểu đồ đường thời gian (kiểu Gantt) cho mốc tiến độ và thời hạn hợp đồng | Lark (vỏ §2.5 chỉ nêu thẻ, chưa có thiết kế) | Nhỏ (UI) | **Xong** (28/12/2026 11:02) | Biểu đồ mốc tiến độ trong chi tiết dự án. |
| **Thấp** | `kpi` | Thanh so sánh nhanh "kỳ này so với kỳ trước" (+3,5 điểm) và so với bình quân phòng, ngay trên phiếu | Lark "Period Comparison Strip" | Nhỏ (UI) | Đã có API (chỉ UI) | Dữ liệu đã có qua `/api/kpi/compare`; thuần giao diện. |
| **Thấp** | `training` | **Huy hiệu/chứng nhận hiển thị trên hồ sơ cá nhân** (Certificate Badge) | Lark (mục trải nghiệm Training) | Nhỏ (UI) | Đã có API (chỉ UI) | Thuần giao diện: lấy từ `GET /api/training/my` rồi gắn vào trang hồ sơ. |
| **Thấp** | `attendance` | Chấm công bằng Wifi, nhận diện khuôn mặt, sinh trắc học | Base Checkin | — | Ngoài phạm vi | Cần ứng dụng di động + phần cứng; ngoài phạm vi. |
| **Thấp** | `chat` | Gọi thoại / gọi video trong nhóm | Base Message, Lark | — | Ngoài phạm vi | Ngoài phạm vi hiện tại. |
| **Thấp** | `dashboard` | Nhúng nguồn ngoài (Power BI, bảng tính) vào bảng | Base Xspace | — | Ngoài phạm vi | Không phù hợp bối cảnh nội bộ, cũng kéo theo rủi ro lộ dữ liệu ra ngoài. |
| **Thấp** | `gpmb` | Trao đổi nội bộ trong hồ sơ | Base có bình luận ở hầu hết ứng dụng | — | **Không làm** (28/12/2026 11:02) | Cố ý tắt để tên, số giấy tờ không trôi vào bình luận và thông báo. |
| **Thấp** | `hrm` | **Thành tựu – cống hiến** (đề cử, trao thưởng) | Base HRM | — | Ngoài phạm vi | Ngoài phạm vi; thi đua khen thưởng đang làm trên giấy. |
| **Thấp** | `hrm` | **Ứng dụng di động** xem hồ sơ, giấy tờ | Base (app) | — | Ngoài phạm vi | Ngoài phạm vi; nên lo bố cục điện thoại của `/ui` trước. |
| **Thấp** | `kpi` | Bộ dựng chỉ số và biểu mẫu đánh giá tổng quát (survey, đồ thị, mô hình hiệu suất, nhóm chỉ số tự định nghĩa) | Base Review | — | Ngoài phạm vi | Ngoài phạm vi: CloneBase dùng bộ tiêu chí cố định theo quy chế. Ghi lại để khỏi hiểu nhầm là thiếu sót. |
| **Thấp** | `payroll` | Xuất tờ khai quyết toán thuế / tệp XML nộp cơ quan thuế | Base Payroll + PIT | — | Ngoài phạm vi | Hệ thống chỉ có bảng hỗ trợ và bảng kê Excel; tờ khai chính thức lập trên phần mềm của cơ quan thuế. Tài liệu đối chiếu xếp ngoài phạm vi. |
| **Thấp** | `recruit` | Trang tuyển dụng công khai, nhận hồ sơ trực tuyến, đăng tin lên trang việc làm | Base E-Hiring | — | Ngoài phạm vi | Cơ quan nhận Phiếu đăng ký dự tuyển trực tiếp; bỏ qua có chủ đích |
| **Thấp** | `recruit` | Đọc tự động hồ sơ, chấm hồ sơ bằng AI | Base E-Hiring | — | Ngoài phạm vi | Không phù hợp tuyển dụng viên chức; rủi ro dữ liệu cá nhân |
| **Thấp** | `recruit` | Nhắn tin ứng viên qua kênh nhắn tin ngoài, giới thiệu nội bộ, danh sách hạn chế | Base E-Hiring | — | Ngoài phạm vi | Bỏ qua có chủ đích |
| **Thấp** | `timeoff` | Đồng bộ lịch nghỉ sang Google Calendar | Base Timeoff | — | Ngoài phạm vi | Ngoài phạm vi (không đưa dữ liệu ra dịch vụ ngoài). |

## Ghi chú xử lý ở nhánh `fe/base-lark`

- **Đã làm ngay (chỉ thiếu UI, API đã có):** Trung tâm **Xử lý / duyệt nhanh ngay trong trang Thông báo** (`NotificationsView.vue` + `NotificationQuickAction.vue`) hỗ trợ 5 loại thông báo có tuyến chi tiết & thao tác thật trên máy chủ: Đề xuất (`requests`), Đơn nghỉ/công tác (`timeoff`), Đặt xe/phòng/thiết bị (`booking`), Xác nhận tham dự họp (`meetings`), Chuyển bước/trả về phiếu quy trình (`workflow`). Mọi nút hành động **chỉ hiện theo cờ quyền (`perm` / `can`) từ API chi tiết máy chủ**, luôn hiển thị tóm tắt 3–5 trường chính và **bắt buộc qua bước xác nhận** trước khi thực hiện thao tác không đảo ngược.
- **Đã chuyển vào `THIEU-API.md`:** Các mục mức **Cao** cần mở rộng máy chủ (chưa có tuyến hoặc chưa trả đủ cờ/dữ liệu), xem mục cuối của `docs/giao-dien/THIEU-API.md`.
- **Lưu ý đối chiếu mã:** Hai tệp `docs/lark/workflow.md` và `docs/lark/booking.md` có đường dẫn API không khớp mã thật — mọi lời gọi trong mã đều lấy trực tiếp từ `src/api/*.js` và `crates/`.
