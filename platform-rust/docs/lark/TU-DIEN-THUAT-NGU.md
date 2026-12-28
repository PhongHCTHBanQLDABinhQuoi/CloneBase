# Từ điển thuật ngữ và rà soát chữ trên giao diện

> **Nhánh:** `docs/antigravity-dot4` · **Gói 3**
> **Phạm vi rà soát:** **402 tệp** (`.vue`, `.js`) trong `platform-rust/web/src/views/` thuộc **24 phân hệ không chứa dữ liệu cá nhân**: `admin`, `assets`, `attendance`, `automation`, `booking`, `chat`, `dashboard`, `delegation`, `docs`, `drive`, `esign`, `goals`, `kpi`, `meetings`, `news`, `onboarding`, `portal`, `recruit`, `requests`, `tables`, `tasks`, `timeoff`, `training`, `workflow`.
> **Loại trừ tuyệt đối:** không mở, không rà `hrm`, `payroll`, `citizen`, `gpmb`, `ipm`.
> **Nguyên tắc:** **chỉ lập danh sách và đề xuất chuẩn** — **KHÔNG sửa chuỗi trong mã nguồn**.

---

## 1. Tóm tắt kết quả rà soát

Nhìn chung hệ thống đã dùng tiếng Việt khá sạch và nhất quán ở nhiều chỗ tốt:
- **Không** còn dùng *“Tập tin”* (0 lượt) — đã thống nhất dùng **“Tệp”** (230 lượt).
- **Không** còn dùng nút *“Thoát”* (0 lượt) — chỉ dùng **“Đóng”** (61 lượt) hoặc **“Hủy”** (170 lượt).
- Hầu hết lượt xuất hiện `file` (214 lượt) là tên biến/thuộc tính HTML (`type="file"`, `file?.name`); chỉ có **1 chuỗi tiếng Anh ngắn lộ rõ** là huy hiệu `OK` tại `tasks/TaskImportView.vue:51`.

Các điểm **chưa nhất quán** đáng chú ý nhất tập trung ở:
1. Nhóm **hành động xác nhận / lưu**: *Lưu* (87) · *Lưu thay đổi* (19) · *Lưu lại* (4) · *Ghi lại* (1).
2. Nhóm **phê duyệt / bác bỏ**: *Phê duyệt* (10) vs *Duyệt* (22); *Không duyệt* (17) vs *Từ chối* (63); *Trả lại* (56) vs *Trả về* (20).
3. Nhóm **tải lại**: *Tải lại* (17) vs *Làm mới* (3).
4. Nhóm **thuộc tính trạng thái**: *Trạng thái* (146) vs *Tình trạng* (29).
5. Nhóm **email**: *Email* (36) vs *Thư điện tử* (10).
6. Nhóm **tệp đính kèm**: *Tệp đính kèm* (25) vs *Tài liệu đính kèm* (4).
7. Nhóm **xưng hô người**: *Nhân sự* (54) · *Người dùng* (31) · *Viên chức* (15) · *Nhân viên* (7) · *Cán bộ* (2).

---

## 2. Từ điển thuật ngữ chuẩn (theo hành chính nhà nước Việt Nam)

