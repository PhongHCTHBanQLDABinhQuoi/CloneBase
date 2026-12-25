# Giao diện `dashboard` — Bảng điều hành : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/dashboard.js (475 dòng) · Tệp mới: platform-rust/web/src/views/DashboardView.vue (292 dòng), views/dashboard/DashboardWidgets.vue (281), views/dashboard/DashboardCharts.vue (139), views/dashboard/DashboardBoardEditor.vue (139), api/dashboard.js (12) — tổng 863 dòng · Ngày lập: 24/12/2026

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 60 · `/ui` đã Có: 19 · Một phần: 24 · Thiếu: 17 → mức phủ ≈ 52% (Có = 1, Một phần = 0,5) — chấm lại 25/12/2026
- **Mất gần hết liên kết "bấm số để mở danh sách"** — đây là lý do tồn tại của bảng điều hành. Máy chủ trả sẵn `links.*` cho từng ô, từng dòng phòng, từng loại đề xuất, từng mẫu quy trình, từng tuần của biểu đồ; `/ui` chỉ dùng ở khối thẻ chỉ số và điểm biểu đồ. Bốn khối Đề xuất / Quy trình / Văn bản / Nghỉ phép có thẻ số nhưng **không bấm được**, bảng "Công việc theo phòng" để `:clickable="false"` nên con số trong bảng cũng chết.
- **Mất hai khối phụ trong "Đề xuất – phê duyệt"**: thanh "Chờ duyệt theo loại đề xuất" (`by_type`, máy chủ trả sẵn tối đa 6 loại kèm liên kết) bị bỏ hoàn toàn; "Chờ duyệt lâu nhất" mất tên loại và mốc "chờ từ lúc nào" (`activated_at`) — mất mốc này thì không biết phiếu nằm bao lâu.
- **Khối "Phiếu quy trình theo bước" rút thành danh sách chữ**: mất thanh tỷ lệ theo bước, mất số phiếu quá hạn từng bước, mất huy hiệu quá hạn và liên kết sang mẫu quy trình. Người điều hành không còn nhìn ra "nghẽn ở bước nào".
- **Bảng "Công việc theo phòng" rút từ 6 cột xuống 4**: mất cột *Đúng hạn*, *Tỷ lệ đúng hạn* (`on_time_rate`, máy chủ tính sẵn), mất **hàng Cộng**, mất thụt lề phòng con và mất đoạn chú thích cách tính — mà chú thích đó là thứ giải thích vì sao "quá hạn" khác "hoàn thành trong kỳ".
- **Lịch họp tuần mất bố cục theo ngày**: không còn dải 7 huy hiệu "T2 15/12: 3" (tô đậm hôm nay), không còn gom nhóm theo ngày, không còn giờ kết thúc và người chủ trì. Dữ liệu `days[]`, `end_at`, `chair` đều có sẵn trong phản hồi.
- **Không còn trang riêng cho bảng tùy chỉnh**: `/dashboard/boards` và `/dashboard/boards/{id}` không có trong bộ định tuyến mới (chỉ có `/dashboard`), nên mọi liên kết cũ tới một bảng cụ thể đều gãy.

