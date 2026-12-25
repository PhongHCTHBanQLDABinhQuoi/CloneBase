# Giao diện `portal` — Cổng cá nhân : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/portal.js (232 dòng) · Tệp mới: platform-rust/web/src/views/PortalView.vue (102 dòng) + views/portal/PortalOverviewTab.vue (176) + PortalCalendarTab.vue (214) + PortalIcalModal.vue (113) + api/portal.js (10) — tổng 615 dòng · Ngày lập: 25/12/2026

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 48 · `/ui` đã Có: 27 · Một phần: 9 · Thiếu: 12 → mức phủ ≈ 66% (Có = 1, Một phần = 0,5) — chấm lại 25/12/2026
- **Liên kết sang phân hệ khác còn hỏng**: `/timeoff/{id}`, `/timeoff/balances`, `/news/{id}` chưa có tuyến nên rơi về Trang chủ (dòng 18, 19, 34).
- Đây là phân hệ **phủ tốt nhất** trong các phân hệ đã rà: cả 5 tuyến Rust đều đã được giao diện mới gọi, ba màn của bản cũ (cổng cá nhân, lịch của tôi, hộp đăng ký .ics) đều đã dựng. Khoảng trống còn lại là **chi tiết hiển thị**, không phải chức năng lõi.
- **Mất lối đi sang hồ sơ cá nhân**: bản cũ có hai nút đầu trang **Thông tin cá nhân** (`links.profile`) và **Hồ sơ nhân sự** (`links.hrm`, chỉ hiện khi cơ sở dữ liệu có bảng HRM) — `/ui` bỏ cả hai, trong khi tuyến `/profile` đã có sẵn ở bộ định tuyến mới.
- **Thẻ người quản lý không gọi/gửi thư được**: bản cũ có nút `tel:` và `mailto:` trên từng thẻ (quản lý trực tiếp, phụ trách phòng, lãnh đạo Ban); `/ui` chỉ in tên. Máy chủ đã trả sẵn `phone`, `email` kèm cờ `phone_hidden` / `email_hidden` theo lựa chọn ẩn danh bạ của từng người.
- **Lịch mất màu theo nguồn**: 6 nguồn (công việc, họp, nghỉ phép, đặt xe/thiết bị, sự kiện bảng tin, hạn ký) đang hiển thị **cùng một màu** — người dùng không phân biệt được loại mục; chú giải cũng không có chấm màu và không hiện lỗi từng nguồn (`sources[].error`).
- Vài sai khác nhỏ cần sửa: thiếu dòng "Chức danh" và "Ngày sinh" trong bảng thông tin; thiếu số đếm "N mục" trên thanh lịch; khối chỉ số toàn số 0 không hiện thông điệp rỗng.
- Điểm tốt của `/ui`: thêm 4 ô số đầu trang, trạng thái iCal hiện ngay không cần mở hộp thoại, và `Promise.allSettled` làm lỗi iCal không kéo sập cả trang (xem mục "Giao diện mới có thêm").

## 2. Bảng chức năng (theo giao diện cũ)

