# Từ điển thuật ngữ và rà soát chữ trên giao diện

> **Nhánh:** `docs/antigravity-dot5` (cập nhật phép đếm §4.1 ngày 28/12/2026 từ bản Đợt 4)
> **Phạm vi rà soát:** **453 tệp** (`.vue`, `.js`) thuộc **24 phân hệ không chứa dữ liệu cá nhân** (`admin`, `assets`, `attendance`, `automation`, `booking`, `chat`, `dashboard`, `delegation`, `docs`, `drive`, `esign`, `goals`, `kpi`, `meetings`, `news`, `onboarding`, `portal`, `recruit`, `requests`, `tables`, `tasks`, `timeoff`, `training`, `workflow` — gồm cả các tệp `*View.vue` cấp đầu) và `config/modulesRegistry.js`.
> **Loại trừ tuyệt đối:** không mở, không rà `hrm`, `payroll`, `citizen`, `gpmb`, `ipm`.
> **Nguyên tắc:** **chỉ lập danh sách và đề xuất chuẩn** — **KHÔNG sửa chuỗi trong mã nguồn**. Cột **Chữ chuẩn đề nghị** được giữ nguyên từ Đợt 4 chờ HCTH quyết định.

---

## 1. Cách đếm (để kiểm lại được)

Đợt 4 đếm **không phân biệt chữ hoa/thường** và **gộp chung nhãn nút với câu văn mô tả**, làm sai lệch 5 biến thể (*Ghi lại*, *Hủy bỏ*, *Người phê duyệt*, *Phiếu đề xuất*, *Bộ phận*). Đợt 5 đếm lại bằng quy tắc chặt hơn:

- **Phân biệt chữ hoa / chữ thường** (`-CaseSensitive`) và **khớp trọn từ** (ranh giới Unicode).
- **Bỏ qua dòng chú thích** (`//`, `/*`, `*`, `<!--`).
- **Tách riêng 3 loại xuất hiện:**
  - **(a) Nhãn nút / cột / thẻ:** chuỗi trong `<button>`, `<BaseButton>`, `<th>`, `label:`, `ok-text=`, `cancel-text=`, `title=`, `<StatusChip>`, `<NRadio>`, tiêu đề `<h1>`–`<h4>`. **Chỉ loại (a) mới tính là “chữ trên nút / nhãn giao diện”.**
  - **(b) Câu văn mô tả:** chuỗi trong `message=`, `subtitle=`, `description=`, `placeholder=`, `<p>`, `<li>`, dòng `.faint`.
  - **(c) Hằng nghiệp vụ trong `.js` / giá trị object:** chuỗi gán vào mảng/object JS không phải `label`/`title`/`okText`.

Ký hiệu trong bảng dưới: `a / b / c` tương ứng ba loại trên.

---

## 2. Từ điển thuật ngữ chuẩn (đã đếm lại ngày 28/12/2026)

