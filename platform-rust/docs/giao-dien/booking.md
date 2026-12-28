# Giao diện `booking` — Đặt lịch phòng/xe/thiết bị : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/booking.js (558 dòng) · Tệp mới: platform-rust/web/src/views/BookingView.vue (187 dòng) + views/booking/ (8 tệp .vue, 1657 dòng: BookingWeekTab, BookingListTab, BookingResourcesTab, BookingResourceFormModal, BookingFormModal, BookingDetailDrawer, BookingActionModal, BookingReportTab) + views/booking/bookingShared.js + api/booking.js (39 dòng) · Ngày lập: 25/12/2026

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 84 · `/ui` đã Có: 84 · Một phần: 0 · Thiếu: 0 → mức phủ ≈ 100% (Có = 1, Một phần = 0,5) — chấm lại 28/12/2026 11:10
- **Đây là phân hệ được dựng lại đầy đủ nhất.** Toàn bộ 24 tuyến `/api/booking/*` mà giao diện cũ dùng đều đã có trong Rust và **đều được `/ui` mới gọi**, kể cả các việc khó: đặt lặp lại + đặt nhiều tài nguyên (batch + xem trước), nhóm lượt đặt (xem / duyệt cả nhóm / hủy từ lượt này), đổi tài nguyên, nhận (pickup) và trả kèm nhật ký nhiên liệu, quy định đặt, báo cáo tháng và hai kiểu xuất Excel.
- Điều hướng đã đủ: bộ lọc Danh sách nằm trên địa chỉ, nút Lùi đóng chi tiết, lọc được theo một tài nguyên, trang Tài nguyên có nút **Lịch**.
- Bản cũ cũng không dùng hết máy chủ: Rust có `GET /api/booking/rules` (bảng quy định toàn hệ thống) mà cả hai giao diện đều chưa dùng.
- **Tài liệu đối chiếu Base (`doi-chieu-base-C-office.md`, 15/12) đã lỗi thời cho phân hệ này**: nó ghi `rules`, `batch`, `group*`, `change-resource`, `pickup` là "Proxy-Node", nhưng `main.rs` nay merge cả `booking::routes_with` lẫn `booking::routes_rest` → **không tuyến nào còn nhờ Node** (chỉ `/api/files`, `/api/comments` trong ngăn kéo chi tiết là Node phục vụ qua cổng). Ước lượng "~55%" trong tài liệu đó cần cập nhật.

## 2. Bảng chức năng (theo giao diện cũ)

### A. Khung chung và điều hướng

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề "Đặt lịch tài nguyên" + mô tả; nút **Đặt lịch** | — | **Có** | `/ui` đặt tên trang là "Đặt phòng & xe" và thêm nút **Tải lại**. |
| 2 | Tab | **Lịch tuần · Danh sách (kèm số chờ duyệt) · Tài nguyên · Báo cáo sử dụng**; tab Báo cáo chỉ hiện với người quản lý | GET /api/booking/meta | **Có** | Ẩn/hiện Báo cáo theo `perms.manage`. `meta` trả `kinds[{value,label}]` (bỏ `room` khi chưa có bảng phòng họp), `statuses`, `categories`, `rooms_require_approval`, `perms{manage, approver}`, `has_meetings`, `features{batch,rules,pickup,fuel}`. |
| 3 | Số đếm | Số lượt **của tôi sắp tới** và **chờ tôi duyệt** | GET /api/booking/counts | **Có** | Trả đúng 2 khóa `{mine, approve}`. `mine` = lượt của tôi còn hiệu lực (`status open` + `when=upcoming`); `approve` = 0 nếu không phải người duyệt tài nguyên nào. `/ui` thêm 2 ô số bấm được, mở thẳng Danh sách theo phạm vi. |
| 4 | Điều hướng | Mở sẵn form đặt lịch khi vào bằng `?new=1` (từ thông báo, trang khác) | — | **Có** | `/ui` xóa `new` khỏi địa chỉ sau khi mở. |
| 5 | Điều hướng | Mở thẳng một lượt đặt từ thông báo / phân hệ khác | GET /api/booking/bookings/{id} | **Có** | Thông báo của máy chủ trỏ `/booking/{id}`; `/ui` nhận qua `?id=` và theo dõi thay đổi địa chỉ khi đang đứng sẵn ở trang. |
| 6 | Điều hướng | **Địa chỉ riêng cho chi tiết** (`/booking/:id`) để gửi liên kết, mở tab mới, nút Lùi của trình duyệt | — | **Có** (mở chi tiết thêm một mục lịch sử duyệt nên nút Lùi đóng ngăn kéo; `/booking/:id` và `?id=` gửi và mở tab mới được (dạng ngăn kéo, không tách trang riêng); chấm lại 26/12/2026 12:01) | Cần tuyến con `/booking/:id` (và giữ `?id=` để tương thích liên kết cũ). |