### A. Trang Cổng cá nhân (cũ `#/me` → mới `/portal`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề, mô tả, dòng "Cập nhật lúc … ngày …" | GET /api/portal | **Có** | Lấy `generated_at`. Trả `{ profile, blocks[], generated_at }`. Mọi tham số `user_id` gửi lên đều bị máy chủ bỏ qua — cổng chỉ trả dữ liệu của chính người đăng nhập. |
| 2 | Đầu trang | Nút **Thông tin cá nhân** → trang hồ sơ | GET /api/portal → `profile.links.profile` | **Thiếu** | Giá trị hiện là `/profile`; bộ định tuyến mới đã có tuyến `/profile`. Dùng giá trị máy chủ trả, đừng viết cứng. |
| 3 | Đầu trang | Nút **Hồ sơ nhân sự** → `/hrm/{id}`, **chỉ hiện khi có phân hệ HRM** | GET /api/portal → `profile.links.hrm` | **Thiếu** | `links.hrm` = `null` khi cơ sở dữ liệu chưa có bảng `hrm_profiles`/`hrm_contracts` → ẩn nút. Còn `links.directory` = `/directory` chưa bản nào dùng. |
| 4 | Đầu trang | Nút **Lịch của tôi** mở màn lịch | — | **Có** (thẻ "Lịch của tôi" trong `PortalView.vue`, địa chỉ `?tab=calendar`) | Xem dòng 26. |
| 5 | Đầu trang | Nút **Làm mới** tải lại dữ liệu | GET /api/portal | **Có** | |
| 6 | Hồ sơ | Thẻ hồ sơ: ảnh đại diện lớn, họ tên, chức danh, phòng/tổ (phòng + đơn vị cấp trên) | GET /api/portal → `profile` | **Một phần** (ảnh là chữ cái đầu tên, bỏ `avatar_color`) | Phòng = `department_name` + `parent_department_name` nối bằng dấu phẩy; máy chủ đã loại đơn vị cấp trên kiểu `board`. Chức danh = `title` hoặc `position_name`. |
| 7 | Hồ sơ | Bảng thông tin: **Tên đăng nhập** (`@username`), **Mã nhân sự**, **Phòng, tổ công tác** kèm "(N đồng nghiệp)" | GET /api/portal | **Có** | `username`, `employee_code` (ẩn hàng khi trống), `colleagues` = số người cùng phòng đang làm việc, không tính mình. |
| 8 | Hồ sơ | Dòng **Chức danh** (vị trí việc làm) trong bảng thông tin | GET /api/portal → `profile.position_name` | **Thiếu** | `/ui` chỉ dùng `position_name` làm dự phòng cho dòng chức danh ở thẻ trên, nên khi có `title` thì chức danh biến mất hẳn. |
| 9 | Hồ sơ | **Ngày vào làm** + căn cứ tính, **Thâm niên công tác** | GET /api/portal → `profile.seniority` | **Có** | `seniority = { since, years, months, total_months, text, basis }`. `basis` là "Ngày vào làm" hoặc "Ngày tuyển dụng" (lấy từ hồ sơ HRM khi `users.joined_at` trống) — chỉ hiện trong ngoặc khi khác "Ngày vào làm". Ngày tương lai → `text` = "Bắt đầu từ …". |
| 10 | Hồ sơ | Dòng **Ngày sinh** (chỉ hiện khi có) | GET /api/portal → `profile.birth_date` | **Thiếu** | |
| 11 | Hồ sơ | **Điện thoại**, **Thư điện tử** dạng liên kết bấm gọi / gửi thư; trống thì hiện "Chưa cập nhật" | GET /api/portal | **Một phần** (in chữ thuần, ẩn hẳn hàng khi trống) | Nên giữ `tel:` / `mailto:` — người dùng hay gọi ngay từ điện thoại. |
| 12 | Hồ sơ | **Vai trò trên hệ thống** và **số nhân sự tôi quản lý trực tiếp** | GET /api/portal | **Có** | `roles[]` (tên vai trò, đã sắp xếp), `direct_reports` (số người). Cả hai chỉ hiện khi khác rỗng/0. |
| 13 | Hồ sơ | Khối **Người quản lý của tôi**: 3 thẻ người — quản lý trực tiếp, phụ trách phòng, lãnh đạo Ban phụ trách | GET /api/portal → `profile.manager`, `dept_head`, `leader` | **Có** | Máy chủ tự suy quản lý trực tiếp: người được khai báo → trưởng phòng → lãnh đạo, bỏ qua chính mình và người đã nghỉ; `manager_is_declared` phân biệt nhãn "Quản lý trực tiếp" với "Quản lý trực tiếp (trưởng phòng)". `dept_head` / `leader` = `null` khi trùng người đã hiện ở trên. |
| 14 | Hồ sơ | Nút **Gọi** (`tel:`) và **Gửi thư** (`mailto:`) trên từng thẻ người | GET /api/portal → `manager.phone`, `manager.email` | **Thiếu** | Thẻ người trả `{ id, full_name, title, phone, email, avatar_color, position_name }`. Người đã bật ẩn liên hệ thì `phone` = `null` kèm `phone_hidden: true` (tương tự `email_hidden`) → ẩn nút, không hiện ô trống. Chỉ người có quyền `admin.users.view` và không phải tài khoản khách mới thấy số đã ẩn. |
| 15 | Hồ sơ | Dòng hướng dẫn khi chưa khai báo quản lý trực tiếp (chỉ chỗ liên hệ để cập nhật) | — | **Một phần** (chỉ ghi "Chưa khai báo quản lý trực tiếp.") | Bản cũ ghi rõ liên hệ Phòng Hành chính – Tổng hợp. |