## 2. Bảng chức năng (theo giao diện cũ)

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Đầu trang | Tiêu đề "Bảng điều hành" + dòng phụ: phạm vi xem, kỳ số liệu, thời điểm cập nhật | GET /api/dashboard | **Có** | Dòng phụ ghép từ `scope.label` + `range.from`–`range.to` + `generated_at`. `scope.label` = "Toàn Ban" (khi `view_all`), tên phòng đã chọn, hoặc danh sách tên các phòng mình phụ trách. |
| 2 | Đầu trang | Nút **Làm mới** (tải lại số liệu) | GET /api/dashboard | **Có** | `/ui` có trạng thái `loading` trên nút. Nên gắn `class="no-print"` cho nút này như nút In. |
| 3 | Đầu trang | Nút **In** (bản in bỏ tab và bộ lọc) | — | **Một phần** (có `window.print()` và `.no-print` cho tab/bộ lọc, nhưng chưa có khổ in: biểu đồ SVG và lưới 2 cột không co theo khổ A4) | Cần một khối `@media print` đặt lưới về 1 cột, bỏ bóng đổ, ép màu biểu đồ. |
| 4 | Tab | Tab **Bảng điều hành chung** / **Bảng tùy chỉnh (N)** | GET /api/dashboard/boards | **Có** | Số N = số bảng trả về (gồm cả bảng được chia sẻ). |
| 5 | Tab | Người **không có quyền** xem số liệu thì vào thẳng Bảng tùy chỉnh, ẩn tab chung | — | **Có** (`DashboardView.vue` → `canMain`) | Cũ ẩn tab theo `dashboard.view \|\| dashboard.view_all`. `/ui` thêm `auth.user?.is_admin`, khớp `can_dash` của máy chủ vì `User::can` luôn đúng với quản trị hệ thống. |
| 6 | Bộ lọc | Chọn **Kỳ**: Tháng này / Tháng trước / Quý này / Năm nay / 30 ngày qua / 90 ngày qua / Tùy chọn | GET /api/dashboard?from=&to= | **Có** | Máy chủ chỉ nhận `from`/`to` dạng `YYYY-MM-DD`; bảng chọn kỳ là việc của giao diện. Mặc định khi thiếu tham số: từ ngày 01 tháng hiện tại đến hôm nay. `from > to` → 400 "Ngày bắt đầu phải trước ngày kết thúc". |
| 7 | Bộ lọc | Hai ô ngày **Từ / Đến** luôn hiện; sửa ngày thì tự chuyển Kỳ sang "Tùy chọn" | GET /api/dashboard?from=&to= | **Một phần** (hai ô chỉ hiện khi đã chọn "Tùy chọn"; không tự chuyển kỳ khi sửa ngày) | Nên giữ cách cũ: hai ô luôn hiện, hiển thị khoảng của kỳ đang chọn, sửa ngày thì `preset = custom`. |
| 8 | Bộ lọc | Chọn **Phòng**; mục trống ghi "Toàn Ban" hoặc "Các phòng tôi phụ trách" | GET /api/dashboard?department_id= | **Một phần** (chỉ hiện khi `scope.departments` có hơn 1 phòng; thiếu thụt lề phòng con) | `scope.departments` = `[{id, name, code, parent_id}]` **đã lọc theo quyền**. Chọn phòng ngoài phạm vi → 403 "Bạn chỉ được xem số liệu của phòng mình phụ trách". Giá trị không phải số bị coi là ngoài phạm vi (fail-closed). Cũ thụt lề phòng con bằng tiền tố "— " theo `parent_id`. |
| 9 | Bộ lọc | Giữ bộ lọc trên **địa chỉ** (`?preset=&from=&to=&dept=`), tải lại trang không mất | — | **Có** (dùng `useUrlState` trong `DashboardView.vue`) | Địa chỉ mang `preset`, `from`, `to`, `dept` cùng `tab`, `board`. |
| 10 | Trạng thái | Người chưa phụ trách phòng nào: thông báo riêng thay vì bảng trống | GET /api/dashboard → 403 | **Một phần** (hiện qua khối lỗi chung có nút "Thử lại") | Máy chủ trả 403 "Bạn chưa được phân công phụ trách phòng nào nên chưa có số liệu để xem". Nên hiện nguyên văn, kèm gợi ý mở Bảng tùy chỉnh — bấm "Thử lại" không bao giờ hết lỗi này. |
| 11 | Trạng thái | Tài khoản khách chưa được mở phân hệ | GET /api/dashboard → 403 | **Một phần** (lọt vào khối lỗi chung) | Thông điệp máy chủ: "Tài khoản khách không được dùng chức năng này". |
| 12 | Thẻ chỉ số | Dải 8 thẻ: Công việc đang thực hiện · Hoàn thành trong kỳ · Công việc quá hạn · Đề xuất chờ duyệt · Phiếu quy trình đang xử lý · Văn bản đến quá hạn · Cuộc họp tuần này · Vắng mặt hôm nay | GET /api/dashboard | **Một phần** (`DashboardWidgets.vue` → `kpiList`: thiếu dòng phụ quá hạn bước và đang xử lý, `on_time_rate` rỗng in thành 0%, nhãn lệch bản cũ) | Có đủ 8 thẻ nhưng: (a) thẻ Quy trình mất dòng phụ "N quá hạn bước", thẻ Văn bản mất "N đang xử lý"; (b) `on_time_rate` có thể là `null` (chưa có việc nào có hạn) — `/ui` đổi thành `0` và in "Đúng hạn 0%", phải hiện "—"; (c) nhãn nên giữ nguyên văn cũ ("Công việc đang thực hiện", không phải "đang mở"). |
| 13 | Thẻ chỉ số | Bấm vào thẻ để mở danh sách tương ứng; thẻ không có liên kết thì **không bấm được** | — (điều hướng theo `links.*`) | **Một phần** (thẻ không có liên kết vẫn bấm được, `normLink()` đưa về `/dashboard`) | `/ui` bọc **mọi** thẻ trong `RouterLink`, thiếu liên kết thì `normLink()` trả `/dashboard` → bấm vào tự nạp lại trang. Phải chỉ bọc khi có `link`. |
| 14 | Thẻ chỉ số | Tô màu cảnh báo: quá hạn > 0 → đỏ, = 0 → xanh | — | **Thiếu** (`DashboardWidgets.vue` truyền `tone` nhưng `StatTile.vue` chỉ dùng `tone` cho biểu tượng, mà thẻ ở đây không truyền `icon` → không hiện màu nào) | Tô màu số hoặc viền thẻ theo `tone`, hoặc truyền `icon`. |
| 15 | Công việc theo phòng | Biểu đồ cột nhóm 3 chuỗi (đang thực hiện / hoàn thành trong kỳ / quá hạn), phân biệt bằng **kiểu tô** (đặc, viền, gạch chéo) chứ không chỉ bằng màu | GET /api/dashboard → `tasks.rows[]` | **Có** | Giữ nguyên ba kiểu tô — đây là yêu cầu tiếp cận (người khó phân biệt màu, bản in đen trắng). Chỉ vẽ phòng có ít nhất một số khác 0. |
| 16 | Công việc theo phòng | Bấm vào cột để mở danh sách việc của phòng đó | — (`rows[].links.open\|done\|overdue`) | **Có** | `DashboardCharts` đã `router.push` khi bấm cột. |
| 17 | Công việc theo phòng | Nhãn số trên đầu cột + chú giải + mẹo chỉ dẫn khi rê chuột | — | **Có** | Nhãn trục hoành dùng `code` của phòng, rê chuột hiện `name` đầy đủ. |
| 18 | Công việc theo phòng | Xoay nhãn trục hoành khi có nhiều hơn 7 phòng; co bề rộng biểu đồ theo cột lưới | — | **Thiếu** | `/ui` cố định `viewBox 640×260` và cắt nhãn còn 12 ký tự, không xoay — Ban có hơn 7 phòng là nhãn chồng nhau. |
| 19 | Công việc theo phòng | Bảng số liệu 6 cột: Phòng · Đang thực hiện · Hoàn thành trong kỳ · **Đúng hạn** · **Tỷ lệ đúng hạn** · Quá hạn | GET /api/dashboard → `tasks.rows[]` | **Một phần** (chỉ 4 cột) | Mỗi dòng có `open, doing, review, overdue, done, done_due, on_time, on_time_rate`. Thiếu hai cột đúng hạn là mất phần đánh giá chất lượng. |
| 20 | Công việc theo phòng | **Hàng Cộng** ở cuối bảng (có cả tỷ lệ đúng hạn chung) | GET /api/dashboard → `tasks.totals` | **Thiếu** | `totals` đã được máy chủ tính sẵn, đừng cộng lại ở giao diện. |
| 21 | Công việc theo phòng | Thụt lề phòng con (có tiền tố "— ") theo `parent_id` | — | **Thiếu** | Chỉ thụt khi phòng cha cũng có mặt trong danh sách. |
| 22 | Công việc theo phòng | Dòng "Chưa xác định phòng" khi xem toàn Ban và có việc không gắn phòng | GET /api/dashboard | **Thiếu** | Máy chủ chỉ thêm dòng này khi `scope.all` và thực sự có dữ liệu; dòng đó `links` rỗng. |
| 23 | Công việc theo phòng | Con số trong bảng là liên kết mở danh sách | — (`rows[].links`) | **Thiếu** | `/ui` đặt `:clickable="false"` cho `DataTable`. |
| 24 | Công việc theo phòng | Đoạn chú thích cách tính (quá hạn tính tại thời điểm xem; hoàn thành/đúng hạn tính theo ngày hoàn thành trong kỳ; chỉ tính việc chính, theo phòng người chủ trì) | — | **Thiếu** | Đây là phần giải thích số liệu, bắt buộc có vì lãnh đạo hay hỏi "sao hai con số không khớp". |
| 25 | Xu hướng 12 tuần | Biểu đồ đường 2 chuỗi: Hoàn thành / Đúng hạn (nét đứt), có dấu điểm khác nhau | GET /api/dashboard → `tasks.trend[]` | **Có** | 12 tuần tính ngược từ tuần chứa ngày "Đến"; mỗi phần tử `{from, to, done, on_time, link}`. |
| 26 | Xu hướng 12 tuần | Bấm vào điểm mở danh sách việc hoàn thành trong tuần | — (`trend[].link`) | **Có** | |
| 27 | Xu hướng 12 tuần | Tổng số việc hoàn thành ghi ở tiêu đề khối | — | **Thiếu** | Cộng `trend[].done`. |
| 28 | Xu hướng 12 tuần | Khối gập **"Xem bảng số liệu"**: bảng Tuần · Hoàn thành · Đúng hạn | — | **Thiếu** | Cần cho người dùng trình đọc màn hình và cho việc chép số sang báo cáo. |
| 29 | Xu hướng 12 tuần | Chú thích: tuần từ thứ Hai đến Chủ nhật, tuần cuối là tuần chứa ngày kết thúc kỳ | — | **Thiếu** | |
| 30 | Đề xuất – phê duyệt | 4 thẻ: Chờ duyệt · Quá hạn xử lý (SLA) · Trả lại bổ sung · Đã duyệt (gửi trong kỳ) | GET /api/dashboard → `requests.totals` | **Một phần** (thẻ **không bấm được**; thẻ "Đã duyệt" mất dòng phụ "N gửi, M từ chối") | `totals`: `pending, overdue, returned, submitted, approved, rejected`. `links.pending\|overdue\|returned\|approved` dẫn sang `/requests?scope=…`, `scope` do máy chủ chọn theo quyền (`all`/`dept`/`mine`) — đừng tự ghép đường dẫn. Lưu ý `overdue` = 0 khi bảng `req_steps` chưa có cột `due_at`. |
| 31 | Đề xuất – phê duyệt | Khối **"Chờ duyệt theo loại đề xuất"**: thanh tỷ lệ ngang theo từng loại + số phiếu, bấm mở danh sách lọc sẵn loại đó | GET /api/dashboard → `requests.by_type[]` | **Thiếu** | `by_type` = tối đa 6 loại nhiều nhất, mỗi phần tử `{name, type_id, n, link}`. Bề rộng thanh = `n / max(n)`. |
| 32 | Đề xuất – phê duyệt | Khối **"Chờ duyệt lâu nhất"** (6 phiếu): mã + tiêu đề, người gửi, loại, tên bước, "từ <giờ ngày>", huy hiệu Quá hạn / Khẩn | GET /api/dashboard → `requests.oldest[]` | **Một phần** (thiếu tên loại và mốc `activated_at`) | Máy chủ đã lọc per-object (`requests.can_view`) nên danh sách có thể ngắn hơn số "chờ duyệt". `overdue` do máy chủ tính từ `due_at`; `urgent` là cờ của phiếu. Liên kết `/requests/{id}`. |
| 33 | Phiếu quy trình | 4 thẻ: Đang xử lý · Quá hạn bước · Hoàn thành trong kỳ · Thất bại trong kỳ | GET /api/dashboard → `workflow.totals` | **Một phần** (thẻ không bấm được) | `links.active\|overdue\|done` dẫn `/workflow?scope=visible&tab=…`. Thẻ "Thất bại" cũ không có liên kết — giữ nguyên. |
| 34 | Phiếu quy trình | Theo từng **mẫu quy trình**: tên mẫu (bấm mở mẫu), số phiếu đang xử lý, huy hiệu "N quá hạn" | GET /api/dashboard → `workflow.templates[]` | **Một phần** (có tên + số phiếu, **thiếu** liên kết `/workflow/templates/{id}` và huy hiệu quá hạn) | Mẫu được sắp theo số phiếu đang xử lý giảm dần. |
| 35 | Phiếu quy trình | Theo từng **bước**: thanh tỷ lệ (đỏ khi có phiếu quá hạn) + số phiếu + "(N trễ)" | GET /api/dashboard → `templates[].steps[]` | **Một phần** (chỉ còn "số thứ tự. tên bước" và số phiếu) | Mỗi bước `{id, name, step_no, n, overdue}`; bước chưa xác định hiện "Chưa xác định bước". Bề rộng thanh tính trên số lớn nhất của **toàn bộ** các mẫu. |
| 36 | Phiếu quy trình | Chú thích "thanh màu đỏ: bước có phiếu quá hạn" | — | **Thiếu** | |
| 37 | Văn bản đến | 3 thẻ: Quá hạn xử lý · Đến hạn trong 3 ngày · Đang xử lý (kèm "N văn bản đến trong kỳ") | GET /api/dashboard → `docs.totals` | **Một phần** (thẻ không bấm được; thẻ "Đang xử lý" mất dòng phụ `received`) | `links.overdue` = `/docs/incoming?overdue=1&year=`, `links.open` = `/docs/incoming?year=` (để trống `year` là cố ý — bỏ lọc năm). |
| 38 | Văn bản đến | Danh sách quá hạn (8 văn bản): số/năm + trích yếu, ký hiệu, nơi ban hành, **phòng chủ trì, người chủ trì**, huy hiệu "Quá N ngày" | GET /api/dashboard → `docs.overdue_list[]` | **Một phần** (thiếu `symbol`, `main_dept_name`, `main_user_name`) | Máy chủ **chỉ trả văn bản độ mật thường** (`secrecy = 'normal'`) và còn lọc tiếp bằng `docs.can_view_in` của người xem — vì vậy danh sách thường ngắn hơn con số "quá hạn". Không được suy ra văn bản mật từ phần chênh lệch. |
| 39 | Lịch họp tuần | Tiêu đề khối kèm khoảng tuần (`from`–`to`) + liên kết "Lịch tuần" | GET /api/dashboard → `meetings` | **Một phần** (có liên kết "Mở lịch", mất khoảng tuần) | `from` = thứ Hai, `to` = Chủ nhật của tuần chứa hôm nay (không phụ thuộc kỳ lọc). |
| 40 | Lịch họp tuần | Dải 7 huy hiệu "T2 15/12: 3 cuộc họp", tô đậm hôm nay | GET /api/dashboard → `meetings.days[]` | **Thiếu** | `days` = `[{date, n}]` đủ 7 ngày kể cả ngày trống. |
| 41 | Lịch họp tuần | Danh sách gom **theo ngày** (có tên thứ, ghi "(hôm nay)"), mỗi cuộc họp: giờ bắt đầu–kết thúc, tiêu đề, địa điểm, người chủ trì; ngày đã qua hiện màu xám | GET /api/dashboard → `meetings.items[]` | **Một phần** (danh sách phẳng, chỉ giờ bắt đầu + ngày + địa điểm; thiếu gom nhóm, giờ kết thúc, người chủ trì, màu ngày đã qua) | `items` tối đa 40, đã lọc per-object (`meetings.can_view`); `place` = tên phòng họp hoặc địa điểm tự nhập, `chair` = người chủ trì hoặc chuỗi tự nhập. Liên kết `/meetings/{id}`. Lưu ý `total` là số **trước khi** cắt còn 40. |
| 42 | Nghỉ phép hôm nay | Tiêu đề kèm ngày + liên kết "Lịch nghỉ" | GET /api/dashboard → `timeoff` | **Một phần** (mất ngày trên tiêu đề) | `link` = `/timeoff/calendar`. |
| 43 | Nghỉ phép hôm nay | Số lớn "N / M người vắng mặt" | GET /api/dashboard → `timeoff.total`, `headcount` | **Có** | `total` đếm **số người** (một người nhiều đơn chỉ tính một); `headcount` là người đang làm việc, có phòng, bỏ tài khoản `admin`. |
| 44 | Nghỉ phép hôm nay | Liên kết "N đơn chờ duyệt" | GET /api/dashboard → `timeoff.pending` | **Thiếu** | Trường `pending` đã có trong phản hồi. |
| 45 | Nghỉ phép hôm nay | Danh sách người vắng: họ tên, phòng, loại nghỉ, **khoảng ngày nghỉ**, huy hiệu buổi (Cả ngày / Buổi sáng / Buổi chiều) | GET /api/dashboard → `timeoff.items[]` | **Một phần** (thiếu khoảng ngày `from_date`–`to_date`) | Đây là dữ liệu nhân sự: máy chủ **chỉ trả đơn đã duyệt** và chỉ trong phạm vi phòng được xem; không trả lý do nghỉ, không trả ghi chú. Giao diện **chỉ hiển thị đúng các trường có trong phản hồi** (`full_name`, `department_name`, `type_name`, `kind`, `part`, `from_date`, `to_date`), không suy diễn thêm. Ví dụ hiển thị: "Nguyễn Văn A (mẫu) — Phòng Hành chính – Tổng hợp, Nghỉ phép năm, 15/12 – 16/12". |
| 46 | Khối thiếu dữ liệu | Phân hệ chưa cài / chưa có bảng → thẻ ghi "Phân hệ chưa được cài đặt hoặc chưa có dữ liệu"; đọc lỗi → thẻ ghi thông điệp lỗi của khối đó | GET /api/dashboard → `<section>` = `null` hoặc `{error}` | **Một phần** (hiện `error`; khi `null` thì khối Đề xuất / Quy trình / Văn bản chỉ còn mỗi tiêu đề trống) | Máy chủ cố ý phân biệt hai ca: `null` = chưa có bảng của phân hệ; `{"error": "Không đọc được số liệu của phân hệ này"}` = đọc lỗi. **Không được hiển thị số 0 giả** cho cả hai ca. |
| 47 | Chân trang | Dòng nhắc: số liệu chỉ đọc, tổng hợp trực tiếp; phạm vi xem của bạn; "bấm vào con số để mở danh sách" | — | **Thiếu** | Thay đổi theo `scope.all`. |
| 48 | Bảng tùy chỉnh — danh sách | Hai khối **Bảng của tôi** / **Được chia sẻ với tôi**, thẻ hiển thị tên, mô tả, số widget | GET /api/dashboard/boards | **Một phần** | `can_edit` = người gọi là chủ sở hữu. `/ui` thiếu: tóm tắt chia sẻ ("chia sẻ cho N người, M phòng" / "chưa chia sẻ"), và **ẩn hẳn** khối "Được chia sẻ" khi rỗng thay vì hiện trạng thái rỗng. |
| 49 | Bảng tùy chỉnh — danh sách | Trạng thái rỗng kèm hướng dẫn tạo bảng | — | **Có** | |
| 50 | Bảng tùy chỉnh — xem | Mở một bảng: tên bảng làm tiêu đề, đường dẫn phân cấp, dòng phụ (bảng của bạn / của <người>, kỳ số liệu, cập nhật), lưới widget nửa – cả bề rộng | GET /api/dashboard/boards/{id} · GET /api/dashboard/boards/{id}/data | **Một phần** | `/ui` mở trong cùng trang qua `?board=`, **không có tuyến `/dashboard/boards/{id}`** → liên kết cũ gãy; mất đường dẫn phân cấp, mất mô tả bảng, tiêu đề trang vẫn là "Bảng điều hành". Không xem được → **404** "Không tìm thấy bảng điều hành" (cố ý không lộ bảng có tồn tại hay không). |
| 51 | Bảng tùy chỉnh — xem | Widget **"Việc cần tôi xử lý"**: danh sách việc đang chờ chính người xem, chỉ hiện mục có số > 0 | GET /api/dashboard/boards/{id}/data → `my_work[]` | **Có** (`DashboardWidgets.vue` hiện danh sách; lỗi lấy dữ liệu hiện `my_work_error`) | Dữ liệu do Rust hỏi lại `GET /api/home/summary` của **Node** bằng cookie phiên người xem. Node tắt/lỗi → `my_work: []` kèm `my_work_error`. Mỗi thẻ `{label, value, link, tone, icon, module}`. |
| 52 | Bảng tùy chỉnh — xem | Số liệu tính theo quyền **người xem**, không phải người tạo bảng; widget nào thiếu quyền thì ghi rõ | GET /api/dashboard/boards/{id}/data → `dashboard_error` | **Có** | `dashboard_error` = "Bạn chưa có quyền xem số liệu bảng điều hành". `/ui` có hiển thị trong thẻ. Nên giữ cả câu nhắc cuối trang. |
| 53 | Bảng tùy chỉnh — xem | Bộ lọc Kỳ (không có "Tùy chọn") + Phòng, mặc định theo `preset` của bảng | GET /api/dashboard/boards/{id}/data?from=&to=&department_id= | **Một phần** (bộ lọc đã lên địa chỉ; vẫn cho chọn "Tùy chọn"; lần tải đầu khi mở bảng chưa dùng `board.preset` vì `openBoard` gọi `rangeObj()` trước khi `router.replace` cập nhật trạng thái) | `board.preset` thuộc `month \| last_month \| quarter \| year \| d30 \| d90`; giá trị khác → 400 "preset không hợp lệ". |
| 54 | Bảng tùy chỉnh — tạo/sửa | Hộp thoại: Tên bảng (bắt buộc), Kỳ mặc định, Mô tả | POST /api/dashboard/boards · PUT /api/dashboard/boards/{id} | **Có** | Gửi kèm tiêu đề `X-Requested-With: qtdh`, thiếu → 403. |
| 55 | Bảng tùy chỉnh — tạo/sửa | Danh sách widget trên bảng: đổi độ rộng (nửa / cả bề rộng), chuyển lên – xuống, bỏ khỏi bảng | POST/PUT …/boards | **Có** | Tối đa 24 widget (máy chủ cũng chặn). Widget `tasks_by_dept` và `kpi_tiles` mặc định "cả bề rộng". |
| 56 | Bảng tùy chỉnh — tạo/sửa | **Thư viện widget**: bấm để thêm, mỗi mục có tên + mô tả; mục đòi quyền mà người dùng chưa có thì mờ đi kèm giải thích | GET /api/dashboard/widgets | **Một phần** (mờ đúng theo `available === false` nhưng **không nói vì sao**) | Thư viện cố định 9 widget: `my_work` (ai cũng dùng được), `kpi_tiles`, `tasks_by_dept`, `tasks_trend`, `requests`, `workflow`, `docs`, `meetings`, `timeoff`. Cần thêm lời: "Bạn chưa có quyền xem; người được chia sẻ có quyền vẫn xem được." |
| 57 | Bảng tùy chỉnh — tạo/sửa | **Chia sẻ** cho người và cho phòng ban | POST/PUT …/boards `{share_users[], share_depts[]}` | **Có** | Máy chủ bỏ im lặng người/phòng không hợp lệ (đã xóa, hoặc tài khoản không phải `staff`) — sau khi lưu nên đọc lại để hiện đúng danh sách thật. Chỉ gửi khóa `share_users`/`share_depts` khi muốn thay đổi; không gửi thì giữ nguyên. |
| 58 | Bảng tùy chỉnh — tạo/sửa | Dòng nhắc: người được chia sẻ **chỉ xem**, mỗi người thấy số liệu theo quyền của chính họ | — | **Thiếu** | Hiểu nhầm chỗ này dễ dẫn tới lo ngại lộ số liệu — nên ghi rõ trong hộp thoại. |
| 59 | Bảng tùy chỉnh — xóa | Xóa bảng, hỏi xác nhận có nêu hậu quả với người được chia sẻ | DELETE /api/dashboard/boards/{id} | **Có** | Chỉ chủ sở hữu: người khác → 403 "Chỉ người tạo bảng được xóa" (sửa cũng vậy). Xóa mềm (`deleted_at`). |
| 60 | Bảng tùy chỉnh — xem | Widget có khóa lạ (đã bỏ hỗ trợ) thì báo "Widget không còn hỗ trợ: <khóa>" | — | **Thiếu** | `/ui` không vẽ gì cả → ô trống khó hiểu. |