### B. Lịch tuần theo tài nguyên

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 7 | Bộ lọc | Chọn loại tài nguyên: **Xe công / Thiết bị / Phòng họp** | GET /api/booking/calendar?kind= | **Có** | Máy chủ ép về `vehicle` nếu `kind` lạ, và chỉ nhận `room` khi có bảng phòng họp. |
| 8 | Điều hướng | **Tuần trước · Tuần này · Tuần sau**; hiện "Tuần từ … đến …" | GET /api/booking/calendar?date= | **Có** | Máy chủ tự lùi về thứ Hai của tuần chứa `date`; trả `start, end, days[7], today`. |
| 9 | Điều hướng | **`kind` và `date` nằm trên địa chỉ** (gửi được liên kết một tuần cụ thể, giữ được khi F5) | — | **Có** (dùng `useUrlState` trong `BookingWeekTab.vue`) | Tham số `?kind=&date=`. |
| 10 | Lưới | Bảng: hàng = tài nguyên (tên + biển số / số chỗ / sức chứa / loại / nơi để), cột = 7 ngày; tô nền hôm nay, làm mờ ngày đã qua | GET /api/booking/calendar | **Có** | `resources[]` trong `calendar` chỉ có `id, kind, name, label, seats, plate_no, category, location`. |
| 11 | Lưới | Thẻ sự kiện trong ô: khung giờ (hoặc "Từ …" / "Đến …" / "Cả ngày" với lượt nhiều ngày), nhãn **Của tôi**, mục đích, người đặt + điểm đến; màu theo trạng thái | GET /api/booking/calendar | **Có** | `items[]`: `id, resource_kind, resource_id, title, start_at, end_at, status, destination, requester_id, requester_name, source('booking'\|'meeting'), link, mine`. Lượt kết thúc đúng 00:00 không vẽ vào ngày hôm sau. |
| 12 | Lưới | Bấm thẻ mở chi tiết lượt đặt | — | **Có** | |
| 13 | Lưới | Ở loại **Phòng họp**, lịch gồm cả cuộc họp đã đặt phòng; bấm mở **đúng cuộc họp đó** | GET /api/booking/calendar (kind=room) | **Có** (`BookingWeekTab.vue::openItem` đi theo `item.link`, thẻ không có `link` bị khóa) | Dùng `item.link` máy chủ trả (`/meetings/{id}`); cuộc họp người dùng không được xem có `link = null` và tiêu đề đã bị che → để thẻ không bấm được. |
| 14 | Lưới | Nút **+** trong ô ngày: đặt nhanh tài nguyên đó, ngày đó (mặc định 08:00–11:00) | (mở form) | **Có** | Chỉ hiện từ hôm nay trở đi. |
| 15 | Chú thích | Dải màu trạng thái (Chờ duyệt · Đã duyệt · Đã hoàn thành, thêm Cuộc họp khi xem phòng) | — | **Có** | |
| 16 | Trạng thái rỗng | Thông điệp riêng khi chưa có tài nguyên loại đó, phòng họp thì chỉ đường sang Lịch họp | — | **Có** (Lịch tuần phòng họp rỗng: "Thêm phòng họp tại mục Cuộc họp"; chấm lại 26/12/2026 12:01) | Thêm câu "Thêm phòng tại Lịch họp" khi `kind = room`; `/ui` đã có dòng ghi chú phòng họp ở cuối nhưng không ở ô rỗng. |

### C. Danh sách lượt đặt

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 17 | Tab | **Của tôi · Chờ tôi duyệt · Tất cả** kèm số đếm; tab Chờ tôi duyệt chỉ hiện với người duyệt | GET /api/booking/bookings?scope=mine\|approve\|all · GET /api/booking/counts | **Có** | Hiện theo `perms.approver`. `scope=mine` = người đăng ký / người tạo / người đi cùng / lái xe của xe đó. `scope=approve` = chỉ `pending` và chỉ tài nguyên mình quản lý (người có quyền quản lý thấy tất cả). `scope=all` không chặn quyền. Bản cũ tự mở tab Chờ tôi duyệt khi có phiếu — `/ui` dùng mặc định "Của tôi" nhưng bù bằng 2 ô số bấm được. |
| 18 | Bộ lọc | Tìm theo **mục đích, điểm đến, người đặt** (máy chủ lọc) | GET /api/booking/bookings?q= | **Có** | `LIKE` trên `title`, `destination`, họ tên người đăng ký. `/ui` gõ xong 300 ms mới gọi. |
| 19 | Bộ lọc | Lọc theo **loại tài nguyên** | GET /api/booking/bookings?kind= | **Có** | |
| 20 | Bộ lọc | Lọc **trạng thái**: "Chờ duyệt, đã duyệt" (`open`) + 5 trạng thái | GET /api/booking/bookings?status= | **Có** | `pending` Chờ duyệt · `approved` Đã duyệt · `rejected` Từ chối · `cancelled` Đã hủy · `completed` Đã hoàn thành (`meeting` chỉ dùng cho lịch tuần). Ẩn ô lọc ở tab Chờ tôi duyệt. |
| 21 | Bộ lọc | Lọc khoảng ngày **Từ – Đến** | GET /api/booking/bookings?from=&to= | **Có** | Máy chủ so `end_at >= from 00:00:00` và `start_at <= to 23:59:59` (giao khoảng, không phải chỉ ngày bắt đầu). |
| 22 | Bộ lọc | **Bộ lọc nằm trên địa chỉ** (chia sẻ được, giữ khi F5) | — | **Có** (`BookingListTab.vue` ghi `scope, q, kind, resource_id, when, status, from, to, limit` lên địa chỉ; chấm lại 26/12/2026 12:01) | Đưa `q, kind, status, from, to` lên địa chỉ như bản cũ. |
| 23 | Bảng | Mỗi dòng: giờ + thứ/ngày (ghi cả ngày kết thúc nếu khác ngày) · tài nguyên + loại · mục đích + điểm đến · người sử dụng + phòng · trạng thái + huy hiệu **Chưa trả** | GET /api/booking/bookings | **Có** | Trả nguyên bản ghi `bk_bookings` + `requester_name`, `department_name`, `decided_by_name`, `resource_label` (tài nguyên đã xóa → "(đã xóa)"), `can_approve`. "Chưa trả" tính phía trình duyệt: `approved` + không phải phòng + `end_at` đã qua. |
| 24 | Bảng | Số lượt đặt của kết quả hiện tại | — | **Có** | Máy chủ cắt `limit` mặc định 300 (tối đa 1000) — nên ghi chú khi đủ 300 dòng. |
| 25 | Bảng | **Duyệt nhanh** ngay trên dòng | POST /api/booking/bookings/{id}/approve | **Có** | Chỉ dòng có `can_approve` (= `pending` và mình là người duyệt). Máy chủ kiểm trùng lại lúc duyệt → có thể trả 409 "không thể duyệt" nếu cuộc họp chen vào sau. |
| 26 | Bảng | **Từ chối nhanh** trên dòng, bắt buộc lý do | POST /api/booking/bookings/{id}/reject `{ note }` | **Có** | Thiếu `note` → 400. |
| 27 | Bảng | Bấm dòng mở chi tiết | — | **Có** | |
| 28 | Bộ lọc | Lọc theo **một tài nguyên cụ thể**, chỉ lượt **sắp tới**, đổi số dòng | GET /api/booking/bookings?resource_id=&when=upcoming&limit= | **Có** (ô "Tài nguyên cụ thể" (khóa theo loại + mã vì phòng và xe đếm mã riêng), "Sắp tới", số dòng 300/500/1000; chấm lại 26/12/2026 12:01) | Rust có sẵn, cả giao diện cũ lẫn mới đều chưa dùng. Hữu ích cho nút "Lịch" ở trang Tài nguyên (mục 69) và cho ô số "Lịch sắp tới của tôi". |