| # | Khái niệm | Các biến thể đang dùng (`a / b / c` — chỉ `a` là nhãn UI) | **Chữ chuẩn đề nghị** | Quy tắc dùng ngắn gọn |
|---|---|---|---|---|
| 1 | Bỏ bản ghi khỏi hệ thống | *Xóa* (`209 / 55 / 7`) · *Gỡ* (`11 / 4 / 0`) · *Hủy bỏ* (`0 / 0 / 0`) | **Xóa** (bản ghi); **Gỡ** (liên kết/thành viên/vai trò) | Dùng **Xóa** khi mất bản ghi; dùng **Gỡ** khi tách quan hệ nhưng không xóa đối tượng gốc. *(Chữ thường `'Phá dỡ, hủy bỏ'` ở `assets/assetsShared.js:19` là tên phương thức thanh lý, không phải nhãn nút.)* |
| 2 | Lưu dữ liệu biểu mẫu | *Lưu* (`198 / 14 / 8`) · *Lưu thay đổi* (`16 / 1 / 0`) · *Lưu lại* (`1 / 0 / 0`) · *Ghi lại* (`0 / 0 / 0`) · *Lưu nháp* (`6 / 1 / 1`) | **Lưu** (hoặc **Lưu thay đổi** khi sửa) | Dùng **Lưu** cho nút mặc định; **Lưu thay đổi** khi sửa bản ghi có sẵn; **Lưu nháp** khi chưa gửi. *(`assets/AuditsTab.vue:17` thực tế nút ghi `ok-text="Tạo đợt"`; chữ `"ghi lại"` nằm trong câu mô tả.)* |
| 3 | Đóng hộp thoại / bỏ thao tác | *Đóng* (`70 / 4 / 0`) · *Hủy* (`210 / 8 / 5`) · *Thoát* (`0 / 0 / 0`) | **Đóng** (hộp chỉ xem); **Hủy** (hộp đang nhập) | Phân định rõ: chỉ xem kết quả → **Đóng**; đang tạo/sửa → **Hủy**. Giữ tuyệt đối không dùng *“Thoát”*. |
| 4 | Tệp dữ liệu | *Tệp* (`39 / 42 / 4`) · *Tập tin* (`0 / 0 / 0`) · *File* (`0 / 0 / 0`) | **Tệp** | Đã sạch hoàn toàn *“Tập tin”* và *“File”* viết hoa trong chuỗi hiển thị. Riêng huy hiệu `OK` ở `tasks/TaskImportView.vue:51` nên đổi sang **Hợp lệ**. |
| 5 | Đính kèm trên phiếu / tin | *Tệp đính kèm* (`9 / 6 / 1`) · *Tài liệu đính kèm* (`0 / 4 / 0`) | **Tệp đính kèm** | Thống nhất **Tệp đính kèm** cho mọi ô tải lên (kể cả ảnh/PDF/Word); dùng *“Tài liệu”* khi nói riêng về hồ sơ nghiệp vụ/cuộc họp. |
| 6 | Người có thẩm quyền duyệt | *Người duyệt* (`9 / 12 / 1`) · *Người phê duyệt* (`0 / 0 / 0`) | **Người phê duyệt** (văn bản in/QĐ) / **Người duyệt** (giao diện bảng gọn) | **Lưu ý cho HCTH:** chữ **“Người phê duyệt”** hiện **chưa xuất hiện ở đâu trong giao diện** (`0` lượt), nên đây là **đề xuất thêm chữ mới** chứ không phải sửa cho nhất quán. |
| 7 | Tờ trình điện tử | *Đề xuất* (`18 / 17 / 8`) · *Phiếu đề xuất* (`0 / 0 / 0`) | **Đề xuất** (UI) / **PHIẾU ĐỀ XUẤT** (bản in A4) | Đã hợp lý: giao diện dùng **Đề xuất**, riêng bản in A4 dùng tiêu đề in hoa **PHIẾU ĐỀ XUẤT** (`requests/RequestPrintSheet.vue:7`). |
| 8 | Đồng ý yêu cầu | *Duyệt* (`31 / 8 / 5`) · *Phê duyệt* (`13 / 4 / 2`) | **Phê duyệt** (nút hành động chính trên phiếu/đơn); **Duyệt** (khi không gian hẹp hoặc cụm từ) | Cân nhắc thống nhất **Phê duyệt** ở trang chi tiết văn bản, đề xuất, KPI, nghỉ phép để đúng văn phong hành chính. |
| 9 | Bác bỏ yêu cầu | *Từ chối* (`24 / 3 / 9`) · *Không duyệt* (`6 / 3 / 4`) | **Từ chối** | Thống nhất **Từ chối** thay cho *“Không duyệt”* (chỉ giữ *“Không đạt”* khi chấm chất lượng công việc). |
| 10 | Yêu cầu bổ sung / lùi bước | *Trả lại* (`31 / 1 / 3`) · *Trả về* (`3 / 3 / 2`) | **Trả lại** (để bổ sung); **Trả về bước trước** (luồng nhiều bước) | Dùng **Trả lại** cho đề xuất/phiếu/bảng công yêu cầu sửa; dùng **Trả về bước trước** riêng cho quy trình/tự động hóa. |
| 11 | Cập nhật lại danh sách | *Tải lại* (`12 / 0 / 0`) · *Làm mới* (`3 / 0 / 0`) | **Tải lại** | Thống nhất một nút **Tải lại** ở mọi trang và hộp lỗi; không trộn *“Làm mới”*. |
| 12 | Chỉnh nội dung bản ghi | *Sửa* (`123 / 68 / 6`) · *Chỉnh sửa* (`4 / 2 / 0`) | **Sửa** (nút); **Chỉnh sửa** (quyền chia sẻ) | Nút ngắn gọn thống nhất **Sửa**; giữ **Chỉnh sửa** cho tên mức quyền trong Kho tệp. |
| 13 | Tạo bản ghi mới | *Tạo mới* (`0 / 2 / 0`) · *Thêm mới* (`0 / 0 / 0`) · *Khởi tạo* (`7 / 1 / 1`) | **Tạo `<đối tượng>`** / **Thêm `<đối tượng>`**; **Khởi tạo** (riêng phiếu quy trình) | Các nút hiện tại đã ghi rõ đối tượng khá tốt (không còn nút trơ *“Tạo mới”* / *“Thêm mới”*). |
| 14 | Tình trạng bản ghi | *Trạng thái* (`86 / 39 / 0`) · *Tình trạng* (`11 / 5 / 2`) | **Trạng thái** (vòng đời quy trình); **Tình trạng** (vật lý tài sản) | Chỉ dùng **Tình trạng** cho tài sản (tốt/hỏng/thanh lý) và báo cáo đọc/gửi thư; mọi luồng còn lại dùng **Trạng thái**. |
| 15 | Tổ chức trực thuộc | *Đơn vị* (`13 / 27 / 0`) · *Phòng ban* (`4 / 9 / 0`) · *Bộ phận* (`1 / 0 / 0`) | **Phòng ban** (cơ cấu tổ chức nội bộ); **Đơn vị** (cơ quan/tổ chức nói chung) | *Bộ phận* chỉ có 1 lượt nhãn UI tại `config/modulesRegistry.js:123` (`label: 'Phòng / Bộ phận'`). |
| 16 | Nhân lực hệ thống | *Nhân sự* (`19 / 3 / 4`) · *Người dùng* (`3 / 7 / 1`) · *Viên chức* (`2 / 1 / 1`) · *Nhân viên* (`4 / 1 / 0`) · *Cán bộ* (`0 / 1 / 0`) | **Viên chức, người lao động** (chính thức QĐ/in ấn); **Nhân sự** (lọc/cột chung); **Tài khoản** (quản trị) | Hạn chế *“Nhân viên”* trong khu vực hành chính nhà nước. |
| 17 | Cài đặt phân hệ | *Cấu hình* (`21 / 2 / 0`) · *Thiết lập* (`12 / 1 / 0`) | **Cấu hình** (thông số hệ thống/phân hệ); **Thiết lập** (cài đặt ban đầu như 2FA) | Nên thống nhất tên thẻ cài đặt là **Cấu hình** (`attendance`, `docs`, `esign` hiện dùng *Thiết lập*). |
| 18 | Thư điện tử | *Email* (`3 / 6 / 0`) · *Thư điện tử* (`0 / 3 / 0`) | **Email** (nhãn ô nhập ngắn); **Thư điện tử** (văn bản hướng dẫn/bản in) | Giữ tách rõ ngữ cảnh nhãn ô nhập vs văn bản hướng dẫn. |
| 19 | Xuất tệp bảng tính | *Xuất Excel* (`29 / 0 / 0`) · *Xuất CSV* (`8 / 0 / 0`) | **Xuất Excel** (chỉ khi ra `.xlsx`); **Xuất CSV** (khi ra `.csv`) | Không gắn nhãn *“Excel”* nếu tệp thực tải về là `.csv`. |