**Điều cần biết thêm về máy chủ**
- Toàn bộ 5 tuyến do **Rust** phục vụ, không có tuyến nào rơi xuống Node: `GET /api/dashboard`, `GET /api/dashboard/widgets`, `GET|POST /api/dashboard/boards`, `GET|PUT|DELETE /api/dashboard/boards/{id}`, `GET /api/dashboard/boards/{id}/data`. Ngoại lệ duy nhất: dữ liệu widget "Việc cần tôi xử lý" được Rust lấy lại từ `GET /api/home/summary` của Node.
- Mọi yêu cầu ghi (POST/PUT/DELETE) cần tiêu đề `X-Requested-With: qtdh` (chống CSRF) — `web/src/api/client.js` đã gắn sẵn.
- `GET /api/dashboard` **chỉ nhận 3 tham số**: `from`, `to`, `department_id`. Không có `preset`, không có phân trang, không có `format` (không xuất CSV/Excel).
- Quyền mặc định: `dashboard.view` + `dashboard.view_all` cấp cho vai trò `director`; `dashboard.view` cấp cho `manager`.
- Tất cả các khối con đều **chỉ đọc** từ bảng của phân hệ chủ quản và kiểm `sqlite_master` trước khi truy vấn, nên một phân hệ chưa port vẫn không làm hỏng trang.
- Ba danh sách (đề xuất chờ lâu nhất, văn bản quá hạn, cuộc họp trong tuần) được lọc **per-object** bằng `can_view` của chính phân hệ đó, sau khi đã lấy tối đa 20/40/40 dòng. Hệ quả: **số trong thẻ và số dòng trong danh sách có thể không khớp** — giao diện phải tránh viết "hiển thị N/N" và không được kết luận gì từ phần chênh lệch.
- `tasks` chỉ tính **việc chính** (`parent_id IS NULL`), theo `department_id` của việc; "quá hạn" là trạng thái `todo`/`doing` có hạn đã qua, tính tại thời điểm gọi API.
- Lịch họp: khi người xem bị giới hạn theo phòng, máy chủ vẫn cho thấy cuộc họp `in_week_schedule = 1` hoặc `all_staff = 1` của phòng khác (lịch tuần chung của Ban).
- `/ui` hiện gọi `boards()` và `widgets()` ở **mỗi lần** làm mới số liệu; nên chỉ gọi một lần khi mở trang.