### D. Đặt lịch / sửa lượt đặt

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 29 | Form | Chọn **tài nguyên**, nhãn gộp "Loại: tên (biển số), n chỗ/người"; khi **sửa** chỉ liệt kê tài nguyên cùng loại | GET /api/booking/resources?kind= | **Có** | Khóa chọn là `kind:id`. Nhãn xe = `tên (biển số)`. Không có tài nguyên nào đang dùng → báo rõ, không mở form rỗng. Khi sửa, nếu tài nguyên đang đặt đã tạm ngừng thì vẫn chèn vào đầu danh sách. |
| 30 | Form | **Mục đích sử dụng** (bắt buộc, ≤ 300 ký tự) | POST /api/booking/bookings `{ title }` | **Có** | |
| 31 | Form | **Bắt đầu / Kết thúc** (ngày giờ); mặc định giờ tròn kế tiếp + 2 giờ | POST /api/booking/bookings `{ start_at, end_at }` | **Có** | Định dạng `YYYY-MM-DD HH:mm:ss` giờ địa phương. Máy chủ từ chối `end_at <= start_at`. |
| 32 | Form | **Kiểm tra lịch trống ngay khi nhập**: báo "Khung giờ còn trống" hoặc liệt kê các lượt/cuộc họp trùng | GET /api/booking/conflicts?kind=&resource_id=&start_at=&end_at=&exclude= | **Có** | Trả `{ any, items[{ type: booking\|meeting, id, title, start_at, end_at, status, by }] }`. `exclude` = id lượt đang sửa. Tính cả **khoảng đệm** của tài nguyên và cả cuộc họp đặt phòng. Cuộc họp kín hiện tiêu đề đã che. `/ui` gọi trễ 350 ms. |
| 33 | Form | **Xem trước khi đặt nhiều lượt**: tổng số lượt đặt được / không đặt được, chuỗi lặp bằng lời, danh sách từng lượt kèm "xác nhận ngay / chờ duyệt / lý do hỏng" | POST /api/booking/bookings/batch/preview | **Có** | Trả `{ items[{ resource_label, start_at, end_at, ok, auto_approve, reason }], ok, problems, repeat_text }`. `/ui` chỉ hiện 40 dòng đầu, giống bản cũ. |
| 34 | Form | **Điểm đến (bắt buộc với xe) · Điểm đón · Số người đi** — chỉ hiện khi có chọn xe công | POST /api/booking/bookings `{ destination, pickup, passengers }` | **Có** | Máy chủ chỉ lưu 3 trường này khi `resource_kind = vehicle`; thiếu điểm đến khi đặt xe → 400. Số người 1–100; máy chủ còn kiểm **số chỗ** so với số người đi cùng. |
| 35 | Form | **Người tham gia, đi cùng** (chọn nhiều người) | POST /api/booking/bookings `{ participants[] }` · GET /api/directory/users (Node proxy) | **Có** | Mảng mã người dùng; máy chủ tự loại người đăng ký ra khỏi danh sách. |
| 36 | Form | **Khách, người ngoài cơ quan** (chữ tự do, ≤ 1000) | `{ participants_text }` | **Có** | |
| 37 | Form | **Ghi chú** (≤ 3000) | `{ note }` | **Có** | |
| 38 | Form | **Đăng ký thay cho người khác** — chỉ người quản lý tài nguyên | POST /api/booking/bookings `{ requester_id }` | **Có** | Máy chủ chỉ chấp nhận khi người gửi là người duyệt của **mọi** tài nguyên đã chọn, ngược lại 403. Người được đăng ký thay phải đang hoạt động. |
| 39 | Form | **Đặt cùng lúc thêm tài nguyên** (tối đa 10) | POST /api/booking/bookings/batch `{ resources[{kind,id}] }` | **Có** | Quá 10 tài nguyên, hoặc tổng số lượt > 300 → 400. Các lượt trong cùng yêu cầu cũng không được đè nhau (tính cả đệm). |
| 40 | Form | **Lặp lại** Hằng ngày / Hằng tuần + **Đến ngày** + **Chu kỳ (tuần)** 1–8 + **Vào các thứ** | `{ repeat: { freq, until, interval, weekdays[] } }` | **Có** | Chỉ áp dụng cho lượt **trong cùng một ngày** (máy chủ chặn lượt qua đêm + lặp). Thứ theo chuẩn ISO 1–7. |
| 41 | Form | **Chỉ ngày làm việc** (lặp theo ngày) · **Bỏ qua ngày nghỉ lễ** (lặp theo tuần) | `{ repeat: { working_days_only, skip_holidays } }` | **Có** | Máy chủ đọc lịch làm việc / ngày lễ của cơ quan. |
| 42 | Form | **Bỏ qua các lượt bị trùng hoặc vượt quy định, đặt các lượt còn lại** | POST /api/booking/bookings/batch `{ skip_conflicts }` | **Có** | Không bật mà có lượt hỏng → 409 kèm 3 lượt đầu và gợi ý bật ô này. |
| 43 | Form | **Gửi**: báo "xác nhận ngay" hay "chờ người quản lý duyệt"; với nhiều lượt báo *đã đặt n lượt, m chờ duyệt, bỏ qua k lượt* rồi mở lượt đầu | POST /api/booking/bookings → `{ id, status }` · POST /api/booking/bookings/batch → `{ group_id, ids[], created, skipped, pending }` | **Có** | Tự duyệt khi tài nguyên `require_approval = 0` hoặc người đặt là người quản lý tài nguyên. |
| 44 | Form | **Sửa lượt đặt** (mục đích, giờ, tài nguyên cùng loại, người đi cùng, ghi chú…) | PUT /api/booking/bookings/{id} | **Có** | Chỉ khi `can.edit` — lượt `pending` (người đăng ký hoặc người quản lý) hoặc lượt `approved` (chỉ người quản lý). Ẩn toàn bộ khối "đặt thêm / lặp lại" khi sửa. |