### B. Lưới khối thông tin theo phân hệ

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 16 | Lưới khối | Lưới 3 cột các khối, xếp theo `order` máy chủ trả | GET /api/portal → `blocks[]` | **Có** | Khối: `{ key, module, title, icon, link, order, items[], list[], note, empty }` (+ `error` khi hỏng). Máy chủ đã sắp xếp sẵn theo `order` rồi tới tiêu đề — **giữ nguyên thứ tự trả về**, đừng sắp lại. |
| 17 | Đầu khối | Biểu tượng khối + tiêu đề + liên kết **Mở** sang phân hệ | GET /api/portal → `blocks[].icon`, `.link` | **Một phần** (thiếu biểu tượng) | `icon` là tên biểu tượng máy chủ đặt: `check-square, rss, file-text, user-check, umbrella, send, clock, calendar, archive, award, target`. Cần ánh xạ sang bộ biểu tượng của `/ui`. |
| 18 | Khối – chỉ số | Dòng chỉ số: nhãn trái – giá trị phải, **tô màu cảnh báo**, bấm được để mở danh sách đã lọc sẵn | GET /api/portal → `blocks[].items[]` | **Một phần** (hiện chỉ số có màu và bấm được, nhưng `/timeoff/balances` rơi về Trang chủ; `/news?tab=feed&unconfirmed=1` không lọc sẵn; `/assets/mine` không mở thẻ Của tôi với người quản lý tài sản / phòng) | `item = { label, value, link, tone }`; `tone` ∈ `red, orange, green, blue` (đỏ = quá hạn, cam = sắp đến hạn / chờ xử lý). Giá trị rỗng máy chủ trả "—". Tối đa 20 dòng một khối. |
| 19 | Khối – danh sách | Danh sách việc/bài/đơn: tiêu đề, phụ đề, huy hiệu trạng thái có màu, bấm mở chi tiết | GET /api/portal → `blocks[].list[]` | **Một phần** (danh sách và huy hiệu đủ; bấm mục `/news/{id}`, `/timeoff/{id}` rơi về Trang chủ vì `router/index.js` thiếu tuyến) | `list = { title, subtitle, link, badge, badgeColor }`; `badgeColor` ∈ `red, orange, green, blue, gray`. Tối đa 8 dòng một khối. |
| 20 | Khối | Thông điệp rỗng riêng của khối | GET /api/portal → `blocks[].empty` | **Một phần** (chỉ hiện khi khối trống hẳn) | Bản cũ còn hiện `empty` khi **có chỉ số nhưng mọi giá trị đều bằng "0"** (vd "Không có việc đang mở" dù vẫn in 3 dòng số 0) — `/ui` bỏ mất nhánh này. |
| 21 | Khối | Ghi chú cuối khối | GET /api/portal → `blocks[].note` | **Có** | Hiện chỉ khối Phiếu lương dùng (nhắc số liệu lương chỉ xem trong phân hệ Tiền lương). |
| 22 | Khối | **Khối lỗi cô lập**: báo "Không tải được khối thông tin này. Các khối khác vẫn hiển thị bình thường." | GET /api/portal → `blocks[].error` | **Có** | Khối lỗi vẫn giữ `key`, `title`, `icon`, `order` = 999 (xuống cuối). Một phân hệ hỏng không được làm sập trang. |
| 23 | Trạng thái rỗng | Thông điệp khi không có khối nào | GET /api/portal | **Có** | Xảy ra với tài khoản khách chỉ được cấp `portal`: máy chủ lọc `blocks` theo `allowed_modules`. |
| 24 | Nội dung khối | Phủ đủ **12 khối** máy chủ có thể trả, không cần dựng riêng từng khối | GET /api/portal | **Có** | `tasks` Việc cần làm · `news` Thông báo, chính sách cần đọc · `docs` Văn bản cần đọc, xử lý · `hrm` Hợp đồng, hồ sơ nhân sự · `timeoff` Nghỉ phép, công tác · `requests` Đề xuất – phê duyệt · `attendance` Chấm công tháng … · `meetings` Lịch họp của tôi · `assets` Tài sản đang giữ · `payroll` Phiếu lương (chỉ liên kết, không số liệu) · `kpi` Đánh giá xếp loại · `goals` Mục tiêu đang theo đuổi. Khối chỉ xuất hiện khi bảng của phân hệ đó tồn tại → **giao diện phải chịu được thiếu khối bất kỳ**. |

