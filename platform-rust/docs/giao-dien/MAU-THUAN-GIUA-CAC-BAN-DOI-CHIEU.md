# Mâu thuẫn giữa các bản đối chiếu trong `platform-rust/docs/giao-dien/`

> Lập ngày **31/12/2026** (Đợt dài 9 — Việc 1).  
> **Phạm vi kiểm:** `platform-rust/docs/giao-dien/` có **96 tệp `.md` ở thư mục gốc** *(và **144 tệp**
> nếu tính cả `giao-viec-base-lark/` và `giao-viec-con-thieu/` — đã quét **129 tệp được phép**,
> **bỏ qua 15 tệp vùng cấm**: `hrm`, `payroll`, `attendance`, `timeoff`, `recruit`, `citizen`,
> `gpmb`, `DOI-CHIEU-API-HRM.md`, `DOI-CHIEU-CHAM-CONG.md`, `DOI-CHIEU-PAYROLL.md` và 5 tệp giao việc
> tương ứng)*.  
>
> **Quy tắc cứng:** **hai tệp nói ngược nhau thì GHI CẢ HAI**, nêu rõ ngày và người cần quyết.
> **Tuyệt đối không lấy trung bình, không chọn số đẹp hơn, không tự hòa giải.**

---

## ✅ Đóng #5 và #6 — 31/12/2026 (HCTH giao quyền quyết: *"bạn cứ quyết tất cả"*)

### #5 — Kiến trúc đa cơ quan: **CHỐT Cách A**, cập nhật các tài liệu còn ghi Cách C

**Mã đã làm Cách A rồi** — `bin/dinh-tuyen.rs:1`: *"mỗi cơ quan MỘT TIẾN TRÌNH `platform-web`"*.
Tiến trình định tuyến **không mở CSDL của cơ quan nào**; nó chỉ đọc danh bạ (`CONTROL_DB`), sinh
tiến trình riêng cho từng cơ quan với **môi trường riêng** (CSDL, tệp, sao lưu, Node), rồi chuyển
theo header `Host`. **Tên miền lạ ⇒ từ chối, KHÔNG có cơ quan mặc định.** Bộ `dinh-tuyen`
(**51 phép**) kiểm điều này và đang đạt.

**Vì sao chốt A chứ không khắc phục C:** lý do bác bỏ Cách C
(`A5-BA-CACH-DINH-TUYEN.md:35,54`) là **rò trạng thái toàn tiến trình** — biến môi trường, thư
mục, rate-limit dùng chung. Đó đúng là loại lỗi **lặng lẽ vượt ranh giới cơ quan**, tức ngược hẳn
yêu cầu gốc của HCTH: *"admin cơ quan đó có mọi quyền ở dữ liệu cơ quan họ nhưng không thấy cơ
quan khác"*. Cách A đặt ranh giới ở **ranh giới tiến trình của hệ điều hành** — thứ không phụ
thuộc vào việc lập trình viên có nhớ lọc theo `org_id` hay không. Và nó **fail-closed**, khớp
quy tắc kiểm quyền hai lớp.

**Phải sửa:** `QUYET-DINH-DA-DON-VI.md:29`, `SOAT-MOT-CO-QUAN.md:38`, `BANG-DOI-CHIEU-CUOI.md:205,284`,
`song-song/HANG-DOI.md:36` — đều còn ghi *"HCTH đã chốt Cách C"* (mốc 29/12, **đã lạc hậu**).

### #6 — Lý do thất bại `workflow`: **cả ba tài liệu đều đúng một phần**

Đọc `workflow/engine.rs:1234–1242`, hành vi thật có **bốn nhánh** — không khớp hẳn tài liệu nào:

| Tình huống | Hành vi |
|---|---|
| Lý do rỗng | Từ chối: *"Cần chọn lý do thất bại"* |
| Mẫu **có** `fail_reasons` | Phải nằm trong danh sách, **hoặc** là `"Khác"` |
| Chọn `"Khác"` | **Bắt buộc** ghi rõ nội dung, nếu không thì từ chối |
| Mẫu **không** cấu hình `fail_reasons` | Nhận chuỗi tự do |

