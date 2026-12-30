# Bản đồ sản phẩm một trang — CloneBase (29 phân hệ)

> Lập ngày **30/12/2026** *(cập nhật sáng **31/12/2026**, Đợt dài 9)*. Mục đích: nhìn **một lần** biết rõ CloneBase
> đang đứng ở đâu trên **29 phân hệ**, đâu là **điểm mạnh riêng**, đâu là chỗ **đang thua đối thủ**,
> và những nút thắt để chạy đơn tiến trình Rust cho cơ quan thứ hai.  
> **Nguồn:** [00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md),
> [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md),
> [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) (Base **176 endpoint thực** / 27 phân hệ),
> [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) (Lark **980 endpoint** / 19 nhóm),
> [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md),
> [DEM-MAN-CAU-HINH.md](DEM-MAN-CAU-HINH.md),
> [SO-GIAO-DIEN-5-PHAN-HE.md](SO-GIAO-DIEN-5-PHAN-HE.md),
> [DUONG-DI-CO-QUAN-MOI.md](DUONG-DI-CO-QUAN-MOI.md) §4,
> [KE-HOACH-CHUYEN-DUONG-GHI.md](KE-HOACH-CHUYEN-DUONG-GHI.md),
> [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):58–86.

---

## 1. Bức tranh vị thế (sơ đồ nhanh)

```mermaid
flowchart LR
  T1["Trụ T1: Nền đa cơ quan (A2-A7)\nA5/A6/A7 đã gộp · Chờ HCTH chốt Cách C vs A · PUT settings/mail đã sang Rust"] --> T2["Trụ T2: Nhân khuôn default_config()\n2/29 có mã thật · 14/29 mockup cấu hình · Đã gỡ 3 đợt / còn ~76 'Phòng HCTH'"]
  T2 --> T3["Trụ T3: Bù độ sâu & bắt kịp đối thủ\nTrọng tâm: tables vs bitable (24/52 dựng khuôn) · 34 bộ (cần đo lại sau 3 merge)"]
```

- **Điểm mạnh riêng không ai bán:** nền đa cơ quan cô lập theo CSDL *(tài liệu cũ ghi cách C; `A5` `4d3d53a` đã dựng `dinh-tuyen` theo Cách A — chờ HCTH chốt tại [NHAT-KY-SOAT-SO-LIEU.md](NHAT-KY-SOAT-SO-LIEU.md) §7.2)* + admin tổng phân cấp
  + vai trò cha/con (`A3`) + `org.apps_use_allow`/`block` (`A2`), cộng nghiệp vụ hành chính công VN
  (`docs` công văn, `meetings` thể thức, `assets` tài sản công, `kpi` QĐ 09/2026, `ipm`, và các phân
  hệ chuyên ngành `citizen`/`gpmb`).
- **Chỗ đang thua đối thủ THẬT:** **`tables` ↔ Lark `bitable`** (Lark mở **24/52 = 46,2%** API dựng
  khuôn: 24 kiểu cột có `Formula` & `DuplexLink`, Gantt, `field_groups`, `condition_groups`, dashboard).
  Lộ trình bắt kịp đã chốt tại [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md).

---

## 2. Bản đồ đầy đủ **29 phân hệ**

Ký hiệu vị thế: **★ Mạnh / khác biệt riêng** · **✓ Ngang tầm / sát** · **▼ Đang thua đối thủ** ·
**○ Chưa đo đủ** · **🔒 Vùng cấm (không đo lại đợt 30/12)**.

