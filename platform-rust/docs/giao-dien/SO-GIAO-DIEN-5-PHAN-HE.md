# So giao diện với Base: năm phân hệ nặng nhất

> Lập ngày **30/12/2026** (Đợt dài 4 — Việc 3).  
> **Năm phân hệ chọn theo [DEM-MAN-CAU-HINH.md](DEM-MAN-CAU-HINH.md):** `workflow`, `assets`, `tasks`,
> `goals`, `booking` — là năm phân hệ Base hở nhiều màn hình/mục cấu hình nhất trên tài liệu trợ giúp
> công khai `help.base.vn` (ngoài vùng cấm).  
> **Nguyên tắc:** **không chấm phần trăm**, chỉ liệt kê từng màn hình/nhóm màn Base có *(từ tài liệu
> công khai `help.base.vn` và các tệp `DOI-CHIEU-*.md`, **không đăng nhập Base**)* rồi đối chiếu thẳng
> ta có gì.

---

## 1. `workflow` ↔ Base Workflow

Nguồn Base: `LOP-CAU-HINH-BASE.md` + `help.base.vn` (`workflow`) · Nguồn ta: [workflow.md](workflow.md).

| # | Màn hình / khu vực của **Base Workflow** | **CloneBase `workflow`** đang có gì | Ghi chú khoảng cách |
|---:|---|---|---|
| 1 | **Bảng Kanban giai đoạn** (giai đoạn 1 → N + `Done` + `Failed`) | Có tab **Bảng theo bước** (Kanban) + **Phiếu** (danh sách 6 phạm vi, 7 thẻ trạng thái) | Ta tách danh sách & Kanban; không có cột thất bại dạng giai đoạn kéo-thả |
| 2 | **Cài đặt quy trình — 8 nhóm tùy chọn** (Vai trò · ~18 công tắc Tùy chỉnh quy trình · Hướng dẫn · Lưu trữ nhiệm vụ · Lịch làm việc riêng từng người · Hiển thị bảng · Bộ đếm · Webhook theo sự kiện) | **Trình thiết kế 5 thẻ** (`Thông tin · Các bước · Biểu mẫu · Quyền & tùy chọn · Mẫu email`) + nhập tệp + mẫu in | Chưa có: lịch làm việc riêng từng nhân viên; chính sách lưu trữ tự động theo điều kiện; 4 tùy chọn vị trí mã QR ngay trên quy trình |
| 3 | **Cấu hình cấp giai đoạn** (6 nhóm: Vai trò · Tùy chỉnh giai đoạn · Nhảy bước theo điều kiện · Thời hạn · Hướng dẫn · Danh sách kiểm) | Có người xử lý/cách giao việc, `auto_jump` điều kiện, hướng dẫn bước, danh sách việc cần làm (`checklist`), thời hạn ngày làm việc | Chưa có: SLA theo **giờ** để giao việc; hạn chi tiết **giờ:phút** khi chuyển bước (`DOI-CHIEU-BASE-API.md` §2.2) |
| 4 | **Trình dựng trường tùy chỉnh** (thêm trường đầu vào/ra, bảng, công thức) | Có đầy đủ trong thẻ `Biểu mẫu` (chữ, đoạn, số, tiền đọc chữ, ngày/giờ, chọn 1/n, người, bảng nhiều dòng nạp Excel, công thức, trường bảo mật) | Ngang tầm ở tạo trường; **chưa** có bài đăng cha bọc bình luận 2 tầng |
| 5 | **Liên kết sang Wework / Request / Office** | Có **Giao việc từ phiếu**, **Liên kết đề xuất**, **Trình ký điện tử** trong ngăn kéo chi tiết | Ta mạnh ở ký điện tử & chuyển tiếp sang quy trình khác |
| 6 | **Báo cáo & thống kê + người xử lý** | Có tab **Báo cáo quy trình** và tab **Người xử lý** + xuất Excel/CSV | Lý do thất bại dạng danh mục đã có trên `/ui` (`template.fail_reasons[]`) |

---

## 2. `assets` ↔ Base Asset

Nguồn Base: `help.base.vn` (`Base Asset`: 39 bài + API 17 endpoint) + `DOI-CHIEU-ASSET.md` · Nguồn ta: [assets.md](assets.md).