### C. Lịch của tôi (cũ `#/me/calendar` → mới tab `/portal?tab=calendar`)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 25 | Điều hướng | Màn lịch có **địa chỉ riêng** mang `view` (tháng/tuần) và `date` → chia sẻ, đánh dấu, quay lại được | — | **Có** (dùng `useUrlState` trong `PortalCalendarTab.vue`, `PortalView.vue` tự mở tab lịch khi có `view`/`date`) | `view` và `date` đã nằm trên địa chỉ. |
| 26 | Điều hướng | Nút quay lại Cổng cá nhân | — | **Có** (thẻ "Tổng quan cá nhân" trong `PortalView.vue`) | |
| 27 | Thanh công cụ | **Kỳ trước / Hôm nay / Kỳ sau** + tiêu đề kỳ ("Tháng 12 năm 2026" hoặc "Tuần … đến …") | GET /api/portal/calendar?from=&to= | **Có** | Khoảng gửi lên: tháng = từ thứ Hai của tuần chứa ngày 1 đến Chủ nhật của tuần chứa ngày cuối tháng; tuần = thứ Hai → Chủ nhật. Máy chủ từ chối `from > to` (400) và khoảng > **400 ngày** (400). Thiếu `from`/`to` thì mặc định tháng hiện tại. |
| 28 | Thanh công cụ | Số mục đang hiển thị ("N mục", đếm sau khi ẩn nguồn) | — (đếm phía trình duyệt) | **Thiếu** | |
| 29 | Thanh công cụ | Chuyển **Tháng / Tuần** | GET /api/portal/calendar | **Có** | |
| 30 | Lưới tháng | 7 cột có hàng tên thứ (Thứ Hai → Chủ nhật), ngày của tháng khác làm mờ, tối đa 4 mục mỗi ô | GET /api/portal/calendar | **Có** | Tuần bắt đầu từ thứ Hai. |
| 31 | Lưới tuần | 7 cột, mỗi ô hiện **hết** mục trong ngày, nhãn ngày kèm tên thứ và ngày/tháng | GET /api/portal/calendar | **Có** | |
| 32 | Lưới ngày | Ngày nghỉ (thứ Bảy, Chủ nhật, ngày lễ) nền xám; **ngày làm bù** không tính nghỉ | GET /api/portal/calendar → `holidays[]` | **Có** (`PortalCalendarTab.vue` tô nửa ô cho lễ buổi sáng / chiều, ghi rõ trên nhãn; ngày làm bù không tính nghỉ) | `holidays = { date, name, part, kind }`. |
| 33 | Lưới ngày | Tên ngày lễ hiện trong ô ngày (màu khác cho ngày làm bù) | GET /api/portal/calendar → `holidays[]` | **Có** | |
| 34 | Mục lịch | Mỗi mục: giờ bắt đầu in đậm (mục cả ngày thì không) + tiêu đề; bấm mở chi tiết ở phân hệ nguồn | GET /api/portal/calendar → `items[]` | **Một phần** (giờ, tiêu đề, nhiều ngày đúng; bấm mục nghỉ phép `/timeoff/{id}` và bảng tin `/news/{id}` rơi về Trang chủ) | `item = { uid, source, title, start, end, all_day, location, link, badge }`. `link` trỏ `/tasks/{id}`, `/meetings/{id}`, `/timeoff/{id}`, `/booking/{id}`, `/news/{id}`, `/esign/{id}` — cần đủ các tuyến đó. Mục nhiều ngày phải xuất hiện ở **mọi ngày trong khoảng** `start`–`end`. |
| 35 | Mục lịch | **Màu mục theo nguồn** và chú thích khi rê chuột (tiêu đề, địa điểm, khoảng giờ) | GET /api/portal/calendar → `items[].source` | **Thiếu** | 6 nguồn đang cùng một màu. Cần bảng màu cho `tasks, meetings, timeoff, booking, news, esign` dùng chung với chấm ở chú giải (dòng 38). |
| 36 | Mục lịch | Nút **"Thêm N mục"** mở hộp danh sách đầy đủ của ngày (nhãn nguồn, giờ, địa điểm, huy hiệu) | — (dữ liệu đã có) | **Một phần** (có hộp, thiếu chấm màu nguồn và **huy hiệu** `badge`) | `badge` là chữ ngắn máy chủ đặt: "Ưu tiên cao", "Chờ duyệt", "Đến lượt ký". |
| 37 | Chú giải | Ô tích bật/tắt **từng nguồn** kèm số mục, nhớ lựa chọn giữa các lần vào | GET /api/portal/calendar → `sources[]` | **Có** | `sources = { key, label, available, count, error? }`; chỉ hiện nguồn `available = true` (bảng của phân hệ tồn tại và tài khoản khách được cấp phân hệ đó). Lựa chọn ẩn lưu ở bộ nhớ trình duyệt. |
| 38 | Chú giải | Chấm màu theo nguồn + **báo lỗi từng nguồn** ngay trong chú giải | GET /api/portal/calendar → `sources[].error` | **Thiếu** | Khi một phân hệ đọc hỏng, máy chủ trả `error: "Không đọc được dữ liệu của phân hệ này"` cho riêng nguồn đó và vẫn trả các nguồn còn lại — giao diện đang nuốt mất thông báo này. |
| 39 | Xuất lịch | **Tải tệp .ics** theo đúng khoảng đang xem | GET /api/portal/calendar.ics?from=&to= | **Có** | Trả `text/calendar`, tên tệp `lich-cua-toi-<from>-<to>.ics`. Luôn lấy đủ 6 nguồn (không theo ô tích đang ẩn). |
| 40 | Ghi chú | Dòng giải thích cuối trang: chỉ hiện mục của chính bạn theo quyền xem; nền xám = ngày nghỉ; chữ xanh = ngày làm bù; bấm mục để mở chi tiết | — | **Thiếu** | |
| 41 | Lọc nguồn | Lọc nguồn **phía máy chủ** (tải nhẹ hơn khi ẩn bớt nguồn) | GET /api/portal/calendar?sources=tasks,meetings | **Thiếu** | Tuyến Rust đã hỗ trợ tham số `sources` (danh sách khóa cách nhau dấu phẩy) nhưng **cả bản cũ lẫn `/ui` đều chưa dùng** — hai bản đều tải hết rồi lọc ở trình duyệt. Nên dùng khi người dùng ẩn nguồn lâu dài. |

