# Phase 10 — kế hoạch còn lại, sau khi đếm lại bằng máy

> ## ⚠️ ĐÂY LÀ KIỂM KÊ, KHÔNG PHẢI THỨ TỰ LÀM — cập nhật 29/12/2026
>
> Bản này xếp **"18 app chưa có" lên đầu**. Theo
> [BANG-DOI-CHIEU-CUOI.md](BANG-DOI-CHIEU-CUOI.md), toàn bộ nội dung tệp này thuộc **trụ T3 — bù độ sâu**,
> là việc **sau cùng**: nó làm sản phẩm dày hơn cho khách đã có, **không mở thêm được khách mới**.
>
> Thứ tự làm hiện hành ở [PHAN-TICH-PHASE-TIEP-THEO.md](PHAN-TICH-PHASE-TIEP-THEO.md) §4:
> **Phase A (chân bàn — nền đa cơ quan) → Phase B (nhân khuôn) → Phase C (chính là tệp này)**.
>
> Số liệu đếm trong tệp **vẫn đúng và vẫn dùng** — chỉ đừng dùng nó làm thứ tự ưu tiên.

> Viết **29/12/2026**. Thay cho mọi ước lượng trước đó trong phiên này: những ước lượng cũ
> **thấp hơn thực tế** vì gộp "thiếu một nút" với "thiếu cả một app" vào cùng một dòng.
> Nguồn số: `DANH-MUC-APP-BASE.md` (45 module Base) và `BASE-LARK-CON-THIEU.md` (đếm 29/12).

## 1. Tách lại 28 mục "còn phải làm"

| | Số mục | Ghi chú |
|---|---:|---|
| Đã xong trong phiên này | 1 | `payroll` hạn xử lý SLA — `ce6980b`, cổng kiểm 150/0 |
| **Thực ra là THIẾU CẢ MỘT APP** | **4** | tách sang mục 2 bên dưới |
| Việc lẻ thật sự | **23** | tách sang mục 3 |

Bốn mục bị ghi nhầm thành việc lẻ:

| Ghi trong bảng khoảng cách | Thực chất là app Base | Bài tài liệu |
|---|---|---:|
| `payroll` "nguồn dữ liệu từ lịch ca" | ~~**Base Schedule** (+ Base Timesheet)~~ → xem ô cảnh báo ngay dưới bảng | 71 + 21 |
| `payroll` "chính sách thuế riêng từng nhân sự" | **Base PIT** | 17 |
| `attendance` "làm việc theo giờ" | **Base Hourly** | 12 |
| `docs` "kho tri thức dạng cây" | **Base Knowledge** | 7 |

> ⚠️ **ĐO LẠI 31/12 — dòng `payroll` "nguồn dữ liệu từ lịch ca" xếp sai cỡ việc.**
>
> **Lịch ca ĐÃ CÓ sẵn**, không phải app còn thiếu: `att_shifts`, `att_groups`, `att_open_shifts`,
> cùng tuyến `/shifts`, `/shifts/:id`, `/swaps*`, `/timesheet*` (`server/modules/attendance/routes.js`)
> — và Rust đã port phân hệ `attendance`.
>
> **Cầu nối sang lương cũng ĐÃ CÓ**: `payroll/sources.js:7` dùng
> `attendanceService.monthSummary('YYYY-MM')`, chỉ lấy khi bảng công tháng đã duyệt.
>
> **Thiếu đúng một thứ, hẹp hơn hẳn:** `ATT_FIELDS` (`payroll/sources.js:17`) có **11 trường**, đều ở
> mức **ngày công và giờ làm thêm** — `standard_days`, `work_days`, nghỉ có/không hưởng lương, OT
> thường/cuối tuần/lễ/đêm/quy đổi, số lần và số phút đi muộn. **Không có** trường nào ở mức **từng
> ca** (đếm ca theo mã ca, ca đêm, giờ làm thực tế) và **không có** lương theo giờ.
>
> ⇒ Việc thật là **thêm trường nguồn mức ca/giờ cho `payroll`** (và hàm tổng hợp tương ứng trong
> `attendanceService`), **KHÔNG phải dựng app Base Schedule 71 bài**. Dòng gốc trong danh mục
> (`BASE-LARK-CON-THIEU.md:587`, ưu tiên **Thấp**) **ghi đúng** — chính phần xếp lại ở mục này mới
> thổi cỡ việc lên. Cùng loại sai đã ghi trong `MAU-THUAN-GIUA-CAC-BAN-DOI-CHIEU.md`: suy ra việc
> phải làm mà chưa mở mã ra đo.

