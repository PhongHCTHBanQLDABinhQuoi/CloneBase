# Bản đồ sản phẩm một trang — CloneBase (29 phân hệ)

> Lập ngày **30/12/2026**. Mục đích: nhìn **một lần** biết rõ CloneBase đang đứng ở đâu trên
> **29 phân hệ**, đâu là **điểm mạnh riêng**, đâu là chỗ **đang thua đối thủ**, và đâu là chỗ
> **đã đo / chưa đo**.  
> **Nguồn:** [00-CHI-MUC-DOI-CHIEU.md](00-CHI-MUC-DOI-CHIEU.md),
> [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md),
> [DOI-CHIEU-BASE-API.md](DOI-CHIEU-BASE-API.md) (Base **176 endpoint thực** / 27 phân hệ),
> [DOI-CHIEU-LARK-CON-LAI.md](DOI-CHIEU-LARK-CON-LAI.md) (Lark **980 endpoint** / 19 nhóm),
> [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md),
> [DANH-SACH-TONG-HOAN-THANH.md](DANH-SACH-TONG-HOAN-THANH.md):58–86.

---

## 1. Bức tranh vị thế (sơ đồ nhanh)

```mermaid
flowchart LR
  T1["Trụ T1: Nền đa cơ quan (A2-A6)\nĐiểm mạnh riêng - Base & Lark đều KHÔNG bán"] --> T2["Trụ T2: Nhân khuôn default_config()\n2/29 có mã thật · 7/29 đã có mockup Phase B"]
  T2 --> T3["Trụ T3: Bù độ sâu & bắt kịp đối thủ\nTrọng tâm: tables vs bitable (24/52 dựng khuôn)"]
```

- **Điểm mạnh riêng không ai bán:** nền đa cơ quan cô lập theo CSDL (cách C) + admin tổng phân cấp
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
| 1 | `admin` | Nền & Quản trị | Account 13 · Lark `admin` 14 + `application` 32 | Mockup A2–A6 | **★** | Admin tổng phân cấp + A2–A5 là chỗ cả Base lẫn Lark không bán |
| 2 | `portal` | Nền & Quản trị | Xspace 0 · Lark `workplace` chưa đo | Mockup Phase B | **○** | Cổng nội bộ; chưa đo sâu Lark `workplace` |
| 3 | `dashboard` | Nền & Quản trị | chưa đo · Lark `report` 3 | — | **○** | Widget chọn từ danh mục dựng sẵn |
| 4 | `delegation` | Nền & Quản trị | chưa đo · Lark *(không tách riêng)* | — | **★** | Ủy quyền dùng chung 3 phạm vi |
| 5 | `automation` | Nền & Quản trị | Process 0 · Lark chưa đo riêng | — | **✓** | Đã vá nối hành động `workflow`; còn hạn chế hành động chéo khác |
| 6 | `tables` | Dữ liệu & Quy trình | Table 3 · **`bitable`+`base` 52 (24/52 dựng khuôn)** · `sheets` 27 | Mockup Phase B + **3 mockup #1–#3** | **▼** | **Đối thủ thật duy nhất:** backend quyền dòng/cột đã xong (`fc6c181`), thiếu UI ACL, `DuplexLink`, Gantt, `field_groups`, `AutoNumber` |
| 7 | `requests` | Dữ liệu & Quy trình | Request 10 · Service 22 · Lark `approval` 46 | — | **✓** | Hơn API Lark ở rẽ nhánh điều kiện; thiếu đề xuất `direct`, quyền `readable` ẩn trường |
| 8 | `workflow` | Dữ liệu & Quy trình | Workflow 14 · Service 22 · Lark `approval` 46 | — | **✓** | Có `auto_jump` và trường tùy chỉnh; thiếu danh mục lý do hỏng, hạn giờ:phút |
| 9 | `tasks` | Cộng tác & Điều hành | Wework 33 · Lark `task` 80 | Mockup Phase B | **✓** | Mạnh phụ thuộc 4 quan hệ & gia hạn; thiếu trường bảng/công thức, lag theo giờ, trạng thái *Thất bại* |
| 10 | `goals` | Cộng tác & Điều hành | Goal 23 · Lark `okr` 37 | Mockup Phase B | **✓** | KR tự tính theo việc, check-in hộ; thiếu `metric`, OKR/KPI, liên kết chéo |
| 11 | `meetings` | Cộng tác & Điều hành | Meeting 3 · Lark `vc` 113 + `calendar` 44 | Mockup Phase B | **★** | Mạnh thể thức (số giấy mời/biên bản/kết luận, khối ký, điểm danh); thiếu nhóm họp mở, video call |
| 12 | `booking` | Cộng tác & Điều hành | Booking 4 · Lark `calendar` 44 + `vc` | — | **✓** | Tránh trùng chung phòng họp + km/xăng; thiếu `purpose` mở, 3 kiểu duyệt, ACL tài nguyên |
| 13 | `docs` | Văn thư & Tài liệu | Office 2 · *(Lark lệch nghĩa)* | — | **★** | Công văn đến/đi/sổ cấp số chuẩn VN; thiếu theo dõi bản cứng (`storage_id`) |
| 14 | `drive` | Văn thư & Tài liệu | Drive 0 · Lark `drive` 64 + `docx` 19 | Mockup Phase B | **✓** | Khớp Base Drive + 3 không gian + nối ký; thiếu chia sẻ đa chiều, upload mảnh |
| 15 | `esign` | Văn thư & Tài liệu | Sign 1 · *(Lark dùng app ngoài)* | — | **✓** | SHA-256 + QR + khóa xóa; thiếu chữ ký CA công vụ + con dấu |
| 16 | `news` | Văn thư & Tài liệu | Inside 8 · Square 4 · KB 0 · Lark `moments` 1 + `wiki` 16 | — | **★** | Khớp sát Inside + kho tri thức `news_kb_*` + `news_kb_acks` bắt xác nhận đọc; thiếu đóng kênh, cổng duyệt KB |
| 17 | `chat` | Cộng tác & Điều hành | Message 0 · Lark `im` 74 | — | **✓** | Khớp sát; thiếu video call, `@all`, đóng kênh |
| 18 | `assets` | Tài sản & Đánh giá | Asset 17 · Case 0 · Lark chưa đo | Mockup Phase B | **★** | Mạnh kiểm kê & chốt hao mòn năm; thiếu trạng thái/hành động tự tạo, kho linh kiện, nhà cung cấp |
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

## 3. Tóm tắt số lượng theo nhóm vị thế

- **Đã có mockup Phase B (cấu hình theo cơ quan):** **7/29** (`tables`, `assets`, `meetings`, `tasks`, `goals`, `drive`, `portal`) + **2/29** đã có khuôn thật trong mã (`kpi`, `citizen`).
- **Đã có mockup mặt phẳng đa cơ quan:** **5 màn** (`A2` phân hệ, `A3` vai trò phân cấp, `A4` danh bạ, `A5` tên miền, `A6` tạo cơ quan).
- **Trọng tâm kỹ thuật kế tiếp ở sản phẩm:** sau **T1** (đa cơ quan), ưu tiên số 1 ở phía nghiệp vụ dùng chung là **`tables` theo [TABLES-BAT-KIP-BITABLE.md](TABLES-BAT-KIP-BITABLE.md)** (hạng #1–#3 đã có mockup sẵn trong `mockups/`).
