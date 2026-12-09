# Đặc tả thiết kế: Nghỉ phép & Chấm công (Lark Attendance & Timeoff)

> **Phân hệ:** `timeoff` + `attendance` (Nghỉ phép, Công tác & Chấm công, Phân ca) · **Đích triển khai:** `platform-rust`  
> **Trạng thái đối chiếu:** Kế thừa toàn bộ tính năng đợt 2–3 trong `07-RA-SOAT-DOI-CHIEU-BASE.md` & `08-DOI-CHIEU-CHUC-NANG-CHI-TIET.md` (nghỉ theo giờ, cộng phép hằng tháng, thứ tự trừ phép, quỹ nghỉ bù từ làm thêm, khóa đơn sau chốt công, chấm công IP, ca mở/ca bảo vệ, xác nhận bảng công tháng, duyệt nhiều cấp, xuất mẫu Word).  
> **Ranh giới bảo mật:** Đặc tả này chỉ thiết kế luồng nghiệp vụ, giao diện và hợp đồng API non-PII. Lý do nghỉ phép riêng tư, dữ liệu định vị/IP chi tiết, và liên thông sang bảng lương (`payroll`) do lõi Rust kiểm soát quyền nghiêm ngặt ở backend — **admin hệ thống không tự xem dữ liệu nhạy cảm cá nhân**, đồng nghiệp trên lịch chung chỉ thấy trạng thái "Nghỉ phép" hoặc "Công tác".

---

## 1. Bối cảnh & Mục tiêu nâng cấp

CloneBase đã có đầy đủ nghiệp vụ khu vực công cho Nghỉ phép và Chấm công: tính phép theo ngày làm việc (`calendar` hỗ trợ ngày lễ nửa ngày, ngày làm bù), tạo hộ đơn, quỹ nghỉ bù làm thêm giờ, mẫu đơn `.docx`, bảng công tháng xác nhận bởi viên chức và duyệt nhiều cấp.

Theo cảm hứng **Lark Attendance & Timeoff**, bản Rust gộp trải nghiệm 2 phân hệ này thành một không gian mượt mà hơn:
1. **Trung tâm Chấm công & Quỹ phép cá nhân (My Attendance & Leave Hub):** Xem đồng hồ chấm công theo ca hiện tại, số dư từng loại quỹ (Phép tồn năm trước có hạn dùng, Phép năm hiện tại, Quỹ nghỉ bù OT), và lịch sử biến động phép minh bạch.
2. **Thẻ tính giờ & Thứ tự trừ phép tức thời khi tạo đơn:** Khi chọn khoảng ngày/giờ xin nghỉ, biểu mẫu tự động tính số giờ/ngày làm việc bị trừ theo lịch cơ quan (bỏ qua cuối tuần, ngày lễ, tính 0.5 ngày lễ nửa ngày) và hiển thị rõ sẽ trừ vào quỹ nào trước (Phép tồn → Nghỉ bù → Phép năm).
3. **Lịch vắng mặt phòng ban (Team Leave Board):** Lưới lịch ngang theo tuần giúp Trưởng phòng phân công việc không bị chồng chéo khi có người nghỉ phép hoặc đi công tác ngoài cơ quan (`"Đi họp công tác bên ngoài cơ quan"` đồng bộ với Lịch họp Free/Busy).
4. **Bảng công tháng & Xác nhận 2 chiều (Monthly Timesheet Sign-off):** Viên chức kiểm tra các ngày bất thường (đi muộn/về sớm/thiếu lượt chấm), gửi đề nghị giải trình/bổ sung công ngay trên dòng ngày đó, rồi bấm **Xác nhận bảng công** trước khi khóa kỳ.

---

## 2. Điểm "Cảm hứng Lark" (Lark Attendance)

| Cơ chế Lark Attendance | Áp dụng cho Ban QLDA (`CloneBase`) |
|---|---|
| **Unified Clock-in & Shift Card** | Thẻ đầu trang hiển thị ca làm việc hôm nay (Hành chính 07:30–17:00 hoặc Ca bảo vệ), trạng thái vào/ra theo IP cơ quan, và nút chấm công / giải trình bổ sung công 1 chạm. |
| **Smart Leave Deduction Preview** | Khi tạo đơn nghỉ theo ngày hoặc theo giờ, hệ thống tính sẵn số ngày công thực trừ (dựa trên `calendar.workingDaysBetween`) và giải thích rõ thứ tự khấu trừ giữa các quỹ phép. |
| **Correction Request Inline** | Trên bảng công tháng, các ngày thiếu lượt hoặc về sớm có nút **"Giải trình / Bổ sung công"** đi thẳng vào luồng duyệt của Quản lý trực tiếp. |
| **Two-way Timesheet Confirmation** | Bảng công cuối tháng đi qua trạng thái: *Nháp* → *Gửi viên chức xác nhận (Sign-off)* → *Trưởng phòng duyệt* → *HCTH chốt & Khóa kỳ công* (tự động khóa sửa/tạo đơn nghỉ trong kỳ đã chốt). |
| **Privacy-Safe Team Calendar** | Đồng nghiệp xem lịch phòng chỉ thấy nhãn `Nghỉ phép` hoặc `Công tác`, tuyệt đối ẩn lý do cá nhân và không hiển thị thông tin y tế/gia đình. |

---

## 3. Luồng nghiệp vụ chi tiết

