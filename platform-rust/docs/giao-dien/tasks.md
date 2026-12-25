# Giao diện `tasks` — Công việc – Dự án : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/tasks.js (2042 dòng) · Tệp mới: platform-rust/web/src/views/TasksView.vue (522 dòng, không có thư mục con `tasks/`) · Ngày lập: 24/12/2026

## 1. Tóm tắt
- Số chức năng (dòng bảng mục 2): 98 · `/ui` đã Có: 4 · Một phần: 12 · Thiếu: 82  → mức phủ ≈ 10% (tính Có = 1, Một phần = 0,5)
- `/ui` hiện chỉ là MỘT trang: bảng công việc 4 cột + ngăn kéo chi tiết rút gọn + hộp thoại giao việc 6 trường. Giao diện cũ có 8 trang (`/tasks`, `/tasks/:id`, `/tasks/projects`, `/tasks/projects/:id` với 7 thẻ, `/tasks/recurring`, `/tasks/report` 3 thẻ, `/tasks/import`, `/tasks/team`).
- Thiếu hoàn toàn 3 chế độ xem **Kanban (kéo thả), Gantt (có đường phụ thuộc + mốc), Lịch tháng**; chỉ có danh sách phẳng, không nhóm, không chọn cột, không thao tác hàng loạt, không xuất Excel.
- Thiếu toàn bộ **trang dự án** (Tổng quan, Thảo luận, Tài liệu, Hoạt động, Báo cáo tiến độ SPI, Cấu hình, mốc, nhóm việc, trường tùy chỉnh, mẫu dự án). Thẻ "Dự án" của `/ui` chỉ là bảng 3 cột không bấm vào được, và so `status === 'done'` trong khi máy chủ trả `active`/`closed`.
- Chi tiết công việc thiếu: bình luận, tệp đính kèm, lịch sử, việc con, phụ thuộc, gia hạn, cập nhật tiến độ %, nhãn/cờ, thông tin bổ sung, người phối hợp/theo dõi, thêm/xóa bước.
- Thiếu các trang: việc lặp lại, nhập từ Excel, nhân viên của tôi, thống kê kết quả (căn cứ chấm KPI), báo cáo thời lượng định mức, ma trận ưu tiên.
- Sai lệch cần sửa khi dựng lại: (a) `counts.team` không tồn tại trong `GET /api/tasks/counts` (máy chủ chỉ trả `mine/assigned/collab/follow/dept`) nên ô "Việc nhóm / phòng" của `/ui` đang lấy số việc chờ duyệt trong trang thay thế — sai nghĩa; (b) thẻ "Dự án" so `status === 'done'` trong khi dự án chỉ có `active`/`closed`; (c) form sửa không cho đổi người chủ trì, ngày bắt đầu, dự án; (d) tìm kiếm và lọc trạng thái chạy tại trình duyệt trên tối đa 500 dòng máy chủ trả về (mặc định `limit=500`), không gửi `q`/`status` lên máy chủ; (e) nút Hủy việc không bắt buộc lý do mà tự điền chữ "Hủy công việc" (máy chủ nhận cả `note` lẫn `reason`, nhưng nghiệp vụ cần lý do thật).

## 2. Bảng chức năng (theo giao diện cũ)