## 2. 18 app chưa có — xếp theo giá trị với Ban QLDA cấp phường

Xếp hạng dựa trên **vai trò và quy trình đã thấy trong chính hệ thống** (vai trò "Tổ chức cán
bộ, thi đua khen thưởng", ca hành chính 07:30–17:00, sổ văn bản NĐ 30), KHÔNG dựa trên khối
lượng tài liệu của Base. **Cần HCTH xác nhận lại thứ tự này** — tôi suy từ cấu hình hệ thống,
không phải từ quy chế của Ban.

### Đợt A — gắn thẳng vào nghiệp vụ đang chạy (6 app)

| App | Bài | Vì sao xếp cao |
|---|---:|---|
| **Base Schedule** | 71 | Lịch ca; `payroll` và `timeoff` đang thiếu đúng nguồn dữ liệu này |
| **Base Service** | 47 | Yêu cầu dịch vụ nội bộ (sửa máy, cấp vật tư) — việc hằng ngày của HC-TH |
| **Base Timesheet** | 21 | Bảng chấm giờ; cặp với Schedule |
| **Base PIT** | 17 | Thuế TNCN — bắt buộc, `payroll` đang hụt |
| **Base Reward** | 14 | Thi đua khen thưởng — Ban đã có vai trò phụ trách việc này |
| **Base Knowledge** | 7 | Kho tri thức; Ban nhiều quy trình, biểu mẫu cần tra |

### Đợt B — có chế độ, dùng theo kỳ (5 app)

| App | Bài | Ghi chú |
|---|---:|---|
| **Base Overtime** | 25 | Làm thêm giờ — có chế độ theo quy định |
| **Base Xspace** | 19 | Không gian làm việc chung |
| **Base Process** | 16 | Quy trình nghiệp vụ |
| **Base Hourly** | 12 | Lương theo giờ — ít dùng ở đơn vị hành chính |
| **Base Case** | 6 | Hồ sơ vụ việc |

### Đợt C — tài chính kế toán, để sau cùng (7 app)

| App | Bài | Ghi chú |
|---|---:|---|
| **Base Finance** | 32 | Ban nhiều khả năng dùng phần mềm kế toán riêng theo quy định |
| **Base Expense** | 29 | như trên |
| **Base Income** | 15 | như trên |
| **Base BankFeeds** | 4 | Nối dữ liệu ngân hàng — chạm tiền thật, cần HCTH quyết riêng |
| **Base VSS** | 1 | BHXH — bắt buộc, nhưng thường nộp qua cổng BHXH, không qua hệ nội bộ |
| **Base Referral** | 2 | Giới thiệu ứng viên nội bộ |
| **Base Run** | 2 | — |

**Lý do để đợt C sau cùng, không phải bỏ:** đây là nhóm kế toán doanh nghiệp. Một Ban QLDA
hạch toán theo chế độ kế toán hành chính sự nghiệp và nộp báo cáo qua phần mềm được chỉ định.
Làm lại trong CloneBase có thể **không dùng được về mặt pháp lý**. HCTH xác nhận trước khi làm.

## 3. 23 việc lẻ còn lại

Dồn vào: `goals` 5 · `timeoff` 3 · `docs` 3 · `payroll` 3 · `tables` 2 · `attendance` 1 ·
`admin` 1 · `drive` 1 · `esign` 1 · `ipm` 1 · `onboarding` 1 · `tasks` 1.

Trong đó `goals` chiếm nhiều nhất (bộ chỉ số, liên kết chéo, mức tự tin từng KR, bình luận
dưới check-in, check-in tự động) — nên gom làm **một đợt cho riêng `goals`** thay vì rải lẻ.

## 4. Điều chưa đo được, và nó quan trọng

Mọi con số trên đo **tài liệu**, không đo **giao diện**. Chưa trả lời được: màn hình Base có
những trường nào, sắp ra sao, bấm vào thì gì xảy ra. Đó đúng là chỗ HCTH nói hệ thống "mới ở
mức cơ bản và đoán".

Bộ công cụ chụp đã cài xong và chạy được tại `D:\code banqlda\doi-chieu-base-lark\`
(ngoài mọi kho Git). Chờ HCTH đăng nhập Base một lần là chụp được cả 41 app.

**Cho tới khi có bản chụp, mọi ước lượng trong tệp này vẫn là ước lượng.** Phase 10 chỉ nên
chốt sau khi đối chiếu xong ít nhất đợt A.

