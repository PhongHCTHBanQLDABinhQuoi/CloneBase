# Trả lời dứt điểm: CloneBase còn bao nhiêu phần trăm nữa?

> Lập ngày **30/12/2026** *(cập nhật số liệu Đợt dài 7)*. Tổng hợp từ các phép đo trực tiếp ngày 30/12 —
> [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) (**176 endpoint thực / 182 mục thô** trên 27 phân hệ Base),
> [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) (**980 endpoint ở 19 nhóm Lark**),
> [DEM-MAN-CAU-HINH.md](DEM-MAN-CAU-HINH.md) (đếm màn cấu hình quản trị), và
> [NHAT-KY-SOAT-SO-LIEU.md](NHAT-KY-SOAT-SO-LIEU.md) (rà toàn bộ tệp được phép ngoài vùng cấm; hiện có **34 bộ kiểm, 0 lỗi, 4.709 phép** và **25/71** chỗ đóng cứng tên cơ quan còn lại sau khi gỡ 22 + 24).  
> **Phạm vi:** chỉ chạm `platform-rust/docs/`. Không đụng tới dân cư, giải phóng mặt bằng, nhân sự,
> chấm công, tiền lương, bảo hiểm, tuyển dụng (cả mã lẫn tài liệu). Không đăng nhập Base hay Lark.

---

## 0. Tóm tắt một trang cho HCTH

**Không có một con số phần trăm duy nhất nào đúng cho câu hỏi *"còn bao nhiêu % so với Base và Lark"*.**
Lý do là câu hỏi đó trộn **bốn thước đo hoàn toàn khác nhau** — mỗi thước đo cho một đáp án khác, và
một phần quan trọng **chưa đo được** một cách đáng tin:

| Thước đo (đo cái gì?) | So với **nội bộ CloneBase** | So với **Base.vn** | So với **Lark** | Nguồn bằng chứng |
|---|---|---|---|---|
| **1. Bề mặt API công khai** *(và khả năng dựng khuôn qua API)* | ~99% tuyến cấp phân hệ đã native Rust (`~1.430 / ~1.445`, mốc 25/12) | **Không quy ra % được:** Base chỉ hở **176 endpoint thực** *(182 mục thô)* trên 16/27 phân hệ có Postman (**11/27 = 0**; **0/176** tạo khuôn) | **Không quy ra % được:** 19 nhóm đã đo có **980 endpoint** *(riêng `bitable`+`base` mở 24/52 = 46,2% tạo/sửa/xóa khuôn!)* | [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):13 · [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) · [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) |
| **2. Tính năng trên giao diện** | **`/ui` mới ↔ `/app` cũ:** **2.297 / 2.297 (100%)** theo bảng tự sinh `CON-THIEU.md` (28/12) *(từ ~84% ngày 25/12)* | **Chưa đo được tổng thể** (không quét/không chấm trực tiếp toàn bộ UI Base; chỉ có sổ bài viết `help.base.vn` và từng tệp `DOI-CHIEU-*`) | **Chưa đo được** (chưa có tài khoản Lark để đo giao diện quản trị — xem `DOI-CHIEU-LARK.md` §9) | [CON-THIEU.md](CON-THIEU.md):7,48 · [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):18,50 |
| **3. Chiều sâu nghiệp vụ & danh sách khoảng cách đã chọn lọc** | *(nhiều mục tưởng thiếu hóa ra đã có ở tầng lõi — xem `RA-LAI-DANH-SACH-TA-THIEU.md`)* | **Trên 178 mục khoảng cách Base/Lark đã gom (29/12):** **100 Xong (56%)** · **28 Một phần (16%)** · **28 Còn phải làm thật (16%)** *(lưu ý `tasks` bấm huy hiệu đã Xong — xem §4 dòng 7)* · **16 Bỏ qua có chủ đích (9%)** · **6 Chờ HCTH quyết (3%)** — **chưa** phải % toàn sản phẩm | *(gộp chung trong cùng 178 mục của `BASE-LARK-CON-THIEU.md`; chưa tách riêng % cho Lark)* | [BASE-LARK-CON-THIEU.md](BASE-LARK-CON-THIEU.md):16–25 · [RA-LAI-DANH-SACH-TA-THIEU.md](RA-LAI-DANH-SACH-TA-THIEU.md) |
| **4. Màn hình cấu hình quản trị** *(người quản trị tự làm được bao nhiêu)* | **15 thẻ `/admin`** (`admin.md`:19) + trình dựng ở `tables`/`requests`/`workflow`; **đa số phân hệ còn lại chưa có trang cấu hình khuôn riêng** *(đã có 14 mockup)* | **Chưa đo được tổng số màn** *(tài liệu công khai lộ: Workflow 8 nhóm tùy chọn/~18 công tắc, Asset ≥ 5 mục, Goal ≥ 4 mục, Booking ≥ 3, Meeting ≥ 3, Wework ≥ 4)* | **Chưa đo được tổng số màn** *(Admin Console công khai: ≥ 18 mục con trên 4 trụ + Approval Admin Console riêng)* | [DEM-MAN-CAU-HINH.md](DEM-MAN-CAU-HINH.md) |