### E. Chi tiết lượt đặt

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 45 | Chi tiết | Đầu trang: đường dẫn (Đặt lịch › Danh sách), tiêu đề, phụ đề "Loại: tài nguyên, khoảng giờ", huy hiệu trạng thái + loại | GET /api/booking/bookings/{id} | **Có** (ngăn kéo có đường dẫn "Đặt lịch › tab đang đứng", tiêu đề, phụ đề loại + tài nguyên + khoảng giờ, hai huy hiệu; chấm lại 26/12/2026 12:01) | `kind_label` máy chủ trả sẵn. |
| 46 | Chi tiết | **Dải cảnh báo "Hiện có lịch trùng"** khi lượt đang chờ duyệt bị trùng | GET /api/booking/bookings/{id} → `conflicts` | **Có** | `conflicts` là **chuỗi mô tả** do máy chủ dựng, chỉ khác null khi `status = pending`. |
| 47 | Chi tiết | **Dải cảnh báo** đã qua giờ sử dụng mà chưa ghi nhận trả | — (tính từ `status`, `end_at`) | **Có** | Chỉ hiện khi `can.return`. |
| 48 | Chi tiết | **Khối thông tin**: tài nguyên (+ sức chứa, nơi để) · lái xe · thời gian + chuỗi lặp · quy định tài nguyên · đã nhận (ai, lúc nào, km + nhiên liệu khi nhận, ghi chú) · mục đích · điểm đến · điểm đón · số người đi · người sử dụng + phòng · khách ngoài · ghi chú · duyệt/từ chối (ai, lúc nào, ý kiến) · hủy (ai, lúc nào, lý do) · nhật ký xe (km đầu–cuối, tổng km, nhiên liệu) | GET /api/booking/bookings/{id} | **Có** | `resource` gồm `label, seats, location, odometer, driver_user_name, driver_name, manager_name`; phòng họp chỉ trả tập khóa rút gọn. `rules{max_per_month, max_hours, buffer_min}`. Lưu ý `fuel_*` so bằng `!== null` (0% là giá trị hợp lệ). |
| 49 | Chi tiết | Người đi cùng hiện **ảnh đại diện** + danh sách tên | GET /api/booking/bookings/{id} → `participants[]` · danh bạ | **Có** (`UserAvatar` + họ tên tra từ danh bạ; chấm lại 26/12/2026 12:01) | `participants` là mảng **mã người dùng**, phải tra danh bạ ra tên/ảnh. |
| 50 | Xử lý | **Duyệt** kèm ý kiến (không bắt buộc) | POST /api/booking/bookings/{id}/approve `{ note }` | **Có** | Theo `can.approve`. Máy chủ kiểm trùng lần cuối → 409 kèm gợi ý "từ chối hoặc đổi thời gian". |
| 51 | Xử lý | **Từ chối** (bắt buộc lý do) | POST /api/booking/bookings/{id}/reject `{ note }` | **Có** | Theo `can.approve`. |
| 52 | Xử lý | **Hủy lượt đặt** (bắt buộc lý do) | POST /api/booking/bookings/{id}/cancel `{ reason }` | **Có** | Theo `can.cancel` = lượt còn hiệu lực và (người quản lý, hoặc người đăng ký khi chưa kết thúc). |
| 53 | Xử lý | **Sửa** (mở lại form đặt lịch với dữ liệu lượt đặt) | PUT /api/booking/bookings/{id} | **Có** | Theo `can.edit`. |
| 54 | Xử lý | **Nhận xe / Nhận phòng / Nhận thiết bị**: số km đồng hồ khi nhận (bắt buộc với xe), mức nhiên liệu %, thời gian nhận, ghi chú tình trạng; cảnh báo khi km nhận nhỏ hơn km hệ thống | POST /api/booking/bookings/{id}/pickup `{ km_start, fuel_start_pct, at, note }` → `{ warning }` | **Có** | Theo `can.pickup` = đã duyệt, chưa nhận, **trong vòng 2 giờ trước giờ dùng**, và là người sử dụng / lái xe / người đi cùng / người quản lý. Hiện "Số km hiện tại của xe" lấy từ `resource.odometer`. |
| 55 | Xử lý | **Trả xe, ghi nhật ký** (xe: km đầu, km cuối, nhiên liệu khi trả %, số lít đổ thêm, chi phí; chung: thời gian trả, ghi chú tình trạng) | POST /api/booking/bookings/{id}/return | **Có** | Theo `can.return` = đã duyệt, là người đăng ký / lái xe / người quản lý, và đã tới giờ hoặc đã nhận. Máy chủ chuyển sang `completed`, bắt km cuối ≥ km đầu, **tự cập nhật số km của xe** nếu km cuối lớn hơn. |
| 56 | Xử lý | **Sửa nhật ký** sau khi đã trả | PUT /api/booking/bookings/{id}/log | **Có** | Theo `can.edit_log` = `completed` **và** là người quản lý tài nguyên. Trường bỏ trống giữ nguyên giá trị cũ. |
| 57 | Xử lý | **Đổi tài nguyên đã đặt** sang tài nguyên cùng loại kèm lý do; báo "chờ duyệt lại" nếu tài nguyên mới cần duyệt | POST /api/booking/bookings/{id}/change-resource `{ resource_id, reason }` → `{ status }` · GET /api/booking/resources?kind= | **Có** | Theo `can.change_resource` = còn hiệu lực, **chưa nhận**, và là người đăng ký (trước khi kết thúc) hoặc người quản lý. Máy chủ kiểm số chỗ, quy định và trùng lịch của tài nguyên mới (409). |
| 58 | Nhóm | **Xem cả nhóm lượt đặt**: chuỗi lặp bằng lời, bảng thời gian · tài nguyên · trạng thái, bấm sang lượt khác | GET /api/booking/bookings/{id}/group | **Có** | Trả `{ group_id, repeat_text, items[{ id, start_at, end_at, status, status_label, resource_label, can_approve }] }`; 403 nếu không phải người liên quan → `/ui` chỉ gọi khi `can.involved`. Số lượt cũng có sẵn ở `group_count` của chi tiết. |
| 59 | Nhóm | **Duyệt các lượt chờ duyệt trong nhóm**; báo số lượt đã duyệt và số lượt trùng lịch chưa duyệt được | POST /api/booking/bookings/{id}/group/approve `{ note }` → `{ approved, conflicts[] }` | **Có** | Chỉ duyệt các lượt mình là người duyệt; lượt trùng bị bỏ qua chứ không làm hỏng cả lệnh. |
| 60 | Nhóm | **Hủy lượt này và các lượt sau chưa diễn ra** kèm lý do | POST /api/booking/bookings/{id}/group/cancel `{ reason, from_this }` → `{ cancelled }` | **Có** | Theo `can.group_cancel`. Máy chủ bỏ qua lượt đã kết thúc và lượt mình không được hủy; không hủy được lượt nào → 403. |
| 61 | Trao đổi | **Bình luận** trong lượt đặt | /api/comments (Node proxy), thực thể `booking` | **Có** | Chỉ hiện khi `can.involved`. |
| 62 | Tệp | **Tệp đính kèm**: xem, tải về, tải lên | /api/files?entity=booking&entity_id= (Node proxy) | **Có** | Chỉ hiện khi `can.involved`. |
| 63 | Lịch sử | **Lịch sử xử lý** (đăng ký, duyệt, từ chối, hủy, nhận, trả, đổi tài nguyên, sửa nhật ký) | GET /api/booking/bookings/{id} → `history[]` | **Có** | `history[]`: `user_name, action, text, created_at`, mới nhất trước; **rỗng nếu không phải người liên quan**. |
| 64 | Lỗi | 403 / 404 khi không có quyền xem hoặc lượt đặt không tồn tại hiện màn báo lỗi rõ ràng | GET /api/booking/bookings/{id} | **Có** | `/ui` phân biệt `not-found` / `forbidden` / `error`. |