## 3. Màn hình và bố cục nên có

1. **Trang `/dashboard` — tab "Bảng điều hành chung"** (người có `dashboard.view` hoặc `view_all`)
   - *Đầu trang*: tiêu đề, dòng phụ (phạm vi · kỳ · cập nhật lúc), nút **Làm mới**, **In**, **Tạo bảng**.
   - *Tab*: Bảng điều hành chung · Bảng tùy chỉnh (N).
   - *Thanh lọc* (đồng bộ với địa chỉ): Kỳ · Từ · Đến · Phòng (có thụt lề phòng con). Hiện số kỳ đang áp dụng bên phải.
   - *Dải thẻ chỉ số*: 8 thẻ, 4 cột trên màn rộng, 2 cột trên máy tính bảng, 1 cột trên điện thoại; chỉ thẻ có liên kết mới bấm được.
   - *Khối "Công việc theo phòng"* (cả bề rộng): biểu đồ cột nhóm bên trái, bảng 6 cột + hàng Cộng bên phải, chú thích cách tính bên dưới.
   - *Hai cột*: "Xu hướng hoàn thành 12 tuần" (biểu đồ + khối gập bảng số liệu + chú thích) · "Đề xuất – phê duyệt" (4 thẻ → thanh theo loại → danh sách chờ lâu nhất).
   - *Hai cột*: "Phiếu quy trình theo bước" (4 thẻ → từng mẫu → thanh từng bước) · "Văn bản đến quá hạn xử lý" (3 thẻ → danh sách).
   - *Hai cột*: "Lịch họp tuần này" (dải 7 ngày → nhóm theo ngày) · "Nghỉ phép, công tác hôm nay" (số lớn → đơn chờ duyệt → danh sách).
   - *Chân trang*: dòng nhắc phạm vi và "bấm số để mở danh sách".