> **Đọc bảng này thế nào cho đúng:**
> - **Đã hoàn thiện giao diện nội bộ `/ui` so với bản cũ `/app`:** theo `CON-THIEU.md` (28/12) là **2.297/2.297**. Con số này **không** trả lời câu hỏi so với Base hay Lark.
> - **Trong danh sách 178 khoảng cách đã chọn lọc so với Base/Lark (29/12):** bỏ 16 mục cố ý không làm, còn **162 mục phạm vi**, trong đó **100 xong hẳn (~62%)**, **28 một phần (~17%)**, **28 còn phải làm (~17%)**, **6 chờ HCTH quyết (~4%)** *(tính trên mẫu 178 mục chọn lọc, vẫn chưa tính phần ngoài phạm vi như mail server, video call, AI nội bộ, hay phần `doc/giao-dien` của các phân hệ khác chưa đồng bộ lại)*.
> - **Phần trăm tổng thể so với toàn bộ sản phẩm Base hoặc Lark:** **chưa đo được** — ghi thẳng thay vì bịa một con số cho dễ nghe.

---

## 1. Thước đo 1 — Bề mặt API công khai (Base 176 thực · Lark 980)

Con số này **chỉ đo độ mở của API công khai**, KHÔNG đo độ dày sản phẩm.

### 1.1 Base (27 phân hệ đo trực tiếp từ Postman JSON, 30/12)

Nguồn: [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) — 13 tệp JSON Postman công khai tải trực tiếp
(12 bộ trong phạm vi 27 phân hệ), không đăng nhập hệ thống thật.

| Đợt | Phân hệ Base | Endpoint công khai | Tạo/sửa khuôn | Ghi chú |
|---|---|---:|---:|---|
| 1 | Table (`tables`) | 3 | 0 | Không liệt kê bảng/cột |
| 1 | Workflow (`workflow`) | **14** | 0 | Sửa từ con số 12 cũ |
| 1 | Request (`requests`) | **10** | 0 | Sửa từ con số 9 cũ |
| 1 | Wework (`tasks`) | 33 | 0 *(3 tạo vật chứa)* | Ghi 17 *(2 gỡ TV)* / Đọc 15 / Xóa 1 (`dept/remove`) |
| 1 | Goal (`goals`) | 23 | 0 *(tạo kỳ/mục tiêu/KR)* | Ghi 12 / Đọc 11 / Xóa 0 |
| 1 | Meeting (`meetings`) · Booking (`booking`) | 3 · 4 | 0 | 100% chỉ đọc |
| 1 | Asset (`assets`) · Inside (`news`) | 17 · 8 | 0 | Asset: 14 đọc + 3 webhook; Inside: 2 ghi + 6 đọc |
| 1 | Drive (`drive`) · Knowledge (`news_kb_*`) | **0 · 0** | 0 | Không có Postman công khai |
| 2 | Expense · Finance · BankFeeds | 21 · 8 · 3 | 0 | Tài chính/chi phí (ngoài 29 phân hệ hiện tại) |
| 2 | Square · Sign (`esign`) · Office (`docs`) | 4 · **1** · 2 | 0 | Sign **có API** (sửa doc cũ) |
| 2 | Service (`requests`+`workflow`) | **22 thực** *(28 thô)* | 0 | Sửa từ con số 11 cũ; 4 mục Finance gọi `finance.base.com.vn` |
| 2 | 9 phân hệ không có Postman (`Message`, `Reward`, `Referral`, `Test`, `Review`, `Process`, `Case`, `Run`, `Xspace`) | **0** | 0 | Không có API công khai |
| | **Tổng (27 phân hệ)** | **176 thực** *(182 thô)* | **0 / 176 (0%)** | **11/27 không hở API** |