```mermaid
flowchart TD
    IN["1. Chấm công (IP Web / Máy chấm công CSV) & Ca làm việc"] --> TS["2. Tổng hợp Bảng công tháng"]
    LV["Đơn Nghỉ phép / Nghỉ bù / Làm thêm / Đi họp công tác"] -->|Duyệt + Ủy quyền scope timeoff| TS
    TS --> SIGN["3. Viên chức rà soát, giải trình bất thường & Bấm Xác nhận"]
    SIGN --> MGR["4. Duyệt bảng công nhiều cấp (Trưởng phòng -> HCTH)"]
    MGR --> LOCK["5. Chốt & Khóa kỳ công (Chặn sửa đơn phép trong kỳ đã khóa)"]
```

---

## 4. Trường dữ liệu đề xuất

> Kế thừa các bảng Node hiện có (`timeoff_requests`, `timeoff_balances`, `attendance_logs`, `attendance_shifts`, `attendance_timesheets`, …). Các mở rộng trải nghiệm kiểu Lark dùng tiền tố `rs_`:

### 4.1. Bảng giải trình bổ sung công theo ngày (`rs_att_corrections`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID phiếu giải trình |
| `user_id` | `INTEGER` / `BIGINT` | `NOT NULL`, index | Viên chức gửi giải trình |
| `work_date` | `TEXT` / `DATE` | `NOT NULL` | Ngày công cần bổ sung/giải trình |
| `correction_kind` | `TEXT` | `NOT NULL` | `missed_in` \| `missed_out` \| `field_work` \| `shift_swap` |
| `claimed_in_time` | `TEXT` | `NULL` | Giờ vào đề xuất (`HH:MM`) |
| `claimed_out_time` | `TEXT` | `NULL` | Giờ ra đề xuất (`HH:MM`) |
| `approver_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Quản lý trực tiếp duyệt |
| `acted_as_delegate` | `INTEGER` / `BOOLEAN` | `NOT NULL DEFAULT 0` | Cờ duyệt thay mặt |
| `status` | `TEXT` | `NOT NULL DEFAULT 'pending'` | `pending` \| `approved` \| `rejected` |
| `created_at` | `TEXT` / `TIMESTAMPTZ` | `NOT NULL` | Thời điểm tạo |

### 4.2. Trạng thái xác nhận bảng công tháng (`rs_att_timesheet_signoffs`)

| Cột | Kiểu (SQLite / PG) | Ràng buộc | Mô tả |
|---|---|---|---|
| `id` | `INTEGER` / `BIGINT` | `PK AUTOINCREMENT` | ID bản ghi xác nhận |
| `ym` | `TEXT` | `NOT NULL` | Kỳ công (`YYYY-MM`) |
| `user_id` | `INTEGER` / `BIGINT` | `NOT NULL` | Viên chức sở hữu bảng công |
| `status` | `TEXT` | `NOT NULL` | `open` \| `employee_confirmed` \| `dept_approved` \| `locked` |
| `confirmed_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm viên chức bấm xác nhận |
| `locked_at` | `TEXT` / `TIMESTAMPTZ` | `NULL` | Thời điểm HCTH chốt khóa kỳ công |

---

## 5. API đề xuất

### 5.1. Tuyến kế thừa từ Node
- Nghỉ phép: `GET/POST /api/timeoff`, `GET/PUT/DELETE /api/timeoff/:id`, `POST /api/timeoff/:id/approve|reject`, `GET /api/timeoff/balances`, `GET /api/timeoff/:id/docx`
- Chấm công: `POST /api/attendance/checkin`, `GET /api/attendance/my`, `GET/POST /api/attendance/shifts`, `GET /api/attendance/timesheet`, `POST /api/attendance/timesheet/confirm`, `POST /api/attendance/timesheet/lock`

### 5.2. Tuyến mở rộng cho Lark Attendance & Timeoff

| Method | Đường dẫn | Quyền kiểm tra | Mục đích |
|---|---|---|---|
| `POST` | `/api/timeoff/preview-deduction` | Đăng nhập | Tính trước số ngày/giờ làm việc thực tế sẽ trừ và phân bổ thứ tự trừ các quỹ phép trước khi nộp đơn. |
| `GET` | `/api/timeoff/team-calendar` | Đăng nhập (lọc theo phòng ban hoặc Ban) | Trả về lưới lịch vắng mặt (`leave` / `business_trip`) không kèm lý do riêng tư. |
| `POST` | `/api/attendance/corrections` | Đăng nhập (chặn nếu kỳ công `ym` đã `locked`) | Tạo phiếu giải trình/bổ sung lượt chấm công cho một ngày cụ thể. |
| `POST` | `/api/attendance/corrections/:id/decide` | Quản lý trực tiếp hoặc người nhận ủy quyền hợp lệ | Duyệt / Từ chối phiếu giải trình công. |

---

## 6. Ràng buộc bảo mật & Lưu ý triển khai Rust

1. **Khóa kỳ công tuyệt đối (`locked`):** Khi `rs_att_timesheet_signoffs` hoặc kỳ công ở trạng thái `locked`, mọi thao tác tạo/sửa/hủy đơn nghỉ phép hoặc giải trình công rơi vào tháng đó đều phải bị từ chối ở backend (`409 Conflict`).
2. **Ẩn lý do nhạy cảm trên Lịch chung & Thông báo:** Tuyến `team-calendar` chỉ trả về `{ user_id, date_from, date_to, kind: "leave" | "trip" }`; trường ghi chú/lý do nghỉ chỉ hiển thị cho người tạo, người duyệt trực tiếp và cán bộ nhân sự có quyền.
3. **Không truyền dữ liệu chấm công/lương nhạy cảm sang AI phụ hoặc công cụ ngoài:** Mọi phân tích chi tiết nối với `payroll` (tính công thức lương, phụ cấp) do AI chính thực hiện nội bộ trong Rust.