| # | Khái niệm | Các biến thể đang dùng (số lượt khớp) | **Chữ chuẩn đề nghị** | Quy tắc dùng ngắn gọn |
|---|---|---|---|---|
| 1 | Bỏ bản ghi khỏi hệ thống | *Xóa* (346) · *Gỡ* (4) · *Hủy bỏ* (1) | **Xóa** (bản ghi); **Gỡ** (liên kết/thành viên/vai trò) | Dùng **Xóa** khi mất bản ghi; dùng **Gỡ** khi tách quan hệ nhưng không xóa đối tượng gốc; không dùng *“Hủy bỏ”* cho nút (chỉ giữ trong văn phong danh mục pháp lý thanh lý). |
| 2 | Lưu dữ liệu biểu mẫu | *Lưu* (87) · *Lưu thay đổi* (19) · *Lưu lại* (4) · *Ghi lại* (1) | **Lưu** (hoặc **Lưu thay đổi** khi sửa) | Dùng **Lưu** cho nút mặc định; **Lưu thay đổi** khi đang sửa bản ghi có sẵn; **Lưu nháp** khi chưa gửi; **bỏ** *“Ghi lại”* và *“Lưu lại”* trên nút chính. |
| 3 | Đóng hộp thoại / bỏ thao tác | *Đóng* (61) · *Hủy* (170) · *Thoát* (0) | **Đóng** (hộp chỉ xem); **Hủy** (hộp đang nhập) | Phân định rõ: chỉ xem kết quả → **Đóng**; đang tạo/sửa → **Hủy**. Giữ tuyệt đối không dùng *“Thoát”*. |
| 4 | Tệp dữ liệu | *Tệp* (230) · *Tập tin* (0) · *File* (mã nguồn, không lộ UI) | **Tệp** | Giữ thống nhất **Tệp** trên mọi nhãn, thông báo, tiêu đề cột. Thay huy hiệu `OK` tiếng Anh bằng **Hợp lệ** hoặc **Đạt**. |
| 5 | Đính kèm trên phiếu / tin | *Tệp đính kèm* (25) · *Tài liệu đính kèm* (4) | **Tệp đính kèm** | Dùng **Tệp đính kèm** cho mọi ô tải lên (kể cả ảnh/PDF/Word); dùng *“Tài liệu”* chỉ khi nói riêng về hồ sơ nghiệp vụ/cuộc họp. |
| 6 | Người có thẩm quyền duyệt | *Người duyệt* (47) · *Người phê duyệt* (1) | **Người phê duyệt** (văn bản in/QĐ) / **Người duyệt** (giao diện bảng gọn) | Trong bảng, bộ lọc, cột hẹp thống nhất **Người duyệt**; trên mẫu in hành chính/KPI dùng đầy đủ **Người phê duyệt**. |
| 7 | Tờ trình điện tử | *Đề xuất* (183) · *Phiếu đề xuất* (2) | **Đề xuất** (UI) / **PHIẾU ĐỀ XUẤT** (bản in A4) | Đã hợp lý: dùng ngắn gọn **Đề xuất** trên màn hình và tiêu đề đầy đủ **PHIẾU ĐỀ XUẤT** khi in A4. |
| 8 | Đồng ý yêu cầu | *Duyệt* (22) · *Phê duyệt* (10) | **Phê duyệt** (nút hành động chính trên phiếu/đơn); **Duyệt** (khi không gian hẹp hoặc cụm từ) | Thống nhất **Phê duyệt** ở trang chi tiết văn bản, đề xuất, KPI, nghỉ phép để đúng văn phong hành chính. |
| 9 | Bác bỏ yêu cầu | *Từ chối* (63) · *Không duyệt* (17) | **Từ chối** | Thống nhất **Từ chối** thay cho *“Không duyệt”* (chỉ giữ *“Không đạt”* khi chấm chất lượng công việc). |
| 10 | Yêu cầu bổ sung / lùi bước | *Trả lại* (56) · *Trả về* (20) | **Trả lại** (để bổ sung); **Trả về bước trước** (luồng nhiều bước) | Dùng **Trả lại** cho đề xuất/phiếu/bảng công yêu cầu sửa; dùng **Trả về bước trước** riêng cho quy trình/tự động hóa. |
| 11 | Cập nhật lại danh sách | *Tải lại* (17) · *Làm mới* (3) | **Tải lại** | Thống nhất một nút **Tải lại** ở mọi trang và hộp lỗi; không trộn *“Làm mới”*. |
| 12 | Chỉnh nội dung bản ghi | *Sửa* (70) · *Chỉnh sửa* (8) | **Sửa** (nút); **Chỉnh sửa** (quyền chia sẻ) | Nút ngắn gọn thống nhất **Sửa**; giữ **Chỉnh sửa** cho tên mức quyền trong Kho tệp. |
| 13 | Tạo bản ghi mới | *Tạo mới* (4) · *Thêm mới* (1) · *Khởi tạo* (18) | **Tạo `<đối tượng>`** / **Thêm `<đối tượng>`**; **Khởi tạo** (riêng phiếu quy trình) | Ghi rõ đối tượng (ví dụ **Tạo đề xuất**, **Thêm ca**, **Giao việc**); hạn chế nút chỉ có chữ chung *“Tạo mới”*. |
| 14 | Tình trạng bản ghi | *Trạng thái* (146) · *Tình trạng* (29) | **Trạng thái** (vòng đời quy trình); **Tình trạng** (vật lý tài sản) | Chỉ dùng **Tình trạng** cho tài sản (tốt/hỏng/thanh lý) và báo cáo đọc/gửi thư; mọi luồng còn lại dùng **Trạng thái**. |
| 15 | Tổ chức trực thuộc | *Đơn vị* (69) · *Phòng ban* (20) · *Bộ phận* (2) | **Phòng ban** (cơ cấu tổ chức nội bộ); **Đơn vị** (cơ quan/tổ chức nói chung) | Dùng **Phòng ban** khi chọn/lọc phòng của Ban; dùng **Đơn vị** cho đơn vị cấp trên/cơ quan ngoài/bản in hành chính. |
| 16 | Nhân lực hệ thống | *Nhân sự* (54) · *Người dùng* (31) · *Viên chức* (15) · *Nhân viên* (7) · *Cán bộ* (2) | **Viên chức, người lao động** (chính thức QĐ/in ấn); **Nhân sự** (lọc/cột chung); **Tài khoản** (quản trị) | Hạn chế *“Nhân viên”* trong khu vực hành chính nhà nước (ngoài nhãn cũ *“Mã nhân viên”*, *“Nhân viên của tôi”* nếu cần giữ ổn định). |
| 17 | Cài đặt phân hệ | *Cấu hình* (75) · *Thiết lập* (13) | **Cấu hình** (thông số hệ thống/phân hệ); **Thiết lập** (cài đặt ban đầu như 2FA) | Thống nhất tên thẻ cài đặt là **Cấu hình** (hiện `attendance`, `docs`, `esign` dùng *Thiết lập*, còn `admin`, `tasks`, `timeoff`, `kpi` dùng *Cấu hình*). |
| 18 | Thư điện tử | *Email* (36) · *Thư điện tử* (10) | **Email** (nhãn ô nhập ngắn); **Thư điện tử** (văn bản hướng dẫn/bản in) | Tránh trộn lẫn hai cách gọi ngay trong cùng một phân hệ `admin` hoặc `docs`. |
| 19 | Xuất tệp bảng tính | *Xuất Excel* / *Xuất CSV* (35) | **Xuất Excel** (chỉ khi ra `.xlsx`); **Xuất CSV** (khi ra `.csv`) | Không gắn nhãn *“Excel”* nếu tệp thực tải về là `.csv` (tránh gây hiểu nhầm định dạng). |

