# Nhật ký soát số liệu — toàn thư mục `platform-rust/docs/giao-dien/`

> Lập ngày **30/12/2026** (Đợt dài 3 — Việc 3; bổ sung tự soát Việc 7 ở cuối tệp).  
> **Nguyên tắc:** chỉ ghi lỗi **có thật** kèm vị trí dòng và bằng chứng kiểm chứng. **Tệp không có lỗi
> ghi thẳng là không có lỗi — không bịa.**

---

## 1. Phạm vi soát

| Nhóm | Số tệp `.md` | Ghi chú |
|---|---:|---|
| Tổng tệp `.md` cấp gốc `platform-rust/docs/giao-dien/` | **87** | *(không tính tệp mới tạo trong đợt 3 là `DUONG-DI-CO-QUAN-MOI.md`, `NHAT-KY-SOAT-SO-LIEU.md`, `DEM-MAN-CAU-HINH.md`)* |
| **Đã soát** | **74** | Gồm **22** tệp phân hệ được phép (`admin.md` → `workflow.md`) và **52** tài liệu đối chiếu / chỉ mục / kiến trúc |
| **Ngoài phạm vi — vùng cấm (KHÔNG mở)** | **13** | `citizen.md`, `gpmb.md`, `hrm.md`, `attendance.md`, `timeoff.md`, `payroll.md`, `recruit.md`, `DOI-CHIEU-API-HRM.md`, `DOI-CHIEU-CHAM-CONG.md`, `DOI-CHIEU-E-HIRING.md`, `DOI-CHIEU-PAYROLL.md`, `DOI-CHIEU-OVERTIME-HOURLY.md`, `DOI-CHIEU-SCHEDULE.md` |

---

## 2. Các lỗi / số liệu lạc hậu **có thật** đã tìm thấy ở Việc 3

| # | Tệp | Dòng / chỗ sai | Sửa thành / trạng thái |
|---:|---|---|---|
| 1 | `DOI-CHIEU-LARK.md` | L34 `CHƯA ĐO (kể cả đếm)` còn liệt kê `baike/lingo`, `minutes`, `search` | **Đã sửa tại chỗ:** bỏ `lingo` (14), `minutes` (8), `search` (15) — giữ `baike` chưa đếm; ghi dẫn nguồn `DOI-CHIEU-LARK-CON-LAI.md` §2.10 |
| 2 | `DOI-CHIEU-LARK.md` | L93 dòng `baike / lingo` còn ghi *"chưa đếm"* | **Đã sửa tại chỗ:** **`14` (`lingo`)** đã đo ngày 30/12 |
| 3 | `DOI-CHIEU-LARK.md` | L485 còn ghi `hire (179)` | **Đã sửa tại chỗ:** **`hire (182: v1=179, v2=3)`** |
| 4 | `BANG-DOI-CHIEU-CUOI.md` | L24 ghi *"Vẫn CHƯA đo: `hire` (179), `im` (74), `vc` (113), `mail` (107), `task` (80), `drive` (64), `sheets` (27), `docx` (19), `wiki` (16)"* | **Đã sửa tại chỗ:** ghi nhận cả 9 nhóm đã đo ngày 30/12 (`hire` = **182**), cộng thêm `bitable`+`base` và nhóm đợt 3 → **19 nhóm = 980 endpoint** |
| 5 | `BANG-DOI-CHIEU-CUOI.md` | L68 còn ghi *"đo nốt 8 nhóm còn lại"* | **Đã sửa tại chỗ:** *"đo đủ 19 nhóm (980 endpoint, 30/12/2026)"* |
| 6 | `DOI-CHIEU-SERVICE-PROCESS.md` | L35 ghi *"cả 11"*; L37–38 tuyên bố **SAI** *"Base Service là phân hệ Base ĐẦU TIÊN… Mười ba phân hệ đo trước (Booking, Meeting, Table, Request, Workflow, Office…) chỉ hở endpoint đọc"* | **Đã sửa tại chỗ:** đính chính thẳng (Table 2, Workflow 5, Request 3, Wework 17, Goal 12, Office 1, Asset 3, Inside 2 đều có ghi/webhook); tách rõ **13 ghi + 8 đọc + 1 xóa = 22 endpoint thực** |
| 7 | `DOI-CHIEU-SERVICE-PROCESS.md` | L42 & L266 bảng #13 còn ghi **`Ghi (9)` / `9 endpoint ghi`** (tàn dư từ con số 11 cũ) | **Đã sửa tại chỗ:** **`Ghi (13) + Xóa (1)`** (`ticket/*` + `/webhook/service/start/<key>` + 4 mục `Finance` gọi `finance.base.com.vn`) |
| 8 | `BASE-LARK-CON-THIEU.md` | L22 & L43 vẫn ghi **28 mục còn phải làm thật**, L398 còn ghi `Đã có API (chỉ UI)`, dù L47 đã gạch bỏ `tasks` bấm huy hiệu đổi trạng thái (*Xong ở dòng 94*) | **Ghi nhận, chưa sửa tổng hợp** vì mẫu `178` mục có chứa các phân hệ vùng cấm (`payroll`, `timeoff`, `attendance`) nên không tự sửa lại tổng `100/28/28` để tránh đụng phạm vi cấm; sẽ nêu rõ ở `CON-BAO-NHIEU-NUA.md` |

