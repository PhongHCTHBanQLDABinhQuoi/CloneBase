# KHẢO SÁT VÀ PHÂN TÍCH CÁC PHÂN HỆ BASE.VN

**Giai đoạn 1 – Dự án xây dựng Hệ thống quản trị nội bộ Ban Quản lý dự án đầu tư xây dựng phường Bình Quới (TP. Hồ Chí Minh)**

| Thông tin | Nội dung |
|---|---|
| Mã tài liệu | 01-KHAO-SAT-PHAN-TICH |
| Phiên bản | 0.1 – Dự thảo phục vụ đối chiếu với tài khoản Base thực tế |
| Ngày lập | 07/12/2026 |
| Người lập | Business Analyst (nhóm dự án) |
| Tài liệu kèm theo | `01-BANG-KIEM-KE-CHUC-NANG.csv` (bảng kiểm kê chức năng, cùng nội dung Mục 5) |
| Đối tượng sử dụng | Ban Giám đốc, Phòng HCTH (đầu mối quản trị Base hiện nay), nhóm phát triển |

> **LƯU Ý BẮT BUỘC ĐỌC TRƯỚC**
>
> 1. Tài liệu này được lập dựa trên **(a) thông tin công khai** của Base.vn (trang giới thiệu sản phẩm `base.vn/app/...`, `base.vn/platform/...` và trung tâm trợ giúp công khai `help.base.vn`, bản tiếng Việt và tiếng Anh) và **(b) văn bản nội bộ** của đơn vị (văn bản phân công nhiệm vụ quản trị Base; Quy chế chấm điểm, xếp loại theo hiệu quả công việc – QĐ 09/QĐ-BQLDA-HCTH; quy trình chuẩn xử lý nhiệm vụ). Nhóm khảo sát **không đăng nhập** vào bất kỳ tài khoản Base nào.
> 2. Nội dung mô tả về Base được **diễn đạt lại ngắn gọn**, không sao chép nguyên văn. Nhiều chi tiết giao diện và thao tác không có trong nguồn công khai, được đánh dấu **[SL] – suy luận**. Toàn bộ nội dung phải được **đối chiếu với tài khoản Base thực tế của đơn vị** (ảnh chụp màn hình, quay video thao tác, xuất cấu hình) để bổ sung và hiệu chỉnh – danh sách cần cung cấp tại **Mục 7**.
> 3. Hệ thống mới được xây dựng **độc lập**: không sử dụng mã nguồn, thương hiệu, giao diện nhận diện hay dữ liệu của Base.vn. Tên "Base …" trong tài liệu chỉ dùng để gọi tên đối tượng khảo sát. Nếu cần chuyển dữ liệu cũ, đơn vị tự xuất dữ liệu của mình theo chức năng xuất mà Base cung cấp cho khách hàng.
> 4. Base.vn đang trong quá trình đổi tên/tái cấu trúc sản phẩm: trang chủ hiện giới thiệu các ứng dụng Task, Project, Chat, Townhall, E-Office, E-Sign, HRIS, Timesheet…, trong khi trung tâm trợ giúp vẫn dùng tên Wework, Message, Inside, Office, Sign, HRM, Timeoff… Văn bản nội bộ của đơn vị dùng tên cũ, nên **giao diện đơn vị đang dùng có thể là phiên bản cũ** – cần xác nhận (xem Mục 2.4).

**Ký hiệu nguồn dùng trong tài liệu**

| Ký hiệu | Ý nghĩa |
|---|---|
| **[CK]** | Có trong nguồn công khai của Base (trang sản phẩm hoặc bài hướng dẫn công khai) – đã diễn đạt lại |
| **[NB]** | Có trong văn bản nội bộ của đơn vị |
| **[SL]** | Suy luận của BA (không thấy trong nguồn công khai), cần xác nhận trên tài khoản thực tế |

---

## 1. MỞ ĐẦU

### 1.1. Mục đích

- Nhận diện đầy đủ các phân hệ Base đơn vị đang sử dụng và các phân hệ Base phổ biến khác, làm cơ sở xác định phạm vi hệ thống thay thế.
- Phân tích từng phân hệ theo 10 khía cạnh: tên; chức năng chính; chức năng con; giao diện; cách thao tác; luồng xử lý dữ liệu; vai trò và quyền; liên kết với phân hệ khác; thông báo và tự động hóa; báo cáo và dữ liệu đầu ra.
- Ánh xạ sang các phân hệ của hệ thống mới, xác định mức độ ưu tiên và trạng thái triển khai (GĐ1/GĐ2/GĐ3) đến cấp chức năng con.
- Phát hiện các nghiệp vụ đặc thù của Ban QLDA mà Base không đáp ứng hoặc đáp ứng chưa sát (văn thư, tiếp công dân, dự án ĐTXD, bồi thường GPMB, lưu trữ…).

### 1.2. Phạm vi khảo sát

| Nhóm | Phân hệ | Ghi chú |
|---|---|---|
| **A – Đã có bằng chứng đơn vị đang dùng [NB]** | Base Account, Base Wework, Base Request, Base Workflow, Base Timeoff, Base HRM, Base Inside, Base Square | Phân tích đầy đủ 10 khía cạnh (Mục 3.1 – 3.8) |
| **B – Phổ biến, CHƯA XÁC NHẬN đơn vị có dùng** | Base Message, Base Office (E-Office), Base Meeting, Base Booking, Base Drive, Base Goal, Base Review, Base Checkin, Base Schedule, Base Timesheet/Overtime, Base Payroll, Base E-Hiring/Onboard, Base Sign (E-Sign), Base Asset, Base Finance, Base Expense, Base Table, Base Service | Phân tích dạng rút gọn 10 khía cạnh (Mục 3.9 – 3.20). Đã xác minh có thật qua thư mục hướng dẫn công khai và/hoặc trang sản phẩm |
| **Ngoài phạm vi** | Nhóm CRM (Sales, Lead, Prospect, Customer 360, Commerce, Inventory, Contract), nhóm AI & Agents, ESOP, Fieldwork, AdManager… | Không phù hợp mô hình đơn vị sự nghiệp công lập; chỉ liệt kê để biết |
| **Không xác minh được** | "Base Insight" | Không tìm thấy trang sản phẩm hay thư mục hướng dẫn công khai mang tên này; không đưa vào phân tích. Nếu đơn vị có dùng, đề nghị cung cấp ảnh chụp màn hình |

### 1.3. Nguồn thông tin

| STT | Nguồn | Nội dung khai thác |
|---|---|---|
| 1 | Văn bản phân công nhiệm vụ quản trị Base của đơn vị [NB] | Danh sách phân hệ đang dùng; nhiệm vụ quản trị tài khoản, phân quyền, cơ cấu tổ chức, số hóa quy trình, biểu mẫu báo cáo tự động |
| 2 | Quy chế chấm điểm, xếp loại theo hiệu quả công việc – QĐ 09/QĐ-BQLDA-HCTH [NB] | Nộp đơn nghỉ trên Base Timeoff; loại đề xuất "Đi họp công tác bên ngoài cơ quan"; đánh giá tháng/quý dựa trên dữ liệu Base; Mẫu 1A/1B |
| 3 | Quy trình chuẩn xử lý nhiệm vụ [NB] | Nhận nhiệm vụ trên Base → Thực hiện → Tham mưu, dự thảo văn bản → Trình, ban hành → Cập nhật kết quả, hoàn thành trên Base |
| 4 | Trung tâm trợ giúp công khai `help.base.vn` – danh mục "Hướng dẫn sử dụng Base (VN)" và "Base (EN)" [CK] | Mục lục tính năng và tiêu đề bài hướng dẫn của: Account/Account 2.0, Wework, Request, Workflow, Timeoff, HRM, Inside, Square, Office, Message, Meeting, Booking, Drive, Goal, Checkin, Schedule, Sign, Table, Service, Asset, Finance, E-Hiring… |
| 5 | Trang sản phẩm công khai `base.vn/app/...` và `base.vn/platform/work`, `/platform/hrm` [CK] | Mô tả tính năng phiên bản hiện hành: Task, Request, Workflow, Project, E-Office, E-Sign, Meeting, Booking, Square, Townhall, Chat, Goal, Review, HRIS, Timesheet, Payroll, E-Hiring, Workforce, Expense… |
| 6 | Sơ đồ trang `base.vn/sitemap.xml` [CK] | Xác minh danh sách ứng dụng đang được giới thiệu |

Danh sách đường dẫn chi tiết tại **Phụ lục A**.

### 1.4. Phương pháp

1. **Nghiên cứu tài liệu công khai**: đọc mục lục tính năng, tiêu đề và tóm tắt bài hướng dẫn của từng phân hệ; đọc trang giới thiệu sản phẩm. Chỉ ghi nhận tính năng khi có trong nguồn; phần còn lại đánh dấu [SL].
2. **Đối chiếu văn bản nội bộ**: xác định phân hệ đang dùng, cách đơn vị đang dùng (quy trình chuẩn, chấm điểm KPI, nghỉ phép, đề xuất đi họp).
3. **Phân rã chức năng 3 cấp**: Phân hệ → Chức năng → Chức năng con.
4. **Phân tích 10 khía cạnh** cho mỗi phân hệ.
5. **Ánh xạ** sang 11 phân hệ GĐ1 của hệ thống mới (M01 – M11) và các phân hệ GĐ2/GĐ3; đánh giá **mức độ ưu tiên** theo tác động tới quy trình lõi của đơn vị.
6. **Lập danh mục thông tin cần xác nhận** (ảnh chụp, cấu hình, số liệu) để hoàn thiện phiên bản 1.0.

### 1.5. Quy ước vai trò

| Ký hiệu | Vai trò | Tương đương trong Base [CK] |
|---|---|---|
| QTHT | Quản trị hệ thống (người được giao phụ trách Base quản trị hiện nay) | Owner (Chủ hệ thống), System Admin, App Admin |
| BGĐ | Ban Giám đốc: Giám đốc và 03 Phó Giám đốc | Thành viên có quyền quản lý/duyệt |
| Giám đốc | Giám đốc Ban (cấp duyệt cuối) | — |
| TP | Trưởng phòng / Phụ trách phòng (kể cả cấp phó được giao) | Quản lý trực tiếp, quản lý phòng ban/dự án |
| VC | Viên chức, người lao động – mọi người dùng | Member (thành viên) |
| VT | Văn thư (Phòng HCTH) | Người quản lý sổ văn bản (Base Office) |
| CBNS | Cán bộ tổ chức – nhân sự (Phòng HCTH) | App Admin HRM/Timeoff |
| HCTH | Cán bộ Phòng HCTH được giao tổng hợp (lịch, bảng tin, thi đua – KPI) | — |
| KT | Kế toán (Phòng KH-TC) | — |
| Vai trò theo ngữ cảnh | Người giao việc, Người chủ trì, Người phối hợp, Người theo dõi, Người duyệt, Chủ quy trình, Người xử lý bước, Chủ trì/Thư ký cuộc họp, Quản lý dự án/nhóm | Assigner, Assignee, Follower, Approver, Workflow owner, Stage worker… |

### 1.6. Quy ước mức độ ưu tiên và trạng thái triển khai

| Mức độ ưu tiên | Tiêu chí |
|---|---|
| **Cao** | Phục vụ trực tiếp quy trình lõi "Nhận nhiệm vụ → Thực hiện → Trình, ban hành → Cập nhật kết quả", chấm điểm KPI, nghỉ phép, hoặc yêu cầu an toàn – bảo mật; thiếu thì không thể thay thế Base |
| **Trung bình** | Tăng hiệu quả rõ rệt nhưng có cách làm thay thế tạm thời |
| **Thấp** | Tiện ích bổ trợ, tần suất dùng thấp hoặc ít phù hợp quy mô 30–50 người |

| Trạng thái | Ý nghĩa |
|---|---|
| **GĐ1 – Đã xây dựng** | Chức năng đã có trong mã nguồn (đối chiếu ngày 07/12/2026); cần nghiệm thu theo kịch bản kiểm thử trước khi vận hành chính thức |
| **GĐ1 – Xây dựng một phần (…)** | Mã nguồn mới có một phần chức năng; ghi chú trong ngoặc nêu phần đã có và phần còn thiếu (phần còn thiếu đưa vào GĐ2/GĐ3) |
| **GĐ2 – Kế hoạch** | Chưa có trong mã nguồn; chức năng cần thiết, triển khai sau khi GĐ1 vận hành ổn định |
| **GĐ3 – Kế hoạch** | Chưa có trong mã nguồn; chức năng mở rộng, phụ thuộc hạ tầng, kinh phí, tích hợp bên ngoài hoặc hướng dẫn pháp lý |

---

## 2. HIỆN TRẠNG SỬ DỤNG BASE TẠI ĐƠN VỊ

### 2.1. Bằng chứng các phân hệ đang dùng

| Phân hệ Base | Bằng chứng từ văn bản nội bộ [NB] | Mức xác nhận |
|---|---|---|
| Base Account | Người phụ trách Base quản trị: tài khoản admin, phân quyền, cơ cấu tổ chức, sơ đồ phòng ban, vị trí việc làm | Đã xác nhận |
| Base Workflow | Nhiệm vụ "số hóa quy trình lên Base Workflow" | Đã xác nhận (chưa rõ đã số hóa những quy trình nào) |
| Base Request | Nhiệm vụ "số hóa quy trình lên Base Request"; quy chế KPI nêu loại đề xuất "Đi họp công tác bên ngoài cơ quan" (Tạo đề xuất → chọn loại → điền → Lưu) | Đã xác nhận (cần xác nhận loại "Đi họp…" nằm ở Request hay Timeoff – xem ghi chú dưới) |
| Base Wework | Chương trình, kế hoạch công tác và tiến độ; quy trình chuẩn "Nhận nhiệm vụ trên Base… Cập nhật kết quả, hoàn thành trên Base"; đánh giá xếp loại tháng/quý dựa trên dữ liệu Base | Đã xác nhận |
| Base Timeoff | Quy chế KPI: nghỉ phép nộp đơn trên Base Timeoff | Đã xác nhận |
| Base HRM | Văn bản phân công nêu tên phân hệ | Đã xác nhận (chưa rõ mức độ khai thác: hồ sơ, hợp đồng, lương…) |
| Base Inside | Văn bản phân công nêu tên phân hệ | Đã xác nhận |
| Base Square | Văn bản phân công nêu tên phân hệ | Đã xác nhận |
| "Biểu mẫu thống kê báo cáo tự động" | Văn bản phân công | Chưa xác định thuộc phân hệ nào (báo cáo sẵn của từng ứng dụng, Base Table, hay bảng tính ngoài) [SL] |

> **Ghi chú về loại "Đi họp công tác bên ngoài cơ quan"**: trong Base, cả Base Request và Base Timeoff đều dùng thuật ngữ "nhóm đề xuất" và thao tác "Tạo đề xuất" [CK] (Timeoff có "nhóm đề xuất nghỉ phép/vắng mặt"). Vì vậy loại đề xuất này có thể đang cấu hình ở Timeoff (dạng vắng mặt) hoặc ở Request. Hệ thống mới đặt chức năng này trong **M04 – Nghỉ phép & vắng mặt** (GĐ1) để lịch vắng mặt và dữ liệu chấm điểm KPI dùng chung một nguồn.

### 2.2. Quy trình nghiệp vụ lõi đang vận hành trên Base [NB]

```
 Lãnh đạo Ban / Trưởng phòng                Viên chức (người chủ trì)                Văn thư / Lãnh đạo
 ─────────────────────────────               ───────────────────────────              ─────────────────────
 (1) Giao nhiệm vụ trên Base Wework  ──►  (2) Nhận nhiệm vụ trên Base
                                             (3) Thực hiện
                                             (4) Tham mưu, dự thảo văn bản   ──►  (5) Trình ký, ban hành
                                                                                       (hệ thống thực hiện: CHƯA RÕ)
                                             (6) Cập nhật kết quả, hoàn thành ◄──
                                                 trên Base Wework
 (7) Dữ liệu tháng/quý (số lượng, tiến độ, chất lượng) ──► Chấm điểm, xếp loại theo QĐ 09
```

**Nhận xét của BA**

- Bước (5) "Trình, ban hành" không được nêu là thực hiện trên Base; có thể đang làm trên giấy, trên phần mềm quản lý văn bản dùng chung của địa phương hoặc trên Base Office [SL] – **cần xác nhận**. Hệ thống mới khép kín bước này bằng **M07 – Văn bản – văn thư** liên kết hai chiều với **M02 – Công việc**.
- Bước (7) hiện dựa trên dữ liệu Base nhưng tính toán điểm theo QĐ 09 nhiều khả năng làm thủ công trên bảng tính [SL]. Hệ thống mới tự động hóa trong **M11 – Đánh giá xếp loại KPI**.
- Base Wework cho phép giao một việc cho nhiều người thực hiện [CK]; quy trình của đơn vị yêu cầu xác định rõ **một người chủ trì** – hệ thống mới thiết kế theo yêu cầu này.

### 2.3. Danh mục phân hệ Base phổ biến khác – CHƯA XÁC NHẬN ĐƠN VỊ CÓ DÙNG

Tất cả phân hệ dưới đây **đã xác minh có thật** qua thư mục hướng dẫn công khai trên `help.base.vn` và/hoặc trang sản phẩm `base.vn/app/...`; trạng thái sử dụng tại đơn vị đều là **"Chưa xác nhận đơn vị có dùng"**.

| Phân hệ Base | Mô tả ngắn (diễn đạt lại) [CK] | Nguồn xác minh | Tình trạng tại đơn vị | Ánh xạ hệ thống mới |
|---|---|---|---|---|
| Base Message (trang chủ hiện giới thiệu Base Chat) | Nhắn tin nội bộ, nhóm/kênh chat, chia sẻ tệp, ghim tin, tắt thông báo | Thư mục hướng dẫn VN/EN; `/app/chat` | Chưa xác nhận đơn vị có dùng | Tin nhắn – GĐ2 |
| Base Office (bản mới: E-Office) | Văn bản đến, đi, nội bộ; loại văn bản; mã/bộ đếm số; duyệt văn bản có SLA; kho lưu trữ; tích hợp Wework | Thư mục VN/EN; `/app/eoffice` | Chưa xác nhận đơn vị có dùng | M07 Văn bản – văn thư – GĐ1 |
| Base Meeting | Tạo cuộc họp, chương trình họp, mời thành viên/khách, xác nhận tham dự, ghi chú chung/cá nhân, liên kết đặt phòng | Thư mục VN; `/app/meeting` | Chưa xác nhận đơn vị có dùng | M08 Lịch họp – GĐ1 |
| Base Booking | Đặt phòng họp, xe, thiết bị; duyệt; chống trùng; lịch dùng chung | Thư mục VN; `/app/booking` | Chưa xác nhận đơn vị có dùng | M08 (phòng họp GĐ1; xe, thiết bị GĐ2–GĐ3) |
| Base Drive | Kho tài liệu: tạo Drive, thư mục, tải lên, đổi tên, phân quyền truy cập/tải lên | Thư mục VN | Chưa xác nhận đơn vị có dùng | M10 Tài liệu – GĐ1 |
| Base Goal | Quản trị mục tiêu theo chu kỳ (công ty – nhóm – cá nhân), metric và công thức | Thư mục VN; `/app/goal` | Chưa xác nhận đơn vị có dùng | M11 (phần OKR: GĐ3) |
| Base Review | Đánh giá hiệu suất/năng lực theo chu kỳ; tự đánh giá, quản lý, đồng cấp | Thư mục VN; `/app/review` | Chưa xác nhận đơn vị có dùng | M11 Đánh giá KPI – GĐ1 (điều chỉnh theo QĐ 09) |
| Base Checkin | Chấm công qua máy chấm công, di động; tự khai báo bổ sung công | Thư mục VN | Chưa xác nhận đơn vị có dùng | Chấm công – GĐ2 |
| Base Schedule | Lịch làm việc theo ca, ca mẫu, phân ca, chu kỳ tính công | Thư mục VN | Chưa xác nhận đơn vị có dùng | Chấm công – GĐ3 |
| Base Timesheet / Overtime | Bảng công, làm thêm giờ | Thư mục VN; `/app/timesheet` | Chưa xác nhận đơn vị có dùng | Chấm công – GĐ2 |
| Base Payroll | Tính lương theo công thức, duyệt bảng lương, phiếu lương | Thư mục VN; `/app/payroll` | Chưa xác nhận đơn vị có dùng | Lương – GĐ3 |
| Base E-Hiring / Onboard | Tuyển dụng (vị trí, ứng viên, phỏng vấn, đánh giá), hội nhập | Thư mục VN/EN; `/app/e-hiring` | Chưa xác nhận đơn vị có dùng | Tuyển dụng – GĐ3 |
| Base Sign (bản mới: E-Sign) | Chữ ký điện tử nội bộ; tích hợp chữ ký số của các nhà cung cấp dịch vụ chứng thực; ký trên Request/Workflow | Thư mục VN; `/app/esign` | Chưa xác nhận đơn vị có dùng | Ký số – GĐ2/GĐ3 |
| Base Asset | Tài sản: loại, địa điểm, nhà cung cấp, nhãn, trạng thái, mã QR | Thư mục VN | Chưa xác nhận đơn vị có dùng | Tài sản công – GĐ2 |
| Base Finance | Quản trị tài chính – kế toán: hệ thống tài khoản, kỳ kế toán, luồng duyệt thanh toán/tạm ứng | Thư mục VN; `/app/finance` | Chưa xác nhận đơn vị có dùng | GĐ3 (đơn vị nhiều khả năng dùng phần mềm kế toán HCSN riêng [SL]) |
| Base Expense | Kế hoạch chi, đề nghị thanh toán, tạm ứng, kiểm soát ngân sách | `/app/expense`; thư mục VN | Chưa xác nhận đơn vị có dùng | GĐ3 |
| Base Table | Bảng dữ liệu dùng chung, làm nguồn cho trường dữ liệu của Workflow/Request | Thư mục VN | Chưa xác nhận đơn vị có dùng | GĐ3 |
| Base Service | Thiết kế quy trình dịch vụ bằng các khối (bước, duyệt, điều kiện, biểu mẫu công khai) | Thư mục VN | Chưa xác nhận đơn vị có dùng | GĐ3 |
| Các tên khác có trong danh mục hướng dẫn | Base Knowledge, Process, Xspace, Hourly, PIT, VSS, Reward, Case, Income, BankFeeds, Run, Referral, Test; trên trang chủ: Townhall, Docs, Project, BPM, Live, Media, Social, Work Rules, Academy, Workforce, Career, Interview | `help.base.vn/support/solutions`; `base.vn` | Chưa xác nhận đơn vị có dùng | Không phân tích sâu ở giai đoạn này |

### 2.4. Ghi nhận về việc đổi tên, hợp nhất sản phẩm của Base