---

## 3. Các chỗ không nhất quán cụ thể (kèm tên tệp và dòng)

### 3.1. *Lưu* / *Lưu lại* / *Ghi lại* / *Lưu thay đổi*
- `assets/AuditsTab.vue:17` — dùng *“Ghi lại”* trên modal `FieldsModal` tạo đợt kiểm kê (độc nhất toàn hệ thống → nên đổi thành **Tạo đợt kiểm kê** hoặc **Lưu**).
- `drive/DriveDocEditor.vue:32` — nút **“Lưu lại”** khi lưu lỗi (có thể đổi thành **Thử lưu lại** để phân biệt với nút lưu mới).
- `admin/SecretModal.vue:17` — nút **“Đã lưu lại, đóng”** (hợp ngữ cảnh nhắc người dùng cất mã hiện 1 lần, có thể giữ hoặc rút gọn **Tôi đã lưu, đóng**).
- `docs/DocsIncomingDetail.vue:168`, `admin/UserFormModal.vue:45` — dùng **“Lưu thay đổi”** khi sửa bản ghi (tốt, nên chuẩn hóa toàn bộ form sửa).
- `admin/GroupsTab.vue:49`, `admin/HolidaysTab.vue:30`, `admin/MailTab.vue:22` — dùng **“Lưu”** ngắn gọn.

