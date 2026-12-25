# KHẢO SÁT THỰC TẾ TÀI KHOẢN BASE ĐANG SỬ DỤNG

**Ngày khảo sát:** 07/12/2026 · **Tài khoản dùng để khảo sát:** một Nhân viên HCTH · **Phương thức:** xem trực tiếp trên trình duyệt, chỉ đọc, không thay đổi dữ liệu Base.

> **Phạm vi dữ liệu thu thập:** chỉ thu cấu trúc chức năng, cấu hình (loại đề xuất, quy trình, nhóm, chức danh, quan hệ quản lý). KHÔNG chép nội dung tin nhắn, công việc, đơn từ, lương, thông tin liên lạc, ngày sinh của cá nhân. Một số ứng dụng tài khoản khảo sát không có quyền (Process, HRM, Onboard, VSS, PIT) — cần khảo sát bổ sung bằng tài khoản quản trị.
>
> Tài liệu này bổ sung, hiệu chỉnh cho `01-KHAO-SAT-PHAN-TICH.md` (lập trên nguồn công khai).

---

## 1. Kết luận chính

1. **Đơn vị dùng 25 ứng dụng Base**, nhiều hơn dự kiến. Dùng đại trà (≥ 34 người): **Wework, Workflow (71), Request (37), Process (36), Sign (35), Table (35), Drive Pro (34)**; **Message (chat) dùng hằng ngày** cho mọi người. Các ứng dụng nhân sự – lương (HRM, Payroll, Checkin, Schedule, Timeoff, VSS, PIT, Onboard) do 3–6 người quản trị dùng.
2. **Quy mô thực tế 93 nhân sự** (không phải ~20 như văn bản phân công Phòng HCTH): Ban Giám đốc 3 người; Phòng BT&PTQĐ là lớn nhất với **4 Tổ nghiệp vụ Bồi thường (≈ 10–12 người/tổ)** và **Tổ Pháp chế**; **Nhóm Biệt phái** 14 người (sang Phòng KT,HT&ĐT, VP Đảng ủy, UB MTTQ, BCH Quân sự phường); Tổ Tiếp dân.
3. **Nghiệp vụ lõi là quy trình bồi thường từng hồ sơ hộ dân** (Workflow 21 bước, ~70 trường dữ liệu, tệp bắt buộc theo bước, dự án BQ-TĐ và Metro 2). Hệ thống mới cần nâng cấp phân hệ Quy trình để tiếp nhận quy trình này.
4. **Phê duyệt chủ yếu qua "Phiếu trình" / "Phiếu trình Công văn"** (hơn 570 phiếu trong 6 tháng), luồng: **Quản lý trực tiếp → Phòng phối hợp (người trình tự chọn) → PGĐ theo phòng → Giám đốc**, có SLA 8 giờ/bước, bộ đếm số phiếu và **ký số tệp đính kèm**.
5. **Quan hệ "Quản lý trực tiếp"** khai báo cho từng người (không trùng hoàn toàn với trưởng phòng — VD Tổ trưởng BT quản lý nhân viên tổ; nhóm biệt phái do Phụ trách HCTH quản lý). Hệ thống mới cần trường này.

## 2. Ứng dụng đang dùng (25)
| Ứng dụng | Chức năng | Người dùng | Quản trị | Phân hệ hệ thống mới | Đánh giá |
|---|---|---|---|---|---|
| Account | Tài khoản, nhóm, quản lý trực tiếp | 94 | Base Admin | Quản trị hệ thống | Có — **thiếu "quản lý trực tiếp", ủy quyền tạm thời, 2FA** |
| Message / XSpace | Chat nhóm, kênh, chia sẻ tệp, bot | toàn bộ | Base Admin | — | **Chưa có** |
| Wework | Công việc, dự án | 71 | Phụ trách HCTH | Công việc | Có — **thiếu việc lặp lại, mục tiêu, lịch biểu, tab dự án** |
| Workflow | Quy trình (13 mẫu) | 71 | Phụ trách HCTH | Quy trình | Có — **thiếu trường theo bước, thất bại, chuyển tiếp, bộ đếm** |
| Request | Đề xuất (12 nhóm) | 37 | Base Admin | Đề xuất | Có — **thiếu duyệt theo QL trực tiếp, người duyệt tự chọn, song song, SLA giờ, bộ đếm** |
| Process | Trung tâm liên kết | 36 | Phụ trách HCTH, Văn thư | — | Chưa khảo sát được (không có quyền) |
| Sign | Ký điện tử trên tệp của Office/Request/Workflow/HRM | 35 | Văn thư | — | **Chưa có** |
| Table | Dữ liệu hợp nhất | 35 | Base Admin | — | Chưa có bảng nào → không cần |
| Drive Pro / Drive | Lưu trữ tệp | 34 | Văn thư | Tài liệu | Có |
| Office | Văn bản đến/đi/nội bộ/thông báo, cấp số | 2 | Văn thư | Văn bản | Có — **thiếu văn bản nội bộ, kho lưu trữ, quét văn bản** |
| Timeoff | Nghỉ phép (3 loại đang dùng) | 6 QT | Chuyên viên Tiếp dân, Giám đốc, Phụ trách HCTH, Nhân viên Lưu trữ | Nghỉ phép – Công tác | Có |
| Checkin | Chấm công (khuôn mặt, web), đề xuất chấm công | 5 QT | Chuyên viên Tiếp dân, Nhân viên Lưu trữ | — | **Chưa có** |
| Schedule | Phân ca bảo vệ, làm thêm, bảng công | 3 QT | Chuyên viên Tiếp dân, Nhân viên Lưu trữ | — | **Chưa có** |
| Payroll | Chu kỳ lương, mẫu bảng lương, phiếu lương, ứng lương | 6 QT | Nhân viên Lưu trữ, cán bộ phụ trách lương | — | **Chưa có** |
| HRM / Me / Onboard / VSS / PIT / eBHXH | Hồ sơ, cổng nhân viên, hội nhập, BHXH, thuế TNCN | 3–5 QT | Giám đốc, Nhân viên Lưu trữ, Chuyên viên Tiếp dân | Hồ sơ nhân sự | Một phần (chưa có cổng nhân viên, BHXH, thuế) |
| Meeting | Cuộc họp (239), lịch, **họp lặp lại**, báo cáo | 5 QT | Nhân viên HCTH, Nhân viên CNTT | Lịch họp | Có — **thiếu họp lặp lại** |
| Booking | Đặt phòng họp A, B | 4 QT | Nhân viên CNTT | Lịch họp (phòng họp) | Có |
| Asset | Tài sản, cấp phát, kiểm kê | 4 QT | Chuyên viên Tiếp dân, Nhân viên CNTT, Nhân viên Lưu trữ | — | **Chưa có** |
| Inside | Mạng nội bộ: tin, thông báo, sự kiện, bình chọn, sinh nhật | 4 QT | Nhân viên Tổ Tiếp dân, Nhân viên HCTH | Bảng tin | Có — **thiếu bình chọn, sự kiện, sinh nhật** |
| Square | Hỏi đáp tri thức | 4 | — | Bảng tin (Diễn đàn) | Chưa dùng |