Trang sản phẩm hiện hành và trung tâm trợ giúp dùng hai bộ tên khác nhau. Bảng dưới đây là **đối chiếu tham khảo**; các trang sản phẩm mới **không ghi rõ** là phiên bản kế tiếp của sản phẩm cũ, vì vậy cột "Tương ứng" là **[SL]**.

| Tên trong văn bản nội bộ / trợ giúp | Tên trên trang sản phẩm hiện hành | Mức chắc chắn |
|---|---|---|
| Base Wework | Base Task (quản lý công việc), Base Project (dự án, Gantt) | [SL] |
| Base Inside | Base Townhall (truyền thông nội bộ) | [SL] |
| Base Message | Base Chat | [SL] |
| Base Office | Base E-Office | [SL] – nội dung tương đồng (văn bản đến/đi, sổ, lưu trữ) |
| Base Sign | Base E-Sign | [SL] |
| Base HRM | Base HRIS (hồ sơ), Base Workforce (cơ cấu tổ chức, vị trí) | [SL] |
| Base Timeoff, Checkin, Schedule, Overtime | Các "dịch vụ" Timeoff/Checkin/Schedule/Overtime bên trong Base Timesheet [CK] | [CK] |

**Hệ quả**: các mô tả giao diện trong tài liệu ưu tiên theo bài hướng dẫn (phiên bản cũ), vì phù hợp với tên gọi đơn vị đang dùng. Cần ảnh chụp màn hình thực tế để chốt.

---

## 3. PHÂN TÍCH CHI TIẾT TỪNG PHÂN HỆ

### 3.1. Base Account → M01 Quản trị hệ thống

**(1) Tên phân hệ**: Base Account (trợ giúp có thêm nhóm bài "Account 2.0") – ứng dụng quản trị tài khoản dùng chung cho toàn bộ hệ sinh thái Base. Đơn vị dùng để quản lý tài khoản admin, phân quyền, cơ cấu tổ chức, sơ đồ phòng ban, vị trí việc làm [NB].

**(2) Chức năng chính** [CK]

- Quản lý tài khoản người dùng trong tổ chức (tạo, sửa, vô hiệu hóa, đặt lại mật khẩu).
- Phân quyền quản trị: Chủ hệ thống (Owner), quản trị hệ thống, quản trị từng ứng dụng (App Admin); cấp quyền truy cập từng ứng dụng cho từng tài khoản.
- Nhóm người dùng, quản lý trực tiếp của từng tài khoản.
- Bảo mật: khóa tạm sau nhiều lần đăng nhập sai, xác thực hai lớp, quyền xem thông tin cá nhân, quyền đổi email.
- Thiết lập giờ làm việc (timesheet) để các ứng dụng Workflow, Request tính hạn xử lý.

**(3) Chức năng con**

| Nhóm | Chức năng con | Nguồn |
|---|---|---|
| Tài khoản | Tạo tài khoản; tạo hàng loạt từ mẫu Excel; sửa thông tin; cập nhật hàng loạt bằng Excel; đổi email; đổi ảnh đại diện; vô hiệu hóa tài khoản; vô hiệu hóa hàng loạt theo nhóm | [CK] |
| Mật khẩu – đăng nhập | Đăng nhập lần đầu; tự đổi mật khẩu; quản trị đặt mật khẩu mới; đặt lại hàng loạt; khôi phục mật khẩu quên; khóa tạm khi sai nhiều lần; xác thực hai lớp qua ứng dụng tạo mã; đăng xuất trên di động | [CK] |
| Phân quyền | Cấp quyền Owner/Admin (chỉ Owner cấp); cấp App Admin cho từng ứng dụng; cấp quyền truy cập ứng dụng cho thành viên; tài khoản khách và giới hạn tính năng cho khách | [CK] |
| Tổ chức | Nhóm người dùng, thêm/bớt thành viên nhóm; thiết lập quản lý trực tiếp | [CK] |
| Tổ chức (phòng ban, chức danh, vị trí việc làm, sơ đồ) | Trợ giúp công khai đặt phần cơ cấu tổ chức và vị trí công việc ở Base HRM ("Organizational Design") và nay ở Base Workforce; văn bản nội bộ lại gắn với Base Account | [CK] + [NB] – **cần xác nhận màn hình thực tế** |
| Cấu hình | Thiết lập giờ làm việc dùng tính hạn; ngôn ngữ hiển thị; quyền xem thông tin cá nhân (tab Bảo mật hệ thống) | [CK] |
| Ứng dụng di động | Tải ứng dụng; ứng dụng quản trị tích hợp các ứng dụng con | [CK] |

**(4) Phân tích giao diện**

- Truy cập qua trang quản trị tài khoản riêng; có tab "Bảo mật hệ thống" chứa thiết lập quyền xem thông tin cá nhân [CK].
- Bố cục dự kiến: menu trái gồm Thành viên, Nhóm, Ứng dụng, Bảo mật, Cài đặt; vùng giữa là danh sách tài khoản có ô tìm kiếm và bộ lọc theo nhóm/trạng thái; bấm vào tài khoản mở trang hồ sơ với các tab thông tin, quyền ứng dụng, quản lý trực tiếp [SL].
- Hồ sơ cá nhân người dùng tự chỉnh (ảnh đại diện, thông tin liên hệ, mật khẩu, ngôn ngữ, xác thực hai lớp) [CK].

**(5) Cách thao tác (điển hình)**

1. QTHT tạo tài khoản đơn lẻ hoặc nhập file Excel theo mẫu → hệ thống gửi thông tin đăng nhập qua email → người dùng đăng nhập lần đầu [CK].
2. QTHT cấp quyền truy cập ứng dụng (Wework, Request, Inside…) cho từng tài khoản; Owner cấp App Admin cho người phụ trách từng ứng dụng [CK].
3. QTHT tạo nhóm, thêm thành viên; khai báo quản lý trực tiếp để các ứng dụng khác dùng làm người duyệt [CK].
4. Khi viên chức nghỉ việc: vô hiệu hóa tài khoản (đơn lẻ hoặc hàng loạt theo nhóm) [CK].

**(6) Luồng xử lý dữ liệu**

```
Nhập liệu (form / Excel) → Tài khoản (danh tính dùng chung) → Gán nhóm, quản lý trực tiếp, quyền ứng dụng
      → Các ứng dụng (Wework, Request, Workflow, Timeoff, HRM, Inside…) đọc danh tính, quan hệ quản lý, giờ làm việc
      → Vô hiệu hóa: tài khoản không đăng nhập được, dữ liệu lịch sử giữ nguyên [SL]
```

**(7) Vai trò và quyền** [CK]

| Vai trò | Quyền chính |
|---|---|
| Owner (Chủ hệ thống) | Quyền cao nhất; cấp quyền Admin/Owner; mặc định là người duy nhất được đổi email (có thể ủy quyền) |
| System Admin | Tạo tài khoản, vô hiệu hóa, đặt lại mật khẩu |
| App Admin (Account) | Tạo tài khoản; đổi email nếu được Owner ủy quyền |
| Member | Tự sửa thông tin, đổi mật khẩu, bật xác thực hai lớp |
| Guest | Tài khoản khách bị giới hạn ứng dụng/tính năng |

**(8) Liên kết module khác**: là nguồn danh tính và quan hệ quản lý cho mọi ứng dụng; giờ làm việc dùng tính SLA trong Workflow/Request; quản lý trực tiếp dùng làm người duyệt mặc định trong Request/Timeoff [CK].

**(9) Thông báo và tự động**: email thông tin tài khoản khi tạo mới [CK]; khóa tạm tài khoản khi đăng nhập sai nhiều lần [CK]; chưa thấy mô tả công khai về nhật ký hoạt động hay sao lưu do khách hàng tự thực hiện [SL – Base là dịch vụ đám mây, nhà cung cấp tự sao lưu].

**(10) Báo cáo và dữ liệu đầu ra**: danh sách tài khoản, cập nhật/xuất qua Excel [CK]; không thấy báo cáo thống kê riêng [SL].

**Ánh xạ sang hệ thống mới – M01 Quản trị hệ thống**

| Base Account | M01 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Tài khoản, mật khẩu, khóa khi sai nhiều lần | Đăng nhập/đăng xuất, đổi mật khẩu, khóa sau **5** lần sai, bắt buộc đổi mật khẩu lần đầu | GĐ1; ngưỡng 5 lần cố định theo yêu cầu đơn vị |
| Tạo hàng loạt bằng Excel | Nhập tài khoản từ **CSV** | GĐ1; Excel đầy đủ ở GĐ2 |
| Owner / Admin / App Admin | **Vai trò + ma trận phân quyền** (vai trò × chức năng × thao tác) | GĐ1; linh hoạt hơn mô hình cố định |
| Nhóm, quản lý trực tiếp | **Phòng ban dạng cây**, chức danh, trưởng phòng, lãnh đạo Ban phụ trách, sơ đồ tổ chức | GĐ1; nhóm ngoài phòng ban ở GĐ2 |
| Giờ làm việc (timesheet) | Cấu hình giờ làm việc + **ngày nghỉ lễ** | GĐ1 |
| Xác thực hai lớp | 2FA | GĐ2; SSO GĐ3 |
| (Không thấy công khai) | **Nhật ký hoạt động, sao lưu/phục hồi thủ công + tự động hằng ngày** | GĐ1 – bắt buộc vì hệ thống tự vận hành tại đơn vị |
| Thông báo trong từng ứng dụng | **Thông báo realtime tập trung**, tìm kiếm toàn cục, danh bạ, trang tổng quan cá nhân | GĐ1 |

---

### 3.2. Base Wework → M02 Công việc

**(1) Tên phân hệ**: Base Wework – quản lý công việc và dự án. Trang sản phẩm hiện hành giới thiệu Base Task/Base Project với chức năng tương tự [CK][SL]. Đơn vị dùng để quản lý chương trình, kế hoạch công tác, giao nhận nhiệm vụ, theo dõi tiến độ và làm nguồn dữ liệu chấm điểm [NB].

**(2) Chức năng chính** [CK]

- Hai môi trường làm việc: **Phòng ban (Team)** cho việc thường xuyên, định kỳ, việc cấp trên giao; **Dự án (Project)** cho việc có thời điểm bắt đầu – kết thúc và mốc. Cấp **Department** là cấp cha chứa các team/dự án.
- Nhóm việc (tasklist) → công việc → công việc con, checklist.
- Cập nhật kết quả, % hoàn thành; duyệt công việc trước khi hoàn thành; đánh giá công việc.
- Nhắc việc sắp đến hạn/quá hạn; "Việc của tôi"; báo cáo thành viên, báo cáo hệ thống.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Phân quyền | Quyền tạo dự án/phòng ban; phân quyền theo vai trò trong dự án; Owner tự thêm mình làm quản lý, xem toàn bộ dự án |
| Phòng ban/Dự án | Tạo mới, tạo từ mẫu; đặt quản lý, thành viên; trường tùy chỉnh (nhập từ Excel); thông báo email theo dự án; mốc; nhân bản; đóng/mở; xóa; đổi loại; ưu tiên hiển thị trên menu |
| Nhóm việc | Tạo, sửa, xóa, sắp xếp, đóng/mở |
| Tạo & giao việc | Tạo việc; việc con; việc lặp lại; việc phụ thuộc; việc cho nhiều người; giao cho người ngoài; ủy quyền giao việc; cập nhật kết quả |
| Sửa việc | Sửa thông tin, mô tả, hạn; nhập trường tùy chỉnh |
| Thao tác khác | Checklist; thêm vào lịch Google/iOS; thêm/bớt người theo dõi; nhân bản (cả sang dự án khác); chuyển nhóm; xóa |
| Thiết lập nâng cao | Thời gian hoàn thành theo giờ; quyền xem việc; **duyệt trước khi hoàn thành** (có SLA cho người duyệt); **đánh giá công việc theo nhóm việc**; hiển thị việc con; quyền sửa của người nhận; quyền xóa; phụ thuộc |
| Nhập/xuất | Cập nhật ngày bắt đầu/hoàn thành từ Excel; xuất trường tùy chỉnh, Gantt, bảng dữ liệu, danh sách việc ra Excel; xuất từ nhiều dự án |
| Báo cáo | Theo dõi tiến độ cấp dưới trực tiếp; báo cáo thành viên; báo cáo hệ thống |

**(4) Phân tích giao diện** [CK]

- **Chế độ xem phòng ban**: Stream (dòng thời gian, việc cập nhật gần nhất lên đầu), Period (theo chu kỳ tuần/tháng), Kanban theo nhóm việc, Lịch.
- **Chế độ xem dự án**: Bảng, Danh sách (nhóm theo nhóm việc), Kanban, Gantt, Lịch.
- **Việc của tôi**: các tab "Tôi được giao", "Tôi giao", "Theo dõi", "Tất cả việc trong dự án tôi được xem"; nhóm theo hạn (quá hạn, hôm nay, ngày mai, 7 ngày tới…), trạng thái, ngày bắt đầu, người giao, người nhận, dự án; dạng Bảng/Gantt/Lịch; tạo chế độ xem tùy chỉnh và lưu bộ lọc.
- **Trạng thái công việc** thể hiện trên giao diện: Đang làm (gồm Cần làm, Đang thực hiện, Quá hạn), Chờ duyệt, Hoàn thành (gồm hoàn thành trễ).
- Chi tiết công việc dạng khung/trang có các vùng: thông tin chung, mô tả, việc con, checklist, kết quả và % hoàn thành, tệp, bình luận, lịch sử [SL – bố cục cụ thể cần ảnh chụp].

**(5) Cách thao tác (điển hình)**

1. Quản lý tạo phòng ban/dự án, thêm thành viên, tạo nhóm việc [CK].
2. Người giao tạo công việc: tên, mô tả, người thực hiện, người theo dõi, ngày bắt đầu, hạn, trường tùy chỉnh [CK].
3. Người thực hiện cập nhật kết quả: nhập nội dung/tệp kết quả, nhập % hoàn thành (khi dự án bật tính năng %), sau đó đánh dấu hoàn thành [CK].
4. Nếu dự án bật "duyệt trước khi hoàn thành": việc chuyển sang Chờ duyệt, người duyệt nhận thông báo (và nhắc theo SLA nếu có) để duyệt [CK].
5. Đổi hạn: người có quyền sửa trực tiếp hạn công việc [CK]; **không thấy quy trình "đề nghị gia hạn – duyệt gia hạn" riêng** [SL].

**(6) Luồng xử lý dữ liệu**

```
Department → Team/Project → Nhóm việc → Công việc → Việc con / Checklist
Công việc: Cần làm → Đang thực hiện (cập nhật %, kết quả) → [Chờ duyệt] → Hoàn thành (đúng hạn / trễ)
                                       └── quá hạn: tự gắn trạng thái Quá hạn, nhắc việc
Dữ liệu công việc → Báo cáo thành viên / hệ thống → (đơn vị) chấm điểm KPI tháng/quý
```

**(7) Vai trò và quyền** [CK]

| Vai trò | Quyền chính |
|---|---|
| Owner | Xem toàn bộ dự án/phòng ban; tự thêm mình làm quản lý |
| Người được phép tạo dự án/phòng ban | Tạo dự án, phòng ban (cấp bởi Owner/App Admin) |
| Quản lý dự án/phòng ban | Cấu hình, thêm thành viên, bật duyệt hoàn thành, đánh giá, quyền xem/sửa/xóa |
| Thành viên | Tạo, nhận, cập nhật việc trong phạm vi quyền |
| Người theo dõi | Xem, nhận thông báo |
| Người duyệt (reviewer) | Duyệt việc trước khi hoàn thành (theo nhóm việc/dự án) |

**(8) Liên kết module khác**: Base Office tích hợp tạo công việc từ văn bản [CK]; Request cho phép tạo công việc trong đề xuất [CK]; Meeting/Task bản mới tạo việc từ cuộc họp [CK]; Account cung cấp danh tính, quản lý trực tiếp; đồng bộ lịch Google/iOS [CK].

**(9) Thông báo và tự động** [CK]: nhắc việc sắp đến hạn/quá hạn (Reminders); thông báo cho người duyệt khi việc chờ duyệt, nhắc theo SLA; email thông báo theo cấu hình từng dự án; việc lặp lại tự sinh.

**(10) Báo cáo và dữ liệu đầu ra** [CK]: báo cáo thành viên (số việc Cần làm/Đang làm/Hoàn thành/Quá hạn, biểu đồ tiến độ theo màu, phân bổ theo dự án, mốc, cấp dưới trực tiếp; in và xuất Excel); báo cáo hệ thống; xuất danh sách việc, Gantt, trường tùy chỉnh ra Excel. Báo cáo thành viên lọc theo thời gian, dự án, trạng thái; **không thấy lọc theo phòng ban** [CK].

**Ánh xạ sang hệ thống mới – M02 Công việc**

| Base Wework | M02 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Team / Project / nhóm việc | Dự án/nhóm công việc (thành viên, quản lý, nhóm việc) | GĐ1 |
| Người thực hiện (có thể nhiều người) | **Một người chủ trì** + người phối hợp + người theo dõi | GĐ1 – theo quy chế làm việc của đơn vị |
| Kết quả + % hoàn thành | Cập nhật %; **báo cáo kết quả + trình duyệt hoàn thành** | GĐ1 |
| Duyệt trước khi hoàn thành, đánh giá công việc | **Người giao duyệt/trả lại kèm đánh giá chất lượng** (bắt buộc, không tùy chọn theo dự án) | GĐ1 – là đầu vào tỷ lệ chất lượng cho M11 |
| Sửa hạn trực tiếp | **Đề nghị gia hạn → người giao duyệt**, lưu lịch sử | GĐ1 – minh bạch dữ liệu tiến độ cho KPI |
| Trường "sản phẩm" (không có sẵn) | **Sản phẩm đầu ra** bắt buộc khai báo khi giao việc | GĐ1 |
| Stream/Period/Kanban/Gantt/Lịch | Danh sách, Kanban | GĐ1; Gantt, Lịch: GĐ2 |
| Báo cáo thành viên | **Thống kê theo phòng và theo người**, xuất CSV | GĐ1 |
| Việc lặp lại, phụ thuộc, ủy quyền giao việc, mẫu dự án | — | GĐ2/GĐ3 |

---

### 3.3. Base Request → M03 Đề xuất

**(1) Tên phân hệ**: Base Request – số hóa việc tạo, phê duyệt, theo dõi đề xuất nội bộ [CK]. Đơn vị dùng để số hóa quy trình và có loại đề xuất "Đi họp công tác bên ngoài cơ quan" [NB].

**(2) Chức năng chính** [CK]

- Nhóm đề xuất (loại đề xuất) có biểu mẫu chuẩn và luồng duyệt riêng.
- Luồng duyệt: quản lý trực tiếp, người duyệt cố định, linh động, có điều kiện, người duyệt tối cao; thứ tự duyệt; SLA từng người duyệt. Trang sản phẩm mô tả thêm duyệt tuần tự, song song (có bước hợp nhất) và rẽ nhánh theo điều kiện (ví dụ theo giá trị).
- Xử lý: Duyệt, Từ chối, Trả lại, Chuyển tiếp (duyệt rồi chuyển, hoặc chỉ chuyển), ủy quyền duyệt.
- Xuất Excel, báo cáo tổng quan và theo nhóm đề xuất.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Phân quyền | Cấp App Admin Request; cấp quyền thành viên được dùng từng nhóm đề xuất |
| Thiết lập cơ bản (Owner/Admin) | Tạo nhóm từ mẫu, từ Excel, tạo mới; phân loại nhóm; tạo biểu mẫu; đổi luồng duyệt; quản lý trực tiếp duyệt; người duyệt cố định; linh động; có điều kiện; tối cao; thứ tự người duyệt; SLA từng người duyệt; thông báo trong luồng duyệt tuần tự |
| Thiết lập nâng cao | Thay người duyệt trong tất cả nhóm; email thông báo; mẫu in; tên công ty khi in; ghim biểu mẫu; bộ đếm mã tự động; chuyển nội dung sang đề xuất khác (forwarding/webhook); quyền thêm người theo dõi; khóa nhóm "đề xuất trực tiếp"; sửa, nhân bản nhóm |
| Thao tác của thành viên | Tạo đề xuất; sửa đề xuất vừa tạo; xử lý (duyệt/chuyển tiếp/từ chối); nhân bản; ghim; trả lại; vô hiệu hóa; xóa đề xuất chưa xử lý; ủy quyền duyệt; nhập dữ liệu trường bảng từ Excel; tạo công việc trong đề xuất |
| Dữ liệu – báo cáo | Xuất trường tùy chỉnh; xuất đề xuất (cho admin/owner và cho thành viên); Owner xem toàn bộ; báo cáo |

**(4) Phân tích giao diện**

- Truy cập trang ứng dụng đề xuất; menu trái có mục "Tạo đề xuất" và nút "+"; bấm vào mở hộp thoại tìm và chọn nhóm đề xuất [CK].
- Nếu nhóm có biểu mẫu: hiển thị các trường, trường bắt buộc có dấu (*); nếu không có biểu mẫu: dùng "Đề xuất trực tiếp" với ô mô tả tự do [CK].
- Danh sách đề xuất phân theo: của tôi, cần tôi duyệt, đang theo dõi; trạng thái cấp đề xuất (chờ duyệt, đang xử lý, đã duyệt, hoàn tất) và cấp bước (chờ, đến lượt bạn, đang xem xét, chờ ký, kết thúc); cờ khẩn/sắp đến hạn [CK – trang sản phẩm; bố cục menu cụ thể: SL].
- Chi tiết đề xuất: nội dung biểu mẫu, tệp đính kèm, luồng duyệt với trạng thái từng bước, bình luận, nhật ký hoạt động [CK].

**(5) Cách thao tác**

1. Thành viên: Tạo đề xuất → chọn nhóm (loại) → điền biểu mẫu, đính kèm → gửi ("Lưu") [CK][NB].
2. Người duyệt: mở đề xuất đến lượt → Duyệt / Từ chối / Chuyển tiếp / Trả lại, có thể kèm bình luận [CK].
3. Người tạo: theo dõi tiến trình; sửa khi đề xuất vừa tạo/được trả lại; xóa khi chưa ai xử lý [CK].
4. Admin: cấu hình nhóm đề xuất, biểu mẫu, luồng duyệt, SLA, mẫu in [CK].

**(6) Luồng xử lý dữ liệu**

```
Nhóm đề xuất (biểu mẫu + luồng duyệt + quyền) ──► Đề xuất (dữ liệu biểu mẫu, tệp)
  → Bước 1 (vd. quản lý trực tiếp) → Bước 2 (cố định / theo điều kiện) → … → Đã duyệt
       ├─ Từ chối → Kết thúc (không thực hiện)
       ├─ Trả lại → Người tạo bổ sung → gửi lại
       └─ Chuyển tiếp → người ngoài luồng cho ý kiến → quay lại luồng
  Sau duyệt: tạo công việc / ký điện tử / chuyển sang nhóm đề xuất khác (tùy cấu hình) → Xuất Excel, báo cáo
```

