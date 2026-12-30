# So giao diện với Base / Lark: 7 phân hệ còn lại ngoài vùng cấm

> Lập ngày **30/12/2026** (Đợt dài 6 — Việc 2).  
> Hoàn tất loạt 3 tài liệu đối chiếu giao diện (**5 + 10 + 7 = 22/22 phân hệ được phép**):
> - [SO-GIAO-DIEN-5-PHAN-HE.md](SO-GIAO-DIEN-5-PHAN-HE.md): `workflow`, `assets`, `tasks`, `goals`, `booking` (5)
> - [SO-GIAO-DIEN-10-PHAN-HE-NUA.md](SO-GIAO-DIEN-10-PHAN-HE-NUA.md): `requests`, `meetings`, `tables`, `drive`, `news`, `docs`, `esign`, `chat`, `training`, `automation` (10)
> - **Tài liệu này:** `admin`, `portal`, `dashboard`, `delegation`, `kpi`, `onboarding`, `ipm` (7)
> - **7 phân hệ vùng cấm (KHÔNG mở, KHÔNG đối chiếu):** `citizen`, `gpmb`, `hrm`, `attendance`, `timeoff`, `payroll`, `recruit`.  
> **Tổng kiểm:** `5 + 10 + 7 + 7 = 29 / 29 phân hệ` — đã đối chiếu đủ **100% các phân hệ chạm được**.  
> **Nguyên tắc:** **không chấm phần trăm**; đối chiếu thẳng từ tài liệu công khai và `docs/giao-dien/*.md`.

---

## 1. `admin` ↔ Base Account / Lark Admin Console

| Màn / khu vực Base hoặc Lark | CloneBase `admin` đang có (`admin.md`) | Khoảng cách |
|---|---|---|
| Quản trị tài khoản, phòng ban, chức danh, vai trò, nhật ký, phiên, sao lưu, API/webhook | **15 thẻ `/admin`** (118/118 `/ui`) + lưới quyền × vai trò | **Chưa có** nhập CSV phòng ban/chức danh; đường GHI `PUT settings`/`PUT mail`/`logo`/`restore` còn Node |
| **SSO / chính sách mật khẩu cấu hình được / lọc nhật ký nhạy cảm** | Mật khẩu cố định ≥ 8 ký tự, khóa mềm 5 lần/15 phút (`admin.md`:258) | Chưa có SSO; chưa có cấu hình chính sách mật khẩu động; chưa tách kết quả `200/403` cho hành động nhạy cảm |
| **Mặt phẳng đa cơ quan (Admin Console tổng)** | `dinh-tuyen` dòng lệnh (A5 `4d3d53a`) + **mockup** A2–A6 & điều khiển admin tổng | **Chưa có UI** quản trị danh bạ cơ quan, bật/tắt phân hệ theo cơ quan, vai trò cha–con |

## 2. `portal` ↔ Base Xspace / Lark Workplace

| Màn / khu vực Base hoặc Lark | CloneBase `portal` đang có (`portal.md`) | Khoảng cách |
|---|---|---|
| Trang chủ cổng cá nhân, hồ sơ, quản lý của tôi | `/portal` (thẻ hồ sơ, thâm niên, 3 thẻ người quản lý, lưới khối theo phân hệ) | Khớp nhu cầu cổng nội bộ cơ quan |
| Lịch của tôi & đăng ký lịch `.ics` | Tab `/portal?tab=calendar` + hộp `PortalIcalModal` | **Chưa có** trình dựng bố cục trang cổng (Workplace Builder kiểu Lark) |

## 3. `dashboard` ↔ Lark Report / BI cơ bản

| Màn / khu vực Base hoặc Lark | CloneBase `dashboard` đang có (`dashboard.md`) | Khoảng cách |
|---|---|---|
| Bảng điều hành tổng hợp & biểu đồ | Tab **Bảng điều hành chung** (8 thẻ chỉ số, biểu đồ cột tô 3 kiểu tiếp cận in ấn) + **Bảng tùy chỉnh** | **Chưa có** nguồn dữ liệu động nối tự do từ bảng/quy trình bất kỳ; chưa có chu kỳ tự làm mới cấu hình cấp cơ quan |

## 4. `delegation` *(không có đối ứng tách riêng ở Base / Lark)*