| # | Phân hệ | Nhóm | Đối chiếu đo được (Base / Lark) | Khuôn / Mockup | Vị thế | Ghi chú 1 dòng |
|---:|---|---|---|---|---|---|
| 1 | `admin` | Nền & Quản trị | Account 13 · Lark `admin` 14 + `application` 32 | Mockup A2–A6 + **Điều khiển admin tổng** + **12 bước** + **3 màn A6** + **3 màn `qt-*.html`** | **★** | Admin tổng phân cấp + A5 (`4d3d53a`, Cách A) + A6 (`35bb66e`) + **A7 (`b1248f8`, đóng đường Node ghi mật khẩu ra tệp)**; `PUT settings`/`PUT mail` đã sang Rust (`a233494`), còn `mail/test`, `logo`, `restore` ở Node |
| 2 | `portal` | Nền & Quản trị | Xspace 0 · Lark `workplace` chưa đo | Mockup cấu hình | **○** | Cổng nội bộ; chưa đo sâu Lark `workplace` |
| 3 | `dashboard` | Nền & Quản trị | chưa đo · Lark `report` 3 | Mockup cấu hình | **○** | Widget chọn từ danh mục dựng sẵn |
| 4 | `delegation` | Nền & Quản trị | chưa đo · Lark *(không tách riêng)* | Mockup cấu hình | **★** | Ủy quyền dùng chung 3 phạm vi |
| 5 | `automation` | Nền & Quản trị | Process 0 · Lark chưa đo riêng | Mockup cấu hình | **✓** | Đã vá nối hành động `workflow`; còn hạn chế hành động chéo khác |
| 6 | `tables` | Dữ liệu & Quy trình | Table 3 · **`bitable`+`base` 52 (24/52 dựng khuôn)** · `sheets` 27 | Mockup cấu hình + **3 mockup #1–#3** | **▼** | **Đối thủ thật duy nhất:** backend quyền dòng/cột đã xong (`fc6c181`), thiếu UI ACL, `DuplexLink`, Gantt, `field_groups`, `AutoNumber` |
| 7 | `requests` | Dữ liệu & Quy trình | Request 10 · Service 22 · Lark `approval` 46 | Mockup cấu hình | **✓** | Hơn API Lark ở rẽ nhánh điều kiện; thiếu đề xuất `direct`, quyền `readable` ẩn trường |
| 8 | `workflow` | Dữ liệu & Quy trình | Workflow 14 · Service 22 · Lark `approval` 46 | — | **✓** | Có `auto_jump` và trường tùy chỉnh; thiếu lịch riêng từng người, hạn giờ:phút ([SO-GIAO-DIEN-5-PHAN-HE.md](SO-GIAO-DIEN-5-PHAN-HE.md) §1) |
| 9 | `tasks` | Cộng tác & Điều hành | Wework 33 · Lark `task` 80 | Mockup cấu hình | **✓** | Mạnh phụ thuộc 4 quan hệ & gia hạn; thiếu trường bảng/công thức, lag theo giờ, trạng thái *Thất bại* |
| 10 | `goals` | Cộng tác & Điều hành | Goal 23 · Lark `okr` 37 | Mockup cấu hình | **✓** | KR tự tính theo việc, check-in hộ; thiếu `metric`, OKR/KPI, liên kết chéo |
| 11 | `meetings` | Cộng tác & Điều hành | Meeting 3 · Lark `vc` 113 + `calendar` 44 | Mockup cấu hình | **★** | Mạnh thể thức (số giấy mời/biên bản/kết luận, khối ký, điểm danh); thiếu nhóm họp mở, video call |
| 12 | `booking` | Cộng tác & Điều hành | Booking 4 · Lark `calendar` 44 + `vc` | — | **✓** | Tránh trùng chung phòng họp + km/xăng; thiếu `purpose` mở, 3 kiểu duyệt, ACL tài nguyên |
| 13 | `docs` | Văn thư & Tài liệu | Office 2 · *(Lark lệch nghĩa)* | Mockup `docs-esign` | **★** | Công văn đến/đi/sổ cấp số chuẩn VN; thiếu theo dõi bản cứng (`storage_id`) |
| 14 | `drive` | Văn thư & Tài liệu | Drive 0 · Lark `drive` 64 + `docx` 19 | Mockup cấu hình | **✓** | Khớp Base Drive + 3 không gian + nối ký; thiếu chia sẻ đa chiều, upload mảnh |
| 15 | `esign` | Văn thư & Tài liệu | Sign 1 · *(Lark dùng app ngoài)* | Mockup `docs-esign` | **✓** | SHA-256 + QR + khóa xóa; thiếu chữ ký CA công vụ + con dấu |
| 16 | `news` | Văn thư & Tài liệu | Inside 8 · Square 4 · KB 0 · Lark `moments` 1 + `wiki` 16 | Mockup cấu hình | **★** | Khớp sát Inside + kho tri thức `news_kb_*` + `news_kb_acks` + **đã có cổng duyệt bài tri thức (`cb2f627`)**; thiếu đóng/mở kênh |
| 17 | `chat` | Cộng tác & Điều hành | Message 0 · Lark `im` 74 | Mockup cấu hình | **✓** | Khớp sát; thiếu video call, `@all`, đóng kênh |
| 18 | `assets` | Tài sản & Đánh giá | Asset 17 · Case 0 · Lark chưa đo | Mockup cấu hình | **★** | Mạnh kiểm kê & chốt hao mòn năm; thiếu trạng thái/hành động tự tạo, kho linh kiện, nhà cung cấp |
| 19 | `kpi` | Tài sản & Đánh giá | Review 0 · Lark `performance` 21 | **Có khuôn thật** (`kpi.ext_config`) | **★** | Đúng khuôn `default_config()` + `deep_merge`; QĐ 09/2026 nạp sẵn |
| 20 | `training` | Đào tạo & Hội nhập | Test 0 · Lark `elearning` 0 | — | **✓** | Có `tr_quizzes` gắn khóa học; chưa tách ngân hàng câu hỏi dùng chung |
| 21 | `onboarding` | Đào tạo & Hội nhập | chưa đo API | — | **✓** | Có thêm thôi việc & thử việc có nhắc hạn; thiếu mẫu thư, trường tùy chỉnh theo quy trình |
| 22 | `ipm` | Chuyên ngành NN | *(không có đối ứng)* | — | **★** | Quản lý dự án đầu tư xây dựng — không mua được ở Base/Lark |
| 23 | `citizen` 🔒 | Chuyên ngành NN | *(không có đối ứng)* | **Có khuôn thật** (`citizen.config`) | **🔒★** | Nghiệp vụ riêng; **không mở lại đợt 30/12** |
| 24 | `gpmb` 🔒 | Chuyên ngành NN | *(không có đối ứng)* | — | **🔒★** | Nghiệp vụ riêng; **không mở lại đợt 30/12** |
| 25 | `hrm` 🔒 | Nhân sự & Lương | *(không đo lại)* · Lark `corehr` 269 (29/12) | — | **🔒** | **Không mở lại đợt 30/12** |
| 26 | `attendance` 🔒 | Nhân sự & Lương | *(không đo lại)* | — | **🔒** | **Không mở lại đợt 30/12** |
| 27 | `timeoff` 🔒 | Nhân sự & Lương | *(không đo lại)* | — | **🔒** | **Không mở lại đợt 30/12** |
| 28 | `payroll` 🔒 | Nhân sự & Lương | *(không đo lại)* · Lark `payroll` 12 + `compensation` 21 | — | **🔒** | **Không mở lại đợt 30/12** |
| 29 | `recruit` 🔒 | Nhân sự & Lương | *(không đo lại)* · Lark `hire` 182 (đếm 30/12) | — | **🔒** | **Không mở lại đợt 30/12** |