## 3. Cơ cấu tổ chức thực tế (13 nhóm, 93 nhân sự)
| Nhóm trên Base | Mã đề xuất | Số người | Ghi chú |
|---|---|---|---|
| Ban Lãnh đạo | BGD | 3 | Giám đốc; PGĐ phụ trách QLCTXD; PGĐ phụ trách Bồi thường |
| Phòng Hành chính - Tổng hợp | HCTH | 12 (+ Tổ Tiếp dân 2) | Phụ trách: Phụ trách phòng HCTH |
| Tổ Tiếp dân | TTD (thuộc HCTH) | 2 | |
| Phòng Kế hoạch - Tài chính | KHTC | 6 | Phụ trách kế toán quản lý trực tiếp |
| Phòng Quản lý công trình xây dựng | QLCTXD | 4 | Chuyên viên phụ trách phòng quản lý trực tiếp; PGĐ phụ trách QLCTXD |
| Phòng Bồi thường và PTQĐ | BTPTQD | 1 trực tiếp + các tổ | |
| Tổ nghiệp vụ Bồi thường 1 | TOBT1 | 11 | Tổ trưởng |
| Tổ nghiệp vụ Bồi thường 2 | TOBT2 | 12 | Tổ trưởng |
| Tổ nghiệp vụ Bồi thường 3 | TOBT3 | 10 | Tổ trưởng quản lý |
| Tổ nghiệp vụ Bồi thường 4 | TOBT4 | 10 | Tổ trưởng |
| Tổ Pháp chế | TPC | 8 | Tổ trưởng quản lý trực tiếp |
| Nhóm Biệt phái (P.KT,HT&ĐT – VP Đảng ủy – UB MTTQ – BCH QS) | BP | 14 | Phụ trách HCTH quản lý |

- Danh sách chi tiết (tên đăng nhập, họ tên, chức danh, phòng/tổ, quản lý trực tiếp) đã lưu tại **`data/import/nhan-su-tu-base.csv`** (và `data/phan-cong.json`) để nhập vào hệ thống mới — tra đích danh tại đây. Thư mục `data` nằm ngoài kho công khai, không đưa vào bản phân phối mã nguồn.
- **Khác biệt so với văn bản nội bộ:** một số nhân sự trong TB 20/TB-BQLDA-HCTH (03 cán bộ) không có trên Base; Base có thêm 01 nhân viên (thư ký lịch họp, Tổ Tiếp dân). Có trường hợp tên đăng nhập trên Base không theo đúng quy ước đặt tên nội bộ. → Lấy Base làm dữ liệu gốc, Phòng HCTH rà soát lại.