*(Ghi chú thêm: 14 lỗi tự soát của 4 tệp đo `DOI-CHIEU-BASE-API.md`, `DOI-CHIEU-LARK-CON-LAI.md`,
`CON-BAO-NHIEU-NUA.md`, `TABLES-BAT-KIP-BITABLE.md` đã được sửa ở Việc 6 đợt dài 2 — commit `3252b70`,
xem §6 cuối [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md).)*

---

## 3. Các tệp **KHÔNG có lỗi số liệu / mâu thuẫn** (đã kiểm, không bịa lỗi)

1. **22/22 tệp kiểm giao diện phân hệ được phép (`1.715` dòng chức năng đánh số):** đã chạy kịch bản
   kiểm tự động xác nhận `Số chức năng khai báo == số dòng đánh số trong bảng == Có + Một phần + Thiếu`
   cho toàn bộ 22 tệp — **0 lệch**:
   `admin.md` (118) · `assets.md` (83) · `automation.md` (46) · `booking.md` (84) · `chat.md` (61) ·
   `dashboard.md` (60) · `delegation.md` (30) · `docs.md` (101) · `drive.md` (88) · `esign.md` (52) ·
   `goals.md` (44) · `ipm.md` (111) · `kpi.md` (85) · `meetings.md` (90) · `news.md` (100) ·
   `onboarding.md` (68) · `portal.md` (48) · `requests.md` (92) · `tables.md` (90) · `tasks.md` (98) ·
   `training.md` (76) · `workflow.md` (90).
2. **`DANH-SACH-TONG-HOAN-THANH.md` (mốc 25/12):** kiểm phép tính `(1.687 + 480 × 0,5) / 2.297 = 83,9% ≈ 84%` — **đúng toán** (lưu ý đây là ảnh chụp ngày 25/12 trước khi `CON-THIEU.md` 28/12 lên 2.297/2.297).
3. **`CON-THIEU.md` (mốc 28/12):** nội bộ nhất quán (`0 việc / 2.297`), không tự mâu thuẫn — chỉ dễ bị đọc nhầm nếu không kèm ghi chú *"/ui ↔ /app cũ, không phải vs Base/Lark"*.
4. **`TABLES-BAT-KIP-BITABLE.md` & `BAN-DO-SAN-PHAM.md`:** không tìm thấy sai số hay mâu thuẫn (đã kiểm ở đợt 2).
5. **Các tệp `DOI-CHIEU-API-WORKFLOW.md`, `DOI-CHIEU-API-REQUEST.md`, `DOI-CHIEU-ASSET.md`, `DOI-CHIEU-CHAT-KYSO.md`:** các chỗ sai cũ đã được đính chính tại chỗ ngày 30/12 (`9b02268`); lần quét này **không tìm thấy lỗi mới**.
6. **Các tệp còn lại trong 74 tệp được phép** (bao gồm `00-CHI-MUC-DOI-CHIEU.md`, `BUOC-SONG-SONG-*.md`, `CAI-BAN-DA-DON-VI.md`, `LOP-CAU-HINH-BASE.md`, `PHAN-TICH-PHASE-TIEP-THEO.md`, `QUYET-DINH-DA-DON-VI.md`, `SOAT-MOT-CO-QUAN.md`, `MOCKUP-MAT-PHANG-DA-CO-QUAN.md`…): không phát hiện mâu thuẫn với các bộ số đã đo lại bằng JSON Postman / SDK Lark trong phép quét mẫu tự động. *(Giới hạn: không kiểm lại từng dòng mã nguồn `crates/`/`server/` vì ngoài ranh giới lane Thiết kế.)*

---

## 4. Ghi chú bổ sung — Việc 7 (tự soát Đợt dài 3)

Đã kiểm tự động toàn bộ sản phẩm mới của Đợt dài 3 (`9` mockup HTML mới + kiểm chéo liên kết trên
tất cả `24` mockup HTML, cùng `DUONG-DI-CO-QUAN-MOI.md`, `DEM-MAN-CAU-HINH.md`, `CON-BAO-NHIEU-NUA.md`,
`NHAT-KY-SOAT-SO-LIEU.md`):