**(7) Vai trò và quyền** [CK]: App Admin Request; Owner/Admin nhóm đề xuất (cấu hình); thành viên được cấp quyền dùng nhóm; người duyệt (các loại); người theo dõi (quyền thêm người theo dõi cấu hình theo nhóm); Owner xem toàn bộ đề xuất.

**(8) Liên kết module khác** [CK]: Account (quản lý trực tiếp, giờ làm việc cho SLA); Wework/Task (tạo việc từ đề xuất); Sign (ký số trên Request); Table (trường dữ liệu lấy từ bảng); chuyển tiếp sang nhóm đề xuất khác/webhook; bản mới liên kết Chat, Meeting, Contract.

**(9) Thông báo và tự động** [CK]: thông báo trong luồng duyệt tuần tự; email cấu hình theo nhóm; nhắc theo SLA; mã đề xuất tự tăng.

**(10) Báo cáo và dữ liệu đầu ra** [CK]: báo cáo tổng quan và theo nhóm đề xuất; xuất Excel (đề xuất, trường tùy chỉnh); in theo mẫu in; trang sản phẩm nêu chỉ số tỷ lệ duyệt đúng hạn, thời gian xử lý trung bình.

**Ánh xạ sang hệ thống mới – M03 Đề xuất**

| Base Request | M03 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Nhóm đề xuất + biểu mẫu | Loại đề xuất cấu hình được, **biểu mẫu trường động** | GĐ1 |
| Quản lý trực tiếp / cố định / có điều kiện | Người duyệt: **người cụ thể / trưởng phòng / lãnh đạo Ban phụ trách / theo vai trò**, bước **có điều kiện**, nhiều bước | GĐ1 – bám cơ cấu Ban (BGĐ phân công phụ trách phòng) |
| Linh động, song song, tối cao, SLA người duyệt | — | GĐ2 |
| Duyệt / Từ chối / Trả lại / Chuyển tiếp | Duyệt / Từ chối / **Trả lại bổ sung** | GĐ1; Chuyển tiếp: GĐ2 |
| Xóa đề xuất chưa xử lý, vô hiệu hóa | **Hủy** đề xuất | GĐ1; vô hiệu hóa: GĐ2 |
| Bình luận, tệp, người theo dõi | Bình luận, đính kèm, theo dõi, lịch sử, thông báo | GĐ1 |
| Danh sách theo vai trò | **Cần tôi duyệt / Của tôi / Tôi theo dõi** | GĐ1 |
| Báo cáo, xuất Excel, mẫu in, mã tự động | Thống kê (GĐ1); xuất, mẫu in, mã tự động (GĐ2) | |

---

### 3.4. Base Timeoff → M04 Nghỉ phép & vắng mặt

**(1) Tên phân hệ**: Base Timeoff – quản lý đề xuất nghỉ phép, nghỉ bù, vắng mặt [CK]. Phần quỹ phép (chính sách phép năm, thâm niên, cộng dồn) được mô tả trong Base HRM – mục Leave [CK]. Trên trang sản phẩm hiện hành, Timeoff là "dịch vụ" bên trong Base Timesheet [CK]. Đơn vị bắt buộc nộp đơn nghỉ trên Base Timeoff [NB].

**(2) Chức năng chính** [CK]

- Nhóm đề xuất nghỉ phép/vắng mặt theo ngày hoặc theo giờ, có trường tùy chỉnh, luồng duyệt riêng.
- Tạo đề xuất nghỉ phép/nghỉ bù/vắng mặt; tạo hộ cho từng người hoặc hàng loạt.
- Duyệt, duyệt hàng loạt, ủy quyền duyệt, khóa duyệt trước mốc thời gian.
- Quỹ phép: phép năm theo chính sách, phép thâm niên, cộng dồn tự động, chuyển phép tồn, thứ tự trừ phép.
- Màn hình Tổng quan lịch nghỉ cho người quản lý; đồng bộ Google Calendar.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Phân quyền | Vai trò Owner, App Admin, thành viên nhóm đề xuất, người tạo đề xuất |
| Nhóm đề xuất | Tạo nhóm theo ngày; theo giờ; trường tùy chỉnh; người duyệt cố định, linh động, có điều kiện (ví dụ theo chi nhánh), quản lý trực tiếp; sửa hình thức duyệt; mẫu in; người theo dõi mặc định; sửa, nhân bản, xóa nhóm |
| Đề xuất | Tạo đề xuất nghỉ phép/nghỉ bù/vắng mặt; sửa khi chưa duyệt; tạo hộ từng người; tạo hộ hàng loạt; xóa/hủy đơn đã duyệt khi có sai sót |
| Xử lý | Xử lý đề xuất; duyệt và duyệt hàng loạt; ủy quyền duyệt; khóa duyệt trước mốc |
| Quỹ phép (HRM – Leave) | Chính sách phép năm; gán chính sách cho từng người; phép thâm niên tính từ ngày chính thức; nhập phép từ Excel; điều chỉnh phép; lịch cộng dồn tự động; chuyển phép năm nay thành phép tồn; xóa phép hết hạn; xóa dữ liệu nghỉ bù; xuất dữ liệu phép; thứ tự trừ phép |
| Ngày lễ (HRM) | Khai báo ngày lễ trong năm, dùng cho lịch làm việc và tính lương |
| Lịch | Màn hình "Tổng quan"; đồng bộ Google Calendar |

**(4) Phân tích giao diện**

- Màn hình "Tổng quan" giúp quản lý xem lịch nghỉ của toàn bộ nhân sự mình quản lý [CK].
- Biểu mẫu tạo đơn: chọn nhóm đề xuất (loại nghỉ/vắng mặt) → chọn thời gian (theo ngày, theo ca/buổi hoặc theo giờ tùy loại nhóm) → lý do, trường tùy chỉnh, người theo dõi [CK một phần; bố cục cụ thể: SL].
- Danh sách đề xuất cần duyệt có chọn nhiều để duyệt hàng loạt [CK].
- Hiển thị số dư phép khi tạo đơn [SL – cần ảnh chụp].

**(5) Cách thao tác**

1. Viên chức: Tạo đề xuất → chọn nhóm nghỉ/vắng mặt → chọn ngày, buổi → nhập lý do → gửi [CK][NB].
2. Người duyệt: mở danh sách chờ duyệt → duyệt từng đơn hoặc hàng loạt; có thể ủy quyền khi bận [CK].
3. CBNS/Admin: cấu hình nhóm, người duyệt; quản lý quỹ phép; tạo hộ đơn; khóa duyệt trước kỳ chốt công [CK].

**(6) Luồng xử lý dữ liệu**

```
Chính sách phép (HRM) → Quỹ phép từng người (năm nay + thâm niên + tồn)
Đơn nghỉ → Luồng duyệt (quản lý trực tiếp / cố định / điều kiện) → Đã duyệt
   → Trừ quỹ phép theo thứ tự cấu hình → Lịch nghỉ (Tổng quan, Google Calendar)
   → Dữ liệu cho bảng công/chấm công, tính lương (nếu dùng Timesheet/Payroll)
Khóa duyệt trước mốc → không sửa dữ liệu kỳ đã chốt
```

**(7) Vai trò và quyền** [CK]: Owner, App Admin (cấu hình nhóm, quỹ phép, tạo hộ); người duyệt (theo cấu hình từng nhóm); người tạo đề xuất; người theo dõi mặc định.

**(8) Liên kết module khác** [CK]: HRM (chính sách phép, ngày lễ, thâm niên); Account (quản lý trực tiếp); Checkin/Timesheet/Payroll (bảng công, lương); Google Calendar.

**(9) Thông báo và tự động** [CK]: cộng dồn phép theo lịch; tính phép thâm niên; thông báo cho người duyệt [SL – kênh thông báo cụ thể cần xác nhận].

**(10) Báo cáo và dữ liệu đầu ra** [CK]: xuất dữ liệu nghỉ phép; in đề xuất theo mẫu in; màn hình tổng quan lịch nghỉ.

**Ánh xạ sang hệ thống mới – M04 Nghỉ phép & vắng mặt**

| Base Timeoff / HRM Leave | M04 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Nhóm đề xuất nghỉ/vắng mặt | **Loại nghỉ** (danh mục) | GĐ1 |
| Chính sách phép năm, thâm niên | **Quỹ phép năm theo người, có thâm niên** | GĐ1; cộng dồn theo tháng, chuyển phép tồn, thứ tự trừ: GĐ2/GĐ3 |
| Theo ngày/giờ | Đơn nghỉ **theo buổi**, **tự tính ngày làm việc trừ cuối tuần, ngày lễ** | GĐ1; theo giờ: GĐ3 |
| Người duyệt cố định/điều kiện | **Luồng duyệt theo thời lượng**: nửa buổi → phụ trách phòng; 01 ngày → lãnh đạo Ban phụ trách; > 01 ngày → Giám đốc | GĐ1 – cứng hóa theo quy chế đơn vị |
| Vắng mặt (đi họp) | **Đăng ký đi công tác / đi họp ngoài cơ quan** | GĐ1 |
| Tổng quan lịch nghỉ | **Lịch vắng mặt toàn đơn vị** | GĐ1 |
| Xuất dữ liệu | **Thống kê** (GĐ1); xuất, in mẫu (GĐ2) | |
| Duyệt hàng loạt, ủy quyền, tạo hộ, khóa duyệt, Google Calendar | — | GĐ2/GĐ3 |

---

### 3.5. Base HRM → M05 Hồ sơ nhân sự

**(1) Tên phân hệ**: Base HRM – quản trị nhân sự; trang sản phẩm hiện hành tách thành HRIS (hồ sơ), Workforce (cơ cấu, vị trí), Career (biến động), Timesheet, Payroll [CK]. Đơn vị có dùng [NB], mức độ khai thác chưa rõ.

**(2) Chức năng chính** [CK]

- Hồ sơ nhân viên (một hồ sơ dùng chung cho mọi nghiệp vụ nhân sự), mã nhân viên, mã chấm công, trường thông tin tùy chỉnh, hồ sơ "ảo" cho người chưa có tài khoản.
- Thiết kế tổ chức: cơ cấu tổ chức, vị trí công việc, văn phòng/chi nhánh, loại nhân viên.
- Hợp đồng: phân loại, mẫu hợp đồng từ Word, nhập hàng loạt, nhắc hết hạn theo loại, in hợp đồng, quyết định tiếp nhận.
- Phát triển sự nghiệp: bổ nhiệm, tăng lương, điều chuyển, giáng chức, nghỉ việc; SLA duyệt quyết định; mẫu in quyết định; kế hoạch phát triển.
- Chính sách: phép năm, ngày lễ, phúc lợi, bảo hiểm, thuế, lương (thành phần lương, chu kỳ lương), ca làm việc, chấm công.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Thiết lập | Phân quyền App Admin cụm HRM+; quyền truy cập theo văn phòng; thông tin công ty; loại nhân viên; loại hợp đồng; văn phòng; khu vực làm việc; trường tùy chỉnh; chính sách nhân sự |
| Nhân sự | Tạo hồ sơ; gợi ý mã nhân viên kế tiếp; mã chấm công; thông tin khác; tùy chỉnh cột hiển thị danh sách; hồ sơ ảo và gắn tài khoản; tiếp nhận người mới từ Onboard; nghỉ việc/chấm dứt |
| Tổ chức | Xây dựng cơ cấu tổ chức; tạo vị trí công việc và gán cho nhân viên; thiết lập quản lý |
| Hợp đồng | Mẫu hợp đồng; thông tin hợp đồng (đơn lẻ/Excel); nhắc hết hạn theo loại; quyết định tuyển dụng; in hợp đồng |
| Phát triển sự nghiệp | Bổ nhiệm/tăng lương/điều chuyển/giáng chức; quy trình tăng lương; điều chuyển; kế hoạch phát triển; duyệt/sửa/xóa hàng loạt; mẫu in; SLA |
| Chính sách C&B | Phúc lợi, bảo hiểm, thuế, lương thành phần, chu kỳ lương, đồng bộ lương từ Payroll |
| Ca – phép – lễ | Ca làm việc, lịch làm việc; phép năm, thâm niên; ngày lễ |

**(4) Phân tích giao diện**: tab "Nhân viên" dạng bảng, người dùng tùy chỉnh hiện/ẩn/sắp xếp cột [CK]; khu vực "Cài đặt" chứa các danh mục (loại nhân viên, loại hợp đồng, văn phòng, chính sách) [CK]; hồ sơ chi tiết chia tab: thông tin cá nhân, công việc, người phụ thuộc, học vấn, phúc lợi, hợp đồng, tài liệu [CK – trang HRIS]; vị trí chính xác các tab trên phiên bản đơn vị dùng [SL].

**(5) Cách thao tác**: CBNS tạo hồ sơ (hoặc nhận từ Onboard) → khai báo hợp đồng (đơn lẻ/Excel) → thiết lập nhắc hết hạn → ghi nhận quyết định bổ nhiệm/tăng lương/điều chuyển (có thể qua duyệt có SLA) → in hợp đồng/quyết định từ mẫu [CK].

**(6) Luồng xử lý dữ liệu**

```
Tuyển dụng/Onboard → Hồ sơ nhân viên (mã NV, mã chấm công, vị trí, phòng)
  → Hợp đồng (hiệu lực, hết hạn → nhắc) → Quyết định sự nghiệp (hiệu lực theo ngày)
  → Chính sách phép/lương/bảo hiểm/thuế → Timeoff, Checkin, Payroll
  → Báo cáo nhân sự, xuất danh sách
```

**(7) Vai trò và quyền** [CK]: App Admin cụm HRM+; quản lý chỉ xem văn phòng mình phụ trách; trang HRIS nêu phân quyền riêng cho hồ sơ, hợp đồng, tài liệu, dữ liệu lương.

**(8) Liên kết module khác** [CK]: Account (tài khoản, quản lý); Onboard/E-Hiring (người mới); Timeoff, Checkin, Schedule (phép, công, ca); Payroll (lương, thuế); Base Sign/E-Sign (ký hợp đồng – trang HRIS).

**(9) Thông báo và tự động** [CK]: nhắc hợp đồng sắp hết hạn theo từng loại; SLA duyệt quyết định sự nghiệp; trang HRIS nêu nhắc tài liệu thiếu/hết hạn và chữ ký chưa hoàn tất.

**(10) Báo cáo và dữ liệu đầu ra** [CK]: trang HRIS nêu báo cáo số lượng, biến động, thâm niên, lương bình quân, báo cáo tùy biến, xuất bảng tính; trợ giúp có xuất dữ liệu phép.

**Ánh xạ sang hệ thống mới – M05 Hồ sơ nhân sự**

| Base HRM | M05 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Hồ sơ nhân viên | **Hồ sơ chi tiết** theo đặc thù viên chức (ngạch, bậc, hệ số, trình độ chính trị…) | GĐ1 |
| Hợp đồng + nhắc hết hạn | **Hợp đồng lao động/hợp đồng làm việc & nhắc hết hạn** | GĐ1; sinh hợp đồng từ mẫu Word: GĐ2 |
| Bổ nhiệm, điều chuyển | **Quá trình công tác** | GĐ1 |
| Tăng lương | **Diễn biến lương + nhắc nâng lương** | GĐ1 |
| (HRM không thấy công khai) | **Khen thưởng/kỷ luật, đào tạo bồi dưỡng** | GĐ1 – yêu cầu quản lý viên chức |
| Báo cáo nhân sự | **Báo cáo cơ cấu nhân sự, xuất danh sách** | GĐ1 |
| Lương, bảo hiểm, thuế, ca, phúc lợi | — | GĐ3 (Lương), GĐ2 (Chấm công) |
| Cơ cấu tổ chức, vị trí | Thực hiện ở M01 (phòng ban, chức danh) | Vị trí việc làm đầy đủ: GĐ2 |

---

### 3.6. Base Workflow → M06 Quy trình

**(1) Tên phân hệ**: Base Workflow – số hóa, chuẩn hóa và tự động hóa quy trình nghiệp vụ liên phòng [CK]. Đơn vị có nhiệm vụ số hóa quy trình lên Workflow [NB]; chưa rõ danh sách quy trình đã số hóa.

**(2) Chức năng chính** [CK]

- Quy trình (workflow) gồm các bước (stage); phiếu công việc (job) di chuyển qua các bước; đầu việc (todo) trong phiếu/bước.
- Mỗi bước có người phụ trách, người thực hiện, giao việc tự động hoặc theo điều kiện, thời hạn (SLA) tính theo giờ làm việc.
- Trường tùy chỉnh, mẫu in, bộ đếm mã; chuyển phiếu giữa các quy trình; lưu trữ phiếu.
- Báo cáo quy trình, báo cáo hệ thống, dashboard tùy chỉnh.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Phân quyền | Quyền tạo quy trình; quyền xóa quy trình |
| Quy trình | Tạo mới; tạo từ mẫu; phân loại; đặt chủ quy trình; quyền truy cập và tạo phiếu cho thành viên; trường tùy chỉnh (xuất Excel); mẫu in; bộ đếm mã; thay vai trò người dùng; nhân bản; xóa |
| Bước | Tạo, sửa, xóa; người phụ trách bước; người thực hiện; cách giao việc tự động; giao có điều kiện; SLA; SLA theo giờ làm việc ở Account |
| Phiếu | Thêm phiếu; nhập từ Excel (kể cả trường bảng); người theo dõi; gắn thẻ; nhân bản; lọc; chuyển bước tiếp theo; tùy chọn và thao tác trả lùi; lý do thất bại; in kèm mã QR; tổng quan; lưu trữ; xuất Excel; quyền sửa trường tùy chỉnh; chuyển sang quy trình khác; người theo dõi mặc định khi chuyển; quyền gửi email từ quy trình |
| Đầu việc | Đầu việc mặc định theo bước; thêm/sửa/xóa đầu việc trong phiếu; người kiểm tra bắt buộc |
| Báo cáo | Xem phiếu/đầu việc của cấp dưới; báo cáo quy trình; báo cáo hệ thống; dashboard tùy chỉnh; Owner xem mọi quy trình |

**(4) Phân tích giao diện** [CK]

- Ba trang chính: **Phiếu của tôi** (được giao, tôi tạo, theo dõi, của nhóm), **Đầu việc của tôi** (tất cả, đang làm, hoàn thành, quá hạn), **Danh sách quy trình** (ghim quy trình hay dùng lên đầu).
- Trong một quy trình: các bước thể hiện dạng cột (kanban theo bước) [SL – cần ảnh chụp]; chi tiết phiếu có trường dữ liệu, đầu việc, người theo dõi, thẻ, tệp, thảo luận, lịch sử [SL].
- Nút "Chuyển tiếp" (move next) mở hộp thoại yêu cầu điền các trường kết quả bắt buộc của bước và hoàn thành đầu việc trước khi xác nhận [CK].

**(5) Cách thao tác**: Chủ quy trình thiết kế bước, trường, người phụ trách, SLA → thành viên tạo phiếu → người thực hiện bước xử lý, hoàn thành đầu việc, bấm chuyển bước (điền trường bắt buộc) → bước cuối hoàn thành; có thể trả lùi, đánh dấu thất bại kèm lý do, chuyển sang quy trình khác [CK].

**(6) Luồng xử lý dữ liệu**

```
Thiết kế: Quy trình → Bước 1..n (người phụ trách, SLA, trường bắt buộc, đầu việc mặc định)
Vận hành: Tạo phiếu → Bước 1 → (giao tự động/điều kiện) → … → Hoàn thành
              ↘ Trả lùi bước trước   ↘ Thất bại (lý do)   ↘ Chuyển sang quy trình khác
Dữ liệu: trường tùy chỉnh, đầu việc, tệp → Báo cáo, dashboard, Excel, mẫu in (QR)
```

**(7) Vai trò và quyền** [CK]: người được quyền tạo/xóa quy trình; chủ quy trình; thành viên có quyền truy cập/tạo phiếu; người phụ trách bước; người thực hiện bước; người kiểm tra đầu việc; người theo dõi; quản lý xem phiếu cấp dưới; Owner xem mọi quy trình.

**(8) Liên kết module khác** [CK]: Account (giờ làm việc tính SLA); Sign (ký số trên Workflow); Table (tạo bản ghi khi tạo phiếu, trường lấy từ bảng); email; chuyển phiếu giữa các quy trình.

**(9) Thông báo và tự động** [CK]: giao việc tự động/điều kiện; SLA; chuyển quy trình tự động; người theo dõi mặc định. Kênh thông báo cụ thể [SL].

**(10) Báo cáo và dữ liệu đầu ra** [CK]: báo cáo trong quy trình, báo cáo hệ thống, dashboard tùy chỉnh, xuất phiếu và trường tùy chỉnh ra Excel, in phiếu theo mẫu có QR.

**Ánh xạ sang hệ thống mới – M06 Quy trình**

| Base Workflow | M06 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Quy trình, bước, người phụ trách, SLA, trường | **Thiết kế quy trình nhiều bước** (người phụ trách, thời hạn bước, trường dữ liệu) | GĐ1 |
| Phiếu, chuyển bước, trả lùi | **Tạo phiếu, chuyển/trả bước, giao người xử lý** | GĐ1 |
| SLA | **Theo dõi hạn** từng bước | GĐ1 |
| Kanban theo bước | **Kanban theo bước** | GĐ1 |
| Thảo luận, tệp, lịch sử | Bình luận, đính kèm, lịch sử | GĐ1 |
| Báo cáo quy trình | **Thống kê** | GĐ1; dashboard tùy chỉnh: GĐ3 |
| Giao tự động/điều kiện, đầu việc mặc định, mẫu in, bộ đếm | — | GĐ2 |
| Chuyển quy trình, nhập Excel, in QR, gửi email | — | GĐ3 |

---

### 3.7. Base Inside → M09 Bảng tin & diễn đàn (phần Bảng tin)

**(1) Tên phân hệ**: Base Inside – mạng truyền thông nội bộ (tin tức, thông báo, kênh, văn hóa doanh nghiệp) [CK]. Trang sản phẩm hiện hành giới thiệu Base Townhall với vai trò tương tự [CK][SL]. Đơn vị có dùng [NB].

**(2) Chức năng chính** [CK]

- Kênh (channel) có thành viên, quản trị kênh, quyền đăng bài theo kênh.
- Bài đăng trên trang chủ: bài viết, cập nhật nhanh, thăm dò ý kiến, chủ đề thảo luận, thông báo, sự kiện; ghim bài lên đầu trang chủ.
- Nội dung chính thức: tin tức nội bộ (có chuyên mục, có duyệt trước khi đăng), thư lãnh đạo (CEO/Ban lãnh đạo), giá trị cốt lõi, nguyên tắc làm việc; thông tin công ty.
- Hẹn giờ đăng; tắt bình luận theo từng loại nội dung.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Phân quyền | Bảng phân quyền thao tác; quyền tạo kênh; quyền tạo thư lãnh đạo, giá trị cốt lõi, nguyên tắc làm việc, tin tức; quyền duyệt tin tức |
| Kênh | Tạo kênh; Owner quản trị toàn bộ kênh (đóng/mở, thêm quản trị); thêm/xóa thành viên; cấp/thu quyền quản trị kênh; bật/tắt kênh; quyền đăng bài theo kênh |
| Nội dung | Bài viết; ghim bài; cập nhật nhanh; thăm dò; chủ đề; thông báo; sự kiện; tin tức nội bộ và chuyên mục; thư lãnh đạo; giá trị cốt lõi; nguyên tắc làm việc |
| Kiểm soát | Duyệt bài trước khi đăng; hẹn giờ đăng; tắt bình luận (giá trị cốt lõi, nguyên tắc, thư lãnh đạo, tin tức) |
| Cấu hình | Thông tin công ty |