## 4. Đối chiếu và danh sách cần bổ sung
| # | Chức năng Base đang dùng | Hệ thống mới hiện tại | Việc cần làm | Ưu tiên |
|---|---|---|---|---|
| 1 | Cơ cấu 13 nhóm, 93 người | Chỉ 5 phòng, ~20 người mẫu | Khởi tạo cơ cấu & tài khoản từ `nhan-su-tu-base.csv` | **Cao** |
| 2 | Quản lý trực tiếp từng người | Dùng trưởng phòng | Thêm trường "Quản lý trực tiếp" + loại người duyệt tương ứng | **Cao** |
| 3 | Request: duyệt QL trực tiếp → người duyệt do người trình tự chọn (danh sách cho trước, tùy chọn) → điều kiện theo phòng người trình → Giám đốc; duyệt song song; SLA giờ; bộ đếm `{số}/{ngày}-{tháng}-{năm}` | Có luồng nhiều bước, điều kiện theo trường, chuyển tiếp/bổ sung người duyệt | Bổ sung 4 loại người duyệt + song song + SLA + bộ đếm; nạp sẵn 11 nhóm đề xuất (Phiếu trình, Phiếu trình Công văn, Phiếu trình điểm KPI hằng tháng, Trình ký VB tới UBND, Mua sắm, Kiểm duyệt HĐ, Mua VPP, Tiếp nhận đơn, Thẩm tra đơn, Dự thảo VB trả lời đơn, Yêu cầu sửa chữa IT) | **Cao** |
| 4 | Workflow: trường dữ liệu theo từng bước (đầu vào/đầu ra, tệp bắt buộc), kiểu tiền tệ/nhiều lựa chọn/tiêu đề nhóm; trạng thái **Thất bại** với lý do cấu hình; **chuyển tiếp sang quy trình khác**; bộ đếm; theo dõi theo nhóm; mẫu in | Có bước, trường chung cho phiếu, trả về, giao việc | Nâng cấp phân hệ Quy trình; nạp sẵn 13 quy trình (2 quy trình bồi thường 21 bước, 3A/3B đơn kiến nghị, 4A tống đạt, 7 sửa chữa IT, 8 trình ký qua UBND, mua sắm, HĐ, thanh toán HĐ/hóa đơn, VPP, dự toán BT) | **Cao** |
| 5 | Wework: **công việc lặp lại** (phân công hằng tháng theo vị trí việc làm) | Chưa có | Thêm việc định kỳ (tuần/tháng) | **Cao** |
| 6 | Meeting: **cuộc họp lặp lại** (chào cờ 07:15 thứ Hai, họp cơ quan 07:30, họp cán bộ quản lý 09:00) | Chưa có (chỉ "tạo tương tự") | Thêm lịch họp lặp lại | **Cao** |
| 7 | Message: chat kênh/nhóm/cá nhân, chia sẻ tệp | Chưa có | Phân hệ Tin nhắn nội bộ (thời gian thực) | **Cao (GĐ2 sớm)** |
| 8 | Sign: ký điện tử tệp trình trên đề xuất/quy trình/văn bản | Chưa có | Ký nội bộ (ảnh chữ ký + xác thực + dấu thời gian) hoặc tích hợp MISA eSign | Trung bình (GĐ2) |
| 9 | Wework: mục tiêu, lịch biểu, tab Thảo luận/Tài liệu/Hoạt động/Báo cáo của dự án, nhập việc con từ Excel | Có dự án, Kanban, thống kê | Bổ sung | Trung bình |
| 10 | Office: văn bản nội bộ, thông báo, kho lưu trữ, quét, cây thư mục theo loại, "gửi bởi" tổ | Có đến/đi, cấp số, sổ | Bổ sung thẻ Văn bản nội bộ, kho lưu trữ | Trung bình |
| 11 | Checkin + Schedule: chấm công (khuôn mặt/web), phân ca bảo vệ, làm thêm | Chưa có | Phân hệ Chấm công – Phân ca (tích hợp máy chấm công), làm căn cứ trừ điểm đi muộn trong KPI | Trung bình (GĐ2) |
| 12 | Asset: tài sản, cấp phát, kiểm kê | Chưa có | Phân hệ Tài sản công | Trung bình (GĐ2) |
| 13 | Inside: bình chọn, sự kiện, sinh nhật, thành viên mới | Có bảng tin, thông báo, sáng kiến | Bổ sung | Thấp |
| 14 | Me: cổng nhân viên (hợp đồng, phiếu lương, tài sản, vi phạm, thâm niên) | Có trang cá nhân + hồ sơ | Trang "Cổng nhân viên" tổng hợp | Thấp |
| 15 | Payroll, VSS, PIT, eBHXH | Chưa có | GĐ3 (dữ liệu nhạy cảm, có thể giữ Base/phần mềm kế toán) | Thấp |
| 16 | Account: ủy quyền tạm thời, 2FA, lịch sử đăng nhập, quản lý thiết bị | Có phiên đăng nhập, nhật ký | Bổ sung ủy quyền duyệt khi vắng, 2FA | Trung bình |

> **Cập nhật 07/12/2026 — đã thực hiện mục 1–6:** khởi tạo 13 nhóm/93 tài khoản từ tệp nhân sự; trường "Quản lý trực tiếp"; Đề xuất có người duyệt quản lý trực tiếp / tự chọn / theo phòng, song song, SLA, bộ đếm và 12 loại theo Base; Quy trình có trường theo bước, thất bại, chuyển tiếp, bộ đếm, nhập CSV và 13 quy trình theo Base; Công việc lặp lại; Cuộc họp lặp lại (3 lịch thứ Hai có sẵn). Các điểm cần xác nhận: `05-VAN-DE-CAN-QUYET-DINH.md` mục E.

## 5. Khuyến nghị lộ trình chuyển đổi
1. **Đợt 1 (ngay):** mục 1–6 của bảng trên — để hệ thống mới chạy song song được với Base cho Phiếu trình, Quy trình bồi thường, giao việc định kỳ, lịch họp tuần.
2. **Đợt 2:** Tin nhắn nội bộ, Ký điện tử, Chấm công – Phân ca, Tài sản.
3. **Chuyển dữ liệu:** đề nghị quản trị Base xuất dữ liệu (Excel) của Workflow (hồ sơ bồi thường đang chạy), Request, Wework, Office theo chức năng xuất của Base để nhập vào hệ thống mới; chạy song song 1–2 tháng trước khi dừng Base (giấy phép Base còn hạn đến 15/12/2028).
4. **Khảo sát bổ sung bằng tài khoản quản trị:** Process (Trung tâm liên kết), HRM, Onboard, Payroll (cấu trúc mẫu bảng lương), Checkin (máy chấm công, quy tắc), cấu hình người phụ trách từng bước quy trình.