### D. Đăng ký lịch trên điện thoại / Outlook (.ics)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 42 | Hộp thoại | Mở hộp **Đăng ký lịch** từ đầu trang | GET /api/portal/ical-token | **Có** | `/ui` gọi sẵn lúc vào trang để hiện ô "Trạng thái iCal", gọi lại khi mở hộp. |
| 43 | Trạng thái | Trạng thái đường dẫn: **Đang có hiệu lực / Chưa tạo**, thời điểm tạo, lần ứng dụng lịch đọc gần nhất + số lượt | GET /api/portal/ical-token | **Có** | Trả `{ active, prefix, created_at, last_used_at, use_count }`; khi chưa tạo chỉ có `{ active: false }`. |
| 44 | Tạo | **Tạo / tạo lại** đường dẫn (tạo lại thì thu hồi đường dẫn cũ), hiện đường dẫn **một lần duy nhất** + nút Sao chép | POST /api/portal/ical-token | **Có** | Trả thêm `path` và `url` (ghép với `settings.mail.app_url`, không có thì lấy từ máy chủ đang gọi). Địa chỉ dạng `/api/public/portal/ical/<mã 64 ký tự>.ics`. Máy chủ chỉ lưu SHA-256 nên **không lấy lại được** — nhắc người dùng dán ngay. Cần tiêu đề `X-Requested-With`. Quá 10 lần/giờ → 429 "Tạo lại quá nhiều lần, vui lòng đợi". |
| 45 | Thu hồi | **Thu hồi** đường dẫn, có hỏi xác nhận kèm cảnh báo ứng dụng lịch sẽ ngừng cập nhật | DELETE /api/portal/ical-token | **Có** | Trả `{ ok, revoked }` (số bản ghi bị thu hồi). Ghi nhật ký `portal.ical_revoke`. |
| 46 | Cảnh báo | Nhắc đường dẫn chứa mã bí mật, ai có đường dẫn đều xem được lịch, phạm vi 60 ngày trước – 12 tháng sau, thu hồi được bất cứ lúc nào | — | **Có** | |
| 47 | Hướng dẫn | Chỉ dẫn thao tác trong ứng dụng lịch: chọn **"Thêm lịch từ URL"** / "Đăng ký lịch" rồi dán đường dẫn | — | **Thiếu** | Một câu, nhưng là chỗ người dùng hay tắc nhất. |
| 48 | Nhận diện | Hiện **6 ký tự đầu** của mã để người dùng đối chiếu đường dẫn đang dùng | GET /api/portal/ical-token → `prefix` | **Thiếu** | Máy chủ đã trả `prefix`; cả bản cũ lẫn `/ui` đều chưa hiển thị. Hữu ích khi nghi ngờ lộ mã. |