**(4) Phân tích giao diện**: trang chủ dạng dòng tin (newsfeed), có khu vực tạo nhanh các loại bài (bài viết, cập nhật nhanh, thăm dò, chủ đề, thông báo, sự kiện) và vùng bài được ghim ở đầu [CK]; menu các kênh và các trang văn hóa (thư lãnh đạo, giá trị cốt lõi, nguyên tắc) [SL]; dưới mỗi bài có bình luận, cảm xúc [SL – Townhall có mô tả cảm xúc, bình luận, lưu bài].

**(5) Cách thao tác**: người có quyền chọn loại bài trên trang chủ → soạn nội dung → chọn kênh/chuyên mục → đăng ngay hoặc hẹn giờ → (nếu bật duyệt) chờ người duyệt → đăng; người đọc bình luận, bày tỏ cảm xúc, bình chọn [CK một phần].

**(6) Luồng xử lý dữ liệu**

```
Soạn bài → [Duyệt] → [Hẹn giờ] → Đăng lên kênh/trang chủ → Thông báo + email (tin tức: tới toàn công ty)
   → Tương tác (bình luận, cảm xúc, bình chọn) → [Thống kê lượt xem – chưa xác minh trên Inside]
```

**(7) Vai trò và quyền** [CK]: Owner, App Admin, quản trị kênh, thành viên; quyền riêng cho từng loại nội dung (tạo, duyệt).

**(8) Liên kết module khác**: Account (danh tính, nhóm); bản Townhall mới gắn với Chat, Square dùng chung tài khoản và sơ đồ tổ chức [CK].

**(9) Thông báo và tự động** [CK]: khi đăng tin tức nội bộ, toàn bộ người dùng nhận thông báo và email; hẹn giờ đăng tự động.

**(10) Báo cáo và dữ liệu đầu ra**: Base Inside – chưa thấy mô tả công khai về thống kê đã đọc [SL]; Base Townhall (bản mới) nêu số lượt mở, cảm xúc, bình luận theo kênh [CK].

---

### 3.8. Base Square → M09 Bảng tin & diễn đàn (phần Diễn đàn)

**(1) Tên phân hệ**: Base Square – hỏi đáp và quản lý tri thức nội bộ [CK]. (Một bài blog của bên thứ ba mô tả Square là công cụ quản lý không gian làm việc chung – mâu thuẫn với nguồn chính thức; tài liệu này theo nguồn chính thức.) Đơn vị có dùng [NB].

**(2) Chức năng chính** [CK]: đặt câu hỏi theo chủ đề, trả lời và tương tác; chấp thuận câu trả lời; bình chọn, đánh dấu sao; bài viết tri thức, chuyển hỏi đáp thành tri thức; thư viện tài liệu; bảng xếp hạng; điểm (Point, Gold), treo thưởng điểm cho câu hỏi; theo dõi chủ đề; thông báo email.

**(3) Chức năng con** [CK]

| Nhóm | Chức năng con |
|---|---|
| Cấu trúc tri thức | Thêm chủ đề cho kho tri thức; thêm chuyên mục trong chủ đề |
| Hỏi đáp | Tạo câu hỏi; trả lời, tương tác; chấp thuận câu trả lời (người hỏi, Owner, chuyên gia); bình chọn và đánh dấu sao |
| Tri thức | Tạo bài viết tri thức; đánh dấu câu hỏi là tri thức; tải tài liệu lên thư viện |
| Ghi nhận | Bảng xếp hạng; cách tính Point và Gold |
| Thông báo | Thiết lập gửi thông báo qua email theo tài khoản; theo dõi chủ đề/câu hỏi |

**(4) Phân tích giao diện**: trang ứng dụng riêng, menu có Hỏi đáp, Tri thức, Thư viện, Bảng xếp hạng; nội dung lọc theo chủ đề, chuyên mục, phòng ban; ô tìm kiếm [CK một phần – bố cục: SL].

**(5) Cách thao tác**: Viên chức tạo câu hỏi → chọn chủ đề/chuyên mục → đăng; đồng nghiệp trả lời, bình chọn; người hỏi chấp thuận câu trả lời tốt nhất; nội dung giá trị được lưu thành tri thức [CK].

**(6) Luồng xử lý dữ liệu**

```
Câu hỏi (chủ đề, chuyên mục, điểm thưởng) → Trả lời → Bình chọn → Chấp thuận → Tri thức
   → Điểm/xếp hạng người đóng góp ; Thư viện tài liệu ; Thông báo người theo dõi
```

**(7) Vai trò và quyền** [CK]: mọi thành viên hỏi/đáp; người hỏi, Owner, chuyên gia được chấp thuận câu trả lời; phân quyền quản trị chi tiết chưa thấy công khai [SL].

**(8) Liên kết module khác** [CK]: dùng chung tài khoản, sơ đồ tổ chức với Chat, Townhall.

**(9) Thông báo và tự động** [CK]: thông báo email; thông báo cho người theo dõi chủ đề; tính điểm, xếp hạng tự động.

**(10) Báo cáo và dữ liệu đầu ra** [CK]: bảng xếp hạng thời gian thực; chưa thấy báo cáo xuất dữ liệu [SL].

**Ánh xạ Base Inside + Base Square sang hệ thống mới – M09 Bảng tin & diễn đàn**

| Base Inside / Square | M09 hệ thống mới | Khác biệt / ghi chú |
|---|---|---|
| Tin tức nội bộ, thông báo, chuyên mục | **Bài đăng/thông báo theo chuyên mục** | GĐ1 |
| Ghim bài | **Ghim** | GĐ1 |
| Bình luận, cảm xúc | **Bình luận, thích** | GĐ1 |
| Kênh (gửi tới thành viên kênh) | **Đối tượng nhận** (toàn Ban/phòng/cá nhân) | GĐ1; kênh thành viên riêng: GĐ2 |
| (Inside: chưa xác minh) | **Thống kê đã đọc** | GĐ1 – cần cho thông báo hành chính bắt buộc đọc |
| Hỏi đáp (Square) | **Hỏi – đáp** | GĐ1 |
| (Không có riêng) | **Góp ý, sáng kiến** | GĐ1 – phục vụ phong trào thi đua, sáng kiến |
| Duyệt bài, hẹn giờ, thăm dò, tắt bình luận | — | GĐ2 |
| Sự kiện, thư lãnh đạo, giá trị cốt lõi; điểm, xếp hạng | — | GĐ3 |
| Kho tri thức, chấp thuận/bình chọn câu trả lời | — | GĐ2 |

---

> Các mục 3.9 – 3.20 dưới đây là phân hệ **CHƯA XÁC NHẬN ĐƠN VỊ CÓ DÙNG**. Phân tích ở dạng rút gọn theo đủ 10 khía cạnh; nội dung giao diện chi tiết hầu hết là [SL] vì đơn vị chưa có tài khoản/ảnh chụp để đối chiếu.