---

## Phụ lục — Ghi chép chi tiết theo ứng dụng
## Danh sách ứng dụng đơn vị đang đăng ký (25) — số người dùng/100 giấy phép, hết hạn 15/12/2028
- Wework 71 (QL: Phụ trách HCTH, Base Admin) · Workflow 71 (QL: Phụ trách HCTH) · Request 37 · Process "Trung tâm liên kết" 36 (QL: Phụ trách HCTH, Văn thư) · Sign 35 (QL: Văn thư) · Table 35 · Drive Pro "Lưu trữ" 34 (QL: Văn thư)
- Payroll 6 · Timeoff 6 (QL: Chuyên viên Tiếp dân, Giám đốc, Phụ trách HCTH, Nhân viên Lưu trữ) · HRM 5 (QL: Giám đốc, Nhân viên Lưu trữ) · Checkin 5 · Meeting 5 (QL: Nhân viên HCTH, Nhân viên CNTT) · Inside 4 · Booking 4 (QL: Nhân viên CNTT) · Asset 4 · Onboard 4 · Square 4 · Schedule 3 · VSS 3 · PIT 3 · Office "Công văn và thông báo" 2 (QL: Văn thư)
- Không giới hạn: XSpace (Không gian số), Message (Chat nhóm — đang dùng nhiều, có kênh nhóm đánh số 1..9), Account, Me (Cổng nhân viên), Drive, eBHXH (efy)
- Có tích hợp "Trợ lý GĐ" (bot trong Message).

## Account
- Menu: Cá nhân, Thông báo, Thành viên, Nhóm, TK Khách (tài khoản khách), Ứng dụng.
- Cá nhân: Tài khoản, Chỉnh sửa, Ngôn ngữ, Đổi mật khẩu, Đổi màu hiển thị, Lịch làm việc, Bảo mật 2 lớp; Tích hợp bên thứ ba; Lịch sử đăng nhập, Quản lý thiết bị, Tùy chỉnh email thông báo, Múi giờ, Giới hạn ngày nhắc nhở, **Ủy quyền tạm thời**.
- Hồ sơ: chức danh, email, SĐT, công ty, **Quản lý trực tiếp**, địa chỉ, nhóm người dùng, người báo cáo trực tiếp, học vấn, kinh nghiệm, giải thưởng.

## Wework
- Menu trái: Tổng hợp (Công việc, Công việc của tôi, Dự án & phòng ban, Departments, Thành viên); dự án nhóm theo **nhóm dự án** (BAN LÃNH ĐẠO: "Xử lý Văn bản đến"; PHÒNG HCTH: "Phòng HCTH"; CHƯA PHÂN LOẠI: "Công việc của <tên>" cá nhân); Tùy chỉnh: Video hướng dẫn.
- Trang Công việc: thẻ Công việc / Nhân viên của tôi / Bộ lọc tùy chỉnh / Đang theo dõi / **Lịch biểu** / **CV lặp lại**; lọc Giao & được giao, trạng thái, dự án, thời gian cập nhật; nhóm theo tuần.
- Khối bên phải: % hoàn thành việc được giao (65/65), Mới được giao, Mới giao đi, **MỤC TIÊU** (mục tiêu cá nhân, ngày, tiến độ), Bộ lọc tùy chỉnh, Nhân viên của tôi.
- Dự án: thẻ TỔNG QUAN / CÔNG VIỆC (dạng bảng, chọn kiểu hiển thị) / **THẢO LUẬN** / **TÀI LIỆU** / **HOẠT ĐỘNG** / **BÁO CÁO**; nhóm việc theo từng người trong phòng; cột Giao cho, Thời hạn, TG hoàn thành, Trạng thái, Tạo bởi, Kết quả.
- Chi tiết việc: liên kết **mục tiêu**, người giao, người theo dõi (+ thêm người ngoài), TG tạo/cập nhật, lịch sử hoạt động, nhãn "HOÀN THÀNH MUỘN", dự án/nhóm, ngày bắt đầu + hạn (giờ 23:59), TG hoàn thành, người thực hiện, mô tả, checklist, **liên kết**, **KẾT QUẢ CÔNG VIỆC** (cập nhật + tài liệu), công việc con (**nhập từ Excel**), bình luận. Mã việc dạng [CV-025].
- Thực tế sử dụng: Phụ trách phòng giao **việc định kỳ hằng tháng** theo bản phân công nhiệm vụ (mỗi tháng tạo lại các đầu việc "bắt đầu 01/MM"); GĐ tạo việc trong dự án "Xử lý Văn bản đến" với tên = số ký hiệu VB + liên kết Base Office.