- `DOI-CHIEU-BASE-API.md:129` *"nhận chuỗi tự do"* — đúng **chỉ khi** mẫu không cấu hình danh sách.
- `workflow.md:94` — **gần đúng nhất**.
- `VA-LECH-AUTOMATION-WORKFLOW.md:43` *"TỪ CHỐI lý do ngoài danh sách"* — đúng nhưng **thiếu** lối
  thoát `"Khác"` và trường hợp danh sách rỗng.

**Không cần đổi mã.** Thiết kế hiện tại tốt hơn cả ba cách mà bảng này đặt ra: chặt ở nơi đã cấu
hình, vẫn có lối thoát `"Khác"`, mà lối thoát đó **bắt buộc giải thích** nên không sinh ra lý do
rỗng nghĩa. Chỉ cần **sửa tài liệu cho khớp bốn nhánh trên**.

---

## ✅ Đóng ba mâu thuẫn — 31/12/2026, đo trên `main` `1a0ba4a`

### #12 — Tổng số phép kiểm: **34 bộ · 0 lỗi · 4827 + 231 = 5058 phép**

Con số `4.709` ở `BAN-DO-SAN-PHAM.md:79` v.v. là mốc `2208b03`, **đã cũ**. Đã chạy lại **trọn
34 bộ** nhiều lượt đêm 31/12.

Hai điều các tài liệu cũ **không thể biết**, nên đừng so thẳng với `4.709`:
1. Mọi con số trước đây **bỏ sót 231 phép** của các bước `local` — cổng kiểm không chạy chúng
   khi có `--base`. Nay cổng tự chạy một lượt riêng (`PHEP-THU-KHONG-BAO-GIO-CHAY.md`).
2. **Đừng cộng hai con số thành 5058 rồi tưởng đó là một lượt chạy.** Lượt cục bộ **chạy lại cả
   bộ**, nên cộng thô ra 6420 là **đếm trùng**. `4827` là lượt cổng, `231` là phần **chênh**.

### #11 — Đường ghi cấu hình: **đã ở Rust** (đóng từ `a233494`, xác nhận lại 31/12)

`PUT /api/admin/settings` và `PUT /api/admin/mail` **không còn** rơi xuống Node. Đã đọc lại route
ngày 31/12. Riêng `mail/test`, `logo`, `backups/{name}/restore` **vẫn ở Node**. Các tệp
`DUONG-DI-CO-QUAN-MOI.md`, `KE-HOACH-CHUYEN-DUONG-GHI.md`, `GIOI-THIEU-SAN-PHAM.md:73–74` nói
*"vẫn ở Node"* là **lệch thời điểm 30/12**, cần sửa.

### #10 — Kiểm kê đóng cứng tên cơ quan: bốn con số kia **trộn phạm vi**

Đo lại 31/12 (loại tệp phép thử và khối `#[cfg(test)]`):

| Phạm vi | Dòng | Trạng thái |
|---|---:|---|
| **Rust** (`platform-rust/crates`) | **19** | **16 mục `GIU`** phủ hết, mỗi mục ghi lý do, có
 phép thử `khong_dong_cung_phong_hcth_giua_cau()` canh **cả hai chiều** (chỗ chưa đăng ký *và*
 mục thừa). Đây là **việc đã xong và tự ràng buộc**, không phải việc còn tồn. |
| **Node** (`server/`) | **138** | Các đợt gỡ đóng cứng **chưa bao giờ đụng tới Node**. |
| Tổng | 157 | |

**Vì sao `86` / `71` / `59` / `~88` đều không sai mà cũng không đúng:** chúng đếm **phạm vi khác
nhau ở thời điểm khác nhau** — có bản chỉ đếm Rust, có bản gộp cả Node, có bản cộng số đã gỡ qua
từng đợt. Chênh `12` giữa `71` và `59` mà bảng này từng nêu **không phải chỗ bị bỏ sót**, mà là
hệ quả của việc so hai cách đếm khác nhau.

**138 dòng bên Node KHÔNG phải 138 lỗi.** Đó là mã **đang được thay thế** (strangler-fig): với
phân hệ đã có trong `PORTED_MODULES`, bản Node không phục vụ lưu lượng nữa. Chỉ những phân hệ
**chưa port** mới thực sự còn hiện chữ cứng cho người dùng. Lập đợt gỡ cho **Node** là sai thứ
tự — port xong thì chúng tự hết.