Quy ước: mọi đường dẫn dưới đây đều có tuyến Rust gốc (tasks/core.rs, ext.rs, project.rs, recurring.rs) trừ khi ghi "Node (proxy)". Trạng thái việc: `todo` Chưa thực hiện · `doing` Đang thực hiện · `review` Chờ duyệt kết quả · `done` Hoàn thành · `cancelled` Đã hủy. Ưu tiên: `low/normal/high/urgent`. Cờ quyền chi tiết việc `perm.*`: `manage`, `work`, `collaborate`, `approve`, `deps`, `edit_done_at`, `fields` (đều đã tính cả khóa `locked`).

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Danh sách `/tasks` | Thẻ phạm vi: Tôi chủ trì / Tôi giao / Tôi phối hợp / Tôi theo dõi / Nhân viên của tôi / Phòng tôi quản lý / Toàn cơ quan, kèm số đếm | GET /api/tasks/counts · GET /api/tasks?scope= | **Một phần** (chỉ Của tôi, Tôi giao, Chờ duyệt, Tất cả) | `scope` = `mine/assigned/collab/follow/team/dept`; bỏ `scope` = mọi việc người gọi được phép xem (máy chủ tự giới hạn). Thẻ `team` chỉ hiện khi người dùng có cấp dưới trực tiếp; `dept` khi quản lý phòng; `all` khi có quyền `tasks.view_all`. counts trả `mine, assigned, collab, follow, dept`. |
| 2 | Danh sách | Tìm theo tên, mã (vd CV-000123), nhãn | GET /api/tasks?q= | **Một phần** (lọc tại trình duyệt trên dữ liệu đã tải) | Phải gửi `q` lên máy chủ; tiền tố mã lấy từ GET /api/tasks/config (`code_prefix`). |
| 3 | Danh sách | Lọc trạng thái (mặc định "Đang mở") | GET /api/tasks?status=open\|''\|todo\|doing\|review\|done\|cancelled | **Một phần** (lọc tại trình duyệt, không có "Đang mở") | Mặc định `status=open`; ở chế độ Lịch mặc định rỗng. |
| 4 | Danh sách | Lọc mức ưu tiên | GET /api/tasks?priority= | **Thiếu** | |
| 5 | Danh sách | Lọc cờ: Khẩn cấp / Quan trọng / cả hai | GET /api/tasks?flag=urgent\|important\|both | **Thiếu** | |
| 6 | Danh sách | Lọc theo nhãn | GET /api/tasks/labels · GET /api/tasks?label_id= | **Thiếu** | |
| 7 | Danh sách | Lọc theo phòng (khi phạm vi phòng / toàn cơ quan) | GET /api/tasks?department_id= | **Thiếu** | Danh sách phòng lấy từ kho dùng chung (Node: /api/directory/*). |
| 8 | Danh sách | Ô "Chỉ việc quá hạn" | GET /api/tasks?overdue=1 | **Thiếu** | Mỗi dòng có cờ `overdue` do máy chủ tính. |
| 9 | Danh sách | Lọc theo khoảng hạn / khoảng hoàn thành (đi từ Bảng điều hành, lịch) + nhãn "Đang lọc…" và nút bỏ lọc | GET /api/tasks?due_from&due_to&done_from&done_to | **Thiếu** | Bảng điều hành liên kết tới đây bằng các tham số này → bắt buộc hỗ trợ query trên URL. |
| 10 | Danh sách | Lọc theo người chủ trì (đi từ trang thống kê) | GET /api/tasks?assignee_id= | **Thiếu** | |
| 11 | Danh sách – bảng | Bảng nhiều cột: Mã, Công việc (kèm dự án, x/y việc con, x/y bước, số bình luận, nhãn, cờ), Dự án, Nhóm việc, Chủ trì/Phối hợp, Người giao, Bắt đầu, Hạn (tô đỏ khi quá hạn, cam khi ≤1 ngày), Ưu tiên, Cờ, Nhãn, Định mức giờ, Tiến độ (thanh %), Trạng thái (+ nhãn Quá hạn) | GET /api/tasks | **Một phần** (4 cột: tiêu đề+mã+người, dự án, hạn, trạng thái) | Trường: `code, title, project_name, section_name, assignee_id/_name, collaborator_ids, assigner_id, start_date, due_date, priority, is_urgent, is_important, label_ids, estimated_hours, progress, status, overdue, sub_count/sub_done, check_count/check_done, comment_count`. |
| 12 | Danh sách – bảng | Chọn cột hiển thị (ghi nhớ trên máy, lưu cùng chế độ xem) | — (cục bộ) | **Thiếu** | Mặc định: Công việc, Chủ trì, Người giao, Hạn, Ưu tiên, Tiến độ, Trạng thái. |
| 13 | Danh sách – bảng | Nhóm theo: trạng thái / người chủ trì / dự án / nhóm việc / ưu tiên / tháng của hạn / nhãn (dòng tiêu đề nhóm kèm số lượng) | — (cục bộ) | **Thiếu** | |
| 14 | Danh sách | Bấm dòng mở chi tiết công việc | GET /api/tasks/{id} | **Có** (mở ngăn kéo) | Bản cũ là trang riêng có URL `/tasks/:id` — cần URL chia sẻ được (thông báo, liên kết từ phân hệ khác trỏ tới). |
| 15 | Chế độ xem | Chuyển Danh sách / Kanban / Gantt / Lịch tháng (ghi nhớ lựa chọn) | — | **Thiếu** | |
| 16 | Kanban | Cột theo trạng thái (không có cột Đã hủy); thẻ: tên, mã, ảnh người chủ trì, hạn, ưu tiên, cờ khẩn, số bình luận, thanh tiến độ | GET /api/tasks | **Thiếu** | Trong trang dự án, cột là NHÓM VIỆC (sections) + cột "Chưa phân nhóm". |
| 17 | Kanban | Kéo thả đổi cột (đổi trạng thái hoặc nhóm việc) | POST /api/tasks/{id}/move `{status}` hoặc `{section_id}` | **Thiếu** | Chặn kéo sang `review`/`done` (báo: phải dùng Báo cáo kết quả / Duyệt). Phản hồi có `warnings[]`, `shifted[]` → hiện cảnh báo. |
| 18 | Gantt | Biểu đồ thanh theo ngày bắt đầu → hạn, phần tô đậm là % tiến độ, màu theo trạng thái/quá hạn, viền đứt khi không có hạn, vạch "Hôm nay", tô cuối tuần, chú giải | GET /api/tasks | **Thiếu** | Cột trái dính (tên việc, mã, người); trục thời gian 2 tầng. Bấm thanh mở việc. |
| 19 | Gantt | Phóng to: Tuần / Tháng / Quý; nhóm theo Dự án / Người chủ trì; nút "Hôm nay" cuộn tới ngày hiện tại | — | **Thiếu** | |
| 20 | Gantt | Vẽ đường nối phụ thuộc (FS/SS/FF/SF), tô đỏ khi ngày việc sau vi phạm ràng buộc | GET /api/tasks/deps?project_id= hoặc ?ids= | **Thiếu** | Trường: `predecessor_id, successor_id, type, lag_days, predecessor_code, successor_code`. |
| 21 | Gantt | Hiện mốc dự án dạng hình thoi (màu theo đạt/chưa đạt/quá ngày); bấm để sửa (người quản lý) hoặc xem | GET /api/tasks/milestones | **Thiếu** | Mỗi mốc có `can_manage`, `overdue`, `project_id`, `project_name`. |
| 22 | Gantt | Xuất Gantt ra Excel | GET /api/tasks/export/gantt?(bộ lọc) | **Thiếu** | Tải tệp nhị phân; tên tệp trong `Content-Disposition`. |
| 23 | Lịch tháng | Lưới tháng theo hạn hoàn thành (tối đa 4 việc/ô, "Xem thêm n việc" dẫn về danh sách lọc ngày đó); chuyển tháng trước/sau/tháng này | GET /api/tasks?due_from&due_to | **Thiếu** | Việc không có hạn không hiện. |
| 24 | Chế độ xem đã lưu | Lưu bộ lọc + cột + kiểu xem thành "chế độ xem của tôi"; áp dụng; cập nhật theo bộ lọc hiện tại; bỏ chế độ xem | GET/POST /api/tasks/views · PUT /api/tasks/views/{vid} | **Thiếu** | `scope` = `list` hoặc `project` (+`project_id`); `config.query` chứa các khóa lọc. |
| 25 | Chế độ xem đã lưu | Quản lý: đổi tên, nhân bản, xóa | PUT/DELETE /api/tasks/views/{vid} · POST /api/tasks/views/{vid}/duplicate | **Thiếu** | |
| 26 | Xuất | Xuất danh sách đang lọc ra Excel hoặc CSV | GET /api/tasks?(bộ lọc)&format=xlsx\|csv | **Thiếu** | Cùng tuyến danh sách, thêm `format`. |
| 27 | Hàng loạt | Chọn nhiều dòng (ô đầu dòng, chọn tất cả) → thanh thao tác | — | **Thiếu** | |
| 28 | Hàng loạt | Đổi trạng thái (bắt đầu / về chưa thực hiện / hoàn thành kèm đánh giá chất lượng / hủy kèm lý do / mở lại) | POST /api/tasks/bulk `{ids, action:'status', status, quality, note}` | **Thiếu** | Máy chủ kiểm quyền từng việc; trả `{ok, failed:[{code,title,error}]}` → hiện bảng kết quả khi có lỗi. |
| 29 | Hàng loạt | Đổi hạn: đặt hạn mới hoặc dời ± số ngày | POST /api/tasks/bulk `{action:'due', due_mode:'set'\|'shift', due_date, shift_days}` | **Thiếu** | |
| 30 | Hàng loạt | Đổi người chủ trì; thêm người theo dõi | POST /api/tasks/bulk `{action:'assignee', assignee_id}` / `{action:'followers', user_ids}` | **Thiếu** | |
| 31 | Hàng loạt | Chuyển dự án / nhóm việc | POST /api/tasks/bulk `{action:'move', project_id, section_id}` | **Thiếu** | Danh sách nhóm việc lấy từ GET /api/tasks/projects/{id} (`sections`). |
| 32 | Hàng loạt | Nhãn (thêm / bỏ / thay toàn bộ); cờ khẩn cấp, quan trọng | POST /api/tasks/bulk `{action:'labels', label_mode, labels}` / `{action:'flags', is_urgent, is_important}` | **Thiếu** | |
| 33 | Hàng loạt | Xóa nhiều việc (kèm việc con) | POST /api/tasks/bulk `{action:'delete'}` | **Thiếu** | Chỉ xóa được việc mình giao / quản lý dự án. |
| 34 | Giao việc | Hộp thoại Giao việc: tên, người chủ trì (1 người), ưu tiên, ngày bắt đầu, hạn (ngày giờ; trống giờ = 17:00), mô tả, dự án | POST /api/tasks | **Một phần** (có tên, chủ trì, ưu tiên, dự án, hạn chỉ-ngày, mô tả) | Nút chỉ hiện khi có quyền `tasks.create`. Có thể mở sẵn qua `?new=1`. |
| 35 | Giao việc | Người phối hợp, người theo dõi (chọn nhiều) | POST /api/tasks `{collaborators[], followers[]}` | **Thiếu** | |
| 36 | Giao việc | Sản phẩm đầu ra, thời lượng định mức (giờ), cờ khẩn cấp/quan trọng, nhãn | POST /api/tasks `{expected_output, estimated_hours, is_urgent, is_important, labels[]}` | **Thiếu** | |
| 37 | Giao việc | "Người giao duyệt kết quả trước khi hoàn thành", các bước thực hiện (mỗi dòng một bước), tệp đính kèm ngay khi tạo | POST /api/tasks `{require_approval, checklist[], file_ids[]}` · tải tệp: POST /api/files (Node proxy) | **Thiếu** | Mặc định `require_approval = 1`. |
| 38 | Giao việc | Trường tùy chỉnh của dự án hiện ra khi chọn dự án (13 kiểu, có điều kiện hiển thị, bắt buộc) | GET /api/tasks/projects/{id}/fields · POST /api/tasks `{fields:{<fieldId>: giá trị}}` | **Thiếu** | Kiểu: text, textarea, int, decimal, money, date, datetime, select, multiselect, checkbox, user, file, heading. Điều kiện: `cond_field_id` + `cond_values`. |
| 39 | Sửa việc | Sửa mọi trường của việc (kể cả chuyển dự án, đổi người chủ trì, người phối hợp/theo dõi) | PUT /api/tasks/{id} | **Một phần** (chỉ tên, ưu tiên, hạn, mô tả) | Hiện khi `perm.manage`. Phản hồi có `warnings`, `shifted`. |
| 40 | Chi tiết | Đầu trang: đường dẫn (Công việc › Dự án › Việc cha), mã, người giao, thời điểm; huy hiệu trạng thái, ưu tiên, cờ, chất lượng Đạt/Không đạt, Đúng hạn/Trễ hạn, nhãn | GET /api/tasks/{id} | **Một phần** (tên, mã, trạng thái) | Trường: `parent{id,title}, project_id/_name, quality, on_time, label_ids, is_urgent, is_important`. |
| 41 | Chi tiết | Thanh tiến độ %, sản phẩm đầu ra, mô tả, báo cáo kết quả đã nộp + nhận xét người duyệt | GET /api/tasks/{id} | **Một phần** (chỉ mô tả) | `progress, expected_output, description, result, submitted_at, quality_note`. |
| 42 | Chi tiết | Cột thông tin: người giao, chủ trì, phối hợp, theo dõi, phòng chủ trì, ngày bắt đầu, hạn (+ hạn ban đầu nếu đã gia hạn), định mức, hoàn thành thực tế, duyệt hoàn thành, nguồn tạo việc (liên kết về văn bản/cuộc họp/quy trình/đề xuất/mục tiêu…) | GET /api/tasks/{id} | **Một phần** (người thực hiện, người giao, hạn) | `collaborators[], followers[], department_name, original_due_date, estimated_hours, actual_done_at, completed_at, source_type, source_id`. |
| 43 | Chi tiết | Băng cảnh báo: việc đã khóa kết quả; cảnh báo ngày (phụ thuộc sai thứ tự) | GET /api/tasks/{id} (`locked`, `date_warnings[]`) | **Thiếu** | |
| 44 | Chi tiết – thao tác | Bắt đầu thực hiện | POST /api/tasks/{id}/start | **Có** | Hiện khi `status=todo` và `perm.collaborate`. |
| 45 | Chi tiết – thao tác | Cập nhật tiến độ % kèm nội dung đã làm | POST /api/tasks/{id}/progress `{progress, note}` | **Thiếu** | Hiện khi việc đang mở và `perm.collaborate`. |
| 46 | Chi tiết – thao tác | Báo cáo kết quả (nội dung bắt buộc + tệp sản phẩm); hỏi lại khi còn việc con chưa xong rồi gửi `force` | POST /api/tasks/{id}/submit `{result, file_ids[], force}` | **Một phần** (không đính tệp, không xử lý `force`) | Hiện khi việc mở và (là người chủ trì hoặc `perm.manage`). Kết quả `status` = `review` hoặc `done` (nếu không cần duyệt). |
| 47 | Chi tiết – thao tác | Duyệt hoàn thành kèm đánh giá chất lượng Đạt/Không đạt + nhận xét | POST /api/tasks/{id}/approve `{quality, note}` | **Có** | Hiện khi `status=review` và `perm.approve`. Chất lượng là căn cứ chấm KPI. |
| 48 | Chi tiết – thao tác | Trả lại kết quả kèm lý do (cả khi đang chờ duyệt lẫn đã hoàn thành) | POST /api/tasks/{id}/return `{note}` | **Một phần** (chỉ khi chờ duyệt) | Với việc `done`: mục "Trả lại (yêu cầu làm lại)" khi `perm.manage`. |
| 49 | Chi tiết – thao tác | Hủy công việc kèm lý do bắt buộc | POST /api/tasks/{id}/cancel `{reason}` | **Một phần** (không bắt buộc nhập lý do, tự điền chữ mặc định) | Hiện khi `perm.manage` và việc đang mở. Máy chủ bắt buộc `reason` (chấp nhận cả khóa cũ `note`). |
| 50 | Chi tiết – thao tác | Mở lại việc đã hoàn thành / đã hủy | POST /api/tasks/{id}/reopen | **Thiếu** | `perm.manage` và `status ∈ {done, cancelled}`. |
| 51 | Chi tiết – thao tác | Xóa công việc (kèm việc con) | DELETE /api/tasks/{id} | **Có** | `perm.manage`. |
| 52 | Chi tiết – thao tác | Nhân bản công việc (tên mới, người chủ trì, ngày bắt đầu mới; tùy chọn chép bước, người phối hợp/theo dõi, việc con) | POST /api/tasks/{id}/clone | **Thiếu** | Cần quyền `tasks.create`. Trả `{id, subtasks}` → chuyển tới việc mới. |
| 53 | Chi tiết – thao tác | Sao chép liên kết công việc | — | **Thiếu** | |
| 54 | Gia hạn | Người chủ trì gửi đề nghị gia hạn (hạn mới + lý do) | POST /api/tasks/{id}/extensions `{new_due, reason}` | **Thiếu** | Chỉ khi là người chủ trì, việc mở, chưa có đề nghị `pending`. |
| 55 | Gia hạn | Người giao đồng ý / không đồng ý gia hạn kèm ý kiến (băng vàng đầu trang) | POST /api/tasks/extensions/{eid}/decide `{approve, note}` | **Thiếu** | Hiện khi có `extensions[].status='pending'` và `perm.manage`. |
| 56 | Gia hạn | Danh sách lịch sử gia hạn (trạng thái, hạn cũ → mới, người đề nghị, ý kiến) | GET /api/tasks/{id} (`extensions[]`) | **Thiếu** | |
| 57 | Các bước | Đánh dấu xong / bỏ đánh dấu một bước | PUT /api/tasks/checklist/{cid} `{done}` | **Có** | Khóa ô khi không có `perm.collaborate`. |
| 58 | Các bước | Thêm bước (ô nhập + Enter), xóa bước | POST /api/tasks/{id}/checklist `{content}` · DELETE /api/tasks/checklist/{cid} | **Thiếu** | Thêm: `perm.collaborate` và việc mở; xóa: `perm.work`. |
| 59 | Việc con | Danh sách việc con (người, hạn, trạng thái) + nút Thêm việc con | GET /api/tasks/{id} (`subtasks[]`) · POST /api/tasks `{parent_id, project_id}` | **Thiếu** | Thêm khi `perm.work` và việc mở. Việc con không chọn dự án riêng. |
| 60 | Phụ thuộc | Xem việc trước / việc sau (chỉ với việc thuộc dự án) | GET /api/tasks/{id} (`predecessors[]`, `successors[]`, `project_settings`) | **Thiếu** | |
| 61 | Phụ thuộc | Thêm việc trước (chọn việc trong dự án, kiểu FS/SS/FF/SF, số ngày trễ), sửa, bỏ | POST /api/tasks/{id}/deps · PUT/DELETE /api/tasks/deps/{did} | **Thiếu** | Hiện khi `perm.deps`. Danh sách việc để chọn: GET /api/tasks?project_id=&status=&limit=2000. |
| 62 | Nhãn, cờ | Gắn/gỡ nhãn, cờ khẩn cấp/quan trọng cho một việc | PUT /api/tasks/{id}/labels `{labels[]}` · PUT /api/tasks/{id}/flags | **Thiếu** | `perm.work`. |
| 63 | Thông tin bổ sung | Xem và cập nhật giá trị trường tùy chỉnh của dự án trên việc | PUT /api/tasks/{id}/fields `{fields}` | **Thiếu** | `perm.fields`; dữ liệu `fields[]`, `field_values{}`, `field_files[]`. |
| 64 | Ngày hoàn thành | Điều chỉnh ngày hoàn thành thực tế kèm lý do; xem nhật ký các lần điều chỉnh | POST /api/tasks/{id}/completed-at `{completed_at, reason}` | **Thiếu** | `perm.edit_done_at`; nhật ký trong `completion_edits[]`. |
| 65 | Nhóm việc | Đổi nhóm việc ngay trong chi tiết | POST /api/tasks/{id}/move `{section_id}` | **Thiếu** | `sections[]` có trong chi tiết; khóa khi không có `perm.work`. |
| 66 | Bình luận | Trao đổi trong công việc (nhắc tên @) | /api/comments?entity=task (Node proxy) | **Thiếu** | Dùng thành phần bình luận dùng chung; quyền theo thực thể `task`. |
| 67 | Tệp | Tệp đính kèm của công việc (tải lên, tải về) | /api/files (Node proxy), entity `task` | **Thiếu** | Cho tải lên khi `perm.collaborate` hoặc `perm.manage`. |
| 68 | Lịch sử | Dòng thời gian lịch sử thay đổi | GET /api/tasks/{id} (`history[]`) | **Thiếu** | |
| 69 | Nhãn (quản lý) | Danh sách nhãn dùng chung (màu, mô tả, số việc); thêm / sửa / xóa | GET/POST /api/tasks/labels · PUT/DELETE /api/tasks/labels/{lid} | **Thiếu** | Mỗi nhãn có `can_manage`; thêm cần `tasks.create`. Màu: blue, green, orange, red, violet, cyan, gray. |
| 70 | Cấu hình phân hệ | Tiền tố mã việc, bắt buộc hạn, bắt buộc mô tả, số giờ làm/ngày, ngưỡng SPI | GET/PUT /api/tasks/config | **Thiếu** | Chỉ người có quyền `tasks.config`. |
| 71 | Dự án – danh sách | Lưới thẻ dự án: Đang thực hiện / Đã đóng (màu, phòng, tiến độ xong/tổng, số thành viên, số quá hạn, người quản lý) | GET /api/tasks/projects?status=active\|closed | **Một phần** (bảng 3 cột, không bấm được, nhãn trạng thái so sai giá trị) | Trường: `task_count, done_count, member_count, overdue_count, owner_name, department_name, color, can_manage`. |
| 72 | Dự án – danh sách | Tạo dự án (tên, mã, phòng chủ trì, quản lý, phạm vi xem, ngày, đồng quản lý, thành viên, mô tả, các nhóm việc ban đầu) | POST /api/tasks/projects | **Thiếu** | Quyền `tasks.project.create`. `visibility`: members / department / public. |
| 73 | Mẫu dự án | Thẻ Mẫu dự án: danh sách, xem chi tiết mẫu, tạo dự án từ mẫu, sửa tên/mô tả, xóa | GET /api/tasks/templates · GET/PUT/DELETE /api/tasks/templates/{tid} · POST /api/tasks/templates/{tid}/instantiate | **Thiếu** | `can_manage` trên từng mẫu. |
| 74 | Trang dự án | Đầu trang (tên, mã, phòng, thành viên) + 7 thẻ: Công việc, Tổng quan, Thảo luận, Tài liệu, Hoạt động, Báo cáo tiến độ, Cấu hình | GET /api/tasks/projects/{id} | **Thiếu** | Thẻ Cấu hình chỉ hiện khi `can_manage`. 403/404 → trang "không có quyền / không tìm thấy". |
| 75 | Trang dự án – Công việc | Danh sách việc của dự án với Kanban theo nhóm việc (mặc định) / Danh sách / Gantt / Lịch; lọc: tìm, trạng thái, người chủ trì, nhãn, cờ, trường tùy chỉnh dạng lựa chọn; cột trường tùy chỉnh | GET /api/tasks?project_id=&with_fields=1&cf_<id>= | **Thiếu** | Chỉ hiện việc cấp cao nhất (không `parent_id`). Giá trị trường tùy chỉnh trong `cf`. |
| 76 | Trang dự án – mốc | Khối Mốc dự án (mốc kế tiếp, số mốc quá ngày); thêm / sửa / xóa mốc | POST /api/tasks/projects/{id}/milestones · PUT/DELETE /api/tasks/milestones/{mid} | **Thiếu** | Trạng thái mốc: pending / done / cancelled. Chỉ `can_manage`. |
| 77 | Trang dự án – nhóm việc | Thêm, đổi tên, xóa nhóm việc / giai đoạn | POST /api/tasks/projects/{id}/sections · PUT/DELETE /api/tasks/sections/{sid} | **Thiếu** | `can_manage`. |
| 78 | Trang dự án – quản trị | Sửa thông tin + thành viên; đóng / mở lại; xóa dự án | PUT/DELETE /api/tasks/projects/{id} · POST /api/tasks/projects/{id}/status | **Thiếu** | `can_manage`. |
| 79 | Trang dự án – quản trị | Nhân bản dự án (ngày tính lại theo ngày bắt đầu mới); lưu thành mẫu | POST /api/tasks/projects/{id}/clone · POST /api/tasks/projects/{id}/save-template | **Thiếu** | Cần `tasks.project.create`. |
| 80 | Trang dự án – Tổng quan | 4 ô số (tiến độ chung, số việc, quá hạn, đến hạn 7 ngày), thanh theo trạng thái, mốc sắp tới, bảng theo thành viên (bấm → lọc việc của người đó), việc quá hạn, việc sắp đến hạn | GET /api/tasks/projects/{id}/overview | **Thiếu** | Trường: `progress, total, subtasks, overdue, due_week, by_status, review, done_late, deps, docs, comments, milestones, milestones_upcoming, members[], overdue_tasks[], due_soon[]`. |
| 81 | Trang dự án – Thảo luận | Luồng trao đổi chung của dự án | /api/comments entity `task_project` (Node proxy) | **Thiếu** | |
| 82 | Trang dự án – Tài liệu | Cây thư mục + bảng tệp; tải lên, xem nhanh (ảnh/PDF), chuyển thư mục, xóa tệp; tạo/đổi tên/xóa thư mục; mục "Tệp đính kèm của công việc" | GET/POST /api/tasks/projects/{id}/docs · PUT /api/tasks/projects/{id}/docs/{file} · POST /api/tasks/projects/{id}/folders · PUT/DELETE /api/tasks/folders/{fid} · /api/files (Node proxy) | **Thiếu** | Cờ: `can_upload`, `can_manage`, mỗi tệp `can_delete`. |
| 83 | Trang dự án – Hoạt động | Dòng thời gian hoạt động, lọc theo loại (việc/dự án/thảo luận) và người; "Xem thêm" | GET /api/tasks/projects/{id}/activity?kind&user_id&before&limit | **Thiếu** | Trả `{items, more, next_before}`. |
| 84 | Trang dự án – Báo cáo tiến độ | Chọn ngày tính; 4 ô (% thực tế, % kế hoạch, SPI + đánh giá, độ lệch ngày); so sánh thực tế/kế hoạch, ngày dự kiến xong; bảng theo thành viên; bảng chi tiết việc; xuất Excel; in | GET /api/tasks/projects/{id}/progress?as_of=&format=xlsx | **Thiếu** | `summary{actual_pct, planned_pct, spi, deviation_days, planned_start, planned_end, forecast_end…}`, `spi_warn`, `weight_mode`. |
| 85 | Trang dự án – Cấu hình | Kiểm soát dự án: chế độ phụ thuộc (cảnh báo/chặn), tự dời ngày, khóa kết quả, bắt buộc hạn/mô tả, cách tính tỷ trọng | PUT /api/tasks/projects/{id}/settings | **Thiếu** | Trường: `dep_mode, dep_auto_shift, lock_result, require_due, require_description, weight_mode`. |
| 86 | Trang dự án – Cấu hình | Trường tùy chỉnh: thêm / sửa / xóa / sắp thứ tự; bắt buộc, hiện thành cột, điều kiện hiển thị | GET/POST /api/tasks/projects/{id}/fields · PUT/DELETE /api/tasks/fields/{fid} · POST /api/tasks/projects/{id}/fields/order | **Thiếu** | |
| 87 | Trang dự án – xuất | Xuất danh sách việc của dự án, xuất Gantt của dự án ra Excel | GET /api/tasks?project_id=&status=&format=xlsx · GET /api/tasks/export/gantt?project_id= | **Thiếu** | |
| 88 | Việc lặp lại | Danh sách việc lặp lại (chu kỳ, kỳ hiện tại, lần tạo kế tiếp, số lần đã tạo, đang chạy/tạm dừng); "chỉ của tôi" / "tất cả được phép" | GET /api/tasks/recurring | **Thiếu** | `rule_text`, `next_run`, `run_count`, `active`, `can_manage`, `last_task_id`. |
| 89 | Việc lặp lại | Tạo (chọn nhiều người chủ trì → mỗi người một lịch) / sửa: chu kỳ tuần/tháng/quý/năm, ngày trong kỳ, quy tắc hạn, tạo trước n ngày, khoảng áp dụng, nội dung, các bước | POST /api/tasks/recurring · PUT /api/tasks/recurring/{rid} | **Thiếu** | Cần `tasks.create`. |
| 90 | Việc lặp lại | Tạo ngay việc kỳ hiện tại; tạm dừng / tiếp tục; xóa (giữ việc đã tạo) | POST /api/tasks/recurring/{rid}/run · POST /api/tasks/recurring/{rid}/toggle · DELETE /api/tasks/recurring/{rid} | **Thiếu** | Việc tự sinh theo lịch do tiến trình nền Node chạy. |
| 91 | Nhập Excel | Chọn dự án đích, tải tệp mẫu .xlsx | GET /api/tasks/import/template?project_id= | **Thiếu** | Trang chỉ cho người có `tasks.create`. |
| 92 | Nhập Excel | Chọn tệp .xlsx (≤3 MB) hoặc dán bảng → Kiểm tra dữ liệu: bảng từng dòng với lỗi/cảnh báo, cột nhận diện | POST /api/tasks/import/preview `{xlsx_base64 \| text, project_id}` | **Thiếu** | Trả `{total, valid, invalid, columns[], rows[{line,title,parent,assignee_id,due_date,priority,errors[],warnings[]}]}`. |
| 93 | Nhập Excel | Nhập các dòng hợp lệ (bỏ qua dòng lỗi) | POST /api/tasks/import `{…, skip_errors:true}` | **Thiếu** | Trả `{created, skipped}`. |
| 94 | Nhân viên của tôi | Bảng tổng hợp theo cấp dưới trực tiếp (đang mở, chưa/đang thực hiện, chờ duyệt, quá hạn, đến hạn 7 ngày, xong tháng này, giờ định mức còn lại); bấm dòng lọc việc | GET /api/tasks/team | **Thiếu** | Trả `members[]`. |
| 95 | Nhân viên của tôi | Danh sách / Gantt việc của cấp dưới, lọc theo người và trạng thái | GET /api/tasks?scope=team&assignee_id=&include_sub=1 | **Thiếu** | |
| 96 | Thống kê | Kết quả thực hiện theo kỳ và phòng: 4 ô tổng + bảng theo người (tổng, hoàn thành, đúng hạn, vượt tiến độ, quá hạn, chất lượng đạt, các tỷ lệ); xuất Excel/CSV; in; bấm dòng → danh sách việc của người đó | GET /api/tasks/report?from&to&department_id&format= | **Thiếu** | Là căn cứ chấm điểm Số lượng / Tiến độ / Chất lượng của KPI. |
| 97 | Thống kê | Báo cáo thời lượng định mức và mức tải theo người; xuất Excel | GET /api/tasks/hours-report?from&to&department_id&format=xlsx | **Thiếu** | `working_days, hours_per_day, capacity, rows[{hours_total, hours_done, hours_open, hours_overdue, load_pct}]`. |
| 98 | Thống kê | Ma trận ưu tiên 4 ô (khẩn cấp × quan trọng) theo phạm vi và nhãn | GET /api/tasks/matrix?scope=&label_id= | **Thiếu** | `scope`: mine/assigned/involved/team/dept/all. Trả `quadrants{do,plan,delegate,later}`, `counts`, `total`. |

## 3. Màn hình và bố cục nên có
1. **Trang Công việc (`/tasks`)** — đầu trang có nút: Dự án, Việc lặp lại, Nhân viên của tôi (khi có cấp dưới), Thống kê, **Giao việc**, menu "…" (Nhập từ Excel, Ma trận ưu tiên, Báo cáo thời lượng, Xuất Gantt, Quản lý nhãn, Cấu hình phân hệ). Dưới là hàng thẻ phạm vi kèm số đếm → thanh lọc (tìm, trạng thái, ưu tiên, cờ, nhãn, phòng, chỉ quá hạn) → cụm phải (số việc, nút Chế độ xem đã lưu, bộ chuyển Danh sách/Kanban/Gantt/Lịch, nút xuất). Toàn bộ bộ lọc phải nằm trên URL (để lưu chế độ xem và để phân hệ khác liên kết tới).
2. **Danh sách**: thanh "Nhóm theo" + "Cột hiển thị"; bảng có ô chọn đầu dòng; thanh thao tác hàng loạt nổi khi có chọn.
3. **Kanban**: cột theo trạng thái (trang chung) hoặc nhóm việc (trang dự án); kéo thả.
4. **Gantt**: thanh công cụ (Tuần/Tháng/Quý, nhóm theo, Hôm nay, Xuất Excel) + biểu đồ có cột trái dính, đường phụ thuộc, mốc, chú giải.
5. **Lịch tháng**: thanh chuyển tháng + lưới 7 cột.
6. **Hộp thoại Giao việc / Sửa việc** (dùng chung cho mọi phân hệ khác gọi "tạo việc"): 2 cột, khối "Thông tin bổ sung của dự án" hiện động.
7. **Trang chi tiết công việc (`/tasks/:id`)** — nên là trang riêng (hoặc ngăn kéo rộng có URL). Cột chính: thẻ nội dung (huy hiệu, tiến độ, sản phẩm, mô tả, kết quả) → Thông tin bổ sung → Các bước → Việc con → Phụ thuộc → Bình luận. Cột phụ: bảng thông tin → Tệp đính kèm → Gia hạn → Lịch sử. Hàng nút: Bắt đầu / Cập nhật tiến độ / Báo cáo kết quả / Duyệt hoàn thành / Trả lại / menu "…" (Sửa, Nhân bản, Đề nghị gia hạn, Nhãn-cờ, Hủy, Mở lại, Trả lại làm lại, Điều chỉnh ngày hoàn thành, Sao chép liên kết, Xóa).
8. **Trang Dự án (`/tasks/projects`)** — 3 thẻ: Đang thực hiện, Đã đóng, Mẫu dự án; nút Tạo dự án / Tạo từ mẫu.
9. **Trang một dự án (`/tasks/projects/:id`)** — 7 thẻ như dòng 74–86; menu "…" chứa nhập/xuất Excel, nhân bản, lưu mẫu, mốc, nhóm việc, sửa, đóng/mở, xóa.
10. **Việc lặp lại (`/tasks/recurring`)**, **Nhập từ Excel (`/tasks/import`)**, **Nhân viên của tôi (`/tasks/team`)**, **Thống kê (`/tasks/report`, 3 thẻ)**.
11. Trạng thái chung: khung chờ tải, trạng thái rỗng có hướng dẫn, băng lỗi có nút thử lại; lỗi 403 hiện "Bạn không có quyền…", 404 hiện "Không tìm thấy công việc/dự án"; mọi phản hồi có `warnings[]`/`shifted[]` phải hiện thông báo vàng.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)
| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Chấm điểm/đánh giá công việc tách riêng trước khi hoàn thành (thang điểm) | Base Wework | Thấp | Hiện có duyệt Đạt/Không đạt + nhận xét, đủ cho quy chế KPI nội bộ. |
| Đồng bộ lịch Google | Base Wework | Thấp | Cơ quan nhà nước nhỏ, không bắt buộc. |
| Thư nhắc việc theo mẫu gốc của Base | Base Wework | Vừa | Nhắc hạn/quá hạn đã có qua thông báo trong hệ thống (tiến trình nền Node). |
| Bấm huy hiệu trạng thái ngay trên dòng danh sách để đổi nhanh | Lark Tasks (docs/lark/tasks.md) | Vừa | Máy chủ đã có `/start`, `/move`; chỉ thiếu giao diện. |
| Ngăn kéo chi tiết trượt từ phải, giữ nguyên danh sách phía sau | Lark Tasks | Vừa | `/ui` đã có ngăn kéo nhưng nội dung quá mỏng; nên giữ kiểu này cho xem nhanh, kèm nút "mở trang đầy đủ". |
| Nhập nhanh một dòng (gõ tên việc + Enter) ngay trên danh sách | Lark Tasks | Thấp | Máy chủ đủ (POST /api/tasks với mặc định). |

## 5. Thứ tự làm đề nghị
1. Sửa các sai lệch đang có: thẻ phạm vi đúng 7 loại + số đếm đúng, trạng thái dự án `active/closed`, bắt buộc lý do khi hủy, đưa bộ lọc lên máy chủ và URL.
2. Dựng lại **chi tiết công việc đầy đủ** (dòng 40–68): tiến độ %, báo cáo kết quả kèm tệp, duyệt/trả, gia hạn, các bước, việc con, bình luận, tệp, lịch sử — đây là thao tác hằng ngày của mọi người.
3. **Hộp thoại Giao việc đầy đủ** (dòng 34–39): phối hợp, theo dõi, ngày bắt đầu, hạn có giờ, duyệt kết quả, các bước, tệp, nhãn/cờ.
4. Danh sách đủ cột + lọc + nhóm theo + chọn cột + xuất Excel (dòng 1–14, 26).
5. **Kanban kéo thả** và **Lịch tháng** (dòng 15–17, 23).
6. Trang Dự án + trang một dự án: thẻ Công việc, Tổng quan, mốc, nhóm việc, thành viên (dòng 71–80).
7. **Gantt** có phụ thuộc và mốc (dòng 18–22), kèm quản lý phụ thuộc trong chi tiết (60–61).
8. Thao tác hàng loạt + chế độ xem đã lưu (dòng 24–25, 27–33).
9. Việc lặp lại, Nhân viên của tôi, Thống kê 3 thẻ (dòng 88–90, 94–98).
10. Phần còn lại của trang dự án (Thảo luận, Tài liệu, Hoạt động, Báo cáo tiến độ, Cấu hình + trường tùy chỉnh, mẫu dự án, nhân bản) và Nhập từ Excel, quản lý nhãn, cấu hình phân hệ.
