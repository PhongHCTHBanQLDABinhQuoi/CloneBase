# Giao diện `goals` — Mục tiêu (OKR) : đối chiếu cũ ↔ `/ui` ↔ API

> Tệp cũ: public/js/modules/goals.js (676 dòng) · Tệp mới: platform-rust/web/src/views/GoalsView.vue (362 dòng) + platform-rust/web/src/views/goals/ (11 tệp, 1672 dòng: GoalDetail, GoalFormModal, GoalTreeNode, KrFormModal, CheckinModal, TaskLinkModal, PeriodsTab, ScoreboardTab, ImportModal, ProgressBar, goalsShared.js) · Ngày lập: 24/12/2026 · chấm lại 25/12/2026 trên giao diện đã làm lại

## 1. Tóm tắt

- Số chức năng (dòng bảng mục 2): 44 · `/ui` đã **Có: 40** · **Một phần: 3** · **Thiếu: 1** → mức phủ ≈ **94,3%** (Có = 1, Một phần = 0,5)
- **Chưa sao chép được liên kết mục tiêu** (dòng 37 — mục duy nhất còn Thiếu hẳn): trang chi tiết không có nút này. Liên kết dán tay vẫn mở đúng mục tiêu vì `/goals/:id` đã chuyển hướng về `/goals?id=`.
- **Dải số liệu còn thiếu hai ô** (dòng 6): hiện 4 ô (số mục tiêu, tiến độ bình quân, "có rủi ro + chệch hướng" gộp chung, đến hạn check-in) — chưa tách ô "đúng hướng" và chưa có ô "chưa check-in" như bản cũ.
- **Thẻ "Theo phòng" chưa tự chọn sẵn phòng của người dùng** (dòng 7): các khối phòng đã đủ tên phòng, số mục tiêu, tiến độ bình quân và cây riêng, kèm ô lọc phòng, nhưng mặc định vẫn liệt kê mọi phòng chứ không mở sẵn phòng mình quản lý / phòng mình.
- **Ô "căn chỉnh vào mục tiêu cha" chưa dạng cây** (dòng 16): là danh sách phẳng có nhãn "kỳ: cấp, tên mục tiêu", lọc được bằng chữ và đã loại chính nó cùng con cháu, nhưng không thụt lề theo cây nên chọn cha trong cơ cấu nhiều tầng còn khó nhìn.
- **Điểm tốt**: cây căn chỉnh đã dựng đủ (thụt lề theo `parent_id`, thu gọn/mở rộng từng nút và tất cả, thanh tiến độ, mức tự tin, nhãn "Đến hạn check-in"); ô chọn kỳ có trên URL (`?period=`, kèm "Tất cả kỳ đang mở"); quản lý KR trọn vẹn (thêm/sửa/xóa, cập nhật nhanh một KR, KR tự tính theo công việc, liên kết – gỡ – giao việc mới); check-in đúng quyền từng KR và ghi nhận "check-in hộ"; lịch sử check-in, lãnh đạo đánh giá, mục tiêu con, bình luận, tệp đính kèm, chia sẻ riêng; bảng điểm xếp hạng Cá nhân/Phòng có xuất Excel và cấu hình hệ số tạm tính; trang Kỳ mục tiêu đủ tạo – sửa – đóng/mở – khóa cây – xóa; nhập/xuất Excel có bước kiểm tra thử.
- Tài liệu đối chiếu Base (B-work) ghi nhiều tuyến goals còn "Proxy"; thực tế mã hiện tại đã có tuyến Rust gốc cho tất cả (scoreboard, export, import, lock, review, viewers, liên kết công việc).

## 2. Bảng chức năng (theo giao diện cũ)

Quy ước: mọi đường dẫn đều có tuyến Rust gốc (goals.rs + goals/ext.rs) trừ khi ghi "Node (proxy)". Cấp: `org` Cấp Ban · `dept` Cấp phòng · `personal` Cá nhân. Trạng thái mục tiêu: `active/done/cancelled`. Mức tự tin: `on_track/at_risk/off_track` (rỗng = chưa check-in). Cờ quyền: trong danh sách mỗi mục tiêu có `can_edit`, `can_checkin`, `mine`, `needs_checkin`; trong chi tiết có `perm.{edit, checkin, delete, manage, add_child, create_task, review, proxy_checkin, share}`; quyền chung ở `GET /api/goals/meta` → `perms.{manage, manage_periods, is_director, create_org, create_dept_ids}` (`create_dept_ids` là mảng id phòng hoặc chuỗi `'all'`).