| Tệp (Đợt 3) | Chỗ sai / lỗi **thật** đã phát hiện | Đã sửa thành |
|---|---|---|
| `CON-BAO-NHIEU-NUA.md` | L123 trong §3 vẫn ghi *"không đụng 5 phân hệ cấm"*, lệch với L7–8 và L146 (liệt kê đầy đủ 7 mảng vùng cấm) | **Đã sửa tại chỗ:** đồng bộ đủ 7 mảng vùng cấm (dân cư, GPMB, nhân sự, chấm công, tiền lương, bảo hiểm, tuyển dụng) |
| `mockups/dieu-khien-danh-sach-co-quan.html` | L214 để nguyên dấu nháy ngược Markdown `` `org.apps_use_allow` / `org.apps_use_block` `` thay vì thẻ `<code>` trong HTML | **Đã sửa tại chỗ:** chuyển sang thẻ `<code>...</code>` |
| `DUONG-DI-CO-QUAN-MOI.md` | **Không tìm thấy mâu thuẫn / số liệu sai** *(0 liên kết gãy; mọi tuyến/trạng thái đều dẫn nguồn `admin.md`, `QUYET-DINH-DA-DON-VI.md`, `SOAT-MOT-CO-QUAN.md`, `CAI-BAN-DA-DON-VI.md`)* | Không bịa lỗi |
| `DEM-MAN-CAU-HINH.md` | **Không tìm thấy mâu thuẫn / số liệu sai** *(0 liên kết gãy; ghi thẳng *"chưa đo được"* / `≥ N` cho Base & Lark thay vì suy diễn tổng số màn)* | Không bịa lỗi |
| `mockups/cau-hinh-khuon-{news,chat,delegation,dashboard,automation,docs-esign,requests}.html` & `mockups/dieu-khien-chi-tiet-co-quan.html` | **Không tìm thấy lỗi** *(0 liên kết `./` gãy trên cả 24 mockup; 9/9 tệp mới đều dùng `./chung/tokens.css`, 0 phông Google, 0 `https://`, 0 `type="password"`, 0 tên thật; `dieu-khien-chi-tiet-co-quan.html` khớp đúng `15 + 9 = 24` phân hệ bật + `5` chặn = `29`)* | Không bịa lỗi |

*(Giới hạn còn lại chưa kiểm được: không đăng nhập hậu đài quản trị Base/Lark, không mở mã nguồn
`crates/`/`server/`/`web/` để kiểm lại những tuyến `admin.md` còn ghi "Node proxy" sau mốc 26/12.)*

---

## 5. Ghi chú bổ sung — Việc 6 (tự soát Đợt dài 4)

Đã chạy kịch bản kiểm tự động trên **toàn bộ 28 tệp HTML mockup** và 3 tài liệu mới/cập nhật của Đợt
dài 4 (`KE-HOACH-CHUYEN-DUONG-GHI.md`, `SO-GIAO-DIEN-5-PHAN-HE.md`, `BAN-DO-SAN-PHAM.md`):

| Tệp (Đợt 4) | Kết quả kiểm | Ghi chú |
|---|---|---|
| `KE-HOACH-CHUYEN-DUONG-GHI.md` | **Không có lỗi** | 0 liên kết gãy; mọi đường dẫn/quy tắc kiểm đối chiếu trực tiếp từ `server/modules/admin/index.js`, `server/core/routes.js`, `server/core/mail.js`, `server/core/files.js` và `DUONG-DI-CO-QUAN-MOI.md` §4 |
| `SO-GIAO-DIEN-5-PHAN-HE.md` | **Không có lỗi** | 0 liên kết gãy; không chấm %, đối chiếu từ `help.base.vn` công khai và `workflow.md`/`assets.md`/`tasks.md`/`goals.md`/`booking.md` |
| `BAN-DO-SAN-PHAM.md` | **Không có lỗi** | 0 liên kết gãy; khớp `71` chỗ đóng cứng (đính chính từ `86`), `28` mockup HTML, trạng thái đường ghi §4, và cổng duyệt `news_kb` (`cb2f627`) |
| `mockups/trinh-tu-tao-co-quan.html` | **Không có lỗi** | Khớp đúng `12` bước (`auto`: 4, `manual`: 6, `infra`: 2), không có ô mật khẩu ở bước #6 |
| `mockups/a6-{moi-admin-dau-tien,nhap-danh-ba,khai-ngay-nghi-le}.html` | **Không có lỗi** | Đủ `./chung/tokens.css`, 0 `type="password"`, 0 phông Google, 0 URL ngoài, 0 dấu nháy ngược Markdown lạc trong HTML |
| Kiểm tổng thể **28/28 tệp `mockups/*.html`** | **Đạt sạch** | `0` thiếu `tokens.css` · `0` mẫu cấm · `0` liên kết `./` gãy · `0` dấu nháy ngược trong thân HTML |