## Workflow (13 quy trình đang dùng, theo phòng) — cấu hình lấy từ trang quy trình
- Giao diện: Nhiệm vụ của tôi / Công việc của tôi / Quản lý quy trình; danh sách quy trình nhóm theo PHÒNG; danh sách nhiệm vụ thẻ TẤT CẢ/HOÀN THÀNH/ĐANG XỬ LÝ/THẤT BẠI/QUÁ HẠN; lọc Được giao/Tạo bởi tôi/Tôi theo dõi/Nhân viên của tôi. Trang quy trình: Dạng bảng (kanban theo giai đoạn, mỗi cột "x/y NV · z Q.hạn", thời hạn giai đoạn theo giờ) / Danh sách / Xem thêm; nút Tạo nhiệm vụ; "Bộ đếm" đánh số phiếu (VD 35/30-11-2026).
- Tính năng cấu hình (khóa JSON): giai đoạn active/done/failed, chủ giai đoạn & người theo dõi giai đoạn (cả theo nhóm), **trường dữ liệu theo giai đoạn (input/output)** + trường chung, kiểu trường: text, textarea, input-editor, int, float, currency, date, datetime, select, select-m, file, filebox, title (tiêu đề nhóm); trường có điều kiện hiển thị; **lý do thất bại** cấu hình; **chuyển tiếp (forward) sang quy trình khác**; bộ đếm số phiếu; ký số theo giai đoạn; webhook; mẫu email; **mẫu in văn bản (doc template)**; in mã QR; tự lưu trữ; thời hạn tính theo lịch làm việc; quyền xem/tạo theo nhóm; cho phép tạo việc Wework từ phiếu.
- PHÒNG BT&PTQĐ:
  - (Dự án BQ-TĐ) Quy trình công tác bồi thường — 21 giai đoạn: 0 Hồ sơ vướng mắc → 1 Ban hành TB thu hồi đất → 2 Xác minh, kiểm đếm → 3 Số hóa hồ sơ pháp lý → 4 Kiểm tra bản vẽ → 5 Nhận định hồ sơ pháp lý → 7.1.1 Tổ Pháp chế kiểm tra nhận định → 7.1 P.KTHT yêu cầu xác minh → 7.2 Tổ công tác thống nhất nhận định → 8 P.KTHTĐT tham mưu UBND ký giấy xác nhận → 9 Dự thảo PA BT chi tiết → 10 Tổ Pháp chế kiểm tra dự thảo PABT,HT,TĐC → 11 P.KTHT thẩm định dự thảo → 12 Niêm yết dự thảo PACT → 13 Lấy ý kiến dự thảo → Hoàn chỉnh PABT → 14 P.KTHT thẩm định PABT → 15 QĐ phê duyệt PABT → 16 Phổ biến, niêm yết QĐ → 17 Gửi PABT → 18 Thực hiện BT,HT,TĐC → 19 Chủ tịch UBND ban hành QĐ thu hồi đất → 20 Tiếp nhận mặt bằng, bàn giao quỹ đất cho chủ đầu tư → Done / Failed (lý do: "Bảo lưu đợi chỉ thị xử lý"). ~45 người theo dõi mỗi bước.
    - Trường chung (hồ sơ hộ dân): ĐỊA CHỈ GIẢI TỎA (Số nhà, Tên đường, Khu phố 17/18/19, Phường), Số tờ, Số thửa, Thông báo thu hồi đất, Loại đất (8 loại), Một phần (m2), Toàn phần (m2), Đơn xin giải tỏa toàn phần.
    - Bước 2: trạng thái kiểm đếm (nhiều lựa chọn: điều tra xác minh, pháp lý 8 loại, tài sản 8 loại, người dân 8 tình trạng, đo đạc 8 tình trạng), ngày kiểm đếm. Bước 4: tờ cung cấp thông tin, hồ sơ pháp lý nhà đất, số/tệp TB thu hồi đất, thông báo niêm yết, biên bản xác minh, bản vẽ hiện trạng, bản vẽ chập ranh. Bước 5: phiếu trình, biên bản làm việc. Bước 7.x: biên bản nhận định, biên bản thống nhất, dự thảo giấy xác nhận. Bước 9: 3 dự thảo phương án. Bước 12: thông báo niêm yết, giấy xác nhận pháp lý nguồn gốc đất. Bước 13: biên bản tiếp xúc, tổng hợp, đối thoại, ý kiến người dân (đồng ý/không). Bước 14: văn bản đề nghị thẩm định, biên bản thẩm định. Bước 15: QĐ phê duyệt PA chi tiết, PA đã thẩm định, ngày tống đạt, biên bản tống đạt. Bước 18: số QĐ thu hồi, hồ sơ bồi thường, chứng từ chi trả, biên bản thu nhận giấy tờ, tranh chấp/thế chấp, số QĐ bố trí TĐC, trạng thái TĐC (4), biên bản bàn giao TĐC, nguyện vọng 1-3, hình thức TĐC (căn hộ/nền đất/NOXH/tự lo). Bước 19: QĐ thu hồi đất, biên bản bàn giao QĐ, biên bản vận động, QĐ cưỡng chế. Bước 20: biên bản nhận bàn giao mặt bằng, biên bản hiện trạng, hình ảnh, thông báo bàn giao, trạng thái BGMB (4), đất dôi dư, cập nhật biến động.
  - (Dự án Metro 2) Công tác bồi thường — cùng khung 20 bước (đánh số lại), Phường: Bình Quới | Thạnh Mỹ Tây.