| # | Màn hình / khu vực của **Base Asset** | **CloneBase `assets`** đang có gì | Ghi chú khoảng cách |
|---:|---|---|---|
| 1 | **Sổ tài sản** (tìm, lọc, gán, xem chi tiết, mã tem) | Tab **Sổ tài sản** + **Của tôi** + tra nhanh theo mã `/assets/code/{mã}` + in tem QR SVG/PNG (2/3/4 cột) | Khớp sát; ta mạnh thêm tính **hao mòn tài sản công VN** |
| 2 | **Cài đặt >> Địa điểm** (có người quản lý & người theo dõi) | Tab **Danh mục** (`locations`) | Thiếu người theo dõi theo địa điểm |
| 3 | **Cài đặt >> Loại tài sản & Trường tùy chỉnh theo loại** | Có `categories` và hộp thoại **Trường tùy biến** (`FieldsModal`, 5 kiểu) | Trường tùy biến đang **dùng chung toàn bộ**, chưa tách riêng từng loại tài sản |
| 4 | **Cài đặt >> Hành động tùy chỉnh (`custom.actions`)** | Tab **Biến động** (6 nghiệp vụ chuẩn: Cấp phát, Điều chuyển, Thu hồi, Sửa chữa, Báo hỏng/mất, Thanh lý) | **Đóng cứng 6 loại biến động**, chưa cho cơ quan tự định nghĩa hành động mới |
| 5 | **Cài đặt >> Trạng thái tài sản (`statuses`)** | 4–7 trạng thái cố định (`in_use/unused/broken/...`) | **Chưa** cho cơ quan tự tạo trạng thái |
| 6 | **Cài đặt >> Nhà cung cấp (`vendors`)** | Chưa có danh mục nhà cung cấp tách riêng | Đang là chuỗi tự do |
| 7 | **Cài đặt >> Nhãn / Tags (`tags`)** | Chưa có màn quản lý nhãn | Thiếu |
| 8 | **Linh kiện / tồn kho (`stocks`) & đề xuất tài sản (`requests`/`request.purposes`) & lệnh bảo dưỡng lặp (`work.orders`)** | Có nhắc *"Đến hạn bảo dưỡng"*, kiểm kê (`AuditsTab`), báo cáo (`ReportsTab`), nhập CSV (`ImportTab`) | Thiếu kho linh kiện theo số lượng và luồng đề xuất mua/sửa gắn riêng trong `assets` |

---

## 3. `tasks` ↔ Base Wework

Nguồn Base: `help.base.vn` (`Base Wework`: 93 bài + API 33 endpoint) + `DOI-CHIEU-WEWORK.md` · Nguồn ta: [tasks.md](tasks.md).

| # | Màn hình / khu vực của **Base Wework** | **CloneBase `tasks`** đang có gì | Ghi chú khoảng cách |
|---:|---|---|---|
| 1 | **Dự án (`Project`) vs Phòng ban (`Team`)** — tách hai loại môi trường & view khác nhau | `/tasks/projects` & `/tasks/projects/:id` (**7 thẻ**) | **Chưa** tách rõ thực thể `metatype=project\|team` với bộ view khác nhau |
| 2 | **6 dạng hiển thị** (Stream · Period · List · Kanban · Gantt · Lịch biểu) | **4 dạng:** Danh sách (7 kiểu nhóm, 14 cột) · Kanban · **Gantt** (có SVG phụ thuộc `FS/SS/FF/SF` + mốc + xuất Excel) · Lịch tháng | Thiếu dạng xem *Stream* và *Period* riêng |
| 3 | **Mục tiêu trong dự án (Milestone)** | Có hình thoi mốc dự án ngay trên Gantt, xem/sửa tại `/tasks/projects/:id` | Khớp sát |
| 4 | **Cài đặt phân quyền thao tác / quyền xóa / quyền sửa việc của người nhận** | Có cờ `perm.*` theo việc & vai trò trong dự án | Chưa tách màn công tắc cấu hình cấp cơ quan *(đã dựng mockup `cau-hinh-khuon-tasks.html`)* |
| 5 | **Trường tùy chỉnh (gồm dạng bảng `custom.table` & công thức)** | Có 13 kiểu trường (có điều kiện hiện) | Thiếu **trường dạng bảng** và **công thức** trong công việc |
| 6 | **Nhân bản dự án / phòng ban** (10 nhóm tùy chọn giữ lại) | Có nhân bản dự án (đã sửa lỗi thiếu ngày bắt đầu ngày 26/12) | Ít tùy chọn chọn lọc từng nhóm khi nhân bản |
| 7 | **Báo cáo hiệu suất & công việc lặp lại & nhập Excel** | `/tasks/report` (3 thẻ), `/tasks/recurring`, `/tasks/team`, `/tasks/import` | Thiếu lặp theo ngày cuối tháng / thứ lần thứ N; thiếu trạng thái *Thất bại* có danh mục lý do |

---

## 4. `goals` ↔ Base Goal

Nguồn Base: `help.base.vn` (`Base Goal`: 24 bài + API 23 endpoint) + `DOI-CHIEU-GOAL.md` · Nguồn ta: [goals.md](goals.md).