---

## 3. Tóm tắt số liệu mới nhất (31/12/2026)

- **Kiểm kê đóng cứng:** **71 chỗ ban đầu** *(đính chính từ `86` — xem [KIEM-KE-DONG-CUNG-TEN.md](../song-song/KIEM-KE-DONG-CUNG-TEN.md))*: **đợt 1 gỡ 22**, **đợt 2 gỡ 24**, **đợt 3 gỡ 13 phân hệ cuối** (`0163262`; tổng `59`, chênh `12` cần đối chiếu chỗ giữ có chủ đích). **CHƯA XONG:** còn **`88` dòng mã chứa `"Phòng HCTH"`** (`11` thông báo lỗi, vài dòng luật đổi tên, **`~76` thông báo gửi người dùng** chưa gỡ).
- **Số bộ kiểm `[ĐO]`:** mốc `2208b03` (30/12 23:33) đạt **`34 bộ kiểm, 0 lỗi, 4.709 phép`**. Sau đó `main` đã gộp thêm **A7 (`b1248f8`)**, **gỡ đợt 3 (`0163262`)** và **đường ghi đợt 1 (`a233494`, riêng Rust `web` `455 → 466`)** → **tổng phép trọn 34 bộ CẦN ĐO LẠI**, không dùng lại số `4.709` như số hiện hành.
- **Đường ghi cấu hình sau đợt 1 (`a233494`, 31/12 02:56):**
  - Đã sang Rust trọn bộ: **`/api/groups`**, **`POST /api/admin/mail/retry`**, **`PUT /api/admin/settings`**, **`PUT /api/admin/mail`** *(giữ 23 khóa `SETTING_KEYS`, sự kiện xóa cache `core.settings.changed` không gửi mật khẩu)*.
  - **Vẫn còn ở Node (`proxy_handler`):** **`POST /api/admin/mail/test`**, **`POST/DELETE /api/admin/backups/{name}/restore`** (phục hồi sao lưu).
  - Chưa có trong Rust: **`POST/DELETE /api/admin/logo`** (+ `GET /api/meta/logo`).
  - Fallback thừa cần gỡ sau kiểm tra `/api/admin/*`: **`/api/directory/departments|positions`** (Node chỉ có `GET`). Chi tiết lộ trình: [KE-HOACH-CHUYEN-DUONG-GHI.md](KE-HOACH-CHUYEN-DUONG-GHI.md).