2. **Tab "Bảng tùy chỉnh"**: hai khối thẻ "Bảng của tôi" (kèm tóm tắt chia sẻ) và "Được chia sẻ với tôi" (luôn hiện, có trạng thái rỗng riêng).
3. **Trang một bảng tùy chỉnh** — nên có tuyến riêng `/dashboard/boards/{id}` để chia sẻ và quay lại được: đường dẫn phân cấp → tên bảng → dòng phụ (sở hữu, kỳ, cập nhật) → mô tả → thanh lọc Kỳ/Phòng → lưới widget (nửa / cả bề rộng) → nút Sửa – chia sẻ, Xóa (chỉ chủ sở hữu) → dòng nhắc "số liệu theo quyền của bạn".
4. **Hộp thoại Tạo / Sửa bảng** (rộng, cuộn được): Tên · Kỳ mặc định · Mô tả → danh sách widget (đổi cỡ, lên/xuống, bỏ) → thư viện widget (mục mờ kèm lý do) → Chia sẻ (người, phòng) → dòng nhắc chỉ-xem. Vùng báo lỗi nằm trong hộp thoại.
5. **Hộp thoại Xóa bảng**: nêu rõ người được chia sẻ cũng mất quyền xem.
6. **Khổ in (A4 dọc)**: ẩn tab, thanh lọc và mọi nút; lưới về 1 cột; biểu đồ SVG co theo bề rộng giấy; giữ dòng "cập nhật lúc" để bản in có mốc thời gian.
7. **Điện thoại (≤ 600px)**: thẻ chỉ số 1 cột; biểu đồ cột chuyển thành bảng hoặc cho cuộn ngang; khối "Việc cần tôi xử lý" đưa lên đầu.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)