### F. Tài nguyên dùng chung

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 65 | Danh sách | Một mục cho mỗi loại (Xe công / Thiết bị / Phòng họp) kèm số lượng | GET /api/booking/resources | **Có** | |
| 66 | Danh sách | Nút **Thêm** xe công / thiết bị (không có với phòng họp) | POST /api/booking/resources | **Có** | Chỉ `perms.manage`. Máy chủ chỉ nhận `kind` là `vehicle` hoặc `equipment`. |
| 67 | Danh sách | Liên kết **quản lý phòng họp tại Lịch họp** | — | **Có** | Phòng họp là dữ liệu của phân hệ Lịch họp, `booking` chỉ đọc. |
| 68 | Bảng | Mỗi dòng: tên + mã nội bộ + mã tài sản + huy hiệu **Tạm ngừng** · biển số + số chỗ / sức chứa / loại thiết bị · lái xe + số km · nơi để + mô tả · chế độ duyệt ("Cần duyệt: <tên>" / "Cần duyệt" / "Tự xác nhận") · quy định đặt | GET /api/booking/resources?all=1 | **Có** | Mỗi dòng có `rules{}`, `can_approve`, `manager_name`, `driver_user_name`. |
| 69 | Bảng | Nút **Lịch** mở Lịch tuần đã lọc đúng loại tài nguyên | — | **Có** (`BookingResourcesTab.vue` nút "Lịch" mở Lịch tuần đúng loại; chấm lại 26/12/2026 12:01) | Nên mở thẳng lịch tuần lọc theo `kind` (và nếu làm mục 9 thì theo cả tài nguyên). |
| 70 | Bảng | **Nhật ký** sử dụng tài nguyên: số km hiện tại, tổng km, 100 lượt gần nhất (thời gian, mục đích + điểm đến, người dùng, km đầu/cuối, số km, ghi chú); bấm dòng mở lượt đặt | GET /api/booking/resources/{rid}/log | **Có** | Chỉ các lượt `completed`. Bản cũ chỉ cho xe; `/ui` mở cho cả thiết bị (máy chủ không chặn) — chấp nhận được. |
| 71 | Bảng | **Quy định đặt**: số lượt tối đa mỗi tháng của mỗi người, số giờ tối đa mỗi lượt, khoảng đệm giữa các lượt (phút) | PUT /api/booking/resources/{kind}/{rid}/rules | **Có** | Hiện theo `can_approve` (đã gồm người có quyền quản lý). Giới hạn: 1–1000 lượt, 0,25–744 giờ, 0–1440 phút; để trống = không giới hạn. Khoảng đệm áp dụng cả với cuộc họp đặt phòng. |
| 72 | Bảng | **Sửa** tài nguyên | PUT /api/booking/resources/{rid} | **Có** | Chỉ `perms.manage`, không áp dụng cho phòng họp. |
| 73 | Bảng | **Xóa** tài nguyên (hỏi xác nhận, nêu rõ lịch sử lượt đặt vẫn giữ) | DELETE /api/booking/resources/{rid} | **Có** | Xóa mềm. |
| 74 | Cấu hình | Ô **"Lượt đặt phòng họp tại mục này cần người quản lý duyệt"** + giải thích cuộc họp ở Lịch họp không qua bước duyệt này | PUT /api/booking/settings `{ rooms_require_approval }` | **Có** | Chỉ `perms.manage`; đổi xong phải nạp lại `meta`. |
| 75 | Form tài nguyên | Tên · mã nội bộ · biển số (xe) / loại thiết bị (thiết bị) · số chỗ · lái xe trong danh sách tài khoản · lái xe ngoài danh sách · số km hiện tại · nơi đỗ/nơi để · mã tài sản · **người quản lý, duyệt riêng** · ô "cần duyệt" · ô "đang sử dụng" · mô tả | POST/PUT /api/booking/resources | **Có** | `require_approval` và `active` gửi số 0/1. Loại thiết bị chọn trong `meta.categories`. Người quản lý để trống → người có quyền quản lý tài nguyên duyệt. |
| 76 | Danh sách | Xem cả tài nguyên **đang tạm ngừng** | GET /api/booking/resources?all=1 | **Có** | Máy chủ chỉ chấp nhận `all=1` với người có quyền quản lý. |