---

## Bảng tổng hợp **13 mâu thuẫn / lệch số thật**

| # | Câu hỏi | Tệp A nói | Tệp B nói *(hoặc Bên C)* | Ngày mỗi tệp | Cần ai quyết |
|---:|---|---|---|---|---|
| **1** | **Giao diện `/ui` đã phủ bao nhiêu so với bản cũ `/app`?** | `GIAO-VIEC-HOAN-THIEN-UI.md:3–5`: *"27 bảng… `CON-THIEU.md` (**249 việc**: 200 thiếu hẳn, 49 một phần)… phủ khoảng **80%**"* | `DANH-SACH-TONG-HOAN-THANH.md:3,18,50`: *"28/29 bảng… **610 việc** (130 thiếu, 480 một phần)… **≈ 84%** trên 2.297 chức năng"*. Và `CON-THIEU.md:7,48`: ***"0 việc thiếu / 2.297 = 100%"*** | A: **25/12** · B1: **25/12** · B2: **28/12** | **PM / HCTH** — xác nhận bản `CON-THIEU.md` 28/12 (cần kiểm lại trên trình duyệt thật) thay thế hẳn hai bản 25/12; đồng thời không đọc `100%` này là so với Base/Lark |
| **2** | **`assets` đạt bao nhiêu % so với Base Asset?** | `assets.md:150`: *"máy chủ Rust đã đạt **≈ 92%** so với Base — chỉ còn nhập Excel và ghi cấu hình đi qua Node"* *(cùng tệp dòng `:140,143` lại ghi nhập/xuất Excel đã **Xong**)* | `CON-BAO-NHIEU-NUA.md:22,29,98` & `BANG-DOI-CHIEU-CUOI.md`: ***"chưa đo được % tổng thể so với Base"*** (không có công thức kiểm chứng cho `92%`) | A: **≤ 28/12** · B: **30/12** | **Lane Thiết kế / HCTH** — quyết gỡ câu `≈ 92%` hay gắn nhãn **ƯỚC** (cũ, không rõ công thức) |
| **3** | **Trong 178 khoảng cách Base/Lark, còn bao nhiêu mục phải làm thật?** | `BASE-LARK-CON-THIEU.md:22,43`: ***"28 mục còn phải làm thật"*** *(mục `:398` vẫn ghi `tasks` đổi trạng thái là `"Đã có API (chỉ UI)"`)* | Chính `BASE-LARK-CON-THIEU.md:47,94` ghi mục `tasks` đổi trạng thái trên dòng **đã Xong** *(chưa trừ lại khỏi con số `28`)* | Cùng tệp **28–30/12** | **PM / Lane Thiết kế** — chốt lại bảng đếm `BASE-LARK-CON-THIEU.md` sau khi kiểm trực tiếp mã nguồn |
| **4** | **`assets` — linh kiện tồn kho & hành động tùy chỉnh: "Không làm" hay "Còn thiếu"?** | `BASE-LARK-CON-THIEU.md:401,410` và `assets.md:144–145`: xếp cả hai là ***"Không làm"*** (*ngoài phạm vi đã chốt / 6 nghiệp vụ hiện có đủ dùng*) | `GIOI-THIEU-SAN-PHAM.md:90` và `SO-GIAO-DIEN-5-PHAN-HE.md:37`: liệt kê cả hai là ***"chỗ còn thiếu / đóng cứng so với Base"*** | A: **28/12** · B: **30/12** | **HCTH** — chốt có giữ ngoài phạm vi cho cơ quan nhà nước hay đưa vào lộ trình bán cho cơ quan khác |
| **5** | **Kiến trúc đa cơ quan: Cách C hay Cách A?** | `QUYET-DINH-DA-DON-VI.md:29`, `SOAT-MOT-CO-QUAN.md:38`, `BANG-DOI-CHIEU-CUOI.md:205,284`, `song-song/HANG-DOI.md:36`: ***"HCTH đã chốt Cách C"*** (chung tiến trình, mỗi cơ quan một CSDL) | `A5-BA-CACH-DINH-TUYEN.md:35,54` *(merge `4d3d53a`)*: bác bỏ Cách C (rò biến môi trường/thư mục/rate-limit toàn tiến trình) và **dựng `dinh-tuyen` theo Cách A** (mỗi cơ quan một tiến trình) | A: **29/12** · B: **30/12** | **HCTH** — xác nhận cập nhật chính thức từ Cách C sang Cách A trên các tài liệu kế hoạch, hoặc yêu cầu khắc phục Cách C |
| **6** | **`workflow` — lý do thất bại: chuỗi tự do, danh sách + "Khác", hay từ chối cứng?** | `DOI-CHIEU-BASE-API.md:129`: *"CloneBase nhận **chuỗi tự do**"* | `workflow.md:94`: *"chọn trong **`template.fail_reasons[]`** (hoặc nhập tự do), thêm 'Khác'"*. Và `VA-LECH-AUTOMATION-WORKFLOW.md:43`: ***"`engine::fail` của Rust TỪ CHỐI lý do không có trong `fail_reasons` của mẫu"*** | A: **30/12** · B1: **≤ 28/12** · B2: **29–30/12** | **Lane Backend** — xác nhận hành vi thật hiện tại của `engine::fail` và schema (có cho nhập tự do khi chọn "Khác" không) |
| **7** | **Base `Workflow` & `Request` có bao nhiêu endpoint công khai?** | `DOI-CHIEU-API-TABLE.md:53–54`: **`Workflow = 12`**, **`Request = 9`** | `DOI-CHIEU-API-WORKFLOW.md:7`, `DOI-CHIEU-API-REQUEST.md:5`, `DOI-CHIEU-BASE-API.md:24–25`: **`Workflow = 14`**, **`Request = 10`** *(đo trực tiếp Postman JSON)* | A: **≤ 29/12** · B: **30/12** | **Lane Thiết kế** — chỉ cần ghi chú đính chính tại `DOI-CHIEU-API-TABLE.md:53–54` *(để tránh đọc nhầm số cũ)* |
| **8** | **Base `Service` có bao nhiêu endpoint ghi?** | `DOI-CHIEU-SERVICE-PROCESS.md:373`: ***"Chín endpoint ghi của Service"*** *(tàn dư từ phép đếm 11 cũ)* | Chính `DOI-CHIEU-SERVICE-PROCESS.md:266` và `DOI-CHIEU-BASE-API.md:315`: ***"13 endpoint ghi + 1 xóa hàng loạt"*** (22 thực / 28 thô) | Cùng tệp **29–30/12** | **Lane Thiết kế** — sửa tàn dư chữ `"Chín"` ở dòng `:373` |
| **9** | **Lark đã đo bao nhiêu nhóm / tổng bao nhiêu endpoint?** | `DOI-CHIEU-LARK.md:27–28`: ***"30/59 nhóm đã tải = 1.454 endpoint"*** *(tổng thật lớn hơn 1.454)* | `DOI-CHIEU-LARK-CON-LAI.md` & `BANG-DOI-CHIEU-CUOI.md:28`: ***"19 nhóm = 980 endpoint"*** *(dễ gây hiểu nhầm là giảm từ 1.454 xuống 980)* | A: **29/12** · B: **30/12** | **Lane Thiết kế / HCTH** — luôn ghi kèm **phạm vi nhóm** (30 nhóm đợt 29/12 khác tập 19 nhóm đo lại ngày 30/12) |
| **10** | **Kiểm kê đóng cứng tên cơ quan: `86` vs `71` vs `22+24+13=59` vs `~76 Phòng HCTH`** | `song-song/KIEM-KE-DONG-CUNG-TEN.md:3,5`: **71 chỗ** *(đính chính từ `86`)*; các đợt bàn giao Đợt 7–9 ghi *"đợt 1 gỡ 22, đợt 2 gỡ 24, đợt 3 gỡ 13 phân hệ cuối"* (**tổng = `59`**, hụt `12` so với `71`!) | Commit `origin/main` **`0163262`** (31/12 02:38) ghi giữ có chủ đích `gpmb/config.rs` & câu chữ thẩm quyền theo luật, **và đo ra `88` dòng mã thật còn chứa `"Phòng HCTH"`** (`11` thông báo lỗi, vài dòng luật đổi tên, **`~76`** thông báo gửi người dùng chưa gỡ) | A: **30/12** · B: **31/12** | **Lane dọn đóng cứng / Backend** — đối chiếu chính xác `12` chỗ chênh (`71 − 59`) xem có phải phần giữ lại có chủ đích không, và lập đợt 4 gỡ `~76` thông báo `"Phòng HCTH"` |
| **11** | **Đường ghi `PUT /api/admin/settings` & `PUT /api/admin/mail` ở Node hay Rust?** | `DUONG-DI-CO-QUAN-MOI.md:86–95`, `KE-HOACH-CHUYEN-DUONG-GHI.md`, `GIOI-THIEU-SAN-PHAM.md:73–74`: ***"vẫn ở Node (`proxy_handler`)"*** | Commit `origin/main` **`a233494`** (31/12 02:56): ***"`PUT /api/admin/settings` và `PUT /api/admin/mail` không còn rơi xuống Node"*** *(riêng `mail/test`, `logo`, `backups/{name}/restore` vẫn chưa sang Rust trong đợt 1)* | A: **30/12** · B: **31/12** | **Lệch thời điểm (30/12 → 31/12)** — cập nhật ở Việc 3 Đợt này *(không cần HCTH quyết)* |
| **12** | **Tổng số phép kiểm trên `main` hiện nay là bao nhiêu?** | `BAN-DO-SAN-PHAM.md:79`, `NHAT-KY-THAY-DOI.md:31`, `CON-BAO-NHIEU-NUA.md:7`: **`34 bộ kiểm, 0 lỗi, 4.709 phép`** *(mốc commit `2208b03`)* | Sau `2208b03` (30/12 23:33), `origin/main` đã gộp thêm **3 lần**: `b1248f8` (A7), `0163262` (đợt 3), `a233494` (đường ghi đợt 1, Rust `web` tăng `455 → 466`, +11 phép) — **chưa chạy lại trọn 34 bộ** | A: **30/12 23:33** · B: **31/12 02:56** | **Lane Kiểm thử / Tích hợp** — phải **đo lại trọn 34 bộ** trên `main`, không được chép cứng `4.709` là số hiện tại |
| **13** | **Tài liệu thiết kế cũ `docs/lark/workflow.md` và `docs/lark/booking.md` có khớp mã thật?** | `docs/lark/README.md:15,17` liệt kê hai tệp đặc tả như tài liệu hiện hành | `BASE-LARK-CON-THIEU.md:497`: ghi thẳng ***"có đường dẫn API không khớp mã thật"*** | A: **đợt Lark cũ** · B: **28/12** | **Lane Lark** — rà và cập nhật hoặc gắn cảnh báo *"đã lạc hậu"* ở đầu hai tệp đó |