---

## 3. Đính chính 5 mục từ Đợt 4

| Biến thể | Đợt 4 (gộp chung, không phân biệt hoa/thường) | Đợt 5 (phân biệt hoa/thường, tách `a / b / c`) | Thực tế |
|---|---|---|---|
| *Ghi lại* | `1` | `0 / 0 / 0` | Chữ thường `"ghi lại"` nằm trong câu mô tả tại `assets/AuditsTab.vue:17`; nút thật ghi `ok-text="Tạo đợt"`. |
| *Hủy bỏ* | `1` | `0 / 0 / 0` | Chữ thường `'Phá dỡ, hủy bỏ'` trong hằng `DISPOSE_METHODS` (`assets/assetsShared.js:19`), không phải nhãn nút. |
| *Người phê duyệt* | `1` | `0 / 0 / 0` | Chưa xuất hiện ở đâu trong 453 tệp đã rà. |
| *Phiếu đề xuất* | `2` | `0 / 0 / 0` | Chữ in hoa `PHIẾU ĐỀ XUẤT` dùng cho tiêu đề trang in A4 (`requests/RequestPrintSheet.vue:7`). |
| *Bộ phận* | `2` | `1 / 0 / 0` | 1 lượt nhãn UI tại `config/modulesRegistry.js:123` (`label: 'Phòng / Bộ phận'`). |

---

## 4. Điểm cần ưu tiên sửa cho phiên viết mã sau

1. `tasks/TaskImportView.vue:51`: đổi huy hiệu `OK` → **Hợp lệ**.
2. `dashboard/DashboardBoardView.vue:12` (cùng 2 vị trí *Làm mới* khác, gồm `DashboardView.vue:6` và `PortalView.vue:6`): thống nhất *Làm mới* → **Tải lại**.
3. `attendance/RequestDrawer.vue:54`, `attendance/shared.js:14`, `recruit/RecruitPlansTab.vue:103,299`: thống nhất *Không duyệt* → **Từ chối**.
4. `attendance/ConfigTab.vue:12,59` (và `docs`, `esign`): cân nhắc thống nhất *Thiết lập* → **Cấu hình**.