- **Mockup đã dựng (tổng 46 tệp HTML tự chứa, 100% dùng `mockups/chung/tokens.css`, không nạp phông Google):**
  - **14 mockup cấu hình khuôn** (`tables`, `assets`, `meetings`, `tasks`, `goals`, `drive`, `portal`, `news`, `chat`, `delegation`, `dashboard`, `automation`, `docs-esign`, `requests`) + **2/29** đã có khuôn thật trong mã (`kpi`, `citizen`).
  - **3 mockup `tables` vs `bitable`** (hạng #1–#3 từ [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md)).
  - **11 mockup mặt phẳng đa cơ quan & A6:** `A2` phân hệ, `A3` vai trò phân cấp, `A4` danh bạ, `A5` tên miền, `A6` tạo nhanh, **2 màn điều khiển admin tổng** (`dieu-khien-*.html`), **trình tự 12 bước** (`trinh-tu-tao-co-quan.html`), và **3 màn A6** (`a6-moi-admin-dau-tien.html`, `a6-nhap-danh-ba.html`, `a6-khai-ngay-nghi-le.html`).
  - **15 mockup `gap-*.html`** lấp chỗ thiếu giao diện (5 Đợt 5 + 5 Đợt 6 + 5 Đợt 7).
  - **3 mockup `qt-*.html`** quản trị nhiều cơ quan **chỉ siêu dữ liệu** (`qt-danh-sach-co-quan.html`, `qt-tao-co-quan-moi.html`, `qt-suc-khoe-co-quan.html`; không có ô `type="password"`).
- **Soát số liệu toàn thư mục:** xem [NHAT-KY-SOAT-SO-LIEU.md](NHAT-KY-SOAT-SO-LIEU.md) (đã rà toàn bộ tệp được phép ngoài vùng cấm; xem §7–§9).