---

## Hai chỗ **đã có đính chính rõ** *(ghi nhận để không hiểu nhầm là mâu thuẫn đang mở)*

- **Base `Sign` có API công khai hay không:** `DOI-CHIEU-CHAT-KYSO.md:20–22` (bản cũ ghi `0`) đã gạch
  bỏ ngay trong cùng tệp và đính chính ở dòng `:16–17` (`1 endpoint`), khớp `DOI-CHIEU-BASE-API.md:44`.
- **Lark API có phải toàn là "phần rẻ" không:** `BANG-DOI-CHIEU-CUOI.md:69,80` đã tự sửa sau khi đo
  sâu `bitable`+`base` (`24/52 = 46,2%` endpoint tạo/sửa/xóa khuôn — không phải phần rẻ).

## Điều **KHÔNG** tìm thấy mâu thuẫn *(nói thẳng)*

- Giữa `DOI-CHIEU-BASE-API.md` (30/12), `00-CHI-MUC-DOI-CHIEU.md` (30/12) và `BAN-DO-SAN-PHAM.md`
  (30/12): **khớp nhau** về `Base = 176 endpoint thực / 182 mục thô / 0 tạo khuôn` và `bitable+base = 52 (24/52 dựng khuôn)`.
- Số **`4.848` câu SQL / `246` chỗ `settings` / `38` khóa duy nhất** trong `SOAT-MOT-CO-QUAN.md` và
  `QUYET-DINH-DA-DON-VI.md`: **khớp nhau** (cùng lấy từ một lần đo ngày 29/12).
