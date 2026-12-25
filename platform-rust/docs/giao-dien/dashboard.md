# Giao diện `dashboard` — Bảng điều hành : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/dashboard.js (475 dòng) · Tệp mới: platform-rust/web/src/views/DashboardView.vue (181 dòng), views/dashboard/DashboardWidgets.vue (355), DashboardCharts.vue (221), DashboardBoardView.vue (222), DashboardBoardEditor.vue (147), DashboardBoardsView.vue (94), WidgetTasks.vue (96), boardUtils.js (33), DashboardTabs.vue (28), MaybeLink.vue (20), api/dashboard.js (12) — tổng 1 409 dòng · Ngày lập: 24/12/2026 · Chấm lại: 25/12/2026 (sau gói 07)

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 60 · `/ui` đã Có: 57 · Một phần: 3 · Thiếu: 0 → mức phủ ≈ 98% (Có = 1, Một phần = 0,5) — **chấm lại 25/12/2026 lúc 17h, sau khi gộp gói 07** (`a9f650d`). Lần chấm trước (16h04) ra 52% vì chạy **trước** lần gộp đó 11 phút.
- Gói 07 đã đóng 38 dòng bảng cùng lúc, trong đó có toàn bộ những chỗ hỏng nặng mà bản chấm cũ nêu: liên kết "bấm số để mở danh sách" (nay qua `MaybeLink.vue`, thiếu liên kết thì **không** bấm được), thanh "Chờ duyệt theo loại đề xuất" (`by_type`), thanh tỷ lệ từng bước của Phiếu quy trình, bảng "Công việc theo phòng" đủ 6 cột + hàng Cộng + thụt lề phòng con + chú thích cách tính, dải 7 huy hiệu và gom nhóm theo ngày của Lịch họp tuần, và hai tuyến `/dashboard/boards`, `/dashboard/boards/{id}`.
- **Còn đúng 3 chỗ dở, đều nhỏ và đều ở trang `/dashboard` chứ không ở bảng tùy chỉnh**: khổ in A4 (biểu đồ SVG và lưới 2 cột chưa co theo khổ giấy — lưới đã về 1 cột, còn thiếu bỏ bóng đổ và ép màu biểu đồ); hai ô ngày Từ / Đến chỉ hiện khi đã chọn kỳ "Tùy chọn" thay vì luôn hiện; hộp chọn Phòng thiếu thụt lề phòng con theo `parent_id` (trang bảng tùy chỉnh đã có thụt lề này).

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
| 10 | Trạng thái | Người chưa phụ trách phòng nào: thông báo riêng thay vì bảng trống | GET /api/dashboard → 403 | **Có** | Khối 403 riêng: hiện nguyên văn thông điệp máy chủ, ẩn nút "Thử lại", kèm liên kết "Mở Bảng tùy chỉnh" (`DashboardView.vue` → `forbidden`). |
| 11 | Trạng thái | Tài khoản khách chưa được mở phân hệ | GET /api/dashboard → 403 | **Có** | Dùng chung đường 403 với mục 10, hiện nguyên văn "Tài khoản khách không được dùng chức năng này". |
| 12 | Thẻ chỉ số | Dải 8 thẻ: Công việc đang thực hiện · Hoàn thành trong kỳ · Công việc quá hạn · Đề xuất chờ duyệt · Phiếu quy trình đang xử lý · Văn bản đến quá hạn · Cuộc họp tuần này · Vắng mặt hôm nay | GET /api/dashboard | **Có** | Gói 07 (`a9f650d`) đã làm đủ: thẻ Quy trình có "N quá hạn bước", thẻ Văn bản có "N đang xử lý", `on_time_rate` rỗng in "—", nhãn giữ nguyên văn bản cũ. |
| 13 | Thẻ chỉ số | Bấm vào thẻ để mở danh sách tương ứng; thẻ không có liên kết thì **không bấm được** | — (điều hướng theo `links.*`) | **Có** | Thay `normLink()` bằng `MaybeLink.vue` + `appLink()`: thiếu liên kết thì bọc bằng thẻ thường, không bấm được. |
| 14 | Thẻ chỉ số | Tô màu cảnh báo: quá hạn > 0 → đỏ, = 0 → xanh | — | **Có** | `StatTile.vue` gắn lớp `tone` lên `.stat-val` nên số được tô màu, không cần truyền `icon`. |
| 15 | Công việc theo phòng | Biểu đồ cột nhóm 3 chuỗi (đang thực hiện / hoàn thành trong kỳ / quá hạn), phân biệt bằng **kiểu tô** (đặc, viền, gạch chéo) chứ không chỉ bằng màu | GET /api/dashboard → `tasks.rows[]` | **Có** | Giữ nguyên ba kiểu tô — đây là yêu cầu tiếp cận (người khó phân biệt màu, bản in đen trắng). Chỉ vẽ phòng có ít nhất một số khác 0. |
| 16 | Công việc theo phòng | Bấm vào cột để mở danh sách việc của phòng đó | — (`rows[].links.open\|done\|overdue`) | **Có** | `DashboardCharts` đã `router.push` khi bấm cột. |
| 17 | Công việc theo phòng | Nhãn số trên đầu cột + chú giải + mẹo chỉ dẫn khi rê chuột | — | **Có** | Nhãn trục hoành dùng `code` của phòng, rê chuột hiện `name` đầy đủ. |
| 18 | Công việc theo phòng | Xoay nhãn trục hoành khi có nhiều hơn 7 phòng; co bề rộng biểu đồ theo cột lưới | — | **Có** | `DashboardCharts.vue`: `rotate` bật khi có hơn 7 phòng, xoay nhãn −35° và nới lề đáy lên 70. |
| 19 | Công việc theo phòng | Bảng số liệu 6 cột: Phòng · Đang thực hiện · Hoàn thành trong kỳ · **Đúng hạn** · **Tỷ lệ đúng hạn** · Quá hạn | GET /api/dashboard → `tasks.rows[]` | **Có** | Gói 07 (`a9f650d`) đã làm đủ: `WidgetTasks.vue` đủ 6 cột, có cả Đúng hạn và Tỷ lệ đúng hạn (rỗng in "—"). |
| 20 | Công việc theo phòng | **Hàng Cộng** ở cuối bảng (có cả tỷ lệ đúng hạn chung) | GET /api/dashboard → `tasks.totals` | **Có** | Hàng Cộng nằm trong `<tfoot>`, lấy thẳng `tasks.totals` của máy chủ. |
| 21 | Công việc theo phòng | Thụt lề phòng con (có tiền tố "— ") theo `parent_id` | — | **Có** | `isChild()` chỉ thụt lề khi phòng cha cũng có mặt trong danh sách. |
| 22 | Công việc theo phòng | Dòng "Chưa xác định phòng" khi xem toàn Ban và có việc không gắn phòng | GET /api/dashboard | **Có** | Dòng do máy chủ trả trong `rows[]`, giao diện vẽ theo `r.name`; `links` rỗng nên con số không bấm được. |
| 23 | Công việc theo phòng | Con số trong bảng là liên kết mở danh sách | — (`rows[].links`) | **Có** | Mọi con số trong bảng bọc `MaybeLink` theo `r.links.*`; hàng Cộng dùng `tasks.links.*`. |
| 24 | Công việc theo phòng | Đoạn chú thích cách tính (quá hạn tính tại thời điểm xem; hoàn thành/đúng hạn tính theo ngày hoàn thành trong kỳ; chỉ tính việc chính, theo phòng người chủ trì) | — | **Có** | Đoạn `wt-note` ghi đủ ba ý: quá hạn tính tại thời điểm xem, hoàn thành/đúng hạn theo ngày hoàn thành trong kỳ, chỉ tính việc chính. |
| 25 | Xu hướng 12 tuần | Biểu đồ đường 2 chuỗi: Hoàn thành / Đúng hạn (nét đứt), có dấu điểm khác nhau | GET /api/dashboard → `tasks.trend[]` | **Có** | 12 tuần tính ngược từ tuần chứa ngày "Đến"; mỗi phần tử `{from, to, done, on_time, link}`. |
| 26 | Xu hướng 12 tuần | Bấm vào điểm mở danh sách việc hoàn thành trong tuần | — (`trend[].link`) | **Có** | |
| 27 | Xu hướng 12 tuần | Tổng số việc hoàn thành ghi ở tiêu đề khối | — | **Có** | `trendTotal` cộng `trend[].done`, hiện ở đầu khối. |
| 28 | Xu hướng 12 tuần | Khối gập **"Xem bảng số liệu"**: bảng Tuần · Hoàn thành · Đúng hạn | — | **Có** | Khối `<details>` "Xem bảng số liệu" đủ ba cột, cột Hoàn thành là liên kết. |
| 29 | Xu hướng 12 tuần | Chú thích: tuần từ thứ Hai đến Chủ nhật, tuần cuối là tuần chứa ngày kết thúc kỳ | — | **Có** | Đã có chú thích tuần thứ Hai–Chủ nhật. |
| 30 | Đề xuất – phê duyệt | 4 thẻ: Chờ duyệt · Quá hạn xử lý (SLA) · Trả lại bổ sung · Đã duyệt (gửi trong kỳ) | GET /api/dashboard → `requests.totals` | **Có** | Bốn thẻ bọc `MaybeLink`; thẻ "Đã duyệt" có `hint` "N gửi, M từ chối". |
| 31 | Đề xuất – phê duyệt | Khối **"Chờ duyệt theo loại đề xuất"**: thanh tỷ lệ ngang theo từng loại + số phiếu, bấm mở danh sách lọc sẵn loại đó | GET /api/dashboard → `requests.by_type[]` | **Có** | Khối "Chờ duyệt theo loại đề xuất" dùng `by_type`, bề rộng thanh = `n / maxType`, cả dòng là liên kết. |
| 32 | Đề xuất – phê duyệt | Khối **"Chờ duyệt lâu nhất"** (6 phiếu): mã + tiêu đề, người gửi, loại, tên bước, "từ <giờ ngày>", huy hiệu Quá hạn / Khẩn | GET /api/dashboard → `requests.oldest[]` | **Có** | Dòng phụ ghép `requester_name`, `type_name`, `bước: …`, `từ <giờ ngày>` theo `activated_at`. |
| 33 | Phiếu quy trình | 4 thẻ: Đang xử lý · Quá hạn bước · Hoàn thành trong kỳ · Thất bại trong kỳ | GET /api/dashboard → `workflow.totals` | **Có** | Ba thẻ có liên kết bọc `MaybeLink`; thẻ "Thất bại" cố ý không có liên kết, giữ như bản cũ. |
| 34 | Phiếu quy trình | Theo từng **mẫu quy trình**: tên mẫu (bấm mở mẫu), số phiếu đang xử lý, huy hiệu "N quá hạn" | GET /api/dashboard → `workflow.templates[]` | **Có** | Tên mẫu bọc `MaybeLink` theo `t.link`, kèm huy hiệu "N quá hạn". |
| 35 | Phiếu quy trình | Theo từng **bước**: thanh tỷ lệ (đỏ khi có phiếu quá hạn) + số phiếu + "(N trễ)" | GET /api/dashboard → `templates[].steps[]` | **Có** | Mỗi bước một thanh tỷ lệ (`maxStep`), tô đỏ khi `s.overdue`, ghi "(N trễ)". |
| 36 | Phiếu quy trình | Chú thích "thanh màu đỏ: bước có phiếu quá hạn" | — | **Có** | Đã có chú thích thanh màu đỏ. |
| 37 | Văn bản đến | 3 thẻ: Quá hạn xử lý · Đến hạn trong 3 ngày · Đang xử lý (kèm "N văn bản đến trong kỳ") | GET /api/dashboard → `docs.totals` | **Có** | Thẻ Quá hạn và Đang xử lý bọc `MaybeLink`; thẻ Đang xử lý có `hint` "N văn bản đến trong kỳ". |
| 38 | Văn bản đến | Danh sách quá hạn (8 văn bản): số/năm + trích yếu, ký hiệu, nơi ban hành, **phòng chủ trì, người chủ trì**, huy hiệu "Quá N ngày" | GET /api/dashboard → `docs.overdue_list[]` | **Có** | Dòng phụ ghép `symbol`, `issuer`, `main_dept_name`, `main_user_name`. |
| 39 | Lịch họp tuần | Tiêu đề khối kèm khoảng tuần (`from`–`to`) + liên kết "Lịch tuần" | GET /api/dashboard → `meetings` | **Có** | Tiêu đề kèm `from`–`to` và liên kết "Lịch tuần". |
| 40 | Lịch họp tuần | Dải 7 huy hiệu "T2 15/12: 3 cuộc họp", tô đậm hôm nay | GET /api/dashboard → `meetings.days[]` | **Có** | Dải `dw-days` đủ 7 ngày theo `meetings.days`, tô đậm ngày hôm nay. |
| 41 | Lịch họp tuần | Danh sách gom **theo ngày** (có tên thứ, ghi "(hôm nay)"), mỗi cuộc họp: giờ bắt đầu–kết thúc, tiêu đề, địa điểm, người chủ trì; ngày đã qua hiện màu xám | GET /api/dashboard → `meetings.items[]` | **Có** | Gom nhóm theo ngày (`meetingDays`), tiêu đề ghi thứ + "(hôm nay)", mỗi cuộc họp có giờ bắt đầu–kết thúc, địa điểm, người chủ trì; ngày đã qua gắn lớp `past`. |
| 42 | Nghỉ phép hôm nay | Tiêu đề kèm ngày + liên kết "Lịch nghỉ" | GET /api/dashboard → `timeoff` | **Có** | Tiêu đề kèm ngày và liên kết "Lịch nghỉ". |
| 43 | Nghỉ phép hôm nay | Số lớn "N / M người vắng mặt" | GET /api/dashboard → `timeoff.total`, `headcount` | **Có** | `total` đếm **số người** (một người nhiều đơn chỉ tính một); `headcount` là người đang làm việc, có phòng, bỏ tài khoản `admin`. |
| 44 | Nghỉ phép hôm nay | Liên kết "N đơn chờ duyệt" | GET /api/dashboard → `timeoff.pending` | **Có** | Liên kết "N đơn chờ duyệt" theo `timeoff.pending`. |
| 45 | Nghỉ phép hôm nay | Danh sách người vắng: họ tên, phòng, loại nghỉ, **khoảng ngày nghỉ**, huy hiệu buổi (Cả ngày / Buổi sáng / Buổi chiều) | GET /api/dashboard → `timeoff.items[]` | **Có** | Dòng phụ có `dateSpan(x)` cho khoảng ngày nghỉ. |
| 46 | Khối thiếu dữ liệu | Phân hệ chưa cài / chưa có bảng → thẻ ghi "Phân hệ chưa được cài đặt hoặc chưa có dữ liệu"; đọc lỗi → thẻ ghi thông điệp lỗi của khối đó | GET /api/dashboard → `<section>` = `null` hoặc `{error}` | **Có** | Khối `null` hiện `NO_MODULE`; trong dải thẻ chỉ số, `add()` đẩy thẻ "—" kèm lý do vào `hint`. |
| 47 | Chân trang | Dòng nhắc: số liệu chỉ đọc, tổng hợp trực tiếp; phạm vi xem của bạn; "bấm vào con số để mở danh sách" | — | **Có** | Đoạn `db-note` đủ ba ý, câu giữa đổi theo `scopeAll`. |
| 48 | Bảng tùy chỉnh — danh sách | Hai khối **Bảng của tôi** / **Được chia sẻ với tôi**, thẻ hiển thị tên, mô tả, số widget | GET /api/dashboard/boards | **Có** | `shareText()` cho tóm tắt chia sẻ; khối "Được chia sẻ với tôi" luôn hiện kèm trạng thái rỗng riêng. |
| 49 | Bảng tùy chỉnh — danh sách | Trạng thái rỗng kèm hướng dẫn tạo bảng | — | **Có** | |
| 50 | Bảng tùy chỉnh — xem | Mở một bảng: tên bảng làm tiêu đề, đường dẫn phân cấp, dòng phụ (bảng của bạn / của <người>, kỳ số liệu, cập nhật), lưới widget nửa – cả bề rộng | GET /api/dashboard/boards/{id} · GET /api/dashboard/boards/{id}/data | **Có** | Tuyến `/dashboard/boards/{id}` trong `router/index.js`; `DashboardBoardView.vue` có đường dẫn phân cấp, tên bảng làm tiêu đề trang, dòng phụ sở hữu/kỳ/cập nhật, mô tả bảng, lưới nửa – cả bề rộng. |
| 51 | Bảng tùy chỉnh — xem | Widget **"Việc cần tôi xử lý"**: danh sách việc đang chờ chính người xem, chỉ hiện mục có số > 0 | GET /api/dashboard/boards/{id}/data → `my_work[]` | **Có** (`DashboardWidgets.vue` hiện danh sách; lỗi lấy dữ liệu hiện `my_work_error`) | Dữ liệu do Rust hỏi lại `GET /api/home/summary` của **Node** bằng cookie phiên người xem. Node tắt/lỗi → `my_work: []` kèm `my_work_error`. Mỗi thẻ `{label, value, link, tone, icon, module}`. |
| 52 | Bảng tùy chỉnh — xem | Số liệu tính theo quyền **người xem**, không phải người tạo bảng; widget nào thiếu quyền thì ghi rõ | GET /api/dashboard/boards/{id}/data → `dashboard_error` | **Có** | `dashboard_error` = "Bạn chưa có quyền xem số liệu bảng điều hành". `/ui` có hiển thị trong thẻ. Nên giữ cả câu nhắc cuối trang. |
| 53 | Bảng tùy chỉnh — xem | Bộ lọc Kỳ (không có "Tùy chọn") + Phòng, mặc định theo `preset` của bảng | GET /api/dashboard/boards/{id}/data?from=&to=&department_id= | **Có** | `BOARD_PRESETS` không có "Tùy chọn"; `preset` suy từ `filter.preset` hoặc `board.preset` nên lần tải đầu đã dùng đúng kỳ của bảng. |
| 54 | Bảng tùy chỉnh — tạo/sửa | Hộp thoại: Tên bảng (bắt buộc), Kỳ mặc định, Mô tả | POST /api/dashboard/boards · PUT /api/dashboard/boards/{id} | **Có** | Gửi kèm tiêu đề `X-Requested-With: qtdh`, thiếu → 403. |
| 55 | Bảng tùy chỉnh — tạo/sửa | Danh sách widget trên bảng: đổi độ rộng (nửa / cả bề rộng), chuyển lên – xuống, bỏ khỏi bảng | POST/PUT …/boards | **Có** | Tối đa 24 widget (máy chủ cũng chặn). Widget `tasks_by_dept` và `kpi_tiles` mặc định "cả bề rộng". |
| 56 | Bảng tùy chỉnh — tạo/sửa | **Thư viện widget**: bấm để thêm, mỗi mục có tên + mô tả; mục đòi quyền mà người dùng chưa có thì mờ đi kèm giải thích | GET /api/dashboard/widgets | **Có** | Mục mờ kèm câu "Bạn chưa có quyền xem; người được chia sẻ có quyền vẫn xem được." |
| 57 | Bảng tùy chỉnh — tạo/sửa | **Chia sẻ** cho người và cho phòng ban | POST/PUT …/boards `{share_users[], share_depts[]}` | **Có** | Máy chủ bỏ im lặng người/phòng không hợp lệ (đã xóa, hoặc tài khoản không phải `staff`) — sau khi lưu nên đọc lại để hiện đúng danh sách thật. Chỉ gửi khóa `share_users`/`share_depts` khi muốn thay đổi; không gửi thì giữ nguyên. |
| 58 | Bảng tùy chỉnh — tạo/sửa | Dòng nhắc: người được chia sẻ **chỉ xem**, mỗi người thấy số liệu theo quyền của chính họ | — | **Có** | Dòng nhắc đã có trong hộp thoại `DashboardBoardEditor.vue`. |
| 59 | Bảng tùy chỉnh — xóa | Xóa bảng, hỏi xác nhận có nêu hậu quả với người được chia sẻ | DELETE /api/dashboard/boards/{id} | **Có** | Chỉ chủ sở hữu: người khác → 403 "Chỉ người tạo bảng được xóa" (sửa cũng vậy). Xóa mềm (`deleted_at`). |
| 60 | Bảng tùy chỉnh — xem | Widget có khóa lạ (đã bỏ hỗ trợ) thì báo "Widget không còn hỗ trợ: <khóa>" | — | **Có** | `KNOWN` không chứa khóa lạ thì vẽ khối "Widget không còn hỗ trợ: <khóa>". |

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