### G. Báo cáo sử dụng theo tháng

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 77 | Bộ lọc | Chọn **tháng** (mặc định tháng này) và **loại tài nguyên** | GET /api/booking/report?month=&kind= | **Có** | Cả tuyến yêu cầu quyền quản lý tài nguyên → 403 với người khác (tab cũng đã ẩn). |
| 78 | Ô số | 4 ô: lượt sử dụng đã duyệt · giờ sử dụng · km xe công · cuộc họp đặt phòng | GET /api/booking/report | **Có** | `totals{count, hours, km, meetings, fuel_liters, fuel_cost}`. |
| 79 | Ô số | Dòng tổng **nhiên liệu xe công**: số lít và chi phí | GET /api/booking/report | **Có** | Chỉ hiện khi khác 0. |
| 80 | Bảng | Theo từng tài nguyên: loại · tên + mã/biển số · số lượt · đã hoàn thành · số giờ · km · lít nhiên liệu · chi phí nhiên liệu · số người sử dụng · chưa ghi nhận trả · cuộc họp · giờ họp | GET /api/booking/report | **Có** | Cột không áp dụng trả `null` (km/nhiên liệu chỉ cho xe; cuộc họp/giờ họp chỉ cho phòng; chưa trả không tính cho phòng). Tài nguyên tạm ngừng mà không phát sinh thì không liệt kê. |
| 81 | Bảng | Cột **Chưa ghi nhận trả** tô đỏ khi khác 0 | — | **Có** (`BookingReportTab.vue` tô đỏ khi khác 0; chấm lại 26/12/2026 12:01) | Đây là cột cần người quản lý để mắt tới nhất. |
| 82 | Xuất | **Xuất Excel tổng hợp** (13 cột theo tài nguyên) | GET /api/booking/report?month=&kind=&format=xlsx | **Có** | Tệp `.xlsx` thật. `format=csv` cũng được (có BOM, chống chèn công thức). |
| 83 | Xuất | **Xuất Excel nhật ký chi tiết** từng lượt trong tháng (19 cột: loại, tài nguyên, mục đích, giờ bắt đầu/kết thúc, số giờ, người dùng, phòng, điểm đến, km đầu/cuối/số km, giờ nhận, nhiên liệu nhận/trả/lít/chi phí, trạng thái, ghi chú) | GET /api/booking/report?format=xlsx&detail=1 | **Có** | Lấy các lượt `approved` + `completed` bắt đầu trong tháng. |
| 84 | Ghi chú | Dòng giải thích cách tính (lượt đã duyệt/hoàn thành bắt đầu trong tháng, km lấy từ nhật ký trả xe, phòng tính thêm cuộc họp) | — | **Có** | |

### Giao diện mới có thêm so với bản cũ

| Chức năng mới ở `/ui` | Ghi chú |
|---|---|
| Hai **ô số bấm được** ở đầu trang (Lịch sắp tới của tôi · Chờ tôi duyệt) mở thẳng Danh sách theo phạm vi | Thay cho việc bản cũ tự chọn tab "Chờ tôi duyệt". |
| Nút **Tải lại** ở đầu trang | Nạp lại `meta` + số đếm + tab đang mở. |
| Hiện **quy định đặt của tài nguyên** ngay dưới ô chọn tài nguyên trong form đặt lịch | Người dùng biết trước giới hạn giờ/lượt trước khi nhập giờ. |
| **Nhóm lượt đặt hiện thẳng trong ngăn kéo chi tiết** (bản cũ phải bấm nút mở hộp thoại) | Kèm đánh dấu lượt đang xem. |
| **Nhật ký cho cả thiết bị**, không riêng xe công | Máy chủ không chặn; cột km để trống với thiết bị. |
| Kiểm tra phía trình duyệt trước khi gửi: bắt buộc điểm đến khi đặt xe, km cuối ≥ km đầu, bắt buộc ngày kết thúc lặp lại | Giảm số lần nhận 400 từ máy chủ. |
| Trạng thái **đang tải / rỗng / lỗi / 403 / 404** chuẩn hóa ở mọi tab và ngăn kéo | Bản cũ chỉ có thông điệp rỗng. |
| Chặn thao tác trùng khi đang gửi (nút `loading`), hủy kết quả của lời gọi cũ (`seq`) | Tránh nhấp nháy khi đổi bộ lọc nhanh. |