- PHÒNG HCTH:
  - 1. Duyệt yêu cầu mua sắm (Hóa đơn): Đề xuất mua sắm đã được duyệt (8h) → Done/Failed; trường: Thuộc phòng, Nội dung thanh toán; có bộ đếm.
  - 2. Kiểm duyệt Hợp đồng mua bán: Hợp đồng mua bán đã được duyệt → Done/Failed.
  - 3A. Tiếp nhận, phân loại và giải quyết đơn kiến nghị, phản ánh: 1 Đơn đến → 2 Soạn VB xác nhận tiếp nhận đơn → 3 Phát hành VB thông báo thụ lý → 4 Tống đạt → Done/Thất bại (lý do: Không thuộc thẩm quyền xử lý của Ban); tệp bắt buộc theo bước; có 2 chuyển tiếp.
  - 3B. (như 3A, đầy đủ): 1 Nhận đơn → 2 Soạn VB xác nhận → 3 Phát hành TB thụ lý → 4 Tống đạt → 5 Dự thảo VB trả lời đơn → 6 Phát hành VB trả lời → 7 Tống đạt → Done/Thất bại; chuyển tiếp sang quy trình "4. Tống đạt VB hành chính đến hộ dân".
  - 4A. Tống đạt văn bản hành chính trực tiếp: Lập hồ sơ (tên, SĐT, địa chỉ người nhận) → Tiếp nhận văn bản → Tống đạt trực tiếp (tình trạng: đã tống đạt / chuyển bưu điện; biên bản giao nhận) → Tống đạt qua bưu điện (tình trạng; phiếu báo phát) → Tống đạt trực tiếp, niêm yết (biên bản niêm yết UBND, biên bản làm việc Phường–CBTL–khu phố, phiếu báo chuyển hoàn) → Done/Failed.
  - 7. Sửa chữa, thay thế phần mềm và trang thiết bị: Thực hiện sửa chữa/cài đặt/thay thế → Kiểm tra kết quả, bàn giao → Lưu hồ sơ, báo cáo; trường: Loại yêu cầu, Mức độ, Loại sự cố (Máy tính/Máy in/Mạng/Phần mềm/Tài khoản/Khác), Thiết bị, Mô tả, Vị trí, Chi phí dự kiến.
  - 8. Trình ký văn bản qua UBND phường: 1 Lập bìa trình ký → 2 Giao liên trình UBND → 3 Theo dõi VB tại UBND → 4 Nhận lại VB từ giao liên → 5 Trình các bộ phận liên quan & lưu → Done/Failed (lý do: UBND trả lại bổ sung; Sai nội dung; CT/PCT chưa ký); trường: tên VB, tóm tắt, văn bản, nơi chuyển đến (UBND phường, TT PTQĐ, Ban BT GPMB TP, Sở NN&MT, Phòng KTHT&ĐT, Phòng VH-XH), minh chứng theo bước.
- PHÒNG KH-TC:
  - 1. Thanh toán hóa đơn: KH-TC lên kế hoạch chi → Thực hiện chi (ủy nhiệm chi) → Done/Failed; trường: Thuộc phòng, Nội dung, Số tiền (currency), hóa đơn chứng từ; có 1 mẫu in.
  - 2. Thanh toán hợp đồng mua bán: như trên + đơn vị thụ hưởng, SĐT, số HĐ, ngày ký, giá trị HĐ, tạm ứng, đề xuất thanh toán đợt này, nội dung HĐ, ngày đến hạn thanh toán, hồ sơ/chứng từ kèm.
  - 3. Mua văn phòng phẩm: nhận đề xuất từ các tổ → thẩm định → mua sắm → giao VPP → thanh toán; Phòng/Tổ gồm cả Tổ Bồi thường 1, 2.
  - Dự toán tổng BT, HT, TĐC: Trình UBND phường → Nhận lại hồ sơ từ P.HCTH; trường: QĐ phê duyệt dự án, bảng dự toán, tờ trình, công văn, dự toán tổng, Phòng/Tổ (Tổ BT 1-4).
- Cơ cấu thực tế phát hiện thêm: Tổ Bồi thường 1–4 (thuộc P.BT&PTQĐ), Tổ Pháp chế, Tổ Công nghệ thông tin; đơn vị phối hợp ngoài: Phòng Kinh tế, Hạ tầng và Đô thị (KTHTĐT) thuộc UBND phường.