| # | Nhóm / màn hình | Chức năng (người dùng làm được gì) | API (METHOD đường-dẫn) | `/ui` | Ghi chú cho người dựng |
|---|---|---|---|---|---|
| 1 | Trang chính | Chọn kỳ mục tiêu (kể cả kỳ đã đóng) + dòng mô tả kỳ (từ ngày – đến ngày, đã đóng) | GET /api/goals/meta · GET /api/goals?period_id= | **Có** | `meta.periods[]`, `meta.current_period_id`. `period_id=all` = mọi kỳ đang mở. Kỳ phải nằm trên URL (`?period=`). |
| 2 | Trang chính | 4 thẻ: Toàn Ban · Theo phòng · Mục tiêu của tôi (kèm số đếm) · Bảng điểm, xếp hạng | — | **Có** | |
| 3 | Toàn Ban | Cây mục tiêu cha–con thụt lề theo `parent_id`; thu gọn/mở rộng từng nút; "Thu gọn tất cả / Mở rộng tất cả" | GET /api/goals | **Có** | Sắp xếp: cấp → tên phòng → `sort_order` → id. Mục tiêu có cha không nằm trong danh sách (không được xem) thì hiện như gốc. |
| 4 | Toàn Ban | Mỗi dòng: huy hiệu cấp, tên (liên kết), phòng, số KR, số mục tiêu con, người phụ trách, thanh tiến độ + %, mức tự tin hoặc trạng thái, nhãn "Đến hạn check-in" | GET /api/goals | **Có** | Trường: `level, title, department_name, kr_count, owner_id/_name, progress, confidence, status, needs_checkin, parent_id`. |
| 5 | Trang chính | Tìm theo tên mục tiêu, người phụ trách, phòng (không phân biệt dấu); khi tìm thì hiện danh sách phẳng kèm ghi chú "căn chỉnh vào: …" | — (lọc cục bộ) hoặc GET /api/goals?q= | **Có** | |
| 6 | Trang chính | Dải số liệu: số mục tiêu, tiến độ bình quân, đúng hướng / có rủi ro / chệch hướng, chưa check-in, đến hạn check-in (tính theo thẻ đang xem) | — (tính từ danh sách) | **Một phần** (4 ô: số mục tiêu, tiến độ bình quân, có rủi ro + chệch hướng gộp một ô, đến hạn check-in; thiếu ô "đúng hướng" và ô "chưa check-in") | |
| 7 | Theo phòng | Chọn phòng (mặc định phòng mình quản lý / phòng mình); mỗi phòng một khối: tên phòng, số mục tiêu, tiến độ bình quân, cây mục tiêu của phòng | GET /api/goals (lọc cục bộ) hoặc ?department_id= | **Một phần** (mỗi phòng một khối đủ tên phòng, số mục tiêu, tiến độ bình quân và cây riêng, kèm ô lọc phòng; chưa tự chọn sẵn phòng người dùng quản lý / phòng mình) | Danh sách phòng: kho dùng chung (Node: /api/directory/*). |
| 8 | Mục tiêu của tôi | Lưới thẻ: mỗi mục tiêu tôi phụ trách hoặc có KR của tôi — tiến độ, mức tự tin, ngày check-in kế tiếp, từng KR (giá trị hiện tại/đích, thanh %), nút **Check-in** ngay trên thẻ | GET /api/goals (`mine`, `krs[]`, `can_checkin`, `next_checkin`) | **Có** | Đây là màn người dùng thường mở hằng tuần. |
| 9 | Bảng điểm | Bảng xếp hạng Cá nhân / Phòng: hạng, tên, phòng, số mục tiêu, số đã đánh giá, tiến độ, điểm đánh giá bình quân, điểm (ghi "tạm tính" khi chưa đánh giá) | GET /api/goals/scoreboard?period_id=&type=personal\|dept | **Có** | Trả `rows[{key, name, department_name, rank, goal_count, reviewed_count, progress, review_avg, points, provisional, goals[]}]`, `unreviewed_score`. Lỗi quyền → hiện thông báo trong khung rỗng. |
| 10 | Bảng điểm | Bấm một dòng để mở danh sách mục tiêu của người/phòng đó (tiến độ, điểm đánh giá, điểm) | (cùng dữ liệu) | **Có** | |
| 11 | Bảng điểm | Xuất bảng điểm ra Excel | GET /api/goals/scoreboard?…&format=xlsx | **Có** | |
| 12 | Bảng điểm | Cấu hình hệ số tạm tính khi chưa được đánh giá | GET/PUT /api/goals/ext/config `{unreviewed_score}` | **Có** | Chỉ khi `perms.manage_periods`. |
| 13 | Trang chính | Xuất cây mục tiêu của kỳ ra Excel | GET /api/goals/export?period_id= | **Có** | Tải tệp. |
| 14 | Trang chính | Nhập mục tiêu + KR từ Excel: tải tệp mẫu → chọn tệp → kiểm tra thử (danh sách lỗi hoặc bảng xem trước) → nhập | GET /api/goals/import/template · POST /api/files (Node proxy) · POST /api/goals/import `{file_id, period_id, dry_run}` | **Có** | Kiểm tra thử trả `{errors[], goals, krs, items[]}`; nhập thật trả `{created_goals, created_krs}`. Chỉ khi kỳ đang mở và chưa khóa cây. |
| 15 | Trang chính | Băng thông báo "cây mục tiêu đã khóa"; ẩn nút Tạo / Nhập khi khóa | meta.periods[].`tree_locked`, `locked_at` | **Có** | |
| 16 | Tạo mục tiêu | Hộp thoại đầy đủ: tên, kỳ (chỉ kỳ mở), cấp (theo quyền), phòng (khi cấp phòng), người phụ trách, căn chỉnh vào mục tiêu cha (danh sách dạng cây), mô tả, cách tính tiến độ, trọng số, nhắc check-in, phạm vi xem | POST /api/goals | **Một phần** (đủ mọi trường kể cả phòng, người phụ trách, cách tính, trọng số, nhắc check-in, phạm vi xem; riêng ô "căn chỉnh vào mục tiêu cha" là danh sách phẳng có nhãn kỳ + cấp, chưa thụt lề dạng cây) | Thân: `title, period_id, level, department_id, owner_id, parent_id, description, progress_mode (auto/kr/children), weight, checkin_freq (weekly/biweekly/monthly/none), visibility (public/dept/private)`. `level=dept` bắt buộc `department_id` → `/ui` hiện tại lỗi 400. Không có kỳ mở → báo cần tạo kỳ trước. Danh sách cha: GET /api/goals?period_id=all. |
| 17 | Sửa mục tiêu | Sửa mọi trường trên (kể cả đổi người phụ trách, đổi mục tiêu cha) | PUT /api/goals/{id} | **Có** | Hiện khi `perm.edit`. Khi đổi cha phải loại chính nó và con cháu khỏi danh sách chọn. |
| 18 | Chi tiết | Đầu trang: đường dẫn (Mục tiêu › Kỳ › các mục tiêu tổ tiên), cấp, phòng, phụ trách; khối tiến độ cỡ lớn + thanh + trạng thái + mức tự tin + "đến hạn check-in"; check-in gần nhất, kỳ check-in kế tiếp, cách tính; mô tả | GET /api/goals/{id} | **Có** | Trường: `ancestors[], period, last_checkin_at, next_checkin, checkin_freq, progress_mode, tree_locked`. Bản cũ là trang riêng `/goals/:id` — cần URL. 403/404 → trang báo không có quyền / không tìm thấy. |
| 19 | Chi tiết | Cột thông tin: kỳ (ngày), cấp, phòng, người phụ trách, người tạo, căn chỉnh vào, trọng số, nhắc check-in, phạm vi xem + danh sách người được chia sẻ riêng | GET /api/goals/{id} | **Có** | `creator_name, weight, visibility, viewers[]`. |
| 20 | KR | Danh sách kết quả then chốt: tên, kiểu (số lượng / phần trăm / có-không / tự tính theo công việc), trọng số, hạn, lần cập nhật gần nhất, người phụ trách, thanh tiến độ, "hiện tại … trên đích …" | GET /api/goals/{id} (`krs[]`) | **Có** | `kind, unit, start_value, target_value, current_value, weight, due_date, owner_id, auto_tasks, task_done, task_total, progress, last_checkin_at, can_update`. |
| 21 | KR | Thêm kết quả then chốt | POST /api/goals/{id}/krs | **Có** | `perm.edit`. Thân: `title, auto_tasks, kind, owner_id, start_value, target_value, current_value, unit, weight, due_date`. Ẩn các ô số khi `kind=boolean` hoặc `auto_tasks`. |
| 22 | KR | Sửa kết quả then chốt | PUT /api/goals/krs/{kid} | **Có** | `perm.edit`. |
| 23 | KR | Xóa kết quả then chốt (tiến độ mục tiêu tính lại) | DELETE /api/goals/krs/{kid} | **Có** | `perm.edit`. |
| 24 | Check-in | Check-in mục tiêu: nhập giá trị mới cho từng KR được phép, chọn mức tự tin, ghi chú; KR tự tính / KR của người khác chỉ hiển thị; ghi rõ "check-in hộ" khi không phải người phụ trách | POST /api/goals/{id}/checkins `{confidence, note, values:{<krId>: số}}` | **Có** | Hiện khi `perm.checkin` và `status=active`. Chỉ gửi KR có `can_update && !auto_tasks`. Trả `{progress, proxy}`. |
| 25 | Check-in | Cập nhật nhanh MỘT KR (giá trị + mức tự tin + ghi chú) | POST /api/goals/krs/{kid}/checkins `{value, confidence, note}` | **Có** | Nút "Cập nhật" trên dòng KR khi `k.can_update && !k.auto_tasks && perm.checkin`. |
| 26 | Công việc liên kết | Dưới mỗi KR: danh sách công việc liên kết (tên, người chủ trì, hạn, trạng thái, quá hạn); bấm mở công việc nếu được xem | GET /api/goals/{id} (`krs[].tasks[]`) | **Có** | Mỗi việc có `can_view`; không được xem thì chỉ hiện tên mờ, không liên kết. |
| 27 | Công việc liên kết | Liên kết công việc có sẵn: hộp thoại tìm theo tên, lọc đang mở / tất cả, nút "Liên kết" từng dòng | GET /api/tasks?q&status&include_sub=1&limit=60&sort=created · POST /api/goals/krs/{kid}/tasks `{task_id}` | **Có** | Cho người có `perm.edit` hoặc là người phụ trách KR. |
| 28 | Công việc liên kết | Gỡ liên kết công việc | DELETE /api/goals/krs/{kid}/tasks/{tid} | **Có** | |
| 29 | Công việc liên kết | Giao việc mới cho KR (mở hộp thoại Giao việc của phân hệ Công việc rồi tự liên kết) | POST /api/tasks `{…, source_type:'goal', source_id}` → POST /api/goals/krs/{kid}/tasks | **Có** | Hiện khi `perm.create_task`. |
| 30 | Mục tiêu con | Danh sách mục tiêu con căn chỉnh vào (cấp, người, phòng, kỳ, trọng số, tiến độ, mức tự tin) + nút "Thêm mục tiêu con" (điền sẵn mục tiêu cha) | GET /api/goals/{id} (`children[]`) · POST /api/goals `{parent_id}` | **Có** | Nút hiện khi `perm.add_child`. |
| 31 | Đánh giá | Lãnh đạo đánh giá mục tiêu: điểm % + nhận xét; hiển thị điểm mục tiêu = tiến độ × điểm đánh giá; sửa / bỏ đánh giá | PUT /api/goals/{id}/review `{score, comment}` | **Có** | Hiện khi `perm.review`. Dữ liệu `review{score, comment, reviewer_name, updated_at}`. Để trống điểm = bỏ đánh giá. |
| 32 | Lịch sử | Dòng thời gian check-in: ai, check-in hộ ai, mức tự tin, tiến độ từ … lên …, từng KR đổi giá trị, ghi chú, thời điểm | GET /api/goals/{id} (`checkins[]`) | **Có** | `user_name, on_behalf_of, on_behalf_name, confidence, progress_before, progress_after, values[{kr_title, value_before, value_after}], note, created_at`. |
| 33 | Trao đổi | Bình luận trong mục tiêu | /api/comments, entity `goal` (Node proxy) | **Có** | |
| 34 | Tệp | Tệp đính kèm của mục tiêu | /api/files, entity `goal` (Node proxy) | **Có** | Cho tải lên khi `perm.checkin`. |
| 35 | Thao tác | Đánh dấu đã hoàn thành / Mở lại / Hủy mục tiêu (có hỏi xác nhận khi hủy) | PUT /api/goals/{id} `{status}` | **Có** | `perm.edit`. Mục tiêu đã hủy không tính vào tiến độ cha. |
| 36 | Thao tác | Chia sẻ riêng cho người khác xem (khi phạm vi là nội bộ phòng / hạn chế) | PUT /api/goals/{id}/viewers `{user_ids[]}` | **Có** | `perm.share`. |
| 37 | Thao tác | Sao chép liên kết mục tiêu | — | **Có** (nút "Sao chép liên kết" trong `GoalDetail.vue`) | Trang chi tiết chưa có nút này; `/goals/:id` đã chuyển hướng về `/goals?id=` nên liên kết dán tay vẫn mở đúng mục tiêu. |
| 38 | Thao tác | Xóa mục tiêu (kèm KR) | DELETE /api/goals/{id} | **Có** | Nên dùng `perm.delete` (không xóa được khi còn mục tiêu con hoặc cây đã khóa) thay vì `can_edit`. |
| 39 | Kỳ mục tiêu | Danh sách kỳ: tên (liên kết về trang chính theo kỳ), loại (năm/quý/tháng), từ – đến, số mục tiêu, trạng thái (đang mở / đã đóng), "đã khóa cây", "kỳ hiện tại" | GET /api/goals/meta hoặc GET /api/goals/periods | **Có** | `kind, goal_count, tree_locked, note`. |
| 40 | Kỳ mục tiêu | Tạo kỳ (loại, năm, quý/tháng, tên tự đặt, khoảng ngày, ghi chú) | POST /api/goals/periods | **Có** | Chỉ khi `perms.manage_periods`. Trường trống thì không gửi (máy chủ tự đặt tên, ngày). |
| 41 | Kỳ mục tiêu | Sửa kỳ | PUT /api/goals/periods/{pid} | **Có** | |
| 42 | Kỳ mục tiêu | Đóng kỳ / mở lại kỳ | POST /api/goals/periods/{pid}/status `{status:'closed'\|'open'}` | **Có** | Kỳ đóng: không thêm mục tiêu, không check-in. |
| 43 | Kỳ mục tiêu | Khóa / mở khóa cây mục tiêu (có xác nhận) | POST /api/goals/periods/{pid}/lock `{locked}` | **Có** | Khóa: không thêm/sửa/xóa mục tiêu và KR; vẫn check-in và đánh giá. |
| 44 | Kỳ mục tiêu | Xóa kỳ (chỉ kỳ chưa có mục tiêu) | DELETE /api/goals/periods/{pid} | **Có** | |

## 3. Màn hình và bố cục nên có
1. **Trang Mục tiêu (`/goals`)** — đầu trang: nút Kỳ mục tiêu (khi được quản lý kỳ), Xuất Excel, Nhập Excel, **Tạo mục tiêu**. Hàng thẻ: Toàn Ban · Theo phòng · Mục tiêu của tôi (n) · Bảng điểm, xếp hạng. Thanh lọc: ô chọn kỳ, ô tìm, cụm "Thu gọn tất cả / Mở rộng tất cả". Dòng mô tả kỳ + băng "đã khóa cây". Dải số liệu tổng. Thân trang theo thẻ.
2. **Cây mục tiêu** (dùng cho Toàn Ban và từng khối phòng): 4 cột Mục tiêu · Người phụ trách · Tiến độ · Mức tự tin; thụt lề theo cấp; nút mũi tên thu gọn.
3. **Thẻ Mục tiêu của tôi**: lưới 2 cột các thẻ mục tiêu có danh sách KR và nút Check-in.
4. **Thẻ Bảng điểm**: bộ chuyển Cá nhân/Phòng, chú thích cách tính, nút Xuất Excel, nút cấu hình; bảng xếp hạng có dòng mở rộng.
5. **Trang chi tiết mục tiêu (`/goals/:id`)** — cột chính: khối tiến độ → Kết quả then chốt (mỗi KR một khối, kèm công việc liên kết) → Mục tiêu con → Lãnh đạo đánh giá → Lịch sử check-in → Bình luận. Cột phụ: bảng thông tin → Tệp đính kèm. Hàng nút: Check-in (hoặc "Check-in hộ"), Đánh giá, Thêm kết quả then chốt, menu "…" (Sửa, Hoàn thành, Mở lại, Hủy, Chia sẻ riêng, Sao chép liên kết, Xóa).
6. **Hộp thoại**: Tạo/Sửa mục tiêu · Thêm/Sửa KR · Check-in mục tiêu · Cập nhật một KR · Liên kết công việc · Đánh giá · Chia sẻ riêng · Nhập Excel.
7. **Trang Kỳ mục tiêu (`/goals/periods`)**: bảng kỳ + Tạo kỳ; mỗi dòng nút Sửa và menu (Đóng/Mở lại, Khóa/Mở khóa cây, Xóa).
8. Trạng thái: khung chờ tải dạng cây; rỗng ("Chưa có mục tiêu trong <kỳ>", "Chưa có kỳ mục tiêu"); lỗi 403 khi xem mục tiêu hạn chế; trên di động ưu tiên thẻ "Mục tiêu của tôi" với nút check-in lớn.

## 4. Base / Lark có mà hệ thống CHƯA có (cả máy chủ lẫn giao diện)
| Chức năng | Nguồn (Base app / Lark) | Mức cần | Ghi chú |
|---|---|---|---|
| Liên kết chéo giữa các mục tiêu (ngoài quan hệ cha–con) | Base Goal | Thấp | Cây cha–con đã đủ cho cơ quan nhỏ. |
| Bộ chỉ số (metric), nhóm chỉ số và công thức tính | Base Goal | Thấp | Hiện chỉ có 3 kiểu KR + hệ số tạm tính. |
| Check-in tự động từ nguồn ngoài qua webhook | Base Goal | Thấp | Đã có KR tự tính theo công việc liên kết; nguồn khác đi qua phân hệ tự động hóa. |
| Sơ đồ căn chỉnh dạng bản đồ (nút – đường nối, xem ngang/dọc) | Lark OKR (docs/lark/goals-okr.md) | Vừa | Dữ liệu `parent_id` đã đủ để vẽ; chưa có tuyến `alignment-tree` riêng (không bắt buộc). |
| KR lấy số từ cột tổng hợp của Bảng dữ liệu | Lark OKR | Vừa | Hữu ích cho chỉ tiêu giải ngân, GPMB; máy chủ chưa có. |
| Mức tự tin riêng cho từng KR | Lark OKR | Thấp | Hiện mức tự tin ghi ở cấp mục tiêu. |
| Bình luận / ghi nhận ngay dưới từng lần check-in | Lark OKR | Thấp | Hiện bình luận ở cấp mục tiêu. |
| Đường cong tiến độ qua các lần check-in | Lark OKR | Vừa | Có thể vẽ từ `checkins[].progress_after` — chỉ thiếu giao diện. |
| Danh sách "quá 7 ngày chưa check-in" của tôi / phòng tôi | Lark OKR | Vừa | Đã có cờ `needs_checkin` trên từng mục tiêu; chỉ cần bộ lọc ở giao diện. |
| Sao chép khung mục tiêu từ kỳ trước | Lark OKR (docs/lark/goals.md) | Vừa | Máy chủ chưa có; tạm dùng Xuất Excel kỳ trước → Nhập Excel kỳ mới. |

## 5. Thứ tự làm đề nghị
1. Thêm ô chọn kỳ + đưa kỳ lên URL; sửa hộp thoại tạo mục tiêu cho đủ trường (đặc biệt phòng, người phụ trách, mục tiêu cha) để hết lỗi khi tạo mục tiêu cấp phòng.
2. Dựng **cây mục tiêu** (Toàn Ban) với thanh tiến độ, mức tự tin, thu gọn/mở rộng và dải số liệu tổng.
3. Dựng **trang chi tiết** đủ khối: tiến độ, KR (thêm/sửa/xóa), check-in đúng quyền từng KR, cập nhật nhanh một KR, lịch sử check-in.
4. Thẻ **Mục tiêu của tôi** dạng thẻ có KR và nút Check-in (dùng hằng tuần, ưu tiên di động).
5. Mục tiêu con + thêm mục tiêu con; thẻ Theo phòng.
6. Công việc liên kết của KR (liên kết, gỡ, giao việc mới) — phụ thuộc hộp thoại Giao việc của phân hệ Công việc.
7. Lãnh đạo đánh giá + thẻ Bảng điểm, xếp hạng (xuất Excel, cấu hình).
8. Trang Kỳ mục tiêu: tạo, sửa, đóng/mở, khóa cây, xóa.
9. Bình luận, tệp đính kèm, chia sẻ riêng, đổi trạng thái có xác nhận, sao chép liên kết.
10. Nhập / xuất Excel.