### 3.9. Base Office (E-Office) → M07 Văn bản – văn thư

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Office (trợ giúp có "Office ver2"); trang sản phẩm hiện hành: Base E-Office – quản lý văn bản, công văn [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Văn bản đến, văn bản đi, văn bản nội bộ/thông báo; loại văn bản; mã văn bản/bộ đếm; xem xét – phê duyệt văn bản có SLA; kho lưu trữ (văn phòng, kho, sổ, cây tài liệu, bộ sưu tập); tích hợp Wework [CK] |
| (3) Chức năng con | Bảng phân quyền thao tác; quyền gửi văn bản/thông báo; quyền App Admin và người theo dõi công văn; tạo văn bản đến/đi/nội bộ; chọn người nhận khi ban hành (cá nhân, nhóm, một phần nhóm); xóa mềm, xóa vĩnh viễn; sửa sau ban hành; email thông báo; gửi email cho người nhận bên ngoài (văn bản đi); bắt buộc người xem xét và luồng duyệt; SLA người xem xét; mẫu in; trường tùy chỉnh theo loại; phiên bản gốc (master version); xuất dữ liệu văn bản [CK] |
| (4) Giao diện | Danh sách văn bản theo loại (đến/đi/nội bộ) có bộ lọc theo nhóm, loại, từ khóa, trạng thái; chi tiết văn bản có tệp, người xem xét, bình luận [CK – trang sản phẩm]; bố cục cụ thể [SL] |
| (5) Thao tác | Văn thư tạo văn bản đến (scan, nhập thông tin) → trình/giao xử lý → người xử lý; văn bản đi: soạn → người xem xét đồng ý/từ chối/chuyển → ban hành (cấp số theo bộ đếm) → gửi người nhận [CK] |
| (6) Luồng dữ liệu | Trang E-Office mô tả 4 giai đoạn: tiếp nhận → trình → xử lý → lưu trữ; có thể trả lùi giai đoạn; sổ đăng ký điện tử đánh số liên tục; ý kiến chỉ đạo lưu thành phiên bản riêng, chuyển thành công việc có người – hạn – ưu tiên, liên kết ngược về văn bản [CK] |
| (7) Vai trò & quyền | Owner, App Admin, người theo dõi công văn, người được quyền gửi văn bản; phân quyền theo thư mục, phòng ban, vai trò [CK] |
| (8) Liên kết | Wework/Task (tạo việc từ văn bản), E-Sign (ký số văn bản đi), Request, Meeting (liên kết đối tượng) [CK] |
| (9) Thông báo & tự động | Email thông báo; SLA người xem xét; nhắc văn bản sắp đến hạn; bộ đếm số tự động; trang E-Office còn nêu AI tóm tắt, trích xuất thông tin, gợi ý người xử lý [CK] |
| (10) Báo cáo & đầu ra | Xuất dữ liệu văn bản; in theo mẫu; in/xuất sổ đăng ký [CK] |
| **Ánh xạ** | **M07 – GĐ1**: sổ đến/đi, đăng ký văn bản đến, phân công xử lý → tạo công việc, theo dõi hạn; văn bản đi: dự thảo, **trình ký nháy/ký**, **cấp số tự động theo sổ & loại**, ban hành, tra cứu, thống kê. Thiết kế theo Nghị định 30/2020/NĐ-CP về công tác văn thư (thể thức, sổ, số ký hiệu). GĐ2: lập hồ sơ công việc, in sổ, văn bản nội bộ. GĐ3: ký số, liên thông văn bản, kho lưu trữ điện tử |

### 3.10. Base Meeting + Base Booking → M08 Lịch họp & lịch công tác

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Meeting (quản lý cuộc họp), Base Booking (đặt phòng, xe, thiết bị) [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Meeting: tạo/sửa cuộc họp, chương trình họp, mời thành viên và khách hàng, xác nhận tham dự, ghi chú chung/cá nhân, email thông báo, liên kết đặt phòng Booking [CK]. Bản mới: chống trùng phòng, thống kê phản hồi mời, biên bản tự động từ ghi âm, kết luận, biểu quyết, tạo việc sang Task [CK]. Booking: đặt phòng theo khung giờ, xe theo ngày, thiết bị; duyệt bật/tắt theo loại; kiểm tra trùng; thời gian đệm; lịch công khai [CK] |
| (3) Chức năng con | Cách tạo/chỉnh sửa cuộc họp; thêm/sửa chương trình họp; mời thành viên; mời khách hàng; email thông báo; liên kết Booking; ghi chú chung; ghi chú cá nhân; xác nhận tham dự; (Booking) đặt lặp hằng tuần, duyệt qua Request, tự duyệt khi người đặt là quản lý tài nguyên, nhập số km/nhiên liệu sau chuyến xe [CK] |
| (4) Giao diện | Lịch tuần các cuộc họp; trang chi tiết cuộc họp có chương trình (mỗi mục có thời lượng, tài liệu), danh sách mời và phản hồi, ghi chú; Booking có lịch chung theo tài nguyên [CK] |
| (5) Thao tác | Chủ trì/thư ký tạo cuộc họp → đặt phòng → mời → người được mời xác nhận → họp, ghi chú → gửi biên bản → tạo việc [CK] |
| (6) Luồng dữ liệu | Cuộc họp → phòng (Booking, kiểm tra trùng) → lời mời/phản hồi → ghi chú/biên bản/kết luận → công việc (Task) → báo cáo tỷ lệ hoàn thành việc sau họp [CK] |
| (7) Vai trò & quyền | Người tạo cuộc họp, người được mời, khách; quản lý tài nguyên, người duyệt đặt chỗ [CK]; chi tiết phân quyền [SL] |
| (8) Liên kết | Booking, Task/Project, Chat, Request (tạo cuộc họp từ đề xuất), Google Meet [CK] |
| (9) Thông báo & tự động | Thông báo và email trước giờ họp; nhắc hạn việc sau họp; Booking nhắc lịch đặt, báo người chờ khi khung giờ đã được duyệt cho người khác [CK] |
| (10) Báo cáo & đầu ra | Số cuộc họp, tổng thời lượng, tỷ lệ hoàn thành việc theo phòng/loại họp; Booking: thống kê sử dụng tài nguyên theo người [CK] |
| **Ánh xạ** | **M08 – GĐ1**: phòng họp & chống trùng lịch, tạo cuộc họp, mời & phản hồi, **điểm danh (đúng giờ/muộn/vắng)** – phục vụ chấm điểm KPI, biên bản/kết luận, giao việc từ kết luận, **lịch công tác tuần**, nhắc họp. GĐ2: đặt xe, thống kê họp, in lịch tuần. GĐ3: họp trực tuyến, ghi âm – biên bản tự động, biểu quyết, đặt thiết bị |

### 3.11. Base Drive → M10 Tài liệu

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Drive – kho tài liệu dùng chung [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Tạo Drive, thư mục; tải lên; đổi tên; chuyển tài liệu vào thư mục; phân quyền truy cập và tải lên; sửa/xóa Drive [CK] |
| (3) Chức năng con | 6 bài hướng dẫn công khai đúng các chức năng trên; không thấy bài về chia sẻ liên kết, tìm kiếm, thùng rác, phiên bản [CK] |
| (4) Giao diện | Cây Drive/thư mục bên trái, danh sách tệp bên phải [SL] |
| (5) Thao tác | Tạo Drive → tạo thư mục → tải tệp → phân quyền người được xem/tải lên [CK] |
| (6) Luồng dữ liệu | Drive → Thư mục → Tệp; quyền gắn ở Drive/thư mục [CK] |
| (7) Vai trò & quyền | Người tạo Drive; người được cấp quyền truy cập/tải lên [CK] |
| (8) Liên kết | Không thấy mô tả công khai [SL] |
| (9) Thông báo & tự động | Không thấy mô tả công khai [SL] |
| (10) Báo cáo & đầu ra | Không thấy mô tả công khai [SL] |
| **Ánh xạ** | **M10 – GĐ1**: thư mục cây, tải lên/xuống, chia sẻ người/phòng, tìm kiếm, thùng rác. GĐ2: đổi tên/di chuyển tệp, xem trước. GĐ3: phiên bản, soạn thảo trực tuyến, hạn mức dung lượng |

### 3.12. Base Goal + Base Review → M11 Đánh giá xếp loại KPI

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Goal (mục tiêu OKR/KPI theo chu kỳ), Base Review (đánh giá hiệu suất/năng lực) [CK]. **Chưa xác nhận đơn vị có dùng**; đơn vị hiện đánh giá xếp loại tháng/quý dựa trên dữ liệu Base [NB] theo QĐ 09. |
| (2) Chức năng chính | Goal: phòng ban, nhóm, nhóm metric, metric và công thức, chu kỳ, mục tiêu các cấp (nhập Excel), gỡ liên kết; bản mới: OKR (bình quân có trọng số kết quả then chốt) hoặc KPI (giá trị so với chỉ tiêu), cây mục tiêu, check-in giá trị, màu trạng thái theo tốc độ [CK]. Review: chu kỳ tháng/quý/năm; biểu mẫu theo vai trò người chấm; tự đánh giá; quản lý tối đa 3 cấp; đồng cấp; chấm theo chỉ số có trọng số; ma trận 9 ô [CK] |
| (3) Chức năng con | Goal: thiết lập phòng ban/nhóm/metric; tạo chu kỳ; giao diện chu kỳ; mục tiêu các cấp. Review: tạo chu kỳ nháp → phát hành phiếu; bật/tắt loại đánh giá theo chu kỳ; tự động phân bổ lại trọng số khi thiếu người chấm; so sánh giữa các kỳ [CK] |
| (4) Giao diện | Goal: màn hình chu kỳ hiển thị tổng số mục tiêu, loại, thời gian, trạng thái mục tiêu cá nhân [CK]; Review: bảng tiến độ chấm, phiếu chấm theo vai trò [CK]; chi tiết [SL] |
| (5) Thao tác | Review: HR tạo chu kỳ → kiểm tra → phát hành phiếu → người được đánh giá tự chấm → quản lý/đồng cấp chấm → tổng hợp điểm có trọng số → xem kết quả [CK] |
| (6) Luồng dữ liệu | Mục tiêu/chỉ số → check-in → điểm; phiếu đánh giá các vai trò → điểm tổng → 9 ô → (bản mới) liên thông Payroll thưởng, Career thăng tiến [CK] |
| (7) Vai trò & quyền | Chủ chu kỳ quản lý thiết lập; người theo dõi chỉ xem; nhân viên xem kết quả của mình [CK] |
| (8) Liên kết | HRIS, Goal, Workforce, Career, Payroll [CK] |
| (9) Thông báo & tự động | Nhắc phiếu quá hạn; tự tạo chu kỳ theo lịch; webhook khi đổi trạng thái mục tiêu [CK] |
| (10) Báo cáo & đầu ra | Xu hướng qua các kỳ, điểm theo chỉ số, nhập/xuất Excel (Goal) [CK] |
| **Ánh xạ** | **M11 – GĐ1** (thiết kế riêng theo QĐ 09/QĐ-BQLDA-HCTH, không theo mô hình OKR): kỳ tháng/quý; bộ tiêu chí Mẫu 1A/1B; sổ vi phạm & điểm trừ; tự chấm; **gợi ý tỷ lệ số lượng/tiến độ/chất lượng từ dữ liệu M02**; trưởng phòng nhận xét; HCTH tổng hợp; Giám đốc phê duyệt; xếp loại tự động; tổng hợp quý; kiến nghị. GĐ2: xuất bảng tổng hợp, so sánh kỳ. GĐ3: OKR, đánh giá đồng cấp, 9 ô |

### 3.13. Base Message (Chat) → Tin nhắn (GĐ2)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Message – nhắn tin nội bộ; trang chủ hiện giới thiệu Base Chat [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Nhóm/kênh chat, thành viên, quản trị nhóm, tin nhắn, tệp, ghim, tắt thông báo [CK] |
| (3) Chức năng con | Thêm nhóm/kênh; thêm thành viên; phân quyền admin nhóm; sửa, đóng nhóm; xóa tin đã gửi; xem tệp đã tải trong nhóm; ghim tin; tắt thông báo nhóm; (Account) tắt Message cho tài khoản khách [CK] |
| (4) Giao diện | Danh sách hội thoại bên trái, khung chat bên phải, khu vực tệp/tin ghim [SL] |
| (5) Thao tác | Tạo nhóm → thêm thành viên → nhắn tin, gửi tệp, ghim [CK] |
| (6) Luồng dữ liệu | Tin nhắn/tệp lưu theo nhóm; bản Chat mới nhận thông báo từ Request, Workflow, Meeting vào kênh [CK] |
| (7) Vai trò & quyền | Admin nhóm/kênh, thành viên; khách có thể bị tắt Message [CK] |
| (8) Liên kết | Request, Project, Workflow, Meeting; webhook [CK – bản Chat] |
| (9) Thông báo & tự động | Thông báo tin mới; tắt thông báo theo nhóm; hẹn giờ gửi (bản Chat) [CK] |
| (10) Báo cáo & đầu ra | Không thấy [SL] |
| **Ánh xạ** | **GĐ2**: nhắn tin 1–1, nhóm theo phòng/dự án, gửi tệp. GĐ3: ghim, xóa, tắt thông báo, quản trị nhóm. Trong GĐ1, trao đổi nghiệp vụ thực hiện bằng **bình luận** trong Công việc/Đề xuất/Quy trình |

### 3.14. Base Checkin, Schedule, Timesheet, Overtime → Chấm công (GĐ2/GĐ3)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Checkin (chấm công), Base Schedule (lịch làm việc theo ca), Base Timesheet (bảng công), Base Overtime (làm thêm giờ) [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Kết nối máy chấm công qua ứng dụng trung gian; chấm công web (theo IP) và di động (GPS); tự khai báo công khi quên; tạo hộ, bổ sung log; nhập từ Excel; ca mẫu, phân ca, chu kỳ tính công; làm thêm giờ với hệ số; bảng công tự tính, khóa kỳ [CK] |
| (3) Chức năng con | Kết nối máy chấm công; thiết lập self-claim; tạo hộ checkin; duyệt khai báo hàng loạt; bổ sung log; nhập Excel; người duyệt chấm công di động; (Schedule) phân quyền, quản lý lịch, chu kỳ tính công, người phân ca, ca mẫu, vai trò phân ca [CK] |
| (4) Giao diện | Bảng công theo người × ngày; lịch phân ca [SL] |
| (5) Thao tác | Nhân viên chấm công → hệ thống ghép với ca → thiếu công thì tạo khai báo → quản lý duyệt → chốt kỳ [CK] |
| (6) Luồng dữ liệu | Log chấm công + ca + nghỉ phép + làm thêm → bảng công → khóa kỳ → Payroll [CK] |
| (7) Vai trò & quyền | Owner, App Admin, quản lý lịch, người phân ca, người duyệt ca/chấm công [CK] |
| (8) Liên kết | HRM/HRIS, Timeoff, Payroll, Workforce [CK] |
| (9) Thông báo & tự động | Tự tạo đề nghị bổ sung khi thiếu log; cảnh báo bất thường [CK] |
| (10) Báo cáo & đầu ra | Bảng công, xuất dữ liệu [CK] |
| **Ánh xạ** | **GĐ2**: kết nối máy chấm công, giải trình bổ sung công, nhập Excel, bảng công tháng, làm thêm giờ (đơn vị có quy định làm thêm giờ). **GĐ3**: chấm công web/di động, phân ca |

### 3.15. Base Payroll → Lương (GĐ3)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Payroll – tính lương [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Công thức lương dạng bảng tính với các trường dữ liệu có sẵn; lấy dữ liệu từ HRIS, Timesheet, tạm ứng; thuế TNCN lũy tiến, bảo hiểm; duyệt bảng lương (tuần tự/song song), khóa sau duyệt; phiếu lương gửi từng người [CK] |
| (3) Chức năng con | Chu kỳ lương; chính sách lương; lương thành phần; trường tùy chỉnh theo chính sách; đồng bộ dữ liệu lương sang HRM [CK] |
| (4) Giao diện | Bảng lương theo kỳ, chi tiết phiếu lương [SL] |
| (5) Thao tác | Kế toán/nhân sự tạo kỳ lương → tính → kiểm tra → trình duyệt → phát phiếu lương [CK] |
| (6) Luồng dữ liệu | HRIS + Timesheet + chính sách → bảng lương → duyệt → khóa → phiếu lương, xuất Excel [CK] |
| (7) Vai trò & quyền | Người lập, người duyệt theo quy tắc, nhân viên xem phiếu lương của mình [CK] |
| (8) Liên kết | HRIS, Timesheet, Expense (tạm ứng), PIT, VSS [CK] |
| (9) Thông báo & tự động | Gửi phiếu lương qua email; cảnh báo dữ liệu thiếu, bất thường [CK] |
| (10) Báo cáo & đầu ra | Bảng lương, báo cáo định kỳ xuất Excel [CK] |
| **Ánh xạ** | **GĐ3** – đơn vị sự nghiệp tính lương theo hệ số, phụ cấp, thu nhập tăng thêm theo quy chế chi tiêu nội bộ; hiện nhiều khả năng do Phòng KH-TC làm trên phần mềm kế toán [SL]. GĐ1 chỉ quản lý diễn biến ngạch – bậc – hệ số và nhắc nâng lương (M05) |

### 3.16. Base E-Hiring + Base Onboard → Tuyển dụng (GĐ3)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base E-Hiring (tuyển dụng), Base Onboard (hội nhập) [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Vị trí tuyển dụng; trang tuyển dụng; quy trình tuyển dạng Kanban theo vòng; lịch phỏng vấn, bài kiểm tra; hội đồng chấm theo năng lực; gửi thư mời nhận việc; chuyển sang hồ sơ nhân sự [CK] |
| (3) Chức năng con | Mã vị trí, trạng thái, hình thức, mức lương, công khai/nội bộ; nguồn ứng viên; chiến dịch; lịch sử chuyển vòng; điểm từng thành viên hội đồng [CK] |
| (4) Giao diện | Kanban ứng viên theo vòng; hồ sơ ứng viên [CK] |
| (5) Thao tác | Tạo vị trí → nhận hồ sơ → chuyển vòng → phỏng vấn, chấm → mời nhận việc → tiếp nhận [CK] |
| (6) Luồng dữ liệu | Vị trí → ứng viên → vòng → kết quả → hồ sơ nhân viên (HRM) [CK] |
| (7) Vai trò & quyền | Cán bộ tuyển dụng, hội đồng phỏng vấn [CK] |
| (8) Liên kết | HRM/HRIS, Workforce (định biên) [CK] |
| (9) Thông báo & tự động | Email tự động, lịch phỏng vấn [CK] |
| (10) Báo cáo & đầu ra | Tỷ lệ chuyển đổi theo vòng, thời gian tuyển, hiệu quả theo nguồn [CK] |
| **Ánh xạ** | **GĐ3** – tuyển dụng viên chức theo quy định pháp luật về viên chức, tần suất thấp ở quy mô 30–50 người |

### 3.17. Base Sign (E-Sign) → Ký số (GĐ2/GĐ3)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Sign – quản lý chữ ký điện tử/chữ ký số; bản mới Base E-Sign [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Chữ ký nội bộ (hình ảnh, ký nháy); tích hợp chữ ký số của các nhà cung cấp dịch vụ chứng thực (Viettel, VNPT SmartCA, FPT-CA, HSM Mắt Bão, Easy CA); ký trên Request, Workflow; ký tuần tự/song song; người ký bên ngoài qua liên kết; nhật ký ký [CK] |
| (3) Chức năng con | Giới thiệu và thiết lập; danh sách nhà cung cấp; tạo chữ ký nội bộ; hướng dẫn tích hợp từng nhà cung cấp; ký số trên Request; ký số trên Workflow [CK] |
| (4) Giao diện | Kéo thả vị trí chữ ký, ký nháy, con dấu, ngày lên trang tài liệu [CK – bản E-Sign] |
| (5) Thao tác | Thiết lập chữ ký → tại bước duyệt chọn ký → xác thực với nhà cung cấp → tệp đã ký lưu về đối tượng nguồn [CK] |
| (6) Luồng dữ liệu | Tài liệu → vị trí ký → người ký (tuần tự/song song) → tệp đã ký + nhật ký (danh tính, IP, thời điểm, mã băm) [CK] |
| (7) Vai trò & quyền | Người gửi ký, người ký, người nhận bản sao [CK] |
| (8) Liên kết | Request, Workflow, Workforce, HRIS (hợp đồng) [CK] |
| (9) Thông báo & tự động | Nhắc ký, thu hồi/hủy yêu cầu ký, cảnh báo tệp đã ký bị sửa [CK] |
| (10) Báo cáo & đầu ra | Gói bằng chứng ký xuất được [CK] |
| **Ánh xạ** | **GĐ2**: chữ ký điện tử nội bộ (ký nháy, ký duyệt hiển thị trên văn bản). **GĐ3**: tích hợp chữ ký số chuyên dùng/công cộng cho văn bản đi (phụ thuộc chứng thư số của đơn vị và quy định ký số văn bản hành chính) |

### 3.18. Base Asset → Tài sản công (GĐ2)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Asset (trợ giúp có "Base Asset 2") – quản lý tài sản [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Địa điểm, loại tài sản, nhà cung cấp, nhãn, trạng thái tài sản; tạo tài sản (3 cách); tìm kiếm, lọc; sửa, xóa, nhân bản; mã QR [CK] |
| (3) Chức năng con | Như trên; cấp phát, thu hồi, kiểm kê, bảo trì, khấu hao **không thấy ở trang hướng dẫn đầu tiên** [SL – cần kiểm tra thêm] |
| (4) Giao diện | Danh sách tài sản có bộ lọc đa tiêu chí [CK] |
| (5) Thao tác | Khai báo danh mục → tạo tài sản → in QR dán lên tài sản [CK] |
| (6) Luồng dữ liệu | Danh mục (loại, vị trí, NCC, trạng thái) → tài sản → QR [CK] |
| (7) Vai trò & quyền | Chưa thấy công khai [SL] |
| (8) Liên kết | Chưa thấy công khai [SL] |
| (9) Thông báo & tự động | Chưa thấy công khai [SL] |
| (10) Báo cáo & đầu ra | Chưa thấy công khai [SL] |
| **Ánh xạ** | **GĐ2**: danh mục tài sản, cấp phát – thu hồi – điều chuyển. **GĐ3**: kiểm kê, mã QR; phải phù hợp chế độ quản lý tài sản công (sổ tài sản, hao mòn) – phối hợp Phòng KH-TC |

### 3.19. Base Finance + Base Expense → Tài chính – chi tiêu (GĐ3)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Finance (quản trị tài chính – kế toán), Base Expense (chi tiêu, tạm ứng, ngân sách) [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Finance: thông tin công ty, luồng duyệt thanh toán/tạm ứng, kế toán viên, kỳ kế toán, loại tài khoản, hệ thống tài khoản, số dư đầu kỳ, báo cáo tài chính cho doanh nghiệp. Expense: kế hoạch chi, đề nghị thanh toán (đọc hóa đơn điện tử), tạm ứng – hoàn ứng, ngân sách theo khoản mục/kỳ, lệnh chi theo lô [CK] |
| (3) Chức năng con | Như trên [CK] |
| (4) Giao diện | Chưa có thông tin [SL] |
| (5) Thao tác | Lập đề nghị → duyệt → kế toán lập lệnh chi → theo dõi hoàn ứng [CK] |
| (6) Luồng dữ liệu | Kế hoạch/ngân sách → đề nghị → duyệt → chi → báo cáo [CK] |
| (7) Vai trò & quyền | Người đề nghị, người duyệt, kế toán [CK] |
| (8) Liên kết | Payroll (tạm ứng), Request (duyệt) [CK] |
| (9) Thông báo & tự động | Cảnh báo vượt ngân sách, quá hạn duyệt [CK] |
| (10) Báo cáo & đầu ra | Báo cáo chi theo nhóm, báo cáo tài chính [CK] |
| **Ánh xạ** | **GĐ3** – chế độ kế toán của Base Finance hướng tới doanh nghiệp, không phù hợp kế toán hành chính sự nghiệp [SL]. Trong GĐ1, **đề nghị tạm ứng/thanh toán** có thể cấu hình thành loại đề xuất ở M03. Kế hoạch vốn, giải ngân dự án thuộc phân hệ bổ sung "Quản lý dự án ĐTXD" (Mục 6) |

### 3.20. Base Table + Base Service → Dữ liệu dùng chung & dịch vụ (GĐ3)

| Khía cạnh | Nội dung |
|---|---|
| (1) Tên | Base Table (bảng dữ liệu), Base Service (quy trình dịch vụ dạng khối) [CK]. **Chưa xác nhận đơn vị có dùng.** |
| (2) Chức năng chính | Table: tạo bảng, cột, nhập dữ liệu; làm nguồn trường dữ liệu cho Workflow/Request; tạo bản ghi khi tạo phiếu Workflow. Service: dựng quy trình bằng các khối Bước, Phê duyệt, Điều kiện, Lựa chọn, Chuyển đổi, Hợp nhất; biểu mẫu tùy chỉnh; biểu mẫu công khai cho người không có tài khoản [CK] |
| (3) Chức năng con | Như trên [CK] |
| (4) Giao diện | Table dạng bảng tính; Service dạng sơ đồ khối [SL] |
| (5) Thao tác | Thiết kế bảng/khối → dùng trong biểu mẫu → phiếu chạy theo khối [CK] |
| (6) Luồng dữ liệu | Bảng → trường tham chiếu trong biểu mẫu; Phiếu dịch vụ → các khối tuần tự/rẽ nhánh/hợp nhất [CK] |
| (7) Vai trò & quyền | Tổng quan và phân quyền có bài riêng (Table) [CK]; chi tiết [SL] |
| (8) Liên kết | Workflow, Request [CK] |
| (9) Thông báo & tự động | Tự tạo bản ghi khi tạo phiếu [CK] |
| (10) Báo cáo & đầu ra | Chưa có thông tin [SL] |
| **Ánh xạ** | **GĐ3**: bảng danh mục dùng chung cho biểu mẫu; biểu mẫu công khai (có thể dùng cho tiếp nhận phản ánh của người dân – xem Mục 6) |

---

## 4. TỔNG HỢP ÁNH XẠ BASE → HỆ THỐNG MỚI

| Mã | Phân hệ hệ thống mới | Phân hệ Base tương ứng | Tình trạng dùng tại đơn vị | Giai đoạn |
|---|---|---|---|---|
| M01 | Quản trị hệ thống | Base Account (+ phần tổ chức của HRM/Workforce) | Đang dùng [NB] | GĐ1 |
| M02 | Công việc | Base Wework | Đang dùng [NB] | GĐ1 |
| M03 | Đề xuất | Base Request | Đang dùng [NB] | GĐ1 |
| M04 | Nghỉ phép & vắng mặt | Base Timeoff (+ HRM Leave) | Đang dùng [NB] | GĐ1 |
| M05 | Hồ sơ nhân sự | Base HRM | Đang dùng [NB] | GĐ1 |
| M06 | Quy trình | Base Workflow | Đang dùng [NB] | GĐ1 |
| M07 | Văn bản – văn thư | Base Office / E-Office | Chưa xác nhận đơn vị có dùng | GĐ1 (bổ sung cho cơ quan nhà nước) |
| M08 | Lịch họp & lịch công tác | Base Meeting, Booking (+ Schedule cho lịch ca) | Chưa xác nhận đơn vị có dùng | GĐ1 |
| M09 | Bảng tin & diễn đàn | Base Inside + Base Square | Đang dùng [NB] | GĐ1 |
| M10 | Tài liệu | Base Drive | Chưa xác nhận đơn vị có dùng | GĐ1 |
| M11 | Đánh giá xếp loại KPI | Base Goal/Review (điều chỉnh theo QĐ 09) | Goal/Review chưa xác nhận; dữ liệu Base đang dùng cho chấm điểm [NB] | GĐ1 |
| — | Tin nhắn | Base Message / Chat | Chưa xác nhận đơn vị có dùng | GĐ2 |
| — | Chấm công tích hợp máy | Base Checkin, Timesheet, Overtime, Schedule | Chưa xác nhận đơn vị có dùng | GĐ2/GĐ3 |
| — | Lương | Base Payroll | Chưa xác nhận đơn vị có dùng | GĐ3 |
| — | Tuyển dụng | Base E-Hiring, Onboard | Chưa xác nhận đơn vị có dùng | GĐ3 |
| — | Tài sản công | Base Asset | Chưa xác nhận đơn vị có dùng | GĐ2/GĐ3 |
| — | Ký số | Base Sign / E-Sign | Chưa xác nhận đơn vị có dùng | GĐ2/GĐ3 |
| — | Tài chính – chi tiêu | Base Finance, Expense | Chưa xác nhận đơn vị có dùng | GĐ3 |
| — | Dữ liệu dùng chung, biểu mẫu công khai | Base Table, Service | Chưa xác nhận đơn vị có dùng | GĐ3 |
| — | Tiếp công dân & đơn thư KN-TC; Quản lý dự án ĐTXD; Hồ sơ bồi thường GPMB; Kho lưu trữ; Đào tạo | Không có phân hệ Base tương đương trực tiếp | — | GĐ2/GĐ3 (Mục 6) |

---

## 5. BẢNG KIỂM KÊ CHỨC NĂNG

> **Ghi chú:** Trạng thái được đối chiếu với mã nguồn ngày 07/12/2026 (route/API tại `server/modules/<id>/`, `server/core/` và giao diện tại `public/js/modules/<id>.js`, `public/js/core/`). “GĐ1 – Đã xây dựng”: đã có trong mã nguồn; “GĐ1 – Xây dựng một phần (…)”: mới có một phần, ghi chú trong ngoặc nêu phần đã có và phần còn thiếu; “GĐ2/GĐ3 – Kế hoạch”: chưa có trong mã nguồn.

Bảng dưới đây liệt kê chức năng đến cấp **chức năng con**, gồm cả chức năng của Base đơn vị đang dùng, chức năng Base phổ biến chưa xác nhận và các chức năng bổ sung đặc thù của Ban QLDA. Cùng nội dung được xuất ra tệp `01-BANG-KIEM-KE-CHUC-NANG.csv` (UTF-8 có BOM, mở trực tiếp bằng Excel).

- Cột **Module** ghi theo dạng "Phân hệ Base → Phân hệ hệ thống mới".
- Cột **Quyền sử dụng** dùng ký hiệu vai trò tại Mục 1.5.
- Cột **Trạng thái triển khai** theo quy ước Mục 1.6.
- Bảng gồm các dòng có nguồn gốc từ chức năng Base (kể cả phân hệ chưa xác nhận đơn vị dùng) và 15 dòng "Bổ sung (không có trên Base)" cho nghiệp vụ đặc thù Ban QLDA (chi tiết Mục 6).
- Mở tệp CSV: nếu Excel dồn dữ liệu vào một cột (máy đặt dấu phân cách danh sách là dấu chấm phẩy), dùng *Data → From Text/CSV*, chọn mã hóa UTF-8 và dấu phân cách "Comma".

**Thống kê nhanh**

| Module | Số dòng | GĐ1 – Đã xây dựng | GĐ1 – Xây dựng một phần | GĐ2 – Kế hoạch | GĐ3 – Kế hoạch | Ưu tiên Cao | Trung bình | Thấp |
|---|---|---|---|---|---|---|---|---|
| Base Account → M01 Quản trị hệ thống | 38 | 25 | 2 | 6 | 5 | 21 | 12 | 5 |
| Base Wework → M02 Công việc | 36 | 24 | 3 | 6 | 3 | 20 | 9 | 7 |
| Base Request → M03 Đề xuất | 30 | 18 | 6 | 5 | 1 | 17 | 8 | 5 |
| Base Timeoff → M04 Nghỉ phép & vắng mặt | 22 | 12 | 3 | 3 | 4 | 11 | 4 | 7 |
| Base HRM → M05 Hồ sơ nhân sự | 17 | 11 | 2 | 2 | 2 | 8 | 7 | 2 |
| Base E-Hiring/Onboard (chưa xác nhận) → Tuyển dụng | 2 | 0 | 0 | 0 | 2 | 0 | 0 | 2 |
| Base Checkin/Timesheet/Schedule/Overtime (chưa xác nhận) → Chấm công | 5 | 0 | 0 | 4 | 1 | 0 | 4 | 1 |
| Base Payroll (chưa xác nhận) → Lương | 2 | 0 | 0 | 0 | 2 | 0 | 0 | 2 |
| Base Workflow → M06 Quy trình | 21 | 14 | 4 | 0 | 3 | 11 | 6 | 4 |
| Base Office (chưa xác nhận) → M07 Văn bản – văn thư | 19 | 13 | 2 | 1 | 3 | 11 | 5 | 3 |
| Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | 15 | 10 | 2 | 2 | 1 | 9 | 3 | 3 |
| Base Inside → M09 Bảng tin & diễn đàn | 9 | 4 | 2 | 2 | 1 | 3 | 4 | 2 |
| Base Square → M09 Bảng tin & diễn đàn | 5 | 2 | 1 | 1 | 1 | 0 | 3 | 2 |
| Base Drive (chưa xác nhận) → M10 Tài liệu | 7 | 6 | 1 | 0 | 0 | 4 | 2 | 1 |
| Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | 14 | 11 | 2 | 0 | 1 | 10 | 2 | 2 |
| Base Message (chưa xác nhận) → Tin nhắn | 3 | 0 | 0 | 2 | 1 | 0 | 2 | 1 |
| Base Sign (chưa xác nhận) → Ký số | 2 | 0 | 0 | 1 | 1 | 0 | 2 | 0 |
| Base Asset (chưa xác nhận) → Tài sản công | 2 | 0 | 0 | 1 | 1 | 0 | 1 | 1 |
| Base Finance/Expense (chưa xác nhận) → Tài chính – chi tiêu | 2 | 0 | 0 | 0 | 2 | 0 | 1 | 1 |
| Base Table/Service (chưa xác nhận) → Dữ liệu dùng chung & biểu mẫu công khai | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 1 |
| Bổ sung (không có trên Base) → Tiếp công dân & đơn thư KN-TC | 4 | 0 | 0 | 4 | 0 | 3 | 1 | 0 |
| Bổ sung (không có trên Base) → Quản lý dự án ĐTXD | 5 | 0 | 0 | 4 | 1 | 3 | 2 | 0 |
| Bổ sung (không có trên Base) → Hồ sơ bồi thường GPMB | 4 | 0 | 0 | 2 | 2 | 2 | 1 | 1 |
| Bổ sung (không có trên Base) → Kho lưu trữ | 1 | 0 | 0 | 0 | 1 | 0 | 1 | 0 |
| Bổ sung (không có trên Base) → Đào tạo nội bộ | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 1 |
| **Tổng cộng** | **267** | **150** | **30** | **46** | **41** | **133** | **80** | **54** |

**Bảng kiểm kê**

| STT | Module | Chức năng | Chức năng con | Quyền sử dụng | Mức độ ưu tiên | Trạng thái triển khai |
|---|---|---|---|---|---|---|
| 1 | Base Account → M01 Quản trị hệ thống | Xác thực | Đăng nhập, đăng xuất | VC | Cao | GĐ1 – Đã xây dựng |
| 2 | Base Account → M01 Quản trị hệ thống | Xác thực | Khóa tài khoản tạm thời sau 5 lần nhập sai mật khẩu; QTHT mở khóa | VC; QTHT (mở khóa) | Cao | GĐ1 – Đã xây dựng |
| 3 | Base Account → M01 Quản trị hệ thống | Xác thực | Bắt buộc đổi mật khẩu ở lần đăng nhập đầu tiên | VC | Cao | GĐ1 – Đã xây dựng |
| 4 | Base Account → M01 Quản trị hệ thống | Xác thực | Tự đổi mật khẩu | VC | Cao | GĐ1 – Đã xây dựng |
| 5 | Base Account → M01 Quản trị hệ thống | Xác thực | Tự khôi phục mật khẩu quên qua email | VC | Trung bình | GĐ2 – Kế hoạch |
| 6 | Base Account → M01 Quản trị hệ thống | Xác thực | Xác thực hai lớp (2FA) bằng ứng dụng tạo mã | VC; QTHT (bắt buộc theo vai trò) | Trung bình | GĐ2 – Kế hoạch |
| 7 | Base Account → M01 Quản trị hệ thống | Xác thực | Đăng nhập một lần (SSO) với hệ thống khác | QTHT | Thấp | GĐ3 – Kế hoạch |
| 8 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Thêm mới, sửa thông tin tài khoản (họ tên, email, điện thoại) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 9 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Khóa/mở khóa tài khoản (nghỉ việc, chuyển công tác) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 10 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Đặt lại mật khẩu cho người dùng | QTHT | Cao | GĐ1 – Đã xây dựng |
| 11 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Gán vai trò, phòng ban, chức danh cho tài khoản | QTHT | Cao | GĐ1 – Đã xây dựng |
| 12 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Nhập danh sách tài khoản từ tệp CSV | QTHT | Trung bình | GĐ1 – Đã xây dựng |
| 13 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Cập nhật thông tin, khóa, đặt lại mật khẩu hàng loạt | QTHT | Thấp | GĐ2 – Kế hoạch |
| 14 | Base Account → M01 Quản trị hệ thống | Quản lý tài khoản | Tài khoản khách (tư vấn, nhà thầu) với quyền giới hạn | QTHT | Thấp | GĐ3 – Kế hoạch |
| 15 | Base Account → M01 Quản trị hệ thống | Thông tin cá nhân | Người dùng tự cập nhật ảnh đại diện, số điện thoại; thiết lập quyền xem thông tin cá nhân của người khác | VC; QTHT | Trung bình | GĐ1 – Xây dựng một phần (tự cập nhật điện thoại, email, màu ảnh đại diện; chưa tải ảnh đại diện, chưa thiết lập quyền xem thông tin) |
| 16 | Base Account → M01 Quản trị hệ thống | Cơ cấu tổ chức | Phòng ban dạng cây (thêm, sửa, xóa, đơn vị cha – con) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 17 | Base Account → M01 Quản trị hệ thống | Cơ cấu tổ chức | Gán trưởng phòng và lãnh đạo Ban phụ trách cho từng phòng | QTHT | Cao | GĐ1 – Đã xây dựng |
| 18 | Base Account → M01 Quản trị hệ thống | Cơ cấu tổ chức | Danh mục chức danh | QTHT | Cao | GĐ1 – Đã xây dựng |
| 19 | Base Account → M01 Quản trị hệ thống | Cơ cấu tổ chức | Sơ đồ tổ chức trực quan | VC (xem); QTHT (cập nhật) | Trung bình | GĐ1 – Đã xây dựng |
| 20 | Base Account → M01 Quản trị hệ thống | Cơ cấu tổ chức | Nhóm người dùng ngoài phòng ban (tổ công tác, ban chỉ đạo) | QTHT | Thấp | GĐ2 – Kế hoạch |
| 21 | Base Account → M01 Quản trị hệ thống | Cơ cấu tổ chức | Vị trí việc làm (bản mô tả, khung năng lực, định biên) | QTHT; CBNS | Trung bình | GĐ2 – Kế hoạch |
| 22 | Base Account → M01 Quản trị hệ thống | Phân quyền | Danh mục vai trò (thêm, sửa, ngừng dùng) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 23 | Base Account → M01 Quản trị hệ thống | Phân quyền | Ma trận phân quyền vai trò × chức năng × thao tác | QTHT | Cao | GĐ1 – Đã xây dựng |
| 24 | Base Account → M01 Quản trị hệ thống | Phân quyền | Giao quyền quản trị riêng từng phân hệ (tương đương App Admin) qua vai trò | QTHT | Trung bình | GĐ1 – Đã xây dựng |
| 25 | Base Account → M01 Quản trị hệ thống | Cấu hình hệ thống | Thông tin đơn vị (tên, địa chỉ, biểu trưng) | QTHT | Cao | GĐ1 – Xây dựng một phần (cấu hình tên, địa chỉ, điện thoại, email đơn vị; biểu trưng cố định, chưa thay được trên giao diện) |
| 26 | Base Account → M01 Quản trị hệ thống | Cấu hình hệ thống | Giờ làm việc (dùng tính hạn xử lý, ngày công) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 27 | Base Account → M01 Quản trị hệ thống | Cấu hình hệ thống | Danh mục ngày nghỉ lễ, Tết theo năm | QTHT | Cao | GĐ1 – Đã xây dựng |
| 28 | Base Account → M01 Quản trị hệ thống | Nhật ký & an toàn dữ liệu | Nhật ký hoạt động (người, thao tác, đối tượng, thời điểm) và tra cứu | QTHT | Cao | GĐ1 – Đã xây dựng |
| 29 | Base Account → M01 Quản trị hệ thống | Nhật ký & an toàn dữ liệu | Sao lưu thủ công và sao lưu tự động hằng ngày | QTHT | Cao | GĐ1 – Đã xây dựng |
| 30 | Base Account → M01 Quản trị hệ thống | Nhật ký & an toàn dữ liệu | Phục hồi dữ liệu từ bản sao lưu | QTHT | Cao | GĐ1 – Đã xây dựng |
| 31 | Base Account → M01 Quản trị hệ thống | Thông báo | Thông báo realtime trong hệ thống (chuông, số chưa đọc, đánh dấu đã đọc) | VC | Cao | GĐ1 – Đã xây dựng |
| 32 | Base Account → M01 Quản trị hệ thống | Thông báo | Thông báo qua email | VC | Trung bình | GĐ2 – Kế hoạch |
| 33 | Base Account → M01 Quản trị hệ thống | Thông báo | Thông báo qua Zalo, thông báo đẩy trên di động | VC | Trung bình | GĐ3 – Kế hoạch |
| 34 | Base Account → M01 Quản trị hệ thống | Tiện ích chung | Tìm kiếm toàn cục (công việc, văn bản, đề xuất, người, tài liệu) | VC (theo quyền) | Trung bình | GĐ1 – Đã xây dựng |
| 35 | Base Account → M01 Quản trị hệ thống | Tiện ích chung | Danh bạ nội bộ | VC | Trung bình | GĐ1 – Đã xây dựng |
| 36 | Base Account → M01 Quản trị hệ thống | Tiện ích chung | Trang tổng quan cá nhân (việc cần làm, đề xuất chờ duyệt, lịch họp, thông báo) | VC | Cao | GĐ1 – Đã xây dựng |
| 37 | Base Account → M01 Quản trị hệ thống | Tiện ích chung | Ứng dụng di động (iOS/Android) | VC | Trung bình | GĐ3 – Kế hoạch |
| 38 | Base Account → M01 Quản trị hệ thống | Tích hợp | API, webhook kết nối hệ thống ngoài | QTHT | Thấp | GĐ3 – Kế hoạch |
| 39 | Base Wework → M02 Công việc | Dự án / nhóm công việc | Tạo dự án/nhóm công việc (theo phòng hoặc theo dự án có thời hạn) | BGĐ; TP; QTHT | Cao | GĐ1 – Đã xây dựng |
| 40 | Base Wework → M02 Công việc | Dự án / nhóm công việc | Quản lý thành viên và người quản lý dự án/nhóm | Quản lý dự án/nhóm | Cao | GĐ1 – Đã xây dựng |
| 41 | Base Wework → M02 Công việc | Dự án / nhóm công việc | Nhóm việc trong dự án (tạo, sửa, sắp xếp) | Quản lý dự án/nhóm | Trung bình | GĐ1 – Đã xây dựng |
| 42 | Base Wework → M02 Công việc | Dự án / nhóm công việc | Đóng/mở lại, lưu trữ dự án/nhóm; mốc (milestone) dự án | Quản lý dự án/nhóm | Trung bình | GĐ1 – Xây dựng một phần (có đóng/mở lại, xóa dự án; chưa có mốc (milestone) dự án) |
| 43 | Base Wework → M02 Công việc | Dự án / nhóm công việc | Trường dữ liệu tùy chỉnh; phân quyền xem công việc trong dự án (công khai/riêng tư) | Quản lý dự án/nhóm | Trung bình | GĐ1 – Xây dựng một phần (có phạm vi xem dự án: thành viên/phòng/toàn cơ quan; chưa có trường tùy chỉnh) |
| 44 | Base Wework → M02 Công việc | Dự án / nhóm công việc | Tạo dự án từ mẫu, nhân bản dự án | Quản lý dự án/nhóm | Thấp | GĐ3 – Kế hoạch |
| 45 | Base Wework → M02 Công việc | Giao việc | Tạo công việc và giao việc (tên, mô tả, người giao) | Người giao việc (BGĐ, TP, VC theo quyền) | Cao | GĐ1 – Đã xây dựng |
| 46 | Base Wework → M02 Công việc | Giao việc | Chỉ định một người chủ trì duy nhất | Người giao việc | Cao | GĐ1 – Đã xây dựng |
| 47 | Base Wework → M02 Công việc | Giao việc | Chỉ định người phối hợp, người theo dõi | Người giao việc; Người chủ trì (thêm người theo dõi) | Cao | GĐ1 – Đã xây dựng |
| 48 | Base Wework → M02 Công việc | Giao việc | Ngày bắt đầu, hạn hoàn thành, mức độ ưu tiên | Người giao việc | Cao | GĐ1 – Đã xây dựng |
| 49 | Base Wework → M02 Công việc | Giao việc | Sản phẩm đầu ra yêu cầu | Người giao việc | Cao | GĐ1 – Đã xây dựng |
| 50 | Base Wework → M02 Công việc | Giao việc | Công việc lặp lại định kỳ (báo cáo tuần, tháng) | Người giao việc | Trung bình | GĐ2 – Kế hoạch |
| 51 | Base Wework → M02 Công việc | Giao việc | Ủy quyền cho người khác giao việc thay | BGĐ; TP | Thấp | GĐ2 – Kế hoạch |
| 52 | Base Wework → M02 Công việc | Giao việc | Công việc phụ thuộc (việc sau chỉ bắt đầu khi xong việc trước) | Quản lý dự án/nhóm | Thấp | GĐ3 – Kế hoạch |
| 53 | Base Wework → M02 Công việc | Cấu trúc công việc | Công việc con | Người giao việc; Người chủ trì | Cao | GĐ1 – Đã xây dựng |
| 54 | Base Wework → M02 Công việc | Cấu trúc công việc | Checklist (danh sách đầu mục kiểm tra) | Người chủ trì | Trung bình | GĐ1 – Đã xây dựng |
| 55 | Base Wework → M02 Công việc | Trao đổi | Bình luận, đính kèm tệp trong công việc | Người tham gia công việc | Cao | GĐ1 – Đã xây dựng |
| 56 | Base Wework → M02 Công việc | Thực hiện & hoàn thành | Cập nhật % tiến độ | Người chủ trì | Cao | GĐ1 – Đã xây dựng |
| 57 | Base Wework → M02 Công việc | Thực hiện & hoàn thành | Báo cáo kết quả (nội dung, tệp sản phẩm) và trình duyệt hoàn thành | Người chủ trì | Cao | GĐ1 – Đã xây dựng |
| 58 | Base Wework → M02 Công việc | Thực hiện & hoàn thành | Duyệt hoàn thành hoặc trả lại, kèm đánh giá chất lượng | Người giao việc | Cao | GĐ1 – Đã xây dựng |
| 59 | Base Wework → M02 Công việc | Thực hiện & hoàn thành | Đề nghị gia hạn và duyệt gia hạn | Người chủ trì (đề nghị); Người giao việc (duyệt) | Cao | GĐ1 – Đã xây dựng |
| 60 | Base Wework → M02 Công việc | Thực hiện & hoàn thành | Lịch sử thay đổi công việc | Người tham gia công việc | Trung bình | GĐ1 – Đã xây dựng |
| 61 | Base Wework → M02 Công việc | Thực hiện & hoàn thành | Nhân bản, di chuyển công việc sang dự án khác; thiết lập quyền sửa, xóa theo dự án | Quản lý dự án/nhóm | Thấp | GĐ1 – Xây dựng một phần (có chuyển công việc sang dự án khác khi sửa; chưa có nhân bản, thiết lập quyền sửa/xóa theo dự án) |
| 62 | Base Wework → M02 Công việc | Nhắc việc | Nhắc việc sắp đến hạn tự động | Hệ thống → Người chủ trì | Cao | GĐ1 – Đã xây dựng |
| 63 | Base Wework → M02 Công việc | Nhắc việc | Thông báo quá hạn tự động | Hệ thống → Người chủ trì, Người giao việc | Cao | GĐ1 – Đã xây dựng |
| 64 | Base Wework → M02 Công việc | Nhắc việc | Đưa công việc vào lịch Google/iOS | VC | Thấp | GĐ3 – Kế hoạch |
| 65 | Base Wework → M02 Công việc | Hiển thị | Dạng danh sách và dạng Kanban | VC | Cao | GĐ1 – Đã xây dựng |
| 66 | Base Wework → M02 Công việc | Hiển thị | Dạng Gantt và dạng lịch tháng | VC | Trung bình | GĐ2 – Kế hoạch |
| 67 | Base Wework → M02 Công việc | Hiển thị | "Việc của tôi": tôi chủ trì / tôi giao / tôi phối hợp, theo dõi | VC | Cao | GĐ1 – Đã xây dựng |
| 68 | Base Wework → M02 Công việc | Hiển thị | Bộ lọc theo trạng thái, hạn, người, dự án, mức ưu tiên | VC | Cao | GĐ1 – Đã xây dựng |
| 69 | Base Wework → M02 Công việc | Hiển thị | Lưu chế độ xem/bộ lọc tùy chỉnh | VC | Thấp | GĐ2 – Kế hoạch |
| 70 | Base Wework → M02 Công việc | Báo cáo | Thống kê theo phòng (tổng số, đang làm, hoàn thành, đúng hạn, quá hạn) | BGĐ; TP | Cao | GĐ1 – Đã xây dựng |
| 71 | Base Wework → M02 Công việc | Báo cáo | Thống kê theo người (gồm cấp dưới trực tiếp) | BGĐ; TP; VC (của bản thân) | Cao | GĐ1 – Đã xây dựng |
| 72 | Base Wework → M02 Công việc | Báo cáo | Xuất danh sách công việc ra CSV | BGĐ; TP; VC | Trung bình | GĐ1 – Đã xây dựng |
| 73 | Base Wework → M02 Công việc | Báo cáo | Biểu đồ tổng hợp toàn Ban (dashboard lãnh đạo) | BGĐ | Trung bình | GĐ2 – Kế hoạch |
| 74 | Base Wework → M02 Công việc | Báo cáo | Nhập/cập nhật công việc hàng loạt từ Excel; in danh sách việc của một người | Quản lý dự án/nhóm; TP | Thấp | GĐ2 – Kế hoạch |
| 75 | Base Request → M03 Đề xuất | Cấu hình loại đề xuất | Tạo, sửa, ngừng dùng loại đề xuất | QTHT | Cao | GĐ1 – Đã xây dựng |
| 76 | Base Request → M03 Đề xuất | Cấu hình loại đề xuất | Biểu mẫu trường động (văn bản, số, ngày, danh sách chọn, tệp) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 77 | Base Request → M03 Đề xuất | Cấu hình loại đề xuất | Giới hạn người/phòng được dùng từng loại đề xuất | QTHT | Trung bình | GĐ2 – Kế hoạch |
| 78 | Base Request → M03 Đề xuất | Cấu hình loại đề xuất | Mẫu in đề xuất, tự động đánh mã đề xuất | QTHT | Trung bình | GĐ1 – Xây dựng một phần (có mã đề xuất tự động, in phiếu theo mẫu chung; chưa thiết kế mẫu in riêng theo loại) |
| 79 | Base Request → M03 Đề xuất | Cấu hình loại đề xuất | Phân loại, tạo từ mẫu, nhân bản loại đề xuất | QTHT | Thấp | GĐ1 – Xây dựng một phần (có nhóm loại, nhân bản loại; chưa có thư viện mẫu) |
| 80 | Base Request → M03 Đề xuất | Luồng duyệt | Luồng duyệt nhiều bước tuần tự | QTHT | Cao | GĐ1 – Đã xây dựng |
| 81 | Base Request → M03 Đề xuất | Luồng duyệt | Người duyệt là người cụ thể hoặc theo vai trò | QTHT | Cao | GĐ1 – Đã xây dựng |
| 82 | Base Request → M03 Đề xuất | Luồng duyệt | Người duyệt là trưởng phòng hoặc lãnh đạo Ban phụ trách của người đề xuất | QTHT | Cao | GĐ1 – Đã xây dựng |
| 83 | Base Request → M03 Đề xuất | Luồng duyệt | Bước duyệt có điều kiện (theo giá trị trường dữ liệu) | QTHT | Cao | GĐ1 – Đã xây dựng |
| 84 | Base Request → M03 Đề xuất | Luồng duyệt | Người duyệt linh động (người tạo tự chọn); duyệt song song và hợp nhất kết quả | QTHT | Trung bình | GĐ1 – Xây dựng một phần (người duyệt mời thêm người cùng duyệt trong bước; người tạo chưa tự chọn người duyệt) |
| 85 | Base Request → M03 Đề xuất | Luồng duyệt | Thời hạn xử lý (SLA) cho từng người duyệt; thay thế người duyệt hàng loạt | QTHT | Trung bình | GĐ2 – Kế hoạch |
| 86 | Base Request → M03 Đề xuất | Gửi đề xuất | Tạo và gửi đề xuất theo loại | VC | Cao | GĐ1 – Đã xây dựng |
| 87 | Base Request → M03 Đề xuất | Gửi đề xuất | Đính kèm tệp, thêm người theo dõi | VC | Cao | GĐ1 – Đã xây dựng |
| 88 | Base Request → M03 Đề xuất | Gửi đề xuất | Hủy đề xuất | Người tạo đề xuất | Cao | GĐ1 – Đã xây dựng |
| 89 | Base Request → M03 Đề xuất | Gửi đề xuất | Bổ sung và gửi lại khi bị trả lại | Người tạo đề xuất | Cao | GĐ1 – Đã xây dựng |
| 90 | Base Request → M03 Đề xuất | Gửi đề xuất | Nhân bản đề xuất cũ; đề xuất tự do không theo mẫu | VC | Thấp | GĐ1 – Xây dựng một phần (có tạo đề xuất tương tự từ đề xuất cũ; đề xuất tự do dùng loại “Đề xuất chung”) |
| 91 | Base Request → M03 Đề xuất | Xử lý đề xuất | Duyệt | Người duyệt | Cao | GĐ1 – Đã xây dựng |
| 92 | Base Request → M03 Đề xuất | Xử lý đề xuất | Từ chối kèm lý do | Người duyệt | Cao | GĐ1 – Đã xây dựng |
| 93 | Base Request → M03 Đề xuất | Xử lý đề xuất | Trả lại yêu cầu bổ sung | Người duyệt | Cao | GĐ1 – Đã xây dựng |
| 94 | Base Request → M03 Đề xuất | Xử lý đề xuất | Bình luận trao đổi; lịch sử xử lý (ai, làm gì, khi nào) | Người tạo; Người duyệt; Người theo dõi | Cao | GĐ1 – Đã xây dựng |
| 95 | Base Request → M03 Đề xuất | Xử lý đề xuất | Chuyển tiếp xin ý kiến người ngoài luồng; ủy quyền duyệt khi vắng mặt | Người duyệt | Trung bình | GĐ1 – Xây dựng một phần (có chuyển tiếp, bổ sung người duyệt; chưa có ủy quyền duyệt) |
| 96 | Base Request → M03 Đề xuất | Xử lý đề xuất | Duyệt hàng loạt; vô hiệu hóa đề xuất đã duyệt | Người duyệt; QTHT | Thấp | GĐ2 – Kế hoạch |
| 97 | Base Request → M03 Đề xuất | Xử lý đề xuất | Tạo công việc từ đề xuất đã duyệt | Người duyệt; Người tạo | Trung bình | GĐ2 – Kế hoạch |
| 98 | Base Request → M03 Đề xuất | Xử lý đề xuất | Ký số trên đề xuất | Người duyệt | Thấp | GĐ3 – Kế hoạch |
| 99 | Base Request → M03 Đề xuất | Theo dõi | Danh sách "Cần tôi duyệt" / "Của tôi" / "Tôi theo dõi" | VC; Người duyệt | Cao | GĐ1 – Đã xây dựng |
| 100 | Base Request → M03 Đề xuất | Theo dõi | Theo dõi trạng thái và bước đang xử lý | VC | Cao | GĐ1 – Đã xây dựng |
| 101 | Base Request → M03 Đề xuất | Thông báo | Thông báo trong hệ thống khi gửi, đến lượt duyệt, có kết quả | Hệ thống | Cao | GĐ1 – Đã xây dựng |
| 102 | Base Request → M03 Đề xuất | Thông báo | Thông báo qua email theo loại đề xuất | Hệ thống | Thấp | GĐ2 – Kế hoạch |
| 103 | Base Request → M03 Đề xuất | Báo cáo | Thống kê theo loại, trạng thái, phòng, khoảng thời gian | QTHT; BGĐ; TP | Trung bình | GĐ1 – Đã xây dựng |
| 104 | Base Request → M03 Đề xuất | Báo cáo | Xuất danh sách đề xuất; chỉ số thời gian xử lý, tỷ lệ duyệt đúng hạn | QTHT; BGĐ; TP | Trung bình | GĐ1 – Xây dựng một phần (có xuất CSV, thời gian xử lý trung bình; chưa có tỷ lệ duyệt đúng hạn) |
| 105 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Danh mục | Loại nghỉ (phép năm, việc riêng, không lương, ốm đau, chế độ…) | QTHT; CBNS | Cao | GĐ1 – Đã xây dựng |
| 106 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Quỹ phép | Quỹ phép năm theo từng người | CBNS (thiết lập); VC (xem) | Cao | GĐ1 – Đã xây dựng |
| 107 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Quỹ phép | Cộng ngày phép theo thâm niên | CBNS | Cao | GĐ1 – Đã xây dựng |
| 108 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Quỹ phép | Trừ quỹ phép khi đơn được duyệt, hiển thị số dư | Hệ thống | Cao | GĐ1 – Đã xây dựng |
| 109 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Quỹ phép | Chuyển phép tồn năm trước, hạn dùng phép tồn, thứ tự trừ phép | CBNS | Trung bình | GĐ1 – Xây dựng một phần (có chuyển phép còn lại sang năm sau; chưa có hạn dùng phép tồn, thứ tự trừ phép) |
| 110 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Quỹ phép | Nhập/điều chỉnh quỹ phép từ Excel | CBNS | Thấp | GĐ1 – Xây dựng một phần (điều chỉnh quỹ phép từng người trên giao diện; chưa nhập từ Excel) |
| 111 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Quỹ phép | Tự động cộng dồn phép theo tháng | CBNS | Thấp | GĐ3 – Kế hoạch |
| 112 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Đơn nghỉ | Tạo đơn nghỉ theo buổi (sáng/chiều/cả ngày, nhiều ngày) | VC | Cao | GĐ1 – Đã xây dựng |
| 113 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Đơn nghỉ | Tự tính số ngày làm việc (trừ thứ Bảy, Chủ nhật, ngày lễ) | Hệ thống | Cao | GĐ1 – Đã xây dựng |
| 114 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Đơn nghỉ | Sửa, hủy đơn nghỉ | Người tạo đơn | Trung bình | GĐ1 – Đã xây dựng |
| 115 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Đơn nghỉ | Tạo hộ đơn nghỉ cho người khác (từng người, hàng loạt) | CBNS | Thấp | GĐ2 – Kế hoạch |
| 116 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Đơn nghỉ | Nghỉ theo giờ; trường tùy chỉnh trong đơn | VC; QTHT | Thấp | GĐ3 – Kế hoạch |
| 117 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Luồng duyệt | Luồng duyệt theo thời lượng: nửa buổi → phụ trách phòng; 01 ngày → lãnh đạo Ban phụ trách; trên 01 ngày → Giám đốc | TP; BGĐ; Giám đốc | Cao | GĐ1 – Đã xây dựng |
| 118 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Luồng duyệt | Duyệt/từ chối đơn | Người duyệt | Cao | GĐ1 – Đã xây dựng |
| 119 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Luồng duyệt | Duyệt hàng loạt | Người duyệt | Thấp | GĐ2 – Kế hoạch |
| 120 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Luồng duyệt | Ủy quyền duyệt | Người duyệt | Trung bình | GĐ2 – Kế hoạch |
| 121 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Luồng duyệt | Khóa duyệt sau mốc chốt công | CBNS | Thấp | GĐ3 – Kế hoạch |
| 122 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Công tác ngoài cơ quan | Đăng ký đi công tác; đăng ký đi họp công tác bên ngoài cơ quan | VC | Cao | GĐ1 – Đã xây dựng |
| 123 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Lịch vắng mặt | Lịch vắng mặt toàn đơn vị (nghỉ, công tác, đi họp) | VC | Cao | GĐ1 – Đã xây dựng |
| 124 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Lịch vắng mặt | Đồng bộ lịch nghỉ sang Google Calendar | VC | Thấp | GĐ3 – Kế hoạch |
| 125 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Báo cáo | Thống kê ngày nghỉ theo người, phòng, loại nghỉ | CBNS; TP; BGĐ | Cao | GĐ1 – Đã xây dựng |
| 126 | Base Timeoff → M04 Nghỉ phép & vắng mặt | Báo cáo | Xuất dữ liệu nghỉ phép; in đơn nghỉ theo mẫu | CBNS; VC | Trung bình | GĐ1 – Xây dựng một phần (có xuất CSV; in trang chi tiết đơn, chưa có mẫu đơn nghỉ chuẩn) |
| 127 | Base HRM → M05 Hồ sơ nhân sự | Hồ sơ | Hồ sơ chi tiết (sơ yếu lý lịch, liên hệ, trình độ, lý luận chính trị, ngạch – bậc) | CBNS (cập nhật); VC (xem của mình) | Cao | GĐ1 – Đã xây dựng |
| 128 | Base HRM → M05 Hồ sơ nhân sự | Hồ sơ | Phân quyền xem thông tin nhạy cảm (lương, giấy tờ tùy thân) theo vai trò | QTHT | Cao | GĐ1 – Đã xây dựng |
| 129 | Base HRM → M05 Hồ sơ nhân sự | Hồ sơ | Trường thông tin tùy chỉnh; thư mục giấy tờ đính kèm, nhắc giấy tờ hết hạn | CBNS | Trung bình | GĐ1 – Xây dựng một phần (có đính kèm giấy tờ hồ sơ; chưa có trường tùy chỉnh, nhắc giấy tờ hết hạn) |
| 130 | Base HRM → M05 Hồ sơ nhân sự | Hồ sơ | Người lao động đề nghị cập nhật thông tin, CBNS duyệt | VC; CBNS | Trung bình | GĐ1 – Xây dựng một phần (người lao động tự sửa thông tin cá nhân, Phòng HCTH được thông báo; chưa có bước duyệt) |
| 131 | Base HRM → M05 Hồ sơ nhân sự | Hợp đồng | Danh sách hợp đồng theo người (loại, số, ngày hiệu lực, thời hạn) | CBNS | Cao | GĐ1 – Đã xây dựng |
| 132 | Base HRM → M05 Hồ sơ nhân sự | Hợp đồng | Nhắc hợp đồng sắp hết hạn | CBNS | Cao | GĐ1 – Đã xây dựng |
| 133 | Base HRM → M05 Hồ sơ nhân sự | Hợp đồng | Sinh hợp đồng, quyết định từ mẫu Word | CBNS | Trung bình | GĐ2 – Kế hoạch |
| 134 | Base HRM → M05 Hồ sơ nhân sự | Quá trình công tác | Ghi nhận bổ nhiệm, điều động, luân chuyển, thay đổi chức danh | CBNS | Cao | GĐ1 – Đã xây dựng |
| 135 | Base HRM → M05 Hồ sơ nhân sự | Khen thưởng – kỷ luật | Ghi nhận khen thưởng, kỷ luật | CBNS | Trung bình | GĐ1 – Đã xây dựng |
| 136 | Base HRM → M05 Hồ sơ nhân sự | Đào tạo bồi dưỡng | Ghi nhận khóa đào tạo, bồi dưỡng, chứng chỉ | CBNS | Trung bình | GĐ1 – Đã xây dựng |
| 137 | Base HRM → M05 Hồ sơ nhân sự | Lương | Diễn biến ngạch, bậc, hệ số lương | CBNS | Cao | GĐ1 – Đã xây dựng |
| 138 | Base HRM → M05 Hồ sơ nhân sự | Lương | Nhắc đến hạn nâng lương | CBNS | Cao | GĐ1 – Đã xây dựng |
| 139 | Base HRM → M05 Hồ sơ nhân sự | Báo cáo | Báo cáo cơ cấu nhân sự (giới tính, độ tuổi, trình độ, ngạch, phòng) | CBNS; BGĐ | Cao | GĐ1 – Đã xây dựng |
| 140 | Base HRM → M05 Hồ sơ nhân sự | Báo cáo | Xuất danh sách nhân sự | CBNS | Trung bình | GĐ1 – Đã xây dựng |
| 141 | Base HRM → M05 Hồ sơ nhân sự | Biến động | Ghi nhận nghỉ việc, nghỉ hưu, thôi việc | CBNS | Trung bình | GĐ2 – Kế hoạch |
| 142 | Base HRM → M05 Hồ sơ nhân sự | Chính sách | Bảo hiểm, thuế TNCN, phúc lợi gắn với người | CBNS; KT | Thấp | GĐ3 – Kế hoạch |
| 143 | Base HRM → M05 Hồ sơ nhân sự | Phát triển | Kế hoạch phát triển cá nhân; duyệt quyết định nhân sự có thời hạn | CBNS; TP | Thấp | GĐ3 – Kế hoạch |
| 144 | Base E-Hiring/Onboard (chưa xác nhận) → Tuyển dụng | Tuyển dụng | Nhu cầu, vị trí cần tuyển; hồ sơ ứng viên và các vòng xét tuyển | CBNS | Thấp | GĐ3 – Kế hoạch |
| 145 | Base E-Hiring/Onboard (chưa xác nhận) → Tuyển dụng | Tuyển dụng | Lịch phỏng vấn/kiểm tra, phiếu đánh giá của hội đồng; chuyển người trúng tuyển thành hồ sơ nhân sự | CBNS; Hội đồng tuyển dụng | Thấp | GĐ3 – Kế hoạch |
| 146 | Base Checkin/Timesheet/Schedule/Overtime (chưa xác nhận) → Chấm công | Chấm công | Kết nối máy chấm công, đồng bộ dữ liệu vào/ra; nhập dữ liệu chấm công từ Excel | QTHT; CBNS | Trung bình | GĐ2 – Kế hoạch |
| 147 | Base Checkin/Timesheet/Schedule/Overtime (chưa xác nhận) → Chấm công | Chấm công | Giải trình, đề nghị bổ sung công khi quên chấm | VC; TP (duyệt) | Trung bình | GĐ2 – Kế hoạch |
| 148 | Base Checkin/Timesheet/Schedule/Overtime (chưa xác nhận) → Chấm công | Chấm công | Bảng công tháng (chấm công + nghỉ phép + công tác) | CBNS; TP | Trung bình | GĐ2 – Kế hoạch |
| 149 | Base Checkin/Timesheet/Schedule/Overtime (chưa xác nhận) → Chấm công | Chấm công | Đăng ký và duyệt làm thêm giờ | VC; TP; BGĐ | Trung bình | GĐ2 – Kế hoạch |
| 150 | Base Checkin/Timesheet/Schedule/Overtime (chưa xác nhận) → Chấm công | Chấm công | Chấm công qua web (IP cơ quan), di động (GPS); ca làm việc, phân ca | VC; CBNS | Thấp | GĐ3 – Kế hoạch |
| 151 | Base Payroll (chưa xác nhận) → Lương | Lương | Chu kỳ lương, công thức tính lương từ dữ liệu nhân sự, chấm công; thuế TNCN, BHXH | KT; CBNS | Thấp | GĐ3 – Kế hoạch |
| 152 | Base Payroll (chưa xác nhận) → Lương | Lương | Duyệt, khóa bảng lương; phiếu lương gửi từng người, người lao động xác nhận/phản hồi | KT; Giám đốc; VC | Thấp | GĐ3 – Kế hoạch |
| 153 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Tạo quy trình (tên, mô tả, chủ quy trình, thành viên) | QTHT; Chủ quy trình | Cao | GĐ1 – Đã xây dựng |
| 154 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Thêm, sửa, xóa, sắp xếp các bước | Chủ quy trình | Cao | GĐ1 – Đã xây dựng |
| 155 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Người phụ trách và thời hạn xử lý của từng bước | Chủ quy trình | Cao | GĐ1 – Đã xây dựng |
| 156 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Trường dữ liệu của phiếu/bước (bắt buộc hoặc không) | Chủ quy trình | Cao | GĐ1 – Đã xây dựng |
| 157 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Tự động giao người xử lý, giao theo điều kiện; đầu việc mặc định của bước | Chủ quy trình | Trung bình | GĐ1 – Xây dựng một phần (có người xử lý mặc định theo bước; chưa giao theo điều kiện, đầu việc mặc định của bước) |
| 158 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Mẫu in phiếu, bộ đếm mã phiếu | Chủ quy trình | Trung bình | GĐ1 – Xây dựng một phần (có mã phiếu tự tăng theo ký hiệu quy trình; chưa có mẫu in phiếu) |
| 159 | Base Workflow → M06 Quy trình | Thiết kế quy trình | Tạo từ mẫu, nhân bản, phân loại quy trình | Chủ quy trình; QTHT | Thấp | GĐ3 – Kế hoạch |
| 160 | Base Workflow → M06 Quy trình | Vận hành phiếu | Tạo phiếu chạy quy trình | Thành viên quy trình | Cao | GĐ1 – Đã xây dựng |
| 161 | Base Workflow → M06 Quy trình | Vận hành phiếu | Chuyển bước tiếp theo | Người xử lý bước | Cao | GĐ1 – Đã xây dựng |
| 162 | Base Workflow → M06 Quy trình | Vận hành phiếu | Trả về bước trước | Người xử lý bước | Cao | GĐ1 – Đã xây dựng |
| 163 | Base Workflow → M06 Quy trình | Vận hành phiếu | Giao/đổi người xử lý | Người phụ trách bước; Chủ quy trình | Cao | GĐ1 – Đã xây dựng |
| 164 | Base Workflow → M06 Quy trình | Vận hành phiếu | Theo dõi hạn từng bước, cảnh báo quá hạn | Người xử lý bước; Chủ quy trình | Cao | GĐ1 – Đã xây dựng |
| 165 | Base Workflow → M06 Quy trình | Vận hành phiếu | Bình luận, đính kèm tệp, lịch sử xử lý phiếu | Người tham gia phiếu | Cao | GĐ1 – Đã xây dựng |
| 166 | Base Workflow → M06 Quy trình | Vận hành phiếu | Người theo dõi phiếu; kết thúc phiếu không thành công kèm lý do | Người tạo phiếu; Người xử lý bước | Trung bình | GĐ1 – Đã xây dựng |
| 167 | Base Workflow → M06 Quy trình | Vận hành phiếu | Gắn nhãn, lọc, lưu trữ phiếu | Thành viên quy trình | Thấp | GĐ1 – Xây dựng một phần (có lọc phiếu; chưa có gắn nhãn, lưu trữ phiếu) |
| 168 | Base Workflow → M06 Quy trình | Vận hành phiếu | Chuyển phiếu sang quy trình khác; nhập phiếu từ Excel; in phiếu có mã QR | Người xử lý bước; Chủ quy trình | Thấp | GĐ3 – Kế hoạch |
| 169 | Base Workflow → M06 Quy trình | Hiển thị | Kanban theo bước | Thành viên quy trình | Cao | GĐ1 – Đã xây dựng |
| 170 | Base Workflow → M06 Quy trình | Hiển thị | Danh sách phiếu, đầu việc của tôi trên mọi quy trình | VC | Trung bình | GĐ1 – Đã xây dựng |
| 171 | Base Workflow → M06 Quy trình | Báo cáo | Thống kê phiếu theo bước, trạng thái, người xử lý, đúng/quá hạn | Chủ quy trình; BGĐ | Trung bình | GĐ1 – Xây dựng một phần (thống kê theo bước, trạng thái, đúng/quá hạn; chưa thống kê theo người xử lý) |
| 172 | Base Workflow → M06 Quy trình | Báo cáo | Xuất danh sách phiếu ra Excel | Chủ quy trình | Trung bình | GĐ1 – Đã xây dựng |
| 173 | Base Workflow → M06 Quy trình | Báo cáo | Bảng điều khiển tùy chỉnh theo quy trình | Chủ quy trình | Thấp | GĐ3 – Kế hoạch |
| 174 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Danh mục | Sổ văn bản đến, sổ văn bản đi (theo năm) | VT | Cao | GĐ1 – Đã xây dựng |
| 175 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Danh mục | Loại văn bản, quy tắc số – ký hiệu | VT; QTHT | Cao | GĐ1 – Đã xây dựng |
| 176 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đến | Đăng ký văn bản đến (số đến, ngày đến, nơi gửi, số ký hiệu, trích yếu, độ khẩn, tệp) | VT | Cao | GĐ1 – Đã xây dựng |
| 177 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đến | Trình lãnh đạo cho ý kiến, phân công xử lý (chủ trì, phối hợp, hạn) | VT; BGĐ; TP | Cao | GĐ1 – Đã xây dựng |
| 178 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đến | Tạo công việc từ văn bản đến (liên kết hai chiều) | BGĐ; TP | Cao | GĐ1 – Đã xây dựng |
| 179 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đến | Theo dõi hạn xử lý văn bản đến | VT; BGĐ; TP | Cao | GĐ1 – Đã xây dựng |
| 180 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đến | Bút phê trực tiếp trên tệp; tự động tóm tắt, trích xuất thông tin | BGĐ; VT | Thấp | GĐ3 – Kế hoạch |
| 181 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đi | Dự thảo văn bản đi | VC | Cao | GĐ1 – Đã xây dựng |
| 182 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đi | Trình ký nháy (trưởng phòng kiểm tra) và trình ký (lãnh đạo Ban) | TP; BGĐ | Cao | GĐ1 – Đã xây dựng |
| 183 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đi | Cấp số tự động theo sổ và loại văn bản | VT | Cao | GĐ1 – Đã xây dựng |
| 184 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đi | Ban hành, chọn nơi nhận nội bộ | VT | Cao | GĐ1 – Đã xây dựng |
| 185 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản đi | Ký số văn bản đi | BGĐ; VT (ký số tổ chức) | Trung bình | GĐ3 – Kế hoạch |
| 186 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Liên thông | Nhận, gửi văn bản điện tử qua trục liên thông/email với cơ quan bên ngoài | VT | Trung bình | GĐ3 – Kế hoạch |
| 187 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Văn bản nội bộ | Văn bản nội bộ, thông báo nội bộ | VT | Thấp | GĐ1 – Xây dựng một phần (văn bản đi gửi nơi nhận nội bộ, thông báo qua Bảng tin; chưa có sổ văn bản nội bộ riêng) |
| 188 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Tra cứu & thống kê | Tra cứu văn bản theo nhiều tiêu chí | VC (theo quyền) | Cao | GĐ1 – Đã xây dựng |
| 189 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Tra cứu & thống kê | Thống kê văn bản đến/đi, tình hình xử lý đúng/quá hạn | VT; BGĐ | Trung bình | GĐ1 – Đã xây dựng |
| 190 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Tra cứu & thống kê | In/xuất sổ đăng ký văn bản | VT | Trung bình | GĐ1 – Đã xây dựng |
| 191 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Quản trị văn bản | Xóa mềm, xóa vĩnh viễn, sửa văn bản sau ban hành có lưu vết | VT; QTHT | Thấp | GĐ1 – Xây dựng một phần (có xóa mềm dự thảo, văn bản đến kèm lưu vết; chưa có xóa vĩnh viễn, sửa sau ban hành) |
| 192 | Base Office (chưa xác nhận) → M07 Văn bản – văn thư | Lưu trữ | Lập hồ sơ công việc, danh mục hồ sơ | VC; VT | Trung bình | GĐ2 – Kế hoạch |
| 193 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Phòng họp | Danh mục phòng họp | QTHT; HCTH | Cao | GĐ1 – Đã xây dựng |
| 194 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Phòng họp | Đặt phòng và chống trùng lịch | Chủ trì cuộc họp; HCTH | Cao | GĐ1 – Đã xây dựng |
| 195 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Tạo cuộc họp (chủ trì, thời gian, địa điểm, chương trình, tài liệu) | BGĐ; TP; HCTH | Cao | GĐ1 – Đã xây dựng |
| 196 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Mời thành viên; phản hồi tham dự/vắng (kèm lý do) | Chủ trì; Thư ký cuộc họp; Người được mời | Cao | GĐ1 – Đã xây dựng |
| 197 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Điểm danh đúng giờ/muộn/vắng | Thư ký cuộc họp | Cao | GĐ1 – Đã xây dựng |
| 198 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Biên bản, kết luận cuộc họp | Thư ký cuộc họp; Chủ trì | Cao | GĐ1 – Đã xây dựng |
| 199 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Giao việc từ kết luận (tạo công việc) | Chủ trì | Cao | GĐ1 – Đã xây dựng |
| 200 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Nhắc họp tự động | Hệ thống | Cao | GĐ1 – Đã xây dựng |
| 201 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Ghi chú chung, ghi chú cá nhân | Người tham dự | Thấp | GĐ1 – Xây dựng một phần (có biên bản, trao đổi chung trong cuộc họp; chưa có ghi chú cá nhân) |
| 202 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Thống kê số cuộc họp, tỷ lệ tham dự, việc sau họp | BGĐ; HCTH | Trung bình | GĐ2 – Kế hoạch |
| 203 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Cuộc họp | Mời khách ngoài đơn vị; ghi âm – biên bản tự động; họp trực tuyến; biểu quyết | Chủ trì; Thư ký | Thấp | GĐ1 – Xây dựng một phần (có ghi khách mời ngoài cơ quan; chưa có ghi âm, họp trực tuyến, biểu quyết) |
| 204 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Lịch công tác | Lập và công bố lịch công tác tuần của Ban; mọi người xem | HCTH; BGĐ (lập); VC (xem) | Cao | GĐ1 – Đã xây dựng |
| 205 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Lịch công tác | In/xuất lịch công tác tuần | HCTH | Trung bình | GĐ1 – Đã xây dựng |
| 206 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Đặt tài nguyên | Đặt xe công vụ, có duyệt | VC; HCTH (duyệt) | Trung bình | GĐ2 – Kế hoạch |
| 207 | Base Meeting/Booking (chưa xác nhận) → M08 Lịch họp & lịch công tác | Đặt tài nguyên | Đặt thiết bị dùng chung, thống kê sử dụng | VC; HCTH | Thấp | GĐ3 – Kế hoạch |
| 208 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Đăng bài/thông báo theo chuyên mục | BGĐ; HCTH; người được cấp quyền | Cao | GĐ1 – Đã xây dựng |
| 209 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Chọn đối tượng nhận (toàn Ban, phòng, cá nhân) | Người đăng | Cao | GĐ1 – Xây dựng một phần (chọn toàn cơ quan hoặc phòng; chưa chọn từng cá nhân) |
| 210 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Ghim bài | Người đăng; QTHT | Trung bình | GĐ1 – Đã xây dựng |
| 211 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Bình luận, thích | VC | Trung bình | GĐ1 – Đã xây dựng |
| 212 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Thống kê đã đọc/chưa đọc | Người đăng; BGĐ | Cao | GĐ1 – Đã xây dựng |
| 213 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Duyệt bài trước khi đăng | HCTH; BGĐ | Trung bình | GĐ2 – Kế hoạch |
| 214 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Thăm dò ý kiến | Người đăng; VC | Trung bình | GĐ2 – Kế hoạch |
| 215 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Tắt bình luận theo bài; hẹn giờ đăng; kênh có thành viên riêng | Người đăng; QTHT | Thấp | GĐ1 – Xây dựng một phần (có tắt bình luận, hẹn giờ đăng; chưa có kênh thành viên riêng) |
| 216 | Base Inside → M09 Bảng tin & diễn đàn | Bảng tin | Sự kiện có đăng ký tham gia; trang thư lãnh đạo, giá trị cốt lõi, nguyên tắc làm việc | BGĐ; HCTH | Thấp | GĐ3 – Kế hoạch |
| 217 | Base Square → M09 Bảng tin & diễn đàn | Diễn đàn | Đặt câu hỏi theo chủ đề; trả lời, trao đổi | VC | Trung bình | GĐ1 – Đã xây dựng |
| 218 | Base Square → M09 Bảng tin & diễn đàn | Diễn đàn | Góp ý, đề xuất sáng kiến | VC | Trung bình | GĐ1 – Đã xây dựng |
| 219 | Base Square → M09 Bảng tin & diễn đàn | Diễn đàn | Kho tri thức (bài viết, chuyển hỏi – đáp thành tri thức) | VC; HCTH | Trung bình | GĐ2 – Kế hoạch |
| 220 | Base Square → M09 Bảng tin & diễn đàn | Diễn đàn | Chấp thuận câu trả lời, bình chọn; theo dõi chủ đề, thông báo email | VC; người hỏi | Thấp | GĐ1 – Xây dựng một phần (có chấp nhận câu trả lời, thích bài; chưa có bình chọn câu trả lời, theo dõi chủ đề, email) |
| 221 | Base Square → M09 Bảng tin & diễn đàn | Diễn đàn | Bảng xếp hạng, điểm thưởng | VC | Thấp | GĐ3 – Kế hoạch |
| 222 | Base Drive (chưa xác nhận) → M10 Tài liệu | Thư mục | Cây thư mục (tạo, đổi tên, xóa) | VC (theo quyền) | Cao | GĐ1 – Đã xây dựng |
| 223 | Base Drive (chưa xác nhận) → M10 Tài liệu | Tệp | Tải lên, tải xuống | VC | Cao | GĐ1 – Đã xây dựng |
| 224 | Base Drive (chưa xác nhận) → M10 Tài liệu | Tệp | Đổi tên, di chuyển tệp; xem trước tệp trực tuyến (PDF, ảnh) | VC | Trung bình | GĐ1 – Đã xây dựng |
| 225 | Base Drive (chưa xác nhận) → M10 Tài liệu | Chia sẻ | Chia sẻ cho người, cho phòng | Chủ sở hữu tệp/thư mục | Cao | GĐ1 – Đã xây dựng |
| 226 | Base Drive (chưa xác nhận) → M10 Tài liệu | Tìm kiếm | Tìm kiếm tài liệu | VC | Cao | GĐ1 – Đã xây dựng |
| 227 | Base Drive (chưa xác nhận) → M10 Tài liệu | Thùng rác | Thùng rác: khôi phục, xóa vĩnh viễn | Chủ sở hữu; QTHT | Trung bình | GĐ1 – Đã xây dựng |
| 228 | Base Drive (chưa xác nhận) → M10 Tài liệu | Mở rộng | Lịch sử phiên bản; soạn thảo trực tuyến; hạn mức dung lượng | VC; QTHT | Thấp | GĐ1 – Xây dựng một phần (có lịch sử phiên bản; chưa có soạn thảo trực tuyến, hạn mức dung lượng) |
| 229 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Kỳ đánh giá | Tạo kỳ đánh giá tháng/quý | HCTH | Cao | GĐ1 – Đã xây dựng |
| 230 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Tiêu chí | Bộ tiêu chí Mẫu 1A, Mẫu 1B theo QĐ 09/QĐ-BQLDA-HCTH | QTHT; HCTH | Cao | GĐ1 – Đã xây dựng |
| 231 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Vi phạm | Sổ vi phạm và điểm trừ | TP; HCTH | Cao | GĐ1 – Đã xây dựng |
| 232 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Chấm điểm | Cá nhân tự chấm | VC | Cao | GĐ1 – Đã xây dựng |
| 233 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Chấm điểm | Gợi ý tỷ lệ số lượng / tiến độ / chất lượng từ dữ liệu Công việc | Hệ thống | Cao | GĐ1 – Đã xây dựng |
| 234 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Chấm điểm | Trưởng phòng nhận xét, chấm điểm | TP | Cao | GĐ1 – Đã xây dựng |
| 235 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Chấm điểm | Phòng HCTH tổng hợp | HCTH | Cao | GĐ1 – Đã xây dựng |
| 236 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Chấm điểm | Giám đốc phê duyệt | Giám đốc | Cao | GĐ1 – Đã xây dựng |
| 237 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Kết quả | Xếp loại tự động theo thang điểm | Hệ thống | Cao | GĐ1 – Đã xây dựng |
| 238 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Kết quả | Tổng hợp kết quả quý | HCTH | Cao | GĐ1 – Đã xây dựng |
| 239 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Kết quả | Kiến nghị về kết quả đánh giá | VC | Trung bình | GĐ1 – Đã xây dựng |
| 240 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Kết quả | Xuất bảng tổng hợp xếp loại để trình ký; so sánh kết quả giữa các kỳ | HCTH; BGĐ; TP | Trung bình | GĐ1 – Xây dựng một phần (có xuất CSV, in bảng tổng hợp tháng/quý; chưa có so sánh giữa các kỳ) |
| 241 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Mục tiêu (OKR) | Chu kỳ mục tiêu, mục tiêu các cấp, chỉ số – công thức, cập nhật tiến độ (check-in) | BGĐ; TP; VC | Thấp | GĐ3 – Kế hoạch |
| 242 | Base Goal/Review (chưa xác nhận) → M11 Đánh giá xếp loại KPI | Đánh giá mở rộng | Đánh giá đồng cấp, ma trận 9 ô | TP; HCTH | Thấp | GĐ1 – Xây dựng một phần (có đánh giá đồng nghiệp Mẫu 2A/2B; chưa có ma trận 9 ô) |
| 243 | Base Message (chưa xác nhận) → Tin nhắn | Tin nhắn | Nhắn tin 1–1; nhóm/kênh chat theo phòng, dự án | VC | Trung bình | GĐ2 – Kế hoạch |
| 244 | Base Message (chưa xác nhận) → Tin nhắn | Tin nhắn | Gửi tệp, xem lại tệp trong nhóm | VC | Trung bình | GĐ2 – Kế hoạch |
| 245 | Base Message (chưa xác nhận) → Tin nhắn | Tin nhắn | Ghim, xóa tin nhắn, tắt thông báo; quản trị, đóng nhóm | VC; Quản trị nhóm | Thấp | GĐ3 – Kế hoạch |
| 246 | Base Sign (chưa xác nhận) → Ký số | Ký số | Chữ ký điện tử nội bộ (ký nháy, ký duyệt hiển thị trên văn bản) | TP; BGĐ | Trung bình | GĐ2 – Kế hoạch |
| 247 | Base Sign (chưa xác nhận) → Ký số | Ký số | Tích hợp chữ ký số của nhà cung cấp dịch vụ chứng thực; ký ngay trong Đề xuất, Quy trình, Văn bản | BGĐ; VT | Trung bình | GĐ3 – Kế hoạch |
| 248 | Base Asset (chưa xác nhận) → Tài sản công | Tài sản | Danh mục tài sản; cấp phát, thu hồi, điều chuyển cho người/phòng | KT; HCTH | Trung bình | GĐ2 – Kế hoạch |
| 249 | Base Asset (chưa xác nhận) → Tài sản công | Tài sản | Kiểm kê, mã QR tài sản | KT; HCTH | Thấp | GĐ3 – Kế hoạch |
| 250 | Base Finance/Expense (chưa xác nhận) → Tài chính – chi tiêu | Chi tiêu | Theo dõi tạm ứng – hoàn ứng, dự toán chi theo nguồn và kỳ (đề nghị tạm ứng/thanh toán dùng M03 ở GĐ1) | VC; KT; BGĐ | Trung bình | GĐ3 – Kế hoạch |
| 251 | Base Finance/Expense (chưa xác nhận) → Tài chính – chi tiêu | Kế toán | Hệ thống tài khoản, kỳ kế toán, báo cáo tài chính | KT | Thấp | GĐ3 – Kế hoạch |
| 252 | Base Table/Service (chưa xác nhận) → Dữ liệu dùng chung & biểu mẫu công khai | Dữ liệu dùng chung | Bảng dữ liệu dùng chung tham chiếu trong biểu mẫu; biểu mẫu công khai cho người ngoài | QTHT | Thấp | GĐ3 – Kế hoạch |
| 253 | Bổ sung (không có trên Base) → Tiếp công dân & đơn thư KN-TC | Tiếp công dân | Sổ tiếp công dân (định kỳ, đột xuất) | Cán bộ tiếp công dân; BGĐ | Cao | GĐ2 – Kế hoạch |
| 254 | Bổ sung (không có trên Base) → Tiếp công dân & đơn thư KN-TC | Đơn thư | Tiếp nhận, phân loại đơn thư (khiếu nại, tố cáo, kiến nghị, phản ánh) | VT; Cán bộ tiếp công dân | Cao | GĐ2 – Kế hoạch |
| 255 | Bổ sung (không có trên Base) → Tiếp công dân & đơn thư KN-TC | Đơn thư | Giao xử lý, theo dõi thời hạn giải quyết, kết quả trả lời | BGĐ; TP | Cao | GĐ2 – Kế hoạch |
| 256 | Bổ sung (không có trên Base) → Tiếp công dân & đơn thư KN-TC | Báo cáo | Báo cáo định kỳ công tác tiếp công dân, giải quyết đơn thư | HCTH; BGĐ | Trung bình | GĐ2 – Kế hoạch |
| 257 | Bổ sung (không có trên Base) → Quản lý dự án ĐTXD | Danh mục dự án | Thông tin chung dự án (quyết định đầu tư, tổng mức, nguồn vốn, giai đoạn) | QLCTXD; KH-TC; BGĐ | Cao | GĐ2 – Kế hoạch |
| 258 | Bổ sung (không có trên Base) → Quản lý dự án ĐTXD | Vốn | Kế hoạch vốn và giải ngân theo dự án, nguồn vốn | KH-TC | Cao | GĐ2 – Kế hoạch |
| 259 | Bổ sung (không có trên Base) → Quản lý dự án ĐTXD | Hợp đồng | Hợp đồng, nhà thầu, bảo lãnh | KH-TC; QLCTXD | Cao | GĐ2 – Kế hoạch |
| 260 | Bổ sung (không có trên Base) → Quản lý dự án ĐTXD | Thực hiện | Tiến độ thi công, nghiệm thu, hồ sơ pháp lý theo giai đoạn | QLCTXD | Trung bình | GĐ2 – Kế hoạch |
| 261 | Bổ sung (không có trên Base) → Quản lý dự án ĐTXD | Báo cáo | Báo cáo giám sát, đánh giá đầu tư định kỳ | KH-TC; BGĐ | Trung bình | GĐ3 – Kế hoạch |
| 262 | Bổ sung (không có trên Base) → Hồ sơ bồi thường GPMB | Hồ sơ | Hồ sơ hộ bị ảnh hưởng, thửa đất theo dự án | BT&PTQĐ | Cao | GĐ2 – Kế hoạch |
| 263 | Bổ sung (không có trên Base) → Hồ sơ bồi thường GPMB | Tiến trình | Theo dõi các bước bồi thường (thông báo thu hồi, kiểm đếm, lập – công khai – phê duyệt phương án, chi trả, bàn giao mặt bằng) | BT&PTQĐ; BGĐ | Cao | GĐ2 – Kế hoạch |
| 264 | Bổ sung (không có trên Base) → Hồ sơ bồi thường GPMB | Chi trả | Theo dõi chi trả, tái định cư, quỹ đất | BT&PTQĐ; KH-TC | Trung bình | GĐ3 – Kế hoạch |
| 265 | Bổ sung (không có trên Base) → Hồ sơ bồi thường GPMB | Bản đồ | Bản đồ ranh giới giải phóng mặt bằng | BT&PTQĐ | Thấp | GĐ3 – Kế hoạch |
| 266 | Bổ sung (không có trên Base) → Kho lưu trữ | Lưu trữ | Nộp lưu hồ sơ vào lưu trữ cơ quan, mục lục, thời hạn bảo quản; mượn – trả hồ sơ | VT; VC | Trung bình | GĐ3 – Kế hoạch |
| 267 | Bổ sung (không có trên Base) → Đào tạo nội bộ | Đào tạo | Khóa học nội bộ trực tuyến, tài liệu học tập | HCTH; VC | Thấp | GĐ3 – Kế hoạch |

---

## 6. CÁC MODULE BỔ SUNG PHÁT HIỆN KHI KHẢO SÁT (ĐẶC THÙ BAN QLDA)

Base.vn là nền tảng quản trị dành chủ yếu cho doanh nghiệp; đối chiếu với chức năng, nhiệm vụ của Ban QLDA ĐTXD cấp phường và 04 phòng chuyên môn, nhóm khảo sát nhận diện các nghiệp vụ sau **không có phân hệ Base tương đương trực tiếp** hoặc Base chỉ đáp ứng một phần.

| STT | Module bổ sung | Phòng chủ trì | Lý do cần thiết | Base có thể đáp ứng đến đâu | Đề xuất giai đoạn |
|---|---|---|---|---|---|
| 1 | **Văn bản – văn thư** (sổ đến/đi, cấp số, trình ký, ban hành) | HCTH | Nghiệp vụ bắt buộc của cơ quan nhà nước; bước "Trình, ban hành" trong quy trình chuẩn chưa nằm trên Base [NB] | Base Office/E-Office có phần lớn tính năng nhưng chưa xác nhận đơn vị dùng; cần bám thể thức Nghị định 30/2020/NĐ-CP | **GĐ1 (M07)** |
| 2 | **Tiếp công dân & đơn thư khiếu nại, tố cáo, kiến nghị, phản ánh** | HCTH, BT&PTQĐ | Công tác bồi thường GPMB phát sinh nhiều đơn thư; cần sổ tiếp công dân, theo dõi thời hạn giải quyết, báo cáo định kỳ | Có thể mô phỏng bằng Workflow/Service nhưng không có sổ, phân loại, thời hạn theo quy định | **GĐ2** |
| 3 | **Quản lý dự án ĐTXD** (danh mục dự án, kế hoạch vốn, giải ngân, hợp đồng, nhà thầu, tiến độ, nghiệm thu, hồ sơ pháp lý theo giai đoạn) | QLCTXD, KH-TC | Nhiệm vụ cốt lõi của Ban; hiện theo dõi trên bảng tính/báo cáo giấy [SL] | Base Project quản lý tiến độ/ngân sách kiểu doanh nghiệp; không có kế hoạch vốn đầu tư công, giải ngân theo nguồn vốn | **GĐ2** (báo cáo giám sát đầu tư: GĐ3) |
| 4 | **Hồ sơ bồi thường, hỗ trợ, tái định cư – GPMB** | BT&PTQĐ | Theo dõi từng hộ/thửa qua các bước: thông báo thu hồi, kiểm đếm, lập – công khai – thẩm định – phê duyệt phương án, chi trả, bàn giao mặt bằng | Không có | **GĐ2** (chi trả, tái định cư, bản đồ: GĐ3) |
| 5 | **Kho lưu trữ** (lập hồ sơ công việc, danh mục hồ sơ, nộp lưu, thời hạn bảo quản, mượn – trả) | HCTH | Yêu cầu của công tác lưu trữ cơ quan | Base Office có kho/sổ/cây tài liệu kiểu doanh nghiệp | **GĐ2** (lập hồ sơ) / **GĐ3** (lưu trữ cơ quan) |
| 6 | **Tài sản công** | KH-TC, HCTH | Quản lý tài sản, công cụ dụng cụ theo chế độ tài sản công | Base Asset (danh mục, QR) – chưa xác nhận đơn vị dùng | **GĐ2/GĐ3** |
| 7 | **Ký số văn bản** | HCTH, BGĐ | Văn bản đi điện tử có giá trị pháp lý | Base Sign tích hợp nhiều nhà cung cấp chữ ký số | **GĐ3** (chữ ký nội bộ: GĐ2) |
| 8 | **Đào tạo nội bộ** | HCTH | Bồi dưỡng chuyên môn, phổ biến quy chế | Base Academy (chỉ có tên trên trang chủ) | **GĐ3** |
| 9 | **Kênh thông báo ngoài** (email, Zalo), **ứng dụng di động**, **SSO/2FA** | QTHT | Nhận thông báo khi ở hiện trường; tăng cường bảo mật | Base có ứng dụng di động, 2FA, email | **GĐ2/GĐ3** |

---

## 7. THÔNG TIN CẦN ĐƠN VỊ CUNG CẤP THÊM

Để nâng tài liệu lên phiên bản 1.0, đề nghị người phụ trách Base quản trị (Phòng HCTH) cung cấp các thông tin dưới đây. **Lưu ý bảo mật**: che (làm mờ) số điện thoại, CCCD, số tài khoản, mức lương trên ảnh chụp; không gửi mật khẩu.

### 7.1. Xác nhận phạm vi sử dụng

| STT | Nội dung cần xác nhận | Hình thức |
|---|---|---|
| 1 | Danh sách ứng dụng đang bật trong tài khoản Base của đơn vị (màn hình danh sách ứng dụng/menu ứng dụng) | Ảnh chụp |
| 2 | Đơn vị có dùng Base Office, Meeting, Booking, Drive, Goal, Review, Message, Checkin, Sign… không? | Trả lời Có/Không cho từng ứng dụng |
| 3 | Phiên bản giao diện đang dùng (tên cũ Wework/Inside hay tên mới Task/Townhall) | Ảnh chụp trang chủ sau đăng nhập |
| 4 | "Biểu mẫu thống kê báo cáo tự động" đang làm trên ứng dụng nào | Mô tả + ảnh chụp mẫu báo cáo |
| 5 | Có dùng ứng dụng tên "Base Insight" hay tên tương tự không | Ảnh chụp nếu có |

### 7.2. Ảnh chụp màn hình theo phân hệ

| Phân hệ | Màn hình cần chụp |
|---|---|
| Base Account | Danh sách tài khoản; trang chi tiết một tài khoản; danh sách nhóm; màn hình cơ cấu tổ chức/sơ đồ phòng ban; danh mục vị trí việc làm/chức danh; màn hình phân quyền ứng dụng và App Admin; tab Bảo mật hệ thống; thiết lập giờ làm việc |
| Base Wework | Danh sách phòng ban/dự án; một dự án ở các chế độ xem (danh sách, Kanban, Gantt); chi tiết một công việc (đầy đủ các vùng); hộp thoại tạo công việc; màn hình cập nhật kết quả, % hoàn thành; màn hình duyệt hoàn thành (nếu bật); "Việc của tôi"; báo cáo thành viên; cấu hình dự án (vai trò, trường tùy chỉnh, duyệt, đánh giá) |
| Base Request | Danh sách nhóm đề xuất đang cấu hình; biểu mẫu và luồng duyệt của từng nhóm (đặc biệt nhóm liên quan "Đi họp công tác bên ngoài cơ quan"); chi tiết một đề xuất đang chờ duyệt; menu trái (của tôi/cần duyệt/theo dõi); màn hình báo cáo |
| Base Timeoff | Danh sách nhóm nghỉ phép/vắng mặt; cấu hình người duyệt; biểu mẫu tạo đơn; màn hình Tổng quan; màn hình quỹ phép một người; thứ tự trừ phép |
| Base HRM | Danh sách nhân viên (cột đang hiển thị); hồ sơ chi tiết (tất cả tab); danh mục loại hợp đồng; cấu hình nhắc hết hạn; màn hình quyết định bổ nhiệm/tăng lương; báo cáo nhân sự |
| Base Workflow | Danh sách quy trình đã số hóa; sơ đồ bước của từng quy trình; chi tiết một phiếu; hộp thoại chuyển bước; cấu hình SLA, người phụ trách bước; báo cáo quy trình |
| Base Inside | Trang chủ (newsfeed); danh sách kênh; màn hình soạn bài các loại; một bài có bình luận; cấu hình quyền; có/không thống kê lượt xem |
| Base Square | Trang hỏi đáp; một câu hỏi có trả lời; danh sách chủ đề/chuyên mục; bảng xếp hạng |
| Ứng dụng di động | Màn hình chính và thông báo trên điện thoại (nếu viên chức có dùng) |

### 7.3. Dữ liệu cấu hình và nghiệp vụ

| STT | Nội dung | Mục đích |
|---|---|---|
| 1 | Danh sách phòng ban, chức danh, vị trí việc làm hiện khai báo trên Base (xuất Excel) | Khởi tạo M01 |
| 2 | Danh sách tài khoản (họ tên, email, phòng, chức danh, vai trò) – không kèm mật khẩu | Nhập CSV vào M01 |
| 3 | Danh sách loại đề xuất, biểu mẫu, luồng duyệt hiện hành | Cấu hình M03 |
| 4 | Danh sách quy trình đã số hóa trên Workflow, kèm sơ đồ bước | Cấu hình M06 |
| 5 | Loại nghỉ, chính sách phép năm, quy tắc thâm niên đang áp dụng; số dư phép hiện tại của từng người | Khởi tạo M04 |
| 6 | Bảng tổng hợp chấm điểm KPI tháng/quý gần nhất (bảng tính) và Mẫu 1A, 1B của QĐ 09 | Đối chiếu công thức M11 |
| 7 | Mẫu sổ văn bản đến/đi, quy tắc số – ký hiệu văn bản đang dùng | Cấu hình M07 |
| 8 | Khả năng xuất dữ liệu lịch sử từ Base (công việc, đề xuất, nghỉ phép) và nhu cầu chuyển dữ liệu | Kế hoạch chuyển đổi dữ liệu |
| 9 | Thời hạn hợp đồng sử dụng Base hiện tại | Lập kế hoạch chuyển đổi, chạy song song |

---

## 8. RỦI RO, GIẢ ĐỊNH VÀ KHUYẾN NGHỊ

| STT | Nội dung | Loại | Khuyến nghị |
|---|---|---|---|
| 1 | Nguồn công khai không mô tả đầy đủ giao diện; Base đang đổi tên sản phẩm | Rủi ro | Hoàn thành Mục 7 trước khi chốt thiết kế giao diện GĐ1 |
| 2 | Người dùng đã quen thao tác Base (Tạo đề xuất → chọn loại → điền → Lưu) | Giả định | Giữ trình tự thao tác tương tự để giảm đào tạo, nhưng dùng giao diện và tên gọi riêng |
| 3 | Dữ liệu KPI tháng/quý đang dựa trên Base | Rủi ro | Chạy song song tối thiểu 01 kỳ đánh giá tháng; đối chiếu kết quả M11 với cách tính hiện hành |
| 4 | Quy tắc "một người chủ trì", "duyệt hoàn thành", "đề nghị gia hạn" chặt hơn Base | Thay đổi nghiệp vụ | Ban hành hướng dẫn sử dụng kèm quyết định áp dụng hệ thống mới |
| 5 | Hệ thống tự vận hành tại đơn vị (không phải dịch vụ đám mây của nhà cung cấp) | Rủi ro vận hành | Sao lưu tự động hằng ngày + lưu bản sao ngoài máy chủ; diễn tập phục hồi định kỳ |
| 6 | Không sử dụng mã nguồn, thương hiệu, dữ liệu Base | Ràng buộc | Mọi tên gọi, biểu tượng, bố cục giao diện tự thiết kế; dữ liệu chuyển đổi do đơn vị tự xuất |

---

## PHỤ LỤC A. DANH MỤC NGUỒN CÔNG KHAI ĐÃ THAM KHẢO

*Truy cập ngày 07/12/2026. Nội dung đã được diễn đạt lại.*

**Trang sản phẩm (base.vn)**

- https://base.vn/ ; https://base.vn/sitemap.xml
- https://base.vn/platform/work ; https://base.vn/platform/hrm
- https://base.vn/app/task ; https://base.vn/app/request ; https://base.vn/app/project ; https://base.vn/app/eoffice ; https://base.vn/app/meeting ; https://base.vn/app/booking ; https://base.vn/app/square ; https://base.vn/app/townhall ; https://base.vn/app/chat ; https://base.vn/app/goal ; https://base.vn/app/review ; https://base.vn/app/hris ; https://base.vn/app/timesheet ; https://base.vn/app/payroll ; https://base.vn/app/e-hiring ; https://base.vn/app/workforce ; https://base.vn/app/esign ; https://base.vn/app/expense

**Trung tâm trợ giúp (help.base.vn)**

- Danh mục tổng: https://help.base.vn/support/solutions ; Base (EN): https://help.base.vn/support/solutions/63000158392
- Base Wework – giới thiệu và mục lục: https://help.base.vn/support/solutions/articles/63000284686 ; phân biệt Dự án/Phòng ban: …/articles/63000284689 ; Việc của tôi: …/articles/63000284731 ; Báo cáo thành viên: …/articles/63000284728 ; Cập nhật kết quả: …/articles/63000284704 ; Duyệt trước khi hoàn thành: …/articles/63000284693 ; thư mục VN: …/folders/63000232791
- Base Request – giới thiệu và mục lục: …/articles/63000284976 ; tạo đề xuất: …/articles/63000268710 ; xử lý đề xuất: …/articles/63000284948
- Base Workflow – giới thiệu và mục lục: …/articles/63000283947 ; giao diện: …/articles/63000268898 ; chuyển bước: …/articles/63000268951
- Base Account: …/folders/63000236494 (4 trang) ; Account 2.0: …/folders/63000238935
- Base HRM: …/folders/63000238396 (7 trang)
- Base Inside: …/folders/63000236535 (4 trang) ; bản VN: …/folders/63000232795
- Base Office: …/folders/63000236820 (3 trang) ; bản VN: …/folders/63000232794
- Base Timeoff (VN): …/folders/63000235355 (3 trang)
- Base Square (VN): …/folders/63000236541
- Base Message (VN): …/folders/63000232894
- Base Meeting: …/folders/63000232797 ; Base Drive: …/folders/63000236638 ; Base Goal: …/folders/63000235360 ; Base Checkin: …/folders/63000235694 ; Base Schedule: …/folders/63000235914 ; Base Sign: …/folders/63000236872 ; Base Table: …/folders/63000238500 ; Base Service: …/folders/63000238391 ; Base Asset: …/folders/63000236952 ; Base Finance: …/folders/63000237939

*(Dấu "…" thay cho tiền tố `https://help.base.vn/support/solutions`.)*

---

*Hết tài liệu – phiên bản 0.1 (dự thảo).*