### Giao diện mới có thêm so với bản cũ

| Chức năng `/ui` đang có mà bản cũ không có | Giữ hay bỏ | Ghi chú |
|---|---|---|
| 4 ô số đầu trang: Khối thông tin, Trạng thái iCal, Vai trò của tôi, Đồng nghiệp cùng phòng | **Giữ**, nhưng đổi nội dung | "Khối thông tin" và "Vai trò của tôi" là số đếm kỹ thuật, người dùng không dùng để làm gì. Nên thay bằng số việc thật sự cần xử lý (việc quá hạn, đề xuất chờ duyệt, văn bản chưa đọc) — các con số này đã nằm sẵn trong `blocks[].items[]`, không cần gọi thêm tuyến nào. |
| Gộp hai màn (cổng + lịch) thành một trang có tab, ghi `?tab=calendar` | Giữ | Nhưng phải bổ sung `view` và `date` vào địa chỉ (dòng 25). |
| `StateView` chuẩn hóa 4 trạng thái (đang tải / lỗi / rỗng / có dữ liệu) + nút **Thử lại** | Giữ | Tốt hơn bản cũ (bản cũ hỏng là trắng trang). |
| Trạng thái iCal hiện ngay đầu trang, không phải mở hộp thoại | Giữ | |
| Tải cổng và trạng thái iCal song song bằng `Promise.allSettled` — lỗi iCal không làm hỏng trang | Giữ | Đúng tinh thần "cô lập lỗi từng khối" của máy chủ. |
| Hộp xác nhận thu hồi dùng thành phần `ConfirmModal` chung | Giữ | |

**Điều cần biết thêm về máy chủ**

- **Cổng không có quyền riêng** (`seed_perms` rỗng, khớp bản Node): không có cờ `perm.*` nào để ẩn/hiện nút. Toàn bộ dữ liệu đã lọc theo người đăng nhập ở máy chủ, **admin cũng không xem hộ người khác** — giao diện không cần (và không được) thêm ô chọn người.
- **Ba mã lỗi cổng vào** cần màn báo riêng, không được hiện trang trắng:
  - `401` "Tài khoản đã hết hạn" → đưa về màn đăng nhập kèm lý do.
  - `403` `details.code = "GUEST_FORBIDDEN"` → tài khoản khách chưa được cấp phân hệ `portal`.
  - `403` `details.code = "MUST_CHANGE_PASSWORD"` → chuyển thẳng sang màn đổi mật khẩu.
- **Tài khoản khách**: máy chủ lọc `blocks` theo `allowed_modules` và luôn chặn 11 phân hệ (`admin, hrm, payroll, kpi, dashboard, attendance, onboarding, delegation, recruit, training, automation`); nguồn lịch cũng bị lọc tương ứng (`available: false`). Giao diện chỉ cần tôn trọng `blocks[]` và `sources[].available`, không tự suy.
- **Tuyến công khai** `GET /api/public/portal/ical/{token}.ics` không cần đăng nhập (xác thực bằng mã trong đường dẫn) — không dựng giao diện, chỉ là đích của đường dẫn ở dòng 44. Giới hạn 120 lượt/giờ theo IP và 60 lượt/giờ theo mã; mã bị thu hồi, tài khoản khóa/hết hạn/loại dịch vụ đều trả 404.
- Tuyến `GET /api/portal/calendar` chịu được **một nguồn hỏng** (trả `sources[].error`, các nguồn khác vẫn có dữ liệu) và `GET /api/portal` chịu được **một khối hỏng** (trả `blocks[].error`). Giao diện phải hiển thị cả hai mức lỗi cục bộ này thay vì báo lỗi toàn trang.
- Các khối và mục lịch dẫn sang phân hệ khác bằng đường dẫn tương đối (`/tasks/{id}`, `/requests/{id}`, `/docs/incoming/{id}`, `/hrm/{id}`, `/timeoff/{id}`, `/meetings/{id}`, `/assets/{id}`, `/assets/mine`, `/kpi/evaluations/{id}`, `/goals/{id}`, `/booking/{id}`, `/news/{id}`, `/esign/{id}`, `/payroll`, `/timeoff/balances`). `/ui` đang bỏ dấu `#` rồi đẩy thẳng vào bộ định tuyến — **đường dẫn nào chưa có tuyến sẽ rơi vào trang 404**, cần rà lại khi dựng.
- Các tuyến lõi `/api/files`, `/api/comments`, `/api/notifications`, `/api/search`, `/api/directory/*` do Node phục vụ qua cổng — phân hệ `portal` **không dùng tuyến nào trong số đó**.