**Điều cần biết thêm về máy chủ**

- Quyền của phân hệ chỉ có **một** mã: quyền quản lý tài nguyên (`booking.manage`, gán sẵn cho vai trò văn thư và nhân sự). Giao diện đọc qua `GET /api/booking/meta` → `perms.manage` (quản lý tài nguyên, cấu hình, báo cáo) và `perms.approver` (đang là người quản lý ít nhất một tài nguyên, hoặc có `perms.manage`).
- **Mọi nút trong chi tiết phải ẩn/hiện theo `can.*`** do máy chủ trả trong `GET /api/booking/bookings/{id}`: `involved, approve, edit, cancel, return, edit_log, pickup, change_resource, group_cancel`. Không tự suy từ trạng thái — điều kiện của `pickup` (cửa sổ 2 giờ) và `return` (đã tới giờ hoặc đã nhận) khó đoán đúng ở phía trình duyệt. `/ui` hiện làm đúng việc này.
- Dữ liệu người liên quan bị cắt theo quyền: `history[]` rỗng và khối bình luận/tệp bị ẩn khi `can.involved = false`; tiêu đề cuộc họp kín trong lịch và trong danh sách trùng đã được máy chủ thay bằng chuỗi che.
- `POST /api/booking/bookings/batch` và `GET /api/booking/rules` nằm trong `booking::routes_rest`, hàm còn gắn `#[allow(dead_code)]` và chú thích "main.rs còn gắn proxy" — **chú thích đã cũ**, `main.rs` hiện merge cả hai bộ tuyến nên batch chạy bằng Rust. Nên dọn chú thích đó để người sau không hiểu nhầm.
- `GET /api/booking/rules` (bảng quy định của mọi tài nguyên) chưa giao diện nào dùng; có thể dùng cho một màn "tổng hợp quy định đặt" nếu cần.
- Máy chủ có **tác vụ nhắc tự động** (nhắc người duyệt lượt đang chờ, nhắc trả tài nguyên quá hạn, cờ `reminded_at` / `return_reminded_at`) — giao diện không cần làm gì, nhưng nên nói rõ trong phần trợ giúp để người dùng biết hệ thống sẽ tự nhắc.
- Các thành phần nên dùng chung với phân hệ Lịch họp: lưới tuần theo tài nguyên (mục 10), hộp báo trùng lịch (mục 32), hộp chọn người (mục 35).

## 3. Màn hình và bố cục nên có