| Nghiệp vụ | CloneBase `delegation` đang có (`delegation.md`) | Khoảng cách |
|---|---|---|
| Ủy quyền xử lý thay mặt | 4 tab (`mine`, `received`, `related`, `all`), giờ phút cụ thể, nút tắt xử lý thay ở `requests`/`timeoff`/`workflow`, xuất CSV/XLSX backend | Điểm mạnh riêng; **chưa có** cấu hình trần ngày ủy quyền tối đa & cấm ủy quyền bậc 2 cấp cơ quan |

## 5. `kpi` ↔ Base Review / Lark Performance

| Màn / khu vực Base hoặc Lark | CloneBase `kpi` đang có (`kpi.md`) | Khoảng cách |
|---|---|---|
| Đánh giá định kỳ & bảng cấu hình quy chế | **9 phân mục** (gồm *Phiếu của tôi, Kỳ đánh giá, Sổ vi phạm, Tổng hợp quý, Đánh giá năm, So sánh kỳ, Ma trận 9 ô, Sản phẩm công việc, Quy chế & cấu hình*) + **`default_config()` + `deep_merge`** | **Khác mô hình có chủ đích:** hành chính công QĐ 09/2026 thay cho khảo sát doanh nghiệp Base Review; thiếu **mẫu khảo sát mở** cho cơ quan muốn tự dựng tiêu chí hoàn toàn mới |

## 6. `onboarding` ↔ Base / Lark Onboarding

| Màn / khu vực Base hoặc Lark | CloneBase `onboarding` đang có (`onboarding.md`) | Khoảng cách |
|---|---|---|
| Quy trình hội nhập & thôi việc theo mốc | 2 tab (*Quy trình · Mẫu quy trình*), mốc `T+1/T+3/T+7/T+30`, nhắc thử việc, bàn giao, nhập Excel | **Chưa có** **trường tùy chỉnh riêng theo từng quy trình** và **mẫu thư email tự soạn trong quy trình** (`DOI-CHIEU-DRIVE-ONBOARD.md`) |

## 7. `ipm` *(không có đối ứng ở Base / Lark — chuyên ngành đầu tư xây dựng VN)*

| Nghiệp vụ | CloneBase `ipm` đang có (`ipm.md`) | Khoảng cách |
|---|---|---|
| Quản lý dự án đầu tư, vốn, gói thầu, hợp đồng, giải ngân | 43 tuyến Rust gốc, che số tiền tự động theo `perms.values`/`perms.finance`, in 3 báo cáo nộp cấp trên, xuất Excel | Điểm mạnh độc quyền; **không** có đối ứng để so với Base/Lark |

---

## Trạng thái bao phủ 29/29 phân hệ

- **Đã đối chiếu (22/22 ngoài vùng cấm):** `workflow`, `assets`, `tasks`, `goals`, `booking`, `requests`, `meetings`, `tables`, `drive`, `news`, `docs`, `esign`, `chat`, `training`, `automation`, `admin`, `portal`, `dashboard`, `delegation`, `kpi`, `onboarding`, `ipm`.
- **Không đối chiếu theo ranh giới vùng cấm (7/29):** `citizen`, `gpmb`, `hrm`, `attendance`, `timeoff`, `payroll`, `recruit`.

## 5 màn thiếu đáng làm nhất chọn cho Việc 3 *(khác Đợt 2 & Đợt 5)*

1. **`admin` — Nhập phòng ban & chức danh hàng loạt từ CSV** (`gap-admin-nhap-phong-ban.html` — lấp khoảng trống Bước 8 trong `SO-TAY-QUAN-TRI-CO-QUAN.md`, không đụng xác thực/mật khẩu).
2. **`onboarding` — Trường tùy chỉnh & mẫu email theo từng quy trình** (`gap-onboarding-truong-mau-email.html`).
3. **`requests` — Đề xuất tự do (`direct`) không cần dựng loại trước** (`gap-requests-de-xuat-direct.html`).
4. **`meetings` — Quản lý nhóm cuộc họp mở & mẫu in gắn nhóm** (`gap-meetings-nhom-cuoc-hop.html`).
5. **`portal` — Tùy biến bố cục khối trang cổng theo cơ quan** (`gap-portal-bo-cuc-cong.html`).