## 3. Màn hình và bố cục nên có

1. **Cổng cá nhân** (`/portal`) — đầu trang (Thông tin cá nhân · Hồ sơ nhân sự · Lịch của tôi · Làm mới · Đồng bộ lịch .ics) → dải ô số "Cần bạn xử lý" → thẻ hồ sơ hai cột: trái là ảnh + bảng thông tin, phải là 3 thẻ người quản lý có nút gọi/gửi thư → lưới khối 3 cột (2 cột ≤ 1024px, 1 cột ≤ 768px).
2. **Khối thông tin (thành phần chung)** — một thành phần `PortalBlock` nhận đúng cấu trúc `blocks[]`: đầu khối (biểu tượng + tiêu đề + "Mở"), dãy chỉ số có tô màu, danh sách có huy hiệu, thông điệp rỗng, ghi chú, và biến thể khối lỗi. Dựng đúng một lần là phủ cả 12 khối, kể cả khối phân hệ sau này thêm.
3. **Lịch của tôi** (`/portal/calendar`, giữ cả `?view=` và `?date=`) — thanh công cụ (kỳ trước · Hôm nay · kỳ sau · tiêu đề kỳ · "N mục" · Tháng/Tuần · Tải .ics) → chú giải 6 nguồn có chấm màu, ô tích, số đếm và chỗ báo lỗi từng nguồn → lưới tháng hoặc tuần → ghi chú giải thích màu nền.
4. **Hộp "Thêm N mục"** — danh sách mục trong một ngày: chấm màu nguồn, tiêu đề, nhãn nguồn, khoảng giờ, địa điểm, huy hiệu; bấm là mở chi tiết.
5. **Hộp đăng ký lịch .ics** — cảnh báo bí mật → ô đường dẫn hiện một lần + Sao chép → bảng trạng thái (trạng thái, 6 ký tự đầu mã, tạo lúc, đọc gần nhất + số lượt) → hướng dẫn "Thêm lịch từ URL" → nút Tạo / Tạo lại · Thu hồi (có xác nhận) · Đóng.
6. **Màn chặn cổng vào** — ba trạng thái 401/403 ở mục "Điều cần biết thêm", mỗi trạng thái một thông điệp và một lối đi tiếp (đăng nhập lại, liên hệ quản trị, đổi mật khẩu).
7. **Điện thoại (≤ 768px)** — hồ sơ một cột, khối một cột; lịch chuyển sang **danh sách theo ngày** thay vì lưới 7 cột (lưới tháng trên màn 375px không đọc được); vùng chạm ô ngày và mục lịch ≥ 44px.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Tài liệu đối chiếu Base (`docs/song-song/doi-chieu-base-D-nentang.md`, nhóm D) xếp `portal` ở mức **95%** và ghi "thiếu chính: không" — mọi chức năng của bản Node đều đã có tuyến Rust. Khoảng trống còn lại đến từ đặc tả kiểu Lark (`docs/lark/portal.md`, `portal-workplace.md`) và nhóm chức năng Base Xspace mà bản Node cố ý không làm.

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| **Kho ứng dụng theo vai trò** (lưới 29 phân hệ gom theo 4 nhóm nghiệp vụ, tự ẩn phân hệ không có quyền) | Lark Workplace / Base Xspace | Cao | Menu trái dài 29 mục rất khó tìm. Cần tuyến trả danh mục phân hệ được cấp quyền — chưa có cả máy chủ lẫn giao diện. |
| **Ghim lối tắt phân hệ** (tối đa 6–8 ứng dụng hay dùng lên đầu trang) | Lark Workplace | Cao | Đặc tả đề nghị bảng `rs_portal_user_prefs` và tuyến `PUT /api/portal/prefs` — **chưa có bảng, chưa có tuyến**. |
| **Trung tâm "Cần bạn xử lý"** gộp sẵn 4 nhóm việc khẩn của cá nhân trong một lời gọi, tách khỏi số liệu tham khảo | Lark Workplace | Cao | Hiện giao diện phải tự nhặt từ `blocks[].items[]`. Làm được ngay ở giao diện (xem bảng "Giao diện mới có thêm"), nhưng muốn đúng đặc tả thì cần `GET /api/portal/summary` phân biệt `kind: action` / `kind: info`. |
| **Người dùng tự ẩn/hiện và kéo thả sắp xếp khối** trên trang cá nhân | Lark Workplace | Vừa | Cần `hidden_blocks` + `block_order` trong tùy chọn cá nhân. Chưa có. |
| **Bảng lệnh tìm nhanh (Ctrl+K)** gộp kết quả nhiều phân hệ + lối tắt thao tác ("Tạo đề xuất", "Đặt phòng họp") | Lark Workplace | Vừa | Đặc tả đề nghị `GET /api/portal/search?q=`; hiện chỉ có `/api/search` lõi do Node phục vụ, chưa gom theo phân hệ và chưa lọc theo tài khoản khách. |
| **Lối tắt thao tác nhanh cấp cơ quan** (quản trị đặt sẵn danh mục lối tắt cho toàn Ban) | Lark Workplace | Thấp | Đặc tả đề nghị bảng `rs_portal_quick_links` + tuyến `GET/POST/DELETE /api/portal/quick-links`. Chưa có. Nếu làm, phải chặn đường dẫn ngoài và `javascript:`. |
| **Móc nối `Module::portal(ctx, user)`** để mỗi phân hệ tự trả khối tóm tắt (thay vì cổng đọc thẳng bảng của phân hệ khác) | Chuẩn phát triển nội bộ (`03-QUY-UOC-PHAT-TRIEN.md`) | Vừa | Rust chưa có sổ đăng ký phân hệ nên cổng luôn đọc dự phòng — ghi rõ trong `MODULE-PORTAL.md`. **Không ảnh hưởng giao diện** (cấu trúc `blocks[]` giữ nguyên), nhưng là lý do khối chấm công còn thiếu chỉ số công chuẩn / đi muộn và khối nhân sự chưa có kỳ nâng bậc lương. |
| Ghi chú cá nhân, tài liệu cá nhân, lịch/nhắn tin/bảng điều khiển riêng của Xspace | Base Xspace | Thấp | Bản Node cố ý không làm — các chức năng này nằm ở phân hệ khác (`docs`, `chat`, `dashboard`). Không đưa vào phạm vi `portal`. |