1. **Trang Đặt lịch tài nguyên** — đầu trang (Tải lại · Đặt lịch) → hai ô số bấm được → thanh tab (Lịch tuần · Danh sách · Tài nguyên · Báo cáo sử dụng).
2. **Lịch tuần** (`/booking?kind=&date=`) — hàng nút loại tài nguyên → cụm Tuần trước/Tuần này/Tuần sau + nhãn khoảng tuần → lưới tài nguyên × 7 ngày với thẻ sự kiện và nút **+** mỗi ô → dải chú thích màu. Trên điện thoại: đổi sang danh sách theo ngày, vuốt ngang đổi ngày.
3. **Danh sách lượt đặt** (`/booking/list?scope=&q=&kind=&status=&from=&to=`) — hàng tab phạm vi có số đếm → thanh lọc (tìm, loại, trạng thái, từ–đến) → bảng 6 cột, nút Duyệt/Từ chối ngay trên dòng → dòng tổng số lượt.
4. **Hộp thoại Đặt lịch / Sửa lượt đặt** — tài nguyên (+ quy định) → mục đích → bắt đầu/kết thúc → **ô kiểm tra lịch trống / xem trước nhiều lượt** (luôn nhìn thấy) → cụm xe (điểm đến, điểm đón, số người) → người đi cùng, khách ngoài, ghi chú → đăng ký thay cho → mục "Đặt thêm tài nguyên, đặt lặp lại" (chỉ khi tạo mới) → Hủy · Đặt lịch.
5. **Chi tiết lượt đặt** (`/booking/:id`, song song giữ `?id=` cho ngăn kéo) — đầu trang: đường dẫn, tiêu đề, phụ đề "loại: tài nguyên, khoảng giờ", huy hiệu trạng thái, cụm nút chính (Duyệt · Từ chối · Nhận · Trả · Đổi tài nguyên · Sửa · Sửa nhật ký · Hủy) → dải cảnh báo (trùng lịch, chưa trả) → khối thông tin hai cột → nhóm lượt đặt → Trao đổi · Tệp đính kèm · Lịch sử.
6. **Các hộp thoại xử lý** — Duyệt (ý kiến), Từ chối, Hủy, Nhận (km + nhiên liệu + giờ + ghi chú), Trả/Nhật ký, Sửa nhật ký, Đổi tài nguyên, Duyệt cả nhóm, Hủy nhóm từ lượt này.
7. **Tài nguyên dùng chung** (`/booking/resources`) — mỗi loại một mục: tiêu đề + nút Thêm → bảng tài nguyên với cụm nút Lịch · Nhật ký · Quy định · Sửa · Xóa → cuối trang: ô cấu hình duyệt đặt phòng họp.
8. **Hộp thoại Tài nguyên** (thêm/sửa) và **Quy định đặt**, **Nhật ký sử dụng** (bảng rộng, bấm dòng mở lượt đặt).
9. **Báo cáo sử dụng** (`/booking/report?month=&kind=`) — thanh lọc + 2 nút xuất → 4 ô số → dòng nhiên liệu → bảng 12 cột theo tài nguyên → ghi chú cách tính.
10. **Điện thoại (≤ 768px)** — danh sách dạng thẻ; chi tiết một cột; thanh dính đáy **Từ chối / Duyệt** cho người duyệt và **Nhận / Trả** cho người sử dụng, vùng chạm ≥ 44px (đúng yêu cầu "thẻ duyệt đặt xe/phòng nhanh trên mobile" của đặc tả Lark).

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Lấy từ `docs/song-song/doi-chieu-base-C-office.md` (mục `booking`) — các dòng Base có mà hệ thống ghi "Thiếu" / "Một phần"; đã bỏ các dòng nay đã làm xong (quy định đặt, đặt định kỳ + batch, nhóm lượt / đổi tài nguyên / nhận xe đều đã native).

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú | Tình trạng (chấm lại 28/12/2026 11:10) |
|---|---|---|---|---|
| **Nhóm tài nguyên** và phân quyền theo nhóm (vd "Xe công", "Thiết bị hội trường") thay vì từng tài nguyên một | Base Booking | Vừa | Hiện mỗi tài nguyên có một người quản lý riêng (`manager_id`), ngoài ra là quyền quản lý chung. Cơ quan nhỏ còn chịu được, nhưng nhiều thiết bị thì khai báo mệt. | **Một phần** — Nhóm tài nguyên, người quản lý nhóm duyệt được. Tệp và trao đổi (Node phục vụ) chưa mở cho người quản lý nhóm — xem THIEU-API.md |
| **Trường tùy chỉnh theo mục đích sử dụng** (ví dụ số quyết định công tác, tên đoàn khách) | Base Booking | Vừa | Hiện chỉ có mục đích, ghi chú, khách ngoài. Có thể mượn cách làm trường động của phân hệ Đề xuất. | **Xong** — Trường khai thêm theo loại tài nguyên, bắt buộc hoặc không |
| **Thời hạn (SLA) cho người duyệt lượt đặt** + nhắc trước hạn, leo thang | Base Booking | Vừa | Máy chủ mới có nhắc tự động khi lượt đang chờ và khi quá hạn trả, chưa có hạn xử lý theo bước. | **Xong** — Hạn duyệt theo giờ, nhắc ở 3/4 hạn, quá hạn báo người quản lý đặt chỗ. Nhắc/leo thang mới kiểm bằng kiểm thử, chưa chờ chạy thật |
| **Người theo dõi tài nguyên** (nhận thông báo mọi lượt đặt của tài nguyên đó) | Base Booking | Thấp | Hiện mới có người đi cùng, lái xe và người quản lý nhận thông báo. | **Xong** — Ô "Theo dõi tài nguyên này"; việc gửi thông báo cho người theo dõi chưa bấm xem |
| **Xuất Excel danh sách đơn đăng ký** (không phải báo cáo tháng) | Base Booking | Vừa | Báo cáo tháng đã có 2 kiểu xuất, nhưng không xuất được đúng danh sách đang lọc ở tab Danh sách. Nên thêm `GET /api/booking/bookings?format=xlsx` dùng lại hàm `export` sẵn có. | **Xong** — Nút Xuất Excel theo đúng bộ lọc đang chọn |
| **Tạo công việc từ lượt đặt** (giao việc chuẩn bị xe, thiết bị) | Base Booking (Wework) | Thấp | Chưa có cả ở máy chủ. | **Xong** — Giao việc chuẩn bị ngay trong lượt đặt |
| **Lưới thời gian ngang theo giờ** trong ngày cho từng tài nguyên (không chỉ theo ngày) | Lark (`docs/lark/booking.md`) | Vừa | Hiện mỗi ô là một ngày, xếp chồng các lượt; lịch dày thì khó nhìn ra khoảng trống. | **Xong** — Chế độ "Theo giờ"; bấm ô trống để đặt |
| **Duyệt nhanh ngay trong thẻ thông báo / trên điện thoại** (Duyệt · Từ chối · Xem) | Lark | Cao | Lãnh đạo hay duyệt xe trên điện thoại. Tuyến duyệt hiện có dùng được, chỉ thiếu giao diện. | **Xong** — Đã có sẵn (nút "Xử lý nhanh"); đã bấm duyệt thử ở 375px |
| Trạng thái **409 Conflict** hiển thị thành màn lỗi riêng có gợi ý đổi giờ / đổi tài nguyên | Lark (đặc tả D1) | Vừa | `/ui` hiện chỉ hiện thông báo nổi với nguyên văn thông điệp máy chủ. | **Xong** — Khung trùng lịch ngay trong biểu mẫu, gợi ý giờ khác và tài nguyên còn trống |

## 5. Thứ tự làm đề nghị

1. **Tuyến riêng cho chi tiết** `/booking/:id` (giữ `?id=` cho liên kết cũ), kèm đường dẫn và phụ đề khoảng giờ — việc này ảnh hưởng mọi liên kết từ thông báo và phân hệ khác.
2. **Đưa bộ lọc Danh sách lên địa chỉ**: `q, kind, status, from, to`.
3. **Nút "Lịch" ở trang Tài nguyên** mở Lịch tuần lọc đúng loại (`?kind=`), và lọc Danh sách theo `?resource_id=`.
4. Các chi tiết hiển thị còn thiếu: ảnh đại diện người đi cùng, tô đỏ cột "Chưa ghi nhận trả", câu chỉ đường ở ô rỗng của Lịch tuần phòng họp.
6. **Bố cục điện thoại**: danh sách dạng thẻ, thanh dính đáy Duyệt/Từ chối và Nhận/Trả.
7. **Xuất Excel danh sách đang lọc** ở tab Danh sách (cần thêm `format=xlsx` cho `GET /api/booking/bookings`).
8. Màn lỗi riêng cho 409 trùng lịch, có nút "đổi giờ" / "đổi tài nguyên" ngay trong hộp báo.
9. Lưới thời gian ngang theo giờ (chế độ xem ngày) cho Lịch tuần.
10. Các khoảng trống Base còn lại (nhóm tài nguyên, trường tùy chỉnh, SLA người duyệt, người theo dõi tài nguyên, tạo công việc) — cần làm máy chủ trước, chỉ nên mở khi cơ quan thực sự cần.