*(Ghi nhận trung thực: **0 lỗi mới** cần sửa trong Đợt dài 4 — không bịa lỗi để có cái sửa.
Giới hạn còn lại: chưa kiểm lại mã `crates/` của `/api/admin/departments` và `/api/admin/positions`
— đã ghi rõ là việc đề xuất #4 cho lane Backend trong `KE-HOACH-CHUYEN-DUONG-GHI.md`.)*

---

## 6. Ghi chú bổ sung — Việc 6 (tự soát Đợt dài 5)

Đã kiểm tự động **33/33 mockup HTML** (xem §6 `mockups/chung/README.md`) và 3 tài liệu mới của Đợt 5
(`SO-TAY-QUAN-TRI-CO-QUAN.md`, `SO-TAY-NGUOI-DUNG.md`, `SO-GIAO-DIEN-10-PHAN-HE-NUA.md`), đồng thời
rà lại `KE-HOACH-CHUYEN-DUONG-GHI.md` sau khi nhánh A5 (`4d3d53a`) được gộp vào `main`:

| Tệp (Đợt 5 & rà lại Đợt 4) | Kết quả kiểm / chỗ thật đã phát hiện | Đã sửa thành |
|---|---|---|
| `KE-HOACH-CHUYEN-DUONG-GHI.md` | §3 chưa lập thành bảng rõ *"Các tuyến KHÔNG nên chuyển ngay (và vì sao)"*; §1.3 & §2 #3 còn nhắc *Cách C* sau khi A5 (`4d3d53a`) đã chốt **Cách A** (mỗi cơ quan một tiến trình) | **Đã sửa tại chỗ:** đổi §3 thành bảng liệt kê cụ thể từng tuyến KHÔNG nên chuyển; cập nhật ghi chú `<thư-mục>/uploads` theo A5 Cách A |
| `SO-TAY-QUAN-TRI-CO-QUAN.md` | **Không có lỗi** *(0 liên kết gãy; 0 tên thật; phản ánh đúng A5 `dinh-tuyen` lỗi `421` và ghi thẳng các bước chưa có UI)* | Không bịa lỗi |
| `SO-TAY-NGUOI-DUNG.md` | **Không có lỗi** *(0 liên kết gãy; 0 tên thật; cập nhật cổng duyệt `news_kb` `cb2f627`)* | Không bịa lỗi |
| `SO-GIAO-DIEN-10-PHAN-HE-NUA.md` | **Không có lỗi** *(0 liên kết gãy; 0 con số % tự bịa; 0 tên thật)* | Không bịa lỗi |
| **33/33 mockup HTML** (`mockups/*.html`) | **Đạt sạch 8/8 tiêu chí** *(0 thiếu `tokens.css`, 0 lặp `:root`, 0 phông Google/URL ngoài, 0 tên thật, 0 `type="password"`, 0 gọi mạng, 0 liên kết gãy, 0 dấu nháy ngược lạc)* | Đã ghi bảng vào `mockups/chung/README.md` §6 |

---

## 7. Rà toàn bộ `platform-rust/docs/` — Việc 5 (Đợt dài 6)

Phạm vi quét: **322 tệp `.md`** trong `platform-rust/docs/` — **303 tệp được phép đã quét**, **19 tệp
vùng cấm bỏ qua**. *(Loại `TRI-THUC-TONG-HOP.md` khỏi phép đếm liên kết gãy vì đó là tệp gộp nối
chép lại liên kết tương đối từ nhiều thư mục gốc khác nhau.)*

### 7.1 Số cũ / lỗi rõ ràng — đã kiểm & sửa tại chỗ

| Hạng mục | Kết quả kiểm | Hành động |
|---|---|---|
| **Chỗ đóng cứng (`71` thay vì `86`)** | `song-song/KIEM-KE-DONG-CUNG-TEN.md:3,5` **đã tự đính chính** (`71 chỗ`, ghi rõ bản đầu `86` là sai); `BAN-DO-SAN-PHAM.md` đã ghi `71` | **0** tệp nào còn dùng nhầm số `86` chưa đính chính |
| **Số bộ kiểm (`33`)** | Quét toàn bộ 303 tệp tìm cụm `20–32 bộ kiểm` hoặc `34–39 bộ kiểm`: **0 kết quả** | Không có tệp nào ghi sai số cứng cũ |
| **Trạng thái cổng duyệt `news_kb`** *(đã gộp ở `cb2f627`)* | 4 tệp còn ghi *"thiếu cổng duyệt bài tri thức"*: `00-CHI-MUC-DOI-CHIEU.md:24`, `CON-BAO-NHIEU-NUA.md:145`, `DOI-CHIEU-BASE-API.md:277`, `DOI-CHIEU-TEST-KNOWLEDGE-CASE.md:101` | **Đã sửa tại chỗ cả 4 tệp** sang *"đã bổ sung tại `cb2f627`"* |
| **Liên kết gãy** *(trên 302 tệp thực)* | Đúng **1 liên kết gãy**: `lark/README.md:25` → `../../mockups/portal-workplace.html` (tệp không tồn tại) | Ghi nhận chờ lane Lark kiểm *(không tự đổi đích liên kết khi chưa rõ tệp thay thế)* |

### 7.2 Hai chỗ **tài liệu nói ngược nhau** — KHÔNG tự chọn bên

| # | Mâu thuẫn | Bên A ghi gì | Bên B ghi gì | **Cần ai quyết?** |
|---:|---|---|---|---|
| **1** | **Kiến trúc đa cơ quan: Cách C vs Cách A** | [QUYET-DINH-DA-DON-VI.md](QUYET-DINH-DA-DON-VI.md), `00-PHASE1-NEN-TANG.md:6`, `song-song/HANG-DOI.md:36` ghi *"HCTH đã chốt **Cách C** (chung tiến trình, mỗi cơ quan một CSDL)"* | [A5-BA-CACH-DINH-TUYEN.md](A5-BA-CACH-DINH-TUYEN.md) *(merge `4d3d53a`)* bác bỏ Cách C vì rò biến môi trường/thư mục/rate-limit toàn tiến trình và **dựng `dinh-tuyen.rs` theo Cách A** (mỗi cơ quan một tiến trình) | **HCTH** — xác nhận cập nhật chính thức từ Cách C sang Cách A trên các tài liệu kế hoạch hay yêu cầu khắc phục Cách C |
| **2** | **`workflow` — lý do thất bại** | [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md):129 ghi *"CloneBase nhận **chuỗi tự do**"* | [workflow.md](workflow.md):94 ghi *"chọn lý do trong danh sách của quy trình (**`template.fail_reasons[]`**) hoặc nhập tự do, thêm 'Khác'"* | **Lane Backend** — xác nhận schema lưu `fail_reason` kiểu chuỗi có kiểm theo `template.fail_reasons[]` hay tách bảng `failed_reason_id` |

---

## 8. Ghi chú bổ sung — Việc 6 (tự soát Đợt dài 6)

Đã kiểm tự động **38/38 mockup HTML** (kể cả 5 tệp `gap-*.html` mới của Đợt 6) và 4 tài liệu Đợt 6
(`SO-TAY-VAN-HANH.md`, `SO-GIAO-DIEN-CON-LAI.md`, `GIOI-THIEU-SAN-PHAM.md`, `NHAT-KY-SOAT-SO-LIEU.md`):

| Tệp (Đợt 6) | Kết quả kiểm | Ghi chú |
|---|---|---|
| `mockups/chung/README.md` §6 | **Lạc số lượng** (`33/33` sau khi Đợt 6 thêm 5 mockup) | **Đã sửa tại chỗ:** cập nhật **`38/38`** và bổ sung 5 tệp `gap-*.html` mới |
| `SO-TAY-VAN-HANH.md` | **Không có lỗi** | 0 liên kết gãy; chỉ dùng lệnh có thật (`chay-thu.ps1`, `dinh-tuyen.exe`, `backup.js`); nêu rõ điều gì sẽ mất khi phục hồi |
| `SO-GIAO-DIEN-CON-LAI.md` | **Không có lỗi** | 0 liên kết gãy; chốt đủ 22/22 phân hệ được phép (`5+10+7`) + 7 vùng cấm = 29/29; không chấm % |
| `GIOI-THIEU-SAN-PHAM.md` | **Không có lỗi** | 0 liên kết gãy; có mục **"CHƯA LÀM ĐƯỢC"** đầy đủ, trung thực, không chấm % |
| **38/38 tệp `mockups/*.html`** | **Đạt sạch 8/8 tiêu chí** | `0/38` vi phạm (tokens, `:root`, Google fonts/URL, tên thật, `type="password"`, fetch/XHR, liên kết gãy, dấu nháy ngược) |

---

## 9. Soát lại toàn bộ con số trong `platform-rust/docs/` — Việc 6 (Đợt dài 7)

Phạm vi quét: **297 tệp `.md` được phép** *(bỏ qua **30 tệp vùng cấm** và loại `TRI-THUC-TONG-HOP.md`
khỏi phép đếm lặp lịch sử)*. Chuẩn đối chiếu ngày 30/12/2026 (theo `29-ANTIGRAVITY-DOT-DAI-7.md`):
**33 bộ kiểm**, **71 chỗ đóng cứng ban đầu** (**đợt 1 gỡ 22**, **đợt 2 gỡ 24**, **còn 25**),
**46 mockup HTML** trên đĩa (`14` cấu hình khuôn + `3` `tables` + `11` đa cơ quan/A6 + `15` `gap-*.html`
+ `3` `qt-*.html`), và **A5 (`4d3d53a`, `dinh-tuyen` lỗi `421`) + A6 (`35bb66e`, tạo cơ quan một thao
tác + liên kết đặt mật khẩu một lần)** đã gộp trên `main`.

### 9.1 Số cũ đã phát hiện & sửa tại chỗ

| Tệp | Chỗ số cũ / lạc trạng thái | Đã sửa thành |
|---|---|---|
| `giao-dien/BAN-DO-SAN-PHAM.md` | Còn ghi `28 tệp HTML`, `71 chỗ đóng cứng` (chưa ghi đã gỡ 22+24), chưa nêu `33 bộ kiểm`, `74/87 tệp đã soát`, chưa ghi `A5/A6` đã gộp và `3` màn `qt-*.html` | Cập nhật **`46 tệp HTML`**, **`71` ban đầu (`22+24` đã gỡ, còn `25`)**, **`33 bộ kiểm`**, ghi rõ `A5/A6` + mâu thuẫn Cách C vs A chờ HCTH |
| `giao-dien/DUONG-DI-CO-QUAN-MOI.md` | §0 & bước 3 còn ghi *"chưa có bộ định tuyến theo tên miền"*, *"tên miền lạ trả 404"*; bước 6 còn ghi *"chưa có gửi liên kết admin đầu tiên"* | Cập nhật trạng thái **đã có phần máy A5 (`4d3d53a`, lỗi `421`) và A6 (`35bb66e`, liên kết một lần)**; **giữ nguyên** mâu thuẫn Cách C vs Cách A chờ HCTH quyết |
| `song-song/KIEM-KE-DONG-CUNG-TEN.md` | Đã tự đính chính `86 → 71`, nhưng chưa ghi tiến độ gỡ hai đợt | Thêm hộp ghi chú tiến độ **đợt 1 gỡ 22, đợt 2 gỡ 24 (tổng 46/71), còn 25 chỗ** *(không sửa bảng gốc do không mở `crates/`)* |
| `NHAT-KY-THAY-DOI.md` | Còn ghi `38 mockup` | Cập nhật **`46 mockup`** (`38` đã soát/sửa + `5` `gap-*.html` + `3` `qt-*.html`) và ghi rõ **`33 bộ kiểm`** |
| `README.md` | Dòng `SOAT-TIEP-CAN.md` còn ghi `38 mockup` | Cập nhật **`46 mockup`** (`38` đã soát/sửa + `8` mới Đợt 7 dựng sẵn theo chuẩn) |
| `giao-dien/GIOI-THIEU-SAN-PHAM.md` | Chưa ghi công cụ A6 `dinh-tuyen tao` + liên kết đặt mật khẩu một lần (đã gộp `35bb66e`) | Cập nhật ngắn gọn ở §3 & §4.A *(vẫn giữ thẳng việc chưa có UI web)* |
| `giao-dien/CON-BAO-NHIEU-NUA.md` | Dòng đầu còn ghi `soát 74/87 tệp` | Cập nhật theo phạm vi rà mới nhất và dẫn **`33 bộ kiểm`**, **`25/71` chỗ đóng cứng còn lại** |

### 9.2 Kết quả kiểm tra lại các mâu thuẫn & mục không đổi

- **Số `86` chỗ đóng cứng:** chỉ còn xuất hiện trong câu *đính chính lịch sử* (`KIEM-KE-DONG-CUNG-TEN.md:5`, `BAN-DO-SAN-PHAM.md`, `NHAT-KY-SOAT-SO-LIEU.md`) hoặc số dòng/số bài viết khác nghĩa — **0 chỗ dùng nhầm**.
- **Số bộ kiểm (`33`):** quét toàn bộ 297 tệp không thấy số bộ kiểm cũ lệch khỏi `33`.
- **Hai mâu thuẫn giữ nguyên chờ người quyết (KHÔNG tự chọn bên):** xem bảng §7.2 ở trên — **(1)** Cách C vs Cách A (**HCTH quyết**); **(2)** `workflow` `fail_reason` chuỗi tự do vs `template.fail_reasons[]` (**lane Backend quyết**).

---

## 10. Tự soát Đợt dài 7 — Việc 7

Đã chạy kịch bản kiểm tự động (`audit_s7_full.py`) trên **toàn bộ 46/46 tệp `mockups/*.html`** và
**9/9 tài liệu** mới/sửa trong Đợt dài 7:

| Hạng mục | Kết quả kiểm | Ghi chú |
|---|---|---|
| **46/46 tệp `mockups/*.html`** | **Đạt sạch toàn bộ tiêu chí (0 vi phạm)** | `tokens.css`, không lặp `:root`, không phông Google/URL ngoài, không tên thật, không `type="password"`, không `fetch/XHR`, không liên kết `./` gãy, không dấu nháy ngược lạc, vùng bấm `≥ 44px`, nhãn/`aria-label` đủ |
| **9/9 tài liệu Đợt 7** (`README.md`, `NHAT-KY-THAY-DOI.md`, `SOAT-TIEP-CAN.md`, `mockups/chung/README.md`, `NHAT-KY-SOAT-SO-LIEU.md`, `BAN-DO-SAN-PHAM.md`, `DUONG-DI-CO-QUAN-MOI.md`, `GIOI-THIEU-SAN-PHAM.md`, `CON-BAO-NHIEU-NUA.md`) | **Không có liên kết gãy (`0/9`)** | Mọi liên kết tương đối đều trỏ đúng tệp tồn tại |
| `mockups/chung/README.md` §6 | **Lạc số lượng** (`38/38` sau khi Việc 4 & 5 thêm 8 mockup) | **Đã sửa tại chỗ:** cập nhật **`46/46`**, bổ sung danh sách 5 `gap-*.html` + 3 `qt-*.html` |
| `mockups/chung/SOAT-TIEP-CAN.md` | Chỉ ghi 38 mockup của Việc 1 | **Đã bổ sung §5** ghi nhận 8 mockup mới của Việc 4 & 5 đạt sẵn chuẩn (không ghi gộp lùi thời gian) |
| **Ranh giới cứng Việc 5 (`qt-*.html`)** | **Đạt sạch** | Chỉ siêu dữ liệu (`mã`, `tên`, `tên miền`, `ứng dụng`, `trạng thái`, `/health`, RAM private, uptime, sao lưu, đếm hàng đợi thư); **0** màn xem dữ liệu nghiệp vụ, **0** ô `type="password"` |
| **Tệp không có lỗi phát sinh thêm** | **Ghi thẳng không bịa** | Sau khi sửa 2 lỗi cập nhật số lượng mockup nêu trên, không phát sinh lỗi mới nào trong Đợt dài 7 |

---

## 11. Soát lại số liệu (34 bộ kiểm) — Việc 5 (Đợt dài 8)

Phạm vi quét: **296 tệp `.md` được phép** *(bỏ qua **30 tệp vùng cấm**, loại `TRI-THUC-TONG-HOP.md`
khỏi phép đếm lặp lịch sử)*. Chuẩn đối chiếu ngày 30/12/2026 (theo `30-ANTIGRAVITY-DOT-DAI-8.md`):
**34 bộ kiểm, 0 lỗi, 4.709 phép kiểm** *(đã thêm `tao-co-quan`)*; chỗ đóng cứng **71 ban đầu
(đợt 1 gỡ 22, đợt 2 gỡ 24, còn 25)**.

| Tệp | Số cũ đã tìm thấy | Đã sửa thành |
|---|---|---|
| `NHAT-KY-THAY-DOI.md:31` | `33 bộ kiểm` | **`34 bộ kiểm, 0 lỗi, 4.709 phép kiểm`** *(đã thêm `tao-co-quan`)* + ghi nhận Đợt 8 |
| `giao-dien/BAN-DO-SAN-PHAM.md:24,79` | `33 bộ kiểm` | **`34 bộ kiểm, 0 lỗi, 4.709 phép kiểm`** *(đã thêm `tao-co-quan`)* |
| `giao-dien/CON-BAO-NHIEU-NUA.md:7` | `33 bộ kiểm` | **`34 bộ kiểm, 0 lỗi, 4.709 phép`** |
| `README.md` | Chưa có liên kết tới 3 báo cáo Đợt 8 | Bổ sung liên kết `SOAT-BAN-PHIM.md`, `SOAT-DIEN-THOAI.md`, `KIEU-IN.md` |

- **Giữ nguyên nhật ký lịch sử:** các dòng `33 bộ kiểm` trong §7 và §9 của chính tệp này phản ánh ảnh
  chụp thời điểm Đợt 6–7 nên giữ nguyên để truy vết.
- **Hai mâu thuẫn vẫn chờ quyết định (KHÔNG tự chọn bên):** **(1)** Cách C vs Cách A (**HCTH quyết**);
  **(2)** `workflow` `fail_reason` chuỗi tự do vs `template.fail_reasons[]` (**lane Backend quyết**).

---

## 12. Tự soát Đợt dài 8 — Việc 6

Đã chạy kiểm tự động tổng hợp (`audit_s8_final.py`) trên **toàn bộ 46/46 tệp `mockups/*.html`**,
`mockups/chung/tokens.css`, và **8/8 tài liệu** mới/sửa trong Đợt dài 8:

| Hạng mục | Kết quả kiểm | Ghi chú |
|---|---|---|
| **46/46 tệp `mockups/*.html`** | **Đạt sạch toàn bộ tiêu chí (0 vi phạm)** | `tokens.css`, không lặp `:root`, không phông Google/URL ngoài, không tên thật, không `type="password"`, không `fetch/XHR`, không liên kết `./` gãy, không dấu nháy ngược, `:focus-visible` rõ (không `outline: none`), `0` `tabindex` dương, `0` `div onclick`, `0` `<th>` thiếu `scope`, có `viewport` |
| **`mockups/chung/tokens.css`** | **Đạt 6/6 hạng mục** | Solid `:focus-visible` (`5.42–9.42:1`), riêng `.sidebar :focus-visible` (`#38bdf8`, `8.33:1`), `0` `outline: none`, nền di động `480px`, CSS trạng thái rỗng/tải/lỗi, nền `@media print` |
| **8/8 mockup có trạng thái rỗng/đang tải/lỗi** | **Đạt sạch** | Đủ `.ui-state-bar`, 3 bảng `empty`/`loading`/`error`, nút `Thử lại`, `aria-live`, **0** chỗ ghi `"Không có dữ liệu"`, cân bằng thẻ `<div>`/`</div>` |
| **14/14 mockup văn bản/báo cáo/biên bản** | **Đạt sạch `@media print`** | Đủ khối in A4 dọc/ngang; `KIEU-IN.md` phân loại đủ `14 + 32 = 46/46` |
| **8/8 tài liệu Đợt 8** | **Không có liên kết gãy (`0/8`)** | Đã cập nhật **`34 bộ kiểm, 0 lỗi, 4.709 phép`** ở các tệp hiện hành; giữ nguyên lịch sử Đợt 6–7 trong §7/§9 |
| **Tệp không có lỗi phát sinh thêm** | **Ghi thẳng không bịa** | Đợt dài 8 tự kiểm không phát sinh lỗi mới sau 5 việc sửa trước đó |

**Giới hạn kiểm chứng (nói thẳng):** toàn bộ phép kiểm bàn phím, viewport 375px và `@media print`
được thực hiện bằng **tính toán WCAG 2.1 thật + phân tích tĩnh HTML/CSS/JS**; chưa kiểm thao tác
`Tab`, chụp ảnh 375px hay xuất PDF in thử trực tiếp trên Chromium/NVDA do môi trường hiện tại không
chạy trình duyệt headless.

---

## 13. Tự soát Đợt dài 9 — Việc 5

Phạm vi: **129 tệp `.md` được phép** trong `platform-rust/docs/giao-dien/` (`96` tệp trực tiếp ở
thư mục gốc, `144` tính cả thư mục con; **bỏ qua `15` tệp vùng cấm**), cùng các tài liệu tổng hợp
liên quan (`15/15` tệp tạo/sửa trong Đợt 9).

| Hạng mục | Số lượng thực tế | Ghi chú |
|---|---:|---|
| **Mâu thuẫn / lệch số tìm được** (`MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md`) | **13** | Ghi cả hai bên, ngày mỗi tệp, ai cần quyết; **0** chỗ lấy trung bình hay tự hòa giải *(cộng 2 chỗ đã có đính chính sẵn: Base `Sign` API và Lark `"phần rẻ"`)* |
| **Con số gắn nhãn `[ĐO]` / `[ƯỚC]`** (`NHAN-DO-UOC-SO-LIEU.md`) | **20 dòng** | Đã gắn nhãn trực tiếp ngay tại 6 tệp cũ dễ hiểu nhầm (`assets.md:150`, `GIAO-VIEC-HOAN-THIEN-UI.md:5`, `DANH-SACH-TONG-HOAN-THANH.md:13,18`, `CON-THIEU.md:7`, `DOI-CHIEU-API-TABLE.md:53–54`, `DOI-CHIEU-SERVICE-PROCESS.md:373`) |
| **Số cũ đã cập nhật theo `origin/main` sáng 31/12** | **6 tệp** | Cập nhật **A7 (`b1248f8`)**, **gỡ đóng cứng đợt 3 (`0163262`: `22+24+13=59`, chênh `12` cần đối chiếu; còn `~76` `"Phòng HCTH"` trong `88` dòng mã)**, **đường ghi đợt 1 (`a233494`: `PUT settings/mail` đã sang Rust, `web` `455 → 466`)**, và gắn nhãn mốc **`34 bộ / 4.709 phép` (`2208b03`) là ĐÃ CŨ — cần đo lại** |
| **`CON-BAO-NHIEU-NUA.md`** | **81 dòng (1 trang)** | Viết cho người không đọc mã; **0** con số `%` chung cho cả sản phẩm *(chỉ trích dẫn đúng `assets ≈ 92% [ƯỚC]` ở mục cần HCTH quyết)* |
| **Liên kết gãy trên 15 tệp Đợt 9** | **0 / 15** | Kiểm bằng `audit_s9_final.py` |