### 3.2. *Xóa* / *Gỡ* / *Hủy bỏ*
- `admin/GroupsTab.vue:75` — nút **“Gỡ”** (gỡ thành viên khỏi nhóm — **đúng ngữ nghĩa**, nên giữ).
- `workflow/WfJobDrawer.vue:121` — nút **“Gỡ”** (gỡ liên kết đề xuất — **đúng ngữ nghĩa**, nên giữ).
- `admin/UsersTab.vue:204` — nhãn thao tác hàng loạt **“Gỡ vai trò”** (**đúng ngữ nghĩa**).
- `assets/assetsShared.js:19` — `'Phá dỡ, hủy bỏ'` (tên phương thức thanh lý hành chính, không phải nút UI → giữ nguyên).
- `admin/BackupsTab.vue:19` — nút **“Xóa”** (xóa vĩnh viễn bản sao lưu — đúng).

### 3.3. *Tệp* / *Tập tin* / *File* & chữ tiếng Anh sót lại
- `tasks/TaskImportView.vue:51` — **`<StatusChip v-else tone="done">OK</StatusChip>`** → **NÊN ĐỔI** sang **Hợp lệ** hoặc **Đạt**.
- Kiểm tra toàn bộ 402 tệp: **không** có *“Tập tin”*; tất cả nhãn người dùng đều dùng **“Tệp”** (`admin/BackupsTab.vue:30`, `timeoff/TimeoffTemplatesTab.vue:74`, `workflow/WfJobDrawer.vue:79`).