| # | Màn hình / khu vực của **Base Goal** | **CloneBase `goals`** đang có gì | Ghi chú khoảng cách |
|---:|---|---|---|
| 1 | **Cây mục tiêu (Toàn công ty / Phòng / Cá nhân) & Mục tiêu của tôi** | 4 thẻ: **Toàn Ban · Theo phòng · Mục tiêu của tôi · Bảng điểm, xếp hạng** + cây thụt lề `parent_id` | Thiếu **liên kết chéo song song** với `parent_id` và **tách OKR vs KPI (`metatype`)** |
| 2 | **Cài đặt >> Chu kỳ** (tạo, đóng/mở, khóa cây) | Tab **Kỳ mục tiêu** (`PeriodsTab`): tạo, sửa, đóng/mở, khóa cây, xóa | Khớp sát |
| 3 | **Cài đặt >> Team / Phòng ban** | Dùng trực tiếp phòng ban từ danh bạ | Chưa có thực thể **Team** tách khỏi phòng ban |
| 4 | **Cài đặt >> Nhóm Metric · Metric · Công thức Metric** (Leading/Lagging, tự tính %) | KR có 4 kiểu (`number`, `percent`, `boolean`, **tự tính theo công việc**); `ext/config` chỉnh hệ số tạm tính | **Thiếu cả lớp thư viện `Metric` + nhóm Metric + công thức** |
| 5 | **Check-in & lịch sử check-in** | `CheckinModal` (nhanh 1 KR hoặc cả mục tiêu, **check-in hộ**, nhắc đến hạn) | Thiếu tiêu đề bắt buộc khi check-in và `confidence` 4 mức (`sure`) |
| 6 | **Cài đặt >> Đánh giá & trường tùy chỉnh Form đánh giá** | Có lãnh đạo đánh giá + bảng điểm xếp hạng (`ScoreboardTab`, xuất Excel) | Thiếu **trường tùy chỉnh** cho chu kỳ và cho form đánh giá |
| 7 | **Nhập / xuất Excel cây mục tiêu** | Có cả xuất Excel và nhập thử (`dry_run`) từ Excel | Khớp sát |

---

## 5. `booking` ↔ Base Booking

Nguồn Base: `help.base.vn` (`Base Booking`: 21 bài + API 4 endpoint) + `DOI-CHIEU-BOOKING-MEETING.md` · Nguồn ta: [booking.md](booking.md).

| # | Màn hình / khu vực của **Base Booking** | **CloneBase `booking`** đang có gì | Ghi chú khoảng cách |
|---:|---|---|---|
| 1 | **Lịch biểu tài nguyên** | Tab **Lịch tuần** (Xe công / Thiết bị / Phòng họp, **gộp chung cả cuộc họp**) | Khớp sát — mạnh ở chống trùng phòng hợp nhất |
| 2 | **Danh sách lượt đăng ký & duyệt** | Tab **Danh sách** (`Của tôi · Chờ tôi duyệt · Tất cả`, duyệt/từ chối nhanh trên dòng) | Chưa có **3 kiểu duyệt** (một người / song song / lần lượt) và người theo dõi duyệt thay |
| 3 | **Tùy chỉnh >> Cấu hình hệ thống** (sắp xếp trường form, hiển thị lịch) | Có `GET /api/booking/rules` ở backend *(cả hai giao diện cũ/mới chưa dùng — `booking.md`:10)* | Chưa có màn hình cấu hình toàn hệ thống cho booking |
| 4 | **Tùy chỉnh >> Tất cả tài nguyên & nhóm tài nguyên** (kèm ACL xem/đăng ký, SLA người duyệt) | Tab **Tài nguyên** (`BookingResourcesTab` + `BookingResourceFormModal`) | Nhóm/loại đóng cứng (`vehicle/equipment/room`); thiếu ACL xem/đăng ký theo phòng cho từng tài nguyên |
| 5 | **Tùy chỉnh >> Mục đích sử dụng (`purpose`)** + trường tùy chỉnh riêng theo mục đích | Ô `title` chữ tự do | **Chưa có** thực thể `purpose` riêng và trường tùy chỉnh theo mục đích |
| 6 | **Đặt lặp lại & báo cáo sử dụng** | Đặt batch tối đa 10 tài nguyên + lặp hằng ngày/tuần + **Báo cáo sử dụng theo tháng** + nhận/trả **km/nhiên liệu** | Thiếu lặp theo tháng và đơn lặp lại là thực thể riêng; ta **hơn** ở nhật ký km/xăng |

---

## 6. Ghi chú trung thực về phạm vi

- **Không có cột phần trăm** vì danh sách màn hình phía Base lấy từ các bài trợ giúp công khai
  `help.base.vn` (có thể bỏ sót hộp thoại phụ bên trong hậu đài trả phí).
- **Năm phân hệ được phép xem** đều có điểm mạnh riêng ở CloneBase (hao mòn tài sản công, chống trùng
  phòng họp hợp nhất + km/xăng, Gantt SVG có `FS/SS/FF/SF` + Excel, KR tự tính theo việc, ký điện tử
  trong quy trình). Khoảng cách lớn nhất với Base nằm nhất quán ở **lớp cấu hình mở** (`custom.actions`,
  `statuses`, `metric`, `purpose`, `ACL tài nguyên`, trường tùy chỉnh theo loại/mục đích).