## 5. Thứ tự làm đề nghị

1. **Vá nhanh những chỗ mất chức năng** (ít việc, thấy ngay): hai nút Thông tin cá nhân / Hồ sơ nhân sự; nút gọi và gửi thư trên thẻ người quản lý (tôn trọng `phone_hidden` / `email_hidden`); dòng Chức danh và Ngày sinh; liên kết `tel:` / `mailto:` trong bảng thông tin.
2. **Màu theo nguồn cho lịch**: bảng màu 6 nguồn dùng chung cho mục lịch, chấm ở chú giải và chấm trong hộp "Thêm N mục"; thêm huy hiệu `badge` và chú thích rê chuột.
3. **Thêm tuyến chuyển hướng** `/timeoff/{id}`, `/timeoff/balances`, `/news/{id}` trong `router/index.js` (kèm cho `TimeoffView` mở đơn theo tham số).
4. Bổ sung số đếm "N mục", ghi chú giải thích màu nền, thông điệp rỗng khi mọi chỉ số bằng 0.
5. **Hiện lỗi cục bộ đúng chỗ**: `sources[].error` trong chú giải lịch, biểu tượng khối (`blocks[].icon`) ở đầu mỗi khối.
6. **Hoàn thiện hộp .ics**: hướng dẫn "Thêm lịch từ URL", hiện 6 ký tự đầu mã (`prefix`), thông điệp riêng cho lỗi 429.
7. **Ba màn chặn cổng vào** (401 hết hạn, 403 `GUEST_FORBIDDEN`, 403 `MUST_CHANGE_PASSWORD`) — dùng chung cho mọi phân hệ, không chỉ `portal`.
8. **Đổi 4 ô số đầu trang** thành số việc cần xử lý thật, lấy từ `blocks[].items[]`.
9. **Bố cục điện thoại**: lịch dạng danh sách theo ngày thay lưới 7 cột, vùng chạm ≥ 44px.
10. **Chuyển sang lọc nguồn phía máy chủ** (`?sources=`) khi người dùng ẩn nguồn lâu dài; sau cùng mới tới nhóm Lark (kho ứng dụng, ghim lối tắt, ẩn/sắp xếp khối, bảng lệnh Ctrl+K) — các mục này cần máy chủ làm trước.