## Request (12 nhóm đề xuất) — cấu hình lấy từ trang
- Giao diện: Tất cả / Gửi đến tôi / Tôi gửi đi / Đang theo dõi; nhóm đề xuất theo danh mục; thẻ trạng thái: TẤT CẢ, ĐẾN LƯỢT DUYỆT, QUÁ HẠN, CHỜ XỬ LÝ, ĐÃ CHẤP THUẬN, ĐÃ TỪ CHỐI, ĐÃ TRẢ LẠI, ĐÃ ĐÁNH DẤU, ĐÃ LƯU NHÁP; Bộ lọc; Tạo đề xuất; dòng hiển thị: tên · nhóm · bộ đếm · các trường tóm tắt · ngày · người tạo · kết quả.
- Loại người duyệt: **direct_manager** (quản lý trực tiếp khai báo ở Account), **fixed_approvers** (cố định), **flexible_approver** (người tạo tự chọn từ danh sách cho trước, có thể tùy chọn/bắt buộc), **conditional_approver** (điều kiện theo phòng người tạo `creator_team in` hoặc theo giá trị trường `custom_x greater/not_greater`); mỗi bước có **SLA (giờ)** và kiểu **tuần tự/song song**; người theo dõi mặc định + theo điều kiện; **bộ đếm** `{counter}/{day}-{month}-{year}`; **ký số** trên đề xuất (sign_enable, người đề xuất ký, khóa tệp).
- Kiểu trường: text, input-editor (soạn thảo định dạng), int, currency, date, select, filebox.
- Danh mục & cấu hình:
  - QUAN TRỌNG: Đề xuất trực tiếp; Kiểm duyệt Hợp đồng (QL trực tiếp → Nhân viên kế toán [chọn 1/3] → Phòng phối hợp [tùy chọn] → Giám đốc; ký số).
  - BAN QLDA: **Phiếu trình** (Về việc, Tóm tắt nội dung cần trình, Ý kiến đề xuất của người trình, Phòng ban HCTH/KHTC/QLCT/BT; duyệt: QL trực tiếp → Phòng phối hợp [tùy chọn, 8 người] → PGĐ theo điều kiện phòng người tạo → Giám đốc; ký số; lưu ý "không dùng để trình hồ sơ pháp lý trong quy trình Bồi thường"); **Phiếu trình Công văn** (như trên + Nhân viên phòng phối hợp); **Phiếu trình điểm KPI hằng tháng** (Số điểm, Thời gian; QL trực tiếp duyệt; ký số; NV tải file điểm từ hệ thống chấm điểm và đính kèm); **Trình ký văn bản tới UBND phường** (Tên VB, Tóm tắt, Văn bản).
  - MUA SẮM VPP: Mua văn phòng phẩm (Phòng/Tổ, Nội dung, File danh sách VPP; QL trực tiếp → Quản lý VPP của Ban).
  - P.BT&PTQĐ: Thẩm tra, xác minh đơn kiến nghị, phản ánh (Đơn của Ông/Bà, Địa chỉ, Tóm tắt, File; Ban Giám đốc duyệt).
  - P.HCTH: Dự thảo VB trả lời đơn (Họ tên công dân, Địa chỉ, File; QL phòng HCTH 16h → Ban Giám đốc 16h); **Mua sắm** (Số tiền dự trù (currency), Về việc, Tóm tắt, Ý kiến đề xuất, Phòng ban; QL trực tiếp → Duyệt phối hợp HCTH–KHTC **song song** → Giám đốc; ký số); Tiếp nhận đơn kiến nghị, phản ánh (QL trực tiếp → Phòng phối hợp → Giám đốc; ký số); **Yêu cầu sửa chữa IT** (Loại yêu cầu, Mức độ, Loại sự cố, Thiết bị, Mô tả, Vị trí, Chi phí dự kiến; QL trực tiếp → Kiểm tra, đánh giá → điều kiện theo chi phí dự kiến (> ngưỡng → 2 người)).
- Khối lượng: Phiếu trình ~230 phiếu, Phiếu trình Công văn ~341 phiếu, Mua sắm ~53 (đến 12/2026).

## Office (Văn bản) — do Văn thư quản lý
- Menu: Trang chủ, Đang theo dõi, Chờ tôi duyệt; CÁ NHÂN: Yêu thích, Tạo bởi tôi, **Duyệt cấp số văn bản**; KHO LƯU TRỮ: Văn thư; LOẠI VĂN BẢN (22): Báo cáo, Biên bản, Công văn đi, Đề án, Giấy mời, Giấy thôi trả lương, Giấy ủy quyền, Hợp đồng, Hợp đồng lao động, Hợp đồng thử việc, Hướng dẫn, Kế hoạch, Lệnh khởi công, Phiếu chuyển, Phụ lục hợp đồng, Phương án, Quy chế, Quy định, Quyết định, Quyết định nhân sự, Thông báo, Tờ trình, Văn bản đến; CÂY THƯ MỤC theo loại (gồm Giấy giới thiệu, HĐ khoán, HĐ viên chức, Thông báo – Tổ đánh giá…); GỬI BỞI: Ban Lãnh đạo, Ban QLDA, Nhóm Biệt phái qua P.KT,HT&ĐT – VP Đảng ủy – UB MTTQ, Phòng BT&PTQĐ, P.HCTH, P.KH-TC, P.QLCTXD, **Tổ nghiệp vụ Bồi thường 1–4**, **Tổ Pháp chế**, **Tổ Tiếp dân**; ĐÃ LƯU: Hết hạn, Không thông qua, Cất giữ, Đã tạm xóa.
- Thao tác: Xuất văn bản, **Quét văn bản**, Tạo văn bản; thẻ: Tất cả / Thông báo / Văn bản đến / Văn bản đi / **Văn bản nội bộ**; bảng cột: Mã số văn bản (dãy số chung theo năm, VD 1720/2026), Tên văn bản (số ký hiệu + trích yếu), Trạng thái (Đã ban hành), Tệp, Kiểu, Ngày ban hành, Loại, Nhóm nội dung, Kho lưu trữ; cột tùy chỉnh, bộ lọc & sắp xếp.
- Văn bản đến được GĐ chuyển thành công việc trong Wework (dự án "Xử lý Văn bản đến", kèm liên kết văn bản Office).

## Process (Trung tâm liên kết) — tài khoản khảo sát không có quyền xem.
## Table (Dữ liệu hợp nhất) — chưa tạo bảng nào.
## Sign (Chữ ký điện tử) — 35 người
- Menu: Trang chủ, Chữ ký của tôi, Báo cáo, Thiết lập; thư mục cá nhân/chung; Văn bản: Quản lý văn bản, Trình ký văn bản.
- Lọc vai trò: Tôi đã tạo, Đang chờ tôi ký, Đến lượt tôi ký, Chờ tôi xác nhận, Đến lượt tôi xác nhận, Đã ký, Đã xác nhận, Đã từ chối, Đã vô hiệu, Tôi theo dõi; trạng thái: Chờ ký/Hoàn thành/Đã từ chối/Đã vô hiệu; **nơi ký**: Base Sign, Office, Request, Workflow, HRM (ký trên tệp của đề xuất/phiếu quy trình — VD tệp request.*.docx từ Phiếu trình).
## Drive Pro (Lưu trữ) — Drive của tôi (100 MB), Drive dùng chung, Được chia sẻ, Thùng rác, Cài đặt.