Cập nhật 25/12/2026 (gói 1 — nền tảng làm việc). Mục đã làm có tuyến Rust, giao diện `/ui` và đã bấm thử trên bản mẫu dữ liệu giả.

| Chức năng | Tình trạng |
|---|---|
| Tiến độ dự án, giải ngân vốn | Đã có: theo quyền `ipm`/`gpmb`, số tiền chỉ người quản lý hoặc tài chính |
| KPI xếp loại A/B/C/D theo phòng | Đã có: dùng tuyến của `kpi`, tối đa 4 quý theo kỳ hiện có |
| Xuất Excel/PDF | Đã có mã: `GET /api/dashboard/export` trả đúng tệp `.xlsx`; **chưa bấm thử hai nút Excel và In/PDF trên giao diện** |
| Gửi tóm tắt định kỳ | Đã có: thông báo trong hệ thống (không gửi thư), có gửi thử |
| Câu hỏi dữ liệu tự đặt | Đã có: nguồn trong danh sách cho phép (công việc, đề xuất, văn bản, nghỉ phép) |
| So với kỳ trước | Đã có: bảng riêng, chỉ so số đếm phát sinh trong kỳ |
| Ghim bảng làm trang chủ | Đã có |
| Nhúng nguồn ngoài | **Chưa làm** — chủ ý, tránh đưa dữ liệu ra ngoài |