### 3.4. *Người duyệt* / *Người phê duyệt*
- 47 vị trí dùng **“Người duyệt”**, ví dụ: `attendance/RequestDrawer.vue:27`, `attendance/RequestsTab.vue:108`, `news/NewsAdminModals.vue:37`.
- Duy nhất 1 vị trí dùng **“Người phê duyệt”**: `kpi/KpiEvaluation.vue:243` (`label: 'Ý kiến người phê duyệt'`). Nên thống nhất theo quy tắc ở Mục 2 (#6).

### 3.5. *Phê duyệt* / *Duyệt* và *Từ chối* / *Không duyệt*
- `kpi/KpiAnnualDetail.vue:51`, `kpi/KpiEvaluation.vue:128` — dùng nút **“Phê duyệt”**.
- `attendance/RequestDrawer.vue:53`, `attendance/TimesheetTab.vue:22`, `booking/BookingDetailDrawer.vue:115` — dùng nút **“Duyệt”**.
- `attendance/RequestDrawer.vue:54`, `attendance/shared.js:14`, `recruit/RecruitPlansTab.vue:103,299` — dùng **“Không duyệt”**, trong khi 63 vị trí khác (`assets/MineTab.vue:14`, `admin/SecurityLogTab.vue:37`...) dùng **“Từ chối”** → nên chuẩn hóa về **Từ chối**.

### 3.6. *Tải lại* / *Làm mới*
- `dashboard/DashboardBoardView.vue:12` — nút **`<span>Làm mới</span>`**.
- Các phân hệ khác (17 lượt, như `admin/RoleMatrix.vue:82,87`) dùng **“Tải lại”** → đổi `DashboardBoardView.vue:12` thành **Tải lại** để thống nhất.

### 3.7. *Tệp đính kèm* / *Tài liệu đính kèm*
- 25 lượt dùng **“Tệp đính kèm”** (`chat/chatUtils.js:58`, `chat/ConversationPane.vue:39`...).
- 4 lượt dùng **“Tài liệu đính kèm”**: `meetings/MeetingFormModal.vue:50`, `requests/RequestFormModal.vue:79`, `requests/RequestTypeEditorView.vue:29`, `workflow/WfJobFormModal.vue:34` → cân nhắc giữ **Tài liệu đính kèm** riêng cho `meetings` (hồ sơ họp), còn biểu mẫu đính tệp chung thống nhất **Tệp đính kèm**.

### 3.8. *Trạng thái* / *Tình trạng*
- `admin/MailTab.vue:27` — tiêu đề **`Tình trạng gửi thư`** (ổn trong ngữ cảnh báo cáo).
- `assets/AssetDrawer.vue:128,138,333` — dùng **`Tình trạng`** cho tình trạng tài sản vật lý (đúng ngữ nghĩa).
- Mọi phân hệ quy trình/đề xuất/công việc/API (`admin/ApiTab.vue:170`, `admin/InvitesTab.vue:43`) đều dùng **`Trạng thái`** (đúng).

### 3.9. *Cấu hình* / *Thiết lập*
- `admin/BackupsTab.vue:31`, `admin/MailTab.vue:29` — dùng **“Cấu hình”**.
- `attendance/ConfigTab.vue:12,59` — dùng **“Thiết lập”** / **“Sửa thiết lập”** (cùng nghĩa với *Cấu hình*). Nên thống nhất **Cấu hình** cho mọi tên thẻ và nút chỉnh tham số.

### 3.10. *Email* / *Thư điện tử*
- `admin/MailTab.vue:29,39`, `admin/SettingsTab.vue:58` — dùng **“Email”**.
- `docs/DocsOutgoingEsignSends.vue:34,37,76` — dùng **“Thư điện tử”**.
- Đề nghị: dùng **Thư điện tử** cho tiêu đề khối/chức năng chính và **Email** cho ô nhập địa chỉ ngắn (`email@...`).

### 3.11. *Đề xuất* / *Phiếu đề xuất*
- `requests/RequestPrintSheet.vue:4,7` — dùng `'PHIẾU ĐỀ XUẤT'` trên tiêu đề trang in A4 (**đúng chuẩn hành chính**).
- Các màn hình danh sách/biểu mẫu còn lại dùng ngắn gọn **Đề xuất**.

---

## 4. Gợi ý thứ tự chuẩn hóa cho phiên viết mã sau

1. **Ưu tiên cao (1 phút sửa, hiệu quả rõ):**
   - `tasks/TaskImportView.vue:51`: đổi `OK` → **Hợp lệ**.
   - `dashboard/DashboardBoardView.vue:12`: đổi `Làm mới` → **Tải lại**.
   - `assets/AuditsTab.vue:17`: đổi `Ghi lại` → **Lưu** (hoặc **Tạo đợt kiểm kê**).
   - `kpi/KpiEvaluation.vue:243`: thống nhất `Người phê duyệt` vs `Người duyệt` theo mẫu in/UI.
2. **Ưu tiên trung bình (gom trong 1 PR chuẩn hóa từ vựng):**
   - Thống nhất `Không duyệt` → **Từ chối** tại `attendance/RequestDrawer.vue:54`, `attendance/shared.js:14`, `recruit/RecruitPlansTab.vue:103,299`.
   - Thống nhất tên thẻ `Thiết lập` → **Cấu hình** ở `attendance/ConfigTab.vue:12,59` (và đối chiếu `docs`, `esign`).
   - Kiểm tra các nút nhãn *“Excel”* có thực xuất `.xlsx` hay `.csv` (tránh gây hiểu nhầm).
3. **Giữ nguyên (không sửa):**
   - Các nút **Gỡ** ở `admin/GroupsTab.vue:75`, `workflow/WfJobDrawer.vue:121`, `admin/UsersTab.vue:204` (đúng ngữ nghĩa gỡ liên kết).
   - **Tình trạng** ở `assets/AssetDrawer.vue` (đúng cho tình trạng vật lý tài sản).
   - **PHIẾU ĐỀ XUẤT** ở `requests/RequestPrintSheet.vue` (đúng chuẩn in A4).