### 1.2 Lark (19 nhóm đo từ `larksuite/node-sdk`, 30/12)

Nguồn: [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) và [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §0–§1.

| Đợt | Nhóm Lark | Endpoint | Tạo/sửa khuôn qua API? | Đối ứng CloneBase (ngoài vùng cấm) |
|---|---|---:|---|---|
| 1 | `hire` | **182** (`v1`: 179, `v2`: 3) | **Ngoại lệ eco:** `eco_*_custom_fields`; 11 schema nội bộ 100% GET | *(không phân tích chi tiết)* |
| 1 | `vc` · `mail` | 113 *(34 AI)* · 107 | `vc`: `PATCH /reserve_configs/:id/form`; `mail`: mẫu/luật lọc | `meetings`/`booking` (chưa video/AI) · ngoài phạm vi |
| 1 | `task` · `drive` · `sheets` · `docx` · `wiki` | 80 · 64 · 27 · 19 · 16 | `task`: **8 endpoint `custom_fields`**; 4 nhóm kia không tạo lược đồ lõi | `tasks`, `drive`, `tables`, `drive_docs`, `news` (`news_kb_*`) |
| 2 | **`bitable` + `base`** | **49 + 3 = 52** | **24/52 = 46,2% tạo/sửa/xóa khuôn** *(24 `ui_type`, `Formula`, `DuplexLink`, `condition_groups`)* | **`tables`** *(đối thủ thật — xem [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md))* |
| 3 | `approval` · `okr` · `im` · `calendar` | 46 · 37 · 74 · 44 | `approval` tạo mẫu (không nhánh API); 3 nhóm kia dựng sẵn | `requests`+`workflow`, `goals`, `chat`, `meetings`+`booking` |
| 3 | `helpdesk` · `search` · `application` | 50 · 15 · 32 | **CRUD `ticket_customized_fields`** · **CRUD `v2/schemas`** · **allow/deny `check_white_black_list`** | Ngoài phạm vi · `core_search` · **A2** |
| 3 | `lingo` · `minutes` | 14 · 8 | Dựng sẵn | Ngoài phạm vi |
| | **Tổng 19 nhóm** | **980** | **6 chỗ mở CRUD khuôn/lược đồ (`bitable`+`base` không phải phần rẻ)** | |

### 1.3 Vì sao thước đo 1 KHÔNG đổi thành "% hoàn thành sản phẩm"

- Base hở ít endpoint không có nghĩa Base ít tính năng (`Drive`/`Knowledge` = 0 collection nhưng sản
  phẩm vẫn có đầy đủ trong tài liệu hướng dẫn; `Table` chỉ 3 endpoint).
- Lark hở **980 endpoint** ở 19 nhóm nhưng **34 endpoint của `vc` là AI nội bộ (`my_ai_*`)**, `mail`
  107 endpoint là cả một máy chủ thư điện tử mà cơ quan nhà nước không tự xây.
- Do đó, trên thước đo 1, đáp án đúng là: **không dùng tỷ lệ endpoint để chấm độ phủ sản phẩm** —
  thứ có ý nghĩa từ thước đo 1 là **so trục mở khuôn (`bitable`+`base` 24/52 vs Base 0/176)**.

---

## 2. Thước đo 2 — Tính năng trên giao diện

Phải tách đôi — trong kho đang có hai nghĩa bị lẫn vào nhau:

1. **Giao diện `/ui` mới ↔ giao diện `/app` cũ của chính CloneBase:**
   - Mốc 24/12 ([TIEN-DO.md](TIEN-DO.md)): mới xong Đợt 0 + 4 phân hệ đầu.
   - Mốc 25/12 ([DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):18,50): **≈ 84%** trên
     **2.297 chức năng** (1.687 Có · 480 Một phần · 130 Thiếu).
   - Mốc 28/12 ([CON-THIEU.md](CON-THIEU.md):7,48): **2.297 / 2.297 (100%, 0 việc còn thiếu)**.
   - **Cảnh báo:** `CON-THIEU.md` đo **từ 29 bảng tự chấm** (`docs/giao-dien/<phân hệ>.md`) đối chiếu
     bản mới với bản cũ. Nó **chưa** kiểm lại toàn bộ bằng trình duyệt thật sau khi sinh bảng, và
     **hoàn toàn không** so với Base hay Lark.
2. **Giao diện CloneBase ↔ giao diện sản phẩm Base / Lark:**
   - **Chưa đo được bằng tỷ lệ % đáng tin.**
   - Với **Base**: chưa có phép chấm đối xứng 1-1 trên đủ 45 phân hệ (và không quét tenant thật để
     tránh chạm dữ liệu riêng).
   - Với **Lark**: chưa có tài khoản Lark để xem giao diện *Approval Admin*, *Base editor*, *Admin Console*
     ([DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §9).

---

## 2B. Thước đo 4 — Màn hình cấu hình quản trị (mới đo ở Đợt 3)

Chi tiết: [DEM-MAN-CAU-HINH.md](DEM-MAN-CAU-HINH.md).

- **Không quy ra %** vì không đăng nhập hậu đài quản trị Base hoặc Lark (chỉ ghi ngưỡng tối thiểu `≥ N`
  xác minh từ tài liệu công khai `help.base.vn` và `larksuite.com/hc`, chỗ không đếm được ghi thẳng
  *"chưa đo được"*).
- **Hai nghịch lý cần nhớ:**
  1. **Base API đóng (0/176) nhưng hậu đài mở** (Workflow 8 nhóm tùy chọn/~18 công tắc, Asset ≥ 5 danh
     mục/trạng thái, Goal ≥ 4 lớp metric, Booking/Meeting ≥ 3 mục mỗi phân hệ).
  2. **CloneBase mạnh `/admin` (15 thẻ, 118/118 `/ui`) nhưng mỏng cấu hình khuôn từng phân hệ** —
     đa số phân hệ ngoài `tables`/`requests`/`workflow` chưa có trang cấu hình cấp cơ quan riêng (đã
     dựng xong 14 mockup `mockups/cau-hinh-khuon-*.html` ở Đợt 1–3 để sẵn sàng triển khai).

---

## 3. Thước đo 3 — Chiều sâu từng tính năng & các khoảng cách đã kiểm chứng

Đo từ các tài liệu `DOI-CHIEU-*.md` của **những phân hệ được phép xem** (không đụng vùng cấm: dân cư, GPMB, nhân sự, chấm công, tiền lương, bảo hiểm, tuyển dụng)
và bảng đếm tổng [BASE-LARK-CON-THIEU.md](BASE-LARK-CON-THIEU.md):16–25:

- **Trên 178 mục khoảng cách đã gom toàn kho (29/12):**
  - Xong: **100** (56% trên 178; **61,7%** nếu loại 16 mục bỏ qua có chủ đích).
  - Một phần: **28** (16%).
  - Còn phải làm thật: **28** (16%) — *riêng mục này có 1 mâu thuẫn nội tại với bảng gói bên dưới,
    xem §4 dòng 7.*
  - Bỏ qua có chủ đích: **16** (9%).
  - Chờ HCTH quyết: **6** (3%).
- **Chiều sâu các phân hệ ngoài nhóm cấm** *(chỉ dẫn chứng từ tài liệu đã kiểm chứng, không suy diễn %)*:

| Phân hệ | Bằng chứng tài liệu | Mức sâu so với Base/Lark (rút gọn, **không bịa %**) |
|---|---|---|
| `tables` | [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §4 · [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md) · [test-row-col.js](../../../tests/contract/tables-quyen/test-row-col.js) | 14 loại cột (gồm `lookup`/`rollup`), 12 hàm công thức có bí danh Việt, 4 view, biểu mẫu công khai, lịch sử sửa. **Backend quyền dòng/cột đã xong & qua test chống rò rỉ** (`row-rules` phẳng, `options.acl`). Còn thiếu so với Lark Bitable: UI cấu hình quyền dòng/cột, liên kết 2 chiều (`DuplexLink`), view Gantt, nhóm trường, `condition_groups[]` lồng nhau, dashboard gắn trong bảng |
| `requests` | [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md) §2 · [DOI-CHIEU-API-REQUEST.md](DOI-CHIEU-API-REQUEST.md) | 15 loại trường, 8 loại người duyệt, rẽ nhánh qua API (hơn API Lark), ký số tại bước, SLA, xin ý kiến. Thiếu thật: đề xuất `direct` không cần loại, quyền `readable` ẩn trường theo nút duyệt, leo cấp N tầng |
| `workflow` | [DOI-CHIEU-API-WORKFLOW.md](DOI-CHIEU-API-WORKFLOW.md) · [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md) | Động cơ điều kiện, trường tùy chỉnh, tự chuyển bước (`auto_jump`), hành động từ `automation` đã vá. Thiếu thật: lý do thất bại dạng danh mục, hạn tới giờ:phút khi chuyển bước, bài đăng cha 2 tầng |
| `tasks` | [DOI-CHIEU-WEWORK.md](DOI-CHIEU-WEWORK.md) §4 · [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §2.4 | 23 bảng, 13 kiểu trường (có điều kiện hiện), phụ thuộc 4 quan hệ `FS/SS/FF/SF` + chặn vòng + `block`/`warn`, gia hạn có duyệt, chấm điểm. Thiếu thật: trường dạng bảng/công thức, lag theo giờ & kéo sớm lại, trạng thái *Thất bại* có danh mục lý do, lặp theo ngày/ngày cuối tháng |
| `goals` | [DOI-CHIEU-GOAL.md](DOI-CHIEU-GOAL.md) §4 | Đã có KR tự tính theo công việc, nhắc định kỳ, check-in hộ, chỉ tiêu giảm, khóa cây. Thiếu thật: thư viện `metric`, tách OKR/KPI (`metatype`), thực thể Team, trường tùy chỉnh theo chu kỳ, liên kết chéo song song với `parent_id` |
| `drive` | [DOI-CHIEU-DRIVE-ONBOARD.md](DOI-CHIEU-DRIVE-ONBOARD.md) Phần I · [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) §2.5 | Khớp đủ 6 bài Base Drive, thêm 3 không gian, tài liệu nội bộ có phiên bản, nối trình ký. So với Lark Drive còn thiếu: chia sẻ đa chiều (`security_entity`), tải lên theo mảnh, lối tắt, chuyển chủ sở hữu |
| `meetings` & `booking` | [DOI-CHIEU-BOOKING-MEETING.md](DOI-CHIEU-BOOKING-MEETING.md) §5 | Mạnh hơn về thể thức hành chính (số giấy mời/biên bản/kết luận, khối ký, điểm danh, tránh trùng phòng hợp nhất, km/xăng). Thiếu thật: `purpose` là thực thể riêng (`booking`), nhóm họp mở (`meetings`), 3 kiểu duyệt & ACL theo tài nguyên (`booking`) |
| `assets` | [DOI-CHIEU-ASSET.md](DOI-CHIEU-ASSET.md) §3.1 | Mạnh về biên bản biến động/kiểm kê tài sản công, chốt hao mòn năm. Thiếu thật: trạng thái/hành động tự tạo, trường tùy chỉnh theo loại, linh kiện/tồn kho theo số lượng, danh mục nhà cung cấp, tags, đề xuất tài sản |
| `news` | [DOI-CHIEU-INSIDE.md](DOI-CHIEU-INSIDE.md) §2 · [DOI-CHIEU-TEST-KNOWLEDGE-CASE.md](DOI-CHIEU-TEST-KNOWLEDGE-CASE.md) §2 | Khớp sát Base Inside, thêm kho tri thức `news_kb_*` + `news_kb_acks` bắt xác nhận đã đọc + **cổng duyệt bài tri thức (`cb2f627`)**. Thiếu thật: cờ đóng/mở kênh, quyền đăng tách khỏi quyền thành viên |

*(Các phân hệ vùng cấm — dân cư, GPMB, nhân sự, chấm công, tiền lương, bảo hiểm, tuyển dụng — không chấm và không mở tài liệu ở đây.)*

---

## 4. Các tệp đối chiếu cũ đang MÂU THUẪN hoặc LẠC HẬU

Đây là lý do HCTH cứ nhận được các con số không khớp nhau:

| # | Tệp cũ | Điều tệp đó ghi | Thực tế / mâu thuẫn đã chứng minh |
|---|---|---|---|
| 1 | `15 tệp chấm 24/12` *(nêu trong đề bài)* | Ví dụ `requests` ghi **21%** | Chấm trên **giao diện cũ**; bản mới đã đạt mức cao hơn nhiều (`DANH-SACH-TONG-HOAN-THANH.md` 25/12 ghi trung bình ~84%; `CON-THIEU.md` 28/12 ghi 2.297/2.297 `/ui` ↔ `/app`). |
| 2 | [DOI-CHIEU-TINH-NANG-BASE.md](../song-song/DOI-CHIEU-TINH-NANG-BASE.md) *(15/12)* | **"~81%"** *(ghi tiêu đề "vs Base.vn", thực chất Rust vs Node)* | Đã quá lỗi thời (`news` ghi 25%, `workflow` 35%, `admin` 45%), trong khi tới 25/12 tuyến cấp phân hệ đã native ~99% (`DANH-SACH-TONG-HOAN-THANH.md`:13). |
| 3 | [CON-THIEU.md](CON-THIEU.md) *(28/12)* | **"0 việc thiếu / 2.297 = 100%"** | Dễ bị đọc nhầm là *"xong 100% so với Base/Lark"*. Thực chất chỉ là **bảng đối chiếu `/ui` mới ↔ `/app` cũ**, vẫn còn nguyên các khoảng cách ở `BASE-LARK-CON-THIEU.md` và `DOI-CHIEU-*.md`. |
| 4 | [DOI-CHIEU-API-WORKFLOW.md](DOI-CHIEU-API-WORKFLOW.md):7,30 | **"12 endpoint"** & *"thiếu bình luận ở mọi phân hệ"* | Postman JSON có **14 endpoint**; bình luận đã có ở `core_comments.rs` phủ 31 thực thể. **Đã sửa tại chỗ 30/12.** |
| 5 | [DOI-CHIEU-API-REQUEST.md](DOI-CHIEU-API-REQUEST.md):5,35 | **"9 endpoint"** & *"thiếu bình luận ở mọi phân hệ"* | Postman JSON có **10 endpoint**; `request` đã có trong `core_comments.rs`. **Đã sửa tại chỗ 30/12.** |
| 6 | [DOI-CHIEU-ASSET.md](DOI-CHIEU-ASSET.md):115 | Ghi 2 endpoint (`transactions.by.code`, `vendors`) không mở được thân | Đã đọc đủ cả **17/17** endpoint và tham số từ JSON `26402107/2s9YsGiYxE`. **Đã sửa tại chỗ 30/12.** |
| 7 | [BASE-LARK-CON-THIEU.md](BASE-LARK-CON-THIEU.md):47 vs :94 | Dòng 47 liệt kê `tasks` bấm huy hiệu đổi trạng thái trong 28 mục chưa làm | Ngay dòng 94 cùng tệp đã ghi **Xong** (L22/L43/L398 chưa đồng bộ lại; ghi nhận ở `NHAT-KY-SOAT-SO-LIEU.md` #8). |
| 8 | [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md):34,77,81,93 | Ghi `wiki (16)` = *"Không có đối ứng"*; `lingo`, `minutes`, `search` chưa đếm | Đã có `news_kb_*` + `news_library`; `lingo`=**14**, `minutes`=**8**, `search`=**15**. **Đã sửa tại chỗ 30/12 (`cb67b35`).** |
| 9 | [DOI-CHIEU-LARK.md](DOI-CHIEU-LARK.md):87,485 & [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md):24 | Ghi `hire` **179** endpoint & *"9 nhóm vẫn CHƯA đo"* | Nhánh `main` có **`hire` = 182** (`v1`: 179 + `v2`: 3); cả 9 nhóm đã đo đủ (tổng **19 nhóm = 980**). **Đã sửa tại chỗ 30/12 (`cb67b35`).** |
| 10 | [DOI-CHIEU-CHAT-KYSO.md](DOI-CHIEU-CHAT-KYSO.md):15 | Ghi *"Base KHÔNG công bố API công khai cho Message lẫn Sign"* | **Base Sign CÓ API công khai** (`10632027/TzsWsUrj`, 1 endpoint `POST /extapiv2/document/get`). **Đã sửa tại chỗ 30/12.** |
| 11 | [DOI-CHIEU-SERVICE-PROCESS.md](DOI-CHIEU-SERVICE-PROCESS.md):34–42,266 | Ghi Base Service *"11 endpoint"* / *"phân hệ đầu tiên ghi được"* / *"9 ghi"* | Collection `24787730/2sB2cYcfdo` có **22 endpoint thực (13 ghi + 8 đọc + 1 xóa)**; 8 phân hệ khác cũng có ghi/webhook. **Đã sửa tại chỗ 30/12 (`cb67b35`).** |
| 12 | [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md) §1.2 (bản sửa 30/12) | Ghi *"3 chỗ Lark chịu mở API đều là phần rẻ"* | Đo bổ sung `bitable`+`base` (**24/52 = 46,2%** dựng khuôn, có cả `formula_expression`, `DuplexLink`, `condition_groups`), `helpdesk` (`ticket_customized_fields`), `search` (`v2/schemas`) cho thấy **`bitable` KHÔNG phải phần rẻ**. **Đã sửa tại chỗ 30/12 (`b629bf1`, `cb67b35`).** |

---

## 5. Kết luận quan trọng nhất — vì sao câu hỏi *"còn bao nhiêu %"* đang đo nhầm thứ

Hai phép đo trực tiếp ngày 30/12 cho thấy một sự thật giống hệt nhau ở cả hai ông lớn:

- **Base.vn:** mở **0 / 176** endpoint công khai (trên 27 phân hệ) cho việc dựng khuôn (không API tạo trường, công thức,
  biểu mẫu, bước quy trình, hay hành động tùy chỉnh).
- **Lark:** mở **6 chỗ** dựng khuôn qua API — **đặc biệt `bitable`+`base` (24/52 = 46,2%, KHÔNG phải phần rẻ: tạo bảng, 24 loại trường có cả `Formula` & `DuplexLink`, view, biểu mẫu, quyền dòng/cột)**, cùng `task/v2/custom_fields`, `vc/v1/reserve_configs/:id/form`, `hire/v1/eco_*_custom_fields`, `helpdesk/v1/ticket_customized_fields`, `search/v2/schemas` (và `approval/v4/approvals`). Riêng lược đồ lõi chạm nhân sự, tổ chức, đánh giá, low-code (`corehr`, `performance`, `apaas`, 11 schema nội bộ `hire`) vẫn **đóng kín 100%**.

Hệ quả trực tiếp: **nếu con số *"còn thiếu bao nhiêu %"* chỉ đếm xem CloneBase đã giống bao nhiêu
mục của Base/Lark mà không tính đến việc cả hai sản phẩm kia đều KHÔNG bán cái khuôn đa cơ quan có
admin tổng phân cấp (Y1–Y4 trong [QUYET-DINH-DA-DON-VI.md](QUYET-DINH-DA-DON-VI.md)), thì con số đó
đang đo nhầm đích đến.**

Cách trả lời đúng và trung thực cho HCTH từ hôm nay:

1. **Giao diện `/ui` ↔ `/app` cũ:** **2.297 / 2.297** theo `CON-THIEU.md` (cần kiểm duyệt trình duyệt
   thật trước khi chốt vận hành).
2. **Danh sách 178 khoảng cách Base/Lark đã chọn lọc:** còn **28 mục** phải làm *(đính chính còn ít
   nhất 1 mục trùng đã xong ở `tasks`)* + **28 mục một phần** + **6 mục chờ HCTH quyết** — phần lớn là
   **Trụ T3 (bù độ sâu)**, xếp sau cùng.
3. **Thứ quyết định "bán được cho cơ quan thứ hai" không nằm trong các con số % trên**, mà nằm ở:
   - **T1 (Chân bàn đa cơ quan — A2→A6):** quyền dùng ứng dụng `org.apps_use_allow`/`block`, vai trò
     phân cấp, mặt phẳng điều khiển, tên miền cô lập không fallback, tạo cơ quan mới — xem lộ trình
     12 bước từ trắng tới chạy được tại [DUONG-DI-CO-QUAN-MOI.md](DUONG-DI-CO-QUAN-MOI.md).
   - **T2 (Nhân khuôn):** nhân rộng `default_config()` + `deep_merge` từ 2/29 phân hệ lên các phân hệ
     cần tùy biến theo cơ quan (đặc biệt những chỗ Base lộ thực thể mở như `purpose`, `group`,
     `statuses`/`custom.actions`, và `direct`) — kèm bản giao việc `tables` bắt kịp `bitable` tại
     [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md) và bản đồ 29 phân hệ tại
     [BAN-DO-SAN-PHAM.md](BAN-DO-SAN-PHAM.md).
4. **Độ tin cậy số liệu (sau kiểm toán toàn thư mục 30/12):** xem
   [NHAT-KY-SOAT-SO-LIEU.md](NHAT-KY-SOAT-SO-LIEU.md) — **22/22 tệp phân hệ được phép (`1.715` dòng
   đánh số) khớp 100%**; các chỗ lạc hậu giữa các tệp `DOI-CHIEU-*` và `BANG-DOI-CHIEU-CUOI.md` đã
   được đính chính tại chỗ.