Giới hạn đối chiếu Node↔Rust: tuyến mới chỉ có ở Rust nên bộ đối chiếu chỉ so được ca chặn người chưa đăng nhập; nghiệp vụ được giữ bằng kiểm thử Rust.

## 5. Thứ tự làm đề nghị

1. **Trả lại liên kết cho mọi con số**: bỏ bọc `RouterLink` khi không có `link`, gắn `links.*` cho 4 khối Đề xuất / Quy trình / Văn bản / Nghỉ phép và cho các ô trong bảng "Công việc theo phòng". Đây là việc đổi nhiều giá trị nhất cho người dùng.
2. **Bộ lọc**: hai ô ngày luôn hiện, sửa ngày thì chuyển kỳ sang "Tùy chọn"; mở bảng tùy chỉnh phải dùng `board.preset` ngay lần tải đầu; hiện màu cảnh báo trên thẻ số.
3. Hiện nguyên văn thông điệp 403 "chưa phụ trách phòng nào" thay cho khối lỗi có nút Thử lại.
4. **Hoàn thiện bảng "Công việc theo phòng"**: thêm cột Đúng hạn + Tỷ lệ đúng hạn, hàng Cộng, thụt lề phòng con, dòng "Chưa xác định phòng", chú thích cách tính.
5. **Dựng lại khối "Đề xuất – phê duyệt"** đủ ba tầng: thẻ (có dòng phụ) → thanh theo loại (`by_type`) → danh sách chờ lâu nhất (thêm loại và mốc `activated_at`).
6. **Dựng lại khối "Phiếu quy trình theo bước"**: thanh tỷ lệ từng bước, số quá hạn, huy hiệu và liên kết sang mẫu, chú thích thanh đỏ.
7. **Dựng lại khối "Lịch họp tuần này"**: dải 7 huy hiệu theo ngày, gom nhóm theo ngày, giờ kết thúc, người chủ trì.
8. Bổ sung các chi tiết còn lại của Văn bản đến (ký hiệu, phòng/người chủ trì) và Nghỉ phép (khoảng ngày, liên kết "N đơn chờ duyệt").
9. Thêm khối gập "Xem bảng số liệu" cho biểu đồ xu hướng, các dòng chú thích và dòng nhắc chân trang.
10. Thêm tuyến `/dashboard/boards` và `/dashboard/boards/{id}`; hoàn thiện thẻ bảng (tóm tắt chia sẻ, trạng thái rỗng khối "Được chia sẻ") và hộp thoại (lý do widget bị mờ, dòng nhắc chỉ-xem).
11. Làm khổ in A4 và rà bố cục biểu đồ khi có nhiều hơn 7 phòng (xoay nhãn hoặc cho cuộn ngang).