Base.vn **không có ứng dụng Bảng điều hành riêng** (mỗi ứng dụng tự có trang thống kê của nó), nên tài liệu `docs/song-song/doi-chieu-base-D-nentang.md` lấy chuẩn là bản Node và đánh giá Rust đã **ngang Node (≈95%)**. Các mục dưới đây vì thế lấy từ đặc tả kiểu Lark (`docs/lark/kpi-dashboard.md`) và từ khoảng trống thấy được trong mã.

| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Widget chỉ số **KPI xếp loại** (A/B/C/D theo phòng, xu hướng 4 quý) ngay trên bảng điều hành | Lark (đặc tả kpi-dashboard) | Cao | Phân hệ `kpi` đã có đủ số liệu và tuyến `/api/kpi/compare`, `/api/kpi/matrix`; chỉ thiếu widget nối hai bên. Lãnh đạo hiện phải mở riêng phân hệ KPI. |
| Widget **tiến độ dự án / giải ngân vốn** (từ `ipm`, `gpmb`, Bảng dữ liệu) | Lark (đặc tả kpi-dashboard) | Cao | Đây là nghiệp vụ chính của một Ban QLDA mà bảng điều hành chưa phản ánh. Cần mở rộng cả máy chủ: thêm khóa widget + truy vấn khối mới trong `dashboard.rs`. |
| **Xuất bảng điều hành** ra Excel/PDF để đính kèm báo cáo giao ban | Chuẩn Base (các app đều xuất được) | Vừa | Hiện chỉ in được từ trình duyệt; `GET /api/dashboard` không nhận `format`. |
| **Gửi định kỳ** bản tóm tắt bảng điều hành qua thông báo/thư (vd sáng thứ Hai) | Base (báo cáo định kỳ) · Lark | Vừa | Chưa có lịch chạy nào cho phân hệ này. |
| Widget **tự đặt câu hỏi dữ liệu** (chọn nguồn, nhóm theo, kiểu biểu đồ) thay vì 9 widget cố định | Lark (BI widget) · Base Xspace (XDashboard) | Vừa | Hiện `WIDGETS` là hằng số trong `dashboard.rs`; muốn mở rộng phải sửa mã. |
| **Ghim bảng tùy chỉnh làm trang chủ** của người dùng | Lark | Thấp | Thuần giao diện, cần một chỗ lưu lựa chọn (cài đặt cá nhân). |
| **So sánh với kỳ trước** ngay trên thẻ chỉ số ("+12 so với tháng trước") | Lark (Period Comparison Strip) | Thấp | Máy chủ chưa trả số kỳ trước; cần thêm một lượt truy vấn. |
| Nhúng nguồn ngoài (Power BI, bảng tính) vào bảng | Base Xspace | Thấp | Không phù hợp bối cảnh nội bộ, cũng kéo theo rủi ro lộ dữ liệu ra ngoài. |

## 5. Thứ tự làm đề nghị

Chỉ còn ba việc, đều thuần giao diện, không chạm máy chủ:

1. **Khổ in A4** cho `/dashboard`: thêm `@media print` bỏ bóng đổ, ép màu biểu đồ SVG và co bề rộng biểu đồ theo khổ giấy (lưới đã về 1 cột sẵn).
2. **Hai ô ngày Từ / Đến luôn hiện** trên `/dashboard`, điền sẵn khoảng của kỳ đang chọn; sửa ngày thì tự chuyển kỳ sang "Tùy chọn".
3. **Thụt lề phòng con** trong hộp chọn Phòng của `/dashboard` theo `parent_id` — chép cách làm `deptOptions` đã có trong `DashboardBoardView.vue`.