## Timeoff — chỉ dùng 3 loại: Nghỉ phép năm; **Đi họp công tác bên ngoài cơ quan** (nhóm "Làm việc ngoài văn phòng"); Nghỉ phép ngày không lương.
- Trang chủ/Tổng quan; Danh sách đề xuất / Lịch biểu; ô số dư: Số ngày phép (10.00), Số đề xuất đã duyệt trong tháng, Nghỉ phép năm, **Nghỉ bù**; lọc vai trò (Gửi đến tôi, Gửi đi bởi tôi, **Xác nhận bởi tôi**, Đang theo dõi), trạng thái (Đến lượt duyệt, Quá hạn duyệt, Đang chờ, Đã phê duyệt, Từ chối, Hủy), loại cảnh báo (đã/chờ xác nhận), đánh dấu, người tạo, ngày tạo/bắt đầu/kết thúc, nhóm; đơn theo khung giờ (VD 8:00–11:30).
## Checkin — chấm công thực tế: lịch tháng giờ VÀO/RA mỗi ngày; **Faces** (nhận diện khuôn mặt); **Tự đề xuất chấm công**; Chấm công trên web; Phê duyệt; Đề xuất nghỉ.
## Meeting — 239 cuộc họp; menu Cuộc họp / Lịch / **Cuộc họp lặp lại** / Quản lý / Báo cáo; thống kê sắp diễn ra / chờ hành động / tạo bởi tôi; lịch cố định hằng tuần: **07:15 Thứ Hai Chào cờ đầu tuần (~90 người)**, 07:30 Họp cơ quan đầu tuần, 09:00 Họp cán bộ quản lý; họp phòng HCTH; họp dự án Metro 2; họp chi bộ/tổ đảng. Thư ký tạo lịch: Nhân viên Tổ Tiếp dân (NV HCTH).
- Quy mô thực tế: ~90 người dùng (nhiều "Nhân viên BT" thuộc các Tổ bồi thường); PGĐ phụ trách QLCTXD (theo lịch họp).

## Inside — Trang chủ, Tin tức nội bộ, Thông báo, Sự kiện, Báo cáo, Tùy chỉnh; Công ty: Thư từ CEO, Giá trị cốt lõi, Nguyên tắc làm việc; Kênh, Thành viên; Cá nhân: Phê duyệt, Bài viết đã lưu, Tìm kiếm; loại bài: Chia sẻ, Cập nhật nhanh, Thông báo, **Bình chọn**, **Sự kiện**; khối "Mới gia nhập", "**Sinh nhật sắp tới**"; "Xem bởi n thành viên".
## Square — Câu hỏi, Tri thức, Thư viện, Bảng xếp hạng, Chủ đề; chưa có câu hỏi nào (không dùng).
## Booking — tài nguyên: Phòng họp A, Phòng họp B; Mục đích; Báo cáo; Đăng ký của tôi / Theo dõi / Gửi cho tôi / Tất cả; xem Lịch / Danh sách.
## Asset — Tài sản của tôi / Đề xuất / Giao việc / Kiểm kê; lọc loại tài sản, địa điểm, trạng thái (đang chuyển dữ liệu từ bản cũ).
## Payroll — Chu kỳ lương (theo tháng T05–T12/2026), Mẫu bảng lương, Đề xuất ứng lương, Thông báo; Phiếu lương của tôi; nhập bảng lương từ Excel. (Không ghi số liệu lương.)
## Schedule — Phân ca (lịch làm việc Bảo vệ, ca mẫu kéo thả, ca mở cho nhân sự chọn), Xin nghỉ, Làm thêm, Chấm công, Thay đổi ca, Duyệt bảng công; công chuẩn, giờ chuẩn, giờ làm thêm.
## Me (Cổng nhân viên) — Trang chủ, Cá nhân, Sự nghiệp, Bảng lương, Thành tựu, Chính sách, Bảng tin, Công ty, Ứng dụng; Việc cần làm, Nghiệp vụ, Phản hồi, Hợp đồng, Lịch làm việc, Tài sản, Văn bản, Công cụ; mã NV dạng BQ000xx; thâm niên; quản lý của tôi; hợp đồng hiện tại; vi phạm (quy định làm việc, chính sách tài sản, Base Case); cống hiến & thành tựu.
## XSpace / Message — không gian làm việc hợp nhất quanh Tin nhắn (Lịch, Drive Pro, Danh bạ, Request, Wework, Checkin, Workflow); kênh chat đánh số: 1. Ban QLDA, 2. Cán bộ quản lý, 3. Lịch – Giấy mời, 4. Báo cáo giao nhận hồ sơ P.KTHT, 7. Số liệu Base, 8. P.HCTH, 9. Tổ CNTT, "Duyệt – Công văn ký số 2026"; tin nhắn cá nhân; chia sẻ tệp; bot "Trợ lý GĐ".
## Drive — Favorites, Drives, My private files; thư mục, tải lên; lọc Hình ảnh, Mới tạo, Mới xem.
## Không có quyền khảo sát: Process, HRM (chuyển về Me), Onboard, VSS, PIT, eBHXH.
